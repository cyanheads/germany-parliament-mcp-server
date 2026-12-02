/** src/services/pdf/pdf-parser-worker.ts — Isolate official PDF decoding in a disposable process. */

import { getResolvedPDFJS } from 'unpdf';
import type { PdfDocument } from './protocol-page-layout.js';
import type { PrintedPagesResult } from './read-printed-pages.js';

// Source runs load TypeScript directly. Packages ship the compiled sibling JavaScript.
const layoutPath = new URL(
  import.meta.url.endsWith('.ts') ? './protocol-page-layout.ts' : './protocol-page-layout.js',
  import.meta.url,
);
const { pageText, printedHeading, readPageLayout }: typeof import('./protocol-page-layout.js') =
  await import(layoutPath.href);

export type ParserRequest = {
  data: Uint8Array<ArrayBuffer>;
  first: number;
  last: number;
  heading: RegExp;
  columns: boolean;
};

async function extract(
  pdf: PdfDocument,
  first: number,
  last: number,
  heading: RegExp,
  columns: boolean,
): Promise<PrintedPagesResult> {
  if (last - first >= pdf.numPages) {
    return { status: 'unavailable', reason: 'printed_pages_unmapped' };
  }
  const labels = await pdf.getPageLabels();
  const physicalLabels = labels?.every((label, index) => label === String(index + 1));
  const mapped = new Map<number, number>();
  for (let printed = first; printed <= last; printed++) {
    const destination = await pdf.getDestination(`P.${printed}`);
    const reference: unknown = destination?.[0];
    if (typeof reference === 'number' && Number.isInteger(reference)) {
      mapped.set(printed, reference + 1);
      continue;
    }
    if (
      reference &&
      typeof reference === 'object' &&
      'num' in reference &&
      'gen' in reference &&
      typeof reference.num === 'number' &&
      typeof reference.gen === 'number'
    ) {
      mapped.set(printed, (await pdf.getPageIndex({ num: reference.num, gen: reference.gen })) + 1);
      continue;
    }
    const firstLabel = labels?.indexOf(String(printed)) ?? -1;
    // Mixed label schemes can label unnumbered front matter by physical index.
    if (
      firstLabel >= 0 &&
      (firstLabel + 1 !== printed || physicalLabels) &&
      labels?.lastIndexOf(String(printed)) === firstLabel
    ) {
      mapped.set(printed, firstLabel + 1);
    }
  }

  const headings = new Map<number, number | undefined>();
  const layouts = new Map<number, Awaited<ReturnType<typeof readPageLayout>>>();
  if (mapped.size < last - first + 1) {
    for (let physical = 1; physical <= pdf.numPages; physical++) {
      const layout = await readPageLayout(pdf, physical);
      const printed = printedHeading(layout, heading, columns);
      if (printed === undefined || printed < first || printed > last || mapped.has(printed))
        continue;
      headings.set(printed, headings.has(printed) ? undefined : physical);
      layouts.set(physical, layout);
    }
  }

  const pages: Extract<PrintedPagesResult, { status: 'available' }>['pages'] = [];
  let previous = 0;
  for (let printedPage = first; printedPage <= last; printedPage++) {
    const physicalPage = mapped.get(printedPage) ?? headings.get(printedPage);
    if (physicalPage === undefined || physicalPage <= previous || physicalPage > pdf.numPages) {
      return { status: 'unavailable', reason: 'printed_pages_unmapped' };
    }
    const layout = layouts.get(physicalPage) ?? (await readPageLayout(pdf, physicalPage));
    const visibleHeading = printedHeading(layout, heading, columns);
    if (visibleHeading !== undefined && visibleHeading !== printedPage) {
      return { status: 'unavailable', reason: 'printed_pages_unmapped' };
    }
    const text = pageText(layout, columns);
    if (!text || (visibleHeading !== undefined && !text.includes('\n'))) {
      return { status: 'unavailable', reason: 'pdf_text_unavailable' };
    }
    pages.push({ printedPage, physicalPage, text });
    previous = physicalPage;
  }
  return { status: 'available', pages };
}

async function parse({
  data,
  first,
  last,
  heading,
  columns,
}: ParserRequest): Promise<PrintedPagesResult> {
  const pdfjs = await getResolvedPDFJS();
  const task = pdfjs.getDocument({ data, verbosity: 0, useWasm: false });
  try {
    return await extract(await task.promise, first, last, heading, columns);
  } finally {
    await task.destroy();
  }
}

process.once('message', async (request: ParserRequest) => {
  let result: PrintedPagesResult;
  try {
    result = await parse(request);
  } catch {
    result = { status: 'unavailable', reason: 'pdf_text_unavailable' };
  }
  process.send?.(result, () => process.disconnect?.());
});
