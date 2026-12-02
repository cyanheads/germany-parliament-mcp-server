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
    consultationStatus: 'f.beratungsstand',
    ...dates,
    title: 'f.titel',
    descriptor: 'f.deskriptor',
    gestaNumber: 'f.gesta',
    councilDocumentNumber: 'f.ratsdok',
    promulgationCitation: 'f.verkuendung_fundstelle',
    paperId: 'f.drucksache',
    protocolId: 'f.plenarprotokoll',
  },
  vorgangsposition: { proceedingId: 'f.vorgang', chamber: 'f.zuordnung' },
  drucksache: {
    ...documents,
    documentType: 'f.drucksachetyp',
    title: 'f.titel',
    originator: 'f.urheber',
    leadMinistry: 'f.ressort_fdf',
  },
  plenarprotokoll: documents,
  aktivitaet: {
    personId: 'f.person_id',
    personName: 'f.person',
    term: 'f.wahlperiode',
    activityType: null,
    ...dates,
  },
  person: { name: 'f.person', term: 'f.wahlperiode', role: null },
} satisfies Record<DipListRoute, Record<string, string | null>>;

const idFields = new Set(['paperId', 'protocolId', 'proceedingId', 'personId']);

/** Trim and canonicalize a decimal record identifier without numeric conversion. */
export function normalizeDipId(id: string): string {
  const result = dipId.safeParse(id.trim());
  if (!result.success) throw dipError('invalid_reference');
  return result.data;
}

/** Normalize a surname-first phrase to DIP's space-delimited syntax. */
export function normalizeDipPersonName(name: string): string {
  return name
    .replace(/\s*,\s*/, ' ')
    .trim()
    .replace(/\s+/g, ' ');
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
    params.append(param, value);
    if (name !== 'paperId' && name !== 'protocolId' && name !== 'proceedingId')
      callerFilters = true;
  }
  return { params, binding: binding.toString(), callerFilters };
}
