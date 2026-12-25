/* メニューの役割ごとの表示・並び（su-menu.js・2026-10-23 代表者の決定）の試験
   実行: node check/unit/menu_arrange_test.js
   守ること:
     1 設定が無い・形が違う時は、ページの中の定義をそのまま使う（壊れた設定でメニューが出なくなるのを防ぐ）
     2 区分の中の並び・区分の並びを設定どおりにする。設定に無いボタン（後から足したもの）は既定の位置関係のまま末尾へ
     3 その役割で隠したボタンだけを出さない。ほかの役割・ログインしていない時（役割なし）には効かない
     4 「使い方・困った時」は隠せない
     5 並びを変えた区分では「新しい行から始める」を外す。並びが既定のままの区分では残す
     6 元の定義を書き換えない。事務所専用の印（officeOnly）は並べ替えても残る（現場端末で出さない仕組みを外さない）
     7 端末の控えは役割が分からない時・ログインの記録が無い時は使わない
     8 メニュー（index.html）の定義に、ケアログ・デイが並び、入居者の区分の末尾に担当者会議の記録・設備・修繕の記録がある。
       後から足したボタンを区分の末尾に置くので、前の定義で保存した設定でも並びと「新しい行から始める」が崩れない
     9 区分の作成・名前・削除・ボタンの移し先（0023・2026-10-26 本人指示）
       - デイの区分は入居者の直後。前の定義で保存した設定（入居者の並びにデイのボタンが残る）でも、デイの区分に出て入居者の直後に置く
       - 作った区分・名前の上書き・移し先が効く。移し先が無い・消した区分なら既定の区分へ（ボタンを失わない）
       - 消した区分は、ボタンが残る時だけ出す。事務所専用の区分から移したボタンは事務所専用のまま
       - 形の違う1件だけを捨てる（名前が長い・制御文字など）
       - 隠せないボタン（使い方・困った時）は事務所専用の区分へ移さない
    10 施設の既定の毬の柄（ball・0025・2026-10-26 代表者の決定）
       - 'asanoha' だけを受け付ける。'kiku'・不正な値は捨てる（キーごと持たない＝無い時は藤の手毬・2026-11-10 本人指示）
       - ball の有無で並び・非表示は変わらない
    11 役割の決まり（SUMenu.view・2026-10-29 本人承認。メニューの設定では外せない）
       - 管理者専用（採用管理）は管理者にだけ出す。事務所・現場・ログインしていない・役割が分からない間は出さない
       - 事務所専用（ボタン・区分）は現場のアカウントと役割が分からない間（pending）は出さない。事務所・管理者・ログインしていない時は出す
       - 設定が無くても効く。設定で事務所専用の区分へ移したボタン・別の区分へ移した管理者専用も同じに効く
       - 使い方・困った時は必ず出る。何も削らない時は渡した形をそのまま返す。元の定義を書き換えない
    13 施設で足したタイル（add・0167・2026-12-06 本人指示）
       - 置き先の区分の末尾に出る。並べ替え・非表示・別の区分への移し先は既定のタイルと同じく href で効く
       - href は https:// か同じサイトの 名前.html だけ。javascript: などの1件・名前が長い1件・同じ href の2件目は捨てる
       - 既定のタイルと同じ href は捨てる（既定が勝つ）。同じファイル名なら既定の事務所専用・管理者専用を引き継ぐ（? # や https の住所でも）
       - 施設で使うアプリの絞りも同じファイル名で効く。adminOnly・due・ext は受け取らない
       - 端末の控えから読む時も同じ確かめを通る。件数は ADD_MAX まで
   画面のコードは書き換えず、su-menu.js をそのまま読み込んで動かす。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'su-menu.js'), 'utf8');
const IDX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}

function load(store) {
  const ls = {
    _d: Object.assign({}, store || {}),
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
    setItem(k, v) { this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; },
    key(i) { return Object.keys(this._d)[i]; },
    get length() { return Object.keys(this._d).length; }
  };
  const win = { localStorage: ls };
  const ctx = { window: win, localStorage: ls, document: { readyState: 'loading', getElementsByTagName: () => [] }, JSON, Promise, setTimeout };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  return win.SUMenu;
}

const m = IDX.match(/<script type="application\/json" id="menuDef">([\s\S]*?)<\/script>/);
const DEF = JSON.parse(m[1]);
const DEF_TEXT = JSON.stringify(DEF);
const M = load();
const hrefs = (v, id) => v.sections.find(s => s.id === id).tiles.map(x => x.href);
const res = id => hrefs(DEF, id);

console.log('1 設定なし・形違い');
t('1a 設定 null → 定義そのもの', M.arrange(DEF, null, 'field') === DEF);
t('1b ver が 1 でない → 定義そのもの', M.arrange(DEF, { ver: 2, hide: { field: ['weight-record.html'] } }, 'field') === DEF);
t('1c 配列 → 定義そのもの', M.arrange(DEF, [], 'field') === DEF);
t('1d 区分の一覧が無い定義 → そのまま返す', M.arrange({ x: 1 }, { ver: 1 }, 'admin').x === 1);
const bad = M.arrange(DEF, { ver: 1, order: { 'sec-resident': ['<x>', 3] }, hide: { field: 'weight-record.html', guest: ['facesheet.html'] }, secs: 'x' }, 'field');
t('1e 中身の形が違う項目は無視して既定の並び・全部出す', JSON.stringify(hrefs(bad, 'sec-resident')) === JSON.stringify(res('sec-resident')), hrefs(bad, 'sec-resident'));

console.log('2 並び');
const r0 = res('sec-resident');
const want = [r0[3], r0[0]];
const v2 = M.arrange(DEF, { ver: 1, order: { 'sec-resident': want.concat(['no-such.html', r0[3]]) }, secs: ['sec-kitchen', 'sec-staff', 'nope'] }, 'admin');
const got = hrefs(v2, 'sec-resident');
t('2a 区分の中: 設定の順が先・存在しない鍵と重複は飛ばす', got[0] === want[0] && got[1] === want[1], got.slice(0, 3));
t('2b 残りは既定の位置関係のまま末尾（数も同じ）', JSON.stringify(got.slice(2)) === JSON.stringify(r0.filter(h => want.indexOf(h) < 0)) && got.length === r0.length);
t('2c 区分の並び: 設定の順が先・設定に無い区分は既定で前にある区分の直後（2026-10-26 から。前は末尾）', (function () {
  const got = v2.sections.map(s => s.id), ids = DEF.sections.map(s => s.id);
  if (got.length !== ids.length || got.indexOf('sec-kitchen') > got.indexOf('sec-staff')) return false;
  // 設定に無い区分は、既定で1つ前の区分のすぐ後ろ（先頭の区分なら先頭）
  return ids.every((id, i) => ['sec-kitchen', 'sec-staff'].indexOf(id) >= 0 || (i === 0 ? got[0] === id : got[got.indexOf(ids[i - 1]) + 1] === id));
})(), v2.sections.map(s => s.id));
t('2d 並べ替えない区分は同じ並び', JSON.stringify(hrefs(v2, 'sec-staff')) === JSON.stringify(res('sec-staff')));

console.log('3 役割ごとの非表示');
const cfg3 = { ver: 1, hide: { field: ['weight-record.html', 'shift-app.html'], office: ['supplies.html'] } };
const f = M.arrange(DEF, cfg3, 'field'), o = M.arrange(DEF, cfg3, 'office'), a = M.arrange(DEF, cfg3, 'admin'), n = M.arrange(DEF, cfg3, null);
t('3a 現場: 隠したボタンが無い', hrefs(f, 'sec-resident').indexOf('weight-record.html') < 0 && hrefs(f, 'sec-staff').indexOf('shift-app.html') < 0);
t('3b 現場: ほかは残る（入居者の区分は1枚だけ減る）', hrefs(f, 'sec-resident').length === r0.length - 1);
t('3c 事務所: 事務所で隠したものだけ無い', hrefs(o, 'sec-resident').indexOf('supplies.html') < 0 && hrefs(o, 'sec-resident').indexOf('weight-record.html') >= 0);
t('3d 管理者: 全部出る', hrefs(a, 'sec-resident').length === r0.length && hrefs(a, 'sec-staff').length === res('sec-staff').length);
t('3e 役割なし（ログインしていない）: 全部出る', hrefs(n, 'sec-resident').length === r0.length);
t('3f 知らない役割: 全部出る', hrefs(M.arrange(DEF, cfg3, 'guest'), 'sec-resident').length === r0.length);

console.log('4 隠せないボタン');
const v4 = M.arrange(DEF, { ver: 1, hide: { field: ['help.html'] } }, 'field');
t('4a 困った時の入口は隠しても出る', hrefs(v4, 'sec-help').indexOf('help.html') >= 0);

console.log('5 新しい行から始める印');
const nr = DEF.sections.find(s => s.id === 'sec-resident').tiles.find(x => x.newrow);
t('5-前提 入居者の区分に印のあるボタンがある', !!nr);
const keep = M.arrange(DEF, { ver: 1, order: { 'sec-resident': r0 }, hide: { admin: ['supplies.html'] } }, 'admin');
t('5a 並びが既定のまま（隠しただけ）→ 印は残る', keep.sections.find(s => s.id === 'sec-resident').tiles.find(x => x.href === nr.href).newrow === true);
const sw = r0.slice(); const x0 = sw[0]; sw[0] = sw[1]; sw[1] = x0;
const moved = M.arrange(DEF, { ver: 1, order: { 'sec-resident': sw } }, 'admin');
t('5b 並びを変えた区分 → 印を外す', !moved.sections.find(s => s.id === 'sec-resident').tiles.some(x => x.newrow));

console.log('6 元の定義と事務所専用の印');
M.arrange(DEF, { ver: 1, order: { 'sec-resident': sw }, hide: { field: r0 }, secs: ['sec-help'] }, 'field');
t('6a 元の定義は書き換わらない', JSON.stringify(DEF) === DEF_TEXT);
const off = DEF.sections.find(s => s.id === 'sec-resident').tiles.filter(x => x.officeOnly).map(x => x.href);
const v6 = M.arrange(DEF, { ver: 1, order: { 'sec-resident': r0.slice().reverse() } }, 'admin');
t('6b 並べ替えても事務所専用の印は残る', off.length > 0 && off.every(h => v6.sections.find(s => s.id === 'sec-resident').tiles.find(x => x.href === h).officeOnly === true));
t('6c 区分ごとの事務所専用の印も残る', M.arrange(DEF, { ver: 1, secs: ['sec-setup'] }, 'admin').sections.find(s => s.id === 'sec-setup').officeOnly === true);

console.log('7 端末の控え');
t('7a 控えが無い → null', load().readCache() === null);
t('7b 役割の無い控え → null', load({ su_menu_v1: JSON.stringify({ config: { ver: 1 } }) }).readCache() === null);
t('7c 壊れた控え → null', load({ su_menu_v1: '{x' }).readCache() === null);
const LOGIN = { 'sb-example-auth-token': '{}' };   // ログインの記録（キーの名前だけを見る）
const c7 = load(Object.assign({ su_menu_v1: JSON.stringify({ role: 'field', config: { ver: 1, hide: { field: ['weight-record.html'] } } }) }, LOGIN)).readCache();
t('7d 正しい控え（ログインの記録あり）→ 役割と設定', c7 && c7.role === 'field' && c7.config.hide.field[0] === 'weight-record.html', c7);
t('7e ログインの記録が無い端末では控えを使わない（ログアウトした後に前の人の並びを出さない）',
  load({ su_menu_v1: JSON.stringify({ role: 'field', config: { ver: 1 } }) }).readCache() === null);

console.log('8 ケアログのボタン');
const resTiles = DEF.sections.find(s => s.id === 'sec-resident').tiles;
const care = resTiles.slice(-7)[0], day = DEF.sections.find(s => s.id === 'sec-daycare').tiles.slice(-1)[0], mtg = resTiles.slice(-6)[0], equip = resTiles.slice(-5)[0], hv = resTiles.slice(-4)[0], acc = resTiles.slice(-3)[0], hy = resTiles.slice(-2)[0], vn = resTiles.slice(-1)[0];
t('8a 入居者の区分の末尾から7枚目にケアログ（別サイト・事務所専用ではない。デイは 2026-10-26 にデイの区分へ移した）',
  care.href === 'https://th-su.github.io/care-log/' && care.nm === 'ケアログ' && care.ext === true && !care.officeOnly, care);
t('8c デイの区分の末尾はデイ（ケアログのデイの画面・名前の事業所名は施設情報から・別サイト・事務所専用ではない）',
  day.href === 'https://th-su.github.io/care-log/#/record/daycare' && day.nm === 'デイ {{通所}}' && day.ext === true && !day.officeOnly, day);
t('8d 末尾から6枚目は担当者会議の記録（事務所専用・2026-10-25）、5枚目は設備・修繕の記録（事務所専用・2026-11-03）、4枚目は受診連絡（事務所専用・2026-11-27）、3枚目は事故報告書（事務所専用・2026-11-28）、2枚目はヒヤリハット（現場も使う・事務所専用でない・2026-12-08）、末尾は話して残す（現場も使う・2026-12-23）',
  mtg.href === 'care-meeting.html' && mtg.nm === '担当者会議の記録' && mtg.officeOnly === true && !mtg.ext
  && equip.href === 'equip-log.html' && equip.nm === '設備・修繕の記録' && equip.officeOnly === true && !equip.ext
  && hv.href === 'hospital-visit.html' && hv.nm === '受診連絡' && hv.officeOnly === true && !hv.ext
  && acc.href === 'accident-report.html' && acc.nm === '事故報告書' && !acc.officeOnly && !acc.adminOnly && !acc.ext
  && hy.href === 'accident-report.html?view=hiyari' && hy.nm === 'ヒヤリハット' && !hy.officeOnly && !hy.adminOnly && !hy.ext
  && vn.href === 'voice-note.html' && vn.nm === '話して残す' && !vn.officeOnly && !vn.adminOnly && !vn.ext, [mtg, equip, hv, acc, hy, vn]);
t('8e 担当者会議の記録を足す前の並び（設備・修繕の記録もまだ無い）で保存した設定でも、入居者の区分の並びは既定のまま・フェイスシートの新しい行の印も残る（2026-10-25 審査の指摘）', (function () {
  const prev = {}; DEF.sections.forEach(s => { prev[s.id] = s.tiles.map(x => x.href).filter(h => h !== 'care-meeting.html' && h !== 'equip-log.html' && h !== 'hospital-visit.html' && h !== 'accident-report.html' && h !== 'accident-report.html?view=hiyari' && h !== 'voice-note.html'); });
  const out = M.arrange(DEF, { ver: 1, order: prev, secs: DEF.sections.map(s => s.id) }, 'office');
  const got = out.sections.find(s => s.id === 'sec-resident').tiles;
  return got.map(x => x.href).join('|') === resTiles.map(x => x.href).join('|') && got.some(x => x.href === 'facesheet.html' && x.newrow === true);
})());
t('8e2 設備・修繕の記録を足す前の並びで保存した設定でも、入居者の区分の並びは既定のまま・フェイスシートの新しい行の印も残る（2026-11-03・8e と同じ形）', (function () {
  const prev = {}; DEF.sections.forEach(s => { prev[s.id] = s.tiles.map(x => x.href).filter(h => h !== 'equip-log.html' && h !== 'hospital-visit.html' && h !== 'accident-report.html' && h !== 'accident-report.html?view=hiyari' && h !== 'voice-note.html'); });
  const out = M.arrange(DEF, { ver: 1, order: prev, secs: DEF.sections.map(s => s.id) }, 'office');
  const got = out.sections.find(s => s.id === 'sec-resident').tiles;
  return got.map(x => x.href).join('|') === resTiles.map(x => x.href).join('|') && got.some(x => x.href === 'facesheet.html' && x.newrow === true);
})());
t('8e3 受診連絡を足す前の並びで保存した設定でも、入居者の区分の並びは既定のまま・フェイスシートの新しい行の印も残る（2026-11-27・8e と同じ形）', (function () {
  const prev = {}; DEF.sections.forEach(s => { prev[s.id] = s.tiles.map(x => x.href).filter(h => h !== 'hospital-visit.html' && h !== 'accident-report.html' && h !== 'accident-report.html?view=hiyari' && h !== 'voice-note.html'); });
  const out = M.arrange(DEF, { ver: 1, order: prev, secs: DEF.sections.map(s => s.id) }, 'office');
  const got = out.sections.find(s => s.id === 'sec-resident').tiles;
  return got.map(x => x.href).join('|') === resTiles.map(x => x.href).join('|') && got.some(x => x.href === 'facesheet.html' && x.newrow === true);
})());
t('8e4 事故報告書を足す前の並びで保存した設定でも、入居者の区分の並びは既定のまま・フェイスシートの新しい行の印も残る（2026-11-28・8e と同じ形）', (function () {
  const prev = {}; DEF.sections.forEach(s => { prev[s.id] = s.tiles.map(x => x.href).filter(h => h !== 'accident-report.html' && h !== 'accident-report.html?view=hiyari' && h !== 'voice-note.html'); });
  const out = M.arrange(DEF, { ver: 1, order: prev, secs: DEF.sections.map(s => s.id) }, 'office');
  const got = out.sections.find(s => s.id === 'sec-resident').tiles;
  return got.map(x => x.href).join('|') === resTiles.map(x => x.href).join('|') && got.some(x => x.href === 'facesheet.html' && x.newrow === true);
})());
t('8e5 ヒヤリハットを足す前の並びで保存した設定でも、入居者の区分の並びは既定のまま・フェイスシートの新しい行の印も残る（2026-12-08・8e と同じ形）', (function () {
  const prev = {}; DEF.sections.forEach(s => { prev[s.id] = s.tiles.map(x => x.href).filter(h => h !== 'accident-report.html?view=hiyari' && h !== 'voice-note.html'); });
  const out = M.arrange(DEF, { ver: 1, order: prev, secs: DEF.sections.map(s => s.id) }, 'office');
  const got = out.sections.find(s => s.id === 'sec-resident').tiles;
  return got.map(x => x.href).join('|') === resTiles.map(x => x.href).join('|') && got.some(x => x.href === 'facesheet.html' && x.newrow === true);
})());
t('8e6 話して残すを足す前の並びで保存した設定でも、入居者の区分の並びは既定のまま・フェイスシートの新しい行の印も残る（2026-12-23・8e と同じ形）', (function () {
  const prev = {}; DEF.sections.forEach(s => { prev[s.id] = s.tiles.map(x => x.href).filter(h => h !== 'voice-note.html'); });
  const out = M.arrange(DEF, { ver: 1, order: prev, secs: DEF.sections.map(s => s.id) }, 'office');
  const got = out.sections.find(s => s.id === 'sec-resident').tiles;
  return got.map(x => x.href).join('|') === resTiles.map(x => x.href).join('|') && got.some(x => x.href === 'facesheet.html' && x.newrow === true);
})());
t('8f 現場の端末・現場のアカウントでもヒヤリハットと事故報告書と話して残すが出る（2026-12-08・事故報告書は 2026-12-18 本人指示「事務所と同じに全部」から）', (function () {
  const f = M.view(DEF, null, 'field'); const hs = []; f.sections.forEach(s => s.tiles.forEach(x => hs.push(x.href)));
  return hs.indexOf('accident-report.html?view=hiyari') >= 0 && hs.indexOf('accident-report.html') >= 0 && hs.indexOf('voice-note.html') >= 0;
})());
t('8b ボタンの鍵（リンク先）はすべてデータベースの検査に通る形・重複なし', (function () {
  const all = []; DEF.sections.forEach(s => s.tiles.forEach(x => all.push(x.href)));
  return all.every(h => /^[A-Za-z0-9_.:\/?=&#%~-]{1,200}$/.test(h)) && new Set(all).size === all.length
    && DEF.sections.every(s => /^[A-Za-z0-9_-]{1,40}$/.test(s.id));
})());

console.log('9 区分の作成・名前・削除・ボタンの移し先');
const ids = v => v.sections.map(s => s && s.id);
const DAY = ['daycare-roster.html', 'training-plan.html', 'https://th-su.github.io/care-log/#/record/daycare'];
const daySec = DEF.sections.find(s => s.id === 'sec-daycare');
t('9a 定義: デイの区分は入居者の直後・名前は「デイ {{通所}}」・3つのボタン', !!daySec && ids(DEF)[ids(DEF).indexOf('sec-resident') + 1] === 'sec-daycare'
  && daySec.title === 'デイ {{通所}}' && JSON.stringify(daySec.tiles.map(x => x.href)) === JSON.stringify(DAY), daySec && daySec.tiles.map(x => x.href));
t('9b 定義: 3つのボタンは入居者の区分にもう無い', DAY.every(h => res('sec-resident').indexOf(h) < 0));
t('9c 定義: 訓練計画は事務所専用・期限の札の印のまま', daySec.tiles[1].officeOnly === true && daySec.tiles[1].due === 'tp_menu_due');
const OLD = { ver: 1, secs: ['sec-staff', 'sec-resident', 'sec-kitchen', 'sec-setup', 'sec-help'],
  order: { 'sec-resident': res('sec-resident').slice(0, 3).concat(DAY).concat(res('sec-resident').slice(3)) } };
const v9 = M.arrange(DEF, OLD, 'office');
t('9d 前の定義で保存した設定: デイの区分は入居者の直後に出る（末尾に回らない）', ids(v9)[ids(v9).indexOf('sec-resident') + 1] === 'sec-daycare', ids(v9));
t('9e 前の定義で保存した設定: 入居者の並びに残ったデイのボタンはデイの区分に出る（入居者には出ない）',
  JSON.stringify(hrefs(v9, 'sec-daycare')) === JSON.stringify(DAY) && DAY.every(h => hrefs(v9, 'sec-resident').indexOf(h) < 0));
t('9f 前の定義で保存した設定: 入居者の並びは既定のまま・フェイスシートの新しい行の印も残る',
  hrefs(v9, 'sec-resident').join('|') === res('sec-resident').join('|') && v9.sections.find(s => s.id === 'sec-resident').tiles.some(x => x.href === 'facesheet.html' && x.newrow));
const C9 = { ver: 1, secs: ['sec-staff', 'c-new1', 'sec-resident'],
  sdef: { 'c-new1': { mk: '🧪', title: '試しの区分' }, 'sec-staff': { mk: '', title: '職員さん' } },
  mv: { 'weight-record.html': 'c-new1', 'connection-settings.html': 'sec-staff', 'supplies.html': 'no-such', 'shift-app.html': 'sec-kitchen' },
  gone: ['sec-kitchen'], order: { 'c-new1': ['weight-record.html'] } };
const w = M.arrange(DEF, C9, 'admin');
const sec = (v, id) => v.sections.find(s => s.id === id);
t('9g 作った区分が設定の位置に出て、名前・絵文字・移したボタンが入る', ids(w)[1] === 'c-new1' && sec(w, 'c-new1').title === '試しの区分' && sec(w, 'c-new1').mk === '🧪'
  && hrefs(w, 'c-new1').join() === 'weight-record.html' && sec(w, 'c-new1').custom === true, ids(w));
t('9h 最初からある区分の名前・絵文字を上書きできる（絵文字は空でもよい）', sec(w, 'sec-staff').title === '職員さん' && sec(w, 'sec-staff').mk === '');
t('9i 移したボタンは元の区分に無い', hrefs(w, 'sec-resident').indexOf('weight-record.html') < 0);
t('9j 移し先が無い区分なら既定の区分に出す', hrefs(w, 'sec-resident').indexOf('supplies.html') >= 0);
t('9k 消した区分へは移せない（既定の区分に出す）', hrefs(w, 'sec-staff').indexOf('shift-app.html') >= 0);
t('9l 消した区分は、ボタンが残っていると消さずに出す（後から足したボタンを失わない）', !!sec(w, 'sec-kitchen'));
const w2 = M.arrange(DEF, Object.assign({}, C9, { mv: Object.assign({}, C9.mv, { 'https://th-su.github.io/kitchen-app/': 'sec-staff' }) }), 'admin');
t('9m 消した区分は、ボタンを全部移せば出ない', !sec(w2, 'sec-kitchen') && hrefs(w2, 'sec-staff').indexOf('https://th-su.github.io/kitchen-app/') >= 0);
const cs = sec(w, 'sec-staff').tiles.find(x => x.href === 'connection-settings.html');
t('9n 事務所専用の区分（設定）から移したボタンは、移した先でも事務所専用', cs && cs.officeOnly === true);
t('9o 移したボタンの元の定義は書き換わらない', !DEF.sections.find(s => s.id === 'sec-setup').tiles[0].officeOnly && JSON.stringify(DEF) === DEF_TEXT);
t('9p ボタンが出入りした区分では「新しい行から始める」を外す', !sec(w, 'sec-resident').tiles.some(x => x.newrow));
t('9q 役割の非表示は移した先でも効く', hrefs(M.arrange(DEF, Object.assign({}, C9, { hide: { field: ['weight-record.html'] } }), 'field'), 'c-new1').length === 0);
const e9 = M.clean({ ver: 1, sdef: { 'c-a': { mk: '', title: 'あ'.repeat(21) }, 'c-b': { mk: '', title: 'a\nb' }, 'c-c': { mk: '123456789', title: 'x' },
  'c-d': { title: 'x' }, 'c ok': { mk: '', title: 'x' }, 'c-e': { mk: '🌊', title: 'あ'.repeat(20) } }, gone: 'x', mv: { 'a b': 'sec-a', 'x.html': 'sec/a', 'y.html': 'sec-a' } });
t('9r 形の違う1件だけを捨てる（名前21字・改行・絵文字9字・絵文字なし・区分idが変）', JSON.stringify(Object.keys(e9.sdef)) === '["c-e"]', e9.sdef);
t('9s 名前の字数は文字で数える（絵文字1つで1字）', !!M.clean({ ver: 1, sdef: { 'c-a': { mk: '🏃‍♀️', title: 'x' } } }).sdef['c-a'] === (Array.from('🏃‍♀️').length <= 8));
t('9t 形の違う gone・mv は捨てる（ほかは効く）', e9.gone.length === 0 && JSON.stringify(e9.mv) === '{"y.html":"sec-a"}', e9);
t('9u 作った区分はボタンが無くても配置（layout）に残る（設定の画面で中を空にしても消えない）',
  M.layout(DEF, M.clean({ ver: 1, sdef: { 'c-z': { mk: '', title: '空' } } })).some(s => s.id === 'c-z' && s.tiles.length === 0));
t('9w 「使い方・困った時」は事務所専用の区分（設定）へ移さない（現場端末から消えないように・反証レビューの指摘）', (function () {
  const v = M.arrange(DEF, { ver: 1, mv: { 'help.html': 'sec-setup' }, gone: ['sec-help'] }, 'field');
  /* 困った時の区分は既定のまま（help.html と、2026-11-14 に足した未送信の一覧） */
  return hrefs(v, 'sec-help').join() === 'help.html,unsent.html' && hrefs(v, 'sec-setup').indexOf('help.html') < 0;
})());
t('9x 「使い方・困った時」はふつうの区分へは移せる', hrefs(M.arrange(DEF, { ver: 1, mv: { 'help.html': 'sec-staff' } }, 'field'), 'sec-staff').indexOf('help.html') >= 0);
t('9v 0023 のキーだけの設定でも、区分の並びは既定のまま', ids(M.arrange(DEF, { ver: 1, sdef: { 'sec-staff': { mk: '', title: 'x' } } }, 'admin')).join() === ids(DEF).join());

console.log('10 施設の既定の毬の柄');
t('10a ball:"asanoha" は受け付ける', M.clean({ ver: 1, ball: 'asanoha' }).ball === 'asanoha');
t('10b ball:"kiku" は捨てる（キーごと持たない）', !('ball' in M.clean({ ver: 1, ball: 'kiku' })));
t('10c 不正な値（大文字・空白つき・数・null・配列・オブジェクト）は捨てる',
  ['ASANOHA', ' asanoha', 'asanoha ', '', 1, null, ['asanoha'], { k: 'asanoha' }, true].every(v => !('ball' in M.clean({ ver: 1, ball: v }))));
t('10d ball が無い設定は今までどおり（キーを足さない）', !('ball' in M.clean({ ver: 1 })));
t('10e 形の違う ball があっても、ほかの並び・非表示は効く', hrefs(M.arrange(DEF, { ver: 1, ball: 7, hide: { field: ['weight-record.html'] } }, 'field'), 'sec-resident').indexOf('weight-record.html') < 0);
t('10f ball の有無で並び・非表示は変わらない', JSON.stringify(M.arrange(DEF, { ver: 1, ball: 'asanoha', order: { 'sec-resident': sw } }, 'admin')) === JSON.stringify(M.arrange(DEF, { ver: 1, order: { 'sec-resident': sw } }, 'admin')));
t('10g ver が違う設定の ball は効かない（設定ごと無し）', M.clean({ ver: 2, ball: 'asanoha' }) === null);

console.log('11 役割の決まり');
const all = v => v.sections.reduce((a, s) => a.concat((s.tiles || []).map(x => x.href)), []);
const OFFICE = [];
DEF.sections.forEach(s => s.tiles.forEach(x => { if (x.officeOnly || s.officeOnly) OFFICE.push(x.href); }));
const ADMIN = [];
DEF.sections.forEach(s => s.tiles.forEach(x => { if (x.adminOnly) ADMIN.push(x.href); }));
t('11a 定義で採用管理と給与（2026-11-19）に管理者専用の印がある', ADMIN.join() === 'ats.html,payroll.html', ADMIN);
t('11b 事務所専用の印のボタンが定義にある（試験の前提）', OFFICE.length >= 5, OFFICE);
const before11 = JSON.stringify(DEF);
for (const cfg of [null, { ver: 1 }]) {
  const tag = cfg ? '設定あり' : '設定なし';
  const va = all(M.view(DEF, cfg, 'admin')), vo = all(M.view(DEF, cfg, 'office')), vf = all(M.view(DEF, cfg, 'field'));
  const vn = all(M.view(DEF, cfg, null)), vp = all(M.view(DEF, cfg, 'pending'));
  t('11c ' + tag + ': 管理者には全部出る', va.length === all(DEF).length && ADMIN.every(h => va.indexOf(h) >= 0));
  t('11d ' + tag + ': 事務所には管理者専用（採用管理・給与）だけ出ない', vo.length === all(DEF).length - ADMIN.length && ADMIN.every(h => vo.indexOf(h) < 0));
  t('11e ' + tag + ': 現場には事務所専用（採用管理を含む）が全部出ない', OFFICE.every(h => vf.indexOf(h) < 0) && vf.length === all(DEF).length - OFFICE.length, vf);
  t('11f ' + tag + ': ログインしていない時は管理者専用（採用管理・給与）だけ出ない', vn.length === all(DEF).length - ADMIN.length && ADMIN.every(h => vn.indexOf(h) < 0));
  t('11g ' + tag + ': 役割が分からない間は事務所専用が出ない', OFFICE.every(h => vp.indexOf(h) < 0) && vp.length === vf.length);
  t('11h ' + tag + ': 使い方・困った時はどの役割でも出る', [va, vo, vf, vn, vp].every(v => v.indexOf('help.html') >= 0));
}
t('11i 元の定義を書き換えない', JSON.stringify(DEF) === before11);
t('11j 何も削らない時は渡した形をそのまま返す', M.roleView(DEF, 'admin') === DEF);
t('11k 知らない役割はログインしていない時と同じ（管理者専用だけ出ない）', ADMIN.every(h => all(M.view(DEF, null, 'guest')).indexOf(h) < 0) && all(M.view(DEF, null, 'guest')).length === all(DEF).length - ADMIN.length);
// 設定で移したボタン
const toOff = M.view(DEF, { ver: 1, mv: { 'weight-record.html': 'sec-setup' } }, 'field');
t('11l 事務所専用の区分へ移したボタンは現場に出ない', all(toOff).indexOf('weight-record.html') < 0);
t('11m 同じボタンは事務所には出る', all(M.view(DEF, { ver: 1, mv: { 'weight-record.html': 'sec-setup' } }, 'office')).indexOf('weight-record.html') >= 0);
const atsMv = { ver: 1, mv: { 'ats.html': 'sec-resident' } };
t('11n 別の区分へ移した採用管理も事務所には出ない', all(M.view(DEF, atsMv, 'office')).indexOf('ats.html') < 0 && hrefs(M.view(DEF, atsMv, 'admin'), 'sec-resident').indexOf('ats.html') >= 0);
t('11o 設定の非表示と役割の決まりは両方効く', (() => { const v = all(M.view(DEF, { ver: 1, hide: { office: ['weight-record.html'] } }, 'office')); return v.indexOf('weight-record.html') < 0 && v.indexOf('ats.html') < 0; })());
t('11p 設定で採用管理を隠さなくても、管理者以外には出ない（設定では外せない）', all(M.view(DEF, { ver: 1, hide: { office: [] } }, 'office')).indexOf('ats.html') < 0);
t('11q autoHidden: 区分の事務所専用も見る', M.autoHidden({ href: 'x.html' }, true, 'field') === true && M.autoHidden({ href: 'x.html' }, true, 'office') === false);
t('11r autoHidden: 使い方・困った時は出す', M.autoHidden({ href: 'help.html', adminOnly: true, officeOnly: true }, true, 'field') === false);
t('11s 壊れた定義（区分の一覧が無い）はそのまま返す', M.view({ x: 1 }, null, 'field').x === 1);

// 12. 「動作の速さの記録」のリンク（2026-11-14 代表者の決定）: 事務所の端末で事務所・管理者としてログインしている時だけ出す
t('12a 事務所の端末の事務所・管理者には出す', M.perfLinkShown('office', false) === true && M.perfLinkShown('admin', false) === true);
t('12b 現場端末では役割に関わらず出さない（管理者でも）', ['admin', 'office', 'field', 'pending', null].every((r) => M.perfLinkShown(r, true) === false));
t('12c 現場のアカウント・ログインしていない・役割がまだ分からない・知らない役割には出さない', ['field', null, undefined, 'pending', 'guest', ''].every((r) => M.perfLinkShown(r, false) === false));
{
  const IDX = require('fs').readFileSync(require('path').join(__dirname, '..', '..', 'index.html'), 'utf8');
  t('12d メニューのリンクは初めは隠しておき（hidden）、前の改行ごとまとめて隠す', /<span id="perfLink" hidden><a href="perf-report\.html">動作の速さの記録（遅さの調査用）<\/a><br><\/span>/.test(IDX) && (IDX.match(/href="perf-report\.html"/g) || []).length === 1);
  t('12e 読み込みが終わった時（リンクは script より後ろ）と、ログインの確かめの2つの知らせの後に出し分け直し、部品が無い時は出さない', (IDX.match(/drawRole\(.*\);\n\s*perfApply\(\);/g) || []).length === 2 &&
    /document\.addEventListener\('DOMContentLoaded', function \(\) \{ perfApply\(\); \}\);/.test(IDX) && IDX.indexOf('id="perfLink"') > IDX.indexOf('function perfApply()') && /var on = !!\(window\.SUMenu && typeof SUMenu\.perfLinkShown === 'function' &&/.test(IDX) && /p\.hidden = !on;/.test(IDX));
  t('12f 「戻る」で戻った時も出し分け直す（端末の用途は is-field で見る）', /if \(e && e\.persisted\) perfApply\(\);/.test(IDX) && /SUMenu\.perfLinkShown\(role, document\.documentElement\.classList\.contains\('is-field'\)\)/.test(IDX));
  t('12g 記録そのもの（su-perf.js）は今までどおり読む', /<script src="su-perf\.js\?v=[0-9.-]+"><\/script>/.test(IDX));
}

// 13. 施設で足したタイル（0167・2026-12-06 本人指示）
console.log('13 施設で足したタイル');
{
  const find = (v, h) => { for (const s of v.sections) for (const x of s.tiles) if (x.href === h) return { s: s.id, t: x }; return null; };
  const A1 = { href: 'https://example.com/a', nm: '架空の外部', ic: '🔗', note: 'メモ', sec: 'sec-staff' };
  const A2 = { href: 'my-page.html?x=1', nm: '架空の画面', sec: 'sec-resident', officeOnly: true };
  const cfg = { ver: 1, add: [A1, A2] };
  const v = M.arrange(DEF, cfg, 'admin');
  const f1 = find(v, A1.href), f2 = find(v, A2.href);
  t('13a 置き先の区分の末尾に出る', f1 && f1.s === 'sec-staff' && hrefs(v, 'sec-staff').slice(-1)[0] === A1.href && f2 && hrefs(v, 'sec-resident').slice(-1)[0] === A2.href);
  t('13b https は別サイト（ext）・同じサイトは ext なし・名前と絵文字と説明が付く', f1.t.ext === true && !f2.t.ext && f1.t.nm === '架空の外部' && f1.t.ic === '🔗' && f1.t.note === 'メモ' && f1.t.custom === true);
  t('13c 事務所専用を付けたタイルは事務所専用', f2.t.officeOnly === true && !f1.t.officeOnly);
  t('13d 元の定義を書き換えない', JSON.stringify(DEF) === DEF_TEXT);
  const v2 = M.arrange(DEF, { ver: 1, add: [A1, A2], order: { 'sec-staff': [A1.href] }, hide: { field: [A1.href] }, mv: { [A2.href]: 'sec-staff' } }, 'field');
  t('13e 別の区分への移し先が効く', find(v2, A2.href) && find(v2, A2.href).s === 'sec-staff');
  t('13f 現場で隠したタイルは現場に出ない（管理者には出る）', !find(v2, A1.href) && !!find(M.arrange(DEF, { ver: 1, add: [A1], hide: { field: [A1.href] } }, 'admin'), A1.href));
  const v3 = M.arrange(DEF, { ver: 1, add: [A1], order: { 'sec-staff': [A1.href] } }, 'admin');
  t('13g 並びの先頭に置ける', hrefs(v3, 'sec-staff')[0] === A1.href);
  const bads = ['javascript:alert(1)', 'javascript:void0', 'data:text/html,x', '//evil.example/x', '/abs.html', '../x.html', 'http://example.com/', 'https://', 'https://x', 'a b.html', 'x.htm', 'sub/x.html', 'https://u@example.com/', 'JAVASCRIPT:x.html'];
  const cb = M.clean({ ver: 1, add: bads.map((h) => ({ href: h, nm: 'x', sec: 'sec-staff' })) });
  t('13h リンク先の形が違う1件は捨てる（javascript: ・data: ・// ・/ ・.. ・http: など）', cb.add.length === 0, cb.add);
  t('13i リンク先の確かめ（tileHrefOk）', M.tileHrefOk('https://example.com/a?b=1#c') && M.tileHrefOk('x-y_1.html#top') && M.tileHrefOk('x.html?view=a') && bads.every((h) => !M.tileHrefOk(h)));
  const c2 = M.clean({ ver: 1, add: [
    { href: 'a.html', nm: 'あ'.repeat(21), sec: 'sec-staff' }, { href: 'b.html', nm: '', sec: 'sec-staff' },
    { href: 'c.html', nm: 'c', sec: 'bad id' }, { href: 'd.html', nm: 'd\n', sec: 'sec-staff' },
    { href: 'e.html', nm: 'e', sec: 'sec-staff', officeOnly: 'yes' }, { href: 'f.html', nm: 'f', sec: 'sec-staff', note: 'x'.repeat(41) },
    { href: 'g.html', nm: 'g', sec: 'sec-staff', ic: '123456789' },
    { href: 'ok.html', nm: 'ok', sec: 'sec-staff', adminOnly: true, due: 'x_due', ext: true },
    { href: 'ok.html', nm: '2件目', sec: 'sec-staff' }, 'x', null] });
  t('13j 形の違う1件・同じ href の2件目は捨て、残りは効かせる', c2.add.length === 1 && c2.add[0].href === 'ok.html' && c2.add[0].nm === 'ok', c2.add);
  t('13k adminOnly・due・ext は受け取らない', !('adminOnly' in c2.add[0]) && !('due' in c2.add[0]) && !('ext' in c2.add[0]));
  const many = M.clean({ ver: 1, add: Array.from({ length: M.ADD_MAX + 5 }, (_, i) => ({ href: 'p' + i + '.html', nm: 'p' + i, sec: 'sec-staff' })) });
  t('13l 件数は ADD_MAX（' + M.ADD_MAX + '）まで', many.add.length === M.ADD_MAX);
  // 既定と同じ href・同じファイル名の引き継ぎ
  const vd = M.arrange(DEF, { ver: 1, add: [{ href: 'weight-record.html', nm: 'にせもの', sec: 'sec-staff' }] }, 'admin');
  t('13m 既定のタイルと同じ href は捨てる（既定が勝つ・1枚だけ）', hrefs(vd, 'sec-staff').indexOf('weight-record.html') < 0 &&
    vd.sections.reduce((n, s) => n + s.tiles.filter((x) => x.href === 'weight-record.html').length, 0) === 1);
  const inh = M.arrange(DEF, { ver: 1, add: [
    { href: 'staff-master.html?x=1', nm: '職員の別口', sec: 'sec-resident' },
    { href: 'payroll.html#a', nm: '給与の別口', sec: 'sec-resident' },
    { href: 'https://example.com/care/ats.html?y', nm: '採用の別口', sec: 'sec-resident' },
    { href: 'connection-settings.html?a=1', nm: '接続の別口', sec: 'sec-resident' }] }, 'admin');
  t('13n 同じファイル名の既定の事務所専用を引き継ぐ（? つき・区分ごと事務所専用の区分の画面も）', find(inh, 'staff-master.html?x=1').t.officeOnly === true && find(inh, 'connection-settings.html?a=1').t.officeOnly === true);
  t('13o 同じファイル名の既定の管理者専用を引き継ぐ（# つき・https の住所でも）', find(inh, 'payroll.html#a').t.adminOnly === true && find(inh, 'https://example.com/care/ats.html?y').t.adminOnly === true);
  const vf = M.view(DEF, { ver: 1, add: [{ href: 'staff-master.html?x=1', nm: '職員の別口', sec: 'sec-resident' }, { href: 'payroll.html#a', nm: '給与の別口', sec: 'sec-resident' }] }, 'field');
  t('13p 現場のアカウントには引き継いだ事務所専用・管理者専用の足したタイルを出さない', !find(vf, 'staff-master.html?x=1') && !find(vf, 'payroll.html#a'));
  const vo = M.view(DEF, { ver: 1, add: [{ href: 'payroll.html#a', nm: '給与の別口', sec: 'sec-resident' }] }, 'office');
  t('13q 事務所のアカウントには管理者専用を引き継いだ足したタイルを出さない', !find(vo, 'payroll.html#a'));
  const va = M.view(DEF, { ver: 1, add: [{ href: 'resident-master.html?view=x', nm: 'マスタの別口', sec: 'sec-staff' }, { href: 'https://example.com/x', nm: '外', sec: 'sec-staff' }] }, 'admin', ['ws']);
  t('13r 施設で使うアプリの絞りも同じファイル名で効く（使わないアプリの足したタイルは出さない・表に無いものは出す）', !find(va, 'resident-master.html?view=x') && !!find(va, 'https://example.com/x'));
  // 置き先が無い・消した区分
  const vg = M.arrange(DEF, { ver: 1, add: [{ href: 'z.html', nm: 'z', sec: 'sec-nothere' }] }, 'admin');
  t('13s 置き先の区分が無い時は最初の区分へ（ボタンを失わない）', find(vg, 'z.html') && find(vg, 'z.html').s === DEF.sections[0].id);
  const vc = M.arrange(DEF, { ver: 1, sdef: { 'c-1': { mk: '', title: '架空の区分' } }, secs: ['c-1'], add: [{ href: 'z.html', nm: 'z', sec: 'c-1' }] }, 'admin');
  t('13t 作った区分へも置ける', find(vc, 'z.html').s === 'c-1');
  t('13u 設定なし（null）なら足したタイルは出ない＝既定の並びだけ', M.arrange(DEF, null, 'admin') === DEF);
  // 控えから読む時も同じ確かめ
  const c13 = load(Object.assign({ su_menu_v1: JSON.stringify({ role: 'admin', config: { ver: 1, add: [{ href: 'javascript:alert(1)', nm: 'x', sec: 'sec-staff' }, A1] } }) }, LOGIN)).readCache();
  t('13v 端末の控えから読む時も形の違う1件を捨てる', !!c13 && c13.config.add.length === 1 && c13.config.add[0].href === A1.href, c13);
  t('13w 名前の確かめ（cleanName）・帯の文（bandText）', M.cleanName(' 架空 ') === '架空' && M.cleanName(3) === '' && M.bandText('架空', 'admin') === '架空でログイン中（管理者）' && M.bandText('', 'field') === '現場としてログイン中' && M.bandText('架空', 'pending') === '');
  t('13x who() は初めは空（名前を端末から読まない）', M.who().name === '' && M.who().role === null);
  // 反証レビュー 2026-12-06: 拡張子なし・%2E・末尾の / の https の住所でも、役割の決まりと施設のアプリの絞りを外させない
  t('13y https の住所は % を使えない（%2E で .html を隠させない）', !M.tileHrefOk('https://example.com/care/payroll%2Ehtml') && !M.tileHrefOk('https://example.com/a?q=%41'));
  const sneak = ['https://example.com/care/payroll', 'https://example.com/care/Payroll.HTML', 'https://example.com/care/payroll.html/', 'https://example.com/care/payroll.htm', 'https://example.com/care/payroll.'];
  t('13z 拡張子なし・大文字・末尾の / や .・.htm の https の住所も名前.html として見る', sneak.every((h) => M.baseFile(h) === 'payroll.html') && M.baseFile('https://example.com/') === '' && M.baseFile('https://example.com/a.php') === '', sneak.map(M.baseFile));
  const vs = M.view(DEF, { ver: 1, add: sneak.concat(['https://example.com/care/resident-master']).map((h, i) => ({ href: h, nm: 'x' + i, sec: 'sec-staff' })) }, 'field', ['ws']);
  t('13za 現場のアカウントにはそれらの足したタイルを出さず、使わないアプリも絞る', sneak.every((h) => !find(vs, h)) && !find(vs, 'https://example.com/care/resident-master'));
  const vs2 = M.view(DEF, { ver: 1, add: [{ href: 'https://example.com/care/resident-master/', nm: 'm', sec: 'sec-staff' }] }, 'admin', ['ws']);
  t('13zb 管理者でも施設で使わないアプリの足したタイルは出さない（拡張子なしでも）', !find(vs2, 'https://example.com/care/resident-master/'));
}

// 14 帯の名前の流れを実際に動かして確かめる（文字の照らし合わせだけにしない・反証レビュー 2026-12-06）:
//    偽のログインと menu_get（架空の名前つき）で startSync を回し、onDone の第2引数に名前が渡り、端末の控えには名前が入らないこと
async function syncRun(resp) {
  const ls = {
    _d: { 'sb-abc-auth-token': '{}' }, writes: [],
    getItem(k) { return Object.prototype.hasOwnProperty.call(this._d, k) ? this._d[k] : null; },
    setItem(k, v) { this.writes.push([k, String(v)]); this._d[k] = String(v); },
    removeItem(k) { delete this._d[k]; },
    key(i) { return Object.keys(this._d)[i]; },
    get length() { return Object.keys(this._d).length; }
  };
  const ss = { setItem(k, v) { ls.writes.push(['session:' + k, String(v)]); }, getItem: () => null, removeItem() {} };
  const quiet = (f, ms) => { const h = setTimeout(f, ms); if (h && h.unref) h.unref(); return h; };
  const win = { localStorage: ls, sessionStorage: ss, addEventListener() {},
    SUAuth: { client: () => ({ auth: { getSession: async () => ({ data: { session: {} } }) }, rpc: async () => ({ data: resp }) }) } };
  const ctx = { window: win, localStorage: ls, sessionStorage: ss, document: { readyState: 'complete', getElementsByTagName: () => [] }, JSON, Promise, setTimeout: quiet };
  vm.createContext(ctx);
  vm.runInContext(SRC, ctx);
  const got = await new Promise((ok) => { win.SUMenu.startSync(() => {}, (kind, info) => ok({ kind, info })); quiet(() => ok({ kind: 'timeout' }), 3000); });
  return { got, writes: ls.writes, who: win.SUMenu.who() };
}
(async () => {
  console.log('14 帯の名前の流れ（startSync を動かす）');
  const NAME = '架空 帯名';
  const r1 = await syncRun({ ok: true, role: 'admin', config: { ver: 1, add: [{ href: 'https://example.com/x', nm: '外', sec: 'sec-staff' }] }, updatedAt: 't', name: NAME, addOk: true });
  t('14a onDone の第2引数に名前と役割が渡る', r1.got.kind === 'ok' && r1.got.info && r1.got.info.name === NAME && r1.got.info.role === 'admin', r1.got);
  t('14b 端末の控え（localStorage・sessionStorage）に名前は書かない（控えそのものは書く）', r1.writes.length > 0 && r1.writes.every(([k, v]) => v.indexOf(NAME) < 0 && v.indexOf('帯名') < 0), r1.writes.map(w => w[0]));
  t('14c who() はメモリの名前を返す', r1.who.name === NAME);
  const r2 = await syncRun({ ok: true, role: 'office', config: null, updatedAt: 't', name: 'あ\nい' });
  t('14d 形の違う名前（改行入り）は渡さない（帯は名前の無い文になる）', r2.got.kind === 'ok' && r2.got.info.name === '' && r2.got.info.role === 'office', r2.got);
  console.log(`\n合格 ${pass} / 不合格 ${fail}`);
  process.exit(fail ? 1 : 0);
})();
