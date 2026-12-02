/* 离线名词解释：词条、最长匹配、文本节点打链。无网络依赖。 */
(function (root) {
  'use strict';
  var ENTRIES = [

  {
    id: 'domain',
    title: '定义域',
    aliases: ['定义域'],
    kind: '定义',
    definition: '函数 $y=f(x)$ 的定义域，是使表达式有意义的自变量取值集合，通常记为 $D$ 或 $D(f)$。讨论奇偶性、连续性、可导性时，都要先看所在集合，不能离开定义域谈这些性质。',
    conditions: '常见限制包括：分母不为 $0$，偶次根号下大于等于 $0$，对数的真数大于 $0$，反三角函数有各自的取值范围。实际题目以题设给出的集合为准。',
    examples: '$f(x)=\\sqrt{1-x^2}$ 的定义域是 $[-1,1]$。$f(x)=\\ln x$ 的定义域是 $(0,+\\infty)$。$f(x)=1/x$ 的定义域是 $(-\\infty,0)\\cup(0,+\\infty)$。',
    pitfall: '定义域是集合，不是一个点。后面每条性质都要写明是在哪个集合上成立。',
    related: ['parity', 'continuity', 'derivative']
  },
  {
    id: 'parity',
    title: '奇偶性',
    aliases: ['奇偶性', '奇偶', '奇函数', '偶函数'],
    kind: '定义',
    definition: '函数的奇偶性描述图像是否关于 $y$ 轴或原点对称。必须先看定义域，再看函数值关系，二者缺一不可。\n**偶函数**：定义域必须关于原点对称（若 $x$ 在定义域里，则 $-x$ 也在定义域里），并且对定义域中每个 $x$ 都有 $f(-x)=f(x)$。图像关于 $y$ 轴对称。\n**奇函数**：定义域必须关于原点对称，并且对定义域中每个 $x$ 都有 $f(-x)=-f(x)$。图像关于原点对称。\n**既奇又偶**：若同时满足上面两条，则对定义域中每个 $x$ 有 $f(x)=f(-x)=-f(x)$，因此 $f(x)=0$。零函数 $f(x)=0$（定义域关于原点对称，例如 $\全体实数$）既是奇函数也是偶函数。\n**奇函数在原点**：如果 $0$ 属于定义域，把 $x=0$ 代入奇函数定义，得到 $f(0)=-f(0)$，因此 $f(0)=0$。若 $0$ 不在定义域，例如 $f(x)=1/x$，它仍可以是奇函数，只是谈不到 $f(0)$。',
    conditions: '判定奇偶性的前提，是定义域关于原点对称。只验证了 $f(-x)=\\pm f(x)$，但定义域不对称，就不能称为奇函数或偶函数。既不是奇函数也不是偶函数的函数很多，这是正常情况。',
    examples: '$f(x)=x^2$，$f(-3)=9=f(3)$，是偶函数。$f(x)=x^3$，$f(-2)=-8=-f(2)$，是奇函数。$f(x)=x^2$、$x\\in(0,2]$：式子 $f(-x)=f(x)$ 在公共点上可以成立，但定义域不关于原点对称，所以不是偶函数。$f(x)=x+1$：$f(-1)=0$，$-f(1)=-2$，既不是奇函数也不是偶函数。',
    pitfall: '先检查定义域是否关于原点对称，再比较 $f(-x)$ 与 $f(x)$。奇偶性是定义，不是定理。',
    related: ['domain', 'monotone', 'period', 'bounded']
  },
  {
    id: 'monotone',
    title: '单调性',
    aliases: ['单调性', '单调递增', '单调递减', '严格递增', '严格递减', '严格单调', '单调'],
    kind: '定义',
    definition: '设函数 $f$ 在区间 $I$ 上有定义。若对 $I$ 中任意 $x_1<x_2$：\n$f(x_1)\\le f(x_2)$ 称 $f$ 在 $I$ 上单调递增（不减）；$f(x_1)<f(x_2)$ 称严格递增；\n$f(x_1)\\ge f(x_2)$ 称单调递减（不增）；$f(x_1)>f(x_2)$ 称严格递减。',
    conditions: '单调性必须指明区间。同一函数在不同区间上可以不同。导数只是判定工具，不是定义：若 $f$ 在开区间内可导且 $f\'(x)>0$，则 $f$ 在该区间严格递增，这是充分条件，不是必要条件。',
    examples: '$f(x)=x^2$ 在 $(-\\infty,0]$ 严格递减，在 $[0,+\\infty)$ 严格递增，在整个 $\全体实数$ 上不单调。$f(x)=x^3$ 在 $\全体实数$ 上严格递增，但 $f\'(0)=0$，说明「导数恒正」不是严格递增的必要条件。',
    pitfall: '不要把 $f\'(x)\\ge 0$ 或 $f\'(x)>0$ 写成单调的定义。定义只用函数值比较。',
    related: ['derivative', 'bounded', 'monobound', 'parity']
  },
  {
    id: 'bounded',
    title: '有界性',
    aliases: ['有界性', '有界函数', '局部有界', '有界'],
    kind: '定义',
    definition: '设 $f$ 在集合 $D$ 上有定义。若存在常数 $M$，使对每个 $x\\in D$ 都有 $|f(x)|\\le M$，称 $f$ 在 $D$ 上有界。也可以分开说：存在 $M$ 使 $f(x)\\le M$ 称有上界；存在 $m$ 使 $f(x)\\ge m$ 称有下界。既有上界又有下界，才叫有界。',
    conditions: '有界性必须指明集合。同一函数在不同集合上可以有界也可以无界。在某点的一个邻域上有界，叫做在该点局部有界，这与在整个定义域上有界不是一回事。',
    examples: '$f(x)=\\sin x$ 在 $\全体实数$ 上有界，$|\\sin x|\\le 1$。$f(x)=x$ 在 $[0,1]$ 上有界，在 $\全体实数$ 上无界。$f(x)=1/x$ 在 $(0,1]$ 上无界。',
    pitfall: '连续函数在开区间上不一定有界，例如 $1/x$ 在 $(0,1]$。闭区间上连续则一定有界，那是定理，不是有界的定义。',
    related: ['continuity', 'maxmin', 'monobound', 'monotone']
  },
  {
    id: 'period',
    title: '周期性',
    aliases: ['周期性', '周期函数'],
    kind: '定义',
    definition: '若存在常数 $T\neq 0$，使对定义域中每个 $x$，都有 $x+T$ 也在定义域中，并且 $f(x+T)=f(x)$，称 $f$ 是周期函数，$T$ 是它的一个周期。若存在最小的正周期，这个正数叫做最小正周期。',
    conditions: '定义域要能跟着平移：对每个 $x$，$x+T$ 仍在定义域里。不是每个周期函数都有最小正周期。常值函数 $f(x)=c$ 是周期函数，任何非零 $T$ 都是周期，没有最小正周期。',
    examples: '$f(x)=\\sin x$ 的最小正周期是 $2\\pi$，因为 $\\sin(x+2\\pi)=\\sin x$，且没有更小的正数对所有 $x$ 都成立。$f(x)=x$ 不是周期函数。',
    pitfall: '「存在一个周期」和「存在最小正周期」不是一回事。不要把 $T=0$ 当成周期。',
    related: ['parity', 'monotone', 'bounded']
  },
  {
    id: 'limit',
    title: '极限',
    aliases: ['函数极限', '极限'],
    kind: '定义',
    definition: '设 $f$ 在 $x_0$ 的某个空心邻域内有定义。若存在数 $A$，使得对任意 $\\varepsilon>0$，都存在 $\\delta>0$，只要 $0<|x-x_0|<\\delta$（且 $x$ 在定义域内），就有 $|f(x)-A|<\\varepsilon$，则称当 $x\\to x_0$ 时 $f(x)$ 的极限是 $A$，记作 $\\lim_{x\\to x_0}f(x)=A$。',
    conditions: '$x_0$ 处可以没有定义；取极限时 $x$ 不许取到 $x_0$（所以是空心邻域）；极限值与 $f(x_0)$ 无关。这是定义，不是定理。',
    examples: '$\\lim_{x\\to 2}(3x+1)=7$。$f(x)=\\dfrac{x^2-1}{x-1}$ 在 $x=1$ 没有定义，但 $\\lim_{x\\to 1}f(x)=2$。',
    pitfall: '极限存在并不等于函数在该点连续。连续还要求函数在该点有定义，并且极限等于函数值。',
    related: ['onesided', 'seqlimit', 'continuity', 'squeeze']
  },
  {
    id: 'onesided',
    title: '左右极限',
    aliases: ['左右极限', '左极限', '右极限'],
    kind: '定义',
    definition: '右极限只从 $x_0$ 右侧靠近：对任意 $\\varepsilon>0$，存在 $\\delta>0$，只要 $0<x-x_0<\\delta$，就有 $|f(x)-A|<\\varepsilon$，记 $\\lim_{x\\to x_0^+}f(x)=A$。左极限从左侧靠近，条件改为 $0<x_0-x<\\delta$，记 $\\lim_{x\\to x_0^-}f(x)=A$。',
    conditions: '当 $x\\to x_0$ 时极限存在，当且仅当左、右极限都存在并且相等。这是可由定义推出的判别定理，常用来判断极限是否存在。',
    examples: '设 $f(x)=\\begin{cases}1,&x\\ge 0\\\\-1,&x<0\\end{cases}$，则 $\\lim_{x\\to 0^+}f(x)=1$，$\\lim_{x\\to 0^-}f(x)=-1$，所以 $x\\to 0$ 时极限不存在。',
    pitfall: '只算出一侧极限，不能下结论说极限存在。两侧都是无穷大，仍说极限不存在。',
    related: ['limit', 'continuity', 'discontinuity']
  },
  {
    id: 'seqlimit',
    title: '数列极限',
    aliases: ['数列极限', '数列收敛'],
    kind: '定义',
    definition: '设 $\\{a_n\\}$ 是数列。若存在数 $A$，使得对任意 $\\varepsilon>0$，都存在正整数 $N$，只要 $n>N$，就有 $|a_n-A|<\\varepsilon$，则称数列收敛于 $A$，记 $\\lim_{n\\to\\infty}a_n=A$。否则称数列发散。',
    conditions: '这里的 $A$ 必须是有限数。说「趋向无穷」只是发散的一种方式，并不叫做收敛。',
    examples: '$a_n=1/n$，$\\lim_{n\\to\\infty}a_n=0$。$a_n=(-1)^n$ 的极限不存在。$a_n=n$ 发散（趋向正无穷）。',
    pitfall: '数列从某一项之后才需要靠近 $A$，前面有限项不影响极限。',
    related: ['limit', 'squeeze', 'monobound']
  },
  {
    id: 'squeeze',
    title: '夹逼准则',
    aliases: ['夹逼准则', '夹逼定理', '夹逼'],
    kind: '定理',
    definition: '若当 $x$ 充分接近 $x_0$（或 $n$ 充分大）时，有 $g(x)\\le f(x)\\le h(x)$，并且 $\\lim g=\\lim h=A$，则 $\\lim f=A$。数列情形同样成立。',
    conditions: '两边的极限必须存在并且相等。夹逼是判定极限的定理，不是极限的定义。',
    examples: '当 $0<x\\le 1$ 时，$0\\le x^2\\le x$，又 $\\lim_{x\\to 0^+}0=\\lim_{x\\to 0^+}x=0$，所以 $\\lim_{x\\to 0^+}x^2=0$。又比如 $0\\le \\bigl|\\frac{\\sin n}{n}\\bigr|\\le \\frac{1}{n}$，所以 $\\lim_{n\\to\\infty}\\frac{\\sin n}{n}=0$。',
    pitfall: '如果两边的极限不相等，就不能用夹逼，即使中间的函数其实有极限。',
    related: ['limit', 'seqlimit']
  },
  {
    id: 'monobound',
    title: '单调有界准则',
    aliases: ['单调有界准则', '单调有界定理', '单调有界'],
    kind: '定理',
    definition: '单调有界数列必收敛：递增且有上界的数列必有极限；递减且有下界的数列必有极限。',
    conditions: '这是充分条件，不是必要条件。数列收敛并不要求它单调。',
    examples: '$a_n=1-1/n$ 递增，并且不超过 $1$，所以收敛，极限是 $1$。$a_n=(-1)^n/n$ 收敛到 $0$，但并不单调，说明单调不是收敛的必要条件。',
    pitfall: '准则只保证极限存在，要把极限值求出来，还需要别的办法（例如解出极限满足的方程）。',
    related: ['seqlimit', 'monotone', 'bounded']
  },
  {
    id: 'infsmall',
    title: '无穷小',
    aliases: ['无穷小量', '无穷小'],
    kind: '定义',
    definition: '在同一变化过程中，极限为 $0$ 的变量叫做无穷小。例如 $x\\to 0$ 时，$x$、$x^2$、$\\sin x$ 都是无穷小。无穷小说的是变量的变化趋势，不是一个很小的固定数。常值 $0$ 的极限是 $0$，所以 $0$ 可以看成无穷小。',
    conditions: '必须指明变化过程。同一个式子在不同过程中可以是无穷小，也可以不是。例如 $x\\to 0$ 时 $x$ 是无穷小，$x\\to 1$ 时 $x$ 不是无穷小。',
    examples: '$x\\to 0$ 时 $\\sin x$ 是无穷小。$x\\to +\\infty$ 时 $1/x$ 是无穷小。$0.0001$ 是常数，不是无穷小。',
    pitfall: '不要把「很小的数」叫做无穷小。比较两个无穷小的阶，要用它们比值的极限，而不是凭感觉看谁更小。',
    related: ['inflarge', 'equiv', 'limit']
  },
  {
    id: 'inflarge',
    title: '无穷大',
    aliases: ['无穷大量', '无穷大'],
    kind: '定义',
    definition: '在同一变化过程中，若对任意 $M>0$，都存在 $\\delta>0$（或正整数 $N$），在相应范围内有 $|f(x)|>M$，则称 $f(x)$ 是无穷大，记 $\\lim f(x)=\\infty$。无穷大不是一个数；说「极限是无穷大」，其实是极限不存在的一种情况，只是发散方式比较明确。',
    conditions: '必须指明变化过程。非零无穷小与无穷大可以互为倒数：例如 $x\\to 0$ 时 $x$ 是无穷小，$1/x$ 是无穷大。',
    examples: '$x\\to 0$ 时 $1/x$ 是无穷大。$x\\to +\\infty$ 时 $x^2$ 是无穷大。$x\\to +\\infty$ 时 $\\sin x$ 既不是无穷大，极限也不存在。',
    pitfall: '「等于无穷大」不是通常意义下的极限存在。无穷大也要看过程，不能离开 $x\\to a$ 或 $x\\to\\infty$ 单独说某个式子是无穷大。',
    related: ['infsmall', 'limit', 'improper']
  },
  {
    id: 'equiv',
    title: '等价无穷小',
    aliases: ['等价无穷小'],
    kind: '定义',
    definition: '同一过程中两个无穷小 $\\alpha,\\beta$，若 $\\lim \\dfrac{\\alpha}{\\beta}=1$，称 $\\alpha$ 与 $\\beta$ 等价，记 $\\alpha\\sim\\beta$。常用：$x\\to 0$ 时 $\\sin x\\sim x$，$\\tan x\\sim x$，$\\ln(1+x)\\sim x$，$e^x-1\\sim x$，$1-\\cos x\\sim \\dfrac{x^2}{2}$。',
    conditions: '两者必须都是同一过程中的无穷小，并且比值极限恰好为 $1$。等价无穷小可以在乘除中替换；一般不能在加减中随便替换。',
    examples: '$x\\to 0$ 时 $\\lim\\dfrac{\\sin 3x}{x}=\\lim\\dfrac{\\sin 3x}{3x}\\cdot 3=3$。$x\\to 0$ 时 $\\tan x-x$ 不能换成 $x-x=0$，因为这里是相减，不是乘除。',
    pitfall: '加减中替换等价无穷小，常常会把真正的主部消掉，得到错误的 $0$。',
    related: ['infsmall', 'limit']
  },
  {
    id: 'continuity',
    title: '连续',
    aliases: ['连续性', '左连续', '右连续', '连续'],
    kind: '定义',
    definition: '$f$ 在点 $x_0$ 连续，是指三条同时成立：$f$ 在 $x_0$ 有定义，$\\lim_{x\\to x_0}f(x)$ 存在，并且 $\\lim_{x\\to x_0}f(x)=f(x_0)$。左连续指 $\\lim_{x\\to x_0^-}f(x)=f(x_0)$；右连续指 $\\lim_{x\\to x_0^+}f(x)=f(x_0)$。',
    conditions: '在开区间 $(a,b)$ 连续，指每一点都连续。在闭区间 $[a,b]$ 连续，指在 $(a,b)$ 内连续，在 $a$ 右连续，在 $b$ 左连续。可导一定连续；连续不一定可导。',
    examples: '$f(x)=x^2$ 在 $x=1$ 连续，因为 $\\lim_{x\\to 1}x^2=1=f(1)$。$f(x)=\\dfrac{x^2-1}{x-1}$ 在 $x=1$ 没有定义，所以在 $x=1$ 不连续，尽管极限存在。$f(x)=|x|$ 在 $x=0$ 连续，但不可导。',
    pitfall: '不要把「极限存在」写成连续的定义。三点缺一不可。也不要把「可导」和「连续」当成一回事。',
    related: ['limit', 'onesided', 'discontinuity', 'derivative']
  },
  {
    id: 'discontinuity',
    title: '间断点',
    aliases: ['间断点', '可去间断', '跳跃间断', '间断'],
    kind: '定义',
    definition: '若 $f$ 在 $x_0$ 的空心邻域有定义，但在 $x_0$ 不连续，则 $x_0$ 是间断点。常见分类：可去间断——左右极限存在且相等，但不等于 $f(x_0)$，或 $f(x_0)$ 没有定义；跳跃间断——左右极限都存在但不相等；第二类间断——左极限或右极限至少有一个不存在（包括为无穷大）。可去间断和跳跃间断合称第一类间断。',
    conditions: '先看该点空心邻域是否有定义，再看左右极限是否存在、是否相等，最后才和函数值比较。',
    examples: '$f(x)=\\dfrac{\\sin x}{x}$ 在 $x=0$ 是可去间断点（极限是 $1$）。符号函数 $\\operatorname{sgn} x$ 在 $x=0$ 是跳跃间断点。$f(x)=1/x$ 在 $x=0$ 是第二类间断点。',
    pitfall: '可去间断点补上或改一个函数值后可以变成连续，跳跃间断不能靠改一个点变成连续。',
    related: ['continuity', 'onesided', 'limit']
  },
  {
    id: 'derivative',
    title: '导数',
    aliases: ['左右导数', '左导数', '右导数', '可导性', '可导', '导数'],
    kind: '定义',
    definition: '$f$ 在 $x_0$ 可导，是指极限 $f\'(x_0)=\\lim_{h\\to 0}\\dfrac{f(x_0+h)-f(x_0)}{h}$ 存在并且为有限数。这个极限值叫做 $f$ 在 $x_0$ 的导数。左导数、右导数分别把 $h\\to 0$ 改成 $h\\to 0^-$、$h\\to 0^+$。',
    conditions: '在开区间内可导，指每一点都可导。在闭区间 $[a,b]$ 可导，指内点可导，并且 $a$ 处右导数、$b$ 处左导数存在。可导一定连续，连续不一定可导。对一元函数，在一点可微当且仅当在该点可导；这个等价关系不能直接搬到多元函数。',
    examples: '$f(x)=x^2$ 在 $x=3$ 的导数是 $\\lim_{h\\to 0}\\dfrac{(3+h)^2-9}{h}=6$。$f(x)=|x|$ 在 $x=0$ 的左导数是 $-1$，右导数是 $1$，所以不可导。',
    pitfall: '求导公式是计算手段，可导的定义是上述极限存在。左右导数都存在且相等，才是可导。',
    related: ['differential', 'continuity', 'extrema', 'lagrange']
  },
  {
    id: 'differential',
    title: '可微',
    aliases: ['可微', '微分'],
    kind: '定义',
    definition: '设 $y=f(x)$ 在 $x_0$ 的某邻域有定义。如果存在与 $\\Delta x$ 无关的数 $A$，使得 $\\Delta y=f(x_0+\\Delta x)-f(x_0)=A\\Delta x+o(\\Delta x)$（当 $\\Delta x\\to 0$），则称 $f$ 在 $x_0$ 可微，$A\\Delta x$ 叫做函数在该点的微分，记 $\\mathrm{d}y=A\\Delta x$，并且必然有 $A=f\'(x_0)$。',
    conditions: '对一元函数：可微与可导是等价的，既充分也必要。对二元及更高元函数，各偏导数存在不是可微的充分条件；偏导数连续是可微的一个充分条件，但不是必要条件。不要把一元的「可微⇔可导」套到多元。',
    examples: '$f(x)=x^2$ 在 $x=3$ 处 $\\mathrm{d}y=6\\,\\mathrm{d}x$。当 $\\Delta x=0.1$ 时，$\\Delta y=(3.1)^2-9=0.61$，$6\\Delta x=0.6$，相差 $0.01$，这个差相对于 $\\Delta x$ 是高阶无穷小。',
    pitfall: '微分 $\\mathrm{d}y$ 是 $\\Delta y$ 的线性主部，不等于增量本身，只是当 $\\Delta x$ 很小时二者接近。',
    related: ['derivative', 'totaldiff', 'infsmall']
  },
  {
    id: 'extrema',
    title: '极值',
    aliases: ['极值点', '极大值', '极小值', '极值'],
    kind: '定义',
    definition: '若存在 $x_0$ 的某个邻域，在该邻域内都有 $f(x)\\le f(x_0)$，称 $f(x_0)$ 是极大值，$x_0$ 是极大值点；极小值则把不等号反过来。极值是局部概念，最值是在指定集合上的全局概念。',
    conditions: '可导函数在极值点处必有 $f\'(x_0)=0$（费马引理，这是定理）。反过来，$f\'(x_0)=0$ 不一定是极值。端点或不可导点也可能取到极值。',
    examples: '$f(x)=x^2$ 在 $x=0$ 取极小值 $0$。$f(x)=x^3$ 在 $x=0$ 处 $f\'(0)=0$，但没有极值。$f(x)=|x|$ 在 $x=0$ 不可导，却取到极小值 $0$。',
    pitfall: '驻点、极值点、最值点不是一回事。不要只在导数为 $0$ 的点里找极值，也要看不可导点和端点。',
    related: ['maxmin', 'derivative', 'inflection']
  },
  {
    id: 'maxmin',
    title: '最值',
    aliases: ['最大值', '最小值', '最值定理', '最值'],
    kind: '定义',
    definition: '在集合 $D$ 上，若存在 $x_0\\in D$，使对所有 $x\\in D$ 都有 $f(x)\\le f(x_0)$，称 $f(x_0)$ 是最大值。最小值把不等号反过来。',
    conditions: '定理（闭区间连续函数的最值定理）：若 $f$ 在 $[a,b]$ 上连续，则 $f$ 在 $[a,b]$ 上一定能取到最大值和最小值。这是充分条件：区间必须闭且有界，函数必须连续。开区间或无界区间上，连续函数不一定有最值。',
    examples: '$f(x)=x^2$ 在 $[-1,2]$ 上最小值是 $f(0)=0$，最大值是 $f(2)=4$。$f(x)=x$ 在 $(0,1)$ 上既没有最大值，也没有最小值。',
    pitfall: '最值可以在端点取到，极值必须在邻域内比较，所以端点上的最值一般不叫做极值。',
    related: ['extrema', 'continuity', 'bounded']
  },
  {
    id: 'inflection',
    title: '拐点',
    aliases: ['拐点'],
    kind: '定义',
    definition: '连续曲线 $y=f(x)$ 上，若点 $(x_0,f(x_0))$ 两侧的凹凸性相反，则称该点是拐点。拐点是曲线上的点，不只是横坐标 $x_0$。',
    conditions: '若 $f\'\'(x_0)$ 存在，拐点处常常有 $f\'\'(x_0)=0$，但这既不是充分条件，也不是必要条件：$f\'\'$ 可以不存在仍是拐点，也可以 $f\'\'(x_0)=0$ 却不是拐点。',
    examples: '$f(x)=x^3$ 在 $(0,0)$ 是拐点。$f(x)=x^4$ 在 $x=0$ 处 $f\'\'(0)=0$，但两侧都是凹的，所以 $(0,0)$ 不是拐点。',
    pitfall: '不要把「二阶导数等于 $0$」写成拐点的定义。定义看的是两侧凹凸是否改变。',
    related: ['concavity', 'extrema', 'derivative']
  },
  {
    id: 'concavity',
    title: '凹凸性',
    aliases: ['凹凸性', '凹凸', '凹函数', '凸函数'],
    kind: '定义',
    definition: '按国内通用高等数学教材对曲线凹凸的说法：若在区间 $I$ 上，曲线总位于其切线的上方，称曲线在 $I$ 上是凹的；总位于切线下方，称是凸的。若 $f$ 二阶可导，则 $f\'\'(x)>0$ 时曲线为凹，$f\'\'(x)<0$ 时曲线为凸。',
    conditions: '二阶导数的符号是判定定理，需要 $f$ 二阶可导。也可以用弦和曲线的位置来定义。分析课程里常把 $f\'\'>0$ 的函数叫做凸函数（convex），与上面「曲线为凹」的叫法容易对调，读题时要看教材约定。',
    examples: '$f(x)=x^2$，$f\'\'(x)=2>0$，曲线是凹的，图像在切线上方。在 $x=1$ 处切线是 $y=2x-1$，而 $f(0)=0>-1$，$f(2)=4>3$。',
    pitfall: '不要把「凹」「凸」和英文 convex 的习惯直接对译。先看题目用的是曲线在切线上方还是下方。',
    related: ['inflection', 'derivative']
  },
  {
    id: 'asymptote',
    title: '渐近线',
    aliases: ['水平渐近线', '铅直渐近线', '垂直渐近线', '斜渐近线', '渐近线'],
    kind: '定义',
    definition: '若曲线上的点沿着某一部分趋向无穷时，与一条直线的距离趋向 $0$，则这条直线是渐近线。铅直（垂直）渐近线常见于 $x=x_0$，此时 $\\lim_{x\\to x_0^+}f(x)=\\infty$ 或左侧为无穷；水平渐近线 $y=A$ 对应 $\\lim_{x\\to+\\infty}f(x)=A$ 或 $x\\to-\\infty$；斜渐近线 $y=kx+b$（$k\neq 0$）需要 $k=\\lim_{x\\to\\infty}\\dfrac{f(x)}{x}$ 与 $b=\\lim_{x\\to\\infty}\\bigl(f(x)-kx\\bigr)$ 都存在。',
    conditions: '水平渐近线是斜率为 $0$ 的特殊情形，不要和斜渐近线重复计算。左右无穷或左右两侧都要分别检查。',
    examples: '$f(x)=\\dfrac{x+1}{x-1}$ 有铅直渐近线 $x=1$，水平渐近线 $y=1$。$f(x)=\\dfrac{x^2+1}{x}=x+\\dfrac{1}{x}$ 有斜渐近线 $y=x$。',
    pitfall: '极限为无穷只说明可能有铅直渐近线，还要确认是直线 $x=x_0$。有水平渐近线时，通常就不再找同一侧的斜渐近线。',
    related: ['limit', 'inflarge']
  },
  {
    id: 'ivt',
    title: '介值定理',
    aliases: ['介值定理'],
    kind: '定理',
    definition: '若 $f$ 在 $[a,b]$ 上连续，并且 $f(a)\neq f(b)$，则对 $f(a)$ 与 $f(b)$ 之间的任意数 $\\mu$，至少存在一点 $\\xi\\in(a,b)$，使 $f(\\xi)=\\mu$。',
    conditions: '条件是闭区间并且连续，不能少。这是定理，不是连续的定义。它保证中间值能取到，但不直接给出 $\\xi$ 是哪一个，也不保证只有一个。',
    examples: '$f(x)=x^3$ 在 $[-1,2]$ 连续，$f(-1)=-1$，$f(2)=8$，所以存在 $\\xi\\in(-1,2)$ 使 $f(\\xi)=0$，这里可以取 $\\xi=0$。',
    pitfall: '区间不闭或函数不连续时，中间的值不一定能取到。例如在 $(0,1)$ 上 $f(x)=x$ 取不到 $0$ 和 $1$。',
    related: ['zerothm', 'continuity']
  },
  {
    id: 'zerothm',
    title: '零点定理',
    aliases: ['零点存在定理', '零点定理'],
    kind: '定理',
    definition: '介值定理的特殊情形：若 $f$ 在 $[a,b]$ 上连续，并且 $f(a)f(b)<0$（两端异号），则至少存在一点 $\\xi\\in(a,b)$，使 $f(\\xi)=0$。',
    conditions: '闭区间、连续、两端异号。它只保证零点存在，不能直接得出零点的个数或具体位置。',
    examples: '$f(x)=x^2-2$ 在 $[0,2]$ 上连续，$f(0)=-2<0$，$f(2)=2>0$，所以 $(0,2)$ 内至少有一个零点。实际上零点是 $\\sqrt{2}$。',
    pitfall: '两端同号时，不能据此否定零点：例如 $f(x)=x^2-1$ 在 $[-2,2]$ 两端都为正，但仍有零点 $x=\\pm 1$。',
    related: ['ivt', 'continuity']
  },
  {
    id: 'meanvalue',
    title: '中值定理',
    aliases: ['微分中值定理', '中值定理'],
    kind: '定理',
    definition: '微分中值定理是一类定理的统称，常见的有罗尔定理、拉格朗日中值定理、柯西中值定理。它们都在「闭区间连续、开区间可导」这类条件下，保证开区间内存在一点，使导数满足某个等式。积分中值定理是另一组结论，不要和微分中值定理混成一条。',
    conditions: '每一条都有自己的条件，不能笼统地背成「可导就有中值」。请分别查看罗尔、拉格朗日、柯西，以及积分中值定理。',
    examples: '对 $f(x)=x^2$ 在 $[1,3]$ 用拉格朗日中值定理：$\\dfrac{f(3)-f(1)}{3-1}=4$，而 $f\'(x)=2x$，所以 $\\xi=2$。',
    pitfall: '看到「中值定理」先分清是微分还是积分，再核对对应条件。',
    related: ['rolle', 'lagrange', 'cauchy', 'imvt']
  },
  {
    id: 'rolle',
    title: '罗尔定理',
    aliases: ['罗尔中值定理', '罗尔定理'],
    kind: '定理',
    definition: '若 $f$ 在 $[a,b]$ 上连续，在 $(a,b)$ 内可导，并且 $f(a)=f(b)$，则至少存在一点 $\\xi\\in(a,b)$，使 $f\'(\\xi)=0$。',
    conditions: '三个条件缺一不可：闭区间连续，开区间可导，两端函数值相等。这是拉格朗日中值定理在 $f(a)=f(b)$ 时的特例。',
    examples: '$f(x)=x^2-1$ 在 $[-1,1]$ 满足条件，$f\'(x)=2x$，在 $\\xi=0$ 处 $f\'(0)=0$。若把区间改成 $[0,1]$，则 $f(0)\neq f(1)$，不能直接用罗尔定理。',
    pitfall: '缺少 $f(a)=f(b)$ 时，不要硬套罗尔定理，应改用拉格朗日中值定理。',
    related: ['lagrange', 'meanvalue', 'derivative']
  },
  {
    id: 'lagrange',
    title: '拉格朗日中值定理',
    aliases: ['拉格朗日中值定理', '拉格朗日定理'],
    kind: '定理',
    definition: '若 $f$ 在 $[a,b]$ 上连续，在 $(a,b)$ 内可导，则至少存在一点 $\\xi\\in(a,b)$，使 $f\'(\\xi)=\\dfrac{f(b)-f(a)}{b-a}$。几何意义是：曲线上至少有一条切线平行于两端点的连线。',
    conditions: '闭区间连续、开区间可导。不必要求 $f(a)=f(b)$。罗尔定理是它在 $f(a)=f(b)$ 时的特例。',
    examples: '$f(x)=x^2$ 在 $[1,3]$ 上，$\\dfrac{f(3)-f(1)}{3-1}=\\dfrac{9-1}{2}=4$，而 $f\'(x)=2x$，所以 $\\xi=2\\in(1,3)$。',
    pitfall: '定理只保证至少有一个 $\\xi$，不一定只有一个，也不给出求 $\\xi$ 的一般公式。',
    related: ['rolle', 'cauchy', 'meanvalue']
  },
  {
    id: 'cauchy',
    title: '柯西中值定理',
    aliases: ['柯西中值定理'],
    kind: '定理',
    definition: '若 $f,g$ 在 $[a,b]$ 上连续，在 $(a,b)$ 内可导，并且 $g\'(x)\neq 0$，则至少存在一点 $\\xi\\in(a,b)$，使 $\\dfrac{f\'(\\xi)}{g\'(\\xi)}=\\dfrac{f(b)-f(a)}{g(b)-g(a)}$。',
    conditions: '除了连续、可导，还要求 $g\'\neq 0$（这也会保证 $g(b)\neq g(a)$）。拉格朗日中值定理是 $g(x)=x$ 时的特例。',
    examples: '取 $f(x)=x^2$，$g(x)=x$ 在 $[1,3]$，则右边为 $\\dfrac{9-1}{3-1}=4$，左边 $f\'/g\'=2x$，所以 $\\xi=2$。这正回到拉格朗日中值定理。',
    pitfall: '不要漏掉 $g\'\neq 0$。两个函数的条件要同时核对。',
    related: ['lagrange', 'meanvalue', 'lhopital']
  },
  {
    id: 'lhopital',
    title: '洛必达法则',
    aliases: ['洛必达法则', '洛必达'],
    kind: '定理',
    definition: '在 $x\\to a$（或 $x\\to\\infty$）时，若 $f,g$ 是 $\\dfrac{0}{0}$ 型或 $\\dfrac{\\infty}{\\infty}$ 型，在相应空心邻域（或 $|x|$ 充分大时）可导且 $g\'\neq 0$，并且 $\\lim\\dfrac{f\'}{g\'}$ 存在（或为 $\\infty$），则 $\\lim\\dfrac{f}{g}=\\lim\\dfrac{f\'}{g\'}$。',
    conditions: '必须是 $0/0$ 或 $\\infty/\\infty$ 型未定式。导数之比的极限存在，是能够下结论的充分条件：若 $\\lim f\'/g\'$ 不存在，不能判断原极限不存在。',
    examples: '$\\lim_{x\\to 0}\\dfrac{\\sin x}{x}=\\lim_{x\\to 0}\\dfrac{\\cos x}{1}=1$。另一方面，$\\lim_{x\\to\\infty}\\dfrac{x+\\sin x}{x}=1$，但 $\\lim\\dfrac{1+\\cos x}{1}$ 不存在。这说明导数之比的极限不存在时，原极限仍可能存在。',
    pitfall: '只能用于未定式，不能把普通极限随便改成导数之比。遇到 $\\lim f\'/g\'$ 不存在，要换别的方法，不要直接说原极限不存在。',
    related: ['limit', 'cauchy', 'derivative']
  },
  {
    id: 'taylor',
    title: '泰勒公式',
    aliases: ['麦克劳林公式', '麦克劳林', '泰勒公式'],
    kind: '定理',
    definition: '若 $f$ 在 $x_0$ 的某邻域内有直到 $n+1$ 阶的导数，则对该邻域内的 $x$，有 $f(x)=f(x_0)+f\'(x_0)(x-x_0)+\\cdots+\\dfrac{f^{(n)}(x_0)}{n!}(x-x_0)^n+R_n(x)$。一种常用的余项是拉格朗日余项 $R_n(x)=\\dfrac{f^{(n+1)}(\\xi)}{(n+1)!}(x-x_0)^{n+1}$，其中 $\\xi$ 在 $x_0$ 与 $x$ 之间。麦克劳林公式是 $x_0=0$ 时的泰勒公式。',
    conditions: '这是定理，需要足够阶的可导条件。展开式的次数和余项形式都要看题目给的条件。',
    examples: '$e^x$ 在 $0$ 处的二阶麦克劳林展开是 $e^x=1+x+\\dfrac{x^2}{2}+\\dfrac{e^{\\xi}}{6}x^3$。取 $x=0.1$，多项式部分 $1+0.1+0.005=1.105$，而 $e^{0.1}\\approx 1.10517$，二者很接近。',
    pitfall: '不要丢掉余项就写成等号，除非题目明确只要近似多项式，或已经说明是无穷级数在收敛范围内的和。',
    related: ['derivative', 'lagrange']
  },
  {
    id: 'antideriv',
    title: '原函数',
    aliases: ['原函数'],
    kind: '定义',
    definition: '在区间 $I$ 上，若对每个 $x\\in I$ 都有 $F\'(x)=f(x)$，称 $F$ 是 $f$ 在 $I$ 上的一个原函数。同一区间上，一个函数的原函数之间相差一个常数：若 $F\'=G\'=f$，则 $F-G$ 为常数。',
    conditions: '连续函数一定有原函数，这是定理，是充分条件，不是原函数的定义。定义只看「导数等于 $f$」。',
    examples: '$F(x)=x^3/3$ 是 $f(x)=x^2$ 在 $\全体实数$ 上的一个原函数，因为 $F\'(x)=x^2$。$x^3/3+5$ 也是原函数。',
    pitfall: '原函数是一条条具体的函数，不定积分是全体原函数组成的函数族，二者不要混用名称。',
    related: ['indefinite', 'definite', 'derivative']
  },
  {
    id: 'indefinite',
    title: '不定积分',
    aliases: ['不定积分'],
    kind: '定义',
    definition: '$f$ 的全体原函数叫做 $f$ 的不定积分，记 $\\int f(x)\\,\\mathrm{d}x=F(x)+C$，其中 $F$ 是一个原函数，$C$ 是任意常数。不定积分是函数族；定积分在给定上下限后是一个数。',
    conditions: '要在一个区间上谈论原函数。求完不定积分，可以用求导还原检查。',
    examples: '$\\int 2x\\,\\mathrm{d}x=x^2+C$。还原：$(x^2+C)\'=2x$。$\\int \\cos x\\,\\mathrm{d}x=\\sin x+C$。',
    pitfall: '不要漏掉 $+C$。不定积分没有上下限，不能把它直接写成一个数。',
    related: ['antideriv', 'definite']
  },
  {
    id: 'definite',
    title: '定积分',
    aliases: ['可积性', '可积', '定积分'],
    kind: '定义',
    definition: '设 $f$ 在 $[a,b]$ 上有定义。把区间分成若干份，在每份上取一点 $\\xi_i$，作和 $\\sum f(\\xi_i)\\Delta x_i$。若当最大分段长度趋向 $0$ 时，这个和的极限存在，并且与分法、取点无关，则称 $f$ 在 $[a,b]$ 上可积，该极限叫做定积分 $\\int_a^b f(x)\\,\\mathrm{d}x$。',
    conditions: '有界是黎曼可积的必要条件：无界函数在通常黎曼积分意义下不可积。在 $[a,b]$ 上连续是可积的充分条件，但不是必要条件（例如只有有限个跳跃间断的有界函数也可积）。牛顿-莱布尼茨公式是定理：若 $f$ 在 $[a,b]$ 连续，$F$ 是原函数，则 $\\int_a^b f(x)\\,\\mathrm{d}x=F(b)-F(a)$。它不是定积分的定义。',
    examples: '$\\int_0^2 3x^2\\,\\mathrm{d}x=x^3\\big|_0^2=8$。$f(x)=1/x$ 在 $(0,1]$ 无界，所以在 $[0,1]$ 上不能按普通定积分来积分。',
    pitfall: '不要把「连续」写成可积的定义，也不要把充分条件当成必要条件。计算时用牛顿-莱布尼茨，先确认条件满足。',
    related: ['indefinite', 'antideriv', 'improper', 'imvt']
  },
  {
    id: 'imvt',
    title: '积分中值定理',
    aliases: ['积分中值定理'],
    kind: '定理',
    definition: '若 $f$ 在 $[a,b]$ 上连续，则至少存在一点 $\\xi\\in[a,b]$，使 $\\int_a^b f(x)\\,\\mathrm{d}x=f(\\xi)(b-a)$。$f(\\xi)$ 可以看成 $f$ 在 $[a,b]$ 上的平均值。',
    conditions: '常用形式要求 $f$ 在闭区间上连续。这是定理，不是定积分的定义。它和拉格朗日中值定理是不同的结论，不要互相套用条件。',
    examples: '$f(x)=x$ 在 $[0,2]$ 上，$\\int_0^2 x\\,\\mathrm{d}x=2$，而 $f(\\xi)(2-0)=2\\xi$，所以 $\\xi=1$。',
    pitfall: '不要把积分中值定理里的 $\\xi$ 直接当成某次求导后的中值，二者来自不同定理。',
    related: ['definite', 'meanvalue', 'lagrange']
  },
  {
    id: 'improper',
    title: '反常积分',
    aliases: ['反常积分', '无穷积分', '瑕积分'],
    kind: '定义',
    definition: '反常积分把定积分推广到无限区间或无界函数。无穷积分例如 $\\int_a^{+\\infty}f(x)\\,\\mathrm{d}x=\\lim_{b\\to+\\infty}\\int_a^b f(x)\\,\\mathrm{d}x$，若极限存在且为有限数，称它收敛，否则称发散。瑕积分：若 $f$ 在 $a$ 附近无界，则 $\\int_a^b f(x)\\,\\mathrm{d}x=\\lim_{\\varepsilon\\to 0^+}\\int_{a+\\varepsilon}^b f(x)\\,\\mathrm{d}x$。',
    conditions: '先写成普通定积分的极限，再判断极限是否为有限数。收敛指这个极限存在且有限。',
    examples: '$\\int_1^{+\\infty}\\dfrac{1}{x^2}\\,\\mathrm{d}x=\\lim_{b\\to+\\infty}\\bigl(1-\\dfrac{1}{b}\\bigr)=1$，收敛。$\\int_1^{+\\infty}\\dfrac{1}{x}\\,\\mathrm{d}x=\\lim_{b\\to+\\infty}\\ln b=+\\infty$，发散。',
    pitfall: '不要把反常积分直接当成普通定积分计算而不写极限。形式上算出一个式子，还要检查极限是否存在。',
    related: ['definite', 'limit', 'inflarge']
  },
  {
    id: 'partial',
    title: '偏导数',
    aliases: ['偏导数'],
    kind: '定义',
    definition: '多元函数对一个自变量求导、其余自变量暂时看作常量，得到的导数叫偏导数。例如 $z=f(x,y)$ 在 $(x_0,y_0)$ 对 $x$ 的偏导数是 $f_x(x_0,y_0)=\\lim_{\\Delta x\\to 0}\\dfrac{f(x_0+\\Delta x,y_0)-f(x_0,y_0)}{\\Delta x}$，前提是这个极限存在。',
    conditions: '偏导数存在并不等于函数连续，也不等于可微。不要用一元里「可导一定连续」去套偏导数。',
    examples: '$f(x,y)=x^2 y$，则 $f_x=2xy$，$f_y=x^2$。在点 $(1,2)$，$f_x=4$，$f_y=1$。',
    pitfall: '求 $f_x$ 时把 $y$ 当作常数，求 $f_y$ 时把 $x$ 当作常数。两个偏导数都存在，还远不能推出可微。',
    related: ['totaldiff', 'directional', 'gradient', 'derivative']
  },
  {
    id: 'totaldiff',
    title: '全微分',
    aliases: ['全微分'],
    kind: '定义',
    definition: '二元函数 $z=f(x,y)$ 在 $(x_0,y_0)$ 可微，是指存在 $A,B$，使得 $\\Delta z=A\\Delta x+B\\Delta y+o\\bigl(\\sqrt{(\\Delta x)^2+(\\Delta y)^2}\\bigr)$（当 $(\\Delta x,\\Delta y)\\to(0,0)$）。此时 $\\mathrm{d}z=A\\Delta x+B\\Delta y$，并且 $A=f_x$、$B=f_y$。',
    conditions: '两个偏导数存在，不是可微的充分条件。若偏导数在该点的某邻域存在，并且在该点连续，则函数在该点可微：这是充分条件，不是必要条件。不要把「两个偏导数存在」写成可微的定义，也不要把一元的「可微⇔可导」套过来。',
    examples: '$f(x,y)=x^2+y^2$ 在 $(1,2)$，$\\mathrm{d}z=2x\\,\\mathrm{d}x+2y\\,\\mathrm{d}y=2\\,\\mathrm{d}x+4\\,\\mathrm{d}y$。',
    pitfall: '全微分是增量的线性主部。没有写明高阶无穷小，就不能把 $f_x\\Delta x+f_y\\Delta y$ 直接叫做可微。',
    related: ['partial', 'differential', 'directional', 'gradient']
  },
  {
    id: 'directional',
    title: '方向导数',
    aliases: ['方向导数'],
    kind: '定义',
    definition: '$f$ 在点 $P_0$ 沿方向 $l$（单位向量 $\\vec{e}_l=(\\cos\\alpha,\\cos\\beta)$）的方向导数，常用定义为 $\\dfrac{\\partial f}{\\partial l}\\big|_{P_0}=\\lim_{t\\to 0^+}\\dfrac{f(P_0+t\\vec{e}_l)-f(P_0)}{t}$，若极限存在。不少书也用 $t\\to 0$（双侧）。它描述沿指定方向的变化率。',
    conditions: '若函数在该点可微，则方向导数存在，并且 $\\dfrac{\\partial f}{\\partial l}=f_x\\cos\\alpha+f_y\\cos\\beta=\nabla f\\cdot\\vec{e}_l$。可微是这条公式成立的充分条件。方向导数存在，并不能推出可微。',
    examples: '$f(x,y)=x^2+y^2$ 在 $(1,0)$ 沿 $\\vec{e}=\\bigl(\\dfrac{\\sqrt{2}}{2},\\dfrac{\\sqrt{2}}{2}\\bigr)$ 的方向导数是 $2\\cdot 1\\cdot\\dfrac{\\sqrt{2}}{2}+2\\cdot 0\\cdot\\dfrac{\\sqrt{2}}{2}=\\sqrt{2}$。',
    pitfall: '方向要先单位化。没有可微的前提，不要直接用梯度点乘去算方向导数。',
    related: ['gradient', 'partial', 'totaldiff']
  },
  {
    id: 'gradient',
    title: '梯度',
    aliases: ['梯度'],
    kind: '定义',
    definition: '可微函数 $f(x,y)$ 的梯度是向量 $\nabla f=(f_x,f_y)$，也写成 $\\operatorname{grad} f$。梯度方向是函数增长最快的方向，它的模等于这个最大方向导数。沿梯度的反方向，函数下降最快。',
    conditions: '把梯度与方向导数联系起来，需要函数在该点可微（至少要用到偏导数与方向导数公式成立的条件）。',
    examples: '$f(x,y)=x^2+y^2$ 在 $(1,2)$，$\nabla f=(2,4)$。沿这个方向的单位向量是 $\\bigl(\\dfrac{1}{\\sqrt{5}},\\dfrac{2}{\\sqrt{5}}\\bigr)$，最大方向导数等于 $|\nabla f|=2\\sqrt{5}$。',
    pitfall: '梯度是向量，偏导数是它的分量。不要把「梯度等于某个数」和模长、方向混在一起说。',
    related: ['directional', 'partial', 'totaldiff']
  },
  {
    id: 'doubleint',
    title: '二重积分',
    aliases: ['二重积分', '重积分'],
    kind: '定义',
    definition: '设 $f$ 在有界闭区域 $D$ 上有定义。把 $D$ 分割成小块，作和 $\\sum f(\\xi_i,\\eta_i)\\Delta\\sigma_i$。若当各小块直径的最大值趋向 $0$ 时，这个和的极限存在且与分法、取点无关，则称该极限为 $f$ 在 $D$ 上的二重积分 $\\iint_D f(x,y)\\,\\mathrm{d}\\sigma$。',
    conditions: '在 $D$ 上连续是可积的充分条件。计算时常化为累次积分，这是定理，需要 $f$ 可积等条件，不是二重积分的定义。先对一个变量积分，再对另一个变量积分，注意上下限。',
    examples: '在矩形 $D=[0,1]\\times[0,2]$ 上，$\\iint_D 1\\,\\mathrm{d}\\sigma=2$，正好是这个矩形的面积。$\\iint_D x\\,\\mathrm{d}\\sigma=\\int_0^2\\int_0^1 x\\,\\mathrm{d}x\\,\\mathrm{d}y=1$。',
    pitfall: '不要把累次积分写成定义。交换积分次序时，必须按区域重新确定上下限。',
    related: ['definite']
  },
  {
    id: 'ode',
    title: '微分方程',
    aliases: ['常微分方程', '微分方程'],
    kind: '定义',
    definition: '微分方程是含有未知函数导数（或微分）的方程。只含一个自变量的叫做常微分方程。方程中出现的最高阶导数的阶，叫做方程的阶。通解含有与阶数相应的任意常数；用定解条件定下常数后，得到特解。',
    conditions: '求解前先确认方程的类型和阶。不是每条含 $y\'$ 的式子都有初等解。存在唯一性需要方程和初值满足相应条件，那是定理，不是微分方程的定义。',
    examples: '$y\'=2x$ 是一阶方程，通解是 $y=x^2+C$。若还要求 $y(0)=1$，则 $C=1$，特解是 $y=x^2+1$。$y\'\'+y=0$ 是二阶方程，通解是 $y=C_1\\cos x+C_2\\sin x$。',
    pitfall: '通解里的任意常数个数要和阶一致。不要把某一个特解写成通解。',
    related: ['derivative', 'indefinite']
  }

  ];

  var BY_ID = {};
  var ALIAS = {};
  var ALIAS_LIST = [];
  var ALIAS_RE = null;

  function escRe(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function buildIndex() {
    BY_ID = {};
    ALIAS = {};
    ALIAS_LIST = [];
    ENTRIES.forEach(function (e) {
      BY_ID[e.id] = e;
      var names = [e.title].concat(e.aliases || []);
      names.forEach(function (a) {
        if (!a || ALIAS[a]) return;
        ALIAS[a] = e.id;
        ALIAS_LIST.push(a);
      });
    });
    ALIAS_LIST.sort(function (a, b) {
      return b.length - a.length || (a < b ? -1 : 1);
    });
    ALIAS_RE = ALIAS_LIST.length ? new RegExp(ALIAS_LIST.map(escRe).join('|'), 'g') : /(?!)/g;
  }
  buildIndex();

  function get(id) {
    return BY_ID[id] || null;
  }

  function idOf(alias) {
    return ALIAS[alias] || null;
  }

  function matches(text) {
    var s = String(text || '');
    var out = [];
    if (!s || !ALIAS_RE) return out;
    ALIAS_RE.lastIndex = 0;
    var m;
    while ((m = ALIAS_RE.exec(s))) {
      if (!m[0]) { ALIAS_RE.lastIndex++; continue; }
      out.push({
        start: m.index,
        end: m.index + m[0].length,
        alias: m[0],
        id: ALIAS[m[0]]
      });
    }
    return out;
  }

  var SKIP_TAGS = {
    A: 1, BUTTON: 1, SCRIPT: 1, STYLE: 1, TEXTAREA: 1, INPUT: 1,
    SELECT: 1, OPTION: 1, CODE: 1, PRE: 1, SVG: 1, MATH: 1,
    NOSCRIPT: 1, TEXTAREA: 1, ANNOTATION: 1
  };

  function hasClass(el, name) {
    if (!el) return false;
    if (el.classList && el.classList.contains) return el.classList.contains(name);
    var c = el.className;
    if (!c || typeof c !== 'string') return false;
    return (' ' + c + ' ').indexOf(' ' + name + ' ') >= 0;
  }

  function shouldSkip(el) {
    while (el && el.nodeType === 1) {
      var tag = el.tagName;
      if (tag && SKIP_TAGS[tag]) return true;
      if (hasClass(el, 'katex') || hasClass(el, 'term-link') || hasClass(el, 'no-term')) return true;
      var ns = el.namespaceURI || '';
      if (ns && ns.toLowerCase().indexOf('mathml') >= 0) return true;
      el = el.parentNode;
    }
    return false;
  }

  function linkify(root, doc) {
    if (!root) return 0;
    doc = doc || root.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc || !doc.createTreeWalker || !doc.createElement) return 0;
    var filter = null;
    if (typeof NodeFilter !== 'undefined') {
      filter = {
        acceptNode: function (node) {
          if (!node.nodeValue) return NodeFilter.FILTER_REJECT;
          if (shouldSkip(node.parentNode)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      };
    }
    var walker = doc.createTreeWalker(root, 4, filter);
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    var wrapped = 0;
    nodes.forEach(function (textNode) {
      var raw = textNode.nodeValue;
      var parts = matches(raw);
      if (!parts.length || !textNode.parentNode) return;
      var frag = doc.createDocumentFragment();
      var last = 0;
      parts.forEach(function (p) {
        if (p.start > last) frag.appendChild(doc.createTextNode(raw.slice(last, p.start)));
        var btn = doc.createElement('button');
        btn.setAttribute('type', 'button');
        btn.className = 'term-link';
        btn.setAttribute('data-term', p.id);
        btn.textContent = p.alias;
        btn.setAttribute('aria-label', '查看「' + p.alias + '」的定义');
        frag.appendChild(btn);
        last = p.end;
        wrapped++;
      });
      if (last < raw.length) frag.appendChild(doc.createTextNode(raw.slice(last)));
      textNode.parentNode.replaceChild(frag, textNode);
    });
    return wrapped;
  }

  var api = {
    entries: ENTRIES,
    size: ENTRIES.length,
    get: get,
    idOf: idOf,
    matches: matches,
    linkify: linkify,
    aliases: ALIAS_LIST.slice()
  };
  root.Glossary = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
