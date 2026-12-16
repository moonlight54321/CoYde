# 实测与复现

[项目简介](../README.md) · [使用指南](GUIDE.md)

本页区分脚本演练、真实客户端连接和真实模型推理。各项结果只代表所列环境，不作为排行榜或费用承诺。

## 看到过的失败

在早期联调里，Codex CLI 负责拆解和用例，ZCode CLI 负责函数。主控静态复核给出通过。实际运行发现 `latency(1.5)` 错误返回 `fast`。只退回函数任务，保留原有 9 条用例。复核输出一度解析失败，重新载入已交付文件后只重试复核。修正版通过原有 9 项和另加的 9 项边界检查。

[首版程序](../examples/latency/before.mjs) · [修正版](../examples/latency/after.mjs) · [原有用例](../examples/latency/cases.json)

```sh
node --test tests/release.test.mjs
```

这组测试先核对版本库中三个样例的固定摘要，再只运行这两份已检查的内置示例。浏览器的 **联调实录** 使用同一组文件。不会从你的工作区选取程序执行。

另一次一主一副实验中，模型把用例里的数字 `-1` 改成字符串 `"-1"`，同时漏掉程序里的整数判断。人工比对发现数据只过 8/9，函数只过 15/18。换向联调时数据 9/9、函数 18/18。两端共用同一个本机模型，没有证据说明哪一个 CLI 的模型更强。现在可以预设本地 JSON 对照，在验收前拦截类型错误。函数行为仍需另做测试。

加入 JSON 对照后又重跑了一次。数据通过 9/9，程序仍只通过 15/18，漏掉 `1.5`、`499.5` 和 `Infinity`。载入该版交付，将三项实测失败退给负责函数的 ZCode，仅重新执行一次副手和一次主控复核。对照数据没有改动。审查修正版源代码后再独立执行，函数 18/18，数据 9/9。反向的一主一副联调也达到 18/18 和 9/9。这说明对照文件能检查数据，不能替你运行程序。

## 一把临时 Key，九行数据，四次请求

在 Chrome 中给主副两席配置同一个本机模型和一把临时测试 Key。重载草稿后确认计划。指定的九个输入与 [用例](../examples/latency/cases.json) 相同，交付文件名为 `latency.json`。副手交了十行，把 `-1` 搬到第八行，还加了一个 `1`。此前一次返工只改了摘要，文件原封未动。

0.1.1 重新实跑时，浏览器标出七处差异，按旧下标 `7, 0, 2, 3, 4, 5, 6, 8, 9` 取回九项。没有复制参考文件里的值。确认后，服务端从自己保存的交付中按下标取出原文，核对规范化摘要，再交主控复核。四次请求依次为规划、执行、复核、整理后再复核，副手共执行一次。通过独立检查、录入测试记录并确认验收后，下载 ZIP，另用 Python 检查归档、清单、行数、类型、顺序和每行分类，九项全对。

[差异截图](gallery/diff.png) · [本机整理预览](gallery/reuse.png) · [含原始失败样例的测试](../tests/json-compare.test.mjs)

另一次测试中，主控先返回了不符合格式的复核，再把“保留无效输入并标记”误读成“移除无效输入”。重启后，重新配置临时 Key，在 **复核与测试** 录入实际通过的证据，点 **带测试记录复核** 后才通过。过程中未重跑副手。调用次数会随输出、失败和重试变化。

可用下面两条命令在不接云端账号的情况下复现本地规则和界面操作。浏览器回归用固定回复重放，确保缺项、重复、文件选错、未确认和恢复上一版等路径能重复检查。

```sh
node --test tests/json-compare.test.mjs tests/acceptance.test.mjs
node qa/comparison-ui.mjs
```

## 验证 0.1.2 的工作伙伴

在新的浏览器配置里打开工作台，侧栏默认显示银白龙娘。打开 **工作伙伴**，选中鲸鱼女仆，领养后返回。点她的头，检查笑脸和经验提示。新领养且经验为零时，点八下升到二级。切换到会话页、刷新或换班再切回，确认进度保留。浏览器禁用本地存储时只在当前页面有效。

用 `node --test tests/release.test.mjs` 核对六张透明图的尺寸、来源和缓存范围。用 `node qa/companions.mjs` 检查两页的中英文和明暗布局、旧偏好、图片不可用时的回退、减少动态效果和重复奖励。用 `node qa/dispatch-ui.mjs` 测试项目介绍页的表情预览与主控切换。

## 验证层次

| 层次 | 怎样测 | 能说明什么 |
| --- | --- | --- |
| 单元和集成 | `node --test` | 分工、依赖、并发控制、重试、敏感信息、导入、版本冲突、ZIP、同源限制、JSON 对照 |
| 浏览器 | `npm run qa:ui` | Chrome 实际操作演练、API 设置、审批、会话交接、主题、边框、伙伴成长及窄屏布局。模型返回为合成数据 |
| 原生派工 | `node qa/native.mjs` | 启动两种 CLI，双向跑完整流程，另测长材料分段。替代模型端只监听本机 |
| 原生会话 | `node qa/supervisor.mjs --session` | 两个真实客户端各当一次 MCP 主控，合计六次 MCP，副手各执行一次，工作台没有新增主控模型请求 |
| 自主调度 | `node qa/supervisor.mjs` | 两个真实客户端各自提交工程，工作台启动规划、执行、复核并返回结果 |
| API 传输 | `node --test tests/direct.test.mjs tests/providers.test.mjs` | 单 Key、跨服务、响应格式、额度确认、超时、取消、重定向、Key 不进入工程。合成响应，未使用厂商付费账号 |
| 真推理 | `node qa/pair-inference.mjs --port 8080` | 本机 Chat Completions 兼容模型在两个角色下完成规划、精简分工、交付和复核。九项数据逐一核对 |

## 环境

主要测试环境为 Windows x64、Node.js 24、Chrome、Codex CLI 0.178.0-alpha.5 和 ZCode CLI 0.18.4。CLI 专项需要本机已安装这两个程序。脚本为测试创建临时目录和独立配置，不会修改正常客户端的账号配置。浏览器专项需要可用的 Chrome 和 `playwright-core`。可以把环境变量 `COYDE_PLAYWRIGHT` 指向其 `index.mjs`，`COYDE_SCREENSHOTS` 指向输出目录。

推理实验使用 [Qwen3-4B-Instruct-2507 的 Q4_K_M](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF) 和本机 llama.cpp 服务。模型文件不打包。使用 API 实验时，指定本机端口和 `--model` 对应名称，默认别名为 `coyde-local`。未使用在线云账号。程序只解析交回的 JSON，检查类别、顺序和类型。不同模型、采样参数与上下文可能产生不同结果。

原生客户端真推理脚本 `qa/inference.mjs --port 8080 --lead codex --pair` 还要求本机服务同时支持 Responses 和 Chat Completions。测试适配器在结构化输出请求中移除本机服务不支持的工具声明，不修改任务文字。此脚本只做 JavaScript 语法检查与 JSON 数据核对。实际运行代码前须先独立审查。

便携版附 [Node.js 24.24.0 x64](https://nodejs.org/en/blog/release/v24.24.0) 和原包 LICENSE。可用以下 PowerShell 命令核对下载的 ZIP，将结果与同一次 Release 的 `SHA256SUMS.txt` 对照。

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath '.\CoYde-0.1.2-windows-x64.zip'
```
