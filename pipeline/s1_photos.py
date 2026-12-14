"""Step 1 · index source photos, find duplicates, write web-size copies.

photo_index.json  {sha1: {"src": relative path, "w", "h", "dh", "vh", "dupe_of": sha1|None}}
photos/<sha1>.jpg web copies (max 1600 px) of every non-duplicate photo, used by the review app.
Originals are never moved or changed.
"""
import hashlib
from pathlib import Path

from .store import list_photos, open_image, read_json, write_json


def file_sha1(p: Path) -> str:
    h = hashlib.sha1()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def dhash(img, axis="h") -> int:
    """64-bit difference hash. axis='h' compares neighbours left→right, 'v' top→bottom."""
    from PIL import Image
    g = img.convert("L").resize((9, 8) if axis == "h" else (8, 9), Image.LANCZOS)
    px = list(g.getdata()) if not hasattr(g, "get_flattened_data") else list(g.get_flattened_data())
    if axis == "h":
        bits = (px[r * 9 + c] > px[r * 9 + c + 1] for r in range(8) for c in range(8))
    else:
        bits = (px[i] > px[i + 8] for i in range(64))
    return sum(1 << i for i, b in enumerate(bits) if b)


def bitdist(a: int, b: int) -> int:
    return bin(a ^ b).count("1")


def find_dupes(index: dict, max_bits: int, prefer=frozenset()) -> dict:
    """Return {sha: keeper_sha} for every photo that duplicates a better copy.
    Exact duplicates share a sha already; near duplicates match on both hashes and aspect ratio.
    The keeper is a photo already processed (prefer) if there is one, else the largest image;
    ties go to the shorter, plainer filename. Keeping old keepers keeps face ids, and so names, stable."""
    items = sorted(index.items(), key=lambda kv: (kv[0] not in prefer, -(kv[1]["w"] * kv[1]["h"]), "(" in kv[1]["src"], len(kv[1]["src"])))
    keepers, out = [], {}
    for sha, m in items:
        for k in keepers:
            km = index[k]
            if (bitdist(m["dh"], km["dh"]) <= max_bits and bitdist(m["vh"], km["vh"]) <= max_bits
                    and abs(m["w"] / m["h"] - km["w"] / km["h"]) < 0.03):
                out[sha] = k
                break
        else:
            keepers.append(sha)
    return out


def run(cfg, log=print):
    idx_path = cfg.path("photo_index.json")
    index = read_json(idx_path, {})
    before = {sha for sha, m in index.items() if not m.get("dupe_of")}
    known_src = {m["src"]: sha for sha, m in index.items()}
    photos_dir = cfg.path("photos")
    photos_dir.mkdir(parents=True, exist_ok=True)
    new = 0
    for p in list_photos(cfg.photo_dirs):
        rel = p.name
        if rel in known_src and (photos_dir / f"{known_src[rel]}.jpg").exists():
            continue
        sha = file_sha1(p)
        if sha in index:
            continue  # exact duplicate of a photo already indexed
        try:
            img = open_image(p)
        except Exception as e:  # unreadable (svg, damaged file)
            log(f"  skip {rel}: {e.__class__.__name__}")
            continue
        index[sha] = {"src": rel, "w": img.width, "h": img.height, "dh": dhash(img, "h"), "vh": dhash(img, "v"), "dupe_of": None}
        web = img.copy()
        web.thumbnail((1600, 1600))
        web.save(photos_dir / f"{sha}.jpg", "JPEG", quality=82, optimize=True)
        new += 1
    for sha in index:
        index[sha]["dupe_of"] = None
    for sha, keeper in find_dupes(index, cfg.dupe_bits, before).items():
        index[sha]["dupe_of"] = keeper
    write_json(idx_path, index)
    d = sum(1 for m in index.values() if m["dupe_of"])
    log(f"photos: {len(index)} indexed ({new} new), {d} near-duplicates set aside")
    return index
