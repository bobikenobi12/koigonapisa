// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the panel beside a text shows for one of its citations (components/ui/inspector.tsx
 * InspectItem): the cited provision, its words on the day, whether it works and since when not, the
 * problem with its tier. app/api/inspect answers it, for the provision's page and the act's text.
 * Reads the data; server only.
 */

import { formatDate, formatDv } from "./format";
import { getAct, getActLight, getFinding, getIndex, findingOfReference } from "./data";
import { citeState } from "./legal/cite-state";
import { refKernel } from "./legal/ref-kernel";
import { refMarkAt } from "./legal/ref-mark";
import { citingUnit, inSecond, issueIn, secondUnder, unitHref } from "./legal/second-unit";
import { wholeSpan } from "./legal/newest-change";
import { referenceLiveAt, versionAt } from "./legal/timeline";
import { struckWords } from "./legal/unit-status";
import { cutText, hasTable, versionText } from "./legal/text-table";
import { isDivision, lastTextBy, plainTextOn } from "./provision-text";
import { excerptAround } from "./problem";
import { trustBoundary } from "./trust";
import { bareLabel } from "./ui/cite-words";
import { stateOfVersion } from "./ui/state";
import { targetsFor, unitsUnder } from "./view";
import type { InspectItem } from "@/components/ui/inspector";
import { beforeHistory } from "@/lib/broken-since";

/** The words around the numbers: messages `provision.inspect`. */
export type InspectWords = (key: string, values?: Record<string, string>) => string;

/** A long provision is cut here: the panel is for a look, the page for the whole. */
const TEXT_MAX = 1400;
function cut(s: string): string {
  if (s.length <= TEXT_MAX) return s;
  if (hasTable(s)) return cutText(s, 0, TEXT_MAX).text;
  const head = s.slice(0, TEXT_MAX);
  return `${head.slice(0, Math.max(head.lastIndexOf(" "), TEXT_MAX - 80))}…`;
}

const cite = (label: string, act: string) => {
  const short = getActLight(act)?.summary.short;
  if (!short || label === short || !label) return short ?? label;
  return `${bareLabel(label, short)} ${short}`;
};

/** The panel for the citation `id` in `act`; undefined when there is no such reference or it leads outside the site. */
export function inspectCitation(act: string, id: string, day: string, t: InspectWords): InspectItem | undefined {
  const asOf = getIndex().asOf;
  const src = getAct(act);
  const ref = src?.references.find((r) => r.id === id);
  if (!src || !ref) return undefined;
  const light = getActLight(ref.tgt.act);
  const recorded = findingOfReference(ref.id);
  if (!light && !recorded) return undefined;
  const tgt = light ? getAct(ref.tgt.act) : undefined;
  const units = tgt && ref.tgt.slug ? unitsUnder(tgt, ref.tgt.slug) : [];
  const unit = units[0];
  const { mark, finding } = refMarkAt(ref, recorded ? [recorded] : [], unit, day, asOf);
  const at = (p: string) => (day === asOf ? p : `${p}?den=${day}`);
  const facts: NonNullable<InspectItem["facts"]> = [];
  const version = unit && versionAt(unit, day);

  if (finding?.brokenSince) {
    const dv = finding.brokenSince.cause?.dv;
    facts.push({ label: t("since"), value: `${beforeHistory(finding) ? t("sinceUnknown") : formatDate(finding.brokenSince.date, "bg")}${dv ? `, ${formatDv(dv, "bg")}` : ""}` });
  }
  if (version && version.status !== "live" && !finding) {
    // nothing is claimed about the reference, but the cited text itself does not apply that day
    facts.push({ label: t("textState"), value: t(`status.${version.status}`, version.status === "pending" ? { date: formatDate(version.span.from, "bg") } : struckWords(unit, version)) });
  }
  const whole = version?.status === "live" ? wholeSpan(version, units.slice(1), day) : undefined;
  if (whole?.dv) {
    facts.push({ label: t("version"), value: t("versionFrom", { issue: formatDv(whole.dv, "bg"), date: formatDate(whole.from, "bg") }) });
  }
  // the same words often name several provisions; the panel shows one of them and says which else
  const others = src.references.filter((r) => r !== ref && r.src.slug === ref.src.slug && r.quote === ref.quote && r.start === ref.start && inSecond(r) === inSecond(ref) && referenceLiveAt(r, day));
  if (others.length) {
    const names = others.map((r) => {
      const f = findingOfReference(r.id);
      const m = refMarkAt(r, f ? [f] : [], targetsFor([r])[`${r.tgt.act}/${r.tgt.slug}`], day, asOf);
      const label = r.tgt.act === ref.tgt.act ? bareLabel(r.tgt.label, light?.summary.short ?? "") : cite(r.tgt.label, r.tgt.act);
      return m.mark === "defect" ? t("alsoBroken", { label }) : label;
    });
    facts.push({ label: t("also"), value: names.join("; ") });
  }
  const k = refKernel(ref, asOf);
  if (mark === "scope") facts.push({ label: t("check"), value: k.kind === "out-of-scope" ? t(`scope.${k.scope}`) : t("unchecked") });
  if (mark === "unchecked") facts.push({ label: t("check"), value: t("unchecked") });
  if (mark === "deliberate") facts.push({ label: t("check"), value: t("deliberate") });

  let text = units.length && unit && !isDivision(unit) ? plainTextOn(units, day) : undefined;
  if (!text && units.length && unit && !isDivision(unit)) {
    const last = lastTextBy(units, day);
    if (last) {
      text = last.text;
      facts.unshift({ label: t("text"), value: t("lastText", { date: formatDate(last.until, "bg") }) });
    }
  }
  // two units under the cited number: the reference does not say which it means
  const second = tgt && unit && !isDivision(unit) ? secondUnder(tgt, unit.slug) : [];
  const other = second.length ? plainTextOn(second, day) : undefined;
  if (other) text = [text, [issueIn(second[0]!.label), other].filter(Boolean).join("\n")].filter(Boolean).join("\n\n");
  // what was proved and what was not goes with every problem (docs/DESIGN.md)
  if (finding) facts.push({ label: t("trust"), value: trustBoundary(finding.kind, finding.tier, "bg", Boolean(finding.proof)).doesNotProve });

  const state = citeState(mark, finding);
  const problem = finding && getFinding(finding.id) ? `/nahodka/${finding.id}` : undefined;
  const target = unit ? `/akt/${ref.tgt.act}/${unit.slug}` : !ref.tgt.slug && light ? `/akt/${ref.tgt.act}` : undefined;
  if (!target && !problem) return light ? { title: cite(ref.tgt.label, ref.tgt.act), act: light.summary.title, facts, href: at(`/akt/${ref.tgt.act}`), action: t("openAct") } : undefined;
  return {
    title: cite(ref.tgt.label, ref.tgt.act),
    ...(light ? { act: light.summary.title } : {}),
    ...(state ? { state } : {}),
    ...(finding ? { tier: finding.tier } : {}),
    ...(text ? { text: cut(text) } : {}),
    facts,
    href: target ? at(target) : problem!,
    ...(!target ? { action: t("openProblem") } : !ref.tgt.slug ? { action: t("openAct") } : {}),
    ...(target && problem ? { more: { href: problem, label: t("openProblem") } } : {}),
  };
}

/** The panel for a reference that leads here, from the other side: where it stands and in what words. */
export function inspectCiting(act: string, id: string, day: string, t: InspectWords): InspectItem | undefined {
  const asOf = getIndex().asOf;
  const src = getAct(act);
  const ref = src?.references.find((r) => r.id === id);
  const unit = src && ref ? citingUnit(src.units, ref, day) : undefined;
  if (!src || !ref || !unit) return undefined;
  const version = versionAt(unit, day);
  const words = versionText(version);
  const hint = ref.start !== undefined && ref.end !== undefined ? { start: ref.start, end: ref.end } : undefined;
  const e = words ? excerptAround(words, ref.quote, 420, hint) : undefined;
  return {
    title: cite(ref.src.label, act),
    act: src.summary.title,
    state: stateOfVersion(version?.status),
    ...(e ? { text: `${e.before}${e.match}${e.after}` } : {}),
    facts: [{ label: t("quote"), value: `„${ref.quote}“` }],
    href: unitHref(act, unit.slug, day === asOf ? "" : `?den=${day}`),
  };
}
