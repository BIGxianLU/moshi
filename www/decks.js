/* 自定义卡堆：生成 / 导入 / 切换。进度单独存，不写入 gaoshu-cards-v2。 */
(function (root) {
  'use strict';

  var STORE_KEY = 'gaoshu-custom-decks-v1';
  var BUILTIN = 'builtin';
  var BUILTIN_NAME = '示例卡堆';
  var CHUNK = 3500;
  var CHUNK_MAX = 8;
  var OLD_DEFAULT_PROMPT = [
    '请根据资料生成背诵用的一问一答卡片。',
    '要求：',
    '1. 每张卡一个问题 q、一个答案 a，一条一点，不要把多个考点挤在一张里。',
    '2. 公式用 $...$ 包裹。',
    '3. 只根据资料出卡，不要编造资料里没有的结论。',
    '4. 只输出 JSON，不要其它说明。格式：',
    '{"name":"卡堆名","cards":[{"q":"问题","a":"答案","t":"主题"}]}',
    't 是可选主题。'
  ].join('\n');
  var DEFAULT_PROMPT = [
    '请根据资料生成背诵用的一问一答卡片。',
    '要求：',
    '1. 每张卡一个问题 q、一个答案 a，一条一点，不要把多个考点挤在一张里。',
    '2. 问题要能闭卷直接背，问具体定义、公式、条件或步骤，不要空泛的「这段讲了什么」。',
    '3. 答案要完整，可直接背诵。',
    '4. 公式用 $...$ 包裹。',
    '5. 只根据资料出卡，资料里没有的结论不要编；拿不准的就不要出。',
    '6. 只输出一个 JSON 对象，不要 Markdown，也不要前后说明。格式：',
    '{"name":"卡堆名","cards":[{"q":"问题","a":"答案","t":"主题"}]}',
    't 是可选主题。'
  ].join('\n');

  var hooks = null;
  var pageMode = 'list'; /* list | generate | preview | import | manage | edit */
  var preview = null;    /* { name, cards:[{q,a,t,s,star,core,on}] } */
  var genAbort = null;
  var genBusy = false;
  var lastView = 'list';
  var manageDeckId = '';
  var editCardId = '';

  function $ (s, r) { return (r || document).querySelector(s); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function toast(m) { if (hooks && hooks.toast) hooks.toast(m); }
  function confirmAsk(m, fn) { if (hooks && hooks.confirm) hooks.confirm(m, fn); }

  function emptyStore() {
    return { v: 1, active: BUILTIN, prompt: DEFAULT_PROMPT, decks: [] };
  }
  function loadStore() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (!raw) return emptyStore();
      var o = JSON.parse(raw);
      if (!o || typeof o !== 'object') return emptyStore();
      if (!Array.isArray(o.decks)) o.decks = [];
      if (o.active !== BUILTIN && !getDeckFrom(o, o.active)) o.active = BUILTIN;
      var migrate = false;
      if (typeof o.prompt !== 'string' || !o.prompt.trim()) {
        o.prompt = DEFAULT_PROMPT;
        migrate = true;
      } else if (o.prompt === OLD_DEFAULT_PROMPT) {
        o.prompt = DEFAULT_PROMPT;
        migrate = true;
      }
      o.v = 1;
      if (migrate) {
        try { localStorage.setItem(STORE_KEY, JSON.stringify(o)); } catch (e) {}
      }
      return o;
    } catch (e) {
      return emptyStore();
    }
  }
  function writeStore(o) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(o)); return true; }
    catch (e) { toast('本机存储不可用或空间不足'); return false; }
  }
  function getDeckFrom(store, id) {
    if (!store || !id) return null;
    for (var i = 0; i < store.decks.length; i++) {
      if (store.decks[i] && store.decks[i].id === id) return store.decks[i];
    }
    return null;
  }
  function peekActive() { return loadStore().active || BUILTIN; }
  function getDeck(id) { return getDeckFrom(loadStore(), id); }
  function listDecks() { return loadStore().decks.slice(); }
  function getPrompt() { return loadStore().prompt || DEFAULT_PROMPT; }
  function savePrompt(text) {
    var o = loadStore();
    o.prompt = String(text == null ? '' : text);
    if (!o.prompt.trim()) o.prompt = DEFAULT_PROMPT;
    writeStore(o);
  }
  function setActive(id) {
    var o = loadStore();
    if (id !== BUILTIN && !getDeckFrom(o, id)) return false;
    o.active = id;
    return writeStore(o);
  }
  function saveLearning(id, pack) {
    var o = loadStore();
    var d = getDeckFrom(o, id);
    if (!d) return false;
    d.learn = pack || d.learn;
    d.updated = Date.now();
    return writeStore(o);
  }
  function newId() {
    return 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function nextSeq(cards) {
    var max = 0;
    (cards || []).forEach(function (c) {
      var m = String((c && c.id) || '').match(/_(\d+)$/);
      if (m) max = Math.max(max, +m[1]);
    });
    return max + 1;
  }
  function assignIds(deckId, cards, start) {
    var n = start || 1;
    return (cards || []).map(function (c) {
      var o = {
        id: 'c_' + deckId + '_' + n,
        q: String(c.q || '').trim(),
        a: String(c.a || '').trim()
      };
      n++;
      if (c.t) o.t = String(c.t).trim();
      if (c.s) o.s = String(c.s).trim();
      if (c.star) o.star = true;
      if (c.core) o.core = true;
      return o;
    });
  }

  function truthy(v) { return v === true || v === 1 || v === '1' || v === 'true'; }
  function pick(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
      if (obj[keys[i]] != null && String(obj[keys[i]]).trim()) return obj[keys[i]];
    }
    return '';
  }
  function normalizeCard(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var q = String(pick(raw, ['q', 'question', 'front', 'prompt', 'Q'])).trim();
    var a = String(pick(raw, ['a', 'answer', 'back', 'A'])).trim();
    if (!q || !a) return null;
    var t = String(pick(raw, ['t', 'theme', 'topic', 'chapter', 'tag'])).trim();
    var s = String(pick(raw, ['s', 'section', 'cat', 'category'])).trim();
    var card = { q: q, a: a };
    if (t) card.t = t;
    if (s) card.s = s;
    if (truthy(raw.star)) card.star = true;
    if (truthy(raw.core)) card.core = true;
    return card;
  }
  function extractJson(text) {
    var s = String(text == null ? '' : text).trim();
    if (!s) throw new Error('empty');
    var fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) s = fence[1].trim();
    function tryParse(x) {
      try { return JSON.parse(x); } catch (e) { return null; }
    }
    var direct = tryParse(s);
    if (direct != null) return direct;
    var iObj = s.indexOf('{'), iArr = s.indexOf('[');
    var start = -1;
    if (iObj >= 0 && (iArr < 0 || iObj < iArr)) start = iObj;
    else if (iArr >= 0) start = iArr;
    if (start < 0) throw new Error('no-json');
    var slice = s.slice(start);
    var parsed = tryParse(slice);
    if (parsed != null) return parsed;
    /* 从尾部收缩，容错前后夹杂说明文字 */
    var i, ch, end;
    for (i = slice.length - 1; i > 20; i--) {
      ch = slice.charAt(i);
      if (ch !== '}' && ch !== ']') continue;
      parsed = tryParse(slice.slice(0, i + 1));
      if (parsed != null) return parsed;
      end = i;
    }
    if (end) { /* 占位，避免未用变量告警 */ }
    throw new Error('bad-json');
  }
  function cardsFromPayload(obj) {
    if (obj == null) return { name: '', cards: [] };
    var name = '', list;
    if (Array.isArray(obj)) list = obj;
    else if (typeof obj === 'object') {
      name = String(obj.name || obj.title || obj.deck || '').trim();
      list = obj.cards || obj.items || obj.list || obj.data;
      if (!list && obj.q && obj.a) list = [obj];
    }
    if (!Array.isArray(list)) throw new Error('no-cards');
    var cards = [];
    list.forEach(function (raw) {
      var c = normalizeCard(raw);
      if (c) cards.push(c);
    });
    return { name: name, cards: cards };
  }
  function parseCards(text) {
    return cardsFromPayload(extractJson(text));
  }
  function splitSource(text, maxLen) {
    maxLen = maxLen || CHUNK;
    text = String(text || '').replace(/\r\n/g, '\n').trim();
    if (!text) return [];
    if (text.length <= maxLen) return [text];
    var parts = text.split(/\n{2,}/);
    var chunks = [], buf = '';
    function flush() { if (buf) { chunks.push(buf); buf = ''; } }
    function pushPiece(p) {
      if (buf && (buf.length + p.length + 2) > maxLen) flush();
      buf = buf ? buf + '\n\n' + p : p;
      while (buf.length > maxLen) {
        chunks.push(buf.slice(0, maxLen));
        buf = buf.slice(maxLen);
      }
    }
    parts.forEach(pushPiece);
    flush();
    return chunks;
  }

  function themeKey(t) {
    var s = String(t || '').trim();
    if (!s) return 'all';
    var k = s.replace(/\s+/g, '-').replace(/[^\w\u4e00-\u9fff-]/g, '');
    if (k) return k.slice(0, 24);
    var h = 0, i;
    for (i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
    return 't' + (h >>> 0).toString(36);
  }
  function buildIndex(deck) {
    var cards = (deck && deck.cards ? deck.cards : []).map(function (c) {
      return Object.assign({}, c);
    });
    var themes = [], seen = {}, hasTheme = false;
    cards.forEach(function (c) {
      if (c.t && String(c.t).trim()) hasTheme = true;
    });
    cards.forEach(function (c) {
      var theme = (c.t && String(c.t).trim()) || (hasTheme ? '其它' : '全部');
      var mid = 'mod-' + themeKey(deck && deck.name);
      var cid = 'ch-' + themeKey(theme);
      if (!seen[cid]) {
        seen[cid] = 1;
        themes.push({ id: cid, m: mid, label: theme, short: theme, no: themes.length + 1 });
      }
      c.m = mid;
      c.c = cid;
    });
    if (!themes.length) {
      themes = [{ id: 'ch-all', m: 'mod-all', label: '全部', short: '全部', no: 1 }];
      cards.forEach(function (c) { c.m = 'mod-all'; c.c = 'ch-all'; });
    }
    var mid = themes[0] ? themes[0].m : 'mod-all';
    return {
      cards: cards,
      chapters: themes,
      modules: [{ id: mid, name: (deck && deck.name) || '全部' }],
      guides: []
    };
  }

  function uniqCards(list) {
    var out = [], seen = {};
    (list || []).forEach(function (c) {
      var k = (c.q + '\0' + c.a).replace(/\s+/g, ' ');
      if (seen[k]) return;
      seen[k] = 1;
      out.push(c);
    });
    return out;
  }

  /* ---------- 页面 ---------- */
  function page() { return $('#decksPage'); }
  function isOpen() {
    var el = page();
    return !!(el && !el.hidden);
  }
  function setTitle(t) {
    var el = $('#decksTitle');
    if (el) el.textContent = t || '我的卡堆';
  }
  function setStatus(t) {
    var el = $('#decksStatus');
    if (el) el.textContent = t || '';
  }
  function showPage() {
    var el = page();
    if (!el) return;
    el.hidden = false;
    el.setAttribute('aria-hidden', 'false');
  }
  function hidePage() {
    var el = page();
    if (!el) return;
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    if (genAbort) { try { genAbort.abort(); } catch (e) {} genAbort = null; }
    genBusy = false;
    pageMode = 'list';
    preview = null;
  }
  function openAt(mode) {
    showPage();
    if (mode === 'generate') renderGenerate();
    else if (mode === 'import') renderImport();
    else renderList();
  }

  function renderList() {
    pageMode = 'list';
    lastView = 'list';
    setTitle('我的卡堆');
    setStatus('');
    var store = loadStore();
    var active = (hooks && hooks.activeId) ? hooks.activeId() : store.active;
    var builtinN = (hooks && hooks.builtinCount) ? hooks.builtinCount() : 0;
    var html = '';
    html += '<button class="set-link deck-item' + (active === BUILTIN ? ' is-on' : '') + '" type="button" data-switch="' + BUILTIN + '">';
    html += '<span>' + esc(BUILTIN_NAME) + '<small>' + builtinN + ' 张' + (active === BUILTIN ? ' · 当前' : '') + '</small></span>';
    html += '<svg class="set-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>';
    store.decks.forEach(function (d) {
      var n = (d.cards || []).length;
      var on = active === d.id;
      html += '<div class="deck-row">';
      html += '<button class="set-link deck-item' + (on ? ' is-on' : '') + '" type="button" data-switch="' + esc(d.id) + '">';
      html += '<span>' + esc(d.name || '未命名') + '<small>' + n + ' 张' + (on ? ' · 当前' : '') + '</small></span>';
      html += '<svg class="set-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>';
      html += '<div class="deck-row-acts">';
      html += '<button class="deck-edit" type="button" data-edit="' + esc(d.id) + '">卡片</button>';
      html += '<button class="deck-del" type="button" data-del="' + esc(d.id) + '">删除</button>';
      html += '</div></div>';
    });
    html += '<button class="set-link" type="button" id="decksGoGen"><span>生成卡片<small>粘贴资料，按提示词生成</small></span><svg class="set-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>';
    html += '<button class="set-link" type="button" id="decksGoImp"><span>导入卡片<small>粘贴或选择已生成的 JSON</small></span><svg class="set-ico" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></button>';
    $('#decksBody').innerHTML = html;
  }

  function renderGenerate() {
    pageMode = 'generate';
    lastView = 'generate';
    setTitle('生成卡片');
    setStatus('');
    var prompt = getPrompt();
    var body = $('#decksBody');
    body.innerHTML =
      '<p class="deck-lead">把资料贴进来，用下面的提示词生成卡片。生成后先预览，确认再导入。</p>' +
      '<p class="deck-api-note">和花之问用同一套 AI 接口 <button class="btn ghost" type="button" id="decksOpenCfg">AI 接口设置</button></p>' +
      '<label class="deck-lb" for="decksSource">资料</label>' +
      '<textarea id="decksSource" rows="8" placeholder="在此粘贴资料，或读取文本 / PDF 文件"></textarea>' +
      '<div class="deck-file-row">' +
        '<button class="btn ghost" type="button" id="decksPickSrc">读取文件</button>' +
        '<input id="decksSrcFile" type="file" accept=".txt,.md,.json,.pdf,text/plain,text/markdown,application/json,application/pdf" hidden>' +
        '<small id="decksSrcName"></small>' +
      '</div>' +
      '<label class="deck-lb" for="decksPrompt">提示词<small>可整段改掉</small></label>' +
      '<textarea id="decksPrompt" rows="7"></textarea>' +
      '<p class="deck-status" id="decksProg"></p>' +
      '<div class="deck-acts">' +
        '<button class="btn ghost" type="button" id="decksResetPrompt">恢复默认提示词</button>' +
        '<button class="btn primary" type="button" id="decksRun">生成</button>' +
      '</div>';
    var ta = $('#decksPrompt');
    if (ta) ta.value = prompt;
  }

  function renderImport() {
    pageMode = 'import';
    lastView = 'import';
    setTitle('导入卡片');
    setStatus('');
    $('#decksBody').innerHTML =
      '<p class="deck-lead">粘贴已生成的卡片 JSON，或选择文件。格式例如 {"name":"卡堆名","cards":[{"q":"问题","a":"答案"}]}。</p>' +
      '<textarea id="decksImpText" rows="10" placeholder=\'{"name":"卡堆名","cards":[{"q":"问题","a":"答案"}]}\'></textarea>' +
      '<div class="deck-file-row">' +
        '<button class="btn ghost" type="button" id="decksPickImp">选择文件</button>' +
        '<input id="decksImpFile" type="file" accept=".txt,.md,.json,text/plain,application/json" hidden>' +
      '</div>' +
      '<p class="deck-status" id="decksProg"></p>' +
      '<div class="deck-acts">' +
        '<button class="btn primary" type="button" id="decksImpGo">预览</button>' +
      '</div>';
  }

  function renderPreview(data) {
    pageMode = 'preview';
    setTitle('预览卡片');
    preview = {
      name: (data && data.name) || '我的卡堆',
      cards: (data.cards || []).map(function (c) {
        return {
          q: c.q, a: c.a, t: c.t || '', s: c.s || '',
          star: !!c.star, core: !!c.core, on: c.on !== false
        };
      })
    };
    var store = loadStore();
    var opts = store.decks.map(function (d) {
      return '<option value="' + esc(d.id) + '">' + esc(d.name || '未命名') + '</option>';
    }).join('');
    var body = $('#decksBody');
    body.innerHTML = '';
    var lead = document.createElement('p');
    lead.className = 'deck-lead';
    lead.textContent = '可改问、改答、删卡。确认后再写入卡堆。';
    body.appendChild(lead);
    var nameLb = document.createElement('label');
    nameLb.className = 'deck-lb';
    nameLb.setAttribute('for', 'decksNewName');
    nameLb.textContent = '卡堆名';
    body.appendChild(nameLb);
    var nameIn = document.createElement('input');
    nameIn.className = 'deck-in';
    nameIn.id = 'decksNewName';
    nameIn.type = 'text';
    nameIn.value = preview.name;
    nameIn.autocomplete = 'off';
    body.appendChild(nameIn);
    var tools = document.createElement('div');
    tools.className = 'deck-prev-tools';
    tools.innerHTML = '<button class="btn ghost" type="button" id="decksSelAll">全选</button>' +
      '<span class="deck-prev-count" id="decksPrevCount"></span>';
    body.appendChild(tools);
    var list = document.createElement('div');
    list.id = 'decksPrevList';
    list.className = 'deck-prev-list';
    body.appendChild(list);
    var dest = document.createElement('div');
    dest.className = 'deck-dest';
    dest.innerHTML = '<label class="deck-radio"><input type="radio" name="deckDest" value="new" checked> 新建卡堆</label>' +
      (opts
        ? '<label class="deck-radio"><input type="radio" name="deckDest" value="append"> 追加到已有</label>' +
          '<select id="decksAppendTo" class="deck-in">' + opts + '</select>'
        : '');
    body.appendChild(dest);
    var st = document.createElement('p');
    st.className = 'deck-status';
    st.id = 'decksProg';
    body.appendChild(st);
    var acts = document.createElement('div');
    acts.className = 'deck-acts';
    acts.innerHTML = '<button class="btn primary" type="button" id="decksCommit">导入选中</button>';
    body.appendChild(acts);
    paintPreviewList();
  }
  function paintPreviewList() {
    var list = $('#decksPrevList');
    if (!list || !preview) return;
    list.innerHTML = '';
    preview.cards.forEach(function (c, i) {
      var row = document.createElement('div');
      row.className = 'deck-prev-item';
      var ck = document.createElement('input');
      ck.type = 'checkbox';
      ck.checked = !!c.on;
      ck.addEventListener('change', function () { c.on = ck.checked; updatePrevCount(); });
      var box = document.createElement('div');
      box.className = 'deck-prev-fields';
      var q = document.createElement('textarea');
      q.rows = 2;
      q.value = c.q;
      q.setAttribute('aria-label', '问题');
      q.addEventListener('input', function () { c.q = q.value; });
      var a = document.createElement('textarea');
      a.rows = 3;
      a.value = c.a;
      a.setAttribute('aria-label', '答案');
      a.addEventListener('input', function () { c.a = a.value; });
      box.appendChild(q);
      box.appendChild(a);
      if (c.t) {
        var t = document.createElement('small');
        t.className = 'deck-theme';
        t.textContent = c.t;
        box.appendChild(t);
      }
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'deck-del';
      del.textContent = '删除';
      del.addEventListener('click', function () {
        preview.cards.splice(i, 1);
        paintPreviewList();
      });
      row.appendChild(ck);
      row.appendChild(box);
      row.appendChild(del);
      list.appendChild(row);
    });
    updatePrevCount();
  }
  function updatePrevCount() {
    var el = $('#decksPrevCount');
    if (!el || !preview) return;
    var n = preview.cards.filter(function (c) { return c.on; }).length;
    el.textContent = '选中 ' + n + ' / ' + preview.cards.length + ' 张';
  }

  function setGenProg(msg) {
    var prog = $('#decksProg');
    if (prog) prog.textContent = msg || '';
    setStatus(msg || '');
  }
  function isPdfFile(file) {
    if (!file) return false;
    var name = String(file.name || '').toLowerCase();
    var typ = String(file.type || '').toLowerCase();
    return typ === 'application/pdf' || typ === 'application/x-pdf' || /\.pdf$/i.test(name);
  }
  function pdfEmptyMsg() { return '没抽到文字，扫描版或加密的 PDF 目前不行'; }
  function yieldTick() {
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
  }
  var pdfLibPromise = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfLibPromise) return pdfLibPromise;
    pdfLibPromise = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = 'vendor/pdfjs/pdf.min.js';
      s.onload = function () {
        var lib = window.pdfjsLib || window['pdfjs-dist/build/pdf'];
        if (!lib) { pdfLibPromise = null; reject(new Error('nopdfjs')); return; }
        resolve(lib);
      };
      s.onerror = function () { pdfLibPromise = null; reject(new Error('nopdfjs')); };
      document.head.appendChild(s);
    });
    return pdfLibPromise;
  }
  function preparePdfWorker(lib) {
    if (lib.__gaoshuWorker) return Promise.resolve(lib);
    lib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
    if (typeof fetch !== 'function' || typeof Blob === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) {
      lib.__gaoshuWorker = true;
      return Promise.resolve(lib);
    }
    return fetch('vendor/pdfjs/pdf.worker.min.js').then(function (res) {
      if (!res || !res.ok) throw new Error('worker');
      return res.text();
    }).then(function (src) {
      var blob = new Blob([src], { type: 'application/javascript' });
      lib.GlobalWorkerOptions.workerSrc = URL.createObjectURL(blob);
      lib.__gaoshuWorker = true;
      return lib;
    }).catch(function () {
      lib.GlobalWorkerOptions.workerSrc = 'vendor/pdfjs/pdf.worker.min.js';
      lib.__gaoshuWorker = true;
      return lib;
    });
  }
  function needsSpace(prev, next) {
    if (!prev || !next) return false;
    if (/\s$/.test(prev) || /^\s/.test(next)) return false;
    if (/[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF]$/.test(prev)) return false;
    if (/^[\u3400-\u9FFF\uF900-\uFAFF\u3040-\u30FF]/.test(next)) return false;
    return /[A-Za-z0-9)]$/.test(prev) || /^[A-Za-z0-9(]/.test(next);
  }
  function itemsToText(items) {
    var lines = [];
    var line = '';
    var lastY = null;
    for (var i = 0; i < (items || []).length; i++) {
      var it = items[i] || {};
      var s = String(it.str || '');
      var y = it.transform ? it.transform[5] : lastY;
      if (lastY != null && y != null && Math.abs(y - lastY) > 3 && line) {
        lines.push(line);
        line = '';
      }
      if (line && s && needsSpace(line, s)) line += ' ';
      line += s;
      if (it.hasEOL) {
        lines.push(line);
        line = '';
      }
      if (y != null) lastY = y;
    }
    if (line) lines.push(line);
    return lines.join('\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function countChars(text) {
    return String(text || '').replace(/\s+/g, '').length;
  }
  function isPasswordPdf(err) {
    if (!err) return false;
    var n = String(err.name || '');
    var m = String(err.message || err);
    return n === 'PasswordException' || /password/i.test(m);
  }
  function extractPdfText(file, onProgress) {
    return loadPdfJs().then(preparePdfWorker).then(function (lib) {
      return new Promise(function (resolve, reject) {
        var reader = new FileReader();
        reader.onload = function () { resolve(reader.result); };
        reader.onerror = function () { reject(new Error('read')); };
        reader.readAsArrayBuffer(file);
      }).then(function (buf) {
        var task = lib.getDocument({
          data: new Uint8Array(buf),
          cMapUrl: 'vendor/pdfjs/cmaps/',
          cMapPacked: true,
          disableAutoFetch: true,
          disableStream: true,
          isEvalSupported: false,
          useSystemFonts: true,
          verbosity: 0
        });
        return task.promise.then(function (doc) {
          var n = doc.numPages || 0;
          var parts = [];
          var i = 0;
          function next() {
            i++;
            if (i > n) {
              var done = { text: parts.join('\n\n').replace(/\n{3,}/g, '\n\n').trim(), pages: n };
              return (doc.destroy ? doc.destroy() : Promise.resolve()).then(function () { return done; }, function () { return done; });
            }
            if (onProgress) onProgress(i, n);
            return doc.getPage(i).then(function (page) {
              return page.getTextContent().then(function (tc) {
                var piece = itemsToText(tc && tc.items);
                if (piece) parts.push(piece);
                try { if (page.cleanup) page.cleanup(); } catch (e) {}
                return yieldTick().then(next);
              });
            });
          }
          return yieldTick().then(next);
        });
      });
    });
  }
  function extractPdfToSource(file) {
    var empty = pdfEmptyMsg();
    setGenProg('正在读取 PDF…');
    extractPdfText(file, function (i, n) {
      setGenProg('正在抽出文字… ' + i + '/' + n + ' 页');
    }).then(function (res) {
      var text = res && res.text ? res.text : '';
      if (!text) { toast(empty); setGenProg(empty); return; }
      var ta = $('#decksSource');
      if (ta) ta.value = text;
      var lab = $('#decksSrcName');
      if (lab) lab.textContent = file.name || '';
      var msg = '已抽出 ' + (res.pages || 0) + ' 页，约 ' + countChars(text) + ' 字';
      setGenProg(msg);
      toast(msg);
    }).catch(function (err) {
      var msg = isPasswordPdf(err) ? empty : '没能读出这份 PDF 里的文字';
      toast(msg);
      setGenProg(msg);
    });
  }
  function readTextFile(file, onOk) {
    if (!file) return;
    if (isPdfFile(file)) { toast('请选择卡片 JSON 文件'); return; }
    var reader = new FileReader();
    reader.onload = function () { onOk(String(reader.result || ''), file.name || ''); };
    reader.onerror = function () { toast('文件读取失败'); };
    reader.readAsText(file, 'utf-8');
  }

  function goPreviewFromText(text) {
    try {
      var data = parseCards(text);
    } catch (e) {
      toast('无法识别这份卡片');
      setStatus('请检查 JSON 格式');
      return;
    }
    if (!data.cards.length) {
      toast('没有可用的卡片');
      setStatus('需要至少一张含问和答的卡');
      return;
    }
    renderPreview(data);
  }

  function shortErr(e) {
    if (!e) return '生成失败，请稍后重试';
    if (e.type === 'noconfig') return '先配置 AI 接口';
    if (window.Socratic && window.Socratic.errText) {
      var t = window.Socratic.errText(e);
      if (t) return t.replace('追问没能完成，请检查网络后重试。', '请求失败，请稍后重试');
    }
    return '请求失败，请稍后重试';
  }

  function runGenerate() {
    if (genBusy) return;
    var srcEl = $('#decksSource'), prEl = $('#decksPrompt'), prog = $('#decksProg');
    var src = srcEl ? srcEl.value.trim() : '';
    var prompt = prEl ? prEl.value.trim() : '';
    if (!src) { toast('先粘贴或读取资料'); setStatus('先粘贴或读取资料再生成'); return; }
    if (!prompt) { toast('请填写提示词'); return; }
    var Soc = window.Socratic;
    if (!Soc || !Soc.cfgReady || !Soc.cfgReady(Soc.loadCfg && Soc.loadCfg())) {
      setStatus('还没有配置 AI 接口');
      toast('先配置 AI 接口');
      if (Soc && Soc.openCfg) Soc.openCfg();
      return;
    }
    savePrompt(prompt);
    var chunks = splitSource(src, CHUNK);
    var truncated = chunks.length > CHUNK_MAX;
    if (truncated) chunks = chunks.slice(0, CHUNK_MAX);
    genBusy = true;
    genAbort = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    var btn = $('#decksRun');
    if (btn) btn.disabled = true;
    var acc = [];
    var name = '';
    var i = 0;
    function say(t) { if (prog) prog.textContent = t; setStatus(t); }
    function finish(err) {
      genBusy = false;
      genAbort = null;
      if (btn) btn.disabled = false;
      if (err) { say(shortErr(err)); toast(shortErr(err)); return; }
      acc = uniqCards(acc);
      if (!acc.length) { say('没有读到可用的卡片'); toast('没有读到可用的卡片'); return; }
      if (truncated) say('资料较长，已按前 ' + CHUNK_MAX + ' 段生成，共 ' + acc.length + ' 张');
      else say('共 ' + acc.length + ' 张');
      renderPreview({ name: name || '我的卡堆', cards: acc });
      if (truncated) setStatus('资料较长，已按前 ' + CHUNK_MAX + ' 段生成');
    }
    function next() {
      if (i >= chunks.length) { finish(null); return; }
      say('正在生成 ' + (i + 1) + '/' + chunks.length + '…');
      var user = chunks.length > 1
        ? ('这是资料的第 ' + (i + 1) + '/' + chunks.length + ' 段，请只根据本段出卡，仍只输出 JSON。\n\n' + chunks[i])
        : chunks[i];
      Soc.complete([
        { role: 'system', content: prompt },
        { role: 'user', content: user }
      ], { temperature: 0.3, signal: genAbort && genAbort.signal }).then(function (text) {
        try {
          var part = parseCards(text);
          if (part.name && !name) name = part.name;
          acc = acc.concat(part.cards);
        } catch (e) { /* 本段解析失败就跳过，最后再统一提示 */ }
        i++;
        next();
      }).catch(function (e) {
        if (e && e.name === 'AbortError') { say(''); genBusy = false; if (btn) btn.disabled = false; return; }
        finish(e);
      });
    }
    next();
  }

  function commitPreview() {
    if (!preview) return;
    var nameEl = $('#decksNewName');
    var name = ((nameEl && nameEl.value) || preview.name || '我的卡堆').trim() || '我的卡堆';
    var picked = preview.cards.filter(function (c) {
      return c.on && String(c.q || '').trim() && String(c.a || '').trim();
    }).map(function (c) {
      var o = { q: String(c.q).trim(), a: String(c.a).trim() };
      if (c.t) o.t = c.t;
      if (c.s) o.s = c.s;
      if (c.star) o.star = true;
      if (c.core) o.core = true;
      return o;
    });
    if (!picked.length) { toast('请先选中要导入的卡片'); return; }
    var dest = 'new';
    var radios = document.getElementsByName('deckDest');
    for (var i = 0; i < radios.length; i++) if (radios[i].checked) dest = radios[i].value;
    var appendId = '';
    if (dest === 'append') {
      var sel = $('#decksAppendTo');
      appendId = sel ? sel.value : '';
      if (!appendId || !getDeck(appendId)) { toast('请选择要追加的卡堆'); return; }
    }
    var store = loadStore();
    var deck, added;
    if (dest === 'append') {
      deck = getDeckFrom(store, appendId);
      added = assignIds(deck.id, picked, nextSeq(deck.cards));
      deck.cards = (deck.cards || []).concat(added);
      deck.updated = Date.now();
      if (name && name !== '我的卡堆' && !deck.name) deck.name = name;
    } else {
      var id = newId();
      added = assignIds(id, picked, 1);
      deck = { id: id, name: name, created: Date.now(), updated: Date.now(), cards: added, learn: null };
      store.decks.push(deck);
    }
    if (!writeStore(store)) return;
    if (hooks && hooks.afterImport) hooks.afterImport(deck.id, dest === 'append');
    toast(dest === 'append' ? ('已追加 ' + added.length + ' 张') : ('已导入 ' + added.length + ' 张'));
    renderList();
  }

  function deleteDeck(id) {
    var d = getDeck(id);
    if (!d) return;
    confirmAsk('确定删除「' + (d.name || '未命名') + '」？卡堆和它的学习进度都会清掉，其他卡堆的进度不受影响。', function () {
      if (hooks && hooks.beforeDelete) hooks.beforeDelete(id);
      var o = loadStore();
      o.decks = o.decks.filter(function (x) { return x.id !== id; });
      if (o.active === id) o.active = BUILTIN;
      writeStore(o);
      if (hooks && hooks.afterDelete) hooks.afterDelete(id);
      toast('已删除该卡堆');
      renderList();
    });
  }

  function switchTo(id) {
    if (hooks && hooks.switchTo) hooks.switchTo(id);
    renderList();
  }

  function cardPreview(c) {
    return String(c && c.q || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48);
  }
  function renderManage(id) {
    var d = getDeck(id);
    if (!d) { renderList(); return; }
    pageMode = 'manage';
    lastView = 'manage';
    manageDeckId = id;
    setTitle(d.name || '未命名');
    setStatus('');
    var html = '<p class="deck-lead">改题面或删掉单张。进度仍跟这张卡走。</p>';
    (d.cards || []).forEach(function (c) {
      html += '<div class="deck-card-row">';
      html += '<div class="deck-card-q">' + esc(cardPreview(c) || '（无题面）') + '</div>';
      html += '<button class="deck-edit" type="button" data-card-edit="' + esc(c.id) + '">改</button>';
      html += '<button class="deck-del" type="button" data-card-del="' + esc(c.id) + '">删</button>';
      html += '</div>';
    });
    if (!(d.cards || []).length) html += '<p class="deck-lead">这套还没有卡片。</p>';
    html += '<div class="deck-acts"><button class="btn ghost" type="button" id="decksManageBack">返回卡堆列表</button></div>';
    $('#decksBody').innerHTML = html;
  }
  function renderEdit(deckId, cardId) {
    var d = getDeck(deckId);
    var c = null;
    ((d && d.cards) || []).forEach(function (x) { if (x.id === cardId) c = x; });
    if (!d || !c) { renderManage(deckId); return; }
    pageMode = 'edit';
    manageDeckId = deckId;
    editCardId = cardId;
    setTitle('改卡片');
    setStatus('');
    $('#decksBody').innerHTML =
      '<p class="deck-lead">改完进度仍跟这张卡走。</p>' +
      '<label class="deck-lb" for="decksEditQ">题面</label>' +
      '<textarea id="decksEditQ" rows="5">' + esc(c.q) + '</textarea>' +
      '<label class="deck-lb" for="decksEditA">答案</label>' +
      '<textarea id="decksEditA" rows="7">' + esc(c.a) + '</textarea>' +
      '<div class="deck-acts">' +
        '<button class="btn ghost" type="button" id="decksEditCancel">取消</button>' +
        '<button class="btn primary" type="button" id="decksEditSave">保存</button>' +
      '</div>';
  }
  function writeDeck(d) {
    var o = loadStore();
    o.decks = (o.decks || []).map(function (x) { return x.id === d.id ? d : x; });
    writeStore(o);
  }
  function saveCardEdit() {
    var d = getDeck(manageDeckId);
    if (!d) return;
    var qEl = $('#decksEditQ'), aEl = $('#decksEditA');
    var q = qEl ? String(qEl.value || '') : '';
    var a = aEl ? String(aEl.value || '') : '';
    if (!q.trim() || !a.trim()) { toast('题面和答案都不能空'); return; }
    var found = false;
    (d.cards || []).forEach(function (c) {
      if (c.id === editCardId) { c.q = q; c.a = a; found = true; }
    });
    if (!found) { toast('找不到这张卡'); return; }
    d.updated = Date.now();
    writeDeck(d);
    if (hooks && hooks.afterChange) hooks.afterChange(d.id);
    toast('已保存');
    renderManage(d.id);
  }
  function deleteOneCard(deckId, cardId) {
    var d = getDeck(deckId);
    if (!d) return;
    confirmAsk('删掉这张卡片？删除后不能恢复。', function () {
      d.cards = (d.cards || []).filter(function (c) { return c.id !== cardId; });
      d.updated = Date.now();
      writeDeck(d);
      if (hooks && hooks.afterChange) hooks.afterChange(d.id);
      toast('已删掉这张卡');
      renderManage(d.id);
    });
  }
  function exportAll() {
    var store = loadStore();
    return {
      decks: (store.decks || []).map(function (d) {
        return {
          id: d.id,
          name: d.name,
          created: d.created,
          updated: d.updated,
          cards: d.cards || [],
          learn: d.learn || {}
        };
      }),
      prompt: typeof store.prompt === 'string' ? store.prompt : '',
      active: store.active || BUILTIN
    };
  }
  function replaceAll(data) {
    data = data || {};
    var store = emptyStore();
    store.prompt = typeof data.prompt === 'string' ? data.prompt : store.prompt;
    store.decks = (data.decks || []).map(function (d) {
      return {
        id: d.id,
        name: d.name,
        created: d.created,
        updated: d.updated,
        cards: d.cards || [],
        learn: d.learn || {}
      };
    });
    store.active = data.active || BUILTIN;
    if (store.active !== BUILTIN && !store.decks.some(function (d) { return d.id === store.active; })) {
      store.active = BUILTIN;
    }
    writeStore(store);
    return store;
  }

  function back() {
    if (pageMode === 'preview') {
      if (lastView === 'import') renderImport();
      else if (lastView === 'generate') renderGenerate();
      else renderList();
      return true;
    }
    if (pageMode === 'generate' || pageMode === 'import' || pageMode === 'manage') {
      renderList();
      return true;
    }
    if (pageMode === 'edit') {
      renderManage(manageDeckId);
      return true;
    }
    hidePage();
    return true;
  }

  function onBodyClick(e) {
    var t = e.target.closest('button, input, label');
    if (!t) return;
    if (t.id === 'decksGoGen') { renderGenerate(); return; }
    if (t.id === 'decksGoImp') { renderImport(); return; }
    if (t.id === 'decksOpenCfg') {
      if (window.Socratic && window.Socratic.openCfg) window.Socratic.openCfg();
      return;
    }
    if (t.id === 'decksResetPrompt') {
      var ta = $('#decksPrompt');
      if (ta) ta.value = DEFAULT_PROMPT;
      savePrompt(DEFAULT_PROMPT);
      toast('已恢复默认提示词');
      return;
    }
    if (t.id === 'decksRun') { runGenerate(); return; }
    if (t.id === 'decksPickSrc') { var f = $('#decksSrcFile'); if (f) f.click(); return; }
    if (t.id === 'decksPickImp') { var g = $('#decksImpFile'); if (g) g.click(); return; }
    if (t.id === 'decksImpGo') {
      var tx = $('#decksImpText');
      goPreviewFromText(tx ? tx.value : '');
      return;
    }
    if (t.id === 'decksSelAll') {
      if (!preview) return;
      var allOn = preview.cards.every(function (c) { return c.on; });
      preview.cards.forEach(function (c) { c.on = !allOn; });
      paintPreviewList();
      var b = $('#decksSelAll');
      if (b) b.textContent = allOn ? '全选' : '取消全选';
      return;
    }
    if (t.id === 'decksCommit') { commitPreview(); return; }
    if (t.id === 'decksManageBack') { renderList(); return; }
    if (t.id === 'decksEditCancel') { renderManage(manageDeckId); return; }
    if (t.id === 'decksEditSave') { saveCardEdit(); return; }
    var sw = t.getAttribute('data-switch');
    if (sw) { switchTo(sw); return; }
    var edit = t.getAttribute('data-edit');
    if (edit) { renderManage(edit); return; }
    var cardEdit = t.getAttribute('data-card-edit');
    if (cardEdit) { renderEdit(manageDeckId, cardEdit); return; }
    var cardDel = t.getAttribute('data-card-del');
    if (cardDel) { deleteOneCard(manageDeckId, cardDel); return; }
    var del = t.getAttribute('data-del');
    if (del) { deleteDeck(del); return; }
  }
  function onFileChange(e) {
    if (e.target.id === 'decksSrcFile') {
      var srcFile = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!srcFile) return;
      if (isPdfFile(srcFile)) { extractPdfToSource(srcFile); return; }
      readTextFile(srcFile, function (text, name) {
        /* 若读入的是已生成的卡片 JSON，直接进预览 */
        try {
          var data = parseCards(text);
          if (data.cards.length) { renderPreview(data); return; }
        } catch (err) { /* 当资料文本处理 */ }
        var ta = $('#decksSource');
        if (ta) ta.value = text;
        var lab = $('#decksSrcName');
        if (lab) lab.textContent = name || '';
        toast('已读入文件');
      });
      return;
    }
    if (e.target.id === 'decksImpFile') {
      readTextFile(e.target.files && e.target.files[0], function (text) {
        var ta = $('#decksImpText');
        if (ta) ta.value = text;
        toast('已读入文件');
      });
      e.target.value = '';
    }
  }

  function init(h) {
    hooks = h || {};
    var p = page();
    if (!p || p.__decksBound) return;
    p.__decksBound = true;
    p.addEventListener('click', onBodyClick);
    p.addEventListener('change', onFileChange);
    var backBtn = $('#decksBack');
    if (backBtn) backBtn.addEventListener('click', function () { back(); });
  }

  var api = {
    STORE_KEY: STORE_KEY,
    BUILTIN: BUILTIN,
    BUILTIN_NAME: BUILTIN_NAME,
    DEFAULT_PROMPT: DEFAULT_PROMPT,
    parseCards: parseCards,
    extractJson: extractJson,
    normalizeCard: normalizeCard,
    splitSource: splitSource,
    buildIndex: buildIndex,
    assignIds: assignIds,
    peekActive: peekActive,
    getDeck: getDeck,
    listDecks: listDecks,
    getPrompt: getPrompt,
    savePrompt: savePrompt,
    setActive: setActive,
    saveLearning: saveLearning,
    loadStore: loadStore,
    exportAll: exportAll,
    replaceAll: replaceAll,
    init: init,
    open: function () { openAt('list'); },
    openGenerate: function () { openAt('generate'); },
    openImport: function () { openAt('import'); },
    isOpen: isOpen,
    back: back,
    close: hidePage
  };

  if (typeof root !== 'undefined') root.CustomDecks = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
