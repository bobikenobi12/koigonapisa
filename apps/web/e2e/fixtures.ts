// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createHash } from "node:crypto";
import { test as base, type Page } from "@playwright/test";
import { BASE_URL, LOCAL, RUN_GAPS } from "./env.ts";
import { GAPS } from "./gaps.ts";
import { stubStripe } from "./mocks.ts";
import { load, type SiteData } from "./site-data.ts";

export { expect } from "@playwright/test";

/** What a page complained about while it was open. */
export interface Trouble {
  console: string[];
  requests: string[];
}

interface Fixtures {
  /** The run's example data (site-data.ts). */
  site: SiteData;
  /** Console errors, uncaught exceptions and failed same-origin requests of `page`, as they come. */
  trouble: Trouble;
  /** Skips the known gaps (gaps.ts); every test has it. */
  gap: void;
}

/** Test titles start with an id („states/check.429: …“); gaps.ts names tests by it. */
export const idOf = (title: string) => /^([\w./-]+):/.exec(title)?.[1];

export const test = base.extend<Fixtures, { data: SiteData }>({
  data: [async ({}, provide) => provide(load()), { scope: "worker" }],
  site: async ({ data }, provide) => provide(data),

  gap: [
    async ({}, provide, info) => {
      const id = idOf(info.title);
      if (!id) throw new Error(`the title needs an id before the colon: ${info.title}`);
      const known = GAPS[id];
      const here = known && (!known.projects || known.projects.includes(info.project.name));
      if (RUN_GAPS) info.skip(!here, "not a known gap");
      else info.fixme(Boolean(here), known?.reason);
      await provide();
    },
    { auto: true },
  ],

  // The public API has a budget per client address (lib/rate-limit.ts). Every test on the runner is
  // its own client; a deployed site sees the runner's real address whatever this says.
  extraHTTPHeaders: async ({}, provide, info) => {
    const h = createHash("sha256").update(`${info.testId}:${info.retry}:${info.repeatEachIndex}`).digest();
    await provide(LOCAL ? { "X-Forwarded-For": `10.${h[0]}.${h[1]}.${h[2]}` } : {});
  },

  // Stripe's script is a third party: always a stand-in, on every page (mocks.ts).
  page: async ({ page }, provide) => {
    await stubStripe(page);
    await provide(page);
  },

  trouble: async ({ page }, provide) => {
    const t: Trouble = { console: [], requests: [] };
    const own = (url: string) => url.startsWith(`${BASE_URL}/`);
    page.on("console", (m) => {
      // a failed resource is reported once, below, with its status
      if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) t.console.push(m.text());
    });
    page.on("pageerror", (e) => t.console.push(`uncaught: ${e.message}`));
    page.on("response", (r) => {
      if (own(r.url()) && r.status() >= 400 && !r.request().isNavigationRequest()) t.requests.push(`${r.status()} ${r.url()}`);
    });
    page.on("requestfailed", (r) => {
      // aborted: the page itself let go of it (a prefetch, a superseded search)
      if (own(r.url()) && r.failure()?.errorText !== "net::ERR_ABORTED") t.requests.push(`${r.failure()?.errorText} ${r.url()}`);
    });
    await provide(t);
  },
});

/** Waits until React has taken over the page, so a key press or a click is not lost. */
export async function hydrated(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const el = document.querySelector("main a, main button, main form, header a, header button");
    return Boolean(el && Object.keys(el).some((k) => k.startsWith("__reactProps")));
  });
}

/** Opens a page of the site and waits for it to be ready to use. */
export async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await hydrated(page);
}
