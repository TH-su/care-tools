/* 介護報酬の値の行の型と、数える月の1組を選ぶ読み口（rate-versions.js・本人指示 2026-12-31）の試験
   実行: node check/unit/rate_versions_test.js
   守ること: 国の行が無い今は渡した物をそのまま返す・月の境目で1組が丸ごと替わる・1つでも欠けた行は使わず前の1組のまま知らせる・
     国の行を足す前に要る物が全部済むまで、出荷の国の行は0行で、ファイルに単位数・率・金額の数字が無い。
   国の行はこの試験の中の架空の物だけ（値は 9 から始まる大きい数・告示の住所は無い所）。月はどれも明示で渡し、今日の日付に頼らない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const R = require(path.join(ROOT, 'rate-versions.js'));
const K = require(path.join(ROOT, 'kaitei-plan.js'));
const CUC = require(path.join(ROOT, 'cs-units-calc.js'));
const FILE = fs.readFileSync(path.join(ROOT, 'rate-versions.js'), 'utf8');
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info).slice(0, 500) : '')); } }
const eq = (name, got, want) => t(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
const copy = (o) => JSON.parse(JSON.stringify(o));

/* ── 架空の物 ── */
const master = (n) => ({
  visitBase: { '身体１': 9000 + n }, visitCodeTable: { '身体１Ⅰ': 9100 + n }, daycareBase: { '要介護1': { '3h': 9200 + n } }, careLimits: { '要介護1': 99000 + n },
  timeZones: [{ startH: 1, endH: 2, pct: 90 + n, label: '架空の帯' }], tokuteiTierMap: { 99: '架' }, timeZoneShort: { '架空の帯': '架' }
});
const row = (from, n, over) => Object.assign({ from, rev: 1, label: '架空の版' + n, calcRev: 1, covers: ['a'],
  src: { name: '架空の告示', url: 'https://example.invalid/kokuji', checked: '2031-01-15' }, master: master(n) }, over);
const office = (n) => ({ unitPrice: 90 + n, visitAddons: { tokuteijigyo: 99, svcStrength: 0, chiikiKasan: 0, nursingKasan: 0, douitsuGensan: 0 },
  daycareAddons: { bathingType: 99, heavyCare: 0, dementia: 0, indvTraining: 0, svcStrength: 0, nursingKasan: 0, douitsuGensan: 0 } });
const conf = (n, over) => Object.assign({ rowRev: 1, confirmedAt: '2031-02-01', office: office(n), sogo: 'same' }, over);
const RM = Object.assign(copy(CUC.DEFAULT_RATES), { rev: 7, municipality: '架空市', catInfo: { x: 1 } });
const saved = (rateVersions) => ({ rateMaster: copy(RM), office: office(0), rateVersions });
const PLAN = [{ id: 'a', from: '2031-06-01', rate: true, done: false }];
const go = (ym, s, national, plan) => R.resolve(ym, s, { national, plan: plan || [] });

say('■ 国の行が無い（出荷の形）');
{
  const s = saved();
  const r = R.resolve('2026-12', s);
  t('渡した報酬マスタ・事業所情報を同じ参照で返す・知らせは無い', r.rateMaster === s.rateMaster && r.office === s.office && r.from === null && r.pending === null, r.pending);
  const n = R.resolve('2026-12', { rateMaster: null, office: null }), e = R.resolve('2026-12', {});
  t('null は null のまま・無い物は無いまま（既定で埋めない）', n.rateMaster === null && n.office === null && e.rateMaster === undefined && e.office === undefined);
  const first = K.ITEMS.filter((x) => x.rate).map((x) => x.from.slice(0, 7)).sort()[0];
  const prev = new Date(Date.UTC(+first.slice(0, 4), +first.slice(5) - 2, 1)).toISOString().slice(0, 7);
  eq('出荷の予定の表: 最初の単位の項目の前の月は知らせなし・その月から「まだ」', [R.resolve(prev, s).pending, R.resolve(first, s).pending], [null, { from: first, why: 'none' }]);
  t('「まだ」の月も、渡した物をそのまま返す', R.resolve(first, s).rateMaster === s.rateMaster && R.resolve(first, s).office === s.office);
  eq('知らせの文', [R.pendingText({ from: first, why: 'none' }), R.pendingText({ from: first, why: 'prereq' }), R.pendingText(null)], ['改定後の単位は、まだアプリに入っていません（報酬マスタに入っている単位で数えています）', '改定後の単位は、まだアプリに入っていません（報酬マスタに入っている単位で数えています）', '']);
}

say('■ 月の境目');
{
  const s = saved({ '2031-06': conf(1) }), was = JSON.stringify(s), N = [row('2031-06', 1)];
  const before = go('2031-05', s, N, PLAN), on = go('2031-06', s, N, PLAN), after = go('2031-07', s, N, PLAN);
  t('前の月は保存の1組（同じ参照）・知らせなし', before.rateMaster === s.rateMaster && before.office === s.office && before.from === null && before.pending === null, before.pending);
  eq('その月と次の月は新しい1組（国の表は行の値・ほかの鍵は保存のまま）', [on.rateMaster, after.rateMaster], [Object.assign(copy(RM), master(1)), Object.assign(copy(RM), master(1))]);
  eq('事業所情報は確定の1組・版の名前と番号・知らせなし', [on.office, on.from, on.label, on.calcRev, on.pending], [office(1), '2031-06', '架空の版1', 1, null]);
  t('渡した物も国の行も書き換えない・何度選んでも同じ中身',
    JSON.stringify(s) === was && JSON.stringify(N) === JSON.stringify([row('2031-06', 1)]) && JSON.stringify(go('2031-06', s, N, PLAN)) === JSON.stringify(on));
  on.rateMaster.visitBase['身体１'] = 1;
  t('返した中身を直しても、国の行には響かない', N[0].master.visitBase['身体１'] === 9001);
  const through = CUC.normRates(after.rateMaster, 10);
  eq('計算の部品を通しても、国の表がそのまま残る（黙って既定へ戻らない）', R.NATIONAL_KEYS.map((k) => through[k]), R.NATIONAL_KEYS.map((k) => master(1)[k]));
  const sogo = { X: { name: '架空', label: '架', units: 9999 } };
  const p = go('2031-06', saved({ '2031-06': conf(1, { sogo: 'changed', masterPatch: { sogoVisit: sogo, municipality: '架空町', facilityType: 'sakoju', feePerUnit: 99 } }) }), N);
  eq('施設の上書きは、決まった鍵だけ丸ごと置き換わる', [p.rateMaster.sogoVisit, p.rateMaster.municipality, p.rateMaster.facilityType, p.rateMaster.feePerUnit, p.pending], [sogo, '架空町', 'sakoju', 99, null]);
}

say('■ そろわない行は使わない（前の1組のまま・理由つき）');
{
  const why = (rowOver, confOver, name, want) => {
    const s = saved({ '2031-06': confOver === null ? undefined : conf(1, confOver) });
    const r = go('2031-08', s, [row('2031-06', 1, rowOver)]);
    t(name, r.rateMaster === s.rateMaster && r.office === s.office && r.from === null && JSON.stringify(r.pending) === JSON.stringify({ from: '2031-06', why: want }), r.pending);
  };
  const src = (o) => ({ src: Object.assign({ name: '架空の告示', url: 'https://example.invalid/kokuji', checked: '2031-01-15' }, o) });
  why({ src: undefined }, {}, '出典が無い', 'source');
  why(src({ name: '' }), {}, '出典の名前が無い', 'source');
  why(src({ url: 'http://example.invalid/' }), {}, '出典の住所が https でない', 'source');
  why(src({ checked: '2031-02-30' }), {}, '確かめた日が暦に無い', 'source');
  why({ rev: 0 }, {}, '行の rev が正の整数でない', 'source');
  why({ covers: 'a' }, {}, '覆う項目が並びでない', 'source');
  for (const k of R.NATIONAL_KEYS) { const m = master(1); delete m[k]; why({ master: m }, {}, '国の鍵が欠ける: ' + k, 'shape'); }

  /* 計算の部品が黙って既定へ戻す・行を捨てる値。計算の部品を通すと書いた値と変わる事も確かめる（見張りの空振りを防ぐ） */
  const z = (o) => [Object.assign({ startH: 1, endH: 2, pct: 9, label: '架' }, o)];
  const broken = {
    visitBase: [{}, [], { '身体１': 'x' }, { '身体１': -1 }, { '身体１': 100000 }],
    visitCodeTable: [{}, { '架': 'x' }],
    careLimits: [{}, { '要介護1': 0 }],
    daycareBase: [{}, { '要介護1': {} }, { '要介護1': { '3h': 'x' } }],
    timeZones: [[], z({ endH: 1 }), z({ endH: 25 }), z({ pct: 501 }), z({ label: '' })],
    tokuteiTierMap: [{}], timeZoneShort: [{}]
  };
  for (const k of Object.keys(broken)) broken[k].forEach((v, i) => {
    const m = master(1); m[k] = v;
    why({ master: m }, {}, '値の形が崩れる: ' + k + ' の' + (i + 1), 'shape');
    t('　前提: 計算の部品はこの値を黙って変える', JSON.stringify(CUC.normRates(Object.assign({}, RM, m), 10)[k]) !== JSON.stringify(v), v);
  });
  { const m = master(1); m.visitBase = { '身体１': '9001' }; why({ master: m }, {}, '数が文字で書いてある', 'shape'); }
  why({ calcRev: 2 }, {}, 'まだ無い数え方の番号', 'calc');

  why({}, null, '施設の確定が無い', 'facility');
  why({}, { rowRev: 2 }, '確定した後に行が直された（rowRev が違う）', 'facility');
  why({}, { confirmedAt: '' }, '確定の日が無い', 'facility');
  why({}, { office: {} }, '確定の事業所情報が空', 'facility');
  for (const g of ['visitAddons', 'daycareAddons']) for (const k of R.OFFICE_KEYS[g]) { const o = office(1); delete o[g][k]; why({}, { office: o }, '確定の事業所情報が欠ける: ' + g + '.' + k, 'facility'); }
  { const o = office(1); o.unitPrice = 0; why({}, { office: o }, '確定の単価が 0（計算が報酬マスタの単価へ黙って移る）', 'facility'); }
  why({}, { sogo: undefined }, '総合事業が変わるかの印が無い', 'facility');
  why({}, { sogo: 'changed' }, '総合事業が変わったのに新しい表が無い', 'facility');
  why({}, { sogo: 'changed', masterPatch: { sogoVisit: { X: { name: '架空', label: '架', units: '多い' } } } }, '総合事業の新しい表の形が違う', 'facility');
  why({}, { masterPatch: { sogoVisit: { X: { name: '架空', label: '架', units: 9999 } } } }, '「変わらない」なのに新しい表が付いている', 'facility');
  why({}, { masterPatch: { careLimits: { '要介護1': 99999 } } }, '施設の上書きに国の鍵', 'facility');
  why({}, { masterPatch: { unitPrice: 99 } }, '施設の上書きに単価（事業所情報だけで持つ）', 'facility');
}

say('■ 行が2つ・覆わない項目');
{
  const N = [row('2031-06', 1), row('2031-08', 2)], s = saved({ '2031-06': conf(1), '2031-08': conf(2) });
  const months = ['2031-05', '2031-06', '2031-07', '2031-08'].map((ym) => { const r = go(ym, s, N); return [r.from, r.pending]; });
  eq('月ごとに、その月に効くいちばん新しい行を選ぶ', months, [[null, null], ['2031-06', null], ['2031-06', null], ['2031-08', null]]);
  const old = go('2031-09', saved({ '2031-06': conf(1) }), N);
  eq('新しい方だけ使えない時は古い行で数え、知らせは新しい方', [old.from, old.office, old.pending], ['2031-06', office(1), { from: '2031-08', why: 'facility' }]);
  const neu = go('2031-09', saved({ '2031-08': conf(2) }), N);
  eq('新しい行を採った時は、古い行がそろっていなくても知らせない', [neu.from, neu.pending], ['2031-08', null]);
  const plan = [{ id: 'a', from: '2031-06-01', rate: true }, { id: 'b', from: '2031-08-01', rate: true }, { id: 'c', from: '2031-07-01', rate: false }];
  const one = saved({ '2031-06': conf(1) });
  eq('採った行が覆わない単位の項目の月が来たら知らせる・単位にかかわらない項目では知らせない',
    ['2031-07', '2031-08'].map((ym) => go(ym, one, [row('2031-06', 1)], plan).pending), [null, { from: '2031-08', why: 'none' }]);
  eq('覆わない項目が2つなら古い月', go('2031-09', saved(), [], plan).pending, { from: '2031-06', why: 'none' });
}

say('■ 崩れた入力（例外を出さない・渡した物をそのまま返す）');
{
  const s = saved({ '2031-06': conf(1) }), N = [row('2031-06', 1)];
  for (const ym of ['', null, undefined, '2031-6', '2031-13', '2031-06-01', 203106]) {
    const r = go(ym, s, N, PLAN);
    t('月の形が違う: ' + JSON.stringify(ym), r.rateMaster === s.rateMaster && r.office === s.office && r.pending === null, r.pending);
  }
  for (const rm of [null, 'x', [1]]) {
    const r = go('2031-06', { rateMaster: rm, office: null, rateVersions: s.rateVersions }, N);
    t('保存の報酬マスタが塊でない: ' + JSON.stringify(rm), r.rateMaster === rm && r.office === null && JSON.stringify(r.pending) === JSON.stringify({ from: '2031-06', why: 'shape' }), r.pending);
  }
  let threw = '';
  const nationals = [null, 1, 'x', [], [null], [{}], [{ from: '2031-06' }], [{ from: 'x' }], N];
  for (const national of nationals) for (const sv of [undefined, null, 1, saved(1), saved([]), saved({ '2031-06': 1 }), s]) for (const plan of [null, 1, [null], [{}], [{ rate: true }]]) {
    try { R.resolve('2031-07', sv, { national, plan }); R.list(sv, { national }); R.check({ national, plan }); } catch (e) { threw = threw || String(e && e.stack); }
  }
  t('国の行・確定・予定の表のどれが崩れても例外を出さない', !threw, threw);
  eq('予定の表が読めない時は「まだ」の判定だけ飛ばす', R.resolve('2031-07', saved(), { national: [], plan: null }).pending, null);
}

say('■ 版の一覧');
{
  const s = saved({ '2031-06': conf(1) }); s.rateMaster.revisionLabel = '架空の今';
  eq('今の1組が先頭・国の行は古い順・使えない理由つき', R.list(s, { national: [row('2031-08', 2), row('2031-06', 1)] }),
    [{ from: null, label: '架空の今', usable: true, why: '' }, { from: '2031-06', label: '架空の版1', usable: true, why: '' }, { from: '2031-08', label: '架空の版2', usable: false, why: 'facility' }]);
}

say('■ 要る物が残る間は、出荷の行を使わない');
{
  const s = saved({ '2031-06': conf(1) }), N = [row('2031-06', 1)], done = [{ id: 'x', done: true }], left = [{ id: 'x', done: true }, { id: 'y', done: false }];
  const at = (ym, o) => R.resolve(ym, s, Object.assign({ national: N, plan: PLAN }, o));
  const no = at('2031-07', { prereq: left });
  t('1つでも残っていれば行を使わず、渡した物をそのまま返して知らせる', no.rateMaster === s.rateMaster && no.office === s.office && no.from === null && JSON.stringify(no.pending) === JSON.stringify({ from: '2031-06', why: 'prereq' }), no.pending);
  eq('全部済めば使う・行の月より前は残っていても知らせない', [at('2031-07', { prereq: done }).from, at('2031-05', { prereq: left }).pending], ['2031-06', null]);
  eq('要る物の表が読めない時も使わない', [null, 'x', [null], [{ id: 'x', done: 'true' }]].map((prereq) => at('2031-07', { prereq }).pending), Array(4).fill({ from: '2031-06', why: 'prereq' }));
  eq('一覧でも、使えない理由が同じ', [R.list(s, { national: N, prereq: left })[1].why, R.list(s, { national: N, prereq: done })[1].why], ['prereq', '']);

  /* 出荷のファイルに行だけを書き足した時（要る物は出荷のまま・何も渡さない） */
  const ship = (src) => { const box = { window: {} }; vm.runInNewContext(src, box); return box.window.SURateVersions; };
  const added = FILE.replace(/(var NATIONAL = [^\n]*?)\[\]/, (m, a) => a + JSON.stringify(N)), allDone = added.replace(/done: false/g, 'done: true');
  t('前提: 書き足せている・要る物が残っている', added !== FILE && allDone !== added && ship(added).NATIONAL.length === 1);
  eq('行だけを書き足しても、要る物が残る間は使われない・全部済めば使われる', [ship(added).resolve('2031-07', s), ship(allDone).resolve('2031-07', s)].map((r) => [r.from, r.pending]), [[null, { from: '2031-06', why: 'prereq' }], ['2031-06', null]]);
}

say('■ 表を後から書き換えられない');
{
  const was = JSON.stringify(R), tryDo = (f) => { try { f(); } catch (e) { /* 凍った物への書き込みは例外になる。変わらない事は下で見る */ } };
  const poke = (o) => { tryDo(() => o.push('x')); tryDo(() => { o[0] = 'x'; }); tryDo(() => { o.x = 'x'; }); tryDo(() => { delete o[Object.keys(o)[0]]; }); };
  for (const k of ['NATIONAL', 'NATIONAL_KEYS', 'FACILITY_PATCH_KEYS', 'OFFICE_KEYS', 'CALC_REVS', 'PREREQ']) poke(R[k]);
  poke(R.OFFICE_KEYS.visitAddons); poke(R.OFFICE_KEYS.daycareAddons);
  tryDo(() => { R.PREREQ[0].done = true; });
  t('足す・書き換える・消すのどれも効かない（中の塊も）', JSON.stringify(R) === was && !('x' in R.NATIONAL) && !('x' in R.NATIONAL_KEYS), JSON.stringify(R).length + '/' + was.length);

  const WRITE = /SURateVersions\s*(\.\s*NATIONAL|\[\s*['"]NATIONAL['"]\s*\])\s*(=(?!=)|\.\s*(length\s*=(?!=)|(push|unshift|splice|fill|copyWithin)\b)|\[[^\]]*\]\s*=(?!=))/;
  const files = [];
  (function walk(d) {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) { if (!e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'out') walk(path.join(d, e.name)); }
      else if (/\.(js|mjs|html)$/.test(e.name) && path.join(d, e.name) !== __filename) files.push(path.join(d, e.name));
    }
  })(ROOT);
  const hit = files.filter((f) => WRITE.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(ROOT, f));
  t('ほかのファイルに、国の行へ書く所が無い', files.some((f) => f.endsWith('care-schedule.html')) && !hit.length, hit);
  t('書く所の見張りは空振りしない', ['window.SURateVersions.NATIONAL.push({})', "SURateVersions['NATIONAL'] = []", 'SURateVersions.NATIONAL[0] = r', 'SURateVersions.NATIONAL.length = 0'].every((x) => WRITE.test(x))
    && !['SURateVersions.NATIONAL.length === 0', 'SURateVersions.NATIONAL_KEYS'].some((x) => WRITE.test(x)));
}

say('■ 計算の部品との二重持ち');
{
  /* 事業所情報の、計算が実際に読んだ項目（get と、鍵の並びの取り出し）を塊ごとに控える */
  const seen = new Set();
  const spy = (o, at) => new Proxy(o, {
    get(x, k) { if (typeof k === 'string') { seen.add(at + k); const v = x[k]; return v && typeof v === 'object' ? spy(v, at + k + '.') : v; } return x[k]; },
    has(x, k) { seen.add(at + String(k)); return k in x; }, ownKeys(x) { seen.add(at + '*'); return Reflect.ownKeys(x); }
  });
  const events = [
    { id: 'v', dayOfWeek: 0, serviceType: 'visit', category: '身体１', startTime: '07:00', endTime: '07:30', bathing: false },
    { id: 'd', dayOfWeek: 1, serviceType: 'daycare', category: '', startTime: '09:00', endTime: '16:00', bathing: true }];
  const fill = (n) => { const o = office(0); for (const g of ['visitAddons', 'daycareAddons']) for (const k of Object.keys(o[g])) o[g][k] = n; return o; };
  let done = 0;
  for (const n of [0, 1]) {
    const r = CUC.compute({ ym: '2031-06', asOf: '2031-06-01', rateMaster: copy(RM), office: spy(fill(n), ''), baseUnitPrice: 10,
      residents: [{ id: 'r', spans: [{ from: '2031-06-01', to: '2031-06-30', level: '要介護1', src: 'cert' }], events, copayRate: 1, welfareEquipUnits: 0 }] });
    if (r.ok && r.residents.r.events.v.units > 0 && r.residents.r.events.d.units > 0) done++;
  }
  const want = Object.keys(R.OFFICE_KEYS).concat(...['visitAddons', 'daycareAddons'].map((g) => R.OFFICE_KEYS[g].map((k) => g + '.' + k)));
  t('前提: 訪問と通所の単位が数えられている', done === 2, done);
  eq('計算が事業所情報から読む項目と、確定にそろえる項目が同じ', [...seen].sort(), want.sort());

  /* 値の範囲: 境目ちょうどと1つ外で、この部品の合否と、計算が値をそのまま使うかが同じ向き */
  const zone = (o) => [Object.assign({ startH: 1, endH: 2, pct: 9, label: '架' }, o)];
  const units = (v) => ({ '架空': v }), sogo = (v) => ({ X: { name: '架空', label: '架', units: v } });
  const edge = [
    ['visitBase', units, [0, 99999], [-1, 100000]], ['visitCodeTable', units, [0, 99999], [-1, 100000]], ['daycareBase', (v) => ({ '架空': { '3h': v } }), [0, 99999], [-1, 100000]],
    ['careLimits', units, [1, 99999], [0, 100000]], ['timeZones', (v) => zone({ startH: v }), [0], [-1]], ['timeZones', (v) => zone({ endH: v }), [24], [25]], ['timeZones', (v) => zone({ pct: v }), [0, 500], [-1, 501]],
    ['sogoVisit', sogo, [0, 99999], [-1, 100000]], ['feePerUnit', (v) => v, [0.01, 1000], [0, 1001]]
  ];
  for (const [key, make, inside, outside] of edge) {
    const seenBy = (v) => {
      const val = make(v), national = R.NATIONAL_KEYS.includes(key), m = master(1);
      if (national) m[key] = val;
      const c = national ? conf(1) : conf(1, { sogo: key === 'sogoVisit' ? 'changed' : 'same', masterPatch: { [key]: val } });
      const here = go('2031-06', saved({ '2031-06': c }), [row('2031-06', 1, { master: m })]).from !== null;
      const calc = JSON.stringify(CUC.normRates(Object.assign({}, RM, m, { [key]: val }), 10)[key]) === JSON.stringify(val);
      return [here, calc];
    };
    eq('値の範囲が計算の境目と同じ: ' + key + ' ' + inside.join('〜'), [inside.map(seenBy), outside.map(seenBy)], [inside.map(() => [true, true]), outside.map(() => [false, false])]);
  }

  /* 事業所情報の率と単位: どちらかは、週間計画の選択肢の文（% か単位か）から決まる */
  const html = fs.readFileSync(path.join(ROOT, 'care-schedule.html'), 'utf8'), from = html.indexOf('\n  addonOptions: {'), box = {};
  vm.runInNewContext('var o = {' + html.slice(from, html.indexOf('\n};', from)) + '\n};', box);
  const okWith = (g, k, v) => { const o = office(1); o[g][k] = v; return go('2031-06', saved({ '2031-06': conf(1, { office: o }) }), [row('2031-06', 1)]).from !== null; };
  const rates = [];
  for (const [g, kind] of [['visitAddons', 'visit'], ['daycareAddons', 'daycare']]) for (const k of R.OFFICE_KEYS[g]) {
    const opts = box.o.addonOptions[kind][k].opts, words = opts.map((x) => x[1]).join(' '), rate = /[%％]/.test(words);
    t('前提: 選択肢の文から率か単位かが1つに決まる: ' + g + '.' + k, rate !== /単位/.test(words), words);
    if (rate) rates.push(g + '.' + k);
    eq((rate ? '率は 0〜100 だけ' : '単位は 100 より大きくてよい') + '・今の選択肢は全部通る: ' + g + '.' + k,
      [[-1, 0, 100, 101, 99999, 100000].map((v) => okWith(g, k, v)), opts.every((x) => okWith(g, k, x[0]))], [rate ? [false, true, true, false, false, false] : [false, true, true, true, true, false], true]);
  }
  eq('率の項目（通所の同一建物減算は単位）', rates, ['visitAddons.tokuteijigyo', 'visitAddons.chiikiKasan', 'visitAddons.nursingKasan', 'visitAddons.douitsuGensan', 'daycareAddons.nursingKasan']);
}

say('■ 出荷の見張り');
{
  eq('出荷の表が決まりを守っている', R.check(), []);
  t('要る物が1つでも残っていれば国の行は0行', R.PREREQ.every((p) => p.done === true) || R.NATIONAL.length === 0, R.NATIONAL.length);
  t('要る物は14・印が重ならず・何をするかが書いてある', R.PREREQ.length === 14 && new Set(R.PREREQ.map((p) => p.id)).size === 14 && R.PREREQ.every((p) => p.id && p.what && typeof p.done === 'boolean'), R.PREREQ.map((p) => p.id));
  const done = [{ id: 'x', done: true }], left = [{ id: 'x', done: false }], P = (d) => [{ id: 'a', from: '2031-06-01', rate: true, done: d }];
  eq('見張りは、そろった行を通す', R.check({ national: [row('2031-06', 1)], plan: P(true), prereq: done }), []);
  for (const [name, o] of [
    ['要る物が残っているのに行がある', { national: [row('2031-06', 1)], plan: P(true), prereq: left }],
    ['行が覆うのに、予定の表が済んでいない', { national: [row('2031-06', 1)], plan: P(false), prereq: done }],
    ['予定の表が済んだのに、覆う行が無い', { national: [], plan: P(true), prereq: done }],
    ['出典なし', { national: [row('2031-06', 1, { src: null })], plan: P(false), prereq: done }],
    ['予定の表に無い項目', { national: [row('2031-06', 1, { covers: ['a', 'z'] })], plan: P(true), prereq: done }],
    ['同じ月の行が2つ', { national: [row('2031-06', 1), row('2031-06', 2)], plan: P(true), prereq: done }],
    ['何月分からの形が日付', { national: [row('2031-06-01', 1)], plan: P(false), prereq: done }]
  ]) t('見張りが見つける: ' + name, R.check(o).length > 0);

  /* 覆う項目: 6月の a と 8月の b。通る組と1点だけ違う組を並べ、見つけた事の中身まで見る */
  const AB = (doneA, doneB) => [{ id: 'a', from: '2031-06-01', rate: true, done: doneA }, { id: 'b', from: '2031-08-01', rate: true, done: doneB }, { id: 'c', from: '2031-06-01', rate: false, done: false }];
  const ck = (rows, plan) => R.check({ national: rows.map(([m, covers], i) => row(m, i, { covers })), plan, prereq: done });
  eq('覆う項目がそろった2行は通る（並びの順は問わない）', [ck([['2031-06', ['a']], ['2031-08', ['a', 'b']]], AB(true, true)), ck([['2031-08', ['b', 'a']], ['2031-06', ['a']]], AB(true, true)), ck([['2031-06', ['a']]], AB(true, false))], [[], [], []]);
  for (const [name, rows, plan, want] of [
    ['新しい行が前の項目を覆っていない', [['2031-06', ['a']], ['2031-08', ['b']]], AB(true, true), ['国の行2: 覆っていない項目がある（a）']],
    ['行の月を1か月早く書いて、先の月の項目を覆う', [['2031-06', ['a']], ['2031-07', ['a', 'b']]], AB(true, true), ['国の行2: まだ先の月の項目を覆っている（b）', '改定の予定の「b」の月と、初めて覆う国の行の月が合わない']],
    ['行の月が予定より遅い', [['2031-07', ['a']]], AB(true, false), ['改定の予定の「a」の月と、初めて覆う国の行の月が合わない']],
    ['行が先の月の項目まで覆う', [['2031-06', ['a', 'b']], ['2031-08', ['a', 'b']]], AB(true, true), ['国の行1: まだ先の月の項目を覆っている（b）', '改定の予定の「b」の月と、初めて覆う国の行の月が合わない']]
  ]) eq('見張りが見つける: ' + name, ck(rows, plan), want);
  eq('見張りが見つける: 国の行に、国が決める鍵でない物（書いても効かない）', R.check({ national: [row('2031-06', 1, { master: Object.assign(master(1), { sogoVisit: { X: { name: '架空', label: '架', units: 9999 } } }) })], plan: P(true), prereq: done }), ['国の行1: 国が決める鍵でない物がある（sogoVisit）']);
  t('国の鍵と施設の鍵で、計算の部品が報酬マスタから読む物の全部になる（単価だけは事業所情報の側で持つ）',
    R.NATIONAL_KEYS.concat(['sogoVisit', 'facilityType', 'feePerUnit', 'unitPrice']).sort().join() === Object.keys(CUC.DEFAULT_RATES).sort().join() && !R.FACILITY_PATCH_KEYS.some((k) => R.NATIONAL_KEYS.includes(k)));

  /* 数字: 単位・率・金額の書き方が無く、コードの数は番号と切り出しの位置だけ。形の確かめの範囲（RANGE の1行）は報酬の値ではないので除く */
  const file = FILE, body = file.replace(/\n {2}var RANGE = [^\n]*/, '');
  const VAL = /[0-9０-９][0-9０-９,，.．]*\s*(単位|[%％]|パーセント|万?円)/;
  const numbers = (x) => (x.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/'(?:[^'\\\n]|\\.)*'/g, ' ').replace(/\/\^[^\n]*?\$\//g, ' ').match(/\b\d+(\.\d+)?\b/g) || []).map(Number);
  if (R.NATIONAL.length === 0) {
    t('ファイルに単位数・率・金額の書き方が無い', !VAL.test(file), (VAL.exec(file) || [])[0]);
    t('コードの中の数は 0・1 と、日付の切り出しの 7・10 だけ', body !== file && numbers(body).every((n) => [0, 1, 7, 10].includes(n)), numbers(body));
    t('数字の見張りは空振りしない', VAL.test('1,234単位') && numbers('var a = { x: 9001 };').includes(9001));
  }
  t('時計・通信・端末の控え・画面に触らない', !/Date\.now|new Date\(\)|fetch|XMLHttp|Storage|document|console/.test(file));
  t('公開の許可がある', fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8').split('\n').includes('!/rate-versions.js'));
}

say('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
