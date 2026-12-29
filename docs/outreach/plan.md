# Outreach plan: 30.12.2026 – 28.02.2027

Public launch: **Sunday 24.01.2027, 10:00** (moved from 10.01; see „Working days“). The site is
already live at https://koigonapisa.bg; the launch is the day we announce it and the embargo lifts.

Nothing planned for 28–30.12 was sent. This plan starts from there.

## Who it is for, and what we say

„Кой го написа?“ checks whether each cross-reference in Bulgarian law leads to text in force, and
shows the ones that do not. It is Борислав Борисов's personal project. It is most useful to people who
read, write or apply statutes. It is not yet proof of anything for the general public: no lawyer has
confirmed a problem. The most valuable reply to any message before the launch is a lawyer who checks one.

| Audience | One sentence |
|---|---|
| Journalist | В закона пише да се приложи алинея, която Конституционният съд е обявил за противоконституционна; ето случая, броя на „Държавен вестник“ и кой още не го е потвърдил. |
| Lawyer | Вижте дали текстът, който цитирате, е в сила към деня на случая, и кажете дали сме прави за проблемите във вашата област. |
| MP / committee staff | Ето списъка с вероятно неработещи препратки в законите, които комисията води, с броя на „Държавен вестник“ за всяка. |
| Law faculty | Реални казуси по законодателна техника, които студентите могат да проверят по „Държавен вестник“. |
| NGO | Проблеми в законите от вашата област, които един ваш юрист може да потвърди или да отхвърли. |

**What we must not claim**

- That a problem is proved or confirmed. All are „Вероятно“; lawyer-confirmed: 0. The program proves
  that the reference fails *if* the facts were read correctly, not that they were.
- That 178 were all checked against ДВ: it is 172, and an AI did it.
- That a rule is void, a fine is invalid or someone broke the law. A bad reference is often a slip that
  a court reads around. No legal advice.
- That we cover all of Bulgarian law, or that 670 is as well checked as 178 (346 acts are built
  automatically).
- That it is an official source, or a product of Alethia Labs. Alethia Labs provides the hosting and
  support, as the site says.
- That any institution, faculty or bar supports it, until one says so in writing.
- Users, impact or savings: we have no figures.

## Working days: why 10.01 does not hold

Working days, with 31.12 and 01.01 off: 30.12, 04, 05, 06, 07 and 08.01.

- A letter sent on 30.12 has **5** full working days before Sunday 10.01 (04–08.01), or 6 with the day
  it is sent. The rule is 7. Counting 31.12 as a working day still gives only 6 full days.
- Those days do not really count either. **Parliament is in recess from 22 December to 10 January**
  (чл. 39, ал. 2 of its Rules, ДВ, бр. 50/2026, [text](https://kik-info.com/normativna-baza/darzhaven-vestnik/2026/50/)),
  unless it decided otherwise (ал. 3; we found no such decision). A committee asked on 30.12 to answer
  by 08.01 has not had a fair chance.

| Option | For | Against |
|---|---|---|
| **A. Move to Sun 24.01 (recommended)** | 7 working days after the recess: 11–15, 18 and 19.01. Pitches reach newsrooms after the holidays. Two more weeks for the first lawyers to check a problem | Two weeks later |
| B. Keep 10.01, name no act | Keeps the date | Every problem is a line in a named act, so only totals would be left: no case, no story. No newsroom, faculty or lawyer has been written to yet, and briefings would fall in the first week after the holidays |

**Recommendation: A.** The rule was made so that nobody can say we did not ask. Nothing outside depends
on 10.01, because, as far as the repo records, nobody has been told that date. Letters go on 30.12 so that they are first in the queue;
answers are due Tuesday 19.01.

If the letters go out later than 08.01, count 7 full working days after the day of sending for the
answers, and launch on the first Sunday that leaves two more working days for briefings.

## Rules

1. **The owner sends every message.** Nothing is sent, posted or submitted by an agent. An agent
   drafts, updates the figures and `contacts.csv`, and keeps the checklist in #65.
2. **Right of reply first.** No message, post or report names an institution's act before the
   right-of-reply letter ([08](templates/08-right-of-reply.bg.md)) has gone to it: 7 working days
   before launch material, 10 before the „Топ 10“, not counting Parliament's recess.
3. **Only problems at „Вероятно“ or better,** each with the tier sentence. „Топ 10“ items need two
   lawyer confirmations (#66).
4. **Figures from `data/export.json` and the home page,** re-read the day before each send.
5. **Contacts only from each organisation's own site:** institutional addresses or contact pages, no
   personal phones or home addresses. Update `status` in `contacts.csv` the same day.
6. **No donations.** No message asks for financial support. The paid offers in `ready/sales/` are apart from
   this plan: not scheduled, owner decides, and never in the same message as a request to check problems.

## Before the launch

Prep = an agent, who drafts and checks.

| Date | Step | Drafts | Who |
|---|---|---|---|
| Wed 30.12 | Read and send the two right-of-reply letters. Everything below waits for them | [ready/01](ready/01-right-of-reply-transport.md), [02](ready/02-right-of-reply-legal.md) | **Owner** |
| Mon 04.01 | Read the other drafts aloud and change what does not sound right | [ready/](ready/README.md) | **Owner** |
| Tue 05.01 | Five deans; ВАдвС | ready/03–08 | **Owner** |
| Wed 06.01 | Six A-priority NGOs (БХК when its address is found) | ready/09–14 | **Owner** |
| Mon 11.01 | Parliament is back. Check that both committees have the letter; if there is no sign of it, send it once more | ready/01, 02 | **Owner** |
| Tue 12.01 | Regional bar councils; B-priority faculties | 04, 03 | **Owner** |
| Wed 13.01 | Ten media pitches, offering a briefing on 20 or 21.01; B-priority NGOs | ready/16–25; 06 | **Owner** |
| Tue 19.01 | Answers due. Quote them word for word; drop or reword a case if the committee shows it is wrong. One follow-up to deans and NGOs without a reply | – | **Owner** decides; Prep edits |
| Tue 19.01 | Launch check: figures, every link, every case still „Вероятно“ or better, the author's quote in the press release | 01 | Prep checks; **Owner** says go |
| Wed 20.01 – Thu 21.01 | Briefings, 15 minutes each; after each, the press release under embargo | 01 | **Owner** |
| Fri 22.01 | Press release under embargo to the pitched newsrooms that did not take a briefing but agreed to the embargo | 01 | **Owner** |

**Go / no-go on 19.01.** Go if both letters went out by 08.01 and no committee has shown the lead case
to be wrong. If the lead case falls, lead with ЗСВ чл. 201. Lawyer confirmations are not a condition:
with none, every text already says so.

## Launch day: Sunday 24.01

| Time | Step | Template | Who |
|---|---|---|---|
| 10:00 | Embargo lifts. Press release to the B-priority and regional press | 01 | **Owner** |
| 10:00 | Post on the owner's own profile: one case, one link | short form of 01 | **Owner** |
| 10:00 | International note: Lean Zulip, Lexifina (only where the repo invites it), Lean Law Map | 07 | **Owner** |
| all day | Answer questions; log every piece in #65 | – | **Owner**; Prep keeps the log |

## The five weeks after

| Date | Step | Template | Who |
|---|---|---|---|
| Mon 25.01 – Wed 27.01 | Committee letters: the first five (Правни въпроси, Бюджет и финанси, Здравеопазване, Транспорт и съобщения, Околна среда и води), then the rest (#70) | 05 | **Owner**; Prep fills the numbers |
| Mon 25.01 – Fri 05.02 | Lectures and review evenings with the faculties that answered | – | **Owner** |
| Fri 05.02 | „Топ 10“: choose from problems two lawyers have confirmed. Fewer than ten: publish fewer or move the date | – | Prep; **Owner** decides |
| Mon 08.02 | Right of reply to each institution the report names; answers by Fri 19.02 (10 working days) | 08 | **Owner** |
| Thu 11.02 (proposed) | Bug Bounty night in Sofia (#69), only if a faculty or NGO will host it. Decide by 28.01 | – | **Owner** |
| Tue 23.02 – Wed 24.02 | „Топ 10“ embargo briefings | 01 as a model | **Owner** |
| Thu 25.02 | Publish „Топ 10“ (#66) with the answers | – | **Owner** |
| Sun 28.02 | Review: replies, coverage, lawyer checks gained; update #65 and `contacts.csv` | – | Prep; **Owner** reads |

## Contacts

[`contacts.csv`](contacts.csv): 217 rows from each organisation's own site, compiled 22.12.2026. Columns:
`segment, institution, unit, person, contact, source_url, priority, status, notes`.

On 29.12.2026 the first wave and the 26 „not verified“ rows were read again:

- 10 of the 26 now have a usable route: the faculty mailbox for the ВТУ clinic and five ПУ units,
  the general mailbox of МП for the Законодателен съвет, the new address of the Нотариална камара, and
  two that publish only a form or a list (Free Law Project, JURIX).
- 16 stay „not verified“; `notes` says why. The Plovdiv bar and БХК are the two that matter.
- Three first-wave addresses (УНСС, Капитал, БТА) were read on 22.12, but on 29.12 their sites refused
  a scripted check. Open the page before sending.
- The archive and ministry rows now show the letters already sent (`docs/letters/README.md`).
- One person per newsroom. Priority C: likely defunct.
