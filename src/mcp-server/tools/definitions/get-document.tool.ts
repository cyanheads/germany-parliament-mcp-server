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
import { DIP_ATTRIBUTION, DIP_ERRORS, listMetadataShape } from '@/services/dip/dip-contract.js';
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
    'The DIP step has no definite printed range. Open its official PDF link, or supply known printed page numbers for a protocol.',
  missing_pdf_url:
    'DIP supplies no official PDF link for these pages. Find the document by designation on the DIP portal.',
  unsupported_pdf_url:
    'Open the official PDF link. The server does not extract text from that PDF host.',
  pdf_unavailable: 'Retry the same request, or open the official PDF link.',
  printed_pages_unmapped:
    'Open the official PDF link. The requested printed pages could not be matched reliably to PDF pages.',
  pdf_text_unavailable:
    'Open the official PDF link. One or more requested pages have no extractable text.',
} as const;

function citedPageRange(citation: z.infer<typeof citationSchema>) {
  const printed = citation.page?.match(
    /^\s*(?:S\.\s*)?(\d+)\s*[A-D]?(?:\s*[-–—]\s*(\d+)\s*[A-D]?)?\s*$/i,
  );
  const startPage =
    citation.startPage ?? (printed?.[1] === undefined ? undefined : Number(printed[1]));
  const endPage =
    citation.endPage ?? (printed?.[1] === undefined ? undefined : Number(printed[2] ?? printed[1]));
  if (
    (citation.startPage === undefined || citation.endPage === undefined) &&
    printed &&
    ((citation.startPage !== undefined && Number(printed[1]) !== startPage) ||
      (citation.endPage !== undefined && Number(printed[2] ?? printed[1]) !== endPage))
  )
    return;
  const result = printedPageRangeSchema.safeParse({ startPage, endPage });
  return result.success && result.data.startPage <= result.data.endPage ? result.data : undefined;
}

/** Look up a paper or plenary protocol and read a text slice or a page of proceedings. */
export const getDocument = tool(name, {
  title: 'Get a German Parliamentary Document',
  description:
    'Read a printed paper or plenary protocol by DIP ID or by published number and chamber. Read a step’s cited printed pages with positionId from bundestag_get_proceeding, supply known printed page numbers for a protocol, page whole-document DIP text by Unicode offset, or list every linked proceeding.',
  annotations: readAnnotations,
  input: z.strictObject({
    kind: documentKindSchema,
    documentId: optionalText(
      'Positive decimal DIP ID from bundestag_search_documents or a step citation. Omit documentNumber and term when using an ID.',
    ),
    documentNumber: optionalText(
      'Published number with source prefixes and suffixes. Supply chamber for a bare number, or use a qualified designation such as BR-PlPr. 1099.',
    ),
    chamber,
    term,
    mode: z
      .enum(['text', 'proceedings'])
      .default('text')
      .describe(
        'Use text to read document text by Unicode offset, or proceedings to page every linked proceeding.',
      ),
    positionId: optionalText(
      'Text mode only. Read the printed range cited by this DIP step. Omit startPage and endPage.',
    ),
    startPage: printedPageInput.describe(
      'Protocol text mode only. First printed page, inclusive. Omit positionId.',
    ),
    endPage: printedPageInput.describe(
      'Protocol text mode only. Last printed page, inclusive. Defaults to startPage.',
    ),
    offsetChars: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Text mode only. Zero-based Unicode code point offset, default 0.'),
    limitChars: z
      .number()
      .int()
      .min(1)
      .max(40000)
      .optional()
      .describe('Text mode only. Maximum Unicode code points, default 8000 and maximum 40000.'),
    textRevision: optionalText(
      'Text mode only. Revision returned by a previous text chunk for the same selection.',
    ),
    cursor: pageInput.cursor.describe(
      'Proceedings mode only. Use the previous nextCursor with the same filters.',
    ),
    limit: pageInput.limit
      .removeDefault()
      .optional()
      .describe('Proceedings mode only. Maximum matching rows, default 20 and maximum 100.'),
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
        startPage: printedPageInput.describe('First printed page supplied directly.'),
        endPage: printedPageInput.describe('Last printed page after applying the default.'),
      })
      .describe('Normalized inputs used to identify the document and cited step.'),
    mode: z.enum(['text', 'proceedings']).describe('Requested document reading mode.'),
    guidance: z.string().optional().describe('Recovery for a missing record or unavailable text.'),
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
      .array(printedTextPageSchema.describe('Text fragment from one verified printed page and its physical PDF page.'))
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
    proceedings: z
      .array(proceedingSummarySchema)
      .optional()
      .describe('Linked proceedings on this page.'),
  }),
  errors: [
    DIP_ERRORS.invalid_reference,
    DIP_ERRORS.ambiguous_document,
    DIP_ERRORS.position_document_mismatch,
    DIP_ERRORS.text_changed,
    DIP_ERRORS.invalid_offset,
    ...listErrors,
  ],
  async handler(input, ctx) {
    const {
      kind,
      mode,
      limit,
      cursor,
      limitChars,
      offsetChars,
      textRevision,
      term,
      startPage,
      endPage,
    } = input;
    const hasPrintedRange = startPage !== undefined || endPage !== undefined;
    const hasTextOptions =
      hasPrintedRange ||
      [input.positionId, offsetChars, limitChars, textRevision].some(
        (value) => value !== undefined,
      );
    if (mode === 'proceedings' && hasTextOptions)
      throw ctx.fail(
        'invalid_reference',
        'Printed-page selectors, offsets, character limit and text revision require text mode.',
      );
    if (mode === 'text' && (limit !== undefined || cursor !== undefined))
      throw ctx.fail('invalid_reference', 'Cursor and row limit require proceedings mode.');
    if (
      hasPrintedRange &&
      (kind !== 'protocol' ||
        input.positionId !== undefined ||
        startPage === undefined ||
        (endPage !== undefined && endPage < startPage))
    )
      throw ctx.fail(
        'invalid_reference',
        'Direct printed pages require protocol kind, startPage, and an optional endPage at or after startPage. Omit positionId.',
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
    } else {
      let numberCursor: string | undefined;
      const matches = new Map<string, z.infer<typeof documentSchema>>();
      do {
        const page = await service.list(
          {
            tool: name,
            route,
            schema: documentProjection,
            filters: { documentNumber, chamber: expectedPublisher, term },
            limit: 100,
            cursor: numberCursor,
            match: (row) =>
              row.documentNumber === documentNumber &&
              row.publisher === expectedPublisher &&
              row.kind === kind &&
              (term === undefined || row.term === term),
          },
          ctx,
        );
        for (const row of page.items) matches.set(row.id, row);
        numberCursor = page.nextCursor;
      } while (numberCursor);
      if (matches.size > 1) {
        const candidates = [...matches.values()].map(({ id, term }) => ({ documentId: id, term }));
        throw ctx.fail(
          'ambiguous_document',
          'Multiple DIP documents match this number and chamber.',
          { candidates },
        );
      }
      document = matches.values().next().value;
    }

    if (!document || (expectedPublisher && document.publisher !== expectedPublisher)) {
      return {
        ...credit,
        found: false,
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
          filters: kind === 'paper' ? { paperId: document.id } : { protocolId: document.id },
          selector: effectiveFilters,
          limit,
          cursor,
        },
        ctx,
      );
      return { ...result, ...page, proceedings: items };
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
    const window = await documentTextWindow(source, offsetChars ?? 0, limitChars ?? 8000);
    ctx.signal.throwIfAborted();
    if (textRevision !== undefined && window.textRevision !== textRevision)
      throw ctx.fail('text_changed', undefined, { textRevision: window.textRevision });
    if (window.offsetChars > window.totalLengthChars)
      throw ctx.fail('invalid_offset', undefined, { totalLengthChars: window.totalLengthChars });
    return {
      ...cited,
      textStatus: 'available' as const,
      ...window,
    };
  },
});
