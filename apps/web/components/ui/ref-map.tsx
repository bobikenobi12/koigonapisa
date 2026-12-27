// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { layoutMap, type MapAct } from "@/lib/ui/ref-map";
import { num } from "@/lib/ui/num";
import { cx } from "./cx";
import { Disclosure } from "./navigation";
import { Table } from "./table";

function Drawing({ acts, ratio, label, id, className }: { acts: MapAct[]; ratio: number; label: string; id: string; className: string }) {
  const m = layoutMap(acts, ratio);
  const u = m.w / 1000; // a thousandth of the width: line widths follow the size of the picture
  // a square is at least this wide, so that it can be seen and hit
  const hit = (ratio > 1 ? 15 : 8) * u;
  return (
    <svg viewBox={`${-u} ${-u} ${m.w + 2 * u} ${m.h + 2 * u}`} className={className} role="group" aria-label={label}>
      <defs>
        <pattern id={id} width="1" height="1" patternUnits="userSpaceOnUse">
          <path d="M1 0V1H0" fill="none" stroke="var(--paper)" strokeWidth="0.16" />
        </pattern>
      </defs>
      {m.patches.map((p) => (
        // the names and the squares are for the eye and the mouse; the table below is for everyone
        <Link key={p.act.slug} href={`/akt/${p.act.slug}`} prefetch={false} tabIndex={-1} aria-hidden="true">
          <path d={p.path} className="k-map__act" data-shade={p.shade} strokeWidth={2.2 * u}>
            <title>{`${p.act.title}: ${num(p.act.refs)}`}</title>
          </path>
        </Link>
      ))}
      <rect className="k-map__grid" width={m.w} height={m.h} fill={`url(#${id})`} />
      {m.patches.map((p) =>
        p.name ? (
          <text key={p.act.slug} x={p.name.x} y={p.name.y} dy="0.35em" fontSize={p.name.size} strokeWidth={p.name.size * 0.16} className="k-map__name" aria-hidden="true">
            {p.act.short}
          </text>
        ) : null,
      )}
      {m.hits.map((h) => (
        <Link key={h.id} href={`/nahodka/${h.id}`} prefetch={false} aria-label={h.label}>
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
 * page. Server only, no JavaScript. The same as a table under it.
 *
 * `acts` comes from one function of the page, computed once per process from the export
 * (see MapAct; docs/DESIGN.md „The map“), so the picture is part of the cached page.
 */
export function RefMap({ acts }: { acts: MapAct[] }) {
  const t = useTranslations("ui.map");
  const refs = acts.reduce((n, a) => n + a.refs, 0);
  const problems = acts.reduce((n, a) => n + a.problems.length, 0);
  const label = t("label", { refs: num(refs), acts: num(acts.length), problems: num(problems) });
  return (
    <figure className="k-map">
      <Drawing acts={acts} ratio={0.36} id="map-w" label={label} className={cx("max-sm:!hidden")} />
      <Drawing acts={acts} ratio={1.15} id="map-n" label={label} className="sm:!hidden" />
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
              cells: [<Link key="a" href={`/akt/${a.slug}`} prefetch={false} className="k-link k-link--quiet">{a.title}</Link>, num(a.refs), num(a.problems.length)],
            }))}
            foot={[t("total"), num(refs), num(problems)]}
          />
        </Disclosure>
      </figcaption>
    </figure>
  );
}
