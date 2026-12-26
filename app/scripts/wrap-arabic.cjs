// Wraps Arabic text in components with t(), so it can be shown in English. Safe to run again: it skips what is already wrapped.
//   node scripts/wrap-arabic.cjs components/customer app/book ...
// It prints what it leaves alone (lists outside components, default values): read those with t() or all() where they are shown.
const ts = require("typescript"), fs = require("fs"), path = require("path");
const AR = /[\u0600-\u06ff]/, root = path.resolve(__dirname, "..");
const walk = (p) => (fs.statSync(p).isDirectory() ? fs.readdirSync(p).flatMap((f) => walk(path.join(p, f))) : /\.tsx$/.test(p) ? [p] : []);
const NO_CALL = /^(t|tr|say|inArabic|rpc|insert|update|upsert|eq|neq|includes|match|test|replace|replaceAll|split|startsWith|endsWith|indexOf|from|select|order|join)$/;
const NO_ATTR = /^(value|className|key|id|name|href|src|lang)$/;
const isFn = (n) => ts.isFunctionDeclaration(n) || ts.isArrowFunction(n) || ts.isFunctionExpression(n);
const nameOf = (n) => (n.name ? n.name.text : n.parent && ts.isVariableDeclaration(n.parent) && ts.isIdentifier(n.parent.name) ? n.parent.name.text : n.parent && ts.isCallExpression(n.parent) && n.parent.parent && ts.isVariableDeclaration(n.parent.parent) ? n.parent.parent.name.text : "");

function run(file) {
  const src = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, src, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const client = /^\s*(\/\*[\s\S]*?\*\/\s*|\/\/.*\n\s*)*["']use client["']/.test(src);
  // a file that already uses the name t for its data gets "say" instead
  let T = /const \{ t: say/.test(src) ? "say" : "t";
  (function look(n) { if ((ts.isParameter(n) || ts.isVariableDeclaration(n) || ts.isBindingElement(n)) && ts.isIdentifier(n.name) && n.name.text === "t" && !/useT\(\)|getT\(\)/.test(n.parent.parent.getText(sf).slice(0, 80))) T = "say"; ts.forEachChild(n, look); })(sf);
  const hookName = T === "t" ? "{ t }" : "{ t: say }";
  const edits = [], comps = new Set(), left = []; let usesTr = false;
  const txt = (n) => src.slice(n.getStart(sf), n.end);
  const line = (n) => sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;

  const owner = (n) => { let c = null, any = null; for (let p = n.parent; p; p = p.parent) if (isFn(p)) { any = p; if (/^([A-Z]|use[A-Z])/.test(nameOf(p))) c = p; } return { c, any }; };
  const call = (n) => { const { c, any } = owner(n); if (c) { comps.add(c); return T; } if (any && client) { usesTr = true; return "tr"; } return null; };
  function skip(n) {
    const p = n.parent;
    if (ts.isJsxAttribute(p) && NO_ATTR.test(p.name.getText(sf)) && !(p.name.getText(sf) === "name" && /InstallApp/.test(p.parent.parent.tagName.getText(sf)))) return true;
    if (ts.isBinaryExpression(p) && /^(===|!==|==|!=|in)$/.test(p.operatorToken.getText(sf))) return true;
    if (ts.isCaseClause(p) || ts.isLiteralTypeNode(p) || ts.isImportDeclaration(p) || (ts.isPropertyAssignment(p) && p.name === n) || (ts.isElementAccessExpression(p) && p.argumentExpression === n)) return true;
    for (let q = p; q && !isFn(q); q = q.parent) if (ts.isCallExpression(q)) { const e = q.expression, nm = ts.isPropertyAccessExpression(e) ? e.name.text : e.getText(sf); if (NO_CALL.test(nm)) return true; }
    return false;
  }
  function vars(exprs) {
    const used = {}, out = [];
    for (const e of exprs) {
      let x = e; while (ts.isParenthesizedExpression(x) || ts.isNonNullExpression(x)) x = x.expression;
      if (ts.isCallExpression(x) && x.arguments.length) { const a = x.arguments[0]; if (ts.isIdentifier(a) || ts.isPropertyAccessExpression(a)) x = a; }
      let nm = ts.isIdentifier(x) ? x.text : ts.isPropertyAccessExpression(x) ? x.name.text : "x";
      if (txt(e) === "BRAND.ar") { out.push(["brand", null]); continue; }
      const k = used[nm] === undefined ? nm : nm + (used[nm] + 1); used[nm] = (used[nm] || 0) + 1; out.push([k, e]);
    }
    return out;
  }
  const obj = (vs) => { const v = vs.filter((x) => x[1]); return v.length ? `, { ${v.map(([k, e]) => { const c = expr(e); return c === k ? k : `${k}: ${c}`; }).join(", ")} }` : ""; };
  // text of an expression with the Arabic inside it wrapped
  function expr(e) { const from = edits.length; visit(e); const mine = edits.splice(from); return apply(src.slice(e.getStart(sf), e.end), mine, e.getStart(sf)); }
  function apply(s, list, base) { for (const [a, b, r] of [...list].sort((x, y) => y[0] - x[0])) s = s.slice(0, a - base) + r + s.slice(b - base); return s; }
  const hasJsx = (n) => { let f = false; (function w(x) { if (ts.isJsxElement(x) || ts.isJsxSelfClosingElement(x) || ts.isJsxFragment(x)) f = true; else if (!f) ts.forEachChild(x, w); })(n); return f; };
  const jsxText = (s) => { const ls = s.split("\n"); return ls.map((l, i) => { let r = l.replace(/\t/g, " "); if (i > 0) r = r.replace(/^ +/, ""); if (i < ls.length - 1) r = r.replace(/ +$/, ""); return r; }).filter(Boolean).join(" "); };
  const ent = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&nbsp;/g, "\u00a0").replace(/&lt;/g, "<").replace(/&gt;/g, ">");

  function children(kids) {
    let runNodes = [];
    const flush = () => {
      const r = runNodes; runNodes = [];
      if (!r.some((k) => ts.isJsxText(k) && AR.test(k.text))) { r.forEach((k) => ts.isJsxExpression(k) && visit(k)); return; }
      const vs = vars(r.filter(ts.isJsxExpression).map((k) => k.expression)); let i = 0;
      const full = r.map((k) => (ts.isJsxText(k) ? ent(jsxText(k.text)) : `{${vs[i++][0]}}`)).join("");
      const fn = call(r[0]); if (!fn) { left.push(`${line(r[0])}: ${full}`); return; }
      const pre = full.match(/^ */)[0] ? "{\" \"}" : "", post = full.match(/ *$/)[0] ? "{\" \"}" : "";
      const a = r[0].pos, b = r[r.length - 1].end, raw = src.slice(a, b), ls = ts.isJsxText(r[0]) ? raw.match(/^\s*/)[0] : "", le = ts.isJsxText(r[r.length - 1]) ? raw.match(/\s*$/)[0] : "";
      edits.push([a, b, (ls.includes("\n") ? ls : "") + pre + `{${fn}(${JSON.stringify(full.trim())}${obj(vs)})}` + post + (le.includes("\n") ? le : "")]);
    };
    for (const k of kids) {
      if (ts.isJsxText(k)) runNodes.push(k);
      else if (ts.isJsxExpression(k) && k.expression && !hasJsx(k) && k.expression.getText(sf) !== "children" && !(ts.isStringLiteral(k.expression) && !k.expression.text.trim())
        && !(ts.isCallExpression(k.expression) && ts.isPropertyAccessExpression(k.expression.expression) && k.expression.expression.name.text === "map")) runNodes.push(k);
      else { flush(); visit(k); }
    }
    flush();
  }
  function visit(n) {
    if (ts.isJsxElement(n) || ts.isJsxFragment(n)) {
      if (ts.isJsxElement(n)) {
        if (n.openingElement.tagName.getText(sf) === "option" && !n.openingElement.attributes.properties.some((a) => a.name && a.name.getText(sf) === "value") && AR.test(txt(n))) left.push(`${line(n)}: OPTION WITHOUT VALUE ${txt(n)}`);
        visit(n.openingElement);
      }
      return children(n.children);
    }
    if ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && AR.test(n.text)) {
      if (skip(n)) { if (!ts.isCallExpression(n.parent) || !/^(tr?|say)$/.test(n.parent.expression.getText(sf))) left.push(`${line(n)}: skipped ${n.text}`); return; }
      if (ts.isParameter(n.parent) || ts.isBindingElement(n.parent)) { left.push(`${line(n)}: default ${n.text}`); return; }
      const fn = call(n); if (!fn) { left.push(`${line(n)}: list ${n.text}`); return; }
      const c = `${fn}(${JSON.stringify(n.text)})`;
      edits.push([n.getStart(sf), n.end, ts.isJsxAttribute(n.parent) ? `{${c}}` : c]); return;
    }
    if (ts.isTemplateExpression(n) && (AR.test(n.head.text) || n.templateSpans.some((s) => AR.test(s.literal.text)))) {
      if (!skip(n)) {
        const fn = call(n);
        if (fn) {
          const vs = vars(n.templateSpans.map((s) => s.expression));
          const full = n.head.text + n.templateSpans.map((s, i) => `{${vs[i][0]}}` + s.literal.text).join("");
          edits.push([n.getStart(sf), n.end, `${fn}(${JSON.stringify(full)}${obj(vs)})`]); return;
        }
      }
      left.push(`${line(n)}: template ${txt(n)}`); return;
    }
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && /^(tr?|say)$/.test(n.expression.text)) { n.arguments.slice(1).forEach(visit); return; }
    ts.forEachChild(n, visit);
  }
  visit(sf);
  // give each component its t
  for (const c of comps) {
    const body = c.body; if (/\{ ?t\b.*=\s*(useT\(\)|await getT\(\))/.test(src.slice(body.pos, body.pos + 400))) continue;
    const hook = `const ${hookName} = ${client ? "useT()" : "await getT()"};`;
    if (!client && !(c.modifiers || []).some((m) => m.kind === ts.SyntaxKind.AsyncKeyword)) edits.push([c.modifiers ? c.modifiers.end : c.getStart(sf), c.modifiers ? c.modifiers.end : c.getStart(sf), c.modifiers ? " async" : "async "]);
    if (ts.isBlock(body)) edits.push([body.getStart(sf) + 1, body.getStart(sf) + 1, `\n  ${hook}`]);
    else { const b = body.getStart(sf); edits.push([b, b, `{\n  ${hook}\n  return `]); edits.push([body.end, body.end, ";\n}"]); }
  }
  let out = edits.length ? apply(src, edits, 0) : src;
  const add = [];
  if (comps.size && !/import .*\b(useT|getT)\b/.test(src)) add.push(client ? 'import { useT } from "@/components/I18n";' : 'import { getT } from "@/lib/i18n-server";');
  if (usesTr && !/import .*\btr\b.*i18n/.test(src)) add.push('import { tr } from "@/lib/i18n";');
  if (add.length) { const im = [...out.matchAll(/^import .*(?:\n(?! *import|\n|const|type|export|\/).*)*from .*;$/gm)].pop(); const at = im ? im.index + im[0].length : (out.match(/^["']use client["'];?\n/) || [""])[0].length; out = out.slice(0, at) + (im ? "\n" : "") + add.join("\n") + (im ? "" : "\n") + out.slice(at); }
  if (out !== src) fs.writeFileSync(file, out);
  if (left.length) console.log(path.relative(root, file) + "\n  " + left.join("\n  "));
}
process.argv.slice(2).flatMap(walk).forEach(run);
