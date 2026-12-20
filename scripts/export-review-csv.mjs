// 母語話者に確認してもらうための対訳表（CSV）を、言語ごとに docs/translation-review/<言語>.csv へ書き出す（読み取り専用）。
// 画面の辞書（ui/i18n/*.json）が対象。Lockstep は Rust 側に表示文を持たない（失敗は種類で返し、文面は辞書の err.*）。
// 使い方: npm run review:csv（辞書を直したら、もう一度実行して表を作り直す。表は手で直さない）
// 列: 種別 / キー / 使われる場面 / 日本語（原文）/ English（参考）/ 現在の訳 / 修正案（空欄）/ コメント（空欄）
// 「使われる場面」は ui/i18n/_context.json から引く。
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const i18nDir = `${root}ui/i18n/`;
const outDir = `${root}docs/translation-review/`;
const load = (n) => JSON.parse(readFileSync(`${i18nDir}${n}.json`, "utf8"));

// 言語一覧は ui/i18n.js の LANGS から読む（コードと表示名）
const langs = [...readFileSync(`${root}ui/i18n.js`, "utf8").matchAll(/\{\s*code:\s*"([\w-]+)",\s*name:\s*"([^"]+)"/g)].map((m) => ({
  code: m[1],
  name: m[2],
}));
const ja = load("ja");
const en = load("en");
const ctx = load("_context");

const esc = (s) => `"${String(s ?? "").replace(/"/g, '""')}"`;
const NOTE = "AI の下書き・母語話者の確認なし";
mkdirSync(outDir, { recursive: true });

let files = 0;
for (const { code, name } of langs) {
  if (code === "ja") continue; // 日本語は基準
  const dict = load(code);
  const header = ["種別", "キー", "使われる場面", "日本語（原文）", "English（参考）", `現在の訳（${name}。${NOTE}）`, "修正案（直す行だけ）", "コメント"];
  const rows = Object.keys(ja).map((k) => ["画面", k, ctx[k], ja[k], en[k], dict[k], "", ""]);
  const csv = "\uFEFF" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n") + "\r\n";
  writeFileSync(`${outDir}${code}.csv`, csv);
  files++;
}
console.log(`${files} 言語の対訳表を docs/translation-review/ に書いた（1 言語あたり ${Object.keys(ja).length} 行）`);
