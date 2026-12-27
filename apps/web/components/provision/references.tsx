// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { citeState } from "@/lib/legal/cite-state";
import type { RefMark } from "@/lib/legal/ref-mark";
import { bareLabel } from "@/lib/ui/cite-words";
import { num } from "@/lib/ui/num";
import { ActName, CiteLink } from "../ui/cite";
import { Label } from "./label";
import { Rows } from "../ui/layout";
import { TextLink } from "../ui/link";
import { StateMark, TierMark } from "../ui/marks";
import { Disclosure } from "../ui/navigation";

/** One provision at the other end of a reference. */
export interface RefEnd {
  key: string;
  label: string;
  href?: string;
  /** What the panel asks for (app/api/inspect). */
  inspect?: string;
  mark: RefMark;
  finding?: Finding;
}

/** The provisions of one act at the other end. */
export interface RefGroup {
  act: { slug: string; short: string; title: string };
  /** None when we do not publish the act. */
  href?: string;
  ends: RefEnd[];
}

/** The group of the acts we do not publish. */
export const OTHER_ACTS = "-";

/** So many provisions stand open; past them the rest of the acts are one click away. */
const OPEN = 24;

function End({ end, act }: { end: RefEnd; act: RefGroup["act"] }) {
  const t = useTranslations("provision");
  const state = citeState(end.mark, end.finding);
  const label = act.short ? bareLabel(end.label, act.short) : end.label;
  const name = <Label label={label === act.short || !label ? t("wholeAct") : label} />;
  return (
    <li className={end.finding ? "flex w-full flex-wrap items-center gap-x-3 gap-y-0.5" : undefined}>
      <CiteLink href={end.href ?? (end.finding ? `/nahodka/${end.finding.id}` : undefined)} state={state === "live" ? undefined : state} inspect={end.inspect}>{name}</CiteLink>
      {end.finding ? (
        <>
          <span aria-hidden="true" className="inline-flex"><StateMark state={state!} /></span>
          <TierMark tier={end.finding.tier} />
        </>
      ) : null}
    </li>
  );
}

function Group({ group }: { group: RefGroup }) {
  const t = useTranslations("provision");
  return (
    <li>
      <h3 className="flex flex-wrap items-baseline justify-between gap-x-4 text-ui font-semibold">
        {group.act.slug === OTHER_ACTS ? t("otherActs") : group.href ? <TextLink href={group.href} look="quiet"><ActName act={group.act} /></TextLink> : <ActName act={group.act} />}
        <small className="text-small font-normal text-ink-3">{num(group.ends.length)}</small>
      </h3>
      <ul className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1.5">
        {group.ends.map((e) => <End key={e.key} end={e} act={group.act} />)}
      </ul>
    </li>
  );
}

/** How many acts stand open: the first however long it is, and one short last act is not worth a click. */
function openGroups(groups: RefGroup[]): number {
  let count = 0;
  const over = groups.findIndex((g) => (count += g.ends.length) > OPEN);
  const cut = over < 0 ? groups.length : Math.max(1, over);
  return groups.length - cut === 1 && groups[cut]!.ends.length <= OPEN / 2 ? groups.length : cut;
}

/**
 * The provisions at the other end of this one's references, by act: those it cites, or those that
 * cite it. The first acts are open, the rest behind one line that says how many they are.
 */
export function ReferenceList({ groups, empty, testId }: { groups: RefGroup[]; empty: ReactNode; testId: string }) {
  const t = useTranslations("provision");
  if (!groups.length) return <p className="py-4 text-ink-2">{empty}</p>;
  const cut = openGroups(groups);
  const rest = groups.slice(cut);
  return (
    <div data-testid={testId}>
      <Rows tight>{groups.slice(0, cut).map((g) => <Group key={g.act.slug} group={g} />)}</Rows>
      {rest.length ? (
        <Disclosure summary={t("moreRefs", { count: rest.reduce((n, g) => n + g.ends.length, 0), acts: rest.length })}>
          <Rows tight>{rest.map((g) => <Group key={g.act.slug} group={g} />)}</Rows>
        </Disclosure>
      ) : null}
    </div>
  );
}
