/** tests/services/read-speech.test.ts — Official protocol XML matching and transport limits. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readSpeech } from '@/services/xml/read-speech.js';

const url = 'https://dserver.bundestag.de/btp/21/21010.xml';
const locator = {
  title: 'Dr. Änne von Berg, MdB',
  activityPage: 211,
  activityQuadrant: 'A',
  documentNumber: '21/10',
};
const index = '<xref ref-type="rede" pnr="211" div="A" rid="R"/>';
const body =
  '<rede id="R"><p><a id="r1"/><redner><name><vorname>Änne</vorname><nachname>von Berg</nachname></name></redner>Änne von Berg:</p><zitat><p>CO<sub>2</sub> &amp; mehr.</p></zitat><kommentar><![CDATA[(Beifall)]]></kommentar><p><redner><name><nachname>Schmidt</nachname></name></redner>Schmidt:</p><p>Frage?</p><name>Präsident:</name><p>Danke.</p></rede>';
function xml(speeches = body, entries = index) {
  return `<!DOCTYPE dbtplenarprotokoll SYSTEM "dbtplenarprotokoll.dtd"><dbtplenarprotokoll wahlperiode="21" sitzung-nr="10"><vorspann><inhaltsverzeichnis><ivz-block><ivz-eintrag>${entries}</ivz-eintrag></ivz-block></inhaltsverzeichnis></vorspann><sitzungsverlauf>${speeches}</sitzungsverlauf></dbtplenarprotokoll>`;
}
const unmapped = { status: 'unavailable', reason: 'speech_unmapped' };
const failed = { status: 'unavailable', reason: 'xml_unavailable' };
const get = (signal = new AbortController().signal) => readSpeech(url, locator, signal);

describe('protocol XML', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('reads an external-doctype document once, preserving inline text and visible labels', async () => {
    const fetch = vi.fn().mockResolvedValue(new Response(xml()));
    vi.stubGlobal('fetch', fetch);
    expect(await get()).toEqual({
      status: 'available',
      text: 'Änne von Berg:\nCO2 & mehr.\n(Beifall)\nSchmidt:\nFrage?\nPräsident:\nDanke.',
    });
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      url,
      expect.objectContaining({ redirect: 'manual', signal: expect.any(AbortSignal) }),
    );
  });

  it.each([
    xml(body.replace('von Berg', 'Berge')),
    xml(body.replace('von Berg', 'Bergmann')),
    xml(body.replace('<nachname>von Berg</nachname>', '')),
    xml(body.replace('id="R"', 'id="S"')),
    xml(body, index.replace('211', '212')),
    xml(body, index.replace('div="A"', 'div="B"')),
    xml(body, index.replace('rede', 'anlage')),
    xml(body, ''),
    xml(body + body),
    xml(body + body.replace('von Berg', 'Klein')),
    xml(body, index + index),
    xml().replace('sitzung-nr="10"', 'sitzung-nr="20"'),
    xml(body + body.replace('id="R"', 'id="S"'), index + index.replace('"R"', '"S"')),
    xml('', index),
  ])('refuses a missing or ambiguous speaker or locator %#', async (document) => {
    vi.stubGlobal('fetch', async () => new Response(document));
    expect(await get()).toEqual(unmapped);
  });

  it.each([
    ['Dr. Ursula von der Leyen', 'Ursula', 'Leyen'],
    ['Christian Kühn (Tübingen)', 'Christian', 'Kühn'],
    ['Dagmar G. Wöhrl', 'Dagmar G.', 'Wöhrl'],
    ['Dr. Hermann-Josef Tebroke', 'Hermann-Josef', 'Tebroke'],
  ])('keeps the indexed speaker %s', async (title, given, surname) => {
    const source = xml(body.replace('Änne', given).replace('von Berg', surname));
    vi.stubGlobal('fetch', async () => new Response(source));
    expect(
      await readSpeech(url, { ...locator, title }, new AbortController().signal),
    ).toMatchObject({
      status: 'available',
    });
  });

  it.each([
    ['Konrad Stockmeier, MdB', 'Carina'],
    ['Konrad Stockmeier, MdB', ''],
    ['Maja Konrad, MdB', 'Carina'],
  ])('does not assign Carina Konrad’s speech to %s (given name %s)', async (title, given) => {
    const source = xml(body.replace('Änne', given).replace('von Berg', 'Konrad'));
    vi.stubGlobal('fetch', async () => new Response(source));
    expect(await readSpeech(url, { ...locator, title }, new AbortController().signal)).toEqual(
      unmapped,
    );
  });

  it.each([
    'Schmidt',
    'von Berg-Lang',
    'Meyer, Minister von Berg',
    'Änne von Bergmann',
    'Änne Xvon Berg',
  ])('never uses another speaker or part of a name (%s)', async (title) => {
    vi.stubGlobal('fetch', async () => new Response(xml()));
    expect(await readSpeech(url, { ...locator, title }, new AbortController().signal)).toEqual(
      unmapped,
    );
  });

  it.each([
    '',
    '<html/>',
    '<dbtplenarprotokoll>',
    xml().slice(0, -5),
    `${xml()}<other/>`,
    xml().replace('&amp;', '&unknown;'),
    xml('<p>'.repeat(80) + '</p>'.repeat(80)),
    xml().replace('Danke', '\u0000'),
    xml()
      .replace('Danke', '&secret;')
      .replace('dtd">', 'dtd" [<!ENTITY secret SYSTEM "file:///invalid">]>'),
  ])('rejects invalid or incomplete XML %#', async (document) => {
    vi.stubGlobal('fetch', async () => new Response(document));
    expect(await get()).toEqual(failed);
  });

  it.each([
    url.replace('https:', 'http:'),
    url.replace('.de/', '.de.evil/'),
    url.replace('/btp/', '/brp/'),
    `${url}?key=x`,
    url.replace('.xml', '.pdf'),
  ])('does not fetch %s', async (other) => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    expect(await readSpeech(other, locator, new AbortController().signal)).toEqual(failed);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects failed, redirected, malformed UTF-8, declared and streamed oversized responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new TypeError('network'))
        .mockResolvedValueOnce(new Response(xml(), { status: 302 }))
        .mockResolvedValueOnce(new Response(new Uint8Array([255])))
        .mockResolvedValueOnce(new Response(xml(), { headers: { 'Content-Length': '16777217' } }))
        .mockResolvedValueOnce(new Response(new Blob([xml(), ' '.repeat(16777216)]))),
    );
    for (let i = 0; i < 5; i++) expect(await get()).toEqual(failed);
  });

  it('accepts exactly 16 MiB with a UTF-8 letter split across decoder chunks', async () => {
    const document = xml();
    const prefix = ' '.repeat(32767 - document.indexOf('Ä'));
    const padding = ' '.repeat(
      16777216 - prefix.length - new TextEncoder().encode(document).length,
    );
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(`${prefix}${document}${padding}`, {
          headers: { 'Content-Length': '16777216' },
        }),
    );
    expect(await get()).toMatchObject({
      status: 'available',
      text: expect.stringContaining('Änne von Berg:'),
    });
  });

  it('uses the remaining call budget and propagates cancellation during fetch', async () => {
    const caller = new AbortController();
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const fetch = vi.fn(async () => {
      caller.abort();
      return new Response(null, { status: 503 });
    });
    vi.stubGlobal('fetch', fetch);
    expect(await readSpeech(url, locator, caller.signal, 0)).toEqual(failed);
    expect(fetch).not.toHaveBeenCalled();
    await expect(readSpeech(url, locator, caller.signal, 7000)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(timeout).toHaveBeenCalledWith(7000);
  });

  it('distinguishes the XML deadline from caller cancellation', async () => {
    const timer = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timer.signal);
    const caller = new AbortController();
    vi.stubGlobal('fetch', async () => {
      timer.abort(new DOMException('timeout', 'TimeoutError'));
      throw timer.signal.reason;
    });
    expect(await get()).toEqual(failed);
    caller.abort();
    await expect(get(caller.signal)).rejects.toBe(caller.signal.reason);
  });
});
