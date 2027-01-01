# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Държавен вестник (dv.parliament.bg): issue TOC, materials, RSS.

Verified 2026-12-10 (see pipeline/README.md for the full list):

* All pages are served as UTF-8 (``Content-Type: text/html;charset=utf-8`` and a
  matching ``<meta>``); no windows-1251 seen. :func:`decode_html` still honors
  header → meta → BOM → strict UTF-8 → windows-1251, in that order.
* ``materiali.faces?idObj=N`` (TOC) works with a plain GET, no JSF session. It lists
  30 materials a page; the rest are JSF postbacks in the GET's session
  (:func:`fetch_issue_all`). Its
  header line ("брой: 46, от дата 10.12.2026") is **wrong**: it shows the same
  value for every idObj. The real issue number and date are on each material
  page ("брой: 90, от дата 30.9.2026 г."), so take them from there.
* ``showMaterialDV.jsp?idMat=N`` wraps the Word-HTML of one act in site chrome;
  the act body is the ``<div style="width: 100%">`` after ``span.tdHead1``.
* ``robots.txt`` is 404 (no restrictions). The F5 WAF refused TCP connections
  once after ~2 s spacing; the client backs off and retries.
* ``rss_newspaper.jsp``: items are fine UTF-8, but the channel title is
  double-encoded (UTF-8 read as Latin-1) and the description contains the
  unrendered JSP expression ``br.getNomer()``. Items link to ``materiali.faces``
  (issue level), not to materials.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterator
from dataclasses import dataclass, field
from urllib.parse import urlencode

import httpx
from lxml import etree
from lxml import html as lhtml

from murtvi.parse.normalize import is_table_row, normalize_inline, normalize_text, table_row
from murtvi.sources.fetcher import Fetched, Fetcher
from murtvi.sources.xml import elems, first

BASE = "https://dv.parliament.bg/DVWeb"
RSS_URL = f"{BASE}/rss_newspaper.jsp"


def issue_url(id_obj: int) -> str:
    return f"{BASE}/materiali.faces?idObj={id_obj}"


def material_url(id_mat: int) -> str:
    return f"{BASE}/showMaterialDV.jsp?idMat={id_mat}"


def issue_pdf_url(id_file_att: int) -> str:
    """The PDF of a whole issue ("Изтегли броя"); the only form of issues before 2003."""
    return (
        f"{BASE}/fileUploadShowing.jsp?idFileAtt={id_file_att}&allowCache=true&openDirectly=false"
    )


# --------------------------------------------------------------------------- decoding

_META_CHARSET_RE = re.compile(rb"""<meta[^>]+charset\s*=\s*["']?([A-Za-z0-9_-]+)""", re.I)
_HEADER_CHARSET_RE = re.compile(r"charset\s*=\s*\"?([A-Za-z0-9_-]+)", re.I)


def detect_charset(raw: bytes, content_type: str | None = None) -> str:
    """Charset by precedence: HTTP header, <meta>, BOM, valid UTF-8, windows-1251."""
    if content_type and (m := _HEADER_CHARSET_RE.search(content_type)):
        return m.group(1).lower()
    if m2 := _META_CHARSET_RE.search(raw[:4096]):
        return m2.group(1).decode("ascii").lower()
    if raw.startswith(b"\xef\xbb\xbf"):
        return "utf-8"
    try:
        raw.decode("utf-8")
    except UnicodeDecodeError:
        return "windows-1251"
    return "utf-8"


def decode_html(raw: bytes, content_type: str | None = None) -> str:
    charset = detect_charset(raw, content_type)
    try:
        return raw.decode(charset)
    except (LookupError, UnicodeDecodeError):
        # Header lied (or unknown codec): fall back to content sniffing.
        return raw.decode(detect_charset(raw, None), errors="replace")


def fix_mojibake(text: str) -> str:
    """Undo UTF-8-read-as-Latin-1 double encoding ("ÐÑÑÐ¶Ð°Ð²ÐµÐ½" → "Държавен")."""
    if not re.search("[\u00d0\u00d1][\u0080-\u00bf]", text):
        return text
    try:
        return text.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        return text


# --------------------------------------------------------------------------- TOC


@dataclass(frozen=True)
class TocMaterial:
    issuer: str
    title: str
    id_mat: int
    page: int | None


@dataclass(frozen=True)
class IssueToc:
    materials: list[TocMaterial]
    #: The page's own "брой: N, от дата D" line. Unreliable (constant across issues).
    header_unreliable: str | None = None
    result_count: int | None = None


_PAGE_RE = re.compile(r"стр\.\s*(\d+)")
_IDMAT_RE = re.compile(r"idMat=(\d+)")


def parse_issue_toc(text: str) -> IssueToc:
    doc = lhtml.fromstring(text)
    materials: list[TocMaterial] = []
    rows = elems(doc, '//table[@id="material_form:dataTable1"]/tbody/tr/td')
    for td in rows:
        strong = first(td, ".//strong")
        link = elems(td, './/a[contains(@href, "idMat=")]')
        if strong is None or not link:
            continue
        m = _IDMAT_RE.search(link[0].get("href", ""))
        if not m:
            continue
        # Title = text between <strong>…</strong><br> and the next <br>.
        title_parts: list[str] = []
        node = strong.getnext()
        tail = strong.tail or ""
        if node is not None and node.tag == "br":
            tail = node.tail or ""
        title_parts.append(tail)
        cell_text = " ".join(td.itertext())
        pm = _PAGE_RE.search(cell_text)
        materials.append(
            TocMaterial(
                issuer=normalize_inline(strong.text_content()),
                title=normalize_inline(" ".join(title_parts)),
                id_mat=int(m.group(1)),
                page=int(pm.group(1)) if pm else None,
            )
        )
    marks = [normalize_inline(e.text_content()) for e in elems(doc, '//span[@class="mark"]')]
    header = " ".join(x for x in marks if x.startswith("брой") or re.match(r"\d", x)) or None
    count = next(
        (int(m.group(1)) for x in marks if (m := re.search(r"Намерени резултати:\s*(\d+)", x))),
        None,
    )
    return IssueToc(materials=materials, header_unreliable=header, result_count=count)


# --------------------------------------------------------------------------- material


@dataclass
class Material:
    title: str
    issue_number: int | None
    issue_date: str | None  # ISO
    section: str | None
    issuer: str | None
    page: int | None
    #: Normalized lines in document order; ``<br>`` inside a paragraph splits lines.
    lines: list[str] = field(default_factory=list)


_ISSUE_RE = re.compile(r"брой:\s*(\d+),\s*от дата\s*(\d{1,2})\.(\d{1,2})\.(\d{4})")
_BR = "\x0b"
_WS_RE = re.compile(r"\s+")
_BLOCK_TAGS = {"p", "h1", "h2", "h3", "h4", "h5", "h6", "li"}
_SUP = str.maketrans("0123456789", "⁰¹²³⁴⁵⁶⁷⁸⁹")


def _element_lines(
    el: lhtml.HtmlElement, after: dict[lhtml.HtmlElement, list[str]] | None = None
) -> list[str]:
    """Paragraph → lines, with raw source whitespace folded and <br> as a break.

    A block nested in it is read on its own. The paragraph's words that follow such a block
    are lines after it: they go to ``after`` under the block, for the reader to put in their
    place (ППЗСПЗЗ чл. 104а, ал. 2, ДВ бр. 58/2024 § 26: a span opened in the lead line of the
    § holds the title and ал. 1 as paragraphs, and ал. 2 stands after it)."""
    buf: list[str] = []
    parts: list[tuple[lhtml.HtmlElement | None, list[str]]] = [(None, buf)]

    def walk(node: lhtml.HtmlElement) -> None:
        nonlocal buf
        if node.tag == "br":
            buf.append(_BR)
        elif isinstance(node.tag, str) and node.text:
            text = _WS_RE.sub(" ", node.text)
            if node.tag.lower() == "sup" and text.strip().isdigit() and "".join(buf)[-1:].isdigit():
                # „чл. 143<sup>11</sup>“ (ДВ бр. 100/2022, § 20): a superscript on bare digits
                # stays a superscript; flattened it would read чл. 14311. After a letter
                # („143я<sup>8</sup>“) the plain digits are the stacked-suffix convention.
                text = text.strip().translate(_SUP)
            elif (
                node.tag.lower() == "sup"
                and text.strip().isdigit()
                and buf
                and buf[-1].endswith(".")
                and re.search(r"(?:Чл\.|чл\.)\s*\d+[а-я]\.$", "".join(buf)[-16:])
            ):
                # „Чл. 251г.<sup>1</sup> (1) …“ (ДВ бр. 103/2016, § 10 on ЗЕС): the superscript
                # set after the article's dot is its suffix, „Чл. 251г1.“
                buf[-1] = buf[-1][:-1]
                text = text.strip() + "."
            buf.append(text)
        for child in node:
            if isinstance(child.tag, str) and child.tag.lower() in _BLOCK_TAGS:
                buf = []  # nested blocks are emitted on their own
                parts.append((child, buf))
            else:
                walk(child)
            if child.tail:
                buf.append(_WS_RE.sub(" ", child.tail))

    walk(el)
    own: list[str] = []
    for block, words in parts:
        lines = [t for piece in "".join(words).split(_BR) if (t := normalize_text(piece))]
        if block is None or after is None:
            own += lines
        elif lines:
            after[block] = lines
    return own


#: a value of a table: a number, a rate, a dash, a word that stands for one
_CELL_VALUE_RE = re.compile(
    r"(?:[\d\s.,/%–-]+|забранено|не|да)(?:\s*(?:лв\.|евро|на сто|km/h|км/ч))?"
)
_UNIT_START_RE = re.compile(r"(?:Чл\.|§|\(\d+[а-я]?\)|[а-я]\))\s*\S")
_ANCHOR_RE = re.compile(r"^„?(?:Чл\.|§|\d+\.|Приложени|ПРИЛОЖЕНИ)")


def _cells(table: lhtml.HtmlElement, said: Iterator[str] | None = None) -> list[list[str]]:
    """The cells of a table, row by row. A merged cell has its words in the first of the places it
    covers, and the others are empty: every row has a cell in every column. ``said``: the words
    of each cell in turn, read otherwise than as they stand in the markup."""
    rows: list[list[str]] = []
    taken: set[tuple[int, int]] = set()  # places a cell of a row above, or to the left, covers

    def span(td: lhtml.HtmlElement, name: str) -> int:
        v = str(td.get(name) or "1").strip()
        return min(max(int(v), 1), 60) if v.isdigit() else 1

    for y, tr in enumerate(table.iter("tr")):
        row: list[str] = []
        for td in tr:
            if td.tag not in ("td", "th"):
                continue
            while (y, len(row)) in taken:
                row.append("")
            words = (next(said) if said is not None
                     else " ".join(_WS_RE.sub(" ", str(t)) for t in td.itertext()))  # fmt: skip
            across, down = span(td, "colspan"), span(td, "rowspan")
            taken |= {(y + dy, len(row) + dx) for dy in range(1, down) for dx in range(across)}
            row += [normalize_text(" ".join(words.split())), *[""] * (across - 1)]
        while (y, len(row)) in taken:
            row.append("")
        rows.append(row)
    return rows


def _grid_rows(table: lhtml.HtmlElement) -> list[str] | None:
    """The rows of a table of values (чл. 21, ал. 1 ЗДвП: the speed limits), a line each,
    its cells between bars; None for a table that only sets text out in columns: read cell
    by cell as before."""
    if table.xpath(".//table"):
        return None
    rows = [r for r in _cells(table) if any(r)]
    if len(rows) < 3 or len({len(r) for r in rows}) != 1 or len(rows[0]) < 2:
        return None
    if any(len(c) > 90 or _UNIT_START_RE.match(c) for r in rows for c in r):
        return None
    merged = bool(table.xpath(".//*[@colspan > 1 or @rowspan > 1]"))
    values = [c for r in rows[1:] for c in r[1:] if c or not merged]
    if not values or sum(bool(_CELL_VALUE_RE.fullmatch(c)) for c in values) < 0.8 * len(values):
        return None
    return [table_row(r) for r in rows]


def _whole_rows(table: lhtml.HtmlElement) -> list[str] | None:
    """The rows of any table that is a grid (every row with a place in every column), its words
    in cells or not: for a material a reader marked so (``rows``), an annex whose tables have a
    row as long as a provision („5. Публикувана монография, …“ | 30, ППЗРАСРБ, ДВ бр. 56/2018).
    A cell's lines are one line."""
    if table.xpath(".//table"):
        return None
    rows: list[list[str]] = []
    words = iter(" ".join(material_lines(td)) for tr in table.iter("tr") for td in tr
                 if td.tag in ("td", "th"))  # fmt: skip
    for r in _cells(table, words):
        if any(r):
            rows.append(r)
    if len(rows) < 3 or len({len(r) for r in rows}) != 1 or len(rows[0]) < 2:
        return None
    return [table_row(r) for r in rows]


#: ``rows_whole``: every table of the material, or those under an annex's heading that begins so
RowsWhole = bool | frozenset[str]


def _in_rows(lines: list[str], rows_whole: RowsWhole) -> bool:
    if isinstance(rows_whole, bool):
        return rows_whole
    under = next((x for x in reversed(lines) if re.match(r"^„?Приложение\b", x)), "")
    return any(re.match(rf"„?{re.escape(h)}(?!\w)", under) for h in rows_whole)


def material_lines(body: lhtml.HtmlElement, *, rows_whole: RowsWhole = False) -> list[str]:
    lines: list[str] = []
    done: set[lhtml.HtmlElement] = set()
    heading = 0  # how many lines the heading just read has, when it is broken over lines
    after: dict[lhtml.HtmlElement, list[str]] = {}  # words that follow a nested block
    for event, el in etree.iterwalk(body, events=("start", "end")):
        if event == "end":
            if words := after.pop(el, None):
                lines.extend(words)
                heading = 0
            continue
        if not isinstance(el.tag, str) or el in done:
            continue
        if el.tag.lower() == "table":
            # an annex's tables are read in their own markup, or as lines (docs/dvpdf)
            at = next((x for x in reversed(lines) if _ANCHOR_RE.match(x)), "")
            if _in_rows(lines, rows_whole):
                if (rows := _whole_rows(el)) is None:
                    continue
            elif "риложени" in at or "РИЛОЖЕНИ" in at or (rows := _grid_rows(el)) is None:
                continue
            if lines and is_table_row(lines[-1]):
                rows[0] = f"\n{rows[0]}"  # an empty line keeps two tables apart
            lines.extend(rows)
            done.update(el.iter())
        elif el.tag.lower() in _BLOCK_TAGS:
            got = _element_lines(el, after)
            if got and _ARTICLE_RE.match(got[0]) and 1 < heading <= len(lines):
                lines[-heading:] = [" ".join(lines[-heading:])]
            if got:
                heading = len(got) if _broken_heading(el, got) else 0
            lines.extend(got)
    return lines


_ARTICLE_RE = re.compile(r"^„?Чл\.\s*\d")


def _broken_heading(el: lhtml.HtmlElement, pieces: list[str]) -> bool:
    """„Надзор върху изпълнението на мерки за<br />процесуална принуда“, centred over „Чл. 10.“
    (ДВ бр. 33/2016, ЗПИИАНМППРМИЗ): one heading over two lines. Its first line was the last
    words of the article before, and its second the heading. Not „ЗАКОН<br />за …“."""
    centred = "center" in f"{el.get('align') or ''} {el.get('style') or ''}".lower()
    return (
        centred
        and len(pieces) > 1
        and not pieces[0].isupper()
        and re.match(r"„?[А-Я]", pieces[0]) is not None
        and all(re.match(r"[а-я]", x) for x in pieces[1:])
        and not any(x.endswith((".", ";", ":")) for x in pieces)
    )


#: ДВ's page ends with the material's own number, alone on its line
_OWN_NUMBER_RE = re.compile(r"\d{2,7}")
#: … and before it, the signature of a minister's own act ("Министър: М. Попова", ППЗИНЗС)
_SIGNATURE_RE = re.compile(
    r"(?:За\s+министър|Министър)\s*:\s*[А-Я]\.\s*[А-Я][а-я]+(?:-[А-Я][а-я]+)?"
)


def without_own_number(lines: list[str]) -> list[str]:
    """The lines without the material's own number at the end of the page ("9720" after the
    last § of ППЗВВ, ДВ бр. 20/2008, idMat 4846): it is no word of the act, and where no
    signature stands before it, it was read into the last paragraph. A minister's signature
    before the number goes with it."""
    end = len(lines)
    while end and not lines[end - 1].strip():
        end -= 1
    if end > 1 and _OWN_NUMBER_RE.fullmatch(lines[end - 1].strip()):
        end -= 1
        if end > 1 and _SIGNATURE_RE.fullmatch(lines[end - 1].strip()):
            end -= 1
        return lines[:end]
    return lines


def parse_material(text: str, *, rows_whole: RowsWhole = False) -> Material:
    """Parse a ``showMaterialDV.jsp`` page (already decoded). ``rows_whole``: every table of it
    that is a grid is read row by row (:func:`_whole_rows`)."""
    doc = lhtml.fromstring(text)
    etree.strip_elements(doc, etree.Comment, "script", "style", with_tail=False)
    title_el = elems(doc, '//span[@class="tdHead1"]')
    title = normalize_inline(title_el[0].text_content()) if title_el else ""
    issuer_el = elems(doc, '//div[@class="titleHead"]')
    issuer = normalize_inline(issuer_el[0].text_content()) if issuer_el else None
    issue_number = issue_date = section = None
    page = None
    for mark in elems(doc, '//span[@class="mark"]'):
        t = normalize_inline(mark.text_content())
        if m := _ISSUE_RE.search(t):
            issue_number = int(m.group(1))
            issue_date = f"{m.group(4)}-{int(m.group(3)):02d}-{int(m.group(2)):02d}"
            rest = t[m.end() :].strip(" г.")
            section = rest.strip() or None
        elif pm := re.match(r"стр\.\s*(\d+)", t):
            page = int(pm.group(1))
    bodies = elems(doc, '//div[contains(translate(@style, " ", ""), "width:100%")]')
    body = bodies[0] if bodies else doc
    return Material(
        title=title,
        issue_number=issue_number,
        issue_date=issue_date,
        section=section,
        issuer=issuer,
        page=page,
        lines=without_own_number(material_lines(body, rows_whole=rows_whole)),
    )


# --------------------------------------------------------------------------- RSS


@dataclass(frozen=True)
class RssItem:
    issuer: str
    title: str
    id_obj: int | None
    category: str | None
    pub_date: str | None  # ISO date


def parse_rss(raw: bytes) -> list[RssItem]:
    root = etree.fromstring(raw, parser=etree.XMLParser(recover=True))
    items: list[RssItem] = []
    for it in root.iter("item"):
        link = it.findtext("link") or ""
        m = re.search(r"idObj=(\d+)", link)
        pub = (it.findtext("pubDate") or "").strip()
        items.append(
            RssItem(
                issuer=normalize_inline(fix_mojibake(it.findtext("title") or "")),
                title=normalize_inline(fix_mojibake(it.findtext("description") or "")),
                id_obj=int(m.group(1)) if m else None,
                category=normalize_inline(it.findtext("category") or "") or None,
                pub_date=pub[:10] if re.match(r"\d{4}-\d{2}-\d{2}", pub) else None,
            )
        )
    return items


def parse_rss_channel_title(raw: bytes) -> str:
    root = etree.fromstring(raw, parser=etree.XMLParser(recover=True))
    return normalize_inline(fix_mojibake(root.findtext("channel/title") or ""))


# --------------------------------------------------------------------------- fetch


def fetch_issue(fetcher: Fetcher, id_obj: int) -> tuple[Fetched, IssueToc]:
    f = fetcher.get(issue_url(id_obj))
    return f, parse_issue_toc(decode_html(f.content, f.content_type))


TOC_PAGE_SIZE = 30
_VIEWSTATE_RE = re.compile(
    r'name="javax\.faces\.ViewState" id="javax\.faces\.ViewState" value="([^"]*)"'
)


def toc_page_body(page1: str, number: int) -> bytes | None:
    """The form a browser posts to show page ``number`` of an issue's contents (the page
    selector), or ``None`` when page 1 has no ViewState. The ViewState of the view is the
    same on every request (observed 2026-12-14), so the body is reproducible from the
    stored page 1. It is posted to :func:`issue_url`, so the manifest key (URL, body)
    names the issue and the page."""
    m = _VIEWSTATE_RE.findall(page1)
    if not m:
        return None
    return urlencode(
        {
            "active_tab": "2",
            "material_form:not_first": "1",
            "material_form_SUBMIT": "1",
            "material_form:_link_hidden_": "",
            "material_form:_idcl": "material_form:chP",
            "material_form:selectPageTop": str(number),
            "material_form:selectPage": str(number),
            "javax.faces.ViewState": m[-1],
        }
    ).encode()


def fetch_issue_all(fetcher: Fetcher, id_obj: int) -> tuple[list[Fetched], IssueToc]:
    """Every material of an issue's contents, on every page.

    ``materiali.faces`` lists 30 materials a page; "Намерени резултати" gives the total.
    The later pages are JSF postbacks within the session of the GET that served page 1.
    They are read from the store when every page is there; otherwise page 1 is fetched
    again in a new session and the later pages are posted in it. Every page is pinned in
    the manifest like any other response."""
    first, toc = fetch_issue(fetcher, id_obj)
    total = toc.result_count or 0
    if len(toc.materials) >= total:
        return [first], toc
    n_pages = -(-total // TOC_PAGE_SIZE)
    url = issue_url(id_obj)

    def walk(page1: Fetched, post: Callable[[bytes], Fetched | None]) -> list[Fetched] | None:
        html1 = decode_html(page1.content, page1.content_type)
        pages = [page1]
        for number in range(2, n_pages + 1):
            body = toc_page_body(html1, number)
            got = post(body) if body is not None else None
            if got is None:
                return None
            pages.append(got)
        return pages

    pages = walk(first, lambda body: fetcher.cached("POST", url, body))
    if pages is None:
        session = httpx.Cookies()
        live = fetcher.fetch("GET", url, session=session)
        pages = walk(
            live,
            lambda body: fetcher.fetch(
                "POST", url, body=body, session=session,
                content_type="application/x-www-form-urlencoded",
            ),
        )  # fmt: skip
        if pages is None:
            raise ValueError(f"idObj={id_obj}: contents page 1 has no ViewState")
    mats: list[TocMaterial] = []
    seen: set[int] = set()
    for f in pages:
        for m in parse_issue_toc(decode_html(f.content, f.content_type)).materials:
            if m.id_mat not in seen:
                seen.add(m.id_mat)
                mats.append(m)
    return pages, IssueToc(materials=mats, header_unreliable=toc.header_unreliable,
                           result_count=toc.result_count)  # fmt: skip


def fetch_material(
    fetcher: Fetcher, id_mat: int, *, rows_whole: RowsWhole = False
) -> tuple[Fetched, Material]:
    f = fetcher.get(material_url(id_mat))
    return f, parse_material(decode_html(f.content, f.content_type), rows_whole=rows_whole)


_PROVISION_RE = re.compile(r"^(?:Чл\.|Член|§)\s*\d")


def text_missing(mat: Material) -> bool:
    """A law's page whose text ДВ has not published yet. ДВ lists a new issue's materials
    before every text is up: the ЗИД на ЗСч of бр. 113/2026 (16.12.2026) had an empty page
    until 18.12.2026 (#145). A law has an article or a §; a page with neither, and next to no
    lines, is not its text."""
    return len(mat.lines) < 20 and not any(_PROVISION_RE.match(x) for x in mat.lines)


def fetch_law_text(fetcher: Fetcher, id_mat: int) -> tuple[Fetched, Material]:
    """A law's material page, fetched again when the stored copy has no text yet
    (:func:`text_missing`): a crawl or the watcher that read it too early gets the text once
    ДВ has published it. Raises :class:`TextNotPublishedError` while it is still missing."""
    f, mat = fetch_material(fetcher, id_mat)
    if text_missing(mat) and f.cached:
        f = fetcher.get(material_url(id_mat), fresh=True)
        mat = parse_material(decode_html(f.content, f.content_type))
    if text_missing(mat):
        raise TextNotPublishedError(f"idMat={id_mat}: ДВ has not published the text yet")
    return f, mat


class TextNotPublishedError(ValueError):
    """A law's page on dv.parliament.bg without its text (:func:`text_missing`)."""


ISSUE_SEARCH_URL = f"{BASE}/broeveList.faces"
_ISSUE_ROW_RE = re.compile(
    r"\[\['broi_','(\d+)'\],\['idObj','(\d+)'\],\['date_izd_','(\d{4}-\d{2}-\d{2})'\]"
)


def parse_issue_search(text: str) -> list[tuple[int, int, str]]:
    """(number, idObj, date) of every issue an issue-search page lists."""
    return [(int(n), int(o), d) for n, o, d in _ISSUE_ROW_RE.findall(text)]


def issue_search_body(page: str, number: int, year: int) -> bytes | None:
    """The form a browser posts to the issue search ("Брой", "Дата от … до …") for one
    issue of one year, or ``None`` when the page has no ViewState."""
    m = _VIEWSTATE_RE.findall(page)
    if not m:
        return None
    return urlencode(
        {
            "active_tab": "2",
            "broi_form:not_first": "1",
            "broi_form_SUBMIT": "1",
            "broi_form:_idJsp61": "",
            "broi_form:_idJsp67": str(number),
            "broi_form:from_date": f"1.01.{year}",
            "broi_form:to_date": f"31.12.{year}",
            "broi_form:period_": "",
            "broi_form:btnFind11.x": "5",
            "broi_form:btnFind11.y": "5",
            "javax.faces.ViewState": m[-1],
        }
    ).encode()


def find_issue(fetcher: Fetcher, number: int, year: int) -> tuple[int, str] | None:
    """(idObj, date) of ДВ бр. ``number``/``year`` from the issue search
    (``broeveList.faces``), the only index of issues that parliament.bg does not list
    (laws of 2003 – 2009, decrees). The search is a JSF postback in the session of a GET;
    both responses are pinned in the manifest like any other."""
    session = httpx.Cookies()
    page = fetcher.fetch("GET", ISSUE_SEARCH_URL, session=session)
    body = issue_search_body(decode_html(page.content, page.content_type), number, year)
    if body is None:
        return None
    res = fetcher.fetch(
        "POST", ISSUE_SEARCH_URL, body=body, session=session,
        content_type="application/x-www-form-urlencoded",
    )  # fmt: skip
    for n, id_obj, d in parse_issue_search(decode_html(res.content, res.content_type)):
        if n == number and d.startswith(f"{year}-"):
            return id_obj, d
    return None


def fetch_rss(fetcher: Fetcher) -> tuple[Fetched, list[RssItem]]:
    f = fetcher.get(RSS_URL)
    return f, parse_rss(f.content)
