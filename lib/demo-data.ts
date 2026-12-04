import type {
  ExampleBankItem,
  KnowledgeGraph,
  KnowledgeNode,
  MistakeRecord,
  StudyLibrary,
  Subject,
} from "@/lib/types";

export const SUBJECT_COLORS = [
  "#10B981",
  "#3B82F6",
  "#8B5CF6",
  "#F59E0B",
  "#F43F5E",
  "#06B6D4",
  "#84CC16",
  "#EC4899",
];

const NOW = "2026-05-18T09:00:00.000Z";

function node(
  id: string,
  name: string,
  parent_id: string | null,
  extra: Partial<KnowledgeNode> = {},
): KnowledgeNode {
  return { id, name, parent_id, type: "knowledge", ...extra };
}

const functionGraphNodes: KnowledgeNode[] = [
  node("fx-root", "第一章 函数与极限", null, {
    note: "本章是微积分的入口：先建立函数语言，再用极限描述“无限接近”的过程。",
    definition:
      "函数描述两个非空数集之间的确定对应关系；极限描述自变量趋近某值时函数值或数列项的变化趋势。",
    properties: ["对应关系必须唯一", "极限关注趋近过程，不关注该点是否取到", "连续性是极限存在且等于函数值"],
  }),
  node("fx-concept", "函数的概念", "fx-root", {
    note: "重点掌握定义域、值域、对应法则三要素。",
    definition:
      "设 A、B 为非空数集，若对 A 中任意 x，按法则 f 有唯一确定的 y 与之对应，则称 f 为从 A 到 B 的函数。",
    properties: ["定义域优先", "同一函数要求定义域与对应法则都相同", "分段函数仍是一个函数"],
    examples: [
      {
        id: "fx-ex-1",
        question: "求函数 f(x)=√(x-1)+1/(x-3) 的定义域。",
        answer: "需 x-1≥0 且 x-3≠0，所以定义域为 [1,3)∪(3,+∞)。",
        source: "seed",
      },
      {
        id: "fx-ex-2",
        question: "判断 f(x)=x 与 g(x)=x²/x 是否为同一函数。",
        answer: "不是。g 的定义域缺少 x=0，与 f 的定义域不同。",
        source: "seed",
      },
    ],
  }),
  node("fx-example", "例题：求函数定义域", "fx-concept", {
    type: "example",
    note: "这是典型的“先列限制条件，再取交集”题。",
    examples: [
      {
        id: "fx-ex-node-1",
        question: "求 f(x)=ln(2-x)+√(x+1) 的定义域。",
        answer: "需 2-x>0 且 x+1≥0，得 -1≤x<2，定义域为 [-1,2)。",
        source: "seed",
      },
    ],
  }),
  node("fx-property", "函数的性质", "fx-root", {
    note: "单调性、奇偶性、周期性、有界性，是后续画图和求极值的工具。",
    definition: "函数的整体性质，用于描述函数值随自变量变化的规律。",
    properties: ["单调性可借助导数判断", "奇函数图像关于原点对称", "偶函数图像关于 y 轴对称"],
  }),
  node("fx-monotonic", "单调性", "fx-property", {
    note: "定义法证明单调性时，作差后一定要因式分解到能判断符号。",
    definition:
      "若区间 I 上任意 x₁<x₂ 都有 f(x₁)<f(x₂)，则 f 在 I 上严格单调递增。",
    properties: ["定义法：取值、作差、变形、定号", "导数法：f'(x)>0 则递增"],
  }),
  node("fx-parity", "奇偶性", "fx-property", {
    note: "先看定义域是否关于原点对称，再看 f(-x) 与 f(x) 的关系。",
    definition:
      "若 f(-x)=f(x) 则 f 为偶函数；若 f(-x)=-f(x) 则 f 为奇函数。",
    properties: ["定义域必须关于原点对称", "奇函数若在 0 处有定义，则 f(0)=0"],
  }),
  node("fx-sequence", "数列极限", "fx-root", {
    note: "ε-N 语言是本章第一个难点，抓住“任意 ε > 0，存在 N”的顺序。",
    definition:
      "若对任意 ε>0，总存在正整数 N，使 n>N 时 |aₙ-A|<ε，则称数列 {aₙ} 收敛于 A。",
    properties: ["收敛数列的极限唯一", "收敛数列必有界", "子列收敛于同一极限"],
  }),
  node("fx-epsilon", "极限的 ε-N 定义", "fx-sequence", {
    note: "考试中常用来证明极限，关键是找到 N 与 ε 的关系。",
    definition:
      "∀ε>0，∃N∈N*，当 n>N 时，|aₙ-A|<ε。",
  }),
  node("fx-converge", "收敛数列的性质", "fx-sequence", {
    note: "唯一性、有界性、保号性，是后续极限运算的基础。",
    properties: ["极限唯一", "收敛必有界", "保号性：极限为正，则足够靠后的项为正"],
  }),
  node("fx-limit", "函数极限", "fx-root", {
    note: "注意左右极限：只有左右极限存在且相等，函数极限才存在。",
    definition:
      "当 x 无限趋近 x₀ 时，f(x) 无限趋近 A，则称 A 为 f 在 x₀ 处的极限。",
    properties: ["左右极限相等是极限存在的充要条件", "极限与函数在该点是否有定义无关"],
  }),
];

const derivativeGraphNodes: KnowledgeNode[] = [
  node("dx-root", "第二章 导数与微分", null, {
    note: "导数刻画瞬时变化率，微分刻画局部线性近似。",
    definition: "导数是从平均变化率取极限得到的瞬时变化率。",
    properties: ["可导必连续，连续不一定可导", "导数几何意义是切线斜率"],
  }),
  node("dx-def", "导数的定义", "dx-root", {
    note: "用定义求导时，分子是 f(x₀+Δx)-f(x₀)，分母是 Δx。",
    definition:
      "f'(x₀)=lim(Δx→0)[f(x₀+Δx)-f(x₀)]/Δx，若该极限存在。",
    examples: [
      {
        id: "dx-ex-1",
        question: "用定义求 f(x)=x² 在 x=1 处的导数。",
        answer: "f'(1)=lim(Δx→0)[(1+Δx)²-1]/Δx=lim(2+Δx)=2。",
        source: "seed",
      },
    ],
  }),
  node("dx-example", "例题：用定义求导", "dx-def", {
    type: "example",
    note: "先展开，再约去 Δx，最后令 Δx→0。",
    examples: [
      {
        id: "dx-ex-node-1",
        question: "用定义求 f(x)=1/x 在 x=2 处的导数。",
        answer: "f'(2)=lim(Δx→0)[1/(2+Δx)-1/2]/Δx=-1/4。",
        source: "seed",
      },
    ],
  }),
  node("dx-rules", "求导法则", "dx-root", {
    note: "四则运算、复合函数、反函数求导要形成条件反射。",
    definition: "由基本初等函数导数与运算法则计算复杂函数导数。",
    properties: ["(uv)'=u'v+uv'", "(u/v)'=(u'v-uv')/v²", "链式法则 dy/dx=dy/du·du/dx"],
  }),
  node("dx-product", "乘积法则", "dx-rules", {
    note: "乘积法则不是分别求导再相乘。",
    properties: ["(uv)' = u'v + uv'"],
  }),
  node("dx-chain", "链式法则", "dx-rules", {
    note: "复合函数求导，一层一层剥开，别漏乘内层导数。",
    definition: "若 y=f(u), u=g(x)，则 dy/dx=f'(u)g'(x)。",
  }),
  node("dx-high", "高阶导数", "dx-root", {
    note: "求二阶导时，先化简一阶导可减少错误。",
    definition: "导数的导数称为二阶导数，记作 f''(x) 或 d²y/dx²。",
  }),
  node("dx-diff", "微分", "dx-root", {
    note: "微分用于近似计算和误差估计。",
    definition: "dy=f'(x)dx，是函数增量的线性主部。",
    properties: ["可微与可导等价", "近似公式 f(x₀+Δx)≈f(x₀)+f'(x₀)Δx"],
  }),
  node("dx-diff-example", "例题：微分近似计算", "dx-diff", {
    type: "example",
    note: "选取靠近目标值的 x₀，使 f(x₀) 易算。",
    examples: [
      {
        id: "dx-diff-node-1",
        question: "用微分近似计算 √1.02。",
        answer: "取 f(x)=√x, x₀=1, Δx=0.02，f≈1+0.5×0.02=1.01。",
        source: "seed",
      },
    ],
  }),
];

const integralGraphNodes: KnowledgeNode[] = [
  node("int-root", "第三章 一元函数积分学", null, {
    note: "积分是微分的逆运算，也是“无限求和”的工具。",
    definition: "不定积分求原函数，定积分求面积与累积量。",
  }),
  node("int-indef", "不定积分", "int-root", {
    note: "结果一定不要漏 +C。",
    definition: "若 F'(x)=f(x)，则 ∫f(x)dx=F(x)+C。",
  }),
  node("int-sub", "换元积分法", "int-indef", {
    note: "换元后要同时换 dx，并注意回代。",
    properties: ["第一类换元（凑微分）", "第二类换元（三角代换、根式代换）"],
  }),
  node("int-parts", "分部积分法", "int-indef", {
    note: "选择 u 的顺序：反、对、幂、指、三。",
    definition: "∫u dv = uv - ∫v du。",
  }),
  node("int-parts-example", "例题：分部积分", "int-parts", {
    type: "example",
    note: "多项式乘指数函数，令 u=多项式。",
    examples: [
      {
        id: "int-parts-node-1",
        question: "求 ∫x eˣ dx。",
        answer: "令 u=x, dv=eˣdx，得 ∫x eˣdx=x eˣ-eˣ+C。",
        source: "seed",
      },
    ],
  }),
  node("int-def", "定积分", "int-root", {
    note: "定积分是一个数，不是函数族。",
    definition: "定积分是黎曼和的极限，几何上表示曲边梯形面积。",
  }),
  node("int-newton", "牛顿-莱布尼茨公式", "int-def", {
    note: "计算定积分的核心公式。",
    definition: "若 F'(x)=f(x)，则 ∫ₐᵇ f(x)dx=F(b)-F(a)。",
  }),
  node("int-application", "定积分的应用", "int-def", {
    note: "面积、体积、弧长、物理量都可建模为定积分。",
    properties: ["平面图形面积", "旋转体体积", "变力做功"],
  }),
];

const physicsNodes: KnowledgeNode[] = [
  node("phy-root", "第一章 质点力学", null, {
    note: "先建立运动描述，再用牛顿定律解释运动变化。",
    definition: "研究质点位置随时间变化及其原因的学科分支。",
  }),
  node("phy-kinematics", "运动学基础", "phy-root", {
    note: "位移是矢量，路程是标量，不能混用。",
    definition: "用位置、位移、速度、加速度描述物体运动。",
    properties: ["v=dr/dt", "a=dv/dt", "匀变速直线运动公式"],
  }),
  node("phy-velocity", "位移与速度", "phy-kinematics", {
    note: "平均速度与瞬时速度不同。",
    definition: "位移对时间的变化率是速度。",
  }),
  node("phy-acceleration", "加速度", "phy-kinematics", {
    note: "加速度方向与速度方向不一定相同。",
    definition: "速度对时间的变化率。",
  }),
  node("phy-newton", "牛顿运动定律", "phy-root", {
    note: "受力分析是解题第一步，画隔离体图。",
    definition: "力是改变物体运动状态的原因。",
  }),
  node("phy-second", "牛顿第二定律", "phy-newton", {
    note: "ΣF=ma 是矢量式，要分方向列方程。",
    definition: "物体加速度与合外力成正比，与质量成反比。",
  }),
  node("phy-inertial", "惯性系", "phy-newton", {
    note: "牛顿定律只在惯性系中成立。",
    definition: "牛顿第一定律成立的参考系。",
  }),
  node("phy-momentum", "动量守恒", "phy-root", {
    note: "先判断系统所受合外力是否为零。",
    definition: "系统不受外力或合外力为零时，总动量保持不变。",
  }),
  node("phy-example", "例题：碰撞中的动量守恒", "phy-momentum", {
    type: "example",
    note: "完全非弹性碰撞后两物体共速。",
    examples: [
      {
        id: "phy-ex-node-1",
        question: "质量 m 以速度 v 撞击静止质量 2m 的物体并粘在一起，求共同速度。",
        answer: "由动量守恒 mv=(m+2m)v'，得 v'=v/3。",
        source: "seed",
      },
    ],
  }),
];

const linearNodes: KnowledgeNode[] = [
  node("la-root", "第一章 矩阵与行列式", null, {
    note: "矩阵是线性变换的表示，行列式刻画体积伸缩与可逆性。",
    definition: "矩阵是按矩形排列的数表；行列式是由方阵确定的数。",
  }),
  node("la-matrix", "矩阵运算", "la-root", {
    note: "矩阵乘法不满足交换律。",
    definition: "矩阵加法、数乘、乘法、转置等代数运算。",
    properties: ["(AB)C=A(BC)", "AB≠BA", "(AB)ᵀ=BᵀAᵀ"],
  }),
  node("la-matrix-example", "例题：矩阵乘法", "la-matrix", {
    type: "example",
    note: "先检查维度：左矩阵列数等于右矩阵行数。",
    examples: [
      {
        id: "la-ex-node-1",
        question: "设 A 为 2×3 矩阵，B 为 3×2 矩阵，求 AB 的维度。",
        answer: "AB 为 2×2 矩阵。",
        source: "seed",
      },
    ],
  }),
  node("la-determinant", "行列式", "la-root", {
    note: "行列式为 0 等价于矩阵不可逆。",
    definition: "方阵对应的一个标量，几何上表示线性变换的体积伸缩因子。",
  }),
  node("la-det-property", "行列式性质", "la-determinant", {
    note: "交换两行变号，某行乘 k 则行列式乘 k。",
    properties: ["|Aᵀ|=|A|", "|AB|=|A||B|", "两行相同则行列式为 0"],
  }),
  node("la-inverse", "逆矩阵", "la-root", {
    note: "求逆可用伴随矩阵或初等行变换。",
    definition: "若 AB=BA=I，则 B 为 A 的逆矩阵，记作 A⁻¹。",
    properties: ["A 可逆 ⇔ |A|≠0", "(AB)⁻¹=B⁻¹A⁻¹"],
  }),
];

function graph(
  id: string,
  subjectId: string,
  name: string,
  nodes: KnowledgeNode[],
): KnowledgeGraph {
  return {
    id,
    subjectId,
    name,
    nodes,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

const subjects: Subject[] = [
  { id: "subj-math", name: "高等数学", color: "#10B981", createdAt: NOW },
  { id: "subj-physics", name: "大学物理", color: "#3B82F6", createdAt: NOW },
  { id: "subj-linear", name: "线性代数", color: "#8B5CF6", createdAt: NOW },
];

const graphs: KnowledgeGraph[] = [
  graph("graph-fx", "subj-math", "函数与极限", functionGraphNodes),
  graph("graph-dx", "subj-math", "导数与微分", derivativeGraphNodes),
  graph("graph-int", "subj-math", "一元函数积分学", integralGraphNodes),
  graph("graph-phy", "subj-physics", "质点力学", physicsNodes),
  graph("graph-la", "subj-linear", "矩阵与行列式", linearNodes),
];

const exampleBank: ExampleBankItem[] = [
  {
    id: "bank-demo-1",
    graphId: "graph-fx",
    nodeId: "fx-concept",
    nodeName: "函数的概念",
    question: "求 f(x)=√(4-x²) 的定义域。",
    answer: "需 4-x²≥0，得 -2≤x≤2，定义域为 [-2,2]。",
    source: "homework",
    createdAt: NOW,
  },
  {
    id: "bank-demo-2",
    graphId: "graph-dx",
    nodeId: "dx-chain",
    nodeName: "链式法则",
    question: "求 y=sin(3x) 的导数。",
    answer: "y'=3cos(3x)。",
    source: "homework",
    createdAt: NOW,
  },
];

export function buildDemoLibrary(): StudyLibrary {
  return JSON.parse(
    JSON.stringify({
      subjects,
      graphs,
      activeSubjectId: "subj-math",
      activeGraphId: "graph-fx",
      exampleBank,
    }),
  ) as StudyLibrary;
}

export function createLibraryFromLegacy(
  legacyNodes: KnowledgeNode[],
): StudyLibrary {
  if (legacyNodes.length === 0) {
    return {
      subjects: [],
      graphs: [],
      activeSubjectId: "",
      activeGraphId: "",
      exampleBank: [],
    };
  }

  const subject: Subject = {
    id: "subj-migrated",
    name: "我的科目",
    color: "#10B981",
    createdAt: NOW,
  };
  const migrated: KnowledgeGraph = {
    id: "graph-migrated",
    subjectId: subject.id,
    name: "导入的知识树",
    nodes: legacyNodes.map((item) => ({
      ...item,
      type: item.type ?? "knowledge",
      note: item.note ?? "",
    })),
    createdAt: NOW,
    updatedAt: NOW,
  };

  return {
    subjects: [subject],
    graphs: [migrated],
    activeSubjectId: subject.id,
    activeGraphId: migrated.id,
    exampleBank: [],
  };
}

export const DEMO_ANALYTICS = {
  weeks: [
    { label: "第 1 周", mistakes: 3, corrected: 2 },
    { label: "第 2 周", mistakes: 5, corrected: 3 },
    { label: "第 3 周", mistakes: 4, corrected: 4 },
    { label: "第 4 周", mistakes: 7, corrected: 4 },
    { label: "第 5 周", mistakes: 5, corrected: 4 },
    { label: "第 6 周", mistakes: 8, corrected: 6 },
    { label: "第 7 周", mistakes: 6, corrected: 5 },
    { label: "第 8 周", mistakes: 4, corrected: 4 },
  ],
  categories: [
    { name: "计算粗心", value: 9, color: "#F59E0B" },
    { name: "概念不清", value: 6, color: "#8B5CF6" },
    { name: "审题偏差", value: 4, color: "#3B82F6" },
    { name: "步骤跳步", value: 3, color: "#F43F5E" },
    { name: "题型不熟", value: 2, color: "#06B6D4" },
  ],
  totalMistakes: 24,
  correctedRate: 71,
  activeDays: 18,
};

export const DEMO_REPORT_MISTAKES: MistakeRecord[] = [
  {
    id: "demo-mistake-1",
    createdAt: "2026-05-10T09:00:00.000Z",
    image: "",
    question: "求 f(x)=x²-4x+3 在 [0,3] 上的最值。",
    standardAnswer: "最小值为 -1，最大值为 3。",
    knowledgePoint: "二次函数最值",
    difficulty: "基础",
    diagnosis: {
      summary: "移项时漏掉负号，导致最值判断反向。",
      errorType: "计算粗心",
      whereStuck: "配方后代入端点时符号写错。",
      steps: [
        { step: "配方得到 (x-2)²-1", status: "correct", comment: "配方正确。" },
        { step: "代入端点 0 和 3", status: "wrong", comment: "符号写错。" },
        { step: "比较端点与顶点", status: "stuck", comment: "因数值错误无法判断。" },
      ],
      annotations: [],
      correctSolution: ["f(x)=(x-2)²-1", "最小值 -1，最大值 3"],
      advice: "每写完一行回代检查符号。",
    },
  },
  {
    id: "demo-mistake-2",
    createdAt: "2026-05-12T09:00:00.000Z",
    image: "",
    question: "求 y=sin(2x+π/3) 的单调递增区间。",
    standardAnswer: "令 -π/2+2kπ≤2x+π/3≤π/2+2kπ。",
    knowledgePoint: "复合函数单调性",
    difficulty: "中等",
    diagnosis: {
      summary: "把复合函数单调区间与内层函数混淆，忽略系数 2。",
      errorType: "概念不清",
      whereStuck: "解不等式时忘记同步除以 2。",
      steps: [
        { step: "写出内层角的范围", status: "correct", comment: "范围正确。" },
        { step: "解出 x 的区间", status: "wrong", comment: "端点没有除以 2。" },
        { step: "写成区间形式", status: "stuck", comment: "区间长度错误。" },
      ],
      annotations: [],
      correctSolution: ["先求 2x+π/3 的范围", "再解 x 的范围", "写成 k∈Z 的区间"],
      advice: "换元后先解出整体范围，再回代求 x。",
    },
  },
  {
    id: "demo-mistake-3",
    createdAt: "2026-05-15T09:00:00.000Z",
    image: "",
    question: "计算 ∫x eˣ dx。",
    standardAnswer: "x eˣ-eˣ+C。",
    knowledgePoint: "分部积分",
    difficulty: "中等",
    diagnosis: {
      summary: "分部积分选择 u、dv 的顺序不当，导致越积越复杂。",
      errorType: "题型不熟",
      whereStuck: "把 eˣ 设为 u，积分后阶数升高。",
      steps: [
        { step: "选择 u=x, dv=eˣdx", status: "correct", comment: "选择合理。" },
        { step: "套用分部积分公式", status: "stuck", comment: "原题中选反了。" },
        { step: "整理结果", status: "wrong", comment: "漏掉 +C。" },
      ],
      annotations: [],
      correctSolution: ["∫x eˣdx=x eˣ-∫eˣdx", "=x eˣ-eˣ+C"],
      advice: "记住“反对幂指三”选择 u 的顺序。",
    },
  },
];
