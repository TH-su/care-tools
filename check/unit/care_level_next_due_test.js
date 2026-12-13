/* 入居者マスタ：認定期間が終わったのに次の期間が履歴の行にだけある時の知らせと「次の期間を今の介護度にする」（2026-12-02 本人指示）
   実行: node check/unit/care_level_next_due_test.js
   守ること:
     1. 今の認定期間(終了)が今日より前で、開始が今日以前・終了が今日以後（または空）の履歴の行がある時だけ、その行を返す（clhNextDue_）
     2. 先の期間（まだ始まっていない）・終わった期間・今の期間の前の行・期間の書いていない行・介護度の空の行は返さない
     3. 「今の介護度にする」は編集画面の欄（介護度・認定期間・認定日）へ入れるだけ。履歴の行は消さない（備考を残す）・保存はしない（clhPromoteInEdit_）
     4. 保存の時、今までの今の介護度は自動記録として履歴に1件だけ残る
     6. 欄が受け取れない値（選択肢に無い介護度・日付でない日付）の時はどの欄も変えない
     5. 詳細画面の知らせは画面だけ（印刷で隠す）・現場の端末ではボタンを出さない
   ★氏名・日付は全て架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { readMaster, withStyle } = require('../master-page.cjs');

const ROOT = path.join(__dirname, '..', '..');
const RM = readMaster(path.join(ROOT, 'resident-master.html'));
const HTML = withStyle(fs.readFileSync(path.join(ROOT, 'resident-master.html'), 'utf8'))   /* 頭の CSS は resident-master.css へ移した（2026-12-13）。元の位置へ戻して読む */;
let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}
function cutF(src, name) {
  const h = src.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('関数が見つかりません: ' + name);
  let i = src.indexOf('{', h), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } }
}
const line = (src, re) => { const m = re.exec(src); if (!m) throw new Error('行が見つかりません: ' + re); return m[0]; };

/* 編集画面の欄の偽物（data-k の input / select） */
const LEVELS = ['', '要支援1', '要支援2', '要介護1', '要介護2', '要介護3', '要介護4', '要介護5', '自立'];
function fakeEditBox(vals) {
  const els = {};
  Object.keys(vals).forEach((k) => {
    const o = { type: vals[k].type || 'date', _v: vals[k].value };
    /* select は選択肢に無い値を入れると空になる・date は日付でない値を入れると空になる（ブラウザと同じ） */
    Object.defineProperty(o, 'value', { get() { return this._v; }, set(v) {
      if (this.type === 'select-one') this._v = LEVELS.indexOf(v) >= 0 ? v : '';
      else if (this.type === 'date') this._v = (v === '' || /^\d{4}-\d{2}-\d{2}$/.test(v)) ? v : '';
      else this._v = v; } });
    els[k] = o;
  });
  return { els, querySelector: (sel) => { const m = /\[data-k="([^"]+)"\]/.exec(sel); return m ? (els[m[1]] || null) : null; } };
}

const b = { Date, String, Array, Object, JSON, editing: null, rmWho_: () => 'staff-a', toasts: [], rendered: 0 };
b.toast = (m) => b.toasts.push(m);
b.collectCareHist = () => {};
b.renderCareHistRows = () => { b.rendered++; };
b.isISODate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
b.$ = (id) => (id === 'editBox' ? b.__box : null);
vm.createContext(b);
vm.runInContext([line(RM, /var CLH_KEYS=[^\n]*/), cutF(RM, 'clhNorm_'), cutF(RM, 'clhSame_'), cutF(RM, 'clhOf_'), cutF(RM, 'clhEmpty_'),
  line(RM, /var CLH_YMD_RE=[^\n]*/), cutF(RM, 'clhNextDue_'), cutF(RM, 'todayISO'), cutF(RM, 'clhEntryFor_'), cutF(RM, 'clhPromoteInEdit_')].join('\n'), b);

const NEXT = { value: '要介護4', certStart: '2026-12-01', certEnd: '2030-11-30', certDate: '', changedAt: '2026-11-25', note: '' };
const OLD = { value: '要介護1', certStart: '2020-12-01', certEnd: '2023-11-30', certDate: '', changedAt: '2023-11-20', note: '更新認定（自動記録）' };
const mk = (o) => Object.assign({ careLevel: '要介護2', careCertStart: '2023-12-01', careCertEnd: '2026-11-30', certDate: '2023-11-20',
  careLevelHistory: [Object.assign({}, NEXT), Object.assign({}, OLD)] }, o || {});

console.log('\n— 1. 次の期間が今日を含む時だけ行を返す —');
{
  const d = b.clhNextDue_(mk(), '2026-12-02');
  t('認定期間が終わり次の期間が始まっている → 次の期間の行（index 0）', !!d && d.index === 0 && d.row.value === '要介護4', d);
  t('切替日の当日も返す', !!b.clhNextDue_(mk(), '2026-12-01'));
  t('今の認定期間の最終日はまだ返さない', b.clhNextDue_(mk(), '2026-11-30') === null);
  t('次の期間がまだ始まっていない（先に入れた行）は返さない', b.clhNextDue_(mk({ careCertEnd: '2026-11-20' }), '2026-11-28') === null);
  t('次の期間も終わっている時は返さない', b.clhNextDue_(mk(), '2030-12-01') === null);
  t('次の期間の終了が空なら返す', !!b.clhNextDue_(mk({ careLevelHistory: [Object.assign({}, NEXT, { certEnd: '' })] }), '2027-05-01'));
  t('今の期間より前の行（古い履歴）だけなら返さない', b.clhNextDue_(mk({ careLevelHistory: [Object.assign({}, OLD)] }), '2026-12-02') === null);
  t('介護度の空の行は返さない', b.clhNextDue_(mk({ careLevelHistory: [Object.assign({}, NEXT, { value: '' })] }), '2026-12-02') === null);
  t('開始の書いていない行は返さない', b.clhNextDue_(mk({ careLevelHistory: [Object.assign({}, NEXT, { certStart: '' })] }), '2026-12-02') === null);
  t('今の認定期間の開始・終了がどちらも日付でない時は返さない', b.clhNextDue_(mk({ careCertEnd: '', careCertStart: '' }), '2026-12-02') === null && b.clhNextDue_(mk({ careCertEnd: '令和8年11月30日', careCertStart: '' }), '2026-12-02') === null);
  t('終わった時は ended=true', b.clhNextDue_(mk(), '2026-12-02').ended === true);
  /* 区分変更: 今の期間がまだ終わっていないのに、新しい期間を履歴にだけ入れた */
  const kubun = mk({ careCertEnd: '2027-11-30', careLevelHistory: [Object.assign({}, NEXT, { certStart: '2026-10-15', certEnd: '2027-10-31' })] });
  const dk = b.clhNextDue_(kubun, '2026-12-02');
  t('区分変更（今の期間の途中で開始・今の開始より後）も返す（ended=false）', !!dk && dk.ended === false && dk.row.certStart === '2026-10-15', dk);
  t('区分変更でも開始が先ならまだ返さない', b.clhNextDue_(kubun, '2026-10-14') === null);
  t('今の期間と同じ開始の行（今と同じ期間）は返さない', b.clhNextDue_(mk({ careCertEnd: '2027-11-30', careLevelHistory: [Object.assign({}, NEXT, { certStart: '2023-12-01', certEnd: '2027-11-30' })] }), '2026-12-02') === null);
  t('履歴が配列でない・記録が無い時は null', b.clhNextDue_({ careCertEnd: '2026-11-30' }, '2026-12-02') === null && b.clhNextDue_(null, '2026-12-02') === null);
  const two = mk({ careLevelHistory: [Object.assign({}, NEXT, { value: '要介護3', certStart: '2026-12-01' }), Object.assign({}, NEXT, { value: '要介護5', certStart: '2027-01-01' })] });
  const d2 = b.clhNextDue_(two, '2027-01-05');
  t('2つ当たる時は開始がいちばん新しい行', !!d2 && d2.row.value === '要介護5' && d2.index === 1, d2);
  t('読むだけ（記録を書き換えない）', (() => { const r = mk(); const s = JSON.stringify(r); b.clhNextDue_(r, '2026-12-02'); return JSON.stringify(r) === s; })());
}

console.log('\n— 2. 編集画面で今の介護度の欄へ入れる（保存はしない）と、保存の時の履歴 —');
const box = (lv, cs, ce, cd, tp) => fakeEditBox({ careLevel: { type: 'select-one', value: lv }, careCertStart: { type: tp || 'date', value: cs }, careCertEnd: { type: tp || 'date', value: ce }, certDate: { value: cd } });
{
  const rec = mk();
  rec.careLevelHistory[0].note = '架空の備考（主治医意見書あり）';
  b.editing = JSON.parse(JSON.stringify(rec));
  b.__box = box('要介護2', '2023-12-01', '2026-11-30', '2023-11-20');
  const ok = b.clhPromoteInEdit_(b.clhNextDue_(rec, '2026-12-02'));
  const E = b.__box.els;
  t('欄へ入る（介護度 要介護4・2026-12-01〜2030-11-30・認定日は行のとおり空）', ok === true && E.careLevel.value === '要介護4' && E.careCertStart.value === '2026-12-01' && E.careCertEnd.value === '2030-11-30' && E.certDate.value === '', { lv: E.careLevel.value });
  t('履歴の行は消さない（備考が残る）', b.editing.careLevelHistory.length === 2 && b.editing.careLevelHistory[0].note === '架空の備考（主治医意見書あり）');
  t('知らせ「保存を押すと反映」を出す', b.toasts.some((m) => /保存/.test(m)));
  const auto = b.clhEntryFor_({ careLevel: '要介護4', careCertStart: '2026-12-01', careCertEnd: '2030-11-30', certDate: '' });
  const hist = (auto ? [auto] : []).concat(b.editing.careLevelHistory);
  t('保存で今までの今の介護度が自動記録として1件入る（区分変更）', !!auto && auto.value === '要介護2' && auto.certEnd === '2026-11-30' && /区分変更（自動記録）/.test(auto.note) && hist.filter((x) => x.value === '要介護2').length === 1, auto);
  const after = { careLevel: '要介護4', careCertStart: '2026-12-01', careCertEnd: '2030-11-30', certDate: '', careLevelHistory: hist };
  t('保存の後はもう知らせない', b.clhNextDue_(after, '2026-12-02') === null);
  t('保存の後、詳細画面は今と同じ期間の行を今の行にまとめる（clhSame_ が同じと見る）', b.clhSame_(hist[1], b.clhOf_(after)));
}
{
  const rec = mk();
  b.editing = JSON.parse(JSON.stringify(rec));
  b.editing.careLevelHistory[0].value = '要介護3';
  b.__box = box('要介護2', '2023-12-01', '2026-11-30', '');
  const ok = b.clhPromoteInEdit_(b.clhNextDue_(rec, '2026-12-02'));
  t('開いた画面の行が違えば欄を変えない', ok === false && b.__box.els.careLevel.value === '要介護2');
}
{
  const rec = mk();
  b.editing = JSON.parse(JSON.stringify(rec));
  b.__box = box('要介護2', 'R5.12.1', 'R8.11.30', '', 'text');
  b.clhPromoteInEdit_(b.clhNextDue_(rec, '2026-12-02'));
  t('text の欄でも日付で入り、欄の種類は date に戻る', b.__box.els.careCertStart.value === '2026-12-01' && b.__box.els.careCertStart.type === 'date');
}
{
  /* 選択肢に無い介護度 → どの欄も変えずに止める */
  const rec = mk({ careLevelHistory: [Object.assign({}, NEXT, { value: '要介護４（旧表記）' })] });
  b.editing = JSON.parse(JSON.stringify(rec)); b.toasts.length = 0;
  b.__box = box('要介護2', '2023-12-01', '2026-11-30', '2023-11-20');
  const ok = b.clhPromoteInEdit_(b.clhNextDue_(rec, '2026-12-02'));
  const E = b.__box.els;
  t('選べない介護度は止めて、欄を元のままにする', ok === false && E.careLevel.value === '要介護2' && E.careCertStart.value === '2023-12-01' && E.careCertEnd.value === '2026-11-30' && E.certDate.value === '2023-11-20', { lv: E.careLevel.value, cs: E.careCertStart.value });
  t('止めた時は手で入れるよう知らせる', b.toasts.some((m) => /手で入れて/.test(m)));
}
{
  /* 日付でない認定日 → 止める */
  const rec = mk({ careLevelHistory: [Object.assign({}, NEXT, { certDate: '令和8年11月10日' })] });
  b.editing = JSON.parse(JSON.stringify(rec));
  b.__box = box('要介護2', '2023-12-01', '2026-11-30', '2023-11-20');
  const ok = b.clhPromoteInEdit_(b.clhNextDue_(rec, '2026-12-02'));
  t('日付でない認定日は止める（欄は元のまま）', ok === false && b.__box.els.careLevel.value === '要介護2' && b.__box.els.certDate.value === '2023-11-20');
}

console.log('\n— 3. 画面だけ（印刷で隠す）・現場の端末ではボタンを出さない —');
{
  t('印刷で .clh-due を隠す', /@media print\{[^}]*\.clh-due[^}]*display:none/.test(HTML));
  const at = RM.indexOf('var chDueHtml');
  const near = RM.slice(at, at + 1600);
  t('知らせは class="clh-due" の箱', at > 0 && /class="clh-due"/.test(near));
  t('現場の端末ではボタンを出さない', /getDeviceRole\(\)==='field'\?'':/.test(near));
  t('知らせの値はエスケープを通す', /esc\(clhNorm_\(dr\.value\)\)/.test(near) && /esc\(clhNorm_\(r\.careLevel\)/.test(near));
  t('ボタンは押す所 44px 以上', /data-clh-promote="1"[^>]*min-height:44px/.test(near));
  t('紙の文言は「現在」のまま（足した文は .clh-due の中＝印刷で隠れる）', /var tail=s\.__cur \? '現在'/.test(RM) && /<span class="clh-due">（'\+\(chDue\.ended/.test(RM));
}

console.log('\n— 4. 共有名簿に「サーバーから取り直した時刻」を添える（週間計画が介護度の新しさを決める・2026-12-02） —');
{
  const store = {};
  const w = { JSON, Date, Array, String, roster: [{ id: 'm1', name: '架空 一郎', careLevel: '要介護2', active: true }], rosterPurged_: false,
    getDeviceRole: () => 'office', _ymd: (v) => v, localStorage: { setItem: (k, v) => { store[k] = v; } } };
  vm.createContext(w);
  vm.runInContext([line(RM, /var COMMON_KEY=[^\n]*/), line(RM, /var rosterFetchedAt_=[^\n]*/), cutF(RM, 'writeCommonRoster')].join('\n'), w);
  w.writeCommonRoster();
  const a = JSON.parse(store.su_residents_common);
  t('控えの名簿を書いただけ（取り直していない）時は fetchedAt を添えない', typeof a.updatedAt === 'string' && !('fetchedAt' in a), a);
  w.rosterFetchedAt_ = '2026-12-02T01:00:00.000Z';
  w.writeCommonRoster();
  const b2 = JSON.parse(store.su_residents_common);
  t('取り直せた後は fetchedAt を添える', b2.fetchedAt === '2026-12-02T01:00:00.000Z', b2);
  t('取り直しに成功した所でだけ時刻を入れる（refreshRoster の取り直しの行）', /roster=list\.map\(normRosterRow\);rosterPurged_=false;rosterFetchedAt_=new Date\(\)\.toISOString\(\);saveRosterCache\(\);writeCommonRoster\(\);/.test(RM)
    && (RM.match(/rosterFetchedAt_=new Date/g) || []).length === 1);
}

console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
if (fail) process.exit(1);
