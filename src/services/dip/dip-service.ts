/** src/services/dip/dip-service.ts — validated DIP lookups and resumable list traversal. */

import { type Context, z } from '@cyanheads/mcp-ts-core';
import { getServerConfig } from '../../config/server-config.js';
import {
  createDipClient,
  type DipDetailRoute,
  type DipListRoute,
  type DipRecord,
  dipId,
  disposeDipClient,
  parseDip,
} from './dip-client.js';
import { dipError } from './dip-contract.js';
import { dipQuery, normalizeDipId } from './dip-query.js';

const deadlineMs = 24_000;
const checkpointTtlMs = 15 * 60_000;
const maxCheckpoints = 256;
const maxPagesPerCall = 8;
const joinQueryChars = 1_500;
const joinRoutes = new Set<DipListRoute>(['drucksache', 'plenarprotokoll', 'aktivitaet']);

const positionSchema = z.object({
  id: dipId,
  vorgang_id: dipId.optional(),
  dokumentart: z.string().nullish(),
  fundstelle: z.object({ id: dipId.nullish(), dokumentart: z.string().nullish() }).nullish(),
});

interface ListOptions<T> {
  cursor?: string | undefined;
  filters: Readonly<Record<string, string | number | undefined>>;
  join?: { proceedingId: string } | undefined;
  limit?: number | undefined;
  match?: ((item: T) => boolean) | undefined;
  route: DipListRoute;
  schema: z.ZodType<T>;
  selector?: Readonly<Record<string, string | number | undefined>>;
  tool: string;
}

interface ListResult<T> {
  candidateCount?: number;
  candidateCountScope?: 'DIP endpoint results';
  items: T[];
  matchedSoFar: number;
  nextCursor?: string;
  proceedingFound?: boolean;
  returnedCount: number;
  totalCount?: number;
}

interface Scan {
  count?: number;
  cursor?: string;
  done: boolean;
  index: number;
  rows: DipRecord[];
}

interface Batch {
  ids: Set<string>;
  scan: Scan;
}

interface Join {
  batch?: Batch;
  emitted: Set<string>;
  positions: Scan;
  queried: Set<string>;
}

interface Progress {
  join?: Join;
  matched: number;
  scan: Scan;
}

interface Checkpoint {
  binding: string;
  expiresAt: number;
  progress: Progress;
}

function newScan(): Scan {
  return { rows: [], index: 0, done: false };
}

function exhausted(scan: Scan): boolean {
  return scan.done && scan.index === scan.rows.length;
}

function batchIds(
  join: Join,
  query: URLSearchParams,
  key: string,
  route: DipListRoute,
  proceedingId: string,
): Set<string> {
  const ids = new Set<string>();
  let queryLength = query.toString().length;
  for (; join.positions.index < join.positions.rows.length; join.positions.index++) {
    const position = parseDip(
      positionSchema,
      join.positions.rows[join.positions.index],
      'vorgangsposition',
    );
    if (position.vorgang_id !== undefined && position.vorgang_id !== proceedingId) {
      throw dipError('dip_invalid_response', 'DIP returned a position for a different proceeding.');
    }
    const citation = position.fundstelle;
    const kind = citation?.dokumentart ?? position.dokumentart;
    if (
      citation?.dokumentart &&
      position.dokumentart &&
      citation.dokumentart !== position.dokumentart
    ) {
      throw dipError(
        'dip_invalid_response',
        'DIP returned inconsistent document kinds for a position.',
      );
    }
    const wanted = route === 'drucksache' ? 'Drucksache' : 'Plenarprotokoll';
    const id = route === 'aktivitaet' ? position.id : kind === wanted ? citation?.id : undefined;
    if (id == null || join.queried.has(id)) continue;
    const addedLength = key.length + id.length + 2;
    if (ids.size && queryLength + addedLength > joinQueryChars) break;
    queryLength += addedLength;
    ids.add(id);
    join.queried.add(id);
  }
  return ids;
}

class DipService {
  private readonly client: ReturnType<typeof createDipClient>;
  private readonly checkpoints = new Map<string, Checkpoint>();

  constructor(apiKey: string) {
    this.client = createDipClient(apiKey);
  }

  /** Resolve one DIP ID in the requested entity collection, or return undefined for a 404. */
  async get<T>(
    route: DipDetailRoute,
    id: string,
    schema: z.ZodType<T>,
    ctx: Pick<Context, 'signal'>,
  ): Promise<T | undefined> {
    const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(deadlineMs)]);
    const record = await this.client.get(route, normalizeDipId(id), signal, ctx.signal);
    return record === undefined ? undefined : parseDip(schema, record, route);
  }

  /** Page DIP records, optionally applying a local predicate or traversing a proceeding's positions. */
  async list<T>(
    options: ListOptions<T>,
    ctx: Pick<Context, 'signal' | 'tenantId' | 'auth'>,
  ): Promise<ListResult<T>> {
    const { tool, route, schema, filters, limit = 20, match } = options;
    const cursor = options.cursor?.trim() || undefined;
    const query = dipQuery(route, filters);
    const proceedingId = options.join && normalizeDipId(options.join.proceedingId);
    if (proceedingId !== undefined && !joinRoutes.has(route))
      throw new Error(`Unsupported DIP join route: ${route}`);
    const owner = ctx.auth
      ? [ctx.tenantId, ctx.auth.tenantId, ctx.auth.sub, ctx.auth.clientId]
      : null;
    const binding = JSON.stringify([
      tool,
      route,
      query.binding,
      options.selector,
      proceedingId,
      owner,
      Boolean(match),
    ]);
    const joining = proceedingId !== undefined;
    const progress = this.resume(cursor, binding, joining);
    const signal = AbortSignal.any([ctx.signal, AbortSignal.timeout(deadlineMs)]);
    const started = performance.now();
    const items: T[] = [];
    let pages = 0;

    if (joining && cursor === undefined) {
      const proceeding = await this.client.get('vorgang', proceedingId, signal, ctx.signal);
      if (!proceeding)
        return { items, returnedCount: 0, matchedSoFar: 0, totalCount: 0, proceedingFound: false };
    }

    function consume(scan: Scan, ids?: Set<string>, emitted?: Set<string>) {
      while (scan.index < scan.rows.length && items.length < limit) {
        const raw = scan.rows[scan.index];
        if (!raw) throw new Error('Unconsumed DIP row is missing.');
        scan.index++;
        if (ids && route !== 'aktivitaet' && !ids.has(raw.id)) {
          throw dipError(
            'dip_invalid_response',
            'DIP returned a document outside the requested ID batch.',
            { route },
          );
        }
        const item = parseDip(schema, raw, route);
        if ((match && !match(item)) || emitted?.has(raw.id)) continue;
        emitted?.add(raw.id);
        items.push(item);
        progress.matched++;
      }
    }

    const canFetch = () =>
      pages < maxPagesPerCall && (pages === 0 || performance.now() - started < 16_000);
    const load = async (
      scan: Scan,
      endpoint: DipListRoute,
      params: URLSearchParams,
      callerFilters: boolean,
    ) => {
      const searchParams = new URLSearchParams(params);
      if (scan.cursor !== undefined) searchParams.set('cursor', scan.cursor);
      const page = await this.client.page(
        endpoint,
        searchParams,
        signal,
        ctx.signal,
        callerFilters,
      );
      pages++;
      scan.count ??= page.numFound;
      scan.done = scan.cursor === page.cursor;
      scan.cursor = page.cursor;
      scan.rows = page.documents;
      scan.index = 0;
    };

    let complete: boolean;
    const join = progress.join;
    if (join && proceedingId !== undefined) {
      const positionQuery = new URLSearchParams({ 'f.vorgang': proceedingId });
      const key = route === 'aktivitaet' ? 'f.vorgangsposition_id' : 'f.id';
      while (items.length < limit) {
        const batch = join.batch;
        if (batch) {
          consume(batch.scan, batch.ids, join.emitted);
          if (exhausted(batch.scan)) {
            delete join.batch;
            continue;
          }
          if (items.length >= limit || !canFetch()) break;
          const params = new URLSearchParams(query.params);
          for (const id of batch.ids) params.append(key, id);
          await load(
            batch.scan,
            route,
            params,
            batch.scan.cursor === undefined && query.callerFilters,
          );
        } else if (join.positions.index < join.positions.rows.length) {
          const ids = batchIds(join, query.params, key, route, proceedingId);
          if (ids.size) join.batch = { ids, scan: newScan() };
        } else {
          if (exhausted(join.positions) || !canFetch()) break;
          await load(join.positions, 'vorgangsposition', positionQuery, false);
        }
      }
      complete = join.batch === undefined && exhausted(join.positions);
    } else {
      const scan = progress.scan;
      while (items.length < limit && !exhausted(scan)) {
        consume(scan);
        if (items.length >= limit || exhausted(scan) || !canFetch()) break;
        await load(scan, route, query.params, scan.cursor === undefined && query.callerFilters);
      }
      complete = exhausted(scan);
    }

    ctx.signal.throwIfAborted();
    const candidates = joining ? undefined : progress.scan.count;
    const totalCount = match || joining ? (complete ? progress.matched : undefined) : candidates;
    return {
      items,
      returnedCount: items.length,
      matchedSoFar: progress.matched,
      ...(totalCount !== undefined && { totalCount }),
      ...(!complete && { nextCursor: this.checkpoint(binding, progress) }),
      ...(match &&
        candidates !== undefined && {
          candidateCount: candidates,
          candidateCountScope: 'DIP endpoint results',
        }),
      ...(joining && { proceedingFound: true }),
    };
  }

  private resume(cursor: string | undefined, binding: string, joining: boolean): Progress {
    if (cursor === undefined) {
      return {
        scan: newScan(),
        matched: 0,
        ...(joining && {
          join: { positions: newScan(), queried: new Set<string>(), emitted: new Set<string>() },
        }),
      };
    }
    const checkpoint = this.checkpoints.get(cursor);
    if (!checkpoint || checkpoint.expiresAt <= Date.now() || checkpoint.binding !== binding)
      throw dipError('invalid_cursor');
    return structuredClone(checkpoint.progress);
  }

  private checkpoint(binding: string, progress: Progress): string {
    const now = Date.now();
    for (const [cursor, checkpoint] of this.checkpoints) {
      if (checkpoint.expiresAt > now && this.checkpoints.size < maxCheckpoints) break;
      this.checkpoints.delete(cursor);
    }
    const cursor = crypto.randomUUID();
    this.checkpoints.set(cursor, { binding, progress, expiresAt: now + checkpointTtlMs });
    return cursor;
  }
}

let service: DipService | undefined;

/** Validate the API key and initialize the service during application setup. */
export function initDipService(): void {
  service = new DipService(getServerConfig().apiKey);
}

/** Obtain the single service initialized by application setup. */
export function getDipService(): DipService {
  if (!service) throw new Error('DIP service must be initialized during application setup.');
  return service;
}

/** Dispose the process-wide DIP request queue during application teardown. */
export function disposeDipService(): void {
  service = undefined;
  disposeDipClient();
}
