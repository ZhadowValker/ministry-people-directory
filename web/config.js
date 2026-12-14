/* Public settings. The OAuth client id is not a secret; data access is controlled by who the Drive folder is shared with. */
window.PD_CONFIG = {
  clientId: '1019613956357-nlbrraa4akjshk67cupa54sjhdmg3l4l.apps.googleusercontent.com',                    // from Google Cloud console → Credentials → OAuth client (Web). See README.
  folderName: 'People Directory',  // Drive folder that holds review_data.json, faces/, photos/
  folderId: '',                    // optional: pin the folder id instead of searching by name
  // Admin password: PBKDF2-SHA256 hash only (make a new one with scripts/admin_password.py).
  // An extra lock on top of Drive Editor access, not a replacement for it.
  adminPassword: { salt: 'ROMO79y04p7HfbgAjUI21A==', iterations: 310000, hash: 'IbQwYWhKFYkD1ULHn+YH2/PNVVQjztKuOspYA33Xd4w=' },
};
