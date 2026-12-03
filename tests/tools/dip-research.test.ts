/** @fileoverview DIP research filters, record metadata, and citation contracts. */

import { JsonRpcErrorCode as Code } from '@cyanheads/mcp-ts-core/errors';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { expect, it } from 'vitest';
import { getDocument } from '@/mcp-server/tools/definitions/get-document.tool.js';
import { getProceeding } from '@/mcp-server/tools/definitions/get-proceeding.tool.js';
import { listReference } from '@/mcp-server/tools/definitions/list-reference.tool.js';
import { searchActivities } from '@/mcp-server/tools/definitions/search-activities.tool.js';
import { searchDocuments } from '@/mcp-server/tools/definitions/search-documents.tool.js';
import { searchPersons } from '@/mcp-server/tools/definitions/search-persons.tool.js';
import { searchProceedings } from '@/mcp-server/tools/definitions/search-proceedings.tool.js';
import {
  continuation,
  date,
  expectJsonParity,
  page,
  text,
  updatedAt,
  useDip,
} from '../helpers/dip.js';

const fetchDip = useDip();

it('advertises the DIP proceeding type for EU proposals', async () => {
  const result = await runToolContract(listReference, { topic: 'proceedingTypes' });
  expect(result.structuredContent).toMatchObject({
    examples: expect.arrayContaining([{ value: 'EU-Vorlage', englishGloss: 'EU proposal' }]),
  });
  expect(text(result)).toMatch(/EU\\?-Vorlage: EU proposal/);
  expect(fetchDip).not.toHaveBeenCalled();
});
const timestamp = { datum: date, aktualisiert: updatedAt };
const proceeding = {
  id: '77',
  titel: 'Vorlage',
  wahlperiode: 21,
  vorgangstyp: 'EU-Vorlage',
  ...timestamp,
};
const position = {
  id: '18',
  titel: 'Vorlage',
  vorgang_id: '77',
  vorgangsposition: 'Beratung',
  zuordnung: 'BT',
  ...timestamp,
};
const speech = {
  id: '31',
  titel: 'Rede',
  person_id: '42',
  aktivitaetsart: 'Rede',
  wahlperiode: 21,
  ...timestamp,
  dokumentart: 'Plenarprotokoll',
  fundstelle: { id: '5590', seite: '27680 D', anfangsseite: 27634, endseite: 27682 },
};
const paper = {
  id: '292869',
  titel: 'Anfrage',
  dokumentart: 'Drucksache',
  dokumentnummer: '21/9505',
  herausgeber: 'BT',
  ...timestamp,
  ressort: [{ titel: 'Bundesministerium der Justiz', federfuehrend: false }],
  autoren_anzahl: 18,
  autoren_anzeige: [{ id: '2134', titel: 'Martin Sichert, MdB', autor_titel: 'Martin Sichert' }],
  fundstelle: { anlagen: 'Abschrift; Stellungnahme', verteildatum: '2025-04-09' },
};

it('preserves citation locators and the ordered proceedings debated at a step', async () => {
  fetchDip.mockResolvedValueOnce(Response.json(proceeding)).mockResolvedValueOnce(
    page(
      [
        {
          ...position,
          fundstelle: { frage_nummer: '96, 97', top: 25, top_zusatz: 'a' },
          mitberaten: [
            {
              id: '51',
              titel: 'Entwurf',
              vorgangstyp: 'Gesetzgebung',
              vorgangsposition: 'Beratung',
            },
            { id: '52', titel: 'Antrag', vorgangstyp: 'Antrag', vorgangsposition: 'Überweisung' },
          ],
        },
      ],
      'end',
      1,
    ),
  );
  const result = await runToolContract(getProceeding, { proceedingId: '77', limit: 1 });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    positions: [
      {
        documentCitation: { questionNumber: '96, 97', agendaItem: 25, agendaItemSuffix: 'a' },
        jointlyDebated: [
          { id: '51', title: 'Entwurf', proceedingType: 'Gesetzgebung', positionName: 'Beratung' },
          { id: '52', title: 'Antrag', proceedingType: 'Antrag', positionName: 'Überweisung' },
        ],
      },
    ],
  });
});

it('keeps raw non-page activity locators and the enclosing range', async () => {
  fetchDip
    .mockResolvedValueOnce(
      page([{ ...speech, fundstelle: { ...speech.fundstelle, seite: 'C.4', top: 25 } }], 'one', 1),
    )
    .mockResolvedValueOnce(page([], 'one', 1));
  const result = await runToolContract(searchActivities, { personId: '42' });
  expect(result.structuredContent).toMatchObject({
    items: [
      { documentCitation: { page: 'C.4', startPage: 27634, endPage: 27682, agendaItem: 25 } },
    ],
  });
  expect(
    searchActivities.output.parse(result.structuredContent).items[0]?.documentCitation,
  ).not.toHaveProperty('activityPage');
  expectJsonParity(result);
});

it('matches main person roles while enforcing term coverage on nested roles', async () => {
  fetchDip
    .mockResolvedValueOnce(
      page(
        [
          {
            id: '986',
            titel: 'Olaf Scholz',
            nachname: 'Scholz',
            funktion: ['MdB', 'Bundesmin.'],
            fraktion: ['SPD'],
            wahlperiode: [20, 21],
          },
          {
            id: '8',
            titel: 'Wrong term',
            nachname: 'Example',
            person_roles: [
              { funktion: 'MdB', wahlperiode_nummer: [20] },
              { funktion: 'MdBR', wahlperiode_nummer: [21] },
            ],
          },
          {
            id: '9',
            titel: 'Matched qualifier',
            nachname: 'Example',
            person_roles: [{ funktionszusatz: 'MdB', wahlperiode_nummer: [21] }],
          },
        ],
        'one',
        3,
      ),
    )
    .mockResolvedValueOnce(page([], 'one', 3));
  const first = await runToolContract(searchPersons, { term: 21, role: 'MdB', limit: 1 });
  expect(first.structuredContent).toMatchObject({
    items: [{ id: '986', functions: ['MdB', 'Bundesmin.'], factions: ['SPD'], terms: [20, 21] }],
  });
  const second = await runToolContract(searchPersons, {
    term: 21,
    role: 'MdB',
    cursor: continuation(first),
  });
  expect(second.structuredContent).toMatchObject({ items: [{ id: '9' }], totalCount: 2 });
  expectJsonParity(first);
  expectJsonParity(second);
});

it('derives the protocol activity start independently of step boundaries', async () => {
  fetchDip
    .mockResolvedValueOnce(page([speech], 'one', 1))
    .mockResolvedValueOnce(page([], 'one', 1));
  const result = await runToolContract(searchActivities, { personId: '42' });
  expect(result.structuredContent).toMatchObject({
    items: [
      {
        documentCitation: {
          page: '27680 D',
          activityPage: 27680,
          activityQuadrant: 'D',
          startPage: 27634,
          endPage: 27682,
        },
      },
    ],
  });
  expectJsonParity(result);
});

it('retains consent, links, note, archive and the exact activity count', async () => {
  fetchDip
    .mockResolvedValueOnce(
      Response.json({
        ...proceeding,
        zustimmungsbeduerftigkeit: ['Nein, laut Entwurf', 'Nein, laut Verkündung'],
        vorgang_verlinkung: [
          {
            id: '301520',
            titel: 'Beschlussempfehlung',
            verweisung: 'Organstreitverfahren',
            wahlperiode: 20,
          },
        ],
        mitteilung: 'Dokument liegt nicht in deutscher Sprache vor',
        archiv: 'XX/165',
      }),
    )
    .mockResolvedValueOnce(page([{ ...position, aktivitaet_anzahl: 0 }], 'end', 1))
    .mockResolvedValueOnce(page([], 'end', 1));
  const result = await runToolContract(getProceeding, { proceedingId: '77' });
  expect(result.structuredContent).toMatchObject({
    proceeding: {
      consentRequirement: ['Nein, laut Entwurf', 'Nein, laut Verkündung'],
      linkedProceedings: [
        { id: '301520', title: 'Beschlussempfehlung', relation: 'Organstreitverfahren', term: 20 },
      ],
      note: 'Dokument liegt nicht in deutscher Sprache vor',
      archiveReference: 'XX/165',
    },
    positions: [{ activityCount: 0 }],
  });
  expectJsonParity(result);
});

it('exposes the same paper metadata and independent author count on search and text reads', async () => {
  fetchDip
    .mockResolvedValueOnce(page([paper], 'one', 1))
    .mockResolvedValueOnce(Response.json(paper))
    .mockResolvedValueOnce(Response.json({ ...paper, text: 'Frage' }));
  const expected = {
    ministries: [{ name: 'Bundesministerium der Justiz', lead: false }],
    authorPreview: [{ personId: '2134', title: 'Martin Sichert, MdB', name: 'Martin Sichert' }],
    authorCount: 18,
    citation: { attachments: 'Abschrift; Stellungnahme', distributionDate: '2025-04-09' },
  };
  const search = await runToolContract(searchDocuments, {
    kind: 'paper',
    documentNumber: '21/9505',
  });
  const read = await runToolContract(getDocument, { kind: 'paper', documentId: '292869' });
  expect(search.structuredContent).toMatchObject({ items: [expected] });
  expect(read.structuredContent).toMatchObject({ document: expected, text: 'Frage' });
  expectJsonParity(search);
  expectJsonParity(read);
});

it('selects protocol activities directly and binds the document pair to its cursor', async () => {
  fetchDip
    .mockResolvedValueOnce(page([speech, { ...speech, id: '32' }], 'a1', 2))
    .mockResolvedValueOnce(page([], 'a1', 2));
  const args = {
    documentKind: 'protocol',
    documentId: '05590',
    personId: '42',
    dateFrom: date,
    term: 21,
    limit: 1,
  };
  const first = await runToolContract(searchActivities, args);
  expect(first.structuredContent).toMatchObject({
    items: [{ id: '31' }],
    effectiveFilters: { documentKind: 'protocol', documentId: '5590' },
  });
  expectJsonParity(first);
  const cursor = continuation(first);
  const wrong = await runToolContract(searchActivities, { ...args, documentKind: 'paper', cursor });
  expect(wrong.structuredContent).toMatchObject({ error: { data: { reason: 'invalid_cursor' } } });
  expect(text(wrong)).toContain('Restart the same tool without its cursor');
  const next = await runToolContract(searchActivities, { ...args, cursor, limit: 2 });
  expect(next.structuredContent).toMatchObject({ items: [{ id: '32' }], totalCount: 2 });
  expectJsonParity(next);
  expect(Object.fromEntries(fetchDip.mock.calls[0]?.[0].searchParams ?? [])).toEqual({
    'f.plenarprotokoll': '5590',
    'f.person_id': '42',
    'f.datum.start': date,
    'f.wahlperiode': '21',
  });
});

it.each([{ documentKind: 'paper' }, { documentId: '42' }])(
  'rejects an incomplete document selector with a person filter',
  async (selector) => {
    const result = await runToolContract(searchActivities, { personId: '42', ...selector });
    expect(result.structuredContent).toMatchObject({ error: { code: Code.InvalidParams } });
    expect(text(result)).toContain('Supply documentKind and documentId together');
    expect(fetchDip).not.toHaveBeenCalled();
  },
);

it('accepts the document pair on its own and returns guidance for an empty selection', async () => {
  fetchDip.mockResolvedValueOnce(page([], 'empty', 0)).mockResolvedValueOnce(page([], 'empty', 0));
  const result = await runToolContract(searchActivities, {
    documentKind: 'protocol',
    documentId: '999999999',
  });
  expect(result.structuredContent).toMatchObject({
    items: [],
    totalCount: 0,
    effectiveFilters: { documentKind: 'protocol', documentId: '999999999' },
    guidance: expect.stringContaining('document ID'),
  });
  expectJsonParity(result);
  expect(fetchDip.mock.calls[0]?.[0].searchParams.get('f.plenarprotokoll')).toBe('999999999');
});

it('intersects a paper selection with a proceeding join and keeps authored records without pages', async () => {
  fetchDip
    .mockResolvedValueOnce(Response.json(proceeding))
    .mockResolvedValueOnce(page([position], 'steps', 1))
    .mockResolvedValueOnce(
      page(
        [
          {
            ...speech,
            dokumentart: 'Drucksache',
            aktivitaetsart: 'Kleine Anfrage',
            fundstelle: { id: '292869' },
          },
        ],
        'authors',
        1,
      ),
    )
    .mockResolvedValueOnce(page([], 'authors', 1))
    .mockResolvedValueOnce(page([], 'steps', 1));
  const result = await runToolContract(searchActivities, {
    documentKind: 'paper',
    documentId: '292869',
    proceedingId: '77',
    activityType: 'Kleine Anfrage',
  });
  expect(result.structuredContent).toMatchObject({
    items: [{ id: '31', documentCitation: { kind: 'paper' } }],
    totalCount: 1,
  });
  expect(
    searchActivities.output.parse(result.structuredContent).items[0]?.documentCitation,
  ).not.toHaveProperty('activityPage');
  expectJsonParity(result);
  expect(Object.fromEntries(fetchDip.mock.calls[2]?.[0].searchParams ?? [])).toEqual({
    'f.drucksache': '292869',
    'f.vorgangsposition_id': '18',
  });
});

it('tries both modern DIP Commission spellings and intersects with other filters', async () => {
  fetchDip
    .mockResolvedValueOnce(page([proceeding], 'one', 1))
    .mockResolvedValueOnce(page([], 'one', 1));
  const result = await runToolContract(searchProceedings, {
    commissionDocumentNumber: 'COM(2021) 55 final',
    councilDocumentNumber: '111/21',
    term: 21,
  });
  expect(result.structuredContent).toMatchObject({ items: [{ id: '77' }], totalCount: 1 });
  expectJsonParity(result);
  const params = fetchDip.mock.calls[0]?.[0].searchParams;
  expect(params?.getAll('f.kom')).toEqual(['(2021) 55 endg.', '(2021)55 endg.']);
  expect(params?.get('f.ratsdok')).toBe('111/21');
  expect(params?.get('f.wahlperiode')).toBe('21');
});

it.each(['(96) 93 endg.', '(2005) 305 endg./2'])(
  'passes exact DIP reference %s unchanged',
  async (reference) => {
    fetchDip
      .mockResolvedValueOnce(page([], 'empty', 0))
      .mockResolvedValueOnce(page([], 'empty', 0));
    const result = await runToolContract(searchProceedings, {
      commissionDocumentNumber: reference,
    });
    expect(result.structuredContent).toMatchObject({ items: [], totalCount: 0 });
    expectJsonParity(result);
    expect(fetchDip.mock.calls[0]?.[0].searchParams.getAll('f.kom')).toEqual([reference]);
  },
);

it('binds Commission references into continuation cursors', async () => {
  fetchDip
    .mockResolvedValueOnce(page([proceeding, { ...proceeding, id: '78' }], 'one', 2))
    .mockResolvedValueOnce(page([], 'one', 2));
  const first = await runToolContract(searchProceedings, {
    commissionDocumentNumber: '(2024) 576',
    limit: 1,
  });
  expectJsonParity(first);
  const cursor = continuation(first);
  const wrong = await runToolContract(searchProceedings, {
    commissionDocumentNumber: '(2024) 577',
    cursor,
  });
  expect(wrong.structuredContent).toMatchObject({ error: { data: { reason: 'invalid_cursor' } } });
  expect(text(wrong)).toContain('Restart the same tool without its cursor');
  const second = await runToolContract(searchProceedings, {
    commissionDocumentNumber: '(2024) 576',
    cursor,
  });
  expect(second.structuredContent).toMatchObject({ items: [{ id: '78' }], totalCount: 2 });
  expectJsonParity(second);
});
