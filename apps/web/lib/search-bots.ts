// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { resolve, reverse } from "node:dns/promises";

/**
 * Is this address really the search engine its User-Agent names? Its name in DNS must be the engine's,
 * and that name must lead back to the address (the check Google, Bing and Apple describe). Asked only when
 * such a client is past the budget of the pages, so nobody else waits for DNS; each address once a day.
 */
const ENGINES: [RegExp, RegExp][] = [
  [/Googlebot|Google-InspectionTool/i, /\.(?:googlebot|google)\.com$/],
  [/bingbot/i, /\.search\.msn\.com$/],
  [/Applebot/i, /\.applebot\.apple\.com$/],
];
const DAY = 86_400_000;
const known = new Map<string, { until: number; yes: Promise<boolean> }>();

export interface Dns {
  reverse(address: string): Promise<string[]>;
  forward(name: string, v6: boolean): Promise<string[]>;
}
const system: Dns = { reverse, forward: (name, v6) => resolve(name, v6 ? "AAAA" : "A") as Promise<string[]> };

export async function verifiedSearchBot(userAgent: string | null, address: string, dns: Dns = system, now = Date.now()): Promise<boolean> {
  const domain = ENGINES.find(([ua]) => ua.test(userAgent ?? ""))?.[1];
  if (!domain) return false;
  const id = `${domain.source} ${address}`;
  const kept = known.get(id);
  if (kept && kept.until > now) return kept.yes;
  if (known.size > 10_000) known.clear();
  const yes = (async () => {
    try {
      const names = (await dns.reverse(address)).filter((n) => domain.test(n.toLowerCase()));
      for (const n of names) if ((await dns.forward(n, address.includes(":"))).includes(address)) return true;
    } catch {
      // no name: not the engine
    }
    return false;
  })();
  known.set(id, { until: now + DAY, yes });
  return yes;
}
