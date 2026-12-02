/* 个人复习日志与遗忘曲线（本机、有界）。
 * 绿线：艾宾浩斯 1913/1885 节省量参考公式，不是回忆概率、不是本机数据。
 * 红线：仅用本机延迟回忆样本；不足不画线。不实现论文 DHP/SSP 训练器。 */
(function (root) {
  'use strict';

  var MAX = 800;
  var MIN_IV = 2 * 60 * 1000;
  var MAX_IV = 180 * 24 * 60 * 60 * 1000;
  var FIT_MIN_N = 12;
  var FIT_MIN_BINS = 3;
  var BIN_MIN_N = 2;

  /* Ebbinghaus, Memory (1913 transl. of 1885), Ch.7:
   * b = 100k / ((log10 t)^c + k), t in minutes, k=1.84, c=1.25.
   * b is percent savings, not recall probability. */
  var EBB_K = 1.84, EBB_C = 1.25;
  var EBB_T_MIN = Math.round(19.8 * 60 * 1000);
  var EBB_T_MAX = 31 * 24 * 60 * 60 * 1000;

  var BINS = [
    2 * 60 * 1000,
    10 * 60 * 1000,
    30 * 60 * 1000,
    2 * 3600 * 1000,
    8 * 3600 * 1000,
    24 * 3600 * 1000,
    2 * 24 * 3600 * 1000,
    4 * 24 * 3600 * 1000,
    7 * 24 * 3600 * 1000,
    14 * 24 * 3600 * 1000,
    30 * 24 * 3600 * 1000,
    60 * 24 * 3600 * 1000,
    180 * 24 * 3600 * 1000
  ];

  function num(x) { x = Number(x); return isFinite(x) ? x : 0; }
  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }

  function ebbingsSavings(tMs) {
    var tMin = num(tMs) / 60000;
    if (!(tMin > 1)) return null;
    var L = Math.log(tMin) / Math.LN10;
    if (!(L > 0)) return null;
    return EBB_K / (Math.pow(L, EBB_C) + EBB_K);
  }

  function formatSpan(ms) {
    ms = num(ms);
    if (ms < 60 * 1000) return Math.max(1, Math.round(ms / 1000)) + '秒';
    if (ms < 90 * 60 * 1000) return (Math.round(ms / 6000) / 10) + '分钟';
    if (ms < 36 * 3600 * 1000) return (Math.round(ms / 360000) / 10) + '小时';
    return (Math.round(ms / 8640000) / 10) + '天';
  }

  function cleanEvent(e) {
    if (!e || typeof e !== 'object') return null;
    var id = e.id == null ? '' : String(e.id);
    var t = Math.round(num(e.t));
    var prev = Math.round(num(e.prev));
    var iv = Math.round(num(e.iv));
    if (t <= 0) return null;
    if (prev < 0) prev = 0;
    if (!iv && prev > 0) iv = t - prev;
    var r = e.r === 1 || e.r === true || e.r === '1' || e.r === 'know' ? 1 : 0;
    if (e.r === 0 || e.r === false || e.r === '0' || e.r === 'forget') r = 0;
    return { id: id, t: t, prev: prev, iv: iv, r: r };
  }

  function normalize(list) {
    var out = [];
    if (!Array.isArray(list)) return out;
    list.forEach(function (e) {
      var x = cleanEvent(e);
      if (x) out.push(x);
    });
    out.sort(function (a, b) { return a.t - b.t; });
    return out;
  }

  function capList(list, alreadyCapped) {
    list = normalize(list);
    var capped = !!alreadyCapped;
    if (list.length > MAX) {
      list = list.slice(list.length - MAX);
      capped = true;
    }
    return { list: list, capped: capped };
  }

  function append(list, ev, alreadyCapped) {
    var x = cleanEvent(ev);
    var cap = capList(list, alreadyCapped);
    if (!x) return { list: cap.list, capped: cap.capped, added: false };
    cap.list.push(x);
    if (cap.list.length > MAX) {
      cap.list = cap.list.slice(cap.list.length - MAX);
      cap.capped = true;
    }
    return { list: cap.list, capped: cap.capped, added: true };
  }

  function popIfLast(list, id, t) {
    list = normalize(list);
    if (!list.length) return list;
    var last = list[list.length - 1];
    if (String(last.id) === String(id) && (!t || Math.abs(last.t - t) < 2)) list.pop();
    return list;
  }

  function isSample(e) {
    e = cleanEvent(e);
    if (!e || !e.prev || e.iv < MIN_IV || e.iv > MAX_IV) return false;
    if (e.t - e.prev !== e.iv && Math.abs((e.t - e.prev) - e.iv) > 1000) {
      /* tolerate 1s clock skew; otherwise require recorded iv */
      if (Math.abs((e.t - e.prev) - e.iv) > 2000) return false;
    }
    return true;
  }

  function samples(list) {
    return normalize(list).filter(isSample);
  }

  function binOf(iv) {
    var i;
    for (i = 0; i < BINS.length; i++) if (iv <= BINS[i]) return i;
    return -1;
  }

  function binSamples(pts) {
    var buckets = BINS.map(function (hi, i) {
      return { i: i, lo: i ? BINS[i - 1] : MIN_IV, hi: hi, n: 0, k: 0, mid: 0, p: null };
    });
    pts.forEach(function (e) {
      var b = binOf(e.iv);
      if (b < 0) return;
      buckets[b].n++;
      buckets[b].k += e.r ? 1 : 0;
    });
    return buckets.filter(function (b) {
      if (b.n < 1) return false;
      b.p = b.k / b.n;
      b.mid = Math.sqrt(b.lo * b.hi);
      return true;
    });
  }

  /* Weighted least-squares of p=2^{-t/h} on bins with 0<p<1 and n>=BIN_MIN_N. */
  function fitHalfLife(pts) {
    pts = pts || [];
    var bins = binSamples(pts);
    var used = bins.filter(function (b) { return b.n >= BIN_MIN_N && b.p > 0 && b.p < 1; });
    if (pts.length < FIT_MIN_N || used.length < FIT_MIN_BINS) {
      return { ok: false, n: pts.length, bins: bins, h: null, tMin: null, tMax: null };
    }
    var tMin = pts[0].iv, tMax = pts[0].iv;
    pts.forEach(function (e) {
      if (e.iv < tMin) tMin = e.iv;
      if (e.iv > tMax) tMax = e.iv;
    });
    var lo = Math.log(Math.max(tMin / 4, MIN_IV));
    var hi = Math.log(tMax * 8);
    var bestH = null, bestErr = Infinity;
    var steps = 48, i;
    for (i = 0; i <= steps; i++) {
      var h = Math.exp(lo + (hi - lo) * i / steps);
      var err = 0, wsum = 0;
      used.forEach(function (b) {
        var pred = Math.pow(2, -b.mid / h);
        var w = b.n;
        err += w * (b.p - pred) * (b.p - pred);
        wsum += w;
      });
      err = wsum ? err / wsum : Infinity;
      if (err < bestErr) { bestErr = err; bestH = h; }
    }
    if (!(bestH > 0) || !isFinite(bestH)) {
      return { ok: false, n: pts.length, bins: bins, h: null, tMin: tMin, tMax: tMax };
    }
    return { ok: true, n: pts.length, bins: bins, h: bestH, tMin: tMin, tMax: tMax, err: bestErr };
  }

  function summarize(list, capped) {
    var pts = samples(list);
    var fit = fitHalfLife(pts);
    var msg;
    if (!pts.length) {
      msg = '记录不足，复习后逐步生成。首学与过短/异常间隔不计入。';
    } else if (!fit.ok) {
      msg = '已有 ' + pts.length + ' 个自报样本，尚未达到拟合所需（至少 ' + FIT_MIN_N + ' 条且 3 个时段有重复）。图中只画真实点。';
    } else {
      msg = '红虚线是半衰期估计 p=2^(−Δt/h)，h≈' + formatSpan(fit.h) + '，n=' + fit.n +
        '，间隔 ' + formatSpan(fit.tMin) + '–' + formatSpan(fit.tMax) + '。散点为真实自报，同一间隔档的样本按条数合并显示。这是估计，不是脑内实测。';
    }
    if (capped) msg += ' 日志只保留最近 ' + MAX + ' 条，不是全部历史。';
    return { n: pts.length, points: pts, fit: fit, message: msg, capped: !!capped };
  }

  var GREEN_CAPTION = '绿色实线是艾宾浩斯节省量参考（1913 年英译本，原著 1885）：b=k/((log₁₀ t)^c+k)，t 为分钟，k=1.84，c=1.25。只在他实测的约 20 分钟–31 天范围画实线。节省量不是「记得」的概率，也不是你的数据，仅作时间形态对照。';
  var EMPTY_CAPTION = '记录不足，复习后逐步生成。横轴是上次复习到这次自报的间隔，纵轴是自报记得的比例。';

  function pointReadout(e, n, k) {
    if (!e) return '';
    n = Number(n);
    k = Number(k);
    var s = '间隔 ' + formatSpan(e.iv);
    if (n > 1 && isFinite(k)) {
      s += ' · 该档 ' + n + ' 条，记得 ' + k + ' 条（' + Math.round(100 * k / n) + '%）';
    } else {
      s += ' · 自报' + (e.r ? '记得' : '忘记');
    }
    return s;
  }

  /* 与 forgetChartSVG 共用上下边距，便于左侧固定纵轴与曲线对齐。 */
  function forgetPlotPads(opts) {
    opts = opts || {};
    return {
      L: opts.hideY ? (opts.L != null ? opts.L : 12) : (opts.L != null ? opts.L : 36),
      R: opts.R != null ? opts.R : 12,
      T: opts.T != null ? opts.T : 18,
      B: opts.B != null ? opts.B : 36
    };
  }
  function forgetYAxisSVG(H, opts) {
    opts = opts || {};
    var pads = forgetPlotPads(opts);
    var T = pads.T, B = pads.B, yw = opts.yWidth || 40;
    var ih = H - T - B;
    function yOf(p) { return T + ih * (1 - Math.max(0, Math.min(1, p))); }
    var s = '';
    [0, 0.5, 1].forEach(function (p) {
      var y = yOf(p);
      s += '<text class="viz-axis" x="' + (yw - 6) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end">' + (p * 100) + '%</text>';
    });
    return '<svg class="viz-svg mem-chart-y-svg" viewBox="0 0 ' + yw + ' ' + H + '" width="100%" height="100%" aria-hidden="true">' + s + '</svg>';
  }

  /* SVG on a tall board (same viewBox spirit as other memory charts). */
  function forgetChartSVG(sum, selected, opts) {
    sum = sum || { n: 0, points: [], fit: { ok: false, bins: [] } };
    opts = opts || {};
    var W = opts.w || 320, H = opts.h || 260;
    var pads = forgetPlotPads(opts);
    var L = pads.L, R = pads.R, T = pads.T, B = pads.B;
    var iw = W - L - R, ih = H - T - B;
    var t0 = MIN_IV, t1 = EBB_T_MAX;
    if (sum.points && sum.points.length) {
      sum.points.forEach(function (e) {
        if (e.iv < t0) t0 = Math.max(MIN_IV, e.iv);
        if (e.iv > t1) t1 = Math.min(MAX_IV, e.iv);
      });
    }
    if (opts.tMax && opts.tMax > t1) t1 = opts.tMax;
    if (t1 <= t0) t1 = t0 * 8;
    function xOf(t) {
      var a = Math.log(t0), b = Math.log(t1);
      return L + iw * (Math.log(clamp(t, t0, t1)) - a) / (b - a || 1);
    }
    function yOf(p) { return T + ih * (1 - clamp(p, 0, 1)); }

    var ticks = (opts.wideTicks ? [
      { t: 10 * 60 * 1000, lab: '10分' },
      { t: 60 * 60 * 1000, lab: '1时' },
      { t: 24 * 3600 * 1000, lab: '1天' },
      { t: 3 * 24 * 3600 * 1000, lab: '3天' },
      { t: 7 * 24 * 3600 * 1000, lab: '7天' },
      { t: 14 * 24 * 3600 * 1000, lab: '14天' },
      { t: 30 * 24 * 3600 * 1000, lab: '30天' },
      { t: 60 * 24 * 3600 * 1000, lab: '60天' },
      { t: 90 * 24 * 3600 * 1000, lab: '90天' },
      { t: 180 * 24 * 3600 * 1000, lab: '180天' },
      { t: 365 * 24 * 3600 * 1000, lab: '1年' }
    ] : [
      { t: 10 * 60 * 1000, lab: '10分' },
      { t: 60 * 60 * 1000, lab: '1时' },
      { t: 24 * 3600 * 1000, lab: '1天' },
      { t: 7 * 24 * 3600 * 1000, lab: '7天' },
      { t: 30 * 24 * 3600 * 1000, lab: '30天' }
    ]).filter(function (tk) { return tk.t >= t0 / 1.2 && tk.t <= t1 * 1.2; });

    var axis = '';
    ticks.forEach(function (tk) {
      var x = xOf(tk.t);
      axis += '<line class="viz-grid" x1="' + x.toFixed(1) + '" y1="' + T + '" x2="' + x.toFixed(1) + '" y2="' + (T + ih) + '"/>';
      axis += '<text class="viz-axis" x="' + x.toFixed(1) + '" y="' + (H - 10) + '" text-anchor="middle">' + tk.lab + '</text>';
    });
    [0, 0.5, 1].forEach(function (p) {
      var y = yOf(p);
      axis += '<line class="viz-grid" x1="' + L + '" y1="' + y.toFixed(1) + '" x2="' + (W - R) + '" y2="' + y.toFixed(1) + '"/>';
      if (!opts.hideY) {
        axis += '<text class="viz-axis" x="' + (L - 4) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end">' + (p * 100) + '%</text>';
      }
    });

    var gpts = [], t;
    for (t = EBB_T_MIN; t <= EBB_T_MAX && t <= t1 * 1.05; t *= 1.12) {
      var s = ebbingsSavings(t);
      if (s == null) continue;
      if (t < t0 && t !== EBB_T_MIN) continue;
      gpts.push({ x: xOf(t), y: yOf(s) });
    }
    var send = ebbingsSavings(Math.min(EBB_T_MAX, t1));
    if (send != null) gpts.push({ x: xOf(Math.min(EBB_T_MAX, t1)), y: yOf(send) });
    var green = '';
    if (gpts.length > 1) {
      var d = gpts.map(function (p, i) { return (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ');
      green = '<path class="viz-forget-ref" d="' + d + '" fill="none"/>';
    }

    var red = '';
    if (sum.fit && sum.fit.ok && sum.fit.h) {
      var rpts = [], u;
      var a = Math.max(t0, sum.fit.tMin), b = Math.min(t1, sum.fit.tMax);
      if (b > a) {
        for (u = 0; u <= 24; u++) {
          var tt = Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * u / 24);
          rpts.push({ x: xOf(tt), y: yOf(Math.pow(2, -tt / sum.fit.h)) });
        }
        red = '<path class="viz-forget-mine" d="' + rpts.map(function (p, i) {
          return (i ? 'L' : 'M') + p.x.toFixed(1) + ' ' + p.y.toFixed(1);
        }).join(' ') + '" fill="none"/>';
      }
    }

    /* 按「间隔档」合并，纵坐标画这一档的留存率。
     * 旧画法按 (档, 结果) 分成两组，导致所有点只落在 100% 和 0% 两条水平线上——
     * 数据再多看着也像没有，这是「图太单薄」的根因。
     * 现在一档一个点：y = 记得数/条数，半径随条数缓慢增大，点选仍报「该档 n 条、记得 k 条」。 */
    var dots = '';
    var gmap = {}, groups = [];
    (sum.points || []).forEach(function (e, i) {
      var b = binOf(e.iv);
      var key = b < 0 ? 'x' + Math.round(e.iv / 1000) : 'b' + b;
      var g = gmap[key];
      if (!g) { g = { n: 0, k: 0, sx: 0, i: i }; gmap[key] = g; groups.push(g); }
      g.n++;
      g.k += e.r ? 1 : 0;
      g.sx += e.iv;
    });
    groups.sort(function (a, b) { return a.sx / a.n - b.sx / b.n; });
    groups.forEach(function (g) {
      var p = g.k / g.n;
      var cx = xOf(g.sx / g.n);
      var cy = yOf(p);
      var rad = 2.5 + 0.55 * Math.log(g.n) / Math.LN2;
      if (rad > 6.4) rad = 6.4;
      var on = selected === g.i ? ' is-on' : '';
      dots += '<g class="viz-node viz-forget-pt' + on + '" data-viz="forget" data-i="' + g.i +
        '" data-n="' + g.n + '" data-k="' + g.k + '">' +
        '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="9" class="viz-hit"/>' +
        '<circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="' + rad.toFixed(2) + '" class="viz-forget-dot"/>' +
        '</g>';
    });

    var empty = '';
    if (!(sum.points && sum.points.length)) {
      empty = '<text class="viz-axis" x="' + (L + iw / 2).toFixed(1) + '" y="' + (T + ih / 2).toFixed(1) +
        '" text-anchor="middle">记录不足，复习后逐步生成</text>';
    }

    return '<svg class="viz-svg" viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="100%" role="img" aria-label="遗忘曲线">' +
      axis + green + red + dots + empty + '</svg>';
  }

  var api = {
    MAX: MAX,
    MIN_IV: MIN_IV,
    MAX_IV: MAX_IV,
    FIT_MIN_N: FIT_MIN_N,
    EBB_K: EBB_K,
    EBB_C: EBB_C,
    EBB_T_MIN: EBB_T_MIN,
    EBB_T_MAX: EBB_T_MAX,
    GREEN_CAPTION: GREEN_CAPTION,
    EMPTY_CAPTION: EMPTY_CAPTION,
    ebbingsSavings: ebbingsSavings,
    formatSpan: formatSpan,
    cleanEvent: cleanEvent,
    normalize: normalize,
    capList: capList,
    append: append,
    popIfLast: popIfLast,
    isSample: isSample,
    samples: samples,
    binSamples: binSamples,
    fitHalfLife: fitHalfLife,
    summarize: summarize,
    pointReadout: pointReadout,
    forgetChartSVG: forgetChartSVG,
    forgetPlotPads: forgetPlotPads,
    forgetYAxisSVG: forgetYAxisSVG
  };

  root.Reviews = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
