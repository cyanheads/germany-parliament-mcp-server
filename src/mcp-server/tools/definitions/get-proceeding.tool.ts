/**
 * @fileoverview Read a DIP proceeding and page its chronological steps.
 * @module mcp-server/tools/definitions/get-proceeding
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { positionProjection, positionSchema } from '@/dip-records/position.js';
import { proceedingProjection, proceedingSchema } from '@/dip-records/proceeding.js';
import {
  DIP_ATTRIBUTION,
  DIP_ERRORS,
  limitNotice,
  listMetadataShape,
} from '@/services/dip/dip-contract.js';
import { normalizeDipId } from '@/services/dip/dip-query.js';
import { getDipService } from '@/services/dip/dip-service.js';
import {
  chamber,
  creditShape,
  dipIdReference,
  listErrors,
  pageInput,
  readAnnotations,
} from '../lookup-fields.js';

const name = 'bundestag_get_proceeding';

/** Read proceeding metadata and a page of DIP positions. */
export const getProceeding = tool(name, {
  title: 'Get a German Parliamentary Proceeding',
  description:
    'Read a DIP proceeding and page its chronological steps, optionally by chamber. Pass a step’s id as positionId to bundestag_search_activities for its activities, or to bundestag_get_document with the document kind and ID for the cited printed pages.',
  annotations: readAnnotations,
  input: z.strictObject({
    proceedingId: dipIdReference.describe(
      'Positive decimal proceeding ID from bundestag_search_proceedings.',
    ),
    chamber,
    ...pageInput,
  }),
  output: z.object({
    ...creditShape,
    ...z.object(listMetadataShape).partial().shape,
    found: z.boolean().describe('Whether DIP contains the proceeding.'),
    effectiveFilters: z
      .object({
        proceedingId: z.string().describe('Normalized DIP proceeding ID.'),
        chamber: z.string().optional().describe('Chamber applied to the steps.'),
      })
      .describe('Normalized proceeding ID and optional step filter.'),
    proceeding: proceedingSchema.optional().describe('Unfiltered proceeding metadata.'),
    positions: z.array(positionSchema).optional().describe('Chronological steps on this page.'),
    guidance: z
      .string()
      .optional()
      .describe('How to recover from a missing proceeding or empty page.'),
  }),
  errors: [{ ...DIP_ERRORS.invalid_reference, thrownBy: 'service' }, ...listErrors],
  async handler({ proceedingId, chamber, limit, cursor }, ctx) {
    const filters = { proceedingId: normalizeDipId(proceedingId), ...(chamber && { chamber }) };
    const service = getDipService();
    const proceeding = await service.get(
      'vorgang',
      filters.proceedingId,
      proceedingProjection,
      ctx,
    );
    const credit = {
      ...DIP_ATTRIBUTION,
      processing: 'DIP proceeding and position metadata presented with English field labels.',
      effectiveFilters: filters,
    };
    if (!proceeding) {
      return {
        ...credit,
        found: false,
        ...limitNotice(limit, 'rows'),
        guidance: 'Call bundestag_search_proceedings to find the current DIP proceeding ID.',
      };
    }
    const { items, ...page } = await service.list(
      {
        tool: name,
        route: 'vorgangsposition',
        schema: positionProjection,
        filters,
        limit,
        cursor,
      },
      ctx,
    );
    if (
      items.some(
        (step) =>
          step.proceedingId !== filters.proceedingId || (chamber && step.chamber !== chamber),
      )
    ) {
      throw ctx.fail(
        'dip_invalid_response',
        'DIP returned a step outside the requested proceeding or chamber.',
        {
          proceedingId: filters.proceedingId,
        },
      );
    }
    const guidance =
      chamber && page.matchedSoFar === 0 && !page.nextCursor
        ? 'No steps matched. Omit chamber to view steps from all chambers.'
        : undefined;
    return {
      ...credit,
      found: true,
      proceeding,
      positions: items,
      ...page,
      ...(guidance && { guidance }),
    };
  },
});
