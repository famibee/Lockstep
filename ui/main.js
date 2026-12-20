const { invoke } = window.__TAURI__.core;
const { listen } = window.__TAURI__.event;
const $ = (id) => document.getElementById(id);

let role = null;
let target = null;
let sent = 0; // 親機が配った連番の最新
let stats = { ok: 0, fail: 0, missed: 0, first_fail_seq: null }; // この機器の累積（数え直すまで保持）
let wantedTarget = null; // 起動オプションで指定されたアプリ名
let lastOp = null; // 親機が最後に送った操作 { kind: "click"|"rightclick"|"key", code, via }。言語を切り替えても訳し直せるよう、文言でなく中身で持つ
let lastError = null; // 直近の失敗 { kind, detail }
let connInfo = null; // 子機の接続状態 { state, host, seconds }
let clientList = []; // 親機が見ている子機の一覧
let addressInfo = null; // 親機のアドレス表示 { text } か { error }
let newVersion = null; // 新しい版があれば { latest, current }
const KEY_LABEL = { ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→", Escape: "Esc" };

function el(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function opText(op) {
  if (!op) return "";
  if (op.kind === "click") return t("op.click");
  if (op.kind === "rightclick") return t("op.rightclick");
  const key = KEY_LABEL[op.code] ?? op.code;
  return op.via ? t("op.via", { key, via: t(op.via) }) : key;
}

// 失敗の種類（Rust 側が返す）を辞書の文言にする。OS のエラー文など訳さない事実は、そのまま後ろへ付ける
function errorText(e) {
  if (!e) return "";
  const key = `err.${e.kind}`;
  if (!hasText(key)) return t("err.unknown") + (e.detail ? `: ${e.detail}` : "");
  const base = t(key, { detail: e.detail ?? "", port: e.port ?? "" });
  // OS のエラー文は、辞書の文言が {detail} で受けていなければ後ろへ付ける
  return e.detail && e.kind.startsWith("inject_") && !t(key).includes("{detail}") ? `${base}: ${e.detail}` : base;
}

function statsText(s, last = null) {
  const parts = [last ? t("status.ok_last", { n: s.ok, op: opText(last) }) : t("status.ok", { n: s.ok })];
  if (s.fail) parts.push(t("status.fail", { n: s.fail, seq: s.first_fail_seq }));
  if (s.missed) parts.push(t("status.missed", { n: s.missed }));
  return parts.join(t("status.sep"));
}

// error: 失敗（{kind, detail}）か null（なし）。省略すると、前回の失敗をそのまま使う（言語切り替え時の描き直し用）
function showStatus(error) {
  if (error !== undefined) lastError = error;
  const status = $("status");
  let text = statsText(stats, lastOp);
  if (lastError) text += t("status.recent", { error: errorText(lastError) });
  status.textContent = text;
  status.classList.toggle("error", stats.fail > 0 || stats.missed > 0);
}

async function checkPermission() {
  $("permission").hidden = await invoke("check_permission");
}

async function refreshWindows() {
  const windows = await invoke("list_windows");
  if (wantedTarget) {
    const match = windows.find((w) => w.app_name.toLowerCase().includes(wantedTarget.toLowerCase()));
    if (match) await selectTarget(match);
    wantedTarget = null;
  }
  // 選択中のウィンドウが閉じられていたら選択を外す
  if (target && !windows.some((w) => w.id === target.id)) await selectTarget(null);

  const list = $("windows");
  list.replaceChildren(
    ...windows.map((w) => {
      const li = document.createElement("li");
      li.append(el("span", w.app_name || t("windows.noname")), Object.assign(el("span", `${w.width}×${w.height}`, "muted"), { dir: "ltr" }));
      li.classList.toggle("selected", target?.id === w.id);
      li.onclick = async () => {
        await selectTarget(target?.id === w.id ? null : w);
        refreshWindows();
      };
      return li;
    }),
  );
  renderHint();
}

function renderHint() {
  $("target-hint").textContent = target
    ? t("windows.selected", { app: target.app_name })
    : role === "host"
      ? t("windows.hint_host")
      : t("windows.hint_client");
}

async function selectTarget(w) {
  target = w;
  await invoke("set_target", { window: w });
  if (w) $("pad").style.aspectRatio = `${w.width} / ${w.height}`;
}

function flashPad() {
  $("pad").classList.add("flash");
  setTimeout(() => $("pad").classList.remove("flash"), 120);
}

async function sendClick(x, y, right) {
  lastOp = { kind: right ? "rightclick" : "click" };
  sent = await invoke("host_click", { x, y, right });
  flashPad();
  if (!target) showSent();
}

async function sendKey(code, via = "") {
  lastOp = { kind: "key", code, via };
  sent = await invoke("host_key", { code });
  flashPad();
  if (!target) showSent();
}

// 親機が操作専用（対象ウィンドウ未選択）のときは注入結果が来ないので、配った数をそのまま表示する
function showSent() {
  stats = { ...stats, ok: sent };
  showStatus(null);
}

function renderClients(clients = clientList) {
  clientList = clients;
  $("client-count").textContent = t("host.count", { n: clients.length });
  $("clients").replaceChildren(
    ...clients.map((c) => {
      const li = document.createElement("li");
      li.append(el("span", `${c.name} (${c.os})`));
      const delay = sent - c.seq;
      li.append(el("span", statsText(c) + (delay > 0 ? t("status.sep") + t("status.waiting", { n: delay }) : ""), c.fail || c.missed ? "error" : "muted"));
      return li;
    }),
  );
}

async function startHost(autosend) {
  $("host").hidden = false;
  try {
    addressInfo = { text: (await invoke("start_host")) ?? null };
  } catch (e) {
    let error;
    try {
      error = JSON.parse(e);
    } catch {
      error = { kind: "unknown", detail: String(e) };
    }
    addressInfo = { error };
  }
  renderAddress();
  if (addressInfo.error) return;
  let clients = [];
  await listen("clients", (e) => renderClients((clients = e.payload)));
  // 結果が返らない子機の遅れを表示するため、送信後しばらくして描き直す
  let lagTimer;
  const checkLag = () => {
    clearTimeout(lagTimer);
    lagTimer = setTimeout(() => renderClients(clients), 1500);
  };

  $("reset").onclick = () => {
    sent = 0;
    invoke("host_reset");
  };

  const pad = $("pad");
  pad.addEventListener("contextmenu", (e) => e.preventDefault());
  pad.addEventListener("mousedown", (e) => {
    if (e.button !== 0 && e.button !== 2) return;
    const r = pad.getBoundingClientRect();
    sendClick((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height, e.button === 2).then(checkLag);
  });
  window.addEventListener("keydown", (e) => {
    // 押しっぱなしの連打とショートカット（Cmd+Q 等）は送らない
    if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
    if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
    e.preventDefault();
    sendKey(e.code).then(checkLag);
  });
  pad.focus();
  startGamepad((code) => sendKey(code, "op.pad").then(checkLag));

  if (autosend) {
    const steps = autosend.split(",");
    let i = 0;
    setTimeout(function next() {
      if (i >= steps.length) return;
      const step = steps[i++].trim();
      (step === "click" ? sendClick(0.5, 0.5, false) : sendKey(step)).then(checkLag);
      setTimeout(next, 2000);
    }, 6000);
  }
}

async function startClient(host) {
  $("client").hidden = false;
  const input = $("host-input");
  input.value = host || localStorage.getItem("host") || "";

  await listen("conn", (e) => {
    connInfo = e.payload;
    renderConn();
  });
  renderConn();

  const connect = () => {
    const value = input.value.trim();
    if (!value) return;
    localStorage.setItem("host", value);
    invoke("client_connect", { host: value });
  };
  $("connect").addEventListener("submit", (e) => {
    e.preventDefault();
    connect();
  });
  connect();
}

async function start(chosen, config = {}) {
  role = chosen;
  wantedTarget = config.target || null;
  $("role").hidden = true;
  $("main").hidden = false;

  showStatus(null);
  await listen("applied", (e) => {
    const { error, stats: s } = e.payload;
    stats = s;
    showStatus(error);
  });
  await listen("stats", (e) => {
    stats = e.payload;
    showStatus(null);
  });

  $("perm-open").onclick = () => invoke("open_permission_settings");
  $("perm-check").onclick = checkPermission;
  $("refresh").onclick = refreshWindows;
  await checkPermission();
  await refreshWindows();

  if (role === "host") await startHost(config.autosend);
  else await startClient(config.host);
}

function renderAddress() {
  const node = $("address");
  const err = addressInfo?.error;
  node.classList.toggle("error", !!err);
  node.textContent = err ? errorText(err) : addressInfo ? (addressInfo.text ?? t("host.address_unknown")) : "…";
}

function renderConn() {
  const conn = $("conn");
  const { state, host, seconds } = connInfo ?? {};
  conn.classList.toggle("error", state === "retrying");
  conn.textContent = !connInfo
    ? t("conn.none")
    : state === "connected"
      ? t("conn.connected", { host })
      : state === "connecting"
        ? t("conn.connecting", { host })
        : t("conn.retrying", { host, seconds });
}

function renderUpdate() {
  const n = $("update-notice");
  n.hidden = !newVersion;
  if (!newVersion) return;
  n.textContent = t("update.text", { latest: newVersion.latest, current: newVersion.current });
  const b = document.createElement("button");
  b.textContent = t("update.open");
  b.onclick = () => invoke("open_release_page");
  n.append(" ", b);
}

// 言語を切り替えたあと、JS が組み立てている文言を訳し直す
function renderAll() {
  renderUpdate();
  if (!role) return;
  showStatus();
  refreshWindows().catch((e) => console.warn("list_windows failed", e));
  if (role === "host") {
    renderAddress();
    renderClients();
  } else {
    renderConn();
  }
}

function setupLangSelect() {
  const select = $("lang");
  select.replaceChildren(
    ...LANGS.map((l) => Object.assign(document.createElement("option"), { value: l.code, textContent: l.name })),
  );
  select.value = currentLang;
  select.onchange = async () => {
    await setLang(select.value);
    renderAll();
  };
}

initI18n()
  .then(() => {
    setupLangSelect();
    // 辞書の読み込み前に役割を選ばれると、文言が鍵名のまま残るので、ボタンは辞書の後で効かせる
    for (const button of document.querySelectorAll("[data-role]")) {
      button.onclick = () => start(button.dataset.role);
    }
    return invoke("initial_config");
  })
  .then((config) => {
    if (config.role === "host" || config.role === "client") start(config.role, config);
  });

// 新しい版の通知（通知だけ。取得・実行はしない。失敗しても黙って無視する）。
// 親機と子機で版が違うと結果報告が黙って捨てられるので、全機器で更新する
invoke("check_new_version")
  .then((v) => {
    newVersion = v || null;
    renderUpdate();
  })
  .catch((e) => console.warn("new version check failed", e));
