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

const activityCitationSchema = citationSchema.extend({
  activityPage: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      'The activity’s own start page in a plenary protocol. Pass it as startPage to bundestag_get_document.',
    ),
  activityQuadrant: z.string().optional().describe('Quadrant of the activity’s own start page.'),
  startPage: citationSchema.shape.startPage.describe(
    'First printed page of the enclosing proceeding step.',
  ),
  endPage: citationSchema.shape.endPage.describe(
    'Last printed page of the enclosing proceeding step.',
  ),
  startQuadrant: citationSchema.shape.startQuadrant.describe(
    'Quadrant at the start of the enclosing proceeding step.',
  ),
  endQuadrant: citationSchema.shape.endQuadrant.describe(
    'Quadrant at the end of the enclosing proceeding step.',
  ),
});

export const activitySchema = identitySchema
  .extend({
    activityType: z.string().describe('German DIP activity type.'),
    personId: z
      .string()
      .optional()
      .describe(
        'Pass this personId to bundestag_search_persons for the associated person’s record.',
      ),
    term: z.number().int().describe('Bundestag electoral term.'),
    date: z.string().describe('Activity date.'),
    updatedAt: z.string().describe('DIP record update timestamp.'),
    documentCitation: activityCitationSchema
      .optional()
      .describe('Official document reference and printed pages supplied for the activity.'),
  })
  .describe('Parliamentary activity with its type and available citation.');

/** Group only the links DIP embeds. Unseen steps can differ between members. */
export const linkedProceedingsSchema = z
  .array(
    z
      .object({
        activityIds: z
          .array(z.string().describe('Activity ID on this page.'))
          .describe(
            'Activities sharing this ordered preview and reported count. Pass each ID separately as activityId to bundestag_search_steps to check its own steps.',
          ),
        preview: z
          .array(
            linkedProceedingSchema
              .extend({
                positionName: z
                  .string()
                  .optional()
                  .describe('DIP name of the linked proceeding step.'),
              })
              .describe('Proceeding and step linked to the activity.'),
          )
          .describe('Embedded DIP preview of linked proceedings and step names.'),
        count: z
          .number()
          .int()
          .nonnegative()
          .optional()
          .describe('Total linked proceedings per activity when DIP reports it.'),
        allStepsVia: z
          .string()
          .optional()
          .describe(
            'Present when the count exceeds the preview. Pass this ID as activityId to bundestag_search_steps for the steps of this one activity only.',
          ),
      })
      .describe('Activities with identical embedded proceedings and counts.'),
  )
  .describe(
    'Proceeding previews on this page, in first appearance order. Activities without previews are omitted.',
  );

const rawActivitySchema = rawIdentitySchema.extend({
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

/** Preserve the enclosing range and derive a separate locator only for unambiguous protocol pages. */
function projectActivityCitation(
  raw: z.infer<typeof rawCitationSchema>,
): z.infer<typeof activityCitationSchema> {
  const citation = projectCitation(raw);
  const locator = citation.kind === 'protocol' && citation.page?.match(/^([0-9]+)\s*([A-D])?$/u);
  if (!locator) return citation;
  const activityPage = Number(locator[1]);
  if (!Number.isSafeInteger(activityPage) || activityPage < 1) return citation;
  return { ...citation, activityPage, activityQuadrant: locator[2] };
}

/** Projects an activity with its published reference and linked-proceeding preview. */
function projectActivity(raw: z.infer<typeof rawActivitySchema>) {
  return {
    id: raw.id,
    title: raw.titel,
    activityType: raw.aktivitaetsart,
    personId: raw.person_id ?? undefined,
    term: raw.wahlperiode,
    date: raw.datum,
    updatedAt: raw.aktualisiert,
    documentCitation: raw.fundstelle
      ? projectActivityCitation({
          ...raw.fundstelle,
          dokumentart: raw.fundstelle.dokumentart ?? raw.dokumentart,
        })
      : undefined,
    preview: raw.vorgangsbezug?.map((entry) => ({
      ...projectLinkedProceeding(entry),
      positionName: entry.vorgangsposition ?? undefined,
    })),
    count: raw.vorgangsbezug_anzahl ?? undefined,
  };
}

export const activityProjection = rawActivitySchema.transform(projectActivity);

/** Collect groups after filtering and pagination, retaining source order within each group. */
export function groupActivityLinks(rows: z.infer<typeof activityProjection>[]) {
  const groups = new Map<string, z.infer<typeof linkedProceedingsSchema>[number]>();
  const items = rows.map(({ preview, count, ...item }) => {
    if (!preview?.length) return item;
    const key = JSON.stringify([preview, count]);
    const group = groups.get(key);
    if (group) group.activityIds.push(item.id);
    else
      groups.set(key, {
        activityIds: [item.id],
        preview,
        ...(count !== undefined && { count }),
        ...(count !== undefined && count > preview.length && { allStepsVia: item.id }),
      });
    return item;
  });
  return { items, linkedProceedings: [...groups.values()] };
}
