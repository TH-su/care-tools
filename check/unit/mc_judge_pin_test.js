/* 入居者マスタの「薬の変更候補」の判定の区間（MC-JUDGE-BEGIN〜MC-JUDGE-END）の指紋の試験（2026-12-04 新設）
   なぜあるか:
     毎朝の定期タスク「朝回診」の道具は、公開ページの resident-master.html からこの区間をそのまま取り出して動かし、
     取り出した文の sha256 の先頭16桁を道具の中の決まった値（PIN）と比べ、違えば「薬の変更候補」の件数を出さずに止まる。
     区間を変えた PR が指示書を直さずに取り込まれ、朝回診が約1か月止まっていた（2026-12-04 に判明）。
     同じことが起きた時に PR の試験が赤くなり、直す手順が出るようにする。
   ★この試験はクラウドの指示書そのものは見られない。区間が変わると赤になり、直す手順を出すだけ。
   守りたいこと:
     A 目印（MC-JUDGE-BEGIN・MC-JUDGE-END）が1つずつあり、道具と同じ読み方で区間を取り出せる
     B 区間の sha256 の先頭16桁が PIN と同じ（違えば直す手順を出す）
     C 道具の自己点検と同じ確かめ（道具と同じ文脈で区間を動かし、関数・日数・変更の判定・デイの判定が期待どおり）
   読み方は道具と同じ: resident-master.html を素のまま（utf8）読む。ほかの試験の readMaster は使わない。
   A が ✗ の時は区間を取り出せないので、B と C も ✗ として数える（確かめられないことを合格にしない）。
   実行: node check/unit/mc_judge_pin_test.js（MASTER_HTML で別の resident-master.html を当てられる）
   架空データのみ。施設情報も架空の値を試験の中に書く。実在の入居者・施設は登場しない。 */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path'), crypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const HTML = process.env.MASTER_HTML || path.join(ROOT, 'resident-master.html');
const FAC_SRC = fs.readFileSync(path.join(ROOT, 'su-facility.js'), 'utf8');

/* 朝回診の道具の中の値と同じにする。変える順番は下の案内（指示書が先・この値は後） */
const PIN = 'c5681191ace62eb4';

let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }

/* ── 区間の取り出し（道具と同じ文面） ── */
const BEGIN='MC-JUDGE-BEGIN', END='MC-JUDGE-END';
function region(src){
  const b=src.split(BEGIN).length-1, e=src.split(END).length-1;
  if(b!==1||e!==1) throw new Error('判定の目印が見つからないか2つある');
  const bi=src.indexOf('*/',src.indexOf(BEGIN))+2, ei=src.lastIndexOf('/*',src.indexOf(END));
  if(!(bi>1&&ei>bi)) throw new Error('判定の目印の並びが違う');
  return src.slice(bi,ei);
}

/* ── 架空の施設情報（形は su-facility.js の norm が読む分だけ。電話・住所・番号は空） ──
   通所の名前は「デイ」「通所」の語を含まない名前にする（含むと施設情報を見ずに当たり、施設情報の道を確かめられないため） */
const FAKE_PROFILE = {
  version: 1,
  facilityName: 'ためしの家',
  offices: [
    { kind: '施設', name: 'ためしの家', formalName: '有料老人ホーム ためしの家', type: '', officeNo: '', address: '', tel: '', aliases: [] },
    { kind: '訪問', name: 'ためし訪問', formalName: '訪問介護 ためし訪問', type: '', officeNo: '', address: '', tel: '', aliases: [] },
    { kind: '通所', name: 'ためし苑', formalName: '通所介護 ためし苑', type: '', officeNo: '', address: '', tel: '', aliases: [] }
  ]
};

function pinGuide(got) {
  return [
    '    ─ 直す手順（作業者向け） ─',
    '    薬の変更候補の判定の区間が変わった。新しい指紋は ' + got,
    '    このままだと朝回診の定期タスクは「薬の変更候補」の件数を出さずに止まる。',
    '    直す順番:',
    '      (1) 先に朝回診の指示書（クラウドの定期タスク）を直す。直す所は2か所:',
    '          ・道具の中の PIN を新しい指紋 ' + got + ' にする',
    '          ・道具の全文の指紋（指示書が確かめている値）を、直した後の道具の文から計算し直した値にする',
    '      (2) 指示書を直した後で、この試験（check/unit/mc_judge_pin_test.js）の PIN を同じ値に直す',
    '      (3) PR の本文に「朝回診の指示書の更新が必要（判定の指紋が変わる）」と1行書く',
    '    朝回診は公開の画面を読む。(1) の後は、次の朝回診の前に取り込みと公開まで済ませる（取り込みが遅れる時は、(1) も取り込む日に合わせる）。',
    '    人のいない回（夜の自己修復など）は、この試験の PIN を直さない。PR に書いて代表者へ渡す。'
  ].join('\n');
}

function waitFacility(ctx, ms) {
  return new Promise(resolve => {
    let done = false;
    const fin = () => { if (!done) { done = true; resolve(); } };
    try { ctx.SUFacility.onReady(fin); } catch (e) { /* 下の上限で抜ける */ }
    setTimeout(fin, ms);
  });
}

async function main() {
  const src = fs.readFileSync(HTML, 'utf8');

  console.log('\n— A. 目印が1つずつあり、区間を取り出せる —');
  let R = null, why = '';
  try { R = region(src); } catch (e) { why = e && e.message; }
  t('★目印（' + BEGIN + '・' + END + '）が1つずつあり、道具と同じ読み方で区間を取り出せる', R !== null, why || undefined);
  if (R === null) console.log('    朝回診の道具も同じ所で止まり、「薬の変更候補」の件数が出なくなる。目印を1つずつに戻す。区間の置き場を変える時は、先に代表者へ渡す（朝回診の指示書の取り出し方の直しが要る）。');

  console.log('\n— B. 区間の指紋が朝回診の道具の PIN と同じ —');
  if (R === null) {
    t('★区間の sha256 の先頭16桁が PIN（' + PIN + '）と同じ（区間を取り出せないので確かめられない）', false);
  } else {
    const got = crypto.createHash('sha256').update(R).digest('hex').slice(0, 16);
    const ok = got === PIN;
    t('★区間の sha256 の先頭16桁が PIN（' + PIN + '）と同じ', ok, ok ? undefined : got);
    if (!ok) console.log(pinGuide(got));
  }

  console.log('\n— C. 道具の自己点検と同じ確かめ（架空データ） —');
  if (R === null) {
    t('★区間を道具と同じ文脈で動かせる（区間を取り出せないので確かめられない）', false);
    return;
  }
  const ctx = vm.createContext({
    roster: [], mcSt: null,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve(JSON.parse(JSON.stringify(FAKE_PROFILE))) })
  });
  ctx.window = ctx;
  let facOk = false;
  try { vm.runInContext(FAC_SRC, ctx, { filename: 'su-facility.js' }); facOk = !!ctx.SUFacility; } catch (e) { why = e && e.message; }
  if (facOk) await waitFacility(ctx, 3000);
  const ready = facOk && ctx.SUFacility.ready();
  t('架空の施設情報を su-facility.js で読めた（SUFacility.ready()）', ready, ready ? undefined : why || '読めない');

  let ran = false;
  try { vm.runInContext(R, ctx, { filename: 'MC-JUDGE' }); ran = true; } catch (e) { why = e && e.message; }
  t('★区間を道具と同じ文脈で動かせる', ran, ran ? undefined : why);
  if (!ran) return;

  for (const fn of ['mcIsChange_', 'mcIsDayFacility_', 'mcHash_', 'mcBuild_']) t('関数 ' + fn + ' がある', typeof ctx[fn] === 'function');
  t('MC_DAYS が正の数', Number(ctx.MC_DAYS) > 0, ctx.MC_DAYS);

  if (typeof ctx.mcIsChange_ === 'function') {
    const cases = [
      ['テストール錠 4錠→2錠', true],
      ['テストール錠 本日のみ抜薬', false],
      ['サンプリン錠 追加 排便3日目', false],
      ['ダミロール軟膏 塗布 追加', false],
      ['サンプリン錠 追加', true]
    ];
    for (const [s, want] of cases) {
      let got;
      try { got = !!ctx.mcIsChange_(s); } catch (e) { got = 'エラー: ' + (e && e.message); }
      t('mcIsChange_(「' + s + '」) が ' + want, got === want, got);
    }
  }

  if (typeof ctx.mcIsDayFacility_ === 'function') {
    const dayName = ready ? ctx.SUFacility.office('通所').name : '';
    t('架空の施設情報の通所の名前が読める（「デイ」「通所」の語を含まない）', !!dayName && !/デイ|通所/.test(dayName), dayName);
    t('★mcIsDayFacility_(通所の事業所名) が true', !!dayName && ctx.mcIsDayFacility_(dayName) === true);
    t('mcIsDayFacility_(「デイ」) が true', ctx.mcIsDayFacility_('デイ') === true);
    t('mcIsDayFacility_(空) が false', ctx.mcIsDayFacility_('') === false);
  }
}

main().catch(e => { fail++; console.log('  ✗ 試験の途中で止まった  → ' + JSON.stringify(e && e.message)); })
  .then(() => {
    console.log('\n合計: ✓ ' + pass + ' / ✗ ' + fail);
    process.exit(fail ? 1 : 0);
  });
