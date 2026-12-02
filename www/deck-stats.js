/* 只读：把各卡堆的今日/到期/掌握等汇总在一起。不改存储，不把不同卡堆的 p 写到一处。 */
(function (root) {
  'use strict';

  function num(v) {
    v = Number(v);
    return isFinite(v) ? v : 0;
  }
  function todayPart(today, nowDay) {
    if (!today || today.day !== nowDay) return { studied: 0, know: 0, forget: 0 };
    return {
      studied: Math.max(0, Math.floor(num(today.studied))),
      know: Math.max(0, Math.floor(num(today.know))),
      forget: Math.max(0, Math.floor(num(today.forget)))
    };
  }
  function poolOf(cards) {
    return (cards || []).filter(function (c) { return c && !c.grp; });
  }
  function one(opts) {
    opts = opts || {};
    var Sch = opts.Schedule || root.Schedule;
    var masteredBox = opts.masteredBox || (Sch && Sch.MASTERED_BOX) || 5;
    var cards = poolOf(opts.cards);
    var learn = opts.learn || {};
    var p = learn.p || {};
    var now = typeof opts.now === 'number' ? opts.now : Date.now();
    var nowDay = opts.nowDay;
    var t = todayPart(learn.today, nowDay);
    var mastered = 0, weak = 0;
    cards.forEach(function (c) {
      var pr = (Sch && Sch.normalizeP) ? Sch.normalizeP(p[c.id]) : (p[c.id] || {});
      if (pr && pr.b >= masteredBox) mastered++;
      else if (pr && pr.s > 0) weak++;
    });
    var sum = (Sch && Sch.summaryOf) ? Sch.summaryOf(cards, p, now) : { due: 0, neu: 0, waiting: 0 };
    var nextAt = (Sch && Sch.nextReviewAt) ? Sch.nextReviewAt(cards, p, now) : 0;
    var daily = learn.daily || {};
    /* 只在副本上把 today 补进 daily，便于按日加总；不写回存储。 */
    if (root.StatsViz && root.StatsViz.ingestToday) {
      var copy = { daily: {}, today: learn.today };
      Object.keys(daily).forEach(function (k) { copy.daily[k] = daily[k]; });
      root.StatsViz.ingestToday(copy);
      daily = copy.daily;
    }
    return {
      id: opts.id,
      name: opts.name,
      studied: t.studied,
      know: t.know,
      forget: t.forget,
      due: sum.due || 0,
      neu: sum.neu || 0,
      mastered: mastered,
      weak: weak,
      total: cards.length,
      nextAt: nextAt || 0,
      daily: daily,
      cards: cards,
      progress: p
    };
  }
  function sum(rows) {
    var tot = {
      studied: 0, know: 0, forget: 0, due: 0, neu: 0,
      mastered: 0, weak: 0, total: 0, nextAt: 0,
      decks: rows || [],
      multi: (rows || []).length >= 2
    };
    (rows || []).forEach(function (d) {
      tot.studied += d.studied || 0;
      tot.know += d.know || 0;
      tot.forget += d.forget || 0;
      tot.due += d.due || 0;
      tot.neu += d.neu || 0;
      tot.mastered += d.mastered || 0;
      tot.weak += d.weak || 0;
      tot.total += d.total || 0;
      if (d.nextAt && (!tot.nextAt || d.nextAt < tot.nextAt)) tot.nextAt = d.nextAt;
    });
    return tot;
  }
  function mergeDaily(rows) {
    var out = {};
    (rows || []).forEach(function (d) {
      var map = d.daily || {};
      Object.keys(map).forEach(function (k) {
        var rec = map[k] || {};
        if (!out[k]) out[k] = { know: 0, forget: 0 };
        out[k].know += Math.max(0, Math.floor(num(rec.know)));
        out[k].forget += Math.max(0, Math.floor(num(rec.forget)));
      });
    });
    return out;
  }
  function mergeProgress(rows) {
    var cards = [], progress = {};
    (rows || []).forEach(function (d) {
      (d.cards || []).forEach(function (c) { cards.push(c); });
      var p = d.progress || {};
      Object.keys(p).forEach(function (id) { progress[id] = p[id]; });
    });
    return { cards: cards, progress: progress };
  }

  var api = {
    todayPart: todayPart,
    poolOf: poolOf,
    one: one,
    sum: sum,
    mergeDaily: mergeDaily,
    mergeProgress: mergeProgress
  };
  root.DeckStats = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
