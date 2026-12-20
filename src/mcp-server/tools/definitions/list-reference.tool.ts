/**
 * @fileoverview List Bundestag term dates, DIP filter examples, identifiers, and reuse terms.
 * @module mcp-server/tools/definitions/list-reference.tool
 */

import { tool, z } from '@cyanheads/mcp-ts-core';
import { escapeMarkdownInline, markdownLink } from '@cyanheads/mcp-ts-core/utils';
import { bundestagTerms } from '@/reference/bundestag-terms.js';
import { dipGuide } from '@/reference/dip-guide.js';
import { dipVocabularies, initiatorHint } from '@/reference/dip-vocabularies.js';
import { DIP_ATTRIBUTION } from '@/services/dip/dip-contract.js';

const topicSchema = z.enum([
  'terms',
  'proceedingTypes',
  'consultationStatuses',
  'subjectAreas',
  'initiators',
  'documentTypes',
  'activityTypes',
  'personRoles',
  'personFactions',
  'identifiers',
  'attribution',
]);

/** Return one static reference topic without querying DIP. */
export const listReference = tool('bundestag_list_reference', {
  title: 'List Bundestag and DIP Reference Data',
  description:
    'Look up Bundestag term dates, German DIP filter examples, identifier and citation formats, or source attribution and reuse terms. Use the German values in Bundestag search tools.',
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  input: z.strictObject({
    topic: topicSchema.describe('One reference topic to list.'),
  }),
  output: z.object({
    topic: topicSchema.describe('Requested reference topic.'),
    source: z.string().describe('DIP source credit.'),
    sourceUrl: z.string().describe('URL of the DIP website for source attribution.'),
    reuse: z.string().describe('Free availability statement for reuse.'),
    referenceUrl: z.string().describe('URL of the official documentation for the reference topic.'),
    note: z.string().describe('How the topic was prepared or how to use it.'),
    terms: z
      .array(
        z
          .object({
            term: z.number().int().positive().describe('Bundestag electoral term number.'),
            startDate: z.iso.date().describe('Official first date of the term.'),
            endDate: z.iso
              .date()
              .optional()
              .describe('Official end date, omitted for the open term.'),
          })
          .describe('One Bundestag electoral term and its official boundaries.'),
      )
      .optional()
      .describe('All electoral terms and their dates.'),
    filter: z.string().optional().describe('Search argument that accepts the German values.'),
    examples: z
      .array(
        z
          .object({
            value: z.string().describe('Exact German DIP filter value.'),
            englishGloss: z.string().describe('English gloss for reading the value.'),
          })
          .describe('German filter value with its English gloss.'),
      )
      .optional()
      .describe('Non-exhaustive German filter examples with English glosses.'),
    identifiers: z
      .array(
        z
          .object({
            name: z.string().describe('Identifier or citation type.'),
            example: z.string().describe('Example identifier or citation.'),
            guidance: z.string().describe('How to supply or cite this identifier.'),
          })
          .describe('Identifier or citation format with usage guidance.'),
      )
      .optional()
      .describe('DIP identifier and citation formats.'),
    reuseGuidance: z.array(z.string()).optional().describe('Summary of DIP reuse terms.'),
  }),
  handler({ topic }) {
    const attribution = { topic, ...DIP_ATTRIBUTION };
    switch (topic) {
      case 'terms':
        return {
          ...attribution,
          ...bundestagTerms,
          note: 'Dates are transcribed from the Bundestag parliamentary archive and converted to ISO format.',
        };
      case 'identifiers':
        return {
          ...attribution,
          referenceUrl: dipGuide.openApiUrl,
          note: 'Use bundestag_search_documents to resolve a document number to a DIP ID. Preserve source prefixes, suffixes and printed page references.',
          identifiers: dipGuide.identifiers,
        };
      case 'attribution':
        return {
          ...attribution,
          referenceUrl: dipGuide.reuseUrl,
          note: 'This English summary accompanies the official German reuse terms.',
          reuseGuidance: dipGuide.reuse,
        };
      default: {
        const note =
          'These examples are non-exhaustive. Pass the German value as shown. Other genuine DIP values are accepted.';
        return {
          ...attribution,
          referenceUrl: dipGuide.openApiUrl,
          note:
            topic === 'initiators'
              ? `${note} ${initiatorHint} For Kleine Anfrage, use Fraktion DIE LINKE in terms 19, 20 and 21. In term 20 also search separately for Gruppe Die Linke.`
              : note,
          ...dipVocabularies[topic],
        };
      }
    }
  },
  format(result) {
    const lines = [
      `## ${result.topic}`,
      markdownLink(result.source, result.sourceUrl),
      result.reuse,
      markdownLink('Official reference', result.referenceUrl),
      escapeMarkdownInline(result.note),
    ];
    if (result.terms) {
      for (const { term, startDate, endDate } of result.terms) {
        lines.push(`- ${term}: ${startDate}${endDate ? ` to ${endDate}` : ''}`);
      }
    }
    if (result.filter) lines.push(`Filter: ${result.filter}`);
    if (result.examples) {
      for (const { value, englishGloss } of result.examples) {
        lines.push(`- ${escapeMarkdownInline(value)}: ${escapeMarkdownInline(englishGloss)}`);
      }
    }
    if (result.identifiers) {
      for (const { name, example, guidance } of result.identifiers) {
        lines.push(
          `- ${escapeMarkdownInline(name)}: ${escapeMarkdownInline(example)}. ${escapeMarkdownInline(guidance)}`,
        );
      }
    }
    if (result.reuseGuidance) {
      for (const guidance of result.reuseGuidance)
        lines.push(`- ${escapeMarkdownInline(guidance)}`);
    }
    return [{ type: 'text', text: lines.join('\n\n') }];
  },
});
