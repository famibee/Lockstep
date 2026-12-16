// ゲームパッド入力を、親機のキー送信（sendKey）へ変換する。
// 新しい送信経路は作らず、押された結果を既存の KeyboardEvent.code 名（ArrowUp・Enter・Escape）にして渡す。
// 変換の決まりは BlueSNovel の GamepadMng.ts に揃えてある（左スティックと十字キー → 矢印、
// 偶数ボタン → Enter、奇数ボタン → キャンセル。ただしキャンセルは Esc として送る）。

const PAD_DEAD_ZONE = 0.3;
// 一度方向が確定したら、戻る判定は緩める（ヒステリシス）。境界でスティックの値が揺れて、
// 同じ方向のキーが連続で送られるのを防ぐ。
const PAD_EXIT_ZONE = 0.2;

// 標準配列（Gamepad.mapping が "standard"）の十字キーはボタン 12〜15 で届く
const PAD_STD_DPAD = { 12: "ArrowUp", 13: "ArrowDown", 14: "ArrowLeft", 15: "ArrowRight" };

// スティックの傾きを矢印キー名にする。斜めと不感帯は ""
function padAxisToKey(x, y, zone = PAD_DEAD_ZONE) {
  const qx = Math.abs(x) < zone ? 0 : Math.sign(x);
  const qy = Math.abs(y) < zone ? 0 : Math.sign(y);
  if (qx !== 0 && qy !== 0) return "";
  if (qy < 0) return "ArrowUp";
  if (qy > 0) return "ArrowDown";
  if (qx < 0) return "ArrowLeft";
  if (qx > 0) return "ArrowRight";
  return "";
}

// ボタン番号をキー名にする。十字キー以外は、偶数が Enter（OK）、奇数が Escape（キャンセル）
function padButtonToKey(index, mapping) {
  const arrow = mapping === "standard" ? PAD_STD_DPAD[index] : undefined;
  return arrow ?? (index % 2 === 0 ? "Enter" : "Escape");
}

// 立ち上がり（押した瞬間）だけ send を呼ぶ。押しっぱなしでは再送しない（親機のキー入力の e.repeat 除外と同じ）。
// active が偽の間も状態は控える（裏で離したボタンが押されたままにならないように）
function createPadReader(send) {
  const axisKey = new Map(); // パッド番号 → 直前のスティック方向
  const buttons = new Map(); // パッド番号 → 直前のボタン押下状態

  return (index, axes, pressed, mapping, active) => {
    const prevAxis = axisKey.get(index) ?? "";
    const key = padAxisToKey(axes[0] ?? 0, axes[1] ?? 0, prevAxis ? PAD_EXIT_ZONE : PAD_DEAD_ZONE);
    axisKey.set(index, key);
    if (active && key && key !== prevAxis) send(key);

    const prev = buttons.get(index) ?? [];
    buttons.set(index, pressed);
    pressed.forEach((down, i) => {
      if (active && down && !prev[i]) send(padButtonToKey(i, mapping));
    });
  };
}

// Lockstep が前面にない間（document.hasFocus() が偽）は送らない。
// mac は WKWebView が汎用パッドを出さないことがあるので、Rust が読んだ状態を "pad" イベントで受ける
// （両方を読むと、WKWebView にも見えるパッドで二重に送る）
function startGamepad(send) {
  const read = createPadReader(send);
  if (navigator.userAgent.includes("Mac")) {
    window.__TAURI__.event.listen("pad", ({ payload: p }) =>
      read(p.index, p.axes, p.buttons, "", document.hasFocus()),
    );
    return;
  }

  function poll() {
    requestAnimationFrame(poll);
    const active = document.hasFocus();
    for (const gp of navigator.getGamepads()) {
      if (gp) read(gp.index, gp.axes, gp.buttons.map((b) => b.pressed), gp.mapping, active);
    }
  }
  requestAnimationFrame(poll);
}

if (typeof module !== "undefined") module.exports = { padAxisToKey, padButtonToKey, createPadReader };
