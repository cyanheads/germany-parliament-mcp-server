/**
 * @fileoverview DIP papers, plenary protocols and their verbatim text.
 * @module dip-records/document
 */

import { z } from '@cyanheads/mcp-ts-core';
import {
  citationSchema,
  documentDesignation,
  documentKind,
  documentKindSchema,
  projectCitation,
  rawCitationSchema,
  sourceDocumentKindSchema,
} from './citation.js';
import {
  identitySchema,
  linkedProceedingSchema,
  originatorSchema,
  projectLinkedProceeding,
  projectOriginator,
  rawIdentitySchema,
  rawLinkedProceedingSchema,
  rawOriginatorSchema,
} from './record-fields.js';

export const documentSchema = identitySchema
  .extend({
    kind: documentKindSchema,
    documentNumber: z.string().describe('DIP document number including any prefix or suffix.'),
    documentType: z.string().optional().describe('German DIP paper type.'),
    publisher: z.string().describe('DIP document publisher code.'),
    date: z.string().describe('Document date.'),
    updatedAt: z.string().describe('DIP record update timestamp.'),
    term: z.number().int().optional().describe('Bundestag electoral term.'),
    originators: z.array(originatorSchema).optional().describe('Corporate originators.'),
    citation: citationSchema
      .extend({
        documentId: z.string().describe('DIP document ID.'),
        kind: documentKindSchema,
        publisher: z.string().describe('DIP publisher code.'),
        documentNumber: z.string().describe('DIP document number.'),
        designation: z.string().describe('Publisher-qualified parliamentary citation.'),
      })
      .describe('Official document reference and available source URLs.'),
    linkedProceedingPreview: z
      .array(linkedProceedingSchema)
      .optional()
      .describe('Embedded DIP preview of linked proceedings.'),
    linkedProceedingCount: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Total linked proceedings reported by DIP.'),
  })
  .describe('Printed paper or plenary protocol with its official citation.');

export const rawDocumentSchema = rawIdentitySchema.extend({
  dokumentart: sourceDocumentKindSchema,
  dokumentnummer: z.string(),
  drucksachetyp: z.string().nullish(),
  herausgeber: z.string(),
  datum: z.string(),
  aktualisiert: z.string(),
  wahlperiode: z.number().int().nullish(),
  urheber: z.array(rawOriginatorSchema).nullish(),
  fundstelle: rawCitationSchema.nullish(),
  vorgangsbezug: z.array(rawLinkedProceedingSchema).nullish(),
  vorgangsbezug_anzahl: z.number().int().nonnegative().nullish(),
});

/** Projects paper or protocol metadata with DIP's source link total. */
export function projectDocument(
  raw: z.infer<typeof rawDocumentSchema>,
): z.infer<typeof documentSchema> {
  const kind = documentKind(raw.dokumentart);
  return {
    id: raw.id,
    title: raw.titel,
    kind,
    documentNumber: raw.dokumentnummer,
    documentType: raw.drucksachetyp ?? undefined,
    publisher: raw.herausgeber,
    date: raw.datum,
    updatedAt: raw.aktualisiert,
    term: raw.wahlperiode ?? undefined,
    originators: raw.urheber?.map(projectOriginator),
    citation: {
      ...projectCitation(raw.fundstelle ?? {}),
      documentId: raw.id,
      kind,
      publisher: raw.herausgeber,
      documentNumber: raw.dokumentnummer,
      designation: documentDesignation(raw.herausgeber, kind, raw.dokumentnummer),
      date: raw.datum,
    },
    linkedProceedingPreview: raw.vorgangsbezug?.map(projectLinkedProceeding),
    linkedProceedingCount: raw.vorgangsbezug_anzahl ?? undefined,
  };
}

export const documentProjection = rawDocumentSchema.transform(projectDocument);
export const documentTextProjection = rawDocumentSchema
  .extend({ text: z.string().nullish() })
  .transform((raw) => ({
    ...projectDocument(raw),
    text: raw.text ?? undefined,
  }));
