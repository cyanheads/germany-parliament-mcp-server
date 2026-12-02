/** src/services/dip/dip-client.ts — bounded, read-only DIP JSON transport. */

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode as Code, McpError } from '@cyanheads/mcp-ts-core/errors';
import { createPacer, withRetry } from '@cyanheads/mcp-ts-core/utils';
import { readResponseBytes } from '../read-response-bytes.js';
import { dipError } from './dip-contract.js';

const origin = 'https://search.dip.bundestag.de/api/v1/';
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

/** Stop accepting queued DIP calls at server shutdown. */
export function disposeDipClient() {
  processPacer?.dispose();
  processPacer = undefined;
}

/** Issue a GET with a credential scoped to the fixed DIP origin. */
export function createDipClient(apiKey: string) {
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
    const url = new URL(id === undefined ? route : `${route}/${id}`, origin);
    url.search = query.toString();
    try {
      return await withRetry(
        ({ signal }) =>
          pacer.run(
            async () => {
              let body: Uint8Array;
              const attemptSignal = AbortSignal.any([operationSignal, AbortSignal.timeout(5_000)]);
              try {
                const response = await fetch(url, {
                  headers: { Authorization: `ApiKey ${apiKey}`, Accept: 'application/json' },
                  redirect: 'manual',
                  signal: attemptSignal,
                });
                if (!response.ok) {
                  await response.body?.cancel();
                  const status = response.status;
                  if (status === 404 && id !== undefined) return;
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
                  throw dipError(
                    'dip_rejected_request',
                    'DIP rejected the request.',
                    { status, route },
                    callerFilters && [400, 422].includes(status)
                      ? Code.InvalidParams
                      : Code.SerializationError,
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
                const value: unknown = JSON.parse(new TextDecoder().decode(body));
                return value;
              } catch {
                throw dipError('dip_invalid_response', 'DIP did not return valid JSON.', { route });
              }
            },
            { ...(signal && { signal }), maxWaitMs: 7_000 },
          ),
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
