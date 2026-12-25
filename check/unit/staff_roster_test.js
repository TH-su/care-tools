/* 労働者名簿（staff-roster.js）の試験（2026-12-25）。★架空の職員だけ */
'use strict';
const R = require('../../staff-roster.js');
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + JSON.stringify(e)); } };
const A = { id: 'S1', legacyNo: 'A010', name: '見本 甲', kana: 'ミホン コウ', birthDate: '1983-04-06', hireDate: '2015-07-01', address: '見本市1', jobTitle: '介護職員' };
const B = { id: 'S2', legacyNo: 'A002', name: '<b>乙', retireDate: '2020-03-31' }, C = { id: 'S3', name: '丙', retireDate: '2026/12/25' };
t('在職中: 退職日が今日までの人は入る・過ぎた人は外す・No の無い人は後ろ', R.pick([C, A, B], 'in', '2026-12-25').map((r) => r.id).join() === 'S1,S3');
t('全員は No の順', R.pick([C, A, B], 'all', '').map((r) => r.id).join() === 'S2,S1,S3');
t('1人', R.pick([C, A, B], 'S2', '').length === 1);
const h = R.html([A], { sameAddr: true });
t('freee の紙の項目が順に並ぶ', ['労働者名簿', '氏名', '性別', '従事する業務の種類', '住民票住所', '現住所', '生年月日', '雇入れ年月日', '退職又は死亡', '年月日', '事由', '履歴', '備考'].reduce((p, k) => (p < 0 ? p : h.indexOf(k, p)), 0) > 0);
t('日付の書き方・履歴の行', h.includes('1983年 4月 6日') && h.includes('2015年7月1日 ~ 介護職員') && h.includes('(従業員番号: A010)'));
t('住民票住所は選んだ時だけ', h.split('見本市1').length === 3 && R.html([A], {}).split('見本市1').length === 2);
t('値は全部エスケープ', !R.html([B], {}).includes('<b>乙') && R.html([B], {}).includes('&lt;b&gt;乙'));
console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗'); process.exit(fail ? 1 : 0);
