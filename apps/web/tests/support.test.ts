// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, describe, expect, it, vi } from "vitest";
import { places } from "@/lib/nav";
import { githubSponsors, stripeLink, supportEnabled } from "@/lib/support";

describe("support links", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is hidden by default: no page, no link", () => {
    vi.stubEnv("SUPPORT_STRIPE_LINK", "");
    vi.stubEnv("SUPPORT_GITHUB_SPONSORS", "");
    expect(supportEnabled()).toBe(false);
    expect(places().map((p) => p.href)).not.toContain("/podkrepa");
  });

  it("shows with a Stripe Payment Link alone", () => {
    vi.stubEnv("SUPPORT_STRIPE_LINK", " https://buy.stripe.com/test_abc ");
    vi.stubEnv("SUPPORT_GITHUB_SPONSORS", "");
    expect(stripeLink()).toBe("https://buy.stripe.com/test_abc");
    expect(githubSponsors()).toBe(false);
    expect(supportEnabled()).toBe(true);
    expect(places().map((p) => p.href)).toContain("/podkrepa");
  });

  it("shows with GitHub Sponsors alone, only for exactly 1", () => {
    vi.stubEnv("SUPPORT_STRIPE_LINK", "");
    vi.stubEnv("SUPPORT_GITHUB_SPONSORS", "true");
    expect(supportEnabled()).toBe(false);
    vi.stubEnv("SUPPORT_GITHUB_SPONSORS", "1");
    expect(supportEnabled()).toBe(true);
  });

  it("ignores a link that is not an https Stripe one", () => {
    vi.stubEnv("SUPPORT_GITHUB_SPONSORS", "");
    for (const bad of ["http://buy.stripe.com/x", "https://evil.example/x", "https://buy.stripe.com.evil.example/x", "javascript:alert(1)", "not a url"]) {
      vi.stubEnv("SUPPORT_STRIPE_LINK", bad);
      expect(stripeLink()).toBeNull();
      expect(supportEnabled()).toBe(false);
    }
    vi.stubEnv("SUPPORT_STRIPE_LINK", "https://donate.stripe.com/abc");
    expect(stripeLink()).toBe("https://donate.stripe.com/abc");
  });

  it("keeps the card link hidden before SUPPORT_STRIPE_FROM, a day in Sofia time", () => {
    vi.stubEnv("SUPPORT_GITHUB_SPONSORS", "");
    vi.stubEnv("SUPPORT_STRIPE_LINK", "https://buy.stripe.com/abc");
    vi.stubEnv("SUPPORT_STRIPE_FROM", "2027-01-01");
    expect(stripeLink(new Date("2026-12-31T21:59:00Z"))).toBeNull(); // 23:59 in Sofia
    expect(stripeLink(new Date("2026-12-31T22:00:00Z"))).toBe("https://buy.stripe.com/abc"); // 00:00 on 1.1
    vi.stubEnv("SUPPORT_STRIPE_FROM", "not a date");
    expect(stripeLink(new Date("2026-06-01T00:00:00Z"))).toBe("https://buy.stripe.com/abc");
  });
});
