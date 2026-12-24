/* Calendar Check: Google sign-in and the shared records in Firestore.
   Firestore keeps a copy on each device, so entries work offline and sync when the connection returns.
   Records live under calendarCheck/main/meds/<medicine id> and calendarCheck/main/days/<date>. */
import { initializeApp } from "../vendor/firebase-app.js";
import { getAuth, GoogleAuthProvider, onAuthStateChanged, signInWithPopup, signInWithRedirect, getRedirectResult, signOut, connectAuthEmulator }
  from "../vendor/firebase-auth.js";
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, connectFirestoreEmulator, collection, doc, onSnapshot, writeBatch,
  FieldPath, deleteField, increment, waitForPendingWrites, enableNetwork, disableNetwork, terminate, clearIndexedDbPersistence }
  from "../vendor/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { fromCloud } from "./records.js";

let ui, stops = [];
const docs = { meds: null, days: null };          // latest contents of each collection
const meta = { meds: null, days: null };          // {cached, pending} for each collection
let writeError = "", offlineTimer = null, slow = false;

export let auth = null;
let db = null;
const col = name => collection(db, "calendarCheck", "main", name);

/* ---------- status shown at the top of the app ---------- */
function status() {
  const ms = [meta.meds, meta.days], cached = ms.some(m => !m || m.cached), pending = ms.some(m => m && m.pending);
  if (cached && !offlineTimer && !slow) offlineTimer = setTimeout(() => { offlineTimer = null; slow = true; status(); }, 6000);
  if (!cached) { clearTimeout(offlineTimer); offlineTimer = null; slow = false; }
  ui.status({ state: !cached ? "online" : !navigator.onLine || slow ? "offline" : "connecting", pending, error: writeError });
}
addEventListener("online", () => ui && Cloud.email && status());
addEventListener("offline", () => ui && Cloud.email && status());

/* ---------- reading ---------- */
function listen() {
  for (const name of ["meds", "days"]) {
    stops.push(onSnapshot(col(name), { includeMetadataChanges: true }, snap => {
      const changed = !docs[name] || snap.docChanges().length > 0;
      docs[name] = Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
      meta[name] = { cached: snap.metadata.fromCache, pending: snap.metadata.hasPendingWrites };
      if (!docs.meds || !docs.days) return;
      /* On a new device the first answer is the empty local copy. Wait for the cloud, so the app never
         looks as if the medicine list were gone. */
      const empty = !Object.keys(docs.meds).length && !Object.keys(docs.days).length;
      if (empty && (meta.meds.cached || meta.days.cached) && !Cloud.shown) {
        ui.gate(navigator.onLine ? "Getting your records…" : "No connection. The first time on a device, Calendar Check needs the internet to get your records.");
        return;
      }
      if (changed || !Cloud.shown) {
        Cloud.shown = true;
        ui.records(fromCloud(Object.values(docs.meds), docs.days));
      }
      status();
    }, e => {
      if (e.code === "permission-denied") ui.gate(`${Cloud.email} isn't on the list of accounts that can open Calendar Check.`, { signOut: true });
      else { writeError = "Can't read the records from the cloud (" + (e.code || "error") + "). Reload the app to try again."; status(); }
    }));
  }
}

/* A phone or laptop that was asleep can sit on a dead connection for a while. Reconnect at once so doses
   logged on another device show up before the next one is given. */
let hiddenAt = 0;
document.addEventListener("visibilitychange", async () => {
  if (document.hidden) { hiddenAt = Date.now(); return; }
  if (!db || !Cloud.email || Date.now() - hiddenAt < 30000) return;
  try { await disableNetwork(db); } finally { await enableNetwork(db); }
});

/* ---------- writing ---------- */
function commit(ops) {
  /* Not awaited: offline, a write finishes only when the connection returns, but it is already kept on the device. */
  for (let i = 0; i < ops.length; i += 100) {
    const batch = writeBatch(db);
    for (const op of ops.slice(i, i + 100)) {
      const ref = doc(col(op.doc), op.id);
      if (op.del) { batch.delete(ref); continue; }
      if (op.doc === "meds") { batch.set(ref, op.set); continue; }
      /* Plain values replace their whole field (mergeFields). Counts are added to what the cloud has, in a
         separate merge: inside mergeFields, increment() starts again from zero. */
      const put = (data, f, v) => { let o = data; for (const k of f.path.slice(0, -1)) o = o[k] = o[k] || {}; o[f.path[f.path.length - 1]] = v; return data; };
      const plain = op.fields.filter(f => f.add === undefined), counts = op.fields.filter(f => f.add !== undefined);
      if (plain.length) batch.set(ref, plain.reduce((d, f) => put(d, f, f.del ? deleteField() : f.set), {}), { mergeFields: plain.map(f => new FieldPath(...f.path)) });
      if (counts.length) batch.set(ref, counts.reduce((d, f) => put(d, f, increment(f.add)), {}), { merge: true });
    }
    batch.commit().then(() => { if (writeError) { writeError = ""; status(); } }, e => {
      writeError = "The last change was not saved (" + (e.code || "error") + "). Check the entry and try again.";
      status();
    });
  }
}

/* ---------- account ---------- */
async function signIn() {
  ui.gate("Opening Google sign-in…");
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try { await signInWithPopup(auth, provider); }
  catch (e) {
    if (e.code === "auth/popup-blocked" || e.code === "auth/operation-not-supported-in-this-environment") return signInWithRedirect(auth, provider);
    ui.gate(e.code === "auth/popup-closed-by-user" || e.code === "auth/cancelled-popup-request" ? "Sign-in was closed before it finished."
      : e.code === "auth/network-request-failed" ? "No connection. Signing in needs the internet the first time on each device."
      : "Sign-in didn't work (" + (e.code || "error") + "). Try again.", { signIn: true });
  }
}

export const Cloud = {
  email: "", shown: false, commit, signIn,
  /* true once every entry on this device has reached the cloud; false after 4 seconds of waiting */
  allSaved: () => Promise.race([waitForPendingWrites(db).then(() => true, () => false), new Promise(r => setTimeout(() => r(false), 4000))]),
  async signOut() {
    for (const stop of stops) stop();
    await signOut(auth);
    try { await terminate(db); await clearIndexedDbPersistence(db); } catch (e) { console.warn("Local copy not cleared:", e); }
    location.reload();
  },
  start(hooks) {
    ui = hooks;
    if (!firebaseConfig) { ui.gate("Calendar Check isn't connected to its database yet."); return; }
    const { emulator, ...config } = firebaseConfig, app = initializeApp(config);
    auth = getAuth(app);
    db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
    if (emulator) { // tests only
      connectAuthEmulator(auth, "http://" + location.hostname + ":" + emulator.auth, { disableWarnings: true });
      connectFirestoreEmulator(db, location.hostname, emulator.firestore);
    }
    navigator.storage?.persist?.().catch(() => {});
    getRedirectResult(auth).catch(e => ui.gate("Sign-in didn't work (" + (e.code || "error") + "). Try again.", { signIn: true }));
    onAuthStateChanged(auth, user => {
      if (!user) { if (!Cloud.email) ui.gate("Sign in to see the medication and blood pressure log.", { signIn: true }); return; }
      if (Cloud.email) return;
      Cloud.email = user.email || "This account";
      ui.gate("Getting your records…");
      listen();
    });
  },
};
