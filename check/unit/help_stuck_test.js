/* 使い方の頁の「最初の30分で覚える5つ」の「ここで分からなかった」（help-start.js・2026-12-09 本人指示）の試験。
 * 確かめること:
 *   A 頁の形: 4つの役割の前へ・次への段の下に1つずつ（部品が動く時だけ出す・印刷しない）
 *   B 純関数: 端末の種類は3つだけ・印は help_note の印の形に収まる・知らない印は数えない・上位3つの並びと文
 *   C 頁の動き（架空の頁）: 押すと今の役割・番号・端末の印を1回だけ控えに足す（中身なし）／同じ頁で同じ手順は二度数えない／
 *     別の手順は数える／押した手順へ戻ると受け取った形のまま／最後まで見た回数（s30-）とは別に数える
 *   D 管理者の表（help-stats.js）: s30q- は探した回数に混ぜず、手順ごとの表にする
 *   E 月の見直しの指示書: 公開の許可リストにあり、毎月1日に stuckTop の上位3つの書き直しの下書き PR を作り（取り込まない）、読むのは SELECT だけ
 *     （2026-12-12 本人指示で、毎月10日・Drive に一覧だけ・PR を作らない形から置き換えた。試験の値もその指示に合わせて直した）
 * 架空データだけを使う。実行: node check/unit/help_stuck_test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const H = read('help.html');
const JS = read('help-start.js');
const FC = read('help-find-calc.js');
let ok = 0, ng = 0;
function t(name, cond, info) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ng++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
const ROLES = ['care', 'nurse', 'office', 'admin'];

console.log('\n— A. 頁の形 —');
t('4つの役割に「ここで分からなかった」が1つずつ（前へ・次への段のすぐ下・初めは隠す）', ROLES.every((r) =>
  new RegExp('id="fs-next-' + r + '">次へ →</button>\\n      </div>\\n      <p class="fs-q" id="fs-qp-' + r + '"><button type="button" class="fs-btn fs-qb" id="fs-q-' + r + '" aria-pressed="false" hidden>ここで分からなかった</button><span class="fs-qm" id="fs-qm-' + r + '" role="status"></span></p>').test(H)));
t('部品が動く時だけ出し、印刷しない', /\.fs-q \{ display: none; \}/.test(H) && /\.fs-on \.fs-q \{/.test(H) && /@media print \{ \.fs-q \{ display: none !important; \} \}/.test(H));
t('頁は新しい版の help-start.js を読む', /<script src="help-start\.js\?v=2026-12-15"><\/script>/.test(H));

console.log('\n— B. 純関数 —');
const ctxP = { Date, JSON, Math, Object, Number, String };
vm.createContext(ctxP);
vm.runInContext(JS.replace("(typeof window !== 'undefined' ? window : this)", '(this)'), ctxP);
const S = ctxP.HelpStart;
t('端末の種類（短い辺の幅）: 触れる画面の600未満は phone・1100未満は tablet・触れない画面と大きな画面は pc', S.devOf(390, true) === 'phone' && S.devOf(412, true) === 'phone' && S.devOf(820, true) === 'tablet' && S.devOf(1024, true) === 'tablet'
  && S.devOf(390, false) === 'pc' && S.devOf(1024, false) === 'pc' && S.devOf(1440, true) === 'pc' && S.devOf(0, true) === 'pc' && S.devOf('x', false) === 'pc');
t('印は s30q-<役割>-<番号>-<端末>・どれも help_note の印の形（24字まで）', ROLES.every((r) => [1, 2, 3, 4, 5].every((s) => S.DEVS.every((d) => /^[a-z][a-z0-9-]{0,23}$/.test(S.stuckTopic(r, s, d)))))
  && S.stuckTopic('office', 5, 'tablet') === 's30q-office-5-tablet');
t('決まっていない役割・番号・端末では印を作らない', [['boss', 1, 'pc'], ['care', 0, 'pc'], ['care', 6, 'pc'], ['care', 2.5, 'pc'], ['care', 1, 'watch'], ['care', '1', 'pc']].every((a) => S.stuckTopic.apply(null, a) === null));
t('印の読み戻し（知らない形は null）', JSON.stringify(S.parseStuck('s30q-nurse-3-phone')) === JSON.stringify({ r: 'nurse', s: 3, dev: 'phone' }) && S.parseStuck('s30q-nurse-6-phone') === null && S.parseStuck('s30q-boss-1-pc') === null && S.parseStuck('s30-care') === null && S.parseStuck('s30q-care-1-pc-x') === null);
const rows = [
  { kind: 'hit', topic: 's30q-care-2-phone', n: 4 }, { kind: 'hit', topic: 's30q-care-2-tablet', n: 1 },
  { kind: 'hit', topic: 's30q-office-3-pc', n: 5 }, { kind: 'hit', topic: 's30q-nurse-1-phone', n: 2 },
  { kind: 'hit', topic: 's30q-admin-4-pc', n: 2 }, { kind: 'hit', topic: 's30q-care-5-phone', n: 1 },
  { kind: 'hit', topic: 's30-care', n: 9 }, { kind: 'hit', topic: 'save', n: 30 }, { kind: 'miss', topic: '-', n: 20 },
  { kind: 'miss', topic: 's30q-care-1-pc', n: 50 }, { kind: 'hit', topic: 's30q-boss-1-pc', n: 99 }, { kind: 'hit', topic: 's30q-care-1-pc', n: 0 }];
const tb = S.stuckTable(rows);
t('手順ごとに足す（端末の内訳つき）・知らない印・ほかの印・miss・0回は捨てる', tb.length === 5 && tb[0].r === 'care' && tb[0].s === 2 && tb[0].n === 5 && tb[0].dev.phone === 4 && tb[0].dev.tablet === 1 && tb[0].dev.pc === 0, tb);
t('同じ数は役割の順（介護職→看護職→事務所→管理者）・番号の順', tb.map((x) => x.r + x.s).join(',') === 'care2,office3,nurse1,admin4,care5', tb.map((x) => x.r + x.s));
const top = S.stuckTop(rows, 3, { 'care-2': '出勤・退勤を打刻する' });
t('上位3つだけ・文は「順位. 役割のn番目「見出し」 … 回数（端末の内訳）」', top.length === 3 && top[0].text === '1. 介護職の2番目「出勤・退勤を打刻する」 … 5回（スマートフォン 4・タブレット 1）'
  && top[1].text === '2. 事務所の3番目 … 5回（PC 5）' && top[2].text === '3. 看護職の1番目 … 2回（スマートフォン 2）', top.map((x) => x.text));
t('既定は3つ・押されていない時は空', S.stuckTop(rows).length === 3 && S.stuckTop([]).length === 0 && S.stuckTop(null).length === 0);

console.log('\n— C. 頁の動き（架空の頁） —');
function mkEl(id) {
  const el = { id, hidden: false, disabled: false, textContent: '', parentNode: null, attrs: {}, listeners: {}, children: [], cls: new Set(),
    setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return this.attrs[k]; },
    addEventListener(k, f) { (this.listeners[k] = this.listeners[k] || []).push(f); },
    click() { (this.listeners.click || []).forEach((f) => f({})); },
    appendChild(c) { if (c.parentNode) c.parentNode.children = c.parentNode.children.filter((x) => x !== c); c.parentNode = this; this.children.push(c); return c; },
    focus() {}, scrollIntoView() {},
    classList: { add: (c) => el.cls.add(c), contains: (c) => el.cls.has(c) } };
  return el;
}
function page(search, width, coarse, store, scr) {
  const els = {};
  const g = (id) => (els[id] = els[id] || mkEl(id));
  ['fs-box', 'h-first'].forEach(g);
  const lis = {};
  ROLES.forEach((r) => {
    ['fs-b-', 'first-', 'fs-pos-', 'fs-prev-', 'fs-next-', 'fs-end-', 'fs-nav-', 'fs-q-', 'fs-qm-', 'fs-qp-'].forEach((p) => g(p + r));
    g('fs-q-' + r).hidden = true;
    lis[r] = [1, 2, 3, 4, 5].map((i) => { const li = mkEl('li-' + r + '-' + i); const txt = mkEl('txt-' + r + '-' + i); li.querySelector = (s) => (s === '.fs-txt' ? txt : null); return li; });
    g('first-' + r).querySelectorAll = () => lis[r];
  });
  const ls = Object.assign({}, store || {});
  const localStorage = { getItem: (k) => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: (k) => { delete ls[k]; } };
  const document = { readyState: 'complete', getElementById: (id) => els[id] || null, querySelector: () => null, addEventListener() {}, documentElement: { contains: () => true, clientWidth: width } };
  els['fs-box'].contains = (x) => x === els['fs-box'];
  const ctx = { document, localStorage, location: { search }, performance: { getEntriesByType: () => [{ type: 'navigate' }] }, scrollY: 0, scrollBy() {},
    innerWidth: width, screen: scr, matchMedia: (q) => ({ matches: q === '(pointer: coarse)' && !!coarse }), navigator: { maxTouchPoints: coarse ? 5 : 0 }, Date, JSON, Math, Object, Number, String };
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(FC, ctx);
  vm.runInContext(JS, ctx);
  return { els, ls };
}
const qOf = (ls) => JSON.parse(ls.su_help_q || '{}');
const keys = (ls) => Object.keys(qOf(ls));
let p = page('?start=care', 390, true);
t('開くと今の手順の段に「ここで分からなかった」を出し、まだ数えない', p.els['fs-q-care'].hidden === false && p.els['fs-q-care'].attrs['aria-disabled'] === 'false' && !p.ls.su_help_q && p.els['fs-qp-care'].parentNode.id === 'txt-care-1');
p.els['fs-next-care'].click();
p.els['fs-q-care'].click();
t('押すと「日|hit|s30q-care-2-phone」を1回だけ足す（役割・番号・端末だけ）', keys(p.ls).length === 1 && /^\d{4}-\d{2}-\d{2}\|hit\|s30q-care-2-phone$/.test(keys(p.ls)[0]) && Object.values(qOf(p.ls))[0] === 1, p.ls.su_help_q);
t('押した後は押せない形にし（焦点を外さないよう disabled は使わない）、受け取った文を出す', p.els['fs-q-care'].disabled === false && p.els['fs-q-care'].attrs['aria-disabled'] === 'true' && p.els['fs-q-care'].attrs['aria-pressed'] === 'true' && /受け取りました/.test(p.els['fs-qm-care'].textContent));
p.els['fs-q-care'].click();
t('同じ頁で同じ手順は二度数えない', Object.values(qOf(p.ls))[0] === 1);
p.els['fs-next-care'].click();
t('次の手順では押せる形に戻り、受け取った文を消す', p.els['fs-q-care'].attrs['aria-disabled'] === 'false' && p.els['fs-qm-care'].textContent === '' && p.els['fs-qp-care'].parentNode.id === 'txt-care-3');
p.els['fs-q-care'].click();
p.els['fs-prev-care'].click();
t('別の手順は別に数え、押した手順へ戻ると受け取った形のまま', keys(p.ls).some((k) => k.endsWith('|s30q-care-3-phone')) && p.els['fs-q-care'].attrs['aria-disabled'] === 'true');
p.els['fs-next-care'].click(); p.els['fs-next-care'].click(); p.els['fs-next-care'].click();
t('最後まで見た回数（s30-care）は別の印で数え、混ざらない', keys(p.ls).filter((k) => k.endsWith('|hit|s30-care')).length === 1 && keys(p.ls).filter((k) => /\|s30q-/.test(k)).length === 2, keys(p.ls));
p = page('', 1440, false);
p.els['fs-b-office'].click(); p.els['fs-q-office'].click();
t('事務所PC（広い幅・触れない画面）は pc の印', keys(p.ls).length === 1 && keys(p.ls)[0].endsWith('|hit|s30q-office-1-pc'));
p = page('?start=nurse', 820, true);
p.els['fs-q-nurse'].click();
t('タブレット（触れる画面の 820px）は tablet の印', keys(p.ls)[0].endsWith('|hit|s30q-nurse-1-tablet'));
p = page('?start=office', 1180, true, null, { width: 1180, height: 820 });
p.els['fs-q-office'].click();
t('iPad の横置き（画面 1180×820・触れる画面）は tablet の印（短い辺で決める）', keys(p.ls)[0].endsWith('|hit|s30q-office-1-tablet'), keys(p.ls));
p = page('?start=care', 852, true, null, { width: 393, height: 852 });
p.els['fs-q-care'].click();
t('スマートフォンの横置き（画面 393×852）は phone の印', keys(p.ls)[0].endsWith('|hit|s30q-care-1-phone'), keys(p.ls));
p = page('?start=office', 720, false, null, { width: 1440, height: 900 });
p.els['fs-q-office'].click();
t('事務所PC で表示を拡大して幅が狭くても pc の印', keys(p.ls)[0].endsWith('|hit|s30q-office-1-pc'), keys(p.ls));
const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const full = {}; for (let i = 0; i < 150; i++) full[today + '|hit|w' + i] = 1;
p = page('?start=care', 390, true, { su_help_q: JSON.stringify(full) });
p.els['fs-q-care'].click();
t('控えの組が多すぎて足せない時は「受け取りました」と出さず、押せる形のまま、受け取れなかった文を出す', !keys(p.ls).some((k) => /s30q-/.test(k)) && p.els['fs-q-care'].attrs['aria-disabled'] === 'false'
  && /受け取れませんでした/.test(p.els['fs-qm-care'].textContent) && !/受け取りました/.test(p.els['fs-qm-care'].textContent), p.els['fs-qm-care'].textContent);
p = page('?start=care', 390, true, { su_help_q: '{壊れた' });
p.els['fs-q-care'].click();
t('壊れた控えでも押した分は入る（空から数え直す）', keys(p.ls).length === 1 && keys(p.ls)[0].endsWith('|hit|s30q-care-1-phone') && /受け取りました/.test(p.els['fs-qm-care'].textContent), p.ls.su_help_q);
p = page('', 1440, false);
t('役割をまだ選んでいない時は押す所を出さない', ROLES.every((r) => p.els['fs-q-' + r].hidden === true));
const all = JS + read('help-stats.js');
t('控えの中身に氏名・端末の印・時刻を入れない（su_help_q の印と回数だけ・新しい鍵を作らない）', !/su_device_id|deviceId|displayName|userName/.test(JS) && (JS.match(/localStorage\.setItem\(/g) || []).length === 2);
t('innerHTML・console を使わない', !/innerHTML|console\./.test(all));

console.log('\n— D. 管理者の表（help-stats.js） —');
const ctxS = { window: {}, document: { readyState: 'complete', getElementById: () => null, addEventListener() {} } };
ctxS.window.HelpFindCalc = { topicById: (x) => (x === 'save' ? { label: '保存' } : null) };
ctxS.window.HelpStart = S;
vm.createContext(ctxS);
vm.runInContext(read('help-stats.js'), ctxS);
const v = ctxS.window.HelpStats.shape({ ok: true, days: 30, from: '2026-11-10', to: '2026-12-09', rows: [{ kind: 'hit', topic: 'save', n: 4 }, { kind: 'miss', topic: '-', n: 1 },
  { kind: 'hit', topic: 's30q-care-2-phone', n: 3 }, { kind: 'hit', topic: 's30q-office-1-pc', n: 7 }, { kind: 'hit', topic: 's30-care', n: 2 }] });
t('s30q- は探した回数・割合に混ぜない（見つかった4・見つからなかった1）', v && v.hitN === 4 && v.all === 5 && v.hits.length === 1, v && { hitN: v.hitN, hits: v.hits.length });
t('手順ごとの表（多い順）にする', v && v.stuck && v.stuck.map((x) => x.r + x.s + ':' + x.n).join(',') === 'office1:7,care2:3', v && v.stuck);
const ctxN = { window: {}, document: { readyState: 'complete', getElementById: () => null, addEventListener() {} } };
ctxN.window.HelpFindCalc = ctxS.window.HelpFindCalc;
vm.createContext(ctxN);
vm.runInContext(read('help-stats.js'), ctxN);
t('部品（help-start.js）が無い時は表を null にする（探した回数はそのまま）', (() => { const w = ctxN.window.HelpStats.shape({ ok: true, rows: [{ kind: 'hit', topic: 's30q-care-2-phone', n: 3 }] }); return w && w.stuck === null && w.hitN === 0; })());
const SC = read('shadow-check.html');
t('写しの見比べは help-start.js を help-stats.js の前に読む（同じ版）', SC.indexOf('<script src="help-start.js?v=2026-12-15">') > 0 && SC.indexOf('<script src="help-start.js?v=2026-12-15">') < SC.indexOf('<script src="help-stats.js?v=2026-12-15">'));
t('表を描く: 読めた時に renderStuck を呼ぶ・端末の内訳の列', /renderFirst\(v\);\s*renderStuck\(v\);/.test(read('help-stats.js')) && /'スマートフォン', 'タブレット', 'PC'/.test(read('help-stats.js')));

console.log('\n— E. 月の見直しの指示書 —');
const R = read('check/routine/monthly-help-stuck.md');
const GI = read('.gitignore');
t('公開の許可リストにある', /\n!\/check\/routine\/monthly-help-stuck\.md\n/.test(GI));
t('毎月1日に前の月の分を読む（10日ではない・2026-12-12 本人指示）', /毎月1日 8:50/.test(R) && !/毎月10日 8:40 に/.test(R));
/* 2026-12-15: かかった時間の区切りも数えるようにしたので、説明の括弧は「回数と時間の区切りだけ」になった */
t('頁の説明が「ここで分からなかった」と端末の種類を数えることを書く', /「ここで分からなかった」を押した回数を数えます（どの役割の何番目の手順か・スマートフォン／タブレット／PC のどれか・回数と時間の区切りだけ/.test(H));
t('上位3つを stuckTop（help-rewrite.mjs）で選び、印 s30q- を前の月の分だけ読む', /stuckTop/.test(R) && /check\/help-rewrite\.mjs --rows/.test(R) && /topic like 's30q-%'/.test(R) && /上位3つ/.test(R));
const sqls = R.match(/```sql[\s\S]*?```/g) || [];
t('流す SQL は SELECT だけ（書き換え・消す・権限の語なし）', sqls.length === 2 && sqls.every((q) => /^```sql\s*select/i.test(q) && !/\b(insert|update|delete|drop|alter|grant|create|truncate)\b/i.test(q.replace(/^```sql|```$/g, ''))));
t('PR は下書きだけで専用アカウント・取り込みは代表者・0件の月は「0件」の1行だけ', /gh pr create[^\n]*--draft/.test(R) && /\*\*取り込みはしない\*\*/.test(R) && /care-tools-bot\.token/.test(R) && /中身は `0件` の1行だけ/.test(R) && /読めなかった月を「0件」と書かない/.test(R));

t('どの塊も作業場所を決め直して確かめ、使い捨てのファイルは絶対の場所（../ を使わない・反証レビュー 2026-12-12）', !/\.\.\/help-stuck/.test(R) &&
  (R.match(/\[ "\$\(git rev-parse --show-toplevel\)" = "\$WT" \]/g) || []).length >= 4 && (R.match(/^ *M=<M>; WT=\/Users\/Takeshi\/Claude\/Repos\/care-tools-wt-help-stuck-\$M; OUT=/mg) || []).length >= 4);
t('push は専用トークンだけ（git push origin と打たない・gh api user も専用トークンで確かめる）', /git -c credential\.helper= push/.test(R) && /GH_TOKEN="\$\(cat "\$TOK_FILE"\)" gh api user/.test(R) && /\*\*`git push origin` とは打たない\*\*/.test(R));
t('下書き（PR の本文）を入居者の氏名の指紋で照らし、当たった・照らせない時は止める', /resident_fp\.py "\$OUT-draft\.md"/.test(R) && /`fp=2`/.test(R) && /`fp=3`/.test(R));
t('コミットが残る手元のブランチは消さない', /rev-list --count origin\/main\.\.HEAD/.test(R));

console.log('\n結果: 成功 ' + ok + ' / 失敗 ' + ng);
process.exit(ng ? 1 : 0);
