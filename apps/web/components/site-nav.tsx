// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { inSection, type NavItem } from "@/lib/nav";
import { Icon } from "./ui/icon";
import { ThemeButton, WordsSwitch } from "./ui/prefs";

/** The places in the bar, the present one underlined in ink. */
export function BarLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  return items.map((i) => (
    <Link key={i.href} href={i.href} aria-current={inSection(pathname, i) ? "page" : undefined}>
      {i.label}
    </Link>
  ));
}

/**
 * The menu below the desktop width: the places large, then the two switches, then the rest of the
 * footer. A <details>, so it opens without JavaScript; with it, it closes on a choice, on Esc, on a
 * click outside and when the focus leaves it.
 */
export function BarMenu({ label, primary, rest }: { label: string; primary: NavItem[]; rest: NavItem[] }) {
  const t = useTranslations("ui.nav");
  const pathname = usePathname();
  const ref = useRef<HTMLDetailsElement>(null);
  const close = () => {
    if (ref.current) ref.current.open = false;
  };
  useEffect(close, [pathname]);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    const away = (e: Event) => {
      if (d.open && !d.contains(e.target as Node)) d.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !d.open) return;
      d.open = false;
      d.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("focusin", away);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("focusin", away);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  const link = (i: NavItem) => (
    <li key={i.href}>
      <Link href={i.href} aria-current={inSection(pathname, i) ? "page" : undefined} onClick={close}>{i.label}</Link>
    </li>
  );
  return (
    <details ref={ref} className="k-menu lg:hidden">
      <summary className="k-icon-btn" aria-label={label} data-testid="menu-open">
        <Icon name="menu" />
        <Icon name="close" />
      </summary>
      <div className="k-menu__panel">
        <nav aria-label={label} className="wrap grid gap-5">
          <ul className="k-menu__main">{primary.map(link)}</ul>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <WordsSwitch />
            <ThemeButton words />
          </div>
          <ul className="k-menu__rest" aria-label={t("more")}>{rest.map(link)}</ul>
        </nav>
      </div>
    </details>
  );
}
