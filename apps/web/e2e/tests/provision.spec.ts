// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act } from "@murtvi/schema";
import { withKey } from "../env.ts";
import { expect, open, test } from "../fixtures.ts";
import { hooks } from "../hooks.ts";
import { squash } from "../site-data.ts";

/** The provision's page (app/[locale]/akt/[slug]/[...path]) and the panel beside its text. */
const panel = "dialog.k-insp[open]";

test("provision/problem: a problem has its tier and what was not proved on the page, without a click", async ({ page, site }) => {
  await page.goto(`/akt/${site.citing.act}/${site.citing.slug}`);
  const list = page.locator("#problemi");
  await expect(list.locator(`a[href="/nahodka/${site.citing.finding}"]`).first()).toBeVisible();
  await expect(list.locator(".k-tier").first()).toBeVisible();
  await expect(hooks.trust(page)).toBeVisible();
});

test("provision/inspect: a citation shows where it leads; Esc gives the focus back", async ({ page, site }) => {
  await open(page, `/akt/${site.citing.act}/${site.citing.slug}`);
  const link = page.locator('[data-testid="provision-text"] a.k-cite:not([data-tone="live"]):not([data-tone="none"])').first();
  await link.click();
  await expect(page.locator(`${panel} h2`).first()).not.toBeEmpty();
  await expect(page.locator(`${panel} .k-tier`)).toBeVisible();
  await expect(page.locator(`${panel} a[href^="/nahodka/"]`).first()).toBeVisible();
  await expect(link).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(page.locator(panel)).toHaveCount(0);
  await expect(link).toBeFocused();
});

test("provision/many-in-one: words that name several provisions are drawn as the one that does not work", async ({ page, request, site }) => {
  // чл. 189е, ал. 13 of ЗДвП cites „чл. 189, ал. 1 – 3 и ал. 13 – 16“, where only ал. 13 is void
  const answer = await request.get("/api/v1/acts/zdvp.json", { headers: withKey() });
  test.skip(!answer.ok(), "ЗДвП is not in this data");
  const act = (await answer.json()) as Act;
  const on = (r: Act["references"][number]) => r.live.from <= site.asOf && (!r.live.to || site.asOf < r.live.to);
  const bad = new Set(act.findings.filter((f) => f.tier === "probable").map((f) => f.reference));
  const many = act.references.find((r) => bad.has(r.id) && on(r) && act.references.some((o) => !bad.has(o.id) && on(o) && o.src.slug === r.src.slug && o.quote === r.quote && o.start === r.start));
  test.skip(!many, "no such citation in the act");
  await page.goto(`/akt/zdvp/${many!.src.slug}`);
  await expect(page.locator(`[data-testid="provision-text"] a.k-cite[data-inspect="${many!.id}"]:not([data-tone="live"])`)).toBeVisible();
});

test("provision/struck: a text that is not law says so first", async ({ page, site }) => {
  test.skip(!site.struck, "no such provision in the act");
  await page.goto(`/akt/${site.struck!.act}/${site.struck!.slug}`);
  await expect(page.locator(`[data-struck="${site.struck!.status}"]`)).toBeVisible();
});

test("provision/hollow: an article made of алинеи shows their text", async ({ page, site }) => {
  test.skip(!site.hollow, "no such provision in the act");
  await page.goto(`/akt/${site.hollow!.act}/${site.hollow!.slug}`);
  expect(squash((await hooks.provisionText(page).textContent()) ?? "")).toContain(site.hollow!.text);
  const twin = await (await page.request.get(`/akt/${site.hollow!.act}/${site.hollow!.slug}.md`, { headers: withKey() })).text();
  expect(squash(twin)).toContain(site.hollow!.text);
});

test("provision/cited-by: the references that lead here are the data's", async ({ page, site, request }) => {
  const act = (await (await request.get(`/api/v1/acts/${site.act.slug}.json`, { headers: withKey() })).json()) as Act;
  const on = (r: Act["references"][number]) => r.live.from <= site.asOf && (!r.live.to || site.asOf < r.live.to);
  const ref = act.references.find((r) => on(r) && r.tgt.act === site.act.slug && r.tgt.slug && r.src.slug !== r.tgt.slug && act.units.some((u) => u.slug === r.tgt.slug && u.versions.some((v) => !v.span.to)));
  test.skip(!ref, "no reference inside the act");
  await page.goto(`/akt/${site.act.slug}/${ref!.tgt.slug}`);
  await expect(page.locator(`[data-testid="refs-in"] a[href="/akt/${site.act.slug}/${ref!.src.slug}"]`).first()).toBeAttached();
});

test("provision/day-kept: every way on keeps the day", async ({ page, site }) => {
  const p = site.provision;
  await page.goto(`/akt/${p.act}/${p.slug}?den=${p.then.day}`);
  const hrefs = await page.locator(`main nav a[href^="/akt/${p.act}/"], main .k-trail a[href^="/akt/"]`).evaluateAll((as) => as.map((a) => a.getAttribute("href")!));
  expect(hrefs.length).toBeGreaterThan(0);
  expect(hrefs.filter((h) => !h.includes(`den=${p.then.day}`))).toEqual([]);
});

test("provision/internal-api: what is not an address of ours is refused", async ({ request, site }) => {
  const { act, slug } = site.citing;
  for (const [q, status] of [["", 400], [`?akt=${act}&ref=nyama`, 404], [`?akt=${act}&ref=x&den=2026-02-31`, 400], [`?akt=${act}&ref=x&den=2100-01-01`, 400]] as const) {
    expect((await request.get(`/api/inspect${q}`)).status(), q).toBe(status);
  }
  for (const [q, status] of [["", 400], [`?akt=${act}&tekst=nyama&ot=2020-01-01&do=2021-01-01`, 404], [`?akt=${act}&tekst=${slug}&ot=2020-13-01&do=2021-01-01`, 400]] as const) {
    expect((await request.get(`/api/versii${q}`)).status(), q).toBe(status);
  }
});
