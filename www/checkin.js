/* 每日目标打卡：达到目标才记一天。纯函数，可在 Node 与页面共用。 */
(function (root) {
  'use strict';

  var WEEK_LABELS = '一二三四五六日';
  var DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  function goalOf(goal) {
    goal = Number(goal);
    return goal > 0 ? goal : 30;
  }
  function studiedOf(today) {
    return (today && today.studied) || 0;
  }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function parseDay(k) {
    var m = DAY_RE.exec(String(k || ''));
    if (!m) return null;
    var d = new Date(+m[1], +m[2] - 1, +m[3]);
    if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return null;
    return d;
  }
  function isDayKey(k) { return !!parseDay(k); }
  function shiftDay(k, delta) {
    var d = parseDay(k);
    if (!d) return '';
    d.setDate(d.getDate() + delta);
    return dayKey(d);
  }
  function isGoalMet(today, goal) {
    return studiedOf(today) >= goalOf(goal);
  }
  function normalizeLog(log) {
    var days = [];
    if (Array.isArray(log)) {
      days = log.filter(isDayKey);
    } else if (log && typeof log === 'object') {
      Object.keys(log).forEach(function (k) {
        if (log[k] && isDayKey(k)) days.push(k);
      });
    }
    days.sort();
    var out = [], prev = '';
    days.forEach(function (k) {
      if (k !== prev) out.push(k);
      prev = k;
    });
    return out;
  }
  function hasDay(log, day) {
    return normalizeLog(log).indexOf(day) >= 0;
  }
  /* 只增删「今天」这一格：达标则记上，未达标则去掉。不补签、不虚构过去。 */
  function syncToday(log, today, goal, nowDay) {
    var days = normalizeLog(log);
    var set = {};
    days.forEach(function (k) { set[k] = true; });
    if (nowDay && isDayKey(nowDay)) {
      if (isGoalMet(today, goal) && (!today || !today.day || today.day === nowDay)) set[nowDay] = true;
      else delete set[nowDay];
    }
    return normalizeLog(Object.keys(set));
  }
  /*
   * 连续天数只按已证明的打卡日志：
   * 今天已打卡，从今天往回数；今天还没打卡（或已撤销），从昨天往回数。
   * 昨天也没有，则为 0。不会把旧版「背过一张就算」的连胜画进格子。
   */
  function streakFromLog(log, nowDay) {
    var set = {};
    normalizeLog(log).forEach(function (k) { set[k] = true; });
    if (!isDayKey(nowDay)) return 0;
    var d = nowDay;
    if (!set[d]) {
      d = shiftDay(nowDay, -1);
      if (!d || !set[d]) return 0;
    }
    var n = 0;
    while (d && set[d]) {
      n++;
      d = shiftDay(d, -1);
    }
    return n;
  }
  /* 当前连续段的首日（含今天）。今天未入日志则没有当次连续段。不把历史总签到当连续。 */
  function streakStart(log, nowDay) {
    var set = {};
    normalizeLog(log).forEach(function (k) { set[k] = true; });
    if (!isDayKey(nowDay) || !set[nowDay]) return '';
    var d = nowDay, prev;
    while (true) {
      prev = shiftDay(d, -1);
      if (!prev || !set[prev]) break;
      d = prev;
    }
    return d;
  }
  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate();
  }
  /* 自然月周年：钳制到目标月最后一天，避免 JS 把 1/31+1 月溢出成 3 月。 */
  function addMonthsClamped(k, months) {
    var d = parseDay(k);
    months = Math.floor(Number(months) || 0);
    if (!d) return '';
    var total = d.getFullYear() * 12 + d.getMonth() + months;
    var ny = Math.floor(total / 12);
    var nm = total - ny * 12;
    if (nm < 0) { ny -= 1; nm += 12; }
    var last = daysInMonth(ny, nm + 1);
    var day = d.getDate();
    var nd = day < last ? day : last;
    return dayKey(new Date(ny, nm, nd));
  }
  /* inclusive 完成日 = 首日加 N 个月再减 1 个自然日。 */
  function monthCompleteDay(start, months) {
    var ann = addMonthsClamped(start, months);
    if (!ann) return '';
    return shiftDay(ann, -1);
  }
  /*
   * 从首日起，只保留严格晚于前一节点的整月完成日，避免钳制造成重复或回退。
   * 同年 12 个月与整年是同一天，算一个节点。
   */
  function uniqueMonthCompletes(start, upToDay) {
    var out = [];
    var last = start;
    var n, c, cap;
    if (!isDayKey(start)) return out;
    cap = 2400;
    for (n = 1; n <= cap; n++) {
      c = monthCompleteDay(start, n);
      if (!c) break;
      if (c <= last) continue;
      out.push({ months: n, day: c });
      last = c;
      if (upToDay && c >= upToDay) break;
    }
    return out;
  }
  /*
   * 当日是否为当次连续段的里程碑。优先级：年 > 月 > 周，同日只庆祝最高单位。
   * 周仅 7/14/21/28，且尚未到达首月（到达日及之后不再发周奖励）。
   * 整年当天只出年，不带 0 个月；年后整月为「几年几个月」。
   */
  function milestoneFromStart(start, nowDay) {
    if (!isDayKey(start) || !isDayKey(nowDay) || nowDay < start) return null;
    var nodes = uniqueMonthCompletes(start, nowDay);
    var hit = null;
    var i, node, years, months, firstMonth, len;
    for (i = 0; i < nodes.length; i++) {
      if (nodes[i].day === nowDay) { hit = nodes[i]; break; }
    }
    if (hit) {
      years = Math.floor(hit.months / 12);
      months = hit.months % 12;
      if (years > 0 && months === 0) {
        return { kind: 'year', years: years, months: 0, weeks: 0, totalMonths: hit.months, start: start, day: nowDay };
      }
      if (years > 0) {
        return { kind: 'year', years: years, months: months, weeks: 0, totalMonths: hit.months, start: start, day: nowDay };
      }
      return { kind: 'month', years: 0, months: hit.months, weeks: 0, totalMonths: hit.months, start: start, day: nowDay };
    }
    firstMonth = nodes.length && nodes[0].months === 1 ? nodes[0].day : monthCompleteDay(start, 1);
    len = dayDiff(start, nowDay);
    if (len == null) return null;
    len = len + 1;
    if (len === 7 || len === 14 || len === 21 || len === 28) {
      if (firstMonth && nowDay >= firstMonth) return null;
      return { kind: 'week', years: 0, months: 0, weeks: len / 7, totalMonths: 0, start: start, day: nowDay };
    }
    return null;
  }
  function streakMilestone(log, nowDay) {
    var start = streakStart(log, nowDay);
    if (!start) return null;
    return milestoneFromStart(start, nowDay);
  }
  function lastCheckin(log) {
    var days = normalizeLog(log);
    return days.length ? days[days.length - 1] : '';
  }
  /* 周一为一周之始。格子只标记日志里确有的日子。 */
  function weekCells(log, nowDay) {
    var days = normalizeLog(log);
    var set = {};
    days.forEach(function (k) { set[k] = true; });
    var d = parseDay(nowDay) || new Date();
    var mon = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var mon0 = (mon.getDay() + 6) % 7;
    mon.setDate(mon.getDate() - mon0);
    var cells = [];
    for (var i = 0; i < 7; i++) {
      var x = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i);
      var key = dayKey(x);
      cells.push({
        day: key,
        label: WEEK_LABELS.charAt(i),
        checked: !!set[key],
        isToday: key === nowDay
      });
    }
    return cells;
  }
  /*
   * 迁移：日志从今天起记。若今日已达标（含旧数据 22/15），只标记今天。
   * 不根据旧 lastDay / streak 补画本周其他格子，也不沿用旧「任意学习」连胜数字。
   * 今日已达标则连胜至少为 1，否则为 0（若日志里昨天及更早已有连续记录则据实往前数）。
   */
  function migrate(state, nowDay) {
    state = state || {};
    var log = syncToday(state.checkins, state.today, state.goal, nowDay);
    return {
      checkins: log,
      streak: streakFromLog(log, nowDay),
      lastDay: lastCheckin(log)
    };
  }

  function monthLabel(year, month) {
    return year + '年' + month + '月';
  }
  function shiftMonth(year, month, delta) {
    var d = new Date(year, month - 1 + delta, 1);
    return { year: d.getFullYear(), month: d.getMonth() + 1 };
  }
  function parseYearMonth(day) {
    var p = parseDay(day);
    if (!p) p = new Date();
    return { year: p.getFullYear(), month: p.getMonth() + 1 };
  }
  /* 周一开头的月历。只标记日志里确有的日子；未来不打卡；缺日不补。 */
  function monthGrid(year, month, log, nowDay, daily) {
    year = Number(year); month = Number(month);
    if (!(year >= 1970 && year <= 9999) || month < 1 || month > 12) {
      var ym = parseYearMonth(nowDay);
      year = ym.year; month = ym.month;
    }
    var set = {};
    normalizeLog(log).forEach(function (k) { set[k] = true; });
    var first = new Date(year, month - 1, 1);
    var daysIn = new Date(year, month, 0).getDate();
    var mon0 = (first.getDay() + 6) % 7;
    var weeks = [];
    var row = [];
    var i, key, d, isFuture, inMonth, checked, sum;
    function pushPad(off) {
      var x = new Date(year, month - 1, 1 - mon0 + off);
      var k = dayKey(x);
      row.push({
        day: k, d: x.getDate(), inMonth: false,
        isToday: k === nowDay, isFuture: k > nowDay,
        checked: false, daily: null
      });
    }
    for (i = 0; i < mon0; i++) pushPad(i);
    for (d = 1; d <= daysIn; d++) {
      key = dayKey(new Date(year, month - 1, d));
      isFuture = key > nowDay;
      checked = !isFuture && !!set[key];
      sum = null;
      if (!isFuture && daily && daily[key] && typeof daily[key] === 'object') {
        sum = {
          know: Number(daily[key].know) || 0,
          forget: Number(daily[key].forget) || 0,
          studied: Number(daily[key].studied) || 0
        };
      }
      row.push({
        day: key, d: d, inMonth: true,
        isToday: key === nowDay, isFuture: isFuture,
        checked: checked, daily: sum
      });
      if (row.length === 7) { weeks.push(row); row = []; }
    }
    if (row.length) {
      var need = 7 - row.length, j;
      for (j = 0; j < need; j++) {
        var x = new Date(year, month, j + 1);
        var k = dayKey(x);
        row.push({
          day: k, d: x.getDate(), inMonth: false,
          isToday: k === nowDay, isFuture: k > nowDay,
          checked: false, daily: null
        });
      }
      weeks.push(row);
    }
    var monthCount = 0;
    Object.keys(set).forEach(function (k) {
      if (k.slice(0, 7) === dayKey(first).slice(0, 7)) monthCount++;
    });
    return {
      year: year,
      month: month,
      label: monthLabel(year, month),
      weeks: weeks,
      monthCount: monthCount,
      streak: streakFromLog(log, nowDay),
      nowDay: nowDay
    };
  }

  var TEXT_ONE = '……昨天没来。今天重新开始吧。';
  var TEXT_MANY = '……有几天没来了。今天重新开始吧。';

  /* 两个自然日之间相隔几天（同日为 0）。用本地日历，不写死 24 小时以免时区干扰。 */
  function dayDiff(a, b) {
    var da = parseDay(a), db = parseDay(b);
    if (!da || !db) return null;
    return Math.round((db.getTime() - da.getTime()) / 86400000);
  }
  function normalizeBreakAck(ack) {
    return isDayKey(ack) ? ack : '';
  }
  /*
   * 断签只看已证明的打卡日志和本地自然日，不补签、不虚构。
   * 今天已打卡不责备；历史为空或昨天已打卡不算断签。
   * 距最后一次打卡至少隔着一个完整漏签日才构成事件；事件键是那次最后打卡日。
   */
  function inspectBreak(log, nowDay) {
    log = normalizeLog(log);
    var last = lastCheckin(log);
    var info = {
      missed: 0,
      last: last || '',
      eventKey: '',
      text: '',
      todayChecked: !!(nowDay && hasDay(log, nowDay))
    };
    if (!isDayKey(nowDay) || !last) return info;
    if (info.todayChecked) return info;
    var gap = dayDiff(last, nowDay);
    if (gap == null || gap <= 1) return info;
    info.missed = gap - 1;
    info.eventKey = last;
    info.text = info.missed === 1 ? TEXT_ONE : TEXT_MANY;
    return info;
  }
  function breakStatus(log, nowDay, ack) {
    var info = inspectBreak(log, nowDay);
    info.show = !!(info.eventKey && normalizeBreakAck(ack) !== info.eventKey);
    return info;
  }
  /* present=false：旧存档/导入没有标记，认下当前已存在的断签事件，避免升级后追溯责备。 */
  function adoptBreakAck(log, nowDay, ack, opts) {
    opts = opts || {};
    if (opts.present) return normalizeBreakAck(ack);
    var ev = inspectBreak(log, nowDay).eventKey;
    return ev || '';
  }
  /* 完成页、学习中、暂停中不盖；只在封面等非进行中表面出现。 */
  function canShowBreak(phase, status) {
    if (phase === 'study' || phase === 'pause' || phase === 'empty') return false;
    return !!(status && status.show);
  }

  var api = {
    WEEK_LABELS: WEEK_LABELS,
    TEXT_ONE: TEXT_ONE,
    TEXT_MANY: TEXT_MANY,
    dayDiff: dayDiff,
    inspectBreak: inspectBreak,
    breakStatus: breakStatus,
    adoptBreakAck: adoptBreakAck,
    canShowBreak: canShowBreak,
    normalizeBreakAck: normalizeBreakAck,
    dayKey: dayKey,
    parseDay: parseDay,
    shiftDay: shiftDay,
    isDayKey: isDayKey,
    isGoalMet: isGoalMet,
    normalizeLog: normalizeLog,
    hasDay: hasDay,
    syncToday: syncToday,
    streakFromLog: streakFromLog,
    lastCheckin: lastCheckin,
    streakStart: streakStart,
    daysInMonth: daysInMonth,
    addMonthsClamped: addMonthsClamped,
    monthCompleteDay: monthCompleteDay,
    uniqueMonthCompletes: uniqueMonthCompletes,
    milestoneFromStart: milestoneFromStart,
    streakMilestone: streakMilestone,
    weekCells: weekCells,
    monthLabel: monthLabel,
    shiftMonth: shiftMonth,
    parseYearMonth: parseYearMonth,
    monthGrid: monthGrid,
    migrate: migrate
  };

  root.Checkin = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
