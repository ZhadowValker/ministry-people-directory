"""Cloud scan: run the pipeline against Google Drive with no PC involved.

    python -m pipeline cloud            (GitHub Actions runs this nightly and on demand)

1. Signs in to Drive as the ministry account with a refresh token (env, never in code).
2. Looks in "People Directory/Inbox" for new photos. Nothing new → stops.
3. Downloads only the small state files plus the new photos into a temp folder.
4. Runs the same steps as a local run (photos → faces → groups → flyer text → names → export).
5. Uploads the new face crops, web photos and updated JSON, then moves the photos to Inbox/Processed.
Logs print counts only — never names or file names — because logs of a public repo are public.

Environment: PD_CLIENT_ID, PD_CLIENT_SECRET, PD_REFRESH_TOKEN, optional PD_FOLDER_ID (else found by name),
PD_FOLDER_NAME (default "People Directory"), PD_FORCE=1 to rebuild exports even with an empty Inbox.
"""
import json
import mimetypes
import os
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

from . import config as config_mod
from . import s1_photos, s2_faces, s3_group, s4_text, s5_names, s6_export

API = "https://www.googleapis.com/drive/v3"
UP = "https://www.googleapis.com/upload/drive/v3"
FOLDER = "application/vnd.google-apps.folder"
STATE = ["photo_index.json", "faces.jsonl", "faces_done.json", "people.json", "ocr.jsonl",
         "aliases.json", "suggestions.json", "excluded_faces.json"]
OUTPUT = ["photo_index.json", "faces.jsonl", "faces_done.json", "people.json", "ocr.jsonl",
          "suggestions.json", "names_seen.json", "review_data.json"]
IMAGE_MIME = ("image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "image/gif", "image/bmp")


def quiet(msg: str):
    """Print pipeline progress without file names (public logs)."""
    m = msg.strip()
    if m.startswith("skip "):
        print("  skipped one unreadable photo")
    else:
        print(msg)


class Drive:
    def __init__(self, client_id, client_secret, refresh_token, opener=None):
        self.cid, self.secret, self.refresh = client_id, client_secret, refresh_token
        self.open = opener or urllib.request.urlopen
        self._tok, self._exp = None, 0

    # -- auth --------------------------------------------------------------
    def token(self):
        if self._tok and time.time() < self._exp:
            return self._tok
        body = urllib.parse.urlencode({"client_id": self.cid, "client_secret": self.secret,
                                       "refresh_token": self.refresh, "grant_type": "refresh_token"}).encode()
        try:
            with self.open(urllib.request.Request("https://oauth2.googleapis.com/token", data=body, method="POST")) as r:
                j = json.loads(r.read())
        except urllib.error.HTTPError as e:
            try:
                err = json.loads(e.read() or b"{}")
            except ValueError:
                err = {}
            raise RuntimeError(f"Google refused the scan's sign-in (HTTP {e.code}): {err.get('error', '?')} - {err.get('error_description', '')}. "
                               "Check PD_CLIENT_ID / PD_CLIENT_SECRET belong to the Scanner client and PD_REFRESH_TOKEN was made with it.") from None
        self._tok, self._exp = j["access_token"], time.time() + int(j.get("expires_in", 3600)) - 120
        return self._tok

    def req(self, method, url, data=None, headers=None, raw=False):
        h = {"Authorization": "Bearer " + self.token(), **(headers or {})}
        for attempt in range(4):
            try:
                with self.open(urllib.request.Request(url, data=data, headers=h, method=method)) as r:
                    b = r.read()
                    return b if raw else (json.loads(b) if b else {})
            except urllib.error.HTTPError as e:
                if e.code in (429, 500, 502, 503) and attempt < 3:
                    time.sleep(2 ** attempt)
                    continue
                raise RuntimeError(f"Drive {method} failed with HTTP {e.code}") from None

    # -- helpers -----------------------------------------------------------
    def list(self, q, fields="files(id,name,mimeType)"):
        out, page = [], ""
        while True:
            url = f"{API}/files?q={urllib.parse.quote(q)}&fields=nextPageToken,{fields}&pageSize=1000&supportsAllDrives=true&includeItemsFromAllDrives=true"
            j = self.req("GET", url + (f"&pageToken={page}" if page else ""))
            out += j.get("files", [])
            page = j.get("nextPageToken")
            if not page:
                return out

    def children(self, parent, folders=None):
        q = f"'{parent}' in parents and trashed=false"
        if folders is True:
            q += f" and mimeType='{FOLDER}'"
        elif folders is False:
            q += f" and mimeType!='{FOLDER}'"
        return self.list(q)

    def child(self, parent, name, folder=False):
        q = f"'{parent}' in parents and name='{name.replace(chr(39), chr(92) + chr(39))}' and trashed=false"
        q += f" and mimeType{'=' if folder else '!='}'{FOLDER}'"
        hits = self.list(q)
        return hits[0] if hits else None

    def ensure_folder(self, parent, name):
        f = self.child(parent, name, folder=True)
        if f:
            return f["id"]
        body = json.dumps({"name": name, "parents": [parent], "mimeType": FOLDER}).encode()
        return self.req("POST", f"{API}/files?fields=id&supportsAllDrives=true", body, {"Content-Type": "application/json"})["id"]

    def download(self, fid, path):
        Path(path).write_bytes(self.req("GET", f"{API}/files/{fid}?alt=media&supportsAllDrives=true", raw=True))

    def upload(self, parent, name, path, fid=None):
        data = Path(path).read_bytes()
        mime = mimetypes.guess_type(name)[0] or "application/octet-stream"
        if fid:
            return self.req("PATCH", f"{UP}/files/{fid}?uploadType=media&fields=id&supportsAllDrives=true", data, {"Content-Type": mime})["id"]
        b = uuid.uuid4().hex
        meta = json.dumps({"name": name, "parents": [parent]}).encode()
        body = (f"--{b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n".encode() + meta +
                f"\r\n--{b}\r\nContent-Type: {mime}\r\n\r\n".encode() + data + f"\r\n--{b}--".encode())
        return self.req("POST", f"{UP}/files?uploadType=multipart&fields=id&supportsAllDrives=true", body,
                        {"Content-Type": f"multipart/related; boundary={b}"})["id"]

    def move(self, fid, add, remove):
        self.req("PATCH", f"{API}/files/{fid}?addParents={add}&removeParents={remove}&fields=id&supportsAllDrives=true",
                 b"{}", {"Content-Type": "application/json"})


def find_root(drive):
    fid = os.environ.get("PD_FOLDER_ID")
    if fid:
        return fid
    name = os.environ.get("PD_FOLDER_NAME", "People Directory")
    hits = drive.list(f"name='{name}' and mimeType='{FOLDER}' and trashed=false and 'me' in owners")
    if not hits:
        raise SystemExit("The People Directory folder was not found in this Drive account.")
    return hits[0]["id"]


def run(drive=None, models_dir=None, log=quiet, workdir=None):
    drive = drive or Drive(os.environ["PD_CLIENT_ID"], os.environ["PD_CLIENT_SECRET"], os.environ["PD_REFRESH_TOKEN"])
    force = os.environ.get("PD_FORCE") == "1"
    root = find_root(drive)
    inbox = drive.ensure_folder(root, "Inbox")
    done_folder = drive.ensure_folder(inbox, "Processed")
    new = [f for f in drive.children(inbox, folders=False) if f.get("mimeType", "").startswith(IMAGE_MIME) or
           Path(f["name"]).suffix.lower() in {".jpg", ".jpeg", ".png", ".webp", ".heic", ".heif"}]
    log(f"inbox: {len(new)} new photo(s)")
    if not new and not force:
        log("nothing to do")
        return {"new": 0}

    tmp = Path(workdir or tempfile.mkdtemp(prefix="pd-"))
    data, inbox_dir = tmp / "data", tmp / "inbox"
    for d in (data, data / "faces", data / "photos", inbox_dir):
        d.mkdir(parents=True, exist_ok=True)

    ids = {}
    for name in STATE:
        f = drive.child(root, name)
        if f:
            ids[name] = f["id"]
            drive.download(f["id"], data / name)
    log(f"state: {len(ids)} file(s) downloaded")
    for f in new:
        target = inbox_dir / f["name"]
        if target.exists():
            target = inbox_dir / f"{f['id']}_{f['name']}"
        drive.download(f["id"], target)

    cfg = config_mod.Config(data_dir=str(data), photo_dirs=[str(inbox_dir)],
                            models_dir=str(models_dir or config_mod.REPO / "models"), tessdata_dir=os.environ.get("TESSDATA_PREFIX", ""))
    idx = s1_photos.run(cfg, log=log)
    s2_faces.run(cfg, idx, log=log)
    people = s3_group.run(cfg, idx, log=log)
    s4_text.run(cfg, idx, people, log=log)
    s5_names.run(cfg, idx, people, log=log)
    s6_export.run(cfg, people, log=log)

    faces_id = drive.ensure_folder(root, "faces")
    photos_id = drive.ensure_folder(root, "photos")
    n_faces = n_photos = 0
    for p in sorted((data / "faces").iterdir()):
        drive.upload(faces_id, p.name, p)
        n_faces += 1
    for p in sorted((data / "photos").iterdir()):
        drive.upload(photos_id, p.name, p)
        n_photos += 1
    for name in OUTPUT:
        if (data / name).exists():
            fid = ids.get(name) or (drive.child(root, name) or {}).get("id")
            drive.upload(root, name, data / name, fid)
    for f in new:
        drive.move(f["id"], done_folder, inbox)
    log(f"uploaded: {n_faces} face crop(s), {n_photos} photo(s); {len(new)} inbox photo(s) moved to Processed")
    return {"new": len(new), "faces": n_faces, "photos": n_photos}


def main():
    try:
        run()
    except SystemExit:
        raise
    except Exception as e:  # keep tracebacks (which can contain file names) out of public logs
        print(f"cloud scan failed: {e.__class__.__name__}: {e if isinstance(e, RuntimeError) else ''}")
        sys.exit(1)
