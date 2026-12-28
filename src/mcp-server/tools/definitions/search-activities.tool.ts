/** @fileoverview Trace parliamentary speeches, questions, motions, and authorship. */
import { tool, z } from '@cyanheads/mcp-ts-core';
import {
  activityProjection,
  activitySchema,
  groupActivityLinks,
  linkedProceedingsSchema,
} from '@/dip-records/activity.js';
import { getDipService } from '@/services/dip/dip-service.js';
import {
  chamber,
  checkDateRange,
  checkDocumentPair,
  dateInput,
  dipId,
  documentFilters,
  documentSelector,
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
    'Find speeches, questions, motions, and authorship by person, proceeding, step, document, descriptor, or subject area. Find IDs with bundestag_search_persons, bundestag_search_proceedings, bundestag_get_proceeding (step id), or bundestag_search_documents. Narrow a paper by questionNumber. linkedProceedings groups previews on this page. Previews may be incomplete. Pass each activity’s id as activityId to bundestag_search_steps for its own steps.',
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
      ...documentSelector,
      questionNumber: optionalText(
        'Question number within a paper, such as 53, Frage 53., A.16, 51-53 or “96, 97”. DIP may return a grouped citation for a single number. Supply documentKind "paper" and documentId.',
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
      checkDocumentPair(input, ctx);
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
    linkedProceedings: linkedProceedingsSchema,
    items: z.array(activitySchema).describe('Matching activities on this page.'),
  }),
  errors: [...listErrors],
  async handler({ limit, cursor, ...filters }, ctx) {
    const { proceedingId, ...native } = filters;
    const activityType = filters.activityType?.toLocaleLowerCase('de');
    const { resolvedName, ...page } = await getDipService().list<
      z.infer<typeof activityProjection>
    >(
      {
        tool: 'bundestag_search_activities',
        route: 'aktivitaet',
        schema: activityProjection,
        filters: documentFilters(native),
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
      ...groupActivityLinks(page.items),
      ...(page.proceedingFound && { verifiedProceedingId: proceedingId }),
      ...searchContext({ ...filters, personName: resolvedName }, page),
    };
  },
});
