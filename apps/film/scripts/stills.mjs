// Prints the frames to render as stills for a composition, one line per still: "<frame> <name>".
// One still per beat, late in the beat when everything in it has landed; for the explainer's
// examples also one mid-blast.
//
//   node scripts/stills.mjs Explainer|Architecture|Film
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const json = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));
const comp = process.argv[2];
const beats = {
  Explainer: () => json("src/explainer.json").beats,
  Architecture: () => json("src/architecture/timeline.json").beats,
  Film: () => json("src/timeline.json").beats,
}[comp]?.();
if (!beats) {
  console.error(`stills: unknown composition ${comp}`);
  process.exit(1);
}
const FPS = json("src/timeline.json").fps;
let at = 0;
beats.forEach((b, i) => {
  const frames = Math.round(b.seconds * FPS);
  const name = `${String(i + 1).padStart(2, "0")}-${b.id}`;
  if (b.id.startsWith("example-")) console.log(`${at + Math.round(5.7 * FPS)} ${name}-blast`);
  console.log(`${at + frames - Math.round(0.8 * FPS)} ${name}`);
  at += frames;
});
