# Changelog

All notable changes to `trae-hud` are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [v0.1.0] - 2026-12-19

### Highlights

- Initial release of `trae-hud`, a port of [claude-hud](https://github.com/ifelseboyxx/claude-hud) to TRAE CLI: a zero-credential live terminal HUD for TRAE CLI's Command statusline provider, a `/terminal-hud:hud` skill for setup, preview, configuration and clean uninstall, and a read-only `hud_status` MCP tool.
- Renders as a UI tree (`command_format = "ui_tree"`) in up to four footer rows. Model, path and branch follow the active TRAE CLI theme's `status-*` colors; the brand uses the terminal's green, as TRAE CLI's banner does. Presets: `full`, `compact`, `agents`, `minimal`, `zen` and `supplement`.
- Shows model and effort, Git status, session duration, agent and compaction (`[cmp:N]`) badges, decode speed and TTFT, the context bar with the host's own percentage (switching to the auto-compact limit near it), and tools, skills, MCP servers, subagents and todos parsed from the session Rollout.
- Shows the account's plan (remaining share and time to its end), credit balance and an estimate of this session's credits (`Credits ~N`). A background refresh asks TRAE CLI's own app server; the HUD never reads a credential and opens no network connection.
- `wire` writes only `[tui.statusline]` through TRAE CLI's config API, backs up a foreign table and restores it on `unwire`; `status` names a project layer that overrides it.

[Unreleased]: https://github.com/ifelseboyxx/trae-hud/compare/v0.1.0...HEAD
[v0.1.0]: https://github.com/ifelseboyxx/trae-hud/releases/tag/v0.1.0
