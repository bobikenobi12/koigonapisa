// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { LOCAL } from "./env.ts";
import type { SiteData } from "./site-data.ts";

/**
 * Every public page (docs/DATA-CONTRACT.md „Page inventory“), with parameters taken from the site's
 * API at run time (site-data.ts). A new page needs an entry here: routes.spec.ts compares the list
 * with app/[locale].
 */
export interface Route {
  /** Names the route in test ids: `smoke/<id>`, `a11y/<id>` … */
  id: string;
  /** The page file it is drawn by, under app/[locale] ("" = home). */
  page: string;
  path: (d: SiteData) => string;
  /** Expected status; 200 unless said otherwise. */
  status?: number;
  /** The canonical path of an indexable page; "noindex" for one that must stay out of search. */
  canonical: ((d: SiteData) => string) | "noindex";
  /** A page that only exists when switched on, or when the data has an example. */
  when?: (d: SiteData) => boolean;
  /** Thousands of nodes: longer timeouts, clipped screenshots. */
  heavy?: boolean;
}

const q = encodeURIComponent;
const same = (path: string) => ({ path: () => path, canonical: () => path });
const NONE = "нямаматакъв";
/** The budget committee of the 52nd assembly: the one with the most problems. */
export const COMMITTEE = "3793";

/** Words of the law that every version of the corpus has. */
export const WORDS = "наказателно постановление";
export const TYPO = "наказателно постановлние";

export const citation = (d: SiteData) => `${d.provision.label} ${d.provision.short}`;

/** „ДВ, бр. 64 от 2025 г.“ for an issue that changed the example act. */
export const issueQuery = (d: SiteData) => {
  const [year, number] = d.issue.split("-");
  return `ДВ, бр. ${number} от ${year} г.`;
};

export const ROUTES: Route[] = [
  { id: "home", page: "", ...same("/") },
  { id: "acts", page: "aktove", ...same("/aktove") },
  { id: "acts-page-2", page: "aktove", path: () => "/aktove?vid=kurirani,avtomatichni&str=2", canonical: () => "/aktove" },
  { id: "acts-filtered", page: "aktove", path: () => "/aktove?problemi=veroyatno,za-proverka&vid=kurirani&ot=1990&do=2010", canonical: () => "/aktove" },
  { id: "acts-sorted", page: "aktove", path: () => "/aktove?podredba=references&red=desc", canonical: () => "/aktove" },
  { id: "acts-empty", page: "aktove", path: () => `/aktove?q=${q(NONE)}`, canonical: () => "/aktove" },
  { id: "act", page: "akt/[slug]", path: (d) => `/akt/${d.act.slug}`, canonical: (d) => `/akt/${d.act.slug}` },
  { id: "act-automatic", page: "akt/[slug]", path: (d) => `/akt/${d.automatic}`, canonical: (d) => `/akt/${d.automatic}` },
  { id: "act-largest", page: "akt/[slug]", path: (d) => `/akt/${d.largest}`, canonical: (d) => `/akt/${d.largest}`, heavy: true },
  { id: "act-day", page: "akt/[slug]", path: (d) => `/akt/${d.act.slug}?den=${d.actDay}`, canonical: (d) => `/akt/${d.act.slug}` },
  { id: "provision", page: "akt/[slug]/[...path]", path: (d) => `/akt/${d.provision.act}/${d.provision.slug}`, canonical: (d) => `/akt/${d.provision.act}/${d.provision.slug}` },
  { id: "provision-day", page: "akt/[slug]/[...path]", path: (d) => `/akt/${d.provision.act}/${d.provision.slug}?den=${d.provision.then.day}`, canonical: (d) => `/akt/${d.provision.act}/${d.provision.slug}` },
  { id: "act-part", page: "akt/[slug]", path: (d) => `/akt/${d.largest}?chast=2`, canonical: (d) => `/akt/${d.largest}`, heavy: true },
  { id: "act-whole", page: "akt/[slug]", path: (d) => `/akt/${d.act.slug}?den=${d.actDay}&chast=vsichki`, canonical: (d) => `/akt/${d.act.slug}`, heavy: true },
  { id: "changes", page: "akt/[slug]/izmenenia", path: (d) => `/akt/${d.act.slug}/izmenenia`, canonical: (d) => `/akt/${d.act.slug}/izmenenia` },
  { id: "changes-issue", page: "akt/[slug]/izmenenia/[issue]", path: (d) => `/akt/${d.act.slug}/izmenenia/${d.issue}`, canonical: (d) => `/akt/${d.act.slug}/izmenenia/${d.issue}` },
  { id: "changes-between", page: "akt/[slug]/izmenenia/mezhdu", path: (d) => `/akt/${d.act.slug}/izmenenia/mezhdu?ot=${d.actDay}&do=${d.asOf}`, canonical: "noindex", heavy: true },
  { id: "problems", page: "problemi", ...same("/problemi") },
  { id: "problems-page-2", page: "problemi", ...same("/problemi?str=2") },
  { id: "problems-filtered", page: "problemi", path: (d) => `/problemi?akt=${d.act.slug}&problemi=veroyatno,za-proverka&podredba=stari`, canonical: () => "/problemi" },
  { id: "problems-empty", page: "problemi", path: () => "/problemi?ot=1880&do=1881", canonical: () => "/problemi" },
  { id: "problem", page: "nahodka/[id]", path: (d) => `/nahodka/${d.probable[0]!.id}`, canonical: (d) => `/nahodka/${d.probable[0]!.id}` },
  { id: "problem-signal", page: "nahodka/[id]", path: (d) => `/nahodka/${d.signal[0]!.id}`, canonical: (d) => `/nahodka/${d.signal[0]!.id}`, when: (d) => d.signal.length > 0 },
  { id: "problem-proven", page: "nahodka/[id]", path: (d) => `/nahodka/${d.proven[0]!.id}`, canonical: (d) => `/nahodka/${d.proven[0]!.id}`, when: (d) => d.proven.length > 0 },
  { id: "search", page: "tarsene", path: () => "/tarsene", canonical: "noindex" },
  { id: "search-words", page: "tarsene", path: () => `/tarsene?q=${q(WORDS)}`, canonical: "noindex" },
  { id: "search-page-2", page: "tarsene", path: () => `/tarsene?q=${q(WORDS)}&page=2`, canonical: "noindex" },
  { id: "search-typo", page: "tarsene", path: () => `/tarsene?q=${q(TYPO)}`, canonical: "noindex" },
  { id: "search-empty", page: "tarsene", path: () => `/tarsene?q=${q("ксилофонщъх")}`, canonical: "noindex" },
  { id: "search-closest", page: "tarsene", path: (d) => `/tarsene?q=${q(`чл. 99999 ${d.provision.short}`)}`, canonical: "noindex" },
  { id: "search-issue", page: "tarsene", path: (d) => `/tarsene?q=${q(issueQuery(d))}`, canonical: "noindex" },
  { id: "search-filtered", page: "tarsene", path: () => `/tarsene?q=${q(WORDS)}&kind=zakon&status=in-force`, canonical: "noindex" },
  { id: "search-day", page: "tarsene", path: () => `/tarsene?q=${q(WORDS)}&den=2015-01-01`, canonical: "noindex" },
  { id: "check", page: "proveri", ...same("/proveri") },
  { id: "check-answer", page: "proveri", path: (d) => `/proveri?q=${q(citation(d))}&den=${d.provision.then.day}`, canonical: "noindex" },
  { id: "check-unparsed", page: "proveri", path: () => `/proveri?q=${q("няма препратка тук")}`, canonical: "noindex" },
  { id: "decree", page: "proveri/np", ...same("/proveri/np") },
  { id: "document-report", page: "proveri/doklad", path: () => "/proveri/doklad", canonical: "noindex" },
  { id: "addins", page: "dobavki", ...same("/dobavki") },
  { id: "decree-report", page: "proveri/np/doklad", path: () => "/proveri/np/doklad", canonical: "noindex" },
  { id: "committees", page: "komisii", ...same("/komisii") },
  { id: "committees-one", page: "komisii", path: () => `/komisii?komisia=${COMMITTEE}`, canonical: () => "/komisii" },
  { id: "committees-filtered", page: "komisii", path: () => `/komisii?komisia=${COMMITTEE}&problemi=veroyatno&ot=2015`, canonical: () => "/komisii" },
  { id: "coverage", page: "pokritie", ...same("/pokritie") },
  { id: "coverage-held", page: "pokritie", path: () => "/pokritie?vid=zadarzhani", canonical: () => "/pokritie" },
  { id: "coverage-empty", page: "pokritie", path: () => `/pokritie?q=${q(NONE)}`, canonical: () => "/pokritie" },
  { id: "method", page: "metodologia", ...same("/metodologia") },
  { id: "data", page: "danni", ...same("/danni") },
  { id: "glossary", page: "rechnik", ...same("/rechnik") },
  { id: "about", page: "za-proekta", ...same("/za-proekta") },
  { id: "terms", page: "usloviya", ...same("/usloviya") },
  { id: "privacy", page: "poveritelnost", ...same("/poveritelnost") },
  { id: "lawyers", page: "za-yuristi", ...same("/za-yuristi") },
  { id: "lawyers-act", page: "za-yuristi", path: (d) => `/za-yuristi?akt=${d.act.slug}`, canonical: () => "/za-yuristi" },
  { id: "lawyers-done", page: "za-yuristi", path: () => "/za-yuristi?gotovo=1", canonical: () => "/za-yuristi" },
  { id: "lawyers-verify", page: "za-yuristi/proverka/[id]", path: (d) => `/za-yuristi/proverka/${d.probable[0]!.id}`, canonical: "noindex" },
  { id: "sign-in", page: "vlizane", path: () => "/vlizane", canonical: "noindex" },
  { id: "sign-up", page: "vlizane", path: () => "/vlizane?vid=nov", canonical: "noindex" },
  { id: "new-password", page: "vlizane", path: () => "/vlizane?vid=parola", canonical: "noindex" },
  { id: "connect", page: "svurzhi", path: () => "/svurzhi", canonical: "noindex" },
  { id: "connect-old", page: "svurzhi", path: () => "/svurzhi?code=AAAA-AAAA", canonical: "noindex" },
  { id: "style-guide", page: "dizain", path: () => "/dizain", canonical: "noindex", heavy: true },
  { id: "lawyers-outcome", page: "za-yuristi/vhod", path: () => "/za-yuristi/vhod?e=expired", canonical: "noindex" },
  { id: "lawyers-approve", page: "za-yuristi/odobri", path: () => "/za-yuristi/odobri", canonical: "noindex" },
  { id: "forum", page: "forum", ...same("/forum"), when: (d) => d.features.forum },
  { id: "forum-new", page: "forum", path: () => "/forum?podredba=novi", canonical: () => "/forum", when: (d) => d.features.forum },
  { id: "forum-problem", page: "forum/problem/[...id]", path: (d) => `/forum/problem/${d.probable[0]!.id}`, canonical: "noindex", when: (d) => d.features.forum },
  { id: "support", page: "podkrepa", ...same("/podkrepa"), when: (d) => d.features.support },
  // a payment Stripe does not tell about; only on the runner: with real keys there is no such payment
  { id: "support-return", page: "podkrepa/blagodarim", path: () => "/podkrepa/blagodarim?payment_intent=pi_e2e&payment_intent_client_secret=pi_e2e_secret_e2e", canonical: "noindex", when: (d) => LOCAL && d.features.support },
  { id: "support-stop-expired", page: "podkrepa/sprete", path: () => "/podkrepa/sprete?t=star", canonical: "noindex", when: (d) => d.features.stop },
  { id: "support-stop", page: "podkrepa/sprete", path: () => "/podkrepa/sprete", canonical: "noindex", when: (d) => d.features.stop },
  { id: "not-found", page: "[...rest]", path: () => "/nyama-takava-stranitsa", status: 404, canonical: "noindex" },
];

/** Pages without an entry above, and why. */
export const NOT_LISTED: Record<string, string> = {
  "akt/[slug]/den/[day]": "internal: `?den=` is rewritten to it, asked for directly it redirects",
  "akt/[slug]/den/[day]/[...path]": "internal, as above",
  "akt/[slug]/chast/[part]": "internal: `?chast=` is rewritten to it",
  "akt/[slug]/den/[day]/chast/[part]": "internal, as above",
  "akt/[slug]/izmenenia/[issue]/str/[page]": "internal: `?str=` is rewritten to it",
  dostup: "signed out it goes to /vlizane: surfaces.ts, access.spec.ts",
  sledeni: "needs a reader who may follow: surfaces.ts, watch.spec.ts",
  "forum/novo": "needs a signed-in reader: surfaces.ts, accounts.spec.ts",
  "forum/t/[id]": "needs a thread: surfaces.ts, accounts.spec.ts",
};

/** Addresses that must answer 404 with the designed page. */
export const MISSING: { id: string; path: (d: SiteData) => string; when?: (d: SiteData) => boolean }[] = [
  { id: "page", path: () => "/nyama-takava-stranitsa" },
  { id: "page-deep", path: () => "/nyama/takava/stranitsa" },
  { id: "act", path: () => "/akt/nyama-takav-akt" },
  { id: "act-part", path: () => "/akt/nyama-takav-akt?chast=2" },
  { id: "act-day", path: (d) => `/akt/nyama-takav-akt?den=${d.asOf}` },
  { id: "provision", path: (d) => `/akt/${d.act.slug}/chl-99999` },
  { id: "provision-day", path: (d) => `/akt/${d.act.slug}/chl-99999?den=${d.asOf}` },
  { id: "changes-act", path: () => "/akt/nyama-takav-akt/izmenenia" },
  { id: "changes-issue", path: (d) => `/akt/${d.act.slug}/izmenenia/1800-1` },
  { id: "changes-issue-malformed", path: (d) => `/akt/${d.act.slug}/izmenenia/nyama` },
  { id: "problem", path: () => "/nahodka/nyama-takav-problem--r1" },
  { id: "problem-gone", path: (d) => `/nahodka/${d.act.slug}-chl-99999--r1` },
  { id: "lawyers-verify", path: () => "/za-yuristi/proverka/nyama-takav-problem--r1" },
  { id: "forum-thread", path: () => "/forum/t/nyama", when: (d) => d.features.forum },
  { id: "forum-problem", path: () => "/forum/problem/nyama-takav-problem--r1", when: (d) => d.features.forum },
];

/** Old addresses (docs/SEO.md „One URL per page“): each answers 308 to the page that took over. */
export const REDIRECTS: { id: string; from: (d: SiteData) => string; to: (d: SiteData) => string; status?: number; when?: (d: SiteData) => boolean }[] = [
  { id: "prinos", from: () => "/prinos", to: () => "/za-proekta#zadachi" },
  { id: "vklyuchete-se", from: () => "/vklyuchete-se", to: () => "/za-proekta#zadachi" },
  { id: "za-ai", from: () => "/za-ai", to: () => "/danni#ai" },
  { id: "popravki", from: () => "/popravki", to: () => "/metodologia#popravki" },
  // nobody to thank: the address was opened by hand
  { id: "support-thanks-claimed", from: () => "/podkrepa/blagodarim?redirect_status=succeeded", to: () => "/podkrepa", status: 307, when: (d) => d.features.support },
  { id: "support-thanks-bare", from: () => "/podkrepa/blagodarim", to: () => "/podkrepa", status: 307, when: (d) => d.features.support },
  { id: "profil", from: () => "/profil", to: () => "/#profil" },
  // whoever may not follow is led to the page about access
  { id: "access-app-code", from: () => "/dostup?code=AAAA-AAAA", to: () => "/svurzhi?code=AAAA-AAAA", status: 307 },
  { id: "followed-signed-out", from: () => "/sledeni", to: () => "/dostup", status: 307 },
  { id: "vhod", from: () => "/vhod", to: () => "/#profil" },
  { id: "pregled", from: () => "/pregled", to: () => "/za-yuristi" },
  { id: "pregled-problem", from: (d) => `/pregled?target=${d.probable[0]!.id}`, to: (d) => `/za-yuristi/proverka/${d.probable[0]!.id}` },
  { id: "pregled-act", from: (d) => `/pregled?akt=${d.act.slug}`, to: (d) => `/za-yuristi?akt=${d.act.slug}` },
  { id: "pregled-provision", from: (d) => `/pregled?target=${d.provision.act}/${d.provision.slug}`, to: (d) => `/za-yuristi?akt=${d.provision.act}` },
  { id: "forum-novi", from: () => "/forum/novi", to: () => "/forum?podredba=novi", when: (d) => d.features.forum },
  { id: "labirint", from: () => "/labirint", to: () => "/aktove" },
  { id: "labirint-act", from: (d) => `/labirint?from=${d.act.slug}`, to: (d) => `/akt/${d.act.slug}` },
  { id: "labirint-provision-day", from: (d) => `/labirint?from=${d.provision.act}/${d.provision.slug}&den=${d.provision.then.day}`, to: (d) => `/akt/${d.provision.act}/${d.provision.slug}?den=${d.provision.then.day}` },
  { id: "labirint-problem", from: (d) => `/labirint?from=${d.probable[0]!.id}`, to: (d) => `/nahodka/${d.probable[0]!.id}` },
  { id: "coverage-figures", from: () => "/pokritie?izgled=znamenateli", to: () => "/danni#broene" },
  { id: "coverage-deliberate", from: () => "/pokritie?izgled=umishleni", to: () => "/metodologia#umishleni" },
  { id: "english-home", from: () => "/en", to: () => "/" },
  { id: "english-act", from: (d) => `/en/akt/${d.act.slug}`, to: (d) => `/akt/${d.act.slug}` },
  { id: "uppercase", from: (d) => `/akt/${d.act.slug.toUpperCase()}`, to: (d) => `/akt/${d.act.slug}` },
  { id: "trailing-slash", from: () => "/aktove/", to: () => "/aktove" },
  { id: "day-route", from: (d) => `/akt/${d.act.slug}/den/${d.actDay}`, to: (d) => `/akt/${d.act.slug}?den=${d.actDay}` },
  { id: "act-text", from: (d) => `/akt/${d.act.slug}/tekst`, to: (d) => `/akt/${d.act.slug}` },
  { id: "act-text-day", from: (d) => `/akt/${d.act.slug}/tekst?den=${d.actDay}&chast=vsichki`, to: (d) => `/akt/${d.act.slug}?den=${d.actDay}&chast=vsichki` },
  { id: "part-route", from: (d) => `/akt/${d.act.slug}/chast/2`, to: (d) => `/akt/${d.act.slug}?chast=2` },
  { id: "former-act", from: (d) => `/akt/${d.former![0]}`, to: (d) => `/akt/${d.former![1]}`, when: (d) => d.former !== null },
  { id: "former-act-json", from: (d) => `/api/v1/acts/${d.former![0]}.json`, to: (d) => `/api/v1/acts/${d.former![1]}.json`, when: (d) => d.former !== null },
  // the search answers an exact citation with the provision itself
  { id: "search-citation", from: (d) => `/tarsene?q=${q(citation(d))}`, to: (d) => `/akt/${d.provision.act}/${d.provision.slug}`, status: 307 },
  { id: "forum-post-signed-out", from: () => "/forum/novo", to: () => "/forum#profil", status: 307, when: (d) => d.features.forum },
];
