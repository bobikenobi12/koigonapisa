# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The PDFs behind „Изтегли броя“ of ДВ's issue list (bulk.pre2003.Reader.files_of): one file is
a redirect, several are a window with links (ДВ бр. 20/1999, observed 2026-12-29). No network."""

from __future__ import annotations

from pathlib import Path
from urllib.parse import parse_qs

import httpx

from murtvi.bulk import pre2003 as pre
from murtvi.bulk.issues import Issue
from murtvi.sources.fetcher import Fetcher
from murtvi.sources.http import PoliteClient
from murtvi.store import RawStore

HTML = {"content-type": "text/html;charset=UTF-8"}
LIST = """<html><body><a href="#" onclick="return oamSubmitForm('broi_form',
'broi_form:dataTable1:0:_idJsp109',null,[['id_','1']]);">Изтегли броя</a>
<input type="hidden" name="javax.faces.ViewState" id="javax.faces.ViewState" value="VS=" />
</body></html>""".replace("'broi_form',\n", "'broi_form',")
#: the window as the site gives it: a supplement of 2023 is filed under the issue of 1999
WINDOW = """<html><body><div class="modal_win"><strong>Сваляне</strong><table><tbody>
<tr><td><a href="fileUploadShowing.jsp?idFileAtt=593350&amp;allowCache=true&amp;openDirectly=false">
<img src="img/pdf.png"> Притурка към НРД по медицински дейности 2023-2025.pdf</a></td></tr>
<tr><td><a href="fileUploadShowing.jsp?idFileAtt=173575&amp;allowCache=true&amp;openDirectly=false">
<img src="img/pdf.png"> 20_1999.pdf</a></td></tr></tbody></table></div></body></html>"""
WORDS = "Законът за деноминация на лева е приет от Народното събрание. " * 100
TEXTS = {
    b"%PDF 593350": "ПРИТУРКА КЪМ ДЪРЖАВЕН ВЕСТНИК\n" + WORDS,
    b"%PDF 173575": "ДЪРЖАВЕН ВЕСТНИК\nБРОЙ 20\n" + WORDS,
    b"%PDF 7": "ДЪРЖАВЕН ВЕСТНИК\nБРОЙ 21\n" + WORDS,
}


def _reader(tmp_path: Path, window: str = WINDOW) -> tuple[pre.Reader, list[str]]:
    asked: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.method == "POST":
            form = parse_qs(request.content.decode())
            asked.append(form["id_"][0])
            assert form["broi_form:_idcl"] == ["broi_form:dataTable1:0:_idJsp109"]
            if form["id_"] == ["4651"]:
                return httpx.Response(302, headers={"location": "/x.jsp?idFileAtt=7&a=b"})
            return httpx.Response(200, text=window, headers=HTML)
        if "idFileAtt" in str(request.url):
            return httpx.Response(200, content=b"%PDF " + request.url.params["idFileAtt"].encode())
        return httpx.Response(200, text=LIST, headers=HTML)

    client = PoliteClient(transport=httpx.MockTransport(handler), sleep=lambda s: None,
                          respect_robots=False)  # fmt: skip
    rd = pre.Reader(
        Fetcher(RawStore(tmp_path / "raw"), tmp_path / "m", client),
        [Issue(20, 1999, "1999-03-05", 4650), Issue(21, 1999, "1999-03-09", 4651)],
        text_of=lambda p: TEXTS[p.read_bytes()],
        log=lambda s: None,
    )
    return rd, asked


def test_an_issue_with_two_files_is_read_from_its_own(tmp_path: Path) -> None:
    rd, _ = _reader(tmp_path)
    assert rd.files_of(4650, 20) == [173575, 593350]
    ip = rd.issue(20, 1999)
    assert (ip.id_file_att, ip.error, ip.text_layer) == (173575, None, True)
    assert rd.known[4650] == 173575  # the next law asks the site nothing


def test_the_file_must_name_the_issue_whatever_its_name(tmp_path: Path) -> None:
    # names that say nothing: the files are tried in turn, and the one that prints „БРОЙ 20“ is it
    rd, _ = _reader(tmp_path, WINDOW.replace("20_1999.pdf", "сканиран.pdf"))
    assert rd.files_of(4650, 20) == [593350, 173575]
    ip = rd.issue(20, 1999)
    assert (ip.id_file_att, ip.error) == (173575, None)


def test_one_file_is_a_redirect_and_none_is_said_plainly(tmp_path: Path) -> None:
    rd, asked = _reader(tmp_path, "<html><body>няма</body></html>")
    assert rd.files_of(4651, 21) == [7]
    assert rd.issue(20, 1999).error == "the issue list gives no PDF for it"
    assert asked == ["4651", "4650", "4650"]  # once more in a new session, then no answer


def test_a_law_that_states_new_leva_is_not_read_as_denominated() -> None:
    ip = pre.IssuePdf(20, 1999, "1999-03-05", 4650, id_file_att=173575, sha256="x", text_layer=True)
    cut = pre.Cut((20, 1999), 0, "Закон за деноминация на лева", [], [])
    own = "§ 3. … думите „1000 лева“ се заменят с „1 лев“. Чл. 1. … 1000 стари лева … за 1 нов лев."
    assert "denominate" not in pre.pdf_spec(ip, cut, own)
    assert pre.pdf_spec(ip, cut, "глоба от 50 000 до 150 000 лв.")["denominate"] is True


def test_a_cut_does_not_overwrite_the_text_another_law_pins(tmp_path: Path) -> None:
    # ДВ бр. 30/1999: block 5 is the ЗКНВП in one reading, the ЗЗППТ (§ 5 amends the ЗДЛ) in the
    # other; a run on the ЗДЛ alone leaves the text the Закон за митниците pins as it is
    name, root = "dvpdf/auto/1999-030-5.txt", tmp_path / "data"
    (root / "dvpdf" / "auto").mkdir(parents=True)
    (root / name).write_text("ЗКНВП\n", encoding="utf-8")
    manifest = tmp_path / "pre2003.json"

    def law(key: str) -> pre.Result:
        spec = {"text": name, "textSha256": key}
        return pre.Result(key, key, "ok", base={}, amendments=[{"pdf": spec}])

    rd, _ = _reader(tmp_path)
    rd.texts = {name: "ЗКНВП\n"}
    pre.write([law("ЗМит")], rd, root, manifest)
    rd.texts = {name: "ЗЗППТ\n"}
    pre.write([law("ЗДЛ")], rd, root, manifest, keep_others=True)
    got = pre.load(manifest)
    assert [got[k]["amendments"][0]["pdf"]["text"] for k in ("ЗМит", "ЗДЛ")] == [
        name, "dvpdf/auto/1999-030-5-2.txt"]  # fmt: skip
    assert (root / name).read_text("utf-8") == "ЗКНВП\n"
    assert (root / "dvpdf/auto/1999-030-5-2.txt").read_text("utf-8") == "ЗЗППТ\n"
