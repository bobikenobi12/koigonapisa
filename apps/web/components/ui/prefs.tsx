// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import { currentTheme, fullWords, setFullWords, setTheme } from "@/lib/ui/prefs";
import { Icon } from "./icon";

/** The choices live on <html>: both controls follow it wherever it was changed. */
function watch(done: () => void) {
  const o = new MutationObserver(done);
  o.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-words"] });
  return () => o.disconnect();
}

/** Light or dark. Shows the one it leads to; until a choice is made the system decides. */
export function ThemeButton({ words }: { /** With its name beside it, in the phone menu. */ words?: boolean }) {
  const t = useTranslations("ui.prefs");
  const dark = useSyncExternalStore(watch, () => currentTheme() === "dark", () => false);
  const label = t(dark ? "light" : "dark");
  return (
    <button type="button" data-js="" className={words ? "k-btn" : "k-icon-btn"} aria-label={label} title={words ? undefined : label} onClick={() => setTheme(dark ? "light" : "dark")}>
      <Icon name="moon" className="k-theme__moon" />
      <Icon name="sun" className="k-theme__sun" />
      {words ? <span>{label}</span> : null}
    </button>
  );
}

/**
 * „Без съкращения“: citations and names of acts in words on every page. The switch only changes an
 * attribute of <html>; both forms are already in the page (components/ui/cite.tsx Words).
 */
export function WordsSwitch() {
  const t = useTranslations("ui.prefs");
  const on = useSyncExternalStore(watch, fullWords, () => false);
  return (
    <button type="button" data-js="" role="switch" aria-checked={on} title={t("wordsHint")} className="k-switch k-switch--words" onClick={() => setFullWords(!on)}>
      <span aria-hidden="true" />
      <span>{t("words")}</span>
    </button>
  );
}
