/* 日付と月が変わった時の試験（2026-12-23）。画面を開いたまま・前に選んだ月を覚えたまま、日・月・年をまたいだ時に、
   前の日や前の月のまま残ってはいけない所を確かめる。
     A 体重管理：対象月は、その日のうちに開き直した時だけ前に選んだ月を戻す。日が変わったら今月
     B 体重管理：測定日の月と対象月が違う時は、保存の前に確かめる（同じ組み合わせは聞き直さない・元からその組の記録の直しでは聞かない）
     C 体重管理：開いたまま月が変わったら、「前の今月」を見ていた一覧・集計だけ今の今月へ送る（選んだほかの月は動かさない）
     D 入居者マスタの体重の増減：比べる相手は 1・3・6か月前の月の記録だけ（量る日が1日早くても2か月前と比べない）
     E 申送ビューア：読み込んだのが今日でない時は日付を付ける
     F 入居者マスタの食形態一覧表（配布用）：更新日は人が直していない間は今日
   実行: node check/unit/day_rollover_test.js   架空データのみ（氏名は使わない）。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const rd = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const WR = rd('weight-record.html'), RV = rd('resident-master-view.js'), RS = rd('resident-master-sheets.js'), RB = rd('resident-master-boot.js'), HO = rd('moushiokuri-viewer.html');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
function cut(src, name) {
  const m = new RegExp('(?:async )?function ' + name + '\\(').exec(src);
  if (!m) throw new Error('not found: ' + name);
  let d = 0, i = src.indexOf('{', m.index), q = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (src.startsWith('/*', i)) { i = src.indexOf('*/', i) + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '{') d++; else if (c === '}') { d--; if (d === 0) return src.slice(m.index, i + 1); }
  }
  throw new Error('unbalanced: ' + name);
}
function line(src, re) { const m = re.exec(src); if (!m) throw new Error('行がありません: ' + re); return m[0]; }

(async () => {
console.log('\n— A. 体重管理の対象月 —');
{
  const src = line(WR, /if\(!\$\('#inMonth'\)\.value\) \$\('#inMonth'\)\.value = .*$/m);
  const run = (UI, today) => { const el = { value: '' }; vm.runInNewContext(src, { $: () => el, UI, dNow: () => today, ymNow: () => today.slice(0, 7) }); return el.value; };
  t('★12月に選んだ月は、年が明けたら戻さない', run({ inMonth: '2026-12', inMonthOn: '2026-12-31' }, '2027-01-04') === '2027-01');
  t('印の無い前の版の控えも戻さない', run({ inMonth: '2026-12' }, '2027-01-04') === '2027-01');
  t('その日のうちなら、選んだ月を戻す', run({ inMonth: '2026-11', inMonthOn: '2026-12-31' }, '2026-12-31') === '2026-11');
  const kv = {}; const ctx = { loadUI: () => JSON.parse(kv.v || '{}'), dNow: () => '2026-12-31', localStorage: { setItem: (k, v) => { kv.v = v; } } };
  const save = cut(WR, 'saveUI');
  const keyNames = [...save.matchAll(/setItem\(\s*([A-Za-z_$][\w$]*)/g)].map(m => m[1]);
  keyNames.forEach(k => { ctx[k] = 'k'; });
  vm.createContext(ctx); vm.runInContext(save, ctx);
  ctx.saveUI({ inMonth: '2026-12' });
  t('月を選ぶと、選んだ日も控える', JSON.parse(kv.v).inMonthOn === '2026-12-31', kv.v);
  ctx.dNow = () => '2027-01-04'; ctx.saveUI({ tab: 'list' });
  t('月に関係ない控えでは、選んだ日を新しくしない', JSON.parse(kv.v).inMonthOn === '2026-12-31', kv.v);
}

console.log('\n— B0. 体重管理の測定日が前の日のまま —');
{
  const mk = (o) => {
    const el = { '#inDate': { value: '2026-12-31' }, '#inMonth': { value: '2026-12' }, '#inResident': { value: 'x' }, '#bulkMk': { classList: { contains: () => !!o.bulk } }, '#bulkDate': { value: '2026-12-31' }, '#bulkMonth': { value: '2026-12' } };
    const c = { el, day: '2027-01-01', n: 0, asked: [], WR_SAVE_QUIET_MS: 700, _wrSaveQuietUntil: 0, Date, Number, editingRecordId: o.edit || null,
      document: { querySelectorAll: () => [{ value: o.typed || '' }] } };
    c.$ = (q) => el[q]; c.dNow = () => c.day; c.syncInputFromExisting = () => { c.n++; }; c.renderBulkList = () => { c.n++; };
    c.SUDialog = { confirm: async (m) => { c.asked.push(m); return o.ans !== false; } };
    vm.createContext(c);
    vm.runInContext("var _wrInAuto = '" + (o.auto === undefined ? '2026-12-31' : o.auto) + "', _wrInTouched = " + !!o.touched + ", _wrBulkAuto = '2026-12-31', _wrStaleOk = '';" + cut(WR, 'wrDayRollInputs_') + ';' + cut(WR, 'wrStaleDay_'), c);
    return c;
  };
  let c = mk({ bulk: true }); c.wrDayRollInputs_();
  t('★書きかけが無ければ、測定日と対象月が今日へ進む（まとめて入力も）', c.el['#inDate'].value === '2027-01-01' && c.el['#inMonth'].value === '2027-01' && c.el['#bulkDate'].value === '2027-01-01' && c.el['#bulkMonth'].value === '2027-01' && c.n === 2, c.el);
  c = mk({ touched: true, bulk: true, typed: '50' }); c.wrDayRollInputs_();
  t('書きかけがある時は動かさない', c.el['#inDate'].value === '2026-12-31' && c.el['#bulkDate'].value === '2026-12-31' && c.n === 0);
  t('★動かさなかった時は保存の前に1度だけ確かめる', (await c.wrStaleDay_('2026-12-31', '2026-12-31')) === true && c.asked.length === 1 && /12月31日/.test(c.asked[0]) && (await c.wrStaleDay_('2026-12-31', '2026-12-31')) === true && c.asked.length === 1);
  c = mk({ ans: false }); t('やめると保存しない', (await c.wrStaleDay_('2026-12-31', '2026-12-31')) === false);
  c = mk({}); t('人が選んだ日は聞かない', (await c.wrStaleDay_('2026-12-20', '2026-12-31')) === true && c.asked.length === 0);
  c = mk({ edit: 'r1' }); c.wrDayRollInputs_(); t('記録の直しでは動かさない', c.el['#inDate'].value === '2026-12-31');
  /* 確かめの窓の案内どおりに測定日・対象月を直しても、打った値を前回の値で上書きしない（2026-12-23） */
  { let up = 0; const d = { editingRecordId: null, _wrInTouched: true, updateWeightHint() { up++; }, $() { throw new Error('打った欄に触った'); } };
    vm.createContext(d); vm.runInContext(cut(WR, 'refreshCarryWeight'), d); let e = ''; try { d.refreshCarryWeight(); } catch (x) { e = x.message; }
    t('★打った後に測定日を直しても、打った体重に触らない', e === '' && up === 1, e); }
  t('★打った後に対象月を直しても、打った体重に触らない', /\$\('#inMonth'\)\.addEventListener\('change', \(\)=>\{\n  saveUI\([^\n]*\n[^\n]*\n  if\(_wrInTouched && !editingRecordId\)\{[^\n]*return; \}/.test(WR));
  t('★±のボタンと測定方法も書きかけに数える', /\$\$\('\.wt-step button, \.wm-b'\)\.forEach\([^\n]*_wrInTouched = true/.test(WR));
  { const row = (rid, v, saved) => { const i = { value: v, ev: 0, dispatchEvent() { this.ev++; } }; return { dataset: { rid }, i, querySelector: (q) => (q === 'input' ? i : (saved ? {} : null)) }; };
    const body = cut(WR, 'renderBulkList'), a = body.indexOf('const typed = new Map();'), b = body.indexOf('if(typed.size)');
    const before = [row('a', '49.5'), row('b', ''), row('c', '51', true)], after = [row('a', ''), row('b', ''), row('c', '')]; let now = before;
    const f = new Function('$$', 'box', 'Event', 'next', body.slice(a, body.indexOf('\n', body.indexOf('typed.set('))) + '\nnext();\n' + body.slice(b, body.indexOf('\n', b)));
    f(() => now, null, function () {}, () => { now = after; });
    t('★まとめて入力は、描き直しても打ちかけだけを残す（保存済みの行は引き継がない）', a > 0 && b > a && after[0].i.value === '49.5' && after[0].i.ev === 1 && after[1].i.value === '' && after[2].i.value === '', after.map((r) => r.i.value)); }
}

console.log('\n— B. 測定日と対象月の食い違い —');
{
  const mk = (ans) => {
    const c = { asked: [], editingRecordId: null, WR_SAVE_QUIET_MS: 700, _wrSaveQuietUntil: 0, Date, Number, rec: null };
    c.SUDialog = { confirm: async (m) => { c.asked.push(m); return ans; } };
    c.getRecordById = () => c.rec; c.ymFmt = (ym) => Number(ym.slice(0, 4)) + '年' + Number(ym.slice(5)) + '月';
    vm.createContext(c); vm.runInContext("var _wrMonthOk = '';" + cut(WR, 'wrYmConfirm_'), c); return c;
  };
  let c = mk(true);
  t('同じ月なら聞かない', (await c.wrYmConfirm_('2027-01-04', '2027-01')) === true && c.asked.length === 0);
  t('★違う月なら聞く（OK で続ける）', (await c.wrYmConfirm_('2027-01-04', '2026-12')) === true && c.asked.length === 1);
  t('聞く文に測定日と対象月が入る', /2027年1月4日/.test(c.asked[0]) && /2026年12月/.test(c.asked[0]), c.asked[0]);
  await c.wrYmConfirm_('2027-01-04', '2026-12');
  t('同じ組み合わせは聞き直さない', c.asked.length === 1);
  await c.wrYmConfirm_('2027-01-05', '2026-12');
  t('組み合わせが変われば聞く', c.asked.length === 2);
  c = mk(false);
  t('★キャンセルなら保存しない', (await c.wrYmConfirm_('2027-01-04', '2026-12')) === false);
  await c.wrYmConfirm_('2027-01-04', '2026-12');
  t('キャンセルした組み合わせは次も聞く', c.asked.length === 2);
  t('窓を閉じた直後の押し直しを止める時間を置く', c._wrSaveQuietUntil > Date.now());
  c = mk(true); c.editingRecordId = 'x'; c.rec = { measuredOn: '2026-10-31', yearMonth: '2026-11' };
  t('元からその組の記録を直す時は聞かない', (await c.wrYmConfirm_('2026-10-31', '2026-11')) === true && c.asked.length === 0);
  const sv = cut(WR, 'wrInSave_');
  t('保存の入口で、書く前に確かめる', sv.indexOf('wrYmConfirm_(d, ym)') > 0 && sv.indexOf('wrYmConfirm_(d, ym)') < sv.indexOf('recheckOk = false'));
}

console.log('\n— C. 開いたまま月が変わった時 —');
{
  const mk = (list, grid) => {
    const c = { today: '2026-12-31', listMonth: list, gridMonth: grid, els: {}, painted: 0, drawn: [] };
    c.dNow = () => c.today; c.ymNow = () => c.today.slice(0, 7);
    c.$ = (s) => (c.els[s] = c.els[s] || { value: '' });
    c.wrPaintToday_ = () => { c.painted++; }; c.renderList = () => c.drawn.push('list'); c.renderGrid = () => c.drawn.push('grid');
    c.document = { querySelector: (s) => (/list/.test(s) ? {} : null) };
    vm.createContext(c); c.wrDayRollInputs_ = () => {}; vm.runInContext('var _wrDay = dNow();' + cut(WR, 'wrDayRoll_'), c); return c;
  };
  let c = mk('2026-12', '2026-12'); c.wrDayRoll_();
  t('日が同じなら何もしない', c.painted === 0);
  c.today = '2027-01-01'; c.wrDayRoll_();
  t('★見出しの日付・一覧・集計が今月へ進む', c.painted === 1 && c.listMonth === '2027-01' && c.gridMonth === '2027-01' && c.els['#listMonth'].value === '2027-01');
  t('描き直すのは開いている画面だけ', c.drawn.join() === 'list', c.drawn);
  c = mk('2026-11', '2026-12'); c.today = '2027-01-01'; c.wrDayRoll_();
  t('★人が選んだほかの月は動かさない', c.listMonth === '2026-11' && c.gridMonth === '2027-01');
}

console.log('\n— D. 入居者マスタの体重の増減 —');
{
  const c = { WTMGR_KEY: 'k', roster: [], _wtHistRaw: null, _wtHistDb: null, WT_LOSS_RULE: [[1, 5], [3, 7.5], [6, 10]], store: '' };
  c.localStorage = { getItem: () => c.store }; c.wtNormName = String;
  const all = [RV, RS, RB, rd('resident-master-core.js'), rd('resident-master-detail.js')].join('\n');
  vm.createContext(c); vm.runInContext(['certYmd_', 'wtRecDate_', 'wtRecKey', 'wtRecYm_', 'wtYmBack_', 'weightTrendOf'].map((n) => cut(all, n)).join('\n'), c);
  c.run = (recs) => { c.store = JSON.stringify({ residents: [{ id: 'p1', masterId: 7 }], records: recs }); return c.weightTrendOf(7, ''); };
  const r = (on, w, ym) => ({ residentId: 'p1', measuredOn: on, weight: w, yearMonth: ym || on.slice(0, 7) });
  let o = c.run([r('2026-10-25', 50), r('2026-11-25', 47.4), r('2026-12-24', 47)]);
  t('★量る日が1日早くても、1か月前は11月の記録と比べる（低栄養の印を誤って付けない）', o.high === false, o);
  t('1か月の行は 47.4kg との差', o.diffs.length === 1 && o.diffs[0].months === 1 && o.diffs[0].kg === -0.4, o);
  o = c.run([r('2026-05-10', 55), r('2026-12-10', 47)]);
  t('★1・3・6か月前の月に記録が無ければ、行を出さず印も付けない', o.diffs.length === 0 && o.high === false, o);
  o = c.run([r('2026-11-10', 50), r('2026-12-10', 47)]);
  t('本当に1か月で5%以上減っていれば印が付く', o.high === true, o);
  o = c.run([r('2026-10-31', 50, '2026-11'), r('2026-12-10', 47)]);
  t('翌月分として量った記録は対象月で見る', o.high === true, o);
  t('年をまたぐ月の引き算', c.wtYmBack_('2027-01', 1) === '2026-12' && c.wtYmBack_('2027-03', 6) === '2026-09' && c.wtYmBack_('2026-12', 3) === '2026-09');
}

console.log('\n— E. 申送ビューアの読み込んだ時刻 —');
{
  class D extends Date { constructor(...a) { if (a.length) super(...a); else super(2027, 0, 1, 8, 0); } }
  const c = { Date: D, String }; vm.createContext(c); vm.runInContext(cut(HO, 'hhmm') + cut(HO, 'hhmmOn'), c);
  t('★前の日に読み込んだ時は日付が付く', /^12\/31 .*16/.test(c.hhmmOn(new Date(2026, 11, 31, 16, 0).getTime())), c.hhmmOn(new Date(2026, 11, 31, 16, 0).getTime()));
  t('今日なら時刻だけ', c.hhmmOn(new Date(2027, 0, 1, 7, 5).getTime()) === c.hhmm(new Date(2027, 0, 1, 7, 5).getTime()));
  t('読み込んでいなければ空', c.hhmmOn(0) === '');
}

console.log('\n— F. 食形態一覧表（配布用）の更新日 —');
{
  const c = { today: '2026-12-31' }; c.todayISO = () => c.today;
  vm.createContext(c); vm.runInContext(line(RS, /^var mfDate=.*$/m) + cut(RS, 'mfDateFresh_'), c);
  c.today = '2027-01-01'; c.mfDateFresh_();
  t('★人が直していなければ今日になる', c.mfDate === '2027-01-01', c.mfDate);
  c.mfDate = '2026-12-20'; c.mfDateTouched = true; c.mfDateFresh_();
  t('人が選んだ日は変えない', c.mfDate === '2026-12-20');
  t('描く時と印刷の直前に確かめる', /function mfHtml\(\)\{\n  mfDateFresh_\(\);/.test(RS) && /if\(kind==='mf'\)\{[^\n]*mfDateFresh_\(\)[^\n]*renderRoster\(\)/.test(RS));
  t('欄を直したら印を立て、空にしたら外す', /mfDateTouched=\/\^/.test(RB));
}
console.log('\n' + pass + ' 合格 / ' + fail + ' 失敗');
process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
