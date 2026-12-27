# SEO

What search engines get from koigonapisa.bg, where it lives, and how to check it. All of it is in
data and metadata code, not in page markup, so a redesign keeps it.

## What is in place

| What | Where |
|---|---|
| Title, description, canonical, og:title/description/url/type/locale (`bg_BG`), og:image, `twitter:card` `summary_large_image` on every indexable page | `apps/web/lib/meta.ts` (`pageMeta`, `staticPageMeta`) |
| The site's name, „Кой го написа?“: the title template (`%s · Кой го написа?`), og:site_name, `WebSite.name` (with `koigonapisa.bg` as `alternateName`), the share cards. In sentences, citations and machine surfaces (feeds, llms.txt, API, MCP) the site stays `koigonapisa.bg`. | `messages/bg.json` → `meta.title`; `SITE_NAME`, `SITE_HOST` in `lib/meta.ts` |
| Static pages' search titles and descriptions, kept apart from the page copy | `apps/web/messages/bg.json` → `seo` |
| Share images (next/og, the site's tokens): the site card, each act (name and number of неработещи препратки), each problem (the one-sentence problem). An act's sub-pages (text, amendments, provisions) use the act's card. | `apps/web/lib/og-card.tsx`, `app/[locale]/**/opengraph-image.tsx` |
| JSON-LD: `WebSite` with `SearchAction` (→ `/tarsene?q=`) and the publisher `Person` (Борислав Борисов; Alethia Labs is a `contributor`, never the owner); `Legislation` per act (`legislationIdentifier`, `legislationDate`, `isBasedOn` → ДВ issues); `LegislationObject` per provision; `Claim` per problem; `BreadcrumbList` on act, provision and problem pages; `Dataset` on /danni (CC0, JSON, Markdown and OpenAPI distributions) | `apps/web/lib/jsonld.ts`, shape-checked in `apps/web/tests/jsonld.test.ts` |
| Sitemap index `/sitemap.xml` with parts: `/sitemap/pages.xml` (the pages without data in their path, answered at run time so that `/podkrepa` is there when it is switched on) and `/sitemap/<n>.xml` (40 000 URLs each): every act and its text, amendments and provisions, every problem. `lastmod` from the data (the act's check day, the ДВ issue's day, the provision's last text change, the problem's day). No redirected, removed or noindex URLs. | `apps/web/lib/sitemap.ts`, `apps/web/tests/sitemap.test.ts` |
| `robots.txt` allows everyone (AI crawlers included) and names the sitemap. Staging (`SITE_NOINDEX=1`) disallows everything and sends `X-Robots-Tag: noindex, nofollow` on every response. | `apps/web/app/robots.ts`, `apps/web/lib/noindex.ts`, `apps/web/proxy.ts` |
| One URL per page: no trailing slash (308), lowercase slugs (`/akt/ZZD` → 308 `/akt/zzd`), old English URLs `/en/*` → 308, merged pages (`/profil`, `/vhod`, `/prinos`, `/vklyuchete-se`, `/za-ai`, `/labirint`) → 308. Filters and days keep the canonical of the page they filter. | `apps/web/proxy.ts`, `apps/web/lib/redirects.ts`, `apps/web/lib/list-query.ts` |
| Noindex: search results, check answers, forms (`/pregled`, lawyer flows), the range diff, thank-you pages. Unknown pages are real 404s with noindex. | each page's `generateMetadata` |
| hreflang: none. The site is Bulgarian only (#100); `/en/*` redirects. Add `alternates.languages` in `pageMeta` if a second locale ever comes back. | |
| Performance: four font files preloaded (Latin and Cyrillic of Geist and Geist Mono), not six; pages are server-rendered with no blocking third-party scripts. | `apps/web/lib/fonts.ts` |

## How to verify

- **Lighthouse (mobile)** on the home page, an act, a problem, a provision, /aktove and /danni:
  every site PR runs `.github/workflows/lighthouse.yml` on a local production build (step summary:
  scores, LCP, CLS, TBT; JSON reports as the artifact). Against a deployed site:
  `gh workflow run lighthouse.yml -f url=https://koigonapisa.bg`. Staging loses the SEO audit
  „is crawlable“ on purpose (noindex). Never run Lighthouse or Chrome on a laptop.
- **Tags on a page**: `curl -s https://koigonapisa.bg/akt/zzd | grep -oE '<title>[^<]*|<meta (name|property)="(description|og:[a-z:]+|twitter:[a-z:]+)"[^>]*>|<link rel="canonical"[^>]*>'`
- **Structured data**: paste a URL into https://search.google.com/test/rich-results and
  https://validator.schema.org/.
- **Sitemap**: `curl -s https://koigonapisa.bg/sitemap.xml`, then a part; `pnpm --filter web test` checks
  uniqueness, canonical form and that no redirected page is listed.
- **Staging is hidden**: `curl -sI <staging>/ | grep -i x-robots-tag` → `noindex, nofollow`;
  `curl -s <staging>/robots.txt` → `Disallow: /`.

## The owner's one manual step

Done once, by Борислав, not by a script (it needs the Cloudflare and Google/Microsoft accounts):

1. **Google Search Console** → Add property → *Domain* → `koigonapisa.bg`. Copy the
   `google-site-verification=…` TXT value.
2. **Cloudflare** → koigonapisa.bg → DNS → Add record: type `TXT`, name `@`, content the value
   from step 1. Back in Search Console press *Verify* (DNS can take a few minutes).
3. Search Console → *Sitemaps* → submit `https://koigonapisa.bg/sitemap.xml`.
4. **Bing Webmaster Tools** → Add site → *Import from Google Search Console* (verifies and imports
   the sitemap in one go). Without the import: choose DNS verification, add the `TXT` record Bing
   gives (or its `CNAME`) in Cloudflare the same way, then *Sitemaps* → submit the same URL.
5. A few days later: Search Console → *Pages* for indexing errors, *Enhancements* for breadcrumbs
   and the dataset.

Never verify the staging host: it must stay out of every index.
