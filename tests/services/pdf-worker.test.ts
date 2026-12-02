/** Checks termination and admission cleanup at the PDF parser child process boundary. */

import { fork } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { expect, it, vi } from 'vitest';
import { getDocument } from '@/mcp-server/tools/definitions/get-document.tool.js';
import { readPrintedPages } from '@/services/pdf/read-printed-pages.js';
import { date, expectJsonParity, updatedAt, useDip } from '../helpers/dip.js';
import { pdfResponse, syntheticPdf } from '../helpers/synthetic-pdf.js';

vi.mock('node:child_process', () => ({ fork: vi.fn() }));

const fetchPdf = useDip();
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

it('returns matching recovery on both tool surfaces when all PDF slots are occupied', async () => {
  const controllers = Array.from({ length: 2 }, () => new AbortController());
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
