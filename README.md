<div align="center">
  <img src="ui/mark.svg" width="64" alt="">
  <h1>CoYde</h1>
  <p><strong>弥补了有 Codex 和 ZCode 却没有 CoYde 的缺点</strong></p>
  <p>一个让 AI 指挥 AI 写代码的开发者工作台</p>
  <p>强主控负责派活和复核，低成本副手负责交付，你负责验收</p>
  <p>
    <a href="https://github.com/moonlight54321/CoYde/releases/latest">下载 Windows x64 便携版</a> ·
    <a href="https://github.com/moonlight54321/CoYde/releases/download/v0.1.2/CoYde-0.1.2-companions.html">先摸一条鱼</a> ·
    <a href="README.en.md">English</a> ·
    <a href="docs/GUIDE.md">接入与派工</a> ·
    <a href="docs/TESTING.md">实测记录</a> ·
    <a href="https://github.com/moonlight54321/CoYde/issues">反馈</a>
  </p>
</div>

以前开两个 AI 窗口，一个叫你把需求发过去，另一个叫你把报错贴回来。忙了一圈，干得最多的是你的 Ctrl+C 和 Ctrl+V。

CoYde 让正在对话的 **Codex 指挥 ZCode**，或让 **ZCode 指挥 Codex**。说清任务、验收条件和文件名，副手交回文件，原会话亲自检查。主控直接用当前会话，不额外再开一个。

没有装这两个客户端也能用。选服务商、填 API Key，工作台会给主控和副手各配一个模型。

![一主一副的工作台，内置命令面板演练与银白龙娘](docs/gallery/board.png)

## 先跑一个不用 Key 的工程

1. 从 [Releases](https://github.com/moonlight54321/CoYde/releases/latest) 下载 `CoYde-*-windows-x64.zip`，解压到可写目录，双击 `CoYde.cmd`。便携包自带 Node.js。
2. 点 **运行演练**。Codex 负责拆解与复核，ZCode 依次交付搜索、键盘输入和测试三个文件。演练由本地脚本驱动，无模型请求。
3. 进 **交付文件** 看代码，再点 **下载工程**。ZIP 内有 `project/`、`manifest.json` 和 `REVIEW.txt`。先读文件，再到隔离的测试目录验证。

源码版使用 Node.js 22.16+，建议 24 LTS。运行工作台无需安装 npm 依赖。可在 Windows、macOS 或 Linux 的终端使用下列命令，主要验证平台为 Windows x64。

```sh
git clone https://github.com/moonlight54321/CoYde.git
cd CoYde
node bin/serve.mjs --agents --open
```

浏览器访问 [本机工作台](http://127.0.0.1:43173/)。只想看演练可以运行 `node bin/serve.mjs`，只启用 API 派工可以运行 `node bin/serve.mjs --api`。

## 怎么选

| 手上有什么 | 在哪里开始 | 谁做决定 |
| --- | --- | --- |
| 只有一把 API Key | **填 API Key 开工**，同一服务选两个模型 | 主模型拆解、复核，副模型逐项交付 |
| 两家服务 | 勾选 **副手使用另一家服务**，各填一把 Key | 主控看全局，副手默认只收当前分工和直接依赖 |
| 已有 Codex 和 ZCode | **新建工程 → 一主一副**，可交换主副 | 主控 CLI 规划和复核，另一端执行 |
| 正在与某个 Agent 聊天 | **连接管理 → 获取接入配置**，选择原会话主控 | 原会话自己复核，只派一次副手。副手可用对端 CLI 或已配置的 API |
| 一段需要接力的旧对话 | **会话与交接**，导入日志，挑出片段，检查后派工 | 你选择要交给主控的上下文 |

API 直连和客户端桥接是两条独立路径。直连直接请求模型服务，不需要登录 Codex 或 ZCode。预设包含 OpenAI、DeepSeek、智谱 GLM 和 Z.AI，可手填模型 ID。模型开放范围、价格和实际用量由服务商决定。

<details>
<summary>看一把 Key 如何配主副模型</summary>

![API 设置，示例没有填写密钥](docs/gallery/api.png)

Key 由本机服务在进程内持有。刷新页面或关闭标签页后仍可用，点 **清除 Key** 或停止服务即可清除。保存配置不会试扣额度，确认派工或授权 MCP 执行才会请求模型。

</details>

## 为什么默认只安排两位

一个写功能的需求，常常只需要有人把边界想清楚，再让另一个人照着边界写完。CoYde 让主控约定接口、文件归属和怎样算做对，副手只做收到的工作。可以一次交付，就不强制拆成多份。

- **先看成本边界**。默认最多三项，副手一次只做一项。选一项时，一次自动拆解、一次执行、一次复核。原会话直接派单可以省掉工作台内两次主控调用。原会话本身仍有正常用量。
- **只返工出错的地方**。退回一个文件对应的任务，连带重做依赖它的下游。其余成果保留，还能恢复上一版。自动返工默认关闭，开启后最多一轮。
- **模型说通过，还是要测**。一轮真实本机联调把 `1.5` 毫秒错判为 `fast`，主控没发现。点 **联调实录** 可以在浏览器复现修正前后的差异。另有本地 JSON 对照和按交付摘要绑定的测试记录。
- **文件由你处理**。产物保存为文本和 ZIP，工作台不自动运行它们，也不改写你的源工程。需要多端并行时，另有自定义模式。

![边界用例回放](docs/gallery/case.png)

### 九行数据交了十行，还要再叫一次副手吗？

一次本机实跑中，副手把第一行搬到了后面，又多写了一行。工作台用预先选定的 JSON 文件做对照，发现正确的九行都在。点 **定位差异 → 预览本机整理**，确认保留哪些原行，再请主控复核。这个例子里副手从头到尾只跑了一次。

缺少正确行或有下游依赖时，工作台保留返工流程。你可以起草修改要求，检查后再发。[实跑记录与复现方法](docs/TESTING.md)

<details>
<summary>看工作台如何找出 7 处差异，复用原来的 9 行</summary>

![交付与对照逐项比较](docs/gallery/diff.png)
![预览按原下标选取的 9 项](docs/gallery/reuse.png)

</details>

## 审核员有话说

**它俩写代码，我负责摸鱼**

[下载单文件试玩页](https://github.com/moonlight54321/CoYde/releases/download/v0.1.2/CoYde-0.1.2-companions.html)，用浏览器打开就能摸头、切换伙伴和边框。无需联网或 API Key，试玩等级和正式工作台分开保存。

<div align="center">
  <img src="ui/dragon.png" width="30%" alt="GPT 银白龙娘">
  <img src="ui/fish-happy.png" width="33%" alt="摸摸 DeepSeek 鲸鱼女仆">
  <img src="ui/fox.png" width="30%" alt="GLM 黑白狐娘">
</div>

中间这条叫 **DeepSeek**。在 **工作伙伴** 里领养鲸鱼女仆，点一下她会眯起眼睛笑，还能加 1 点经验。点到第八下就是二级了。

左边是 **GPT 银白龙娘**，右边是 **GLM 黑白狐娘**。三位都能陪你上班，换班保留各自进度。实际派工和验收也能攒经验。星轨、紫晶、潮汐、月影四款边框可独立切换或关闭。

伙伴只在本机显示，选谁都不改变模型设置，不会多花一笔 API 费用。

桌面上可以按住立绘拖到工作台内任意位置。状态条上的悬浮按钮能放大立绘或收回侧栏。用键盘时，聚焦悬浮按钮后按方向键移动，按 Esc 归位。手机上会自动切成紧凑布局。

[领养画面](docs/gallery/companions.png) · [手机宽度](docs/gallery/mobile.png) · [英文深色界面](docs/gallery/english.png)

## 公开预览

[立项与取舍](docs/PROJECT.md) · [接入指南](docs/GUIDE.md) · [数据边界](SECURITY.md) · [测试方法](docs/TESTING.md) · [版本记录](CHANGELOG.md)

欢迎把真实体验写进 [Issues](https://github.com/moonlight54321/CoYde/issues)。尤其想知道哪一步让你想换回手工派单。请先移除密钥、私人对话、账号和本机路径。

> 挑战宣言　我与Codex Zcode 合斩全球开发者工作台第一名
>
> 宣传署名　本工作台由ChatGPT6.3Astra持续模式耗时24小时开发

以上为创作者提供的宣传语。第一名是挑战目标，24 小时是创意署名中的表述，不代表实测工时或官方排名。CoYde 是独立项目，与所提服务商没有官方合作关系。
