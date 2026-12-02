/* 每日目标收尾：纯函数，可在 Node 与页面共用。不改掌握度算法。 */
(function (root) {
  'use strict';

  var SPEECH_GOAL = '……今天的背完了？辛苦了。';
  var SPEECH_ROUND = '……背完了？辛苦了。';
  var SPEECH_NO_DUE = '暂时没有到期的卡片了。';
  var MORE_GOAL = '今天就先到这里吧。';
  var MORE_ROUND = '这一轮先到这里吧。';
  var MORE_NO_DUE = '还没到达今日目标，先不打卡。';
  /* 中文数字统一：二在量词前用「两」。任意整数可扩展，不以 30 天为限。 */
  var CN_DIGITS = '零一二三四五六七八九';
  function cnInt(n) {
    n = Math.floor(Number(n) || 0);
    if (n <= 0) return '';
    if (n < 10) return CN_DIGITS.charAt(n);
    if (n === 10) return '十';
    if (n < 20) return '十' + CN_DIGITS.charAt(n - 10);
    if (n < 100) {
      var t = Math.floor(n / 10), o = n % 10;
      return CN_DIGITS.charAt(t) + '十' + (o ? CN_DIGITS.charAt(o) : '');
    }
    if (n < 1000) {
      var h = Math.floor(n / 100), rest = n % 100;
      var s = CN_DIGITS.charAt(h) + '百';
      if (!rest) return s;
      if (rest < 10) return s + '零' + CN_DIGITS.charAt(rest);
      return s + cnInt(rest);
    }
    var th = Math.floor(n / 1000), r = n % 1000;
    s = cnInt(th) + '千';
    if (!r) return s;
    if (r < 100) return s + '零' + cnInt(r);
    return s + cnInt(r);
  }
  function cnWeek(n) { return (n === 2 ? '两' : cnInt(n)) + '周'; }
  function cnYear(n) { return (n === 2 ? '两' : cnInt(n)) + '年'; }
  function cnMonth(n) { return (n === 2 ? '两' : cnInt(n)) + '个月'; }
  function milestoneLabel(ms) {
    if (!ms || !ms.kind) return '';
    if (ms.kind === 'week') return cnWeek(ms.weeks);
    if (ms.years > 0 && !(ms.months > 0)) return cnYear(ms.years);
    if (ms.years > 0) return cnYear(ms.years) + cnMonth(ms.months);
    if (ms.months > 0) return cnMonth(ms.months);
    return '';
  }
  function isStreakCelebrate(today, goal, milestone) {
    return reachedGoal(today, goal) && !!(milestone && milestone.kind && milestoneLabel(milestone));
  }
  function streakSpeech(milestone) {
    var label = milestoneLabel(milestone);
    if (!label) return '';
    return '已经连续' + label + '了。今天也有好好坚持呢。';
  }
  function streakMoreLine(milestone) {
    if (!milestone || !milestone.kind) return '';
    if (milestone.kind === 'week') {
      if (milestone.weeks === 1) return '一周了呢。节奏刚刚好。';
      if (milestone.weeks === 2) return '两周了。已经有一点习惯了。';
      if (milestone.weeks === 3) return '三周了。就这样慢慢来。';
      if (milestone.weeks === 4) return '四周了。已经很稳了呢。';
      return '就这样，一周一周来就好。';
    }
    if (milestone.kind === 'month') {
      if (milestone.months === 1) return '一个月了。已经是日常了呢。';
      return '就这样，一个月一个月来就好。';
    }
    if (milestone.years === 1 && !(milestone.months > 0)) return '一年了。已经是日常了呢。';
    if (milestone.months > 0) return '就这样，继续这样就好。';
    return '就这样，一年一年来就好。';
  }
  function dayMark(v) {
    return typeof v === 'string' ? v : '';
  }
  /* 当天不是节点则清掉当日标记，避免旧版每天奖励的 seen/tap 误留或挡住以后真正的节点。不改 checkins。 */
  function syncStreakMarks(state, nowDay, milestone) {
    state = state || {};
    var seen = dayMark(state.streakSeenDay);
    var tap = dayMark(state.streakTapDay);
    if (!isStreakCelebrate(state.today, state.goal, milestone)) {
      if (seen === nowDay) seen = '';
      if (tap === nowDay) tap = '';
    }
    return { streakSeenDay: seen, streakTapDay: tap };
  }

  function goalOf(goal) {
    goal = Number(goal);
    return goal > 0 ? goal : 30;
  }
  function studiedOf(today) {
    return (today && today.studied) || 0;
  }
  function isBonus(today) {
    return !!(today && today.bonus && typeof today.cap === 'number');
  }
  function sessionCap(today, goal) {
    goal = goalOf(goal);
    if (isBonus(today)) return today.cap;
    return goal;
  }
  /* 队列还有卡，但今日/本段额度已满 → 休息。队列空了也要停。 */
  function sessionComplete(today, goal, queueLen) {
    if (!(queueLen > 0)) return true;
    return studiedOf(today) >= sessionCap(today, goal);
  }
  function isEmptyScope(today, round, queueLen, scopeN) {
    if (typeof scopeN === 'number') return scopeN <= 0;
    var studied = studiedOf(today);
    var done = (round && round.done) || 0;
    return !(queueLen > 0) && studied <= 0 && done <= 0;
  }
  function canStudy(today, goal, queueLen) {
    return queueLen > 0 && !sessionComplete(today, goal, queueLen);
  }
  function continueCount(today, goal, queueLen) {
    var n = Math.min(goalOf(goal), queueLen || 0);
    return n > 0 ? n : 0;
  }
  function applyContinue(today, goal, queueLen) {
    var n = continueCount(today, goal, queueLen);
    var next = Object.assign({}, today || {});
    next.bonus = true;
    next.cap = studiedOf(today) + n;
    return { today: next, count: n };
  }
  /* 明确点继续时：若当前已该休息且队列还有卡，打开一段有上限的加时。 */
  function armContinueIfNeeded(today, goal, queueLen) {
    if (queueLen > 0 && sessionComplete(today, goal, queueLen)) {
      return applyContinue(today, goal, queueLen);
    }
    return { today: today, count: 0, skipped: true };
  }
  function reachedGoal(today, goal) {
    return studiedOf(today) >= goalOf(goal);
  }
  function doneSpeech(today, goal, queueLen) {
    if (reachedGoal(today, goal)) return queueLen > 0 ? SPEECH_GOAL : SPEECH_ROUND;
    return SPEECH_NO_DUE;
  }
  function doneMoreLine(today, goal) {
    if (reachedGoal(today, goal)) return MORE_GOAL;
    return MORE_NO_DUE;
  }
  function continueLabel(today, goal, queueLen) {
    if (!(queueLen > 0)) return '';
    return '再背' + continueCount(today, goal, queueLen) + '张';
  }
  function applyGoalChange(today) {
    var t = Object.assign({}, today || {});
    if (!isBonus(t)) {
      delete t.cap;
      delete t.bonus;
    }
    return t;
  }
  function rollToday(today, ui, nowDay) {
    if (today && today.day === nowDay) {
      return { today: today, ui: ui, rolled: false };
    }
    return {
      today: { day: nowDay, studied: 0, know: 0, forget: 0 },
      ui: Object.assign({}, ui || {}, { sessionOn: false, sessionDay: nowDay }),
      rolled: true
    };
  }
  /* 中途再打开：今日已背过、目标未完成、队列还有卡。不含已收尾或空队列。 */
  function isMidProgress(today, goal, queueLen, nowDay) {
    return studiedOf(today) > 0 &&
      (!nowDay || today.day === nowDay) &&
      queueLen > 0 &&
      !sessionComplete(today, goal, queueLen);
  }
  function visitFlag(inVisit) {
    if (inVisit && typeof inVisit === 'object') return !!inVisit.inVisit;
    return !!inVisit;
  }
  /* inVisit：本次打开已经进了牌堆（点了继续 / 开始背）。冷启动即使 sessionOn 曾为 true 也视为未进堆。 */
  function studyPhase(state, nowDay, inVisit) {
    var today = state.today || {};
    var goal = goalOf(state.goal);
    var qlen = (state.q && state.q.length) || 0;
    var round = state.round || { total: 0, done: 0 };
    inVisit = visitFlag(inVisit);
    if (isEmptyScope(today, round, qlen)) return 'empty';
    if (sessionComplete(today, goal, qlen)) return 'empty';
    if (isMidProgress(today, goal, qlen, nowDay)) return inVisit ? 'study' : 'pause';
    if (inVisit && canStudy(today, goal, qlen)) return 'study';
    return 'cover';
  }
  function pauseTitle() { return '继续今天的\n背诵'; }
  function pauseDesc(today, goal, queueLen) {
    var studied = studiedOf(today);
    var cap = sessionCap(today, goal);
    var left = Math.max(0, cap - studied);
    return '今日 ' + studied + ' / ' + cap + '\n还差 ' + left + ' 张，这一轮还剩 ' + (queueLen || 0) + ' 张';
  }


  /* 只清学习数据：保留外观与每日目标、出场顺序。不碰算法常量。 */
  function resetLearningState(state, nowDay) {
    state = state || {};
    var prevUi = state.ui || {};
    var prevFilter = state.filter || {};
    var goal = Number(state.goal);
    var order = prevFilter.order === 'shuffle' ? 'shuffle' : 'seq';
    return {
      v: 2,
      p: {},
      q: [],
      round: { total: 0, done: 0 },
      today: { day: nowDay, studied: 0, know: 0, forget: 0 },
      streak: 0,
      lastDay: '',
      checkins: [],
      breakAck: '',
      filter: { ch: 'all', mode: 'all', order: order },
      ui: {
        theme: prevUi.theme || 'light',
        fs: typeof prevUi.fs === 'number' ? prevUi.fs : 1,
        lib: prevUi.lib || 'all',
        book: prevUi.book || 'library',
        skin: prevUi.skin || 'deepseek',
        cast: prevUi.cast || 'w05-chibi',
        sessionOn: false,
        sessionDay: ''
      },
      goal: goal > 0 ? goal : 30,
      seenTip: 0,
      hist: [],
      daily: {},
      reviews: [],
      reviewsCapped: false,
      streakSeenDay: '',
      streakTapDay: ''
    };
  }

  var api = {
    SPEECH_GOAL: SPEECH_GOAL,
    SPEECH_ROUND: SPEECH_ROUND,
    SPEECH_NO_DUE: SPEECH_NO_DUE,
    MORE_GOAL: MORE_GOAL,
    MORE_ROUND: MORE_ROUND,
    MORE_NO_DUE: MORE_NO_DUE,
    reachedGoal: reachedGoal,
    goalOf: goalOf,
    studiedOf: studiedOf,
    isBonus: isBonus,
    sessionCap: sessionCap,
    sessionComplete: sessionComplete,
    isEmptyScope: isEmptyScope,
    canStudy: canStudy,
    continueCount: continueCount,
    applyContinue: applyContinue,
    armContinueIfNeeded: armContinueIfNeeded,
    doneSpeech: doneSpeech,
    doneMoreLine: doneMoreLine,
    isStreakCelebrate: isStreakCelebrate,
    streakSpeech: streakSpeech,
    streakMoreLine: streakMoreLine,
    syncStreakMarks: syncStreakMarks,
    milestoneLabel: milestoneLabel,
    cnInt: cnInt,
    continueLabel: continueLabel,
    applyGoalChange: applyGoalChange,
    rollToday: rollToday,
    isMidProgress: isMidProgress,
    studyPhase: studyPhase,
    pauseTitle: pauseTitle,
    pauseDesc: pauseDesc,
    resetLearningState: resetLearningState
  };

  root.SessionGoal = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
