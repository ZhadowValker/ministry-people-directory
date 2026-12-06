"""Step 5 · suggest a name for each person from flyer text.

aliases.json (kept in Drive, edited by hand)  [{"title": "Dr.", "name": "Manjula Charan", "match": "Manjula|MANJULA C"}]
A flyer line that matches an alias is linked to the nearest face on the same photo.
names_seen.json  every "Title Name" pattern found, so new aliases are easy to add.
suggestions.json {person: {"title", "name", "full", "confidence", "evidence", "roles", "alts"}}
Suggestions are hints for the review app; nothing is ever confirmed automatically.
"""
import math
import re
from collections import Counter, defaultdict

from .store import read_json, read_jsonl, write_json

TITLE = r"(Pastor|Pas\.?|Ps\.?|Rev\.?|Dr\.?|Bro\.?|Brother|Sis\.?|Sister|Evangelist|Ev\.?|Bishop|Apostle|Prophetess|Prophet|Mrs\.?|Mr\.?|Elder|Deacon|Pr\.?)"
SEEN = re.compile(r"\b(?i:" + TITLE + r")\s+((?:[A-Z][A-Za-z\.]{0,15}\s?){1,4})")
ROLE = re.compile(r"(Senior Pastors?|Founders?|Overseers?|Coordinator|Speaker|Worship|Message|Host|Evangelist|Choir|Youth|Bible Study|Prayer)", re.I)


def nearest_face(line_box, faces):
    """faces: [(face_id, [x,y,w,h])]. Returns (face_id, weight)."""
    x0, y0, x1, y1 = line_box
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    ds = sorted((math.hypot(b[0] + b[2] / 2 - cx, b[1] + b[3] / 2 - cy) / max(b[2], 1), i) for i, b in faces)
    d, fid = ds[0]
    w = (1.0 if len(faces) == 1 else 1 / (1 + d)) * (1.5 if len(ds) == 1 or ds[1][0] > 1.5 * d else 1)
    return fid, w


def suggest(people, faces_rows, ocr_rows, aliases):
    face2p = {f: p["person"] for p in people for f in p["face_ids"]}
    by_photo = defaultdict(list)
    for r in faces_rows:
        if r["id"] in face2p:
            by_photo[r["photo"]].append((r["id"], r["box"]))
    pats = [(a.get("title", ""), a["name"], re.compile(a.get("match") or re.escape(a["name"]), re.I)) for a in aliases]
    score, roles, ev = defaultdict(Counter), defaultdict(Counter), defaultdict(set)
    seen = Counter()
    for o in ocr_rows:
        F = by_photo.get(o["photo"])
        for ln in o["lines"]:
            for m in SEEN.finditer(ln["text"]):
                seen[m.group(1).rstrip(".").title() + " " + m.group(2).strip().title()] += 1
            if not F:
                continue
            for t, n, rx in pats:
                if not rx.search(ln["text"]):
                    continue
                fid, w = nearest_face(ln["box"], F)
                key = f"{t} {n}".strip()
                P = face2p[fid]
                score[P][key] += w
                ev[(P, key)].add(o["photo"])
                y0, y1 = ln["box"][1], ln["box"][3]
                cy = (y0 + y1) / 2
                near = " ".join(x["text"] for x in o["lines"] if abs((x["box"][1] + x["box"][3]) / 2 - cy) < 2.5 * (y1 - y0))
                for m in ROLE.finditer(near):
                    roles[(P, key)][m.group(1).title()] += 1
    meta = {f"{t} {n}".strip(): (t, n) for t, n, _ in pats}
    out = {}
    for P, c in score.items():
        best, s = c.most_common(1)[0]
        t, n = meta[best]
        out[P] = {"title": t, "name": n, "full": best, "confidence": round(s / sum(c.values()), 2),
                  "evidence": len(ev[(P, best)]), "roles": [r for r, _ in roles[(P, best)].most_common(3)],
                  "alts": [k for k, _ in c.most_common(3)[1:]]}
    return out, seen


def run(cfg, index, people, log=print):
    aliases = read_json(cfg.path("aliases.json"), [])
    out, seen = suggest(people, read_jsonl(cfg.path("faces.jsonl")), read_jsonl(cfg.path("ocr.jsonl")), aliases)
    write_json(cfg.path("suggestions.json"), out, indent=1)
    write_json(cfg.path("names_seen.json"), dict(seen.most_common()), indent=1)
    log(f"names: {len(out)} people have a flyer suggestion ({len(aliases)} aliases, {len(seen)} names seen)")
    return out
