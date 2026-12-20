/** src/services/pdf/protocol-page-layout.ts — Resolve printed headings and read columns on a PDF page. */

import type { getResolvedPDFJS } from 'unpdf';

export type PdfDocument = Awaited<
  ReturnType<Awaited<ReturnType<typeof getResolvedPDFJS>>['getDocument']>['promise']
>;

type Fragment = { text: string; x: number; y: number; right: number };
type Line = { y: number; fragments: Fragment[] };
export type PageLayout = { width: number; height: number; fragments: Fragment[] };

function lines(fragments: Fragment[]): Line[] {
  const result: Line[] = [];
  for (const fragment of fragments.toSorted((a, b) => a.y - b.y || a.x - b.x)) {
    const previous = result.at(-1);
    if (previous && fragment.y - previous.y <= 2) previous.fragments.push(fragment);
    else result.push({ y: fragment.y, fragments: [fragment] });
  }
  return result;
}

function lineText(fragments: Fragment[]): string {
  let text = '';
  let right = 0;
  for (const fragment of fragments.toSorted((a, b) => a.x - b.x)) {
    if (text && fragment.x - right > 0.6 && !/\s$/.test(text) && !/^\s/.test(fragment.text)) {
      text += ' ';
    }
    text += fragment.text;
    right = Math.max(right, fragment.right);
  }
  return text.trim();
}

function renderedLines(fragments: Fragment[]): string {
  return lines(fragments)
    .map((line) => lineText(line.fragments))
    .filter(Boolean)
    .join('\n');
}

/** Collect horizontal text fragments in display coordinates. */
export async function readPageLayout(pdf: PdfDocument, physicalPage: number): Promise<PageLayout> {
  const page = await pdf.getPage(physicalPage);
  const viewport = page.getViewport({ scale: 1 });
  try {
    const { items } = await page.getTextContent();
    const fragments: Fragment[] = [];
    for (const item of items) {
      if (!('str' in item) || !item.str) continue;
      const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
      fragments.push({ text: item.str, x, y, right: x + item.width });
    }
    return { width: viewport.width, height: viewport.height, fragments };
  } finally {
    page.cleanup();
  }
}

/** Identify a decimal page number on an official running-header baseline. */
export function printedHeading(
  layout: PageLayout,
  heading: RegExp,
  columns: boolean,
): number | undefined {
  const { width, height, fragments } = layout;
  for (const line of lines(fragments.filter((fragment) => fragment.y < height * 0.12))) {
    if (!columns) {
      const match = heading.exec(lineText(line.fragments))?.groups;
      const number = match?.page ?? match?.otherPage;
      if (number) return Number(number);
      continue;
    }
    const center = line.fragments.filter(
      (fragment) => fragment.x >= width * 0.18 && fragment.x < width * 0.82,
    );
    if (!heading.test(lineText(center))) continue;
    const numbers = line.fragments
      .filter((fragment) => fragment.right < width * 0.18 || fragment.x >= width * 0.82)
      .map((fragment) => /^[1-9]\d*\*?$/.exec(fragment.text.trim()))
      .filter((match) => match !== null);
    const [number] = numbers;
    if (number && numbers.length === 1) return Number.parseInt(number[0], 10);
  }
  return undefined;
}

/** The publisher determines the required title baselines and pagination evidence. */
export type PaperTitle = { masthead: RegExp; publisher: 'BT' | 'BR' };

/** Bundestag titles include a second baseline for the electoral term and date. */
export function matchesTitleMasthead(
  layout: PageLayout,
  { masthead, publisher }: PaperTitle,
): boolean {
  return masthead.test(
    lines(layout.fragments.filter((fragment) => fragment.y < layout.height * 0.12))
      .map((line) => lineText(line.fragments))
      .filter(Boolean)
      .slice(0, publisher === 'BT' ? 2 : 1)
      .join('\n'),
  );
}

/** Only the imprint may occupy the reverse of a one-page Bundestag paper. */
export function isPrinterImprint(layout: PageLayout): boolean {
  if (layout.fragments.some((f) => f.y < layout.height * 0.88 && f.text.trim())) return false;
  return /^Gesamtherstellung: .+\nVertrieb: .+\nISSN 0722-8333$/.test(
    renderedLines(layout.fragments),
  );
}

/** Read the page top to bottom, completing each left column before the right column. */
export function pageText(layout: PageLayout, columns: boolean): string {
  if (!columns) return renderedLines(layout.fragments);
  const middle = layout.width / 2;
  const output: string[] = [];
  let left: Fragment[] = [];
  let right: Fragment[] = [];
  const flushColumns = () => {
    const leftText = renderedLines(left);
    const rightText = renderedLines(right);
    if (leftText) output.push(leftText);
    if (rightText) output.push(rightText);
    left = [];
    right = [];
  };
  for (const line of lines(layout.fragments)) {
    const visible = line.fragments.filter((fragment) => fragment.text.trim());
    const begins = Math.min(...visible.map((fragment) => fragment.x));
    const ends = Math.max(...visible.map((fragment) => fragment.right));
    const crossesCenter = visible.some(
      (fragment) => fragment.x < middle - 8 && fragment.right > middle + 8,
    );
    const centered = begins > middle - 85 && ends < middle + 85 && begins < middle && ends > middle;
    if (crossesCenter || centered) {
      flushColumns();
      output.push(lineText(line.fragments));
    } else {
      for (const fragment of line.fragments) {
        const marker = fragment.text.trim();
        const isRight = /^\([A-D]\)$/.test(marker)
          ? marker === '(C)' || marker === '(D)'
          : fragment.x >= middle;
        (isRight ? right : left).push(fragment);
      }
    }
  }
  flushColumns();
  return output.join('\n\n');
}
