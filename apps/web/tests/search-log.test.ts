// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The log of searches: what is taken out of a query, what is counted, and that it is off by default. */

import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { EngineResult } from "@/lib/search-engine";
import { flushSearchLog, logSearch, logStore, resetSearchLog } from "@/lib/search-log";
import { addTo, emptyDay, entryOf, LOG_CHARS, LOG_QUERIES, maskQuery, merge } from "@/lib/search-log-mask";
import { documentInSearch } from "@/lib/search-guard";

const LAW = new Set("давност неустойка договор за наем иск срещу обезщетение от закон основа половин чл ззд жалба кредитна делото по развод".split(" "));
const known = (w: string) => LAW.has(w);
const mask = (q: string) => maskQuery(q, known);
const answer = (x: Partial<EngineResult>): EngineResult => ({ query: "", acts: [], provisions: [], findings: [], hits: [], total: 0, ...x });

describe("what is kept of a query", () => {
  it("keeps the words of the law", () => {
    expect(mask("Давност  за неустойка?")).toBe("давност за неустойка");
    expect(mask("чл. 45, ал. 2 ЗЗД")).toBe("чл. 45 ал. 2 ззд");
  });
  it.each([
    ["ЕГН 8001014509 давност", "8001"],
    ["иск срещу 80 01 01 45 09", "45 09"],
    ["неустойка 0888 123 456", "123"],
    ["договор +359 (88) 812-34-56", "812"],
    ["обезщетение ivan@example.bg", "example"],
    ["жалба https://example.bg/ivan", "ivan"],
    ["жалба от г-н Петров давност", "петров"],
    ["иск срещу г-жа мария тодорова", "мария"],
    ["развод Иван Георгиев Петров", "иван"],
    ["развод петров", "петров"],
    ["razvod ivanova", "ivanova"],
    ["договор за наем ул. Шипка 5", "шипка"],
    ["обезщетение СВ 1234 АВ", "1234"],
    ["роден на 12.03.1980 развод", "1980"],
    ["кредитна карта 12345", "12345"],
  ])("takes the person out of „%s“", (q, gone) => {
    expect(mask(q) ?? "").not.toContain(gone);
  });
  it("keeps nothing of a pasted text, nor of a query that is only a name or a number", () => {
    expect(mask("договор ".repeat(LOG_CHARS / 4))).toBeUndefined();
    expect(mask("Иван Петров")).toBeUndefined();
    expect(mask("8001014509")).toBeUndefined();
  });
});

describe("what is counted", () => {
  it("keeps the words only of what was not found", () => {
    const log = emptyDay();
    addTo(log, entryOf(answer({ total: 3, hits: [{ act: "zzd", slug: "chl-110/al-1" }] as EngineResult["hits"] })), "давност");
    addTo(log, entryOf(answer({})), "лихварство");
    addTo(log, entryOf(answer({ total: 1, partial: true })), "давност за дълг");
    addTo(log, entryOf(answer({})), undefined);
    expect(log).toEqual({ found: 1, partial: 1, nothing: 2, unkept: 1, answers: { "zzd/chl-110": 1 }, queries: { лихварство: { nothing: 1 }, "давност за дълг": { partial: 1 } } });
  });
  it("adds two servers together and stays bounded", () => {
    const a = emptyDay();
    const b = emptyDay();
    for (let i = 0; i < LOG_QUERIES; i++) addTo(a, { outcome: "nothing" }, `дума ${i}`);
    addTo(a, { outcome: "nothing" }, "една повече");
    for (let i = 0; i < 3; i++) addTo(b, { outcome: "nothing" }, "нова");
    const m = merge(a, b);
    expect(Object.keys(m.queries)).toHaveLength(LOG_QUERIES);
    expect(m.queries["нова"]).toEqual({ nothing: 3 });
    expect(m.nothing).toBe(LOG_QUERIES + 4);
    expect(m.unkept).toBe(2);
  });
});

describe("the file of a day", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "searchlog-"));
    resetSearchLog();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    resetSearchLog();
    rmSync(dir, { recursive: true });
  });
  const NOW = new Date("2027-01-10T13:37:42Z");

  it("is not written unless the log is on", async () => {
    vi.stubEnv("SEARCH_LOG_DIR", dir);
    logSearch("лихварство", answer({}), known, NOW);
    await flushSearchLog();
    expect(readdirSync(dir)).toEqual([]);
  });
  it("has counts and words, and neither an hour nor anything about who searched", async () => {
    vi.stubEnv("SEARCH_LOG", "on");
    vi.stubEnv("SEARCH_LOG_DIR", dir);
    logSearch("лихварство", answer({}), known, NOW);
    await flushSearchLog();
    logSearch("Лихварство", answer({}), known, NOW);
    await flushSearchLog();
    const raw = readFileSync(path.join(dir, "searchlog/2027-01-10.json"), "utf8");
    expect(JSON.parse(raw)).toEqual({ found: 0, partial: 0, nothing: 2, unkept: 0, answers: {}, queries: { лихварство: { nothing: 2 } } });
    expect(raw).not.toMatch(/13|37|T\d/);
  });
  it("never goes to the accounts repository", () => {
    const env = { SEARCH_LOG: "on", SEARCH_LOG_TOKEN: "t", ACCOUNTS_REPO: "o/accounts" } as unknown as NodeJS.ProcessEnv;
    expect(logStore({ ...env, SEARCH_LOG_REPO: "o/Accounts" })).toBeUndefined();
    expect(logStore({ ...env, SEARCH_LOG_REPO: "o/log" })).toBeDefined();
    expect(logStore({ ...env, SEARCH_LOG: "", SEARCH_LOG_REPO: "o/log" })).toBeUndefined();
  });
});

describe("a document in the search field", () => {
  it.each(["Наказателно постановление № 23-4332-001234", "ЕГН 8", "НП № 12", "тел. 0888123456", "АУАН № 5 на Иван", "ред\nред\nред", "наказателно постановление 23-4332-001234", "а".repeat(200)])("stops „%s“", (q) => expect(documentInSearch(q)).toBe(true));
  it.each(["наказателно постановление", "обжалване на наказателно постановление чл. 59 ЗАНН", "АУАН срок", "ЕГН", "чл. 5, чл. 6 и чл. 7 ЗЗД", "ДВ бр. 55/2026", "чл. 183 ЗДвП към 01.07.2015"])("lets „%s“ be searched", (q) => expect(documentInSearch(q)).toBe(false));

  it("is not even counted", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "searchlog-"));
    vi.stubEnv("SEARCH_LOG", "on");
    vi.stubEnv("SEARCH_LOG_DIR", dir);
    try {
      resetSearchLog();
      logSearch("Наказателно постановление № 23-4332-001234 давност", answer({}), () => true, new Date("2026-12-27"));
      logSearch("лихварство", answer({}), () => true, new Date("2026-12-27"));
      await flushSearchLog();
      const kept = JSON.parse(readFileSync(path.join(dir, "searchlog/2026-12-27.json"), "utf8")) as { nothing: number; queries: object };
      expect(kept.nothing).toBe(1);
      expect(Object.keys(kept.queries)).toEqual(["лихварство"]);
    } finally {
      resetSearchLog();
      vi.unstubAllEnvs();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
