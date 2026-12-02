/** src/services/pdf/read-printed-pages.ts — Read exact printed pages from official DIP PDFs. */

import { getResolvedPDFJS } from 'unpdf';
import {
  type PdfDocument,
  pageText,
  printedHeading,
  readPageLayout,
} from './protocol-page-layout.js';

export type PrintedPagesResult =
  | { status: 'available'; pages: { printedPage: number; physicalPage: number; text: string }[] }
  | {
      status: 'unavailable';
      reason:
        | 'unsupported_pdf_url'
        | 'pdf_unavailable'
        | 'printed_pages_unmapped'
        | 'pdf_text_unavailable';
    };

const pdfUrlShape =
  /^https:\/\/dserver\.bundestag\.de\/(?<path>btp\/\d+\/\d+|brp\/(?<sitting>\d+)|btd\/(?<period>\d+)\/\d+\/\d+|brd\/\d{4}\/(?<paper>\d+)-(?<year>\d{2})(?<revised>\(neu\))?)\.pdf(?:#[^\s]*)?$/;
const bundestagHeading = /^Deutscher Bundestag\s*[–-]\s*\d+\. Wahlperiode\s*[–-]\s*\d+\. Sitzung\b/;

function officialPdf(value: string) {
  const match = pdfUrlShape.exec(value)?.groups;
  if (!match?.path) return;
  const url = `https://dserver.bundestag.de/${match.path}.pdf`;
  if (match.sitting) {
    const heading = new RegExp(
      `^Bundesrat\\s*[–-]\\s*${match.sitting}\\. Sitzung\\s*[–-]\\s*\\d{1,2}\\.\\s+\\p{L}+\\s+\\d{4}$`,
      'u',
    );
    return { url, heading, columns: true };
  }
  if (match.period) {
    const paper = match.path.slice(match.path.lastIndexOf('/') + 1 + match.period.length);
    if (!/^[0-9]+$/.test(paper)) return;
    const reference = `Drucksache\\s+${match.period}\\s*/\\s*${Number(paper)}`;
    const chamber = `Deutscher Bundestag\\s*[–-]\\s*${match.period}\\. Wahlperiode`;
    const heading = new RegExp(
      `^(?:${reference}\\s+[–-]\\s*(?<page>[1-9]\\d*)\\s*[–-]\\s+${chamber}|${chamber}\\s+[–-]\\s*(?<otherPage>[1-9]\\d*)\\s*[–-]\\s+${reference})$`,
    );
    return { url, heading, columns: false };
  }
  if (match.paper) {
    const revision = match.revised ? '\\s*\\(neu\\)' : '';
    const reference = `Drucksache\\s+${Number(match.paper)}\\s*/\\s*${match.year}${revision}`;
    const heading = new RegExp(
      `^(?:${reference}\\s+[–-]\\s*(?<page>[1-9]\\d*)\\s*[–-]|[–-]\\s*(?<otherPage>[1-9]\\d*)\\s*[–-]\\s+${reference})$`,
    );
    return { url, heading, columns: false };
  }
  return { url, heading: bundestagHeading, columns: true };
}

async function extract(
  pdf: PdfDocument,
  first: number,
  last: number,
  heading: RegExp,
  columns: boolean,
  signal: AbortSignal,
): Promise<PrintedPagesResult> {
  if (last - first >= pdf.numPages) {
    return { status: 'unavailable', reason: 'printed_pages_unmapped' };
  }
  const labels = await pdf.getPageLabels();
  const physicalLabels = labels?.every((label, index) => label === String(index + 1));
  const mapped = new Map<number, number>();
  for (let printed = first; printed <= last; printed++) {
    signal.throwIfAborted();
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
      signal.throwIfAborted();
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
    signal.throwIfAborted();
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

/** Download the original protocol and resolve every requested printed page before returning text. */
export async function readPrintedPages(
  pdfUrl: string,
  first: number,
  last: number,
  signal: AbortSignal,
): Promise<PrintedPagesResult> {
  signal.throwIfAborted();
  const document = officialPdf(pdfUrl);
  if (!document) return { status: 'unavailable', reason: 'unsupported_pdf_url' };
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first < 1 || last < first) {
    return { status: 'unavailable', reason: 'printed_pages_unmapped' };
  }
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(15_000)]);
  let data: Uint8Array<ArrayBuffer>;
  try {
    const response = await fetch(document.url, {
      headers: { Accept: 'application/pdf' },
      redirect: 'manual',
      signal: deadline,
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      return { status: 'unavailable', reason: 'pdf_unavailable' };
    }
    data = new Uint8Array(await response.arrayBuffer());
    if (new TextDecoder().decode(data.subarray(0, 5)) !== '%PDF-') {
      return { status: 'unavailable', reason: 'pdf_unavailable' };
    }
  } catch {
    signal.throwIfAborted();
    return { status: 'unavailable', reason: 'pdf_unavailable' };
  }

  try {
    const pdfjs = await getResolvedPDFJS();
    deadline.throwIfAborted();
    const task = pdfjs.getDocument({ data, verbosity: 0, useWasm: false });
    let cleanup: Promise<void> | undefined;
    const destroy = () => (cleanup ??= task.destroy());
    let abort: (() => void) | undefined;
    const cancelled = new Promise<never>((_, reject) => {
      abort = () => {
        destroy().then(() => reject(deadline.reason), reject);
      };
      deadline.addEventListener('abort', abort, { once: true });
    });
    try {
      return await Promise.race([
        task.promise.then((pdf) =>
          extract(pdf, first, last, document.heading, document.columns, deadline),
        ),
        cancelled,
      ]);
    } finally {
      if (abort) deadline.removeEventListener('abort', abort);
      await destroy();
      deadline.throwIfAborted();
    }
  } catch {
    signal.throwIfAborted();
    return { status: 'unavailable', reason: 'pdf_text_unavailable' };
  }
}
