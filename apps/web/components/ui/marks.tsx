// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Tier } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { textBlocks } from "@/lib/legal/text-table";
import { joined } from "@/lib/ui/cite-words";
import { toneOf, type UiState } from "@/lib/ui/state";
import { cx } from "./cx";
import { Icon } from "./icon";
import { LawText } from "./law-text";

/** How sure we are: a diamond (full, half, dotted) and the word. Never a colour, never without the word. */
export function TierMark({ tier, className }: { tier: Tier; className?: string }) {
  const t = useTranslations("tier");
  return (
    <span className={cx("k-tier", className)}>
      <Icon name={`t-${tier}`} />
      <span>{t(tier)}</span>
    </span>
  );
}

/** What the text or the reference is on the day: a circle and the word. `children` replaces the word („отменен“ for an act). */
export function StateMark({ state, children, className }: { state: UiState; children?: ReactNode; className?: string }) {
  const t = useTranslations("ui.state");
  return (
    <span className={cx("k-state", className)} data-tone={toneOf(state)}>
      <Icon name={`s-${state}`} />
      <span>{children ?? t(state)}</span>
    </span>
  );
}

/** A small fact beside a name: the kind of an act, a number. */
export function Badge({ children, look = "plain" }: { children: ReactNode; look?: "plain" | "count" | "red" }) {
  return <span className={cx("k-badge", look !== "plain" && `k-badge--${look}`)}>{children}</span>;
}

/** The editor's stamp: why the text no longer works, and the issue that did it. One per page. */
export function Stamp({ children, grey }: { children: ReactNode; grey?: boolean }) {
  return <span className={cx("k-stamp", grey && "k-stamp--grey")}>{typeof children === "string" ? joined(children) : children}</span>;
}

/** A small number out of a text, so that the same words are always ringed the same way. */
function hash(s: string): number {
  let h = 7;
  for (const c of s) h = (h * 31 + c.codePointAt(0)!) % 9973;
  return h;
}

/** Closed by hand: an ellipse whose end runs past its beginning. Drawn in a 100 × 40 box and stretched. */
function ringPath(seed: number): string {
  const j = (k: number, a: number) => (((seed >> k) % 7) - 3) * a;
  return `M${6 + j(1, 0.6)} ${27 + j(2, 0.6)}C${0 + j(3, 0.4)} ${8 + j(0, 0.7)} ${30 + j(2, 1.2)} 1.5 ${55 + j(4, 1)} 2S99 ${8 + j(1, 0.6)} 98 ${20 + j(3, 0.6)}S${72 + j(0, 1.2)} 38.5 ${46 + j(5, 1)} 38S${0} ${32 + j(2, 0.5)} ${1.5 + j(4, 0.2)} ${18 + j(1, 0.8)}S${16 + j(3, 1)} ${-1 + j(5, 0.4)} ${38 + j(0, 1.5)} ${-1.5 + j(2, 0.3)}`;
}

/** Up to this many letters the words are ringed; longer ones break over lines and get a wavy line. */
const RING_MAX = 26;

/** Words of the law with the citing ones ringed (lib/problem.ts excerptAround), in their cell when they are in a table. */
export function RingedText({ before, match, after, label }: { before: string; match: string; after: string; label?: string }) {
  const text = before + match + after;
  const from = before.length;
  const to = from + match.length;
  return (
    <LawText
      text={text}
      label={label}
      draw={(a, b) => {
        const x = Math.max(a, from);
        const y = Math.min(b, to);
        if (x >= y) return text.slice(a, b);
        return <>{text.slice(a, x)}<RedRing text={text.slice(x, y)} />{text.slice(y, b)}</>;
      }}
    />
  );
}

/** The red pencil round the words of the law that send the reader wrong. `text` is the exact citing text. */
export function RedRing({ text }: { text: string }) {
  if (text.length > RING_MAX) return <mark className="k-ring k-ring--long bg-transparent">{text}</mark>;
  return (
    <mark className="k-ring bg-transparent">
      {text}
      <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">
        <path d={ringPath(hash(text))} pathLength={1} />
      </svg>
    </mark>
  );
}

/** Up to this many letters a dead text is struck through; a longer one is greyed, or it could not be read. */
const STRIKE_MAX = 220;

/** Text that is no longer law. Always with a Stamp or a StateMark that says why. */
export function Strike({ text, label }: { text: string; /** The provision, for the name of a table in the text. */ label?: string }) {
  const t = useTranslations("ui.law");
  const blocks = textBlocks(text);
  // one look for the whole text, by the words outside its tables: a long table alone is still struck, cell by cell
  if (blocks.some((b) => b.kind === "table")) {
    const long = blocks.reduce((n, b) => n + (b.kind === "prose" ? b.end - b.start : 0), 0) > STRIKE_MAX;
    return (
      <>
        <span className="sr-only">{t("struck")} </span>
        <LawText text={text} label={label} draw={(a, b) => (a < b ? <s className={cx("k-strike", long && "k-strike--long")}>{text.slice(a, b)}</s> : null)} />
      </>
    );
  }
  return (
    <s className={cx("k-strike", text.length > STRIKE_MAX && "k-strike--long")}>
      <span className="sr-only">{t("struck")} </span>
      {text}
    </s>
  );
}
