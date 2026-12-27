// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { inSection } from "@/lib/nav";
import { lowercaseRedirect, removedPageRedirect } from "@/lib/redirects";

const go = (path: string, q = "") => removedPageRedirect(path, new URLSearchParams(q));

describe("/labirint is gone (#146): every old link lands on the page that answers it", () => {
  it("sends a start to its act, provision or finding", () => {
    expect(go("/labirint")).toBe("/aktove");
    expect(go("/labirint/")).toBe("/aktove");
    expect(go("/labirint", "from=zzd")).toBe("/akt/zzd");
    expect(go("/labirint", "from=zdsl/chl-84a/al-4")).toBe("/akt/zdsl/chl-84a/al-4");
    expect(go("/labirint", "from=zdsl%2Fchl-84a%2Fal-4")).toBe("/akt/zdsl/chl-84a/al-4");
    expect(go("/labirint", "from=zki-chl-13a-al-2--r1")).toBe("/nahodka/zki-chl-13a-al-2--r1");
  });
  it("keeps the day, drops what is not a start", () => {
    expect(go("/labirint", "from=zzd&den=2020-01-01")).toBe("/akt/zzd?den=2020-01-01");
    expect(go("/labirint", "from=zzd&day=2020-01-01")).toBe("/akt/zzd?den=2020-01-01");
    expect(go("/labirint", "from=zzd&den=bad")).toBe("/akt/zzd");
    expect(go("/labirint", "from=<script>")).toBe("/aktove");
    expect(go("/labirint", "from=//evil.example")).toBe("/aktove");
  });
  it("sends pages merged in the redo to the page that took them in", () => {
    expect(go("/prinos")).toBe("/za-proekta#zadachi");
    expect(go("/prinos/")).toBe("/za-proekta#zadachi");
    expect(go("/za-ai")).toBe("/danni#ai");
  });
  it("sends the pages cut on 26.12 to the place that answers them now", () => {
    expect(go("/vklyuchete-se")).toBe("/za-proekta#zadachi");
    expect(go("/vklyuchete-se/")).toBe("/za-proekta#zadachi");
    // the profile is a dialog: the home page with #profil opens it
    expect(go("/profil")).toBe("/#profil");
    expect(go("/vhod")).toBe("/#profil");
    expect(go("/vhod", "deleted=1")).toBe("/#profil");
    // the lawyers' own sign-in is a page and stays one
    expect(go("/za-yuristi/vhod")).toBeNull();
    expect(go("/profili")).toBeNull();
  });
  it("sends the open review form to the lawyers' page (27.12)", () => {
    expect(go("/pregled")).toBe("/za-yuristi");
    expect(go("/pregled/", "str=2")).toBe("/za-yuristi");
    expect(go("/pregled", "target=zki-chl-13a-al-2--r1")).toBe("/za-yuristi/proverka/zki-chl-13a-al-2--r1");
    expect(go("/pregled", "target=zpp%2Fchl-9")).toBe("/za-yuristi?akt=zpp");
    expect(go("/pregled", "target=zpp")).toBe("/za-yuristi?akt=zpp");
    expect(go("/pregled", "akt=zsv")).toBe("/za-yuristi?akt=zsv");
    expect(go("/pregled", "target=//evil.example")).toBe("/za-yuristi");
    expect(go("/pregled", "akt=../x")).toBe("/za-yuristi");
    expect(go("/forum/novi")).toBe("/forum?podredba=novi");
  });
  it("sends two views of coverage to the pages they moved to, the rest stay", () => {
    expect(go("/pokritie", "izgled=znamenateli")).toBe("/danni#broene");
    expect(go("/pokritie/", "izgled=umishleni&q=зздоговори")).toBe("/metodologia#umishleni");
    expect(go("/pokritie", "izgled=izvor")).toBeNull();
    expect(go("/pokritie", "izgled=toString")).toBeNull();
    expect(go("/pokritie")).toBeNull();
  });
  it("leaves other paths alone", () => {
    expect(go("/aktove")).toBeNull();
    expect(go("/labirinth")).toBeNull();
  });
});

describe("navigation marks the current section", () => {
  const acts = { href: "/aktove", also: ["/akt", "/komisii"] };
  it("by the path and the paths that belong to it", () => {
    expect(inSection("/aktove", acts)).toBe(true);
    expect(inSection("/akt/zzd/chl-45", acts)).toBe(true);
    expect(inSection("/komisii", acts)).toBe(true);
    expect(inSection("/aktovete", acts)).toBe(false);
    expect(inSection("/", acts)).toBe(false);
  });
});

describe("one canonical case for data URLs (docs/SEO.md)", () => {
  it("lowercases act and problem paths, nothing else", () => {
    expect(lowercaseRedirect("/akt/ZZD")).toBe("/akt/zzd");
    expect(lowercaseRedirect("/akt/Zzd/Chl-45")).toBe("/akt/zzd/chl-45");
    expect(lowercaseRedirect("/nahodka/APK-chl-1--r1")).toBe("/nahodka/apk-chl-1--r1");
    expect(lowercaseRedirect("/akt/zzd")).toBeNull();
    expect(lowercaseRedirect("/akt/zzd/%D0%B0")).toBeNull();
    expect(lowercaseRedirect("/Aktove")).toBeNull();
  });
});
