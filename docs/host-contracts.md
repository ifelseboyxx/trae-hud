# Host Contracts

TRAE CLI interfaces `trae-hud` depends on. Each one is read defensively: missing or malformed fields degrade the affected segment instead of failing the render.

Verified against TRAE CLI `0.223.0` and `0.224.0` (macOS arm64, `trae.cn` build) by reading the bundled `create-statusline` system skill and its `statusline.d.ts`, and by live probes: PTY-driven interactive sessions with a probe command passed through `-c`, `traecli app-server` JSON-RPC sessions, and plugin installs into an isolated `TRAE_HOME`. Items marked **unverified** were read from documentation or inferred, not observed.

## Trae Home and TRAE CLI Home

- **Trae Home**: `TRAE_HOME`, else `~/.trae`. Holds `traecli.toml` (user config), `plugins/` and `skills/`.
- **TRAE CLI Home**: `TRAECLI_HOME`, else `<Trae Home>/cli`. Holds `sessions/` (Rollouts), `hooks.json`, `secrets/`, `auth.json*`, `history.jsonl`, `shell_snapshots/` and SQLite state. The HUD reads only `sessions/`.
- An isolated `TRAE_HOME` must exist before `traecli` starts. Plugin commands and `app-server` config calls work in it without a login; `account/rateLimits/read` needs the real login.

## Command Statusline

- **Configuration**: `traecli.toml` → `[tui.statusline]` with `type = "command"`, `command` (one TOML string, never an array), `command_format = "ui_tree"` and `refresh_interval = 1`. `wire` quotes each argument for the platform shell (`'…'` on POSIX, `"…"` on Windows, **unverified** on a live Windows host). Plugin manifests have no statusline field, so `wire` writes it.
- **Source and trust**: the command must come from a user, administrator or explicit CLI command source, and runs only in a Trusted Workspace; elsewhere the footer keeps its built-in items. A project's `.trae/traecli.toml` can still select another statusline type for that project; `status` reports such a layer from `config/read`.
- **Invocation**: one schema-version-1 JSON object on stdin (a pipe), 10 s timeout, 64 KiB stdin and stdout limits. The last successful content stays for the first two failures.
- **Refresh**: on each state change (`trigger: "state"`) and every `refresh_interval` seconds (`trigger: "refresh_interval"`). Observed on 0.224.0 with `refresh_interval = 1`: one render per second while idle and while the model streamed a 10 s answer, so a long turn keeps updating. While an approval prompt is open, TRAE CLI runs no render at all (none in 240 s), so the footer cannot show an Approval Wait.
- **Placement**: the command's rows replace the built-in footer items chosen in `/statusline`; TRAE CLI's mode row (`▧ Workspace Edit · ? for shortcuts · ← for agents`) is drawn below them. The TUI redraws only changed cells.
- **Output (`ui_tree`)**: one JSON UI tree. At most four rows, written as `"\n"` children of one `text` node (sibling nodes are not stacked vertically); at most 256 non-null nodes, depth 16 and 16 KiB of UTF-8 leaf text; 64 KiB of JSON in total. Text color accepts the named colors (`green`, `yellow`, `red`, …), theme and status roles (`status-model`, `status-path`, `status-branch`, `status-metadata`, …) and `#RRGGBB`. `"ansi"` mode shows only the first line, which is why the HUD uses `ui_tree` ([ADR-0002](adr/0002-command-provider-ui-tree.md)).

### Payload Fields

| Field | Notes | Used for |
| :--- | :--- | :--- |
| `schema_version` | `1` | ignored |
| `trigger` | why this render happened, e.g. `refresh_interval` | ignored |
| `session_id` | UUID of the displayed thread | Rollout lookup, Frame metadata, which Agent Progress runs belong to this session |
| `cwd`, `workspace.current_dir` | | folder, Git cwd, Frame key |
| `model.id`, `model.display_name` | e.g. `DeepSeek-V4.1-Flash (MAX)` | model segment |
| `effort.level` | `minimal` … `max`, `ultra` | effort glyph |
| `permission_mode` | `bypass_permissions` when approvals are skipped | `⏵⏵ YOLO` badge |
| `status` | run state: `Ready`, `Working`, `Thinking`; does not change when an approval prompt opens | not rendered |
| `context_display.{rawContextWindow,effectiveContextWindow,usedPercentage}` | the numbers TRAE CLI's own footer and `/status` show | context bar |
| `context_window.{context_window_size,used_percentage}` | legacy percentages with different semantics | fallback when `context_display` is absent |
| `context_usage.autoCompactLimitReached` | | switches the bar to `compact (used/limit)` |
| `session_usage` | `{}` in every observed session | not rendered |
| `terminal.columns`, `terminal.lines` | `lines` is the row budget, four in UI tree mode | width, row limit |
| `builtin` | `{items, use_colors, values}`: the footer items chosen in `/statusline` and every built-in value pre-rendered as `text`, `ansi` and `plain_ansi` | not rendered |

There is no `transcript_path`, cost, rate-limit or team field.

## Session Rollout (JSONL)

`<TRAE CLI Home>/sessions/YYYY/MM/DD/rollout-<timestamp>-<session_id>.jsonl`, the Codex Rollout format. A resumed session keeps the file of the day it started. Read-only and incremental; only files whose real path is inside TRAE CLI Home are scanned. Each line is `{timestamp, type, payload}`.

| Record | Fields used | Used for |
| :--- | :--- | :--- |
| `session_meta` | `timestamp` | duration |
| `compacted` | one record per compaction, manual or automatic | `[cmp:N]` |
| `event_msg` `token_count` | `info.last_token_usage`, `info.model_context_window`, `info.auto_compact_token_limit` | context tokens, compact limit |
| `event_msg` `task_started`, `task_complete`, `turn_aborted` | `task_complete.{time_to_first_token_ms,duration_ms}` | `TTFT`, `token/s`, turn boundary |
| `event_msg` `item_completed` | `CommandExecution` (exit code), `CollabAgentToolCall` (subagent threads), `TaskNotification`, `UserMessage` (`content` parts `{type: "skill", name}` for a skill the user names with `$`) | failed commands, agents, skills |
| `response_item` `function_call` / `function_call_output` | `name`, `call_id`, `arguments` | tools, skills (`Skill`), MCP (`mcp__<server>__<tool>`), agents (`Agent`), todos (`TaskCreate`, `TaskUpdate`, `TodoWrite`, `update_plan`) |

`AgentMessage` items carry no timing, and a turn with tool calls spans several model requests, so decode speed is computed only for turns with exactly one model request and no tool call: `output_tokens / ((duration_ms - time_to_first_token_ms) / 1000)`, hidden below 200 ms or 16 tokens. The Rollout records no cached-token counts and no fast tier, and its `rate_limits` is `null` for the Trae provider.

## Agent Progress Files (v1)

Progress of coding agents that a dispatcher started from this project. Any tool can write these files; the HUD only reads them, and neither side needs the other. This contract is not part of TRAE CLI.

- **Location**: `$AGENT_PROGRESS_DIR`, else `${XDG_STATE_HOME:-~/.local/state}/agent-progress/`. The directory is `0700`. Each dispatch owns one `0600` file named `<start time in ms>-<pid>.json`, replaced atomically. The writer removes its old files; the HUD never writes or deletes there.
- **Bounds**: each render reads the 256 newest files by name, whatever their project, skipping symlinks, non-regular files and files over 128 KiB.

```json
{
  "version": 1,
  "source": "example-runner",
  "pid": 4242,
  "caller": "traecli",
  "session_id": "5f0c7a52-0d0e-4c55-9f0e-3f6d2b8f4a11",
  "cwd": "/abs/project",
  "started_at": 1798603615.8,
  "closed_at": null,
  "jobs": [
    {
      "id": "intro", "agent": "gemini", "name": "Gemini", "title": "Rewrite intro",
      "state": "running", "started_at": 1798603615.8, "last_at": 1798603640.1, "ended_at": null,
      "action": { "kind": "run", "target": "pnpm test" }, "steps": 17, "reason": ""
    }
  ]
}
```

| Field | Meaning |
| :--- | :--- |
| `started_at`, `last_at`, `ended_at`, `closed_at` | Unix seconds, fractions allowed. `last_at` is the agent's last sign of life; `closed_at` is when the whole dispatch ended. |
| `pid`, `cwd` | the dispatcher's process and working directory (absolute) |
| `state` | `queued`, `running`, or a final `success`, `failed`, `timeout`, `timeout_partial`, `cancelled`. `ended_at` is a number exactly when the state is final. |
| `action` | `null`, or `kind` (`read`, `search`, `edit`, `run`, `tool`, `think`, `reply`) with a `target` that may be empty |
| `steps`, `reason` | tool calls so far; why the job failed or timed out. The writer redacts secrets from `target` and `reason`. |
| `caller` | the client that dispatched the run (`claude`, `codex`, `traecli`, ...), or an empty string when unknown |
| `session_id` | optional: that client's session ID (`TRAECLI_THREAD_ID` for TRAE CLI), or an empty string when unknown |
| `source`, `id`, `agent` | written for other readers; required, but not shown by the HUD |

Display rules:

- **Project**: a run is shown when its `cwd` equals, contains or is inside the session's `workspace.current_dir`, else `cwd`.
- **Session**: runs of another `caller` are hidden, and so are runs whose `session_id` is neither the session's nor one of its subagents'. A run that leaves either one empty is not hidden by it.
- **Silence**: a running job reads `quiet` from 90 s after `last_at` and `no activity` from 300 s. Neither implies failure.
- **Interrupted**: when `closed_at` is `null` but `pid` no longer exists, unfinished jobs read `interrupted`. The run is hidden 10 minutes after its latest `last_at`.
- **Linger**: results stay for 30 s after `closed_at`.
- **Order**: running jobs by latest activity, then queued, then finished by latest end. At most three rows, within the host's row limit; `+N more` ends the last one.
- **Versioning**: unknown fields are ignored. A file with another `version`, or with any missing, mistyped or out-of-range field, is skipped silently.

TRAE CLI passes `TRAECLI_THREAD_ID` to the commands it runs, equal to the payload's `session_id` (observed on 0.225.0). A subagent's commands carry its own thread, so runs of the threads in `CollabAgentToolCall.receiver_thread_ids` belong to the session too.

## `traecli app-server`

stdio JSON-RPC: `initialize` request, then the `initialized` notification.

- `config/read {includeLayers: true, cwd}` → `{config, origins, layers}`. `layers` is ordered highest precedence first; each has `name.type` (`user`, `project`, `system`, …) with `name.file` or `name.dotTraeFolder`, a `version` (`sha256:…`) and its `config`. Layer files are reported by real path (`/private/var/…` for a `/var/…` temp dir on macOS), so `wire` compares real paths.
- `config/batchWrite {filePath, expectedVersion, edits: [{keyPath, value, mergeStrategy}]}` with `mergeStrategy` `replace` or `upsert`; a `null` value deletes the key. A stale `expectedVersion` is rejected. Comments and other keys in the TOML file are preserved.
- `account/rateLimits/read` → `{rateLimits: {credits: {hasCredits, unlimited, balance}}, personalPlan: {type, remainingPercent, endsAt}, agentPlan}`. `balance` is a decimal string. `agentPlan.currentPeriod.{quota, used, resetsAt}` is read when present (**unverified**: not observed on a personal plan).

## Hooks

`<TRAE CLI Home>/hooks.json`: `{hooks: {<Event>: [{matcher?, hooks: [{type: "command", command, timeout, async?}]}]}}`, the Claude Code hook shape. Hooks from `hooks.json` run only after the user trusts them in `/hooks`; a later change needs trust again. `traecli plugin install` trusts the hooks a plugin ships without asking. The HUD uses no hooks: a `PermissionRequest` hook could flag an Approval Wait, but TRAE CLI runs no status line render while the approval prompt is open, so the footer could never show it.

## Plugin Packaging

- `traecli plugin validate --path <dir>` accepts `.codex-plugin/plugin.json` or `.claude-plugin/plugin.json`, not `.trae-plugin/plugin.json`. It prints a human summary (`✓ <name>`, `provides: 1 skill, MCP server config`), has no JSON output, and exits 0 even for an empty plugin, so `validate:plugin` checks the `provides` line.
- `.codex-plugin/plugin.json`: metadata, `"skills": "./skills/"` and `"mcpServers": "./.mcp.json"`.
- `.agents/plugins/marketplace.json`: the `trae-hud` marketplace with one plugin, `terminal-hud`, `source: {source: "local", path: "./"}`. Installed with `traecli plugin marketplace add ifelseboyxx/trae-hud` and `traecli plugin install terminal-hud@trae-hud`; upgraded with `traecli plugin marketplace upgrade trae-hud` and `traecli plugin upgrade terminal-hud@trae-hud`.
- Install prints `Installed plugin root: <path>`. The path is versioned, so `wire` must run again after an upgrade.
- `skills/hud/SKILL.md`: invoked as `/terminal-hud:hud`.
- CI installs a pinned TRAE CLI with `install_v2.sh --release <version> --no-auto-update`; the binary lands in `~/.local/bin/traecli`.

## MCP Server

- `.mcp.json`: `{"mcpServers": {"trae-hud": {"command": "node", "args": ["./dist/mcp.mjs"], "cwd": ".", "env_vars": [...]}}}`. Plugin MCP servers start in the plugin root, so `cwd` is the plugin directory, not the project. `env_vars` forwards `TRAE_HOME`, `TRAECLI_HOME`, the XDG bases and the color variables.
- TRAE CLI does not load a repository's root `.mcp.json` as a project server (project sidecars live in `.trae/`).
- stdio, newline-delimited JSON-RPC 2.0; `hud_status` accepts only an optional integer `width` from 40 to 240. The HUD limits each request to 1 MiB.
- `smoke:plugin` calls the tool over stdio from the installed plugin.
