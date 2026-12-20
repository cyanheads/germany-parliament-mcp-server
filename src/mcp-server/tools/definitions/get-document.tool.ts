/**
 * @fileoverview Resolve a DIP document and read verbatim text or linked proceedings.
 * @module mcp-server/tools/definitions/get-document
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { citationSchema, documentKindSchema } from '@/dip-records/citation.js';
import {
  documentProjection,
  documentSchema,
  documentTextProjection,
} from '@/dip-records/document.js';
import { positionProjection } from '@/dip-records/position.js';
import { proceedingSummaryProjection, proceedingSummarySchema } from '@/dip-records/proceeding.js';
import {
  DIP_ATTRIBUTION,
  DIP_ERRORS,
  limitNotice,
  listMetadataShape,
  maxPageRows,
  maxTextChars,
} from '@/services/dip/dip-contract.js';
import { normalizeDipId } from '@/services/dip/dip-query.js';
import { getDipService } from '@/services/dip/dip-service.js';
import { readPrintedPages } from '@/services/pdf/read-printed-pages.js';
import { documentReference } from '../document-reference.js';
import {
  documentTextWindow,
  printedPageRangeSchema,
  printedTextPageSchema,
} from '../document-text-window.js';
import {
  chamber,
  creditShape,
  listErrors,
  optionalDipIdReference,
  optionalText,
  pageInput,
  readAnnotations,
  term,
} from '../lookup-fields.js';

const name = 'bundestag_get_document';
const printedPageInput = z.number().int().positive().optional();

const unavailableGuidance = {
  dip_text_unavailable:
    'Open the official PDF or find the document by designation on the DIP portal.',
  missing_printed_page_range:
    'The DIP step has no definite printed range. Open its official PDF link, or omit positionId and supply known printed page numbers.',
  missing_pdf_url:
    'DIP supplies no official PDF link for these pages. Find the document by designation on the DIP portal.',
  unsupported_pdf_url:
    'Open the official PDF link. This PDF host or path is unsupported for printed-page extraction.',
  pdf_unavailable: 'Retry the same request, or open the official PDF link.',
  pdf_too_large: 'Open the official PDF link. The PDF exceeds the 16 MiB download limit.',
  pdf_timed_out: 'Retry the request, or open the official PDF link.',
  pdf_busy: 'Retry after the current PDF reads finish, or open the official PDF link.',
  printed_pages_unmapped:
    'Open the official PDF link. Missing or repeated printed page numbers can prevent a reliable match to PDF pages.',
  pdf_text_unavailable:
    'Open the official PDF link. One or more requested pages have no extractable text.',
} as const;

function citedPageRange(citation: z.infer<typeof citationSchema>) {
  const printed = citation.page?.match(
    /^\s*(?:S\.\s*)?(\d+)\s*[A-D]?(?:\s*[-–—]\s*(\d+)\s*[A-D]?)?\s*$/i,
  );
  const parsed = printed && {
    startPage: Number(printed[1]),
    endPage: Number(printed[2] ?? printed[1]),
  };
  const startPage = citation.startPage ?? parsed?.startPage;
  const endPage = citation.endPage ?? parsed?.endPage;
  // A bound DIP supplies without its partner must agree with the page reference that completes it.
  if (
    parsed &&
    (citation.startPage === undefined || citation.endPage === undefined) &&
    (startPage !== parsed.startPage || endPage !== parsed.endPage)
  )
    return;
  const result = printedPageRangeSchema.safeParse({ startPage, endPage });
  return result.success && result.data.startPage <= result.data.endPage ? result.data : undefined;
}

/** Look up a paper or plenary protocol and read a text slice or a page of proceedings. */
export const getDocument = tool(name, {
  title: 'Get a German Parliamentary Document',
  description:
    'Read a printed paper or plenary protocol by DIP ID or by published number and chamber. Read printed pages with positionId from bundestag_get_proceeding or bundestag_search_steps, or supply startPage and optional endPage. Use activityPage from bundestag_search_activities as startPage to read the page where an activity starts. Page selected text by Unicode offset, start a chunk at a phrase with find, or list linked proceedings, optionally by questionNumber for a paper.',
  annotations: readAnnotations,
  input: z.strictObject({
    kind: documentKindSchema,
    documentId: optionalDipIdReference.describe(
      'Positive decimal DIP ID from bundestag_search_documents or a step citation. Omit documentNumber and term when using an ID.',
    ),
    documentNumber: optionalText(
      'Published number with source prefixes and suffixes. Accepts Drucksache, Drs., Plenarprotokoll and PlPr. Supply chamber or qualify the designation with BT or BR followed by a hyphen, dash variant or space. Spaces before parenthesized paper suffixes are optional.',
    ),
    chamber,
    term,
    mode: z
      .enum(['text', 'proceedings'])
      .default('text')
      .describe(
        'Use text to read document text by Unicode offset, or proceedings to page every linked proceeding unless filtered by questionNumber.',
      ),
    questionNumber: optionalText(
      'Paper proceedings mode only. Supply one DIP question number such as 53, A.16 or “96, 97”. Only the linked proceedings are filtered. Document metadata covers the whole paper.',
    ),
    positionId: optionalDipIdReference.describe(
      'Text mode only. Read the printed range cited by this DIP step. Omit startPage and endPage.',
    ),
    startPage: printedPageInput.describe(
      'Text mode only. First printed page, inclusive. Use a known printed page or an activityPage from bundestag_search_activities. Omit positionId.',
    ),
    endPage: printedPageInput.describe(
      'Text mode only. Last printed page, inclusive. Defaults to startPage.',
    ),
    offsetChars: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Text mode only. Zero-based Unicode code point offset, default 0.'),
    find: z
      .string()
      .transform((value) => (value.trim() ? value : undefined))
      .optional()
      .describe(
        'Text mode only. Find a phrase at or after offsetChars in the selected DIP text or printed pages. Ignore case and treat whitespace runs, dash variants (- – — ‑ −) and straight or curly quotes of the same kind as equivalent. Leading and trailing spaces require whitespace. Blank phrases are ignored.',
      ),
    limitChars: z
      .number()
      .int()
      .min(1)
      .optional()
      .describe(
        `Text mode only. Maximum Unicode code points, default 8000. Requests above ${maxTextChars} are capped with a notice.`,
      ),
    textRevision: optionalText(
      'Text mode only. Revision returned by a previous text chunk for the same selection.',
    ),
    cursor: pageInput.cursor.describe(
      'Proceedings mode only. Use the previous nextCursor with the same filters.',
    ),
    limit: pageInput.limit
      .removeDefault()
      .optional()
      .describe(
        `Proceedings mode only. Maximum matching rows, default 20. Requests above ${maxPageRows} are capped with a notice.`,
      ),
  }),
  output: z.object({
    ...creditShape,
    ...z.object(listMetadataShape).partial().shape,
    found: z.boolean().describe('Whether DIP contains the requested document.'),
    effectiveFilters: z
      .object({
        kind: documentKindSchema,
        documentId: z.string().optional().describe('Normalized input document ID.'),
        documentNumber: z.string().optional().describe('Normalized input document number.'),
        chamber: z.string().optional().describe('Expected document publisher.'),
        term: z
          .number()
          .int()
          .optional()
          .describe('Bundestag electoral term supplied for number lookup.'),
        positionId: z.string().optional().describe('Normalized DIP step ID for printed pages.'),
        questionNumber: z
          .string()
          .optional()
          .describe('Question number used to filter linked proceedings.'),
        startPage: printedPageInput.describe('First printed page supplied directly.'),
        endPage: printedPageInput.describe('Last printed page after applying the default.'),
      })
      .describe('Normalized document, page and proceeding selectors.'),
    mode: z.enum(['text', 'proceedings']).describe('Requested document reading mode.'),
    guidance: z
      .string()
      .optional()
      .describe('Recovery for a missing record, unmatched question or unavailable text.'),
    document: documentSchema
      .optional()
      .describe('Document metadata, official designation and source URLs.'),
    positionCitation: citationSchema
      .optional()
      .describe('Verified step citation with DIP’s printed pages and official PDF link.'),
    textStatus: z
      .enum(['available', 'unavailable'])
      .optional()
      .describe('Whether the selected source supplies readable text.'),
    textSource: z
      .enum(['dip', 'pdf'])
      .optional()
      .describe('DIP whole-document text or printed-page extraction from the official PDF.'),
    textUnavailableReason: z
      .enum(Object.keys(unavailableGuidance) as (keyof typeof unavailableGuidance)[])
      .optional()
      .describe('Why the selected source cannot provide text.'),
    printedPageRange: printedPageRangeSchema
      .optional()
      .describe('Inclusive printed range selected for PDF extraction.'),
    pages: z
      .array(
        printedTextPageSchema.describe(
          'Text fragment from one verified printed page and its physical PDF page.',
        ),
      )
      .optional()
      .describe(
        'PDF page text fragments within this chunk, in order. Concatenate the text fields without inserting separators.',
      ),
    text: z
      .string()
      .optional()
      .describe('Requested verbatim DIP text, including its original whitespace.'),
    textRevision: z
      .string()
      .optional()
      .describe('SHA-256 revision of the complete selected text source.'),
    offsetChars: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Start offset in Unicode code points.'),
    endOffsetChars: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Exclusive end offset in Unicode code points.'),
    totalLengthChars: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Total text length in Unicode code points.'),
    nextOffsetChars: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Next offset when more text remains.'),
    matchOffset: z
      .number()
      .int()
      .nonnegative()
      .nullable()
      .optional()
      .describe('First matching code-point offset when find is used, or null if none.'),
    nextMatchOffset: z
      .number()
      .int()
      .nonnegative()
      .nullable()
      .optional()
      .describe(
        'Next matching code-point offset when find is used, or null if none. Repeat with this value as offsetChars, the same find and textRevision.',
      ),
    proceedings: z
      .array(proceedingSummarySchema)
      .optional()
      .describe('Linked proceedings on this page.'),
  }),
  errors: [
    DIP_ERRORS.invalid_reference,
    DIP_ERRORS.invalid_selector,
    DIP_ERRORS.ambiguous_document,
    DIP_ERRORS.document_lookup_incomplete,
    DIP_ERRORS.position_document_mismatch,
    DIP_ERRORS.text_changed,
    DIP_ERRORS.invalid_offset,
    ...listErrors,
  ],
  async handler(input, ctx) {
    const {
      kind,
      mode,
      questionNumber,
      limit,
      cursor,
      limitChars,
      offsetChars,
      find,
      textRevision,
      term,
      startPage,
      endPage,
    } = input;
    if (questionNumber && (kind !== 'paper' || mode !== 'proceedings'))
      throw ctx.fail('invalid_selector', 'Only paper proceedings support questionNumber.', {
        recovery: {
          hint: 'Use kind: "paper" and mode: "proceedings", or omit questionNumber.',
        },
      });
    const hasPrintedRange = startPage !== undefined || endPage !== undefined;
    const hasTextOptions =
      hasPrintedRange ||
      [input.positionId, offsetChars, find, limitChars, textRevision].some(
        (value) => value !== undefined,
      );
    if (mode === 'proceedings' && hasTextOptions)
      throw ctx.fail(
        'invalid_selector',
        'Printed-page selectors, offsets, phrase search, character limit and text revision require text mode.',
        {
          recovery: {
            hint: 'Use mode: "text" and omit cursor and limit, or remove the text options to list proceedings.',
          },
        },
      );
    if (mode === 'text' && (limit !== undefined || cursor !== undefined))
      throw ctx.fail('invalid_selector', 'Cursor and row limit require proceedings mode.', {
        recovery: {
          hint: 'Use mode: "proceedings" without text options, or remove cursor and limit to read text.',
        },
      });
    if (
      hasPrintedRange &&
      (input.positionId !== undefined ||
        startPage === undefined ||
        (endPage !== undefined && endPage < startPage))
    )
      throw ctx.fail(
        'invalid_selector',
        'Direct printed pages require startPage, an optional endPage at or after startPage, and no positionId.',
        {
          recovery: {
            hint: 'Supply startPage and optionally endPage at or after startPage. Omit positionId, or keep positionId and remove both page numbers.',
          },
        },
      );
    const directPageRange =
      startPage === undefined ? undefined : { startPage, endPage: endPage ?? startPage };

    const documentId =
      input.documentId === undefined ? undefined : normalizeDipId(input.documentId);
    const positionId =
      input.positionId === undefined ? undefined : normalizeDipId(input.positionId);
    const { chamber: expectedPublisher, documentNumber } = documentReference(
      kind,
      input.chamber,
      input.documentNumber,
    );
    if (
      documentId
        ? input.documentNumber !== undefined || term !== undefined
        : !documentNumber || !expectedPublisher
    )
      throw ctx.fail(
        'invalid_reference',
        'Provide a document ID, or a document number and chamber. Term is for number lookup only.',
      );

    const effectiveFilters = {
      kind,
      ...(documentId && { documentId }),
      ...(documentNumber && { documentNumber }),
      ...(expectedPublisher && { chamber: expectedPublisher }),
      ...(term !== undefined && { term }),
      ...(positionId && { positionId }),
      ...(questionNumber && { questionNumber }),
      ...directPageRange,
    };
    const credit = {
      ...DIP_ATTRIBUTION,
      processing:
        mode === 'text'
          ? positionId || directPageRange
            ? 'DIP metadata presented with English field labels. Printed-page text is extracted from the official PDF and excerpted by Unicode code point offset.'
            : 'DIP metadata presented with English field labels. Whole-document text is excerpted verbatim by Unicode code point offset.'
          : 'DIP document and reverse-linked proceeding metadata presented with English field labels.',
      effectiveFilters,
      mode,
    };
    const service = getDipService();
    const route = kind === 'paper' ? 'drucksache' : 'plenarprotokoll';
    let document: z.infer<typeof documentSchema> | undefined;
    if (documentId) {
      document = await service.get(route, documentId, documentProjection, ctx);
      if (document && document.kind !== kind)
        throw ctx.fail('dip_invalid_response', 'DIP returned the wrong document kind.', {
          documentId,
        });
      if (document && expectedPublisher && document.publisher !== expectedPublisher) {
        const { publisher } = document;
        throw ctx.fail(
          'invalid_reference',
          `DIP lists "${publisher}" as the publisher of document ${documentId}. The supplied chamber is ${expectedPublisher}.`,
          {
            documentId,
            publisher,
            recovery: {
              hint:
                publisher === 'BT' || publisher === 'BR'
                  ? `Retry with the same documentId and chamber: "${publisher}".`
                  : 'Retry with the same documentId and omit chamber.',
            },
          },
        );
      }
    } else {
      const foldedNumber = documentNumber?.toLocaleLowerCase('de');
      const matches = await service.findDistinctMatches(
        {
          route,
          schema: documentProjection,
          filters: { documentNumber, chamber: expectedPublisher, term },
          match: (row) =>
            row.documentNumber.toLocaleLowerCase('de') === foldedNumber &&
            row.publisher === expectedPublisher &&
            row.kind === kind &&
            (term === undefined || row.term === term),
        },
        ctx,
      );
      if (matches.length > 1) {
        const candidates = matches.map(({ id, term }) => ({ documentId: id, term }));
        throw ctx.fail(
          'ambiguous_document',
          `Multiple DIP documents match this number and chamber (IDs: ${candidates.map(({ documentId }) => documentId).join(', ')}).`,
          { candidates },
        );
      }
      document = matches[0];
    }

    if (!document) {
      return {
        ...credit,
        found: false,
        ...(mode === 'proceedings'
          ? limitNotice(limit, 'rows')
          : limitNotice(limitChars, 'code points')),
        guidance:
          'Call bundestag_search_documents to find the DIP document ID and verify its kind and chamber.',
      };
    }
    const result = { ...credit, found: true, document };
    if (mode === 'proceedings') {
      const { items, ...page } = await service.list(
        {
          tool: name,
          route: 'vorgang',
          schema: proceedingSummaryProjection,
          filters:
            kind === 'paper'
              ? { paperId: document.id, questionNumber }
              : { protocolId: document.id },
          selector: effectiveFilters,
          limit,
          cursor,
        },
        ctx,
      );
      return {
        ...result,
        ...page,
        proceedings: items,
        ...(questionNumber &&
          !page.nextCursor &&
          page.matchedSoFar === 0 && {
            guidance:
              'Use the DIP question number, such as 53 or A.16, or omit questionNumber to list all proceedings for this paper.',
          }),
      };
    }

    let positionCitation: z.infer<typeof citationSchema> | undefined;
    if (positionId) {
      const position = await service.get('vorgangsposition', positionId, positionProjection, ctx);
      const citation = position?.documentCitation;
      if (
        !citation ||
        citation.documentId !== document.id ||
        citation.kind !== kind ||
        citation.publisher !== document.publisher
      )
        throw ctx.fail(
          'position_document_mismatch',
          'The requested DIP position does not cite this document.',
          { positionId, documentId: document.id },
        );
      positionCitation = citation;
    }
    const isPrinted = positionCitation !== undefined || directPageRange !== undefined;
    const textSource = isPrinted ? ('pdf' as const) : ('dip' as const);
    const printedPageRange = positionCitation ? citedPageRange(positionCitation) : directPageRange;
    const cited = {
      ...result,
      ...limitNotice(limitChars, 'code points'),
      textSource,
      ...(positionCitation && { positionCitation }),
      ...(printedPageRange && { printedPageRange }),
    };
    function unavailable(textUnavailableReason: keyof typeof unavailableGuidance) {
      return {
        ...cited,
        textStatus: 'unavailable' as const,
        textUnavailableReason,
        guidance: unavailableGuidance[textUnavailableReason],
      };
    }

    let source: Parameters<typeof documentTextWindow>[0];
    if (isPrinted) {
      if (!printedPageRange) return unavailable('missing_printed_page_range');
      const pdfUrl = positionCitation?.pdfUrl ?? document.citation.pdfUrl;
      if (!pdfUrl) return unavailable('missing_pdf_url');
      const pdf = await readPrintedPages(
        pdfUrl,
        printedPageRange.startPage,
        printedPageRange.endPage,
        ctx.signal,
      );
      if (pdf.status === 'unavailable') return unavailable(pdf.reason);
      source = { pages: pdf.pages };
    } else {
      const textRecord = await service.get(
        kind === 'paper' ? 'drucksache-text' : 'plenarprotokoll-text',
        document.id,
        documentTextProjection,
        ctx,
      );
      if (
        textRecord &&
        (textRecord.kind !== kind ||
          textRecord.publisher !== document.publisher ||
          textRecord.documentNumber !== document.documentNumber)
      )
        throw ctx.fail(
          'dip_invalid_response',
          'DIP text metadata does not match the resolved document.',
          { documentId: document.id },
        );
      if (textRecord?.text === undefined) return unavailable('dip_text_unavailable');
      source = { text: textRecord.text };
    }
    const window = await documentTextWindow(
      source,
      offsetChars ?? 0,
      Math.min(limitChars ?? 8000, maxTextChars),
      find,
    );
    ctx.signal.throwIfAborted();
    if (textRevision !== undefined && window.textRevision !== textRevision)
      throw ctx.fail('text_changed', undefined, { textRevision: window.textRevision });
    if (offsetChars !== undefined && offsetChars > window.totalLengthChars)
      throw ctx.fail('invalid_offset', undefined, { totalLengthChars: window.totalLengthChars });
    return {
      ...cited,
      textStatus: 'available' as const,
      ...window,
    };
  },
});
