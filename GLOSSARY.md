# Glossary

## Language

### Host

**Trae Home**:
TRAE CLI's shared root (`TRAE_HOME`, default `~/.trae`), holding the user config `traecli.toml`, skills and plugins. The HUD only reads it; the single exception is `wire` / `unwire` editing the `[tui.statusline]` table.
_Avoid_: Trae dir, config dir, profile dir

**Trae CLI Home**:
TRAE CLI's private directory (`TRAECLI_HOME`, default `~/.trae/cli`), holding **Rollouts**, hooks, session indexes, credentials and runtime state. The HUD only reads its **Rollouts**.
_Avoid_: Trae Home (that is the shared root), state dir

**Command Provider**:
TRAE CLI's footer extension point that runs one local command per refresh, feeds it a **Statusline Payload** on stdin and displays what it prints. Runs only in a **Trusted Workspace**.
_Avoid_: statusLine hook, MCP provider, footer plugin

**Statusline Payload**:
The schema-versioned JSON object TRAE CLI writes to the **Command Provider**'s stdin: model, effort, context window, session usage, run status, terminal size and **Builtin Items**.
_Avoid_: stdin, state snapshot, StatuslineState (that is the MCP provider's input)

**Builtin Item**:
A footer field TRAE CLI has already computed and styled itself, passed inside the **Statusline Payload** (for example `model-with-reasoning`, `context-remaining`, `run-state`).
_Avoid_: native segment, default item

**Rollout**:
TRAE CLI's append-only per-session event log, the HUD's source for activity and token history. Located through the payload's session id, since the payload carries no transcript path.
_Avoid_: transcript, history, session file

**Compaction**:
TRAE CLI replacing a thread's history with a summary, either automatically at the auto-compact limit or by `/compact`. Counted per session and shown as `[cmp:N]`.
_Avoid_: Summarization, context reset, truncation

**Approval Wait**:
A moment when TRAE CLI is blocked on the user approving a command. The **Statusline Payload**'s run status does not reveal it, and TRAE CLI does not refresh the footer during one, so the HUD cannot show it.
_Avoid_: Waiting status, permission prompt, pending tool

**Effort Tier**:
The reasoning effort level TRAE CLI reports for the session (`minimal`, `low`, `medium`, `high`, `xhigh`, `max`, `ultra`), shown as a glyph next to the model name.
_Avoid_: Thinking level, reasoning budget

**Plan**:
The user's TRAE subscription period, reported as its remaining share and the time it ends. TRAE CLI bills in credits, so there are no rolling time windows.
_Avoid_: Quota window, rate limit, subscription

**Credit Balance**:
The credits left on the account, shared by every session and every TRAE product signed in to it.
_Avoid_: Quota, tokens left

**Session Credits**:
The credits one session spent, estimated as the **Credit Balance** when the session started minus the balance now, so spending elsewhere on the account in the meantime counts too. Shown with a `~`.
_Avoid_: Cost, session cost, usage

**Trusted Workspace**:
A project the user has marked trusted in TRAE CLI. Outside one, the **Command Provider** does not run and the HUD shows nothing.
_Avoid_: allowed project, safe dir

### HUD

**Line Module**:
An independently pluggable and reorderable footer row: `identity`, `usage`, the one-row `activity` summary, or an individual **Activity Line**. TRAE CLI shows at most four rows, so a config holds at most four.
_Avoid_: Row widget, bar block, footer slot

**Inline Segment**:
An individually toggleable field within a composite row, such as `model`, `git`, `duration`, `context`.
_Avoid_: Sub-chip, inline pill, header token

**Preset**:
A named default selection of **Line Modules** and **Inline Segments** (`full`, `compact`, `agents`, `minimal`, `zen`, `supplement`). Switching presets drops user overrides.
_Avoid_: Theme, profile, layout mode

**Activity Line**:
A row dedicated to live or recently completed session activity for tools, skills, MCP servers, subagents or todos, read from the **Rollout**.
_Avoid_: Detail row, footer line, sub-bar

**Dispatched Agent**:
A coding agent that the session or one of its subagents started through an external dispatcher and reported through an Agent Progress file. Its row takes the place of trailing **Line Modules** under every **Preset**. TRAE CLI's own subagents belong to the `agents` **Activity Line**.
_Avoid_: Subagent, worker, external task

**Overflow Indicator**:
The trailing `+N more` marker on a row showing how many items exceed its width.
_Avoid_: Truncation tag, ellipsis badge, more button

**Hud Home**:
The HUD's own private state outside **Trae Home**: config under `~/.config/trae-hud/` and caches under `~/.cache/trae-hud/`.
_Avoid_: Trae dir, plugin data dir, state folder

**Frame**:
One **Statusline Payload** as received, stored in **Hud Home** with terminal width and timestamp so `preview --live` and `hud_status` can re-render it.
_Avoid_: Snapshot, last render, tick

**Owned Statusline**:
A `[tui.statusline]` command that `wire` wrote for this installation. `unwire` removes or restores only an **Owned Statusline**.
_Avoid_: Our status line, managed command

**Plugin Root**:
The directory holding `.codex-plugin/plugin.json`, the manifest layout TRAE CLI accepts: an installed plugin cache directory or a source checkout.
_Avoid_: Install dir, package dir

## Relationships

- A **Preset** selects **Line Modules**; each **Line Module** renders zero or one row, and a row may end in an **Overflow Indicator**.
- Each refresh, the **Command Provider** hands the HUD one **Statusline Payload**; the HUD joins it with the matching **Rollout**, renders, and stores a **Frame** in **Hud Home**.
- **Session Credits** come from two readings of the **Credit Balance**; the **Plan** and the balance are separate figures.
- `wire` writes an **Owned Statusline** into **Trae Home** that points into the current **Plugin Root**.
