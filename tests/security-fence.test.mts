import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { collectArchitectureErrors } from '../scripts/validate-architecture.ts';

function writeFixtureFiles(baseDir: string, files: Record<string, string>): void {
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(baseDir, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, body, 'utf8');
  }
}

void test('安全围栏只允许 src/cli/wire.ts 写入 traecli.toml 且 collectors 禁用原始写操作', (t) => {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'arch-settings-writer-')));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const writer = [
    "import { writeFileSync } from 'node:fs';",
    "import path from 'node:path';",
    "export function wire(dir: string): void { writeFileSync(path.join(dir, 'traecli.toml'), ''); }",
  ].join('\n');
  writeFixtureFiles(tmp, {
    'src/cli/wire.ts': writer,
    // Reading TRAE CLI files elsewhere is fine.
    'src/cli/status.ts': [
      "import { readFileSync } from 'node:fs';",
      "export function read(dir: string): string { return readFileSync(`${dir}/traecli.toml`, 'utf8'); }",
    ].join('\n'),
  });
  assert.deepEqual(collectArchitectureErrors(tmp, { checkSkills: false, checkUnusedExports: false }).errors, []);

  writeFixtureFiles(tmp, {
    'src/cli/rogue.ts': writer.replace('wire(', 'hijack('),
    'src/collectors/rogue-cache.ts': [
      "import { appendFileSync } from 'node:fs';",
      "export function log(p: string): void { appendFileSync(p, 'x'); }",
    ].join('\n'),
    'src/collectors/rogue-touch.ts': [
      "import { utimesSync } from 'node:fs';",
      'export function touch(p: string): void { utimesSync(p, 0, 0); }',
    ].join('\n'),
    'src/collectors/rogue-link.ts': [
      "import { symlinkSync } from 'node:fs';",
      'export function link(from: string, to: string): void { symlinkSync(from, to); }',
    ].join('\n'),
  });
  const { errors } = collectArchitectureErrors(tmp, { checkSkills: false, checkUnusedExports: false });
  assert.ok(
    errors.some((e) => e.includes('src/cli/rogue.ts') && e.includes('traecli.toml')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((e) => e.includes('rogue-cache.ts') && e.includes("raw filesystem mutator 'appendFileSync'")),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((e) => e.includes('rogue-link.ts') && e.includes("raw filesystem mutator 'symlinkSync'")),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((e) => e.includes('rogue-touch.ts') && e.includes("raw filesystem mutator 'utimesSync'")),
    errors.join('\n'),
  );
});

void test('安全围栏拦截 Trae 凭据字面量与网络 API', (t) => {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'arch-credentials-')));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  writeFixtureFiles(tmp, { 'src/collectors/ok.ts': "export const NAME: string = 'rollout.jsonl';\n" });
  assert.deepEqual(collectArchitectureErrors(tmp, { checkSkills: false, checkUnusedExports: false }).errors, []);

  writeFixtureFiles(tmp, {
    'src/collectors/creds.ts': [
      "export const FILE: string = 'secrets/traecli_auth.age';",
      'export const KEY: string | undefined = process.env.TRAE_ACCESS_TOKEN;',
      'const { TRAECLI_PERSONAL_ACCESS_TOKEN } = process.env;',
      'export const TOKEN: string | undefined = TRAECLI_PERSONAL_ACCESS_TOKEN;',
      "export const ARGS: readonly string[] = ['--dangerously-bypass-hook-trust'];",
      "export function ping(): Promise<Response> { return fetch('https://example.invalid'); }",
    ].join('\n'),
  });
  const { errors } = collectArchitectureErrors(tmp, { checkSkills: false, checkUnusedExports: false });
  assert.ok(
    errors.some((e) => e.includes("'traecli_auth'")),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((e) => e.includes('TRAE_ACCESS_TOKEN')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((e) => e.includes('TRAECLI_PERSONAL_ACCESS_TOKEN')),
    errors.join('\n'),
  );
  assert.ok(
    errors.some((e) => e.includes("'fetch'")),
    errors.join('\n'),
  );
});
