/* 受診連絡の「服薬情報提供書」の窓（hv-trace.js・2026-12-19 本人指示）の試験
   実行: node check/unit/med_trace_page_test.js
   守ること: 口（0233）が無い・読めない時はボタンを出さない（今と同じ見た目）。一覧・月の表の文字はエスケープ。下書きを作る・記録は can_decide の人だけ。
     下書きは見えた変化を選ばず・見立てと提案は空。PDF のファイル名に氏名を入れない。記録に送るのは見守りの番号・相手・日・職種だけ。
     下書き・氏名・薬の行を localStorage・sessionStorage に書かない。別の方の医療の欄の答えは捨てる。
   ★データはすべて架空。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'hv-trace.js'), 'utf8');
const CODE = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const H = fs.readFileSync(path.join(ROOT, 'hospital-visit.html'), 'utf8');
const MT = require(path.join(ROOT, 'med-trace-calc.js'));
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 400) : '')); } }
const tick = () => new Promise((r) => setTimeout(r, 0));
const flush = async () => { for (let i = 0; i < 8; i++) await tick(); };

const ROW = (o) => Object.assign({
  id: 11, rid: 'mt-a', name: '見本 <img src=x onerror=1>', room: '201', active: true, on: '2026-12-10',
  changes: { add: ['見本錠<b>A</b> 1錠'], del: [], chg: [] }, kinds: ['add'], points: ['転倒'],
  d3: 'concern', d3At: '2026-12-12T01:00:00+00:00', d3Ack: null, d7: null, d7At: null, d7Ack: null, reports: []
}, o || {});
const LIST = (can, rows) => ({ ok: true, ver: 1, today: '2026-12-19', can_decide: can, rows: rows || [ROW()] });
const MON = { ok: true, ver: 1, today: '2026-12-19', months: [{ ym: '2026-12', concern: 2, sent: 1, doctor: 1, pharmacy: 0, covered: 1 }] };

function box(opt) {
  const o = opt || {};
  const calls = [], downloads = [], storage = [], msgs = {}, scripts = [];
  const handlers = { click: [], change: [], input: [] };
  const el = {};
  const get = (id) => (el[id] || (el[id] = { id, value: '', hidden: false, innerHTML: '', focus() {} }));
  el['h-tr-btn'] = { id: 'h-tr-btn', hidden: true };
  const form = { to: 'doctor', by: '', words: [] };
  const trap = new Proxy({}, { get(_, k) { storage.push(String(k)); return () => null; } });
  const env = {
    view: 'app', dlgOpen: '', dlgDirty: false,
    esc: (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    rpc_: (n, a) => {
      calls.push({ n, a });
      const r = o.rpc && o.rpc(n, a);
      if (r instanceof Error || (r && r.code)) return Promise.reject(r);
      return Promise.resolve(r);
    },
    openDlg_: (k, h) => { env.dlgOpen = k; get('h-dlg-box').innerHTML = h; env.dlgDirty = false; },
    setMsg: (id, m) => { msgs[id] = m; },
    note_: () => {},
    confirm_: (m) => { calls.push({ confirm: m }); return Promise.resolve(o.ok !== false); },
    toast: (m) => calls.push({ toast: m }),
    noDb_: (e) => !!(e && (e.code === 'PGRST202' || e.code === '42P01')),
    friendly_: () => '通信の断り',
    resRead_: (b) => { calls.push({ res: b }); return Promise.resolve(o.med ? o.med(b) : { section: { id: b.id, hospital: '見本医院', doctor: '見本 一郎', pharmacy: '見本薬局' } }); },
    SUFacility: { office: () => ({ name: '見本の家', tel: '000-0000-0000' }), officeName: () => '見本の家' },
    MedTrace: MT,
    localStorage: trap, sessionStorage: trap,
    location: { href: 'https://example.invalid/hospital-visit.html' },
    history: { state: null, replaceState: (s, _, u) => { env.location.href = 'https://example.invalid' + u; } },
    URL: class extends URL {},
    setTimeout: (f) => { f(); return 0; },
    document: {
      getElementById: get,
      head: { appendChild: (s) => { scripts.push(s.src); env.jspdf = { jsPDF: function () { const pages = []; this.addImage = () => pages.push(1); this.addPage = () => {}; this.output = () => ({ blob: pages.length }); } }; s.onload(); } },
      body: { appendChild: () => {} },
      createElement: (tag) => {
        if (tag === 'canvas') return { width: 0, height: 0, getContext: () => ({ font: '10px x', setTransform() {}, fillRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, fillText() {},
          measureText(s) { return { width: Array.from(String(s)).length * parseInt(this.font.replace(/^bold /, ''), 10) }; } }), toDataURL: () => 'data:' };
        if (tag === 'a') { const a = { click: () => downloads.push(a.download), remove() {} }; return a; }
        return { remove() {} };
      },
      querySelector: (q) => {
        if (/tr-to"\]:checked/.test(q)) return form.to ? { value: form.to } : null;
        if (/tr-by"\]:checked/.test(q)) return form.by ? { value: form.by } : null;
        return null;
      },
      querySelectorAll: (q) => (/tr-word/.test(q) ? form.words.map((v) => ({ value: v })) : []),
      addEventListener: (k, f) => { (handlers[k] || (handlers[k] = [])).push(f); },
    },
    Promise, Array, Object, String, Number, Error, JSON, Math, Date, isFinite,
  };
  env.URL.createObjectURL = () => 'blob:x'; env.URL.revokeObjectURL = () => {};
  env.window = env;
  vm.createContext(env);
  vm.runInContext(SRC, env);
  const click = (act, id) => handlers.click.forEach((f) => f({ target: { closest: () => ({ getAttribute: (k) => (k === 'data-act' ? act : id) }) } }));
  return { env, calls, downloads, storage, msgs, scripts, form, el: get, click, H: env.HvTrace };
}

(async () => {
  say('ボタン（口があるか）');
  let b = box({ rpc: () => ({ code: 'PGRST202' }) });
  await b.H.probe(); await flush();
  t('★口が無い（0233 の前）時はボタンを出さない', b.el('h-tr-btn').hidden === true);
  b = box({ rpc: () => ({ ok: true, ver: 2 }) });
  await b.H.probe(); await flush();
  t('答えの形が違う時もボタンを出さない', b.el('h-tr-btn').hidden === true);
  b = box({ rpc: (n) => (n === 'med_trace_month' ? MON : null) });
  await b.H.probe(); await flush();
  t('口があればボタンを出す（数だけの口で確かめる・一覧は読まない）', b.el('h-tr-btn').hidden === false && b.calls.every((c) => c.n !== 'med_trace_list'));

  say('一覧と月の表');
  b = box({ rpc: (n) => (n === 'med_trace_list' ? LIST(false) : MON) });
  b.click('tr-open'); await flush();
  let html = b.el('h-dlg-box').innerHTML;
  t('窓を開くと住所に view=trace を残す', /view=trace/.test(b.env.location.href) && b.env.dlgOpen === 'trace');
  t('★氏名・薬の行の文字はエスケープ', !/<img|<b>A/.test(html) && /&lt;img src=x onerror=1&gt;/.test(html));
  t('★決められない方には「下書きを作る」を出さず、押せる人を書く', !/tr-draft/.test(html) && /薬の見直し/.test(html));
  t('月の表（月・気になる・情報提供・内訳・割合）', /2026年12月/.test(html) && /1\/2（50%）/.test(html) && /<caption/.test(html));
  t('一覧は180日・月は12か月を読む', b.calls.some((c) => c.n === 'med_trace_list' && c.a.p_days === 180) && b.calls.some((c) => c.n === 'med_trace_month' && c.a.p_months === 12));
  b = box({ rpc: (n) => (n === 'med_trace_list' ? LIST(true, [ROW({ reports: [{ id: 7, to: 'pharmacy', sent: '2026-12-13', by: '看護職' }] })]) : MON) });
  b.click('tr-open'); await flush();
  html = b.el('h-dlg-box').innerHTML;
  t('決められる方には「下書きを作る」と記録の取り消し', /data-act="tr-draft" data-id="11"/.test(html) && /data-act="tr-void" data-id="7"/.test(html) && /かかりつけ薬局　2026-12-13（看護職）/.test(html));
  b = box({ rpc: (n) => (n === 'med_trace_list' ? { code: 'x' } : MON) });
  b.click('tr-open'); await flush();
  t('一覧を読めない時は断りの文（例外を外に出さない）', /通信の断り/.test(b.el('h-dlg-box').innerHTML));

  say('下書き');
  b = box({ rpc: (n, a) => (n === 'med_trace_list' ? LIST(true) : n === 'med_trace_put' ? { ok: true, written: true } : MON) });
  b.click('tr-open'); await flush();
  b.click('tr-draft', '11'); await flush();
  html = b.el('h-dlg-box').innerHTML;
  t('★見えた変化の6語は1つも選ばない', (html.match(/name="tr-word"/g) || []).length === 6 && !/name="tr-word" value="[^"]+" checked/.test(html));
  t('★施設の見立て・提案は空', /<textarea id="tr-view"[^>]*><\/textarea>/.test(html) && /<textarea id="tr-proposal"[^>]*><\/textarea>/.test(html));
  t('見る点は「見守りで見た点」として別に出す', /見守りで見た点：転倒/.test(html));
  t('変えた薬は入れる（エスケープして）', /追加：見本錠&lt;b&gt;A&lt;\/b&gt; 1錠/.test(html));
  t('相手の名前の候補は入居者マスタの医療の欄から', b.calls.some((c) => c.res && c.res.section === 'medical' && c.res.id === 'mt-a') && b.el('tr-toName').value === '見本医院　見本 一郎先生');
  t('PDF と記録のボタン', /data-act="tr-pdf"/.test(html) && /data-act="tr-put"/.test(html));

  say('PDF');
  b.el('tr-toName').value = '見本医院　見本 一郎先生'; b.el('tr-name').value = '見本 花子'; b.el('tr-made').value = '2026-12-19'; b.el('tr-changes').value = '追加：見本錠A';
  b.form.by = '薬剤師';
  b.click('tr-pdf'); await flush();
  t('★見えた変化を選ばず様子も無い時は書き出さない', b.downloads.length === 0 && /見えた変化/.test(b.msgs['tr-msg']));
  b.form.words = ['眠気'];
  b.click('tr-pdf'); await flush();
  t('★書き出す・ファイル名に氏名を入れない', b.downloads.length === 1 && b.downloads[0] === 'tracing-report_20261219_doctor.pdf');
  t('PDF の部品は同じサイトの同梱を読む', b.scripts.length === 1 && b.scripts[0] === 'jspdf-2.5.1.umd.js');

  say('出した記録');
  b.el('tr-sent').value = '2026-12-19';
  b.click('tr-put'); await flush();
  const put = b.calls.filter((c) => c.n === 'med_trace_put')[0];
  t('★送るのは見守りの番号・相手・日・職種だけ（氏名・文は送らない）', put && JSON.stringify(Object.keys(put.a).sort()) === JSON.stringify(['p_by', 'p_sent', 'p_to', 'p_watch']) &&
    put.a.p_watch === 11 && put.a.p_to === 'doctor' && put.a.p_sent === '2026-12-19' && put.a.p_by === '薬剤師' && !/見本/.test(JSON.stringify(put.a)));
  t('記録の前に確かめの窓', b.calls.some((c) => c.confirm && /主治医へ 2026-12-19 に出した記録/.test(c.confirm)));
  t('PDF を書き出した後の記録の確かめは「下書きは閉じます」だけ', b.calls.some((c) => c.confirm && /この下書きは閉じます/.test(c.confirm) && !/まだ今の下書き/.test(c.confirm)));
  t('記録した後は一覧を読み直す', b.calls.filter((c) => c.n === 'med_trace_list').length === 2 && /tr-draft/.test(b.el('h-dlg-box').innerHTML));

  say('取り消し・断り');
  b = box({ rpc: (n) => (n === 'med_trace_list' ? LIST(true, [ROW({ reports: [{ id: 7, to: 'doctor', sent: '2026-12-13', by: '薬剤師' }] })]) : n === 'med_trace_void' ? { ok: true, written: true } : MON) });
  b.click('tr-open'); await flush();
  b.click('tr-void', '7'); await flush();
  const vd = b.calls.filter((c) => c.n === 'med_trace_void')[0];
  t('取り消しは番号だけを送る', vd && JSON.stringify(vd.a) === '{"p_id":7}');
  /* 取り消しの答えを待つ間に窓を閉じたら、開き直さない（審査の指摘・2026-12-19） */
  let late;
  b = box({ rpc: (n) => (n === 'med_trace_list' ? LIST(true, [ROW({ reports: [{ id: 7, to: 'doctor', sent: '2026-12-13', by: '薬剤師' }] })]) : n === 'med_trace_void' ? new Promise((r) => { late = r; }) : MON) });
  b.env.rpc_ = ((orig) => (n, a) => (n === 'med_trace_void' ? (b.calls.push({ n, a }), new Promise((r) => { late = r; })) : orig(n, a)))(b.env.rpc_);
  b.click('tr-open'); await flush();
  b.click('tr-void', '7'); await flush();
  const lists = b.calls.filter((c) => c.n === 'med_trace_list').length;
  b.env.dlgOpen = ''; b.H.closed();
  late({ ok: true, written: true }); await flush();
  t('★取り消しを待つ間に閉じたら、窓を開き直さない・一覧も読まない', b.env.dlgOpen === '' && b.calls.filter((c) => c.n === 'med_trace_list').length === lists);
  /* ほかの窓が開いている時は開かない（住所だけ view=trace にしない） */
  b = box({ rpc: (n) => (n === 'med_trace_list' ? LIST(true) : MON) });
  b.env.dlgOpen = 'tbl';
  b.click('tr-open'); await flush();
  t('★ほかの窓が開いている時は開かず、住所も一覧も触らない', b.env.dlgOpen === 'tbl' && !/view=trace/.test(b.env.location.href) && !b.calls.some((c) => c.n === 'med_trace_list'));
  b = box({ rpc: (n) => (n === 'med_trace_list' ? LIST(true) : n === 'med_trace_put' ? { ok: false, error: 'denied' } : MON) });
  b.click('tr-open'); await flush(); b.click('tr-draft', '11'); await flush();
  b.form.by = '看護職'; b.el('tr-sent').value = '2026-12-19';
  b.click('tr-put'); await flush();
  t('断られた時は職員に分かる文', /管理者と、「アプリの使える人」の「薬の見直し」/.test(b.msgs['tr-rmsg']));

  say('下書きを黙って捨てない（反証レビュー 2026-12-19）');
  b = box({ rpc: (n) => (n === 'med_trace_list' ? LIST(true) : n === 'med_trace_put' ? { ok: true, written: true } : MON) });
  b.click('tr-open'); await flush(); b.click('tr-draft', '11'); await flush();
  b.form.by = '看護職'; b.el('tr-sent').value = '2026-12-19';
  b.click('tr-put'); await flush();
  t('★PDF を書き出す前の記録は「まだ書き出していません・下書きは残りません」と確かめる', b.calls.some((c) => c.confirm && /まだ今の下書きを PDF に書き出していません/.test(c.confirm)));
  b = box({ rpc: (n) => (n === 'med_trace_list' ? LIST(true) : MON), ok: false });
  b.click('tr-open'); await flush(); b.click('tr-draft', '11'); await flush();
  b.env.dlgDirty = true;
  b.click('tr-back'); await flush();
  t('★書きかけで「一覧へ戻る」は確かめ、断れば下書きのまま', b.calls.some((c) => c.confirm && /書いた下書きは残りません/.test(c.confirm)) && b.H._st.doc !== null && /tr-view/.test(b.el('h-dlg-box').innerHTML));
  t('★書きかけの窓のまま再読み込み・タブを閉じる時は確かめる（beforeunload）', /beforeunload',function\(ev\)\{ if\(isDirty_\(\)\|\|\(dlgOpen==='trace'&&dlgDirty\)\)/.test(H));
  /* 遅れて届いた一覧の答えは捨てる（閉じて開き直した後に、前の答えで描かない） */
  let lateA;
  b = box({ rpc: (n) => (n === 'med_trace_month' ? MON : null) });
  let nList = 0;
  b.env.rpc_ = (n, a) => {
    b.calls.push({ n, a });
    if (n !== 'med_trace_list') return Promise.resolve(MON);
    nList++;
    if (nList === 1) return new Promise((r) => { lateA = r; });
    return Promise.resolve(LIST(true, [ROW({ id: 21, name: '新しい 答え' })]));
  };
  b.click('tr-open'); await flush();
  b.env.dlgOpen = ''; b.H.closed();
  b.click('tr-open'); await flush();
  lateA(LIST(true, [ROW({ id: 99, name: '古い 答え' })])); await flush();
  html = b.el('h-dlg-box').innerHTML;
  t('★閉じて開き直した後に届いた前の一覧の答えは捨てる', /新しい 答え/.test(html) && !/古い 答え/.test(html));

  say('取り違え・閉じる');
  b = box({ rpc: (n) => (n === 'med_trace_list' ? LIST(true) : MON), med: (q) => ({ section: { id: 'mt-other', hospital: 'ほかの医院' } }) });
  b.click('tr-open'); await flush(); b.click('tr-draft', '11'); await flush();
  t('★別の方の医療の欄の答えは捨てる', b.el('tr-toName').value === '');
  b.H.closed();
  t('閉じると住所の view を外し、下書きを捨てる', !/view=trace/.test(b.env.location.href) && b.H._st.doc === null && b.H._st.list === null);

  say('端末に残さない・画面の組み込み');
  t('★下書き・氏名を localStorage・sessionStorage に書かない（読みもしない）', b.storage.length === 0 && !/localStorage|sessionStorage|console\./.test(CODE));
  t('★外部の AI へ送る口を呼ばない', !/su-ai|ai_|fetch\(/.test(CODE));
  t('画面: ボタンは初めは隠す・部品を読む', /data-act="tr-open" id="h-tr-btn" hidden>服薬情報提供書</.test(H) && /<script src="med-trace-calc\.js\?v=2026-12-19"><\/script>/.test(H) && /<script src="hv-trace\.js\?v=2026-12-19"><\/script>/.test(H));
  t('画面: 窓を閉じた時に部品へ知らせる・読み直しで開き直す', /dlgOpen==='trace'&&window\.HvTrace\) window\.HvTrace\.closed\(\)/.test(H) && /vw==='trace'/.test(H));

  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})();
