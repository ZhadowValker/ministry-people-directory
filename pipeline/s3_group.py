"""Step 3 · group faces into people.

Greedy centroid clustering (best-quality faces first), then merge groups whose centres are close.
Person ids are kept stable across runs: each new group takes the id of the old group it shares the
most faces with, so names in review.json survive a re-run.

people.json  [{"person", "face_ids", "cover", "photos": [sha1...]}]
"""
from .store import read_json, read_jsonl, write_json


def cluster(emb, quality, join=0.52, merge=0.62):
    """emb: (n,d) unit vectors. Returns list of index lists."""
    import numpy as np
    order = sorted(range(len(emb)), key=lambda i: -quality[i])
    cents, groups = [], []
    for i in order:
        if cents:
            sims = np.asarray(cents) @ emb[i]
            j = int(sims.argmax())
            if sims[j] >= join:
                groups[j].append(i)
                c = emb[groups[j]].mean(0)
                cents[j] = c / np.linalg.norm(c)
                continue
        cents.append(emb[i].copy())
        groups.append([i])
    while len(cents) > 1:
        C = np.asarray(cents)
        M = C @ C.T
        np.fill_diagonal(M, -1)
        a, b = np.unravel_index(M.argmax(), M.shape)
        if M[a, b] < merge:
            break
        groups[a] += groups[b]
        c = emb[groups[a]].mean(0)
        cents[a] = c / np.linalg.norm(c)
        del groups[b], cents[b]
    return groups


def stable_ids(new_groups, old_people):
    """new_groups: list of face-id lists. Returns ids aligned with new_groups."""
    old = {p["person"]: set(p["face_ids"]) for p in old_people}
    nums = [int(k.split("_")[1]) for k in old if k.split("_")[-1].isdigit()]
    nxt = max(nums, default=0) + 1
    pairs = sorted(((len(set(g) & fs), gi, pid) for gi, g in enumerate(new_groups) for pid, fs in old.items() if set(g) & fs), reverse=True)
    ids, used = [None] * len(new_groups), set()
    for _, gi, pid in pairs:
        if ids[gi] is None and pid not in used:
            ids[gi], _ = pid, used.add(pid)
    for gi in range(len(new_groups)):
        if ids[gi] is None:
            ids[gi] = f"Person_{nxt:03d}"
            nxt += 1
    return ids


def run(cfg, index, log=print):
    import numpy as np
    rows = [r for r in read_jsonl(cfg.path("faces.jsonl")) if not index.get(r["photo"], {}).get("dupe_of")]
    excluded = set(read_json(cfg.path("excluded_faces.json"), []))
    rows = [r for r in rows if r["id"] not in excluded]
    if not rows:
        log("group: no faces yet")
        return []
    emb = np.asarray([r["emb"] for r in rows], dtype=np.float32)
    q = [r["score"] * min(r["box"][2], r["box"][3]) for r in rows]
    groups = cluster(emb, q, cfg.join_threshold, cfg.merge_threshold)
    gfaces = [[rows[i]["id"] for i in g] for g in groups]
    old = read_json(cfg.path("people.json"), [])
    ids = stable_ids(gfaces, old)
    out = []
    for pid, g in zip(ids, groups):
        photos = sorted({rows[i]["photo"] for i in g})
        if len(photos) < 2:
            continue  # seen once: crowd or passer-by, not foldered
        best = max(g, key=lambda i: q[i])
        out.append({"person": pid, "face_ids": sorted(rows[i]["id"] for i in g), "cover": rows[best]["id"], "photos": photos})
    out.sort(key=lambda p: -len(p["photos"]))
    write_json(cfg.path("people.json"), out)
    log(f"group: {len(out)} people seen in 2+ photos, {sum(1 for g in groups if len({rows[i]['photo'] for i in g}) < 2)} one-off faces")
    return out
