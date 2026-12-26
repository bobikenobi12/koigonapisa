// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { places } from "@/lib/nav";
import { cardEnabled, githubSponsors, publishableKey, stripeKeys, supportEnabled } from "@/lib/support";

// Placeholders in the keys' shape; no real key is ever in this repository.
const SK = "sk_test_placeholder";
const PK = "pk_test_placeholder";

describe("support: what /podkrepa offers", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", "");
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "");
    vi.stubEnv("SUPPORT_STRIPE_FROM", "");
    vi.stubEnv("SUPPORT_GITHUB_SPONSORS", "");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("is hidden by default: no page, no link", () => {
    expect(supportEnabled()).toBe(false);
    expect(places().map((p) => p.href)).not.toContain("/podkrepa");
  });

  it("shows the card form only with both keys", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", SK);
    expect(cardEnabled()).toBe(false);
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", PK);
    expect(cardEnabled()).toBe(true);
    expect(publishableKey()).toBe(PK);
    expect(supportEnabled()).toBe(true);
    expect(places().map((p) => p.href)).toContain("/podkrepa");
  });

  it("takes a restricted secret key, refuses keys of different modes or the wrong kind", () => {
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", PK);
    vi.stubEnv("STRIPE_SECRET_KEY", "rk_test_placeholder");
    expect(stripeKeys()?.live).toBe(false);
    for (const [sk, pk] of [
      ["sk_live_placeholder", PK], // live secret with a test publishable key
      [PK, PK], // publishable key in the secret's place
      [SK, SK],
      ["sk_test_", PK],
      ["sk_test_bad key", PK],
    ]) {
      vi.stubEnv("STRIPE_SECRET_KEY", sk!);
      vi.stubEnv("STRIPE_PUBLISHABLE_KEY", pk!);
      expect(stripeKeys()).toBeNull();
      expect(publishableKey()).toBeNull();
    }
    vi.stubEnv("STRIPE_SECRET_KEY", " sk_live_placeholder ");
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", "pk_live_placeholder");
    expect(stripeKeys()?.live).toBe(true);
  });

  it("shows with GitHub Sponsors alone, only for exactly 1", () => {
    vi.stubEnv("SUPPORT_GITHUB_SPONSORS", "true");
    expect(supportEnabled()).toBe(false);
    vi.stubEnv("SUPPORT_GITHUB_SPONSORS", "1");
    expect(githubSponsors()).toBe(true);
    expect(supportEnabled()).toBe(true);
  });

  it("keeps the card form hidden before SUPPORT_STRIPE_FROM, a day in Sofia time", () => {
    vi.stubEnv("STRIPE_SECRET_KEY", SK);
    vi.stubEnv("STRIPE_PUBLISHABLE_KEY", PK);
    vi.stubEnv("SUPPORT_STRIPE_FROM", "2027-01-01");
    expect(cardEnabled(new Date("2026-12-31T21:59:00Z"))).toBe(false); // 23:59 in Sofia
    expect(publishableKey(new Date("2026-12-31T21:59:00Z"))).toBeNull();
    expect(cardEnabled(new Date("2026-12-31T22:00:00Z"))).toBe(true); // 00:00 on 1.1
    vi.stubEnv("SUPPORT_STRIPE_FROM", "not a date");
    expect(cardEnabled(new Date("2026-06-01T00:00:00Z"))).toBe(true);
  });
});
