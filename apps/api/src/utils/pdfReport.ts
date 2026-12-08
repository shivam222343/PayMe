/**
 * Dependency-free PDF 1.4 generator for PayMe financial statements.
 * Produces valid single/multi-page PDF documents with exact xref byte offsets.
 */

function escapePdfText(input: string): string {
  // Replace rupee symbol & non-ASCII characters cleanly for standard Helvetica WinAnsi encoding
  const asciiSafe = input.replace(/₹/g, 'Rs. ').replace(/[^\x20-\x7E]/g, ' ');
  return asciiSafe.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

export function buildSimpleFinancialPdf(lines: string[]): Buffer {
  const linesPerPage = 44;
  const pages: string[][] = [];

  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage));
  }
  if (pages.length === 0) pages.push(['PayMe Financial Report']);

  const objects: string[] = [];
  // 1: Catalog, 2: Pages, 3: Font (Helvetica), then pairs of (Page, ContentStream)
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  const pageRefs: string[] = [];
  const pageObjects: string[] = [];
  let nextObjId = 4;

  for (const pageLines of pages) {
    const pageId = nextObjId++;
    const contentId = nextObjId++;
    pageRefs.push(`${pageId} 0 R`);

    const streamOps: string[] = ['BT', '/F1 10 Tf', '50 760 Td', '15 TL'];
    pageLines.forEach((line, idx) => {
      const escaped = escapePdfText(line);
      if (idx === 0) {
        streamOps.push(`(${escaped}) Tj`);
      } else {
        streamOps.push(`T* (${escaped}) Tj`);
      }
    });
    streamOps.push('ET');
    const streamStr = streamOps.join('\n');

    pageObjects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`,
    );
    pageObjects.push(
      `${contentId} 0 obj\n<< /Length ${Buffer.byteLength(streamStr, 'utf8')} >>\nstream\n${streamStr}\nendstream\nendobj\n`,
    );
  }

  objects.push(`2 0 obj\n<< /Type /Pages /Kids [${pageRefs.join(' ')}] /Count ${pages.length} >>\nendobj\n`);
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  objects.push(...pageObjects);

  const chunks: string[] = ['%PDF-1.4\n'];
  const offsets: number[] = [0];
  let cursor = Buffer.byteLength(chunks[0]!, 'utf8');

  for (const obj of objects) {
    offsets.push(cursor);
    chunks.push(obj);
    cursor += Buffer.byteLength(obj, 'utf8');
  }

  const xrefOffset = cursor;
  const xrefLines = [`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`];
  for (let i = 1; i <= objects.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }

  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(xrefLines.join(''), trailer);

  return Buffer.from(chunks.join(''), 'utf8');
}
