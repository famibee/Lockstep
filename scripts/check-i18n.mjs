// 辞書（ui/i18n/*.json）の検査。キー・{引数} の過不足、空文字、言語一覧（ui/i18n.js の LANGS）とファイルの食い違い、
// 画面（index.html・main.js）が使うキーの未定義、使われないキーを調べる。1 つでも問題があれば終了コード 1。
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dir = fileURLToPath(new URL("../ui/i18n/", import.meta.url));
const ui = fileURLToPath(new URL("../ui/", import.meta.url));
const read = (p) => readFileSync(p, "utf8");
const errors = [];
const err = (m) => errors.push(m);

const codes = [...read(ui + "i18n.js").matchAll(/\{\s*code:\s*"([\w-]+)"/g)].map((m) => m[1]);
const files = readdirSync(dir)
  .filter((f) => f.endsWith(".json") && !f.startsWith("_") && f !== "glossary.json")
  .map((f) => f.replace(/\.json$/, ""));
for (const c of codes) if (!files.includes(c)) err(`${c}: LANGS にあるが ui/i18n/${c}.json がない`);
for (const f of files) if (!codes.includes(f)) err(`${f}: ui/i18n/${f}.json があるが LANGS にない`);

const load = (n) => JSON.parse(read(`${dir}${n}.json`));
const base = load("ja");
const baseKeys = Object.keys(base);
const args = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join(",");

for (const code of files) {
  const d = load(code);
  for (const k of baseKeys) {
    if (!(k in d)) err(`${code}: キー ${k} がない`);
    else if (typeof d[k] !== "string" || d[k] === "") err(`${code}: ${k} が空`);
    else if (args(d[k]) !== args(base[k])) err(`${code}: ${k} の {引数} が ja と違う（${args(d[k])} / ${args(base[k])}）`);
  }
  for (const k of Object.keys(d)) if (!(k in base)) err(`${code}: ja にないキー ${k}`);
}

const ctx = load("_context");
for (const k of baseKeys) if (!ctx[k]) err(`_context: ${k} の「使われる場面」の説明がない`);
for (const k of Object.keys(ctx)) if (!(k in base)) err(`_context: ja にないキー ${k}`);

// 画面が使うキー: data-i18n="…"・t("…")・errorText の err.<種類>・op.pad
const src = read(ui + "index.html") + read(ui + "main.js");
const used = new Set([
  ...[...src.matchAll(/data-i18n="([\w.]+)"/g)].map((m) => m[1]),
  ...[...src.matchAll(/\bt\("([\w.]+)"/g)].map((m) => m[1]),
]);
for (const k of used) if (!(k in base)) err(`画面が使う ${k} が辞書にない`);
const dynamic = (k) => k.startsWith("err.") || k === "op.pad"; // Rust が返す種類・動的に引くキー
for (const k of baseKeys) if (!used.has(k) && !dynamic(k)) err(`使われていないキー ${k}`);

// 用語集（ui/i18n/glossary.json）: 全語に ja と、辞書と同じ言語（ja 以外）の訳があること
const gloss = load("glossary");
const others = codes.filter((c) => c !== "ja" && c !== "en");
for (const term of gloss.terms) {
  if (!term.ja) err("glossary: ja のない語がある");
  for (const c of ["en", ...others]) if (!term.tr?.[c]) err(`glossary: 「${term.ja}」に ${c} の訳がない`);
  for (const c of Object.keys(term.tr ?? {})) if (!codes.includes(c)) err(`glossary: 「${term.ja}」に LANGS にない言語 ${c}`);
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log(`i18n OK: ${files.length} 言語 × ${baseKeys.length} キー`);
