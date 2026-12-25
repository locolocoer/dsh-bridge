#!/usr/bin/env python3
"""Build the public OSS release tree for DSH Pocket.

The Aliyun OSS default endpoint rejects direct .apk/.ipa downloads. As with
the existing fryappstore/nasdaq100 convention, public manual downloads use
.apk.zip and .ipa.zip wrappers; third-party software sources download the
byte-identical iOS IPA renamed to .ipa.bin.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DEFAULT_BASE = "https://fryappstore.oss-cn-beijing.aliyuncs.com/dsh-pocket"
IOS_BUNDLE_ID = "cn.dsh.pocket"
ANDROID_PACKAGE = "cn.dsh.pocket"
SCREENSHOTS = [
    ("02-sessions.png", "会话列表"),
    ("03-new-session.png", "新对话"),
    ("07-chat-reply.png", "收到 DSH 回复"),
    ("10-workspaces.png", "按工作区划分会话"),
    ("11-settings-dark.png", "深色外观设置"),
    ("12-sessions-dark.png", "深色会话列表"),
    ("13-chat-files.png", "聊天中的文件卡片"),
    ("14-file-text.png", "文件行号预览"),
    ("15-file-image.png", "图片文件预览"),
    ("16-composer-attachments.png", "输入框待发送的图片与文件"),
    ("17-sent-attachments.png", "发送后的图片缩略图与文件卡片"),
    ("18-attachment-preview.png", "会话附件查看器"),
    ("19-permission-sheet.png", "当前会话权限模式"),
    ("20-permission-confirm.png", "完全权限风险确认"),
    ("21-approval-request.png", "手机权限审批"),
    ("22-composer-controls.png", "权限选项与排队发送同一行"),
    ("23-quota-settings.png", "设置里的账号额度"),
    ("24-composer-model-row.png", "输入框上方的模型与推理胶囊"),
    ("25-model-picker.png", "切换模型面板"),
    ("26-reasoning-picker.png", "推理等级面板"),
]


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def write_json(path: Path, value: object) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def zip_single(source: Path, destination: Path) -> None:
    with zipfile.ZipFile(destination, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
        archive.write(source, arcname=source.name)


def parse_android(root: Path) -> dict[str, int | str]:
    text = (root / "android" / "app" / "build.gradle").read_text(encoding="utf-8")
    return {
        "versionCode": int(re.search(r"versionCode\s+(\d+)", text).group(1)),
        "versionName": re.search(r'versionName\s+"([^"]+)"', text).group(1),
        "minSdk": int(re.search(r"minSdk\s+(\d+)", text).group(1)),
        "targetSdk": int(re.search(r"targetSdk\s+(\d+)", text).group(1)),
    }


def parse_ios(root: Path) -> dict[str, str | int]:
    text = (root / "ios" / "project.yml").read_text(encoding="utf-8")
    marketing = re.search(r'MARKETING_VERSION:\s*"([^"]+)"', text).group(1)
    build = int(re.search(r'CURRENT_PROJECT_VERSION:\s*"(\d+)"', text).group(1))
    min_os = re.search(r'IPHONEOS_DEPLOYMENT_TARGET:\s*"([^"]+)"', text)
    if not min_os:
        min_os = re.search(r'deploymentTarget:\s*"([^"]+)"', text)
    return {"version": marketing, "build": build, "minOS": min_os.group(1) if min_os else "15.0"}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--version", required=True, help="release version, e.g. 1.1.1")
    parser.add_argument("--dist", default=str(ROOT / "dist"))
    parser.add_argument("--out", default=str(ROOT / "upload-oss"))
    parser.add_argument("--base-url", default=DEFAULT_BASE)
    parser.add_argument("--released-at", default="")
    args = parser.parse_args()

    version = args.version.lstrip("v")
    base = args.base_url.rstrip("/")
    vbase = f"{base}/v{version}"
    dist = Path(args.dist).resolve()
    out = Path(args.out).resolve()
    released_at = args.released_at or datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")

    android = parse_android(ROOT)
    ios = parse_ios(ROOT)
    if android["versionName"] != version:
        raise SystemExit(f"Android versionName {android['versionName']} != {version}")
    if ios["version"] != version:
        raise SystemExit(f"iOS MARKETING_VERSION {ios['version']} != {version}")

    apk = dist / f"DSH-Pocket-Android-{version}.apk"
    ipa = dist / f"DSH-Pocket-iOS-{version}-unsigned.ipa"
    for path in (apk, ipa, ROOT / "deploy" / "oss" / "icon-512.png"):
        if not path.is_file():
            raise SystemExit(f"missing release input: {path}")
    if ipa.stat().st_size == 0 or apk.stat().st_size == 0:
        raise SystemExit("empty package")

    if out.exists():
        shutil.rmtree(out)
    ver_dir = out / f"v{version}"
    ver_dir.mkdir(parents=True)

    # Archives and checksum sidecars.
    shutil.copyfile(apk, ver_dir / apk.name)
    shutil.copyfile(ipa, ver_dir / ipa.name)
    apk_zip = ver_dir / f"{apk.name}.zip"
    ipa_zip = ver_dir / f"{ipa.name}.zip"
    zip_single(apk, apk_zip)
    zip_single(ipa, ipa_zip)
    ipa_bin = ver_dir / f"{ipa.name}.bin"
    shutil.copyfile(ipa, ipa_bin)
    for path in (apk, apk_zip, ipa, ipa_zip, ipa_bin):
        target = ver_dir / f"{path.name}.sha256"
        target.write_text(f"{sha256_file(path)}  {path.name}\n", encoding="utf-8")

    # Static icon and screenshots for software-source clients.
    shutil.copyfile(ROOT / "deploy" / "oss" / "icon-512.png", out / "icon-512.png")
    screenshot_urls = []
    shot_dir = out / "screenshots"
    for filename, _label in SCREENSHOTS:
        source = ROOT / "screenshots" / filename
        if not source.is_file():
            raise SystemExit(f"missing screenshot: {source}")
        shot_dir.mkdir(exist_ok=True)
        shutil.copyfile(source, shot_dir / filename)
        screenshot_urls.append(f"{base}/screenshots/{filename}")

    apk_size, apk_sha = apk.stat().st_size, sha256_file(apk)
    ipa_size, ipa_sha = ipa.stat().st_size, sha256_file(ipa)
    apk_zip_size, apk_zip_sha = apk_zip.stat().st_size, sha256_file(apk_zip)
    ipa_zip_size, ipa_zip_sha = ipa_zip.stat().st_size, sha256_file(ipa_zip)
    icon_url = f"{base}/icon-512.png"
    ios_note = "Aliyun OSS default endpoint blocks direct .ipa downloads; unzip, then self-sign or open with Xcode."
    android_note = "Aliyun OSS default endpoint blocks direct .apk downloads; unzip to install the APK."

    ios_platform = {
        "platform": "iOS",
        "version": version,
        "build": ios["build"],
        "bundleId": IOS_BUNDLE_ID,
        "requires": f"iOS {ios['minOS']}+",
        "signed": False,
        "file": ipa_zip.name,
        "innerFile": ipa.name,
        "url": f"{vbase}/{ipa_zip.name}",
        "sha256": ipa_zip_sha,
        "size": ipa_zip_size,
        "packageSha256": ipa_sha,
        "packageSize": ipa_size,
        "packaging": "zip",
        "note": ios_note,
        "metadataUrl": f"{base}/ios-latest.json",
        "softwareSourceDownloadURL": f"{vbase}/{ipa_bin.name}",
    }
    android_platform = {
        "platform": "Android",
        "version": version,
        "versionCode": android["versionCode"],
        "package": ANDROID_PACKAGE,
        "file": apk_zip.name,
        "innerFile": apk.name,
        "url": f"{vbase}/{apk_zip.name}",
        "sha256": apk_zip_sha,
        "size": apk_zip_size,
        "packageSha256": apk_sha,
        "packageSize": apk_size,
        "packaging": "zip",
        "minSdk": android["minSdk"],
        "targetSdk": android["targetSdk"],
        "note": android_note,
        "metadataUrl": f"{base}/android-latest.json",
    }

    ios_latest = {
        "version": version,
        "build": ios["build"],
        "bundleId": IOS_BUNDLE_ID,
        "file": ipa_zip.name,
        "innerFile": ipa.name,
        "url": f"{vbase}/{ipa_zip.name}",
        "sha256": ipa_zip_sha,
        "size": ipa_zip_size,
        "ipaSha256": ipa_sha,
        "ipaSize": ipa_size,
        "packaging": "zip",
        "note": ios_note,
        "minOS": ios["minOS"],
        "signed": False,
        "ipaBinUrl": f"{vbase}/{ipa_bin.name}",
    }
    android_latest = {
        "version": version,
        "versionCode": android["versionCode"],
        "package": ANDROID_PACKAGE,
        "file": apk_zip.name,
        "innerFile": apk.name,
        "url": f"{vbase}/{apk_zip.name}",
        "sha256": apk_zip_sha,
        "size": apk_zip_size,
        "apkSha256": apk_sha,
        "apkSize": apk_size,
        "packaging": "zip",
        "note": android_note,
        "minSdk": android["minSdk"],
        "targetSdk": android["targetSdk"],
    }

    version_description = f"DSH Pocket {version}：支持公网路径前缀访问，可通过自有 FRP + HTTPS 远程查看本机 DSH 会话并发送消息。iOS 版本为未签名 IPA，需要第三方工具重签。"
    app_entry = {
        "name": "DSH Pocket",
        "bundleIdentifier": IOS_BUNDLE_ID,
        "developerName": "locolocoer",
        "subtitle": "把 DSH 放进口袋",
        "localizedDescription": "在外也能查看本机 DSH 会话、读取进度并继续发送消息。连接经过你自己的网络或私有 FRP + HTTPS，不经过第三方云端中转。",
        "iconURL": icon_url,
        "tintColor": "143F37",
        "category": "developer",
        "screenshots": screenshot_urls,
        "version": version,
        "build": ios["build"],
        "versionDate": released_at,
        "versionDescription": version_description,
        "downloadURL": f"{vbase}/{ipa_bin.name}",
        "url": f"{vbase}/{ipa_bin.name}",
        "size": ipa_size,
        "sha256": ipa_sha,
        "minOSVersion": ios["minOS"],
        "requires": f"iOS {ios['minOS']}+",
        "signed": False,
        "platform": "iOS",
        "type": 1,
        "zipURL": f"{vbase}/{ipa_zip.name}",
        "zipSha256": ipa_zip_sha,
        "zipSize": ipa_zip_size,
        "versions": [
            {
                "version": version,
                "build": ios["build"],
                "date": released_at,
                "localizedDescription": version_description,
                "downloadURL": f"{vbase}/{ipa_bin.name}",
                "size": ipa_size,
                "minOSVersion": ios["minOS"],
                "sha256": ipa_sha,
                "signed": False,
            }
        ],
    }
    source_url = f"{base}/software-source.json"
    software_source = {
        "schemaVersion": 1,
        "name": "DSH Pocket",
        "identifier": IOS_BUNDLE_ID,
        "homepage": "https://github.com/locolocoer/dsh-bridge",
        "webURL": "https://fdx.flyingfry.cc/dsh-pocket/m/",
        "sourceURL": source_url,
        "iconURL": icon_url,
        "generatedAt": released_at,
        "latestVersion": version,
        "platforms": {"ios": ios_platform, "android": android_platform},
        "apps": [app_entry],
        "app": [app_entry],
        "feeds": {
            "softwareSource": source_url,
            "androidLatestJson": f"{base}/android-latest.json",
            "iosLatestJson": f"{base}/ios-latest.json",
            "versionDirectory": f"{vbase}/",
        },
        "releases": [
            {
                "version": version,
                "releasedAt": released_at,
                "platforms": {"ios": ios_platform, "android": android_platform},
            }
        ],
        "notes": {
            "mobile": "Android APK 和 iOS IPA 使用 ZIP 包装，因为阿里云 OSS 默认域名禁止直接下载 .apk/.ipa。iOS 版本未签名，需由 AltStore / 轻松签 / 全能签 / Sideloadly 等工具重签后安装；apps[].downloadURL 指向同字节的 .ipa.bin，供第三方软件源直接下载。"
        },
    }

    write_json(out / "ios-latest.json", ios_latest)
    write_json(out / "android-latest.json", android_latest)
    write_json(out / "software-source.json", software_source)
    write_json(ver_dir / "ios-latest.json", ios_latest)
    write_json(ver_dir / "android-latest.json", android_latest)
    write_json(ver_dir / "software-source.json", software_source)

    summary = {
        "version": version,
        "sourceJSON": source_url,
        "iosLatestJSON": f"{base}/ios-latest.json",
        "androidLatestJSON": f"{base}/android-latest.json",
        "androidAPK": {"size": apk_size, "sha256": apk_sha, "versionCode": android["versionCode"]},
        "iosIPA": {"size": ipa_size, "sha256": ipa_sha, "build": ios["build"]},
        "androidZIP": {"size": apk_zip_size, "sha256": apk_zip_sha},
        "iosZIP": {"size": ipa_zip_size, "sha256": ipa_zip_sha},
        "out": str(out),
    }
    (out / "build-summary.json").write_text(json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
