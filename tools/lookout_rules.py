"""Writes lookout/rules.js, lookout/sample.js and test/lookout.json from opsec, so the page and the command go by the same rules.

    pip install -e ../opsec pillow
    python tools/lookout_rules.py

The page is JavaScript and opsec is Python. The names, lists and patterns are copied across here, and the answers
in test/lookout.json are opsec's own, for the page's tests to match.
"""

import base64
import io
import json
import re
import struct
import zlib
from pathlib import Path

from PIL import Image, ImageDraw

from opsec import leaks, links
from opsec.download import RUNS
from opsec.metadata import _clean_photo, _photo_facts

ROOT = Path(__file__).resolve().parents[1]

LINKS = """
https://www.paypal.com/signin|paypal.com.secure-login.ru/x|https://paypal.com@evil.ru/a|https://evil.ru\\@paypal.com
https:evil.ru|https:///evil.ru/x|https://%65vil.ru/|https://ｅvil.ru/|https://a.b.co.uk/|https://xn--80ak6aa92e.com/
http://2130706433/|http://[::1]:80/|https://accounts.google.co.uk/|https://pineapple.com/|https://raw.githubusercontent.com/a/b
https://evil.com/@paypal.com|https://paypal-secure.com/|https://paypa1.com/|https://rnicrosoft.com/|https://münchen.de/
http://0x7f.1/|https://bit.ly/x|https://a.com:8443/|https://a.com/setup.exe?x=1|javascript:alert(1)|https://a.com:99999/|https://
https://www.google.com/url?q=https%3A%2F%2Fpaypa1.com%2Fx&sa=D|https://a.com/p?id=3&utm_source=mail&fbclid=x&q=a+b#top
https://a.com/p?id=3|https://chase.com/|https://chase-secure-login.com/|https://steam-trade-gift.ru/|https://steamcommunity.com/
https://steamcornmunity.com/|https://discord.gift/x|https://discord-nitro-free.com/|https://apple.id-verify.top/|https://usps-tracking.info/
https://paypal.tk/|https://paypal.de/|https://login.microsoftonline.com/|https://microsoft-support.help/|https://gооgle.com/
https://user.github.io/|https://github.com.evil.io/login|https://amaz0n.com/|https://bankofamerica.com.verify-id.xyz/
https://nam02.safelinks.protection.outlook.com/?url=https%3A%2F%2Fpaypal-secure.com%2F&data=1|mailto:a@b.com|data:text/html,x
https://urldefense.com/v3/__https://example.com/a__;!!x|https://a.com/?next=https://evil.ru/|http://192.168.1.1/|HTTPS://EXAMPLE.COM/A
https://purchase.com/|https://steamed-buns.com/|https://applebees.com/|https://chaselounge.com/|example.com|sub.example.com/path
""".replace("\n", "|").strip("|").split("|")

# Each key is written in pieces: whole, GitHub would take these made-up ones for real and refuse the push.
A = "aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bC1dF3gH5"
TEXTS = [["token = gh", "p_", A], ["aws AK", "IA", "QWERTYUIOPASDFGH"], ["x\ny xox", "b-", "1234567890-abc"], ["sk", "-ant-", A],
         ["sk", "-proj-", A], ["AI", "za", A[:35]], ["sk", "_live_", A[:20]], ["np", "m_", A], ["h", "f_", A], ["gl", "pat-", A],
         ["ey", "JhbGciOiJI", ".ey", "JzdWIiOiIxMjM0.", "c2lnbmF0dXJl"], ["-----BEGIN RSA PRIVATE", " KEY-----\n", A * 2, "\n-----END RSA PRIVATE KEY-----"],
         ["postgres://admin:", "hunter22", "@db.internal/x"], ['password = "', "s3cretpass", '"'], ["DB_PASSWORD=", "s3cretpass", "\nPORT=80"],
         ['password = "changeme1"'], ["password: ${DB_PASSWORD}"], ["api_key = os.environ['KEY']"], ["mail jo@corp.com and noreply@corp.com"],
         ["C:\\Users\\jsmith\\x and /home/kim/y and /home/user/z"], ["AK", "IA", "IOSFODNN7EXAMPLE"], ["nothing here"], [""],
         ["aws_secret_access_key = ", (A * 2)[:40]], ["user@example.com git@github.com"], ["a@b.co\r\nc@d.co\n\ne@f.co"]]


def pattern(rule: re.Pattern) -> list[str]:
    """A Python pattern as JavaScript takes it: what it matches, and the flags."""
    flags, source = re.fullmatch(r"(?s)(?:\(\?([im]+)\))?(.*)", rule.pattern).groups()
    assert "(?i)" not in source and "(?P" not in source and "\\Z" not in source
    return [source, flags or ""]


def segment(marker: int, body: bytes) -> bytes:
    return bytes([0xFF, marker]) + struct.pack(">H", len(body) + 2) + body


def exif(way_up: int = 6) -> bytes:
    """A made-up phone, at the Eiffel Tower: 48 deg 51' 30.24" N, 2 deg 17' 40.2" E."""
    image = Image.Exif()
    image[0x010F], image[0x0110], image[0x0112] = "Phonemaker", "Model 9", way_up
    image[0x9C9D] = "Sam Sample".encode("utf-16-le") + b"\0\0"
    image.get_ifd(0x8769)[0x9003] = "2026:07:14 21:04:09"
    image.get_ifd(0x8825).update({1: "N", 2: (48.0, 51.0, 30.24), 3: "E", 4: (2.0, 17.0, 40.2)})
    return image.tobytes().removeprefix(b"Exif\0\0")


def picture() -> Image.Image:
    """An evening skyline, drawn here so that it's nobody's photo. Saved sideways, as phones do."""
    image = Image.new("RGB", (480, 320))
    draw = ImageDraw.Draw(image)
    for y in range(320):
        draw.line([(0, y), (480, y)], fill=(30 + y // 2, 24 + y // 4, 80 + y // 5))
    draw.ellipse([330, 60, 390, 120], fill=(255, 214, 150))
    for x, h in ((0, 70), (52, 110), (100, 60), (290, 80), (350, 120), (410, 65), (450, 95)):
        draw.rectangle([x, 320 - h, x + 46, 320], fill=(18, 16, 34))
        for wy in range(326 - h, 312, 14):
            for wx in range(x + 6, x + 40, 12):
                if (wx * 7 + wy * 3) % 5 < 3:
                    draw.rectangle([wx, wy, wx + 5, wy + 6], fill=(255, 205, 120))
    draw.polygon([(212, 58), (218, 58), (226, 180), (250, 320), (232, 320), (215, 240), (198, 320), (180, 320), (204, 180)], fill=(18, 16, 34))
    return image.transpose(Image.Transpose.ROTATE_90)       # Exif's 6 turns it back


def photos() -> dict[str, bytes]:
    small, out = Image.new("RGB", (8, 8), (90, 60, 200)), {}

    def save(kind: str, **more) -> bytes:
        file = io.BytesIO()
        small.save(file, kind, **more)
        return file.getvalue()
    jpeg, png, webp = save("JPEG"), save("PNG"), save("WEBP", exif=b"Exif\0\0" + exif(), xmp=b"<x/>")
    out["plain.jpg"], out["plain.png"], out["plain.webp"] = jpeg, png, save("WEBP")
    out["phone.jpg"] = jpeg[:2] + segment(0xE1, b"Exif\0\0" + exif()) + segment(0xE1, b"http://ns.adobe.com/xap/1.0/\0<x/>") \
        + segment(0xED, b"Photoshop") + segment(0xFE, b"hello") + jpeg[2:] + b"left after the end"
    out["upright.jpg"] = jpeg[:2] + segment(0xE1, b"Exif\0\0" + exif(1)) + jpeg[2:]
    text = b"Author\0Sam Sample"
    chunks = b"".join(struct.pack(">I", len(b)) + n + b + struct.pack(">I", zlib.crc32(n + b)) for n, b in ((b"tEXt", text), (b"eXIf", exif())))
    out["phone.png"] = png[:33] + chunks + png[33:]
    out["phone.webp"] = webp
    return out


def script(path: str, about: str, **values) -> None:
    lines = [f"// {about}\n// Written by tools/lookout_rules.py: change it there."]
    lines += [f"export const {name} = {json.dumps(value, ensure_ascii=False)};" for name, value in values.items()]
    (ROOT / path).write_text("\n".join(lines) + "\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    script("lookout/rules.js", "The names, lists and patterns the page goes by, copied from opsec.",
           BRANDS=links.BRANDS, EVERYDAY=sorted(links._EVERYDAY), BAIT=links._BAIT, FOR_SALE=sorted(links._FOR_SALE),
           LOOKALIKES={chr(a): chr(b) for a, b in links._LOOKALIKES.items()}, SHORTENERS=sorted(links._SHORTENERS), TRACKERS=pattern(links._TRACKERS),
           RUNS=sorted(RUNS - {"com"}), SECRETS=[[name, *pattern(rule)] for name, rule in leaks._SECRETS],
           LIKELY=[[name, *pattern(rule)] for name, rule in leaks._LIKELY], PLACEHOLDER=pattern(leaks._PLACEHOLDER), LOGIN=pattern(leaks._LOGIN),
           EMAIL=pattern(leaks._EMAIL), NOBODY=pattern(leaks._NOBODY), HOME=pattern(leaks._HOME), ANYONE=sorted(leaks._ANYONE))
    file = io.BytesIO()
    picture().save(file, "JPEG", quality=82, exif=b"Exif\0\0" + exif())
    script("lookout/sample.js", "A drawing with a made-up phone's details in it, as text, since the page may not fetch anything.",
           PHOTO=base64.b64encode(file.getvalue()).decode())
    answers = {
        "links": [{"link": link, "checks": [[c.state, c.name, c.said] for c in links.look(link)]} for link in LINKS],
        "texts": [{"text": text, "leaks": [[leak.kind, int(leak.where.partition(":")[2]), leak.what] for leak in leaks.scan_text("".join(text), "x")]} for text in TEXTS],
        "photos": [{"name": name, "data": base64.b64encode(data).decode(), "facts": _photo_facts(data), "clean": base64.b64encode(_clean_photo(data)).decode()} for name, data in photos().items()],
    }
    (ROOT / "test/lookout.json").write_text(json.dumps(answers, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")
    print({kind: len(rows) for kind, rows in answers.items()})
