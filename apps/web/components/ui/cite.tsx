// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { citeWords, definiteTitle, fullCitation, joined, shortCitation } from "@/lib/ui/cite-words";
import { toneOf, type UiState } from "@/lib/ui/state";
import { cx } from "./cx";
import { Icon } from "./icon";

const fixed = (x: ReactNode) => (typeof x === "string" ? joined(x) : x);

/**
 * Two ways to write the same thing: the reader's „Без съкращения“ switch shows one of them. Both wrap like
 * any text; only „чл. 5“, „ал. 1“, „§ 9“ stay whole.
 */
export function Words({ short, full }: { short: ReactNode; full: ReactNode }) {
  return (
    <>
      <span className="k-short">{fixed(short)}</span>
      <span className="k-long">{fixed(full)}</span>
    </>
  );
}

/**
 * A citation written by the site: „чл. 45 ЗЗД“, or in words when the switch is on. `act` is left
 * out where the act is clear from the page.
 */
export function CiteText({ label, act }: { label: string; act?: { short: string; title: string } }) {
  return act ? <Words short={shortCitation(label, act.short)} full={fullCitation(label, act)} /> : <Words short={label} full={citeWords(label)} />;
}

/** The name of an act: „ЗЗД“, or its title when the switch is on. `definite` after „от“, „на“, „в“. */
export function ActName({ act, definite }: { act: { short: string; title: string }; definite?: boolean }) {
  return <Words short={act.short} full={definite ? definiteTitle(act.title) : act.title} />;
}

/**
 * The words of the law that cite another text. The line under them says where they lead: solid blue
 * works, wavy red does not, dashed amber not yet, dotted grey we do not know; the state is read
 * aloud too. The law's own words are never expanded or changed. Inside <Inspect> a click shows the
 * cited text in place (`inspect` is the key there); otherwise it is a plain link.
 */
export function CiteLink({ href, state, inspect, children }: { href?: string; /** Left out: we did not check it. */ state?: UiState; inspect?: string; children: ReactNode }) {
  const t = useTranslations("ui.state");
  const tone = state ? toneOf(state) : "none";
  const body = (
    <>
      {children}
      {state && state !== "live" ? <span className="sr-only"> ({t(state)})</span> : null}
    </>
  );
  if (!href) return <span className="k-cite" data-tone={tone}>{body}</span>;
  return (
    <Link href={href} prefetch={false} className="k-cite" data-tone={tone} data-inspect={inspect}>
      {body}
    </Link>
  );
}

/** A citation as an object in a list or above a text: circle, name, link. */
export function CiteChip({ href, state, inspect, children, className }: { href?: string; state: UiState; inspect?: string; children: ReactNode; className?: string }) {
  const t = useTranslations("ui.state");
  const body = (
    <>
      <Icon name={`s-${state}`} />
      <span>
        {children}
        {state !== "live" ? <span className="font-normal"> – {t(state)}</span> : null}
      </span>
    </>
  );
  const cls = cx("k-cite-chip", className);
  if (!href) return <span className={cls} data-tone={toneOf(state)}>{body}</span>;
  return <Link href={href} prefetch={false} className={cls} data-tone={toneOf(state)} data-inspect={inspect}>{body}</Link>;
}
