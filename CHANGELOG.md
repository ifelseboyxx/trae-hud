# Changelog

All notable changes to `trae-hud` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [v0.2.0] - 2026-12-30

### Added

- Coding agents that this session dispatched (for example Codex or Gemini runs) now appear live in the footer: agent, task, elapsed time, current action and last activity or outcome, for any tool that writes [Agent Progress v1](https://github.com/ifelseboyxx/trae-hud/blob/main/docs/host-contracts.md#agent-progress-files-v1) files. They take the last footer rows and leave identity and usage in place. Nothing changes when there are none.
- The plugin's MCP server receives `XDG_STATE_HOME` and `AGENT_PROGRESS_DIR`, so `hud_status` shows the same rows.

## [v0.1.1] - 2026-12-19

### Fixed

- On Windows, the status line no longer runs a `git.exe` placed in the workspace, and `wire`, `status` and the credits refresh no longer run a `traecli.exe` placed in the current folder. `git` and `traecli` are now started by absolute path, found in the absolute `PATH` directories only ([2087ffa](https://github.com/ifelseboyxx/trae-hud/commit/2087ffa13abbd18235b4fcd7e39b901778238a27)). Run `/terminal-hud:hud setup` again after upgrading.

## [v0.1.0] - 2026-12-19

### Highlights

- Initial release of `trae-hud`, a port of [claude-hud](https://github.com/ifelseboyxx/claude-hud) to TRAE CLI: a zero-credential live terminal HUD for TRAE CLI's Command statusline provider, a `/terminal-hud:hud` skill for setup, preview, configuration and clean uninstall, and a read-only `hud_status` MCP tool.
- Renders as a UI tree (`command_format = "ui_tree"`) in up to four footer rows. Model, path and branch follow the active TRAE CLI theme's `status-*` colors; the brand uses the terminal's green, as TRAE CLI's banner does. Presets: `full`, `compact`, `agents`, `minimal`, `zen` and `supplement`.
- Shows model and effort, Git status, session duration, agent and compaction (`[cmp:N]`) badges, decode speed and TTFT, the context bar with the host's own percentage (switching to the auto-compact limit near it), and tools, skills, MCP servers, subagents and todos parsed from the session Rollout.
- Shows the account's plan (remaining share and time to its end), credit balance and an estimate of this session's credits (`Credits ~N`). A background refresh asks TRAE CLI's own app server; the HUD never reads a credential and opens no network connection.
- `wire` writes only `[tui.statusline]` through TRAE CLI's config API, backs up a foreign table and restores it on `unwire`; `status` names a project layer that overrides it.

[Unreleased]: https://github.com/ifelseboyxx/trae-hud/compare/v0.2.0...HEAD
[v0.2.0]: https://github.com/ifelseboyxx/trae-hud/compare/v0.1.1...v0.2.0
[v0.1.1]: https://github.com/ifelseboyxx/trae-hud/compare/v0.1.0...v0.1.1
[v0.1.0]: https://github.com/ifelseboyxx/trae-hud/releases/tag/v0.1.0
