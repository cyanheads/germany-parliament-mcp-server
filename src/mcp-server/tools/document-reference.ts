/** @fileoverview Normalize a printed document designation for search and lookup. */
import type { z } from '@cyanheads/mcp-ts-core';
import type { documentKindSchema } from '@/dip-records/citation.js';
import { dipError } from '@/services/dip/dip-contract.js';
import type { chamber } from './lookup-fields.js';

export function documentReference(
  kind: z.infer<typeof documentKindSchema>,
  publisher: z.infer<typeof chamber>,
  number: string | undefined,
) {
  const normalized =
    kind === 'paper' ? number?.replace(/([\d)])\s+(?=\([^()\s]+\))/gu, '$1') : number;
  const prefix = normalized?.match(
    /^(?:(BT|BR)(?:\s*[-–—‑−]\s*|\s+))?((?:Drucksache|Plenarprotokoll)(?:\s|$)|(?:Drs|PlPr)(?:\.|\s|$))/i,
  );
  if (!prefix || !normalized) return { chamber: publisher, documentNumber: normalized };
  const [, qualifier, designation] = prefix;
  const derived =
    qualifier === undefined ? publisher : qualifier.toUpperCase() === 'BT' ? 'BT' : 'BR';
  const derivedKind = designation?.toLowerCase().startsWith('pl') ? 'protocol' : 'paper';
  if (derivedKind !== kind || (publisher && derived !== publisher))
    throw dipError(
      'invalid_reference',
      'The document designation conflicts with the supplied kind or chamber.',
    );
  const documentNumber = normalized.slice(prefix[0].length).trim();
  if (!documentNumber)
    throw dipError('invalid_reference', 'Supply a document number after the designation.');
  return { chamber: derived, documentNumber };
}
