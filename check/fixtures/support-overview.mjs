/* check/fixtures/support-overview.mjs — 全支援 週間俯瞰の紙を、架空の8名・8週の実配置を入れた状態で撮るための材料（2026-12-09）
 *
 * 使い方は check/fixtures/patch-calendar.mjs と同じ形（snap.mjs が読む）。
 *   storage … 事務所PC。接続先は入れない＝起動の集計は走らない（通信は起きない）
 *   sheets  … prepare がページの中で、集計の答え（RAW・MASKS）を架空の値で組んで盤面を描く。印刷のダイアログは開かない
 *     board … いつもの「印刷」（A3 縦・直近8週を重ねた盤面）
 *     month … 「4週を1枚」（A3 横・直近4週を週ごと）。紙を組む関数（soMonthBuild_）を通し、印 data-so-print="month" を付けて撮る
 *     accept … 「受入れ案内を印刷」（A4 縦1枚・2026-12-17）。紙を組む関数（soAcceptBuild_）を通し、印 data-so-print="accept" を付けて撮る
 *
 * ★架空データだけ（CLAUDE.md §2-1）。氏名は架空の見本の語。時刻は名前の番号・曜日・週から決め打ち（撮るたびに変わらない）。
 * ★週は撮影の固定時刻（lib.FIXED_TIME）から数える（画面の enumerateWeeks をそのまま使う）。今週は水曜までの実配置だけを入れる。
 */
export const URL = 'https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/exec';
export const match = 'https://script.google.com/macros/s/CHECK-FIXTURE-DUMMY/**';
export const respond = () => ({ ok: true });
export const routes = [
  { match: '**/su-backend.json*', handle: (route) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ supabase: {} }) }) },
];
export const storage = { su_device_role: 'office' };

/* ページの中で動く。架空の実配置で集計の答えを組み、盤面を描く。month の時は4週の紙も組む */
const prepare = async (a) => {
  for (let i = 0; i < 50 && !(window.SUFacility && window.SUFacility.ready()); i++) await new Promise((r) => setTimeout(r, 100));
  const names = ['架空 一郎', '架空 二郎', '見本 花子', '見本 太郎', '試験 三郎', '試験 四郎', '見本 次郎', '架空 五郎'];
  const codes = ['身体1', '生活2', '身体2生活1', '身体1'];
  const weeks = enumerateWeeks(8);
  const agg = new Map();
  const observed = [0, 1, 2, 3, 4, 5, 6].map(() => new Set());
  const coverage = { fac: [{}, {}, {}, {}, {}, {}, {}], ext: [{}, {}, {}, {}, {}, {}, {}] };
  for (let wi = 0; wi < 8; wi++) for (let d = 0; d < 7; d++) {
    if (wi === 0 && d > 2) continue;
    observed[d].add(wi);
    names.forEach((nm, k) => {
      if ((k + d + wi) % 3 === 0) return;
      const s = 7 * 60 + ((k * 97 + d * 31) % 12) * 60 + (wi % 2) * 30, e = s + 30 + (k % 3) * 30;
      const code = codes[k % 4];
      const key = d + '|' + nm + '|' + code + '|' + s;
      let b = agg.get(key);
      if (!b) { b = { dow: d, name: nm, code, cls: codeClass(code), zone: k % 4 === 0 ? 'facility' : k % 4 === 1 ? 'night' : 'visit', binStart: s, ext: k === 7, weeks: new Set(), hospWeeks: new Set(), sList: [], eList: [], occ: [] }; agg.set(key, b); }
      b.weeks.add(wi); b.sList.push(s); b.eList.push(e); b.occ.push({ w: wi, s, e });
    });
  }
  /* 同じ方の枠が同じ曜日に時刻が重なる架空の1組（4週の紙の「重」の印を撮るため・2026-12-16） */
  { const b = { dow: 1, name: '見本 花子', code: '生活2', cls: codeClass('生活2'), zone: 'visit', binStart: 1020, ext: false, weeks: new Set([1, 2]), hospWeeks: new Set(), sList: [1020, 1020], eList: [1050, 1050], occ: [{ w: 1, s: 1020, e: 1050 }, { w: 2, s: 1020, e: 1050 }] }; agg.set('1|見本 花子|生活2|1020', b); }
  RAW = { agg, observed, coverage, weeks, weeksFetched: 8, weeksError: 0, weeksTotal: 8 };
  MASKS = { moved: {}, ext: {}, hosp: {}, cuts: {} };
  RAW_N = 8;
  render(buildModel(RAW, MASKS, VIEW), RAW_N, VIEW);
  if (a && a.month) {
    if (!soMonthBuild_()) return false;
    document.documentElement.setAttribute('data-so-print', 'month');
  }
  if (a && a.accept) {
    if (!soAcceptBuild_()) return false;
    document.documentElement.setAttribute('data-so-print', 'accept');
  }
  if (window.SUPrint && SUPrint.fillHeads) SUPrint.fillHeads(document);
  return !!document.querySelector(a && a.accept ? '#soAccept .sa-tbl' : a && a.month ? '#soMonth .sm-card' : '#bCanvas .b-task');
};

export const sheets = [
  { key: 'board', arg: { month: false }, ready: '#bCanvas .b-task', prepare },
  { key: 'month', arg: { month: true }, ready: '#soMonth .sm-card', prepare },
  { key: 'accept', arg: { accept: true }, ready: '#soAccept .sa-tbl', prepare },
];
