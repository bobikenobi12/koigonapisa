// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The event that says a client navigation has begun; `detail` is the address. */
export const GOING = "site:going";

/** Whether `url` is another page than the one at `here`: a place on the same page is there at once. */
export function leaves(url: string, here: string): boolean {
  const [a, b] = [new URL(url, here), new URL(here)];
  return a.origin !== b.origin || a.pathname !== b.pathname || a.search !== b.search;
}
