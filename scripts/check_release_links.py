#!/usr/bin/env python3
"""Validate the release link scan and defer confirmed prepublication dependencies."""

import argparse
import json
import subprocess
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit


# The three official records respond outside the GitHub runner. The scheduled
# audit still checks them with the shared strict Lychee settings.
STANDARDS_504_URLS = {
    "https://www.ttbz.org.cn/standardDetail.html?id=1c2fa5873f1846fbadc7d12c160c0015",
    "https://www.ttbz.org.cn/standardDetail.html?id=g41m52bnae65ralm3nfk6efvbubfrd3",
    "https://www.ttbz.org.cn/standardDetail.html?id=8yqjplnt5uczvv55t0u7jjoprfqtbda",
}


class TranslationPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.canonical = None
        self.links = set()

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "link" and attrs.get("rel") == "canonical":
            self.canonical = attrs.get("href")
        if tag == "a" and "data-language-target" in attrs:
            self.links.add((attrs["data-language-target"], attrs.get("href")))


def generated_translation_source(url, public_root):
    translated = urlsplit(url)
    if (translated.scheme, translated.netloc, translated.path) != ("https", "translate.google.com", "/translate") or translated.fragment:
        return None
    query = parse_qs(translated.query, keep_blank_values=True)
    if set(query) != {"sl", "tl", "u"} or query["sl"] != ["zh-CN"] or query["tl"] not in (["en"], ["de"]) or len(query["u"]) != 1:
        return None
    canonical = query["u"][0]
    source = urlsplit(canonical)
    if (source.scheme, source.netloc) != ("https", "bluedog.website") or source.query or source.fragment:
        return None
    if not source.path.startswith("/posts/archive/") or not source.path.endswith("/"):
        return None
    path = unquote(source.path)
    if ".." in path.split("/") or "\x00" in path:
        return None
    page = (public_root / path.lstrip("/") / "index.html").resolve()
    if not page.is_relative_to(public_root.resolve()) or not page.is_file():
        return None
    parsed = TranslationPage()
    parsed.feed(page.read_text(encoding="utf-8"))
    if parsed.canonical == canonical and (query["tl"][0], url) in parsed.links:
        return source.path
    return None


def live_source_status(path):
    try:
        response = subprocess.run(
            ["curl", "--head", "--silent", "--max-time", "8", "--output", "/dev/null",
             "--write-out", "%{http_code}", "--header", "Cache-Control: no-cache",
             f"https://bluedog.website{path}"],
            capture_output=True, text=True, timeout=10, check=True,
        )
        return int(response.stdout)
    except (OSError, ValueError, subprocess.SubprocessError):
        return None


def classify(report, exit_code, public_root=None):
    if exit_code not in (0, 2):
        raise ValueError(f"unexpected Lychee exit code {exit_code}")
    if report["detailed_stats"] is not True or report["successful"] < 1:
        raise ValueError("Lychee did not report a completed site scan")

    failures = []
    deferred = set()
    source_status = {}
    for counter, map_name in (("errors", "error_map"), ("timeouts", "timeout_map")):
        records = [item for items in report[map_name].values() for item in items]
        if len(records) != report[counter]:
            raise ValueError(f"incomplete Lychee {map_name}")
        for record in records:
            url = record["url"]
            code = record["status"].get("code")
            if counter == "errors" and code == 504 and url in STANDARDS_504_URLS:
                deferred.add(url)
                continue
            if counter == "errors" and code == 404 and public_root is not None:
                source = generated_translation_source(url, public_root)
                if source:
                    if source not in source_status:
                        source_status[source] = live_source_status(source)
                    if source_status[source] == 404:
                        deferred.add(url)
                        continue
            failures.append((url, code))

    if (exit_code == 2) != bool(report["errors"] + report["timeouts"]):
        raise ValueError("Lychee exit code and report disagree")
    return failures, deferred


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("exit_code", type=int)
    parser.add_argument("--public-root", type=Path)
    args = parser.parse_args()
    try:
        failures, deferred = classify(json.loads(args.report.read_text()), args.exit_code, args.public_root)
    except (OSError, ValueError, TypeError, KeyError, AttributeError) as error:
        print(f"Link gate could not validate the Lychee scan: {error}")
        return 1

    for url in sorted(deferred):
        if url in STANDARDS_504_URLS:
            print(f"::warning::Official standard returned HTTP 504 from GitHub Actions. "
                  f"The separate link audit still checks {url}")
        else:
            print(f"::warning::Translation depends on an article that is in this build and still returns "
                  f"HTTP 404 on the public site. The separate link audit still checks {url}")
    for url, code in failures:
        print(f"Blocking link result: {url!r} ({code or 'request failed'})")
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
