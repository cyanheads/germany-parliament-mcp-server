/** src/services/dip/dip-query.ts — explicit mappings for supported DIP list filters. */

import type { DipListRoute } from './dip-client.js';
import { dipId } from './dip-client.js';
import { dipError } from './dip-contract.js';

const dates = {
  dateFrom: 'f.datum.start',
  dateTo: 'f.datum.end',
  updatedFrom: 'f.aktualisiert.start',
  updatedTo: 'f.aktualisiert.end',
} as const;

const paperCredits = {
  originator: 'f.urheber',
  leadMinistry: 'f.ressort_fdf',
} as const;

const linkedDocument = { paperId: 'f.drucksache', protocolId: 'f.plenarprotokoll' } as const;

const documents = {
  term: 'f.wahlperiode',
  documentNumber: 'f.dokumentnummer',
  chamber: 'f.zuordnung',
  ...dates,
} as const;

const fields = {
  vorgang: {
    term: 'f.wahlperiode',
    proceedingType: 'f.vorgangstyp',
    subjectArea: 'f.sachgebiet',
    initiator: 'f.initiative',
    ...paperCredits,
    consultationStatus: 'f.beratungsstand',
    ...dates,
    title: 'f.titel',
    descriptor: 'f.deskriptor',
    gestaNumber: 'f.gesta',
    councilDocumentNumber: 'f.ratsdok',
    commissionDocumentNumber: 'f.kom',
    promulgationCitation: 'f.verkuendung_fundstelle',
    ...linkedDocument,
    questionNumber: 'f.frage_nummer',
  },
  vorgangsposition: {
    proceedingId: 'f.vorgang',
    activityId: 'f.aktivitaet',
    chamber: 'f.zuordnung',
    ...linkedDocument,
    term: 'f.wahlperiode',
    ...dates,
    proceedingType: 'f.vorgangstyp',
    documentType: 'f.drucksachetyp',
    title: 'f.titel',
    ...paperCredits,
  },
  drucksache: {
    ...documents,
    documentType: 'f.drucksachetyp',
    title: 'f.titel',
    ...paperCredits,
  },
  plenarprotokoll: documents,
  aktivitaet: {
    chamber: 'f.zuordnung',
    descriptor: 'f.deskriptor',
    subjectArea: 'f.sachgebiet',
    proceedingType: 'f.vorgangstyp',
    positionId: 'f.vorgangsposition_id',
    personId: 'f.person_id',
    personName: 'f.person',
    ...linkedDocument,
    questionNumber: 'f.frage_nummer',
    term: 'f.wahlperiode',
    activityType: null,
    ...dates,
  },
  person: { personId: 'f.id', name: 'f.person', term: 'f.wahlperiode', role: null, faction: null },
} satisfies Record<DipListRoute, Record<string, string | null>>;

const idFields = new Set([
  'paperId',
  'protocolId',
  'proceedingId',
  'personId',
  'positionId',
  'activityId',
]);

/** Trim and canonicalize a decimal record identifier without numeric conversion. */
export function normalizeDipId(id: string): string {
  const result = dipId.safeParse(id.trim());
  if (!result.success) throw dipError('invalid_reference');
  return result.data;
}

/** Normalize a surname-first phrase to DIP's space-delimited syntax. */
export function normalizeDipPersonName(name: string): string {
  return name.replaceAll(',', ' ').trim().replace(/\s+/gu, ' ');
}

/** Keep DIP literals intact. Expand only whole modern references to both DIP spellings. */
function commissionReferences(value: string): string[] {
  const modern =
    /^(?:[CK]OM\s*)?\((\d{4})\)\s*(\d+)(?:\s*(?:final|endg\.))?$/iu.exec(value) ??
    /^[CK]OM\s*\/\s*(\d{4})\s*\/\s*(\d+)(?:\s*(?:final|endg\.))?(\/\d+)?$/iu.exec(value) ??
    /^[CK]OM\s*\((\d{4})\)\s*(\d+)(?:\s*(?:final|endg\.))?(\/\d+)$/iu.exec(value);
  if (!modern) return [value];
  const [, year, number, revision = ''] = modern;
  return [`(${year}) ${number} endg.${revision}`, `(${year})${number} endg.${revision}`];
}

function councilReference(value: string) {
  const printed = /^ST\s+(\d+(?:\/\d+)?\/\d{2})(?:\s+(?:INIT|REV\s+(\d+)))?$/i.exec(value);
  if (!printed?.[1]) return value;
  return printed[2] ? `${printed[1]} REV ${printed[2]}` : printed[1];
}

function questionReference(value: string) {
  const number = value.replace(/^Frage\s+/i, '').replace(/\.$/, '');
  return /^(?:[A-Z]\.?)?\d+[A-Z]?(?:\s*[,-]\s*(?:[A-Z]\.?)?\d+[A-Z]?)*$/i.test(number)
    ? number
    : value;
}

function umlaut(pair: string) {
  return `${pair.charAt(0)}\u0308`.normalize();
}

/** DIP ORs repeated titles. Keep literal hits and avoid expanding a long title exponentially. */
function titleSpellings(title: string) {
  const pairs = /ae|oe|(?<![aeq])ue/gi;
  const matches = title.matchAll(pairs).take(5).toArray();
  if (matches.length > 4) return [title, title.replace(pairs, umlaut)];
  let spellings = [title];
  // Work backwards so replacing a pair never shifts the next match.
  for (const { 0: pair, index } of matches.reverse()) {
    const prefix = title.slice(0, index) + umlaut(pair);
    spellings = spellings.flatMap((text) => [text, prefix + text.slice(index + pair.length)]);
  }
  return spellings;
}

/** Build deterministic upstream parameters and a fingerprint input including local filters. */
export function dipQuery(
  route: DipListRoute,
  filters: Readonly<Record<string, string | number | undefined>>,
) {
  const params = new URLSearchParams();
  const binding = new URLSearchParams();
  const mapping = new Map<string, string | null>(Object.entries(fields[route]));
  let callerFilters = false;
  for (const name of Object.keys(filters).sort()) {
    const input = filters[name];
    if (input === undefined) continue;
    let value = String(input).trim();
    if (!value) continue;
    const param = mapping.get(name);
    if (param === undefined) throw new Error(`Unsupported DIP filter ${name} for ${route}`);
    if (idFields.has(name)) value = normalizeDipId(value);
    if (name === 'gestaNumber' || name === 'chamber') value = value.toUpperCase();
    if (name === 'name' || name === 'personName') value = normalizeDipPersonName(value);
    binding.append(name, value);
    if (param === null) continue;
    if (name === 'questionNumber') value = questionReference(value);
    if (name === 'councilDocumentNumber') value = councilReference(value);
    if (name === 'commissionDocumentNumber' || name === 'title') {
      const variants = name === 'title' ? titleSpellings(value) : commissionReferences(value);
      for (const variant of variants) params.append(param, variant);
    } else {
      params.append(param, value);
      if (route === 'drucksache' && name === 'documentNumber') {
        const expanded = value.replace(/(\d)\(B\)(?=\(|$)/i, '$1 (Beschluss)');
        if (expanded !== value) params.append(param, expanded);
      }
    }
    // Only internal reverse lookups are outside the caller's control.
    if (
      name !== 'proceedingId' &&
      !(route === 'vorgang' && (name === 'paperId' || name === 'protocolId'))
    )
      callerFilters = true;
  }
  return { params, binding: binding.toString(), callerFilters };
}
