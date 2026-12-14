# Aside

浏览器里的 AI Agent 助手（Chrome / Edge，Manifest V3）。

**Aside**，中文名 **旁白** —— 浏览时待在你旁边的那一个：能读你正在看的页面、操作标签页、
生成可交互的页面。名字取自戏剧里的 aside（旁白）：在侧边说一句，把剧情往前推。

当前版本 **v0.1.0**：独立窗口、会话列表、Markdown 渲染、工具调用、图片输入、MCP 工具、页面上下文、流式对话都已打通，
模型接入走官方 `openai` SDK（Chat Completions / Responses 两种接口）。

---

## 已经具备的能力

| 能力 | 说明 |
| --- | --- |
| 独立窗口主界面 | Linear 风格设计系统，跟随浏览器/系统明暗主题，强调色与窗口宽度（紧凑/默认/宽松）可换，可调界面透明度与毛玻璃模糊 |
| 会话列表 | 左上 ☰ 打开抽屉：切换、新建、删除会话（删除需二次确认）；右上齿轮进入设置 |
| 流式对话 | 逐字输出、可中途停止、消息与会话保存在本机；首个字之前显示「正在思考 + 已等待秒数」 |
| Markdown 渲染 | 标题、列表、表格、引用、代码块（语法高亮 + 一键复制）、链接在新标签打开 |
| 工具调用 | 模型可自己决定调用工具：看标签页、读页面、操作元素、截图、读写文件、生成页面、记忆、下载 |
| 文件页 | 设置里的「文件」列出生成的页面、截图与导出数据，可打开、预览、下载、删除 |
| 图片输入 | 粘贴 / 拖拽图片，自动压缩后交给视觉模型；消息里可点开看大图 |
| MCP 服务器 | 可添加 MCP 服务（Streamable HTTP / SSE），自定义请求头，连接后列出它提供的工具 |
| 交互提问 | 模型可以反问：给出可点选的选项，或让用户自己描述，回答后继续执行 |
| 页面上下文 | 读取当前页标题、正文、选中文字；输入框旁的胶囊显示站点图标、域名与标题，点击即启停 |
| 多个入口 | 工具栏图标、`Alt+Shift+E` 始终可用；网页悬浮按钮与右键菜单默认关闭，可在设置里开启 |
| 模型接入 | Chat Completions / Responses 两种接口（官方 `openai` SDK，流式）；未配置时输入框上方会提示并直达设置 |
| 模型列表 | 填好 Base URL / Key 后可一键读取 `GET /models`，从下拉框选模型，也能手动输入 |
| 本地预览 | 不装插件也能在浏览器里看界面（带假数据） |

在设置里打开「右键菜单」后，网页右键会多一项「总结此页面」，点击会打开 Aside 窗口并带上下文发问（默认关闭）。

---

## 快速开始

```bash
npm install
npm run build      # 产物在 ./dist
```

然后在浏览器里加载：

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）
2. 开启右上角「开发者模式」
3. 点「加载已解压的扩展程序」，选择本项目的 **`dist` 目录**
4. 点击工具栏上的 Aside 图标即可打开 Aside 独立窗口（或按 `Alt+Shift+E`）

> 首次安装后，已经打开的标签页需要刷新一次内容脚本才会注入。

### 打包（zip / crx）

```bash
npm run pack        # build + 生成 release/aside-<version>.{zip,crx}
```

- **`release/aside-<version>.zip`**：上传 Chrome Web Store / Edge 加载项用的就是这个格式，
  根目录直接是 `manifest.json`（没有外层目录）
- **`release/aside-<version>.crx`**：CRX3 签名包，适合自托管/企业策略分发
- 首次运行会生成 `secrets/private.key` 并打印扩展 ID（`lhkf…`）
- `secrets/`、`release/` 已加入 `.gitignore`
- `public/manifest.json` 里已经写死了 `"key"`（公钥），所以**「加载已解压」与 crx 用的是同一个 ID**
  `lhkfjnhhkienbiipdjkhegoliaohpgle`，两边共用同一份 `chrome.storage`

用 [`crx3`](https://www.npmjs.com/package/crx3) 实现（devDependency，纯 Node，不需要装浏览器）。

**版本号只有一处**：`public/manifest.json` 的 `version`。构建时 `scripts/build.mjs` 会把它
注入成 `__ASIDE_VERSION__`（`src/shared/build.ts` 的 `VERSION`），面板底部的 `v0.1.0`
和 MCP 客户端握手时的 `clientInfo.version` 都用它；`release/aside-<version>.{zip,crx}`
的文件名也来自 manifest（`scripts/pack.mjs`）。`package.json` 用 `npm version 0.1.0`
保持一致即可（它同时会改 `package-lock.json`）。

⚠️ **crx 不能随便双击安装**：Windows / macOS 上的 Chrome 只允许从商店或通过企业策略安装 crx，
所以本地调试仍然用「加载已解压的扩展程序」。crx 的价值在于 Linux 自托管更新、或配合策略批量下发。

想固定扩展 ID（让「加载已解压」和 crx 安装共用同一份 `chrome.storage`），把 `npm run pack`
打印出来的 `"key": "…"` 加到 `public/manifest.json` 顶层再 build —— 本仓库已经这么做了。
换机器/换人接手时，只要 `secrets/private.key` 还在，ID 就还是这一个；丢了 key 就等于换了 ID。

不想用脚本也可以：`chrome://extensions` → 开发者模式 →「打包扩展程序」选 `dist`，
或命令行 `chrome --pack-extension=dist`（会生成 `dist.crx` + `dist.pem`）。

### 自动化发布（GitHub Actions）

`.github/workflows/release.yml` 在**每次 push** 时跑一遍 `npm ci && npm run pack`：

| 触发 | 产物去向 |
| --- | --- |
| 任意分支 push | Actions artifact `aside-<ref>-<sha>`（zip + crx） |
| 默认分支 push | 覆盖更新滚动 Release **`latest`**（prerelease） |
| 推 `v*` tag | 创建正式 Release，附 zip + crx |

私钥**不进仓库**，放在仓库的 Actions secret 里：

1. 本地把 key 转成一行 base64：
   `[Convert]::ToBase64String([IO.File]::ReadAllBytes("secrets/private.key")) | Set-Clipboard`
2. 仓库 → Settings → Secrets and variables → Actions → New repository secret
3. Name `CRX_PRIVATE_KEY`，Value 粘贴上一步的结果

workflow 会把它解码回 `secrets/private.key` 再打包。`scripts/pack.mjs` 在 `CI` 环境下
如果发现 key 缺失会直接报错退出 —— 否则 crx3 会静默生成新 key，悄悄换掉扩展 ID。
Release 由 [`softprops/action-gh-release`](https://github.com/softprops/action-gh-release) 上传，
用内置 `GITHUB_TOKEN`（`permissions: contents: write`），不需要额外配置 token。

发版流程：改 `public/manifest.json` 的 `version` → 提交 → `git tag v0.1.1 && git push --tags`。

---

## 开发

```bash
npm run dev        # 监听源码，增量构建到 ./dist（改完在扩展页点一次「刷新」）
npm run typecheck  # 只做类型检查
npm run preview    # 在普通标签页里预览面板：http://localhost:4173
```

预览页支持几个调试参数：

- `?demo` —— 带一段对话数据和一份示例模型配置，便于看消息样式
- `?theme=light` / `?theme=dark` —— 强制指定主题
- `?ctx=off` —— 页面上下文开关的关闭态
- `?setup` —— 清空模型配置，查看「还没配置模型」的提示
- `?models=fail` —— 模拟接口没有 `/models` 的失败提示
- `?stale` —— 模拟「后台脚本是旧版本」的自检提示
- `?tools` —— 让假回复先走一个假的 `tab_list` 工具步骤，便于看工具行样式
- `?settings` —— 直接打开设置页

预览用一个假的 `chrome` API（`src/preview/mock-chrome.ts`），回复由 `src/preview/demo-agent.ts`
伪造；两者都只打包进 `.preview`，不会进入插件产物。

### 改了代码却没生效

| 改了什么 | 怎么生效 |
| --- | --- |
| `src/sidepanel`、`src/ui`、样式 | 关闭并重新打开 Aside 窗口即可 |
| `src/background`（Provider、`/models`、右键菜单等） | **必须**到 `chrome://extensions`（Edge 为 `edge://extensions`）点 Aside 的「重新加载」 |
| `public/manifest.json` | 同上，且需要重新加载扩展才会读到新权限 |

只刷新面板、不重新加载扩展时，面板是新代码而 Service Worker 还是旧的，
设置页顶部会出现「后台脚本还是旧版本」的提示 —— 按提示重新加载即可。

---

## 目录结构

```
public/
  manifest.json            MV3 清单
  icons/                   构建时生成的 PNG 图标（scripts/gen-icons.mjs）
src/
  shared/                  三个运行环境共用
    types.ts               领域类型（Settings / Session / PageContext / ChatTurn）
    storage.ts             chrome.storage 封装 + 默认值 + 订阅
    messaging.ts           runtime 请求协议 + 流式 Port 协议
    theme.ts               主题解析与应用（明暗 + 强调色 + 玻璃透明度/模糊）
    chat.ts                会话/消息工厂
    agent/
      client.ts            共享的 OpenAI SDK 客户端（baseURL / Key / 重试）
      models.ts            GET /models → 模型 id 列表，供设置页选择
      config.ts            发送前的配置检查（缺 Base URL / 模型 / Key 的中文提示）
      errors.ts            SDK 错误 → 用户能看懂的中文提示
      errors-http.ts       纯 HTTP 状态码 → 中文提示（面板也能用，不依赖 SDK）
      prompt.ts            ChatProvider 接口、系统提示词、页面上下文、工具说明
      openai.ts            /chat/completions（官方 SDK，含 tool_calls 拼接）
      responses.ts         /responses（官方 SDK，instructions + input + function_call）
      index.ts             Provider 注册表
  background/
    index.ts               Service Worker：窗口、右键菜单、快捷键、页面上下文、Agent 与工具循环
    tools.ts               工具注册表与执行（标签页 / DOM / VFS / 记忆 / 下载 / 时间）
    host.ts                宿主机系统与架构（getPlatformInfo + UA client hints）
  playground/
    main.ts                生成页面的查看器（iframe + sandbox 页）
    index.html
  content/
    index.ts               内容脚本：页面正文提取 + 右下角悬浮入口（Shadow DOM）
  sidepanel/
    index.html
    main.tsx               挂载 + 初始化主题
    App.tsx                应用外壳（对话 / 设置两个视图）
    useChat.ts             会话状态、流式消费、取消、持久化
    components/            Header / SessionDrawer / ChatView / Message / Markdown / Composer / SettingsView
    styles.css             Linear 风格组件样式
  ui/
    tokens.css             设计令牌（颜色、间距、圆角、阴影、字体）
    base.css               重置、滚动条、logo、kbd
    Icon.tsx               内联 SVG 图标集
    components.tsx         Button / IconButton / Input / Switch / Segmented / Spinner
    Picker.tsx             自绘下拉框（fixed 定位、筛选、键盘操作）
  preview/                 仅用于本地预览的假 chrome API 与页面
    mock-chrome.ts         fake chrome.storage / tabs / runtime / port
    demo-agent.ts          预览用的假流式回复（不进插件产物）
scripts/
  build.mjs                esbuild 打包 + 静态资源拷贝
  pack.mjs                 打 zip / crx（crx3），生成扩展 ID
  preview.mjs              预览服务器
  gen-icons.mjs            纯 Node 生成 PNG 图标
secrets/
  private.key              crx 签名私钥（不进仓库；CI 从 CRX_PRIVATE_KEY secret 还原）
.github/workflows/
  release.yml              push 即打包，上传 artifact / Release
```

---

## 架构概览

三个运行环境，两种通信方式：

```
面板窗口 (React) ──chrome.runtime.connect("Aside.agent")──▶ Service Worker ──fetch──▶ 模型接口
      │                                                      │
      │  chrome.runtime.sendMessage({type:"page.context"})   │  chrome.tabs.sendMessage
      └──────────────────────────────────────────────────────┴──▶ 内容脚本（读页面）
```

- **一次性请求**：`RuntimeRequest`（`panel.open` / `page.context` / `prompt.dispatch`），
  统一返回 `{ ok, data | error }` 信封，见 `src/shared/messaging.ts`。
- **流式通道**：面板 `connect` 一个 Port，发送 `{ type: 'run', messages, pageContext }`，
  Worker 回推 `delta` / `done` / `error`。`cancel` 会中断 `AbortController`。
- **状态**：全部在 `chrome.storage.local`（`settings`、`sessions`、`activeSessionId`、`pendingPrompt`），
  面板通过 `storage.onChanged` 实时同步设置，因此主题切换是即时的。
- **队列化提问**：右键菜单/命令先把问题写进 `pendingPrompt` 再开面板，面板启动后取走并发送。
- **Worker 保活**：MV3 的 Service Worker 空闲 30s 会被回收，流式期间有 20s 心跳。

### 两种模型接口

模型通信使用官方 [`openai`](https://www.npmjs.com/package/openai) SDK（v7）的同一个客户端：
流式 SSE 解析、重试、超时和错误类型都由 SDK 负责，我们只消费文本增量。
两者都只需要 Base URL + API Key + 模型名，同一个 Base URL 通常可以共用：

- **Chat Completions**（`POST {baseUrl}/chat/completions`）：系统提示词与页面上下文作为 `system` 消息发送，
  兼容 OpenAI、DeepSeek、Moonshot、vLLM、Ollama、LM Studio 等。
- **Responses**（`POST {baseUrl}/responses`）：`system` 消息合并成 `instructions`，对话作为 `input`；
  默认 `store: false`，不把回复留存在服务商侧；只消费 `response.output_text.delta`
  的增量，`response.failed` / `error` 会转成面板上的错误提示。

错误统一经 `agent/errors.ts` 映射：401 鉴权失败、403 无权限、404 接口或模型不存在、
429 限流/额度、连接失败与超时，都会在面板里显示成可操作的中文提示，而不是原始 JSON。

### 读取模型列表

设置页填好 Base URL 和 API Key 后，点模型输入框右侧的**刷新图标**，会直接由**面板**发起
`GET {baseUrl}/models`（`src/shared/agent/models.ts`，普通 JSON GET，不需要 SDK）：

- 成功：输入框切换成下拉框，当前模型若已不在列表里会标注「不在列表中」并保留可选；
  旁边可以切回「手动输入模型名」
- 下拉框是自绘的（`src/ui/Picker.tsx`）：模型多时顶部出现筛选框，支持
  `↑`/`↓` 选择、`Enter` 确认、`Esc` 关闭，空间不够时自动向上展开
- 失败：显示原因。没有这个接口的网关会提示「这个接口没有提供 /models（404）」，
  直接手填模型名即可
- 改了 Base URL 或提供方，已取的列表会作废，避免拿着 A 服务的模型名去请求 B 服务
- 本地服务（Ollama / LM Studio / vLLM）通常也实现 `/models`，同样适用

> 为什么放在面板而不是 Service Worker：面板页面每次打开都从磁盘重新加载，而 MV3 的
> Worker 会一直跑注册时的旧脚本。走 Worker 时，没重新加载扩展就会报「未知请求」；
> 放在面板里则不受影响。

### API Key 存在哪里

- **位置**：本机的 `chrome.storage.local`，键 `settings`，字段 `apiKey`（明文，未加密）。
  在扩展的 DevTools → Application → Storage 里能直接看到。
- **谁读它**：面板（`/models` 请求）和 Service Worker（聊天 / Responses 请求）。
  内容脚本只读 `launcherVisible` 这个布尔镜像，所以 API Key 不会进入网页所在的进程
  —— `dist/content.js` 里已经没有该字段。
- **发到哪里**：只作为 `Authorization: Bearer …` 发给**你自己配置的 Base URL**，
  没有别的出口；不写日志，也不进入发给模型的正文（正文只有系统提示 + 页面内容 + 对话）。
- **清除**：设置里把 API Key 清空并失焦；或直接
  `chrome.storage.local.remove('settings')` 重置全部设置。
- **风险**：明文。能读到浏览器 profile 的人或程序就能读到它，建议用可随时吊销的独立 Key。
  Chrome 扩展没有可用的系统级密钥库，所以这里没有做「加密存储」的假安全感。

### 后台脚本自检

每次构建会给所有产物打一个 `build id`（`scripts/build.mjs` 的 `__ASIDE_BUILD__`）。
面板启动时向 Worker 发 `ping`，两边 id 不一致就在设置页顶部提示
「后台脚本还是旧版本：到扩展管理页点「重新加载」」。

页面本身是新的、Worker 还是旧的，是本地开发最容易踩的坑：面板会表现为功能缺失或
「未知请求」。有了这条提示就不必猜了。

### 工具调用

模型可以在回答前自己决定调用工具，Worker 负责执行并把结果回灌，最多 12 轮（`MAX_TOOL_STEPS`）。
同一个工具 + 同一组参数只执行一次，重复调用会被拒绝；如果整轮都是重复，或轮数用完，
会再发一次「工具已关闭」的请求，让模型基于已有信息给出结论 —— 用户总能拿到答案。
面板会在回答上方显示每一步「调了什么、结果如何」，例如：

```
✓ tab_extract          176 字 · 1 个表格
✓ table_extract        1 个表格
✓ download             已下载 监控检查.csv
```

同名工具的连续调用会合并成一行（`dom_query ×6`），避免一屏几十条噪声。

两个接口都走同一套循环，只是线上格式不同：

| 协议 | 工具定义 | 调用 | 结果回灌 |
| --- | --- | --- | --- |
| Chat Completions | `tools[].function` | `delta.tool_calls` 分片拼接 | `role:"tool"` + `tool_call_id` |
| Responses | `tools[]`（`type:"function"`） | `response.output_item.*` / `function_call_arguments.*` | `function_call` + `function_call_output` 输入项 |

#### 已实现的工具

| 分类 | 工具 |
| --- | --- |
| 标签页 | `tab_list` `tab_get_active` `tab_open` `tab_close` `tab_focus` `tab_extract` `tab_screenshot` |
| 页面操作 | `dom_query` `dom_wait_for` `dom_click` `dom_set_value` `dom_scroll_into_view` `dom_highlight` `dom_get_html` |
| 读结构 / 表格 | `page_outline`（一次拿到层级概览） `table_extract`（读成行列 + CSV） |
| 文件 / 页面 | `vfs_list` `vfs_write_file` `vfs_read_file` `html_playground` |
| 记忆 | `memory_save` `memory_search` |
| 其他 | `download` `get_current_time` `get_host_system` `ask_user` |

`get_host_system` 回答「这台机器是什么系统 / 什么架构」，用来在下载页挑对安装包：

```json
{ "os": "windows", "osLabel": "Windows 11", "osVersion": "19.0.0",
  "arch": "x64", "bitness": 64, "artifact": "windows-x64",
  "aliases": ["windows", "win", "win64", "x64", "amd64", "x86_64"],
  "mobile": false, "model": null, "browser": "Microsoft Edge 159", "source": "ua-ch" }
```

- **系统和架构**来自 `chrome.runtime.getPlatformInfo()`（`win/mac/linux/cros/android` +
  `x86-64/arm64/...`），这是扩展宿主自己的信息，不需要任何权限，也不会被 UA 冻结影响 ——
  Apple Silicon 上不会被误判成 Intel；
- **版本号、位数、设备型号**来自 User-Agent Client Hints（`navigator.userAgentData`），
  Service Worker 里就能拿到；拿不到时退回 UA 字符串；
- **不敢乱猜的地方就不猜**：Windows 的 UA 永远写 `NT 10.0`，没有 hints 时标签是
  「Windows 10 或 11」；macOS 的 UA 永远写 `10_15_7`，干脆不报版本（`osVersion: null`）；
- `artifact` 是给下载用的建议值（`windows-x64` / `macos-arm64` / `linux-arm64` / `android-arm64`），
  `aliases` 是下载页常见的写法（`amd64`、`x86_64`、`apple silicon`、`aarch64`），方便和文件名/按钮文字对；
- 提示词里也加了一条：要推荐或下载「适配本机」的软件时先调它，别从页面文字或 UA 片段去猜。

`download` 保存 `.csv`（或 mime 是 `text/csv`）时会自动补 **UTF-8 BOM** 并把类型改成
`text/csv;charset=utf-8`：Excel / WPS 靠 BOM 判断编码，没有它中文表头会变成乱码。
这件事只在工具里做一次 —— 模型不用也不该自己拼 `\uFEFF`（提示词里明确禁止），
`table_extract` 返回的 csv 保持干净；设置里「文件」页的下载走同一个函数
（`src/shared/csv.ts` + `vfs.ts:downloadUrlFor`），重复的 BOM 会被收敛成一个。

`tab_extract` 不再依赖内容脚本：Worker 用 `chrome.scripting.executeScript` 注入自己的
读取函数（`src/background/extract.ts`），所以「页面在安装扩展之前就打开了」也能读到正文，
并在结果里带上 `tableCount`，模型据此决定要不要走 `table_extract`。

实现都在 `src/background/tools.ts`，一个工具就是一段 `{ spec, run }`；加新工具只需往数组里追加。
页面操作走 `chrome.scripting.executeScript` 注入自包含函数，因此在普通网页（含 React/Vue 站点）都能用；
`dom_set_value` 通过原生 setter 赋值并派发 `input`/`change`，能触发框架的受控组件。

`dom_highlight` 默认闪 **5 秒**（`durationMs` 可调）：4px 红框 + `element.animate` 让描边颜色在
实色与 25% 之间脉动（约 1.3Hz）。静帧的边框在信息密集的页面上很容易被忽略，闪烁才抓得住眼睛。
系统开启「减少动态效果」的用户不会看到闪烁，而是保留常亮的粗边框。

#### 截图与等待

两个工具专门用来「让模型看得见、等得及」：

- **`tab_screenshot`**：`chrome.tabs.captureVisibleTab` 截当前标签页**可见区域**（会先把它切成活动标签），
  存成 `screenshots/<时间>-<tabId>.jpg`，只保留最近 10 张。模型开着「图片输入」时，
  这张图会作为**一条追加的 user 图消息**回灌 —— 因为两个协议的 tool 结果都只能放文本：
  ```
  工具返回：{"path":"screenshots/…jpg","sizeKb":13}
  随后追加：user: [{text:"这是「xx 页面」的截图"}, {image: data:image/jpeg;...}]
  ```
  模型关掉图片输入时仍然保存文件，只是不发送图片。
- **`dom_wait_for`**：轮询 `document.querySelector`，元素出现（默认还要求可见）才返回，
  默认 5 秒、上限 15 秒。替代「查一次没有 → 模型自己重试」的猜测，点击前先用它等一等，
  能消掉一大半「点了没反应」的失败。

#### 文件页

设置里的「文件」页读取同一个 VFS 索引（`src/shared/vfs.ts`，Worker 与面板共用）：

- 列出路径、大小、相对时间；HTML 可以「打开」（走 `playground/index.html?path=…` 的沙箱预览），
  图片可以「查看」（面板内大图），所有文件都能「下载」「删除」
- 以前 `vfs_write_file` / `html_playground` 生成的东西用户根本看不到，现在有了统一入口
- 删除文件要**点两次**：第一次只把按钮变成红色的「确认删除」，再点一次才真的删；
  点到别处、按 Esc、或 4 秒不动都会自动撤销（会话抽屉里的删除同理，共用 `ConfirmButton`）

#### 生成页面的渲染方式

`html_playground` 把 HTML 存进本地文件，并打开 `playground/index.html?id=…`。
生成内容由 `public/sandbox.html` 承载 —— 它是 manifest 里声明的 **sandbox 页面**，
运行在独立源、并使用 `content_security_policy.sandbox` 放开的 CSP，
所以内联 `<script>` 能真正执行（扩展页面本身是禁止的）。沙箱页拿不到 `chrome.*`，
只通过 `postMessage` 接收 HTML。

### 窗口模式

主界面是一个**独立窗口**（`chrome.windows.create({ type: 'popup' })`，440×860），
不再是浏览器右侧的侧边栏：

- 点工具栏图标 / Alt+Shift+E / 网页悬浮按钮 / 右键菜单都会打开它；
- 宽度三档：紧凑 360 / 默认 440 / 宽松 620（设置 → 外观 → 窗口宽度），切换后当前窗口立即变宽，下次打开沿用；
- 外观里还有**界面透明度**（50–100%）与**背景模糊**（0–24px）：窗口画面里的一切都能做成毛玻璃，
  但**窗口本身**的透明属于浏览器 chrome，没有任何扩展 API 能改 —— 所以这两项控制的是
  窗口内部：表面按 `--glass-alpha` 降到半透明，露出 `--glow-*` 画的强调色光晕，
  再加一层 `backdrop-filter: blur()`。默认 100% / 0px，与原来逐像素一致；
- 已经开着就只聚焦，不会叠出第二个窗口（按 URL 找回，Worker 重启后也有效）；
- 面板自己也在一个窗口里，所以「当前页面」不能再用 `lastFocusedWindow` 找：
  Worker 用 `src/background/page-tab.ts` 记住你最后看过的普通网页标签页，
  找不到时退回「最近访问过的非面板标签页」，因此页面上下文和 `dom_*` 工具
  永远作用在你的网页上，而不是面板自己。

### 消息渲染

走 [`react-markdown`](https://www.npmjs.com/package/react-markdown) + `remark-gfm`（表格、任务列表、删除线）
+ `rehype-highlight`（代码高亮），没有自己写解析：

- 链接不会把面板带走：`a` 被拦截，改用 `chrome.tabs.create` 打开
- 代码块右上角有「复制」按钮，成功/失败都会给反馈
- 表格包在横向滚动容器里，窄窗口也不会撑破布局
- 流式期间用 `useDeferredValue`，避免每个字符都重新解析整段 Markdown
- 首个字到达之前不是干等：徽标右边有跳动的三个点、「正在思考」，等过 2 秒再出现
  `3s` 的计时（超过 15 秒换成「模型响应有点慢，仍在等待」），工具执行期间显示
  「正在等待工具结果」。系统开了「减少动态效果」时圆点会停住，但文字和计时照常走 ——
  这正是原来「圆点是静态的」的原因：`base.css` 的全局 reduce-motion 规则把动画时长压成了
  0.01ms，光靠圆点表达状态是不够的

配色不用 highlight.js 的默认主题，`.hljs-*` 类被映射到本项目的令牌，深浅色各一套。

### 图片输入（多模态）

在输入框里直接**粘贴**图片，或把图片文件**拖进**输入框即可附图，每条消息最多 3 张。附图以 34px 缩略图排在输入框底部栏、页面胶囊的右侧，和胶囊同高（不占用正文区域）。

- **上传即压缩**：`createImageBitmap` 读图（回退 `<img>`，兼容 SVG 等），
  长边缩到 ≤1568px、转 JPEG（质量 0.82，必要时逐级降到 0.55，直到 ≤400KB 左右），
  透明背景填白。这一步很重要：一张原图 3–4MB，直接塞进 `chrome.storage` 两次就爆配额。
- **两种接口的线上格式**：Chat Completions 用 `{type:"image_url", image_url:{url, detail:"auto"}}`；
  Responses 用 `{type:"input_image", image_url, detail:"auto"}`，同一轮里还有 `input_text`。
- **历史裁剪**：只有**最近 2 条**带图的消息会重发图片，更早的替换成「（早前的图片已省略）」，
  否则每轮请求的 token 会随对话长度线性膨胀。
- **能力开关**：设置 → 模型 → 「图片输入」。关闭后隐藏图片按钮；模型不支持视觉而被拒时，
  400 会被翻译成「当前模型不接受图片输入…」，而不是原始 JSON。
- **查看**：消息气泡里点缩略图打开面板内大图预览（`Esc` 或点击关闭）。
  不用打开新标签页 —— `data:` URL 不允许作为顶层导航。

`unlimitedStorage` 权限已加入 manifest：压缩后的图片仍随会话存在 `chrome.storage.local`，
这个权限避免配额不足时静默失败。

### MCP 服务器

设置分页显示：**外观 / 模型 / MCP / 文件 / 数据**，窄窗口下不用一路滚。

系统提示词按当前形态重写过（独立窗口、页面操作、图片、MCP、Markdown），旁边有「恢复默认」，
用来把旧的默认提示词换成新的一版；你自定义过的内容不会被覆盖。

MCP 一栏支持两种传输：

| 传输 | 握手 | 说明 |
| --- | --- | --- |
| **Streamable HTTP** | 每个 JSON-RPC 消息一个 POST，回包可能是 `application/json` 或 `text/event-stream` | 当前 MCP 规范（2025-06-18），会话状态在 `mcp-session-id` 头里 |
| **SSE（旧版）** | 先 GET 一条 event-stream，收到 `endpoint` 事件后再 POST 消息，回包走同一条流 | 兼容 2024-11-05 的老服务器 |

配置项：名称、传输、地址、**请求头**。

请求头是任意多行 `KEY / VALUE`（同样由 `fetch` 直接发出）：

- 鉴权不再是单一的 Token 输入框：想发 `Authorization: Bearer …`、`X-Api-Key: …`、
  `Cookie: …`、甚至覆盖默认的 `content-type` / `accept` 都行；同名的自定义头会覆盖默认值
- 卡片上只显示**请求头名称**（`请求头：Authorization · X-Api-Key`），值不会渲染到界面上
- 旧配置里的 `token` 会在读取设置时自动迁移成一行 `Authorization: Bearer <token>`，
  不用手动改；`mcp-tools.ts` 的工具缓存 key 也把这些头算进去了，改头即失效缓存

点「连接」后依次执行 `initialize` → `notifications/initialized` → `tools/list`（支持 `nextCursor` 翻页），
结果：

- **成功**：显示服务器名与工具数量，逐个列出工具（标题、id、描述）
- **失败**：保留原始错误，同时补一句成因。例如 HTTP 层
  ```
  initialize失败：HTTP 404 Not Found
  no such endpoint
  ```
  网络层会区分三种最常见的情况（原文仍在括号里）：
  ```
  连不上 localhost:8787：服务可能没启动，或端口写错了。确认它在监听，并试 curl http://…
  连不上 localhost:8443：可能是证书不被信任（自签名）… 扩展无法跳过 TLS 校验。首选 mkcert -install …
  这个地址看起来不是 MCP 端点：期望 JSON-RPC 响应，实际返回了 text/html（HTTP 200），内容像是网页。
  ```

#### 自签名证书与 TLS

**扩展无法跳过 TLS 校验** —— 这是浏览器 API 的边界，不是配置项：`fetch` 没有 `rejectUnauthorized`
之类的开关，`webRequest` / `declarativeNetRequest` 也改不了证书链。实测连 CDP 的
`Security.setIgnoreCertificateErrors` 都不影响页面里的 `fetch`（自签名服务器照样失败）。
自测时用下面任一种：

| 做法 | 说明 |
| --- | --- |
| 本地用 `http://127.0.0.1:端口` | 最省事，扩展页带 host 权限，不受混合内容限制 |
| `mkcert -install` + `mkcert localhost 127.0.0.1` | 把本地 CA 装进系统信任库，校验照常但能通过（推荐） |
| 用 `--ignore-certificate-errors` 启动浏览器 | 只适合一次性排查；会影响整个浏览器的所有站点，别日常用 |

表单里地址以 `https://` 开头时会直接提示这件事，免得先踩一次坑再回来查。

实现放在 `src/shared/mcp.ts`（纯 `fetch`，没有 SDK 依赖），由面板直接调用 ——
和 `/models` 一样，面板是扩展页，带 host 权限，不受 CORS 限制。

> 如果是用 `npm run preview` 在普通网页里试，浏览器会走 CORS：mock/真实服务器需要
> `Access-Control-Allow-Origin`，并且要把 `mcp-session-id` 放进 `Access-Control-Expose-Headers`，
> 否则客户端读不到会话 id。

**工具已接进模型**：每次对话开始时，Worker 会为启用的服务器拉取工具列表（缓存 5 分钟），
以 `mcp__<服务器>__<工具>` 的名字和原始 JSON Schema 一起交给模型；模型调用时执行 `tools/call`，
结果文本回灌给它。面板上显示成 `服务器 · 工具`，例如 `demo · echo`。

- 单个服务器连不上只会被跳过，不影响这次对话
- 最多合并 40 个 MCP 工具，避免把上下文撑爆
- 每次调用都会新建一次 MCP 会话（`initialize` → `tools/call`）；服务器重启后缓存会自动失效
- 卡片上的开关可以临时停用某个服务器，不必删除配置
- 工具列表默认只列前 3 个（可展开），描述统一截断到 96 字并用悬停显示全文；
  「编辑」直接在这张卡片里展开表单，不用滚到页面底部

### 暂未支持

- **stdio 传输**：扩展不能拉起子进程，需要本地桥（Native Messaging，或把 server 用 HTTP 代理暴露）
- **OAuth 授权**：目前只支持 Bearer token
- **工具审批**：MCP 工具目前和内置工具一样直接执行，还没有「破坏性操作先确认」

### 交互提问（ask_user）

模型可以在执行途中**反问用户**，而不是猜：

```
要在当前标签页操作，还是新开一个？
┌────────────────────────────────────┐
│ 当前标签页                          │
│ 直接在你正在看的页面上动手           │
├────────────────────────────────────┤
│ 新开标签页                          │
│ 不影响当前页面                       │
└────────────────────────────────────┘
[或者自己描述…                    ] [发送]
```

- 工具名 `ask_user`，参数：`question` + 可选 `options[{label, description}]`（最多 6 个）+ `allowFreeText`
- 没有候选时只给输入框，就是「问题不清晰时让用户描述」的场景
- 提问期间本轮**暂停**：Worker 里的 `ask_user` 等待面板的 `{type:'answer'}` 才返回，
  答案作为工具结果回灌给模型，流程继续
- 面板上是一张内联卡片（不是弹窗），选完折叠成「已选择：…」
- 超时 5 分钟，或用户点「停止 / 关闭窗口」时返回失败，模型会看到原因而不是一直挂着

实现分三层：`tools.ts` 的 `ask_user`（等待 promise）、`background/index.ts` 的
`pendingAsks` 路由（`ask` 事件 ↔ `answer` 消息）、面板的 `AskCard` + `useChat.answer`。

### 加一个新的模型 Provider

```ts
// src/shared/agent/xxx.ts
export const myProvider: ChatProvider = {
  id: 'my-model',                       // 需要先在 ProviderId 联合类型里加上它
  label: '我的模型',
  async *stream({ turns, settings, signal }) {
    // yield 小段文本即可
  },
};
```

然后在 `agent/index.ts` 的 `providers` 里注册，并在设置页的下拉框里加一项。

---

## 设计系统与主题

- 颜色、间距、圆角、字体都在 `src/ui/tokens.css`；组件只消费变量，不写死颜色。
- 只有一个 `--accent` 变量，其余派生色用 `color-mix(in oklab, ...)` 计算，
  所以换强调色是改一个 CSS 变量的事，设置页的色板就是实时的。
- 明暗跟随：`initTheme()` 监听 `prefers-color-scheme` 与设置变更，
  写入 `<html data-theme="dark|light">`，CSS 里两套令牌自动切换。

> 说明：浏览器没有提供「读取浏览器主题色」的 API，所以「跟随主题色」落地为
> **跟随明暗模式** + **可自定义强调色**。如果后续 Edge 提供强调色接口，只需要在
> `theme.ts` 里给 `accent` 增加一个来源即可，UI 层不用改。

---

## 已知限制

- `chrome://`、`edge://`、扩展页等受限页面读不到正文，也不能注入脚本。
- 必须配置真实模型才能对话；未配置时输入框上方会提示，回车直接跳到设置。
- 没有内置联网搜索：模型只能看到「你打开的页面」和工具读到的内容，时效性问题需要你先打开相关网页。
- 工具调用最多 12 轮；重复的相同调用会被跳过，整轮都是重复时立刻进入总结，
  用尽预算后也会强制模型给结论（不再直接中断对话）。
- 尚未实现：窗口管理 / 标签组 / 历史记录 / 页面截图工具 / 任意 JS 执行 / 宏录制 / 定时任务 / 子智能体 / 计划审批。`n- 截图只截**可见区域**（不含整页拼接）；历史图片只重发最近 2 条消息。
- MCP 支持 Streamable HTTP 与 SSE；stdio 传输需要本地桥（Native Messaging 或 HTTP 代理），OAuth 与工具审批还没做。
  生成页面运行在 sandbox 页里，拿不到 `chrome.*`，这是有意的隔离。
- Responses 接口的 reasoning / summary 事件暂未展示，只渲染最终文本增量。
- 打包体积：`background.js` 约 420 KB（openai SDK），`sidepanel/index.js` 约 600 KB（React + Markdown + 高亮），本地加载无感。
- API Key 以明文存在 `storage.local`（仅本机，不上传）。
- 会话列表只显示标题与时间，没有重命名、搜索与固定（数据都在 storage 里，加字段即可）。

## 建议的下一步

1. 会话列表的重命名 / 搜索 / 固定。
2. 联网搜索工具（搜索引擎 + 抓正文），补齐「最新 / 今天」类问题。
3. 标签组 / 窗口 / 历史 / 截图工具，以及 `eval_js`（需要额外确认）。
4. 宏录制与回放：把一次成功的工具序列存成宏。
5. Markdown + 代码高亮渲染，消息级「复制 / 重新生成」。
6. 选中文字气泡菜单，直接对选区提问。