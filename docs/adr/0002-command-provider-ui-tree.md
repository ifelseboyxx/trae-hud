# ADR-0002: Render Through the Command Statusline Provider as a UI Tree

- **Status**: Accepted
- **Date**: 2026-12-19

## Context

TRAE CLI draws its footer from one of two custom sources:

1. **Command provider**: `[tui.statusline] type = "command"` runs a local command on every state change and every `refresh_interval` seconds. It gets the Statusline Payload on stdin, has a 10 s timeout, and keeps the last good output for two failures. It needs a Trusted Workspace and a user-level command, but no experimental flag. `command_format = "ansi"` shows one line; `"ui_tree"` shows up to four rows.
2. **MCP provider**: an MCP server advertises a `statusline` entry point and TRAE CLI polls `resources/read` once a second with the thread's state. It needs the `Custom status line` experimental flag, each read has one second, and a single error or timeout stops polling until the user reselects the provider.

codex-hud renders through Codex's MCP provider, because Codex offers no command statusline. The sibling HUDs for Claude Code and CodeBuddy Code use a command statusline.

## Decision

1. Render only through the Command provider, with `command_format = "ui_tree"` and `refresh_interval = 1`. `wire` writes that table; the plugin's MCP server stays a read-only `hud_status` tool and advertises no statusline entry point.
2. Keep one renderer: `formatHud` produces colored lines as in the sibling HUDs, and `toUiTree` maps them to one text node, with palette colors as named colors and model, path and branch as the theme's `status-*` roles.

## Consequences

- No experimental flag and no polling that stops for good after one slow read; a cold `git` or Rollout scan has 10 s.
- Four rows instead of one, and colors that follow the user's TRAE CLI theme.
- The HUD shows nothing in an untrusted workspace, where TRAE CLI keeps its built-in footer items.
- The command needs a node path and the versioned plugin path, so `wire` must run after install and after every upgrade (see [ADR-0001](0001-track-standalone-dist-on-main.md)).
- Moving to the MCP provider later reuses `formatHud` and `toUiTree`; only the transport and the source of the thread state would change.
