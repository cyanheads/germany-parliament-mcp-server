/**
 * @fileoverview DIP proceeding summaries and detail records.
 * @module dip-records/proceeding
 */

import { z } from '@cyanheads/mcp-ts-core';
import {
  linkedProceedingSchema,
  projectLinkedProceeding,
  rawLinkedProceedingSchema,
} from './record-fields.js';

const promulgationSchema = z
  .object({
    citation: z.string().optional().describe('Published gazette citation from DIP.'),
    pdfUrl: z.string().optional().describe('Official link to the published text.'),
    publicationDate: z.string().optional().describe('Date the gazette was published.'),
    signatureDate: z.string().optional().describe('Date the law was signed.'),
    year: z.string().optional().describe('Gazette year.'),
    issueNumber: z.string().optional().describe('Gazette issue number.'),
    page: z.string().optional().describe('Gazette page reference.'),
    sectionNumber: z.string().optional().describe('Gazette section number.'),
    introductoryText: z.string().optional().describe('DIP introductory text.'),
    gazetteName: z.string().optional().describe('Official gazette name.'),
    gazetteCode: z.string().optional().describe('Official gazette abbreviation.'),
    title: z.string().optional().describe('Title of the promulgated text.'),
  })
  .describe('Gazette publication details for a promulgated law.');

export const proceedingSummarySchema = linkedProceedingSchema
  .extend({
    term: z.number().int().describe('Bundestag electoral term.'),
    initiatives: z.array(z.string()).optional().describe('Initiators as recorded by DIP.'),
    consultationStatus: z.string().optional().describe('German consultation status.'),
    subjectAreas: z.array(z.string()).optional().describe('DIP subject areas.'),
    date: z.string().optional().describe('Date of the latest linked document.'),
    updatedAt: z.string().describe('DIP record update timestamp.'),
    consentRequirement: z
      .array(z.string())
      .optional()
      .describe('Verbatim Bundesrat consent requirements and their sources.'),
    promulgations: z
      .array(promulgationSchema)
      .optional()
      .describe('Official promulgation entries.'),
  })
  .describe('DIP proceeding with its consultation status and publication references.');

export const proceedingSchema = proceedingSummarySchema.extend({
  abstract: z.string().optional().describe('Verbatim source abstract.'),
  descriptors: z
    .array(
      z
        .object({
          name: z.string().optional().describe('German DIP descriptor.'),
          type: z.string().optional().describe('Source descriptor type.'),
          central: z.boolean().optional().describe('Whether DIP marks this descriptor as central.'),
        })
        .describe('Parliamentary thesaurus term assigned to the proceeding.'),
    )
    .optional()
    .describe('Source parliamentary thesaurus descriptors.'),
  gestaNumber: z.string().optional().describe('GESTA legislation number.'),
  councilDocumentNumber: z.string().optional().describe('EU Council document reference.'),
  commissionDocumentNumber: z
    .string()
    .optional()
    .describe('European Commission document reference.'),
  commissionStaffDocumentNumber: z
    .string()
    .optional()
    .describe('European Commission staff document reference.'),
  linkedProceedings: z
    .array(
      z
        .object({
          id: z.string().describe('DIP proceeding ID for bundestag_get_proceeding.'),
          title: z.string().describe('German title of the linked proceeding.'),
          relation: z
            .string()
            .describe('DIP wording for the relationship to the linked proceeding.'),
          term: z.number().int().describe('Bundestag electoral term of the linked proceeding.'),
        })
        .describe('Explicit link to a related proceeding.'),
    )
    .optional()
    .describe('Proceedings with an explicit relationship recorded by DIP.'),
  note: z.string().optional().describe('Verbatim DIP notice about the proceeding.'),
  archiveReference: z.string().optional().describe('DIP archive reference.'),
  entryIntoForce: z
    .array(
      z
        .object({
          date: z.string().optional().describe('Entry into force date.'),
          explanation: z.string().optional().describe('Verbatim source explanation.'),
        })
        .describe('Entry into force provision as recorded by DIP.'),
    )
    .optional()
    .describe('Dates and notes for entry into force.'),
});

const rawProceedingSchema = rawLinkedProceedingSchema.extend({
  wahlperiode: z.number().int(),
  initiative: z.array(z.string()).nullish(),
  beratungsstand: z.string().nullish(),
  sachgebiet: z.array(z.string()).nullish(),
  datum: z.string().nullish(),
  aktualisiert: z.string(),
  zustimmungsbeduerftigkeit: z.array(z.string()).nullish(),
  verkuendung: z
    .array(
      z.object({
        fundstelle: z.string().nullish(),
        pdf_url: z.string().nullish(),
        verkuendungsdatum: z.string().nullish(),
        ausfertigungsdatum: z.string().nullish(),
        jahrgang: z.string().nullish(),
        heftnummer: z.string().nullish(),
        seite: z.string().nullish(),
        rubrik_nr: z.string().nullish(),
        einleitungstext: z.string().nullish(),
        verkuendungsblatt_bezeichnung: z.string().nullish(),
        verkuendungsblatt_kuerzel: z.string().nullish(),
        titel: z.string().nullish(),
      }),
    )
    .nullish(),
});

const rawProceedingDetailSchema = rawProceedingSchema.extend({
  abstract: z.string().nullish(),
  deskriptor: z
    .array(
      z.object({
        name: z.string().nullish(),
        typ: z.string().nullish(),
        fundstelle: z.boolean().nullish(),
      }),
    )
    .nullish(),
  gesta: z.string().nullish(),
  ratsdok: z.string().nullish(),
  kom: z.string().nullish(),
  sek: z.string().nullish(),
  vorgang_verlinkung: z
    .array(
      z.object({
        id: z.string(),
        titel: z.string(),
        verweisung: z.string(),
        wahlperiode: z.number().int(),
      }),
    )
    .nullish(),
  mitteilung: z.string().nullish(),
  archiv: z.string().nullish(),
  inkrafttreten: z
    .array(z.object({ datum: z.string().nullish(), erlaeuterung: z.string().nullish() }))
    .nullish(),
});

/** Projects searchable proceeding metadata. */
function projectProceedingSummary(
  raw: z.infer<typeof rawProceedingSchema>,
): z.infer<typeof proceedingSummarySchema> {
  return {
    ...projectLinkedProceeding(raw),
    term: raw.wahlperiode,
    initiatives: raw.initiative ?? undefined,
    consultationStatus: raw.beratungsstand ?? undefined,
    subjectAreas: raw.sachgebiet ?? undefined,
    date: raw.datum ?? undefined,
    updatedAt: raw.aktualisiert,
    ...(raw.zustimmungsbeduerftigkeit != null && {
      consentRequirement: raw.zustimmungsbeduerftigkeit,
    }),
    promulgations: raw.verkuendung?.map((entry) => ({
      citation: entry.fundstelle ?? undefined,
      pdfUrl: entry.pdf_url ?? undefined,
      publicationDate: entry.verkuendungsdatum ?? undefined,
      signatureDate: entry.ausfertigungsdatum ?? undefined,
      year: entry.jahrgang ?? undefined,
      issueNumber: entry.heftnummer ?? undefined,
      page: entry.seite ?? undefined,
      sectionNumber: entry.rubrik_nr ?? undefined,
      introductoryText: entry.einleitungstext ?? undefined,
      gazetteName: entry.verkuendungsblatt_bezeichnung ?? undefined,
      gazetteCode: entry.verkuendungsblatt_kuerzel ?? undefined,
      title: entry.titel ?? undefined,
    })),
  };
}

/** Adds the source detail fields to a proceeding summary. */
function projectProceeding(
  raw: z.infer<typeof rawProceedingDetailSchema>,
): z.infer<typeof proceedingSchema> {
  return {
    ...projectProceedingSummary(raw),
    abstract: raw.abstract ?? undefined,
    descriptors: raw.deskriptor?.map((entry) => ({
      name: entry.name ?? undefined,
      type: entry.typ ?? undefined,
      central: entry.fundstelle ?? undefined,
    })),
    gestaNumber: raw.gesta ?? undefined,
    councilDocumentNumber: raw.ratsdok ?? undefined,
    commissionDocumentNumber: raw.kom ?? undefined,
    commissionStaffDocumentNumber: raw.sek ?? undefined,
    linkedProceedings: raw.vorgang_verlinkung?.map((entry) => ({
      id: entry.id,
      title: entry.titel,
      relation: entry.verweisung,
      term: entry.wahlperiode,
    })),
    note: raw.mitteilung ?? undefined,
    archiveReference: raw.archiv ?? undefined,
    entryIntoForce: raw.inkrafttreten?.map((entry) => ({
      date: entry.datum ?? undefined,
      explanation: entry.erlaeuterung ?? undefined,
    })),
  };
}

export const proceedingSummaryProjection = rawProceedingSchema.transform(projectProceedingSummary);
export const proceedingProjection = rawProceedingDetailSchema.transform(projectProceeding);
