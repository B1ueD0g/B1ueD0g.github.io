#!/usr/bin/env python3
"""Exercise the real IndexNow functions against a bounded local HTTP fixture."""
from __future__ import annotations

import contextlib
import importlib.util
import io
import json
import re
import shlex
import subprocess
import sys
import tempfile
import threading
import tomllib
import unittest
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode

sys.dont_write_bytecode = True
from check_release_links import STANDARDS_504_URLS, classify

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location("submit_indexnow", ROOT / "scripts/submit_indexnow.py")
indexnow = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(indexnow)
KEY = "local-indexnow-key-20261014"
MIIT_URL = "https://beian.miit.gov.cn/"
MIIT_EXCLUSION = r"^https://beian[.]miit[.]gov[.]cn/$"
MIIT_NONMATCHES = [
    "http://beian.miit.gov.cn/",
    "https://beian.miit.gov.cn/other",
    "https://beian.miit.gov.cn/?check=1",
    "https://beian.miit.gov.cn/#other",
    "https://miit.gov.cn/",
    "https://sub.beian.miit.gov.cn/",
    "https://beian.miit.gov.cn.example.com/",
    "https://beianxmiitygovzcn.com/",
    "https://beian.miit.gov.cn:444/",
    "https://someone@beian.miit.gov.cn/",
    "https://www.microsoft.com/",
]


class FixtureHandler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def respond(self, code, body=b"", content_type="text/plain; charset=utf-8"):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.server.events.append(("GET", self.path))
        if self.path.startswith("/status/"):
            return self.respond(int(self.path.rsplit("/", 1)[-1]), b"local link-status fixture")
        if self.path == "/bad-key.txt":
            return self.respond(200, b"wrong-public-key")
        if self.path == "/bom-key.txt":
            return self.respond(200, b"\xef\xbb\xbf" + KEY.encode())
        if self.path == "/invalid-utf8.txt":
            return self.respond(200, b"\xff\xfe")
        if self.path == "/missing-key.txt":
            return self.respond(404, b"key file missing")
        if self.path == "/retry-key.txt" and not self.server.retried:
            self.server.retried = True
            return self.respond(404, b"edge has not published key yet")
        if self.path == "/redirect-key.txt":
            self.send_response(302)
            self.send_header("Location", f"http://localhost:{self.server.server_port}/key.txt")
            self.end_headers()
            return
        self.respond(200, (KEY + "\n").encode())

    def do_POST(self):
        body = self.rfile.read(int(self.headers["Content-Length"]))
        payload = json.loads(body)
        self.server.events.append(("POST", self.path, self.headers["Content-Type"], payload))
        if self.path == "/submit/disconnect":
            self.close_connection = True
            return
        code = int(self.path.rsplit("/", 1)[-1])
        error = {"errorCode": "UserForbiddedToAccessSite", "message": "Please verify the site using the key"}
        self.respond(code, b"" if code == 204 else json.dumps(error if code >= 400 else {"received": True}).encode(), "application/json")


def job(text, name):
    match = re.search(rf"(?ms)^  {re.escape(name)}:\n(.*?)(?=^  [A-Za-z_-]+:\n|\Z)", text)
    if not match:
        raise AssertionError(f"Workflow job missing: {name}")
    return match.group(1)


def workflow_lychee_args(text, workspace):
    """Read the action's actual folded args without a YAML dependency."""
    action = text.split("uses: lycheeverse/lychee-action@v2\n", 1)[1]
    match = re.search(r"(?m)^(?P<indent> +)args: >\n(?P<lines>(?:(?P=indent) +[^\n]*(?:\n|$))+)", action)
    if not match:
        raise AssertionError("Lychee action is missing folded args")
    arguments = " ".join(line.strip() for line in match.group("lines").splitlines())
    arguments = arguments.replace("${{ github.workspace }}", workspace)
    return arguments, shlex.split(arguments)


def action_shell_args(arguments):
    """Reproduce v2 entrypoint's eval with a harmless argv-capture function."""
    script = 'lychee() { printf "%s\\0" "$@"; }; ARGS="$1"; shift; eval lychee ${ARGS}'
    result = subprocess.run(["bash", "-c", script, "lychee-action-fixture", arguments,
                             "SHELL_EXPANSION_CANARY"], capture_output=True, check=True)
    return result.stdout.decode().rstrip("\0").split("\0")


def check_lychee_workflow_fixtures(binary):
    """Exercise parsed workflow args with the pinned binary; no external requests."""
    version = subprocess.check_output([str(binary), "--version"], text=True).strip()
    if version != "lychee 0.24.2":
        raise AssertionError(f"Expected pinned lychee 0.24.2, got {version}")
    receipts = []
    with tempfile.TemporaryDirectory(prefix="bluedog-lychee-remap-") as directory:
        workspace = Path(directory)
        public = workspace / "public"
        (public / "assets").mkdir(parents=True)
        (public / "assets" / "current.css").write_text("body{color:inherit}")
        sources = {
            "present": '<a href="https://bluedog.website/assets/current.css">absolute</a>'
                       '<a href="/assets/current.css">root-relative</a>'
                       '<a href="https://bluedog.website/assets/current.css?v=2">query</a>',
            "missing": '<a href="https://bluedog.website/assets/current.css">present</a>'
                       '<a href="https://bluedog.website/assets/missing.css">missing</a>',
            "foreign": '<a href="https://bluedog.website.evil.invalid/assets/current.css">foreign</a>',
        }
        for name, content in sources.items():
            (workspace / f"{name}.html").write_text(content)
        for filename in ("hugo.yml", "link-check.yml"):
            text = (ROOT / ".github/workflows" / filename).read_text()
            arguments, parsed = workflow_lychee_args(text, str(workspace))
            if action_shell_args(arguments) != parsed:
                raise AssertionError(f"Action shell expanded workflow args: {filename}")
            # Replace only production input globs with bounded local fixtures.
            core = parsed[:parsed.index("--no-progress") + 1]
            for case, expected in (("present", 0), ("missing", 2)):
                report = workspace / f"{filename}-{case}.json"
                command = [str(binary), *core, "--offline", "--cache=false", "--format", "json",
                           "--output", str(report), str(workspace / f"{case}.html")]
                result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=10)
                if result.returncode != expected:
                    raise AssertionError(f"{filename} {case}: {result.returncode}: {result.stderr}")
                data = json.loads(report.read_text())
                if case == "present" and (data["successful"] != 3 or data["remaps"] != 2):
                    raise AssertionError(f"{filename}: present links were not checked/remapped: {data}")
                if case == "missing" and data["errors"] != 1:
                    raise AssertionError(f"{filename}: missing local file did not fail: {data}")
                failures, deferred = classify(data, result.returncode)
                if len(failures) != int(case == "missing") or deferred:
                    raise AssertionError(f"Release gate disagrees with Lychee for {filename} {case}")
                receipts.append({"workflow": filename, "case": case, "exit_code": result.returncode,
                                 "successful": data["successful"], "errors": data["errors"], "remaps": data["remaps"]})
            result = subprocess.run([str(binary), *core, "--dump", str(workspace / "foreign.html")],
                                    cwd=ROOT, capture_output=True, text=True, timeout=10)
            if result.returncode or "https://bluedog.website.evil.invalid/assets/current.css" not in result.stdout or "file:" in result.stdout:
                raise AssertionError(f"{filename}: foreign origin was remapped: {result.stdout} {result.stderr}")
            receipts.append({"workflow": filename, "case": "foreign_not_remapped", "exit_code": 0})
    return {"lychee_version": version, "network_requests": 0, "fixtures": receipts}


def check_lychee_miit_exception(binary):
    """Prove the exact exclusion and unrelated HTTP failures with the real checker."""
    receipts = []
    server = ThreadingHTTPServer(("127.0.0.1", 0), FixtureHandler)
    server.events = []
    worker = threading.Thread(target=server.serve_forever, daemon=True)
    worker.start()
    origin = f"http://127.0.0.1:{server.server_port}"
    try:
        with tempfile.TemporaryDirectory(prefix="bluedog-miit-exception-") as directory:
            workspace = Path(directory)
            (workspace / "public").mkdir()
            boundary = workspace / "boundary.html"
            # These forms normalize to the same HTTPS root, rather than new exceptions.
            roots = [MIIT_URL, "https://beian.miit.gov.cn", "https://beian.miit.gov.cn:443/"]
            boundary.write_text("".join(f'<a href="{url}">link</a>' for url in roots + MIIT_NONMATCHES))
            failures = workspace / "failures.html"
            failures.write_text(f'<a href="{MIIT_URL}">filing</a>' + "".join(
                f'<a href="https://fixture.example.com/{status}">failure</a>' for status in (404, 500, 521)))
            for filename in ("hugo.yml", "link-check.yml"):
                _, parsed = workflow_lychee_args((ROOT / ".github/workflows" / filename).read_text(), str(workspace))
                core = parsed[:parsed.index("--no-progress") + 1]
                result = subprocess.run([str(binary), *core, "--dump", str(boundary)],
                                        cwd=ROOT, capture_output=True, text=True, timeout=10)
                if result.returncode:
                    raise AssertionError(result.stderr)
                rows = result.stdout.splitlines()
                source = f" ({boundary})"
                excluded = {line.removesuffix(" [excluded]").removesuffix(source)
                            for line in rows if line.endswith(" [excluded]")}
                checked = {line.removesuffix(source) for line in rows if not line.endswith(" [excluded]")}
                if excluded != {MIIT_URL} or checked != set(MIIT_NONMATCHES):
                    raise AssertionError(f"{filename}: exclusion escaped the canonical root: {rows}")
                report = workspace / f"{filename}-http-errors.json"
                server.events.clear()
                # Map only these fixture URLs to localhost. Production private-IP and
                # retry settings are overridden only for this bounded local test.
                command = [str(binary), *core, "--cache=false", "--max-retries", "0",
                           "--exclude-all-private=false", "--timeout", "2", "--remap",
                           rf"^https://fixture[.]example[.]com/(.*)$ {origin}/status/$1",
                           "--format", "json", "--output", str(report), str(failures)]
                result = subprocess.run(command, cwd=ROOT, capture_output=True, text=True, timeout=10)
                data = json.loads(report.read_text())
                if result.returncode != 2 or data["errors"] != 3 or data["successful"] != 0:
                    raise AssertionError(f"{filename}: other HTTP errors stopped failing: {data}")
                if sorted(server.events) != [("GET", f"/status/{status}") for status in (404, 500, 521)]:
                    raise AssertionError(f"{filename}: unexpected fixture traffic: {server.events}")
                receipts.append({"workflow": filename, "only_excluded_url": sorted(excluded),
                                 "checked_boundary_urls": len(checked), "http_errors": data["errors"],
                                 "exit_code": result.returncode, "local_requests": len(server.events)})
    finally:
        server.shutdown()
        server.server_close()
        worker.join(timeout=2)
    return receipts


class ReleaseIntegrations(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), FixtureHandler)
        cls.server.events = []
        cls.server.retried = False
        cls.worker = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.worker.start()
        cls.origin = f"http://127.0.0.1:{cls.server.server_port}"
        cls.temp = tempfile.TemporaryDirectory(prefix="bluedog-indexnow-")
        cls.sitemap = Path(cls.temp.name) / "sitemap.xml"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.worker.join(timeout=2)
        cls.temp.cleanup()

    def setUp(self):
        self.server.events.clear()
        self.server.retried = False
        self.write_sitemap([self.origin + "/article/"])

    def write_sitemap(self, urls):
        import xml.etree.ElementTree as ET
        root = ET.Element("urlset", xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")
        for url in urls:
            ET.SubElement(ET.SubElement(root, "url"), "loc").text = url
        self.sitemap.write_bytes(ET.tostring(root, encoding="utf-8", xml_declaration=True))

    def run_cli(self, status=200, key_path="/key.txt", *extra):
        stdout, stderr = io.StringIO(), io.StringIO()
        argv = ["--sitemap", str(self.sitemap), "--host", "127.0.0.1", "--key", KEY,
                "--key-location", self.origin + key_path, "--endpoint", self.origin + f"/submit/{status}",
                "--key-check-attempts", "1", "--key-check-delay", "0", *extra]
        with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
            code = indexnow.main(argv)
        return code, stdout.getvalue(), stderr.getvalue()

    def test_accepted_statuses_and_real_payload(self):
        for status in (200, 202):
            with self.subTest(status=status):
                self.server.events.clear()
                code, stdout, stderr = self.run_cli(status)
                self.assertEqual(code, 0, stderr)
                self.assertIn(f"HTTP {status}", stdout)
                self.assertEqual("key validation pending" in stdout, status == 202)
                self.assertIn("does not confirm crawling or indexing", stdout)
                self.assertEqual(self.server.events[0], ("GET", "/key.txt"))
                posts = [event for event in self.server.events if event[0] == "POST"]
                self.assertEqual(len(posts), 1)
                self.assertEqual(posts[0][2], "application/json; charset=utf-8")
                self.assertEqual(posts[0][3], {"host": "127.0.0.1", "key": KEY,
                    "keyLocation": self.origin + "/key.txt", "urlList": [self.origin + "/article/"]})

    def test_http_errors_remain_failures_with_response_body(self):
        for status in (403, 422, 429, 500, 204):
            with self.subTest(status=status):
                self.server.events.clear()
                code, stdout, stderr = self.run_cli(status)
                self.assertEqual(code, 1)
                self.assertIn(f"HTTP {status}", stderr)
                self.assertNotIn("notification receipt", stdout)
                if status != 204:
                    self.assertIn("UserForbiddedToAccessSite", stderr)
                self.assertEqual(len([event for event in self.server.events if event[0] == "POST"]), 1)

    def test_transport_failure_is_not_a_receipt(self):
        code, stdout, stderr = self.run_cli("disconnect")
        self.assertEqual(code, 1)
        self.assertIn("IndexNow POST", stderr)
        self.assertIn("failed", stderr)
        self.assertNotIn("notification receipt", stdout)

    def test_bad_public_key_prevents_all_post_requests(self):
        for key_path, expected in [("/bad-key.txt", "does not match"), ("/bom-key.txt", "BOM"),
                                   ("/invalid-utf8.txt", "not UTF-8"), ("/missing-key.txt", "HTTP 404"),
                                   ("/redirect-key.txt", "different host")]:
            with self.subTest(key_path=key_path):
                self.server.events.clear()
                code, _stdout, stderr = self.run_cli(200, key_path)
                self.assertEqual(code, 1)
                self.assertIn(expected, stderr)
                self.assertFalse(any(event[0] == "POST" for event in self.server.events))

    def test_invalid_host_key_and_url_scope_are_rejected_before_network(self):
        valid = ("127.0.0.1", KEY, self.origin + "/key.txt", [self.origin + "/article/"])
        invalid = [
            ("https://127.0.0.1", *valid[1:]),
            ("127.0.0.1", "short", *valid[2:]),
            ("127.0.0.1", KEY, "https://other.example/key.txt", valid[3]),
            (*valid[:3], ["https://other.example/article/"]),
            (*valid[:3], [self.origin + "/未编码/"]),
            ("127.0.0.1", KEY, self.origin + "/catalog/key.txt", [self.origin + "/outside/"]),
            ("127.0.0.1", KEY, self.origin + "/catalog/key.txt", [self.origin + "/catalog/%2e%2e/outside/"]),
        ]
        for case in invalid:
            with self.subTest(case=case):
                with self.assertRaises(ValueError):
                    indexnow.validate_submission(*case)
        self.assertEqual(self.server.events, [])

    def test_cli_scope_error_and_empty_sitemap_are_nonzero(self):
        for urls, expected in [(["https://other.example/article/"], "different host"), ([], "No URLs")]:
            self.write_sitemap(urls)
            code, _stdout, stderr = self.run_cli()
            self.assertEqual(code, 1)
            self.assertIn(expected, stderr)
            self.assertEqual(self.server.events, [])

    def test_sitemap_deduplication_and_index_rejection(self):
        self.write_sitemap([self.origin + "/article/", self.origin + "/article/"])
        self.assertEqual(indexnow.parse_sitemap(self.sitemap), [self.origin + "/article/"])
        self.sitemap.write_text('<sitemapindex><sitemap><loc>https://example.com/sitemap.xml</loc></sitemap></sitemapindex>')
        with self.assertRaisesRegex(ValueError, "not a sitemap index"):
            indexnow.parse_sitemap(self.sitemap)

    def test_dry_run_and_key_only_never_submit(self):
        code, stdout, stderr = self.run_cli(200, "/key.txt", "--dry-run")
        self.assertEqual(code, 0, stderr)
        self.assertIn("no network request", stdout)
        self.assertEqual(self.server.events, [])
        code, stdout, stderr = self.run_cli(200, "/key.txt", "--check-key-only")
        self.assertEqual(code, 0, stderr)
        self.assertIn("no URLs submitted", stdout)
        self.assertEqual(self.server.events, [("GET", "/key.txt")])

    def test_bounded_key_retry_waits_for_publication(self):
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            indexnow.preflight_key(self.origin + "/retry-key.txt", KEY, 2, 2, 0)
        self.assertEqual(self.server.events, [("GET", "/retry-key.txt"), ("GET", "/retry-key.txt")])

    def test_batch_limit_and_failure_do_not_skip_to_next_batch(self):
        self.write_sitemap([self.origin + "/one/", self.origin + "/two/"])
        code, _stdout, stderr = self.run_cli(403, "/key.txt", "--batch-size", "1")
        self.assertEqual(code, 1)
        self.assertIn("HTTP 403", stderr)
        self.assertEqual(len([event for event in self.server.events if event[0] == "POST"]), 1)

    def test_same_origin_remap_survives_action_shell_parsing(self):
        workspace = "/fixture/workspace"
        expected = r"^https://bluedog[.]website/(.*)$ file://" + workspace + "/public/$1"
        for filename in ("hugo.yml", "link-check.yml"):
            with self.subTest(workflow=filename):
                text = (ROOT / ".github/workflows" / filename).read_text()
                arguments, parsed = workflow_lychee_args(text, workspace)
                self.assertEqual(parsed.count("--remap"), 1)
                self.assertEqual(parsed[parsed.index("--remap") + 1], expected)
                self.assertEqual(parsed[parsed.index("--root-dir") + 1], workspace + "/public")
                # lychee-action@v2 uses eval, so shlex alone cannot prove $1 survives.
                self.assertEqual(action_shell_args(arguments), parsed)
                quoted = "'" + expected + "'"
                self.assertIn(quoted, arguments)
                polluted = action_shell_args(arguments.replace(quoted, '"' + expected + '"'))
                self.assertNotEqual(polluted[polluted.index("--remap") + 1], expected)
                self.assertIn("SHELL_EXPANSION_CANARY", polluted[polluted.index("--remap") + 1])

    def test_pinned_lychee_and_post_deployment_wiring(self):
        config = tomllib.loads((ROOT / ".lychee.toml").read_text())
        self.assertEqual(config["verbose"], "info")
        for filename in ("hugo.yml", "link-check.yml"):
            text = (ROOT / ".github/workflows" / filename).read_text()
            actions = re.findall(r"lycheeverse/lychee-action@v2\n\s+with:\n\s+lycheeVersion:\s*(\S+)", text)
            self.assertEqual(actions, ["v0.24.2"], filename)
            self.assertIn('--root-dir "${{ github.workspace }}/public"', text, filename)
        link_workflow = (ROOT / ".github/workflows/link-check.yml").read_text()
        self.assertIn('hugo-version: "0.157.0"', link_workflow)
        text = (ROOT / ".github/workflows/hugo.yml").read_text()
        build, notification = job(text, "build"), job(text, "indexnow")
        self.assertNotIn("scripts/submit_indexnow.py", build)
        self.assertIn("needs: deploy", notification)
        self.assertNotIn("continue-on-error", notification)
        self.assertIn("permissions:\n      contents: read", notification)
        self.assertIn("name: indexnow-sitemap\n          path: public/sitemap.xml", build)
        self.assertIn("if-no-files-found: error", build)
        self.assertIn("name: indexnow-sitemap\n          path: public", notification)
        self.assertIn("--sitemap public/sitemap.xml", notification)
        key = re.search(r'INDEXNOW_KEY: "([A-Za-z0-9-]+)"', notification).group(1)
        location = re.search(r'INDEXNOW_KEY_LOCATION: "([^"]+)"', notification).group(1)
        self.assertEqual(location, f"https://bluedog.website/{key}.txt")
        self.assertEqual((ROOT / "static" / f"{key}.txt").read_bytes(), key.encode("ascii"))
        site = tomllib.loads((ROOT / "hugo.toml").read_text())
        self.assertEqual(site["params"]["indexNow"]["key"], key)
        self.assertEqual(site["params"]["indexNow"]["keyLocation"], location)
        self.assertIn(site["params"]["indexNow"]["endpoint"], notification)
        mask = ROOT / "static" / site["params"]["assets"]["safari_pinned_tab"].lstrip("/")
        import xml.etree.ElementTree as ET
        self.assertTrue(mask.is_file(), "Safari mask icon references a missing asset")
        svg = ET.parse(mask).getroot()
        self.assertEqual(svg.tag, "{http://www.w3.org/2000/svg}svg")
        self.assertGreater(len(svg.findall(".//{http://www.w3.org/2000/svg}path")), 0)

    def test_research_budget_and_blocking_link_gate(self):
        text = (ROOT / ".github/workflows/hugo.yml").read_text()
        build = job(text, "build")
        self.assertNotIn("continue-on-error", build)
        self.assertIn("format: json", build)
        self.assertIn("steps.release-links.outputs.exit_code", build)
        self.assertLess(build.index("python3 scripts/check_release_links.py"), build.index("actions/upload-pages-artifact"))
        self.assertIn("fail: true", (ROOT / ".github/workflows/link-check.yml").read_text())
        self.assertLess(build.index("lhci autorun"), build.index("python3 scripts/check_research_performance.py"))
        lighthouse = json.loads((ROOT / ".lighthouserc.json").read_text())
        self.assertEqual(lighthouse["ci"]["collect"]["numberOfRuns"], 3)
        self.assertEqual(lighthouse["ci"]["assert"]["assertions"]["total-blocking-time"][1]["maxNumericValue"], 200)
        config = tomllib.loads((ROOT / ".lychee.toml").read_text())
        self.assertEqual(config["accept"], [200, 206, 301, 302, 307, 308, 403, 429])
        self.assertEqual(config["exclude"], ["^mailto:", "^tel:", "^javascript:", "^#", MIIT_EXCLUSION])
        self.assertTrue(re.search(MIIT_EXCLUSION, MIIT_URL))
        for url in MIIT_NONMATCHES:
            self.assertFalse(re.search(MIIT_EXCLUSION, url), url)
        self.assertEqual(config["max_concurrency"], 16)
        self.assertEqual(config["hosts"]["translate.google.com"]["concurrency"], 1)
        for filename in ("hugo.yml", "link-check.yml"):
            workflow = (ROOT / ".github/workflows" / filename).read_text()
            self.assertIn("group: blog-link-audit\n      cancel-in-progress: false", workflow)

    def test_release_gate_defers_only_the_verified_gateway_failures(self):
        url = sorted(STANDARDS_504_URLS)[0]
        report = {
            "detailed_stats": True, "successful": 5, "errors": 1, "timeouts": 0,
            "error_map": {"public/research/index.html": [{"url": url, "status": {"code": 504}}]},
            "timeout_map": {},
        }
        self.assertEqual(classify(report, 2), ([], {url}))
        records = report["error_map"]["public/research/index.html"]
        for link, code in ((url, 404), (url, 500), (url + "&other=1", 504),
                           ("https://another.example/standard", 504), ("file:///public/missing.css", None)):
            with self.subTest(link=link, code=code):
                records.append({"url": link, "status": {"code": code}})
                report["errors"] = 2
                self.assertEqual(classify(report, 2), ([(link, code)], {url}))
                records.pop()
        with self.assertRaisesRegex(ValueError, "incomplete"):
            classify(report, 2)
        report["errors"] = 1
        with self.assertRaisesRegex(ValueError, "disagree"):
            classify(report, 0)
        with self.assertRaisesRegex(ValueError, "unexpected"):
            classify(report, 1)
        report["timeouts"] = 1
        report["timeout_map"] = {"public/research/index.html": [{"url": url, "status": {}}]}
        self.assertEqual(classify(report, 2), ([(url, None)], {url}))

    def test_release_gate_defers_only_translations_of_unpublished_built_articles(self):
        source_path = "/posts/archive/%E6%8A%80%E6%9C%AF/preview/"
        canonical = "https://bluedog.website" + source_path

        def translation(language, source=canonical):
            return "https://translate.google.com/translate?" + urlencode({"sl": "zh-CN", "tl": language, "u": source})

        def report(*links, code=404):
            return {
                "detailed_stats": True, "successful": 10, "errors": len(links), "timeouts": 0,
                "error_map": {"article/index.html": [{"url": url, "status": {"code": code}} for url in links]},
                "timeout_map": {},
            }

        english, german = translation("en"), translation("de")
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            page = root / "posts/archive/技术/preview/index.html"
            page.parent.mkdir(parents=True)
            page.write_text(
                f'<link rel=canonical href="{canonical}">'
                f'<a data-language-target=en href="{escape(english)}">English</a>'
                f'<a data-language-target=de href="{escape(german)}">Deutsch</a>',
                encoding="utf-8",
            )
            with patch("check_release_links.live_source_status", return_value=404) as live:
                self.assertEqual(classify(report(english, german), 2, root), ([], {english, german}))
                live.assert_called_once_with(source_path)
                for url in (
                    translation("fr"), translation("en", "https://other.example/"),
                    english + "&tl=de", english + "&extra=1", "https://other.example/",
                ):
                    self.assertEqual(classify(report(url), 2, root), ([(url, 404)], set()))
                self.assertEqual(classify(report(english, code=503), 2, root), ([(english, 503)], set()))
                page.write_text(f'<link rel=canonical href="{canonical}">', encoding="utf-8")
                self.assertEqual(classify(report(english), 2, root), ([(english, 404)], set()))
                page.write_text(
                    f'<link rel=canonical href="{canonical}"><a data-language-target=en href="{escape(english)}">English</a>',
                    encoding="utf-8",
                )
            for status in (200, 503, None):
                with patch("check_release_links.live_source_status", return_value=status):
                    self.assertEqual(classify(report(english), 2, root), ([(english, 404)], set()))


if __name__ == "__main__":
    if "--lychee-binary" in sys.argv:
        position = sys.argv.index("--lychee-binary")
        binary = Path(sys.argv[position + 1]).resolve()
        del sys.argv[position:position + 2]
        receipts = check_lychee_workflow_fixtures(binary)
        receipts["miit_exception"] = check_lychee_miit_exception(binary)
        print(json.dumps(receipts, indent=2))
    unittest.main(verbosity=2)
