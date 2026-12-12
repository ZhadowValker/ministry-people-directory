/* Public settings. The OAuth client id is not a secret; data access is controlled by who the Drive folder is shared with. */
window.PD_CONFIG = {
  clientId: '1019613956357-nlbrraa4akjshk67cupa54sjhdmg3l4l.apps.googleusercontent.com',                    // from Google Cloud console → Credentials → OAuth client (Web). See README.
  folderName: 'People Directory',  // Drive folder that holds review_data.json, faces/, photos/
  folderId: '',                    // optional: pin the folder id instead of searching by name
};
