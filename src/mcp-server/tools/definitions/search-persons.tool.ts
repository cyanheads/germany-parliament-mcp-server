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
  title: 'Search German Parliamentary Persons',
  description:
    'Find people indexed by DIP, including members of the Bundestag, Bundesrat and federal government. Supply a name or electoral term. Use the returned ID with bundestag_search_activities.',
  annotations: readAnnotations,
  input: z
    .strictObject({
      term,
      name: personName,
      role: optionalText(
        'Whole German function or qualifier, such as MdB, matched case-insensitively. A term limits nested roles to that term and filters main-record matches by person coverage. DIP does not date the main-record function by term.',
      ),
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
    const { term } = filters;
    const role = filters.role?.toLocaleLowerCase('de');
    const matchesRole = (value: string | undefined) =>
      value !== undefined && value.toLocaleLowerCase('de') === role;
    const page = await getDipService().list<z.infer<typeof personSchema>>(
      {
        tool: 'bundestag_search_persons',
        route: 'person',
        schema: personProjection,
        filters: filters,
        limit,
        cursor,
        ...(role && {
          match: (row) =>
            row.functions?.some(matchesRole) === true ||
            row.functionQualifiers?.some(matchesRole) === true ||
            row.roles?.some(
              (entry) =>
                (matchesRole(entry.function) || matchesRole(entry.functionQualifier)) &&
                (term === undefined || entry.terms?.includes(term)),
            ) === true,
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
