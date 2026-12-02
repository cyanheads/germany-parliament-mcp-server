/** @fileoverview Trace parliamentary speeches, questions and motions by person or proceeding. */
import { tool, z } from '@cyanheads/mcp-ts-core';
import { activityProjection, activitySchema } from '@/dip-records/activity.js';
import { documentKindSchema } from '@/dip-records/citation.js';
import { getDipService } from '@/services/dip/dip-service.js';
import {
  checkDateRange,
  dateInput,
  dipId,
  joinedResultShape,
  listErrors,
  listResultShape,
  optionalField,
  optionalText,
  pageInput,
  personName,
  readAnnotations,
  searchContext,
  term,
} from '../lookup-fields.js';

export const searchActivities = tool('bundestag_search_activities', {
  title: 'Search German Parliamentary Activities',
  description:
    'Trace parliamentary speeches, questions, motions, and authorship by person, proceeding, or document. Use one person selector at a time: a person ID from bundestag_search_persons or a surname-first name. Use a proceeding ID from bundestag_search_proceedings or a paper or protocol’s kind and DIP ID from bundestag_search_documents.',
  annotations: readAnnotations,
  input: z
    .strictObject({
      ...dateInput,
      term,
      personId: optionalField(dipId).describe(
        'DIP person ID returned by bundestag_search_persons.',
      ),
      personName,
      activityType: optionalText('Exact German activity type, such as Rede.'),
      proceedingId: optionalField(dipId).describe(
        'Limit activities to positions in this proceeding.',
      ),
      documentKind: optionalField(documentKindSchema).describe(
        'Kind of the document selected by documentId.',
      ),
      documentId: optionalField(dipId).describe(
        'DIP document ID from bundestag_search_documents. Supply documentKind with it.',
      ),
      ...pageInput,
    })
    .superRefine((input, ctx) => {
      checkDateRange(input, ctx);
      if (Boolean(input.documentKind) !== Boolean(input.documentId))
        ctx.addIssue({ code: 'custom', message: 'Supply documentKind and documentId together.' });
      if (
        (!input.personId && !input.personName && !input.proceedingId && !input.documentId) ||
        (input.personId && input.personName)
      )
        ctx.addIssue({
          code: 'custom',
          message: 'Use a person ID or a surname-first name, or select a proceeding or document.',
        });
    }),
  output: z.object({
    ...listResultShape,
    ...joinedResultShape,
    items: z.array(activitySchema).describe('Matching activities on this page.'),
  }),
  errors: [...listErrors],
  async handler({ limit, cursor, ...filters }, ctx) {
    const { proceedingId, documentKind, documentId, ...native } = filters;
    const page = await getDipService().list<z.infer<typeof activitySchema>>(
      {
        tool: 'bundestag_search_activities',
        route: 'aktivitaet',
        schema: activityProjection,
        filters: {
          ...native,
          ...(documentKind === 'paper' && { paperId: documentId }),
          ...(documentKind === 'protocol' && { protocolId: documentId }),
        },
        limit,
        cursor,
        ...(proceedingId && { join: { proceedingId } }),
        ...(filters.activityType && { match: (row) => row.activityType === filters.activityType }),
      },
      ctx,
    );
    return {
      ...page,
      ...(page.proceedingFound && { verifiedProceedingId: proceedingId }),
      ...searchContext(
        filters,
        page,
        filters.personName
          ? 'Search by surname with bundestag_search_persons, then retry with its person ID and wider dates. Check any proceeding or document filter.'
          : 'Check the selected person, proceeding, or document ID and broaden the activity type or date filters.',
      ),
    };
  },
});
