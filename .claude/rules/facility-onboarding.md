---
paths:
  - "check/facility-site/**"
  - "check/facility-boot-steps.mjs"
  - "check/unit/facility_site_template_test.js"
  - "check/unit/facility_onboarding_docs_test.js"
  - ".github/workflows/pages.yml"
  - "docs/施設の導入*"
  - "check/facility_boot_e2e.mjs"
  - "施設の導入手順.md"
  - "su-menu.js"
  - "resident-master-core.js"
  - "su-resident-hop.js"
  - "check/unit/facility_has_office_test.js"
---
# 2つ目以降の施設の公開の型と導入の手順書 の決まり（CLAUDE.md から移した・文は一字一句そのまま・2026-12-11）

- 2つ目以降の施設は、施設ごとに別の GitHub の組織を作り（同じ持ち主の下の別リポジトリは住所が同じで端末の控え・ログインが混ざるので使わない）、その組織の公開リポジトリ care-tools に、`check/facility-site/pages.yml`（公開の型・care-tools では動かさない）を写して、そのリポジトリの Secret から施設情報を配る（代表者の決定 2026-12-09）。型の施設情報の判定と配る中身は `.github/workflows/pages.yml` と一字一句同じにする（ずれると `check/unit/facility_site_template_test.js` が落ちる）。
- 上から順に行う導入の手順書とチェック表は `docs/施設の導入手順書.md`・`docs/施設の導入チェック表.md`。手順の並びは通しの試験の段の一覧（`check/facility-boot-steps.mjs` の BOOT_STEPS）と同じにし、端末に入れる控えもその一覧から取る。手順を変える時は3つを同じ PR で直す（ずれると `check/unit/facility_onboarding_docs_test.js` が落ちる・本人指示 2026-12-09）。

## CLAUDE.md から移した行（2027-01-02・元の行の全文・文は一字一句そのまま。CLAUDE.md には短くした行を残している）

- 施設情報の事業所（offices）は施設が1つ必須で、訪問・通所は無い施設なら書かない（形の確かめ・公開の判定は同じ `checkFacilityProfile`）。画面は `SUFacility.has(種類)`（書いていない訪問・通所だけ false・読めない時と前の版の控えは true）で分け、通所の無い施設ではメニューのデイの区分・入居者マスタの行き先と「この方の画面」の計画書・週間計画の利用者一覧の通所の列（通所の予定がある方がいれば残す）を出さず、デイ利用表・個別機能訓練計画書は開くと「通所の事業所がありません」の帯（画面だけ）を出す。訪問の無い施設ではメニューの「週間計画俯瞰」の開く先を全支援の盤面へ替え、入居申込・調整の内部事業所に数えない。通所だけの画面の表（su-menu.js の OFFICE_OF・resident-master-core.js の office・su-resident-hop.js の kind）はそろえる（試験は `check/unit/facility_has_office_test.js`・代表者の決定 2026-12-13・帯の文と俯瞰の開く先は仮置き）。
