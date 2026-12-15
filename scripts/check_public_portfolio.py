#!/usr/bin/env python3
"""Check the public portfolio against its dated, public-only source inventory."""
from __future__ import annotations

from collections import Counter
from copy import deepcopy
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

import yaml

ROOT = Path(__file__).resolve().parents[1]
AUDIT = ROOT / "docs/public-security-audit-2026-12-01.json"
VERAISON_AUDIT = ROOT / "docs/public-veraison-2026-12-15.json"
CNA_AUDIT = ROOT / "docs/public-cna-records.json"
CNA_REJECTIONS = ROOT / "docs/public-cve-rejections-2026-12-10.json"
DISCLOSURE_ADDITIONS = ROOT / "docs/public-disclosure-additions-2026-12-07.json"
PREVIOUS_AUDIT = ROOT / "docs/public-security-audit-2026-11-01.json"
LEGACY_AUDIT = ROOT / "docs/public-security-audit-2026-10-17.json"
REFRESH = ROOT / "docs/portfolio-refresh-2026-10-17.json"
NEW_CVES = {f"CVE-2026-{number}" for number in range(137018, 137031)}
HISTORICAL_CVES = {f"CVE-2022-{number}" for number in range(1407, 1410)}
VERAISON_IDS = {
    "GHSA-q46g-34w4-vhmp": "CVE-2026-151949",
    "GHSA-jj9v-7353-35cv": "CVE-2026-152000",
    "GHSA-9rfg-55gm-hwvw": "CVE-2026-152001",
    "GHSA-ccfw-q8vr-cww3": "CVE-2026-152002",
    "GHSA-cxxj-pvvx-6xcv": "CVE-2026-152003",
    "GHSA-pv6g-4385-q8c8": "CVE-2026-152004",
    "GHSA-ffg7-hfjp-rj7v": None,
    "GHSA-86rg-3pxr-6h8c": None,
}
EXPECTED_CVES = {
    "CVE-2026-92701", "CVE-2026-92702", "CVE-2026-109358", "CVE-2026-100833",
    *(f"CVE-2026-{108265 + offset}" for offset in range(5)),
    *NEW_CVES,
    *HISTORICAL_CVES,
    *(cve for cve in VERAISON_IDS.values() if cve),
}
INVENTORY_COUNTS_ERROR = "Wrong current inventory counts: expected 46 public, 31 CVE, 15 GHSA-only"
ADDITIONAL_GHSA_ROLES = {
    "GHSA-p7cc-p7c9-j9xc": "finder",
    "GHSA-9hmw-wr3m-ggcf": "reporter",
    "GHSA-ccph-wgxr-g5v2": "reporter",
}
ADDITIONAL_ATTRIBUTIONS = {
    "GHSA-p7cc-p7c9-j9xc": "卜宋博 · 发现者",
    "GHSA-9hmw-wr3m-ggcf": "卜宋博 · 报告者",
    "GHSA-ccph-wgxr-g5v2": "卜宋博 · 报告者",
    "CVE-2026-100833": "卜宋博 · 独立发现（研究草案）",
    **dict.fromkeys(HISTORICAL_CVES, "卜宋博 · 历史署名 Gabriel3476"),
}
NEW_GHSAS = {
    "GHSA-qp28-6j56-j83v", "GHSA-j83r-456j-5qj2", "GHSA-58mm-x75f-qv9h",
    "GHSA-83wg-c3jj-cf77", "GHSA-2w6f-8xrm-f9xw", "GHSA-gh56-wjpj-xppq",
    "GHSA-4pqf-h3v4-fq3c", "GHSA-4456-rr46-r7v6", "GHSA-qrvp-grrm-qpqv",
}
IETF_UPDATES = {
    "https://datatracker.ietf.org/doc/draft-bu-agentproto-security-principal-binding/": "-09 · 2026-11-17",
    "https://datatracker.ietf.org/doc/draft-mih-sato-agent-accountability-composition/": "-02 · 2026-11-02",
    "https://datatracker.ietf.org/doc/draft-usama-tls-fatt-extension/": "-11 · 2026-11-02",
    "https://datatracker.ietf.org/doc/draft-intra-handshake-fail/": "-68 · 2026-12-07",
    "https://datatracker.ietf.org/doc/draft-sardar-rats-sec-cons/": "-08 · 2026-11-02",
}
EARLY_ATTESTATION_DRAFT = "https://datatracker.ietf.org/doc/draft-intra-handshake-fail/"
EARLY_ATTESTATION_TITLE = "Early Attestation Ecosystem Considered Very Harmful"
PENDING_STANDARDS = {
    "《医疗人工智能应用 数据安全与隐私保护规范》-中国电子商会",
    "《人工智能生成内容 合规管理指南》-中国电子商会",
    "大模型驱动的安全运营工具技术要求-信通院",
}
PUBLISHED_WORK_LINKS = {
    "CSA GCR C001—2025《零信任应用安全实施规范》": "https://www.c-csa.cn/u_file/photo/20250522/117ee48e70.pdf",
    "CSA GCR C002—2025《零信任可信接口规范》": "https://c-csa.cn/u_file/photo/20250522/8d510e89b1.pdf",
    "《弹性云和网络架构中的零信任（基础篇）》": "https://item.jd.com/10240692534743.html",
    "《SASE 神兽方阵报告（2024）》": "https://www.c-csa.cn/u_file/photo/20241126/3015fab9cf.pdf",
    "《2024年十大数字技术与其安全挑战》": "https://c-csa.cn/u_file/photo/20240206/10bec90189.pdf",
}
TRANSLATED_REPORT = "https://c-csa.cn/u_file/photo/20241206/73ab8cafea.pdf"


class PortfolioHTML(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.sections = []
        self.security_credits = []
        self.security_links = []
        self.obsolete_security_ui = []
        self.orbit_roots = []
        self.orbit_fields = []
        self.orbit_radios = []
        self.orbit_labels = []
        self.orbit_panels = []
        self.orbit_items = []
        self.orbit_counts = {"cve": [], "ghsa": []}
        self._elements = []
        self.work_links = []
        self.translated_work_links = []
        self.security_text = []
        self.work_text = []
        self.pending_work_text = []
        self.papers_text = []
        self.ietf_entries = []
        self._ietf_link = None
        self._ietf_text = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = attrs.get("class", "").split()
        element = {"tag": tag, "attrs": attrs}
        in_orbit = attrs.get("id") == "security-orbit" or any(e["attrs"].get("id") == "security-orbit" for e in self._elements)
        if attrs.get("id") == "security-orbit":
            self.orbit_roots.append(element)
        if in_orbit:
            if "data-security-orbit" in attrs:
                self.orbit_fields.append(element)
            if "data-orbit-mode" in attrs:
                self.orbit_radios.append(element)
            if tag == "label":
                element["text"] = []
                self.orbit_labels.append(element)
            if "data-orbit-panel" in attrs:
                self.orbit_panels.append(element)
            if "data-disclosure-id" in attrs:
                element["text"] = []
                element["panel"] = next((e["attrs"]["data-orbit-panel"] for e in reversed(self._elements) if "data-orbit-panel" in e["attrs"]), None)
                element["in_field"] = any("data-security-orbit" in e["attrs"] for e in self._elements)
                self.orbit_items.append(element)
            for kind in self.orbit_counts:
                if f"security-orbit-{kind}-count" in classes:
                    element["text"] = []
                    self.orbit_counts[kind].append(element)
        if "about-security" in self.sections and "security-credit" in classes:
            self.security_credits.append(element)
        if "about-security" in self.sections and ("data-orbit-toggle" in attrs or set(classes) & {
            "security-featured-grid", "security-featured-card", "security-directory", "security-directory-title",
            "security-vendor-group", "security-source-link", "security-advisory", "about-cve-link",
            "security-orbit-directory-link", "about-ietf-intro", "security-orbit-intro",
        }):
            self.obsolete_security_ui.append(element)
        if tag not in {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"}:
            self._elements.append(element)
        if tag == "section":
            self.sections.append(attrs.get("id", ""))
        if tag == "a":
            href = attrs.get("href", "")
            if "about-security" in self.sections:
                self.security_links.append(href)
            if "about-work-panel-published" in self.sections:
                self.work_links.append(href)
            if "about-work-panel-translated" in self.sections:
                self.translated_work_links.append(href)
            if "about-ietf" in self.sections and "about-ietf-item" in attrs.get("class", "").split():
                self._ietf_link = href
                self._ietf_text = []

    def handle_endtag(self, tag):
        for index in range(len(self._elements) - 1, -1, -1):
            if self._elements[index]["tag"] == tag:
                del self._elements[index:]
                break
        if tag == "a" and self._ietf_link:
            self.ietf_entries.append((self._ietf_link, "".join(self._ietf_text)))
            self._ietf_link = None
            self._ietf_text = []
        if tag == "section" and self.sections:
            self.sections.pop()

    def handle_data(self, value):
        for element in self._elements:
            if "text" in element:
                element["text"].append(value)
        if "about-security" in self.sections:
            self.security_text.append(value)
        if "about-work-panel-published" in self.sections:
            self.work_text.append(value)
        if "about-work-panel-inprogress" in self.sections:
            self.pending_work_text.append(value)
        if "research-papers" in self.sections:
            self.papers_text.append(value)
        if self._ietf_link:
            self._ietf_text.append(value)


def validate(data, audit, refresh):
    errors = []
    advisories = audit["records"]
    cna_records = audit.get("cna_records", [])
    additional_advisories = audit.get("additional_advisories", [])
    research_records = audit.get("research_records", [])
    historical_records = audit.get("historical_records", [])
    cna_by_id = {r["cve_id"]: r for r in cna_records}
    rejected_ids = set()
    for rejection in audit.get("cna_rejections", []):
        cve_id = rejection.get("cve_id")
        original = cna_by_id.get(cve_id)
        if (
            not original
            or rejection.get("cve_state") != "REJECTED"
            or not rejection.get("rejected_at")
            or rejection["rejected_at"] <= original["published_at"]
            or rejection.get("assigner") != original.get("assigner")
            or rejection.get("cve_source") != original.get("cve_source")
        ):
            errors.append("CVE rejection lacks matching official CNA evidence")
        else:
            rejected_ids.add(cve_id)
    records = [*advisories, *cna_records, *additional_advisories, *research_records, *historical_records]
    records = [record for record in records if record.get("cve_id") not in rejected_ids]
    items = data["security"]["items"]
    if len(advisories) != 39 or len(records) != 46 or sum(bool(r.get("cve_id")) for r in records) != 31 or sum(not r.get("cve_id") for r in records) != 15:
        errors.append(INVENTORY_COUNTS_ERROR)
    veraison = [r for r in advisories if r["repo"] == "veraison/services"]
    if {r["ghsa_id"]: r["cve_id"] for r in veraison} != VERAISON_IDS or len(veraison) != len(VERAISON_IDS):
        errors.append("Veraison advisory assignments differ from the verified mappings")
    for r in veraison:
        cve = r.get("cve_id")
        if (
            r["url"] != f"https://github.com/veraison/services/security/advisories/{r['ghsa_id']}"
            or r.get("cve_state") != ("RESERVED" if cve else None)
            or r.get("cve_source") != (f"https://cveawg.mitre.org/api/cve-id/{cve}" if cve else None)
        ):
            errors.append("Veraison allocation evidence mismatch")
    if {r["cve_id"] for r in records if r.get("cve_id")} != EXPECTED_CVES:
        errors.append("Wrong current CVE identifier set")
    new_records = [r for r in advisories if r["ghsa_id"] in NEW_GHSAS]
    if len(new_records) != 9 or any(r.get("cve_id") or r["repo"] != "Privasys/enclave-os-virtual" for r in new_records):
        errors.append("Missing or misclassified newly public GHSA records")
    if Counter(x["url"] for x in items) != Counter(x["url"] for x in records):
        errors.append("Portfolio differs from the verified public inventory")
    if len({r["url"] for r in records}) != len(records):
        errors.append("Duplicate source in public inventory")
    sources = {r["url"]: r for r in records}
    new_cve_records = {r["cve_id"]: r for r in records if r.get("cve_id") in NEW_CVES}
    cross_checks = audit.get("cve_cross_checks", [])
    if Counter(check.get("cve_id") for check in cross_checks) != Counter(NEW_CVES) or any(
        check.get("state") != "PUBLISHED"
        or not check.get("published_at")
        or check.get("ghsa_id") != new_cve_records.get(check.get("cve_id"), {}).get("ghsa_id")
        or new_cve_records.get(check.get("cve_id"), {}).get("url") not in check.get("matching_ghsa_references", [])
        for check in cross_checks
    ):
        errors.append("New CVE records lack matching published official references")
    for record in advisories:
        if record.get("state") != "published" or record.get("closed_at") or record.get("withdrawn_at"):
            errors.append("Inventory contains a non-public or withdrawn report")
        credit = record.get("credit", {})
        if credit != {"user": "B1ueD0g", "type": "finder", "state": "accepted"}:
            errors.append("Inventory lacks accepted personal Finder credit")
        if not record["url"].endswith("/" + record["ghsa_id"]) or not record.get("published_at"):
            errors.append("Advisory identity or publication evidence missing")
    for record in cna_records:
        if (
            record.get("cve_state") != "PUBLISHED"
            or not record.get("assigner")
            or not record.get("published_at")
            or record.get("cve_source") != f"https://cveawg.mitre.org/api/cve/{record['cve_id']}"
        ):
            errors.append("CNA record lacks official publication evidence")
        if {"value": "Songbo Bu", "type": "finder"} not in record.get("credits", []):
            errors.append("CNA record lacks official personal Finder credit")
        if (
            not record.get("advisory_published_at")
            or record.get("withdrawn_at")
            or record["url"] != f"https://github.com/advisories/{record['ghsa_id']}"
        ):
            errors.append("CNA record lacks a public GitHub advisory match")
    if Counter(r["ghsa_id"] for r in additional_advisories) != Counter(ADDITIONAL_GHSA_ROLES.keys()):
        errors.append("Missing or unexpected additional GitHub advisories")
    for record in additional_advisories:
        if (
            record.get("state") != "published"
            or not record.get("published_at")
            or record.get("closed_at")
            or record.get("withdrawn_at")
            or record.get("cve_id")
            or record["url"] != f"https://github.com/{record['repo']}/security/advisories/{record['ghsa_id']}"
        ):
            errors.append("Additional GitHub advisory lacks matching public evidence")
        if record.get("credit") != {"user": "B1ueD0g", "type": ADDITIONAL_GHSA_ROLES.get(record["ghsa_id"])}:
            errors.append("Additional GitHub advisory has a mismatched public credit role")
    for record in research_records:
        if (
            record.get("cve_state") != "PUBLISHED"
            or not record.get("published_at")
            or record.get("cve_source") != f"https://cveawg.mitre.org/api/cve/{record['cve_id']}"
            or record["url"] != f"https://github.com/{record['repo']}/security/advisories/{record['ghsa_id']}"
        ):
            errors.append("Research-linked CVE lacks matching official publication evidence")
        credit = record.get("research_credit", {})
        if credit.get("value") != "Songbo Bu" or credit.get("type") != "independent-finder" or not credit.get("source_url"):
            errors.append("Research-linked CVE lacks documented independent finder credit")
    identity = audit.get("historical_identity", {})
    if historical_records and identity != {
        "github_account_id": 41796016,
        "current_login": "B1ueD0g",
        "historical_login": "Gabriel3476",
        "archived_profile": "https://web.archive.org/web/20220524224511/https://github.com/Gabriel3476/",
        "current_profile": "https://github.com/B1ueD0g",
    }:
        errors.append("Historical CVE credit lacks the verified GitHub account match")
    for record in historical_records:
        if (
            record.get("cve_state") != "PUBLISHED"
            or record.get("assigner") != "WPScan"
            or not record.get("published_at")
            or record.get("cve_source") != f"https://cveawg.mitre.org/api/cve/{record['cve_id']}"
            or not record["url"].startswith("https://wpscan.com/vulnerability/")
        ):
            errors.append("Historical CVE lacks matching WPScan publication evidence")
        credit = record.get("credit", {})
        if (
            credit.get("value", "").casefold() != identity.get("historical_login", "").casefold()
            or set(credit.get("roles", [])) != {"original-researcher", "submitter"}
        ):
            errors.append("Historical CVE has a mismatched WPScan credit")
    for item in items:
        if item.get("state") != "published" or item.get("closed_at") or item.get("withdrawn_at"):
            errors.append("Non-public security item must not be in the portfolio")
        source = sources.get(item["url"])
        if source:
            expected = source.get("cve_id") or source["ghsa_id"]
            if item["title"].split(" · ")[0] != expected:
                errors.append("Advisory title identifier mismatch")
            cve_url = f"https://www.cve.org/CVERecord?id={source['cve_id']}" if source.get("cve_id") else None
            if item.get("cve_url") != cve_url:
                errors.append("CVE source mapping mismatch")
            if (item.get("cve_state") == "RESERVED") != (source.get("cve_state") == "RESERVED"):
                errors.append("CVE reservation state mismatch")
            source_label = "WPScan 公告" if source.get("assigner") == "WPScan" else "GitHub 公告"
            if source.get("vendor") and (source["vendor"] != item.get("vendor") or item.get("source_label") != source_label):
                errors.append("Portfolio CVE has a mismatched vendor group or advisory label")
            if item.get("attribution") != ADDITIONAL_ATTRIBUTIONS.get(expected) or item.get("attribution_url") != source.get("research_credit", {}).get("source_url"):
                errors.append("Portfolio attribution differs from the verified credit")
    ietf = {x["url"]: x for x in data["ietf"]["items"]}
    for url, version in IETF_UPDATES.items():
        if ietf.get(url, {}).get("version") != version:
            errors.append("IETF draft revision is stale or mismatched")
    if len(data["ietf"]["items"]) != 5 or len(ietf) != 5 or any(not x.get("status", "").startswith("Active individual I-D") for x in ietf.values()):
        errors.append("Individual Internet-Drafts must not be promoted to formal standards")
    pending = [w["title"] for w in data["works"] if w["type"] == "编制-标准（待发布）"]
    if Counter(pending) != Counter(PENDING_STANDARDS):
        errors.append("Pending group-standard classification changed without release evidence")
    media = refresh["media"]
    matches = [w for w in data["works"] if w.get("url") == media["url"]]
    if len(matches) != 1 or matches[0]["title"] != media["title"] or matches[0]["type"] != "媒体-访谈":
        errors.append("Desktop media interview entry missing or misclassified")
    if any(w.get("url") == media["mobile_url"] for w in data["works"]):
        errors.append("Mobile media URL should not be published")
    if media["journalist"] != "王俊" or media["role"] != "受访分析者":
        errors.append("Media interviewee and journalist roles were confused")
    return errors


def validate_html(data, refresh, html):
    page = PortfolioHTML()
    page.feed(html)
    public = [x for x in data["security"]["items"] if x.get("state") == "published" and not x.get("closed_at") and not x.get("withdrawn_at")]
    expected = [
        (x["title"].split(" · ")[0], x["url"] if x.get("cve_state") == "RESERVED" else x.get("cve_url") or x["url"],
         "cve" if x.get("cve_url") else "ghsa")
        for x in public
    ]
    actual = [(x["attrs"]["data-disclosure-id"], x["attrs"].get("href"), x["panel"]) for x in page.orbit_items]
    assert Counter(actual) == Counter(expected), "Disclosure identifiers, panel assignment or official URLs missing, duplicated or swapped"
    reserved = {x["title"].split(" · ")[0] for x in public if x.get("cve_state") == "RESERVED"}
    for x in page.orbit_items:
        attrs = x["attrs"]
        for name in ("title", "aria-label"):
            assert ("CVE 记录待公开" in attrs.get(name, "")) == (attrs["data-disclosure-id"] in reserved), "Incorrect reservation notice"
    assert Counter(page.security_links) == Counter(url for _, url, _ in expected), "Security section must contain only the current disclosure links"
    assert not page.obsolete_security_ui, "Removed featured cards, directory, intro or pause control must not be rendered"
    assert not page.security_credits, "Duplicate per-card credit elements must not be rendered"
    assert not {x["attribution_url"] for x in public if x.get("attribution_url")} & set(page.security_links), "Per-card credit href must not be rendered"
    assert len(page.orbit_roots) == 1 and page.orbit_roots[0]["tag"] in {"section", "div"}, "Security orbit hero missing or duplicated"
    assert len(page.orbit_fields) == 1 and page.orbit_fields[0]["attrs"].get("aria-hidden") != "true", "Interactive orbit field must remain accessible"
    assert Counter(x["attrs"]["data-orbit-panel"] for x in page.orbit_panels) == Counter(("cve", "ghsa")), "Orbit must contain exactly one CVE and one GHSA panel"
    assert Counter(x["attrs"]["data-orbit-mode"] for x in page.orbit_radios) == Counter(("cve", "ghsa")), "Orbit requires two native mode radios"
    names = {x["attrs"].get("name") for x in page.orbit_radios}
    assert len(names) == 1 and next(iter(names)), "Mode radios must belong to one named group"
    for radio in page.orbit_radios:
        mode = radio["attrs"]["data-orbit-mode"]
        assert radio["tag"] == "input" and radio["attrs"].get("type") == "radio", "Mode control must be a native radio"
        assert radio["attrs"].get("id") == f"security-orbit-{mode}" and ("checked" in radio["attrs"]) == (mode == "cve"), "CVE must be the default checked mode"
        labels = [x for x in page.orbit_labels if x["attrs"].get("for") == radio["attrs"]["id"]]
        assert len(labels) == 1 and f"已获 {mode.upper()} 编号" in "".join(labels[0]["text"]), "Mode radio is missing its requested associated label"
    assert all(x["tag"] == "a" and x["in_field"] and x["attrs"].get("target") == "_blank" and x["attrs"]["data-disclosure-id"] in "".join(x["text"]) for x in page.orbit_items), "Disclosure identifiers must be usable external links inside the orbit field"
    for kind in ("cve", "ghsa"):
        expected_count = sum(mode == kind for _, _, mode in expected)
        counts = page.orbit_counts[kind]
        assert len(counts) == 1 and "".join(counts[0]["text"]).strip() == str(expected_count), f"Orbit {kind.upper()} count differs from public inventory"
    for item in public:
        assert item["title"].split(" · ")[0] in "".join(page.security_text)
        if item.get("attribution"):
            assert item["attribution"] not in "".join(page.security_text), "Duplicate per-card credit label must not be rendered"
    media = refresh["media"]
    assert page.work_links.count(media["url"]) == 2, "Interview title and open link must use the desktop URL"
    assert media["title"] in "".join(page.work_text) and "媒体-访谈" in "".join(page.work_text), "Interview omitted from the published Works panel"
    assert media["mobile_url"] not in html, "Mobile URL leaked into rendered page"
    for url, version in IETF_UPDATES.items():
        matches = [text for href, text in page.ietf_entries if href == url]
        assert len(matches) == 1 and version in matches[0], "Rendered IETF revision is missing or assigned to the wrong draft"
        assert "Active individual I-D" in matches[0], "Draft publication status was overstated"
    assert any(href == EARLY_ATTESTATION_DRAFT and EARLY_ATTESTATION_TITLE in text for href, text in page.ietf_entries), "Renamed Early Attestation draft title is missing"
    work_text = "".join(page.work_text)
    pending_text = "".join(page.pending_work_text)
    for title in PENDING_STANDARDS:
        assert title in pending_text, "Pending standard omitted from the in-progress panel"
        assert title not in work_text, "Pending standard leaked into the published panel"
    for title, url in PUBLISHED_WORK_LINKS.items():
        assert title in work_text and page.work_links.count(url) == 2, f"Published title or source link missing: {title}"
        assert title not in pending_text, f"Published work also appears in the in-progress panel: {title}"
    assert page.translated_work_links.count(TRANSLATED_REPORT) == 2, "CSA translated report is missing"
    papers_text = "".join(page.papers_text)
    assert "HiddenMarbles:" in papers_text and "v0.1 · 2026-12-02" in papers_text, "HiddenMarbles preprint or version is missing"
    assert "v2 更新于 2026-10-12" in papers_text, "EarlyAttestationBleed version update is missing"


def check_real_visibility_fixture(data, refresh):
    """Build real Hugo output: a closed CVE and draft/withdrawn/closed GHSAs disappear."""
    fixture = deepcopy(data)
    cve = next(x for x in fixture["security"]["items"] if x.get("cve_url"))
    ghsas = [x for x in fixture["security"]["items"] if not x.get("cve_url")]
    cve["state"] = "closed"
    ghsas[0]["state"] = "draft"
    ghsas[1]["withdrawn_at"] = "2026-10-17T00:00:00Z"
    ghsas[2]["closed_at"] = "2026-10-17T00:00:00Z"
    excluded = [cve, *ghsas[:3]]
    scratch = Path.home() / ".codex/work"
    scratch.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="blog-public-policy-", dir=scratch) as temp:
        temp = Path(temp)
        shutil.copytree(ROOT / "data", temp / "data")
        (temp / "data/about.yaml").write_text(yaml.safe_dump(fixture, allow_unicode=True, sort_keys=False))
        config = temp / "fixture.json"
        config.write_text(json.dumps({"dataDir": str(temp / "data"), "resourceDir": str(temp / "resources"), "cacheDir": str(temp / "cache")}))
        subprocess.run(["hugo", "--config", f"{ROOT / 'hugo.toml'},{config}", "--destination", str(temp / "public"), "--minify", "--quiet", "--noBuildLock"], cwd=ROOT, check=True, timeout=60)
        html = (temp / "public/research/index.html").read_text()
        validate_html(fixture, refresh, html)
        for item in excluded:
            assert item["url"] not in html, "Hugo leaked a non-public report"
            assert item["title"].split(" · ")[0] not in html, "Hugo leaked a non-public identifier"
            if item.get("cve_url"):
                assert item["cve_url"] not in html, "Hugo leaked a closed CVE official link"


def main():
    data = yaml.safe_load((ROOT / "data/about.yaml").read_text())
    audit = json.loads(AUDIT.read_text())
    audit["records"] = [r for r in audit["records"] if r["repo"] != "veraison/services"] + json.loads(VERAISON_AUDIT.read_text())["records"]
    audit["cna_records"] = json.loads(CNA_AUDIT.read_text())["records"]
    audit["cna_rejections"] = json.loads(CNA_REJECTIONS.read_text())["records"]
    additions = json.loads(DISCLOSURE_ADDITIONS.read_text())
    audit["additional_advisories"] = additions["advisories"]
    audit["research_records"] = additions["research_records"]
    audit["historical_identity"] = additions["historical_identity"]
    audit["historical_records"] = additions["historical_records"]
    refresh = json.loads(REFRESH.read_text())
    errors = validate(data, audit, refresh)
    if errors:
        raise SystemExit("\n".join(errors))
    negative_count = 0
    bad = deepcopy(audit)
    veraison = [r for r in bad["records"] if r["repo"] == "veraison/services" and r["cve_id"]]
    a, b = veraison[:2]
    a["cve_id"], b["cve_id"] = b["cve_id"], a["cve_id"]
    assert "Veraison advisory assignments differ from the verified mappings" in validate(data, bad, refresh)
    negative_count += 1
    bad = deepcopy(data)
    next(x for x in bad["security"]["items"] if x.get("cve_state") == "RESERVED").pop("cve_state")
    assert "CVE reservation state mismatch" in validate(bad, audit, refresh)
    negative_count += 1
    for changes in ({"state": "closed"}, {"state": "draft"}, {"state": None}, {"withdrawn_at": "2026-10-17T00:00:00Z"}, {"closed_at": "2026-10-17T00:00:00Z"}):
        bad = deepcopy(data)
        bad["security"]["items"][0].update(changes)
        assert "Non-public security item must not be in the portfolio" in validate(bad, audit, refresh)
        negative_count += 1
    bad = deepcopy(audit)
    bad["records"][0]["credit"]["state"] = "pending"
    assert "Inventory lacks accepted personal Finder credit" in validate(data, bad, refresh)
    negative_count += 1
    bad = deepcopy(audit)
    bad["cna_records"][0]["credits"] = [{"value": "Songbo Bu", "type": "reporter"}]
    assert "CNA record lacks official personal Finder credit" in validate(data, bad, refresh)
    negative_count += 1
    bad = deepcopy(audit)
    bad["cna_records"][0]["cve_state"] = "RESERVED"
    assert "CNA record lacks official publication evidence" in validate(data, bad, refresh)
    negative_count += 1
    bad = deepcopy(audit)
    bad["cna_rejections"][0]["cve_state"] = "PUBLISHED"
    assert "CVE rejection lacks matching official CNA evidence" in validate(data, bad, refresh)
    negative_count += 1
    bad = deepcopy(audit)
    bad["additional_advisories"][1]["credit"]["type"] = "finder"
    assert "Additional GitHub advisory has a mismatched public credit role" in validate(data, bad, refresh)
    negative_count += 1
    bad = deepcopy(audit)
    bad["historical_identity"]["github_account_id"] += 1
    assert "Historical CVE credit lacks the verified GitHub account match" in validate(data, bad, refresh)
    negative_count += 1
    bad = deepcopy(data)
    next(x for x in bad["security"]["items"] if x["title"].startswith("CVE-2026-100833"))["attribution"] = "卜宋博 · 官方 Finder"
    assert "Portfolio attribution differs from the verified credit" in validate(bad, audit, refresh)
    negative_count += 1
    bad = deepcopy(data)
    bad["security"]["items"].append(deepcopy(bad["security"]["items"][0]))
    assert "Portfolio differs from the verified public inventory" in validate(bad, audit, refresh)
    negative_count += 1
    bad = deepcopy(data)
    next(w for w in bad["works"] if w.get("url") == refresh["media"]["url"])["type"] = "编写-文章"
    assert "Desktop media interview entry missing or misclassified" in validate(bad, audit, refresh)
    negative_count += 1
    legacy_audit = json.loads(LEGACY_AUDIT.read_text())
    assert INVENTORY_COUNTS_ERROR in validate(data, legacy_audit, refresh)
    negative_count += 1
    legacy_data = deepcopy(data)
    old_sources = {r["url"]: r for r in legacy_audit["records"]}
    legacy_data["security"]["items"] = [x for x in legacy_data["security"]["items"] if x["url"] in old_sources]
    for item in legacy_data["security"]["items"]:
        old = old_sources[item["url"]]
        item["title"] = old["display_title"]
        if old.get("cve_id"):
            item["cve_url"] = f"https://www.cve.org/CVERecord?id={old['cve_id']}"
        else:
            item.pop("cve_url", None)
    assert "Portfolio differs from the verified public inventory" in validate(legacy_data, audit, refresh)
    negative_count += 1
    previous_audit = json.loads(PREVIOUS_AUDIT.read_text())
    assert INVENTORY_COUNTS_ERROR in validate(data, previous_audit, refresh)
    negative_count += 1
    bad = deepcopy(audit)
    bad["cve_cross_checks"][0]["matching_ghsa_references"] = bad["cve_cross_checks"][1]["matching_ghsa_references"]
    assert "New CVE records lack matching published official references" in validate(data, bad, refresh)
    negative_count += 1
    bad = deepcopy(data)
    contrast = next(x for x in bad["security"]["items"] if x["url"].endswith("GHSA-376m-h37w-4rvq"))
    contrast["title"] = "GHSA-376m-h37w-4rvq · Contrast 权限配置"
    contrast.pop("cve_url", None)
    assert "CVE source mapping mismatch" in validate(bad, audit, refresh)
    negative_count += 1
    bad = deepcopy(data)
    bad["ietf"]["items"][0]["version"] = "-07 · 2026-09-15"
    assert "IETF draft revision is stale or mismatched" in validate(bad, audit, refresh)
    negative_count += 1
    bad = deepcopy(data)
    next(w for w in bad["works"] if w["title"] in PENDING_STANDARDS)["type"] = "编制-标准"
    assert "Pending group-standard classification changed without release evidence" in validate(bad, audit, refresh)
    negative_count += 1
    html = (ROOT / "public/research/index.html").read_text()
    validate_html(data, refresh, html)
    for injected in (
        '<span class="security-credit">duplicate credit</span>',
        f'<a href="{additions["research_records"][0]["research_credit"]["source_url"]}">duplicate credit source</a>',
    ):
        changed, count = re.subn(r'(<(?:div|section)\b[^>]*\bid=(?:"security-orbit"|\'security-orbit\'|security-orbit)(?=[\s>])[^>]*>)', lambda match: match[0] + injected, html, count=1)
        assert count == 1, "Negative control failed to locate the orbit root"
        try:
            validate_html(data, refresh, changed)
        except AssertionError:
            negative_count += 1
        else:
            raise AssertionError("Rendered credit negative control was accepted")
    check_real_visibility_fixture(data, refresh)
    print(f"PASS: 46 exact disclosure links (31 CVE including 6 reserved, 15 GHSA-only); native mode radios and matching counts; removed directory and credits absent while ledger attribution stays verified; current IETF revisions, preprints and Works; canonical interview; {negative_count} rejected negative controls; real Hugo closed/draft/withdrawn visibility fixture.")


if __name__ == "__main__":
    main()
