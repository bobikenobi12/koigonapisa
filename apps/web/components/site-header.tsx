// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { places, type Place } from "@/lib/nav";
import { AccountMenu } from "./account/account-menu";
import { PaletteButton } from "./command-palette-button";
import { BarLinks, BarMenu } from "./site-nav";
import { SkipLink } from "./ui/a11y";
import { ThemeButton, WordsSwitch } from "./ui/prefs";

/** The name of the site, a question; the red mark is the editor's pencil. */
function Brand({ name }: { name: string }) {
  const text = name.replace(/\?$/, "");
  return (
    <Link href="/" className="k-brand">
      {text}
      {text !== name ? <b>?</b> : null}
    </Link>
  );
}

/**
 * The bar (docs/DESIGN.md „The shell“): the name, the four places, search (⌘K), „Без съкращения“,
 * the theme and the profile. Narrower: the places, the switch and the theme move into the menu.
 */
export async function SiteHeader() {
  const t = await getTranslations("nav");
  const u = await getTranslations("ui.nav");
  const item = (p: Place) => ({ href: p.href, label: t(p.key), also: p.also ?? [] });
  const primary = places((p) => Boolean(p.primary)).map(item);
  const rest = places((p) => !p.primary).map(item);
  const labels = {
    open: t("search"),
    placeholder: t("palette.placeholder"),
    acts: t("palette.acts"),
    pages: t("palette.pages"),
    // raw: the palette puts {q} and {id} in itself
    text: t.raw("palette.text") as string,
    finding: t.raw("palette.finding") as string,
    empty: t.raw("palette.empty") as string,
    loading: t("palette.loading"),
    hint: t("palette.hint"),
    close: t("palette.close"),
  };
  return (
    <header className="k-bar-top">
      <SkipLink>{t("skip")}</SkipLink>
      <div className="wrap k-bar-top__in">
        <Brand name={u("brand")} />
        <nav aria-label={t("label")} className="k-nav max-lg:hidden">
          <BarLinks items={primary} />
        </nav>
        <div className="ml-auto flex items-center gap-1 lg:gap-2">
          <PaletteButton places={[...primary, ...rest].map((p) => ({ href: p.href, label: p.label }))} labels={labels} />
          <span className="max-xl:hidden xl:ml-3"><WordsSwitch /></span>
          <span className="max-lg:hidden"><ThemeButton /></span>
          <AccountMenu />
          <BarMenu label={t("menu")} primary={primary} rest={rest} />
        </div>
      </div>
    </header>
  );
}
