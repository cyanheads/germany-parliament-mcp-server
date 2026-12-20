/** @fileoverview Find people indexed by DIP, including members of the Bundestag, Bundesrat and federal government. */
import { tool, z } from '@cyanheads/mcp-ts-core';
import { personProjection, personSchema } from '@/dip-records/person.js';
import { getDipService } from '@/services/dip/dip-service.js';
import {
  dipId,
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

function matchesValue(value: string | undefined, normalized: string) {
  return value?.toLocaleLowerCase('de') === normalized;
}

export const searchPersons = tool('bundestag_search_persons', {
  title: 'Search German Parliamentary Persons',
  description:
    'Find people indexed by DIP, including members of the Bundestag, Bundesrat and federal government. Supply a personId, name or electoral term. Use the returned ID with bundestag_search_activities.',
  annotations: readAnnotations,
  input: z
    .strictObject({
      term,
      personId: optionalField(dipId).describe(
        'DIP person ID from an activity or a paper’s authorPreview. Additional filters narrow this lookup.',
      ),
      name: personName,
      role: optionalText(
        'Whole German function or qualifier, such as MdB, matched case-insensitively. A term limits nested roles to that term and filters main-record matches by person coverage. DIP does not date the main-record function by term.',
      ),
      faction: optionalText(
        'Whole German faction, matched case-insensitively. A term scopes nested roles. Main-record factions are undated. See bundestag_list_reference topic personFactions.',
      ),
      ...pageInput,
    })
    .refine((input) => !!input.personId || !!input.name || !!input.term, {
      message: 'Supply a name or an electoral term, or look up a person by personId.',
    }),
  output: z.object({
    ...listResultShape,
    items: z.array(personSchema).describe('Matching persons on this page.'),
  }),
  errors: [...listErrors],
  async handler({ limit, cursor, ...filters }, ctx) {
    const { term } = filters;
    const role = filters.role?.toLocaleLowerCase('de');
    const faction = filters.faction?.toLocaleLowerCase('de');
    const page = await getDipService().list<z.infer<typeof personSchema>>(
      {
        tool: 'bundestag_search_persons',
        route: 'person',
        schema: personProjection,
        filters,
        limit,
        cursor,
        ...((role || faction) && {
          match: (row) => {
            const roles = row.roles?.filter(
              (entry) => term === undefined || entry.terms?.includes(term),
            );
            if (role) {
              const matchesRole = (value: string | undefined) => matchesValue(value, role);
              if (
                !row.functions?.some(matchesRole) &&
                !row.functionQualifiers?.some(matchesRole) &&
                !roles?.some(
                  (entry) => matchesRole(entry.function) || matchesRole(entry.functionQualifier),
                )
              ) {
                return false;
              }
            }
            if (!faction) return true;
            const matchesFaction = (value: string | undefined) => matchesValue(value, faction);
            return (
              row.factions?.some(matchesFaction) ||
              (roles?.some((entry) => matchesFaction(entry.faction)) ?? false)
            );
          },
        }),
      },
      ctx,
    );
    const hint = faction
      ? 'Try a surname alone or remove the faction, role, or term. See bundestag_list_reference topic personFactions.'
      : 'Try a surname alone or remove the role or term. Call bundestag_list_reference for German role examples.';
    return {
      ...page,
      ...searchContext(
        filters,
        page,
        filters.personId ? `Check personId before combining it with other filters. ${hint}` : hint,
      ),
    };
  },
});
