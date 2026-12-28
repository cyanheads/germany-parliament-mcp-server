/**
 * @fileoverview Activity previews and their reverse lookup through DIP steps.
 * @module tests/tools/search-steps
 */

import { JsonRpcErrorCode as Code } from '@cyanheads/mcp-ts-core/errors';
import { expect, it } from 'vitest';
import { searchActivities } from '@/mcp-server/tools/definitions/search-activities.tool.js';
import { searchSteps } from '@/mcp-server/tools/definitions/search-steps.tool.js';
import {
  continuation,
  expectJsonParity,
  page,
  runToolContract,
  text,
  useDip,
} from '../helpers/dip.js';

const fetchDip = useDip();
const timestamp = { datum: '2023-09-08', aktualisiert: '2023-12-05T09:56:53+01:00' };
const speech = {
  id: '1652203',
  titel: 'Rede',
  aktivitaetsart: 'Rede',
  wahlperiode: 20,
  ...timestamp,
};
const link = { id: '303107', titel: 'Antrag', vorgangstyp: 'Antrag' };

it('keeps missing activity previews and counts independent without fetching steps', async () => {
  const rows = [
    { ...speech, vorgangsbezug: [link], vorgangsbezug_anzahl: 9 },
    { ...speech, id: '31', vorgangsbezug_anzahl: 2 },
    { ...speech, id: '32', vorgangsbezug: [link] },
    { ...speech, id: '33', vorgangsbezug: [link], vorgangsbezug_anzahl: 1 },
    { ...speech, id: '34', vorgangsbezug_anzahl: 0 },
    { ...speech, id: '35' },
    { ...speech, id: '36', vorgangsbezug: [], vorgangsbezug_anzahl: 2 },
    { ...speech, id: '37', vorgangsbezug: [link], vorgangsbezug_anzahl: null },
  ];
  fetchDip.mockResolvedValueOnce(page(rows, 'end', rows.length));
  const result = await runToolContract(searchActivities, { positionId: '639200', limit: 40 });
  expectJsonParity(result);
  const { items, linkedProceedings } = searchActivities.output.parse(result.structuredContent);
  const preview = [{ id: '303107', title: 'Antrag', proceedingType: 'Antrag' }];
  expect(linkedProceedings).toEqual([
    { activityIds: ['1652203'], preview, count: 9, allStepsVia: '1652203' },
    { activityIds: ['32', '37'], preview },
    { activityIds: ['33'], preview, count: 1 },
  ]);
  expect(linkedProceedings[1]).not.toHaveProperty('count');
  for (const item of items) {
    expect(item).not.toHaveProperty('linkedProceedingCount');
    expect(item).not.toHaveProperty('linkedProceedingPreview');
  }
  expect(fetchDip).toHaveBeenCalledTimes(1);
  expect(result.structuredContent).not.toHaveProperty('linkedProceedingNotice');
});

it('groups identical ordered protocol previews on this page only', async () => {
  const other = { ...link, id: '301536' };
  const row = { ...speech, vorgangsbezug: [link, other], vorgangsbezug_anzahl: 9 };
  fetchDip.mockResolvedValueOnce(
    page(
      [
        row,
        { ...row, id: '32', vorgangsbezug: [other, link] },
        { ...row, id: '33', vorgangsbezug: [{ ...link, vorgangsposition: 'Rede' }, other] },
        { ...row, id: '34' },
        { ...row, id: '35' },
      ],
      'end',
      5,
    ),
  );
  const input = { documentKind: 'protocol', documentId: '5590', limit: 4 } as const;
  const result = await runToolContract(searchActivities, input);
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    linkedProceedings: [
      { activityIds: ['1652203', '34'], allStepsVia: '1652203' },
      { activityIds: ['32'], allStepsVia: '32' },
      { activityIds: ['33'], allStepsVia: '33' },
    ],
  });
  const last = await runToolContract(searchActivities, { ...input, cursor: continuation(result) });
  expectJsonParity(last);
  expect(last.structuredContent).toMatchObject({
    linkedProceedings: [{ activityIds: ['35'], allStepsVia: '35' }],
  });
  expect(last.structuredContent).not.toHaveProperty('nextCursor');
  expect(fetchDip).toHaveBeenCalledTimes(1);
});

const step = {
  titel: 'Beratung',
  vorgangsposition: 'Beratung',
  zuordnung: 'BT',
  ...timestamp,
  fundstelle: { id: '5590', anfangsseite: 14855, endseite: 14892 },
};

it('pages all steps by activity, including links outside the preview', async () => {
  const pairs = [
    ['639202', '303107'],
    ['639203', '301536'],
    ['639210', '301520'],
    ['639205', '301060'],
    ['639206', '298662'],
    ['639207', '298665'],
    ['639211', '299349'],
    ['639208', '300783'],
    ['639200', '298723'],
  ] as const;
  const rows = pairs.map(([id, vorgang_id]) => ({
    ...step,
    id,
    vorgang_id,
    vorgangsposition: id === '639200' ? '2. Beratung' : 'Beratung',
  }));
  fetchDip.mockResolvedValueOnce(page(rows, 'end', 9));
  const args = { activityId: ' 001652203 ', limit: 4 };
  const first = await runToolContract(searchSteps, args);
  expectJsonParity(first);
  const cursor = continuation(first);
  const wrong = await runToolContract(searchSteps, { activityId: '1815040', cursor });
  expect(wrong.structuredContent).toMatchObject({ error: { data: { reason: 'invalid_cursor' } } });
  expect(text(wrong)).toContain('Restart the same tool without its cursor');
  const second = await runToolContract(searchSteps, { ...args, activityId: '1652203', cursor });
  const last = await runToolContract(searchSteps, { ...args, cursor: continuation(second) });
  expectJsonParity(second);
  expectJsonParity(last);
  const ids = [];
  for (const [result, count] of [
    [first, 4],
    [second, 4],
    [last, 1],
  ] as const) {
    expect(result.structuredContent).toMatchObject({
      effectiveFilters: { activityId: '1652203' },
      totalCount: 9,
      returnedCount: count,
    });
    ids.push(...searchSteps.output.parse(result.structuredContent).items.map((row) => row.id));
  }
  expect(new Set(ids).size).toBe(9);
  expect(searchSteps.output.parse(first.structuredContent).items[0]).toMatchObject({
    id: '639202',
    proceedingId: '303107',
    documentCitation: { documentId: '5590', startPage: 14855, endPage: 14892 },
  });
  expect(last.structuredContent).toMatchObject({
    items: [{ id: '639200', proceedingId: '298723' }],
  });
  expect(last.structuredContent).not.toHaveProperty('nextCursor');
  expect(fetchDip).toHaveBeenCalledTimes(1);
  const url = fetchDip.mock.calls[0]?.[0];
  expect(url?.pathname).toMatch(/\/vorgangsposition$/);
  expect(url?.searchParams.toString()).toBe('f.aktivitaet=1652203');
});

it('combines step filters, binds the public selectors and retains sparse ministries', async () => {
  const input = {
    documentKind: 'paper',
    documentId: '00258201',
    chamber: 'Bundesrat',
    term: 20,
    dateFrom: '2021-01-01',
    dateTo: '2022-01-01',
    updatedFrom: '2022-01-01T00:00:00Z',
    updatedTo: '2022-01-01T00:00:00Z',
    title: 'Fluessiggas',
    documentType: 'Gesetzentwurf',
    proceedingType: 'Gesetzgebung',
    originator: 'Bundesregierung',
    leadMinistry: 'Bundesministerium der Finanzen',
    limit: 1,
  } as const;
  const row = {
    ...step,
    id: '602961',
    vorgang_id: '282595',
    zuordnung: 'BR',
    ressort: [{ titel: 'Finanzen', federfuehrend: true }],
  };
  fetchDip.mockResolvedValueOnce(page([row, { ...row, id: '602962' }], 'end', 2));
  const first = await runToolContract(searchSteps, input);
  expectJsonParity(first);
  const { limit, ...filters } = input;
  expect(first.structuredContent).toMatchObject({
    effectiveFilters: { ...filters, documentId: '258201', chamber: 'BR' },
    items: [{ ministries: [{ name: 'Finanzen', lead: true }] }],
  });
  const params = fetchDip.mock.calls[0]?.[0].searchParams;
  expect(Object.fromEntries(params ?? [])).toEqual({
    'f.drucksache': '258201',
    'f.zuordnung': 'BR',
    'f.wahlperiode': '20',
    'f.datum.start': input.dateFrom,
    'f.datum.end': input.dateTo,
    'f.aktualisiert.start': input.updatedFrom,
    'f.aktualisiert.end': input.updatedTo,
    'f.titel': 'Flüssiggas',
    'f.drucksachetyp': input.documentType,
    'f.vorgangstyp': input.proceedingType,
    'f.urheber': input.originator,
    'f.ressort_fdf': input.leadMinistry,
  });
  expect(params?.getAll('f.titel')).toEqual(['Fluessiggas', 'Flüssiggas']);
  const cursor = continuation(first);
  for (const change of [
    { documentKind: 'protocol' as const },
    { title: 'Flüssiggas' },
    { dateFrom: undefined },
  ]) {
    const wrong = await runToolContract(searchSteps, { ...input, ...change, cursor });
    expect(wrong.structuredContent).toMatchObject({
      error: { data: { reason: 'invalid_cursor' } },
    });
  }
  const next = await runToolContract(searchSteps, { ...input, cursor });
  expectJsonParity(next);
  expect(next.structuredContent).toMatchObject({ items: [{ id: '602962' }], matchedSoFar: 2 });
  expect(fetchDip).toHaveBeenCalledTimes(1);
});

it('intersects protocol and activity IDs and identifies a rejected document filter', async () => {
  fetchDip
    .mockResolvedValueOnce(page([], 'end', 0))
    .mockResolvedValueOnce(new Response(null, { status: 400 }));
  const input = { documentKind: 'protocol', documentId: '05590' } as const;
  const empty = await runToolContract(searchSteps, { ...input, activityId: '123' });
  expectJsonParity(empty);
  expect(fetchDip.mock.calls[0]?.[0].searchParams.toString()).toBe(
    'f.aktivitaet=123&f.plenarprotokoll=5590',
  );
  const rejected = await runToolContract(searchSteps, input);
  expect(rejected.structuredContent).toMatchObject({
    error: { code: Code.InvalidParams, data: { reason: 'dip_rejected_request' } },
  });
  expect(text(rejected)).toContain('DIP rejected');
});

it('returns guidance for an unknown activity', async () => {
  fetchDip.mockResolvedValueOnce(page([], 'empty', 0));
  const result = await runToolContract(searchSteps, { activityId: '999999999' });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({
    items: [],
    totalCount: 0,
    guidance: expect.stringContaining('bundestag_search_activities'),
  });
});

it('caps a step page and resumes on the next DIP page', async () => {
  const rows = Array.from({ length: 100 }, (_, i) => ({
    ...step,
    id: String(i + 1),
    vorgang_id: '77',
  }));
  fetchDip
    .mockResolvedValueOnce(page(rows, 'more', 101))
    .mockResolvedValueOnce(page([{ ...step, id: '101', vorgang_id: '77' }], 'end', 101));
  const first = await runToolContract(searchSteps, { activityId: '31', limit: 101 });
  expectJsonParity(first);
  expect(first.structuredContent).toMatchObject({
    returnedCount: 100,
    limitNotice: expect.any(String),
  });
  const last = await runToolContract(searchSteps, {
    activityId: '31',
    limit: 100,
    cursor: continuation(first),
  });
  expectJsonParity(last);
  expect(last.structuredContent).toMatchObject({ items: [{ id: '101' }], matchedSoFar: 101 });
  expect(last.structuredContent).not.toHaveProperty('limitNotice');
  expect(fetchDip.mock.calls[1]?.[0].searchParams.get('cursor')).toBe('more');
});

// Exercise the framework's input validation with arguments outside the advertised schema.
const rawSteps: Parameters<typeof runToolContract>[0] = searchSteps;

it.each([
  { limit: 4 },
  { cursor: 'more' },
  { title: '  ' },
  { documentKind: 'paper' },
  { documentId: '1' },
  { documentKind: 'paper', documentId: '0' },
  { term: 20, descriptor: 'Test' },
  { dateFrom: '2020-03-02', dateTo: '2020-03-01' },
  { updatedFrom: '2021-01-01T00:00:00Z', updatedTo: '2021-01-01T00:00:00+01:00' },
])('rejects incomplete step selectors before I/O %j', async (input) => {
  const result = await runToolContract(rawSteps, input);
  expect(result.structuredContent).toMatchObject({ error: { code: Code.InvalidParams } });
  expect(text(result)).toContain('bundestag_search_steps');
  expect(fetchDip).not.toHaveBeenCalled();
});

it('accepts a losslessly repaired positive integer and advertises a string ID', async () => {
  expect(searchSteps.input.safeParse({ activityId: 1 }).success).toBe(false);
  fetchDip.mockResolvedValueOnce(page([], 'empty', 0));
  const result = await runToolContract(rawSteps, { activityId: 1 });
  expectJsonParity(result);
  expect(result.structuredContent).toMatchObject({ effectiveFilters: { activityId: '1' } });
});

it.each([
  {},
  { activityId: '' },
  { activityId: '0' },
  { activityId: '1.5' },
  { activityId: '-1' },
  { activityId: '1,2' },
  { activityId: 1.5 },
  { activityId: 9007199254740992 },
])('requires one positive decimal activity ID for %j', async (input) => {
  const result = await runToolContract(rawSteps, input);
  expect(result.structuredContent).toMatchObject({ error: { code: Code.InvalidParams } });
  expect(text(result)).toContain('activityId');
  expect(fetchDip).not.toHaveBeenCalled();
});
