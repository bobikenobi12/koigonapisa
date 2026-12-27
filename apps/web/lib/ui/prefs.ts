// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The two choices a reader keeps: the theme and „Без съкращения“. They live in the browser
 * (localStorage), never in a cookie or in the address: every page is one cached copy for all, and
 * the choice is put on <html> before the first paint by PREFS_SCRIPT.
 */
export type Theme = "light" | "dark";
export const THEME_KEY = "theme";
export const WORDS_KEY = "words";
const DARK = "(prefers-color-scheme: dark)";

/** Runs in <head>, before anything is drawn. Without a stored choice the system decides, also when it changes. */
export const PREFS_SCRIPT = `(function(){var h=document.documentElement,m=matchMedia("${DARK}");function g(k){try{return localStorage.getItem(k)}catch(e){return null}}function f(){var t=g("${THEME_KEY}");h.dataset.theme=t==="light"||t==="dark"?t:m.matches?"dark":"light"}f();m.addEventListener("change",f);addEventListener("storage",f);if(g("${WORDS_KEY}")==="full")h.dataset.words="full"})()`;

function store(key: string, value: string | undefined) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // storage is blocked: the choice holds until the page is left
  }
}

export const currentTheme = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

/** A choice equal to the system's is not kept, so the site goes on following the system. */
export function setTheme(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  store(THEME_KEY, matchMedia(DARK).matches === (theme === "dark") ? undefined : theme);
}

export const fullWords = (): boolean => document.documentElement.dataset.words === "full";

export function setFullWords(on: boolean) {
  if (on) document.documentElement.dataset.words = "full";
  else delete document.documentElement.dataset.words;
  store(WORDS_KEY, on ? "full" : undefined);
}
