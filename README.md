# Ministry People Directory

Finds the people in AGIM's ministry photos, groups each person's faces, suggests names from flyer text, and gives leaders a review app to confirm names and build a directory.

**This repository holds code only.** Every photo, face, name, phone number and testimony lives in the AGIM Google Drive, in a folder called `People Directory`. A guard in CI and in pre-commit refuses images, JSON data, CSV and spreadsheets, so data can't be committed by accident.

```
GitHub (this repo) ── pipeline code ──▶ your PC ──writes──▶ Google Drive "People Directory"
        └── web/ ──GitHub Pages──▶ browser ──Google sign-in──▶ reads / saves the same Drive folder
```

## Parts

| Folder | What it is |
|---|---|
| `pipeline/` | Python steps: index photos and set aside duplicates → find faces (YuNet) and fingerprints (SFace) → group into people → read flyer text (Tesseract, English + Telugu) → suggest names → write `review_data.json` |
| `web/` | The review app (quick-name mode, drag to merge, split, undo, lightbox, Directory sheet). Static, served by GitHub Pages; all data comes from Drive after sign-in |
| `scripts/guard_no_data.py` | Fails on anything that looks like people's data |

## The Drive folder

Everything below is created by the pipeline or the app inside `People Directory/`:

| File | Written by | Purpose |
|---|---|---|
| `photos/<sha1>.jpg` | pipeline | web-size copy of each source photo (originals are never touched) |
| `faces/<id>.jpg`, `faces.jsonl` | pipeline | face crops and fingerprints; ids only ever grow |
| `photo_index.json`, `faces_done.json` | pipeline | lets re-runs process only new photos |
| `people.json` | pipeline | groups of faces; person ids stay stable across runs |
| `ocr.jsonl`, `names_seen.json` | pipeline | text read from flyers, every "Title Name" found |
| `aliases.json` | **you** | names to look for on flyers: `{"title": "Dr.", "name": "…", "match": "regex"}` |
| `suggestions.json` | pipeline | flyer-based name hints (never auto-confirmed) |
| `review_data.json` | pipeline | the one file the app loads |
| `review.json` + `review-backup-YYYY-MM-DD.json` | app | everyone's naming work, merges, hidden, confirmed |
| `Directory` (Google Sheet) | app | one row per named person |

Machine output and human decisions are separate files, so re-running the pipeline never loses anyone's naming work.

## Setup

### 1. Google Drive for desktop (your PC)
Install [Google Drive for desktop](https://www.google.com/drive/download/), sign in with the **AGIM ministry Google account**, and create the folder `My Drive/People Directory`. Share that folder with the leaders who will review (Viewer is enough to use the app; the app writes only files it created).

### 2. Pipeline (your PC, Python 3.11+)
```
git clone https://github.com/ZhadowValker/ministry-people-directory
cd ministry-people-directory
python -m venv .venv && .venv\Scripts\activate
pip install -r requirements.txt
copy config.example.json config.json      (then edit the two paths)
python -m pipeline models                  (downloads the two face models, ~40 MB)
```
For flyer text, install [Tesseract for Windows](https://github.com/UB-Mannheim/tesseract/wiki) and add `tel.traineddata` from [tessdata_fast](https://github.com/tesseract-ocr/tessdata_fast) to its `tessdata` folder (or point `tessdata_dir` in config.json at a folder holding `eng` and `tel`).

First time only, bring over the earlier local run (keeps all face and person ids):
```
python -m pipeline migrate --old "C:/Users/<you>/Downloads/canva pics"
```
After that, whenever new photos are added:
```
python -m pipeline run        (add --skip-text if Tesseract isn't installed)
python -m pipeline status
```

### 3. Google sign-in for the web app (one time, ~10 minutes)
1. [console.cloud.google.com](https://console.cloud.google.com) → new project **AGIM People**.
2. APIs & Services → Library → enable **Google Drive API** and **Google Sheets API**.
3. OAuth consent screen → External → app name "AGIM People Review" → **Testing** → add each leader's Gmail under *Test users*. (Testing mode needs no Google review for up to 100 users; test users see an "unverified app" notice once.)
4. Credentials → Create credentials → OAuth client ID → **Web application** → Authorised JavaScript origins: `https://zhadowvalker.github.io`.
5. Put the client id in `web/config.js` → `clientId: '…apps.googleusercontent.com'` and push.

Scopes asked: `drive.readonly` for everyone; admins additionally grant `drive` so they can save `review.json`, backups and the Directory sheet in the shared folder (including files another admin created).

### 4. GitHub Pages
Settings → Pages → Source: **GitHub Actions**. Pushing to `main` deploys `web/` to `https://zhadowvalker.github.io/ministry-people-directory/`. The site itself contains no data; nothing appears until a test user signs in.

## Roles: admin and user
Roles come from how the `People Directory` Drive folder is shared — nothing is listed in this repo:

| Role | Drive sharing | Can do |
|---|---|---|
| **Admin** | Editor | name, merge, split, hide, confirm, import, export, write the Directory sheet |
| **User** | Viewer | search and browse people, see their faces and photos; no editing, saving or export |

Admins also enter the shared **admin password**, then see one extra Google prompt so the app may save to the shared folder. Only a PBKDF2 hash of the password is in `web/config.js`; change it with `python scripts/admin_password.py` and paste the printed line over `adminPassword`. Because the code is public, the password is an extra lock — Drive Editor access is what really grants admin. Drive itself rejects writes from Viewers, so the read-only mode can't be bypassed by editing the page. Every person who signs in must also be a *test user* of the Google Cloud project while it is in Testing mode.

## Using the app
**Install it:** it's a PWA. Android Chrome → ⋮ → *Install app*; iPhone Safari → Share → *Add to Home Screen*. Only the app's own files are cached (`web/sw.js`); Google sign-in, Drive and Sheets calls are never cached.

**Sections:** *Directory* (everyone named, A–Z, by branch), *Review* (admins: every face group), *Help*. Links work per person, e.g. `…/#directory/Person_016`, and the phone's back button closes panels. On phones the sections sit in a bottom tab bar, with Quick name, Add and More; long-press a card to select it.

Open the Pages link → Sign in with Google → the app finds `People Directory`, loads people, and fetches face images with your sign-in (no public links).
- **⚡ Quick name** (Q): one person at a time, Enter to save and go to the next, Ctrl+Enter to also confirm.
- Drag a card onto another to merge; select faces in a person to split; Ctrl+Z undoes.
- Changes save to Drive automatically after a couple of seconds (or Ctrl+S). If someone else saved in between, the app merges both by person (most recent edit wins) and tells you.
- **Directory sheet** writes every named, non-hidden person to the `Directory` Google Sheet in the folder.
- **＋ Add person** (admins): choose or drop a photo, click the face to frame it, type title, name, role and branch. The face and photo are saved into the Drive folder (`faces/`, `photos/`) and the person is listed under `manual` in `review.json`, so pipeline re-runs never remove them.
- **Import** loads a `people_review.json` saved from the old local page, so earlier naming work carries over.

## Cloud scan (no PC needed)
New photos go into **`People Directory/Inbox`** in Drive — from the Drive app on a phone or any browser. GitHub Actions (`scan.yml`) runs every night at 02:00 India time, or on demand (**Actions → scan → Run workflow**). It runs only after `ci` passes, downloads just the new photos and the small state files, runs the same pipeline steps, uploads new face crops / photos / JSON back to Drive, and moves the photos to `Inbox/Processed`. Its logs show counts only.

CI/CD at a glance: **ci** (data guard + tests) on every push and PR → **pages** deploys `web/` only after ci passes → **scan** runs nightly/on demand only after ci passes.

**One-time setup (do these yourself — they involve secrets):**
1. Google Cloud console, project *AGIM People* → Google Auth Platform → **Audience → Publish app** (status *In production*, unverified is fine for under 100 users). In Testing mode Google expires the scan's token every 7 days.
2. **Clients → Create client → Web application**, name *Scanner*, Authorized redirect URI `https://developers.google.com/oauthplayground` → Create. Copy the **Client ID** and **Client secret** (the secret is shown only once).
3. Open [OAuth 2.0 Playground](https://developers.google.com/oauthplayground) → ⚙ → tick *Use your own OAuth credentials* → paste both. In Step 1 type the scope `https://www.googleapis.com/auth/drive` → **Authorize APIs** → sign in with the **AGIM ministry account** that owns the folder → allow (on the "unverified" screen: Advanced → continue). Step 2 → **Exchange authorization code for tokens** → copy the **Refresh token**.
4. GitHub → this repo → Settings → Secrets and variables → Actions → **New repository secret**: `PD_CLIENT_ID`, `PD_CLIENT_SECRET`, `PD_REFRESH_TOKEN`. Optional **variable** `PD_FOLDER_ID` = the id at the end of the folder's Drive URL.
5. Actions → **scan** → Run workflow. Until the secrets exist, the job just says "skipping".

GitHub pauses scheduled workflows in a repo with no activity for 60 days; re-enable with one click on the Actions page.

## Privacy rules
- Nothing in this repo, ever: the guard runs in CI (`ci.yml`, `pages.yml`) and locally (`pip install pre-commit && pre-commit install`).
- No "anyone with the link" sharing on the Drive folder.
- Children and crowd faces: mark **Hide**. To remove someone completely, add their face ids to `excluded_faces.json` in Drive and re-run the pipeline.
- Phone, address and testimony come only from the person themselves (details form, next phase) — never from flyers or the web.

## Development
```
pip install -r requirements-dev.txt
python -m pytest -q pipeline/tests      (synthetic data only)
python scripts/guard_no_data.py
```
