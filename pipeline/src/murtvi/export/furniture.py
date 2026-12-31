# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""No provision may carry the name of a commercial legal database or its page footer.

Some acts start from a consolidated copy a state site publishes (``data/seeds``). When such a
copy was printed from a database, the print's own lines („Източник: Правно-информационни системи
…“) can end up inside the law's words, as they did in 15 provisions of ЗА (1988). The export
stops on the first one it finds."""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator
from typing import Any

from murtvi.model import Act

#: Whole words only: „ЗАПИС НА ЗАПОВЕД“ is no database. Over the 396 acts of 28.12.2026 nothing
#: matched but the footers of ЗА. An editor's „(*)“ is not looked for: laws use the sign
#: themselves (НК чл. 278д, ЗБР, ЗУО).
DATABASE_RE = re.compile(
    r"(?<!\w)(?:сиела|ciela|апис|apis|лакорда|lakorda|lex\.bg)(?!\w)"
    r"|правно-информационн\w+\s+систем|източник\s*:",
    re.IGNORECASE,
)


class FurnitureError(ValueError):
    """The export holds wording that is not the law's."""


def _strings(o: Any) -> Iterator[str]:
    if isinstance(o, str):
        yield o
    elif isinstance(o, dict | list):
        for x in o.values() if isinstance(o, dict) else o:
            yield from _strings(x)


def found(acts: Iterable[Act]) -> list[str]:
    """„act unit: the words around“ for every unit with a match in its heading, the text or a
    table of any version."""
    out = []
    for a in acts:
        for u in a.units:
            for s in _strings(u.model_dump(include={"heading", "versions", "parallel"})):
                if m := DATABASE_RE.search(s):
                    near = " ".join(s[max(0, m.start() - 40) : m.end() + 40].split())
                    out.append(f"{a.summary.slug} {u.slug}: „{near}“")
                    break
    return out


def check(acts: Iterable[Act]) -> None:
    if bad := found(acts):
        raise FurnitureError(
            f"{len(bad)} provisions carry a database's name or footer, not the law's words:\n  "
            + "\n  ".join(bad)
        )
