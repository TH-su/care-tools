/* 職員マスタの「委員会」と「委員会・研修・訓練」のつながりの試験（2027-01-01）。
   ・同じ委員会の 対象の事業所・回数（周期）が、2つの画面の既定で食い違わないこと
   ・行き来のリンクと、リンクで開く時の受け方があること。★名前・データは使わない（既定の表とコードの文だけを見る） */
'use strict';
const fs = require('fs'), path = require('path');
const S = require('../../staff-master-calc.js'), C = require('../../cmt-meet-calc.js'), A = require('../../anp-calc.js');
const root = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
let pass = 0, fail = 0;
const t = (n, c, e) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + '  → ' + JSON.stringify(e)); } };

const defs = S.COMMITTEE_DEFAULTS, defOf = (c) => defs.filter((d) => d.code === c)[0] || null;
const SITES = ['facility', 'visit', 'day'];
/* 年間計画のひな形の委員会（職員マスタの記号を持つ物）を、事業所ごとに集める */
const tpl = {};
SITES.forEach((s) => A.itemsFor(s, { all: true }).forEach((x) => { if (x.type === 'c' && x.cmt && x.base) { (tpl[x.cmt] = tpl[x.cmt] || {})[s] = x.base; } }));
const codes = Object.keys(tpl);
t('ひな形の委員会は、職員マスタの既定に全部ある', codes.length >= 5 && codes.every((c) => !!defOf(c)), codes);
t('対象の事業所: ひな形と職員マスタの既定が同じ', codes.every((c) => Object.keys(tpl[c]).sort().join() === defOf(c).sites.slice().sort().join()),
  codes.map((c) => [c, Object.keys(tpl[c]), defOf(c).sites]));
t('回数: 職員マスタの周期の既定（12÷周期）が、ひな形の年の回数と同じ', codes.every((c) => { const m = C.cycleOf(c, null); return m > 0 && SITES.every((s) => !tpl[c][s] || tpl[c][s] === 12 / m); }),
  codes.map((c) => [c, C.cycleOf(c, null), tpl[c]]));
t('職員マスタの名前があれば、年間計画もその名前で出す（名前が2つにならない）', SITES.every((s) => A.itemsFor(s, { all: true, cmtDefs: defs, cmtMonths: (c) => C.cycleOf(c, null) })
  .filter((x) => x.type === 'c' && x.cmt).every((x) => x.label === defOf(x.cmt).label)));
t('年間計画に出すのは種類が「委員会」の物だけ（係・計画の会議は職員マスタだけで見る）', A.itemsFor('facility', { cmtDefs: defs, cmtMonths: (c) => C.cycleOf(c, null) })
  .filter((x) => x.type === 'c' && x.cmt).every((x) => defOf(x.cmt).kind === 'committee'));

const meet = read('cmt-meet.js'), tabs = read('anp-tabs.js'), win = read('anp-win.js'), sm = read('staff-master.js'), anp = read('anp.js');
/* 国の指針の時期と項（職員マスタの一覧に添える文）が、年間計画のひな形と同じ */
const fac = {};
A.itemsFor('facility', { all: true }).forEach((x) => { if (x.type === 'c' && x.cmt) fac[x.cmt] = x; });
t('国の指針の時期: 職員マスタに添える文が、年間計画の「いつから必要か」と同じ', codes.every((c) => { const g = S.committeeGuide(c, defOf(c).sites); return !!g && !!fac[c] && g.since === '国の指針: ' + A.sinceText(fac[c]); }),
  codes.map((c) => [c, S.committeeGuide(c), fac[c] && A.sinceText(fac[c])]));
t('国の指針の項: 職員マスタに添える文が、年間計画の根拠の項と同じ', codes.every((c) => S.committeeGuide(c).basis === String(fac[c].clause).split('・')[0]),
  codes.map((c) => [c, S.committeeGuide(c).basis, fac[c] && fac[c].clause]));
t('国の指針の文は、施設が対象でない時・表に無い記号では出さない', S.committeeGuide('abuse', ['visit', 'day']) === null && S.committeeGuide('bcp', ['facility']) === null && S.committeeGuide('', null) === null);
t('国の指針の文を持つのは、年間計画のひな形にある委員会だけ（余分な行が無い）', defs.every((d) => !!S.committeeGuide(d.code) === (codes.indexOf(d.code) >= 0)), defs.map((d) => [d.code, !!S.committeeGuide(d.code)]));
t('対象外にした行には出さない', /var guide = !x\.inactive && /.test(sm));
t('サーバーとそろえる既定の「いつから」「根拠」は変えていない（市の指針の時期は確認できずのまま）', /熊本市指針が根拠で時期は確認できず$/.test(defOf('abuse').startedAt) && defOf('restraint').basis === '同指導指針');
t('一覧は国の指針の文を画面だけに出す（紙で隠す型）', (sm.match(/cls: 'cmt-note mst cmt-guide'/g) || []).length === 2 && /body\.cmt-print #scr-cmt \.cmt-note\.mst\{display:none\}/.test(read('staff-master.html')));

/* 行き来のリンク */
t('職員マスタ → 委員会・研修・訓練: 上の札と委員会ごとの欄の2か所・新しいタブ', (meet.match(/planLink\('/g) || []).length === 2 && /href: 'annual-plan\.html\?tab=plan', target: '_blank', rel: 'noopener'/.test(meet));
t('委員会・研修・訓練 → 職員マスタ: ひな形と回数の下・委員会の回の窓（その委員会を開く）', /staff-master\.html\?scr=cmt', target: '_blank', rel: 'noopener'/.test(tabs)
  && /staff-master\.html\?scr=cmt&cmt=' \+ encodeURIComponent\(it\.cmt\), target: '_blank', rel: 'noopener'/.test(win));
t('職員マスタは ?scr と ?cmt を決まった値だけ受ける', /SAVED_SCREENS\.indexOf\(us\) >= 0\) \{ ST\.screen = us; ST\.fromLink = us; \}/.test(sm) && /\^\[A-Za-z0-9_\]\{1,24\}\$/.test(sm) && /ST\.linkCmt = urlCmt/.test(sm));
t('リンクで開いた最初の1回は画面の控えを書かない・URL の印を外す・指された委員会はマスタにある時だけ開く', /if \(ST\.fromLink && ST\.fromLink === key\) ST\.fromLink = '';\n\s*else \{ ST\.fromLink = ''; if \(SAVED_SCREENS\.indexOf\(key\) >= 0\) lsSet\(UI_KEYS\.scr, key\); \}/.test(sm)
  && /history\.replaceState\(null, '', location\.pathname/.test(sm) && /if \(ST\.linkCmt && cmtMaster\(\)\.some\(/.test(sm) && !/lsSet\([^)]*(urlCmt|linkCmt)/.test(sm));
t('委員会・研修・訓練は ?tab=plan を受ける', /\['plan', 'staff', 'past', 'cfg'\]\.indexOf\(q\.get\('tab'\)\)/.test(anp));
t('リンクの行は画面だけ（印刷しない箱の中）', /cmt-noprint" id="cmtMeetCard"/.test(read('staff-master.html')) && /class="cmtm cmt-noprint" id="cmtMeet"/.test(read('staff-master.html')));

console.log('\n' + pass + ' 件合格・' + fail + ' 件不合格');
process.exit(fail ? 1 : 0);
