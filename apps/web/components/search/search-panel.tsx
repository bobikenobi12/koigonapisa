// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

"use client";

import { useEffect, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/error-state";
import { TextLink } from "@/components/ui/link";
import { Busy, SkeletonBlock } from "@/components/ui/states";
import { formatDate } from "@/lib/format";
import type { OptionGroup } from "./options";
import { OptionList } from "./search-options";
import type { SearchBox } from "./use-search-box";

/** Whether the panel has anything to say now; until then it stays closed. */
export const hasNews = (box: SearchBox) => Boolean(box.tooLong || box.offline || (box.q.trim() ? box.fresh || box.waiting || box.failure || box.result : box.recent.length));

/** One line above the rows: what the query was read as. */
function Reading({ box }: { box: SearchBox }) {
  const { t, result: r } = box;
  if (!r) return null;
  const text = r.understood
    ? `${t("understood", { q: r.understood })}${r.layout ? ` ${t("layout")}` : ""}`
    : r.day
      ? t("day", { day: formatDate(r.day, "bg") })
      : r.within
        ? t("within", { short: r.within.short })
        : r.also?.length && !r.alsoHits?.length
          ? t("also", { words: r.also.slice(0, 3).map((w) => `„${w}“`).join(", ") })
          : undefined;
  const said = [
    ...(text ? [text] : []),
    ...(r.outside ?? []).map((o) => t(o.reason === "held-back" ? "heldBack" : "outside", { title: o.title, short: o.short })),
    ...(r.issue && !r.issue.acts.length ? [t("issueNone", { number: r.issue.number, year: r.issue.year })] : []),
    ...(r.partial ? [t("partial")] : []),
  ];
  return said.length ? (
    <div className="grid gap-1 border-b border-rule bg-news px-4 py-2.5 text-small text-ink-2 sm:px-5">
      {said.map((s) => <p key={s}>{s}</p>)}
    </div>
  ) : null;
}

/**
 * What is under a search field, the same in the palette and on a page: how the query was read, the
 * rows, and every other state in words (waiting, slow, nothing, failed, too many, offline). Only the
 * rows are in the listbox; the buttons are beside it.
 */
export function SearchPanel({ id, label, box, pagesLabel, refocus, listClassName, foot }: { id: string; label: string; box: SearchBox; pagesLabel?: string; /** Gives the focus back to the field after a button here. */ refocus: () => void; listClassName?: string; foot?: ReactNode }) {
  const { t, result: r } = box;
  const typed = box.q.trim();
  const found = box.items.some((i) => i.group !== "all");
  const nothing = Boolean(typed && box.fresh && r && !found && !r.outside?.length && !r.issue);
  const also = r?.also?.[0] ?? "";
  const heading = (g: OptionGroup): string => {
    switch (g) {
      case "all":
      case "recent":
        return "";
      case "pages":
        return pagesLabel ?? "";
      case "jump":
        return t(r?.jump?.exact !== false ? "jump" : r.provisions.length ? "closest" : "noSuch");
      case "issue":
        return r?.issue ? t("issue", { number: r.issue.number, year: r.issue.year }) : "";
      case "also":
        return t("also", { words: `„${r?.alsoHits?.[0]?.via ?? also}“` });
      default:
        return t(g);
    }
  };

  useEffect(() => {
    if (box.active >= 0) document.getElementById(`${id}-${box.active}`)?.scrollIntoView({ block: "nearest" });
  }, [box.active, id]);

  return (
    <>
      {box.tooLong ? (
        <div role="status" className="border-b border-rule px-4 py-3 text-small sm:px-5">
          {t("tooLong")} <TextLink look="action" href="/proveri/np">{t("tooLongLink")}</TextLink>
        </div>
      ) : null}
      {typed ? <Reading box={box} /> : null}
      {!typed && box.recent.length ? (
        <div className="flex items-center justify-between gap-4 py-1 pr-2 pl-4 text-small text-ink-2 sm:pl-5">
          <p>{t("recent")}</p>
          <Button
            size="sm"
            variant="quiet"
            onClick={() => {
              box.clearRecent();
              refocus();
            }}
          >
            {t("clearRecent")}
          </Button>
        </div>
      ) : null}
      {box.waiting && !found ? <div className="border-b border-rule px-4 sm:px-5"><SkeletonBlock shape="rows" count={3} label={t("searching")} /></div> : null}
      {box.slow ? <p role="status" className="border-b border-rule px-4 py-2 text-small text-ink-2 sm:px-5">{t("slow")}</p> : null}
      {box.items.length ? (
        <Busy on={box.waiting && found}>
          <OptionList id={id} label={label} items={box.items} active={box.active} onPick={box.pick} onHover={box.setActive} heading={heading} {...(listClassName ? { className: listClassName } : {})} />
        </Busy>
      ) : null}
      {nothing ? (
        <p data-testid="empty-state" className="border-t border-rule px-4 py-3 sm:px-5">{t("empty", { q: typed })}</p>
      ) : null}
      {r?.suggestion && typed && box.fresh ? (
        <div className="border-t border-rule px-4 py-1.5 sm:px-5">
          <Button
            size="sm"
            onClick={() => {
              box.setQ(r.suggestion!);
              refocus();
            }}
          >
            {t("didYouMean", { q: r.suggestion })}
          </Button>
        </div>
      ) : null}
      {box.offline ? (
        <div className="p-2.5"><ErrorState inline reason="offline" /></div>
      ) : box.failure ? (
        <div className="p-2.5">
          <ErrorState
            key={box.q}
            inline
            {...box.failure}
            onRetry={() => {
              box.retry();
              refocus();
            }}
          />
        </div>
      ) : null}
      {foot}
      <p className="sr-only" aria-live="polite">{typed && box.fresh ? (nothing ? t("empty", { q: typed }) : t("count", { count: box.items.filter((i) => i.group !== "all").length })) : ""}</p>
    </>
  );
}
