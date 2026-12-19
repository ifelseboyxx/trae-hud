# Security Policy

`trae-hud` is built around four security red lines enforced at runtime and statically in `pnpm verify`.

## Security Guarantees

1. **Zero credential contact and zero network in the HUD**:
   - `src/` is statically fenced (`AST-01`, `AST-02`) against importing network modules (`node:http`, `node:http2`, `node:https`, `node:net`, `node:tls`, `node:dgram`, `node:dns`, `undici`), calling `fetch` or `WebSocket`, spawning OS keychain binaries (`security`, `secret-tool`, `cmdkey`), and passing TRAE CLI's `--dangerously-bypass-approvals-and-sandbox` or `--dangerously-bypass-hook-trust` to a process.
   - It never references TRAE CLI credentials, account state or prompt history: `secrets/traecli_auth.age`, `auth.json`, `history.jsonl`, `shell_snapshots`, the `app-server-control` socket, `TRAE_ACCESS_TOKEN`, `TRAECLI_PERSONAL_ACCESS_TOKEN`, `TRAECLI_REMOTE_TOKEN`, `www.trae.ai` or `trae.cn`.
   - The fence (`scripts/lib/trae-security-fence.ts`) is a static guard against accidental use, not a sandbox. It matches direct imports, calls and literals, so deliberate evasion such as an alias (`const f = fetch; f()`), a computed member or a concatenated string passes it; code review is the control for that.
   - Context, model, effort and permission mode come from the JSON TRAE CLI pipes to the status line; activity, compactions and timing from the session Rollout. Plan and balance come from a detached `traecli app-server` child asked only `account/rateLimits/read`: TRAE CLI authenticates that request itself, and the HUD keeps only the returned numbers. Runtime `dependencies` and `optionalDependencies` are empty (`PKG-01`), and SQLite is never loaded (`AST-04`).
2. **Read-only Trae Home**:
   - Config and caches live in Hud Home (`~/.config/trae-hud`, `~/.cache/trae-hud`), with atomic file writes. On POSIX, writes enforce `0o700` on HUD directories and use `0o600` for files.
   - `git` and `traecli` are started by absolute path, found in the absolute directories on `PATH`, so a `git.exe` or `traecli.exe` planted in a workspace never runs (Windows otherwise looks a bare command up in the working directory first). The detached credits refresh runs in the Hud Home cache directory.
   - Rollouts are only read when they resolve inside TRAE CLI Home. Git respects host global/system gitconfig and XDG ignore files while running with `--no-optional-locks`, `safe.bareRepository=explicit`, `core.fsmonitor=false`, an empty hooks path, no external diff/textconv drivers, and bounded two-phase neutralization of configured `filter.*`/`diff.*` commands (concurrent external gitconfig mutations between probe and comparison are an accepted boundary).
3. **One ownership-checked writer for TRAE CLI's files**:
   - Only `src/cli/wire.ts` changes `traecli.toml` (`AST-03`), and only its `[tui.statusline]` table, through TRAE CLI's own `config/batchWrite` with the version it just read, so a concurrent edit is refused instead of overwritten. It refuses to write when TRAE CLI reads its user config from another file than the one being wired. Trust, sandbox, model and project settings are never touched.
   - A foreign `[tui.statusline]` is backed up before replacement in a record scoped to the resolved config path. `unwire` replaces the table only when it runs a trae-hud entry point, and deletes the record only after the restore is written.
   - The read-only MCP tool (`readOnlyHint: true`) re-renders the latest Frame. It writes only Hud Home caches: Git, Rollout and the session's starting credit balance. It never starts a credits refresh.
4. **Terminal hardening**:
   - Model-written Rollout text is stripped of ANSI/OSC/DCS escapes, C0/C1 controls, and invisible format characters (Unicode `Cf`: bidi overrides, zero-width spaces and joiners, soft hyphens) before rendering (`src/domain/text.ts`). The status line output is a UI tree: colors become node styles and every remaining escape sequence is dropped (`src/render/ui-tree.ts`).
   - The Rollout parser keeps metrics, counters, tool names, short targets and labels; prompts, tool output and file contents are never cached.

## Reporting a Vulnerability

Please open a private GitHub Security Advisory on `ifelseboyxx/trae-hud` (or contact the maintainer privately) with:

- Affected version and OS / Node.js / TRAE CLI versions.
- Minimal reproduction steps or fixture payload.
- Impact assessment against the four security boundaries above.

Do not include credentials, the contents of `~/.trae/cli/secrets/`, or private session Rollouts in issue reports.
