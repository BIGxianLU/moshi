/* 记忆模型：半衰期 h + 难度 d（SSP-MMC / DHP，KDD'22，Ye et al.）
 *
 * 这个文件只管「记忆怎么变」，不管「什么时候排下一次」。
 * 纯函数，无 DOM 依赖，Node 与页面共用。
 *
 * ── 角色（2026-11-23 模拟后修订）──────────────────────
 * 本模块是**度量层**，不是间隔驱动。原因见
 * notes/背诵逻辑优化方案-v2-修正版.md：
 *   · 论文式 12/13 里的 p 是实际回忆率，论文有日志可观测；
 *     我们只有「会了/忘了」二值，拿模型自己的预测 p 去更新 h 会自指，
 *     数学公式的真实记忆增长又远慢于英语单词 → 模型跑到现实前面，
 *     间隔越排越长，实际记得率掉到 5~6%。
 *   · 加「证据上限」安全阀后能救回来，但等记得率同口径下只打平
 *     「Leitner 阶梯 + 延长尾巴」，且在某些地真里落后 87%。
 *   · SM-2 强基线同样没赢。
 * 所以间隔驱动最终用「延长尾巴的阶梯」；本模块用来
 *   ① 在线维护每卡的记忆强度 h 与难度 df（展示用，口径是「模型估计」）；
 *   ② 作为后续「用本机复习日志标定」的骨架。
 *
 * ── 为什么拆成两层 ──────────────────────────────
 * 论文分两块：记忆动力学（DHP，式 8/12/13/7，从真实复习日志拟合）
 * 和最优调度（SSP，Bellman 最短路，在 2.2 亿条群体日志上离线训出策略矩阵）。
 * 后者依赖服务端下发与海量数据，单机离线 App 搬不动，只能借它的「形状」。
 *
 * 论文式 8/12/13/7 照搬，所有系数集中在本文件顶部，标定时只改这一处。
 *
 * ── 记忆动力学（论文原式，单位：h 是「天」）──────────────
 *   回忆概率   p   = 2^(-Δt / h)                       式 8
 *   初始半衰期 h₁  = -1 / log2(0.925 - 0.05·d₀)        式 8
 *   答对       h₊ = h · (e^3.81 · d^-0.534 · h^-0.127 · (1-p)^0.970 + 1)   式 12
 *   答错       h₊ = e^-0.041 · d^-0.041 · h^0.377 · (1-p)^-0.227           式 13
 *   答错       d₊ = min(10, d + 0.3)                  式 7
 *
 *   式 12 的 (1-p)^0.970 是间隔效应：拖到快忘才答对，h 涨得更多。
 *   式 13 让 h 衰减但不为零 —— 忘一次不等于从零开始。
 *   式 7 难度只升不降：答对不改难度，卡片靠失败历史慢慢分化。
 *
 *   ⚠ 式 13 描述的是**记忆强度**衰减，不能直接当调度规则：
 *     h=180 天的卡答错一次 → h 掉到 10 天 → 下次 4 天后才再见；
 *     而「答错就 10 分钟重学」反而更快把你拉回来。
 *
 * ── 调度策略（参考用，当前不用于驱动间隔）──────────────
 *   阈值策略：下次安排在「预计还剩 TARGET_RECALL 的记得率」那一刻
 *     p = 2^(-Δt/h)  ⇒  Δt = -h·log2(τ)
 *   论文图 9(c) 的最优 p* 随 h 升、随 d 降，间隔因此先增后减（驼峰）。
 *   那是它那套成本模型（成功 3 秒 / 失败 9 秒 / 日限 600 秒）下的最优解，
 *   不是普适规律。保留在这里供标定与对比使用。
 *
 * ── 单位陷阱 ──────────────────────────────────────
 *   式 12/13 里的 h^-0.127 与 h^0.377 对单位极其敏感：
 *   h 用「天」算出的结果和用「毫秒」算出来的差一个数量级。
 *   本模块内部一律用「天」，只在边界转换成毫秒。
 */
(function (root) {
  'use strict';

  var DAY = 24 * 3600 * 1000;

  /* ── 论文拟合系数（式 12 / 13 / 8 / 7）── */
  var K_KNOW_EXP = 3.81;      // 式 12: e^3.81
  var K_KNOW_D = -0.534;      // 式 12: d^-0.534
  var K_KNOW_H = -0.127;      // 式 12: h^-0.127
  var K_KNOW_GAP = 0.970;     // 式 12: (1-p)^0.970
  var K_FORGET_EXP = -0.041;  // 式 13: e^-0.041
  var K_FORGET_D = -0.041;    // 式 13: d^-0.041
  var K_FORGET_H = 0.377;     // 式 13: h^0.377
  var K_FORGET_GAP = -0.227;  // 式 13: (1-p)^-0.227
  var K_H1_A = 0.925;         // 式 8: h₁ = -1/log2(A - B·d₀)
  var K_H1_B = 0.05;

  /* ── 本 App 的取值 ── */
  var DF_MIN = 1;             // 难度下界（论文难度分 10 组）
  var DF_MAX = 10;            // 难度上界
  var DF0 = 5;                // 初始难度先验：没有用户数据时的中性取值
  var DF_STEP = 0.3;          // 式 7：答错一次难度 +0.3
  var H_MIN = 0.2;            // 半衰期下界（天）
  var H_MAX = 360;            // 半衰期上界（天），论文 h_N 同量级
  var H_TARGET = 360;         // 论文 h_N：达到即视为稳固
  var TARGET_RECALL = 0.75;   // τ：下次出现的时机
  var MIN_IV = 10 * 60 * 1000;      // 最短间隔 10 分钟
  var MAX_IV = 180 * DAY;           // 最长间隔 180 天（与 reviews.js 的 MAX_IV 对齐）
  var RELEARN_MS = 10 * 60 * 1000;   // 答错后固定 10 分钟重学（产品约定，不是模型输出）
  var MASTERED_H = 14;        // 半衰期 ≥ 14 天记作「模型认为记住了」（仅模型内部参考；
                              // App 的「掌握」由阶梯档位判定，见 schedule.js MASTERED_BOX）
  var P_EPS = 1e-3;           // (1-p) 下限，防止 p→1 时幂函数发散

  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d || 0); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* 式 8：给定初始难度 d₀ 的初始半衰期（天）。d₀ 越大，记得越慢。 */
  function initialHalfLife(df) {
    df = clamp(num(df, DF0), DF_MIN, DF_MAX);
    var x = K_H1_A - K_H1_B * df;          // 0.875 (d=1) .. 0.425 (d=10)
    return -Math.LN2 / Math.log(x);
  }

  /* 记忆状态归一化：h（天）、df（难度）。脏数据一律收敛到合法区间。 */
  function normalizeState(st) {
    st = st || {};
    var df = clamp(num(st.df, DF0), DF_MIN, DF_MAX);
    var h = num(st.h, 0);
    if (!(h > 0)) h = initialHalfLife(df);
    return { h: clamp(h, H_MIN, H_MAX), df: df };
  }

  /* 距上次复习 gapDays 天后的预期回忆率 p = 2^(-Δt/h)。 */
  function recallProb(h, gapDays) {
    h = num(h, 0);
    if (!(h > 0)) return 0;
    return Math.pow(2, -Math.max(0, num(gapDays, 0)) / h);
  }

  /* 式 12：答对后的半衰期。p 越小（拖得越久才答对）涨得越多 —— 间隔效应。 */
  function halfLifeAfterKnow(h, df, p) {
    h = Math.max(H_MIN, num(h, 0));
    df = clamp(num(df, DF0), DF_MIN, DF_MAX);
    var q = clamp(1 - num(p, 0), P_EPS, 1);
    var mul = Math.exp(K_KNOW_EXP) *
      Math.pow(df, K_KNOW_D) *
      Math.pow(h, K_KNOW_H) *
      Math.pow(q, K_KNOW_GAP);
    return h * (mul + 1);
  }

  /* 式 13：答错后的半衰期。衰减，但绝不清零。 */
  function halfLifeAfterForget(h, df, p) {
    h = Math.max(H_MIN, num(h, 0));
    df = clamp(num(df, DF0), DF_MIN, DF_MAX);
    var q = clamp(1 - num(p, 0), P_EPS, 1);
    return Math.exp(K_FORGET_EXP) *
      Math.pow(df, K_FORGET_D) *
      Math.pow(h, K_FORGET_H) *
      Math.pow(q, K_FORGET_GAP);
  }

  /* 式 7：答错一次难度 +0.3（上限 10）。答对不变。 */
  function difficultyAfterForget(df) {
    return clamp(num(df, DF0) + DF_STEP, DF_MIN, DF_MAX);
  }

  /* 调度策略：阈值策略。由 p = 2^(-Δt/h) 反解 Δt = -h·log2(τ)。
   * τ 固定 → 间隔正比于半衰期：记得牢的拖久，记得烂的勤看。 */
  function intervalMs(h) {
    h = num(h, 0);
    if (!(h > 0)) return MIN_IV;
    var days = -h * Math.log(TARGET_RECALL) / Math.LN2;
    return clamp(Math.round(days * DAY), MIN_IV, MAX_IV);
  }

  /* 用一次判定更新记忆状态。
   * st       记忆状态 {h, df}
   * kind     'know' | 'forget'
   * gapDays  距上次复习的天数（首次学习传 0）
   * first    是否首次学习：没有可检索的先前记忆，不套式 12/13，直接给初始半衰期
   * 返回 {h, df, p}，p 是本次复习前的预期回忆率。 */
  function applyGrade(st, kind, gapDays, first) {
    var s = normalizeState(st);
    var p = first ? 1 : recallProb(s.h, gapDays);
    if (kind === 'know') {
      s.h = first ? initialHalfLife(s.df) : halfLifeAfterKnow(s.h, s.df, p);
      /* 答对不改难度（式 7） */
    } else {
      var hNew = first ? 0 : halfLifeAfterForget(s.h, s.df, p);
      s.df = difficultyAfterForget(s.df);
      s.h = first ? initialHalfLife(s.df) : hNew;
    }
    s.h = clamp(s.h, H_MIN, H_MAX);
    return { h: s.h, df: s.df, p: p };
  }

  /* 这次判定之后，下一次该隔多久（毫秒）。
   * 答错固定 10 分钟后重学：这是产品约定，模型只负责记忆状态。 */
  function nextIntervalMs(kind, h) {
    if (kind === 'forget') return RELEARN_MS;
    return intervalMs(h);
  }

  /* ── 展示用的阶段划分（替代旧模型的 5 个固定档位）────────
   * 旧模型是「背对几次 → 固定 10分钟/1天/3天/7天/30天」，
   * 新模型没有档位，改按半衰期分档，每档代表大致还要多久会忘掉一半。 */
  var STAGES = [
    { id: 'new', label: '未学', min: 0, max: 0 },
    { id: 'relearn', label: '重学', min: 0, max: 0 },
    { id: 'h1', label: '1天', min: 0, max: 3 },
    { id: 'h2', label: '1周', min: 3, max: 14 },
    { id: 'h3', label: '3周', min: 14, max: 45 },
    { id: 'h4', label: '2月+', min: 45, max: Infinity }
  ];
  /* 阶段 id 顺序（给 stats-viz 画条形图用）。 */
  var STAGE_IDS = ['new', 'relearn', 'h1', 'h2', 'h3', 'h4'];

  /* 阶段判定：rl 为「上次是答错、正在等 10 分钟重学」标记。 */
  function stageOf(st, isRelearn) {
    if (isRelearn) return 'relearn';
    var s = normalizeState(st);
    if (s.h < 3) return 'h1';
    if (s.h < 14) return 'h2';
    if (s.h < 45) return 'h3';
    return 'h4';
  }

  function isMastered(st) {
    return normalizeState(st).h >= MASTERED_H;
  }

  /* 半衰期 → 人话（「约 3 天」「约 2 个月」）。 */
  function describeHalfLife(h) {
    h = num(h, 0);
    if (!(h > 0)) return '未知';
    if (h < 1 / 24) return '不到 1 小时';
    if (h < 1) return '约 ' + Math.max(1, Math.round(h * 24)) + ' 小时';
    if (h < 2) return '约 1 天';
    if (h < 30) return '约 ' + Math.round(h) + ' 天';
    if (h < 365) return '约 ' + Math.round(h / 30) + ' 个月';
    return '约 ' + (h / 365).toFixed(1) + ' 年';
  }

  /* 间隔 → 人话。 */
  function describeInterval(ms) {
    ms = num(ms, 0);
    if (ms < 3600000) return Math.max(1, Math.round(ms / 60000)) + ' 分钟';
    if (ms < DAY) return Math.round(ms / 3600000) + ' 小时';
    if (ms < 30 * DAY) return Math.round(ms / DAY) + ' 天';
    if (ms < 365 * DAY) return Math.round(ms / (30 * DAY)) + ' 个月';
    return (ms / (365 * DAY)).toFixed(1) + ' 年';
  }

  /* 半衰期 → 人话（记忆强度的定性说法）。 */
  function strengthLabel(h) {
    h = num(h, 0);
    if (!(h > 0)) return '未知';
    if (h < 3) return '忘得快';
    if (h < 14) return '一般';
    if (h < 45) return '记得比较牢';
    return '记得很牢';
  }

  /* 难度 → 人话。df 越大越难记（式 7 只在答错时上升）。 */
  function difficultyLabel(df) {
    df = clamp(num(df, DF0), DF_MIN, DF_MAX);
    if (df <= 3) return '偏容易';
    if (df <= 5.5) return '一般';
    if (df <= 7.5) return '偏难';
    return '很难';
  }

  var api = {
    DAY: DAY,
    /* 论文系数 */
    K_KNOW_EXP: K_KNOW_EXP, K_KNOW_D: K_KNOW_D, K_KNOW_H: K_KNOW_H, K_KNOW_GAP: K_KNOW_GAP,
    K_FORGET_EXP: K_FORGET_EXP, K_FORGET_D: K_FORGET_D, K_FORGET_H: K_FORGET_H, K_FORGET_GAP: K_FORGET_GAP,
    K_H1_A: K_H1_A, K_H1_B: K_H1_B,
    /* 本 App 取值 */
    DF_MIN: DF_MIN, DF_MAX: DF_MAX, DF0: DF0, DF_STEP: DF_STEP,
    H_MIN: H_MIN, H_MAX: H_MAX, H_TARGET: H_TARGET,
    TARGET_RECALL: TARGET_RECALL,
    MIN_IV: MIN_IV, MAX_IV: MAX_IV, RELEARN_MS: RELEARN_MS, MASTERED_H: MASTERED_H,
    STAGES: STAGES, STAGE_IDS: STAGE_IDS,
    /* 函数 */
    initialHalfLife: initialHalfLife,
    normalizeState: normalizeState,
    recallProb: recallProb,
    halfLifeAfterKnow: halfLifeAfterKnow,
    halfLifeAfterForget: halfLifeAfterForget,
    difficultyAfterForget: difficultyAfterForget,
    intervalMs: intervalMs,
    applyGrade: applyGrade,
    nextIntervalMs: nextIntervalMs,
    stageOf: stageOf,
    isMastered: isMastered,
    describeHalfLife: describeHalfLife,
    describeInterval: describeInterval,
    difficultyLabel: difficultyLabel,
    strengthLabel: strengthLabel
  };

  root.MemModel = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));
