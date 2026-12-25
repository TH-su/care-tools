/* 全支援 週間俯瞰：受入れ相談がしやすい時間帯の案内（A4 縦1枚）とメニューの札（2026-12-17 本人指示・帯の区切りと言葉は仮置き）の試験。
 * 実行: node check/unit/so_accept_calc_test.js
 * ★架空データだけ。空き帯の判定は画面の computeGaps をそのまま切り出して使う（写経しない）。
 * 確かめること:
 *   1. 空きの数え方: 事業所ごと・曜日ごと・時間帯ごとに「4週のうち何週空いていたか」。3週以上で◎・2週で○
 *   2. データの無い曜日は空きに数えない（盤面の computeGaps と同じ）
 *   3. 外部の支援は除く（施設の分だけ）・夜勤の列は施設にまとめる
 *   4. 夜の帯は日をまたぐ（21〜24時と0〜6時）・事業所の時間外の帯は「—」
 *   5. 前の4週より印が増えた曜日の数と、メニューの札の鍵（数と数えた日だけ）・メニューの札の文（管理者だけ）
 *   6. 紙に氏名・頭の1文字・居室・利用者の数が出ない（画面の紙を組む関数を偽物の文書で動かす）
 *   8. この端末で刷った回数（so_accept_printed・日付と回数だけ・入居申込・調整が読む）
 *   7. 画面の配線: ボタンと紙は全支援の盤面だけ・A4 縦の名前付きの頁・いつもの印刷と4週の紙は変えない・?print=accept・入居申込・調整のリンク */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { ovView } = require('./ov-view.js');
const ROOT = path.resolve(__dirname, '..', '..');
let ok = 0, ng = 0;
function t(name, cond, extra) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (extra !== undefined ? '  → ' + JSON.stringify(extra) : '')); } }
function cut(src, head) {
  const at = src.indexOf(head);
  if (at < 0) return null;
  let i = src.indexOf('{', at), depth = 0;
  for (; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(at, i + 1); }
  }
  return null;
}
function line(src, head) { const i = src.indexOf(head); return i < 0 ? null : src.slice(i, src.indexOf('\n', i)); }

const SO = fs.readFileSync(path.join(ROOT, 'support-overview.html'), 'utf8');
const CALC = fs.readFileSync(path.join(ROOT, 'so-accept-calc.js'), 'utf8');
const consts = ['const SLOT =', 'const GAP_RATIO =', 'const GAP_MIN =', 'const DAYS_JA ='].map((h) => line(SO, h));
const gapsSrc = cut(SO, 'function computeGaps(');
t('0 画面から空き帯の判定と定数を切り出せる', consts.every(Boolean) && !!gapsSrc);
const box = { Set, Map, Array, Object, Math, JSON, String, Number, isFinite };
vm.createContext(box);
vm.runInContext(CALC, box);
vm.runInContext(consts.join('\n') + '\n' + gapsSrc + '\nthis.computeGaps = computeGaps; this.SLOT = SLOT; this.GAP_MIN = GAP_MIN;', box);
const A = box.SOAccept, gaps = box.computeGaps;
const OPT = (z) => ({ from: 0, W: 4, gaps, slot: box.SLOT, gapMin: box.GAP_MIN, zones: z || ['facility', 'visit'] });
const allObs = () => [0, 1, 2, 3, 4, 5, 6].map(() => new Set([0, 1, 2, 3, 4]));
const H = (h) => h * 60;
/* 架空の集計の値（agg の値）を作る。occ は週ごとの時刻 */
function agg(o) { return Object.assign({ dow: 0, name: '架空 一郎', code: '身体1', cls: 'phys', zone: 'facility', ext: false, occ: [] }, o); }
function occ(weeks, s, e) { return weeks.map((w) => ({ w, s, e })); }

// 1 数え方
{
  /* 月曜（0）: 施設の枠が 6〜21時を埋める。ただし朝 6〜9時は 週0・1・2 で枠が無い（3週空き）・夕 17〜21時は 週0・1 で枠が無い（2週空き） */
  const vals = [
    agg({ occ: occ([0, 1, 2, 3], H(9), H(17)) }),
    agg({ occ: occ([3], H(6), H(9)) }),
    agg({ occ: occ([2, 3], H(17), H(21)) }),
    agg({ dow: 1, occ: occ([2, 3], H(6), H(9)) })   // 火曜の朝の枠（週2・3）で施設の時刻の範囲を6時からにする（範囲は週ごとの真ん中の値）
  ];
  const r = A.count(A.slim(vals), allObs(), OPT(['facility']));
  t('1a 施設の表が1つ出る', r && r.zones.length === 1 && r.zones[0].zone === 'facility', r && r.zones.map((z) => z.zone));
  const c = r.zones[0].cells[0];
  t('1b 朝は4週のうち3週空いていた＝◎', c[0].n === 3 && c[0].mark === '◎', c[0]);
  t('1c 日中は空いていない＝空欄', c[1].n === 0 && c[1].mark === '', c[1]);
  t('1d 夕は2週空いていた＝○', c[2].n === 2 && c[2].mark === '○', c[2]);
  t('1e 夜（範囲の外）は「—」で数えない', c[3].out === true && c[3].mark === '' && c[3].obs === 0, c[3]);
  t('1f データのある週は4つ数えた', c[0].obs === 4);
  /* 1週だけ空いていた帯は印なし */
  const r2 = A.count(A.slim([agg({ occ: occ([0, 1, 2, 3], H(9), H(17)) }), agg({ occ: occ([1, 2, 3], H(6), H(9)) })]), allObs(), OPT(['facility']));
  t('1g 1週だけ空いていた帯は印なし', r2.zones[0].cells[0][0].n === 1 && r2.zones[0].cells[0][0].mark === '');
  /* 空きが1時間に満たない帯は空いていない */
  const r3 = A.count(A.slim([agg({ occ: occ([0, 1, 2, 3], H(9), H(17)) }), agg({ occ: occ([0, 1, 2, 3], H(6), H(8.5)) })]), allObs(), OPT(['facility']));
  t('1h 空きが30分だけの帯は空いていない（GAP_MIN）', r3.zones[0].cells[0][0].n === 0, r3.zones[0].cells[0][0]);
  /* 8時間の日中に1時間だけの空きは空いていない（帯の半分に足りない）・4時間の空きは空いていた */
  const r4 = A.count(A.slim([agg({ occ: occ([0, 1, 2, 3], H(9), H(12)) }), agg({ occ: occ([0, 1, 2, 3], H(13), H(17)) })]), allObs(), OPT(['facility']));
  t('1j 8時間の日中に1時間だけの空きは空いていない（帯の半分に足りない）', r4.zones[0].cells[0][1].n === 0, r4.zones[0].cells[0][1]);
  const r5 = A.count(A.slim([agg({ occ: occ([0, 1, 2, 3], H(9), H(11)) }), agg({ occ: occ([0, 1, 2, 3], H(15), H(17)) })]), allObs(), OPT(['facility']));
  t('1k 日中の半分（4時間）が空いていれば空いていた', r5.zones[0].cells[0][1].n === 4 && r5.zones[0].cells[0][1].mark === '◎', r5.zones[0].cells[0][1]);
  t('1i 枠の無い事業所（訪問）は表を出さない', r.zones.every((z) => z.zone !== 'visit'));
  /* 反証レビュー 2026-12-17: 1つの週に1枠だけ早い枠があっても、時刻の範囲を広げて朝をまるごと印にしない・札も増えない */
  const daily = [0, 1, 2, 3, 4, 5, 6].map((d) => agg({ dow: d, occ: occ([0, 1, 2, 3, 4], H(9), H(21)) }));
  const out1 = A.slim(daily.concat([agg({ occ: occ([0], H(6), H(6.5)) })]));
  const DOM5 = { domFrom: 0, domW: 5 };
  const cur1 = A.count(out1, allObs(), Object.assign(OPT(['facility']), DOM5));
  const prev1 = A.count(out1, allObs(), Object.assign(OPT(['facility']), DOM5, { from: 1 }));
  t('1l 1枠だけ早い週があっても朝は「—」のまま', cur1.zones[0].cells.every((row) => row[0].out && row[0].mark === ''), cur1.zones[0].cells.map((row) => row[0].mark));
  t('1m 1枠だけ早い週があっても札の「増えた曜日」は0', A.grewDows(cur1, prev1) === 0, A.grewDows(cur1, prev1));
  const cur1b = A.count(A.slim(daily.concat([agg({ occ: occ([0], H(21), H(21.5)) })])), allObs(), OPT(['facility']));
  t('1n 1枠だけ遅い週があっても夜は「—」のまま', cur1b.zones[0].cells.every((row) => row[3].out), cur1b.zones[0].cells.map((row) => row[3].out));
  /* 片方の4週にしか表の無い事業所は比べない */
  const visOnlyPrev = A.slim(daily.concat([agg({ zone: 'visit', occ: occ([4], H(10), H(11)) })]));
  const cv = A.count(visOnlyPrev, allObs(), OPT()), pv = A.count(visOnlyPrev, allObs(), Object.assign(OPT(), { from: 1 }));
  t('1o 片方の4週にしか表の無い事業所は札の比べに入れない', pv.zones.length === 2 && cv.zones.length === 1 && A.grewDows(cv, pv) === 0 && A.grewDows(pv, cv) === 0, [cv.zones.length, pv.zones.length]);
  /* skip（今週のまだ来ていない日）は数えない */
  const sk = A.count(A.slim([agg({ occ: occ([0, 1, 2, 3], H(9), H(17)) })]), allObs(), Object.assign(OPT(['facility']), { skip: (d, w) => w === 0 && d >= 3 }));
  t('1p 数えない日（skip）はデータの無い日と同じ', sk.zones[0].cells[3][1].obs === 3 && sk.zones[0].cells[2][1].obs === 4, [sk.zones[0].cells[3][1].obs, sk.zones[0].cells[2][1].obs]);
}

// 2 データの無い曜日
{
  const obs = allObs();
  obs[1] = new Set([3]);            // 火曜は週3だけデータがある
  obs[2] = new Set();               // 水曜はデータが無い
  const vals = [agg({ occ: occ([0, 1, 2, 3], H(9), H(17)) })];   // 月曜だけ枠
  const r = A.count(A.slim(vals), obs, OPT(['facility']));
  const tue = r.zones[0].cells[1][1], wed = r.zones[0].cells[2][1];
  t('2a データのある週だけ数える（火曜は1週だけ＝印なし）', tue.obs === 1 && tue.n === 1 && tue.mark === '', tue);
  t('2b データの無い曜日は空きに数えない（水曜）', wed.obs === 0 && wed.n === 0 && wed.mark === '', wed);
  const r2 = A.count(A.slim(vals), [0, 1, 2, 3, 4, 5, 6].map(() => [0, 1, 2, 3]), OPT(['facility']));
  t('2c データのある週は配列でも受ける', r2.zones[0].cells[1][1].n === 4 && r2.zones[0].cells[1][1].mark === '◎');
}

// 3 外部の除外・夜勤は施設にまとめる・氏名を落とす
{
  const vals = [
    agg({ occ: occ([0, 1, 2, 3], H(9), H(17)) }),
    agg({ name: '見本 花子', ext: true, occ: occ([0, 1, 2, 3], H(6), H(9)) }),   // 外部の支援は朝を埋めない
    agg({ name: '見本 太郎', zone: 'night', occ: occ([0, 1, 2, 3], H(17), H(21)) }),
    agg({ name: '見本 次郎', occ: occ([2, 3], H(5), H(6)) })   // 施設の時刻の範囲を5時からにする（範囲の外の帯は「—」になるため・範囲は週ごとの真ん中の値なので2週）
  ];
  const s = A.slim(vals);
  t('3a 外部の支援は落とす', s.length === 10, s.length);
  t('3b 夜勤の列は施設の事業所にまとめる', s.every((c) => c.zone === 'facility'));
  t('3c 氏名・支援の種類は持たない（事業所・曜日・週・時刻だけ）', s.every((c) => JSON.stringify(Object.keys(c).sort()) === JSON.stringify(['dow', 'e', 's', 'wi', 'zone'])));
  const r = A.count(s, allObs(), OPT());
  const c = r.zones[0].cells[0];
  t('3d 外部の支援が埋めた朝は施設では空き（◎）', c[0].mark === '◎', c[0]);
  t('3e 夜勤の列が埋めた夕は空いていない', c[2].n === 0, c[2]);
  t('3f 壊れた値は捨てる', A.slim([null, agg({ dow: 9, occ: occ([0], 1, 2) }), agg({ occ: [{ w: 0, s: 'x', e: 3 }] })]).length === 0);
  t('3g 集計が読めない時は null', A.count(null, allObs(), OPT()) === null && A.count([], allObs(), { W: 4 }) === null);
}

// 4 夜の帯（日をまたぐ）と事業所ごとの時間外
{
  /* 施設: 0〜24時まで枠があるが、夜 22〜24時と 0〜3時 は 週0・1・2 で枠が無い */
  const vals = [
    agg({ occ: occ([0, 1, 2, 3], H(3), H(22)) }),
    agg({ occ: occ([3], H(0), H(3)) }),
    agg({ occ: occ([3], H(22), H(24)) }),
    agg({ dow: 1, occ: occ([0, 1, 2], H(0), H(3)) }),   // 火曜の枠で、どの週も時刻の範囲を0〜24時にする
    agg({ dow: 1, occ: occ([0, 1, 2], H(22), H(24)) }),
    agg({ zone: 'visit', occ: occ([0, 1, 2, 3], H(10), H(12)) })   // 訪問は 10〜12時だけ
  ];
  const r = A.count(A.slim(vals), allObs(), OPT());
  const fac = r.zones.find((z) => z.zone === 'facility'), vis = r.zones.find((z) => z.zone === 'visit');
  t('4a 夜は 21〜6時（0〜3時と22〜24時の空き）で3週＝◎', fac.cells[0][3].n === 3 && fac.cells[0][3].mark === '◎', fac.cells[0][3]);
  t('4b 帯の分け方: 5:30 は夜・6:00 は朝・9:00 は日中・17:00 は夕・21:00 と 25:00 は夜', A.bandOf(330) === 'night' && A.bandOf(360) === 'am' && A.bandOf(540) === 'day' && A.bandOf(1020) === 'eve' && A.bandOf(1260) === 'night' && A.bandOf(1500) === 'night');
  t('4c 訪問は自分の時刻の範囲（10〜12時）の外の朝・夕・夜を「—」にする', vis.cells[0][0].out && vis.cells[0][2].out && vis.cells[0][3].out && !vis.cells[0][1].out, vis.cells[0].map((c) => c.out));
  t('4d 訪問の日中（範囲の中）は空きでない', vis.cells[0][1].n === 0);
  t('4e 事業所の並びは渡した順', JSON.stringify(A.count(A.slim(vals), allObs(), OPT(['visit', 'facility'])).zones.map((z) => z.zone)) === JSON.stringify(['visit', 'facility']));
  t('4f 数える事業所を渡せる（訪問の無い施設）', A.count(A.slim(vals), allObs(), OPT(['facility'])).zones.length === 1);
}

// 5 前の4週との比べ・メニューの札
{
  /* 今の4週（週0〜3）は月曜の朝が3週空き、1つ前の4週（週1〜4）は2週空き…ではなく、週4も空きなら前も3週。ここでは週4は埋まっている */
  const tueAm = agg({ dow: 1, occ: occ([0, 1, 2, 3, 4], H(6), H(9)) });   // 火曜の朝の枠で、どの週も時刻の範囲を6時からにする
  const vals = [agg({ occ: occ([0, 1, 2, 3, 4], H(9), H(17)) }), agg({ occ: occ([3, 4], H(6), H(9)) }), tueAm];
  const s = A.slim(vals);
  const cur = A.count(s, allObs(), OPT(['facility']));
  const prev = A.count(s, allObs(), Object.assign(OPT(['facility']), { from: 1 }));
  t('5a 今の4週は月曜の朝が◎', cur.zones[0].cells[0][0].mark === '◎');
  t('5b 1つ前の4週は月曜の朝が○（週1・2の2週）', prev.zones[0].cells[0][0].mark === '○', prev.zones[0].cells[0][0]);
  t('5c 曜日ごとの印の数', JSON.stringify(A.marksByDow(cur)) === JSON.stringify(A.marksByDow(prev)));
  const vals2 = [agg({ occ: occ([0, 1, 2, 3, 4], H(9), H(17)) }), agg({ occ: occ([2, 3, 4], H(6), H(9)) }), tueAm];   // 今は週0・1の2週＝○、前は週1だけ＝印なし
  const s2 = A.slim(vals2);
  const n = A.grewDows(A.count(s2, allObs(), OPT(['facility'])), A.count(s2, allObs(), Object.assign(OPT(['facility']), { from: 1 })));
  t('5d 印が増えた曜日を数える（月曜の1つ）', n === 1, n);
  t('5e 札の鍵は数と数えた日だけ', A.menuDue(1, '2026-12-17') === '{"v":1,"at":"2026-12-17","soacc":true,"n":1}' && A.MENU_DUE_KEY === 'so_menu_due' && /^[a-z0-9_]{1,40}$/.test(A.MENU_DUE_KEY));
  t('5f 形の違う数・日付は書かない', A.menuDue(8, '2026-12-17') === null && A.menuDue(1.5, '2026-12-17') === null && A.menuDue(1, '12/17') === null);
  /* メニューの札の文（index.html の dueText） */
  const IDX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const B = IDX.indexOf('DUE_TEXT_BEGIN'), E = IDX.indexOf('/* DUE_TEXT_END */');
  const mb = {};
  vm.createContext(mb);
  vm.runInContext(IDX.slice(IDX.indexOf('function dueText', B), E) + '\nthis.dueText = dueText;', mb);
  const raw = A.menuDue(2, '2026-12-17');
  t('5g 管理者には「受入れ相談の空きが増えた曜日2（12/17時点）」', mb.dueText(raw, '2026-12-18', 'admin') === '受入れ相談の空きが増えた曜日2（12/17時点）', mb.dueText(raw, '2026-12-18', 'admin'));
  t('5h 事務所・現場・ログインしていない時は出さない', mb.dueText(raw, '2026-12-18', 'office') === '' && mb.dueText(raw, '2026-12-18', 'field') === '' && mb.dueText(raw, '2026-12-18', '') === '');
  t('5i 0・形が違う・数えた日が先の時は出さない', mb.dueText(A.menuDue(0, '2026-12-17'), '2026-12-18', 'admin') === '' && mb.dueText('{"v":1,"at":"2026-12-17","soacc":true,"n":9}', '2026-12-18', 'admin') === '' && mb.dueText(raw, '2026-12-16', 'admin') === '');
  t('5k 数えて7日より前の控えは出さない（古い札を出し続けない）', mb.dueText(raw, '2026-12-24', 'admin') !== '' && mb.dueText(raw, '2026-12-25', 'admin') === '');
  const def = JSON.parse(IDX.slice(IDX.indexOf('>', IDX.indexOf('id="menuDef"')) + 1, IDX.indexOf('</script>', IDX.indexOf('id="menuDef"'))));
  let tile = null;
  def.sections.forEach((sec) => (sec.items || sec.tiles || []).forEach((it) => { if (it.href === 'visit-overview.html') tile = it; }));
  t('5j 札は「週間計画俯瞰」のタイルに付き、押すと全支援 週間俯瞰を開く', tile && tile.due === 'so_menu_due' && tile.dueGo === 'support-overview.html', tile);
}

// 6 紙に氏名が出ない（画面の紙を組む関数を偽物の文書で動かす）
{
  const texts = [];
  function El(tag) { this.tag = tag; this.children = []; this._t = ''; this.className = ''; this.attrs = {}; }
  El.prototype.appendChild = function (c) { this.children.push(c); return c; };
  El.prototype.setAttribute = function (k, v) { this.attrs[k] = v; };
  Object.defineProperty(El.prototype, 'textContent', { get() { return this._t + this.children.map((c) => c.textContent).join(''); }, set(v) { this._t = String(v); if (v === '') this.children = []; else texts.push(String(v)); } });
  const host = new El('section');
  const names = ['架空 一郎', '見本 花子', '試験 三郎'];
  const vals = [];
  names.forEach((nm, k) => vals.push(agg({ name: nm, dow: k, zone: k === 2 ? 'visit' : 'facility', occ: occ([0, 1, 2, 3, 4], H(8 + k), H(15 + k)) })));
  vals.push(agg({ name: '【201】外部 次郎 様', ext: true, occ: occ([0, 1, 2], H(6), H(7)) }));
  const ctx = {
    document: { createElement: (tag) => new El(tag) },
    window: { SOAccept: A, SUFacility: { ready: () => true, nameOf: (k) => (k === '施設' ? '架空ホーム' : '架空ヘルパー'), get: () => ({ offices: [{ kind: '施設' }, { kind: '訪問' }] }), has: () => true, support: () => ({ contactName: '架空ホーム 相談窓口', contactTel: '000-0000-0000', hours: '平日 9:00〜17:00' }) } },
    RAW: { agg: new Map(vals.map((v, i) => [String(i), v])), observed: allObs(), weeks: [0, 1, 2, 3, 4].map((w) => ['2026-12-1' + (4 - w), 'b', 'c', 'd', 'e', 'f', '2026-12-2' + (4 - w)]) },
    Set, Map, Array, Object, Math, JSON, String, Number, isFinite
  };
  ctx.SOAccept = A;
  ctx.$ = (id) => (id === 'soAccept' ? host : null);
  ctx.todayKey = () => '2026-12-30';   // 架空の今日（週0の日曜より後＝まだ来ていない日は無い）
  ctx.careDow = () => 0;
  vm.createContext(ctx);
  const fns = ['function soZoneName_(', 'function soZoneOrder_(', 'function soMd_(', 'function soAcceptZones_(', 'function soAcceptCount_(', 'function soAcceptBuild_('].map((h) => (h === 'function soMd_(' ? line(SO, h) : cut(SO, h)));
  t('6a 紙を組む関数を切り出せる', fns.every(Boolean));
  vm.runInContext(consts.join('\n') + '\n' + gapsSrc + '\n' + fns.join('\n') + '\nthis.ok = soAcceptBuild_();', ctx);
  const all = texts.join('\n');
  t('6b 紙を組めた', ctx.ok === true);
  t('6c 氏名・頭の1文字・敬称・居室が紙に無い', !/架空 一郎|見本|試験|一郎|花子|三郎|次郎|様|201/.test(all.replace(/架空ホーム|架空ヘルパー/g, '')), all.slice(0, 200));
  t('6d 利用者の数・枠の数が紙に無い（「n名」「n人」「n枠」が無い）', !/[0-9０-９]+\s*(名|人|枠)/.test(all));
  t('6e 「受入れ可能」「空床」と書かない', !/受入れ可能|受け入れ可能|空床/.test(all));
  t('6f 表題・事業所の名前・お問い合わせ先が入る', /受入れ相談がしやすい時間帯のご案内/.test(all) && /架空ホーム/.test(all) && /架空ヘルパー/.test(all) && /お問い合わせ先/.test(all) && /000-0000-0000/.test(all));
  t('6g 印は文字（◎・○）で示す・凡例がある', /◎/.test(all) && /○ … 4週のうち2週/.test(all));
  t('6h 紙の見出しに施設名と印刷日の印', JSON.stringify(host).indexOf('"data-su-print-head":"name date"') >= 0);
  /* お問い合わせ先が無い時は欄ごと出さない */
  texts.length = 0;
  ctx.window.SUFacility.support = () => ({ contactName: '', contactTel: '', hours: '' });
  vm.runInContext('this.ok2 = soAcceptBuild_();', ctx);
  t('6i お問い合わせ先が無い時は欄を出さない', ctx.ok2 === true && texts.join('').indexOf('お問い合わせ先') < 0);
  /* 訪問の無い施設は訪問の表を出さない */
  texts.length = 0;
  ctx.window.SUFacility.has = (k) => k !== '訪問';
  vm.runInContext('this.ok3 = soAcceptBuild_();', ctx);
  t('6j 訪問の無い施設は訪問の表を出さない', ctx.ok3 === true && texts.indexOf('架空ヘルパー') < 0 && texts.indexOf('架空ホーム') >= 0);
}

// 7 画面の配線
{
  const sup = ovView(ROOT, 'support'), vis = ovView(ROOT, 'visit'), cmp = ovView(ROOT, 'compare');
  t('7a ボタンと紙の置き場は全支援の盤面だけ', /id="btnPrintAccept"[^>]*>受入れ案内を印刷</.test(sup) && sup.indexOf('id="soAccept"') >= 0 && vis.indexOf('id="btnPrintAccept"') < 0 && cmp.indexOf('id="btnPrintAccept"') < 0 && vis.indexOf('id="soAccept"') < 0);
  t('7b 紙は A4 縦の名前付きの頁で、印 data-so-print="accept" の時だけ', /@page soAccept \{ size: A4 portrait;/.test(SO) && /:root\[data-so-print="accept"\] body \{ page: soAccept; \}/.test(SO) && /\.so-accept \{ display: none; \}/.test(SO));
  t('7c 受入れ案内を刷る時はほかの部品を全部隠す', /:root\[data-so-print="accept"\] body > \*:not\(\.so-accept\) \{ display: none !important; \}/.test(SO));
  t('7d いつもの印刷（A3 縦）と4週の紙（A3 横）は今のまま', /@page \{ size: A3 portrait; margin: 8mm; \}/.test(SO) && /@page soMonth \{ size: A3 landscape; margin: 8mm; \}/.test(SO));
  t('7e 印刷の前に施設情報を待つ門（facGate）を通す', /function printAccept_\(\)[\s\S]*?SUPrint\.facGate\(go/.test(SO));
  t('7f ?print=accept は全支援の盤面の時だけ・1回だけ・印を URL から外す', /soAcceptAuto_ = !document\.documentElement\.getAttribute\('data-ov-mode'\) && new URLSearchParams\(location\.search\)\.get\('print'\) === 'accept'/.test(SO) && /searchParams\.delete\('print'\)/.test(SO));
  t('7g 札を書くのは現場の端末でない時だけ・写しから読んだ・取得の失敗・5週に欠けがある時は前の控えを消す', /if \(ovIsField_\(\) \|\| !window\.SOAccept\) return;/.test(SO) && /if \(copyUsed_ \|\| lastFetchFailed \|\| soAcceptMissing_\(5\)\) \{ localStorage\.removeItem\(key\); return; \}/.test(SO) && /if \(!cur \|\| !prev \|\| !cur\.zones\.length\) \{ localStorage\.removeItem\(key\); return; \}/.test(SO));
  const pa = cut(SO, 'function printAccept_(') || '';
  t('7l 受入れ案内は盤面が空か（外部の表示）を見ない・直近4週に読めなかった週があれば刷らない', !/boardEmpty/.test(pa) && /soAcceptMissing_\(4\)/.test(pa) && /clearTimeout\(soMonthTimer_\)/.test(pa));
  const ar = cut(SO, 'function soAcceptAutoRun_(') || '';
  t('7m 自動の印刷は集計中なら印を使い切らずに次の集計の後で試す', /if \(!soAcceptAuto_ \|\| busy\) return;\s*soAcceptAuto_ = false;/.test(ar));
  t('7n 読めなかった週の番号を集計の答えに残す', /errWeeks\.push\(wi\)/.test(SO) && /errWeeks: errWeeks/.test(SO));
  const ac = cut(SO, 'function soAcceptCount_(') || '';
  t('7o 今週のまだ来ていない日は数えない・札の比べは5週の同じ範囲', /k > today/.test(ac) && /skip:/.test(ac) && /soAcceptCount_\(0, 5\), prev = soAcceptCount_\(1, 5\)/.test(SO));
  t('7h 数え方の部品を読み込む', /<script src="so-accept-calc\.js\?v=\d{4}-\d{2}-\d{2}(\.\d+)?"><\/script>/.test(SO));
  const AF = fs.readFileSync(path.join(ROOT, 'admission-flow.html'), 'utf8');
  t('7i 入居申込・調整の集計に、同じタブで案内を開くリンク', /<a class="btn sm af-accept-go" href="support-overview\.html\?print=accept">/.test(AF) && !/af-accept-go"[^>]*target=/.test(AF));
  const HELP = fs.readFileSync(path.join(ROOT, 'help.html'), 'utf8');
  const sec = HELP.slice(HELP.indexOf('id="sec-support-overview"'), HELP.indexOf('</section>', HELP.indexOf('id="sec-support-overview"')));
  t('7j 使い方の全支援俯瞰の節に案内の説明', sec.indexOf('受入れ案内を印刷') >= 0 && sec.indexOf('受入れ相談がしやすい時間帯のご案内') >= 0);
  const GI = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  t("7k 公開の許可の行", /^!\/so-accept-calc\.js$/m.test(GI));
  const OC = fs.readFileSync(path.join(ROOT, 'overview-compare.js'), 'utf8');
  t('7p 左右比較の枠の中の全支援の盤面では受入れ案内の印刷も閉じる', /getElementById\('btnPrintAccept'\); if \(pa\) pa\.style\.display = 'none';/.test(OC));
}

console.log('8 この端末で刷った回数');
{
  t('8a 鍵の名前', A.PRINTED_KEY === 'so_accept_printed');
  let v = A.printedBump(null, '2026-12-17');
  t('8b 空から1回', v === '{"v":1,"d":{"2026-12-17":1}}', v);
  v = A.printedBump(v, '2026-12-17');
  t('8c 同じ日は足す', JSON.parse(v).d['2026-12-17'] === 2);
  v = A.printedBump(v, '2027-01-03');
  t('8d 合計は期間の両端を含む', A.printedSum(v, '2026-12-17', '2027-01-03') === 3 && A.printedSum(v, '2027-01-01', '2027-01-31') === 1 && A.printedSum(v, '2026-12-18', '2027-01-02') === 0);
  const old = JSON.stringify({ v: 1, d: { '2026-01-01': 5, '2026-12-01': 2 } });
  const pr = JSON.parse(A.printedBump(old, '2026-12-17')).d;
  t('8e 200日より前の日は書く時に落とす', !('2026-01-01' in pr) && pr['2026-12-01'] === 2);
  t('8f 崩れた控えは空として扱い、例外を出さない', A.printedSum('{', '2026-01-01', '2026-12-31') === 0 && A.printedSum('[1]', '2026-01-01', '2026-12-31') === 0
    && A.printedSum(JSON.stringify({ v: 1, d: { '2026-02-30': 3, 'x': 1, '2026-12-01': -1, '2026-12-02': 1.5, '2026-12-03': '2' } }), '2026-01-01', '2026-12-31') === 0
    && A.printedBump('{', '2026-12-17') === '{"v":1,"d":{"2026-12-17":1}}');
  t('8g 日付の形が違えば書かない・数えない', A.printedBump(null, '2026/12/17') === null && A.printedSum(v, '2027-01-31', '2026-12-01') === 0);
  t('8h 中身は日付と回数だけ（氏名・時刻なし）', /^\{"v":1,"d":\{("\d{4}-\d{2}-\d{2}":\d+,?)+\}\}$/.test(v), v);
  const SO = fs.readFileSync(path.join(ROOT, 'support-overview.html'), 'utf8');
  const fp = cut(SO, 'function soAcceptPrinted_()') || '';
  t('8i 俯瞰は印刷の窓を出す直前に数え、現場の端末では数えない', /soAcceptPrinted_\(\);\n    window\.print\(\);/.test(SO) && /ovIsField_\(\)/.test(fp) && /catch \(e\)/.test(fp));
  const AF = fs.readFileSync(path.join(ROOT, 'admission-flow.html'), 'utf8');
  t('8j 入居申込・調整が同じ部品と同じ版を読む', /<script src="so-accept-calc\.js\?v=2026-12-17\.2"><\/script>/.test(AF) && /<script src="so-accept-calc\.js\?v=2026-12-17\.2"><\/script>/.test(SO));
}

console.log('ok ' + ok + ' / ng ' + ng);
process.exit(ng ? 1 : 0);
