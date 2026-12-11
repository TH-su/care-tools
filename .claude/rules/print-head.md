---
paths:
  - "su-print*"
  - "check/unit/print_head_stamp_test.js"
  - "care-schedule*"
  - "weight-record*"
  - "moushiokuri-viewer*"
  - "patch-calendar*"
  - "care-meeting*"
  - "ats*"
  - "daycare-roster*"
  - "support-overview*"
  - "visit-overview*"
  - "shift-*"
  - "accident-report*"
  - "equip-log*"
  - "login*"
  - "kintai*"
  - "payroll*"
  - "resident-photo*"
  - "dcr-*"
---
# 紙の見出しの右上の施設名と印刷日 の決まり（CLAUDE.md から移した・文は一字一句そのまま・2026-12-11）

- 紙の見出しの右上に施設名と印刷日を1行で出す（`su-print.js` の印 `data-su-print-head`・施設名は施設情報から・画面では出さない）。置くのは見出しの行の余りか位置を外した所だけで、本文を押し下げない。印刷日・作成日・事業所名が既にある紙は足りない方だけを出す。ボタンからの印刷は施設情報を最大3秒待ち、読めなければ「施設情報が読めません」を出して刷らない（`SUPrint.facGate`）。今は週間計画の A3 週間予定表・体重管理の測定用紙・申送ビューア・貼り薬カレンダー・担当者会議の要点・採用管理の面接予定・デイ利用表（利用登録表は表題に事業所名があるので除く）・全支援俯瞰・訪問俯瞰・過去シフト・アナライザ（別の正本から配る・2026-11-14）。試験は `check/unit/print_head_stamp_test.js`（代表者の決定 2026-11-13）。
