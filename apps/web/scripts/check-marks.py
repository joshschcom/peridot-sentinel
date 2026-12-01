"""Check the first-party snapshot of third-party brand files. Run with Python 3."""
import hashlib
import json
import re
import struct
import unittest
import xml.etree.ElementTree as ET
import zlib
from pathlib import Path

MARKS = Path(__file__).resolve().parents[1] / "public" / "marks"
SVG_NS = "{http://www.w3.org/2000/svg}"
ATTRIBUTES = {
    "svg": {"viewBox", "width", "height", "fill"},
    "defs": set(),
    "path": {"d", "fill", "fill-rule", "clip-rule", "stroke", "stroke-width", "stroke-miterlimit", "fill-opacity"},
    "linearGradient": {"id", "gradientUnits", "gradientTransform", "x1", "y1", "x2", "y2"},
    "stop": {"offset", "stop-color"},
}


def check_svg(data):
    if b"<!" in data or b"<?" in data or b"\\" in data:
        raise ValueError("declarations, entities and CSS escape sequences are unsupported")
    root = ET.fromstring(data)
    if root.tag != SVG_NS + "svg" or "viewBox" not in root.attrib:
        raise ValueError("expected an SVG viewport")
    ids = set()
    references = set()
    for element in root.iter():
        tag = element.tag.removeprefix(SVG_NS)
        if element.tag != SVG_NS + tag or tag not in ATTRIBUTES or set(element.attrib) - ATTRIBUTES[tag]:
            raise ValueError("unexpected SVG element or attribute")
        if (element.text or "").strip() or (element.tail or "").strip():
            raise ValueError("unexpected SVG text")
        for key, value in element.attrib.items():
            if key == "id":
                if value in ids or not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]*", value):
                    raise ValueError("invalid or duplicate ID")
                ids.add(value)
            if key in {"fill", "stroke", "stop-color"}:
                ref = re.fullmatch(r"url\(#([A-Za-z][A-Za-z0-9_-]*)\)", value)
                if ref:
                    references.add(ref[1])
                elif not re.fullmatch(r"#[a-fA-F0-9]{3,8}|none|blue", value):
                    raise ValueError("unsupported paint")
    if references - ids:
        raise ValueError("missing local paint")


def check_png(data):
    if not data.startswith(b"\x89PNG\r\n\x1a\n"):
        raise ValueError("expected PNG")
    seen = []
    pos = 8
    while pos < len(data):
        length, tag = struct.unpack_from(">I4s", data, pos)
        pos += 8
        chunk = data[pos:pos + length]
        pos += length
        checksum, = struct.unpack_from(">I", data, pos)
        pos += 4
        if tag not in {b"IHDR", b"IDAT", b"IEND", b"pHYs"} or zlib.crc32(tag + chunk) != checksum:
            raise ValueError("unexpected or corrupt PNG chunk")
        if tag == b"IHDR" and struct.unpack_from(">II", chunk) != (128, 128):
            raise ValueError("unexpected PNG dimensions")
        seen.append(tag)
    if seen[0] != b"IHDR" or seen[-1] != b"IEND" or b"IDAT" not in seen:
        raise ValueError("incomplete PNG")


class MarksTests(unittest.TestCase):
    def test_manifest_and_all_shipped_marks(self):
        manifest = json.loads((MARKS / "SOURCES.json").read_text())["marks"]
        files = [entry["file"] for entry in manifest]
        self.assertEqual(len(set(files)), len(files))
        self.assertEqual(set(files), {p.name for p in MARKS.iterdir() if p.suffix in {".svg", ".png"}})
        for entry in manifest:
            with self.subTest(entry["file"]):
                name = entry["file"]
                self.assertRegex(name, r"^[a-z0-9-]+\.(svg|png)$")
                self.assertTrue(entry["source"].startswith("https://"))
                data = (MARKS / name).read_bytes()
                self.assertEqual(hashlib.sha256(data).hexdigest(), entry["sha256"])
                (check_svg if name.endswith(".svg") else check_png)(data)

    def test_external_paint_and_active_content_are_rejected(self):
        for body in ['<image href="https://invalid.example/a.png"/>', '<script/>',
                     '<path d="M0 0" onclick="1"/>', '<path fill="url(https://invalid.example/a)"/>',
                     '<path fill="url(#absent)"/>', '<style>path { fill: red }</style>']:
            with self.subTest(body), self.assertRaises(ValueError):
                check_svg(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1">{body}</svg>'.encode())


if __name__ == "__main__":
    unittest.main()
