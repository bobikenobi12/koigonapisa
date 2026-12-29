#!/usr/bin/env python3
# SPDX-FileCopyrightText: 2026 Borislav Borisov
# SPDX-License-Identifier: Apache-2.0
"""Copy every release asset to the private blob container, with a manifest. Deletes nothing.

    backup-releases.py            copy what is missing, read every copy back, write the manifest

Blobs: releases/<tag>/<asset> (the layout scripts/export-store.py reads), metadata sha256.
Manifest: manifest/<UTC time>.json, with each release's own record, so a release can be made again,
and the list of files and revisions of the Hugging Face dataset (list only).
Environment: BLOB_CONTAINER_URL, BLOB_SAS (never printed), GH_TOKEN. Standard library only.
"""

import hashlib
import json
import os
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

REPO = os.environ.get("GITHUB_REPOSITORY", "bobikenobi12/koigonapisa")
BASE = os.environ["BLOB_CONTAINER_URL"].rstrip("/")
SAS = os.environ["BLOB_SAS"].lstrip("?")
HF = "https://huggingface.co/api/datasets/alethialabs/koigonapisa"


def blob(method, name, data=None, headers=None):
    url = f"{BASE}/{urllib.parse.quote(name)}?{SAS}"
    h = {"x-ms-version": "2023-11-03", **(headers or {})}
    return urllib.request.urlopen(
        urllib.request.Request(url, data=data, method=method, headers=h), timeout=900
    )


def digest(stream, out=None):
    h, n = hashlib.sha256(), 0
    while chunk := stream.read(1 << 20):
        h.update(chunk)
        n += len(chunk)
        if out:
            out.write(chunk)
    return h.hexdigest(), n


def retry(fn, *a):
    for i in range(5):
        try:
            return fn(*a)
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 404) or i == 4:
                raise RuntimeError(f"HTTP {e.code}") from None  # no URL: it carries the SAS
        except OSError as e:
            if i == 4:
                raise RuntimeError(type(e).__name__) from None
        time.sleep(5 * 2**i)


def stored(name):
    try:
        with blob("HEAD", name) as r:
            return r.headers.get("x-ms-meta-sha256"), int(r.headers["Content-Length"])
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def copy(job):
    tag, a = job
    name, want = f"releases/{tag}/{a['name']}", (a["digest"] or "").removeprefix("sha256:")
    have = retry(stored, name)
    if not (have and have == (want, a["size"])):
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / "asset"

            def down():
                req = urllib.request.Request(a["browser_download_url"])
                with urllib.request.urlopen(req, timeout=900) as r, p.open("wb") as f:
                    return digest(r, f)

            sha, size = retry(down)
            if size != a["size"] or (want and sha != want):
                raise RuntimeError(f"{name}: download differs from GitHub's record")

            def up():
                with p.open("rb") as f:
                    blob("PUT", name, f, {
                        "x-ms-blob-type": "BlockBlob", "Content-Length": str(size),
                        "Content-Type": "application/octet-stream", "x-ms-meta-sha256": sha,
                    }).close()  # fmt: skip

            retry(up)

    def back():
        with blob("GET", name) as r:
            return digest(r)

    sha, size = retry(back)
    if size != a["size"] or (want and sha != want):
        raise RuntimeError(f"{name}: the copy differs")
    print(f"ok {size:>11} {sha[:12]} {name}", flush=True)
    return {"release": tag, "asset": a["name"], "bytes": size, "sha256": sha,
            "githubDigest": a["digest"], "blob": name, "downloads": a["download_count"]}  # fmt: skip


def hf():
    def get(url):
        with urllib.request.urlopen(url, timeout=60) as r:
            return json.load(r), r.headers.get("Link")

    info, _ = get(HF)
    out = {"info": info, "refs": get(HF + "/refs")[0], "commits": {}, "files": []}
    for b in out["refs"]["branches"]:
        out["commits"][b["name"]] = get(f"{HF}/commits/{urllib.parse.quote(b['name'], safe='')}")[0]
    url = HF + "/tree/main?recursive=true&expand=true"
    while url:
        page, link = get(url)
        out["files"] += page
        url = link.split("<")[1].split(">")[0] if link and 'rel="next"' in link else None
    return out


def main():
    raw = subprocess.run(
        ["gh", "api", "--paginate", "--slurp", f"repos/{REPO}/releases?per_page=100"],
        check=True, capture_output=True, text=True,
    ).stdout  # fmt: skip
    releases = [r for page in json.loads(raw) for r in page]
    jobs = [(r["tag_name"], a) for r in releases for a in r["assets"]]
    with ThreadPoolExecutor(6) as ex:
        rows = list(ex.map(copy, jobs))
    try:
        face = hf()
    except Exception as e:  # the list is extra: the copies stand without it
        face = {"error": f"{type(e).__name__}: {e}"}
    keep = ("tag_name", "name", "body", "draft", "prerelease", "target_commitish", "created_at", "published_at")
    doc = {
        "repo": REPO, "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "releases": [{k: r[k] for k in keep} | {"assets": len(r["assets"])} for r in releases],
        "assets": rows, "huggingface": face,
    }  # fmt: skip
    body = json.dumps(doc, ensure_ascii=False, indent=1).encode()
    name = f"manifest/{doc['at'].replace(':', '')}.json"
    sha = hashlib.sha256(body).hexdigest()
    retry(lambda: blob("PUT", name, body, {
        "x-ms-blob-type": "BlockBlob", "Content-Type": "application/json", "x-ms-meta-sha256": sha,
    }).close())  # fmt: skip
    bad = [x for x in rows if x["githubDigest"] != f"sha256:{x['sha256']}"]
    files = face.get("files", [])
    lines = [
        f"releases {len(releases)}, assets {len(rows)} of {len(jobs)}, bytes {sum(x['bytes'] for x in rows)}",
        f"distinct sha256 {len({x['sha256'] for x in rows})}, differing from GitHub's digest {len(bad)}",
        f"manifest {name} sha256 {sha}",
        f"Hugging Face: revision {face.get('info', {}).get('sha')}, files {sum(f['type'] == 'file' for f in files)}, "
        f"bytes {sum(f.get('size', 0) for f in files)}, commits {({k: len(v) for k, v in face.get('commits', {}).items()})}, "
        f"downloads {face.get('info', {}).get('downloads')} {face.get('error', '')}",
    ]
    print("\n".join(lines))
    if s := os.environ.get("GITHUB_STEP_SUMMARY"):
        Path(s).write_text("\n".join(f"- {x}" for x in lines) + "\n", encoding="utf-8")
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
