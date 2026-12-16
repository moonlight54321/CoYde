# 从一份需求到一份交付

[回到项目](../README.md) · [安全与数据](../SECURITY.md) · [实测记录](TESTING.md)

## 第一次启动

Windows x64 便携版解压后，双击 `CoYde.cmd` 并保持启动窗口运行。网页没有自动打开时，从窗口复制本机地址。退出时在启动窗口按 Ctrl+C。`Demo.cmd` 只在终端跑一次脚本演练。

源码版在项目目录运行以下命令。便携版也可用 `.\\runtime\\node.exe` 替换 `node`。

```sh
node bin/serve.mjs --agents --open
```

| 启动方式 | 用途 |
| --- | --- |
| `node bin/serve.mjs` | 本地演练、交接、阅读已有工程 |
| `node bin/serve.mjs --api` | 加上 API 直连，跳过 CLI 探测 |
| `node bin/serve.mjs --agents` | 同时启用 API 和原生 CLI |
| `--dir <目录>` | 选择独立的本机工作区，默认是程序目录旁的 `CoYde-Workspace` |
| `--port 43174` | 换端口。MCP 和命令行客户端要使用同一端口 |
| `--parallel 2` | 自定义模式最多同时执行的项数，可选 1 至 4。一主一副始终逐项执行 |

不要同时在不同端口打开同一个工作区。已有演练服务占用默认端口时，先退出旧服务，再打开完整版。页面暂时断线可以刷新，服务重启后未完成的工程会等待人工处理。

从 0.1.0 更新时，先退出旧服务，把新版解压到与旧版程序文件夹同级的位置。保留原有 `CoYde-Workspace`，自定义目录则继续用原来的 `--dir`。重启后需要重新填 Key。

## 用 API Key 开工

打开首页的 **填 API Key 开工** 或 **连接管理**，选服务后粘贴 Key。默认给主控和副手分别预填模型名。模型 ID 可以按实际账户权限改。两端用同一家只需填一次，跨服务勾选副手选项，再填第二把 Key。切换服务会清空对应输入框。

| 服务 | 主控预设 | 副手预设 | 接口与官方说明 |
| --- | --- | --- | --- |
| OpenAI | `gpt-6.3-astra` | `gpt-6-luna` | [Responses](https://developers.openai.com/api/reference/resources/responses/methods/create) · [主控](https://developers.openai.com/api/docs/models/gpt-6.3-astra) · [副手](https://developers.openai.com/api/docs/models/gpt-6-luna) |
| DeepSeek | `deepseek-v4-pro` | `deepseek-flash` | [模型和价格](https://api-docs.deepseek.com/quick_start/pricing) |
| 智谱 GLM 国内站 | `glm-5.4` | `glm-5.3-flash` | [对话补全](https://docs.bigmodel.cn/api-reference/模型-api/对话补全.md) |
| Z.AI 国际站 | `glm-5.4` | `glm-5.3-flash` | [Chat Completions](https://docs.z.ai/api-reference/llm/chat-completion.md) |

保存配置后，工作台仅检查格式。实际派发才会验证账户权限，可能产生费用。没有 Key 的情况下，可先用内置演练熟悉流程。**订阅、CLI 登录和 API 额度请分别核对**。

模型名称和价格可能变动。工程会固定服务和模型名，换成另一套后旧任务会暂停，恢复设置或复制为新草稿再跑。若更新了同一模型的 Key，确认新 Key 也有相应权限。

### 自定义或本地服务

仅启动工作台的人能指定自定义服务地址。使用标准 Chat Completions 的服务，把基址设置到版本前缀，不要写 `/chat/completions` 后缀。

```powershell
$env:COYDE_CUSTOM_BASE_URL = 'http://127.0.0.1:8080/v1'
node bin/serve.mjs --api --open
```

选择 **自定义兼容服务**，手填主副模型 ID。只允许 HTTPS 或本机 `http://127.0.0.1`，后者可不填 Key。不要把凭据拼到 URL 里。服务须能按要求输出完整 JSON。该路径不向服务发送工具列表。

## 新建工程

可从这个例子开始。

> 实现一个 ES 模块 `latency.mjs`，具名导出 `latency(ms)`。只接受非负整数，其他输入一律返回 `invalid`。小于 100 返回 `fast`，100 至 499 返回 `steady`，500 及以上返回 `slow`。再交一份 `cases.json`，按顺序列出 `-1`、`0`、`99`、`100`、`499`、`500`、`900`、`1.5` 和字符串 `"50"` 的输入与预期值，每项格式为 `[输入,预期值]`。

1. 选择主控、子任务上限，按需附少量文本。默认先看计划，确认前只请求一次主控。手动分工可以跳过自动拆解。
2. 检查每项任务的文件名、接口、验收条件和前置依赖。主控可能误写需求，发现问题可以当场修改。默认副手看不到完整目标和原始材料，必要的信息要写进当前分工。
3. 要做本地 JSON 对照，展开可选项，选择 [cases.json](../examples/latency/cases.json)，把交付路径写成 `cases.json`。工作台保留规范化摘要。对象字段顺序、空白可以不同，类型、取值和数组顺序须一致。最多 64,000 个字符，拒绝重复键和超过安全范围的整数。这个检查只验证指定的 JSON 文件。
4. 保存草稿，预览实际分工，确认调用。单个任务最多交付 10 份文本文件，合计 64,000 个字符。设置约定路径后，漏交、多交和改名都会暂停该项。
5. 查看交付和复核。下载到单独目录审查后自行测试。**录入测试结果** 会绑定当前版本的产物摘要。选择 **验收前需测试记录** 可防止只凭模型意见验收。

主控自动返工需显式开启。只允许一次指定返工，重做选中项、依赖它的下游和主控复核。手动重试或返工会另算调用。**恢复上一版** 恢复文件和复核状态，已经产生的用量不会退回。

### 对照失败后

点 **定位差异**。在当前标签页中，工作台可以继续读取你刚选的文件。切换工程或刷新后需要重选。摘要不一致时会清空预览，避免拿错参考文件。预览按数组下标和对象字段定位，显示差异总数及前 12 处，长值会截短。下标从 0 开始。

| 现象 | 操作 | 会发出什么 |
| --- | --- | --- |
| 交付多了几项或顺序错误，所需项原本就齐全 | **预览本机整理**，检查原下标和完整内容 | 确认后只提交下标给本机服务。服务从旧交付中逐项取出原文，再次验证预存摘要，把整理后的交付发给主控复核一次 |
| 值错、类型错、缺项或有下游任务 | **起草返工要求**，编辑后提交 | 草稿仅使用数量、数字下标和核对要求。提交后重做该项及依赖它的下游，然后复核 |
| 缺少指定文件或 JSON 无效 | 查看具体原因，检查任务约定 | 不生成误导性的差异表，手动修正分工或要求返工 |

本机整理只适用于模型复核模式下、已经完成且没有下游依赖的单文件任务，文件最外层须为数组。每一项只能取一次，至少保留一项。不会从参考文件补值。预览不调用模型，确认整理后会保存上一版，当前版须重新测试。测试记录或复核有争议时可携带实测证据单独请主控复查。

对照只接受可按数值原样读回的 JSON 数字，超出安全整数范围或会丢失十进制精度时请改用字符串。旧版本若使用过这样的数字，请用字符串形式的正确答案新建对照。

## 用 Codex 和 ZCode 互派任务

在两端配置好可用模型和登录。**已检测** 只表示找到了程序。原生适配器用临时工作目录启动任务，CLI 端的认证、模型和服务商配置仍须可用。若某一端依赖仅在图形界面内生效的设置，可改用 API 直连。

- 可以在启动前设置 `COYDE_CODEX_BIN`、`COYDE_ZCODE_BIN` 指向可执行文件或 CLI 的 JS 入口文件，使用绝对路径。Windows 可指定 `codex.exe` 或 `zcode.cjs`，不接收 shell 命令。
- `COYDE_CODEX_HOME` 允许指定独立且已登录的 Codex 配置。不要把现有凭据或个人指令放进公开工程。ZCode 使用临时运行设置并保留可用的服务配置来源，实际登录能力取决于本机版本。
- 参考 [Codex 非交互模式](https://learn.chatgpt.com/docs/non-interactive-mode)、[ZCode CLI](https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/docs/usage/02-cli-reference.md) 和 [ZCode 权限](https://github.com/zai-org/ZCode/blob/main/apps/zcode-cli/docs/usage/05-permissions.md)。

### 正在聊天的 Agent 当唯一主控

在 **连接管理 → 获取接入配置** 选择发起端。默认可读取整个工作区和创建草稿。只对信任的会话勾选执行权限。原会话主控开关启用时，剪贴板里的配置包含 `--allow-run --as codex` 或 `--allow-run --as zcode`。命令行也可生成同样的内容。

```sh
node bin/connect.mjs --client codex --allow-run --session
node bin/connect.mjs --client zcode --allow-run --session
```

将第一份输出合并到 [Codex 的 MCP 配置](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)，第二份可粘贴到 [ZCode 的 MCP 服务设置](https://zcode.z.ai/cn/docs/mcp-services)。只接入要发起派单的那一端也可以。配置含绝对路径，移动目录后要重新生成。CoYde 不会替你写入这些文件。

可以把下面这段交给已接入的会话。

> 你来当唯一主控。用 coyde_delegate 让副手写一个 ES 模块的 CSV 单行解析器，路径 csv.mjs，正确处理空字段、引号和双引号转义。用 coyde_wait 取回结果，亲自检查边界，再用 coyde_decide 提交通过或返工意见，等我验收。

默认让对端 CLI 干活。想让配置好的 API 副手做，补一句“这次 coyde_delegate 用 mode=api”。这时 API 主模型不会被额外调用。一次派单对应一个工程、一位副手、一项任务。可在同一会话继续分配另一项工作。

原会话复核权绑定发起派单的 MCP 服务进程。进程重启或失联后，交付仍能下载。需要新复核时，在调度台选择 **改用独立复核**，确认后调用对应主模型。单独复核不会重跑副手。

### 让工作台自行规划

关闭原会话主控开关可使用 `coyde_dispatch`。不带 `--allow-run` 时只保存草稿。使用 `run=true` 需要执行权限。`coyde_wait` 最长等待 30 秒，仍在执行时可再次调用。没有允许 Agent 代替操作者验收的 MCP 工具。

```sh
node bin/dispatch.mjs status
node bin/dispatch.mjs submit --file examples/project.json
node bin/dispatch.mjs get PROJECT_ID
node bin/dispatch.mjs start PROJECT_ID REVISION --run --wait
node bin/dispatch.mjs approve PROJECT_ID REVISION --run --wait
```

用上一步返回的 `id` 和最新 `revision` 替换占位符。报告测试时，`report.json` 可以写 `{"outcome":"pass","summary":"隔离环境中运行九条用例，全部符合预期"}`。失败时用 `fail` 并填 `taskId`。只录入确实做过的检查。

```sh
node bin/dispatch.mjs verify PROJECT_ID REVISION --file report.json
```

## 交接和排错

会话页支持 JSON、JSONL、Markdown 和文本。先选片段、看交接包、检查遮蔽结果，再把核准的内容带到工程。会话页自身的联网对话是独立选项，只有显式启动 `--online` 并提供 `COYDE_BASE_URL`、`COYDE_MODEL` 及必要的 `COYDE_API_KEY` 才启用，它与调度台的主副密钥分开。

| 遇到的情况 | 下一步 |
| --- | --- |
| 401、403、404 | 核对 Key 所属平台、模型权限和准确 ID，国内站和国际站分开检查 |
| 429 或超时 | 核对余额、限制与任务大小。重试前先看已有文件 |
| 提示模型输出格式不符 | 缩小交付范围，要求完整 JSON，选择支持对应输出格式的模型 |
| 提示工程已更新 | 刷新状态，用最新 revision，防止重复派单 |
| 主控复核失败但文件齐全 | 先下未复核 ZIP。重试时只重新请求缺失的复核 |
| 主控不同意已通过的实测 | 录入本版通过证据，再选 **带测试记录复核**。本地对照不符时先修正文件 |
