/* フェイスシート（facesheet.html）の「黙ると困る失敗」を記録に残すことの試験（2026-10-12・監査10月版 v2 フェイスシート 第1手）。
   守ること:
     1. fsNoteAs_(kind, where, e) は su-errors の note へ kind・例外・'facesheet:'+where を渡す（画面には出さない）。su-errors が無くても例外を出さない
     2. 端末の用途の切り替え（storage・pageshow の受け口と読み込み直し）・印刷の準備（食形態一覧と誕生日表の1枚収め）・
        デイ利用日の取得の呼び出しは、失敗を空の catch で黙らせず記録する
     3. 本当に失敗した時に記録される（受け口の中で例外が出た時・読み込み直しが失敗した時）
     4. 空の catch は、記録の口の中と入居者マスタと逐語同一の部品だけ（数の上限で見張る・ほかは fsCatchNote_ で記録する）
   実行: node check/unit/facesheet_note_test.js（FACESHEET_HTML で別の facesheet.html を当てられる） */
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');
const { readFacesheet } = require('../facesheet-page.cjs');
const HTML = process.env.FACESHEET_HTML || path.join(__dirname, '..', '..', 'facesheet.html');
const src = readFacesheet(HTML);
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
function cutLine(re) { const m = src.match(re); if (!m) throw new Error('見つかりません: ' + re); return m[0]; }
const FN = cutLine(/function fsNoteAs_\(kind, where, e\)\{[^\n]*\}/);

console.log('\n— 1. 記録の口 —');
{
  const got = [];
  const box = { window: { SUErrors: { note: (k, m, w) => got.push([k, String(m && m.message || m), w]) } } };
  vm.createContext(box); vm.runInContext(FN, box);
  box.fsNoteAs_('印刷の準備', '誕生日表の用紙フィット', new Error('x'));
  t('★kind・例外・facesheet:場所 を note へ渡す', JSON.stringify(got[0]) === JSON.stringify(['印刷の準備', 'x', 'facesheet:誕生日表の用紙フィット']), got);
  const box2 = { window: {} }; vm.createContext(box2); vm.runInContext(FN, box2);
  let threw = null; try { box2.fsNoteAs_('端末の用途', 'x', new Error('y')); } catch (e) { threw = String(e); }
  t('su-errors が無い古い画面でも例外を出さない', threw === null, threw);
  const box3 = { window: { SUErrors: { note: () => { throw new Error('note が壊れた'); } } } }; vm.createContext(box3); vm.runInContext(FN, box3);
  threw = null; try { box3.fsNoteAs_('端末の用途', 'x', new Error('y')); } catch (e) { threw = String(e); }
  t('記録そのものが失敗しても例外を外へ出さない', threw === null, threw);
}

console.log('\n— 2. 黙らせずに記録する場所 —');
const want = [
  ['storage の受け口（別のタブでの切り替え）', /window\.addEventListener\('storage',function\(e\)\{ try\{ onDeviceRoleChange_\(e\); \}catch\(err\)\{ fsNoteAs_\('端末の用途', '[^']+', err\); \} \}\);/],
  ['pageshow の受け口（戻るで復元した時）', /window\.addEventListener\('pageshow',function\(e\)\{ try\{ if\(e&&e\.persisted\) onDeviceRoleChange_\(\{key:DEVICE_KEY\}\); \}catch\(err\)\{ fsNoteAs_\('端末の用途', '[^']+', err\); \} \}\);/],
  ['読み込み直し（fsReload_）', /function fsReload_\(\)\{ try\{ location\.reload\(\); \}catch\(e\)\{ fsNoteAs_\('端末の用途', '[^']+', e\); \} \}/],
  ['食形態一覧の1枚収め', /try\{ fitMealSheet\(\); \}catch\(e\)\{ fsNoteAs_\('印刷の準備', '[^']+', e\); \}/],
  ['誕生日表の1枚収め（ボタン）', /try\{ if\(bdayViewActive_\(\)\) fitBdaySheet\(\); \}catch\(e\)\{ fsNoteAs_\('印刷の準備', '[^']+', e\); \}/],
  ['誕生日表の1枚収め（Cmd/Ctrl+P）', /\n  try\{ fitBdaySheet\(\); \}catch\(e\)\{ fsNoteAs_\('印刷の準備', '[^']+', e\); \}/],
  /* 2026-12-07 本人指示: 欄の差し替え（patchDayUse）の中の例外も、空の .catch で捨てずに記録する（取得の失敗そのものは a4EnsureDayMap が「未確認」で返すので来ない） */
  ['デイ利用日の取得の呼び出し', /a4EnsureDayMap\(\)\.then\(function\(\)\{ patchDayUse\(r\); \}\)\.catch\(function\(e\)\{ fsNoteAs_\('デイ利用日', '[^']+', e\); \}\);\n  \}catch\(e\)\{ fsNoteAs_\('デイ利用日', '[^']+', e\); \}/],
  /* 2026-12-07 本人指示: 薬効辞書の先取りは、画面に理由を出す失敗（fsMdErr）と捨てた古い応答（STALE）だけを記録せず、ほかは記録する */
  ['薬効辞書の先取りの呼び出し', /fsMdEnsure_\(false,false\)\.catch\(function\(e\)\{[\s\S]{0,400}?if\(e&&e\.fsMdQuiet\) return;\n    if\(typeof fsCatchNote_==='function'\) fsCatchNote_\('c\.mdEnsure\.1', e\);\n  \}\);/]
];
for (const [label, re] of want) t('★' + label, re.test(src));

console.log('\n— 3. 本当に失敗した時に記録される —');
{
  const got = [], listeners = {};
  const box = {
    DEVICE_KEY: 'su_device_role',
    window: { SUErrors: { note: (k, m, w) => got.push([k, w]) }, addEventListener: (ty, fn) => { listeners[ty] = fn; } },
    onDeviceRoleChange_: () => { throw new Error('切り替えに失敗'); },
    location: { reload: () => { throw new Error('reload できない'); } }
  };
  vm.createContext(box);
  vm.runInContext([FN, cutLine(/function fsReload_\(\)\{[^\n]*\}/), cutLine(/window\.addEventListener\('storage',function\(e\)\{ try\{ onDeviceRoleChange_[^\n]*/),
    cutLine(/window\.addEventListener\('pageshow',[^\n]*onDeviceRoleChange_[^\n]*/)].join('\n'), box);
  let threw = null;
  try { listeners.storage({ key: 'su_device_role' }); listeners.pageshow({ persisted: true }); box.fsReload_(); } catch (e) { threw = String(e); }
  t('★受け口・読み込み直しの失敗は外へ出さない（画面を止めない）', threw === null, threw);
  t('★3つとも「端末の用途」として記録される', got.length === 3 && got.every(g => g[0] === '端末の用途' && /^facesheet:/.test(g[1])), got);
}

console.log('\n— 3b. 薬効辞書の先取りの受け口（2026-12-07 反証レビュー指摘）—');
{
  const ENS = src.slice(src.indexOf('function fsMdQuiet_('), src.indexOf('/* セルの【中身だけ】を返す'));
  const CB = (src.match(/fsMdEnsure_\(false,false\)\.catch\((function\(e\)\{[\s\S]*?\n  \})\);/) || [])[1];
  function mk(fetchImpl, patchImpl) {
    const got = [];
    const box = { isField: () => false, fsMdPatch_: patchImpl || (() => {}), fsMdFetch_: fetchImpl, fsMdMap: null, fsMdErr: '',
      fsCatchNote_: (w, e) => got.push([w, String(e && e.message)]), Promise, Error, Object, String };
    vm.createContext(box);
    vm.runInContext('var fsMdMap=null, fsMdLoading=false, fsMdErr="", fsMdPromise=null, fsMdPromiseRetry=false, fsMdGen=0;\n' + ENS + '\nvar CB=' + CB + ';', box);
    return { box, got };
  }
  const settle = () => new Promise((r) => setTimeout(r, 5));
  module.exports.__p = (async () => {
    t('★受け口と薬効辞書の部品を切り出せる', !!CB && ENS.indexOf('function fsMdEnsure_(') > 0);
    /* 指摘1: 印刷の待ち（retry）の受け口が先に走って fsMdErr を消しても、通信の失敗は記録しない */
    {
      let rej; const { box, got } = mk(() => new Promise((_, r) => { rej = r; }));
      box.fsMdEnsure_(false, false);
      box.fsMdEnsure_(false, true).catch(() => {});           /* 印刷の待ち（同じ取得に相乗り） */
      box.fsMdEnsure_(false, false).catch(box.CB);             /* 次の方を開いた時の先取り */
      rej(new Error('通信の失敗')); await settle();
      t('★印刷の待ちの後でも、通信の失敗は記録しない', got.length === 0, got);
    }
    /* 指摘2: 取得の失敗と欄の差し替えの例外が重なった時は、例外を記録する */
    {
      let n = 0; const { box, got } = mk(() => Promise.reject(new Error('通信の失敗')), () => { if (++n === 2) throw new TypeError('差し替えの例外'); });
      box.fsMdEnsure_(false, false).catch(box.CB); await settle();
      t('★失敗の道で欄の差し替えが落ちた時は記録する', got.length === 1 && got[0][0] === 'c.mdEnsure.1' && got[0][1] === '差し替えの例外', got);
    }
    /* 接続先の無い端末など、理由を画面に出した失敗は記録しない */
    {
      const { box, got } = mk(() => Promise.reject(new Error('接続先が未設定')));
      box.fsMdEnsure_(false, false).catch(box.CB); await settle();
      t('★理由を画面に出した失敗は記録しない', got.length === 0, got);
    }
  })();
}

console.log('\n— 4. 空の catch の数 —');
const empties = (src.match(/catch *(\([a-z_]*\))? *\{ *(\/\*[^*]*\*\/)? *\}/g) || []).length;   /* 中が空・コメントだけの両方を数える（2026-12-06） */
/* 2026-10-17: 動作の速さの記録（SUPerf.ready）の1か所を足した。計測だけで業務に響かない */
t('空の catch（中が空・コメントだけ）は 7 か所以下（記録の口の中の3＋施設情報の待ち方 suFacReady_ の1＋デイ利用日の部品の3＝入居者マスタ・デイ利用表と一字一句そろえる区画・ほかは fsCatchNote_ で記録する・2026-12-06 本人指示）', empties <= 7, empties);

/* 2026-12-07 本人指示: Promise の空の受け口（.catch(function(){})・.catch(()=>{})・中がコメントだけ）も 0 か所にする（上の数え方は catch(…){} の形しか数えないため） */
const emptyP = (src.match(/\.catch\( *(function *\( *[a-z_]* *\)|\( *[a-z_]* *\) *=>) *\{ *(\/\*[^*]*\*\/)? *\} *\)/g) || []);
t('Promise の空の受け口（.catch(function(){}) など・中がコメントだけを含む）は 0 か所', emptyP.length === 0, emptyP);

module.exports.__p.then(() => {
console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
});
