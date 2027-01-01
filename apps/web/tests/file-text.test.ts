// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** Files opened on /proveri/np. PDFs are read in a browser only: e2e/tests/check.spec.ts. */

import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { docxText, fileText, readable, wordText } from "@/lib/file-text";

/** A ZIP with these files, packed as Word does. */
function zip(files: Record<string, string>): Uint8Array<ArrayBuffer> {
  const local: Buffer[] = [];
  const central: Buffer[] = [];
  let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const packed = deflateRawSync(Buffer.from(text));
    const n = Buffer.from(name);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 8);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt16LE(n.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(8, 10);
    c.writeUInt32LE(packed.length, 20);
    c.writeUInt16LE(n.length, 28);
    c.writeUInt32LE(at, 42);
    local.push(head, n, packed);
    central.push(c, n);
    at += 30 + n.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...local, dir, end]));
}
const p = (x: string) => `<w:p>${x}</w:p>`;
const t = (x: string) => `<w:r><w:t xml:space="preserve">${x}</w:t></w:r>`;

describe("a Word file", () => {
  it("gives its body and its footnotes", async () => {
    const file = zip({ "[Content_Types].xml": "<Types/>", "word/document.xml": p(t("Нарушение на чл. 6, ") + t("т. 1 от ЗДвП")), "word/footnotes.xml": p(t("Вж. чл. 53 от ЗАНН")) });
    expect(await docxText(file)).toBe("Нарушение на чл. 6, т. 1 от ЗДвП\n\nВж. чл. 53 от ЗАНН\n");
    expect(await fileText(new Blob([file]))).toEqual({ text: "Нарушение на чл. 6, т. 1 от ЗДвП\n\nВж. чл. 53 от ЗАНН", unreadPages: 0 });
  });

  it("leaves out what was deleted or moved away, and says a text box once", () => {
    expect(wordText(p(`<w:del><w:r><w:delText>старо</w:delText></w:r></w:del><w:ins>${t("ново")}</w:ins><w:moveFrom w:id="1">${t("местено")}</w:moveFrom>`))).toBe("ново\n");
    expect(wordText(`<mc:AlternateContent><mc:Choice>${p(t("каре"))}</mc:Choice><mc:Fallback>${p(t("каре"))}</mc:Fallback></mc:AlternateContent>`)).toBe("каре\n");
  });

  it("keeps words apart at tabs, breaks and cells, and reads entities", () => {
    expect(wordText(`<w:tbl><w:tr><w:tc>${p(t("чл. 1"))}</w:tc><w:tc>${p(`${t("а")}<w:r><w:tab/></w:r>${t("б &amp; &#x432;")}<w:r><w:br/></w:r>${t("г")}`)}</w:tc></w:tr></w:tbl>`)).toBe("чл. 1\n а б & в\nг\n ");
  });
});

describe("what is not read is said", () => {
  it("another kind of file, a ZIP that is no document, a damaged one", async () => {
    expect(await fileText(new Blob(["просто текст"]))).toEqual({ problem: "type" });
    expect(await fileText(new Blob([zip({ "a.txt": "x" })]))).toEqual({ problem: "type" });
    expect(await fileText(new Blob([new Uint8Array([0x50, 0x4b, 3, 4, 1, 2])]))).toEqual({ problem: "broken" });
  });

  it("no words, or words in the wrong alphabet", () => {
    expect(readable("  12 ", 1)).toEqual({ problem: "noText" });
    expect(readable("Hapywehwe ha un. 6 ot 3DBl1 n rno6a", 0)).toEqual({ problem: "noText" });
  });
});
