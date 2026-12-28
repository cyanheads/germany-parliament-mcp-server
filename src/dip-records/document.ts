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
  ministriesProjection,
  ministriesSchema,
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
    ministries: ministriesSchema.describe('Ministries associated with the paper.'),
    sittingRemark: z
      .string()
      .optional()
      .describe('DIP’s note on the sitting, such as a special or joint session.'),
    authorPreview: z
      .array(
        z
          .object({
            personId: z
              .string()
              .optional()
              .describe(
                'Pass this personId to bundestag_search_persons for the author’s record or bundestag_search_activities for their activities.',
              ),
            title: z.string().optional().describe('Full author title as recorded by DIP.'),
            name: z.string().optional().describe('Author name as displayed by DIP.'),
          })
          .describe('Author in DIP’s displayed paper preview.'),
      )
      .optional()
      .describe('Embedded DIP preview of paper authors.'),
    authorCount: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Total paper authors reported by DIP.'),
    citation: citationSchema
      .extend({
        documentId: z.string().describe('DIP document ID.'),
        kind: documentKindSchema,
        publisher: z.string().describe('DIP publisher code.'),
        documentNumber: z.string().describe('DIP document number.'),
        designation: z.string().describe('Publisher-qualified parliamentary citation.'),
        attachments: z
          .string()
          .optional()
          .describe('Verbatim attachment note from the paper citation.'),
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

const rawDocumentSchema = rawIdentitySchema.extend({
  dokumentart: sourceDocumentKindSchema,
  dokumentnummer: z.string(),
  drucksachetyp: z.string().nullish(),
  herausgeber: z.string(),
  datum: z.string(),
  aktualisiert: z.string(),
  wahlperiode: z.number().int().nullish(),
  urheber: z.array(rawOriginatorSchema).nullish(),
  fundstelle: rawCitationSchema.extend({ anlagen: z.string().nullish() }).nullish(),
  ressort: ministriesProjection,
  sitzungsbemerkung: z.string().nullish(),
  autoren_anzeige: z
    .array(
      z.object({
        id: z.string().nullish(),
        titel: z.string().nullish(),
        title: z.string().nullish(),
        autor_titel: z.string().nullish(),
      }),
    )
    .nullish(),
  autoren_anzahl: z.number().int().nonnegative().nullish(),
  vorgangsbezug: z.array(rawLinkedProceedingSchema).nullish(),
  vorgangsbezug_anzahl: z.number().int().nonnegative().nullish(),
});

/** Projects paper or protocol metadata with DIP's source link total. */
function projectDocument(raw: z.infer<typeof rawDocumentSchema>): z.infer<typeof documentSchema> {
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
    ...(raw.ressort && { ministries: raw.ressort }),
    ...(kind === 'protocol' &&
      raw.sitzungsbemerkung != null && { sittingRemark: raw.sitzungsbemerkung }),
    authorPreview: raw.autoren_anzeige?.map((entry) => ({
      personId: entry.id ?? undefined,
      title: entry.titel ?? entry.title ?? undefined,
      name: entry.autor_titel ?? undefined,
    })),
    authorCount: raw.autoren_anzahl ?? undefined,
    citation: {
      ...projectCitation(raw.fundstelle ?? {}),
      documentId: raw.id,
      kind,
      publisher: raw.herausgeber,
      documentNumber: raw.dokumentnummer,
      designation: documentDesignation(raw.herausgeber, kind, raw.dokumentnummer),
      date: raw.datum,
      attachments: raw.fundstelle?.anlagen ?? undefined,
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
