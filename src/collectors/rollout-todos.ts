import { asRecord, dictionary, nonEmptyStr } from '../domain/guards.ts';
import { sanitizeTerminalLabel, truncateText } from '../domain/text.ts';
import type { TodoItem, TodoStatus } from '../domain/types.ts';
import { MAX_TODO_LEN, type ParserState } from './parser-state.ts';

const MAX_TODOS = 100;
/** Task-style tools announce the id they assigned only in their output: `Task 1 created (status: pending)…`. */
const TASK_CREATED_RE = /^Task\s+(\S+)\s+created\b/;

export const TODO_TOOLS: ReadonlySet<string> = new Set(['TaskCreate', 'TaskUpdate', 'TodoWrite', 'update_plan']);

function todoLabel(value: unknown): string {
  return typeof value === 'string' ? truncateText(sanitizeTerminalLabel(value), MAX_TODO_LEN) : '';
}

function todoStatus(raw: unknown): TodoStatus | null {
  switch (raw) {
    case 'pending':
      return 'pending';
    case 'in_progress':
      return 'in_progress';
    case 'completed':
      return 'completed';
    default:
      return null;
  }
}

function replaceTodos(state: ParserState, list: readonly unknown[], textKey: 'content' | 'step'): void {
  state.todos = [];
  state.taskIds = dictionary();
  for (const raw of list.slice(0, MAX_TODOS)) {
    const item = asRecord(raw);
    const content = todoLabel(item?.[textKey]);
    const status = todoStatus(item?.status);
    if (content.length > 0 && status !== null) state.todos.push({ content, status });
  }
}

function createTask(state: ParserState, input: Record<string, unknown>, output: string): void {
  const content = todoLabel(input.subject) || todoLabel(input.description);
  const id = TASK_CREATED_RE.exec(output)?.[1];
  if (content.length === 0 || id === undefined || state.todos.length >= MAX_TODOS) return;
  state.taskIds[id] = state.todos.length;
  state.todos.push({ content, status: 'pending' });
}

function updateTask(state: ParserState, input: Record<string, unknown>): void {
  const id = nonEmptyStr(input.taskId);
  const index = id === undefined ? undefined : state.taskIds[id];
  const current = index === undefined ? undefined : state.todos[index];
  if (id === undefined || index === undefined || current === undefined) return;
  if (input.status === 'deleted') {
    state.todos.splice(index, 1);
    delete state.taskIds[id];
    for (const [key, at] of Object.entries(state.taskIds)) if (at > index) state.taskIds[key] = at - 1;
    return;
  }
  const next: TodoItem = {
    content: todoLabel(input.subject) || current.content,
    status: todoStatus(input.status) ?? current.status,
  };
  state.todos[index] = next;
}

/** Applies a successful todo tool call. The list is only trusted once the host has accepted the call. */
export function applyTodoCall(state: ParserState, name: string, input: Record<string, unknown>, output: string): void {
  switch (name) {
    case 'TaskCreate':
      createTask(state, input, output);
      return;
    case 'TaskUpdate':
      updateTask(state, input);
      return;
    case 'TodoWrite':
      if (Array.isArray(input.todos)) replaceTodos(state, input.todos, 'content');
      return;
    case 'update_plan':
      if (Array.isArray(input.plan)) replaceTodos(state, input.plan, 'step');
      return;
    default:
      return;
  }
}
