// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { BASE_URL, LOCAL } from "./env.ts";
import { forumThread } from "./people.ts";
import { collect, save } from "./site-data.ts";

/** Waits for the site (staging scales to zero), then picks the run's example data from its API. */
export default async function setup() {
  const deadline = Date.now() + 5 * 60_000;
  for (;;) {
    const ok = await fetch(`${BASE_URL}/robots.txt`, { signal: AbortSignal.timeout(30_000) }).then((r) => r.ok, () => false);
    if (ok) break;
    if (Date.now() > deadline) throw new Error(`no answer from ${BASE_URL}`);
    await new Promise((r) => setTimeout(r, 3000));
  }
  const d = await collect();
  save(d);
  if (LOCAL && d.features.forum) forumThread(d.probable[0]!.id);
  console.log(`site: ${BASE_URL}, data of ${d.asOf}; act ${d.act.slug}, provision ${d.provision.act}/${d.provision.slug} on ${d.provision.then.day}, features ${JSON.stringify(d.features)}`);
}
