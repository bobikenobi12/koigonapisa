// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { REPO } from "./helpers";

vi.mock("server-only", () => ({}));
// before lib/store.ts reads it
const dir = mkdtempSync(path.join(tmpdir(), "api-keys-"));
process.env.ACCOUNTS_DIR = dir;

import { KEYS_FILE, keyFinder } from "@/lib/api-keys";
import { limited, limiters } from "@/lib/rate-limit";
import { store, type Store } from "@/lib/store";

const script = (...args: string[]) => execFileSync("node", [path.join(REPO, "scripts/api-key.mjs"), ...args], { encoding: "utf8", env: { ...process.env, ACCOUNTS_DIR: dir }, stdio: ["ignore", "pipe", "ignore"] }).trim();
const idOf = (key: string) => key.split("_")[1]!;
let key: string;
let slow: string;
beforeAll(() => {
  key = script("mint", "--label", "Проба");
  slow = script("mint", "--label", "Втора", "--per-minute", "90", "--expires", "2099-12-31");
});

describe("a key made by scripts/api-key.mjs", () => {
  it("is kept only as a hash", () => {
    const kept = readFileSync(path.join(dir, KEYS_FILE), "utf8");
    expect(kept).toContain(idOf(key));
    expect(kept).not.toContain(key);
    expect(kept).not.toContain(key.split("_").slice(2).join("_"));
  });

  it("is found; another secret, another id and a wrong shape are not", async () => {
    const find = keyFinder(() => store());
    expect(await find(key)).toEqual({ id: idOf(key) });
    expect(await find(slow)).toEqual({ id: idOf(slow), perMinute: 90 });
    expect(await find(`kn_${idOf(key)}_${"A".repeat(43)}`)).toBe("unknown");
    expect(await find(`kn_0000000000_${key.slice(14)}`)).toBe("unknown");
    expect(await find("kn_")).toBe("unknown");
  });

  it("stops when revoked, within five minutes, and after its last day", async () => {
    let now = Date.now();
    const find = keyFinder(() => store(), () => now);
    const gone = script("mint", "--label", "За отказ", "--expires", "2099-01-01");
    expect(await find(gone)).toMatchObject({ id: idOf(gone) });
    script("revoke", idOf(gone));
    now += 5 * 60_000 + 1;
    expect(await find(gone)).toBe("unknown");
    now = Date.parse("2100-01-02");
    expect(await find(slow)).toBe("unknown");
  });
});

describe("the store", () => {
  const counting = (get: () => Promise<unknown>) => ({ get: vi.fn(get) }) as unknown as Store & { get: ReturnType<typeof vi.fn> };

  it("is not asked again for each made-up key", async () => {
    const s = counting(async () => ({ data: { v: 1, keys: {} }, sha: "" }));
    const find = keyFinder(() => s, () => 1_000_000);
    for (let i = 0; i < 20; i++) expect(await find(`kn_${String(i).padStart(10, "0")}_${"B".repeat(43)}`)).toBe("unknown");
    expect(s.get).toHaveBeenCalledTimes(1);
  });

  it("when it does not answer, a known key goes on and an unknown one is not called wrong", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const down = counting(async () => Promise.reject(new Error("down")));
    expect(await keyFinder(() => down)(key)).toBe("unavailable");
    let now = Date.now();
    let up = true;
    const flaky = counting(async () => (up ? store()!.get(KEYS_FILE) : Promise.reject(new Error("down"))));
    const find = keyFinder(() => flaky, () => now);
    expect(await find(key)).toEqual({ id: idOf(key) });
    up = false;
    now += 3_600_000;
    expect(await find(key)).toEqual({ id: idOf(key) });
    warn.mockRestore();
  });
});

describe("a request with a key", () => {
  const h = limited({ name: "t", perMinute: 2, perDay: 3 }, () => Response.json({}), limiters(() => 0));
  const ask = (headers: Record<string, string>) => h(new Request("https://x/api", { headers }));

  it("has the key's budget, whichever header carries it; without one the ordinary budget holds", async () => {
    for (let i = 0; i < 10; i++) expect((await ask({ authorization: `Bearer ${key}` })).status).toBe(200);
    expect((await ask({ "x-api-key": key })).headers.get("RateLimit-Limit")).toBe("600");
    expect((await ask({ "x-api-key": slow })).headers.get("RateLimit-Limit")).toBe("90");
    expect([(await ask({})).status, (await ask({})).status, (await ask({})).status]).toEqual([200, 200, 429]);
  });

  it("with a wrong key is told so", async () => {
    const res = await ask({ authorization: `Bearer kn_${"0".repeat(10)}_${"C".repeat(43)}` });
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: "invalid_token", message: expect.stringContaining("not valid") });
    for (const made of ["bogus", "kn_bogus", "knd_bogus"]) expect((await ask({ "x-api-key": made })).status, made).toBe(401);
  });
});
