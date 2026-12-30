// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { AlethiaLockup } from "@alethialabs/brand/lockup";
import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { REPO_URL } from "@/lib/format";
import { places } from "@/lib/nav";
import { supportInFooter } from "@/lib/support";
import { TextLink } from "./ui/link";

/**
 * The foot of every page: that this is not an official site (#99), the places that are not in the
 * bar in three groups, the licence, and who made it: the maker, then the partner's lockup.
 */
export async function SiteFooter() {
  await supportInFooter();
  const t = await getTranslations("footer");
  const nav = await getTranslations("nav");
  const m = await getTranslations("meta");
  const u = await getTranslations("ui.footer");
  const a = await getTranslations("account");
  const all = places();
  // the review queue is part of /za-yuristi; the forum is off at the launch and has links where it is on
  const placed = new Set(["review", "forum"]);
  const pick = (keys: string[]) =>
    all.filter((p) => keys.includes(p.key)).map((p) => {
      placed.add(p.key);
      return { href: p.href, label: nav(p.key) };
    });
  const groups = [
    { key: "read", links: pick(["acts", "problems", "committees", "coverage", "glossary"]) },
    { key: "use", links: [...pick(["check", "lawyers", "data"]), { href: "/danni#api", label: "API" }, { href: "/danni#mcp", label: "MCP" }] },
    { key: "about", links: [...pick(["about", "method", "support"]), { href: "/za-proekta#kontakt", label: t("contact") }] },
  ];
  // a place nobody sorted is still reachable
  groups[2]!.links.push(...all.filter((p) => !placed.has(p.key)).map((p) => ({ href: p.href, label: nav(p.key) })));
  return (
    <footer className="k-foot">
      <div className="wrap grid gap-7">
        <div className="grid grid-cols-2 gap-x-9 gap-y-7 sm:grid-cols-3 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="grid content-start gap-2 col-span-full lg:col-span-1">
            <p className="font-serif text-item">{m("tagline")}</p>
            <p role="note" className="max-w-[24em] text-ink-2">
              {m("notOfficial")} <TextLink href="https://dv.parliament.bg">{m("notOfficialSource")}</TextLink>
            </p>
            {/* the header's profile button is hidden then */}
            <noscript><p role="note" data-testid="nojs-note" className="text-ink-2">{a("nojs")}</p></noscript>
          </div>
          {groups.map((g) => (
            <nav key={g.key} aria-labelledby={`foot-${g.key}`}>
              <h2 id={`foot-${g.key}`}>{u(g.key)}</h2>
              <ul>
                {g.links.map((l) => (
                  <li key={l.href}><Link href={l.href}>{l.label}</Link></li>
                ))}
                {g.key === "about" ? <li><a href={REPO_URL} rel="noopener">{t("source")}</a></li> : null}
              </ul>
            </nav>
          ))}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-x-8 gap-y-3 border-t border-line pt-4 text-small text-ink-2">
          <p className="flex flex-wrap items-center gap-x-2.5">
            <span>{t("builtBy")}</span>
            <a href="https://alethialabs.io" className="text-ink" rel="noopener">
              <AlethiaLockup tag="labs" size={22} />
            </a>
          </p>
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <span>{t("license")}</span>
            <TextLink href="/usloviya">{t("terms")}</TextLink>
            <TextLink href="/poveritelnost">{t("privacy")}</TextLink>
          </p>
        </div>
      </div>
    </footer>
  );
}
