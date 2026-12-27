// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { createHash } from "node:crypto";
import { test as base, type BrowserContext, type Page } from "@playwright/test";
import { BASE_URL, LOCAL, RUN_GAPS } from "./env.ts";
import { GAPS } from "./gaps.ts";
import { stubStripe } from "./mocks.ts";
import { load, type SiteData } from "./site-data.ts";
import { SURFACES, type Surface } from "./surfaces.ts";

export { expect } from "@playwright/test";
export { hydrated, open } from "./hooks.ts";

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

/**
 * A test for every state of surfaces.ts, in the project's own browser: `title` begins with the id.
 * What cannot be seen here (another width, a switch that is off, a site that is not ours) is skipped.
 */
export function eachSurface(title: (s: Surface) => string, body: (at: { page: Page; site: SiteData; context: BrowserContext }, s: Surface) => Promise<void>, list = SURFACES): void {
  for (const js of [true, false])
    test.describe(js ? "states" : "states without JavaScript", () => {
      if (!js) test.use({ javaScriptEnabled: false });
      for (const s of list.filter((x) => !x.nojs === js))
        test(title(s), async ({ page, site, context }) => {
          test.skip(s.when?.(site) === false, "switched off here, or no example in the data");
          test.skip(Boolean(s.local) && !LOCAL, "needs the runner's own secret and store");
          test.setTimeout(90_000);
          await body({ page, site, context }, s);
        });
    });
}
