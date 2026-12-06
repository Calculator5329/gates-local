// why: pdf.js and its worker load only when a PDF preview opens, never with the thread
export const PDF_PAGES_SHOWN = 50;

export interface DrawnPdf {
  readonly pages: number;
  readonly stop: () => void;
}

// why: draws into the given box page by page; stop() ends the drawing and frees the document
export async function drawPdf(box: HTMLElement, bytes: Uint8Array, width: number): Promise<DrawnPdf> {
  const [pdfjs, worker] = await Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data: bytes, enableXfa: false, isOffscreenCanvasSupported: false, stopAtErrors: false, verbosity: 0 });
  const run = { stopped: false };
  const stop = () => {
    run.stopped = true;
    void task.destroy();
  };
  const doc = await task.promise;
  void (async () => {
    for (let n = 1; n <= Math.min(doc.numPages, PDF_PAGES_SHOWN) && !run.stopped; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = (width / base.width) * Math.min(2, window.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement("canvas");
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.className = "fp-page";
      canvas.style.aspectRatio = `${viewport.width} / ${viewport.height}`;
      canvas.setAttribute("aria-label", `Page ${n}`);
      box.append(canvas);
      await page.render({ canvas, viewport }).promise;
      page.cleanup();
    }
  })().catch(() => undefined);
  return { pages: doc.numPages, stop };
}
