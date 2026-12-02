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
  const prefix = number?.match(/^(BT|BR)\s*-\s*(Drs|PlPr)\.?\s+/i);
  if (!prefix || !number) return { chamber: publisher, documentNumber: number };
  const derived = prefix[1]?.toUpperCase() === 'BT' ? 'BT' : 'BR';
  const derivedKind = prefix[2]?.toLowerCase() === 'drs' ? 'paper' : 'protocol';
  if (derivedKind !== kind || (publisher && derived !== publisher))
    throw dipError(
      'invalid_reference',
      'The document designation conflicts with the supplied kind or chamber.',
    );
  return { chamber: derived, documentNumber: number.slice(prefix[0].length).trim() };
}
