"""Step 2 · find faces (YuNet) and their fingerprints (SFace).

faces/<id:05d>.jpg  aligned 112×112 crop
faces.jsonl         {"id", "photo": sha1, "box": [x,y,w,h] at detect scale, "score", "emb": [128 floats]}
Face ids only ever grow, so names and merges saved in review.json keep pointing at the same faces.
"""
from pathlib import Path

from .store import append_jsonl, read_json, read_jsonl

YUNET = "face_detection_yunet_2023mar.onnx"
SFACE = "face_recognition_sface_2021dec.onnx"
MODEL_URLS = {
    YUNET: "https://github.com/opencv/opencv_zoo/raw/main/models/face_detection_yunet/" + YUNET,
    SFACE: "https://github.com/opencv/opencv_zoo/raw/main/models/face_recognition_sface/" + SFACE,
}


def models(cfg):
    import cv2
    d = Path(cfg.models_dir)
    for name in (YUNET, SFACE):
        if not (d / name).exists():
            raise SystemExit(f"Missing model {d / name}. Run: python -m pipeline models")
    det = cv2.FaceDetectorYN.create(str(d / YUNET), "", (320, 320), cfg.detect_score, 0.3, 5000)
    rec = cv2.FaceRecognizerSF.create(str(d / SFACE), "")
    return det, rec


def download_models(cfg, log=print):
    import urllib.request
    d = Path(cfg.models_dir)
    d.mkdir(parents=True, exist_ok=True)
    for name, url in MODEL_URLS.items():
        if (d / name).exists():
            continue
        log(f"downloading {name}")
        urllib.request.urlretrieve(url, d / name)


def detect(img_rgb, det, rec, cfg):
    """Yield (box, score, crop_bgr, unit_embedding) for each usable face."""
    import cv2
    import numpy as np
    img = img_rgb.copy()
    img.thumbnail((cfg.detect_max_side, cfg.detect_max_side))
    a = cv2.cvtColor(np.array(img), cv2.COLOR_RGB2BGR)
    h, w = a.shape[:2]
    det.setInputSize((w, h))
    _, faces = det.detect(a)
    for x in [] if faces is None else faces:
        if min(x[2], x[3]) < cfg.min_face_px:
            continue
        crop = rec.alignCrop(a, x)
        e = rec.feature(crop).flatten()
        e = e / (np.linalg.norm(e) or 1)
        yield [int(v) for v in x[:4]], float(x[14]), crop, e


def run(cfg, index, log=print):
    import cv2
    rows = read_jsonl(cfg.path("faces.jsonl"))
    done = set(read_json(cfg.path("faces_done.json"), []))
    next_id = max((r["id"] for r in rows), default=-1) + 1
    det, rec = models(cfg)
    fdir = cfg.path("faces")
    fdir.mkdir(parents=True, exist_ok=True)
    photos = cfg.path("photos")
    todo = [sha for sha, m in index.items() if not m["dupe_of"] and sha not in done]
    added = 0
    from .store import open_image, write_json
    for n, sha in enumerate(todo, 1):
        new = []
        try:
            img = open_image(photos / f"{sha}.jpg")
            for box, score, crop, e in detect(img, det, rec, cfg):
                cv2.imwrite(str(fdir / f"{next_id:05d}.jpg"), crop)
                new.append({"id": next_id, "photo": sha, "box": box, "score": round(score, 4), "emb": [round(float(v), 5) for v in e]})
                next_id += 1
        except Exception as ex:
            log(f"  skip {index[sha]['src']}: {ex.__class__.__name__}")
        append_jsonl(cfg.path("faces.jsonl"), new)
        added += len(new)
        done.add(sha)
        if n % 50 == 0 or n == len(todo):
            write_json(cfg.path("faces_done.json"), sorted(done))
            log(f"  faces: {n}/{len(todo)} photos, +{added} faces")
    write_json(cfg.path("faces_done.json"), sorted(done))
    log(f"faces: {added} new from {len(todo)} photos ({next_id} total)")
