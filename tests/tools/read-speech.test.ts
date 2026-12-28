/** tests/tools/read-speech.test.ts — DIP activity joins and XML text windows. */
import { describe, expect, it } from 'vitest';
import { getDocument } from '@/mcp-server/tools/definitions/get-document.tool.js';
import {
  date,
  expectJsonParity,
  page,
  runToolContract,
  text,
  updatedAt,
  useDip,
} from '../helpers/dip.js';

const citation = {
  id: '5590',
  dokumentnummer: '20/120',
  dokumentart: 'Plenarprotokoll',
  herausgeber: 'BT',
  xml_url: 'https://dserver.bundestag.de/btp/20/20120.xml',
};
const doc = {
  ...citation,
  titel: 'Sitzung',
  aktualisiert: updatedAt,
  datum: date,
  fundstelle: citation,
};
const speech = {
  id: '1652203',
  titel: 'Thomas Heilmann, MdB, CDU/CSU',
  aktualisiert: updatedAt,
  datum: date,
  aktivitaetsart: 'Rede',
  wahlperiode: 20,
  fundstelle: { ...citation, seite: '14873C' },
};
const request = { kind: 'protocol', documentId: doc.id } as const;
const xml =
  '<dbtplenarprotokoll wahlperiode="20" sitzung-nr="120"><vorspann><inhaltsverzeichnis><ivz-eintrag><xref ref-type="rede" pnr="14873" div="C" rid="R"/></ivz-eintrag></inhaltsverzeichnis></vorspann><rede id="R"><p><redner><name><nachname>Heilmann</nachname></name></redner>Thomas Heilmann:</p><p>Hallo.</p><kommentar>(Beifall)</kommentar><name>Präsidentin:</name><p>Danke.</p></rede></dbtplenarprotokoll>';
const selector = { ...request, activityId: speech.id };

describe('protocol speech selection', () => {
  const http = useDip();

  it('keeps the whole DIP transcript when no activity is selected', async () => {
    http
      .mockResolvedValueOnce(Response.json(doc))
      .mockResolvedValueOnce(Response.json({ ...doc, text: 'All speakers' }));
    const result = await runToolContract(getDocument, request);
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({ text: 'All speakers', textSource: 'dip' });
  });

  it('returns one indexed speech with the printed labels and interjections', async () => {
    http
      .mockResolvedValueOnce(Response.json(doc))
      .mockResolvedValueOnce(Response.json(speech))
      .mockResolvedValueOnce(new Response(xml));
    const result = await runToolContract(getDocument, selector);
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      text: 'Thomas Heilmann:\nHallo.\n(Beifall)\nPräsidentin:\nDanke.',
      textSource: 'xml',
      effectiveFilters: selector,
    });
  });

  it.each([
    { kind: 'paper' },
    { mode: 'proceedings' },
    { startPage: 1 },
    { endPage: 2 },
    { positionId: '3' },
    { questionNumber: '1' },
    { limit: 1 },
    { cursor: 'abc' },
  ] as const)('rejects conflicts %o before DIP lookup', async (conflict) => {
    const result = await runToolContract(getDocument, { ...selector, ...conflict });
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'invalid_selector' } },
    });
    expect(text(result)).toContain('invalid_selector');
    expect(http).not.toHaveBeenCalled();
  });

  it('rejects malformed activity IDs before DIP lookup', async () => {
    const result = await runToolContract(getDocument, { ...selector, activityId: 'no' });
    expect(result.structuredContent).toMatchObject({
      error: { data: { reason: 'invalid_reference' } },
    });
    expect(text(result)).toContain('invalid_reference');
    expect(http).not.toHaveBeenCalled();
  });

  it.each([
    null,
    {},
    { id: '333' },
    { herausgeber: 'BR' },
    { dokumentart: 'Drucksache' },
    { dokumentnummer: '20/119' },
  ])('requires an activity citing this exact protocol %#', async (other) => {
    http.mockResolvedValueOnce(Response.json(doc)).mockResolvedValueOnce(
      other === null
        ? new Response(null, { status: 404 })
        : Response.json({
            ...speech,
            fundstelle: Object.keys(other).length ? { ...citation, ...other } : null,
          }),
    );
    const result = await runToolContract(getDocument, selector);
    expect(result.structuredContent).toMatchObject({
      error: {
        data: {
          reason: 'activity_document_mismatch',
          recovery: { hint: expect.stringContaining('bundestag_search_activities') },
        },
      },
    });
    expect(text(result)).toContain('activity_document_mismatch');
    expect(text(result)).toContain('bundestag_search_activities');
    expect(http).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['BR', '14873C'],
    ['BT', '14873'],
    ['BT', undefined],
    ['BT', '14873C'],
  ] as const)(
    'falls back to page guidance without a BT XML locator %#',
    async (herausgeber, seite) => {
      http
        .mockResolvedValueOnce(
          Response.json({
            ...doc,
            herausgeber,
            fundstelle: {
              ...citation,
              herausgeber,
              xml_url: herausgeber === 'BT' && seite === '14873C' ? null : citation.xml_url,
            },
          }),
        )
        .mockResolvedValueOnce(
          Response.json({ ...speech, fundstelle: { ...citation, herausgeber, seite } }),
        );
      const result = await runToolContract(getDocument, selector);
      expectJsonParity(result);
      expect(result.structuredContent).toMatchObject({
        textStatus: 'unavailable',
        textUnavailableReason: 'speech_unmapped',
        guidance: expect.stringContaining('startPage'),
      });
      if (!seite) expect(text(result)).toContain('if present');
      expect(http).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    [xml, 'speech_unmapped'],
    ['<broken>', 'xml_unavailable'],
  ] as const)('reports unavailable text with page recovery %#', async (source, reason) => {
    http
      .mockResolvedValueOnce(Response.json(doc))
      .mockResolvedValueOnce(Response.json({ ...speech, titel: 'Heil, MdB' }))
      .mockResolvedValueOnce(new Response(source));
    const result = await runToolContract(getDocument, selector);
    expectJsonParity(result);
    expect(result.structuredContent).toMatchObject({
      textStatus: 'unavailable',
      textUnavailableReason: reason,
      guidance: expect.stringContaining('startPage'),
    });
    expect(result.structuredContent).not.toHaveProperty('text');
  });

  it('ignores the appended page and continues a Unicode phrase window across selectors', async () => {
    http.mockImplementation(async (input) => {
      const url = new URL(input);
      if (url.pathname.endsWith('/plenarprotokoll'))
        return page(url.searchParams.get('cursor') === 'end' ? [] : [doc], 'end', 1);
      if (url.pathname.endsWith('/5590')) return Response.json(doc);
      if (url.pathname.endsWith('/1652203')) return Response.json(speech);
      if (url.href === citation.xml_url)
        return new Response(xml.replace('Hallo.', 'Hallo 🦉 Hallo.'));
      throw new Error('Unexpected request');
    });
    const first = await runToolContract(getDocument, {
      kind: 'protocol',
      documentNumber: 'BT-PlPr. 20/120, S. 14873C',
      activityId: ' 1652203 ',
      find: 'hallo',
      limitChars: 7,
    });
    expectJsonParity(first);
    expect(first.structuredContent).toMatchObject({
      text: 'Hallo 🦉',
      matchOffset: 17,
      nextMatchOffset: 25,
      nextOffsetChars: 24,
      effectiveFilters: { activityId: speech.id },
    });
    const { textRevision, effectiveFilters } = getDocument.output.parse(first.structuredContent);
    expect(effectiveFilters).not.toHaveProperty('startPage');
    const second = await runToolContract(getDocument, {
      ...selector,
      find: 'hallo',
      offsetChars: 25,
      textRevision,
      limitChars: 40001,
    });
    expectJsonParity(second);
    expect(second.structuredContent).toMatchObject({
      text: expect.stringMatching(/^Hallo\./),
      textRevision,
      nextMatchOffset: null,
      limitNotice: expect.stringContaining('40000'),
    });
    const empty = await runToolContract(getDocument, {
      ...selector,
      find: 'missing',
      textRevision,
    });
    expectJsonParity(empty);
    expect(empty.structuredContent).toMatchObject({ text: '', matchOffset: null, textRevision });
    for (const [options, reason] of [
      [{ offsetChars: 1000 }, 'invalid_offset'],
      [{ textRevision: 'past' }, 'text_changed'],
    ] as const) {
      const error = await runToolContract(getDocument, { ...selector, ...options });
      expect(error.structuredContent).toMatchObject({ error: { data: { reason } } });
      expect(text(error)).toContain(reason);
    }
  });
});
