// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { FILE, missing, siteMap } from "../e2e/scripts/site-map";

test("every page and handler of app/ has its place in the manifests", () => {
  expect(missing()).toEqual([]);
});

test("docs/SITE-MAP.md is up to date (pnpm --filter web e2e:map)", () => {
  expect(readFileSync(FILE, "utf8")).toBe(siteMap());
});
