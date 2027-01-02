// Teste për eksportin e kalendarit (.ics) te udhetimi/beta/index.html -> downloadIcs()
// Nisja:  node --test tests/ics.test.mjs
// (skedari tjetër mund të jepet me ICS_FILE=udhetimi/index.html node --test tests/ics.test.mjs)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILE = path.resolve(ROOT, process.env.ICS_FILE || "udhetimi/beta/index.html");
const html = readFileSync(FILE, "utf8");

// Nxjerr një funksion të nivelit të parë nga HTML-ja (nga "function emri(" deri te "}" në fillim të rreshtit)
function extract(name) {
  const start = html.search(new RegExp(`^function ${name}\\(`, "m"));
  if (start < 0) throw new Error(`Nuk u gjet funksioni ${name} te ${FILE}`);
  const lines = html.slice(start).split("\n");
  if (lines[0].trimEnd().endsWith("}")) return lines[0];        // funksion në një rresht
  const end = lines.findIndex((l, i) => i > 0 && l === "}");
  return lines.slice(0, end + 1).join("\n");
}
const SRC = ["addMin", "downloadIcs"].map(extract).join("\n");

// Ekzekuton downloadIcs() të vërtetë me një plan prove dhe kthen tekstin e skedarit .ics që do të shkarkohej
async function runIcs(date, stops) {
  let blob = null, downloadName = null;
  const env = {
    document: {
      getElementById: id => (id === "calDate" ? { value: date } : null),
      createElement: () => ({ click() {}, remove() {}, set download(v) { downloadName = v; } }),
      body: { appendChild() {} }
    },
    URL: { createObjectURL: b => { blob = b; return "blob:test"; }, revokeObjectURL() {} },
    Blob, setTimeout: () => 0,
    plan: { title: "Prova", city: { name: "Roma" }, days: [{ stops }] },
    row: { id: "test" },
    isNative: () => false, shareFile: async () => true,
    closeModal() {}, toast() {}, t: k => k
  };
  const fn = new Function(...Object.keys(env), `${SRC}\ndownloadIcs();`);
  fn(...Object.values(env));
  assert.ok(blob, "downloadIcs() nuk krijoi skedar");
  assert.match(downloadName, /\.ics$/);
  return await blob.text();
}
// Lexon ngjarjet (VEVENT) nga teksti i skedarit
function events(ics) {
  return ics.split("BEGIN:VEVENT").slice(1).map(b => Object.fromEntries(
    b.split("\r\n").filter(l => /^[A-Z-]+:/.test(l)).map(l => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1)])
  ));
}
const stop = (start, duration_min, name = "Vend") => ({ name, start, duration_min, type: "sight" });

test("1a. 09:30 + 60 min -> 10:30 në të njëjtën ditë", async () => {
  const [e] = events(await runIcs("2027-01-15", [stop("09:30", 60)]));
  assert.equal(e.DTSTART, "20270115T093000");
  assert.equal(e.DTEND, "20270115T103000");
});
test("1b. 9:30 (pa zero) + 60 min -> 10:30 në të njëjtën ditë", async () => {
  const [e] = events(await runIcs("2027-01-15", [stop("9:30", 60)]));
  assert.equal(e.DTSTART, "20270115T093000");
  assert.equal(e.DTEND, "20270115T103000");
});
test("2. 15 janar 23:30 + 60 min -> 16 janar 00:30", async () => {
  const [e] = events(await runIcs("2027-01-15", [stop("23:30", 60)]));
  assert.equal(e.DTSTART, "20270115T233000");
  assert.equal(e.DTEND, "20270116T003000");
});
test("3. 31 dhjetor 23:30 + 30 min -> 1 janar 00:00 (vit i ri)", async () => {
  const [e] = events(await runIcs("2026-12-31", [stop("23:30", 30)]));
  assert.equal(e.DTSTART, "20261231T233000");
  assert.equal(e.DTEND, "20270101T000000");
});
test("4. 10:00 + 60 min -> 11:00", async () => {
  const [e] = events(await runIcs("2027-01-15", [stop("10:00", 60)]));
  assert.equal(e.DTSTART, "20270115T100000");
  assert.equal(e.DTEND, "20270115T110000");
});
test("Shtesë: fundi i muajit (31 janar 23:00 + 90 min -> 1 shkurt 00:30)", async () => {
  const [e] = events(await runIcs("2027-01-31", [stop("23:00", 90)]));
  assert.equal(e.DTEND, "20270201T003000");
});
test("Shtesë: formati i skedarit mbetet i vlefshëm (CRLF, pa zonë kohore Z te DTSTART/DTEND)", async () => {
  const ics = await runIcs("2027-01-15", [stop("09:30", 60), stop("nuk-eshte-ore", 30)]);
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n") && ics.endsWith("END:VCALENDAR\r\n"));
  const ev = events(ics);
  assert.equal(ev.length, 1, "ndalesat pa orë të vlefshme anashkalohen si më parë");
  assert.match(ev[0].DTSTART, /^\d{8}T\d{6}$/);
  assert.match(ev[0].DTEND, /^\d{8}T\d{6}$/);
});
