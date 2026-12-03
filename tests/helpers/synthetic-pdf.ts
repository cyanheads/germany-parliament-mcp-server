/** Creates small valid PDFs in memory so parser tests exercise real PDF structure. */

type Line = string | { text: string; x: number; y: number };

interface PdfOptions {
  /** Zero-based physical page indexes keyed by destination name. */
  destinations?: Record<string, number>;
  /** Printed numbering begins at the given physical index and printed number. */
  labels?: { index: number; firstPrinted: number };
  /** Store numeric page indexes instead of indirect page references. */
  numericDestinations?: boolean;
}

function literal(value: string) {
  return [...value]
    .map((character) => {
      // Character code 0x80 is mapped to U+1F5F3 by the test font's ToUnicode stream.
      if (character === '🗳') return '\\200';
      if (character === '–') return '\\226';
      if ('\\()'.includes(character)) return `\\${character}`;
      return character;
    })
    .join('');
}

function stream(data: string) {
  return `<< /Length ${data.length} >>\nstream\n${data}\nendstream`;
}

export function syntheticPdf(pages: Line[][], options: PdfOptions = {}) {
  const pageId = (index: number) => 5 + index * 2;
  const destinations =
    options.destinations &&
    Object.entries(options.destinations)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([name, index]) => {
        const page = options.numericDestinations ? String(index) : `${pageId(index)} 0 R`;
        return `(${literal(name)}) [${page} /Fit]`;
      })
      .join(' ');
  const names = destinations ? `/Names << /Dests << /Names [${destinations}] >> >>` : '';
  const labels = options.labels;
  const numbering = labels
    ? `/PageLabels << /Nums [${labels.index ? '0 << /S /r >> ' : ''}${labels.index} << /S /D /St ${labels.firstPrinted} >>] >>`
    : '';
  const objects = [
    `<< /Type /Catalog /Pages 2 0 R ${names} ${numbering} >>`,
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${pageId(index)} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding /ToUnicode 4 0 R >>',
    stream(
      [
        '/CIDInit /ProcSet findresource begin',
        '12 dict begin',
        'begincmap',
        '/CIDSystemInfo << /Registry (Test) /Ordering (Unicode) /Supplement 0 >> def',
        '/CMapName /FixtureUnicode def',
        '/CMapType 2 def',
        '1 begincodespacerange <00> <ff> endcodespacerange',
        '1 beginbfrange <20> <7e> <0020> endbfrange',
        '2 beginbfchar <80> <d83dddf3> <96> <2013> endbfchar',
        'endcmap CMapName currentdict /CMap defineresource pop end end',
      ].join('\n'),
    ),
  ];
  for (const [index, lines] of pages.entries()) {
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${pageId(index) + 1} 0 R >>`,
      stream(
        lines
          .map((line, row) => {
            const { text, x, y } =
              typeof line === 'string' ? { text: line, x: 72, y: 690 - row * 18 } : line;
            return `BT /F1 12 Tf 1 0 0 1 ${x} ${y} Tm (${literal(text)}) Tj ET`;
          })
          .join('\n'),
      ),
    );
  }
  let pdf = '%PDF-1.7\n';
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(pdf);
}

export function pdfResponse(bytes: Uint8Array<ArrayBuffer>) {
  return new Response(bytes, { headers: { 'content-type': 'application/pdf' } });
}
