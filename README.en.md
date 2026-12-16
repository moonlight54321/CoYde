# CoYde

**Fixed a bug where having both Codex and ZCode still left you without CoYde.**

One lead. One lower-cost deputy. The developer has the last word.

[简体中文](README.md) · [Windows x64 portable build](https://github.com/moonlight54321/CoYde/releases/latest) · [Public feedback](https://github.com/moonlight54321/CoYde/issues)

CoYde is a local workbench for sending a small assignment between Codex and ZCode. It also works with a single API key and two models. In session-led mode the agent you are already talking to reviews the result. CoYde starts only the deputy.

![English dark mode with the built-in walkthrough](docs/gallery/english.png)

## First run

Extract the portable ZIP somewhere writable and open `CoYde.cmd`. The package includes Node.js and its license. For source builds, use Node.js 22.16 or later, preferably 24 LTS. There are no npm dependencies for normal use.

```sh
git clone https://github.com/moonlight54321/CoYde.git
cd CoYde
node bin/serve.mjs --agents --open
```

Open [localhost](http://127.0.0.1:43173/) and select **EN**. Run the scripted walkthrough first. It produces a downloadable sample project with a review, checksums and three files. It requires no credentials. The dashboard and session views are bilingual. The case study, prompts, release notes and some diagnostics are in Chinese.

## Three ways to work

1. **Direct API**. Pick OpenAI, DeepSeek, BigModel or Z.AI. One provider key can serve both roles. Pick a different provider for the deputy to use two keys. You can override the model IDs. Saving settings makes no inference calls. Keys stay in the local server process until cleared or stopped. Closing the browser does not stop the service.
2. **Local CLIs**. Configure and sign in to the clients yourself. Use **New project**, choose a lead and review the plan. The lead assigns file paths and checks the delivery. The other CLI performs one task at a time. CLI settings determine actual model cost.
3. **Existing session**. In **Connections**, generate an MCP snippet. The default is draft-only. To let a trusted session delegate and review, enable execution and the session-lead option. You can also generate a snippet from a terminal.

```sh
node bin/connect.mjs --client codex --allow-run --session
# For ZCode use --client zcode
```

Merge the snippet into the chosen client and start a new session. Ask it to use `coyde_delegate` to request a CSV parser from its peer, `coyde_wait` to collect the files and `coyde_decide` to review escaped quotes and empty fields. The originating MCP connection owns that decision. A disconnected reviewer can be replaced by the operator via an explicit model call. The operator alone accepts delivery.

## Limits that matter

- The default cap is three assignments. The lead gets the full brief. The deputy gets its task, direct dependencies and relevant rework context. Inspect what the lead writes into the plan. Custom parallel mode is available.
- The optional correction pass reruns only the affected task and dependants, then requests one more review. It runs at most once. Manually retrying a job may still consume quota.
- An optional local reference check compares JSON by canonical SHA-256. Array order and types matter. Independent test records are tied to the exact delivery. Generated code is never run or installed automatically by the scheduler.
- **Inspect mismatch** shows the first 12 differences locally. If a standalone JSON array already contains every required item, **Preview local fix** can select and reorder the original rows. Confirm to send the resulting delivery to the lead for one review. Missing or changed rows still need rework. [See the ten-to-nine example](docs/gallery/reuse.png).
- The service listens only on IPv4 loopback. Use it on a trusted machine. Existing CLI profiles can add context and affect billing. Review [local storage and trust boundaries](SECURITY.md) before enabling paid work.
- Native client integration was exercised on Windows with synthetic loopback responses and a local model. The bundled cloud presets have transport tests. Account access, live cloud billing and relative model quality remain provider-specific.

## Companions

[Download the standalone companion playground](https://github.com/moonlight54321/CoYde/releases/download/v0.1.2/CoYde-0.1.2-companions.html) and open the file in your browser. It works offline and keeps its own progress. The playground is in Chinese.

The two agents are coding. You finally have time to pet a whale.

<div align="center">
  <img src="ui/dragon.png" width="30%" alt="GPT, the silver dragon">
  <img src="ui/fish-happy.png" width="33%" alt="DeepSeek, the smiling whale maid">
  <img src="ui/fox.png" width="30%" alt="GLM, the black-and-white fox">
</div>

Choose **Companions** to adopt the silver dragon, whale maid or black-and-white fox. Click a companion to see her smile and earn 1 XP. Each keeps her own progress when you switch. Pause motion, adjust the frame or hide the portrait at any time. These interactions are local and never change your models or call a provider.

Drag the portrait to float it inside the workbench. Focus the float button and use the arrow keys to move it, or press Esc to dock it again. Narrow screens automatically use a compact layout.

Run `node --test` for the dependency-free checks. See [test notes](docs/TESTING.md), [configuration](docs/GUIDE.md) and [project charter](docs/PROJECT.md). CoYde is independent of the named providers.
