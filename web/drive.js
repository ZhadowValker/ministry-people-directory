/* Google sign-in + Drive storage for the review app.
   Reads:  review_data.json, review.json, faces/*.jpg, photos/*.jpg  in the "People Directory" folder.
   Writes: review.json (+ a dated backup per day) and the Directory spreadsheet. Nothing else.
   Roles come from Drive sharing: folder Viewer = user (read-only, scope drive.readonly);
   folder Editor = admin (adds scope drive, so saves work on files other admins created). Drive enforces it. */
'use strict';
const PD = (() => {
  const C = window.PD_CONFIG || {};
  const READ = 'https://www.googleapis.com/auth/drive.readonly';
  const WRITE = 'https://www.googleapis.com/auth/drive';  // asked only from admins (folder Editors), on their click
  const API = 'https://www.googleapis.com/drive/v3';
  const UP = 'https://www.googleapis.com/upload/drive/v3';
  let token = null, tokenExp = 0, client = null, pending = null, scope = READ, granted = '', writable = false;
  let folder = null, ids = { faces: new Map(), photos: new Map() }, review = { id: null, version: null };
  const blobs = new Map(), waiting = new Map(), subIds = {};
  const GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
  const status = (t) => { const el = document.getElementById('pdStatus'); if (el) el.textContent = t; };

  /* ---------- auth ---------- */
  function initAuth() {
    if (!C.clientId) throw new Error('No Google client id set in web/config.js');
    client = google.accounts.oauth2.initTokenClient({
      client_id: C.clientId, scope: READ,
      callback: (r) => {
        if (r.error) { pending?.reject(new Error(r.error)); pending = null; return; }
        token = r.access_token; tokenExp = Date.now() + (r.expires_in - 60) * 1000; granted = r.scope || '';
        try { sessionStorage.setItem('pd.hint', '1'); } catch (_) {}
        pending?.resolve(token); pending = null;
      },
    });
  }
  function getToken(interactive) {
    if (token && Date.now() < tokenExp) return Promise.resolve(token);
    return new Promise((resolve, reject) => {
      pending = { resolve, reject };
      client.requestAccessToken({ prompt: interactive ? 'select_account' : '', scope });
    });
  }
  async function api(url, opt = {}, retry = true) {
    const t = await getToken(false);
    const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + t } });
    if (r.status === 401 && retry) { token = null; return api(url, opt, false); }
    if (!r.ok) throw new Error(`Drive ${r.status}: ${(await r.text()).slice(0, 200)}`);
    return r;
  }
  const q = (s) => encodeURIComponent(s);

  /* ---------- folder + listing ---------- */
  async function list(query, fields = 'files(id,name,mimeType,version,modifiedTime)') {
    let out = [], page = '';
    do {
      const r = await api(`${API}/files?q=${q(query)}&fields=nextPageToken,${fields}&pageSize=1000&includeItemsFromAllDrives=true&supportsAllDrives=true${page ? '&pageToken=' + page : ''}`);
      const j = await r.json(); out = out.concat(j.files || []); page = j.nextPageToken || '';
    } while (page);
    return out;
  }
  async function findFolder() {
    const saved = (() => { try { return localStorage.getItem('pd.folder'); } catch (_) { return null; } })();
    const id = C.folderId || saved;
    if (id) { const r = await api(`${API}/files/${id}?fields=id,name&supportsAllDrives=true`); return r.json(); }
    const hits = await list(`name='${(C.folderName || 'People Directory').replace(/'/g, "\\'")}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    if (!hits.length) throw new Error(`No folder named "${C.folderName || 'People Directory'}" is shared with this Google account.`);
    return hits[0];
  }
  async function indexSub(name) {
    const sub = await list(`'${folder.id}' in parents and name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    const m = new Map();
    if (!sub.length) return m;
    subIds[name] = sub[0].id;
    for (const f of await list(`'${sub[0].id}' in parents and trashed=false`, 'files(id,name)')) m.set(f.name, f.id);
    return m;
  }
  async function fileIn(name) {
    const r = await list(`'${folder.id}' in parents and name='${name}' and trashed=false`);
    return r[0] || null;
  }
  const getJSON = async (id) => (await api(`${API}/files/${id}?alt=media&supportsAllDrives=true`)).json();

  /* ---------- images: <img src> gets a placeholder tagged #f:/#p:, hydrated when visible ---------- */
  function src(kind, name) {
    const key = kind + ':' + name;
    return blobs.get(key) || GIF + '#' + key;
  }
  let active = 0; const queue = [];
  function pump() {
    while (active < 6 && queue.length) {
      const key = queue.shift(); active++;
      const [kind, name] = key.split(':');
      const id = (kind === 'f' ? ids.faces : ids.photos).get(name);
      (id ? api(`${API}/files/${id}?alt=media&supportsAllDrives=true`).then((r) => r.blob()) : Promise.reject(new Error('missing ' + name)))
        .then((b) => { const u = URL.createObjectURL(b); blobs.set(key, u); for (const img of waiting.get(key) || []) img.src = u; })
        .catch(() => { for (const img of waiting.get(key) || []) img.classList.add('missing'); })
        .finally(() => { waiting.delete(key); active--; pump(); });
    }
  }
  function want(img) {
    const m = /#([fp]:.+)$/.exec(img.getAttribute('src') || ''); if (!m) return;
    const key = m[1];
    if (blobs.has(key)) { img.src = blobs.get(key); return; }
    if (!waiting.has(key)) { waiting.set(key, new Set()); queue.push(key); pump(); }
    waiting.get(key).add(img);
  }
  const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) { io.unobserve(e.target); want(e.target); } }, { rootMargin: '400px' });
  function watch(root) {
    const scan = (el) => { if (el.tagName === 'IMG') io.observe(el); el.querySelectorAll?.('img[src*="#f:"],img[src*="#p:"]').forEach((i) => io.observe(i)); };
    new MutationObserver((ms) => {
      for (const m of ms) {
        if (m.type === 'attributes') { if (/#[fp]:/.test(m.target.getAttribute('src') || '')) io.observe(m.target); continue; }
        m.addedNodes.forEach((n) => n.nodeType === 1 && scan(n));
      }
    }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  }

  /* ---------- review.json: load, merge, save ---------- */
  function merge(local, remote) {
    const out = { ...remote, persons: { ...remote.persons } };
    for (const [id, p] of Object.entries(local.persons)) {
      const r = remote.persons[id];
      if (!r || (p.edited || 0) > (r.edited || 0)) out.persons[id] = p;
    }
    out.order = [...new Set([...(remote.order || []), ...(local.order || [])])].filter((id) => out.persons[id]);
    out.next = Math.max(local.next || 0, remote.next || 0);
    out.sheetId = local.sheetId || remote.sheetId || null;
    out.manual = { ...(remote.manual || {}), ...(local.manual || {}) };
    return out;
  }
  async function upload(state) {
    const body = new Blob([JSON.stringify(state)], { type: 'application/json' });
    if (review.id) {
      const r = await api(`${UP}/files/${review.id}?uploadType=media&fields=id,version&supportsAllDrives=true`, { method: 'PATCH', body });
      return r.json();
    }
    const meta = { name: 'review.json', parents: [folder.id], mimeType: 'application/json' };
    const fd = new FormData();
    fd.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    fd.append('file', body);
    return (await api(`${UP}/files?uploadType=multipart&fields=id,version&supportsAllDrives=true`, { method: 'POST', body: fd })).json();
  }
  async function backupOnce() {
    if (!review.id) return;
    const d = new Date(), day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const k = 'pd.backup.' + day;
    try { if (localStorage.getItem(k)) return; } catch (_) {}
    const name = `review-backup-${day}.json`;
    if (!(await fileIn(name))) await api(`${API}/files/${review.id}/copy?supportsAllDrives=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, parents: [folder.id] }) });
    try { localStorage.setItem(k, '1'); } catch (_) {}
  }
  let saveT = null, saving = null, dirty = null;
  function scheduleSave(state, onMerged) {
    if (!writable) return; dirty = { state, onMerged }; clearTimeout(saveT); saveT = setTimeout(saveNow, 2500); status('Unsaved changes…'); }
  async function saveNow() {
    clearTimeout(saveT);
    if (!dirty) return;
    if (saving) { await saving; return saveNow(); }
    const { state, onMerged } = dirty; dirty = null;
    saving = (async () => {
      status('Saving to Drive…');
      let toWrite = state;
      if (review.id) {
        const meta = await (await api(`${API}/files/${review.id}?fields=version&supportsAllDrives=true`)).json();
        if (review.version && meta.version !== review.version) {
          toWrite = merge(state, await getJSON(review.id));
          onMerged?.(toWrite);
        }
      }
      await backupOnce().catch(() => {});
      const r = await upload(toWrite);
      review = { id: r.id, version: r.version };
      status('Saved to Drive ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
    })().catch((e) => { dirty = dirty || { state, onMerged }; status('Save failed — will retry'); console.error(e); setTimeout(saveNow, 15000); })
      .finally(() => { saving = null; });
    return saving;
  }
  window.addEventListener('beforeunload', (e) => { if (dirty || saving) { e.preventDefault(); e.returnValue = ''; } });

  /* ---------- Directory spreadsheet ---------- */
  async function exportSheet(rows, sheetId) {
    const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
    if (!sheetId) {
      const meta = { name: 'Directory', parents: [folder.id], mimeType: 'application/vnd.google-apps.spreadsheet' };
      const r = await api(`${API}/files?fields=id&supportsAllDrives=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(meta) });
      sheetId = (await r.json()).id;
    }
    await api(`${SHEETS}/${sheetId}/values/A:Z:clear`, { method: 'POST' });
    await api(`${SHEETS}/${sheetId}/values/A1?valueInputOption=RAW`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ values: rows }) });
    return sheetId;
  }

  /* ---------- start ---------- */
  async function start(interactive) {
    await getToken(interactive);
    status('Finding the People Directory folder…');
    folder = await findFolder();
    const caps = (await (await api(`${API}/files/${folder.id}?fields=capabilities(canAddChildren,canEdit)&supportsAllDrives=true`)).json()).capabilities || {};
    const canEdit = !!(caps.canAddChildren && caps.canEdit);
    try { localStorage.setItem('pd.folder', folder.id); } catch (_) {}
    const me = await (await api(`${API}/about?fields=user(displayName,emailAddress)`)).json();
    status('Loading people…');
    const dataFile = await fileIn('review_data.json');
    if (!dataFile) throw new Error('review_data.json is not in the folder yet. Run the pipeline first.');
    const [data, rf, faces, photos] = await Promise.all([getJSON(dataFile.id), fileIn('review.json'), indexSub('faces'), indexSub('photos')]);
    ids = { faces, photos };
    let state = null;
    if (rf) { state = await getJSON(rf.id); review = { id: rf.id, version: rf.version }; }
    watch(document.body);
    status('Loaded from Drive');
    return { data, state, user: me.user, folder, canEdit, hasWrite: granted.split(' ').includes(WRITE) };
  }
  /* ---------- admin: upload a picture into faces/ or photos/ ---------- */
  async function uploadImage(sub, name, blob) {
    if (!writable) throw new Error('Only admins can add people.');
    if (!subIds[sub]) {
      const r = await api(`${API}/files?fields=id&supportsAllDrives=true`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: sub, parents: [folder.id], mimeType: 'application/vnd.google-apps.folder' }) });
      subIds[sub] = (await r.json()).id;
    }
    const fd = new FormData();
    fd.append('metadata', new Blob([JSON.stringify({ name, parents: [subIds[sub]], mimeType: 'image/jpeg' })], { type: 'application/json' }));
    fd.append('file', blob);
    const f = await (await api(`${UP}/files?uploadType=multipart&fields=id&supportsAllDrives=true`, { method: 'POST', body: fd })).json();
    (sub === 'faces' ? ids.faces : ids.photos).set(name, f.id);
    blobs.set((sub === 'faces' ? 'f:' : 'p:') + name, URL.createObjectURL(blob));
    return f.id;
  }

  // Admins: one extra consent so the app can save. Must run from a click.
  function enableEditing() {
    scope = READ + ' ' + WRITE; token = null;
    return getToken(true).then(() => { writable = granted.split(' ').includes(WRITE); if (!writable) throw new Error('Editing permission was not granted.'); });
  }
  const setWritable = (v) => { writable = !!v && granted.split(' ').includes(WRITE); return writable; };
  const signOut = () => { if (token) google.accounts.oauth2.revoke(token, () => location.reload()); else location.reload(); };
  return { initAuth, start, src, scheduleSave, saveNow, exportSheet, signOut, status, enableEditing, setWritable, uploadImage };
})();
