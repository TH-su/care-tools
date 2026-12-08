/* 担当者会議 → 週間計画「次の計画の候補」（meeting-plan-calc.js）の純関数の試験（2026-12-08 本人指示）
   実行: node check/unit/meeting_plan_calc_test.js
   守りたいこと:
     1. 決まった書き方の行だけを候補にする（種類・区分・入浴・曜日・時間・回数・開始日・追加／変更／中止）
     2. 曜日でない「月」「日」「水」（日付・「日中」「水分」「曜日」の日）を曜日と読まない。dayOfWeek は 0=月
     3. 読めない行は理由つきで返し、捨てない。「継続」「変更なし」は変更として読まない。訪問看護・デイケアは対象外
     4. 曜日の無い「週2回」は予定にしない（人が決める）。回数と曜日の数が違えば知らせる
     5. 渡す本文は番号・開催日・形の正しい候補だけ（原文・氏名を持たない）。受け取った本文は確かめ直す
     6. 予定へ当てる時は引数を書き換えない。中止は書いた条件に合う予定だけ、変更は同じ種類（区分）の予定を外して入れる
     7. 使い方の見本はそのまま3件とも読める
     8. 担当者会議・週間計画の画面は、受け渡しに localStorage・sessionStorage・URL の中身を使わず、外部の AI を呼ばない
     9. 反証レビューの指摘（年・日付の頭・日付の後の曜日・動きの語の重なり・入浴の中止・継続の行・祝・変更の2行・引き継ぎ）
   ★文章はすべて架空。 */
'use strict';
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..', '..');
const M = require(path.join(ROOT, 'meeting-plan-calc.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const one = (line, held) => M.extract(line, held || '2026-11-20').cands[0];
const J = JSON.stringify;

console.log('— 1. 決まった書き方を読む —');
{
  const a = one('・通所介護（入浴あり）を 月・水・金 9:00〜16:00 で追加（週3回）12月1日から');
  t('通所介護の追加', a && a.ok && a.op === 'add' && a.serviceType === 'daycare' && a.bathing === true && J(a.days) === '[0,2,4]' &&
    a.start === '09:00' && a.end === '16:00' && a.count === 3 && a.from === '2026-12-01' && a.warn.length === 0, a);
  const b = one('訪問介護（身体１）を 火・木 10:00〜10:30 に変更 2027/1/4から');
  t('訪問介護の変更（区分は選択肢の値＝全角数字のまま）', b && b.ok && b.op === 'change' && b.serviceType === 'visit' && b.category === '身体１' &&
    J(b.days) === '[1,3]' && b.from === '2027-01-04', b);
  const c = one('ヘルパー（生活２）の土曜 14:00〜14:45 を中止 12/1から');
  t('ヘルパー＝訪問介護の中止', c && c.ok && c.op === 'stop' && c.category === '生活２' && J(c.days) === '[5]' && c.start === '14:00' && c.from === '2026-12-01', c);
  const d = one('デイサービス 月曜日と木曜日 9時〜15時半 入浴なし 2026年12月7日から');
  t('「月曜日と木曜日」「9時〜15時半」「入浴なし」・動きが無くても曜日と時間があれば追加', d && d.ok && d.op === 'add' && J(d.days) === '[0,3]' &&
    d.start === '09:00' && d.end === '15:30' && d.bathing === false && d.from === '2026-12-07', d);
  const e = one('訪問介護（身体２）を月〜金 午後2時〜2時半 追加 来月から');
  t('「月〜金」の範囲・午後は終わりにも効く・来月＝会議の翌月1日', e && e.ok && J(e.days) === '[0,1,2,3,4]' && e.start === '14:00' && e.end === '14:30' && e.from === '2026-12-01', e);
  const f = one('ﾃﾞｲｻｰﾋﾞｽを毎日 ９：００～１６：００ で追加 １２月１日から');
  t('全角・半角カナ・全角の時刻（NFKC）・毎日', f && f.ok && J(f.days) === '[0,1,2,3,4,5,6]' && f.start === '09:00' && f.end === '16:00' && f.from === '2026-12-01', f);
  const g = one('訪問介護（身体01）平日 8:00-8:15 開始 12月1日から');
  t('「身体01」を「身体０１」に、平日＝月〜金', g && g.ok && g.category === '身体０１' && J(g.days) === '[0,1,2,3,4]' && g.start === '08:00' && g.end === '08:15', g);
  const h = one('訪問介護（身体１生活１）月 9:00〜10:00 追加 12月1日から');
  t('長い区分を先に当てる（身体１生活１を身体１にしない）', h && h.category === '身体１生活１', h);
  const y = one('通所介護 月 9:00〜16:00 追加 1月5日から', '2026-12-20');
  t('年の無い日付が会議の60日以上前なら翌年', y && y.from === '2027-01-05', y);
  const y2 = one('通所介護 月 9:00〜16:00 追加 12月1日から', '2026-12-20');
  t('会議の少し前の日付はその年のまま（さかのぼりの決定）', y2 && y2.from === '2026-12-01', y2);
}

console.log('— 2. 曜日でない字を曜日と読まない —');
{
  const a = one('通所介護（入浴あり）は水分をとって日中は離床、木 9:00〜16:00 追加 12月1日から');
  t('「水分」「日中」「12月1日」の水・日・月を曜日にしない', a && J(a.days) === '[3]', a && a.days);
  const b = one('デイサービス 日曜日 9:00〜16:00 追加 12月6日から');
  t('「日曜日」は日曜だけ（「曜日」の日を2つ目にしない）', b && J(b.days) === '[6]', b && b.days);
  const c = one('デイサービス 土日 9:00〜16:00 追加 12月6日から');
  t('「土日」は土・日', c && J(c.days) === '[5,6]', c && c.days);
  t('週間計画の dayOfWeek と同じ並び（0=月）', J(M.DAYS) === J(['月', '火', '水', '木', '金', '土', '日']));
}

console.log('— 3. 読めない行・対象外・継続 —');
{
  const r = M.extract(['デイサービスは継続。', '訪問看護を月・木で追加 9:00〜10:00', 'デイケアを月で追加 9:00〜12:00', '水分をしっかり取る',
    'ヘルパーを週2回にしたい', '訪問介護を 月 9:00〜9:30 追加 12月1日から', '通所介護と訪問介護を月 9:00〜10:00 追加',
    '通所介護 月 9:00〜10:00 と 13:00〜14:00 追加', '通所介護 月 16:00〜9:00 追加', '通所介護 月 9:00〜16:00 追加 12月1日と12月8日'].join('\n'), '2026-11-20');
  t('「継続」・訪問看護・デイケア・サービスの無い行は候補にしない（rest に原文のまま残す）', r.rest.length === 4 && r.rest[0] === 'デイサービスは継続' && r.rest[1].indexOf('訪問看護') === 0, r.rest);
  const ng = r.cands.filter(c => !c.ok);
  t('読めない行は理由つきで返す（6件・捨てない）', r.cands.length === 6 && ng.length === 6 && ng.every(c => c.why && c.line), r.cands.map(c => c.why));
  t('週2回だけで曜日が無い → 動きが読めない', /追加・変更・中止/.test(ng[0].why), ng[0].why);
  t('訪問介護の区分が無い → 入れない', /区分/.test(ng[1].why), ng[1].why);
  t('1行に2つのサービス', /2つのサービス/.test(ng[2].why), ng[2].why);
  t('時間が2つ', /時間が2つ/.test(ng[3].why), ng[3].why);
  t('終わりが始めより前', /時間が読めません/.test(ng[4].why), ng[4].why);
  t('日付が2つ', /日付が2つ/.test(ng[5].why), ng[5].why);
  const w = one('訪問介護（身体１）を 週3回 月・木 10:00〜10:30 追加');
  t('回数と曜日の数の違い・開始日なしは知らせる（入れられる）', w && w.ok && w.warn.length === 2, w && w.warn);
  const z = one('デイサービスを週3回に増やす 12月1日から');
  t('回数だけで曜日が無い追加は入れない（曜日は人が決める）', z && !z.ok && /曜日が書かれていません/.test(z.why), z);
  const big = M.extract(Array.from({ length: 40 }, (_, i) => '通所介護 月 9:00〜16:00 追加 12月1日から').join('\n'), '2026-11-20');
  t('候補は30件まで（残りは rest）', big.cands.length === 30 && big.rest.length === 10);
  t('空・null でも例外を出さない', M.extract(null, null).cands.length === 0 && M.extract('', '壊れ').rest.length === 0);
}

console.log('— 5. 渡す本文・受け取る本文 —');
{
  const r = M.extract(['通所介護（入浴あり）を 月・水・金 9:00〜16:00 で追加 12月1日から', 'ヘルパーを週2回にしたい', '架空 太郎さんの訪問介護（身体１）を 火 10:00〜10:30 に変更'].join('\n'), '2026-11-20');
  const p = M.payload('R001', '2026-11-20', r.cands);
  t('渡すのは使える候補だけ（読めない行は渡さない）', p.v === 1 && p.mid === 'R001' && p.held === '2026-11-20' && p.cands.length === 2, p);
  t('渡す本文に原文（line・氏名）・理由・知らせを入れない', JSON.stringify(p).indexOf('架空') < 0 && p.cands.every(c => !('line' in c) && !('why' in c) && !('warn' in c)), p);
  t('受け取った本文は確かめ直して同じ形', J(M.normPayload(JSON.parse(JSON.stringify(p)))) === J(p));
  t('番号の形が違う・中身が無い・版が違う本文は捨てる', M.normPayload({ v: 1, mid: 'a b', held: '', cands: p.cands }) === null &&
    M.normPayload({ v: 1, mid: 'R1', cands: [] }) === null && M.normPayload({ v: 2, mid: 'R1', cands: p.cands }) === null && M.normPayload('x') === null);
  const bad = M.normPayload({ v: 1, mid: 'R1', held: '2026-13-01', cands: [
    { op: 'add', serviceType: 'visit', category: '<img>', days: [1], start: '10:00', end: '10:30' },
    { op: 'add', serviceType: 'daycare', days: [9, 1, 1, '2'], start: '09:00', end: '16:00', from: '2026-12-01', bathing: 'yes' },
    { op: 'drop', serviceType: 'daycare' }, { op: 'stop', serviceType: 'visit', category: '身体１', start: '25:00', end: '10:00' }] });
  t('崩れた候補は捨てる・直せる所は直す（区分は選択肢だけ・曜日は0〜6の重ならない数・時刻は形のある時だけ）', bad && bad.held === '' && bad.cands.length === 2 &&
    J(bad.cands[0].days) === '[1]' && bad.cands[0].bathing === null && bad.cands[1].op === 'stop' && bad.cands[1].start === '', bad);
}

console.log('— 6. 予定へ当てる —');
{
  const evs = [
    { id: 'a', dayOfWeek: 1, serviceType: 'visit', category: '身体１', startTime: '09:00', endTime: '09:30', detail: '架空', bathing: false },
    { id: 'b', dayOfWeek: 3, serviceType: 'visit', category: '身体１', startTime: '09:00', endTime: '09:30', bathing: false },
    { id: 'c', dayOfWeek: 5, serviceType: 'visit', category: '生活２', startTime: '14:00', endTime: '14:45', bathing: false },
    { id: 'd', dayOfWeek: 0, serviceType: 'daycare', category: '', startTime: '09:00', endTime: '16:00', bathing: true }];
  const snap = J(evs);
  let n = 0; const mk = () => 'n' + (++n);
  const chg = one('訪問介護（身体１）を 火・木 10:00〜10:30 に変更 12月1日から');
  t('変更が外す予定は同じ種類・同じ区分の全部', J(M.matchEvents(evs, chg).map(e => e.id)) === '["a","b"]');
  const r1 = M.applyCands(evs, [chg], mk);
  t('変更: 2件外して2件足す・足した予定は書いた曜日と時間', r1.removed === 2 && r1.added === 2 && r1.events.length === 4 &&
    J(r1.events.filter(e => e.id[0] === 'n').map(e => [e.dayOfWeek, e.category, e.startTime, e.endTime])) === J([[1, '身体１', '10:00', '10:30'], [3, '身体１', '10:00', '10:30']]), r1);
  t('引数の予定を書き換えない', J(evs) === snap);
  const stopX = one('訪問介護（生活２）の 土 14:00〜14:45 を中止');
  const stopY = one('訪問介護（生活２）の 金 14:00〜14:45 を中止');
  t('中止は曜日・時間が合う予定だけ外す（合わなければ外さない）', M.applyCands(evs, [stopX], mk).removed === 1 && M.applyCands(evs, [stopY], mk).removed === 0 &&
    M.matchEvents(evs, stopY).length === 0);
  const add = one('通所介護（入浴あり）を 水 9:00〜16:00 で追加');
  const r2 = M.applyCands(evs, [add], mk);
  t('追加は外さない・通所の入浴と空の区分', r2.removed === 0 && r2.added === 1 && r2.events[4].serviceType === 'daycare' && r2.events[4].bathing === true && r2.events[4].category === '');
  t('崩れた候補は当てずに数える', M.applyCands(evs, [{ op: 'x' }, null], mk).skipped === 2);
  t('要約の1行（氏名を持たない）', M.summary(chg) === '変更：訪問介護（身体１）　火・木　10:00〜10:30　12月1日から', M.summary(chg));
}

console.log('— 7. 使い方の見本 —');
{
  const H = fs.readFileSync(path.join(ROOT, 'help.html'), 'utf8');
  const at = H.indexOf('id="sec-care-meeting"'), end = H.indexOf('</section>', at);
  const ex = /<pre class="ex" data-ex="plan">([\s\S]*?)<\/pre>/.exec(at >= 0 ? H.slice(at, end) : '');
  const r = M.extract(ex ? ex[1] : '', '2026-11-20');
  t('★使い方の見本は3件とも読める（追加・変更・中止）', !!ex && r.cands.length === 3 && r.cands.every(c => c.ok && c.warn.length === 0) &&
    r.cands.map(c => c.op).join(',') === 'add,change,stop' && r.rest.length === 0, r);
}

console.log('— 8. 画面の受け渡しの作法 —');
{
  const cm = fs.readFileSync(path.join(ROOT, 'care-meeting.html'), 'utf8');
  const cs = fs.readFileSync(path.join(ROOT, 'care-schedule.html'), 'utf8');
  const cmBlk = cm.slice(cm.indexOf('週間計画へ「次の計画の候補」を渡す'), cm.indexOf('function onEdClick_('));
  const csBlk = cs.slice(cs.indexOf('担当者会議から渡された「次の計画の候補」（2026-12-08'), cs.indexOf('// ── Init ──'));
  t('両方の画面に受け渡しの区画がある', cmBlk.length > 500 && csBlk.length > 500);
  t('受け渡しで localStorage・sessionStorage を使わない', !/(localStorage|sessionStorage)\.(setItem|getItem|removeItem)/.test(cmBlk + csBlk));
  t('URL に載せるのは入居者の番号と「会議から」の印だけ', /care-schedule\.html\?masterId='\+encodeURIComponent\(String\(c\.id\)\)\+'&from=meeting'/.test(cmBlk) &&
    (cmBlk.match(/care-schedule\.html/g) || []).length === 1);
  t('受け渡しは同じサイトの相手だけ（送る先と受ける元を確かめる）', /postMessage\([^)]*location\.origin\)/.test(cmBlk) && /ev\.origin!==location\.origin/.test(cmBlk) &&
    /ev\.source!==h\.win/.test(cmBlk) && /ev\.origin !== location\.origin/.test(csBlk) && /ev\.source !== op/.test(csBlk));
  t('週間計画は受け取った本文を確かめ直す（normPayload）・本物へ書かず予約の編集の砂場へ入れる', /normPayload\(/.test(csBlk) && /SIM\.enter\(null, \{ kind: 'plan'/.test(csBlk) &&
    !/saveDB\(|csPlanCommit_\(|SYNC\.push\(/.test(csBlk));
  t('外部の AI を呼ばない（su-ai・AI の中継を使わない）', !/su-ai|SUAi|aiCall|anthropic|openai/i.test(cmBlk + csBlk + fs.readFileSync(path.join(ROOT, 'meeting-plan-calc.js'), 'utf8')));
  t('部品は両方の画面で同じ版', (cm.match(/meeting-plan-calc\.js\?v=([\d.-]+)/g) || []).concat(cs.match(/meeting-plan-calc\.js\?v=([\d.-]+)/g) || []).every((v, i, a) => v === a[0]) &&
    /meeting-plan-calc\.js\?v=/.test(cm) && /meeting-plan-calc\.js\?v=/.test(cs));
  t('現場の端末では受け取らない', /suGetDeviceRole\(\) === 'field'\) return/.test(csBlk));
  t('確定した記録にだけ「週間計画へ渡す」を出す', /e\.status==='final'\?btnHtml_\('to-plan'/.test(cm));
}

console.log('\n— 9. 反証レビューで見つかった読み違い・当て違い（2026-12-08） —');
{
  const H = '2026-12-08';
  const o = (l) => M.extract(l, H).cands[0];
  const a = o('2028/4/1から通所介護を 月 9:00〜16:00 で追加');
  t('行頭の年を番号として削らない', a && a.ok && a.from === '2028-04-01', a);
  const b = o('12月15日から、通所介護を 月 9:00〜16:00 で追加');
  t('行頭の日付を番号として削らない', b && b.ok && b.from === '2026-12-15', b);
  const b2 = o('(2) 通所介護を 火 9:00〜16:00 で追加');
  t('「(2)」「1.」の番号は削る', b2 && b2.ok && J(b2.days) === '[1]' && o('1. 通所介護を 月 9:00〜16:00 で追加').ok);
  const c = o('通所介護を 水 9:00〜16:00 で追加 1月6日（月）から');
  t('日付の後の（月）を曜日と読まない', c && c.ok && J(c.days) === '[2]' && c.from === '2027-01-06', c);
  const c2 = o('通所介護を 水 9:00〜16:00 で追加 2027/1/4(月)から');
  t('年つきの日付の後の(月)も曜日と読まない', c2 && J(c2.days) === '[2]', c2);
  const d = o('通所介護（入浴あり）を 月・水・金 9:00〜16:00 に変更（終了時刻を延長）');
  t('「終了時刻」を中止と読まない', d && d.ok && d.op === 'change', d);
  const e = o('訪問介護（生活２）を 月・水 10:00〜10:45 に変更、日曜は中止');
  t('中止と変更が1行にある行は渡さない', e && !e.ok && /1つの動き/.test(e.why), e);
  const f = o('デイでの入浴を中止');
  t('入浴の中止は通所介護の中止として渡さない', f && !f.ok && /入浴/.test(f.why), f);
  const g = M.extract('通所介護（入浴あり）は 月・木 で継続し、金 9:00〜16:00 を追加', H);
  t('「継続」と追加が1行にある行は黙って捨てず、理由つきで返す', g.cands.length === 1 && !g.cands[0].ok && /継続/.test(g.cands[0].why), g);
  const g2 = M.extract('通所介護は継続', H);
  t('サービスの「継続」だけの行は、変更なしの行として返す（確かめの窓に出す）', g2.cands.length === 0 && J(g2.kept) === J(['通所介護は継続']), g2);
  const h = o('通所介護を土日祝 9:00〜16:00 追加');
  t('「土日祝」の日曜も読む', h && J(h.days) === '[5,6]', h);
  const i = o('訪問介護（生活２）の 月 10:00〜10:45 を 火 に変更');
  t('「月を火に変更」は渡さない（元と先を読み分けない）', i && !i.ok, i);
  const k = o('訪問介護（身体１）を 月 9:00〜9:30 に変更');
  t('ふつうの変更は今までどおり読む', k && k.ok && k.op === 'change' && J(k.days) === '[0]', k);
}
{
  const evs = [{ id: 'a', dayOfWeek: 0, serviceType: 'visit', category: '身体１', startTime: '08:00', endTime: '08:30', detail: '架空の支援', notes: '架空のメモ' },
               { id: 'b', dayOfWeek: 3, serviceType: 'visit', category: '身体１', startTime: '16:00', endTime: '16:30' }];
  const ex = M.extract('訪問介護（身体１）を 月 9:00〜9:30 に変更\n訪問介護（身体１）を 木 17:00〜17:30 に変更', '2026-12-08');
  let n = 0; const r = M.applyCands(evs, ex.cands, () => 'n' + (++n));
  t('同じ区分の「変更」2行で、先の行が足した予定を後の行が外さない',
    r.events.length === 2 && r.added === 2 && r.removed === 2 && J(r.events.map(e => e.dayOfWeek)) === '[0,3]', r);
  t('変更は同じ曜日の外した予定から支援内容・メモを引き継ぐ', r.events[0].detail === '架空の支援' && r.events[0].notes === '架空のメモ' && r.events[1].detail === '', r.events);
  const dv = [{ id: 'd', dayOfWeek: 0, serviceType: 'daycare', startTime: '09:00', endTime: '16:00', bathing: true, detail: '架空の送迎', notes: '' }];
  const r2 = M.applyCands(dv, M.extract('通所介護を 月・水 9:00〜15:00 に変更', '2026-12-08').cands, () => 'z');
  t('入浴が書いていない通所介護の変更は、同じ曜日の入浴を引き継ぐ（同じ曜日の無い曜日は入浴なし）',
    r2.events[0].bathing === true && r2.events[0].detail === '架空の送迎' && r2.events[1].bathing === false, r2.events);
  const r3 = M.applyCands(dv, M.extract('通所介護（入浴なし）を 月 9:00〜15:00 に変更', '2026-12-08').cands, () => 'z');
  t('入浴を書いた変更は書いた方に従う', r3.events[0].bathing === false, r3.events);
}

console.log('\n' + (fail ? '✗ ' : '✓ ') + pass + ' 件合格・' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
