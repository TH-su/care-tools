/* 体重管理の「見張り」の純関数（weight-watch-calc.js）の試験（2026-12-18 本人指示）。
   守りたいこと:
     1 目安の既定は 1か月5%・3か月7.5%・6か月10%の減り・BMI 18.5 未満（今の低栄養リスクの「高」と同じ数）。施設情報で直せ、崩れた欄だけ既定に戻す
     2 判定は境目を含む（5.0% は当たる・18.5 は当たらない）。増えた方・数の無い方は当たらない
     3 摂取低下の1日の判定は申送ビューア（moushiokuri-viewer.html の vmMealDayLow・VM_MEAL_HALF）と同じ答え
     4 食事の行は氏名で寄せ、名簿に同じ名前が2人いれば寄せない（dup）・記録が無ければ none（0日と言わない）
     5 渡す物は番号・月・数字だけ（氏名・居室・文を通さない）。受け取りは確かめ直し、崩れた物は捨てる
     6 議題の1行・手紙の文に氏名が入らない。手紙は観察を「確認されております」で書き、お願いは依頼の形
     7 メニューの札は人数と日付だけ・30日を過ぎた・先の日付・0人・形の違う控えは出さない
   実行: node check/unit/weight_watch_calc_test.js
   架空データのみ（氏名は「テスト 一郎」のような架空の名前だけ）。 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const W = require(path.join(ROOT, 'weight-watch-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
function cut(src, name) {
  const h = src.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('not found: ' + name);
  let d = 0, i = src.indexOf('{', h), q = null;
  for (; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '{') d++; else if (c === '}') { d--; if (d === 0) return src.slice(h, i + 1); }
  }
  throw new Error('unbalanced: ' + name);
}

console.log('— 1. 目安と施設情報 —');
{
  const d = W.thresholdsOf(null);
  t('既定は 5・7.5・10・18.5・14日', d.loss1 === 5 && d.loss3 === 7.5 && d.loss6 === 10 && d.bmi === 18.5 && d.mealDays === 14 && d.bad.length === 0, d);
  const c = W.thresholdsOf({ loss1: 4, bmi: 20 });
  t('書いた欄だけ差し替える', c.loss1 === 4 && c.loss3 === 7.5 && c.bmi === 20 && c.bad.length === 0, c);
  const b = W.thresholdsOf({ loss1: 'x', loss3: -1, loss6: 80, bmi: 3, mealDays: 7.5 });
  t('崩れた欄は既定に戻し名前を返す', b.loss1 === 5 && b.loss3 === 7.5 && b.loss6 === 10 && b.bmi === 18.5 && b.mealDays === 14 && b.bad.join() === 'loss1,loss3,loss6,bmi,mealDays', b);
  t('配列・文字は丸ごと既定', W.thresholdsOf([1]).bad[0] === 'weightWatch' && W.thresholdsOf('a').loss1 === 5);
  t('確かめは知らない欄も止める', W.checkSection({ loss1: 4, foo: 1 }).join() === 'foo' && W.checkSection({ loss1: 4 }).length === 0);
  t('今の低栄養リスクの「高」と同じ数（weight-record.html の wrNutritionRisk）', (() => {
    const src = fs.readFileSync(path.join(ROOT, 'weight-record.html'), 'utf8'); const f = cut(src, 'wrNutritionRisk');
    return /l1 >= 5\)/.test(f) && /l3 >= 7\.5\)/.test(f) && /l6 >= 10\)/.test(f) && /bmi < 18\.5/.test(f);
  })());
}

console.log('— 2. 判定 —');
{
  const th = W.thresholdsOf(null);
  t('1か月5.0%は当たる', W.judge({ loss1: 5 }, th).hits.join() === 'loss1');
  t('4.9%は当たらない', !W.judge({ loss1: 4.9 }, th).hit);
  t('3か月7.5%・6か月10%', W.judge({ loss3: 7.5, loss6: 10 }, th).hits.join() === 'loss3,loss6');
  t('BMI 18.5 は当たらない・18.4 は当たる', !W.judge({ bmi: 18.5 }, th).hit && W.judge({ bmi: 18.4 }, th).hits.join() === 'bmi');
  t('増えた方（負の減り）は当たらない', !W.judge({ loss1: -8, loss3: -9 }, th).hit);
  t('数の無い方・壊れた値は当たらない', !W.judge({}, th).hit && !W.judge(null, th).hit && !W.judge({ loss1: 'x', bmi: NaN }, th).hit);
  t('施設の目安を使う', W.judge({ loss1: 3 }, W.thresholdsOf({ loss1: 3 })).hit);
}

console.log('— 3. 摂取低下の1日の判定は申送ビューアと同じ —');
{
  const src = fs.readFileSync(path.join(ROOT, 'moushiokuri-viewer.html'), 'utf8');
  const half = src.match(/var VM_MEAL_HALF\s*=\s*\{\s*max:(\d+),\s*minMeals:(\d+)\s*\}/);
  t('VM_MEAL_HALF の値が同じ', half && +half[1] === W.MEAL_HALF.max && +half[2] === W.MEAL_HALF.minMeals, half && half.slice(1));
  const ctx = {}; vm.createContext(ctx);
  vm.runInContext('var VM_MEAL_HALF = { max:' + half[1] + ', minMeals:' + half[2] + ' };' + cut(src, 'vmNum') + cut(src, 'vmMealDayLow'), ctx);
  const vals = [null, undefined, 0, 3, 5, 7, 10, 'x', 4.5, NaN];
  let same = 0, all = 0, bad = null;
  for (let i = 0; i < 3000; i++) {
    const row = {};
    ['bMain', 'bSide', 'lMain', 'lSide', 'dMain', 'dSide'].forEach((k) => { const v = vals[(i * 7 + k.length * 13 + (i % 11) * k.charCodeAt(0)) % vals.length]; if (v !== undefined) row[k] = v; });
    const a = JSON.stringify(ctx.vmMealDayLow(row)), b = JSON.stringify(W.mealDayLow(row));
    all++; if (a === b) same++; else if (!bad) bad = { row, a, b };
  }
  t('3000通りの1日の行で答えが同じ', same === all, bad);
  t('空の行・null', JSON.stringify(ctx.vmMealDayLow(null)) === JSON.stringify(W.mealDayLow(null)));
  t('normName が申送ビューアと同じ', (() => {
    const c2 = {}; vm.createContext(c2); vm.runInContext(cut(src, 'normName'), c2);
    return ['テスト　一郎様', ' テスト 一郎 さん', 'テスト一郎殿', 'テスト一郎'].every((s) => c2.normName(s) === W.normName(s));
  })());
}

console.log('— 4. 氏名で寄せる・同じ名前・記録なし —');
{
  const meals = [
    { date: '2026-12-10', name: 'テスト 一郎', bMain: 3, bSide: 3, lMain: 2, lSide: 2, dMain: 10, dSide: 10 },   // 2食が半分以下＝低下
    { date: '2026-12-11', name: 'テスト一郎様', bMain: 10, bSide: 10, lMain: 10, lSide: 10 },                    // 低下でない
    { date: '2026-12-12', name: 'テスト 一郎', bMain: 1 }, { date: '2026-12-12', name: 'テスト 一郎', lMain: 1 },     // 同じ日の2行を寄せて低下
    { date: '2026-11-01', name: 'テスト 一郎', bMain: 0, lMain: 0 },                                             // 期間の外
    { date: '2026-12-11', name: '架空 花子', bMain: 0, lMain: 0 },
    { date: '2026-12-11', name: '同名 太郎', bMain: 0, lMain: 0 },
  ];
  const people = [{ key: 'a', name: 'テスト 一郎' }, { key: 'b', name: '架空 花子' }, { key: 'c', name: '同名 太郎' }, { key: 'd', name: '同名　太郎' }, { key: 'e', name: '記録 無し' }, { key: 'f', name: '' }];
  const r = W.mealByPerson(meals, people, '2026-12-05', '2026-12-18');
  t('寄せた方の低下の日数と記録の日数', r.a.state === 'ok' && r.a.low === 2 && r.a.rec === 3, r.a);
  t('ほかの方の行を混ぜない', r.b.state === 'ok' && r.b.low === 1 && r.b.rec === 1, r.b);
  t('名簿に同じ名前が2人いれば寄せない（dup）', r.c.state === 'dup' && r.d.state === 'dup');
  t('記録の無い方は none（0日と言わない）', r.e.state === 'none' && r.f.state === 'none');
  t('期間（今日を含む直近14日）', JSON.stringify(W.mealRange('2026-12-18', 14)) === JSON.stringify({ from: '2026-12-05', to: '2026-12-18' }) && W.mealRange('x', 14) === null);
  t('崩れた期間は null', W.mealLowOf(meals, '2026-12-18', '2026-12-01') === null);
}

console.log('— 5. 渡す物 —');
{
  const th = W.thresholdsOf(null);
  const p = W.payload({ id: 'R001', ym: '2026-12', loss1: 5.234, loss3: 8.01, loss6: null, bmi: 17.94, kg: 42.13, meal: { state: 'ok', low: 3, rec: 12 }, mealDays: 14, th, name: 'テスト 一郎', room: '201' });
  t('番号・月・数字だけを持つ（小数1桁に丸める）', p && p.id === 'R001' && p.loss1 === 5.2 && p.loss3 === 8 && p.bmi === 17.9 && p.kg === 42.1 && p.meal.low === 3, p);
  t('氏名・居室は通さない', !JSON.stringify(p).includes('テスト') && !('room' in p) && !('name' in p));
  t('番号の形が違えば作らない', W.payload({ id: 'R 1', ym: '2026-12', loss1: 5 }) === null && W.payload({ id: 'R1', ym: '2026-13', loss1: 5 }) === null);
  t('数が1つも無ければ作らない', W.payload({ id: 'R1', ym: '2026-12' }) === null);
  t('受け取りは知らない項目を捨てる', (() => { const q = W.payloadOf(Object.assign({}, p, { name: 'テスト', text: '<b>x</b>' })); return q && !('name' in q) && !('text' in q); })());
  t('崩れた数・摂取の形・目安は捨てる', W.payloadOf(Object.assign({}, p, { loss1: 'x' })) === null && W.payloadOf(Object.assign({}, p, { meal: { low: 9, rec: 3 } })) === null &&
    W.payloadOf(Object.assign({}, p, { th: { loss1: 99 } })) === null && W.payloadOf(Object.assign({}, p, { v: 2 })) === null && W.payloadOf(null) === null);
  t('摂取の数に期間が無ければ捨てる', W.payloadOf(Object.assign({}, p, { mealDays: null })) === null);
}

console.log('— 6. 議題の1行・手紙の文 —');
{
  const th = W.thresholdsOf(null);
  const p = W.payload({ id: 'R001', ym: '2026-12', loss1: 5.2, loss3: 8, loss6: -1, bmi: 17.9, kg: 42.1, meal: { state: 'ok', low: 3, rec: 12 }, mealDays: 14, th });
  const line = W.agendaLine(p);
  t('議題の1行', line === '体重の見張り（2026年12月）：1か月で5.2%減・3か月で8.0%減・6か月で1.0%増・BMI 17.9・摂取低下 3日（直近14日）。食事の形・量と受診の要否を話し合う', line);
  const tx = W.letterText(p);
  t('手紙は観察・数・お願いの形', /42\.1kgで、1か月で5\.2%減/.test(tx) && /確認されております/.test(tx) && /BMI は 17\.9 です/.test(tx) && /3日（記録のある日12日）/.test(tx) && /ご確認いただけますと幸いです。$/.test(tx), tx);
  t('「——」を使わない', !/——/.test(tx + line));
  t('摂取の記録が無ければ摂取の文を出さない', !/摂取/.test(W.letterText(W.payload({ id: 'R1', ym: '2026-12', bmi: 17 }))));
  t('崩れた物は空', W.agendaLine({ v: 1 }) === '' && W.letterText('x') === '');
}

console.log('— 7. メニューの札 —');
{
  const d = W.dueRecord(3, '2026-12-18');
  t('控えは人数と日付だけ', JSON.stringify(d) === '{"v":1,"ww":true,"n":3,"at":"2026-12-18"}');
  t('札の文', W.badgeText(JSON.stringify(d), '2026-12-20') === '体重の見張り3人（12/18時点）');
  t('0人・先の日付・30日を過ぎた・形の違う控えは出さない', W.badgeText(JSON.stringify(W.dueRecord(0, '2026-12-18')), '2026-12-18') === '' &&
    W.badgeText(JSON.stringify(d), '2026-12-17') === '' && W.badgeText(JSON.stringify(d), '2027-01-18') === '' &&
    W.badgeText('{"v":1,"n":3,"at":"2026-12-18"}', '2026-12-18') === '' && W.badgeText('x', '2026-12-18') === '');
  t('年をまたぐと年を付ける', W.badgeText(JSON.stringify(d), '2027-01-05') === '体重の見張り3人（2026/12/18時点）');
}

console.log(`\n${pass} 件合格 / ${fail} 件不合格`);
process.exit(fail ? 1 : 0);
