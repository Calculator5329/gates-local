export interface PdfText {
  readonly text: string;
  readonly pages: number;
  readonly empty: number;
}

const PAGE_LIMIT = 500;

interface TextItem { readonly str?: string; readonly hasEOL?: boolean }

// why: text only, so pdf.js loads no fonts, runs no scripts and fetches nothing
export async function pdfText(bytes: Uint8Array): Promise<PdfText> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    const parts: string[] = [];
    let empty = 0;
    const pages = Math.min(doc.numPages, PAGE_LIMIT);
    for (let n = 1; n <= pages; n++) {
      const page = await doc.getPage(n);
      const items = (await page.getTextContent()).items as readonly TextItem[];
      const text = items.map((i) => (i.str ?? "") + (i.hasEOL === true ? "\n" : "")).join("").replace(/[ \t]+\n/g, "\n").trim();
      page.cleanup();
      if (text === "") empty++;
      parts.push(`--- Page ${n} ---\n${text}`);
    }
    if (doc.numPages > pages) parts.push(`--- ${doc.numPages - pages} more pages not read ---`);
    return { text: parts.join("\n\n") + "\n", pages: doc.numPages, empty };
  } finally { await task.destroy(); }
}
