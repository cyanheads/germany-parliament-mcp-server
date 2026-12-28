/** @fileoverview Normalize a printed document designation for search and lookup. */
import type { z } from '@cyanheads/mcp-ts-core';
import type { documentKindSchema } from '@/dip-records/citation.js';
import { dipError } from '@/services/dip/dip-contract.js';
import type { chamber } from './lookup-fields.js';

type Kind = z.infer<typeof documentKindSchema>;
type Chamber = z.infer<typeof chamber>;

function compactDecision(number: string) {
  return number.replace(/(\d)\s*\(Beschluss\)(?=\(|$)/i, '$1(B)');
}

/** Compare the requested number with DIP's native spelling without changing the returned citation. */
export function documentNumberKey(kind: Kind, publisher: Chamber, number: string | undefined) {
  if (!number) return;
  const normalized = kind === 'paper' ? compactDecision(number) : number;
  const folded = normalized.toLocaleLowerCase('de');
  return publisher === 'BT' ? folded.replace(/^([1-9])\//, '0$1/') : folded;
}

/** DIP puts a numbered zu supplement after the decision's own suffixes. */
function paperNumber(number: string, publisher: Chamber) {
  const supplement = /^(zu)(?:\s*\((\d+)\))?\s*(?=\d)/i.exec(number);
  let compact = number.replace(/([\d)])\s+(?=\([^()\s]+\))/gu, '$1');
  if (supplement) {
    compact = `${supplement[1]}${compact.slice(supplement[0].length)}`;
    if (supplement[2]) compact += `(${supplement[2]})`;
  }
  if (publisher === 'BT') compact = compact.replace(/\(neu\)$/i, '');
  return compactDecision(compact);
}

/** Separate an optional printed page from the filters common to search and direct lookup. */
export function documentReference(kind: Kind, publisher: Chamber, number: string | undefined) {
  if (number === undefined) return { chamber: publisher, documentNumber: number };
  const locator = /,\s*S\.\s*(-?\d+)(?:\s*[A-D])?$/i.exec(number);
  const citedPage = locator ? Number(locator[1]) : undefined;
  if (citedPage !== undefined && (!Number.isSafeInteger(citedPage) || citedPage < 1))
    throw dipError('invalid_reference', 'Supply a positive printed page number.');
  let normalized = number.slice(0, locator?.index).trimEnd();
  if (kind === 'paper')
    normalized = normalized.replace(
      /^(zu(?:\s*\(\d+\))?)\s+(Drucksache\s+|Drs\.\s*)(?=\d)/i,
      '$2$1 ',
    );
  const prefix = normalized.match(
    /^(?:(BT|BR)(?:\s*[-–—‑−]\s*|\s+))?((?:Drucksache|Plenarprotokoll)(?:\s|$)|(?:Drs|PlPr)(?:\.|\s|$))/i,
  );
  const [, qualifier, designation] = prefix ?? [];
  const derived =
    qualifier === undefined ? publisher : qualifier.toUpperCase() === 'BT' ? 'BT' : 'BR';
  const derivedKind = designation?.toLowerCase().startsWith('pl') ? 'protocol' : 'paper';
  if (prefix && (derivedKind !== kind || (publisher && derived !== publisher)))
    throw dipError(
      'invalid_reference',
      'The document designation conflicts with the supplied kind or chamber.',
    );
  const bare = normalized
    .slice(prefix?.[0].length)
    .trim()
    .replace(/(\d)\s*\/\s*(?=\d)/g, '$1/');
  const documentNumber = kind === 'paper' ? paperNumber(bare, derived) : bare;
  if (!documentNumber)
    throw dipError('invalid_reference', 'Supply a document number after the designation.');
  return { chamber: derived, documentNumber, citedPage };
}
