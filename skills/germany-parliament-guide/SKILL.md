---
name: germany-parliament-guide
description: Follow German parliamentary proceedings to their evidence, resolve historical Bundestag and Bundesrat citations, or find the printed page where a speech begins. Use when a bundestag_* task crosses DIP records or needs complete links or a verified citation.
license: Apache-2.0
metadata:
  author: "cyanheads"
  version: "1.4"
---

## Scope

Use DIP for Bundestag and Bundesrat proceedings, printed papers, plenary protocols, and recorded parliamentary activities. A self-hosted server requires a current DIP API key in `BUNDESTAG_API_KEY`. Use a separate source for individual roll-call votes.

## Identifiers

| What you need | Where to get it |
|---|---|
| Proceeding ID | An item’s `id` in `bundestag_search_proceedings`, a step’s `proceedingId` in `bundestag_search_steps`, an `id` in a step’s `jointlyDebated` list, or a proceeding’s `id` in the reverse document lookup |
| Activity ID | An item’s `id` in `bundestag_search_activities` |
| Position ID | An entry’s `id` in `bundestag_get_proceeding` → `positions` or `bundestag_search_steps` → `items` |
| Document kind and ID | A search item’s `kind` and `id` in `bundestag_search_documents`, or `documentCitation.kind` and `documentCitation.documentId` on a position or activity, when present |
| Person ID | A matching item’s `id` in `bundestag_search_persons`, or `personId` on an activity or in a paper’s `authorPreview` when present. Pass it to `bundestag_search_persons` to check the person’s record |

## Gates

- Keep the evidence tied to its source. A position’s `chamber` describes the step. Use its citation’s `publisher` for the document. The printed range can cover other items of business, so locate the relevant passage before quoting.
- Follow `nextCursor` even if the current page has no matches. Keep the filters fixed until the cursor ends. A terminal empty result establishes the outcome of that DIP query only.
- Before attributing a role or faction to a term, inspect the matching entry in the person’s `roles` and its term coverage. A person-level function or faction matched alongside a term has no term date of its own.

## Core chain

For a legislative history, resolve the proceeding and page its positions. Read the cited evidence using the position ID and the kind and ID from that same position’s citation. For example, proceeding `318941` has position `665933`, which cites protocol `5693` (`BT-PlPr. 20/208`, printed pages 27001–27016). Cite the official designation and printed page or quadrant that locates the passage.

## Workflows

- **Start with a document citation.** `BR-Drs. zu702/26` is a Bundesrat paper with its prefix and year suffix. `BR-PlPr. 1050` is a Bundesrat plenary protocol numbered by sitting. Use the designation or confirm the kind and chamber from the source. A term can narrow a reused number. If multiple matches remain, verify the candidate against the source and use its DIP ID. For a complete list of linked proceedings, page `bundestag_get_document` in `proceedings` mode. The embedded links are a preview.
- **Identify who introduced a bill.** Check `initiatives` on the proceeding when available. For a Bundesrat initiative, try the sponsoring Land as `initiator`. Older filings can use `Bundesrat` itself. A match on `originator` or `leadMinistry` can come from a paper filed later in the proceedings.
- **Follow one debate.** Pass the step’s `id` as `positionId` to `bundestag_search_activities`. Two readings can share a protocol and still have different speakers. Starting from a speech, pass its `id` as `activityId` to `bundestag_search_steps` and page through all linked steps. Follow each `proceedingId` to the legislative history.
- **Trace a written question.** Resolve the paper first. Use its ID and the same `questionNumber` in `bundestag_get_document` (proceedings mode) for the proceeding and `bundestag_search_activities` for the question and answer. Keep the full citation even if DIP matched just one number in a group such as `96, 97`. A proceeding can exist without any recorded activities.
- **Read the question and answer.** Call `bundestag_get_document` in text mode on the same paper. Omit `questionNumber`, `limit` and `cursor`. A number alone can land in the index. For BT-Drs. 21/9017 (paper `292171`), try `find: "\n53. Abgeordnete"` and check the asker’s name at the heading. To read on, omit `find` and pass `nextOffsetChars` as `offsetChars` with the same `textRevision`. If the layout differs, search for the asker’s name or open the official PDF.
- **Find a speech.** Search by surname or surname-first full name, then use the matched person ID in `bundestag_search_activities` with the German type `Rede`. When present, pass `documentCitation.activityPage` as `startPage` to read where the speech begins. The enclosing step bounds can cover a wider debate. Inspect the text to establish where the speech ends.
- **Repeat a text read.** Keep the same page selection and text revision across chunks, and continue at the returned Unicode offset. Use `find` to jump to a phrase in that selection. Matching ignores case and accepts differences in whitespace runs, dashes and straight or curly quotation marks. The excerpt keeps the original spelling. Keep the phrase and pass `nextMatchOffset` as `offsetChars` until `nextMatchOffset` is null. A printed page number, a physical PDF page index and a character offset are different coordinates. Restart from offset zero if the text revision changes.
- **Look up an older reference.** Keep the leading zeroes in GESTA references and use the electoral term to narrow reused references. For Commission references with a short year or a revision suffix, use the exact DIP spelling, such as `(96) 93 endg.` or `(2005) 305 endg./2`. Use the terms topic of `bundestag_list_reference` for historical term boundaries, including gaps and same-day transitions.
