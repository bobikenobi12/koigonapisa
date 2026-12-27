// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Structured data (schema.org JSON-LD) for search engines, built from the data and never from page
 * markup, so a redesign keeps it (docs/SEO.md). Pages render the result with <JsonLd>
 * (components/marks.tsx). The site is published by Borislav Borisov, a person, in partnership with
 * Alethia Labs: Alethia is named as a contributor, never as owner or publisher.
 */

import { sourceWords } from "./legal/source-words";
import type { Act, Finding, Index, Unit } from "@murtvi/schema";
import bg from "../messages/bg.json";
import { SITE_URL, formatDv } from "./format";
import { glossary } from "./glossary";
import { dvIssueUrl } from "./legal/check";
import { versionAt } from "./legal/timeline";
import { SITE_HOST, SITE_NAME } from "./meta";

type Ld = Record<string, unknown>;

const CONTEXT = "https://schema.org";
const abs = (path: string) => `${SITE_URL}${path === "/" ? "" : path}`;

export const PERSON_ID = `${SITE_URL}/#publisher`;
export const WEBSITE_ID = `${SITE_URL}/#website`;
export const PARTNER = { "@type": "Organization", name: "Alethia Labs", url: "https://alethialabs.io" } as const;

/** The publisher and author of everything on the site. */
export function personLd(): Ld {
  return {
    "@type": "Person",
    "@id": PERSON_ID,
    name: "Борислав Борисов",
    alternateName: "Borislav Borisov",
    url: abs("/za-proekta"),
    sameAs: ["https://github.com/bobikenobi12"],
  };
}

const PERSON_REF = { "@id": PERSON_ID } as const;

/** Home page: the site with its search (sitelinks search box → /tarsene) and its publisher. */
export function websiteLd(): Ld {
  return {
    "@context": CONTEXT,
    "@graph": [
      {
        "@type": "WebSite",
        "@id": WEBSITE_ID,
        name: SITE_NAME,
        alternateName: SITE_HOST,
        url: abs("/"),
        inLanguage: "bg",
        description: bg.meta.description,
        publisher: PERSON_REF,
        author: PERSON_REF,
        contributor: PARTNER,
        creditText: bg.seo.publisher,
        potentialAction: {
          "@type": "SearchAction",
          target: { "@type": "EntryPoint", urlTemplate: `${abs("/tarsene")}?q={search_term_string}` },
          "query-input": "required name=search_term_string",
        },
      },
      personLd(),
    ],
  };
}

/** The first step of every act's and problem's trail. */
export const ACTS_CRUMB: [string, string] = [bg.acts.title, "/aktove"];

/** A trail of [name, path] pairs, home first; the last is the page itself. */
export function breadcrumbLd(items: [string, string][]): Ld {
  return {
    "@context": CONTEXT,
    "@type": "BreadcrumbList",
    itemListElement: [[SITE_NAME, "/"] as [string, string], ...items].map(([name, path], i) => ({ "@type": "ListItem", position: i + 1, name, item: abs(path) })),
  };
}

/** ДВ pages of the act's promulgation and amendments, oldest first, each once. */
function dvSources(act: Pick<Act, "summary" | "timeline">): string[] {
  const urls = [act.summary.promulgated, ...act.timeline.map((e) => e.dv)].map((dv) => (dv ? dvIssueUrl(dv) : undefined)).filter((u): u is string => Boolean(u));
  return [...new Set(urls)];
}

const LEGAL_FORCE = {
  "in-force": "https://schema.org/InForce",
  repealed: "https://schema.org/NotInForce",
  pending: "https://schema.org/PartiallyInForce",
} as const;

/** An act: our consolidated text of a Bulgarian law, based on its ДВ issues (unofficial). */
export function legislationLd(act: Pick<Act, "summary" | "timeline">, opts: { kindLabel: string; demo?: boolean }): Ld {
  const s = act.summary;
  const sources = dvSources(act);
  return {
    "@context": CONTEXT,
    "@type": "Legislation",
    "@id": `${abs(`/akt/${s.slug}`)}#act`,
    name: s.title,
    alternateName: [s.short, s.titleEn].filter(Boolean),
    legislationIdentifier: s.promulgated ? `${s.short}, ${formatDv(s.promulgated, "bg")}` : s.short,
    legislationType: opts.kindLabel,
    legislationJurisdiction: { "@type": "Country", name: "България", identifier: "BG" },
    ...(s.promulgated ? { legislationDate: s.promulgated.date } : {}),
    dateModified: s.lastAmended.date,
    legislationLegalForce: LEGAL_FORCE[s.status ?? "in-force"],
    legislationLegalValue: "https://schema.org/UnofficialLegalValue",
    ...(sources.length ? { isBasedOn: sources } : {}),
    legislationChanges: act.timeline.slice(1).map((e) => ({
      "@type": "Legislation",
      name: `${formatDv(e.dv, "bg")}: ${e.change}`,
      legislationDate: e.dv.date,
      ...(dvIssueUrl(e.dv) ? { url: dvIssueUrl(e.dv) } : {}),
    })),
    inLanguage: "bg",
    url: abs(`/akt/${s.slug}`),
    isAccessibleForFree: true,
    publisher: personLd(),
    ...(opts.demo ? { description: "DEMO: fictional act. Not Bulgarian law." } : {}),
  };
}

/** One provision of an act, as it reads on `asOf`. */
export function legislationObjectLd(act: Pick<Act, "summary">, unit: Unit, asOf: string, opts: { demo?: boolean } = {}): Ld {
  const s = act.summary;
  const current = versionAt(unit, asOf);
  const sources = [...new Set(unit.versions.map((v) => (v.cause.dv ? dvIssueUrl(v.cause.dv) : undefined)).filter((u): u is string => Boolean(u)))];
  return {
    "@context": CONTEXT,
    "@type": "LegislationObject",
    name: `${s.short}, ${unit.label}`,
    legislationIdentifier: `${s.short}, ${unit.label}`,
    legislationLegalValue: "https://schema.org/UnofficialLegalValue",
    encodingFormat: "text/html",
    legislationJurisdiction: { "@type": "Country", name: "България", identifier: "BG" },
    ...(unit.versions[0]?.span.from ? { legislationDate: unit.versions[0].span.from } : {}),
    legislationLegalForce: current?.status === "live" ? "https://schema.org/InForce" : current?.status === "pending" ? "https://schema.org/PartiallyInForce" : "https://schema.org/NotInForce",
    ...(sources.length ? { isBasedOn: sources } : {}),
    legislationChanges: unit.versions.slice(1).map((v) => ({ "@type": "Legislation", legislationDate: v.span.from, name: v.cause.dv ? `${formatDv(v.cause.dv, "bg")}: ${v.cause.type}` : v.cause.type })),
    isPartOf: { "@type": "Legislation", "@id": `${abs(`/akt/${s.slug}`)}#act`, name: s.title, legislationIdentifier: s.short, url: abs(`/akt/${s.slug}`) },
    ...(current?.text ? { text: current.text } : {}),
    inLanguage: "bg",
    url: abs(`/akt/${s.slug}/${unit.slug}`),
    ...(opts.demo ? { description: "DEMO: fictional provision. Not Bulgarian law." } : {}),
  };
}

/** A problem: our claim that one reference leads nowhere valid, with the ДВ issue it rests on. */
export function claimLd(f: Finding, act: Pick<Act, "summary">, opts: { demo?: boolean } = {}): Ld {
  const dv = f.anchors.find((a) => a.source === "dv");
  return {
    "@context": CONTEXT,
    "@type": "Claim",
    name: `${f.src.label} → ${f.tgt.label}`,
    text: sourceWords(f.explanation.bg, "bg"),
    datePublished: f.asOf,
    url: abs(`/nahodka/${f.id}`),
    inLanguage: "bg",
    about: {
      "@type": "LegislationObject",
      name: f.src.label,
      url: abs(`/akt/${f.src.act}/${f.src.slug}`),
      isPartOf: { "@type": "Legislation", "@id": `${abs(`/akt/${act.summary.slug}`)}#act`, name: act.summary.title, legislationIdentifier: act.summary.short, url: abs(`/akt/${act.summary.slug}`) },
    },
    ...(dv ? { isBasedOn: dv.url } : {}),
    author: personLd(),
    ...(opts.demo ? { disambiguatingDescription: "DEMO: fictional finding. Not Bulgarian law." } : {}),
  };
}

/** /rechnik: the dictionary, each word with its own address. */
export function glossaryLd(): Ld {
  const url = abs("/rechnik");
  return {
    "@context": CONTEXT,
    "@type": "DefinedTermSet",
    "@id": url,
    name: `${bg.seo.rechnik.title} · ${SITE_NAME}`,
    description: bg.seo.rechnik.description,
    url,
    inLanguage: "bg",
    license: "https://creativecommons.org/publicdomain/zero/1.0/",
    creator: personLd(),
    hasDefinedTerm: glossary.terms.map((t) => ({ "@type": "DefinedTerm", "@id": `${url}#${t.id}`, name: t.term, description: t.short, url: `${url}#${t.id}` })),
  };
}

/** /danni: the whole dataset, CC0, as JSON files, Markdown twins and the API. */
export function datasetLd(index: Pick<Index, "generatedAt" | "asOf" | "demo" | "acts">): Ld {
  const example = index.acts[0]?.slug ?? "zzd";
  const json = (name: string, path: string) => ({ "@type": "DataDownload", name, encodingFormat: "application/json", contentUrl: abs(path) });
  return {
    "@context": CONTEXT,
    "@type": "Dataset",
    name: `${bg.seo.dataset} · ${SITE_NAME}`,
    description: `${bg.seo.danni.description}${index.demo ? " DEMO: synthetic data about fictional acts." : ""}`,
    url: abs("/danni"),
    sameAs: "https://github.com/bobikenobi12/koigonapisa",
    license: "https://creativecommons.org/publicdomain/zero/1.0/",
    isAccessibleForFree: true,
    creator: personLd(),
    publisher: PERSON_REF,
    contributor: PARTNER,
    creditText: bg.seo.publisher,
    dateModified: index.generatedAt,
    temporalCoverage: `../${index.asOf}`,
    spatialCoverage: { "@type": "Country", name: "България", identifier: "BG" },
    inLanguage: "bg",
    keywords: ["законодателство", "препратки", "Държавен вестник", "неработещи препратки", "отворени данни"],
    distribution: [
      json("index.json", "/api/v1/index.json"),
      json(`acts/${example}.json`, `/api/v1/acts/${example}.json`),
      json("graph.json", "/api/v1/graph.json"),
      json("schema.json", "/api/v1/schema.json"),
      { "@type": "DataDownload", name: "llms-full.txt", encodingFormat: "text/markdown", contentUrl: abs("/llms-full.txt") },
      { "@type": "DataDownload", name: `${example}.md`, encodingFormat: "text/markdown", contentUrl: abs(`/akt/${example}.md`) },
      { "@type": "DataDownload", name: "OpenAPI", encodingFormat: "application/vnd.oai.openapi+json", contentUrl: abs("/api/openapi.json") },
    ],
  };
}
