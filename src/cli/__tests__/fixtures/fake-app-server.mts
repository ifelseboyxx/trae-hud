// Stand-in for `traecli app-server` with the subset the HUD calls, as TRAE CLI 0.223.0 answers it:
// `config/read` lists layers with a sha256 version, `config/batchWrite` rejects a stale `expectedVersion`,
// and a `null` value deletes the key. The user config is kept as JSON in `$TRAE_HOME/traecli.toml`.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';

type Json = Record<string, unknown>;

const home = process.env.TRAE_HOME ?? '';
const userFile = path.join(home, 'traecli.toml');

function readUser(): { text: string | null; config: Json } {
  const text = fs.existsSync(userFile) ? fs.readFileSync(userFile, 'utf8') : null;
  return { text, config: text === null ? {} : (JSON.parse(text) as Json) };
}

function version(text: string | null): string | null {
  return text === null ? null : `sha256:${createHash('sha256').update(text).digest('hex')}`;
}

function configRead(): Json {
  const user = readUser();
  const layers: Json[] = [];
  const project = process.env.FAKE_PROJECT_LAYER;
  if (project !== undefined) {
    layers.push({
      name: { type: 'project', dotTraeFolder: '/work/demo/.trae' },
      version: 'sha256:p',
      config: JSON.parse(project),
    });
  }
  if (user.text !== null) {
    const userVersion = process.env.FAKE_OMIT_USER_VERSION === '1' ? undefined : version(user.text);
    layers.push({ name: { type: 'user', file: userFile }, version: userVersion, config: user.config });
  }
  layers.push({ name: { type: 'system', file: '/etc/trae/traecli.toml' }, version: 'sha256:s', config: null });
  // A server that answers without `includeLayers` support, which `wire` must not mistake for an empty user layer.
  if (process.env.FAKE_OMIT_LAYERS === '1') return { config: user.config, origins: {} };
  return { config: user.config, origins: {}, layers };
}

function applyEdit(config: Json, edit: Json): void {
  const keys = String(edit.keyPath).split('.');
  const last = keys.pop() ?? '';
  let node = config;
  for (const key of keys) {
    const next = node[key];
    node = typeof next === 'object' && next !== null ? (next as Json) : (node[key] = {});
  }
  const current = node[last];
  if (edit.value === null) delete node[last];
  else if (edit.mergeStrategy === 'upsert' && typeof current === 'object' && current !== null) {
    node[last] = { ...(current as Json), ...(edit.value as Json) };
  } else node[last] = edit.value;
}

function batchWrite(params: Json): Json {
  const user = readUser();
  if (params.filePath !== userFile) throw new Error(`unexpected file ${String(params.filePath)}`);
  if (params.expectedVersion !== null && params.expectedVersion !== version(user.text)) {
    throw new Error('config version conflict');
  }
  for (const edit of params.edits as Json[]) applyEdit(user.config, edit);
  fs.mkdirSync(home, { recursive: true });
  const text = JSON.stringify(user.config);
  fs.writeFileSync(userFile, text);
  return { status: 'ok', version: version(text), filePath: userFile };
}

function rateLimits(): Json {
  const raw = process.env.FAKE_RATE_LIMITS;
  if (raw === undefined) throw new Error('not logged in');
  return JSON.parse(raw) as Json;
}

const HANDLERS: Record<string, (params: Json) => Json> = {
  initialize: () => ({ userAgent: 'fake' }),
  'config/read': configRead,
  'config/batchWrite': batchWrite,
  'account/rateLimits/read': rateLimits,
};

createInterface({ input: process.stdin }).on('line', (line) => {
  const message = JSON.parse(line) as Json;
  if (typeof message.id !== 'number') return;
  const handler = HANDLERS[String(message.method)];
  let reply: Json;
  try {
    if (handler === undefined) throw new Error(`unknown method ${String(message.method)}`);
    reply = { id: message.id, result: handler((message.params ?? {}) as Json) };
  } catch (error) {
    reply = {
      id: message.id,
      error: { code: -32600, message: error instanceof Error ? error.message : String(error) },
    };
  }
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...reply })}\n`);
});
