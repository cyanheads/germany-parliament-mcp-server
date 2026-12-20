/** @fileoverview Trace parliamentary speeches, questions, motions, and authorship. */
import { tool, z } from '@cyanheads/mcp-ts-core';
import { activityProjection, activitySchema } from '@/dip-records/activity.js';
import { documentKindSchema } from '@/dip-records/citation.js';
import { getDipService } from '@/services/dip/dip-service.js';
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
  personName,
  readAnnotations,
  searchContext,
  term,
} from '../lookup-fields.js';

export const searchActivities = tool('bundestag_search_activities', {
  title: 'Search German Parliamentary Activities',
  description:
    'Find speeches, questions, motions, and authorship by person, proceeding, step, document, descriptor, or subject area. Find IDs with bundestag_search_persons, bundestag_search_proceedings, bundestag_get_proceeding (step id), or bundestag_search_documents. Narrow a paper by questionNumber. Proceeding previews may be incomplete. Pass an activity’s id as activityId to bundestag_search_steps for all linked steps.',
  annotations: readAnnotations,
  input: z
    .strictObject({
      ...dateInput,
      chamber,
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
      questionNumber: optionalText(
        'Question number within a paper, such as 53, A.16 or “96, 97”. DIP may return a grouped citation for a single number. Supply documentKind "paper" and documentId.',
      ),
      ...pageInput,
    })
    .superRefine((input, ctx) => {
      checkDateRange(input, ctx);
      if (input.questionNumber && (input.documentKind !== 'paper' || !input.documentId))
        ctx.addIssue({
          code: 'custom',
          path: ['questionNumber'],
          message: 'Supply documentKind "paper" and documentId with questionNumber.',
        });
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
    linkedProceedingNotice: z
      .string()
      .optional()
      .describe(
        'Activities with fewer proceeding links shown than DIP reports and how to retrieve their steps.',
      ),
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
    function emptyHint() {
      if (filters.descriptor || filters.subjectArea || filters.proceedingType)
        return 'Check the German descriptor or relax a filter. See bundestag_list_reference topics subjectAreas and proceedingTypes.';
      if (filters.personName)
        return 'Search by surname with bundestag_search_persons, then retry with its person ID and wider dates. Check any proceeding, step, or document filter.';
      if (filters.questionNumber)
        return 'Check the paper ID and questionNumber, or omit questionNumber to search across the paper.';
      return 'Check the selected person, proceeding, step, or document ID and broaden the activity type or date filters.';
    }

    const incomplete = page.items
      .filter(
        ({ linkedProceedingCount, linkedProceedingPreview }) =>
          linkedProceedingCount !== undefined &&
          linkedProceedingCount > (linkedProceedingPreview?.length ?? 0),
      )
      .map(({ id }) => id);
    return {
      ...page,
      ...(incomplete.length > 0 && {
        linkedProceedingNotice: `Incomplete proceeding previews for activity IDs ${incomplete.join(', ')}. Pass each ID separately as activityId to bundestag_search_steps.`,
      }),
      ...(page.proceedingFound && { verifiedProceedingId: proceedingId }),
      ...searchContext(filters, page, emptyHint()),
    };
  },
});
