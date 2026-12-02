/* 间隔复习日程：纯函数，Node 与页面共用。
 * 这是可用的调度，不是遗忘曲线图，也不预测记忆百分比。
 *
 * 档位 INTERVALS（毫秒）：
 *   0  新卡/重学起点（本身不作为「会了」后的间隔）
 *   1  10 分钟
 *   2  1 天
 *   3  3 天
 *   4  7 天
 *   5  30 天   ← 「掌握」线（MASTERED_BOX）
 *   6  60 天
 *   7  120 天
 *   8  180 天   ← 上限，再点「会了」仍隔 180 天
 *
 * 尾巴延长到 180 天是 2026-11-23 的主改动：旧阶梯卡在 30 天封顶，
 * 记得牢的卡和记得烂的卡节奏完全一样。延长尾巴后，记得牢的自动变低频，
 * 记得烂的留在低档自动高频 —— 不引入任何模型系数，行为只在 30 天以后才有变化。
 * 依据与模拟见 notes/背诵逻辑优化方案-v2-修正版.md。
 *
 * 会了：b = min(8, b+1)，到期时间 d = now + INTERVALS[b]。
 * 忘了：b = 0，d = now + 10 分钟（与第 1 档相同）。
 *       本轮内由 app.js 的 S.relearn 隔几张插回队列重考，最多 2 次；
 *       重考仍忘（或本轮结束）才按「到期旧卡」在 10 分钟后再出现。
 *       本模块只管到期表，不负责本轮插队。
 *
 * 默认计划（范围=全部模块 且 模式=全部）：
 *   只收「已到期旧卡」再「未学新卡」，不收未到期卡，不为凑每日目标强塞。
 * 到期旧卡：有过学习痕迹（s/k/f/b/d 任一大于 0）且 d <= now；
 *   缺 due 的旧进度视为现在到期，不当新卡、不清空。
 * 加练（再背 N 张）仍按上面组卷，不把未到期卡塞进来凑满 N。
 *   若传入 excludeReviewedAfter，则上次复习时间 lt 不早于该时刻的卡
 *   也不进默认计划（避免刚会仅因 10 分钟档到期又立刻出现在加练里）。
 *   holdExempt 里点名的卡不受此限：最后一次判定为「忘」的卡仍应能重学。
 *   练习模式不自动套这条。
 * 更早到期（逾期更久）的排在前面，再按讲次或随机（仅在同一批内）。
 * 练习模式（某讲次/模块、重点、核心、忘记过）：范围内都可练，
 *   排序仍先到期、再未学、再未到期；与默认计划分开。
 */
(function (root) {
  'use strict';

  var MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  var INTERVALS = [
    0,
    10 * MIN,
    DAY,
    3 * DAY,
    7 * DAY,
    30 * DAY,
    60 * DAY,
    120 * DAY,
    180 * DAY
  ];
  /* 档位名（与 INTERVALS 下标一一对应，从第 1 档开始）。 */
  var BOX_LABELS = ['10分钟', '1天', '3天', '7天', '30天', '60天', '120天', '180天'];
  var BOX_MAX = INTERVALS.length - 1;   /* 8 */
  /* 「掌握」= 已到 30 天档（b>=5，连对 5 次：10分→1天→3天→7天→30天）。
     旧版是 b>=3（3 天档），偏松；2026-11-23 按用户拍板收紧到 30 天档。 */
  var MASTERED_BOX = 5;
  var MASTERED_LABEL = BOX_LABELS[MASTERED_BOX - 1];
  var RELEARN_MS = INTERVALS[1];
  /* 进度版本号：阶梯/规则发生实质变化时 +1。
     载入时若状态里的 mv 不等于它，就按「老进度不保留」重置卡片进度。 */
  var SCHED_VERSION = 2;
  var RULE_TEXT = '会了：10分钟、1天、3天、7天、30天、60天、120天、180天后再见。忘了：本轮隔几张重考，最多两次；仍忘就 10 分钟后再见，且不计入今日已背。';

  function num(v, fallback) {
    v = Number(v);
    return isFinite(v) ? v : (fallback || 0);
  }
  function clampBox(b) {
    b = Math.floor(num(b, 0));
    if (b < 0) return 0;
    if (b > BOX_MAX) return BOX_MAX;
    return b;
  }
  /* 保留未知字段，只补齐/纠正 b/d/s/k/f，旧备份多出来的键不丢。 */
  function normalizeP(p) {
    p = p || {};
    var n = Object.assign({}, p);
    n.b = clampBox(p.b);
    n.d = Math.max(0, num(p.d, 0));
    n.s = Math.max(0, Math.floor(num(p.s, 0)));
    n.k = Math.max(0, Math.floor(num(p.k, 0)));
    n.f = Math.max(0, Math.floor(num(p.f, 0)));
    return n;
  }
  function hasHistory(p) {
    p = p || {};
    return num(p.s, 0) > 0 || num(p.k, 0) > 0 || num(p.f, 0) > 0 || num(p.b, 0) > 0 || num(p.d, 0) > 0;
  }
  function isNew(p) { return !hasHistory(p); }
  function isDue(p, now) {
    if (isNew(p)) return false;
    return num(p && p.d, 0) <= now;
  }
  function isWaiting(p, now) {
    return hasHistory(p) && num(p && p.d, 0) > now;
  }
  function classify(p, now) {
    p = normalizeP(p);
    if (isNew(p)) return 'new';
    if (isWaiting(p, now)) return 'waiting';
    return 'due';
  }
  function isPlanFilter(filter) {
    filter = filter || {};
    var ch = filter.ch || 'all';
    var mode = filter.mode || 'all';
    return ch === 'all' && mode === 'all';
  }
  function gradeP(p, kind, now) {
    p = normalizeP(p);
    var next = Object.assign({}, p);
    next.s = (next.s || 0) + 1;
    if (kind === 'know') {
      next.k = (next.k || 0) + 1;
      next.b = Math.min(BOX_MAX, next.b + 1);
      next.d = now + INTERVALS[next.b];
    } else if (kind === 'forget') {
      next.f = (next.f || 0) + 1;
      next.b = 0;
      next.d = now + RELEARN_MS;
    }
    return next;
  }
  function bucketItems(cards, progress, now) {
    var due = [], neu = [], waiting = [];
    (cards || []).forEach(function (c, idx) {
      var id = typeof c === 'string' ? c : c.id;
      var item = typeof c === 'string'
        ? { id: id, _i: idx }
        : { id: id, _i: (typeof c._i === 'number' ? c._i : idx), _r: c._r };
      var p = normalizeP(progress && progress[id]);
      var kind = classify(p, now);
      item.p = p;
      if (kind === 'due') due.push(item);
      else if (kind === 'new') neu.push(item);
      else waiting.push(item);
    });
    return { due: due, neu: neu, waiting: waiting };
  }
  function cmpDue(a, b) {
    var da = num(a.p && a.p.d, 0), db = num(b.p && b.p.d, 0);
    if (da !== db) return da - db;
    var ba = num(a.p && a.p.b, 0), bb = num(b.p && b.p.b, 0);
    if (ba !== bb) return ba - bb;
    return (a._i || 0) - (b._i || 0);
  }
  function cmpSeq(a, b) { return (a._i || 0) - (b._i || 0); }
  function shuffleInPlace(arr) {
    var i, j, t;
    for (i = arr.length - 1; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function sortBatch(arr, order) {
    var copy = arr.slice();
    if (order === 'shuffle') {
      copy.forEach(function (it) {
        if (typeof it._r !== 'number') it._r = Math.random();
      });
      copy.sort(function (a, b) { return (a._r || 0) - (b._r || 0); });
      return copy;
    }
    if (copy.length && copy[0].p &&
        (classify(copy[0].p, 0) === 'due' || hasHistory(copy[0].p))) {
      /* due / waiting：先按到期，再讲次 */
      copy.sort(function (a, b) {
        var byDue = cmpDue(a, b);
        return byDue !== 0 ? byDue : cmpSeq(a, b);
      });
      return copy;
    }
    copy.sort(cmpSeq);
    return copy;
  }
  function sortDueBatch(arr, order) {
    /* 到期/逾期始终按到期时间，随机只作用于同一批未学（或练习里的未到期）。 */
    return arr.slice().sort(function (a, b) {
      var byDue = cmpDue(a, b);
      return byDue !== 0 ? byDue : cmpSeq(a, b);
    });
  }
  function sortNewBatch(arr, order) {
    if (order === 'shuffle') return sortBatch(arr, 'shuffle');
    return arr.slice().sort(cmpSeq);
  }
  function sortWaitingBatch(arr, order) {
    return sortDueBatch(arr, order);
  }
  function summaryOf(cards, progress, now) {
    var b = bucketItems(cards, progress, now);
    return { due: b.due.length, neu: b.neu.length, waiting: b.waiting.length };
  }
  /* 组出当前应背的 id 列表。计划模式不含 waiting。 */
  function buildQueue(opts) {
    opts = opts || {};
    var cards = opts.cards || [];
    var progress = opts.progress || {};
    var now = typeof opts.now === 'number' ? opts.now : Date.now();
    var order = opts.order === 'shuffle' ? 'shuffle' : 'seq';
    var plan = isPlanFilter(opts.filter);
    var buckets = bucketItems(cards, progress, now);
    var due = sortDueBatch(buckets.due, order);
    var neu = sortNewBatch(buckets.neu, order);
    var list = due.concat(neu);
    if (!plan) list = list.concat(sortWaitingBatch(buckets.waiting, order));
    if (opts.exclude) {
      list = list.filter(function (it) { return it.id !== opts.exclude; });
    }
    var ids = list.map(function (it) { return it.id; });
    var hold = opts.excludeReviewedAfter;
    /* 最后一次判定是「忘」的卡要能进加练：它本来就该重学，
       不能被「本轮刚复习过」的保活拦截连带挡掉（holdExempt 由上层按 p.r 给出）。 */
    var holdExempt = opts.holdExempt || null;
    if (hold) {
      ids = ids.filter(function (id) {
        if (holdExempt && holdExempt[id]) return true;
        var p = normalizeP(progress[id]);
        return !(num(p.lt, 0) >= hold);
      });
    }
    var first = opts.keepFirst;
    if (first && ids.indexOf(first) >= 0) {
      ids.splice(ids.indexOf(first), 1);
      ids.unshift(first);
    } else if (first && opts.keepManual && first) {
      /* 题库手动点开的未到期卡：只把这一张临时放到队首，不把其它未到期卡带进计划。 */
      ids = ids.filter(function (id) { return id !== first; });
      ids.unshift(first);
    }
    return ids;
  }
  function nextReviewAt(cards, progress, now) {
    now = typeof now === 'number' ? now : Date.now();
    var t = 0;
    (cards || []).forEach(function (c) {
      var id = typeof c === 'string' ? c : c.id;
      var p = normalizeP(progress && progress[id]);
      if (isWaiting(p, now)) {
        if (!t || p.d < t) t = p.d;
      }
    });
    return t || 0;
  }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function pad2(n) { return ('0' + n).slice(-2); }
  /* 很短的中文时间：约 n 分钟后 / 今天 21:30 / 明天 / 3 天后 / 12月1日 */
  function formatNextReview(ts, now) {
    now = typeof now === 'number' ? now : Date.now();
    if (!ts || ts <= now) return '现在';
    var delta = ts - now;
    var mins = Math.round(delta / 60000);
    if (mins <= 1) return '马上';
    if (mins < 60) return '约' + mins + '分钟后';
    var hours = Math.round(delta / 3600000);
    var a = new Date(now), b = new Date(ts);
    if (dayKey(a) === dayKey(b)) {
      return '今天 ' + pad2(b.getHours()) + ':' + pad2(b.getMinutes());
    }
    var tomorrow = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1);
    if (dayKey(tomorrow) === dayKey(b)) {
      if (b.getHours() === 0 && b.getMinutes() === 0) return '明天';
      return '明天 ' + pad2(b.getHours()) + ':' + pad2(b.getMinutes());
    }
    var days = Math.round((Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) -
      Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86400000);
    if (days >= 2 && days <= 14) return days + '天后';
    return (b.getMonth() + 1) + '月' + b.getDate() + '日';
  }
  function migrateProgress(progress) {
    var out = progress || {};
    Object.keys(out).forEach(function (id) {
      out[id] = normalizeP(out[id]);
    });
    return out;
  }

  var api = {
    INTERVALS: INTERVALS,
    BOX_LABELS: BOX_LABELS,
    BOX_MAX: BOX_MAX,
    MASTERED_BOX: MASTERED_BOX,
    MASTERED_LABEL: MASTERED_LABEL,
    RELEARN_MS: RELEARN_MS,
    SCHED_VERSION: SCHED_VERSION,
    RULE_TEXT: RULE_TEXT,
    normalizeP: normalizeP,
    hasHistory: hasHistory,
    isNew: isNew,
    isDue: isDue,
    isWaiting: isWaiting,
    classify: classify,
    isPlanFilter: isPlanFilter,
    gradeP: gradeP,
    summaryOf: summaryOf,
    buildQueue: buildQueue,
    nextReviewAt: nextReviewAt,
    formatNextReview: formatNextReview,
    dayKey: dayKey,
    migrateProgress: migrateProgress
  };

  root.Schedule = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
