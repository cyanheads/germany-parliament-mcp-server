/**
 * @fileoverview Search DIP proceeding steps across sittings, papers and activities.
 * @module mcp-server/tools/definitions/search-steps
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { positionProjection, positionSchema } from '@/dip-records/position.js';
import { getDipService } from '@/services/dip/dip-service.js';
import {
  chamber,
  checkDateRange,
  checkDocumentPair,
  dateInput,
  dipId,
  documentFilters,
  documentSelector,
  listErrors,
  listResultShape,
  optionalField,
  optionalText,
  pageInput,
  readAnnotations,
  searchContext,
  term,
  titleFilter,
} from '../lookup-fields.js';

const name = 'bundestag_search_steps';

/** Use the position endpoint so a sitting can span many proceedings. */
export const searchSteps = tool(name, {
  title: 'Search German Parliamentary Steps',
  description:
    'Find steps across proceedings. Supply at least one filter. Use a protocol ID and documentKind protocol for a sitting’s decisions, or activityId from bundestag_search_activities for all its linked steps. Pass proceedingId to bundestag_get_proceeding. For cited pages, pass the step’s id as positionId with the citation’s kind and documentId to bundestag_get_document.',
  annotations: readAnnotations,
  input: z
    .strictObject({
      activityId: optionalField(dipId).describe(
        'Positive decimal activity id from bundestag_search_activities.',
      ),
      ...documentSelector,
      chamber,
      term,
      ...dateInput,
      proceedingType: optionalText(
        'German proceeding type. See bundestag_list_reference topic proceedingTypes.',
      ),
      documentType: optionalText('German printed paper type, such as Gesetzentwurf.'),
      title: titleFilter('step'),
      originator: optionalText('Body credited as originator of the step.'),
      leadMinistry: optionalText('Full German name of the lead ministry on the step.'),
      ...pageInput,
    })
    .superRefine((input, ctx) => {
      checkDateRange(input, ctx);
      checkDocumentPair(input, ctx);
      const { limit, cursor, ...filters } = input;
      if (!Object.values(filters).some((value) => value !== undefined))
        ctx.addIssue({
          code: 'custom',
          message: 'Supply activityId, a document pair or another step filter.',
        });
    }),
  output: z.object({
    ...listResultShape,
    items: z.array(positionSchema).describe('Matching proceeding steps on this page.'),
  }),
  errors: [...listErrors],
  async handler({ limit, cursor, ...filters }, ctx) {
    const page = await getDipService().list(
      {
        tool: name,
        route: 'vorgangsposition',
        schema: positionProjection,
        filters: documentFilters(filters),
        limit,
        cursor,
      },
      ctx,
    );
    return {
      ...page,
      ...searchContext(filters, page),
    };
  },
});
