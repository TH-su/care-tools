/* 使い方の「自分のスマホで見られること」（職員へ配る紙）の試験（2026-12-31）。実行: node check/unit/help_sheet_test.js */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..'), read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const H = read('help.html'), J = read('help-sheet.js');
const a = H.indexOf('id="self-paper"'), P = H.slice(a, H.indexOf('<!--', a) > 0 ? Math.min(H.indexOf('<details', a), H.indexOf('<!--', a)) : H.indexOf('<details', a));
t('紙が「自分の勤怠」の節にある', a > H.indexOf('id="sec-kintai-self"') && a < H.indexOf('id="sec-payroll"'));
t('見出しと、見られること・登録のしかた・守ってほしいこと', ['自分のスマホで見られること', '見られること・できること', '登録のしかた', '守ってほしいこと'].every((x) => P.includes(x)));
t('隠している各種申請は載せない', !/申請/.test(P));
t('画面に本当にあるボタンの名前を書いている', ['タイムカード', '休暇残数（有給）', '給与明細', '打刻のパスコードを変える'].every((x) => P.includes(x) && read('kintai-self.html').includes(x)) && P.includes('スマホに登録') && read('kintai-clock.js').includes("'スマホに登録'"));
t('QR・リンク・番号を載せない', !/<svg|<img|<a |[0-9]{4,}/.test(P));
t('紙だけを刷る形・印刷の後に消す', /html\.hs-paper-on body > \*:not\(#self-paper-out\)/.test(H) && /afterprint/.test(J) && /removeChild/.test(J));
t('端末に残さない', !/localStorage|sessionStorage|innerHTML|console\./.test(J));
t('公開の許可と読み込みの行', /^!\/help-sheet\.js$/m.test(read('.gitignore')) && /src="help-sheet\.js\?v=/.test(H));
console.log('\n合格 ' + pass + ' / 不合格 ' + fail); process.exit(fail ? 1 : 0);
