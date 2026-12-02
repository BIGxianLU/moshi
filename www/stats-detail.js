/* 统计详页（点「记忆」页图表进入的大图层）：本机数据的多维视图。
 *
 * 口径铁律（与项目其它统计模块一致）：
 *   ① 只画真实可推算的量，绝不补历史、绝不把没记录的日子当 0；
 *   ② 「本机实测」「模型估计」「理论参考」「计划预测」四类必须分别标注，
 *      不把估计画成实测，不把复习计划画成记忆保留率；
 *   ③ 复习日志有 800 条上限且 11/23 重置过卡片进度，任何跨日重建都要写明口径。
 *
 * 纯函数，无 DOM 依赖，Node 与页面共用。调用方负责上色（sd-* 类名）。
 */
(function (root) {
  'use strict';

  var DAY = 86400000;
  var FORECAST_DAYS = 11;      /* 遗忘曲线：今天起未来 11 天 */
  var PAST_DAYS = 13;          /* 学习情况：今天之前 13 天 + 今天 */
  var FUTURE_DAYS = 7;         /* 学习情况：未来 7 天到期预测 */
  var TREND_DAYS = 14;         /* 记忆持久度：近 14 天新学 */

  function Sch() { return root.Schedule || null; }
  function Rev() { return root.Reviews || null; }
  function MM() { return root.MemModel || null; }
  function Viz() { return root.StatsViz || null; }

  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d || 0); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function pct(a, b) { return b > 0 ? Math.round(1000 * a / b) / 10 : 0; }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function parseDay(s) {
    var p = String(s || '').split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }
  function shiftDay(day, n) {
    var d = parseDay(day); d.setDate(d.getDate() + n); return dayKey(d);
  }
  function dayDiff(a, b) {
    return Math.round((Date.UTC(parseDay(a).getFullYear(), parseDay(a).getMonth(), parseDay(a).getDate()) -
      Date.UTC(parseDay(b).getFullYear(), parseDay(b).getMonth(), parseDay(b).getDate())) / DAY);
  }
  function mondayOf(day) {
    var d = parseDay(day), w = d.getDay();
    d.setDate(d.getDate() - (w === 0 ? 6 : w - 1));
    return dayKey(d);
  }
  function monthShift(day, n) {
    var p = String(day).split('-');
    var d = new Date(Number(p[0]), Number(p[1]) - 1 + n, 1);
    return dayKey(d);
  }
  function spanLab(ms) {
    ms = num(ms, 0);
    if (ms < 3600000) return Math.round(ms / 60000) + '分';
    if (ms < DAY) return Math.round(ms / 3600000) + '时';
    return Math.round(ms / DAY) + '天';
  }
  /* 纵轴 5 条网格（4 等分）：先选一个整数步长，再乘 4 当上限，
     这样 0 / step / 2step / 3step / 4step 全是整数，不会出现 13、38、63 这种刻度。 */
  function niceStep(v) {
    if (!(v > 0)) return 1;
    var e = Math.pow(10, Math.floor(Math.log(v) / Math.LN10));
    var m = v / e;
    var s = m <= 1 ? 1 : m <= 1.5 ? 1.5 : m <= 2 ? 2 : m <= 2.5 ? 2.5 :
            m <= 3 ? 3 : m <= 4 ? 4 : m <= 5 ? 5 : m <= 6 ? 6 : m <= 8 ? 8 : 10;
    return Math.max(1, Math.round(s * e));
  }
  function niceMax(v) {
    /* 空态也要给 4 的倍数，否则 0/2.5/5/7.5/10 会显示成 0/3/5/8/10 */
    if (!(v > 0)) return 8;
    var max = niceStep(v / 4) * 4;
    return max < v ? niceStep((v + 1) / 4) * 4 : max;
  }

  /* ------------------------------------------------------------------ *
   * 通用输入整理
   * ------------------------------------------------------------------ */
  function cardId(c) { return typeof c === 'string' ? c : (c && c.id); }
  function isStudied(p) {
    var S = Sch();
    if (S && S.hasHistory) return S.hasHistory(p);
    return !!(p && (num(p.s) || num(p.k) || num(p.f) || num(p.b) || num(p.d)));
  }
  function boxOf(p) {
    var S = Sch(), max = (S && S.BOX_MAX) || 8;
    return clamp(Math.floor(num(p && p.b, 0)), 0, max);
  }
  function intervalMsOf(b) {
    var S = Sch();
    var arr = (S && S.INTERVALS) || [0, 600000, DAY, 3 * DAY, 7 * DAY, 30 * DAY, 60 * DAY, 120 * DAY, 180 * DAY];
    return arr[clamp(b, 0, arr.length - 1)];
  }
  function boxLabels() {
    var S = Sch();
    return (S && S.BOX_LABELS) || ['10分钟', '1天', '3天', '7天', '30天', '60天', '120天', '180天'];
  }

  /* 已学卡列表：id / b 档 / 模型半衰期 h（天）/ 距上次复习天数 */
  function studiedCards(ctx) {
    var out = [], now = ctx.now;
    (ctx.cards || []).forEach(function (c) {
      var id = cardId(c);
      if (!id) return;
      var p = (ctx.progress || {})[id];
      if (!isStudied(p)) return;
      var lt = num(p && p.lt, 0);
      var d = num(p && p.d, 0);
      var h = num(p && p.h, 0);
      if (!(lt > 0) && d > 0) lt = d - intervalMsOf(boxOf(p));
      out.push({
        id: id, b: boxOf(p), h: h > 0 ? h : 0,
        gapDays: lt > 0 ? Math.max(0, (now - lt) / DAY) : 0,
        due: d, dueDay: d > now ? dayKey(new Date(d)) : ''
      });
    });
    return out;
  }

  /* ------------------------------------------------------------------ *
   * ① 遗忘曲线：未来 11 天保留率 + 本机分档实测
   * ------------------------------------------------------------------ */
  function buildForget(ctx, cards) {
    var R = Rev(), M = MM();
    var sum = R ? R.summarize(ctx.reviews || [], ctx.reviewsCapped) : { n: 0, points: [], fit: { ok: false, bins: [] }, message: '' };
    var bins = (R && R.binSamples) ? R.binSamples(sum.points || []) : [];
    var rows = bins.map(function (b) {
      return {
        label: spanLab(b.lo) + '–' + spanLab(b.hi),
        lo: b.lo, hi: b.hi, n: b.n, k: b.k, p: b.p,
        days: Math.sqrt(b.lo * b.hi) / DAY
      };
    });

    /* 模型估计：逐卡 p=2^(-(距上次复习 + Δt)/h)，再对全库取平均。
       用的是 memmodel.js 在线维护的 h；明确标成「模型估计」，不是实测。 */
    var withH = cards.filter(function (c) { return c.h > 0; });
    var est = [], ref = [], i, acc;
    for (i = 0; i <= FORECAST_DAYS; i++) {
      acc = 0;
      withH.forEach(function (c) {
        acc += (M && M.recallProb)
          ? M.recallProb(c.h, c.gapDays + i)
          : Math.pow(2, -(c.gapDays + i) / c.h);
      });
      est.push(withH.length ? acc / withH.length : null);
    }
    for (i = 0; i <= FORECAST_DAYS; i++) {
      ref.push(i === 0 ? 1 : (R && R.ebbingsSavings ? clamp(R.ebbingsSavings(i * DAY), 0, 1) : null));
    }
    /* 本机实测拟合：只在 Reviews.fit.ok（≥12 样本、3 个时段有重复）时画 */
    var fitted = null;
    if (sum.fit && sum.fit.ok && sum.fit.h > 0) {
      fitted = [];
      for (i = 0; i <= FORECAST_DAYS; i++) fitted.push(Math.pow(2, -(i * DAY) / sum.fit.h));
    }
    /* 落在 0–11 天内的实测分档，画成散点；更久的档全列在明细表里 */
    var dots = rows.filter(function (r) { return r.days <= FORECAST_DAYS + 0.5; }).map(function (r, ix) {
      return { x: r.days, y: r.p, n: r.n, k: r.k, label: r.label, i: ix };
    });

    var hVals = withH.map(function (c) { return c.h; }).sort(function (a, b) { return a - b; });
    return {
      ref: ref, est: est, fitted: fitted, dots: dots, rows: rows,
      sampleN: sum.n || 0,
      capped: !!ctx.reviewsCapped,
      hMedian: hVals.length ? hVals[Math.floor(hVals.length / 2)] : null,
      hCards: withH.length,
      fitH: (sum.fit && sum.fit.ok) ? sum.fit.h : null,
      message: sum.message || '',
      hasEst: withH.length > 0,
      hasFit: !!fitted,
      lastRef: ref[FORECAST_DAYS], lastEst: est[FORECAST_DAYS]
    };
  }

  /* ------------------------------------------------------------------ *
   * ② 学习情况：过去判定（实测）+ 未来到期（计划预测）
   * ------------------------------------------------------------------ */
  function dueByDay(cards, now) {
    var out = {}, overdue = 0;
    cards.forEach(function (c) {
      if (c.due && c.due <= now) overdue++;
      else if (c.dueDay) out[c.dueDay] = (out[c.dueDay] || 0) + 1;
    });
    return { byDay: out, overdue: overdue };
  }

  function buildStudy(ctx, cards) {
    var period = ctx.period === 'week' || ctx.period === 'month' ? ctx.period : 'day';
    var today = ctx.day;
    var due = dueByDay(cards, ctx.now);
    var slots = [], i, key, rec;

    if (period === 'day') {
      for (i = -PAST_DAYS; i <= FUTURE_DAYS; i++) {
        key = shiftDay(today, i);
        slots.push(makeSlot(key, i, ctx, due, false));
      }
    } else if (period === 'week') {
      var thisWeek = mondayOf(today);
      for (i = -7; i <= 3; i++) {
        key = mondayOf(shiftDay(thisWeek, i * 7));
        slots.push(makeRangeSlot(key, shiftDay(key, 6), i, ctx, due, 'week'));
      }
    } else {
      var thisMonth = today.slice(0, 7) + '-01';
      for (i = -5; i <= 2; i++) {
        key = monthShift(thisMonth, i);
        var next = monthShift(key, 1);
        slots.push(makeRangeSlot(key, shiftDay(next, -1), i, ctx, due, 'month'));
      }
    }

    var maxV = 0;
    slots.forEach(function (s) { if (s.total > maxV) maxV = s.total; });
    var max = niceMax(maxV);

    /* 图例数值：全部来自本机状态，不推算缺失日 */
    var tRec = (ctx.daily || {})[today] || null;
    var t = ctx.today || {};
    var know = tRec ? num(tRec.know, 0) : num(t.know, 0);
    var forget = tRec ? num(tRec.forget, 0) : num(t.forget, 0);
    var studiedToday = num(t.studied, 0);
    var rangeTotal = 0, rangeDays = 0;
    slots.forEach(function (s) {
      if (s.known && s.future === false) { rangeTotal += s.total; rangeDays++; }
    });
    var S = Sch();
    var sum = S ? S.summaryOf(ctx.cards || [], ctx.progress || {}, ctx.now) : { due: 0, neu: 0, waiting: 0 };

    return {
      period: period, slots: slots, max: max,
      legend: [
        { k: 'know', label: '今日记住', value: know },
        { k: 'forget', label: '今日忘记', value: forget },
        { k: 'studied', label: '今日已学', value: studiedToday },
        { k: 'goal', label: '每日目标', value: num(ctx.goal, 0) },
        { k: 'due', label: '当前到期', value: sum.due },
        { k: 'new', label: '尚未学习', value: sum.neu },
        { k: 'streak', label: '连续打卡', value: num(ctx.streak, 0) + ' 天' },
        { k: 'range', label: '区间判定', value: rangeTotal + ' 次 / ' + rangeDays + ' ' + (period === 'day' ? '天' : period === 'week' ? '周' : '月') }
      ],
      overdue: due.overdue
    };
  }

  function makeSlot(key, offset, ctx, due, future) {
    var rec = (ctx.daily || {})[key];
    var todayRec = (offset === 0 && ctx.today && ctx.today.day === key) ? ctx.today : null;
    if (!rec && todayRec) rec = { know: num(todayRec.know, 0), forget: num(todayRec.forget, 0) };
    if (offset > 0) {
      var n = due.byDay[key] || 0;
      return { key: key, offset: offset, future: true, known: true,
        know: 0, forget: 0, due: n, total: n,
        label: key.slice(8).replace(/^0/, '') };
    }
    if (!rec) {
      return { key: key, offset: offset, future: false, known: false,
        know: 0, forget: 0, due: 0, total: 0,
        label: key.slice(8).replace(/^0/, ''), missing: true };
    }
    var k = Math.max(0, Math.floor(num(rec.know, 0)));
    var f = Math.max(0, Math.floor(num(rec.forget, 0)));
    return { key: key, offset: offset, future: false, known: true,
      know: k, forget: f, due: 0, total: k + f,
      label: key.slice(8).replace(/^0/, '') };
  }

  function makeRangeSlot(from, to, offset, ctx, due, unit) {
    var k = 0, f = 0, known = false, d = 0, dueN = 0, guard = 0;
    var cur = from;
    while (dayDiff(cur, to) <= 0 && guard++ < 40) {
      var rec = (ctx.daily || {})[cur];
      var tRec = (cur === ctx.day && ctx.today && ctx.today.day === cur) ? ctx.today : null;
      if (!rec && tRec) rec = { know: num(tRec.know, 0), forget: num(tRec.forget, 0) };
      if (rec) { known = true; k += Math.max(0, Math.floor(num(rec.know, 0))); f += Math.max(0, Math.floor(num(rec.forget, 0))); }
      if (due.byDay[cur]) dueN += due.byDay[cur];
      cur = shiftDay(cur, 1);
    }
    var future = offset > 0;
    var label = unit === 'week'
      ? (Number(from.slice(5, 7)) + '/' + Number(from.slice(8)))
      : (Number(from.slice(5, 7)) + '月');
    return {
      key: from, to: to, offset: offset, future: future, known: known || future,
      know: future ? 0 : k, forget: future ? 0 : f,
      due: dueN, total: future ? dueN : k + f,
      label: label, missing: !known && !future
    };
  }

  /* ------------------------------------------------------------------ *
   * ③ 记忆持久度：真实间隔档分布 vs 模型半衰期分布
   * ------------------------------------------------------------------ */
  function buildDurable(ctx, cards) {
    var labels = boxLabels();
    var S = Sch(), maxBox = (S && S.BOX_MAX) || labels.length;
    var total = (ctx.cards || []).filter(function (c) { return cardId(c); }).length;
    var studied = cards.length;
    var counts = [], modelCounts = [], i, b;

    for (b = 1; b <= maxBox; b++) {
      var n = 0, mn = 0;
      cards.forEach(function (c) {
        if (c.b >= b) n++;
        /* 模型半衰期 ≥ 当前档计划间隔（换算成天）：估计值，与真实档位分开 */
        if (c.h > 0 && c.h * DAY >= intervalMsOf(b)) mn++;
      });
      counts.push({ box: b, label: labels[b - 1] || (b + '档'), ms: intervalMsOf(b), count: n, model: mn,
        pct: pct(n, studied), pctAll: pct(n, total) });
    }

    /* 近 14 天新学：复习日志里首次出现的卡片（日志有上限，口径写明） */
    var firstDay = {}, order = [];
    (ctx.reviews || []).forEach(function (e) {
      if (!e || !(num(e.t) > 0)) return;
      var id = String(e.id == null ? '' : e.id);
      var dk = dayKey(new Date(num(e.t)));
      if (!firstDay[id]) { firstDay[id] = dk; order.push({ id: id, day: dk }); }
    });
    var trend = [], j;
    for (j = TREND_DAYS - 1; j >= 0; j--) {
      var day = shiftDay(ctx.day, -j);
      var n2 = 0;
      order.forEach(function (o) { if (o.day === day) n2++; });
      trend.push({ day: day, label: day.slice(8).replace(/^0/, ''), n: n2 });
    }

    return {
      rows: counts, total: total, studied: studied, unseen: Math.max(0, total - studied),
      trend: trend, trendMax: niceMax(Math.max.apply(null, trend.map(function (x) { return x.n; }).concat([0]))),
      capped: !!ctx.reviewsCapped,
      hasModel: cards.some(function (c) { return c.h > 0; }),
      max: niceMax(studied)
    };
  }

  function studyCtxOf(ctx) {
    var c = Object.assign({}, ctx);
    if (ctx.allDaily) c.daily = ctx.allDaily;
    if (ctx.allToday) c.today = ctx.allToday;
    if (ctx.studyCards) c.cards = ctx.studyCards;
    if (ctx.studyProgress) c.progress = ctx.studyProgress;
    return c;
  }
  function build(ctx) {
    ctx = ctx || {};
    ctx.now = typeof ctx.now === 'number' ? ctx.now : Date.now();
    ctx.day = ctx.day || dayKey(new Date(ctx.now));
    var cards = studiedCards(ctx);
    var sctx = studyCtxOf(ctx);
    return {
      day: ctx.day, now: ctx.now, cardsStudied: cards.length,
      deckName: ctx.deckName || '',
      multi: !!ctx.multi,
      deckParts: ctx.deckParts || [],
      forget: buildForget(ctx, cards),
      study: buildStudy(sctx, studiedCards(sctx)),
      durable: buildDurable(ctx, cards)
    };
  }

  /* ------------------------------------------------------------------ *
   * SVG 公共骨架
   * ------------------------------------------------------------------ */
  /* 画布比例按 3D 全息卡（400×420）调过：宽扁一点，下面留得出图例区。 */
  var W = 360, H = 205, L = 36, R = 12, T = 14, B = 34;
  var IW = W - L - R, IH = H - T - B;

  function svgOpen(aria) {
    return '<svg class="sd-svg" viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="100%" role="img" aria-label="' + esc(aria) + '">';
  }
  function yGrid(max, fmt) {
    var out = '', i, v, y;
    for (i = 0; i <= 4; i++) {
      v = max * i / 4;
      y = T + IH * (1 - i / 4);
      out += '<line class="sd-grid" x1="' + L + '" y1="' + y.toFixed(1) + '" x2="' + (W - R) + '" y2="' + y.toFixed(1) + '"/>';
      out += '<text class="sd-tick" x="' + (L - 5) + '" y="' + (y + 3).toFixed(1) + '" text-anchor="end">' + esc(fmt(v)) + '</text>';
    }
    return out;
  }
  function colBands(n, todayIdx) {
    var out = '', i, slot = IW / n, x;
    for (i = 0; i < n; i++) {
      x = L + slot * i;
      if (i % 2 === 0) out += '<rect class="sd-band" x="' + x.toFixed(1) + '" y="' + T + '" width="' + slot.toFixed(1) + '" height="' + IH + '"/>';
    }
    if (todayIdx >= 0 && todayIdx < n) {
      x = L + slot * todayIdx;
      out += '<rect class="sd-today-col" x="' + x.toFixed(1) + '" y="' + T + '" width="' + slot.toFixed(1) + '" height="' + IH + '"/>';
    }
    return out;
  }
  function todayPill(cx, w) {
    w = w || 30;
    var h = 15, x = cx - w / 2, y = H - 17;
    return '<rect class="sd-today-pill" x="' + x.toFixed(1) + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="3"/>' +
      '<text class="sd-today-text" x="' + cx.toFixed(1) + '" y="' + (y + 10.5) + '" text-anchor="middle">今天</text>';
  }
  function polyLine(vals, xOf, yOf, cls) {
    var d = '', started = false, i;
    for (i = 0; i < vals.length; i++) {
      if (vals[i] == null || !isFinite(vals[i])) continue;
      d += (started ? 'L' : 'M') + xOf(i).toFixed(1) + ' ' + yOf(vals[i]).toFixed(1) + ' ';
      started = true;
    }
    return d ? '<path class="' + cls + '" d="' + d.trim() + '" fill="none"/>' : '';
  }
  function dotsFor(vals, xOf, yOf, cls, dataAttr, tab) {
    var out = '', i;
    for (i = 0; i < vals.length; i++) {
      if (vals[i] == null || !isFinite(vals[i])) continue;
      out += '<g class="sd-hit ' + cls + '" ' + dataAttr + '="' + i + '" data-sd="' + tab + '">' +
        '<circle class="sd-hitarea" cx="' + xOf(i).toFixed(1) + '" cy="' + yOf(vals[i]).toFixed(1) + '" r="11"/>' +
        '<circle class="sd-dot" cx="' + xOf(i).toFixed(1) + '" cy="' + yOf(vals[i]).toFixed(1) + '" r="3"/>' +
        '</g>';
    }
    return out;
  }
  function emptyNote(text) {
    return '<text class="sd-empty" x="' + (L + IW / 2).toFixed(1) + '" y="' + (T + IH / 2 - 8).toFixed(1) + '" text-anchor="middle">' + esc(text) + '</text>';
  }

  /* ---- ① 遗忘曲线 ---- */
  function forgetSVG(d, sel) {
    var n = FORECAST_DAYS + 1, i;
    function xOf(i) { return L + IW * i / (n - 1); }
    function yOf(p) { return T + IH * (1 - clamp(p, 0, 1)); }
    var out = svgOpen('遗忘曲线：今天起未来 11 天的记忆保留率') + colBands(n, 0) +
      yGrid(1, function (v) { return Math.round(v * 100) + '%'; });

    /* 整列可点：读出这一天三条线各自的数值（比只让圆点可点信息量大得多） */
    for (i = 0; i < n; i++) {
      var hx = xOf(i) - IW / (2 * (n - 1));
      out += '<rect class="sd-hitarea" data-sd="forget" data-sd-kind="series" data-sd-i="' + i +
        '" x="' + hx.toFixed(1) + '" y="' + T + '" width="' + (IW / (n - 1)).toFixed(1) + '" height="' + IH + '"/>';
    }

    /* x 标签：今天 / 明天 / 后天 / 3天 … 11天 */
    var labels = ['今天', '明天', '后天'];
    for (i = 3; i <= FORECAST_DAYS; i++) labels.push(i + '天');
    for (i = 1; i < n; i++) {
      out += '<text class="sd-tick" x="' + xOf(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(labels[i]) + '</text>';
    }
    out += todayPill(xOf(0));

    out += polyLine(d.ref, xOf, yOf, 'sd-line sd-ref');
    if (d.hasEst) out += polyLine(d.est, xOf, yOf, 'sd-line sd-est');
    if (d.hasFit) out += polyLine(d.fitted, xOf, yOf, 'sd-line sd-fit');

    /* 本机实测分档点：x=间隔天数，y=该档记得率 */
    d.dots.forEach(function (p, ix) {
      var x = xOf(p.x), y = yOf(p.y);
      var r = clamp(2.6 + 0.9 * Math.log(p.n + 1) / Math.LN2, 2.6, 6);
      var on = sel && sel.tab === 'forget' && sel.kind === 'own' && sel.i === ix ? ' is-on' : '';
      out += '<g class="sd-own' + on + '" data-sd="forget" data-sd-kind="own" data-sd-i="' + ix + '">' +
        '<circle class="sd-hitarea" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="10"/>' +
        '<circle class="sd-own-dot" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(1) + '"/>' +
        '</g>';
    });
    if (!d.hasEst && !d.hasFit && !d.dots.length) {
      out += emptyNote('还没有复习记录，先背几轮再看');
      out += '<text class="sd-empty sd-empty-sub" x="' + (L + IW / 2).toFixed(1) + '" y="' + (T + IH / 2 + 12).toFixed(1) +
        '" text-anchor="middle">理论参考线一直都在，你的线要等数据</text>';
    }
    return out + '</svg>';
  }

  /* ---- ② 学习情况 ---- */
  function studySVG(d, sel) {
    var slots = d.slots, n = slots.length, slot = IW / n;
    var bw = Math.min(17, slot * 0.56);
    function cx(i) { return L + slot * (i + 0.5); }
    function yOf(v) { return T + IH * (1 - clamp(v / (d.max || 1), 0, 1)); }
    var todayIdx = -1;
    slots.forEach(function (s, i) { if (s.offset === 0) todayIdx = i; });
    var out = svgOpen('学习情况：过去判定次数与未来到期预测') + colBands(n, todayIdx) +
      yGrid(d.max, function (v) { return String(Math.round(v)); });

    slots.forEach(function (s, i) {
      var x = cx(i) - bw / 2, y, h;
      var on = sel && sel.tab === 'study' && sel.i === i ? ' is-on' : '';
      /* 今天由底部胶囊代替日期数字；日视图太密就隔列标，且胶囊左右各留一列空白，
         否则 21 根柱子下 30px 宽的胶囊会把相邻日期压掉一半。 */
      var nearToday = Math.abs(i - todayIdx) <= 1;
      var lab = (nearToday || (n > 15 && i % 2 === 1)) ? '' :
        '<text class="sd-tick" x="' + cx(i).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(s.label) + '</text>';
      var body = '';
      if (s.future) {
        if (s.total > 0) {
          h = T + IH - yOf(s.total);
          body = '<rect class="sd-bar-due" x="' + x.toFixed(1) + '" y="' + yOf(s.total).toFixed(1) +
            '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '"/>';
        }
      } else if (s.known && s.total > 0) {
        h = s.know * IH / (d.max || 1);
        y = T + IH - h;
        if (h > 0) body += '<rect class="sd-bar-know" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) +
          '" width="' + bw.toFixed(1) + '" height="' + Math.max(h, 0.8).toFixed(1) + '"/>';
        h = s.forget * IH / (d.max || 1);
        y = y - h;
        if (h > 0) body += '<rect class="sd-bar-forget" x="' + x.toFixed(1) + '" y="' + y.toFixed(1) +
          '" width="' + bw.toFixed(1) + '" height="' + Math.max(h, 0.8).toFixed(1) + '"/>';
      } else if (s.missing) {
        /* 没记录的日子直接留白；连成一排的虚线看着像噪点，也不像「留白」 */
        body = '';
      } else {
        body = '<line class="sd-zero" x1="' + (cx(i) - bw / 2).toFixed(1) + '" y1="' + (T + IH - 1) +
          '" x2="' + (cx(i) + bw / 2).toFixed(1) + '" y2="' + (T + IH - 1) + '"/>';
      }
      out += '<g class="sd-col' + on + '" data-sd="study" data-sd-i="' + i + '">' +
        '<rect class="sd-hitarea" x="' + (cx(i) - slot / 2).toFixed(1) + '" y="' + T + '" width="' + slot.toFixed(1) + '" height="' + IH + '"/>' +
        body + lab + '</g>';
    });
    if (todayIdx >= 0) out += todayPill(cx(todayIdx), Math.max(19, Math.min(30, slot + 4)));
    if (d.slots.every(function (s) { return s.total === 0; })) {
      out += emptyNote('还没有判定记录');
    }
    return out + '</svg>';
  }

  /* ---- ③ 记忆持久度 ---- */
  function durableSVG(d, sel) {
    var rows = d.rows, n = rows.length;
    if (!n) return svgOpen('记忆持久度') + yGrid(10, String) + emptyNote('暂无卡片') + '</svg>';
    function xOf(i) { return L + (n === 1 ? IW / 2 : IW * i / (n - 1)); }
    function yOf(v) { return T + IH * (1 - clamp(v / (d.max || 1), 0, 1)); }
    var real = rows.map(function (r) { return r.count; });
    var model = d.hasModel ? rows.map(function (r) { return r.model; }) : [];
    var out = svgOpen('记忆持久度：各间隔档的卡片张数') + colBands(n, -1) +
      yGrid(d.max, function (v) { return String(Math.round(v)); });

    /* 阶梯线：真实复习间隔档 */
    var path = '', i, px, py;
    for (i = 0; i < n; i++) {
      px = xOf(i); py = yOf(real[i]);
      path += (i ? 'L' + px.toFixed(1) + ' ' + py.toFixed(1) : 'M' + px.toFixed(1) + ' ' + py.toFixed(1));
      if (i) path += ' ';
    }
    out += '<path class="sd-line sd-real" d="' + path + '" fill="none"/>';
    if (d.hasModel) {
      var mp = '';
      for (i = 0; i < n; i++) {
        px = xOf(i); py = yOf(model[i]);
        mp += (i ? 'L' + px.toFixed(1) + ' ' + py.toFixed(1) : 'M' + px.toFixed(1) + ' ' + py.toFixed(1));
        if (i) mp += ' ';
      }
      out += '<path class="sd-line sd-model" d="' + mp + '" fill="none"/>';
    }
    rows.forEach(function (r, ix) {
      var x = xOf(ix), y = yOf(r.count);
      var on = sel && sel.tab === 'durable' && sel.i === ix ? ' is-on' : '';
      out += '<g class="sd-col' + on + '" data-sd="durable" data-sd-i="' + ix + '">' +
        '<rect class="sd-hitarea" x="' + (x - IW / (2 * n)).toFixed(1) + '" y="' + T + '" width="' + (IW / n).toFixed(1) + '" height="' + IH + '"/>' +
        '<circle class="sd-real-dot" cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3"/>' +
        '<text class="sd-val" x="' + x.toFixed(1) + '" y="' + (y - 8 < T + 8 ? y + 14 : y - 8).toFixed(1) + '" text-anchor="middle">' + r.count + '</text>' +
        '<text class="sd-tick" x="' + x.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + esc(r.label) + '</text>' +
        '</g>';
    });
    if (!d.studied) out += emptyNote('还没有学过的卡片');
    return out + '</svg>';
  }

  /* ---- 趋势小图（记忆持久度下方：近 14 天新学） ---- */
  function trendSVG(d) {
    var t = d.trend, n = t.length, slot = IW / n;
    var tw = 360, th = 74, tl = 36, tt = 8, tb = 20, tih = th - tt - tb;
    function y(v) { return tt + tih * (1 - clamp(v / (d.trendMax || 1), 0, 1)); }
    var out = '<svg class="sd-svg sd-trend" viewBox="0 0 ' + tw + ' ' + th + '" width="100%" height="100%" role="img" aria-label="近 14 天新学卡片数">';
    out += '<line class="sd-grid" x1="' + tl + '" y1="' + (tt + tih) + '" x2="' + (tw - R) + '" y2="' + (tt + tih) + '"/>';
    var vals = t.map(function (x) { return x.n; });
    out += polyLine(vals, function (i) { return tl + slot * (i + 0.5); }, y, 'sd-line sd-trend-line');
    t.forEach(function (x, i) {
      var cx = tl + slot * (i + 0.5);
      if (x.n > 0) out += '<circle class="sd-trend-dot" cx="' + cx.toFixed(1) + '" cy="' + y(x.n).toFixed(1) + '" r="2"/>';
      out += '<text class="sd-tick sd-trend-lab" x="' + cx.toFixed(1) + '" y="' + (th - 5) + '" text-anchor="middle">' + esc(x.label) + '</text>';
    });
    if (vals.every(function (v) { return v === 0; })) {
      out += '<text class="sd-empty" x="' + (tl + (tw - tl - R) / 2).toFixed(1) + '" y="' + (tt + tih / 2) + '" text-anchor="middle">近 14 天没有新学记录</text>';
    }
    return out + '</svg>';
  }

  /* ------------------------------------------------------------------ *
   * 图例 / 说明 / 点选读数
   * ------------------------------------------------------------------ */
  function legendHTML(tab, data) {
    var out = '', i;
    if (tab === 'forget') {
      var d = data.forget;
      out += '<div class="sd-leg-list">';
      out += legRow('ref', '艾宾浩斯参考（理论）', d.ref[FORECAST_DAYS] == null ? '—' : Math.round(d.ref[FORECAST_DAYS] * 100) + '%', '11 天后');
      out += legRow('est', '我的卡片（模型估计）',
        d.hasEst ? Math.round(d.est[FORECAST_DAYS] * 100) + '%' : '暂无数据',
        d.hasEst ? d.hCards + ' 张卡 · 中位半衰期 ' + (Math.round(d.hMedian * 10) / 10) + ' 天' : '复习后生成');
      out += legRow('fit', '本机实测拟合（估计）', d.hasFit ? Math.round(d.fitted[FORECAST_DAYS] * 100) + '%' : '样本不足',
        d.hasFit ? 'n=' + d.sampleN + ' · h≈' + spanLab(d.fitH) : '需 ≥12 条且 3 个时段有重复');
      out += legRow('own', '本机自报（实测）', d.sampleN + ' 条', d.rows.length + ' 个间隔档');
      out += '</div>';
      if (d.rows.length) {
        out += '<div class="sd-table-head"><span>间隔档（实测）</span><span>样本 / 记得 / 记得率</span></div>';
        out += '<div class="sd-table">';
        d.rows.forEach(function (r) {
          out += '<div class="sd-tr"><span class="sd-td-lab">' + esc(r.label) + '</span>' +
            '<span class="sd-td-bar"><i style="width:' + Math.round(r.p * 100) + '%"></i></span>' +
            '<span class="sd-td-num">' + r.n + ' / ' + r.k + ' / <b>' + Math.round(r.p * 100) + '%</b></span></div>';
        });
        out += '</div>';
      }
      return out;
    }
    if (tab === 'study') {
      out += '<div class="sd-leg-list sd-leg-grid">';
      data.study.legend.forEach(function (r) {
        out += '<div class="sd-leg-row"><i class="sd-swatch ' + (r.k === 'know' ? 'k-know' : r.k === 'forget' ? 'k-forget' : r.k === 'due' ? 'k-due' : 'k-plain') + '"></i>' +
          '<span class="sd-leg-lab">' + esc(r.label) + '</span><b>' + esc(r.value) + '</b></div>';
      });
      out += '</div>';
      out += '<div class="sd-key"><i class="sd-swatch k-know"></i>记住　<i class="sd-swatch k-forget"></i>忘记　' +
        '<i class="sd-swatch k-due"></i>未来预计到期（按当前复习计划推算，不是实际学习量）</div>';
      return out;
    }
    var u = data.durable;
    out += '<div class="sd-leg-head">已学 ' + u.studied + ' / ' + u.total + ' 张　·　未学 ' + u.unseen + ' 张' +
      (u.hasModel ? '　·　<i class="sd-swatch k-model"></i>模型估计半衰期' : '') + '</div>';
    out += '<div class="sd-table-head"><span>当前间隔档（实测）</span><span>张数 / 占已学</span></div>';
    out += '<div class="sd-table">';
    u.rows.forEach(function (r) {
      out += '<div class="sd-tr"><span class="sd-td-lab">≥ ' + esc(r.label) + '</span>' +
        '<span class="sd-td-bar"><i style="width:' + Math.round(r.pct) + '%"></i></span>' +
        '<span class="sd-td-num">' + r.count + ' / <b>' + r.pct + '%</b></span></div>';
    });
    out += '</div>';
    out += '<div class="sd-subtitle">近 ' + TREND_DAYS + ' 天新学卡片（按复习日志中首次出现计）</div>';
    out += trendSVG(u);
    return out;
  }

  function legRow(k, label, value, sub) {
    return '<div class="sd-leg-row"><i class="sd-swatch k-' + k + '"></i>' +
      '<span class="sd-leg-lab">' + esc(label) + '<small>' + esc(sub) + '</small></span>' +
      '<b>' + esc(value) + '</b></div>';
  }

  function caption(tab, data) {
    if (tab === 'forget') {
      return (data.deckName ? ('当前卡堆「' + data.deckName + '」。') : '') +
        '横轴是从今天起的天数，纵轴是预计还记得的比例。绿线是艾宾浩斯节省量参考（1885/1913，k=1.84、c=1.25），不是回忆概率、不是你的数据；' +
        '橙线按每张卡的模型半衰期取全库平均，属模型估计；圆点才是本机自报实测（按间隔档合并）。' +
        (data.forget.capped ? ' 复习日志只保留最近 800 条。' : '');
    }
    if (tab === 'study') {
      return (data.multi ? '各卡堆同一天的次数已加总。' : '') +
        '实心柱是本机每日判定次数（记住 / 忘记），灰色柱是按当前复习计划推算的未来到期张数，不是已经学过的量。' +
        '没有记录的日子留白，不当成 0；日 / 周 / 月只是聚合口径，不补缺日。每日汇总保留最近 42 天。';
    }
    return (data.deckName ? ('当前卡堆「' + data.deckName + '」。') : '') +
      '实心阶梯线是当前每张卡的复习间隔档（答会升一档、答忘回 10 分钟），是真实进度；' +
      (data.durable.hasModel ? '虚线是模型估计半衰期达到同一时长的张数，属估计，不参与排复习。' : '') +
      ' 分母是已学卡片数。新学趋势按复习日志中卡片首次出现统计，日志上限 800 条，清空过进度会使早期口径与当前不一致。';
  }

  function readout(tab, data, sel) {
    if (!sel) return '';
    if (tab === 'forget') {
      if (sel.kind === 'own') {
        var p = data.forget.dots[sel.i];
        return p ? (p.label + '　自报 ' + p.n + ' 条，记得 ' + p.k + ' 条（' + Math.round(p.p * 100) + '%）') : '';
      }
      if (sel.kind === 'series' && sel.i != null) {
        var day = sel.i;
        var head = day === 0 ? '今天' : day === 1 ? '明天' : day === 2 ? '后天' : day + ' 天后';
        var parts = [head + '：理论参考 ' + Math.round((data.forget.ref[day] || 0) * 100) + '%'];
        if (data.forget.hasEst) parts.push('模型估计 ' + Math.round((data.forget.est[day] || 0) * 100) + '%');
        if (data.forget.hasFit) parts.push('实测拟合 ' + Math.round((data.forget.fitted[day] || 0) * 100) + '%');
        return parts.join('　·　');
      }
      return '';
    }
    if (tab === 'study') {
      var s = data.study.slots[sel.i];
      if (!s) return '';
      var pre = (s.to && s.to !== s.key) ? (s.key + ' ~ ' + s.to) : s.key;
      if (s.future) return pre + '　预计到期 ' + s.due + ' 张（按当前计划推算）';
      if (!s.known) return pre + '　无记录（不是 0 次）';
      var extra = '';
      if (data.multi && data.deckParts && !s.future) {
        var bits = data.deckParts.map(function (d) {
          var rec = (d.daily && d.daily[s.key]) || null;
          var n = rec ? ((rec.know || 0) + (rec.forget || 0)) : 0;
          return d.name + ' ' + n + ' 次';
        });
        if (bits.length) extra = '（' + bits.join('，') + '）';
      }
      return pre + '　记住 ' + s.know + ' 次，忘了 ' + s.forget + ' 次，共 ' + s.total + ' 次' + extra;
    }
    var r = data.durable.rows[sel.i];
    return r ? ('间隔 ≥ ' + r.label + '：' + r.count + ' 张，占已学 ' + r.pct + '%、占全库 ' + r.pctAll + '%' +
      (data.durable.hasModel ? '；模型估计半衰期达标 ' + r.model + ' 张' : '')) : '';
  }

  function chartSVG(tab, data, sel) {
    if (tab === 'study') return studySVG(data.study, sel);
    if (tab === 'durable') return durableSVG(data.durable, sel);
    return forgetSVG(data.forget, sel);
  }

  /* 3D 大图卡内用的紧凑图例：卡高固定 420，放不下纸面页那种长表格。
     关键数值全部保留；逐档/逐日明细走点选读数，不藏数据。 */
  function pctLabel(v) { return v == null || !isFinite(v) ? '—' : Math.round(v * 100) + '%'; }
  function legCompact(k, label, value) {
    return '<div class="sd-leg-row sd-leg-compact"><i class="sd-swatch k-' + k + '"></i>' +
      '<span class="sd-leg-lab">' + esc(label) + '</span><b>' + esc(value) + '</b></div>';
  }
  function compactLegend(tab, data) {
    if (tab === 'forget') {
      var d = data.forget, a = '<div class="sd-leg-list sd-leg-grid">';
      a += legCompact('ref', '艾宾浩斯参考', pctLabel(d.ref[FORECAST_DAYS]));
      a += legCompact('est', '我的卡片 · 模型估计', d.hasEst ? pctLabel(d.est[FORECAST_DAYS]) : '暂无数据');
      a += legCompact('fit', '本机拟合 · 估计', d.hasFit ? pctLabel(d.fitted[FORECAST_DAYS]) : '样本不足');
      a += legCompact('own', '本机自报 · 实测', d.sampleN + ' 条 / ' + d.rows.length + ' 档');
      a += '</div>';
      /* 把卡内剩余空间还给实测间隔档明细，不留大片空白 */
      if (d.rows.length) {
        a += '<div class="sd-table-head"><span>间隔档（本机实测）</span><span>样本 / 记得 / 记得率</span></div>';
        a += '<div class="sd-table sd-table-compact">';
        d.rows.forEach(function (r) {
          a += '<div class="sd-tr"><span class="sd-td-lab">' + esc(r.label) + '</span>' +
            '<span class="sd-td-bar"><i style="width:' + Math.round(r.p * 100) + '%"></i></span>' +
            '<span class="sd-td-num">' + r.n + ' / ' + r.k + ' / <b>' + Math.round(r.p * 100) + '%</b></span></div>';
        });
        a += '</div>';
      }
      a += '<p class="sd-mini-note">11 天后保留率　·　点曲线或圆点看逐日 / 逐档明细' +
        (data.deckName ? '　·　当前卡堆「' + esc(data.deckName) + '」' : '') + '</p>';
      return a;
    }
    if (tab === 'study') {
      var b = '<div class="sd-leg-list sd-leg-grid">';
      data.study.legend.forEach(function (r) {
        b += legCompact(r.k === 'know' ? 'know' : r.k === 'forget' ? 'forget' : r.k === 'due' ? 'due' : 'plain',
          r.label, r.value);
      });
      b += '</div>';
      /* 区间合计：把图上柱子对应的总数写出来，不再只给一堆散柱 */
      var s = data.study, kn = 0, fg = 0, miss = 0, fdue = 0;
      s.slots.forEach(function (x) {
        if (x.future) fdue += x.due;
        else if (x.missing) miss++;
        else { kn += x.know; fg += x.forget; }
      });
      b += '<div class="sd-table-head"><span>区间合计（近 ' + PAST_DAYS + ' 天 + 未来 ' + FUTURE_DAYS + ' 天）</span><span>次数 / 张数</span></div>';
      b += '<div class="sd-leg-list sd-leg-grid sd-detail-rows">';
      b += legCompact('know', '记住', kn + ' 次');
      b += legCompact('forget', '忘记', fg + ' 次');
      b += legCompact('due', '未来预计到期', fdue + ' 张');
      b += legCompact('plain', '无记录日', miss + ' 天');
      b += '</div>';
      b += '<p class="sd-mini-note">实心＝已判定　灰色＝计划到期（推算，不是已学量）' +
        (data.multi ? '　·　各卡堆同一天的次数已加总' : '') + '</p>';
      if (data.multi && data.deckParts && data.deckParts.length) {
        b += '<ul class="sd-deck-split">';
        data.deckParts.forEach(function (d) {
          var rec = (d.daily && d.daily[data.day]) || null;
          var n = rec ? ((rec.know || 0) + (rec.forget || 0)) : (d.know + d.forget);
          b += '<li>' + esc(d.name) + '　今日 ' + n + ' 次</li>';
        });
        b += '</ul>';
      }
      return b;
    }
    var u = data.durable;
    var c = '<div class="sd-leg-head">已学 ' + u.studied + ' / ' + u.total + ' 张　·　未学 ' + u.unseen + ' 张' +
      (u.hasModel ? '　·　模型估计半衰期' : '') + '</div>';
    c += '<div class="sd-table sd-table-compact">';
    u.rows.forEach(function (r) {
      c += '<div class="sd-tr"><span class="sd-td-lab">≥ ' + esc(r.label) + '</span>' +
        '<span class="sd-td-bar"><i style="width:' + Math.round(r.pct) + '%"></i></span>' +
        '<span class="sd-td-num">' + r.count + ' / <b>' + r.pct + '%</b></span></div>';
    });
    c += '</div>';
    if (data.deckName) c += '<p class="sd-mini-note">当前卡堆「' + esc(data.deckName) + '」</p>';
    return c;
  }

  var api = {
    FORECAST_DAYS: FORECAST_DAYS, PAST_DAYS: PAST_DAYS, FUTURE_DAYS: FUTURE_DAYS, TREND_DAYS: TREND_DAYS,
    dayKey: dayKey, shiftDay: shiftDay, dayDiff: dayDiff,
    niceMax: niceMax, spanLab: spanLab,
    studiedCards: studiedCards, dueByDay: dueByDay,
    buildForget: buildForget, buildStudy: buildStudy, buildDurable: buildDurable,
    build: build, chartSVG: chartSVG, trendSVG: trendSVG,
    legendHTML: legendHTML, compactLegend: compactLegend,
    caption: caption, readout: readout
  };
  root.StatsDetail = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
