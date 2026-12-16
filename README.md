# pi-agents-md-tracker

项目自己维护 AGENTS.md，不需要全局规则。

- **自动创建**：Pi 终端交互会话在受信任的项目根目录启动时，如果同目录没有 AGENTS.override.md、AGENTS.md 或 CLAUDE.md，独占创建一份包含「任务委派」和「本文件维护规则」的 AGENTS.md。不会覆盖已有文件、检查旧标记或强制回填。Pi 在 session_start 之前已经扫描文件，所以本次新建的文件会作为实际项目上下文参与首轮，不额外追加隐藏提示。
- **范围**：识别 .git 目录/工作树文件和常用的独立项目清单（具体见 index.ts 的 MANIFESTS）。不在父目录写入，也不因子包的清单重复生成。跳过用户主目录、盘根、桌面、下载、文档、Pi 配置目录、常见依赖目录。非交互、RPC、不受信任项目和 CLI `--no-context-files`（`-nc`）不自动建文件。
- **任务委派**：难拆分或依赖大量前文的任务由主 Agent 处理。其余任务若需干净上下文，或中间信息多、回传少，优先用 `subagent`。这只是模型指引，插件不自动派发。
- **维护规则**：新文件默认不改，只记跨会话有效、影响决策且难以低成本重建的结论。规则由模型遵循，不拦截写入。
- **手动整理**：`/init [关注点]` 可初始化项目或精简已有说明，删除流水账和易查事实，不强制替换项目约定。`prompts/init.md` 末尾的 `# AGENTS.md` 区块也是自动创建的文件内容。
- **体积提醒**：每个交互会话首轮按 Pi 加载的各份 AGENTS.md / AGENTS.override.md 独立计算 UTF-8 字节数；达到 24 KiB 的合并为一次 UI 提醒，不限制写入、不截断、不调模型。阈值只用于提醒，不写入模板。

安装：`pi install git:github.com/SomeTestZero/pi-agents-md-tracker`。修改后重启或 `/reload`。测试（Node 24）：`node --test test/tracker.test.mjs`。
