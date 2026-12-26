/* 給与: 算定基礎届（定時決定）の札（payroll-santei-card.js）の試験（2026-12-26 本人指示）
   実行: node check/unit/payroll_santei_card_test.js
   守りたいこと: 6月に支給した月だけ出す・タブと同じ数え方・7月からの随時改定の人を分ける・届けない人・氏名のエスケープ・画面のつなぎ
   ★人と金額は架空。期待値は等級表の数字を直に書く */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const K = require(path.join(ROOT, 'payroll-santei-card.js')), ST = require(path.join(ROOT, 'payroll-santei.js'));
let ok = 0, ng = 0;
const t = (n, c, e) => { if (c) { ok++; console.log('  ✓ ' + n); } else { ng++; console.log('  ✗ ' + n + (e !== undefined ? ' → ' + JSON.stringify(e) : '')); } };
const per = (ym) => { const y = +ym.slice(0, 4), m = +ym.slice(5), p = m === 1 ? (y - 1) + '-12' : y + '-' + String(m - 1).padStart(2, '0'); return { from: p + '-16', to: ym + '-15' }; };
/* 人: { sid, name, std, base: 月→基本給, type, wd: 月→出勤日数, from: 取得日, retire, off: 健保なし } */
function boot(ym, people, o) {
  o = o || {}; const p = per(ym), conf = o.status !== 'none', at = (v) => typeof v === 'function' ? v(ym) : v;
  return { ok: true, ym, period: p, allowances: [], staff: people.map((x) => ({ staff_id: x.sid, emp_code: x.sid })), run: conf ? { status: o.status || 'confirmed', pay_date: ym + '-25' } : null,
    kintai: { summary_by_staff: { rows: [] } },
    profiles: people.map((x) => ({ staff_id: x.sid, name: x.name, data: { pay_type: x.type || 'monthly', base: at(x.base), entry_date: x.from || '2020-04-01', retire_date: x.retire || null, commute: {}, allowances: [], exclude: x.exclude ? at(x.exclude) : undefined, ins: { health: { on: !x.off, std: x.std, from: x.from || '2020-04-01' }, pension: { on: x.penOnly || !x.off, std: x.std } } } })),
    items: conf ? people.filter((x) => !(x.from && x.from > p.to)).map((x) => ({ staff_id: x.sid, name: x.name, frozen: { period: p, pay_date: ym + '-25' }, item: { lines: [{ sec: 'pay', code: 'basic', unit: at(x.base), amount: at(x.base), basis: x.seg && x.seg === ym ? '3/16〜3/31：半分 ／ 4/1〜4/15：半分' : '' }, { sec: 'att', code: 'workDays', qty: at(x.wd) || 20 }] } })) : [] };
}
const boots = (people, st) => K.months(2027).map((m) => boot(m, people, { status: m === '2027-07' ? 'none' : (st && st[m]) || 'confirmed' }));
const sum = (people, st, si) => K.summary(boots(people, st), { year: 2027, siMonth: si });

console.log('— 1. 出す月 —');
t('6月に支給した月だけ', K.yearOf('2027-06-25') === 2027 && K.yearOf('2027-05-25') === null && K.yearOf('2027-07-25') === null && K.yearOf(null) === null && K.yearOf('') === null);
t('読むのは2〜7月分（タブの3〜7月分と、昇給を比べる前の月分）', K.months(2027).join() === '2027-02,2027-03,2027-04,2027-05,2027-06,2027-07');
t('部品がそろっていれば出せる', K.ready() === true);

console.log('— 2. 数える —');
const A = { sid: 'a', name: '架空一郎', std: 200000, base: 222000 }, B = { sid: 'b', name: '架空二子', std: 200000, base: 200000 };
let r = sum([A, B]);
t('届に書く人2・等級が変わる人1・確かめる人0', r.file.length === 2 && r.change === 1 && r.review === 0, r);
t('変わる人が先・220,000 へ（9月分から）', r.file[0].name === '架空一郎' && r.file[0].next.health.std === 220000 && r.file[0].avg === 222000, r.file[0]);
t('新しい額を置く月分: 翌月徴収は10月分・当月徴収は9月分', r.runYm === '2027-10' && sum([A], null, 'current').runYm === '2027-09');
r = sum([A, { sid: 'c', name: '新入', std: 200000, base: 200000, from: '2027-06-01' }, { sid: 'd', name: '退職', std: 200000, base: 200000, retire: '2027-06-30' }, { sid: 'e', name: '保険なし', std: 0, base: 90000, off: true }]);
t('6月1日以降の取得と6月30日までの退職は「届けない人」・健保なしは数えない', r.file.length === 1 && r.out.map((x) => x.name).sort().join() === '新入,退職', r.out);
r = sum([Object.assign({}, B, { type: 'hourly', base: 1200, wd: 10 })]);
t('日数が足りる月の無いパートは従前のまま（届には書く）', r.file.length === 1 && r.file[0].state === 'keep' && r.change === 0, r.file);
r = sum([A], { '2027-05': 'draft' });
t('確定していない月があれば「確かめる」', r.review === 1 && r.file[0].state === 'review' && /確定していない/.test(r.file[0].why.join()), r.file);

console.log('— 3. 7月からの随時改定 —');
const up = (f, to, at) => (ym) => ym >= at ? to : f;
r = sum([{ sid: 'f', name: '四月昇給', std: 200000, base: up(200000, 260000, '2027-04') }, A]);
t('4月に昇給し2等級以上なら、算定基礎届は要らない人に分ける', r.skip.length === 1 && r.skip[0].name === '四月昇給' && r.file.length === 1, r);
r = sum([{ sid: 'g', name: '五月昇給', std: 200000, base: up(200000, 260000, '2027-05') }]);
t('5月の昇給は8月からの改定なので、届に書く人のまま', r.skip.length === 0 && r.file.length === 1, r);
r = sum([{ sid: 'h', name: '小さい昇給', std: 200000, base: up(200000, 212000, '2027-04') }]);
t('2等級に届かない4月の昇給は、届に書く人のまま', r.skip.length === 0 && r.file.length === 1 && r.file[0].state === 'ok', r);

r = sum([{ sid: 'i', name: '途中昇給', std: 200000, base: up(200000, 260000, '2027-04'), seg: '2027-04' }]);
t('期間の途中の昇給は「要らない」と言い切らず確かめる', r.skip.length === 0 && r.review === 1 && /7月からの随時改定に当たるかも/.test(r.file[0].why.join()), r);

console.log('— 3b. 黙って落とさない（反証レビュー 2026-12-26） —');
r = sum([Object.assign({}, B, { exclude: true })]);
t('「計算から外す（休職）」でも健康保険に入っていれば「確かめる」に出す', r.file.length === 1 && r.review === 1 && /計算から外す/.test(r.file[0].why.join()), r);
r = sum([Object.assign({}, B, { exclude: true, off: true })]);
t('保険に入っていない「計算から外す」の人は数えない', r.file.length === 0 && r.out.length === 0, r);
r = sum([B], { '2027-04': 'none', '2027-05': 'none', '2027-06': 'none' });
t('4〜6月の回が無い時は「変わらない」でなく確かめる', r.review === 1 && r.file[0].state === 'review', r);
r = sum([Object.assign({}, B, { type: 'hourly', base: 1200, wd: 10 })], { '2027-05': 'draft' });
t('日数の足りないパートでも、確定していない月があれば確かめる', r.review === 1 && r.file[0].state === 'review', r);
r = sum([Object.assign({}, B, { off: true, penOnly: true })]);
t('厚生年金だけの人は黙って落とさず確かめる', r.review === 1 && /厚生年金に入って/.test(r.file[0].why.join()), r);

console.log('— 4. タブと同じ数え方 —');
{ const bs = boots([A, B]), s = ST.compute({ mode: 'teiji', year: 2027, applyYm: '2027-09', people: ST.fromItems({ payMonths: ST.teijiMonths(2027), boots: bs, curYm: '2027-07' }).people }), k = K.summary(bs, { year: 2027 });
  t('等級が変わる人数がタブの部品と同じ', s.counts.change === k.change && s.counts.all - s.counts.out === k.file.length); }

console.log('— 5. 描く —');
const H = (s) => K.cardHtml(s, true, '2027-07-12');
t('読み込み中・読めない時の文', /読んでいます/.test(H(null)) && /読めませんでした/.test(H({ state: 'err' })));
const h = H({ state: 'ok', res: sum([Object.assign({}, A, { name: '<b>架空</b>' })]) });
t('氏名はエスケープ', !h.includes('<b>架空') && h.includes('&lt;b&gt;架空'));
t('期限・タブを開くボタン・いつの給与から変わるか', /7月12日まで/.test(h) && /data-tab="santei"/.test(h) && /2027年10月分の給与から/.test(h));

console.log('— 6. 画面のつなぎ —');
const PJ = read('payroll.js'), PL = read('payroll-list.js'), PH = read('payroll.html');
t('公開の許可・payroll-list.js より前・数える部品より後に読む', read('.gitignore').split('\n').includes('!/payroll-santei-card.js') && PH.indexOf('<script src="payroll-zuiji.js') < PH.indexOf('<script src="payroll-santei-card.js') && PH.indexOf('<script src="payroll-santei-card.js') < PH.indexOf('<script src="payroll-list.js') && PH.indexOf('<script src="payroll-santei-card.js') > 0);
t('随時改定の札の結果を捨てる5か所（確定のやり直し・金額を隠す・鍵・覆い・月分の切り替え）と読み直しで、いつも一緒に捨てる', (PJ.match(/shB = null; tkB = null;/g) || []).length === 5 && /tkB = null; bs = normBoot\(r\); shB = null;/.test(PJ) && (PJ.match(/shB = null;/g) || []).length === 8, (PJ.match(/shB = null;/g) || []).length);
t('月分を変えても開いた回の番号を引き継ぐ（落とすと失敗の時に読み続ける）', /shN: st\.shN, tkN: st\.tkN, ym: c\.ym/.test(PL));
t('札から開く時は定時決定の表にする', /data-tab="santei" data-st-teiji/.test(h) && /hasAttribute\('data-st-teiji'\)/.test(PJ));
t('開いた時だけ読む', /k === 'tk' && d\.open && !was/.test(PL) && /st\.open\.tk && st\.ym === c\.ym && wantTk/.test(PL));
t('札の部品は通信・端末の控え・console を使わない', !/fetch|localStorage|sessionStorage|console\.|innerHTML/.test(read('payroll-santei-card.js')));
console.log('\n合計: ' + ok + ' 件成功 / ' + ng + ' 件失敗'); process.exit(ng ? 1 : 0);
