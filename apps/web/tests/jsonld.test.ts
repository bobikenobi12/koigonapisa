// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import Ajv2020 from "ajv/dist/2020.js";
import { describe, expect, it } from "vitest";
import { getAct, getAllFindings, getIndex } from "@/lib/data";
import { SITE_URL } from "@/lib/format";
import { ACTS_CRUMB, PERSON_ID, breadcrumbLd, claimLd, datasetLd, legislationLd, legislationObjectLd, websiteLd } from "@/lib/jsonld";

/**
 * The shape search engines read (schema.org, and Google's required properties for the rich results
 * that have them: WebSite search box, BreadcrumbList, Dataset). Not the whole vocabulary: the
 * properties we promise, with the right types.
 */
const ajv = new Ajv2020({ allErrors: true, strict: false });
const url = { type: "string", pattern: "^https://" };
const date = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}" };
const site = { type: "string", pattern: `^${SITE_URL.replace(/[.]/g, "\\.")}` };
const person = {
  type: "object",
  required: ["@type", "name"],
  properties: { "@type": { const: "Person" }, name: { const: "Борислав Борисов" }, "@id": { const: PERSON_ID } },
};
const personRef = { anyOf: [person, { type: "object", required: ["@id"], properties: { "@id": { const: PERSON_ID } } }] };
const partner = { type: "object", required: ["@type", "name"], properties: { "@type": { const: "Organization" }, name: { const: "Alethia Labs" } } };
const legislation = {
  type: "object",
  required: ["@context", "@type", "name", "legislationIdentifier", "legislationJurisdiction", "legislationLegalForce", "url", "inLanguage"],
  properties: {
    "@context": { const: "https://schema.org" },
    "@type": { const: "Legislation" },
    name: { type: "string", minLength: 1 },
    legislationIdentifier: { type: "string", minLength: 1 },
    legislationDate: date,
    dateModified: date,
    legislationLegalForce: { enum: ["https://schema.org/InForce", "https://schema.org/NotInForce", "https://schema.org/PartiallyInForce"] },
    legislationLegalValue: { const: "https://schema.org/UnofficialLegalValue" },
    isBasedOn: { type: "array", items: { type: "string", pattern: "^https://dv\\.parliament\\.bg/" } },
    legislationChanges: { type: "array", items: { type: "object", required: ["@type", "legislationDate"], properties: { legislationDate: date } } },
    url: site,
    publisher: person,
  },
};
const schemas = {
  website: {
    type: "object",
    required: ["@context", "@graph"],
    properties: {
      "@context": { const: "https://schema.org" },
      "@graph": {
        type: "array",
        prefixItems: [
          {
            type: "object",
            required: ["@type", "name", "url", "publisher", "potentialAction"],
            properties: {
              "@type": { const: "WebSite" },
              name: { const: "Кой го написа?" },
              alternateName: { const: "koigonapisa.bg" },
              url: site,
              publisher: personRef,
              author: personRef,
              contributor: partner,
              potentialAction: {
                type: "object",
                required: ["@type", "target", "query-input"],
                properties: {
                  "@type": { const: "SearchAction" },
                  target: { type: "object", required: ["urlTemplate"], properties: { urlTemplate: { type: "string", pattern: "/tarsene\\?q=\\{search_term_string\\}$" } } },
                  "query-input": { const: "required name=search_term_string" },
                },
              },
            },
          },
          person,
        ],
      },
    },
  },
  breadcrumb: {
    type: "object",
    required: ["@context", "@type", "itemListElement"],
    properties: {
      "@type": { const: "BreadcrumbList" },
      itemListElement: {
        type: "array",
        minItems: 2,
        items: { type: "object", required: ["@type", "position", "name", "item"], properties: { "@type": { const: "ListItem" }, position: { type: "integer", minimum: 1 }, name: { type: "string", minLength: 1 }, item: site } },
      },
    },
  },
  legislation,
  legislationObject: {
    type: "object",
    required: ["@context", "@type", "name", "legislationIdentifier", "isPartOf", "url"],
    properties: {
      "@type": { const: "LegislationObject" },
      legislationDate: date,
      isBasedOn: { type: "array", items: { type: "string", pattern: "^https://dv\\.parliament\\.bg/" } },
      isPartOf: { type: "object", required: ["@type", "name", "url"], properties: { "@type": { const: "Legislation" }, url: site } },
      url: site,
    },
  },
  claim: {
    type: "object",
    required: ["@context", "@type", "name", "text", "datePublished", "url", "about", "author"],
    properties: { "@type": { const: "Claim" }, datePublished: date, url: site, author: person, isBasedOn: url, about: { type: "object", required: ["@type", "url"], properties: { "@type": { const: "LegislationObject" } } } },
  },
  dataset: {
    type: "object",
    required: ["@context", "@type", "name", "description", "url", "license", "creator", "distribution"],
    properties: {
      "@type": { const: "Dataset" },
      // Google: description between 50 and 5000 characters
      description: { type: "string", minLength: 50, maxLength: 5000 },
      license: { const: "https://creativecommons.org/publicdomain/zero/1.0/" },
      creator: person,
      publisher: personRef,
      contributor: partner,
      url: site,
      distribution: {
        type: "array",
        items: { type: "object", required: ["@type", "encodingFormat", "contentUrl"], properties: { "@type": { const: "DataDownload" }, contentUrl: site } },
        allOf: [
          { contains: { properties: { encodingFormat: { const: "application/json" } } } },
          { contains: { properties: { encodingFormat: { const: "text/markdown" } } } },
          { contains: { properties: { encodingFormat: { const: "application/vnd.oai.openapi+json" } } } },
        ],
      },
    },
  },
};

function valid(name: keyof typeof schemas, data: unknown) {
  const check = ajv.compile(schemas[name]);
  const ok = check(data);
  // a round trip through JSON: what the page embeds is exactly this
  expect(JSON.parse(JSON.stringify(data))).toEqual(data);
  return ok ? [] : check.errors;
}

describe("JSON-LD (lib/jsonld.ts, docs/SEO.md)", () => {
  const index = getIndex();
  const finding = getAllFindings()[0]!;
  const act = getAct(finding.act)!;

  it("home: WebSite with the search box and Borislav Borisov as publisher, Alethia Labs a contributor", () => {
    expect(valid("website", websiteLd())).toEqual([]);
    expect(JSON.stringify(websiteLd())).not.toMatch(/"(publisher|author|owner|copyrightHolder)":\{"@type":"Organization"/);
  });

  it("acts: Legislation based on its ДВ issues", () => {
    for (const slug of index.acts.slice(0, 5).map((a) => a.slug)) {
      const a = getAct(slug)!;
      expect(valid("legislation", legislationLd(a, { kindLabel: "Закон" })), slug).toEqual([]);
    }
  });

  it("provisions: LegislationObject, part of its act", () => {
    for (const unit of act.units.slice(0, 20)) expect(valid("legislationObject", legislationObjectLd(act, unit, index.asOf)), unit.slug).toEqual([]);
  });

  it("problems: Claim about the citing provision", () => {
    expect(valid("claim", claimLd(finding, act))).toEqual([]);
  });

  it("breadcrumbs: home first, positions 1…n, absolute URLs", () => {
    const b = breadcrumbLd([ACTS_CRUMB, [act.summary.short, `/akt/${act.summary.slug}`]]);
    expect(valid("breadcrumb", b)).toEqual([]);
    const items = b.itemListElement as { position: number; item: string }[];
    expect(items.map((i) => i.position)).toEqual([1, 2, 3]);
    expect(items[0]!.item).toBe(SITE_URL);
  });

  it("/danni: a CC0 Dataset with JSON, Markdown and API distributions", () => {
    expect(valid("dataset", datasetLd(index))).toEqual([]);
  });
});
