// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Finding } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import { beforeHistory } from "@/lib/broken-since";
import { formatDate } from "@/lib/format";
import { plainFinding } from "@/lib/plain";
import { trustBoundary } from "@/lib/trust";
import { Meta, Rows } from "../ui/layout";
import { TextLink } from "../ui/link";
import { TierMark } from "../ui/marks";
import { TrustBoundary } from "../ui/notice";
import { Disclosure } from "../ui/navigation";

const OPEN = 5;
const up = (s: string) => s.charAt(0).toLocaleUpperCase("bg") + s.slice(1);

function Problem({ f, more }: { f: Finding; more: number }) {
  const t = useTranslations("provision");
  return (
    <li>
      <TextLink href={`/nahodka/${f.id}`} look="quiet" className="font-serif text-item">{up(plainFinding(f, "bg").what)}</TextLink>
      <Meta className="mt-1.5">
        <TierMark tier={f.tier} />
        {f.brokenSince ? <span>{t(beforeHistory(f) ? "sinceUnknown" : "since", { date: formatDate(f.brokenSince.date, "bg") })}</span> : null}
        {f.review?.by === "ai" && f.review.verdict === "holds" ? <span>{t("byAi")}</span> : null}
        {more ? <span>{t("inRange", { count: more })}</span> : null}
      </Meta>
    </li>
  );
}

/** The members of one range are one problem: the first of them, and how many more. */
export function byRange(findings: Finding[]): { f: Finding; more: number }[] {
  const out = new Map<string, { f: Finding; more: number }>();
  for (const f of findings) {
    const k = f.range ?? f.id;
    const e = out.get(k);
    if (e) e.more++;
    else out.set(k, { f, more: 0 });
  }
  return [...out.values()];
}

/** The problems of a provision, each with its tier, and beside them what was proved and what was not. */
export function ProblemList({ findings }: { findings: Finding[] }) {
  const t = useTranslations("provision");
  const list = byRange(findings);
  const said = list.map(({ f }) => trustBoundary(f.kind, f.tier, "bg", Boolean(f.proof)));
  const proves = [...new Set(said.map((s) => s.proves))];
  const not = [...new Set(said.map((s) => s.doesNotProve))];
  return (
    <>
      <Rows testId="unit-problems">{list.slice(0, OPEN).map((p) => <Problem key={p.f.id} {...p} />)}</Rows>
      {list.length > OPEN ? (
        <Disclosure summary={t("moreProblems", { count: list.length - OPEN })}>
          <Rows>{list.slice(OPEN).map((p) => <Problem key={p.f.id} {...p} />)}</Rows>
        </Disclosure>
      ) : null}
      <TrustBoundary title={t("trust")} className="mt-6">
        {proves.map((s) => <p key={s}>{s}</p>)}
        {not.map((s) => <p key={s} className="mt-1">{s}</p>)}
      </TrustBoundary>
    </>
  );
}
