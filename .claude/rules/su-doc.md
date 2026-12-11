---
paths:
  - "su-doc*"
  - "check/unit/su_doc_*"
  - "check/unit/admission_docs_live_test.js"
  - "staff-master*"
  - "admission-flow*"
  - "shadow-check*"
---
# 職員マスタ・入居申込・調整の添付書類 の決まり（CLAUDE.md から移した・文は一字一句そのまま・2026-12-11）

- 職員マスタ・入居申込・調整の添付書類は、スイッチ docs が入で、データベースの印（統合 0065 の doc_mode）がその種類を切り替えた後と答え、事務所・管理者としてログインしている時だけ、`su-doc-live.js` が新しい保存先で置く・開く・消す・一覧を作る（Google ドライブへは GAS が1時間ごとに写し返す）。それ以外の時は今までどおり Google へ送る（切り替えた後の Google は書類の出し入れを自分で断る）。職員マスタの正本を写しの期間へ戻すのは、職員マスタの書類を戻した後だけ（データベースが断る・代表者の決定 2026-11-05）。入居申込・調整の添付書類は新しい保存先の非公開の置き場（doc-files）だけで扱い、使えない時（ログインしていない・使えないアカウント・切り替えた後でない）も Google へ送らずに断る（`SUDocLive.adm` の liveOnly・画面は Google ドライブを開くリンクを出さない・「開く」は PDF・JPEG・PNG だけ）。切り替える前に Google ドライブだけに入れた書類は、管理者（2段階認証）が同期の窓の「Google ドライブに残っている書類」で目録と台帳の id（統合 0174 の doc_drive_ids）を比べて一覧にし、選んだ書類だけを取り出してドライブの id のまま台帳へ足す（doc_adopt・写し返しが二重に作らない）。ドライブの書類は消さない・動かさない。職員マスタは今までどおり（本人指示 2026-12-07・試験は `check/unit/su_doc_adopt_test.js`・`check/unit/admission_docs_live_test.js`）。
