// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { SearchInput } from "@/components/ui/field";
import { Icon } from "@/components/ui/icon";
import { RESULTS, filterPairs, type SearchFilters } from "./address";
import { SearchPanel, hasNews } from "./search-panel";
import { useSearchBox } from "./use-search-box";

/**
 * The large search field of the home page and of /tarsene (docs/SEARCH.md): a plain GET form that
 * works without JavaScript and, with it, shows results under the field as you type. ↑/↓ choose,
 * Enter opens the chosen one or the results page, Esc closes the list, then empties the field.
 */
export function HomeSearch({ label, placeholder, submit, initial, filters, autoFocus }: { label: string; placeholder: string; submit: string; /** What is searched on this page: in the field from the start. */ initial?: string; /** Kept for the next words. */ filters?: SearchFilters; autoFocus?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useSearchBox({ on: open, ...(initial ? { initial } : {}), ...(filters ? { filters } : {}) });
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = `${useId()}-list`;
  // on the way to the results the list has done its work
  if (box.going && open) setOpen(false);
  const showing = open && hasNews(box);
  const listed = showing && box.items.length > 0;

  return (
    <form
      ref={form}
      action={RESULTS}
      method="get"
      role="search"
      className="relative"
      onSubmit={(e) => {
        e.preventDefault();
        box.submit();
      }}
      onBlur={(e) => {
        if (!form.current?.contains(e.relatedTarget)) setOpen(false);
      }}
    >
      <SearchInput
        big
        ref={input}
        label={label}
        name="q"
        placeholder={placeholder}
        value={box.q}
        autoFocus={autoFocus}
        enterKeyHint="search"
        role="combobox"
        aria-expanded={listed}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={listed && box.active >= 0 ? `${listId}-${box.active}` : undefined}
        className="max-sm:!pr-1.5 max-sm:!pl-3.5"
        onChange={(e) => {
          box.setQ(e.target.value);
          setOpen(true);
        }}
        onPaste={(e) => {
          box.onPaste(e);
          if (e.defaultPrevented) setOpen(true);
        }}
        onFocus={() => {
          box.readRecent();
          // on the results page the answer is already under the field
          if (!box.q || box.q !== initial) setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            if (showing) setOpen(false);
            else box.setQ("");
          } else if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            box.openAt(e.key === "ArrowDown" ? "first" : "last");
            setOpen(true);
          } else box.onKeyDown(e);
        }}
      >
        <Button type="submit" variant="primary" state={box.going ? "pending" : "idle"} stateLabel={<span className="max-sm:sr-only">{box.t("searching")}</span>} className="max-sm:!px-3.5">
          <span className="max-sm:sr-only">{submit}</span>
          <Icon name="arrow" className="sm:hidden" />
        </Button>
      </SearchInput>
      {(filters ? filterPairs(filters) : []).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      {showing ? (
        <div className="absolute inset-x-0 top-full z-float mt-1.5 overflow-hidden rounded-md border border-ink bg-sheet shadow-float">
          <SearchPanel
            id={listId}
            label={label}
            box={box}
            refocus={() => input.current?.focus()}
            listClassName="max-h-[min(60vh,32rem)] overflow-y-auto overscroll-contain"
            foot={<p aria-hidden="true" className="border-t border-rule px-5 py-2 text-small text-ink-2 max-sm:hidden">{box.t("hint")}</p>}
          />
        </div>
      ) : null}
    </form>
  );
}
