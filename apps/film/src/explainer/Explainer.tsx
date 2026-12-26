// The explainer (60–90 s): what koigonapisa.bg is for, told through 3–5 real references that point
// nowhere. Every string comes from src/explainer.json (scripts/explainer-facts.mjs, which checks
// each pick against data/export) or, for the scale, from src/film.json (scripts/facts.mjs).
import type { CSSProperties } from "react";
import { AbsoluteFill, random, useCurrentFrame } from "remotion";
import { COPY as FILM_COPY, FILM } from "../film";
import { color, easeInOut, font, progress, s } from "../theme";
import { Beats, Card, Chip, Count, Label, LEFT, Panel } from "../ui";
import data from "../explainer.json";

export const EXPLAINER = data;
type Example = (typeof data.examples)[number];

const W = 1920 - 2 * LEFT;

/** Moments inside an example beat, in frames. */
const T = {
  text: s(0.3),
  mark: s(2.0),
  arrow: s(2.6),
  target: s(3.2),
  shake: s(4.8),
  boom: s(5.3),
  residue: s(6.3),
  receipt: s(7.4),
};

/** Size of the citing text by its length, so up to ~260 characters fit in four lines. */
const textSize = (len: number) => (len <= 90 ? 64 : len <= 160 ? 54 : 44);

function Hook() {
  const c = data.copy.hook;
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg, justifyContent: "center" }}>
      <Card lines={c} at={s(0.3)} size={104} quietFrom={2} style={{ position: "relative", left: LEFT }} />
    </AbsoluteFill>
  );
}

/** The citing text, word by word, with the reference underlined from `markAt`. */
function Citing({ e, size }: { e: Example; size: number }) {
  const frame = useCurrentFrame();
  const mark = progress(frame, T.mark, T.mark + s(0.6));
  const words = e.before.split(/(?<= )/);
  const wordIn = (i: number) => progress(frame, T.text + i * 1.5, T.text + i * 1.5 + s(0.4));
  const dim = `rgba(250,250,250,${1 - 0.6 * mark})`;
  return (
    <div style={{ width: W, fontFamily: font.text, fontWeight: 500, fontSize: size, lineHeight: 1.28, letterSpacing: "-0.015em", color: color.ink }}>
      {words.map((w, i) => (
        <span key={i} style={{ opacity: wordIn(i), color: dim }}>
          {w}
        </span>
      ))}
      <span style={{ position: "relative", whiteSpace: "nowrap", opacity: wordIn(words.length) }}>
        {e.quote}
        <span style={{ position: "absolute", left: 0, bottom: -size * 0.08, height: Math.max(3, size / 18), width: `${mark * 100}%`, background: color.ink }} />
      </span>
      <span style={{ opacity: wordIn(words.length + 1), color: dim }}>{e.after}</span>
    </div>
  );
}

/** Text that flies apart from `at`: every letter on its own path, falling and fading. */
function Shatter({ text, at, seed, style }: { text: string; at: number; seed: string; style: CSSProperties }) {
  const frame = useCurrentFrame();
  const p = progress(frame, at, at + s(1.1), easeInOut);
  let n = 0;
  return (
    <div style={style}>
      {text.split(/(\s+)/).map((word, w) =>
        /^\s+$/.test(word) ? (
          <span key={w}>{word}</span>
        ) : (
          <span key={w} style={{ display: "inline-block", whiteSpace: "nowrap" }}>
            {[...word].map((ch) => {
              const i = n++;
              const angle = random(`${seed}-a-${i}`) * Math.PI * 2;
              const dist = (250 + random(`${seed}-d-${i}`) * 750) * p;
              const dx = Math.cos(angle) * dist;
              const dy = Math.sin(angle) * dist * 0.6 + 900 * p * p;
              const rot = (random(`${seed}-r-${i}`) - 0.5) * 900 * p;
              return (
                <span key={i} style={{ display: "inline-block", transform: `translate(${dx}px, ${dy}px) rotate(${rot}deg)`, opacity: 1 - p, filter: `blur(${p * 3}px)` }}>
                  {ch}
                </span>
              );
            })}
          </span>
        ),
      )}
    </div>
  );
}

function ExampleScene({ i }: { i: number }) {
  const frame = useCurrentFrame();
  const e = data.examples[i];
  const size = textSize(e.before.length + e.quote.length + e.after.length);
  const seed = e.id;
  const panelTop = 590;
  // The arrow: drawn down from the citing text, its head lands on the target's panel.
  const arrow = progress(frame, T.arrow, T.arrow + s(0.6));
  const shake = frame >= T.shake && frame < T.boom ? Math.sin(frame * 2.3) * 10 * progress(frame, T.shake, T.boom) : 0;
  const gone = frame >= T.boom;
  const flash = progress(frame, T.boom, T.boom + s(0.7));
  const frameIn = progress(frame, T.boom + s(0.5), T.residue);
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <Label at={0} style={{ left: LEFT, top: 96, color: color.ink3 }}>{data.copy.count[i]}</Label>
      <Label at={s(0.1)} style={{ left: LEFT, top: 150 }}>{e.label}</Label>
      <div style={{ position: "absolute", left: LEFT, top: 200 }}>
        <Citing e={e} size={size} />
      </div>
      <svg style={{ position: "absolute", left: LEFT + 4, top: 492, overflow: "visible" }} width={40} height={100}>
        <line x1={20} y1={0} x2={20} y2={96 * arrow} stroke={color.ink} strokeWidth={3} />
        <path d="M6 82 L20 98 L34 82" fill="none" stroke={color.ink} strokeWidth={3} opacity={progress(frame, T.arrow + s(0.45), T.arrow + s(0.6))} />
      </svg>
      {/* The target, until it goes. */}
      <Panel at={T.target} style={{ left: LEFT, top: panelTop, width: W, height: 280, padding: "34px 44px", border: gone ? "none" : `1px solid ${color.ink3}`, background: "transparent" }}>
        <div style={{ transform: `translateX(${shake}px)` }}>
        <Shatter text={e.target} at={T.boom} seed={`${seed}-l`} style={{ fontFamily: font.mono, fontSize: 30, color: color.ink2, marginBottom: 18 }} />
        {e.targetText ? (
          <Shatter text={`„${e.targetText}“`} at={T.boom} seed={`${seed}-t`} style={{ fontFamily: font.text, fontWeight: 500, fontSize: 38, lineHeight: 1.3, color: color.ink }} />
        ) : (
          <Shatter text="?" at={T.boom} seed={`${seed}-q`} style={{ fontFamily: font.text, fontWeight: 600, fontSize: 96, color: color.ink3 }} />
        )}
        </div>
      </Panel>
      {/* The blast: a ring from the panel's centre. */}
      {gone && flash < 1 ? (
        <div
          style={{
            position: "absolute",
            left: 960 - 900 * flash,
            top: panelTop + 140 - 900 * flash,
            width: 1800 * flash,
            height: 1800 * flash,
            borderRadius: "50%",
            border: `${2 + 6 * (1 - flash)}px solid rgba(250,250,250,${0.8 * (1 - flash)})`,
            boxSizing: "border-box",
          }}
        />
      ) : null}
      {/* What is left: an empty frame and the verdict. */}
      <div style={{ position: "absolute", left: LEFT, top: panelTop, width: W, height: 280, border: `2px dashed ${color.ink3}`, boxSizing: "border-box", opacity: frameIn, padding: "34px 44px" }}>
        <div style={{ fontFamily: font.mono, fontSize: 30, color: color.ink3, marginBottom: 18, opacity: frameIn }}>{e.target}</div>
      </div>
      <Card lines={[e.kind]} at={T.residue} size={60} style={{ left: LEFT + 44, top: panelTop + 92, width: W - 88 }} />
      {e.also ? (
        <Label at={T.residue + s(0.6)} style={{ left: LEFT + 44, top: panelTop + 170, width: W - 88, fontFamily: font.text, fontWeight: 500, fontSize: 32, lineHeight: 1.3, letterSpacing: "-0.01em", whiteSpace: "normal", color: color.ink2 }}>
          {e.also}
        </Label>
      ) : null}
      {/* The receipt and the tier. */}
      <Label at={T.receipt} style={{ left: LEFT, top: 905, color: color.ink }}>
        {e.receipt}
        {e.receiptDate ? <span style={{ color: color.ink3 }}>{`  ·  ${e.receiptDate}`}</span> : null}
      </Label>
      <Label at={T.receipt + s(0.3)} style={{ left: LEFT, top: 950, color: color.ink3, fontSize: 22 }}>{e.url}</Label>
      <div style={{ position: "absolute", right: LEFT, top: 92 }}>
        <Chip at={T.receipt + s(0.5)} strong>{e.tier}</Chip>
      </div>
      {e.placeholder ? (
        <div style={{ position: "absolute", left: 760, top: 92, fontFamily: font.mono, fontSize: 26, color: color.ink, border: `2px dashed ${color.ink}`, padding: "8px 18px" }}>
          ПРИМЕР ЗА ЗАМЯНА
        </div>
      ) : null}
    </AbsoluteFill>
  );
}

/** The scale, as the film and the home page count it. */
function Scale() {
  const frame = useCurrentFrame();
  const c = FILM_COPY.scale;
  const sub = progress(frame, s(1.6), s(2.2));
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <div style={{ position: "absolute", left: LEFT, top: 250 }}>
        <div style={{ fontFamily: font.text, fontWeight: 600, fontSize: 280, lineHeight: 1, letterSpacing: "-0.05em", color: color.ink }}>
          <Count to={FILM.numbers.dead} from={s(0.2)} until={s(1.8)} />
        </div>
        <div style={{ fontFamily: font.text, fontWeight: 600, fontSize: 76, letterSpacing: "-0.03em", color: color.ink, marginTop: 10 }}>{c.figureLabel}</div>
        <div style={{ fontFamily: font.text, fontWeight: 600, fontSize: 76, letterSpacing: "-0.03em", color: color.ink3, opacity: sub }}>{c.acts}</div>
      </div>
      <Label at={s(2.6)} style={{ left: LEFT, top: 880 }}>{c.checked}</Label>
      <Label at={s(3.2)} style={{ left: LEFT, top: 930, color: color.ink3 }}>{data.copy.tier}</Label>
    </AbsoluteFill>
  );
}

/** What the site does for the viewer: three lines under its address. */
function Site() {
  const frame = useCurrentFrame();
  const head = progress(frame, s(0.2), s(0.9));
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg }}>
      <div style={{ position: "absolute", left: LEFT, top: 200, fontFamily: font.latin, fontWeight: 600, fontSize: 72, letterSpacing: "-0.03em", color: color.ink, opacity: head, filter: `blur(${(1 - head) * 8}px)` }}>
        {data.copy.close.address}
      </div>
      {data.copy.site.map((line, i) => {
        const at = s(1.0) + i * s(1.6);
        return (
          <div key={line} style={{ position: "absolute", left: LEFT, top: 380 + i * 170, width: W, display: "flex", gap: 40, alignItems: "baseline" }}>
            <Label at={at} style={{ position: "relative", color: color.ink3, fontSize: 30 }}>{`0${i + 1}`}</Label>
            <Card lines={[line]} at={at} size={52} style={{ position: "relative", flex: 1 }} />
          </div>
        );
      })}
    </AbsoluteFill>
  );
}

export function Close({ copy }: { copy: { question: string; address: string; credit: string } }) {
  const frame = useCurrentFrame();
  const url = progress(frame, s(1.0), s(1.9));
  return (
    <AbsoluteFill style={{ backgroundColor: color.bg, alignItems: "center", justifyContent: "center", flexDirection: "column", gap: 36 }}>
      <Card lines={[copy.question]} at={s(0.2)} size={60} style={{ position: "relative", textAlign: "center", color: color.ink2 }} />
      <div style={{ fontFamily: font.latin, fontWeight: 600, fontSize: 150, letterSpacing: "-0.035em", color: color.ink, opacity: url, filter: `blur(${(1 - url) * 10}px)`, transform: `scale(${0.97 + 0.03 * url})` }}>
        {copy.address}
      </div>
      <div style={{ width: 760 * url, height: 1, background: color.ink3 }} />
      <Label at={s(2.4)} style={{ position: "relative", color: color.ink3 }}>{copy.credit}</Label>
    </AbsoluteFill>
  );
}

export function Explainer() {
  return (
    <Beats
      beats={data.beats}
      render={(i) => {
        const id = data.beats[i].id;
        if (id === "hook") return <Hook />;
        if (id.startsWith("example-")) return <ExampleScene i={Number(id.slice(8))} />;
        if (id === "scale") return <Scale />;
        if (id === "site") return <Site />;
        return <Close copy={data.copy.close} />;
      }}
    />
  );
}
