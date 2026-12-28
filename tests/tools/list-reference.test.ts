/** tests/tools/list-reference.test.ts — static reference topics and their rendered records. */

import { JsonRpcErrorCode as Code } from '@cyanheads/mcp-ts-core/errors';
import { escapeMarkdownInline } from '@cyanheads/mcp-ts-core/utils';
import { expect, it } from 'vitest';
import { listReference } from '@/mcp-server/tools/definitions/list-reference.tool.js';
import { runToolContract, text, useDip } from '../helpers/dip.js';

const fetchDip = useDip();

it('keeps term notes separate from searchable initiator values', async () => {
  const result = await runToolContract(listReference, { topic: 'initiators' });
  const data = listReference.output.parse(result.structuredContent);
  expect(data.examples).toContainEqual({
    value: 'Fraktion DIE LINKE',
    englishGloss: 'The Left parliamentary group',
  });
  expect(text(result)).toContain('Fraktion DIE LINKE: The Left parliamentary group');
  for (const phrase of ['Kleine Anfrage', '19, 20 and 21', 'Gruppe Die Linke', 'Länder']) {
    expect(data.note).toContain(phrase);
    expect(text(result)).toContain(phrase);
  }
  expect(fetchDip).not.toHaveBeenCalled();
});

it('lists all terms in date order, including the open term', async () => {
  const result = await runToolContract(listReference, { topic: 'terms' });
  expect(result.isError).not.toBe(true);
  const data = listReference.output.parse(result.structuredContent);
  expect(data.terms?.map(({ term }) => term)).toEqual(Array.from({ length: 21 }, (_, i) => i + 1));
  expect(data.terms?.at(-1)).toEqual({ term: 21, startDate: '2025-03-25' });
  expect(data.terms?.find(({ term }) => term === 20)).toEqual({
    term: 20,
    startDate: '2021-10-26',
    endDate: '2025-03-25',
  });
  for (const row of data.terms ?? []) {
    expect(text(result)).toContain(
      `- ${row.term}: ${row.startDate}${row.endDate ? ` to ${row.endDate}` : ''}`,
    );
  }
  expect(text(result)).toContain(data.referenceUrl);
  expect(fetchDip).not.toHaveBeenCalled();
});

it.each([
  ['proceedingTypes', 'proceedingType', 'Gesetzgebung', 'Legislation'],
  ['consultationStatuses', 'consultationStatus', 'Beantwortet', 'Answered'],
  ['subjectAreas', 'subjectArea', 'Recht', 'Law'],
  ['documentTypes', 'documentType', 'Kleine Anfrage', 'Minor interpellation'],
  ['activityTypes', 'activityType', 'Rede', 'Speech'],
  ['personRoles', 'role', 'MdB', 'Member of the Bundestag'],
  ['personFactions', 'faction', 'fraktionslos', 'Unaffiliated'],
  ['initiators', 'initiator', 'Fraktion der SPD', 'SPD parliamentary group'],
] as const)(
  'presents %s as a non-exhaustive vocabulary',
  async (topic, filter, value, englishGloss) => {
    const result = await runToolContract(listReference, { topic });
    expect(result.isError).not.toBe(true);
    expect(result.structuredContent).toMatchObject({
      topic,
      filter,
      examples: expect.arrayContaining([{ value, englishGloss }]),
    });
    expect(text(result)).toContain('non-exhaustive');
    expect(text(result)).toContain(`Filter: ${filter}`);
    expect(text(result)).toContain(`${value}: ${englishGloss}`);
    expect(fetchDip).not.toHaveBeenCalled();
  },
);

it.each([
  ['subjectAreas', ['Migration und Aufenthaltsrecht', 'Energie', 'Wirtschaft']],
  [
    'proceedingTypes',
    [
      'Große Anfrage',
      'Mündliche Frage',
      'Rechtsverordnung',
      'Bericht, Gutachten, Programm',
      'Entschließungsantrag BT',
    ],
  ],
  [
    'consultationStatuses',
    ['Angenommen', 'Abgelehnt', 'Erledigt durch Ablauf der Wahlperiode', 'Zurückgezogen'],
  ],
  [
    'initiators',
    [
      'Fraktion Bündnis 90/Die Grünen',
      'Gruppe Die Linke',
      'Gruppe BSW',
      'Bundesregierung',
      'Bundestag',
      'Europäische Kommission',
      'Baden-Württemberg',
      'Bayern',
      'Berlin',
      'Brandenburg',
      'Bremen',
      'Hamburg',
      'Hessen',
      'Mecklenburg-Vorpommern',
      'Niedersachsen',
      'Nordrhein-Westfalen',
      'Rheinland-Pfalz',
      'Saarland',
      'Sachsen',
      'Sachsen-Anhalt',
      'Schleswig-Holstein',
      'Thüringen',
    ],
  ],
  ['personFactions', ['DIE LINKE', 'Die Linke (Gruppe)', 'BSW (Gruppe)']],
] as const)('lists verified %s spellings on both surfaces', async (topic, values) => {
  const result = await runToolContract(listReference, { topic });
  const data = listReference.output.parse(result.structuredContent);
  expect(data.examples?.map(({ value }) => value)).toEqual(expect.arrayContaining([...values]));
  if (topic === 'subjectAreas') expect(data.examples).toHaveLength(28);
  for (const value of values) expect(text(result)).toContain(`- ${escapeMarkdownInline(value)}:`);
  expect(fetchDip).not.toHaveBeenCalled();
});

it('provides canonical number examples and reusable attribution', async () => {
  const identifiers = await runToolContract(listReference, { topic: 'identifiers' });
  expect(identifiers.structuredContent).toMatchObject({
    identifiers: expect.arrayContaining([
      expect.objectContaining({ example: 'BR-Drs. zu702/26' }),
      expect.objectContaining({ example: 'BR-PlPr. 1050' }),
      expect.objectContaining({ example: 'BT-PlPr. 19/219' }),
      expect.objectContaining({ example: '16776/24' }),
      expect.objectContaining({ example: 'COM(2024) 576' }),
      expect.objectContaining({ example: 'BGBl I 2024, 324' }),
    ]),
  });
  expect(text(identifiers)).toContain('zu702/26');
  expect(text(identifiers)).toContain('1050');
  for (const example of ['16776/24', 'COM(2024) 576', 'BGBl I 2024, 324']) {
    expect(text(identifiers)).toContain(escapeMarkdownInline(example));
  }
  const attribution = await runToolContract(listReference, { topic: 'attribution' });
  expect(attribution.structuredContent).toMatchObject({
    source: 'Deutscher Bundestag/Bundesrat – DIP',
    sourceUrl: 'https://dip.bundestag.de/',
    referenceUrl: 'https://dip.bundestag.de/documents/nutzungsbedingungen_dip.pdf',
    reuseGuidance: expect.arrayContaining([expect.stringContaining('commercial reuse')]),
  });
  expect(text(attribution)).toContain(
    'https://dip.bundestag.de/documents/nutzungsbedingungen_dip.pdf',
  );
  expect(text(attribution)).toContain('free of charge');
  expect(fetchDip).not.toHaveBeenCalled();
});

it('rejects an unknown topic in both response surfaces', async () => {
  const result = await runToolContract(listReference, { topic: 'committees' as never });
  expect(result).toMatchObject({
    isError: true,
    structuredContent: { error: { code: Code.InvalidParams } },
  });
  expect(text(result)).toContain('bundestag_list_reference');
  expect(fetchDip).not.toHaveBeenCalled();
});

it('rejects unknown arguments in both response surfaces', async () => {
  const args = { topic: 'terms', term: 21 } as const;
  const result = await runToolContract(listReference, args);
  expect(result).toMatchObject({
    isError: true,
    structuredContent: { error: { code: Code.InvalidParams } },
  });
  expect(text(result)).toContain('bundestag_list_reference');
  expect(fetchDip).not.toHaveBeenCalled();
});
