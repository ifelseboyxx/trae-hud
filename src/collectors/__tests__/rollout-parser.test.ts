import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import type { RolloutActivity } from '../../domain/types.ts';
import { emptyParserState } from '../parser-state.ts';
import { RolloutParser, toActivity } from '../rollout-parser.ts';

// Real TRAE CLI 0.223.0 Rollouts, reduced to the fields the parser reads (paths and texts sanitized).
// main: two TaskCreate calls, a sandbox-denied Bash, two Bash calls aborted at the approval prompt, then `/compact`.
// agent: one foreground Agent call whose child thread completes.
const FIXTURES = path.join(import.meta.dirname, 'fixtures');
const NOW = 1_797_700_000_000;

type Entry = Record<string, unknown>;

function fixtureLines(name: string): string[] {
  return fs.readFileSync(path.join(FIXTURES, name), 'utf8').split('\n');
}

function fold(lines: readonly string[]): RolloutActivity {
  const parser = new RolloutParser(emptyParserState(), NOW);
  for (const line of lines) parser.line(line);
  return toActivity(parser.state);
}

/** Folds up to and including the first entry that matches. */
function foldUntil(lines: readonly string[], match: (entry: Entry) => boolean): RolloutActivity {
  const end = lines.findIndex((line) => line.length > 0 && match(JSON.parse(line) as Entry));
  assert.ok(end >= 0, 'fixture has the matching entry');
  return fold(lines.slice(0, end + 1));
}

function counts(entries: RolloutActivity['completed']): string[] {
  return entries.map((e) => `${e.name} ${e.count}/${e.errors}`).sort();
}

function payloadOf(entry: Entry): Entry {
  return (entry.payload ?? {}) as Entry;
}

const MAIN = fixtureLines('main-session.jsonl');
const AGENT = fixtureLines('agent-session.jsonl');

function line(entry: Entry): string {
  return JSON.stringify({ timestamp: '2026-12-18T15:00:00.000Z', ...entry });
}

function call(name: string, args: Entry, id: string): string {
  return line({
    type: 'response_item',
    payload: { type: 'function_call', name, arguments: JSON.stringify(args), call_id: id },
  });
}

function output(id: string, text: string): string {
  return line({ type: 'response_item', payload: { type: 'function_call_output', call_id: id, output: text } });
}

function event(payload: Entry): string {
  return line({ type: 'event_msg', payload });
}

void describe('RolloutParser on TRAE CLI Rollouts', () => {
  void it('counts the sandbox-denied and the two aborted Bash calls as failed', () => {
    assert.deepEqual(counts(fold(MAIN).completed), ['Bash 3/3']);
  });

  void it('shows an unfinished tool as running with its target', () => {
    const activity = foldUntil(MAIN, (e) => payloadOf(e).name === 'Bash');
    assert.deepEqual(
      activity.running.map((t) => [t.name, t.target]),
      [['Bash', 'pwd']],
    );
  });

  void it('tracks the task list from TaskCreate and TaskUpdate results', () => {
    assert.deepEqual(fold(MAIN).todos, [
      { content: 'Run pwd', status: 'in_progress' },
      { content: 'Spawn subagent to run date', status: 'pending' },
    ]);
  });

  void it('counts the compaction and drops the zero-input placeholder that follows it', () => {
    const activity = fold(MAIN);
    assert.equal(activity.compactions, 1);
    assert.equal(activity.contextTokens, null);
    assert.equal(activity.autoCompactTokens, 909_040);
  });

  void it('takes the session start from session_meta', () => {
    assert.equal(fold(MAIN).startedAtMs, Date.parse('2026-12-18T15:09:47.766Z'));
  });

  void it('records the Agent call and completes it when the child thread reports back', () => {
    const activity = fold(AGENT);
    assert.deepEqual(
      activity.agents.map((a) => [a.type, a.description, a.status]),
      [['general-purpose', 'Ask what is 2+2', 'completed']],
    );
    assert.deepEqual(activity.completed, []);
  });

  void it('keeps the latest context size and time to first token', () => {
    const activity = fold(AGENT);
    assert.equal(activity.contextTokens, 24_605);
    assert.equal(activity.ttftMs, 2_205);
  });

  void it('leaves decode speed unknown when the turn ran tools', () => {
    assert.equal(fold(AGENT).decodeTokensPerSec, null);
  });
});

void describe('RolloutParser on synthetic records', () => {
  void it('measures decode speed on a single-request turn without tools', () => {
    const activity = fold([
      event({ type: 'task_started' }),
      event({
        type: 'token_count',
        info: { last_token_usage: { input_tokens: 1000, output_tokens: 200, reasoning_output_tokens: 50 } },
      }),
      event({ type: 'task_complete', time_to_first_token_ms: 500, duration_ms: 2_500 }),
    ]);
    assert.equal(activity.decodeTokensPerSec, 100);
  });

  void it('counts Skill calls as skills and unwraps MCP tools into their server', () => {
    const activity = fold([
      call('Skill', { skill: 'tdd' }, 'c1'),
      output('c1', 'Launching skill: tdd'),
      call('mcp__context7__query-docs', { libraryId: 'x' }, 'c2'),
      output('c2', 'ok'),
    ]);
    assert.deepEqual(counts(activity.skills), ['tdd 1/0']);
    assert.deepEqual(
      activity.mcps.map((m) => [m.name, m.calls, m.running]),
      [['context7', 1, 0]],
    );
    assert.deepEqual(activity.completed, []);
  });

  void it('counts a skill the user names with $ as a skill', () => {
    // TRAE CLI 0.224.0 records `$wait-what ...` as a UserMessage item with a `skill` content part, not a tool call.
    const activity = fold([
      event({
        type: 'item_completed',
        item: {
          type: 'UserMessage',
          content: [
            { type: 'text', text: '$wait-what explain' },
            { type: 'skill', name: 'wait-what', path: '/u/.trae-cn/skills/wait-what/SKILL.md' },
            { type: 'skill', name: '\u001b[2J\u001b]0;pwned\u0007tdd', path: '/u/skills/tdd/SKILL.md' },
          ],
        },
      }),
    ]);
    assert.deepEqual(counts(activity.skills), ['tdd 1/0', 'wait-what 1/0']);
    assert.deepEqual(activity.completed, []);
  });

  void it('replaces the task list from update_plan', () => {
    const activity = fold([
      call(
        'update_plan',
        {
          plan: [
            { step: 'a', status: 'completed' },
            { step: 'b', status: 'in_progress' },
          ],
        },
        'c1',
      ),
      output('c1', 'Plan updated'),
    ]);
    assert.deepEqual(activity.todos, [
      { content: 'a', status: 'completed' },
      { content: 'b', status: 'in_progress' },
    ]);
  });

  void it('abandons running tools when a new turn starts', () => {
    const activity = fold([call('Bash', { command: 'sleep 9' }, 'c1'), event({ type: 'task_started' })]);
    assert.deepEqual(activity.running, []);
  });

  void it('keeps a background agent running until its completion notice', () => {
    const lines = [
      call('Agent', { description: 'Scan', subagent_type: 'Explore', run_in_background: true }, 'c1'),
      event({ type: 'item_completed', item: { type: 'CollabAgentToolCall', id: 'c1', receiver_thread_ids: ['t1'] } }),
      output('c1', 'Agent started in background'),
    ];
    assert.equal(fold(lines).agents[0]?.status, 'running');
    const done = event({
      type: 'item_completed',
      item: { type: 'TaskNotification', task_notification: { completion: { childThreadId: 't1', status: 'failed' } } },
    });
    assert.equal(fold([...lines, done]).agents[0]?.status, 'error');
  });

  void it('strips terminal escapes from model-written tool targets', () => {
    const activity = fold([call('Bash', { command: 'echo \u001b[31mred\u001b[0m' }, 'c1')]);
    assert.equal(activity.running[0]?.target, 'echo red');
  });

  void it('ignores lines that are not JSON objects', () => {
    assert.deepEqual(fold(['', 'not json', '[1]', '"x"']).completed, []);
  });

  void it('dates batched records without a timestamp by the record before them', () => {
    const parser = new RolloutParser(emptyParserState(), NOW);
    parser.line(line({ type: 'event_msg', payload: { type: 'task_started' } }));
    parser.line(
      JSON.stringify({
        type: 'response_item',
        payload: { type: 'function_call', name: 'Read', arguments: '{}', call_id: 'c1' },
      }),
    );
    assert.equal(toActivity(parser.state).running[0]?.startMs, Date.parse('2026-12-18T15:00:00.000Z'));
  });

  void it('tracks prototype-named call and task IDs', () => {
    const activity = fold([
      call('TaskCreate', { subject: 'x' }, '__proto__'),
      output('__proto__', 'Task constructor created (status: pending).'),
      call('TaskUpdate', { taskId: 'constructor', status: 'completed' }, 'toString'),
      output('toString', 'Task constructor updated'),
    ]);
    assert.deepEqual(activity.todos, [{ content: 'x', status: 'completed' }]);
  });
});
