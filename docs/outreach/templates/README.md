# Message templates

Drafts only. The owner sends every message; nothing goes out without his go (`../plan.md`).

**Approach (26.12.2026):** lead with one concrete, striking case in the first two lines; one ask;
short. No „безплатен“, no open source, CC0 or Lean in the opening; „неработеща препратка“, never
„мъртва“; „проблем“, never „находка“. Never call a reference illegal or a scandal: the facts are the
hook. The right-of-reply letter (08) stays factual, with no marketing tone.

| File | For | Case it leads with |
|---|---|---|
| [01-press-release.bg.md](01-press-release.bg.md) | Press release under embargo to 10.01.2027, 10:00 | ЗЗ чл. 213б: a 1000-лв. fine for points that do not exist |
| [02-pitch-editor.bg.md](02-pitch-editor.bg.md) | A short pitch to an anchor or editor | ЗЗ, or the one closest to the desk |
| [03-deans.bg.md](03-deans.bg.md) | Deans of law faculties: guest lecture, review evening | СК чл. 106 (or НПК чл. 239) |
| [04-bar.bg.md](04-bar.bg.md) | ВАдвС and the regional bar councils: lawyer reviewers | ЗДвП чл. 189е |
| [05-committees.bg.md](05-committees.bg.md) | Standing committees: the per-committee list (#70) | one from the committee's own list |
| [06-ngo.bg.md](06-ngo.bg.md) | NGO partnership note | ЗЗДН § 3, or the one nearest the field |
| [07-international.en.md](07-international.en.md) | International Lean and legal-tech community (English) | ДОПК чл. 278д: a dropped letter in the gazette |
| [08-right-of-reply.bg.md](08-right-of-reply.bg.md) | Right of reply before anything names an institution | the problems that name it |

## The cases

All at tier „Вероятно“ and live on the site; each was checked against the ДВ pages it links to on
26.12.2026. None is confirmed by a lawyer (`data/export.json`: `proven: 0`).

| Case | Problem | Lead committee (check /komisii) |
|---|---|---|
| ЗЗ чл. 213б, ал. 1 → чл. 49, ал. 1, т. 1, 4, 7, 10 (ал. 1 has no points since ДВ, бр. 1/2014) | [zz-chl-213b-al-1--r1](https://koigonapisa.bg/nahodka/zz-chl-213b-al-1--r1) | 3806 (name: /komisii) |
| ЗДвП чл. 189е, ал. 13 → чл. 189, ал. 13 (КС, ДВ, бр. 20/2012) | [zdvp-chl-189e-al-13--r4](https://koigonapisa.bg/nahodka/zdvp-chl-189e-al-13--r4) | 3808 (Транспорт и съобщения) |
| ДОПК чл. 278д, ал. 1 → чл. 143¹¹ (never existed; ДВ, бр. 100/2022 dropped „я“) | [dopk-chl-278d-al-1--r2](https://koigonapisa.bg/nahodka/dopk-chl-278d-al-1--r2) | 3793 (name: /komisii) |
| ЗЗЛД чл. 85, ал. 2 → чл. 25з, ал. 2 (КС, ДВ, бр. 93/2019; ал. 2 amended again in ДВ, бр. 11/2023) | [zzld-chl-85-al-2--r17](https://koigonapisa.bg/nahodka/zzld-chl-85-al-2--r17) | see /komisii |
| ИК чл. 14, ал. 3 → чл. 14, ал. 5 (repealed, ДВ, бр. 71/2026) | [ik-chl-14-al-3--r5](https://koigonapisa.bg/nahodka/ik-chl-14-al-3--r5) | Правни въпроси |
| СК чл. 106, ал. 1, т. 1 → чл. 82, ал. 1, т. 1 (no points since ДВ, бр. 106/2023) | [sk-chl-106-al-1-t-1--r7](https://koigonapisa.bg/nahodka/sk-chl-106-al-1-t-1--r7) | Правни въпроси |
| НПК чл. 239, ал. 6 → ал. 3 (renumbered, ДВ, бр. 98/2020) | [npk-chl-239-al-6--r1](https://koigonapisa.bg/nahodka/npk-chl-239-al-6--r1) | Правни въпроси |
| ЗЗДН § 3 ЗР → чл. 5, ал. 1, т. 5 и 6 (renumbered, ДВ, бр. 66/2023) | [zzdn-zr-par-3--r1](https://koigonapisa.bg/nahodka/zzdn-zr-par-3--r1) | see /komisii |

What „Вероятно“ means, in one sentence for every template: *машинно проверено и сверено с
Държавен вестник, но още непотвърдено от юрист.*

## Figures (data as of 28.12.2026)

Re-read `data/export.json` and the home page the day before sending. The data moves to ~05.01.2027
on 04.01 (#182).

| | 49 curated acts (the site's headline) | 347 acts built automatically | Together |
|---|---:|---:|---:|
| Acts | 49 | 347 | 396 |
| References | 62 604 | 105 601 | 168 205 |
| „Вероятно“ | 178 | 493 (checked against ДВ by AI) | 671 |
| „За проверка“ (not counted) | 115 | 263 | 378 |
| „Потвърдено от юрист“ | 0 | 0 | 0 |

Curated acts only: median time not working 8,7 years over the 168 whose start is known; 80 for over 10 years. Lead with „178 в 49
акта“; use 671 only with „заедно с автоматично изградените актове“.

## Before sending any template

- Swap the placeholders `[…]`. The sender's name and address are the owner's.
- Check the case is still on the site and still „Вероятно“ or better. If a lawyer has confirmed
  it, say „потвърдено от юрист“ instead and drop the tier sentence.
- If the message names an institution's act, the right-of-reply letter (08) must have gone first.
