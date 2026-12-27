// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/field";
import { EmptyState } from "@/components/ui/states";
import { matches } from "@/lib/glossary/search";

/**
 * The search on /rechnik. The words are already on the page (server-rendered, `data-term`): typing
 * hides those that do not match and the groups left empty. `chips` is the list of groups, of no use
 * while searching.
 */
export function GlossarySearch({ chips, children }: { chips: ReactNode; children: ReactNode }) {
  const t = useTranslations("glossary");
  const [q, setQ] = useState("");
  const [found, setFound] = useState<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const on = q.trim() !== "";

  const search = useCallback((next: string) => {
    const any = next.trim() !== "";
    let n = 0;
    for (const g of list.current?.querySelectorAll<HTMLElement>("[data-group]") ?? []) {
      let here = 0;
      for (const e of g.querySelectorAll<HTMLElement>("[data-term]")) {
        const hit = !any || matches(e.dataset.term!, next);
        e.hidden = !hit;
        if (hit) here++;
      }
      g.hidden = here === 0;
      const count = g.querySelector<HTMLElement>("[data-count]");
      // „13“ beside the two words that were found would be wrong
      if (count) count.hidden = any;
      n += here;
    }
    setQ(next);
    setFound(any ? n : null);
  }, []);

  // a link to a word that the search has hidden shows it again
  useEffect(() => {
    const show = () => {
      let id = "";
      try {
        id = decodeURIComponent(window.location.hash.slice(1));
      } catch {
        return;
      }
      const el = id ? document.getElementById(id) : null;
      if (!el || !list.current?.contains(el)) return;
      search("");
      requestAnimationFrame(() => el.scrollIntoView());
    };
    window.addEventListener("hashchange", show);
    return () => window.removeEventListener("hashchange", show);
  }, [search]);

  return (
    <>
      <div className="max-w-[34rem]" role="search">
        <SearchInput label={t("search")} placeholder={t("placeholder")} name="duma" value={q} onChange={(e) => search(e.target.value)} />
      </div>
      <p role="status" className="mt-2 min-h-6 text-small text-ink-2">{found ? t("count", { count: found }) : ""}</p>
      {on ? null : chips}
      {on && found === 0 ? (
        <EmptyState
          title={t("empty", { q: q.trim() })}
          actions={
            <>
              <ButtonLink href={`/tarsene?q=${encodeURIComponent(q.trim())}`} icon="search">{t("searchLaws", { q: q.trim() })}</ButtonLink>
              <Button variant="quiet" onClick={() => search("")}>{t("clear")}</Button>
            </>
          }
        >
          {t("emptyText")}
        </EmptyState>
      ) : null}
      <div ref={list}>{children}</div>
    </>
  );
}
