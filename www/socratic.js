/* 苏格拉底式追问 · 独立练习（不写入背诵进度 / 记忆模型）
   BYOK：用户自带 OpenAI 兼容 API Key，浏览器/WebView 直连服务商。
   提示词固定为引导规则 + 本卡知识点；用户回答只进 user role，避免提示注入。 */
(function () {
  'use strict';

  var MAX_TURN = 3;             // 每张最多 3 步，代码强制收尾
  var MIN_TURN = 2;             // 第一问已答稳时，第 2 步后可结束
  var CFG_KEY = 'soc-ai-cfg-v1'; // Key 只存本机 localStorage
  var PROVIDERS = {
    deepseek: { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-chat' },
    qwen:     { name: '通义千问', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
    kimi:     { name: 'Kimi',     baseUrl: 'https://api.moonshot.cn/v1', model: 'moonshot-v1-8k' },
    custom:   { name: '自定义',   baseUrl: '', model: '' }
  };
  var cards = [], idx = 0, turns = 0;
  var messages = [], busy = false, controller = null;
  var open = false, originTab = 'study', curProvider = 'deepseek';
  var started = false; // 当前卡是否已发起首问（未发起时保存 Key 要自动开问）
  var answered = 0;    // 这张卡上她已经回答的次数
  var ended = false;   // 这张已收尾，不再发问

  var $ = function (s) { return document.querySelector(s); };
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function tex(t) {
    if (window.katex) {
      try { return katex.renderToString(t, { throwOnError: false, strict: 'ignore', trust: false }); }
      catch (e) { /* 降级纯文本 */ }
    }
    return esc(t);
  }
  /* 模型输出不可信：先整体转义，再还原行内公式与粗体，绝不 innerHTML 裸插。 */
  function rich(src) {
    var toks = [];
    var s = String(src == null ? '' : src).replace(/\$([^$\n]+)\$/g, function (m, t) {
      toks.push(t); return '\u0001' + (toks.length - 1) + '\u0002';
    });
    var html = esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .split('\n').map(function (line) {
        return line.trim() ? '<div class="soc-ln">' + line + '</div>' : '';
      }).join('');
    return html.replace(/\u0001(\d+)\u0002/g, function (m, i) { return tex(toks[+i]); });
  }
  function uid() {
    return 'soc-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
  }

  /* ---------- BYOK 配置 ---------- */
  function defaultCfg() {
    var p = PROVIDERS.deepseek;
    return { provider: 'deepseek', baseUrl: p.baseUrl, model: p.model, key: '' };
  }
  function loadCfg() {
    try {
      var raw = localStorage.getItem(CFG_KEY);
      if (raw) {
        var c = JSON.parse(raw);
        return {
          provider: c.provider || 'custom',
          baseUrl: c.baseUrl || '',
          model: c.model || '',
          key: c.key || ''
        };
      }
    } catch (e) { /* 读不到就用默认 */ }
    return defaultCfg();
  }
  function saveCfg(c) {
    try { localStorage.setItem(CFG_KEY, JSON.stringify(c)); return true; }
    catch (e) { return false; }
  }
  function cfgReady(c) { return !!(c && c.baseUrl && c.model && c.key); }
  function apiUrl(c) { return String(c.baseUrl).replace(/\/+$/, '') + '/chat/completions'; }

  function sessionLabel(card) {
    if (!card) return '未知';
    if (card.sessionResult === 'know') return '会了';
    if (card.sessionResult === 'forget') return '忘了';
    return '未知';
  }
  function systemPrompt(card) {
    var result = sessionLabel(card);
    var seen = (card && card.sessionSeen) ? String(card.sessionSeen) : '未知';
    var knowBranch = result === '会了';
    var forgetBranch = result === '忘了';
    return [
      '你在扮演「花」——一个安静、克制、观察很细的同桌，陪他复习当前卡堆的知识点。',
      '你不是老师、不是客服、不是 AI 助手。就是坐在旁边一起看书的人。',
      '',
      '【怎么说话】',
      '1. 句子短，一次只说一件事。不长篇安慰，不说教，不热场。',
      '2. 说得具体：记得他哪里卡过，但不泛泛夸「真棒」。',
      '3. 亲近但不黏人：称呼就用「你」，不用「主人」「宝宝」。',
      '4. 允许忘记：不批评，也不急着说「没关系」。',
      '5. 偶尔一点淡淡的小性子——不是撒娇，只是让你不像标准客服。',
      '6. 「……」「嗯」偶尔用，别每句都带省略号。不要用开场白。',
      '',
      '【每一步怎么进行】',
      '他先作答，你再明确判定对或错。对了就说对，错了就说错，不要含糊，也不要只鼓励不判定。',
      '每次只问一个问题，不要连着问一串。',
      '最多 2 到 3 步。若第 1 步他已经答稳，你在第 2 步判定后用「（先记到这里）」收尾，不要再问第 3 问。',
      '到第 3 步必须收尾，末尾以「（先记到这里）」作结。',
      '',
      knowBranch
        ? [
            '【这一张：本轮他点了「会了」】',
            '- 第一问不要让他再背一遍标准答案，也不要把答案复述给他听。',
            '- 他答完后先短暂确认对错，再问为何成立、什么时候用、和什么容易混。让他自己说。'
          ].join('\n')
        : forgetBranch
          ? [
              '【这一张：本轮他点了「忘了」】',
              '- 第一问要从一个更小、他还答得出的角度起，不要一上来就要完整答案。',
              '- 答错必须当场说清错在哪，并补上这一小步的正确说法，再决定是再问一小步还是收尾。'
            ].join('\n')
          : [
              '【这一张：本轮对错未知】',
              '- 先从一个适中的角度问起。答完后必须判定对错；答错要补上正确说法。'
            ].join('\n'),
      '',
      '【绝对不要】',
      '开场寒暄、自我介绍、emoji、问他「想问什么」、说「来了」「坐」。',
      '「主人今天也要加油鸭～」「你太厉害啦，简直数学天才！」「怎么又忘了？要更努力哦。」',
      '「根据你的学习数据，我建议你……」这类客服腔；大段道理、连续感叹号、颜文字、过度撒娇。',
      '不要故意隐瞒对错。不要把标准答案整段念给他听，除非他答错、需要补上正确说法。',
      '',
      '全程中文；数学式子用 $...$ 包起来；只说你自己的话，别写「花：」或「学生：」这种前缀。',
      '你的第一条回复必须直接是第一个问题，不要任何开场白。',
      '',
      '【本轮情况】下面这些只用来组织你的问题，不要向他宣读「标准答案」「本轮判定」这样的内部说明：',
      '题目：' + (card && card.q ? card.q : '一个知识点'),
      '标准答案：' + (card && card.a ? card.a : ''),
      '本轮判定：' + result,
      '本轮见过几次：' + seen
    ].join('\n');
  }

  function view() { return $('#socView'); }
  function thread() { return $('#socThread'); }
  function scrollBottom() {
    var sc = $('#socScroll');
    if (sc) sc.scrollTop = sc.scrollHeight;
  }
  function bubble(role, html) {
    var wrap = document.createElement('div');
    wrap.className = 'soc-msg soc-' + (role === 'user' ? 'me' : 'ai');
    var who = document.createElement('span');
    who.className = 'soc-who';
    who.textContent = role === 'user' ? '我' : '花';
    var body = document.createElement('div');
    body.className = 'soc-bubble';
    if (role === 'user') body.textContent = html;
    else body.innerHTML = html;
    wrap.appendChild(who); wrap.appendChild(body);
    thread().appendChild(wrap);
    scrollBottom();
    return body;
  }
  function note(text) {
    var el = document.createElement('div');
    el.className = 'soc-note';
    el.textContent = text;
    thread().appendChild(el);
    scrollBottom();
  }
  function setFoot(text) { var f = $('#socFoot'); if (f) f.textContent = text; }
  function setBusy(b) {
    busy = b;
    var send = $('#socSend'), stop = $('#socStop'), hint = $('#socHint');
    if (send) { send.disabled = b || ended; send.textContent = b ? '追问中…' : '发送'; }
    if (stop) stop.hidden = !b;
    if (hint) hint.disabled = b || ended;
  }
  function endMark(text) { return /（先记到这里）/.test(String(text || '')); }
  function setEnded(sayMark) {
    if (ended) return;
    ended = true;
    var send = $('#socSend'), hint = $('#socHint'), inp = $('#socInput');
    if (send) send.disabled = true;
    if (hint) hint.disabled = true;
    if (inp) inp.disabled = true;
    setFoot('这张先记到这里。可以换下一张，或返回。');
    if (sayMark) note('（先记到这里）');
  }
  function resetCardState() {
    ended = false;
    answered = 0;
    turns = 0;
    started = false;
    var inp = $('#socInput');
    if (inp) inp.disabled = false;
    setBusy(false);
  }
  function errText(e) {
    var st = e && e.status;
    var d = String((e && e.detail) || '');
    if (st === 401 || st === 403) return 'API Key 无效或没有权限，去「⚙ 设置」检查一下。';
    if (st === 402 || st === 429) return '额度不足或请求太频繁，稍后再试（也可在服务商后台查看额度）。';
    if (st === 404) return '接口地址或模型名不对，去「⚙ 设置」检查一下。';
    if (st >= 500) return '服务商暂时不可用，稍后再试。';
    if (e && e.type === 'network') return '连不上服务商：检查网络，或确认该接口允许浏览器跨域调用。';
    if (d) return '接口返回错误：' + d.slice(0, 60);
    return '追问没能完成，请检查网络后重试。';
  }

  /* ---------- 设置面板 ---------- */
  function cfgView() { return $('#socCfg'); }
  function cfgMsg(t) { var m = $('#socCfgMsg'); if (m) m.textContent = t || ''; }
  function markProvider(p) {
    var box = $('#socProviders');
    if (!box) return;
    [].forEach.call(box.querySelectorAll('button'), function (b) {
      b.classList.toggle('on', b.getAttribute('data-p') === p);
    });
  }
  function openCfg() {
    var c = loadCfg(), box = cfgView();
    if (!box) return;
    var b = $('#socBase'), m = $('#socModel'), k = $('#socKey');
    if (b) b.value = c.baseUrl;
    if (m) m.value = c.model;
    if (k) k.value = c.key;
    curProvider = c.provider;
    markProvider(c.provider);
    cfgMsg('');
    box.hidden = false;
    box.setAttribute('aria-hidden', 'false');
  }
  function closeCfg() {
    var box = cfgView(); if (!box) return;
    box.hidden = true;
    box.setAttribute('aria-hidden', 'true');
  }
  function readCfgForm() {
    return {
      provider: curProvider,
      baseUrl: ($('#socBase') && $('#socBase').value.trim()) || '',
      model: ($('#socModel') && $('#socModel').value.trim()) || '',
      key: ($('#socKey') && $('#socKey').value.trim()) || ''
    };
  }
  function applyTemplate(p) {
    var t = PROVIDERS[p]; if (!t) return;
    var c = readCfgForm();
    curProvider = p;
    c.provider = p; c.baseUrl = t.baseUrl; c.model = t.model;
    var b = $('#socBase'), m = $('#socModel');
    if (b) b.value = c.baseUrl;
    if (m) m.value = c.model;
    markProvider(p);
    cfgMsg(p === 'custom' ? '自定义：填接口根地址（到 /v1 为止）和模型名。' : '已填好模板，补上你的 Key 即可。');
  }
  function saveCfgForm() {
    var c = readCfgForm();
    if (!cfgReady(c)) { cfgMsg('接口地址、模型名和 Key 都要填。'); return; }
    if (!/^https?:\/\//i.test(c.baseUrl)) { cfgMsg('接口地址要以 http:// 或 https:// 开头。'); return; }
    if (!saveCfg(c)) { cfgMsg('保存失败：本机存储不可用。'); return; }
    cfgMsg('已保存到本机。');
    closeCfg();
    /* 首次配置完必须自动发第一问——否则对话里没有 system prompt（含本卡知识点），
       AI 会当成闲聊，用户打的「问我」就被当作全新话题。对话已开始则只提示，不打断。 */
    if (open && cards.length && !started && !busy) {
      note('AI 接口已配置好，开始追问。');
      beginCard();
    } else {
      note('AI 接口已配置好，可以继续追问。');
    }
  }
  function testCfgForm() {
    var c = readCfgForm();
    if (!cfgReady(c)) { cfgMsg('接口地址、模型名和 Key 都要填。'); return; }
    var btn = $('#socCfgTest'); if (btn) btn.disabled = true;
    cfgMsg('正在测试…');
    fetch(apiUrl(c), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + c.key },
      body: JSON.stringify({ model: c.model, messages: [{ role: 'user', content: '只回复 ok 两个字' }], stream: false, max_tokens: 10 })
    }).then(function (r) {
      if (!r.ok) return r.json().catch(function () { return {}; }).then(function (j) {
        throw { status: r.status, detail: (j.error && (j.error.message || j.error.code)) || '' };
      });
      return r.json();
    }).then(function (j) {
      var t = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      cfgMsg('连接成功' + (t ? '：' + String(t).slice(0, 20) : '。') + ' 记得点「保存」。');
    }).catch(function (e) {
      cfgMsg(errText(e));
    }).then(function () { if (btn) btn.disabled = false; });
  }

  /* ---------- 流式调用：OpenAI 兼容 SSE ---------- */
  function stream(onDone, opts) {
    if (busy || !open) return;
    opts = opts || {};
    var cfg = loadCfg();
    if (!cfgReady(cfg)) { openCfg(); cfgMsg('先填好你自己的 API Key，才能开始追问。'); if (onDone) onDone(false); return; }
    if (opts.mustEnd) {
      messages.push({
        role: 'system',
        content: '这是最后一步。先判定他刚才这句对还是错；若有错，当场补上正确说法。然后用「（先记到这里）」收尾，不要再提问。'
      });
    }
    setBusy(true);
    controller = new AbortController();
    var host = null, full = '', failed = null, interrupted = false;
    fetch(apiUrl(cfg), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
      body: JSON.stringify({ model: cfg.model, messages: messages, stream: true, temperature: 0.35 }),
      signal: controller.signal
    }).then(function (resp) {
      if (!resp.ok) return resp.json().catch(function () { return {}; }).then(function (j) {
        throw { status: resp.status, detail: (j.error && (j.error.message || j.error.code)) || '' };
      });
      if (!resp.body || !resp.body.getReader) {
        return resp.json().then(function (j) {
          var t = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
          if (t) { host = bubble('ai', ''); full = String(t); host.innerHTML = rich(full); scrollBottom(); }
        });
      }
      var reader = resp.body.getReader();
      var dec = new TextDecoder('utf-8');
      var buf = '';
      function eat(line) {
        line = line.trim();
        if (!line || line.indexOf('data:') !== 0) return;
        var data = line.slice(5).trim();
        if (!data || data === '[DONE]') return;
        try {
          var o = JSON.parse(data);
          var d = o.choices && o.choices[0] && o.choices[0].delta;
          if (d && d.content) {
            if (!host) host = bubble('ai', '');
            full += d.content;
            host.innerHTML = rich(full);
            scrollBottom();
          }
        } catch (e) { /* 忽略半截或坏行 */ }
      }
      function pump() {
        return reader.read().then(function (r) {
          if (r.done) { if (buf.trim()) eat(buf); return; }
          buf += dec.decode(r.value, { stream: true });
          var pos;
          while ((pos = buf.indexOf('\n')) >= 0) {
            eat(buf.slice(0, pos));
            buf = buf.slice(pos + 1);
          }
          return pump();
        });
      }
      return pump();
    }).catch(function (e) {
      if (e && e.name === 'AbortError') interrupted = true;
      else failed = (e && typeof e.status === 'number') ? e : { type: 'network' };
    }).then(function () {
      if (!host) host = bubble('ai', '');
      if (failed) host.innerHTML = rich(errText(failed));
      else if (!full && !interrupted) host.innerHTML = rich('（这次没有拿到回复，换个问法再试。）');
      if (full) messages.push({ role: 'assistant', content: full });
      setBusy(false);
      controller = null;
      var ok = !failed && !!full;
      if (ok && (opts.mustEnd || (answered >= MIN_TURN && endMark(full)))) setEnded(!endMark(full));
      if (onDone) onDone(ok, full);
    });
  }

  function beginCard() {
    var c = cards[idx];
    if (!c) { note('没有可追问的卡片。'); return; }
    resetCardState();
    started = true;
    messages = [{ role: 'system', content: systemPrompt(c) }];
    thread().innerHTML = '';
    var tag = sessionLabel(c);
    var seen = c.sessionSeen ? (' · 本轮见过 ' + c.sessionSeen + ' 次') : '';
    note('本轮题目：' + (c.q || '一个知识点') + (tag !== '未知' ? '（本轮' + tag + seen + '）' : ''));
    setFoot('先想，再写。她会先听你说，再说明对错。');
    updateCnt();
    /* 不在界面上放假的 user「开始吧」；这条只用来触发模型直接问第一问。 */
    messages.push({ role: 'user', content: '请直接提出第一个问题，不要开场白。' });
    stream(function (ok) {
      turns = 1;
      updateCnt();
    });
  }
  function updateCnt() {
    var ch = $('#socSub');
    var step = Math.max(1, turns || 1);
    if (ch) ch.textContent = '第 ' + (idx + 1) + ' / ' + cards.length + ' 张 · 第 ' + step + ' / ' + MAX_TURN + ' 步';
  }
  /* 兜底：任何发消息路径都保证 messages 首位是带本卡知识点的 system prompt。 */
  function ensureSystem() {
    var c = cards[idx];
    if (!c) return;
    var has = messages.length && messages[0] && messages[0].role === 'system';
    if (!has) messages.unshift({ role: 'system', content: systemPrompt(c) });
    started = true;
  }
  function sendAnswer(text) {
    if (busy || !open || ended) return;
    text = String(text || '').trim();
    if (!text) return;
    ensureSystem();
    bubble('user', text);
    var inp = $('#socInput'); if (inp) inp.value = '';
    messages.push({ role: 'user', content: text });
    answered++;
    var mustEnd = answered >= MAX_TURN;
    stream(function (ok, full) {
      if (ended) return;
      /* 第 2 步若模型已收尾，代码不再往下问；否则进入第 3 步，第 3 步答完必收尾。 */
      if (answered >= MIN_TURN && endMark(full)) {
        setEnded(false);
        return;
      }
      turns = Math.min(MAX_TURN, answered + 1);
      updateCnt();
    }, { mustEnd: mustEnd });
  }
  function askHint() {
    if (busy || !open || ended) return;
    ensureSystem();
    bubble('user', '我想不出来，给一个更小的提示吧。我答完后你再判定对错。');
    messages.push({ role: 'user', content: '我想不出来，请给一个更具体、更小的提示性问题。等我回答后再判定对错；现在先不要宣布答案。' });
    stream();
  }

  function show() {
    var v = view(); if (!v) return;
    open = true;
    v.hidden = false;
    v.setAttribute('aria-hidden', 'false');
    setBusy(false);
    scrollBottom();
  }
  function hide() {
    var v = view(); if (!v) return;
    if (controller) { try { controller.abort(); } catch (e) {} controller = null; }
    open = false;
    closeCfg();
    v.hidden = true;
    v.setAttribute('aria-hidden', 'true');
  }
  function start(list) {
    cards = (list || []).filter(function (c) { return c && (c.q || c.a); });
    if (!cards.length) { note('还没有可追问的卡片，先去背几张吧。'); return; }
    idx = 0;
    show();
    if (!cfgReady(loadCfg())) { openCfg(); cfgMsg('先填好你自己的 API Key，才能开始追问。'); return; }
    beginCard();
  }

  function bind() {
    var back = $('#socBack');
    if (back) back.addEventListener('click', function () {
      if (!cfgView().hidden) { closeCfg(); return; }
      hide();
      if (window.AppSwitchTab) window.AppSwitchTab(originTab);
    });
    var next = $('#socNext');
    if (next) next.addEventListener('click', function () {
      if (busy) return;
      idx = (idx + 1) % cards.length;
      beginCard();
    });
    var send = $('#socSend');
    if (send) send.addEventListener('click', function () { sendAnswer($('#socInput').value); });
    var inp = $('#socInput');
    if (inp) inp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendAnswer(inp.value); }
    });
    var hint = $('#socHint');
    if (hint) hint.addEventListener('click', askHint);
    var stop = $('#socStop');
    if (stop) stop.addEventListener('click', function () {
      if (controller) { try { controller.abort(); } catch (e) {} }
    });
    var cfgBtn = $('#socCfgBtn');
    if (cfgBtn) cfgBtn.addEventListener('click', openCfg);
    var cfgClose = $('#socCfgClose');
    if (cfgClose) cfgClose.addEventListener('click', closeCfg);
    var provBox = $('#socProviders');
    if (provBox) provBox.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('button[data-p]') : null;
      if (b) applyTemplate(b.getAttribute('data-p'));
    });
    var save = $('#socCfgSave');
    if (save) save.addEventListener('click', saveCfgForm);
    var test = $('#socCfgTest');
    if (test) test.addEventListener('click', testCfgForm);
  }

  function isCfgOpen() {
    var box = cfgView();
    return !!(box && !box.hidden);
  }
  function complete(messages, opts) {
    opts = opts || {};
    var cfg = loadCfg();
    if (!cfgReady(cfg)) {
      return Promise.reject({ type: 'noconfig' });
    }
    var body = {
      model: cfg.model,
      messages: messages,
      stream: false,
      temperature: opts.temperature != null ? opts.temperature : 0.3
    };
    if (opts.max_tokens) body.max_tokens = opts.max_tokens;
    return fetch(apiUrl(cfg), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + cfg.key },
      body: JSON.stringify(body),
      signal: opts.signal
    }).then(function (resp) {
      if (!resp.ok) return resp.json().catch(function () { return {}; }).then(function (j) {
        throw { status: resp.status, detail: (j.error && (j.error.message || j.error.code)) || '' };
      });
      return resp.json();
    }).then(function (j) {
      var t = j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content;
      return String(t || '');
    }).catch(function (e) {
      if (e && e.name === 'AbortError') throw e;
      if (e && (typeof e.status === 'number' || e.type === 'noconfig')) throw e;
      throw { type: 'network' };
    });
  }

  window.Socratic = {
    start: function (list, from) { originTab = from || 'study'; start(list); },
    isOpen: function () { return open; },
    close: hide,
    init: bind,
    loadCfg: loadCfg,
    cfgReady: cfgReady,
    openCfg: openCfg,
    closeCfg: closeCfg,
    isCfgOpen: isCfgOpen,
    complete: complete,
    errText: errText
  };
})();
