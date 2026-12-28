/** tests/helpers/dip.ts — DIP HTTP fixtures and MCP response assertions. */

import { z } from '@cyanheads/mcp-ts-core';
import { runToolContract as runContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, beforeEach, expect, vi } from 'vitest';
import { toolInput } from '@/config/server-config.js';
import { disposeDipService, initDipService } from '@/services/dip/dip-service.js';

/** Exercise the same argument repairs as the deployed server. */
export const runToolContract: typeof runContract = (tool, args, options) =>
  runContract(tool, args, { ...options, input: toolInput });

export const date = '2025-04-01';
export const updatedAt = '2025-04-03T05:06:07Z';

/** Stub DIP's HTTP boundary; a blank solver URL reads as unset, whatever a local `.env` holds. */
export function useDip({ challengeSolverUrl = '' } = {}) {
  const fetchMock = vi.fn<(url: URL, request?: RequestInit) => Promise<Response>>(async (url) => {
    throw new Error(`Unexpected DIP request: ${url}`);
  });
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubEnv('BUNDESTAG_API_KEY', 'fixture-key');
    vi.stubEnv('BUNDESTAG_CHALLENGE_SOLVER_URL', challengeSolverUrl);
    vi.stubGlobal('fetch', fetchMock);
    initDipService();
  });
  afterEach(() => {
    disposeDipService();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });
  return fetchMock;
}

/** Model DIP's cursor protocol, including the unchanged terminal cursor. */
export function page<T extends { id: string }>(documents: T[], cursor: string, numFound: number) {
  return Response.json({ documents, cursor, numFound });
}

export function text(result: { content: { type: string; text?: string }[] }) {
  return result.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
}

export function expectJsonParity(
  result: Parameters<typeof text>[0] & {
    structuredContent?: unknown;
    isError?: boolean | undefined;
  },
) {
  expect(result.isError).not.toBe(true);
  expect(JSON.parse(text(result))).toEqual(result.structuredContent);
}

export function continuation(result: { structuredContent?: unknown }) {
  return z.object({ nextCursor: z.string() }).parse(result.structuredContent).nextCursor;
}
