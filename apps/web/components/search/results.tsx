// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { Meta, Rows } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Badge, StateMark, TierMark } from "@/components/ui/marks";
import { formatDate } from "@/lib/format";
import type { EngineAct, EngineFinding, EngineIssue, EngineProvision, EngineResult } from "@/lib/search-engine";
import { articleSlug, issueHref, lawHref, shortTrail } from "./address";
import { HitName, Marked } from "./marked";
import { hitState } from "./state";

/** The rows of the results page. They are drawn on the server and need no JavaScript. */

type Hit = EngineResult["hits"][number];
/** The title of an act, for „Без съкращения“. */
type TitleOf = (act: string) => string | undefined;

/** Twenty results must not make the server draw twenty pages nobody opens. */
export const STILL = { prefetch: false } as object;

function State({ status }: { status: string }): ReactNode {
  const t = useTranslations("search");
  const state = hitState(status);
  if (!state) return null;
  return state === "absent" ? <StateMark state="absent">{t("gone")}</StateMark> : <StateMark state={state} />;
}

/** „ал. 2“ before a text that is of a part of what is named. */
const Part = ({ name }: { name: string | undefined }) => (name ? <span className="font-sans text-small text-ink-2">{name} </span> : null);

/** Provisions a citation names or stands beside. `lead`: drawn as the answer. */
export function ProvisionRows({ rows, day, lead, titleOf }: { rows: EngineProvision[]; day: string | undefined; lead?: boolean; titleOf: TitleOf }) {
  return (
    <Rows tight>
      {rows.map((p) => (
        <li key={`${p.act}/${p.slug}`}>
          <p className="flex flex-wrap items-baseline gap-x-3">
            <TextLink href={lawHref(p.act, p.slug, day)} className={lead ? "font-serif text-item" : "font-semibold"} {...STILL}>
              <HitName label={p.label} short={p.short} title={titleOf(p.act)} />
            </TextLink>
            {p.heading ? <span className="text-ink-2">{p.heading}</span> : null}
            {/* the state is today's: on another day it would mislead */}
            {p.status && !day ? <span className="text-small"><State status={p.status} /></span> : null}
          </p>
          {p.text ? <p className="mt-1 max-w-[42em] font-serif text-law-sm"><Part name={p.part} />{p.text}</p> : null}
        </li>
      ))}
    </Rows>
  );
}

/** Acts by name; with `issue`, each opens what that issue changed in it. */
export function ActRows({ rows, day, issue }: { rows: (EngineAct | EngineIssue["acts"][number])[]; day?: string | undefined; issue?: EngineIssue }) {
  const t = useTranslations("search");
  return (
    <Rows tight>
      {rows.map((a) => (
        <li key={a.slug}>
          <TextLink look="quiet" href={issue ? issueHref(a.slug, issue) : lawHref(a.slug, undefined, day)} className="font-serif text-item" {...STILL}>{a.title}</TextLink>
          <Meta className="mt-0.5">
            <span className="font-semibold text-ink">{a.short}</span>
            {"automatic" in a && a.automatic ? <Badge>{t("automatic")}</Badge> : null}
          </Meta>
        </li>
      ))}
    </Rows>
  );
}

export function FindingRows({ rows }: { rows: EngineFinding[] }) {
  const t = useTranslations("kind");
  return (
    <Rows tight>
      {rows.map((f) => (
        <li key={f.id}>
          <TextLink look="quiet" href={`/nahodka/${f.id}`} className="font-semibold" {...STILL}>{f.label}</TextLink>
          <Meta className="mt-0.5">
            <TierMark tier={f.tier} />
            <span>{t(f.kind)}</span>
          </Meta>
        </li>
      ))}
    </Rows>
  );
}

/** Where a hit stands in its act: the parts above its article, outermost first. */
function Trail({ hit }: { hit: Hit }) {
  const above = shortTrail(hit.trail.filter((s) => articleSlug(s.slug) !== articleSlug(hit.slug)));
  if (!above.length) return null;
  return (
    <p className="mb-0.5 flex flex-wrap items-baseline gap-x-1.5 text-small text-ink-2">
      {above.map((s, i) => {
        const last = i === above.length - 1;
        return (
          <span key={s.slug}>
            {s.name}
            {last ? (s.heading ? ` ${s.heading}` : "") : <Icon name="right" className="ml-1.5 !size-3" />}
          </span>
        );
      })}
    </p>
  );
}

/** Text hits, one per article. `apart`: they already stand under the words that found them. */
export function HitRow({ hit: h, day, titleOf, apart }: { hit: Hit; day: string | undefined; titleOf: TitleOf; apart?: boolean }) {
  const t = useTranslations("search");
  const on = h.day ?? day;
  const heading = h.heading ?? h.trail.findLast((s) => articleSlug(s.slug) === articleSlug(h.slug))?.heading;
  const article = articleSlug(h.slug);
  const old = !day && h.historic && h.day ? formatDate(h.day, "bg") : undefined;
  const state = h.status && !day ? <State status={h.status} /> : null;
  const via = h.via && !apart ? h.via : undefined;
  return (
    <li>
      <Trail hit={h} />
      <p className="flex flex-wrap items-baseline gap-x-3">
        <TextLink href={lawHref(h.act, h.slug, on)} className="font-semibold" {...STILL}>
          <HitName label={h.label} short={h.short} title={titleOf(h.act)} />
        </TextLink>
        {heading ? <span className="text-ink-2">{heading}</span> : null}
      </p>
      {h.snippet ? (
        <p className="mt-1 max-w-[42em] font-serif text-law-sm">
          <Part name={h.part} />
          <Marked text={h.snippet} marks={h.marks} />
        </p>
      ) : null}
      {state || old || via || h.more || h.problems ? (
        <Meta className="mt-1.5">
          {state}
          {old ? <span>{t("oldText", { day: old })}</span> : null}
          {via ? <span>{t("via", { words: via })}</span> : null}
          {h.more ? <TextLink href={lawHref(h.act, article, on)} {...STILL}>{t("more", { count: h.more, kind: /(?:^|\/)par-/.test(article) ? "par" : "chl" })}</TextLink> : null}
          {h.problems ? <span>{t("problems", { count: h.problems })}</span> : null}
        </Meta>
      ) : null}
    </li>
  );
}
