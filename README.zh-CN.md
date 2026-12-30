<div align="center">

<img src="assets/logo.png" width="84" alt="trae-hud logo">

# trae-hud

**TRAE CLI 状态栏的实时终端 HUD，附带安装配置技能与只读 MCP 状态工具。**<br>
模型与思考强度、Git、套餐、积分、吞吐、TTFT、上下文与压缩次数，以及会话里正在使用的工具、技能、MCP 服务、子代理和待办。零凭据、零运行时依赖。

[![CI](https://github.com/ifelseboyxx/trae-hud/actions/workflows/ci.yml/badge.svg)](https://github.com/ifelseboyxx/trae-hud/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform: macOS · Linux · Windows](https://img.shields.io/badge/platform-macOS%20%C2%B7%20Linux%20%C2%B7%20Windows-lightgrey.svg)
![Node ^22.20 || >=24](https://img.shields.io/badge/node-%5E22.20%20%7C%7C%20%3E%3D24-brightgreen.svg)
![Zero Runtime Deps](https://img.shields.io/badge/runtime%20deps-0-D97757)

[安装](#安装) · [显示内容](#显示内容) · [配置](#预览与配置) · [积分](#套餐与积分) · [MCP 工具](#mcp-工具hud_status) · [卸载](#卸载) · [English](README.md)

<img src="assets/preview.svg" width="100%" alt="TRAE CLI 会话底栏中的 trae-hud full 预设：模型与思考强度、目录与 Git 状态、时长、子代理与压缩徽标、会话积分、上下文条、套餐与余额，以及外派的 Codex、Gemini 的实时进度">

</div>

## 为什么

TRAE CLI 跑一轮任务时，你想知道上下文还剩多少、套餐和积分还剩多少、本次会话花了多少，以及哪些工具、MCP 服务和子代理正在运行，而不必离开提示符或翻会话文件。

`trae-hud` 通过 TRAE CLI 的 Command 状态栏 provider 把这些信息渲染在底栏，按终端宽度排布；TRAE CLI 没有上报的指标会如实降级隐藏。TRAE CLI 底栏最多显示四行，所以每个预设都控制在四行以内。

## 显示内容

`full` 预设（默认）：

```text
[DeepSeek-V4.1-Flash (MAX) ✦ xhigh] │ trae-hud git:(main ↑1) 6f +503 -149 │ ◷ 47m │ Agents 1/2 │ [cmp:1] │ Credits ~12.4 │ 118.4 token/s · TTFT 1.6s
Context ███░░░░░░░ 34% (340k/1M) │ Plan: 76% left (22d7h) · Balance 7,642
◐ Tools (33): Bash, Read ×14, Edit ×6 +4 │ ◐ MCPs (2): context7, github │ ◐ Agents (1/2): Explore, general-purpose │ ▸ Todos 2/4 │ ✓ Skills (2): tdd ×2, codebase-design
◐ Bash: pnpm verify | ✓ Read ×14 | ✓ Edit ×6 | ✓ Grep ×5 | ✗ Bash ×4 (1 failed) | ✓ Write ×2 | ✓ WebFetch ×1
```

- **身份行（`identity`）**：模型与思考强度图标（`◔ minimal|low` / `◑ medium` / `◕ high` / `✦ xhigh|max|ultra`）、目录与不加锁的 Git 状态（分支、合并冲突 `=N`、远端 `↑N↓N`、去重改动文件数 `Nf` 及 `+N -M` 增删行数，低于 100 列时降级为 `git:(branch) Nf`）、会话时长、徽标（跳过审批时显示 `⏵⏵ YOLO`，以及子代理、压缩次数 `[cmp:N]`）、本次会话的估算积分，以及性能胶囊（解码 `token/s` 与 `TTFT`）。行宽不够时先丢弃低优先级片段。
- **用量行（`usage`）**：按占用着色的上下文条，百分比与 TRAE CLI 自己的 `Context N% used` 一致，附 `已用/窗口` token 数，接近自动压缩阈值时改为 `compact (已用/阈值)`；随后是套餐剩余比例与到期倒计时，以及积分余额。窄终端下依次隐藏容量、余额与倒计时。
- **活动行（单行汇总 `activity`，或用 `tools`、`skills`、`mcps`、`agents`、`todos` 之一替换它）**：运行中（`◐`）、已完成（`✓`）与失败（`✗`）的条目，按终端宽度排布，溢出显示 `+N more`。宽度足够时汇总行列出工具、MCP 服务、子代理与技能的名称；行宽不够时先把工具清单收回为计数，技能名称最后收回。后台子代理以 `&` 标记。
- **外派 Agent**：当前会话通过工具派出其他编程 Agent，该工具只要写出 [Agent Progress](docs/host-contracts.md#agent-progress-files-v1) 进度文件，任何预设下都会实时显示，例如 `◐ Gemini Rewrite intro 03:42 · run pnpm test · 17 steps · 4s ago`。它们占用最后几行：底栏有四行时，身份行和用量行保留，最多两个 Agent 替换活动行，还有更多时在末尾显示 `+N more`。`◌ … quiet` 表示 90 秒没有动静，`! … no activity` 表示 5 分钟没有动静。其他客户端或其他 TRAE CLI 会话派出的不显示。无需配置，整次派发结束 30 秒后自动消失。

模型、目录与分支使用当前 TRAE CLI 主题自己的 `status-model`、`status-path`、`status-branch` 颜色，次要文字用 `status-metadata`，品牌色与 TRAE CLI 启动横幅一样取终端的绿色。警告为黄色，失败为红色。

### 预设

| 预设 | 行 | 片段 |
| :--- | :--- | :--- |
| `full`（默认） | `identity`、`usage`、`activity`、`tools` | 全部 |
| `compact` | `identity`、`usage`、`activity` | 全部 |
| `agents` | `identity`、`usage`、`agents`、`tools` | 全部 |
| `minimal` | `identity`、`usage` | `model`、`git`、`context`、`quota` |
| `zen` | `identity`（行内折叠 `Ctx%` 与 `Plan%`） | `model`、`git`、`context`、`quota` |
| `supplement` | `identity`、`usage`、`activity`、`tools` | 除 `model` 与 `context` 外全部 |

配置最多四行，`configure --enable` 会拒绝第五行。TRAE CLI 上报的底栏行数更少时，HUD 只渲染相应行数。

## 安装

需要 Node.js `^22.20.0 || >=24.0.0` 与 TRAE CLI（已在 0.223.0 与 0.224.0 验证）。

```bash
traecli plugin marketplace add ifelseboyxx/trae-hud
traecli plugin install terminal-hud@trae-hud
```

然后在 TRAE CLI 里运行技能来启用状态栏：

```text
/terminal-hud:hud setup
```

插件无法自行设置状态栏，所以 setup 会执行 `trae-hud wire`。它只通过 TRAE CLI 自己的配置 API 写 `~/.trae/traecli.toml`（或 `$TRAE_HOME/traecli.toml`）里的 `[tui.statusline]` 表，注释与其他键保持原样：

```toml
[tui.statusline]
type = "command"
command = "'/path/to/node' '/path/to/plugin/dist/hud.mjs'"
command_format = "ui_tree"
refresh_interval = 1
```

已有的他人 `[tui.statusline]` 会先备份，`unwire` 时恢复。TRAE CLI 只在受信任工作区运行 Command 状态栏；未受信任的目录里底栏保留内置项。项目的 `.trae/traecli.toml` 可以为该项目设置自己的 `[tui.statusline]`，`status` 会指出这类配置层。

每个配置文件在 `~/.config/trae-hud/statusline-<hash>.json` 中有独立的恢复记录，请保留到 `unwire` 恢复原表为止。

### 升级

```bash
traecli plugin marketplace upgrade trae-hud
traecli plugin upgrade terminal-hud@trae-hud
```

然后再运行一次 `/terminal-hud:hud setup`。插件目录按版本区分，升级后旧的命令路径会失效；`/terminal-hud:hud check` 会报告失效路径。

### 从源码运行

```bash
git clone https://github.com/ifelseboyxx/trae-hud.git && cd trae-hud
node src/cli-entry.ts wire     # 借助 Node 类型剥离直接运行 src/
node src/cli-entry.ts status   # 接线状态、配置与缓存位置
```

## 预览与配置

可以用自然语言询问 `/terminal-hud:hud`，也可以直接运行 CLI。下文的 `trae-hud` 指 `node <插件根目录>/dist/cli.mjs`，技能会替你解析插件根目录。

```bash
trae-hud preview --all --width 120   # 用固定样例会话渲染全部预设
trae-hud preview --live              # 按原宽度重渲染 TRAE CLI 最近一次发来的真实帧
trae-hud preview --live --width 80   # ……或换成任意宽度

trae-hud configure minimal                         # 切换预设（会丢弃行与片段的覆盖项）
trae-hud configure --disable tools --enable todos  # 替换一个行模块（最多四行）
trae-hud configure --disable cost                  # 隐藏一个行内片段
trae-hud configure --set maxAgentChips=4
trae-hud configure --set creditsTtlSec=600
trae-hud configure --reset
trae-hud configure --show                          # 查看生效配置
```

| 键 | 取值 | 默认 |
| :--- | :--- | :---: |
| `preset` | `full` \| `compact` \| `agents` \| `minimal` \| `zen` \| `supplement` | `full` |
| `lines` | 从 `identity`、`usage`、`activity`、`tools`、`skills`、`mcps`、`agents`、`todos` 中按序选取至多四个 | 随预设 |
| `segments` | `model`、`git`、`duration`、`badges`、`cost`（会话积分）、`perf`、`context`、`quota`（套餐与余额）的布尔开关 | 随预设 |
| `maxAgentChips` | 整数 `0..20`（`0` 隐藏子代理行） | `8` |
| `creditsPolling` | `true` \| `false`：是否在后台刷新套餐与余额 | `true` |
| `creditsTtlSec` | 整数 `60..3600`：两次刷新的间隔秒数 | `300` |

配置位于 `~/.config/trae-hud/config.json`（`XDG_CONFIG_HOME`），缓存位于 `~/.cache/trae-hud/`（`XDG_CACHE_HOME`），POSIX 下目录为 `0o700`、文件为 `0o600`。相对路径的 `XDG_*` 按 XDG 规范忽略。行宽取 TRAE CLI 发来的 `terminal.columns`，`TRAE_HUD_WIDTH` 可覆盖。`NO_COLOR` 关闭颜色。

## 套餐与积分

TRAE CLI 按积分计费，没有时间窗口。HUD 显示的内容与 `/status` 一致：

- `Plan: 76% left (22d7h)`：套餐剩余比例，以及距套餐周期结束的时间。
- `Balance 7,642`：账户积分余额，取整显示。
- `Credits ~12.4`：本次会话的花费，按会话开始时的余额减去当前余额估算。同一时段内其他会话或 TRAE IDE 的消耗也会计入，所以带 `~`。余额每 `creditsTtlSec` 秒（默认 300）取一次，短会话可能仍显示 `~0`。

HUD 从不读取凭据。每隔 `creditsTtlSec` 秒，一次状态栏刷新会在后台启动独立的 `traecli app-server`，向它发送 `account/rateLimits/read`，与 TRAE CLI 自己的客户端发的请求相同。该请求由 TRAE CLI 用自己的登录态签名，HUD 只把结果存进缓存。把 `creditsPolling` 设为 `false` 可停止刷新，关闭 `cost` 与 `quota` 片段可隐藏这些数字。

## MCP 工具（`hud_status`）

只读的 `hud_status` 工具把最近一帧重渲染为纯文本，会读取当前 HUD 设置、Git 状态与 Rollout 活动。可选参数 `width` 接受 40 到 240 列。显示哪些指标取决于预设与可用宽度。

TRAE CLI 在插件目录里启动插件的 MCP 服务，因此工具优先使用其所在项目的帧，没有时使用所有项目中最新的帧，标签会注明来源。没有帧时，运行 `/terminal-hud:hud check` 并等状态栏刷新。

## 卸载

先解除状态栏再移除插件，避免 TRAE CLI 保留指向已删除目录的命令：

```text
/terminal-hud:hud uninstall
```

或手动执行：

```bash
trae-hud unwire            # 恢复备份的 [tui.statusline]（仅当当前项归属本 HUD）并清理缓存
trae-hud unwire --purge    # 同时删除 config.json，保留其他恢复记录
traecli plugin uninstall terminal-hud@trae-hud
```

如果你手动删掉了 `[tui.statusline]`，而 `unwire` 仍保有你之前的表，它会报告 `restore-pending`。要恢复，请在移除插件前先运行 `trae-hud wire` 再运行 `trae-hud unwire`。两种路径都会保留备份，直到恢复成功。

如果 `unwire` 报错，请在解决前保留插件。状态栏归属他人时不动 Hud Home；否则清理已知缓存。两种模式都保留无关文件。

## 工作原理

```text
状态栏数据（stdin JSON）     ──┐
会话 Rollout JSONL          ──┼──> 采集器（只读）──> 纯渲染 ──> UI tree（stdout JSON）
git（不加可选锁）            ──┤
积分缓存（Hud Home）         ──┘ <── 后台经 `traecli app-server` 刷新
```

| 指标 | 来源 | 精度 |
| :--- | :--- | :--- |
| 上下文 | 状态栏数据 `context_display.usedPercentage` 与 `rawContextWindow`；token 数取 Rollout 最近的 `token_count` | 精确，与 TRAE CLI 底栏数字一致 |
| 压缩次数 `[cmp:N]` | Rollout `compacted` 记录 | 精确 |
| 自动压缩阈值 | Rollout `token_count.info.auto_compact_token_limit` | 精确 |
| 模型、思考强度、权限模式 | 状态栏数据 `model`、`effort.level`、`permission_mode` | 精确 |
| 时长 | Rollout `session_meta` 开始时间 | 自会话开始起算 |
| `TTFT` | Rollout `task_complete.time_to_first_token_ms` | 宿主实测，最近一轮已完成的对话 |
| `token/s` | Rollout 输出 token 数除以 `duration_ms - time_to_first_token_ms` | 仅统计只发一次模型请求且未调用工具的轮次；低于 200 ms 或 16 token 时隐藏 |
| 套餐、余额 | `traecli app-server` 的 `account/rateLimits/read` | 截至最近一次刷新（`creditsTtlSec`） |
| 会话积分 | 会话开始时余额减当前余额 | 估算值，含同一时段账户上的其他消耗 |
| 等待审批 | 无 | **不可用**：状态数据的 `status` 不变，且审批弹窗打开期间 TRAE CLI 不运行状态栏渲染 |
| 工具、技能、MCP、子代理、待办 | Rollout `function_call` / `function_call_output`、`item_completed`（失败命令、子代理线程及其完成、用 `$` 点名的技能）、`TaskCreate` / `TaskUpdate` / `TodoWrite` / `update_plan`、`Skill`、`mcp__` 工具 | Rollout 记录到的部分精确 |
| 美元成本 | 无 | **不可用**：TRAE CLI 只上报积分，不上报美元 |
| `Cache%` 与缓存异常 | 无 | **不可用**：Rollout 不记录缓存 token 数 |
| Fast 档位、团队 | 无 | **不可用**：TRAE CLI 没有这类状态 |

Rollout 采用增量扫描：按 Rollout 缓存解析状态与字节偏移，每次刷新只读取新增的完整行，文件被替换时触发重扫。TRAE CLI Home 之外的 Rollout 一律忽略。模型写入的文本（工具目标、描述、待办）在渲染前剥离终端转义序列与双向控制字符。详见 [docs/architecture.md](docs/architecture.md) 与 [docs/host-contracts.md](docs/host-contracts.md)。

## 安全

零凭据接触，每次 `pnpm verify` 都做静态检查：`src/` 中没有网络模块，不接触 TRAE CLI 凭据文件（`secrets/`、`auth.json`）与钥匙串；对 TRAE CLI 文件只有一个带归属校验的写入点：经 TRAE CLI 配置 API 写 `[tui.statusline]`。除 `git` 外，HUD 只会启动 `traecli app-server` 这一个进程。详见 [SECURITY.md](SECURITY.md)。

## 开发

```bash
pnpm install --frozen-lockfile
pnpm verify        # lint、format:check、typecheck、validate、build、dist:check、test
pnpm check:fast    # 快速静态检查
pnpm dev           # README 与文档的热更新预览
pnpm preview:svg   # 重新生成 assets/preview.svg
```

`dist/` 跟踪在 `main` 分支上（[ADR-0001](docs/adr/0001-track-standalone-dist-on-main.md)），每次改动源码都要提交重新构建的产物。参见 [CONTRIBUTING.md](CONTRIBUTING.md)、[RELEASING.md](RELEASING.md) 与 [CHANGELOG.md](CHANGELOG.md)。

## 致谢

移植自 [claude-hud](https://github.com/ifelseboyxx/claude-hud)，即 Claude Code 版的同款 HUD。

## 许可

[MIT](LICENSE)
