// Trial, not for main: size, time and accuracy of client-side OCR (tesseract.js) for Bulgarian.
import { createWorker } from "tesseract.js";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
const norm = (s) => s.normalize("NFC").replace(/-\n/g, "").replace(/\s+/g, " ").trim();
function dist(a, b) {
  let p = Uint32Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const c = new Uint32Array(b.length + 1); c[0] = i;
    for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    p = c;
  }
  return p[b.length];
}
for (const [model, langPath, gzip = true] of [["fast", "https://raw.githubusercontent.com/tesseract-ocr/tessdata_fast/main", false], ["best_int", "https://cdn.jsdelivr.net/npm/@tesseract.js-data/bul/4.0.0_best_int"]]) {
  const head = await fetch(`${langPath}/bul.traineddata${gzip ? ".gz" : ""}`);
  console.log(`MODEL ${model} status=${head.status} ${gzip ? "gz_" : "raw_"}bytes=${(await head.arrayBuffer()).byteLength}`);
  const t0 = performance.now();
  const w = await createWorker("bul", 1, { langPath, gzip, cachePath: `/tmp/${model}`, cacheMethod: "none" });
  console.log(`  start_ms=${Math.round(performance.now() - t0)}`);
  for (const f of readdirSync("scans").filter((x) => x.endsWith(".png")).sort()) {
    const t = performance.now();
    const { data } = await w.recognize(`scans/${f}`);
    const ms = Math.round(performance.now() - t);
    const want = norm(readFileSync(`scans/${f.split("__")[0]}.txt`, "utf8")), got = norm(data.text);
    console.log(`  ${f} ms=${ms} chars=${want.length} cer=${(100 * dist(want, got) / want.length).toFixed(2)}% confidence=${Math.round(data.confidence)}`);
    writeFileSync(`out/${model}__${f}.txt`, data.text);
  }
  await w.terminate();
}
