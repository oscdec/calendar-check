# Calendar Check: notes for Claude
One app for every device (Windows desktop, Surface, Galaxy phone in Chrome or Edge; no Apple devices). One person uses it, and that person is not the repo owner. The owner is not a developer: explain in plain words, and don't ask them to run commands.

- `index.html`, `css/app.css`: page and styles. `js/app.js`: all screens. `js/records.js`: record shape, backup format, merge, and `diffRecords` (no DOM or network). `js/cloud.js`: sign-in, listening and writing. `sw.js`: offline app files.
- **Sync:** `save()` in app.js compares `S` with `base` and sends only what changed, each dose, reading or count as its own field. Never write a whole day. Updates from other devices wait in `incoming` while a dialog, reading form, report or unsaved note is open (`uiBusy`).
- **Counts** use `increment()` in a `{merge:true}` write. Inside `mergeFields` it starts from zero.
- **Readings** are stored per id, so two devices filling one slot offline keeps both and the day asks which is right.
- **Backups** keep the Version 12 format (`medbp-tracker-v1`). Importing an old file only adds what's missing. There is one manual backup button, which asks where to save; the owner had the automatic daily backup and reminders removed in Version 14.
- Each release: raise `VERSION` in `sw.js` and the version and date in the `index.html` footer (whole numbers), list new files in `APP`, run `tests/`.
- `firestore.rules` is a template. The live rules in the Firebase console hold the real addresses; never commit those.
- Hold limits come from the prescriber. The app applies what is entered and never suggests values.
- No names or identifying details in the app, reports or file names. Never commit records.
- The github.io address is shared with the owner's other apps: only delete caches starting with `calendar-check-`, and keep `calcheck-` as the localStorage prefix.
