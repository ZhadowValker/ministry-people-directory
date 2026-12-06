"""Settings. Paths come from config.json (never committed); everything else has a default here."""
import json
import os
from dataclasses import dataclass, field, fields
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent


@dataclass
class Config:
    # Google Drive folder synced by Google Drive for desktop, e.g. "G:/My Drive/People Directory"
    data_dir: str = ""
    # Folders of source photos (also inside Drive), e.g. ["G:/My Drive/canva pics"]
    photo_dirs: list = field(default_factory=list)
    models_dir: str = str(REPO / "models")
    tessdata_dir: str = ""          # folder holding eng.traineddata + tel.traineddata ("" = system default)
    # face detection
    detect_max_side: int = 2048
    detect_score: float = 0.75
    min_face_px: int = 28
    # grouping (cosine similarity of SFace embeddings)
    join_threshold: float = 0.52
    merge_threshold: float = 0.62
    # duplicate photos (dHash / vHash bit distance)
    dupe_bits: int = 4
    # OCR
    ocr_langs: str = "eng+tel"
    ocr_min_conf: int = 40

    @property
    def data(self) -> Path:
        if not self.data_dir:
            raise SystemExit("Set data_dir in config.json (the synced Google Drive 'People Directory' folder).")
        return Path(self.data_dir)

    def path(self, *parts) -> Path:
        return self.data.joinpath(*parts)


def load(path: str | os.PathLike | None = None) -> Config:
    p = Path(path or os.environ.get("PEOPLE_CONFIG") or REPO / "config.json")
    raw = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {}
    known = {f.name for f in fields(Config)}
    unknown = set(raw) - known
    if unknown:
        raise SystemExit(f"Unknown keys in {p}: {', '.join(sorted(unknown))}")
    return Config(**raw)
