/*
 * kaitei-plan.js — 介護報酬の改定の予定の表と、改定までの日数・未対応の数の数え方（純関数・本人指示 2026-12-31・文と数え方は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 何がいつ変わるかの表（ITEMS）を1つだけ持ち、メニューの管理者の札（su-kaitei-badge.js）が今日の日付で数える。
 * ★ここに入れるのは日付・段階・一次資料の記号だけ。単位数・加算の率・限度額・金額は、告示が出た後も入れない。
 *   元の表は check/kaitei/kaitei-r9.md（資料の記号 D1〜 と「切り替わる日」）。毎月の読み直しで元の表の日・段階・資料が変わったら、同じ PR でここも直す。
 * ★アプリの側の対応が済んだ項目は、その PR で done を true にする（done の項目は数えない）。
 * ★この部品は時計を読まない（今日は呼ぶ側が渡す）。通信しない・端末に何も残さない・例外を外に出さない。
 *   項目の形: id／title 何が変わるか／from 変わる日／fromNote 日付の読み方の断り（無ければ ''）／stage 段階（元の表の語）／
 *     need アプリに要る物（値・数え方・様式・要件・アプリの外）／src 資料の記号／rate 単位の版（rate-versions.js の国の行）にかかわるか／done 対応が済んだか
 * ★数え方: 未対応は、done でなく need が「アプリの外」でない項目の数。「改定まで」の日は、そのうち need が「値」の項目（報酬の改定そのもの）の、今日以降でいちばん近い日。
 *   基準省令など値でない項目の日は「改定まで」に使わず、日を過ぎても残っている時に「日を過ぎた未対応」として数える。
 * 試験: check/unit/kaitei_plan_test.js
 */
(function (g) {
  'use strict';
  var ITEMS = [
    { id: 'kijun-1', title: '基準省令の一部の施行（運営基準・様式にかかわる所）', from: '2027-04-01', fromNote: '',
      stage: '予定', need: '様式・要件', src: ['D4'], rate: false, done: false },
    { id: 'hoshu-r9', title: '令和9年度の介護報酬の改定（基本の単位・加算の率・限度額）', from: '2027-06-01', fromNote: '令和9年6月等・6月1日として',
      stage: '政府決定・告示前', need: '値', src: ['D1', 'D2', 'D3'], rate: true, done: false },
    { id: 'same-building', title: '同じ建物の方への訪問・通所の数え方（減算をやめ、割合で下げる基本報酬の区分へ）', from: '2027-06-01', fromNote: '令和9年度の改定と同じ日として（項目ごとの施行の日は資料に未記載）',
      stage: '審議報告', need: '数え方', src: ['D2'], rate: true, done: false },
    { id: 'shogu-base', title: '処遇改善加算の一部を基本報酬へ入れる見直し', from: '2027-06-01', fromNote: '令和9年度の改定と同じ日として（項目ごとの施行の日は資料に未記載）',
      stage: '審議報告', need: '数え方', src: ['D1', 'D2'], rate: true, done: false },
    { id: 'taisei-kyoka', title: 'サービス提供体制強化加算（通所）の区分と要件の見直し（介護福祉士の割合の線は svc-kyoka-calc.js の TIERS だけで直す）', from: '2027-06-01', fromNote: '令和9年度の改定と同じ日として（項目ごとの施行の日は資料に未記載）',
      stage: '審議報告', need: '様式・要件', src: ['D2'], rate: false, done: false },
    { id: 'futan', title: '2割負担の対象の見直しと増える額の上限・遺族厚生年金を判定に入れる', from: '2027-08-01', fromNote: '8月1日として・施行予定',
      stage: '政府決定・告示前', need: '数え方', src: ['D3', 'D6'], rate: false, done: false },
    { id: 'home-touroku', title: '有料老人ホームの登録制（予定）', from: '2027-12-01', fromNote: '',
      stage: '予定', need: 'アプリの外', src: ['D5', 'D7'], rate: false, done: false },
    { id: 'hoshu-r10', title: '令和10年度分の引き上げ（2段目）', from: '2028-06-01', fromNote: '',
      stage: '政府決定・告示前', need: '値', src: ['D1', 'D3'], rate: true, done: false }
    , { id: 'home-shien', title: '登録施設介護支援（登録したホームの入居者向けの新しい相談支援・予定）', from: '2028-12-01', fromNote: '',
      stage: '予定', need: 'アプリの外', src: ['D5', 'D7'], rate: false, done: false }
  ];

  /* 'YYYY-MM-DD' を日の通し番号にする（UTC で数え、時差・夏時間でずれない）。形が違う・暦に無い日は null */
  function dayNo(s) {
    var m = typeof s === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
    if (!m) return null;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.toISOString().slice(0, 10) === s ? Math.round(d.getTime() / 86400000) : null;
  }

  /* 今日の時点の { next: { from, days } | null, passed, open }。open はアプリの側の対応がまだの数・passed はそのうち日を過ぎた数・
     next は次の報酬の改定（値の項目）の日。今日・表のどちらかが崩れていれば null（数を偽らない） */
  function summary(today, items) {
    var list = items === undefined ? ITEMS : items, t = dayNo(today);
    if (t === null || !Array.isArray(list)) return null;
    var next = null, passed = 0, open = 0;
    for (var i = 0; i < list.length; i++) {
      var it = list[i], n = it ? dayNo(it.from) : null;
      if (n === null || typeof it.done !== 'boolean' || typeof it.need !== 'string') return null;
      if (it.done || it.need === 'アプリの外') continue;
      open++;
      if (n < t) passed++;
      else if (it.need === '値' && (!next || n - t < next.days)) next = { from: it.from, days: n - t };
    }
    return { next: next, passed: passed, open: open };
  }

  /* 札の文。出す物が無い時は '' */
  function badgeText(s) {
    if (!s || !s.open) return '';
    /* 次の報酬の改定が無い時: 日を過ぎた項目があればその数、無ければ（先の日の数え方の項目だけが残る時）未対応の数だけを出す */
    if (!s.next) return s.passed ? '改定の日を過ぎた未対応' + s.passed + '件' : '改定の未対応' + s.open + '件';
    return (s.next.days === 0 ? '改定は今日から' : '改定まであと' + s.next.days + '日') + '・未対応' + s.open + '件' +
      '（報酬の改定 ' + s.next.from.split('-').map(Number).join('/') + '）' + (s.passed ? '・日を過ぎた未対応' + s.passed + '件' : '');
  }

  var api = { ITEMS: ITEMS, summary: summary, badgeText: badgeText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (g) g.KaiteiPlan = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
