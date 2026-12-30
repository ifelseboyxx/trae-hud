# Architecture Overview

This document maps the runtime entry points, module layering, data flow and persistence invariants of `trae-hud`.

## Runtime Entry Points

`trae-hud` compiles to four standalone, unhashed Node ESM bundles plus one declaration file. That is 5 files in `dist/`, with no `dist/chunks/`, tracked on `main` per [ADR-0001](adr/0001-track-standalone-dist-on-main.md). A source checkout can run the same entry points directly from `src/` through Node type stripping.

| Entry point | Bundle | Role |
| :--- | :--- | :--- |
| `src/hud-entry.ts` | `dist/hud.mjs` | TRAE CLI Command statusline ([ADR-0002](adr/0002-command-provider-ui-tree.md)). Reads the Statusline Payload, stores the project's Frame, collects Rollout, Git and credits data, and prints one UI tree per render. When the credits cache is due it starts a detached `cli.mjs refresh-credits`. |
| `src/cli-entry.ts` | `dist/cli.mjs` | `wire`, `unwire [--purge]`, `status`, `preview [--all] [--live] [--width N]`, `configure`, and the internal `refresh-credits` command. |
| `src/mcp-entry.ts` | `dist/mcp.mjs` | stdio MCP server registered by `mcpServers` in `.codex-plugin/plugin.json` (through `.mcp.json`). It exposes the read-only `hud_status` tool. |
| `src/index.ts` | `dist/index.mjs` + `dist/index.d.mts` | Programmatic API: config schema, `parsePayload`, `formatHud`. |

## Layering

Dependencies flow strictly downward with no cycles. `scripts/validate-architecture.ts` (backed by `scripts/lib/architecture-graph.ts`) derives the layer of each file from its directory:

```text
entry points (hud-entry, cli-entry, mcp-entry, index)
        │
   ┌────┴─────┐
  cli/      mcp/          (no edges between cli/ and mcp/)
   └────┬─────┘
     render/              pure: line modules, width-aware packing, ANSI, UI tree
        │
   collectors/            read-only: payload, Rollout scan, git, agent progress, frames, credits cache, config store
        │
    platform/             paths, terminal width/color, atomic 0o600 writes, locks, `traecli app-server` client
        │
     domain/              pure: config schema and presets, plan and credits, formatting, sanitizing
```

- **`domain/` and `render/`** are pure. They do not import Node I/O modules and do not touch `process.*`, `Date.now()` or zero-arg `new Date()`; the clock is injected as `nowMs`. `render/` stays transitively pure, so the live HUD, `preview`, the MCP tool and `scripts/render-preview-svg.mts` share one renderer.
- **`collectors/`** never mutates Trae Home. Its only writes are Hud Home caches through `writeFileAtomic`.
- **`cli/wire.ts`** is the only code that changes `traecli.toml`, and only through `config/batchWrite` of `traecli app-server`; it also deletes its own `statusline-<hash>.json` once a restore is written. **`cli/sweep.ts`** is the only code that sweeps Hud Home directories. It only touches the real `trae-hud` directory directly under the resolved XDG base (or `~/.cache`, `~/.config`) and refuses a symlink or file in its place.

## Render Pipeline

```text
Statusline Payload ──> parsePayload ─────┐
Rollout JSONL ──> locateRollout, collectRollout ┼──> collectRenderInput ──> formatHud ──> toUiTree ──> stdout
git status/diff ──> collectGit ──────────┤         (HudRenderInput)     (pure)      (pure)
credits-*.json ──────────────────────────┘
```

1. `hud-entry` reads stdin (64 KiB cap, 2 s timeout) and stores the raw JSON as the project's Frame. The width comes from `TRAE_HUD_WIDTH`, else the payload's `terminal.columns`, else `COLUMNS`, else 120. The row limit is the payload's `terminal.lines`, capped at four.
2. `collectRenderInput` resolves the config and gathers the collector data:
   - **Rollout**: `rollout-locator.ts` finds `sessions/YYYY/MM/DD/rollout-*-<session_id>.jsonl` under TRAE CLI Home, newest day first (at most 400 day directories), and caches the path (`locate-<hash>.json`). The scan is incremental. Parser state and byte offset are cached per Rollout (`rollout-<hash>.json`, parser state version 2), and only complete new lines are read. A changed device or inode, a smaller file, a changed modification time at the same size, a changed SHA-256 digest of the first and last 4096 bytes of the consumed prefix, or an old or invalid cache triggers a rescan. Rollouts that do not resolve inside TRAE CLI Home are ignored. `rollout-parser.ts` reads `session_meta`, `compacted`, `event_msg` (`token_count`, `task_started`, `task_complete`, `turn_aborted`, `item_completed`, whose `UserMessage` parts name the skills the user invoked with `$`) and `response_item` (`function_call`, `function_call_output`) into tool, skill, MCP, agent, todo, compaction, context and timing state.
   - **Git**: status is cached for 3 s per repository (`git-<hash>.json`). The tracked diff is taken against `HEAD`, or against the empty tree on an unborn branch. Collection respects host global/system gitconfig and XDG ignore files while neutralizing configured `filter.*`/`diff.*` command drivers via bounded two-phase `GIT_CONFIG_COUNT` probing (capped at 256 overrides, fail-closed on overflow); concurrent external gitconfig mutations between the probe and status/diff subprocesses are a documented architectural boundary.
   - **Credits** (only when the `cost` or `quota` segment is on): `credits.ts` reads the snapshot the last refresh stored and the session's baseline balance, and reports whether a refresh is due (`creditsTtlSec`). `hud-entry` claims a lock file (stale after 30 s) before starting the refresh, so concurrent renders start at most one `traecli app-server`. A session waits for a fresh snapshot only once; an account without a numeric balance then follows `creditsTtlSec` like any other.
   - **Agent Progress**: the newest files are read on every render, uncached and bounded in count and size. Runs of other projects, clients and sessions are dropped here, and the dispatcher's `pid` is probed with signal 0. The format is in [host contracts](host-contracts.md#agent-progress-files-v1).
3. `formatHud` renders the enabled Line Modules (at most four, the host's row limit) with one column reserved to avoid wrapping. Dispatched Agents take up to three of the last rows and push out trailing Line Modules when the footer is full, but leave the first two unless the host allows fewer than three rows. Lower-priority Inline Segments drop first, and Activity Lines end in an Overflow Indicator. Every color comes from one palette table in `render/ansi.ts`. `toUiTree` turns the colored lines into one root text node: palette colors become `green` / `yellow` / `red`, theme roles become `status-model` / `status-path` / `status-branch` / `status-metadata`, other truecolor becomes `#RRGGBB`, and any other escape sequence is dropped. It falls back to plain text above 256 nodes and truncates above 16 KiB of text, TRAE CLI's limits.

## Credits Refresh

`refresh-credits` (`cli/credits-refresh.ts`) runs `traecli app-server` over stdio, sends `initialize`, then `account/rateLimits/read`, stores the parsed snapshot as `credits-<hash>.json`, and releases the lock (15 s timeout). Only a stored snapshot releases it: after a failure or an answer without credits or a plan, the lock stays until it is stale, so a logged-out or offline account retries every 30 s instead of every tick. The session's baseline balance is the first snapshot fetched at or after the session was first seen, or any snapshot once 60 s have passed.

## Frames and the MCP Tool

Each project render stores `{ stdin, termWidth, atMs, host }` under `~/.cache/trae-hud/frames/`. The filename hashes Trae Home and the project path, case-folded on macOS and Windows.

- `preview --live` re-renders the newest Frame across projects in the active Trae Home. All presets share one selection.
- `hud_status` re-renders the Frame of its working directory's project, else the newest Frame across projects (TRAE CLI starts plugin MCP servers in the plugin directory), as plain text with an optional `width` from 40 to 240. The label names which Frame it used.

Because both re-run the collectors, Rollout activity and Git status are current, not frozen at the Frame time.

## Persistence

| File | Owner | Notes |
| :--- | :--- | :--- |
| `~/.config/trae-hud/config.json` | `cli/configure.ts` | Preset plus overrides. The hot path reads it quietly and never writes it. |
| `~/.config/trae-hud/statusline-<hash>.json` | `cli/wire.ts` | Keyed by resolved config path. Holds the previous `[tui.statusline]` table and the installed and preceding commands so an interrupted upgrade can be undone. Only `unwire` removes it after restoring the table. |
| `~/.cache/trae-hud/frames/*.json` | `collectors/last-frame.ts` | One Frame per Trae Home and project. |
| `~/.cache/trae-hud/credits-*.json` | `collectors/credits.ts`, `cli/credits-refresh.ts` | Snapshot, refresh lock and per-session baseline balances. Numbers only. |
| `~/.cache/trae-hud/rollout-*.json`, `locate-*.json`, `git-*.json` | collectors | Disposable caches, rebuilt on demand. |

On POSIX, writes enforce `0o700` on the Hud Home directories they use. Files are written with mode `0o600` via a temporary file and rename. The HUD preserves existing Trae directory permissions.

`wire` writes `[tui.statusline]` with the layer version `config/read` just returned, so TRAE CLI rejects the write if the file changed in between. Before writing, it matches the user layer by real path and refuses when TRAE CLI reads its user config from another file. For each recovery record, `wire` and `unwire` create a unique temporary directory next to the record before checking for other writers. They reject a concurrent writer with a live PID and remove their own marker on exit. Markers left by a crashed process are ignored once its PID is inactive.

When the user removes `[tui.statusline]` manually, `unwire` reports `restore-pending` if a prior table exists. A subsequent `wire` preserves the original backup. A different active command stays protected.

## Verification Map

| Concern | Guard |
| :--- | :--- |
| Layer DAG, purity, cycles, unused exports, duplicate helpers | `scripts/validate-architecture.ts` |
| Network, credential, keychain, bypass-flag, host-file-writer and SQLite fences | `scripts/lib/trae-security-fence.ts` |
| Plugin manifest and its `mcpServers`, marketplace, `.mcp.json`, pinned TRAE CLI in CI, supply-chain policy | `scripts/validate-package-hygiene.mts` |
| Official plugin layout | `pnpm validate:plugin` (`traecli plugin validate --path .` must report one skill and the MCP server config) |
| Install, wire, render, MCP query, restore and uninstall in a temporary Trae Home | `pnpm smoke:plugin` |
| Tracked `dist/` freshness, declarations, modes | `scripts/dist-check.mts` |
| `[tui.statusline]` round trips against a fake `traecli app-server` | `src/cli/__tests__/`, `tests/wiring.test.ts` |
| MCP protocol | `src/mcp/__tests__/`, `tests/mcp-stdio-contract.test.ts` |
