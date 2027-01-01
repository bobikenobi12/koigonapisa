// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { afterEach, describe, expect, it, vi } from "vitest";
import { lawyerConfigWarnings, teamReachable } from "@/lib/lawyer-config";

const channel = { LAWYER_SECRET: "x".repeat(40), GITHUB_REVIEW_TOKEN: "t" };
const mail = { SES_REGION: "eu-central-1", LAWYER_MAIL_FROM: "a@example.invalid", REVIEW_NOTIFY_TO: "team@example.invalid" };
const accounts = { ACCOUNTS_REPO: "o/r", ACCOUNTS_TOKEN: "t" };

afterEach(() => vi.unstubAllEnvs());

describe("what the lawyer channel needs (lib/lawyer-config.ts)", () => {
  it("reaches the team only with a sender, a region and an address; or in a dry run", () => {
    expect(teamReachable(mail)).toBe(true);
    for (const k of Object.keys(mail)) expect(teamReachable({ ...mail, [k]: undefined }), k).toBe(false);
    expect(teamReachable({ ...mail, REVIEW_NOTIFY_TO: " , " })).toBe(false);
    expect(teamReachable({ LAWYER_DRY_RUN: "/tmp/x", WEBAUTHN_ORIGIN: "http://localhost:3020" })).toBe(true);
    // on production a dry run would leave people's letters in a folder
    for (const o of [{}, { WEBAUTHN_ORIGIN: "https://koigonapisa.bg" }]) expect(teamReachable({ LAWYER_DRY_RUN: "/tmp/x", ...o })).toBe(false);
  });

  it("warns when the channel is on and the team or the store is missing, naming the settings", () => {
    expect(lawyerConfigWarnings({ ...channel, ...mail, ...accounts })).toEqual([]);
    const w = lawyerConfigWarnings({ ...channel, ...accounts });
    expect(w).toHaveLength(1);
    expect(w[0]).toMatch(/SES_REGION.*REVIEW_NOTIFY_TO/);
    expect(lawyerConfigWarnings({ ...channel, ...mail })[0]).toMatch(/ACCOUNTS_REPO/);
    // switched off on purpose (the page says so): nothing to warn about
    expect(lawyerConfigWarnings({})).toEqual([]);
  });

  it("the server says it when it starts, one JSON line each, with no secret in it", async () => {
    for (const k of ["LAWYER_DRY_RUN", "SES_REGION", "REVIEW_NOTIFY_TO", "ACCOUNTS_DIR", "ACCOUNTS_REPO"]) vi.stubEnv(k, "");
    vi.stubEnv("LAWYER_SECRET", "s3cret".repeat(8));
    vi.stubEnv("GITHUB_REVIEW_TOKEN", "t0ken");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    (await import("@/instrumentation")).register();
    const lines = warn.mock.calls.map((c) => JSON.parse(String(c[0])));
    warn.mockRestore();
    expect(lines.map((l) => l.event)).toEqual(["config-warning", "config-warning"]);
    expect(JSON.stringify(lines)).not.toMatch(/s3cret|t0ken/);
  });
});
