/* 勤怠管理：設定の保存を任された勤怠の管理者（統合 0227・本人指示 2026-12-17）の画面の守り。
 * ・設定の保存の入口（設定を保存する・手当の設定を保存する・補助項目の案・社保の対象外・休日・資格の種類・お知らせ・人員配置）は canSet で決める
 * ・canSet は管理者か、起動時に kintai_set_can が can:true を返した時だけ真（事務所の時だけ聞く・断られた時は偽）
 * ・名簿の足し外し・締めの解除・freee の取り込み・スマホの登録・印を付けるのは isAdmin のまま */
'use strict';
const fs = require('fs'), path = require('path');
const K = fs.readFileSync(path.join(__dirname, '..', '..', 'kintai.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, ok) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name); } }
function fnSrc(name) { const i = K.indexOf('function ' + name + '('); if (i < 0) return ''; let d = 0, j = K.indexOf('{', i); for (let k = j; k < K.length; k++) { if (K[k] === '{') d++; else if (K[k] === '}') { d--; if (!d) return K.slice(i, k + 1); } } return ''; }

t('canSet は管理者か setCan', /function canSet\(\) \{ return isAdmin\(\) \|\| setCan; \}/.test(K));
t('設定を保存するのボタンと保存の入口は canSet', /data-act="save-set"' \+ \(canSet\(\) \?/.test(K) && /function saveSettings\(btn, alForce\) \{\n    if \(busy \|\| !canSet\(\)\) return;/.test(K));
t('手当・補助項目の案・社保の対象外も canSet', /data-act="als-save"' \+ \(canSet\(\)/.test(K) && /data-act="ex-adopt"' \+ \(canSet\(\)/.test(K) && /if \(busy \|\| !canSet\(\) \|\| !KS \|\| !sid\) return;/.test(K));
t('休日・資格の種類（部品の ctx）・お知らせ・人員配置も canSet', /isAdmin: canSet,/.test(K) && /settingsHtml\(rawCfg\(\), canSet\(\)\)/.test(K) && /STF\.setHtml\(rawCfg\(\), canSet\(\), officeName\)/.test(K));
t('kintai_settings_put を呼ぶ所は4か所（休日・資格の種類の saveConfig・社保の対象外・設定の保存・スマホで打刻の切り替え）で、どれも canSet で止める（増えたらこの試験を見直す）',
  (K.match(/rpc\('kintai_settings_put'/g) || []).length === 4
  && /saveConfig: function \(cfg, btn, msg, onOk\) \{\n        if \(busy \|\| !canSet\(\)\) return;/.test(K)
  && /function shExempt\(sid, on, btn\) \{\n    if \(busy \|\| !canSet\(\)/.test(fnSrc('shExempt'))
  && /if \(busy \|\| !canSet\(\)\) return;/.test(fnSrc('saveSettings'))
  && /if \(busy \|\| !s \|\| !m \|\| !canSet\(\)\) return;/.test(fnSrc('setMark')) && /canSet\(\) \? '' : ' disabled'/.test(fnSrc('markBtn')));
const ls = fnSrc('loadSetCan');
t('事務所の時だけ kintai_set_can を聞き、can:true の時だけ任された扱い', /if \(role !== 'office'\) return null;/.test(ls) && /rpc\('kintai_set_can', \{\}\)/.test(ls) && /r\.ok === true && r\.can === true/.test(ls) && /setCan = false;\s*if \(role/.test(ls));
t('聞けなかった時は任されていない扱い（例外を外に出さない）', /function \(e\) \{[^}]*setCan = false; \}/.test(ls));
t('起動は役割を確かめた後に loadSetCan、その後に読み込み', /paintHop\(\); \}\)\n        \.then\(loadSetCan\)\n        \.then\(function \(\) \{ return load\(true\); \}\);/.test(K));
t('名簿・締めの解除・freee の取り込み・スマホの登録・印を付けるのは isAdmin のまま',
  /function loadMgr\(\) \{\n    if \(!isAdmin\(\)\)/.test(K) && /data-act="unlock"' \+ \(isAdmin\(\)/.test(K) && /function fiCan\(\) \{ return isAdmin\(\)/.test(K) && /function saveMgrSet\(btn\) \{\n    if \(!dlgCtx \|\| dlgCtx\.mode !== 'mgr-set' \|\| busy \|\| !isAdmin\(\)\)/.test(K));
t('印を付ける・やめるは kintai_managers_set_put（理由つき）', /rpc\('kintai_managers_set_put', \{ p_email: ctx\.email, p_on: ctx\.on, p_reason: reason \}\)/.test(K));
t('名簿の行は set_ok が真偽の時だけ列を出す（古い DB では空）', /typeof r\.set_ok !== 'boolean' \? ''/.test(K));
t('直しの履歴に印の付け外しの言い方がある', /managers_set_on: '設定の保存を任せた'/.test(K) && /managers_set_off: '設定の保存を任せるのをやめた'/.test(K));
console.log('\n' + (fail ? '✗ ' + fail + ' 件失敗' : '✓ 全部通過') + '（' + (pass + fail) + ' 件）');
process.exit(fail ? 1 : 0);
