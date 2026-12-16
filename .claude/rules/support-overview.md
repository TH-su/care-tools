---
paths:
  - "support-overview.html"
  - "visit-overview*"
  - "overview-compare*"
  - "su-kv.js"
  - "su-facility.js"
  - "su-devcfg.js"
  - "check/unit/ov-view.js"
  - "check/unit/ov_*"
  - "check/unit/su_idle_test.js"
  - "check/unit/support_overview_month_test.js"
---
# 全支援 週間俯瞰・訪問俯瞰・左右比較 の決まり（2026-12-08 CLAUDE.md §3 から移した・文は一字一句そのまま）
このファイルは、上の paths のファイルを Read・Edit・Write した時に読まれる。grep・sed だけで触る時は、触る前にこのファイルを読む。全画面に効く決まり（§1・§2・§4〜§10 と §3 の横断の項目）は CLAUDE.md にある。

- 訪問 週間俯瞰は全支援 週間俯瞰の「訪問だけ」（`support-overview.html?view=visit`）として1つのファイルに入れた（本人指示 2026-12-05）。頭の1行が `?view=visit` の時だけ印 `data-ov-mode="visit"` と題を付け、本文は2つの盤面の部品を `<template>` に持って印に合う方だけを置く。訪問の盤面の見た目・印刷・データ（週間計画の予定・端末の控え vov_view）は統合の前のまま変えず、違う所の CSS は `:where()` で詳細度を変えずに書き分ける。全支援の処理は訪問の盤面で動かさず、訪問の処理（`visit-overview.js`）は全支援の盤面で動かさない。`visit-overview.html` は前の URL（ブックマーク・ホーム画面・メニュー）のための転送だけで、`#t=`（数字だけ）を渡して移る。新しく「訪問だけ」へつなぐ所は転送を通さず `support-overview.html?view=visit` へつなぐ。試験はファイルの文字でなく盤面ごとに組み直した形（`check/unit/ov-view.js`）を読み、統合の形は `check/unit/ov_visit_mode_test.js` で確かめる。
- 訪問／全支援 左右比較も全支援 週間俯瞰の「左右比較」（`support-overview.html?view=compare`）として同じファイルに入れた（本人指示 2026-12-06）。頭の1行が最上位の窓で `?view=compare` の時だけ印 `data-ov-mode="compare"` と題を付け（枠の中では受けず入れ子にしない）、本文は比較の部品の `<template>` を置く。全支援・訪問の見た目（`<style id="ovCss">`）はクラスの名前がぶつかるので比較の盤面では外し、比較の見た目（`ovCmpCss`）は比較の盤面の時だけ効かせる。全支援の処理（集計の読み込み・リンクキット）は印の無い全支援の盤面だけで動かし、比較の処理（`overview-compare.js`・左右の連動と700px以下のタブ）は比較の盤面だけで動かす。見た目・左右の枠・連動・端末の控え（ocmp_sync・ocmp_tab）・枠の中の印刷の入口を閉じることは統合の前のまま変えない。初回の案内・速さの記録・不具合の報告は前の左右比較の名前で扱う。`overview-compare.html` は前の URL のための転送だけで何も渡さない。試験は組み直した形（`ov-view.js` の compare）を読み、統合の形は `check/unit/ov_compare_mode_test.js` で確かめる。比較の盤面の最上位の窓は左右の枠を並べるだけなので、頭の1行が印 `data-su-idle` も付け、`su-kv.js`・`su-facility.js`・`su-devcfg.js` は印のある窓では何もしない（読み込まなかったのと同じ・通信は枠の中の盤面が行う・確かめで例外が出たら今までどおり動く・ほかの画面には付けない・試験は `check/unit/su_idle_test.js`・本人指示 2026-12-06）。
- 全支援 週間俯瞰の「4週を1枚」（A3 横）の紙は、週ごとに事業所ごとの枠の数・空き（その週の支援の無い時間が1時間以上・重ねた盤面と同じ computeGaps・データの無い曜日は空きにしない）・重なり（同じ方の枠が同じ曜日に時刻が重なる所・「重」の字と太枠）を出し、氏名は端末の用途にかかわらず頭の1文字だけ（敬称・かっこ書き・部屋の番号を外してから・居室は出さない）にする（`soInitial_`・`soMonthMarks_`）。いつもの「印刷」（A3 縦）と画面の表記は変えない。読むのは集計の時に読んだ分だけで、通信しない・端末に残さない。試験は `check/unit/support_overview_month_test.js`（本人指示 2026-12-16・重なりの読み方と凡例の文は仮置き）。
- 全支援・訪問の週間俯瞰の「写しから表示中」の帯は、取り直しに失敗して写しの盤面が残っている間は消さない。
