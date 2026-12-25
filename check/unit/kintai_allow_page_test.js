/* 勤怠の手当の自動の数え（kintai-allow.js）の画面への組み込み（kintai.js・kintai.html）の試験（2026-12-08 新設・本人指示「カスタム項目で手当を付与」）
   実行: node check/unit/kintai_allow_page_test.js
   守りたいこと:
     1. kintai.html が kintai-allow.js を kintai-extras.js の後・kintai.js の前に読む（先読みの指示にも同じ版）
     2. タブ「手当」は部品がある時だけ足す（TABS の並びそのものは変えず、部品がある時だけ後ろに足す＝端末に残したタブの読み戻しもこの一覧で確かめる）
     3. 締める直前に補助項目を読み直して手当を数え、控えに固める（stamp）。読めない時は締めない。部品が無い時は今までどおりの控え
     4. 「早遅手当なし」の印（hayaoso_off）は手で入れる補助項目・個人の月の一覧と合計・補助項目の CSV の列に出さない
     5. 設定の保存: 手当の欄を触った時だけ鍵を送り、そのとき「早遅手当なし」の印を補助項目の定義に足す・設定の大きさを確かめる
   ★架空データだけ（職員は sA… の番号）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const C = require(path.join(ROOT, 'kintai-calc.js'));
const EX = require(path.join(ROOT, 'kintai-extras.js'));
const AL = require(path.join(ROOT, 'kintai-allow.js'));
const H = require(path.join(ROOT, 'kintai-holiday.js'));
const Sym = require(path.join(ROOT, 'shift-symbols.js'));
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e) : '')); } }
const K = read('kintai.js'), HT = read('kintai.html');
const fnSrc = (name) => { const i = K.indexOf('  function ' + name + '('); if (i < 0) return ''; const j = K.indexOf('\n  }\n', i); return K.slice(i, j + 4); };
const between = (a, b) => { const i = K.indexOf(a), j = K.indexOf(b, i + 1); return i >= 0 && j > i ? K.slice(i, j) : ''; };

console.log('\n— 1. 読み込み —');
{
  const iX = HT.indexOf('<script src="kintai-extras.js?v='), iA = HT.indexOf('<script src="kintai-allow.js?v='), iK = HT.indexOf('<script src="kintai.js?v=');
  t('kintai-allow.js を kintai-extras.js の後・kintai.js の前に ?v= つきで読む', iX > 0 && iA > iX && iA < iK && /<script src="kintai-allow\.js\?v=\d{4}-\d{2}-\d{2}(\.\d+)?"><\/script>/.test(HT), [iX, iA, iK]);
  const v = (HT.match(/<script src="kintai-allow\.js\?v=([^"]+)"/) || [])[1];
  t('先読みの指示にも同じ版で並べる', !!v && HT.indexOf('<link rel="preload" as="script" href="kintai-allow.js?v=' + v + '">') > 0 && HT.indexOf('href="kintai-allow.js?v=') < HT.indexOf('href="kintai.js?v='));
}

console.log('\n— 2. タブ —');
t('部品がある時だけ TABS の後ろに allow を足す（並びの決まりの文は変えない）', /var AL = window\.KintaiAllow \|\| null;\n\s*if \(AL\) TABS\.push\('allow'\);/.test(K) && !/var TABS = \[[^\]]*'allow'/.test(K));
t('タブのボタンは部品がある時だけ足し、描く表に allow がある', /function alSyncTab\(\) \{\s*if \(!AL\) return;/.test(K) && /allow: function \(\) \{ return paintAllow\(\); \}/.test(K) && /function paintAllow\(\) \{\s*if \(!AL\) return '';/.test(K));
t('補助項目を読み終えたら手当のタブも描き直す', /if \(tab === 'person' \|\| tab === 'allow' \|\| \(tab === 'settings' && !settingsDirty\(\)\)\) paint\(\);/.test(K));
t('読めない時の帯の文', K.indexOf('補助項目を読めないため、早遅手当なしの日と移動距離はまだ数えていません') > 0);
t('CSV（手当）のボタンと書き出しは今の形（UTF-8 の BOM 付き・従業員コードの無い人は出さずに知らせる）', /data-act="al-csv">CSV（手当）<\/button>/.test(K) && /else if \(a === 'al-csv'\) alCsv\(\);/.test(K) && /new Blob\(\['(\ufeff|\\ufeff)' \+ lines\.join/.test(fnSrc('alCsv')) && /従業員コードが無い職員/.test(fnSrc('alCsv')));

console.log('\n— 3. 締め —');
{
  const goFn = between('function lockGo(', 'function unlockMonth(');
  const iS = goFn.indexOf('alLockSnap(my, ym, rawCfg())'), iL = goFn.indexOf("rpc('kintai_month_lock', { p_ym: ym, p_snapshot: snap })");
  t('締める直前（数字の確かめの後）に手当を数えて固めた控えを送る', iS > goFn.indexOf('sameFigures(shown, now)') && iL > iS, [iS, iL]);
  t('控えが作れない時は締めずに知らせる', /if \(!snap\) \{ busy = false; restore\(\); alert\('締めませんでした。/.test(goFn) && goFn.indexOf('if (!snap)') < iL);
  t('alLockSnap は補助項目をその場で読み直し（kintai_extras_get）、stamp で控えに固める', /rpc\('kintai_extras_get', \{ p_ym: atYm \}\)/.test(fnSrc('alLockSnap')) && /AL\.stamp\(snap, AL\.monthAllow\(mo, cfg, rows\)\)/.test(fnSrc('alLockSnap')));

  /* 本物の計算の部品で alLockSnap を動かす */
  const YM = '2026-12';
  const STAFF = [{ id: 'sA01', name: '架空 一', mainDivision: '施設', empCode: '9101', active: true }];
  const KST = [{ staff_id: 'sA01', name: '架空 一', office: 'facility', emp_code: '9101', employment: 'regular' }];
  const sched = C.buildSchedule({ ym: YM, plan: { cells: { sA01: { 1: '早', 2: '早' } } }, nextPlan: {}, staff: STAFF, symbols: Sym.DEFAULT_SYMBOLS, settings: { breakThresholdH: 6, breakH: 1, nightBreakH: 2 } }).rows;
  const at = (d, hm) => new Date(C.jstMs(d, +hm.split(':')[0] * 60 + +hm.split(':')[1])).toISOString();
  const pun = [['2026-12-01', '7:00', '16:00'], ['2026-12-02', '7:00', '16:00']].flatMap((x, i) => [{ id: 'p' + i + 'a', staff_id: 'sA01', kind: 'in', at: at(x[0], x[1]), source: 'tablet', created_at: at(x[0], x[1]) }, { id: 'p' + i + 'b', staff_id: 'sA01', kind: 'out', at: at(x[0], x[2]), source: 'tablet', created_at: at(x[0], x[2]) }]);
  const month = C.computeMonth({ ym: YM, staff: KST, schedule: sched, punches: pun, days: [], config: {}, now: Date.parse('2027-01-10T12:00:00+09:00') });
  const mk = (opt) => new Function('C', 'AL', 'EX', 'month', 'RPC', 'NOTES', `
    var gen = 5, ym = '${YM}', exNoDb = ${opt.noDb ? 'true' : 'false'};
    function rpc(n, a) { return RPC(n, a); } function okOr(r) { if (r && r.ok === true) return r; var e = new Error('ng'); e.kintai = r && r.error; throw e; }
    function noDb(e) { return !!e && e.code === 'PGRST202'; } function isNetErr() { return false; } function isDenied() { return false; } function note(w) { NOTES.push(w); }
    ${fnSrc('alLockSnap')}
    return alLockSnap;`)(C, opt.noAl ? null : AL, EX, month, opt.rpc, opt.notes || []);
  const cfg = { allowItems: [{ code: 'hayaoso', rate: 300, active: true }] };
  (async () => {
    const rows = [{ id: 'x1', staff_id: 'sA01', date: '2026-12-01', code: 'hayaoso_off', qty: 1 }, { id: 'x2', staff_id: 'sA01', date: '2026-12-02', code: 'dist', qty: 3.5 }];
    const s1 = await mk({ rpc: () => Promise.resolve({ ok: true, rows }) })(5, YM, cfg);
    const r1 = s1 && s1.rows && s1.rows[0];
    t('読めた補助項目で数えて固める（早遅手当なしの日は数えない＝早番2日で1回・移動距離 3.5km）', !!r1 && !!r1.allow && r1.allow.items.hayaoso.qty === 1 && r1.allow.distKm === 3.5 && JSON.stringify(r1.allow.offDates) === '["2026-12-01"]' && !!s1.allowCfg, r1 && r1.allow);
    t('固めた控えの元の数（勤怠の集計）は今までの控えと同じ', !!r1 && JSON.stringify(Object.assign({}, r1, { allow: undefined })) === JSON.stringify(Object.assign({}, C.snapshotOf(month).rows[0], { allow: undefined })));
    const s2 = await mk({ rpc: () => Promise.reject(new Error('net')) })(5, YM, cfg);
    t('補助項目を読めない時は null（締めない）', s2 === null);
    const s3 = await mk({ rpc: () => Promise.resolve({ ok: true, rows }) })(4, YM, cfg);
    t('出した後に世代が変わった答えは捨てる（null）', s3 === null);
    let called = 0;
    const s4 = await mk({ noAl: true, rpc: () => { called++; return Promise.resolve({ ok: true, rows }); } })(5, YM, cfg);
    t('部品が無い時は今までどおりの控え（手当なし・読み直さない）', !!s4 && !s4.allowCfg && !s4.rows[0].allow && called === 0);
    called = 0;
    const s5 = await mk({ noDb: true, rpc: () => { called++; return Promise.reject({ code: 'PGRST202', message: 'none' }); } })(5, YM, cfg);
    t('控えの「関数が無い」を信じず読み直し、補助項目を決めていない設定で関数が無いと答えたら補助項目なしで数えて固める', !!s5 && !!s5.rows[0].allow && s5.rows[0].allow.items.hayaoso.qty === 2 && called === 1);
    const s6 = await mk({ rpc: () => Promise.reject({ code: 'PGRST202', message: 'none' }) })(5, YM, Object.assign({ extraItems: EX.EXTRA_ITEMS_DEFAULT }, cfg));
    t('補助項目を決めてある設定で関数が無いと答えた時は締めない（null・仮置き）', s6 === null);
    /* 反証レビュー 2026-12-09（M1）: 手当の単価と対象を一度も保存していない（allowItems の鍵が無い）時は控えの allowCfg に unsaved の印 */
    const s7 = await mk({ rpc: () => Promise.resolve({ ok: true, rows: [] }) })(5, YM, { foo: 1 });
    t('手当の設定を保存していない時は控えの allowCfg に unsaved:true（数えは初めの案のまま）', !!s7 && s7.allowCfg.unsaved === true && !!s7.rows[0].allow && s7.rows[0].allow.items.hayaoso.qty === 2, s7 && s7.allowCfg);
    t('保存してある時（allowItems の鍵がある）は unsaved を付けない', !!s1 && !('unsaved' in s1.allowCfg));
    const person0 = month.people[0];
    t('unsaved の印があっても控えの確かめ（sameAsSnapshot）は同じと答え、readRow も読める', AL.sameAsSnapshot(s7.rows[0], person0, s7.allowCfg) === true && !!AL.readRow(s7.rows[0]) && AL.cleanConfig(s7.allowCfg).items.length === 8);
    t('控えの unsaved を入れた後に設定へ書き戻す形（toConfig(cleanConfig)）には unsaved が入らない', !('unsaved' in AL.toConfig(AL.cleanConfig(s7.allowCfg))));
    /* L3: 月を変えて控えが作れなかった時は「読めなかった」と言わず、月分が変わった文 */
    {
      const goFn2 = between('function lockGo(', 'function unlockMonth(');
      const iY = goFn2.indexOf("if (atYm !== ym) { restore(); toast('月分が変わったため締めませんでした'); return; }"), iN = goFn2.indexOf('if (!snap)');
      t('lockGo: 押した時の月分を控え（atYm = ym）、月を変えた時は「月分が変わったため締めませんでした」（読めなかった文の前で分ける）', /my = \+\+gen, atYm = ym;/.test(goFn2) && iY > 0 && iY < iN, [iY, iN]);
    }

    console.log('\n— 4. 早遅手当なしの印を手入力に出さない —');
    const xs = new Function('EX', 'CFG', `function rawCfg() { return CFG; } ${fnSrc('exManual')} ${fnSrc('exActive')} return exActive;`);
    const cfgX = { extraItems: EX.EXTRA_ITEMS_DEFAULT.concat([AL.OFF_ITEM]) };
    const act = xs(EX, cfgX)();
    t('手で入れる項目（exActive）に hayaoso_off を出さない（ほかの使う項目は出す）', act.length === EX.EXTRA_ITEMS_DEFAULT.length && !act.some((x) => x.code === 'hayaoso_off'), act.map((x) => x.code));
    t('補助項目の CSV の列から外す（csvItems の後に exManual）', /var items = EX\.csvItems\(exItems\(\) \|\| \[\], exSt\.rows\);\n\s*items = items\.filter\(exManual\);/.test(K));
    t('個人の月の補助項目の一覧・合計・日の札から外す', /rs = exRowsOf\(sid, null\)\.filter\(exManual\)/.test(K) && /EX\.csvItems\(items, rs\)\.filter\(exManual\)/.test(K) && /var rs = exRowsOf\(sid, date\)\.filter\(exManual\);/.test(K));
    t('日の行の「早遅手当」の✔︎は画面だけ（no-print）・締めた月分は押せない・タイムカードの並びと今までの表の両方に出す', /class="no-print" style="white-space:nowrap"><input type="checkbox" data-al-day="1"/.test(fnSrc('alDayChk')) && /isLocked\(\) \? ' disabled' : ''/.test(fnSrc('alDayChk')) && /exBtn: function \(date\) \{ return exDayBtn\(p\.staff\.staff_id, date\) \+ alDayChk\(p\.staff\.staff_id, date\); \}/.test(K) && /exDayBtn\(p\.staff\.staff_id, d\.date\) \+ alDayChk\(p\.staff\.staff_id, d\.date\)/.test(K));
    t('外す＝kintai_extra_put（hayaoso_off・1）・付ける＝その日の印を kintai_extra_void・断り badcode は設定の保存へ案内', /p_code: 'hayaoso_off', p_qty: 1/.test(fnSrc('alDayToggle')) && /rpc\('kintai_extra_void', \{ p_id: cur\[0\]\.id/.test(fnSrc('alDayToggle')) && /設定のタブの『手当の単価と対象』を一度保存してください/.test(fnSrc('alDayToggle')));

    /* L2: 早遅手当の✔︎で送るまでもない時・送って失敗した時は、補助項目を読み直して描き直す */
    {
      const tg = (o) => new Function('ST', `
        var busy = false, view = 'app', printAll = false, month = {}, tab = 'person', exSt = ST.exSt, editsCache = null;
        function isLocked() { return false; } function exReady() { return true; } function md(d) { return d; } function nameOf(s) { return s; } function exMsg() { return 'しっぱい'; } function note() {}
        function isNetErr() { return false; } function toast(m) { ST.toasts.push(m); } function paint() { ST.paints++; }
        function loadExtras() { ST.loads++; return Promise.resolve(); }
        function okOr(r) { if (r && r.ok === true) return r; var e = new Error('ng'); e.kintai = r && r.error; throw e; }
        function rpc(n, a) { ST.rpcs.push(n); return ST.rpc(n, a); }
        ${fnSrc('alDayToggle')}
        ${fnSrc('alDayReload')}
        return alDayToggle;`)(o);
      const el = (checked) => { const m = { 'data-sid': 'sA01', 'data-date': '2026-12-01' }; return { checked, disabled: false, getAttribute: (k) => m[k] }; };
      const wait = () => new Promise((r) => setTimeout(r, 0));
      const st1 = { exSt: { rows: [] }, toasts: [], paints: 0, loads: 0, rpcs: [], rpc: () => Promise.resolve({ ok: true }) };
      tg(st1)(el(true)); await wait();
      t('もう付いている（印が無い）のに付ける時は何も送らず、読み直して描き直す', st1.rpcs.length === 0 && st1.loads === 1 && st1.paints === 1, st1);
      const st2 = { exSt: { rows: [{ id: 'o1', staff_id: 'sA01', date: '2026-12-01', code: 'hayaoso_off' }] }, toasts: [], paints: 0, loads: 0, rpcs: [], rpc: () => Promise.resolve({ ok: true }) };
      tg(st2)(el(false)); await wait();
      t('もう外れている（印がある）のに外す時も何も送らず、読み直して描き直す', st2.rpcs.length === 0 && st2.loads === 1 && st2.paints === 1, st2);
      const st3 = { exSt: { rows: [] }, toasts: [], paints: 0, loads: 0, rpcs: [], rpc: () => Promise.resolve({ ok: false, error: 'locked' }) };
      const e3 = el(false); tg(st3)(e3); await wait(); await wait();
      t('送って失敗した時は ✔︎ を戻し、知らせて、読み直して描き直す', st3.rpcs.join() === 'kintai_extra_put' && e3.checked === true && st3.toasts.length === 1 && st3.loads === 1 && st3.paints === 1, st3);
      const st4 = { exSt: { rows: [] }, toasts: [], paints: 0, loads: 0, rpcs: [], rpc: () => Promise.resolve({ ok: true }) };
      tg(st4)(el(false)); await wait(); await wait();
      t('送れた時は今までどおり読み直す（loadExtras）', st4.rpcs.join() === 'kintai_extra_put' && st4.loads === 1 && /早遅手当を付けません/.test(st4.toasts[0]), st4);
    }
    /* L1: 補助項目の設定の表に hayaoso_off の行を出さず、保存する extraItems には使う形のまま残す */
    {
      const OFFX = Object.assign({}, AL.OFF_ITEM, { active: false });
      const rows = (list) => { const d = {}; list.forEach((it, i) => { d['ex-s-code-' + i] = { value: it.code, readOnly: true }; d['ex-s-name-' + i] = { value: it.name }; d['ex-s-kind-' + i] = { value: it.kind };
        d['ex-s-unit-' + i] = { value: it.unit || '' }; d['ex-s-dec-' + i] = { value: String(it.decimals || 0) }; d['ex-s-act-' + i] = { checked: it.active !== false }; }); d['ex-s-rows'] = {}; return d; };
      const mkX = (saved, shown) => new Function('EX', 'CFG', 'DOM', 'AL', `
        var exTouched = true, exSt = { rows: [] }, exNoDb = false;
        function $(id) { return DOM[id] || null; } function rawCfg() { return CFG; } function isAdmin() { return true; }
        function exSetRow(i, it, saved) { return '<tr data-code="' + it.code + '"></tr>'; }
        ${fnSrc('exOn')} ${fnSrc('exItems')} ${fnSrc('exManual')}
        var EX_BAD = { code: 'c', dup: 'd', name: 'n', kind: 'k', unit: 'u', decimals: 'x', active: 'a', max: EX.MAX_ITEMS + '個まで', shape: 's' };
        ${fnSrc('exSetHtml')}
        ${fnSrc('readExSet')}
        return { exSetHtml: exSetHtml, readExSet: readExSet };`)(EX, { extraItems: saved }, rows(shown), AL);
      const saved = EX.EXTRA_ITEMS_DEFAULT.concat([OFFX]);
      const X = mkX(saved, EX.EXTRA_ITEMS_DEFAULT);
      const html = X.exSetHtml();
      t('補助項目の設定の表に hayaoso_off の行を出さない（ほかの項目は出す）', !/data-code="hayaoso_off"/.test(html) && EX.EXTRA_ITEMS_DEFAULT.every((x) => html.indexOf('data-code="' + x.code + '"') > 0), html.length);
      const rx = mkX(saved, EX.EXTRA_ITEMS_DEFAULT).readExSet();   /* exSetHtml は描き直しで「触っていない」に戻すので、欄を触った後の読みは別に作る */
      const off = rx && rx.items.find((x) => x.code === 'hayaoso_off');
      t('保存する extraItems には hayaoso_off を active:true で残す（止めてあった印も使う形に戻す・「見つかりません」で止めない）', !!rx && rx.bad.length === 0 && !!off && off.active === true && rx.items.length === saved.length, rx);
      const X2 = mkX(EX.EXTRA_ITEMS_DEFAULT, EX.EXTRA_ITEMS_DEFAULT);
      const rx2 = X2.readExSet();
      t('印をまだ保存していない時は足さない（手当の設定の保存が足す）', !!rx2 && rx2.bad.length === 0 && !rx2.items.some((x) => x.code === 'hayaoso_off'));
      /* 再審査 2026-12-09: 新しい行に手で hayaoso_off を入れても通さない（止めた形で保存されて✔︎が効かなくなるのを防ぐ） */
      const shown3 = EX.EXTRA_ITEMS_DEFAULT.concat([Object.assign({}, OFFX, { kind: 'number', unit: '回' })]);
      const d3 = rows(shown3); d3['ex-s-code-' + EX.EXTRA_ITEMS_DEFAULT.length].readOnly = false;
      const rx3 = new Function('EX', 'CFG', 'DOM', 'AL', `
        var exTouched = true, exSt = { rows: [] }, exNoDb = false;
        function $(id) { return DOM[id] || null; } function rawCfg() { return CFG; } function isAdmin() { return true; }
        ${fnSrc('exOn')} ${fnSrc('exItems')} ${fnSrc('exManual')}
        var EX_BAD = { code: 'c', dup: 'd', name: 'n', kind: 'k', unit: 'u', decimals: 'x', active: 'a', max: EX.MAX_ITEMS + '個まで', shape: 's' };
        ${fnSrc('readExSet')}
        return readExSet();`)(EX, { extraItems: saved }, d3, AL);
      t('新しい行に手で hayaoso_off を入れると止める（保存済みの使う形は残す）', !!rx3 && rx3.bad.some((b) => /hayaoso_off/.test(b)), rx3 && rx3.bad);
      t('行を足す上限は表に出さない「早遅手当なし」も数える', /var hid = \(exItems\(\) \|\| \[\]\)\.filter\(function \(x\) \{ return x && !exManual\(x\); \}\)\.length;/.test(fnSrc('exAddRow')) && /if \(i \+ hid >= EX\.MAX_ITEMS\)/.test(fnSrc('exAddRow')));
    }

    console.log('\n— 5. 設定の保存 —');
    const put = (vals, exs, cur, ex, sb, fs) => new Function('AL', 'EX', 'CUR', 'VALS', 'window', 'SB', 'FS', `
      function rawCfg() { return CUR; } function readAlSet() { return VALS; } function sbRead() { return SB || null; } function ofRead() { return null; } function fsRead() { return FS || null; }
      ${fnSrc('alPutInto')}
      var out = JSON.parse(JSON.stringify(CUR)); var msg = alPutInto(out, ${exs ? 'JSON.parse(' + JSON.stringify(JSON.stringify(exs)) + ')' : 'null'}, false); return { msg: msg, out: out };`)(AL, ex === undefined ? EX : ex, cur, vals, { KintaiHoliday: H }, sb, fs);
    const v0 = { vals: AL.toConfig(AL.cleanConfig({})), bad: [] };
    const p0 = put(null, null, { foo: 1 });
    t('触っていない時は何も足さない（今の設定のまま）', p0.msg === '' && JSON.stringify(p0.out) === '{"foo":1}');
    const pb = put(null, null, { foo: 1 }, undefined, { val: { s01: 120 }, bad: [] });
    t('休憩の欄だけを直した保存は staffBreak だけを足し、手当の鍵（allowItems・extraItems）を決めない', pb.msg === '' && JSON.stringify(pb.out) === '{"foo":1,"staffBreak":{"s01":120}}', pb.out);
    const pc = put(null, null, { foo: 1, staffBreak: { s01: 120 } }, undefined, { val: null, bad: [] });
    t('休憩の欄を全部空にした保存は staffBreak の鍵を外す', pc.msg === '' && JSON.stringify(pc.out) === '{"foo":1}', pc.out);
    const pd = put(null, null, { foo: 1, staffBreak: { s01: 120 } });
    t('休憩の欄を触らない保存は今の staffBreak を残す', JSON.stringify(pd.out) === '{"foo":1,"staffBreak":{"s01":120}}', pd.out);
    const pf = put(null, null, { foo: 1 }, undefined, null, { val: { s01: true } });
    t('「打刻どおりに数える」の欄だけを直した保存は freeStaff だけを足し、手当の鍵を決めない（2026-12-20）', pf.msg === '' && JSON.stringify(pf.out) === '{"foo":1,"freeStaff":{"s01":true}}', pf.out);
    const pg = put(null, null, { foo: 1, freeStaff: { s01: true } }, undefined, null, { val: null });
    t('「打刻どおりに数える」を全部外した保存は freeStaff の鍵を外す', pg.msg === '' && JSON.stringify(pg.out) === '{"foo":1}', pg.out);
    t('「打刻どおりに数える」の欄（als-p-）は専用の触った印で、手当の印（als-）より先に分ける', /id="als-p-' \+ i \+ '"/.test(fnSrc('alSetHtml')) && /indexOf\('als-p-'\) === 0\) fsTouched = true;/.test(K) && /fsTouched \|\| force/.test(fnSrc('fsRead')) && !/freeStaff/.test(fnSrc('readAlSet')));
    /* 反証レビュー 2026-12-20: 「打刻どおり」は時給の人だけ新しく入れられる（時給でない人は入っている時だけ外せる） */
    {
      const hs = fnSrc('fsHourly'), fr = fnSrc('fsRead');
      const fh = new Function('AL', hs + '\nreturn fsHourly;')(AL);
      t('時給の人の見分けは手当の日曜の数え方と同じ（パート・臨時・アルバイト・part・temp）', fh({ employment: 'パート' }) && fh({ employment: ' part ' }) && fh({ employment: 'アルバイト' }) && !fh({ employment: '正社員' }) && !fh({ employment: 'regular' }) && !fh({}) && !fh(null));
      const runFs = (cur, rows) => {
        const dom = {}; dom['als-box'] = {};
        rows.forEach((r, i) => { dom['als-n-' + i] = { getAttribute: () => r.sid }; dom['als-p-' + i] = { checked: r.on }; });
        const st = { h1: { staff_id: 'h1', employment: 'パート' }, m1: { staff_id: 'm1', employment: '正社員' }, m2: { staff_id: 'm2', employment: '正社員' } };
        return new Function('C', 'AL', 'DOM', 'CUR', 'ST', `var fsTouched = true; function $(id) { return DOM[id] || null; } function rawCfg() { return CUR; } function staffById(s) { return ST[s] || null; }
          ${hs} ${fr} return fsRead(false);`)(C, AL, dom, cur, st);
      };
      const r1 = runFs({}, [{ sid: 'h1', on: true }, { sid: 'm1', on: true }]);
      t('時給でない人に新しく✔︎を入れても保存の鍵に入れない（時給の人だけ入る）', JSON.stringify(r1.val) === '{"h1":true}', r1.val);
      const r2 = runFs({ freeStaff: { m1: true, m2: true } }, [{ sid: 'm1', on: true }, { sid: 'm2', on: false }]);
      t('時給でない人も、入っている✔︎は残せて外せる', JSON.stringify(r2.val) === '{"m1":true}', r2.val);
      t('時給でない人で✔︎が入っていない時は押せない（disabled）・説明の文', /\(!ok && !on \? ' disabled' : ''\)/.test(fnSrc('alSetHtml')) && /時給の人だけ。予定の日に打刻が無くても、打刻なし・欠勤・まだ出勤していないに出ません/.test(fnSrc('alSetHtml')));
    }
    const pe = put(null, null, { foo: 1 }, undefined, { val: null, bad: ['x'] });
    t('休憩の欄に形の違う値がある時は保存しない', /人ごとの休憩を入れ直してください/.test(pe.msg));
    const p1 = put(v0, null, { foo: 1 });
    t('触った時は手当の鍵と、補助項目の定義（初めの案）に早遅手当なしの印を足す', p1.msg === '' && Array.isArray(p1.out.allowItems) && p1.out.allowEarly === '7:00' && p1.out.extraItems.some((x) => x.code === 'hayaoso_off' && x.active) && p1.out.extraItems.length === EX.EXTRA_ITEMS_DEFAULT.length + 2 && p1.out.extraItems.some((x) => x.code === 'oncall' && x.active) && p1.out.foo === 1, p1);
    const p2 = put(v0, { items: [{ code: 'dist', name: '移動距離', kind: 'number', unit: 'km', decimals: 1, active: true }] }, { extraItems: EX.EXTRA_ITEMS_DEFAULT });
    t('同じ保存で直した補助項目の欄（exs）があれば、その一覧に足す（欄の直しを消さない）', p2.msg === '' && JSON.stringify(p2.out.extraItems.map((x) => x.code)) === '["dist","hayaoso_off","oncall"]', p2.out.extraItems);
    const p3 = put(v0, null, { extraItems: EX.EXTRA_ITEMS_DEFAULT.concat([AL.OFF_ITEM, AL.ONCALL_ITEM]) });
    t('印がもうある時は補助項目の定義を変えない', p3.msg === '' && p3.out.extraItems.length === EX.EXTRA_ITEMS_DEFAULT.length + 2);
    const p4 = put({ vals: null, bad: ['夜勤手当の単価（0〜100000 の整数）'] }, null, {});
    t('形の違う欄があれば送らずに知らせる', /手当の欄を入れ直してください: 夜勤手当の単価/.test(p4.msg));
    const big = { note: 'あ'.repeat(3000) };
    const p5 = put(v0, null, big);
    t('設定に入る量（8KB）を超える時は送らない', /設定に入る量を超えます/.test(p5.msg), p5.msg);
    const p6 = put(v0, null, { foo: 1 }, null);
    t('補助項目の部品が無い時は定義を作らない（印だけの一覧にしない）', p6.msg === '' && !('extraItems' in p6.out));
    t('saveSettings は手当の欄を送る前に確かめ、止める理由があれば送らない', /var alErr = typeof alPutInto === 'function' && typeof AL !== 'undefined' && AL \? alPutInto\(outCfg, exs, !!alForce\) : '';\n\s*if \(alErr\) \{ alert\(alErr\); return; \}\n\s*busy = true;/.test(K));
    t('欄を触った印（als-）と「手当の設定を保存する」', /if \(id && id\.indexOf\('als-'\) === 0\) alTouched = true;/.test(K) && /else if \(a === 'als-save'\) saveSettings\(b, true\);/.test(K) && /alTouched = false; sbTouched = false;   \/\* 描き直したら/.test(fnSrc('alSetHtml')));
    t('手当の欄は設定の欄（#g-set）の中', (() => { const ps = fnSrc('paintSettings'); const i = ps.indexOf('h += alSetHtml();'); return i > ps.indexOf('<form id="g-set"') && i < ps.indexOf("'</form>'"); })());

    console.log('\n— 6. 早遅手当なしの人・取り込んだ月分の参考（2026-12-09）—');
    t('設定の表に「早遅手当なし」の欄（als-h-）があり、読み取りで noHayaoso にする', /id="als-h-' \+ i \+ '"/.test(fnSrc('alSetHtml')) && /o\.noHayaoso = true;/.test(fnSrc('readAlSet')));
    t('締めていない月分の表は参考つきで数える（refImported）', /AL\.monthAllow\(month, cfg, x \? x\.rows : \[\], \{ refImported: true \}\)/.test(fnSrc('alLive')));
    t('締める時の数えは参考を付けない（給与へ渡す額に入れない）', /AL\.stamp\(snap, AL\.monthAllow\(mo, cfg, rows\)\)/.test(K));
    t('参考の額は合計に足さず「（参考）」と出す', /if \(!ref\) sums\[it\.code\]/.test(fnSrc('paintAllow')) && /（参考）/.test(fnSrc('paintAllow')) && /参考の' \+ refN \+ '人の参考の額を除く/.test(fnSrc('paintAllow')));
    t('日の行の早遅手当の✔︎は参考の人に出さず、早遅手当なしの人は付いた印を外す時だけ出す', /if \(a\.ref\) return '';/.test(fnSrc('alDayChk')) && /if \(!d\.off && res\.cfg\.staff\[sid\] && res\.cfg\.staff\[sid\]\.noHayaoso\) return '';/.test(fnSrc('alDayChk')));
    t('alLive を使う所は表（alTable）と日の✔︎（alDayChk）だけ（参考の額をほかへ広げない）', (K.match(/alLive\(\)/g) || []).length === 3 && /alLive\(\)/.test(fnSrc('alTable')) && /alLive\(\)/.test(fnSrc('alDayChk')));
    t('人ごとの休憩の欄（als-b-）は手当の鍵と別に読み（sbRead・触った印 sbTouched）、休憩だけを直した保存で手当の鍵を決めない', /id="als-b-' \+ i \+ '"/.test(fnSrc('alSetHtml')) && /sbTouched \|\| force/.test(K.slice(K.indexOf('  function sbRead('), K.indexOf('  function alPutInto('))) && /for \(k in sb0\) sbk\[k\] = sb0\[k\];/.test(K) && !/staffBreak/.test(fnSrc('readAlSet')) && /indexOf\('als-b-'\) === 0\) sbTouched = true;   [^\n]*\n\s*else if \(id && id\.indexOf\('als-'\) === 0\) alTouched = true;/.test(K) && /if \(sb\) \{ if \(sb\.val\) outCfg\.staffBreak = sb\.val; else delete outCfg\.staffBreak; \}/.test(fnSrc('alPutInto')));
    t('CSV（手当）は参考の額を書き出さない（払う分だけ＝paidOf・オンコール手当のほかは 0 のまま）', /a = AL\.paidOf\(e\.a\);/.test(fnSrc('alCsv')));
    console.log('\n' + pass + ' 件合格 / ' + fail + ' 件不合格');
    if (fail) process.exit(1);
  })().catch((e) => { console.log('  ✗ 例外: ' + (e && e.stack || e)); process.exit(1); });
}
