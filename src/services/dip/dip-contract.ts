/** src/services/dip/dip-contract.ts — shared DIP attribution and response contracts. */

import { z } from '@cyanheads/mcp-ts-core';
import { JsonRpcErrorCode as Code, McpError } from '@cyanheads/mcp-ts-core/errors';

/** Source credit and reuse statement for DIP responses. */
export const DIP_ATTRIBUTION = {
  source: 'Deutscher Bundestag/Bundesrat – DIP',
  sourceUrl: 'https://dip.bundestag.de/',
  reuse: 'DIP provides these data free of charge, including for commercial reuse.',
} as const;

export const maxPageRows = 100;
export const maxTextChars = 40_000;

/** Disclose an effective serving limit even when fewer results are available. */
export function limitNotice(requested: number | undefined, unit: 'rows' | 'code points') {
  const maximum = unit === 'rows' ? maxPageRows : maxTextChars;
  return requested !== undefined && requested > maximum
    ? {
        limitNotice: `Requested ${requested} ${unit}. Each response is limited to ${maximum} ${unit}.`,
      }
    : {};
}

/** Paging fields shared by DIP list results. */
export const listMetadataShape = {
  limitNotice: z
    .string()
    .optional()
    .describe('Effective serving cap when the requested limit exceeds it.'),
  returnedCount: z.number().int().nonnegative().describe('Number of rows in this response'),
  matchedSoFar: z
    .number()
    .int()
    .nonnegative()
    .describe('Number of matching rows through this page'),
  totalCount: z.number().int().nonnegative().optional().describe('Exact total when available'),
  countNotice: z
    .string()
    .optional()
    .describe(
      'First and latest counts for the most recent DIP query whose count changed during pagination. Totals and candidate counts stay unavailable through the final page.',
    ),
  nextCursor: z.string().optional().describe('Continuation for the same tool and filters'),
  candidateCount: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe('DIP candidates before local filtering'),
  candidateCountScope: z
    .literal('DIP endpoint results')
    .optional()
    .describe('Scope of the candidate count'),
};

/** Tool error contract entries produced by the DIP service. */
export const DIP_ERRORS = {
  invalid_cursor: {
    reason: 'invalid_cursor',
    code: Code.InvalidParams,
    when: 'The continuation is unavailable on this instance, expired, evicted, or bound to a different query or caller.',
    recovery:
      'Restart the same tool without its cursor, then continue with the new cursor and the same filters.',
    thrownBy: 'service',
  },
  continuation_too_large: {
    reason: 'continuation_too_large',
    code: Code.ServiceUnavailable,
    when: 'The DIP continuation exceeded the saved state limit.',
    recovery: 'Refine the search, or query individual records by DIP ID.',
    thrownBy: 'service',
  },
  invalid_reference: {
    reason: 'invalid_reference',
    code: Code.InvalidParams,
    when: 'An identifier or qualified document number is invalid.',
    recovery:
      'Call bundestag_list_reference with topic identifiers, then retry with a DIP ID or a chamber-qualified document number.',
  },
  invalid_selector: {
    reason: 'invalid_selector',
    code: Code.InvalidParams,
    when: 'Document mode, pagination arguments, speech or printed-page selectors conflict.',
    recovery:
      'Use mode: "text" with at most one of activityId (protocols only), positionId or a printed page range. Use mode: "proceedings" to page linked proceedings with cursor and limit.',
  },
  ambiguous_document: {
    reason: 'ambiguous_document',
    code: Code.InvalidParams,
    when: 'Multiple DIP documents match the supplied number and chamber.',
    recovery:
      'Call bundestag_search_documents with kind, chamber, number and term, then retry bundestag_get_document with the matching document ID.',
  },
  document_lookup_incomplete: {
    reason: 'document_lookup_incomplete',
    code: Code.ServiceUnavailable,
    when: 'The deadline elapsed before the document number could be resolved.',
    recovery:
      'Retry with a term, or call bundestag_search_documents and use the matching document ID.',
    thrownBy: 'service',
  },
  activity_document_mismatch: {
    reason: 'activity_document_mismatch',
    code: Code.InvalidParams,
    when: 'The activity is unknown or does not cite the requested protocol.',
    recovery:
      'Call bundestag_search_activities and use the activity ID and protocol documentId from the same result.',
  },
  position_document_mismatch: {
    reason: 'position_document_mismatch',
    code: Code.InvalidParams,
    when: 'The position does not cite the requested document.',
    recovery:
      'Call bundestag_get_proceeding and use the cited document kind and ID from that position.',
  },
  text_changed: {
    reason: 'text_changed',
    code: Code.InvalidParams,
    when: 'The text revision differs from the supplied revision.',
    recovery:
      'Call bundestag_get_document from offsetChars 0 and continue with the new text revision and offsets.',
  },
  invalid_offset: {
    reason: 'invalid_offset',
    code: Code.InvalidParams,
    when: 'The offset exceeds the length of the available text.',
    recovery:
      'Call bundestag_get_document from offsetChars 0 and continue with the new text revision and offsets.',
  },
  dip_unauthorized: {
    reason: 'dip_unauthorized',
    code: Code.ConfigurationError,
    when: 'DIP refused the configured API key.',
    recovery:
      'Set BUNDESTAG_API_KEY to a current key from the DIP API help page, then retry the tool.',
    thrownBy: 'service',
  },
  dip_rate_limited: {
    reason: 'dip_rate_limited',
    code: Code.ServiceUnavailable,
    when: 'DIP or the request queue is rate limited.',
    recovery: 'Retry the same tool after the indicated wait or when DIP is available.',
    retryable: true,
    thrownBy: 'service',
  },
  dip_unavailable: {
    reason: 'dip_unavailable',
    code: Code.ServiceUnavailable,
    when: 'DIP could not respond within the request budget.',
    recovery: 'Retry the same tool after the indicated wait or when DIP is available.',
    retryable: true,
    thrownBy: 'service',
  },
  dip_rejected_request: {
    reason: 'dip_rejected_request',
    code: Code.InvalidParams,
    when: 'DIP rejected a supported filter.',
    recovery:
      'Check the filter with bundestag_list_reference and retry. Report a repeated rejection of a supported filter.',
    thrownBy: 'service',
  },
  dip_invalid_response: {
    reason: 'dip_invalid_response',
    code: Code.SerializationError,
    when: 'DIP returned malformed or oversized data, a redirect or unexpected status, or a different record than requested.',
    recovery:
      'Retry the same tool. Report a repeated invalid response with the tool name and record ID.',
    thrownBy: 'service',
  },
  dip_challenged: {
    reason: 'dip_challenged',
    code: Code.ServiceUnavailable,
    when: 'DIP answered with its bot challenge, and no challenge solver cleared it.',
    recovery:
      'Retry the same tool later. If DIP challenges every call, point BUNDESTAG_CHALLENGE_SOLVER_URL at a working FlareSolverr-compatible solver and restart the server.',
    thrownBy: 'service',
  },
} as const;

/** Construct a service error with safe diagnostic fields and the tool's reason. */
export function dipError(
  reason: keyof typeof DIP_ERRORS,
  message?: string,
  data?: Record<string, unknown>,
  code?: Code,
) {
  const entry = DIP_ERRORS[reason];
  return new McpError(code ?? entry.code, message ?? entry.when, {
    ...('retryable' in entry && { retryable: entry.retryable }),
    ...data,
    reason,
  });
}
