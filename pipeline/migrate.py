"""One-off: convert the first local run (canva pics/_people_work) into the Drive layout.

python -m pipeline migrate --old "C:/Users/<you>/Downloads/canva pics"
Keeps every face id and person id, so names already given stay attached.
"""
import json
import shutil
from collections import OrderedDict, defaultdict
from pathlib import Path

from .s1_photos import dhash, file_sha1, find_dupes
from .store import append_jsonl, open_image, read_json, read_jsonl, write_json


def _lines_from_words(words, min_conf):
    g = OrderedDict()
    for w in words:  # [text, x, y, w, h, conf, block, par, line]
        if w[5] >= min_conf:
            g.setdefault((w[6], w[7], w[8]), []).append(w)
    return [{"text": " ".join(w[0] for w in ws),
             "box": [min(w[1] for w in ws), min(w[2] for w in ws), max(w[1] + w[3] for w in ws), max(w[2] + w[4] for w in ws)]}
            for ws in g.values()]


def run(cfg, old_root: str, log=print):
    old = Path(old_root)
    wk = old / "_people_work"
    if cfg.path("faces.jsonl").exists():
        raise SystemExit(f"{cfg.data} already has faces.jsonl — migrate only into an empty folder.")
    # resumable: a previous attempt may have written photos/ and photo_index.json already
    cfg.data.mkdir(parents=True, exist_ok=True)
    (cfg.path("photos")).mkdir(exist_ok=True)
    (cfg.path("faces")).mkdir(exist_ok=True)

    def locate(name):
        for d in (old / "With faces", old, old / "No faces", old / "_duplicates"):
            if (d / name).exists():
                return d / name
        return None

    rows = read_jsonl(wk / "faces.jsonl")
    sha_of, index = {}, {}
    prev = read_json(cfg.path("photo_index.json"), {})
    prev_by_src = {m["src"]: (sha, m) for sha, m in prev.items()}
    for name in sorted({r["file"] for r in rows}):
        p = locate(name)
        if not p:
            log(f"  missing source photo: {name}")
            continue
        if name in prev_by_src and cfg.path("photos", prev_by_src[name][0] + ".jpg").exists():
            sha, m = prev_by_src[name]
            sha_of[name] = sha
            index.setdefault(sha, dict(m))
            continue
        sha = file_sha1(p)
        sha_of[name] = sha
        if sha in index:
            continue
        img = open_image(p)
        index[sha] = {"src": name, "w": img.width, "h": img.height, "dh": dhash(img, "h"), "vh": dhash(img, "v"), "dupe_of": None}
        web = img.copy()
        web.thumbnail((1600, 1600))
        web.save(cfg.path("photos", f"{sha}.jpg"), "JPEG", quality=82, optimize=True)
    for sha, keeper in find_dupes(index, cfg.dupe_bits).items():
        index[sha]["dupe_of"] = keeper
    write_json(cfg.path("photo_index.json"), index)
    log(f"photos: {len(index)} web copies")

    out_rows = []
    for r in rows:
        if r["file"] not in sha_of:
            continue
        out_rows.append({"id": r["id"], "photo": sha_of[r["file"]], "box": r["box"], "score": r["score"], "emb": r["emb"]})
        src = wk / "faces" / f"{r['id']:05d}.jpg"
        if src.exists() and not cfg.path("faces", src.name).exists():
            shutil.copy2(src, cfg.path("faces", src.name))
    append_jsonl(cfg.path("faces.jsonl"), out_rows)
    write_json(cfg.path("faces_done.json"), sorted(index))
    log(f"faces: {len(out_rows)} rows, crops copied")

    people = []
    for p in read_json(wk / "people.json", []):
        photos = sorted({sha_of[f] for f in p["files"] if f in sha_of})
        if photos:
            people.append({"person": p["person"], "face_ids": p["face_ids"], "cover": p["cover"], "photos": photos})
    write_json(cfg.path("people.json"), people)
    log(f"people: {len(people)}")

    ocr = []
    for k in (0, 1):
        for r in read_jsonl(wk / f"ocr_{k}.jsonl"):
            if r["file"] in sha_of:
                ocr.append({"photo": sha_of[r["file"]], "lines": _lines_from_words(r["words"], cfg.ocr_min_conf)})
    append_jsonl(cfg.path("ocr.jsonl"), ocr)
    log(f"text: {len(ocr)} photos")

    sug_src = read_json(wk / "name_suggestions_with_youtube.json") or []
    sugg, aliases = {}, OrderedDict()
    for o in sug_src:
        full = o.get("full") or o.get("suggested")
        if not full:
            continue
        sugg[o["person"]] = {"title": o.get("title", ""), "name": o.get("name", full), "full": full,
                             "confidence": o.get("confidence", 0), "evidence": o.get("evidence", o.get("evidence_photos", 0)),
                             "roles": o.get("roles", []), "alts": o.get("alts", o.get("alternatives", [])),
                             **({"detail": o["detail"]} if o.get("detail") else {})}
        aliases.setdefault(full, {"title": o.get("title", ""), "name": o.get("name", full), "match": ""})
    write_json(cfg.path("suggestions.json"), sugg, indent=1)
    if not cfg.path("aliases.json").exists():
        for a in aliases.values():
            last = a["name"].split()[-1] if a["name"] else ""
            a["match"] = rf"{a['name'].split()[0]}\s+{last}" if " " in a["name"] else a["name"]
        write_json(cfg.path("aliases.json"), list(aliases.values()), indent=1)
    log(f"suggestions: {len(sugg)} carried over, aliases.json with {len(aliases)} names (edit it to add more)")
