/**
 * @fileoverview Empty-search recovery across DIP tools.
 * @module tests/tools/search-guidance
 */
import { expect, it } from 'vitest';
import { searchActivities } from '@/mcp-server/tools/definitions/search-activities.tool.js';
import { searchDocuments } from '@/mcp-server/tools/definitions/search-documents.tool.js';
import { searchPersons } from '@/mcp-server/tools/definitions/search-persons.tool.js';
import { searchProceedings } from '@/mcp-server/tools/definitions/search-proceedings.tool.js';
import { searchSteps } from '@/mcp-server/tools/definitions/search-steps.tool.js';
import { searchContext } from '@/mcp-server/tools/lookup-fields.js';
import { expectJsonParity, page, runToolContract, useDip } from '../helpers/dip.js';

const fetchDip = useDip();

it('distinguishes a pending scan from a completed walk with earlier hits', () => {
  const pending = { returnedCount: 0, matchedSoFar: 0, nextCursor: 'more' };
  expect(searchContext({ title: 'Wasser' }, pending)).toMatchObject({
    guidance: 'Continue with nextCursor to inspect further candidates.',
  });
  expect(
    searchContext({ title: 'Wasser' }, { returnedCount: 0, matchedSoFar: 1 }),
  ).not.toHaveProperty('guidance');
});

it.each([
  [
    searchProceedings,
    { leadMinistry: 'BM für Gesundheit', dateFrom: ' ' },
    ['Bundesministerium für Gesundheit'],
    ['title', 'date', 'initiator'],
  ],
  [
    searchProceedings,
    { title: 'Wasser', subjectArea: 'Daten', consultationStatus: 'Fertig' },
    ['German', 'subjectAreas', 'consultationStatuses'],
    ['initiators', 'proceedingTypes'],
  ],
  [
    searchProceedings,
    {
      councilDocumentNumber: '123/22',
      commissionDocumentNumber: 'COM(2022) 123',
      promulgationCitation: 'unknown',
      gestaNumber: 'A001',
    },
    [
      'identifiers',
      'councilDocumentNumber',
      'commissionDocumentNumber',
      'promulgationCitation',
      'gestaNumber',
    ],
    ['title', 'date'],
  ],
  [
    searchDocuments,
    { kind: 'paper', documentType: 'Kleine Anfragen', originator: 'Bund' },
    ['documentTypes', 'originator'],
    ['chamber', 'number', 'proceeding'],
  ],
  [
    searchDocuments,
    { kind: 'paper', documentNumber: 'BR-Drs. 999/22' },
    ['identifiers'],
    ['chamber', 'proceedingId'],
  ],
  [searchPersons, { name: 'Wasser' }, ['surname'], ['role', 'term', 'faction']],
  [
    searchPersons,
    { personId: '7', term: 20, role: 'Mitglied', faction: 'Grüne' },
    ['personId', 'terms', 'personRoles', 'personFactions'],
    ['surname'],
  ],
  [
    searchActivities,
    { personId: '6975', activityType: 'Reden' },
    ['personId', 'activityTypes'],
    ['date', 'step', 'document'],
  ],
  [
    searchSteps,
    { documentKind: 'paper', documentId: '42', chamber: 'BT', dateTo: '2022-06-01' },
    ['document ID', 'chamber', 'dateTo'],
    ['activityId', 'dateFrom'],
  ],
] as const)(
  'recommends changes only to the supplied filters for $1',
  async (tool, input, want, omit) => {
    fetchDip.mockImplementation(async () => page([], 'end', 0));
    const result = await runToolContract(tool, input);
    expectJsonParity(result);
    const { guidance } = tool.output.parse(result.structuredContent);
    for (const match of want) expect(guidance).toContain(match);
    for (const match of omit) expect(guidance).not.toContain(match);
  },
);

it('does not invent a filter for an empty browse', async () => {
  fetchDip.mockResolvedValueOnce(page([], 'end', 0));
  const result = await runToolContract(searchProceedings, { limit: 1, title: ' ' });
  expectJsonParity(result);
  expect(result.structuredContent).not.toHaveProperty('guidance');
});
