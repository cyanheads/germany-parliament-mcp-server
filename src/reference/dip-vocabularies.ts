/**
 * @fileoverview src/reference/dip-vocabularies.ts — curated DIP filter values and English glosses.
 */

/** Examples from DIP's OpenAPI and public records; valid source values extend beyond these lists. */
export const dipVocabularies = {
  proceedingTypes: {
    filter: 'proceedingType',
    examples: [
      { value: 'Gesetzgebung', englishGloss: 'Legislation' },
      { value: 'EU-Vorlage', englishGloss: 'EU proposal' },
      { value: 'Antrag', englishGloss: 'Motion' },
      { value: 'Kleine Anfrage', englishGloss: 'Minor interpellation' },
      { value: 'Schriftliche Frage', englishGloss: 'Written question' },
      { value: 'Fragestunde', englishGloss: 'Question time' },
    ],
  },
  consultationStatuses: {
    filter: 'consultationStatus',
    examples: [
      { value: 'Noch nicht beraten', englishGloss: 'Awaiting debate' },
      { value: 'Überwiesen', englishGloss: 'Referred' },
      { value: 'Verabschiedet', englishGloss: 'Passed' },
      { value: 'Verkündet', englishGloss: 'Promulgated' },
      { value: 'Beantwortet', englishGloss: 'Answered' },
      { value: 'Abgeschlossen', englishGloss: 'Concluded' },
    ],
  },
  subjectAreas: {
    filter: 'subjectArea',
    examples: [
      { value: 'Recht', englishGloss: 'Law' },
      { value: 'Innere Sicherheit', englishGloss: 'Internal security' },
      { value: 'Staat und Verwaltung', englishGloss: 'State and public administration' },
    ],
  },
  documentTypes: {
    filter: 'documentType',
    examples: [
      { value: 'Gesetzentwurf', englishGloss: 'Bill' },
      { value: 'Antrag', englishGloss: 'Motion' },
      { value: 'Kleine Anfrage', englishGloss: 'Minor interpellation' },
      { value: 'Antwort', englishGloss: 'Reply' },
      { value: 'Beschlussempfehlung und Bericht', englishGloss: 'Recommendation and report' },
    ],
  },
  activityTypes: {
    filter: 'activityType',
    examples: [
      { value: 'Rede', englishGloss: 'Speech' },
      { value: 'Zwischenfrage', englishGloss: 'Interjected question' },
      { value: 'Kurzintervention', englishGloss: 'Brief intervention' },
      { value: 'Zusatzfrage', englishGloss: 'Supplementary question' },
      { value: 'Erwiderung', englishGloss: 'Rejoinder' },
    ],
  },
  personRoles: {
    filter: 'role',
    examples: [
      { value: 'MdB', englishGloss: 'Member of the Bundestag' },
      { value: 'LMin Soz u. Frauen', englishGloss: 'State minister for social affairs and women' },
    ],
  },
};
