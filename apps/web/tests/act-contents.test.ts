// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { describe, expect, it } from "vitest";
import { contentsHtml, contentsOf, rangeOfNode, type ContentsNode } from "@/lib/act-contents";
import { actSlugs, getAct, getIndex } from "@/lib/data";
import { problemsOn, readerLayout } from "@/lib/reader-html";

const zoneName = (z: string) => `Z:${z}`;

describe("the contents of an act", () => {
  const asOf = getIndex().asOf;
  for (const slug of actSlugs())
    it(`${slug}: every article once, every link to its part, every problem counted at the top`, () => {
      const act = getAct(slug)!;
      const layout = readerLayout(act, asOf);
      const problems = problemsOn(act, asOf);
      const nodes = contentsOf(layout, problems, zoneName);
      const all = (n: ContentsNode): string[] => [...n.articles.map((u) => u.slug), ...n.kids.flatMap(all)];
      const want = layout.shown.filter((x) => ["art", "sec", "annex"].includes(x.unit.path.at(-1)!.t)).map((x) => x.unit.slug);
      expect(nodes.flatMap(all).sort()).toEqual([...want].sort());
      expect(nodes.flatMap((n) => n.problems).length).toBe([...problems.values()].flat().length);
      const html = contentsHtml(nodes, { slug, day: asOf, asOf, part: 1, partOf: layout.partOf, problems, labels: { problems: (n) => `${n} пр.`, articles: "Членове" } });
      for (const [, part, anchor] of html.matchAll(/href='\/akt\/[^'?]+\?chast=(\d+)#([^']+)'/g)) expect(layout.partOf.get(anchor!)).toBe(Number(part));
      expect(html.match(/<a /g)).toHaveLength(want.length);
      expect(html.match(/<details>/g)!.length).toBe(html.match(/<\/details>/g)!.length);
    });

  it("names a division by its articles", () => {
    const art = (label: string) => ({ label, path: [{ t: "art", n: 1 }], slug: label }) as unknown as ContentsNode["articles"][number];
    const node = (articles: ContentsNode["articles"], kids: ContentsNode[] = []): ContentsNode => ({ slug: "x", label: "", heading: "", articles, kids, problems: [] });
    expect(rangeOfNode(node([art("чл. 1"), art("чл. 4")]))).toBe("чл. 1 – 4");
    expect(rangeOfNode(node([art("чл. 1")]))).toBe("чл. 1");
    expect(rangeOfNode(node([], [node([art("чл. 5")]), node([art("чл. 9а")])]))).toBe("чл. 5 – 9а");
  });
});
