/** @fileoverview Find people indexed by DIP, including members of the Bundestag, Bundesrat and federal government. */
import { tool, z } from '@cyanheads/mcp-ts-core';
import { personProjection, personSchema } from '@/dip-records/person.js';
import { getDipService } from '@/services/dip/dip-service.js';
import {
  listErrors,
  listResultShape,
  optionalText,
  pageInput,
  personName,
  readAnnotations,
  searchContext,
  term,
} from '../lookup-fields.js';

export const searchPersons = tool('bundestag_search_persons', {
  description:
    'Find people indexed by DIP, including members of the Bundestag, Bundesrat and federal government. Supply a name or electoral term. Use the returned ID with bundestag_search_activities.',
  annotations: readAnnotations,
  input: z
    .strictObject({
      term,
      name: personName,
      role: optionalText('Exact German role, such as MdB, within the requested term.'),
      ...pageInput,
    })
    .refine((input) => !!input.name || !!input.term, {
      message: 'Supply a name or an electoral term.',
    }),
  output: z.object({
    ...listResultShape,
    items: z.array(personSchema).describe('Matching persons on this page.'),
  }),
  errors: [...listErrors],
  async handler({ limit, cursor, ...filters }, ctx) {
    const page = await getDipService().list<z.infer<typeof personSchema>>(
      {
        tool: 'bundestag_search_persons',
        route: 'person',
        schema: personProjection,
        filters: filters,
        limit,
        cursor,
        ...(filters.role && {
          match: (row) =>
            row.roles?.some(
              (role) =>
                role.function === filters.role &&
                (!filters.term || role.terms?.includes(filters.term)),
            ) ?? false,
        }),
      },
      ctx,
    );
    return {
      ...page,
      ...searchContext(
        filters,
        page,
        'Try a surname alone or remove the role or term. Call bundestag_list_reference for German role examples.',
      ),
    };
  },
});
