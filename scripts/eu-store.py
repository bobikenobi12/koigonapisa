#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2027 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""The EU snapshot (docs/EU.md) lives in an asset of a draft GitHub release, as the export does
(scripts/export-store.py). Git holds ``data/eu.json``: which release, the asset's sha256, when the
snapshot was taken, its totals, and the attribution that goes with every copy.

    eu-store.py fetch [--dir data/eu]       download, verify, write acts.jsonl, meta.json and
                                            shards/<kind><year>.jsonl (what the site reads,
                                            apps/web/lib/eu.ts); no data/eu.json yet: nothing
                                            to do, exit 0
    eu-store.py pack <dir> <asset>          deterministic gzip of <dir>/acts.jsonl
    eu-store.py publish <dir> <tag>         pack, create the draft, upload, write data/eu.json

Standard library only.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
POINTER = ROOT / "data" / "eu.json"
ASSET = "eu-acts.jsonl.gz"
REPO = os.environ.get("GITHUB_REPOSITORY", "bobikenobi12/koigonapisa")


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def pack(src: Path, out: Path) -> None:
    """gzip without a name or a timestamp: the same acts always give the same bytes."""
    out.parent.mkdir(parents=True, exist_ok=True)
    with (
        (src / "acts.jsonl").open("rb") as f,
        out.open("wb") as g,
        gzip.GzipFile(filename="", fileobj=g, mode="wb", mtime=0, compresslevel=9) as gz,
    ):
        shutil.copyfileobj(f, gz)


def pointer(src: Path, asset: Path, tag: str) -> dict[str, object]:
    meta = json.loads((src / "meta.json").read_text(encoding="utf-8"))
    if meta.get("partial"):
        raise SystemExit("a partial snapshot (a sample) is never published")
    return {
        "release": tag,
        "asset": ASSET,
        "url": f"https://github.com/{REPO}/releases/download/{tag}/{ASSET}",
        "sha256": sha256(asset),
        "bytes": asset.stat().st_size,
        "acts": sha256(src / "acts.jsonl"),
        **meta,
    }


def shard(dest: Path) -> int:
    """acts.jsonl → shards/<kind><year>.jsonl, the acts of one type and year each: the site
    opens only the shard of the act it is asked about."""
    out = dest / "shards"
    if out.exists():
        shutil.rmtree(out)
    out.mkdir(parents=True)
    by: dict[str, list[str]] = {}
    with (dest / "acts.jsonl").open(encoding="utf-8") as f:
        for line in f:
            if line.strip():
                celex = json.loads(line)["celex"]
                by.setdefault(celex[5] + celex[1:5], []).append(line if line.endswith("\n") else line + "\n")
    for name, lines in by.items():
        (out / f"{name}.jsonl").write_text("".join(lines), encoding="utf-8")
    return len(by)


def fetch(dest: Path, path: Path = POINTER) -> int:
    if not path.exists():
        print(f"no {path.name}: no EU snapshot has been published")
        return 0
    doc = json.loads(path.read_text(encoding="utf-8"))
    acts = dest / "acts.jsonl"
    if acts.exists() and sha256(acts) == doc["acts"] and (dest / "shards").is_dir():
        print(f"{dest}: already the snapshot of {doc['release']}")
        return 0
    with tempfile.TemporaryDirectory() as tmp:
        asset = Path(tmp) / ASSET
        req = urllib.request.Request(str(doc["url"]), headers={"User-Agent": "koigonapisa-ci"})
        try:
            with urllib.request.urlopen(req, timeout=600) as r, asset.open("wb") as f:  # noqa: S310
                shutil.copyfileobj(r, f)
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            # a draft: gh finds it by its tag, for who may write to the repository
            done = subprocess.run(
                ["gh", "release", "download", str(doc["release"]), "--repo", REPO, "--pattern", ASSET, "--dir", tmp],
                check=False,
            )  # fmt: skip
            if done.returncode:
                print(f"{doc['release']} is not public: needs GH_TOKEN with contents: write", file=sys.stderr)
                return 1
        got = sha256(asset)
        if got != doc["sha256"]:
            print(f"{doc['url']}: sha256 {got} != {doc['sha256']}", file=sys.stderr)
            return 1
        dest.mkdir(parents=True, exist_ok=True)
        with gzip.open(asset, "rb") as g, acts.open("wb") as f:
            shutil.copyfileobj(g, f)
    keep = ("takenAt", "endpoint", "licence", "attribution", "attributionBg", "partial", "totals")
    meta = {k: doc[k] for k in keep if k in doc}
    (dest / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    n = shard(dest)
    print(f"{dest}: the EU snapshot of {doc['release']} (taken {doc.get('takenAt')}), {n} shards")
    return 0


def publish(src: Path, tag: str) -> int:
    with tempfile.TemporaryDirectory() as tmp:
        asset = Path(tmp) / ASSET
        pack(src, asset)
        doc = pointer(src, asset, tag)
        subprocess.run(
            ["gh", "release", "create", tag, str(asset), "--repo", REPO, "--draft",
             "--title", f"EU acts {str(doc['takenAt'])[:10]} ({tag})",
             "--notes", f"Snapshot of EU regulations, directives and decisions from CELLAR, read through data/eu.json (docs/EU.md).\n\n{doc['attribution']}"],
            check=True,
        )  # fmt: skip
        POINTER.write_text(json.dumps(doc, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"published {tag}: {doc['bytes']} bytes, sha256 {doc['sha256']}")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    f = sub.add_parser("fetch")
    f.add_argument("--dir", type=Path, default=ROOT / "data" / "eu")
    k = sub.add_parser("pack")
    k.add_argument("src", type=Path)
    k.add_argument("out", type=Path)
    h = sub.add_parser("shard")
    h.add_argument("dir", type=Path)
    u = sub.add_parser("publish")
    u.add_argument("src", type=Path)
    u.add_argument("tag")
    a = ap.parse_args()
    if a.cmd == "fetch":
        return fetch(a.dir)
    if a.cmd == "shard":
        print(f"{shard(a.dir)} shards")
        return 0
    if a.cmd == "pack":
        pack(a.src, a.out)
        return 0
    return publish(a.src, a.tag)


if __name__ == "__main__":
    raise SystemExit(main())
