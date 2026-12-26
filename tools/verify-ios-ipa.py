#!/usr/bin/env python3
"""Static checks for the unsigned iOS IPA produced by GitHub Actions."""

from __future__ import annotations

import hashlib
import plistlib
import struct
import sys
import zipfile
from pathlib import Path


def fail(message: str) -> None:
    raise SystemExit(f"FAIL: {message}")


def main() -> None:
    if len(sys.argv) != 2:
        fail("usage: verify-ios-ipa.py <DSH-Pocket-iOS-1.2.10-unsigned.ipa>")
    ipa = Path(sys.argv[1])
    if not ipa.is_file():
        fail(f"missing IPA: {ipa}")
    raw = ipa.read_bytes()
    with zipfile.ZipFile(ipa) as archive:
        bad = archive.testzip()
        if bad:
            fail(f"corrupt zip member: {bad}")
        names = archive.namelist()
        apps = sorted({name.split("/")[1] for name in names if name.startswith("Payload/") and name.endswith(".app/")})
        if apps != ["DSHPocket.app"]:
            fail(f"unexpected app bundles: {apps}")
        prefix = "Payload/DSHPocket.app/"
        required = [
            prefix + "Info.plist",
            prefix + "DSHPocket",
            prefix + "Assets.car",
            prefix + "www/index.html",
            prefix + "www/app.js",
            prefix + "www/styles.css",
            prefix + "www/markdown.js",
            prefix + "www/icon.svg",
        ]
        for name in required:
            if name not in names:
                fail(f"missing bundle file: {name}")
        forbidden = [
            name
            for name in names
            if "_CodeSignature" in name
            or "embedded.mobileprovision" in name
            or name.endswith("CodeResources")
        ]
        if forbidden:
            fail(f"unexpected signing material in an unsigned IPA: {forbidden[:5]}")

        info = plistlib.loads(archive.read(prefix + "Info.plist"))
        checks = {
            "bundle id": (info.get("CFBundleIdentifier"), "cn.dsh.pocket"),
            "version": (info.get("CFBundleShortVersionString"), "1.2.10"),
            "build": (info.get("CFBundleVersion"), "19"),
            "executable": (info.get("CFBundleExecutable"), "DSHPocket"),
            "display name": (info.get("CFBundleDisplayName"), "DSH Pocket"),
        }
        for label, (actual, expected) in checks.items():
            if actual != expected:
                fail(f"{label}: expected {expected!r}, got {actual!r}")
        schemes = [
            scheme
            for entry in info.get("CFBundleURLTypes", [])
            for scheme in entry.get("CFBundleURLSchemes", [])
        ]
        if "dshpocket" not in schemes:
            fail(f"dshpocket URL scheme missing: {schemes}")
        ats = info.get("NSAppTransportSecurity", {})
        if ats.get("NSAllowsArbitraryLoads") is not True:
            fail("NSAllowsArbitraryLoads is not enabled for LAN HTTP bridge connections")
        if "NSLocalNetworkUsageDescription" not in info:
            fail("NSLocalNetworkUsageDescription missing")
        scene = info.get("UIApplicationSceneManifest", {})
        if "SceneDelegate" not in str(scene):
            fail("SceneDelegate is not configured")

        binary = archive.read(prefix + "DSHPocket")
        if len(binary) < 32 or binary[:4] != b"\xcf\xfa\xed\xfe":
            fail("DSHPocket is not a little-endian 64-bit Mach-O executable")
        cpu_type, cpu_subtype, file_type = struct.unpack_from("<III", binary, 4)
        if cpu_type != 0x0100000C:
            fail(f"DSHPocket is not built for arm64 (cputype=0x{cpu_type:x})")
        if file_type != 2:
            fail(f"unexpected Mach-O file type: {file_type}")

        print("IPA:", ipa)
        print("SHA256:", hashlib.sha256(raw).hexdigest())
        print("Size:", len(raw), "bytes")
        print("Bundle:", info.get("CFBundleIdentifier"), info.get("CFBundleShortVersionString"), f"({info.get('CFBundleVersion')})")
        print("MinimumOSVersion:", info.get("MinimumOSVersion"))
        print("Architecture: arm64 Mach-O (cputype 0x%x, subtype 0x%x)" % (cpu_type, cpu_subtype))
        print("URL scheme:", ", ".join(schemes))
        print("Web assets:", len([name for name in names if name.startswith(prefix + "www/")]), "files")
        print("Signing material: none (unsigned as intended)")
        print("All iOS IPA checks passed.")


if __name__ == "__main__":
    main()
