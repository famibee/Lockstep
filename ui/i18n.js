// 画面の多言語化。辞書は ui/i18n/<言語>.json（キー付き）。HTML は data-i18n 属性、JS は t('key', {引数}) で引く。
// 訳がなければ 英語 → 日本語 の順に落とす。言語は保存した選択 → OS の言語 → 英語 の順で決める。
// OS の言語は表示言語を決めるためだけに読み、外へは送らない。
// 言語を足すときは、この LANGS と ui/i18n/<code>.json を足す（scripts/check-i18n.mjs が食い違いを検査する）。

const LANGS = [
  { code: "ja", name: "日本語" },
  { code: "en", name: "English" },
  { code: "es", name: "Español" },
  { code: "zh-CN", name: "简体中文" },
  { code: "zh-TW", name: "繁體中文" },
  { code: "ar", name: "العربية", rtl: true },
  { code: "hi", name: "हिन्दी" },
  { code: "ko", name: "한국어" },
  { code: "fr", name: "Français" },
  { code: "pt-BR", name: "Português (Brasil)" },
];
const FALLBACK_LANGS = ["en", "ja"];
const LANG_STORAGE_KEY = "lang";

const dicts = {};
let currentLang = "en";

// OS・ブラウザの言語タグ（"zh-Hant-TW" など）を、対応する言語コードにする。なければ null
function matchLang(tag) {
  const lower = String(tag).toLowerCase();
  if (lower.startsWith("zh")) {
    // 文字体（Hans・Hant）が書いてあればそれを優先し、なければ地域で判定する
    if (/-hant\b/.test(lower)) return "zh-TW";
    if (/-hans\b/.test(lower)) return "zh-CN";
    return /-(tw|hk|mo)\b/.test(lower) ? "zh-TW" : "zh-CN";
  }
  const base = lower.split("-")[0];
  if (base === "pt") return "pt-BR";
  return LANGS.find((l) => l.code === base)?.code ?? null;
}

function detectLang() {
  const saved = localStorage.getItem(LANG_STORAGE_KEY);
  if (LANGS.some((l) => l.code === saved)) return saved;
  for (const tag of navigator.languages?.length ? navigator.languages : [navigator.language]) {
    const code = matchLang(tag ?? "");
    if (code) return code;
  }
  return "en";
}

async function loadDict(code) {
  if (dicts[code]) return;
  try {
    const res = await fetch(`i18n/${code}.json`);
    dicts[code] = res.ok ? await res.json() : {};
  } catch {
    dicts[code] = {};
  }
}

function lookup(key) {
  for (const code of [currentLang, ...FALLBACK_LANGS]) {
    const v = dicts[code]?.[key];
    if (v) return v; // 空文字は「未訳」として次の言語へ落とす
  }
  return null;
}

function hasText(key) {
  return lookup(key) !== null;
}

function t(key, args = {}) {
  const text = lookup(key) ?? key;
  return text.replace(/\{(\w+)\}/g, (m, name) => (name in args ? String(args[name]) : m));
}

function applyI18n() {
  const info = LANGS.find((l) => l.code === currentLang);
  document.documentElement.lang = currentLang;
  document.documentElement.dir = info?.rtl ? "rtl" : "ltr";
  for (const node of document.querySelectorAll("[data-i18n]")) {
    node.textContent = t(node.dataset.i18n);
  }
}

async function setLang(code, save = true) {
  await Promise.all([code, ...FALLBACK_LANGS].map(loadDict));
  currentLang = code;
  if (save) localStorage.setItem(LANG_STORAGE_KEY, code);
  applyI18n();
}

async function initI18n() {
  await setLang(detectLang(), false);
}
