/**
 * @fileoverview Select one speech from an official Bundestag plenary protocol.
 * @module services/xml/read-speech
 */

import { setImmediate } from 'node:timers/promises';
import { parser } from 'sax';

type SpeechLocator = {
  title: string;
  activityPage: number;
  activityQuadrant: string;
  documentNumber: string;
};
type SpeechResult =
  | { status: 'available'; text: string }
  | { status: 'unavailable'; reason: 'speech_unmapped' | 'xml_unavailable' };

const maxBytes = 16 * 1024 * 1024;
const xmlUrl = /^https:\/\/dserver\.bundestag\.de\/btp\/\d+\/\d+\.xml(?:#[^\s]*)?$/u;
const failure = { status: 'unavailable', reason: 'xml_unavailable' } as const;

function nameKey(value: string) {
  return value.normalize().toLowerCase().trim().replace(/\s+/gu, ' ');
}

/** XML can omit surname particles (Ursula von der Leyen → Ursula, Leyen). */
function confirmedSpeaker(name: string, surname: string, given: string) {
  const key = nameKey(surname);
  if (!key || !` ${name}`.endsWith(` ${key}`)) return false;
  const before = name.slice(0, -key.length).trimEnd();
  const first = nameKey(given);
  return !first || !before || ` ${before} `.includes(` ${first} `);
}

/** The index precedes both the debate and annexes. Retain only the selected speeches. */
function speechParser({ title, activityPage, activityQuadrant, documentNumber }: SpeechLocator) {
  // DIP appends constituencies in parentheses and separates roles with commas.
  const name = nameKey(title.split(/,|\s\(/u, 1)[0] ?? '');
  const targets = new Map<string, 'indexed' | 'seen'>();
  let ambiguous = false;
  const xml = parser(true, { strictEntities: true, maxTagDepth: 64 });
  let inIndex = false;
  let speech: { surname: string; given: string; speakerSeen: boolean; text: string } | undefined;
  let inSpeaker = false;
  let namePart: 'surname' | 'given' | undefined;
  let confirmed = 0;
  let result = '';

  xml.onopentag = ({ name: tag, attributes }) => {
    if (xml.tags.length === 1) {
      if (tag !== 'dbtplenarprotokoll') throw new Error('Unexpected protocol root');
      const [term, sitting] = documentNumber.split('/');
      if (
        (attributes.wahlperiode && attributes.wahlperiode !== term) ||
        (attributes['sitzung-nr'] && attributes['sitzung-nr'] !== sitting)
      )
        ambiguous = true;
    }
    if (tag === 'inhaltsverzeichnis') inIndex = true;
    if (
      inIndex &&
      tag === 'xref' &&
      attributes['ref-type'] === 'rede' &&
      attributes.pnr === String(activityPage) &&
      attributes.div === activityQuadrant &&
      attributes.rid
    ) {
      if (targets.has(attributes.rid)) ambiguous = true;
      targets.set(attributes.rid, 'indexed');
    }
    if (tag === 'rede') {
      if (speech) throw new Error('Nested speech');
      if (attributes.id && targets.has(attributes.id)) {
        if (targets.get(attributes.id) === 'seen') ambiguous = true;
        targets.set(attributes.id, 'seen');
        speech = { surname: '', given: '', speakerSeen: false, text: '' };
      }
    }
    if (!speech) return;
    if (tag === 'redner') inSpeaker = true;
    if (inSpeaker && !speech.speakerSeen) {
      if (tag === 'nachname') namePart = 'surname';
      if (tag === 'vorname') namePart = 'given';
    }
  };
  xml.ontext = xml.oncdata = (chunk) => {
    if (!speech) return;
    if (namePart) speech[namePart] += chunk;
    if (!inSpeaker) speech.text += chunk;
  };
  xml.onclosetag = (tag) => {
    if (tag === 'inhaltsverzeichnis') inIndex = false;
    if (!speech) return;
    if (tag === 'nachname' || tag === 'vorname') namePart = undefined;
    if (tag === 'redner') {
      inSpeaker = false;
      speech.speakerSeen = true;
    }
    if (tag === 'p' || tag === 'kommentar' || (tag === 'name' && !inSpeaker)) speech.text += '\n';
    if (tag === 'rede') {
      if (confirmedSpeaker(name, speech.surname, speech.given)) {
        confirmed++;
        result = speech.text
          .trim()
          .replace(/\s+/gu, (space) => (/[\r\n]/u.test(space) ? '\n' : space));
      }
      speech = undefined;
    }
  };
  return {
    xml,
    finish() {
      xml.close();
      return !ambiguous && confirmed === 1 && result ? result : undefined;
    },
  };
}

/** Parse bounded chunks without loading the declared DTD or following external references. */
async function parseSpeech(response: Response, locator: SpeechLocator, signal: AbortSignal) {
  const { xml, finish } = speechParser(locator);
  const reader = response.body?.getReader();
  if (!reader) throw new Error('Missing XML body');
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let sinceYield = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new Error('Protocol exceeds XML limit');
      for (let offset = 0; offset < value.length; offset += 32768) {
        const part = value.subarray(offset, offset + 32768);
        const chunk = decoder.decode(part, { stream: true });
        if (/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/u.test(chunk))
          throw new Error('Invalid XML character');
        xml.write(chunk);
        sinceYield += part.length;
        if (sinceYield >= 262144) {
          await setImmediate();
          signal.throwIfAborted();
          sinceYield = 0;
        }
      }
    }
    xml.write(decoder.decode());
    return finish();
  } catch (error) {
    await reader.cancel();
    throw error;
  } finally {
    reader.releaseLock();
  }
}

/** Return unavailable on XML failures while propagating cancellation of the caller. */
export async function readSpeech(
  url: string,
  locator: SpeechLocator,
  signal: AbortSignal,
  remainingMs = 15_000,
): Promise<SpeechResult> {
  signal.throwIfAborted();
  if (!xmlUrl.test(url) || remainingMs <= 0) return failure;
  const deadline = AbortSignal.any([
    signal,
    AbortSignal.timeout(Math.ceil(Math.min(remainingMs, 15_000))),
  ]);
  try {
    const response = await fetch(url, {
      headers: { Accept: 'application/xml' },
      redirect: 'manual',
      signal: deadline,
    });
    if (response.status !== 200 || Number(response.headers.get('content-length')) > maxBytes) {
      await response.body?.cancel();
      signal.throwIfAborted();
      return failure;
    }
    const text = await parseSpeech(response, locator, deadline);
    deadline.throwIfAborted();
    return text
      ? { status: 'available', text }
      : { status: 'unavailable', reason: 'speech_unmapped' };
  } catch {
    signal.throwIfAborted();
    return failure;
  }
}
