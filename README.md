# 知序 · AI 个性化学习工作台

一个真实可运行的 AI 学习系统：**科目 / 图谱管理、XMind 式知识树、AI 自动解题与错题诊断、作业批改、课件解析、学情长文报告**。

> 当前版本为全站重构版：左侧微信/QQ 风格科目侧边栏 + 顶部六栏导航 + React Flow 可折叠树状知识图谱。
>
> 运行时 **没有 Mock 接口**：文件解析、OCR、知识提取、解题、批改、出题、报告都走真实后端 API。  
> 学情分析的默认趋势图按需求使用**演示数据**，页面有明确标注。

---

## 一、3 分钟运行（Windows 零基础）

### 1. 打开项目

资源管理器地址栏输入：

```text
E:\Deepseek\ai-learning-assistant
```

回车进入。

### 2. 打开 CMD

点击文件夹上方地址栏，输入 `cmd`，回车。

> 建议用 CMD。部分电脑的 PowerShell 会拦截 `npm.ps1`。

### 3. 安装依赖（只做一次）

```bat
npm install
```

等待 2～5 分钟，看到 `added xxx packages` 即成功。

### 4. 启动

```bat
npm run dev
```

看到：

```text
▲ Next.js 14.2.35
- Local: http://localhost:3000
✓ Ready
```

### 5. 打开网页

浏览器访问：

```text
http://localhost:3000
```

### 6. 配置模型

右上角 **“设置 API Key”**：

| 服务商 | Base URL | 文本模型 | 视觉模型 |
| --- | --- | --- | --- |
| **通义千问（默认）** | `https://ws-ug0f2h787944rrbw.cn-beijing.maas.aliyuncs.com/compatible-mode/v1` | `qwen3.7-plus` | `qwen3-vl-plus` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` | 留空 |
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` | `gpt-4o-mini` |

- 首次打开默认选中 **通义千问**，并填入上面的百炼专属地址；如果地址不同，请改成你自己的专属地址。
- **本地代理默认留空**。没有代理时不要填写任何地址，避免用户打开网页时网络冲突。
- **错题诊断、作业批改、扫描版 PDF** 必须填写视觉模型。
- 普通图片知识提取优先使用浏览器 OCR，不消耗视觉额度。
- Key 只保存在浏览器 `localStorage`，请求时经本机 Next.js 后端转发。

### 7. 本地代理（可选，默认留空）

只有本机确实需要通过代理访问 OpenAI 时才填写。下面是示例，不是默认值：

**方式 A（推荐，界面配置）**

右上角“设置 API Key” → **本地代理（可选）** 填：

```text
http://127.0.0.1:7890
```

保存后，后端所有模型请求（测试连接、解析、诊断、批改、报告）都会走 `undici ProxyAgent`。

**方式 B（环境变量）**

把 [.env.example](.env.example) 复制为 `.env.local`：

```bat
copy .env.example .env.local
```

或直接在启动前设置：

```bat
set HTTPS_PROXY=http://127.0.0.1:7890
set HTTP_PROXY=http://127.0.0.1:7890
npm run dev
```

优先级：设置页代理 > `PROXY_URL` > `HTTPS_PROXY` / `HTTP_PROXY`。

> 只支持 HTTP/HTTPS 代理，不支持 `socks5://`。请确认代理软件已开启“允许局域网连接 / HTTP 代理”，并测试 `http://127.0.0.1:7890` 可访问。

---

## 二、全局布局

### 左侧科目 / 图谱侧边栏

- 仿微信 / QQ 的深色侧边栏。
- **科目**：切换不同课程；右侧 `+` 新建科目。
- **图谱**：显示当前科目下的知识图谱；右侧 `+` 新建图谱。
- 新建科目会自动附带一个空白“默认图谱”。
- 手机端点击顶栏左上角菜单按钮，打开抽屉式侧边栏。
- 选中状态、科目颜色、图谱节点数实时同步。
- 所有数据自动保存到浏览器。

### 顶部七个 Tab

1. 工作台
2. 知识树
3. 错题本
4. 作业录入
5. 课件录入
6. 典型题库
7. 学情分析

右上角保留 **设置 API Key**。

---

## 三、七个页面

### 1. 工作台：资料 → 当前图谱

- 上传最多 10 张图片，或 1 个 50MB 以内的 PDF。
- 真实预览、PDF 弹窗预览、旋转/裁剪占位提示。
- 图片使用浏览器 Tesseract.js OCR；扫描版 PDF 使用服务端页面渲染 + 视觉模型。
- 大模型提取章节/知识点 JSON，右侧可编辑、去重合并。
- 保存时追加到**左侧当前选中的图谱**。

### 2. 知识树：React Flow 可折叠树

- 使用 `@xyflow/react` + `dagre` 实现 XMind 式左→右逻辑树。
- **默认只显示第一层**，点击节点右侧 `+` 逐层展开，`−` 收起。
- Dagre 自动布局，节点不重叠；画布可缩放、拖动。
- 鼠标悬浮节点显示带阴影的备注 Tooltip（Portal 渲染，不会被画布裁剪）。
- 右侧详情：
  - 备注编辑与保存
  - 定义 / 性质 / 定理 / 公式
  - 例题列表
  - 相似题检索
  - AI 对话
- 相似题检索会搜索当前图谱的例题节点 + 例题库。
  - 检索不到时显示 **“题库无相似题”**。
  - 旁边出现 **“✨ 让 AI 现场编题”**，真实调用文本模型生成新题并收进当前知识点例题列表。
- 例题节点为黄色，知识点节点为白/绿色。

### 3. 错题本：AI 全自动

完全移除了手动标准答案输入框。流程：

1. 拍照或上传错题。
2. 点击 **AI 诊断**。
3. 后端 `/api/solve` 先生成：
   - AI 识别出的题目
   - AI 标准答案
   - 知识点 / 难度
4. 右侧展示 AI 标准答案，带 **✏️ 人工修正**：
   - 可进入编辑模式修改答案。
   - 修改后提示“当前诊断基于旧答案”，支持重新诊断。
5. 后端 `/api/diagnose` 再对照图片逐步骤判断：
   - 核心诊断
   - 具体卡点
   - 分步状态（正确 / 算错 / 卡点）
   - 图片编号批注
   - 正确解法与练习建议
6. 保存到错题本（本地，`question_type="wrong"`）。
7. 点击左侧照片可打开全屏 Lightbox；点击答案卡片右上角 **🔍 放大阅读** 可大字号滚动查看解析。

### 4. 作业录入：AI 批改 + 例题库 + 典型题库

- 上传整页作业照片，不需要输入答案。
- `/api/grade` 先判断整页是否 **100% 完全正确**，再逐题识别：
  - 题目、学生答案、正确答案
  - 对 / 错、批注、知识点
  - 整页得分与建议
  - `fully_correct` / `fullyCorrect`
- **完全正确**时：
  - 摘要卡片变绿色，显示 **“100 分 / 回答完全正确”**。
  - 底部出现 **✅ 存入典型题库** 按钮。
- **有错误**时：
  - 错题自动写入原有错题本，`question_type="wrong"`。
  - 不显示典型题库按钮。
- 做对的题目仍会自动归入例题库：
  - 显示“已自动将 N 道正确题目归入例题库”。
  - 能匹配当前图谱知识点时，同步追加到该节点的例题列表。
  - 页面下方展示最近进入例题库的题目。
- 左侧照片可点击全屏放大；右上角 **🔍 放大阅读** 打开整页批改解析。

### 5. 课件录入：分批提取 + 智能合并

- 支持 PDF、PPTX（旧版 `.ppt` 请另存为 PDF/PPTX）。
- 上传后可选择：
  - **指定页码**：例如第 1～10 页；
  - **按文件分批**：从第 1 页开始，每批最多 30 页自动推进。
- 服务端：
  - 文字型 PDF：`pdfjs-dist` 按页提取文字；
  - **扫描版 PDF**：`pdfjs-dist` 只渲染本批页码为 PNG，逐页发送视觉模型；
  - PPTX：`jszip` 按幻灯片提取文字。
- 每批 Prompt 强制返回严格 JSON 数组：
  - `level`: 1/2/3/4
  - `type`: `chapter` / `section` / `point`
  - `name`
  - `parent_name`
  - `node_kind`: `knowledge` / `example`
  - `definition` / `properties` / `theorems` / `formulas`
  - `example_question` / `example_answer`
- 第一批完成并自动写入后，底部出现 **⏭️ 继续提取下一批**。
- 第二批不会覆盖旧树：
  - 后端 `mergeBatchIntoTree()` 按 `name + level` 精确匹配；
  - 找到同名同层节点：把详情和子节点挂载到现有节点下，不重复建节点；
  - 找不到父节点：作为新的一级节点追加；
  - 找到父节点：挂到该父节点下面。
- 合并后返回完整树，前端直接更新右侧预览并自动保存。
- 每批会显示：
  - 页码范围、总页数；
  - `正在渲染第 2/10 页…`
  - `正在识别第 2/10 页…`
  - 新增 / 合并节点数量；
  - 是否还有下一批。
- 每个知识点强制尽量提取定义、性质、定理、公式；例题保持黄色。
- 解析完成后自动写入当前图谱，点击知识树节点即可秒出详情。
- 扫描版单批最多 30 页；下一页批次可继续。

### 5.1 数学公式渲染

- 前端统一使用 `react-markdown + remark-math + rehype-katex + katex`。
- 渲染前自动归一化：
  - `\( ... \)` → `$ ... $`
  - `\[ ... \]` → `$$ ... $$`
- 后端所有 System Prompt 强制要求模型只使用 `$` / `$$`。
- 公式统一由 KaTeX 渲染，不再显示 `\(x\)` 这类乱码。

### 5.2 Lightbox 全屏放大

- 错题本、作业录入的左侧原图：点击打开黑色全屏遮罩，图片按视口比例居中放大；点击遮罩或右上角关闭。
- 右侧答案卡片右上角 **🔍 放大阅读**：打开大字号 Markdown 阅读层，支持长文滚动、KaTeX 公式；点击遮罩、关闭按钮或 Esc 退出。
- 组件：`components/Lightbox.tsx`，使用 Portal + 锁滚动 + 键盘 Esc。

### 6. 典型题库

- 顶部新增 **典型题库** Tab。
- 只收录作业批改中 `fully_correct=true` 的题目。
- 字段：
  - `question_type="typical"`
  - 原图、题目、标准答案、解析、知识点、来源、时间
- 支持：
  - 搜索题目 / 知识点；
  - 点击原图全屏查看；
  - **放大解析** 大字号阅读；
  - 删除。
- 存储：`localStorage["zhixu.typical.v1"]`。
- 错题本记录新增 `question_type="wrong"`，典型题使用 `question_type="typical"` 区分。

### 7. 学情分析：演示趋势 + AI 长文报告

- 默认展示：
  - 近 8 周错题 / 订正趋势图（演示数据）
  - 错误类型分布（演示数据）
  - 错题总数、最高频问题、订正率、例题库数量
- 页面中央大按钮：**“生成 AI 个性分析报告”**。
- 无真实错题时会使用 3 条演示错题生成预览报告，并明确提示。
- 有真实错题时使用真实诊断记录。
- 报告包含：
  - 500～800 字长文：学习优势、计算粗心、概念不清、题型掌握、下一步建议
  - 五维雷达图
  - 维度评分与证据
  - 重复模式
  - 改进建议
  - 7 天行动方案
  - 鼓励语
- 支持导出 Markdown。

---

## 四、完整目录结构

```text
ai-learning-assistant/
├─ app/
│  ├─ api/
│  │  ├─ parse/route.ts          # 图片/PDF → 知识树，NDJSON 流式进度
│  │  ├─ courseware/route.ts     # 分批 PDF/PPTX → 层级节点 + 后端合并，NDJSON 流式进度
│  │  ├─ solve/route.ts          # 错题图片 → AI 标准答案
│  │  ├─ diagnose/route.ts       # 图片 + AI 答案 → 分步诊断
│  │  ├─ grade/route.ts          # 作业照片 → 逐题批改
│  │  ├─ question/route.ts       # 相似题无结果 → AI 现场编题
│  │  ├─ explain/route.ts        # 知识树 AI 对话
│  │  ├─ report/route.ts         # 错题 → 学情长文报告
│  │  └─ ping/route.ts           # 设置页测试连接
│  ├─ page.tsx                   # 六视图 + 科目/图谱状态 + 持久化
│  ├─ layout.tsx                 # React Flow / KaTeX 样式
│  └─ globals.css                # 主题、卡片、树、Markdown 样式
├─ components/
│  ├─ Sidebar.tsx                # 左侧科目/图谱、新建科目/图谱弹窗
│  ├─ Header.tsx                 # 七个 Tab + 设置 API Key
│  ├─ GraphTree.tsx              # React Flow + Dagre 可折叠树
│  ├─ KnowledgeTreeView.tsx      # 知识树页、备注、详情、AI 对话、相似题
│  ├─ WorkspaceView.tsx          # 工作台资料解析
│  ├─ MistakeBookView.tsx        # AI 自动解题 + 诊断 + 错题本
│  ├─ HomeworkView.tsx           # 作业批改 + 例题库 + 典型题库入口
│  ├─ TypicalQuestionsView.tsx   # 典型题库列表、搜索、原图/解析放大
│  ├─ Lightbox.tsx               # 原图 / 长文全屏 Lightbox
│  ├─ CoursewareView.tsx         # 课件上传、逐页进度、自动写入
│  ├─ AnalyticsView.tsx          # 演示图表 + AI 长文报告
│  ├─ SettingsModal.tsx          # 模型配置
│  ├─ Markdown.tsx               # Markdown / LaTeX / 行内公式
│  ├─ Modal.tsx
│  └─ Toast.tsx
├─ lib/
│  ├─ types.ts                   # 科目/图谱/节点/例题/报告类型
│  ├─ demo-data.ts               # 首次启动演示科目、知识树、学情假数据
│  ├─ storage.ts                 # localStorage 读写、旧数据迁移
│  ├─ tree.ts                    # 树遍历、合并、导入、例题匹配
│  ├─ batch.ts                   # 批次记录解析、name+level 智能合并算法
│  ├─ pdf.ts                     # PDF 文字层 + 扫描页渲染
│  ├─ pptx.ts                    # PPTX 文本提取
│  ├─ ocr-client.ts              # 浏览器 Tesseract.js
│  ├─ vision.ts                  # 视觉模型 OCR
│  ├─ courseware.ts              # 目录路径合并、知识点/例题图谱构建
│  ├─ math.ts                    # \(...\) / \[...\] → $ / $$ 公式归一化
│  ├─ llm.ts                     # OpenAI 兼容 chat/completions
│  ├─ prompts.ts                 # 知识/解题/批改/课件/报告 Prompt
│  ├─ server-utils.ts            # Header 配置、错误、节点清洗
│  ├─ client-utils.ts
│  └─ ui-types.ts
├─ types/pdfjs-dist.d.ts
├─ .env.example                  # 可选代理环境变量示例
├─ package.json
├─ next.config.mjs
├─ tailwind.config.ts
├─ postcss.config.mjs
├─ tsconfig.json
└─ README.md
```

---

## 五、数据模型

### 科目 / 图谱

```ts
interface Subject {
  id: string;
  name: string;
  color: string;
}

interface KnowledgeGraph {
  id: string;
  subjectId: string;
  name: string;
  nodes: KnowledgeNode[];
}
```

### 知识节点

```ts
interface KnowledgeNode {
  id: string;
  name: string;
  parent_id: string | null;
  type?: "knowledge" | "example";
  structureType?: "chapter" | "section" | "point";
  level?: number;
  note?: string;
  definition?: string;
  properties?: string[];
  theorems?: string[];
  formulas?: string[];
  examples?: ExampleItem[];
}
```

### 例题

```ts
interface ExampleItem {
  id: string;
  question: string;
  answer: string;
  source?: "seed" | "courseware" | "homework" | "ai" | "manual";
}
```

### 错题 / 典型题

```ts
interface MistakeRecord {
  id: string;
  image: string;
  question: string;
  standardAnswer: string;
  diagnosis: Diagnosis;
  question_type?: "wrong" | "typical";
}

interface TypicalQuestion {
  id: string;
  question_type: "typical";
  image: string;
  question: string;
  answer: string;
  explanation: string;
  knowledgePoint: string;
  source: "homework" | "manual";
}
```

所有数据统一保存在：

```text
localStorage["zhixu.library.v2"]      # 科目、图谱、知识树、例题库
localStorage["zhixu.mistakes.v1"]     # 错题（question_type=wrong）
localStorage["zhixu.typical.v1"]      # 典型题（question_type=typical）
localStorage["zhixu.report.v1"]       # 学情报告
```

旧版本的 `zhixu.knowledge.v1` 会自动迁移到“我的科目 / 导入的知识树”。

---

## 六、真实 API

| 路由 | 作用 | 模型 |
| --- | --- | --- |
| `POST /api/parse` | 图片/PDF → 知识树（NDJSON 流） | 文本 + 可选视觉 |
| `POST /api/courseware` | 分页批次 → 层级节点 → 智能合并（NDJSON 流） | 文本 + 视觉（扫描版） |
| `POST /api/solve` | 错题图 → 题目 + 标准答案 | 视觉 |
| `POST /api/diagnose` | 图片 + 答案 → 分步诊断 | 视觉 |
| `POST /api/grade` | 作业图 → 是否 100% 完全正确 + 逐题批改 | 视觉 |
| `POST /api/question` | 知识点 → 现场编题 | 文本 |
| `POST /api/explain` | 知识树 AI 对话 | 文本 |
| `POST /api/report` | 错题 → 长文报告 | 文本 |
| `POST /api/ping` | 测试模型连通性 | 文本 |

模型配置通过请求 Header 传递：

```text
x-api-key
x-base-url
x-text-model
x-vision-model
x-proxy-url
```

`x-proxy-url` 为空时，后端会回退到 `PROXY_URL` / `HTTPS_PROXY` / `HTTP_PROXY`。

### 分批合并请求

`POST /api/courseware` 使用 `multipart/form-data`：

```text
file            # PDF / PPTX
pageStart       # 起始页，1-based
pageEnd         # 结束页，后端单批最多 30 页
existingNodes   # 当前树 JSON 数组
```

返回 NDJSON：`progress` 事件 + 一个 `result` 事件：

```json
{
  "nodes": "合并后的完整树",
  "pageStart": 2,
  "pageEnd": 16,
  "totalPages": 16,
  "hasMore": false,
  "nextPageStart": null,
  "nextPageEnd": null,
  "batchNodeCount": 5
}
```

### 后端合并算法

`lib/batch.ts`：

1. 根据 `parent_id` 计算现有树每个节点的 `level`。
2. 建立 `name + level -> existingNode` 索引。
3. 第一批新节点逐条比较：
   - **同名同层**：合并 `note/definition/properties/theorems/formulas/examples`，不重复建节点；
   - **新节点**：创建稳定 ID。
4. 解析 `parent_name`：
   - 父节点在本批：挂到新父节点；
   - 父节点在现有树：挂到现有父节点；
   - 找不到父节点：作为新的 level-1 节点追加。
5. 返回完整 `existing + added` 树，前端不覆盖旧数据，直接替换为合并结果。

> 同名同层节点的子节点会挂到现有节点下；不存在同名节点时才新建，避免同名章节重复。

### 分批 Prompt 样例

```json
[
  {
    "level": 1,
    "type": "chapter",
    "name": "第一章 函数与极限",
    "parent_name": null,
    "node_kind": "knowledge",
    "note": "本章总览",
    "definition": "函数描述数集之间的对应关系。",
    "properties": ["定义域优先"],
    "theorems": ["夹逼定理"],
    "formulas": ["$\\lim_{x\\to 0}\\frac{\\sin x}{x}=1$"],
    "example_question": "",
    "example_answer": ""
  },
  {
    "level": 2,
    "type": "section",
    "name": "1.1 函数的概念",
    "parent_name": "第一章 函数与极限",
    "node_kind": "knowledge",
    "definition": "对定义域内任意 \\(x\\)，有唯一 \\(y\\) 对应。",
    "properties": ["对应关系唯一"],
    "theorems": [],
    "formulas": ["$y=f(x)$"],
    "example_question": "",
    "example_answer": ""
  }
]
```

Prompt 约束：

- 只返回 JSON 数组，不要解释和代码围栏；
- `level` 只能是 1/2/3/4，`name + level` 在本批次唯一；
- `type` 只能是 `chapter` / `section` / `point`；
- `parent_name` 必须是本批父节点的准确 `name`，顶层为 `null`；
- 例题用 `node_kind="example"`，并填写问答；
- 公式只能 `$...$` / `$$...$$`；
- 原文没有的定义、定理、公式留空，禁止编造。

`/api/grade` 的 Prompt 则额外要求先返回：

```json
{
  "fully_correct": true,
  "score": 100,
  "summary": "回答完全正确。"
}
```

并且只有所有题目的最终答案和关键步骤都正确时才允许 `fully_correct=true`。

---

## 七、演示数据说明

首次启动（本地没有任何数据）会载入：

- 3 个演示科目：高等数学、大学物理、线性代数
- 5 个演示图谱
- 若干示例知识点、备注、定义、例题
- 学情分析的 8 周趋势 / 错误分类演示数据

**这些只用于让界面首次打开就有内容，不会冒充你的真实解析结果。**

清空演示数据并重新开始：

1. 浏览器打开开发者工具（F12）→ Application → Local Storage；
2. 删除 `zhixu.library.v2`；
3. 刷新页面。

或直接在控制台执行：

```js
localStorage.removeItem("zhixu.library.v2");
location.reload();
```

---

## 八、常见问题

### 1. `npm` 不是命令

Node.js 未安装或未加入 PATH。重装 Node.js LTS，勾选 “Add to PATH”。

### 2. 端口 3000 被占用

```bat
npm run dev -- --port 3001
```

访问 <http://localhost:3001>。

### 3. 错题 / 作业 / 扫描 PDF 提示需要视觉模型

在设置中填 `qwen-vl-max`、`gpt-4o-mini` 等支持图片输入的模型。

### 4. 课件 PPTX 解析失败

- 当前只支持 `.pptx`，旧版 `.ppt` 请先另存为 PDF/PPTX。
- 纯图片 PPT 无法提取文字，需要转成 PDF 并配置视觉模型，或截图上传。

### 5. 知识树节点展开后位置不对

点击右下角“适应视图”按钮；或轻点画布后滚轮缩放。布局由 Dagre 自动计算，节点不会重叠。

### 6. 保存失败 / 浏览器空间不足

浏览器 `localStorage` 一般约 5MB。错题图片已压缩，但图片过多仍可能满。删除旧错题，或清理站点数据后重试。

### 7. 构建失败

```bat
rmdir /s /q node_modules
del package-lock.json
npm install
npm run build
```

### 8. 想恢复完全空白

删除 `zhixu.library.v2`、`zhixu.mistakes.v1`、`zhixu.typical.v1`、`zhixu.report.v1`，刷新。

### 9. `fetch failed` / Network Error（OpenAI 连不上）

先在设置中填写：

```text
本地代理：http://127.0.0.1:7890
```

保存后点“测试连接”。如果仍失败：

1. 确认代理软件已启动，并开启 HTTP 代理端口 7890；
2. 浏览器访问 `http://127.0.0.1:7890` 应能看到代理软件响应（不是 404 也可能正常）；
3. 试试点“测试连接”后面板给出的错误；
4. 或在 `.env.local` 写入：

```text
HTTPS_PROXY=http://127.0.0.1:7890
HTTP_PROXY=http://127.0.0.1:7890
```

5. 不支持 `socks5://`，请使用 HTTP 代理；如果代理软件只开 SOCKS5，请在软件里开启“HTTP 代理”或“混合端口”。

### 10. 公式显示为 `\(x\)` 或 `\[...\]`

- 本项目已自动把这两种分隔符转成 `$` / `$$`。
- 如果仍显示原文，检查是否在设置里启用了自定义模型但返回了 HTML 转义；换一个模型重试。
- 公式使用 KaTeX 渲染，复杂宏可能显示为红色错误文本，这是模型输出了非法 LaTeX。

---

## 九、生产构建

```bat
npm run build
npm start
```

访问 <http://localhost:3000>。

- 所有 API Route 使用 Node.js runtime。
- PDF 渲染、PPTX 解包、Canvas 均需要 Node 环境。
- 部署到 Vercel 时注意扫描 PDF 渲染与 300 秒函数超时限制。

---

## 十、技术栈

- Next.js 14 App Router + React 18 + TypeScript
- Tailwind CSS 3
- **@xyflow/react 12 + dagre**：可折叠 React Flow 树状图谱
- `pdf-parse`、`pdfjs-dist`、`@napi-rs/canvas@0.1.100`
- `undici` + `ProxyAgent`：模型请求走本地 HTTP/HTTPS 代理
- `jszip`：PPTX 文本提取
- `tesseract.js`：浏览器 OCR（中文 + 英文）
- OpenAI 兼容 `chat/completions`
- `react-markdown` + `remark-gfm` + `remark-math` + `rehype-katex`
- `lucide-react`

---

## 十一、命令速查

```bat
npm install
npm run dev
npm run dev -- --port 3001
npm run build
npm start
```

只记三件事：

1. `npm install` 只做一次；
2. 每次运行 `npm run dev`，打开 <http://localhost:3000>；
3. 先去右上角设置 API Key，视觉功能还需要视觉模型。
