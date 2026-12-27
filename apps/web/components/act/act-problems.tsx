// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act, Finding } from "@murtvi/schema";
import { getTranslations } from "next-intl/server";
import { CiteText } from "@/components/ui/cite";
import { Rows, Section } from "@/components/ui/layout";
import { LawLink } from "@/components/act/law-link";
import { TextLink } from "@/components/ui/link";
import { TierMark } from "@/components/ui/marks";
import { Disclosure } from "@/components/ui/navigation";
import { formatDate } from "@/lib/format";
import { countProblems } from "@/lib/act-contents";
import { plainFinding } from "@/lib/plain";
import { groupProblems, shortLabel, type ProblemGroup } from "@/lib/problem";
import { num } from "@/lib/ui/num";

/** How many groups stand open; the rest are one tap away, so the act's text is never pushed far down. */
const FIRST = 4;
const RANK: Record<Finding["tier"], number> = { proven: 0, probable: 1, signal: 2 };

/**
 * „3 проблема в 1188 препратки“ and what they are: one row per citing provision, kind and cited act
 * (lib/problem.ts groupProblems). On a past day they are today's problems wound back, so no total is
 * given and the text says which ones are missing (lib/legal/day-scope.ts).
 */
export async function ActProblems({ act, findings, day, asOf }: { act: Pick<Act, "summary">; findings: Finding[]; day: string; asOf: string }) {
  const t = await getTranslations("act");
  const s = act.summary;
  const past = day !== asOf;
  const at = { date: formatDate(day, "bg"), asOf: formatDate(asOf, "bg") };
  const groups = groupProblems([...findings].sort((a, b) => RANK[a.tier] - RANK[b.tier]));
  const count = countProblems(findings);
  const q = past ? `?den=${day}` : "";
  const own = (label: string) => shortLabel(label, s.short);
  const cited = (f: Finding) => <CiteText label={own(f.tgt.label)} />;

  const row = ({ key, first: f, items }: ProblemGroup<Finding>) => (
    <li key={key}>
      <LawLink href={`/nahodka/${f.id}${q}`} look="quiet">
        {plainFinding({ kind: f.kind, src: { ...f.src, label: own(f.src.label) }, tgt: { ...f.tgt, label: own(f.tgt.label) } }, "bg").what}
      </LawLink>
      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-small text-ink-2">
        <TierMark tier={f.tier} />
        {f.review?.verdict === "holds" ? <span>{t("aiChecked")}</span> : null}
      </p>
      {items.length > 1 ? (
        <Disclosure summary={t("groupAll", { count: items.length })}>
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-small">
            {items.map((x) => <li key={x.id}><LawLink href={`/nahodka/${x.id}${q}`}>{cited(x)}</LawLink></li>)}
          </ul>
        </Disclosure>
      ) : null}
    </li>
  );

  return (
    <Section
      id="problemi"
      className="mt-0!"
      title={s.partial ? t("notChecked") : past ? t("problemsOn", at) : count ? (
          <span><span data-testid="problem-count"><span className="text-red">{num(count)}</span> {t("problemCount", { count })}</span> {t("inReferences", { count: s.health.references })}</span>
        ) : (
          <span><span data-testid="problem-count" className="sr-only">0</span>{t("noProblems")} {t("inReferences", { count: s.health.references })}</span>
        )}
    >
      {s.partial ? null : past ? <p className="text-small text-ink-2">{t(groups.length ? "problemsPast" : "noProblemsPast", at)}</p> : null}
      {groups.length ? (
        <>
          <Rows tight>{groups.slice(0, FIRST).map(row)}</Rows>
          {groups.length > FIRST ? <Disclosure summary={t("moreGroups", { count: groups.length - FIRST })}><Rows tight>{groups.slice(FIRST).map(row)}</Rows></Disclosure> : null}
        </>
      ) : null}
      {groups.length || !(s.partial || past) ? <p className="mt-2 text-small text-ink-2">{t("proves")} <TextLink href="/metodologia">{t("howMore")}</TextLink></p> : null}
    </Section>
  );
}
