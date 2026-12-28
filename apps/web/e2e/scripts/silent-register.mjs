// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

// Loaded into the runner's server before it starts (scripts/serve.sh): the public registers a КЕП
// sign-in looks in never answer, so the lookup really times out (lib/lawyer-register.ts), and no
// test ever asks the real ones.
const SILENT = new Set(["bar-register.bg", "notary-chamber.bg"]);
const real = globalThis.fetch;
globalThis.fetch = function (input, init) {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
  if (!SILENT.has(url.host)) return real.call(this, input, init);
  const signal = init?.signal ?? input.signal;
  console.log(`e2e: ${url.host} asked, not answering`);
  return new Promise((_, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    signal?.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
};
