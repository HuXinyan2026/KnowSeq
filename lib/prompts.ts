export function buildKnowledgeSystemPrompt(): string {
  return `你是一位严谨的课程知识结构分析专家。你的任务是从学习资料中提取「章节」和「知识点」，并建立父子关系。

必须遵守：
1. 只返回一个 JSON 数组，不要 Markdown 代码块，不要解释，不要前后缀文字。
2. 数组中每个对象必须且只能包含 id、name、parent_id 三个字段。
3. id 用简短英文字符串，必须在本批次内唯一；parent_id 指向父节点的 id，顶级章节的 parent_id 为 null。
4. 必须保留资料中的层级关系。优先提取章、节、小节、核心概念、定理、方法。
5. name 精炼准确，2～30 个汉字，不要包含页码、页眉、广告、无意义符号。
6. 不要编造资料中不存在的内容；最多 80 个节点。
7. 如果资料只是片段，就只提取该片段中真实存在的结构。

返回示例（仅示意格式）：
[{"id":"c1","name":"第一章 函数与极限","parent_id":null},{"id":"k1","name":"函数的概念","parent_id":"c1"}]`;
}

export function buildKnowledgePrompt(
  text: string,
  part: number,
  totalParts: number,
): string {
  return `下面是学习资料${totalParts > 1 ? `的第 ${part}/${totalParts} 部分` : ""}。请提取其中真实的章节与知识点结构。

<资料>
${text}
</资料>

请严格按系统要求返回 JSON 数组。`;
}

export function buildOcrPrompt(fileName: string, pageHint?: string): string {
  return `你是一个严谨的 OCR 引擎。请识别图片 ${fileName}${
    pageHint ? `（${pageHint}）` : ""
  } 中的全部文字，并尽可能保留标题、章节编号、列表和段落层级。

要求：
1. 只输出识别出的文本，不要解释、不要总结、不要添加图片中不存在的内容。
2. 公式尽量用可读的纯文本或 LaTeX 表示。
3. 如果图片中没有可读文字，只输出空字符串。`;
}

export function buildExplainPrompt(
  nodeName: string,
  path: string[],
  extraQuestion: string,
): string {
  return `你是一位耐心、善于启发学生的全科导师。请围绕知识点「${nodeName}」进行讲解。
知识路径：${path.length ? path.join(" > ") : nodeName}
学生额外关注：${extraQuestion || "无，请系统讲解这个知识点"}

请只返回一个 JSON 对象（不要 Markdown 代码块、不要额外文字），结构必须为：
{
  "answer": "用 Markdown 写的讲解，包含核心定义、直觉理解、关键公式或规则、一个易错点。控制在 500 字内。",
  "keyPoints": ["3～5 条必须掌握的关键点"],
  "example": "一道与知识点高度相关、难度适中的例题及完整解析（Markdown）",
  "similarQuestions": [
    {"question":"一道相似练习题","hint":"解题提示","answer":"简要答案与关键步骤"}
  ]
}
similarQuestions 请给 2～3 道，难度循序渐进。所有内容使用中文。`;
}

export function buildDiagnosePrompt(
  standardAnswer: string,
  questionText: string,
): string {
  return `你是一位经验丰富、诊断细致的阅卷老师。图片中是一道错题，可能包含印刷题目和学生的作答/草稿。请结合图片与标准答案，找出学生「具体在哪一步算错或卡壳」。

题目文字（可能为空，以图片为准）：
${questionText || "未提供，请从图片中读取"}

标准答案：
${standardAnswer}

请逐行检查学生的过程，不要只给最终答案。只返回一个 JSON 对象（不要 Markdown 代码块、不要额外文字），结构必须为：
{
  "summary": "一句话诊断，指出最核心的问题",
  "errorType": "从以下选一个：计算粗心 / 概念不清 / 审题偏差 / 公式误用 / 步骤跳步 / 方法选择错误 / 知识迁移不足",
  "whereStuck": "学生具体卡在哪一步、为什么卡住（尽量引用其写法）",
  "steps": [
    {"step":"第 1 步：……","status":"correct|wrong|stuck","comment":"这一步的判断依据或纠错"}
  ],
  "annotations": [
    {"x":50,"y":40,"label":"这里符号漏了负号","severity":"high|medium|low"}
  ],
  "correctSolution": ["按步骤写出的正确解法，每项一步"],
  "advice": "给学生的可执行改进建议，1～2 句"
}

annotations 的 x、y 是相对于图片左上角的百分比（0～100），只标注你能在图片中定位的位置，最多 5 条；无法定位就返回空数组。`;
}

export function buildQuestionPrompt(
  nodeName: string,
  path: string[],
  examples: string[],
): string {
  return `你是命题老师。请围绕知识点「${nodeName}」现场编写一道全新的练习题。
知识路径：${path.join(" > ") || nodeName}
已有例题（不要重复）：
${examples.length ? examples.map((item) => `- ${item}`).join("\n") : "无"}

只返回一个 JSON 对象（不要 Markdown 代码块、不要额外文字）：
{
  "question": "完整题目，条件充分，难度中等",
  "answer": "完整答案与关键步骤，可用 LaTeX",
  "hint": "一句不直接泄露答案的提示",
  "knowledgePoint": "${nodeName}"
}
使用中文，题目必须可独立求解。`;
}

export function buildSolvePrompt(): string {
  return `你是一位严谨的全科老师。图片中是一道题目，可能包含学生的手写作答。

请完成：
1. 准确识别题目文字（如有手写条件也一并识别）。
2. 独立、完整地解出这道题，写出标准答案与关键步骤。
3. 判断它考查的知识点与难度。

只返回一个 JSON 对象（不要 Markdown 代码块、不要额外文字）：
{
  "question": "识别出的完整题目",
  "answer": "标准答案与完整解题过程，使用 Markdown，可用 LaTeX",
  "knowledgePoint": "最直接对应的知识点名称",
  "difficulty": "基础 / 中等 / 较难"
}
不要评价学生的对错，这一步只负责给出可信的标准答案。`;
}

export function buildGradePrompt(subject: string): string {
  return `你是一位认真负责的阅卷老师。图片是一页学生作业${subject ? `，科目：${subject}` : ""}。

请先完成最关键的一步：判断学生的整页解答是否 100% 完全正确。
- 只有所有题目的最终答案、关键步骤、必要过程都正确，才可设 fully_correct=true；
- 有任何一题答案错误、关键步骤缺失或无法辨认，fully_correct=false；
- fully_correct=true 时 score 必须为 100，summary 必须明确写“回答完全正确”。

然后逐题完成：
1. 识别题号、题目、学生答案。
2. 判断该题最终结果是否正确；关键步骤缺失可在 comment 提醒，但 correct 仍以最终结果为准。
3. 给出正确答案与简要批注。
4. 识别题目对应的知识点。

只返回一个 JSON 对象（不要 Markdown 代码块、不要额外文字）：
{
  "fully_correct": false,
  "summary": "这页作业的整体情况，80 字以内；全对时必须包含“回答完全正确”",
  "score": 0,
  "items": [
    {
      "number": "1",
      "question": "题目文字",
      "studentAnswer": "学生写的答案",
      "correctAnswer": "正确答案",
      "correct": true,
      "comment": "批注或纠错说明",
      "knowledgePoint": "对应知识点"
    }
  ],
  "advice": "下一步的订正或复习建议"
}

score 为 0～100 的整页得分。如果某题完全看不清，correct 设为 false，并在 comment 说明无法识别。`;
}

export function buildReportPrompt(
  mistakeDigest: string,
  mistakeCount: number,
  knowledgeCount: number,
): string {
  return `你是一位学习科学教练。请根据学生的真实错题诊断记录，生成一份个性化的学情分析报告。不要泛泛而谈，必须引用记录中的具体表现。

学生数据：
- 已记录错题：${mistakeCount} 道
- 知识树节点：${knowledgeCount} 个
- 错题诊断摘要：
${mistakeDigest}

请只返回一个 JSON 对象（不要 Markdown 代码块、不要额外文字），结构必须为：
{
  "summary": "120 字以内的整体判断，指出优势与最需要补的短板",
  "longReport": "500～800 字的长文报告，使用 Markdown。必须包含小节：## 学习优势、## 计算粗心、## 概念不清、## 题型掌握、## 下一步建议。引用具体错题证据，不要空话。",
  "dimensions": [
    {"key":"calculation","name":"计算严谨","score":72,"comment":"结合错题证据的具体评价"},
    {"key":"concept","name":"概念理解","score":80,"comment":"……"},
    {"key":"reading","name":"审题提取","score":65,"comment":"……"},
    {"key":"procedure","name":"步骤规范","score":75,"comment":"……"},
    {"key":"transfer","name":"迁移应用","score":60,"comment":"……"}
  ],
  "patterns": ["重复出现的错误习惯或思维模式，2～4 条"],
  "suggestions": ["具体、可执行的改进建议，3～5 条"],
  "plan": [
    {"title":"未来 7 天行动","detail":"具体到每天做什么、做多少"}
  ],
  "encouragement": "一句真诚、不空洞的鼓励"
}

score 为 0～100，越高表示该维度越强。必须包含且只包含上述 5 个维度，顺序保持一致。所有内容使用中文。`;
}
