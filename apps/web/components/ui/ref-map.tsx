// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { places } from "@/lib/nav";
import { layoutMap, type MapAct } from "@/lib/ui/ref-map";
import { num } from "@/lib/ui/num";
import { cx } from "./cx";
import { Disclosure } from "./navigation";
import { Table } from "./table";

function Drawing({ acts, ratio, id, className }: { acts: MapAct[]; ratio: number; id: string; className: string }) {
  const m = layoutMap(acts, ratio);
  const u = m.w / 1000; // a thousandth of the width: line widths follow the size of the picture
  const hit = m.side;
  return (
    <svg viewBox={`${-u} ${-u} ${m.w + 2 * u} ${m.h + 2 * u}`} className={className} aria-hidden="true">
      <defs>
        <pattern id={id} width="1" height="1" patternUnits="userSpaceOnUse">
          <path d="M1 0V1H0" fill="none" stroke="var(--paper)" strokeWidth="0.16" />
        </pattern>
      </defs>
      {m.patches.map((p) => (
        <Link key={p.act.slug} href={`/akt/${p.act.slug}`} prefetch={false} tabIndex={-1}>
          <path d={p.path} className="k-map__act" data-shade={p.shade} strokeWidth={2.2 * u}>
            <title>{`${p.act.title}: ${num(p.act.refs)}`}</title>
          </path>
        </Link>
      ))}
      <rect className="k-map__grid" width={m.w} height={m.h} fill={`url(#${id})`} />
      {m.patches.map((p) =>
        p.name ? (
          <text key={p.act.slug} x={p.name.x} y={p.name.y} dy="0.35em" fontSize={p.name.size} strokeWidth={p.name.size * 0.16} className="k-map__name">
            {p.act.short}
          </text>
        ) : null,
      )}
      {m.hits.map((h) => (
        <Link key={h.id} href={`/nahodka/${h.id}`} prefetch={false} tabIndex={-1}>
          <rect x={h.x + 0.5 - hit / 2} y={h.y + 0.5 - hit / 2} width={hit} height={hit} className="k-map__hit" data-tier={h.tier} strokeWidth={1.6 * u}>
            <title>{h.label}</title>
          </rect>
        </Link>
      ))}
    </svg>
  );
}

/**
 * The map of every reference in the checked acts: a cell is a reference, a patch is an act, a red
 * square is a problem in its real place; hollow squares are for checking. The one picture of the home
 * page. Server only, no JavaScript.
 *
 * The picture is for the eye and the mouse: 250 squares would be 250 stops of the Tab key. The keyboard
 * and the screen reader get the table under it, one stop to open, with a link to every act and to its problems.
 *
 * `acts` comes from one function of the page, computed once per process from the export
 * (see MapAct; docs/DESIGN.md „The map“), so the picture is part of the cached page.
 */
export function RefMap({ acts }: { acts: MapAct[] }) {
  const t = useTranslations("ui.map");
  const refs = acts.reduce((n, a) => n + a.refs, 0);
  const problems = acts.reduce((n, a) => n + a.problems.length, 0);
  const label = t("label", { refs: num(refs), acts: num(acts.length), problems: num(problems) });
  const list = places((p) => p.key === "problems")[0];
  return (
    <figure className="k-map" aria-label={label}>
      <Drawing acts={acts} ratio={0.36} id="map-w" className={cx("max-sm:!hidden")} />
      <Drawing acts={acts} ratio={1.15} id="map-n" className="sm:!hidden" />
      <figcaption className="mt-3">
        <p className="k-key">
          <span><i />{t("cell")}</span>
          <span><i data-tone="dead" />{t("problem")}</span>
          <span><i data-tone="check" />{t("check")}</span>
        </p>
        <Disclosure summary={t("table")}>
          <Table
            caption={label}
            columns={[
              { key: "act", label: t("act") },
              { key: "refs", label: t("refs"), num: true },
              { key: "problems", label: t("problems"), num: true },
            ]}
            rows={acts.map((a) => ({
              key: a.slug,
              cells: [<Link key="a" href={`/akt/${a.slug}`} prefetch={false} className="k-link k-link--quiet">{a.title}</Link>, num(a.refs), list && a.problems.length ? <Link key="p" href={`${list.href}?akt=${a.slug}`} prefetch={false} className="k-link" aria-label={`${num(a.problems.length)}: ${a.title}`}>{num(a.problems.length)}</Link> : num(a.problems.length)],
            }))}
            foot={[t("total"), num(refs), num(problems)]}
          />
        </Disclosure>
      </figcaption>
    </figure>
  );
}
