# Tests
Two simulated devices (a desktop and a Galaxy-sized phone) run the real app against Google's local Firebase emulators, with the rules in `firestore.rules`. Needs Java 21, Node, and a Chromium.

    npm install
    CHROMIUM=/path/to/chrome V12="/path/to/Version 12/Calendar Check.html" npm test

`V12` is the last offline app. The test makes a backup with it and checks that the import carries everything over. Only made-up entries are used. Google's real sign-in window can't run here; the test signs in through the emulator.
