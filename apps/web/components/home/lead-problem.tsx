// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { ActSummary, Finding } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import { CiteText } from "@/components/ui/cite";
import { Compare } from "@/components/ui/compare";
import { LawQuote } from "@/components/ui/law";
import { LawText } from "@/components/ui/law-text";
import { Meta, Section } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { RingedText, Stamp, StateMark, Strike, TierMark } from "@/components/ui/marks";
import { beforeHistory } from "@/lib/broken-since";
import { formatDate } from "@/lib/format";
import type { ProblemView } from "@/lib/problem";
import { headline, narrow } from "@/lib/striking";
import { trustSentence } from "@/lib/trust";
import { stateOfKind } from "@/lib/ui/state";

type Acts = ReadonlyMap<string, Pick<ActSummary, "short" | "title">>;

const year = (day: string) => day.slice(0, 4);

/**
 * One problem shown, not told: the citing words ringed, the text they lead to struck, and what
 * happened in one sentence. Which one it is: lib/striking.ts. The boundary of what is proved stands
 * under it, in full.
 */
export function LeadProblem({ finding: f, view, acts }: { finding: Finding; view: ProblemView; acts: Acts }) {
  const t = useTranslations("home");
  const ts = useTranslations("ui.state");
  const state = stateOfKind(f.kind);
  const { citing, target } = view;
  const words = citing.excerpt && narrow(citing.excerpt, target.label);
  const ended = target.since;
  const gone = target.state !== "live" && target.state !== "pending";
  const story =
    f.kind === "ks-voided" && f.timing?.case === "born-broken" && f.timing.enacted && ended
      ? t("bornVoided", { ended: year(ended), enacted: year(f.timing.enacted) })
      : f.brokenSince
        ? t(beforeHistory(f) ? "sinceUnknown" : "since", { date: formatDate(f.brokenSince.date, "bg") })
        : null;
  const cause = target.cause?.dv;
  return (
    <Section id="problem" className="!mt-0" title={<TextLink look="quiet" href={`/nahodka/${f.id}`}>{headline(f, acts)}</TextLink>}>
      <Meta>
        <TierMark tier={f.tier} />
        {f.review?.verdict === "holds" ? <span>{t("ai")}</span> : null}
      </Meta>
      {story ? <p className="mt-2 max-w-[46em] text-pretty text-ink-2">{story}</p> : null}
      <div className="mt-5">
        <Compare
          from={{
            label: t("says"),
            title: <CiteText label={citing.label} act={acts.get(f.src.act)} />,
            children: words ? (
              <LawQuote small>
                <RingedText {...words} label={citing.label} />
              </LawQuote>
            ) : null,
          }}
          to={{
            label: t("points"),
            title: <CiteText label={target.label} act={acts.get(f.tgt.act)} />,
            children: target.text ? <LawQuote small>{gone ? <Strike text={target.text} label={target.label} /> : <LawText text={target.text} label={target.label} />}</LawQuote> : null,
            foot: gone && cause ? <Stamp>{`${ts(state)}, ДВ, бр.\u00a0${cause.number}/${cause.year}`}</Stamp> : <StateMark state={state} />,
          }}
          broken
        />
      </div>
      <p className="mt-4 max-w-[46em] text-small text-ink-2" data-testid="trust-boundary">{trustSentence(f, "bg")}</p>
      <p className="mt-3">
        <TextLink look="action" href={`/nahodka/${f.id}`}>{t("open")}</TextLink>
      </p>
    </Section>
  );
}
