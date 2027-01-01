// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { isValidElement, type ReactNode } from "react";
import { joined } from "@/lib/ui/cite-words";
import { cx } from "./cx";

/** The page's column. Every direct part of a page is a Wrap or a Band. */
export function Wrap({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("wrap", className)}>{children}</div>;
}

/** A full-width stripe of newsprint grey: tools (a timeline, filters) stand on it, never text to read. */
export function Band({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx("k-band py-7", className)}>
      <div className="wrap">{children}</div>
    </div>
  );
}

/** „чл. 5“ and „бр. 20“ in a heading stay on one line. */
const fixed = (x: ReactNode) => (typeof x === "string" ? joined(x) : x);
/** „ветеринарномедицинската“ is wider than the narrowest phone: a title with such a word is set smaller there. */
const longWord = (x: ReactNode): boolean =>
  typeof x === "string" ? /[\p{L}-]{20}/u.test(x) : isValidElement<{ full?: ReactNode }>(x) && longWord(x.props.full);

/** The head of a page: what it is, one line at most under it, then what can be done here. */
export function PageHead({ title, deck, trail, aside, children }: { title: ReactNode; deck?: ReactNode; trail?: ReactNode; /** Right of the title on wide screens: the date of the data, a mark. */ aside?: ReactNode; children?: ReactNode }) {
  return (
    <header className="pt-6 lg:pt-8">
      {trail ? <div className="mb-3">{trail}</div> : null}
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
        <div className="min-w-0">
          <h1 className={cx("max-w-[22em] text-display", longWord(title) && "max-[23rem]:text-[1.3125rem]")}>{fixed(title)}</h1>
          {deck ? <p className="mt-2.5 max-w-[46em] text-deck text-ink-2">{deck}</p> : null}
        </div>
        {aside ? <div className="text-small text-ink-2">{aside}</div> : null}
      </div>
      {children ? <div className="mt-5">{children}</div> : null}
    </header>
  );
}

/**
 * The head of a list. The filters stand right under the bar; under them, on one line, the name of the
 * list, small, how many rows there are (read aloud when it changes), what is chosen and at most one
 * link. No opening words: what the list needs explained stands under it, in small type.
 */
export function ListHead({ title, count, active, aside, as: Title = "h1", children }: { title: ReactNode; count?: ReactNode; /** <ActiveFilters>. */ active?: ReactNode; aside?: ReactNode; /** `p` only where the page has another h1 (/dizain). */ as?: "h1" | "p"; /** <FilterBar>, <TabLinks>. */ children?: ReactNode }) {
  return (
    <header data-testid="list-head" className="mb-3 grid grid-cols-1 gap-3 pt-4 lg:pt-5">
      {children}
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-2">
        <Title className="text-item font-serif">{title}</Title>
        {count ? <p aria-live="polite" className="text-small text-ink-2">{count}</p> : null}
        {active}
        {aside}
      </div>
    </header>
  );
}

/** A part of a page: a thick line, its name, at most one link to all of it. */
export function Section({ title, id, action, level = 2, className, children }: { title: ReactNode; id?: string; action?: ReactNode; level?: 2 | 3; className?: string; children: ReactNode }) {
  const H = level === 2 ? "h2" : "h3";
  return (
    <section aria-labelledby={id ? `${id}-h` : undefined} id={id} className={cx("mt-12", className)}>
      <div className="k-sec__head">
        <H id={id ? `${id}-h` : undefined} className="text-title">{fixed(title)}</H>
        {action}
      </div>
      {children}
    </section>
  );
}

/** `main`: text and a third beside it. `half`: two equal columns. One column below 1024 px. */
export function Columns({ split = "main", className, children }: { split?: "main" | "half"; className?: string; children: ReactNode }) {
  return <div className={cx("k-cols", `k-cols--${split}`, className)}>{children}</div>;
}

/** A list with thin lines between the rows. `testId="results"` on the list of a list page. */
export function Rows({ tight, ordered, testId, className, children }: { tight?: boolean; ordered?: boolean; testId?: string; className?: string; children: ReactNode }) {
  const L = ordered ? "ol" : "ul";
  return <L data-testid={testId} className={cx("k-rows", tight && "k-rows--tight", className)}>{children}</L>;
}

/** The small line under a row's name: marks, dates, the act. */
export function Meta({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("k-meta", className)}>{children}</div>;
}

/** The page's text about itself (method, project, rules): a comfortable measure, serif headings. */
export function Prose({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("max-w-[42em] space-y-4 [&_a]:underline [&_a]:decoration-line [&_a]:underline-offset-[0.18em] [&_a:hover]:text-blue [&_h2]:pt-6 [&_h2]:text-title [&_h3]:pt-3 [&_h3]:text-item [&_li+li]:mt-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5", className)}>{children}</div>;
}
