// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import Ajv2020 from "ajv/dist/2020.js";
import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { listActs, listFindings } from "@/lib/api-lists";
import { bulk } from "@/lib/file-budget";
import { openApi } from "@/lib/openapi";
import { REPO, readJson } from "./helpers";

const SITE = "https://example.test";
const spec = openApi(SITE, false);
const jsonSchema = readJson(path.join(REPO, "packages/schema/murtvi.schema.json")) as { $id: string; $defs: Record<string, unknown> };

/** Every `$ref` in the spec, rewritten so ajv resolves it: export defs by the schema's $id, components locally. */
function refs(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => refs(x, out));
  else if (v && typeof v === "object") {
    for (const [k, x] of Object.entries(v)) {
      if (k === "$ref") out.push(String(x));
      else refs(x, out);
    }
  }
  return out;
}
const rewrite = (v: unknown): unknown =>
  JSON.parse(
    JSON.stringify(v)
      .replaceAll(`${SITE}/api/v1/schema.json#`, `${jsonSchema.$id}#`)
      .replaceAll('"#/components/schemas/', '"openapi#/components/schemas/'),
  );

const ajv = new Ajv2020({ allErrors: true, strict: false });
ajv.addSchema(jsonSchema);
ajv.addSchema({ $id: "openapi", components: rewrite(spec.components) });

describe("the OpenAPI description is the API's contract", () => {
  it("every $ref names a definition that exists", () => {
    for (const r of refs(spec)) {
      if (r.startsWith(`${SITE}/api/v1/schema.json#/$defs/`)) expect(jsonSchema.$defs, r).toHaveProperty(r.split("/").pop()!);
      else if (r.startsWith("#/components/schemas/")) expect(spec.components.schemas, r).toHaveProperty(r.split("/").pop()!);
      else throw new Error(`unexpected $ref ${r}`);
    }
  });

  it("documents every open route under /api/v1, and none of the closed ones", () => {
    const dir = path.join(REPO, "apps/web/app/api/v1");
    const documented = Object.keys(spec.paths);
    for (const name of readdirSync(dir)) {
      if (!statSync(path.join(dir, name)).isDirectory() || name.startsWith("[")) continue;
      // the files in bulk are closed (lib/bulk-access.ts): the description does not offer them
      expect(documented.some((p) => p.startsWith(`/api/v1/${name}`)), name).toBe(!bulk(`/api/v1/${name}`));
    }
    expect(documented.filter((p) => bulk(p.replace(/[{}]/g, "")))).toEqual([]);
  });

  it("the acts list items validate as documented (ActSummary plus committee, url, json)", () => {
    const validate = ajv.getSchema("openapi#/components/schemas/ActListItem")!;
    for (const a of listActs({ limit: "500" }).acts) expect(validate(a), JSON.stringify(validate.errors)).toBe(true);
  });

  it("the findings list items validate as documented", () => {
    const item = (spec.paths["/api/v1/findings"].get.responses["200"].content["application/json"].schema as { properties: { findings: { items: object } } }).properties.findings.items;
    const validate = ajv.compile(rewrite(item) as object);
    for (const f of listFindings({ limit: "500" }).findings) expect(validate(f), JSON.stringify(validate.errors)).toBe(true);
  });
});
