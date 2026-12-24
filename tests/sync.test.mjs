/* Two simulated devices against the Firebase emulators, with the real security rules. See tests/README.md. */
import { chromium } from "playwright-core"; import fs from "node:fs"; import { serve } from "./server.mjs";
const OUT = process.env.OUT || "/tmp/cc-out", V12 = process.env.V12; fs.mkdirSync(OUT, { recursive: true });
let fails = 0; const ok = (n, c, x = "") => { console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : " " + JSON.stringify(x))); if (!c) fails++; };
const server = await serve(8766), browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
const errors = [];
async function device(name, opts = {}, email = "first-account@example.com") {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 850 }, acceptDownloads: true, ...opts }), p = await ctx.newPage(); await p.addInitScript(() => { window.showSaveFilePicker = undefined; });
  p.on("pageerror", e => errors.push(name + ": " + e)); p.on("console", m => /Content Security/.test(m.text()) && errors.push(name + ": " + m.text()));
  await p.goto("http://localhost:8766/"); await p.waitForSelector("#gateIn:visible");
  await p.evaluate(async email => { const { auth } = await import("/js/cloud.js"), A = await import("/vendor/firebase-auth.js");
    await A.signInWithCredential(auth, A.GoogleAuthProvider.credential(JSON.stringify({ sub: email, email, email_verified: true }))); }, email);
  return Object.assign(p, { ctx });
}
const ready = p => p.waitForSelector("#gate", { state: "hidden" }), synced = p => p.waitForFunction(() => /Synced/.test(document.getElementById("syncChip").textContent));
const has = (p, sel, text, t = 5000) => p.waitForFunction(([s, x]) => [...document.querySelectorAll(s)].some(e => e.textContent.includes(x)), [sel, text], { timeout: t }).then(() => true, () => false);
const file = async (p, sel, f) => { await p.click("#backupBtn"); await p.setInputFiles(sel, f); };
const backup = async p => { await p.click("#backupBtn"); const [d] = await Promise.all([p.waitForEvent("download"), p.click("#bkSave")]); const f = OUT + "/b" + Math.random() + ".json"; await d.saveAs(f); await p.click("#bkClose"); return JSON.parse(fs.readFileSync(f)); };

/* ---- a backup made by Version 12 itself ---- */
let old = OUT + "/v12-backup.json", v12;
{ const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 850 } }), p = await ctx.newPage(); await p.goto("file://" + V12);
  const add = async (name, o = {}) => { await p.click('[data-tab=meds]'); await p.click("#addMed"); await p.fill("#fName", name); await p.fill("#fStrength", o.str || "10 mg");
    if (o.sup) await p.locator("#fCatSup").check({ force: true }); if (o.cnt) await p.check("#fCnt"); if (o.pm) await p.check("#fPm"); if (o.prn) { await p.uncheck("#fAm"); await p.check("#fPrn"); } if (o.hold) await p.fill("#fHoldSys", "100"); await p.click("#mdSave"); };
  await add("Testamol", { pm: 1 }); await add("Holdipine", { hold: 1 }); await add("Vitamin T", { sup: 1 }); await add("Tums", { sup: 1, cnt: 1 }); await add("Painaway", { prn: 1 });
  await p.click('[data-mact=change]'); await p.fill("#fStrength", "20 mg"); await p.fill("#fFrom", "2027-02-01"); await p.click("#mdSave");
  await p.click('[data-tab=log]'); await p.locator("[data-dose]", { hasText: "Testamol" }).first().click(); await p.locator("[data-cnt='1']").click(); await p.locator("[data-cnt='1']").click(); await p.click("[data-prnadd]");
  await p.click("[data-bpedit=morning]"); await p.fill("#bs-morning", "121"); await p.fill("#bd-morning", "79"); await p.fill("#bp-morning", "66"); await p.click("[data-bpf] [type=submit]");
  await p.fill("#dayNote", "old note"); await p.waitForTimeout(600); await p.click("#backupBtn"); const [d] = await Promise.all([p.waitForEvent("download"), p.click("#bkSave")]); await d.saveAs(old); v12 = JSON.parse(fs.readFileSync(old)); await ctx.close(); }
ok("V12 backup has 5 medicines and a dated change", v12.meds.length === 5 && v12.meds.some(m => m.versions.length === 2));

/* ---- first device, import ---- */
const A = await device("desktop"); await ready(A); await synced(A);
await file(A, "#oldFile", old); await A.waitForSelector("#confirmDlg[open]"); const msg = await A.textContent("#cdBody"); await A.click("#cdYes"); await synced(A);
console.log("  ", msg);
const strip = b => { const { lastBackup, schedHash, ...r } = JSON.parse(JSON.stringify(b)); r.meds.sort((x, y) => x.id < y.id ? -1 : 1); const s = x => Array.isArray(x) ? x.map(s) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map(k => [k, s(x[k])])) : x; return JSON.stringify(s(r)); };
let b = await backup(A); ok("everything carried over exactly", strip(b) === strip(v12), [strip(b), strip(v12)]);
await file(A, "#oldFile", old); ok("second import adds nothing", await has(A, "#confirmDlg[open] #cdTitle", "Nothing new")); await A.click("#cdYes");

/* ---- second device ---- */
const B = await device("phone", { viewport: { width: 384, height: 832 }, isMobile: true, hasTouch: true }); await ready(B); await synced(B);
ok("phone sees the medicines", await has(B, ".nm", "Holdipine")); ok("phone sees the reading", await has(B, ".bpVal", "121/79"));
const dose = (p, n, i = 0) => p.locator("[data-dose]", { hasText: n }).nth(i);
await dose(B, "Vitamin T").click(); const t0 = Date.now();
ok("dose tapped on phone shows on desktop", await A.waitForFunction(() => [...document.querySelectorAll("[data-dose][aria-pressed=true]")].some(e => e.textContent.includes("Vitamin T")), 0, { timeout: 5000 }).then(() => true, () => false)); console.log("   after", Date.now() - t0, "ms");
await A.focus("#dayNote"); await dose(B, "Vitamin T").click(); ok("undo syncs while the note box has focus", await A.waitForFunction(() => [...document.querySelectorAll("[data-dose][aria-pressed=false]")].some(e => e.textContent.includes("Vitamin T")), 0, { timeout: 5000 }).then(() => true, () => false));
ok("note box keeps focus", await A.evaluate(() => document.activeElement.id === "dayNote"));

/* ---- both offline, same day ---- */
for (const p of [A, B]) await p.ctx.setOffline(true); await has(A, "#syncChip", "Offline", 12000);
ok("offline is shown", await has(B, "#syncChip", "Offline", 12000)); await B.screenshot({ path: OUT + "/phone-offline.png" });
await dose(A, "Vitamin T").click(); await dose(B, "Testamol", 1).click();
await A.locator("[data-cnt='1']").click(); await B.locator("[data-cnt='1']").click(); await B.locator("[data-cnt='1']").click();
const bp = async (p, s, d) => { await p.click("[data-bpedit=evening]"); await p.fill("#bs-evening", s); await p.fill("#bd-evening", d); await p.fill("#bp-evening", "70"); await p.click("[data-bpf] [type=submit]"); };
await bp(A, "130", "80"); await bp(B, "95", "60");
await B.reload(); await ready(B); ok("phone reopens offline with its entries", await has(B, ".bpVal", "95/60"));
for (const p of [A, B]) await p.ctx.setOffline(false); 
ok("both kept readings are offered", await has(A, ".pick b", "95/60", 40000) && await has(B, ".pick b", "130/80", 40000));
await synced(A); await synced(B);
for (const [n, p] of [["desktop", A], ["phone", B]]) { ok(n + " has both offline doses", await p.evaluate(() => [...document.querySelectorAll("[data-dose][aria-pressed=true]")].length) === 3); ok(n + " tablet count adds up to 5", await has(p, ".cntN", "5tablets"), await p.textContent(".cntN")); }
await B.evaluate(() => scrollTo(0, 0)); await B.screenshot({ path: OUT + "/phone.png" });
await B.locator("[data-bpkeep]", { hasText: "95/60" }).click(); ok("choice reaches the desktop", await has(A, ".bpVal", "95/60"));

/* ---- hold limit uses the other device's reading; dialog open defers updates ---- */
const now = new Date(), slotNow = now.getHours() < 11 ? "morning" : now.getHours() < 17 ? "midday" : "evening";
ok("hold check sees the phone's low reading", await has(A, ".hchk", "Hold suggested") || slotNow !== "evening");
await A.click("[data-tab=meds]"); await A.locator('[data-mact=fix]').first().click(); await A.fill("#fPurpose", "typed on desktop"); await dose(B, "Vitamin T").click(); await A.waitForTimeout(1500);
ok("open form is not disturbed", await A.inputValue("#fPurpose") === "typed on desktop"); await A.click("#mdSave"); ok("medicine edit reaches the phone", await has(B, ".rsn", "typed on desktop")); ok("phone change survived it", !(await dose(B, "Vitamin T").getAttribute("aria-pressed") === "true"));

/* ---- old phone file, twice ---- */
const id = v12.meds.find(m => m.name === "Vitamin T").id, day = Object.keys(v12.days)[0], ph = OUT + "/phone-file.json", y = new Date(new Date(day + "T12:00").getTime() - 864e5).toLocaleDateString("en-CA");
fs.writeFileSync(ph, JSON.stringify({ type: "calcheck-pocket", v: 1, exported: new Date().toISOString(), days: { [y]: { doses: { [id + "|AM"]: { at: "08:12", u: 1 } }, bp: { morning: { sys: 118, dia: 76, pulse: 64, time: "08:10", u: 1 } } } } }));
await file(A, "#oldFile", ph); await A.waitForSelector("#impDlg[open]"); ok("phone file summary", /1 dose taken, 1 blood pressure/.test(await A.textContent("#impSum")), await A.textContent("#impSum")); await A.click("#impYes");
await file(A, "#oldFile", ph); await A.waitForSelector("#impDlg[open]"); ok("phone file twice adds nothing", /Nothing new/.test(await A.textContent("#impSum"))); await A.click("#impYes");

/* ---- backup to a chosen place (a private browser file stands in for the save window) ---- */
await A.evaluate(() => { window.showSaveFilePicker = async o => { window.asked = o.suggestedName; return (await navigator.storage.getDirectory()).getFileHandle("chosen.json", { create: true }); }; });
await A.click("#backupBtn"); await A.click("#bkSave"); ok("backup names the chosen file", await has(A, "#bkLast", "chosen.json")); await A.screenshot({ path: OUT + "/desktop-backup.png" }); await A.click("#bkClose");
const chosen = JSON.parse(await A.evaluate(async () => (await (await (await navigator.storage.getDirectory()).getFileHandle("chosen.json")).getFile()).text()));
ok("suggested name has the date", /^calendar-check-backup-\d{4}-\d\d-\d\d\.json$/.test(await A.evaluate(() => window.asked)));
await A.evaluate(() => { window.showSaveFilePicker = async () => { throw new DOMException("x", "AbortError"); }; }); await A.click("#backupBtn"); await A.click("#bkSave"); await A.waitForTimeout(200); ok("cancelling shows no error", await A.isHidden("#bkSaveErr"));
await A.evaluate(() => { window.showSaveFilePicker = async () => ({ name: "x", createWritable: async () => { throw new Error("drive gone"); } }); }); await A.click("#bkSave"); ok("a missing drive is reported", await has(A, "#bkSaveErr", "wasn\u2019t saved")); await A.click("#bkClose");
await A.evaluate(() => { window.showSaveFilePicker = undefined; });
ok("chosen file matches the records", strip(chosen) === strip(await backup(A)));
/* ---- replace, erase, restore ---- */
const full = strip(await backup(A)), keep = OUT + "/keep.json"; fs.writeFileSync(keep, JSON.stringify({ v: 1, ...JSON.parse(full) }));
await A.click("#backupBtn"); await A.click("text=Replace or erase everything"); await A.click("#bkWipe"); const [copy] = await Promise.all([A.waitForEvent("download"), A.click("#cdYes")]);
ok("erase saves a copy first", copy.suggestedFilename().includes("before-erase")); ok("erase reaches the phone", await has(B, ".empty", "No medications yet"));
await file(A, "#bkFile", keep); await A.waitForSelector("#confirmDlg[open]"); await A.click("#cdYes"); await synced(A); ok("restore reaches the phone", await has(B, ".nm", "Holdipine")); await synced(B); let r = ""; for (let i = 0; i < 5 && r !== full; i++) { await B.waitForTimeout(400); r = strip(await backup(B)); } ok("restore is exact", r === full, [r, full]);

/* ---- other views at both sizes, account, rules ---- */
for (const t of ["meds", "bp", "comp", "log"]) { await B.click(`[data-tab=${t}]`); await B.waitForTimeout(150); ok("phone " + t + " fits the width", await B.evaluate(() => document.documentElement.scrollWidth <= 384 && innerWidth <= 384)); }
await A.click("[data-tab=log]"); await A.screenshot({ path: OUT + "/desktop.png" }); await A.click("#reportBtn"); ok("doctor report opens", await A.locator("#rpBody svg").count() > 0); await A.click("#rpClose");
await B.click("#backupBtn"); await B.screenshot({ path: OUT + "/phone-account.png" }); await B.click("#acctOut"); await B.click("#cdYes"); await B.waitForSelector("#gateIn:visible");
ok("sign out clears the device", await B.evaluate(async () => !(await indexedDB.databases()).some(d => d.name.startsWith("firestore"))));
await B.screenshot({ path: OUT + "/signin.png" });
const C = await device("stranger", {}, "someone-else@example.com"); ok("another Google account is refused", await has(C, "#gateMsg", "isn't on the list"));
ok("no page errors", !errors.length, errors);
console.log(fails ? fails + " FAILED" : "ALL PASS"); await browser.close(); server.close(); process.exit(fails ? 1 : 0);
