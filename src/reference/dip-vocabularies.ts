/**
 * @fileoverview src/reference/dip-vocabularies.ts — curated DIP filter values and English glosses.
 */

/** Guidance shared by the initiator reference, search input and empty results. */
export const initiatorHint =
  'Names vary by term. For Bundesrat initiatives, try the sponsoring Länder individually, such as Bayern. Some historical records list Bundesrat itself.';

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
      { value: 'Große Anfrage', englishGloss: 'Major interpellation' },
      { value: 'Mündliche Frage', englishGloss: 'Oral question' },
      { value: 'Rechtsverordnung', englishGloss: 'Statutory instrument' },
      { value: 'Bericht, Gutachten, Programm', englishGloss: 'Report, expert opinion, or program' },
      { value: 'Entschließungsantrag BT', englishGloss: 'Bundestag motion for a resolution' },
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
      { value: 'Angenommen', englishGloss: 'Adopted' },
      { value: 'Abgelehnt', englishGloss: 'Rejected' },
      {
        value: 'Erledigt durch Ablauf der Wahlperiode',
        englishGloss: 'Lapsed at the end of the electoral term',
      },
      { value: 'Zurückgezogen', englishGloss: 'Withdrawn' },
    ],
  },
  subjectAreas: {
    filter: 'subjectArea',
    examples: [
      { value: 'Arbeit und Beschäftigung', englishGloss: 'Labor and employment' },
      {
        value: 'Außenpolitik und internationale Beziehungen',
        englishGloss: 'Foreign policy and international relations',
      },
      { value: 'Außenwirtschaft', englishGloss: 'Foreign trade' },
      { value: 'Bildung und Erziehung', englishGloss: 'Education' },
      { value: 'Bundestag', englishGloss: 'Bundestag' },
      {
        value: 'Deutsche Einheit / Innerdeutsche Beziehungen (bis 1990)',
        englishGloss: 'German reunification and intra-German relations (through 1990)',
      },
      { value: 'Energie', englishGloss: 'Energy' },
      { value: 'Entwicklungspolitik', englishGloss: 'Development policy' },
      {
        value: 'Europapolitik und Europäische Union',
        englishGloss: 'European policy and the European Union',
      },
      {
        value: 'Gesellschaftspolitik, soziale Gruppen',
        englishGloss: 'Social policy and social groups',
      },
      { value: 'Gesundheit', englishGloss: 'Health' },
      { value: 'Innere Sicherheit', englishGloss: 'Internal security' },
      { value: 'Kultur', englishGloss: 'Culture' },
      { value: 'Landwirtschaft und Ernährung', englishGloss: 'Agriculture and food' },
      {
        value: 'Medien, Kommunikation und Informationstechnik',
        englishGloss: 'Media, communication, and information technology',
      },
      { value: 'Migration und Aufenthaltsrecht', englishGloss: 'Migration and residence law' },
      {
        value: 'Öffentliche Finanzen, Steuern und Abgaben',
        englishGloss: 'Public finance, taxes, and levies',
      },
      { value: 'Politisches Leben, Parteien', englishGloss: 'Political life and parties' },
      {
        value: 'Raumordnung, Bau- und Wohnungswesen',
        englishGloss: 'Spatial planning, construction, and housing',
      },
      { value: 'Recht', englishGloss: 'Law' },
      { value: 'Soziale Sicherung', englishGloss: 'Social security' },
      { value: 'Sport, Freizeit und Tourismus', englishGloss: 'Sports, recreation, and tourism' },
      { value: 'Staat und Verwaltung', englishGloss: 'State and public administration' },
      { value: 'Umwelt', englishGloss: 'Environment' },
      { value: 'Verkehr', englishGloss: 'Transport' },
      { value: 'Verteidigung', englishGloss: 'Defense' },
      { value: 'Wirtschaft', englishGloss: 'Economy' },
      {
        value: 'Wissenschaft, Forschung und Technologie',
        englishGloss: 'Science, research, and technology',
      },
    ],
  },
  initiators: {
    filter: 'initiator',
    examples: [
      { value: 'Bundesregierung', englishGloss: 'Federal government' },
      { value: 'Bundestag', englishGloss: 'Federal parliament' },
      { value: 'Europäische Kommission', englishGloss: 'European Commission' },
      { value: 'Fraktion der AfD', englishGloss: 'AfD parliamentary group' },
      { value: 'Fraktion der CDU/CSU', englishGloss: 'CDU/CSU parliamentary group' },
      { value: 'Fraktion der FDP', englishGloss: 'FDP parliamentary group' },
      { value: 'Fraktion der SPD', englishGloss: 'SPD parliamentary group' },
      { value: 'Fraktion DIE LINKE', englishGloss: 'The Left parliamentary group' },
      {
        value: 'Fraktion Bündnis 90/Die Grünen',
        englishGloss: 'Alliance 90/The Greens parliamentary group',
      },
      { value: 'Gruppe BSW', englishGloss: 'Sahra Wagenknecht Alliance group' },
      { value: 'Gruppe Die Linke', englishGloss: 'The Left group' },
      { value: 'Baden-Württemberg', englishGloss: 'Baden-Württemberg' },
      { value: 'Bayern', englishGloss: 'Bavaria' },
      { value: 'Berlin', englishGloss: 'Berlin' },
      { value: 'Brandenburg', englishGloss: 'Brandenburg' },
      { value: 'Bremen', englishGloss: 'Bremen' },
      { value: 'Hamburg', englishGloss: 'Hamburg' },
      { value: 'Hessen', englishGloss: 'Hesse' },
      { value: 'Mecklenburg-Vorpommern', englishGloss: 'Mecklenburg-Western Pomerania' },
      { value: 'Niedersachsen', englishGloss: 'Lower Saxony' },
      { value: 'Nordrhein-Westfalen', englishGloss: 'North Rhine-Westphalia' },
      { value: 'Rheinland-Pfalz', englishGloss: 'Rhineland-Palatinate' },
      { value: 'Saarland', englishGloss: 'Saarland' },
      { value: 'Sachsen', englishGloss: 'Saxony' },
      { value: 'Sachsen-Anhalt', englishGloss: 'Saxony-Anhalt' },
      { value: 'Schleswig-Holstein', englishGloss: 'Schleswig-Holstein' },
      { value: 'Thüringen', englishGloss: 'Thuringia' },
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
  personFactions: {
    filter: 'faction',
    examples: [
      { value: 'AfD', englishGloss: 'Alternative for Germany' },
      { value: 'BSW (Gruppe)', englishGloss: 'Sahra Wagenknecht Alliance group' },
      { value: 'BÜNDNIS 90/DIE GRÜNEN', englishGloss: 'Alliance 90/The Greens' },
      { value: 'CDU/CSU', englishGloss: 'Christian Democratic Union/Christian Social Union' },
      { value: 'DIE LINKE', englishGloss: 'The Left' },
      { value: 'Die Linke (Gruppe)', englishGloss: 'The Left group' },
      { value: 'FDP', englishGloss: 'Free Democratic Party' },
      { value: 'SPD', englishGloss: 'Social Democratic Party' },
      { value: 'fraktionslos', englishGloss: 'Unaffiliated' },
    ],
  },
};
