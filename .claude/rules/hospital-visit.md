---
paths:
  - "hospital-visit*"
  - "hv-med-*"
  - "rm-hvmed.js"
  - "check/unit/hospital_visit_*"
  - "check/unit/hv_med_*"
  - "check/unit/menu_due_badge_test.js"
  - "check/unit/menu_due_go_test.js"
  - "/index.html"
---
# 受診連絡 の決まり（2026-12-08 CLAUDE.md §3 から移した・文は一字一句そのまま）
このファイルは、上の paths のファイルを Read・Edit・Write した時に読まれる。grep・sed だけで触る時は、触る前にこのファイルを読む。全画面に効く決まり（§1・§2・§4〜§10 と §3 の横断の項目）は CLAUDE.md にある。

- 受診連絡の部品と試験（CLAUDE.md §3 の表から移した・外部の AI への送り方を決めた1句だけは CLAUDE.md の表に残し、ここからは除いた）: `hospital-visit.html`（外の病院へ受診する時の手紙＝身体状況のご報告（A4 縦・SUPrint の letter）と受診の結果を、左に前回の受診と服薬中の薬を出して見比べながら書く・事務所PCで事務所・管理者だけ・入居者の名簿と医療の欄は SUResRead で読み端末に残さない・保存先は共通 DB（統合 0137）だけ）・`hospital-visit-calc.js`（設定の既定・前回の選び方・薬の塊・病院の候補・保存前の確かめ・手紙の紙の純関数。試験は `check/unit/hospital_visit_calc_test.js`）・`hv-med-calc.js`（受診の結果の薬の変更を入居者マスタへ「反映の候補」として渡す形・今の定期薬からの直し案・反映記録の行・印の純関数。試験は `check/unit/hv_med_calc_test.js`）・`rm-hvmed.js`（入居者マスタの「🏥 受診の結果の薬」の窓。画面の試験は `check/unit/hv_med_page_test.js`・決まりは `.claude/rules/resident-master.md`）。`hv-med-alert.js`（受診の結果で新しく入る行の知らせの印＝同じ成分・同じ働きの重なり・飲み合わせ・腎機能で量に注意の薬。印の元の表（添付文書（PMDA）か施設の表・欄・確かめた日）と純関数。知らせだけ。試験は `check/unit/hv_med_alert_test.js`）。渡した候補の置き場は共通 DB（統合 0158）
- 注意の表（`hv-med-alert.js`）は版と、薬剤師が表全体を確かめた日・確かめた人（REVIEW の version・checked・by）を持つ。確かめた人は役割の名前（薬剤師・管理薬剤師）だけ（実名を書かない）で、確かめていない間は日付と人を空にする。見直しの日数は、確かめた日と各決まりの src.checked のいちばん古い日から数え（共通 DB の確かめた記録がある時はその日から・下の 2026-12-12 の項目）、180日を過ぎたら（181日目から）メニューの「受診連絡」のタイルに管理者だけの赤の札「注意の表：確かめてからn日」、確かめがまだの間は「注意の表：薬剤師の確かめがまだ」を出す。受診連絡の画面がその日（reviewBase）を控え hv_menu_due の tbl に書き、メニューは読むだけ。入居者マスタの「🏥 受診の結果の薬」の窓には表の版・確かめた日・確かめた人の1行と、閉じた折りたたみ「注意の表を全部見る」（表の決まりを全部・印の箱の外・tableRows）を出す（試験は `check/unit/hv_med_alert_test.js`・`check/unit/menu_due_badge_test.js`・本人指示 2026-12-09・札の文は仮置き）。
- 受診の結果の「次回の受診日」（next_date）と、手紙を書いた先の受診日（結果がまだのもの）から、今日以降の受診の予定の日付だけ（`hospital-visit-calc.js` の upcoming・同じ方の同じ日は1件・同じ方の同じ病院の同じ科に、受診日がその日以降の記録か、後の受診で次回の受診日を決め直した記録がある時だけ前の次回の受診日を数えない（手紙だけの記録・臨時の受診・別の科では消さない）・500件まで・氏名・番号・病院名は入れない）を控え hv_menu_due の next に書き、メニューが今日の日付で数えて、今日から7日後までを「7日以内の受診n」として受診連絡のタイルの札に足す（試験は `check/unit/hospital_visit_calc_test.js`・`check/unit/menu_due_badge_test.js`・本人指示 2026-12-09・数え方と文は仮置き）。
- 注意の表の確かめた記録（本人指示 2026-12-12「確かめたボタンも作る」・文と位置は仮置き）: 確かめた記録の正本は共通 DB（統合 0194 の hv_alert_reviews・hv_alert_review_get・hv_alert_review_put）で、コードの REVIEW は空のまま置き、関数がまだ無い時の古い道としてだけ読む。受診連絡の画面の見出しの近くの「注意の表」で表の全体（tableRows）と、確かめた日・役割の1行を出し、管理者と「アプリの使える人」の「薬の見直し」（yj-review）で許した事務所のアカウントだけに、確かめた人の役割（本人の申告・薬剤師・管理薬剤師）の選びと［表をすべて確かめた］を出す（押せる人は共通 DB の hv_med_can_decide が決める）。押すと確かめの窓の後に版と役割だけを送り、確かめた日（日本時間の今日）と確かめた人（ログインのメール）は共通 DB が決める。メールは画面に返さず、表は事務所・管理者も直接読めない（関数だけ）。同じ版・同じ日・同じ役割は1行だけ。読むのは今の版（VERSION）の記録で、前の版の記録だけの時は「表が新しくなりました」と出して札を出す（reviewOf）。表（GROUPS・RULES・SAME）を変えたら VERSION を上げる（`check/unit/hv_med_alert_test.js` の「表の中身と版の組」が赤くなる）。メニューの赤の札は `hospital-visit.html?view=table` を開き（index.html の legalGo）、窓を開いている間は住所に view=table を残す（閉じたら外す）。控え hv_menu_due は受診の一覧を読めた後だけ書き、確かめた記録を読む前・読めなかった時・一覧の読み直しの時は控えの今の tbl を引き継ぐ（一時の失敗で赤の札を消さない・ほかのタブの古い記録で戻さない）。記録はメモリだけで端末に残さない。入居者マスタの「🏥 受診の結果の薬」の窓も開いた時に同じ記録を読み、読めない時は「確かめた記録を読めませんでした」と出す。画面だけで印刷しない。試験は `check/unit/hv_med_alert_test.js`・`check/unit/hospital_visit_page_test.js` の 6・`check/unit/hv_med_page_test.js`・`check/unit/menu_due_go_test.js` の 1b・care-backend の hv_alert_review の試験。
- 体重管理の「見張り」から開いた時（`?from=weight`・本人指示 2026-12-18）は、手紙の本文の上に体重管理から届いた手紙の下書きを出す。受け取り方・入れ方の決まりは `.claude/rules/weight-record.md`（試験は体重の見張りの画面の試験の B）。
