---
name: hud
description: Set up, check, preview, configure, diagnose, or cleanly uninstall the trae-hud status line, its read-only MCP status tool, and its config in TRAE CLI.
---

# `/terminal-hud:hud` — Setup, Customization, Diagnostics & Uninstall

Use this skill to manage `trae-hud` in **TRAE CLI**: the live terminal status line, offline previews, presets and the read-only `hud_status` MCP tool.

## Resolve `<PLUGIN_ROOT>` First

Resolve `<PLUGIN_ROOT>` strictly relative to this `SKILL.md` (two directories up from `skills/hud/SKILL.md`, i.e. the skill's base directory followed by `../..`). Never guess `~/.trae/plugins/cache/...`: plugin installs are versioned, and a source checkout lives wherever the user cloned it.

- CLI: `node "<PLUGIN_ROOT>/dist/cli.mjs"` (a source checkout without `dist/` uses `node "<PLUGIN_ROOT>/src/cli-entry.ts"`)
- Status line entry: `<PLUGIN_ROOT>/dist/hud.mjs`
- MCP server: `<PLUGIN_ROOT>/dist/mcp.mjs` (registered by `mcpServers` in the plugin manifest; its tool is `hud_status`)

## 1. Default `/terminal-hud:hud` and `/terminal-hud:hud check` (Read-Only First)

Always inspect before changing anything:

```bash
node "<PLUGIN_ROOT>/dist/cli.mjs" status
node "<PLUGIN_ROOT>/dist/cli.mjs" configure --show
```

Summarize the `statusline:` line:

- `trae-hud (this install)`: active and current.
- `trae-hud (other install: ...)`: an older plugin version or another checkout is wired. If it says `missing`, the status line is broken until `wire` runs again (see setup).
- `foreign` or `not set`: trae-hud is not active.
- `..., run wire to switch to ui_tree`: an older wiring shows only one row; run setup again.
- An `override:` line: a project or system layer of TRAE CLI's config sets its own `[tui.statusline]`, and TRAE CLI uses it in this directory instead of the user one above. Say which file overrides it; do not edit that file unless the user asks.

If the HUD is wired but not visible, the likely cause is an untrusted workspace: TRAE CLI runs command status lines only in trusted workspaces. Tell the user; never change trust settings for them.

Also report the preset and the config and cache paths. If the user asks why a metric is missing, explain from the fidelity table in `README.md` (for example, USD cost, `Cache%` and an approval-wait badge are unavailable on TRAE CLI, decode speed appears only after a turn with a single model request and no tools, and plan and balance appear after the first background refresh).

## 2. `/terminal-hud:hud setup` (Activate the Status Line)

TRAE CLI plugins cannot set the status line themselves, so setup writes it into TRAE CLI's user config:

1. Run (only after the user confirms, since it edits the `[tui.statusline]` table of `~/.trae/traecli.toml` or `$TRAE_HOME/traecli.toml`, through TRAE CLI's own config API):
   ```bash
   node "<PLUGIN_ROOT>/dist/cli.mjs" wire
   ```
   A foreign `[tui.statusline]` is backed up first and restored by `unwire`. An upgrade keeps the original backup when the active command matches the recovery record or the user removed the table. If another wiring operation is active, let it finish and check `status` before retrying. If `wire` says TRAE CLI reads its user config from another file, the `TRAE_HOME` of this shell differs from TRAE CLI's: report both paths and stop.
2. The new status line shows on TRAE CLI's next refresh (within a second); no restart is needed. Its rows replace the built-in footer items the user chose in `/statusline`; TRAE CLI's mode row stays below them.
3. **After every plugin upgrade** (`traecli plugin upgrade terminal-hud@trae-hud`), run `wire` again from the new `<PLUGIN_ROOT>`: the versioned plugin directory changes and the old path stops existing.
4. **Sandbox fallback**: if writing outside the workspace is blocked, print the exact command above for the user to run with `! <command>` instead of retrying.

## 3. `/terminal-hud:hud preview`, Presets and Settings

- **Preview** (no session needed for fixtures):
  ```bash
  node "<PLUGIN_ROOT>/dist/cli.mjs" preview --all --width 120   # every preset on a fixed sample session
  node "<PLUGIN_ROOT>/dist/cli.mjs" preview --live              # re-render the last real frame at its width
  ```
- **Switch preset** (`full | compact | agents | minimal | zen | supplement`; switching drops line/segment overrides):
  ```bash
  node "<PLUGIN_ROOT>/dist/cli.mjs" configure minimal
  ```
- **Toggle lines/segments and settings**:
  ```bash
  node "<PLUGIN_ROOT>/dist/cli.mjs" configure --disable tools --enable todos
  node "<PLUGIN_ROOT>/dist/cli.mjs" configure --disable cost
  node "<PLUGIN_ROOT>/dist/cli.mjs" configure --set maxAgentChips=4
  node "<PLUGIN_ROOT>/dist/cli.mjs" configure --set creditsPolling=false   # stop the background plan/balance refresh
  node "<PLUGIN_ROOT>/dist/cli.mjs" configure --reset
  ```
  Lines: `identity`, `usage`, `activity`, `tools`, `skills`, `mcps`, `agents`, `todos`. TRAE CLI shows at most four footer rows, so a config holds at most four lines; to add one, disable another in the same command. Segments: `model`, `git`, `duration`, `badges`, `cost` (session credits), `perf`, `context`, `quota` (plan and balance).
- Show the effective config afterwards with `configure --show` and offer a `preview --live`.

## 4. Session Status for the Model (`hud_status` MCP Tool)

Use `hud_status` for context, plan, credits and activity. It re-renders the latest frame using current settings, Git and Rollout data. Report the frame age and which frame the label names. If no frame exists, run `status` and check the result before offering setup. A preset or narrow terminal can hide metrics. The only optional argument is `width` (40..240).

## 5. `/terminal-hud:hud uninstall` (Detach First, Then Remove)

1. **Inspect read-only** with `status` (section 1).
2. **Confirm the cleanup tier** (skip asking only if the user already said `--purge`):
   - **Default**: restores the backed-up `[tui.statusline]` (or removes ours) and deletes caches; keeps `~/.config/trae-hud/config.json` for a painless reinstall.
   - **`--purge`**: also deletes `config.json`. Both modes preserve unrelated files and other recovery records.
3. **Run in this order**, so TRAE CLI never keeps a status line command pointing at a deleted plugin directory:
   ```bash
   # Step 1: detach the status line and sweep caches (add --purge to remove config.json)
   node "<PLUGIN_ROOT>/dist/cli.mjs" unwire
   # Step 2: remove the plugin (skip for a source checkout)
   traecli plugin uninstall terminal-hud@trae-hud
   ```
   If `unwire` reports `restore-pending`, the user removed `[tui.statusline]` manually. Keep the backup. Explain that running `wire` followed by `unwire` restores the previous command. Confirm the user wants that command back before restoring it or removing the plugin.

   Stop before Step 2 if `unwire` fails. If `unwire` reports `not-owned`, the active status line belongs to another tool: leave it alone and say so. Hud Home is left untouched in that case.
4. **Sandbox fallback**: print both commands for the user to run with `! <command>`, noting that Step 1 must run before Step 2.
