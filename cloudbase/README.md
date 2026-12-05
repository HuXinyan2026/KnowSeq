# KnowSeq · CloudBase 迁移骨架

这个目录是给当前 `ai-learning-assistant` 项目做 CloudBase 迁移用的最小可运行骨架：

```text
cloudbase/
├─ functions/
│  └─ knowseq-api/
│     ├─ index.js          # HTTP 解析 / 任务状态 / 定时 worker 三合一
│     └─ package.json
├─ web/
│  └─ cloudbase-client.js  # Web SDK 上传、调用云函数、轮询
└─ README.md
```

> 安全提醒：你在对话里贴出的 DeepSeek Key 已暴露，请立即到 DeepSeek 控制台吊销并重新生成。下面所有代码都只从云函数环境变量 `DEEPSEEK_API_KEY` 读取，不包含任何真实 Key。

---

## 一、先说明当前项目的情况

当前仓库是 Next.js 14 App Router 项目，后端逻辑在 `app/api/*`。CloudBase 静态网站托管只能放静态文件，不能直接运行 Next.js API Routes。因此迁移分两种路线：

### 路线 A（推荐先做）

先把“上传 → 云函数解析 → 知识树”这条链路迁到 CloudBase，保留现有 Next.js 本地开发；前端页面逐步替换 `fetch("/api/...")`。

### 路线 B（完整迁移）

把 Next.js 改为 `output: "export"`，删除/迁走所有 `app/api/*`，把 `/api/*` 调用全部替换成 CloudBase HTTP 函数。这个改动较大，需要逐页迁移；当前 `next.config.mjs` 不能直接加 `output: "export"` 后部署，否则会因 API Routes 失败。

---

## 二、第一步：删除“鼠标点击翻页”

我在当前仓库里搜索了：

```text
flip / 翻页 / 下一页 / nextPage / pageFlip / currentPage
```

只找到课件分批的“继续提取下一批”，没有找到“点击页面翻页”的 click 事件。也就是说，这段代码不在当前 `ai-learning-assistant` 仓库里，或者在你另一个纯 HTML 前端里。

请把那个 HTML/JS 文件路径发我，我可以直接定位。你也可以先按下面方式自查：

```bash
grep -RInE "onclick|addEventListener\(['\"]click|nextPage|prevPage|flipPage|pageFlip|currentPage" src public
```

重点删除三类代码：

1. HTML 内联事件：

```html
<!-- 删除 -->
<div class="pdf-page" onclick="nextPage()">
```

2. JS 事件监听：

```js
// 删除
pageEl.addEventListener("click", nextPage);
```

3. 翻页库配置：

```js
// 例如 Swiper
clickable: true

// 或 react-pageflip
onFlip={...}
```

如果页面是 PDF.js Viewer，不要给 canvas 绑定 click；翻页只保留工具栏按钮或滚轮。删除后要确认：

- 点击页面不改变 `currentPage`；
- 点击“上一页/下一页”按钮仍可翻页；
- 触屏滑动（如果有）仍可用。

---

## 三、CloudBase 控制台配置

环境 ID：

```text
late-gecko-d7g95fuete4927ecb
```

### 1. 开启匿名登录

控制台 → 云开发 → 环境设置 → 登录授权 → 开启「匿名登录」。

也可以直接打开：

```text
https://tcb.cloud.tencent.com/dev?envId=late-gecko-d7g95fuete4927ecb#/identity/login-manage
```

前端 SDK 上传文件前会先匿名登录。如果没有开启，会报：

```text
[CloudBase Auth] 登录方式未开启
当前调用的 signInAnonymously() 所需的登录方式尚未在云开发控制台启用
```

这时上传会在匿名登录阶段失败，课件/作业/错题/工作台都会无法上传。开启后无需改代码，刷新页面重试即可。

### 2. 创建数据库集合

控制台 → 云开发 → 数据库 → 新建集合：

```text
knowseq_parse_tasks
```

权限选择“仅创建者可读写”或“所有用户不可读写”都可以；HTTP 云函数使用管理端 SDK，会绕过客户端权限。前端不要直接读这个集合，只通过 `/task` 查询。

### 3. 创建云函数

控制台 → 云开发 → 云函数 → 新建函数：

```text
函数名：knowseq-api
运行环境：Node.js 18+
内存：512MB（建议 1024MB）
超时时间：60 秒
```

上传 **带 `scf_bootstrap` 的 ZIP**：

```text
cloudbase/knowseq-api-with-deps.zip
```

Web 函数运行时要求根目录存在可执行的 `scf_bootstrap`。它负责执行 `node index.js` 并监听 9000 端口；没有它就会报：

```text
FUNCTION_HANDLER=./scf_bootstrap
openat scf_bootstrap: no such file or directory
```

如果不想带 `node_modules`，也可以上传 `knowseq-api-source.zip`，但它同样必须包含 `scf_bootstrap`，并依赖云端自动安装依赖。

在函数配置里添加环境变量：

```text
DEEPSEEK_API_KEY=你的新 Key（不要提交到 Git）
TCB_ENV=late-gecko-d7g95fuete4927ecb
DEEPSEEK_MODEL=deepseek-chat

VISION_API_KEY=你的阿里云百炼 Key（也可以用 DASHSCOPE_API_KEY）
VISION_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
VISION_MODEL=qwen3-vl-plus
```

> 不要使用你在对话里贴出的旧 Key；先吊销。

### 4. 开启 HTTP 访问

如果控制台只给一个 `/knowledge` 路径，可以直接把 `/knowledge` 同时作为 parse 和 task 地址：

```text
POST https://控制台域名/knowledge          → 创建解析任务 / 同步解析
GET  https://控制台域名/knowledge?taskId=... → 查询任务
```

也可以配置两个路径：

```text
POST /parse  → knowseq-api
GET  /task   → knowseq-api
```

> 如果 `POST /knowledge` 返回的是健康检查 JSON（`routes` 字段），说明云函数还是旧版 HTTP 包装层；可先把前端 `NEXT_PUBLIC_CLOUDBASE_PARSE_URL` 临时指向 `/knowledge/parse`，等新版 ZIP 部署后再切回 `/knowledge`。

保存后控制台会给出公网 URL，以控制台显示为准。你之前提供的：

```text
late-gecko-d7g95fuete4927ecb-1550867781.ap-shanghai.app.tcloudbase.com
```

不是 `knowseq-api` 的地址；它指向 `twin` 服务，只支持 `/chat` 和 `/health`。不要拿它当解析地址。
不要自己猜域名；以控制台“HTTP 访问服务”里显示的地址为准。把这两个地址填到前端：

```js
window.__KNOWSEQ_CLOUD__ = {
  envId: "late-gecko-d7g95fuete4927ecb",
  parseUrl: "https://控制台域名/parse",
  taskUrl: "https://控制台域名/task",
};
```

如果控制台只允许一个路径，可以只配置 `/parse`，再把 `/task` 换成同一个函数地址加 `?taskId=...`；但推荐两个路径分别绑定。

### 5. 配置定时触发器

控制台 → 云函数 → `knowseq-api` → 触发器 → 定时触发器：

```text
每 1 分钟执行一次
```

这个触发器会调用同一个函数，函数里用 `isTimer(event)` 识别后执行 `processOnePending()`，处理数据库里 `status = pending` 的长文档任务。

### 6. 云存储权限与大小

控制台 → 云存储 → 权限设置 → 自定义安全规则：

```json
{
  "read": "auth != null",
  "write": "auth != null"
}
```

如果当前环境的规则引擎支持 `resource.size`，可以加文件大小限制：

```json
{
  "read": "auth != null",
  "write": "auth != null && resource.size <= 26214400"
}
```

不同 CloudBase 环境的规则能力可能不同；如果保存时提示 `resource.size` 不支持，就用下面的两层限制：

- 前端 `validateFile()`：PDF 25MB、图片 15MB；
- 云函数 `MAX_FILE_BYTES`：下载后再次检查 25MB。

生产环境还建议：

- 云存储目录只允许 `knowseq/uploads/`；
- 前端不要直接把 `fileID` 当公开链接传播；
- HTTP 函数可以再加 `X-KnowSeq-Token` 或签名校验，避免被刷。

---

## 四、云函数依赖

`cloudbase/functions/knowseq-api/package.json`：

```json
{
  "name": "knowseq-api",
  "version": "1.0.0",
  "private": true,
  "main": "index.js",
  "engines": { "node": ">=18" },
  "dependencies": {
    "@cloudbase/node-sdk": "^4.2.1",
    "pdf-parse": "1.1.1"
  }
}
```

安装：

```bash
cd cloudbase/functions/knowseq-api
npm install
```

控制台上传源码 ZIP 后，让 CloudBase 在云端安装依赖；如果该环境不支持自动安装，再使用 Linux 构建的带 `node_modules` 的 ZIP。

---

## 五、云函数逻辑说明

`cloudbase/functions/knowseq-api/index.js` 包含多个入口：

### POST /knowledge（parse）

1. 读取 `fileID`、`fileName`、`mimeType`；
2. 用 `app.downloadFile({ fileID })` 从云存储下载；
3. PDF 用 `pdf-parse` 提取文字；
4. 文字少于 20 字符：返回 `NO_TEXT_LAYER`（扫描版需要先 OCR）；
5. 文字 ≤ 6000 字符：直接调用 DeepSeek，返回 `status: "done"`；
6. 文字 > 6000 字符：写入 `knowseq_parse_tasks`，返回 `202 { status: "pending", taskId }`。

### POST /knowledge 作业批改

请求：

```json
{
  "action": "grade",
  "fileID": "cloud://...",
  "fileName": "homework.jpg",
  "mimeType": "image/jpeg",
  "subject": "高等数学"
}
```

云函数会下载图片，调用 `VISION_MODEL`（默认 `qwen3-vl-plus`），返回：

```json
{
  "data": {
    "fullyCorrect": true,
    "score": 100,
    "summary": "回答完全正确。",
    "items": []
  },
  "model": "qwen3-vl-plus"
}
```

前端 `HomeworkView` 在 CloudBase 模式下会自动上传图片并调用这个 action。

### 其他 action

```json
{"action":"solve","fileID":"cloud://...","mimeType":"image/jpeg"}
{"action":"diagnose","fileID":"cloud://...","mimeType":"image/jpeg","standardAnswer":"...","question":"..."}
{"action":"question","node":"极限","path":["第一章"],"examples":["..."]}
{"action":"explain","node":"极限","path":["第一章"],"question":"为什么这里要换元？"}
{"action":"report","mistakes":[...],"knowledgeCount":54}
{"action":"ping"}
```

返回统一为 `{ "data": ..., "model": "..." }`。  
`question`、`explain`、`report`、`ping` 走 DeepSeek 文本；`solve`、`diagnose` 走 `qwen3-vl-plus`。

### GET /task?taskId=...

返回：

```json
{
  "taskId": "...",
  "status": "pending | processing | done | error",
  "stage": "queued | llm | done | error",
  "result": { "title": "...", "nodes": [] },
  "error": "",
  "warning": ""
}
```

### 定时触发

查询最早的一条 `pending` 任务，改为 `processing`，调用 DeepSeek，写回 `done` 或 `error`。每分钟执行一次。

> 当前 worker 一次只处理一条任务；如果并发量大，可以改成每次取 3～5 条，或拆成独立 worker 函数。

### 图片 OCR

`extractText()` 对图片返回明确的 `OCR_NOT_CONFIGURED` 错误。DeepSeek 的文本接口不能直接当 OCR 用，所以不要假装支持。后续可以接：

- 腾讯云 OCR；
- Tesseract（云函数体积较大）；
- 独立的视觉模型。

---

## 六、前端 SDK 接入示例

安装：

```bash
npm install @cloudbase/js-sdk
```

初始化与上传：

```js
import {
  uploadToCloud,
  requestParse,
  uploadAndParse,
} from "./cloudbase-client.js";

window.__KNOWSEQ_CLOUD__ = {
  envId: "late-gecko-d7g95fuete4927ecb",
  parseUrl: "https://控制台域名/parse",
  taskUrl: "https://控制台域名/task",
};

const result = await uploadAndParse(file, (event) => {
  console.log(event.phase, event.progress, event.message);
});

console.log(result.title, result.nodes);
```

完整客户端在 `cloudbase/web/cloudbase-client.js`，包含：

- 匿名登录；
- 云存储上传并返回 `fileID`；
- `/parse` 请求；
- `taskId` 轮询；
- 1s → 1.5s → 2.25s → 3s 的退避间隔；
- 10 分钟总超时。

### 轮询逻辑

```js
let delay = 1000;
while (Date.now() - startedAt < 10 * 60 * 1000) {
  await sleep(delay);
  const task = await getTask(taskId);
  if (task.status === "done") return task.result;
  if (task.status === "error") throw new Error(task.error);
  delay = Math.min(3000, Math.round(delay * 1.5));
}
```

不要用 `setInterval` 固定 200ms 轮询；长任务会产生大量请求。

---

## 七、当前 Next.js 前端已接入

我已经把 CloudBase 接进了现有 `CoursewareView`，不是只给示例代码：

- 依赖：`@cloudbase/js-sdk`
- 客户端：[`lib/cloudbase.ts`](../lib/cloudbase.ts)
- 上传/轮询：`parsePdfWithCloudBase()`
- 作业批改：`gradeWithCloudBase()`，调用 `POST /knowledge { action: "grade" }`
- 课件页：`CoursewareView` 检测到 `NEXT_PUBLIC_CLOUDBASE_PARSE_URL` 后自动切换到 CloudBase 模式
- 作业页：`HomeworkView` 在 CloudBase 模式下上传作业图片并调用 qwen3-vl-plus
- 工作台：`WorkspaceView` 上传 PDF/图片到云存储，调用 `action: "workspace"` 生成知识树
- 知识树：出题 / 对话走 `question` / `explain`
- 错题本：解题 / 诊断走 `solve` / `diagnose`
- 学情分析：`report`
- 设置：`ping`
- CloudBase 模式只支持 PDF / 图片；图片 OCR 图片预处理仍是占位
- 关闭 CloudBase 模式时，继续使用原来的 `/api/courseware` 和 `/api/grade`

配置 `.env.local`：

```env
NEXT_PUBLIC_CLOUDBASE_ENV_ID=late-gecko-d7g95fuete4927ecb
NEXT_PUBLIC_CLOUDBASE_PARSE_URL=https://你的云函数地址/parse
NEXT_PUBLIC_CLOUDBASE_TASK_URL=https://你的云函数地址/task
```

重新构建：

```bash
npm run build
npm run dev
```

> 当前你提供的：
> `late-gecko-d7g95fuete4927ecb-1550867781.ap-shanghai.app.tcloudbase.com`
> 实际返回的是 `service: "twin"`，路由只有 `/chat` 和 `/health`，`/parse` 是 404。
> 这个域名不是 `knowseq-api` 的 HTTP 地址。请到 CloudBase 控制台的 HTTP 网关/HTTP 访问服务里，给 `knowseq-api` 单独绑定 `/parse`、`/task`，再复制新地址。

---

## 八、静态网站托管

### 1. 构建

如果前端是纯静态 HTML/Vite：

```bash
npm run build
```

如果继续使用 Next.js，需要先完成 API 调用替换，再设置：

```js
// next.config.mjs
const nextConfig = {
  output: "export",
  images: { unoptimized: true },
};
```

然后把 `app/api/*` 迁走或删除，否则静态导出会失败。

### 2. 上传

控制台 → 静态网站托管 → 上传构建产物（`dist`、`out` 或 `build` 目录）。

或使用 CloudBase CLI：

```bash
npm install -g @cloudbase/cli
tcb login
tcb hosting deploy ./out -e late-gecko-d7g95fuete4927ecb
```

### 3. 环境变量

静态前端不要放 DeepSeek Key。只放：

```text
NEXT_PUBLIC_CLOUDBASE_ENV_ID=late-gecko-d7g95fuete4927ecb
NEXT_PUBLIC_PARSE_URL=https://控制台域名/parse
NEXT_PUBLIC_TASK_URL=https://控制台域名/task
```

---

## 九、常见问题

### 1. HTTP 函数 403 / CORS

- 确认 HTTP 访问服务已绑定 `/parse` 和 `/task`；
- 函数已经返回 `Access-Control-Allow-Origin: *`；
- OPTIONS 请求返回 204；
- 不要把函数设成“仅内网访问”。

### 2. `NO_TEXT_LAYER`

PDF 是扫描版，`pdf-parse` 读不到文字。需要先 OCR。当前代码会明确报错，不会返回空树。

### 3. 长任务一直 pending

- 检查定时触发器是否开启；
- 查看函数日志；
- 确认任务集合里有 `status: "pending"`；
- 云函数超时至少 60 秒。

### 4. `fileID` 下载失败

- `fileID` 必须以 `cloud://` 开头；
- 文件和云函数在同一个环境；
- 云函数有管理端权限。

---

### 5. 函数创建失败：`NotADirectoryError ... adapter-interface`

这是上传包/云端安装依赖时的路径冲突，不是 `index.js` 语法错误。处理顺序：

1. 删除当前“创建失败”的函数记录；
2. 重新创建函数，运行环境选 **Node.js 18**，不要选 `Node.js 24.11（公测中）`；
3. 上传 `cloudbase/knowseq-api-source.zip`，**不要上传带 `node_modules` 的 ZIP**；
4. 如果控制台询问是否安装依赖，选择“云端安装”；
5. 如果仍然报同样的错，改用 Linux 环境构建的带依赖 ZIP，或使用 CloudBase CLI 部署。

Windows 的 `Compress-Archive` 容易把目录项和软链接写成 CloudBase 解压器不兼容的形式；优先使用 Python `zipfile` 或 Linux `zip -r`。

---

### 6. 测试 HTTP 函数返回 503：`FUNCTION_HANDLER=./scf_bootstrap`

这是腾讯云 Web 函数的典型错误：它不调用 `index.main`，而是在代码根目录寻找可执行的 `scf_bootstrap`。

修复方式：

1. 使用 `cloudbase/knowseq-api-with-deps.zip`（根目录已包含 `scf_bootstrap`）；
2. `scf_bootstrap` 必须是可执行文件（ZIP 内权限 `0755`）；
3. 文件内容应在 `/var/user` 下执行 `node index.js`；
4. 重新上传并部署，再测：

```text
GET /knowledge
```

期望：

```json
{
  "ok": true,
  "service": "knowseq-api",
  "routes": ["POST /knowledge", "GET /knowledge?taskId=..."]
}
```

Node.js 24.11 可以使用，不必强行换 Node 18；关键是 `scf_bootstrap` 是否存在且可执行。

如果仍然 503，请发“函数代码”根目录截图（要看到 `scf_bootstrap`）和本次运行日志。

---

## 十、部署后自检

上传新 ZIP 并部署后，运行：

```bash
node cloudbase/verify-cloudbase.cjs
```

脚本会检查 `/knowledge` 是否注册了 workspace、grade、solve、diagnose、question、explain、report、ping 等 action。  
加 `--ping` 可以额外测一次模型连通性：

```bash
node cloudbase/verify-cloudbase.cjs --ping
```

如果输出 `NOT READY`，说明当前线上还是旧代码，重新上传 `knowseq-api-with-deps.zip`。

## 十一、还需要你确认的两件事

1. **点击翻页的文件在哪里？** 当前 `ai-learning-assistant` 仓库没有这段 click 逻辑，需要你给出 HTML/JS 路径或上传文件。
2. **只迁移解析链路，还是把 `/api/solve`、`/api/grade`、`/api/report` 等全部迁到 CloudBase？** 当前 Next.js 不能直接静态导出；全量迁移需要逐页替换 API 调用，工作量比这个解析函数大。

确认这两点后，我可以继续把对应页面改成 CloudBase 版本。
