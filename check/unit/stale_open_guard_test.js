/* 別の方を開いた後に遅れて届いた応答を捨てる守りの試験（2026-12-03 全体の見直し）
   実行: node check/unit/stale_open_guard_test.js
   守ること（A さんの応答の前に B さんを開くと、遅れて届いた A さんが B さんの画面・書きかけを上書きしていた）:
     ・入居者マスタの詳細（resident-master.js の openResident）: 開く回の番号 openResident.seq を進め、成功・失敗の両方で照らす
     ・計画書（training-plan.html の openResident の go）: 開く回の番号 tpOpenSeq を進め、成功・失敗の両方で照らす
     ・家族構成図（genogram.html の loadDoc）: 読み込みの回の番号 loadDoc.seq を進め、クラウドの応答の直後と図を差し替える直前で照らす
     ・受診連絡（hospital-visit.html の取り消し）: 取り消した受診を開いている時だけ新しい受診にする（別の受診の書きかけを消さない）
     ・申送ビューア: 接続設定を端末に書けなかった時は「保存しました」と出さない
     ・新しい保存先への通信（su-kv.js）: 答えが来ない時に「保存中…」のまま止まらないよう、1回15秒で打ち切る
   画面のコードは書き換えず、ソースを読むだけ。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info ? '  → ' + JSON.stringify(info) : '')); }
}
function body(src, startRe, len) {
  const i = src.search(startRe);
  return i < 0 ? '' : src.slice(i, i + len);
}

console.log('遅れて届いた応答を捨てる守り');

const rm = read('resident-master.js');
const rmOpen = body(rm, /function openResident\(id\)\{/, 5000);
t('1 入居者マスタ: 開く回の番号を進める', /var myOpen=openResident\.seq=\(openResident\.seq\|\|0\)\+1;/.test(rmOpen));
t('2 入居者マスタ: 成功の応答で番号を照らす', /\.then\(function\(d\)\{[\s\S]{0,80}if\(myOpen!==openResident\.seq\) return;/.test(rmOpen));
t('3 入居者マスタ: 失敗の応答でも番号を照らす（B さんの画面を塗りつぶさない）', /\.catch\(function\(e\)\{[\s\S]{0,120}if\(myOpen!==openResident\.seq\) return;/.test(rmOpen));

const tp = read('training-plan.html');
const tpGo = body(tp, /function openResident\(masterId, wantScr, opts\) \{/, 4500);
t('4 計画書: 開く回の番号を進める', /var myOpen = \+\+tpOpenSeq;/.test(tpGo));
t('5 計画書: 成功の応答で番号を照らす（書きかけを上書きしない）', /tpGet\(docKey\(id\)\)\.then\(function \(j\) \{\s*if \(myOpen !== tpOpenSeq\) return false;/.test(tpGo));
t('6 計画書: 失敗の応答でも番号を照らす', /\.catch\(function \(e\) \{\s*if \(myOpen !== tpOpenSeq\) return false;/.test(tpGo));

const geno = read('genogram.html');
const ld = body(geno, /async function loadDoc\(name, opts\) \{/, 12000);
t('7 家族構成図: 読み込みの回の番号を進める', /const myLoad = loadDoc\.seq = \(loadDoc\.seq \|\| 0\) \+ 1;/.test(ld));
t('8 家族構成図: クラウドの応答の直後に照らす', /await CloudSync\.get\(name, \{ allowOther: true \}\);\s*if \(myLoad !== loadDoc\.seq\) return;/.test(ld));
t('9 家族構成図: 図を差し替える直前に照らす', /if \(myLoad !== loadDoc\.seq\) return;[^\n]*\n\s*state\.clientName = docName;/.test(ld));

const hv = read('hospital-visit.html');
t('10 受診連絡: 取り消した受診を開いている時だけ新しい受診にする',
  /if\(draft&&String\(draft\.id\)===String\(id\)\) newVisit_\(\); else if\(draft\) readForm_\(\);/.test(hv));

const mv = read('moushiokuri-viewer.html');
t('11 申送ビューア: 接続設定は書けた時だけ「保存しました」', /var okSaved = saveCfg\(u, t\);[\s\S]{0,60}if\(okSaved\) toast\('保存しました'\);/.test(mv));

const kv = read('su-kv.js');
t('12 新しい保存先への通信（su-kv.js の rpc）に Google の道と同じ15秒の打ち切りがある',
  /var RPC_TIMEOUT_MS = 15000;/.test(kv) && /var once = function \(\) \{ return withTimeout\(sb\.rpc\(name, args\)\); \};/.test(kv) &&
  /b\.abortSignal\(ac\.signal\)/.test(kv));

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
