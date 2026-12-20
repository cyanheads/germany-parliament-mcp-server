/** src/services/pdf/pdf-parser-worker.ts — Isolate official PDF decoding in a disposable process. */

import { getResolvedPDFJS } from 'unpdf';
import type { PageLayout, PaperTitle, PdfDocument } from './protocol-page-layout.js';
import type { PrintedPagesResult } from './read-printed-pages.js';

// Source runs load TypeScript directly. Packages ship the compiled sibling JavaScript.
const layoutPath = new URL(
  import.meta.url.endsWith('.ts') ? './protocol-page-layout.ts' : './protocol-page-layout.js',
  import.meta.url,
);
const {
  isPrinterImprint,
  matchesTitleMasthead,
  pageText,
  printedHeading,
  readPageLayout,
}: typeof import('./protocol-page-layout.js') = await import(layoutPath.href);

export type ParserRequest = {
  data: Uint8Array<ArrayBuffer>;
  first: number;
  last: number;
  heading: RegExp;
  conflictingHeading?: RegExp;
  columns: boolean;
  title?: PaperTitle;
};

async function extract(
  pdf: PdfDocument,
  { first, last, heading, conflictingHeading, columns, title }: Omit<ParserRequest, 'data'>,
): Promise<PrintedPagesResult> {
  if (last - first >= pdf.numPages) {
    return { status: 'unavailable', reason: 'printed_pages_unmapped' };
  }
  const labels = await pdf.getPageLabels();
  const physicalLabels = labels?.every((label, index) => label === String(index + 1));
  const mapped = new Map<number, number>();
  async function physicalPageFromDestination(reference: unknown): Promise<number | undefined> {
    if (typeof reference === 'number' && Number.isInteger(reference)) {
      return reference + 1;
    }
    if (
      reference &&
      typeof reference === 'object' &&
      'num' in reference &&
      'gen' in reference &&
      typeof reference.num === 'number' &&
      typeof reference.gen === 'number'
    ) {
      return (await pdf.getPageIndex({ num: reference.num, gen: reference.gen })) + 1;
    }
    return undefined;
  }
  async function physicalPageFromMetadata(printed: number): Promise<number | undefined> {
    const destination = await pdf.getDestination(`P.${printed}`);
    const physical = await physicalPageFromDestination(destination?.[0]);
    if (physical !== undefined) return physical;
    const firstLabel = labels?.indexOf(String(printed)) ?? -1;
    // Mixed label schemes can label unnumbered front matter by physical index.
    if (
      firstLabel >= 0 &&
      (firstLabel + 1 !== printed || physicalLabels) &&
      labels?.lastIndexOf(String(printed)) === firstLabel
    ) {
      return firstLabel + 1;
    }
    return undefined;
  }
  async function consistentTitlePagination(single: boolean): Promise<boolean> {
    const firstRef = (await pdf.getPage(1)).ref;
    const secondRef = pdf.numPages > 1 ? (await pdf.getPage(2)).ref : undefined;
    for (const [name, destination] of await pdf.getDestinations()) {
      if (!/^P\.[1-9]\d*$/u.test(name)) continue;
      const reference: unknown = destination?.[0];
      if (name === 'P.2') {
        if (single || (await physicalPageFromDestination(reference)) !== 2) return false;
      } else if (reference === 0 || reference === 1) {
        return false;
      } else if (
        reference &&
        typeof reference === 'object' &&
        'num' in reference &&
        'gen' in reference
      ) {
        if (
          [firstRef, secondRef].some(
            (ref) => ref?.num === reference.num && ref?.gen === reference.gen,
          )
        ) {
          return false;
        }
      }
    }
    return true;
  }
  for (let printed = first; printed <= last; printed++) {
    const physical = await physicalPageFromMetadata(printed);
    if (physical !== undefined) mapped.set(printed, physical);
  }

  const headings = new Map<number, { physicalPage: number; layout: PageLayout } | undefined>();
  let titleLayout: PageLayout | undefined;
  if (mapped.size < last - first + 1) {
    const candidate = first === 1 && !mapped.has(1) && !labels ? title : undefined;
    let cover: PageLayout | undefined;
    let single = false;
    for (let physical = 1; physical <= pdf.numPages; physical++) {
      const layout = await readPageLayout(pdf, physical);
      if (physical === 1 && candidate && matchesTitleMasthead(layout, candidate)) {
        cover = layout;
        single = candidate.publisher === 'BT' && pdf.numPages === 1;
      }
      const printed = printedHeading(layout, heading, columns);
      if (physical === 2 && cover && pdf.numPages === 2 && candidate?.publisher === 'BT') {
        single = printed === undefined && isPrinterImprint(layout);
      }
      if (printed === undefined) continue;
      // Check page 2 for competing headings even when the caller only asked for page 1.
      if (!(cover && printed === 2) && (printed < first || printed > last || mapped.has(printed)))
        continue;
      headings.set(printed, headings.has(printed) ? undefined : { physicalPage: physical, layout });
    }
    if (
      cover &&
      !headings.has(1) &&
      (single || headings.get(2)?.physicalPage === 2) &&
      (await consistentTitlePagination(single))
    ) {
      mapped.set(1, 1);
      titleLayout = cover;
    }
  }

  const pages: Extract<PrintedPagesResult, { status: 'available' }>['pages'] = [];
  let previous = 0;
  for (let printedPage = first; printedPage <= last; printedPage++) {
    const metadataPage = mapped.get(printedPage);
    const fallback = metadataPage === undefined ? headings.get(printedPage) : undefined;
    const physicalPage = metadataPage ?? fallback?.physicalPage;
    if (physicalPage === undefined || physicalPage <= previous || physicalPage > pdf.numPages) {
      return { status: 'unavailable', reason: 'printed_pages_unmapped' };
    }
    const layout =
      fallback?.layout ??
      (physicalPage === 1 ? titleLayout : undefined) ??
      (await readPageLayout(pdf, physicalPage));
    const visibleHeading = fallback ? printedPage : printedHeading(layout, heading, columns);
    if (
      (visibleHeading !== undefined && visibleHeading !== printedPage) ||
      (conflictingHeading && printedHeading(layout, conflictingHeading, false) !== undefined)
    ) {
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

async function parse({ data, ...selection }: ParserRequest): Promise<PrintedPagesResult> {
  const pdfjs = await getResolvedPDFJS();
  const task = pdfjs.getDocument({ data, verbosity: 0, useWasm: false });
  try {
    return await extract(await task.promise, selection);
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
