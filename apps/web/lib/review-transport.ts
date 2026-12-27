// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import "server-only";
import type { IssueDraft } from "./review";

export const REVIEW_REPO = process.env.GITHUB_REVIEW_REPO ?? "bobikenobi12/koigonapisa";

/** Files the public issue via the GitHub REST API. Throws on any non-2xx answer. */
export async function createGithubIssue(draft: IssueDraft, token: string): Promise<{ number: number; url: string }> {
  const res = await fetch(`https://api.github.com/repos/${REVIEW_REPO}/issues`, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json",
      "User-Agent": "koigonapisa-review",
    },
    body: JSON.stringify(draft),
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const json = (await res.json()) as { number: number; html_url: string };
  return { number: json.number, url: json.html_url };
}
