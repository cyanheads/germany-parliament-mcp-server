/** @fileoverview Find printed papers or plenary protocols from either chamber. */
import { tool, z } from '@cyanheads/mcp-ts-core';
import { documentProjection, documentSchema } from '@/dip-records/document.js';
import { DIP_ERRORS } from '@/services/dip/dip-contract.js';
import { getDipService } from '@/services/dip/dip-service.js';
import { documentReference } from '../document-reference.js';
import {
  chamber,
  checkDateRange,
  dateInput,
  dipId,
  joinedResultShape,
  listErrors,
  listResultShape,
  optionalField,
  optionalText,
  pageInput,
  readAnnotations,
  searchContext,
  term,
} from '../lookup-fields.js';

export const searchDocuments = tool('bundestag_search_documents', {
  title: 'Search German Parliamentary Documents',
  description:
    'Find printed papers or plenary protocols by chamber or published number, or find documents cited by the steps of a proceeding. Pass the kind and ID to bundestag_get_document to read text or page every linked proceeding.',
  annotations: readAnnotations,
  input: z
    .strictObject({
      kind: z
        .enum(['paper', 'protocol'])
        .describe('Search printed papers (Drucksachen) or plenary protocols.'),
      ...dateInput,
      term,
      chamber,
      documentNumber: optionalText(
        'Published number with source prefixes and suffixes. Accepts Drucksache, Drs., Plenarprotokoll and PlPr., optionally qualified by BT or BR followed by a hyphen, dash variant or space. Spaces before parenthesized paper suffixes are optional. Search with or without chamber.',
      ),
      proceedingId: optionalField(dipId).describe(
        'Only documents cited by positions of this proceeding.',
      ),
      documentType: optionalText('German printed paper type, such as Kleine Anfrage.'),
      title: optionalText('Word or phrase in a printed paper title.'),
      originator: optionalText('Body credited on a printed paper.'),
      leadMinistry: optionalText('German name of the lead federal ministry on a printed paper.'),
      ...pageInput,
    })
    .superRefine((input, ctx) => {
      checkDateRange(input, ctx);
      if (input.kind === 'protocol')
        for (const key of ['title', 'documentType', 'originator', 'leadMinistry'] as const)
          if (input[key])
            ctx.addIssue({
              code: 'custom',
              path: [key],
              message: 'This filter is available only for printed papers.',
            });
    }),
  output: z.object({
    ...listResultShape,
    ...joinedResultShape,
    items: z.array(documentSchema).describe('Matching documents on this page.'),
  }),
  errors: [{ ...DIP_ERRORS.invalid_reference, thrownBy: 'service' }, ...listErrors],
  async handler({ limit, cursor, ...input }, ctx) {
    const filters = {
      ...input,
      ...documentReference(input.kind, input.chamber, input.documentNumber),
    };
    const { kind, proceedingId, ...native } = filters;
    const page = await getDipService().list(
      {
        tool: 'bundestag_search_documents',
        route: kind === 'paper' ? 'drucksache' : 'plenarprotokoll',
        schema: documentProjection,
        filters: native,
        limit,
        cursor,
        ...(proceedingId && { join: { proceedingId } }),
      },
      ctx,
    );
    return {
      ...page,
      ...(page.proceedingFound && { verifiedProceedingId: proceedingId }),
      ...searchContext(
        filters,
        page,
        'Check the kind, chamber and published number with bundestag_list_reference. Call bundestag_get_proceeding to inspect its document citations.',
      ),
    };
  },
});
