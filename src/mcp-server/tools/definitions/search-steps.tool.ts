/**
 * @fileoverview Resolve an activity to the proceeding steps DIP links to it.
 * @module mcp-server/tools/definitions/search-steps
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { positionProjection, positionSchema } from '@/dip-records/position.js';
import { getDipService } from '@/services/dip/dip-service.js';
import {
  dipId,
  listErrors,
  listResultShape,
  pageInput,
  readAnnotations,
  searchContext,
} from '../lookup-fields.js';

const name = 'bundestag_search_steps';

/** Page the reverse links independently of the activity’s proceeding preview. */
export const searchSteps = tool(name, {
  title: 'Search German Parliamentary Steps by Activity',
  description:
    'List all proceeding steps linked to an activity from bundestag_search_activities. Pass proceedingId to bundestag_get_proceeding. For a cited printed range, pass the step’s id as positionId with the citation’s kind and documentId to bundestag_get_document.',
  annotations: readAnnotations,
  input: z.strictObject({
    activityId: dipId.describe('Positive decimal activity id from bundestag_search_activities.'),
    ...pageInput,
  }),
  output: z.object({
    ...listResultShape,
    items: z.array(positionSchema).describe('Steps linked to the activity on this page.'),
  }),
  errors: [...listErrors],
  async handler({ limit, cursor, ...filters }, ctx) {
    const page = await getDipService().list(
      { tool: name, route: 'vorgangsposition', schema: positionProjection, filters, limit, cursor },
      ctx,
    );
    return {
      ...page,
      ...searchContext(filters, page, 'Check the activity ID with bundestag_search_activities.'),
    };
  },
});
