/** @fileoverview Find German parliamentary proceedings by title, legislative status, subject, initiator, identifiers, or date. */
import { tool, z } from '@cyanheads/mcp-ts-core';
import { proceedingSummaryProjection, proceedingSummarySchema } from '@/dip-records/proceeding.js';
import { initiatorHint } from '@/reference/dip-vocabularies.js';
import { getDipService } from '@/services/dip/dip-service.js';
import {
  checkDateRange,
  dateInput,
  listErrors,
  listResultShape,
  optionalField,
  optionalText,
  pageInput,
  readAnnotations,
  searchContext,
  term,
} from '../lookup-fields.js';

export const searchProceedings = tool('bundestag_search_proceedings', {
  title: 'Search German Parliamentary Proceedings',
  description:
    'Find German parliamentary proceedings by title, legislative status, subject, initiator, identifiers, or date. Pass a result ID to bundestag_get_proceeding to follow its steps.',
  annotations: readAnnotations,
  input: z
    .strictObject({
      ...dateInput,
      term,
      proceedingType: optionalText('German proceeding type, such as Gesetzgebung.'),
      subjectArea: optionalText('DIP subject area, such as Recht.'),
      initiator: optionalText(
        `Exact German initiating body. ${initiatorHint} See bundestag_list_reference topic initiators.`,
      ),
      originator: optionalText(
        'Body credited on a linked printed paper, matched case-insensitively.',
      ),
      leadMinistry: optionalText(
        'German name of the lead federal ministry on a linked printed paper, matched case-insensitively.',
      ),
      consultationStatus: optionalText('German consultation status, such as Verkündet.'),
      title: optionalText('Word or phrase in the German proceeding title.'),
      descriptor: optionalText('German indexing descriptor, such as Klimaschutz.'),
      gestaNumber: optionalField(z.string().min(1).toUpperCase()).describe(
        'GESTA reference, preserving leading zeroes.',
      ),
      councilDocumentNumber: optionalText('EU Council document reference as printed in DIP.'),
      commissionDocumentNumber: optionalText(
        'European Commission document reference, such as COM(2024) 576 final, or an exact DIP reference such as (96) 93 endg.',
      ),
      promulgationCitation: optionalText('Promulgation reference in the Bundesgesetzblatt.'),
      ...pageInput,
    })
    .superRefine(checkDateRange),
  output: z.object({
    ...listResultShape,
    items: z.array(proceedingSummarySchema).describe('Matching proceedings on this page.'),
  }),
  errors: [...listErrors],
  async handler({ limit, cursor, ...filters }, ctx) {
    const page = await getDipService().list(
      {
        tool: 'bundestag_search_proceedings',
        route: 'vorgang',
        schema: proceedingSummaryProjection,
        filters: filters,
        limit,
        cursor,
      },
      ctx,
    );
    const hint =
      'Relax the title, date or controlled-value filter. See bundestag_list_reference topics proceedingTypes, subjectAreas, consultationStatuses, and initiators.';
    return {
      ...page,
      ...searchContext(filters, page, filters.initiator ? `${initiatorHint} ${hint}` : hint),
    };
  },
});
