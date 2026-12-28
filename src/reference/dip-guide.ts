/**
 * @fileoverview src/reference/dip-guide.ts — identifiers, citations, and reuse guidance.
 */

/** DIP documentation and guidance for looking up and citing records. */
export const dipGuide = {
  openApiUrl: 'https://search.dip.bundestag.de/api/v1/openapi.yaml',
  reuseUrl: 'https://dip.bundestag.de/documents/nutzungsbedingungen_dip.pdf',
  identifiers: [
    {
      name: 'DIP entity ID',
      example: '330444',
      guidance:
        'Use a positive decimal string from a search result or proceeding step. IDs are scoped to the entity kind. For documents, supply paper or protocol.',
    },
    {
      name: 'Bundestag printed paper',
      example: 'BT-Drs. 21/3794',
      guidance:
        'Use kind paper and chamber BT. Bundestag numbers typically contain the term and a serial number.',
    },
    {
      name: 'Bundesrat printed paper',
      example: 'BR-Drs. zu702/26',
      guidance:
        'Use kind paper and chamber BR. Keep the year suffix and any prefix or supplement in the source number.',
    },
    {
      name: 'Bundestag plenary protocol',
      example: 'BT-PlPr. 19/219',
      guidance:
        'Use kind protocol and chamber BT. Bundestag protocol numbers typically contain the term and sitting number.',
    },
    {
      name: 'Bundesrat plenary protocol',
      example: 'BR-PlPr. 1050',
      guidance:
        'Use kind protocol and chamber BR. Bundesrat protocol numbers typically contain only the sitting number.',
    },
    {
      name: 'GESTA reference',
      example: 'B101',
      guidance:
        'Use an uppercase letter and preserve leading zeroes. Add the electoral term when a reference recurs.',
    },
    {
      name: 'EU Council document',
      example: '16776/24',
      guidance:
        'Use councilDocumentNumber in bundestag_search_proceedings. Preserve revision numbers.',
    },
    {
      name: 'European Commission document',
      example: 'COM(2024) 576',
      guidance:
        'Use commissionDocumentNumber in bundestag_search_proceedings. Keep the DIP spelling for historical or revised references.',
    },
    {
      name: 'Bundesgesetzblatt citation',
      example: 'BGBl I 2024, 324',
      guidance:
        'Use promulgationCitation in bundestag_search_proceedings with the series, year and publication number.',
    },
  ],
  reuse: [
    'Attribute redistributed or processed DIP data to Deutscher Bundestag/Bundesrat – DIP and identify any changes.',
    'When citing or reproducing official works, include the chamber, designation and document number unless they are already evident in the reproduction. Mark excerpts and annotations clearly.',
    'For commercial reuse, state that the data is available free of charge from DIP and include the DIP link.',
    'Follow the DIP terms, including the restrictions on altering official works, misleading or degrading reuse, and the responsibility to check third-party rights.',
  ],
};
