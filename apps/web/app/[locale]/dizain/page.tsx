// SPDX-FileCopyrightText: 2026 Borislav Borisov
// SPDX-License-Identifier: AGPL-3.0-only

import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import type { ReactNode } from "react";
import { DayScope } from "@/components/day";
import { Found } from "@/components/search/marked";
import { SiteMark } from "@/components/site-mark";
import { Kbd } from "@/components/ui/a11y";
import { Button, ButtonLink, IconButton } from "@/components/ui/button";
import { Card, EntryTile } from "@/components/ui/card";
import { ActName, CiteChip, CiteLink, CiteText } from "@/components/ui/cite";
import { Compare } from "@/components/ui/compare";
import { CopyButton, PrintButton, ShareButton } from "@/components/ui/copy-button";
import { DateField } from "@/components/ui/date-field";
import { Checkbox, ChoiceGroup, Field, Input, Radio, SearchInput, Select } from "@/components/ui/field";
import { BarList, Facts, Figure, Figures } from "@/components/ui/figure";
import { FileField } from "@/components/ui/file-field";
import { FilterBar, MultiSelect } from "@/components/ui/filter-bar";
import { Icon, ICON_NAMES } from "@/components/ui/icon";
import { InForceStrip } from "@/components/ui/in-force-strip";
import { Inspect, type InspectItem } from "@/components/ui/inspector";
import { LawQuote, ProvisionText } from "@/components/ui/law";
import { LawText } from "@/components/ui/law-text";
import { versionText } from "@/lib/legal/text-table";
import { Band, Columns, ListHead, Meta, PageHead, Rows, Section, Wrap } from "@/components/ui/layout";
import { TextLink } from "@/components/ui/link";
import { Badge, RedRing, RingedText, Stamp, StateMark, Strike, TierMark } from "@/components/ui/marks";
import { ActiveFilters, Breadcrumb, ChipLink, Code, Disclosure, Pagination, Segmented, TabLinks } from "@/components/ui/navigation";
import { NoJs, Notice, TrustBoundary } from "@/components/ui/notice";
import { Popover } from "@/components/ui/popover";
import { ThemeButton, WordsSwitch } from "@/components/ui/prefs";
import { RefMap } from "@/components/ui/ref-map";
import { Busy, EmptyState, SkeletonBlock } from "@/components/ui/states";
import { Table } from "@/components/ui/table";
import { Explained, GlossaryTerm } from "@/components/ui/term";
import { TimelineScrubber, type TimeStop } from "@/components/ui/timeline-scrubber";
import { DiffLegend, WordDiff } from "@/components/ui/word-diff";
import { num } from "@/lib/ui/num";
import { headlineMap } from "@/lib/ui/ref-map-data";
import { UI_STATES } from "@/lib/ui/state";
import { ButtonStates, Controls, Errors, LongText, Windows } from "./live";

/**
 * The living style guide (docs/DESIGN.md): every token and component in every state, on real texts.
 * For whoever builds the site: not in the navigation, the sitemap or the search engines. Its
 * sentences are examples, so they are written here and not in messages/bg.json.
 */
export const metadata: Metadata = { title: "Дизайн", robots: { index: false, follow: false } };

const COLOURS = [
  ["paper", "страница"], ["sheet", "лист, поле"], ["news", "лента"], ["ink", "текст"], ["ink-2", "втори текст"], ["ink-3", "дребен текст"],
  ["rule", "тънка линия"], ["line", "рамка на поле"], ["red", "не работи"], ["red-soft", "фон на махнато"], ["blue", "връзка, избрано, фокус"], ["blue-soft", "фон на добавено"],
  ["amber", "още не, внимание"], ["amber-soft", "фон на внимание"], ["mark", "намерена дума"],
] as const;

const TYPE = [
  ["text-display", "font-serif", "Заглавие на страница"], ["text-title", "font-serif", "Заглавие на част"], ["text-item", "font-serif", "Заглавие на ред"], ["text-figure", "font-serif", "62 545"],
  ["text-deck", "font-sans", "Едно изречение под заглавието"], ["text-law", "font-serif", "Текст на закона, 20 px"], ["text-law-sm", "font-serif", "Текст на закона в карта"],
  ["text-ui", "font-sans", "Всичко друго, 17 px"], ["text-small", "font-sans", "Дати, бележки, 15 px"], ["text-tiny", "font-sans", "Години по ос, 14 px, най-малкото"], ["text-code", "font-mono", "theorem f_zdvp : check = .defect .voided"],
] as const;

const ZDVP = { short: "ЗДвП", title: "Закон за движението по пътищата" };
const ZANN = { short: "ЗАНН", title: "Закон за административните нарушения и наказания" };
/** A text with a table, as the export writes it (docs/DATA-CONTRACT.md); the numbers are only an example. */
const SPEEDS = [
  "При избиране скоростта на движение на водача на пътно превозно средство е забранено да превишава следните стойности на скоростта в km/h:",
  "Пътно превозно средство | Населено място | Извън населено място | Скоростен път | Автомагистрала",
  "Категория А | 50 | 80 | 90 | 100",
  "Категория В | 50 | 90 | 120 | 140",
  "Самоходни машини по чл. 22 | 40 | 40 | – | –",
].join("\n");
/** Two rows of names, a merged name and a row merged over the whole width, as a version's `tables` tells them. */
const MERGED = versionText({
  text: "Таблица с обединени клетки:\nВид превозно средство | Допустима маса в тонове | | Забележка\n| с две оси | с три оси |\nРаздел I. Товарни автомобили | | |\nКамион | 18 | 25 | без ремарке\nВлекач | 18 | 26 |\nРаздел II. Автобуси | | |\nАвтобус | 19,5 | 26 | градски",
  tables: [{ line: 1, rows: 7, columns: 4, header: 2 }],
})!;
const SPEEDS_NEW = SPEEDS.replace("| 100", "| 130").replace("Самоходни", "Мотокари | – | – | – | –\nСамоходни");
const DEAD = "Не подлежат на обжалване наказателни постановления и електронни фишове, с които е наложена глоба до 50 лв. включително.";
const OLD = "За нарушенията по този закон не се прилагат чл. 28 и 58г от Закона за административните нарушения и наказания.";
const NEW = "За нарушенията по този закон не се прилагат чл. 58г от Закона за административните нарушения и наказания.";

const ITEMS: Record<string, InspectItem> = {
  "189-1": { title: "чл. 189, ал. 1 ЗДвП", act: ZDVP.title, state: "live", text: "Актовете, с които се установяват нарушенията по този закон, се съставят от длъжностните лица на службите за контрол, предвидени в този закон.", facts: [{ label: "В сила от", value: "01.09.1999" }], href: "/akt/zdvp/chl-189/al-1" },
  "189-13": { title: "чл. 189, ал. 13 ЗДвП", act: ZDVP.title, state: "voided", tier: "probable", text: DEAD, facts: [{ label: "Обявена за противоконституционна", value: "Решение № 1 от 2012 г., ДВ, бр. 20 от 2012 г." }], href: "/akt/zdvp/chl-189/al-13", more: { href: "/nahodka/zdvp-chl-189e-al-13--r4", label: "Вижте проблема" } },
};

const ISSUES: [string, string, number][] = [
  ["1999-04-02", "ДВ, бр. 20 от 1999 г.", 190], ["2002-05-03", "ДВ, бр. 43 от 2002 г.", 46], ["2005-01-11", "ДВ, бр. 6 от 2005 г.", 12], ["2007-06-26", "ДВ, бр. 51 от 2007 г.", 61], ["2009-10-13", "ДВ, бр. 81 от 2009 г.", 9],
  ["2010-07-02", "ДВ, бр. 51 от 2010 г.", 38], ["2011-02-01", "ДВ, бр. 10 от 2011 г.", 24], ["2012-03-09", "ДВ, бр. 20 от 2012 г.", 1], ["2013-07-26", "ДВ, бр. 68 от 2013 г.", 5], ["2015-12-22", "ДВ, бр. 101 от 2015 г.", 30],
  ["2017-01-26", "ДВ, бр. 9 от 2017 г.", 52], ["2018-12-18", "ДВ, бр. 105 от 2018 г.", 44], ["2020-12-22", "ДВ, бр. 109 от 2020 г.", 19], ["2023-10-13", "ДВ, бр. 86 от 2023 г.", 33], ["2025-05-09", "ДВ, бр. 38 от 2025 г.", 1], ["2025-08-05", "ДВ, бр. 64 от 2025 г.", 57],
];
const STOPS: TimeStop[] = ISSUES.map(([day, label, changed]) => ({ day, label, changed }));

/** The same parts on light and on dark paper, side by side. */
function BothThemes({ children }: { children: ReactNode }) {
  return (
    <div className="grid lg:grid-cols-2">
      <div data-theme="light" className="min-w-0 border border-rule bg-paper p-5 text-ink lg:border-r-0">{children}</div>
      <div data-theme="dark" className="min-w-0 border border-rule bg-paper p-5 text-ink">{children}</div>
    </div>
  );
}

function Marks() {
  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap gap-x-5 gap-y-2"><TierMark tier="proven" /><TierMark tier="probable" /><TierMark tier="signal" /></div>
      <div className="flex flex-wrap gap-x-5 gap-y-2">{UI_STATES.map((s) => <StateMark key={s} state={s} />)}<StateMark state="repealed">отменен</StateMark></div>
      <div className="flex flex-wrap items-center gap-3"><Badge>Кодекс</Badge><Badge look="count">12</Badge><Badge look="red">3 проблема</Badge></div>
      <div className="flex flex-wrap items-center gap-4"><Stamp>противоконституционна, ДВ, бр. 20 от 2012 г.</Stamp><Stamp grey>за проверка</Stamp></div>
      <LawQuote small>се прилагат разпоредбите на <RedRing text="чл. 189, ал. 13" /> и <RedRing text="чл. 4" />, както и на <RedRing text="чл. 189, ал. 1 – 3 и ал. 13 – 16 от този закон" />. <Strike text="Глоба до 50 лв." /></LawQuote>
      <LawQuote small>Текст с <CiteLink href="/dizain" state="live">работеща</CiteLink>, <CiteLink href="/dizain" state="repealed">неработеща</CiteLink>, <CiteLink href="/dizain" state="pending">бъдеща</CiteLink>, <CiteLink href="/dizain" state="unknown">неясна</CiteLink> и <CiteLink href="/dizain">непроверена</CiteLink> препратка.</LawQuote>
      <div className="flex flex-wrap gap-2.5"><CiteChip href="/dizain" state="live">чл. 189з ЗДвП</CiteChip><CiteChip href="/dizain" state="voided">чл. 189, ал. 13 ЗДвП</CiteChip><CiteChip state="pending">чл. 12 ЗСВ</CiteChip></div>
    </div>
  );
}

function ButtonsAll() {
  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap gap-3"><Button variant="primary">Проверете</Button><Button icon="copy">Копирайте цитата</Button><Button variant="quiet" icon="download">Изтеглете</Button><Button variant="danger">Изтрийте</Button></div>
      <div className="flex flex-wrap gap-3"><Button variant="primary" state="pending" stateLabel="Проверяваме…">Проверете</Button><Button state="success" stateLabel="Копирано">Копирайте</Button><Button state="failed" stateLabel="Не се получи">Изпратете</Button><Button disabled>Изпратете</Button></div>
      <div className="flex flex-wrap items-center gap-3"><Button size="sm">Малък</Button><Button size="lg" variant="primary">Голям</Button><IconButton icon="print" label="Отпечатайте" framed /><IconButton icon="share" label="Споделете" /><IconButton icon="close" label="Затворете" disabled /></div>
    </div>
  );
}

function Logo({ size, mono }: { size: string; mono?: boolean }) {
  return <span className={`k-brand ${size}`}><SiteMark mono={mono} /><span>Кой го написа?</span></span>;
}

function LogoRules() {
  return (
    <div className="mt-5 grid gap-6 lg:grid-cols-2">
      <dl className="grid content-start gap-3">
        <div><dt className="font-semibold">Какво е</dt><dd>Параграф, чиято долна извивка е паднала: препратка, която не води до нищо.</dd></div>
        <div><dt className="font-semibold">Въздух</dt><dd>Една ширина на знака от всички страни.</dd></div>
        <div><dt className="font-semibold">Най-малко</dt><dd>Знакът: 20 px височина. Иконата има своя рисунка и стига до 16 px. Името: 19 px.</dd></div>
        <div><dt className="font-semibold">Цветове</dt><dd>Знакът и името са в цвета на текста (ink), само извивката е червена (red). На един цвят всичко е ink.</dd></div>
      </dl>
      <div className="grid content-start gap-3">
        <div><h3 className="font-semibold">Така</h3><ul className="list-disc pl-5"><li>знакът стои върху реда на името, извивката пада под него</li><li>червеното е само едно, затова въпросителният знак е ink</li><li>сам, когато името вече е наблизо: раздел на браузъра, икона</li></ul></div>
        <div><h3 className="font-semibold">Не така</h3><ul className="list-disc pl-5"><li>друг цвят, сянка, рамка или наклон</li><li>извивката върната на мястото ѝ или нарисувана отделно</li><li>като знак за проблем в текста: за това е StateMark</li></ul></div>
      </div>
    </div>
  );
}

export default async function DesignPage({ params }: { params: Promise<{ locale: string }> }) {
  setRequestLocale((await params).locale);
  const seen = new Set<string>();
  const map = headlineMap();
  return (
    <>
      <Wrap>
        <PageHead
          trail={<Breadcrumb items={[{ href: "/", label: "Начало" }, { href: "/za-proekta", label: "За проекта" }]} />}
          title="Дизайн: всичко, от което се правят страниците"
          deck="Всяка част с всичките ѝ състояния, върху истински текстове. Правилата са в docs/DESIGN.md."
          aside={<span className="flex flex-wrap items-center gap-x-3"><WordsSwitch /><ThemeButton words /></span>}
        />

        <Section id="logo" title="Лого">
          <BothThemes>
            <div className="grid gap-6">
              <Logo size="text-[2rem] sm:text-[2.5rem]" />
              <div className="flex flex-wrap items-center gap-x-8 gap-y-4"><Logo size="" /><Logo size="" mono /></div>
              <div className="flex items-end gap-6"><SiteMark className="h-24 w-auto" /><SiteMark className="h-12 w-auto" /><SiteMark className="h-8 w-auto" /><SiteMark className="h-5 w-auto" /></div>
              <div className="flex items-end gap-6"><SiteMark icon className="h-24 w-auto" /><SiteMark icon className="h-12 w-auto" /><SiteMark icon className="h-8 w-auto" /><SiteMark icon className="h-4 w-auto" /><span className="text-small text-ink-2">иконата: раздел на браузъра, начален екран</span></div>
            </div>
          </BothThemes>
          <LogoRules />
        </Section>

        <Section id="tsvetove" title="Цветове">
          <BothThemes>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-2.5 sm:grid-cols-3">
              {COLOURS.map(([name, use]) => (
                <li key={name} className="flex items-center gap-2.5 text-small">
                  <i className="size-9 flex-none border border-line" style={{ background: `var(--${name})` }} />
                  <span className="min-w-0"><b className="block font-semibold">{name}</b><span className="text-ink-2">{use}</span></span>
                </li>
              ))}
            </ul>
          </BothThemes>
        </Section>

        <Section id="pismo" title="Писмо">
          <Rows tight>
            {TYPE.map(([size, face, sample]) => (
              <li key={size} className="grid items-baseline gap-x-6 sm:grid-cols-[11rem_minmax(0,1fr)]">
                <span className="text-small text-ink-2">{size}</span>
                <span className={`${size} ${face}`}>{sample}</span>
              </li>
            ))}
          </Rows>
        </Section>

        <Section id="znatsi" title="Знаци: сигурност, състояние, червен молив"><BothThemes><Marks /></BothThemes></Section>

        <Section id="butoni" title="Бутони и връзки">
          <BothThemes><ButtonsAll /></BothThemes>
          <div className="mt-6 grid gap-5">
            <ButtonStates />
            <div className="flex flex-wrap items-start gap-3"><CopyButton text="чл. 189з ЗДвП">Копирайте цитата</CopyButton><ShareButton url="/dizain" title="Дизайн" /><PrintButton>Отпечатайте</PrintButton><ButtonLink href="/proveri" variant="primary" icon="check">Към проверката</ButtonLink></div>
            <p>Връзка <TextLink href="/aktove">в изречение</TextLink>, <TextLink look="action" href="/aktove">връзка за действие</TextLink>, <TextLink look="quiet" href="/aktove">тиха връзка</TextLink> и <TextLink href="https://dv.parliament.bg">връзка навън</TextLink>. Клавиш: <Kbd>⌘K</Kbd></p>
          </div>
        </Section>

        <Section id="rechnik" title="Обяснени думи и „Без съкращения“">
          <Columns split="half">
            <p className="text-deck"><Explained seen={seen} text="Проблемът е вероятен, докато юрист не го потвърди. Всяка препратка сочи към разпоредба, чийто текст сме сверили с ДВ." /> Дума от речника: <GlossaryTerm id="prenomerirane">преномерирана</GlossaryTerm>.</p>
            <p className="text-deck"><CiteText label="чл. 189, ал. 13 от ЗДвП" act={ZDVP} /> препраща към <CiteText label="чл. 58г" act={ZANN} />. Вижте и <ActName act={ZDVP} />. <Popover trigger="Обяснение" title="Малка карта">Отваря се с докосване и се затваря с Esc.</Popover></p>
          </Columns>
        </Section>

        <Section id="poleta" title="Полета">
          <Columns split="half">
            <div className="grid grid-cols-1 content-start gap-5">
              <SearchInput big label="Търсене" placeholder="чл. 45 ЗЗД"><Button variant="primary">Търсете</Button></SearchInput>
              <SearchInput label="Име на акта" placeholder="Име или съкращение" />
              <Field label="Препратка" hint="Както е в документа.">{(f) => <Input {...f} placeholder="чл. 189з ЗДвП" />}</Field>
              <Field label="Имейл" error="Проверете това поле.">{(f) => <Input {...f} type="email" defaultValue="ivanova@" />}</Field>
              <div><label htmlFor="d-file" className="k-label">Подписан файл</label><FileField id="d-file" button="Изберете файл" empty="Няма избран файл" /></div>
              <div className="flex flex-wrap gap-4">
                <DateField label="Към дата" optional="по желание" name="den" defaultDay="2014-05-12" min="1991-07-13" max="2026-12-19" />
                <Field label="Вид">{(f) => <Select {...f}><option>Всички</option><option>Закон</option><option>Кодекс</option></Select>}</Field>
                <Field label="Изключено">{(f) => <Input {...f} disabled defaultValue="не се променя" />}</Field>
              </div>
            </div>
            <div className="grid grid-cols-1 content-start gap-5">
              <ChoiceGroup legend="Работи ли препратката?" row><Radio box name="d-ok" defaultChecked>Да</Radio><Radio box name="d-ok">Не</Radio><Radio box name="d-ok">Не мога да преценя</Radio></ChoiceGroup>
              <ChoiceGroup legend="Покажете" error="Изберете поне едно."><Checkbox defaultChecked hint="Проверени машинно, още без юрист">Вероятни</Checkbox><Checkbox>За проверка</Checkbox><Checkbox disabled>Потвърдени от юрист</Checkbox></ChoiceGroup>
              <LongText />
              <Controls />
            </div>
          </Columns>
        </Section>

        <Section id="razporedba" title="Разпоредба: кой го написа и бележка в полето">
          <Inspect items={ITEMS}>
            <ProvisionText
              rows={[
                { id: "al-12", marker: "(12)", text: <>За нарушенията по този член се съставя акт от длъжностните лица по <CiteLink href="/akt/zdvp/chl-189/al-1" state="live" inspect="189-1">чл. 189, ал. 1</CiteLink>.</>, blame: { issue: "ДВ, бр. 105/2018", by: "§ 16 ЗИД на ЗДвП", href: "/akt/zdvp/izmenenia", age: 3 } },
                { id: "al-13", target: true, marker: "(13)", text: <>За съставените актове и издадените наказателни постановления по този член се прилагат разпоредбите на <CiteLink href="/akt/zdvp/chl-189/al-13" state="voided" inspect="189-13">чл. 189, ал. 1 – 3 и ал. 13 – 16</CiteLink>.</>, blame: { issue: "ДВ, бр. 105/2018", same: true, age: 3 }, note: <><b>Не работи една от седемте.</b> Алинея 13 е обявена за противоконституционна през 2012 г., шест години преди да я цитират тук.</> },
                { id: "al-14", marker: "(14)", text: "Наказва се с глоба:", items: [{ marker: "1.", text: "водач, който не е заплатил дължимата такса;" }, { marker: "2.", text: "собственик, който е допуснал движението на превозното средство." }], blame: { issue: "ДВ, бр. 64/2025", by: "§ 41 ЗИД на ЗДвП", href: "/akt/zdvp/izmenenia", age: 4 } },
                { id: "al-15", marker: "(15)", text: <Strike text="Глоба до 50 лв. не подлежи на обжалване." />, blame: { issue: "ДВ, бр. 20/2012", by: "Решение № 1 на КС", age: 1, dead: true }, note: <StateMark state="voided" /> },
              ]}
            />
          </Inspect>
        </Section>

        <Section id="tablitsa-v-teksta" title="Таблица в текста на закона">
          <div className="grid grid-cols-1 gap-8">
            <ProvisionText rows={[{ marker: "(1)", block: true, text: <LawText text={SPEEDS} label="чл. 21, ал. 1 от ЗДвП" draw={(a, b) => { const cite = "чл. 22"; const at = SPEEDS.indexOf(cite); return at < a || at >= b ? SPEEDS.slice(a, b) : <>{SPEEDS.slice(a, at)}<CiteLink href="/dizain" state="repealed">{cite}</CiteLink>{SPEEDS.slice(at + cite.length, b)}</>; }} /> }]} />
            <div><DiffLegend /><WordDiff small before={SPEEDS} after={SPEEDS_NEW} label="чл. 21, ал. 1 от ЗДвП" className="mt-3 max-w-[46em]" /></div>
            <Compare
              from={{ title: "чл. 182, ал. 1 ЗДвП", children: <LawQuote small><RingedText before={`${SPEEDS.slice(0, SPEEDS.indexOf("\n"))}\nПревозно средство | Населено място\n… | …\nСамоходни машини | 40, освен по `} match="чл. 22" after="" /></LawQuote> }}
              to={{ title: "чл. 21, ал. 1 ЗДвП", children: <LawQuote small><Strike text={SPEEDS} label="чл. 21, ал. 1 от ЗДвП" /></LawQuote>, foot: <Stamp>отменена, ДВ, бр. 1 от 2026 г.</Stamp> }}
            />
            <LawQuote small label="приложение № 2, т. 2" className="max-w-[38em]">{"Таблица без имена на колоните:\n– мъжки, селекционно | – от 1 май до 30 октомври\n– мъжки, трофейно | – от 1 юли до 30 октомври\n– женски и приплоди | – от 1 септември до 30 октомври"}</LawQuote>
            <LawQuote small label="приложение № 3" className="max-w-[38em]">{"Таблица с празни клетки и по-къс ред:\nВид услуга | Дни | Човека | Цени в евро\n1. Трансфер | | |\n2. Нощувка | 2 | | 80\nОбщо: |"}</LawQuote>
            <LawQuote small label="приложение № 1" className="max-w-[46em]">{MERGED}</LawQuote>
            <Rows tight><li><Found label="чл. 21, ал. 1" text={"Превозно средство | Населено място | Извън населено място\nКатегория А | 50 | 80"} marks={[[58, 67]]} /></li></Rows>
          </div>
        </Section>

        <Section id="problem" title="Проблем: двата текста и връзката между тях">
          <Compare
            from={{ label: "Препраща, в сила от 01.01.2019", title: <CiteText label="чл. 189е, ал. 13" act={ZDVP} />, children: <LawQuote small>…издадените наказателни постановления по този член се прилагат разпоредбите на чл. 189, ал. 1 – 3 и <RedRing text="ал. 13" /> – 16.</LawQuote>, foot: <StateMark state="live" /> }}
            to={{ label: "Към", title: <CiteText label="чл. 189, ал. 13" act={ZDVP} />, children: <LawQuote small><Strike text={DEAD} /></LawQuote>, foot: <Stamp>противоконституционна, ДВ, бр. 20 от 2012 г.</Stamp> }}
            then={<p><b className="font-semibold">Какво следва:</b> глоба до 50 лв. може да се обжалва. Алинея 13, която го забраняваше, не се прилага от 13.03.2012.</p>}
          />
          <div id="v-sila" className="mt-8 scroll-mt-24">
            <InForceStrip
              from="2005-01-01" to="2026-12-19" mark={{ day: "2019-01-01", label: "не работи от 01.01.2019" }}
              rows={[
                { key: "a", label: "чл. 189е, ал. 13", small: "препраща", spans: [{ from: "2018-12-18", to: "2019-01-01", state: "soon" }, { from: "2019-01-01", state: "cites" }] },
                { key: "b", label: "чл. 189, ал. 13", small: "към нея води", spans: [{ from: "2005-01-01", to: "2011-02-05", state: "other" }, { from: "2011-02-05", to: "2012-03-13", state: "live" }, { from: "2012-03-13", state: "dead" }] },
              ]}
            />
          </div>
          <div className="mt-8">
            <Compare broken={false} from={{ title: "чл. 189з ЗДвП", children: <LawQuote small>{NEW}</LawQuote> }} to={{ title: "чл. 58г ЗАНН", children: <LawQuote small>Наказващият орган издава наказателно постановление…</LawQuote>, foot: <StateMark state="live" /> }} />
          </div>
        </Section>
      </Wrap>

      <Band className="mt-12">
        <h2 className="mb-4 text-title">Законът към друг ден</h2>
        <DayScope asOf="2026-12-19"><TimelineScrubber stops={STOPS} from="1999-04-02" asOf="2026-12-19" path="/dizain" /></DayScope>
      </Band>

      <Wrap>
        <Section id="razliki" title="Разлики дума по дума" action={<DiffLegend />}><WordDiff before={OLD} after={NEW} className="max-w-[42em]" /></Section>

        <Section id="karta" title="Карта на препратките"><RefMap acts={map} /></Section>

        <Section id="nachalo-na-spisak" title="Начало на списък" action={<TextLink look="action" href="/aktove">Всички актове</TextLink>}>
          <ListHead as="p" title="Актове" count="588 акта" />
        </Section>

        <Section id="tablitsa" title="Таблица" action={<TextLink look="action" href="/aktove">Всички актове</TextLink>}>
          <Table
            caption="Актове с най-много проблеми"
            testId="results"
            columns={[{ key: "act", label: "Акт", sort: { href: "/dizain?podredba=akt" } }, { key: "refs", label: "Препратки", num: true, sort: { href: "/dizain?podredba=refs", dir: "desc" } }, { key: "bad", label: "Проблеми", num: true, sort: { href: "/dizain?podredba=bad" } }, { key: "last", label: "Последно изменен" }]}
            rows={map.slice(0, 5).map((a) => ({ key: a.slug, cells: [<TextLink key="a" look="quiet" href={`/akt/${a.slug}`} className="font-semibold">{a.title}</TextLink>, num(a.refs), num(a.problems.length), "05.08.2025"] }))}
            foot={["Общо", num(map.slice(0, 5).reduce((n, a) => n + a.refs, 0)), map.slice(0, 5).reduce((n, a) => n + a.problems.length, 0), ""]}
          />
          <div className="mt-6"><Pagination paged={{ page: 4, pages: 12, total: 588, from: 151, to: 200 }} href={(n) => `/dizain?str=${n}`} /></div>
        </Section>

        <Section id="spisak" title="Списък с филтри">
          <FilterBar action="/dizain" label="Филтри" count={2} lead={<SearchInput label="Име на акта" name="q" placeholder="Име или съкращение" />}>
            <MultiSelect name="tip" label="Вид" selected={["zakon", "kodeks"]} options={[{ value: "zakon", label: "Закон", count: 412 }, { value: "kodeks", label: "Кодекс", count: 18 }, { value: "naredba", label: "Наредба", count: 97 }]} />
            <MultiSelect name="problemi" label="Проблеми" selected={[]} options={[{ value: "da", label: "С проблеми", count: 61 }, { value: "ne", label: "Без проблеми", count: 466 }]} />
            <Select name="red" aria-label="Подредба" className="sm:!w-auto"><option>Най-много проблеми</option><option>По азбучен ред</option></Select>
          </FilterBar>
          <div className="my-4"><ActiveFilters clearHref="/dizain" items={[{ key: "z", label: "Закон", href: "/dizain?tip=kodeks" }, { key: "k", label: "Кодекс", href: "/dizain?tip=zakon" }]} /></div>
          <Busy on={false}>
            <Rows>
              <li><h3 className="text-item"><TextLink look="quiet" href="/nahodka/zdvp-chl-189e-al-13--r4">Препраща към алинея, която не се прилага от 2012 г.</TextLink></h3><Meta className="mt-1.5"><TierMark tier="probable" /><span>чл. 189е, ал. 13 ЗДвП</span><span>не работи от 01.01.2019</span></Meta></li>
              <li><h3 className="text-item"><TextLink look="quiet" href="/nahodka/tz-chl-47-al-5--r1">Срокът „по чл. 4“ води към отменен член</TextLink></h3><Meta className="mt-1.5"><TierMark tier="signal" /><span>чл. 47, ал. 5 ТЗ</span><StateMark state="repealed" /></Meta></li>
            </Rows>
          </Busy>
          <div className="mt-6 grid gap-5">
            <div className="flex flex-wrap items-center gap-2"><ChipLink href="/dizain?kind=1" current count={214}>Отменени</ChipLink><ChipLink href="/dizain?kind=2" count={37}>Противоконституционни</ChipLink><ChipLink href="/dizain?kind=3" count={12}>Преномерирани</ChipLink></div>
            <TabLinks label="Изгледи" current="text" items={[{ key: "text", href: "/dizain", label: "Текст" }, { key: "problems", href: "/dizain?izgled=2", label: "Проблеми", count: 26 }, { key: "changes", href: "/dizain?izgled=3", label: "Промени", count: 148 }]} />
            <div><Segmented label="Как да се покаже" current="diff" items={[{ key: "text", href: "/dizain", label: "Текст" }, { key: "diff", href: "/dizain?v=diff", label: "Разлики" }]} /></div>
          </div>
        </Section>

        <Section id="chisla" title="Числа, карти, вход">
          <Figures><Figure value={62545} href="/aktove">препратки в действащия текст</Figure><Figure value={263} tone="dead" href="/aktove">вероятни проблема</Figure><Figure value={49}>акта, проверени изцяло</Figure><Figure value="0,4 %">от препратките</Figure></Figures>
          <div className="mt-7 grid gap-3.5 md:grid-cols-3">
            <EntryTile href="/proveri/np" icon="doc" title="Получихте ли глоба?">Проверете наказателното постановление</EntryTile>
            <EntryTile href="/proveri" icon="quote" title="Цитирате ли закон?">Проверете препратката</EntryTile>
            <EntryTile href="/aktove" icon="clock" title="Какъв е бил текстът?">Изберете ден</EntryTile>
          </div>
          <Columns split="half" className="mt-7">
            <BarList items={[{ key: "1", label: "Сочи към отменена разпоредба", value: 141, href: "/aktove" }, { key: "2", label: "Няма такава разпоредба", value: 88, href: "/aktove" }, { key: "3", label: "Обявена за противоконституционна", value: 9, href: "/aktove" }]} />
            <Card><Facts items={[{ key: "1", label: "Обнародван", value: "ДВ, бр. 20 от 1999 г." }, { key: "2", label: "Последно изменен", value: "ДВ, бр. 64 от 2025 г." }, { key: "3", label: "Препратки", value: "3 184" }]} /></Card>
          </Columns>
        </Section>

        <Section id="belezhki" title="Бележки и граница на доказаното">
          <div className="grid gap-4">
            <Notice testId="notice">Нямаме текста преди 02.04.1999. Показваме първия, който имаме.</Notice>
            <Notice tone="info" title="Проверено от ИИ">Изкуствен интелект е сравнил текста с „Държавен вестник“. Юрист още не го е потвърдил.</Notice>
            <Notice tone="warning" title="Срокът тече">Постановлението се обжалва до 14 дни от връчването.</Notice>
            <TrustBoundary title="Какво е доказано и какво не"><p>Доказано е, че при тези текстове и дати препратката води към алинея, която не се прилага. Не е доказано, че текстовете са прочетени вярно от „Държавен вестник“. Това го проверяват хора.</p></TrustBoundary>
            <NoJs>Без JavaScript датата се избира с полето и бутона „Покажете“.</NoJs>
            <div>
              <Disclosure row summary="Как решавате, че препратка не работи?" note="3 изречения"><p>Сравняваме деня, в който се чете законът, с дните, в които е действал цитираният текст.</p></Disclosure>
              <Disclosure row summary="Кой проверява това?"><p>Юристи с електронен подпис.</p></Disclosure>
              <Disclosure summary="Покажете доказателството"><Code label="Доказателство">{"theorem f_zdvp_chl_189e_al_13__r4 :\n  check corpus r_zdvp_chl_189e_al_13__r4 (ymd 2026 12 19) = .defect .voided := by decide +kernel"}</Code></Disclosure>
            </div>
          </div>
        </Section>

        <Section id="sastoyania" title="Чакане, нищо, грешка">
          <Columns split="half">
            <div className="grid grid-cols-1 content-start gap-6"><SkeletonBlock /><SkeletonBlock shape="rows" count={3} /><SkeletonBlock shape="table" count={3} /><SkeletonBlock shape="figures" count={3} /></div>
            <div className="grid grid-cols-1 content-start gap-4">
              <EmptyState title="Няма резултати за „ксилофон“." actions={<><Button>Изчистете филтрите</Button><TextLink look="action" href="/aktove">Вижте всички актове</TextLink></>}>Проверете думата или потърсете по член, например „чл. 45 ЗЗД“.</EmptyState>
              <EmptyState good title="Няма открити проблеми.">Проверили сме 412 препратки в този закон.</EmptyState>
            </div>
          </Columns>
          <div id="greshki" className="mt-6 scroll-mt-24"><Errors /></div>
          <div className="mt-6"><Busy on><p className="py-6">Списъкът се обновява, старите редове остават, докато дойдат новите.</p></Busy></div>
        </Section>

        <Section id="prozortsi" title="Прозорци и съобщения"><Windows /></Section>

        <Section id="ikoni" title="Икони">
          <ul className="grid grid-cols-3 gap-3 text-small text-ink-2 sm:grid-cols-6 lg:grid-cols-10">{ICON_NAMES.map((n) => <li key={n} className="grid justify-items-start gap-1"><Icon name={n} className="!size-6 text-ink" />{n}</li>)}</ul>
        </Section>
      </Wrap>
    </>
  );
}
