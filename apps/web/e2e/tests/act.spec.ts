// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { withKey } from "../env.ts";
import { expect, hydrated, test } from "../fixtures.ts";

/** The act's page (app/[locale]/akt/[slug]): its text by parts, its days, and what each ДВ issue changed. */

const text = "[data-testid=act-text]";

test("act/parts: a long act comes in parts, and the next one follows", async ({ page, site }) => {
  await page.goto(`/akt/${site.largest}`);
  await expect(page.locator(`${text} .at-r`).first()).toBeAttached();
  const rows = await page.locator(`${text} .at-r`).count();
  expect(rows, "one part, not the whole act").toBeLessThan(1200);
  const first = await page.locator(`${text} .at-r`).first().getAttribute("id");
  await page.locator(`main a[href^="/akt/${site.largest}?chast=2"]`).last().click();
  await expect(page).toHaveURL(/chast=2/);
  await expect(page.locator(`${text} .at-r`).first()).not.toHaveAttribute("id", first!);
});

test("act/part-beyond: a part after the last is the last, a malformed one the first", async ({ request, site }) => {
  for (const q of ["chast=999", "chast=abc", "chast=-1"]) {
    const res = await request.get(`/akt/${site.largest}?${q}`);
    expect(res.status(), q).toBe(200);
    expect(await res.text(), q).toContain('data-testid="act-text"');
  }
});

test("act/hash: a provision in another part opens its part", async ({ page, site }) => {
  await page.goto(`/akt/${site.largest}?chast=2`);
  const id = await page.locator(`${text} .at-a`).first().getAttribute("id");
  await page.goto(`/akt/${site.largest}#${id}`);
  await expect(page).toHaveURL(/chast=2/);
  await expect(page.locator(`[id="${id}"]`)).toBeInViewport();
});

test("act/inspect: a citation in the text opens the panel, with a way on", async ({ page, site }) => {
  test.slow();
  await page.goto(`/akt/${site.citing.act}?chast=vsichki`);
  await hydrated(page);
  await page.locator(`${text} [data-inspect]`).first().click();
  await expect(page.locator('dialog.k-insp a[href^="/akt/"], dialog.k-insp a[href^="/nahodka/"]').first()).toBeVisible();
});

test("act/text-from: an act whose history starts late says from which day, before a day is chosen", async ({ page, request }) => {
  const { acts } = (await (await request.get("/api/v1/acts?izvor=seed&limit=500")).json()) as { acts: { slug: string; short: string; knownFrom: string | null }[] };
  test.skip(!acts.length, "every act of this export starts from its promulgation");
  const act = acts[0]!;
  const day = act.knownFrom!.split("-").reverse().join(".");
  await page.goto(`/akt/${act.slug}`);
  await expect(page.locator("main")).toContainText(`Имаме текста от ${day}`);
  await page.goto(`/aktove?vid=kurirani,avtomatichni&izvor=seed`);
  await expect(page.locator("main")).toContainText(`текст от ${day}`);
  const before = (await (await request.get(`/api/v1/check?q=${encodeURIComponent(`чл. 1 от ${act.short}`)}&date=1900-01-01`, { headers: withKey() })).json()) as { result: { type: string; knownFrom?: string }; note?: { bg: string } };
  expect(before.result).toMatchObject({ type: "before-seed", knownFrom: act.knownFrom });
  expect(before.note?.bg).toContain(day);
});

test("act/no-gap-claims: a day we do not have shows no text and no problems", async ({ page, site }) => {
  for (const day of ["1960-01-01", "2099-01-01"]) {
    await page.goto(`/akt/${site.act.slug}?den=${day}`);
    await expect(page.getByTestId("notice").first()).toBeVisible();
    await expect(page.locator(text)).toHaveCount(0);
    await expect(page.getByTestId("problem-count")).toHaveCount(0);
  }
});

for (const [id, q, invalid] of [
  ["malformed", "ot=31.02.2020&do=2024-01-01", true],
  ["impossible", "ot=2020-02-31&do=2024-01-01", true],
  ["swapped", "ot=2024-01-01&do=2020-01-01", false],
  ["same", "ot=2020-01-01&do=2020-01-01", false],
  ["outside", "ot=1901-01-01&do=1902-01-01", false],
] as const) {
  test(`act/between-${id}: two days that cannot be compared as asked say so`, async ({ page, site }) => {
    await page.goto(`/akt/${site.act.slug}/izmenenia/mezhdu?${q}`);
    if (invalid) await expect(page.locator('main input[name=ot][aria-invalid="true"]')).toBeVisible();
    else await expect(page.getByTestId("notice")).toBeVisible();
    await expect(page.locator("main form [type=submit]").first()).toBeEnabled();
  });
}

for (const width of [320, 768]) {
  test(`act/width-${width}: nothing scrolls sideways at ${width} px`, async ({ page, site }) => {
    test.slow();
    await page.setViewportSize({ width, height: 900 });
    for (const p of ["", `?den=${site.actDay}`, "?den=1960-01-01", "/izmenenia", `/izmenenia/${site.issue}`, `/izmenenia/mezhdu?ot=${site.actDay}&do=${site.asOf}`]) {
      await page.goto(`/akt/${site.act.slug}${p}`);
      expect(await page.evaluate(() => document.scrollingElement!.scrollWidth), p).toBeLessThanOrEqual(width);
    }
  });
}
