"""Adapter for a detector validated by the operating institution.

Configure LITREVA_DETECTOR_URL with the full HTTPS endpoint (loopback HTTP is
also allowed). Set LITREVA_DETECTOR_TOKEN if the endpoint expects bearer auth.
LITREVA_DETECTOR_PROFILE is the path to a local UTF-8 JSON file following
this example shape. Replace every illustrative value with actual validation:

  {"provider":"Institution","model":"model-id","version":"release-id",
   "retention":"Describe retention and indexing explicitly",
   "languages":{"id":{"min_words":200,"max_words":2000,
     "false_positive_rate":0.04,"false_negative_rate":0.20,
     "human_samples":100,"ai_samples":100,
     "validated_on":"2025-01-15","reference":"Internal validation report ID"}}}

Rates are fractions of their respective validation classes. The range and
rates apply to the specified model release and language. The profile is
supplied by the operator; Litreva does not certify its measurements.

The configured endpoint receives POST JSON {model,version,language,text}.
It returns JSON {model,version,language,eligible,flagged}. Both lists contain
non-overlapping, zero-based, half-open [start,end] ranges in Unicode code
points in the unchanged request text. Every flagged range must be contained
within an eligible range. The percentage is flagged characters / eligible
characters * 100. It describes text coverage, not probability of authorship.
No arbitrary provider URLs, bearer tokens or raw service errors are returned
to the client. Text and responses are not persisted by this connector.
"""

import datetime as dt
import hashlib
import json
import math
import os
from pathlib import Path
import re
import urllib.error
import urllib.parse
import urllib.request


MAX_CHARS = 250_000
MAX_RESPONSE_BYTES = 1_000_000


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _language(value):
    language = str(value or "").strip().lower().replace("_", "-")
    return {
        "bahasa indonesia": "id", "indonesia": "id", "indonesian": "id",
        "bahasa inggris": "en", "inggris": "en", "english": "en",
    }.get(language, language)


def _string(mapping, key, limit=240):
    value = mapping.get(key)
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise ValueError()
    return value.strip()


def _validation(record):
    if not isinstance(record, dict):
        raise ValueError()
    result = {}
    for key in ("min_words", "max_words", "human_samples", "ai_samples"):
        value = record.get(key)
        if type(value) is not int or value <= 0:
            raise ValueError()
        result[key] = value
    if result["max_words"] < result["min_words"]:
        raise ValueError()
    for key in ("false_positive_rate", "false_negative_rate"):
        value = record.get(key)
        if type(value) not in (int, float) or not math.isfinite(value) or not 0 <= value <= 1:
            raise ValueError()
        result[key] = value
    date = dt.date.fromisoformat(_string(record, "validated_on"))
    if date > dt.datetime.now(dt.timezone.utc).date():
        raise ValueError()
    result.update(validated_on=date.isoformat(), reference=_string(record, "reference", 800))
    return result


def _config():
    url = os.getenv("LITREVA_DETECTOR_URL", "").strip()
    path = os.getenv("LITREVA_DETECTOR_PROFILE", "").strip()
    empty = {"provider": "", "model": "", "version": "", "host": "", "retention": "",
             "configured": False, "languages": [], "validation": {}}
    if not url or not path:
        return "", {**empty, "reason": "Belum ada layanan deteksi dengan profil validasi yang dikonfigurasi."}
    try:
        parsed = urllib.parse.urlsplit(url)
        secure = parsed.scheme == "https" or (
            parsed.scheme == "http" and parsed.hostname in {"localhost", "127.0.0.1", "::1"})
        if not secure or not parsed.hostname or parsed.username or parsed.password or parsed.fragment or parsed.query:
            raise ValueError()
        with Path(path).open("rb") as file:
            raw = file.read(65_537)
        if len(raw) > 65_536:
            raise ValueError()
        profile = json.loads(raw)
        if not isinstance(profile, dict) or not isinstance(profile.get("languages"), dict):
            raise ValueError()
        validation = {}
        for key, record in profile["languages"].items():
            if not re.fullmatch(r"[a-z]{2,3}(?:-[a-z0-9]{2,8})*", key):
                raise ValueError()
            validation[key] = _validation(record)
        if not validation:
            raise ValueError()
        return url, {"configured": True, "provider": _string(profile, "provider"),
                     "model": _string(profile, "model"), "version": _string(profile, "version"),
                     "host": parsed.netloc, "retention": _string(profile, "retention", 1600),
                     "languages": sorted(validation), "validation": validation, "reason": ""}
    except (OSError, ValueError, KeyError, TypeError, OverflowError):
        return "", {**empty, "reason": "Konfigurasi endpoint atau profil validasi detektor belum lengkap."}


def info():
    return _config()[1]


def _ranges(value, size):
    if not isinstance(value, list):
        raise ValueError()
    pairs = []
    for pair in value:
        if not isinstance(pair, list) or len(pair) != 2:
            raise ValueError()
        start, end = pair
        if type(start) is not int or type(end) is not int or not 0 <= start < end <= size:
            raise ValueError()
        pairs.append((start, end))
    pairs.sort()
    if any(prev[1] > curr[0] for prev, curr in zip(pairs, pairs[1:])):
        raise ValueError()
    return pairs


def _request(url, payload):
    headers = {"Content-Type": "application/json", "Accept": "application/json"}
    token = os.getenv("LITREVA_DETECTOR_TOKEN", "").strip()
    if token:
        headers["Authorization"] = "Bearer " + token
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.build_opener(_NoRedirect()).open(request, timeout=45) as response:
            raw = response.read(MAX_RESPONSE_BYTES + 1)
        if len(raw) > MAX_RESPONSE_BYTES:
            raise ValueError()
        return json.loads(raw)
    except urllib.error.HTTPError as ex:
        raise ValueError(f"Layanan deteksi mengembalikan HTTP {ex.code}. Periksa konfigurasi atau kuota.") from None
    except (OSError, ValueError):
        raise ValueError("Respons layanan deteksi gagal diterima atau dibaca.") from None


def check(text, language, consent=False):
    url, profile = _config()
    language = _language(language)
    settings = profile["validation"].get(language)
    report = {
        "status": "unassessable", "provider": profile["provider"], "model": profile["model"],
        "version": profile["version"], "language": language, "validation": settings,
        "reason": "", "eligible_chars": 0, "flagged_chars": 0, "flagged_percent": None,
        "segments": [], "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
    }
    if not profile["configured"]:
        return {**report, "reason": profile["reason"]}
    if not settings:
        return {**report, "reason": "Bahasa naskah belum divalidasi untuk versi model ini."}
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_CHARS:
        return {**report, "reason": f"Teks kosong atau melebihi batas {MAX_CHARS} karakter."}
    report["word_count"] = len(re.findall(r"[^\W_]+(?:['’\-][^\W_]+)*", text))
    if not settings["min_words"] <= report["word_count"] <= settings["max_words"]:
        return {**report, "reason": f"Panjang teks di luar cakupan validasi {settings['min_words']}–{settings['max_words']} kata."}
    if consent is not True:
        raise ValueError("Persetujuan pengiriman naskah ke penyedia deteksi diperlukan.")
    encoded = text.encode("utf-8")
    report["text_sha256"] = hashlib.sha256(encoded).hexdigest()
    details = {"model": report["model"], "version": report["version"], "language": language}
    obj = _request(url, {**details, "text": text})
    try:
        if not isinstance(obj, dict) or any(obj.get(k) != v for k, v in details.items()):
            raise ValueError()
        eligible = _ranges(obj.get("eligible"), len(text))
        flagged = _ranges(obj.get("flagged"), len(text))
        idx = 0
        for start, end in flagged:
            while idx < len(eligible) and eligible[idx][1] <= start:
                idx += 1
            if idx >= len(eligible) or start < eligible[idx][0] or end > eligible[idx][1]:
                raise ValueError()
    except (TypeError, ValueError):
        raise ValueError("Model, bahasa, versi, atau rentang teks pada laporan penyedia tidak cocok.") from None
    if not eligible:
        return {**report, "reason": "Layanan tidak menemukan bagian teks yang dapat diperiksa."}
    utf16 = [0]
    for ch in text:
        utf16.append(utf16[-1] + (2 if ord(ch) > 0xFFFF else 1))
    coverage = sum(end - start for start, end in eligible)
    marked = sum(end - start for start, end in flagged)
    return {**report, "status": "analyzed", "eligible_chars": coverage, "flagged_chars": marked,
            "flagged_percent": round(marked * 100 / coverage, 2),
            "segments": [{"start": start, "end": end, "start_utf16": utf16[start],
                          "end_utf16": utf16[end], "quote": text[start:end]} for start, end in flagged]}
