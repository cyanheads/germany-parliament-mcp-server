/** src/services/pdf/read-printed-pages.ts — Read exact printed pages from official DIP PDFs. */

import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { JsonRpcErrorCode, McpError } from '@cyanheads/mcp-ts-core/errors';
import { createPacer, type Pacer } from '@cyanheads/mcp-ts-core/utils';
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
  /^https:\/\/dserver\.bundestag\.de\/(?<path>btp\/\d+\/\d+|brp\/(?<sitting>\d+)|btd\/(?<period>\d+)\/\d+\/\d+|brd\/\d{4}\/(?<brPaper>[^/#?]+))\.pdf(?:#[^\s]*)?$/;
const bundestagHeading = /^Deutscher Bundestag\s*[–-]\s*\d+\. Wahlperiode\s*[–-]\s*\d+\. Sitzung\b/;

function numberedPaperHeading(reference: string, capture = true) {
  const page = '[1-9]\\d*';
  return `(?:${reference}\\s+[–-]\\s*${capture ? `(?<page>${page})` : page}\\s*[–-]|[–-]\\s*${capture ? `(?<otherPage>${page})` : page}\\s*[–-]\\s+${reference})`;
}

const bundesratNumberedHeading = numberedPaperHeading(
  '(?:zu(?:\\s*\\(\\d+\\))?\\s+)?(?:Drucksache\\s*|Empfehlungen,\\s*)\\d+(?:\\s*/\\s*\\d+)?\\s*/\\s*\\d{2}(?:\\s*\\(Beschluss\\)(?:\\s*\\(\\d+\\))?)?(?:\\s*\\(neu\\))?',
);

/** Derive the complete running-header identity from a DIP Bundesrat filename. */
function bundesratPaperReference(filename: string) {
  const parts =
    /^(?<number>\d+(?:-\d+)?-\d{2}|D\d+(?:\+\d+)?\+\d{2})(?<decision>B(?:\((?<decisionNumber>\d+)\))?)?(?<supplement>\(zu(?<supplementNumber>\d*)\))?(?<revised>\(neu\))?$/.exec(
      filename,
    )?.groups;
  if (!parts?.number) return;
  const numbers = parts.number.replace(/^D/, '').split(/[-+]/);
  // Keep both digits of the year. The other components are printed without padding.
  const number = numbers
    .map((part, index) => (index === numbers.length - 1 ? part : part.replace(/^0+(?=\d)/, '')))
    .join('\\s*/\\s*');
  const prefix = numbers.length === 3 ? '(?:Drucksache\\s*|Empfehlungen,\\s*)' : 'Drucksache\\s*';
  let supplement = '';
  if (parts.supplement) {
    supplement = parts.supplementNumber ? `zu\\s*\\(${parts.supplementNumber}\\)\\s+` : 'zu\\s+';
  }
  const decision = parts.decision ? '\\s*\\(Beschluss\\)' : '';
  const decisionNumber = parts.decisionNumber ? `\\s*\\(${parts.decisionNumber}\\)` : '';
  const revised = parts.revised ? '\\s*\\(neu\\)' : '';
  const identity = `${number}${decision}${decisionNumber}${revised}`;
  return {
    running: `${supplement}${prefix}${identity}`,
    title: `${supplement}Drucksache\\s*${identity}`,
  };
}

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
    const titleMasthead = new RegExp(
      `^Deutscher Bundestag ${reference}\\n${match.period}\\. Wahlperiode \\d{1,2}\\.\\d{1,2}\\.\\d{4}$`,
    );
    return {
      url,
      heading,
      columns: false,
      title: { publisher: 'BT' as const, masthead: titleMasthead },
    };
  }
  if (match.brPaper) {
    const reference = bundesratPaperReference(match.brPaper);
    if (!reference) return;
    return {
      url,
      title: {
        publisher: 'BR' as const,
        masthead: new RegExp(`^B\\s*u\\s*n\\s*d\\s*e\\s*s\\s*r\\s*a\\s*t\\s+${reference.title}$`),
      },
      heading: new RegExp(`^${numberedPaperHeading(reference.running)}$`),
      conflictingHeading: new RegExp(
        `^(?!${numberedPaperHeading(reference.running, false)}$)${bundesratNumberedHeading}$`,
      ),
      columns: false,
    };
  }
  return { url, heading: bundestagHeading, columns: true };
}

const maxPdfBytes = 16 * 1024 * 1024;
const deadlineMs = 15_000;
const cacheTtlMs = 5 * 60_000;
const maxCachedRanges = 32;
const maxCachedBytes = 8 * 1024 * 1024;
type AvailablePages = Extract<PrintedPagesResult, { status: 'available' }>;
const cache = new Map<
  string,
  { pages: AvailablePages['pages']; expiresAt: number; sizeBytes: number }
>();
let cachedBytes = 0;
let pacer: Pacer | undefined;

/** Clear retained text and cancel queued PDF work during application teardown. */
export function disposePrintedPages(): void {
  pacer?.dispose();
  pacer = undefined;
  cache.clear();
  cachedBytes = 0;
}

function evict(key: string, sizeBytes: number) {
  cache.delete(key);
  cachedBytes -= sizeBytes;
}

function cachedPages(key: string): AvailablePages | undefined {
  const entry = cache.get(key);
  if (!entry) return;
  if (entry.expiresAt <= performance.now()) {
    evict(key, entry.sizeBytes);
    return;
  }
  cache.delete(key);
  cache.set(key, entry);
  return { status: 'available', pages: entry.pages.map((page) => ({ ...page })) };
}

function rememberPages(key: string, pages: AvailablePages['pages']) {
  // Charge two bytes per UTF-16 code unit and allowance for each page record.
  const sizeBytes = pages.reduce(
    (bytes, page) => bytes + page.text.length * 2 + 64,
    key.length * 2,
  );
  if (sizeBytes > maxCachedBytes) return;
  const now = performance.now();
  for (const [storedKey, entry] of cache) {
    if (storedKey === key || entry.expiresAt <= now) evict(storedKey, entry.sizeBytes);
  }
  for (const [storedKey, entry] of cache) {
    if (cache.size < maxCachedRanges && cachedBytes + sizeBytes <= maxCachedBytes) break;
    evict(storedKey, entry.sizeBytes);
  }
  cache.set(key, {
    pages: pages.map((page) => ({ ...page })),
    expiresAt: now + cacheTtlMs,
    sizeBytes,
  });
  cachedBytes += sizeBytes;
}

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

async function extractPages(
  { url, ...parserOptions }: NonNullable<ReturnType<typeof officialPdf>>,
  first: number,
  last: number,
  deadline: AbortSignal,
): Promise<PrintedPagesResult> {
  try {
    const response = await fetch(url, {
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
    const result = await runParser({ data, first, last, ...parserOptions }, deadline);
    deadline.throwIfAborted();
    return result;
  } catch (error) {
    deadline.throwIfAborted();
    if (error instanceof PdfTooLarge) return { status: 'unavailable', reason: 'pdf_too_large' };
    return { status: 'unavailable', reason: 'pdf_unavailable' };
  }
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
  const key = `${document.url}#${first}-${last}`;
  const hit = cachedPages(key);
  if (hit) return hit;

  pacer ??= createPacer({ name: 'bundestag-pdf', maxConcurrent: 2, maxQueueDepth: 4 });
  const queue = pacer;
  const timer = new AbortController();
  const expiresAt = performance.now() + deadlineMs;
  const expire = () => timer.abort(new DOMException('PDF deadline elapsed', 'TimeoutError'));
  const timeout = setTimeout(expire, deadlineMs);
  const deadline = AbortSignal.any([signal, timer.signal]);
  let started = false;
  try {
    return await queue.run(
      async (requestSignal) => {
        if (performance.now() >= expiresAt) expire();
        requestSignal.throwIfAborted();
        started = true;
        const queuedHit = cachedPages(key);
        if (queuedHit) return queuedHit;
        const result = await extractPages(document, first, last, requestSignal);
        if (performance.now() >= expiresAt) expire();
        requestSignal.throwIfAborted();
        if (result.status === 'available' && queue === pacer) rememberPages(key, result.pages);
        return result;
      },
      { signal: deadline },
    );
  } catch (error) {
    signal.throwIfAborted();
    if (timer.signal.aborted) {
      return { status: 'unavailable', reason: started ? 'pdf_timed_out' : 'pdf_busy' };
    }
    if (
      error instanceof McpError &&
      error.code === JsonRpcErrorCode.RateLimited &&
      error.data?.reason === 'pacer_shed'
    ) {
      return { status: 'unavailable', reason: 'pdf_busy' };
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
