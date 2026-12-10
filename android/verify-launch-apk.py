"""Verify the assembled mainnet launch surface and signer against supplied release evidence."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import xml.etree.ElementTree as ET
import zipfile


def output(*args):
    return subprocess.check_output(args, text=True)


def certificate(tools, apk):
    report = output(tools / "apksigner", "verify", "--print-certs", apk)
    return re.search(r"certificate SHA-256 digest: ([0-9a-f]{64})", report)[1]


def verify(args):
    with zipfile.ZipFile(args.candidate) as archive:
        assert archive.testzip() is None, "corrupt ZIP member"
    output(args.tools / "zipalign", "-c", "-P", "16", "4", args.candidate)
    original = ET.fromstring(output(args.analyzer, "manifest", "print", args.original))
    manifest = ET.fromstring(output(args.analyzer, "manifest", "print", args.candidate))
    a = "{http://schemas.android.com/apk/res/android}"
    package = manifest.attrib["package"]
    assert package == original.attrib["package"] == "finance.peridot.sentinel"
    assert int(manifest.attrib[a + "versionCode"]) > int(original.attrib[a + "versionCode"])
    assert manifest.find("uses-sdk").attrib == original.find("uses-sdk").attrib
    signing = certificate(args.tools, args.candidate)
    assert signing == certificate(args.tools, args.original), "release signer changed"
    assert any("delegate_permission/common.handle_all_urls" in statement.get("relation", [])
               and target.get("namespace") == "android_app"
               and target.get("package_name") == package
               and signing in [s.replace(":", "").lower() for s in target.get("sha256_cert_fingerprints", [])]
               for statement in json.loads(args.association.read_text())
               for target in [statement.get("target", {})]), "host association does not match signer"
    launcher = manifest.find(f"./application/activity[@{a}name='{package}.LauncherActivity']")
    assert launcher is not None and launcher.get(a + "exported") == "true"
    assert launcher.get(a + "theme") == "@ref/0x1030241", "expected platform opaque Material light launch theme"
    assert any(f.find(f"action[@{a}name='android.intent.action.MAIN']") is not None
               and f.find(f"category[@{a}name='android.intent.category.LAUNCHER']") is not None
               for f in launcher.findall("intent-filter"))
    assert manifest.find(f"./queries/intent/action[@{a}name='android.support.customtabs.action.CustomTabsService']") is not None
    for scheme in ("http", "https"):
        assert manifest.find(f"./queries/intent/data[@{a}scheme='{scheme}']") is not None
    values = output(args.tools / "aapt", "dump", "--values", "resources", args.candidate)
    assert re.search(r'(?m)^\s*resource \S+ \S+:string/launchUrl:.*\n\s*\(string\d+\) "https://peridot-sentinel\.vercel\.app/portfolio"', values)
    print("PASS archive, alignment, package, update version, SDK, release signer and host association")
    print("PASS exported launcher, opaque theme, provider visibility and mainnet /portfolio launch URL")
    print("APK SHA-256", hashlib.sha256(args.candidate.read_bytes()).hexdigest())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("tools", "analyzer", "original", "candidate", "association"):
        parser.add_argument("--" + name, type=Path, required=True)
    verify(parser.parse_args())
