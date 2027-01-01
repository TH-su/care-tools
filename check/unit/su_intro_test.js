/* 見出しの下の初回の案内の帯（su-intro.js・2026-11-02 本人の決定「この文言で作る」）の試験。架空の画面だけを使う。
   守りたいこと:
     A 画面ごとの文言が本人の決定と一字一句同じ（左右比較は2行だけ・第6段の4画面は仮置きの文とリンク）
     B 見出しの入れ物（body 直下の .hdr）の直後に入れる・×（案内を閉じる）で閉じて印を残す
     C 枠（iframe）の中では出さない・閉じた印がある端末では出さない・知らない画面では何もしない
     D localStorage が投げても例外を外に出さず、帯は出す
     E 印刷で消える CSS がある・CSS を外から読む（<style> を差し込まない）・文字の入れ方・公開のホワイトリスト
     F 15画面が同じ版の su-intro.js を読み込んでいる
   実行: node check/unit/su_intro_test.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const { ovFile } = require('./ov-view');   // 全支援俯瞰は訪問の盤面も持つので、盤面ごとに組み直して読む（2026-12-05）
const ovRd_ = (f, rd) => /^((visit|support)-overview|overview-compare)\.html$/.test(f) ? ovFile(ROOT, f) : rd(f);   // 左右比較も全支援俯瞰の「左右比較」へ統合した（2026-12-06）
const read = (f) => ovRd_(f, g => fs.readFileSync(path.join(ROOT, g), 'utf8'));
const SRC = read('su-intro.js');
const CSS = read('su-intro.css');
const GI = read('.gitignore');
let ok = 0, ng = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(label, cond, info) { if (cond) { ok++; say('  ✓ ' + label); } else { ng++; say('  ✗ ' + label + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
const code = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');

const HELP = '困った時：右上の丸（三本線）の中の「不具合を報告」から知らせてください。';
const HELP6 = '困った時：「使い方」のこの画面の説明（別のタブで開きます）を見るか、右上の丸（三本線）の中の「不具合を報告」から知らせてください。';
const EXPECT = {
  'daycare-roster': ['この画面でできること：デイの利用日と時間を、帳票（利用表・利用者一覧・全員リスト・薬用・週間名簿）で見て印刷します。', 'はじめに：上のタブで帳票を選び、「印刷」で紙にします。', HELP],
  'facesheet': ['この画面でできること：入居者お一人ずつの基本情報を1枚で見て、印刷します。', 'はじめに：「入居者を検索」に氏名・ふりがな・居室を入れて、一覧から選びます。', HELP],
  'support-overview': ['この画面でできること：施設の支援の配置を、何週か重ねて1枚に並べ、支援の薄い時間帯を見つけます。', 'はじめに：「重ね週数」を選んで「更新」を押すと集計します。', HELP],
  'visit-overview': ['この画面でできること：訪問の予定（週間計画）を、月〜日の1枚に並べて見ます。', 'はじめに：上の「施設」「外部」で、見る利用者を切り替えます。', HELP],
  'overview-compare': ['はじめに：片方を動かすと、もう片方も同じ時刻・曜日にそろいます（「連動」を外すと別々に動きます）。', HELP],
  'admission-flow': ['この画面でできること：入居のご相談から入居まで、案件ごとの進み具合と、今日やることを管理します。', 'はじめに：下の「今日」でやることを確かめ、新しいご相談は右下の「＋」で足します。くわしくは下の「使い方」へ。', HELP],
  'patch-calendar': ['この画面でできること：貼り薬の貼る場所の順番を、月のカレンダーにして印刷します。', 'はじめに：「入居者」と「開始日」を選び、年月を確かめてから「印刷」を押します。', HELP],
  'weight-record': ['この画面でできること：入居者の毎月の体重を記録し、増減のアラートと食事形態を確かめます。', 'はじめに：上の「入力」で入居者と体重を入れて「記録を保存」を押します。紙に書いて測る時は「一覧」の「🖨️ 用紙作成」で用紙を印刷します。', HELP],
  'training-plan': ['この画面でできること：デイ利用者の個別機能訓練計画書を作って直し、3か月ごとの期限を一覧で確かめて印刷します。', 'はじめに：一覧で期限を確かめ、利用者の「開く」で計画書を開きます。紙にする時は下の「印刷」へ。', HELP],
  'supplies': ['はじめに：下の「在庫」の「入出庫を記録する」で品目・入庫か出庫・数量を入れ、「記録する」を押します。', HELP],
  'resident-master': ['この画面でできること：入居者の情報の確かめと直し、帳票（食形態・ケアマネ一覧・居室一覧など）の印刷をします。', 'はじめに：検索欄に氏名・ふりがな・居室を入れて選ぶか、上のタブで帳票を選びます。', HELP],
  /* 第6段（代表者の決定 2026-11-13・文は仮置き）。「困った時」の行は使い方のその画面の節へのリンクを含む */
  'care-meeting': ['この画面でできること：サービス担当者会議の要点を入居者お一人ずつ記録して確定し、次の会議の期限を確かめて印刷します。', 'はじめに：「入居者を選ぶ」から入居者を選び、「＋ 新しい記録」で書き始めます。', HELP6],
  'staff-master': ['この画面でできること：職員の情報・資格・委員会を管理し、一覧とダッシュボードで確かめます。', 'はじめに：上の「一覧」で職員を選んで直し、新しい方は「＋ 新規」で足します。', HELP6],
  'ats': ['この画面でできること：応募から入職までの選考の進み具合と、面接の予定を管理します。', 'はじめに：「選考」のボードで応募者を確かめ、新しい応募は「＋ 応募者を足す」で足します。', HELP6],
  'equip-log': ['この画面でできること：設備・備品と、その購入・修理・清掃・点検・交換の記録を残し、次の予定の期限を確かめます。', 'はじめに：「設備」の「＋ 設備を足す」で設備を登録し、修理や点検をしたら「＋ 記録を足す」で残します。', HELP6],
  /* 勤怠管理（2026-11-18 新設）。打刻の画面（kintai-clock）はタブレットの1画面なので帯を出さない */
  'kintai': ['この画面でできること：打刻とシフトを突き合わせて確かめ、打刻の直し・早出や残業の承認・月の締め・給与計算への書き出しをします。', 'はじめに：開いた月のシフトは自動で取り込みます。「月の一覧」で黄色（要確認）と赤（打刻の漏れ）の日を押して直します。', HELP6],
};
const LINKED = ['care-meeting', 'staff-master', 'ats', 'equip-log', 'kintai'];

/* 偽物の DOM で su-intro.js を読み込む。CSS の link は読み込み成功（onload）として扱う */
function load(opt) {
  opt = opt || {};
  const store = new Map(Object.entries(opt.storage || {}));
  const winListeners = {};
  let docReady = null;
  function mkEl(tag) {
    return {
      tag, children: [], attrs: {}, className: '', textContent: '', style: {}, parentNode: null, listeners: {},
      setAttribute(k, v) { this.attrs[k] = String(v); },
      appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
      insertBefore(c, ref) { const i = ref ? this.children.indexOf(ref) : -1; if (i < 0) this.children.push(c); else this.children.splice(i, 0, c); c.parentNode = this; return c; },
      removeChild(c) { this.children = this.children.filter((x) => x !== c); c.parentNode = null; return c; },
      addEventListener(k, fn) { (this.listeners[k] = this.listeners[k] || []).push(fn); },
      get nextSibling() { if (!this.parentNode) return null; const s = this.parentNode.children; return s[s.indexOf(this) + 1] || null; },
    };
  }
  const body = mkEl('body');
  const hdr = mkEl('header'); hdr.className = 'hdr';
  const after = mkEl('main');
  const anchor = mkEl('div'); anchor.attrs['data-su-intro-after'] = '';
  if (opt.anchor && opt.withHdr) body.children = [hdr, anchor, after];
  else if (opt.anchor) body.children = [mkEl('div'), anchor, after];
  else if (opt.noHdr) body.children = [after]; else body.children = [hdr, after];
  body.children.forEach((c) => { c.parentNode = body; });
  const head = mkEl('head');
  head.appendChild = function (c) { this.children.push(c); c.parentNode = this; if (!opt.cssNever) setImmediate(() => { if (c.onload) c.onload(); }); return c; };
  const timers = [];
  const ls = {
    getItem(k) { if (opt.lsThrows) throw new Error('SecurityError'); return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { if (opt.lsThrows) throw new Error('QuotaExceededError'); store.set(k, String(v)); },
  };
  const win = {
    addEventListener(k, fn) { (winListeners[k] = winListeners[k] || []).push(fn); },
  };
  win.self = win;
  win.top = opt.inFrame ? {} : win;
  if (opt.topThrows) Object.defineProperty(win, 'top', { get() { throw new Error('cross-origin'); } });
  Object.defineProperty(win, 'localStorage', { get() { if (opt.lsGetterThrows) throw new Error('SecurityError'); return ls; } });
  const doc = {
    body, head, readyState: opt.loading ? 'loading' : 'complete',
    documentElement: { getAttribute(k) { return k === 'data-ov-mode' && opt.ovMode ? opt.ovMode : null; } },   // 全支援俯瞰の「訪問だけ」の印（2026-12-05）
    createElement: mkEl,
    querySelector(sel) { if (sel === '[data-su-intro-after]') return body.children.find((c) => 'data-su-intro-after' in c.attrs) || null; if (sel !== 'body > .hdr') throw new Error('予定外のセレクタ: ' + sel); return body.children.find((c) => c.className === 'hdr') || null; },
    addEventListener(k, fn) { if (k === 'DOMContentLoaded') docReady = fn; },
  };
  const ctx = {
    window: win, document: doc, location: { pathname: opt.path || '/resident-master.html' },
    setTimeout(fn, ms) { timers.push(fn); return timers.length; },
    String, Object, Array, Error, RegExp,
  };
  let thrown = null;
  try { vm.runInNewContext(SRC, ctx, { filename: 'su-intro.js' }); } catch (e) { thrown = e; }
  return {
    thrown, body, hdr, anchor, head, store, winListeners, timers,
    ready() { if (docReady) { doc.readyState = 'interactive'; docReady(); } },
    band() { return body.children.find((c) => c.className === 'sui-band') || null; },
  };
}
const tick = () => new Promise((r) => setImmediate(r));
function texts(band) { return band.children[0].children.map((p) => (p.children.length ? p.children.map((c) => c.textContent).join('') : p.textContent)); }
function closeBtn(band) { return band.children[1]; }

(async () => {
  say('— A0 見出しの入れ物が body 直下に無い画面は、印 data-su-intro-after の後ろに置く（便9） —');
  { const r = load({ path: '/care-tools/resident-master.html', anchor: true }); await tick();
    const b = r.band(); t('印の要素の直後に帯を置く', !!b && r.body.children.indexOf(b) === r.body.children.indexOf(r.anchor) + 1, r.body.children.map((c) => c.className || c.tag)); }
  { const html = read('weight-record.html'); t('体重管理は body 直下の .hdr が無く、見出しの箱（topbar）に印がある', /<div class="topbar" data-su-intro-after>/.test(html)); }
  { const html = read('training-plan.html'); t('個別機能訓練計画書は現場端末の止めの画面で帯を出さない', /body\.blocked \.sui-band\{display:none\}/.test(html)); }
  { const r = load({ path: '/care-tools/resident-master.html', anchor: true, withHdr: true }); await tick();
    const b = r.band(); t('見出しの入れ物と印の両方がある時は印の後ろに置く（消耗品管理の「この画面でできること」の下）', !!b && r.body.children.indexOf(b) === r.body.children.indexOf(r.anchor) + 1); }
  { const html = read('supplies.html'); t('消耗品管理は「この画面でできること」の行に印がある', /<p class="purpose noprint" data-su-intro-after>/.test(html)); }
  { const r = load({ path: '/care-tools/resident-master.html', noHdr: true }); await tick();
    t('見出しも印も無い画面には置かない', !r.band() && !r.thrown); }
  say('— A 15画面の文言が一字一句同じ —');
  for (const id of Object.keys(EXPECT)) {
    const r = load({ path: '/care-tools/' + id + '.html' });
    await tick();
    const b = r.band();
    t(id + ': 帯が出る', !!b);
    if (b) t(id + ': 文言（' + EXPECT[id].length + '行）が一致', JSON.stringify(texts(b)) === JSON.stringify(EXPECT[id]), texts(b));
    t(id + ': 例外を外に出さない', !r.thrown);
  }
  say('— A2 第6段の4画面の「困った時」は使い方のその画面の節へのリンク（別のタブ）—');
  for (const id of LINKED) {
    const r = load({ path: '/care-tools/' + id + '.html' }); await tick();
    const b = r.band(); const ln = b && b.children[0].children[2];
    const a = ln && ln.children.find((c) => c.tag === 'a');
    t(id + ': リンクは a・行き先 help.html?sec=' + id, !!a && a.href === 'help.html?sec=' + id, a && a.href);
    t(id + ': 別のタブ（target=_blank・rel=noopener）', !!a && a.target === '_blank' && a.rel === 'noopener');
    t(id + ': 行き先の節が help-sec.js の表にある', new RegExp("'" + id + "': 'h-").test(read('help-sec.js')));
  }
  { const r = load({ path: '/care-tools/facesheet.html' }); await tick();
    t('今の11画面の行はリンクを持たない（文字だけ）', r.band().children[0].children.every((p) => p.children.length === 0)); }
  for (const [f, g] of [['care-meeting.html', 'cm-gate'], ['ats.html', 'a-gate'], ['equip-log.html', 'e-gate'], ['kintai.html', 'g-gate']]) {
    t(f + ': 止めの案内を出している間は帯を出さない', new RegExp('body:has\\(#' + g + ':not\\(\\[hidden\\]\\)\\) \\.sui-band\\{display:none\\}').test(read(f)));
  }
  t('左右比較は「この画面でできること」の行が無い', !EXPECT['overview-compare'].some((l) => l.indexOf('この画面でできること') === 0));

  say('— B 置き場所と閉じる —');
  {
    const r = load({ path: '/resident-master.html' });
    await tick();
    const b = r.band();
    t('見出しの入れ物の直後に入る', r.body.children[0] === r.hdr && r.body.children[1] === b);
    t('CSS の link を su-intro.css?v=2026-12-04 で読む', r.head.children.some((c) => c.rel === 'stylesheet' && c.href === 'su-intro.css?v=2026-12-04'));
    const x = closeBtn(b);
    t('×は button・aria-label「案内を閉じる」', x.tag === 'button' && x.attrs['aria-label'] === '案内を閉じる' && x.type === 'button');
    t('帯は印刷に出さない印を持たない（data-k が無い）', !('data-k' in b.attrs));
    t('印刷の前に帯を隠す守りがある', (r.winListeners.beforeprint || []).length === 1);
    r.winListeners.beforeprint[0]();
    t('印刷の前に display:none', b.style.display === 'none');
    r.winListeners.afterprint[0]();
    t('印刷の後に戻す', b.style.display === '');
    x.listeners.click[0]();
    t('×で帯が消える', !r.band());
    t('×で su_intro_closed_resident-master に \'1\' だけ残す', r.store.get('su_intro_closed_resident-master') === '1' && r.store.size === 1);
  }
  {
    const r = load({ path: '/facesheet.html', loading: true });
    await tick();
    t('読み込み中の時は DOMContentLoaded まで待つ', !r.band());
    r.ready(); await tick();
    t('DOMContentLoaded の後に出る', !!r.band());
  }
  {
    const r = load({ path: '/facesheet.html' });
    await tick();
    r.timers.forEach((fn) => fn());
    t('CSS の到着と時間切れの両方が来ても帯は1つだけ', r.body.children.filter((c) => c.className === 'sui-band').length === 1);
  }
  {
    const r = load({ path: '/facesheet.html', cssNever: true });
    t('CSS が届く前は出さない', !r.band());
    r.timers.forEach((fn) => fn());
    t('CSS が届かない時も時間切れで帯は出る', !!r.band());
  }
  {
    const r = load({ path: '/facesheet.html', noHdr: true });
    await tick(); r.timers.forEach((fn) => fn());
    t('見出しの入れ物が無い時は何もしない・例外なし', !r.band() && !r.thrown && r.body.children.length === 1);
  }

  say('— B2 全支援俯瞰の「訪問だけ」（?view=visit・頭の印 data-ov-mode="visit"）は訪問 週間俯瞰の文と閉じた印を使う（2026-12-05 統合） —');
  {
    const r = load({ path: '/care-tools/support-overview.html', ovMode: 'visit' }); await tick();
    const b = r.band();
    t('訪問の盤面では訪問 週間俯瞰の文を一字一句そのまま出す', !!b && JSON.stringify(texts(b)) === JSON.stringify(EXPECT['visit-overview']), b && texts(b));
    closeBtn(b).listeners.click.forEach((fn) => fn());
    t('閉じた印は統合の前と同じ su_intro_closed_visit-overview', r.store.get('su_intro_closed_visit-overview') === '1' && !r.store.has('su_intro_closed_support-overview'), [...r.store.keys()]);
  }
  {
    const r = load({ path: '/care-tools/support-overview.html' }); await tick();
    const b = r.band();
    t('印が無い時（全支援の盤面）は今までどおり全支援の文', !!b && JSON.stringify(texts(b)) === JSON.stringify(EXPECT['support-overview']), b && texts(b));
  }
  {
    const r = load({ path: '/care-tools/support-overview.html', ovMode: 'visit', storage: { 'su_intro_closed_visit-overview': '1' } }); await tick();
    t('統合の前に訪問 週間俯瞰で閉じた端末では、訪問の盤面でも出さない', !r.band() && !r.thrown);
  }
  {
    const r = load({ path: '/care-tools/visit-overview.html', ovMode: 'visit' }); await tick();
    t('ほかの画面の名前には印を当てない（訪問の印は全支援俯瞰の時だけ読む）', !!r.band() && JSON.stringify(texts(r.band())) === JSON.stringify(EXPECT['visit-overview']));
  }

  say('— C 出さない場面 —');
  {
    const r = load({ path: '/visit-overview.html', inFrame: true });
    await tick(); r.timers.forEach((fn) => fn());
    t('枠（iframe）の中では出さない・CSS も読まない', !r.band() && r.head.children.length === 0 && !r.thrown);
  }
  {
    const r = load({ path: '/support-overview.html', topThrows: true });
    await tick(); r.timers.forEach((fn) => fn());
    t('window.top が読めない（別オリジンの枠）時も出さない', !r.band() && !r.thrown);
  }
  {
    const r = load({ path: '/daycare-roster.html', storage: { 'su_intro_closed_daycare-roster': '1' } });
    await tick(); r.timers.forEach((fn) => fn());
    t('閉じた印がある端末では出さない・CSS も読まない', !r.band() && r.head.children.length === 0);
  }
  {
    const r = load({ path: '/daycare-roster.html', storage: { 'su_intro_closed_facesheet': '1' } });
    await tick();
    t('印は画面ごと（別の画面の印では消えない）', !!r.band());
  }
  for (const p of ['/index.html', '/care-schedule.html', '/', '/resident-master.htm', '/constructor.html', '/__proto__.html']) {
    const r = load({ path: p });
    await tick(); r.timers.forEach((fn) => fn());
    t('知らない画面（' + p + '）では何もしない', !r.band() && r.head.children.length === 0 && !r.thrown);
  }

  say('— D localStorage が投げる端末 —');
  for (const k of ['lsThrows', 'lsGetterThrows']) {
    const r = load({ path: '/patch-calendar.html', [k]: true });
    await tick();
    const b = r.band();
    t(k + ': 例外を外に出さず帯を出す', !r.thrown && !!b);
    let threw = false;
    try { closeBtn(b).listeners.click[0](); } catch (e) { threw = true; }
    t(k + ': ×を押しても例外を出さず、今の表示は閉じる', !threw && !r.band());
  }

  say('— E 部品の作り —');
  const C = code(SRC);
  t('innerHTML を使っていない（コメントにも書かない）', SRC.indexOf('innerHTML') < 0 && SRC.indexOf('insertAdjacentHTML') < 0 && SRC.indexOf('outerHTML') < 0);
  t('<style> を差し込まない', !/createElement\(\s*['"]style['"]\s*\)/.test(C));
  t('console を使わない', !/console\./.test(C));
  t('通信しない（fetch・XMLHttpRequest・sendBeacon が無い）', !/fetch\(|XMLHttpRequest|sendBeacon/.test(C));
  t('localStorage に書くのは su_intro_closed_ の印だけ', (C.match(/setItem\(/g) || []).length === 1 && /var KEY = 'su_intro_closed_' \+ ID;/.test(C) && /setItem\(KEY, '1'\)/.test(C));
  t('全体を try で包む（例外を外に出さない）', /^\(function \(\) \{\n  'use strict';\n  try \{\n/m.test(SRC) && /\} catch \(e\) \{ \/\* 例外を外に出さない \*\/ \}\n\}\)\(\);\n$/.test(SRC));
  t('印刷で帯を消す CSS がある', /@media print\{\.sui-band\{display:none!important\}\}/.test(CSS));
  t('帯は flex の並びで潰れない（flex:0 0 auto）', /\.sui-band\{flex:0 0 auto;/.test(CSS));
  t('×は 44px 以上', /\.sui-x\{[^}]*min-width:44px;min-height:44px;/.test(CSS));
  t('文字は折り返す（overflow-wrap:anywhere）', /overflow-wrap:anywhere/.test(CSS));
  t('公開のホワイトリストに su-intro.js・su-intro.css がある', /^!\/su-intro\.js$/m.test(GI) && /^!\/su-intro\.css$/m.test(GI));
  /* 色のコントラスト（地と文字・×の地と文字）が 7:1 以上 */
  function lum(h) { const c = [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
  function ratio(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  const band = /\.sui-band\{[^}]*background:(#[0-9a-f]{6});color:(#[0-9a-f]{6});/.exec(CSS) || [];
  const xb = /\.sui-x\{[^}]*background:(#[0-9a-f]{6});color:(#[0-9a-f]{6});/.exec(CSS) || [];
  const xh = /\.sui-x:hover\{background:(#[0-9a-f]{6})\}/.exec(CSS) || [];
  t('帯の文字のコントラスト 7:1 以上', band[1] && ratio(band[1], band[2]) >= 7, band[1] && ratio(band[1], band[2]).toFixed(2));
  t('×の文字のコントラスト 7:1 以上（ふだん・押す前）', xb[1] && ratio(xb[1], xb[2]) >= 7 && xh[1] && ratio(xh[1], xb[2]) >= 7);
  t('リンクは帯の文字と同じ色（color:inherit）に下線', /\.sui-a\{color:inherit;[^}]*text-decoration:underline/.test(CSS));

  say('— F 15画面が読み込んでいる —');
  for (const id of Object.keys(EXPECT)) {
    const html = read(id + '.html');
    const tags = html.match(/<script src="su-intro\.js\?v=[^"]+"><\/script>/g) || [];
    t(id + '.html: su-intro.js?v=2027-01-01 を1回だけ読む', tags.length === 1 && tags[0] === '<script src="su-intro.js?v=2027-01-01"></script>', tags);
    t(id + '.html: 見出しの入れ物（.hdr）が1つあるか、置き場の印 data-su-intro-after が1つある', (html.match(/<(?:header|div) class="hdr(?: noprint| su-shell-hdr)?">/g) || []).length === 1 || (html.match(/ data-su-intro-after[ >]/g) || []).length === 1);
    t(id + '.html: 置き場の印は多くても1つ', (html.match(/ data-su-intro-after[ >]/g) || []).length <= 1);
  }
  const all = fs.readdirSync(ROOT).filter((f) => f.endsWith('.html') && /su-intro\.js/.test(read(f)));
  t('su-intro.js を読む画面は16画面だけ（勤怠管理 2026-11-18 で1画面増）', all.length === 16 && all.every((f) => EXPECT[f.replace(/\.html$/, '')]), all);

  say('\n' + (ng ? '✗' : '✓') + ' su_intro: 成功 ' + ok + '／失敗 ' + ng);
  process.exit(ng ? 1 : 0);
})();
