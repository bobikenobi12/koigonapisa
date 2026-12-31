// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The share images („Вестник“, docs/DESIGN.md „Shareability“): the site's, an act's and a problem's
 * (opengraph-image, twitter-image). Paper, a serif headline, red only for what does not work. Demo data
 * always say so.
 *
 * Satori needs TTF and does not read `locl`, so the faces under assets/fonts/card have the Bulgarian
 * letterforms built in. The colours are those of globals.css, light: a picture has one theme.
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Finding, Tier } from "@murtvi/schema";
import { ImageResponse } from "next/og";
import type { ReactNode } from "react";
import { indexHeadline } from "./buckets";
import bg from "../messages/bg.json";
import { findRepoRoot, getFinding, getIndex } from "./data";
import { SITE_URL, formatDate } from "./format";
import { logoSvg } from "./logo";
import { SITE_NAME } from "./meta";
import { headline } from "./striking";
import { TIER_LABEL } from "./trust";
import { num } from "./ui/num";
import { layoutMap } from "./ui/ref-map";
import { isAutomatic } from "./curation";
import { headlineMap } from "./ui/ref-map-data";
import { brokenOn } from "@/lib/broken-since";

export const CARD_SIZE = { width: 1200, height: 630 };

const C = { paper: "#fafaf8", ink: "#14171c", ink2: "#474d56", ink3: "#5a6069", rule: "#d3d6cf", red: "#c0141b", map: ["#dfe2db", "#d3d7ce", "#c7ccc2"] } as const;
const SERIF = "Vestnik Serif";
const PAD = 60;

function fontDir(): string {
  const local = path.join(/* turbopackIgnore: true */ process.cwd(), "assets", "fonts", "card");
  if (existsSync(path.join(local, "vestnik-serif-640.ttf"))) return local;
  return path.join(/* turbopackIgnore: true */ findRepoRoot(), "apps", "web", "assets", "fonts", "card");
}

let fonts: Promise<{ name: string; data: Buffer; weight: 400 | 600; style: "normal" }[]> | undefined;

function loadFonts() {
  fonts ??= (async () => {
    const dir = fontDir();
    const [serif, regular, semibold] = await Promise.all(
      ["vestnik-serif-640.ttf", "sofia-sans-400.ttf", "sofia-sans-650.ttf"].map((f) => readFile(path.join(/* turbopackIgnore: true */ dir, f))),
    );
    return [
      { name: SERIF, data: serif!, weight: 600 as const, style: "normal" as const },
      { name: "Sofia Sans", data: regular!, weight: 400 as const, style: "normal" as const },
      { name: "Sofia Sans", data: semibold!, weight: 600 as const, style: "normal" as const },
    ];
  })();
  return fonts;
}

const svg = (body: string, box: string) => `data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}" fill="none" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`)}`;

function Picture({ src, width, height, style }: { src: string; width: number; height: number; style?: Record<string, string | number> }) {
  // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
  return <img src={src} width={width} height={height} style={style} />;
}

const DIAMOND = "M12 2.500 21.500 12 12 21.500 2.500 12z";
/** The tier's diamond, as components/ui/icon.tsx draws it: full, half, dotted. */
const TIER_ICON: Record<Tier, string> = {
  proven: `<path d="${DIAMOND}" fill="${C.ink}"/><path d="m8.300 12.200 2.600 2.500 4.700-5" stroke="${C.paper}" stroke-width="2"/>`,
  probable: `<path d="${DIAMOND}" stroke="${C.ink}" stroke-width="1.75"/><path d="M12 2.500v19L2.500 12z" fill="${C.ink}"/>`,
  signal: `<path d="${DIAMOND}" stroke="${C.ink}" stroke-width="1.75" stroke-dasharray="3.200 2.600"/>`,
};

/** The link that leads nowhere, crossed out by hand (components/ui/compare.tsx). */
const BROKEN = `<g stroke="${C.red}" stroke-width="2.4"><path d="M1 15.500C5 14.300 9 14.600 13.500 15M30.500 15c4-.300 7.500-.200 12 .200"/><path d="m37 9.500 6 5.700-6.300 5.300"/><path d="M15.500 7.500c4 4.300 8.500 9.500 13 15M28.800 7c-4.300 5-8.800 10-13.600 15.500"/></g>`;

type Lang = "bg" | "en";

/** The sheet every card is written on: the name of the paper over a thick rule, the address and the makers at the foot. */
async function sheet(children: ReactNode, { address, corner, lang = "bg" }: { address: string; corner?: ReactNode; lang?: Lang }): Promise<Response> {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: C.paper, color: C.ink, fontFamily: "Sofia Sans", padding: `38px ${PAD}px 34px` }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: `4px solid ${C.ink}`, paddingBottom: 18 }}>
          <div style={{ display: "flex", alignItems: "center", fontFamily: SERIF, fontWeight: 600, fontSize: 40, letterSpacing: "-0.02em" }}>
            {/* the lockup of the bar (.k-brand): 1.25 of the name, the loop below its line; the file is empty a quarter on each side */}
            <Picture src={`data:image/svg+xml;utf8,${encodeURIComponent(logoSvg(C.ink, C.red))}`} width={50} height={50} style={{ margin: "0 3px 0 -14px", position: "relative", top: 6 }} />
            {SITE_NAME}
          </div>
          {corner ?? <div style={{ display: "flex" }} />}
        </div>
        <div style={{ display: "flex", flexDirection: "column", flexGrow: 1 }}>{children}</div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", borderTop: `2px solid ${C.rule}`, paddingTop: 18, fontSize: 24 }}>
          <div style={{ display: "flex", fontWeight: 600 }}>{address}</div>
          <div style={{ display: "flex", color: C.ink2 }}>{lang === "en" ? "Borislav Borisov, in partnership with Alethia Labs" : "Борислав Борисов в партньорство с Alethia Labs"}</div>
        </div>
      </div>
    ),
    { ...CARD_SIZE, fonts: await loadFonts(), headers: { "Cache-Control": "public, max-age=3600" } },
  );
}

/** The headline's size by its length: it is read as a thumbnail in a feed. */
function size(text: string, steps: [number, number][]): number {
  return steps.find(([max]) => text.length <= max)?.[1] ?? 36;
}

const HOST = SITE_URL.replace(/^https?:\/\//, "");

/** Everything a problem's card says, computed apart from the drawing so it can be tested. */
export function cardContent(f: Finding, demo: boolean) {
  // Keep „чл. 19“, „ал. 1“, „§ 9“ on one line.
  const glue = (s: string) => s.replace(/(^|\s)(чл\.|ал\.|т\.|б\.|§) /g, "$1$2\u00a0");
  // the names of the acts in words; the citations stand under them
  const claim = headline(f, new Map(getIndex().acts.map((a) => [a.slug, a])));
  // a day, not an issue; where our text begins later than the problem, the day is not known
  const day = brokenOn(f);
  const blame = day ? `Не работи от ${formatDate(day, "bg")}` : undefined;
  return { claim, from: glue(f.src.label), to: glue(f.tgt.label), blame, kind: bg.kind[f.kind], tier: f.tier, tierLabel: TIER_LABEL[f.tier].bg, permalink: `${HOST}/nahodka/${f.id}`, demo };
}

export async function findingCard(id: string): Promise<Response> {
  const f = getFinding(id);
  if (!f) return new Response("Not found", { status: 404 });
  const c = cardContent(f, getIndex().demo);
  // two long citations take a smaller type
  const cite = { display: "flex", fontFamily: SERIF, fontWeight: 600, fontSize: c.from.length + c.to.length > 58 ? 26 : 32 } as const;
  return sheet(
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, justifyContent: "center" }}>
      <div style={{ display: "flex", alignItems: "center", fontSize: 27 }}>
        <Picture src={svg(TIER_ICON[c.tier], "0 0 24 24")} width={32} height={32} />
        <div style={{ display: "flex", fontWeight: 600, marginLeft: 12 }}>{c.tierLabel}</div>
        <div style={{ display: "flex", color: C.ink2, marginLeft: 28 }}>{c.kind}</div>
      </div>
      <div style={{ display: "flex", fontFamily: SERIF, fontWeight: 600, fontSize: size(c.claim, [[95, 56], [140, 46], [190, 40]]), lineHeight: 1.14, letterSpacing: "-0.015em", marginTop: 20 }}>{c.claim}</div>
      <div style={{ display: "flex", alignItems: "center", marginTop: 30 }}>
        <div style={cite}>{c.from}</div>
        <Picture src={svg(BROKEN, "0 0 44 30")} width={84} height={57} style={{ margin: "0 22px" }} />
        <div style={{ ...cite, color: C.red, textDecoration: "line-through" }}>{c.to}</div>
      </div>
      {c.blame ? <div style={{ display: "flex", fontSize: 27, color: C.ink2, marginTop: 16 }}>{c.blame}</div> : null}
    </div>,
    { address: c.permalink.length > 46 ? HOST : c.permalink, corner: c.demo ? <Demo /> : undefined },
  );
}

function Demo() {
  return <div style={{ display: "flex", border: `3px solid ${C.ink}`, borderRadius: 4, padding: "6px 14px", fontSize: 24, fontWeight: 600 }}>{bg.demo.card}</div>;
}

// ---------------------------------------------------------------------------------------------
// Site cards: the share image of the home page and of every act page
// ---------------------------------------------------------------------------------------------

const n = (x: number, lang: Lang) => (lang === "bg" ? num(x) : x.toLocaleString("en-GB"));

export function deadRefs(count: number, lang: Lang): string {
  if (lang === "en") return `${n(count, lang)} dead ${count === 1 ? "reference" : "references"}`;
  return `${n(count, lang)} ${count === 1 ? "неработеща препратка" : "неработещи препратки"}`;
}

/** A number and what it counts, large at the foot of a card. */
export interface CardFigure {
  value: string;
  label: string;
  dead?: boolean;
}

export interface SiteCard {
  eyebrow: string;
  title: string;
  text: string;
  path: string;
  figures: CardFigure[];
}

/** What the home card says (tested apart from the drawing). */
export function homeCardContent(lang: Lang): SiteCard {
  const t = indexHeadline(getIndex());
  const dead = t.defects;
  const acts = lang === "en" ? `in ${t.acts} ${t.acts === 1 ? "act" : "acts"}` : `в ${t.acts} ${t.acts === 1 ? "акт" : "акта"}`;
  return {
    eyebrow: lang === "en" ? "Where does the law lead?" : bg.meta.tagline,
    title: `${deadRefs(dead, lang)} ${acts}`,
    text: lang === "en" ? `${n(t.references, lang)} cross-references in the text in force, rebuilt from the State Gazette.` : `${n(t.references, lang)} препратки в действащия текст, възстановен от „Държавен вестник“.`,
    path: "",
    figures: [],
  };
}

/** What an act's card says; undefined for an unknown act. */
export function actCardContent(slug: string, lang: Lang): SiteCard | undefined {
  const a = getIndex().acts.find((x) => x.slug === slug);
  if (!a) return undefined;
  const h = a.health;
  const dead = h.findings.proven + h.findings.probable;
  const refs = lang === "en" ? `${n(h.references, lang)} ${h.references === 1 ? "reference" : "references"} in the text in force` : `${n(h.references, lang)} ${h.references === 1 ? "препратка" : "препратки"} в действащия текст`;
  const split = (s: string): [string, string] => [s.slice(0, s.search(/\s\p{L}/u)), s.slice(s.search(/\s\p{L}/u) + 1)];
  const [deadN, deadLabel] = split(deadRefs(dead, lang));
  const [refsN, refsLabel] = split(refs);
  return {
    eyebrow: isAutomatic(a) ? `${a.short} · ${lang === "en" ? "automatic" : "автоматично"}` : a.short,
    title: lang === "en" ? (a.titleEn ?? a.title) : a.title,
    text: [deadRefs(dead, lang), refs].join(" · "),
    path: `/akt/${slug}`,
    figures: [
      { value: deadN, label: deadLabel, dead: dead > 0 },
      { value: refsN, label: refsLabel },
    ],
  };
}

/** The map of the home page as a band across the card: patches and red squares, no names. */
function mapPicture(ratio: number): { src: string; w: number; h: number } | undefined {
  const acts = headlineMap();
  if (!acts.length) return undefined;
  // the layout keeps to whole rows, so it may come out taller than asked
  let m = layoutMap(acts, ratio);
  for (let r = ratio; m.h / m.w > ratio * 1.05 && r > ratio / 3; ) m = layoutMap(acts, (r -= 0.01));
  const u = m.w / 1000;
  const side = 9 * u;
  const patches = m.patches.map((p) => `<path d="${p.path}" fill="${C.map[p.shade]}" stroke="${C.paper}" stroke-width="${2 * u}"/>`).join("");
  const hits = m.hits
    .filter((h) => h.tier !== "signal")
    .map((h) => `<rect x="${h.x + 0.5 - side / 2}" y="${h.y + 0.5 - side / 2}" width="${side}" height="${side}" fill="${C.red}" stroke="${C.paper}" stroke-width="${1.4 * u}"/>`)
    .join("");
  return { src: svg(patches + hits, `0 0 ${m.w} ${m.h}`), w: m.w, h: m.h };
}

export async function homeCard(lang: Lang): Promise<Response> {
  const c = homeCardContent(lang);
  const map = mapPicture(0.205);
  const width = CARD_SIZE.width - 2 * PAD;
  return sheet(
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, justifyContent: "space-between", padding: "26px 0" }}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontFamily: SERIF, fontWeight: 600, whiteSpace: "nowrap", fontSize: size(c.title, [[38, 58], [60, 50]]), lineHeight: 1.08, letterSpacing: "-0.02em" }}>{c.title}</div>
        <div style={{ display: "flex", fontSize: 29, color: C.ink2, marginTop: 14 }}>{c.text}</div>
      </div>
      {map ? <Picture src={map.src} width={width} height={Math.round((width * map.h) / map.w)} /> : null}
    </div>,
    { address: HOST, corner: getIndex().demo ? <Demo /> : undefined, lang },
  );
}

export async function siteCard(c: SiteCard, lang: Lang): Promise<Response> {
  return sheet(
    <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, justifyContent: "space-between", padding: "34px 0 30px" }}>
      <div style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "flex", fontSize: 30, fontWeight: 600, color: C.ink2 }}>{c.eyebrow}</div>
        <div style={{ display: "flex", fontFamily: SERIF, fontWeight: 600, fontSize: size(c.title, [[34, 76], [64, 62], [110, 50], [170, 40]]), lineHeight: 1.1, letterSpacing: "-0.02em", marginTop: 10 }}>{c.title}</div>
      </div>
      <div style={{ display: "flex" }}>
        {c.figures.map((f) => (
          <div key={f.label} style={{ display: "flex", alignItems: "baseline", marginRight: 64 }}>
            <div style={{ display: "flex", fontFamily: SERIF, fontWeight: 600, fontSize: 64, lineHeight: 1, color: f.dead ? C.red : C.ink }}>{f.value}</div>
            <div style={{ display: "flex", fontSize: 28, color: C.ink2, marginLeft: 14 }}>{f.label}</div>
          </div>
        ))}
      </div>
    </div>,
    { address: `${HOST}${lang === "en" ? "/en" : ""}${c.path}`, corner: getIndex().demo ? <Demo /> : undefined, lang },
  );
}
