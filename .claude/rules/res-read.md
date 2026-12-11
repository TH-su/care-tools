---
paths:
  - "su-res-read.js"
  - "su-kv.js"
  - "check/res-read-gas-sync.mjs"
  - "check/unit/res_read_test.js"
  - "check/unit/res_field_read_test.js"
  - "resident-master*"
  - "daycare-roster*"
  - "support-overview*"
  - "visit-overview*"
  - "weight-record*"
  - "care-schedule*"
  - "work-schedule*"
  - "facesheet*"
  - "admission-flow*"
  - "care-meeting*"
  - "training-plan*"
  - "accident-report*"
  - "hospital-visit*"
  - "check/unit/res_staterev_test.js"
---
# 入居者マスタの読み取り・名簿だけを読む画面・予定の読み取り・版数の見張り の決まり（CLAUDE.md から移した・文は一字一句そのまま・2026-12-11）

- 入居者マスタの読み取り（getRoster・getResident・getSection・getBulk・getListFull・getMedsBulk・getMealList）は、画面の読み取りの関数を `SUResRead.call`（`su-res-read.js`）に通す。スイッチ master_live が入で、データベースの印（res_mode）が切り替えた後の時だけ Supabase から読み、入居者マスタの GAS の読み取り関数の写し（コメントを除き一字一句同じ・`node check/res-read-gas-sync.mjs <master.gs>` で確かめる）で Google と同じ形の応答を作る。スイッチが入の間は、ログインしていない・断られた時に Google へ流さない（代表者の決定 2026-10-28 B・2026-10-29）。
- 名簿だけを読む画面（デイ利用表・全支援俯瞰・訪問俯瞰・ワークスケジュール・体重管理・週間計画の名簿）は、入居者マスタを切り替えた後、事務所PCで事務所・管理者としてログインしている時と、現場の端末で現場のアカウントとしてログインしている時だけ名簿を新しい保存先から読む（`SUResRead.call` の officeOnly）。現場の端末が読むのは名簿の口（res_roster）の在籍者の7項目だけで、応答は Google が現場の合言葉に返す形（getRosterSafe）にそろえ、1人ずつの記録（C 医療・D 家族）は読まない。ログインしていない・確かめられない・事務所PCの現場のアカウント・現場の端末の事務所・管理者のアカウントは今までどおり Google から読む（1時間ごとの写し返しで追いつく）。別の正本から配るワークスケジュールは、現場の端末では今までどおり Google から読む。出した時と答えの時で端末の用途（現場かどうか）が違う答えは捨てる（代表者の決定 2026-11-08 A）。
- 週間計画・ワークスケジュールの予定（週間計画・週の型・日ごと）は、現場の端末でも現場のアカウントとしてログインしていれば新しい保存先から読む（画面の通信の入口 `SUKv.call` と見るだけの読み取り `SUKv.readRouted`）。現場のアカウントが書けるのは日ごとの印とコメントだけで、週間計画・週の型は書かない。見るだけの読み取りは、ログインしていない・確かめられない・読めない時に今までどおり Google を読む（代表者の決定 2026-11-08 A・試験は `check/unit/res_field_read_test.js`）。
- 入居者マスタの版数の見張り（入居者マスタ・週間計画・体重管理・全支援俯瞰・訪問俯瞰・デイ利用表）は `SUResRead.stateRev`（`su-res-read.js`）に通す。名簿だけを読む画面と同じ決まり（事務所PCで事務所・管理者として、または現場の端末で現場のアカウントとしてログインし、入居者マスタを切り替えた後）の時だけ新しい保存先の版数（res_mode_get の stateRev・srev は 0）を読み、それ以外は Google の stateRev をそのまま聞く。ログインした後に読めない時は Google へ流さない。見張りと名簿の読み先はそろえる（週間計画の名簿の取り直しも officeOnly を通す）。別の正本から配るワークスケジュールは今までどおり Google の stateRev を聞く（代表者の決定 2026-11-07 問い6=A・2026-11-08 A・現場の端末は 2026-11-08 A）。
