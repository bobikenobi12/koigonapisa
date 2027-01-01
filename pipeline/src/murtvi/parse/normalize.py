# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Text normalization for official Bulgarian texts.

Applied to every line before structural parsing, so offsets in references and
anchors are offsets into *normalized* text. The transformation is deterministic
and documented here:

* NBSP, narrow NBSP, figure space, tabs → space; runs of whitespace → one space;
* soft hyphen (U+00AD), zero-width space/joiners, BOM → removed;
* quotes: Bulgarian typography uses „…“. ”/″/« → “ or „; ASCII ``"`` becomes „
  when it opens (start of line or after whitespace/opening bracket) and “ otherwise;
  an opening “ (ДВ until about 2009 prints “…“) becomes „;
* Latin look-alike letters inside an otherwise Cyrillic word are mapped to
  Cyrillic (the ДВ text of ГПК's ЗИД in бр. 92/2026 spells "oбн." with a Latin o),
  and so is a Latin letter suffix of a designator number ("Чл. 388a." in ДВ бр. 13/2026).
"""

from __future__ import annotations

import re
import unicodedata
from collections import Counter
from collections.abc import Iterable

_SPACE_RE = re.compile("[ \\t\\u00a0\\u2007\\u202f\\u2009\\u200a\\u3000]+")
_DROP = dict.fromkeys(map(ord, "\u00ad\u200b\u200c\u200d\ufeff\u2060"), None)
_QUOTE_MAP = str.maketrans({"”": "“", "″": "“", "«": "„", "»": "“", "‟": "„"})
_ASCII_QUOTE_RE = re.compile(r'(^|[\s(\[„])"|"')
#: “ in opening position: ДВ issues before about 2009 open quotes with “ ("думите “а“"),
#: sometimes padded ("след думата “ граждански“": a closing “ follows before any „).
_OPEN_CURLY_RE = re.compile(r"(^|[\s(\[])“(?:(?=[^\s“.,;:)])| (?=[а-яА-Я][^„“]*“))")

#: Latin letters that are visually identical to Cyrillic ones.
_HOMOGLYPHS = str.maketrans(
    {
        "a": "а",
        "e": "е",
        "o": "о",
        "p": "р",
        "c": "с",
        "x": "х",
        "y": "у",
        "A": "А",
        "B": "В",
        "E": "Е",
        "K": "К",
        "M": "М",
        "H": "Н",
        "O": "О",
        "P": "Р",
        "C": "С",
        "T": "Т",
        "X": "Х",
    }
)
_WORD_RE = re.compile(r"[^\W\d_]+")
_CYR_RE = re.compile(r"[а-яА-ЯѝЍ]")
_LAT_RE = re.compile(r"[A-Za-z]")
_HOMOGLYPH_LATIN = set("aeopcxyABEKMHOPCTX")


def _fix_word(m: re.Match[str]) -> str:
    w = m.group(0)
    if not (_CYR_RE.search(w) and _LAT_RE.search(w)):
        return w
    if any(ch.isascii() and ch.isalpha() and ch not in _HOMOGLYPH_LATIN for ch in w):
        return w  # a genuine mixed token (e.g. "IRIS-Tсистеми"), leave it alone
    return w.translate(_HOMOGLYPHS)


#: "Чл. 388a." / "т. 2a" with a Latin suffix letter.
_LATIN_SUFFIX_RE = re.compile(
    r"((?<![\w.])(?:Чл|чл|ал|т|§)\.?\s*\d+)([aeopcxy])(?=[\s.,;:)–-]|\d|$)"
    # a point's own designator: "„7a. приема с решение …" (ДВ бр. 16/2010, § 4, ЗОВСРБ чл.
    # 16), "„1a. привежда в изпълнение …" (бр. 100/2025, § 3)
    r"|((?:^|(?<=[\s„]))\d+)([aeopcxy])(?=\.\s)"
)


def _ascii_quotes(text: str) -> str:
    def repl(m: re.Match[str]) -> str:
        return (m.group(1) + "„") if m.group(1) is not None else "“"

    return _ASCII_QUOTE_RE.sub(repl, text)


#: The pronoun „ѝ“ is not in windows-1251: ДВ's typesetters used the code of the Ukrainian „є“
#: for it, a letter Bulgarian does not have ("възложените є функции"). Only the word by itself:
#: "§ 7є" (ДВ бр. 77/2021) is another slip.
_PRONOUN_RE = re.compile(r"(?<![\w])є(?!\w)")


def pronoun(text: str) -> str:
    """The word „є“ read as the „ѝ“ it stands for."""
    return _PRONOUN_RE.sub("ѝ", text)


#: A number typed together with the word it counts: „от 26март 2013 г.“ (ЗОИК), „до 10броя“
#: (ППЗЛОД), „33на сто“ (ЗАДС), „с площ над 5ха“ (ЗУЗСО). No article, point or annex has a letter
#: index that reads so
_GLUED_NUMBER_RE = re.compile(
    r"(?<=\d)(?=(?:януари|февруари|март|април|май|юни|юли|август|септември|октомври|ноември"
    r"|декември|дни|дена|седмици|месеца|години|броя|литра|екземпляра|етажа|лева|евро|на\s+сто)"
    r"(?!\w))"
    r"|(?<=(?:над|под) \d)(?=ха(?!\w))"
)


def normalize_text(text: str) -> str:
    """Normalize one line (or paragraph) of official text. Idempotent."""
    t = unicodedata.normalize("NFC", text).translate(_DROP)
    t = t.translate(_QUOTE_MAP)
    # Doubled single quotes / commas typed in place of „ and “ ("мерки‘‘", ",,Да").
    t = t.replace("\u2018\u2018", "\u201c").replace("\u2019\u2019", "\u201c")
    t = re.sub(r"(^|[\s(]),,(?=\w)", "\\1\u201e", t)
    t = _ascii_quotes(t)
    t = _OPEN_CURLY_RE.sub("\\1„", t)
    t = _WORD_RE.sub(_fix_word, pronoun(t))
    t = _LATIN_SUFFIX_RE.sub(
        lambda m: (m.group(1) or m.group(3)) + (m.group(2) or m.group(4)).translate(_HOMOGLYPHS), t
    )
    t = _GLUED_NUMBER_RE.sub(" ", t)
    t = _SPACE_RE.sub(" ", t)
    t = re.sub(r" *\n *", "\n", t)
    return t.strip()


#: Tokens with no spaces of their own: an e-mail or a web address („e-justice.europa.eu“)
_ADDRESS_RE = re.compile(
    r"\S*(?:@|://|www\.)\S*|(?<![\w.-])[\w-]+(?:\.[\w-]+)*\.(?:bg|eu|com|org|net|int|info)(?!\w)\S*",
    re.I,
)

#: Where ДВ's page, or a consolidated copy, lost the space between two words. Each alternative is
#: the place itself, so the rule can only add a space: never a letter, a digit or a sign. Left
#: alone: decimal numbers and their signs („2,5“, „-5“), numbering („1.2.3“), number ranges with
#: a hyphen, an index („чл. 796га“, „приложение № 5ба“), a word put together („най–малко“,
#: „справка–декларация“, „14 -дневен“), endings in brackets („учредителя(ите)“), a footnote's
#: mark („предприятието1“), the letters of a list („а,б,в“)
_LOST_SPACE_RE = re.compile(
    "|".join(
        [
            # „чл.137“, „ал.1“, „бр.105 от 2006 г.“, „(т.2.2 на бюджета)“
            r"(?<![\w.])(?:[Чч]л|[Аа]л|[Тт]|[Бб]р|изр|стр|гл|разд|подт)\.(?=\d)",
            # „на§ 1“, „§11“, „Регламент (ЕС) №651/2014“
            r"(?<=[а-яА-Я\d.,;])(?=§)",
            r"[§№](?=\d)",
            # „пътниците,екипажа“, „чл. 7б,ал. 1“, „ал. 1,включително“, „(обн.,ДВ“, „1995 г.,бр.“
            r"(?<=[а-яА-Я]{2}),(?=[а-яА-Я„])",
            r"(?<=\d),(?=[а-я]{2}|т\.)|(?<=\d[а-я]),(?=(?:ал|т|чл)\.)",
            r"(?<=[а-я]\.),(?=[а-яА-Я„])",
            r"(?<=[а-я]{2});(?=[а-я]{2})|(?<=г\.);(?=[а-я]{2})",
            # „изм.и доп.“, „12 януари 2005 г.относно“, „инциденти.На“, „1.Спешна подкрепа“
            r"(?<=\bизм\.)(?=и\s)|(?<=\sг\.)(?=[а-я]{3})",
            r"(?<=[а-я]{4}\.)(?=[А-Я][а-я]*\s)|(?<=\s\d\.)(?=[А-Я][а-я]{2})",
            r"(?<=\s\d\d\.)(?=[А-Я][а-я]{2})",
            # „„Наето лице“е всяко лице“; not where the mark opens („бакалавър“/“магистър“)
            r"(?<=[\w.…)]“)(?=[а-я])",
            # „сержантите(старшините)“, „Регламент(ЕО)“, „(ЕС)2018/1808“
            r"(?<=[а-я]{5})(?=\([а-я]{6})|(?<=Регламент)(?=\()|(?<=\(Е[ОС]\))(?=\d)",
            # „от14 дни“, „ал. 1 и2“, „в размер1000 евро“, „минимум 2процента“, „31 декември 2015г.“
            r"(?<!\w)(?:от|до|над|под|с|и|(?:размер|приложение)(?=\d\d))(?=\d)",
            r"(?<=\d)(?=(?:процента|основни|има|от)(?!\w))",
            r"(?<=\s(?:19|20)\d\d)(?=г\.)",
            # „лица—за своя сметка“, „посредници— юридически лица“, „риск –не“, „т. 1– 3“; between
            # two letters „–“ is a dash only before a preposition
            r"(?<=[а-яА-Я\d“)])(?=—[\sа-яА-Я])|(?<=[а-яА-Я\d“)\s]—)(?=[а-яА-Я])",
            r"(?<=[а-я])(?=–(?:за|с|и|в|от|до|при|на)\s)|(?<=[а-я]–)(?=(?:за|с|и|в|от|до|при|на)\s)",
            r"(?<=[а-я])(?=– (?!(?:и|или)\s))|(?<=\s–)(?=[а-яА-Я])|^–(?=[а-яА-Я])",
            r"(?<=\d)(?=– \d)",
            # a hyphen for a dash, only after a designator: „по ал. 3 -лишаване“, „чл. 163 -167а“
            r"(?<=\b(?:чл|ал)\.\s\d\s-)(?=[а-я\d])|(?<=\b(?:чл|ал)\.\s\d\d\d\s-)(?=\d)",
        ]
    ),
    re.M,
)
#: „чл. 5,6, чл. 7“, „ал. 1,2“: articles and paragraphs have no decimals. A point only in „т. 3,4
#: и 5“: „т“ is also the ton
_DESIGNATOR_LIST_RE = re.compile(
    r"(?<![\w.])(?:(?:чл|ал)\. \d+[а-я]?(?:,\d+[а-я]?)+(?!\d|\s?%|\s+на\s+сто)"
    r"|т\. \d+(?:,\d+)+(?= и \d))"
)


def lost_spaces(text: str) -> str:
    """``text`` of a provision with the spaces ДВ's page lost between words. For the text that is
    shown, after the amendments are applied: their own words are compared as ДВ prints them, and
    the readings of data/bulk/text-readings.yaml name them so. Idempotent."""
    spans: list[tuple[int, int]] | None = None

    def put(m: re.Match[str]) -> str:
        nonlocal spans
        if spans is None:
            spans = [x.span() for x in _ADDRESS_RE.finditer(text)]
        return m[0] if any(a <= m.start() < b for a, b in spans) else m[0] + " "

    t = _LOST_SPACE_RE.sub(put, text)
    return _DESIGNATOR_LIST_RE.sub(lambda m: m[0].replace(",", ", "), t)


_BROKEN_RE = re.compile(r"(?<![\w-])([а-я]+-[а-я]+)(?![\w-])", re.I)
_WHOLE_RE = re.compile(r"(?<![\w-])[а-я]{5,}(?![\w-])", re.I)


#: Broken words whose text does not have them whole, found by ``curation-audit.py silent`` over
#: the whole corpus on 31.12.2026: the hyphen stands inside a syllable or a root, and no
#: compound is written so
_KNOWN_BREAKS = frozenset(
    [
        "автобио-графии",
        "адми-нистративнонаказващия",
        "благоустрой-ството",
        "българ-ска",
        "водовзем-ните",
        "дружес-тва",
        "енергопреобра-зуващата",
        "заб-рана",
        "застрахова-телите",
        "здраве-опазване",
        "здравноосигурител-ните",
        "извън-съдебно",
        "ин-спекции",
        "инфра-структури",
        "ло-воустройствения",
        "лови-ща",
        "наз-начаване",
        "нас-тойник",
        "не-жилищни",
        "не-избираемост",
        "не-съответстващи",
        "ползвате-лят",
        "поре-ден",
        "потребите-лската",
        "потребител-ската",
        "пре-предава",
        "пред-приемат",
        "предуп-реждения",
        "рег-ламенти",
        "рехаби-литация",
        "рехабилита-ция",
        "серви-тут",
        "следприватизаци-онен",
        "соб-ственик",
        "съще-временно",
        "топло-обмен",
        "топло-снабдителна",
        "търгов-ци",
    ]
)


def join_known_breaks(line: str) -> str:
    """„серви-тут“ (ДВ бр. 107/2003, ЗЕ, ПЗР § 27) read as „сервитут“."""
    return _BROKEN_RE.sub(
        lambda m: m[1].replace("-", "") if m[1].lower() in _KNOWN_BREAKS else m[1], line
    )


#: a word broken at the lines of a narrow column, once or more: „по-“ / „ръч-“ / „ката“
_COLUMN_BREAK_RE = re.compile(r"(?<![\w-])[а-я]+(?:-[ \n](?!(?:и|или)\b)[а-я]+)+(?![\w-])", re.I)


def _join_column_breaks(text: str) -> str:
    """„Коли-“ / „чество (в куб. м)“ in the head of a table (ДВ бр. 45/2012, ЗВСН, приложение
    № 8; бр. 26/2020, ЗАРПОДМ, приложение № 2): one word, on the line it begins on, where the
    same text has it whole. „дву-“ / „и тристранни“ is no such break."""
    if "- " not in text and "-\n" not in text:
        return text
    whole = {w.lower() for w in _WHOLE_RE.findall(text)}

    def joined(m: re.Match[str]) -> str:
        word = re.sub(r"-[ \n]", "", m[0])
        return word if word.lower() in whole else m[0]

    return _COLUMN_BREAK_RE.sub(joined, text)


def join_broken_words(lines: list[str]) -> list[str]:
    """The hyphen of a line's end left inside a word ("топлопре-носно предприятие", ЗЕ чл. 129,
    ДВ бр. 107/2003; "зло-употреби", ЗДКИСДПКИ чл. 100, бр. 77/2011): joined where the same text
    has the word whole, and has it so more often than with the hyphen; and the known ones
    (:data:`_KNOWN_BREAKS`)."""
    lines = [join_known_breaks(x) if "-" in x else x for x in lines]
    text = _join_column_breaks("\n".join(lines))
    lines = text.split("\n")
    broken = Counter(m[1].lower() for m in _BROKEN_RE.finditer(text))
    whole = Counter(w.lower() for w in _WHOLE_RE.findall(text)) if broken else Counter()
    fix = {w for w, n in broken.items()
           if not w.startswith(("по-", "най-")) and whole[w.replace("-", "")] > n}  # fmt: skip
    if not fix:
        return lines

    def joined(m: re.Match[str]) -> str:
        return m[1].replace("-", "") if m[1].lower() in fix else m[1]

    return [_BROKEN_RE.sub(joined, x) for x in lines]


def normalize_inline(text: str) -> str:
    """Like :func:`normalize_text` but also folds newlines (titles, TOC entries)."""
    return " ".join(normalize_text(text).split())


#: Between the cells of a row of a table inside a text ("Категория А | 50 | 80"). An empty cell
#: is nothing between its bars: "А | | 80", at the line's edge "| 50 | 80" and "А | 50 |".
CELL_BAR = " | "
_BAR_RE = re.compile(r"(?:^| )\|(?= |$)")


def table_row(cells: Iterable[str]) -> str:
    """The cells as a line; it is the same after :func:`normalize_text`."""
    return " ".join(CELL_BAR.join(cells).split())


def is_table_row(line: str) -> bool:
    return _BAR_RE.search(line) is not None


#: A cell that is a value, not the name of a column: „50“, „– от 1 май“, „10,0 на сто“, blanks
#: to fill in („.......“)
_VALUE_CELL_RE = re.compile(r"[\d–—-]|[.…_]{3}")


def row_cells(line: str) -> list[str]:
    return [c.strip() for c in _BAR_RE.split(line)]


def _header_rows(rows: list[list[str]]) -> int:
    """How many rows at the top name the columns: none when a later cell of the first is a value
    ("2023 | 10,0 на сто", ЗКПО чл. 260я17) or all are empty; two when the first has a merged
    name, whose parts the second gives with its own first cell empty."""

    def names(row: list[str]) -> bool:
        said = [c for c in row[1:] if c]
        return bool(said) and not any(_VALUE_CELL_RE.match(c) for c in said)

    if not names(rows[0]):
        return 0
    two = len(rows) > 2 and "" in rows[0][1:] and not rows[1][0] and names(rows[1])
    return 2 if two else 1


def text_tables(text: str) -> list[dict[str, int]]:
    """The tables in a provision's text: two or more rows one right after another. ``line`` is the
    first row's place among the text's lines. A line with a bar by itself is prose."""
    if "|" not in text:
        return []
    lines = text.split("\n")
    out: list[dict[str, int]] = []
    i = 0
    while i < len(lines):
        j = i
        while j < len(lines) and is_table_row(lines[j]):
            j += 1
        if j - i > 1:
            rows = [row_cells(x) for x in lines[i:j]]
            out.append({"line": i, "rows": j - i, "columns": max(map(len, rows)),
                        "header": _header_rows(rows)})  # fmt: skip
        i = max(j, i + 1)
    return out


__all__ = [
    "CELL_BAR",
    "is_table_row",
    "lost_spaces",
    "normalize_inline",
    "normalize_text",
    "pronoun",
    "row_cells",
    "table_row",
    "text_tables",
]
