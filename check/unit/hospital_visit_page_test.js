/* 受診連絡の画面（hospital-visit.html）の守りの試験（2026-11-28 新設・反証レビューの指摘）
   実行: node check/unit/hospital_visit_page_test.js
   守ること:
     1. 新しい受診の保存: 画面が作った番号（nid）を p_row.id に入れて送る（p_rev は null）。応答が途切れて押し直しても同じ番号を送る。
        番号を作れない端末では番号なしで今までどおり送る。保存済みの受診（draft.id あり）は今までどおり更新として送る
     2. 病院の台帳の「足す」: 送っている間は2回目を送らない（ボタンを止める）。答えの後は押せる
     3. 戻るボタンで戻った時（pageshow の persisted）に、端末の用途が「現場」なら読み込み直す
     4. 保存していない手紙を刷る前に確かめる（保存して刷る／保存せずに刷る／やめる）。保存済みで変更の無い手紙はそのまま刷る
     5. 手紙の紙の架空データの材料（check/fixtures/hospital-visit.mjs）があり、帳票の撮影に入る形
   ★データはすべて架空。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const H = fs.readFileSync(path.join(ROOT, 'hospital-visit.html'), 'utf8');
const C = require(path.join(ROOT, 'hospital-visit-calc.js'));
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function group(n) { say('\n— ' + n + ' —'); }
/* 画面の関数の文を1つ取り出す（波括弧を数える。文字列の中に波括弧の無い関数だけに使う） */
function fnSrc(name) {
  const i = H.indexOf('function ' + name + '(');
  if (i < 0) return '';
  let d = 0, j = H.indexOf('{', i);
  for (; j < H.length; j++) { if (H[j] === '{') d++; else if (H[j] === '}') { d--; if (d === 0) return H.slice(i, j + 1); } }
  return '';
}
const tick = () => new Promise((r) => setImmediate(r));
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/* 保存・印刷・病院の台帳の関数を、最小の偽物の中で動かす */
function harness(opt) {
  opt = opt || {};
  const calls = [];
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, value: '', disabled: false, hidden: false, textContent: '', innerHTML: '', className: '', classList: { contains: () => false } });
  const ctx = {
    C, calls, els, console: undefined,
    crypto: opt.noCrypto ? undefined : globalThis.crypto,
    $: (id) => el(id),
    document: { body: { classList: { contains: () => false } }, querySelector: (q) => (q.indexOf('hosp-save') >= 0 ? el('btn-hosp-save') : (q.indexOf('h-save') >= 0 ? el('h-save') : null)) },
    window: {},
    gen: 0, view: 'app', dbState: 'ok', loading: false, saving: false, printOn: false, dlgOpen: '',
    cur: { id: 'K001', name: '架空 花子', room: '101' }, visits: [], draft: null, base: null, prevId: '', rtab: 'letter',
    hospitals: [], hEdit: null, settings: C.normSettings(null),
    clearConflict_() {}, showConflict_() {}, readForm_() {}, lockDesk_(on) { el('h-save').disabled = !!on; },
    setMsg(id, txt) { calls.push({ msg: id, txt }); }, setSync() {}, toast(m) { calls.push({ toast: m }); }, note_() {},
    refreshRecent_() {}, paintAll_() {}, paintRight_() {}, hospDlg_() { calls.push({ redraw: 1 }); },
    friendly_: () => '通信できませんでした', ngText_: () => '保存できませんでした',
    confirm_(m) { calls.push({ confirm: m }); return Promise.resolve(opt.answers ? opt.answers.shift() : false); },
    rpc_(name, args) { calls.push({ rpc: name, args: JSON.parse(JSON.stringify(args)) }); return opt.rpc ? opt.rpc(name, args) : Promise.reject(new Error('net')); },
  };
  ctx.window = ctx;
  ctx.window.SUPrint = { print() { calls.push({ print: 1 }); }, facGate(go) { go(); } };
  vm.createContext(ctx);
  ['newId_', 'newVisit_', 'isDirty_', 'save_', 'hospSave_', 'print_', 'printGo_'].forEach((n) => { const s = fnSrc(n); if (s) vm.runInContext(s, ctx); });
  if (opt.hospSavingVar !== false) vm.runInContext('var hospSaving=false;', ctx);
  return ctx;
}

(async () => {
  group('1. 新しい受診の保存の番号');
  {
    const h = harness();
    t('画面に newVisit_・save_ がある', typeof h.newVisit_ === 'function' && typeof h.save_ === 'function');
    h.newVisit_();
    t('新しい受診は番号（nid）を持つ（draft.id は空のまま＝「まだ保存していません」）', UUID_RE.test(String(h.draft && h.draft.nid)) && h.draft.id == null, h.draft && h.draft.nid);
    h.draft.letter_body = '架空の手紙';
    await h.save_();
    const s1 = h.calls.filter((c) => c.rpc === 'hv_save_visit');
    t('1回目の保存は p_row.id に番号を入れ、p_rev は null', s1.length === 1 && UUID_RE.test(String(s1[0].args.p_row.id)) && s1[0].args.p_row.id === h.draft.nid && s1[0].args.p_rev === null, s1);
    await h.save_();
    const s2 = h.calls.filter((c) => c.rpc === 'hv_save_visit');
    t('応答が途切れて押し直しても同じ番号を送る', s2.length === 2 && UUID_RE.test(String(s2[1].args.p_row.id)) && s2[1].args.p_row.id === s2[0].args.p_row.id && s2[1].args.p_rev === null, s2.map((x) => x.args.p_row.id));
    t('保存に失敗しても draft.id は空のまま（取り消し・更新の扱いにならない）', h.draft.id == null);
  }
  {
    const h = harness({ rpc: (n, a) => Promise.resolve({ ok: true, row: Object.assign({}, a.p_row, { id: 'b0000000-0000-4000-8000-000000000999', rev: 1 }) }) });
    h.newVisit_(); h.draft.letter_body = '架空の手紙';
    await h.save_();
    t('保存できたら返ってきた番号を使う（古い共通 DB は送った番号と違う番号を返す）', h.draft.id === 'b0000000-0000-4000-8000-000000000999' && h.draft.rev === 1);
    await h.save_();
    const s = h.calls.filter((c) => c.rpc === 'hv_save_visit');
    t('2回目は更新として送る（id は返ってきた番号・p_rev は版）', s.length === 2 && s[1].args.p_row.id === 'b0000000-0000-4000-8000-000000000999' && s[1].args.p_rev === 1, s.map((x) => x.args));
  }
  {
    const h = harness({ noCrypto: true });
    h.newVisit_(); h.draft.letter_body = '架空の手紙';
    await h.save_();
    const s = h.calls.filter((c) => c.rpc === 'hv_save_visit');
    t('番号を作れない端末では番号なしで今までどおり送る（落ちない）', s.length === 1 && !('id' in s[0].args.p_row) && s[0].args.p_rev === null, s);
  }
  {
    const h = harness({ rpc: (n, a) => Promise.resolve({ ok: true, existing: true, row: Object.assign({}, a.p_row, { letter_body: '架空の前の手紙', rev: 1 }) }) });
    h.newVisit_(); h.draft.letter_body = '架空の手紙（書き足した）';
    await h.save_();
    t('前の保存が届いていた（existing）時は、書いた分を残して「まだ保存していません」と知らせる', h.draft.id && h.draft.letter_body === '架空の手紙（書き足した）'
      && h.calls.some((c) => c.msg === 'h-dmsg' && /まだ保存していません/.test(c.txt || '')) && !h.calls.some((c) => c.toast === '保存しました'));
  }
  {
    const h = harness({ rpc: (n, a) => Promise.resolve({ ok: true, existing: true, row: Object.assign({}, a.p_row, { letter_body: '架空のほかの人の直し', rev: 2 }) }) });
    h.newVisit_(); h.draft.letter_body = '架空の手紙（書き足した）';
    await h.save_();
    t('前の保存が届いていたが、その後に直されていた（existing で版が2以上）時は、保存できた扱いにせず競合と同じにする（返った版で上書きしない・反証レビュー）',
      !h.draft.id && h.draft.letter_body === '架空の手紙（書き足した）' && h.calls.some((c) => c.msg === 'h-dmsg' && /その後にほかの人/.test(c.txt || '')) && !h.calls.some((c) => c.toast === '保存しました'));
  }
  {
    const h = harness({ rpc: () => Promise.resolve({ ok: false, error: 'cancelled' }) });
    h.newVisit_(); const n0 = h.draft.nid; h.draft.letter_body = '架空の手紙';
    await h.save_();
    t('まだ保存していない受診の番号が取り消されていた（cancelled）時は、番号を作り直して新しい受診として残せるようにする（反証レビュー）',
      UUID_RE.test(h.draft.nid) && h.draft.nid !== n0 && h.draft.id == null && h.calls.some((c) => c.msg === 'h-dmsg' && /新しい受診として残します/.test(c.txt || '')));
  }
  for (const err of ['idtaken', 'badid']) {
    const h = harness({ rpc: () => Promise.resolve({ ok: false, error: err }) });
    h.newVisit_(); const n0 = h.draft.nid; h.draft.letter_body = '架空の手紙';
    await h.save_();
    t(err + ' の時は番号を作り直す（次の保存で通る）', UUID_RE.test(h.draft.nid) && h.draft.nid !== n0 && h.draft.id == null);
  }
  t('0142 の断り（idtaken・badid）を職員の文で出す', /idtaken:'[^']+'/.test(H) && /badid:'[^']+'/.test(H));
  t('番号は SAVE_KEYS に入れない（保存していない変更の数えに入らない）', C.sameDraft({ resident_id: 'K001', nid: 'x' }, { resident_id: 'K001' }));

  group('2. 病院の台帳の「足す」');
  {
    let resolve;
    const h = harness({ rpc: () => new Promise((r) => { resolve = r; }) });
    h.els['d-name'] = { value: '架空 甲医院' };
    ['d-dept', 'd-doctor', 'd-fax', 'd-phone'].forEach((k) => { h.els[k] = { value: '' }; });
    h.hospSave_(); h.hospSave_();
    const s = h.calls.filter((c) => c.rpc === 'hv_save_hospital');
    t('送っている間に2回押しても1回だけ送る', s.length === 1, s.length);
    t('送っている間はボタンを止める', h.els['btn-hosp-save'] && h.els['btn-hosp-save'].disabled === true);
    resolve({ ok: false, error: 'x' }); await tick(); await tick();
    t('答えの後は押せる（断られた時も）', !!h.els['btn-hosp-save'] && h.els['btn-hosp-save'].disabled === false && h.hospSaving === false);
    h.hospSave_();
    t('答えの後はもう一度送れる', h.calls.filter((c) => c.rpc === 'hv_save_hospital').length === 2);
  }

  t('送っている間に窓を描き直しても「足す」は止めたまま', /data-act="hosp-save"'\+\(hospSaving\?' disabled':''\)/.test(H));

  group('3. 戻るボタンで戻った時の端末の用途');
  t('pageshow の persisted で、現場なら読み込み直す', /addEventListener\('pageshow',function\(ev\)\{\s*if\(ev&&ev\.persisted&&isField\(\)&&view!=='field'\)\{\s*try\{\s*location\.reload\(\);/.test(H));

  group('4. 保存していない手紙を刷る前の確かめ');
  const draftOf = (o) => Object.assign(C.blankVisit({ id: 'K001', name: '架空 花子' }, '2026-11-28'), o || {});
  {
    const h = harness({ answers: [false, false] });
    h.draft = draftOf({ letter_body: '架空の手紙' }); h.base = C.fromRow(draftOf()); h.base.id = null;
    h.print_(); await tick(); await tick();
    const cf = h.calls.filter((c) => c.confirm);
    t('保存していない時は「保存していません。保存してから刷りますか」と聞く', cf.length >= 1 && /保存していません。保存してから刷りますか/.test(cf[0].confirm), cf);
    t('「やめる」（2回ともキャンセル）なら刷らない・保存しない', !h.calls.some((c) => c.print) && !h.calls.some((c) => c.rpc));
  }
  {
    const h = harness({ answers: [false, true] });
    h.draft = draftOf({ letter_body: '架空の手紙' }); h.base = C.fromRow(draftOf()); h.base.id = null;
    h.print_(); await tick(); await tick(); await tick();
    t('「保存せずに刷る」なら保存せずに刷る', h.calls.some((c) => c.print) && !h.calls.some((c) => c.rpc));
  }
  {
    const h = harness({ answers: [true] });
    h.draft = draftOf({ letter_body: '架空の手紙' }); h.base = C.fromRow(draftOf()); h.base.id = null;
    h.print_(); for (let i = 0; i < 6; i++) await tick();
    t('「保存して刷る」で保存に失敗したら刷らない', h.calls.some((c) => c.rpc === 'hv_save_visit') && !h.calls.some((c) => c.print));
  }
  {
    const h = harness({ answers: [true], rpc: (n, a) => Promise.resolve({ ok: true, row: Object.assign({}, a.p_row, { rev: 1 }) }) });
    h.draft = draftOf({ letter_body: '架空の手紙', nid: 'c0000000-0000-4000-8000-000000000001' }); h.base = C.fromRow(draftOf()); h.base.id = null;
    h.print_(); for (let i = 0; i < 6; i++) await tick();
    t('「保存して刷る」で保存できたら刷る', h.calls.some((c) => c.rpc === 'hv_save_visit') && h.calls.some((c) => c.print));
  }
  {
    /* 押し直しで共通 DB（0142）が前の行を返した時: ok:true でも返った本文は今の文面と違う */
    const h = harness({ answers: [true], rpc: (n, a) => Promise.resolve({ ok: true, row: Object.assign({}, a.p_row, { letter_body: '架空の前の手紙', rev: 1 }) }) });
    h.draft = draftOf({ letter_body: '架空の手紙（書き足した）', nid: 'c0000000-0000-4000-8000-000000000002' }); h.base = C.fromRow(draftOf()); h.base.id = null;
    h.print_(); for (let i = 0; i < 6; i++) await tick();
    t('「保存して刷る」で返った行が今の文面と違えば刷らず、知らせる', h.calls.some((c) => c.rpc === 'hv_save_visit') && !h.calls.some((c) => c.print)
      && h.calls.some((c) => c.msg === 'h-dmsg' && /刷りませんでした/.test(c.txt || '')));
  }
  {
    const h = harness({ answers: [true] });
    h.draft = draftOf({ letter_body: '架空の手紙' }); h.base = C.fromRow(draftOf()); h.base.id = null;
    h.els['h-save'] = { disabled: true };
    h.print_(); for (let i = 0; i < 6; i++) await tick();
    t('保存のボタンが止まっている間は「保存して刷る」でも保存せず刷らない', !h.calls.some((c) => c.rpc) && !h.calls.some((c) => c.print));
  }
  {
    const h = harness();
    const row = draftOf({ id: 'a0000000-0000-4000-8000-000000000001', rev: 2, letter_body: '架空の手紙' });
    h.draft = C.fromRow(row); h.base = C.fromRow(row);
    h.print_(); await tick();
    t('保存済みで変更の無い手紙は聞かずに刷る', !h.calls.some((c) => c.confirm) && h.calls.some((c) => c.print));
  }

  group('5. 手紙の紙の材料');
  const FX = path.join(ROOT, 'check', 'fixtures', 'hospital-visit.mjs');
  t('check/fixtures/hospital-visit.mjs がある', fs.existsSync(FX));
  if (fs.existsSync(FX)) {
    const fx = await import(FX);
    t('帳票（sheets）に紙を組む prepare と目印 ready がある', Array.isArray(fx.sheets) && fx.sheets.length >= 1 && fx.sheets.every((s) => s.key && typeof s.prepare === 'function' && s.ready));
    t('routes と respond がある（撮影の間だけ通信を横取りする）', Array.isArray(fx.routes) && typeof fx.respond === 'function' && typeof fx.match === 'string');
    const src = fs.readFileSync(FX, 'utf8');
    t('氏名は記号的な架空の名前・電話は 000- の見本の番号だけ', /架空 /.test(src) && !/\b0[1-9]\d{0,3}-\d{1,4}-\d{4}\b/.test(src));
  }

  {
    /* 2026-12-09 本人指示: 注意の表の確かめた日と予定の日付をメニューの控えに渡す（反証レビュー 2026-12-09 で足した） */
    const w = H.slice(H.indexOf('function writeMenuDue_'), H.indexOf('function cancelVisit_'));
    t('控えは現場の端末では書かない', /if\(isField\(\)\) return;/.test(w));
    t('注意の表の部品が読めない時は確かめた日を渡さない（tbl を書かない）', /A&&typeof A\.reviewBase==='function'/.test(w) && /catch\(e\)\{ tbl=undefined; \}/.test(w) && /C\.menuDue\(recent,C\.todayJST\(\),tbl\)/.test(w));
    t('注意の表の部品を読む（版は入居者マスタと同じ）', (H.match(/hv-med-alert\.js\?v=([0-9.-]+)/) || [])[1] === (fs.readFileSync(path.join(ROOT, 'rm-lazy.js'), 'utf8').match(/hv-med-alert\.js\?v=([0-9.-]+)/) || [])[1]);   // 入居者マスタは押した時に rm-lazy.js が読む（2026-12-13）
  }

  group('6. 注意の表の窓と「表をすべて確かめた」（2026-12-12 本人指示）');
  {
    const AL = require(path.join(ROOT, 'hv-med-alert.js'));
    function box(st) {
      const calls = [], dom = { msg: '', html: '', checked: st.by || '' };
      const env = {
        window: { HvMedAlert: Object.assign({}, AL, { tableRows: () => (st.rows || AL.tableRows()) }) },
        alRev: st.rev === undefined ? null : st.rev, alRevSt: st.st, alCan: !!st.can, alSaving: false, alSeq: 0, gen: 1, dlgOpen: '',
        esc: (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
        openDlg_: (k, h) => { env.dlgOpen = k; dom.html = h; },
        alUrl_: (on) => calls.push({ url: on }),
        setMsg: (id, m) => { dom.msg = m; },
        note_: () => {},
        writeMenuDue_: () => calls.push({ menu: true }),
        confirm_: (m) => { calls.push({ confirm: m }); return Promise.resolve(st.ok !== false); },
        rpc_: (n, a) => { calls.push({ rpc: n, args: a }); return st.put ? Promise.resolve(st.put) : Promise.reject({ code: 'x' }); },
        friendly_: () => '通信の断り',
        document: { querySelector: (q) => (/checked/.test(q) ? (dom.checked ? { value: dom.checked } : null) : { disabled: false }) },
        Promise,
      };
      vm.createContext(env);
      vm.runInContext([fnSrc('alDlg_'), fnSrc('alPut_'), fnSrc('alTake_')].join('\n'), env);
      return { env, calls, dom };
    }
    const tick = () => new Promise((r) => setTimeout(r, 0));
    let b = box({ st: 'ok', can: false });
    b.env.alDlg_();
    t('★窓は注意の表の決まりを全部並べ、URL に view=table を付ける', (b.dom.html.match(/<li>/g) || []).length === AL.tableRows().length && b.calls.some((c) => c.url === true));
    t('★押せない方には「表をすべて確かめた」も役割の選びも出さず、押せる人を書く', !/al-put/.test(b.dom.html) && !/name="al-by"/.test(b.dom.html) && /薬の見直し/.test(b.dom.html));
    t('確かめがまだの時は ⚠ の行（色だけにしない）', /al-line due[^>]*>⚠ /.test(b.dom.html));
    b = box({ st: 'ok', can: true });
    b.env.alDlg_();
    t('★押せる方には役割の選び（初めは選ばない）と「表をすべて確かめた」を出す', /al-put/.test(b.dom.html) && /value="薬剤師"/.test(b.dom.html) && /value="管理薬剤師"/.test(b.dom.html) && !/checked/.test(b.dom.html));
    b = box({ st: 'ok', can: true, rows: [{ kind: '<b>', what: '"x', text: '<img src=x onerror=1>', src: '元：&' }] });
    b.env.alDlg_();
    t('★表の文字はエスケープして出す（危ない値の架空の行）', !/<img/.test(b.dom.html) && /&lt;img src=x onerror=1&gt;/.test(b.dom.html) && /&lt;b&gt;/.test(b.dom.html));
    b = box({ st: 'ng', can: true });
    b.env.alDlg_();
    t('確かめた記録を読めない時は読めないと出し、押すボタンを出さない', /読めませんでした/.test(b.dom.html) && !/al-put/.test(b.dom.html));
    b = box({ st: 'none', can: false });
    b.env.alDlg_();
    t('関数がまだ無い時は「まだ使えません」と出し、押すボタンを出さない', /まだ使えません/.test(b.dom.html) && !/al-put/.test(b.dom.html));
    b = box({ st: 'ok', can: true, rev: { version: AL.VERSION, checked: '2026-12-12', by: '薬剤師' } });
    b.env.alDlg_();
    t('今の版の記録がある時は確かめた日と役割の1行（⚠ なし）', /確かめた日 2026-12-12・確かめた人 薬剤師/.test(b.dom.html) && !/al-line due/.test(b.dom.html));

    b = box({ st: 'ok', can: true, by: '' });
    b.env.dlgOpen = 'tbl'; b.env.alPut_(); await tick();
    t('★役割を選んでいない時は送らず、選ぶよう出す', !b.calls.some((c) => c.rpc) && /役割/.test(b.dom.msg));
    b = box({ st: 'ok', can: true, by: '薬剤師', ok: false });
    b.env.dlgOpen = 'tbl'; b.env.alPut_(); await tick();
    t('★確かめの窓でやめた時は送らない', b.calls.some((c) => c.confirm) && !b.calls.some((c) => c.rpc));
    b = box({ st: 'ok', can: true, by: '管理薬剤師', put: { ok: true, can_decide: true, latest: { version: AL.VERSION, checked: '2026-12-12', by: '管理薬剤師' } } });
    b.env.dlgOpen = 'tbl'; b.env.alPut_(); await tick(); await tick();
    const r = b.calls.find((c) => c.rpc);
    t('★確かめの窓の後に、版と選んだ役割だけを送る（日付・人は送らない）', r && r.rpc === 'hv_alert_review_put' && JSON.stringify(r.args) === JSON.stringify({ p_version: AL.VERSION, p_by: '管理薬剤師' }), r);
    t('★残せたら記録を置き換え、メニューの控えを書き直す', b.env.alRev && b.env.alRev.by === '管理薬剤師' && b.calls.some((c) => c.menu) && /残しました/.test(b.dom.msg));
    b = box({ st: 'ok', can: true, by: '薬剤師', put: { ok: false, error: 'denied' } });
    b.env.dlgOpen = 'tbl'; b.env.alPut_(); await tick(); await tick();
    t('断られた（denied）時は押せる人を出し、控えを書かない', /薬の見直し/.test(b.dom.msg) && !b.calls.some((c) => c.menu));
    b = box({ st: 'ok', can: true, by: '薬剤師' });
    b.env.dlgOpen = 'tbl'; b.env.alPut_(); await tick(); await tick();
    t('通信の失敗は職員向けの文を出し、控えを書かない', b.dom.msg === '通信の断り' && !b.calls.some((c) => c.menu));

    const w = fnSrc('writeMenuDue_');
    t('★控えの確かめた日は、記録を読めた時はその記録で、関数が無い時はコードの確かめで、読む前・読めない時・引き継ぐ時は控えの今の値', /!carry&&A&&typeof A\.reviewBase==='function'&&\(alRevSt==='ok'\|\|alRevSt==='none'\)\) tbl=A\.reviewBase\(alRevSt==='ok'\?alRev:undefined\); else tbl=keptTbl_\(\)/.test(w));
    t('★受診の一覧をまだ読めていない時は控えを書かない（0件で上書きしない）', /if\(!recentOk\) return;/.test(w));
    t('一覧の読み直し（ほかのタブで保存した後など）は確かめた日を引き継ぎ、確かめた記録も読み直す', /recentOk=true; writeMenuDue_\(true\); loadAlertReview_\(\);/.test(fnSrc('refreshRecent_')));
    t('確かめた記録の読みは版で引き、出した順の番号で古い答えを捨てる', /hv_alert_review_get',\{p_version:A\.VERSION\}/.test(fnSrc('loadAlertReview_')) && /seq!==alSeq\) return;/.test(fnSrc('loadAlertReview_')) && /seq=\+\+alSeq/.test(fnSrc('alPut_')));
    {
      const store = {}; const env = { C: { MENU_DUE_KEY: 'hv_menu_due' }, localStorage: { getItem: (k) => (k in store ? store[k] : null) } };
      vm.createContext(env); vm.runInContext(fnSrc('keptTbl_'), env);
      store.hv_menu_due = JSON.stringify({ v: 1, tbl: '2026-12-01' });
      const a = env.keptTbl_();
      store.hv_menu_due = JSON.stringify({ v: 1, tbl: '' }); const b2 = env.keptTbl_();
      store.hv_menu_due = JSON.stringify({ v: 1, tbl: '<x>' }); const c = env.keptTbl_();
      store.hv_menu_due = '{壊れ'; const d = env.keptTbl_();
      t('控えの今の確かめた日を読む（日付・空はそのまま、崩れた値は無い扱い）', a === '2026-12-01' && b2 === '' && c === undefined && d === undefined, [a, b2, c, d]);
    }
    /* 反証レビュー 2026-12-12 の1〜4: 動かして確かめる */
    {
      const store = { hv_menu_due: JSON.stringify({ v: 1, tbl: '2026-12-12' }) };
      const AL2 = Object.assign({}, AL, { reviewBase: (rec) => (rec ? rec.checked : '') });
      const env = {
        window: { HvMedAlert: AL2 }, C: { MENU_DUE_KEY: 'hv_menu_due', todayJST: () => '2026-12-12', menuDue: (v, d, tbl) => JSON.stringify({ v: 1, tbl }) },
        localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = v; } },
        isField: () => false, recent: [], recentOk: true, alRev: null, alRevSt: 'ok', alCan: true, alSaving: false, alSeq: 0, gen: 1, dlgOpen: '',
        note_: () => {}, noDb_: () => false, alDlg_: () => { env.drew = (env.drew || 0) + 1; },
        rpc_: () => new Promise((r) => { env.answer = r; }), Promise,
      };
      vm.createContext(env);
      vm.runInContext([fnSrc('keptTbl_'), fnSrc('writeMenuDue_'), fnSrc('alTake_'), fnSrc('loadAlertReview_')].join('\n'), env);
      /* タブ A は確かめる前の古い記録（alRev=null）のまま。タブ B が確かめて控えは今日。タブ A が一覧へ戻る（loadHome_ と同じ引き継ぎ） */
      env.writeMenuDue_(true);
      t('★一覧へ戻る時の書き直しは、このタブの古い記録で控えの確かめた日を「まだ」に戻さない', JSON.parse(store.hv_menu_due).tbl === '2026-12-12', store.hv_menu_due);
      t('★一覧を読めた時（loadHome_）は確かめた日を引き継ぎ、確かめた記録を読み直す', /dbState='ok';[\s\S]{0,200}writeMenuDue_\(true\); if\(alRevSt\) loadAlertReview_\(\);/.test(fnSrc('loadHome_')));
      /* 読んでいる間に入居者を選んで gen が進んでも、答えを捨てない */
      env.alRevSt = ''; const p = env.loadAlertReview_(); env.gen = 2;
      env.answer({ ok: true, can_decide: true, latest: { version: AL.VERSION, checked: '2026-12-12', by: '薬剤師' }, other: null }); await p;
      t('★確かめた記録を読む間に入居者を選んでも答えを使う（窓が読み込み中のまま止まらない）', env.alRevSt === 'ok' && env.alRev && env.alRev.by === '薬剤師' && env.alCan === true);
    }
    {
      /* 答えを止めておき、窓を閉じた後に返す */
      const held = (b, ans) => { let go; b.env.rpc_ = (n, a) => { b.calls.push({ rpc: n, args: a }); return new Promise((ok, ng) => { go = () => (ans ? ok(ans) : ng({ code: 'x' })); }); }; return () => go(); };
      let b3 = box({ st: 'ok', can: true, by: '薬剤師' });
      let release = held(b3, { ok: true, can_decide: true, latest: { version: AL.VERSION, checked: '2026-12-12', by: '薬剤師' } });
      b3.env.dlgOpen = 'tbl'; b3.env.alPut_(); await tick(); b3.env.dlgOpen = ''; b3.env.gen = 2; release(); await tick(); await tick();
      t('★押した後に窓を閉じて入居者を選んでも、残せた記録と控えを書く（窓の文は出さない）', b3.env.alRev && b3.env.alRev.by === '薬剤師' && b3.calls.some((c) => c.menu) && b3.dom.msg === '');
      b3 = box({ st: 'ok', can: true, by: '薬剤師' }); release = held(b3, { ok: false, error: 'denied' });
      b3.env.dlgOpen = 'tbl'; b3.env.alPut_(); await tick(); b3.env.dlgOpen = 'set'; release(); await tick(); await tick();
      t('★窓を閉じてほかの窓を開いた後の断りの文は、ほかの窓に出さない', b3.calls.some((c) => c.rpc) && b3.dom.msg === '');
      b3 = box({ st: 'ok', can: true, by: '薬剤師' }); release = held(b3, null);
      b3.env.dlgOpen = 'tbl'; b3.env.alPut_(); await tick(); b3.env.dlgOpen = 'hosp'; release(); await tick(); await tick();
      t('窓を閉じた後の通信の失敗の文も、ほかの窓に出さない', b3.calls.some((c) => c.rpc) && b3.dom.msg === '');
    }
    t('?view=table で開いた時は注意の表の窓を開く', /vw==='table'&&!dlgOpen\) alDlg_\(\)/.test(fnSrc('openFromUrl_')));
    t('窓を閉じたら URL から view を外す', /if\(dlgOpen==='tbl'\) alUrl_\(false\)/.test(fnSrc('closeDlg_')));
    t('確かめた記録は端末に残さない', !/(localStorage|sessionStorage)[^\n]*alRev/.test(H));
    t('見出しの近くに「注意の表」のボタン', /data-act="al-open">注意の表<\/button>/.test(H));
  }

  say('\n合計: ' + pass + ' 通過 / ' + fail + ' 失敗');
  process.exit(fail ? 1 : 0);
})();
