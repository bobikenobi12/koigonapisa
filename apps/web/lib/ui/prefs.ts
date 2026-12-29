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
/** The browser's own bar has the colour of the paper (globals.css --paper). */
const PAPER: Record<Theme, string> = { light: "#fafaf8", dark: "#121417" };

/**
 * Runs in <head>, before anything is drawn. Light until the reader chooses dark, whatever the system's
 * theme. It also makes the <meta name="theme-color">, for the server does not know the choice.
 */
export const PREFS_SCRIPT = `(function(){var h=document.documentElement,c=document.createElement("meta");c.name="theme-color";document.head.append(c);function g(k){try{return localStorage.getItem(k)}catch(e){return null}}function f(){var d=g("${THEME_KEY}")==="dark";h.dataset.theme=d?"dark":"light";c.content=d?"${PAPER.dark}":"${PAPER.light}"}f();addEventListener("storage",f);if(g("${WORDS_KEY}")==="full")h.dataset.words="full"})()`;

function store(key: string, value: string | undefined) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // storage is blocked: the choice holds until the page is left
  }
}

export const currentTheme = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

function show(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  let bar = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!bar) {
    bar = document.createElement("meta");
    bar.name = "theme-color";
    document.head.append(bar);
  }
  bar.content = PAPER[theme];
}

export function setTheme(theme: Theme) {
  show(theme);
  store(THEME_KEY, theme);
}

/** What PREFS_SCRIPT does, for a page React draws anew with its <html>: there the script does not run (components/keep-prefs.tsx). */
export function restorePrefs() {
  let theme: string | null = null;
  let words: string | null = null;
  try {
    theme = localStorage.getItem(THEME_KEY);
    words = localStorage.getItem(WORDS_KEY);
  } catch {
    return; // storage is blocked: what the page has now holds
  }
  show(theme === "dark" ? "dark" : "light");
  if (words === "full") document.documentElement.dataset.words = "full";
}

export const fullWords = (): boolean => document.documentElement.dataset.words === "full";

export function setFullWords(on: boolean) {
  if (on) document.documentElement.dataset.words = "full";
  else delete document.documentElement.dataset.words;
  store(WORDS_KEY, on ? "full" : undefined);
}
