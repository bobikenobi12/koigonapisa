// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { documentInSearch } from "@/lib/search-guard";
import { decreeDraft } from "../check/decree-draft";
import { NO_FILTERS, searchHref, type SearchFilters } from "./address";
import { isNothing, optionsOf, type SearchOption } from "./options";
import { useGoing } from "./search-frame";
import { clearRecentSearches, recentSearches, rememberSearch, useInstantSearch, type Instant } from "./use-search";

/** next-intl's `t`, as far as the options need it. */
export type Say = (key: string, values?: Record<string, string | number>) => string;

export interface SearchBox extends Instant {
  q: string;
  setQ: (q: string) => void;
  items: SearchOption[];
  active: number;
  /** null: back to what the answer itself chooses. */
  setActive: (i: number | null) => void;
  /** An arrow opened the list: its first or last row is the chosen one, as soon as there is one. */
  openAt: (to: "first" | "last") => void;
  /** Choose an option: go to it, or put a recent search back into the field. */
  pick: (item: SearchOption) => void;
  /** Enter: the chosen option, else the results page. */
  submit: () => void;
  onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => void;
  onPaste: (e: ClipboardEvent<HTMLInputElement>) => void;
  /** A document was pasted or is being typed: nothing is sent, and the reader is shown where it belongs. */
  tooLong: boolean;
  /** The answer is in and has nothing: not even an act we lack or an issue to speak of. */
  nothing: boolean;
  /** Enter was pressed without a connection. */
  offline: boolean;
  /** The chosen page is on its way. */
  going: boolean;
  recent: string[];
  readRecent: () => void;
  clearRecent: () => void;
  t: Say;
}

/**
 * The state of a search field with results as you type: the options, the chosen one, the keyboard
 * (↑/↓ choose, Enter opens) and the recent searches. `places` adds the palette's pages for a query.
 * Nothing is chosen by itself unless the query clearly names one thing (the engine's `top`, or the
 * name of a page), so that Enter on words opens the results.
 */
export function useSearchBox({ initial = "", filters = NO_FILTERS, on = true, places }: { initial?: string; filters?: SearchFilters; /** The list is open: only then is anything asked. */ on?: boolean; places?: (q: string) => SearchOption[] } = {}): SearchBox {
  const t = useTranslations("nav.palette") as unknown as Say;
  const { pending: going, go: open } = useGoing();
  const [q, setQRaw] = useState(initial);
  const [seen, setSeen] = useState(initial);
  const [recent, setRecent] = useState<string[]>([]);
  const [pasted, setPasted] = useState(false);
  const [offline, setOffline] = useState(false);
  // the address changed (Back, a suggestion): the field follows it
  if (seen !== initial) {
    setSeen(initial);
    setQRaw(initial);
  }
  const typing = useMemo(() => documentInSearch(q), [q]);
  const tooLong = pasted || typing;
  const search = useInstantSearch(on && !typing ? q : "");
  const { result, fresh } = search;
  const typed = q.trim();
  const nothing = fresh && isNothing(result);

  const items = useMemo<SearchOption[]>(() => {
    if (typing) return [];
    if (!typed) return [...recent.map((r): SearchOption => ({ id: `r:${r}`, group: "recent", icon: "clock", title: r, fill: r })), ...(places?.("") ?? [])];
    const found = [...optionsOf(result, t), ...(places?.(typed) ?? [])];
    // „all results“ of nothing would be a promise
    if (nothing && !found.length) return [];
    return [...found, { id: "all", group: "all", icon: "search", title: t("text", { q: typed }), href: searchHref(typed, filters) }];
  }, [typed, typing, result, nothing, recent, places, filters, t]);

  // The reader's choice is a row and not a place in the list: it stays when the answer comes in around
  // it, and goes with other words. „first“ and „last“ are for a list that opens with an arrow, before
  // anybody knows what will be in it.
  const [moved, setMoved] = useState<{ typed: string; to: "first" | "last" | { id: string; i: number } } | null>(null);
  const place = typed ? items.findIndex((i) => i.group === "pages" && i.exact) : -1;
  const fallback = typed && fresh && result?.top ? 0 : place;
  const to = moved?.typed === typed ? moved.to : undefined;
  const chosen = to === "first" ? 0 : to === "last" ? items.length - 1 : to ? (items[to.i]?.id === to.id ? to.i : items.findIndex((i) => i.id === to.id)) : -1;
  // a closed list has no chosen row: Enter searches for the words
  const active = on ? Math.min(chosen >= 0 ? chosen : fallback, items.length - 1) : -1;
  const setActive = (i: number | null) => setMoved(i === null || !items[i] ? null : { typed, to: { id: items[i].id, i } });

  useEffect(() => {
    if (!offline) return;
    const back = () => setOffline(false);
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, [offline]);

  const go = (href: string) => {
    if (going || typing) return;
    if (!navigator.onLine) {
      setOffline(true);
      return;
    }
    rememberSearch(q);
    open(href);
  };

  const setQ = (v: string) => {
    setQRaw(v);
    setPasted(false);
    setOffline(false);
    if (documentInSearch(v)) decreeDraft.put(v);
  };

  const pick = (item: SearchOption) => {
    if (item.fill !== undefined) setQ(item.fill);
    else if (item.href) go(item.href);
  };

  const submit = () => {
    if (active >= 0 && items[active]) pick(items[active]);
    else if (typed) go(searchHref(q, filters));
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || !items.length) return;
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (e.key === "ArrowDown") setActive((active + 1) % items.length);
    else setActive(active <= 0 ? items.length - 1 : active - 1);
  };

  const onPaste = (e: ClipboardEvent<HTMLInputElement>) => {
    // before the browser joins the lines and cuts the text: a decree or a letter has names in it, so it must
    // not reach a request or an address. /proveri/np finds it in this tab's memory.
    const text = e.clipboardData.getData("text");
    if (!documentInSearch(text)) return;
    e.preventDefault();
    decreeDraft.put(text);
    setPasted(true);
  };

  return {
    ...search,
    q,
    setQ,
    items,
    active,
    setActive,
    openAt: (at) => setMoved({ typed, to: at }),
    pick,
    submit,
    onKeyDown,
    onPaste,
    tooLong,
    nothing,
    offline,
    going,
    recent,
    readRecent: () => setRecent(recentSearches()),
    clearRecent: () => {
      clearRecentSearches();
      setRecent([]);
    },
    t,
  };
}
