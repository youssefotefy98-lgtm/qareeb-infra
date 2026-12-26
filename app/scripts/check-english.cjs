// Which Arabic texts have no English yet. Run: node scripts/check-english.cjs [--list]
// Exits 1 when a text the site can show is missing from lib/en, so a new screen is not released half translated.
const ts = require("typescript"), fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, ".."), AR = /[\u0600-\u06ff]/;
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const parse = (f) => ts.createSourceFile(f, read(f), ts.ScriptTarget.Latest, true, f.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
const walk = (d) => fs.readdirSync(path.join(root, d)).flatMap((f) => (fs.statSync(path.join(root, d, f)).isDirectory() ? walk(`${d}/${f}`) : /\.tsx?$/.test(f) ? [`${d}/${f}`] : []));
// shown to people through all() or t(): every Arabic text in them needs an entry
const LISTS = ["areas", "districts", "guides", "hiring", "marketing", "origin", "packages", "report", "services-content", "supplies", "contract", "availability", "admin", "team", "format", "journey", "receipts", "marketing-links", "case", "numbers", "providers"];
// never shown on a screen in English: the chat bot answers in Arabic, and these go to the team or to search engines
const SKIP = [/^app\/api\//, /llms\.txt/, /^app\/go\//, /^lib\/(bot|hiring-bot|en|request-guard)/];
const files = [...walk("components"), ...walk("app"), ...walk("lib")].filter((f) => !SKIP.some((s) => s.test(f)));

// Each app loads its own dictionary, so a text must be in the dictionary of every app that can reach it
const imports = (f) => [...read(f).matchAll(/^(?:import|export)[^;]*?from "([^"]+)"/gm)].map((m) => m[1]).filter((p) => /^(@\/|\.)/.test(p))
  .map((p) => (p.startsWith("@/") ? p.slice(2) : path.posix.join(path.posix.dirname(f), p))).flatMap((p) => [p, p + ".tsx", p + ".ts"]).filter((p) => files.includes(p));
function reach(roots) {
  const seen = new Set(), next = [...roots];
  while (next.length) { const f = next.pop(); if (!seen.has(f)) { seen.add(f); next.push(...imports(f)); } }
  return seen;
}
const isClient = (f) => /^\s*["']use client/.test(read(f));
const pages = files.filter((f) => f.startsWith("app/") && !/^app\/(nurse|admin)\//.test(f));
const used = { nurse: reach(files.filter((f) => f.startsWith("app/nurse/"))), admin: reach(files.filter((f) => f.startsWith("app/admin/"))),
  site: reach([...reach(pages)].filter(isClient)), content: reach(pages) };
const DICTS = { nurse: ["common", "site", "nurse"], admin: ["common", "site", "admin"], site: ["common", "site"], content: ["common", "site", "content", "nurse", "admin"] };
const zones = (f) => { const z = ["nurse", "admin", "site"].filter((k) => used[k].has(f)); return z.length ? z : ["content"]; };
const have = {};
for (const f of walk("lib/en")) (function look(n) { if (ts.isPropertyAssignment(n) && ts.isStringLiteral(n.name)) (have[path.basename(f, ".ts")] ||= new Set()).add(n.name.text); ts.forEachChild(n, look); })(parse(f));
const BRAND = read("lib/site.ts").match(/BRAND = \{ ar: "([^"]+)"/)[1];
const known = (k, z) => [k, k.trim(), k.replaceAll(BRAND, "{brand}")].some((x) => DICTS[z].some((d) => have[d]?.has(x)));

// s.name_ar.includes("حقن"): compared with, not shown
const inCheck = (n) => ts.isCallExpression(n.parent) && ts.isPropertyAccessExpression(n.parent.expression) && /^(includes|startsWith|test|match|split)$/.test(n.parent.expression.name.text);
// inArabic("..."): a WhatsApp message, always in Arabic
const raw = (n) => { for (let p = n.parent; p; p = p.parent) if (ts.isCallExpression(p) && p.expression.getText() === "inArabic") return true; return false; };
const missing = { site: new Map(), content: new Map(), nurse: new Map(), admin: new Map() }, bare = [];
for (const f of files) {
  const lines = read(f).split("\n"), sf = parse(f), list = f.startsWith("lib/"), z = zones(f);
  if (list && !LISTS.some((l) => f === `lib/${l}.ts`)) continue;
  (function look(n) {
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && AR.test(n.text) && !ts.isLiteralTypeNode(n.parent) && !(ts.isBinaryExpression(n.parent) && /^[!=]==?$/.test(n.parent.operatorToken.getText(sf)))) {
      if (!inCheck(n) && !raw(n) && !/^[٠-٩٫٪،,. ]+$/.test(n.text)) for (const x of z) if (!known(n.text, x)) missing[x].set(n.text, f);
    } else if (ts.isTemplateExpression(n) && AR.test(n.getText(sf).replace(/\$\{[^}]*\}/g, "")) || (ts.isJsxText(n) && AR.test(n.text))) {
      const at = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line;
      if (!lines[at].endsWith("// Arabic only")) bare.push(`${f}:${at + 1}  ${n.getText(sf).trim().slice(0, 100)}`);
    }
    ts.forEachChild(n, look);
  })(sf);
}
const total = Object.values(missing).reduce((a, m) => a + m.size, 0);
for (const [z, m] of Object.entries(missing)) { console.log(`${z}: ${m.size} texts without English`); if (process.argv.includes("--list")) for (const [k, f] of m) console.log(`  ${JSON.stringify(k)}  // ${f}`); }
console.log(`${bare.length} texts not wrapped in t()`); if (process.argv.includes("--list")) bare.forEach((b) => console.log("  " + b));
process.exit(total || bare.length ? 1 : 0);
