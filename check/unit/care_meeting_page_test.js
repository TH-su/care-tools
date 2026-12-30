/* 担当者会議の記録のページ（care-meeting.html）の配線の試験（2026-10-23 新設・段階2・代表者の決定）
   実行: node check/unit/care_meeting_page_test.js
   やり方: ページの HTML から画面のスクリプトを読み、トップレベルの関数と var を1つずつ切り出して vm で動かす
          （care_history_changedby_test.js の cutF と同じ作法。HTML 全体は評価しない。通信・画面の部品は偽物）。
          計算の部品は本物の care-meeting-calc.js を使う。
   守ること（段階2の仕様 §8）:
     1. 現場端末では取りに行かない（取得の関数が field で何もしない・用途が現場に変わったら読み込み直す）
     2. 遅れて届いた応答を世代で捨てる
     3. localStorage / sessionStorage に書くのは UI の状態だけ（書くキーの一覧を照合）
     4. 通信の形（POST・text/plain・redirect:'follow'・本文の token）。読み取りは1回だけやり直し、書き込みはやり直さない
     5. 描画の関数が esc を通す（氏名に <b> を入れても、そのまま文字で出る）
     6. 確定の前に checkFinal を通す・利用者名が合わない／同じ名前の方が2人いる時は確かめの印が要る
     7. 保存の前に checkSave を通す（上限を超えた欄・21名以上の出席者は送らない）
     8. 新しい記録の clientKey は送り直しても変わらない。直す時は変えた欄だけを送る
     9. 知らせの reason から「臨時の会議を記録」を押すと、開催の理由が選ばれた状態で開く
    10. 応答の読み分けは ok と code だけ（error の文で分けない）
     ほか: 読み込む部品の並び（§2）・紙面（§7）・未保存の止め（§5）・再読み込みで戻す（§6）
    12. innerHTML の全数点検（2026-10-25 本人指示・xss_facesheet_admission_test.js と同じやり方）
    13. 出席者の✔︎（この方の前回までの出席者から選ぶ）・印刷を A4 横いっぱいに・過去の記録の取り込み（管理者だけ）（2026-10-25 代表者の決定）
    14. 印の無い議事録は見出しから欄の候補を出し、✔︎を付けて押した時だけ欄へ入れる（2026-11-13 代表者の指示）
    15. ほかの形の表（CSV・貼り付け）から過去の会議を、まず書かずに一覧を作ってから確定で取り込む（管理者だけ・2026-11-17 代表者の決定）
    19. 次回の担当者会議の候補日・招集の文（コピー・印刷・下書きに残す）・メニューの札の次回の候補日の人数（2026-12-09 本人指示）

   ── 12 の点検表（innerHTML への代入18か所（2026-12-06 に 18 を足した）。insertAdjacentHTML・outerHTML は0か所。行番号は 2026-10-25 時点の目安） ──
   画面のスクリプトの innerHTML への代入を全部洗い、入る値が記録・名簿・自由入力・サーバーの文に由来するものは
   esc を通っていることを確かめた。漏れは見つからなかった（直した所なし）。
      1 showFieldOnly_  6つの箱を空にする（''）                         … 固定文だけ
      2 showFieldOnly_  現場端末の案内                                    … 固定文だけ
      3 showGate_       接続設定が無い時の案内                            … 固定文だけ
      4 paintPicker_    pickerHtml_（名簿の氏名・居室・最終開催日・下書きの件数・読めない理由） … esc を通る
      5 paintWho_       whoHtml_（開いている方の氏名・居室・介護度・読めない理由）          … esc を通る
      6 paintAlerts_    空にする（''）                                    … 固定文だけ
      7 paintAlerts_    一覧を読めていない時の案内                        … 固定文だけ
      8 paintAlerts_    alertsHtml_（知らせの文・開催の理由＝data-reason の属性）           … esc を通る（段階は表で決めた文字だけ）
      9 paintList_      listHtml_（開催日・開催の理由・回数・結論の頭・会議の番号＝data-mid・読めない理由） … esc を通る
     10 paintPrev_      空にする（''）                                    … 固定文だけ
     11 paintPrev_      prevHtml_（前回の記録の開催日・開催の理由・結論・残された課題・検討した項目） … esc を通る
     12 paintEditor_    editorHtml_（入力欄の value・textarea の中身・貼り付け欄・振り分けの知らせ・
                        ほかの端末との見比べ・確定した記録の表示・知らせの文・閉じた理由）  … esc を通る
     13 paintNameBand_  nameStateHtml_（議事録の利用者名・開いている方の氏名。文を組んでから esc）… esc を通る
     14 openDlg_        確かめの窓（題・各行・ボタンの文字。行に記録の値が入ることがある） … esc を通る
     15 openDlg_        閉じた時に空にする（''）                          … 固定文だけ
     16 definePrint_    印刷の前の紙面 printHtml_（利用者名と記録の全欄・出席者の続き）     … esc を通る
     17 definePrint_    印刷の後に空にする（''）                          … 固定文だけ
     18 paintSteps_     stepsHtml_（手順の帯・足りない欄の名前と理由＝FIELDS の名前と決まった文・字数）… esc を通る（2026-12-06）
     19 paintNext_      空にする（''）・描けない時に空にする（''）の2か所                  … 固定文だけ（2026-12-09）
     20 paintNext_      nextHtml_（候補日・理由の文・決まっている会議の日付・開催の理由・時間・会議の番号＝data-mid・
                        退院の予定日の value・招集の文の入力欄の value・textarea・出席をお願いする方の所属と氏名） … esc を通る（2026-12-09）
     21 paintInvPv_     invPvHtml_（招集の文の見本＝氏名・場所・議題・出席をお願いする方を組んだ文）        … esc を通る（2026-12-09）
     22 defineInvPrint_ 印刷の前の招集の文の紙 invPrintHtml_（同じ文を1行ずつ）           … esc を通る（2026-12-09）
     23 defineInvPrint_ 印刷の後に空にする（''）                        … 固定文だけ（2026-12-09）
   固定する約束（記録の各欄・NotebookLM から振り分ける欄・名簿・サーバーの文に <img src=x onerror=…> や "><script> を
   入れても、出来上がった HTML に実行される形＝img・script 要素や属性を抜けた on〜 が入らない。値は文字として残る）。
   CARE_MEETING_HTML で差し替えるのは、わざと esc を外した版で落ちるかの確認用（既定は care-meeting.html）。
   ★氏名・本文はすべて架空。出力に console を使わない（個人情報を出力に流さない作法に合わせる）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const nodeCrypto = require('crypto');

const ROOT = path.join(__dirname, '..', '..');
const HTML = fs.readFileSync(process.env.CARE_MEETING_HTML || path.join(ROOT, 'care-meeting.html'), 'utf8');
const CALC = require(path.join(ROOT, 'care-meeting-calc.js'));

let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function group(n) { say('\n— ' + n + ' —'); }

/* 画面のスクリプト（'use strict' で始まるインラインの1本） */
const SM = /<script>\n'use strict';\n([\s\S]*?)<\/script>/.exec(HTML);
if (!SM) throw new Error('画面のスクリプトが見つかりません');
const S = SM[1];
/* 関数を名前で切り出す（行頭の function だけ・括弧の深さで終わりを決める） */
function cutF(src, name) {
  const h = src.indexOf('\nfunction ' + name + '(');
  if (h < 0) throw new Error('関数が見つかりません: ' + name);
  let i = src.indexOf('{', h), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h + 1, i + 1); } }
  throw new Error('関数の終わりが見つかりません: ' + name);
}
/* トップレベルの var（1行、または「={」で始まり「};」で終わる塊） */
function topVars(src) {
  const lines = src.split('\n'), out = [];
  for (let i = 0; i < lines.length; i++) {
    if (!/^var /.test(lines[i])) continue;
    if (/=\{\s*$/.test(lines[i])) { const blk = [lines[i]]; while (!/^\};/.test(lines[++i])) blk.push(lines[i]); blk.push(lines[i]); out.push(blk.join('\n')); }
    else out.push(lines[i]);
  }
  return out.join('\n');
}
const FN_NAMES = [...S.matchAll(/^function ([A-Za-z0-9_$]+)\(/gm)].map((m) => m[1]);
const CODE = "'use strict';\n" + topVars(S) + '\n' + FN_NAMES.map((n) => cutF(S, n)).join('\n');

const URL0 = 'https://script.google.com/macros/s/KAKUU/exec';
const NET = Symbol('通信の失敗');
const tick = () => new Promise((r) => setImmediate(r));
async function settle(n) { for (let i = 0; i < (n || 30); i++) await tick(); }

/* メニューの札の件数（cm_menu_due・2026-11-13 代表者の決定・台帳 CM-02）を書いた記録か（中身が件数と日付だけの時だけ真） */
function cmDueW(w) {
  if (!(w[0] === 'local' && w[2] === 'cm_menu_due')) return false;
  if (w[1] === 'remove') return true;
  try { return w[1] === 'set' && Object.keys(JSON.parse(w[3])).sort().join(',') === 'at,cm,overdue,soon,v'; } catch (e) { return false; }
}
function fakeStorage(log, kind) {
  const m = new Map();
  return {
    m,
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { log.push([kind, 'set', k, String(v)]); m.set(k, String(v)); },
    removeItem(k) { log.push([kind, 'remove', k]); m.delete(k); },
    clear() { log.push([kind, 'clear']); m.clear(); },
    get length() { return m.size; },
    key(i) { return [...m.keys()][i] || null; }
  };
}
/* 偽物の部品で画面のスクリプトを読み込む。handler(body) は応答の値・NET（通信の失敗）・Promise を返す */
function load(opt) {
  opt = opt || {};
  const writes = [];
  const ls = fakeStorage(writes, 'local'), ss = fakeStorage(writes, 'session');
  if (opt.role) ls.m.set('su_device_role', opt.role);
  ls.m.set('rmaster_cfg', JSON.stringify({ url: URL0, token: 'tok-kakuu' }));
  if (opt.roster !== undefined) ls.m.set('su_residents_common', JSON.stringify(opt.roster));
  const els = {};
  const el = (id) => (els[id] = els[id] || { id, innerHTML: '', textContent: '', className: '', hidden: false, disabled: false, style: {},
    classList: { add() {}, remove() {} }, contains() { return false; }, querySelector() { return null; }, querySelectorAll() { return []; },
    addEventListener() {}, getAttribute() { return null; } });
  const calls = [];
  const cnt = { reload: 0, replace: [], ask: [], toast: [], created: [], gate: [] };
  const ctx = {
    Promise, JSON, Object, Array, String, Number, Math, Date, RegExp, Error, Uint8Array, parseInt, encodeURIComponent, isNaN,
    crypto: nodeCrypto.webcrypto,
    setTimeout(fn, ms) { if (!(ms >= 5000)) setImmediate(fn); return 0; },
    clearTimeout() {},
    localStorage: ls, sessionStorage: ss,
    /* ログインの役割の確かめ（su-app-gate.js・2026-10-29）は偽物。既定は「開ける」。opt.gate: false＝部品なし、'block'＝開けない */
    window: Object.assign({ addEventListener() {} },
      opt.gate === false ? {} : { SUAppGate: { run(key) { cnt.gate.push(key); return Promise.resolve(opt.gate !== 'block'); } } }, opt.window || {}),
    document: { activeElement: null, body: { textContent: '', kids: [], appendChild(x) { this.kids.push(x); } }, getElementById: el, querySelector() { return null; }, querySelectorAll() { return []; }, scripts: [],
      createElement(tag) { const x = { tag, setAttribute() {} }; cnt.created.push(x); return x; },
      head: { appendChild(x) { if (x && x.onerror) setImmediate(() => x.onerror()); } } },
    location: { search: opt.search || '', pathname: '/care-meeting.html', reload() { cnt.reload++; } },
    history: { replaceState(a, b, u) { cnt.replace.push(u); } },
    URLSearchParams,
    CareMeetingCalc: opt.calc || CALC,
    fetch(url, o) {
      /* この Mac の中の議事録の受け口（opt.rec が無い時は答えない＝受け口の無い端末） */
      if (String(url).indexOf('http://127.0.0.1:47821') === 0) return opt.rec ? opt.rec(String(url), o || {}) : Promise.reject(new Error('受け口なし'));
      const body = JSON.parse(o.body);
      calls.push({ url, opt: o, body });
      const r = (opt.handler || (() => ({ ok: true, rows: [] })))(body);
      const wrap = (v) => (v === NET ? Promise.reject(new Error('通信の失敗')) : Promise.resolve({ text: () => Promise.resolve(JSON.stringify(v)) }));
      return r && typeof r.then === 'function' ? r.then(wrap) : wrap(r);
    }
  };
  vm.createContext(ctx);
  vm.runInContext(CODE, ctx, { filename: 'care-meeting.html（切り出し）' });
  /* 確かめの窓は偽物（答えは opt.answer で決める。呼ばれた題と文を控える） */
  ctx.askConfirm_ = function (title, lines) { cnt.ask.push({ title, lines }); return Promise.resolve(opt.answer !== undefined ? opt.answer : true); };
  ctx.askText_ = function (title, msg) { cnt.ask.push({ title, lines: [msg] }); return Promise.resolve(opt.text !== undefined ? opt.text : '架空の理由'); };
  ctx.toast = function (m) { cnt.toast.push(String(m)); };
  ctx.CFG.url = URL0; ctx.CFG.token = 'tok-kakuu';
  const meetCalls = () => calls.filter((c) => c.body.action === 'meeting');
  const ops = () => meetCalls().map((c) => c.body.op);
  /* 書き込み（save・setStatus・remove）だけ */
  const sent = () => meetCalls().filter((c) => ['save', 'setStatus', 'remove'].indexOf(c.body.op) >= 0);
  return { ctx, ls, ss, writes, calls, cnt, el, els, meetCalls, ops, sent };
}

/* 架空の入居者・記録 */
const TODAY = CALC.todayJST();
const daysAgo = (n) => CALC.todayJST(Date.now() - n * 86400000);
const RES = {
  901: { id: 901, name: '架空 一郎', room: '101', careLevel: '要介護2', careCertStart: '2026-04-01', careCertEnd: '2027-03-31', hospitalized: false,
    stateLog: [{ field: 'hospitalized', val: false, ts: '2026-01-10T01:00:00Z', src: 'master' }],
    careLevelHistory: [{ value: '要介護1', changedAt: '2026-03-01', note: '' }], family: [{ name: '架空 家族' }], medsRegular: '架空薬' },
  902: { id: 902, name: '架空 二郎', room: '102', careLevel: '要介護1' },
  903: { id: 903, name: '架空 三郎', room: '103', careLevel: '要支援2' }
};
const ROSTER = { v: 1, residents: [
  { masterId: '901', name: '架空 一郎', room: '101', active: true },
  { masterId: '902', name: '架空 二郎', room: '102', active: true },
  { masterId: '903', name: '架空 三郎', room: '103', active: false } ] };
function row(o) {
  return Object.assign({ meetingId: 'M20260401100000' + String(Math.floor(Math.random() * 9000) + 1000), residentId: '901', residentName: '架空 一郎', status: 'final', kind: '認定の更新',
    heldDate: '2026-04-01', place: '架空の会議室', timeText: '14:00〜15:00', count: '3', author: '架空 担当', createdDate: '2026-04-02',
    attendees: [{ role: '介護支援専門員', name: '架空 担当' }], items: '架空の項目', content: '架空の内容', conclusion: '架空の結論', issues: 'なし', nextText: '6か月後',
    sourceName: '架空 一郎', nameChecked: false, clientKey: '', rev: 2, createdAt: '2026-04-02T01:00:00Z', updatedAt: '2026-04-02T01:00:00Z', updatedBy: '', deleted: false, editNote: '', source: '画面' }, o || {});
}
/* 確定できる中身の記録 */
function fullRec(ctx, o) {
  const r = ctx.emptyRec_('');
  Object.assign(r, { heldDate: daysAgo(1), createdDate: daysAgo(0), place: '架空の会議室', timeText: '14:00〜15:00', count: '1', author: '架空 担当',
    attendees: [{ role: '介護支援専門員', name: '架空 担当' }, { role: '家族', name: '架空 家族' }], items: '架空の項目', content: '架空の内容', conclusion: '架空の結論',
    issues: 'なし', nextText: '6か月後', sourceName: '架空 一郎', kind: '新規' }, o || {});
  return r;
}
/* GAS の偽物。opts の op ごとの関数で応答を決める（無ければ既定） */
function gas(opts) {
  opts = opts || {};
  return function (b) {
    if (b.action === 'getResident') return opts.getResident ? opts.getResident(b) : { record: RES[b.id] ? JSON.parse(JSON.stringify(RES[b.id])) : null };
    if (b.action === 'meeting') {
      if (opts[b.op]) return opts[b.op](b);
      if (b.op === 'list') return { ok: true, rows: [] };
      if (b.op === 'summary') return { ok: true, residents: {} };
      if (b.op === 'save') return { ok: true, record: row(Object.assign({}, b.rec, { meetingId: b.meetingId || 'M20261023090000' + '0001', status: 'draft', rev: (Number(b.baseRev) || 0) + 1, clientKey: b.clientKey || '' })) };
      if (b.op === 'setStatus') return { ok: true, record: row({ meetingId: b.meetingId, status: b.status, rev: Number(b.baseRev) + 1 }) };
      if (b.op === 'remove') return { ok: true, record: row({ meetingId: b.meetingId, deleted: true, rev: Number(b.baseRev) + 1 }) };
    }
    return { error: '不明なaction' };
  };
}
/* 入居者を開いた状態を作る */
async function opened(opt) {
  const T = load(Object.assign({ roster: ROSTER }, opt || {}, { handler: (opt && opt.handler) || gas(opt && opt.gas) }));
  await T.ctx.openPerson_('901'); await settle();
  return T;
}

(async () => {
  group('0. 読み込む部品の並び（仕様 §2）');
  {
    const head = HTML.slice(0, HTML.indexOf('</head>'));
    const srcs = [...head.matchAll(/<script src="([^"]+)"/g)].map((m) => m[1]);
    t('head の部品は su-errors → su-devcfg → su-gas-auth → su-res-read → su-cfg-hint → su-perf → su-login-band → su-app-gate → su-facility → su-print → care-meeting-calc → meeting-plan-calc → weight-watch-calc → su-resident-hop の順（su-cfg-hint は改善プロンプト第6弾の2・su-gas-auth と su-res-read は 2026-10-29・su-devcfg は統合 0080・meeting-plan-calc は 2026-12-08 週間計画へ渡す・weight-watch-calc は 2026-12-18 体重管理の見張りから受け取る）', JSON.stringify(srcs) === JSON.stringify(
      ['su-errors.js?v=2026-12-23', 'su-devcfg.js?v=2026-12-06.2', 'su-gas-auth.js?v=2026-11-17', 'su-res-read.js?v=2026-12-17', 'su-cfg-hint.js?v=2026-11-21.2', 'su-perf.js?v=2026-12-06.2', 'su-login-band.js?v=2026-12-06.2', 'su-app-gate.js?v=2026-12-30.2', 'su-facility.js?v=2026-12-30', 'su-print.js?v=2026-11-13', 'care-meeting-calc.js?v=2026-12-30', 'meeting-plan-calc.js?v=2026-12-08', 'weight-watch-calc.js?v=2026-12-22', 'su-resident-hop.js?v=2026-12-25']), srcs);
    t('su-print.css を読み、su-errors.js より前にスクリプトが無い', /<link rel="stylesheet" href="su-print\.css\?v=2026-11-13">/.test(head) && head.indexOf('<script') === head.indexOf('<script src="su-errors.js'));
    t('CSP・拡大を禁止しない viewport・no-store・noindex・題', /data-su-csp/.test(head) && /<meta name="viewport" content="width=device-width,initial-scale=1">/.test(head) && !/user-scalable=no|maximum-scale=1[^.0-9]/.test(head) &&
      /Cache-Control" content="no-store"/.test(head) && /robots" content="noindex/.test(head) && /<title>担当者会議の記録<\/title>/.test(head));
    t('</body> の直前に su-report.js（data-tool="担当者会議の記録"）', /<script defer src="su-report\.js\?v=2026-12-30" data-tool="担当者会議の記録"><\/script>\n<\/body>/.test(HTML));
    t('インラインのイベント属性・javascript: を使わない', !/\son[a-z]+=["']/.test(HTML) && !/javascript:/i.test(HTML));
    t('console を足していない', !/console\./.test(S));
    t('切り出した関数が揃う（' + FN_NAMES.length + '本）', FN_NAMES.length > 80 && ['boot', 'openPerson_', 'cmSave_', 'cmFinal_', 'classify_', 'printHtml_'].every((n) => FN_NAMES.indexOf(n) >= 0));
  }

  group('0b. ログインの役割の確かめ（su-app-gate.js・2026-10-29 代表者の決定）');
  {
    const A = load({ roster: ROSTER, handler: gas({ list: () => ({ ok: true, rows: [R1] }) }), gate: 'block', search: '?resident=901' });
    A.ctx.boot(); await settle();
    t('開けない時は何も読まない（通信 0回・入居者も開かない）', A.calls.length === 0 && A.ctx.cur === null && A.cnt.gate[0] === 'care-meeting', A.calls.map((c) => c.body.action));
    const B = load({ roster: ROSTER, handler: gas({ list: () => ({ ok: true, rows: [R1] }) }), gate: false, search: '?resident=901' });
    B.ctx.boot(); await settle();
    t('部品が読めない時も開かない（通信 0回・画面は案内だけ）', B.calls.length === 0 && B.ctx.cur === null && B.ctx.document.body.kids.length === 1 && /読み込めませんでした/.test(B.ctx.document.body.kids[0].textContent));
    const C = load({ role: 'field', roster: ROSTER, handler: gas(), search: '?resident=901' });
    C.ctx.boot(); await settle();
    t('現場端末は確かめより先に止まる（確かめを呼ばない）', C.cnt.gate.length === 0 && C.calls.length === 0);
    const D = load({ roster: ROSTER, handler: gas({ list: () => ({ ok: true, rows: [R1] }) }), search: '?resident=901' });
    D.ctx.boot(); await settle();
    t('開ける時だけ読む（入居者を開く）', D.cnt.gate[0] === 'care-meeting' && D.ctx.cur && D.ctx.cur.id === '901');
  }

  group('1. 現場端末では取りに行かない');
  {
    const T = load({ role: 'field', roster: ROSTER, handler: gas() });
    T.ctx.boot();
    await T.ctx.openPerson_('901'); await T.ctx.showPicker_();
    T.ctx.cur = { id: '901', name: '架空 一郎' };
    const r = await T.ctx.loadList_();
    t('起動・入居者を開く・選ぶ一覧・一覧の取り直しのどれも通信しない（0回）', T.calls.length === 0, T.calls.map((c) => c.body.action));
    t('案内だけを出す「担当者会議の記録は事務所PCだけで使えます」', /担当者会議の記録は事務所PCだけで使えます/.test(T.el('cm-gate').innerHTML) && T.el('cm-person').hidden === true && T.el('cm-pick').hidden === true);
    t('一覧の取り直しは false を返す', r === false);
    t('現場端末では接続設定も読まない（CFG は空のまま起動時に止まる）', T.ctx.cmView === 'field');
  }
  {
    const T = await opened();
    T.ctx.applyRole_();
    T.ctx.ed = T.ctx.newEditor_('');
    const g0 = T.ctx.gen;
    T.ls.m.set('su_device_role', 'field');
    T.ctx.onDeviceRoleChange_({ key: 'su_device_role' });
    t('用途が現場に変わったら読み込み直す（1回）', T.cnt.reload === 1, T.cnt.reload);
    t('読み込み直す前に世代を進め、開いていた方・記録をメモリから捨てる', T.ctx.gen > g0 && T.ctx.cur === null && T.ctx.ed === null && T.ctx.meetings.length === 0);
    t('画面の中身も消す（案内だけ）', T.el('cm-who').innerHTML === '' && T.el('cm-detail').innerHTML === '' && /事務所PCだけ/.test(T.el('cm-gate').innerHTML));
    T.ctx.onDeviceRoleChange_({ key: 'su_device_role' });
    t('現場として描いた後は繰り返さない', T.cnt.reload === 1);
    const U = await opened();
    U.ctx.applyRole_();
    U.ctx.onDeviceRoleChange_({ key: 'other_key' });
    U.ls.m.set('su_device_role', 'office');
    U.ctx.onDeviceRoleChange_({ key: 'su_device_role' });
    t('ほかのキー・事務所PCのままの知らせでは何もしない', U.cnt.reload === 0 && U.ctx.cur && U.ctx.cur.id === '901');
    t('storage と pageshow の受け口がトップレベルにある', /\nwindow\.addEventListener\('storage',function\(e\)\{ try\{ onDeviceRoleChange_\(e\); \}/.test(S) &&
      /\nwindow\.addEventListener\('pageshow',function\(e\)\{ try\{ if\(e&&e\.persisted\) onDeviceRoleChange_\(\{key:DEVICE_KEY\}\);/.test(S));
  }

  group('2. 遅れて届いた応答を世代で捨てる');
  {
    const pend = [];
    const T = load({ roster: ROSTER, handler: (b) => new Promise((res) => pend.push({ b, res })) });
    T.ctx.openPerson_('901');
    T.ctx.openPerson_('902');
    await settle();
    const of = (id) => pend.filter((p) => String(p.b.id) === id);
    of('902').forEach((p) => p.res(p.b.action === 'getResident' ? { record: RES[902] } : { ok: true, rows: [row({ residentId: '902', meetingId: 'M902' })] }));
    await settle();
    of('901').forEach((p) => p.res(p.b.action === 'getResident' ? { record: RES[901] } : { ok: true, rows: [row({ meetingId: 'M901' })] }));
    await settle();
    t('後から開いた方（902）だけが残る（先に開いた方の遅れた応答は捨てる）', T.ctx.cur && T.ctx.cur.id === '902' && T.ctx.cur.name === '架空 二郎', T.ctx.cur);
    t('記録の一覧も 902 のまま', T.ctx.meetings.length === 1 && T.ctx.meetings[0].meetingId === 'M902');
  }
  {
    const pend = [];
    const T = await opened({ handler: (b) => (b.action === 'meeting' && b.op === 'list' && pend.hold ? new Promise((res) => pend.push(res)) : gas()(b)) });
    pend.hold = true;
    T.ctx.loadList_();
    await settle();
    pend.hold = false;
    await T.ctx.openPerson_('902'); await settle();
    pend.forEach((res) => res({ ok: true, rows: [row({ meetingId: 'M-OLD' })] }));
    await settle();
    t('入居者を切り替えた後に届いた前の方の一覧は捨てる', T.ctx.cur.id === '902' && !T.ctx.meetings.some((m) => m.meetingId === 'M-OLD'));
  }
  {
    const pend = [];
    const T = load({ roster: ROSTER, handler: (b) => new Promise((res) => pend.push({ b, res })) });
    T.ctx.applyRole_();
    T.ctx.openPerson_('901');
    await settle();
    T.ls.m.set('su_device_role', 'field');
    T.ctx.onDeviceRoleChange_({ key: 'su_device_role' });
    pend.forEach((p) => p.res(p.b.action === 'getResident' ? { record: RES[901] } : { ok: true, rows: [row()] }));
    await settle();
    t('現場に変わった後に届いた応答は画面にもメモリにも入れない', T.ctx.cur === null && T.ctx.meetings.length === 0 && T.el('cm-who').innerHTML === '');
  }
  {
    const pend = [];
    const T = await opened({ handler: (b) => (b.op === 'summary' ? new Promise((res) => pend.push(res)) : gas()(b)) });
    T.ctx.showPicker_();
    await settle();
    await T.ctx.openPerson_('901'); await settle();
    pend.forEach((res) => res({ ok: true, residents: { 901: { lastHeld: '2026-04-01', count: 1, drafts: 0 } } }));
    await settle();
    t('選ぶ一覧の最終開催日の応答も、閉じた後なら捨てる', T.ctx.cmView === 'person' && T.ctx.summary === null);
  }

  group('3. 端末に書くのは UI の状態だけ');
  {
    /* 2026-11-13 代表者の決定（台帳 CM-02）: メニューの札の件数（cm_menu_due・件数と数えた日だけ）を書く1か所だけを許す（前例 bdb47f3 の設備の札と同じ） */
    const lsW = [...S.matchAll(/localStorage\.(setItem|removeItem|clear)\(([^,)]*)/g)].map((m) => m[1] + ':' + m[2]);
    /* 2026-12-09 本人指示・代表者の決定（推奨どおり）: 議事録の受け口を入れた Mac の印 REC_FLAG（'1' だけ・氏名や記録は持たない）を足した。受け口の無い端末で Chrome の許可の窓を出さないため */
    t('localStorage に書く・消すのはメニューの札の件数（MENU_DUE_KEY）と受け口の印（REC_FLAG）だけ（書くのも消すのも1か所）', lsW.length === 4 && lsW.indexOf('setItem:MENU_DUE_KEY') >= 0 && lsW.indexOf('removeItem:MENU_DUE_KEY') >= 0 && lsW.indexOf('setItem:REC_FLAG') >= 0 && lsW.indexOf('removeItem:REC_FLAG') >= 0 && !/localStorage\[/.test(S), lsW);
    t("MENU_DUE_KEY は 'cm_menu_due'", /\nvar MENU_DUE_KEY='cm_menu_due';/.test(S));
    const ss = [...S.matchAll(/sessionStorage\.(setItem|removeItem)\(([^,)]+)/g)].map((m) => m[2]);
    t('sessionStorage に書くのは OPEN_KEY だけ', ss.length === 2 && ss.every((k) => k === 'OPEN_KEY'), ss);
    t("OPEN_KEY は 'cm_open_meeting'", /\nvar OPEN_KEY='cm_open_meeting';/.test(S));
    t('ほかの保存先（indexedDB・cookie）を使わない', !/indexedDB|document\.cookie/.test(S));
    t('setItem は sessionStorage の OPEN_KEY と札の件数と受け口の印の3か所だけ', (S.match(/\.setItem\(/g) || []).length === 3);
  }
  group('3b. メニューの札の件数（前回から6か月・2026-11-13 代表者の決定・台帳 CM-02）');
  {
    const RS = { v: 1, residents: [
      { masterId: '901', name: '架空 一郎', room: '101', active: true },
      { masterId: '902', name: '架空 二郎', room: '102', active: true },
      { masterId: '903', name: '架空 三郎', room: '103', active: false },
      { masterId: '904', name: '架空 四郎', room: '104', active: true, hospitalized: true },
      { masterId: '905', name: '架空 五郎', room: '105', active: true } ] };
    const SUM = { 901: { lastHeld: daysAgo(240), drafts: 0 }, 902: { lastHeld: daysAgo(170), drafts: 1 }, 903: { lastHeld: daysAgo(400) },
      904: { lastHeld: daysAgo(400) }, 905: { lastHeld: daysAgo(10) } };
    const pick = async (opt) => { const T = load(Object.assign({ roster: RS, handler: gas({ summary: () => ({ ok: true, residents: SUM }) }) }, opt || {}));
      T.ctx.showPicker_(); await settle(); return T; };
    const T = await pick();
    const raw = T.ls.m.get('cm_menu_due'), d = raw ? JSON.parse(raw) : null;
    t('選ぶ画面で要約を読めたら、前回から6か月の期限切れと30日以内を数えて残す（在籍・入院していない方だけ）',
      d && d.v === 1 && d.cm === true && d.at === TODAY && d.overdue === 1 && d.soon === 1, d);
    t('残すのは v・at・cm・overdue・soon だけ（氏名・番号・開催日は残さない）', d && Object.keys(d).sort().join(',') === 'at,cm,overdue,soon,v' && !/架空|90[1-5]/.test(raw), raw);
    const T2 = await pick({ role: 'field' });
    t('現場端末では書かない', !T2.ls.m.has('cm_menu_due') && !T2.writes.some((w) => w[2] === 'cm_menu_due'), T2.writes);
    const T3 = load({ roster: RS, handler: gas({ summary: () => NET }) }); T3.ctx.showPicker_(); await settle();
    t('要約を読めない時は書かない（前の件数を0件で上書きしない）', !T3.writes.some((w) => w[2] === 'cm_menu_due'), T3.writes);
    const T4 = load({ handler: gas({ summary: () => ({ ok: true, residents: SUM }) }) }); T4.ctx.showPicker_(); await settle();
    t('共有名簿が無い時は書かない', !T4.writes.some((w) => w[2] === 'cm_menu_due'), T4.writes);
    const T5 = await pick({ handler: gas({ summary: () => ({ ok: true, residents: {} }) }) });
    const d5 = JSON.parse(T5.ls.m.get('cm_menu_due') || 'null');
    t('読めた時の0件は書く（直した後に札が消えるように）', d5 && d5.overdue === 0 && d5.soon === 0, d5);
    /* 2026-11-13 反証レビュー 低: 入居者マスタから直接開いて確定した後も札が古いままにならない */
    const fin = async (sumFn) => {
      const U = load({ roster: RS, search: '?resident=901', handler: gas({ summary: sumFn }) });
      U.ls.m.set('cm_menu_due', JSON.stringify({ v: 1, at: daysAgo(3), cm: true, overdue: 9, soon: 9 }));
      U.ctx.applyRole_(); await U.ctx.openPerson_('901'); await settle();
      await U.ctx.openNew_('区分変更'); U.ctx.ed.rec = fullRec(U.ctx); U.ctx.ed.touched = true;
      await U.ctx.cmFinal_(); await settle(); return U;
    };
    const U1 = await fin(() => ({ ok: true, residents: SUM }));
    const u1 = JSON.parse(U1.ls.m.get('cm_menu_due') || 'null');
    t('直接開いて確定した後、要約を読み直して札の件数を数え直す', U1.ops().indexOf('summary') > U1.ops().indexOf('setStatus') && u1 && u1.at === TODAY && u1.overdue === 1 && u1.soon === 1, [U1.ops(), u1]);
    const U2 = await fin(() => NET);
    t('確定の後に要約を読めない時は控えを消す（古い数を出さない）', U2.ops().indexOf('setStatus') >= 0 && !U2.ls.m.has('cm_menu_due') && U2.writes.some((w) => w[1] === 'remove' && w[2] === 'cm_menu_due'), U2.writes);
    const U3 = await fin(() => ({ ok: false, code: 'head_mismatch' }));
    t('確定の後に要約が断られた時も控えを消す', !U3.ls.m.has('cm_menu_due'), U3.writes);
    t('数え直すのは確定・下書きへ戻す・取り消しの後だけ（下書き保存では読まない）', /if\(what!=='save'\) refreshMenuDue_\(\);/.test(S) && /loadList_\(\); refreshMenuDue_\(\); return true; \}/.test(S), '');
    t('数え直しは現場端末では何もしない', /function refreshMenuDue_\(\)\{\s*if\(isField\(\)/.test(S), '');
    t('同じ中身なら書き直さない', (() => { const n = T.writes.filter((w) => w[2] === 'cm_menu_due').length; T.ctx.saveMenuDue_(); return T.writes.filter((w) => w[2] === 'cm_menu_due').length === n; })());
  }
  {
    const R1 = row({ meetingId: 'M20260401100000' + '1111', status: 'draft' }), R2 = row({ meetingId: 'M20251001100000' + '2222', heldDate: '2025-10-01' });
    const T = await opened({ gas: { list: () => ({ ok: true, rows: [R1, R2] }) } });
    await T.ctx.openMeeting_(R1.meetingId, false);
    T.ctx.setField_('conclusion', '架空の結論を直した');
    await T.ctx.cmSave_(); await settle();
    T.ctx.ed.view = false;
    await T.ctx.openNew_('区分変更');
    T.ctx.ed.rec = fullRec(T.ctx); T.ctx.ed.touched = true;
    await T.ctx.cmFinal_(); await settle();
    const local = T.writes.filter((w) => w[0] === 'local'), sess = T.writes.filter((w) => w[0] === 'session');
    t('入居者を開く・記録を開く・保存・確定の間に localStorage へ書くのは、確定の後のメニューの札の件数だけ（件数と日付だけ）', local.every(cmDueW), local);
    t('sessionStorage に書くのは cm_open_meeting だけ', sess.length > 0 && sess.every((w) => w[2] === 'cm_open_meeting'), sess.map((w) => w[2]));
    t('書く値は会議の番号の形だけ（氏名・本文を含まない）', sess.filter((w) => w[1] === 'set').every((w) => /^[0-9A-Za-z_-]{1,40}$/.test(w[3]) && w[3].indexOf('架空') < 0), sess);
    /* 2026-12-09 本人指示（招集の文の出席をお願いする方）で、ご家族は氏名・続柄・キーパーソンの印の3つだけを持つようにした（電話・住所・処方は持たない） */
    t('入院の記録・介護度の履歴は知らせの計算に要る項目だけ、ご家族は氏名・続柄・キーパーソンの印だけをメモリに持つ（電話・住所・処方は持たない）',
      Array.isArray(T.ctx.cur.family) && T.ctx.cur.family.every((f) => Object.keys(f).sort().join() === 'kp,name,relation') && !('medsRegular' in T.ctx.cur)
      && T.ctx.cur.stateLog.length === 1 && Object.keys(T.ctx.cur.stateLog[0]).sort().join() === 'field,ts,val', T.ctx.cur.family);
    T.ctx.saveOpenMeeting_('<b>架空</b>');
    t('番号の形でない値は書かずに消す', T.ss.getItem('cm_open_meeting') === null);
  }
  {
    const R1 = row({ meetingId: 'M20260401100000' + '3333', status: 'draft' });
    const T = load({ roster: ROSTER, handler: gas({ list: () => ({ ok: true, rows: [R1] }) }) });
    T.ss.m.set('cm_open_meeting', R1.meetingId);
    await T.ctx.openPerson_('901'); await settle();
    t('再読み込み：一覧にある番号なら、その記録を開き直す（原則11）', T.ctx.ed && T.ctx.ed.meetingId === R1.meetingId);
    const U = load({ roster: ROSTER, handler: gas({ list: () => ({ ok: true, rows: [R1] }) }) });
    U.ss.m.set('cm_open_meeting', 'M-NAI');
    await U.ctx.openPerson_('901'); await settle();
    t('一覧に無い番号は開かずに消す', U.ctx.ed === null && U.ss.getItem('cm_open_meeting') === null);
    const V = load({ roster: ROSTER, handler: gas(), search: '?resident=901' });
    V.ctx.boot(); await settle();
    t('利用者No は URL の resident で戻る（2026-10-25 本人指示で masterId から変えた）', V.ctx.cur && V.ctx.cur.id === '901');
    const W = load({ roster: ROSTER, handler: gas(), search: '?resident=%3Cb%3E' });
    W.ctx.boot(); await settle();
    t('形の合わない resident は開かずに知らせ、選ぶ一覧を出す', W.ctx.cur === null && W.ctx.cmView === 'pick' && W.cnt.toast.some((m) => /形が違う/.test(m)) && !W.calls.some((c) => c.body.action === 'getResident'));
    const M = load({ roster: ROSTER, handler: gas(), search: '?masterId=901' });
    M.ctx.boot(); await settle();
    t('masterId= は読まない＝引数なしと同じ（選ぶ一覧・知らせなし・入居者を読みに行かない）',
      M.ctx.cur === null && M.ctx.cmView === 'pick' && M.cnt.toast.length === 0 && !M.calls.some((c) => c.body.action === 'getResident'), [M.ctx.cmView, M.cnt.toast]);
    const M2 = load({ roster: ROSTER, handler: gas(), search: '?masterId=%3Cb%3E' });
    M2.ctx.boot(); await settle();
    t('形の合わない masterId= も読まない（形が違うの知らせも出さない）', M2.ctx.cur === null && M2.ctx.cmView === 'pick' && M2.cnt.toast.length === 0);
    const P = load({ roster: ROSTER, handler: gas() });
    P.ctx.pickPerson_('902'); await settle();
    t('一覧から選んだ時に書き換える URL も ?resident= だけ', P.cnt.replace.length === 1 && P.cnt.replace[0] === '?resident=902', P.cnt.replace);
    t('氏名は URL ではなくサーバーの値を出す', /架空 一郎/.test(V.el('cm-who').innerHTML));
  }

  group('4. 通信の形');
  {
    const T = load({ handler: () => ({ record: null }) });
    await T.ctx.apiGet({ action: 'getResident', id: 901 });
    const c = T.calls[0];
    t('入居者の読み取り：POST・text/plain;charset=utf-8・redirect:follow', c.url === URL0 && c.opt.method === 'POST' && c.opt.headers['Content-Type'] === 'text/plain;charset=utf-8' && c.opt.redirect === 'follow', c.opt);
    t('合言葉は本文に入れ、URL に載せない', c.body.token === 'tok-kakuu' && c.url.indexOf('tok') < 0 && c.body.id === '901');
    await T.ctx.meetingPost_({ action: 'meeting', op: 'save', id: '901', rec: { attendees: [{ role: 'a', name: 'b' }], nameChecked: true }, clientKey: 'cm-kakuu-0001' });
    const w = T.calls[1];
    t('会議の受け口も同じ形（POST・text/plain・redirect:follow・本文に token）', w.opt.method === 'POST' && w.opt.headers['Content-Type'] === 'text/plain;charset=utf-8' && w.opt.redirect === 'follow' && w.body.token === 'tok-kakuu' && w.url === URL0);
    t('会議の本文は形をそのまま送る（rec は入れ子・nameChecked は真偽）', w.body.rec.nameChecked === true && Array.isArray(w.body.rec.attendees) && w.body.action === 'meeting');
  }
  {
    const T = load({ handler: () => NET });
    let e1 = null; await T.ctx.meetingRead_({ action: 'meeting', op: 'list', id: '901' }).catch((e) => { e1 = e; });
    t('読み取り（list）は1回だけやり直す（2回送る）', T.calls.length === 2 && !!e1, T.calls.length);
    let e2 = null; await T.ctx.meetingPost_({ action: 'meeting', op: 'save' }).catch((e) => { e2 = e; });
    t('書き込みはやり直さない（1回だけ送る）', T.calls.length === 3 && !!e2);
    let e3 = null; await T.ctx.apiGetRetry({ action: 'getResident', id: '901' }).catch((e) => { e3 = e; });
    t('入居者の読み取りも1回だけやり直す', T.calls.length === 5 && !!e3);
    t('書き込みの関数は meetingRead_ を通さない（save・setStatus・remove は writeOp_ → meetingPost_）', /return meetingPost_\(body\)\.then/.test(cutF(S, 'writeOp_')) && !/meetingRead_/.test(cutF(S, 'writeOp_')));
  }

  group('5. 描画は esc を通す');
  {
    const X = '<b>架空</b>', XE = '&lt;b&gt;架空&lt;/b&gt;';
    const T = await opened();
    const c = { id: '901', name: X, room: X, careLevel: X };
    const ok = (h) => h.indexOf('<b>架空') < 0 && h.indexOf(XE) >= 0;
    const r = row({ kind: X, count: X, conclusion: X, issues: X, items: X, content: X, place: X, author: X, sourceName: X, nextText: X, timeText: X,
      attendees: Array.from({ length: 12 }, () => ({ role: X, name: X })) });
    t('開いている方の名前・居室・介護度', ok(T.ctx.whoHtml_(c)));
    t('記録の一覧', ok(T.ctx.listHtml_([r], '', 'ok')));
    t('期限の知らせ（文と開催の理由）', ok(T.ctx.alertsHtml_([{ kind: 'x', level: 'high', text: X, reason: X }])));
    t('前回の記録', ok(T.ctx.prevHtml_(r)));
    t('入居者を選ぶ一覧', ok(T.ctx.pickerHtml_({ ok: true, residents: [{ masterId: '901', name: X, room: X, active: true }] }, { 901: { lastHeld: '2026-04-01', drafts: 1 } }, 'ok')));
    t('紙面（出席者の10名目からの続きも）', ok(T.ctx.printHtml_(c, T.ctx.recOf_(r), 'draft')) && (T.ctx.printHtml_(c, T.ctx.recOf_(r), 'draft').match(/&lt;b&gt;/g) || []).length > 20);
    t('確定した記録の表示', ok(T.ctx.viewHtml_(T.ctx.recOf_(r))));
    const e = T.ctx.newEditor_('');
    e.rec = T.ctx.recOf_(r); e.rec.content = '</textarea><b>架空</b>'; e.paste = '</textarea><script>x()</script>';
    e.parse = { warns: [X], unknown: [{ label: X, in: 'conclusion' }, { label: X, in: '' }], missing: ['author'], preamble: X };
    T.ctx.cur.name = X;
    const h = T.ctx.editorHtml_(e, T.ctx.cur);
    t('作成・手直しの欄（入力の値・textarea の中身・振り分けの知らせ）', ok(h) && h.indexOf('</textarea><b>') < 0 && h.indexOf('<script>') < 0 && h.indexOf('&lt;/textarea&gt;') >= 0);
    e.conflict = row({ conclusion: X, attendees: [{ role: X, name: X }] });
    t('ほかの端末で直された時の見比べ', ok(T.ctx.conflictHtml_(e)));
    t('振り分けの知らせ', ok(T.ctx.parseNoticeHtml_(e.parse)));
    t('サーバーの断りの文も esc して出す', ok(T.ctx.actionsHtml_(Object.assign(T.ctx.newEditor_(''), { msg: T.ctx.codeMsg_('error', { error: X }), msgKind: 'ng' }))));
  }

  group('6. 確定の前に checkFinal・利用者名の確かめ');
  {
    const seen = [];
    const spy = Object.assign({}, CALC, { checkFinal(rec, ctx) { seen.push(ctx); return CALC.checkFinal(rec, ctx); } });
    const T = await opened({ calc: spy });
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx, { sourceName: '架空 三郎' }); T.ctx.ed.touched = true;
    await T.ctx.cmFinal_(); await settle();
    t('利用者名が合わない：送らない（0回）', T.sent().length === 0, T.ops());
    t('合わない理由を出す', /一致しません/.test(T.ctx.ed.msg), T.ctx.ed.msg);
    t('checkFinal を通している（ctx.residentOk=false・ctx.today は今日）', seen.length === 1 && seen[0].residentOk === false && seen[0].today === TODAY, seen);
    t('赤い帯と「原本で確かめた」の印を出す', /nb-ng/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)) && /原本で、この方の会議の記録だと確かめた/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)));
    T.ctx.setField_('nameChecked', true);
    await T.ctx.cmFinal_(); await settle();
    /* 確定の後の summary は札の件数の数え直しの読み取り（2026-11-13 反証レビュー 低）。書く操作の順は今までどおり */
    t('確かめの印を付けると確定できる（保存→確定の順に送る）', JSON.stringify(T.ops().filter((o) => o !== 'summary')) === JSON.stringify(['save', 'list', 'setStatus', 'list']) || JSON.stringify(T.ops().filter((o) => o !== 'list' && o !== 'summary')) === JSON.stringify(['save', 'setStatus']), T.ops());
    const sv = T.meetCalls().find((c) => c.body.op === 'save'), st = T.meetCalls().find((c) => c.body.op === 'setStatus');
    t('確定は保存で返った番号と版で送る（status:final）', st && st.body.status === 'final' && st.body.meetingId === 'M20261023090000' + '0001' && st.body.baseRev === 1 && st.body.name === '架空 一郎', st && st.body);
    t('保存の本文の nameChecked は真偽の true', sv && sv.body.rec.nameChecked === true);
    t('確定した後は表示だけ（確定した記録）', T.ctx.ed.view === true && T.ctx.ed.status === 'final');
  }
  {
    const dupe = { v: 1, residents: ROSTER.residents.concat([{ masterId: '904', name: '架空　一郎', room: '104', active: false }]) };
    const T = await opened({ roster: dupe });
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx); T.ctx.ed.touched = true;
    t('同じ名前の方が名簿に2人（退去した方を含む）：一致にしない（reason dupe）', T.ctx.nameState_('架空 一郎').reason === 'dupe' && T.ctx.residentOk_(T.ctx.ed.rec) === false);
    await T.ctx.cmFinal_(); await settle();
    t('同じ名前の方が2人：確かめの印が無ければ送らない', T.sent().length === 0 && /一致しません/.test(T.ctx.ed.msg));
    T.ctx.setField_('nameChecked', true);
    await T.ctx.cmFinal_(); await settle();
    t('確かめの印を付けると送る', T.ops().filter((o) => o !== 'list' && o !== 'summary').join() === 'save,setStatus', T.ops());
  }
  {
    const T = await opened({ roster: null });
    T.ls.m.delete('su_residents_common'); T.ctx.roster = T.ctx.readRoster_();
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx); T.ctx.ed.touched = true;
    t('名簿が読めない時は、名前が同じでも一致にしない（noRoster）', T.ctx.nameState_('架空 一郎').reason === 'noRoster');
    await T.ctx.cmFinal_(); await settle();
    t('名簿が読めない時は確かめの印が無ければ送らない', T.sent().length === 0);
    const U = await opened({ roster: { v: 1, residents: [{ masterId: '902', name: '架空 二郎', active: true }] } });
    t('名簿に開いている方がいない時も一致にしない', U.ctx.nameState_('架空 一郎').ok === false);
  }
  {
    const T = await opened();
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx, { sourceName: '架空 三郎' }); T.ctx.setField_('nameChecked', true);
    T.ctx.setField_('sourceName', '架空 四郎');
    t('議事録の利用者名を書き換えたら「確かめた」印を外す', T.ctx.ed.rec.nameChecked === false && T.ctx.ed.nameNote === true);
    T.ctx.setField_('nameChecked', true);
    const res = CALC.parse('◆利用者名：架空 五郎\n◆開催日：2026/04/01');
    T.ctx.applyParse_(T.ctx.ed, res);
    t('振り分けで利用者名が変わった時も印を外す', T.ctx.ed.rec.nameChecked === false && T.ctx.ed.rec.sourceName === '架空 五郎');
  }
  {
    const T = await opened({ answer: false });
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx, { issues: '', place: '' }); T.ctx.ed.touched = true;
    await T.ctx.cmFinal_(); await settle();
    const a = T.cnt.ask[T.cnt.ask.length - 1];
    t('確定は確かめの一言を挟み、warns をそこに出す', a && /確定しますか/.test(a.title) && a.lines.some((l) => /残された課題/.test(l)) && a.lines.some((l) => /開催場所/.test(l)), a);
    t('「やめる」なら送らない', T.sent().length === 0);
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx, { heldDate: CALC.todayJST(Date.now() + 3 * 86400000) });
    T.cnt.ask.length = 0;
    await T.ctx.cmFinal_(); await settle();
    t('開催日が今日より後なら、確かめの前に止める', T.cnt.ask.length === 0 && /今日より後/.test(T.ctx.ed.msg));
  }

  group('7. 保存の前に checkSave');
  {
    let n = 0;
    const spy = Object.assign({}, CALC, { checkSave(rec) { n++; return CALC.checkSave(rec); } });
    const T = await opened({ calc: spy });
    await T.ctx.openNew_('');
    T.ctx.ed.rec.conclusion = 'あ'.repeat(3001); T.ctx.ed.touched = true;
    await T.ctx.cmSave_(); await settle();
    t('上限（結論 3000 字）を超えた欄は送らない', T.sent().length === 0 && /3000/.test(T.ctx.ed.msg) && n === 1, T.ctx.ed.msg);
    T.ctx.ed.rec.conclusion = '架空の結論';
    T.ctx.ed.rec.attendees = Array.from({ length: 21 }, (_, i) => ({ role: '架空', name: '架空' + i }));
    await T.ctx.cmSave_(); await settle();
    t('21名以上の出席者は送らない', T.sent().length === 0 && /20 名まで/.test(T.ctx.ed.msg), T.ctx.ed.msg);
    T.ctx.ed.rec.attendees = [{ role: '架空', name: 'い'.repeat(41) }];
    await T.ctx.cmSave_(); await settle();
    t('出席者の氏名が 40 字を超えたら送らない', T.sent().length === 0 && /40 字まで/.test(T.ctx.ed.msg));
    T.ctx.ed.rec.attendees = [{ role: '架空', name: '架空' }];
    await T.ctx.cmSave_(); await settle();
    t('直せば送る（下書き保存）', T.ops().filter((o) => o !== 'list').join() === 'save');
    t('「残り何字」を出し、切り詰めない', T.ctx.cntText_('conclusion', 'あ'.repeat(3005)).ng === true && /5 字超えています/.test(T.ctx.cntText_('conclusion', 'あ'.repeat(3005)).t) && T.ctx.cntText_('place', 'あい').t === '残り 98 字');
  }

  group('8. clientKey は送り直しても変わらない・直す時は変えた欄だけ');
  {
    let fails = 1;
    const T = await opened({ gas: { save: (b) => (fails-- > 0 ? NET : gas()(b)) } });
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx); T.ctx.ed.touched = true;
    const key0 = T.ctx.ed.clientKey;
    await T.ctx.cmSave_(); await settle();
    t('通信が切れた → 一覧を取り直して「保存できませんでした」（自動でやり直さない）', /保存できませんでした/.test(T.ctx.ed.msg) && T.ops().join() === 'list,save,list' && T.ctx.ed.mode === 'new', [T.ctx.ed.msg, T.ops()]);
    await T.ctx.cmSave_(); await settle();
    const saves = T.meetCalls().filter((c) => c.body.op === 'save');
    t('送り直しても同じ clientKey（同じ下書きを2行にしない）', saves.length === 2 && saves[0].body.clientKey === key0 && saves[1].body.clientKey === key0, saves.map((s) => s.body.clientKey));
    t('clientKey は英数字と - _ の 8〜40 字', /^[0-9A-Za-z_-]{8,40}$/.test(key0), key0);
    t('新しい記録の本文は {op:save, id, name, rec, clientKey}（名前の by は送らない）', Object.keys(saves[0].body).sort().join() === ['action', 'clientKey', 'id', 'name', 'op', 'rec', 'token'].sort().join() && saves[0].body.name === '架空 一郎');
    t('保存できたら直す記録になり、送信の印はもう使わない', T.ctx.ed.mode === 'edit' && T.ctx.ed.clientKey === '' && /保存しました/.test(T.ctx.ed.msg));
    const k1 = T.ctx.newEditor_('').clientKey, k2 = T.ctx.newEditor_('').clientKey;
    t('「新しい記録」を開くたびに別の clientKey', k1 !== k2);
  }
  {
    let key = '';
    const T = await opened({ gas: { save: (b) => { key = b.clientKey; return NET; }, list: () => ({ ok: true, rows: key ? [row({ meetingId: 'M-SAVED', status: 'draft', clientKey: key, rev: 1 })] : [] }) } });
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx); T.ctx.ed.touched = true;
    T.ctx.setField_('conclusion', '架空の結論（あとで直した）');
    await T.ctx.cmSave_(); await settle();
    t('通信が切れたが一覧に同じ clientKey の行がある → 「保存されていました」', /保存されていました/.test(T.ctx.ed.msg) && T.ctx.ed.mode === 'edit' && T.ctx.ed.meetingId === 'M-SAVED', T.ctx.ed.msg);
    t('同じ保存を自動でやり直さない（save は1回）', T.ops().filter((o) => o === 'save').length === 1);
    t('入力は消さずに残す', T.ctx.ed.rec.conclusion === '架空の結論（あとで直した）');
  }
  {
    const T = await opened({ gas: { save: (b) => ({ ok: true, existing: true, record: row({ meetingId: 'M-EX', status: 'draft', rev: 1, clientKey: b.clientKey, conclusion: '前に送った結論' }) }) } });
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx, { conclusion: '今の結論' }); T.ctx.ed.touched = true;
    await T.ctx.cmSave_(); await settle();
    t('existing:true は「前に送った分が保存されていた」として扱い、今の入力との違いは残す', /前に送った分が保存されていました/.test(T.ctx.ed.msg) && T.ctx.ed.meetingId === 'M-EX' && T.ctx.ed.rec.conclusion === '今の結論' && T.ctx.isDirty_(T.ctx.ed));
  }
  {
    const T = await opened({ gas: { save: () => ({ ok: false, code: 'deleted', error: '取り消されています' }) } });
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx); T.ctx.ed.touched = true;
    const key0 = T.ctx.ed.clientKey;
    await T.ctx.cmSave_(); await settle();
    t('code deleted：「この下書きは取り消されています。新しい記録として開き直してください」', T.ctx.ed.msg === 'この下書きは取り消されています。新しい記録として開き直してください', T.ctx.ed.msg);
    t('clientKey を作り直して新しい記録として開き直す（入力は残す）', T.ctx.ed.mode === 'new' && T.ctx.ed.clientKey !== key0 && /^[0-9A-Za-z_-]{8,40}$/.test(T.ctx.ed.clientKey) && T.ctx.ed.rec.conclusion === '架空の結論');
  }
  {
    const R = row({ meetingId: 'M-EDIT', status: 'draft', rev: 4 });
    const T = await opened({ gas: { list: () => ({ ok: true, rows: [R] }) } });
    await T.ctx.openMeeting_('M-EDIT', false);
    t('開いただけでは何も送らない（変わった所なし）', T.ctx.saveBody_(T.ctx.ed, T.ctx.cur) === null);
    T.ctx.setField_('conclusion', '架空の結論（直した）');
    let b = T.ctx.saveBody_(T.ctx.ed, T.ctx.cur);
    t('直す時は rec に変えた欄だけ（結論だけ）', JSON.stringify(Object.keys(b.rec)) === '["conclusion"]' && b.meetingId === 'M-EDIT' && b.baseRev === 4 && !('clientKey' in b), b);
    T.ctx.setField_('sourceName', '架空　一郎');
    b = T.ctx.saveBody_(T.ctx.ed, T.ctx.cur);
    t('利用者名を直したら「確かめた」印も一緒に送る', Object.keys(b.rec).sort().join() === 'conclusion,nameChecked,sourceName' && b.rec.nameChecked === false, b.rec);
    T.ctx.ed.rec.attendees.push({ role: '', name: '' });
    t('空の出席者の行は「変わった所」にしない', !('attendees' in T.ctx.saveBody_(T.ctx.ed, T.ctx.cur).rec));
    T.ctx.ed.rec.attendees.push({ role: '家族', name: '架空 家族' });
    t('出席者を足したら出席者の表ごと送る', T.ctx.saveBody_(T.ctx.ed, T.ctx.cur).rec.attendees.length === 2);
    T.ctx.ed.rec = T.ctx.recOf_(R);
    await T.ctx.cmSave_(); await settle();
    t('変わった所が無ければ送らない', T.meetCalls().filter((c) => c.body.op === 'save').length === 0 && /変わった所はありません/.test(T.ctx.ed.msg));
  }
  {
    /* 直した記録で届いたか分からない時：版が上がり、送った値が入っていれば保存されていた・違えばほかの端末の手直し */
    const R = row({ meetingId: 'M-UN', status: 'draft', rev: 4 });
    let listRow = R;
    const T = await opened({ gas: { list: () => ({ ok: true, rows: [listRow] }), save: () => ({ ok: false, code: 'unknown', unknown: true, error: 'x' }) } });
    await T.ctx.openMeeting_('M-UN', false);
    T.ctx.setField_('conclusion', '架空の結論A');
    listRow = Object.assign({}, R, { rev: 5, conclusion: '架空の結論A' });
    await T.ctx.cmSave_(); await settle();
    t('unknown → 版が上がり送った値が入っている → 保存されていました', /保存されていました/.test(T.ctx.ed.msg) && T.ctx.ed.baseRev === 5, T.ctx.ed.msg);
    T.ctx.setField_('conclusion', '架空の結論B');
    listRow = Object.assign({}, R, { rev: 6, conclusion: '別の端末の結論' });
    await T.ctx.cmSave_(); await settle();
    t('unknown → 版が上がったが値が違う → ほかの端末で直された（入力は残す）', !!T.ctx.ed.conflict && T.ctx.ed.rec.conclusion === '架空の結論B', T.ctx.ed.msg);
    const U = await opened({ gas: { list: () => ({ ok: true, rows: [R] }), save: () => NET } });
    await U.ctx.openMeeting_('M-UN', false);
    U.ctx.setField_('conclusion', '架空の結論C');
    await U.ctx.cmSave_(); await settle();
    t('通信の失敗 → 版が同じ → 保存できませんでした', /保存できませんでした/.test(U.ctx.ed.msg) && U.ctx.ed.baseRev === 4);
  }
  {
    const R = row({ meetingId: 'M-CF', status: 'draft', rev: 4 });
    const cur = row({ meetingId: 'M-CF', status: 'draft', rev: 5, conclusion: '別の端末の結論' });
    const T = await opened({ gas: { list: () => ({ ok: true, rows: [R] }), save: () => ({ ok: false, code: 'conflict', conflict: true, current: cur, error: 'x' }) } });
    await T.ctx.openMeeting_('M-CF', false);
    T.ctx.setField_('conclusion', '自分の結論');
    await T.ctx.cmSave_(); await settle();
    t('conflict：「ほかの端末で直されました」・今の記録を横に並べ、自分の入力は残す', /ほかの端末で直されました/.test(T.ctx.ed.msg) && T.ctx.ed.conflict.rev === 5 && T.ctx.ed.rec.conclusion === '自分の結論' &&
      /今の記録で開き直す/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)) && /別の端末の結論/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)));
    const before = T.meetCalls().length;
    await T.ctx.cmSave_(); await settle();
    t('見比べの間は保存を送らない', T.meetCalls().length === before);
    await T.ctx.reopenCurrent_(); await settle();
    t('「今の記録で開き直す」で今の版から開き直す', T.ctx.ed.baseRev === 5 && T.ctx.ed.conflict === null && T.ctx.ed.rec.conclusion === '別の端末の結論');
  }
  {
    /* 同じ保存が2回届いた（通信が切れた後にブラウザが送り直した等）：conflict でも、今の記録に送った値が入っていれば保存されていた扱い */
    const R = row({ meetingId: 'M-RT', status: 'draft', rev: 4 });
    let sentRec = null;
    const T = await opened({ gas: { list: () => ({ ok: true, rows: [R] }), save: (b) => { sentRec = b.rec; return { ok: false, code: 'conflict', conflict: true, error: 'x',
      current: Object.assign({}, R, b.rec, { rev: 5, place: '別の端末で直した場所' }) }; } } });
    await T.ctx.openMeeting_('M-RT', false);
    T.ctx.setField_('conclusion', '架空の結論（2回届いた）');
    await T.ctx.cmSave_(); await settle();
    t('conflict でも今の記録に送った値が入っていれば「保存されていました」', /保存されていました/.test(T.ctx.ed.msg) && T.ctx.ed.conflict === null && T.ctx.ed.baseRev === 5, T.ctx.ed.msg);
    t('その時は今の記録を土台にし、ほかの端末が直した欄を古い入力で上書きしない', T.ctx.ed.rec.place === '別の端末で直した場所' && T.ctx.isDirty_(T.ctx.ed) === false && sentRec && Object.keys(sentRec).join() === 'conclusion');
  }

  group('9. 知らせの「臨時の会議を記録」');
  {
    const T = await opened();
    const h = T.ctx.alertsHtml_([{ kind: 'careChange', level: 'high', reason: '区分変更', text: '区分変更の前後に会議の記録がありません' }, { kind: 'interval', level: 'mid', reason: '', text: '間もなく6か月' }]);
    t('reason がある知らせの横に「臨時の会議を記録」', /data-act="extra" data-reason="区分変更"[^>]*>臨時の会議を記録<\/button>/.test(h) && (h.match(/臨時の会議を記録<\/button>/g) || []).length === 1, h);
    t('強い・中・お知らせを文字と記号で示す（色だけに頼らない）', /⚠ 急ぎ/.test(h) && /● 時期/.test(h) && /ℹ お知らせ/.test(T.ctx.alertsHtml_([{ level: 'info', text: 'x', reason: '' }])));
    const fakeBtn = { getAttribute: (k) => (k === 'data-reason' ? '区分変更' : null) };
    T.ctx.onAlertsClick_({ target: { closest: (sel) => (sel === '[data-act="extra"]' ? fakeBtn : null) } });
    await settle();
    t('押すと、開催の理由が選ばれた状態で新しい記録が開く', T.ctx.ed && T.ctx.ed.mode === 'new' && T.ctx.ed.rec.kind === '区分変更');
    t('欄の「開催の理由」で選ばれている', /<option value="区分変更" selected>/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)));
    t('理由を選んだだけでは「未保存の入力」にしない', T.ctx.isDirty_(T.ctx.ed) === false);
    await T.ctx.openNew_('<b>架空</b>');
    t('決まりに無い理由は選ばない', T.ctx.ed.rec.kind === '');
  }
  {
    const T = await opened({ answer: false });
    await T.ctx.openNew_('');
    T.ctx.setField_('content', '書きかけの架空の内容');
    const e0 = T.ctx.ed;
    await T.ctx.openNew_('退院・退所');
    t('書きかけがある時は確かめ、やめたら移らない', T.ctx.ed === e0 && T.cnt.ask.some((a) => /保存していない入力/.test(a.title)));
    const ev = { prevented: false, preventDefault() { this.prevented = true; } };
    T.ctx.onBeforeUnload_(ev);
    t('書きかけがある時は beforeunload で止める', ev.prevented === true);
    const ev2 = { prevented: false, preventDefault() { this.prevented = true; } };
    T.ctx.ed = null; T.ctx.onBeforeUnload_(ev2);
    t('書きかけが無ければ止めない', ev2.prevented === false);
  }
  {
    const T = await opened();
    const c = Object.assign({}, T.ctx.cur, { careCertStart: daysAgo(10), careCertEnd: '2099-12-31', careLevelHistory: [{ note: '区分変更（自動記録）', changedAt: daysAgo(5) }] });
    const a = T.ctx.alertsFor_(c, [], TODAY), kinds = a.map((x) => x.kind);
    t('認定の始まりと区分変更が両方出る時は、区分変更だけを出す', kinds.indexOf('careChange') >= 0 && kinds.indexOf('certStart') < 0, kinds);
    const b = T.ctx.alertsFor_(Object.assign({}, c, { careLevelHistory: [] }), [], TODAY).map((x) => x.kind);
    t('区分変更が無ければ認定の始まりは出す', b.indexOf('certStart') >= 0, b);
  }

  group('10. 応答の読み分けは ok と code だけ');
  {
    const T = load();
    const C = T.ctx.classify_;
    t('code があれば error の文に関係なく code で分ける', C({ ok: false, code: 'conflict', error: '保存しました' }) === 'conflict' && C({ ok: false, code: 'busy', error: 'deleted' }) === 'busy');
    t('ok===true だけが成功（error が付いていても）', C({ ok: true, error: 'conflict' }) === 'ok' && C({ ok: 'true' }) === 'error' && C({ ok: 1 }) === 'error');
    t('code の無い断り・知らない code は「受け付けなかった」', C({ error: 'conflict' }) === 'error' && C({ ok: false, code: 'nope' }) === 'error' && C(null) === 'error');
    const body = S.replace(cutF(S, 'parseJson'), '').replace(cutF(S, 'codeMsg_'), '').replace(cutF(S, 'lateRpc_'), '');
    t('error の文を読むのは表示の codeMsg_ と入居者の読み取りの parseJson と、共通 DB の答えを code に移す lateRpc_ だけ', !/\.error\b/.test(body) && !/\['error'\]/.test(body), (body.match(/.{30}\.error\b.{10}/g) || []));
  }
  {
    const T = await opened({ gas: { save: () => ({ ok: false, code: 'busy', error: 'conflict deleted 保存しました' }) } });
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx); T.ctx.ed.touched = true;
    const key0 = T.ctx.ed.clientKey;
    await T.ctx.cmSave_(); await settle();
    t('busy の断りは文に「conflict」「deleted」があっても busy として出す', T.ctx.ed.msg === T.ctx.CODE_MSG.busy && T.ctx.ed.conflict === null && T.ctx.ed.clientKey === key0 && T.ctx.ed.mode === 'new');
  }
  {
    const T = await opened({ gas: { save: () => ({ ok: false, code: 'head_mismatch', error: 'x' }) } });
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx); T.ctx.ed.touched = true;
    await T.ctx.cmSave_(); await settle();
    const n = T.meetCalls().length;
    await T.ctx.cmSave_(); await T.ctx.cmFinal_(); await settle();
    t('head_mismatch：「記録のタブの列が変わっています。管理者に知らせてください」と出し、書く操作を止める', T.ctx.writeStop === true && T.meetCalls().length === n &&
      /記録のタブの列が変わっています。管理者に知らせてください/.test(T.ctx.actionsHtml_(T.ctx.ed)) && / data-act="save" disabled/.test(T.ctx.actionsHtml_(T.ctx.ed)));
    const U = await opened({ gas: { list: () => ({ ok: false, code: 'head_mismatch', error: 'x' }) } });
    t('一覧の取得で head_mismatch でも書く操作を止める', U.ctx.writeStop === true && U.ctx.listState === 'head');
    const V = await opened({ gas: { save: () => ({ error: '認証エラー' }) } });
    await V.ctx.openNew_('');
    V.ctx.ed.rec = fullRec(V.ctx); V.ctx.ed.touched = true;
    await V.ctx.cmSave_(); await settle();
    t('code の無い断り（認証エラーなど）は文をそのまま見せる（届いたか分からない扱いにしない）', /サーバーが受け付けませんでした：認証エラー/.test(V.ctx.ed.msg) && V.ops().filter((o) => o === 'list').length === 1);
  }

  group('11. 直し（反証レビューとヘッドレス検収の指摘・2026-10-23）');
  {
    /* (1) 新しい記録：existing で返った行の版が 1 より大きい＝ほかの端末で手が入った → 並べた表示（黙って差分で戻さない） */
    const T = await opened({ gas: { save: (b) => ({ ok: true, existing: true, record: row({ meetingId: 'M-EX2', status: 'draft', rev: 3, clientKey: b.clientKey, conclusion: 'ほかの端末で直した結論' }) }) } });
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx, { conclusion: '自分の結論' }); T.ctx.ed.touched = true;
    await T.ctx.cmSave_(); await settle();
    const h = T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur);
    t('(1) existing で版が 1 より大きい → 「ほかの端末で直されました」の並べた表示', !!T.ctx.ed.conflict && T.ctx.ed.msg === T.ctx.CODE_MSG.conflict && /ほかの端末で直した結論/.test(h) && /今の記録で開き直す/.test(h), T.ctx.ed.msg);
    t('(1) 自分の入力は残し、保存・確定は止める', T.ctx.ed.rec.conclusion === '自分の結論' && / data-act="save" disabled/.test(h) && / data-act="final" disabled/.test(h));
    const n = T.sent().length;
    await T.ctx.cmSave_(); await T.ctx.cmFinal_(); await settle();
    t('(1) 並べた表示の間は送らない（ほかの端末の手直しを差分で戻さない）', T.sent().length === n);
    const U = await opened({ gas: { save: (b) => ({ ok: true, existing: true, record: row({ meetingId: 'M-EX1', status: 'draft', rev: 1, clientKey: b.clientKey, conclusion: '前に送った結論' }) }) } });
    await U.ctx.openNew_('');
    U.ctx.ed.rec = fullRec(U.ctx, { conclusion: '今の結論' }); U.ctx.ed.touched = true;
    await U.ctx.cmSave_(); await settle();
    t('(1) 版が 1 のまま（誰も手を入れていない）なら従来どおり「前に送った分が保存されていました」', !U.ctx.ed.conflict && /前に送った分が保存されていました/.test(U.ctx.ed.msg));
    let key = '';
    const V = await opened({ gas: { save: (b) => { key = b.clientKey; return NET; }, list: () => ({ ok: true, rows: key ? [row({ meetingId: 'M-UN2', status: 'draft', rev: 2, clientKey: key, conclusion: 'ほかの端末で直した結論' })] : [] }) } });
    await V.ctx.openNew_('');
    V.ctx.ed.rec = fullRec(V.ctx, { conclusion: '自分の結論' }); V.ctx.ed.touched = true;
    await V.ctx.cmSave_(); await settle();
    t('(1) 一覧の読み直しで見つけた行の版が 1 より大きい時も並べた表示（savedAfter_）', !!V.ctx.ed.conflict && V.ctx.ed.meetingId === 'M-UN2' && V.ctx.ed.rec.conclusion === '自分の結論' && !/保存されていました/.test(V.ctx.ed.msg));
  }
  {
    /* (2) 確定でぶつかった時：今の行が final でも、中身が押した時に確かめていた記録と違えば並べた表示 */
    const R = row({ meetingId: 'M-F2', status: 'draft', rev: 4 });
    const T = await opened({ gas: { list: () => ({ ok: true, rows: [R] }), setStatus: () => ({ ok: false, code: 'conflict', error: 'x', current: Object.assign({}, R, { status: 'final', rev: 5, conclusion: 'ほかの端末の結論' }) }) } });
    await T.ctx.openMeeting_('M-F2', false);
    T.ctx.setField_('sourceName', '架空 一郎');
    await T.ctx.cmFinal_(); await settle();
    t('(2) final でぶつかり中身が違う → 並べた表示（「確定されていました」と出さない）', !!T.ctx.ed.conflict && !/確定されていました/.test(T.ctx.ed.msg) && T.ctx.ed.msg === T.ctx.CODE_MSG.conflict, T.ctx.ed.msg);
    const U = await opened({ gas: { list: () => ({ ok: true, rows: [R] }), setStatus: () => ({ ok: false, code: 'conflict', error: 'x', current: Object.assign({}, R, { status: 'final', rev: 5 }) }) } });
    await U.ctx.openMeeting_('M-F2', false);
    await U.ctx.cmFinal_(); await settle();
    t('(2) 中身が同じで final なら「確定されていました」', /確定されていました/.test(U.ctx.ed.msg) && U.ctx.ed.view === true && !U.ctx.ed.conflict, U.ctx.ed.msg);
    let st = 0;
    const V = await opened({ gas: { list: () => ({ ok: true, rows: [st ? Object.assign({}, R, { status: 'final', rev: 5, items: 'ほかの端末の項目' }) : R] }), setStatus: () => { st = 1; return NET; } } });
    await V.ctx.openMeeting_('M-F2', false);
    await V.ctx.cmFinal_(); await settle();
    t('(2) 確定の通信が切れ、一覧の行が final でも中身が違う → 並べた表示', !!V.ctx.ed.conflict && !/確定されていました/.test(V.ctx.ed.msg));
    const W = await opened({ gas: { list: () => ({ ok: true, rows: [R] }), save: (b) => ({ ok: false, code: 'conflict', error: 'x', current: Object.assign({}, R, b.rec, { status: 'final', rev: 6 }) }) } });
    await W.ctx.openMeeting_('M-F2', false);
    W.ctx.setField_('conclusion', '架空の結論（確定の前に直した）');
    await W.ctx.cmFinal_(); await settle();
    const wh = W.ctx.editorHtml_(W.ctx.ed, W.ctx.cur);
    t('(2) 確定の流れの保存で、行がすでに final → 並べた表示（確定ボタンの無い画面で「もう一度『確定』を」と出さない）',
      !!W.ctx.ed.conflict && !/もう一度「確定」/.test(W.ctx.ed.msg) && /今の記録で開き直す/.test(wh) && !W.sent().some((c) => c.body.op === 'setStatus'), W.ctx.ed.msg);
  }
  {
    /* (3) 「◆利用者名」の無い議事録を貼り直す → 名前を空にし、印を外し、帯を赤にする。残る欄は確かめの窓に並べる */
    const T = await opened();
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx, { sourceName: '架空 三郎' }); T.ctx.setField_('nameChecked', true);
    T.el('cm-paste').value = '◆開催日：2026/04/01\n◆結論：貼り直した結論';
    await T.ctx.cmParse_(); await settle();
    const a = T.cnt.ask[T.cnt.ask.length - 1] || { lines: [] };
    t('(3) 利用者名の行が無い → 名前を空にし「確かめた」印を外す', T.ctx.ed.rec.sourceName === '' && T.ctx.ed.rec.nameChecked === false && T.ctx.nameState_('').reason === 'empty');
    t('(3) 名前の帯を赤にする', /nb-ng/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)) && /議事録の利用者名が空です/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)));
    t('(3) 確かめの窓に「貼った文章に無いため、前の内容のまま残る欄：…」を並べる（消さない）', a.lines.some((l) => /^貼った文章に無いため、前の内容のまま残る欄：/.test(l) && /作成担当者/.test(l) && /出席者/.test(l) && !/結論/.test(l)) &&
      a.lines.some((l) => /利用者名（貼った文章に無いため空にします）/.test(l)) && T.ctx.ed.rec.author === '架空 担当' && T.ctx.ed.rec.conclusion === '貼り直した結論', a.lines);
  }
  {
    /* (4) 表示中・取り消す・下書きへ戻すで deleted → 新しい記録に化けさせず閉じる */
    const R = row({ meetingId: 'M-DEL', status: 'final', rev: 7 });
    const T = await opened({ gas: { list: () => ({ ok: true, rows: [R] }), setStatus: () => ({ ok: false, code: 'deleted', error: 'x' }) } });
    await T.ctx.openMeeting_('M-DEL', false);
    await T.ctx.cmToDraft_(); await settle();
    t('(4) 表示中の記録で deleted → 新しい記録に化けない（閉じる）', T.ctx.ed === null && T.ss.getItem('cm_open_meeting') === null);
    t('(4) 「この記録はほかの端末で取り消されていました」と出し、一覧を取り直す', /この記録はほかの端末で取り消されていました/.test(T.ctx.editorHtml_(null, T.ctx.cur)) && T.ops().filter((o) => o === 'list').length >= 2);
    const U = await opened({ gas: { list: () => ({ ok: true, rows: [R] }), remove: () => ({ ok: false, code: 'deleted', error: 'x' }) } });
    await U.ctx.openMeeting_('M-DEL', false);
    await U.ctx.cmRemove_(); await settle();
    t('(4) 取り消すで deleted → 閉じる（新しい記録にしない）', U.ctx.ed === null);
    const D = row({ meetingId: 'M-DD', status: 'draft', rev: 2 });
    const W = await opened({ gas: { list: () => ({ ok: true, rows: [D] }), save: () => ({ ok: false, code: 'deleted', error: 'x' }) } });
    await W.ctx.openMeeting_('M-DD', false);
    W.ctx.setField_('conclusion', '直している結論');
    await W.ctx.cmSave_(); await settle();
    t('(4) 下書きを直している最中の保存で deleted だけは、入力を残して新しい記録として開き直す', W.ctx.ed && W.ctx.ed.mode === 'new' && W.ctx.ed.rec.conclusion === '直している結論');
    let gone = false;
    const X = await opened({ gas: { list: () => ({ ok: true, rows: gone ? [] : [Object.assign({}, D)] }), setStatus: () => { gone = true; return NET; } } });
    await X.ctx.openMeeting_('M-DD', false);
    await X.ctx.cmFinal_(); await settle();
    t('(4) 確定の通信が切れ、一覧から消えていた → 閉じる（新しい記録にしない）', X.ctx.ed === null);
  }
  {
    /* (5) 1行の欄の改行 */
    const T = await opened();
    await T.ctx.openNew_('');
    T.ctx.applyParse_(T.ctx.ed, CALC.parse('◆利用者名：架空\n一郎\n◆開催場所：架空の\n会議室\n◆次回の開催時期：\n6か月後\nまたは状態の変化時'));
    t('(5) 振り分けで1行の欄に入る値は、改行を空白1つにする', T.ctx.ed.rec.place === '架空の 会議室' && T.ctx.ed.rec.nextText === '6か月後 または状態の変化時' && T.ctx.ed.rec.sourceName === '架空 一郎', T.ctx.ed.rec);
    T.ctx.setField_('author', '架空\n\n担当');
    const b = T.ctx.saveBody_(T.ctx.ed, T.ctx.cur);
    t('(5) 手で入れた値も保存の前に同じ扱い', b.rec.author === '架空 担当');
    t('(5) 紙も同じ値', /<td>架空の 会議室<\/td>/.test(T.ctx.printHtml_(T.ctx.cur, T.ctx.ed.rec, 'draft')));
    t('(5) 複数行の欄（結論など）は改行のまま', T.ctx.sendRec_({ conclusion: 'a\nb' }).conclusion === 'a\nb');
  }
  {
    /* (6) 貼っただけで未保存 */
    const T = await opened({ answer: false });
    await T.ctx.openNew_('');
    t('(6) 開いただけは未保存ではない', T.ctx.isDirty_(T.ctx.ed) === false);
    T.ctx.onEdInput_({ target: { id: 'cm-paste', value: '◆結論：貼っただけ', getAttribute() { return null; }, style: {} } });
    t('(6) 貼り付け欄に文字を貼った時点で未保存の入力に数える', T.ctx.isDirty_(T.ctx.ed) === true);
    const e0 = T.ctx.ed;
    await T.ctx.openNew_('');
    t('(6) 別の記録へ移る時に確かめる（やめたら移らない）', T.ctx.ed === e0 && T.cnt.ask.some((x) => /保存していない入力/.test(x.title)));
    const R = row({ meetingId: 'M-P', status: 'draft', rev: 2 });
    const U = await opened({ gas: { list: () => ({ ok: true, rows: [R] }) } });
    await U.ctx.openMeeting_('M-P', false);
    U.ctx.ed.paste = '◆結論：貼っただけ';
    t('(6) 下書きを直している時も、貼っただけで未保存', U.ctx.isDirty_(U.ctx.ed) === true);
  }
  {
    /* (7) 記録した人：by を送らず、ログイン中だけ証明（accessToken）を添える */
    const T = await opened();
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx); T.ctx.ed.touched = true;
    await T.ctx.cmSave_(); await settle();
    const b = T.sent()[0] && T.sent()[0].body;
    t('(7) ログインの印が無い時は su-auth を読み込まない', T.cnt.created.length === 0 && T.ctx.cmHasLogin_() === false);
    t('(7) ログインの印が無い時は accessToken を付けず、by も送らない', b && !('accessToken' in b) && !('by' in b), b && Object.keys(b));
    const U = await opened();
    U.ls.m.set('sb-kakuu-auth-token', '{}');
    U.ctx.window.SUAuth = { client() { return { auth: { getSession() { return Promise.resolve({ data: { session: { access_token: 'aaa.bbb.ccc' } } }); } } }; } };
    await U.ctx.openNew_('');
    U.ctx.ed.rec = fullRec(U.ctx); U.ctx.ed.touched = true;
    await U.ctx.cmSave_(); await settle();
    const ub = U.sent()[0] && U.sent()[0].body;
    t('(7) ログイン中は証明を accessToken として添える（by は送らない）', ub && ub.accessToken === 'aaa.bbb.ccc' && !('by' in ub));
    const R = row({ meetingId: 'M-AT', status: 'final', rev: 3 });
    const V = await opened({ gas: { list: () => ({ ok: true, rows: [R] }) } });
    V.ls.m.set('sb-kakuu-auth-token', '{}');
    V.ctx.window.SUAuth = { client() { return { auth: { getSession() { return Promise.resolve({ data: { session: { access_token: 'ddd.eee.fff' } } }); } } }; } };
    await V.ctx.openMeeting_('M-AT', false);
    await V.ctx.cmToDraft_(); await settle();
    await V.ctx.cmRemove_(); await settle();
    t('(7) setStatus・remove にも添える', V.sent().length === 2 && V.sent().every((c) => c.body.accessToken === 'ddd.eee.fff' && !('by' in c.body)), V.sent().map((c) => c.body.op));
    const W = await opened();
    W.ls.m.set('sb-kakuu-auth-token', '{}');
    W.ctx.window.SUAuth = { client() { return { auth: { getSession() { return new Promise(() => {}); } } }; } };
    await W.ctx.openNew_('');
    W.ctx.ed.rec = fullRec(W.ctx); W.ctx.ed.touched = true;
    await W.ctx.cmSave_(); await settle();
    t('(7) 証明が3秒で返らなければ添えずに送る', W.sent().length === 1 && !('accessToken' in W.sent()[0].body));
    t('(7) 証明は端末に控えない', [T, U, V, W].every((x) => x.writes.every((w) => w[2] === 'cm_open_meeting' || cmDueW(w))));
    t('(7) 画面に by・CM_BY が残っていない', !/CM_BY|\bby:/.test(S));
    t('(7) 3秒で諦める・ログインの印の形は入居者マスタと同じ', /setTimeout\(function\(\)\{ ok\(''\); \}, 3000\)/.test(cutF(S, 'cmAccessToken_')) && /\^sb-\[a-z0-9\]\+-auth-token\$/.test(cutF(S, 'cmHasLogin_')));
  }
  {
    /* (8) 紙の出席者の表：空の枠も人が入った枠と同じ高さ（空白1文字を置く） */
    const T = await opened();
    const r = T.ctx.recOf_(row({ attendees: [{ role: '介護支援専門員', name: '架空 担当' }, { role: '家族', name: '架空 家族' }] }));
    const h = T.ctx.printHtml_(T.ctx.cur, r, 'final');
    const cells = h.match(/<td class="pv-ac">[^<]*<\/td>/g) || [];
    t('(8) 出席者の枠は3段×3組（18枠）', cells.length === 18, cells.length);
    t('(8) 空の枠（14枠）には空白1文字を置き、段が潰れない', cells.filter((c) => c === '<td class="pv-ac">&nbsp;</td>').length === 14);
  }

  group('ほか: 下書きへ戻す・取り消す（理由・確かめ）');
  {
    const R = row({ meetingId: 'M-FIN', status: 'final', rev: 7 });
    const T = await opened({ gas: { list: () => ({ ok: true, rows: [R] }) } });
    await T.ctx.openMeeting_('M-FIN', false);
    t('確定した記録は表示だけ（下書きへ戻す・取り消す・印刷）', T.ctx.ed.view === true && /data-act="draft"/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)) && !/data-act="save"/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)));
    await T.ctx.cmToDraft_(); await settle();
    const st = T.meetCalls().find((c) => c.body.op === 'setStatus');
    t('下書きへ戻すは理由を聞いて送る（status:draft・editNote）', st && st.body.status === 'draft' && st.body.editNote === '架空の理由' && st.body.baseRev === 7, st && st.body);
    const U = await opened({ gas: { list: () => ({ ok: true, rows: [R] }) }, text: null });
    await U.ctx.openMeeting_('M-FIN', false);
    await U.ctx.cmToDraft_(); await U.ctx.cmRemove_(); await settle();
    t('理由を書かずにやめたら送らない', U.meetCalls().filter((c) => c.body.op !== 'list').length === 0);
    let gone = false;
    const V = await opened({ gas: { list: () => ({ ok: true, rows: gone ? [] : [R] }), remove: (b) => { gone = true; return { ok: true, record: row({ meetingId: b.meetingId, deleted: true, rev: 8 }) }; } } });
    await V.ctx.openMeeting_('M-FIN', false);
    await V.ctx.cmRemove_(); await settle();
    const rm = V.meetCalls().find((c) => c.body.op === 'remove');
    t('確定済みの取り消しは理由つき', rm && rm.body.editNote === '架空の理由' && rm.body.meetingId === 'M-FIN');
    t('取り消したら一覧と右側から消え、番号も端末から消す', V.ctx.ed === null && !V.ctx.meetings.some((m) => m.meetingId === 'M-FIN') && V.ss.getItem('cm_open_meeting') === null);
    const D = row({ meetingId: 'M-DR', status: 'draft', rev: 2 });
    const W = await opened({ gas: { list: () => ({ ok: true, rows: [D] }) } });
    await W.ctx.openMeeting_('M-DR', false);
    await W.ctx.cmRemove_(); await settle();
    const rm2 = W.meetCalls().find((c) => c.body.op === 'remove');
    t('下書きの取り消しは確かめだけ（理由は送らない）', rm2 && !('editNote' in rm2.body) && W.cnt.ask.some((a) => /取り消しますか/.test(a.title)));
  }

  group('12. innerHTML の全数点検（17か所・2026-10-25）');
  {
    const EVIL = '<img src=x onerror=alert(1)>', BREAK = '"><script>alert(1)</script>', ATTR = '" onmouseover="alert(1)';
    /* 実行される形が入っていないこと。esc を通った値は &lt;img … の文字になり、ここには当たらない
       （欄名の空白を詰めた「<imgsrc=…」も拾えるよう \b を付けない） */
    const unsafe = (h) => /<img/i.test(h) || /<script/i.test(h) || /["']\s*on[a-z]+\s*=/i.test(h) || /<\/textarea>\s*</i.test(h.replace(/<\/textarea>(?=<(?:span|\/div|div|button)\b)/g, ''));
    const kept = (h) => h.indexOf('&lt;img src=x onerror=alert(1)&gt;') >= 0;
    const kept2 = (h) => h.indexOf('&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;') >= 0;
    const okH = (h) => !unsafe(h) && kept(h);

    /* 全数: 代入の数と、固定文だけの代入が本当に固定文か */
    const assigns = S.split('\n').filter((l) => /\.innerHTML\s*=(?!=)/.test(l)).reduce((n, l) => n + (l.match(/\.innerHTML\s*=(?!=)/g) || []).length, 0);
    t('innerHTML への代入は37か所（増えたら点検表に足す・37 は照会の回答の一覧 paintInqEdList_・中身は esc を通す inqEdListHtml_＝27-13・32〜36 は出席できない方への照会＝26 の見本と記録の欄 paintInqPv_・中身は esc を通す inqPvHtml_、出した照会の欄 paintInq_・中身は esc を通す inqListHtml_・描けない時は空の固定文、照会の文の紙 defineInqPrint_・中身は esc を通す inqPrintHtml_・後始末は空の固定文・30〜31 は体重管理から届いた議題の候補の欄 paintWw_・中身は esc を通す wwHtml_＝25・描けない時は空の固定文・25 は録音の枠 recPaint_・中身は esc を通す recZoneHtml_・26〜27 は期限内に開いた割合の一覧の紙 defineOtPrint_・中身は esc を通す otPrintHtml_＝22-12・後始末は空の固定文・28〜29 は前回決めて反映されていない変更の欄 paintCarry_・中身は esc を通す carryHtml_＝24・描けない時は空の固定文）', assigns === 37, assigns);
    t('insertAdjacentHTML・outerHTML・document.write は使わない', !/insertAdjacentHTML|outerHTML|document\.write/.test(S));
    const fixed = [...S.matchAll(/\.innerHTML\s*=\s*('(?:[^'\\]|\\.)*')\s*;/g)].map((m) => m[1]);
    t('固定文だけの代入は16か所で、文字列に値をつないでいない（15〜16 は照会の欄と紙の空の固定文・2026-12-20）', fixed.length === 16 && fixed.every((x) => x.indexOf("'+") < 0), fixed.length);

    /* 名簿・入居者・記録・サーバーの文のすべてに入れる */
    const ROS = { v: 1, residents: [{ masterId: '901', name: EVIL, room: BREAK, active: true }, { masterId: '902', name: BREAK, room: ATTR, active: true }] };
    const bad = row({ meetingId: 'M20260401100000' + '7001', status: 'final', heldDate: '2026-04-01', kind: EVIL, count: BREAK, place: EVIL, timeText: BREAK, author: EVIL,
      sourceName: EVIL, items: EVIL, content: BREAK, conclusion: EVIL, issues: BREAK, nextText: EVIL, createdDate: EVIL,
      attendees: Array.from({ length: 11 }, (_, i) => ({ role: i % 2 ? EVIL : BREAK, name: i % 2 ? BREAK : EVIL })) });
    const badDraft = Object.assign({}, bad, { meetingId: 'M20260501100000' + '7002', status: 'draft', heldDate: '2026-05-01' });
    const RESX = { id: 901, name: EVIL, room: BREAK, careLevel: ATTR, careCertStart: '2026-04-01', careCertEnd: '2027-03-31' };
    const T = await opened({ roster: ROS, gas: { getResident: () => ({ record: JSON.parse(JSON.stringify(RESX)) }), list: () => ({ ok: true, rows: [bad, badDraft] }) } });

    /* 5 paintWho_ */
    t('5 開いている方（paintWho_→whoHtml_）：氏名・居室・介護度', okH(T.el('cm-who').innerHTML) && kept2(T.el('cm-who').innerHTML), T.el('cm-who').innerHTML);
    /* 9 paintList_ */
    t('9 記録の一覧（paintList_→listHtml_）：開催の理由・回数・結論', okH(T.el('cm-list').innerHTML) && kept2(T.el('cm-list').innerHTML), T.el('cm-list').innerHTML);
    /* 9 会議の番号（data-mid の属性）。サーバーが返した番号は一覧では形を絞らない＝守りは esc だけ（10/25 反証レビュー指摘） */
    {
      const midA = Object.assign({}, badDraft, { meetingId: ATTR, heldDate: '2026-06-01' }), midB = Object.assign({}, badDraft, { meetingId: BREAK, heldDate: '2026-06-02' });
      const TM = await opened({ roster: ROS, gas: { getResident: () => ({ record: JSON.parse(JSON.stringify(RESX)) }), list: () => ({ ok: true, rows: [bad, midA, midB] }) } });
      const lh = TM.el('cm-list').innerHTML;
      t('9 記録の一覧：会議の番号（data-mid の属性）に壊れた値が来ても属性を抜けない', okH(lh) && lh.indexOf('data-mid="&quot; onmouseover=&quot;alert(1)"') >= 0, lh.slice(0, 600));
    }
    /* 8 paintAlerts_ と alertsHtml_（知らせの文・開催の理由は属性にも入る） */
    t('8 期限の知らせ（paintAlerts_）', !unsafe(T.el('cm-alerts').innerHTML), T.el('cm-alerts').innerHTML);
    const al = T.ctx.alertsHtml_([{ kind: 'x', level: ATTR, text: EVIL, reason: ATTR }, { kind: 'y', level: 'high', text: BREAK, reason: BREAK }]);
    t('8 期限の知らせ（alertsHtml_）：文・開催の理由（data-reason・aria-label の属性）・段階', okH(al) && kept2(al), al);
    /* 12 paintEditor_（下書きを開く＝入力欄の value・textarea） */
    await T.ctx.openMeeting_(badDraft.meetingId, true); T.ctx.paintEditor_();
    const edH = T.el('cm-detail').innerHTML;
    t('12 下書きの入力欄（paintEditor_→editorHtml_）：value 属性・textarea の中身・開催の理由の選択肢・出席者', okH(edH) && kept2(edH) && edH.indexOf('value="&quot;&gt;&lt;script&gt;') >= 0, edH.slice(0, 400));
    /* 11 paintPrev_（下書きより前の確定＝bad） */
    T.ctx.paintPrev_();
    t('11 前回の記録（paintPrev_→prevHtml_）：開催の理由・結論・残された課題・検討した項目', okH(T.el('cm-prev').innerHTML) && kept2(T.el('cm-prev').innerHTML), T.el('cm-prev').innerHTML);
    /* 13 paintNameBand_（議事録の利用者名が開いている方と違う＝文に両方の名前が入る） */
    T.ctx.ed.rec.sourceName = BREAK; T.ctx.paintNameBand_();
    t('13 利用者名の帯（paintNameBand_→nameStateHtml_）：議事録の利用者名・開いている方の氏名', okH(T.el('cm-nb-st').innerHTML) && kept2(T.el('cm-nb-st').innerHTML), T.el('cm-nb-st').innerHTML);
    T.ctx.ed.rec.sourceName = EVIL; T.ctx.paintNameBand_();
    t('13 利用者名の帯（一致した時の文）', okH(T.el('cm-nb-st').innerHTML), T.el('cm-nb-st').innerHTML);
    /* 12 ほかの端末との見比べ・知らせの文（サーバーの文）・ほかの方の閉じた理由 */
    T.ctx.ed.conflict = bad; T.ctx.ed.msg = T.ctx.codeMsg_('error', { error: EVIL + BREAK }); T.ctx.ed.msgKind = ATTR; T.ctx.paintEditor_();
    t('12 ほかの端末との見比べ・サーバーの断りの文・知らせの種類', okH(T.el('cm-detail').innerHTML) && kept2(T.el('cm-detail').innerHTML), T.el('cm-detail').innerHTML.slice(0, 400));
    T.ctx.ed.conflict = null; T.ctx.ed.msg = '';
    /* 12 確定した記録の表示 */
    await T.ctx.openMeeting_(bad.meetingId, true); T.ctx.paintEditor_();
    t('12 確定した記録の表示（viewHtml_）：全部の欄と出席者', okH(T.el('cm-detail').innerHTML) && kept2(T.el('cm-detail').innerHTML) && T.ctx.ed.view === true, T.el('cm-detail').innerHTML.slice(0, 400));
    /* 16・17 印刷の紙面（SUPrint の before / after を偽物で受けて実行する） */
    let pdef = null;
    T.ctx.SUPrint = { define(n, d) { pdef = d; } }; T.ctx.window.SUPrint = T.ctx.SUPrint;
    T.ctx.definePrint_();
    pdef.before();
    const pv = T.el('cm-print').innerHTML;
    t('16 印刷の紙面（definePrint_ の before→printHtml_）：利用者名・全欄・出席者の表と続き', okH(pv) && kept2(pv) && /class="pv-t pv-att pv-att2"/.test(pv), pv.slice(0, 400));
    pdef.after();
    t('17 印刷の後は紙面を空にする', T.el('cm-print').innerHTML === '');
    /* 12 NotebookLM の議事録を貼って振り分ける（cmParse_ → applyParse_ → paintEditor_） */
    await T.ctx.openNew_('');
    T.el('cm-paste').value = [EVIL + '最初の印より前', '◆利用者名：' + EVIL, '◆開催の理由：' + BREAK, '◆作成担当者：' + EVIL, '◆作成年月日：' + EVIL,
      '◆開催日：2026/04/01', '◆開催場所：' + BREAK, '◆開催時間：' + EVIL, '◆開催回数：' + BREAK, '◆出席者：', EVIL + '／' + BREAK, BREAK + '／' + EVIL,
      '◆検討した項目：' + EVIL, '◆' + EVIL + '：知らない印', '◆検討内容：' + BREAK, '◆結論：' + EVIL, '◆残された課題：' + BREAK, '◆次回の開催時期：' + EVIL].join('\n');
    const parsed = await T.ctx.cmParse_();
    const pz = T.el('cm-detail').innerHTML;
    t('12 振り分けた後の入力欄・振り分けの知らせ（知らない印・前書き・読めない日付）・貼り付け欄', parsed === true && okH(pz) && kept2(pz) &&
      T.ctx.ed.rec.items.indexOf(EVIL) === 0 && T.ctx.ed.parse.unknown.length === 1 && !!T.ctx.ed.parse.preamble, pz.slice(0, 600));
    /* 14・15 確かめの窓（題・行・ボタンに記録の値が入っても） */
    const dlg = T.el('cm-dlg'); dlg.showModal = () => {}; dlg.removeEventListener = () => {};
    const realDlg = vm.runInContext('openDlg_', T.ctx);
    realDlg({ title: EVIL, lines: [BREAK, EVIL], ok: ATTR, danger: true, input: true });
    t('14 確かめの窓（openDlg_）：題・各行・ボタンの文字', okH(dlg.innerHTML) && kept2(dlg.innerHTML), dlg.innerHTML);
    t('15 確かめの窓を閉じた時は空の固定文（\'\'）', /d\.innerHTML='';/.test(cutF(S, 'openDlg_')));
    /* 4 paintPicker_（名簿の氏名・居室・最終開催日・下書きの件数・読めない理由） */
    const P = load({ roster: ROS, handler: gas({ summary: () => ({ ok: true, residents: { 901: { lastHeld: EVIL, drafts: BREAK } } }) }) });
    await P.ctx.showPicker_(); await settle();
    t('4 入居者を選ぶ一覧（paintPicker_→pickerHtml_）：氏名・居室・最終開催日・下書きの件数', okH(P.el('cm-pick').innerHTML) && kept2(P.el('cm-pick').innerHTML), P.el('cm-pick').innerHTML);
    const Q = load({ roster: ROS, handler: gas({ summary: () => ({ ok: false, code: 'bad_input', error: EVIL }) }) });
    await Q.ctx.showPicker_(); await settle();
    t('4 入居者を選ぶ一覧：読めない理由（サーバーの文）', okH(Q.el('cm-pick').innerHTML), Q.el('cm-pick').innerHTML);
    /* 5・9 読めない理由（サーバーの文・通信の失敗の文） */
    const R = load({ roster: ROS, handler: (b) => (b.action === 'getResident' ? Promise.reject(new Error(EVIL)) : { ok: false, code: 'bad_input', error: BREAK }) });
    await R.ctx.openPerson_('901'); await settle();
    /* 英字の入った例外の文は括弧に出さず固定の文にする（第7回の監査の気づき3・2026-11-18）。危ない文が出ないことと、英字の無い文は esc を通ることを分けて確かめる */
    t('5 開いている方を読めない理由（英字の入った文は固定の文）', !unsafe(R.el('cm-who').innerHTML) && R.el('cm-who').innerHTML.indexOf('通信がうまくいきませんでした') >= 0 && R.el('cm-who').innerHTML.indexOf('onerror') < 0, R.el('cm-who').innerHTML);
    const R3 = load({ roster: ROS, handler: (b) => (b.action === 'getResident' ? Promise.reject(new Error('<読めない>&"')) : { ok: false, code: 'bad_input', error: BREAK }) });
    await R3.ctx.openPerson_('901'); await settle();
    t('5 開いている方を読めない理由（英字の無い文は esc を通る）', R3.el('cm-who').innerHTML.indexOf('&lt;読めない&gt;&amp;&quot;') >= 0 && R3.el('cm-who').innerHTML.indexOf('<読めない>') < 0, R3.el('cm-who').innerHTML);
    const R2 = load({ roster: ROS, handler: gas({ list: () => ({ ok: false, code: 'bad_input', error: EVIL }) }) });
    await R2.ctx.openPerson_('901'); await settle();
    t('9 記録の一覧を読めない理由', okH(R2.el('cm-list').innerHTML), R2.el('cm-list').innerHTML);
    /* 12 ほかの端末で取り消されて閉じた理由（edNotice） */
    R2.ctx.ed = null; R2.ctx.edNotice = EVIL; R2.ctx.paintEditor_();
    t('12 閉じた理由の知らせ（edNotice）', okH(R2.el('cm-detail').innerHTML), R2.el('cm-detail').innerHTML);
    /* 1・2・3・6・7・10 固定文 */
    R2.ctx.showGate_('nocfg');
    t('3 接続設定の案内は固定文', R2.el('cm-gate').innerHTML.indexOf('接続設定を開く') >= 0 && !unsafe(R2.el('cm-gate').innerHTML));
    const F = load({ role: 'field', roster: ROS, handler: gas() }); F.ctx.boot();
    t('1・2 現場端末は箱を空にして固定の案内だけ', F.el('cm-who').innerHTML === '' && F.el('cm-pick').innerHTML === '' && /事務所PCだけで使えます/.test(F.el('cm-gate').innerHTML));
  }

  group('ほか: 紙面（仕様 §7）');
  {
    const T = await opened();
    const r = T.ctx.recOf_(row({ kind: '区分変更', attendees: Array.from({ length: 11 }, (_, i) => ({ role: '職種' + i, name: '架空' + i })) }));
    const d = T.ctx.printHtml_(T.ctx.cur, r, 'draft'), f = T.ctx.printHtml_(T.ctx.cur, r, 'final');
    t('表題「サービス担当者会議の要点」・下書きは表題の横に「下書き」', /サービス担当者会議の要点<\/span><span class="pv-draft">下書き<\/span>/.test(d) && !/pv-draft/.test(f));
    t('開催の理由は紙に出さない', d.indexOf('区分変更') < 0 && d.indexOf('開催の理由') < 0);
    t('出席者が10名以上の時は2段組みの表に全員を書き、表の下に続けない（2026-12-06 本人指示）', /class="pv-t pv-att pv-att2"/.test(d) && /架空8<\/td>/.test(d) && /架空10<\/td>/.test(d) && !/pv-more/.test(d));
    const r9 = T.ctx.recOf_(row({ attendees: Array.from({ length: 9 }, (_, i) => ({ role: '職種' + i, name: '架空' + i })) }));
    const d9 = T.ctx.printHtml_(T.ctx.cur, r9, 'final');
    t('9名までは今の様式の3組×3段の表のまま（2段組みにしない）', /<th rowspan="4">会議出席者<\/th>/.test(d9) && !/pv-att2/.test(d9) && /架空8<\/td>/.test(d9));
    t('見出しの欄（利用者名・作成担当者・作成年月日・開催日・開催場所・開催時間・開催回数・検討した項目・検討内容・結論・残された課題・次回の開催時期）',
      ['利用者名', '作成担当者', '作成年月日', '開催日', '開催場所', '開催時間', '開催回数', '会議出席者', '検討した項目', '検討内容', '結論', '残された課題', '次回の開催時期'].every((w) => d.indexOf('<th>' + w + '</th>') >= 0 || d.indexOf('>' + w + '</th>') >= 0));
    t('SUPrint.define は A4 横・余白8・root #cm-print・--cm-fs で高さに合わせる（7〜16px・0.25刻み・当て方は cmFitApply_・2026-10-25 A4 横に目一杯）',
      /SUPrint\.define\('meeting',\{label:'担当者会議の要点',paper:'A4 landscape',margin:8,root:'#cm-print',\n[^\n]*\n    fit:\{mode:'height',cssVar:'--cm-fs',base:12,min:7,max:16,step:0\.25,slack:\{h:24\},apply:cmFitApply_\}/.test(S) && /var CM_STRETCH_SAFE=24;/.test(S));
    t('印刷の前に SUPrint.estimate で枚数を見て、2枚以上なら「1枚に収まりません（約Nページ）」', /SUPrint\.estimate\('meeting'\)/.test(cutF(S, 'cmPrint_')) && /'1枚に収まりません（約'\+est\.pages\+'ページ）'/.test(cutF(S, 'cmPrint_')));
    const css = HTML.slice(HTML.indexOf('<style>'), HTML.indexOf('</style>'));
    t('zoom・transform:scale を使わず、画面だけの部品は @media print で消す', !/zoom\s*:|scale\(/.test(css) && /@media print\{[\s\S]*\.hdr,#cm-main,#toast,\.dlg\{display:none !important\}/.test(css));
    t('印刷の後は紙面を空にする（氏名を DOM に残さない）', /after:function\(\)\{ var p=\$\('cm-print'\); if\(p\) p\.innerHTML=''; \}/.test(S));
  }


  group('13. 出席者の✔︎・印刷を A4 横いっぱいに・過去の記録の取り込み（2026-10-25 代表者の決定）');
  {
    /* 13-1. 候補の並べ方（計算の部品） */
    const L = [
      row({ meetingId: 'M1', heldDate: '2026-03-01', attendees: [{ role: '本人', name: '架空 一郎' }, { role: '施設', name: '架空 看護' }] }),
      row({ meetingId: 'M2', heldDate: '2026-09-01', attendees: [{ role: '本人', name: '架空　一郎' }, { role: '長女', name: '架空 花子' }, { role: '', name: '' }] }),
      row({ meetingId: 'M3', heldDate: '2026-10-01', deleted: true, attendees: [{ role: '取り消し', name: '架空 消し' }] }),
      row({ meetingId: 'M4', heldDate: '2026-10-10', attendees: [{ role: '開いている記録', name: '架空 今' }] })
    ];
    const C = CALC.attendeeCandidates(L, 'M4', 30);
    t('候補は新しい会議の出席者から並べ、所属と氏名の組で重ねない（全角の空白も同じ人）', JSON.stringify(C.map((x) => x.role + '／' + x.name)) === JSON.stringify(['本人／架空　一郎', '長女／架空 花子', '施設／架空 看護']), C);
    t('取り消し済みの記録・開いている記録の出席者・空の行は候補にしない', !C.some((x) => /消し|今/.test(x.name)) && !C.some((x) => !x.role && !x.name));
    t('候補は max 名まで', CALC.attendeeCandidates(L, '', 2).length === 2);
    t('同じ組の見分けは互換の文字と空白をそろえる', CALC.attKey({ role: '施設', name: '架空　看護' }) === CALC.attKey({ role: ' 施設', name: '架空 看護 ' }));
  }
  {
    /* 13-2. 画面: 新しい記録で✔︎を付ける・外す */
    const rows = [row({ meetingId: 'M20260901100000' + '1111', heldDate: '2026-09-01', attendees: [{ role: '本人', name: '架空 一郎' }, { role: '長女', name: '架空 <b>花子</b>' }] })];
    const T = await opened({ gas: { list: () => ({ ok: true, rows }) } });
    await T.ctx.openNew_(''); await settle();
    const h = T.el('cm-detail').innerHTML;
    const K = (i) => CALC.attKey(T.ctx.attCands_(T.ctx.ed)[i]);
    t('「前回までの出席者から選ぶ」に、前回の出席者が✔︎の候補で出る（印は並びの番号ではなく組の印）', /前回までの出席者から選ぶ/.test(h) && (h.match(/data-apk="/g) || []).length === 2 && h.indexOf('data-apk="本人|架空一郎"') >= 0, h.match(/data-apk="[^"]*"/g));
    t('候補の文字は esc を通る', h.indexOf('<b>花子</b>') < 0 && h.indexOf('&lt;b&gt;花子&lt;/b&gt;') >= 0);
    T.ctx.attAdd_();   // 「＋ 出席者を足す」で空の行が2つある状態
    T.ctx.attPick_(K(1), true);
    t('✔︎を付けると、空の行があればそこへ入る（行が増えすぎない）', T.ctx.ed.rec.attendees.length === 2 && T.ctx.ed.rec.attendees[0].role === '長女' && T.ctx.ed.rec.attendees[0].name === '架空 <b>花子</b>' && T.ctx.ed.touched === true, T.ctx.ed.rec.attendees);
    T.ctx.attPick_(K(0), true);
    t('続けて付けると、残りの空の行に入る', T.ctx.ed.rec.attendees.map((a) => a.role).join(',') === '長女,本人', T.ctx.ed.rec.attendees);
    const h2 = T.el('cm-detail').innerHTML;
    t('入っている人の✔︎は付いた形で出る（色だけでなく「✔︎」の字でも）', /data-apk="本人\|架空一郎" checked/.test(h2) && /class="ap on"><input type="checkbox" data-apk="長女\|架空&lt;b&gt;花子&lt;\/b&gt;" checked><span>✔︎ /.test(h2), h2.match(/<label class="ap[^]*?<\/label>/g));
    T.ctx.attPick_(K(1), false);
    t('✔︎を外すと、その人の行が消える', !T.ctx.ed.rec.attendees.some((a) => a.role === '長女'), T.ctx.ed.rec.attendees);
    T.ctx.attPick_(K(0), true);
    t('もう入っている人を付け直しても2行にしない', T.ctx.ed.rec.attendees.filter((a) => a.role === '本人').length === 1);
    T.ctx.ed.rec.attendees = Array.from({ length: 20 }, (_, i) => ({ role: '職種' + i, name: '架空' + i }));
    T.ctx.attPick_(K(1), true);
    t('20名いる時は足さずに知らせる', T.ctx.ed.rec.attendees.length === 20 && T.cnt.toast.some((m) => /20 名まで/.test(m)));
    T.ctx.listState = 'error';
    t('一覧を読めていない時は候補を出さない', T.ctx.attCands_(T.ctx.ed).length === 0);
    T.ctx.listState = 'ok';
    T.ctx.ed.rec.attendees = [{ role: '本人', name: '架空 一郎' }];
    T.ctx.ed.view = true; const before = JSON.stringify(T.ctx.ed.rec.attendees); T.ctx.attPick_(K(0), false);
    t('確定した記録の表示中は✔︎で変えない', JSON.stringify(T.ctx.ed.rec.attendees) === before);
    t('受け口: 変更の時に data-apk（組の印）を見て attPick_ へ', /var ak=t\.getAttribute\('data-apk'\); if\(ak!=null\)\{ attPick_\(String\(ak\),t\.checked===true\); return; \}/.test(cutF(S, 'onEdChange_')));
    T.ctx.ed.view = false; T.ctx.ed.rec.attendees = [];
    T.ctx.attPick_('ほかの人|架空', true);
    t('★今の候補に無い印（並びが変わった後の古い画面）では、だれも入れない', T.ctx.ed.rec.attendees.length === 0);
    t('★一覧を読み直した後は、編集の欄（✔︎の候補）も描き直す', /paintAlerts_\(\); paintNext_\(\); paintList_\(\); paintPrev_\(\);\n    if\(ed&&!ed\.view&&!ed\.busy\) paintEditor_\(\);/.test(cutF(S, 'loadList_')));
    const rows2 = [row({ meetingId: 'M20260902100000' + '2222', heldDate: '2026-09-02', attendees: [{ role: '主治医', name: '' }] })];
    const T2 = await opened({ gas: { list: () => ({ ok: true, rows: rows2 }) } });
    await T2.ctx.openNew_(''); await settle();
    t('氏名の無い候補は「主治医」だけで出す（末尾に「／」を付けない）', /<span>主治医<\/span>/.test(T2.el('cm-detail').innerHTML), T2.el('cm-detail').innerHTML.match(/<label class="ap[^]*?<\/label>/g));
    const css = HTML.slice(HTML.indexOf('<style>'), HTML.indexOf('</style>'));
    t('✔︎の候補は押せる所が 44px 以上', /\.ap\{display:inline-flex; align-items:center; gap:8px; min-height:44px;/.test(css));
  }
  {
    /* 13-3. 印刷: 文字を当て、確定の時だけ余った高さを本文の4欄へ配る */
    const T = load();
    const mkRoot = (base, hs, k) => {
      const vars = {};
      const cells = hs.map((h) => ({ h, style: { height: '' }, getBoundingClientRect() { return { height: this.h }; } }));
      const cur = (c) => (c.style.height ? parseFloat(c.style.height) : c.h);
      return { cells, vars, style: { setProperty(n, v) { vars[n] = v; }, removeProperty(n) { delete vars[n]; } },
        querySelectorAll(sel) { return sel === '.pv-body td' ? cells : []; },
        get scrollHeight() { return base + cells.reduce((s, c) => s + cur(c), 0) * (k || 1); } };
    };
    const st = { metrics: { hPx: 733 } };
    let R = mkRoot(200, [40, 120, 60, 30]);
    T.ctx.cmFitApply_(12, R, st, false);
    t('探している間は文字の大きさだけを当て、高さは配らない', R.vars['--cm-fs'] === '12px' && R.cells.every((c) => c.style.height === ''));
    T.ctx.cmFitApply_(14, R, st, true);
    const sum = R.cells.reduce((s, c) => s + parseFloat(c.style.height || c.h), 0);
    t('確定の時は、紙の高さの残り（余裕24px）を本文の4欄へ配り、紙の高さを超えない', R.vars['--cm-fs'] === '14px' && Math.abs(R.scrollHeight - (733 - 24)) <= 1 && R.scrollHeight <= 733 - 24, [R.scrollHeight, sum]);
    const ratio = parseFloat(R.cells[1].style.height) / parseFloat(R.cells[0].style.height);
    t('配る高さは各欄の今の高さの比（検討内容が多ければ多く伸ばす）', Math.abs(ratio - 3) < 0.01, ratio);
    T.ctx.cmFitApply_(13, R, st, false);
    t('次に探す時は、配った高さを先に外してから測る', R.cells.every((c) => c.style.height === ''));
    T.ctx.cmFitApply_(null, R, st, false);
    t('後始末（px=null）は文字の大きさも外す', !('--cm-fs' in R.vars) && R.cells.every((c) => c.style.height === ''));
    R = mkRoot(700, [10, 10, 10, 10]);
    T.ctx.cmFitApply_(12, R, st, true);
    t('余りが無い（4px 以下）時は配らない', R.cells.every((c) => c.style.height === ''));
    R = mkRoot(-1500, [100, 100, 100, 100], 5);
    T.ctx.cmFitApply_(12, R, st, true);
    t('配ると紙を超えてしまう時は、減らしても超えるなら配らない（2枚目へ落とさない）', R.scrollHeight <= 733 - 24 || R.cells.every((c) => c.style.height === ''), R.scrollHeight);
    t('本文の表には pv-body の印がある（配る相手）', /<table class="pv-t pv-body">/.test(cutF(S, 'printHtml_')));
  }
  {
    /* 13-4. 過去の記録の取り込み（管理者だけ） */
    const SU = (role) => ({ STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role }), client: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'at-kakuu' } } }) } }) });
    const items = [
      { gid: '11', tab: 'R8.1.28架空', residentId: '901', residentName: '架空 一郎', sourceName: '架空　一郎', heldDate: '2026-01-28', attendees: 3, missing: [], status: 'new' },
      { gid: '12', tab: 'R8.2.3<b>架空</b>', residentId: '', residentName: '', sourceName: '架空 太郎', heldDate: '2026-02-03', attendees: 2, missing: ['結論'], status: 'unmatched' },
      { gid: '13', tab: 'R8.2.4架空', residentId: '902', residentName: '架空 二郎', sourceName: '架空 二郎', heldDate: '', attendees: 0, missing: ['開催日', '出席者'], status: 'new' },
      { gid: '14', tab: 'R8.1.5架空', residentId: '901', residentName: '架空 一郎', sourceName: '架空 一郎', heldDate: '2026-01-05', attendees: 4, missing: [], status: 'exists' }
    ];
    const scanRes = { ok: true, total: 4, counts: { new: 2, exists: 1, unmatched: 1, ambiguous: 0, toolong: 0 }, items };
    const mk = async (role, gasOpt, extra) => {
      const T = load(Object.assign({ roster: ROSTER, window: { SUAuth: SU(role) }, handler: gas(gasOpt) }, extra || {}));
      T.ls.m.set('sb-kakuu-auth-token', '{}');
      T.ctx.showPicker_(); await settle();
      await T.ctx.impGate_(); await settle();
      return T;
    };
    const N = await mk('office', {});
    t('管理者でない時は、取り込みの欄を出さない', N.ctx.impAdmin === false && !/過去の記録の取り込み/.test(N.el('cm-pick').innerHTML));
    const N2 = load({ roster: ROSTER, handler: gas({}) }); N2.ctx.showPicker_(); await settle(); await N2.ctx.impGate_();
    t('ログインの印が端末に無ければ、管理者か確かめに行かない（部品も読み込まない）', N2.ctx.impAdmin === false && N2.cnt.created.length === 0);
    const A = await mk('admin', { importScan: () => scanRes, importApply: (b) => ({ ok: true, written: b.gids.length, counts: scanRes.counts }) });
    t('管理者なら、選ぶ一覧の下に「過去の記録の取り込み」と「一覧を作る（書かない）」が出る', A.ctx.impAdmin === true && /過去の記録の取り込み（E表別紙・管理者だけ）/.test(A.el('cm-pick').innerHTML) && /data-act="imp-scan"/.test(A.el('cm-pick').innerHTML));
    await A.ctx.impScan_(); await settle();
    const sc = A.meetCalls().filter((c) => c.body.op === 'importScan');
    t('「一覧を作る」は importScan を1回だけ送り、ログインの証明を添える（gids は送らない）', sc.length === 1 && sc[0].body.accessToken === 'at-kakuu' && !('gids' in sc[0].body));
    t('送り終えたら、証明を本文から外す（控えない）', /\.then\(function\(r\)\{ delete body\.accessToken; return r; \}\)/.test(cutF(S, 'impPost_')));
    const ph = A.el('cm-pick').innerHTML;
    t('一覧の件数と、取り込める・照合できない・取り込み済みの表が出る（タブ名は esc を通る）', /タブ 4 件：取り込める 2 件／名簿と照合できない 1 件／名簿に同じ名前の方が2人以上 0 件／欄が長すぎる 0 件／開催日が先の日付 0 件／同じ方・同じ開催日の記録がある 0 件／取り込み済み 1 件/.test(ph) &&
      ph.indexOf('<b>架空</b>') < 0 && ph.indexOf('&lt;b&gt;架空&lt;/b&gt;') >= 0 && /（読めない）/.test(ph) && /開催日・出席者/.test(ph), ph.slice(0, 400));
    t('取り込める件数のボタンが出る', /data-act="imp-apply">取り込める 2 件を取り込む（確定）</.test(ph));
    t('取り込める行には✔︎が付いて出る（最初は全部）・ほかの組には付けない', (ph.match(/data-impg="/g) || []).length === 2 && /data-impg="11" checked/.test(ph) && /data-impg="13" checked/.test(ph) && ph.indexOf('data-impg="12"') < 0);
    A.ctx.onPickChange_({ target: { getAttribute: (k) => (k === 'data-impg' ? '13' : null), checked: false } });
    t('★✔︎を外すと、ボタンの件数が減る', /data-act="imp-apply">取り込める 1 件を取り込む（確定）</.test(A.el('cm-pick').innerHTML) && /data-impg="13" aria-label="[^"]*">外す/.test(A.el('cm-pick').innerHTML), (A.el('cm-pick').innerHTML.match(/data-act="imp-apply">[^<]*|data-impg="13"[^<]*/g)));
    A.ctx.onPickChange_({ target: { getAttribute: (k) => (k === 'data-impg' ? '13' : null), checked: true } });
    A.ctx.onPickChange_({ target: { getAttribute: (k) => (k === 'data-impg' ? '11' : null), checked: false } });
    await A.ctx.impApply_(); await settle();
    const ap = A.meetCalls().filter((c) => c.body.op === 'importApply');
    t('取り込む前に確かめの窓を出す（✔︎の付いた件数で）', A.cnt.ask.some((x) => x.title === '過去の記録を取り込みます' && /1 件を「確定」として/.test(x.lines[0])));
    t('★importApply は「取り込める」で✔︎の付いた gid だけを送る（外した行・照合できない・取り込み済みは送らない）', ap.length === 1 && JSON.stringify(ap[0].body.gids) === JSON.stringify(['13']) && ap[0].body.accessToken === 'at-kakuu', ap.map((c) => c.body.gids));
    t('取り込んだ件数を知らせ、一覧の最終開催日を読み直す', /1 件を取り込みました/.test(A.el('cm-pick').innerHTML) && A.ops().filter((o) => o === 'summary').length >= 2, A.ops());
    const G = await mk('admin', { importScan: () => scanRes, importApply: () => ({ ok: true, written: 1, changed: 1 }) });
    await G.ctx.impScan_(); await settle(); await G.ctx.impApply_(); await settle();
    t('取り込みの間に名簿が変わって入れなかった数を知らせる', /名簿が変わった 1 件は入れていません/.test(G.el('cm-pick').innerHTML));
    t('受け口: 選ぶ一覧の変更で data-impg を見る', /\$\('cm-pick'\)\.addEventListener\('change',onPickChange_\)/.test(cutF(S, 'bindEvents_')));
    /* 許すのは、要約を読み直した時のメニューの札の件数（cm_menu_due・件数と日付だけ・2026-11-13 代表者の決定・台帳 CM-02）の1件だけ */
    const cmDueOnly = (w) => cmDueW(w) && w[1] === 'set';
    t('取り込みの間も localStorage・sessionStorage に書かない（選ぶ一覧へ戻る時に「開いていた会議の番号」を消すのと、メニューの札の件数だけ）', A.writes.every((w) => (w[1] === 'remove' && w[2] === 'cm_open_meeting') || cmDueOnly(w)), A.writes);
    const Q = await mk('admin', { importScan: () => scanRes }, { answer: false });
    await Q.ctx.impScan_(); await settle(); await Q.ctx.impApply_(); await settle();
    t('確かめの窓で「やめる」を押したら送らない', Q.ops().indexOf('importApply') < 0);
    const U = await mk('admin', { importScan: () => scanRes, importApply: () => NET });
    await U.ctx.impScan_(); await settle(); await U.ctx.impApply_(); await settle();
    t('通信が切れたら「取り込めたか分かりません」と出し、やり直さない（一覧を作り直せば入った分が分かる）', /取り込めたか分かりません/.test(U.el('cm-pick').innerHTML) && U.ops().filter((o) => o === 'importApply').length === 1);
    const D = await mk('admin', { importScan: () => ({ ok: false, code: 'not_admin', error: 'x' }) });
    await D.ctx.impScan_(); await settle();
    t('GAS が管理者でないと断ったら、分かる言葉で出す', /管理者（Google＋2段階認証）でログインしている時だけ使えます/.test(D.el('cm-pick').innerHTML));
    const B = await mk('admin', { importScan: () => scanRes, importApply: () => new Promise(() => {}) });
    await B.ctx.impScan_(); await settle(); B.ctx.impApply_(); await settle();
    const ev = { prevented: false, preventDefault() { this.prevented = true; } };
    B.ctx.onBeforeUnload_(ev);
    t('取り込みの途中は、閉じる・読み込み直す前に止める', ev.prevented === true && B.ctx.impSt.phase === 'applying');
    t('取り込みの途中はボタンを押せない', !/data-act="imp-scan">/.test(B.el('cm-pick').innerHTML) || /data-act="imp-scan" disabled/.test(B.el('cm-pick').innerHTML));
    B.ctx.showFieldOnly_();
    t('現場用へ切り替わったら、取り込みの一覧（タブ名・氏名）も管理者の印も捨てる', B.ctx.impSt === null && B.ctx.impAdmin === false);
    t('受け口: 選ぶ一覧のクリックで imp-scan・imp-apply を見分ける', /act==='imp-scan'/.test(cutF(S, 'onPickClick_')) && /act==='imp-apply'/.test(cutF(S, 'onPickClick_')));
    t('選ぶ一覧を出すたびに、まだ確かめていなければ管理者か確かめる（入居者マスタから来て「ほかの方を選ぶ」で戻った時も）', /if\(!impAdmin\) impGate_\(\);/.test(cutF(S, 'showPicker_')) && !/impGate_/.test(cutF(S, 'boot')));
    t('「取り込める」の表も開いて出す（確定で書く中身を見てから押せる）', /\['new','取り込める（名簿の1名に一致・まだ入っていない）',true\]/.test(S));
    t('取り込みは GAS の上限（6分）より長く待つ', /meetingPost_\(body,380000\)/.test(cutF(S, 'impPost_')));
    t('分からない時は code unknown でも見分ける', /classify_\(r\.d\)==='unknown'/.test(cutF(S, 'impApply_')));
  }

  group('14. 印の無い議事録の見出しから欄の候補を出す（2026-11-13 代表者の指示）');
  {
    const NOMARK = ['架空の会議のメモ', '【開催日】2026年4月1日', '【結論】', '架空の結論（候補から入れる）', '【今後の課題】なし'].join('\n');
    const T = await opened();
    await T.ctx.openNew_('');
    T.ctx.ed.rec = fullRec(T.ctx, { sourceName: '架空 三郎' });
    const before = JSON.stringify(T.ctx.ed.rec);
    T.el('cm-paste').value = NOMARK;
    const r0 = await T.ctx.cmParse_(); await settle();
    const h0 = T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur);
    t('★印の無い議事録を「振り分ける」→ 欄には何も入れず、候補の欄を出す', r0 === false && JSON.stringify(T.ctx.ed.rec) === before && !!T.ctx.ed.guess && T.ctx.ed.guess.cands.length === 3 &&
      /id="cm-guess"/.test(h0) && /見出しから欄の候補を出しました/.test(h0) && T.cnt.ask.length === 0, T.ctx.ed.guess);
    t('候補の✔︎は初めは外してある（推測で黙って振り分けない）', T.ctx.ed.guess.sel.every((x) => x === false) && !/data-gi="\d+" checked/.test(h0));
    t('候補ごとに入れる欄を選べる（初めは見出しから当てた欄）', /<select data-gk="1"[^>]*>[\s\S]*?<option value="conclusion" selected>結論<\/option>/.test(h0));
    t('最初の見出しより前の文を「振り分けられなかった文」として見せる', /振り分けられなかった文/.test(h0) && h0.indexOf('架空の会議のメモ') >= 0);
    await T.ctx.cmGuessApply_(); await settle();
    t('★✔︎を付けずに押しても欄に入れない（知らせるだけ）', JSON.stringify(T.ctx.ed.rec) === before && T.cnt.toast.some((m) => /✔︎を付けてください/.test(m)) && !!T.ctx.ed.guess);
    T.ctx.guessPick_(1, true);
    T.ctx.guessKey_(1, 'nosuchfield');
    t('知らない欄の名前は受け付けない', T.ctx.ed.guess.keys[1] === 'conclusion');
    T.ctx.guessPick_(99, true);
    t('範囲の外の番号は何もしない', T.ctx.ed.guess.sel.length === 3);
    const ok = await T.ctx.cmGuessApply_(); await settle();
    const a = T.cnt.ask[T.cnt.ask.length - 1] || { lines: [] };
    t('★入力済みの欄がある時は、確かめの窓を通す（貼り付けと同じ道）', a.title === '入力済みの欄があります' && a.lines.some((l) => /選んだ見出しの文に置き換わります：.*結論/.test(l)), a);
    t('★✔︎を付けた見出しだけを欄へ入れる（ほかの欄は前の内容のまま）', ok === true && T.ctx.ed.rec.conclusion === '架空の結論（候補から入れる）' && T.ctx.ed.rec.heldDate === JSON.parse(before).heldDate &&
      T.ctx.ed.rec.issues === JSON.parse(before).issues && T.ctx.ed.guess === null, T.ctx.ed.rec);
    t('利用者名を選ばなかった時は、貼り付けと同じく名前を空にして帯を赤にする', T.ctx.ed.rec.sourceName === '' && /nb-ng/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)));
    const h1 = T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur);
    t('★選ばなかった見出しと前書きは「振り分けられなかった文」に残して見せる', /振り分けられなかった文/.test(h1) && h1.indexOf('【開催日】2026年4月1日') >= 0 && h1.indexOf('【今後の課題】なし') >= 0 && h1.indexOf('架空の会議のメモ') >= 0, h1.slice(0, 800));
    const U = await opened({ answer: false });
    await U.ctx.openNew_('');
    U.ctx.ed.rec = fullRec(U.ctx, {});
    const ub = JSON.stringify(U.ctx.ed.rec);
    U.el('cm-paste').value = NOMARK; await U.ctx.cmParse_(); U.ctx.guessPick_(1, true);
    await U.ctx.cmGuessApply_(); await settle();
    t('確かめの窓で「やめる」を押したら欄に入れない（候補はそのまま）', JSON.stringify(U.ctx.ed.rec) === ub && !!U.ctx.ed.guess);
    U.ctx.guessClose_();
    t('「候補を閉じる」で候補を消す（欄は変えない）', U.ctx.ed.guess === null && JSON.stringify(U.ctx.ed.rec) === ub);
    const V = await opened();
    await V.ctx.openNew_('');
    V.el('cm-paste').value = '◆結論：印のある結論';
    await V.ctx.cmParse_(); await settle();
    t('★印のある議事録は今までどおり振り分ける（候補を出さない）', V.ctx.ed.guess === null && V.ctx.ed.rec.conclusion === '印のある結論');
    V.el('cm-paste').value = '会議のメモ。見出しもありません。';
    await V.ctx.cmParse_(); await settle();
    const hv = V.ctx.editorHtml_(V.ctx.ed, V.ctx.cur);
    t('候補になる見出しが無い時は、そう知らせて文を全部見せる（振り分けのボタンは出さない）', /欄の候補になる見出しが見つかりませんでした/.test(hv) && !/見出しから欄の候補を出しました/.test(hv) && hv.indexOf('会議のメモ。見出しもありません。') >= 0 &&
      !/data-act="guess-apply"/.test(hv) && V.ctx.ed.rec.conclusion === '印のある結論');
    /* esc: 見出し・本文・振り分けられなかった文に壊れた値を入れても、実行される形にならない */
    const EVIL = '<img src=x onerror=alert(1)>', BREAK = '"><script>alert(1)</script>';
    V.el('cm-paste').value = [EVIL, '【結論】' + EVIL, BREAK, '検討事項：' + BREAK].join('\n');
    await V.ctx.cmParse_(); await settle();
    const hx = V.ctx.editorHtml_(V.ctx.ed, V.ctx.cur);
    t('候補の欄は見出し・本文・振り分けられなかった文を esc して出す', V.ctx.ed.guess.cands.length === 2 && !/<img/i.test(hx) && !/<script/i.test(hx) && hx.indexOf('&lt;img src=x onerror=alert(1)&gt;') >= 0 &&
      hx.indexOf('&quot;&gt;&lt;script&gt;') >= 0, hx.slice(0, 600));
    V.ctx.guessPick_(0, true); V.ctx.guessPick_(1, true);
    await V.ctx.cmGuessApply_(); await settle();
    const hy = V.ctx.editorHtml_(V.ctx.ed, V.ctx.cur);
    t('選んで入れた後の入力欄・知らせも esc して出す', V.ctx.ed.rec.conclusion.indexOf(EVIL) === 0 && !/<img/i.test(hy) && !/<script/i.test(hy), hy.slice(0, 600));
    t('受け口: ✔︎と欄の選択は変更の時（data-gi・data-gk）、ボタンはクリックの時に見分ける', /data-gi/.test(cutF(S, 'onEdChange_')) && /data-gk/.test(cutF(S, 'onEdChange_')) &&
      /a==='guess-apply'/.test(cutF(S, 'onEdClick_')) && /a==='guess-close'/.test(cutF(S, 'onEdClick_')));
    t('記録を開き直す・受け取った時は候補も捨てる', /guess:null/.test(cutF(S, 'newEditor_')) && /guess:null/.test(cutF(S, 'editorFromRow_')) && /e\.guess=null/.test(cutF(S, 'adopt_')));
    t('候補は端末に書かない（localStorage・sessionStorage に書くのは今の UI の状態だけ）', T.writes.every((w) => !/guess|cand/i.test(w[2] || '')) && !/Storage\.setItem/.test(cutF(S, 'cmGuessApply_') + cutF(S, 'guessPick_')));
  }

  group('15. ほかの形の表（CSV・貼り付け）から過去の会議を取り込む（2026-11-17 代表者の決定・管理者だけ）');
  {
    const SU = (role) => ({ STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role }), client: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'at-kakuu' } } }) } }) });
    const ymd = (n) => daysAgo(n).replace(/-/g, '/');
    /* 受け口の偽物（新しい受け口）。dry の時は送った行を全部 new で返し、確定の時は書いた数を返す */
    const newRecv = (o) => Object.assign({ importRows: (b) => ({ ok: true, importRowsVer: 1, items: b.rows.map((r) => ({ n: r.n, status: 'new', missing: [] })), counts: {}, written: b.dry ? 0 : b.rows.length, changed: 0 }) }, o || {});
    const mk = async (role, gasOpt, extra) => {
      extra = extra || {};
      const T = load(Object.assign({ roster: ROSTER, handler: gas(gasOpt) }, extra, { window: Object.assign({ SUAuth: SU(role) }, extra.window || {}) }));
      if (extra.login !== false) T.ls.m.set('sb-kakuu-auth-token', '{}');
      if (extra.noUrl) T.ctx.CFG.url = '';
      T.ctx.showPicker_(); await settle();
      await T.ctx.impcGate_(); await settle();
      return T;
    };
    const CSV = ['利用者名,開催日,出席者,結論', '架空 一郎,' + ymd(10) + ',介護支援専門員／架空 担当,架空の結論', '架空 太郎,' + ymd(11) + ',,架空', '架空 二郎,' + ymd(12) + ',家族／架空 家族,架空の結論2'].join('\n');
    const rowsOf = (T, dry) => T.meetCalls().filter((c) => c.body.op === 'importRows' && c.body.dry === dry);
    const sec = (T) => /過去の記録の取り込み（ほかの形の表・管理者だけ）/.test(T.el('cm-pick').innerHTML);

    /* 15-1 出さない場面 */
    const N1 = await mk('office', newRecv());
    t('15-1 管理者でない時は、ほかの形の表の節を出さない', N1.ctx.impcOk === false && !sec(N1));
    const N2 = await mk('admin', newRecv(), { login: false });
    t('15-1 ログインの印が無ければ確かめに行かず、出さない', N2.ctx.impcOk === false && !sec(N2) && N2.cnt.created.length === 0);
    const N3 = await mk('admin', newRecv(), { noUrl: true });
    t('15-1 接続先が無く、新しい保存先の確かめの部品も無い時は出さない', N3.ctx.impcOk === false && !sec(N3));
    const N4 = await mk('admin', newRecv(), { noUrl: true, window: { SUResRead: { liveReady: () => Promise.resolve(false), write() {}, call() {} } } });
    t('15-1 接続先が無く liveReady が false の時は出さない', N4.ctx.impcOk === false && !sec(N4));
    const N5 = load({ role: 'field', roster: ROSTER, handler: gas(newRecv()), window: { SUAuth: SU('admin') } });
    N5.ls.m.set('sb-kakuu-auth-token', '{}');
    await N5.ctx.impcGate_(); N5.ctx.showPicker_(); await settle();
    t('15-1 現場の端末では管理者でも出さない（確かめにも行かない）', N5.ctx.impcOk === false && !sec(N5) && N5.calls.length === 0);
    t('15-1 E表の節（impGate_）とは別の門（impcGate_）で、選ぶ一覧を出すたびに確かめる', /if\(!impcOk\) impcGate_\(\);/.test(cutF(S, 'showPicker_')) && cutF(S, 'impGate_').indexOf('impc') < 0);

    /* 15-2 liveReady で出す */
    let lr = 0;
    const L = await mk('admin', newRecv(), { noUrl: true, window: { SUResRead: { liveReady: () => { lr++; return Promise.resolve(true); }, write() {}, call() {} } } });
    t('15-2 接続先が無くても、管理者で liveReady が true なら節が出る（E表の節は出ない）', L.ctx.impcOk === true && sec(L) && lr >= 1 && !/過去の記録の取り込み（E表別紙/.test(L.el('cm-pick').innerHTML));
    let lr2 = 0;
    const L2 = await mk('admin', newRecv(), { window: { SUResRead: { liveReady: () => { lr2++; return Promise.resolve(false); }, write() {}, call() {} } } });
    /* 選ぶ画面は期限を過ぎた会議の読み取り（lateLoad_・2026-12-12）でも liveReady を聞くので、門（impcGate_）だけを数え直す */
    L2.ctx.impcOk = false; const lr2b = lr2; await L2.ctx.impcGate_(); await settle();
    t('15-2 接続先がある時は liveReady を聞かずに出す', L2.ctx.impcOk === true && sec(L2) && lr2 === lr2b);
    const A = await mk('admin', newRecv(), { window: { TextDecoder } });
    t('15-2 節にはファイルの選択（CSV）と貼り付けの欄がある（.xlsx は受けない）', /id="cm-impc-file" accept="\.csv,[^"]*"/.test(A.el('cm-pick').innerHTML) && !/xlsx/.test((A.el('cm-pick').innerHTML.match(/accept="[^"]*"/) || [''])[0]) && /id="cm-impc-paste"/.test(A.el('cm-pick').innerHTML));
    const bytes = new TextEncoder().encode(CSV);
    await A.ctx.impcReadFile_({ size: bytes.length, arrayBuffer: () => Promise.resolve(bytes.buffer) }); await settle();
    t('15-2 CSV のファイルを読むと、列の数・行の数・文字コードと、列ごとの欄の選択が出る', A.ctx.impcSt.phase === 'loaded' && /読んだ表：4 列・3 行（文字コード UTF-8）/.test(A.el('cm-pick').innerHTML) && (A.el('cm-pick').innerHTML.match(/data-impc-col="/g) || []).length === 4, A.ctx.impcSt && A.ctx.impcSt.msg);
    t('15-2 初めの欄は見出しからの候補（利用者名・開催日・出席者・結論）・開催の理由は選択肢に無い', JSON.stringify(A.ctx.impcSt.map) === JSON.stringify(['sourceName', 'heldDate', 'attendees', 'conclusion']) && !/<option value="kind"/.test(A.el('cm-pick').innerHTML));
    t('15-2 当てた結果の先頭3件の見本が出る', /当てた結果の見本（先頭 3 件）/.test(A.el('cm-pick').innerHTML));
    const big = await mk('admin', newRecv(), { window: { TextDecoder } });
    await big.ctx.impcReadFile_({ size: CALC.IMP_BYTES_MAX + 1, arrayBuffer: () => { throw new Error('読まないはず'); } });
    t('15-2 大きすぎるファイルは読まずに知らせる', /表が大きすぎます/.test(big.el('cm-pick').innerHTML) && !big.ctx.impcSt.tbl);

    /* 15-3 押せない */
    const P = await mk('admin', newRecv());
    P.el('cm-impc-paste').value = ['氏名\t会議の日\t結論', '架空 一郎\t' + ymd(3) + '\t架空'].join('\n');
    P.ctx.impcReadPaste_();
    t('15-3 貼り付けた表（タブ区切り）を読む', P.ctx.impcSt.phase === 'loaded' && P.ctx.impcSt.tbl.sep === '\t' && P.el('cm-impc-paste').value === '');
    const P0 = await mk('admin', newRecv());
    P0.el('cm-impc-paste').value = '利用者名,開催日\n"架空 一郎,' + ymd(3);
    P0.ctx.impcReadPaste_();
    t('15-3 読めなかった貼り付け（引用符が閉じない）は、書きかけを欄に戻して知らせる', !P0.ctx.impcSt.tbl && /引用符/.test(P0.el('cm-pick').innerHTML) && /^利用者名,開催日/.test(P0.el('cm-impc-paste').value));
    t('15-3 読む前に貼り付けの欄を空にする（描き直しで新しい欄へ移さない）', /if\(el\) el\.value='';\n  var ok=impcLoadText_\(v,''\);/.test(cutF(S, 'impcReadPaste_')));
    t('15-3 開催日の列が決まらない時は「一覧を作る」を押せない', /data-act="impc-plan" disabled/.test(P.el('cm-pick').innerHTML) && /利用者名と開催日の列を、1つずつ選んでください（今は 利用者名 1 列・開催日 0 列）/.test(P.el('cm-pick').innerHTML));
    await P.ctx.impcPlan_(); await settle();
    t('15-3 押せない時に呼んでも送らない', rowsOf(P, true).length === 0);
    P.ctx.onPickChange_({ target: { getAttribute: (k) => (k === 'data-impc-col' ? '1' : null), value: 'heldDate' } });
    t('15-3 列の欄を選ぶと押せるようになる', /data-act="impc-plan">一覧を作る（書かない）</.test(P.el('cm-pick').innerHTML));
    P.ctx.onPickChange_({ target: { getAttribute: (k) => (k === 'data-impc-col' ? '2' : null), value: 'heldDate' } });
    t('15-3 開催日の列が2つの時も押せない', /data-act="impc-plan" disabled/.test(P.el('cm-pick').innerHTML) && /開催日 2 列/.test(P.el('cm-pick').innerHTML));
    P.ctx.onPickChange_({ target: { getAttribute: (k) => (k === 'data-impc-col' ? '2' : null), value: 'kind' } });
    t('15-3 開催の理由・知らない欄は選ばせない', P.ctx.impcSt.map[2] === 'heldDate');
    P.ctx.onPickChange_({ target: { getAttribute: (k) => (k === 'data-impc-col' ? '2' : null), value: 'conclusion' } });
    await P.ctx.impcPlan_(); await settle();
    const hadPlan = !!P.ctx.impcSt.plan;
    P.ctx.onPickChange_({ target: { getAttribute: (k) => (k === 'data-impc-col' ? '2' : null), value: 'issues' } });
    t('15-3 一覧を作った後に列を選び直すと、作った一覧を捨てる（見せた一覧と違う当て方で送らない）', hadPlan && P.ctx.impcSt.plan === null && !/data-act="impc-apply"/.test(P.el('cm-pick').innerHTML));

    /* 15-4 dry の要求の形と証明 */
    const D = await mk('admin', newRecv({ importRows: (b) => ({ ok: true, importRowsVer: 1, items: b.rows.map((r) => ({ n: r.n, status: b.dry && r.id === '902' ? 'samedate' : 'new', missing: r.id === '901' ? ['開催場所'] : [] })), counts: {}, written: b.dry ? 0 : b.rows.length, changed: 0 }) }));
    D.ctx.impcLoadText_(CSV, '');
    await D.ctx.impcPlan_(); await settle();
    const dr = rowsOf(D, true);
    const r0 = dr.length ? dr[0].body.rows : [];
    t('15-4 「一覧を作る」は op importRows・dry:true を1回送り、ログインの証明を添える', dr.length === 1 && dr[0].body.action === 'meeting' && dr[0].body.dry === true && dr[0].body.accessToken === 'at-kakuu', dr.map((c) => c.body));
    t('15-4 送るのは画面の判定で取り込める行だけ（名簿と照合できない行は送らない）', r0.length === 2 && r0.map((r) => r.id).join(',') === '901,902', r0.map((r) => r.id));
    t('15-4 行の形は {n, id, name, key, rec}・n は表の行の番号・key は impKey と一字一句同じ・name は名簿の氏名',
      r0.every((r) => Object.keys(r).sort().join(',') === 'id,key,n,name,rec' && typeof r.id === 'string' && Number.isInteger(r.n)) && r0[0].n === 0 && r0[1].n === 2 &&
      r0[0].key === CALC.impKey('901', daysAgo(10)) && r0[0].name === '架空 一郎', r0);
    const recKeys = CALC.FIELDS.map((f) => f.key).filter((k) => k !== 'kind').sort().join(',');
    t('15-4 rec は開催の理由と nameChecked を除いた13欄（文字の欄は文字・出席者は {role,name} の配列）', r0.every((r) => Object.keys(r.rec).sort().join(',') === recKeys && Object.keys(r.rec).length === 13 &&
      Array.isArray(r.rec.attendees) && Object.keys(r.rec).every((k) => k === 'attendees' || typeof r.rec[k] === 'string')) && JSON.stringify(r0[0].rec.attendees) === JSON.stringify([{ role: '介護支援専門員', name: '架空 担当' }]), r0[0] && r0[0].rec);
    const LN = await mk('admin', newRecv());
    LN.ctx.impcLoadText_(['利用者名,開催日,開催場所,結論', '架空 一郎,' + ymd(4) + ',"架空の\n会議室","架空の\n結論"'].join('\n'), ''); await LN.ctx.impcPlan_(); await settle();
    const lr0 = (rowsOf(LN, true)[0] || { body: { rows: [{ rec: {} }] } }).body.rows[0].rec;
    t('15-4 1行の欄（開催場所など）は改行を空白1つにして送る・本文の欄は改行のまま', lr0.place === '架空の 会議室' && lr0.conclusion === '架空の\n結論', lr0);
    const dh = D.el('cm-pick').innerHTML;
    t('15-4 受け口の答えと画面の判定を合わせた組ごとの一覧（取り込める・照合できない・同じ日がもうある）と足りない欄', D.ctx.impcSt.phase === 'planned' &&
      /取り込める（名簿の1名に一致・まだ入っていない）：1 件/.test(dh) && /名簿と照合できない（取り込みません）：1 件/.test(dh) && /同じ方・同じ開催日の記録がもうある（取り込みません）：1 件/.test(dh) && /開催場所/.test(dh) &&
      /data-act="impc-apply">取り込める 1 件を取り込む（確定）</.test(dh), dh.slice(0, 300));
    t('15-4 送り終えたら証明を本文から外す（E表と同じ impPost_ を使う）', /impPost_\(\{action:'meeting',op:'importRows',dry:dry,rows:part\}\)/.test(cutF(S, 'impcSend_')));
    const D2 = await mk('admin', newRecv({ importRows: (b) => ({ ok: true, importRowsVer: 1, items: b.rows.slice(1).map((r) => ({ n: r.n, status: 'new' })), counts: {} }) }));
    D2.ctx.impcLoadText_(CSV, ''); await D2.ctx.impcPlan_(); await settle();
    t('15-4 受け口の答えが送った行と合わない時は一覧にしない（取り込めない側に倒す）', D2.ctx.impcSt.plan === null && /送った行と合いませんでした/.test(D2.el('cm-pick').innerHTML) && !/impc-apply/.test(D2.el('cm-pick').innerHTML));
    const D3 = await mk('admin', newRecv({ importRows: (b) => ({ ok: true, importRowsVer: 1, items: b.rows.map((r) => ({ n: r.n, status: 'written' })), counts: {} }) }));
    D3.ctx.impcLoadText_(CSV, ''); await D3.ctx.impcPlan_(); await settle();
    t('15-4 知らない状態が返った時も一覧にしない', D3.ctx.impcSt.plan === null && !/impc-apply/.test(D3.el('cm-pick').innerHTML));

    /* 15-5 ✔︎の行だけ */
    const C = await mk('admin', newRecv());
    C.ctx.impcLoadText_(CSV, ''); await C.ctx.impcPlan_(); await settle();
    t('15-5 取り込める行には初め✔︎が付く', (C.el('cm-pick').innerHTML.match(/data-impck="/g) || []).length === 2 && /data-impck="0" checked/.test(C.el('cm-pick').innerHTML));
    C.ctx.onPickChange_({ target: { getAttribute: (k) => (k === 'data-impck' ? '0' : null), checked: false } });
    t('★15-5 ✔︎を外すとボタンの件数が減る', /data-act="impc-apply">取り込める 1 件を取り込む（確定）</.test(C.el('cm-pick').innerHTML));
    await C.ctx.impcApply_(); await settle();
    const ap = rowsOf(C, false);
    t('15-5 取り込む前に確かめの窓（件数）を出す', C.cnt.ask.some((x) => x.title === '過去の記録を取り込みます' && /^1 件を「確定」として/.test(x.lines[0])));
    t('★15-5 確定は dry:false で✔︎の付いた行だけを送る（外した行・照合できない行は送らない）', ap.length === 1 && ap[0].body.rows.length === 1 && ap[0].body.rows[0].n === 2 && ap[0].body.accessToken === 'at-kakuu', ap.map((c) => c.body.rows));
    t('15-5 取り込んだ件数を知らせ、最終開催日を読み直す', /1 件を取り込みました/.test(C.el('cm-pick').innerHTML) && C.ops().filter((o) => o === 'summary').length >= 2 && C.ctx.impcSt.plan === null);
    const Q = await mk('admin', newRecv(), { answer: false });
    Q.ctx.impcLoadText_(CSV, ''); await Q.ctx.impcPlan_(); await settle(); await Q.ctx.impcApply_(); await settle();
    t('15-5 確かめの窓で「やめる」を押したら送らない', rowsOf(Q, false).length === 0 && Q.ctx.impcSt.phase === 'planned');

    /* 15-6 50行で分けて送る */
    const many = ['利用者名,開催日'].concat(Array.from({ length: 120 }, (_, i) => '架空 一郎,' + ymd(i + 1))).join('\n');
    let live = 0, peak = 0;
    const M = await mk('admin', newRecv({ importRows: (b) => { live++; peak = Math.max(peak, live); return new Promise((ok) => setImmediate(() => { live--; ok({ ok: true, importRowsVer: 1, items: b.rows.map((r) => ({ n: r.n, status: 'new' })), counts: {}, written: b.dry ? 0 : b.rows.length, changed: 0 }); })); } }));
    M.ctx.impcLoadText_(many, ''); await M.ctx.impcPlan_(); await settle(60);
    const md = rowsOf(M, true);
    t('15-6 一覧を作る時は50行ずつ（50・50・20）順に送る', md.map((c) => c.body.rows.length).join(',') === '50,50,20' && peak === 1, md.map((c) => c.body.rows.length));
    t('15-6 n は重ならない', new Set([].concat(...md.map((c) => c.body.rows.map((r) => r.n)))).size === 120);
    await M.ctx.impcApply_(); await settle(60);
    const ma = rowsOf(M, false);
    t('15-6 確定も50行ずつ順に送り、書いた数を足して知らせる', ma.map((c) => c.body.rows.length).join(',') === '50,50,20' && peak === 1 && /120 件を取り込みました/.test(M.el('cm-pick').innerHTML), ma.map((c) => c.body.rows.length));

    /* 15-7 古い受け口 */
    const O1 = await mk('admin', { importRows: () => ({ ok: false, code: 'bad_input', error: '不明な操作です' }) });
    O1.ctx.impcLoadText_(CSV, ''); await O1.ctx.impcPlan_(); await settle();
    /* 差分の審査（2026-11-17）で文を変えた: 新しい受け口の入力の断り（bad_input）にも importRowsVer が付かず、error の文を読まない決まりでは
       Google の古い受け口の「不明な操作です」と見分けられないため、2つをまとめた1文にした（取り込みのボタンを出さない・送らないは同じ） */
    t('15-7 古い Google の受け口（bad_input・importRowsVer なし）は「この受け口が表を受け付けませんでした（何も書いていません）…」・取り込みのボタンを出さない',
      /この受け口が表を受け付けませんでした（何も書いていません）。受け口がまだ対応していないか、表の中に送れない値があります/.test(O1.el('cm-pick').innerHTML) && !/impc-apply/.test(O1.el('cm-pick').innerHTML) && rowsOf(O1, false).length === 0);
    const O2 = await mk('admin', { importRows: () => ({ error: 'unknown action', code: 'action' }) });
    O2.ctx.impcLoadText_(CSV, ''); await O2.ctx.impcPlan_(); await settle();
    t('15-7 古い res-write（code action）も同じ', /この受け口はまだ対応していません/.test(O2.el('cm-pick').innerHTML) && !/impc-apply/.test(O2.el('cm-pick').innerHTML));
    const O3 = await mk('admin', { importRows: () => ({ ok: true, items: [] }) });
    O3.ctx.impcLoadText_(CSV, ''); await O3.ctx.impcPlan_(); await settle();
    t('15-7 ok でも importRowsVer が 1 でない受け口は対応していない扱い', /この受け口はまだ対応していません/.test(O3.el('cm-pick').innerHTML));
    const O4 = await mk('admin', { importRows: () => ({ error: 'x', code: 'mfa' }) });
    O4.ctx.impcLoadText_(CSV, ''); await O4.ctx.impcPlan_(); await settle();
    t('15-7 2段階認証なし（code mfa）・管理者でない（role・not_admin）は分かる言葉で出す', /管理者（Google＋2段階認証）でログインしている時だけ使えます/.test(O4.el('cm-pick').innerHTML) && /何も書いていません/.test(O4.el('cm-pick').innerHTML));
    t('15-7 断りは code だけで読み分ける（error の文を読まない）', !/\.error\b/.test(cutF(S, 'impcOld_') + cutF(S, 'impcErr_') + cutF(S, 'impcSend_') + cutF(S, 'impcPlan_') + cutF(S, 'impcApply_')));

    /* 15-8 通信切れ */
    const U0 = await mk('admin', { importRows: () => NET });
    U0.ctx.impcLoadText_(CSV, ''); await U0.ctx.impcPlan_(); await settle();
    t('15-8 一覧を作る時に通信が切れたら一覧を出さず、何も書いていないと知らせる', U0.ctx.impcSt.plan === null && /一覧を作れませんでした/.test(U0.el('cm-pick').innerHTML) && /何も書いていません/.test(U0.el('cm-pick').innerHTML));
    const U = await mk('admin', newRecv({ importRows: (b) => (b.dry ? newRecv().importRows(b) : NET) }));
    U.ctx.impcLoadText_(CSV, ''); await U.ctx.impcPlan_(); await settle(); await U.ctx.impcApply_(); await settle();
    t('★15-8 確定で通信が切れたら「取り込めたか分かりません。一覧を作り直して確かめてください」と出し、やり直さない', /取り込めたか分かりません。一覧を作り直して確かめてください/.test(U.el('cm-pick').innerHTML) && rowsOf(U, false).length === 1);
    let k2 = 0;
    const U2 = await mk('admin', newRecv({ importRows: (b) => (b.dry ? newRecv().importRows(b) : (++k2 === 2 ? NET : newRecv().importRows(b))) }));
    U2.ctx.impcLoadText_(many, ''); await U2.ctx.impcPlan_(); await settle(60); await U2.ctx.impcApply_(); await settle(60);
    t('15-8 途中まで入った時は入った件数を出し、残りは送らない', /取り込めたか分かりません。一覧を作り直して確かめてください（それまでに 50 件を取り込みました）/.test(U2.el('cm-pick').innerHTML) && rowsOf(U2, false).length === 2);
    const B = await mk('admin', newRecv({ importRows: (b) => (b.dry ? newRecv().importRows(b) : new Promise(() => {})) }));
    B.ctx.impcLoadText_(CSV, ''); await B.ctx.impcPlan_(); await settle(); B.ctx.impcApply_(); await settle();
    const ev = { prevented: false, preventDefault() { this.prevented = true; } };
    B.ctx.onBeforeUnload_(ev);
    t('15-8 取り込みの途中は閉じる・読み込み直す前に止め、ボタンを押せない', ev.prevented === true && B.ctx.cmLeaveDirty_() === true && B.ctx.impcSt.phase === 'applying' && !/data-act="impc-apply"/.test(B.el('cm-pick').innerHTML) && /data-act="impc-paste" disabled/.test(B.el('cm-pick').innerHTML));
    B.ctx.showFieldOnly_();
    t('15-8 現場用へ切り替わったら、読んだ表・当て方・一覧を捨てる', B.ctx.impcSt === null && B.ctx.impcOk === false);
    /* 15-8b 表を読んでから取り込み終わるまでは、離れる前に確かめる（第8回の監査の気づき4・2026-11-18） */
    const LV = await mk('admin', newRecv());
    const lvEv = () => ({ prevented: false, preventDefault() { this.prevented = true; } });
    const lv0 = lvEv(); LV.ctx.onBeforeUnload_(lv0);
    t('15-8b 表を読む前は確かめない', LV.ctx.cmLeaveDirty_() === false && lv0.prevented === false);
    LV.ctx.impcLoadText_(CSV, '');
    LV.ctx.onPickChange_({ target: { getAttribute: (k) => (k === 'data-impc-col' ? '2' : null), value: 'conclusion' } });
    const lv1 = lvEv(); LV.ctx.onBeforeUnload_(lv1);
    t('★15-8b 表を読んで列を選んだ後に閉じる・読み込み直す時は止める', LV.ctx.impcSt.phase === 'loaded' && LV.ctx.cmLeaveDirty_() === true && lv1.prevented === true);
    await LV.ctx.impcPlan_(); await settle();
    const lv2 = lvEv(); LV.ctx.onBeforeUnload_(lv2);
    t('15-8b 一覧を作った後（取り込む前）も止める', LV.ctx.impcSt.phase === 'planned' && LV.ctx.cmLeaveDirty_() === true && lv2.prevented === true);
    await LV.ctx.impcApply_(); await settle();
    const lv3 = lvEv(); LV.ctx.onBeforeUnload_(lv3);
    t('15-8b 取り込み終えた後は止めない', LV.ctx.impcSt.phase === 'done' && LV.ctx.cmLeaveDirty_() === false && lv3.prevented === false);
    const LF = await mk('admin', newRecv({ importRows: (b) => (b.dry ? newRecv().importRows(b) : { ok: false, code: 'mfa' }) }));
    LF.ctx.impcLoadText_(CSV, ''); await LF.ctx.impcPlan_(); await settle(); await LF.ctx.impcApply_(); await settle();
    const lv4 = lvEv(); LF.ctx.onBeforeUnload_(lv4);
    t('15-8b 取り込みが断られて終わった後は、やり直すまで止める', LF.ctx.impcSt.phase === 'done' && LF.ctx.impcSt.err === true && LF.ctx.cmLeaveDirty_() === true && lv4.prevented === true);
    t('15-8b 閉じる時は同じ判定を使い、ログインの覆いは読んだ表では残さない（送信中だけ）', /if\(cmLeaveDirty_\(\)\)/.test(cutF(S, 'onBeforeUnload_')) && /impcSt&&impcSt\.phase==='applying'\); \}\}\)/.test(S));

    /* 15-9 端末に書かない・esc */
    const allowed = (w) => (w[1] === 'remove' && w[2] === 'cm_open_meeting') || (cmDueW(w) && w[1] === 'set');
    t('15-9 読む・一覧を作る・取り込むの間も localStorage・sessionStorage に書かない', [A, P, D, C, M, U2].every((T) => T.writes.every(allowed)), [].concat(...[A, P, D, C, M, U2].map((T) => T.writes.filter((w) => !allowed(w)))));
    t('15-9 取り込みの関数は保存の口を使わない', !/Storage|indexedDB|cookie/.test(['impcLoadText_', 'impcReadPaste_', 'impcReadFile_', 'impcLoadBytes_', 'impcPlan_', 'impcApply_', 'impcSend_', 'impcSetCol_', 'impcChange_'].map((n) => cutF(S, n)).join('\n')));
    const EVIL = '<img src=x onerror=alert(1)>', BREAK = '"><script>alert(1)</script>';
    const q = (v) => '"' + v.replace(/"/g, '""') + '"';
    const X = await mk('admin', newRecv({ importRows: (b) => ({ ok: true, importRowsVer: 1, items: b.rows.map((r) => ({ n: r.n, status: 'new', missing: [EVIL] })), counts: {} }) }));
    const evil = ['利用者名,開催日,開催時間,' + q(BREAK) + ',' + EVIL, '架空 一郎,' + ymd(5) + ',' + EVIL + ',' + EVIL + ',' + q(BREAK), q(BREAK) + ',' + EVIL + ',,,'].join('\n');
    X.ctx.impcLoadText_(evil, '');
    const xh1 = X.el('cm-pick').innerHTML;
    await X.ctx.impcPlan_(); await settle();
    const xh2 = X.el('cm-pick').innerHTML;
    const bad = (h) => /<img/i.test(h) || /<script/i.test(h) || /["']\s*on[a-z]+\s*=/i.test(h);
    t('15-9 見出し・セル・見本・知らせ（読めない日付・時間・当てていない列）に壊れた値を入れても、実行される形にならない', !!X.ctx.impcSt.plan && !bad(xh1) && !bad(xh2) &&
      xh1.indexOf('&lt;img src=x onerror=alert(1)&gt;') >= 0 && xh1.indexOf('&quot;&gt;&lt;script&gt;') >= 0 && xh2.indexOf('&lt;img src=x onerror=alert(1)&gt;') >= 0, xh2.slice(0, 300));
    /* 15-10 差分の審査（2026-11-17）の直し */
    const RG = await mk('admin', newRecv());
    const ragged = ['利用者名,開催日,結論', '架空 一郎,' + ymd(20) + ',架空の結論は二十字を超える長さの文で頭だけを出すかを確かめる', '架空 二郎,' + ymd(21) + ',架空,ずれた', '架空 一郎,' + ymd(22) + ',架空の結論3'].join('\n');
    RG.ctx.impcLoadText_(ragged, '');
    t('15-10 列の数が見出しと違う行は、読んだ時の知らせに行の番号を出す', /列の数が見出しと違う行が 1 行あります（2 件目/.test(RG.el('cm-pick').innerHTML));
    await RG.ctx.impcPlan_(); await settle();
    const rgh = RG.el('cm-pick').innerHTML, rgs = rowsOf(RG, true);
    t('★15-10 列の数が見出しと違う行は「列の数が見出しと違う（取り込みません）」の組に入れ、送らない・✔︎を付けない',
      /列の数が見出しと違う（取り込みません）：1 件/.test(rgh) && rgs.length === 1 && rgs[0].body.rows.map((r) => r.n).join(',') === '0,2' && rgh.indexOf('data-impck="1"') < 0 && /見出し 3 列・この行 4 列・2 件目/.test(rgh), rgs.map((c) => c.body.rows.map((r) => r.n)));
    t('15-10 一覧の各行に本文の欄の頭（20字）を出す', /<th scope="col">本文の頭<\/th>/.test(rgh) && rgh.indexOf('架空の結論は二十字を超える長さの文で頭だけを出すかを確かめる'.slice(0, 20) + '…') >= 0 && rgh.indexOf('架空の結論3') >= 0);
    const ST = await mk('admin', newRecv({ importRows: (b) => ({ ok: true, importRowsVer: 1, items: b.rows.map((r, i) => ({ n: r.n, status: ['exists', 'samedate', 'new'][i % 3], missing: [] })), counts: {} }) }));
    const three = ['利用者名,開催日', '架空 一郎,' + ymd(30), '架空 一郎,' + ymd(31), '架空 一郎,' + ymd(32), '架空 二郎,' + ymd(33), '架空 二郎,' + ymd(33)].join('\n');
    ST.ctx.impcLoadText_(three, ''); await ST.ctx.impcPlan_(); await settle();
    const sth = ST.el('cm-pick').innerHTML;
    t('15-10 受け口が返す送信済み・同じ日がもうある・表の中の重なりを組ごとに出す（取り込めるのは new だけ）',
      /送信済み（前に取り込んだ）：1 件/.test(sth) && /同じ方・同じ開催日の記録がもうある（取り込みません）：1 件/.test(sth) && /表の中に同じ方・同じ開催日が2行以上（どれも取り込みません）：2 件/.test(sth) && /取り込める 1 件を取り込む/.test(sth), sth.slice(0, 300));
    const BI = await mk('admin', { importRows: () => ({ ok: false, code: 'bad_input', error: 'x', importRowsVer: 1 }) });
    BI.ctx.impcLoadText_(CSV, ''); await BI.ctx.impcPlan_(); await settle();
    t('15-10 importRowsVer の付いた入力の断りは、受け口の断りの文で出す（何も書いていません）', /送った内容をサーバーが受け付けませんでした/.test(BI.el('cm-pick').innerHTML) && /何も書いていません/.test(BI.el('cm-pick').innerHTML) && !/まだ対応していません/.test(BI.el('cm-pick').innerHTML));
    const applyWith = async (res) => {
      const T = await mk('admin', newRecv({ importRows: (b) => (b.dry ? newRecv().importRows(b) : res(b)) }));
      T.ctx.impcLoadText_(CSV, ''); await T.ctx.impcPlan_(); await settle(); await T.ctx.impcApply_(); await settle();
      return T;
    };
    const unsureMsg = /取り込めたか分かりません。一覧を作り直して確かめてください/;
    for (const [name, res] of [['res-write の code db（503）', () => ({ error: 'x', code: 'db' })], ['Google の code server', () => ({ ok: false, code: 'server', error: 'x' })], ['code の無い断り', () => ({ error: '認証エラー' })], ['ok でも形が違う答え', () => ({ ok: true })]]) {
      const T = await applyWith(res);
      t('★15-10 確定で ' + name + ' の時は「取り込めたか分かりません」（何も書いていませんと偽らない）', unsureMsg.test(T.el('cm-pick').innerHTML) && !/何も書いていません/.test(T.el('cm-pick').innerHTML) && rowsOf(T, false).length === 1, T.ctx.impcSt.msg);
    }
    for (const [name, res, re] of [['入力の断り（bad_input）', () => ({ ok: false, code: 'bad_input', error: 'x' }), /送った内容をサーバーが受け付けませんでした/], ['権限（role）', () => ({ error: 'x', code: 'role' }), /管理者（Google＋2段階認証）/], ['2段階認証（mfa）', () => ({ error: 'x', code: 'mfa' }), /管理者（Google＋2段階認証）/], ['管理者でない（not_admin）', () => ({ ok: false, code: 'not_admin', error: 'x' }), /管理者（Google＋2段階認証）/]]) {
      const T = await applyWith(res);
      t('15-10 確定で ' + name + ' の時だけ「何も書いていません」', re.test(T.el('cm-pick').innerHTML) && /（何も書いていません）/.test(T.el('cm-pick').innerHTML) && !unsureMsg.test(T.el('cm-pick').innerHTML), T.ctx.impcSt.msg);
    }
    const W = await applyWith((b) => ({ ok: true, importRowsVer: 1, items: b.rows.map((r, i) => ({ n: r.n, status: i === 0 ? 'samedate' : 'exists' })), written: 0, changed: 1 }));
    t('15-10 ✔︎の数と書けた数が違う時は、取り込まなかった数と状態ごとの内訳を出す', /0 件を取り込みました。/.test(W.el('cm-pick').innerHTML) && /2 件は取り込みませんでした（同じ方・同じ開催日の記録がもうある 1 件・送信済み 1 件）。一覧を作り直すと理由が出ます/.test(W.el('cm-pick').innerHTML), W.ctx.impcSt.msg);
    t('15-10 changed の文は「取り込みの間にほかの端末の記録や名簿が変わった」', /取り込みの間にほかの端末の記録や名簿が変わった 1 件は入れていません/.test(W.el('cm-pick').innerHTML));
    const allowed2 = (w) => (w[1] === 'remove' && w[2] === 'cm_open_meeting') || (cmDueW(w) && w[1] === 'set');
    t('15-10 この場面でも端末に書かない', [RG, ST, W].every((T) => T.writes.every(allowed2)));
    const XH = await mk('admin', newRecv());
    XH.ctx.impcLoadText_(['利用者名,開催日,結論', '架空 一郎,' + ymd(6) + ',' + EVIL, '架空 二郎,' + ymd(7) + ',' + EVIL + ',' + EVIL].join('\n'), ''); await XH.ctx.impcPlan_(); await settle();
    t('15-10 本文の頭・列の数の知らせも esc を通す', !bad(XH.el('cm-pick').innerHTML) && XH.el('cm-pick').innerHTML.indexOf('&lt;img src=x onerr') >= 0 && /列の数が見出しと違う（取り込みません）：1 件/.test(XH.el('cm-pick').innerHTML));
    t('15-9 innerHTML は増やしていない（選ぶ一覧 pickerHtml_ の中に描く）', /impHtml_\(\)\+impcHtml_\(\)/.test(cutF(S, 'pickerHtml_')));
  }

  {
    /* 16. 録音から作った議事録のファイルを開く → 貼り付けと同じ道で振り分ける・端末に残さない */
    const EVIL = '<img src=x onerror=alert(1)>';
    const bad = (h) => /<img/i.test(h) || /<script/i.test(h) || /["']\s*on[a-z]+\s*=/i.test(h);
    const T = await opened();
    await T.ctx.openNew_('');
    const h = T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur);
    t('16 貼り付けの箱に「録音から作った議事録のファイル（.txt）を開く」とファイルの選び口（ラベル付き）を出す',
      /<label class="fl" for="cm-paste-file">または、録音から作った議事録のファイル（\.txt）を開く<\/label><input type="file" id="cm-paste-file" accept="\.txt,text\/plain">/.test(h));
    const file = (s) => ({ size: s.length * 3, text: () => Promise.resolve(s) });
    const tgt = (f) => ({ id: 'cm-paste-file', files: f ? [f] : [], value: 'x', getAttribute() { return null; } });
    const ev = tgt(file('\uFEFF◆利用者名：' + EVIL + '\n◆結論：ファイルの結論\n◆出席者：\n本人／架空　一郎'));
    T.ctx.onEdChange_({ target: ev }); await settle(); await settle();
    t('16 開いたファイルを各欄へ振り分ける（頭の BOM を外す）', T.ctx.ed.rec.conclusion === 'ファイルの結論' && T.ctx.ed.rec.sourceName === EVIL && T.ctx.ed.paste.charAt(0) === '◆', T.ctx.ed.rec);
    t('16 選び口の値を空に戻す（同じファイルをもう一度選べる）', ev.value === '');
    t('16 ファイルの中身を esc を通して描く', !bad(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)));
    const allowed = (w) => (w[1] === 'remove' && w[2] === 'cm_open_meeting') || (cmDueW(w) && w[1] === 'set');
    t('16 開いたファイルの中身を端末に書かない', T.writes.every(allowed), T.writes);
    const U = await opened();
    await U.ctx.openNew_('');
    U.ctx.onEdChange_({ target: tgt(file('   \n')) }); await settle();
    t('16 空のファイルは「ファイルに文字がありません」と出して欄に入れない', /ファイルに文字がありません/.test(U.ctx.ed.fileMsg));
    const uh = U.ctx.editorHtml_(U.ctx.ed, U.ctx.cur);
    t('16 断りは選び口のすぐ下に出し、貼り付けの箱を開いたままにする', /<details class="paste" id="cm-paste-box" open>/.test(uh) && /開くと、そのまま各欄へ振り分けます<\/span><p class="msg ng" role="alert">⚠ ファイルに文字がありません<\/p><\/div><\/details>/.test(uh));
    U.ctx.onEdChange_({ target: tgt({ size: CALC.INPUT_MAX * 4 + 1, text: () => Promise.resolve('◆結論：x') }) }); await settle();
    t('16 大きすぎるファイルは読まずに断る', /ファイルが大きすぎます/.test(U.ctx.ed.fileMsg) && U.ctx.ed.rec.conclusion !== 'x');
    U.ctx.onEdChange_({ target: tgt({ size: 10, text: () => Promise.reject(new Error('read')) }) }); await settle();
    t('16 読めない時は「ファイルを読めませんでした」', /ファイルを読めませんでした/.test(U.ctx.ed.fileMsg));
    U.ctx.onEdChange_({ target: tgt(file('����p����x')) }); await settle();
    t('16 UTF-8 でないファイル（読めない文字）は「UTF-8 で保存したファイルを」と出し、貼り付け欄に入れない', /UTF-8 で保存したファイル/.test(U.ctx.ed.fileMsg) && !/�/.test(U.ctx.ed.paste));
    U.ctx.onEdChange_({ target: tgt(file('◆結論：正しいファイル')) }); await settle(); await settle();
    t('16 失敗の後に正しいファイルで振り分けたら、断りの文を消す', U.ctx.ed.fileMsg === '' && U.ctx.ed.rec.conclusion === '正しいファイル' && !/role="alert">⚠ ファイル/.test(U.ctx.editorHtml_(U.ctx.ed, U.ctx.cur)));
    const R = await opened({ answer: false });
    await R.ctx.openNew_('');
    R.el('cm-paste').value = '◆結論：手で貼ったまだ振り分けていない文'; R.ctx.ed.paste = R.el('cm-paste').value;
    R.ctx.onEdChange_({ target: tgt(file('◆結論：ファイルの文')) }); await settle(); await settle();
    t('16 貼り付け欄に振り分けていない別の文がある時は確かめ、やめたら置き換えない', R.cnt.ask.some((x) => /貼り付け欄の文を置き換えますか/.test(x.title)) && R.ctx.ed.paste === '◆結論：手で貼ったまだ振り分けていない文' && R.ctx.ed.rec.conclusion !== 'ファイルの文');
    const V = await opened();
    await V.ctx.openNew_('');
    let release; const slow = { size: 10, text: () => new Promise((ok) => { release = ok; }) };
    V.ctx.onEdChange_({ target: tgt(slow) }); await settle();
    const e0 = V.ctx.ed; V.ctx.ed = Object.assign({}, e0); release('◆結論：遅れて届いた'); await settle(); await settle();
    t('16 読んでいる間に別の記録へ移ったら、届いた中身を捨てる', V.ctx.ed.rec.conclusion !== '遅れて届いた' && e0.rec.conclusion !== '遅れて届いた');
  }

  group('17. 1画面の手順（1 開く → 2 足りない欄 → 3 確定）・確定した記録のまとめての取り消し（2026-12-06 本人指示）');
  {
    const EVIL = '<img src=x onerror=alert(1)>';
    const bad = (h) => /<img/i.test(h) || /<script/i.test(h) || /["']\s*on[a-z]+\s*=/i.test(h);
    const T = await opened();
    await T.ctx.openNew_('');
    const st = (e) => T.ctx.stepsHtml_(e);
    let h = st(T.ctx.ed);
    t('17-1 新しい記録は手順1が「今ここ」・確定するは押せない・足りない欄の一覧はまだ出さない',
      /stp-i stp-now" aria-current="step"><span class="stp-n" aria-hidden="true">1<\/span>/.test(h) && /data-act="final" disabled>確定する/.test(h) && /議事録を開くと押せます/.test(h) && !/stp-need/.test(h), h);
    t('17-1 手順1に「議事録のファイルを開く」のボタン（貼り付けの箱のファイルの選び口を開く）', /data-act="step-file">議事録のファイルを開く<\/button>/.test(h) && /bx\.open=true/.test(cutF(S, 'stepFile_')) && /fi\.click\(\)/.test(cutF(S, 'stepFile_')));
    t('17-1 帯は記録の欄より前（題・見比べの直後）に、描き直せる箱 cm-steps-w の中に置く', /h\+='<div id="cm-steps-w">'\+stepsHtml_\(e\)\+'<\/div>';\n  if\(e\.view\)/.test(cutF(S, 'editorHtml_')));
    /* 振り分けた後（開催日・出席者・結論が無い議事録） */
    T.el('cm-paste').value = '◆利用者名：架空 一郎\n◆検討した項目：架空の項目\n◆検討内容：架空の内容';
    await T.ctx.cmParse_(); await settle();
    h = st(T.ctx.ed);
    t('17-2 振り分けた後は手順1が済み・手順2が「今ここ」', /stp-i stp-done"><span class="stp-n" aria-hidden="true">✓<\/span><span class="stp-b"><span class="stp-t">1\./.test(h) && /stp-i stp-now" aria-current="step"><span class="stp-n" aria-hidden="true">2/.test(h), h);
    t('17-2 足りない欄を欄の名前のボタンで並べる（開催日・出席者・結論）', /data-act="goto" data-k="heldDate">⚠ 開催日<\/button>：入っていません/.test(h) && /data-k="attendees">⚠ 出席者<\/button>/.test(h) && /data-k="conclusion">⚠ 結論<\/button>：空です/.test(h) && !/data-k="items">⚠/.test(h));
    t('17-2 確かめてほしい欄（確定はできる）は別に並べる', /確かめてほしい欄（確定はできます）/.test(h) && /class="lk wn" data-act="goto" data-k="place">開催場所<\/button>/.test(h));
    t('17-2 足りない欄がある間は確定するを押せない', /data-act="final" disabled>確定する/.test(h) && /⚠ の印の付いた欄を埋めると押せます/.test(h));
    t('17-2 欄の印は手順1が済んでから・finalGaps の need だけ・文字でも「⚠ 確定に必要」', /if\(!ed\|\|ed\.view\|\|!openedOf_\(ed\)\) return;/.test(cutF(S, 'paintNeed_')) && /gapsOf_\(ed\)\.need\.forEach/.test(cutF(S, 'paintNeed_')) && /'⚠ 確定に必要：'\+n\.why/.test(cutF(S, 'paintNeed_')) && /m\.textContent=/.test(cutF(S, 'paintNeed_')));
    t('17-2 入力のたびに帯と印だけを描き直す（欄・出席者・確かめの印・開催の理由・日付）', (cutF(S, 'onEdInput_').match(/paintSteps_\(\)/g) || []).length === 2 && (cutF(S, 'onEdChange_').match(/paintSteps_\(\)/g) || []).length === 2 && /paintNeed_\(\);\n\}/.test(cutF(S, 'paintEditor_')));
    /* 足りない欄を埋めた */
    Object.assign(T.ctx.ed.rec, fullRec(T.ctx));
    h = st(T.ctx.ed);
    t('17-3 足りない欄が無くなると手順3が「今ここ」で確定するを押せる（押すと今の確定の道 cmFinal_）', /stp-i stp-now" aria-current="step"><span class="stp-n" aria-hidden="true">3/.test(h) && /<button type="button" class="btn pri" data-act="final">確定する<\/button>/.test(h) && /確定に足りない欄はありません/.test(h) && /else if\(a==='final'\) cmFinal_\(\);/.test(cutF(S, 'onEdClick_')));
    T.ctx.ed.busy = true; h = st(T.ctx.ed); T.ctx.ed.busy = false;
    {
      const T2 = await opened(); await T2.ctx.openNew_('');
      let opt = null; T2.ctx.window.showOpenFilePicker = (o) => { opt = o; return Promise.resolve([{ getFile: () => Promise.resolve({ size: 20, text: () => Promise.resolve('◆結論：選んだファイル') }) }]); };
      T2.ctx.stepFile_(); await settle(); await settle();
      t('17-1b 手順1は Chrome のファイルを選ぶ窓（同じ id で前のフォルダを覚える）で開き、選んだファイルを振り分ける', opt && opt.id === 'cmMinutes' && T2.ctx.ed.rec.conclusion === '選んだファイル', opt);
      const T3 = await opened(); await T3.ctx.openNew_('');
      T3.ctx.window.showOpenFilePicker = () => Promise.reject(Object.assign(new Error('x'), { name: 'AbortError' }));
      T3.ctx.stepFile_(); await settle();
      t('17-1c 手順1のボタンの下にファイルの場所（ホームの「担当者会議の録音」→「結果」）を出す', /data-act="step-file">議事録のファイルを開く<\/button><span class="fhint stp-where">ファイルの場所：ホームの「担当者会議の録音」→「結果」/.test(T3.ctx.editorHtml_(T3.ctx.ed, T3.ctx.cur)));
      t('17-1b やめた時は何もしない', !T3.ctx.ed.fileMsg && !T3.ctx.ed.rec.conclusion);
      const T4 = await opened(); await T4.ctx.openNew_('');
      T4.ctx.window.showOpenFilePicker = () => Promise.resolve([{ getFile: () => Promise.reject(new Error('gone')) }]);
      T4.ctx.stepFile_(); await settle();
      t('17-1b 選んだファイルを読めない時は、窓を開き直さずに知らせる', /ファイルを開けませんでした/.test(T4.ctx.ed.fileMsg));
    }
    t('17-3 送っている間は手順のボタンも押せない', /data-act="final" disabled/.test(h) && /data-act="step-file" disabled/.test(h));
    T.ctx.ed.rec.sourceName = EVIL; T.ctx.ed.rec.heldDate = EVIL;
    h = st(T.ctx.ed);
    t('17-4 帯の中身は esc を通る（危ない値を入れても img・on〜 が出ない）', !bad(h) && /data-k="sourceName">⚠ 利用者名/.test(h) && /data-k="heldDate">⚠ 開催日<\/button>：形が違います/.test(h), h);
    const V = await opened({ gas: { list: () => ({ ok: true, rows: [row({ meetingId: 'M20260401100000' + '1101', status: 'final' })] }) } });
    await V.ctx.openMeeting_('M20260401100000' + '1101', true);
    h = V.ctx.stepsHtml_(V.ctx.ed);
    /* 長すぎる議事録は振り分けていないので手順1を済みにしない（反証レビュー 低8） */
    const LT = await opened();
    await LT.ctx.openNew_('');
    LT.el('cm-paste').value = '◆結論：' + 'あ'.repeat(CALC.INPUT_MAX + 10);
    await LT.ctx.cmParse_(); await settle();
    t('17-4b 長すぎて振り分けなかった時は手順1を「今ここ」のままにする', LT.ctx.ed.parse && LT.ctx.ed.parse.tooLong === true && LT.ctx.openedOf_(LT.ctx.ed) === false && /stp-now" aria-current="step"><span class="stp-n" aria-hidden="true">1/.test(LT.ctx.stepsHtml_(LT.ctx.ed)));
    t('17-4c 人数の文は2段組みの紙に合わせる（「表の下に続けて」と言わない・反証レビュー 中1）', T.ctx.attCountText_(12) === '12 名（保存・印刷は 20 名まで。10名からは印刷の表を2段組みにします）' && !/表の下に続けて/.test(S));
    t('17-4d 焦点は押した段（手順の帯か下のボタンの段）へ戻す（反証レビュー 低5）', /var inSteps=!!\(act&&a\.closest&&a\.closest\('#cm-steps-w'\)\);/.test(cutF(S, 'paintEditor_')) && /box\.querySelector\('\.ed-act'\)/.test(cutF(S, 'paintEditor_')));
    t('17-5 確定した記録は3つとも済み・ボタンは出さない', (h.match(/stp-done/g) || []).length === 3 && !/data-act="final"/.test(h) && !/data-act="step-file"/.test(h) && /まとめて取り消す時は/.test(h));
  }
  {
    const F1 = row({ meetingId: 'M20260401100000' + '2001', status: 'final', heldDate: '2026-04-01', rev: 4 });
    const F2 = row({ meetingId: 'M20260501100000' + '2002', status: 'final', heldDate: '2026-05-01', rev: 7 });
    const D1 = row({ meetingId: 'M20260601100000' + '2003', status: 'draft', heldDate: '2026-06-01', rev: 1 });
    const L = () => ({ ok: true, rows: [JSON.parse(JSON.stringify(D1)), JSON.parse(JSON.stringify(F2)), JSON.parse(JSON.stringify(F1))] });
    const T = await opened({ gas: { list: L } });
    let lh = T.el('cm-list').innerHTML;
    t('17-6 確定の記録がある時だけ「確定した記録をまとめて取り消す」を出す', /data-act="bulk-start">確定した記録をまとめて取り消す<\/button>/.test(lh));
    const Dr = await opened({ gas: { list: () => ({ ok: true, rows: [JSON.parse(JSON.stringify(D1))] }) } });
    t('17-6 下書きだけの方には出さない', !/bulk-start/.test(Dr.el('cm-list').innerHTML));
    T.ctx.bulkStart_();
    lh = T.el('cm-list').innerHTML;
    t('17-7 選ぶ一覧は確定の記録だけ（下書きは出さない）・初めは✔︎なしで押せない', /data-bk="M202604011000002001"/.test(lh) && /data-bk="M202605011000002002"/.test(lh) && !/data-bk="M202606011000002003"/.test(lh) && /data-act="bulk-run" disabled>選んだ 0 件を取り消す/.test(lh));
    T.ctx.bulkPick_(F1.meetingId, true); T.ctx.bulkPick_(F2.meetingId, true); T.ctx.bulkPick_(D1.meetingId, true);
    t('17-7 下書きの番号を混ぜても数えない（2件）', /選んだ 2 件を取り消す/.test(T.el('cm-list').innerHTML));
    const before = T.meetCalls().length;
    const ok = await T.ctx.bulkRun_(); await settle();
    const rms = T.meetCalls().slice(before).filter((c) => c.body.op === 'remove');
    t('17-8 理由を1回だけ聞き、各記録の今の版で「取り消す」を開催日の新しい順に1件ずつ送る', ok === true && T.cnt.ask.filter((x) => /まとめて取り消す/.test(x.title)).length === 1 &&
      rms.length === 2 && rms[0].body.meetingId === F2.meetingId && rms[0].body.baseRev === 7 && rms[1].body.meetingId === F1.meetingId && rms[1].body.baseRev === 4 &&
      rms.every((c) => c.body.editNote === '架空の理由' && c.body.id === '901'), rms.map((c) => c.body));
    t('17-8 取り消し以外の書き込み（保存・確定）を送らない', T.sent().slice(0).every((c) => c.body.op === 'remove'));
    t('17-8 終わったら「取り消しました：2 件」を出し、一覧を取り直す・選ぶ状態を閉じる', T.ctx.bulk === null && /✓ 取り消しました：2 件/.test(T.el('cm-list').innerHTML) && T.meetCalls().slice(before).some((c) => c.body.op === 'list'));
    const allowed = (w) => (w[1] === 'remove' && w[2] === 'cm_open_meeting') || cmDueW(w);
    t('17-8 端末に書かない（開いていた記録の印と札の件数だけ）', T.writes.every(allowed), T.writes);
    /* 途中で断られた */
    const C = await opened({ gas: { list: L, remove: (b) => b.meetingId === F2.meetingId ? { ok: false, code: 'conflict' } : { ok: true, record: row({ meetingId: b.meetingId, deleted: true }) } } });
    C.ctx.bulkStart_(); C.ctx.bulkPick_(F1.meetingId, true); C.ctx.bulkPick_(F2.meetingId, true);
    const okC = await C.ctx.bulkRun_(); await settle();
    t('17-9 ほかの端末で直されていた（conflict）ら、そこで止めて残りは送らない', okC === false && C.meetCalls().filter((c) => c.body.op === 'remove').length === 1 &&
      /⚠ 取り消しました：0 件。「2026年5月1日」の記録で止めました：選んだ後に、ほかの端末でこの記録が直されていました/.test(C.el('cm-list').innerHTML) && /止めた記録を含む 2 件は取り消していません/.test(C.el('cm-list').innerHTML), C.el('cm-list').innerHTML);
    const N = await opened({ gas: { list: L, remove: () => NET } });
    N.ctx.bulkStart_(); N.ctx.bulkPick_(F1.meetingId, true); N.ctx.bulkPick_(F2.meetingId, true);
    await N.ctx.bulkRun_(); await settle();
    t('17-10 通信が切れたら「取り消せたか確かめられませんでした」で止め、送り直さない', N.meetCalls().filter((c) => c.body.op === 'remove').length === 1 && /取り消せたか確かめられませんでした/.test(N.el('cm-list').innerHTML));
    t('17-10 届いたか分からない1件を「取り消していません」と言い切らず、一覧で確かめるよう出す（反証レビュー 中2）', !/取り消していません/.test(N.el('cm-list').innerHTML) && /一覧に残っているかで確かめてください。ほかの 1 件は送っていません/.test(N.el('cm-list').innerHTML), N.el('cm-list').innerHTML);
    t('17-10 接続先の無い端末に戻った時（NO_URL）は「何も送っていません」と分ける', /String\(r\.err&&r\.err\.message\|\|r\.err\)==='NO_URL'/.test(cutF(S, 'bulkRun_')) && /この記録から先は何も送っていません/.test(cutF(S, 'bulkRun_')));
    t('17-9 競合で止めた時は「選んだ後に、ほかの端末でこの記録が直されていました」（並べた表示の文を出さない・反証レビュー 低3）', /選んだ後に、ほかの端末でこの記録が直されていました/.test(C.el('cm-list').innerHTML) && !/横に並べています/.test(C.el('cm-list').innerHTML));
    const G = await opened({ gas: { list: L, remove: (b) => b.meetingId === F2.meetingId ? { ok: false, code: 'not_found' } : { ok: true, record: row({ meetingId: b.meetingId, deleted: true }) } } });
    G.ctx.bulkStart_(); G.ctx.bulkPick_(F1.meetingId, true); G.ctx.bulkPick_(F2.meetingId, true);
    await G.ctx.bulkRun_(); await settle();
    t('17-11 ほかの端末ですでに取り消されていた記録は数えずに続ける', G.meetCalls().filter((c) => c.body.op === 'remove').length === 2 && /✓ 取り消しました：1 件（ほかの端末ですでに取り消されていた 1 件を除く）/.test(G.el('cm-list').innerHTML));
    const Q = await opened({ gas: { list: L }, text: null });
    Q.ctx.bulkStart_(); Q.ctx.bulkPick_(F1.meetingId, true);
    await Q.ctx.bulkRun_(); await settle();
    /* 一覧の取り直しに失敗しても件数の知らせは隠さない（反証レビュー 低4） */
    const LF = await opened({ gas: { list: L } });
    LF.ctx.bulkNote = { t: '取り消しました：1 件', ng: false }; LF.ctx.listState = 'error';
    t('17-11 一覧を読めない時も、何件取り消したかの知らせは出す', /取り消しました：1 件/.test(LF.ctx.bulkHtml_()) && !/bulk-start/.test(LF.ctx.bulkHtml_()));
    /* 送っている途中は移れない（反証レビュー 低6） */
    LF.ctx.bulk = { sel: {}, busy: true, done: 0, total: 1 };
    const lv = await LF.ctx.confirmLeave_();
    t('17-11 まとめて取り消している途中は、ほかの方・記録へ移らない（離れる確かめにも数える）', lv === false && LF.cnt.toast.some((m) => /まとめて取り消している途中/.test(m)) && LF.ctx.cmLeaveDirty_() === true);
    LF.ctx.bulk = null;
    /* 関係のない書きかけでは「消して移る」を聞かず、書きかけを残す（反証レビュー 低7） */
    const KW = await opened({ gas: { list: L } });
    await KW.ctx.openNew_(''); KW.ctx.ed.rec.conclusion = '書きかけ'; KW.ctx.ed.touched = true; const keep = KW.ctx.ed;
    KW.ctx.bulkStart_(); KW.ctx.bulkPick_(F1.meetingId, true);
    await KW.ctx.bulkRun_(); await settle();
    t('17-11 取り消す記録でない書きかけは聞かずに残す', !KW.cnt.ask.some((x) => /保存していない入力があります/.test(x.title)) && KW.ctx.ed === keep && keep.rec.conclusion === '書きかけ' && KW.meetCalls().some((c) => c.body.op === 'remove'));
    t('17-12 理由の窓でやめたら何も送らない', Q.meetCalls().filter((c) => c.body.op === 'remove').length === 0 && Q.ctx.bulk !== null);
    const E = await opened({ gas: { list: L } });
    await E.ctx.openMeeting_(F1.meetingId, true);
    E.ctx.bulkStart_(); E.ctx.bulkPick_(F1.meetingId, true);
    await E.ctx.bulkRun_(); await settle();
    t('17-13 開いていた記録を取り消したら、右側を閉じる', E.ctx.ed === null);
    const Fd = await opened({ gas: { list: L } });
    Fd.ls.m.set('su_device_role', 'field');
    t('17-14 現場端末・書く操作を止めている時は出さない', Fd.ctx.bulkHtml_() === '' && (() => { Fd.ls.m.set('su_device_role', 'office'); Fd.ctx.writeStop = true; const r = Fd.ctx.bulkHtml_() === ''; Fd.ctx.writeStop = false; return r; })());
    const X = await opened({ gas: { list: () => ({ ok: true, rows: [row({ meetingId: 'M20260401100000' + '2009', status: 'final', kind: '<img src=x onerror=alert(1)>' })] }) } });
    X.ctx.bulkStart_();
    t('17-15 選ぶ一覧の開催の理由は esc を通る', !/<img/i.test(X.el('cm-list').innerHTML) && /&lt;img/.test(X.el('cm-list').innerHTML));
    t('17-16 一覧の✔︎は change で受け、まとめて送る間は記録を開かない', /\$\('cm-list'\)\.addEventListener\('change',onListChange_\);/.test(S) && /if\(a==='open'\)\{ if\(bulk&&bulk\.busy\) return;/.test(cutF(S, 'onListClick_')));
  }

  group('18. 週間計画へ渡す（結論のサービスの変更を次の計画の候補にする・2026-12-08 本人指示）');
  {
    const MP = require(path.join(ROOT, 'meeting-plan-calc.js'));
    const TXT = '・通所介護（入浴あり）を 月・水・金 9:00〜16:00 で追加 12月1日から\n架空 一郎さんは訪問介護を週2回にしたい\n夜は2時と5時に様子を見る。';
    const R = row({ meetingId: 'M20261120100000' + '3001', status: 'final', heldDate: '2026-11-20', conclusion: TXT });
    const D = row({ meetingId: 'M20261120100000' + '3002', status: 'draft', heldDate: '2026-11-20', conclusion: TXT });
    const sent = [], opens = [];
    const win = { postMessage(m, o) { sent.push({ m, o }); } };
    const W = { MeetingPlanCalc: MP, open(u, n) { opens.push([u, n]); return win; } };
    const T = await opened({ gas: { list: () => ({ ok: true, rows: [R, D] }) }, window: W });
    T.ctx.location.origin = 'https://example.test';
    await T.ctx.openMeeting_(R.meetingId, false);
    t('18-1 確定した記録に「週間計画へ渡す」が出る', /data-act="to-plan"/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)));
    const w0 = T.writes.length;
    await T.ctx.cmToPlan_(); await settle();
    const ask = T.cnt.ask[T.cnt.ask.length - 1];
    t('18-2 確かめの窓に渡す候補と、渡さない行（理由つき）が出る', ask && /候補を1件/.test(ask.title) && ask.lines.some((l) => /^✓ 追加：通所介護（入浴あり）　月・水・金/.test(l)) &&
      ask.lines.some((l) => /^⚠ 渡しません：「架空 一郎さんは訪問介護を週2回にしたい」/.test(l)), ask);
    t('18-3 週間計画を新しいタブで開く（URL は入居者の番号と「会議から」の印だけ）', opens.length === 1 && opens[0][0] === 'care-schedule.html?masterId=' + encodeURIComponent(String(T.ctx.cur.id)) + '&from=meeting' && opens[0][1] === '_blank', opens);
    t('18-4 端末（localStorage・sessionStorage）に候補を書かない', T.writes.slice(w0).every((w) => !/cands|通所介護/.test(JSON.stringify(w))), T.writes.slice(w0));
    T.ctx.cmPlanOnMsg_({ origin: 'https://evil.test', source: win, data: { type: 'su-cm-plan-ready' } });
    T.ctx.cmPlanOnMsg_({ origin: 'https://example.test', source: {}, data: { type: 'su-cm-plan-ready' } });
    t('18-5 ほかのサイト・開いたタブでない相手には答えない', sent.length === 0);
    T.ctx.cmPlanOnMsg_({ origin: 'https://example.test', source: win, data: { type: 'su-cm-plan-ready' } });
    T.ctx.cmPlanOnMsg_({ origin: 'https://example.test', source: win, data: { type: 'su-cm-plan-ready' } });
    const b = sent[0] && sent[0].m && sent[0].m.body;
    t('18-6 開いたタブにだけ1回答え、送る先は同じサイト', sent.length === 1 && sent[0].o === 'https://example.test' && sent[0].m.type === 'su-cm-plan', sent);
    t('18-7 渡す本文は番号・開催日・使える候補だけ（原文・氏名なし）', b && b.mid === String(T.ctx.cur.id) && b.held === '2026-11-20' && b.cands.length === 1 && !/架空|line/.test(JSON.stringify(b)), b);
    t('18-8 受け取った週間計画が確かめ直せる形', !!MP.normPayload(JSON.parse(JSON.stringify(b))));
    await T.ctx.openMeeting_(D.meetingId, false);
    t('18-9 下書きには出さない', !/data-act="to-plan"/.test(T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur)));
    const N = await opened({ gas: { list: () => ({ ok: true, rows: [row({ meetingId: 'M20261120100000' + '3003', status: 'final', conclusion: '夜は様子を見る' })] }) }, window: W });
    await N.ctx.openMeeting_('M20261120100000' + '3003', false);
    const o0 = opens.length;
    await N.ctx.cmToPlan_(); await settle();
    t('18-10 変更が見つからない時は書き方を知らせ、タブを開かない', opens.length === o0 && /見つかりませんでした/.test(N.cnt.ask[N.cnt.ask.length - 1].title));
    const P = await opened({ gas: { list: () => ({ ok: true, rows: [R] }) }, window: { MeetingPlanCalc: MP, open() { return null; } } });
    await P.ctx.openMeeting_(R.meetingId, false);
    await P.ctx.cmToPlan_(); await settle();
    t('18-11 タブを開けない時は知らせて、渡す相手を控えない', P.cnt.toast.some((m) => /開けませんでした/.test(m)) && P.ctx.cmPlanHand_ === null);
    const Q = await opened({ gas: { list: () => ({ ok: true, rows: [R] }) }, window: W, answer: false });
    await Q.ctx.openMeeting_(R.meetingId, false);
    const o1 = opens.length;
    await Q.ctx.cmToPlan_(); await settle();
    t('18-12 確かめの窓で「やめる」ならタブを開かない', opens.length === o1);
    const Z = await opened({ gas: { list: () => ({ ok: true, rows: [R] }) } });
    await Z.ctx.openMeeting_(R.meetingId, false);
    t('18-13 部品（meeting-plan-calc.js）が読めない時はボタンを出さない', !/data-act="to-plan"/.test(Z.ctx.editorHtml_(Z.ctx.ed, Z.ctx.cur)));
  }

  group('19. 次回の担当者会議の候補日と招集の文（2026-12-09 本人指示）');
  {
    const EVIL = '<img src=x onerror=alert(1)>';
    const unsafe = (h) => /<img/i.test(h) || /<script/i.test(h) || /["']\s*on[a-z]+\s*=/i.test(h);
    const back = (n) => CALC.todayJST(Date.now() - n * 86400000);
    const RX = { 905: { id: 905, name: '架空 五郎', room: '105', careLevel: '要介護3', careCertStart: '2026-01-01', careCertEnd: '2099-12-31', hospitalized: false,
      careOffice: '架空居宅', careManager: '架空 花子', medsRegular: '架空薬',
      family: [{ name: '架空 春子', relation: '長女', kp: true, phone: '000-0000-0000', address: '架空の住所' }, { name: '架空 夏子', relation: '次女', kp: false }] } };
    const P1 = row({ meetingId: 'M20260601100000' + '5501', residentId: '905', sourceName: '架空 五郎', heldDate: back(170), place: '架空の相談室', issues: '入浴の回数',
      attendees: [{ role: '訪問介護', name: '架空 一郎' }] });
    const handler = (opt) => (b) => {
      if (b.action === 'getResident') return { record: JSON.parse(JSON.stringify((opt && opt.res) || RX[b.id])) };
      if (b.action === 'getBulk') return opt && opt.bulk ? opt.bulk() : { error: '不明なaction' };
      return gas({ list: () => ({ ok: true, rows: (opt && opt.rows) || [P1] }), summary: (opt && opt.summary) || (() => ({ ok: true, residents: {} })) })(b);
    };
    const RS5 = { v: 1, residents: [{ masterId: '905', name: '架空 五郎', room: '105', active: true }, { masterId: '906', name: '架空 六郎', room: '106', active: true }] };
    const T = load({ roster: RS5, handler: handler() });
    T.ctx.navigator = { clipboard: { text: null, writeText(x) { this.text = x; return Promise.resolve(); } } };
    await T.ctx.openPerson_('905'); await settle();
    const nx = T.el('cm-next').innerHTML;
    t('19-1 入居者を開くと、次回の候補日（前回から6か月）を日付・残りの日数つきで出す', T.el('cm-next').hidden === false && /前回から6か月/.test(nx) && /あと 1[0-9] 日/.test(nx) && /data-act="inv-cand"/.test(nx), nx);
    t('19-2 ご家族は氏名・続柄・キーパーソンの印だけを持つ（電話・住所・処方は持たない）', T.ctx.cur.family.length === 2 && !/000-0000|架空の住所/.test(JSON.stringify(T.ctx.cur)) && !('medsRegular' in T.ctx.cur));
    await T.ctx.onNextClick_({ target: { closest: () => ({ getAttribute: (k) => (k === 'data-act' ? 'inv-cand' : '0') }) } });
    const r1 = T.ctx.invResult_(), tx = r1.ok ? r1.lines.join('\n') : '';
    t('19-3 「この日で招集の文を作る」で日付・場所（前回の場所）・議題の案（前回の残された課題を含む）が入る',
      T.ctx.inv && T.ctx.inv.date === T.ctx.candsNow_().list[0].date && T.ctx.inv.place === '架空の相談室' && /前回の残された課題の確かめ/.test(T.ctx.inv.agenda), T.ctx.inv);
    t('19-4 ケアマネージャーとキーパーソンのご家族は初めから✔︎、ほかのご家族・前回までの出席者は外す',
      r1.ok && /ケアマネージャー（架空居宅）　架空 花子\u69d8/.test(tx) && /ご家族（長女）　架空 春子\u69d8/.test(tx) && !/架空 夏子/.test(tx) && !/架空 一郎/.test(tx)
      && T.ctx.inv.who.some((w) => w.name === '架空 一郎' && w.on === false), tx);
    {
      const keep = T.ctx.meetings;
      T.ctx.meetings = keep.concat([row({ meetingId: 'M20260501100000' + '5502', residentId: '905', heldDate: back(200),
        attendees: [{ role: '居宅介護支援 介護支援専門員', name: '架空花子' }, { role: '長女', name: '架空　春子' }, { role: '本人', name: '架空 五郎' }] })]);
      const w2 = T.ctx.invWho_();
      T.ctx.meetings = keep;
      t('19-4b 前回までの出席者のうち、ケアマネージャー・ご家族と同じ氏名（空白の違いは同じと見る）の方は重ねて並べない',
        w2.filter((w) => String(w.name).replace(/[\s　]+/g, '') === '架空花子').length === 1
        && w2.filter((w) => String(w.name).replace(/[\s　]+/g, '') === '架空春子').length === 1
        && w2.some((w) => w.name === '架空 五郎') && w2.some((w) => w.name === '架空 一郎'), w2);
    }
    const ix = T.ctx.inv.who.findIndex((w) => w.name === '架空 一郎');
    T.ctx.onNextChange_({ target: { id: '', checked: true, getAttribute: (k) => (k === 'data-inv-who' ? String(ix) : null) } });
    T.ctx.onNextInput_({ target: { id: 'cm-inv-time', value: '14:00〜14:30' } });
    T.ctx.onNextInput_({ target: { id: 'cm-inv-extra', value: '福祉用具　架空 七郎\n' } });
    const tx2 = T.ctx.invResult_().lines.join('\n');
    t('19-5 ✔︎・時間・手で足した方が文に入る', /訪問介護　架空 一郎\u69d8/.test(tx2) && /14:00〜14:30/.test(tx2) && /福祉用具　架空 七郎\u69d8/.test(tx2), tx2);
    await T.ctx.invCopy_();
    t('19-6 コピーは見本と同じ文をクリップボードへ（端末の保存には書かない）', T.ctx.navigator.clipboard.text === tx2 && T.cnt.toast.some((m) => /コピーしました/.test(m)));
    const before = T.sent().length;
    await T.ctx.invToDraft_(); await settle();
    const er = T.ctx.ed && T.ctx.ed.rec;
    t('19-7 「この日で決めて下書きに残す」は新しい記録の編集に日付・時間・場所・議題・出席者を入れるだけ（自分では送らない）',
      er && er.heldDate === T.ctx.inv.date && er.timeText === '14:00〜14:30' && er.place === '架空の相談室' && /前回の残された課題/.test(er.items)
      && er.attendees.some((a) => a.name === '架空 花子') && T.sent().length === before && T.ctx.ed.mode === 'new', er);
    t('19-8 先の日付の下書きは保存できる（checkSave が止めない）・確定は今日より後で止まる', CALC.checkSave(er).stop === '' && /今日より後/.test(CALC.checkFinal(er, { today: TODAY, residentOk: true }).stop));
    const local = T.writes.filter((w) => w[0] === 'local');
    t('19-9 候補日・招集の文の間に localStorage へ書かない', local.length === 0, local);

    const D1 = row({ meetingId: 'M20261209100000' + '5502', residentId: '905', status: 'draft', heldDate: CALC.todayJST(Date.now() + 10 * 86400000), kind: '認定の更新', timeText: '10:00〜',
      place: '架空の会議室', items: '架空の議題', attendees: [{ role: '本人', name: '架空 五郎' }] });
    const U = load({ roster: RS5, handler: handler({ rows: [P1, D1] }) });
    await U.ctx.openPerson_('905'); await settle();
    t('19-10 先の日付の下書きを「決まっている会議」として出す', /決まっている会議（下書き）・認定の更新・10:00〜/.test(U.el('cm-next').innerHTML) && /data-act="inv-draft"/.test(U.el('cm-next').innerHTML));
    await U.ctx.onNextClick_({ target: { closest: () => ({ getAttribute: (k) => (k === 'data-act' ? 'inv-draft' : D1.meetingId) }) } });
    const tu = U.ctx.invResult_().lines.join('\n');
    t('19-11 決まっている会議からは、その日付・時間・場所・議題・出席者で作る（下書きに残すボタンは出さない）',
      /10:00〜/.test(tu) && /架空の会議室/.test(tu) && /架空の議題/.test(tu) && /本人　架空 五郎\u69d8/.test(tu) && !/inv-draft-new/.test(U.ctx.invHtml_()), tu);

    const H = load({ roster: RS5, handler: handler({ res: Object.assign({}, RX[905], { hospitalized: true }) }) });
    await H.ctx.openPerson_('905'); await settle();
    t('19-12 入院中は退院の予定日の欄を出し、6か月の候補は出さない', /id="cm-dplan"/.test(H.el('cm-next').innerHTML) && !/前回から6か月/.test(H.el('cm-next').innerHTML) && /予定日を入れると/.test(H.el('cm-next').innerHTML));
    const dp = CALC.todayJST(Date.now() + 5 * 86400000);
    H.ctx.onNextChange_({ target: { id: 'cm-dplan', value: dp } });
    t('19-13 退院の予定日を入れると、その日を候補日に出す（メモリだけ・端末に書かない）', H.ctx.dplan === dp && /退院（予定日）/.test(H.el('cm-next').innerHTML) && H.writes.filter((w) => w[0] === 'local').length === 0);
    await H.ctx.openPerson_('905'); await settle();
    t('19-14 方を開き直すと退院の予定日と招集の文の入力を捨てる', H.ctx.dplan === '' && H.ctx.inv === null);

    const X = load({ roster: RS5, handler: handler({ res: Object.assign({}, RX[905], { name: EVIL, careManager: EVIL, family: [{ name: EVIL, relation: EVIL, kp: true }] }),
      rows: [row({ residentId: '905', sourceName: EVIL, heldDate: back(170), place: EVIL, issues: EVIL, attendees: [{ role: EVIL, name: EVIL }] }),
        row({ meetingId: 'M20261209100000' + '5509', residentId: '905', status: 'draft', heldDate: CALC.todayJST(Date.now() + 3 * 86400000), kind: '認定の更新', timeText: EVIL })] }) });
    await X.ctx.openPerson_('905'); await settle();
    await X.ctx.onNextClick_({ target: { closest: () => ({ getAttribute: (k) => (k === 'data-act' ? 'inv-cand' : '0') }) } });
    const xh = X.ctx.nextHtml_(), xp = X.ctx.invPvHtml_(), xr = X.ctx.invResult_();
    t('19-15 危ない値（氏名・所属・場所・時間）を入れても、候補日の欄・見本・紙に実行される形が入らない',
      !unsafe(xh) && !unsafe(xp) && xr.ok && !unsafe(X.ctx.invPrintHtml_(xr)) && xh.indexOf('&lt;img') >= 0 && xp.indexOf('&lt;img') >= 0);

    const F = load({ roster: RS5, role: 'field', handler: handler() });
    F.ctx.paintNext_();
    t('19-16 現場端末では候補日の欄を出さない・認定期間を読みに行かない', F.el('cm-next').hidden === true && F.el('cm-next').innerHTML === '');
    const lc = await F.ctx.loadCerts_();
    t('19-17 現場端末では入居者マスタの一覧を読まない', lc === null && F.calls.length === 0);

    const SUM = { 905: { lastHeld: back(170) }, 906: { lastHeld: back(10) } };
    const B = load({ roster: RS5, handler: handler({ summary: () => ({ ok: true, residents: SUM }),
      bulk: () => ({ rows: [{ id: 905, name: '架空 五郎', careCertStart: '2026-01-01', careCertEnd: '2099-12-31', family: [{ name: '架空 春子' }], phone: '000' },
        { id: 906, name: '架空 六郎', careCertStart: '2026-01-01', careCertEnd: CALC.todayJST(Date.now() + 20 * 86400000) }] }) }) });
    await B.ctx.showPicker_(); await settle();
    const due = JSON.parse(B.ls.getItem('cm_menu_due') || 'null');
    t('19-18 選ぶ画面で認定期間を読めた時は、札の控えに次回の候補日の人数（過ぎた・30日以内）を足す（件数と日付だけ）',
      due && due.cand === true && due.cOver === 0 && due.cSoon === 2 && Object.keys(due).sort().join(',') === 'at,cOver,cSoon,cand,cm,overdue,soon,v', due);
    t('19-19 選ぶ画面の一覧に次回の候補日を出す', /次回の候補 .*前回から6か月/.test(B.el('cm-pick').innerHTML) && /次回の候補 .*認定の更新/.test(B.el('cm-pick').innerHTML), B.el('cm-pick').innerHTML);
    t('19-20 認定期間だけをメモリに持つ（家族・電話は持たない）', JSON.stringify(B.ctx.certs) === JSON.stringify({ 905: { careCertStart: '2026-01-01', careCertEnd: '2099-12-31' }, 906: { careCertStart: '2026-01-01', careCertEnd: CALC.todayJST(Date.now() + 20 * 86400000) } }), B.ctx.certs);
    const N = load({ roster: RS5, handler: handler({ summary: () => ({ ok: true, residents: SUM }) }) });
    await N.ctx.showPicker_(); await settle();
    const due2 = JSON.parse(N.ls.getItem('cm_menu_due') || 'null');
    t('19-21 認定期間を読めない時は今までどおり6か月の分だけを書き、一覧にそう知らせる', due2 && due2.cand === undefined && /6か月の分だけで出しています/.test(N.el('cm-pick').innerHTML), due2);

    /* 反証レビュー 2026-12-09 で見つけた所 */
    let releaseBulk; const bulkP = new Promise((r) => { releaseBulk = r; });
    const L = load({ roster: RS5, handler: handler({ summary: () => ({ ok: true, residents: SUM }),
      bulk: () => bulkP.then(() => ({ rows: [{ id: 905, careCertStart: '2026-01-01', careCertEnd: '2099-12-31' }, { id: 906, careCertStart: '2026-01-01', careCertEnd: CALC.todayJST(Date.now() + 20 * 86400000) }] })) }) });
    L.ctx.showPicker_(); await settle();
    const dA = JSON.parse(L.ls.getItem('cm_menu_due') || 'null');
    L.ctx.openPerson_('905'); await settle();
    releaseBulk(); await settle(60);
    const dB = JSON.parse(L.ls.getItem('cm_menu_due') || 'null');
    t('19-22 最終開催日の要約が届いた時点で札の控えを書き、認定期間が方を開いた後に届いても次回の候補日の人数を書く',
      dA && dA.cand === undefined && dB && dB.cand === true && dB.cSoon === 2, [dA, dB]);
    const Z = load({ roster: RS5, handler: handler({ summary: () => ({ ok: true, residents: SUM }), bulk: () => ({ rows: [] }) }) });
    await Z.ctx.showPicker_(); await settle();
    const dZ = JSON.parse(Z.ls.getItem('cm_menu_due') || 'null');
    t('19-23 入居者マスタの一覧が0件の時は認定期間を読めた扱いにしない（札は6か月の分だけ・一覧にそう知らせる）',
      Z.ctx.certsState === 'error' && dZ && dZ.cand === undefined && /6か月の分だけで出しています/.test(Z.el('cm-pick').innerHTML), [Z.ctx.certsState, dZ]);

    const Q = load({ roster: RS5, handler: handler() });
    Q.ctx.navigator = { clipboard: { writeText() { return Promise.resolve(); } } };
    await Q.ctx.openPerson_('905'); await settle();
    const ccl = { target: { closest: () => ({ getAttribute: (k) => (k === 'data-act' ? 'inv-cand' : '0') }) } };
    await Q.ctx.onNextClick_(ccl);
    t('19-24 前回から6か月の候補から作った招集の文だけ「6か月」と書き、理由を選んでいない下書きからは書かない',
      /前回の会議から6か月/.test(Q.ctx.invResult_().lines.join('\n')) && Q.ctx.inv.interval === true);
    Q.ctx.onNextInput_({ target: { id: 'cm-inv-place', value: '架空の別室' } });
    let asked = 0;
    Q.ctx.askConfirm_ = () => { asked++; return Promise.resolve(false); };
    await Q.ctx.onNextClick_({ target: { closest: () => ({ getAttribute: (k) => (k === 'data-act' ? 'inv-close' : '') }) } });
    await Q.ctx.onNextClick_(ccl);
    const kept = Q.ctx.inv && Q.ctx.inv.place === '架空の別室';
    const left0 = await Q.ctx.goOther_();
    t('19-25 招集の文に書いた後は、閉じる・別の候補・ほかの方へ移る前に確かめ、やめれば書いた内容を残す',
      asked === 3 && kept && left0 === false && Q.ctx.inv && Q.ctx.inv.place === '架空の別室' && Q.ctx.cmLeaveDirty_() === true, asked);
    const lv = await Q.ctx.confirmLeave_();
    t('19-25b 記録を開く・新しい記録（招集の文を捨てない道）では、招集の文のことを聞かない', lv === true && asked === 3, asked);
    Q.ctx.askConfirm_ = () => { asked++; return Promise.resolve(true); };
    await Q.ctx.onNextClick_({ target: { closest: () => ({ getAttribute: (k) => (k === 'data-act' ? 'inv-close' : '') }) } });
    t('19-26 確かめで「消して進む」を選んだ時だけ閉じる', Q.ctx.inv === null && asked === 4);
    await Q.ctx.onNextClick_(ccl);
    Q.ctx.showFieldOnly_();
    t('19-27 現場端末へ切り替えた時は、候補日の欄と招集の文の中身も捨てて隠す', Q.el('cm-next').innerHTML === '' && Q.el('cm-next').hidden === true && Q.ctx.inv === null && Q.ctx.certsMemo === null);

    const M2 = load({ roster: RS5, handler: handler({ summary: () => ({ ok: true, residents: SUM }),
      bulk: () => ({ rows: [{ id: 905, careCertStart: '2026-01-01', careCertEnd: '2099-12-31' }] }) }) });
    await M2.ctx.showPicker_(); await settle();
    await M2.ctx.showPicker_(); await settle();
    await M2.ctx.refreshMenuDue_(); await settle();
    const nBulk = M2.calls.filter((c) => c && c.body && c.body.action === 'getBulk').length;
    t('19-28 入居者マスタの一覧（全員の記録を読む口）は1つのページで1回だけ読み、選ぶ画面を開き直しても・札を数え直しても読み直さない', nBulk === 1 && M2.ctx.certsState === 'ok', nBulk);

    /* 2026-12-09 本人指示: 新しい保存先では認定期間だけの口（SUResRead.certs → res_cert_list・統合 0191・開いた記録を残さない）を読む */
    const certsCalls = [];
    const fakeRR = (impl) => ({ certs(gas, o) { certsCalls.push(o && o.screen); return impl(gas); }, call(b, g) { return g(); }, write(b, g) { return g(); }, liveReady() { return Promise.resolve(false); } });
    const LV = load({ roster: RS5, window: { SUResRead: fakeRR(() => Promise.resolve({ certOnly: true, rows: [
      { id: '905', active: true, careCertStart: '2026-01-01', careCertEnd: '2099-12-31', careChange: back(5) },
      { id: '906', active: true, careCertStart: '2026-01-01', careCertEnd: CALC.todayJST(Date.now() + 20 * 86400000), careChange: '' }] })) },
      handler: handler({ summary: () => ({ ok: true, residents: SUM }) }) });
    await LV.ctx.showPicker_(); await settle();
    await LV.ctx.showPicker_(); await settle();
    const dLV = JSON.parse(LV.ls.getItem('cm_menu_due') || 'null');
    t('19-29 新しい保存先では認定期間だけの口を1回だけ読み、全員の記録を読む口（getBulk）は送らない',
      certsCalls.length === 1 && certsCalls[0] === 'care-meeting' && LV.calls.filter((c) => c.body && c.body.action === 'getBulk').length === 0 && LV.ctx.certsState === 'ok', [certsCalls, LV.calls.map((c) => c.body.action)]);
    t('19-30 区分変更を記録した日をメモリに持ち（その方だけ）、選ぶ画面の行に区分変更の候補日を出す',
      JSON.stringify(LV.ctx.certs) === JSON.stringify({ 905: { careCertStart: '2026-01-01', careCertEnd: '2099-12-31', careChange: back(5) }, 906: { careCertStart: '2026-01-01', careCertEnd: CALC.todayJST(Date.now() + 20 * 86400000) } })
        && /次回の候補 .*区分変更/.test(LV.el('cm-pick').innerHTML), [LV.ctx.certs, LV.el('cm-pick').innerHTML]);
    t('19-31 メニューの札の控えも区分変更の候補日（過ぎた）を数える（件数と日付だけ）',
      dLV && dLV.cand === true && dLV.cOver === 1 && dLV.cSoon === 1 && Object.keys(dLV).sort().join(',') === 'at,cOver,cSoon,cand,cm,overdue,soon,v', dLV);
    certsCalls.length = 0;
    const LF = load({ roster: RS5, window: { SUResRead: fakeRR(() => Promise.reject(Object.assign(new Error('x'), { code: 'PGRST202' }))) },
      handler: handler({ summary: () => ({ ok: true, residents: SUM }), bulk: () => ({ rows: [{ id: 905, careCertStart: '2026-01-01', careCertEnd: '2099-12-31' }] }) }) });
    await LF.ctx.showPicker_(); await settle();
    t('19-32 認定期間だけの口が読めない時は、全員の記録を読む口にも Google にも流さず、6か月の分だけで出してそう知らせる',
      certsCalls.length === 1 && LF.calls.filter((c) => c.body && c.body.action === 'getBulk').length === 0 && LF.ctx.certsState === 'error'
        && /6か月の分だけで出しています/.test(LF.el('cm-pick').innerHTML), LF.calls.map((c) => c.body.action));
    certsCalls.length = 0;
    const LG = load({ roster: RS5, window: { SUResRead: fakeRR((gas) => gas()) },
      handler: handler({ summary: () => ({ ok: true, residents: SUM }), bulk: () => ({ rows: [{ id: 905, careCertStart: '2026-01-01', careCertEnd: '2099-12-31', careChange: '2026-01-01' }] }) }) });
    await LG.ctx.showPicker_(); await settle();
    const bodyG = LG.calls.find((c) => c.body && c.body.action === 'getBulk');
    t('19-33 切り替える前・Google だけの施設は、今までどおり Google へ getBulk を同じ形（合言葉つき・POST の本文）で送る',
      certsCalls.length === 1 && bodyG && bodyG.url === URL0 && bodyG.body.token === 'tok-kakuu' && bodyG.opt.method === 'POST' && LG.ctx.certsState === 'ok');
    const FV = load({ role: 'field', roster: RS5, window: { SUResRead: fakeRR(() => Promise.resolve({ rows: [] })) }, handler: handler() });
    certsCalls.length = 0;
    try { await FV.ctx.loadCerts_(); } catch (e) { /* 何もしない */ }
    t('19-34 現場端末では認定期間だけの口も呼ばない', certsCalls.length === 0);
    /* 反証レビュー 2026-12-09 */
    let oldCalls = 0;
    const LO = load({ roster: RS5, window: { SUResRead: { call(b, g) { oldCalls++; return g(); }, write(b, g) { return g(); }, liveReady() { return Promise.resolve(false); } } },
      handler: handler({ summary: () => ({ ok: true, residents: SUM }), bulk: () => ({ rows: [{ id: 905, careCertStart: '2026-01-01', careCertEnd: '2099-12-31' }] }) }) });
    await LO.ctx.showPicker_(); await settle();
    t('19-35 部品が古い版（certs が無い）の時は、全員の記録を読む口（切り替えた後は res_get）へ進まず、6か月の分だけで出す',
      LO.calls.filter((c) => c.body && c.body.action === 'getBulk').length === 0 && LO.ctx.certsState === 'error', [oldCalls, LO.calls.map((c) => c.body.action)]);
    const odd = { today: '2026-12-09', lastHeld: '2026-08-01', careCertStart: '2026-01-01', careCertEnd: '2027-12-31' };
    const nOpen = CALC.nextCandidates(Object.assign({ careLevelHistory: [{ note: '区分変更（架空）', changedAt: '2026-11-31' }] }, odd)).next;
    const nPick = CALC.nextCandidates(Object.assign({ careLevelHistory: CALC.changeHist('2026-11-31') }, odd)).next;
    t('19-36 実在しない日付の区分変更でも、開いた画面と選ぶ画面・札の候補日が同じ', JSON.stringify(nOpen) === JSON.stringify(nPick), [nOpen, nPick]);
  }

  {
    /* 20. 録音から議事録を作る（この Mac の中の受け口・2026-12-09 本人指示・推奨どおり） */
    const EVIL = '<img src=x onerror=alert(1)>';
    const bad = (h) => /<img/i.test(h) || /<script/i.test(h) || /["']\s*on[a-z]+\s*=/i.test(h);
    const json = (st, d) => Promise.resolve({ ok: st < 400, status: st, json: () => Promise.resolve(d) });
    const mk = async (rec, flag) => { const T = await opened({ rec }); if (flag !== false) T.ls.setItem('cm_rec_local', '1'); await T.ctx.openNew_(''); await T.ctx.recPing_(); await settle(); return T; };
    const N = await mk(null);
    t('20-1 受け口が答えない端末では録音の枠を出さない（今のボタンだけ）', !/id="cm-rec"/.test(N.ctx.editorHtml_(N.ctx.ed, N.ctx.cur)) && /data-act="step-file"/.test(N.ctx.editorHtml_(N.ctx.ed, N.ctx.cur)));
    const sentRec = [];
    let polls = 0;
    const rec = (url, o) => {
      sentRec.push({ url, o });
      if (/\/ping$/.test(url)) return json(200, { ok: true });
      if (/\/jobs$/.test(url)) return json(202, { job: 'abcdefghijklmnopqrstuvwx' });
      polls++;
      return json(200, polls < 2 ? { state: 'write', msg: '議事録を作っています（1〜2分）' } : { state: 'done', text: '◆利用者名：' + EVIL + '\n◆結論：録音から作った結論' });
    };
    const T = await mk(rec);
    let h = T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur);
    t('20-2 受け口が答える時だけ、手順1に録音の枠（ラベル・押す所は無効）を出す', /id="cm-rec" role="group" aria-label="録音から議事録を作る"/.test(h) && /録音（m4a・mp3 など）をこの画面へドラッグ＆ドロップ/.test(h) && /data-act="rec-make" disabled/.test(h));
    const prevented = [];
    const dropEv = (f) => ({ dataTransfer: { files: [f], types: ['Files'] }, preventDefault() { prevented.push(1); } });
    T.ctx.recOnDrop_(dropEv({ name: 'メモ.txt', size: 10 }));
    t('20-3 録音でないファイルは受けずに知らせる（ブラウザで開かせない）', T.ctx.recSt.file === null && /録音のファイル/.test(T.ctx.recSt.msg) && prevented.length === 1);
    T.ctx.recOnDrop_(dropEv({ name: 'a.m4a', size: 200 * 1024 * 1024 + 1 }));
    t('20-3 200MB を超える録音は受けない', T.ctx.recSt.file === null && /200MB/.test(T.ctx.recSt.msg));
    const f = { name: '2026-12-02_' + EVIL + '.m4a', size: 1000, type: 'audio/mp4' };
    T.ctx.recOnDrop_(dropEv(f));
    h = T.ctx.editorHtml_(T.ctx.ed, T.ctx.cur);
    t('20-4 落とした録音の名前を esc して出し、［議事録を作る］を押せる', T.ctx.recSt.file === f && !bad(h) && /data-act="rec-make">議事録を作る/.test(h));
    await T.ctx.recMake_(); await settle(); await settle();
    const post = sentRec.find((x) => /\/jobs$/.test(x.url));
    t('20-5 録音は受け口へだけ送る（名前は URL でなく見出しに・本文は録音そのもの）', post && post.o.method === 'POST' && post.o.body === f && post.o.headers['X-File-Name'] === encodeURIComponent(f.name) && sentRec.every((x) => x.url.indexOf('http://127.0.0.1:47821/') === 0));
    t('20-6 できた文を貼り付けと同じ道で各欄へ振り分ける', T.ctx.ed.rec.conclusion === '録音から作った結論' && T.ctx.recSt.file === null && T.ctx.recSt.busy === false, T.ctx.ed.rec);
    t('20-6 できた文と録音を端末に書かない（試験が先に付けた受け口の印は除く）', T.writes.every((w) => w[2] === 'cm_rec_local' || (w[1] === 'remove' && w[2] === 'cm_open_meeting') || (w[2] && /cm_menu_due/.test(String(w[2])))), T.writes);
    const E = await mk((url) => /\/ping$/.test(url) ? json(200, { ok: true }) : /\/jobs$/.test(url) ? json(202, { job: 'abcdefghijklmnopqrstuvwx' }) : json(200, { state: 'error', msg: 'NotebookLM のログインが切れています。' + EVIL }));
    E.ctx.recOnDrop_(dropEv({ name: 'b.m4a', size: 10 }));
    await E.ctx.recMake_(); await settle(); await settle();
    h = E.ctx.editorHtml_(E.ctx.ed, E.ctx.cur);
    t('20-7 受け口の断り（ログイン切れなど）は枠の中に職員向けの文で出す（esc を通す）', /ログインが切れています/.test(E.ctx.recSt.msg) && E.ctx.recSt.err && !bad(h) && E.ctx.recSt.busy === false);
    const B = await mk((url) => /\/ping$/.test(url) ? json(200, { ok: true }) : json(409, { error: 'busy', msg: 'ほかの録音の議事録を作っています。' }));
    B.ctx.recOnDrop_(dropEv({ name: 'c.m4a', size: 10 }));
    await B.ctx.recMake_(); await settle();
    t('20-8 受け口が受け付けない時（1度に1件）は理由を出し、録音は枠に残す', /ほかの録音/.test(B.ctx.recSt.msg) && B.ctx.recSt.file && B.ctx.recSt.busy === false);
    let release;
    const M = await mk((url) => /\/ping$/.test(url) ? json(200, { ok: true }) : /\/jobs$/.test(url) ? json(202, { job: 'abcdefghijklmnopqrstuvwx' }) : new Promise((ok) => { release = () => ok({ ok: true, status: 200, json: () => Promise.resolve({ state: 'done', text: '◆結論：遅れて届いた' }) }); }));
    M.ctx.recOnDrop_(dropEv({ name: 'd.m4a', size: 10 }));
    const pr = M.ctx.recMake_(); await settle();
    const e0 = M.ctx.ed; M.ctx.ed = Object.assign({}, e0); release(); await pr; await settle();
    t('20-9 作っている間に別の記録へ移ったら入れず、結果のファイルから開くよう知らせる', M.ctx.ed.rec.conclusion !== '遅れて届いた' && e0.rec.conclusion !== '遅れて届いた' && /別の記録へ移った/.test(M.ctx.recSt.msg));
    {
      let asked = 0;
      const NF = await mk((url) => { asked++; return json(200, { ok: true }); }, false);
      t('20-11 受け口を入れた印の無い端末は受け口に聞かない（Chrome の許可の窓を出さない）', asked === 0 && !NF.ctx.recSt.ok);
      const Q = await opened({ search: '?rec=on' });
      Q.ctx.recFlagFromUrl_();
      t('20-11 ?rec=on で印を付け、住所から外す', Q.ls.getItem('cm_rec_local') === '1' && Q.cnt.replace.length >= 1);
      t('20-11 受け口に聞くのはログインの確かめの後（startApp_ の中）', /recBoot_\(\)/.test(cutF(S, 'startApp_')) && /recPing_\(\)/.test(cutF(S, 'recBoot_')) && !/recPing_|recBoot_/.test(cutF(S, 'boot')));
    }
    {
      const A = await mk((url) => /\/ping$/.test(url) ? json(200, { ok: true }) : json(202, { job: 'abcdefghijklmnopqrstuvwx' }));
      const prev = [];
      A.ctx.recOnDrop_({ dataTransfer: { files: [{ name: 'x.m4a', size: 5 }], types: ['Files'] }, target: { closest: (q) => /input/.test(q) ? {} : null }, preventDefault() { prev.push(1); } });
      t('20-12 ファイルの入力欄へ落とした時は今までどおり（受け口へ回さない）', prev.length === 0 && A.ctx.recSt.file === null);
      const f2 = { name: 'a.m4a', size: 5 };
      A.ctx.recOnDrop_(dropEv(f2));
      await A.ctx.openNew_(''); await settle();
      const h2 = A.ctx.editorHtml_(A.ctx.ed, A.ctx.cur);
      t('20-13 録音を落とした記録から別の記録へ移ったら、その録音は外す（取り違えない）', !/録音：a\.m4a/.test(h2) && A.ctx.recSt.file === null && /data-act="rec-make" disabled/.test(h2));
    }
    {
      const P = await mk((url) => /\/ping$/.test(url) ? json(200, { ok: true }) : /\/jobs$/.test(url) ? json(202, { job: 'abcdefghijklmnopqrstuvwx' }) : json(200, { state: 'done', text: '◆結論：x'.repeat(40000) }));
      P.ctx.recOnDrop_(dropEv({ name: 'e.m4a', size: 10 }));
      await P.ctx.recMake_(); await settle(); await settle();
      t('20-14 欄へ入らなかった時（長すぎるなど）は「できました」と言わず、結果のファイルから開くよう出す', /欄へは入れていません/.test(P.ctx.recSt.msg) && P.ctx.recSt.err);
    }
    {
      const sent = [];
      const L = await mk((url, o) => { sent.push(o); return /\/ping$/.test(url) ? json(200, { ok: true }) : /\/jobs$/.test(url) ? json(202, { job: 'abcdefghijklmnopqrstuvwx' }) : json(200, { state: 'done', text: '◆結論：y' }); });
      L.ctx.recOnDrop_(dropEv({ name: 'g.m4a', size: 10, lastModified: 1764200000123 }));
      await L.ctx.recMake_(); await settle();
      const po = sent.find((o) => o.method === 'POST');
      t('20-15 録音の更新時刻を受け口へ渡す（押し直しで送り直さないため）', po && po.headers['X-Last-Modified'] === '1764200000123');
      t('20-16 待つ間の知らせは録音の枠だけを描き直す（ほかの欄の入力を切らない）', /var w=\$\('cm-rec-w'\)/.test(cutF(S, 'recPaint_')) && !/paintEditor_\(\)/.test(cutF(S, 'recSet_')));
    }
    t('20-10 CSP の印でこの画面だけ受け口へつなげる', /<meta name="su-csp-connect" content="local-minutes">/.test(HTML) && /connect-src[^;"]*http:\/\/127\.0\.0\.1:47821/.test(HTML));
  }

  group('21. 期限を過ぎた会議の数と遅れの理由・月ごとの期限内に開いた割合（2026-12-12 本人指示）');
  {
    const EVIL = '<img src=x onerror=alert(1)>';
    const unsafe = (h) => /<img/i.test(h) || /<script/i.test(h) || /["']\s*on[a-z]+\s*=/i.test(h);
    /* 架空の方 901: 400日前に確定した会議だけ → 前回から6か月の期限を過ぎている */
    const DUE = (o) => Object.assign({ id: '901', active: true, hospitalized: false, careCertStart: '', careCertEnd: '', careChange: '', certStarts: [], stateLog: [], held: [daysAgo(400)] }, o || {});
    const mkLate = async (o) => {
      o = o || {};
      const rpc = [];
      let recs = (o.recs || []).slice();
      const answer = (fn, args) => {
        if (o.rpc) { const r = o.rpc(fn, args); if (r !== undefined) return r; }
        if (fn === 'cm_due_list') return { data: { ok: true, rows: o.rows || [DUE()] } };
        if (fn === 'cm_late_list') return { data: { ok: true, rows: recs.slice() } };
        if (fn === 'cm_late_put') { if (args.p_reason) recs = [{ id: args.p_id, kind: args.p_kind, due: args.p_due, reason: args.p_reason, alt: args.p_alt, altDate: args.p_alt_date }]; else recs = []; return { data: { ok: true } }; }
        return { error: { code: 'PGRST202', message: 'x' } };
      };
      const SUAuth = { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: o.role || 'office' }),
        client: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'at-kakuu' } } }) }, rpc: (fn, args) => { rpc.push({ fn, args }); return Promise.resolve(answer(fn, args)); } }) };
      const T = load({ roster: o.roster || ROSTER, role: o.device, search: o.search || '', handler: gas({ summary: () => ({ ok: true, residents: { 901: { lastHeld: daysAgo(400) } } }) }),
        window: { SUAuth, SUResRead: { liveReady: () => Promise.resolve(o.live === undefined ? true : o.live), call() { return Promise.reject(new Error('x')); }, write() {} } } });
      if (o.login !== false) T.ls.m.set('sb-kakuu-auth-token', '{}');
      T.ctx.showPicker_(); await settle(); await settle();
      return Object.assign(T, { rpc, html: () => T.el('cm-pick').innerHTML, menu: () => JSON.parse(T.ls.m.get('cm_menu_due') || 'null') });
    };
    const A = await mkLate();
    t('21-1 期限を過ぎた方の数を赤い札で出し、氏名と根拠・過ぎた日数は画面の中だけに出す', /class="late-badge">⚠ 会議の期限を過ぎた方 1 名/.test(A.html()) && /架空 一郎/.test(A.html()) && /前回から6か月/.test(A.html()) && /日過ぎています/.test(A.html()), A.html().slice(0, 400));
    const m1 = A.menu();
    t('21-2 メニューの控えには人数だけを足す（氏名・番号・日付の一覧は残さない）', m1 && m1.late === 1 && m1.lateR === 0 && !/架空|901/.test(JSON.stringify(m1)), m1);
    t('21-3 読むのは cm_due_list と cm_late_list だけ（書かない・出した照会の台帳 cm_inq_list＝26 のほかに）', A.rpc.map((c) => c.fn).sort().join(',') === 'cm_due_list,cm_inq_list,cm_late_list');
    t('21-4 月ごとの期限内に開いた割合の表を出す（照会で代えたの列つき）', /期限内に開いた割合（月ごと/.test(A.html()) && /<th scope="col">照会で代えた<\/th>/.test(A.html()));
    /* 理由を記録する */
    A.ctx.lateEdit_('901', 'interval', A.ctx.lateSt.sum.list[0].items[0].date);
    t('21-5 「理由を記録」で決まった語の選びと「代わりに照会した」を出す', /id="cm-late-r"/.test(A.html()) && /ご家族の都合/.test(A.html()) && /照会で代えた/.test(A.html()) && /代わりに照会した/.test(A.html()));
    A.ctx.lateChange_({ getAttribute: () => 'alt', checked: true });
    A.ctx.latePut_(false); await settle();
    t('21-6 理由を選ばずに記録しようとすると止めて知らせる（送らない）', /遅れた理由を選んでください/.test(A.html()) && !A.rpc.some((c) => c.fn === 'cm_late_put'));
    A.ctx.lateChange_({ getAttribute: () => 'reason', value: 'family' });
    A.ctx.latePut_(false); await settle();
    t('21-7 照会したのに照会の日が無い時は止める', /照会の日を入れてください/.test(A.html()) && !A.rpc.some((c) => c.fn === 'cm_late_put'));
    A.ctx.lateChange_({ getAttribute: () => 'altDate', value: daysAgo(3) });
    A.ctx.latePut_(false); await settle(); await settle();
    const put = A.rpc.find((c) => c.fn === 'cm_late_put');
    t('21-8 記録は番号・根拠・期限・理由・照会の日だけを送る（氏名は送らない）', put && put.args.p_id === '901' && put.args.p_kind === 'interval' && put.args.p_reason === 'family' && put.args.p_alt === 'inquiry' && put.args.p_alt_date === daysAgo(3) && !/架空/.test(JSON.stringify(put.args)), put);
    t('21-9 記録した後は読み直して「理由の記録 1 名・照会で代えた 1 名」にし、人数は減らさない', /理由の記録 1 名・照会で代えた 1 名/.test(A.html()) && /会議の期限を過ぎた方 1 名/.test(A.html()) && A.menu().late === 1 && A.menu().lateR === 1, A.menu());
    A.ctx.lateEdit_('901', 'interval', A.ctx.lateSt.sum.list[0].items[0].date); A.ctx.lateClick_('late-cancel');
    t('21-9b 「理由を記録」を閉じても、期限を過ぎた方の欄は開いたまま（描き直しで畳まない）', /<details class="late" id="cm-late" open>/.test(A.html()) && !/id="cm-late-r"/.test(A.html()));
    t('21-9c 欄を手で開け閉めした状態は描き直しでも保つ（toggle を控える・メモリだけ）', /addEventListener\('toggle',function\(\)\{ lateOpen=!!d0\.open; \}\)/.test(cutF(S, 'lateScroll_')) && /lateOpen\|\|s\.edit\?/.test(cutF(S, 'lateHtml_')));
    const F = await mkLate({ device: 'field' });
    t('21-10 現場の端末では読まない・出さない', F.rpc.length === 0 && !/late-badge/.test(F.html()));
    const N = await mkLate({ live: false });
    t('21-11 新しい保存先へ切り替える前は読まない・出さない（6か月の札は今までどおり）', N.rpc.length === 0 && !/late/.test(N.html()) && !('late' in (N.menu() || {})));
    const NL = await mkLate({ login: false });
    t('21-12 ログインしていない端末では聞きに行かない', NL.rpc.length === 0);
    const MS = await mkLate({ rpc: (fn) => (fn === 'cm_due_list' ? { error: { code: 'PGRST202', message: 'x' } } : undefined) });
    t('21-13 共通 DB に関数がまだ無い時は何も出さない（断りも出さない）', !/late|期限を過ぎた会議/.test(MS.html()) && !('late' in (MS.menu() || {})));
    const SH = await mkLate({ rpc: (fn) => (fn === 'cm_due_list' ? { data: { ok: false, error: 'shadow' } } : undefined) });
    t('21-14 切り替える前の答え（shadow）でも何も出さない', !/late/.test(SH.html()));
    const HD = await mkLate({ rpc: (fn) => (fn === 'cm_due_list' ? { data: { ok: false, error: 'head' } } : undefined) });
    t('21-15 会議の記録の見出しが違う時は数えずに知らせる（控えに人数を書かない）', /期限を過ぎた会議を数えられませんでした/.test(HD.html()) && /見出しが決まりと違います/.test(HD.html()) && !('late' in (HD.menu() || {})));
    const EV = await mkLate({ roster: { v: 1, residents: [{ masterId: '901', name: EVIL, room: '101', active: true }] } });
    EV.ctx.lateEdit_('901', 'interval', EV.ctx.lateSt.sum.list[0].items[0].date);
    t('21-16 危ない氏名も文字のまま出す（札・ボタンの読み上げの名前とも）', !unsafe(EV.html()) && /&lt;img/.test(EV.html()));
    const V = await mkLate({ search: '?view=late' });
    t('21-17 メニューの赤い札から開いた時（?view=late）は欄を開いて出す', /<details class="late" id="cm-late" open>/.test(V.html()) && !/<details class="late" id="cm-late" open>/.test(NL.html()));
    const Z = await mkLate({ rows: [DUE({ held: [daysAgo(10)] })] });
    t('21-18 期限を過ぎた方がいない時は「いません」と出し、控えは 0', /期限を過ぎて、確定した記録の無い方はいません/.test(Z.html()) && Z.menu().late === 0);
    t('21-19 期限を過ぎた会議と遅れの記録は端末に残さない', [A, EV, V].every((T) => T.writes.every((w) => !/late|cm_due|interval/.test(String(w[1] || '')) || /cm_menu_due/.test(String(w[1] || '')))));
  }

  group('22. 期限内に開いた割合の一覧（A4 縦の紙・期間を選ぶ・2026-12-12 本人指示）');
  {
    const ROW = { id: '901', active: true, hospitalized: false, careCertStart: '', careCertEnd: '', careChange: '', certStarts: [], stateLog: [], held: [daysAgo(400), daysAgo(150)] };
    const answer = (fn) => fn === 'cm_due_list' ? { data: { ok: true, rows: [ROW] } } : fn === 'cm_late_list' ? { data: { ok: true, rows: [] } } : { error: { code: 'PGRST202', message: 'x' } };
    const rpc = [];
    const SUAuth = { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: 'office' }),
      client: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'at-kakuu' } } }) }, rpc: (fn, args) => { rpc.push(fn); return Promise.resolve(answer(fn)); } }) };
    let pdef = null, printed = [];
    const T = load({ roster: { v: 1, residents: [{ masterId: '901', name: '架空 一郎', room: '777', active: true }] }, handler: gas({ summary: () => ({ ok: true, residents: {} }) }),
      window: { SUAuth, SUResRead: { liveReady: () => Promise.resolve(true), call() { return Promise.reject(new Error('x')); }, write() {} } } });
    T.ls.m.set('sb-kakuu-auth-token', '{}');
    T.ctx.showPicker_(); await settle(); await settle();
    const H = () => T.el('cm-pick').innerHTML;
    t('22-1 期限の欄に期間（直近6か月・直近1年）と［一覧を印刷］を出す（初めは6か月）', /value="6" checked>直近6か月/.test(H()) && /value="12">直近1年/.test(H()) && /data-act="ot-print">一覧を印刷</.test(H()));
    T.ctx.SUPrint = { define(n, d) { if (n === 'ontime') pdef = d; }, print(n) { printed.push(n); }, facGate(ok) { ok(); } }; T.ctx.window.SUPrint = T.ctx.SUPrint;
    T.ctx.defineOtPrint_();
    t('22-2 紙は A4 縦・#cm-ot-print だけ・ボタンから刷る時だけ準備する', pdef && pdef.paper === 'A4 portrait' && pdef.root === '#cm-ot-print' && pdef.when() === false);
    T.ctx.lateChange_({ getAttribute: () => 'otMonths', value: '12' });
    T.ctx.otPrint_(); await settle();
    t('22-3 ［一覧を印刷］は施設情報の門を通って刷る', printed.join() === 'ontime' && pdef.when() === true);
    pdef.before();
    const P = T.el('cm-ot-print').innerHTML;
    t('22-4 見出しに施設名と印刷日の印・表題・直近1年の期間', /data-su-print-head="name date"/.test(P) && /期限内に開いた割合の一覧/.test(P) && /直近1年/.test(P));
    t('22-5 上に「期限内に開いた割合」と月ごとの数（12か月）を置く', /期限内に開いた割合　\d+%/.test(P) && (P.match(/<tr><th scope="row">\d{4}年\d+月<\/th>/g) || []).length === 12, P.slice(0, 600));
    t('22-6 方ごとに 氏名・根拠・期限・開催日・期限内か・遅れた理由・照会の日 を並べる', /<th scope="col">氏名<\/th><th scope="col">根拠<\/th><th scope="col">期限<\/th><th scope="col">開催日<\/th><th scope="col">期限内か<\/th><th scope="col">遅れた理由<\/th><th scope="col">照会の日<\/th>/.test(P) && /架空 一郎/.test(P) && /前回から6か月/.test(P));
    t('22-7 居室は紙に出さない', !/777|居室/.test(P));
    pdef.after();
    t('22-8 刷り終えたら紙の中身を消す（端末に残さない）', T.el('cm-ot-print').innerHTML === '' && pdef.when() === false);
    t('22-9 一覧のために新しく読まない・書かない（読むのは2つだけ・選ぶ画面の出した照会の台帳 cm_inq_list＝26 のほかに）', rpc.slice().sort().join() === 'cm_due_list,cm_inq_list,cm_late_list');
    t('22-10 期間と一覧は端末に残さない', T.writes.every((w) => !/otMonths|ontime|cm-ot/.test(String(w[0] || '') + String(w[1] || ''))));
    T.ctx.lateChange_({ getAttribute: () => 'otMonths', value: '99' });
    t('22-11 決まった期間（6・12）のほかは6か月にする', /value="6" checked/.test(T.ctx.otCtlHtml_()) && !/value="12" checked/.test(T.ctx.otCtlHtml_()));
    const EVN = load({ roster: { v: 1, residents: [{ masterId: '901', name: '<img src=x onerror=alert(1)>', room: '1', active: true }] }, handler: gas({ summary: () => ({ ok: true, residents: {} }) }),
      window: { SUAuth, SUResRead: { liveReady: () => Promise.resolve(true), call() { return Promise.reject(new Error('x')); }, write() {} } } });
    EVN.ls.m.set('sb-kakuu-auth-token', '{}');
    EVN.ctx.showPicker_(); await settle(); await settle();
    EVN.ctx.lateChange_({ getAttribute: () => 'otMonths', value: '12' });
    const PE = EVN.ctx.otReport_() ? EVN.ctx.otPrintHtml_(EVN.ctx.otReport_()) : 'NOREPORT:' + JSON.stringify(EVN.ctx.lateSt && EVN.ctx.lateSt.st);
    t('22-12 危ない氏名も紙では文字のまま', !/<img/i.test(PE) && /&lt;img/.test(PE), PE.slice(0, 300));
    t('22-13 紙の CSS は印刷の時だけ #cm-ot-print を出し、要点の紙を隠す', /body\.su-print-ontime #cm-print,body\.su-print-ontime #cm-inv-print\{display:none !important\}/.test(HTML) && /#cm-ot-print\{display:none\}/.test(HTML));
  }

  group('23. サービスの変更の反映（1か月後の週間計画と実施の記録・2026-12-15 本人指示）');
  {
    const MP = require(path.join(ROOT, 'meeting-plan-calc.js'));
    const EVIL = '<img src=x onerror=alert(1)>';
    const H = daysAgo(90);
    /* 架空の方 901: 90日前の会議で金曜の訪問（生活２）を中止したが、週間計画に残っている → 反映されていない */
    const SRC = () => ({ ok: true, meetings: [{ mid: 'M901a', id: '901', held: H, conclusion: '訪問介護（生活２）の 金 14:00〜14:45 を中止' }],
      plan: { rateMaster: { unitPrice: 10 }, office: null, residents: [{ id: 'r901', mid: '901', careLevel: '', copayRate: 1, welfareEquipUnits: 0, planFrom: '',
        events: [{ id: 'e1', dayOfWeek: 4, serviceType: 'visit', category: '生活２', startTime: '14:00', endTime: '14:45', bathing: false }], next: [] }] },
      day: {} });
    const mkRefl = async (o) => {
      o = o || {};
      const rpc = [], inv = [];
      let recs = (o.recs || []).slice();
      const answer = (fn, args) => {
        if (o.rpc) { const r = o.rpc(fn, args); if (r !== undefined) return r; }
        if (fn === 'cm_reflect_src') return { data: o.src || SRC() };
        if (fn === 'cm_reflect_list') return { data: { ok: true, rows: recs.slice() } };
        if (fn === 'cm_reflect_put') { recs = args.p_state ? [{ id: args.p_id, mid: args.p_mid, key: args.p_key, state: args.p_state, reason: args.p_reason, date: args.p_date, at: '' }] : []; return { data: { ok: true } }; }
        return { error: { code: 'PGRST202', message: 'x' } };
      };
      const SUAuth = { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: o.role || 'office' }),
        client: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'at-kakuu' } } }) },
          rpc: (fn, args) => { rpc.push({ fn, args }); return Promise.resolve(answer(fn, args)); },
          functions: { invoke: (name, opt) => { inv.push({ name, body: opt && opt.body }); return o.invoke ? o.invoke() : Promise.resolve({ data: { ok: true, residents: {} } }); } } }) };
      const T = load({ roster: o.roster || ROSTER, role: o.device, search: o.search || '', handler: gas({ summary: () => ({ ok: true, residents: { 901: { lastHeld: H } } }) }),
        window: { SUAuth, MeetingPlanCalc: MP, SUResRead: { liveReady: () => Promise.resolve(o.live === undefined ? true : o.live), call() { return Promise.reject(new Error('x')); }, write() {} } } });
      if (o.login !== false) T.ls.m.set('sb-kakuu-auth-token', '{}');
      if (o.menu0) T.ls.m.set('cm_menu_due', JSON.stringify(o.menu0));
      T.ctx.showPicker_(); await settle(); await settle(); await settle();
      return Object.assign(T, { rpc, inv, html: () => T.el('cm-pick').innerHTML, menu: () => JSON.parse(T.ls.m.get('cm_menu_due') || 'null') });
    };
    const A = await mkRefl();
    t('23-1 反映されていない変更の数を札で出し、氏名と変更・理由は画面の中だけに出す', /⚠ 週間計画・実施に反映されていない変更 1 件/.test(A.html()) && /架空 一郎/.test(A.html()) && /中止した予定が週間計画に残っています/.test(A.html()), A.html().slice(0, 600));
    const m1 = A.menu();
    t('23-2 メニューの控えには数だけを足す（氏名・番号・変更の中身は残さない）', m1 && m1.refl === 1 && m1.reflR === 0 && !/架空|901|M901|生活/.test(JSON.stringify(m1)), m1);
    t('23-3 読むのは cm_reflect_src と cm_reflect_list（期限を過ぎた会議の2つと、会議で決めたことの cm_carry_list＝24・出した照会の台帳 cm_inq_list＝26 のほかに書かない）', A.rpc.every((c) => /^cm_(reflect_src|reflect_list|due_list|late_list|carry_list|inq_list)$/.test(c.fn)), A.rpc.map((c) => c.fn));
    const srcCall = A.rpc.find((c) => c.fn === 'cm_reflect_src');
    t('23-4 照らす会議の期間は今日から1年前まで', srcCall && srcCall.args.p_to === TODAY && srcCall.args.p_from === daysAgo(365), srcCall && srcCall.args);
    t('23-5 中止の変更だけの時は受け口 cs-units へ送らない（送る物が無い）', A.inv.length === 0, A.inv);
    /* 理由を残す */
    const it0 = A.ctx.reflSt.sum.list[0];
    const rk = A.ctx.CareMeetingCalc.reflectRecKey(it0.id, it0.mid, it0.key);
    A.ctx.reflEdit_(rk);
    t('23-6 「記録する」で反映を確かめた／理由（決まった語）の選びと確かめた日を出す', /id="cm-refl-s"/.test(A.html()) && /id="cm-refl-r"/.test(A.html()) && /ご家族の希望/.test(A.html()) && /id="cm-refl-d"/.test(A.html()));
    A.ctx.reflPut_(false); await settle();
    t('23-7 理由を選ばずに記録しようとすると止める（送らない）', /反映しなかった理由を選んでください/.test(A.html()) && !A.rpc.some((c) => c.fn === 'cm_reflect_put'));
    A.ctx.reflChange_({ getAttribute: () => 'reason', value: 'family' });
    A.ctx.reflChange_({ getAttribute: () => 'date', value: '2999-01-01' });
    A.ctx.reflPut_(false); await settle();
    t('23-8 先の日付は止める', /先の日付は入れられません/.test(A.html()) && !A.rpc.some((c) => c.fn === 'cm_reflect_put'));
    A.ctx.reflChange_({ getAttribute: () => 'date', value: daysAgo(2) });
    A.ctx.reflPut_(false); await settle(); await settle();
    const put = A.rpc.find((c) => c.fn === 'cm_reflect_put');
    t('23-9 記録は番号・会議の番号・変更の印・状態・理由・日付だけを送る（氏名・原文は送らない）', put && put.args.p_id === '901' && put.args.p_mid === 'M901a' && /^[0-9a-f]{16}$/.test(put.args.p_key) && put.args.p_state === 'reason' && put.args.p_reason === 'family' && put.args.p_date === daysAgo(2) && !/架空|生活|中止/.test(JSON.stringify(put.args)), put && put.args);
    t('23-10 理由を残した変更は札の数から外し、理由の数に入れる', /反映されていない変更はありません/.test(A.html()) && /理由の記録 1 件/.test(A.html()) && /ご家族の希望/.test(A.html()) && A.menu().refl === 0 && A.menu().reflR === 1, A.menu());
    const F = await mkRefl({ device: 'field' });
    t('23-11 現場の端末では読まない・出さない', F.rpc.length === 0 && !/cm-reflect/.test(F.html()));
    const N = await mkRefl({ live: false });
    t('23-12 新しい保存先へ切り替える前は読まない・出さない', !N.rpc.some((c) => /reflect/.test(c.fn)) && !/cm-reflect/.test(N.html()) && !('refl' in (N.menu() || {})));
    const NL = await mkRefl({ login: false });
    t('23-13 ログインしていない端末では聞きに行かない', NL.rpc.length === 0 && NL.inv.length === 0);
    const MS = await mkRefl({ rpc: (fn) => (fn === 'cm_reflect_src' ? { error: { code: 'PGRST202', message: 'x' } } : undefined) });
    t('23-14 共通 DB に関数がまだ無い時は何も出さない（断りも出さない）', !/cm-reflect|反映を照らせません/.test(MS.html()) && !('refl' in (MS.menu() || {})));
    const SH = await mkRefl({ rpc: (fn) => (fn === 'cm_reflect_src' ? { data: { ok: false, error: 'shadow' } } : undefined) });
    t('23-15 切り替える前の答え（shadow）でも何も出さない', !/cm-reflect/.test(SH.html()));
    const EV = await mkRefl({ roster: { v: 1, residents: [{ masterId: '901', name: EVIL, room: '101', active: true }] } });
    t('23-16 危ない氏名も文字のまま出す', !/<img/i.test(EV.html().replace(/&lt;img/g, '')) && /&lt;img/.test(EV.html()));
    /* 追加の変更は受け口へ番号・介護度・負担割合・福祉用具と予定の7項目だけを送る */
    const ADD = await mkRefl({ src: Object.assign(SRC(), { meetings: [{ mid: 'M901b', id: '901', held: H, conclusion: '訪問介護（身体１）を 火 10:00〜10:30 で追加' }],
      plan: { rateMaster: { unitPrice: 10 }, office: null, residents: [{ id: 'r901', mid: '901', careLevel: '要介護2', copayRate: 1, welfareEquipUnits: 0, planFrom: '',
        events: [{ id: 'e2', dayOfWeek: 1, serviceType: 'visit', category: '身体１', startTime: '10:00', endTime: '10:30', bathing: false, memo: '架空のメモ' }], next: [] }] } }) });
    const b0 = ADD.inv[0] && ADD.inv[0].body;
    t('23-17 追加の変更は確かめる日の月ごとに cs-units へ送り、氏名・メモを送らない', ADD.inv.length === 1 && ADD.inv[0].name === 'cs-units' && b0 && b0.residents.length === 1 && b0.residents[0].masterId === '901' && !/架空/.test(JSON.stringify(b0)) && Object.keys(b0.residents[0].events[0]).sort().join() === 'bathing,category,dayOfWeek,endTime,id,serviceType,startTime', b0);
    t('23-18 単位が数えられなかった変更は「確かめられません」にし、札の数に入れない', /確かめられない 1 件/.test(ADD.html()) && ADD.menu().refl === 0, ADD.menu());
    t('23-19 材料・記録・単位は端末に残さない（控えは cm_menu_due の数だけ）', A.writes.every((w) => !/reflect|cm_refl|M901|生活２/.test(String(w[0] || '') + String(w[1] || ''))));
    t('23-20 ?view=late でも反映の欄を開く（メニューの赤の札の行き先が同じため）', (() => { const L = load({ search: '?view=late' }); return L.ctx.reflOpen === true; })());
    const BUSY = await mkRefl({ menu0: { v: 1, at: TODAY, cm: true, overdue: 0, soon: 0, refl: 5, reflR: 1 }, invoke: () => new Promise(() => {}),
      src: Object.assign(SRC(), { meetings: [{ mid: 'M901c', id: '901', held: H, conclusion: '訪問介護（身体１）を 火 10:00〜10:30 で追加' }],
        plan: { rateMaster: { unitPrice: 10 }, office: null, residents: [{ id: 'r901', mid: '901', careLevel: '', copayRate: 1, welfareEquipUnits: 0, planFrom: '',
          events: [{ id: 'e3', dayOfWeek: 1, serviceType: 'visit', category: '身体１', startTime: '10:00', endTime: '10:30', bathing: false }], next: [] }] } }) });
    BUSY.ctx.saveMenuDue_();
    t('23-22 単位を数えている間に控えを書き直しても、前の反映の数を引き継ぐ（札を消さない）', BUSY.inv.length === 1 && BUSY.ctx.reflSt.unitsBusy === true && BUSY.menu() && BUSY.menu().refl === 5 && BUSY.menu().reflR === 1, BUSY.menu());
    const FAILR = await mkRefl({ menu0: { v: 1, at: TODAY, cm: true, overdue: 0, soon: 0, refl: 5, reflR: 1 },
      rpc: (fn) => fn === 'cm_reflect_src' ? { data: { ok: false, code: 'x' } } : undefined });
    await settle(); await settle();
    t('23-23 引き継いだ後に反映を読めなかった時は、前の反映の数をメニューの控えから外す', FAILR.ctx.reflSt.st === 'error' && FAILR.menu() && FAILR.menu().refl === undefined && FAILR.menu().reflR === undefined, FAILR.menu());
    t('23-21 記録を確定・取り消した後は反映の数を捨てる（古い数を出さない）', /reflGen\+\+; reflSt=\{st:'idle'\}/.test(cutF(S, 'refreshMenuDue_')) && /reflSt=\{st:'idle'\}; reflGen\+\+/.test(cutF(S, 'showFieldOnly_')));
  }
  group('24. 前回決めて反映されていない変更を次回の会議の候補日の窓へ（会議で決めたこと・2026-12-16 本人指示）');
  {
    const MP = require(path.join(ROOT, 'meeting-plan-calc.js'));
    const H = daysAgo(90);
    const SRC24 = () => ({ ok: true, meetings: [{ mid: 'M901a', id: '901', held: H, conclusion: '訪問介護（生活２）の 金 14:00〜14:45 を中止' }],
      plan: { rateMaster: { unitPrice: 10 }, office: null, residents: [{ id: 'r901', mid: '901', careLevel: '', copayRate: 1, welfareEquipUnits: 0, planFrom: '',
        events: [{ id: 'e1', dayOfWeek: 4, serviceType: 'visit', category: '生活２', startTime: '14:00', endTime: '14:45', bathing: false }], next: [] }] },
      day: {} });
    const RX = { id: 901, name: '架空 一郎', room: '101', careLevel: '要介護2', careOffice: '架空居宅', careManager: '架空 花子', careCertStart: '2026-01-01', careCertEnd: '2099-12-31', hospitalized: false };
    const P = row({ meetingId: 'M20260601100000' + '9011', residentId: '901', sourceName: '架空 一郎', heldDate: H });
    const mkCarry = async (o) => {
      o = o || {};
      const rpc = [];
      let recs = (o.recs || []).slice(), carry = (o.carry || []).slice();
      const answer = (fn, args) => {
        if (o.rpc) { const r = o.rpc(fn, args); if (r !== undefined) return r; }
        if (fn === 'cm_reflect_src') return { data: SRC24() };
        if (fn === 'cm_reflect_list') return { data: { ok: true, rows: recs.slice() } };
        if (fn === 'cm_carry_list') return { data: { ok: true, rows: carry.slice() } };
        if (fn === 'cm_carry_put') { carry = args.p_decision ? [{ id: args.p_id, mid: args.p_mid, key: args.p_key, decision: args.p_decision, date: args.p_date, at: '' }] : []; return { data: { ok: true } }; }
        return { error: { code: 'PGRST202', message: 'x' } };
      };
      const SUAuth = { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: 'office' }),
        client: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'at-kakuu' } } }) },
          rpc: (fn, args) => { rpc.push({ fn, args }); return Promise.resolve(answer(fn, args)); },
          functions: { invoke: () => Promise.resolve({ data: { ok: true, residents: {} } }) } }) };
      const handler = (b) => (b.action === 'getResident' ? { record: JSON.parse(JSON.stringify(RX)) }
        : gas({ list: () => ({ ok: true, rows: [P] }), summary: () => ({ ok: true, residents: { 901: { lastHeld: H } } }) })(b));
      const T = load({ roster: ROSTER, role: o.device, handler,
        window: { SUAuth, MeetingPlanCalc: MP, SUResRead: { liveReady: () => Promise.resolve(true), call() { return Promise.reject(new Error('x')); }, write() {} } } });
      T.ls.m.set('sb-kakuu-auth-token', '{}');
      T.ctx.navigator = { clipboard: { text: null, writeText(x) { this.text = x; return Promise.resolve(); } } };
      if (o.pick) { await T.ctx.showPicker_(); for (let i = 0; i < 10; i++) await settle(); }
      T.w0 = T.writes.length;
      await T.ctx.openPerson_('901'); for (let i = 0; i < 10; i++) await settle();
      /* 決めたことの欄は #cm-carry だけを描き直す（試験の箱は id ごとに別なので、窓と欄の両方を読む） */
      return Object.assign(T, { rpc, nx: () => T.el('cm-next').innerHTML + T.el('cm-carry').innerHTML, menu: () => JSON.parse(T.ls.m.get('cm_menu_due') || 'null') });
    };
    const btn = (act, attrs) => ({ disabled: false, getAttribute: (k) => (k === 'data-act' ? act : (attrs || {})[k] || null) });
    const click = (T, act, attrs) => T.ctx.onNextClick_({ target: { closest: () => btn(act, attrs) } });

    const A = await mkCarry();
    const nx = A.nx();
    t('24-1 入居者マスタから直接開いても、反映されていない変更を次回の候補日の窓に並べる', /前回決めて反映されていない変更（1 件）/.test(nx) && /中止：訪問介護（生活２）/.test(nx) && /まだ決めていません/.test(nx), nx.slice(0, 900));
    t('24-2 読むのは反映の材料・記録と会議で決めたことの一覧だけ（1回だけ読む・出した照会の台帳 cm_inq_list＝26 のほかに）', A.rpc.filter((c) => c.fn === 'cm_reflect_src').length === 1 && A.rpc.every((c) => /^cm_(reflect_src|reflect_list|carry_list|inq_list)$/.test(c.fn)), A.rpc.map((c) => c.fn));
    t('24-3 招集の文を開く前は［議題に足す］を出さず、開き方を案内する', !/data-act="carry-add"/.test(nx) && /招集の文を作る」を開くと、議題に足せます/.test(nx));
    await click(A, 'inv-cand', { 'data-i': '0' });
    const it0 = A.ctx.carryList_()[0], rk = A.ctx.CareMeetingCalc.reflectRecKey(it0.id, it0.mid, it0.key);
    t('24-4 招集の文を開くと［議題に足す］が出る', /data-act="carry-add"/.test(A.nx()));
    await click(A, 'carry-add', { 'data-rk': rk });
    const line = A.ctx.CareMeetingCalc.carryAgendaLine(it0, MP);
    const r1 = A.ctx.invResult_();
    t('24-5 ［議題に足す］で招集の文の議題の案に1行入り、文の「議題（案）」に載る', A.ctx.inv.agenda.split('\n').indexOf(line) >= 0 && r1.ok && r1.lines.indexOf('　・' + line) >= 0, A.ctx.inv.agenda);
    t('24-6 議題の1行に氏名を入れない', !/架空/.test(line), line);
    await click(A, 'carry-add', { 'data-rk': rk });
    t('24-7 同じ行は2回足さない', A.ctx.inv.agenda.split('\n').filter((x) => x === line).length === 1);
    t('24-8 議題に足すと書き足した扱いになる（閉じる前に確かめる）', A.ctx.invDirty_() === true);
    await click(A, 'inv-draft-new'); await settle(); await settle();
    t('24-9 「この日で決めて下書きに残す」で下書きの「検討した項目」に入る', A.ctx.ed && String(A.ctx.ed.rec.items || '').indexOf(line) >= 0, A.ctx.ed && A.ctx.ed.rec.items);
    /* 会議で決めたことを残す */
    A.ctx.carryEdit_(rk);
    t('24-10 「決めたことを残す」で続ける・やめる・形を変えるの選びと決めた日を出す', /id="cm-carry-dc"/.test(A.nx()) && /続ける/.test(A.nx()) && /やめる/.test(A.nx()) && /形を変える/.test(A.nx()) && /id="cm-carry-d"/.test(A.nx()));
    A.ctx.carryPut_(false); await settle();
    t('24-11 選ばずに残そうとすると止める（送らない）', /選んでください/.test(A.nx()) && !A.rpc.some((c) => c.fn === 'cm_carry_put'));
    A.ctx.carryChange_({ getAttribute: () => 'decision', value: 'stop' });
    A.ctx.carryChange_({ getAttribute: () => 'date', value: '2999-01-01' });
    A.ctx.carryPut_(false); await settle();
    t('24-12 先の日付は止める', /先の日付は入れられません/.test(A.nx()) && !A.rpc.some((c) => c.fn === 'cm_carry_put'));
    A.ctx.carryChange_({ getAttribute: () => 'date', value: daysAgo(1) });
    A.ctx.carryPut_(false); await settle(); await settle();
    const put = A.rpc.find((c) => c.fn === 'cm_carry_put');
    t('24-13 送るのは番号・会議の番号・変更の印・決めたこと・日付だけ（氏名・原文は送らない）', put && put.args.p_id === '901' && put.args.p_mid === 'M901a' && /^[0-9a-f]{16}$/.test(put.args.p_key) && put.args.p_decision === 'stop' && put.args.p_date === daysAgo(1) && Object.keys(put.args).length === 5 && !/架空|生活|中止/.test(JSON.stringify(put.args)), put && put.args);
    t('24-14 残した後は「会議で決めた：やめる」を出し、札の数から外して控えは数だけ', /会議で決めた：やめる/.test(A.nx()) && A.ctx.reflSt.sum.decided === 1 && A.ctx.reflSt.sum.n === 0 && A.menu() === null, A.menu());
    t('24-15 招集の文の入力は残したまま（決めたことの欄だけ描き直す）', !A.ctx.inv || A.ctx.inv.agenda.indexOf(line) >= 0);
    t('24-16 月ごとの反映率と会議で決めた数を出す（選ぶ画面の反映の欄）', Array.isArray(A.ctx.reflSt.rate) && A.ctx.reflSt.rate.some((m) => m.stop === 1) && /反映率（月ごと/.test(A.ctx.reflHtml_()) && /会議でやめる/.test(A.ctx.reflHtml_()));
    t('24-17 材料・決めたことは端末に残さない（控えは cm_menu_due の数だけ）', A.writes.every((w) => !/carry|M901|生活２|やめる|架空/.test(w.join(' '))), A.writes);
    /* 並べない物・口が無い時・現場 */
    const OT = await mkCarry({ recs: [{ id: '901', mid: 'M901a', key: it0.key, state: 'reason', reason: 'other', date: daysAgo(3) }] });
    t('24-18 反映しなかった理由が「その他」の変更は並べる', /前回決めて反映されていない変更（1 件）/.test(OT.nx()) && /理由：その他/.test(OT.nx()));
    const FA = await mkCarry({ recs: [{ id: '901', mid: 'M901a', key: it0.key, state: 'reason', reason: 'family', date: daysAgo(3) }] });
    t('24-19 「その他」以外の理由を残した変更は並べない', FA.ctx.reflSt.st === 'ok' && FA.ctx.carryHtml_() === '' && FA.ctx.carryList_().length === 0);
    const OK = await mkCarry({ recs: [{ id: '901', mid: 'M901a', key: it0.key, state: 'ok', reason: '', date: daysAgo(3) }] });
    t('24-20 「反映を確かめた」変更は並べない', OK.ctx.reflSt.st === 'ok' && OK.ctx.carryHtml_() === '' && OK.ctx.carryList_().length === 0);
    const MS = await mkCarry({ rpc: (fn) => (fn === 'cm_carry_list' ? { error: { code: 'PGRST202', message: 'x' } } : undefined) });
    t('24-21 会議で決めたことの口がまだ無い時も並べ、記録のボタンは出さない（反映の照らしは止めない）', /前回決めて反映されていない変更（1 件）/.test(MS.nx()) && /まだ入っていません/.test(MS.nx()) && !/data-act="carry-edit"/.test(MS.nx()) && MS.ctx.reflSt.st === 'ok');
    const FD = await mkCarry({ device: 'field' });
    t('24-22 現場の端末では読まない・出さない', FD.rpc.length === 0 && !/前回決めて/.test(FD.nx()));
    const DC = await mkCarry({ carry: [{ id: '901', mid: 'M901a', key: it0.key, decision: 'keep', date: daysAgo(2) }] });
    t('24-23 決めた変更も並び、決めたことと日付を出す（まだ決めていない数を見出しに出す）', /会議で決めた：続ける/.test(DC.nx()) && /まだ決めていない 0 件/.test(DC.nx()));
    /* 差分の審査・反証レビュー（2026-12-16）の場面 */
    const PK = await mkCarry({ pick: true });
    const pkMenu = PK.writes.filter((w) => w[2] === 'cm_menu_due');
    t('24-24 選ぶ画面では控えを書く（数だけ・氏名・番号・変更の中身なし）', pkMenu.length > 0 && pkMenu.every((w) => !/架空|901|M901|生活|やめる/.test(w[3] || '')), pkMenu);
    t('24-25 選ぶ画面から開いた時は選ぶ画面で読んだ反映を使い（読み直さない）、開いた時に控えを書き直さない', PK.ctx.reflSt.st === 'ok' && PK.rpc.filter((c) => c.fn === 'cm_reflect_src').length === 1 && PK.writes.slice(PK.w0).every((w) => w[2] !== 'cm_menu_due'), PK.writes.slice(PK.w0));
    const it9 = PK.ctx.carryList_()[0], rk9 = PK.ctx.CareMeetingCalc.reflectRecKey(it9.id, it9.mid, it9.key), w1 = PK.writes.length;
    PK.ctx.carryEdit_(rk9); PK.ctx.carryChange_({ getAttribute: () => 'decision', value: 'keep' }); PK.ctx.carryPut_(false); await settle(); await settle(); await settle();
    t('24-26 方の画面で決めたことを残しても、控えは書き直さない（確定の後に古い数へ戻さない）', /会議で決めた：続ける/.test(PK.nx()) && PK.writes.slice(w1).every((w) => w[2] !== 'cm_menu_due'), PK.writes.slice(w1));
    PK.ls.m.set('cm_menu_due', JSON.stringify({ v: 1, at: TODAY, cm: true, overdue: 0, soon: 0, refl: 5, reflR: 1 }));
    PK.ctx.reflSt = { st: 'loading', person: true };
    const inh1 = PK.ctx.reflMenu_();
    PK.ctx.reflSt = { st: 'loading' };
    const inh2 = PK.ctx.reflMenu_();
    t('24-27 方の画面から読んでいる間は、控えの前の反映の数を引き継がない（選ぶ画面では今までどおり引き継ぐ）', inh1 === undefined && inh2 && inh2.n === 5 && inh2.reasoned === 1, [inh1, inh2]);
    const RB = await mkCarry();
    const rbBefore = /data-act="carry-edit"/.test(RB.nx());
    RB.ctx.refreshMenuDue_();
    const rbMid = RB.nx();
    t('24-28 確定・取り消しで数を捨てた直後は、捨てた並びのボタンを残さず読み直す', rbBefore && !/data-act="carry-edit"/.test(rbMid) && /照らしています/.test(rbMid) && RB.ctx.reflSt.person === true, rbMid.slice(0, 400));
    for (let i = 0; i < 10; i++) await settle();
    t('24-29 読み直した後はまた並ぶ', /data-act="carry-edit"/.test(RB.nx()));
    await click(RB, 'inv-cand', { 'data-i': '0' });
    RB.ctx.inv.agenda = '本人の1行\n\n本人の2行';
    const it8 = RB.ctx.carryList_()[0], rk8 = RB.ctx.CareMeetingCalc.reflectRecKey(it8.id, it8.mid, it8.key);
    await click(RB, 'carry-add', { 'data-rk': rk8 });
    t('24-30 ［議題に足す］は本人の文（空行も）をそのまま残し、末尾に足す', RB.ctx.inv.agenda === '本人の1行\n\n本人の2行\n' + RB.ctx.CareMeetingCalc.carryAgendaLine(it8, MP), RB.ctx.inv.agenda);
    RB.ctx.inv.fromMid = 'M-kakuu';
    t('24-31 決まっている会議の招集の文では、足した行が下書きに入らないことを知らせる', /下書きには入らない/.test(RB.ctx.carryHtml_()));
    RB.ctx.reflSt.cMsg = '残せませんでした'; RB.ctx.reflSt.cErr = true; RB.ctx.reflSt.cEdit = { rk: 'x' };
    await RB.ctx.openPerson_('901');
    t('24-32 ほかの方を開くと、前の方の決めたことの知らせと編集を持ち越さない', RB.ctx.reflSt.cMsg === '' && RB.ctx.reflSt.cEdit === null);
    const NR = await mkCarry({ rpc: (fn) => (fn === 'cm_carry_list' ? { data: { ok: false } } : undefined) });
    const nrH = NR.ctx.reflHtml_();
    t('24-33 会議で決めたことを読めない時は、反映率の表の決めた数を「—」で出す（0 と見分ける）', NR.ctx.reflSt.carryOk === false && /会議で決めたことを読めない間は/.test(nrH) && !/<td>0<\/td><td>0<\/td><td>0<\/td><\/tr>/.test(nrH), nrH.slice(-900));
    t('24-34 反映率の表は11か月（材料は開催日が365日前までなので、欠ける月を出さない）', Array.isArray(A.ctx.reflSt.rate) && A.ctx.reflSt.rate.length === 11);
    t('24-35 並びの日付は「確かめる日」（人が確かめた日と読み違えない）', /確かめる日 /.test(DC.nx()) && !/確かめた日 /.test(DC.ctx.carryHtml_()));
  }

  group('25. 体重管理の見張りから届いた議題の候補（2026-12-18 本人指示）');
  {
    const WW = require(path.join(ROOT, 'weight-watch-calc.js'));
    const posted = [];
    const btn = (act, attrs) => ({ disabled: false, getAttribute: (k) => (k === 'data-act' ? act : (attrs || {})[k] || null) });
    const click = (T, act, attrs) => T.ctx.onNextClick_({ target: { closest: () => btn(act, attrs) } });
    const OPENER = { postMessage(d, o) { posted.push({ d, o }); } };
    const ORG = 'https://kakuu.example';
    const mk = async (search, o) => {
      o = o || {};
      const T = load({ roster: ROSTER, search, handler: gas(), role: o.role, window: { WeightWatchCalc: WW, opener: o.noOpener ? null : OPENER } });
      T.ctx.WeightWatchCalc = WW; T.ctx.location.origin = ORG;
      await T.ctx.openPerson_('901'); await settle();
      return T;
    };
    const BODY = WW.payload({ id: '901', ym: '2026-12', loss1: 5.2, loss3: 8, loss6: null, bmi: 17.9, kg: 41.3, meal: { state: 'ok', low: 3, rec: 10 }, mealDays: 14, th: WW.thresholdsOf(null) });
    posted.length = 0;
    const A = await mk('?resident=901&from=weight');
    t('25-1 体重管理から開いた時だけ、その方を開けた後に開いた元へ1回だけ「受け取れます」を知らせる（同じサイトへだけ）', posted.length === 1 && posted[0].d.type === 'su-ww-ready' && posted[0].o === ORG, posted);
    await A.ctx.openPerson_('901'); await settle();
    t('25-2 開き直しても2回は知らせない', posted.length === 1);
    posted.length = 0;
    await mk('?resident=901'); await mk('?resident=901&from=weight', { noOpener: true });
    t('25-3 体重管理の印が無い・開いた元が無い時は知らせない', posted.length === 0, posted);
    A.ctx.wwOnMsg_({ origin: 'https://other.example', source: OPENER, data: { type: 'su-ww', kind: 'meeting', body: BODY } });
    A.ctx.wwOnMsg_({ origin: ORG, source: {}, data: { type: 'su-ww', kind: 'meeting', body: BODY } });
    A.ctx.wwOnMsg_({ origin: ORG, source: OPENER, data: { type: 'su-ww', kind: 'letter', body: BODY } });
    t('25-4 ほかのサイト・開いた元でない相手・手紙あての答えは受け取らない', A.ctx.wwIn === null);
    A.ctx.wwOnMsg_({ origin: ORG, source: OPENER, data: { type: 'su-ww', kind: 'meeting', body: BODY } });
    t('25-5 受け取った候補は確かめ直して、議題の1行をこの画面で組む（番号だけで氏名は持たない）', A.ctx.wwIn && A.ctx.wwIn.line === WW.agendaLine(BODY) && !/架空/.test(A.ctx.wwIn.line), A.ctx.wwIn);
    A.ctx.wwOnMsg_({ origin: ORG, source: OPENER, data: { type: 'su-ww', kind: 'meeting', body: Object.assign({}, BODY, { bmi: 12 }) } });
    t('25-6 2回目の答えは受け取らない（1回だけ）', A.ctx.wwIn.line === WW.agendaLine(BODY));
    const h0 = A.ctx.wwHtml_();
    t('25-7 招集の文を開いていない時は足すボタンを出さず、開き方を知らせる', /招集の文を作る/.test(h0) && !/data-act="ww-add"/.test(h0) && /data-act="ww-drop"/.test(h0), h0);
    await click(A, 'inv-cand', { 'data-i': '0' });
    if (A.ctx.inv) {
      A.ctx.inv.agenda = '本人の1行';
      await click(A, 'ww-add');
      t('25-8 ［招集の文の議題に足す］は本人の文を残し、末尾に1行足す', A.ctx.inv.agenda === '本人の1行\n' + WW.agendaLine(BODY), A.ctx.inv.agenda);
      await click(A, 'ww-add');
      t('25-9 同じ行は2回足さない', A.ctx.inv.agenda.split('\n').length === 2 && A.cnt.toast.some((m) => /もう入っています/.test(m)));
    } else t('25-8 招集の文を開けた（候補日がある）', false, 'inv が開かない');
    await click(A, 'ww-drop');
    t('25-10 ［足さずに閉じる］で候補を捨てる', A.ctx.wwIn === null && A.ctx.wwHtml_() === '');
    posted.length = 0;
    const B = await mk('?resident=901&from=weight');
    B.ctx.wwOnMsg_({ origin: ORG, source: OPENER, data: { type: 'su-ww', kind: 'meeting', body: Object.assign({}, BODY, { id: '902' }) } });
    t('25-11 開いている方と番号が違う候補は入れずに知らせる', B.ctx.wwIn === null && B.cnt.toast.some((m) => /合わない/.test(m)));
    const C2 = await mk('?resident=901&from=weight');
    C2.ctx.wwOnMsg_({ origin: ORG, source: OPENER, data: { type: 'su-ww', kind: 'meeting', body: { v: 1, id: '901', ym: '2026-12', name: '<img src=x onerror=alert(1)>', bmi: '<b>' } } });
    t('25-12 形の違う候補（知らない項目・数でない値）は受け取らない', C2.ctx.wwIn === null);
    C2.ctx.wwIn = { id: '901', line: '<img src=x onerror=alert(1)>"\'&' };
    const hx = C2.ctx.wwHtml_();
    t('25-13 候補の文に危険な文字が来ても実行される形にならない（esc を通す）', hx.indexOf('<img') < 0 && hx.indexOf('&lt;img') >= 0, hx);
    await C2.ctx.openPerson_('902'); await settle();
    t('25-14 ほかの方を開くと候補を捨てる', C2.ctx.wwIn === null);
    const F = await mk('?resident=901&from=weight', { role: 'field' });
    t('25-15 現場の端末では候補を出さない', F.ctx.wwHtml_() === '');
    t('25-16 候補を端末（localStorage・sessionStorage）に書かない', ![A, B, C2].some((x) => x.writes.some((w) => /su-ww|wwIn|体重|BMI/.test(String(w[2] || '') + String(w[3] || '')))));

    t('25-17 知らせてから15秒たっても届かない時は「届きませんでした」と出し、届いたら止める（反証レビュー 2026-12-18）', /setTimeout\(function\(\)\{ wwWait=0; if\(wwAskAt>0&&!wwIn\) toast\('⚠ 体重管理から議題の候補が届きませんでした/.test(cutF(S, 'wwAsk_')) && /15000\)/.test(cutF(S, 'wwAsk_')) && /clearTimeout\(wwWait\)/.test(cutF(S, 'wwOnMsg_')));
  }

  group('26. 出席できない方への照会（照会の文・印刷・PDF・出した照会の台帳・照会の回答・紙の欄・2026-12-20 本人指示）');
  {
    const EVIL = '<img src=x onerror=alert(1)>';
    const unsafe = (h) => /<img/i.test(h) || /<script/i.test(h) || /["']\s*on[a-z]+\s*=/i.test(h);
    const DATE = daysAgo(-30), DUE0 = daysAgo(3);
    const RX = { id: 901, name: '架空 一郎', room: '101', careLevel: '要介護2', careOffice: '架空居宅', careManager: '架空 担当', careCertStart: '2026-01-01', careCertEnd: '2099-12-31', hospitalized: false,
      hospital: '架空医院\n見本クリニック', doctor: '試験 甲\n試験 乙', hospitalTel: '000-0000-0000', services: { homeCare: { on: true, name: '架空訪問介護' }, dayCare: { on: false, name: '見本デイ' } },
      welfareEquip: '見本福祉用具', welfareEquipTel: '000-0000-0001', family: [{ name: '架空 家族', relation: '長女', kp: true }] };
    const mkInq = async (o) => {
      o = o || {};
      const rpc = [];
      let rows = (o.rows || []).slice();
      const answer = (fn, args) => {
        if (o.rpc) { const r = o.rpc(fn, args); if (r !== undefined) return r; }
        if (fn === 'cm_inq_list') return { data: { ok: true, today: TODAY, rows: rows.slice() } };
        if (fn === 'cm_inq_put') {
          if (o.putNg && o.putNg(args)) return { data: { ok: false, error: 'baddue' } };
          rows = rows.filter((r) => !(r.id === args.p_id && r.date === args.p_date && r.key === args.p_key));
          if (args.p_state === 'sent') rows.push({ id: args.p_id, date: args.p_date, key: args.p_key, kind: args.p_kind, state: 'sent', sent: args.p_sent, due: args.p_due, ans: '', at: '' });
          if (args.p_state === 'answered') rows.push({ id: args.p_id, date: args.p_date, key: args.p_key, kind: 'office', state: 'answered', sent: daysAgo(10), due: daysAgo(5), ans: args.p_ans, at: '' });
          return { data: { ok: true, at: 'x' } };
        }
        if (fn === 'cm_due_list' || fn === 'cm_late_list') return { data: { ok: true, rows: [] } };
        return { error: { code: 'PGRST202', message: 'x' } };
      };
      const SUAuth = { STATUS: { OK: 'ok' }, check: () => Promise.resolve({ status: 'ok', role: 'office' }),
        client: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: { access_token: 'at-kakuu' } } }) },
          rpc: (fn, args) => { rpc.push({ fn, args }); return Promise.resolve(answer(fn, args)); },
          functions: { invoke: () => Promise.resolve({ data: { ok: true, residents: {} } }) } }) };
      const defs = {}, printed = [];
      const rx = o.rx || RX;
      const handler = (b) => (b.action === 'getResident' ? { record: JSON.parse(JSON.stringify(rx)) }
        : gas({ list: () => ({ ok: true, rows: o.meetings || [] }), summary: () => ({ ok: true, residents: { 901: { lastHeld: daysAgo(30) } } }) })(b));
      const T = load({ roster: ROSTER, role: o.device, handler, search: o.search || '',
        window: { SUAuth, SUPrint: { define(n, s) { defs[n] = s; }, print(n) { printed.push(n); }, facGate(go) { go(); return Promise.resolve(true); } },
          SUResRead: { liveReady: () => Promise.resolve(o.live === undefined ? true : o.live), call() { return Promise.reject(new Error('x')); }, write() {} } } });
      T.ls.m.set('sb-kakuu-auth-token', '{}');
      T.ctx.SUPrint = T.ctx.window.SUPrint;
      if (o.pick) { await T.ctx.showPicker_(); for (let i = 0; i < 10; i++) await settle(); }
      else { await T.ctx.openPerson_('901'); for (let i = 0; i < 10; i++) await settle(); }
      return Object.assign(T, { rpc, defs, printed, rows: () => rows, nx: () => T.el('cm-next').innerHTML + T.el('cm-inq').innerHTML + T.el('cm-inq-pv').innerHTML,
        menu: () => JSON.parse(T.ls.m.get('cm_menu_due') || 'null') });
    };
    const btn = (act, attrs) => ({ disabled: false, getAttribute: (k) => (k === 'data-act' ? act : (attrs || {})[k] || null) });
    const click = (T, act, attrs) => T.ctx.onNextClick_({ target: { closest: () => btn(act, attrs) } });
    const tgt = (o) => Object.assign({ id: '', value: '', checked: false, getAttribute: (k) => (o.attrs || {})[k] || null }, o);
    const C = CALC;

    /* 照会の区画を開く */
    const A = await mkInq();
    A.ctx.invOpen_({ date: DATE, reason: '認定の更新' });
    let nx = A.el('cm-next').innerHTML;
    t('26-1 招集の文の窓に、たたんだ「出席できない方へ照会の文を作る」のボタン（開くまで区画を出さない）', /data-act="inq-open" aria-expanded="false">出席できない方へ照会の文を作る/.test(nx) && !/cm-inq-pv/.test(nx), nx.slice(-1500));
    t('26-1b 区画は「出席をお願いする方」の下・見本の上', nx.indexOf('cm-inv-who-h') < nx.indexOf('cm-inq-box') && nx.indexOf('cm-inq-box') < nx.indexOf('id="cm-inv-pv"'));
    click(A, 'inq-open'); await settle();
    nx = A.el('cm-next').innerHTML;
    const cs = A.ctx.inqCands_();
    t('26-2 相手の候補: ケアマネージャー・主治医（医療機関と医師名の組）・使っているサービスの事業所・福祉用具（ご家族は入れない）',
      cs.some((w) => /ケアマネージャー/.test(w.role)) && cs.some((w) => w.role === '架空医院' && w.name === '試験 甲' && w.kind === 'doctor') && cs.some((w) => w.role === '見本クリニック' && w.name === '試験 乙')
      && cs.some((w) => w.role === '架空訪問介護' && w.type === '訪問介護') && !cs.some((w) => w.role === '見本デイ') && cs.some((w) => w.role === '見本福祉用具' && w.type === '福祉用具')
      && !cs.some((w) => /ご家族/.test(w.role) || w.name === '架空 家族'), cs);
    t('26-2b 方の記録に電話・FAX を持たない（名前だけ）', !/000-0000/.test(JSON.stringify(A.ctx.cur)));
    t('26-3 ✔︎は初めは外し、種類の選び（初めは見当）・回答の期限（会議の3日前）・会議の目的・特に伺いたいことの欄を出す',
      !/data-inq-sel="[^"]+" checked/.test(nx) && /data-inq-kind=/.test(nx) && A.ctx.inv.inq.due === C.inqDueDefault(DATE, TODAY) && A.ctx.inv.inq.purpose === '要介護認定の更新に合わせて、ケアプランを見直すため'
      && /id="cm-inq-due"/.test(nx) && /id="cm-inq-purpose"[^>]*maxlength="200"/.test(nx) && /id="cm-inq-ask" rows="2" maxlength="500"/.test(nx) && /検討する項目は、上の「議題の案」をそのまま使います/.test(nx));
    t('26-3b 相手が無い時は ⚠ を出し、印刷・PDF・記録のボタンを押せない', /⚠ 照会する相手に✔︎を付けるか/.test(A.ctx.inqPvHtml_()) && /data-act="inq-print" disabled/.test(A.ctx.inqPvHtml_()));
    const doc = cs.find((w) => w.role === '架空医院'), svc = cs.find((w) => w.role === '架空訪問介護');
    A.ctx.onNextChange_({ target: tgt({ checked: true, attrs: { 'data-inq-sel': doc.key } }) });
    A.ctx.onNextChange_({ target: tgt({ checked: true, attrs: { 'data-inq-sel': svc.key } }) });
    A.ctx.onNextInput_({ target: tgt({ id: 'cm-inq-ask', value: '夜間の様子' }) });
    const pv = A.ctx.inqPvHtml_();
    t('26-4 選んだ相手ごとに照会の文（inquiryText）の見本と回答の欄を出す', (pv.match(/class="iq-pv"/g) || []).length === 2 && /架空医院　試験 甲先生/.test(pv) && /架空訪問介護　ご担当者様/.test(pv)
      && /サービス担当者会議に係る照会（依頼）/.test(pv) && /特に伺いたいこと/.test(pv) && /回答の欄/.test(pv) && /架空 一郎様のサービス担当者会議/.test(pv), pv.slice(0, 600));
    t('26-5 照会の区画の入力は書きかけに数える（閉じる・ほかへ移る前に確かめる）', A.ctx.inv.touched === true && A.ctx.invDirty_() === true);
    /* 印刷 */
    A.ctx.defineInqPrint_();
    const sp = A.defs.inquiry;
    t('26-6 印刷は SUPrint の inquiry（A4 縦・余白15・#cm-inq-print・ボタンから刷る時だけ）', sp && sp.paper === 'A4 portrait' && sp.margin === 15 && sp.root === '#cm-inq-print' && sp.when() === false && !sp.fit);
    await A.ctx.inqPrint_(); await settle();
    t('26-6b ［照会の文を印刷］で施設情報を待ってから刷る', A.printed[0] === 'inquiry' && sp.when() === true && /facGate/.test(cutF(S, 'inqPrint_')));
    sp.before();
    const pp = A.el('cm-inq-print').innerHTML;
    t('26-7 紙は相手ごとに1枚（.iq）・回答の欄の枠・見出しの施設名と印刷日の印は付けない', (pp.match(/class="iv iq"/g) || []).length === 2 && /class="iq-ab"/.test(pp) && !/data-su-print-head/.test(pp) && sp.pagesOf() === 2, pp.slice(0, 300));
    sp.after();
    t('26-7b 刷り終えたら紙の中身を消す', A.el('cm-inq-print').innerHTML === '' && A.ctx.inqPrinting === false);
    t('26-7c 紙の CSS: 照会の時だけ #cm-inq-print を出し、ほかの3つの紙を隠す（ほかの紙の時は出さない）',
      /#cm-inq-print\{display:none\}/.test(HTML) && /body\.su-print-inquiry #cm-print,body\.su-print-inquiry #cm-inv-print,body\.su-print-inquiry #cm-ot-print\{display:none !important\}/.test(HTML)
      && /body\.su-print-inquiry #cm-inq-print\{display:block\}/.test(HTML) && /<div id="cm-inq-print"><\/div>/.test(HTML));
    /* PDF */
    const pdfSrc = cutF(S, 'inqPdf_') + cutF(S, 'inqLoadJsPdf_') + cutF(S, 'inqPdfBlob_');
    t('26-8 PDF は同梱の jsPDF を初めて使う時に読み、ファイル名は inqFileName（氏名を入れない）・blob の URL はすぐ戻す・描いた紙を残さない',
      /INQ_JSPDF='jspdf-2\.5\.1\.umd\.js'/.test(S) && /inqFileName\(inv\.date\)/.test(pdfSrc) && /revokeObjectURL/.test(pdfSrc) && /cv\.width=1; cv\.height=1;/.test(pdfSrc) && /facGate/.test(pdfSrc)
      && !/cur\.name/.test(pdfSrc) && /inquiryLayout/.test(pdfSrc));
    /* 台帳へ記録 */
    t('26-9 台帳を読めた時だけ［出した照会として記録する］を出し、出した日（今日以前・照会の文の日付）は区画の欄に出す', /data-act="inq-put"/.test(A.ctx.inqPvHtml_()) && /id="cm-inq-sent" type="date" max="/.test(A.ctx.inqBoxHtml_()));
    const n0 = A.rpc.length;
    await A.ctx.inqPut_(); for (let i = 0; i < 10; i++) await settle();
    const puts = A.rpc.slice(n0).filter((c) => c.fn === 'cm_inq_put');
    t('26-10 選んだ相手ごとに cm_inq_put（state sent）を順に送る', puts.length === 2 && puts.every((c) => c.args.p_state === 'sent' && c.args.p_id === '901' && c.args.p_date === DATE && c.args.p_sent === TODAY && c.args.p_due === A.ctx.inv.inq.due && c.args.p_ans === ''), puts.map((c) => c.args));
    t('26-10b 送るのは番号・会議の日・相手の印・種類・出した日・期限・回答の日だけ（氏名・所属・文を送らない）',
      puts.every((c) => JSON.stringify(Object.keys(c.args)) === JSON.stringify(['p_id', 'p_date', 'p_key', 'p_kind', 'p_state', 'p_sent', 'p_due', 'p_ans']) && /^[0-9a-f]{16}$/.test(c.args.p_key))
      && !/架空|試験|見本|医院|訪問介護|照会/.test(JSON.stringify(A.rpc.map((c) => c.args || {}))), puts.map((c) => c.args));
    t('26-10c 種類は選んだ値（医院は主治医・事業所は事業所）', puts.find((c) => c.args.p_key === doc.key).args.p_kind === 'doctor' && puts.find((c) => c.args.p_key === svc.key).args.p_kind === 'office');
    t('26-10d 済んだら台帳を読み直し、「2 通を出した照会として記録しました」', A.rpc.slice(n0).some((c) => c.fn === 'cm_inq_list') && /2 通を出した照会として記録しました/.test(A.ctx.inv.inq.msg), A.ctx.inv.inq.msg);
    const lh = A.el('cm-inq').innerHTML;
    t('26-11 方の画面の「出した照会」の欄: 会議の日・種類・相手の名前（この画面で記録した相手）・出した日・期限・回答待ち・2つのボタン',
      /出した照会（2 件・回答待ち 2 件）/.test(lh) && /架空医院　試験 甲/.test(lh) && /主治医/.test(lh) && /回答待ち/.test(lh) && /data-act="inq-ans"/.test(lh) && /data-act="inq-cancel"/.test(lh), lh.slice(0, 800));
    /* 途中で断られたら止める */
    const B = await mkInq({ putNg: (a) => a.p_kind === 'office' });
    B.ctx.invOpen_({ date: DATE, reason: '' }); click(B, 'inq-open');
    const bc = B.ctx.inqCands_();
    ['架空医院', '架空訪問介護', '見本福祉用具'].forEach((r) => { const w = bc.find((x) => x.role === r); B.ctx.onNextChange_({ target: tgt({ checked: true, attrs: { 'data-inq-sel': w.key } }) }); });
    await B.ctx.inqPut_(); for (let i = 0; i < 10; i++) await settle();
    t('26-12 途中で断られたらそこで止め、何通残せたかを出す', B.rpc.filter((c) => c.fn === 'cm_inq_put').length === 2 && /1 通を記録しました。残り 2 通は記録できませんでした（回答の期限の形が違うか、出した日より前です）/.test(B.ctx.inv.inq.msg), B.ctx.inv.inq.msg);
    /* 口が無い */
    const M = await mkInq({ rpc: (fn) => (fn === 'cm_inq_list' ? { error: { code: 'PGRST202', message: 'x' } } : undefined), rows: [] });
    M.ctx.invOpen_({ date: DATE, reason: '' }); click(M, 'inq-open');
    t('26-13 台帳の口が無い時は記録のボタン・出した照会の欄を出さず「この端末では使えません」と出す（印刷と PDF は使える）',
      !/data-act="inq-put"/.test(M.ctx.inqPvHtml_()) && /出した照会の台帳は、この端末では使えません（照会の文の印刷と PDF は使えます）/.test(M.ctx.inqPvHtml_()) && M.el('cm-inq').innerHTML === '' && M.ctx.inqSt.st === 'idle');
    const Mp = await mkInq({ pick: true, rpc: (fn) => (fn === 'cm_inq_list' ? { error: { code: '42883', message: 'x' } } : undefined) });
    t('26-13b 選ぶ画面でも口が無い時は札を出さず、メニューの控えに inq を足さない', !/回答の期限を過ぎた照会/.test(Mp.el('cm-pick').innerHTML) && Mp.menu() && !('inq' in Mp.menu()), Mp.menu());
    const Ms = await mkInq({ live: false });
    t('26-13c 新しい保存先へ切り替える前は台帳を読まない', !Ms.rpc.some((c) => c.fn === 'cm_inq_list'));
    /* 選ぶ画面の札とメニューの控え */
    const RW = (o) => Object.assign({ id: '901', date: daysAgo(20), key: 'aaaa1111bbbb2222', kind: 'doctor', state: 'sent', sent: daysAgo(30), due: daysAgo(10), ans: '', at: '' }, o);
    const P = await mkInq({ pick: true, search: '?view=late', rows: [RW(), RW({ id: '903', key: 'cccc3333dddd4444' }), RW({ key: 'eeee5555ffff6666', due: TODAY }), RW({ id: '902', key: 'aaaa2222bbbb3333', state: 'answered', ans: daysAgo(1) })] });
    const ph = P.el('cm-pick').innerHTML;
    t('26-14 選ぶ画面: 回答の期限を過ぎた照会の赤い札（在籍の方だけ・期限の当日と回答ありは数えない）と一覧（氏名は名簿から・会議の日・種類・期限・過ぎた日数・この方を開く）',
      /<span class="late-badge">⚠ 回答の期限を過ぎた照会 1 件<\/span>/.test(ph) && /架空 一郎/.test(ph) && /10 日過ぎています/.test(ph) && /data-act="pick" data-id="901"/.test(ph) && /主治医/.test(ph) && !/架空 三郎/.test(ph.slice(ph.indexOf('cm-inq-late'))), ph.slice(0, 900));
    t('26-14b ?view=late で開いた時は欄も開く', /id="cm-inq-late" open/.test(ph));
    const pm = P.menu();
    t('26-15 メニューの控えに足すのは数（inq）だけ', pm && pm.inq === 1 && !/aaaa|901|架空|主治医/.test(JSON.stringify(pm)), pm);
    const P0 = await mkInq({ pick: true, rows: [RW({ due: TODAY })] });
    t('26-15b 0件の時は札を出さない（控えの inq は 0）', !/回答の期限を過ぎた照会/.test(P0.el('cm-pick').innerHTML) && P0.menu().inq === 0);
    /* 方の画面で読んだ・書いた時はメニューの控えを書き直さない */
    const w0 = A.writes.filter((w) => w[2] === 'cm_menu_due').length;
    await A.ctx.inqLoad_(true); await settle(); await settle();
    t('26-16 方の画面で台帳を読み直してもメニューの控えを書かない', A.writes.filter((w) => w[2] === 'cm_menu_due').length === w0);
    /* 回答を記録する → 記録を選ぶ */
    const D = await mkInq({ rows: [RW({ date: daysAgo(5), due: daysAgo(2) })], meetings: [row({ meetingId: 'M20261201100000' + '5001', status: 'final', heldDate: daysAgo(5) })] });
    const drk = daysAgo(5) + '|aaaa1111bbbb2222';
    click(D, 'inq-ans', { 'data-rk': drk }); await settle();
    let dh = D.el('cm-inq').innerHTML;
    t('26-17 確定した記録しか無い日は「この日の記録は確定しています…」と［回答の日だけ残す］を出し、［新しい記録を作る］も出す',
      /この日の記録は確定しています。「下書きに戻す」で戻してから、もう一度押してください/.test(dh) && /data-act="inq-only"/.test(dh) && /新しい記録を作る/.test(dh) && /⚠ 期限を 2 日過ぎています/.test(dh)
      && /（相手の名前は、出した照会の文で確かめてください）/.test(dh), dh.slice(0, 900));
    D.ctx.onNextInput_({ target: tgt({ value: daysAgo(1), attrs: { 'data-inq-only': '1' } }) });
    click(D, 'inq-only', { 'data-rk': drk }); for (let i = 0; i < 10; i++) await settle();
    const dput = D.rpc.filter((c) => c.fn === 'cm_inq_put');
    t('26-18 ［回答の日だけ残す］は記録に入れず cm_inq_put answered だけ（種類・出した日・期限は送らない）', dput.length === 1 && dput[0].args.p_state === 'answered' && dput[0].args.p_ans === daysAgo(1)
      && dput[0].args.p_kind === '' && dput[0].args.p_sent === '' && dput[0].args.p_due === '' && D.sent().length === 0, dput.map((c) => c.args));
    /* 取り消し */
    const E = await mkInq({ rows: [RW()], answer: true });
    click(E, 'inq-cancel', { 'data-rk': RW().date + '|aaaa1111bbbb2222' }); for (let i = 0; i < 10; i++) await settle();
    const eput = E.rpc.filter((c) => c.fn === 'cm_inq_put');
    t('26-19 ［照会を取り消す］は確かめてから state \'\' を送る', E.cnt.ask.some((a) => /照会を取り消しますか/.test(a.title)) && eput.length === 1 && eput[0].args.p_state === '' && eput[0].args.p_ans === '');
    /* 新しい記録で回答を入れて保存 → 台帳を回答ありに */
    const G = await mkInq({ rows: [RW({ key: doc.key, date: DATE })] });
    G.ctx.inqNames[doc.key] = '架空医院　試験 甲';
    click(G, 'inq-ans', { 'data-rk': DATE + '|' + doc.key }); await settle();
    click(G, 'inq-to', { 'data-rk': DATE + '|' + doc.key, 'data-mid': '' }); for (let i = 0; i < 6; i++) await settle();
    t('26-20 ［新しい記録を作る］は新しい記録を開いて開催日に会議の日を入れ、照会の回答の相手に名前を入れておく（保存できたら回答ありにする印）',
      G.ctx.ed && G.ctx.ed.mode === 'new' && G.ctx.ed.rec.heldDate === DATE && G.ctx.ed.inqIn.who === '架空医院　試験 甲' && G.ctx.ed.inqPend.length === 1 && G.ctx.ed.inqPend[0].key === doc.key, G.ctx.ed && G.ctx.ed.inqIn);
    const eh = G.ctx.editorHtml_(G.ctx.ed, G.ctx.cur);
    t('26-21 編集の「照会の回答」は「出席者」の後・「検討した項目」の前・説明の1行・入力（回答の日・相手80字・要点300字）', eh.indexOf('cm-att') < eh.indexOf('id="cm-iqe-h"') && eh.indexOf('id="cm-iqe-h"') < eh.indexOf('cm-f-items')
      && /入れた回答は「検討した項目」に【照会】の行として入り、紙では「会議に出席できない場合の照会」の欄に分けて刷ります。［下書きを保存］で残してください。/.test(eh)
      && /id="cm-iqa-who" type="text" data-iqa="who" maxlength="80"/.test(eh) && /id="cm-iqa-gist" data-iqa="gist" rows="2" maxlength="300"/.test(eh) && !/data-f="inq|data-iqa="[a-z]+" data-f/.test(eh), eh.slice(eh.indexOf('cm-iqe-h') - 200, eh.indexOf('cm-iqe-h') + 900));
    G.ctx.onEdInput_({ target: tgt({ id: 'cm-iqa-gist', value: '夜間の見守りを\n続けてください', attrs: { 'data-iqa': 'gist' } }) });
    G.ctx.inqIn_();
    const line = '【照会】' + TODAY + ' 架空医院　試験 甲：夜間の見守りを 続けてください';
    t('26-22 ［回答を入れる］で「検討した項目」に【照会】の行を足し、書きかけにする', G.ctx.ed.rec.items.split('\n').indexOf(line) >= 0 && G.ctx.ed.touched === true && G.ctx.ed.inqPend[0].line === line, G.ctx.ed.rec.items);
    G.ctx.ed.inqIn = { date: TODAY, who: '架空医院　試験 甲', gist: '夜間の見守りを 続けてください' }; G.ctx.inqIn_();
    t('26-22b 同じ行は2回足さない', G.ctx.ed.rec.items.split('\n').filter((l) => l === line).length === 1 && G.cnt.toast.some((m) => /同じ回答がもう入っています/.test(m)));
    G.ctx.ed.inqIn = { date: daysAgo(-1), who: 'x', gist: 'y' }; G.ctx.inqIn_();
    t('26-22c 回答の日に先の日付は入れない（区画の中に断りを出す）', G.ctx.ed.inqMsg === '回答の日に先の日付は入れられません' && /⚠ 回答の日に先の日付は入れられません/.test(G.ctx.editorHtml_(G.ctx.ed, G.ctx.cur)));
    G.ctx.ed.inqMsg = '';
    Object.assign(G.ctx.ed.rec, { sourceName: '架空 一郎', place: '架空の会議室' });
    const g0 = G.rpc.length;
    await G.ctx.cmSave_(); for (let i = 0; i < 10; i++) await settle();
    const gput = G.rpc.slice(g0).filter((c) => c.fn === 'cm_inq_put');
    t('26-23 保存が成功したら、その回答の行が入った相手だけ cm_inq_put answered（回答の日）を送り、台帳を読み直す',
      gput.length === 1 && gput[0].args.p_state === 'answered' && gput[0].args.p_key === doc.key && gput[0].args.p_ans === TODAY && gput[0].args.p_date === DATE
      && G.rpc.slice(g0).some((c) => c.fn === 'cm_inq_list') && G.cnt.toast.some((m) => /照会の台帳に回答の日を残しました/.test(m)), G.rpc.slice(g0).map((c) => [c.fn, c.args]));
    /* 送れない時 */
    const H2 = await mkInq({ rows: [RW({ key: doc.key, date: DATE })], putNg: (a) => a.p_state === 'answered' });
    click(H2, 'inq-ans', { 'data-rk': DATE + '|' + doc.key }); click(H2, 'inq-to', { 'data-rk': DATE + '|' + doc.key, 'data-mid': '' }); for (let i = 0; i < 6; i++) await settle();
    H2.ctx.ed.inqIn = { date: TODAY, who: '架空医院', gist: '架空の要点' }; H2.ctx.inqIn_();
    await H2.ctx.cmSave_(); for (let i = 0; i < 10; i++) await settle();
    t('26-24 台帳に残せない時は「記録には入りましたが、照会の台帳に回答の日を残せませんでした…」', H2.cnt.toast.some((m) => m === '記録には入りましたが、照会の台帳に回答の日を残せませんでした（回答の期限の形が違うか、出した日より前です）。もう一度［下書きを保存］を押すと送り直します'), H2.cnt.toast);
    /* 回答の行を外したら送らない */
    const K = await mkInq({ rows: [RW({ key: doc.key, date: DATE })] });
    click(K, 'inq-ans', { 'data-rk': DATE + '|' + doc.key }); click(K, 'inq-to', { 'data-rk': DATE + '|' + doc.key, 'data-mid': '' }); for (let i = 0; i < 6; i++) await settle();
    K.ctx.ed.inqIn = { date: TODAY, who: '架空医院', gist: '架空の要点' }; K.ctx.inqIn_();
    K.ctx.inqRm_(CALC.inqSplit(K.ctx.ed.rec.items).list[0].raw);
    t('26-25 ［外す］でその行を外し、回答ありにする印も外す', !/【照会】/.test(K.ctx.ed.rec.items) && K.ctx.ed.inqPend[0].line === '');
    K.ctx.ed.rec.items = '架空の項目'; await K.ctx.cmSave_(); for (let i = 0; i < 10; i++) await settle();
    t('26-25b 回答の行が保存した記録に無い相手には送らない', !K.rpc.some((c) => c.fn === 'cm_inq_put'));
    /* 紙 */
    const rec0 = Object.assign(A.ctx.emptyRec_(''), { heldDate: '2026-04-01', items: '架空の項目1\n架空の項目2', attendees: [{ role: '介護支援専門員', name: '架空 担当' }] });
    const h0 = A.ctx.printHtml_({ name: '架空 一郎' }, rec0, 'final');
    const rec1 = Object.assign({}, rec0, { items: '架空の項目1\n【照会】2026-03-28 架空医院　試験 甲：架空の要点\n架空の項目2\n【照会】読めない行の文' });
    const h1 = A.ctx.printHtml_({ name: '架空 一郎' }, rec1, 'final');
    t('26-26 照会の行が無い記録の紙は「会議に出席できない場合の照会」の欄を出さない（今の紙のまま）', !/pv-inq|会議に出席できない場合の照会/.test(h0) && /<th>検討した項目<\/th><td class="pv-pre">架空の項目1\n架空の項目2<\/td>/.test(h0));
    t('26-27 照会の行がある記録だけ、出席者の表のすぐ下・「検討した項目」の前に1行の表を足し、「検討した項目」には残りを出す',
      /<table class="pv-t pv-inq">.*<th>会議に出席できない場合の照会<\/th><td class="pv-pre">2026年3月28日　架空医院　試験 甲　架空の要点\n読めない行の文<\/td>/.test(h1)
      && h1.indexOf('pv-att') < h1.indexOf('pv-inq') && h1.indexOf('pv-inq') < h1.indexOf('pv-body') && /<th>検討した項目<\/th><td class="pv-pre">架空の項目1\n架空の項目2<\/td>/.test(h1), h1.slice(h1.indexOf('pv-inq') - 20, h1.indexOf('pv-inq') + 300));
    t('26-27b 照会の行だけの記録は確定できない（「検討した項目」が空）', CALC.checkFinal(Object.assign({}, rec1, { items: '【照会】2026-03-28 架空医院：x' }), { today: TODAY, residentOk: true }).stop !== '' );
    /* 現場の端末・移る時に捨てる */
    A.ctx.showFieldOnly_();
    t('26-28 現場へ変わったら照会の状態（台帳・相手の名前の覚え・招集の文と照会の区画・紙）を捨てる', A.ctx.inqSt.st === 'idle' && Object.keys(A.ctx.inqNames).length === 0 && A.ctx.inv === null && A.el('cm-inq-print').innerHTML === '' && A.ctx.inqPrinting === false);
    const F = await mkInq({ device: 'field', rows: [RW()] });
    t('26-28b 現場の端末では台帳を読まず、欄を出さない', !F.rpc.some((c) => c.fn === 'cm_inq_list') && F.ctx.inqListHtml_() === '' && F.ctx.inqLateHtml_() === '');
    const N = await mkInq({ rows: [RW()] });
    N.ctx.inqNames.zz = '架空医院'; N.ctx.invOpen_({ date: DATE }); click(N, 'inq-open');
    await N.ctx.openPerson_('902'); await settle();
    t('26-29 ほかの方を開くと照会の区画・相手の名前の覚えを捨てる', N.ctx.inv === null && Object.keys(N.ctx.inqNames).length === 0);
    /* ご本人は相手にしない（前回までの出席者に「本人」「ご本人」がいても候補に出さない・仮置き） */
    const Q = await mkInq({ meetings: [row({ meetingId: 'M20261201100000' + '7001', status: 'final', heldDate: daysAgo(200), attendees: [{ role: '本人', name: '架空 一郎' }, { role: 'ご本人', name: '架空 一郎' }, { role: '架空訪問看護', name: '見本 乙' }] })] });
    Q.ctx.invOpen_({ date: DATE }); click(Q, 'inq-open');
    const qc = Q.ctx.inqCands_();
    t('26-2c 前回までの出席者の「本人」「ご本人」は照会の相手に出さない（ほかの出席者は出す）', !qc.some((w) => /本人/.test(w.role)) && qc.some((w) => w.role === '架空訪問看護' && w.name === '見本 乙'), qc);
    /* その日の下書きへ入れる（今ある下書きを開く道） */
    const DR = row({ meetingId: 'M20261201100000' + '6001', status: 'draft', heldDate: DATE, items: '架空の項目', attendees: [{ role: '介護支援専門員', name: '架空 担当' }] });
    const L = await mkInq({ rows: [RW({ key: doc.key, date: DATE })], meetings: [DR] });
    click(L, 'inq-ans', { 'data-rk': DATE + '|' + doc.key }); await settle();
    const lh2 = L.el('cm-inq').innerHTML;
    t('26-32 同じ日の下書きがある時は、その下書きを先に並べる', lh2.indexOf('data-mid="' + DR.meetingId + '"') >= 0 && lh2.indexOf('data-mid="' + DR.meetingId + '"') < lh2.indexOf('data-mid=""'), lh2.slice(0, 800));
    click(L, 'inq-to', { 'data-rk': DATE + '|' + doc.key, 'data-mid': DR.meetingId }); for (let i = 0; i < 6; i++) await settle();
    t('26-33 ［下書き …］はその下書きを開き、照会の回答の相手を入れておく', L.ctx.ed && L.ctx.ed.mode === 'edit' && L.ctx.ed.meetingId === DR.meetingId && L.ctx.ed.inqPend.length === 1, L.ctx.ed && L.ctx.ed.mode);
    L.ctx.ed.inqIn = { date: TODAY, who: '架空医院　試験 甲', gist: '架空の要点' }; L.ctx.inqIn_();
    const l0 = L.rpc.length;
    await L.ctx.cmSave_(); for (let i = 0; i < 10; i++) await settle();
    const lput = L.rpc.slice(l0).filter((c) => c.fn === 'cm_inq_put');
    t('26-34 下書きを保存したら、その相手だけ回答ありにする（1回だけ）', lput.length === 1 && lput[0].args.p_state === 'answered' && lput[0].args.p_key === doc.key && L.sent().some((c) => c.body.op === 'save' && c.body.meetingId === DR.meetingId), lput.map((c) => c.args));
    /* 端末・URL に残さない */
    const all = [A, B, D, E, G, H2, K, P, N, Q, L];
    t('26-30 照会の文・相手の名前・要点を localStorage・sessionStorage・URL に書かない',
      !all.some((x) => x.writes.some((w) => w[2] !== 'cm_menu_due' && /照会|架空医院|試験 甲|要点|inq/.test(String(w[2] || '') + String(w[3] || '')))) && !all.some((x) => x.cnt.replace.some((u) => /照会|架空医院|inq/.test(String(u)))));
    t('26-30b console を使わない・外部の AI の中継を呼ばない', !/console\./.test(S) && !/su-ai|aiproxy/.test(cutF(S, 'inqPdf_') + cutF(S, 'inqPut_') + cutF(S, 'inqDocs_')));
    /* esc */
    const X = await mkInq({ rx: Object.assign({}, RX, { hospital: EVIL, doctor: '"><script>x</script>', services: { homeCare: { on: true, name: EVIL } }, welfareEquip: '" onmouseover="x' }) });
    X.ctx.invOpen_({ date: DATE, place: EVIL, agenda: EVIL }); click(X, 'inq-open');
    X.ctx.inv.inq.extra = EVIL + '　' + EVIL; X.ctx.inv.inq.ask = EVIL; X.ctx.inv.inq.purpose = EVIL;
    X.ctx.inqCands_().forEach((w) => { X.ctx.inv.inq.sel[w.key] = true; });
    X.ctx.inqNames[X.ctx.inqCands_()[1].key] = EVIL;
    const xh = X.ctx.inqBoxHtml_() + X.ctx.inqPvHtml_() + X.ctx.inqPrintHtml_(X.ctx.inqOkDocs_() || []);
    const ex = Object.assign(X.ctx.emptyRec_(''), { items: '【照会】2026-03-28 ' + EVIL + '：' + EVIL });
    const xe = X.ctx.inqEdHtml_({ view: false, rec: ex, inqIn: { date: TODAY, who: EVIL, gist: EVIL }, inqMsg: EVIL }) + X.ctx.inqEdHtml_({ view: true, rec: ex }) + X.ctx.printHtml_({ name: EVIL }, ex, 'final');
    t('26-31 相手の名前・議題・要点に危険な文字が来ても実行される形にならない（esc を通す）', !unsafe(xh) && !unsafe(xe) && xh.indexOf('&lt;img') >= 0 && xe.indexOf('&lt;img') >= 0, unsafe(xh) ? xh.slice(0, 600) : xe.slice(0, 600));

    /* ── 27. 反証レビュー・構造の検品の直し（2026-12-20）。各件を動きで確かめる ── */
    const svcKey = svc.key, docKey = doc.key, rkOf = (d, k) => d + '|' + k;
    const DR27 = row({ meetingId: 'M20261201100000' + '8001', status: 'draft', heldDate: DATE, items: '架空の項目', attendees: [{ role: '介護支援専門員', name: '架空 担当' }] });
    const twoRows = () => [RW({ key: docKey, date: DATE, kind: 'doctor', sent: daysAgo(30) }), RW({ key: svcKey, date: DATE, kind: 'office', sent: daysAgo(20) })];
    const selT = (v) => tgt({ id: 'cm-iqa-sel', value: v, attrs: { 'data-iqa': 'sel' } });
    /* 1. 回答と照会の結び付け */
    const S1 = await mkInq({ rows: twoRows(), meetings: [DR27] });
    S1.ctx.inqNames[docKey] = '架空医院　試験 甲'; S1.ctx.inqNames[svcKey] = '架空訪問介護';
    click(S1, 'inq-ans', { 'data-rk': rkOf(DATE, docKey) }); click(S1, 'inq-to', { 'data-rk': rkOf(DATE, docKey), 'data-mid': DR27.meetingId }); for (let i = 0; i < 6; i++) await settle();
    t('27-1 ［回答を記録する］から開くと、その照会の印を台帳の行（id・date・key・kind・sent）つきで持ち、選んだ状態にする',
      S1.ctx.ed.inqPend.length === 1 && S1.ctx.ed.inqPend[0].kind === 'doctor' && S1.ctx.ed.inqPend[0].sent === daysAgo(30) && S1.ctx.ed.inqSel === rkOf(DATE, docKey), S1.ctx.ed.inqPend);
    click(S1, 'inq-ans', { 'data-rk': rkOf(DATE, svcKey) }); click(S1, 'inq-to', { 'data-rk': rkOf(DATE, svcKey), 'data-mid': DR27.meetingId }); for (let i = 0; i < 6; i++) await settle();
    click(S1, 'inq-ans', { 'data-rk': rkOf(DATE, docKey) }); click(S1, 'inq-to', { 'data-rk': rkOf(DATE, docKey), 'data-mid': DR27.meetingId }); for (let i = 0; i < 6; i++) await settle();
    t('27-2 同じ照会をもう一度押しても印を重ねない（id・date・key で1つ）', S1.ctx.ed.inqPend.length === 2 && S1.ctx.ed.inqSel === rkOf(DATE, docKey), S1.ctx.ed.inqPend.map((p) => p.key));
    const eh27 = S1.ctx.editorHtml_(S1.ctx.ed, S1.ctx.cur);
    t('27-3 印がある時は「どの照会の回答か」の選び（印ごとに種類・相手の名前・出した日、最後に「出した照会の台帳に無い回答」）を出す',
      /<label for="cm-iqa-sel">どの照会の回答か<\/label><select id="cm-iqa-sel" data-iqa="sel">/.test(eh27) && (eh27.match(/<option /g) || []).length >= 3
      && /主治医・架空医院　試験 甲・出した日 /.test(eh27) && /事業所・架空訪問介護・出した日 /.test(eh27) && /<option value="" ?>出した照会の台帳に無い回答<\/option><\/select>/.test(eh27), eh27.slice(eh27.indexOf('cm-iqa-sel') - 40, eh27.indexOf('cm-iqa-sel') + 700));
    S1.ctx.onEdChange_({ target: selT(rkOf(DATE, svcKey)) });
    S1.ctx.ed.inqIn = { date: TODAY, who: '架空訪問介護', gist: '架空の要点A' }; S1.ctx.inqIn_();
    const lineA = '【照会】' + TODAY + ' 架空訪問介護：架空の要点A';
    t('27-4 ［回答を入れる］は選んだ印にだけ行を結び付ける（ほかの印は空のまま）', S1.ctx.ed.inqPend.find((p) => p.key === svcKey).line === lineA && S1.ctx.ed.inqPend.find((p) => p.key === docKey).line === '', S1.ctx.ed.inqPend);
    S1.ctx.onEdChange_({ target: selT('') });
    S1.ctx.ed.inqIn = { date: TODAY, who: '見本の相手', gist: '架空の要点B' }; S1.ctx.inqIn_();
    t('27-5 「出した照会の台帳に無い回答」を選んだ時は、行は入れるがどの印にも結び付けない', /見本の相手：架空の要点B/.test(S1.ctx.ed.rec.items) && S1.ctx.ed.inqPend.find((p) => p.key === docKey).line === '' && S1.ctx.ed.inqPend.find((p) => p.key === svcKey).line === lineA);
    /* 2. 回答の日が出した日より前 */
    S1.ctx.onEdChange_({ target: selT(rkOf(DATE, docKey)) });
    const it0 = S1.ctx.ed.rec.items;
    S1.ctx.ed.inqIn = { date: daysAgo(31), who: '架空医院', gist: '架空の要点C' }; S1.ctx.inqIn_();
    const md30 = (d) => parseInt(d.slice(5, 7), 10) + '/' + parseInt(d.slice(8, 10), 10);
    t('27-6 印を選んでいる時、回答の日が照会を出した日より前なら入れる前に断る', S1.ctx.ed.inqMsg === '回答の日が、照会を出した日（' + md30(daysAgo(30)) + '）より前です' && S1.ctx.ed.rec.items === it0, S1.ctx.ed.inqMsg);
    S1.ctx.ed.inqMsg = '';
    const s0 = S1.rpc.length;
    await S1.ctx.cmSave_(); for (let i = 0; i < 10; i++) await settle();
    const sp1 = S1.rpc.slice(s0).filter((c) => c.fn === 'cm_inq_put');
    t('27-7 保存すると、行を結び付けた印（事業所）だけ回答ありにし、結び付けていない印（主治医）は送らない', sp1.length === 1 && sp1[0].args.p_key === svcKey && sp1[0].args.p_state === 'answered', sp1.map((c) => c.args));
    /* 2・3. 断られた時の文・印を残して次の保存で送り直す */
    let ng27 = true;
    const S3 = await mkInq({ rows: twoRows(), meetings: [DR27], putNg: (a) => ng27 && a.p_state === 'answered' });
    click(S3, 'inq-ans', { 'data-rk': rkOf(DATE, docKey) }); click(S3, 'inq-to', { 'data-rk': rkOf(DATE, docKey), 'data-mid': DR27.meetingId }); for (let i = 0; i < 6; i++) await settle();
    S3.ctx.ed.inqIn = { date: TODAY, who: '架空医院', gist: '架空の要点D' }; S3.ctx.inqIn_();
    await S3.ctx.cmSave_(); for (let i = 0; i < 10; i++) await settle();
    t('27-8 台帳が断った時は断りの語ごとの文を出し、印を捨てずに残す', S3.cnt.toast.some((m) => m === '記録には入りましたが、照会の台帳に回答の日を残せませんでした（回答の期限の形が違うか、出した日より前です）。もう一度［下書きを保存］を押すと送り直します')
      && S3.ctx.ed.inqPend.length === 1 && S3.ctx.ed.inqPend[0].line !== '' && S3.ctx.ed.inqPend[0].sending === false, [S3.cnt.toast, S3.ctx.ed.inqPend]);
    ng27 = false;
    const s3 = S3.rpc.length, sv3 = S3.sent().length;
    await S3.ctx.cmSave_(); for (let i = 0; i < 10; i++) await settle();
    const sp3 = S3.rpc.slice(s3).filter((c) => c.fn === 'cm_inq_put');
    t('27-9 変わった所の無い保存でも、残った印を送り直し、残せたら印を外す', S3.sent().length === sv3 && sp3.length === 1 && sp3[0].args.p_state === 'answered' && sp3[0].args.p_key === docKey && S3.ctx.ed.inqPend.length === 0, [S3.sent().length - sv3, sp3.map((c) => c.args)]);
    /* 4. 回答ありを回答待ちへ戻さない */
    const S4 = await mkInq({ rows: [RW({ key: docKey, date: DATE, state: 'answered', ans: daysAgo(2) })] });
    S4.ctx.invOpen_({ date: DATE, reason: '' }); click(S4, 'inq-open');
    S4.ctx.inv.inq.sel[docKey] = true; S4.ctx.inv.inq.sel[svcKey] = true;
    const s4 = S4.rpc.length;
    await S4.ctx.inqPut_(); for (let i = 0; i < 10; i++) await settle();
    const sp4 = S4.rpc.slice(s4).filter((c) => c.fn === 'cm_inq_put');
    t('27-10 ［出した照会として記録する］は、同じ会議の日・相手が回答ありの照会を送らず、そう知らせる', sp4.length === 1 && sp4[0].args.p_key === svcKey && /回答ありの 1 件は、回答待ちに戻さないため送っていません/.test(S4.ctx.inv.inq.msg)
      && S4.rows().some((r) => r.key === docKey && r.state === 'answered'), [sp4.map((c) => c.args.p_key), S4.ctx.inv.inq.msg]);
    /* 5. 議事録の振り分けで【照会】の行を引き継ぐ */
    const S5 = await mkInq({ meetings: [DR27] });
    await S5.ctx.openMeeting_(DR27.meetingId); await settle();
    const iqL = '【照会】' + daysAgo(3) + ' 架空医院　試験 甲：架空の要点E';
    S5.ctx.ed.rec.items = '古い項目\n' + iqL;
    const pr = (items) => ({ fields: { items }, found: ['items', 'sourceName'], attendees: [], warns: [], unknown: [], preamble: '', missing: [] });
    S5.ctx.applyParse_(S5.ctx.ed, pr('新しい項目1\n新しい項目2'));
    t('27-11 議事録の振り分けで「検討した項目」を置き換える時、今ある【照会】の行を末尾に引き継ぐ', S5.ctx.ed.rec.items === '新しい項目1\n新しい項目2\n' + iqL, S5.ctx.ed.rec.items);
    S5.ctx.ed.rec.items = '古い項目\n' + iqL;
    S5.ctx.applyParse_(S5.ctx.ed, pr('あ'.repeat(1990)));
    t('27-12 引き継ぐと上限を超える時は「検討した項目」を元のままにし、知らせに出す（ほかの欄の振り分けは止めない）', S5.ctx.ed.rec.items === '古い項目\n' + iqL && S5.ctx.ed.parse.warns.some((w) => /照会の回答と合わせると2000字を超えるため、置き換えずに元のままにしました/.test(w)), S5.ctx.ed.parse.warns);
    t('27-12b 印の無い議事録の見出しの振り分け（cmGuessApply_）も同じ applyParse_ を通る', /applyParse_\(e,res\)/.test(cutF(S, 'cmGuessApply_')));
    /* 6. ［外す］は中身で・手で直した時の描き直し */
    const iq1 = '【照会】' + daysAgo(3) + ' 架空医院：架空の要点F', iq2 = '【照会】' + daysAgo(2) + ' 架空訪問介護：架空の要点G';
    S5.ctx.ed.rec.items = '項目\n' + iq1 + '\n' + iq2; S5.ctx.paintEditor_ && S5.ctx.paintEditor_();
    S5.ctx.setField_('items', '項目\n' + iq2);
    const ls6 = S5.el('cm-iqe-list').innerHTML;
    t('27-13 「検討した項目」を手で直すと、照会の回答の一覧を今の中身で描き直す', /架空の要点G/.test(ls6) && !/架空の要点F/.test(ls6), ls6);
    S5.ctx.inqRm_(iq1);
    t('27-14 押した行が今の「検討した項目」に無い時は何も外さない（番号でずれて別の行を外さない）', S5.ctx.ed.rec.items === '項目\n' + iq2);
    S5.ctx.inqRm_(iq2);
    t('27-15 ［外す］は行の中身で外す', S5.ctx.ed.rec.items === '項目', S5.ctx.ed.rec.items);
    /* 7. 送っている間にほかの方へ移っても busy が戻る */
    let rel7; const hold7 = new Promise((r) => { rel7 = r; });
    const S7 = await mkInq({ rows: [RW()], rpc: (fn) => (fn === 'cm_inq_put' ? hold7.then(() => ({ data: { ok: true } })) : undefined) });
    const st7 = S7.ctx.inqSt;
    const p7 = S7.ctx.inqRowPut_(S7.ctx.inqFind_(rkOf(RW().date, RW().key)), '', '', '照会を取り消しました');
    t('27-16 送っている間は二度押しを止める', st7.busy === true && (await S7.ctx.inqRowPut_(S7.ctx.inqFind_(rkOf(RW().date, RW().key)), '', '', 'x')) === false);
    await S7.ctx.openPerson_('902'); await settle();
    rel7(); await p7; for (let i = 0; i < 6; i++) await settle();
    t('27-17 送っている間にほかの方へ移っても、送り終えたら busy を戻す', st7.busy === false);
    let rel7b; const hold7b = new Promise((r) => { rel7b = r; });
    const S7b = await mkInq({ rpc: (fn) => (fn === 'cm_inq_put' ? hold7b.then(() => ({ data: { ok: true } })) : undefined) });
    S7b.ctx.invOpen_({ date: DATE }); click(S7b, 'inq-open'); S7b.ctx.inv.inq.sel[docKey] = true;
    const q7 = S7b.ctx.inv.inq, pp7 = S7b.ctx.inqPut_(); await settle();
    await S7b.ctx.openPerson_('902'); await settle();
    rel7b(); await pp7; for (let i = 0; i < 6; i++) await settle();
    t('27-18 ［出した照会として記録する］の途中でほかの方へ移っても busy を戻す', q7.busy === false);
    /* 8. 出す日は区画の「出した日」 */
    const S8 = await mkInq();
    S8.ctx.invOpen_({ date: DATE }); click(S8, 'inq-open'); S8.ctx.inv.inq.sel[docKey] = true;
    S8.ctx.onNextInput_({ target: tgt({ id: 'cm-inq-sent', value: daysAgo(10) }) });
    const d8 = S8.ctx.inqDocs_()[0].r;
    t('27-19 照会の文の日付（出す日）は区画の「出した日」にそろえる（見本・紙・PDF は同じ文を使う）', d8.ok && d8.lines[d8.issuedAt] === S8.ctx.fmtDate_(daysAgo(10)) && S8.ctx.inqOkDocs_()[0].lines[d8.issuedAt] === S8.ctx.fmtDate_(daysAgo(10)), d8.lines.slice(0, 3));
    const s8 = S8.rpc.length;
    await S8.ctx.inqPut_(); for (let i = 0; i < 10; i++) await settle();
    t('27-20 台帳にも同じ出した日を送る', S8.rpc.slice(s8).some((c) => c.fn === 'cm_inq_put' && c.args.p_sent === daysAgo(10)));
    S8.ctx.onNextInput_({ target: tgt({ id: 'cm-inq-due', value: daysAgo(-40) }) });
    const pv8 = S8.ctx.inqPvHtml_();
    t('27-21 回答の期限が会議の日より後の時は止めずに「⚠ 回答の期限が、会議の日より後です」を出す', /⚠ 回答の期限が、会議の日より後です/.test(pv8) && !/data-act="inq-print" disabled/.test(pv8), pv8.slice(0, 500));
    S8.ctx.onNextInput_({ target: tgt({ id: 'cm-inq-sent', value: daysAgo(-1) }) });
    t('27-22 出した日に先の日付を入れた時は、知らせて印刷・PDF・記録を押せなくする', /⚠ 出した日に先の日付は入れられません/.test(S8.ctx.inqPvHtml_()) && /data-act="inq-print" disabled/.test(S8.ctx.inqPvHtml_()) && /data-act="inq-put" disabled/.test(S8.ctx.inqPvHtml_()));
    /* 10. 打ちかけの照会の回答 */
    const S10 = await mkInq({ rows: [RW({ key: docKey, date: DATE })], meetings: [DR27] });
    await S10.ctx.openMeeting_(DR27.meetingId); await settle();
    t('27-23 開いたばかり（打っていない）は書きかけに数えない', S10.ctx.isDirty_(S10.ctx.ed) === false);
    S10.ctx.onEdInput_({ target: tgt({ id: 'cm-iqa-gist', value: '打ちかけ', attrs: { 'data-iqa': 'gist' } }) });
    t('27-24 照会の回答を打ちかけると書きかけに数える（離れる前の確かめが効く）', S10.ctx.isDirty_(S10.ctx.ed) === true);
    S10.ctx.askConfirm_ = function (title) { S10.cnt.ask.push({ title }); return Promise.resolve(false); };
    click(S10, 'inq-ans', { 'data-rk': rkOf(DATE, docKey) }); click(S10, 'inq-to', { 'data-rk': rkOf(DATE, docKey), 'data-mid': DR27.meetingId }); for (let i = 0; i < 6; i++) await settle();
    t('27-25 ［回答を記録する］で打ちかけを上書きする前に確かめ、やめたら打ちかけを残す', S10.cnt.ask.some((a) => a.title === '打ちかけの照会の回答があります') && S10.ctx.ed.inqIn.gist === '打ちかけ' && !(S10.ctx.ed.inqPend || []).length);
    /* 11. 1語だけの行は氏名 */
    const S11 = await mkInq();
    S11.ctx.invOpen_({ date: DATE }); click(S11, 'inq-open'); S11.ctx.inv.inq.extra = '架空甲';
    const tg11 = S11.ctx.inqTargets_();
    t('27-26 「ほかの相手」の1語だけの行は、招集の文と同じく氏名として読む', tg11.length === 1 && tg11[0].role === '' && tg11[0].name === '架空甲' && /架空甲様/.test(S11.ctx.inqDocs_()[0].r.lines.join('\n')), [tg11, S11.ctx.inqDocs_()[0].r.lines.slice(0, 3)]);
    /* 12. 一時的に読めない時 */
    let down12 = true;
    const S12 = await mkInq({ rows: [RW()], rpc: (fn) => (fn === 'cm_inq_list' && down12 ? { error: { code: '08006', message: 'x' } } : undefined) });
    const h12 = S12.el('cm-inq').innerHTML;
    t('27-27 台帳を一時的に読めなかった時は「出した照会の台帳を読めませんでした」と［もう一度読む］を出す（関数が無い時は 26-13 のとおり何も出さない）', S12.ctx.inqSt.st === 'error' && /出した照会の台帳を読めませんでした/.test(h12) && /data-act="inq-reload"/.test(h12), h12);
    down12 = false;
    click(S12, 'inq-reload'); for (let i = 0; i < 10; i++) await settle();
    t('27-28 ［もう一度読む］で読み直し、読めたら出した照会を並べる', S12.ctx.inqSt.st === 'ok' && /出した照会（1 件/.test(S12.el('cm-inq').innerHTML));
  }


  say('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('✗ 試験そのものが止まりました: ' + (e && e.stack || e)); process.exit(1); });
