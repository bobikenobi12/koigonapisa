// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

/**
 * What the ranking knows of each document besides its words (docs/SEARCH.md): the unit it is part
 * of, its article, whether it is in force today, and how often the corpus cites it. Built with the
 * index (lib/search.ts in memory, lib/search-disk.ts on disk) by the same code. Pure.
 */

import type { Act, Unit } from "@murtvi/schema";
import { versionAt } from "./legal/timeline";

export const LIVE = 1;
/** In the transitional and final provisions. */
export const TRANSITIONAL = 2;
export const ANNEX = 4;
/** A chapter, section or part: a heading over articles. */
export const STRUCTURE = 8;

export interface SearchMeta {
  /** The unit it belongs to (a paragraph's article, an article's chapter), or −1. */
  parent: Int32Array;
  /** Its article (or §); itself for an article and for a chapter. */
  root: Int32Array;
  /** References to the unit in the corpus; for an article, to any part of it too. */
  cites: Uint16Array;
  flags: Uint8Array;
  /** Articles by slug across the acts: `chl-189z` → documents. */
  articles: Record<string, number[]>;
  /** References to each act from the others. */
  actCites: Record<string, number>;
  /** The first day each act has a text for. */
  since: Record<string, string>;
}

type MetaUnit = Pick<Unit, "slug" | "path" | "parent" | "versions">;
type MetaAct = { summary: Pick<Act["summary"], "slug">; units: MetaUnit[]; references?: { tgt: { act: string; slug: string } }[] };

const isArticle = (t: string) => t === "art" || t === "sec";

/** Whether a unit is a document of the index (the act's root is not). */
export const searchable = (u: Pick<Unit, "path">) => u.path.length > 0;

export class MetaBuilder {
  private readonly parent: number[] = [];
  private readonly root: number[] = [];
  private readonly flags: number[] = [];
  private readonly cited = new Map<string, number>();
  private readonly actCites: Record<string, number> = {};
  private readonly articles: Record<string, number[]> = {};
  private readonly since: Record<string, string> = {};

  constructor(private readonly asOf: string) {}

  /** Add an act; its searchable units get the ids that follow the last ones. */
  add(act: MetaAct): void {
    const ids = new Map<string, number>();
    const units = act.units.filter(searchable);
    const first = this.parent.length;
    units.forEach((u, i) => ids.set(u.slug, first + i));
    let since = "9999-12-31";
    for (const u of units) for (const v of u.versions) if (v.text && v.span.from < since) since = v.span.from;
    this.since[act.summary.slug] = since;
    for (const u of units) {
      const id = this.parent.length;
      const up = u.slug.includes("/") ? u.slug.slice(0, u.slug.lastIndexOf("/")) : undefined;
      const parent = (u.parent !== undefined ? ids.get(u.parent) : undefined) ?? (up !== undefined ? ids.get(up) : undefined) ?? -1;
      this.parent.push(parent === id ? -1 : parent);
      const at = u.path.findIndex((s) => isArticle(s.t));
      let root = id;
      if (at >= 0 && at < u.path.length - 1) {
        // The slug of the article: a § has its zone as a step of its own.
        const steps = u.slug.split("/");
        root = ids.get(steps.slice(0, steps.length - (u.path.length - 1 - at)).join("/")) ?? id;
      } else if (at < 0 && u.path.some((s) => s.t === "annex")) {
        root = ids.get(u.slug.split("/")[0]!) ?? id;
      }
      this.root.push(root);
      const zone = u.path.find((s) => s.t === "sec");
      this.flags.push(
        (versionAt(u, this.asOf)?.status === "live" ? LIVE : 0) |
          (zone && zone.zone !== "dr" ? TRANSITIONAL : 0) |
          (u.path[0]!.t === "annex" ? ANNEX : 0) |
          (at < 0 && u.path[0]!.t !== "annex" ? STRUCTURE : 0),
      );
      if (at === u.path.length - 1 && u.path[0]!.t !== "annex") (this.articles[u.slug] ??= []).push(id);
    }
    for (const { tgt } of act.references ?? []) {
      if (tgt.act !== act.summary.slug) this.actCites[tgt.act] = (this.actCites[tgt.act] ?? 0) + 1;
      if (tgt.slug) this.cited.set(`${tgt.act}/${tgt.slug}`, (this.cited.get(`${tgt.act}/${tgt.slug}`) ?? 0) + 1);
    }
  }

  /** `acts`: the acts added, with their first document and their units' slugs in order. */
  finish(acts: Iterable<{ slug: string; first: number; units: readonly string[] }>): SearchMeta {
    const n = this.parent.length;
    const sum = new Uint32Array(n);
    for (const { slug, first, units } of acts)
      units.forEach((u, i) => {
        const c = this.cited.get(`${slug}/${u}`);
        if (!c) return;
        const id = first + i;
        sum[id]! += c;
        if (this.root[id] !== id) sum[this.root[id]!]! += c;
      });
    return {
      parent: Int32Array.from(this.parent),
      root: Int32Array.from(this.root),
      cites: Uint16Array.from(sum, (x) => Math.min(x, 65535)),
      flags: Uint8Array.from(this.flags),
      articles: this.articles,
      actCites: this.actCites,
      since: this.since,
    };
  }
}
