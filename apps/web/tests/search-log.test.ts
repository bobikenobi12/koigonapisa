// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/** The log of searches: what is taken out of a query, what is counted, and that it is off by default. */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { EngineResult } from "@/lib/search-engine";
import { flushSearchLog, logSearch, resetSearchLog } from "@/lib/search-log";
import { addTo, emptyDay, entryOf, linesOf, LOG_CHARS, LOG_QUERIES, maskQuery } from "@/lib/search-log-mask";
import { documentInSearch } from "@/lib/search-guard";
import { report, workspaceOf } from "../../../scripts/search-log-report.mjs";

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
    expect(log).toEqual({
      found: 1, partial: 1, nothing: 2, unkept: 1,
      answers: { "zzd/chl-110": 1 },
      queries: { лихварство: { nothing: 1 }, "давност за дълг": { partial: 1 } },
      kinds: { text: 1, problem: 1 },
      results: { "<10": 2, "<1": 2 },
      ms: {},
    });
  });
  it("tells results and time in steps, never one search's own", () => {
    const log = emptyDay();
    for (const [total, ms] of [[7, 49.7], [312, 50], [52_000, 7_001]] as const) addTo(log, { ...entryOf(answer({ total })), ms }, undefined);
    expect(log.results).toEqual({ "<10": 1, "<1000": 1, "1000+": 1 });
    expect(log.ms).toEqual({ "<50": 1, "<100": 1, "3000+": 1 });
  });
  it("stays bounded", () => {
    const log = emptyDay();
    for (let i = 0; i < LOG_QUERIES + 3; i++) addTo(log, { outcome: "nothing", results: 0 }, `дума ${i}`);
    addTo(log, { outcome: "nothing", results: 0 }, "дума 1");
    expect(Object.keys(log.queries)).toHaveLength(LOG_QUERIES);
    expect(log).toMatchObject({ nothing: LOG_QUERIES + 4, unkept: 3 });
    // a line of the container's log is cut at 16 KB
    expect(Math.max(...linesOf("2027-01-10", log).map((l) => Buffer.byteLength(l)))).toBeLessThan(2000);
  });
});

/** What the log prints while `run` searches. */
let printed: string[];
beforeEach(() => {
  printed = [];
  resetSearchLog();
  vi.spyOn(console, "log").mockImplementation((l: string) => void printed.push(l));
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  resetSearchLog();
});

describe("the lines of a day", () => {
  const NOW = new Date("2027-01-10T13:37:42Z");

  it("are not printed unless the log is on", () => {
    logSearch("лихварство", answer({}), 5, known, NOW);
    flushSearchLog();
    expect(printed).toEqual([]);
  });
  it("have counts and words, and neither an hour nor anything about who searched", () => {
    vi.stubEnv("SEARCH_LOG", "on");
    logSearch("лихварство", answer({}), 5, known, NOW);
    logSearch("Лихварство 0888 123 456", answer({}), 5, known, NOW);
    expect(printed).toEqual([]);
    flushSearchLog();
    flushSearchLog();
    expect(printed.map((l) => JSON.parse(l) as unknown)).toEqual([
      { event: "search-log", day: "2027-01-10", found: 0, partial: 0, nothing: 2, unkept: 0, kinds: {}, results: { "<1": 2 }, ms: { "<50": 2 } },
      { event: "search-log", day: "2027-01-10", q: "лихварство", nothing: 1 },
      { event: "search-log", day: "2027-01-10", q: "лихварство [число]", nothing: 1 },
    ]);
    expect(printed.join()).not.toMatch(/13|37|T\d|0888/);
  });
  it("wait for the next of four fixed hours, or for the end of the server", () => {
    vi.useFakeTimers({ now: NOW });
    vi.stubEnv("SEARCH_LOG", "on");
    logSearch("лихварство", answer({}), 5, known);
    vi.advanceTimersByTime(4 * 3600_000);
    expect(printed).toEqual([]);
    vi.advanceTimersByTime(30 * 60_000);
    expect(printed).toHaveLength(2);
    logSearch("лихварство", answer({}), 5, known);
    expect(printed).toHaveLength(2);
    expect(process.listeners("SIGTERM")).toContain(flushSearchLog);
  });
});

describe("the report", () => {
  it("adds up the lines of every server and passes over the others", () => {
    vi.stubEnv("SEARCH_LOG", "on");
    for (const day of ["2027-01-09", "2027-01-10"]) {
      logSearch("лихварство", answer({}), 5, known, new Date(day));
      logSearch("давност за дълг", answer({ total: 1, partial: true }), 5, known, new Date(day));
      logSearch("давност", answer({ total: 3, hits: [{ act: "zzd", slug: "chl-110/al-1" }] as EngineResult["hits"] }), 5, known, new Date(day));
      flushSearchLog();
    }
    logSearch("лихварство", answer({}), 5, known, new Date("2027-01-10"));
    flushSearchLog();
    const text = report([...printed, "✓ Ready in 90ms", '{"event":"mail-failed"}', '{"event":"search-log","day":']);
    expect(text).toContain("7 searches on 2 days: 2 found (28.6%), 2 found only some of the words (28.6%), 3 found nothing (42.9%)");
    expect(text).toMatch(/Found nothing\n +3 +лихварство\n/);
    expect(text).toMatch(/All kept queries\n +3 +лихварство\n +2 +давност за дълг\n/);
    expect(text).toMatch(/ 2 +zzd\/chl-110\n/);
  });
  it("knows when the environment keeps no lines", () => {
    expect(workspaceOf({ destination: null, logAnalyticsConfiguration: null })).toBeUndefined();
    expect(workspaceOf({ destination: "log-analytics", logAnalyticsConfiguration: { customerId: "0f" } })).toBe("0f");
  });
});

describe("a document in the search field", () => {
  it.each(["Наказателно постановление № 23-4332-001234", "ЕГН 8", "НП № 12", "тел. 0888123456", "АУАН № 5 на Иван", "ред\nред\nред", "наказателно постановление 23-4332-001234", "а".repeat(200)])("stops „%s“", (q) => expect(documentInSearch(q)).toBe(true));
  it.each(["наказателно постановление", "обжалване на наказателно постановление чл. 59 ЗАНН", "АУАН срок", "ЕГН", "чл. 5, чл. 6 и чл. 7 ЗЗД", "ДВ бр. 55/2026", "чл. 183 ЗДвП към 01.07.2015"])("lets „%s“ be searched", (q) => expect(documentInSearch(q)).toBe(false));

  it("is not even counted", () => {
    vi.stubEnv("SEARCH_LOG", "on");
    logSearch("Наказателно постановление № 23-4332-001234 давност", answer({}), 5, () => true, new Date("2026-12-27"));
    logSearch("лихварство", answer({}), 5, () => true, new Date("2026-12-27"));
    flushSearchLog();
    expect(printed).toHaveLength(2);
    expect(JSON.parse(printed[0]!)).toMatchObject({ nothing: 1 });
    expect(JSON.parse(printed[1]!)).toMatchObject({ q: "лихварство" });
  });
});
