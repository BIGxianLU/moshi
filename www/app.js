/* 默识 · 交互逻辑 */
(function () {
  'use strict';

  var DATA = window.CARD_DATA;
  var CARDS = DATA.cards, CHAPTERS = DATA.chapters,
      MODULES = DATA.modules || [], GUIDES = DATA.guides || [];
  var BYID = {}, CHBY = {}, MBY = {};
  var POOL = [];
  var BUILTIN_DECK = 'builtin';
  var activeDeckId = BUILTIN_DECK;
  var GLOBAL_KEYS = ['streak', 'lastDay', 'checkins', 'breakAck', 'streakSeenDay', 'streakTapDay', 'ui', 'goal', 'seenTip', 'v'];
  function isBuiltin() { return activeDeckId === BUILTIN_DECK; }
  function indexCards() {
    BYID = {}; CHBY = {}; MBY = {};
    CARDS.forEach(function (c, i) { c._i = i; BYID[c.id] = c; });
    /* 组卡（grp=1）只是二级卡片的父级入口：不进复习队列，不参与统计与计数。 */
    POOL = CARDS.filter(function (c) { return !c.grp; });
    var size = {}, idx = {};
    POOL.forEach(function (c) {
      if (!c.g) return;
      size[c.g] = (size[c.g] || 0) + 1;
      idx[c.g] = (idx[c.g] || 0) + 1;
      c._gi = idx[c.g];
    });
    POOL.forEach(function (c) { if (c.g) c._gn = size[c.g] || 1; });
    CHAPTERS.forEach(function (c) { CHBY[c.id] = c; });
    MODULES.forEach(function (m) { MBY[m.id] = m; });
  }
  function applyBuiltinIndex() {
    CARDS = DATA.cards;
    CHAPTERS = DATA.chapters;
    MODULES = DATA.modules || [];
    GUIDES = DATA.guides || [];
    indexCards();
  }
  function applyCustomIndex(deck) {
    var ix = window.CustomDecks.buildIndex(deck);
    CARDS = ix.cards;
    CHAPTERS = ix.chapters;
    MODULES = ix.modules;
    GUIDES = [];
    indexCards();
  }
  applyBuiltinIndex();

  var KEY = 'gaoshu-cards-v2';
  var Sch = window.Schedule;
  var Viz = window.StatsViz;
  var SD = window.StatsDetail || null;
  var MM = window.MemModel || null;
  var INTERVALS = Sch.INTERVALS;
  var BOX_MAX = Sch.BOX_MAX;
  var MASTERED_BOX = Sch.MASTERED_BOX;
  function isMastered(p) { return p && p.b >= MASTERED_BOX; }
  var MODES = { all: '全部卡片', star: '★ 重点', core: '核心结论', wrong: '忘记过的' };
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var REDUCE = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var FLY_MS = REDUCE ? 0 : 340;   // 与 CSS 飞出动画等长，动画播完再移除节点
  var SNAP_MS = REDUCE ? 0 : 340;  // 回弹动画时长
  var RELEASE_MS = REDUCE ? 0 : 200; // 提前解锁，允许连续快速判定
  var SG = window.SessionGoal;
  var CI = window.Checkin;
  var emptySaid = false;
  var emptyEnterTimer = 0;
  var emptyLeavingTimer = 0;
  var visitInPile = false; /* 本次打开是否已进入牌堆；不落盘，冷启动一律 false */
  var visitStartedAt = 0;  /* 本次打开第一次进牌堆的时间；不落盘，用来挡住本轮刚学的卡进加练 */
  var cross = null;        /* 跨套「今日待复习」会话，不落盘 */
  var sessionUndo = null;  /* 本次打开学习期间最近一次评分，不落盘，只保留一条 */
  function inCross() { return !!(cross && cross.on); }
  function learnPack(deckId) {
    if (!deckId || deckId === activeDeckId) return S;
    if (inCross() && cross.packs && cross.packs[deckId]) return cross.packs[deckId];
    return S;
  }
  function cardOf(id) {
    if (inCross() && cross.byId && cross.byId[id]) return cross.byId[id];
    return BYID[id];
  }
  function queueFront() {
    if (inCross()) return (cross.q && cross.q[0]) || null;
    var id = S.q && S.q[0];
    return id ? { id: id, deckId: activeDeckId } : null;
  }
  function todayStudied() { return SG.studiedOf(S.today); }
  function queueLen() {
    if (inCross()) return (cross.q && cross.q.length) || 0;
    return (S.q && S.q.length) || 0;
  }
  function sessionToday() {
    if (inCross()) {
      var t = allTodayState();
      if (cross.bonus) {
        return { studied: t.studied, know: t.know, forget: t.forget, bonus: true, cap: cross.cap };
      }
      return t;
    }
    return S.today;
  }
  function sessionDone() { return SG.sessionComplete(sessionToday(), S.goal, queueLen()); }
  function canStudyNow() { return SG.canStudy(sessionToday(), S.goal, queueLen()); }
  function doneMoreLine() { return SG.doneMoreLine(allTodayState(), S.goal); }
  function doneSpeechLine() { return SG.doneSpeech(allTodayState(), S.goal, queueLen()); }
  function armContinueIfNeeded() {
    var r = SG.armContinueIfNeeded(S.today, S.goal, queueLen());
    if (!r.skipped) S.today = r.today;
    return r;
  }
  function clearEmptyMotion(empty) {
    empty = empty || $('#emptyState');
    if (emptyEnterTimer) { clearTimeout(emptyEnterTimer); emptyEnterTimer = 0; }
    if (emptyLeavingTimer) { clearTimeout(emptyLeavingTimer); emptyLeavingTimer = 0; }
    var view = $('#view-study');
    if (view) view.classList.remove('phase-empty-out');
    if (empty) empty.classList.remove('slide-in', 'is-in');
  }

  /* ---------------- 状态 ---------------- */
  function fresh() {
    return {
      v: 2, p: {}, q: [], round: { total: 0, done: 0 },
      relearn: {},   /* 本轮忘了、还没重考通过的卡：{ id: {w: 还要隔几张, n: 已忘次数} } */
      mv: Sch.SCHED_VERSION,
      today: { day: dayKey(), studied: 0, know: 0, forget: 0 },
      streak: 0, lastDay: '', checkins: [], breakAck: '',
      streakSeenDay: '', streakTapDay: '',
      filter: { ch: 'all', mode: 'all', order: 'seq' },
      ui: { theme: 'light', fs: 1, lib: 'all', book: 'library', skin: 'deepseek', cast: 'w05-chibi', sessionOn: false, sessionDay: '' },
      goal: 30,
      seenTip: 0,
      hist: [],
      roundLog: [], /* 本轮每次判定 {id,r,t}，只供结束后追问选题，不驱动间隔/记忆模型 */
      daily: {},
      reviews: [],
      reviewsCapped: false
    };
  }
  function dayKey(d) {
    d = d || new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  /* 进度版本变更时置位：载入后要立刻把新版本号写回存储，避免反复重置。 */
  var resetDone = false;
  function load() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) {
        var o = JSON.parse(raw), d = fresh();
        o.p = o.p || {}; o.q = o.q || []; o.round = o.round || d.round;
        o.relearn = (o.relearn && typeof o.relearn === 'object') ? o.relearn : {};
        o.today = o.today || d.today; o.streak = o.streak || 0; o.lastDay = o.lastDay || '';
        o.checkins = o.checkins || d.checkins;
        o.streakSeenDay = typeof o.streakSeenDay === 'string' ? o.streakSeenDay : '';
        o.streakTapDay = typeof o.streakTapDay === 'string' ? o.streakTapDay : '';
        o.filter = Object.assign({}, d.filter, o.filter || {});
        o.ui = Object.assign({}, d.ui, o.ui || {});
        if (typeof o.goal !== 'number' || o.goal <= 0) o.goal = d.goal;
        o.seenTip = o.seenTip || 0;
        o.hist = o.hist || [];
        o.daily = o.daily || {};
        o.p = Sch.migrateProgress(o.p);
        Viz.migrateDaily(o, o.today && o.today.day);
        var rev = Reviews.capList(o.reviews, o.reviewsCapped);
        o.reviews = rev.list;
        o.reviewsCapped = rev.capped;
        o.roundLog = Array.isArray(o.roundLog) ? o.roundLog : [];
        /* 阶梯/规则变了 → 老进度不保留（用户 2026-11-23 拍板）。
           只清「卡片进度」相关字段；下面这些必须留着：
             daily   历史每日次数（复习曲线）
             reviews 自报复习日志 —— S3 本机标定的唯一数据源
             streak / checkins / ui / goal  学习习惯与设置
           今日计数一并归零，否则目标会被旧进度「算成已完成」。 */
        if (o.mv !== Sch.SCHED_VERSION) {
          resetDone = true;
          var td = (o.today && o.today.day) || dayKey();
          o.p = {};
          o.q = [];
          o.relearn = {};
          o.round = { total: 0, done: 0 };
          o.hist = [];
          o.today = { day: td, studied: 0, know: 0, forget: 0 };
          if (o.daily) delete o.daily[td];
          o.mv = Sch.SCHED_VERSION;
        }
        return o;
      }
    } catch (e) { /* 存储不可用时退化为内存态 */ }
    return fresh();
  }
  var S = load();
  var breakAckPresent = Object.prototype.hasOwnProperty.call(S, 'breakAck');
  // 旧版本进度里可能残留已被移出卡池的导学条目，先清洗，避免打开就白屏
  var staleQueue = false;
  (function sanitize() {
    var ok = function (id) { return !!BYID[id]; };
    if (S.q && S.q.some(function (id) { return !ok(id); })) {
      S.q = S.q.filter(ok);
      staleQueue = true; // 队列已不完整，启动时按新分类重新组一轮
    }
    if (S.hist) S.hist.forEach(function (h) { h.q = (h.q || []).filter(ok); });
    /* 待重考表里可能残留已被移出卡池的旧 id */
    Object.keys(S.relearn || {}).forEach(function (id) {
      if (!ok(id) || !S.relearn[id]) delete S.relearn[id];
    });
    S.roundLog = (S.roundLog || []).filter(function (e) { return e && ok(e.id); });
    var ch = S.filter.ch;
    if (ch !== 'all' && !CHBY[ch] && !(ch.indexOf('mod:') === 0 && MBY[ch.slice(4)])) {
      S.filter.ch = 'all';
    }
  })();
  /* 进度版本刚被重置 → 立刻把新版本号落盘，避免下次打开又重置一次。 */
  if (resetDone) save();
  function packLearning(src) {
    src = src || S;
    return {
      p: src.p || {},
      q: src.q || [],
      round: src.round || { total: 0, done: 0 },
      relearn: src.relearn || {},
      today: src.today,
      filter: src.filter,
      hist: src.hist || [],
      roundLog: src.roundLog || [],
      daily: src.daily || {},
      reviews: src.reviews || [],
      reviewsCapped: !!src.reviewsCapped,
      mv: src.mv
    };
  }
  function applyLearning(pack) {
    var d = fresh();
    pack = pack || {};
    S.p = pack.p || {};
    S.q = pack.q || [];
    S.round = pack.round || d.round;
    S.relearn = (pack.relearn && typeof pack.relearn === 'object') ? pack.relearn : {};
    S.today = pack.today || d.today;
    S.filter = Object.assign({}, d.filter, pack.filter || {});
    S.hist = pack.hist || [];
    S.roundLog = Array.isArray(pack.roundLog) ? pack.roundLog : [];
    S.daily = pack.daily || {};
    S.reviews = pack.reviews || [];
    S.reviewsCapped = !!pack.reviewsCapped;
    S.mv = pack.mv || Sch.SCHED_VERSION;
    if (S.mv !== Sch.SCHED_VERSION) {
      var td = (S.today && S.today.day) || dayKey();
      S.p = {}; S.q = []; S.relearn = {};
      S.round = { total: 0, done: 0 };
      S.hist = []; S.roundLog = [];
      S.today = { day: td, studied: 0, know: 0, forget: 0 };
      if (S.daily) delete S.daily[td];
      S.mv = Sch.SCHED_VERSION;
    }
  }
  function saveGlobalsOnly() {
    var raw, o, d = fresh();
    try { raw = localStorage.getItem(KEY); } catch (e) { raw = null; }
    try { o = raw ? JSON.parse(raw) : d; } catch (e) { o = d; }
    if (!o || typeof o !== 'object') o = d;
    GLOBAL_KEYS.forEach(function (k) {
      if (typeof S[k] !== 'undefined') o[k] = S[k];
    });
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {}
  }
  function save() {
    try {
      if (isBuiltin()) localStorage.setItem(KEY, JSON.stringify(S));
      else {
        saveGlobalsOnly();
        if (window.CustomDecks) window.CustomDecks.saveLearning(activeDeckId, packLearning(S));
      }
    } catch (e) {}
  }
  function currentDeckName() {
    if (isBuiltin()) return (window.CustomDecks && window.CustomDecks.BUILTIN_NAME) || '示例卡堆';
    var d = window.CustomDecks && window.CustomDecks.getDeck(activeDeckId);
    return (d && d.name) || '我的卡堆';
  }
  function builtinLearnFromStore() {
    if (isBuiltin()) return packLearning(S);
    try {
      var raw = localStorage.getItem(KEY);
      var o = raw ? JSON.parse(raw) : null;
      return packLearning(o || fresh());
    } catch (e) {
      return packLearning(fresh());
    }
  }
  function copyJson(o) {
    try { return JSON.parse(JSON.stringify(o)); } catch (e) { return o; }
  }
  function ensureLearnToday(pack) {
    if (!pack) return;
    var k = dayKey();
    if (Viz && Viz.migrateDaily) Viz.migrateDaily(pack, (pack.today && pack.today.day) || k);
    var rolled = SG.rollToday(pack.today, pack.ui || S.ui || {}, k);
    if (rolled.rolled) pack.today = rolled.today;
  }
  function saveBuiltinLearning(pack) {
    var raw, o, d = fresh();
    try { raw = localStorage.getItem(KEY); o = raw ? JSON.parse(raw) : d; } catch (e) { o = d; }
    if (!o || typeof o !== 'object') o = d;
    var packed = packLearning(pack);
    Object.keys(packed).forEach(function (k) { o[k] = packed[k]; });
    GLOBAL_KEYS.forEach(function (k) {
      if (typeof S[k] !== 'undefined') o[k] = S[k];
    });
    try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {}
  }
  function persistDeckLearn(deckId, pack) {
    if (!deckId || deckId === activeDeckId) return;
    if (deckId === BUILTIN_DECK) saveBuiltinLearning(pack);
    else if (window.CustomDecks) window.CustomDecks.saveLearning(deckId, pack);
  }
  function exitCross(opts) {
    opts = opts || {};
    if (!cross) {
      if (!opts.keepUndo) sessionUndo = null;
      return;
    }
    cross = null;
    if (!opts.keepUndo) sessionUndo = null;
    if (!opts.skipRebuild) rebuildPlan({ keepHist: true, keepRoundLog: true, soft: true });
  }
  function shuffleInPlace(arr) {
    var i, j, tmp;
    for (i = arr.length - 1; i > 0; i--) {
      j = Math.floor(Math.random() * (i + 1));
      tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
    }
    return arr;
  }
  function dueInfo() {
    var tot = collectDeckStats();
    var now = Date.now();
    var decks = 0, total = 0;
    (tot.decks || []).forEach(function (d) {
      var n = 0;
      (d.cards || []).forEach(function (c) {
        if (!c || c.grp) return;
        if (Sch.classify(Sch.normalizeP((d.progress || {})[c.id]), now) === 'due') n++;
      });
      if (n) { decks++; total += n; }
    });
    return { decks: decks, total: total };
  }
  function syncDueEntry() {
    var info = dueInfo();
    var show = !inCross() && info.decks >= 2 && info.total > 0;
    var label = '今日待复习 · ' + info.total + ' 张';
    var b1 = $('#dueAllBtn'), b2 = $('#meDueAll');
    if (b1) { b1.hidden = !show; if (show) b1.textContent = label; }
    if (b2) { b2.hidden = !show; if (show) b2.textContent = label; }
  }
  function liveLearnFor(deckId) {
    if (deckId === activeDeckId) return S;
    if (deckId === BUILTIN_DECK) {
      var pack = builtinLearnFromStore();
      return pack;
    }
    var d = window.CustomDecks && window.CustomDecks.getDeck(deckId);
    if (d) {
      if (!d.learn || typeof d.learn !== 'object') d.learn = {};
      return d.learn;
    }
    return { p: {}, q: [], today: {}, daily: {}, reviews: [], relearn: {}, roundLog: [] };
  }
  function collectCrossDue() {
    save();
    var tot = collectDeckStats();
    var now = Date.now();
    var order = (S.filter && S.filter.order) || 'seq';
    var q = [], byId = {}, packs = {}, names = {}, dueDecks = 0;
    (tot.decks || []).forEach(function (d) {
      var due = [];
      (d.cards || []).forEach(function (c) {
        if (!c || c.grp) return;
        if (Sch.classify(Sch.normalizeP((d.progress || {})[c.id]), now) === 'due') due.push(c);
      });
      if (!due.length) return;
      dueDecks++;
      if (order === 'shuffle') shuffleInPlace(due);
      due.forEach(function (c) {
        var view = Object.assign({}, c, { _deckId: d.id, _deckName: d.name });
        q.push({ id: c.id, deckId: d.id });
        byId[c.id] = view;
      });
      packs[d.id] = liveLearnFor(d.id);
      names[d.id] = d.name;
    });
    return { q: q, byId: byId, packs: packs, names: names, dueDecks: dueDecks };
  }
  function startDueReview() {
    var pack = collectCrossDue();
    if (pack.dueDecks < 2 || !pack.q.length) {
      toast('现在只有一套有到期卡，直接开始背就好');
      syncDueEntry();
      return;
    }
    exitCross({ skipRebuild: true });
    sessionUndo = null;
    cross = { on: true, q: pack.q, byId: pack.byId, packs: pack.packs, names: pack.names, bonus: false, cap: 0 };
    enterPile();
    var armed = SG.armContinueIfNeeded(sessionToday(), S.goal, queueLen());
    if (!armed.skipped) {
      cross.bonus = true;
      cross.cap = armed.today.cap;
    }
    if (typeof switchTab === 'function') switchTab('study');
    save();
    renderAll();
    toast('一次过完各套到期卡');
  }
  function collectDeckStats() {
    var DS = window.DeckStats;
    var now = Date.now(), nowDay = dayKey();
    var rows = [];
    if (DS) {
      rows.push(DS.one({
        id: BUILTIN_DECK,
        name: (window.CustomDecks && window.CustomDecks.BUILTIN_NAME) || '示例卡堆',
        cards: DATA.cards,
        learn: builtinLearnFromStore(),
        now: now, nowDay: nowDay, Schedule: Sch, masteredBox: MASTERED_BOX
      }));
      var list = (window.CustomDecks && window.CustomDecks.listDecks()) || [];
      list.forEach(function (d) {
        var learn = (d.id === activeDeckId && !isBuiltin()) ? packLearning(S) : (d.learn || {});
        rows.push(DS.one({
          id: d.id,
          name: (d && d.name) || '我的卡堆',
          cards: (d && d.cards) || [],
          learn: learn,
          now: now, nowDay: nowDay, Schedule: Sch, masteredBox: MASTERED_BOX
        }));
      });
      return DS.sum(rows);
    }
    var t = S.today && S.today.day === nowDay ? S.today : { studied: 0, know: 0, forget: 0 };
    var sum = Sch.summaryOf(POOL, S.p, now);
    var mastered = 0, weak = 0;
    POOL.forEach(function (c) {
      var pr = getP(c.id);
      if (isMastered(pr)) mastered++;
      else if (pr.s > 0) weak++;
    });
    return {
      studied: t.studied || 0, know: t.know || 0, forget: t.forget || 0,
      due: sum.due, neu: sum.neu, mastered: mastered, weak: weak, total: POOL.length,
      nextAt: Sch.nextReviewAt(POOL, S.p, now) || 0,
      decks: [], multi: false
    };
  }
  function allTodayState() {
    var tot = collectDeckStats();
    return { day: dayKey(), studied: tot.studied, know: tot.know, forget: tot.forget };
  }
  function sanitizeState() {
    var ok = function (id) { return !!BYID[id]; };
    if (S.q && S.q.some(function (id) { return !ok(id); })) {
      S.q = S.q.filter(ok);
      staleQueue = true;
    }
    if (S.hist) S.hist.forEach(function (h) { h.q = (h.q || []).filter(ok); });
    Object.keys(S.relearn || {}).forEach(function (id) {
      if (!ok(id) || !S.relearn[id]) delete S.relearn[id];
    });
    S.roundLog = (S.roundLog || []).filter(function (e) { return e && ok(e.id); });
    var ch = S.filter.ch;
    if (ch !== 'all' && !CHBY[ch] && !(ch.indexOf('mod:') === 0 && MBY[ch.slice(4)])) {
      S.filter.ch = 'all';
    }
  }
  function syncDeckChrome() {
    var builtin = isBuiltin();
    var name = builtin ? (window.CustomDecks && window.CustomDecks.BUILTIN_NAME) || '示例卡堆' : '';
    if (!builtin && window.CustomDecks) {
      var d = window.CustomDecks.getDeck(activeDeckId);
      name = (d && d.name) || '我的卡堆';
    }
    var sub = $('#brandSub');
    if (sub) sub.textContent = name + '　' + POOL.length + ' 张';
    var foot = $('#meFoot');
    if (foot) {
      foot.textContent = '进度保存在本机，不上传。自定义卡堆与内置卡堆的进度互不影响。';
    }
    var guideBtn = $('#bookGuideBtn');
    if (guideBtn) guideBtn.hidden = !builtin;
    if (!builtin && S.ui && S.ui.book === 'guide') {
      S.ui.book = 'library';
      if ($('#pane-library')) {
        $$('#bookSeg button').forEach(function (b) { b.classList.toggle('active', b.dataset.book === 'library'); });
        $('#pane-library').hidden = false;
        if ($('#pane-guide')) $('#pane-guide').hidden = true;
      }
    }
    var seq = document.querySelector('#orderSeg [data-order="seq"]');
    if (seq) seq.textContent = builtin ? '按讲次' : '按顺序';
  }
  function switchToDeck(id, opts) {
    opts = opts || {};
    var Decks = window.CustomDecks;
    if (!Decks) return;
    if (!id) id = BUILTIN_DECK;
    if (id !== BUILTIN_DECK && !Decks.getDeck(id)) id = BUILTIN_DECK;
    if (!opts.force && !opts.skipPersist && id === activeDeckId) {
      syncDeckChrome();
      return;
    }
    if (!opts.skipPersist) save();
    exitCross({ skipRebuild: true });
    sessionUndo = null;
    activeDeckId = id;
    Decks.setActive(id);
    staleQueue = false;
    if (id === BUILTIN_DECK) {
      applyBuiltinIndex();
      var raw, o;
      try { raw = localStorage.getItem(KEY); o = raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
      if (o && typeof o === 'object') applyLearning(o);
      else applyLearning(fresh());
    } else {
      var deck = Decks.getDeck(id);
      applyCustomIndex(deck);
      applyLearning(deck && deck.learn);
    }
    sanitizeState();
    visitInPile = false;
    visitStartedAt = 0;
    S.p = Sch.migrateProgress(S.p || {});
    if (window.StatsViz) Viz.migrateDaily(S, (S.today && S.today.day) || dayKey());
    rebuildPlan({ keepHist: true, keepRoundLog: true });
    save();
    syncDeckChrome();
    if ($('#view-study')) syncStudySurface();
    renderAll();
    updateProgress();
    if (typeof syncSegs === 'function') syncSegs();
    if (typeof syncFace === 'function') syncFace();
  }
  function getPFor(id, deckId) {
    var pack = learnPack(deckId);
    if (!pack.p) pack.p = {};
    if (!pack.p[id]) pack.p[id] = { b: 0, d: 0, s: 0, k: 0, f: 0 };
    return pack.p[id];
  }
  function getP(id) { return getPFor(id, activeDeckId); }
  function ensureToday() {
    var k = dayKey();
    Viz.migrateDaily(S, (S.today && S.today.day) || k);
    var rolled = SG.rollToday(S.today, S.ui, k);
    if (rolled.rolled) {
      S.today = rolled.today;
      S.ui = rolled.ui;
      visitStartedAt = 0;
      visitInPile = false;
      exitCross({ skipRebuild: true });
      sessionUndo = null;
      Viz.migrateDaily(S, k);
      rebuildPlan({ keepHist: true, keepRoundLog: true });
    }
    return rolled.rolled;
  }
  function studyPhase() {
    if (inCross()) {
      if (!visitInPile) return 'cover';
      if (sessionDone() || !queueLen()) return 'empty';
      return 'study';
    }
    return SG.studyPhase(S, dayKey(), visitInPile);
  }
  function enterPile() {
    visitInPile = true;
    if (!visitStartedAt) visitStartedAt = Date.now();
    S.ui.sessionOn = true;
    S.ui.sessionDay = dayKey();
  }
  /* 默认计划在今日目标已完成后：本轮刚复习过的卡不进加练，即使 10 分钟档已经到期。 */
  function reviewHoldAfter() {
    if (!visitStartedAt) return 0;
    if (!Sch.isPlanFilter(S.filter)) return 0;
    if (!SG.reachedGoal(S.today, S.goal)) return 0;
    return visitStartedAt;
  }
  function showPause() {
    var pause = $('#pauseState');
    var title = $('#pauseTitle');
    var desc = $('#pauseDesc');
    var btn = $('#pauseContinue');
    if (!pause) return;
    pause.hidden = false;
    if (title) title.innerHTML = SG.pauseTitle().replace(/\n/g, '<br>');
    if (desc) {
      var all = allTodayState();
      var goal = S.goal || 30;
      var line = all.studied >= goal
        ? ('今日 ' + all.studied + ' / ' + goal + '，目标已完成')
        : ('今日 ' + all.studied + ' / ' + goal + '，还差 ' + (goal - all.studied) + ' 张');
      desc.innerHTML = line + '<br>这一轮还剩 ' + queueLen() + ' 张';
    }
    if (btn) btn.textContent = '继续';
  }
  function fillCover() {
    var goal = S.goal || 30, today = allTodayState().studied;
    var sum = planSummary();
    var eligible = sum.due + sum.neu;
    var next = nextReviewText();
    var kicker = $('#coverKicker'), title = $('#coverTitle'), desc = $('#coverDesc'), btn = $('#startBtn');
    if (kicker) kicker.textContent = '今日';
    if (title) {
      if (today >= goal) title.innerHTML = '今日目标<br>已经完成';
      else if (!eligible) title.innerHTML = '暂时没有<br>到期卡';
      else title.innerHTML = '开始今天的<br>背诵';
    }
    if (desc) {
      var counts = planCountLine(sum);
      if (today >= goal) {
        desc.innerHTML = eligible
          ? ('也可以再背几张<br>' + counts)
          : ('暂时没有到期卡' + (next ? '<br>下次复习 ' + next : ''));
      } else if (!eligible) {
        desc.innerHTML = '还没到达今日 ' + today + ' / ' + goal + ' 的目标，先不打卡。' +
          (next ? '<br>下次复习 ' + next : '');
      } else {
        desc.innerHTML = '目标 ' + goal + ' 张<br>' + counts;
      }
    }
    if (btn) {
      btn.hidden = !eligible;
      btn.textContent = today > 0 ? '继续' : '开始背';
    }
    syncDueEntry();
  }
  function syncStudySurface() {
    ensureToday();
    if (syncCheckin()) save();
    var phase = studyPhase();
    var view = $('#view-study');
    if (view) {
      view.classList.remove('phase-cover', 'phase-study', 'phase-empty', 'phase-pause');
      view.classList.add('phase-' + phase);
    }
    var cover = $('#sessionCover'), empty = $('#emptyState'), pause = $('#pauseState');
    if (cover) cover.hidden = phase !== 'cover';
    if (empty) empty.hidden = phase !== 'empty';
    if (pause) pause.hidden = phase !== 'pause';
    if (phase === 'cover') fillCover();
    if (phase === 'pause') showPause();
  }
  function startSession() {
    exitCross({ skipRebuild: true });
    rebuildPlan({ keepHist: true, keepRoundLog: true });
    if (!S.q.length) {
      save();
      syncStudySurface();
      toast('暂时没有到期卡');
      return;
    }
    enterPile();
    armContinueIfNeeded();
    save();
    renderAll();
  }
  /* 达到今日目标才记打卡；旧的「背过一张就加连胜」不再使用。 */
  function syncCheckin() {
    var k = dayKey();
    /* 用全部卡堆今日已练合计对照全局目标。当前这套没背够时，只要合计已达标，就不把已记下的打卡抹掉。 */
    var m = CI.migrate({ today: allTodayState(), goal: S.goal, checkins: S.checkins }, k);
    var same = S.streak === m.streak && S.lastDay === m.lastDay &&
      (S.checkins || []).join() === m.checkins.join();
    S.checkins = m.checkins;
    S.streak = m.streak;
    S.lastDay = m.lastDay;
    return !same;
  }
  function currentMilestone() {
    return CI.streakMilestone(S.checkins, dayKey());
  }
  function streakOn() {
    return SG.isStreakCelebrate(allTodayState(), S.goal, currentMilestone());
  }
  function applyStreakMarks() {
    var m = SG.syncStreakMarks({
      today: allTodayState(), goal: S.goal,
      streakSeenDay: S.streakSeenDay, streakTapDay: S.streakTapDay
    }, dayKey(), currentMilestone());
    var changed = S.streakSeenDay !== m.streakSeenDay || S.streakTapDay !== m.streakTapDay;
    S.streakSeenDay = m.streakSeenDay;
    S.streakTapDay = m.streakTapDay;
    if (changed && !streakOn()) emptySaid = false;
    return changed;
  }

  /* ---------------- 断签反馈页（不改打卡、不重置学习） ---------------- */
  function breakPage() { return $('#breakPage'); }
  function breakPageOpen() {
    var el = breakPage();
    return !!(el && !el.hidden);
  }
  function closeBreakPage() {
    var el = breakPage();
    if (!el || el.hidden) return false;
    el.hidden = true;
    el.setAttribute('aria-hidden', 'true');
    return true;
  }
  function setBreakSpeech(el, text) {
    if (!el) return;
    el.textContent = '';
    var parts = String(text || '').split('。').filter(function (s) { return s; });
    if (!parts.length) { el.textContent = text || ''; return; }
    parts.forEach(function (s, i) {
      if (i) el.appendChild(document.createElement('br'));
      el.appendChild(document.createTextNode(s + '。'));
    });
  }
  function maybeShowBreakPage() {
    var st = CI.breakStatus(S.checkins, dayKey(), S.breakAck);
    if (!CI.canShowBreak(studyPhase(), st)) return false;
    var speech = $('#breakSpeech');
    var el = breakPage();
    if (!speech || !el) return false;
    setBreakSpeech(speech, st.text);
    el.hidden = false;
    el.setAttribute('aria-hidden', 'false');
    S.breakAck = st.eventKey;
    save();
    var btn = $('#breakStart');
    if (btn && btn.focus) btn.focus();
    return true;
  }

  /* ---------------- 富文本渲染（粗体 + LaTeX + 分点） ---------------- */
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function tex(t) {
    if (window.katex) {
      try { return katex.renderToString(t, { throwOnError: false, strict: 'ignore', trust: false }); }
      catch (e) { /* 降级为纯文本 */ }
    }
    return esc(t);
  }
  function renderRich(src, split) {
    var toks = [];
    var s = String(src || '').replace(/\$([^$]+)\$/g, function (m, t) {
      toks.push(t); return '\u0001' + (toks.length - 1) + '\u0002';
    });
    var semi = (s.match(/；/g) || []).length;
    if (split && semi >= 2 && semi <= 14 && s.length > 48) s = s.replace(/；/g, '；\n');
    var html = s.split('\n').map(function (line) {
      if (!line.trim()) return '';
      var h = esc(line).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
      return '<div class="ln">' + h + '</div>';
    }).join('');
    return html.replace(/\u0001(\d+)\u0002/g, function (m, i) { return tex(toks[+i]); });
  }

  /* ---------------- 组卷 ---------------- */
  function inScope(c) {
    var f = S.filter, p = getP(c.id);
    if (f.ch !== 'all') {
      if (f.ch.indexOf('mod:') === 0) { if (c.m !== f.ch.slice(4)) return false; }
      else if (c.c !== f.ch) return false;
    }
    if (f.mode === 'star' && !c.star) return false;
    if (f.mode === 'core' && !(c.core || c.star)) return false;
    if (f.mode === 'wrong' && !(p.f > 0)) return false;
    return true;
  }
  /* 组卡（二级卡片的父卡）只做分组入口，不进复习队列，也不计入到期/未学统计。 */
  function scopedCards() { return POOL.filter(inScope); }
  function planSummary() { return Sch.summaryOf(scopedCards(), S.p, Date.now()); }
  function nextReviewText() {
    var t = Sch.nextReviewAt(scopedCards(), S.p, Date.now());
    return t ? Sch.formatNextReview(t, Date.now()) : '';
  }
  function planCountLine(sum) {
    sum = sum || planSummary();
    return '到期 ' + sum.due + ' 张，未学 ' + sum.neu + ' 张';
  }

  /* ---------------- 本轮重学：忘了的卡不算「过」 ----------------
     忘了不再像「会了」一样被划走了事：隔 RELEARN_GAP 张插回队列再考一次，
     最多重考 RELEARN_MAX 次；连忘到上限才交给调度层的 10 分钟档，
     免得同一张卡在本轮里无限循环。
     S.relearn[id] = { w: 前面还要背几张才轮到它, n: 本轮已忘次数 }。
     这张表落盘，中途退出 App 回来仍会补考；答会了就删掉。 */
  var RELEARN_GAP = 4, RELEARN_MAX = 2;
  function relearnState() {
    if (!S.relearn || typeof S.relearn !== 'object') S.relearn = {};
    return S.relearn;
  }
  function copyRelearn(r) {
    var o = {};
    Object.keys(r || {}).forEach(function (k) {
      if (r[k] && typeof r[k] === 'object') o[k] = { w: r[k].w || 0, n: r[k].n || 0 };
    });
    return o;
  }
  function tickRelearn(exceptId) {
    var rel = relearnState();
    Object.keys(rel).forEach(function (id) {
      if (id !== exceptId) rel[id].w = Math.max(0, (rel[id].w || 0) - 1);
    });
  }
  /* 组卷后把待重考卡并回队列：w 小的靠前，w<=0 时下一张就是它。
     protectFirst 用于切页回来 / 定时重排，别把正在看的那张挤下队首。 */
  function mergeRelearn(ids, protectFirst) {
    var rel = relearnState();
    var pend = Object.keys(rel).filter(function (id) { return !!BYID[id] && rel[id]; });
    if (!pend.length) return ids;
    var out = ids.filter(function (id) { return pend.indexOf(id) < 0; });
    pend.sort(function (a, b) { return (rel[a].w || 0) - (rel[b].w || 0); });
    pend.forEach(function (id) {
      var at = Math.min(out.length, Math.max(protectFirst ? 1 : 0, Math.max(0, rel[id].w || 0)));
      out.splice(at, 0, id);
    });
    return out;
  }
  /* 最后一次判定是「忘」的卡，加练保活拦截要对它放行 */
  function forgotExempt() {
    var out = {};
    Object.keys(S.p || {}).forEach(function (id) {
      if (S.p[id] && S.p[id].r === 0) out[id] = 1;
    });
    return out;
  }
  function assembleQueue(opts) {
    opts = opts || {};
    var ids = Sch.buildQueue({
      cards: scopedCards(),
      progress: S.p,
      filter: S.filter,
      now: Date.now(),
      order: S.filter.order,
      keepFirst: opts.keepFirst || null,
      keepManual: !!opts.keepManual,
      exclude: opts.exclude,
      excludeReviewedAfter: opts.excludeReviewedAfter != null ? opts.excludeReviewedAfter : reviewHoldAfter(),
      holdExempt: forgotExempt()
    });
    /* 计划表只收「到期 + 未学」，忘了的卡 10 分钟内不在其中，
       靠本轮重考表补回来；若它已到期进了 due，先去重再按 w 插位。 */
    return mergeRelearn(ids, !!(opts.keepFirst || opts.keepManual));
  }
  function rebuildPlan(opts) {
    opts = opts || {};
    var ids = assembleQueue(opts);
    S.q = ids;
    if (opts.soft) {
      S.round = S.round || { total: 0, done: 0 };
      S.round.total = (S.round.done || 0) + ids.length;
    } else {
      S.round = { total: ids.length, done: 0 };
      if (!opts.keepHist) S.hist = [];
      /* 新组一卷（再练一轮、改范围等）清空本轮判定；续背/启动刷新要 keepRoundLog。 */
      if (!opts.keepRoundLog) S.roundLog = [];
    }
    return ids;
  }
  function buildQueue(keepFirst, resume) {
    rebuildPlan({ keepFirst: keepFirst ? S.q[0] : null });
    if (resume) armContinueIfNeeded();
    save(); renderAll();
  }
  function refreshQueue(keepFirst) {
    rebuildPlan({ keepFirst: keepFirst ? S.q[0] : null, soft: true, keepHist: true });
  }

  /* ---------------- 评分 / 撤销 ---------------- */
  var busy = false;
  function snapshot(id) {
    /* 仍写入 hist 以便兼容旧数据；界面撤销只用本次打开的 sessionUndo。 */
    if (inCross() && queueFront() && queueFront().deckId !== activeDeckId) return;
    S.hist.push({
      id: id, p: Object.assign({}, getP(id)), q: S.q.slice(),
      round: Object.assign({}, S.round), today: Object.assign({}, S.today),
      streak: S.streak, lastDay: S.lastDay, checkins: (S.checkins || []).slice(),
      daily: Viz.copyDaily(S.daily), relearn: copyRelearn(S.relearn)
    });
    if (S.hist.length > 25) S.hist.shift();
  }
  function captureUndo(item) {
    var pack = learnPack(item.deckId);
    sessionUndo = {
      deckId: item.deckId,
      cardId: item.id,
      pack: {
        p: copyJson(pack.p || {}),
        q: (pack.q || []).slice(),
        round: copyJson(pack.round || {}),
        today: copyJson(pack.today || {}),
        daily: Viz.copyDaily(pack.daily),
        relearn: copyRelearn(pack.relearn),
        reviews: (pack.reviews || []).slice(),
        reviewsCapped: pack.reviewsCapped,
        roundLog: (pack.roundLog || []).slice()
      },
      crossQ: inCross() ? cross.q.map(function (it) { return { id: it.id, deckId: it.deckId }; }) : null,
      globals: {
        streak: S.streak,
        lastDay: S.lastDay,
        checkins: (S.checkins || []).slice(),
        streakSeenDay: S.streakSeenDay,
        streakTapDay: S.streakTapDay
      }
    };
  }
  function tickRelearnPack(pack, exceptId) {
    if (!pack.relearn || typeof pack.relearn !== 'object') pack.relearn = {};
    Object.keys(pack.relearn).forEach(function (id) {
      if (id !== exceptId) pack.relearn[id].w = Math.max(0, (pack.relearn[id].w || 0) - 1);
    });
  }
  function grade(kind) {
    var item = queueFront();
    if (!item || !item.id) return;
    var id = item.id, deckId = item.deckId;
    var pack = learnPack(deckId);
    tipHint = '';   /* 新的一次判定清掉上一条提示 */
    captureUndo(item);
    snapshot(id);
    ensureToday();
    ensureLearnToday(pack);
    if (!pack.round) pack.round = { total: 0, done: 0 };
    if (!pack.today) pack.today = { day: dayKey(), studied: 0, know: 0, forget: 0 };
    if (!pack.relearn || typeof pack.relearn !== 'object') pack.relearn = {};
    var p = getPFor(id, deckId), now = Date.now();
    var prev = p.lt ? Number(p.lt) : 0;
    if (!(prev > 0)) prev = 0;
    var rec = Reviews.append(pack.reviews || [], {
      id: id, t: now, prev: prev, iv: prev ? now - prev : 0,
      r: kind === 'know' ? 1 : 0
    }, pack.reviewsCapped);
    pack.reviews = rec.list;
    pack.reviewsCapped = rec.capped;
    revIdx = null;   /* 复习日志变了，卡背面的本机统计要重算 */
    pack.p[id] = Sch.gradeP(p, kind, now);
    pack.p[id].lt = now;
    pack.p[id].r = kind === 'know' ? 1 : 0;  /* 最后判定：忘了的卡要能进加练 */
    /* 记忆模型（度量层）：只维护 h / df，不驱动间隔。
       gapDays = 距上次复习的实际天数；首次学习 gap=0 且 first=true。 */
    if (MM) {
      var first = !(prev > 0);
      var mr = MM.applyGrade({ h: p.h, df: p.df }, kind,
        first ? 0 : (now - prev) / MM.DAY, first);
      pack.p[id].h = mr.h;
      pack.p[id].df = mr.df;
    }
    /* 又背掉一张：其余待重考的卡往前挪一格 */
    tickRelearnPack(pack, id);
    var rel = pack.relearn, retryN = 0;
    if (kind === 'know') {
      pack.today.know++;
      pack.today.studied++;       /* 只有答「会了」才算过了一张 */
      pack.round.done++;
      delete rel[id];
    } else if (kind === 'forget') {
      pack.today.forget++;        /* 忘了只记「忘」，不占今日已背、不推进本轮进度 */
      retryN = ((rel[id] && rel[id].n) || 0) + 1;
      if (retryN <= RELEARN_MAX) rel[id] = { w: RELEARN_GAP, n: retryN };
      else delete rel[id];     /* 连忘到上限，交给 10 分钟档 */
    }
    if (!pack.roundLog) pack.roundLog = [];
    pack.roundLog.push({ id: id, r: kind === 'know' ? 1 : 0, t: now });
    pack.daily = Viz.recordGrade(pack.daily, dayKey(), kind);
    Viz.pruneDaily(pack.daily, dayKey());
    if (inCross()) {
      cross.q.shift();
      if (kind === 'forget' && retryN <= RELEARN_MAX) {
        var at = Math.min(cross.q.length, Math.max(0, RELEARN_GAP));
        cross.q.splice(at, 0, { id: id, deckId: deckId });
      }
    } else {
      S.q.shift();
    }
    if (kind === 'forget') {
      tipHint = retryN <= RELEARN_MAX
        ? '没记住，' + RELEARN_GAP + ' 张后再考一次'
        : '还是没记住，10 分钟后再见';
    }
    if (!inCross()) rebuildPlan({ soft: true, keepHist: true });
    if (deckId !== activeDeckId) persistDeckLearn(deckId, pack);
    syncCheckin();
    save();
    // 视图由 act() 用增量推进刷新，不再整块重建牌堆
  }
  function undo() {
    var h = sessionUndo;
    if (!h) { toast('没有可撤销的操作'); return; }
    sessionUndo = null;
    tipHint = '';
    var pack = learnPack(h.deckId);
    var snap = h.pack;
    pack.p = snap.p;
    pack.q = (snap.q || []).slice();
    pack.round = snap.round;
    pack.today = snap.today;
    pack.daily = snap.daily;
    pack.relearn = copyRelearn(snap.relearn);
    pack.reviews = (snap.reviews || []).slice();
    pack.reviewsCapped = snap.reviewsCapped;
    pack.roundLog = (snap.roundLog || []).slice();
    if (h.crossQ && inCross()) {
      cross.q = h.crossQ.map(function (it) { return { id: it.id, deckId: it.deckId }; });
    }
    if (h.globals) {
      S.streak = h.globals.streak;
      S.lastDay = h.globals.lastDay;
      S.checkins = (h.globals.checkins || []).slice();
      S.streakSeenDay = h.globals.streakSeenDay;
      S.streakTapDay = h.globals.streakTapDay;
    }
    revIdx = null;
    if (h.deckId !== activeDeckId) persistDeckLearn(h.deckId, pack);
    syncCheckin();
    applyStreakMarks();
    if (canStudyNow()) visitInPile = true;
    save(); renderAll();
    toast('已撤销上一张');
  }
  function act(kind) {
    if (busy || !canStudyNow() || studyPhase() !== 'study') return;
    if (!isFlipped()) {
      // 没看答案就判定没有意义：弹性回位 + 轻抖 + 提示先翻面
      var cur = cardEl();
      if (cur) {
        cur.style.transform = '';
        cur.classList.add('snap', 'nudge');
        setTimeout(function () { cur.classList.remove('snap', 'nudge'); }, 430);
      }
      toast('先点一下卡片看答案');
      return;
    }
    busy = true;
    var el = cardEl();
    if (el) {
      setBuddyMotion(el, kind === 'know' ? 1 : -1);
      var bd = $('.buddy-act', el);   // 甩出前收掉探头动作，否则它会盖住翻滚动画
      if (bd) bd.classList.remove('peek');
    }
    grade(kind);                   // 数据即时落盘，统计不滞后
    advanceDeck(el, kind);         // 牌堆连续推进，不重建 DOM
    updateProgress(); syncFace();
    if (el) {
      setTimeout(function () {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, FLY_MS + 40);
    }
    setTimeout(function () { busy = false; }, RELEASE_MS);
  }

  /* ---------------- 卡片 DOM ---------------- */
  function topTags(c) {
    var h = '';
    if (inCross() && c && c._deckName) h += '<span class="tag deck">' + esc(c._deckName) + '</span>';
    h += '<span class="tag">' + esc(c.label) + '</span>';
    if (c.s) h += '<span class="tag sec">' + esc(c.s) + '</span>';
    if (c.g && c._gn > 1) h += '<span class="tag grp">组 ' + c._gi + '/' + c._gn + '</span>';
    if (c.exam && c.exam !== '通用') h += '<span class="tag exam">' + esc(c.exam) + '</span>';
    if (c.star) h += '<span class="tag star">★</span>';
    else if (c.core) h += '<span class="tag core">核心</span>';
    return h;
  }
  /* Q 版鲸鱼娘：连续动作，不做「换图硬切」。
     拖拽系数 t ∈ [-1,1] 直接驱动 CSS 变量（倾斜 / 转身 / 惯性滞后 / 拉伸），
     翻面与甩出是独立的动作层动画，四层叠加出一整套连贯动作。
     另做边界夹取：卡片快出屏时她「跟不上」，自动往回让，始终留在画面里。 */
  function buddyGeo(el) {
    if (!el._geo) {
      // 卡片是 .deck（inset:0）的绝对定位子元素，所以它的左缘与宽度＝牌区
      var a = $('#deckArea');
      var r = a ? a.getBoundingClientRect() : el.getBoundingClientRect();
      el._geo = { left: r.left, width: r.width, vw: window.innerWidth || 380 };
    }
    return el._geo;
  }
  function setBuddyMotion(el, t, tx) {
    if (!el) return;
    var b = el._buddy || (el._buddy = $('.card-buddy', el));
    if (!b) return;
    var m = b._m || (b._m = { bx: null, lift: null, lean: null, turn: null, sq: null });
    /* 逐变量比对后才写：拖动时每帧都调用，无脑 setProperty 会让样式系统反复失效 */
    function put(k, v, unit) {
      if (m[k] === v) return;
      m[k] = v;
      b.style.setProperty('--' + k, v + unit);
    }
    if (!t) {
      if (el.getAttribute('data-buddy-dir')) el.removeAttribute('data-buddy-dir');
      put('bx', 0, 'px'); put('lift', 0, 'px'); put('lean', 0, 'deg');
      put('turn', 0, 'deg'); put('sq', 1, '');
      return;
    }
    var dir = t < 0 ? 'left' : 'right';
    if (el.getAttribute('data-buddy-dir') !== dir) el.setAttribute('data-buddy-dir', dir);
    var ad = Math.min(1, Math.abs(t));
    var g = buddyGeo(el);
    var anchor = g.left + (tx || 0) + g.width - 70;   // 她贴在卡片右缘时的屏幕坐标
    var over = Math.max(0, anchor + 74 - (g.vw - 6));  // 越过右边界多少
    var under = Math.max(0, 6 - anchor);               // 越过左边界多少
    var clamp = under - over;                         // 跟不上就往回让
    // 保留两位小数，避免浮点尾数导致「值一直在变」而反复写样式
    put('bx', Math.round((-t * 7 + clamp) * 100) / 100, 'px');   // 惯性滞后 + 边界夹取
    put('lift', Math.round(ad * 5 * 100) / 100, 'px');          // 被拎起来一点
    put('lean', Math.round(t * 9 * 100) / 100, 'deg');          // 侧倾
    put('turn', Math.round(t * 14 * 100) / 100, 'deg');        // 顺势转身
    put('sq', Math.round((1 + ad * .04) * 1000) / 1000, '');    // 拉长
  }
  function buddyPeek(el) {
    if (!el || REDUCE) return;
    var act = $('.buddy-act', el);
    if (!act) return;
    act.classList.remove('peek');
    void act.offsetWidth;
    act.classList.add('peek');
    setTimeout(function () { act.classList.remove('peek'); }, 540);
  }
  /* 卡片背面的「记忆强度」条。
     两个数字必须分开写，不能揉成一个：
       「约 X 天」= DHP 模型估计（论文系数 + 这张卡自己的失败历史）
       「本机 N 次记得 K 次」= 你自己的自报记录（真数据，样本少时噪声大）
     样本不足 3 条就不显示本机那一项 —— 2 条样本的「100%」没有意义。 */
  var revIdx = null;
  function reviewIndex() {
    var list = S.reviews || [];
    if (!revIdx || revIdx.len !== list.length) {
      var m = {};
      list.forEach(function (e) {
        var k = String(e.id);
        if (!m[k]) m[k] = { n: 0, k: 0 };
        m[k].n++; if (e.r) m[k].k++;
      });
      revIdx = { len: list.length, m: m };
    }
    return revIdx.m;
  }
  function memStripHtml(c) {
    if (!MM) return '';
    var p = getPFor(c.id, c && c._deckId);
    var seen = (p.s || 0) > 0 || (p.b || 0) > 0 || (p.k || 0) > 0;
    if (!seen) {
      return '<div class="mem-strip"><div class="mem-line">' +
        '<span class="mem-k">记忆强度</span><span class="mem-v">还没复习过</span></div></div>';
    }
    var st = MM.normalizeState({ h: p.h, df: p.df });
    var rs = reviewIndex()[String(c.id)] || { n: 0, k: 0 };
    var sub = '模型估计';
    if (rs.n >= 3) sub += ' · 本机 ' + rs.n + ' 次记得 ' + rs.k + ' 次';
    return '<div class="mem-strip">' +
      '<div class="mem-line"><span class="mem-k">记忆强度</span>' +
      '<span class="mem-v">' + esc(MM.describeHalfLife(st.h)) + '</span>' +
      '<span class="mem-dot">·</span>' +
      '<span class="mem-v">难度 ' + esc(MM.difficultyLabel(st.df)) + '</span></div>' +
      '<div class="mem-sub">' + esc(sub) + '</div></div>';
  }
  /* 重考回来的卡给一个极轻的文字标记，复用现有 tag 样式，不新增视觉语言。
     牌堆节点会被 advanceDeck 复用，所以每次升位都要同步一次。 */
  function syncRetryTag(el) {
    if (!el) return;
    var pack = learnPack(el.getAttribute('data-deck') || activeDeckId);
    var need = !!(pack.relearn && pack.relearn[el.getAttribute('data-id')]);
    $$('.card-top', el).forEach(function (top) {
      var tag = top.querySelector('.tag-retry');
      if (need && !tag) {
        tag = document.createElement('span');
        tag.className = 'tag grp tag-retry';
        tag.textContent = '重考';
        top.insertBefore(tag, top.firstChild);
      } else if (!need && tag && tag.parentNode) tag.parentNode.removeChild(tag);
    });
  }
  function buildCard(c, pos) {
    var el = document.createElement('article');
    el.className = 'card';
    el.setAttribute('data-pos', pos);
    el.setAttribute('data-id', c.id);
    if (c && c._deckId) el.setAttribute('data-deck', c._deckId);
    var tags = topTags(c);
    el.innerHTML =
      '<div class="card-inner">' +
        '<div class="face front">' +
          '<div class="card-top">' + tags + '</div>' +
          '<div class="q-label">问题　先在心里答一遍</div>' +
          '<div class="q-wrap">' +
            '<div class="q-text">' + renderRich(c.q, false) + '</div>' +
          '</div>' +
          '<div class="card-foot"><span>点卡片看答案</span></div>' +
        '</div>' +
        '<div class="face back">' +
          '<div class="card-top">' + tags + '</div>' +
          '<div class="q-mini"><i>问</i><div class="q-body">' + renderRich(c.q, false) + '</div></div>' +
          '<div class="answer">' + renderRich(c.a, false) + '</div>' +
          memStripHtml(c) +
        '</div>' +
      '</div>' +
      '<img class="card-peek" alt="" src="img/manga/peek.png" onerror="this.classList.add(\'cast-missing\');this.removeAttribute(\'src\');">';
    if (pos > 0) el.style.pointerEvents = 'none';
    if ((c._deckId || activeDeckId) === BUILTIN_DECK && window.Glossary) {
      Glossary.linkify(el.querySelector('.q-text'));
      Glossary.linkify(el.querySelector('.q-mini .q-body'));
      Glossary.linkify(el.querySelector('.answer'));
    }
    syncRetryTag(el);
    return el;
  }
  /* 牌区宽度缓存：threshold() 每帧都会被调用，若每次都读 clientWidth
     会强制同步布局（低端机上掉帧，滑动手感发涩）。只在 resize 时失效。 */
  var deckW = 0;
  function deckWidth() {
    if (!deckW) {
      var a = $('#deckArea');
      deckW = (a && a.clientWidth) || 340;
    }
    return deckW;
  }
  function resetDeckMetrics() {
    deckW = 0;
    $$('.card').forEach(function (c) { c._geo = null; });
  }
  window.addEventListener('resize', resetDeckMetrics);
  window.addEventListener('orientationchange', resetDeckMetrics);
  function threshold() { return Math.min(112, deckWidth() * .28); }
  function setCue(dx) {
    var l = $('#cueLeft'), r = $('#cueRight'), bar = $('#gestureBar');
    var flipped = isFlipped();
    if (!flipped || !dx) {
      l.style.opacity = 0; r.style.opacity = 0;
      l.classList.remove('on'); r.classList.remove('on');
      if (bar) bar.removeAttribute('data-lock');
      return;
    }
    var p = Math.min(1, Math.abs(dx) / threshold());
    l.style.opacity = dx < 0 ? p : 0;
    r.style.opacity = dx > 0 ? p : 0;
    l.classList.toggle('on', dx < 0 && p >= 1);
    r.classList.toggle('on', dx > 0 && p >= 1);
    if (bar) bar.setAttribute('data-lock', p >= 1 ? (dx > 0 ? 'know' : 'forget') : '');
  }
  function cardEl() { return $('#deck .card[data-pos="0"]:not(.leaving)'); }
  function isFlipped() { var el = cardEl(); return !!(el && el.classList.contains('flipped')); }
  function flip() {
    if (studyPhase() !== 'study') return;
    var el = cardEl();
    if (!el) return;
    el.classList.remove('snap');
    el.classList.toggle('flipped');
    if (!S.seenTip) { S.seenTip = 1; save(); updateTip(); }
    syncFace();
    /* 手册版探身图是静态的，翻面不再播惯性动作 */
  }
  /* 未翻面时两侧判定键压暗且不可点：先看答案，再判定 */
  function syncFace() {
    var back = isFlipped();
    var bar = $('#gestureBar');
    if (bar) bar.setAttribute('data-face', back ? 'back' : 'front');
    var fb = $('#flipBtn');
    if (fb) fb.textContent = '看答案';
  }
  /* 判定反馈写在底部已有的提示行里，不用浮层盖住手势栏 */
  var tipHint = '';
  function updateTip() {
    var t = $('#tipLine');
    if (!t) return;
    if (tipHint) { t.textContent = tipHint; return; }
    if (!S.seenTip) { t.textContent = '点卡片翻面　左右滑判定'; return; }
    var total = S.round.total || 0;
    t.textContent = S.q.length
      ? '本轮第 ' + Math.min(total, S.round.done + 1) + ' 张 · 还剩 ' + S.q.length + ' 张'
      : '本轮已背完';
  }
  function bindDragOnce(el) {
    if (!el || el._dragBound) return;
    el._dragBound = true;
    bindDrag(el);
  }
  function bindDrag(el) {
    var x0 = 0, y0 = 0, dx = 0, dy = 0, down = false;
    var horiz = false, locked = false;
    var lastX = 0, lastT = 0, vx = 0;

    /* 直接在 pointermove 里写样式：不再绕一层 rAF。
       遍历到 rAF 会多隔一帧（掉帧时更明显），而且某些内嵌 WebView 在
       拖动过程中 rAF 回调会被推迟，表现为「手动了、屏幕不动」。
       阈值与牌区宽度都已缓存，这里只是纯样式写入，不会强制同步布局。 */
    function paint(d) {
      var ad = Math.abs(d.x), sign = d.x < 0 ? -1 : 1, th = threshold();
      var travel = ad > th ? th + (ad - th) * .32 : ad;
      var tx = sign * travel;
      el.style.transform = 'translate3d(' + tx + 'px,' + (d.y * .14) + 'px,0) rotate(' + (tx / 22) + 'deg)';
      setBuddyMotion(el, ad > 4 ? sign * Math.min(1, ad / th) : 0, tx);
      setCue(d.x);
      var nowLocked = isFlipped() && ad >= th;
      if (nowLocked !== locked) {
        locked = nowLocked;
        el.classList.toggle('lock-know', locked && sign > 0);
        el.classList.toggle('lock-forget', locked && sign < 0);
      }
    }

    el.addEventListener('pointerdown', function (e) {
      if (el.classList.contains('leaving')) return;
      if (e.target.closest && e.target.closest('button')) return;
      down = true; horiz = false; locked = false; dx = dy = 0; el._mv = 0;
      x0 = e.clientX; y0 = e.clientY;
      lastX = e.clientX; lastT = e.timeStamp || Date.now(); vx = 0;
      try { el.setPointerCapture(e.pointerId); } catch (err) {}
    });
    el.addEventListener('pointermove', function (e) {
      if (!down) return;
      el._mv = (el._mv || 0) + 1;
      dx = e.clientX - x0; dy = e.clientY - y0;
      /* 速度（px/ms，带阻尼平滑）：供「快速轻扫」判定用。
         真机上一次快甩常常只有一两个 move，靠距离判定会误判成没滑动。 */
      var now = e.timeStamp || Date.now();
      if (lastT && now > lastT) {
        vx = vx * 0.55 + ((e.clientX - lastX) / (now - lastT)) * 0.45;
      }
      lastX = e.clientX; lastT = now;
      if (!horiz && (Math.abs(dx) > 6 || Math.abs(dy) > 6)) {
        horiz = Math.abs(dx) > Math.abs(dy);
      }
      if (!horiz) return;
      if (e.cancelable) e.preventDefault();
      if (!el.classList.contains('dragging')) el.classList.add('dragging');
      paint({ x: dx, y: dy });
    });
    function end(e) {
      if (!down) return;
      down = false;
      locked = false;
      el.classList.remove('dragging', 'lock-know', 'lock-forget');
      el._gestureEnd = Date.now();
      setCue(0);
      var cancelled = e && e.type === 'pointercancel';
      /* 抬手坐标才是真正的终点：手快时最后一个 move 可能离抬起位置差很远，
         只按最后的 move 判定会「明明划过去了却没反应」。 */
      if (e && !cancelled && typeof e.clientX === 'number') {
        dx = e.clientX - x0; dy = e.clientY - y0;
      }
      var dist = Math.abs(dx), th = threshold();
      /* 被浏览器取消（个别 WebView 仍会接管手势）时，若已经明确划过了判定线，
         就按已有的距离判定，而不是默默回弹——否则用户会觉得「滑了没反应」。 */
      var flick = horiz && dist > th * .42 && Math.abs(vx) > .45;
      var passed = horiz && (dist > th || (flick && !cancelled));
      if (window.__GDBG) window.__GDBG.push({ dx: Math.round(dx), dy: Math.round(dy), horiz: horiz,
        vx: Math.round(vx * 100) / 100, dist: Math.round(dist), th: Math.round(th),
        flick: flick, passed: passed, type: e && e.type, cx: e && e.clientX, x0: Math.round(x0), moves: el._mv || 0 });
      if (passed) {
        act(dx > 0 ? 'know' : 'forget');
      } else {
        // 弹性回位；轻点按「松手总位移」判定——手机上手指抖动普遍有几像素，
        // 不能因为微小位移就取消翻面（老的 moved=5px 阈值会让轻点十有八九失效）
        el.classList.add('snap');
        el.style.transform = '';
        setBuddyMotion(el, 0);
        setTimeout(function () { el.classList.remove('snap'); }, SNAP_MS);
        if (!cancelled && Math.abs(dx) <= 18 && Math.abs(dy) <= 18 &&
            !(e.target.closest && e.target.closest('button'))) flip();
      }
    }
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    /* 兜底：个别内嵌 WebView 只派发 click、不成套派发 pointer 事件 */
    el.addEventListener('click', function (e) {
      if (Date.now() - (el._gestureEnd || 0) < 700) return;
      if (e.target.closest && e.target.closest('button')) return;
      flip();
    });
  }

  /* ---------------- 渲染 ---------------- */

  function setSpeechLines(el, text) {
    if (!el) return;
    el.textContent = '';
    var parts = String(text || '').split('。').filter(function (s) { return s; });
    if (!parts.length) { el.textContent = text || ''; return; }
    parts.forEach(function (s, i) {
      if (i) el.appendChild(document.createElement('br'));
      el.appendChild(document.createTextNode(s + '。'));
    });
  }
  function revealEmptyMore() {
    if (emptySaid) return;
    var empty = $('#emptyState');
    var speech = $('#emptySpeech');
    if (!empty || empty.hidden || !speech || speech.hidden) return;
    emptySaid = true;
    var more = $('#emptyMore');
    if (more) {
      if (streakOn()) {
        setSpeechLines(more, SG.streakMoreLine(currentMilestone()));
        S.streakTapDay = dayKey(); save();
      } else {
        more.textContent = doneMoreLine();
      }
      more.hidden = false;
      more.classList.remove('is-in');
      if (!REDUCE) {
        void more.offsetWidth;
        more.classList.add('is-in');
      }
    }
    var btn = $('#emptyCastBtn');
    if (btn) btn.setAttribute('aria-label', '她已经说完了');
  }
  function showEmpty(opts) {
    opts = opts || {};
    var qlen = queueLen();
    var scopeN = scopedCards().length;
    var emptyScope = SG.isEmptyScope(S.today, S.round, qlen, scopeN);
    var goalReached = SG.reachedGoal(allTodayState(), S.goal);
    var finished = goalReached;
    var noDue = !qlen && !emptyScope && !goalReached;
    var useStreak = !!(finished && streakOn());
    var day = dayKey();
    var streakSeen = S.streakSeenDay === day;
    var streakTapped = S.streakTapDay === day;
    var wrong = inCross() ? 0 : CARDS.filter(function (c) { return getP(c.id).f > 0; }).length;
    var empty = $('#emptyState');
    var title = $('#emptyTitle');
    var desc = $('#emptyDesc');
    var speech = $('#emptySpeech');
    var more = $('#emptyMore');
    var castBtn = $('#emptyCastBtn');
    var again = $('#emptyAgain');
    var next = nextReviewText();
    empty.hidden = false;
    /* 队列还在时不要切到「只练忘记的」，以免重组成卷丢掉剩下的卡 */
    $('#emptyWrong').style.display = (!qlen && wrong) ? '' : 'none';
    empty.classList.toggle('has-speech', finished);
    empty.classList.toggle('is-streak', useStreak);
    var cast = empty.querySelector('.empty-cast');
    if (cast) {
      var src = useStreak ? 'img/manga/sit-streak-clean.png' : 'img/manga/sit.png';
      if (cast.getAttribute('src') !== src) cast.setAttribute('src', src);
    }
    if (again) {
      if (inCross() && !qlen) {
        again.textContent = '回到学习';
        again.hidden = false;
      } else {
        var lab = SG.continueLabel(sessionToday(), S.goal, qlen);
        again.textContent = lab || '再背几张';
        again.hidden = !qlen || !lab;
      }
    }
    var socBtnEmpty = $('#emptySocratic');
    var socNote = $('#emptySocNote');
    if (socBtnEmpty) socBtnEmpty.hidden = inCross();
    if (socNote) socNote.hidden = !inCross();
    if (finished) {
      if (title) title.hidden = true;
      if (speech) {
        speech.hidden = false;
        setSpeechLines(speech, useStreak ? SG.streakSpeech(currentMilestone()) : doneSpeechLine());
      }
      if (useStreak && !streakSeen) { S.streakSeenDay = day; save(); }
      if (useStreak) emptySaid = streakTapped;
      if (useStreak && streakTapped) {
        if (more) {
          setSpeechLines(more, SG.streakMoreLine(currentMilestone()));
          more.hidden = false;
        }
      }
      if (desc) {
        desc.innerHTML = qlen
          ? '休息一下，也可以再背几张。'
          : ('暂时没有到期卡' + (next ? '<br>下次复习 ' + next : ''));
      }
      if (castBtn) {
        castBtn.hidden = false;
        castBtn.setAttribute('aria-label', emptySaid ? '她已经说完了' : '听她再说一句');
      }
    } else if (noDue) {
      emptySaid = false;
      if (title) { title.hidden = false; title.innerHTML = '暂时没有<br>到期卡'; }
      if (speech) speech.hidden = true;
      if (desc) {
        var today = allTodayState().studied, goal = S.goal || 30;
        desc.innerHTML = '今日 ' + today + ' / ' + goal + '，还没到达目标，先不打卡。' +
          (next ? '<br>下次复习 ' + next : '');
      }
      if (more) { more.hidden = true; more.textContent = ''; more.classList.remove('is-in'); }
      if (castBtn) castBtn.hidden = true;
    } else {
      emptySaid = false;
      if (title) { title.hidden = false; title.innerHTML = '这个范围<br>暂时没有卡片'; }
      if (speech) speech.hidden = true;
      if (desc) desc.innerHTML = '换个讲次或范围试试，<br>也可以先去题库看看。';
      if (more) { more.hidden = true; more.textContent = ''; more.classList.remove('is-in'); }
      if (castBtn) castBtn.hidden = true;
    }
    if (more && !emptySaid) { more.hidden = true; more.textContent = ''; more.classList.remove('is-in'); }

    var enter = !!(opts.enter && !REDUCE && finished && !(useStreak && streakSeen));
    if (enter) {
      clearEmptyMotion(empty);
      empty.classList.add('slide-in');
      void empty.offsetWidth;
      empty.classList.add('is-in');
      emptyEnterTimer = setTimeout(function () {
        empty.classList.remove('slide-in', 'is-in');
        emptyEnterTimer = 0;
      }, FLY_MS + 40);
    } else if (!opts.keepMotion) {
      clearEmptyMotion(empty);
    }
  }
  function trimStudyQueue() {
    if (inCross()) {
      while (cross.q.length && !cardOf(cross.q[0].id)) cross.q.shift();
      return;
    }
    while (S.q.length && !BYID[S.q[0]]) S.q.shift();
  }
  function visibleQueueIds() {
    if (sessionDone()) return [];
    if (inCross()) return cross.q.slice(0, 3).map(function (it) { return it.id; });
    return S.q.slice(0, 3);
  }
  /* 全量重建：启动、切范围、撤销、跳题等非连续动线 */
  function renderDeck() {
    var deck = $('#deck');
    $$('.card.leaving', deck).forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
    busy = false;
    deck.innerHTML = '';
    trimStudyQueue();
    if (studyPhase() === 'pause') {
      busy = false;
      deck.innerHTML = '';
      showPause();
      syncStudySurface();
      updateProgress();
      syncFace();
      return;
    }
    var ids = sessionDone() ? [] : visibleQueueIds();
    if (!ids.length) { showEmpty(); syncStudySurface(); updateProgress(); syncFace(); return; }
    emptySaid = false;
    clearEmptyMotion();
    ids.forEach(function (id, pos) { deck.appendChild(buildCard(cardOf(id), pos)); });
    bindDragOnce(deck.children[0]);
    deck.classList.remove('deck-in'); void deck.offsetWidth; deck.classList.add('deck-in');
    syncStudySurface(); updateProgress(); syncFace();
  }
  /* 连续推进：飞出的卡留着播完动画，后面两张原地升位，末尾只补一张新卡。
     复用 DOM 节点，CSS transition 才能把「牌堆往前挪」演出来，也不会重跑 KaTeX。 */
  function advanceDeck(flying, kind) {
    var deck = $('#deck');
    if (flying) {
      flying.classList.add('leaving');
      flying.classList.add(kind === 'know' ? 'fly-right' : 'fly-left');
      flying.style.transform = '';
      flying.style.pointerEvents = 'none';
    }
    setCue(0);

    trimStudyQueue();
    var want = sessionDone() ? [] : visibleQueueIds();
    if (!want.length) {
      $$('.card:not(.leaving)', deck).forEach(function (n) { if (n.parentNode) n.parentNode.removeChild(n); });
      emptySaid = false;
      var view = $('#view-study');
      var finished = !SG.isEmptyScope(S.today, S.round, queueLen());
      var animate = !!(flying && !REDUCE && finished);
      showEmpty({ enter: animate });
      syncStudySurface();
      if (animate && view) {
        view.classList.add('phase-empty-out');
        if (emptyLeavingTimer) clearTimeout(emptyLeavingTimer);
        emptyLeavingTimer = setTimeout(function () {
          view.classList.remove('phase-empty-out');
          emptyLeavingTimer = 0;
        }, FLY_MS + 40);
      }
      updateProgress();
      return;
    }
    $('#emptyState').hidden = true;

    var pool = {};
    $$('.card:not(.leaving)', deck).forEach(function (n) { pool[n.getAttribute('data-id')] = n; });
    var fresh = [];
    var nodes = want.map(function (id) {
      if (pool[id]) { var n = pool[id]; delete pool[id]; return n; }
      var el = buildCard(cardOf(id), 2);
      el.classList.add('enter');
      deck.appendChild(el);
      fresh.push(el);
      return el;
    });
    Object.keys(pool).forEach(function (id) {
      var n = pool[id]; if (n.parentNode) n.parentNode.removeChild(n);
    });
    nodes.forEach(function (n, i) {
      n.setAttribute('data-pos', String(i));
      n.style.pointerEvents = i === 0 ? '' : 'none';
      syncRetryTag(n);
      if (i === 0) bindDragOnce(n);
    });
    if (flying) deck.appendChild(flying);
    if (fresh.length) {
      requestAnimationFrame(function () {
        requestAnimationFrame(function () {
          fresh.forEach(function (n) { n.classList.remove('enter'); });
        });
      });
    }
    syncStudySurface();
  }
  function updateProgress() {
    var goal = S.goal || 30;
    var today = allTodayState().studied;
    var pct = Math.min(100, Math.round(today / goal * 100));
    $('#goalNow').textContent = today;
    $('#goalAll').textContent = goal;
    $('#progFill').style.width = pct + '%';
    var bar = $('.goalbar');
    if (bar) bar.classList.toggle('done', today >= goal);
    $('#goalSub').textContent = today >= goal ? '今日目标已完成' : '还差 ' + (goal - today) + ' 张';
    var ub = $('#undoBtn');
    if (ub) ub.disabled = !sessionUndo;
    updateTip();
    syncDueEntry();
  }
  var MODE_SHORT = { star: '★重点', core: '核心', wrong: '忘记过' };
  function scopeLabel() {
    var ch = S.filter.ch, base;
    if (ch === 'all') base = '全部模块';
    else if (ch.indexOf('mod:') === 0) base = MBY[ch.slice(4)] ? MBY[ch.slice(4)].name : '全部模块';
    else base = CHBY[ch] ? CHBY[ch].label : '全部模块';
    var extra = S.filter.mode === 'all' ? '' : ' · ' + MODE_SHORT[S.filter.mode];
    return base + extra;
  }
  function renderFilters() {
    $('#scopeLabel').textContent = scopeLabel();
    $('#scopeBtn').classList.toggle('on', S.filter.ch !== 'all' || S.filter.mode !== 'all');
    syncDeckChrome();
  }
  function renderAll() {
    renderFilters(); renderDeck();
    if ($('#view-book').classList.contains('active')) { renderLibrary(); renderGuide(); }
    if ($('#view-me').classList.contains('active')) renderStats();
  }

  /* ---------------- 题库（按模块 → 讲次两级分组） ---------------- */
  function libItem(c, sub) {
    var p = getP(c.id);
    var cls = isMastered(p) ? 'known' : (p.f > 0 ? 'weak' : (p.s > 0 ? 'seen' : ''));
    var dueHint = '';
    var kind = Sch.classify(p, Date.now());
    if (kind === 'new') dueHint = '未学';
    else if (kind === 'due') dueHint = '已到期';
    else dueHint = Sch.formatNextReview(p.d, Date.now());
    var meta = (c.s ? c.s + ' · ' : '') + '记住 ' + p.k + ' / 忘记 ' + p.f + ' · ' + dueHint;
    var plain = c.q.replace(/\$[^$]*\$/g, '公式').replace(/\*\*/g, '');
    return '<button class="lib-item' + (sub ? ' sub' : '') + '" type="button" data-jump="' + c.id + '">' +
      '<i class="dot ' + cls + '"></i>' +
      '<span class="txt">' + esc(plain.slice(0, 60)) + '<small>' + esc(meta) + '</small></span>' +
      '<span class="chev">›</span></button>';
  }
  function renderLibrary() {
    var q = ($('#searchInput').value || '').trim().toLowerCase();
    var mode = S.ui.lib, list = CARDS.filter(function (c) {
      if (q && (c.q + c.a).toLowerCase().indexOf(q) < 0) return false;
      var p = getP(c.id);
      if (mode === 'star' && !c.star) return false;
      if (mode === 'core' && !(c.core || c.star)) return false;
      if (mode === 'wrong' && !(p.f > 0)) return false;
      return true;
    });
    var total = list.filter(function (c) { return !c.grp; }).length;
    $('#libCount').textContent = '共 ' + total + ' 张卡片' + (q ? '（搜索「' + q + '」）' : '');
    var buckets = {};
    list.forEach(function (c) {
      if (!buckets[c.m]) buckets[c.m] = {};
      if (!buckets[c.m][c.c]) buckets[c.m][c.c] = [];
      buckets[c.m][c.c].push(c);
    });
    var html = '';
    MODULES.forEach(function (m) {
      var bs = buckets[m.id];
      if (!bs) return;
      var n = 0;
      Object.keys(bs).forEach(function (k) { n += bs[k].length; });
      html += '<div class="lib-module"><div class="lib-module-head"><span>' + esc(m.name) +
        '</span><em>' + n + ' 张</em></div>';
      CHAPTERS.forEach(function (ch) {
        if (ch.m !== m.id || !bs[ch.id]) return;
        html += '<div class="lib-sub">' + esc(ch.label + ' · ' + ch.short) + '</div>';
        var kids = bs[ch.id].filter(function (c) { return !!c.g; });
        bs[ch.id].forEach(function (c) {
          if (c.grp) {
            var n2 = kids.filter(function (x) { return x.g === c.id; }).length;
            html += '<div class="lib-parent"><span>' + esc(c.q.replace(/[？?]\s*$/, '')) +
              '</span><em>' + (n2 ? '二级 · ' + n2 + ' 张' : '分组') + '</em></div>';
          } else {
            html += libItem(c, !!c.g);
          }
        });
      });
      html += '</div>';
    });
    $('#libList').innerHTML = html || '<div class="lib-empty">没有匹配的卡片，换个关键词或筛选试试。</div>';
  }

  /* ---------------- 速查 / 导学（阅读页，不进卡池） ---------------- */
  function renderGuide() {
    if (!isBuiltin()) {
      if ($('#guidePriority')) $('#guidePriority').innerHTML = '';
      if ($('#guideQuick')) $('#guideQuick').innerHTML = '';
      return;
    }
    var ph = '', qh = '', idx = 0, lvl = 0;
    GUIDES.forEach(function (g) {
      var body = '<div class="guide-body">' + renderRich(g.body, false) + '</div>';
      if (g.kind === 'priority') {
        lvl++;
        ph += '<div class="guide-card lv' + lvl + '"><div class="guide-head"><b>' + esc(g.title) +
          '</b><span class="guide-step">第 ' + lvl + ' 批</span></div>' + body + '</div>';
      } else {
        idx++;
        var refs = (g.refs || []).map(function (cid) {
          var ch = CHBY[cid];
          if (!ch) return '';
          return '<button class="guide-ref" type="button" data-ch="' + cid + '">' +
            esc(ch.no ? (ch.label + ' ' + ch.short) : '附录') + ' ›</button>';
        }).join('');
        qh += '<div class="guide-card quick"><div class="guide-quick-line"><span class="guide-num">' +
          idx + '</span>' + body + '</div>' +
          (refs ? '<div class="guide-refs"><span>去背：</span>' + refs + '</div>' : '') + '</div>';
      }
    });
    $('#guidePriority').innerHTML = ph;
    $('#guideQuick').innerHTML = qh;
    if (window.Glossary) {
      Glossary.linkify($('#guidePriority'));
      Glossary.linkify($('#guideQuick'));
    }
  }

  /* ---------------- 统计 ---------------- */
  function renderCheckWeek() {
    var root = $('#checkWeek');
    if (!root) return;
    var k = dayKey();
    var cells = CI.weekCells(S.checkins, k);
    var html = '';
    cells.forEach(function (c) {
      var lab = c.isToday ? ('今天，' + (c.checked ? '已打卡' : '尚未打卡')) : ('周' + c.label + (c.checked ? '已打卡' : '未打卡'));
      html += '<div class="check-day' + (c.checked ? ' is-on' : '') + (c.isToday ? ' is-today' : '') + '">' +
        '<small>' + c.label + '</small><i aria-label="' + lab + '"></i></div>';
    });
    html += '<div class="check-streak">连续 <b>' + (S.streak || 0) + '</b> 日</div>';
    root.innerHTML = html;
  }
  var vizSel = { forget: null, forgetN: 1, forgetK: null, stage: null, week: null };
  var calCursor = null, calSel = null, memoryChart = 'forget';
  /* 大图态详细图的点选读数：只存在内存里，不写进度 */
  var sdSel = null;
  function memoryViewOpen() {
    var el = $('#view-memory');
    return !!(el && el.classList.contains('active'));
  }
  function memoryPageOpen() { return memoryViewOpen(); }
  function memoryStatsOpen() {
    var page = $('#view-memory');
    return !!(page && page.classList.contains('is-stats') && memoryViewOpen());
  }
  function openMemoryStats() {
    var page = $('#view-memory');
    var panel = $('#memoryStats');
    if (!page || !panel) return;
    var head = page.querySelector('.mem-head');
    if (head) page.style.setProperty('--mem-head-h', head.offsetHeight + 'px');
    page.classList.add('is-stats');
    panel.hidden = false;
    panel.setAttribute('aria-hidden', 'false');
    var title = $('#memoryTitle');
    if (title) title.textContent = '学习统计';
    var back = $('#memStatsBack');
    var open = $('#memStatsOpen');
    if (back) back.hidden = false;
    if (open) open.hidden = true;
    closeMemChartView({ immediate: true });
    stopMemSway(true);
    renderStats();
  }
  function closeMemoryStats() {
    var page = $('#view-memory');
    var panel = $('#memoryStats');
    if (!page || !panel) return false;
    if (!page.classList.contains('is-stats')) return false;
    page.classList.remove('is-stats');
    panel.hidden = true;
    panel.setAttribute('aria-hidden', 'true');
    var title = $('#memoryTitle');
    if (title) title.textContent = '记忆';
    var back = $('#memStatsBack');
    var open = $('#memStatsOpen');
    if (back) back.hidden = true;
    if (open) open.hidden = false;
    if (memoryViewOpen() && !memChartViewOpen()) startMemSway();
    return true;
  }
  function memClamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  /* Memory-page source canvas is the original sit-step display: 683x1024.
     The chart rectangle is mapped onto this exact quad (display pixels), then
     the whole character+quad group is uniformly fit into the scene. */
  var MEM_SRC_W = 683, MEM_SRC_H = 1024;
  var MEM_QUAD = [[90, 300], [500, 445], [438, 890], [85, 710]]; /* TL TR BR BL */
  var MEM_CHART_W = 400, MEM_CHART_H = 420;

  function memSolveLinear(A, b) {
    var n = b.length, i, j, k, p, m, t, x = new Array(n);
    var M = [];
    for (i = 0; i < n; i++) M[i] = A[i].slice().concat([b[i]]);
    for (i = 0; i < n; i++) {
      p = i;
      for (k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k;
      t = M[i]; M[i] = M[p]; M[p] = t;
      if (Math.abs(M[i][i]) < 1e-12) return null;
      var piv = M[i][i];
      for (j = i; j <= n; j++) M[i][j] /= piv;
      for (k = 0; k < n; k++) if (k !== i) {
        m = M[k][i];
        for (j = i; j <= n; j++) M[k][j] -= m * M[i][j];
      }
    }
    for (i = 0; i < n; i++) x[i] = M[i][n];
    return x;
  }
  function memHomography(src, dst) {
    var A = [], b = [], i;
    for (i = 0; i < 4; i++) {
      var x = src[i][0], y = src[i][1], u = dst[i][0], v = dst[i][1];
      A.push([x, y, 1, 0, 0, 0, -x * u, -y * u]);
      b.push(u);
      A.push([0, 0, 0, x, y, 1, -x * v, -y * v]);
      b.push(v);
    }
    var h = memSolveLinear(A, b);
    if (!h) return null;
    h.push(1);
    return h;
  }
  function memApplyH(h, x, y) {
    var w = h[6] * x + h[7] * y + h[8];
    return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
  }
  function memMatrix3d(h) {
    return 'matrix3d(' +
      h[0] + ',' + h[3] + ',0,' + h[6] + ',' +
      h[1] + ',' + h[4] + ',0,' + h[7] + ',' +
      '0,0,1,0,' +
      h[2] + ',' + h[5] + ',0,' + h[8] + ')';
  }
  function layoutMemorySpace() {
    var page = $('#view-memory');
    var scene = $('#memoryScene');
    var group = $('#memoryGroup');
    var bud = $('#memoryBuddy');
    var holo = $('#memoryHolo');
    if (!page || !memoryViewOpen() || !scene || !group || !bud || !holo) return;
    var w = scene.clientWidth || 0, h = scene.clientHeight || 0;
    if (w < 80 || h < 80) return;

    var scale = Math.min(w / MEM_SRC_W, h / MEM_SRC_H);
    var gw = MEM_SRC_W * scale, gh = MEM_SRC_H * scale;
    var gx = (w - gw) / 2, gy = (h - gh) / 2;
    page.style.setProperty('--mem-g-x', gx + 'px');
    page.style.setProperty('--mem-g-y', gy + 'px');
    page.style.setProperty('--mem-g-w', gw + 'px');
    page.style.setProperty('--mem-g-h', gh + 'px');

    var src = [[0, 0], [MEM_CHART_W, 0], [MEM_CHART_W, MEM_CHART_H], [0, MEM_CHART_H]];
    var dst = MEM_QUAD.map(function (p) { return [p[0] * scale, p[1] * scale]; });
    var Hm = memHomography(src, dst);
    if (!Hm) return;
    /* Approved quad size/angle stay in Hm. Only an outer translate separates chart and character. */
    var refScale = 390 / MEM_SRC_W;
    var k = scale / refScale;
    var chartTx = -16 * k;
    var chartTy = 0;
    var buddyTx = 16 * k;
    var buddyTy = 0;
    /* Stay inside the scene: keep ~12px from the left, character ink ~10px from the right. */
    var minChartX = gx + MEM_QUAD[0][0] * scale + chartTx;
    if (MEM_QUAD[3][0] * scale + gx + chartTx < minChartX) minChartX = gx + MEM_QUAD[3][0] * scale + chartTx;
    if (minChartX < 12) chartTx += 12 - minChartX;
    var inkRight = 750 * (MEM_SRC_W / 832) * scale;
    if (gx + inkRight + buddyTx > w - 10) {
      buddyTx -= (gx + inkRight + buddyTx) - (w - 10);
      if (buddyTx < 0) buddyTx = 0;
    }
    page.style.setProperty('--mem-holo-w', MEM_CHART_W + 'px');
    page.style.setProperty('--mem-holo-h', MEM_CHART_H + 'px');
    page.style.setProperty('--mem-chart-tx', chartTx.toFixed(2) + 'px');
    page.style.setProperty('--mem-buddy-tx', buddyTx.toFixed(2) + 'px');
    if (memTurnActive()) return;
    holo.style.left = '0px';
    holo.style.top = '0px';
    holo.style.transformOrigin = '0 0';
    holo.style.transform = 'translate(' + chartTx + 'px,' + chartTy + 'px) ' + memMatrix3d(Hm);
    var stack = $('#memoryBuddyStack');
    var buddyTf = 'translate(' + buddyTx + 'px,' + buddyTy + 'px)';
    if (stack) stack.style.transform = buddyTf;
    else bud.style.transform = buddyTf;
  }
  function layoutMemoryBuddy() { layoutMemorySpace(); }
  function scheduleMemoryBuddy() {
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () {
        layoutMemorySpace();
        requestAnimationFrame(layoutMemorySpace);
      });
    } else layoutMemorySpace();
  }
  var MEM_SWAY_MAX_DEG = 2.5;
  var MEM_SWAY_MAX_PX = 6;
  var MEM_SWAY_SMOOTH = 0.18;
  var memSwayState = { beta0: null, gamma0: null, x: 0, y: 0, rx: 0, ry: 0, tx: 0, ty: 0, trx: 0, try: 0 };
  var memSwayRaf = 0;
  var memSwayListening = false;
  var memSwayOnOrient = null;
  var memChartViewPrevFocus = null;
  var memChartViewScroll = 0;
  function memSwayResetState() {
    memSwayState.beta0 = null;
    memSwayState.gamma0 = null;
    memSwayState.x = memSwayState.y = memSwayState.rx = memSwayState.ry = 0;
    memSwayState.tx = memSwayState.ty = memSwayState.trx = memSwayState.try = 0;
  }
  function memSwayCalibrate(state, beta, gamma) {
    state.beta0 = beta;
    state.gamma0 = gamma;
    return state;
  }
  function memSwayTarget(state, beta, gamma, maxDeg, maxPx) {
    maxDeg = maxDeg == null ? MEM_SWAY_MAX_DEG : maxDeg;
    maxPx = maxPx == null ? MEM_SWAY_MAX_PX : maxPx;
    var db = memClamp(beta - state.beta0, -maxDeg, maxDeg);
    var dg = memClamp(gamma - state.gamma0, -maxDeg, maxDeg);
    return {
      x: memClamp(dg / maxDeg * maxPx, -maxPx, maxPx),
      y: memClamp(db / maxDeg * maxPx, -maxPx, maxPx),
      rx: db * -0.8,
      ry: dg * 0.8
    };
  }
  function memSwayStep(cur, target, a) {
    a = a == null ? MEM_SWAY_SMOOTH : a;
    return {
      x: cur.x + (target.x - cur.x) * a,
      y: cur.y + (target.y - cur.y) * a,
      rx: cur.rx + (target.rx - cur.rx) * a,
      ry: cur.ry + (target.ry - cur.ry) * a
    };
  }
  function memSwayNear(a, b, eps) {
    eps = eps == null ? 0.04 : eps;
    return Math.abs(a.x - b.x) < eps && Math.abs(a.y - b.y) < eps &&
      Math.abs(a.rx - b.rx) < eps && Math.abs(a.ry - b.ry) < eps;
  }
  function memSwayAtRest(cur) {
    return memSwayNear(cur, { x: 0, y: 0, rx: 0, ry: 0 }, 0.05);
  }
  function memSwayCss(cur) {
    if (memSwayAtRest(cur)) return '';
    return 'translate(' + cur.x.toFixed(2) + 'px,' + cur.y.toFixed(2) + 'px) rotateX(' +
      cur.rx.toFixed(2) + 'deg) rotateY(' + cur.ry.toFixed(2) + 'deg)';
  }
  function applyMemSwayTransform(css) {
    var el = $('#memoryHoloSway');
    if (!el) return;
    if (!css) el.style.transform = '';
    else el.style.transform = css;
  }
  function memSwayAllowed() {
    if (REDUCE) return false;
    if (typeof document !== 'undefined' && document.hidden) return false;
    if (!memoryViewOpen() || memoryStatsOpen() || memChartViewOpen()) return false;
    if (memoryChart === 'cal') return false;
    return true;
  }
  function stopMemSwayRaf() {
    if (memSwayRaf) {
      cancelAnimationFrame(memSwayRaf);
      memSwayRaf = 0;
    }
  }
  function tickMemSway() {
    memSwayRaf = 0;
    if (!memSwayAllowed()) {
      memSwayResetState();
      applyMemSwayTransform('');
      return;
    }
    var cur = { x: memSwayState.x, y: memSwayState.y, rx: memSwayState.rx, ry: memSwayState.ry };
    var target = { x: memSwayState.tx, y: memSwayState.ty, rx: memSwayState.trx, ry: memSwayState.try };
    var next = memSwayStep(cur, target, MEM_SWAY_SMOOTH);
    memSwayState.x = next.x;
    memSwayState.y = next.y;
    memSwayState.rx = next.rx;
    memSwayState.ry = next.ry;
    applyMemSwayTransform(memSwayCss(next));
    if (!memSwayNear(next, target)) {
      memSwayRaf = requestAnimationFrame(tickMemSway);
    }
  }
  function onMemOrientation(e) {
    if (!memSwayAllowed() || !e) return;
    var beta = e.beta, gamma = e.gamma;
    if (beta == null || gamma == null || isNaN(beta) || isNaN(gamma)) return;
    if (memSwayState.beta0 == null || memSwayState.gamma0 == null) {
      memSwayCalibrate(memSwayState, beta, gamma);
      return;
    }
    var t = memSwayTarget(memSwayState, beta, gamma, MEM_SWAY_MAX_DEG, MEM_SWAY_MAX_PX);
    memSwayState.tx = t.x;
    memSwayState.ty = t.y;
    memSwayState.trx = t.rx;
    memSwayState.try = t.ry;
    if (!memSwayRaf) memSwayRaf = requestAnimationFrame(tickMemSway);
  }
  function stopMemSway(reset) {
    if (memSwayListening && memSwayOnOrient) {
      window.removeEventListener('deviceorientation', memSwayOnOrient, false);
      memSwayListening = false;
    }
    stopMemSwayRaf();
    if (reset !== false) {
      memSwayResetState();
      applyMemSwayTransform('');
    }
  }
  function startMemSway() {
    if (!memSwayAllowed()) {
      stopMemSway(true);
      return;
    }
    if (memSwayListening) return;
    memSwayOnOrient = onMemOrientation;
    function attach() {
      if (!memSwayAllowed() || memSwayListening) return;
      memSwayResetState();
      applyMemSwayTransform('');
      window.addEventListener('deviceorientation', memSwayOnOrient, false);
      memSwayListening = true;
    }
    var req = window.DeviceOrientationEvent && DeviceOrientationEvent.requestPermission;
    if (typeof req === 'function') {
      try {
        req.call(DeviceOrientationEvent).then(function () { attach(); }).catch(function () { attach(); });
      } catch (err) { attach(); }
    } else attach();
  }
  function syncMemHoloOpenState() {
    var holo = $('#memoryHolo');
    if (!holo) return;
    var openable = memoryChart !== 'cal' && !memoryStatsOpen();
    var labels = { forget: '查看遗忘曲线大图', stage: '查看记忆持久度大图', week: '查看学习情况大图' };
    if (openable) {
      holo.setAttribute('role', 'button');
      holo.setAttribute('tabindex', '0');
      holo.setAttribute('aria-label', labels[memoryChart] || '查看图表大图');
      holo.removeAttribute('aria-hidden');
    } else {
      holo.removeAttribute('role');
      holo.setAttribute('tabindex', '-1');
      holo.setAttribute('aria-hidden', 'true');
    }
    if (memoryChart === 'cal' || memoryStatsOpen() || memChartViewOpen()) stopMemSway(true);
    else if (memoryViewOpen()) startMemSway();
  }
  /* ---- 记忆图表转向展开（同图连续转向靠近，图表停稳后再瞟眼） ---- */
  var MEM_TURN_MS = 720;
  var MEM_TURN_REDUCE_MS = 200;
  var MEM_EYE_DELAY_MS = 100;
  var MEM_EYE_MS = 200;
  var memTurn = {
    p: 0,
    dir: 0,
    raf: 0,
    t0: 0,
    p0: 0,
    target: 0,
    ms: MEM_TURN_MS,
    reduceFade: false,
    prepared: false,
    startQ: null,
    endQ: null,
    startPose: null,
    endPose: null,
    cam: null,
    homeParent: null,
    homeNext: null,
    prevFocus: null,
    scroll: 0,
    buddyBase: '',
    reduce: false,
    endTransform: ''
  };

  function memTurnActive() {
    return !!(memTurn.prepared || memTurn.dir !== 0 || memTurn.p > 0.001);
  }
  function memEaseInOut(t) {
    t = memClamp(t, 0, 1);
    /* 正弦缓动：全程可看到中间态，避免立方缓动把转向挤在中段造成 1fps 像硬切。 */
    return 0.5 - 0.5 * Math.cos(Math.PI * t);
  }
  function memEaseOutCubic(t) {
    t = memClamp(t, 0, 1);
    return 1 - Math.pow(1 - t, 3);
  }
  function memSmoothstep(t) {
    t = memClamp(t, 0, 1);
    return t * t * (3 - 2 * t);
  }
  /* 转向/靠近/展开共用同一参数 u，不再把旋转和拉开放在不同时间表上。 */

  function memVDot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
  function memVLen(a) { return Math.sqrt(memVDot(a, a)); }
  function memVNorm(a) {
    var l = memVLen(a);
    if (l < 1e-12) return [0, 0, 0];
    return [a[0] / l, a[1] / l, a[2] / l];
  }
  function memVScale(a, s) { return [a[0] * s, a[1] * s, a[2] * s]; }
  function memVAdd(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
  function memVSub(a, b) { return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
  function memVCross(a, b) {
    return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  }

  function memQuatNorm(q) {
    var l = Math.sqrt(q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]);
    if (l < 1e-12) return [0, 0, 0, 1];
    return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  }
  function memMatToQuat(r1, r2, r3) {
    var m00 = r1[0], m01 = r2[0], m02 = r3[0];
    var m10 = r1[1], m11 = r2[1], m12 = r3[1];
    var m20 = r1[2], m21 = r2[2], m22 = r3[2];
    var tr = m00 + m11 + m22, q, s;
    if (tr > 0) {
      s = Math.sqrt(tr + 1) * 2;
      q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s];
    } else if (m00 > m11 && m00 > m22) {
      s = Math.sqrt(1 + m00 - m11 - m22) * 2;
      q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
    } else if (m11 > m22) {
      s = Math.sqrt(1 + m11 - m00 - m22) * 2;
      q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
    } else {
      s = Math.sqrt(1 + m22 - m00 - m11) * 2;
      q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
    }
    return memQuatNorm(q);
  }
  function memQuatToMat(q) {
    q = memQuatNorm(q);
    var x = q[0], y = q[1], z = q[2], w = q[3];
    var r1 = [1 - 2 * y * y - 2 * z * z, 2 * x * y + 2 * z * w, 2 * x * z - 2 * y * w];
    var r2 = [2 * x * y - 2 * z * w, 1 - 2 * x * x - 2 * z * z, 2 * y * z + 2 * x * w];
    var r3 = [2 * x * z + 2 * y * w, 2 * y * z - 2 * x * w, 1 - 2 * x * x - 2 * y * y];
    return [r1, r2, r3];
  }
  function memQuatSlerp(a, b, t) {
    a = memQuatNorm(a); b = memQuatNorm(b);
    var dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    var bx = b[0], by = b[1], bz = b[2], bw = b[3];
    if (dot < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; dot = -dot; }
    if (dot > 0.9995) {
      return memQuatNorm([
        a[0] + t * (bx - a[0]),
        a[1] + t * (by - a[1]),
        a[2] + t * (bz - a[2]),
        a[3] + t * (bw - a[3])
      ]);
    }
    var th = Math.acos(memClamp(dot, -1, 1));
    var s = Math.sin(th);
    var w1 = Math.sin((1 - t) * th) / s;
    var w2 = Math.sin(t * th) / s;
    return [a[0] * w1 + bx * w2, a[1] * w1 + by * w2, a[2] * w1 + bz * w2, a[3] * w1 + bw * w2];
  }
  function memOrthoBasis(r1, r2) {
    r1 = memVNorm(r1);
    r2 = memVSub(r2, memVScale(r1, memVDot(r1, r2)));
    r2 = memVNorm(r2);
    var r3 = memVNorm(memVCross(r1, r2));
    r2 = memVNorm(memVCross(r3, r1));
    if (memVDot(memVCross(r1, r2), r3) < 0) r3 = memVScale(r3, -1);
    return [r1, r2, r3];
  }

  /* H maps [u,v,1] → λ[x,y,1]. Recover R,t for a pinhole looking at +Z. */
  function memDecomposePose(H, f, cx, cy) {
    if (!H || !isFinite(f) || f < 1) return null;
    var col0 = [(H[0] - cx * H[6]) / f, (H[3] - cy * H[6]) / f, H[6]];
    var col1 = [(H[1] - cx * H[7]) / f, (H[4] - cy * H[7]) / f, H[7]];
    var col2 = [(H[2] - cx * H[8]) / f, (H[5] - cy * H[8]) / f, H[8]];
    var n0 = memVLen(col0), n1 = memVLen(col1);
    if (n0 < 1e-9 || n1 < 1e-9) return null;
    var lam = 2 / (n0 + n1);
    var t = memVScale(col2, lam);
    if (t[2] < 0) lam = -lam;
    t = memVScale(col2, lam);
    if (t[2] < 8) return null;
    var basis = memOrthoBasis(memVScale(col0, lam), memVScale(col1, lam));
    if (!basis || memVLen(basis[0]) < 0.5) return null;
    if (t[2] < 0) t = memVScale(t, -1);
    return { r1: basis[0], r2: basis[1], r3: basis[2], t: t, q: memMatToQuat(basis[0], basis[1], basis[2]) };
  }

  function memFrontPose(endQ, W, H, f, cx, cy) {
    var left = endQ[0][0], top = endQ[0][1];
    var wE = endQ[1][0] - endQ[0][0];
    var hE = endQ[3][1] - endQ[0][1];
    if (wE < 8 || hE < 8) return null;
    var z = f * W / wE;
    var tx = (left - cx) * z / f;
    var ty = (top - cy) * z / f;
    var r1 = [1, 0, 0], r2 = [0, 1, 0], r3 = [0, 0, 1];
    return { r1: r1, r2: r2, r3: r3, t: [tx, ty, z], q: [0, 0, 0, 1] };
  }

  function memProjectCorners(pose, W, H, f, cx, cy) {
    var src = [[0, 0], [W, 0], [W, H], [0, H]];
    return src.map(function (p) {
      var P = memVAdd(memVAdd(memVScale(pose.r1, p[0]), memVScale(pose.r2, p[1])), pose.t);
      var z = P[2] < 1e-4 ? 1e-4 : P[2];
      return [f * P[0] / z + cx, f * P[1] / z + cy];
    });
  }

  function memLerpPose(a, b, uR, uT) {
    var q = memQuatSlerp(a.q, b.q, uR);
    var cols = memQuatToMat(q);
    var t = [
      a.t[0] + (b.t[0] - a.t[0]) * uT,
      a.t[1] + (b.t[1] - a.t[1]) * uT,
      a.t[2] + (b.t[2] - a.t[2]) * uT
    ];
    return { r1: cols[0], r2: cols[1], r3: cols[2], t: t, q: q };
  }

  /* 只补端点残差，不覆盖三维投影。旧写法代数上等于 lerp(startQ,endQ,p)，会丢掉姿态插值。 */
  function memCorrectCorners(proj, startQ, endQ, p, proj0, proj1) {
    var i, out = [];
    var a = 1 - p, b = p;
    var e0 = proj0 || startQ, e1 = proj1 || endQ;
    for (i = 0; i < 4; i++) {
      out[i] = [
        proj[i][0] + a * (startQ[i][0] - e0[i][0]) + b * (endQ[i][0] - e1[i][0]),
        proj[i][1] + a * (startQ[i][1] - e0[i][1]) + b * (endQ[i][1] - e1[i][1])
      ];
    }
    return out;
  }

  /* 若分解失败，用较温和的 yaw/pitch 构造一条仍端点精确的 3D 路径。 */
  function memFallbackStartPose(startQ, W, H, f, cx, cy) {
    var mid = [
      (startQ[0][0] + startQ[1][0] + startQ[2][0] + startQ[3][0]) / 4,
      (startQ[0][1] + startQ[1][1] + startQ[2][1] + startQ[3][1]) / 4
    ];
    var topL = Math.hypot(startQ[1][0] - startQ[0][0], startQ[1][1] - startQ[0][1]);
    var botL = Math.hypot(startQ[2][0] - startQ[3][0], startQ[2][1] - startQ[3][1]);
    var leftL = Math.hypot(startQ[3][0] - startQ[0][0], startQ[3][1] - startQ[0][1]);
    var rightL = Math.hypot(startQ[2][0] - startQ[1][0], startQ[2][1] - startQ[1][1]);
    /* 边长差只用来估一个温和角度，限幅避免夸张翻转。 */
    var yaw = memClamp((rightL - leftL) / Math.max(40, (rightL + leftL) / 2) * 0.7, -0.7, 0.7);
    var pitch = memClamp((botL - topL) / Math.max(40, (topL + botL) / 2) * 0.6, -0.55, 0.55);
    var cyw = Math.cos(yaw), syw = Math.sin(yaw);
    var cpi = Math.cos(pitch), spi = Math.sin(pitch);
    /* Ry(yaw) * Rx(pitch) columns */
    var r1 = [cyw, 0, -syw];
    var r2 = [syw * spi, cpi, cyw * spi];
    var r3 = [syw * cpi, -spi, cyw * cpi];
    var z = f * 1.15;
    var t = [(mid[0] - cx) * z / f, (mid[1] - cy) * z / f, z];
    /* shift so the object center roughly projects to mid; object center is (W/2, H/2, 0) */
    var C = memVAdd(memVAdd(memVScale(r1, W / 2), memVScale(r2, H / 2)), t);
    t = memVAdd(t, [(mid[0] - (f * C[0] / C[2] + cx)) * C[2] / f, (mid[1] - (f * C[1] / C[2] + cy)) * C[2] / f, 0]);
    return { r1: r1, r2: r2, r3: r3, t: t, q: memMatToQuat(r1, r2, r3) };
  }

  function memTurnCornersAt(p, startQ, endQ, startPose, endPose, cam, W, H) {
    var u = memClamp(p, 0, 1);
    var pose = memLerpPose(startPose, endPose, u, u);
    var proj = memProjectCorners(pose, W, H, cam.f, cam.cx, cam.cy);
    return memCorrectCorners(proj, startQ, endQ, u, memTurn.proj0, memTurn.proj1);
  }

  function memTurnSrcPts() {
    return [[0, 0], [MEM_CHART_W, 0], [MEM_CHART_W, MEM_CHART_H], [0, MEM_CHART_H]];
  }

  function memTurnShellBox() {
    var shell = document.querySelector('.app-shell');
    if (!shell) return { left: 0, top: 0, w: 390, h: 844 };
    var r = shell.getBoundingClientRect();
    return { left: r.left, top: r.top, w: r.width, h: r.height };
  }

  function memTurnMapToShell(holo, pts) {
    var shell = document.querySelector('.app-shell');
    var sr = shell.getBoundingClientRect();
    var parent = holo.offsetParent || holo.parentNode;
    var pr = parent.getBoundingClientRect();
    var tr = getComputedStyle(holo).transform;
    var m = (tr && tr !== 'none' && typeof DOMMatrix === 'function') ? new DOMMatrix(tr) : new DOMMatrix();
    return pts.map(function (p) {
      var q = m.transformPoint(new DOMPoint(p[0], p[1]));
      return [pr.left - sr.left + q.x, pr.top - sr.top + q.y];
    });
  }

  function memTurnEndQuad(shell, startQ) {
    var tab = document.querySelector('.tabbar');
    var tabH = tab ? tab.offsetHeight : 56;
    var head = document.querySelector('#view-memory .mem-head');
    var seg = document.querySelector('#memorySeg');
    var headBottom = 52;
    if (head) {
      var sb = memTurnShellBox();
      var hr = head.getBoundingClientRect();
      headBottom = hr.bottom - sb.top;
    }
    if (seg) {
      var sb2 = memTurnShellBox();
      var sr = seg.getBoundingClientRect();
      headBottom = Math.max(headBottom, sr.bottom - sb2.top);
    }
    /* 落定后要比可见舞台更大，左右上下都能拖着看。不改转向时长，只把终点画幅放大到超出视口。 */
    var scene = $('#memoryScene');
    var viewW = shell.w, viewH, viewTop;
    if (scene) {
      var scr = scene.getBoundingClientRect();
      var sbv = memTurnShellBox();
      viewW = scr.width || shell.w;
      viewH = scr.height || Math.max(200, shell.h - tabH - headBottom);
      viewTop = scr.top - sbv.top;
    } else {
      viewH = Math.max(200, shell.h - tabH - headBottom);
      viewTop = headBottom;
    }
    var aspect = MEM_CHART_H / MEM_CHART_W;
    var w = Math.max(300, viewW * 1.65);
    var h = w * aspect;
    if (h < viewH * 1.28) {
      h = viewH * 1.28;
      w = h / aspect;
    }
    var left = Math.round((shell.w - w) / 2);
    var top = Math.round(viewTop + (viewH - h) / 2);
    return [[left, top], [left + w, top], [left + w, top + h], [left, top + h]];
  }

  function memInvertEaseInOut(p) {
    p = memClamp(p, 0, 1);
    return Math.acos(1 - 2 * p) / Math.PI;
  }

  function memTurnHudLayout(endQ, p) {
    var legend = $('#memTurnLegend');
    if (legend) {
      legend.style.left = Math.round(endQ[0][0]) + 'px';
      legend.style.top = Math.round(endQ[3][1] + 8) + 'px';
      legend.style.width = Math.round(endQ[1][0] - endQ[0][0]) + 'px';
      legend.style.opacity = String(memSmoothstep((p - 0.62) / 0.28));
    }
    var ro = $('#memTurnReadout');
    if (ro) {
      ro.style.left = Math.round(endQ[0][0]) + 'px';
      ro.style.top = Math.round(endQ[3][1] + 8 + memZoomLegendH + 6) + 'px';
      ro.style.width = Math.round(endQ[1][0] - endQ[0][0]) + 'px';
      ro.style.opacity = String(memSmoothstep((p - 0.68) / 0.26));
    }
  }

  function memTurnFillLegend() {
    var legend = $('#memTurnLegend');
    if (!legend) return;
    var name = memoryChart === 'cal' ? 'forget' : (memoryChart || 'forget');
    var line = '';
    if (name === 'forget') {
      line = '<strong>遗忘曲线</strong>理论参考 · 模型估计 · 实测拟合 · 本机自报';
    } else if (name === 'stage') {
      line = '<strong>记忆持久度</strong>8 个间隔档 · 张数 / 占已学 / 模型估计';
    } else {
      line = '<strong>学习情况</strong>已判定 / 未来到期 · 近 13 天 + 未来 7 天';
    }
    legend.innerHTML = line;
    var layerEl = $('#memTurnLayer');
    if (layerEl && !layerEl.hidden) memZoomLegendH = legend.offsetHeight;
    memZoomSyncReadout();
  }

  /* ---- 大图态全息手势：转向停稳后画面定住；单指拖看、双指捏合、双击再放大。
       只在转向终点的投影矩阵上叠加 translate·scale，不进入 720ms 转向路径。
       落定尺寸已超出视口，s=1 也可单指拖；松手停在原位，不弹回、不惯性。 ---- */
  var MEM_ZOOM_MAX = 3.2;
  var memZoomLegendH = 0;
  var memZoom = {
    s: 1, tx: 0, ty: 0,          /* 显示角点 = s*endQ + t（group 坐标） */
    applied: false,
    ptrs: {},                    /* pointerId -> {x,y}（group 坐标） */
    panFrom: null,
    pinchPrev: null,
    movedPx: 0,
    downT: 0,
    raf: 0,
    closeTimer: 0,
    suppressClick: false,
    lastTapT: 0, lastTapX: 0, lastTapY: 0
  };
  function memZoomSettled() {
    return memTurnActive() && memTurn.p >= 1 - 1e-3 && memTurn.dir === 0;
  }
  function memZoomIdle() {
    return memZoom.s === 1 && memZoom.tx === 0 && memZoom.ty === 0;
  }
  /* 放大看细节时，底部图例 / 详情 / 提示全部淡出，画面只留悬浮线条与背后景深。 */
  function memZoomHudFade() {
    var layer = $('#memTurnLayer');
    if (layer) layer.classList.toggle('is-zoomed', memZoom.s > 1.06);
  }
  function memZoomCancelClose() {
    if (memZoom.closeTimer) { clearTimeout(memZoom.closeTimer); memZoom.closeTimer = 0; }
  }
  /* 单击缩回与双击放大共用一个轻点入口：留出双击窗口，第二击到达就取消关闭。 */
  function memZoomScheduleClose() {
    memZoomCancelClose();
    memZoom.closeTimer = setTimeout(function () {
      memZoom.closeTimer = 0;
      if (memZoomSettled()) closeMemChartView();
    }, 340);
  }
  function memZoomLocalPt(e) {
    var g = $('#memoryGroup');
    var gr = g ? g.getBoundingClientRect() : { left: 0, top: 0 };
    /* .mem-group 无自身变换，client → group 只差一个平移。 */
    return { x: e.clientX - gr.left, y: e.clientY - gr.top };
  }
  function memZoomBaseRect() {
    var q = memTurn.endQ;
    if (!q) return null;
    return { L: Math.min(q[0][0], q[3][0]), T: Math.min(q[0][1], q[1][1]), w: q[1][0] - q[0][0], h: q[3][1] - q[0][1] };
  }
  /* 可见窗口用记忆舞台（顶栏/分段之下、底栏之上），与落定大图同一套 group 坐标。 */
  function memZoomViewRect() {
    var group = $('#memoryGroup');
    var scene = $('#memoryScene');
    if (!group) return { L: 0, T: 0, w: 390, h: 700 };
    var gr = group.getBoundingClientRect();
    var vr = scene ? scene.getBoundingClientRect() : gr;
    var w = vr.width, h = vr.height;
    if (!(w > 1)) w = 390;
    if (!(h > 1)) h = 700;
    return { L: vr.left - gr.left, T: vr.top - gr.top, w: w, h: h };
  }
  /* 按「图相对窗口」钳制：图比窗口大时，把各边都能拖进视野，并留出足够行程；不因 s=1 锁死在原点。 */
  function memZoomClampAxis(t, img0, imgSize, view0, viewSize, slack) {
    if (imgSize > viewSize) {
      var tMin = (view0 + viewSize) - imgSize - slack - img0;
      var tMax = view0 + slack - img0;
      return memClamp(t, Math.min(tMin, tMax), Math.max(tMin, tMax));
    }
    return view0 + (viewSize - imgSize) / 2 - img0;
  }
  function memZoomClampState(z) {
    var r = memZoomBaseRect();
    if (!r) return z;
    if (z.s < 1) z.s = 1;
    if (z.s > MEM_ZOOM_MAX) z.s = MEM_ZOOM_MAX;
    var view = memZoomViewRect();
    var slackX = Math.max(64, 0.22 * view.w);
    var slackY = Math.max(64, 0.22 * view.h);
    z.tx = memZoomClampAxis(z.tx, z.s * r.L, z.s * r.w, view.L, view.w, slackX);
    z.ty = memZoomClampAxis(z.ty, z.s * r.T, z.s * r.h, view.T, view.h, slackY);
    return z;
  }
  function memZoomApply() {
    var holo = $('#memoryHolo');
    if (!holo || !memTurn.endTransform) return;
    if (memZoomIdle()) {
      if (memZoom.applied) {
        holo.style.transform = memTurn.endTransform;
        memZoom.applied = false;
      }
      return;
    }
    memZoom.applied = true;
    holo.style.transform =
      'translate(' + memZoom.tx.toFixed(2) + 'px,' + memZoom.ty.toFixed(2) + 'px) ' +
      'scale(' + memZoom.s.toFixed(4) + ') ' + memTurn.endTransform;
    memZoomHudFade();
  }
  function memZoomStopAnim() {
    if (memZoom.raf) { cancelAnimationFrame(memZoom.raf); memZoom.raf = 0; }
  }
  function memZoomAnimateTo(target, ms, done) {
    memZoomStopAnim();
    memZoomClampState(target);
    var f = { s: memZoom.s, tx: memZoom.tx, ty: memZoom.ty };
    var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    ms = Math.max(0, Math.round(ms));
    if (!ms) {
      memZoom.s = target.s; memZoom.tx = target.tx; memZoom.ty = target.ty;
      memZoomApply();
      if (done) done();
      return;
    }
    var step = function (now) {
      memZoom.raf = 0;
      var u = memClamp((now - t0) / ms, 0, 1);
      var e = memEaseOutCubic(u);
      memZoom.s = f.s + (target.s - f.s) * e;
      memZoom.tx = f.tx + (target.tx - f.tx) * e;
      memZoom.ty = f.ty + (target.ty - f.ty) * e;
      memZoomClampState(memZoom);
      memZoomApply();
      if (u < 1) { memZoom.raf = requestAnimationFrame(step); return; }
      memZoom.s = target.s; memZoom.tx = target.tx; memZoom.ty = target.ty;
      memZoomClampState(memZoom);
      memZoomApply();
      if (done) done();
    };
    memZoom.raf = requestAnimationFrame(step);
  }
  function memZoomHardReset() {
    memZoomStopAnim();
    memZoomCancelClose();
    memZoom.s = 1; memZoom.tx = 0; memZoom.ty = 0;
    memZoom.applied = false;
    memZoom.ptrs = {}; memZoom.panFrom = null; memZoom.pinchPrev = null;
    memZoom.suppressClick = false;
    memZoom.lastTapT = 0;
    memZoomHudFade();
  }
  function memZoomReset(animated, done) {
    if (memZoomIdle() && !memZoom.applied) { if (done) done(); return; }
    var reduce = !!(typeof REDUCE !== 'undefined' && REDUCE);
    if (animated && !reduce) memZoomAnimateTo({ s: 1, tx: 0, ty: 0 }, 180, done);
    else {
      memZoom.s = 1; memZoom.tx = 0; memZoom.ty = 0;
      memZoomApply();
      if (done) done();
    }
  }
  function memZoomFactorAt(f, a) {
    if (!memZoomSettled()) return;
    var s2 = memClamp(memZoom.s * f, 1, MEM_ZOOM_MAX);
    var ratio = s2 / memZoom.s;
    if (Math.abs(ratio - 1) < 1e-9) return;
    /* 锚点 a 压着的内容保持不动：t' = a - (s'/s)·(a - t)。 */
    var z = { s: s2, tx: a.x - ratio * (a.x - memZoom.tx), ty: a.y - ratio * (a.y - memZoom.ty) };
    memZoomClampState(z);
    memZoom.s = z.s; memZoom.tx = z.tx; memZoom.ty = z.ty;
    memZoomApply();
  }
  function memZoomCenterPt() {
    var r = memZoomBaseRect();
    if (!r) return { x: 0, y: 0 };
    return { x: r.L + r.w / 2, y: r.T + r.h / 2 };
  }
  function memZoomKeyFactor(f) {
    memZoomCancelClose();
    memZoomFactorAt(f, memZoomCenterPt());
  }
  function memZoomPinchStep() {
    var ids = Object.keys(memZoom.ptrs);
    if (ids.length < 2) return;
    var p1 = memZoom.ptrs[ids[0]], p2 = memZoom.ptrs[ids[1]];
    var d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
    var mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    var prev = memZoom.pinchPrev;
    if (!prev || prev.dist < 1e-3) { memZoom.pinchPrev = { dist: d, mid: mid }; return; }
    if (d < 1e-3) return;
    var s2 = memClamp(memZoom.s * (d / prev.dist), 1, MEM_ZOOM_MAX);
    var ratio = s2 / memZoom.s;
    /* 捏合中点压着的内容跟随手指：prev.mid 的内容出现在 mid。 */
    var z = {
      s: s2,
      tx: mid.x - ratio * (prev.mid.x - memZoom.tx),
      ty: mid.y - ratio * (prev.mid.y - memZoom.ty)
    };
    memZoomClampState(z);
    memZoom.s = z.s; memZoom.tx = z.tx; memZoom.ty = z.ty;
    memZoom.pinchPrev = { dist: d, mid: mid };
    memZoomApply();
  }
  function memZoomOnDown(e) {
    if (!memZoomSettled()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    memZoomCancelClose();   /* 任何新手势（含双击第二击）都取消待执行的缩回 */
    var p = memZoomLocalPt(e);
    memZoom.ptrs[e.pointerId] = p;
    memZoomStopAnim();
    if (Object.keys(memZoom.ptrs).length === 1) {
      /* 新手势从干净标志开始：上一次双击/拖动残留的抑制必须清掉。 */
      memZoom.panFrom = p;
      memZoom.pinchPrev = null;
      memZoom.movedPx = 0;
      memZoom.downT = Date.now();
      memZoom.suppressClick = false;
    } else {
      /* 第二指落下即记录捏合基线，不等第一次 move，避免基线偏移。 */
      memZoom.panFrom = null;
      var ids = Object.keys(memZoom.ptrs);
      var a1 = memZoom.ptrs[ids[0]], a2 = memZoom.ptrs[ids[1]];
      memZoom.pinchPrev = {
        dist: Math.hypot(a2.x - a1.x, a2.y - a1.y),
        mid: { x: (a1.x + a2.x) / 2, y: (a1.y + a2.y) / 2 }
      };
      memZoom.movedPx = 10;
      memZoom.suppressClick = true;
    }
  }
  function memZoomOnMove(e) {
    if (!(e.pointerId in memZoom.ptrs)) return;
    if (!memZoomSettled()) { memZoomOnCancel(e); return; }
    memZoom.ptrs[e.pointerId] = memZoomLocalPt(e);
    if (Object.keys(memZoom.ptrs).length >= 2) {
      memZoomPinchStep();
      return;
    }
    /* 落定后单指即可拖看，不必先捏合。图跟手走，松手停在该处。 */
    if (memZoom.panFrom) {
      var p = memZoom.ptrs[e.pointerId];
      var dx = p.x - memZoom.panFrom.x, dy = p.y - memZoom.panFrom.y;
      memZoom.movedPx = Math.max(memZoom.movedPx, Math.hypot(dx, dy));
      if (memZoom.movedPx > 9) memZoom.suppressClick = true;
      var z = { s: memZoom.s, tx: memZoom.tx + dx, ty: memZoom.ty + dy };
      memZoomClampState(z);
      memZoom.tx = z.tx; memZoom.ty = z.ty;
      memZoom.panFrom = p;
      memZoomApply();
    }
  }
  function memZoomOnUp(e) {
    if (!(e.pointerId in memZoom.ptrs)) return;
    var had = Object.keys(memZoom.ptrs).length;
    delete memZoom.ptrs[e.pointerId];
    var left = Object.keys(memZoom.ptrs).length;
    if (left === 1) {
      /* 从捏合回落到单指：以剩余手指为新的平移基准。 */
      var ids = Object.keys(memZoom.ptrs);
      memZoom.panFrom = memZoom.ptrs[ids[0]];
      memZoom.pinchPrev = null;
      return;
    }
    if (left === 0 && had === 1) {
      var dur = Date.now() - memZoom.downT;
      if (memZoom.movedPx < 9 && dur < 600) memZoomTap(e);
    }
  }
  function memZoomOnCancel(e) {
    if (e.pointerId in memZoom.ptrs) delete memZoom.ptrs[e.pointerId];
    if (!Object.keys(memZoom.ptrs).length) { memZoom.panFrom = null; memZoom.pinchPrev = null; }
    memZoom.suppressClick = true;
  }
  function memZoomTap(e) {
    var p = memZoomLocalPt(e);
    var now = Date.now();
    var onNode = !!(e.target && e.target.closest && e.target.closest('[data-viz], [data-sd]'));
    var dbl = (now - memZoom.lastTapT < 320) &&
      Math.hypot(p.x - memZoom.lastTapX, p.y - memZoom.lastTapY) < 28;
    memZoom.lastTapT = now; memZoom.lastTapX = p.x; memZoom.lastTapY = p.y;
    /* 数据点轻点：交给 vizBlock 点选与详情，不缩放、不关闭。 */
    if (onNode) return;
    /* 单击不再延迟关闭（避免和拖看打架）；双击仍可再放大或缩回落定尺寸。 */
    memZoom.suppressClick = true;
    if (!dbl) { memZoomCancelClose(); return; }
    memZoomCancelClose();
    memZoom.lastTapT = 0;
    if (memZoom.s > 1.0001) {
      memZoomReset(true);
    } else {
      /* 以轻点处为中心放大，内容点保持在指尖下。 */
      var s = Math.min(MEM_ZOOM_MAX, 2.3);
      memZoomAnimateTo({ s: s, tx: p.x - s * p.x, ty: p.y - s * p.y }, (typeof REDUCE !== 'undefined' && REDUCE) ? 0 : 240);
    }
  }
  function memZoomOnWheel(e) {
    if (!memZoomSettled()) return;
    e.preventDefault();
    memZoomCancelClose();
    var k = e.deltaMode === 1 ? 0.05 : (e.deltaMode === 2 ? 1 : 0.0016);
    memZoomFactorAt(Math.exp(-e.deltaY * k), memZoomLocalPt(e));
  }
  function memZoomSyncReadout() {
    var ro = $('#memTurnReadout');
    if (!ro) return;
    var name = memoryChart === 'cal' ? 'forget' : (memoryChart || 'forget');
    var text = '';
    /* 大图态详细图的点选读数优先；口径见 stats-detail.js */
    if (sdSel && SD && SD_PANES[name] && sdSel.tab === SD_PANES[name][1]) {
      try { text = SD.readout(SD_PANES[name][1], SD.build(sdContext()), sdSel) || ''; } catch (err) { text = ''; }
    }
    if (!text && name === 'forget') {
      var sum = Reviews.summarize(S.reviews || [], S.reviewsCapped);
      if (vizSel.forget != null && sum.points[vizSel.forget]) text = Reviews.pointReadout(sum.points[vizSel.forget], vizSel.forgetN, vizSel.forgetK);
    } else if (!text && name === 'stage') {
      var st = Viz.stageCounts(POOL, S.p, Sch.classify);
      if (vizSel.stage != null && st.rows[vizSel.stage]) text = Viz.stageReadout(st.rows[vizSel.stage], st.total);
    } else if (!text) {
      var totR = collectDeckStats();
      var DSr = window.DeckStats;
      var dly = (DSr && totR.multi) ? DSr.mergeDaily(totR.decks) : S.daily;
      var td = totR.multi ? { day: dayKey(), know: totR.know, forget: totR.forget } : S.today;
      var wk = Viz.weekTrend(dly, dayKey(), td);
      if (vizSel.week != null && wk[vizSel.week]) text = Viz.weekReadout(wk[vizSel.week]);
    }
    ro.textContent = text || '单指拖动看全图 · 捏合缩放 · 点空白处返回';
    ro.classList.toggle('is-empty', !text);
  }

  function memBlendH(a, b, t) {
    var i, out = [], s;
    if (!a) return b;
    if (!b || t <= 0) return a.slice();
    if (t >= 1) return b.slice();
    for (i = 0; i < 9; i++) out[i] = a[i] * (1 - t) + b[i] * t;
    s = out[8];
    if (Math.abs(s) > 1e-12 && Math.abs(s - 1) > 1e-8) {
      for (i = 0; i < 9; i++) out[i] /= s;
    }
    return out;
  }
  function memTurnSetHoloQuad(quad) {
    var holo = $('#memoryHolo');
    if (!holo) return;
    holo.style.left = '0px';
    holo.style.top = '0px';
    holo.style.transformOrigin = '0 0';
    var tx = memTurn.chartTx || 0, ty = memTurn.chartTy || 0;
    /* p=0 必须用静止帧同一条 restTransform / restH，不能重解一组透视不同的 H。 */
    if (memTurn.p <= 1e-3 && memTurn.restTransform) {
      holo.style.transform = memTurn.restTransform;
      return;
    }
    var local = quad.map(function (p) { return [p[0] - tx, p[1] - ty]; });
    var Hm = memHomography(memTurnSrcPts(), local);
    if (!Hm) return;
    /* 接近起点时把透视项连续收回既定 restH，避免最后一帧才从近似仿射切到 MEM_QUAD 透视。 */
    if (memTurn.restH && memTurn.p < 0.12) {
      var w = 1 - memSmoothstep(memTurn.p / 0.12);
      Hm = memBlendH(Hm, memTurn.restH, w);
    }
    holo.style.transform = 'translate(' + tx + 'px,' + ty + 'px) ' + memMatrix3d(Hm);
  }

  function memTurnApplyRestPose() {
    var holo = $('#memoryHolo');
    var stack = $('#memoryBuddyStack');
    var bud = $('#memoryBuddy');
    if (holo) {
      holo.style.left = '0px';
      holo.style.top = '0px';
      holo.style.transformOrigin = '0 0';
      holo.style.opacity = '';
      holo.style.background = '';
      holo.style.boxShadow = '';
      holo.style.filter = '';
      holo.style.zIndex = '';
      if (memTurn.restTransform) holo.style.transform = memTurn.restTransform;
    }
    var base = memTurn.buddyBase || '';
    if (base === 'none') base = '';
    if (stack) {
      stack.style.transformOrigin = '';
      stack.style.filter = '';
      stack.style.opacity = '';
      stack.style.transform = base;
    } else if (bud) {
      bud.style.transformOrigin = '';
      bud.style.filter = '';
      bud.style.opacity = '';
      bud.style.transform = base;
    }
  }

  function memTurnRecedeLayer(el, blur, contrast, op) {
    if (!el) return;
    el.style.filter = 'blur(' + blur.toFixed(2) + 'px) contrast(' + contrast.toFixed(3) + ')';
    el.style.opacity = String(op.toFixed(3));
  }
  function memTurnApplyRecede(p) {
    var bud = $('#memoryBuddy');
    var stack = $('#memoryBuddyStack');
    var gaze = $('#memoryBuddyGaze');
    var note = $('#memoryNote');
    var scene = $('#memoryScene');
    var page = $('#view-memory');
    var head = page ? page.querySelector('.mem-head') : null;
    var seg = $('#memorySeg');
    /* 景深在 p≈0.05 已收完，主返回最后一段只剩图表姿态，到位后场景不再变。 */
    if (p <= 0.05) {
      memTurnClearRecede(true);
      memEyeApplyLayers(0);
      return;
    }
    var recedeP = memClamp((p - 0.05) / 0.95, 0, 1);
    var u = memSmoothstep(recedeP);
    if (page) page.classList.toggle('is-mem-turn', true);
    document.body.classList.toggle('is-mem-turn', true);
    /* 身体/背景 2~3px 景深；头脸较少失焦，瞟眼仍可辨。不额外拉远姿势。 */
    var deep = memSmoothstep(memEye.g);
    var bodyBlur = 2.20 * u + 0.60 * u * deep;
    var faceBlur = 1.05 * u + 0.15 * u * deep;
    var contrast = 1 - 0.16 * u - 0.04 * u * deep;
    var bright = 1 - 0.05 * u;
    var op = 1 - 0.10 * u;
    var sc = 1 - 0.02 * u;
    var body = $('#memoryBuddyBody');
    var face = $('#memoryBuddyFace');
    var recedeTarget = stack || bud;
    if (recedeTarget) {
      recedeTarget.style.transformOrigin = '68% 32%';
      recedeTarget.style.transform = (memTurn.buddyBase || 'translate(0px, 0px)') + ' scale(' + sc.toFixed(3) + ')';
    }
    if (body) {
      body.style.filter = 'blur(' + bodyBlur.toFixed(2) + 'px) contrast(' + contrast.toFixed(3) + ') brightness(' + bright.toFixed(3) + ')';
      body.style.opacity = String(op.toFixed(3));
    } else if (recedeTarget) {
      recedeTarget.style.filter = 'blur(' + bodyBlur.toFixed(2) + 'px) contrast(' + contrast.toFixed(3) + ') brightness(' + bright.toFixed(3) + ')';
      recedeTarget.style.opacity = String(op.toFixed(3));
    }
    if (face) {
      face.style.opacity = '1';
      face.style.filter = 'blur(' + faceBlur.toFixed(2) + 'px) contrast(' + (1 - 0.08 * u).toFixed(3) + ') brightness(' + bright.toFixed(3) + ')';
    }
    memEyeApplyLayers(memEye.g);
    /* 原场景标题、图选项、旧说明一并退到背景层；底栏不动。前景只留新图配套说明。 */
    memTurnRecedeLayer(head, 2.20 * u, 1 - 0.18 * u, 1 - 0.48 * u);
    memTurnRecedeLayer(seg, 2.20 * u, 1 - 0.18 * u, 1 - 0.48 * u);
    if (note) {
      note.style.filter = 'blur(' + (2.10 * u).toFixed(2) + 'px)';
      note.style.opacity = String((1 - 0.97 * u).toFixed(3));
    }
    if (scene) {
      scene.style.filter = u > 0 ? 'contrast(' + (1 - 0.08 * u).toFixed(3) + ')' : '';
    }
    /* 全息态：图表本身不带纸面/卡片背景与投影，线条透明悬浮；只让后面的人物与标题退到景深里。 */
    var holo = $('#memoryHolo');
    if (holo) {
      holo.style.background = '';
      holo.style.boxShadow = '';
    }
  }

  function memTurnClearRecede(keepTurnClass) {
    var bud = $('#memoryBuddy');
    var stack = $('#memoryBuddyStack');
    var gaze = $('#memoryBuddyGaze');
    var note = $('#memoryNote');
    var scene = $('#memoryScene');
    var page = $('#view-memory');
    var holo = $('#memoryHolo');
    var head = page ? page.querySelector('.mem-head') : null;
    var seg = $('#memorySeg');
    if (!keepTurnClass) {
      if (page) page.classList.remove('is-mem-turn');
      document.body.classList.remove('is-mem-turn');
    }
    var bodyWrap = $('#memoryBuddyBody');
    var face = $('#memoryBuddyFace');
    var faceGaze = $('#memoryBuddyFaceGaze');
    [stack, bud, bodyWrap, face].forEach(function (el) {
      if (!el) return;
      el.style.filter = '';
      el.style.opacity = '';
      el.style.transformOrigin = '';
    });
    if (stack) {
      var base = memTurn.buddyBase || '';
      if (base === 'none') base = '';
      stack.style.transform = base;
    }
    if (face) face.style.opacity = '0';
    if (gaze) gaze.style.opacity = '0';
    if (faceGaze) faceGaze.style.opacity = '0';
    [head, seg].forEach(function (el) {
      if (!el) return;
      el.style.filter = '';
      el.style.opacity = '';
    });
    if (note) { note.style.filter = ''; note.style.opacity = ''; }
    if (scene) scene.style.filter = '';
    if (holo) { holo.style.background = ''; holo.style.boxShadow = ''; }
  }

  var memEye = {
    g: 0,
    dir: 0,
    raf: 0,
    t0: 0,
    g0: 0,
    target: 0,
    ms: MEM_EYE_MS,
    after: null,
    waiting: false,
    waitT0: 0,
    waitMs: 0
  };

  function memEyeNow() {
    return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
  }
  function memEyeApplyLayers(g) {
    var op = memSmoothstep(memClamp(g, 0, 1));
    var gaze = $('#memoryBuddyGaze');
    var faceGaze = $('#memoryBuddyFaceGaze');
    if (gaze) gaze.style.opacity = String(op.toFixed(3));
    if (faceGaze) faceGaze.style.opacity = String(op.toFixed(3));
  }
  function memEyeCancel() {
    if (memEye.raf) { cancelAnimationFrame(memEye.raf); memEye.raf = 0; }
    memEye.dir = 0;
    memEye.waiting = false;
    memEye.after = null;
  }
  function memEyeReset() {
    memEyeCancel();
    memEye.g = 0;
    memEye.target = 0;
    memEyeApplyLayers(0);
  }
  function memEyeTick(now) {
    memEye.raf = 0;
    if (memEye.waiting) {
      if (now - memEye.waitT0 >= memEye.waitMs) {
        memEye.waiting = false;
        memEyeGo(1, memEye.after);
        return;
      }
      memEye.raf = requestAnimationFrame(memEyeTick);
      return;
    }
    var u = memEye.ms <= 0 ? 1 : (now - memEye.t0) / memEye.ms;
    if (u >= 1) {
      memEye.g = memEye.target;
      memEye.dir = 0;
      memEyeApplyLayers(memEye.g);
      if (memTurn.p >= 1 - 1e-4) memTurnApplyRecede(1);
      var cb = memEye.after;
      memEye.after = null;
      if (cb) cb();
      return;
    }
    var eased = memEaseInOut(memClamp(u, 0, 1));
    memEye.g = memEye.g0 + (memEye.target - memEye.g0) * eased;
    memEyeApplyLayers(memEye.g);
    if (memTurn.p >= 1 - 1e-4) memTurnApplyRecede(1);
    memEye.raf = requestAnimationFrame(memEyeTick);
  }
  function memEyeGo(target, after) {
    target = target <= 0 ? 0 : 1;
    memEyeCancel();
    memEye.after = after || null;
    if (Math.abs(memEye.g - target) < 1e-3) {
      memEye.g = target;
      memEyeApplyLayers(memEye.g);
      if (memTurn.p >= 1 - 1e-4) memTurnApplyRecede(1);
      var cb = memEye.after;
      memEye.after = null;
      if (cb) cb();
      return true;
    }
    memEye.target = target;
    memEye.g0 = memEye.g;
    memEye.ms = Math.max(80, Math.round(MEM_EYE_MS * Math.max(0.25, Math.abs(target - memEye.g0))));
    if (memTurn.reduceFade) memEye.ms = Math.min(memEye.ms, 120);
    memEye.t0 = memEyeNow();
    memEye.dir = target >= memEye.g0 ? 1 : -1;
    memEye.raf = requestAnimationFrame(memEyeTick);
    return true;
  }
  function memEyeScheduleAfterChart() {
    memEyeCancel();
    if (memEye.g >= 1 - 1e-3) return;
    memEye.waiting = true;
    memEye.waitT0 = memEyeNow();
    memEye.waitMs = memTurn.reduceFade ? 40 : MEM_EYE_DELAY_MS;
    memEye.after = null;
    memEye.raf = requestAnimationFrame(memEyeTick);
  }

  function memTurnPrepare() {
    if (memTurn.prepared) return true;
    var holo = $('#memoryHolo');
    var bud = $('#memoryBuddy');
    if (!holo) return false;
    stopMemSway(true);
    memTurn.prevFocus = document.activeElement;
    var body = $('#memoryBody');
    memTurn.scroll = body ? body.scrollTop : 0;
    var stack = $('#memoryBuddyStack');
    var baseEl = stack || bud;
    memTurn.buddyBase = baseEl ? (baseEl.style.transform || getComputedStyle(baseEl).transform || 'translate(0px, 0px)') : 'translate(0px, 0px)';
    if (memTurn.buddyBase === 'none') memTurn.buddyBase = 'translate(0px, 0px)';
    var group = $('#memoryGroup');
    var shellEl = document.querySelector('.app-shell');
    if (!group || !shellEl) return false;
    var existing = holo.style.transform || getComputedStyle(holo).transform || '';
    memTurn.restTransform = existing;
    (function () {
      var pageEl = $('#view-memory');
      var txVar = pageEl ? parseFloat(pageEl.style.getPropertyValue('--mem-chart-tx') || getComputedStyle(pageEl).getPropertyValue('--mem-chart-tx')) : NaN;
      memTurn.chartTx = isFinite(txVar) ? txVar : 0;
      memTurn.chartTy = 0;
    })();
    (function () {
      var gw = group.getBoundingClientRect().width || parseFloat((getComputedStyle(group).width || '').replace('px', '')) || 0;
      var scale = gw / MEM_SRC_W;
      if (!(scale > 0)) return;
      var dst = MEM_QUAD.map(function (p) { return [p[0] * scale, p[1] * scale]; });
      memTurn.restH = memHomography(memTurnSrcPts(), dst);
    })();
    var m0 = new DOMMatrix(existing);
    /* 起点在 memoryGroup 坐标里，与 layoutMemorySpace 的原 transform 一致。 */
    var startQ = memTurnSrcPts().map(function (p) {
      var q = m0.transformPoint(new DOMPoint(p[0], p[1]));
      return [q.x, q.y];
    });
    var shell = memTurnShellBox();
    var gr = group.getBoundingClientRect();
    var sr = shellEl.getBoundingClientRect();
    var endShell = memTurnEndQuad(shell, startQ);
    var endQ = endShell.map(function (p) {
      return [p[0] - (gr.left - sr.left), p[1] - (gr.top - sr.top)];
    });
    /* 相机也改到 group 坐标，避免起点错位。 */
    var cam = {
      f: Math.max(360, shell.w * 1.22),
      cx: shell.w / 2 - (gr.left - sr.left),
      cy: shell.h * 0.46 - (gr.top - sr.top)
    };
    var Hs = memHomography(memTurnSrcPts(), startQ);
    var startPose = memDecomposePose(Hs, cam.f, cam.cx, cam.cy);
    if (!startPose) startPose = memFallbackStartPose(startQ, MEM_CHART_W, MEM_CHART_H, cam.f, cam.cx, cam.cy);
    var endPose = memFrontPose(endQ, MEM_CHART_W, MEM_CHART_H, cam.f, cam.cx, cam.cy);
    if (!startPose || !endPose) return false;
    memTurn.startQ = startQ;
    memTurn.endQ = endQ;
    memTurn.endQShell = endShell;
    memTurn.startPose = startPose;
    memTurn.endPose = endPose;
    memTurn.cam = cam;
    memTurn.proj0 = memProjectCorners(startPose, MEM_CHART_W, MEM_CHART_H, cam.f, cam.cx, cam.cy);
    memTurn.proj1 = memProjectCorners(endPose, MEM_CHART_W, MEM_CHART_H, cam.f, cam.cx, cam.cy);
    memTurnFillLegend();
    var layer = $('#memTurnLayer');
    if (layer) {
      layer.hidden = false;
      layer.setAttribute('aria-hidden', 'false');
      layer.classList.add('is-on');
    }
    var legendEl = $('#memTurnLegend');
    memZoomLegendH = legendEl ? legendEl.offsetHeight : 0;
    memZoomHardReset();
    memTurn.prepared = true;
    var pageOn = $('#view-memory');
    if (pageOn) pageOn.classList.add('is-mem-turn');
    document.body.classList.add('is-mem-turn');
    memTurnApplyRecede(0);
    memTurnHudLayout(endShell, 0);
    return true;
  }

  function memTurnApply(p) {
    p = memClamp(p, 0, 1);
    memTurn.p = p;
    if (!memTurn.prepared) return;
    var corners;
    var holoOp = $('#memoryHolo');
    if (holoOp) holoOp.style.opacity = '';
    if (p <= 1e-3 && memTurn.restTransform) {
      if (holoOp) {
        holoOp.style.left = '0px';
        holoOp.style.top = '0px';
        holoOp.style.transformOrigin = '0 0';
        holoOp.style.transform = memTurn.restTransform;
      }
    } else {
      corners = memTurnCornersAt(p, memTurn.startQ, memTurn.endQ, memTurn.startPose, memTurn.endPose, memTurn.cam, MEM_CHART_W, MEM_CHART_H);
      memTurnSetHoloQuad(corners);
    }
    memTurnApplyRecede(p);
    memTurnHudLayout(memTurn.endQShell || memTurn.endQ, p);
  }

  function memTurnFinish(p) {
    if (memTurn.raf) { cancelAnimationFrame(memTurn.raf); memTurn.raf = 0; }
    memTurn.dir = 0;
    memTurn.p = p;
    if (p <= 0.001) {
      /* 先落到与静止 renderer 完全相同的 transform，再卸临时类。不重跑 layoutMemorySpace，避免到位后再改尺寸/透视。 */
      memTurnApply(0);
      memTurnApplyRestPose();
      memEyeReset();
      var legend = $('#memTurnLegend');
      if (legend) legend.style.opacity = '0';
      var ro0 = $('#memTurnReadout');
      if (ro0) ro0.style.opacity = '0';
      memZoomHardReset();
      memTurn.endTransform = '';
      memTurnClearRecede(false);
      memTurnApplyRestPose();
      var layer = $('#memTurnLayer');
      if (layer) {
        layer.classList.remove('is-zoomed');
        layer.hidden = true;
        layer.setAttribute('aria-hidden', 'true');
        layer.classList.remove('is-on');
      }
      memTurn.prepared = false;
      memTurn.startQ = memTurn.endQ = memTurn.endQShell = memTurn.startPose = memTurn.endPose = memTurn.cam = memTurn.proj0 = memTurn.proj1 = null;
      var body = $('#memoryBody');
      if (body) body.scrollTop = memTurn.scroll;
      var focus = memTurn.prevFocus && document.contains(memTurn.prevFocus)
        ? memTurn.prevFocus : $('#memoryHolo');
      memTurn.prevFocus = null;
      if (focus && typeof focus.focus === 'function') {
        try {
          if (typeof focus.focus === 'function') focus.focus({ preventScroll: true });
        } catch (err) { try { focus.focus(); } catch (err2) {} }
      }
      /* 复位后先静置校准，只有后续真实新姿态才可晃动，不立刻补一段位移。 */
      if (memoryViewOpen() && !memoryStatsOpen()) startMemSway();
    } else {
      memTurnApply(1);
      /* 停稳时记住终点矩阵，全息手势在其上叠加 translate·scale。 */
      var holoEnd = $('#memoryHolo');
      memTurn.endTransform = holoEnd ? (holoEnd.style.transform || '') : '';
      memZoomSyncReadout();
      /* 转向一到终点就停死：不再瞟眼、不再晃。大图保持静止，只留给手势拖看。 */
      memEyeCancel();
      memEye.waiting = false;
      memZoomClampState(memZoom);
      memZoomApply();
    }
  }

  function memTurnTick(now) {
    memTurn.raf = 0;
    var u = memTurn.ms <= 0 ? 1 : (now - memTurn.t0) / memTurn.ms;
    if (u >= 1) {
      memTurn.p = memTurn.target;
      memTurnApply(memTurn.p);
      memTurnFinish(memTurn.p);
      return;
    }
    var eased = memTurn.reduceFade ? memSmoothstep(u) : memEaseInOut(u);
    memTurn.p = memTurn.p0 + (memTurn.target - memTurn.p0) * eased;
    memTurnApply(memTurn.p);
    memTurn.raf = requestAnimationFrame(memTurnTick);
  }

  function memTurnGo(target, ms, reduceFade) {
    target = target <= 0 ? 0 : 1;
    if (target === 0 && !(memZoom.s === 1 && memZoom.tx === 0 && memZoom.ty === 0)) memZoomHardReset();
    if (target === 1 && !memTurn.prepared) {
      if (!memTurnPrepare()) return false;
    }
    if (!memTurn.prepared && target === 0) return false;
    if (Math.abs(memTurn.p - target) < 1e-4 && memTurn.dir === 0) {
      memTurnFinish(target);
      return true;
    }
    if (memTurn.raf) { cancelAnimationFrame(memTurn.raf); memTurn.raf = 0; }
    memTurn.reduceFade = !!reduceFade;
    memTurn.target = target;
    memTurn.p0 = memTurn.p;
    memTurn.ms = Math.max(reduceFade ? 120 : 220, Math.round(ms * Math.max(0.22, Math.abs(target - memTurn.p0))));
    memTurn.t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    memTurn.dir = target >= memTurn.p0 ? 1 : -1;
    memTurn.raf = requestAnimationFrame(memTurnTick);
    return true;
  }

  function memChartViewOpen() {
    var el = $('#memChartView');
    return !!(el && !el.hidden);
  }
  function memChartViewTitleOf(name) {
    var base = name === 'stage' ? '记忆持久度' : name === 'week' ? '学习情况' : '遗忘曲线';
    if (name === 'week') return base;
    return base + ' · ' + currentDeckName();
  }
  var memFlat = {
    tx: 0, min: 0, max: 0, ptr: null, x0: 0, tx0: 0, moved: 0,
    suppressClick: false, enabled: false
  };
  function memFlatClamp(x) {
    return Math.max(memFlat.min, Math.min(memFlat.max, x));
  }
  function memFlatApply() {
    var frame = $('#memChartViewFrame');
    if (frame) frame.style.transform = 'translate(' + memFlat.tx + 'px,0)';
  }
  function memFlatReset() {
    memFlat.tx = 0;
    memFlat.min = 0;
    memFlat.max = 0;
    memFlat.ptr = null;
    memFlat.moved = 0;
    memFlat.enabled = false;
    memFlatApply();
  }
  function memFlatMeasure() {
    var scroller = $('#memChartViewScroller');
    var frame = $('#memChartViewFrame');
    if (!scroller || !frame) {
      memFlat.min = 0;
      memFlat.max = 0;
      memFlat.enabled = false;
      memFlat.tx = 0;
      memFlatApply();
      return;
    }
    var vw = scroller.clientWidth;
    var cw = frame.offsetWidth;
    memFlat.max = 0;
    memFlat.min = Math.min(0, vw - cw);
    memFlat.enabled = memFlat.min < -0.5;
    memFlat.tx = memFlat.enabled ? memFlatClamp(memFlat.tx) : 0;
    memFlatApply();
  }
  function memFlatOnDown(e) {
    if (!memChartViewOpen() || !memFlat.enabled) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (memFlat.ptr != null) return;
    memFlat.ptr = e.pointerId;
    memFlat.x0 = e.clientX;
    memFlat.tx0 = memFlat.tx;
    memFlat.moved = 0;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch (err) {}
    if (e.cancelable) e.preventDefault();
  }
  function memFlatOnMove(e) {
    if (memFlat.ptr !== e.pointerId) return;
    var dx = e.clientX - memFlat.x0;
    memFlat.moved = Math.max(memFlat.moved, Math.abs(dx));
    memFlat.tx = memFlatClamp(memFlat.tx0 + dx);
    memFlatApply();
    if (e.cancelable) e.preventDefault();
  }
  function memFlatOnUp(e) {
    if (memFlat.ptr !== e.pointerId) return;
    memFlat.ptr = null;
    if (memFlat.moved > 8) memFlat.suppressClick = true;
    memFlat.tx = memFlatClamp(memFlat.tx);
    memFlatApply();
  }
  function renderMemChartView(opts) {
    opts = opts || {};
    var frame = $('#memChartViewFrame');
    var legend = $('#memChartViewLegend');
    var cap = $('#memChartViewCaption');
    var readout = $('#memChartViewReadout');
    var title = $('#memChartViewTitle');
    var yEl = $('#memChartViewY');
    var scroller = $('#memChartViewScroller');
    if (!frame) return;
    var name = memoryChart === 'cal' ? 'forget' : (memoryChart || 'forget');
    if (title) title.textContent = memChartViewTitleOf(name);
    var totView = collectDeckStats();
    var DS = window.DeckStats;
    var stages = Viz.stageCounts(POOL, S.p, Sch.classify);
    var weekDaily = (DS && totView.multi) ? DS.mergeDaily(totView.decks) : S.daily;
    var weekToday = totView.multi ? { day: dayKey(), know: totView.know, forget: totView.forget } : S.today;
    var week = Viz.weekTrend(weekDaily, dayKey(), weekToday);
    var sum = Reviews.summarize(S.reviews || [], S.reviewsCapped);
    var stageH = (scroller && scroller.clientHeight) ? scroller.clientHeight : 0;
    var stageW = (scroller && scroller.clientWidth) ? scroller.clientWidth : 0;
    if (stageH < 80) stageH = Math.max(280, Math.round((window.innerHeight || 640) * 0.72));
    if (stageW < 80) stageW = Math.max(280, Math.round((window.innerWidth || 360) - 48));
    if (!opts.keepPan) memFlat.tx = 0;
    if (name === 'stage') {
      if (yEl) { yEl.hidden = true; yEl.innerHTML = ''; }
      frame.className = 'mem-chart-view-frame viz-stages-full';
      frame.style.width = '100%';
      frame.style.height = '100%';
      frame.innerHTML = Viz.stageBarsHTML(stages, vizSel.stage);
    } else if (name === 'week') {
      if (yEl) { yEl.hidden = true; yEl.innerHTML = ''; }
      frame.className = 'mem-chart-view-frame';
      frame.style.width = '100%';
      frame.style.height = '100%';
      frame.innerHTML = Viz.weekChartSVG(week, vizSel.week, { w: stageW, h: stageH });
    } else {
      var DAY = 24 * 3600 * 1000;
      var tMax = 365 * DAY;
      var t0 = Reviews.MIN_IV || (2 * 60 * 1000);
      var tEdge = 11 * DAY;
      var ratio = Math.log(tMax / t0) / Math.log(tEdge / t0);
      var plotW = Math.round(Math.max(stageW * 2.6, stageW * ratio));
      var large = {
        w: plotW,
        h: stageH,
        hideY: true,
        wideTicks: true,
        tMax: tMax
      };
      if (yEl) {
        yEl.hidden = false;
        yEl.innerHTML = Reviews.forgetYAxisSVG(stageH, { hideY: true });
      }
      frame.className = 'mem-chart-view-frame is-wide';
      frame.style.width = plotW + 'px';
      frame.style.height = '100%';
      frame.innerHTML = Reviews.forgetChartSVG(sum, vizSel.forget, large);
    }
    memFlatMeasure();
    if (legend) {
      legend.innerHTML = name === 'forget'
        ? '<span class="leg-ref">绿色实线</span> 艾宾浩斯参考　<span class="leg-mine">红色虚线 / 圆点</span> 我的自报'
        : '';
    }
    if (cap) cap.textContent = '';
    if (readout) {
      if (name === 'forget') {
        if (vizSel.forget != null && sum.points[vizSel.forget]) {
          readout.textContent = Reviews.pointReadout(sum.points[vizSel.forget], vizSel.forgetN, vizSel.forgetK);
        } else {
          readout.textContent = sum.n ? (sum.message || '') : (Reviews.EMPTY_CAPTION || '');
        }
      } else if (name === 'stage') {
        readout.textContent = (vizSel.stage != null && stages.rows[vizSel.stage])
          ? Viz.stageReadout(stages.rows[vizSel.stage], stages.total)
          : Viz.STAGE_CAPTION;
      } else {
        readout.textContent = (vizSel.week != null && week[vizSel.week])
          ? Viz.weekReadout(week[vizSel.week]) : Viz.WEEK_CAPTION;
      }
    }
  }
  var MEM_FLAT_MS = 800;
  var MEM_FLAT_EASE = 'cubic-bezier(0.4, 0.0, 0.2, 1)';
  var memFlatTok = 0;
  var memFlatClosing = false;
  function memFlatReduce() {
    return !!(typeof REDUCE !== 'undefined' && REDUCE);
  }
  function memFlatStage() {
    return $('#memChartViewStage');
  }
  function memFlatClearZoom(stage) {
    stage = stage || memFlatStage();
    if (!stage) return;
    stage.style.transition = '';
    stage.style.transform = '';
  }
  /* 用未变形的绘图区对齐小图矩形，打开从这里放大到全屏，关闭反向缩回。不用 3D。 */
  function memFlatFromHolo() {
    var holo = $('#memoryHolo');
    var stage = memFlatStage();
    if (!holo || !stage) return 'none';
    var a = holo.getBoundingClientRect();
    var host = stage.parentElement || stage;
    var b = host.getBoundingClientRect();
    if (a.width < 8 || a.height < 8 || b.width < 8 || b.height < 8) return 'none';
    var sx = a.width / b.width;
    var sy = a.height / b.height;
    var tx = a.left - b.left;
    var ty = a.top - b.top;
    return 'translate(' + tx.toFixed(2) + 'px,' + ty.toFixed(2) + 'px) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
  }
  function memFlatSetZoom(transform, animate) {
    var stage = memFlatStage();
    if (!stage) return;
    stage.style.transformOrigin = '0 0';
    if (!animate) {
      stage.style.transition = 'none';
      stage.style.transform = transform;
      void stage.offsetWidth;
      return;
    }
    stage.style.transition = 'transform ' + MEM_FLAT_MS + 'ms ' + MEM_FLAT_EASE;
    stage.style.transform = transform;
  }
  function openMemChartView() {
    if (memoryChart === 'cal' || memoryStatsOpen()) return false;
    if (memTurnActive() || memEye.g > 1e-3 || memEye.dir || memEye.waiting) {
      memEyeReset();
      memZoomHardReset();
      memTurnFinish(0);
    }
    var el = $('#memChartView');
    if (!el) return false;
    if (!el.hidden && !memFlatClosing) {
      renderMemChartView();
      return true;
    }
    memFlatClosing = false;
    memFlatTok++;
    var tok = memFlatTok;
    stopMemSway(true);
    el.hidden = false;
    el.setAttribute('aria-hidden', 'false');
    el.classList.remove('is-on');
    renderMemChartView();
    var holo = $('#memoryHolo');
    var instant = memFlatReduce();
    function settleOpen() {
      if (tok !== memFlatTok) return;
      document.body.classList.add('is-mem-chart-view');
      document.body.classList.remove('is-mem-chart-anim');
      if (holo) holo.classList.add('is-flat-hidden');
      el.classList.add('is-on');
      memFlatClearZoom();
    }
    if (instant) {
      settleOpen();
      return true;
    }
    document.body.classList.add('is-mem-chart-anim');
    memFlatSetZoom(memFlatFromHolo(), false);
    function go() {
      if (tok !== memFlatTok) return;
      document.body.classList.add('is-mem-chart-view');
      if (holo) holo.classList.add('is-flat-hidden');
      el.classList.add('is-on');
      memFlatSetZoom('none', true);
      setTimeout(function () {
        if (tok !== memFlatTok) return;
        document.body.classList.remove('is-mem-chart-anim');
        memFlatClearZoom();
      }, MEM_FLAT_MS + 32);
    }
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(function () { requestAnimationFrame(go); });
    } else {
      go();
    }
    return true;
  }
  function closeMemChartView(opts) {
    opts = opts || {};
    var el = $('#memChartView');
    var wasOpen = !!(el && !el.hidden);
    var closed = wasOpen;
    memZoomCancelClose();
    if (memTurnActive() || memEye.g > 1e-3 || memEye.dir !== 0 || memEye.waiting) {
      memZoomHardReset();
      memEyeReset();
      memTurnFinish(0);
      closed = true;
    }
    if (!wasOpen) {
      document.body.classList.remove('is-mem-chart-view');
      document.body.classList.remove('is-mem-chart-anim');
      if (closed && memoryViewOpen() && !memoryStatsOpen()) startMemSway();
      return closed;
    }
    memFlatTok++;
    var tok = memFlatTok;
    memFlatClosing = true;
    var holo = $('#memoryHolo');
    var instant = !!(opts.immediate || memFlatReduce());
    function finishClose() {
      if (tok !== memFlatTok) return;
      el.classList.remove('is-on');
      el.hidden = true;
      el.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('is-mem-chart-view');
      document.body.classList.remove('is-mem-chart-anim');
      memFlatReset();
      memFlatClearZoom();
      if (holo) holo.classList.remove('is-flat-hidden');
      memFlatClosing = false;
      if (memoryViewOpen() && !memoryStatsOpen()) startMemSway();
    }
    if (instant) {
      finishClose();
      return true;
    }
    document.body.classList.add('is-mem-chart-anim');
    document.body.classList.remove('is-mem-chart-view');
    if (holo) holo.classList.remove('is-flat-hidden');
    el.classList.remove('is-on');
    memFlatSetZoom(memFlatFromHolo(), true);
    setTimeout(finishClose, MEM_FLAT_MS + 32);
    return true;
  }

  function enterMemoryView() {
    var shell = document.querySelector('.app-shell');
    if (shell) shell.classList.add('is-memory');
    showMemoryChart(memoryChart || 'forget', { focus: false, immediate: true });
    renderViz();
    renderCalendar();
    scheduleMemoryBuddy();
    startMemSway();
  }
  var MEM_FADE_MS = REDUCE ? 0 : 260;
  var memFadeTok = 0;
  function memSnap(on) {
    var page = $('#view-memory');
    if (!page) return;
    if (on) page.classList.add('is-snap');
    else page.classList.remove('is-snap');
  }
  function applyMemoryLayers(name) {
    var charts = ['forget', 'stage', 'week'];
    var names = charts.concat(['cal']);
    names.forEach(function (n) {
      var note = $('#note-' + n);
      if (note) {
        var on = n === name;
        note.classList.toggle('is-on', on);
        note.removeAttribute('hidden');
        note.setAttribute('aria-hidden', on ? 'false' : 'true');
      }
    });
    charts.forEach(function (n) {
      var panel = $('#vizPanel-' + n);
      if (!panel) return;
      var on = name !== 'cal' && n === name;
      panel.classList.toggle('is-on', on);
      panel.removeAttribute('hidden');
      panel.setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    var scene = $('#memoryScene'), cal = $('#memoryCal');
    if (scene) {
      scene.classList.toggle('is-off', name === 'cal');
      scene.removeAttribute('hidden');
      scene.setAttribute('aria-hidden', name === 'cal' ? 'true' : 'false');
    }
    if (cal) {
      cal.classList.toggle('is-on', name === 'cal');
      cal.removeAttribute('hidden');
      cal.setAttribute('aria-hidden', name === 'cal' ? 'false' : 'true');
    }
  }
  function showMemoryChart(name, opts) {
    opts = opts || {};
    var names = ['forget', 'stage', 'week', 'cal'];
    if (names.indexOf(name) < 0) name = 'forget';
    if (name === 'cal' && (memTurnActive() || memChartViewOpen())) closeMemChartView({ immediate: true });
    memoryChart = name;
    if (memTurnActive() && name !== 'cal') memTurnFillLegend();
    if (memChartViewOpen() && name !== 'cal') renderMemChartView();
    memFadeTok++;
    var tok = memFadeTok;
    $$('#memorySeg button').forEach(function (b) {
      var on = b.getAttribute('data-viz-tab') === name;
      b.classList.toggle('active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    if (name === 'cal') renderCalendar();
    var instant = REDUCE || !!opts.immediate || MEM_FADE_MS === 0;
    if (instant) memSnap(true);
    applyMemoryLayers(name);
    /* 三张图之间不重算人物位置；日历进出也不卸人物。最后一次点击为准。 */
    if (instant) {
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function () {
          requestAnimationFrame(function () {
            if (tok === memFadeTok && !REDUCE) memSnap(false);
          });
        });
      } else if (!REDUCE) memSnap(false);
    }
    if (opts.focus !== false) {
      var btn = $('#memorySeg button[data-viz-tab="' + name + '"]');
      if (btn && typeof btn.focus === 'function') {
        try { btn.focus(); } catch (err) {}
      }
    }
    syncMemHoloOpenState();
  }
  function calYearMonth() {
    if (calCursor && calCursor.year) return calCursor;
    return Checkin.parseYearMonth(dayKey());
  }
  function setCalMonth(year, month) {
    calCursor = { year: year, month: month };
    renderCalendar();
  }
  function renderCalendar() {
    var grid = $('#calGrid');
    if (!Checkin || !grid) return;
    var today = dayKey();
    var ym = calYearMonth();
    var g = Checkin.monthGrid(ym.year, ym.month, S.checkins, today, S.daily);
    calCursor = { year: g.year, month: g.month };
    var title = $('#calTitle');
    if (title) title.textContent = g.label;
    var html = '';
    var labs = '一二三四五六日';
    var i;
    for (i = 0; i < 7; i++) html += '<div class="cal-dow">' + labs.charAt(i) + '</div>';
    g.weeks.forEach(function (week) {
      week.forEach(function (c) {
        var cls = 'cal-cell';
        if (!c.inMonth) cls += ' is-out';
        if (c.isToday) cls += ' is-today';
        if (c.isFuture) cls += ' is-future';
        if (c.checked) cls += ' is-checked';
        if (calSel === c.day) cls += ' is-on';
        html += '<button type="button" class="' + cls + '" data-cal-day="' + c.day + '"' +
          (c.isFuture ? ' aria-disabled="true"' : '') + '>' +
          '<span class="cal-d">' + c.d + '</span><i class="cal-mark" aria-hidden="true"></i></button>';
      });
    });
    grid.innerHTML = html;
    var sum = $('#calSummary');
    if (sum) sum.textContent = '本月打卡 ' + g.monthCount + ' 天 · 连续 ' + (S.streak || 0) + ' 天';
    var ro = $('#calReadout');
    if (ro) ro.textContent = calendarReadout(g, calSel || (g.year + '-' + ('0' + g.month).slice(-2) === today.slice(0, 7) ? today : ''));
  }
  function calendarReadout(g, day) {
    if (!day) return '点一个日期，查看当天是否打卡。没有记录的日子不会补画。';
    var cell = null;
    (g.weeks || []).forEach(function (week) {
      week.forEach(function (c) { if (c.day === day) cell = c; });
    });
    if (!cell) return '这一天不在当前月份。';
    if (cell.isFuture) return day + ' 还没到，不能打卡。';
    var line = day;
    if (cell.isToday) line += '（今天）';
    if (cell.checked) line += ' 已打卡';
    else line += ' 未打卡';
    if (cell.daily) {
      line += '。当日学习汇总：会 ' + cell.daily.know + '，忘 ' + cell.daily.forget;
      if (cell.daily.studied) line += '，共 ' + cell.daily.studied + ' 张';
      line += '。';
    } else {
      line += '。当天没有可靠的学习汇总。';
    }
    return line;
  }
  function renderViz() {
    if (!$('#vizBlock')) return;
    var totViz = collectDeckStats();
    var DS = window.DeckStats;
    var stages = Viz.stageCounts(POOL, S.p, Sch.classify);
    var weekDaily = (DS && totViz.multi) ? DS.mergeDaily(totViz.decks) : S.daily;
    var weekToday = totViz.multi ? { day: dayKey(), know: totViz.know, forget: totViz.forget } : S.today;
    var week = Viz.weekTrend(weekDaily, dayKey(), weekToday);
    var sum = Reviews.summarize(S.reviews || [], S.reviewsCapped);
    var deckLab = currentDeckName();
    var ft = $('#vizForgetTitle'); if (ft) ft.textContent = '遗忘曲线 · ' + deckLab;
    var stt = $('#vizStageTitle'); if (stt) stt.textContent = '记忆持久度 · ' + deckLab;
    var wt = $('#vizWeekTitle'); if (wt) wt.textContent = totViz.multi ? '学习情况 · 全部卡堆' : '学习情况';
    var fg = $('#vizForget'), st = $('#vizStages'), wk = $('#vizWeek');
    var tall = { h: 260 };
    if (fg) fg.innerHTML = Reviews.forgetChartSVG(sum, vizSel.forget);
    if (st) st.innerHTML = Viz.stageBarsHTML(stages, vizSel.stage);
    if (wk) wk.innerHTML = Viz.weekChartSVG(week, vizSel.week, tall);
    var fr = $('#vizForgetReadout'), sr = $('#vizStageReadout'), wr = $('#vizWeekReadout');
    if (fr) {
      if (vizSel.forget != null && sum.points[vizSel.forget]) fr.textContent = Reviews.pointReadout(sum.points[vizSel.forget], vizSel.forgetN, vizSel.forgetK);
      else fr.textContent = (sum.n ? sum.message + ' ' : '') + Reviews.GREEN_CAPTION;
    }
    if (sr) {
      sr.textContent = (vizSel.stage != null && stages.rows[vizSel.stage])
        ? Viz.stageReadout(stages.rows[vizSel.stage], stages.total)
        : Viz.STAGE_CAPTION;
    }
    if (wr) {
      var split = '';
      if (totViz.multi && vizSel.week != null && week[vizSel.week] && week[vizSel.week].known) {
        var day = week[vizSel.week].day;
        var bits = totViz.decks.map(function (d) {
          var rec = (d.daily && d.daily[day]) || null;
          var n = rec ? ((rec.know || 0) + (rec.forget || 0)) : (day === dayKey() && d.know + d.forget ? d.know + d.forget : 0);
          return d.name + ' ' + n + ' 次';
        });
        if (bits.length) split = '（' + bits.join('，') + '）';
      }
      wr.textContent = (vizSel.week != null && week[vizSel.week])
        ? (Viz.weekReadout(week[vizSel.week]) + split)
        : ((totViz.multi ? '各卡堆同一天的次数已加总。' : '') + (Viz.WEEK_CAPTION || ''));
    }
    /* 详细图与小图共用同一份数据，只在卡内多渲染一层，切图/缩回链路不变。 */
    renderVizDetail();
    if (memChartViewOpen()) renderMemChartView({ keepPan: true });
    /* 切图与重绘不重算人物；位置只在进入页面或窗口尺寸变化时更新。 */
  }

  /* ---------------- 大图态详细图 ----------------
   * 点 3D 全息卡 → 转正放大 → 卡里换成详细图；缩回后仍是原来的简图。
   * 翻转 / 双指缩放 / 点空白缩回 / 四个 Tab 的链路一律不动，不新增入口与页签。
   * 数据口径（实测 / 模型估计 / 理论参考 / 计划预测）见 stats-detail.js。 */
  function sdContext() {
    var tot = collectDeckStats();
    var DS = window.DeckStats;
    var merged = (DS && tot.multi) ? DS.mergeProgress(tot.decks) : { cards: POOL, progress: S.p };
    var allDaily = (DS && tot.multi) ? DS.mergeDaily(tot.decks) : S.daily;
    return {
      cards: POOL, progress: S.p, daily: S.daily, reviews: S.reviews,
      reviewsCapped: S.reviewsCapped, today: S.today, goal: S.goal,
      streak: S.streak, now: Date.now(), day: dayKey(), period: 'day',
      deckName: currentDeckName(),
      multi: tot.multi,
      allDaily: allDaily,
      allToday: { day: dayKey(), studied: tot.studied, know: tot.know, forget: tot.forget },
      studyCards: merged.cards,
      studyProgress: merged.progress,
      deckParts: tot.decks
    };
  }
  /* 原 Tab → 详细图：遗忘曲线 / 记忆持久度 / 学习情况，一一对应（文案已同步） */
  var SD_PANES = {
    forget: ['#vizDetail-forget', 'forget'],
    stage: ['#vizDetail-stage', 'durable'],
    week: ['#vizDetail-week', 'study']
  };
  function renderVizDetail() {
    if (!SD) return;
    var data = SD.build(sdContext());
    Object.keys(SD_PANES).forEach(function (k) {
      var el = $(SD_PANES[k][0]);
      if (!el) return;
      var tab = SD_PANES[k][1];
      var sel = (sdSel && sdSel.tab === tab) ? sdSel : null;
      el.innerHTML = SD.chartSVG(tab, data, sel) +
        '<div class="sd-legend">' + SD.compactLegend(tab, data) + '</div>';
    });
  }
  function renderStats() {
    var tot = collectDeckStats();
    syncDueEntry();
    var mastered = tot.mastered, weak = tot.weak;
    var per = {};
    POOL.forEach(function (c) {
      var p = getP(c.id);
      if (!per[c.m]) per[c.m] = { n: 0, m: 0 };
      per[c.m].n++;
      if (isMastered(p)) per[c.m].m++;
    });
    var curMastered = 0;
    POOL.forEach(function (c) { if (isMastered(getP(c.id))) curMastered++; });
    if ($('#statMastered')) $('#statMastered').textContent = mastered;
    if ($('#statWeak')) $('#statWeak').textContent = weak;
    if ($('#stToday')) $('#stToday').textContent = tot.studied;
    if ($('#stKnow')) $('#stKnow').textContent = tot.know;
    if ($('#stForget')) $('#stForget').textContent = tot.forget;
    if ($('#stStreak')) $('#stStreak').textContent = S.streak || 0;
    if ($('#stDue')) $('#stDue').textContent = tot.due;
    var scopeLab = tot.multi ? '全部卡堆' : '';
    ['statScopeMastered', 'statScopeWeak', 'statScopeKnow', 'statScopeForget'].forEach(function (id) {
      var el = $('#' + id);
      if (el) el.textContent = scopeLab;
    });
    var split = $('#meDeckSplit');
    if (split) {
      if (tot.multi) {
        split.hidden = false;
        split.innerHTML = tot.decks.map(function (d) {
          return '<li><span class="deck-n">' + esc(d.name) + '</span><span class="deck-fig">今日 ' + d.studied + '　待复习 ' + d.due + '</span></li>';
        }).join('');
      } else {
        split.hidden = true;
        split.innerHTML = '';
      }
    }
    renderCheckWeek();
    var nextLine = $('#scheduleNext');
    if (nextLine) {
      var parts = ['到期 ' + tot.due + ' 张', '未学 ' + tot.neu + ' 张'];
      if (tot.multi) parts.unshift('全部卡堆');
      if (tot.nextAt) parts.push('下次复习 ' + Sch.formatNextReview(tot.nextAt, Date.now()));
      else if (!tot.due && !tot.neu) parts.push('暂时没有到期卡');
      nextLine.textContent = parts.join('\n');
    }
    var note = $('#scheduleNote');
    if (note && Sch.RULE_TEXT) note.textContent = Sch.RULE_TEXT;
    var curName = currentDeckName();
    var tbl = $('#deckMasterTable');
    var kicker = $('#chapterStatKicker');
    var title = $('#chapterStatTitle');
    if (tot.multi) {
      if (title) title.textContent = '各卡堆 / 各模块掌握度';
      if ($('#chapterStatTotal')) $('#chapterStatTotal').textContent = mastered + ' / ' + tot.total;
      if (tbl) {
        tbl.hidden = false;
        var rows = tot.decks.map(function (d) {
          return '<tr><td class="name">' + esc(d.name) + '</td><td>' + d.mastered + ' / ' + d.total + '</td><td>' + d.studied + '</td><td>' + d.due + '</td></tr>';
        }).join('');
        tbl.innerHTML = '<table><thead><tr><th>卡堆</th><th>掌握 / 总张</th><th>今日已练</th><th>到期</th></tr></thead><tbody>' + rows + '</tbody></table>';
      }
      if (kicker) { kicker.hidden = false; kicker.textContent = '各模块掌握度 · ' + curName; }
    } else {
      if (title) title.textContent = '各模块掌握度';
      if ($('#chapterStatTotal')) $('#chapterStatTotal').textContent = curMastered + ' / ' + POOL.length;
      if (tbl) { tbl.hidden = true; tbl.innerHTML = ''; }
      if (kicker) { kicker.hidden = true; kicker.textContent = ''; }
    }
    renderViz();
    var html = '';
    MODULES.forEach(function (m) {
      var v = per[m.id] || { n: 0, m: 0 };
      if (!v.n) return;
      var w = Math.round(v.m / v.n * 100);
      html += '<div class="ch-stat"><div class="row"><span>' + esc(m.name) +
        '</span><span>' + v.m + '/' + v.n + '　' + w + '%</span></div>' +
        '<div class="track"><i style="width:' + w + '%"></i></div></div>';
    });
    if ($('#chapterStats')) $('#chapterStats').innerHTML = html;
  }

  /* ---------------- 主题 / 字号 ---------------- */
  function applyUi() {
    var t = S.ui.theme;
    if (t === 'auto') t = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    /* 形象主题已固定为漫画（原「极简」皮肤已下线），老存档里的 plain 一律迁移过来 */
    if (S.ui.skin !== 'deepseek') { S.ui.skin = 'deepseek'; }
    document.documentElement.setAttribute('data-theme', t);
    document.documentElement.setAttribute('data-skin', 'deepseek');
    document.documentElement.style.setProperty('--fs', S.ui.fs);
    if (memoryPageOpen()) scheduleMemoryBuddy();
    var meta = $('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', t === 'dark' ? '#c9c3b6' : '#f2eee5');
  }

  /* ---------------- 抽屉 ---------------- */
  function openSheet(kind) {
    var body = $('#sheetBody'), title = $('#sheetTitle'), html = '';
    var opt = function (val, label, sub, active, attr) {
      return '<button class="sheet-opt ' + (active ? 'active' : '') + '" type="button" ' + (attr || '') +
        ' data-val="' + val + '"><span>' + label + (sub ? '<small>' + sub + '</small>' : '') + '</span>' +
        (active ? '<span class="check">✓</span>' : '') + '</button>';
    };
    if (kind === 'scope') {
      title.textContent = '背什么';
      html += '<div class="sheet-section">卡片</div><div class="mode-row">';
      [['all', '全部'], ['star', '★ 重点'], ['core', '核心'], ['wrong', '忘记过']].forEach(function (m) {
        html += '<button class="mini-chip ' + (S.filter.mode === m[0] ? 'active' : '') +
          '" type="button" data-mode="' + m[0] + '">' + m[1] + '</button>';
      });
      html += '</div>';
      html += '<div class="sheet-section">范围</div>';
      html += opt('all', '全部模块', POOL.length + ' 张 · 覆盖 ' + MODULES.length + ' 个模块',
        S.filter.ch === 'all', 'data-kind="ch"');
      MODULES.forEach(function (m) {
        html += '<div class="sheet-group">';
        html += opt('mod:' + m.id, m.name, m.sub + ' · ' + m.count + ' 张 · 整组背',
          S.filter.ch === 'mod:' + m.id, 'data-kind="ch" data-group="1"');
        m.chs.forEach(function (cid) {
          var ch = CHBY[cid];
          if (!ch || !ch.count) return;
          html += opt(cid, ch.label + ' · ' + ch.short,
            ch.count + ' 张' + (ch.exam !== '通用' ? ' · ' + ch.exam : ''),
            S.filter.ch === cid, 'data-kind="ch"');
        });
        html += '</div>';
      });
    }
    body.innerHTML = html;
    var sh = $('#sheet'), mk = $('#sheetMask'), wasHidden = sh.hidden;
    clearTimeout(closeSheet._t);
    sh.classList.remove('closing'); mk.classList.remove('closing');
    sh.hidden = false; mk.hidden = false;
    // 只在从关闭态打开时重播入场；切换选项重新渲染内容时抽屉不抖
    if (wasHidden) { sh.style.animation = 'none'; void sh.offsetWidth; sh.style.animation = ''; }
    sh.setAttribute('data-kind', kind);
  }
  function closeSheet() {
    var sh = $('#sheet'), mk = $('#sheetMask');
    if (sh.hidden) return;
    sh.classList.add('closing'); mk.classList.add('closing');
    clearTimeout(closeSheet._t);
    closeSheet._t = setTimeout(function () {
      sh.hidden = true; mk.hidden = true;
      sh.classList.remove('closing'); mk.classList.remove('closing');
    }, REDUCE ? 0 : 200);
  }
  function toast(msg) {
    var t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.classList.remove('show'); }, 1900);
  }
  function globalsFromS() {
    var g = {};
    GLOBAL_KEYS.forEach(function (k) { g[k] = S[k]; });
    return g;
  }
  function buildBackupPayload() {
    var custom = (window.CustomDecks && window.CustomDecks.exportAll)
      ? window.CustomDecks.exportAll()
      : { decks: [], prompt: '', active: activeDeckId };
    return window.Backup.build({
      builtin: builtinLearnFromStore(),
      decks: custom.decks,
      prompt: custom.prompt,
      active: activeDeckId,
      globals: globalsFromS()
    });
  }
  function applyGlobals(g) {
    var d = fresh();
    g = g || {};
    S.streak = g.streak || 0;
    S.lastDay = g.lastDay || '';
    S.checkins = Array.isArray(g.checkins) ? g.checkins : d.checkins;
    if (Object.prototype.hasOwnProperty.call(g, 'breakAck')) S.breakAck = g.breakAck;
    S.streakSeenDay = typeof g.streakSeenDay === 'string' ? g.streakSeenDay : '';
    S.streakTapDay = typeof g.streakTapDay === 'string' ? g.streakTapDay : '';
    S.ui = Object.assign({}, d.ui, g.ui || {});
    if (typeof g.goal === 'number' && g.goal > 0) S.goal = g.goal;
    S.seenTip = g.seenTip || 0;
  }
  function restoreStores(prevKey, prevCustom) {
    try {
      if (prevKey == null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, prevKey);
    } catch (e) {}
    try {
      var ck = window.CustomDecks && window.CustomDecks.STORE_KEY;
      if (ck) {
        if (prevCustom == null) localStorage.removeItem(ck);
        else localStorage.setItem(ck, prevCustom);
      }
    } catch (e2) {}
  }
  function refreshAfterImport() {
    closeBreakPage();
    visitInPile = false;
    visitStartedAt = 0;
    sessionUndo = null;
    exitCross({ skipRebuild: true, keepUndo: true });
    sessionUndo = null;
    ensureToday();
    syncCheckin();
    applyStreakMarks();
    applyUi();
    switchBook(S.ui.book || 'library');
    syncSegs();
    save();
    renderAll();
    renderStats();
    syncStudySurface();
    maybeShowBreakPage();
  }
  function applyFullBackup(data) {
    sessionUndo = null;
    exitCross({ skipRebuild: true });
    var prevKey = null, prevCustom = null;
    try { prevKey = localStorage.getItem(KEY); } catch (e) {}
    try { prevCustom = localStorage.getItem(window.CustomDecks.STORE_KEY); } catch (e2) {}
    try {
      if (window.CustomDecks && window.CustomDecks.replaceAll) {
        window.CustomDecks.replaceAll({ decks: data.decks, prompt: data.prompt, active: data.active });
      }
      var base = fresh();
      var packed = window.Backup.copyLearn(data.builtin);
      Object.keys(packed).forEach(function (k) { base[k] = packed[k]; });
      var g = window.Backup.copyGlobals(data.globals);
      Object.keys(g).forEach(function (k) { base[k] = g[k]; });
      base.v = fresh().v;
      localStorage.setItem(KEY, JSON.stringify(base));
      var want = data.active;
      if (want && want !== BUILTIN_DECK && !(window.CustomDecks && window.CustomDecks.getDeck(want))) {
        want = BUILTIN_DECK;
      }
      switchToDeck(want || BUILTIN_DECK, { force: true, skipPersist: true });
      refreshAfterImport();
    } catch (e) {
      restoreStores(prevKey, prevCustom);
      throw e;
    }
  }
  function applyLegacyBackup(data) {
    sessionUndo = null;
    exitCross({ skipRebuild: true });
    var prevKey = null;
    try { prevKey = localStorage.getItem(KEY); } catch (e) {}
    try {
      var packed = window.Backup.copyLearn(data.builtin);
      if (isBuiltin()) {
        applyLearning(packed);
        applyGlobals(data.globals);
        save();
      } else {
        applyGlobals(data.globals);
        saveBuiltinLearning(packed);
        save();
      }
      switchToDeck(activeDeckId, { force: true, skipPersist: true });
      refreshAfterImport();
    } catch (e) {
      try {
        if (prevKey == null) localStorage.removeItem(KEY);
        else localStorage.setItem(KEY, prevKey);
      } catch (e2) {}
      throw e;
    }
  }
  function progressPayload() {
    return JSON.stringify(buildBackupPayload(), null, 2);
  }
  function copyText(text, ok, fail) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok).catch(function () { copyTextFallback(text, ok, fail); });
    } else copyTextFallback(text, ok, fail);
  }
  function copyTextFallback(text, ok, fail) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      var done = document.execCommand('copy');
      document.body.removeChild(ta);
      if (done) ok(); else fail();
    } catch (e) { fail(); }
  }
  function exportProgress() {
    save();
    var text = progressPayload();
    var name = '默识备份-' + dayKey() + '.json';
    var host = window.GaoshuHost;
    if (host && host.saveText) {
      window.__onBackupSaved = function (ok, msg) {
        if (ok) toast(msg || '备份已保存');
        else {
          copyText(text, function () {
            toast((msg || '没有保存') + '。已复制到剪贴板作为备用');
          }, function () {
            toast(msg || '没有保存');
          });
        }
      };
      try { host.saveText(name, 'application/json', text); return; }
      catch (e0) { /* 走下面的下载与剪贴板兜底 */ }
    }
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 3000);
    } catch (e) { /* App 内的 WebView 常常拦下载，后面用剪贴板兜底 */ }
    copyText(text, function () {
      toast('备份已复制到剪贴板。若系统弹出了下载，也可以保存那个文件');
    }, function () {
      toast('已尝试导出。若没有文件也没有复制成功，请再试一次');
    });
  }
  function applyImportedState(o) {
    var d = fresh();
    o = o || {};
    var importedAck = Object.prototype.hasOwnProperty.call(o, 'breakAck');
    o.p = o.p || {};
    o.q = o.q || [];
    o.round = o.round || d.round;
    o.today = Object.assign({}, d.today, o.today || {});
    o.streak = o.streak || 0;
    o.lastDay = o.lastDay || '';
    o.checkins = o.checkins || d.checkins;
    o.streakSeenDay = typeof o.streakSeenDay === 'string' ? o.streakSeenDay : '';
    o.streakTapDay = typeof o.streakTapDay === 'string' ? o.streakTapDay : '';
    o.filter = Object.assign({}, d.filter, o.filter || {});
    o.ui = Object.assign({}, d.ui, o.ui || {});
    if (typeof o.goal !== 'number' || o.goal <= 0) o.goal = d.goal;
    o.seenTip = o.seenTip || 0;
    o.hist = o.hist || [];
    o.v = d.v;
    var ok = function (id) { return !!BYID[id]; };
    o.q = (o.q || []).filter(ok);
    o.hist.forEach(function (h) { h.q = (h.q || []).filter(ok); });
    Object.keys(o.p).forEach(function (id) {
      if (!ok(id)) delete o.p[id];
    });
    o.p = Sch.migrateProgress(o.p);
    o.daily = o.daily || {};
    Viz.migrateDaily(o, o.today && o.today.day);
    var rev = Reviews.capList(o.reviews, o.reviewsCapped);
    o.reviews = rev.list;
    o.reviewsCapped = rev.capped;
    var ch = o.filter.ch;
    if (ch !== 'all' && !CHBY[ch] && !(ch.indexOf('mod:') === 0 && MBY[ch.slice(4)])) {
      o.filter.ch = 'all';
    }
    S = o;
    S.roundLog = Array.isArray(S.roundLog) ? S.roundLog : [];
    visitInPile = false;
    visitStartedAt = 0;
    closeBreakPage();
    ensureToday();
    syncCheckin();
    applyStreakMarks();
    S.breakAck = CI.adoptBreakAck(S.checkins, dayKey(), S.breakAck, { present: importedAck });
    save();
    applyUi();
    switchBook(S.ui.book || 'library');
    syncSegs();
    rebuildPlan({ keepHist: false });
    save();
    renderAll();
    renderStats();
    maybeShowBreakPage();
  }
  function parseBackupText(text) {
    if (!window.Backup) throw new Error('invalid-backup');
    var parsed = window.Backup.parse(text);
    if (!parsed.ok) {
      var err = new Error(parsed.error || 'invalid-backup');
      err.backupMessage = parsed.error;
      throw err;
    }
    return parsed;
  }
  function importOpen() {
    var mask = $('#importMask');
    var ta = $('#importText');
    if (!mask) return;
    if (ta) ta.value = '';
    mask.hidden = false;
    if (ta && ta.focus) ta.focus();
  }
  function importPanelOpen() {
    var mask = $('#importMask');
    return !!(mask && !mask.hidden);
  }
  function closeImport() {
    var mask = $('#importMask');
    if (mask) mask.hidden = true;
    var ta = $('#importText');
    if (ta) ta.value = '';
  }
  function commitImportText(text) {
    var parsed;
    try {
      parsed = parseBackupText(text);
    } catch (e) {
      toast((e && e.backupMessage) || '这不是有效的备份文件，本机数据未改动');
      return;
    }
    if (parsed.kind === 'full') {
      askConfirm('导入备份会覆盖本机现有的卡堆和进度，而且不能撤销。确定导入吗？', function () {
        try {
          applyFullBackup(parsed.data);
          closeImport();
          toast('备份已导入');
        } catch (err) {
          toast('导入失败，本机原有数据未改动');
        }
      });
      return;
    }
    if (parsed.kind === 'legacy') {
      askConfirm('这是旧版进度文件，只会覆盖内置卡堆进度和全局习惯，不会改自定义卡堆。确定导入吗？', function () {
        try {
          applyLegacyBackup(parsed.data);
          closeImport();
          toast('进度已导入');
        } catch (err) {
          toast('导入失败，本机原有数据未改动');
        }
      });
      return;
    }
    toast('这不是有效的备份文件，本机数据未改动');
  }
  function importProgressFile(file) {
    if (!file) return;
    var reader = new FileReader();
    reader.onload = function () {
      var ta = $('#importText');
      try {
        var raw = String(reader.result || '');
        parseBackupText(raw);
        if (!importPanelOpen()) importOpen();
        ta = $('#importText');
        if (ta) ta.value = raw;
        toast('已读入文件，确认后点导入');
      } catch (e) {
        toast((e && e.backupMessage) || '导入失败：文件无法识别，本机数据未改动');
      }
    };
    reader.readAsText(file, 'utf-8');
  }
  var confirmOnYes = null;
  function confirmOpen() {
    var mask = $('#confirmMask');
    return !!(mask && !mask.hidden);
  }
  function closeConfirm(ok) {
    var mask = $('#confirmMask');
    if (mask) mask.hidden = true;
    var cb = confirmOnYes;
    confirmOnYes = null;
    if (ok && typeof cb === 'function') cb();
  }
  function askConfirm(message, onYes) {
    var mask = $('#confirmMask');
    var msg = $('#confirmMsg');
    if (!mask || !msg) return;
    msg.textContent = message;
    confirmOnYes = onYes;
    mask.hidden = false;
    var yes = $('#confirmYes');
    if (yes && yes.focus) yes.focus();
  }
  function applyResetProgress() {
    if (!isBuiltin()) {
      var td = dayKey();
      S.p = {};
      S.q = [];
      S.relearn = {};
      S.round = { total: 0, done: 0 };
      S.today = { day: td, studied: 0, know: 0, forget: 0 };
      S.hist = [];
      S.roundLog = [];
      S.daily = {};
      S.reviews = [];
      S.reviewsCapped = false;
      S.filter = Object.assign({}, S.filter, { ch: 'all', mode: 'all' });
      S.mv = Sch.SCHED_VERSION;
      visitInPile = false;
      visitStartedAt = 0;
      save();
      buildQueue(false);
      applyUi();
      closeSheet();
      toast('本卡堆进度已清空');
      return;
    }
    S = SG.resetLearningState(S, dayKey());
    S.mv = Sch.SCHED_VERSION;   /* 别让下次载入又走一遍「版本变更重置」 */
    S.roundLog = [];
    visitInPile = false;
    visitStartedAt = 0;
    closeBreakPage();
    save();
    buildQueue(false);
    applyUi();
    closeSheet();
    toast('进度已清空');
  }
  function resetProgress() {
    if (!isBuiltin()) {
      var d = window.CustomDecks && window.CustomDecks.getDeck(activeDeckId);
      var name = (d && d.name) || '当前卡堆';
      askConfirm('确定清空「' + name + '」的学习进度？卡片还在，其他卡堆的进度不受影响。', applyResetProgress);
      return;
    }
    askConfirm('确定清空全部学习进度？此操作不可撤销。', applyResetProgress);
  }

  /* ---------------- 事件绑定 ---------------- */
  function switchTab(name) {
    $$('.view').forEach(function (v) { v.classList.toggle('active', v.id === 'view-' + name); });
    $$('.tab').forEach(function (t) { t.classList.toggle('active', t.getAttribute('data-tab') === name); });
    var shell = document.querySelector('.app-shell');
    if (shell) shell.classList.toggle('is-me', name === 'me');
    if (name === 'memory') {
      enterMemoryView();
      if (memoryStatsOpen()) renderStats();
    } else {
      if (shell) shell.classList.remove('is-memory');
      closeMemChartView({ immediate: true });
      stopMemSway(true);
      closeMemoryStats();
    }
    if (name === 'book') { renderLibrary(); renderGuide(); }
    if (name === 'me') { renderStats(); syncSegs(); }
    if (name === 'study') {
      rebuildPlan({ keepFirst: visitInPile ? S.q[0] : null, keepManual: visitInPile, soft: true, keepHist: true });
      renderFilters(); syncStudySurface(); updateProgress(); syncFace();
    }
  }
  function switchBook(seg) {
    if (!isBuiltin() && seg === 'guide') seg = 'library';
    S.ui.book = seg; save();
    $$('#bookSeg button').forEach(function (b) { b.classList.toggle('active', b.dataset.book === seg); });
    $('#pane-library').hidden = seg !== 'library';
    $('#pane-guide').hidden = seg !== 'guide';
  }
  $$('.tab').forEach(function (t) {
    t.addEventListener('click', function () { switchTab(t.getAttribute('data-tab')); });
  });
  $$('#bookSeg button').forEach(function (b) {
    b.addEventListener('click', function () { switchBook(b.dataset.book); });
  });

  $('#scopeBtn').addEventListener('click', function () { openSheet('scope'); });
  $('#sheetClose').addEventListener('click', closeSheet);
  $('#sheetMask').addEventListener('click', closeSheet);
  $('#sheetBody').addEventListener('click', function (e) {
    var o = e.target.closest('.sheet-opt, .mini-chip');
    if (!o) return;
    if (o.dataset.mode) {
      S.filter.mode = o.dataset.mode; save(); buildQueue(false, true); openSheet('scope'); return;
    }
    if (o.dataset.kind === 'ch') {
      S.filter.ch = o.dataset.val; save(); buildQueue(false, true); closeSheet(); return;
    }
  });

  $('#flipBtn').addEventListener('click', flip);
  $('#forgetBtn').addEventListener('click', function () { act('forget'); });
  $('#knowBtn').addEventListener('click', function () { act('know'); });
  $('#undoBtn').addEventListener('click', undo);
  $('#startBtn').addEventListener('click', function () { startSession(); });
  var dueAllBtn = $('#dueAllBtn');
  if (dueAllBtn) dueAllBtn.addEventListener('click', function () { startDueReview(); });
  var meDueAll = $('#meDueAll');
  if (meDueAll) meDueAll.addEventListener('click', function () { startDueReview(); });
  var breakStart = $('#breakStart');
  if (breakStart) breakStart.addEventListener('click', function (e) {
    e.preventDefault();
    closeBreakPage();
  });
  var pauseBtn = $('#pauseContinue');
  if (pauseBtn) pauseBtn.addEventListener('click', function () { startSession(); });
  $('#emptyAgain').addEventListener('click', function () {
    if (busy) return;
    busy = true;
    if (!(streakOn() && S.streakTapDay === dayKey())) emptySaid = false;
    clearEmptyMotion();
    if (inCross()) {
      if (!queueLen()) {
        exitCross();
        visitInPile = false;
        busy = false;
        save();
        renderAll();
        syncStudySurface();
        return;
      }
      var cr = SG.applyContinue(sessionToday(), S.goal, queueLen());
      if (!cr.count) {
        busy = false;
        showEmpty();
        toast('暂时没有可练的到期卡');
        return;
      }
      enterPile();
      cross.bonus = true;
      cross.cap = cr.today.cap;
      save();
      renderAll();
      toast('再背 ' + cr.count + ' 张到期卡');
      return;
    }
    /* 始终按当前到期+未学重排，不沿用可能已经混入本轮刚学卡的旧队列。 */
    rebuildPlan({ keepHist: true });
    if (!S.q.length) {
      busy = false;
      syncStudySurface();
      showEmpty();
      toast('暂时没有可练的到期或新卡');
      return;
    }
    var r = SG.applyContinue(S.today, S.goal, queueLen());
    if (!r.count) {
      busy = false;
      showEmpty();
      toast('暂时没有可练的到期或新卡');
      return;
    }
    enterPile();
    S.today = r.today;
    save();
    renderAll();
    var want = S.goal || 30;
    toast(r.count < want
      ? ('再背 ' + r.count + ' 张，目前可练不足 ' + want + ' 张')
      : ('再背 ' + r.count + ' 张'));
  });
  $('#emptyWrong').addEventListener('click', function () {
    if (busy || inCross()) return;
    busy = true;
    S.filter.mode = 'wrong';
    enterPile();
    save();
    emptySaid = false;
    clearEmptyMotion();
    buildQueue(false, true);
    renderFilters();
    toast('只练忘记过的卡片');
  });
  /* 本轮刚背过的卡：优先用 roundLog（含会了/忘了、见过几次，且不被 25 条撤销栈截断）。
     旧进度还没有 roundLog 时，退回 hist 里出现过的卡，不再用范围内未背的卡凑数。
     追问模块本身不写进度、不计入记忆模型。 */
  function collectRoundCards() {
    var ok = function (id) { return !!(BYID[id] && !BYID[id].grp); };
    var order = [], rec = {};
    var useLog = S.roundLog && S.roundLog.length;
    var src = useLog ? S.roundLog : (S.hist || []);
    src.forEach(function (e) {
      if (!e || !ok(e.id)) return;
      if (!rec[e.id]) {
        rec[e.id] = { id: e.id, n: 0, r: null };
        order.push(e.id);
      }
      rec[e.id].n += 1;
      if (useLog && (e.r === 0 || e.r === 1)) rec[e.id].r = e.r;
    });
    if (!useLog) {
      order.forEach(function (id) {
        var p = S.p && S.p[id];
        if (p && (p.r === 0 || p.r === 1)) rec[id].r = p.r;
      });
    }
    return order.map(function (id) {
      var c = BYID[id];
      return {
        id: c.id,
        q: c.q,
        a: c.a,
        t: c.t,
        label: c.label,
        sessionResult: rec[id].r === 1 ? 'know' : rec[id].r === 0 ? 'forget' : '',
        sessionSeen: rec[id].n
      };
    });
  }
  var socBtn = $('#emptySocratic');
  if (socBtn) socBtn.addEventListener('click', function () {
    if (busy || !window.Socratic) return;
    if (inCross()) { toast('跨套复习时，花之问请先回到单套学习'); return; }
    var picked = collectRoundCards();
    if (!picked.length) { toast('还没有可追问的卡片，先去背几张'); return; }
    window.Socratic.start(picked, $('#view-study').classList.contains('active') ? 'study' : 'study');
  });
  var castBtn = $('#emptyCastBtn');
  if (castBtn) {
    castBtn.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      revealEmptyMore();
    });
  }
  var castImg = $('#emptyState .empty-cast');
  if (castImg) {
    castImg.addEventListener('click', function () { revealEmptyMore(); });
  }

  /* 「我的」页：外观 / 顺序 / 目标 / 数据 */
  function syncSegs() {
    $$('#themeSeg button').forEach(function (b) { b.classList.toggle('active', b.dataset.theme === S.ui.theme); });
    $$('#fsSeg button').forEach(function (b) { b.classList.toggle('active', String(S.ui.fs) === b.dataset.fs); });
    $$('#orderSeg button').forEach(function (b) { b.classList.toggle('active', b.dataset.order === S.filter.order); });
    $$('#goalSeg button').forEach(function (b) { b.classList.toggle('active', String(S.goal) === b.dataset.goal); });
  }
  $('#themeSeg').addEventListener('click', function (e) {
    var b = e.target.closest('[data-theme]'); if (!b) return;
    S.ui.theme = b.dataset.theme; save(); applyUi(); syncSegs();
  });
  $('#fsSeg').addEventListener('click', function (e) {
    var b = e.target.closest('[data-fs]'); if (!b) return;
    S.ui.fs = parseFloat(b.dataset.fs); save(); applyUi(); syncSegs();
  });
  $('#orderSeg').addEventListener('click', function (e) {
    var b = e.target.closest('[data-order]'); if (!b) return;
    S.filter.order = b.dataset.order; save(); buildQueue(true, true); syncSegs(); toast('已重新组卷');
  });
  $('#goalSeg').addEventListener('click', function (e) {
    var b = e.target.closest('[data-goal]'); if (!b) return;
    S.goal = parseInt(b.dataset.goal, 10) || 30;
    S.today = SG.applyGoalChange(S.today);
    syncCheckin();
    applyStreakMarks();
    save();
    updateProgress();
    syncSegs();
    renderAll();
    toast('今日目标 ' + S.goal + ' 张');
  });
  var vizBlock = $('#vizBlock');
  if (vizBlock) {
    vizBlock.addEventListener('click', function (e) {
      /* 大图态详细图：点数据点出读数，不缩放也不缩回（与简图点选同一待遇） */
      var d = e.target.closest('[data-sd]');
      if (d && memTurnActive()) {
        var dtab = d.getAttribute('data-sd');
        var di = parseInt(d.getAttribute('data-sd-i') || d.getAttribute('data-i') || '', 10);
        var dkind = d.getAttribute('data-sd-kind') || (dtab === 'forget' ? 'series' : '');
        if (!isFinite(di)) return;
        if (sdSel && sdSel.tab === dtab && sdSel.i === di && sdSel.kind === dkind) sdSel = null;
        else sdSel = { tab: dtab, i: di, kind: dkind };
        renderVizDetail();
        memZoomSyncReadout();
        return;
      }
      var t = e.target.closest('[data-viz]');
      if (!t) return;
      var kind = t.getAttribute('data-viz');
      var i = parseInt(t.getAttribute('data-i'), 10);
      if (kind === 'forget') {
        vizSel.forget = vizSel.forget === i ? null : i;
        vizSel.forgetN = parseInt(t.getAttribute('data-n') || '1', 10) || 1;
        vizSel.forgetK = parseInt(t.getAttribute('data-k') || '0', 10) || 0;
      }
      else if (kind === 'stage') vizSel.stage = vizSel.stage === i ? null : i;
      else if (kind === 'week') vizSel.week = vizSel.week === i ? null : i;
      else return;
      renderViz();
      memZoomSyncReadout();
    });
  }
  var memStatsOpenBtn = $('#memStatsOpen');
  if (memStatsOpenBtn) memStatsOpenBtn.addEventListener('click', function () { openMemoryStats(); });

  /* 预览/调试接口：走原来的「点小图 → 转正放大」链路，不写入进度。 */
  window.StatsPage = {
    open: function (tab) {
      if (!memoryViewOpen()) {
        var m = document.querySelector('[data-tab="memory"]');
        if (m) m.click();
      }
      if (memoryStatsOpen()) closeMemoryStats();
      var map = { forget: 'forget', study: 'week', durable: 'stage' };
      if (tab && map[tab]) showMemoryChart(map[tab]);
      sdSel = null;
      renderVizDetail();
      openMemChartView();
      return true;
    },
    show: function (tab) { return window.StatsPage.open(tab); },
    period: function () { return true; },
    render: function () { renderVizDetail(); return true; }
  };

  var memStatsBack = $('#memStatsBack');
  if (memStatsBack) memStatsBack.addEventListener('click', function () { closeMemoryStats(); });
  var memorySeg = $('#memorySeg');
  if (memorySeg) {
    memorySeg.addEventListener('click', function (e) {
      var b = e.target.closest('[data-viz-tab]');
      if (!b) return;
      showMemoryChart(b.getAttribute('data-viz-tab'));
    });
  }
  var memHolo = $('#memoryHolo');
  if (memHolo) {
    /* 拖动/捏合/双击后的残余 click：capture 阶段拦截，避免误触点选或开图。
       手势只在停稳态存在，非停稳态的残留标志直接清掉，不吞正常点击。 */
    memHolo.addEventListener('click', function (e) {
      if (memZoom.suppressClick) {
        memZoom.suppressClick = false;
        if (memZoomSettled()) { e.preventDefault(); e.stopPropagation(); }
      }
    }, true);
    memHolo.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('.tab, .mem-seg, #memoryCal, #calGrid')) return;
      if (memoryChart === 'cal' || memoryStatsOpen()) return;
      /* 大图态已由全屏平面层承接，不再走 3D 转向。 */
      if (memChartViewOpen() || memZoomSettled()) return;
      openMemChartView();
    });
    memHolo.addEventListener('keydown', function (e) {
      if (memZoomSettled()) {
        if (e.key === '+' || e.key === '=') { e.preventDefault(); memZoomKeyFactor(1.25); return; }
        if (e.key === '-' || e.key === '_') { e.preventDefault(); memZoomKeyFactor(0.8); return; }
        if (e.key === '0') { e.preventDefault(); memZoomReset(true); return; }
      }
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      if (memoryChart === 'cal' || memoryStatsOpen()) return;
      openMemChartView();
    });
    memHolo.addEventListener('pointerdown', memZoomOnDown);
    memHolo.addEventListener('wheel', memZoomOnWheel, { passive: false });
  }
  window.addEventListener('pointermove', memZoomOnMove, false);
  window.addEventListener('pointerup', memZoomOnUp, false);
  window.addEventListener('pointercancel', memZoomOnCancel, false);
  var memChartViewBack = $('#memChartViewBack');
  if (memChartViewBack) memChartViewBack.addEventListener('click', function () { closeMemChartView(); });
  var memChartViewMask = $('#memChartViewMask');
  if (memChartViewMask) memChartViewMask.addEventListener('click', function () { closeMemChartView(); });
  var memTurnLayer = $('#memTurnLayer');
  if (memTurnLayer) memTurnLayer.addEventListener('click', function (e) {
    if (e.target === memTurnLayer) closeMemChartView();
  });
  /* 全屏平面图：系统返回、Escape、无字返回符，或轻点非曲线区关闭。拖动不关。 */
  document.addEventListener('click', function (e) {
    if (memFlat.suppressClick) {
      memFlat.suppressClick = false;
      return;
    }
    if (memChartViewOpen()) {
      var t2 = e.target;
      if (!t2 || !t2.closest) return;
      if (t2.closest('#memChartViewBack')) return;
      /* 坐标轴与曲线/柱本身算图的一部分，轻点不关；空白、网格、雾面可关。 */
      if (t2.closest('#memChartViewY, .viz-axis, .viz-forget-ref, .viz-forget-mine, .viz-forget-pt, .viz-forget-dot, .viz-bar, [data-viz]')) return;
      if (t2.closest('#memChartView')) closeMemChartView();
      return;
    }
    if (!memTurnActive() || memTurn.p < 0.85) return;
    if (memZoom.suppressClick || memZoom.movedPx > 9) {
      memZoom.suppressClick = false;
      return;
    }
    var t = e.target;
    if (!t || !t.closest) return;
    if (t.closest('#memoryHolo, #memorySeg, .tabbar, .mem-head, #memoryStats')) return;
    closeMemChartView();
  }, true);
  var memChartViewFrame = $('#memChartViewFrame');
  if (memChartViewFrame) {
    memChartViewFrame.addEventListener('click', function (e) {
      var node = e.target.closest('[data-viz]');
      if (!node) return;
      var kind = node.getAttribute('data-viz');
      var i = parseInt(node.getAttribute('data-i'), 10);
      if (kind === 'forget') {
        vizSel.forget = vizSel.forget === i ? null : i;
        vizSel.forgetN = parseInt(node.getAttribute('data-n') || '1', 10) || 1;
        vizSel.forgetK = parseInt(node.getAttribute('data-k') || '0', 10) || 0;
      }
      else if (kind === 'stage') vizSel.stage = vizSel.stage === i ? null : i;
      else if (kind === 'week') vizSel.week = vizSel.week === i ? null : i;
      else return;
      renderViz();
      renderMemChartView({ keepPan: true });
    });
  }
  var memChartScroller = $('#memChartViewScroller');
  if (memChartScroller) {
    memChartScroller.addEventListener('pointerdown', memFlatOnDown);
    memChartScroller.addEventListener('pointermove', memFlatOnMove);
    memChartScroller.addEventListener('pointerup', memFlatOnUp);
    memChartScroller.addEventListener('pointercancel', memFlatOnUp);
  }
  window.addEventListener('resize', function () {
    if (memChartViewOpen()) renderMemChartView({ keepPan: true });
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (memTurnActive() || memChartViewOpen()) closeMemChartView({ immediate: true });
      stopMemSway(true);
    }
    else if (memSwayAllowed()) startMemSway();
  });
  var calGrid = $('#calGrid');
  if (calGrid) {
    calGrid.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cal-day]');
      if (!b) return;
      calSel = b.getAttribute('data-cal-day');
      renderCalendar();
    });
  }
  var calPrev = $('#calPrev'), calNext = $('#calNext'), calToday = $('#calToday');
  if (calPrev) calPrev.addEventListener('click', function () {
    var ym = Checkin.shiftMonth(calYearMonth().year, calYearMonth().month, -1);
    setCalMonth(ym.year, ym.month);
  });
  if (calNext) calNext.addEventListener('click', function () {
    var ym = Checkin.shiftMonth(calYearMonth().year, calYearMonth().month, 1);
    setCalMonth(ym.year, ym.month);
  });
  if (calToday) calToday.addEventListener('click', function () {
    var ym = Checkin.parseYearMonth(dayKey());
    calSel = dayKey();
    setCalMonth(ym.year, ym.month);
  });
  $('#bootBtn').addEventListener('click', function () { bootPlay(); });
  var decksBtn = $('#decksBtn');
  if (decksBtn) decksBtn.addEventListener('click', function () {
    if (window.CustomDecks) window.CustomDecks.open();
  });
  var brandDeckBtn = $('#brandDeckBtn');
  if (brandDeckBtn) brandDeckBtn.addEventListener('click', function () {
    if (window.CustomDecks) window.CustomDecks.open();
  });
  var genCardsBtn = $('#genCardsBtn');
  if (genCardsBtn) genCardsBtn.addEventListener('click', function () {
    if (window.CustomDecks) window.CustomDecks.openGenerate();
  });
  var importCardsBtn = $('#importCardsBtn');
  if (importCardsBtn) importCardsBtn.addEventListener('click', function () {
    if (window.CustomDecks) window.CustomDecks.openImport();
  });
  $('#exportBtn').addEventListener('click', exportProgress);
  $('#importBtn').addEventListener('click', function () { importOpen(); });
  var importPick = $('#importPick');
  var importCancel = $('#importCancel');
  var importYes = $('#importYes');
  var importMask = $('#importMask');
  if (importPick) importPick.addEventListener('click', function (e) {
    e.preventDefault();
    $('#importFile').click();
  });
  if (importCancel) importCancel.addEventListener('click', function (e) { e.preventDefault(); closeImport(); });
  if (importYes) importYes.addEventListener('click', function (e) {
    e.preventDefault();
    var ta = $('#importText');
    commitImportText(ta ? ta.value : '');
  });
  if (importMask) importMask.addEventListener('click', function (e) {
    if (e.target === importMask) closeImport();
  });
  $('#importFile').addEventListener('change', function () {
    var f = this.files && this.files[0];
    this.value = '';
    importProgressFile(f);
  });
  $('#resetBtn').addEventListener('click', resetProgress);
  var confirmMask = $('#confirmMask');
  var confirmYes = $('#confirmYes');
  var confirmNo = $('#confirmNo');
  if (confirmYes) confirmYes.addEventListener('click', function (e) { e.preventDefault(); closeConfirm(true); });
  if (confirmNo) confirmNo.addEventListener('click', function (e) { e.preventDefault(); closeConfirm(false); });
  if (confirmMask) confirmMask.addEventListener('click', function (e) {
    if (e.target === confirmMask) closeConfirm(false);
  });

  var searchTimer = 0;
  $('#searchInput').addEventListener('input', function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(renderLibrary, 80);
  });
  $$('.mini-chip[data-lib]').forEach(function (b) {
    b.addEventListener('click', function () {
      $$('.mini-chip[data-lib]').forEach(function (x) { x.classList.remove('active'); });
      b.classList.add('active'); S.ui.lib = b.dataset.lib; save(); renderLibrary();
    });
  });
  $('#pane-guide').addEventListener('click', function (e) {
    var b = e.target.closest('.guide-ref');
    if (!b) return;
    var cid = b.dataset.ch;
    if (!CHBY[cid]) return;
    S.filter.ch = cid; save(); buildQueue(false, true);
    switchTab('study');
    toast('已切到 ' + CHBY[cid].label + ' · ' + CHBY[cid].short);
  });
  $('#libList').addEventListener('click', function (e) {
    var b = e.target.closest('[data-jump]');
    if (!b) return;
    var id = b.dataset.jump;
    if (!BYID[id]) return;
    rebuildPlan({ keepFirst: id, keepManual: true, keepHist: true, soft: false });
    enterPile();
    armContinueIfNeeded();
    save(); switchTab('study'); renderAll();
    toast('已从这张开始');
  });
  /* ---------------- 名词解释页（覆盖层，不改队列/进度） ---------------- */
  var glossStack = [];
  var glossFocus = null;
  var glossLibScroll = 0;
  var glossGuideScroll = 0;
  function glossaryPage() { return $('#glossaryPage'); }
  function glossaryOpen() {
    var p = glossaryPage();
    return !!(p && !p.hidden);
  }
  function fillGlossary(entry) {
    var title = $('#glossaryTitle');
    var body = $('#glossaryBody');
    if (!entry || !body) return;
    if (title) title.textContent = entry.title || '名词解释';
    var head = entry.kind === '定理' ? '叙述' : '定义';
    var html = entry.kind === '定理' ? '<div class="gloss-kind">定理</div>' : '';
    if (entry.definition) {
      html += '<section class="gloss-sec"><h2>' + esc(head) + '</h2><div class="gloss-body">' +
        renderRich(entry.definition, false) + '</div></section>';
    }
    if (entry.conditions) {
      html += '<section class="gloss-sec"><h2>成立条件</h2><div class="gloss-body">' +
        renderRich(entry.conditions, false) + '</div></section>';
    }
    if (entry.examples) {
      html += '<section class="gloss-sec"><h2>简单例子</h2><div class="gloss-body">' +
        renderRich(entry.examples, false) + '</div></section>';
    }
    if (entry.pitfall) {
      html += '<section class="gloss-sec"><h2>易错</h2><div class="gloss-body">' +
        renderRich(entry.pitfall, false) + '</div></section>';
    }
    var rel = entry.related || [];
    if (rel.length && window.Glossary) {
      var chips = rel.map(function (id) {
        var r = Glossary.get(id);
        if (!r) return '';
        return '<button type="button" class="gloss-rel" data-term="' + esc(r.id) + '">' + esc(r.title) + '</button>';
      }).join('');
      if (chips) html += '<section class="gloss-sec"><h2>相关</h2><div class="gloss-rels">' + chips + '</div></section>';
    }
    body.innerHTML = html;
    if (window.Glossary) Glossary.linkify(body);
    body.scrollTop = 0;
  }
  function snapshotGlossReturn() {
    glossFocus = document.activeElement;
    var lib = $('#libList');
    glossLibScroll = lib ? lib.scrollTop : 0;
    var gs = document.querySelector('.guide-scroll');
    glossGuideScroll = gs ? gs.scrollTop : 0;
  }
  function restoreGlossReturn() {
    var lib = $('#libList');
    if (lib) lib.scrollTop = glossLibScroll;
    var gs = document.querySelector('.guide-scroll');
    if (gs) gs.scrollTop = glossGuideScroll;
    if (glossFocus && typeof glossFocus.focus === 'function') {
      try { glossFocus.focus(); } catch (err) { /* 节点可能已卸下 */ }
    }
    glossFocus = null;
  }
  function openGlossary(id) {
    if (!isBuiltin()) return;
    if (!window.Glossary) return;
    var entry = Glossary.get(id);
    if (!entry) return;
    var page = glossaryPage();
    if (!page) return;
    if (!glossaryOpen()) snapshotGlossReturn();
    var idx = glossStack.indexOf(entry.id);
    if (idx >= 0) glossStack = glossStack.slice(0, idx + 1);
    else {
      if (glossStack.length >= 8) glossStack = glossStack.slice(glossStack.length - 7);
      glossStack.push(entry.id);
    }
    fillGlossary(entry);
    page.hidden = false;
    page.setAttribute('aria-hidden', 'false');
    var back = $('#glossaryBack');
    if (back) back.focus();
  }
  function closeGlossary() {
    if (!glossaryOpen()) return false;
    if (glossStack.length > 1) {
      glossStack.pop();
      var prev = window.Glossary && Glossary.get(glossStack[glossStack.length - 1]);
      if (prev) fillGlossary(prev);
      return true;
    }
    glossStack = [];
    var page = glossaryPage();
    if (page) {
      page.hidden = true;
      page.setAttribute('aria-hidden', 'true');
    }
    restoreGlossReturn();
    return true;
  }
  var gBack = $('#glossaryBack');
  if (gBack) gBack.addEventListener('click', function (e) {
    e.preventDefault();
    e.stopPropagation();
    closeGlossary();
  });
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest && e.target.closest('.term-link, .gloss-rel');
    if (!t) return;
    var id = t.getAttribute('data-term');
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    openGlossary(id);
  }, true);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && importPanelOpen()) { e.preventDefault(); closeImport(); return; }
    if (e.key === 'Escape' && confirmOpen()) { e.preventDefault(); closeConfirm(false); return; }
    if (e.key === 'Escape' && breakPageOpen()) { e.preventDefault(); closeBreakPage(); return; }
    if (e.key === 'Escape' && glossaryOpen()) { e.preventDefault(); closeGlossary(); return; }
    if (e.key === 'Escape' && memChartViewOpen()) { e.preventDefault(); closeMemChartView(); return; }
    if (e.key === 'Escape' && memoryStatsOpen()) { e.preventDefault(); closeMemoryStats(); return; }
    if (e.target && /INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.target && e.target.closest && e.target.closest('.term-link')) return;
    if (glossaryOpen()) return;
    if (!$('#view-study').classList.contains('active')) return;
    var k = e.key.toLowerCase();
    if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); flip(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); act('forget'); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); act('know'); }
    else if (k === 'z') undo();
  });

  /* ============================================================
     启动画面：安静的纸面，短时可点跳过。每次启动都播，不做 boot-once。
     ============================================================ */
  var bootTimers = [], bootEl = $('#boot');
  function bootClear() { bootTimers.forEach(clearTimeout); bootTimers = []; }
  function bootPlay() {
    var el = bootEl;
    if (!el) return;
    bootClear();
    el.style.display = '';
    el.classList.remove('gone', 'go');
    var fig = $('#bootCast', el);
    function finish() {
      if (!el || el.classList.contains('gone')) return;
      el.classList.add('gone');
      bootTimers.push(setTimeout(function () { el.style.display = 'none'; }, 420));
    }
    function start() {
      if (el.classList.contains('go')) return;
      el.classList.add('go');
      bootTimers.push(setTimeout(finish, 1680));
    }
    el.onpointerdown = finish;
    if (fig) {
      fig.onload = function () { start(); };
      fig.onerror = function () {
        fig.classList.add('cast-missing');
        fig.removeAttribute('src');
        start();
      };
      if (fig.getAttribute('src') !== 'img/manga/stand.png') fig.setAttribute('src', 'img/manga/stand.png');
      if (fig.complete && fig.naturalWidth) start();
      else if (fig.complete && !fig.naturalWidth) fig.onerror();
    }
    bootTimers.push(setTimeout(start, 80));
  }

  /* ---------------- 启动 ---------------- */
  if (window.CustomDecks) {
    window.CustomDecks.init({
      toast: toast,
      confirm: askConfirm,
      activeId: function () { return activeDeckId; },
      builtinCount: function () { return (DATA.cards || []).filter(function (c) { return !c.grp; }).length; },
      switchTo: function (id) { switchToDeck(id); },
      afterImport: function (id) {
        if (activeDeckId === id) switchToDeck(id, { force: true });
        else switchToDeck(id);
      },
      beforeDelete: function (id) {
        if (activeDeckId === id) switchToDeck(BUILTIN_DECK);
      },
      afterDelete: function (id) {
        if (activeDeckId === id) switchToDeck(BUILTIN_DECK, { skipPersist: true });
      },
      afterChange: function (id) {
        if (activeDeckId !== id) return;
        var deck = window.CustomDecks.getDeck(id);
        applyCustomIndex(deck);
        sanitizeState();
        rebuildPlan({
          keepHist: true,
          keepRoundLog: true,
          soft: true,
          keepFirst: studyPhase() === 'study' ? (S.q && S.q[0]) : null
        });
        renderAll();
        updateProgress();
      }
    });
  }

  var bootQ = location.search, bootForce = bootQ.indexOf('boot=1') >= 0;
  if (bootEl) {
    // 无障碍减少动效 / 自动化预览时不开场，省掉两秒等待
    if (!bootForce && (REDUCE || bootQ.indexOf('preview=1') >= 0)) bootEl.style.display = 'none';
    else bootPlay();
  }
  var wantDeck = window.CustomDecks && window.CustomDecks.peekActive();
  if (wantDeck && wantDeck !== BUILTIN_DECK && window.CustomDecks.getDeck(wantDeck)) {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
    switchToDeck(wantDeck, { skipPersist: true });
  } else {
    syncDeckChrome();
  }

  applyUi();
  ensureToday();
  syncCheckin();
  applyStreakMarks();
  switchBook(S.ui.book || 'library');
  syncSegs();
  S.p = Sch.migrateProgress(S.p || {});
  var stalePlan = Sch.isPlanFilter(S.filter) && (S.q || []).some(function (id) {
    return Sch.isWaiting(getP(id), Date.now());
  });
  rebuildPlan({ keepHist: !(stalePlan || staleQueue), keepRoundLog: true });
  S.breakAck = CI.adoptBreakAck(S.checkins, dayKey(), S.breakAck, { present: breakAckPresent });
  save();
  renderAll();
  syncStudySurface();
  maybeShowBreakPage();

  function onScheduleClock() {
    if (busy) return;
    ensureToday();
    if (inCross()) { syncDueEntry(); return; }
    var first = S.q && S.q[0];
    var before = (S.q || []).join();
    rebuildPlan({
      keepFirst: studyPhase() === 'study' ? first : null,
      keepManual: studyPhase() === 'study',
      soft: true,
      keepHist: true
    });
    if ((S.q || []).join() === before) return;
    save();
    if (studyPhase() === 'study' && S.q[0] === first) updateProgress();
    else { renderAll(); syncStudySurface(); }
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') onScheduleClock();
  });
  window.addEventListener('focus', onScheduleClock);
  setInterval(onScheduleClock, 20000);
  window.addEventListener('resize', function () {
    if (memTurnActive()) closeMemChartView({ immediate: true });
    if (memoryPageOpen()) scheduleMemoryBuddy();
  });

  /* 供追问层返回时切回来源 tab（模块在 app.js 之后无作用域访问，故挂到 window）。 */
  window.AppSwitchTab = switchTab;
  /* 追问层的按钮事件由模块 init 统一绑定，漏调会导致发送/设置/换一张全部失效。 */
  if (window.Socratic && window.Socratic.init) window.Socratic.init();

  // Android 返回键：先关追问 / 导入/确认 / 名词解释 / 抽屉 / 回到题目，最后才退出
  window.__androidBack = function () {
    if (window.Socratic && window.Socratic.isCfgOpen && window.Socratic.isCfgOpen()) {
      window.Socratic.closeCfg(); return true;
    }
    if (window.CustomDecks && window.CustomDecks.isOpen()) { window.CustomDecks.back(); return true; }
    if (window.Socratic && window.Socratic.isOpen()) { window.Socratic.close(); return true; }
    if (importPanelOpen()) { closeImport(); return true; }
    if (confirmOpen()) { closeConfirm(false); return true; }
    if (breakPageOpen()) { closeBreakPage(); return true; }
    if (glossaryOpen()) { closeGlossary(); return true; }
    if (memChartViewOpen()) { closeMemChartView(); return true; }
    if (memoryStatsOpen()) { closeMemoryStats(); return true; }
    if (!$('#sheet').hidden) { closeSheet(); return true; }
    if (!$('#view-study').classList.contains('active')) { switchTab('study'); return true; }
    var el = $('#deck .card[data-pos="0"]');
    if (el && el.classList.contains('flipped')) { flip(); return true; }
    return false;
  };
})();
