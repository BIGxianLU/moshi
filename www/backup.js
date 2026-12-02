/* 备份与恢复：格式校验、密钥剥离。不含花之问 / 生成卡片的 API 密钥。 */
(function (root) {
  'use strict';

  var FORMAT = 'gaoshu-backup';
  var VERSION = 1;
  var LEARN_KEYS = ['p', 'q', 'round', 'relearn', 'today', 'filter', 'hist', 'roundLog', 'daily', 'reviews', 'reviewsCapped', 'mv'];
  var GLOBAL_KEYS = ['streak', 'lastDay', 'checkins', 'breakAck', 'streakSeenDay', 'streakTapDay', 'ui', 'goal', 'seenTip', 'v'];

  function isPlain(o) {
    return !!o && typeof o === 'object' && !Array.isArray(o);
  }
  function copyLearn(pack) {
    pack = isPlain(pack) ? pack : {};
    var out = {};
    LEARN_KEYS.forEach(function (k) {
      if (typeof pack[k] !== 'undefined') out[k] = pack[k];
    });
    return out;
  }
  function copyGlobals(g) {
    g = isPlain(g) ? g : {};
    var out = {};
    GLOBAL_KEYS.forEach(function (k) {
      if (typeof g[k] !== 'undefined') out[k] = g[k];
    });
    return out;
  }
  function looksSecretKey(k) {
    var low = String(k || '').toLowerCase();
    if (low === 'apikey' || low === 'api_key' || low === 'secret' || low === 'token' || low === 'accesstoken' || low === 'access_token') return true;
    if (low.indexOf('apikey') >= 0 || low.indexOf('api_key') >= 0) return true;
    if (low.indexOf('secret') >= 0 || low.indexOf('access_token') >= 0) return true;
    return false;
  }
  function stripSecrets(obj, depth) {
    if (!obj || typeof obj !== 'object' || (depth || 0) > 8) return obj;
    if (Array.isArray(obj)) {
      obj.forEach(function (x) { stripSecrets(x, (depth || 0) + 1); });
      return obj;
    }
    Object.keys(obj).forEach(function (k) {
      if (looksSecretKey(k)) {
        delete obj[k];
        return;
      }
      stripSecrets(obj[k], (depth || 0) + 1);
    });
    return obj;
  }
  function validCard(c, i) {
    if (!isPlain(c)) return '第 ' + (i + 1) + ' 张卡格式不对';
    if (!c.id || typeof c.id !== 'string') return '第 ' + (i + 1) + ' 张卡缺少编号';
    if (typeof c.q !== 'string' || typeof c.a !== 'string') return '第 ' + (i + 1) + ' 张卡缺少题面或答案';
    return null;
  }
  function validLearn(pack, label) {
    if (pack == null) return null;
    if (!isPlain(pack)) return label + '的进度格式不对';
    if (pack.p != null && !isPlain(pack.p)) return label + '的进度表格式不对';
    if (pack.q != null && !Array.isArray(pack.q)) return label + '的队列格式不对';
    return null;
  }
  function validDeck(d) {
    if (!isPlain(d)) return '有一套自定义卡堆格式不对';
    if (!d.id || typeof d.id !== 'string') return '有一套自定义卡堆缺少编号';
    if (typeof d.name !== 'string') return '有一套自定义卡堆缺少名称';
    if (!Array.isArray(d.cards)) return '「' + d.name + '」缺少卡片列表';
    for (var j = 0; j < d.cards.length; j++) {
      var m = validCard(d.cards[j], j);
      if (m) return '「' + d.name + '」' + m;
    }
    return validLearn(d.learn, '「' + d.name + '」');
  }
  function build(src) {
    src = src || {};
    var data = {
      format: FORMAT,
      v: VERSION,
      exported: src.exported || new Date().toISOString(),
      builtin: copyLearn(src.builtin),
      decks: (src.decks || []).map(function (d) {
        return {
          id: d.id,
          name: d.name,
          created: d.created,
          updated: d.updated,
          cards: d.cards || [],
          learn: copyLearn(d.learn)
        };
      }),
      active: src.active || 'builtin',
      globals: copyGlobals(src.globals),
      prompt: typeof src.prompt === 'string' ? src.prompt : ''
    };
    stripSecrets(data, 0);
    return data;
  }
  function stringify(src) {
    return JSON.stringify(build(src), null, 2);
  }
  function parse(text) {
    if (text == null || String(text).trim() === '') {
      return { ok: false, error: '备份是空的' };
    }
    var o;
    try { o = JSON.parse(text); }
    catch (e) { return { ok: false, error: '这不是有效的 JSON 文件' }; }
    if (!isPlain(o)) return { ok: false, error: '备份格式不对' };
    if (o.format === FORMAT) {
      if (typeof o.v !== 'number') return { ok: false, error: '备份缺少版本号' };
      if (o.v !== VERSION) return { ok: false, error: '备份版本不被支持（v' + o.v + '）' };
      var le = validLearn(o.builtin, '内置卡堆');
      if (le) return { ok: false, error: le };
      if (o.decks != null && !Array.isArray(o.decks)) return { ok: false, error: '自定义卡堆列表格式不对' };
      var decks = o.decks || [];
      for (var i = 0; i < decks.length; i++) {
        var de = validDeck(decks[i]);
        if (de) return { ok: false, error: de };
      }
      if (o.globals != null && !isPlain(o.globals)) return { ok: false, error: '全局习惯格式不对' };
      return { ok: true, kind: 'full', data: build({
        exported: o.exported,
        builtin: o.builtin || {},
        decks: decks,
        active: o.active || 'builtin',
        globals: o.globals || {},
        prompt: o.prompt
      }) };
    }
    if (isPlain(o.p) && o.format !== FORMAT) {
      if (Array.isArray(o.cards) && !o.today && !o.goal && !o.streak && !o.checkins) {
        return { ok: false, error: '这是卡片文件，请用「导入卡片」' };
      }
      return {
        ok: true,
        kind: 'legacy',
        data: {
          format: FORMAT,
          v: VERSION,
          builtin: copyLearn(o),
          globals: copyGlobals(o),
          legacy: true
        }
      };
    }
    if (Array.isArray(o.cards)) {
      return { ok: false, error: '这是卡片文件，请用「导入卡片」' };
    }
    return { ok: false, error: '这不是默识的备份文件' };
  }

  var api = {
    FORMAT: FORMAT,
    VERSION: VERSION,
    LEARN_KEYS: LEARN_KEYS,
    GLOBAL_KEYS: GLOBAL_KEYS,
    build: build,
    stringify: stringify,
    parse: parse,
    copyLearn: copyLearn,
    copyGlobals: copyGlobals,
    stripSecrets: stripSecrets
  };
  if (typeof root !== 'undefined') root.Backup = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
