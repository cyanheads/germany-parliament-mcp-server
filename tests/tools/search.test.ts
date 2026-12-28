/** tests/tools/search.test.ts — public DIP search contracts across MCP result surfaces. */

import { JsonRpcErrorCode as Code } from '@cyanheads/mcp-ts-core/errors';
import { describe, expect, it, vi } from 'vitest';
import { searchActivities } from '@/mcp-server/tools/definitions/search-activities.tool.js';
import { searchDocuments } from '@/mcp-server/tools/definitions/search-documents.tool.js';
import { searchPersons } from '@/mcp-server/tools/definitions/search-persons.tool.js';
import { searchProceedings } from '@/mcp-server/tools/definitions/search-proceedings.tool.js';
import {
  continuation,
  date,
  expectJsonParity,
  page,
  runToolContract,
  text,
  updatedAt,
  useDip,
} from '../helpers/dip.js';

const fetchDip = useDip();

function expectCountChange(
  result: Parameters<typeof expectJsonParity>[0],
  endpoint: string,
  first: number,
  latest: number,
) {
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    countNotice: expect.stringContaining(`${endpoint} query (first ${first}, latest ${latest})`),
  });
  for (const field of ['totalCount', 'candidateCount', 'candidateCountScope']) {
    expect(result.structuredContent).not.toHaveProperty(field);
  }
}

function proceeding(id: string) {
  return {
    id,
    titel: 'Schutz von Küsten & Gewässern',
    wahlperiode: 21,
    vorgangstyp: 'Gesetzgebung',
    aktualisiert: updatedAt,
    datum: date,
    initiative: ['Bundesregierung', 'Bundesrat'],
    beratungsstand: 'Verkündet',
    sachgebiet: ['Recht', 'Umwelt'],
    verkuendung: [
      { fundstelle: 'BGBl. 2025 I Nr. 12', pdf_url: 'https://www.recht.bund.de/pdf#page=2' },
    ],
  };
}

describe('proceeding search', () => {
  it.each(['term', 'limit'])('rejects an empty numeric %s before querying DIP', async (key) => {
    const tool: Parameters<typeof runToolContract>[0] = searchProceedings;
    fetchDip.mockResolvedValueOnce(page([], 'end', 0));
    const result = await runToolContract(tool, { [key]: '' });
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'invalid_arguments' } },
    });
    expect(text(result)).toContain(key);
    expect(fetchDip).not.toHaveBeenCalled();
  });

  it('ignores blank text and a blank cursor without dropping the other filters', async () => {
    fetchDip.mockResolvedValueOnce(page([], 'end', 0));
    const result = await runToolContract(searchProceedings, {
      term: 20,
      title: '   ',
      proceedingType: 'Gesetzgebung',
      cursor: ' ',
    });
    expectJsonParity(result);
    expect(searchProceedings.output.parse(result.structuredContent).effectiveFilters).toEqual({
      term: 20,
      proceedingType: 'Gesetzgebung',
    });
  });

  it.each([
    ['originator', 'f.urheber', 'vermittlungsausschuss'],
    ['leadMinistry', 'f.ressort_fdf', 'bundesministerium für gesundheit'],
  ] as const)('filters linked papers by %s and binds the cursor', async (key, param, value) => {
    fetchDip
      .mockResolvedValueOnce(page([proceeding('41'), proceeding('42')], 'last', 2))
      .mockResolvedValueOnce(page([], 'end', 0));
    const first = await runToolContract(searchProceedings, { [key]: ` ${value} `, limit: 1 });
    expect(first.structuredContent).toMatchObject({ effectiveFilters: { [key]: value } });
    expectJsonParity(first);
    const wrong = await runToolContract(searchProceedings, {
      [key]: 'Unknown',
      cursor: continuation(first),
    });
    expect(wrong.structuredContent).toMatchObject({
      error: { data: { reason: 'invalid_cursor' } },
    });
    expect(text(wrong)).toContain('Restart the same tool');
    const miss = await runToolContract(searchProceedings, { [key]: 'Unknown' });
    expect(miss.structuredContent).toMatchObject({ items: [], totalCount: 0 });
    expect(text(miss)).not.toContain('Länder');
    expectJsonParity(miss);
    expect(fetchDip.mock.calls.map(([url]) => Object.fromEntries(url.searchParams))).toEqual([
      { [param]: value },
      { [param]: 'Unknown' },
    ]);
  });

  it('suggests term and Land searches on an initiator miss', async () => {
    fetchDip.mockResolvedValueOnce(page([], 'end', 0));
    const result = await runToolContract(searchProceedings, {
      initiator: 'Bundesrat',
      originator: ' ',
      leadMinistry: '',
    });
    expect(Object.fromEntries(fetchDip.mock.calls[0]?.[0].searchParams ?? [])).toEqual({
      'f.initiative': 'Bundesrat',
    });
    expect(text(result)).toContain('Länder');
    expect(text(result)).toContain('term');
    expect(text(result)).toContain('bundestag_list_reference');
    expectJsonParity(result);
  });

  it('passes historical initiators through without rewriting their spelling', async () => {
    fetchDip.mockResolvedValueOnce(page([proceeding('41')], 'one', 1));
    const result = await runToolContract(searchProceedings, { initiator: 'bundesrat' });
    expect(fetchDip.mock.calls[0]?.[0].searchParams.get('f.initiative')).toBe('bundesrat');
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { initiator: 'bundesrat' },
    });
    expect(result.structuredContent).not.toHaveProperty('guidance');
    expectJsonParity(result);
  });

  it('maps the full filter set and preserves nested promulgation metadata', async () => {
    fetchDip.mockResolvedValueOnce(page([proceeding('41')], 'one', 1));
    const result = await runToolContract(searchProceedings, {
      term: 21,
      proceedingType: 'Gesetzgebung',
      subjectArea: 'Recht',
      initiator: 'Bundesrat',
      originator: 'Vermittlungsausschuss',
      leadMinistry: 'Bundesministerium für Gesundheit',
      consultationStatus: 'Verkündet',
      dateFrom: date,
      dateTo: date,
      updatedFrom: '2025-04-02T05:06:07+01:00',
      updatedTo: updatedAt,
      title: ' Küsten & Gewässern ',
      descriptor: 'Umwelt',
      gestaNumber: 'b007',
      councilDocumentNumber: '9999/25',
      promulgationCitation: 'BGBl. 2025 I Nr. 12',
    });
    expect(result.structuredContent).toMatchObject({
      returnedCount: 1,
      matchedSoFar: 1,
      totalCount: 1,
      effectiveFilters: { gestaNumber: 'B007', title: 'Küsten & Gewässern' },
      items: [
        {
          id: '41',
          title: 'Schutz von Küsten & Gewässern',
          initiatives: ['Bundesregierung', 'Bundesrat'],
          promulgations: [
            { citation: 'BGBl. 2025 I Nr. 12', pdfUrl: 'https://www.recht.bund.de/pdf#page=2' },
          ],
        },
      ],
    });
    expectJsonParity(result);
    expect(fetchDip).toHaveBeenCalledTimes(1);
    const [initial] = fetchDip.mock.calls.map(([url]) => url);
    expect(initial?.pathname).toBe('/api/v1/vorgang');
    const expected = {
      'f.wahlperiode': '21',
      'f.vorgangstyp': 'Gesetzgebung',
      'f.sachgebiet': 'Recht',
      'f.initiative': 'Bundesrat',
      'f.urheber': 'Vermittlungsausschuss',
      'f.ressort_fdf': 'Bundesministerium für Gesundheit',
      'f.beratungsstand': 'Verkündet',
      'f.datum.start': date,
      'f.datum.end': date,
      'f.aktualisiert.start': '2025-04-02T05:06:07+01:00',
      'f.aktualisiert.end': updatedAt,
      'f.titel': 'Küsten & Gewässern',
      'f.deskriptor': 'Umwelt',
      'f.gesta': 'B007',
      'f.ratsdok': '9999/25',
      'f.verkuendung_fundstelle': 'BGBl. 2025 I Nr. 12',
    };
    expect(Object.fromEntries(initial?.searchParams ?? [])).toEqual(expected);
    expect(result.structuredContent).not.toHaveProperty('nextCursor');
  });

  it('returns recovery guidance on a confirmed empty search', async () => {
    fetchDip.mockResolvedValueOnce(page([], 'empty', 0));
    const result = await runToolContract(searchProceedings, { dateFrom: '', title: 'Wasser' });
    expect(result.structuredContent).toMatchObject({
      items: [],
      totalCount: 0,
      returnedCount: 0,
      effectiveFilters: { title: 'Wasser' },
    });
    expect(
      searchProceedings.output.parse(result.structuredContent).effectiveFilters,
    ).not.toHaveProperty('dateFrom');
    expect(text(result)).toContain('German words in the title');
    expect(text(result)).not.toContain('bundestag_list_reference');
    expect(text(result)).not.toContain('dateFrom');
    expectJsonParity(result);
  });

  it.each([
    { dateFrom: '2025-02-29' },
    { dateFrom: '2025-04-02', dateTo: '2025-04-01' },
    { updatedFrom: '2025-04-01T08:00:00' },
    { updatedFrom: '2025-04-01T08:00:00Z', updatedTo: '2025-04-01T08:00:00+02:00' },
    { chamber: 'BT' },
    { limit: Number.MAX_SAFE_INTEGER + 1 },
  ])('rejects malformed filters %j before network I/O', async (input) => {
    const result = await runToolContract(searchProceedings, input);
    expect(result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: Code.InvalidParams } },
    });
    expect(text(result)).toContain('bundestag_search_proceedings');
    expect(fetchDip).not.toHaveBeenCalled();
  });
});

describe('person search', () => {
  it.each([
    ['Dr. von Notz, Konstantin', 'Notz Konstantin'],
    ['VON NOTZ', 'NOTZ'],
    ['von der Leyen, Ursula', 'Leyen Ursula'],
    ['Gräfin vom Hagen', 'Hagen'],
    ['Graefin vom Hagen', 'Hagen'],
    ['Fürst von Bismarck', 'Bismarck'],
    ['Fürst Fugger von Glött', 'Fugger von Glött'],
    ['Fuerst zu Oettingen-Wallerstein', 'Oettingen-Wallerstein'],
    ['Dr von Notz', 'Notz'],
    ['Prof Dr Lammert', 'Lammert'],
    ['Dr.-Ing. Schmidt', 'Schmidt'],
    ['Dr. h. c. (Univ Kyiv) Kohl', 'Kohl'],
    ['Dr. Dr. h.c. Schmidt', 'Schmidt'],
    ['Prof. h.c. Dr. Meyer', 'Meyer'],
    ['Ph.D. De Masi', 'De Masi'],
    ['von und zu Guttenberg', 'Guttenberg'],
    ['Prof. Dr. Lammert', 'Lammert'],
    ['Dr. De Ridder, Daniela', 'De Ridder Daniela'],
    ['Dr. De Masi', 'De Masi'],
    ['van dos Freiherr Freifrau Freiin Schmidt', 'Schmidt'],
    ['Baron Baronin Prinz Prinzessin Graf Schmidt', 'Schmidt'],
  ])('keeps the longest matching phrase for %s', async (name, phrase) => {
    const person = { id: '1', titel: phrase, nachname: phrase };
    fetchDip.mockImplementation(async (url) =>
      url.searchParams.get('f.person') === phrase ? page([person], 'end', 1) : page([], 'end', 0),
    );
    const result = await runToolContract(searchPersons, { name });
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { name: phrase },
      items: [{ id: '1' }],
    });
    const probes = fetchDip.mock.calls.map(([url]) => url.searchParams.get('f.person'));
    expect(probes[0]).toBe(name.replaceAll(',', ''));
    expect(probes.at(-1)).toBe(phrase);
  });

  it.each(['Fürst', 'Fürst, Max', 'Prof, Anna', 'Fuerstenberg Max', 'Drake, Anna', 'Ing. Meyer'])(
    'keeps a literal name %s without probing a shorter phrase',
    async (name) => {
      fetchDip.mockResolvedValueOnce(page([], 'end', 0));
      const result = await runToolContract(searchPersons, { name });
      expectJsonParity(result);
      expect(fetchDip.mock.calls.map(([url]) => url.searchParams.get('f.person'))).toEqual([
        name.replaceAll(',', ''),
      ]);
    },
  );

  it('keeps a comma-marked surname behind titles on a complete miss', async () => {
    fetchDip.mockImplementation(async () => page([], 'end', 0));
    const result = await runToolContract(searchPersons, { name: 'Dr. Graf, Dagmar' });
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { name: 'Dr. Graf Dagmar' },
      items: [],
    });
    expect(fetchDip.mock.calls.map(([url]) => url.searchParams.get('f.person'))).toEqual([
      'Dr. Graf Dagmar',
      'Graf Dagmar',
    ]);
  });

  it('keeps a literal match when ID, term and local filters miss', async () => {
    fetchDip
      .mockResolvedValueOnce(page([{ id: '1718' }], 'end', 1))
      .mockImplementation(async () => page([], 'end', 0));
    const result = await runToolContract(searchPersons, {
      name: 'De Ridder',
      term: 20,
      personId: '6975',
      role: 'MdB',
    });
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { name: 'De Ridder', term: 20, personId: '6975' },
      items: [],
    });
    expect(fetchDip.mock.calls.map(([url]) => Object.fromEntries(url.searchParams))).toEqual([
      { 'f.person': 'De Ridder' },
      { 'f.id': '6975', 'f.person': 'De Ridder', 'f.wahlperiode': '20' },
      { 'f.id': '6975', 'f.person': 'De Ridder', 'f.wahlperiode': '20', cursor: 'end' },
    ]);
  });

  it('can still answer an exact filtered person query when the independent name probe fails', async () => {
    fetchDip
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(
        page([{ id: '1718', titel: 'Daniela De Ridder', nachname: 'De Ridder' }], 'end', 1),
      );
    const result = await runToolContract(searchPersons, { name: 'De Ridder', personId: '1718' });
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { name: 'De Ridder' },
      items: [{ id: '1718' }],
    });
    expect(fetchDip.mock.calls[1]?.[0].searchParams.get('f.id')).toBe('1718');
  });

  it('propagates failed probes without trying shorter names', async () => {
    fetchDip
      .mockResolvedValueOnce(page([], 'end', 0))
      .mockResolvedValueOnce(new Response(null, { status: 400 }));
    const result = await runToolContract(searchPersons, { name: 'Dr. von Notz' });
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'dip_rejected_request' } },
    });
    expect(text(result)).toContain('dip_rejected_request');
    expect(fetchDip).toHaveBeenCalledTimes(2);
  });

  it('bounds probes for arbitrary runs of titles', async () => {
    fetchDip.mockImplementation(async () => page([], 'end', 0));
    const name = `${'Dr. '.repeat(2000)}Graf`;
    const result = await runToolContract(searchPersons, { name });
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({ effectiveFilters: { name } });
    expect(fetchDip.mock.calls.length).toBeLessThanOrEqual(8);
  });

  it('stops name resolution mid-probe when the caller cancels', async () => {
    const controller = new AbortController();
    fetchDip.mockResolvedValueOnce(page([], 'end', 0)).mockImplementationOnce(async () => {
      controller.abort(new DOMException('Name lookup cancelled.', 'AbortError'));
      return page([], 'end', 0);
    });
    const result = await runToolContract(
      searchPersons,
      { name: 'Dr. von Notz' },
      { context: { signal: controller.signal } },
    );
    expect(result.structuredContent).toMatchObject({ error: { code: Code.RequestCancelled } });
    expect(text(result)).toContain('Name lookup cancelled.');
    expect(fetchDip).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['Graf', 'Graf'],
    ['Graf, Dagmar', 'Graf Dagmar'],
    ['Notz Konstantin von', 'Notz Konstantin von'],
    ['Vonder, Anna', 'Vonder Anna'],
    ['De Masi', 'De Masi'],
  ])('preserves the literal phrase for %s', async (name, phrase) => {
    fetchDip.mockResolvedValueOnce(page([{ id: '1', titel: phrase, nachname: phrase }], 'end', 1));
    const result = await runToolContract(searchPersons, { name });
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { name: phrase },
      items: [{ id: '1' }],
    });
    expect(fetchDip.mock.calls.map(([url]) => url.searchParams.get('f.person'))).toEqual([phrase]);
  });

  it.each(['6975', ' 006975 '])('looks up %s without a name or term', async (personId) => {
    const person = { id: '6975', titel: 'Thomas Heilmann', nachname: 'Heilmann' };
    fetchDip.mockResolvedValueOnce(page([person], 'end', 1));
    const result = await runToolContract(searchPersons, { personId });
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { personId: '6975' },
      items: [{ id: '6975' }],
    });
    expectJsonParity(result);
    expect(fetchDip.mock.calls[0]?.[0].searchParams.get('f.id')).toBe('6975');
  });

  it('binds a local role scan to the canonical person ID', async () => {
    const person = {
      id: '6975',
      titel: 'Thomas Heilmann',
      nachname: 'Heilmann',
      funktion: ['MdB'],
    };
    fetchDip
      .mockResolvedValueOnce(page([person], 'end', 1))
      .mockResolvedValueOnce(page([], 'end', 1));
    const first = await runToolContract(searchPersons, {
      personId: '006975',
      role: 'MdB',
      limit: 1,
    });
    const input = { cursor: continuation(first), role: 'MdB' };
    const wrong = await runToolContract(searchPersons, { ...input, personId: '7516' });
    expect(wrong.structuredContent).toMatchObject({
      error: { data: { reason: 'invalid_cursor' } },
    });
    expect(text(wrong)).toContain('Restart the same tool');
    const last = await runToolContract(searchPersons, { ...input, personId: '6975' });
    expect(last.structuredContent).toMatchObject({ items: [], totalCount: 1 });
    expect(last.structuredContent).not.toHaveProperty('guidance');
    expectJsonParity(last);
  });

  it('intersects ID with person filters and retains faction guidance', async () => {
    fetchDip.mockImplementation(async () => page([], 'end', 0));
    const result = await runToolContract(searchPersons, {
      personId: '6975',
      name: 'Schmidt',
      term: 1,
      role: 'MdB',
      faction: 'SPD',
    });
    expect(Object.fromEntries(fetchDip.mock.calls[0]?.[0].searchParams ?? [])).toEqual({
      'f.id': '6975',
      'f.person': 'Schmidt',
      'f.wahlperiode': '1',
    });
    expect(result.structuredContent).toMatchObject({ items: [], totalCount: 0 });
    expect(result.structuredContent).toMatchObject({
      guidance: expect.stringContaining('personId'),
    });
    expect(text(result)).toContain('personFactions');
    expectJsonParity(result);
    const miss = await runToolContract(searchPersons, { personId: '999999999' });
    expect(miss.structuredContent).toMatchObject({ guidance: expect.stringContaining('personId') });
    expectJsonParity(miss);
  });

  it.each(['0', '1x', ' '])('rejects an invalid or absent ID %j', async (personId) => {
    const result = await runToolContract(searchPersons, { personId });
    expect(result.structuredContent).toMatchObject({ error: { code: Code.InvalidParams } });
    expect(text(result)).toContain('bundestag_search_persons');
    expect(fetchDip).not.toHaveBeenCalled();
  });

  it.each(['Präsidentin', 'präsidentin'])(
    'matches full German role %s across main and term-specific fields',
    async (role) => {
      const person = { titel: 'Dr. Anna Schmidt', nachname: 'Schmidt', wahlperiode: [20, 21] };
      fetchDip
        .mockResolvedValueOnce(
          page(
            [
              { ...person, id: '1', funktion: ['Präsidentin'] },
              { ...person, id: '2', funktionszusatz: ['Präsidentin'] },
              { ...person, id: '3', funktion: ['Prasidentin'] },
              { ...person, id: '4', funktion: ['Erste Präsidentin'] },
            ],
            'next',
            7,
          ),
        )
        .mockResolvedValueOnce(
          page(
            [
              {
                ...person,
                id: '5',
                person_roles: [{ funktion: 'Präsidentin', wahlperiode_nummer: [21] }],
              },
              {
                ...person,
                id: '6',
                person_roles: [{ funktionszusatz: 'Präsidentin', wahlperiode_nummer: [21] }],
              },
              {
                ...person,
                id: '7',
                person_roles: [
                  { funktion: 'Präsidentin', wahlperiode_nummer: [20] },
                  { funktionszusatz: 'Stellvertretung', wahlperiode_nummer: [21] },
                ],
              },
            ],
            'last',
            7,
          ),
        )
        .mockResolvedValueOnce(page([], 'last', 7));
      const result = await runToolContract(searchPersons, { name: 'Schmidt', term: 21, role });
      expect(result.structuredContent).toMatchObject({
        totalCount: 4,
        candidateCount: 7,
        effectiveFilters: { role },
        items: [
          { id: '1', functions: ['Präsidentin'] },
          { id: '2', functionQualifiers: ['Präsidentin'] },
          { id: '5', roles: [{ function: 'Präsidentin' }] },
          { id: '6', roles: [{ functionQualifier: 'Präsidentin' }] },
        ],
      });
      expectJsonParity(result);
    },
  );

  it('matches role and term on the same role, keeping roles aligned after another source page', async () => {
    const person = {
      titel: 'Dr. Anna Schmidt',
      nachname: 'Schmidt',
      vorname: 'Anna',
      wahlperiode: [20, 21],
    };
    fetchDip
      .mockResolvedValueOnce(
        page(
          [
            {
              id: '31',
              ...person,
              person_roles: [
                { funktion: 'MdB', wahlperiode_nummer: [20] },
                { funktion: 'Bundesministerin', wahlperiode_nummer: [21] },
                { funktion: 'MdB' },
              ],
            },
          ],
          'next',
          2,
        ),
      )
      .mockResolvedValueOnce(
        page(
          [
            {
              id: '32',
              ...person,
              person_roles: [
                {
                  funktion: 'MdB',
                  wahlperiode_nummer: [20, 21],
                  fraktion: 'Fraktion A',
                  bundesland: 'Bremen',
                },
                {
                  funktion: 'Bundesministerin',
                  wahlperiode_nummer: [21],
                  ressort_titel: 'Auswärtiges Amt',
                },
              ],
            },
          ],
          'last',
          2,
        ),
      )
      .mockResolvedValueOnce(page([], 'last', 2));
    const result = await runToolContract(searchPersons, {
      name: '  Schmidt,  Anna  ',
      term: 21,
      role: 'MdB',
    });
    expect(result.structuredContent).toMatchObject({
      returnedCount: 1,
      matchedSoFar: 1,
      totalCount: 1,
      candidateCount: 2,
      candidateCountScope: 'DIP endpoint results',
      effectiveFilters: { name: 'Schmidt Anna', term: 21, role: 'MdB' },
      items: [
        {
          id: '32',
          surname: 'Schmidt',
          givenName: 'Anna',
          roles: [
            { function: 'MdB', terms: [20, 21], faction: 'Fraktion A', federalState: 'Bremen' },
            { function: 'Bundesministerin', terms: [21], ministry: 'Auswärtiges Amt' },
          ],
        },
      ],
    });
    expectJsonParity(result);
    expect(fetchDip.mock.calls.map(([url]) => Object.fromEntries(url.searchParams))).toEqual([
      { 'f.person': 'Schmidt Anna', 'f.wahlperiode': '21' },
      { 'f.person': 'Schmidt Anna', 'f.wahlperiode': '21', cursor: 'next' },
      { 'f.person': 'Schmidt Anna', 'f.wahlperiode': '21', cursor: 'last' },
    ]);
  });

  it('echoes the same normalized surname-first phrase sent to DIP for multiple name parts', async () => {
    fetchDip.mockImplementation(() => Promise.resolve(page([], '*', 0)));
    const result = await runToolContract(searchPersons, { name: 'Schmidt, Anna, Maria' });
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { name: 'Schmidt Anna Maria' },
    });
    expect(fetchDip.mock.calls[0]?.[0].searchParams.get('f.person')).toBe('Schmidt Anna Maria');
  });

  it('tracks work-limited empty pages separately from terminal zero matches', async () => {
    for (let i = 1; i <= 8; i++) {
      fetchDip.mockResolvedValueOnce(
        page([{ id: String(i), titel: 'Schmidt', nachname: 'Schmidt' }], String(i), 8),
      );
    }
    fetchDip.mockResolvedValueOnce(page([], '8', 8));
    const input = { term: 21, role: 'MdB' };
    const partial = await runToolContract(searchPersons, input);
    expect(partial.structuredContent).toMatchObject({
      returnedCount: 0,
      matchedSoFar: 0,
      candidateCount: 8,
      nextCursor: expect.any(String),
    });
    expect(partial.structuredContent).not.toHaveProperty('totalCount');
    expect(text(partial)).toContain('nextCursor');
    expectJsonParity(partial);
    const terminal = await runToolContract(searchPersons, {
      ...input,
      cursor: continuation(partial),
    });
    expect(terminal.structuredContent).toMatchObject({
      items: [],
      returnedCount: 0,
      matchedSoFar: 0,
      totalCount: 0,
      candidateCount: 8,
    });
    expect(terminal.structuredContent).not.toHaveProperty('nextCursor');
    expect(terminal.structuredContent).not.toHaveProperty('countNotice');
    expect(text(terminal)).toContain('bundestag_list_reference');
    expectJsonParity(terminal);
  });

  it('filters faction locally across pages while preserving separate role and term checks', async () => {
    const person = {
      titel: 'Name, Anna',
      nachname: 'Name',
      aktualisiert: updatedAt,
      wahlperiode: [20, 21],
    };
    fetchDip
      .mockResolvedValueOnce(
        page(
          [
            { ...person, id: '1', fraktion: ['CDU/CSU'], funktion: ['MdB'] },
            { ...person, id: '2', fraktion: ['CDU/CSU'], funktion: ['Bundesministerin'] },
            {
              ...person,
              id: '3',
              funktion: ['MdB'],
              person_roles: [
                { fraktion: 'CDU/CSU', wahlperiode_nummer: [21] },
                { fraktion: 'SPD', wahlperiode_nummer: [20] },
                { fraktion: 'CDU/CSU' },
              ],
            },
          ],
          'next',
          5,
        ),
      )
      .mockResolvedValueOnce(
        page(
          [
            {
              ...person,
              id: '4',
              funktion: ['MdB'],
              person_roles: [{ fraktion: 'CDU/CSU', wahlperiode_nummer: [20] }],
            },
            { ...person, id: '5', funktion: ['MdB'] },
          ],
          'last',
          5,
        ),
      )
      .mockResolvedValueOnce(page([], 'last', 5));
    const filters = { term: 20, role: 'MdB', faction: 'cdu/csu' };
    const first = await runToolContract(searchPersons, { ...filters, limit: 1 });
    expect(first.structuredContent).toMatchObject({
      candidateCount: 5,
      effectiveFilters: filters,
      items: [{ id: '1', factions: ['CDU/CSU'] }],
    });
    expect(first.structuredContent).not.toHaveProperty('totalCount');
    expectJsonParity(first);
    const cursor = continuation(first);
    const wrong = await runToolContract(searchPersons, { ...filters, faction: 'SPD', cursor });
    expect(wrong.structuredContent).toMatchObject({
      error: { data: { reason: 'invalid_cursor' } },
    });
    expect(text(wrong)).toContain('Restart the same tool without its cursor');
    const last = await runToolContract(searchPersons, { ...filters, cursor });
    expect(last.structuredContent).toMatchObject({
      totalCount: 2,
      items: [{ id: '4', roles: [{ faction: 'CDU/CSU', terms: [20] }] }],
    });
    expect(last.structuredContent).not.toHaveProperty('nextCursor');
    expectJsonParity(last);
    expect(fetchDip.mock.calls.map(([url]) => Object.fromEntries(url.searchParams))).toEqual([
      { 'f.wahlperiode': '20' },
      { 'f.wahlperiode': '20', cursor: 'next' },
      { 'f.wahlperiode': '20', cursor: 'last' },
    ]);
  });

  it('suggests factions after a terminal miss and rejects faction without a selector', async () => {
    fetchDip.mockResolvedValueOnce(page([], 'last', 0)).mockResolvedValueOnce(page([], 'last', 0));
    const miss = await runToolContract(searchPersons, { term: 20, faction: 'Unknown faction' });
    expect(miss.structuredContent).toMatchObject({
      totalCount: 0,
      items: [],
      guidance: expect.stringContaining('personFactions'),
    });
    expectJsonParity(miss);
    const invalid = await runToolContract(searchPersons, { faction: 'SPD' });
    expect(invalid.structuredContent).toMatchObject({ error: { code: Code.InvalidParams } });
    expect(text(invalid)).toContain('Supply a name or an electoral term');
    expect(fetchDip).toHaveBeenCalledTimes(2);
  });

  it('rejects role alone', async () => {
    const result = await runToolContract(searchPersons, { name: '  ', role: 'MdB' });
    expect(result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: Code.InvalidParams } },
    });
    expect(fetchDip).not.toHaveBeenCalled();
  });
});

describe('document search', () => {
  it('normalizes a qualified Bundesrat protocol number into separate DIP filters', async () => {
    fetchDip.mockResolvedValueOnce(page([], 'end', 0)).mockResolvedValueOnce(page([], 'end', 0));
    const result = await runToolContract(searchDocuments, {
      kind: 'protocol',
      documentNumber: 'BR-PlPr. 1099',
    });
    const url = fetchDip.mock.calls[0]?.[0];
    expect(url?.pathname).toBe('/api/v1/plenarprotokoll');
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
      'f.dokumentnummer': '1099',
      'f.zuordnung': 'BR',
    });
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { kind: 'protocol', chamber: 'BR', documentNumber: '1099' },
    });
    expectJsonParity(result);
  });

  it('rejects a qualified protocol number that contradicts the explicit chamber', async () => {
    const result = await runToolContract(searchDocuments, {
      kind: 'protocol',
      chamber: 'Bundestag',
      documentNumber: 'BR-PlPr. 1099',
    });
    expect(result).toMatchObject({
      isError: true,
      structuredContent: {
        error: { code: Code.InvalidParams, data: { reason: 'invalid_reference' } },
      },
    });
    expect(text(result)).toContain('bundestag_list_reference');
    expect(fetchDip).not.toHaveBeenCalled();
  });

  it('uses the protocol collection and retains a sparse Bundesrat citation', async () => {
    fetchDip
      .mockResolvedValueOnce(
        page(
          [
            {
              id: '90',
              titel: '1099. Sitzung',
              dokumentart: 'Plenarprotokoll',
              dokumentnummer: '1099',
              herausgeber: 'BR',
              datum: date,
              aktualisiert: updatedAt,
            },
          ],
          'protocol',
          1,
        ),
      )
      .mockResolvedValueOnce(page([], 'protocol', 1));
    const result = await runToolContract(searchDocuments, {
      kind: 'protocol',
      documentNumber: '1099',
      chamber: 'br',
      dateFrom: date,
      documentType: '',
    });
    expect(result.structuredContent).toMatchObject({
      returnedCount: 1,
      totalCount: 1,
      effectiveFilters: { kind: 'protocol', documentNumber: '1099', chamber: 'BR' },
      items: [{ id: '90', kind: 'protocol', citation: { designation: 'BR-PlPr. 1099' } }],
    });
    expect(
      searchDocuments.output.parse(result.structuredContent).items[0]?.citation.pdfUrl,
    ).toBeUndefined();
    const url = fetchDip.mock.calls[0]?.[0];
    expect(url?.pathname).toBe('/api/v1/plenarprotokoll');
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
      'f.dokumentnummer': '1099',
      'f.zuordnung': 'BR',
      'f.datum.start': date,
    });
    expectJsonParity(result);
  });

  it('distinguishes missing proceedings from those with sparse or nonmatching citations', async () => {
    fetchDip
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json(proceeding('77')))
      .mockResolvedValueOnce(
        page(
          [
            { id: '1', dokumentart: 'Plenarprotokoll', fundstelle: { id: '91' } },
            { id: '2', dokumentart: null, fundstelle: null },
            { id: '3', dokumentart: 'Drucksache', fundstelle: { id: null, dokumentart: null } },
          ],
          'steps',
          3,
        ),
      )
      .mockResolvedValueOnce(page([], 'steps', 3));
    const input = { kind: 'paper', proceedingId: '77' } as const;
    const missing = await runToolContract(searchDocuments, input);
    const noPapers = await runToolContract(searchDocuments, input);
    expect(missing.structuredContent).toMatchObject({
      items: [],
      totalCount: 0,
      proceedingFound: false,
    });
    expect(missing.structuredContent).not.toHaveProperty('verifiedProceedingId');
    expect(noPapers.structuredContent).toMatchObject({
      items: [],
      totalCount: 0,
      proceedingFound: true,
      verifiedProceedingId: '77',
    });
    expectJsonParity(missing);
    expectJsonParity(noPapers);
    expect(fetchDip.mock.calls.map(([url]) => url.pathname)).toEqual([
      '/api/v1/vorgang/77',
      '/api/v1/vorgang/77',
      '/api/v1/vorgangsposition',
      '/api/v1/vorgangsposition',
    ]);
  });

  it('finds BR papers by number and carries the DIP preview total independently', async () => {
    fetchDip
      .mockResolvedValueOnce(
        page(
          [
            {
              id: '84',
              titel: 'Beschluß zur Änderung',
              dokumentart: 'Drucksache',
              dokumentnummer: 'zu905/26',
              drucksachetyp: 'Antrag',
              herausgeber: 'BR',
              datum: date,
              aktualisiert: updatedAt,
              urheber: [{ bezeichnung: 'Bundesrat', einbringer: false }],
              fundstelle: { pdf_url: 'https://www.bundesrat.de/test.pdf#page=3' },
              vorgangsbezug: [
                { id: '201', titel: 'Vorlage', vorgangstyp: 'Gesetzgebung' },
                { id: '202', titel: 'Antrag', vorgangstyp: 'Antrag' },
              ],
              vorgangsbezug_anzahl: 7,
            },
          ],
          'docs',
          1,
        ),
      )
      .mockResolvedValueOnce(page([], 'docs', 1));
    const result = await runToolContract(searchDocuments, {
      kind: 'paper',
      chamber: 'bundesrat',
      documentNumber: 'zu905/26',
      documentType: 'Antrag',
      title: 'Änderung',
      originator: 'Bundesrat',
      leadMinistry: 'Bundesministerium der Justiz',
      term: 21,
    });
    const url = fetchDip.mock.calls[0]?.[0];
    expect(url?.pathname).toBe('/api/v1/drucksache');
    expect(Object.fromEntries(url?.searchParams ?? [])).toEqual({
      'f.zuordnung': 'BR',
      'f.dokumentnummer': 'zu905/26',
      'f.drucksachetyp': 'Antrag',
      'f.titel': 'Änderung',
      'f.urheber': 'Bundesrat',
      'f.ressort_fdf': 'Bundesministerium der Justiz',
      'f.wahlperiode': '21',
    });
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { kind: 'paper', chamber: 'BR', documentNumber: 'zu905/26' },
      items: [
        {
          id: '84',
          publisher: 'BR',
          title: 'Beschluß zur Änderung',
          originators: [{ name: 'Bundesrat', isIntroducer: false }],
          citation: {
            designation: 'BR-Drs. zu905/26',
            pdfUrl: 'https://www.bundesrat.de/test.pdf#page=3',
          },
          linkedProceedingPreview: [{ id: '201' }, { id: '202' }],
          linkedProceedingCount: 7,
        },
      ],
    });
    expectJsonParity(result);
  });

  it.each(['title', 'documentType', 'originator', 'leadMinistry'])(
    'rejects protocol-only misuse of %s',
    async (key) => {
      const result = await runToolContract(searchDocuments, { kind: 'protocol', [key]: 'Antrag' });
      expect(result).toMatchObject({
        isError: true,
        structuredContent: { error: { code: Code.InvalidParams } },
      });
      expect(text(result)).toContain(key);
      expect(fetchDip).not.toHaveBeenCalled();
    },
  );

  it('queries distinct paper IDs across position pages and never queries the other kind', async () => {
    const position = (id: string, documentId: string, kind: string) => ({
      id,
      vorgang_id: '77',
      dokumentart: kind,
      fundstelle: { id: documentId },
    });
    const paper = (id: string) => ({
      id,
      titel: 'Drucksache',
      dokumentart: 'Drucksache',
      dokumentnummer: `21/${id}`,
      herausgeber: 'BT',
      datum: date,
      aktualisiert: updatedAt,
      vorgangsbezug_anzahl: 6,
    });
    fetchDip
      .mockResolvedValueOnce(Response.json(proceeding('77')))
      .mockResolvedValueOnce(
        page(
          [position('18', '101', 'Drucksache'), position('19', '702', 'Plenarprotokoll')],
          'p1',
          4,
        ),
      )
      .mockResolvedValueOnce(page([paper('101')], 'd1', 1))
      .mockResolvedValueOnce(page([], 'd1', 1))
      .mockResolvedValueOnce(
        page([position('20', '101', 'Drucksache'), position('21', '102', 'Drucksache')], 'p2', 4),
      )
      .mockResolvedValueOnce(page([paper('102')], 'd2', 1))
      .mockResolvedValueOnce(page([], 'd2', 1))
      .mockResolvedValueOnce(page([], 'p2', 4));
    const input = { kind: 'paper', proceedingId: '00077', chamber: 'BT', limit: 1 } as const;
    const first = await runToolContract(searchDocuments, input);
    const second = await runToolContract(searchDocuments, {
      ...input,
      cursor: continuation(first),
      limit: 2,
    });
    expect(first.structuredContent).toMatchObject({
      items: [{ id: '101' }],
      returnedCount: 1,
      matchedSoFar: 1,
      proceedingFound: true,
      verifiedProceedingId: '77',
    });
    expect(second.structuredContent).toMatchObject({
      items: [{ id: '102' }],
      returnedCount: 1,
      matchedSoFar: 2,
      totalCount: 2,
      verifiedProceedingId: '77',
    });
    expect(second.structuredContent).not.toHaveProperty('nextCursor');
    expectJsonParity(first);
    expectJsonParity(second);
    expect(
      fetchDip.mock.calls
        .filter(([url]) => url.pathname.endsWith('/drucksache'))
        .map(([url]) => [url.searchParams.getAll('f.id'), url.searchParams.get('f.zuordnung')]),
    ).toEqual([
      [['101'], 'BT'],
      [['101'], 'BT'],
      [['102'], 'BT'],
      [['102'], 'BT'],
    ]);
    expect(fetchDip.mock.calls.some(([url]) => url.pathname.endsWith('/plenarprotokoll'))).toBe(
      false,
    );
  });
});

describe('activity search', () => {
  it('keeps the literal activity query after a person miss across capped pages', async () => {
    const row = {
      ...activity('1'),
      vorgangsbezug: [{ id: '2', titel: 'Antrag', vorgangstyp: 'Antrag' }],
    };
    const rows = Array.from({ length: 100 }, (_, index) => ({ ...row, id: String(index + 1) }));
    fetchDip
      .mockResolvedValueOnce(page([], 'end', 0))
      .mockResolvedValueOnce(page([], 'end', 0))
      .mockResolvedValueOnce(page(rows, 'more', 101))
      .mockResolvedValueOnce(page([{ ...row, id: '101' }], 'end', 101));
    const input = { personName: 'Dr. Graf, Dagmar', limit: 101 };
    const first = await runToolContract(searchActivities, input);
    expectJsonParity(first);
    expect(first.structuredContent).toMatchObject({
      effectiveFilters: { personName: 'Dr. Graf Dagmar' },
      limitNotice: expect.any(String),
      returnedCount: 100,
      linkedProceedings: [{ activityIds: rows.map((entry) => entry.id) }],
    });
    const last = await runToolContract(searchActivities, { ...input, cursor: continuation(first) });
    expectJsonParity(last);
    expect(last.structuredContent).toMatchObject({
      linkedProceedings: [{ activityIds: ['101'] }],
      returnedCount: 1,
    });
    expect(fetchDip.mock.calls.map(([url]) => url.searchParams.get('f.person'))).toEqual([
      'Dr. Graf Dagmar',
      'Graf Dagmar',
      'Dr. Graf Dagmar',
      'Dr. Graf Dagmar',
    ]);
  });

  it('keeps literal activities through a person outage without trying a broader name', async () => {
    fetchDip
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(page([activity('11'), activity('12')], 'end', 2));
    const input = { personName: 'De Ridder', limit: 1 };
    const first = await runToolContract(searchActivities, input);
    expectJsonParity(first);
    expect(first.structuredContent).toMatchObject({
      effectiveFilters: { personName: 'De Ridder' },
      items: [{ id: '11' }],
    });
    const last = await runToolContract(searchActivities, { ...input, cursor: continuation(first) });
    expectJsonParity(last);
    expect(last.structuredContent).toMatchObject({ items: [{ id: '12' }], matchedSoFar: 2 });
    expect(
      fetchDip.mock.calls.map(([url]) => [
        url.pathname.split('/').at(-1),
        url.searchParams.get('f.person'),
      ]),
    ).toEqual([
      ['person', 'De Ridder'],
      ['aktivitaet', 'De Ridder'],
    ]);
  });

  it('does not turn an unresolved name into a confirmed empty activity search', async () => {
    fetchDip
      .mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(page([], 'end', 0));
    const result = await runToolContract(searchActivities, { personName: 'von Notz' });
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'dip_unauthorized' } },
    });
    expect(text(result)).toContain('BUNDESTAG_API_KEY');
    expect(fetchDip.mock.calls[1]?.[0].searchParams.get('f.person')).toBe('von Notz');
    expect(fetchDip).toHaveBeenCalledTimes(2);
  });

  it('resolves once by name alone, retaining the decision through a filtered join and cursor', async () => {
    fetchDip
      .mockResolvedValueOnce(page([], 'end', 0))
      .mockResolvedValueOnce(page([{ id: '1191' }], 'end', 1))
      .mockResolvedValueOnce(Response.json(proceeding('77')))
      .mockResolvedValueOnce(page([{ id: '1' }], 'a', 2))
      .mockResolvedValueOnce(page([activity('1')], 'end', 1))
      .mockResolvedValueOnce(page([], 'end', 1))
      .mockResolvedValueOnce(page([{ id: '2' }], 'b', 2))
      .mockResolvedValueOnce(page([activity('2')], 'end', 1))
      .mockResolvedValueOnce(page([], 'end', 1))
      .mockResolvedValueOnce(page([], 'b', 2));
    const input = {
      personName: 'von Notz',
      proceedingId: '77',
      activityType: 'rede',
      dateFrom: date,
    };
    const first = await runToolContract(searchActivities, { ...input, limit: 1 });
    expectJsonParity(first);
    const cursor = continuation(first);
    for (const personName of ['von, Notz', 'Notz']) {
      const wrong = await runToolContract(searchActivities, { ...input, cursor, personName });
      expect(wrong.structuredContent).toMatchObject({
        error: { data: { reason: 'invalid_cursor' } },
      });
    }
    const last = await runToolContract(searchActivities, { ...input, cursor });
    expectJsonParity(last);
    expect(last.structuredContent).toMatchObject({
      effectiveFilters: { personName: 'Notz', dateFrom: date },
      totalCount: 2,
      linkedProceedings: [],
      items: [{ id: '2' }],
    });
    const urls = fetchDip.mock.calls.map(([url]) => url);
    expect(urls.filter((url) => url.pathname.endsWith('/person')).map((url) => url.search)).toEqual(
      ['?f.person=von+Notz', '?f.person=Notz'],
    );
    for (const url of urls.filter((url) => url.pathname.endsWith('/aktivitaet'))) {
      expect(url.searchParams.get('f.person')).toBe('Notz');
      expect(url.searchParams.get('f.datum.start')).toBe(date);
    }
  });

  it('requires a selector even with a local activity type and term', async () => {
    const result = await runToolContract(searchActivities, { activityType: 'Rede', term: 20 });
    expect(result.structuredContent).toMatchObject({ error: { code: Code.InvalidParams } });
    expect(text(result)).toContain('Use a person ID');
    expect(fetchDip).not.toHaveBeenCalled();
  });

  function activity(id: string, type = 'Rede') {
    return {
      id,
      titel: 'Parlamentarische Aktivität',
      aktivitaetsart: type,
      datum: date,
      aktualisiert: updatedAt,
      wahlperiode: 21,
    };
  }

  it.each([
    ['Deutscher Bundestag', 'BT'],
    ['bundesrat', 'BR'],
    ['Bundesversammlung', 'BV'],
    ['Europakammer', 'EK'],
    [' ', undefined],
  ] as const)('normalizes chamber %s on direct activities', async (chamber, code) => {
    fetchDip.mockResolvedValueOnce(page([], 'end', 0));
    const result = await runToolContract(searchActivities, { personId: '7516', chamber });
    expect(result.structuredContent).toMatchObject({ items: [], totalCount: 0 });
    expect(searchActivities.output.parse(result.structuredContent).effectiveFilters.chamber).toBe(
      code,
    );
    expect(fetchDip.mock.calls[0]?.[0].searchParams.get('f.zuordnung')).toBe(code ?? null);
    expectJsonParity(result);
  });

  it('accepts equivalent chambers on continuation and rejects a different chamber', async () => {
    fetchDip.mockResolvedValueOnce(page([activity('1'), activity('2')], 'end', 2));
    const first = await runToolContract(searchActivities, {
      personId: '7516',
      chamber: 'bt',
      limit: 1,
    });
    const input = { personId: '7516', cursor: continuation(first) };
    const wrong = await runToolContract(searchActivities, { ...input, chamber: 'BR' });
    expect(wrong.structuredContent).toMatchObject({
      error: { data: { reason: 'invalid_cursor' } },
    });
    expect(text(wrong)).toContain('Restart the same tool');
    const last = await runToolContract(searchActivities, { ...input, chamber: 'Bundestag' });
    expect(last.structuredContent).toMatchObject({ items: [{ id: '2' }] });
    expectJsonParity(last);
  });

  it('selects a topic independently and binds all native filters to its continuation', async () => {
    fetchDip
      .mockResolvedValueOnce(page([activity('1')], 'next', 2))
      .mockResolvedValueOnce(page([activity('2')], 'last', 2));
    const filters = {
      term: 20,
      descriptor: 'Klimaschutz',
      subjectArea: 'Umwelt',
      proceedingType: 'Gesetzgebung',
    };
    const first = await runToolContract(searchActivities, { ...filters, limit: 1 });
    expect(first.structuredContent).toMatchObject({
      totalCount: 2,
      effectiveFilters: filters,
      items: [{ id: '1' }],
    });
    expectJsonParity(first);
    const cursor = continuation(first);
    const wrong = await runToolContract(searchActivities, {
      ...filters,
      subjectArea: 'Recht',
      cursor,
    });
    expect(wrong.structuredContent).toMatchObject({
      error: { code: Code.InvalidParams, data: { reason: 'invalid_cursor' } },
    });
    expect(text(wrong)).toContain('Restart the same tool without its cursor');
    const last = await runToolContract(searchActivities, { ...filters, cursor });
    expect(last.structuredContent).toMatchObject({ items: [{ id: '2' }], matchedSoFar: 2 });
    expect(last.structuredContent).not.toHaveProperty('nextCursor');
    expectJsonParity(last);
    const expected = {
      'f.wahlperiode': '20',
      'f.deskriptor': 'Klimaschutz',
      'f.sachgebiet': 'Umwelt',
      'f.vorgangstyp': 'Gesetzgebung',
    };
    expect(fetchDip.mock.calls.map(([url]) => Object.fromEntries(url.searchParams))).toEqual([
      expected,
      { ...expected, cursor: 'next' },
    ]);
  });

  it('runs a topic-only search with a local activity type and gives terminal guidance', async () => {
    fetchDip.mockResolvedValueOnce(page([], 'last', 0)).mockResolvedValueOnce(page([], 'last', 0));
    const result = await runToolContract(searchActivities, {
      subjectArea: 'Unknown area',
      activityType: 'Rede',
    });
    expect(result.structuredContent).toMatchObject({
      totalCount: 0,
      candidateCount: 0,
      items: [],
      guidance: expect.stringContaining('subjectAreas'),
    });
    expectJsonParity(result);
    const onlyType = await runToolContract(searchActivities, { proceedingType: 'Gesetzgebung' });
    expect(onlyType.structuredContent).toMatchObject({ error: { code: Code.InvalidParams } });
    expect(text(onlyType)).toContain('descriptor');
    expect(fetchDip.mock.calls.map(([url]) => url.searchParams.get('f.sachgebiet'))).toEqual([
      'Unknown area',
      'Unknown area',
    ]);
  });

  it.each(['Rede', 'rede'])(
    'matches whole activity type %s and preserves source case',
    async (activityType) => {
      fetchDip
        .mockResolvedValueOnce(page([activity('1', 'Schriftliche Rede'), activity('2')], 'last', 2))
        .mockResolvedValueOnce(page([], 'last', 2));
      const result = await runToolContract(searchActivities, { personId: '42', activityType });
      expect(result.structuredContent).toMatchObject({
        totalCount: 1,
        candidateCount: 2,
        effectiveFilters: { activityType },
        items: [{ id: '2', activityType: 'Rede' }],
      });
      expectJsonParity(result);
    },
  );

  it('selects a step alone and binds its continuation to the same filters', async () => {
    fetchDip
      .mockResolvedValueOnce(page([activity('1'), activity('2')], 'next', 3))
      .mockResolvedValueOnce(page([activity('3')], 'last', 3));
    const filters = { positionId: ' 00639200 ' };
    const first = await runToolContract(searchActivities, { ...filters, limit: 1 });
    expect(first.structuredContent).toMatchObject({
      totalCount: 3,
      effectiveFilters: { positionId: '639200' },
      items: [{ id: '1' }],
    });
    expect(first.structuredContent).not.toHaveProperty('proceedingFound');
    expectJsonParity(first);
    const cursor = continuation(first);
    const last = await runToolContract(searchActivities, { ...filters, cursor });
    expect(last.structuredContent).toMatchObject({
      totalCount: 3,
      matchedSoFar: 3,
      items: [{ id: '2' }, { id: '3' }],
    });
    expect(last.structuredContent).not.toHaveProperty('nextCursor');
    expectJsonParity(last);
    for (const args of [{ positionId: '639212' }, { ...filters, personId: '42' }]) {
      const wrong = await runToolContract(searchActivities, { ...args, cursor });
      expect(wrong.structuredContent).toMatchObject({
        error: { code: Code.InvalidParams, data: { reason: 'invalid_cursor' } },
      });
      expect(text(wrong)).toContain('Restart the same tool without its cursor');
    }
    expect(fetchDip.mock.calls.map(([url]) => Object.fromEntries(url.searchParams))).toEqual([
      { 'f.vorgangsposition_id': '639200' },
      { 'f.vorgangsposition_id': '639200', cursor: 'next' },
    ]);
  });

  it('intersects the step, person, document, term, date and activity type', async () => {
    fetchDip
      .mockResolvedValueOnce(page([activity('1', 'Erwiderung'), activity('2')], 'last', 2))
      .mockResolvedValueOnce(page([], 'last', 2));
    const result = await runToolContract(searchActivities, {
      positionId: '639200',
      personName: 'Schmidt, Anna',
      documentKind: 'protocol',
      documentId: '5590',
      term: 21,
      dateFrom: date,
      dateTo: date,
      activityType: 'rede',
    });
    expect(result.structuredContent).toMatchObject({
      totalCount: 1,
      candidateCount: 2,
      items: [{ id: '2' }],
    });
    expectJsonParity(result);
    expect(Object.fromEntries(fetchDip.mock.calls[0]?.[0].searchParams ?? [])).toEqual({
      'f.vorgangsposition_id': '639200',
      'f.person': 'Schmidt Anna',
      'f.plenarprotokoll': '5590',
      'f.wahlperiode': '21',
      'f.datum.start': date,
      'f.datum.end': date,
    });
  });

  it('returns guidance for an unknown step', async () => {
    fetchDip.mockResolvedValueOnce(page([], 'last', 0));
    const result = await runToolContract(searchActivities, { positionId: '999999999' });
    expect(result.structuredContent).toMatchObject({
      totalCount: 0,
      items: [],
      guidance: expect.stringContaining('step'),
    });
    expectJsonParity(result);
  });

  it('caps the filtered step page and leaves remaining activities available', async () => {
    const rows = Array.from({ length: 101 }, (_, index) => activity(String(index + 1)));
    fetchDip
      .mockResolvedValueOnce(page(rows.slice(0, 100), 'next', 101))
      .mockResolvedValueOnce(page(rows.slice(100), 'last', 101));
    const filters = { positionId: '639200', descriptor: 'Klimaschutz' };
    const result = await runToolContract(searchActivities, { ...filters, limit: 999 });
    expect(result.structuredContent).toMatchObject({
      returnedCount: 100,
      totalCount: 101,
      nextCursor: expect.any(String),
    });
    expect(text(result)).toContain('Each response is limited to 100 rows.');
    expectJsonParity(result);
    const last = await runToolContract(searchActivities, {
      ...filters,
      cursor: continuation(result),
    });
    expect(last.structuredContent).toMatchObject({
      matchedSoFar: 101,
      items: [{ id: '101' }],
    });
    expect(last.structuredContent).not.toHaveProperty('nextCursor');
    expectJsonParity(last);
  });

  it('keeps printed page and filtered counts while deduplicating activity IDs across position batches', async () => {
    const speech = (id: string) => ({
      id,
      titel: 'Rede zum Gesetz',
      person_id: '42',
      aktivitaetsart: 'Rede',
      datum: date,
      aktualisiert: updatedAt,
      wahlperiode: 21,
      dokumentart: 'Plenarprotokoll',
      fundstelle: {
        id: '80',
        herausgeber: 'BT',
        dokumentnummer: '21/50',
        seite: '351 B',
        pdf_url: 'https://dserver.bundestag.de/protocol.pdf#P.351',
      },
      vorgangsbezug: [
        {
          id: '201',
          titel: 'Anderer Vorgang',
          vorgangstyp: 'Gesetzgebung',
          vorgangsposition: 'Beratung',
        },
      ],
      vorgangsbezug_anzahl: 11,
    });
    fetchDip
      .mockResolvedValueOnce(Response.json(proceeding('77')))
      .mockResolvedValueOnce(
        page(
          [
            { id: '1', dokumentart: null, fundstelle: null },
            { id: '2', dokumentart: 'Drucksache', fundstelle: { id: null, dokumentart: null } },
          ],
          'p1',
          3,
        ),
      )
      .mockResolvedValueOnce(
        page([{ ...speech('64'), aktivitaetsart: 'Zusatzfrage' }, speech('65')], 'a1', 2),
      )
      .mockResolvedValueOnce(page([], 'a1', 2))
      .mockResolvedValueOnce(page([{ id: '3' }], 'p2', 3))
      .mockResolvedValueOnce(page([speech('65'), speech('66')], 'a2', 2))
      .mockResolvedValueOnce(page([], 'a2', 2))
      .mockResolvedValueOnce(page([], 'p2', 3));
    const result = await runToolContract(searchActivities, {
      proceedingId: '77',
      personId: ' 00042 ',
      chamber: 'BT',
      activityType: 'Rede',
      descriptor: 'Klimaschutz',
      subjectArea: 'Umwelt',
      proceedingType: 'Gesetzgebung',
      dateFrom: date,
      term: 21,
    });
    expect(result.structuredContent).toMatchObject({
      returnedCount: 2,
      matchedSoFar: 2,
      totalCount: 2,
      proceedingFound: true,
      verifiedProceedingId: '77',
      items: [
        {
          id: '65',
          personId: '42',
          activityType: 'Rede',
          documentCitation: {
            designation: 'BT-PlPr. 21/50',
            page: '351 B',
            pdfUrl: 'https://dserver.bundestag.de/protocol.pdf#P.351',
          },
        },
        { id: '66' },
      ],
      linkedProceedings: [
        {
          activityIds: ['65', '66'],
          preview: [{ id: '201', positionName: 'Beratung' }],
          count: 11,
          allStepsVia: '65',
        },
      ],
    });
    expect(result.structuredContent).not.toHaveProperty('candidateCount');
    expectJsonParity(result);
    const batches = fetchDip.mock.calls.filter(([url]) => url.pathname.endsWith('/aktivitaet'));
    expect(batches.map(([url]) => url.searchParams.getAll('f.vorgangsposition_id'))).toEqual([
      ['1', '2'],
      ['1', '2'],
      ['3'],
      ['3'],
    ]);
    expect(batches.map(([url]) => url.searchParams.get('f.person_id'))).toEqual([
      '42',
      '42',
      '42',
      '42',
    ]);
    expect(batches[0]?.[0].searchParams.get('f.datum.start')).toBe(date);
    expect(batches[0]?.[0].searchParams.has('f.aktivitaetsart')).toBe(false);
    for (const [url] of batches) {
      expect(url.searchParams.get('f.zuordnung')).toBe('BT');
      expect(url.searchParams.get('f.deskriptor')).toBe('Klimaschutz');
      expect(url.searchParams.get('f.sachgebiet')).toBe('Umwelt');
      expect(url.searchParams.get('f.vorgangstyp')).toBe('Gesetzgebung');
    }
    for (const [url] of fetchDip.mock.calls) {
      if (url.pathname.endsWith('/vorgangsposition')) {
        expect(url.searchParams.get('f.vorgang')).toBe('77');
        expect(url.searchParams.has('f.zuordnung')).toBe(false);
      }
    }
  });

  it('stops an in-flight request when the MCP caller cancels', async () => {
    const controller = new AbortController();
    let signal: AbortSignal | null | undefined;
    const started = Promise.withResolvers<void>();
    fetchDip.mockImplementationOnce((_url, request) => {
      signal = request?.signal;
      started.resolve();
      return new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal?.reason), { once: true });
      });
    });
    const pending = runToolContract(
      searchActivities,
      { personName: 'Schmidt, Anna' },
      { context: { signal: controller.signal } },
    );
    await started.promise;
    controller.abort(new DOMException('Parliament search cancelled by caller.', 'AbortError'));
    const result = await pending;
    expect(signal?.aborted).toBe(true);
    expect(result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: Code.RequestCancelled } },
    });
    expect(text(result)).toContain('Parliament search cancelled by caller.');
    expect(fetchDip).toHaveBeenCalledTimes(1);
    expect(fetchDip.mock.calls[0]?.[0].searchParams.get('f.person')).toBe('Schmidt Anna');
  });

  it.each([
    {},
    { personId: '1', personName: 'Schmidt' },
    { chamber: 'BR' },
    { chamber: 'ZZ', personId: '1' },
    { personId: '0' },
    { positionId: '0' },
    { positionId: '639200', documentId: '5590' },
  ])('rejects invalid scope %j', async (input) => {
    const result = await runToolContract(searchActivities, input);
    expect(result).toMatchObject({
      isError: true,
      structuredContent: { error: { code: Code.InvalidParams } },
    });
    expect(fetchDip).not.toHaveBeenCalled();
  });

  it('requires a choice between a step and a whole proceeding', async () => {
    const result = await runToolContract(searchActivities, {
      positionId: '639200',
      proceedingId: '298723',
    });
    expect(result).toMatchObject({
      isError: true,
      structuredContent: {
        error: {
          code: Code.InvalidParams,
          data: {
            reason: 'invalid_arguments',
            recovery: { hint: 'Supply either proceedingId or positionId.' },
          },
        },
      },
    });
    expect(text(result)).toContain('Supply either proceedingId or positionId.');
    expect(fetchDip).not.toHaveBeenCalled();
  });
});

describe('search continuations', () => {
  it.each([1, 3])('drops a native total of 2 when DIP resumes at %i', async (latest) => {
    fetchDip.mockResolvedValueOnce(page([proceeding('1')], 'a', 2));
    if (latest === 1) fetchDip.mockResolvedValueOnce(page([], 'a', 1));
    else {
      fetchDip
        .mockResolvedValueOnce(page([proceeding('2'), proceeding('3')], 'b', 3))
        .mockResolvedValueOnce(page([], 'b', 3));
    }
    const first = await runToolContract(searchProceedings, { term: 21, limit: 1 });
    expect(first.structuredContent).toMatchObject({ totalCount: 2 });
    const last = await runToolContract(searchProceedings, {
      term: 21,
      cursor: continuation(first),
    });
    expectCountChange(last, 'vorgang', 2, latest);
    expect(last.structuredContent).toMatchObject({
      matchedSoFar: latest,
      returnedCount: latest - 1,
    });
    expect(last.structuredContent).not.toHaveProperty('nextCursor');
    expect(fetchDip).toHaveBeenCalledTimes(latest === 1 ? 2 : 3);
  });

  it('withholds candidate counts and the final filtered total after a count change', async () => {
    const person = { titel: 'Schmidt', nachname: 'Schmidt', funktion: ['MdB'] };
    fetchDip
      .mockResolvedValueOnce(page([{ ...person, id: '1' }], 'a', 4))
      .mockResolvedValueOnce(page([{ ...person, id: '2' }], 'b', 2))
      .mockResolvedValueOnce(page([], 'b', 2));
    const input = { term: 21, role: 'MdB' };
    const first = await runToolContract(searchPersons, { ...input, limit: 2 });
    expectCountChange(first, 'person', 4, 2);
    const last = await runToolContract(searchPersons, { ...input, cursor: continuation(first) });
    expectCountChange(last, 'person', 4, 2);
    expect(last.structuredContent).toMatchObject({ items: [], matchedSoFar: 2 });
    expect(last.structuredContent).not.toHaveProperty('nextCursor');
  });

  it.each(['vorgangsposition', 'drucksache'])(
    'retains a changed %s count across the next independent join batch',
    async (endpoint) => {
      const position = (id: string) => ({ id, dokumentart: 'Drucksache', fundstelle: { id } });
      const paper = (id: string) => ({
        id,
        titel: 'Drucksache',
        dokumentart: 'Drucksache',
        dokumentnummer: `21/${id}`,
        herausgeber: 'BT',
        datum: date,
        aktualisiert: updatedAt,
      });
      const positionsChanged = endpoint === 'vorgangsposition';
      fetchDip
        .mockResolvedValueOnce(Response.json(proceeding('77')))
        .mockResolvedValueOnce(page([position('1')], 'p1', positionsChanged ? 3 : 2))
        .mockResolvedValueOnce(page([paper('1')], 'd1', positionsChanged ? 1 : 3))
        .mockResolvedValueOnce(page([], 'd1', 1))
        .mockResolvedValueOnce(page([position('2')], 'p2', 2))
        .mockResolvedValueOnce(page([paper('2')], 'd2', 1))
        .mockResolvedValueOnce(page([], 'd2', 1))
        .mockResolvedValueOnce(page([], 'p2', 2));
      const input = { kind: 'paper', proceedingId: '77', limit: 1 } as const;
      const first = await runToolContract(searchDocuments, input);
      expect(first.structuredContent).not.toHaveProperty('countNotice');
      const next = await runToolContract(searchDocuments, {
        ...input,
        cursor: continuation(first),
      });
      expectCountChange(next, endpoint, 3, positionsChanged ? 2 : 1);
      const last = await runToolContract(searchDocuments, { ...input, cursor: continuation(next) });
      expectCountChange(last, endpoint, 3, positionsChanged ? 2 : 1);
      expect(last.structuredContent).toMatchObject({ matchedSoFar: 2, items: [] });
      expect(last.structuredContent).not.toHaveProperty('nextCursor');
    },
  );

  it('evicts the oldest continuation at the retained-byte limit and preserves newer results', async () => {
    const padding = '€'.repeat(2_097_152);
    fetchDip.mockImplementation(async (url) =>
      page(
        url.searchParams.has('cursor')
          ? []
          : [proceeding('41'), { ...proceeding('42'), fixture: { padding } }],
        'source-end',
        2,
      ),
    );
    const args = { title: 'Wasser', limit: 1 };
    const first = await runToolContract(searchProceedings, args);
    const second = await runToolContract(searchProceedings, args);
    await runToolContract(searchProceedings, args);
    await runToolContract(searchProceedings, args);
    const oldest = await runToolContract(searchProceedings, {
      ...args,
      cursor: continuation(first),
    });
    expect(oldest).toMatchObject({
      isError: true,
      structuredContent: { error: { data: { reason: 'invalid_cursor' } } },
    });
    expect(text(oldest)).toContain('Restart the same tool without its cursor');
    const newer = await runToolContract(searchProceedings, {
      ...args,
      cursor: continuation(second),
    });
    expectJsonParity(newer);
    expect(newer.structuredContent).toMatchObject({
      items: [{ id: '42' }],
      returnedCount: 1,
      matchedSoFar: 2,
      totalCount: 2,
    });
  });

  it.each([100, 101])(
    'serves at most 100 matches for limit %i and continues to the last short page',
    async (limit) => {
      fetchDip
        .mockResolvedValueOnce(
          page(
            Array.from({ length: 100 }, (_, i) => proceeding(String(i + 1))),
            'first',
            101,
          ),
        )
        .mockResolvedValueOnce(page([proceeding('101')], 'last', 101))
        .mockResolvedValueOnce(page([], 'last', 101));
      const first = await runToolContract(searchProceedings, { limit });
      expect(first.structuredContent).toMatchObject({
        returnedCount: 100,
        matchedSoFar: 100,
        totalCount: 101,
      });
      expect(
        searchProceedings.output.parse(first.structuredContent).items.map((row) => row.id),
      ).toEqual(Array.from({ length: 100 }, (_, i) => String(i + 1)));
      const second = await runToolContract(searchProceedings, {
        limit,
        cursor: continuation(first),
      });
      expect(second.structuredContent).toMatchObject({
        returnedCount: 1,
        matchedSoFar: 101,
        totalCount: 101,
        items: [{ id: '101' }],
      });
      expect(second.structuredContent).not.toHaveProperty('nextCursor');
      expect(fetchDip).toHaveBeenCalledTimes(2);
      for (const result of [first, second]) {
        expect(result.structuredContent).not.toHaveProperty('countNotice');
        if (limit === 100) expect(result.structuredContent).not.toHaveProperty('limitNotice');
        else
          expect(result.structuredContent).toMatchObject({
            limitNotice: expect.stringContaining('100'),
          });
      }
      expectJsonParity(first);
      expectJsonParity(second);
    },
  );

  it('keeps following native cursors once DIP totals have changed during the scan', async () => {
    fetchDip
      .mockResolvedValueOnce(page([proceeding('41')], 'first', 3))
      .mockResolvedValueOnce(page([proceeding('42')], 'second', 4))
      .mockResolvedValueOnce(page([proceeding('43')], 'third', 3))
      .mockResolvedValueOnce(page([proceeding('44')], 'last', 4))
      .mockResolvedValueOnce(page([], 'last', 4));
    const first = await runToolContract(searchProceedings, { title: 'Wasser', limit: 3 });
    expectJsonParity(first);
    expect(first.structuredContent).toMatchObject({ matchedSoFar: 3, returnedCount: 3 });
    expectCountChange(first, 'vorgang', 3, 3);
    const next = await runToolContract(searchProceedings, {
      title: 'Wasser',
      cursor: continuation(first),
    });
    expectJsonParity(next);
    expect(next.structuredContent).toMatchObject({
      items: [{ id: '44' }],
      matchedSoFar: 4,
      returnedCount: 1,
    });
    expectCountChange(next, 'vorgang', 3, 4);
    expect(next.structuredContent).not.toHaveProperty('nextCursor');
  });

  it('replays buffered rows and rejects a different caller, tool, filter, or expired cursor', async () => {
    fetchDip.mockResolvedValueOnce(
      page([proceeding('41'), proceeding('42'), proceeding('43')], 'upstream-secret-cursor', 3),
    );
    const context = {
      tenantId: 'parliament',
      auth: { sub: 'caller', clientId: 'client', scopes: [] },
    };
    const first = await runToolContract(
      searchProceedings,
      { title: 'Wasser', limit: 1 },
      { context },
    );
    expect(first.structuredContent).toMatchObject({
      items: [{ id: '41' }],
      nextCursor: expect.any(String),
      matchedSoFar: 1,
      totalCount: 3,
    });
    expect(text(first)).not.toContain('upstream-secret-cursor');
    const args = { title: 'Wasser', limit: 1, cursor: continuation(first) };
    const [next, replay] = await Promise.all([
      runToolContract(searchProceedings, args, { context }),
      runToolContract(searchProceedings, args, { context }),
    ]);
    for (const result of [next, replay]) {
      expect(result.structuredContent).toMatchObject({
        items: [{ id: '42' }],
        matchedSoFar: 2,
        totalCount: 3,
      });
      expectJsonParity(result);
    }
    expect(continuation(next)).not.toBe(continuation(replay));
    const anotherCaller = { ...context, auth: { ...context.auth, sub: 'other' } };
    const failures = await Promise.all([
      runToolContract(searchProceedings, args, { context: anotherCaller }),
      runToolContract(searchProceedings, { ...args, title: 'Luft' }, { context }),
      runToolContract(searchPersons, { term: 21, cursor: args.cursor }, { context }),
    ]);
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 15 * 60_000 + 1);
    try {
      failures.push(await runToolContract(searchProceedings, args, { context }));
    } finally {
      vi.restoreAllMocks();
    }
    for (const failure of failures) {
      expect(failure).toMatchObject({
        isError: true,
        structuredContent: {
          error: { code: Code.InvalidParams, data: { reason: 'invalid_cursor' } },
        },
      });
      expect(text(failure)).toContain('Restart the same tool without its cursor');
    }
    expect(fetchDip).toHaveBeenCalledTimes(1);
  });
});

describe('DIP error recovery', () => {
  it('returns the declared malformed-page recovery and does not expose source data', async () => {
    fetchDip.mockResolvedValueOnce(
      Response.json({ documents: 'sensitive source value', numFound: 3, cursor: 'next' }),
    );
    const result = await runToolContract(searchProceedings, {});
    expect(result).toMatchObject({
      isError: true,
      structuredContent: {
        error: {
          code: Code.SerializationError,
          data: {
            reason: 'dip_invalid_response',
            recovery: { hint: expect.stringContaining('Retry the same tool') },
          },
        },
      },
    });
    expect(text(result)).toContain('dip_invalid_response');
    expect(text(result)).toContain('Retry the same tool');
    expect(JSON.stringify(result)).not.toContain('sensitive source value');
    expect(fetchDip).toHaveBeenCalledTimes(1);
  });

  it.each([
    [400, Code.InvalidParams, 'dip_rejected_request', 'bundestag_list_reference', 1],
    [422, Code.InvalidParams, 'dip_rejected_request', 'bundestag_list_reference', 1],
    [405, Code.SerializationError, 'dip_invalid_response', 'Retry the same tool', 1],
    [401, Code.ConfigurationError, 'dip_unauthorized', 'BUNDESTAG_API_KEY', 1],
    [429, Code.ServiceUnavailable, 'dip_rate_limited', 'Retry the same tool', 3],
    [503, Code.ServiceUnavailable, 'dip_unavailable', 'Retry the same tool', 3],
  ] as const)(
    'returns a safe %i failure on both surfaces',
    async (status, code, reason, hint, attempts) => {
      vi.useFakeTimers();
      for (let attempt = 0; attempt < attempts; attempt++) {
        fetchDip.mockResolvedValueOnce(
          new Response('private upstream body fixture-key', {
            status,
            headers: { 'retry-after': '600' },
          }),
        );
      }
      const pending = runToolContract(searchProceedings, { title: 'Gesetz' });
      await vi.runAllTimersAsync();
      const result = await pending;
      expect(result).toMatchObject({
        isError: true,
        structuredContent: {
          error: { code, data: { reason, recovery: { hint: expect.stringContaining(hint) } } },
        },
      });
      expect(text(result)).toContain(reason);
      expect(text(result)).toContain(hint);
      expect(JSON.stringify(result)).not.toMatch(/private upstream body|fixture-key/);
      expect(fetchDip).toHaveBeenCalledTimes(attempts);
      if (status === 429 || status === 503) {
        expect(result.structuredContent).toMatchObject({
          error: { data: { retryable: true, retryAfter: 5 } },
        });
      }
    },
  );

  it.each([
    [
      'a redirect',
      'https://fixture.invalid/location-token',
      Code.SerializationError,
      'dip_invalid_response',
      'redirect',
      'Retry the same tool',
    ],
    [
      'the bot challenge',
      '/.enodia/challenge?redirect=%2Fapi%2Fv1%2Fvorgang%3Flocation-token',
      Code.ServiceUnavailable,
      'dip_challenged',
      'bot challenge',
      'BUNDESTAG_CHALLENGE_SOLVER_URL',
    ],
  ] as const)(
    'reports %s without following or echoing it',
    async (_label, location, code, reason, message, hint) => {
      fetchDip.mockResolvedValueOnce(new Response(null, { status: 303, headers: { location } }));
      const result = await runToolContract(searchProceedings, { title: 'Gesetz' });
      expect(result).toMatchObject({
        isError: true,
        structuredContent: {
          error: { code, data: { reason, recovery: { hint: expect.stringContaining(hint) } } },
        },
      });
      expect(text(result)).toContain(message);
      expect(text(result)).toContain(hint);
      expect(JSON.stringify(result)).not.toContain('location-token');
      expect(fetchDip).toHaveBeenCalledTimes(1);
      expect(fetchDip.mock.calls[0]?.[1]?.redirect).toBe('manual');
    },
  );
});
