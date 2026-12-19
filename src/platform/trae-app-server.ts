import { spawn } from 'node:child_process';
import path from 'node:path';
import { createInterface } from 'node:readline';

import { asRecord, errorMessage, TRAE_HUD_VERSION } from '../domain/guards.ts';
import { sanitizeTerminalLabel } from '../domain/text.ts';
import { findExecutable } from './executable.ts';

/**
 * The only app-server methods the HUD may call: reading and writing the user config (`wire` / `unwire`) and
 * reading the account's credits. Anything else in TRAE CLI's protocol stays out of reach.
 */
export type AppServerMethod = 'config/read' | 'config/batchWrite' | 'account/rateLimits/read';

export type AppServerCall = (method: AppServerMethod, params?: Record<string, unknown>) => Promise<unknown>;

export interface AppServerOptions {
  /** Command that starts TRAE CLI, `['traecli']` through `PATH`; `app-server` is appended. Tests inject a fake. */
  readonly command: readonly [string, ...string[]];
  readonly env: NodeJS.ProcessEnv;
  /** Hard limit for the whole session, including start-up. */
  readonly timeoutMs: number;
}

/** TRAE CLI on `PATH`, as its installer links it. */
export const TRAECLI_COMMAND: readonly [string, ...string[]] = ['traecli'];

const CLIENT_NAME = 'trae-hud';
const LABEL = 'traecli app-server';

interface Waiter {
  readonly resolve: (value: unknown) => void;
  readonly reject: (error: Error) => void;
}

/**
 * Runs `traecli app-server` over stdio for one short session: `initialize`, the caller's requests, then exit.
 * TRAE CLI authenticates on its own; the HUD never sees a credential.
 */
export async function withAppServer<T>(
  options: AppServerOptions,
  work: (call: AppServerCall) => Promise<T>,
): Promise<T> {
  const [command, ...args] = options.command;
  const executable = path.isAbsolute(command) ? command : findExecutable(command, options.env);
  if (executable === null) throw new Error(`Cannot start ${LABEL}: ${command} was not found on PATH`);
  const child = spawn(executable, [...args, 'app-server'], {
    env: options.env,
    stdio: ['pipe', 'pipe', 'ignore'],
    windowsHide: true,
  });
  const waiters = new Map<number, Waiter>();
  let nextId = 1;
  let failure: Error | null = null;

  const failAll = (error: Error): void => {
    failure ??= error;
    for (const waiter of waiters.values()) waiter.reject(error);
    waiters.clear();
  };
  child.on('error', (error) => failAll(new Error(`Cannot start ${LABEL}: ${errorMessage(error)}`)));
  child.on('exit', () => failAll(new Error(`${LABEL} exited`)));
  // A server that exits early closes the pipe; the exit handler already reports it.
  child.stdin.on('error', () => undefined);

  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const record = asRecord(message);
    const id = record?.id;
    if (record === undefined || typeof id !== 'number') return;
    const waiter = waiters.get(id);
    if (waiter === undefined) return;
    waiters.delete(id);
    const error = asRecord(record.error);
    const reason = typeof error?.message === 'string' ? sanitizeTerminalLabel(error.message) : 'request failed';
    if (error !== undefined) waiter.reject(new Error(`app-server: ${reason}`));
    else waiter.resolve(record.result);
  });

  const send = (message: Record<string, unknown>): void => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  };
  const request = (method: string, params?: Record<string, unknown>): Promise<unknown> => {
    if (failure !== null) return Promise.reject(failure);
    const id = nextId;
    nextId += 1;
    return new Promise((resolve, reject) => {
      waiters.set(id, { resolve, reject });
      send(params === undefined ? { id, method } : { id, method, params });
    });
  };

  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${LABEL} timed out`)), options.timeoutMs);
  });
  try {
    const session = async (): Promise<T> => {
      await request('initialize', { clientInfo: { name: CLIENT_NAME, version: TRAE_HUD_VERSION } });
      send({ method: 'initialized' });
      return work((method, params) => request(method, params));
    };
    return await Promise.race([session(), deadline]);
  } finally {
    clearTimeout(timer);
    lines.close();
    child.stdin.end();
    if (child.exitCode === null) child.kill();
  }
}
