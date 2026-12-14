/**
 * @fileoverview Activity previews and their reverse lookup through DIP steps.
 * @module tests/tools/search-steps
 */

import { JsonRpcErrorCode as Code } from '@cyanheads/mcp-ts-core/errors';
import { runToolContract } from '@cyanheads/mcp-ts-core/testing';
import { expect, it } from 'vitest';
import { searchActivities } from '@/mcp-server/tools/definitions/search-activities.tool.js';
import { searchSteps } from '@/mcp-server/tools/definitions/search-steps.tool.js';
import { continuation, expectJsonParity, page, text, useDip } from '../helpers/dip.js';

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
  ];
  fetchDip.mockResolvedValueOnce(page(rows, 'end', rows.length));
  const result = await runToolContract(searchActivities, { positionId: '639200', limit: 40 });
  expectJsonParity(result);
  const { items } = searchActivities.output.parse(result.structuredContent);
  expect(items[0]).toMatchObject({
    linkedProceedingCount: 9,
    linkedProceedingPreview: [{ id: '303107' }],
  });
  expect(items[1]?.linkedProceedingPreview).toBeUndefined();
  expect(items[2]?.linkedProceedingCount).toBeUndefined();
  expect(fetchDip).toHaveBeenCalledTimes(1);
  expect(result.structuredContent).toMatchObject({
    linkedProceedingNotice:
      'Incomplete proceeding previews for activity IDs 1652203, 31. Pass each ID separately as activityId to bundestag_search_steps.',
  });
});

it('limits the notice to confirmed omissions on the current page', async () => {
  fetchDip.mockResolvedValueOnce(
    page(
      [
        { ...speech, vorgangsbezug: [link], vorgangsbezug_anzahl: 1 },
        { ...speech, id: '32' },
      ],
      'end',
      2,
    ),
  );
  const result = await runToolContract(searchActivities, { positionId: '639200' });
  expectJsonParity(result);
  expect(result.structuredContent).not.toHaveProperty('linkedProceedingNotice');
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
