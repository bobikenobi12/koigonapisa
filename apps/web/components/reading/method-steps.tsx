// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act, Finding, Reference } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { CiteText } from "@/components/ui/cite";
import { InForceStrip } from "@/components/ui/in-force-strip";
import { LawQuote } from "@/components/ui/law";
import { Meta } from "@/components/ui/layout";
import { LawText } from "@/components/ui/law-text";
import { TextLink } from "@/components/ui/link";
import { Badge, RingedText, StateMark, Strike, TierMark } from "@/components/ui/marks";
import { Code, Disclosure } from "@/components/ui/navigation";
import { GlossaryTerm } from "@/components/ui/term";
import { formatDate, formatDv } from "@/lib/format";
import { dvIssueUrl } from "@/lib/legal/check";
import { citingHistory } from "@/lib/legal/second-unit";
import { spansOf } from "@/lib/method";
import { problemView } from "@/lib/problem";
import { trustBoundary } from "@/lib/trust";
import { stateOfKind } from "@/lib/ui/state";
import { joined } from "@/lib/ui/cite-words";

function Step({ n, title, text, children }: { n: number; title: ReactNode; text: ReactNode; children?: ReactNode }) {
  return (
    <li className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-3 gap-y-4 border-t border-rule py-7 first:border-t-0 first:pt-2 lg:grid-cols-[3rem_minmax(0,1fr)_minmax(0,1.5fr)] lg:gap-x-6">
      <span aria-hidden="true" className="font-serif text-figure text-ink-3">{n}</span>
      <div>
        <h3 className="text-item">{title}</h3>
        <p className="mt-1.5 max-w-[34em] text-ink-2">{text}</p>
      </div>
      {children ? <div className="col-span-full min-w-0 lg:col-span-1">{children}</div> : null}
    </li>
  );
}

/** The method on one real problem, step by step: the reference, its target, the issue, the machine, the tier. */
export function MethodSteps({ finding: f, reference, act, target, asOf }: { finding?: Finding; reference?: Reference; act?: Act; target?: Act; asOf: string }) {
  const t = useTranslations("pages.method");
  if (!f || !act || !target)
    return (
      <ol>
        {([1, 2, 3, 4, 5] as const).map((n) => <Step key={n} n={n} title={t(`step${n}`)} text={t(`step${n}Text`)} />)}
      </ol>
    );

  const view = problemView(f, reference, act, target);
  const src = citingHistory(act.units, { src: f.src, parallel: reference?.parallel });
  const tgt = target.units.find((u) => u.slug === f.tgt.slug);
  const rows = [
    { key: "src", label: <CiteText label={f.src.label} act={act.summary} />, spans: spansOf(src, reference?.quote) },
    { key: "tgt", label: <CiteText label={f.tgt.label} act={target.summary} />, spans: spansOf(tgt) },
  ].filter((r) => r.spans.length > 0);
  const first = rows.map((r) => r.spans[0]!.from).sort()[0];
  const date = f.brokenSince!.date;
  const cause = f.brokenSince!.cause!;
  const dv = cause.dv!;
  const state = stateOfKind(f.kind);
  const excerpt = view.citing.excerpt;
  const boundary = trustBoundary(f.kind, f.tier, "bg", true);

  return (
    <ol>
      <Step n={1} title={t("step1")} text={t("step1Text")}>
        <Card>
          <p className="mb-2 font-semibold"><TextLink look="quiet" href={view.citing.href}><CiteText label={f.src.label} act={act.summary} /></TextLink></p>
          <LawQuote small>
            {excerpt ? <RingedText {...excerpt} after={excerpt.after.replace(/[ ,;:]+…$/, "…")} label={f.src.label} /> : null}
          </LawQuote>
        </Card>
      </Step>

      <Step n={2} title={t("step2")} text={t("step2Text")}>
        <Card>
          <p className="mb-2 flex flex-wrap items-baseline gap-x-4 gap-y-1">
            <span className="font-semibold">
              {view.target.href ? <TextLink look="quiet" href={view.target.href}><CiteText label={f.tgt.label} act={target.summary} /></TextLink> : <CiteText label={f.tgt.label} act={target.summary} />}
            </span>
            <StateMark state={state} />
          </p>
          {view.target.text ? <LawQuote small>{view.target.state === "live" ? <LawText text={view.target.text} label={f.tgt.label} /> : <Strike text={view.target.text} label={f.tgt.label} />}</LawQuote> : null}
        </Card>
      </Step>

      <Step n={3} title={t("step3")} text={t("step3Text")}>
        {first && first < asOf ? <InForceStrip rows={rows} from={first} to={asOf} mark={{ day: date, label: formatDate(date, "bg") }} /> : null}
        <p className="mt-4 font-semibold">{t("since", { date: formatDate(date, "bg") })}</p>
        <Meta>
          <span>{cause.ruling ? `${cause.ruling}, ` : ""}{joined(formatDv(dv, "bg"))}</span>
          <TextLink look="action" href={dvIssueUrl(dv) ?? "https://dv.parliament.bg/"}>{t("issue")}</TextLink>
        </Meta>
      </Step>

      <Step n={4} title={t("step4")} text={t.rich("step4Text", { lean: (c) => <GlossaryTerm id="lean">{c}</GlossaryTerm> })}>
        <Card>
          <p>{boundary.proves}</p>
          <p className="mt-1.5">{boundary.doesNotProve}</p>
          {f.proof ? (
            <div className="mt-3">
              <Disclosure summary={t("theorem")}>
                <Code label={t("theoremLabel", { name: f.proof.theorem })}>{f.proof.statement}</Code>
              </Disclosure>
            </div>
          ) : null}
        </Card>
      </Step>

      <Step n={5} title={t("step5")} text={t("step5Text")}>
        <Card>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <TierMark tier={f.tier} />
            {f.review?.verdict === "holds" ? <Badge>{t("ai")} · {formatDate(f.review.date, "bg")}</Badge> : null}
          </div>
          <div className="mt-4"><ButtonLink href={`/nahodka/${f.id}`}>{t("whole")}</ButtonLink></div>
        </Card>
      </Step>
    </ol>
  );
}
