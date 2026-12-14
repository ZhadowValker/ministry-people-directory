"""Step 4 · read the text printed on photos (flyers) with Tesseract, English + Telugu.

ocr.jsonl  {"photo": sha1, "lines": [{"text", "box": [x0,y0,x1,y1]}]}  (same scale as face boxes)
"""
import os
import shutil
import subprocess
import tempfile
from collections import OrderedDict

from .store import append_jsonl, open_image, read_jsonl


def parse_tsv(tsv: str, min_conf: int):
    groups = OrderedDict()
    for line in tsv.splitlines()[1:]:
        c = line.split("\t")
        if len(c) != 12 or not c[11].strip():
            continue
        try:
            conf = float(c[10])
        except ValueError:
            continue
        if conf < min_conf:
            continue
        key = (c[2], c[3], c[4])  # block, paragraph, line
        groups.setdefault(key, []).append((c[11].strip(), int(c[6]), int(c[7]), int(c[8]), int(c[9])))
    out = []
    for ws in groups.values():
        out.append({"text": " ".join(w[0] for w in ws),
                    "box": [min(w[1] for w in ws), min(w[2] for w in ws), max(w[1] + w[3] for w in ws), max(w[2] + w[4] for w in ws)]})
    return out


def run(cfg, index, people, log=print):
    if not shutil.which("tesseract"):
        log("text: tesseract not installed, skipping (see README)")
        return
    done = {r["photo"] for r in read_jsonl(cfg.path("ocr.jsonl"))}
    want = sorted({sha for p in people for sha in p["photos"]} - done)
    want = [sha for sha in want if cfg.path("photos", f"{sha}.jpg").exists()]  # cloud runs only hold new photos
    env = dict(os.environ, OMP_THREAD_LIMIT="1")
    if cfg.tessdata_dir:
        env["TESSDATA_PREFIX"] = cfg.tessdata_dir
    tmp = os.path.join(tempfile.gettempdir(), "people_ocr.png")
    for n, sha in enumerate(want, 1):
        lines = []
        try:
            img = open_image(cfg.path("photos", f"{sha}.jpg"))
            img.thumbnail((cfg.detect_max_side, cfg.detect_max_side))
            img.save(tmp)
            r = subprocess.run(["tesseract", tmp, "stdout", "-l", cfg.ocr_langs, "--psm", "11", "-c", "tessedit_create_tsv=1"],
                               capture_output=True, text=True, encoding="utf-8", env=env, timeout=90)
            lines = parse_tsv(r.stdout, cfg.ocr_min_conf)
        except Exception as ex:
            log(f"  skip {index[sha]['src']}: {ex.__class__.__name__}")
        append_jsonl(cfg.path("ocr.jsonl"), [{"photo": sha, "lines": lines}])
        if n % 50 == 0 or n == len(want):
            log(f"  text: {n}/{len(want)}")
    log(f"text: read {len(want)} new photos")
