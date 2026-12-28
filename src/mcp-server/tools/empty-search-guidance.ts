/**
 * @fileoverview Recovery for completed DIP searches with no matches.
 * @module mcp-server/tools/empty-search-guidance
 */
import { dipVocabularies, initiatorHint } from '@/reference/dip-vocabularies.js';

const topics = new Map<string, string>(
  Object.entries(dipVocabularies).map(([topic, { filter }]) => [filter, topic]),
);
const identifiers = new Set([
  'documentNumber',
  'gestaNumber',
  'commissionDocumentNumber',
  'councilDocumentNumber',
  'promulgationCitation',
]);
const hints = new Map([
  ['name', 'Try the surname alone.'],
  ['personName', 'Check the surname with bundestag_search_persons.'],
  ['personId', 'Check personId with bundestag_search_persons.'],
  ['proceedingId', 'Check proceedingId with bundestag_search_proceedings.'],
  ['positionId', 'Check the step ID with bundestag_get_proceeding.'],
  ['activityId', 'Check the activity ID with bundestag_search_activities.'],
  ['documentId', 'Check the document ID and documentKind with bundestag_search_documents.'],
  ['kind', 'Check the document kind.'],
  ['questionNumber', 'Check questionNumber or omit it to search the entire paper.'],
  ['leadMinistry', 'Use the full German ministry name, such as Bundesministerium für Gesundheit.'],
  ['title', 'Try shorter or different German words in the title.'],
  ['descriptor', 'Check the German descriptor.'],
  ['originator', 'Check the German name of the originator.'],
  ['initiator', initiatorHint],
  ['term', 'Check the electoral term.'],
]);

/** Use public input keys before number parsing infers a chamber or a join changes the keys. */
export function emptySearchGuidance(filters: Record<string, string | number | undefined>) {
  const advice: string[] = [];
  const references = new Set<string>();
  for (const [key, value] of Object.entries(filters)) {
    if (value === undefined || key === 'documentKind') continue;
    const topic = topics.get(key);
    if (topic) references.add(topic);
    if (key === 'term') references.add('terms');
    if (identifiers.has(key)) references.add('identifiers');
    advice.push(
      hints.get(key) ?? (topic ? `Use a whole German value for ${key}.` : `Check ${key}.`),
    );
  }
  if (references.size)
    advice.push(`See bundestag_list_reference for ${[...references].join(', ')}.`);
  return advice.join(' ');
}
