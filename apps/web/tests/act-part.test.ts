// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { actDayRedirect, actDayRewrite } from "@/lib/act-day";
import { actPartRedirect, actPartRewrite, readerRedirect } from "@/lib/act-part";

const rewrite = (path: string, query = "") => {
  const q = new URLSearchParams(query);
  return actPartRewrite(path, q, actDayRewrite(path, q));
};

describe("a part of an act's text is a cached path", () => {
  it("rewrites ?chast= with and without a day", () => {
    expect(rewrite("/akt/zdvp", "chast=3")).toBe("/akt/zdvp/chast/3");
    expect(rewrite("/akt/zdvp", "chast=vsichki")).toBe("/akt/zdvp/chast/vsichki");
    expect(rewrite("/akt/zdvp", "den=2015-01-01&chast=3")).toBe("/akt/zdvp/den/2015-01-01/chast/3");
  });
  it("leaves the first part, what is not a number and other pages alone", () => {
    for (const q of ["", "chast=1", "chast=0", "chast=-2", "chast=abc", "chast=1e3", "chast=99999"]) expect(rewrite("/akt/zdvp", q), q).toBeNull();
    expect(rewrite("/akt/zdvp/chl-5", "chast=3")).toBeNull();
    expect(rewrite("/akt/zdvp.md", "chast=3")).toBeNull();
    expect(rewrite("/aktove", "chast=3")).toBeNull();
  });
  it("rewrites a page of an issue's changes", () => {
    expect(rewrite("/akt/zdvp/izmenenia/2025-64", "str=2")).toBe("/akt/zdvp/izmenenia/2025-64/str/2");
    expect(rewrite("/akt/zdvp/izmenenia/2025-64", "str=x")).toBeNull();
    expect(rewrite("/akt/zdvp/izmenenia/mezhdu", "str=2")).toBeNull();
    expect(rewrite("/akt/zdvp/izmenenia", "str=2")).toBeNull();
  });
  it("sends the internal paths, asked for directly, to the public address", () => {
    expect(actPartRedirect("/akt/zdvp/chast/3")).toBe("/akt/zdvp?chast=3");
    expect(actPartRedirect("/akt/zdvp/den/2015-01-01/chast/vsichki")).toBe("/akt/zdvp?den=2015-01-01&chast=vsichki");
    expect(actPartRedirect("/akt/zdvp/chast/x")).toBe("/akt/zdvp");
    expect(actPartRedirect("/akt/zdvp/izmenenia/2025-64/str/2")).toBe("/akt/zdvp/izmenenia/2025-64?str=2");
    expect(actPartRedirect("/akt/zdvp/den/2015-01-01")).toBeNull();
    expect(actDayRedirect("/akt/zdvp/den/2015-01-01")).toBe("/akt/zdvp?den=2015-01-01");
  });
});

describe("the old address of the text", () => {
  const to = (path: string, query = "") => readerRedirect(path, new URLSearchParams(query));
  it("leads to the act's page with its day and part, without an anchor of its own", () => {
    expect(to("/akt/gpk/tekst")).toBe("/akt/gpk");
    expect(to("/akt/gpk/tekst", "den=2015-01-01&chast=2")).toBe("/akt/gpk?den=2015-01-01&chast=2");
    expect(to("/akt/gpk/tekst", "chast=vsichki")).toBe("/akt/gpk?chast=vsichki");
    expect(to("/akt/gpk/tekst", "chast=1")).toBe("/akt/gpk");
    expect(to("/akt/gpk/chl-5")).toBeNull();
  });
});
