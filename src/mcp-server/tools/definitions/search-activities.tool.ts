/** @fileoverview Trace parliamentary speeches, questions and motions by person or proceeding. */
import { tool, z } from '@cyanheads/mcp-ts-core';
import { activityProjection, activitySchema } from '@/dip-records/activity.js';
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
  description:
    'Trace parliamentary speeches, questions and motions by person or proceeding. Supply a person ID from bundestag_search_persons, a surname-first name, or a proceeding ID from bundestag_search_proceedings. Use one person selector at a time.',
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
      ...pageInput,
    })
    .superRefine((input, ctx) => {
      checkDateRange(input, ctx);
      if (
        (!input.personId && !input.personName && !input.proceedingId) ||
        (input.personId && input.personName)
      )
        ctx.addIssue({
          code: 'custom',
          message: 'Use a person ID or a surname-first name, or select a proceeding.',
        });
    }),
  output: z.object({
    ...listResultShape,
    ...joinedResultShape,
    items: z.array(activitySchema).describe('Matching activities on this page.'),
  }),
  errors: [...listErrors],
  async handler({ limit, cursor, ...filters }, ctx) {
    const { proceedingId, ...native } = filters;
    const page = await getDipService().list<z.infer<typeof activitySchema>>(
      {
        tool: 'bundestag_search_activities',
        route: 'aktivitaet',
        schema: activityProjection,
        filters: native,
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
        'Search by surname with bundestag_search_persons, then retry with its person ID and wider dates.',
      ),
    };
  },
});
