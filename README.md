# Calendar Check
A private medication and blood pressure log that stays in sync between a Windows computer, a Surface tablet and an Android phone. Plain HTML, CSS and JavaScript with no build step, hosted on GitHub Pages.

Records are stored in Firebase (Firestore), and only the Google accounts listed in the live security rules can open them. **No records, backups or account addresses belong in this repository.** The values in `js/firebase-config.js` are public identifiers, not secrets.

`vendor/` holds the Firebase JavaScript SDK 13.4.0 (Apache License 2.0), copied so the app opens without a connection.
