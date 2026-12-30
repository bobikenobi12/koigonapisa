// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { defineConfig, devices } from "@playwright/test";
import { BASE_URL, CI, LOCAL } from "./e2e/env.ts";

/**
 * Browser end-to-end tests (docs/TESTING.md). They run on GitHub Actions (.github/workflows/e2e.yml),
 * never on a laptop. E2E_BASE_URL names the site; without it, the one started on the runner.
 */
const desktop = { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } };
const BULGARIAN = { args: ["--lang=bg-BG"], env: { ...process.env, LANGUAGE: "bg", LANG: "bg_BG.UTF-8" } };
const mobile = { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } };

export default defineConfig({
  testDir: "./e2e/tests",
  outputDir: "./e2e/.out/results",
  snapshotPathTemplate: "e2e/baseline/{arg}{ext}",
  // the example data; the walk of a subscription on staging needs none (stripe-e2e.yml)
  globalSetup: process.env.E2E_NO_DATA ? undefined : "./e2e/global-setup.ts",
  fullyParallel: true,
  forbidOnly: CI,
  // One retry separates a flake from a failure; the report names both.
  retries: CI ? 1 : 0,
  // The site runs on the same four cores as the browsers. A deployed site is read gently.
  workers: LOCAL ? 3 : 2,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: CI ? [["blob", { outputDir: "e2e/.out/blob" }], ["github"], ["list"]] : [["list"]],
  use: {
    baseURL: BASE_URL,
    locale: "bg-BG",
    timezoneId: "Europe/Sofia",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    navigationTimeout: 45_000,
    contextOptions: { reducedMotion: "reduce" },
  },
  projects: [
    { name: "desktop", use: desktop, testIgnore: [/nojs\.spec/, /visual\.spec/, /shots\.spec/, /responsive\.spec/, /-sandbox\.spec/] },
    { name: "mobile", use: mobile, testMatch: [/smoke\.spec/, /a11y\.spec/, /design\.spec/, /responsive\.spec/, /keyboard\.spec/] },
    { name: "nojs", use: { ...desktop, javaScriptEnabled: false }, testMatch: [/nojs\.spec/] },
    // The browser itself in Bulgarian: `locale` alone leaves a date field as MM/DD/YYYY.
    { name: "visual", use: { ...desktop, launchOptions: BULGARIAN }, testMatch: [/visual\.spec/] },
    // preview.yml, never part of the suite
    { name: "shots", use: { ...desktop, launchOptions: BULGARIAN }, testMatch: [/shots\.spec/], retries: 1 },
    // stripe-e2e.yml, never part of the suite: Stripe's own fields and sandbox. No traces: they would keep the payments' secrets.
    // The windows hold the whole form, and the phone has one pixel per point: with more, Chromium misplaces clicks and pictures in frames of other sites.
    ...([["stripe-desktop", { ...desktop, viewport: { width: 1440, height: 1300 } }], ["stripe-phone", { ...mobile, viewport: { width: 390, height: 1500 }, deviceScaleFactor: 1 }]] as const).map(([name, use]) => ({ name, use: { ...use, trace: "off" as const, screenshot: "off" as const }, testMatch: [/stripe-live-sandbox\.spec/], timeout: 150_000 })),
    // stripe-e2e.yml too: the subscription, on Stripe's own pages.
    { name: "billing", use: { ...desktop, trace: "off" as const, screenshot: "off" as const, navigationTimeout: 90_000 }, testMatch: [/billing-sandbox\.spec/], timeout: 420_000, retries: 0 },
  ],
});
