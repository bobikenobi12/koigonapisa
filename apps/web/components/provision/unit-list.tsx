// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Act, Unit } from "@murtvi/schema";
import { useTranslations } from "next-intl";
import { formatDate } from "@/lib/format";
import { findingActiveAt, versionAt } from "@/lib/legal/timeline";
import { citingSlug, firstSlug, unitHref } from "@/lib/legal/second-unit";
import { inWords } from "@/lib/legal/text-table";
import { isDivision, plainTextOn } from "@/lib/provision-text";
import { bareLabel } from "@/lib/ui/cite-words";
import { stateOfVersion } from "@/lib/ui/state";
import { byRange } from "./problems";
import { under } from "./words";
import { Label } from "./label";
import { Meta, Rows } from "../ui/layout";
import { TextLink } from "../ui/link";
import { StateMark } from "../ui/marks";

const WORDS = 150;

/** What a глава or a раздел holds on the day: its раздели and members, each with its name or first words. */
export function UnitList({ act, units, parent, day, dayQuery, level = 0 }: { act: Act; units: Unit[]; parent: string; day: string; dayQuery: string; level?: number }) {
  const t = useTranslations("provision");
  const { slug, short } = act.summary;
  const children = units.filter((u) => u.parent === parent && versionAt(u, day));
  if (!children.length) return <p data-testid={level ? undefined : "provision-text"} className="py-4 text-ink-2">{t("noText")}</p>;
  return (
    <Rows tight testId={level ? undefined : "provision-text"}>
      {children.map((u) => {
        const v = versionAt(u, day)!;
        const inner = isDivision(u);
        const text = inner || u.heading ? undefined : inWords(plainTextOn([u, ...units.filter((x) => x.slug.startsWith(`${u.slug}/`))], day) ?? "").text;
        const bad = inner ? [] : byRange(act.findings.filter((f) => {
          if (f.src.slug !== firstSlug(u.slug) && !f.src.slug.startsWith(`${firstSlug(u.slug)}/`)) return false;
          const ref = act.references.find((r) => r.id === f.reference);
          const at = (ref && citingSlug(act.units, ref, day)) ?? f.src.slug;
          return (at === u.slug || at.startsWith(`${u.slug}/`)) && findingActiveAt(f, ref, undefined, day);
        }));
        return (
          <li key={u.slug} className="min-w-0 [overflow-wrap:anywhere]">
            <div className={inner ? "text-item font-serif" : undefined}>
              <TextLink href={unitHref(slug, u.slug, dayQuery)}><Label label={under(bareLabel(u.label, short), bareLabel(units.find((x) => x.slug === parent)?.label ?? "", short))} /></TextLink>
              {u.heading || text ? <span className="ml-2">{u.heading ?? (text!.length > WORDS ? `${text!.slice(0, text!.lastIndexOf(" ", WORDS))}…` : text)}</span> : null}
            </div>
            {v.status !== "live" || bad.length ? (
              <Meta className="mt-1">
                {v.status !== "live" ? <StateMark state={stateOfVersion(v.status)}>{t(`rowState.${v.status}`, { date: formatDate(v.span.from, "bg") })}</StateMark> : null}
                {bad.length ? <TextLink href={`/akt/${slug}/${firstSlug(u.slug)}${dayQuery}#problemi`}>{t("problemsShort", { count: bad.length })}</TextLink> : null}
              </Meta>
            ) : null}
            {inner && level < 1 ? <div className="mt-2 sm:pl-6"><UnitList act={act} units={units} parent={u.slug} day={day} dayQuery={dayQuery} level={level + 1} /></div> : null}
          </li>
        );
      })}
    </Rows>
  );
}
