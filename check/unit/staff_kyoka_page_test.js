/* 職員マスタの「介護福祉士の割合（通所）」の窓（staff-kyoka.js）の試験（2026-12-31）
   実行: node check/unit/staff_kyoka_page_test.js
   守ること:
     1 開いた時に共通 DB の kintai_actuals_get を p_n 12 で1回だけ読む。ログインしていない時は読まない
     2 端末に書くのは stf_menu_due（数と日付だけ）と、手で入れた月の stf_kyoka_hand_v1（数字と決まった語だけ）だけ。現場の端末では書かない。数えられない時は書かない
     3 氏名は画面の一覧だけ。紙と控えには出さない
     4 閉じた後に届いた答えは捨てる。断られた時は理由を出し、表も控えも作らない
     5 施設情報が読めない時は刷らない。印刷の後は紙を空にする
   部品（staff-kyoka.js）を本物のまま、偽の画面・偽の通信で動かす。職員は架空。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const A = require('../../staff-actual-calc.js');
const C = require('../../svc-kyoka-calc.js');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + '  → ' + String(JSON.stringify(info)).slice(0, 500)); } }
const flush = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };

function node(tag) {
  const n = { tag, kids: [], on: {}, attrs: {}, own: '', hidden: false, disabled: false, checked: false, open: false,
    addEventListener(k, f) { (n.on[k] = n.on[k] || []).push(f); }, fire(k) { (n.on[k] || []).forEach((f) => f.call(n, { target: n })); },
    appendChild(c) { n.kids.push(c); return c; }, focus() {}, showModal() { n.open = true; }, close() { n.open = false; n.fire('close'); },
    setAttribute(k, v) { n.attrs[k] = v; } };
  Object.defineProperty(n, 'textContent', { get: () => n.own + n.kids.map((k) => k.textContent).join('|'), set: (v) => { n.own = String(v); n.kids = []; } });
  return n;
}
function h(tag, opt, kids) {
  const n = node(tag);
  Object.keys(opt || {}).forEach((k) => { if (k === 'text') n.own = String(opt[k]); else if (/^on/.test(k)) n.addEventListener(k.slice(2), opt[k]); else n.attrs[k] = opt[k]; });
  (Array.isArray(kids) ? kids : kids ? [kids] : []).forEach((k) => n.appendChild(k));
  return n;
}
const find = (n, tag) => n.kids.reduce((a, k) => a.concat(k.tag === tag ? [k] : [], find(k, tag)), []);

const STAFF = [
  { id: 'S0001', name: '見本 甲', jobTitle: '介護職員', workStyle: 'full_ded', primarySite: 'day', qualsJson: [{ code: 'cw', acquiredOn: '2020-04-01' }] },
  { id: 'S0002', name: '架空 乙', jobTitle: '管理者・介護職員', workStyle: 'part_con', primarySite: 'day', qualsJson: [{ code: 'cw' }] },
  { id: 'S0003', name: '試験 丙', jobTitle: '看護職員', workStyle: 'part_ded', primarySite: 'day', qualsJson: [] },
];
const YMS = ['2026-02', '2026-01', '2025-12'];
const lastDay = { '2026-02': 28, '2026-01': 31, '2025-12': 31 };
/* 甲 4800分・乙 4320分。2月（28日）は 9120÷9600＝0.95→0.9 と 0.5 → 55.5% */
const DATA = { ok: true, months: YMS.map((ym) => ({ ym, from: ym + '-01', to: ym + '-' + lastDay[ym] })),
  rows: YMS.flatMap((ym) => [['S0001', 4800], ['S0002', 4320], ['S0003', 4800]].map(([id, min]) => ({ ym, master_id: id, office: 'day', workMin: min, paidMin: 0, byOffice: {}, imported: false }))) };

function boot(o) {
  const op = Object.assign({ role: 'office', login: true, fac: true, today: '2026-03-20', hasDay: true, answer: { data: DATA } }, o);
  const els = {}, store = { su_device_role: op.role }, writes = [], removed = [], calls = [], notes = [], states = [], opened = [];
  let printed = 0, paper = '';
  const body = { cls: new Set(), classList: { add: (c) => body.cls.add(c), remove: (c) => body.cls.delete(c) } };
  const win = node('window');
  const sb = { console, Promise, setTimeout: (f, ms) => (ms <= 3000 ? setTimeout(f, 0) : 0), clearTimeout, SvcKyokaCalc: op.noCalc ? undefined : C,
    document: { body, getElementById: (id) => els[id] || (els[id] = node(id)) },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { writes.push(k); store[k] = v; }, removeItem: (k) => { removed.push(k); delete store[k]; } },
    SUFacility: { ready: () => op.fac, onReady() {}, has: (k) => !(k === '通所' && !op.hasDay) },
    addEventListener: win.addEventListener, removeEventListener: (k, f) => { win.on[k] = (win.on[k] || []).filter((x) => x !== f); },
    print: () => { printed++; paper = els['kyoka-print'].textContent; if (op.printFail) throw new Error('架空の失敗'); } };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(read('staff-kyoka.js'), sb);
  const $ = sb.document.getElementById;
  sb.StaffKyoka.init({ h, clearNode: (n) => { n.kids = []; n.own = ''; }, setState: (id, kind, title, detail) => states.push([kind, title, detail].join('|')),
    note: (w, e) => notes.push(String(e)), whyText: (w) => '理由:' + w, actual: () => A, loaded: () => true, rows: () => STAFF, nameOf: (id) => STAFF.find((s) => s.id === id).name,
    jobOf: (id) => STAFF.find((s) => s.id === id).jobTitle, openDetail: (id) => opened.push(id), today: () => op.today, hasLogin: () => op.login,
    rpc: (name, args) => { calls.push([name, args]); return typeof op.answer === 'function' ? op.answer() : Promise.resolve(op.answer); }, facilityName: () => '見本の事業所' });
  return { $, store, writes, removed, calls, notes, states, opened, body, win, open: async () => { $('kyokaBtn').fire('click'); await flush(); }, printed: () => printed, paper: () => paper };
}

(async () => {
  console.log('— 画面 —');
  const html = read('staff-master.html');
  t('「取込・書出」の中にボタンがある', /<section id="scr-io"[\s\S]*id="kyokaBtn"[^>]*>介護福祉士の割合（通所）<[\s\S]*<section id="scr-cmt"/.test(html));
  t('画面の部品は数え方の部品の後に読む', html.indexOf('src="svc-kyoka-calc.js?') > 0 && html.indexOf('src="svc-kyoka-calc.js?') < html.indexOf('src="staff-kyoka.js?') && html.indexOf('src="staff-kyoka.js?') < html.indexOf('src="staff-master.js?'));

  console.log('— 開いた時 —');
  let p = boot();
  t('開くまで読まない', p.calls.length === 0);
  await p.open();
  t('kintai_actuals_get を12か月分で1回', JSON.stringify(p.calls) === '[["kintai_actuals_get",{"p_n":12}]]', p.calls);
  const table = p.$('kykTable').textContent;
  t('数えられた月が多い年度（今年度＝令和7年度・3か月）を先に出す', p.$('kykThis').checked === true);
  t('その年度の表が出る（無い月は「無い」・2月は 0.9・0.5・55.5）', table.includes('2025年4月|—') && table.includes('2026年2月|0.9|0.5|55.5|2|1|1|'), table);
  t('取得日が入っていない方の氏名が画面に出る・取得日のある方は出ない', p.$('kykNames').textContent.includes('架空 乙') && !p.$('kykNames').textContent.includes('見本 甲'), p.$('kykNames').textContent);
  find(p.$('kykNames'), 'button')[0].fire('click');
  t('氏名を押すと窓を閉じてその方の詳細を開く', p.opened.join() === 'S0002' && p.$('kyokaDlg').open === false);
  p = boot(); await p.open();
  t('畳んだ欄に、数えた方・兼ねる方・数えなかった方（職種つき）の氏名が出る', p.$('kykWho').textContent.includes('数えた方（2人）|見本 甲、架空 乙|職種を兼ねる方（1人）|架空 乙（管理者・介護職員）') && p.$('kykWho').textContent.endsWith('（1人）|試験 丙（看護職員）'), p.$('kykWho').textContent);
  p.$('kykPrev').fire('change');
  t('前年度に替えると読み直さずに前年度の表になり、1か月も無いので刷れない', p.$('kykTable').textContent.includes('2024年4月|—') && !p.$('kykTable').textContent.includes('2025年4月') && p.calls.length === 1 && p.$('kykPrint').disabled === true);
  p.$('kykThis').fire('change');
  t('数えた月のある年度に戻すと刷れる', p.$('kykPrint').disabled === false);

  console.log('— 端末に残す物 —');
  const kept = JSON.parse(p.store.stf_menu_due);
  t('書く鍵は stf_menu_due だけ', p.writes.join() === 'stf_menu_due', p.writes);
  t('中身は数と日付だけで、氏名も職員の番号も入らない', Object.keys(kept).join() === 'v,stf,day,pct,line,gap,side,near' && kept.v === 2 && kept.day === '2026-03-20' && kept.line === 50 && !/見本|架空|S000/.test(p.store.stf_menu_due), kept);
  p.$('kyokaDlg').close(); await p.open();
  t('同じ値なら書き直さない', p.writes.length === 1, p.writes);
  p = boot({ role: 'field' }); await p.open();
  t('現場の端末では書かない', p.writes.length === 0 && p.$('kykTable').textContent.includes('55.5'), p.writes);
  p = boot({ answer: { data: { ok: true, months: DATA.months.slice(0, 2), rows: DATA.rows } } }); await p.open();
  t('続いた3か月がそろわない時は書かず、前の控えを消す', p.writes.length === 0 && p.removed.join() === 'stf_menu_due', [p.writes, p.removed]);
  p = boot({ today: '2026-12-31' }); await p.open();
  t('いちばん新しい月が古い（10か月前）時も、書かずに消す', p.writes.length === 0 && p.removed.join() === 'stf_menu_due' && p.$('kykLines').textContent.includes('直近の続いた3か月がそろっていません'));
  p = boot({ today: '2026-12-31', role: 'field' }); await p.open();
  t('現場の端末では消しもしない', p.removed.length === 0 && p.writes.length === 0);
  p = boot({ answer: { data: { ok: true, months: [], rows: [] } } }); await p.open();
  t('締めた月が0件:「勤怠の締めた月がありません」を出し、刷れない。手で入れる欄は使える', p.states.pop().startsWith('warn|勤怠の締めた月がありません') && !p.$('kykBody').hidden && p.$('kykPrint').disabled && p.$('kykHand').textContent.includes('2024年4月') && p.removed.length === 1);

  console.log('— アプリの外の月を手で入れる —');
  p = boot(); await p.open();
  const ctl = (ym) => { const all = find(p.$('kykHand'), 'input').concat(find(p.$('kykHand'), 'select'), find(p.$('kykHand'), 'button')); const g = (k) => all.find((e) => e.attrs.id === 'kykHand_' + k + '_' + ym); return { a: g('den'), b: g('num'), c: g('src'), del: all.find((e) => e.tag === 'button' && e.attrs['aria-label'].startsWith(ym.slice(0, 4) + '年' + (+ym.slice(5)) + '月')) }; };
  const put = (ym, a, b, c) => { const x = ctl(ym); x.a.value = a; x.b.value = b; x.c.value = c; x.c.fire('change'); };
  t('出るのは締めた月の無い8か月だけ（取り込みでない締めた月は出さない）', find(p.$('kykHand'), 'input').length === 16 && !p.$('kykHand').textContent.includes('2026年2月'), p.$('kykHand').textContent);
  put('2025-04', '5.2', '', 'form');
  t('片方だけでは残さず、そう知らせる', !p.store.stf_kyoka_hand_v1 && p.$('kykHand').textContent.includes('まだ残していません'));
  put('2025-04', '5.2', '6', 'form');
  t('介護福祉士の方が多い時は残さない', !p.store.stf_kyoka_hand_v1 && p.$('kykHand').textContent.includes('大きくなっています'));
  put('2025-04', '5.2', '3.1', 'form');
  t('そろうと残り、表に印が付く。残るのは数字と決まった語だけ', p.store.stf_kyoka_hand_v1 === '{"2025-04":{"den":5.2,"num":3.1,"src":"form"}}' && p.$('kykTable').textContent.includes('2025年4月|5.2|3.1|59.6|—|—|—|★手で入れた月（勤務形態一覧表の控え）'), p.store.stf_kyoka_hand_v1);
  t('札の控えは手で入れた月で変わらない', JSON.parse(p.store.stf_menu_due).pct === kept.pct && p.writes.filter((k) => k === 'stf_menu_due').length === 1, p.writes);
  put('2025-04', '5.2', '9', 'form');
  t('残した後に間違えて直しても、前の数字を使い、そう知らせる', JSON.parse(p.store.stf_kyoka_hand_v1)['2025-04'].num === 3.1 && p.$('kykHand').textContent.includes('前に残した数字（5.2・3.1）を使っています'));
  p.$('kyokaDlg').close(); await p.open();
  t('残す前の入れかけは、窓を閉じても戻り、まだ残していない事を知らせる', ctl('2025-04').b.value === '9' && p.$('kykHand').textContent.includes('前に残した数字（5.2・3.1）を使っています') && JSON.parse(p.store.stf_kyoka_hand_v1)['2025-04'].num === 3.1);
  put('2025-04', '5.2', '3.1', 'form');
  ['2025-05', '2025-06', '2025-07', '2025-08', '2025-09', '2025-10', '2025-11'].forEach((ym) => put(ym, '5', '3', 'plus'));
  p.$('kykPrint').fire('click'); await flush();
  t('11か月がそろうと、紙に「届出へ写す値」と「手で入れた月」が出て、「使えません」は出ない', p.paper().includes('届出へ写す値（11か月の平均）') && p.paper().includes('手で入れた月が8か月あります（2025年4月〜11月）') && p.paper().includes('★手で入れた月（勤怠管理Plusの書き出し）') && !p.paper().includes('使えません'), p.paper());
  t('通信は窓を開いた時の1回ずつだけ', p.calls.length === 2, p.calls);
  p.$('kyokaDlg').close(); await p.open();
  t('開き直しても残っている', p.$('kykTable').textContent.includes('2025年4月|5.2|3.1|59.6|') && ctl('2025-04').a.value === '5.2' && ctl('2025-04').c.value === 'form' && ctl('2025-04').del.disabled === false);
  ctl('2025-04').del.fire('click');
  t('消すと、その月は「無い」に戻る', !('2025-04' in JSON.parse(p.store.stf_kyoka_hand_v1)) && p.$('kykTable').textContent.includes('2025年4月|—'));
  p = boot({ role: 'field' }); p.store.stf_kyoka_hand_v1 = '{"2025-04":{"den":5.2,"num":3.1,"src":"form"}}'; await p.open();
  t('現場の端末では欄を出さず、控えも使わない', find(p.$('kykHand'), 'input').length === 0 && p.$('kykTable').textContent.includes('2025年4月|—') && !p.writes.length);

  console.log('— 読めない時 —');
  p = boot({ login: false }); await p.open();
  t('ログインしていない時は読まずに理由を出す', p.calls.length === 0 && p.states.pop().startsWith('err|理由:login'));
  for (const [code, why] of [['42501', 'denied'], ['PGRST202', 'old'], ['XX000', 'err']]) {
    p = boot({ answer: { error: { code, message: 'x' } } }); await p.open();
    t('断り ' + code + ' は「' + why + '」・表も控えも作らない', p.states.pop() === 'err|理由:' + why + '|' && p.$('kykBody').hidden && p.$('kykPrint').disabled && !p.writes.length && !p.removed.length);
  }
  p = boot({ answer: { data: { ok: true } } }); await p.open();
  t('答えの形が違う時は記録に残して理由を出す', p.states.pop() === 'err|理由:err|' && p.notes.join() === 'shape' && !p.writes.length);
  let late; p = boot({ answer: () => new Promise((r) => { late = r; }) }); await p.open();
  p.$('kyokaDlg').close(); late({ data: DATA }); await flush();
  t('閉じた後に届いた答えは捨てる', p.$('kykTable').textContent === '' && !p.writes.length);

  console.log('— 紙 —');
  p = boot(); await p.open(); p.$('kykPrint').fire('click'); await flush();
  t('題・年度・事業所の名前・印刷日・様式でない事が出る', p.printed() === 1 && ['サービス提供体制強化加算（通所介護）介護福祉士の割合の根拠', '令和7年度（2025年4月〜2026年2月）', '見本の事業所　印刷日：2026年3月20日', '2026年2月|0.9|0.5|55.5|2|1|1|', 'この紙は様式ではありません'].every((s) => p.paper().includes(s)), p.paper());
  t('紙に氏名も職員の番号も出ない', !/見本 甲|架空 乙|試験 丙|S000/.test(p.paper()));
  p.win.fire('afterprint');
  t('印刷の後は紙が空になり、印が外れる', p.$('kyoka-print').textContent === '' && !p.body.cls.size);
  p.$('kykPrint').fire('click'); await flush();
  t('刷り終えた後にもう一度刷れる', p.printed() === 2);
  p = boot({ printFail: true }); await p.open(); p.$('kykPrint').fire('click'); await flush(); p.$('kykPrint').fire('click'); await flush();
  t('印刷に失敗しても、知らせて、次も押せる', p.printed() === 2 && p.states.pop().includes('印刷を開けませんでした') && p.$('kyoka-print').textContent === '' && !p.body.cls.size);
  p = boot({ fac: false }); await p.open(); p.$('kykPrint').fire('click'); await new Promise((r) => setTimeout(r, 20)); await flush();
  t('施設情報が読めない時は刷らずに知らせる', p.printed() === 0 && p.states.pop().includes('施設情報が読めません'));

  console.log('— 通所の無い施設・部品が無い時 —');
  t('通所の事業所がある時・確かめる関数が無い時は区画を出し、無い施設では隠す', boot().$('kyokaBox').hidden === false && boot({ hasDay: false }).$('kyokaBox').hidden === true);
  p = boot({ noCalc: true }); await p.open(); p.$('kykThis').fire('change');
  t('数え方の部品が無い時は理由を出し、年度を押しても落ちない', p.states.pop() === 'err|理由:part|' && !p.calls.length);

  console.log('\n合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗');
  process.exit(fail ? 1 : 0);
})();
