// SPDX-FileCopyrightText: 2027 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * The EU snapshot on disk (docs/EU.md): `data/eu/`, written by `scripts/eu-store.py fetch` from
 * the release `data/eu.json` names. `meta.json` says when it was taken and whose data it is;
 * `shards/<kind><year>.jsonl` holds the acts of one type and year, one a line.
 *
 * Every answer about an EU act comes from here. Nothing is asked of the EU's endpoint when a
 * user checks a citation. With no snapshot on disk, `openEuTable` returns null and nothing is
 * said about EU acts.
 *
 * An act is read by opening its shard (at most a few thousand lines) and keeping the last few
 * shards parsed: the table of about 200,000 acts is never in memory.
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { EuAct } from "@murtvi/schema";

export interface EuTable {
  /** The day the snapshot was taken: every answer carries it. */
  takenAt: string;
  /** The credit shown wherever an answer from the snapshot is shown. */
  attributionBg: string;
  attribution: string;
  get(celex: string): EuAct | undefined;
}

const CELEX = /^3(\d{4})([RLDF])\d{4}(?:\(\d{2}\))?$/;
const KEPT = 12;

export function resolveEuDir(root: string, env: NodeJS.ProcessEnv = process.env): string {
  return env.MURTVI_EU_DIR ? path.resolve(/* turbopackIgnore: true */ root, env.MURTVI_EU_DIR) : path.join(/* turbopackIgnore: true */ root, "data", "eu");
}

export function openEuTable(dir: string): EuTable | null {
  const metaFile = path.join(/* turbopackIgnore: true */ dir, "meta.json");
  if (!existsSync(metaFile)) return null;
  const meta = JSON.parse(readFileSync(metaFile, "utf8")) as { takenAt?: unknown; attribution?: unknown; attributionBg?: unknown; partial?: unknown };
  if (typeof meta.takenAt !== "string" || typeof meta.attribution !== "string" || typeof meta.attributionBg !== "string") return null;
  const shards = new Map<string, Map<string, EuAct>>();
  const shard = (name: string): Map<string, EuAct> => {
    const hit = shards.get(name);
    if (hit) {
      // most recently used last
      shards.delete(name);
      shards.set(name, hit);
      return hit;
    }
    const file = path.join(/* turbopackIgnore: true */ dir, "shards", `${name}.jsonl`);
    const acts = new Map<string, EuAct>();
    if (existsSync(file)) {
      for (const line of readFileSync(file, "utf8").split("\n")) {
        if (!line) continue;
        const act = EuAct.parse(JSON.parse(line));
        acts.set(act.celex, act);
      }
    }
    shards.set(name, acts);
    if (shards.size > KEPT) shards.delete(shards.keys().next().value!);
    return acts;
  };
  return {
    takenAt: meta.takenAt.slice(0, 10),
    attribution: meta.attribution,
    attributionBg: meta.attributionBg,
    get(celex) {
      const m = CELEX.exec(celex);
      return m ? shard(`${m[2]}${m[1]}`).get(celex) : undefined;
    },
  };
}

let opened: EuTable | null | undefined;
/** The snapshot of this process, opened once. `root`: the repository root (lib/data.ts findRepoRoot). */
export function euTable(root: string): EuTable | null {
  if (opened === undefined) opened = openEuTable(resolveEuDir(root));
  return opened;
}
