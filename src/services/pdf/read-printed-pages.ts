/** src/services/pdf/read-printed-pages.ts — Read exact printed pages from official DIP PDFs. */

import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readResponseBytes } from '../read-response-bytes.js';
import type { ParserRequest } from './pdf-parser-worker.js';

export type PrintedPagesResult =
  | { status: 'available'; pages: { printedPage: number; physicalPage: number; text: string }[] }
  | {
      status: 'unavailable';
      reason:
        | 'unsupported_pdf_url'
        | 'pdf_unavailable'
        | 'pdf_too_large'
        | 'pdf_timed_out'
        | 'pdf_busy'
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

const maxPdfBytes = 16 * 1024 * 1024;
const maxConcurrentReads = 2;
const deadlineMs = 15_000;
let activeReads = 0;

class PdfTooLarge extends Error {}

const parserPath = fileURLToPath(
  new URL(
    import.meta.url.endsWith('.ts') ? './pdf-parser-worker.ts' : './pdf-parser-worker.js',
    import.meta.url,
  ),
);

function runParser(request: ParserRequest, signal: AbortSignal): Promise<PrintedPagesResult> {
  return new Promise((resolve) => {
    const child = fork(parserPath, [], {
      env: {},
      execArgv: process.versions.bun ? ['--no-env-file'] : [],
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    });
    let result: PrintedPagesResult = { status: 'unavailable', reason: 'pdf_text_unavailable' };
    let terminating = false;
    const kill = () => {
      if (terminating) return;
      terminating = true;
      child.kill('SIGKILL');
    };
    child.once('message', (message: PrintedPagesResult) => {
      result = message;
    });
    child.once('error', kill);
    child.once('close', () => {
      signal.removeEventListener('abort', kill);
      resolve(result);
    });
    signal.addEventListener('abort', kill, { once: true });
    child.send(request, (error) => {
      if (error && !signal.aborted) kill();
    });
  });
}

/** Resolve every requested printed page before returning text. */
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
  if (activeReads >= maxConcurrentReads) return { status: 'unavailable', reason: 'pdf_busy' };

  activeReads++;
  const timer = new AbortController();
  const timeout = setTimeout(
    () => timer.abort(new DOMException('PDF deadline elapsed', 'TimeoutError')),
    deadlineMs,
  );
  const deadline = AbortSignal.any([signal, timer.signal]);
  try {
    const response = await fetch(document.url, {
      headers: { Accept: 'application/pdf' },
      redirect: 'manual',
      signal: deadline,
    });
    if (response.status !== 200) {
      await response.body?.cancel();
      deadline.throwIfAborted();
      return { status: 'unavailable', reason: 'pdf_unavailable' };
    }
    const declaredLength = response.headers.get('content-length');
    if (declaredLength && /^\d+$/.test(declaredLength) && Number(declaredLength) > maxPdfBytes) {
      await response.body?.cancel();
      deadline.throwIfAborted();
      return { status: 'unavailable', reason: 'pdf_too_large' };
    }
    const data = await readResponseBytes(response, maxPdfBytes, () => new PdfTooLarge());
    deadline.throwIfAborted();
    if (new TextDecoder().decode(data.subarray(0, 5)) !== '%PDF-') {
      return { status: 'unavailable', reason: 'pdf_unavailable' };
    }
    const result = await runParser(
      { data, first, last, heading: document.heading, columns: document.columns },
      deadline,
    );
    deadline.throwIfAborted();
    return result;
  } catch (error) {
    signal.throwIfAborted();
    if (timer.signal.aborted) return { status: 'unavailable', reason: 'pdf_timed_out' };
    if (error instanceof PdfTooLarge) return { status: 'unavailable', reason: 'pdf_too_large' };
    return { status: 'unavailable', reason: 'pdf_unavailable' };
  } finally {
    clearTimeout(timeout);
    activeReads--;
  }
}
