---
paths:
  - "hospital-visit*"
  - "hv-med-*"
  - "rm-hvmed.js"
  - "check/unit/hospital_visit_*"
  - "check/unit/hv_med_*"
  - "check/unit/menu_due_badge_test.js"
---
# 受診連絡 の決まり（2026-12-08 CLAUDE.md §3 から移した・文は一字一句そのまま）
このファイルは、上の paths のファイルを Read・Edit・Write した時に読まれる。grep・sed だけで触る時は、触る前にこのファイルを読む。全画面に効く決まり（§1・§2・§4〜§10 と §3 の横断の項目）は CLAUDE.md にある。

- 受診連絡の部品と試験（CLAUDE.md §3 の表から移した・外部の AI への送り方を決めた1句だけは CLAUDE.md の表に残し、ここからは除いた）: `hospital-visit.html`（外の病院へ受診する時の手紙＝身体状況のご報告（A4 縦・SUPrint の letter）と受診の結果を、左に前回の受診と服薬中の薬を出して見比べながら書く・事務所PCで事務所・管理者だけ・入居者の名簿と医療の欄は SUResRead で読み端末に残さない・保存先は共通 DB（統合 0137）だけ）・`hospital-visit-calc.js`（設定の既定・前回の選び方・薬の塊・病院の候補・保存前の確かめ・手紙の紙の純関数。試験は `check/unit/hospital_visit_calc_test.js`）・`hv-med-calc.js`（受診の結果の薬の変更を入居者マスタへ「反映の候補」として渡す形・今の定期薬からの直し案・反映記録の行・印の純関数。試験は `check/unit/hv_med_calc_test.js`）・`rm-hvmed.js`（入居者マスタの「🏥 受診の結果の薬」の窓。画面の試験は `check/unit/hv_med_page_test.js`・決まりは `.claude/rules/resident-master.md`）。`hv-med-alert.js`（受診の結果で新しく入る行の知らせの印＝同じ成分・同じ働きの重なり・飲み合わせ・腎機能で量に注意の薬。印の元の表（添付文書（PMDA）か施設の表・欄・確かめた日）と純関数。知らせだけ。試験は `check/unit/hv_med_alert_test.js`）。渡した候補の置き場は共通 DB（統合 0158）
- 注意の表（`hv-med-alert.js`）は版と、薬剤師が表全体を確かめた日・確かめた人（REVIEW の version・checked・by）を持つ。確かめた人は役割の名前（薬剤師・管理薬剤師）だけ（実名を書かない）で、確かめていない間は日付と人を空にする。見直しの日数は、確かめた日と各決まりの src.checked のいちばん古い日から数え、180日を過ぎたら（181日目から）メニューの「受診連絡」のタイルに管理者だけの赤の札「注意の表：確かめてからn日」、確かめがまだの間は「注意の表：薬剤師の確かめがまだ」を出す。受診連絡の画面がその日（reviewBase）を控え hv_menu_due の tbl に書き、メニューは読むだけ。入居者マスタの「🏥 受診の結果の薬」の窓には表の版・確かめた日・確かめた人の1行と、閉じた折りたたみ「注意の表を全部見る」（表の決まりを全部・印の箱の外・tableRows）を出す（試験は `check/unit/hv_med_alert_test.js`・`check/unit/menu_due_badge_test.js`・本人指示 2026-12-09・札の文は仮置き）。
- 受診の結果の「次回の受診日」（next_date）と、手紙を書いた先の受診日（結果がまだのもの）から、今日以降の受診の予定の日付だけ（`hospital-visit-calc.js` の upcoming・同じ方の同じ日は1件・同じ方の同じ病院の同じ科に、受診日がその日以降の記録か、後の受診で次回の受診日を決め直した記録がある時だけ前の次回の受診日を数えない（手紙だけの記録・臨時の受診・別の科では消さない）・500件まで・氏名・番号・病院名は入れない）を控え hv_menu_due の next に書き、メニューが今日の日付で数えて、今日から7日後までを「7日以内の受診n」として受診連絡のタイルの札に足す（試験は `check/unit/hospital_visit_calc_test.js`・`check/unit/menu_due_badge_test.js`・本人指示 2026-12-09・数え方と文は仮置き）。
