/** src/services/dip/dip-client.ts — bounded, read-only DIP JSON transport. */

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode as Code, McpError } from '@cyanheads/mcp-ts-core/errors';
import { createPacer, withRetry } from '@cyanheads/mcp-ts-core/utils';
import type { ServerConfig } from '../../config/server-config.js';
import { readResponseBytes } from '../read-response-bytes.js';
import {
  type Clearance,
  currentClearance,
  disposeClearance,
  isChallengeRedirect,
  obtainClearance,
} from './dip-challenge.js';
import { dipError } from './dip-contract.js';

const apiBase = 'https://search.dip.bundestag.de/api/v1/';
const maxJsonBytes = 8 * 1024 * 1024;
let processPacer: ReturnType<typeof createPacer> | undefined;

export type DipListRoute =
  | 'vorgang'
  | 'vorgangsposition'
  | 'drucksache'
  | 'plenarprotokoll'
  | 'aktivitaet'
  | 'person';
export type DipDetailRoute = DipListRoute | 'drucksache-text' | 'plenarprotokoll-text';

/** A positive decimal identifier as sent in DIP records. */
export const dipId = z
  .string()
  .regex(/[1-9]/)
  .regex(/^\d+$/)
  .transform((id) => id.replace(/^0+/, ''));

const recordSchema = z.looseObject({ id: dipId });
const pageSchema = z.object({
  documents: z.array(recordSchema).max(100),
  numFound: z.number().int().nonnegative(),
  cursor: z.string(),
});

export type DipRecord = z.infer<typeof recordSchema>;

/** Validate a DIP response without exposing upstream field values. */
export function parseDip<T>(schema: z.ZodType<T>, value: unknown, route: DipDetailRoute): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success)
    throw dipError('dip_invalid_response', 'DIP returned a record or page with an invalid shape.', {
      route,
    });
  return parsed.data;
}

/** One DIP exchange: parsed JSON (`undefined` for a by-ID 404), or a redirect to DIP's bot challenge. */
type Answer = { kind: 'json'; value: unknown } | { kind: 'challenge'; status: number };

/** Stop accepting queued DIP calls and drop the challenge clearance at server shutdown. */
export function disposeDipClient() {
  processPacer?.dispose();
  processPacer = undefined;
  disposeClearance();
}

/**
 * Issue a GET with a credential scoped to the fixed DIP origin. With a challenge solver configured,
 * a request DIP redirects to its bot challenge is retried once with the solver's clearance.
 */
export function createDipClient({ apiKey, challengeSolverUrl }: ServerConfig) {
  processPacer ??= createPacer({
    name: 'dip',
    maxConcurrent: 8,
    maxQueueDepth: 64,
    cooldown: { baseMs: 1_000, maxMs: 5_000 },
  });
  const pacer = processPacer;

  async function request(
    route: DipDetailRoute,
    query: URLSearchParams,
    operationSignal: AbortSignal,
    callerSignal: AbortSignal,
    id?: string,
    callerFilters = false,
  ): Promise<unknown> {
    const url = new URL(id === undefined ? route : `${route}/${id}`, apiBase);
    url.search = query.toString();

    const send = (clearance: Clearance | undefined, signal: AbortSignal) =>
      pacer.run(
        async (): Promise<Answer> => {
          let body: Uint8Array;
          const attemptSignal = AbortSignal.any([operationSignal, AbortSignal.timeout(5_000)]);
          try {
            const response = await fetch(url, {
              headers: {
                Authorization: `ApiKey ${apiKey}`,
                Accept: 'application/json',
                ...(clearance && {
                  Cookie: `enodia=${clearance.cookie}`,
                  'User-Agent': clearance.userAgent,
                }),
              },
              // Never follow a redirect: the key stays on the fixed origin.
              redirect: 'manual',
              signal: attemptSignal,
            });
            if (!response.ok) {
              await response.body?.cancel();
              const status = response.status;
              if (status === 404 && id !== undefined) return { kind: 'json', value: undefined };
              if (isChallengeRedirect(response, url)) return { kind: 'challenge', status };
              if (status === 401 || status === 403)
                throw dipError('dip_unauthorized', undefined, { status });
              if (status === 429 || status === 503) {
                const header = response.headers.get('retry-after');
                const seconds =
                  header &&
                  (/^\d+$/.test(header)
                    ? Number(header)
                    : (Date.parse(header) - Date.now()) / 1_000);
                const retryAfter =
                  typeof seconds === 'number' && Number.isFinite(seconds)
                    ? Math.min(5, Math.max(0, Math.ceil(seconds)))
                    : undefined;
                throw dipError(
                  status === 429 ? 'dip_rate_limited' : 'dip_unavailable',
                  undefined,
                  {
                    status,
                    ...(retryAfter !== undefined && { retryAfter }),
                  },
                  status === 429 ? Code.RateLimited : Code.ServiceUnavailable,
                );
              }
              if ([408, 500, 502, 504].includes(status))
                throw dipError('dip_unavailable', undefined, { status });
              if (status === 400 || status === 422)
                throw dipError(
                  'dip_rejected_request',
                  'DIP rejected the request.',
                  { status, route },
                  callerFilters ? Code.InvalidParams : Code.SerializationError,
                );
              throw dipError(
                'dip_invalid_response',
                status >= 300 && status < 400
                  ? 'DIP returned a redirect instead of JSON.'
                  : `DIP returned HTTP ${status} instead of JSON.`,
                { status, route },
              );
            }
            body = await readResponseBytes(response, maxJsonBytes, () =>
              dipError('dip_invalid_response', 'The DIP JSON response exceeded 8 MiB.', {
                route,
              }),
            );
          } catch (error) {
            operationSignal.throwIfAborted();
            if (error instanceof McpError) throw error;
            throw dipError('dip_unavailable', 'DIP could not complete the request.', { route });
          }
          try {
            return { kind: 'json', value: JSON.parse(new TextDecoder().decode(body)) };
          } catch {
            throw dipError('dip_invalid_response', 'DIP did not return valid JSON.', { route });
          }
        },
        { signal, maxWaitMs: 7_000 },
      );

    try {
      return await withRetry(
        async ({ signal }) => {
          const sent = currentClearance();
          const answer = await send(sent, signal);
          if (answer.kind === 'json') return answer.value;
          if (challengeSolverUrl === undefined)
            throw dipError(
              'dip_challenged',
              'DIP answered with its bot challenge, and no challenge solver is configured.',
              { status: answer.status, route },
            );
          /**
           * The solve runs outside the queue: it calls the solver, not DIP, and every challenged
           * request waits on it, so slots held through it would shed queued requests as rate limited.
           */
          const cleared = await obtainClearance(challengeSolverUrl, url, sent, signal);
          const retried = await send(cleared, signal);
          if (retried.kind === 'json') return retried.value;
          throw dipError(
            'dip_challenged',
            'DIP challenged the request again after the challenge solver cleared it.',
            { status: retried.status, route },
          );
        },
        {
          signal: operationSignal,
          operation: 'DIP GET',
          maxRetries: 2,
          baseDelayMs: 500,
          maxDelayMs: 5_000,
          isTransient: (error) => error instanceof McpError && error.data?.retryable === true,
        },
      );
    } catch (error) {
      callerSignal.throwIfAborted();
      if (operationSignal.aborted)
        throw dipError('dip_unavailable', 'The DIP request exceeded its deadline.', { route });
      if (error instanceof McpError && error.code === Code.RateLimited) {
        throw dipError('dip_rate_limited', undefined, {
          ...(typeof error.data?.status === 'number' && { status: error.data.status }),
          ...(typeof error.data?.retryAfter === 'number' && { retryAfter: error.data.retryAfter }),
        });
      }
      throw error;
    }
  }

  return {
    async get(route: DipDetailRoute, id: string, signal: AbortSignal, callerSignal: AbortSignal) {
      const value = await request(route, new URLSearchParams(), signal, callerSignal, id);
      if (value === undefined) return;
      const record = parseDip(recordSchema, value, route);
      if (record.id !== id)
        throw dipError('dip_invalid_response', 'DIP returned a different record than requested.', {
          route,
          recordId: id,
        });
      return record;
    },
    async page(
      route: DipListRoute,
      query: URLSearchParams,
      signal: AbortSignal,
      callerSignal: AbortSignal,
      callerFilters: boolean,
    ) {
      return parseDip(
        pageSchema,
        await request(route, query, signal, callerSignal, undefined, callerFilters),
        route,
      );
    },
  };
}
