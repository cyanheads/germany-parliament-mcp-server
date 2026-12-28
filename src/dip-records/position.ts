/**
 * @fileoverview Parliamentary proceeding steps and their printed-source references.
 * @module dip-records/position
 */

import { z } from '@cyanheads/mcp-ts-core';
import {
  citationSchema,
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

export const positionSchema = identitySchema
  .extend({
    proceedingId: z.string().describe('DIP ID of the parent proceeding.'),
    name: z.string().describe('German DIP proceeding step name.'),
    abstract: z.string().optional().describe('Verbatim DIP summary of this proceeding step.'),
    chamber: z.string().describe('DIP chamber code for the step.'),
    date: z.string().describe('Proceeding step date.'),
    updatedAt: z.string().describe('DIP record update timestamp.'),
    milestone: z.boolean().optional().describe('DIP marks this step as a milestone.'),
    continuation: z.boolean().optional().describe('DIP marks this step as a continuation.'),
    supplement: z.boolean().optional().describe('DIP marks this step as a supplement.'),
    activityCount: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe(
        'Total activities attached to the step, as reported by DIP. Pass the step id as positionId to bundestag_search_activities.',
      ),
    originators: z.array(originatorSchema).optional().describe('Corporate originators.'),
    ministries: ministriesSchema.describe('Ministries associated with this step.'),
    jointlyDebated: z
      .array(
        linkedProceedingSchema
          .extend({
            positionName: z.string().describe('DIP name of the jointly debated step.'),
          })
          .describe('A proceeding and its step debated alongside this one.'),
      )
      .optional()
      .describe(
        'Proceedings debated alongside this step, in source order. Pass an id to bundestag_get_proceeding.',
      ),
    referrals: z
      .array(
        z
          .object({
            committee: z.string().optional().describe('German committee name.'),
            committeeCode: z.string().optional().describe('DIP committee abbreviation.'),
            lead: z.boolean().optional().describe('Whether this committee leads the referral.'),
            type: z.string().optional().describe('German referral type.'),
          })
          .describe('Referral of the proceeding to a parliamentary committee.'),
      )
      .optional()
      .describe('Referrals to committees.'),
    decisions: z
      .array(
        z
          .object({
            outcome: z.string().optional().describe('DIP decision wording.'),
            page: z.string().optional().describe('Source printed page reference.'),
            votingMethod: z
              .string()
              .optional()
              .describe(
                'For Namentliche Abstimmung, search the cited protocol for “Endgültiges Ergebnis” with bundestag_get_document. Follow nextMatchOffset with the same find and textRevision until totals match voteNote. If no list matches, check the PDF.',
              ),
            voteNote: z.string().optional().describe('Source voting result note.'),
            basis: z.string().optional().describe('Source basis for the decision.'),
            documentNumber: z
              .string()
              .optional()
              .describe('DIP document number associated with the decision.'),
            requiredMajority: z.string().optional().describe('Source required majority.'),
          })
          .describe('Recorded parliamentary decision and available voting details.'),
      )
      .optional()
      .describe('Recorded decisions.'),
    documentCitation: citationSchema
      .optional()
      .describe('Source document citation and printed-page reference.'),
  })
  .describe('Chronological step in the proceeding.');

const rawPositionSchema = rawIdentitySchema.extend({
  vorgang_id: z.string(),
  vorgangsposition: z.string(),
  abstract: z.string().nullish(),
  zuordnung: z.string(),
  datum: z.string(),
  aktualisiert: z.string(),
  gang: z.boolean().nullish(),
  fortsetzung: z.boolean().nullish(),
  nachtrag: z.boolean().nullish(),
  aktivitaet_anzahl: z.number().int().nonnegative().nullish(),
  urheber: z.array(rawOriginatorSchema).nullish(),
  ressort: ministriesProjection,
  mitberaten: z.array(rawLinkedProceedingSchema.extend({ vorgangsposition: z.string() })).nullish(),
  ueberweisung: z
    .array(
      z.object({
        ausschuss: z.string().nullish(),
        ausschuss_kuerzel: z.string().nullish(),
        federfuehrung: z.boolean().nullish(),
        ueberweisungsart: z.string().nullish(),
      }),
    )
    .nullish(),
  beschlussfassung: z
    .array(
      z.object({
        beschlusstenor: z.string().nullish(),
        seite: z.string().nullish(),
        abstimmungsart: z.string().nullish(),
        abstimm_ergebnis_bemerkung: z.string().nullish(),
        grundlage: z.string().nullish(),
        dokumentnummer: z.string().nullish(),
        mehrheit: z.string().nullish(),
      }),
    )
    .nullish(),
  dokumentart: sourceDocumentKindSchema.nullish(),
  fundstelle: rawCitationSchema.nullish(),
});

/** Projects a chronological step while preserving the cited publisher separately. */
function projectPosition(raw: z.infer<typeof rawPositionSchema>): z.infer<typeof positionSchema> {
  return {
    id: raw.id,
    title: raw.titel,
    proceedingId: raw.vorgang_id,
    name: raw.vorgangsposition,
    ...(raw.abstract != null && { abstract: raw.abstract }),
    chamber: raw.zuordnung,
    date: raw.datum,
    updatedAt: raw.aktualisiert,
    milestone: raw.gang ?? undefined,
    continuation: raw.fortsetzung ?? undefined,
    supplement: raw.nachtrag ?? undefined,
    activityCount: raw.aktivitaet_anzahl ?? undefined,
    originators: raw.urheber?.map(projectOriginator),
    ...(raw.ressort && { ministries: raw.ressort }),
    jointlyDebated: raw.mitberaten?.map((entry) => ({
      ...projectLinkedProceeding(entry),
      positionName: entry.vorgangsposition,
    })),
    referrals: raw.ueberweisung?.map((entry) => ({
      committee: entry.ausschuss ?? undefined,
      committeeCode: entry.ausschuss_kuerzel ?? undefined,
      lead: entry.federfuehrung ?? undefined,
      type: entry.ueberweisungsart ?? undefined,
    })),
    decisions: raw.beschlussfassung?.map((entry) => ({
      outcome: entry.beschlusstenor ?? undefined,
      page: entry.seite ?? undefined,
      votingMethod: entry.abstimmungsart ?? undefined,
      voteNote: entry.abstimm_ergebnis_bemerkung ?? undefined,
      basis: entry.grundlage ?? undefined,
      documentNumber: entry.dokumentnummer ?? undefined,
      requiredMajority: entry.mehrheit ?? undefined,
    })),
    documentCitation: raw.fundstelle
      ? projectCitation({
          ...raw.fundstelle,
          dokumentart: raw.fundstelle.dokumentart ?? raw.dokumentart,
        })
      : undefined,
  };
}

export const positionProjection = rawPositionSchema.transform(projectPosition);
