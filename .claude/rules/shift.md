---
paths:
  - "shift-app*"
  - "shift-analyzer.html"
  - "shift-parse.js"
  - "check/unit/shift_*"
  - "check/unit/shift-app-view.js"
  - "check/shift_direct_e2e.mjs"
  - "staff-master.html"
---
# シフト作成・シフト分析 の決まり（2026-12-08 CLAUDE.md §3 から移した・文は一字一句そのまま）
このファイルは、上の paths のファイルを Read・Edit・Write した時に読まれる。grep・sed だけで触る時は、触る前にこのファイルを読む。全画面に効く決まり（§1・§2・§4〜§10 と §3 の横断の項目）は CLAUDE.md にある。

- シフト作成・シフト分析の部品と試験（CLAUDE.md §3 の表から移した）: `shift-app.html` `shift-analyzer.html` `staff-master.html`。シフト作成とシフト分析は、勤務表の解析（勤務記号の読み取り・1か月の時間の計算・常勤換算と特定事業所加算の数え方）を共通の部品 `shift-parse.js` から読む（正本はシフト作成の src/logic の3つ・版は中身の指紋の頭12字・2画面は同じ版を読む。部品の中身が公開中と違う時は deploy.sh が2画面と部品を1つの PR で配り、deploy-analyzer.sh だけでは配らない。部品が読めない時は画面が職員向けの1文を出して止まる。切り出す試験は1枚に区切りが無ければ部品から読む・同じ版を読むことは `check/unit/shift_fte_copy_same_test.js`。月の途中の入退職の常勤換算は標準様式1 の「常勤の従業者は実人数」に合わせ、試験 `check/unit/shift_tokutei_value_test.js` の規則7に出典を書く・本人指示 2026-12-05）。シフト作成は、画面の中の大きなスクリプトを機能ごとの部品 `shift-app-symbols.js`（記号）・`shift-app-sync.js`（同期）・`shift-app-print.js`（印刷）・`shift-app-grid.js`（勤務表）へ出し、ほかの業務画面と同じ同時読み込みの指示に載せて読む（版は中身の指紋の頭12字・deploy.sh が画面と部品を1つの PR で配る・部品が欠けた時は画面が職員向けの1文を出す・試験は部品を元の位置へ戻した形（`check/unit/shift-app-view.js`）を読む・本人指示 2026-12-07）。シフト作成の配信は、見出しが共通の型（hdr・topbar）を持つ・画面の中と画面の部品の esc の定義が1つ（正本 src/logic/esc.js・画面ごとの包みや別名を置かない）・商用の点（静的）の合計が前の配信より下がらない、の3つを `check/unit/shift_app_deploy_test.js` で確かめ、落ちた配信は取り込まない（本人指示 2026-12-06）
- シフト作成の編集用タブは編集の履歴でもあるので、確定版（予定）で直した分を編集用タブへ自動では入れない。タブを開く・読み直す・「元に戻す」では編集用へ何も書かず、編集用の説明に「入れていないマスの数」を出すだけにする。編集用へ入れるのは、確定を押した時の窓で人が「確定版の直しを入れる」を選んだ時だけ（2026-12-24 の「編集用を開いた時に入れる」を置き換え・確定版の直しを次の確定で黙って消さない決まりは残す）。通し試験は `check/shift_direct_e2e.mjs`（本人指示 2026-12-30・説明の文と、窓で編集用の触っていないマスも聞くことは仮置き）
