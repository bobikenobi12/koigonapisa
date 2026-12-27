// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect } from "react";

/**
 * One rule: a fragment equal to `hash` (with `value`), or starting with it (the rest is the value),
 * becomes `?param=value`.
 */
export interface HashRule {
  hash: string;
  param: string;
  value?: string;
}

/** The query a fragment stands for under the rules, or null. Pure, for the tests. */
export function hashQuery(fragment: string, rules: HashRule[]): Record<string, string> | null {
  for (const r of rules) {
    if (r.value !== undefined ? fragment === r.hash : fragment.startsWith(r.hash) && fragment.length > r.hash.length) {
      return { [r.param]: r.value ?? fragment.slice(r.hash.length) };
    }
  }
  return null;
}

/** The fragment as text; a malformed escape (`#%`) is no fragment of ours. */
function fragment(): string {
  try {
    return decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return "";
  }
}

/**
 * Old links to a section of a page (`/komisii#k-<id>`, `/pokritie#deliberate`) now name a filter or a
 * page of their own. A fragment never reaches the server, so the browser asks again, for real: the
 * address may answer with a redirect to another page's section (docs/DESIGN.md „Redirects“).
 */
export function HashToQuery({ rules, path }: { rules: HashRule[]; path: string }) {
  useEffect(() => {
    const q = hashQuery(fragment(), rules);
    if (q && !window.location.search) window.location.replace(`${path}?${new URLSearchParams(q)}`);
  }, [rules, path]);
  return null;
}
