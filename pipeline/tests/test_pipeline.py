"""Unit tests on synthetic data only: no real photos or names ever go in this repo."""
import numpy as np
from PIL import Image, ImageDraw

from pipeline import s1_photos, s3_group, s4_text, s5_names, s6_export


def _img(seed, size=(200, 150)):
    rng = np.random.default_rng(seed)
    return Image.fromarray((rng.random((size[1], size[0], 3)) * 255).astype("uint8"))


def _meta(img, src):
    return {"src": src, "w": img.width, "h": img.height, "dh": s1_photos.dhash(img, "h"), "vh": s1_photos.dhash(img, "v"), "dupe_of": None}


def test_near_duplicates_keep_the_largest_copy():
    a = _img(1, (400, 300))
    small = a.resize((200, 150))
    other = _img(2, (400, 300))
    idx = {"big": _meta(a, "photo.jpg"), "small": _meta(small, "photo (1).jpg"), "other": _meta(other, "x.jpg")}
    assert s1_photos.find_dupes(idx, 4) == {"small": "big"}


def test_different_aspect_is_not_a_duplicate():
    a = _img(3, (400, 300))
    crop = a.crop((0, 0, 300, 300))
    idx = {"a": _meta(a, "a.jpg"), "b": _meta(crop, "b.jpg")}
    assert s1_photos.find_dupes(idx, 4) == {}


def _people_emb(n_people=3, per=4, seed=0):
    rng = np.random.default_rng(seed)
    centres = rng.normal(size=(n_people, 128))
    emb, truth = [], []
    for p in range(n_people):
        for _ in range(per):
            v = centres[p] + rng.normal(scale=0.15, size=128)
            emb.append(v / np.linalg.norm(v))
            truth.append(p)
    return np.asarray(emb, dtype=np.float32), truth


def test_cluster_separates_people():
    emb, truth = _people_emb()
    groups = s3_group.cluster(emb, [1.0] * len(emb))
    assert len(groups) == 3
    for g in groups:
        assert len({truth[i] for i in g}) == 1


def test_person_ids_survive_a_rerun():
    old = [{"person": "Person_007", "face_ids": [1, 2, 3]}, {"person": "Person_002", "face_ids": [4, 5]}]
    new = [[4, 5, 9], [1, 2, 3, 10], [20, 21]]
    assert s3_group.stable_ids(new, old) == ["Person_002", "Person_007", "Person_008"]


def test_tesseract_tsv_becomes_lines():
    tsv = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n"
    tsv += "5\t1\t1\t1\t1\t1\t10\t20\t40\t10\t91\tDR\n5\t1\t1\t1\t1\t2\t55\t20\t60\t10\t88\tMANJU\n5\t1\t1\t1\t1\t3\t120\t20\t30\t10\t12\tnoise\n"
    assert s4_text.parse_tsv(tsv, 40) == [{"text": "DR MANJU", "box": [10, 20, 115, 30]}]


def test_name_goes_to_the_nearest_face():
    people = [{"person": "Person_001", "face_ids": [1], "photos": ["p"]}, {"person": "Person_002", "face_ids": [2], "photos": ["p"]}]
    faces = [{"id": 1, "photo": "p", "box": [0, 0, 100, 100]}, {"id": 2, "photo": "p", "box": [800, 0, 100, 100]}]
    ocr = [{"photo": "p", "lines": [{"text": "Speaker", "box": [800, 100, 900, 120]}, {"text": "SIS TEST PERSON", "box": [800, 125, 900, 145]}]}]
    aliases = [{"title": "Sis.", "name": "Test Person", "match": "test person"}]
    out, seen = s5_names.suggest(people, faces, ocr, aliases)
    assert list(out) == ["Person_002"]
    assert out["Person_002"]["full"] == "Sis. Test Person"
    assert "Speaker" in out["Person_002"]["roles"]
    assert seen["Sis Test Person"] == 1


def test_export_maps_faces_to_photos_and_flags_duplicate_names():
    people = [{"person": "Person_001", "face_ids": [1, 2], "cover": 1, "photos": ["a", "b"]},
              {"person": "Person_002", "face_ids": [3], "cover": 3, "photos": ["b"]}]
    faces = [{"id": 1, "photo": "a"}, {"id": 2, "photo": "b"}, {"id": 3, "photo": "b"}, {"id": 4, "photo": "c"}]
    s = {"full": "Pastor X", "confidence": 0.9}
    data = s6_export.build(people, faces, {"Person_001": s, "Person_002": s})
    assert data["files"] == ["a", "b"]
    assert data["face_file"] == {"1": 0, "2": 1, "3": 1}
    assert data["persons"][0]["flags"] == ["same name on 2 groups — only one is right"]


def test_dhash_is_stable_under_resize():
    img = Image.new("RGB", (300, 200), "white")
    ImageDraw.Draw(img).rectangle((50, 50, 150, 150), fill="black")
    assert s1_photos.bitdist(s1_photos.dhash(img), s1_photos.dhash(img.resize((150, 100)))) <= 2
