/* フェイスシートの「病院・救急隊用」の紙の純関数（fs-emg-calc.js・2026-12-21 本人指示）の試験
   実行: node check/unit/fs_emg_calc_test.js
   守ること: 共通 DB（統合 0245 の fs_emg_get）の答えを、頼んだ方の番号と照らして確かめてから紙に載せる形にする。
     形が違う・別の方の答えは紙にしない。空の欄は「記載なし」。直近7日より外の記録・知らない符号・形の崩れた値は捨てる。
     札の文は人数だけ。
   ★データはすべて架空。出力に console を使わない。 */
'use strict';
const path = require('path');
const C = require(path.join(__dirname, '..', '..', 'fs-emg-calc.js'));
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info).slice(0, 500) : '')); } }

function ans(over) {
  return Object.assign({ ok: true, ver: 1, at: '2026-12-22 02:13', today: '2026-12-22',
    r: { id: 'R001', name: '見本 救子', kana: 'ミホン キュウコ', room: '103', gender: '女', birthDate: '1940-12-23', careLevel: '要介護2', hospitalized: false },
    meds: { regular: '架空錠5mg 朝\n\n  架空カプセル 夕  \n', prn: '架空散 発熱時' },
    alg: { allergy: '架空の薬', allergenTags: ['ebi', 'zzz', 'ebi', 'tamago'], forbiddenTags: ['x', 'y'] },
    hist: { diseases: [{ name: '架空病', onset: '2020', hospital: '見本病院' }, { name: '' }, 'x'], current: '', past: '見本の既往' },
    adl: { mobility: '歩行器' }, cog: { dementia: 'Ⅱa' },
    fam: [{ order: '1', relation: '長女', name: '見本 一子', phone: '000-0000-0001', time: '昼', method: '電話' }, { order: '9', name: '見本 二子', phone: '000-0000-0002' },
          { order: '3' }, { order: '3', name: '見本 三子' }, { order: '2', name: '見本 四子' }],
    wish: { dnar: '', acp: '見本の意向' }, doc: { doctor: '見本 医', hospital: '見本医院', hospitalTel: '000-0000-0100' },
    vit: [{ d: '2026-12-22', t: '06:30', temp: 36.5, sys: 120, dia: 70, pulse: 72, spo2: 97, flags: ['発熱', '発熱', ''] },
          { d: '2026-12-22', t: '01:00', temp: '37.2', sys: null, dia: null },
          { d: '2026-12-15', t: '06:30', temp: 36.0 }, { d: '2026-12-23', temp: 36 }, { d: '2026-13-01' }, { d: '2026-12-16', t: 'x', temp: 99, spo2: 5 }],
    meals: [{ d: '2026-12-21', slot: 'breakfast', main: 10, side: 8, flags: '食欲低下、むせ' }, { d: '2026-12-21', slot: 'dinner', status: 'hospital' },
            { d: '2026-12-21', slot: 'snack', main: 5 }, { d: '2026-12-21', slot: 'lunch', main: 11, side: -1 }],
    miss: ['dnar', 'zzz', 'dnar'] }, over || {});
}

say('■ 番号・日付・答えの分け方');
t('番号の形（共通 DB と同じ・英数と _.:- の40字まで）', C.idOk('R001') && C.idOk('a_b.c:d-9') && !C.idOk('') && !C.idOk('あ') && !C.idOk('a b') && !C.idOk('x'.repeat(41)) && !C.idOk(12));
t('日付は実在する日だけ', C.dateOk('2026-12-22') && !C.dateOk('2026-02-30') && !C.dateOk('2026-13-01') && !C.dateOk('20261222'));
t('口が無い・断られた・通信・そのほかを分ける', C.rpcKind({ error: { code: 'PGRST202' } }).kind === 'nofunc' && C.rpcKind({ error: { code: '42501' } }).kind === 'denied' && C.rpcKind({ error: { code: 'PGRST301' } }).kind === 'relogin' && /ログインし直して/.test(C.failText({ kind: 'relogin' }))
  && C.rpcKind({ error: { message: 'x' } }).kind === 'line' && C.rpcKind({ error: { code: 'XX000' } }).kind === 'fail' && C.rpcKind({ data: [] }).kind === 'fail'
  && C.rpcKind({ data: { ok: false, error: 'limited' } }).code === 'limited' && C.rpcKind({ data: { ok: true } }).kind === 'ok');

say('■ 紙に載せる形（sheet）');
const s = C.sheet(ans(), 'R001');
t('形の合う答えは読める', !!s && s.id === 'R001' && s.who.name === '見本 救子');
t('頼んだ方と違う番号の答えは紙にしない', C.sheet(ans(), 'R002') === null);
t('形の違う答え（ok でない・版が違う・日時や氏名が無い・番号の形が違う）は紙にしない',
  [{ ok: false }, { ver: 2 }, { at: '2026-12-22' }, { today: 'x' }, { r: { id: 'R001', name: '' } }, { r: { id: 'あ', name: 'x' } }, { r: null }].every((o) => C.sheet(ans(o), null) === null)
  && C.sheet(null) === null && C.sheet('x') === null && C.sheet([]) === null);
t('定期薬は1行1剤のまま行に分け、空の行は捨てる', JSON.stringify(s.meds.regular) === JSON.stringify(['架空錠5mg 朝', '架空カプセル 夕']) && s.meds.prn.length === 1);
t('アレルゲンは知っている符号だけ・重ねない・禁食は件数だけ', s.alg.allergens.join() === 'えび,卵' && s.alg.forbidden === 2);
t('既往は名前のある行だけ', s.hist.diseases.length === 1 && s.hist.diseases[0].name === '架空病' && s.hist.more === 0 && s.hist.past === '見本の既往');
t('ご家族は氏名か電話のある方を3人まで・知らない順番は空', s.fam.length === 3 && s.fam[0].order === '1' && s.fam[1].order === '' && s.fam[2].name === '見本 三子', s.fam);
t('直近7日より外・先の日・形の崩れた日の測定は捨て、範囲の外の値は空にする', s.vit.length === 3 && s.vit.every((v) => v.d >= '2026-12-16' && v.d <= '2026-12-22')
  && s.vit[2].temp === null && s.vit[2].spo2 === null && s.vit[2].t === '' && s.vit[1].temp === 37.2, s.vit);
t('目印は配列でも文字でも短い語の並びにする（重ねない）', s.vit[0].flags.join() === '発熱' && s.meals[0].flags.join() === '食欲低下,むせ');
t('食事は朝昼夕だけ・範囲の外の量は空・入院の印を残す', s.meals.length === 3 && s.meals[1].status === 'hospital' && s.meals[2].main === null && s.meals[2].side === null, s.meals);
t('欠けている項目は決まった6つの名前だけ・重ねない', s.miss.join() === 'dnar' && C.missLabels(s.miss).join() === 'DNAR' && C.MISS.length === 6);
{
  const long = C.sheet(ans({ meds: { regular: Array.from({ length: 80 }, (_, i) => '架空錠' + i).join('\n'), notes: 'あ'.repeat(900) },
    hist: { diseases: Array.from({ length: 20 }, (_, i) => ({ name: '架空病' + i })) } }), 'R001');
  t('長すぎる中身は決まった数・長さで切る（既往は残りの件数を持つ）', long.meds.regular.length === 60 && long.meds.notes.length === 401 && long.hist.diseases.length === 12 && long.hist.more === 8);
  const bad = C.sheet(ans({ meds: { regular: { a: 1 } }, alg: 'x', hist: null, fam: 'x', vit: {}, meals: null, wish: [], doc: 5, miss: 'dnar' }), 'R001');
  t('欄の形が崩れていても落ちず、空として読む', !!bad && bad.meds.regular.length === 0 && bad.fam.length === 0 && bad.vit.length === 0 && bad.wish.dnar === '' && bad.miss.length === 0);
  const ctl = C.sheet(ans({ r: { id: 'R001', name: '見本\u0000\n救子' } }), 'R001');
  t('氏名の制御文字と改行は外す', ctl.who.name === '見本 救子');
}

say('■ 紙の文');
t('年齢は刷った日の時点（誕生日の前日は1つ若い）', C.ageOn('1940-12-23', '2026-12-22') === '85' && C.ageOn('1940-12-22', '2026-12-22') === '86' && C.ageOn('x', '2026-12-22') === '' && C.ageOn('2027-01-01', '2026-12-22') === '');
{
  const rows = C.weekRows(s);
  t('直近7日は記録の無い日も行を出す・新しい日が上', rows.length === 7 && rows[0].md === '12/22' && rows[6].md === '12/16');
  t('その日の測定は時刻の順・値のある物だけ', rows[0].vitals.join('|') === '01:00 37.2℃|06:30 36.5℃ 120/70 P72 SpO2 97%' && rows[0].flags.join() === '発熱', rows[0]);
  t('食事は「朝 主/副」・入院・量の無い所は -', rows[1].meals.join('|') === '朝 10/8|昼 -/-|夕 入院' && rows[1].flags.join() === '食欲低下,むせ', rows[1]);
  t('値の無い測定の行は出さない', rows[6].vitals.length === 0);
}
t('ご家族の1行（順番・続柄・氏名／電話／方法と時間帯）', JSON.stringify(C.famLine(s.fam[0])) === JSON.stringify({ head: '1番 長女 見本 一子', phone: '000-0000-0001', tail: '電話・昼' })
  && C.famLine(s.fam[1]).head === '順番なし 見本 二子' && C.famLine(s.fam[2]).phone === '記載なし');
t('紙の題の下の1行に相手の種類と刷った日時', C.stampText(s) === '病院・救急隊用　2026年12月22日 02:13 印刷');
t('確かめの窓の文（氏名は渡された時だけ・前の控えは添えた時だけ）', /^「病院・救急隊用」の紙（A4 1枚）を刷りますか？\n見本 救子 様\n/.test(C.confirmText('見本 救子')) && C.confirmText('').indexOf('様') < 0
  && /前に刷った控え: 12\/20 23:05 現場$/.test(C.confirmText('', ['12/20 23:05 現場'])));
t('控えの行は形の合う3件まで・年が違えば年も出す', C.logLines({ ok: true, today: '2026-12-22', rows: [{ to: 'emg', at: '2026-12-20 23:05', role: 'field' }, { to: 'cm', at: '2026-12-19 10:00' },
  { to: 'emg', at: 'x' }, { to: 'emg', at: '2025-11-01 09:00', role: 'boss' }, { to: 'emg', at: '2026-12-01 09:00', role: 'admin' }, { to: 'emg', at: '2026-11-01 09:00', role: 'office' }] }).join('|')
  === '12/20 23:05 現場|2025/11/1 09:00|12/1 09:00 管理者' && C.logLines({ ok: false }).length === 0 && C.logLines(null).length === 0);
t('読めなかった時の文は職員の言葉（コード・英語を出さない）', [{ kind: 'nofunc' }, { kind: 'relogin' }, { kind: 'denied' }, { kind: 'line' }, { kind: 'fail', code: 'limited' }, { kind: 'fail', code: 'notfound' }, { kind: 'fail', code: 'XX000' }, null]
  .every((k) => { const m = C.failText(k); return m && !/[A-Za-z]{3,}/.test(m.replace(/A4/g, '')); }) && /ログインすると刷れます/.test(C.LOGIN_MSG));

say('■ メニューの札の文');
t('人数だけを書く', C.badgeText({ ok: true, ver: 1, today: '2026-12-22', n: 3, total: 34 }) === '救急の紙の項目なし3人');
t('0人・断られた・形の違う答えは出さない', [{ ok: true, ver: 1, n: 0, total: 34 }, { ok: false, error: 'denied' }, null, { ok: true, ver: 2, n: 1, total: 3 }, { ok: true, ver: 1, n: '1', total: 3 },
  { ok: true, ver: 1, n: 4, total: 3 }, { ok: true, ver: 1, n: 1.5, total: 3 }, { ok: true, ver: 1, n: 1 }].every((d) => C.badgeText(d) === ''));

say('\n合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
