import { readLatestFrame, readProjectFrame } from '../collectors/last-frame.ts';
import { collectRenderInput } from '../collectors/render-input.ts';
import { fmtDuration, MS_PER_SEC } from '../domain/format.ts';
import { isFiniteNum, isRecord, TRAE_HUD_VERSION } from '../domain/guards.ts';
import { formatHud } from '../render/format-hud.ts';
import {
  INVALID_PARAMS,
  JsonRpcError,
  METHOD_NOT_FOUND,
  startStdioRpcServer,
  type StdioRpcServerHandle,
} from './stdio-rpc.ts';

export const MCP_PROTOCOL_VERSION: string = '2025-06-18';
export const STATUS_TOOL_NAME: string = 'hud_status';
const MIN_WIDTH = 40;
const MAX_WIDTH = 240;

export interface StatusServerContext {
  readonly env: NodeJS.ProcessEnv;
  /** Directory TRAE CLI started this server in; its frame is preferred. */
  readonly projectDir: string;
  readonly nowMs: () => number;
}

interface ToolDefinition {
  readonly name: string;
  readonly title: string;
  readonly description: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly annotations: { readonly readOnlyHint: boolean; readonly openWorldHint: boolean };
}

const STATUS_TOOL: ToolDefinition = {
  name: STATUS_TOOL_NAME,
  title: 'Trae HUD status',
  description:
    'Re-render the latest status line frame for this project as plain text using current HUD settings, Git and Rollout data. Settings, width or missing data can hide metrics such as context, plan and credits. Check the frame label before interpreting results.',
  inputSchema: {
    type: 'object',
    properties: {
      width: { type: 'integer', minimum: MIN_WIDTH, maximum: MAX_WIDTH, description: 'Render width in columns' },
    },
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, openWorldHint: false },
};

interface InitializeResult {
  readonly protocolVersion: string;
  readonly capabilities: { readonly tools: { readonly listChanged: boolean } };
  readonly serverInfo: { readonly name: string; readonly version: string };
}

interface ToolsListResult {
  readonly tools: readonly ToolDefinition[];
}

interface ToolCallResult {
  readonly content: readonly { readonly type: 'text'; readonly text: string }[];
  readonly isError: boolean;
}

type EmptyResult = Record<string, never>;

export type StatusRpcResult = InitializeResult | ToolsListResult | ToolCallResult | EmptyResult;

function parseWidth(args: unknown): number | null {
  if (args === undefined) return null;
  if (!isRecord(args) || Object.keys(args).some((key) => key !== 'width')) {
    throw new JsonRpcError(INVALID_PARAMS, 'arguments must be an object with only an optional width');
  }
  const width = args.width;
  if (width === undefined) return null;
  if (!isFiniteNum(width) || !Number.isInteger(width) || width < MIN_WIDTH || width > MAX_WIDTH) {
    throw new JsonRpcError(INVALID_PARAMS, `width must be an integer ${MIN_WIDTH}..${MAX_WIDTH}`);
  }
  return width;
}

/**
 * The project's own frame when TRAE CLI started this server inside it; otherwise the newest frame, because a plugin
 * MCP server may run from the plugin directory rather than the project.
 */
function renderStatusText(ctx: StatusServerContext, width: number | null): string {
  const own = readProjectFrame(ctx.projectDir, ctx.env);
  const frame = own ?? readLatestFrame(ctx.env);
  if (frame === null) {
    return 'trae-hud: no status line frame yet. Run /terminal-hud:hud check or trae-hud status to check wiring, then let TRAE CLI refresh the status line.';
  }
  const scope = own !== null ? 'latest project frame' : 'latest frame across projects';
  const nowMs = ctx.nowMs();
  const termWidth = width ?? frame.termWidth;
  const { input } = collectRenderInput(frame.data, { env: ctx.env, nowMs, termWidth });
  const lines = formatHud(input, { colorDepth: 'none' });
  const age = fmtDuration(Math.max(0, nowMs - frame.atMs) / MS_PER_SEC);
  return [`trae-hud status (${scope}, ${age} old, ${termWidth} cols):`, ...lines].join('\n');
}

export function handleStatusRpc(
  ctx: StatusServerContext,
  method: string,
  params: Record<string, unknown>,
): StatusRpcResult {
  switch (method) {
    case 'initialize':
      return {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'trae-hud', version: TRAE_HUD_VERSION },
      };
    case 'ping':
      return {};
    case 'tools/list':
      return { tools: [STATUS_TOOL] };
    case 'tools/call': {
      if (params.name !== STATUS_TOOL_NAME) {
        throw new JsonRpcError(
          INVALID_PARAMS,
          typeof params.name === 'string' ? `Unknown tool: ${params.name}` : 'Invalid tool name',
        );
      }
      const text = renderStatusText(ctx, parseWidth(params.arguments));
      return { content: [{ type: 'text', text }], isError: false };
    }
    default:
      throw new JsonRpcError(METHOD_NOT_FOUND, `Method not found: ${method}`);
  }
}

export function startStatusServer(
  ctx: StatusServerContext,
  stdin: NodeJS.ReadableStream,
  stdout: NodeJS.WritableStream,
): StdioRpcServerHandle {
  return startStdioRpcServer({
    stdin,
    stdout,
    handleRequest: (method, params) => handleStatusRpc(ctx, method, params),
  });
}
