---
paths:
  - "su-intro*"
  - "check/unit/su_intro_test.js"
  - "daycare-roster*"
  - "facesheet*"
  - "support-overview*"
  - "visit-overview*"
  - "overview-compare*"
  - "admission-flow*"
  - "patch-calendar*"
  - "resident-master*"
  - "weight-record*"
  - "training-plan*"
  - "supplies*"
  - "care-meeting*"
  - "staff-master*"
  - "ats*"
  - "equip-log*"
  - "help.html"
  - "kintai.html"
---
# 初回の案内の帯 の決まり（CLAUDE.md から移した・文は一字一句そのまま・2026-12-11）

- 初回の案内の帯（`su-intro.js`）は、デイ利用表・フェイスシート・全支援俯瞰・訪問俯瞰・左右比較・入居申込・調整・貼り薬カレンダー・入居者マスタ・体重管理・個別機能訓練計画書・消耗品管理・担当者会議の記録・職員マスタ・採用管理・設備・修繕の記録の見出しのすぐ下に出す（体重管理は見出しの箱に印 data-su-intro-after・個別機能訓練計画書は現場端末の止めの画面では出さない・消耗品管理は「この画面でできること」の行（印 data-su-intro-after）の下に「はじめに」と「困った時」の2行・便9 の3画面の文言も本人の決定 2026-11-02「このまま確定」）・担当者会議の記録・職員マスタ・採用管理・設備・修繕の記録の4画面は代表者の決定 2026-11-13 で文は仮置き。この4画面の「困った時」の行は使い方のその画面の節（help.html?sec=<画面>）へのリンクを含み、別のタブで開く。止めの案内（現場端末など）を出している間は出さない）。「×」で閉じたらその端末では出さない（端末に残すのは閉じた印だけ）・画面だけで印刷しない・枠（iframe）の中では出さない・現場端末でも出す。文言は su-intro.js に画面ごとに持ち、一字一句変えない（本人の決定 2026-11-02）。
