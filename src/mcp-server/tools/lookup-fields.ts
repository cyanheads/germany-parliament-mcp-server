/** @fileoverview Shared arguments and result fields for parliamentary record lookups. */
import { z } from '@cyanheads/mcp-ts-core';
import { documentKindSchema } from '@/dip-records/citation.js';
import {
  DIP_ATTRIBUTION,
  DIP_ERRORS,
  listMetadataShape,
  maxPageRows,
} from '@/services/dip/dip-contract.js';
import { normalizeDipPersonName } from '@/services/dip/dip-query.js';
import { emptySearchGuidance } from './empty-search-guidance.js';

function blankAsUnset(value: unknown) {
  if (typeof value !== 'string') return value;
  return value.trim() || undefined;
}

/** Accept an omitted or blank form field while advertising its canonical type. */
export function optionalField<T extends z.ZodType<string, string>>(schema: T) {
  return z.preprocess(blankAsUnset, schema.optional()).optional().meta({ type: 'string' });
}

export const optionalText = (description: string) =>
  optionalField(z.string().min(1)).describe(description);

/** Only DIP title searches combine repeated spellings as alternatives. */
export const titleFilter = (record: 'printed paper' | 'proceeding' | 'step') =>
  optionalText(
    `Word or phrase in a German ${record} title. Also searches umlaut variants of ae, oe and ue.`,
  );

export const personName = optionalField(
  z.string().refine((value) => normalizeDipPersonName(value).length > 0),
).describe(
  'Surname or surname-first full name, such as Schmidt, Anna. A comma marks the end of the surname. If the complete phrase has no person match, leading titles and particles may be omitted. See effectiveFilters for the phrase searched.',
);

const dipIdDigits = '0*[1-9]\\d*';

export const dipId = z
  .string()
  .trim()
  .regex(new RegExp(`^${dipIdDigits}$`), 'Use a positive decimal DIP record ID.')
  .transform((value) => value.replace(/^0+/, ''));

/** Documents have distinct ID spaces for protocols and papers. */
export const documentSelector = {
  documentKind: optionalField(documentKindSchema).describe(
    'Kind of the document selected by documentId.',
  ),
  documentId: optionalField(dipId).describe(
    'DIP document ID from bundestag_search_documents. Supply documentKind with it.',
  ),
};

type DocumentSelector = z.infer<z.ZodObject<typeof documentSelector>>;

/** Reject half a citation before a request can widen to the whole collection. */
export function checkDocumentPair(input: DocumentSelector, ctx: z.RefinementCtx) {
  if (Boolean(input.documentKind) !== Boolean(input.documentId))
    ctx.addIssue({ code: 'custom', message: 'Supply documentKind and documentId together.' });
}

/** Map the validated public selector to the DIP query and checkpoint keys. */
export function documentFilters<T extends DocumentSelector>({
  documentKind,
  documentId,
  ...filters
}: T) {
  return {
    ...filters,
    ...(documentKind === 'paper' && { paperId: documentId }),
    ...(documentKind === 'protocol' && { protocolId: documentId }),
  };
}

/** Advertise the identifier shape while leaving typed reference errors to the handler. */
export const dipIdReference = z.string().meta({ pattern: `^\\s*${dipIdDigits}\\s*$` });

/** Blank form values are accepted as omitted references. */
export const optionalDipIdReference = optionalField(z.string()).meta({
  type: 'string',
  pattern: `^\\s*(?:${dipIdDigits})?\\s*$`,
});
export const term = z
  .number()
  .int()
  .positive()
  .optional()
  .describe('Bundestag electoral term, including for Bundesrat records.');
export const chamber = optionalField(
  z.string().transform((value, ctx) => {
    const code = chamberNames.get(value.toLocaleLowerCase('de'));
    if (code) return code;
    ctx.addIssue({ code: 'custom', message: 'Use BT, BR, BV or EK.' });
    return z.NEVER;
  }),
).describe(
  'Chamber code or full German name: BT (Bundestag), BR (Bundesrat), BV (Bundesversammlung), EK (Europakammer).',
);
const chamberNames = new Map<string, 'BT' | 'BR' | 'BV' | 'EK'>([
  ['bt', 'BT'],
  ['bundestag', 'BT'],
  ['deutscher bundestag', 'BT'],
  ['br', 'BR'],
  ['bundesrat', 'BR'],
  ['bv', 'BV'],
  ['bundesversammlung', 'BV'],
  ['ek', 'EK'],
  ['europakammer', 'EK'],
] as const);

export const pageInput = {
  cursor: optionalText('Continuation from the previous response. Repeat the same filters.'),
  limit: z
    .number()
    .int()
    .min(1)
    .default(20)
    .describe(
      `Maximum matching rows to return. Requests above ${maxPageRows} are capped with a notice.`,
    ),
};

export const dateInput = {
  dateFrom: optionalField(z.iso.date()).describe('First document date, inclusive (YYYY-MM-DD).'),
  dateTo: optionalField(z.iso.date()).describe('Last document date, inclusive (YYYY-MM-DD).'),
  updatedFrom: optionalField(z.iso.datetime({ offset: true })).describe(
    'Earliest DIP update, inclusive, as a timestamp with timezone.',
  ),
  updatedTo: optionalField(z.iso.datetime({ offset: true })).describe(
    'Latest DIP update, inclusive, as a timestamp with timezone.',
  ),
};

export function checkDateRange(
  input: z.infer<z.ZodObject<typeof dateInput>>,
  ctx: z.RefinementCtx,
) {
  if (input.dateFrom && input.dateTo && input.dateFrom > input.dateTo)
    ctx.addIssue({
      code: 'custom',
      path: ['dateTo'],
      message: 'dateTo must be on or after dateFrom.',
    });
  if (
    input.updatedFrom &&
    input.updatedTo &&
    Date.parse(input.updatedFrom) > Date.parse(input.updatedTo)
  )
    ctx.addIssue({
      code: 'custom',
      path: ['updatedTo'],
      message: 'updatedTo must be on or after updatedFrom.',
    });
}

export const creditShape = {
  source: z.literal(DIP_ATTRIBUTION.source).describe('Joint Bundestag and Bundesrat source.'),
  sourceUrl: z.literal(DIP_ATTRIBUTION.sourceUrl).describe('Official DIP research portal.'),
  reuse: z.literal(DIP_ATTRIBUTION.reuse).describe('Free availability of the original data.'),
  processing: z.string().describe('Changes made to present the official records.'),
};

export const listErrors = [
  DIP_ERRORS.invalid_cursor,
  DIP_ERRORS.continuation_too_large,
  DIP_ERRORS.dip_unauthorized,
  DIP_ERRORS.dip_rate_limited,
  DIP_ERRORS.dip_unavailable,
  DIP_ERRORS.dip_rejected_request,
  DIP_ERRORS.dip_invalid_response,
  DIP_ERRORS.dip_challenged,
] as const;

export const readAnnotations = {
  readOnlyHint: true,
  idempotentHint: true,
  openWorldHint: true,
} as const;

export const listResultShape = {
  ...creditShape,
  ...listMetadataShape,
  effectiveFilters: z
    .record(z.string(), z.union([z.string(), z.number()]))
    .describe('Filters applied to this search.'),
  guidance: z
    .string()
    .optional()
    .describe('How to broaden an empty search or continue a partial page.'),
};

/** Expose the verified proceeding independently of DIP's abbreviated embedded links. */
export const joinedResultShape = {
  proceedingFound: z
    .boolean()
    .optional()
    .describe('Whether DIP has the proceeding supplied for the join.'),
  verifiedProceedingId: z
    .string()
    .optional()
    .describe('DIP proceeding ID used to select matching positions.'),
};

export function searchContext(
  filters: Record<string, string | number | undefined>,
  page: { returnedCount: number; matchedSoFar: number; nextCursor?: string | undefined },
  supplied = filters,
) {
  const effectiveFilters: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(filters))
    if (value !== undefined) effectiveFilters[key] = value;
  const guidance =
    page.returnedCount === 0 && page.nextCursor
      ? 'Continue with nextCursor to inspect further candidates.'
      : page.matchedSoFar === 0 && !page.nextCursor
        ? emptySearchGuidance(supplied)
        : undefined;
  return {
    ...DIP_ATTRIBUTION,
    processing: 'DIP records selected and presented with English field labels.',
    effectiveFilters,
    ...(guidance && { guidance }),
  };
}
