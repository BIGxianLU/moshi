#!/bin/sh
set -e
ROOT="$(cd "$(dirname "$0")" && pwd)"
AJAR="${ANDROID_JAR:-}"
D8="${D8:-}"
if [ -z "$AJAR" ] || [ ! -f "$AJAR" ]; then
  echo "请设置 ANDROID_JAR 为 Android SDK 中的 android.jar（建议 API 21+）。" >&2
  exit 1
fi
if [ -z "$D8" ] || [ ! -x "$D8" ]; then
  echo "请设置 D8 为 Android build-tools 里的 d8 可执行文件。" >&2
  exit 1
fi
SRC="$ROOT/src/com/gaoshu/cards/MainActivity.java"
OUT="$ROOT/out"
rm -rf "$OUT/classes"
mkdir -p "$OUT/classes"
javac --release 8 -Xlint:-options -classpath "$AJAR" -d "$OUT/classes" "$SRC"
# r34 d8 NPEs on javac MethodParameters; strip those attrs then jar.
python3 - "$OUT/classes" << 'PY2'
import struct, sys
from pathlib import Path
ATTR_DROP = {b'MethodParameters', b'NestHost', b'NestMembers', b'PermittedSubclasses'}

def parse_cp(data):
    count, = struct.unpack_from('>H', data, 8)
    off = 10
    utf = {}
    i = 1
    while i < count:
        tag = data[off]
        if tag == 1:
            ln, = struct.unpack_from('>H', data, off + 1)
            utf[i] = bytes(data[off + 3: off + 3 + ln])
            off += 3 + ln
        elif tag in (7, 8, 16, 19, 20):
            off += 3
        elif tag in (9, 10, 11, 3, 4, 12, 17, 18):
            off += 5
        elif tag in (5, 6):
            off += 9
            i += 1
        elif tag == 15:
            off += 4
        else:
            raise ValueError('bad tag %s at %s (i=%s)' % (tag, off, i))
        i += 1
    return off, count, utf

def strip_attrs(data, off, utf):
    n, = struct.unpack_from('>H', data, off)
    off += 2
    kept = []
    for _ in range(n):
        name_idx, length = struct.unpack_from('>HI', data, off)
        start = off
        off += 6 + length
        name = utf.get(name_idx, b'')
        if name not in ATTR_DROP:
            kept.append(data[start:start + 6 + length])
    return struct.pack('>H', len(kept)) + b''.join(kept), off

def strip_members(data, off, utf):
    n, = struct.unpack_from('>H', data, off)
    out = [data[off:off+2]]
    off += 2
    for _ in range(n):
        out.append(data[off:off+6])
        off += 6
        attrs, off = strip_attrs(data, off, utf)
        out.append(attrs)
    return b''.join(out), off

def strip_class(path):
    data = path.read_bytes()
    off, count, utf = parse_cp(data)
    head = data[:off + 6]
    off += 6
    iface_n, = struct.unpack_from('>H', data, off)
    head += data[off:off + 2 + 2 * iface_n]
    off += 2 + 2 * iface_n
    fields, off = strip_members(data, off, utf)
    methods, off = strip_members(data, off, utf)
    attrs, end = strip_attrs(data, off, utf)
    if end != len(data):
        raise SystemExit('%s trailing %s != %s' % (path, end, len(data)))
    path.write_bytes(head + fields + methods + attrs)

root = Path(sys.argv[1])
for p in sorted(root.rglob('*.class')):
    strip_class(p)
PY2
jar cf "$OUT/classes.jar" -C "$OUT/classes" .
rm -f "$OUT/classes.dex"
"$D8" --min-api 21 --lib "$AJAR" --output "$OUT" "$OUT/classes.jar"
echo "wrote $OUT/classes.dex"
