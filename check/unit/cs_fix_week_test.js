/* 接続設定の「食い違いの直し方」の窓と、先週のまとめの札（2026-12-15 本人指示）。
   1. 直し方（csFixOf_）: 系統×食い違いの種類の全部の組で、直し方が1〜3行・頼む先が決まった3つのどれか
   2. つながらない時の頼む先: ほかの系統がつながった日は Claude・どれもつながらない日は業者・確かめた系統が1つだけなら事務所
   3. 文に合言葉・URL・版の番号・技術用語（GAS・デプロイ・トークン）が入らない
   4. 窓の中身（csFixModel_）: いちばん新しい日の食い違いの系統だけ・数がメニューの札の n と同じ・壊れた控えは読めないと出す
   5. 先週のまとめ（csWeekSum_・csLogPut_ の wk）: 月曜に今日の分を書いても先週の月曜を数える・同じ週の後の控えで引き継ぐ・
      直ったは最新の結果が食い違いなしか入っていない時だけ・年またぎ
   6. メニューの札（index.html の dueText）: 「先週の食い違い n件・直った n件」の文・今週の分だけ・管理者だけ・0件と壊れた形は出さない
   7. 画面の組み方: 窓は textContent だけで作る・札の行き先が ?view=fix・隠したフレームでは開かない・印刷しない
   架空の値だけを使う。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'connection-settings.html'), 'utf8');
const INDEX = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let pass = 0, fail = 0;
function t(label, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + '  → ' + JSON.stringify(detail)); }
}
function cut(name) {
  const h = src.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('関数が見つからない: ' + name);
  let i = src.indexOf('{', h), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } }
}
function grab(re) { const m = src.match(re); if (!m) throw new Error('見つからない: ' + re); return m[0]; }

const box = { console, JSON, Date, Object, Array };
vm.createContext(box);
vm.runInContext([
  grab(/var CS_LOG_KEY = [^\n]*/),
  grab(/var CS_LOG_SYS = \{[^}]*\};/),
  grab(/var CS_LOG_KIND = \{[^}]*\};/),
  grab(/var CS_LOG_NG = \{[^}]*\};/),
  grab(/var CS_FIX_WHO = \{[^}]*\};/),
  cut('csYmd_'), cut('csYmdAdd_'), cut('csLogParse_'), cut('csLogWkOk_'), cut('csWeekMon_'), cut('csWeekSum_'),
  cut('csFixedKinds_'), cut('csWeekCarry_'), cut('csLogDays_'), cut('csLogPut_'), cut('csFixOf_'), cut('csFixModel_'), cut('csWeekLine_')
].join('\n'), box);

const mb = { console, JSON, Date, Object, Array };
vm.createContext(mb);
vm.runInContext(INDEX.slice(INDEX.indexOf('/* DUE_TEXT_BEGIN'), INDEX.indexOf('/* DUE_TEXT_END */')), mb);

const SYS = Object.keys(box.CS_LOG_SYS), NG = Object.keys(box.CS_LOG_NG);
const WHO = Object.keys(box.CS_FIX_WHO);
const N = (id) => '架空の' + id;

console.log('— 1. 直し方の表 —');
{
  let bad = [], count = 0;
  const allText = [];
  SYS.forEach((id) => NG.forEach((k) => {
    [{ [id]: [k] }, { [id]: [k], zz_other: ['ok'] }, { [id]: [k], o2: ['reach'] }].forEach((dayRaw) => {
      const day = {};
      Object.keys(dayRaw).forEach((x) => { day[x === 'zz_other' ? (id === 'ws' ? 'tp' : 'ws') : (x === 'o2' ? (id === 'ws' ? 'tp' : 'ws') : x)] = dayRaw[x]; });
      const f = box.csFixOf_(id, N(id), [k], day);
      count++;
      if (f.length !== 1 || !WHO.includes(f[0].who) || !Array.isArray(f[0].lines) || f[0].lines.length < 1 || f[0].lines.length > 3 || f[0].lines.some((l) => typeof l !== 'string' || !l)) bad.push([id, k, f]);
      f.forEach((x) => { allText.push(x.label); x.lines.forEach((l) => allText.push(l)); });
    });
  }));
  t('全部の系統×種類（' + count + ' 組）で直し方が1〜3行・頼む先が3つのどれか', bad.length === 0, bad.slice(0, 2));
  t('頼む先の文は「事務所で直せる」「Claude に頼む」「業者」の3つだけ', JSON.stringify(Object.values(box.CS_FIX_WHO)) === JSON.stringify(['事務所で直せる', 'Claude に頼む', '業者']));
  t('食い違いでない種類（ok・unk・none）には直し方を出さない', ['ok', 'unk', 'none'].every((k) => box.csFixOf_('ws', 'x', [k], { ws: [k] }).length === 0));
  t('読めない・書けないが両方ある時は1つにまとめる', (() => { const f = box.csFixOf_('tp', 'x', ['read', 'write'], { tp: ['read', 'write'] }); return f.length === 1 && f[0].label === '読めない・書けない'; })());
  t('版が違う・読めないが両方ある時は2つ出す', box.csFixOf_('geno', 'x', ['ver', 'read'], { geno: ['ver', 'read'] }).length === 2);
  t('版が違うは Claude に頼む・読めない／書けないは事務所で直せる', box.csFixOf_('geno', 'x', ['ver'], {})[0].who === 'claude' && box.csFixOf_('tp', 'x', ['read'], {})[0].who === 'office' && box.csFixOf_('geno', 'x', ['write'], {})[0].who === 'office');

  console.log('\n— 3. 文に出さないもの —');
  const joined = allText.join('\n');
  t('GAS・デプロイ・トークン・URL・http・版の番号の形を入れない', !/GAS|デプロイ|トークン|URL|http|\d{4}-\d{2}-\d{2}/.test(joined), joined.match(/GAS|デプロイ|トークン|URL|http|\d{4}-\d{2}-\d{2}/));
  t('系統の名前は渡した名前だけを使う', allText.some((l) => l.includes('架空のws')));
}

console.log('\n— 2. つながらない時の頼む先 —');
t('ほかの系統がつながった日 → Claude に頼む', box.csFixOf_('ws', 'x', ['reach'], { ws: ['reach'], tp: ['ok'] })[0].who === 'claude');
t('ほかの系統が「読めない」でもつながっていれば → Claude に頼む', box.csFixOf_('ws', 'x', ['reach'], { ws: ['reach'], tp: ['read', 'write'] })[0].who === 'claude');
t('どの系統もつながらない日 → 業者（回線）', box.csFixOf_('ws', 'x', ['reach'], { ws: ['reach'], tp: ['reach'], master: ['reach'] })[0].who === 'vendor');
t('接続先が入っていない系統は数えない（確かめたのが1つだけ → 事務所で直せる）', box.csFixOf_('ws', 'x', ['reach'], { ws: ['reach'], weight: ['none'] })[0].who === 'office');
t('つながらない時は版・読む・書くの直し方を重ねない', box.csFixOf_('ws', 'x', ['reach', 'read'], { ws: ['reach', 'read'] }).length === 1);

console.log('\n— 4. 窓の中身 —');
{
  const raw = box.csLogPut_(box.csLogPut_('', '2026-12-15', [{ id: 'msk', kinds: ['ver'] }]), '2026-12-16',
    [{ id: 'ws', kinds: ['reach'] }, { id: 'tp', kinds: ['read', 'write'] }, { id: 'master', kinds: ['ok'] }, { id: 'haiben', kinds: ['unk'] }, { id: 'weight', kinds: ['none'] }]);
  const m = box.csFixModel_(raw, '2026-12-16', { ws: '架空の統合', tp: '架空の計画' });
  t('いちばん新しい日の食い違いの系統だけ（前の日の版の食い違いは出さない）', m.ok && m.d === '2026-12-16' && JSON.stringify(m.rows.map((r) => r.id)) === '["ws","tp"]', m);
  t('名前は渡した名前（無ければ系統の印）', m.rows[0].title === '架空の統合');
  const chip = mb.dueText(raw, '2026-12-16', 'admin');
  t('窓の件数がメニューの札の系統の数と同じ', chip.startsWith('接続の食い違い' + m.rows.length + '系統'), chip);
  t('壊れた控えは「読めない」', box.csFixModel_('{壊れ', '2026-12-16', {}).ok === false);
  t('控えが無ければ空で出す', (() => { const e = box.csFixModel_('', '2026-12-16', {}); return e.ok && e.d === '' && e.rows.length === 0; })());
  t('食い違いの無い日は rows が空', box.csFixModel_(box.csLogPut_('', '2026-12-16', [{ id: 'ws', kinds: ['ok'] }]), '2026-12-16', {}).rows.length === 0);
}

console.log('\n— 5. 先週のまとめ —');
{
  t('週の月曜（火曜→前日の月曜・日曜→6日前・月曜→その日）', box.csWeekMon_('2026-12-15') === '2026-12-14' && box.csWeekMon_('2026-12-13') === '2026-12-07' && box.csWeekMon_('2026-12-14') === '2026-12-14');
  t('実在しない日・形の違う日は空', box.csWeekMon_('2026-02-30') === '' && box.csWeekMon_('x') === '');
  // 先週（12/7 月〜12/13 日）を毎日書く。12/7 に ws が つながらない、12/9 に tp が読めない、12/10 に ws が直る
  let raw = '';
  const days = [['2026-12-07', [{ id: 'ws', kinds: ['reach'] }, { id: 'tp', kinds: ['ok'] }]],
    ['2026-12-08', [{ id: 'ws', kinds: ['reach'] }, { id: 'tp', kinds: ['ok'] }]],
    ['2026-12-09', [{ id: 'ws', kinds: ['reach'] }, { id: 'tp', kinds: ['read', 'write'] }]],
    ['2026-12-10', [{ id: 'ws', kinds: ['ok'] }, { id: 'tp', kinds: ['read', 'write'] }, { id: 'msk', kinds: ['ver'] }]],
    ['2026-12-11', [{ id: 'ws', kinds: ['ok'] }, { id: 'tp', kinds: ['read', 'write'] }, { id: 'msk', kinds: ['unk'] }]],
    ['2026-12-12', [{ id: 'ws', kinds: ['ok'] }, { id: 'tp', kinds: ['read', 'write'] }, { id: 'msk', kinds: ['unk'] }]],
    ['2026-12-13', [{ id: 'ws', kinds: ['ok'] }, { id: 'tp', kinds: ['read', 'write'] }, { id: 'msk', kinds: ['unk'] }]]];
  days.forEach(([d, r]) => { raw = box.csLogPut_(raw, d, r); });
  t('先週の間は wk を作らない（先々週の日が無い）', JSON.parse(raw).wk === undefined, JSON.parse(raw).wk);
  // 月曜に今日の分を書く（今日 tp が直った）
  const mon = box.csLogPut_(raw, '2026-12-14', [{ id: 'ws', kinds: ['ok'] }, { id: 'tp', kinds: ['ok'] }, { id: 'msk', kinds: ['unk'] }]);
  const o = JSON.parse(mon);
  t('月曜の控え: 7日の幅で先週の月曜は落ちる', o.days.length === 7 && !o.days.some((x) => x.d === '2026-12-07'), o.days.map((x) => x.d));
  t('月曜の控え: 先週のまとめは先週の月曜の分まで数える（3件・直った2件）', JSON.stringify(o.wk) === '{"from":"2026-12-07","n":3,"fix":2,"ng":["msk"]}', o.wk);
  t('「確かめられない」になっただけの版の食い違いは直ったに数えない', o.wk.fix === 2);
  // 同じ週の後の日: 引き継ぐ（数え直すと先週の月曜が無いので数が変わってしまう）
  const tue = box.csLogPut_(mon, '2026-12-15', [{ id: 'ws', kinds: ['reach'] }]);
  t('同じ週の後の控えでは同じまとめを引き継ぐ', JSON.stringify(JSON.parse(tue).wk) === JSON.stringify(o.wk), JSON.parse(tue).wk);
  const wed = box.csLogPut_(tue, '2026-12-16', [{ id: 'ws', kinds: ['ok'] }]);
  t('水曜も同じ', JSON.stringify(JSON.parse(wed).wk) === JSON.stringify(o.wk));
  // 翌週: 新しく数え直す（12/14〜12/20 の分。ws は 12/15 に つながらない → 12/21 に ok）
  const next = box.csLogPut_(wed, '2026-12-21', [{ id: 'ws', kinds: ['ok'] }]);
  t('翌週の最初の控えで新しい週のまとめにする（1件・直った1件）', JSON.stringify(JSON.parse(next).wk) === '{"from":"2026-12-14","n":1,"fix":1,"ng":[]}', JSON.parse(next).wk);
  t('先週の日が1つも無ければ作らない', JSON.parse(box.csLogPut_(box.csLogPut_('', '2026-11-30', [{ id: 'ws', kinds: ['reach'] }]), '2026-12-15', [{ id: 'ws', kinds: ['ok'] }])).wk === undefined);
  t('今日の結果に無い系統は先週の最後の結果で決める・入っていないになったら直ったに数える',
    JSON.stringify(box.csWeekSum_([{ d: '2026-12-08', r: { ws: ['reach'], tp: ['write'] } }, { d: '2026-12-09', r: { ws: ['none'] } }], '2026-12-07', {})) === '{"from":"2026-12-07","n":2,"fix":1,"ng":["tp"]}');
  // 年またぎ: 2026-12-28 月〜2027-01-03 日 → 2027-01-04 月
  let y = box.csLogPut_('', '2026-12-31', [{ id: 'adm', kinds: ['write'] }]);
  y = box.csLogPut_(y, '2027-01-04', [{ id: 'adm', kinds: ['write'] }]);
  t('年をまたいでも先週を数える（1件・直った0件）', JSON.stringify(JSON.parse(y).wk) === '{"from":"2026-12-28","n":1,"fix":0,"ng":["adm"]}', JSON.parse(y).wk);
  t('形の違う wk の控えは全部使わない（月曜でない・fix が n より多い・小数）',
    [{ from: '2026-12-08', n: 1, fix: 0, ng: ['ws'] }, { from: '2026-12-07', n: 1, fix: 2, ng: [] }, { from: '2026-12-07', n: 1.5, fix: 0, ng: ['ws'] }, { from: '2026-12-07', n: 1, fix: 0 }, { from: '2026-12-07', n: 2, fix: 0, ng: ['ws', 'ws'] }, { from: '2026-12-07', n: 1, fix: 0, ng: ['zz'] }, { from: 'x', n: 1, fix: 0, ng: ['ws'] }, 'x'].every((w) => {
      const r = JSON.parse(box.csLogPut_('', '2026-12-14', [{ id: 'ws', kinds: ['ok'] }])); r.wk = w; return box.csLogDays_(JSON.stringify(r), '2026-12-14') === null;
    }));
  t('wk の形は from・n・fix・ng（系統の印）だけ', JSON.stringify(Object.keys(o.wk)) === '["from","n","fix","ng"]');
  t('wk に合言葉・URL・時刻の入る場所が無い（数と日付だけ）', typeof o.wk.n === 'number' && typeof o.wk.fix === 'number' && /^\d{4}-\d{2}-\d{2}$/.test(o.wk.from));

  // 反証レビュー 2026-12-15 の1: 月曜の朝の揺れ（つながらない）を同じ日・同じ週に回し直して直した時は直ったに数える
  let sun = box.csLogPut_('', '2026-12-13', [{ id: 'ws', kinds: ['reach'] }]);
  const m1 = box.csLogPut_(sun, '2026-12-14', [{ id: 'ws', kinds: ['reach'] }]);
  t('月曜の朝もつながらない → 1件・直った0件', JSON.stringify(JSON.parse(m1).wk) === '{"from":"2026-12-07","n":1,"fix":0,"ng":["ws"]}', JSON.parse(m1).wk);
  const m2 = box.csLogPut_(m1, '2026-12-14', [{ id: 'ws', kinds: ['ok'] }]);
  t('同じ月曜に回し直して直れば直った1件（数は増えない）', JSON.stringify(JSON.parse(m2).wk) === '{"from":"2026-12-07","n":1,"fix":1,"ng":[]}', JSON.parse(m2).wk);
  const m3 = box.csLogPut_(box.csLogPut_(m1, '2026-12-15', [{ id: 'ws', kinds: ['unk'] }]), '2026-12-16', [{ id: 'ws', kinds: ['ok'] }]);
  t('確かめられないの日は直ったにせず、後の日に直れば直ったにする', JSON.stringify(JSON.parse(m3).wk) === '{"from":"2026-12-07","n":1,"fix":1,"ng":[]}', JSON.parse(m3).wk);
  t('札もそれに合わせる（今日の食い違い0なら先週の1行だけ）', mb.dueText(m2, '2026-12-14', 'admin') === '先週の食い違い 1件・直った 1件', mb.dueText(m2, '2026-12-14', 'admin'));
  // 反証レビュー 2026-12-15 の2: 古い版が今週の控えを wk なしで書いた後は数え直さない（先週の月曜が落ちているため）
  {
    let r0 = box.csLogPut_('', '2026-12-07', [{ id: 'ws', kinds: ['reach'] }]);
    for (const d of ['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13']) r0 = box.csLogPut_(r0, d, [{ id: 'ws', kinds: ['ok'] }]);
    const newMon = JSON.parse(box.csLogPut_(r0, '2026-12-14', [{ id: 'ws', kinds: ['ok'] }]));
    t('新しい版の月曜: 先週の月曜の分も数える（1件・直った1件）', newMon.wk && newMon.wk.n === 1 && newMon.wk.fix === 1, newMon.wk);
    const oldWriter = JSON.parse(JSON.stringify(newMon)); delete oldWriter.wk;
    oldWriter.days = oldWriter.days.filter((x) => x.d !== '2026-12-07');   // 古い版は wk を書かず、7日の幅で先週の月曜も落とす
    const after = JSON.parse(box.csLogPut_(JSON.stringify(oldWriter), '2026-12-15', [{ id: 'ws', kinds: ['ok'] }]));
    t('古い版が wk を落とした後は数え直さず出さない（0件に書き換えない）', after.wk === undefined, after.wk);
  }

  console.log('\n— 6. メニューの札 —');
  t('管理者: 今日の食い違いが無ければ先週のまとめだけ（文は本人指示のまま）', mb.dueText(mon, '2026-12-14', 'admin') === '先週の食い違い 3件・直った 2件', mb.dueText(mon, '2026-12-14', 'admin'));
  t('今日の食い違いと並べる', mb.dueText(tue, '2026-12-15', 'admin') === '接続の食い違い1系統（12/15時点） ／ 先週の食い違い 3件・直った 2件', mb.dueText(tue, '2026-12-15', 'admin'));
  t('事務所・現場・ログインなしには出さない', ['office', 'field', null].every((r) => mb.dueText(mon, '2026-12-14', r) === ''));
  t('翌週になったら古いまとめは出さない', mb.dueText(wed, '2026-12-21', 'admin') === '');
  t('窓の1行も同じ文', box.csFixModel_(mon, '2026-12-14', {}).wk === '先週の食い違い 3件・直った 2件');
  const zero = JSON.parse(mon); zero.wk = { from: '2026-12-07', n: 0, fix: 0 };
  t('先週の食い違いが0件なら出さない', mb.dueText(JSON.stringify(zero), '2026-12-14', 'admin') === '');
  const brokes = [{ from: '2026-12-07', n: 1, fix: 3, ng: [] }, { from: '2026-12-08', n: 1, fix: 0, ng: ['ws'] }, { from: 'x', n: 1, fix: 0, ng: ['ws'] }, { from: '2026-12-07', n: 1, fix: 0 }, { from: '2026-12-07', n: 1, fix: 0, ng: ['zz'] }];
  t('形の違うまとめは札を全部出さない（月曜でない・日付でない・ng が無い・知らない系統）', brokes.every((w) => { const b = JSON.parse(tue); b.wk = w; return mb.dueText(JSON.stringify(b), '2026-12-15', 'admin') === ''; }));
  t('メニューと接続設定は同じ控えを同じに読む（形の違うまとめは窓も読めない）', brokes.every((w) => { const b = JSON.parse(tue); b.wk = w; return box.csFixModel_(JSON.stringify(b), '2026-12-15', {}).ok === false; }));
}

console.log('\n— 7. 画面の組み方 —');
{
  const body = cut('csFixOpen_');
  t('窓は textContent（el）だけで作る（innerHTML を使わない）', !/innerHTML|insertAdjacentHTML/.test(body + cut('csFixOf_') + cut('csFixModel_')));
  t('札の行き先が connection-settings.html?view=fix', /"href": "connection-settings.html",[\s\S]{0,200}"dueGo": "connection-settings.html\?view=fix"/.test(INDEX));
  t('?view=fix の時だけ開き、隠したフレームでは開かない', /if\(!csAutoMode_\(\) && location\.search==='\?view=fix'\) csFixOpen_\(\);/.test(src));
  t('窓は印刷しない', /@media print \{ #csFixDlg \{ display: none !important; \} \}/.test(src));
  t('窓はゲートを通った後（startApp_ の中）でだけ開く', cut('startApp_').includes("location.search==='?view=fix') csFixOpen_()") && src.split('csFixOpen_();').length === 2);
  t('閉じたら住所の ?view=fix を外す', /addEventListener\('close', function\(\)\{ try\{ if\(location\.search==='\?view=fix'\) history\.replaceState/.test(src));
}

console.log('\n' + (fail ? '✗' : '✓') + ' 食い違いの直し方と先週のまとめ: 合格 ' + pass + ' / 不合格 ' + fail);
process.exit(fail ? 1 : 0);
