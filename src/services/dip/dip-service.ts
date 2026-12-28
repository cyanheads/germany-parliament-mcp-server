/** src/services/dip/dip-service.ts — validated DIP lookups and resumable list traversal. */

import { Buffer } from 'node:buffer';
import { type Context, z } from '@cyanheads/mcp-ts-core';
import { McpError } from '@cyanheads/mcp-ts-core/errors';
import { getServerConfig, type ServerConfig } from '../../config/server-config.js';
import {
  createDipClient,
  type DipDetailRoute,
  type DipListRoute,
  type DipRecord,
  dipId,
  disposeDipClient,
  parseDip,
} from './dip-client.js';
import { dipError, limitNotice, maxPageRows } from './dip-contract.js';
import { dipQuery, normalizeDipId } from './dip-query.js';
import { personPhrases } from './person-phrases.js';

const deadlineMs = 24_000;
const scanBudgetMs = 16_000;
const checkpointTtlMs = 15 * 60_000;
const maxCheckpoints = 256;
const maxCheckpointBytes = 24 * 1024 * 1024;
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
  countNotice?: string;
  items: T[];
  limitNotice?: string;
  matchedSoFar: number;
  nextCursor?: string;
  proceedingFound?: boolean;
  resolvedName?: string;
  returnedCount: number;
  totalCount?: number;
}

interface Scan {
  cursor?: string;
  done: boolean;
  firstCount?: number;
  index: number;
  latestCount?: number;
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
  countNotice?: string;
  join?: Join;
  matched: number;
  resolvedName?: string;
  scan: Scan;
}

interface Checkpoint {
  binding: string;
  expiresAt: number;
  progress: Progress;
  sizeBytes: number;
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
  private checkpointBytes = 0;

  constructor(config: ServerConfig) {
    this.client = createDipClient(config);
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

  /** Scan to completion or to the second distinct match, under one deadline. */
  async findDistinctMatches<T extends { id: string }>(
    options: Pick<ListOptions<T>, 'route' | 'schema' | 'filters'> & { match: (item: T) => boolean },
    { signal: callerSignal }: Pick<Context, 'signal'>,
  ): Promise<[] | [T] | [T, T]> {
    const { route, schema, filters, match } = options;
    const { params, callerFilters } = dipQuery(route, filters);
    const deadline = performance.now() + deadlineMs;
    const signal = AbortSignal.any([callerSignal, AbortSignal.timeout(deadlineMs)]);
    let candidate: T | undefined;
    let cursor: string | undefined;
    try {
      for (;;) {
        signal.throwIfAborted();
        const page = await this.client.page(
          route,
          params,
          signal,
          callerSignal,
          cursor === undefined && callerFilters,
        );
        signal.throwIfAborted();
        for (const raw of page.documents) {
          const item = parseDip(schema, raw, route);
          if (!match(item)) continue;
          if (candidate && candidate.id !== item.id) return [candidate, item];
          candidate = item;
        }
        // Two distinct matches settle ambiguity at any time; the deadline bounds proving uniqueness.
        if (performance.now() >= deadline) throw dipError('document_lookup_incomplete');
        if (page.cursor === cursor) return candidate ? [candidate] : [];
        cursor = page.cursor;
        params.set('cursor', cursor);
      }
    } catch (error) {
      callerSignal.throwIfAborted();
      if (signal.aborted) throw dipError('document_lookup_incomplete');
      throw error;
    }
  }

  /** Page DIP records, optionally applying a local predicate or traversing a proceeding's positions. */
  async list<T>(
    options: ListOptions<T>,
    ctx: Pick<Context, 'signal' | 'tenantId' | 'auth' | 'log'>,
  ): Promise<ListResult<T>> {
    const { tool, route, schema, filters, match } = options;
    const limit = Math.min(options.limit ?? 20, maxPageRows);
    const notice = limitNotice(options.limit, 'rows');
    const cursor = options.cursor?.trim() || undefined;
    const query = dipQuery(route, filters);
    const rawName = filters.name ?? filters.personName;
    const phrases = typeof rawName === 'string' ? personPhrases(rawName, maxPagesPerCall) : [];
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
      phrases.length,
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

    /**
     * Resolve against people alone before applying any filters. Keep the original phrase
     * on a complete miss, and reuse the selected page for a name-only person search.
     */
    let firstPage: Awaited<ReturnType<typeof this.client.page>> | undefined;
    let nameFailure: McpError | undefined;
    if (phrases.length > 1 && !cursor) {
      const primary = route === 'person' && query.params.size === 1;
      const probeSignal = primary
        ? signal
        : AbortSignal.any([signal, AbortSignal.timeout(deadlineMs - scanBudgetMs)]);
      try {
        for (const phrase of phrases) {
          const probe = dipQuery('person', { name: phrase });
          const page = await this.client.page(
            'person',
            probe.params,
            probeSignal,
            ctx.signal,
            true,
          );
          ctx.signal.throwIfAborted();
          const found = page.numFound > 0 || page.documents.length > 0;
          if (primary && (!firstPage || found)) firstPage = page;
          if (found) {
            progress.resolvedName = phrase;
            break;
          }
        }
      } catch (error) {
        ctx.signal.throwIfAborted();
        if (primary || signal.aborted || !(error instanceof McpError)) throw error;
        // An exact hit still answers the question. A miss cannot establish whether a shorter name would match.
        nameFailure = error;
      }
    }
    const resolvedName = progress.resolvedName ?? phrases[0];
    if (resolvedName) query.params.set('f.person', resolvedName);

    if (joining && cursor === undefined) {
      const proceeding = await this.client.get('vorgang', proceedingId, signal, ctx.signal);
      if (!proceeding)
        return {
          ...notice,
          items,
          returnedCount: 0,
          matchedSoFar: 0,
          totalCount: 0,
          proceedingFound: false,
          ...(resolvedName && { resolvedName }),
        };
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
      pages < maxPagesPerCall && (pages === 0 || performance.now() - started < scanBudgetMs);
    const load = async (
      scan: Scan,
      endpoint: DipListRoute,
      params: URLSearchParams,
      callerFilters: boolean,
    ) => {
      const searchParams = new URLSearchParams(params);
      if (scan.cursor !== undefined) searchParams.set('cursor', scan.cursor);
      const page =
        firstPage ??
        (await this.client.page(endpoint, searchParams, signal, ctx.signal, callerFilters));
      firstPage = undefined;
      pages++;
      // Each join batch has its own query, but a change affects totals for the entire walk.
      scan.firstCount ??= page.numFound;
      if (scan.latestCount !== undefined && scan.latestCount !== page.numFound) {
        ctx.log.warning('DIP result count changed during pagination.', {
          endpoint,
          previousCount: scan.latestCount,
          latestCount: page.numFound,
        });
        progress.countNotice = `DIP reported different counts for the ${endpoint} query (first ${scan.firstCount}, latest ${page.numFound}). Totals are unavailable. Follow nextCursor while present.`;
      }
      scan.latestCount = page.numFound;
      // Native rows count one-for-one. Keep consuming this page even after its source is exhausted.
      scan.done =
        scan.cursor === page.cursor ||
        (!joining &&
          !match &&
          !progress.countNotice &&
          progress.matched + page.documents.length === page.numFound);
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
    if (nameFailure && !items.length) throw nameFailure;
    const result: ListResult<T> = {
      ...notice,
      items,
      returnedCount: items.length,
      matchedSoFar: progress.matched,
      ...(!complete && { nextCursor: this.checkpoint(binding, progress) }),
      ...(joining && { proceedingFound: true }),
      ...(resolvedName && { resolvedName }),
    };
    if (progress.countNotice) return { ...result, countNotice: progress.countNotice };
    const candidates = joining ? undefined : progress.scan.firstCount;
    const totalCount = match || joining ? (complete ? progress.matched : undefined) : candidates;
    return {
      ...result,
      ...(totalCount !== undefined && { totalCount }),
      ...(match &&
        candidates !== undefined && {
          candidateCount: candidates,
          candidateCountScope: 'DIP endpoint results',
        }),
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
    const scans = [progress.scan, progress.join?.positions, progress.join?.batch?.scan];
    for (const scan of scans) {
      if (!scan || scan.index === 0) continue;
      scan.rows = scan.rows.slice(scan.index);
      scan.index = 0;
    }
    let sizeBytes: number;
    try {
      const state = JSON.stringify([binding, progress], (_key, value: unknown) =>
        value instanceof Set ? [...value] : value,
      );
      sizeBytes = Buffer.byteLength(state);
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      throw dipError('continuation_too_large');
    }
    if (sizeBytes > maxCheckpointBytes) throw dipError('continuation_too_large');
    const now = Date.now();
    for (const [cursor, checkpoint] of this.checkpoints) {
      if (
        checkpoint.expiresAt > now &&
        this.checkpoints.size < maxCheckpoints &&
        this.checkpointBytes + sizeBytes <= maxCheckpointBytes
      )
        break;
      this.checkpoints.delete(cursor);
      this.checkpointBytes -= checkpoint.sizeBytes;
    }
    const cursor = crypto.randomUUID();
    this.checkpoints.set(cursor, {
      binding,
      sizeBytes,
      progress,
      expiresAt: now + checkpointTtlMs,
    });
    this.checkpointBytes += sizeBytes;
    return cursor;
  }
}

let service: DipService | undefined;

/** Validate the API key and solver URL and initialize the service during application setup. */
export function initDipService(): void {
  service = new DipService(getServerConfig());
}

/** Obtain the single service initialized by application setup. */
export function getDipService(): DipService {
  if (!service) throw new Error('DIP service must be initialized during application setup.');
  return service;
}

/** Dispose the process-wide DIP request queue and challenge clearance during application teardown. */
export function disposeDipService(): void {
  service = undefined;
  disposeDipClient();
}
