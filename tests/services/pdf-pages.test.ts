/** Checks printed-page mapping and extraction against synthetic official-style PDFs. */

import { afterEach, expect, it, vi } from 'vitest';
import { disposePrintedPages, readPrintedPages } from '@/services/pdf/read-printed-pages.js';
import {
  btPaperSecondPage as pageTwo,
  btPaperTitlePage as titlePage,
} from '../helpers/bt-paper.js';
import { useDip } from '../helpers/dip.js';
import { pdfResponse, syntheticPdf } from '../helpers/synthetic-pdf.js';

const fetchPdf = useDip();
afterEach(disposePrintedPages);
const btUrl = 'https://dserver.bundestag.de/btp/20/20208.pdf';
const brUrl = 'https://dserver.bundestag.de/brp/1050.pdf';
const btPaperUrl = 'https://dserver.bundestag.de/btd/20/068/2006875.pdf';
const pdfByteLimit = 16 * 1024 * 1024;

it('retains a paper label for printed page 1 even when the cover carries the same masthead', async () => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(syntheticPdf([titlePage, ['Bill']], { labels: { index: 1, firstPrinted: 1 } })),
  );
  await expect(read(btPaperUrl, 1)).resolves.toEqual({
    status: 'available',
    pages: [{ printedPage: 1, physicalPage: 2, text: 'Bill' }],
  });
});

it.each([1, 2])('reads a Bundestag title page in the printed range 1–%i', async (last) => {
  fetchPdf.mockResolvedValueOnce(pdfResponse(syntheticPdf([titlePage, pageTwo])));
  const first = { printedPage: 1, physicalPage: 1, text: expect.stringContaining('Gesetzentwurf') };
  const second = { printedPage: 2, physicalPage: 2, text: expect.stringContaining('Begruendung') };
  await expect(read(btPaperUrl, 1, last)).resolves.toMatchObject({
    status: 'available',
    pages: last === 1 ? [first] : [first, second],
  });
});

it.each([
  ['unknown cover', [['Cover'], pageTwo], {}],
  [
    'another paper',
    [
      [titlePage[0]!, { text: 'Drucksache 20/7619', x: 420, y: 746 }, ...titlePage.slice(2)],
      pageTwo,
    ],
    {},
  ],
  ['shifted page 2', [titlePage, ['Front matter'], pageTwo], {}],
  ['repeated page 2', [titlePage, pageTwo, pageTwo], {}],
  [
    'page 2 destination at a different index',
    [titlePage, pageTwo, ['Extra']],
    { destinations: { 'P.2': 2 } },
  ],
  [
    'a correct page 2 destination with a contradictory page 2 label',
    [titlePage, pageTwo, ['Extra']],
    { destinations: { 'P.2': 1 }, labels: { index: 2, firstPrinted: 2 } },
  ],
  [
    'a named destination claiming the cover as another printed page',
    [titlePage, pageTwo],
    { destinations: { 'P.7': 0 } },
  ],
  [
    'a numeric destination claiming the second page as another printed page',
    [titlePage, pageTwo],
    { destinations: { 'P.7': 1 }, numericDestinations: true },
  ],
  ['an explicitly labeled cover', [titlePage, pageTwo], { labels: { index: 1, firstPrinted: 2 } }],
  ['substantive unnumbered reverse', [titlePage, ['More text']], {}],
  ['a destination on a single sheet', [titlePage], { destinations: { 'P.7': 0 } }],
] as const)('keeps printed page 1 unmapped with %s', async (_scenario, pages, options) => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf(
        pages.map((page) => [...page]),
        options,
      ),
    ),
  );
  await expect(read(btPaperUrl, 1)).resolves.toEqual({
    status: 'unavailable',
    reason: 'printed_pages_unmapped',
  });
});

const imprint = [
  { text: 'Gesamtherstellung: H. Heenemann GmbH', x: 72, y: 50 },
  { text: 'Vertrieb: Bundesanzeiger Verlag GmbH', x: 72, y: 38 },
  { text: 'ISSN 0722-8333', x: 72, y: 26 },
];

it.each([
  ['body above imprint', ['More text', ...imprint], {}],
  ['numbered reverse', imprint, { destinations: { 'P.2': 1 } }],
  ['unidentified reverse', [], {}],
] as const)('rejects a Bundestag title with %s', async (_name, back, options) => {
  fetchPdf.mockResolvedValueOnce(pdfResponse(syntheticPdf([titlePage, [...back]], options)));
  await expect(read(btPaperUrl, 1)).resolves.toEqual({
    status: 'unavailable',
    reason: 'printed_pages_unmapped',
  });
});

function brPage(header: string) {
  return [{ text: header, x: 65, y: 746 }, 'Begruendung'];
}

const brDecision = 'Bundesrat Drucksache 367/23 (Beschluss)';
const brSecond = brPage('Drucksache 367/23 (Beschluss) - 2 -');
it.each([
  ['wrong publisher', [brPage('Bundestag Drucksache 367/23 (Beschluss)'), brSecond]],
  ['wrong paper', [brPage('Bundesrat Drucksache 367/24 (Beschluss)'), brSecond]],
  ['missing decision', [brPage('Bundesrat Drucksache 367/23'), brSecond]],
  ['wrong series', [brPage(brDecision), brPage('Drucksache 367/23 - 2 -')]],
  ['single sheet', [brPage(brDecision)]],
  ['duplicate header', [brPage(brDecision), brSecond, brSecond]],
] as const)('rejects a Bundesrat title with %s', async (_name, pages) => {
  fetchPdf.mockResolvedValueOnce(pdfResponse(syntheticPdf([...pages])));
  await expect(read('https://dserver.bundestag.de/brd/2023/0367-23B.pdf', 1)).resolves.toEqual({
    status: 'unavailable',
    reason: 'printed_pages_unmapped',
  });
});

it.each([
  ['2023/0367-23B', 'Drucksache 367/23 (Beschluss)', 'Drucksache 367/23 (Beschluss)'],
  ['2024/0092-1-24', 'Drucksache 92/1/24', 'Empfehlungen, 92/1/24'],
  ['2026/0702-26(zu)', 'zu Drucksache 702/26', 'zu Drucksache 702/26'],
  ['2024/0053-24B(zu)', 'zu Drucksache 53/24 (Beschluss)', 'zu Drucksache 53/24 (Beschluss)'],
] as const)('reads a verified Bundesrat title and range for %s', async (path, title, header) => {
  const url = `https://dserver.bundestag.de/brd/${path}.pdf`;
  const pdf = syntheticPdf([
    [{ text: `Bun d esrat ${title}`, x: 65, y: 746 }, 'Antrag'],
    brPage(`${header} -2-`),
  ]);
  fetchPdf.mockImplementation(async () => pdfResponse(pdf));
  const first = { printedPage: 1, physicalPage: 1, text: expect.stringContaining('Antrag') };
  await expect(read(url, 1)).resolves.toMatchObject({ pages: [first] });
  await expect(read(url, 1, 2)).resolves.toMatchObject({
    pages: [
      first,
      { printedPage: 2, physicalPage: 2, text: expect.stringContaining('Begruendung') },
    ],
  });
});

it.each([false, true])('reads a single Bundestag title with imprint %s', async (withImprint) => {
  const pdf = syntheticPdf(withImprint ? [titlePage, imprint] : [titlePage]);
  fetchPdf.mockImplementation(async () => pdfResponse(pdf));
  await expect(read(btPaperUrl, 1)).resolves.toMatchObject({
    pages: [{ printedPage: 1, physicalPage: 1, text: expect.stringContaining('Gesetzentwurf') }],
  });
  const unmapped = { status: 'unavailable', reason: 'printed_pages_unmapped' };
  await expect(read(btPaperUrl, 2)).resolves.toEqual(unmapped);
  await expect(read(btPaperUrl, 1, 2)).resolves.toEqual(unmapped);
});

it('rejects a declared oversized PDF without waiting for its body', async () => {
  const cancel = vi.fn();
  fetchPdf.mockResolvedValueOnce(
    new Response(new ReadableStream({ cancel }), {
      headers: { 'Content-Length': String(pdfByteLimit + 1) },
    }),
  );
  await expect(read(btUrl, 1)).resolves.toEqual({ status: 'unavailable', reason: 'pdf_too_large' });
  expect(cancel).toHaveBeenCalledOnce();
}, 1000);

it('stops streaming when the actual body crosses the limit despite a small header', async () => {
  const cancel = vi.fn();
  fetchPdf.mockResolvedValueOnce(
    new Response(
      new ReadableStream({
        start(stream) {
          stream.enqueue(new Uint8Array(pdfByteLimit));
          stream.enqueue(new Uint8Array(1));
        },
        cancel,
      }),
      { headers: { 'Content-Length': '5' } },
    ),
  );
  await expect(read(btUrl, 1)).resolves.toEqual({ status: 'unavailable', reason: 'pdf_too_large' });
  expect(cancel).toHaveBeenCalledOnce();
}, 1000);

it('bounds the queue, removes cancelled waiters and dispatches the remaining reads in order', async () => {
  const controllers = Array.from({ length: 7 }, () => new AbortController());
  const pending = controllers.map(() => Promise.withResolvers<Response>());
  const urls = controllers.map(
    (_, index) => `https://dserver.bundestag.de/btp/20/2020${index}.pdf`,
  );
  fetchPdf.mockImplementation(async (_url, request) => {
    const signal = request?.signal;
    const response = pending[urls.indexOf(String(_url))]!;
    return new Promise((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
      response.promise.then(resolve, reject);
    });
  });
  const reads = controllers
    .slice(0, 6)
    .map(({ signal }, index) => readPrintedPages(urls[index]!, 1, 1, signal));
  try {
    await expect(read(urls[6]!, 1)).resolves.toEqual({ status: 'unavailable', reason: 'pdf_busy' });
    expect(fetchPdf).toHaveBeenCalledTimes(2);
    controllers[2]?.abort();
    await expect(reads[2]).rejects.toMatchObject({ name: 'AbortError' });
    const replacement = readPrintedPages(urls[6]!, 1, 1, controllers[6]!.signal);
    reads.push(replacement);
    for (const index of [0, 1, 3, 4, 5, 6]) {
      pending[index]?.resolve(new Response(null, { status: 404 }));
      await expect(reads[index === 6 ? reads.length - 1 : index]).resolves.toMatchObject({
        reason: 'pdf_unavailable',
      });
    }
    expect(fetchPdf.mock.calls.map(([url]) => String(url))).toEqual(
      urls.filter((_, index) => index !== 2),
    );
  } finally {
    for (const controller of controllers) controller.abort();
    await Promise.allSettled(reads);
  }
}, 1000);

it('reuses a successful range across PDF fragments and keeps cached pages isolated from mutations', async () => {
  const url = 'https://dserver.bundestag.de/btp/20/20212.pdf';
  const response = () =>
    pdfResponse(syntheticPdf([['First'], ['Second']], { labels: { index: 0, firstPrinted: 1 } }));
  fetchPdf.mockImplementation(async () => response());
  const first = await read(`${url}#page=1`, 1, 2);
  expect(first).toMatchObject({ status: 'available' });
  if (first.status === 'available') first.pages.splice(0, 1);
  await expect(read(`${url}#page=2`, 1, 2)).resolves.toMatchObject({
    pages: [{ text: 'First' }, { text: 'Second' }],
  });
  expect(fetchPdf).toHaveBeenCalledTimes(1);
  await expect(read(url, 2)).resolves.toMatchObject({ pages: [{ text: 'Second' }] });
  expect(fetchPdf).toHaveBeenCalledTimes(2);
});

function read(url: string, first: number, last = first) {
  return readPrintedPages(url, first, last, new AbortController().signal);
}

it('uses Bundestag destinations to skip front matter and return two printed pages in order', async () => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([['Cover'], ['Abschnitt 🗳A'], ['Abschnitt B']], {
        destinations: { 'P.27001': 1, 'P.27002': 2 },
      }),
    ),
  );
  await expect(read(`${btUrl}#page=77`, 27001, 27002)).resolves.toEqual({
    status: 'available',
    pages: [
      { printedPage: 27001, physicalPage: 2, text: 'Abschnitt 🗳A' },
      { printedPage: 27002, physicalPage: 3, text: 'Abschnitt B' },
    ],
  });
  const request = fetchPdf.mock.calls[0];
  expect(String(request?.[0])).toBe(btUrl);
  expect(['manual', 'error']).toContain(request?.[1]?.redirect);
  expect(new Headers(request?.[1]?.headers).has('Authorization')).toBe(false);
});

it('uses numeric printed labels even when they differ from physical indexes', async () => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([['Cover'], ['Page forty'], ['Page forty-one']], {
        labels: { index: 1, firstPrinted: 40 },
      }),
    ),
  );
  await expect(read(btUrl, 41)).resolves.toEqual({
    status: 'available',
    pages: [{ printedPage: 41, physicalPage: 3, text: 'Page forty-one' }],
  });
});

it('accepts explicit numeric labels equal to physical indexes', async () => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(syntheticPdf([['One'], ['Two']], { labels: { index: 0, firstPrinted: 1 } })),
  );
  await expect(read(btUrl, 2)).resolves.toEqual({
    status: 'available',
    pages: [{ printedPage: 2, physicalPage: 2, text: 'Two' }],
  });
});

it('recognizes the Bundesrat running header on odd and even pages', async () => {
  const header = { text: 'Bundesrat – 1050. Sitzung – 20. Dezember 2024', x: 176, y: 746 };
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([
        ['Cover'],
        [header, { text: '469', x: 557, y: 746 }, 'Rede eins'],
        [header, { text: '470*', x: 34, y: 746 }, 'Rede zwei'],
      ]),
    ),
  );
  await expect(read(brUrl, 469, 470)).resolves.toMatchObject({
    status: 'available',
    pages: [
      { printedPage: 469, physicalPage: 2, text: expect.stringContaining('Rede eins') },
      { printedPage: 470, physicalPage: 3, text: expect.stringContaining('Rede zwei') },
    ],
  });
});

it('ignores a number printed on a different line from the Bundesrat header', async () => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([
        [
          { text: 'Bundesrat – 1050. Sitzung – 20. Dezember 2024', x: 176, y: 746 },
          { text: '471', x: 557, y: 721 },
          'Rede',
        ],
      ]),
    ),
  );
  await expect(read(brUrl, 471)).resolves.toEqual({
    status: 'unavailable',
    reason: 'printed_pages_unmapped',
  });
});

it.each([
  [
    'https://dserver.bundestag.de/btd/20/151/2015151.pdf',
    [
      { text: 'Deutscher Bundestag – 20. Wahlperiode', x: 72, y: 746 },
      { text: '– 2 –', x: 293, y: 746 },
      { text: 'Drucksache 20/15151', x: 420, y: 746 },
    ],
  ],
  [
    'https://dserver.bundestag.de/brd/2025/0129-25(neu).pdf',
    [
      { text: '- 2 -', x: 293, y: 746 },
      { text: 'Drucksache 129/25 (neu)', x: 420, y: 746 },
    ],
  ],
])('recognizes the document-specific paper header for %s', async (url, heading) => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([['Front matter'], ['More front matter'], [...heading, 'Begruendung']]),
    ),
  );
  await expect(read(url, 2)).resolves.toMatchObject({
    status: 'available',
    pages: [{ printedPage: 2, physicalPage: 3, text: expect.stringContaining('Begruendung') }],
  });
});

it('rejects a paper header naming a different paper', async () => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([
        [
          { text: 'Drucksache 126/25', x: 72, y: 746 },
          { text: '- 2 -', x: 293, y: 746 },
          'Begruendung',
        ],
      ]),
    ),
  );
  await expect(read('https://dserver.bundestag.de/brd/2025/0129-25(neu).pdf', 2)).resolves.toEqual({
    status: 'unavailable',
    reason: 'printed_pages_unmapped',
  });
});

it.each([
  ['0129-25', 'Drucksache 129/25'],
  ['0367-23B', 'Drucksache 367/23 (Beschluss)'],
  ['0623-24B(neu)', 'Drucksache 623/24 (Beschluss) (neu)'],
  ['0702-26(zu)', 'zu Drucksache 702/26'],
  ['0053-24B(zu)', 'zu Drucksache 53/24 (Beschluss)'],
  ['0092-1-24', 'Empfehlungen, 92/1/24'],
  ['0092-2-24', 'Drucksache 92/2/24'],
  ['0365-1-26(zu)', 'zu Drucksache 365/1/26'],
  ['0628-14(zu)(neu)', 'zu Drucksache 628/14 (neu)'],
  ['0989-04B(zu)(neu)', 'zu Drucksache 989/04 (Beschluss) (neu)'],
  ['0573-23B(2)', 'Drucksache 573/23 (Beschluss) (2)'],
  ['0105-26B(zu2)', 'zu (2) Drucksache 105/26 (Beschluss)'],
  ['0006-17B(2)(zu3)', 'zu (3) Drucksache 6/17 (Beschluss) (2)'],
  ['D612+1+76', 'Drucksache 612/1/76'],
])('maps alternating numbered headers for Bundesrat paper %s', async (filename, reference) => {
  const url = `https://dserver.bundestag.de/brd/2025/${filename}.pdf`;
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([
        ['Front matter'],
        [{ text: `${reference} - 2 -`, x: 65, y: 746 }, 'Zweite Seite'],
        [{ text: `- 3 - ${reference}`, x: 65, y: 746 }, 'Dritte Seite'],
      ]),
    ),
  );
  await expect(read(url, 2, 3)).resolves.toMatchObject({
    status: 'available',
    pages: [
      { printedPage: 2, physicalPage: 2, text: expect.stringContaining('Zweite Seite') },
      { printedPage: 3, physicalPage: 3, text: expect.stringContaining('Dritte Seite') },
    ],
  });
});

it.each([
  ['0092-1-24', 'Drucksache 92/2/24'],
  ['0053-24B(zu)', 'Drucksache 53/24 (Beschluss)'],
  ['0573-23B(2)', 'Drucksache 573/23 (Beschluss) (1)'],
  ['0623-24B(neu)', 'Drucksache 623/24 (Beschluss)'],
])('keeps mismatched Bundesrat identities unmapped for %s', async (filename, wrongReference) => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([[{ text: `${wrongReference} - 2 -`, x: 65, y: 746 }, 'Begruendung']]),
    ),
  );
  await expect(read(`https://dserver.bundestag.de/brd/2024/${filename}.pdf`, 2)).resolves.toEqual({
    status: 'unavailable',
    reason: 'printed_pages_unmapped',
  });
});

it.each([
  ['a label', { labels: { index: 0, firstPrinted: 2 } }],
  ['a destination', { destinations: { 'P.2': 0 } }],
])('rejects a conflicting Bundesrat running header despite %s', async (_source, options) => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([[{ text: 'Drucksache 92/2/24 - 2 -', x: 65, y: 746 }, 'Begruendung']], options),
    ),
  );
  await expect(read('https://dserver.bundestag.de/brd/2024/0092-1-24.pdf', 2)).resolves.toEqual({
    status: 'unavailable',
    reason: 'printed_pages_unmapped',
  });
});

it('reads a complete left column before the right column', async () => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf(
        [
          [
            { text: 'Left one', x: 75, y: 690 },
            { text: 'Right one', x: 330, y: 690 },
            { text: 'Left two', x: 75, y: 670 },
            { text: 'Right two', x: 330, y: 670 },
          ],
        ],
        { destinations: { 'P.27001': 0 } },
      ),
    ),
  );
  await expect(read(btUrl, 27001)).resolves.toEqual({
    status: 'available',
    pages: [
      { printedPage: 27001, physicalPage: 1, text: 'Left one\nLeft two\n\nRight one\nRight two' },
    ],
  });
});

it('fails a partially mapped range without substituting physical page numbers', async () => {
  fetchPdf.mockResolvedValueOnce(
    pdfResponse(
      syntheticPdf([['Cover'], ['Known'], ['Unidentified']], { destinations: { 'P.27001': 1 } }),
    ),
  );
  await expect(read(btUrl, 27001, 27002)).resolves.toEqual({
    status: 'unavailable',
    reason: 'printed_pages_unmapped',
  });
});

it.each([
  'http://dserver.bundestag.de/btp/20/20208.pdf',
  'https://dserver.bundestag.de.example.org/btp/20/20208.pdf',
  'https://dserver.bundestag.de:9443/btp/20/20208.pdf',
  'https://user:password@dserver.bundestag.de/btp/20/20208.pdf',
  'https://dserver.bundestag.de/brd/2024/0001-24(other).pdf',
  'https://dserver.bundestag.de/brd/2024/D0001+2-24.pdf',
])('rejects unsupported URL %s before HTTP', async (url) => {
  await expect(read(url, 1)).resolves.toEqual({
    status: 'unavailable',
    reason: 'unsupported_pdf_url',
  });
  expect(fetchPdf).not.toHaveBeenCalled();
});

it('does not follow a redirect returned by an allowed PDF server', async () => {
  fetchPdf.mockResolvedValueOnce(
    new Response(null, {
      status: 302,
      headers: { Location: 'http://127.0.0.1/redirected.pdf' },
    }),
  );
  await expect(read(btUrl, 1)).resolves.toMatchObject({ status: 'unavailable' });
  expect(fetchPdf).toHaveBeenCalledTimes(1);
});

it.each([
  [new Response('Not a PDF', { status: 200 }), 'pdf_unavailable'],
  [new Response(null, { status: 404 }), 'pdf_unavailable'],
  [
    pdfResponse(syntheticPdf([[]], { labels: { index: 0, firstPrinted: 27 } })),
    'pdf_text_unavailable',
  ],
] as const)('reports unusable PDF text (%s)', async (response, reason) => {
  fetchPdf.mockResolvedValueOnce(response);
  await expect(read(btUrl, 27)).resolves.toEqual({ status: 'unavailable', reason });
});

it('propagates cancellation while HTTP is pending', async () => {
  const controller = new AbortController();
  let requestStarted = () => {};
  const started = new Promise<void>((resolve) => {
    requestStarted = resolve;
  });
  fetchPdf.mockImplementationOnce(async (_url, request) => {
    const signal = request?.signal;
    if (!signal) throw new Error('PDF download requires a cancellation signal');
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      requestStarted();
    });
  });
  const pending = readPrintedPages(btUrl, 1, 1, controller.signal);
  await Promise.race([
    started,
    pending.then(() => {
      throw new Error('PDF lookup settled before the HTTP request started');
    }),
  ]);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
});
