// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * Lawyers' verification of single findings (docs/REVIEW-LAWYERS.md): what a lawyer submits,
 * the public GitHub issues it becomes, the rule that makes a finding „Потвърдено от юрист“ (a
 * port of pipeline/src/murtvi/lawyers.py, tested against the same cases) and the order of the
 * queue. Pure; the secrets and the transport live in lawyer-crypto.ts and lawyer-transport.ts.
 *
 * Personal data (name, register number, email) never reaches anything this module renders for
 * the public, except a name and a number the lawyer chose to publish.
 */

import { z } from "zod";
import type { Finding, Unit } from "@murtvi/schema";

export const LAWYER_LIMITS = { name: 120, number: 40, email: 254, note: 1500 } as const;

/** The largest КЕП-signed file the site takes (lawyer-kep.ts, the upload route). */
export const KEP_MAX_BYTES = 5 * 1024 * 1024;

/** The public registers a lawyer can be checked against. */
export const ROUTES = ["advocate", "magistrate", "notary", "academic"] as const;
export type Route = (typeof ROUTES)[number];

/** „Препратката не работи“ / „Препратката работи“ / „Не мога да преценя“: whether the site's claim holds. */
export const LAWYER_VERDICTS = ["confirm", "dispute", "unclear"] as const;
export type LawyerVerdict = (typeof LAWYER_VERDICTS)[number];

/** A sharper legal reading, optional (pipeline/src/murtvi/lawyers.py CLASSIFICATIONS). */
export const CLASSIFICATIONS = [
  "obsolete-harmless",
  "implicit-amendment",
  "redirect-clause",
  "deliberate",
  "drafting-error",
  "reading-error",
  "other",
] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];

/** „Къде е грешката ни?“: the quick reasons of „Препратката работи“, in the form's order. */
export const REASONS = ["reading", "in-force", "other-act", "deliberate", "redirect", "other"] as const;
export type Reason = (typeof REASONS)[number];

/**
 * What a quick reason is in the public record, whose readings are fixed (CLASSIFICATIONS): the
 * nearest reading, and the reason's own words in the note where the reading does not say them.
 */
export const REASON_STORED: Record<Reason, { classification: Classification; note?: string }> = {
  reading: { classification: "reading-error" },
  "in-force": { classification: "other", note: "Разпоредбата е в сила." },
  "other-act": { classification: "reading-error", note: "Препратката е към друг акт." },
  deliberate: { classification: "deliberate" },
  redirect: { classification: "redirect-clause" },
  other: { classification: "other" },
};

/** Why a maintainer did not confirm a lawyer's number (za-yuristi/odobri). */
export const DECLINE_REASONS = ["not-found", "other-name", "inactive", "other"] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

/** How many independent lawyers' confirmations make a finding „Потвърдено от юрист“. */
export const NEEDED = 2;

const text = (max: number) => z.string().trim().max(max);
const optionalText = (max: number) =>
  text(max)
    .optional()
    .transform((v) => (v ? v : undefined));
const flag = z
  .string()
  .optional()
  .transform((v) => ["on", "yes", "true", "1"].includes(v ?? ""));

/**
 * How a lawyer proves who they are the first time, always with a КЕП: a signed statement (`kep`)
 * or a card or token presented to the gateway (`card`, kep-tls.ts). There is no email route.
 */
export const PROOFS = ["kep", "card"] as const;
export type Proof = (typeof PROOFS)[number];

const identityFields = {
  name: text(LAWYER_LIMITS.name).min(3),
  route: z.enum(ROUTES),
  /** Колегия/личен номер, ЕГН-free: the number the public register lists. */
  number: text(LAWYER_LIMITS.number).min(1).regex(/^[\p{L}\p{N} ./\-№]+$/u, "number"),
  publicName: z.boolean(),
  consent: z.literal(true),
};

/** The lawyer's identity: no email needed (the КЕП proves the person), except for routes no register can be looked up for. */
export const KepIdentityInput = z.object({
  ...identityFields,
  email: text(LAWYER_LIMITS.email)
    .optional()
    .transform((v) => (v ? v : undefined))
    .pipe(z.email().optional()),
});
export const IdentityInput = KepIdentityInput;
export type IdentityInput = z.infer<typeof KepIdentityInput>;

/** An answer as the record keeps it. */
export interface VerdictInput {
  finding: string;
  verdict: LawyerVerdict;
  classification?: Classification;
  note?: string;
  conflict: boolean;
  /** The page showed both sides of a dispute: only then may the answer settle it (lawyer-flow.ts). */
  seen?: boolean;
}

/**
 * An answer as the form gives it. „Препратката работи“ needs a reason: one of REASONS, or words; „Друго“
 * needs the words. A reason sent with another answer is left over from a changed mind: dropped.
 */
const AnswerInput = z
  .object({
    finding: text(200).min(1).regex(/^[a-z0-9][a-z0-9_\-/]*$/, "finding"),
    verdict: z.enum(LAWYER_VERDICTS),
    reason: z.enum(REASONS).optional().or(z.literal("").transform(() => undefined)),
    note: optionalText(LAWYER_LIMITS.note),
    conflict: z.boolean(),
    seen: z.boolean(),
  })
  .superRefine((a, ctx) => {
    if (a.verdict !== "dispute" || a.note) return;
    if (!a.reason) ctx.addIssue({ code: "custom", path: ["reason"], message: "too_small" });
    else if (a.reason === "other") ctx.addIssue({ code: "custom", path: ["note"], message: "too_small" });
  })
  .transform(({ reason, seen, ...a }): VerdictInput => {
    const kept: VerdictInput = { ...a, ...(seen ? { seen } : {}) };
    if (a.verdict !== "dispute") return kept;
    const stored = REASON_STORED[reason ?? "other"];
    return { ...kept, classification: stored.classification, note: [stored.note, a.note].filter(Boolean).join(" ") || undefined };
  });

export type LawyerErrors = Partial<Record<keyof IdentityInput | "finding" | "verdict" | "reason" | "note" | "conflict", string>>;

function fields(form: FormData) {
  const get = (k: string) => {
    const v = form.get(k);
    return typeof v === "string" ? v : undefined;
  };
  return { get, on: (k: string) => flag.parse(get(k)) };
}

function errorsOf(issues: readonly { path: PropertyKey[]; code: string; message: string }[]): LawyerErrors {
  const out: LawyerErrors = {};
  for (const i of issues) {
    const k = i.path[0] as keyof LawyerErrors | undefined;
    if (k && !out[k]) out[k] = i.code === "custom" ? i.message : i.code;
  }
  return out;
}

/** The registers we can look a number up in automatically (lawyer-register.ts). */
export const LOOKUP_ROUTES: readonly Route[] = ["advocate", "notary"];

/**
 * Whether the form needs an email: only when the chosen register can't be looked up automatically
 * (magistrates, academics), so the team can write after checking. Not before a register is chosen.
 */
export function emailNeeded(route: string | undefined): boolean {
  return ROUTES.includes(route as Route) && !LOOKUP_ROUTES.includes(route as Route);
}

/** The form's fields in the order a reader meets them: the first one with an error gets the focus. */
export const FIELD_ORDER = ["verdict", "reason", "note", "conflict", "name", "route", "number", "email", "publicName", "consent", "finding"] as const satisfies readonly (keyof LawyerErrors)[];

/** The first field, in the form's order, that has an error; undefined when none has. */
export function firstInvalid(errors: LawyerErrors): keyof LawyerErrors | undefined {
  return FIELD_ORDER.find((k) => errors[k]) ?? (Object.keys(errors)[0] as keyof LawyerErrors | undefined);
}

/** Who the lawyer says they are, on its own (the registration on /za-yuristi/vhod). Pure. */
export function parseIdentityForm(form: FormData): { ok: true; identity: IdentityInput } | { ok: false; errors: LawyerErrors } {
  const { get, on } = fields(form);
  const id = KepIdentityInput.safeParse({
    name: get("name"),
    route: get("route"),
    number: get("number"),
    email: get("email"),
    publicName: on("publicName"),
    consent: on("consent"),
  });
  const errors: LawyerErrors = id.success ? {} : errorsOf(id.error.issues);
  if (!errors.email && !get("email")?.trim() && emailNeeded(get("route"))) errors.email = "too_small";
  return id.success && !errors.email ? { ok: true, identity: id.data } : { ok: false, errors };
}

/**
 * A verdict submission; with `identity`, the lawyer's details too (no session yet; a КЕП needs no
 * email, unless no register can be looked up for the route).
 * Pure and safe in the browser: the form runs it before sending, the server again.
 */
export function parseLawyerForm(
  form: FormData,
  identity: boolean,
): { ok: true; verdict: VerdictInput; identity?: IdentityInput; how: Proof } | { ok: false; errors: LawyerErrors } {
  const { get, on } = fields(form);
  const v = AnswerInput.safeParse({
    finding: get("finding"),
    verdict: get("verdict"),
    reason: get("reason") ?? "",
    note: get("note"),
    conflict: on("conflict"),
    seen: on("seen"),
  });
  const how: Proof = get("how") === "card" ? "card" : "kep";
  const id = identity ? parseIdentityForm(form) : undefined;
  if (!v.success || (id && !id.ok)) return { ok: false, errors: { ...(v.success ? {} : errorsOf(v.error.issues)), ...(id && !id.ok ? id.errors : {}) } };
  return { ok: true, verdict: v.data, how, ...(id?.ok ? { identity: id.identity } : {}) };
}

/** Register numbers are compared without spaces, dots and the „№“ sign, in upper case. */
export function normalizeNumber(n: string): string {
  return n.replace(/[\s.№]/g, "").toUpperCase();
}

// --------------------------------------------------------------------------- public records

/** One verdict, as the public issue carries it and data/reviews/lawyer-verdicts.json keeps it. */
export interface VerdictRecord {
  v: 1;
  finding: string;
  /** What the verdict rests on (lawyer-crypto.ts fingerprint, as the pipeline's aireview). */
  fingerprint: string | null;
  kind: string;
  /** `act/slug` of the cited provision. */
  tgt: string;
  /** Pseudonymous: `L-` and ten hex digits. */
  reviewer: string;
  verdict: LawyerVerdict;
  classification: Classification | null;
  note: string;
  conflict: boolean;
  /** The lawyer saw a dissent's both sides and answers as the third reviewer. */
  adjudicates: boolean;
}

/** A lawyer checked against a register (or waiting for the register check). */
export interface RegistryRecord {
  v: 1;
  id: string;
  route: Route;
  /**
   * `kep`: signed in with a qualified signature whose name the public register lists under the
   * number (checked by the site, lawyer-kep.ts and lawyer-register.ts); `maintainer`: a
   * maintainer looked the lawyer up; `register`: the CI job will.
   */
  by: VerifiedBy;
  /** Only when the lawyer opted in. */
  name?: string;
  /** Only for `register`, which needs it, and only when the lawyer opted in. */
  number?: string;
  /** Keyed hash of the КЕП's personal number and name (lawyer-crypto.ts personKey): who may sign in as `id`. */
  holder?: string;
}

export const VERIFIED_BY = ["kep", "maintainer", "register"] as const;

/**
 * Who may act as lawyer `id` after a valid КЕП (docs/REVIEW-LAWYERS.md §3). Only two answers open
 * a session under the register number's pseudonym:
 * - `returning`: a maintainer or the register already verified this id for this very person:
 *   the registry keeps `holder`, a keyed hash of the certificate's personal number and name
 *   (lawyer-crypto.ts personKey), and both must match;
 * - `listed`: the register lists exactly this full name under the number, now.
 * Anything else is `pending` (also a revoked id): no session, the answer waits in the
 * maintainer's approval link.
 */
export function kepSignIn(
  stored: Pick<StoredLawyer, "holder" | "revoked"> | undefined,
  holder: string | undefined,
  answer: "listed" | "not-listed" | "unavailable",
): "returning" | "listed" | "pending" {
  if (stored?.revoked) return "pending";
  if (stored) return holder !== undefined && stored.holder !== undefined && stored.holder === holder ? "returning" : "pending";
  return answer === "listed" ? "listed" : "pending";
}
export type VerifiedBy = (typeof VERIFIED_BY)[number];

export const VERDICT_MARKER = "<!-- koigonapisa:lawyer-verdict v1 -->";
export const REGISTRY_MARKER = "<!-- koigonapisa:lawyer v1 -->";

export interface IssueDraft {
  title: string;
  body: string;
  labels: string[];
}

/** Backticks and @ as JSON escapes: typed text can neither close the fence nor mention anyone. */
function block(marker: string, rec: object): string {
  const json = JSON.stringify(rec, null, 2).replace(/`/g, "\\u0060").replace(/@/g, "\\u0040");
  return [marker, "```json", json, "```"].join("\n");
}

function fence(s: string): string {
  return s.replace(/@/g, "@\u200b").replace(/```/g, "ˋˋˋ");
}

export const VERDICT_BG: Record<LawyerVerdict, string> = { confirm: "препратката не работи", dispute: "препратката работи", unclear: "не мога да преценя" };

export const CLASSIFICATION_BG: Record<Classification, string> = {
  "obsolete-harmless": "остаряла препратка без практически последици",
  "implicit-amendment": "има мълчаливо изменение",
  "redirect-clause": "друга разпоредба определя как се чете препратката",
  deliberate: "препратката е умишлена",
  "drafting-error": "техническа грешка при изготвянето",
  "reading-error": "разчели сме препратката погрешно",
  other: "друго (вижте бележката)",
};

/** The public issue for a verdict: the answer, the pseudonym, the finding as judged. */
export function verdictIssue(rec: VerdictRecord, findingJson: unknown, siteUrl: string): IssueDraft {
  const body = [
    `**Проблем:** \`${rec.finding}\` (${siteUrl}/nahodka/${rec.finding})`,
    `**Отговор:** ${VERDICT_BG[rec.verdict]}${rec.adjudicates ? " (трети юрист, при различни мнения)" : ""}`,
    ...(rec.classification ? [`**Правна оценка:** ${CLASSIFICATION_BG[rec.classification]}`] : []),
    `**Юрист:** ${rec.reviewer}${rec.conflict ? " · посочен конфликт на интереси" : ""}`,
    "",
    ...(rec.note ? ["### Бележка", "", fence(rec.note), ""] : []),
    "### Отговор (за скриптове)",
    "",
    block(VERDICT_MARKER, rec),
    "",
    "<details><summary>Проблемът към момента на отговора (JSON)</summary>",
    "",
    "```json",
    JSON.stringify(findingJson ?? { id: rec.finding }, null, 2),
    "```",
    "</details>",
    "",
    `Подадено през ${siteUrl}/za-yuristi. Имейлът и номерът в регистъра не се публикуват. Името се публикува само със съгласието на юриста.`,
  ].join("\n");
  return { title: `[Юрист: ${VERDICT_BG[rec.verdict]}] ${rec.finding}`, body, labels: ["lawyer-verdict", rec.verdict] };
}

/** The public issue that records a lawyer as checked (or asks the CI job to check one). */
export function registryIssue(rec: RegistryRecord, siteUrl: string): IssueDraft {
  const who = rec.name ? fence(rec.name) : "не е посочено (по желание на юриста)";
  const body = [
    `**Юрист:** ${rec.id}`,
    `**Регистър:** ${ROUTE_REGISTER_BG[rec.route]}`,
    `**Име:** ${who}`,
    rec.by === "kep"
      ? "**Проверка:** вход с КЕП; името от подписа е вписано под посочения номер в публичния регистър."
      : rec.by === "maintainer"
        ? "**Проверка:** поддържащ провери вписването в публичния регистър."
        : "**Проверка:** очаква автоматичната проверка в Единния регистър на адвокатите (verify-lawyers).",
    "",
    block(REGISTRY_MARKER, rec),
    "",
    `Записано през ${siteUrl}/za-yuristi. Имейлът никога не се публикува.`,
  ].join("\n");
  return { title: `[Юрист ${rec.by === "register" ? "за проверка" : "проверен"}] ${rec.id}`, body, labels: ["lawyer-registry"] };
}

export const ROUTE_REGISTER_BG: Record<Route, string> = {
  advocate: "Единен регистър на адвокатите (Висш адвокатски съвет)",
  magistrate: "Висш съдебен съвет (съдии, прокурори, следователи)",
  notary: "Регистър на нотариусите (Нотариална камара)",
  academic: "Регистър на академичния състав (НАЦИД)",
};

/**
 * Where a maintainer looks a lawyer up, when we know the official address.
 */
export const ROUTE_REGISTER_URL: Partial<Record<Route, string>> = {
  advocate: "https://bar-register.bg/search",
  notary: "https://notary-chamber.bg/bg/notaries",
  magistrate: "https://www.vss.justice.bg",
  academic: "https://rad.nacid.bg",
};

// --------------------------------------------------------------------------- the rule

export interface StoredVerdict {
  issue: number;
  url?: string;
  date?: string;
  finding: string;
  fingerprint?: string | null;
  kind?: string;
  tgt?: string;
  reviewer: string;
  verdict: LawyerVerdict;
  classification?: string | null;
  note?: string;
  conflict?: boolean;
  adjudicates?: boolean;
}

export interface StoredLawyer {
  route: Route;
  verified: string;
  by: VerifiedBy;
  holder?: string;
  name?: string;
  revoked?: boolean;
}

export type LawyerStatus = "open" | "confirmed" | "contested" | "disputed";

export interface Decision {
  status: LawyerStatus;
  confirm: string[];
  dispute: string[];
  unclear: string[];
  /** Each lawyer's latest verdict, in order. */
  counted: StoredVerdict[];
}

/** Lines that may count: verified, not revoked, no declared conflict. */
export function countable(lines: readonly StoredVerdict[], registry: Record<string, StoredLawyer>): StoredVerdict[] {
  return lines.filter((v) => registry[v.reviewer] && !registry[v.reviewer]!.revoked && !v.conflict);
}

/** murtvi.lawyers.decide, line for line. */
export function decide(lines: readonly StoredVerdict[]): Decision {
  const ordered = [...lines].sort((a, b) => a.issue - b.issue);
  const first = new Map<string, number>();
  const latest = new Map<string, StoredVerdict>();
  for (const v of ordered) {
    if (!first.has(v.reviewer)) first.set(v.reviewer, v.issue);
    latest.set(v.reviewer, v);
  }
  const counted = [...latest.values()].sort((a, b) => a.issue - b.issue);
  const d: Decision = { status: "open", confirm: [], dispute: [], unclear: [], counted };
  for (const v of counted) d[v.verdict].push(v.reviewer);
  const adjudications = counted.filter((v) => v.adjudicates && first.get(v.reviewer) === v.issue && v.verdict !== "unclear");
  if (d.dispute.length === 0) {
    d.status = d.confirm.length >= NEEDED ? "confirmed" : "open";
    return d;
  }
  const lastDispute = Math.max(-1, ...counted.filter((v) => v.verdict === "dispute" && !adjudications.includes(v)).map((v) => v.issue));
  const settling = adjudications.filter((v) => v.issue > lastDispute);
  if (settling.length) {
    const final = settling[settling.length - 1]!;
    d.status = final.verdict === "dispute" ? "disputed" : d.confirm.length >= NEEDED ? "confirmed" : "open";
    return d;
  }
  d.status = d.dispute.length >= NEEDED && d.confirm.length === 0 ? "disputed" : "contested";
  return d;
}

/** Whether a lawyer's answer now is the third reviewer's: a dissent waits and they are new to it. */
export function adjudicating(d: Decision, reviewer: string | undefined): boolean {
  return d.status === "contested" && d.confirm.length > 0 && !d.counted.some((v) => v.reviewer === reviewer);
}

/** What a problem still needs, to say after an answer: never that its tier has changed. */
export type Standing = "none" | "one-left" | "enough" | "third" | "disputed";
export function standingOf(d: Decision): Standing {
  if (d.status === "confirmed") return "enough";
  if (d.status === "contested") return "third";
  if (d.status === "disputed") return "disputed";
  return d.confirm.length === NEEDED - 1 ? "one-left" : "none";
}

// --------------------------------------------------------------------------- the queue

export interface LawyerQueueItem {
  finding: Finding;
  decision: Decision;
}

/**
 * The order a lawyer meets the findings in: curated acts before automatic ones; within them a
 * dissent waiting for a third lawyer first, then findings one confirmation short, then by the year
 * the reference stopped working (oldest first), then by how often the citing act is cited (most
 * first), then by id. Findings already confirmed or disputed are not in it.
 */
export function lawyerQueue(
  findings: readonly Finding[],
  decisionOf: (id: string) => Decision,
  opts: { automatic: ReadonlySet<string>; citedBy: ReadonlyMap<string, number> },
): LawyerQueueItem[] {
  const stage = (d: Decision) => (d.status === "contested" ? 0 : d.confirm.length > 0 ? 1 : 2);
  const year = (f: Finding) => Number((f.brokenSince?.date ?? f.asOf).slice(0, 4));
  return findings
    .filter((f) => f.tier !== "proven" && f.lawyers?.status !== "confirmed" && f.lawyers?.status !== "disputed")
    .map((finding) => ({ finding, decision: decisionOf(finding.id) }))
    .filter((q) => q.decision.status !== "confirmed" && q.decision.status !== "disputed")
    .sort(
      (a, b) =>
        Number(opts.automatic.has(a.finding.act)) - Number(opts.automatic.has(b.finding.act)) ||
        stage(a.decision) - stage(b.decision) ||
        year(a.finding) - year(b.finding) ||
        (opts.citedBy.get(b.finding.act) ?? 0) - (opts.citedBy.get(a.finding.act) ?? 0) ||
        a.finding.id.localeCompare(b.finding.id),
    );
}

/** Times each act's provisions are cited across the corpus, from the graph's nodes. */
export function citedByAct(nodes: readonly { act: string; inDegree?: number }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const n of nodes) out.set(n.act, (out.get(n.act) ?? 0) + (n.inDegree ?? 0));
  return out;
}

// --------------------------------------------------------------------------- the dossier

type Version = Unit["versions"][number];

/** The version in force (or in its span) on `day`. */
export function versionAt(versions: readonly Version[], day: string): Version | undefined {
  return versions.find((v) => v.span.from <= day && (!v.span.to || day < v.span.to));
}

/** The unit at `slug` or, when there is none, its nearest ancestor (as the pipeline's `nearest`). */
export function nearestUnit<U extends { slug: string }>(units: ReadonlyMap<string, U>, slug: string): U | undefined {
  const parts = slug.split("/");
  while (parts.length) {
    const u = units.get(parts.join("/"));
    if (u) return u;
    parts.pop();
  }
  return undefined;
}
