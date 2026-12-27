// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import bg from "@/messages/bg.json";
import { SITE_HOST, SITE_NAME, STATIC_SEO, cardImage, pageMeta, staticPageMeta } from "@/lib/meta";
import { PLACES, places } from "@/lib/nav";

describe("the site's name", () => {
  it("is the one in the bar, in titles, og:site_name and share cards; the address stays the address", () => {
    expect(SITE_NAME).toBe("Кой го написа?");
    expect(bg.ui.nav.brand).toBe(SITE_NAME);
    expect(pageMeta({ title: "Т", description: "О", path: "/danni" }).openGraph).toMatchObject({ siteName: SITE_NAME });
    expect(SITE_HOST).toBe("koigonapisa.bg");
  });
});

describe("every page shares its own card (docs/DESIGN.md „Shareability“)", () => {
  it("sets og: and twitter: from the page, in Bulgarian", () => {
    const m = pageMeta({ title: "Актове", description: "Всички актове.", path: "/aktove" });
    expect(m.openGraph).toMatchObject({ title: "Актове · Кой го написа?", description: "Всички актове.", url: "/aktove", locale: "bg_BG" });
    expect(m.twitter).toMatchObject({ card: "summary_large_image", title: "Актове · Кой го написа?", description: "Всички актове." });
    expect(m.alternates?.canonical).toBe("/aktove");
  });

  it("always names a share image: the site's card unless the page passes its own", () => {
    const site = pageMeta({ title: "Т", description: "О", path: "/danni" });
    expect(site.openGraph?.images).toEqual([expect.objectContaining({ url: "/bg/opengraph-image", width: 1200, height: 630 })]);
    expect(site.twitter?.images).toEqual([expect.objectContaining({ url: "/bg/twitter-image" })]);
    const act = pageMeta({ title: "Т", description: "О", path: "/akt/zzd/izmenenia", image: cardImage("/akt/zzd") });
    expect(act.openGraph?.images).toEqual([expect.objectContaining({ url: "/bg/akt/zzd/opengraph-image" })]);
  });

  it("gives every static page its own title and a short description without „безплатен“", () => {
    const metas = (Object.keys(STATIC_SEO) as (keyof typeof STATIC_SEO)[]).map((k) => staticPageMeta(k));
    const titles = metas.map((m) => m.title);
    expect(new Set(titles).size).toBe(titles.length);
    for (const m of metas) {
      expect(String(m.description).length).toBeLessThanOrEqual(160);
      expect(String(m.description)).not.toMatch(/безплатн|находк|мъртв/i);
    }
    expect(staticPageMeta("komisii", "/komisii?komisia=1").alternates?.canonical).toBe("/komisii?komisia=1");
  });
});

describe("navigation", () => {
  it("puts „За юристи“ in the bar after „Проверка“", () => {
    // „Проблеми“ waits for its page
    expect(PLACES.filter((p) => p.enabled === false).map((p) => p.href)).toEqual(["/problemi"]);
    expect(places((p) => Boolean(p.primary)).map((p) => p.href)).toEqual(["/aktove", "/proveri", "/za-yuristi"]);
  });
});
