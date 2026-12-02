/* 学习数据可视化：纯计算与汇总，Node 与页面共用。
 * 不预测记忆保留率，不补历史，不把缺记录的日子当成 0。 */
(function (root) {
  'use strict';

  var RETAIN_DAYS = 42;
  var WEEK_LEN = 7;
  /* 与 schedule.js 的阶梯一一对应（2026-11-23 起尾巴延长到 180 天）。 */
  var BOX_LABELS = ['10分钟', '1天', '3天', '7天', '30天', '60天', '120天', '180天'];
  var INTERVAL_LABELS = BOX_LABELS;
  var STAGE_DEFS = [
    { id: 'new', label: '未学' },
    { id: 'relearn', label: '重学' }
  ].concat(BOX_LABELS.map(function (lab, i) {
    return { id: 'b' + (i + 1), label: lab, box: i + 1 };
  }));
  var INTERVAL_CAPTION = '这是当前复习计划，不是实测记忆保留率。';
  var WEEK_CAPTION = '按判定次数计，不是去重张数。没有记录的日子留白，不当成 0。';
  var STAGE_CAPTION = '按卡片当前间隔阶段统计，合计应等于题库张数。';

  function num(v, d) {
    v = Number(v);
    return isFinite(v) ? v : (d || 0);
  }
  function copyDaily(map) {
    var out = {}, k, rec;
    map = map || {};
    Object.keys(map).forEach(function (k) {
      rec = map[k] || {};
      out[k] = { know: Math.max(0, Math.floor(num(rec.know, 0))), forget: Math.max(0, Math.floor(num(rec.forget, 0))) };
    });
    return out;
  }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function shiftDay(day, delta) {
    var p = String(day || '').split('-');
    var dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
    dt.setDate(dt.getDate() + delta);
    return dayKey(dt);
  }
  function cmpDay(a, b) { return String(a).localeCompare(String(b)); }

  /* 连续答会 1..N 次后的计划间隔（毫秒）。来自当前算法，不是测量值。 */
  function intervalSeries(intervals) {
    intervals = intervals || (root.Schedule && root.Schedule.INTERVALS);
    if (!intervals) {
      intervals = [0, 10 * 60000, 86400000, 3 * 86400000, 7 * 86400000,
        30 * 86400000, 60 * 86400000, 120 * 86400000, 180 * 86400000];
    }
    var out = [], i;
    for (i = 1; i < intervals.length; i++) {
      out.push({
        step: i,
        label: INTERVAL_LABELS[i - 1] || (i + '档'),
        ms: intervals[i],
        caption: '连续答会 ' + i + ' 次后，下次间隔 ' + (INTERVAL_LABELS[i - 1] || '')
      });
    }
    return out;
  }

  function stageIdOf(p, classifyFn) {
    p = p || {};
    var kind = classifyFn ? classifyFn(p, 0) : null;
    if (kind === 'new' || (!kind && !(num(p.s) || num(p.k) || num(p.f) || num(p.b) || num(p.d)))) {
      return 'new';
    }
    var b = Math.floor(num(p.b, 0));
    if (b <= 0) return 'relearn';
    var maxBox = (root.Schedule && root.Schedule.BOX_MAX) || BOX_LABELS.length;
    if (b > maxBox) b = maxBox;
    return 'b' + b;
  }

  /* cards: 题库数组（只计库内 id）。progress 里的未知 id 忽略，不计入合计。 */
  function stageCounts(cards, progress, classifyFn) {
    var rows = STAGE_DEFS.map(function (d) { return { id: d.id, label: d.label, count: 0 }; });
    var index = {};
    rows.forEach(function (r, i) { index[r.id] = i; });
    var total = 0, skipped = 0;
    progress = progress || {};
    (cards || []).forEach(function (c) {
      var id = typeof c === 'string' ? c : c.id;
      if (!id) return;
      var sid = stageIdOf(progress[id], classifyFn);
      rows[index[sid]].count++;
      total++;
    });
    Object.keys(progress).forEach(function (id) {
      var known = (cards || []).some(function (c) {
        return (typeof c === 'string' ? c : c.id) === id;
      });
      if (!known) skipped++;
    });
    return { rows: rows, total: total, skippedUnknown: skipped };
  }

  function ingestToday(state) {
    state = state || {};
    state.daily = copyDaily(state.daily);
    var t = state.today || {};
    if (!t.day) return state;
    if (state.daily[t.day]) return state; /* 已有记录，不拿 today 再加一遍 */
    state.daily[t.day] = {
      know: Math.max(0, Math.floor(num(t.know, 0))),
      forget: Math.max(0, Math.floor(num(t.forget, 0)))
    };
    return state;
  }

  function pruneDaily(daily, nowDay, keep) {
    keep = keep || RETAIN_DAYS;
    daily = daily || {};
    var cut = shiftDay(nowDay, -(keep - 1));
    Object.keys(daily).forEach(function (k) {
      if (cmpDay(k, cut) < 0 || cmpDay(k, nowDay) > 0) delete daily[k];
    });
    return daily;
  }

  /* 升级/导入/跨日：先把 today 可靠计数写入对应日（若该日尚无汇总），再由调用方滚日。 */
  function migrateDaily(state, nowDay) {
    state = state || {};
    state.daily = copyDaily(state.daily);
    ingestToday(state);
    if (nowDay) pruneDaily(state.daily, nowDay, RETAIN_DAYS);
    return state;
  }

  function recordGrade(daily, day, kind) {
    daily = copyDaily(daily);
    if (!day) return daily;
    if (!daily[day]) daily[day] = { know: 0, forget: 0 };
    if (kind === 'know') daily[day].know++;
    else if (kind === 'forget') daily[day].forget++;
    return daily;
  }

  function weekTrend(daily, nowDay, today) {
    daily = daily || {};
    var days = [], i, day, rec, known, know, forget;
    for (i = WEEK_LEN - 1; i >= 0; i--) {
      day = shiftDay(nowDay, -i);
      rec = daily[day];
      known = !!rec;
      /* 今日 today 计数是可靠基线；仅在 daily 缺该日时回退，且绝不与 daily 相加。 */
      if (!known && today && today.day === day) {
        known = true;
        rec = { know: Math.max(0, Math.floor(num(today.know, 0))), forget: Math.max(0, Math.floor(num(today.forget, 0))) };
      }
      know = known ? rec.know : null;
      forget = known ? rec.forget : null;
      days.push({
        day: day,
        label: String(Number(day.slice(8))),
        known: known,
        know: know,
        forget: forget,
        total: known ? (know + forget) : null
      });
    }
    return days;
  }

  function weekMax(days) {
    var m = 0;
    (days || []).forEach(function (d) {
      if (d.known && d.total > m) m = d.total;
    });
    return m;
  }

  /* ---- 图：内联 SVG，调用方上色 ---- */
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function intervalChartSVG(series, selected, opts) {
    series = series || intervalSeries();
    opts = opts || {};
    var W = 320, H = opts.h || 132, L = 36, R = 12, T = 16, B = 28;
    var iw = W - L - R, ih = H - T - B;
    var logs = series.map(function (p) { return Math.log(Math.max(p.ms, 1)); });
    var lo = Math.min.apply(null, logs), hi = Math.max.apply(null, logs);
    function x(i) { return L + (series.length === 1 ? iw / 2 : iw * i / (series.length - 1)); }
    function y(ms) {
      var g = (Math.log(Math.max(ms, 1)) - lo) / (hi - lo || 1);
      return T + ih * (1 - g);
    }
    var pts = series.map(function (p, i) { return { x: x(i), y: y(p.ms), p: p, i: i }; });
    var d = pts.map(function (pt, i) { return (i ? 'L' : 'M') + pt.x.toFixed(1) + ' ' + pt.y.toFixed(1); }).join(' ');
    var grid = series.map(function (p) {
      var yy = y(p.ms);
      return '<line class="viz-grid" x1="' + L + '" y1="' + yy.toFixed(1) + '" x2="' + (W - R) + '" y2="' + yy.toFixed(1) + '"/>';
    }).join('');
    var nodes = pts.map(function (pt) {
      var on = selected === pt.i ? ' is-on' : '';
      return '<g class="viz-node' + on + '" data-viz="interval" data-i="' + pt.i + '">' +
        '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="9" class="viz-hit"/>' +
        '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="3.2" class="viz-dot"/>' +
        '<text class="viz-lab" x="' + pt.x.toFixed(1) + '" y="' + (pt.y - 9).toFixed(1) + '" text-anchor="middle">' + esc(pt.p.label) + '</text>' +
        '</g>';
    }).join('');
    var axis = pts.map(function (pt) {
      return '<text class="viz-axis" x="' + pt.x.toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + pt.p.step + '次</text>';
    }).join('');
    return '<svg class="viz-svg" viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="100%" role="img" aria-label="复习间隔计划">' +
      grid + '<path class="viz-line" d="' + d + '"/>' + nodes + axis + '</svg>';
  }

  function stageBarsHTML(result, selected) {
    result = result || { rows: [], total: 0 };
    var total = result.total || 0;
    var html = result.rows.map(function (r, i) {
      var pct = total ? (100 * r.count / total) : 0;
      var on = selected === i ? ' is-on' : '';
      return '<button type="button" class="viz-bar' + on + '" data-viz="stage" data-i="' + i + '">' +
        '<span class="viz-bar-lab">' + esc(r.label) + '</span>' +
        '<span class="viz-bar-track"><i style="width:' + pct.toFixed(2) + '%"></i></span>' +
        '<span class="viz-bar-n">' + r.count + '</span>' +
        '</button>';
    }).join('');
    html += '<p class="viz-total">合计 ' + total + ' 张</p>';
    return html;
  }

  function weekChartSVG(days, selected, opts) {
    days = days || [];
    opts = opts || {};
    var W = opts.w || 320, H = opts.h || 132, L = 8, R = 8, T = 12, B = 24;
    var iw = W - L - R, ih = H - T - B;
    var n = days.length || 1;
    var slot = iw / n;
    var max = weekMax(days);
    var scale = max > 0 ? ih / max : ih;
    var bars = days.map(function (d, i) {
      var cx = L + slot * (i + 0.5);
      var bw = Math.min(18, slot * 0.46);
      var x = cx - bw / 2;
      var on = selected === i ? ' is-on' : '';
      var label = '<text class="viz-axis" x="' + cx.toFixed(1) + '" y="' + (H - 7) + '" text-anchor="middle">' + esc(d.label) + '</text>';
      if (!d.known) {
        return '<g class="viz-week-slot is-unknown' + on + '" data-viz="week" data-i="' + i + '">' +
          '<rect class="viz-hit" x="' + (cx - slot / 2).toFixed(1) + '" y="' + T + '" width="' + slot.toFixed(1) + '" height="' + ih + '"/>' +
          '<line class="viz-miss" x1="' + x.toFixed(1) + '" y1="' + (T + ih) + '" x2="' + (x + bw).toFixed(1) + '" y2="' + (T + ih) + '"/>' +
          label + '</g>';
      }
      var hK = (d.know || 0) * scale, hF = (d.forget || 0) * scale;
      var yF = T + ih - hF;
      var yK = yF - hK;
      var knowRect = hK > 0 ? '<rect class="viz-know" x="' + x.toFixed(1) + '" y="' + yK.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(hK, 0.8).toFixed(1) + '"/>' : '';
      var forgetRect = hF > 0 ? '<rect class="viz-forget" x="' + x.toFixed(1) + '" y="' + yF.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(hF, 0.8).toFixed(1) + '"/>' : '';
      var zero = (d.total === 0) ? '<line class="viz-zero" x1="' + x.toFixed(1) + '" y1="' + (T + ih) + '" x2="' + (x + bw).toFixed(1) + '" y2="' + (T + ih) + '"/>' : '';
      return '<g class="viz-week-slot' + on + '" data-viz="week" data-i="' + i + '">' +
        '<rect class="viz-hit" x="' + (cx - slot / 2).toFixed(1) + '" y="' + T + '" width="' + slot.toFixed(1) + '" height="' + ih + '"/>' +
        knowRect + forgetRect + zero + label + '</g>';
    }).join('');
    var base = '<line class="viz-base" x1="' + L + '" y1="' + (T + ih) + '" x2="' + (W - R) + '" y2="' + (T + ih) + '"/>';
    return '<svg class="viz-svg" viewBox="0 0 ' + W + ' ' + H + '" width="100%" height="100%" role="img" aria-label="学习情况：每日记住 / 忘记">' +
      base + bars + '</svg>';
  }

  function stageReadout(row, total) {
    if (!row) return STAGE_CAPTION;
    return row.label + ' ' + row.count + ' 张' + (total ? ' · 占 ' + Math.round(100 * row.count / total) + '%' : '');
  }
  function weekReadout(d) {
    if (!d) return WEEK_CAPTION;
    if (!d.known) return (d.day || '') + '　无记录';
    return (d.day || '') + '　会了 ' + d.know + ' 次，忘了 ' + d.forget + ' 次，共 ' + d.total + ' 次';
  }

  var api = {
    RETAIN_DAYS: RETAIN_DAYS,
    WEEK_LEN: WEEK_LEN,
    INTERVAL_LABELS: INTERVAL_LABELS,
    BOX_LABELS: BOX_LABELS,
    STAGE_DEFS: STAGE_DEFS,
    INTERVAL_CAPTION: INTERVAL_CAPTION,
    WEEK_CAPTION: WEEK_CAPTION,
    STAGE_CAPTION: STAGE_CAPTION,
    copyDaily: copyDaily,
    dayKey: dayKey,
    shiftDay: shiftDay,
    intervalSeries: intervalSeries,
    stageIdOf: stageIdOf,
    stageCounts: stageCounts,
    ingestToday: ingestToday,
    pruneDaily: pruneDaily,
    migrateDaily: migrateDaily,
    recordGrade: recordGrade,
    weekTrend: weekTrend,
    weekMax: weekMax,
    intervalChartSVG: intervalChartSVG,
    stageBarsHTML: stageBarsHTML,
    weekChartSVG: weekChartSVG,
    stageReadout: stageReadout,
    weekReadout: weekReadout
  };

  root.StatsViz = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
