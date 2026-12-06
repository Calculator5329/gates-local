// A small, valid PDF for tests: one page per entry of `pages`, each line set in Helvetica.
// A page given as null has no text at all, the way a scan has none.
const escape = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);

export function textPdf(pages: readonly (readonly string[] | null)[]): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body) + 1;
  const font = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  const kids: number[] = [];
  const pagesId = 2 + pages.length * 2 + 1;
  for (const lines of pages) {
    const ops = lines === null ? "0 0 1 rg 72 600 200 100 re f" : `BT /F1 14 Tf 72 720 Td 18 TL ${lines.map((l) => `(${escape(l)}) '`).join(" ")} ET`;
    const content = add(`<< /Length ${Buffer.byteLength(ops)} >>\nstream\n${ops}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  add(`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`);
  let out = "%PDF-1.4\n1 0 obj\n<< /Type /Catalog /Pages " + pagesId + " 0 R >>\nendobj\n";
  const offsets = [9];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out));
    out += `${i + 2} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objects.length + 2}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 2} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}
