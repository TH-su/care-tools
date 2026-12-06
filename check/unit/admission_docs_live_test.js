/* 入居調整：添付書類を新しい保存先（doc-files）だけで扱い、Google ドライブに残っている書類を管理者が選んで移す（2026-12-07 本人指示・統合 0174）の画面の試験。
   架空データのみ。
   守ること:
     G 書類の一覧・置く・開く・消すは SUDocLive.adm の liveOnly だけを通り、Google（SU.data.kvRaw）へ送らない。Google ドライブを開くリンクを画面に出さない
     O 「開く」は PDF・JPEG・PNG だけ（ボタンも開く処理も同じ表）。開けない形はダウンロードへ案内する
     V 「Google ドライブに残っている書類」は管理者のログインの時だけ出す。移す前に確かめ、ドライブの書類は消さない（removeFile を Google へ送らない）
     E ドライブの書類の行の値（書類名・案件名・種類・日付）は esc を通す（危険な値を入れた架空データで確かめる）
   実行: node check/unit/admission_docs_live_test.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const S = fs.readFileSync(path.join(ROOT, 'admission-flow.html'), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 400) : '')); } }
function body(name) {
  const i = S.indexOf('function ' + name + '(');
  if (i < 0) return '';
  const j = S.indexOf('\nfunction ', i + 10);
  return S.slice(i, j < 0 ? undefined : j);
}

console.log('G 新しい保存先だけ');
{
  const a = body('apiFiles');
  t('G apiFiles は SUDocLive.adm を liveOnly で呼ぶ', /SUDocLive\.adm\(payload,[\s\S]*\{ liveOnly: true \}\)/.test(a), a);
  t('G apiFiles は Google へ送る関数を渡さない（渡すのは断るだけの関数）', !/kvRaw|gasCall|fetch\(/.test(a) && /return Promise\.reject\(new Error\(AF_DOC_NOPART\)\)/.test(a), a);
  t('G 部品が読めない時は書類を扱わない（Google へ流さない）', /if \(!\(window\.SUDocLive && typeof window\.SUDocLive\.adm === 'function'\)\) return Promise\.reject/.test(a));
  const viaKv = S.match(/kvRaw\(\{\s*action:\s*'(uploadFile|removeFile|filesGet|downloadFile)'/g) || [];
  t('G Google へ書類の送信を出すのは、ドライブの目録を読む1か所と取り出す1か所だけ', viaKv.length === 2 && viaKv.some(x => /filesGet/.test(x)) && viaKv.some(x => /downloadFile/.test(x)), viaKv);
  t('G 画面に Google ドライブを開くリンクを出さない', !/drive\.google\.com|docs\.google\.com\/(?!spreadsheets)/.test(S));
  t('G 書類の欄の説明は新しい保存先に置くこと（この端末には残さない）を言う', S.indexOf('ファイルは新しい保存先（非公開）に保存します。この端末には残しません。') >= 0);
  const r = body('refreshFiles');
  t('G 書類の一覧の取り直しは接続先の有無で止めない（新しい保存先だけで動く）', r && !/syncTarget\(\)\.endpoint/.test(r), r.slice(0, 300));
  const sm = fs.readFileSync(path.join(ROOT, 'staff-master.html'), 'utf8');
  const vA = (S.match(/su-doc-live\.js\?v=([0-9.-]+)/g) || []), vS = (sm.match(/su-doc-live\.js\?v=([0-9.-]+)/g) || []);
  t('G su-doc-live.js の版は2画面で1種類', new Set(vA.concat(vS)).size === 1 && vA.length >= 1 && vS.length >= 1, { vA, vS });
}
console.log('O 開く');
{
  const m = S.match(/var AF_OPEN_MIMES = (\[[^\]]*\]);/);
  t('O 開ける形は PDF・JPEG・PNG の3つ', m && JSON.stringify(JSON.parse(m[1].replace(/'/g, '"'))) === JSON.stringify(['application/pdf', 'image/jpeg', 'image/png']), m && m[1]);
  t('O 「開く」ボタンは同じ表の形の時だけ出す', /AF_OPEN_MIMES\.indexOf\(asStr\(f && f\.mime\)\.toLowerCase\(\)\) >= 0[\s\S]{0,200}data-fopen/.test(S));
  const o = body('openFileEntry');
  t('O 開く処理も同じ表で確かめ、違う形はダウンロードへ案内する', /AF_OPEN_MIMES\.indexOf\(mime\) < 0\) \{ shut\(\); toast\('この形式は開けません。「⬇ ダウンロード」をお使いください'\)/.test(o));
  t('O 返事の前に空のタブを開き、元の画面を触らせない（opener を外す）', /window\.open\('', '_blank'\)/.test(o) && /w\.opener = null/.test(o));
  t('O 取り出した中身は5分で捨てる（端末に残さない）', /URL\.revokeObjectURL\(url\)[\s\S]{0,80}300000/.test(o) && !/localStorage|sessionStorage|indexedDB/.test(o));
}
console.log('V ドライブに残っている書類');
{
  t('V 同期の窓の節は管理者の時だけ', /\(afIsAdmin_ \? '<h2[^']*>Google ドライブに残っている書類<\/h2><div id="syDrv">' \+ afDrvHtml_\(\) \+ '<\/div>' : ''\)/.test(S));
  const mv = body('afDrvMove_');
  const ic = mv.indexOf('SUDialog.confirm('), ik = mv.indexOf('kvRaw(');
  t('V 移す前に件数を示して確かめる（確かめの後に取り出す）', ic > 0 && ik > ic && /Google ドライブの書類は消さずにそのまま残ります/.test(mv), { ic, ik });
  t('V 移す処理は Google へ消す・動かす送信をしない', !/removeFile|trash|moveFile/.test(mv) && !/removeFile|trash|moveFile/.test(body('afDrvScan_')));
  t('V 移すのは SUDocLive.adopt（ドライブの id のまま台帳へ）', /window\.SUDocLive\.adopt\(x\.cid, \{ fid: f\.fid/.test(mv));
  t('V 移す間はほかの書類の処理を止め、終わったら外す（失敗の時も）', /filesBusy = true; afDrv_\.st = 'moving'/.test(mv) && (mv.match(/filesBusy = false/g) || []).length >= 3);
  const sc = body('afDrvScan_');
  t('V 調べるは目録と台帳の id を比べる（leftOnDrive）・古い答えは捨てる（世代）', /leftOnDrive\(g\.files, d\.ids\)/.test(sc) && /if \(gen !== afDrv_\.gen\) return;/.test(sc));
  t('V 読んだ中身は端末に残さない', !/localStorage|sessionStorage|indexedDB/.test(mv + sc));
}
console.log('E 行の値は esc を通す');
{
  const src = body('afDrvRow_') + body('afDrvHtml_');
  const BAD = '<img src=x onerror=alert(1)>"\'&';
  const ctx = {
    afDrv_: { st: 'done', list: [{ cid: 'case-1', file: { fid: 'drvMIHON0000000001', name: BAD, title: BAD, kind: BAD, size: 12, addedAt: BAD } }], pick: {}, msg: BAD, err: true },
    esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'),
    asStr: v => (v == null ? '' : String(v)),
    findCand: () => ({ name: BAD }),
    fileKindLabel: k => String(k), fmtBytes: n => String(n) + ' B', fmtD: s => String(s)
  };
  vm.createContext(ctx);
  vm.runInContext(src + '\nthis.out = afDrvHtml_();', ctx);
  t('E 危険な値を入れても、タグ・属性として出ない', ctx.out && ctx.out.indexOf('<img') < 0 && ctx.out.indexOf('onerror=alert(1)>') < 0 && /&lt;img/.test(ctx.out), (ctx.out || '').slice(0, 300));
  ctx.afDrv_.st = 'done'; ctx.afDrv_.list = []; ctx.afDrv_.msg = '';
  vm.runInContext('this.out = afDrvHtml_();', ctx);
  t('E 残っている書類が無い時は、その旨と「調べ直す」', /Google ドライブだけに残っている書類はありません/.test(ctx.out) && /id="syDrvScan"/.test(ctx.out));
}
console.log(`\n合格 ${pass} / 不合格 ${fail}`);
process.exitCode = fail ? 1 : 0;
