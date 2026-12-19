#!/usr/bin/env node
import { spawn } from 'node:child_process';

import { claimCreditsRefresh } from './collectors/credits.ts';
import { rememberFrame } from './collectors/last-frame.ts';
import { parsePayload, projectDirOf } from './collectors/payload.ts';
import { collectRenderInput } from './collectors/render-input.ts';
import { siblingEntryPath } from './platform/main-entry.ts';
import { usableCacheDir } from './platform/paths.ts';
import { colorDepth, resolveTermWidth } from './platform/terminal.ts';
import { formatErrorLine, formatHud } from './render/format-hud.ts';
import { toUiTree } from './render/ui-tree.ts';

const STDIN_TIMEOUT_MS = 2_000;
// TRAE CLI caps Command stdin at 64 KiB; anything larger is not a payload.
const MAX_STDIN_BYTES = 64 * 1024;

function readStdin(): Promise<string> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const finish = (): void => {
      clearTimeout(timer);
      process.stdin.removeAllListeners();
      resolve(Buffer.concat(chunks).toString('utf8'));
    };
    const timer = setTimeout(() => {
      // The host may still hold the pipe open, and a paused stdin would keep the process alive. Only this path
      // closes it: closing a file-backed fd 0 after `end` lets the next child's stdio reuse fd 0, and libuv aborts.
      process.stdin.destroy();
      finish();
    }, STDIN_TIMEOUT_MS);
    process.stdin.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_STDIN_BYTES) chunks.push(chunk);
    });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
  });
}

/**
 * Starts the credits refresh in a detached process so this render never waits on TRAE CLI's app server; the next
 * tick reads the result from Hud Home. It runs in the cache directory, which the claimed lock proves exists: on
 * Windows a process's working directory cannot be removed, and a bare command name is looked up there first.
 */
function startCreditsRefresh(env: NodeJS.ProcessEnv, nowMs: number): void {
  const cacheDir = usableCacheDir(env);
  if (cacheDir === null || !claimCreditsRefresh(cacheDir, env, nowMs)) return;
  try {
    const child = spawn(
      process.execPath,
      [siblingEntryPath(import.meta.url, 'cli.mjs', 'cli-entry.ts'), 'refresh-credits'],
      {
        cwd: cacheDir,
        detached: true,
        stdio: 'ignore',
        env,
        windowsHide: true,
      },
    );
    child.on('error', () => undefined);
    child.unref();
  } catch {
    // Credits are optional; a failed start only leaves the cache stale until the lock expires.
  }
}

async function main(): Promise<void> {
  const raw = await readStdin();
  const env = process.env;
  let lines: string[];
  try {
    const data = parsePayload(raw);
    const termWidth = resolveTermWidth(env, data.terminal?.columns ?? null, undefined);
    const nowMs = Date.now();
    const projectDir = projectDirOf(data);
    if (projectDir !== undefined) rememberFrame({ stdin: raw, termWidth, atMs: nowMs }, projectDir, env);
    const { input, creditsRefreshDue } = collectRenderInput(data, { env, nowMs, termWidth });
    if (creditsRefreshDue) startCreditsRefresh(env, nowMs);
    // The footer maps colors to TRAE CLI's theme itself, so it always gets the full palette unless color is off.
    lines = formatHud(input, { colorDepth: colorDepth(env) === 'none' ? 'none' : 'truecolor' });
  } catch (error) {
    // The host shows whatever we print; a one-row hint beats a blank or failing footer.
    lines = [formatErrorLine(error)];
  }
  process.stdout.write(`${JSON.stringify(toUiTree(lines))}\n`);
}

await main();
