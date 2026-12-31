/* 介護報酬の改定の予定の表（kaitei-plan.js）と、メニューの「週間計画」のタイルの札（su-kaitei-badge.js・本人指示 2026-12-31）の試験
   実行: node check/unit/kaitei_plan_test.js
   守ること: 札は事務所の端末で管理者としてログインしている時だけ・公開の表を今日の日付で数えるだけ（口を呼ばない・端末に残さない）。
     表には日付・段階・一次資料の記号だけを置き、元の表（check/kaitei/kaitei-r9.md）とずれない。単位数・率・金額を書かない。
   時計はどの試験でも固定する（実際の日付が進んでも結果が変わらないように）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const K = require(path.join(ROOT, 'kaitei-plan.js'));
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '\n      ' + JSON.stringify(info).slice(0, 400) : '')); } }
const eq = (name, got, want) => t(name, JSON.stringify(got) === JSON.stringify(want), { got, want });
const tick = (n) => new Promise((r) => { let i = n || 6; const go = () => (--i <= 0 ? r() : setImmediate(go)); setImmediate(go); });

/* 数え方の試験に使う架空の表（出荷する表の中身が変わっても、ここは変わらない） */
const it = (from, done) => ({ id: from, title: '架空', from, done: !!done });
const TWO = [it('2027-06-01'), it('2027-04-01'), it('2027-04-01')];

(async () => {
  say('■ 数え方（summary）');
  eq('前の日: いちばん近い日まで1日・同じ日の項目もそれぞれ未対応に数える', K.summary('2027-03-31', TWO), { next: { from: '2027-04-01', days: 1 }, passed: 0, open: 3 });
  eq('当日: 0日・過ぎた事にしない', K.summary('2027-04-01', TWO), { next: { from: '2027-04-01', days: 0 }, passed: 0, open: 3 });
  eq('次の日: 過ぎた2件を数え、次の日へ進む', K.summary('2027-04-02', TWO), { next: { from: '2027-06-01', days: 60 }, passed: 2, open: 3 });
  eq('全部の日を過ぎた: 次は無い', K.summary('2027-06-02', TWO), { next: null, passed: 3, open: 3 });
  eq('対応の済んだ項目は、近い日にも過ぎた数にも入れない', K.summary('2027-04-02', [it('2027-04-01', true), it('2027-06-01')]), { next: { from: '2027-06-01', days: 60 }, passed: 0, open: 1 });
  eq('全部済んだ', K.summary('2027-04-02', [it('2027-04-01', true), it('2027-06-01', true)]), { next: null, passed: 0, open: 0 });
  eq('うるう日をまたぐ日数（2028年は2日・2027年は1日）', [K.summary('2028-02-28', [it('2028-03-01')]).next.days, K.summary('2027-02-28', [it('2027-03-01')]).next.days], [2, 1]);
  eq('今日がうるう日でも数える', K.summary('2028-02-29', [it('2028-03-01')]).next.days, 1);
  for (const [name, d] of [['空', ''], ['無し', undefined], ['斜線', '2027/04/01'], ['0なし', '2027-4-1'], ['時刻つき', '2027-04-01T00:00'], ['暦に無い日', '2027-02-29'], ['13月', '2027-13-01'], ['数', 20270401]])
    t('今日の形が違う（' + name + '）時は null', K.summary(d, TWO) === null);
  for (const [name, l] of [['表でない', null], ['項目が空', [null]], ['日が暦に無い', [it('2027-02-30')]], ['日が無い', [{ done: false }]], ['済んだかの印が無い', [{ from: '2027-04-01' }]]])
    t('表が崩れている（' + name + '）時は null', K.summary('2027-01-01', l) === null);

  say('■ 札の文（badgeText）');
  const txt = (d, l) => K.badgeText(K.summary(d, l));
  eq('先の日', txt('2027-03-31', TWO), '改定まであと1日（2027/4/1）・未対応3件');
  eq('当日', txt('2027-04-01', TWO), '改定は今日から（2027/4/1）・未対応3件');
  eq('日を過ぎた項目が残る間', txt('2027-04-02', TWO), '改定の日を過ぎました・未対応3件');
  eq('2けたの月日', txt('2027-12-01', [it('2027-12-10')]), '改定まであと9日（2027/12/10）・未対応1件');
  eq('全部済んだ・読めない時は出さない', [txt('2027-04-02', [it('2027-04-01', true)]), txt('', TWO), K.badgeText(null), K.badgeText(undefined)], ['', '', '', '']);

  say('■ 出荷する表');
  const DOC = read('check/kaitei/kaitei-r9.md'), I = K.ITEMS;
  const rowsOf = (head) => { const i = DOC.indexOf('\n' + head), rest = DOC.slice(i + 1 + head.length), j = rest.search(/\n#{2,3} /); return i < 0 ? [] : (j < 0 ? rest : rest.slice(0, j)).split('\n').filter((l) => /^\|/.test(l)).slice(2); };
  t('7項目・印が重ならない・題がある', I.length === 7 && new Set(I.map((x) => x.id)).size === 7 && I.every((x) => x.id && x.title), I.map((x) => x.id));
  t('段階・要る物が決まった語', I.every((x) => ['確定', '政府決定・告示前', '審議報告', '予定'].includes(x.stage) && ['値', '数え方', '様式・要件', 'アプリの外'].includes(x.need)), I.map((x) => [x.stage, x.need]));
  const ids = rowsOf('### 資料').map((r) => r.split('|')[1].trim());
  t('資料の記号が、元の表の資料の表に全部ある', ids.length >= 5 && I.every((x) => Array.isArray(x.src) && x.src.length > 0 && x.src.every((s) => ids.includes(s))), [ids, I.map((x) => x.src)]);
  const months = rowsOf('### 切り替わる日').map((r) => (/^\| (\d{4}-\d{2})/.exec(r) || [])[1]);
  t('日の年月が、元の表の「切り替わる日」に全部ある', months.length >= 3 && I.every((x) => months.includes(x.from.slice(0, 7))), [months, I.map((x) => x.from)]);
  /* 日数は、元の表に人が書いた「今日（年月日）から」の日数と突き合わせる（この部品と別に数えた値） */
  const base = (/今日（(\d{4}-\d{2}-\d{2})）から/.exec(DOC) || [])[1];
  const pairs = rowsOf('### 切り替わる日').map((r) => [(/^\| (\d{4}-\d{2})/.exec(r) || [])[1], +(/(\d+)日 \|/.exec(r) || [])[1]]).filter((p) => p[1])
    .map(([ym, want]) => { const x = I.find((y) => y.from.slice(0, 7) === ym); const s = x && K.summary(base, [Object.assign({}, x, { done: false })]); return [ym, want, x && (s && s.next ? s.next.days : null)]; }).filter((p) => p[2] !== undefined);
  t('改定までの日数が、元の表に書いてある日数と同じ', pairs.length >= 3 && pairs.every((p) => p[1] === p[2]), [base, pairs]);
  t('全部の項目の日が暦にあり、済んだかの印がある（数えられる）', K.summary('2026-12-31') !== null);
  const VAL = /[0-9０-９][0-9０-９,，.．]*\s*(単位|[%％]|パーセント|万?円)/;
  t('数字の見張りが、単位数・率・金額の見本を見つける（空振りしない）', ['1,234単位', '27.0%', '２.５％', '7,000円', '240万円', '10 単位'].every((x) => VAL.test(x)) && !VAL.test('2027-06-01・令和9年6月等・2割負担'));
  t('表の部品に、単位数・率・金額の数字が無い', !VAL.test(read('kaitei-plan.js')), (VAL.exec(read('kaitei-plan.js')) || [])[0]);

  say('■ メニューの札');
  function harness(o) {
    o = o || {};
    const calls = [], sets = [], store = Object.assign({}, o.store);
    class Clock extends Date { constructor(...a) { if (a.length) super(...a); else super(...(o.now || [2026, 11, 31, 0, 5])); } }   /* 端末の時計（その土地の年月日・時分） */
    const ctx = {
      setTimeout: () => 0, Promise, Date: Clock,
      localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k) => { sets.push(k); }, removeItem: (k) => { sets.push(k); } },
      document: { readyState: 'complete', createElement: () => ({ className: '', textContent: '' }), addEventListener() {} },
      addEventListener() {},
      fetch: () => { calls.push('fetch'); return Promise.reject(new Error('x')); }
    };
    ctx.window = ctx;
    ctx.SUMenu = { hasLogin: () => o.login !== false, loadAuth: () => Promise.resolve() };
    ctx.SUAuth = { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: o.status || 'ok', role: o.role || 'admin' }), client: () => ({ rpc: (n) => { calls.push(n); return Promise.resolve({ data: null }); } }) };
    const mk = (href) => { const a = { href, kids: [], getAttribute: (k) => (k === 'href' ? href : null), appendChild(c) { c.parentNode = a; a.kids.push(c); }, removeChild(c) { a.kids = a.kids.filter((k) => k !== c); } }; return a; };
    const tiles = [mk('care-schedule.html'), mk('work-schedule.html')];
    const root = { querySelectorAll: (sel) => (sel === 'a.tile' ? tiles : sel === 'a.tile .kaiteidue' ? [].concat(...tiles.map((a) => a.kids.filter((k) => k.className.split(' ').includes('kaiteidue')))) : []) };
    vm.createContext(ctx);
    if (o.plan !== false) vm.runInContext(read('kaitei-plan.js'), ctx);
    if (o.items) ctx.KaiteiPlan.ITEMS.splice(0, 99, ...o.items);
    if (o.tb !== false) vm.runInContext(read('su-tile-badge.js'), ctx);
    vm.runInContext(read('su-kaitei-badge.js'), ctx);
    return { ctx, calls, sets, root, on: () => tiles[0].kids.map((k) => [k.className, k.textContent]), other: () => tiles[1].kids.length };
  }
  {
    const h = harness({ items: TWO }); h.ctx.SUKaiteiBadge.start(h.root); await tick();
    eq('管理者: 週間計画のタイルに、端末の暦の今日で数えた札が付く（.due は付けない）', h.on(), [['kaiteidue', '改定まであと91日（2027/4/1）・未対応3件']]);
    h.ctx.SUKaiteiBadge.apply(h.root); h.ctx.SUKaiteiBadge.apply(h.root);
    t('付け直しても札は1つ・ほかのタイルに付けない・口も通信も呼ばない・端末に書かない', h.on().length === 1 && h.other() === 0 && h.calls.length === 0 && h.sets.length === 0, [h.on(), h.calls, h.sets]);
  }
  {
    const h = harness({ items: TWO, now: [2027, 2, 31, 23, 55] }); h.ctx.SUKaiteiBadge.start(h.root); await tick();
    eq('日付の変わる直前（23:55）も、端末の暦の日で数える', h.on().map((x) => x[1]), ['改定まであと1日（2027/4/1）・未対応3件']);
  }
  for (const [name, o] of [['事務所のアカウント', { role: 'office' }], ['現場のアカウント', { role: 'field' }], ['管理者でも現場の端末', { store: { su_device_role: 'field' } }], ['ログインしていない端末', { login: false }],
    ['2段階認証の途中', { status: 'mfa_verify' }], ['全部対応が済んだ時', { items: [it('2027-04-01', true)] }], ['表が崩れた時', { items: [it('2027-02-30')] }], ['表の部品が読めない時', { plan: false }]]) {
    const h = harness(Object.assign({ items: o.plan === false ? undefined : TWO }, o)); h.ctx.SUKaiteiBadge.start(h.root); await tick();
    t(name + 'は札を出さない', h.on().length === 0, h.on());
  }
  t('共通の作りが読めない時は札の部品を作らない（例外を外に出さない）', !harness({ tb: false }).ctx.SUKaiteiBadge);

  say('■ 置き方');
  const IX = read('index.html');
  for (const f of ['kaitei-plan.js', 'su-kaitei-badge.js']) {
    const v = (new RegExp('<script src="' + f.replace('.', '\\.') + '\\?v=([^"]+)"').exec(IX) || [])[1];
    t(f + ': メニューが読み、先読みの版もそろい、公開の許可がある', !!v && IX.includes('<link rel="preload" as="script" href="' + f + '?v=' + v + '">') && read('.gitignore').split('\n').includes('!/' + f), v);
  }
  t('共通の作り → 表 → 札 の順に読む', IX.indexOf('<script src="su-tile-badge.js') < IX.indexOf('<script src="kaitei-plan.js') && IX.indexOf('<script src="kaitei-plan.js') < IX.indexOf('<script src="su-kaitei-badge.js'));
  t('始める所と、組み立て直した時の付け直しをつなぐ', /SUKaiteiBadge\.start\(main\)/.test(IX) && /function foApply\(\) \{[\s\S]{0,2000}SUKaiteiBadge\.apply\(main\)/.test(IX));
  const css = (c) => (IX.match(new RegExp('^\\s*\\.tile \\.' + c + ' \\{[^}]*\\}', 'gm')) || []).map((x) => x.replace(c, ''));
  t('見た目は認定の申請の札と同じ（明るい・大きい字・暗い の3か所）', css('kaiteidue').length === 3 && JSON.stringify(css('kaiteidue')) === JSON.stringify(css('certdue')), [css('kaiteidue'), css('certdue')]);

  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('例外: ' + (e && e.stack)); process.exit(1); });
