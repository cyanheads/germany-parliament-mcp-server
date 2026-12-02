/**
 * @fileoverview DIP activities and source proceeding link previews.
 * @module dip-records/activity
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
  projectLinkedProceeding,
  rawIdentitySchema,
  rawLinkedProceedingSchema,
} from './record-fields.js';

export const activitySchema = identitySchema
  .extend({
    activityType: z.string().describe('German DIP activity type.'),
    personId: z.string().optional().describe('DIP ID of the person associated with the activity.'),
    term: z.number().int().describe('Bundestag electoral term.'),
    date: z.string().describe('Activity date.'),
    updatedAt: z.string().describe('DIP record update timestamp.'),
    documentCitation: citationSchema
      .optional()
      .describe('Official document reference and printed pages supplied for the activity.'),
    linkedProceedingPreview: z
      .array(
        linkedProceedingSchema
          .extend({
            positionName: z.string().optional().describe('DIP name of the linked proceeding step.'),
          })
          .describe('Proceeding and step linked to the activity.'),
      )
      .optional()
      .describe('Embedded DIP preview of linked proceedings and step names.'),
    linkedProceedingCount: z
      .number()
      .int()
      .nonnegative()
      .optional()
      .describe('Total linked proceedings reported by DIP.'),
  })
  .describe('Parliamentary activity with its type and available citation.');

export const rawActivitySchema = rawIdentitySchema.extend({
  aktivitaetsart: z.string(),
  person_id: z.string().nullish(),
  wahlperiode: z.number().int(),
  datum: z.string(),
  aktualisiert: z.string(),
  dokumentart: sourceDocumentKindSchema.nullish(),
  fundstelle: rawCitationSchema.nullish(),
  vorgangsbezug: z
    .array(rawLinkedProceedingSchema.extend({ vorgangsposition: z.string().nullish() }))
    .nullish(),
  vorgangsbezug_anzahl: z.number().int().nonnegative().nullish(),
});

/** Projects an activity with its published reference and linked-proceeding preview. */
export function projectActivity(
  raw: z.infer<typeof rawActivitySchema>,
): z.infer<typeof activitySchema> {
  return {
    id: raw.id,
    title: raw.titel,
    activityType: raw.aktivitaetsart,
    personId: raw.person_id ?? undefined,
    term: raw.wahlperiode,
    date: raw.datum,
    updatedAt: raw.aktualisiert,
    documentCitation: raw.fundstelle
      ? projectCitation({
          ...raw.fundstelle,
          dokumentart: raw.fundstelle.dokumentart ?? raw.dokumentart,
        })
      : undefined,
    linkedProceedingPreview: raw.vorgangsbezug?.map((entry) => ({
      ...projectLinkedProceeding(entry),
      positionName: entry.vorgangsposition ?? undefined,
    })),
    linkedProceedingCount: raw.vorgangsbezug_anzahl ?? undefined,
  };
}

export const activityProjection = rawActivitySchema.transform(projectActivity);
