---
paths:
  - "supplies*"
  - "sup-invoice-calc.js"
  - "check/unit/sup_invoice_calc_test.js"
  - "su-facility.js"
  - "check/facility-secret-check.mjs"
  - "check/unit/facility_secret_check_test.js"
  - "check/unit/facility_values_test.js"
  - "facility-profile.sample.json"
  - "施設の導入手順.md"
---
# 消耗品管理の明細の登録番号と税率ごとの合計 の決まり（CLAUDE.md から移した・文は一字一句そのまま・2026-12-11）

- 施設情報の invoiceNo（適格請求書発行事業者の登録番号・任意）は「T と13桁の数字」で書き、入っている時だけ消耗品管理の明細・料金表の発行者の欄に「登録番号 T…」の1行を出す。読む部品（su-facility.js）と貼る前の確かめ（check/facility-secret-check.mjs）は同じ読み方（空白・ハイフンを除き、全角の英数字を半角に直す）で、形が違えば確かめが止める。登録番号が入っている施設だけ、消耗品管理の明細の表の下に税率ごとの合計（税込）と消費税額（1枚の紙・税率ごとに1回だけ切り捨て・supplies-calc.js の taxSummary）を出し、軽減税率（8%）の品目に ※ を付ける。税率の分からない品目は 10% に混ぜない（本人指示 2026-12-08・切り捨ては仮置き）。
- 締めた月の明細の画面に「ご家族向けの請求書（PDF）と渡した控え」を出す（事務所の端末だけ・画面だけで印刷しない）。PDF は入居者ごとに1人1ファイル（全員分も1人ずつ・別のご家族の分を1つのファイルに混ぜない）を、その月の全部の出庫（上の絞り込みに関係なく・共用は入れない）から、端末の中で canvas に描いて同梱の jsPDF に貼って作り、ダウンロードするだけで、どこにも送らない・置かない・端末に控えない（blob の URL はすぐ戻す）。数字・登録番号・振込先の出し分けは明細の紙と同じ関数（billRows・billTotal・taxSummary・issuerLines・billBankText）。割り付けと控えの読み方は `sup-invoice-calc.js`（試験は `check/unit/sup_invoice_calc_test.js`）。作れるのは、締めた月・読み込んだ月が選んだ月と同じ・台帳が動いて古くなっていない時だけで、氏名が引けない方・金額の無い行がある方は作らずに理由を出す。PDF を作ることと「渡した」の記録は別の操作で、控え（渡し方＝手渡し・郵送・メール・渡した日・その時の額）は共通 DB（統合 0195 の sup_handover_list・put・void・事務所・管理者だけ・足すだけで取り消しも1行）にだけ残し、氏名は持たない。控えの関数が無い・ログインしていない・断られた時は控えの欄だけを止めて PDF は作れるまま。月を変えた・読み直した後の答えと作りかけの PDF は世代で捨てる（本人指示 2026-12-12・文と位置・ファイル名・宛名の書き方は仮置き）。
