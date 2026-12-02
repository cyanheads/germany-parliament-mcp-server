/** Checks termination and admission cleanup at the PDF parser child process boundary. */

import { fork } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { afterEach, expect, it, vi } from 'vitest';
import { getDocument } from '@/mcp-server/tools/definitions/get-document.tool.js';
import { disposePrintedPages, readPrintedPages } from '@/services/pdf/read-printed-pages.js';
import { date, expectJsonParity, text, updatedAt, useDip } from '../helpers/dip.js';
import { pdfResponse, syntheticPdf } from '../helpers/synthetic-pdf.js';

vi.mock('node:child_process', () => ({ fork: vi.fn() }));

const fetchPdf = useDip();
afterEach(disposePrintedPages);
const url = 'https://dserver.bundestag.de/btp/20/20208.pdf';
const protocol = {
  id: '202',
  titel: 'Plenarsitzung',
  dokumentart: 'Plenarprotokoll',
  dokumentnummer: '20/208',
  herausgeber: 'BT',
  datum: date,
  aktualisiert: updatedAt,
  wahlperiode: 20,
  fundstelle: { pdf_url: url },
};

function readDocument() {
  return runToolContract(getDocument, { kind: 'protocol', documentId: '202', startPage: 1 });
}

it.each(['timeout', 'cancel'] as const)('kills and reaps a parser on %s', async (failure) => {
  vi.useFakeTimers();
  const controller = new AbortController();
  const started = Promise.withResolvers<void>();
  const worker = Object.assign(new EventEmitter(), {
    send: vi.fn(() => {
      started.resolve();
      return true;
    }),
    kill: vi.fn(() => true),
  });
  vi.mocked(fork).mockReturnValueOnce(worker as unknown as ReturnType<typeof fork>);
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(syntheticPdf([['Benign content']], { destinations: { 'P.1': 0 } })),
  );
  if (failure === 'timeout') {
    fetchPdf
      .mockReset()
      .mockResolvedValueOnce(Response.json(protocol))
      .mockResolvedValueOnce(
        pdfResponse(syntheticPdf([['Benign content']], { destinations: { 'P.1': 0 } })),
      );
  }
  const operation =
    failure === 'timeout' ? readDocument() : readPrintedPages(url, 1, 1, controller.signal);
  const outcome = Promise.allSettled([operation]);
  try {
    await Promise.race([
      started.promise,
      outcome.then(() => {
        throw new Error('The parser did not run in an isolated process');
      }),
    ]);
    if (failure === 'cancel') controller.abort();
    else await vi.advanceTimersByTimeAsync(15_000);
    expect(worker.kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
    let settled = false;
    const reaped = outcome.then(() => {
      settled = true;
    });
    await Promise.resolve();
    expect(settled).toBe(false);
    worker.emit('close');
    await reaped;
    if (failure === 'cancel') {
      await expect(operation).rejects.toMatchObject({ name: 'AbortError' });
    } else {
      const result = await operation;
      if (!('content' in result)) throw new Error('Expected a tool response');
      expectJsonParity(result);
      expect(result.structuredContent).toMatchObject({
        textStatus: 'unavailable',
        textUnavailableReason: 'pdf_timed_out',
        document: { citation: { pdfUrl: url } },
        guidance: 'Retry the request, or open the official PDF link.',
      });
    }
  } finally {
    controller.abort();
    worker.emit('close');
    vi.useRealTimers();
  }
});

it('returns matching recovery on both tool surfaces when the PDF wait queue is full', async () => {
  const controllers = Array.from({ length: 6 }, () => new AbortController());
  fetchPdf.mockImplementation(async (request, init) => {
    if (String(request) !== url) return Response.json(protocol);
    const signal = init?.signal;
    return new Promise((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
  });
  const reads = controllers.map(({ signal }) => readPrintedPages(url, 1, 1, signal));
  try {
    const result = await readDocument();
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      textStatus: 'unavailable',
      textUnavailableReason: 'pdf_busy',
      document: { citation: { pdfUrl: url } },
      guidance: 'Retry after the current PDF reads finish, or open the official PDF link.',
    });
    expect(fetchPdf.mock.calls.filter(([request]) => String(request) === url)).toHaveLength(2);
  } finally {
    for (const controller of controllers) controller.abort();
    await Promise.allSettled(reads);
  }
});

it('expires queued reads as busy and holds the active slots until both parsers close', async () => {
  vi.useFakeTimers();
  const workerStarted = Array.from({ length: 2 }, () => Promise.withResolvers<void>());
  const workers = workerStarted.map(({ resolve }) =>
    Object.assign(new EventEmitter(), {
      send: vi.fn(() => {
        resolve();
        return true;
      }),
      kill: vi.fn(() => true),
    }),
  );
  for (const worker of workers) {
    vi.mocked(fork).mockReturnValueOnce(worker as unknown as ReturnType<typeof fork>);
    fetchPdf.mockResolvedValueOnce(new Response('%PDF-'));
  }
  const signal = new AbortController().signal;
  const active = workers.map(() => readPrintedPages(url, 1, 1, signal));
  try {
    await Promise.all(workerStarted.map(({ promise }) => promise));
    const queued = readPrintedPages(url, 2, 2, signal);
    await vi.advanceTimersByTimeAsync(15_000);
    await expect(queued).resolves.toMatchObject({ reason: 'pdf_busy' });
    for (const worker of workers) expect(worker.kill).toHaveBeenCalledExactlyOnceWith('SIGKILL');
    const next = readPrintedPages(url, 3, 3, signal);
    expect(fetchPdf).toHaveBeenCalledTimes(2);
    fetchPdf.mockResolvedValueOnce(new Response(null, { status: 404 }));
    workers[0]?.emit('close');
    await expect(next).resolves.toMatchObject({ reason: 'pdf_unavailable' });
    expect(fetchPdf).toHaveBeenCalledTimes(3);
  } finally {
    for (const worker of workers) worker.emit('close');
    await Promise.allSettled(active);
  }
  for (const read of active) await expect(read).resolves.toMatchObject({ reason: 'pdf_timed_out' });
});

it('charges queue time against the deadline of a dispatched download', async () => {
  vi.useFakeTimers();
  const response = Promise.withResolvers<Response>();
  const blocker = new AbortController();
  const next = new AbortController();
  fetchPdf.mockImplementation((_request, init) => {
    const signal = init?.signal;
    if (!signal) throw new Error('Expected a download signal');
    return new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      if (fetchPdf.mock.calls.length <= 2) response.promise.then(resolve, reject);
    });
  });
  const active = Array.from({ length: 2 }, () => readPrintedPages(url, 1, 1, blocker.signal));
  const queued = readPrintedPages(url, 2, 2, next.signal);
  try {
    expect(fetchPdf).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(14_000);
    response.resolve(new Response(null, { status: 404 }));
    await Promise.all(active);
    expect(fetchPdf).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(queued).resolves.toMatchObject({ reason: 'pdf_timed_out' });
  } finally {
    blocker.abort();
    next.abort();
    await Promise.allSettled([...active, queued]);
  }
});

function respondWithPages(pageText: string) {
  const worker = Object.assign(new EventEmitter(), {
    send: vi.fn(() => {
      worker.emit('message', {
        status: 'available',
        pages: [{ printedPage: 1, physicalPage: 1, text: pageText }],
      });
      worker.emit('close');
      return true;
    }),
    kill: vi.fn(() => true),
  });
  vi.mocked(fork).mockReturnValueOnce(worker as unknown as ReturnType<typeof fork>);
  fetchPdf.mockResolvedValueOnce(new Response('%PDF-'));
}

it('rejects an old revision on both surfaces after the cached range expires', async () => {
  vi.useFakeTimers();
  fetchPdf.mockResolvedValueOnce(Response.json(protocol));
  respondWithPages('Before');
  const first = await readDocument();
  expectJsonParity(first);
  const { textRevision } = getDocument.output.parse(first.structuredContent);
  expect(textRevision).toMatch(/^[a-f0-9]{64}$/);
  const input = {
    kind: 'protocol',
    documentId: '202',
    startPage: 1,
    offsetChars: 1,
    textRevision,
  } as const;

  await vi.advanceTimersByTimeAsync(5 * 60_000 - 1);
  fetchPdf.mockResolvedValueOnce(Response.json(protocol));
  const hit = await runToolContract(getDocument, input);
  expectJsonParity(hit);
  expect(hit.structuredContent).toMatchObject({ pages: [{ text: 'efore' }], textRevision });

  await vi.advanceTimersByTimeAsync(1);
  fetchPdf.mockResolvedValueOnce(Response.json(protocol));
  respondWithPages('After');
  const changed = await runToolContract(getDocument, input);
  expect(changed.isError).toBe(true);
  expect(changed.structuredContent).toMatchObject({ error: { data: { reason: 'text_changed' } } });
  expect(text(changed)).toContain('offsetChars 0');
  expect(fetchPdf.mock.calls.filter(([request]) => String(request) === url)).toHaveLength(2);
});

it('bypasses an oversized cache entry and retries an unavailable extraction', async () => {
  const signal = new AbortController().signal;
  const largeText = 'a'.repeat(4 * 1024 * 1024);
  for (let attempt = 0; attempt < 2; attempt++) {
    respondWithPages(largeText);
    const result = await readPrintedPages(url, 1, 1, signal);
    expect(result.status === 'available' && result.pages[0]?.text.length).toBe(largeText.length);
  }
  fetchPdf.mockResolvedValueOnce(new Response(null, { status: 404 }));
  await expect(readPrintedPages(url, 1, 1, signal)).resolves.toMatchObject({
    reason: 'pdf_unavailable',
  });
  respondWithPages('Recovered');
  await expect(readPrintedPages(url, 1, 1, signal)).resolves.toMatchObject({
    pages: [{ text: 'Recovered' }],
  });
  expect(fetchPdf).toHaveBeenCalledTimes(4);
});

it.each([
  [32, 'Short page'],
  [2, 'a'.repeat(1_500_000)],
] as const)(
  'retains the recently used range when the cache can hold %i entries',
  async (capacity, pageText) => {
    const signal = new AbortController().signal;
    const urls = Array.from(
      { length: capacity + 1 },
      (_, i) => `https://dserver.bundestag.de/btp/20/${20300 + i}.pdf`,
    );
    for (const url of urls.slice(0, capacity)) {
      respondWithPages(pageText);
      await expect(readPrintedPages(url, 1, 1, signal)).resolves.toMatchObject({
        status: 'available',
      });
    }
    await expect(readPrintedPages(urls[0]!, 1, 1, signal)).resolves.toMatchObject({
      status: 'available',
    });
    respondWithPages(pageText);
    await expect(readPrintedPages(urls[capacity]!, 1, 1, signal)).resolves.toMatchObject({
      status: 'available',
    });
    await expect(readPrintedPages(urls[0]!, 1, 1, signal)).resolves.toMatchObject({
      status: 'available',
    });
    respondWithPages('Evicted');
    await expect(readPrintedPages(urls[1]!, 1, 1, signal)).resolves.toMatchObject({
      pages: [{ text: 'Evicted' }],
    });
    expect(fetchPdf).toHaveBeenCalledTimes(capacity + 2);
  },
);
