/** @fileoverview Trace parliamentary speeches, questions, motions, and authorship. */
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
    'Find speeches, questions, motions, and authorship by person, proceeding, step, document, descriptor, or subject area. Find IDs with bundestag_search_persons, bundestag_search_proceedings, bundestag_get_proceeding (step id), or bundestag_search_documents.',
  annotations: readAnnotations,
  input: z
    .strictObject({
      ...dateInput,
      term,
      descriptor: optionalText('German indexing descriptor, such as Klimaschutz.'),
      subjectArea: optionalText(
        'DIP subject area. See bundestag_list_reference topic subjectAreas.',
      ),
      proceedingType: optionalText(
        'German proceeding type. See bundestag_list_reference topic proceedingTypes.',
      ),
      personId: optionalField(dipId).describe(
        'DIP person ID returned by bundestag_search_persons.',
      ),
      personName,
      activityType: optionalText(
        'Whole German activity type, such as Rede, matched case-insensitively.',
      ),
      proceedingId: optionalField(dipId).describe(
        'Limit activities to positions in this proceeding.',
      ),
      positionId: optionalField(dipId).describe(
        'Limit activities to this step id from bundestag_get_proceeding. Omit proceedingId.',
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
      if (input.proceedingId && input.positionId)
        ctx.addIssue({ code: 'custom', message: 'Supply either proceedingId or positionId.' });
      if (
        (!input.personId &&
          !input.personName &&
          !input.proceedingId &&
          !input.positionId &&
          !input.documentId &&
          !input.descriptor &&
          !input.subjectArea) ||
        (input.personId && input.personName)
      )
        ctx.addIssue({
          code: 'custom',
          message:
            'Use a person ID or surname-first name, or supply a proceeding, step, document, descriptor, or subject area.',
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
    const activityType = filters.activityType?.toLocaleLowerCase('de');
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
        ...(activityType && {
          match: (row) => row.activityType.toLocaleLowerCase('de') === activityType,
        }),
      },
      ctx,
    );
    return {
      ...page,
      ...(page.proceedingFound && { verifiedProceedingId: proceedingId }),
      ...searchContext(
        filters,
        page,
        filters.descriptor || filters.subjectArea || filters.proceedingType
          ? 'Check the German descriptor or relax a filter. See bundestag_list_reference topics subjectAreas and proceedingTypes.'
          : filters.personName
            ? 'Search by surname with bundestag_search_persons, then retry with its person ID and wider dates. Check any proceeding, step, or document filter.'
            : 'Check the selected person, proceeding, step, or document ID and broaden the activity type or date filters.',
      ),
    };
  },
});
