"""python -m pipeline <command>

  run        all steps; only new photos are processed
  status     what is in the data folder
  models     download the two face models into models/
  migrate    one-off import of the first local run  (--old "<canva pics folder>")
  cloud      scan the Drive Inbox (used by GitHub Actions; needs PD_* secrets)
"""
import argparse
import sys
import time

from . import config, s1_photos, s2_faces, s3_group, s4_text, s5_names, s6_export
from .store import read_json, read_jsonl


def main(argv=None):
    ap = argparse.ArgumentParser(prog="python -m pipeline", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("command", choices=["run", "status", "models", "migrate", "cloud"])
    ap.add_argument("--config", help="path to config.json (default: repo root)")
    ap.add_argument("--old", help="for migrate: the local 'canva pics' folder")
    ap.add_argument("--skip-text", action="store_true", help="run: skip OCR (step 4)")
    a = ap.parse_args(argv)
    if a.command == "cloud":
        from . import cloud
        return cloud.main()
    cfg = config.load(a.config)
    t0 = time.time()
    if a.command == "models":
        s2_faces.download_models(cfg)
    elif a.command == "migrate":
        if not a.old:
            ap.error("migrate needs --old")
        from . import migrate
        migrate.run(cfg, a.old)
        people = read_json(cfg.path("people.json"), [])
        s6_export.run(cfg, people)
    elif a.command == "status":
        idx = read_json(cfg.path("photo_index.json"), {})
        people = read_json(cfg.path("people.json"), [])
        print(f"data folder : {cfg.data}")
        print(f"photos      : {len(idx)} ({sum(1 for m in idx.values() if m['dupe_of'])} duplicates)")
        print(f"faces       : {len(read_jsonl(cfg.path('faces.jsonl')))}")
        print(f"people      : {len(people)}")
        print(f"suggestions : {len(read_json(cfg.path('suggestions.json'), {}))}")
        print(f"review saved: {'yes' if cfg.path('review.json').exists() else 'not yet'}")
    else:
        idx = s1_photos.run(cfg)
        s2_faces.run(cfg, idx)
        people = s3_group.run(cfg, idx)
        if not a.skip_text:
            s4_text.run(cfg, idx, people)
        s5_names.run(cfg, idx, people)
        s6_export.run(cfg, people)
    print(f"done in {time.time() - t0:.0f}s")


if __name__ == "__main__":
    sys.exit(main())
