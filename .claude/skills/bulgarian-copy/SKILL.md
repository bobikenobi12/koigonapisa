---
name: bulgarian-copy
description: Write or edit any Bulgarian text on koigonapisa.bg (apps/web/messages/bg.json, page copy, findings' explanations, emails, README text in Bulgarian). Use before adding or changing a single Bulgarian string. Enforces natural, everyday Bulgarian, minimum text and the project's fixed terms.
---

# Bulgarian copy for koigonapisa.bg

The test for every string is simple: would a Bulgarian write this sentence, unprompted, to a friend
who is a lawyer? If it reads like a translation, rewrite it from the meaning, not from the words.

Two data files hold the details; this skill holds the rules. Read the first before you write:

- `apps/web/lib/glossary/style.json`, for the writer: `rows` (one word per idea, what never to use, why, source), `strings` (the standard loading, empty, error and success texts: copy them as they are), `grammar` (buttons, address, numerals, dates, citations), `translationese` (bad → good), `banned` (what `tests/glossary.test.ts` fails on).
- `apps/web/lib/glossary/terms.json`, for the reader: the plain explanation of every legal and project term. If a page needs a term, link the term; do not explain it again in the page.

## 1. Less text

- Each page has one job. Say it in a title of at most 6 words and, if needed, one sentence under it.
- No eyebrow labels above titles ("Данни" over "Изтегляне на данните"). The navigation already says where you are.
- No lists of everything we check, no "how it works" paragraphs on product pages. Method lives on /metodologia, once.
- Numbers speak; do not explain them in a sentence next to them. A number with a short label beats a paragraph.
- Cut every sentence that does not change what the reader does or believes. Then cut again.
- No "(прегледът предстои)", "(всеки диапазон веднъж, отделно)" style asides. If a caveat matters, it gets its own short sentence in the methodology, not a parenthesis in the hero.

## 2. Sound like Bulgarian, not English

Source: Microsoft, Bulgarian Style Guide (bul-bgr-StyleGuide.pdf, via https://aka.ms/bulgarian-styleguide), §2.1–2.2, §4.1, §5.

- Rewrite, don't translate. The guide asks translators to "rewrite just like you're writing the content yourself", and to remove unnecessary content.
- Everyday words over officialese: "помагам", not "оказвам съдействие"; "вижте", not "направете справка с"; "следващ", not "последващ".
- Active voice and present tense. Passive only when the doer is unknown or unimportant.
- Short sentences, one verb each where possible. No chains of verbal nouns ("извършване на проверка на съответствието на…").
- Address the reader in the polite plural, without pronouns where they can be dropped: "Проверете дали…", not "Проверете дали вие…". Avoid "вашия", "вас" when an article does the job: "Компютърът е открит…", not "Вашият компютър е открит…".
- Questions as real questions: "Искате ли да продължите?", never "Продължаване?".
- Sentence case everywhere: only the first word and proper nouns get a capital. Never Title Case.
- Progress and state (never a button) as a short verbal noun or reflexive verb: "Зареждане…", "Страницата се зарежда".

## 3. Form

- Buttons: the polite imperative ("Проверете", "Търсете", "Копирайте", "Изпратете", "Затворете"). The owner decided this on 27.12.2026; do not turn buttons into verbal nouns ("Проверка", "Копиране"). A short verbal noun is only for progress ("Зареждане…", "Изпращане…"). Set labels stay nouns: "Отказ", "Назад", "Вход", "Изход". Links to places: a noun ("Актове", "Към проблема"). Never "ти" ("Провери", "Копирай").
- Questions take "ли": "Юрист ли сте?", never "Юрист сте?".
- No gender for the reader: "Съгласявам се", not "Съгласен съм".
- After a number, masculine things take the counting form: "2 акта", "5 проблема", "50 члена"; people do not: "двама юристи", "5 юристи". In ICU always `one` and `other`, even when today's number is large.
- Quotation marks: „…“ (low-high). Never "…" or «…».
- Dash: " – " (en dash with spaces), never "—". Ranges too: "чл. 177 – 178", "2000 – 2010 г." (Официален правописен речник 2012, т. 103.4; the laws write them the same way).
- Thousands: a space (12 345), decimal comma (99,1). Dates: 15.12.2026 or 15 декември 2026 г.
- Legal citations follow Bulgarian legal usage: "чл. 84а, ал. 4, т. 1", "ДВ, бр. 109 от 2020 г." (or "ДВ, бр. 109/2020" in tables).
- Foreign tech words in Cyrillic and separate: имейл, уеб сайт, онлайн. Keep "Lean 4", "JSON", "API", "SQLite" as they are.

## 4. Fixed terms

Use these and nothing else for the same idea. If a new term is needed, add it here first.

| Idea | Use | Never |
|---|---|---|
| a citation of another provision | препратка | референция, линк (in legal sense) |
| provision | разпоредба (член, алинея, точка when specific) | норма (unless a lawyer quotes it), единица, юнит |
| a reference that leads to nothing valid | неработеща препратка | мъртва препратка, счупена връзка, счупване |
| a reported problem with one reference | проблем (or неработеща препратка) | находка |
| kind: target never existed | няма такава разпоредба | несъществуваща цел |
| kind: target repealed | сочи към отменена разпоредба | отменена цел |
| kind: target renumbered, now another text | сочи към друга разпоредба след преномериране | пренасочена |
| kind: target not yet in force | още не е в сила | |
| kind: struck down by the Constitutional Court | обявена за противоконституционна (КС) | |
| kind: number held by two provisions | двусмислен номер | |
| a provision refers to another | препраща към (разпоредбата препраща, препратката сочи към) | праща към |
| the scale of tiers | степен на сигурност; as a label: Сигурност | ниво на сигурност |
| struck out by an amending law | заличено | махнато |
| a lawyer whose register entry was checked | юрист с проверено вписване | проверен юрист |
| an answer that counts | отговорът се зачита | брои се |
| the lawyer's three answers | Препратката не работи / Препратката работи / Не мога да преценя | Да, не работи / Не, работи |
| cloud КЕП | облачен КЕП | КЕП в облака |
| an email message | имейл | писмо |
| an act assembled by the program | автоматично (label); акт, сглобен автоматично | автоматичен акт (in a sentence) |
| needs JavaScript | нужен е JavaScript | иска JavaScript |
| an article of an EU regulation | чл. 6, пар. 1, б. „а“ от Регламент (ЕС) … | ал. |
| tier proven | потвърдено от юрист | доказано |
| tier probable | вероятно | |
| tier signal | за проверка | сигнал |
| the Lean 4 check | машинно проверено (Lean 4 named once, in methodology) | ядрото, теорема (outside methodology) |
| Държавен вестник | „Държавен вестник“, in quotes; ДВ in citations and tables | without quotes |
| kind: secondary act whose legal basis is gone | подзаконов акт без основание | делегация без основание |
| what the rule returns | резултат | присъда, вердикт |
| compared with ДВ | сверено с ДВ | проверено срещу ДВ |
| a hyperlink | връзка | линк, препратка |
| consolidated text | консолидиран текст | консолидация (as a thing the reader sees) |
| act | акт (закон, кодекс, правилник when specific) | |

## 5. Before / after

| Before | After |
|---|---|
| Последни счупвания | Последни неработещи препратки |
| Към класацията | Всички актове |
| {deliberate} умишлени препратки, извън броя | (drop from the hero; explain on /metodologia) |
| Проверени от ядрото на Lean 4 · … | Машинно проверени. Данни към {date}. |
| Изтегляне на данните (with eyebrow „Данни“) | Данни |

## 6. Process

1. Write the English meaning first in one line, then write Bulgarian from that meaning.
2. Read the Bulgarian aloud. Anything you would not say, rewrite.
3. Look the idea up in `style.json`; add a row there if it is new. Then run `npx vitest run tests/glossary.test.ts tests/copy-terms.test.ts` in apps/web. The test reads the messages, the glossary and the sentences written in lib/*.ts. When you decide that a form is wrong, ban it there; there are no exceptions lists.
4. Count: a page's strings should fit on one screen of bg.json. If not, cut.
5. A native speaker (the project owner) reviews every changed string before it ships; list changed keys with old → new in the PR or issue.

## 7. What a lawyer signs under

A lawyer answers with their name on it, so every button and consent on /za-yuristi says in full what it
asserts: read it alone, without the question above it. "Препратката не работи", never "Да". Legal
consequences (consent, publication, what is stored) are stated once, exactly, with the article.
