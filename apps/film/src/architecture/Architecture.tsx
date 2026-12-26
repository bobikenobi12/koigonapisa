// The architecture film (~85 s): how a reference gets from Държавен вестник to koigonapisa.bg.
// A strip of the nine stages stays on top; each beat lights its stage and shows it working.
// Numbers and the Lean statement come from src/architecture.json (scripts/architecture-facts.mjs);
// the worked example (СК чл. 130, ал. 5 → чл. 6, ал. 4) from src/film.json (scripts/facts.mjs).
import type { ReactNode } from "react";
import { AbsoluteFill, interpolate, random, useCurrentFrame } from "remotion";
import { CitingText } from "../Citing";
import { Close } from "../explainer/Explainer";
import { COPY as FILM_COPY } from "../film";
import { color, font, progress, s } from "../theme";
import { beatStarts, Beats, Card, Chip, Label, LEFT, Panel } from "../ui";
import data from "../architecture.json";
import timeline from "./timeline.json";

export const ARCHITECTURE = timeline;
const c = data.copy;
const W = 1920 - 2 * LEFT;
const BODY = 250;

/** The stage each beat lights on the strip (-1: strip hidden; 9: all lit). */
const STAGE: Record<string, number> = {
  title: -1,
  sources: 0,
  crawl: 1,
  consolidation: 2,
  references: 3,
  lean: 4,
  ai: 5,
  lawyers: 6,
  export: 7,
  close: 9,
};

/** The pipeline strip: nine stages joined by a hairline; the current one filled, past ones bright. */
function Strip() {
  const frame = useCurrentFrame();
  const { starts } = beatStarts(timeline.beats);
  let current = -1;
  timeline.beats.forEach((b, i) => {
    if (frame >= starts[i]) current = STAGE[b.id];
  });
  const shown = progress(frame, starts[1] - s(0.2), starts[1] + s(0.5));
  const n = c.strip.length;
  const gap = 14;
  const w = (W - gap * (n - 1)) / n;
  return (
    <div style={{ position: "absolute", left: LEFT, top: 80, width: W, height: 60, opacity: current === -1 ? 0 : shown }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 30, height: 1, background: color.line }} />
      {c.strip.map((label, i) => {
        const done = current >= 9 || i < current;
        const now = i === current;
        return (
          <div
            key={label}
            style={{
              position: "absolute",
              left: i * (w + gap),
              top: 8,
              width: w,
              height: 44,
              boxSizing: "border-box",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontFamily: font.mono,
              fontSize: label.length > 14 ? 14 : 18,
              letterSpacing: label.length > 14 ? "-0.03em" : undefined,
              border: `1px solid ${now || done ? color.ink : color.line}`,
              background: now ? color.ink : color.bg,
              color: now ? color.bg : done ? color.ink : color.ink3,
              whiteSpace: "nowrap",
            }}
          >
            {label}
          </div>
        );
      })}
    </div>
  );
}

/** A beat's headline on the left and its figure, if any, under it. */
function Head({ lines, figure, label }: { lines: string[]; figure?: string; label?: string }) {
  const frame = useCurrentFrame();
  const p = progress(frame, s(1.2), s(1.8));
  return (
    <>
      <Card lines={lines} at={s(0.2)} size={64} style={{ left: LEFT, top: BODY, width: 800 }} />
      {figure ? (
        <div style={{ position: "absolute", left: LEFT, top: BODY + 240, opacity: p, transform: `translateY(${(1 - p) * 16}px)` }}>
          <div style={{ fontFamily: font.text, fontWeight: 600, fontSize: 150, lineHeight: 1, letterSpacing: "-0.05em", color: color.ink }}>{figure}</div>
          <div style={{ fontFamily: font.mono, fontSize: 28, color: color.ink2, marginTop: 14 }}>{label}</div>
        </div>
      ) : null}
    </>
  );
}

function Title() {
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg, justifyContent: "center" }}>
      <Card lines={c.title} at={s(0.3)} size={110} quietFrom={1} style={{ position: "relative", left: LEFT }} />
    </AbsoluteFill>
  );
}

/** A source: its name and host in a hairline box. */
function Source({ at, top, name, host }: { at: number; top: number; name: string; host: string }) {
  return (
    <Panel at={at} style={{ left: LEFT, top, width: 780, padding: "30px 40px" }}>
      <div style={{ fontFamily: font.text, fontWeight: 600, fontSize: 52, letterSpacing: "-0.02em", color: color.ink }}>{name}</div>
      <div style={{ fontFamily: font.mono, fontSize: 28, color: color.ink2, marginTop: 10 }}>{host}</div>
    </Panel>
  );
}

function Sources() {
  const frame = useCurrentFrame();
  const flow = Math.max(0, (frame - s(1.6)) / s(1.8));
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <Source at={s(0.3)} top={BODY} name={c.sources.dv.name} host={c.sources.dv.host} />
      <Source at={s(0.8)} top={BODY + 200} name={c.sources.ks.name} host={c.sources.ks.host} />
      {/* documents leaving the sources */}
      {Array.from({ length: 14 }, (_, i) => {
        const t = (flow - i * 0.13) % 1;
        if (flow - i * 0.13 < 0) return null;
        const y = BODY + 60 + (i % 2) * 200 + random(`src-${i}`) * 60;
        return <div key={i} style={{ position: "absolute", left: LEFT + 800 + t * 760, top: y, width: 34, height: 44, border: `1px solid ${color.ink2}`, opacity: Math.sin(t * Math.PI) }} />;
      })}
      <Card lines={[c.sources.line]} at={s(2.6)} size={60} style={{ left: LEFT, top: BODY + 460 }} />
      <Label at={s(3.4)} style={{ left: LEFT, top: BODY + 560 }}>{c.sources.note}</Label>
      <Label at={s(4.6)} style={{ left: LEFT, top: BODY + 610, color: color.ink }}>{c.sources.daily}</Label>
    </AbsoluteFill>
  );
}

function Crawl() {
  const frame = useCurrentFrame();
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <Head lines={c.crawl.headline} figure={c.crawl.figure} label={c.crawl.label} />
      {/* a stack of issues filling up on the right */}
      {Array.from({ length: 48 }, (_, i) => {
        const p = progress(frame, s(0.6) + i * 2, s(0.6) + i * 2 + s(0.5));
        const col = i % 8;
        const row = Math.floor(i / 8);
        return (
          <div
            key={i}
            style={{
              position: "absolute",
              left: 1100 + col * 82,
              top: BODY + row * 104 - (1 - p) * 120,
              width: 62,
              height: 84,
              border: `1px solid ${color.ink2}`,
              opacity: p,
              boxSizing: "border-box",
              padding: 8,
            }}
          >
            {[0, 1, 2, 3].map((l) => (
              <div key={l} style={{ height: 3, background: color.line, marginBottom: 8, width: `${60 + random(`l-${i}-${l}`) * 40}%` }} />
            ))}
          </div>
        );
      })}
    </AbsoluteFill>
  );
}

/** The worked example: СК чл. 6, ал. 4 on a time axis, in force from 2009, repealed by ДВ бр. 106/2023. */
function Consolidation() {
  const frame = useCurrentFrame();
  const f = FILM_COPY.follow;
  const g = FILM_COPY.gazette;
  const axis = progress(frame, s(2.4), s(4.0));
  const step = progress(frame, s(5.5), s(6.5));
  const AX = 1000;
  const AW = 770;
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <Head lines={c.consolidation.headline} figure={c.consolidation.figure} label={c.consolidation.label} />
      <Panel at={s(1.0)} style={{ left: AX, top: BODY, width: AW, padding: "26px 32px" }}>
        <div style={{ fontFamily: font.mono, fontSize: 22, color: color.ink2, marginBottom: 14 }}>{f.label}</div>
        <div
          style={{
            fontFamily: font.text,
            fontWeight: 500,
            fontSize: 30,
            lineHeight: 1.3,
            color: `rgba(250,250,250,${1 - 0.65 * step})`,
            textDecoration: step > 0.5 ? "line-through" : "none",
          }}
        >
          {f.text}
        </div>
      </Panel>
      {/* the axis: one tick per version, the repeal stamped where it falls */}
      <div style={{ position: "absolute", left: AX, top: BODY + 420, width: AW * axis, height: 2, background: color.ink2 }} />
      <Label at={s(2.6)} style={{ left: AX, top: BODY + 440 }}>{f.since}</Label>
      <div style={{ position: "absolute", left: AX + AW - 2, top: BODY + 404, width: 2, height: 34, background: color.ink, opacity: step }} />
      <Label at={s(5.5)} style={{ left: AX + AW - 420, top: BODY + 440, width: 420, textAlign: "right", color: color.ink }}>{g.stamp}</Label>
      <Panel at={s(4.4)} style={{ left: AX, top: BODY + 500, width: AW, padding: "22px 32px", borderColor: color.ink3 }}>
        <div style={{ fontFamily: font.mono, fontSize: 22, color: color.ink2, display: "flex", justifyContent: "space-between" }}>
          <span>{g.issue}</span>
          <span>{g.date}</span>
        </div>
        <div style={{ fontFamily: font.text, fontWeight: 500, fontSize: 34, color: color.ink, marginTop: 10 }}>{g.quote}</div>
      </Panel>
    </AbsoluteFill>
  );
}

function References() {
  const frame = useCurrentFrame();
  const arrow = progress(frame, s(3.4), s(4.2));
  const chip = progress(frame, s(4.2), s(4.8));
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <Head lines={c.references.headline} figure={c.references.figure} label={c.references.label} />
      <div style={{ position: "absolute", left: 1000, top: BODY }}>
        <Label style={{ position: "relative", marginBottom: 18 }}>{FILM_COPY.citing.label}</Label>
        <CitingText size={36} at={s(0.8)} markAt={s(2.6)} width={770} />
      </div>
      <svg style={{ position: "absolute", left: 1000, top: BODY + 290, overflow: "visible" }} width={40} height={110}>
        <line x1={20} y1={0} x2={20} y2={100 * arrow} stroke={color.ink} strokeWidth={2} />
        <path d="M8 88 L20 102 L32 88" fill="none" stroke={color.ink} strokeWidth={2} opacity={arrow > 0.9 ? 1 : 0} />
      </svg>
      <div style={{ position: "absolute", left: 1000, top: BODY + 420, display: "flex", gap: 18, opacity: chip }}>
        <Chip strong>{FILM_COPY.deadEnd.path.split(" → ")[1]}</Chip>
        <Chip at={s(5.2)}>{FILM_COPY.gazette.stamp}</Chip>
      </div>
    </AbsoluteFill>
  );
}

function Lean() {
  const frame = useCurrentFrame();
  const chars = Math.floor(interpolate(frame, [s(1.0), s(5.0)], [0, c.lean.code.join("\n").length], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const check = progress(frame, s(5.6), s(6.3));
  let left = chars;
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <Card lines={c.lean.headline} at={s(0.2)} size={70} style={{ left: LEFT, top: BODY }} />
      <Panel at={s(0.6)} style={{ left: LEFT, top: BODY + 220, width: W, padding: "34px 40px" }}>
        {c.lean.code.map((line, i) => {
          const shown = line.slice(0, Math.max(0, left));
          left -= line.length + 1;
          return (
            <div key={i} style={{ fontFamily: font.mono, fontSize: 25, lineHeight: 1.55, color: line.startsWith("theorem") ? color.ink : color.ink2, whiteSpace: "pre", minHeight: 39 }}>
              {shown}
            </div>
          );
        })}
      </Panel>
      <div style={{ position: "absolute", left: LEFT, top: 930, display: "flex", alignItems: "center", gap: 14, opacity: check }}>
        <svg width={38} height={38} viewBox="0 0 44 44">
          <circle cx={22} cy={22} r={20} fill="none" stroke={color.ink} strokeWidth={2} strokeDasharray={126} strokeDashoffset={126 * (1 - check)} />
          <path d="M13 23 l6 6 l12 -13" fill="none" stroke={color.ink} strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span style={{ fontFamily: font.mono, fontSize: 26, color: color.ink }}>{c.lean.proof}</span>
        <span style={{ fontFamily: font.mono, fontSize: 24, color: color.ink3, marginLeft: 24 }}>{c.lean.label}</span>
      </div>
    </AbsoluteFill>
  );
}

/** The three tiers as a ladder, lowest at the bottom; `reach` is how far the marker has climbed. */
function Ladder({ reach, barAt, lit }: { reach: number; barAt?: number; lit: number }) {
  const frame = useCurrentFrame();
  const X = 1100;
  const H = 150;
  const top = BODY + 20;
  const bar = barAt === undefined ? 0 : progress(frame, barAt, barAt + s(0.5));
  return (
    <>
      {c.ai.tiers.map((t, i) => {
        const y = top + (2 - i) * H;
        const on = i <= lit;
        return (
          <div key={t} style={{ position: "absolute", left: X, top: y, width: 620, height: 96, boxSizing: "border-box", border: `1px solid ${on ? color.ink : color.line}`, background: i === lit ? color.ink : color.bg, color: i === lit ? color.bg : on ? color.ink : color.ink3, fontFamily: font.mono, fontSize: 30, display: "flex", alignItems: "center", paddingLeft: 36 }}>
            {t}
          </div>
        );
      })}
      {/* the marker climbing */}
      <div style={{ position: "absolute", left: X - 70, top: top + 2 * H + 30 - reach * H, width: 36, height: 36, borderRadius: "50%", background: color.ink }} />
      {barAt !== undefined ? (
        <>
          <div style={{ position: "absolute", left: X - 100, top: top + H - 27, width: 760 * bar, height: 4, background: color.ink }} />
          <Label at={barAt + s(0.3)} style={{ left: X, top: top - 62, color: color.ink2 }}>{c.ai.never}</Label>
        </>
      ) : null}
    </>
  );
}

function Ai() {
  const frame = useCurrentFrame();
  const reach = progress(frame, s(2.4), s(3.6));
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <Card lines={c.ai.headline} at={s(0.2)} size={64} style={{ left: LEFT, top: BODY, width: 860 }} />
      <Card lines={[c.ai.line]} at={s(3.6)} size={48} style={{ left: LEFT, top: BODY + 220, width: 860, color: color.ink2 }} />
      <Label at={s(4.4)} style={{ left: LEFT, top: BODY + 340 }}>{c.ai.label}</Label>
      <Ladder reach={reach} lit={reach > 0.95 ? 1 : 0} barAt={s(4.8)} />
    </AbsoluteFill>
  );
}

function Lawyers() {
  const frame = useCurrentFrame();
  const sign = progress(frame, s(1.6), s(2.6));
  const reach = 1 + progress(frame, s(3.0), s(4.2));
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <Card lines={c.lawyers.headline} at={s(0.2)} size={64} style={{ left: LEFT, top: BODY, width: 860 }} />
      <Card lines={c.lawyers.line} at={s(2.2)} size={48} style={{ left: LEFT, top: BODY + 140, width: 860, color: color.ink2 }} />
      {/* two signatures, one per lawyer */}
      {[0, 1].map((k) => (
        <div key={k} style={{ position: "absolute", left: LEFT + k * 220, top: BODY + 380, width: 190, height: 120, border: `1px solid ${color.ink2}`, boxSizing: "border-box", padding: 18, opacity: progress(frame, s(1.2) + k * s(0.5), s(1.6) + k * s(0.5)) }}>
          <div style={{ fontFamily: font.mono, fontSize: 22, color: color.ink2 }}>КЕП</div>
          <svg width={150} height={50} style={{ marginTop: 6 }}>
            <path d="M4 34 C 24 4, 34 48, 54 22 S 84 10, 98 30 S 128 40, 146 14" fill="none" stroke={color.ink} strokeWidth={2.5} strokeDasharray={220} strokeDashoffset={220 * (1 - progress(frame, s(1.6) + k * s(0.5), s(2.4) + k * s(0.5)))} />
          </svg>
        </div>
      ))}
      {c.lawyers.label ? <Label at={s(4.6)} style={{ left: LEFT, top: BODY + 540 }}>{c.lawyers.label}</Label> : null}
      <Ladder reach={sign > 0 ? reach : 1} lit={reach > 1.95 ? 2 : 1} />
    </AbsoluteFill>
  );
}

function Export() {
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <Card lines={c.export.headline} at={s(0.2)} size={70} style={{ left: LEFT, top: BODY }} />
      <div style={{ position: "absolute", left: LEFT, top: BODY + 200, display: "flex", gap: 22 }}>
        {c.export.chips.map((x, i) => (
          <Chip key={x} at={s(1.0) + i * s(0.35)} style={{ fontSize: 40, padding: "18px 34px" }}>
            {x}
          </Chip>
        ))}
      </div>
      <Label at={s(3.2)} style={{ left: LEFT, top: BODY + 360 }}>{c.export.label}</Label>
    </AbsoluteFill>
  );
}

const SCENES: Record<string, () => ReactNode> = {
  title: () => <Title />,
  sources: () => <Sources />,
  crawl: () => <Crawl />,
  consolidation: () => <Consolidation />,
  references: () => <References />,
  lean: () => <Lean />,
  ai: () => <Ai />,
  lawyers: () => <Lawyers />,
  export: () => <Export />,
  close: () => <Close copy={c.close} />,
};

export function Architecture() {
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <Beats beats={timeline.beats} render={(i) => SCENES[timeline.beats[i].id]()} />
      <Strip />
    </AbsoluteFill>
  );
}
