# Lockstep — 開発時の留意事項

ノベルゲームを複数機器で一手ずつ同時に進め、画面を目視で見比べるための自分用の治具。使い方は `README.md`。
経緯・未完了事項は `TODO.md`。ここには、何度も踏みそうな作業上の知見だけを置く。
旧 Afterlife（汎用リモート操作ツール）を、完成が見えなくなったため最小構成で作り直したもの。

## mac↔Windows の2環境（Syncthing）

共通の決まりは skill: `win-mac-env`。Win 実機でしか確かめられない検証は Win 側セッションへ依頼する。
Windows 向けのビルドは Windows 上でする（クロスコンパイルはしない）。

## 開発時の注意

- **版の管理とリリースは release-please**（`release-please-config.json`）。`feat`・`fix` のコミットの1行目がリリースノートに載る。
  版（`package.json`・`tauri.conf.json`）と `CHANGELOG.md` は、手で書き換えない。
- **Rust は rustup 版を使う**。PATH では Homebrew 版が先に来る。Windows 向け型検査は `PATH="$HOME/.cargo/bin:$PATH"` を付ける（`build:mac-universal` はスクリプト内で指定済み）。
  Windows 向け型検査は `llvm-rc`（`/usr/local/Cellar/llvm/<版>/bin`）も PATH に要る。
- **画面の文言は `ui/i18n/<言語>.json`**（日本語が基準。HTML は `data-i18n`、JS は `t('key', {引数})`）。文言を足したら全言語と `_context.json` に足し、`npm test` で抜けを検査する。
  Rust は文言を持たず、失敗は種類＋事実（`{kind, detail}`）で返す。表示文は辞書の `err.<kind>`。言語の追加は `ui/i18n.js` の `LANGS` にも足す。
  訳を足す・直すときは用語集 `ui/i18n/glossary.json` を見て、同じ語は同じ訳にする。
  **画面の辞書を直したら `npm run review:csv` で対訳表（`docs/translation-review/`）を作り直す**（表は手で直さない。母語話者の修正は issue・PR で受ける方針）。
- **mac のローカルネットワーク許可は、版を入れ替えると外れる（ad-hoc 署名のため）**。`signingIdentity: "-"` は版をまたぐ安定した designated requirement を持たず、
  別アプリ扱いになる。許可ダイアログも出ず、一覧への手動追加が要る。実験（2026-12-20）: 自己署名証明書（キーチェーンアクセスの「コード署名」、
  DR は `identifier … and certificate leaf = H"…"`）で署名すると、許可ダイアログが出て「許可」で一覧に入り、版を入れ替えても許可が引き継がれた（ユーザーが確認）。許可はバイナリではなく署名に紐づく。
  配布先の利用者は自己署名の証明書を信頼できないので効かず、開発者だけが不便を忘れてしまうため、署名は ad-hoc のまま戻した。
  本格的に直すなら Apple Developer ID（年 99 USD、Team ID が同じなら証明書を更新しても DR は変わらない見込み）。
  `tccutil reset` ではローカルネットワークの許可を消せない。一覧の実体は `/Library/Preferences/com.apple.networkextension.plist`（`NEPathRule` の配列。許可なら `DenyMulticast=False`）で、
  Chrome の更新で `code_sign_clone` の一時パスごとに増える。削った plist を作れたが、フルディスクアクセスを与えた sudo でも書き込みは拒否された（SIP）。設定画面は複数選択・`+`/`−` も効かない版があり、個別に消せない。
- **`CARGO_TARGET_DIR` に相対パスを渡さない**。Tauri は `src-tauri/` で cargo を動かすので `src-tauri/src-tauri/target/` ができる（gitignore の対象外になる）。
- **`ui/` の変更は自動反映されない**。`devUrl` を使わず `frontendDist` を埋め込んでいるため、`ui/` を編集したら `cargo build` をやり直す。
  JS だけ直してアプリを再起動しても古いコードのまま。
- **mac で入力注入が効かないときは、まず Deskflow を疑う**。マウスが別の画面にある間、HID 層へ送った合成入力は黙って捨てられる
  （権限は正常・エラーなし）。`CGGetEventTapList` で `deskflow-core` のタップを確認できる。Lockstep 自体はセッション層送出で回避済みだが、
  検証用の別ツール（enigo、`CGEventPost(kCGHIDEventTap)`）は影響を受ける。
- 自動検証は `--autosend`（デバッグビルドのみ）で親機から操作を流し、対象アプリの中身やイベントタップで結果を測る。子機を親機より先に起動する。
  起動直後の `list_windows` に対象がまだ出ないことがある（一過性。`--target` の自動選択に失敗したら「更新」ボタンで取り直せる）。
- **プロトコルを変更したら、配布済みの dmg は必ず作り直す**（`npm run build:mac-universal`）。古い dmg だと、クリック・キー自体は効くのに、
  子機→親機の結果報告だけが黙って握りつぶされ、親機画面が「受信待ち」のまま変わらない（紛らわしい症状）。dmg 内バイナリのビルド日時は
  `hdiutil attach` でマウントして `stat -f "%Sm" <バイナリ>` で確認できる。
- **mac で画面を撮って GUI を操作するときは座標を換算する**。`screencapture` は物理ピクセル（Retina は論理の2倍）、
  `osascript` の `click at` は論理座標。画像を縮小して読んだ場合は、その縮小率も戻す。
- **mac の入力ソースが日本語（かな）だと、注入したキーが変換される**（"a" が "あ"、Enter が変換確定）。英数入力に切り替えて確かめる。
- **Win 実機の Avast CyberCapture**: 署名なしの新しい exe を作るたびに対象になりうる。開発中の頻繁な再ビルド自体もリスク（PC フリーズを起こした）。
  除外設定の変更は、ユーザー自身の判断が要る。Win 側セッションからは変更しない。
  - 2026-12-15: 通知機能の確認で、新しい exe を起動した直後に CyberCapture の検査で画面が真っ白のまま止まり、タスクマネージャーでも終了できなくなった。
    原因は、署名なしの exe がビルドのたびに「未知のファイル」になること（推測。Avast の検知理由は未確認）。
  - 方針: 確認は mac を主にする。ロジックは `cargo test` で確かめ、起動が要る Win の確認は、まとめて1回のリリースビルドで行う。
    確認のために設定ファイルの版などを書き換えて再ビルドを繰り返さない。
  - 同日、ユーザー自身が Avast の除外に `src-tauri\target` を追加したあと、`cargo clean -p lockstep` → `cargo build`（debug）で
    ハッシュの変わった exe を起動すると、止まらず正常に動いた（1回のみ。除外なしの対照は未確認で、除外のおかげとは断言できない。
    リリースビルド・インストーラーの exe は未確認）。
  - 開発時の別症状: 未知の exe は初回実行前に自動サンドボックスで評価されて保留される。`target\debug\build\…\build-script-build.exe` が対象になり、
    `cargo test` が「アクセスが拒否されました (os error 5)」で止まる（コードの不具合ではない）。例外は `target\` の 1 フォルダで足りた。
    ログは `C:\ProgramData\Avast Software\Avast\log\AvastSvc.log`。検証の出力先は `target\` 配下にしておくと `Temp` 全体を例外にせずに済む。
  - コード署名: SignPath Foundation（OSS 向け無料）は、第三者による言及など評判を求められ、個人開発では通りにくいため見送り。
    配布する exe の誤検知は、Avast へ申請できる。

## 既知の制限

- mac は入力をセッション層へ送る（`inject_macos.rs`）。HID を直接読むゲーム（IOKit・GameController 経由）には届かない可能性がある。Electron 製なら問題ない見込み。
- mac の前面化はアプリ単位。同じアプリの複数ウィンドウは撃ち分けられない。
- クリック基準が OS で違う: mac はタイトルバー込みの枠、Win はクライアント領域。位置が重要なときはフルスクリーンで動かす。
- 役割の切り替えは再起動。停止・切断の処理を持たないことで単純にしている。
- 認証なし。同じ LAN の誰でも親機に繋げ、子機は繋いだ先の操作をそのまま入れる。自宅 LAN 前提。
- 親機自身も対象を選んでいる（ローカル注入あり）と、操作の間隔を詰めすぎると取りこぼす。1 操作ごとに「対象へ前面化→注入→Lockstep へ前面復帰」が走り、
  復帰の完了前に次の操作が来ると Lockstep に届かない。実測で 2.5 秒間隔は毎回失敗、4 秒間隔は成功。自動連打・スクリプトからの連続送信では間を空ける。

## 公開しない情報

このリポジトリは Public。非公開の指示・機器固有の情報（LAN の IP など）は、git 管理外の `docs/CLAUDE.private.md` と `docs/TODO.private.md`。

@docs/CLAUDE.private.md
