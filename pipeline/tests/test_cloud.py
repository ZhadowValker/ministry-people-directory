"""Cloud scan against a fake Drive (synthetic images only)."""
import io
import json

from PIL import Image

from pipeline import cloud, s2_faces, s4_text


def _jpeg(color):
    b = io.BytesIO()
    Image.new("RGB", (300, 200), color).save(b, "JPEG")
    return b.getvalue()


class FakeDrive:
    def __init__(self):
        self.files = {}  # id -> dict(name, parent, mime, data)
        self.n = 0
        self.add("root", None, "People Directory", cloud.FOLDER)

    def add(self, fid, parent, name, mime, data=b""):
        self.files[fid] = {"id": fid, "parent": parent, "name": name, "mimeType": mime, "data": data}
        return fid

    def _new(self, parent, name, mime, data=b""):
        self.n += 1
        return self.add(f"id{self.n}", parent, name, mime, data)

    def children(self, parent, folders=None):
        out = [f for f in self.files.values() if f["parent"] == parent]
        if folders is True:
            out = [f for f in out if f["mimeType"] == cloud.FOLDER]
        if folders is False:
            out = [f for f in out if f["mimeType"] != cloud.FOLDER]
        return out

    def child(self, parent, name, folder=False):
        for f in self.children(parent, folders=folder):
            if f["name"] == name:
                return f
        return None

    def ensure_folder(self, parent, name):
        f = self.child(parent, name, folder=True)
        return f["id"] if f else self._new(parent, name, cloud.FOLDER)

    def download(self, fid, path):
        open(path, "wb").write(self.files[fid]["data"])

    def upload(self, parent, name, path, fid=None):
        data = open(path, "rb").read()
        if fid:
            self.files[fid]["data"] = data
            return fid
        return self._new(parent, name, "application/octet-stream", data)

    def move(self, fid, add, remove):
        assert self.files[fid]["parent"] == remove
        self.files[fid]["parent"] = add

    def list(self, q, fields=None):
        return [self.files["root"]]


def test_cloud_scan_moves_inbox_and_uploads_outputs(tmp_path, monkeypatch):
    d = FakeDrive()
    inbox = d.ensure_folder("root", "Inbox")
    d.add("p1", inbox, "Sis Test.jpg", "image/jpeg", _jpeg("red"))
    d.add("p2", inbox, "copy of Sis Test (1).jpg", "image/jpeg", _jpeg("red"))  # exact duplicate
    d.add("pd", "root", "aliases.json", "application/json", b"[]")
    # no face models in CI: pretend one face per photo
    def fake_faces(cfg, index, log=print):
        rows = [{"id": i, "photo": sha, "box": [10, 10, 50, 50], "score": 0.9, "emb": [1.0] + [0.0] * 127}
                for i, sha in enumerate(s for s, m in index.items() if not m["dupe_of"])]
        with open(cfg.path("faces.jsonl"), "w") as f:
            f.write("".join(json.dumps(r) + "\n" for r in rows))
        for r in rows:
            cfg.path("faces", f"{r['id']:05d}.jpg").write_bytes(_jpeg("blue"))
    monkeypatch.setattr(s2_faces, "run", fake_faces)
    monkeypatch.setattr(s4_text, "run", lambda *a, **k: None)
    monkeypatch.setenv("PD_FOLDER_ID", "root")
    logs = []
    out = cloud.run(drive=d, log=logs.append, workdir=tmp_path)

    assert out["new"] == 2
    processed = d.child(inbox, "Processed", folder=True)["id"]
    assert {f["id"] for f in d.children(processed)} == {"p1", "p2"}
    assert not d.children(inbox, folders=False)
    names = {f["name"] for f in d.children("root", folders=False)}
    assert {"photo_index.json", "faces.jsonl", "people.json", "review_data.json", "suggestions.json"} <= names
    assert d.child("root", "aliases.json")["id"] == "pd"           # untouched input, not duplicated
    assert len(d.children(d.child("root", "photos", folder=True)["id"])) == 1   # duplicate set aside
    assert len(d.children(d.child("root", "faces", folder=True)["id"])) == 1
    assert not any("Sis Test" in m for m in logs)                    # no file names in public logs


def test_cloud_scan_stops_when_inbox_empty(tmp_path, monkeypatch):
    d = FakeDrive()
    monkeypatch.setenv("PD_FOLDER_ID", "root")
    monkeypatch.delenv("PD_FORCE", raising=False)
    assert cloud.run(drive=d, log=lambda m: None, workdir=tmp_path) == {"new": 0}


def test_quiet_log_hides_file_names(capsys):
    cloud.quiet("  skip Pastor Someone.jpg: OSError")
    cloud.quiet("faces: 3 new")
    out = capsys.readouterr().out
    assert "Pastor" not in out and "faces: 3 new" in out


def test_token_refresh_and_multipart_upload(tmp_path):
    calls = []

    class R:
        def __init__(self, b): self.b = b
        def read(self): return self.b
        def __enter__(self): return self
        def __exit__(self, *a): return False

    def opener(req):
        calls.append(req)
        if "oauth2" in req.full_url:
            return R(b'{"access_token":"t1","expires_in":3600}')
        return R(b'{"id":"new1"}')

    f = tmp_path / "a.json"
    f.write_text("{}")
    d = cloud.Drive("cid", "sec", "ref", opener=opener)
    assert d.upload("parent", "a.json", f) == "new1"
    assert d.upload("parent", "a.json", f, fid="x") == "new1"
    assert sum("oauth2" in c.full_url for c in calls) == 1          # token reused
    assert calls[1].get_header("Authorization") == "Bearer t1"
    assert b'"parents": ["parent"]' in calls[1].data and calls[2].get_method() == "PATCH"
