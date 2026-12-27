// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What a lawyer has typed, kept in their browser until the server confirms it. A reload, the Back
 * button, a phone that drops the page while the signing app is open, an expired session: the
 * answer is still there. Pure over the two storages, so it is tested without a browser.
 *
 * The answer (verdict, reading, note) goes to localStorage, per problem, for a week. Who the lawyer
 * is and the file they are signing go to sessionStorage: they end with the tab, so a shared
 * computer does not keep a name and a register number.
 */

export const ANSWER_FIELDS = ["verdict", "classification", "note", "conflict"] as const;
export const IDENTITY_FIELDS = ["how", "name", "route", "number", "email", "publicName", "consent"] as const;
const FIELDS = [...ANSWER_FIELDS, ...IDENTITY_FIELDS] as const;
export type LawyerValues = Partial<Record<(typeof FIELDS)[number], string>>;

/** The statement being signed (LawyerState `kep`). */
export interface KepFile {
  token: string;
  statement: string;
  pdf: string;
  code: string;
  expires: number;
}

export interface LawyerDraft {
  values: LawyerValues;
  /** One id for one sending: a retry carries the same one (lawyer-flow.ts attemptOf). */
  attempt?: string;
  kep?: KepFile;
}

export type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
export interface Stores {
  local?: Store;
  session?: Store;
}

export const DRAFT_TTL = 7 * 24 * 60 * 60 * 1000;
const answerKey = (finding: string) => `kn-answer:${finding}`;
const kepKey = (finding: string) => `kn-sign:${finding}`;
const IDENTITY_KEY = "kn-lawyer";

/** The browser's storages; either may be blocked (private mode, a policy). */
export function browserStores(): Stores {
  const get = (name: "localStorage" | "sessionStorage") => {
    try {
      return window[name];
    } catch {
      return undefined;
    }
  };
  return { local: get("localStorage"), session: get("sessionStorage") };
}

export const newAttempt = (): string => {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
};

/** The form's own fields, as strings; the `proof` radio is the visible half of `how`. */
export function valuesOf(form: FormData): LawyerValues {
  const out: LawyerValues = {};
  for (const k of FIELDS) {
    const v = form.get(k);
    if (typeof v === "string" && v !== "") out[k] = v;
  }
  const proof = form.get("proof");
  if (proof === "card" || proof === "kep") out.how = proof;
  return out;
}

const pick = (v: LawyerValues, keys: readonly (keyof LawyerValues)[]): LawyerValues => Object.fromEntries(keys.flatMap((k) => (v[k] ? [[k, v[k]]] : [])));

/** What the form says now. A signed-in lawyer's form shows no identity fields: what was given before stays. */
export function editedValues(before: LawyerValues, form: FormData, identityShown: boolean): LawyerValues {
  const now = valuesOf(form);
  return identityShown ? now : { ...pick(before, IDENTITY_FIELDS), ...pick(now, ANSWER_FIELDS) };
}

/** The request for these values, whether a form is on the screen or not. Without `identity`, only the answer. */
export function toForm(values: LawyerValues, identity: boolean, extra: Record<string, string | undefined> = {}): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries({ ...(identity ? values : pick(values, ANSWER_FIELDS)), ...extra })) if (v !== undefined) form.set(k, v);
  return form;
}

function write(s: Store | undefined, key: string, data: object): void {
  try {
    s?.setItem(key, JSON.stringify(data));
  } catch {
    // full or blocked: the form still works, only a reload loses the text
  }
}

function read<T>(s: Store | undefined, key: string): T | undefined {
  try {
    const raw = s?.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function remove(s: Store | undefined, key: string): void {
  try {
    s?.removeItem(key);
  } catch {
    // blocked: there was nothing to keep either
  }
}

/** Without `finding` (the registration alone) only who the lawyer is. */
export function saveDraft(finding: string | undefined, d: LawyerDraft, stores: Stores, now = Date.now()): void {
  write(stores.session, IDENTITY_KEY, pick(d.values, IDENTITY_FIELDS));
  if (!finding) return;
  write(stores.local, answerKey(finding), { until: now + DRAFT_TTL, attempt: d.attempt, values: pick(d.values, ANSWER_FIELDS) });
  if (d.kep) write(stores.session, kepKey(finding), d.kep);
  else remove(stores.session, kepKey(finding));
}

/** What was kept; undefined when nothing was typed. A statement past its time is not brought back. */
export function loadDraft(finding: string | undefined, stores: Stores, now = Date.now()): LawyerDraft | undefined {
  const answer = finding ? read<{ until: number; attempt?: string; values: LawyerValues }>(stores.local, answerKey(finding)) : undefined;
  const live = answer && answer.until > now ? answer : undefined;
  if (finding && answer && !live) remove(stores.local, answerKey(finding));
  const who = read<LawyerValues>(stores.session, IDENTITY_KEY);
  const kep = finding ? read<KepFile>(stores.session, kepKey(finding)) : undefined;
  const values: LawyerValues = { ...pick(live?.values ?? {}, ANSWER_FIELDS), ...pick(who ?? {}, IDENTITY_FIELDS) };
  if (!Object.keys(values).length) return undefined;
  return { values, ...(live?.attempt ? { attempt: live.attempt } : {}), ...(live && kep && kep.expires > now ? { kep } : {}) };
}

/** On a phone the way to sign starts at the file; a choice already made stays. Undefined: nothing to bring back. */
export function withDefaultProof(d: LawyerDraft | undefined, phone: boolean): LawyerDraft | undefined {
  return phone && !d?.values.how ? { ...d, values: { ...d?.values, how: "kep" } } : d;
}

/** The server has it: forget everything about this problem, and who sent it. */
export function clearDraft(finding: string | undefined, stores: Stores): void {
  remove(stores.session, IDENTITY_KEY);
  if (!finding) return;
  remove(stores.local, answerKey(finding));
  remove(stores.session, kepKey(finding));
}
