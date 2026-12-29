// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Crawlers that collect pages to train models or to resell them: asked to stay away in robots.txt
 * (app/robots.ts) and refused in proxy.ts when they come under their own name. This stops the ones
 * that are honest about it; one that calls itself a browser meets only the budgets of the pages.
 *
 * Not here: search engines, and the assistants that open one page because a person asked
 * (ChatGPT-User, Claude-User, OAI-SearchBot, Claude-SearchBot, DuckAssistBot …).
 */
export const TRAINING_CRAWLERS = ["GPTBot", "ClaudeBot", "anthropic-ai", "Claude-Web", "CCBot", "PerplexityBot", "Bytespider", "TikTokSpider", "Amazonbot", "meta-externalagent", "FacebookBot", "cohere-ai", "cohere-training-data-crawler", "AI2Bot", "Diffbot", "ImagesiftBot", "omgili", "Omgilibot", "Timpibot", "PanguBot", "DeepSeekBot", "img2dataset"] as const;

/** Names that only robots.txt knows: the pages are fetched by Googlebot and Applebot, which stay welcome. */
export const ROBOTS_ONLY = ["Google-Extended", "Applebot-Extended"] as const;

const NAMED = new RegExp(`(?:^|[^a-z0-9-])(?:${TRAINING_CRAWLERS.join("|")})(?![a-z0-9-])`, "i");
export const trainingCrawler = (userAgent: string | null) => NAMED.test(userAgent ?? "");

/** On every page: search may show it, models may not be trained on it. Understood by some crawlers only. */
export const X_ROBOTS_NO_TRAINING = "noai, noimageai";
