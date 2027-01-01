// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The text of a PDF or a Word file, read on the device: nothing here sends anything. PDF.js comes
 * only when a PDF is chosen. A scan has no text, and is said to have none.
 */

export const FILE_TYPES = ".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const MAX_FILE_BYTES = 20_000_000;
/** The unpacked text part of a Word file: more is not a document somebody wrote. */
const MAX_XML_BYTES = 60_000_000;

export type FileProblem = "type" | "large" | "protected" | "noText" | "broken";
export type FileText = { text: string; /** Pages that are only a picture. */ unreadPages: number } | { problem: FileProblem };

export async function fileText(file: Blob): Promise<FileText> {
  if (file.size > MAX_FILE_BYTES) return { problem: "large" };
  const data = new Uint8Array(await file.arrayBuffer());
  const starts = (...bytes: number[]) => bytes.every((b, i) => data[i] === b);
  try {
    if (starts(0x25, 0x50, 0x44, 0x46)) return await pdfText(data);
    if (starts(0x50, 0x4b, 3, 4)) return readable(await docxText(data), 0);
    // the old Office container: an old .doc, or a .docx with a password
    return { problem: "type" };
  } catch (e) {
    return { problem: e instanceof Error && e.name === "PasswordException" ? "protected" : e instanceof Error && e.message === "type" ? "type" : "broken" };
  }
}

/** Letters that are not Cyrillic are a font without its alphabet, or the text layer of a bad scan: worse than none. */
export function readable(text: string, unreadPages: number): FileText {
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  const cyrillic = text.match(/\p{Script=Cyrillic}/gu)?.length ?? 0;
  return letters < 20 || cyrillic < letters * 0.3 ? { problem: "noText" } : { text: text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(), unreadPages };
}

async function pdfText(data: Uint8Array): Promise<FileText> {
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const worker = new Worker(new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url), { type: "module" });
  pdfjs.GlobalWorkerOptions.workerPort = worker;
  try {
    const doc = await pdfjs.getDocument({ data, disableFontFace: true, useSystemFonts: false, enableXfa: false, verbosity: 0 }).promise;
    const pages: string[] = [];
    let unread = 0;
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const { items } = await page.getTextContent();
      const text = items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : "") : "")).join("");
      if (text.trim().length < 20) {
        const { fnArray } = await page.getOperatorList();
        const { paintImageXObject, paintInlineImageXObject, paintImageMaskXObject } = pdfjs.OPS;
        if (fnArray.some((f) => f === paintImageXObject || f === paintInlineImageXObject || f === paintImageMaskXObject)) unread++;
      }
      pages.push(text);
      page.cleanup();
    }
    // a word broken at the end of a line is one word
    return readable(pages.join("\n").replace(/\u00ad/g, "").replace(/(\p{Ll})-\n(?=\p{Ll})/gu, "$1"), unread);
  } finally {
    pdfjs.GlobalWorkerOptions.workerPort = null;
    worker.terminate();
  }
}

/** The body, then the notes: a citation is often in a footnote. */
const DOCX_PARTS = ["word/document.xml", "word/footnotes.xml", "word/endnotes.xml"];

export async function docxText(zip: Uint8Array): Promise<string> {
  const entries = zipEntries(zip);
  if (!entries.has(DOCX_PARTS[0]!)) throw new Error("type");
  const out: string[] = [];
  for (const name of DOCX_PARTS) {
    const e = entries.get(name);
    if (e) out.push(wordText(new TextDecoder().decode(await unpack(zip, e))));
  }
  return out.join("\n");
}

interface Entry {
  method: number;
  size: number;
  at: number;
}

/** The central directory of a ZIP. */
function zipEntries(zip: Uint8Array): Map<string, Entry> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let end = zip.length - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new Error("zip");
  const out = new Map<string, Entry>();
  let at = v.getUint32(end + 16, true);
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error("zip");
    const name = v.getUint16(at + 28, true);
    out.set(new TextDecoder().decode(zip.subarray(at + 46, at + 46 + name)), { method: v.getUint16(at + 10, true), size: v.getUint32(at + 20, true), at: v.getUint32(at + 42, true) });
    at += 46 + name + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
  }
  return out;
}

async function unpack(zip: Uint8Array, e: Entry): Promise<Uint8Array> {
  const v = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const from = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true);
  const packed = zip.slice(from, from + e.size);
  if (e.method === 0) return packed;
  if (e.method !== 8) throw new Error("zip");
  const reader = new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let length = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    length += r.value.length;
    if (length > MAX_XML_BYTES) {
      await reader.cancel();
      throw new Error("zip");
    }
    parts.push(r.value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex: string | undefined, dec: string | undefined, name: string) => (hex ? String.fromCodePoint(parseInt(hex, 16)) : dec ? String.fromCodePoint(Number(dec)) : (ENTITY[name] ?? all)));

/** The words of a Word part as they stand: without what is deleted or moved away in tracked changes, and a text box once. */
export function wordText(xml: string): string {
  const kept = xml.replace(/<(w:moveFrom|mc:Fallback)(?:\s[^>]*)?>[\s\S]*?<\/\1>/g, "");
  let out = "";
  for (const m of kept.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr|noBreakHyphen)(?:\s[^>]*)?\/>|<\/w:(p|tc)>/g)) {
    if (m[1] !== undefined) out += decode(m[1]);
    else if (m[2]) out += m[2] === "tab" ? " " : m[2] === "noBreakHyphen" ? "-" : "\n";
    else out += m[3] === "p" ? "\n" : " ";
  }
  return out;
}
