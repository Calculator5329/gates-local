import { describe, expect, it } from "vitest";
import { pdfName, saveFileInput, saveName, savePdfInput } from "./save-files.ts";

describe("save files", () => {
  it("keeps only a file name for the save dialog", () => {
    expect(saveName("../../.ssh/id_rsa", "file")).toBe("id_rsa");
    expect(saveName("C:\\Users\\x\\report.md", "file")).toBe("report.md");
    expect(saveName("a\u0000b?.txt", "file")).toBe("ab.txt");
    expect(saveName("..", "file")).toBe("file");
    expect(saveName(42, "file")).toBe("file");
    expect(pdfName("chart.html")).toBe("chart.pdf");
    expect(pdfName("notes")).toBe("notes.pdf");
  });

  it("takes bytes under the limit and refuses anything else", () => {
    expect(saveFileInput({ name: "a.txt", bytes: new Uint8Array([1]) })?.name).toBe("a.txt");
    expect(saveFileInput({ name: "a.txt", bytes: "text" })).toBeUndefined();
    expect(saveFileInput(null)).toBeUndefined();
  });

  it("prints only a page address on this app's own server", () => {
    const id = "0123456789abcdef0123456789abcdef";
    expect(savePdfInput({ name: "chart.html", url: `http://127.0.0.1:4100/pages/${id}` }, 4100)).toEqual({ name: "chart.pdf", url: `http://127.0.0.1:4100/pages/${id}` });
    expect(savePdfInput({ name: "x", url: `http://127.0.0.1:4101/pages/${id}` }, 4100)).toBeUndefined();
    expect(savePdfInput({ name: "x", url: `http://127.0.0.1:4100/files/${id}` }, 4100)).toBeUndefined();
    expect(savePdfInput({ name: "x", url: `https://example.com/pages/${id}` }, 4100)).toBeUndefined();
    expect(savePdfInput({ name: "x", url: `http://127.0.0.1:4100/pages/${id}?x=1` }, 4100)).toBeUndefined();
    expect(savePdfInput({ name: "x", url: `http://127.0.0.1:4100/pages/${id}` }, undefined)).toBeUndefined();
  });
});
