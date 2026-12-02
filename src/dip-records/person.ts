/**
 * @fileoverview DIP person names and role-specific terms and affiliations.
 * @module dip-records/person
 */

import { z } from '@cyanheads/mcp-ts-core';
import { identitySchema, rawIdentitySchema } from './record-fields.js';

const personRoleSchema = z
  .object({
    function: z.string().optional().describe('German DIP role or function.'),
    functionQualifier: z.string().optional().describe('DIP qualifier for the function.'),
    faction: z.string().optional().describe('Faction recorded for this role.'),
    surname: z.string().optional().describe('Surname recorded for this role.'),
    givenName: z.string().optional().describe('Given name recorded for this role.'),
    nameAddition: z.string().optional().describe('Name addition recorded for this role.'),
    terms: z
      .array(z.number().int())
      .optional()
      .describe('Bundestag electoral terms attached to this role.'),
    constituency: z.string().optional().describe('DIP constituency information for this role.'),
    ministry: z.string().optional().describe('Ministry recorded for this role.'),
    federalState: z.string().optional().describe('Federal state recorded for this role.'),
  })
  .describe('Parliamentary function and affiliations held in the listed terms.');

export const personSchema = identitySchema
  .extend({
    surname: z.string().describe('DIP surname.'),
    givenName: z.string().optional().describe('DIP given name.'),
    nameAddition: z.string().optional().describe('DIP name addition.'),
    terms: z
      .array(z.number().int())
      .optional()
      .describe('Bundestag electoral terms recorded for this person.'),
    roles: z
      .array(personRoleSchema)
      .optional()
      .describe('Source roles with each role’s associated terms and affiliations.'),
  })
  .describe('Person in the DIP directory with available parliamentary roles.');

export const rawPersonSchema = rawIdentitySchema.extend({
  nachname: z.string(),
  vorname: z.string().nullish(),
  namenszusatz: z.string().nullish(),
  wahlperiode: z.array(z.number().int()).nullish(),
  person_roles: z
    .array(
      z.object({
        funktion: z.string().nullish(),
        funktionszusatz: z.string().nullish(),
        fraktion: z.string().nullish(),
        nachname: z.string().nullish(),
        vorname: z.string().nullish(),
        namenszusatz: z.string().nullish(),
        wahlperiode_nummer: z.array(z.number().int()).nullish(),
        wahlkreiszusatz: z.string().nullish(),
        ressort_titel: z.string().nullish(),
        bundesland: z.string().nullish(),
      }),
    )
    .nullish(),
});

/** Projects original role records without flattening their terms or affiliations. */
export function projectPerson(raw: z.infer<typeof rawPersonSchema>): z.infer<typeof personSchema> {
  return {
    id: raw.id,
    title: raw.titel,
    surname: raw.nachname,
    givenName: raw.vorname ?? undefined,
    nameAddition: raw.namenszusatz ?? undefined,
    terms: raw.wahlperiode ?? undefined,
    roles: raw.person_roles?.map((role) => ({
      function: role.funktion ?? undefined,
      functionQualifier: role.funktionszusatz ?? undefined,
      faction: role.fraktion ?? undefined,
      surname: role.nachname ?? undefined,
      givenName: role.vorname ?? undefined,
      nameAddition: role.namenszusatz ?? undefined,
      terms: role.wahlperiode_nummer ?? undefined,
      constituency: role.wahlkreiszusatz ?? undefined,
      ministry: role.ressort_titel ?? undefined,
      federalState: role.bundesland ?? undefined,
    })),
  };
}

export const personProjection = rawPersonSchema.transform(projectPerson);
