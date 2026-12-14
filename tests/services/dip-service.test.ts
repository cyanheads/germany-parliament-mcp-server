/** tests/services/dip-service.test.ts — fixed-origin transport, parsing, and HTTP retry behavior. */

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode as Code, McpError } from '@cyanheads/mcp-ts-core/errors';
import { createMockContext } from '@cyanheads/mcp-ts-core/testing';
import { expect, it, vi } from 'vitest';
import { getDipService } from '@/services/dip/dip-service.js';
import { page, useDip } from '../helpers/dip.js';

const fetchDip = useDip();
const record = z.object({ id: z.string(), titel: z.string() });

it('keeps a large decimal ID intact and sends the key only in the fixed-origin request header', async () => {
  const data = { id: '17000000000000000001', titel: 'Antrag' };
  fetchDip.mockResolvedValueOnce(Response.json(data));
  await expect(
    getDipService().get('vorgang', ` 000${data.id} `, record, createMockContext()),
  ).resolves.toEqual(data);
  const request = fetchDip.mock.calls[0];
  expect(request?.[0].href).toBe(
    'https://search.dip.bundestag.de/api/v1/vorgang/17000000000000000001',
  );
  expect(request?.[1]).toMatchObject({
    headers: { Authorization: 'ApiKey fixture-key', Accept: 'application/json' },
    redirect: 'manual',
  });
});

it('treats by-ID 404 as a miss and rejects unsafe IDs before network I/O', async () => {
  fetchDip.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await expect(
    getDipService().get('vorgang', '11', record, createMockContext()),
  ).resolves.toBeUndefined();
  await expect(
    getDipService().get('vorgang', '../11', record, createMockContext()),
  ).rejects.toMatchObject({
    code: Code.InvalidParams,
    data: { reason: 'invalid_reference' },
  });
  expect(fetchDip).toHaveBeenCalledTimes(1);
});

it.each([
  ['different id', () => Response.json({ id: '12', titel: 'Antrag' })],
  ['malformed record', () => Response.json({ id: '11', titel: ['not a string'] })],
  ['malformed JSON', () => new Response('{unterminated')],
] as const)('rejects %s without retrying or echoing source values', async (_label, response) => {
  fetchDip.mockResolvedValueOnce(response());
  await expect(
    getDipService().get('vorgang', '11', record, createMockContext()),
  ).rejects.toMatchObject({
    code: Code.SerializationError,
    data: { reason: 'dip_invalid_response', route: 'vorgang' },
  });
  expect(fetchDip).toHaveBeenCalledTimes(1);
});

/** The rejection a DIP read settles with, flattened to what an error envelope can carry. */
async function failure(read: Promise<unknown>) {
  const error = await read.then(
    () => expect.unreachable('The DIP read resolved.'),
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(McpError);
  const { code, message, data } = error as McpError;
  return { code, message, data, serialized: JSON.stringify({ message, data }) };
}

it('does not follow a redirect away from DIP and reports it as an invalid response', async () => {
  fetchDip.mockResolvedValueOnce(
    new Response(null, {
      status: 302,
      headers: { location: 'https://fixture.invalid/redirect-target-token' },
    }),
  );
  const error = await failure(getDipService().get('vorgang', '11', record, createMockContext()));
  expect(error).toMatchObject({
    code: Code.SerializationError,
    message: expect.stringMatching(/redirect/i),
    data: { reason: 'dip_invalid_response', status: 302 },
  });
  expect(error.serialized).not.toContain('redirect-target-token');
  expect(fetchDip).toHaveBeenCalledTimes(1);
  expect(fetchDip.mock.calls[0]?.[1]?.redirect).toBe('manual');
});

it.each([405, 406, 410])('reports an unexpected HTTP %i as an invalid response', async (status) => {
  fetchDip.mockResolvedValueOnce(new Response('private upstream body', { status }));
  const error = await failure(getDipService().get('vorgang', '11', record, createMockContext()));
  expect(error).toMatchObject({
    code: Code.SerializationError,
    data: { reason: 'dip_invalid_response', status },
  });
  expect(error.serialized).not.toContain('private upstream body');
  expect(fetchDip).toHaveBeenCalledTimes(1);
});

it('names the bot challenge when DIP challenges a request and no solver is configured', async () => {
  fetchDip.mockResolvedValueOnce(
    new Response(null, {
      status: 303,
      headers: {
        location:
          'https://search.dip.bundestag.de/.enodia/challenge?redirect=%2Fapi%2Fv1%2Fvorgang%2F11',
      },
    }),
  );
  const error = await failure(getDipService().get('vorgang', '11', record, createMockContext()));
  expect(error).toMatchObject({
    code: Code.ServiceUnavailable,
    message: expect.stringContaining('bot challenge'),
    data: { reason: 'dip_challenged', status: 303 },
  });
  expect(error.serialized).not.toContain('enodia');
  expect(fetchDip).toHaveBeenCalledTimes(1);
  expect(fetchDip.mock.calls[0]?.[1]?.redirect).toBe('manual');
});

it('retries a failed response-body read and returns the next complete record', async () => {
  vi.useFakeTimers();
  const data = { id: '11', titel: 'Antrag' };
  const interrupted = new ReadableStream({
    start(controller) {
      controller.error(new Error('network closed during the body read'));
    },
  });
  fetchDip
    .mockResolvedValueOnce(new Response(interrupted))
    .mockResolvedValueOnce(Response.json(data));
  const promise = getDipService().get('vorgang', '11', record, createMockContext());
  await vi.runAllTimersAsync();
  await expect(promise).resolves.toEqual(data);
  expect(fetchDip).toHaveBeenCalledTimes(2);
});

it('accepts a complete UTF-8 response at the byte limit', async () => {
  const data = { id: '11', titel: 'Antrag 🗳' };
  const json = new TextEncoder().encode(JSON.stringify(data));
  const emojiStart = json.indexOf(0xf0);
  const padding = new Uint8Array(8_388_608 - json.byteLength).fill(0x20);
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(json.subarray(0, emojiStart + 1));
      controller.enqueue(json.subarray(emojiStart + 1));
      controller.enqueue(padding);
      controller.close();
    },
  });
  fetchDip.mockResolvedValueOnce(new Response(stream));
  await expect(getDipService().get('vorgang', '11', record, createMockContext())).resolves.toEqual(
    data,
  );
  expect(fetchDip).toHaveBeenCalledTimes(1);
});

it('applies the eight-request limit across concurrent service reads', async () => {
  const release = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  let active = 0;
  let peak = 0;
  fetchDip.mockImplementation(async (url) => {
    active++;
    peak = Math.max(peak, active);
    if (active === 8) started.resolve();
    await release.promise;
    active--;
    return Response.json({ id: url.pathname.split('/').at(-1), titel: 'Antrag' });
  });
  const pending = [1, 2, 3, 4, 5, 6, 7, 8, 9].map((id) =>
    getDipService().get('vorgang', String(id), record, createMockContext()),
  );
  try {
    await started.promise;
    expect(fetchDip).toHaveBeenCalledTimes(8);
  } finally {
    release.resolve();
  }
  expect((await Promise.all(pending)).map((value) => value?.id)).toEqual([
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
    '8',
    '9',
  ]);
  expect(peak).toBe(8);
  expect(fetchDip).toHaveBeenCalledTimes(9);
});

it('logs only transitions of a query count and excludes user and upstream inputs', async () => {
  const context = createMockContext();
  const log = vi.spyOn(context.log, 'warning');
  fetchDip
    .mockResolvedValueOnce(page([{ id: '1', titel: 'Antrag' }], 'private-a', 2))
    .mockResolvedValueOnce(page([{ id: '2', titel: 'Antrag' }], 'private-b', 3))
    .mockResolvedValueOnce(page([], 'private-c', 3))
    .mockResolvedValueOnce(page([], 'private-c', 2));
  const options = {
    tool: 'bundestag_search_proceedings',
    route: 'vorgang',
    schema: record,
    filters: { title: 'private query' },
  } as const;
  const first = await getDipService().list({ ...options, limit: 2 }, context);
  await getDipService().list({ ...options, cursor: first.nextCursor }, context);
  expect(log.mock.calls).toEqual([
    [expect.any(String), { endpoint: 'vorgang', previousCount: 2, latestCount: 3 }],
    [expect.any(String), { endpoint: 'vorgang', previousCount: 3, latestCount: 2 }],
  ]);
  expect(JSON.stringify(log.mock.calls)).not.toMatch(/private|fixture-key|Antrag/);
});

it('splits a source position page into bounded document queries and resumes the final batch', async () => {
  const ids = Array.from({ length: 100 }, (_, index) => `17000000000000000${100 + index}`);
  const positions = ids.map((id, index) => ({
    id: String(index + 1),
    vorgang_id: '77',
    dokumentart: 'Drucksache',
    fundstelle: { id },
  }));
  const documentRequests: URL[] = [];
  fetchDip.mockImplementation(async (url) => {
    switch (url.pathname) {
      case '/api/v1/vorgang/77':
        return Response.json({ id: '77' });
      case '/api/v1/vorgangsposition':
        return page(url.searchParams.has('cursor') ? [] : positions, 'last-position', 100);
      case '/api/v1/drucksache': {
        documentRequests.push(url);
        const batchIds = url.searchParams.getAll('f.id');
        return page(
          url.searchParams.has('cursor') ? [] : batchIds.map((id) => ({ id, titel: 'Drucksache' })),
          'last-document',
          batchIds.length,
        );
      }
      default:
        return new Response(null, { status: 418 });
    }
  });
  const service = getDipService();
  const options = {
    tool: 'bundestag_search_documents',
    route: 'drucksache',
    schema: record,
    filters: { chamber: 'BT' },
    join: { proceedingId: '77' },
    limit: 100,
  } as const;
  const context = createMockContext();
  const first = await service.list(options, context);
  expect(first.items.map(({ id }) => id)).toEqual(ids);
  expect(first).toMatchObject({
    returnedCount: 100,
    matchedSoFar: 100,
    nextCursor: expect.any(String),
  });
  expect(first.totalCount).toBeUndefined();
  expect(first).not.toHaveProperty('countNotice');
  const last = await service.list({ ...options, cursor: first.nextCursor }, context);
  expect(last).toMatchObject({ items: [], returnedCount: 0, matchedSoFar: 100, totalCount: 100 });
  expect(last.nextCursor).toBeUndefined();
  expect(last).not.toHaveProperty('countNotice');
  const firstRequests = documentRequests.filter((url) => !url.searchParams.has('cursor'));
  expect(firstRequests.length).toBeGreaterThan(1);
  const batchSizes = firstRequests.map((url) => url.searchParams.getAll('f.id').length);
  expect(new Set(batchSizes).size).toBeGreaterThan(1);
  expect(firstRequests.flatMap((url) => url.searchParams.getAll('f.id'))).toEqual(ids);
  for (const url of firstRequests) {
    expect(url.searchParams.get('f.zuordnung')).toBe('BT');
    expect(url.searchParams.toString().length).toBeLessThanOrEqual(1500);
  }
});
