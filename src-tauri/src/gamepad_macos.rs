//! mac のゲームパッド読み取り。WKWebView は汎用 HID パッドを `navigator.getGamepads()` へ出さない
//! ことがある（BUFFALO BGC-FC801 で確認）ので、IOKit HID を読んで UI へ渡す。
//! ここでは状態を組み立てるだけで、キーへの変換は `ui/gamepad.js`。

use std::collections::{HashMap, HashSet};
use std::time::{Duration, Instant};

use gilrs_core::{EventType, Gilrs};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

// gilrs-core の EvCode は (usage page << 16) | usage
const AXIS_X: u32 = 0x0001_0030;
const AXIS_Y: u32 = 0x0001_0031;
const HAT_X: u32 = 0x0001_0039;
const HAT_Y: u32 = 0x0001_003a;
const PAGE_BUTTON: u32 = 9;
// ボタンページではなく Generic Desktop ページで届く十字キーと Start・Select
const DPAD_UP: u32 = 0x0001_0090;
const DPAD_DOWN: u32 = 0x0001_0091;
const DPAD_RIGHT: u32 = 0x0001_0092;
const DPAD_LEFT: u32 = 0x0001_0093;
const START: u32 = 0x0001_003d;
const SELECT: u32 = 0x0001_003e;

/// 軸のイベントを束ねて待つ時間。X と Y は別々に届くので、1件ずつ渡すと
/// 斜め入力の途中の状態が「上」や「右」として送られてしまう
const AXIS_SETTLE: Duration = Duration::from_millis(8);

/// ブラウザの `Gamepad` と同じ形の控え
#[derive(Default, Clone, PartialEq, Serialize)]
struct Snapshot {
    index: usize,
    axes: [f32; 2],
    buttons: Vec<bool>,
}

#[derive(Default)]
struct Pad {
    stick: [f32; 2],
    hat: [f32; 2],
    dpad: [bool; 4], // 上・下・右・左
    buttons: Vec<bool>,
}

impl Pad {
    fn button(&mut self, code: u32, pressed: bool) {
        // 標準配列の番号に合わせて、Select は 8、Start は 9
        let index = match code {
            DPAD_UP | DPAD_DOWN | DPAD_RIGHT | DPAD_LEFT => {
                self.dpad[(code - DPAD_UP) as usize] = pressed;
                return;
            }
            SELECT => 8,
            START => 9,
            _ => {
                // HID のボタン番号は 1 始まり。上限は壊れた記述子への備え
                let (page, usage) = (code >> 16, (code & 0xffff) as usize);
                if page != PAGE_BUTTON || !(1..=64).contains(&usage) {
                    return;
                }
                usage - 1
            }
        };
        if self.buttons.len() <= index {
            self.buttons.resize(index + 1, false);
        }
        self.buttons[index] = pressed;
    }

    fn axis(&mut self, code: u32, value: i32, min: i32, max: i32) {
        let v = if max > min { (value - min) as f32 / (max - min) as f32 * 2.0 - 1.0 } else { 0.0 };
        match code {
            AXIS_X => self.stick[0] = v,
            AXIS_Y => self.stick[1] = v,
            // ハットは -1・0・1 がそのまま届く
            HAT_X => self.hat[0] = value as f32,
            HAT_Y => self.hat[1] = value as f32,
            _ => {}
        }
    }

    /// 十字キー（ハット・方向ボタン）が入っている間は、スティックより優先する
    fn snapshot(&self, index: usize) -> Snapshot {
        let [up, down, right, left] = self.dpad.map(|p| f32::from(u8::from(p)));
        let cross = [self.hat[0] + right - left, self.hat[1] + down - up];
        let axes = if cross == [0.0; 2] { self.stick } else { cross };
        Snapshot { index, axes, buttons: self.buttons.clone() }
    }
}

pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || {
        let mut gilrs = match Gilrs::new() {
            Ok(g) => g,
            Err(e) => {
                eprintln!("ゲームパッドを読めません: {e}");
                return;
            }
        };
        let mut pads: HashMap<usize, Pad> = HashMap::new();
        let mut sent: HashMap<usize, Snapshot> = HashMap::new();
        let mut pending = HashSet::new(); // 軸が動いて、まだ渡していないパッド
        let mut deadline = Instant::now();
        let mut empty = 0;
        loop {
            let wait = (!pending.is_empty()).then(|| deadline.saturating_duration_since(Instant::now()));
            let mut ready = Vec::new();
            if let Some(event) = gilrs.next_event_blocking(wait) {
                empty = 0;
                let pad = pads.entry(event.id).or_default();
                match event.event {
                    EventType::ButtonPressed(code) => pad.button(code.into_u32(), true),
                    EventType::ButtonReleased(code) => pad.button(code.into_u32(), false),
                    EventType::AxisValueChanged(value, code) => {
                        let (min, max) = gilrs
                            .gamepad(event.id)
                            .and_then(|g| g.axis_info(code))
                            .map_or((-1, 1), |i| (i.min, i.max));
                        pad.axis(code.into_u32(), value, min, max);
                        if pending.is_empty() {
                            deadline = Instant::now() + AXIS_SETTLE;
                        }
                        pending.insert(event.id);
                    }
                    // 押したまま抜かれても、押しっぱなしで残さない
                    EventType::Disconnected => *pad = Pad::default(),
                    _ => continue, // 接続など
                }
                // ボタンは束ねない（押して離すまでが消えないように）
                if !matches!(event.event, EventType::AxisValueChanged(..)) {
                    pending.remove(&event.id);
                    ready.push(event.id);
                }
            } else if wait.is_none() {
                // 期限なしで何も返らないのは、gilrs の読み取りスレッドが終了したとき
                // （HID を開けない等）。空回りで CPU を使い切らないように抜ける
                empty += 1;
                if empty >= 100 {
                    eprintln!("ゲームパッドの読み取りが止まりました");
                    return;
                }
            }
            // 軸のイベントが途切れなくても、期限が来たら渡す
            if Instant::now() >= deadline {
                ready.extend(pending.drain());
            }
            for id in ready {
                let now = pads[&id].snapshot(id);
                if sent.get(&id) != Some(&now) {
                    let _ = app.emit("pad", &now);
                    sent.insert(id, now);
                }
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn buttons_are_zero_based() {
        let mut pad = Pad::default();
        pad.button(0x0009_0002, true);
        assert_eq!(pad.snapshot(0).buttons, [false, true]);
        pad.button(0x0009_0002, false);
        assert_eq!(pad.snapshot(0).buttons, [false, false]);
        pad.button(0x000c_0001, true); // 知らないページは数えない
        assert_eq!(pad.buttons.len(), 2);
        pad.button(START, true);
        assert_eq!(pad.buttons.len(), 10);
        assert!(pad.buttons[9]);
    }

    #[test]
    fn axes_are_normalized_and_hat_wins() {
        let mut pad = Pad::default();
        pad.axis(AXIS_X, 0, 0, 255);
        pad.axis(AXIS_Y, 128, 0, 255);
        let [x, y] = pad.snapshot(0).axes;
        assert_eq!(x, -1.0);
        assert!(y.abs() < 0.01);
        pad.axis(HAT_Y, 1, -1, 1);
        assert_eq!(pad.snapshot(0).axes, [0.0, 1.0]);
        pad.axis(HAT_Y, 0, -1, 1);
        assert_eq!(pad.snapshot(0).axes[0], -1.0);
    }

    #[test]
    fn dpad_buttons_become_axes() {
        let mut pad = Pad::default();
        pad.button(DPAD_UP, true);
        assert_eq!(pad.snapshot(0).axes, [0.0, -1.0]);
        pad.button(DPAD_RIGHT, true);
        assert_eq!(pad.snapshot(0).axes, [1.0, -1.0]);
        pad.button(DPAD_UP, false);
        pad.button(DPAD_RIGHT, false);
        assert_eq!(pad.snapshot(0).axes, [0.0, 0.0]);
    }
}
