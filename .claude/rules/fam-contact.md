---
paths:
  - "fam-contact-calc.js"
  - "fam-contact-pick.js"
  - "fam-contact-pick.css"
  - "su-fam-order-badge.js"
  - "resident-master-edit.js"
  - "su-res-read.js"
  - "resident-master-boot.js"
  - "accident-report.html"
  - "hospital-visit.html"
  - "hospital-visit-calc.js"
  - "genogram.html"
  - "geno-fam.js"
  - "geno-fam-calc.js"
  - "rm-genofam.js"
  - "index.html"
  - "check/unit/fam_contact_test.js"
  - "check/unit/geno_fam_calc_test.js"
---

# 家族の連絡の順番 の決まり（2026-12-13 本人指示・文と位置・選択肢・札の文と数え方は仮置き）

- 入居者マスタの家族の欄の1人ずつに、連絡の順番 contactOrder（'1'〜'3' か空）・つながりやすい時間帯 contactTime（40字まで）・連絡の方法 contactMethod（20字まで・選択肢は `fam-contact-calc.js` の METHODS・選択肢に無い前の値は消さずに出す）を持つ。1番〜3番は1人ずつで、同じ番号が2人・氏名の無い人の番号は保存の前に止める（`FamContactCalc.check`）。読み方は入居者マスタの GAS の `_famNorm`（care-backend の master.gs）と `su-res-read.js` の写しが同じで、古い画面・一括編集・家族構成図からの反映で3項目の無い行が届いた時は、GAS が同じ氏名の今の行から3項目を引き継ぐ（`_famCarry`）。
- 事故報告書の「家族等への報告」と受診連絡の「家族への連絡」の上に候補の箱（`fam-contact-pick.js`）を置く。押した時だけ家族の欄（getSection の family・新しい保存先では res_family_get）を読み、1番→2番→3番→順番なしの順に並べる。電話番号は箱の中にだけ出し、選んだ時に渡す値・欄に入る文・報告・受診の記録・一覧・紙には入れない。読んだ家族の欄はメモリだけで端末に残さない。現場の端末・方を選んでいない時は読まない。遅れた答え・別の方の答えは捨てる。箱は印刷に出さない。1番の決まっていない時は箱に「決まっていません」と出す。
- 事故報告書は選んだ方の続柄に丸を付け（`relKind`・決まった続柄の選択肢に無い時は「その他」と続柄）、報告の年月日が空の時は今日を入れる。受診連絡は「家族への連絡」（family_contact・400字まで・共通 DB 統合 0215 の hv_visits の列）に「1番 続柄 氏名（方法・時間帯）」の1行を足す。手紙の紙には出さない。
- 家族構成図は連絡の3項目を連絡先と同じく画面のメモリだけで直し、図の文書・端末の控えに書かない。違いは「入居者マスタの家族」の窓に出し、直しの候補（geno_fam_proposals）として送る。0215 より前に送った4項目だけの候補は4項目だけで比べて当て、送り直す時も4項目のまま送る（`GenoFamCalc.hasContact`・`wire`）。
- メニューの「入居者マスタ」のタイルに、事務所の端末で管理者としてログインしている時だけ「連絡の順番なしn人・家族の欄が空m人（m/d時点）」の札を出す（`su-fam-order-badge.js`・共通 DB 統合 0215 の res_fam_order_count・管理者だけ・人数と日付だけ・端末に残さない・0人・読めない・口が無い時は出さない・今日やることの帯には入れない）。数えるのは在籍（入院中を含む・不明は除く）の方で、家族の欄に1人以上いて1番が誰にも無い方と、家族の欄が空の方を別に数える。
- 配る順: 流す時は共通 DB（統合 0215）と保存の口 res-write（入居者マスタの GAS の写し）を先に、画面を後に配る。戻す時は画面を先に戻し、戻しの SQL を後に流す（戻しの SQL は受診連絡の保存の口が family_contact を受けたまま残す）。家族構成図の候補は連絡の3つが空なら4項目で送る（`GenoFamCalc.wire`）。家族構成図からの反映は、当てると連絡の順番が重なる時は書かずに止める（`rm-genofam.js`）。一括編集は氏名が同じ時だけ連絡の3つを引き継ぐ。メニューの札（`.fodue`）は札の付け直しで外さず、今日やることの帯に拾わない。
- 試験は `check/unit/fam_contact_test.js`・`check/unit/geno_fam_calc_test.js` の 8・care-backend の入居者マスタの GAS の家族の連絡の試験と、共通 DB の 0215 の試験。
