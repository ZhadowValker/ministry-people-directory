"""Step 6 · write review_data.json, the one file the review app loads.

{"generated", "files": [sha1...], "face_file": {face_id: file_index}, "persons": [{"id","faces","cover","sugg","flags"}]}
The app shows photos/<files[i]>.jpg and faces/<id>.jpg from the same Drive folder.
"""
import datetime as dt
from collections import Counter

from .store import read_json, read_jsonl, write_json


def build(people, faces_rows, sugg):
    used = {f for p in people for f in p["face_ids"]}
    files, fidx, face_file = [], {}, {}
    for r in faces_rows:
        if r["id"] not in used:
            continue
        if r["photo"] not in fidx:
            fidx[r["photo"]] = len(files)
            files.append(r["photo"])
        face_file[str(r["id"])] = fidx[r["photo"]]
    dup = Counter(s["full"] for s in sugg.values())
    persons = []
    for p in people:
        s = sugg.get(p["person"])
        flags = []
        if s:
            if dup[s["full"]] > 1:
                flags.append(f"same name on {dup[s['full']]} groups — only one is right")
            if s["confidence"] < 0.5:
                flags.append("low confidence")
        persons.append({"id": p["person"], "faces": p["face_ids"], "cover": p["cover"], "sugg": s, "flags": flags})
    return {"generated": dt.datetime.now().isoformat(timespec="seconds"), "files": files, "face_file": face_file, "persons": persons}


def run(cfg, people, log=print):
    data = build(people, read_jsonl(cfg.path("faces.jsonl")), read_json(cfg.path("suggestions.json"), {}))
    write_json(cfg.path("review_data.json"), data)
    log(f"export: review_data.json with {len(data['persons'])} people, {len(data['face_file'])} faces, {len(data['files'])} photos")
    return data
