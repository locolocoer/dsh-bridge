#!/usr/bin/env python3
"""Verify the DSH Pocket OSS release by downloading public artifacts."""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import time
import urllib.error
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_BASE = "https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket"
UA = {"User-Agent": "dsh-pocket-oss-verifier/1.1"}


def fetch(url: str, *, retries: int = 8, delay: float = 2.0) -> bytes:
    sep = "&" if "?" in url else "?"
    request_url = f"{url}{sep}_verify={int(time.time() * 1000)}"
    last_error: Exception | None = None
    for attempt in range(retries):
        try:
            request = urllib.request.Request(request_url, headers=UA)
            with urllib.request.urlopen(request, timeout=35) as response:
                if response.status != 200:
                    raise RuntimeError(f"HTTP {response.status}")
                return response.read()
        except Exception as error:  # noqa: BLE001 - retry any transient read failure
            last_error = error
            if attempt + 1 < retries:
                time.sleep(delay)
    raise RuntimeError(f"could not fetch {url}: {last_error}")


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def fetch_json(url: str) -> dict:
    return json.loads(fetch(url).decode("utf-8"))


def check(condition: bool, label: str) -> None:
    if not condition:
        raise SystemExit(f"FAIL: {label}")
    print(f"ok  {label}")


def verify_bundle(label: str, url: str, expected_sha: str, expected_size: int, inner_name: str, inner_sha: str, inner_size: int) -> None:
    data = fetch(url)
    check(len(data) == expected_size, f"{label} zip size {len(data)} == {expected_size}")
    check(sha256_bytes(data) == expected_sha, f"{label} zip sha256")
    with zipfile.ZipFile(io.BytesIO(data)) as archive:
        names = archive.namelist()
        check(names == [inner_name], f"{label} zip contains only {inner_name}")
        inner = archive.read(inner_name)
    check(len(inner) == inner_size, f"{label} inner size {len(inner)} == {inner_size}")
    check(sha256_bytes(inner) == inner_sha, f"{label} inner sha256")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--version", required=True)
    parser.add_argument("--base-url", default=DEFAULT_BASE)
    args = parser.parse_args()
    version = args.version.lstrip("v")
    base = args.base_url.rstrip("/")

    source_url = f"{base}/software-source.json"
    source = fetch_json(source_url)
    ios_latest = fetch_json(f"{base}/ios-latest.json")
    android_latest = fetch_json(f"{base}/android-latest.json")
    check(source["schemaVersion"] == 1, "schemaVersion == 1")
    check(source["latestVersion"] == version, f"latestVersion == {version}")
    check(source["identifier"] == "cn.dsh.pocket", "identifier == cn.dsh.pocket")
    check(source["sourceURL"] == source_url, "sourceURL points to itself")
    check(source["iconURL"] == f"{base}/icon-512.png", "iconURL")
    check(source["apps"] == source["app"], "apps and app aliases match")
    check(len(source["apps"]) == 1, "one iOS app entry")
    app = source["apps"][0]
    check(app["bundleIdentifier"] == "cn.dsh.pocket", "app bundleIdentifier")
    check(app["version"] == version, "app version")
    check(app["signed"] is False, "app signed == false")
    check(app["version"] == source["releases"][0]["version"] == ios_latest["version"] == android_latest["version"], "all root feed versions agree")

    ipa = fetch(app["downloadURL"])
    check(len(ipa) == app["size"], f"software-source IPA .bin size {len(ipa)}")
    check(sha256_bytes(ipa) == app["sha256"], "software-source IPA .bin sha256")
    versions = app.get("versions") or []
    check(len(versions) >= 1 and versions[0]["version"] == version, "AltStore versions[0] present")
    check(versions[0]["downloadURL"] == app["downloadURL"] and versions[0]["sha256"] == app["sha256"], "AltStore version matches app entry")

    ios_platform = source["platforms"]["ios"]
    check(ios_platform["bundleId"] == "cn.dsh.pocket", "platforms.ios bundleId")
    check(ios_platform["build"] == ios_latest["build"] == app["build"], f"iOS build number {app['build']}")
    check(ios_platform["signed"] is False, "platforms.ios signed == false")
    check(ios_platform["packageSha256"] == sha256_bytes(ipa), "platforms.ios packageSha256 matches IPA")
    verify_bundle(
        "iOS IPA",
        ios_platform["url"],
        ios_platform["sha256"],
        ios_platform["size"],
        ios_platform["innerFile"],
        ios_platform["packageSha256"],
        ios_platform["packageSize"],
    )
    check(ios_latest["ipaBinUrl"] == app["downloadURL"], "ios-latest ipaBinUrl matches software source")

    android_platform = source["platforms"]["android"]
    check(android_platform["package"] == "cn.dsh.pocket", "platforms.android package")
    check(android_platform["versionCode"] == android_latest["versionCode"], f"Android versionCode {android_platform['versionCode']}")
    verify_bundle(
        "Android APK",
        android_platform["url"],
        android_platform["sha256"],
        android_platform["size"],
        android_platform["innerFile"],
        android_platform["packageSha256"],
        android_platform["packageSize"],
    )
    check(android_latest["apkSha256"] == android_platform["packageSha256"], "android-latest apkSha256 matches platform metadata")
    check(android_latest["url"] == android_platform["url"], "android-latest URL matches platform metadata")

    icon = fetch(source["iconURL"])
    check(icon[:8] == b"\x89PNG\r\n\x1a\n", "icon is a PNG")
    check(len(icon) > 1000, "icon is non-empty")
    for shot_url in app.get("screenshots", []):
        data = fetch(shot_url)
        check(len(data) > 1000 and data[:8] == b"\x89PNG\r\n\x1a\n", f"screenshot {shot_url.rsplit('/', 1)[-1]}")
    print(f"\nOSS release {version} verified at {base}")


if __name__ == "__main__":
    main()
