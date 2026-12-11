---
paths:
  - "supplies*"
  - "su-facility.js"
  - "check/facility-secret-check.mjs"
  - "check/unit/facility_secret_check_test.js"
  - "check/unit/facility_values_test.js"
  - "facility-profile.sample.json"
  - "施設の導入手順.md"
---
# 消耗品管理の明細の登録番号と税率ごとの合計 の決まり（CLAUDE.md から移した・文は一字一句そのまま・2026-12-11）

- 施設情報の invoiceNo（適格請求書発行事業者の登録番号・任意）は「T と13桁の数字」で書き、入っている時だけ消耗品管理の明細・料金表の発行者の欄に「登録番号 T…」の1行を出す。読む部品（su-facility.js）と貼る前の確かめ（check/facility-secret-check.mjs）は同じ読み方（空白・ハイフンを除き、全角の英数字を半角に直す）で、形が違えば確かめが止める。登録番号が入っている施設だけ、消耗品管理の明細の表の下に税率ごとの合計（税込）と消費税額（1枚の紙・税率ごとに1回だけ切り捨て・supplies-calc.js の taxSummary）を出し、軽減税率（8%）の品目に ※ を付ける。税率の分からない品目は 10% に混ぜない（本人指示 2026-12-08・切り捨ては仮置き）。
