# 訳の確認用の対訳表 / Translation review sheets

Lockstep の画面の訳（**AI の下書きで、母語話者の確認は受けていません**）を、母語の方に確認してもらうための表です。誤りに気づいたら、**修正案を issue か Pull Request で教えてください**。
These sheets list Lockstep's on-screen translations. **They are AI drafts and have not been reviewed by native speakers.** If you notice a mistake, please send a correction by issue or pull request.

- 言語ごとに 1 ファイル（`<言語>.csv`。日本語は基準なので無し）。列は 種別・キー・使われる場面・日本語（原文）・English（参考）・現在の訳・修正案・コメント。Excel・Numbers で開けます。
  One file per language (no file for Japanese, the base). Columns: type, key, where it is used, Japanese (original), English (reference), current translation, suggested fix, comment. Opens in Excel / Numbers.
- 直したい行の「修正案」だけを書いてください。`{n}`・`{host}` のような波括弧の部分は値が入る場所なので、そのまま残してください。
  Fill in "suggested fix" only for rows you want to change. Keep the `{n}` / `{host}` parts as they are: values are inserted there.
- 反映の仕方: 画面の辞書は `ui/i18n/<言語>.json`。表は `npm run review:csv` で作り直します（**表は手で直さないでください**）。
  How it is applied: the dictionaries live in `ui/i18n/<language>.json`. The sheets are regenerated with `npm run review:csv` (**do not edit the sheets by hand**).
