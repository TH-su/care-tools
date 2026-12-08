---
paths:
  - "hospital-visit*"
  - "hv-med-*"
  - "rm-hvmed.js"
  - "check/unit/hospital_visit_*"
  - "check/unit/hv_med_*"
---
# 受診連絡 の決まり（2026-12-08 CLAUDE.md §3 から移した・文は一字一句そのまま）
このファイルは、上の paths のファイルを Read・Edit・Write した時に読まれる。grep・sed だけで触る時は、触る前にこのファイルを読む。全画面に効く決まり（§1・§2・§4〜§10 と §3 の横断の項目）は CLAUDE.md にある。

- 受診連絡の部品と試験（CLAUDE.md §3 の表から移した・外部の AI への送り方を決めた1句だけは CLAUDE.md の表に残し、ここからは除いた）: `hospital-visit.html`（外の病院へ受診する時の手紙＝身体状況のご報告（A4 縦・SUPrint の letter）と受診の結果を、左に前回の受診と服薬中の薬を出して見比べながら書く・事務所PCで事務所・管理者だけ・入居者の名簿と医療の欄は SUResRead で読み端末に残さない・保存先は共通 DB（統合 0137）だけ）・`hospital-visit-calc.js`（設定の既定・前回の選び方・薬の塊・病院の候補・保存前の確かめ・手紙の紙の純関数。試験は `check/unit/hospital_visit_calc_test.js`）・`hv-med-calc.js`（受診の結果の薬の変更を入居者マスタへ「反映の候補」として渡す形・今の定期薬からの直し案・反映記録の行・印の純関数。試験は `check/unit/hv_med_calc_test.js`）・`rm-hvmed.js`（入居者マスタの「🏥 受診の結果の薬」の窓。画面の試験は `check/unit/hv_med_page_test.js`・決まりは `.claude/rules/resident-master.md`）。`hv-med-alert.js`（受診の結果で新しく入る行の知らせの印＝同じ成分・同じ働きの重なり・飲み合わせ・腎機能で量に注意の薬。印の元の表（添付文書（PMDA）か施設の表・欄・確かめた日）と純関数。知らせだけ。試験は `check/unit/hv_med_alert_test.js`）。渡した候補の置き場は共通 DB（統合 0158）
