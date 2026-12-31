/* 勤怠管理の「スマホの登録の進み具合」（kintai-enroll.js）の試験（2026-12-31・統合 0293）。架空データだけ。
   実行: node check/unit/kintai_enroll_test.js */
'use strict';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const E = require(path.join(ROOT, 'kintai-enroll.js'));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const NOW = Date.parse('2027-02-10T03:00:00Z');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const S = (id, o) => Object.assign({ staff_id: id, name: '架空 ' + id, office: 'visit', active: true, clock_visible: true }, o || {});
const D = (id, sid, o) => Object.assign({ id, staff_id: sid, state: 'active', created_at: '2027-01-01T00:00:00Z', last_used_at: '2027-02-09T00:00:00Z', via: 'admin', confirmed: true }, o || {});
const staff = [S('t1'), S('t2'), S('t3'), S('t4', { clock_visible: false }), S('t5', { active: false }), S('t6', { clock_visible: false }), S('t7')];
const dev = [D(1, 't1'), D(2, 't1', { last_used_at: '2026-12-01T00:00:00Z' }), D(3, 't2', { via: 'tablet', confirmed: false, created_at: '2027-02-10T00:05:00Z' }),
  D(4, 't3', { state: 'revoked', revoked_at: '2027-01-02T00:00:00Z' }), D(5, 't4'), D(6, 't5'), D(7, 't7', { last_used_at: '2027-01-11T03:00:00Z' })];
const r = E.tally(staff, dev, NOW);
t('対象は在籍で打刻の画面に出している人・登録済みは使えるスマホのある人', r.target === 4 && r.done === 3, [r.target, r.done]);
t('取り消した登録・休止の職員は数えない／画面に出していない登録済みは別に数える', r.other === 1 && !r.rows.some((x) => x.sid === 't5' || x.sid === 't6'));
t('30日使っていない人は、いちばん新しい日で数える（ちょうど30日から）', r.idle === 1 && r.rows.find((x) => x.sid === 't7').idle && !r.rows.find((x) => x.sid === 't1').idle, r.idle);
t('確かめ待ちはタブレットの道で確かめていない分だけ', r.wait.length === 1 && r.wait[0].id === '3');
t('空・壊れた答えでも落ちない', E.tally(null, null, NOW).target === 0 && E.tally(staff, [null, {}, { staff_id: 't1' }], NOW).done === 0);
const c = (o, ds) => ({ esc, name: (s) => s.name, office: () => '訪問<', staff, now: NOW, st: Object.assign({ has: true, devices: ds || dev, canConfirm: true }, o || {}) });
let h = E.html(c());
t('数と氏名と日付が出る', h.includes('<b>3</b> 人／4 人') && h.includes('架空 t2') && h.includes('2027/2/10 9:05') && h.includes('30日以上前'));
t('外の値は esc を通す', !E.html({ ...c(), name: () => '<img src=x>' }).includes('<img') && !h.includes('訪問<<'));
t('✔︎が無い時はボタンが押せない', /id="g-enr-go"[^>]* disabled/.test(h));
E.pick('3', true); E.pick('x"', true);
t('✔︎は描き直しても残り、番号の形だけを持つ', JSON.stringify(E.pickedIds()) === '["3"]' && /data-enr="3" checked/.test(E.html(c())) && !/id="g-enr-go"[^>]* disabled/.test(E.html(c())));
E.html(c({}, [D(3, 't2', { via: 'tablet', confirmed: true })]));
t('確かめ済み・取り消しになったスマホの✔︎は消える', E.pickedIds().length === 0);
const two = [D(8, 't2', { via: 'tablet', confirmed: false }), D(9, 't2', { via: 'tablet', confirmed: false, created_at: '2027-02-10T00:09:00Z' }), D(10, 't3', { via: 'tablet', confirmed: false })];
h = E.html(c({}, two)); E.pick('8', true); E.pick('10', true); E.pick('9', true);
t('同じ人の2台は一緒に選べない（後の1台だけ残る）・2台あることを出す', JSON.stringify(E.pickedIds().sort()) === '["10","9"]' && (h.match(/この人は2台あります/g) || []).length === 2, E.pickedIds());
t('確かめの窓の文に氏名と登録の日時が出る', /架空 t2 さん（2027\/2\/10 9:09 に登録・この人のスマホは2台/.test(E.pickedText((s) => s.name)));
E.clear();
h = E.html(c({ canConfirm: false }));
t('確かめられない人には✔︎とボタンを出さず、理由を出す', !h.includes('data-enr') && !h.includes('enr-go') && h.includes('管理者と総務'));
t('読めない時は 0 人と出さない', !E.html(c({ has: false })).includes('<b>0</b>') && E.html(c({ has: false })).includes('読めませんでした'));
t('ホームの箱は確かめ待ちがある時だけ・氏名を持たない', E.homeBox(c()).count === 1 && !JSON.stringify(E.homeBox(c())).includes('架空') && E.homeBox(c({}, [D(1, 't1')])) === null && E.homeBox({ st: null }) === null);
t('登録の道の文', E.viaTxt({ via: 'admin' }) === '管理者の QR' && E.viaTxt({ via: 'tablet', confirmed: false }).includes('確かめ待ち') && E.viaTxt({ via: 'tablet', confirmed: true, confirmed_at: '2027-02-10T00:00:00Z' }).includes('確かめ済み 2027/2/10') && E.viaTxt({}) === '');
const J = read('kintai-enroll.js'), K = read('kintai.js'), SL = read('kintai-self-slip.js');
t('端末に残さない・通信しない・紙に出さない', !/localStorage|sessionStorage|fetch\(|\.rpc\(|console\./.test(J) && /class="cd no-print" id="g-enr"/.test(J));
t('確かめは番号の一覧だけを送る', /rpc\('kintai_self_devices_confirm', \{ p_ids: ids\.map\(Number\) \}\)/.test(K));
t('給与明細の断りの文（unconfirmed）がある', /unconfirmed: '[^']*事務所/.test(SL));
console.log('\n合格 ' + pass + ' / 不合格 ' + fail); process.exit(fail ? 1 : 0);
