/**
 * @fileoverview Shared DIP record identities, originators and proceeding previews.
 * @module dip-records/record-fields
 */

import { z } from '@cyanheads/mcp-ts-core';

export const identitySchema = z.object({
  id: z.string().describe('DIP ID scoped to the record kind.'),
  title: z.string().describe('DIP title in the source language.'),
});

export const rawIdentitySchema = z.object({ id: z.string(), titel: z.string() });

/** DIP reports the lead flag independently of the ministry name. */
export const ministriesSchema = z
  .array(
    z
      .object({
        name: z.string().optional().describe('German ministry name.'),
        lead: z.boolean().optional().describe('Whether DIP identifies the ministry as a lead.'),
      })
      .describe('Ministry associated with this record.'),
  )
  .optional();

/** A missing list is distinct from an explicitly empty one. */
export const ministriesProjection = z
  .array(
    z.object({
      titel: z.string().nullish(),
      federfuehrend: z.boolean().nullish(),
    }),
  )
  .nullish()
  .transform((entries) =>
    entries?.map((entry) => ({
      name: entry.titel ?? undefined,
      lead: entry.federfuehrend ?? undefined,
    })),
  );

export const originatorSchema = z
  .object({
    name: z.string().optional().describe('Corporate originator name in DIP.'),
    title: z.string().optional().describe('Corporate originator display title.'),
    role: z.string().optional().describe('DIP originator role code.'),
    isIntroducer: z
      .boolean()
      .optional()
      .describe('Whether DIP marks the originator as the introducer.'),
  })
  .describe('Organization credited with originating a document or proceeding step.');

export const rawOriginatorSchema = z.object({
  bezeichnung: z.string().nullish(),
  titel: z.string().nullish(),
  rolle: z.string().nullish(),
  einbringer: z.boolean().nullish(),
});

/** Projects corporate originators without inferring affiliations. */
export function projectOriginator(
  raw: z.infer<typeof rawOriginatorSchema>,
): z.infer<typeof originatorSchema> {
  return {
    name: raw.bezeichnung ?? undefined,
    title: raw.titel ?? undefined,
    role: raw.rolle ?? undefined,
    isIntroducer: raw.einbringer ?? undefined,
  };
}

export const linkedProceedingSchema = identitySchema
  .extend({
    proceedingType: z.string().describe('German proceeding type recorded by DIP.'),
  })
  .describe('DIP proceeding reference with its source title and type.');

export const rawLinkedProceedingSchema = rawIdentitySchema.extend({ vorgangstyp: z.string() });

/** Projects a source proceeding link. */
export function projectLinkedProceeding(
  raw: z.infer<typeof rawLinkedProceedingSchema>,
): z.infer<typeof linkedProceedingSchema> {
  return { id: raw.id, title: raw.titel, proceedingType: raw.vorgangstyp };
}
