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
---
# 2つ目以降の施設の公開の型と導入の手順書 の決まり（CLAUDE.md から移した・文は一字一句そのまま・2026-12-11）

- 2つ目以降の施設は、施設ごとに別の GitHub の組織を作り（同じ持ち主の下の別リポジトリは住所が同じで端末の控え・ログインが混ざるので使わない）、その組織の公開リポジトリ care-tools に、`check/facility-site/pages.yml`（公開の型・care-tools では動かさない）を写して、そのリポジトリの Secret から施設情報を配る（代表者の決定 2026-12-09）。型の施設情報の判定と配る中身は `.github/workflows/pages.yml` と一字一句同じにする（ずれると `check/unit/facility_site_template_test.js` が落ちる）。
- 上から順に行う導入の手順書とチェック表は `docs/施設の導入手順書.md`・`docs/施設の導入チェック表.md`。手順の並びは通しの試験の段の一覧（`check/facility-boot-steps.mjs` の BOOT_STEPS）と同じにし、端末に入れる控えもその一覧から取る。手順を変える時は3つを同じ PR で直す（ずれると `check/unit/facility_onboarding_docs_test.js` が落ちる・本人指示 2026-12-09）。
