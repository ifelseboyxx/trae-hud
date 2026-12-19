import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { BOLD, BRAND, DANGER, MODEL, MUTED, RESET } from '../ansi.ts';
import { toUiTree } from '../ui-tree.ts';

void describe('toUiTree', () => {
  void it('maps palette and theme roles to TRAE CLI color names and joins rows with newlines', () => {
    const tree = toUiTree([
      `${BRAND}[${MODEL}${BOLD}GLM${RESET}${BRAND}]${RESET} ok`,
      `${DANGER}✗${RESET} ${MUTED}x${RESET}`,
    ]);
    assert.deepEqual(tree, {
      type: 'text',
      children: [
        { type: 'text', props: { color: 'green' }, children: ['['] },
        { type: 'text', props: { color: 'status-model', weight: 'bold' }, children: ['GLM'] },
        { type: 'text', props: { color: 'green' }, children: [']'] },
        ' ok',
        '\n',
        { type: 'text', props: { color: 'red' }, children: ['✗'] },
        ' ',
        { type: 'text', props: { color: 'status-metadata' }, children: ['x'] },
      ],
    });
  });

  void it('keeps an unknown truecolor as hex and drops other escape sequences', () => {
    const esc = String.fromCharCode(0x1b);
    const tree = toUiTree([`${esc}[38;2;1;2;3mz${esc}[0m${esc}]8;;https://x${esc}\\y`]);
    assert.deepEqual(tree?.children, [{ type: 'text', props: { color: '#010203' }, children: ['z'] }, 'y']);
  });

  void it('falls back to plain text past the host node limit', () => {
    const line = Array.from({ length: 300 }, (_, i) => `${i % 2 === 0 ? BRAND : DANGER}x`).join('');
    assert.deepEqual(toUiTree([line]), { type: 'text', children: ['x'.repeat(300)] });
  });

  void it('returns null for no rows', () => {
    assert.equal(toUiTree([]), null);
  });
});
