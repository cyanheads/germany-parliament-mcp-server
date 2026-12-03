/**
 * @fileoverview DIP parliamentary document citations and printed page references.
 * @module dip-records/citation
 */

import { z } from '@cyanheads/mcp-ts-core';

export const documentKindSchema = z
  .enum(['paper', 'protocol'])
  .describe('Parliamentary document kind.');
export const sourceDocumentKindSchema = z.enum(['Drucksache', 'Plenarprotokoll']);

export const citationSchema = z.object({
  documentId: z.string().optional().describe('DIP document ID.'),
  kind: documentKindSchema.optional().describe('Document kind when DIP identifies it.'),
  publisher: z.string().optional().describe('DIP publisher code.'),
  documentNumber: z.string().optional().describe('Document number as published by DIP.'),
  designation: z.string().optional().describe('Publisher-qualified parliamentary citation.'),
  date: z.string().optional().describe('Document date.'),
  distributionDate: z.string().optional().describe('Date the document was distributed.'),
  questionNumber: z
    .string()
    .optional()
    .describe('Question number or numbers within the cited document, as printed.'),
  agendaItem: z.number().int().optional().describe('Agenda item number in the sitting.'),
  agendaItemSuffix: z.string().optional().describe('Supplement to the agenda item number.'),
  pdfUrl: z
    .string()
    .optional()
    .describe('Official PDF URL, including any fragment supplied by DIP.'),
  xmlUrl: z.string().optional().describe('Official XML URL where DIP supplies one.'),
  page: z.string().optional().describe('Printed page reference as supplied by DIP.'),
  startPage: z.number().int().optional().describe('First printed page.'),
  endPage: z.number().int().optional().describe('Last printed page.'),
  startQuadrant: z.string().optional().describe('Quadrant on the first printed page.'),
  endQuadrant: z.string().optional().describe('Quadrant on the last printed page.'),
});

export const rawCitationSchema = z.object({
  id: z.string().nullish(),
  dokumentart: sourceDocumentKindSchema.nullish(),
  herausgeber: z.string().nullish(),
  dokumentnummer: z.string().nullish(),
  datum: z.string().nullish(),
  verteildatum: z.string().nullish(),
  frage_nummer: z.string().nullish(),
  top: z.number().int().nullish(),
  top_zusatz: z.string().nullish(),
  pdf_url: z.string().nullish(),
  xml_url: z.string().nullish(),
  seite: z.string().nullish(),
  anfangsseite: z.number().int().nullish(),
  endseite: z.number().int().nullish(),
  anfangsquadrant: z.string().nullish(),
  endquadrant: z.string().nullish(),
});

/** Maps the two DIP document types to the tool selector. */
export function documentKind(
  sourceKind: z.infer<typeof sourceDocumentKindSchema>,
): z.infer<typeof documentKindSchema> {
  return sourceKind === 'Drucksache' ? 'paper' : 'protocol';
}

/** Formats the official BT/BR designation or preserves the other source publisher. */
export function documentDesignation(
  publisher: string,
  kind: z.infer<typeof documentKindSchema>,
  documentNumber: string,
): string {
  if (publisher === 'BT' || publisher === 'BR') {
    return `${publisher}-${kind === 'paper' ? 'Drs.' : 'PlPr.'} ${documentNumber}`;
  }
  return `${publisher} ${kind === 'paper' ? 'Drucksache' : 'Plenarprotokoll'} ${documentNumber}`;
}

/** Preserves DIP's printed page locators independently of document text offsets. */
export function projectCitation(
  raw: z.infer<typeof rawCitationSchema>,
): z.infer<typeof citationSchema> {
  const kind = raw.dokumentart == null ? undefined : documentKind(raw.dokumentart);
  return {
    documentId: raw.id ?? undefined,
    kind,
    publisher: raw.herausgeber ?? undefined,
    documentNumber: raw.dokumentnummer ?? undefined,
    designation:
      raw.herausgeber && kind && raw.dokumentnummer
        ? documentDesignation(raw.herausgeber, kind, raw.dokumentnummer)
        : undefined,
    date: raw.datum ?? undefined,
    distributionDate: raw.verteildatum ?? undefined,
    questionNumber: raw.frage_nummer ?? undefined,
    agendaItem: raw.top ?? undefined,
    agendaItemSuffix: raw.top_zusatz ?? undefined,
    pdfUrl: raw.pdf_url ?? undefined,
    xmlUrl: raw.xml_url ?? undefined,
    page: raw.seite ?? undefined,
    startPage: raw.anfangsseite ?? undefined,
    endPage: raw.endseite ?? undefined,
    startQuadrant: raw.anfangsquadrant ?? undefined,
    endQuadrant: raw.endquadrant ?? undefined,
  };
}
