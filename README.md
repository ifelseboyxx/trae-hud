<div align="center">

<img src="assets/logo.png" width="84" alt="trae-hud logo">

# trae-hud

**A live terminal HUD for the TRAE CLI status line, with a setup skill and a read-only MCP status tool.**<br>
Model and effort, Git, plan, credits, throughput, TTFT, context and compactions, and the tools, skills, MCP servers, subagents and todos active in the session. Zero credentials, zero runtime dependencies.

[![CI](https://github.com/ifelseboyxx/trae-hud/actions/workflows/ci.yml/badge.svg)](https://github.com/ifelseboyxx/trae-hud/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Platform: macOS · Linux · Windows](https://img.shields.io/badge/platform-macOS%20%C2%B7%20Linux%20%C2%B7%20Windows-lightgrey.svg)
![Node ^22.20 || >=24](https://img.shields.io/badge/node-%5E22.20%20%7C%7C%20%3E%3D24-brightgreen.svg)
![Zero Runtime Deps](https://img.shields.io/badge/runtime%20deps-0-D97757)

[Install](#install) · [What you see](#what-you-see) · [Configure](#preview-and-configure) · [Credits](#plan-and-credits) · [MCP tool](#mcp-tool-hud_status) · [Uninstall](#uninstall) · [简体中文](README.zh-CN.md)

<img src="assets/preview.svg" width="100%" alt="A TRAE CLI session with the trae-hud full preset in the footer: model and effort, folder and Git status, duration, agent and compaction badges, session credits, context bar, plan and balance, and live progress of dispatched Codex and Gemini agents">

</div>

## Why

While TRAE CLI works through a turn, you want to see how full the context is, how much of your plan and credits remain, what the session has spent, and which tools, MCP servers and subagents are running, without leaving the prompt or tailing session files.

`trae-hud` renders that in TRAE CLI's footer through its Command statusline provider, packed to the terminal width, and degrades honestly when TRAE CLI does not report a metric. TRAE CLI shows at most four footer rows, so every preset fits in four.

## What you see

`full` preset (default):

```text
[DeepSeek-V4.1-Flash (MAX) ✦ xhigh] │ trae-hud git:(main ↑1) 6f +503 -149 │ ◷ 47m │ Agents 1/2 │ [cmp:1] │ Credits ~12.4 │ 118.4 token/s · TTFT 1.6s
Context ███░░░░░░░ 34% (340k/1M) │ Plan: 76% left (22d7h) · Balance 7,642
◐ Tools (33): Bash, Read ×14, Edit ×6 +4 │ ◐ MCPs (2): context7, github │ ◐ Agents (1/2): Explore, general-purpose │ ▸ Todos 2/4 │ ✓ Skills (2): tdd ×2, codebase-design
◐ Bash: pnpm verify | ✓ Read ×14 | ✓ Edit ×6 | ✓ Grep ×5 | ✗ Bash ×4 (1 failed) | ✓ Write ×2 | ✓ WebFetch ×1
```

- **Identity (`identity`)**: model with effort glyph (`◔ minimal|low` / `◑ medium` / `◕ high` / `✦ xhigh|max|ultra`), folder and non-locking Git status (branch, conflict count `=N` when present, upstream `↑N↓N`, deduplicated changed file count `Nf`, and `+N -M` line counts; degrades to `git:(branch) Nf` below 100 columns), session duration, badges (`⏵⏵ YOLO` when approvals are bypassed, agents, compactions `[cmp:N]`), this session's estimated credits, and a perf capsule (decode `token/s` and `TTFT`). Lower-priority segments drop first when the row would overflow.
- **Usage (`usage`)**: color-coded context bar with the same percentage as TRAE CLI's own `Context N% used`, `used/window` tokens, and `compact (used/limit)` once usage nears the auto-compact limit; then the plan's remaining share with the time until it ends, and the credit balance. Capacity, balance and countdown drop in that order on narrow panes.
- **Activity (`activity` summary, or one of `tools`, `skills`, `mcps`, `agents`, `todos` in its place)**: running (`◐`), completed (`✓`) and failed (`✗`) items, packed to the terminal width with `+N more`. The summary names the tools, MCP servers, agents and skills when the row has room; on a narrow row the tool list falls back to a count first and the skill names last. Background agents are marked `&`.
- **Dispatched agents**: when this session starts a dispatcher that runs other coding agents and publishes [Agent Progress](docs/host-contracts.md#agent-progress-files-v1) files, they appear live under every preset, for example `◐ Gemini Rewrite intro 03:42 · run pnpm test · 17 steps · 4s ago`. They take the last rows: with four rows, identity and usage stay, and up to two agents replace the activity rows, ending in `+N more` when there are others. `◌ … quiet` means no activity for 90 seconds and `! … no activity` for 5 minutes. Agents dispatched by other clients or other TRAE CLI sessions are not shown. Nothing to configure; the rows leave 30 seconds after the dispatch ends.

Model, folder and branch use the active TRAE CLI theme's own `status-model`, `status-path` and `status-branch` colors, secondary text uses `status-metadata`, and the brand uses the terminal's green, as TRAE CLI's banner does. Warnings are yellow, failures red.

### Presets

| Preset | Lines | Segments |
| :--- | :--- | :--- |
| `full` *(default)* | `identity`, `usage`, `activity`, `tools` | all |
| `compact` | `identity`, `usage`, `activity` | all |
| `agents` | `identity`, `usage`, `agents`, `tools` | all |
| `minimal` | `identity`, `usage` | `model`, `git`, `context`, `quota` |
| `zen` | `identity` (folds `Ctx%` and `Plan%` inline) | `model`, `git`, `context`, `quota` |
| `supplement` | `identity`, `usage`, `activity`, `tools` | all but `model` and `context` |

A config may hold at most four lines; `configure --enable` refuses a fifth. When TRAE CLI reports fewer footer rows, the HUD renders only that many.

## Install

Requires Node.js `^22.20.0 || >=24.0.0` and TRAE CLI (verified with 0.223.0 and 0.224.0).

```bash
traecli plugin marketplace add ifelseboyxx/trae-hud
traecli plugin install terminal-hud@trae-hud
```

Then, inside TRAE CLI, run the skill to activate the status line:

```text
/terminal-hud:hud setup
```

Plugins cannot set the status line themselves, so setup runs `trae-hud wire`. It writes only the `[tui.statusline]` table of `~/.trae/traecli.toml` (or `$TRAE_HOME/traecli.toml`), through TRAE CLI's own config API, so comments and every other key stay as they are:

```toml
[tui.statusline]
type = "command"
command = "'/path/to/node' '/path/to/plugin/dist/hud.mjs'"
command_format = "ui_tree"
refresh_interval = 1
```

A foreign `[tui.statusline]` is backed up first and restored on `unwire`. TRAE CLI runs Command statuslines in trusted workspaces only; in an untrusted folder the footer keeps its built-in items. A project's `.trae/traecli.toml` may set its own `[tui.statusline]` for that project; `status` names such a layer.

Each config file has a separate recovery record in `~/.config/trae-hud/statusline-<hash>.json`. Keep it until `unwire` restores the original table.

### Upgrade

```bash
traecli plugin marketplace upgrade trae-hud
traecli plugin upgrade terminal-hud@trae-hud
```

Then run `/terminal-hud:hud setup` again. The plugin directory is versioned, so the old command path stops existing after an upgrade. `/terminal-hud:hud check` reports a stale path.

### From source

```bash
git clone https://github.com/ifelseboyxx/trae-hud.git && cd trae-hud
node src/cli-entry.ts wire     # runs src/ directly via Node type stripping
node src/cli-entry.ts status   # wiring, config and cache locations
```

## Preview and configure

Ask `/terminal-hud:hud` in natural language, or run the CLI directly. Below, `trae-hud` stands for `node <plugin root>/dist/cli.mjs`; the skill resolves the plugin root for you.

```bash
trae-hud preview --all --width 120   # every preset against a fixed sample session
trae-hud preview --live              # re-render the last real frame TRAE CLI sent, at its width
trae-hud preview --live --width 80   # ...or at any other width

trae-hud configure minimal                         # switch preset (drops line/segment overrides)
trae-hud configure --disable tools --enable todos  # swap a line module (at most four lines)
trae-hud configure --disable cost                  # hide an inline segment
trae-hud configure --set maxAgentChips=4
trae-hud configure --set creditsTtlSec=600
trae-hud configure --reset
trae-hud configure --show                          # show the effective config
```

| Key | Values | Default |
| :--- | :--- | :---: |
| `preset` | `full` \| `compact` \| `agents` \| `minimal` \| `zen` \| `supplement` | `full` |
| `lines` | ordered subset of at most four of `identity`, `usage`, `activity`, `tools`, `skills`, `mcps`, `agents`, `todos` | preset |
| `segments` | booleans for `model`, `git`, `duration`, `badges`, `cost` (session credits), `perf`, `context`, `quota` (plan and balance) | preset |
| `maxAgentChips` | integer `0..20` (`0` hides the agents row) | `8` |
| `creditsPolling` | `true` \| `false`: refresh plan and balance in the background | `true` |
| `creditsTtlSec` | integer `60..3600`: seconds between refreshes | `300` |

Config lives in `~/.config/trae-hud/config.json` (`XDG_CONFIG_HOME`), caches in `~/.cache/trae-hud/` (`XDG_CACHE_HOME`), with `0o700` directories and `0o600` files on POSIX. Relative `XDG_*` paths are ignored, as the XDG spec requires. The row width comes from the `terminal.columns` TRAE CLI sends; `TRAE_HUD_WIDTH` overrides it. `NO_COLOR` turns colors off.

## Plan and credits

TRAE CLI bills in credits rather than time windows. The HUD shows what `/status` shows:

- `Plan: 76% left (22d7h)`: the remaining share of your plan and the time until the plan period ends.
- `Balance 7,642`: the account's credit balance, in whole credits.
- `Credits ~12.4`: this session's spend, estimated as the balance when the session started minus the balance now. Other sessions or TRAE IDE spending in the same period count too, hence the `~`. The balance is fetched every `creditsTtlSec` seconds (300 by default), so a short session may still show `~0`.

The HUD never reads a credential. Every `creditsTtlSec` seconds, a status line update starts a detached `traecli app-server` and asks it for `account/rateLimits/read`, the same request TRAE CLI's own clients make. TRAE CLI signs that request with its own login; the HUD stores only the answer in its cache. Set `creditsPolling` to `false` to stop the refresh, or disable the `cost` and `quota` segments to hide the numbers.

## MCP tool (`hud_status`)

The read-only `hud_status` tool re-renders the latest frame as plain text. It reads current HUD settings, Git status and Rollout activity. Optional `width` accepts 40 to 240 columns. The preset and available space determine which metrics appear.

TRAE CLI starts plugin MCP servers in the plugin directory, so the tool uses the frame of the project it runs in when there is one, and otherwise the newest frame across projects; the label says which. For a missing frame, run `/terminal-hud:hud check` and let the status line refresh.

## Uninstall

Detach the status line before removing the plugin, so TRAE CLI never keeps a command pointing at a deleted directory:

```text
/terminal-hud:hud uninstall
```

or manually:

```bash
trae-hud unwire            # restore the backed-up [tui.statusline] (only if the current one is ours) and remove caches
trae-hud unwire --purge    # also remove config.json, keeping other recovery records
traecli plugin uninstall terminal-hud@trae-hud
```

If you deleted `[tui.statusline]` manually, `unwire` reports `restore-pending` when it still has your previous table. To restore it, run `trae-hud wire` and then `trae-hud unwire` before removing the plugin. Both paths keep the backup until restoration succeeds.

If `unwire` reports an error, keep the plugin installed until you resolve it. A foreign status line leaves Hud Home untouched. Otherwise cleanup removes known caches. Both modes preserve unrelated files.

## How it works

```text
statusline payload (stdin JSON) ──┐
session Rollout JSONL            ──┼──> collectors (read-only) ──> pure render ──> UI tree (stdout JSON)
git (no optional locks)          ──┤
credits cache (Hud Home)         ──┘ <── detached refresh via `traecli app-server`
```

| Metric | Source | Fidelity |
| :--- | :--- | :--- |
| Context | payload `context_display.usedPercentage` and `rawContextWindow`; tokens from the Rollout's latest `token_count` | exact, same number as TRAE CLI's footer |
| Compactions `[cmp:N]` | Rollout `compacted` records | exact |
| Auto-compact window | Rollout `token_count.info.auto_compact_token_limit` | exact |
| Model, effort, permission mode | payload `model`, `effort.level`, `permission_mode` | exact |
| Duration | Rollout `session_meta` start time | since the session started |
| `TTFT` | Rollout `task_complete.time_to_first_token_ms` | host-measured, latest completed turn |
| `token/s` | Rollout output tokens over `duration_ms - time_to_first_token_ms` | only turns with a single model request and no tools; hidden below 200 ms or 16 tokens |
| Plan, balance | `traecli app-server` `account/rateLimits/read` | as of the last refresh (`creditsTtlSec`) |
| Session credits | balance at session start minus current balance | estimate; includes other spending on the account in the same period |
| Approval wait | none | **Unavailable**: the payload's `status` does not change, and TRAE CLI runs no status line render while an approval prompt is open |
| Tools, skills, MCPs, agents, todos | Rollout `function_call` / `function_call_output`, `item_completed` (failed commands, subagent threads and their completion, skills named with `$`), `TaskCreate` / `TaskUpdate` / `TodoWrite` / `update_plan`, `Skill`, `mcp__` tools | exact for what the Rollout records |
| USD cost | none | **Unavailable**: TRAE CLI reports credits, not USD |
| `Cache%` and cache anomaly | none | **Unavailable**: the Rollout records no cached-token counts |
| Fast tier, team | none | **Unavailable**: TRAE CLI has no such state |

The Rollout scan is incremental: parser state and byte offset are cached per Rollout, only complete new lines are read on each update, and a replaced file triggers a rescan. Rollouts outside TRAE CLI Home are ignored. Model-written text (tool targets, descriptions, todos) is stripped of terminal escape sequences and bidi controls before rendering. See [docs/architecture.md](docs/architecture.md) and [docs/host-contracts.md](docs/host-contracts.md).

## Security

Zero credential contact, enforced statically on every `pnpm verify`: no network modules in `src/`, no TRAE CLI credential files (`secrets/`, `auth.json`) or keychain access, and a single ownership-checked writer for TRAE CLI's files: `[tui.statusline]`, through TRAE CLI's config API. The only process the HUD starts besides `git` is `traecli app-server`. See [SECURITY.md](SECURITY.md).

## Development

```bash
pnpm install --frozen-lockfile
pnpm verify        # lint, format:check, typecheck, validate, build, dist:check, test
pnpm check:fast    # fast static loop
pnpm dev           # live-reloading preview of README and docs
pnpm preview:svg   # regenerate assets/preview.svg
```

`dist/` is tracked on `main` ([ADR-0001](docs/adr/0001-track-standalone-dist-on-main.md)); commit the rebuilt bundles with every source change. See [CONTRIBUTING.md](CONTRIBUTING.md), [RELEASING.md](RELEASING.md) and [CHANGELOG.md](CHANGELOG.md).

## Acknowledgements

Ported from [claude-hud](https://github.com/ifelseboyxx/claude-hud), the same HUD for Claude Code.

## License

[MIT](LICENSE)
