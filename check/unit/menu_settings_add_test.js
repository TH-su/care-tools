/* メニューの設定（menu-settings.html・menu-settings.js）の「タイルを足す」の試験（2026-12-06 本人指示・共通 DB 0167）
   実行: node check/unit/menu_settings_add_test.js
   守ること:
     1 データベースが受け付ける印（addOk）がある時だけ「タイルを足す」を出し、保存に add を書く（無い時も [] を書く＝消せる）
     2 印の無い（0167 の前の）データベースでは欄を出さず、add を書かない（今までどおり保存できる）
     3 足す: 名前・絵文字・リンク先・説明・区分・現場に出さないを入れて「足す」→ 選んだ区分の末尾に出て、保存すると add に1件
     4 リンク先の確かめ: javascript: など・最初からあるボタンと同じ・同じリンク先の2つ目は足さない（文で知らせる）
     5 直す・消す: 名前とリンク先を直すと非表示の印も付いていく。消すと add から消える。区分の移動は sec に出る
     6 引き継ぐ印: 同じファイル名の最初からあるボタンが現場に出ないなら、足したタイルも現場のチェックを外せない形で出る
     7 画面の決まり: 欄は index.html の中でなく画面にある。値は textContent・innerHTML を使わない
     8 すぐ保存: 足す・直す・消すを押したらすぐ保存する。ほかの保存していない変更も一緒に保存したと書く。
       保存できなかった時はタイルを画面に残し、「保存する」で送り直せる（2026-12-07 本人指示）
   画面のコードは書き換えず、そのまま読み込んで小さな DOM と偽のログイン・データベースで動かす（通信しない・架空の設定だけ）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const PAGE = read('menu-settings.html');
const JS = read('menu-settings.js');
const MENU_SRC = read('su-menu.js');
const BALL_SRC = read('su-itomari.js');
const INDEX = read('index.html');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + '  → ' + JSON.stringify(info)); }
}

/* ── 小さな DOM（この画面に要る分だけ）── */
function makeEl(tag, ns) {
  const e = {
    tagName: ns ? tag : String(tag).toUpperCase(), attrs: {}, children: [], parentNode: null, _text: '', listeners: {},
    hidden: false, disabled: false, checked: false, value: '', type: '', className: '',
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
    appendChild(c) { if (c.isFrag) { c.children.slice().forEach(x => this.appendChild(x)); c.children = []; return c; } c.parentNode = this; this.children.push(c); return c; },
    replaceChildren(...cs) { this.children = []; cs.forEach(c => this.appendChild(c)); },
    get textContent() { return this._text + this.children.map(c => c.textContent || '').join(''); },
    set textContent(v) { this._text = String(v); this.children = []; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    fire(ev) { (this.listeners[ev] || []).forEach(fn => fn({ target: this, key: '', preventDefault() {} })); },
    click() { if (!this.disabled) this.fire('click'); },
    focus() {}, select() {}, scrollIntoView() {},
    walk(fn) { for (const c of this.children) { if (c && c.tagName) { fn(c); c.walk(fn); } } },
    querySelectorAll(sel) { const out = []; if (sel === 'button[data-focus]') this.walk(c => { if (c.tagName === 'BUTTON' && 'data-focus' in c.attrs) out.push(c); }); return out; },
    querySelector() { return null; }
  };
  return e;
}
const DEF_JSON = INDEX.slice(INDEX.indexOf('>', INDEX.indexOf('id="menuDef"')) + 1, INDEX.indexOf('</script>', INDEX.indexOf('id="menuDef"')));

/* 画面を動かす。db: {config, accepts(cfg)→{ok,error}}。itomari=false で毬の部品を読まない */
function run(opt) {
  opt = opt || {};
  const ids = {};
  ['msg', 'v-loading', 'v-gate', 'v-admin', 'gate-why', 'secs', 'state', 'b-save', 'b-undo', 'b-reset', 'add-card', 'add-form', 'add-h'].forEach(id => { ids[id] = makeEl(id === 'secs' ? 'div' : 'section'); ids[id].id = id; });
  ['b-save', 'b-undo', 'b-reset'].forEach(id => { ids[id].tagName = 'BUTTON'; });
  const radios = ['fuji', 'asanoha'].map(v => { const r = makeEl('input'); r.type = 'radio'; r.value = v; r.name = 'ball'; return r; });
  const pvs = ['fuji', 'asanoha'].map(v => { const s = makeEl('span'); s.setAttribute('data-ball', v); return s; });
  const db = { config: opt.config === undefined ? null : opt.config, puts: [], updatedAt: 't0' };
  const confirms = [];
  const winL = {};
  const box = {
    JSON, Array, String, Object, Error, Math, Number, Promise, setTimeout, isFinite, parseInt, Date,
    document: {
      readyState: 'complete',
      getElementById: id => ids[id] || null,
      createElement: tag => makeEl(tag),
      createElementNS: (ns, tag) => makeEl(tag, ns),
      createTextNode: s => ({ textContent: String(s) }),
      createDocumentFragment: () => { const f = makeEl('frag'); f.isFrag = true; return f; },
      querySelectorAll: sel => (sel === '#ball-card input[name="ball"]' ? radios : sel === '#ball-card .ms-ball-pv' ? pvs : []),
      getElementsByTagName: () => []
    },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 },
    fetch: async () => ({ ok: true, status: 200, text: async () => INDEX }),
    DOMParser: function () { this.parseFromString = () => ({ getElementById: id => (id === 'menuDef' ? { textContent: DEF_JSON } : null) }); },
    confirm: m => { confirms.push(m); return true; },
    location: { reload() {} },
    addEventListener(ev, fn) { (winL[ev] = winL[ev] || []).push(fn); }, removeEventListener() {},
    SUAuth: {
      STATUS: { OK: 'ok', MFA_VERIFY: 'mfa', MFA_ENROLL: 'enroll', SIGNED_OUT: 'out', ERROR: 'error' },
      check: async () => ({ status: 'ok', role: 'admin' }),
      client: () => ({ rpc: async (name, args) => {
        if (name === 'menu_get') return { data: Object.assign({ ok: true, role: 'admin', config: db.config, updatedAt: db.updatedAt }, opt.addOk === false ? {} : { name: '架空 管理', addOk: true }) };
        if (name === 'menu_put') {
          if (opt.hold) await opt.hold();
          const cfg = args.p_config == null ? null : JSON.parse(JSON.stringify(args.p_config));
          db.puts.push(cfg);
          const r = opt.accepts ? opt.accepts(cfg) : { ok: true };
          if (!r.ok) return { data: { ok: false, error: r.error } };
          db.config = cfg; db.updatedAt = 't' + db.puts.length;
          return { data: { ok: true, updatedAt: db.updatedAt } };
        }
        return { error: { code: 'PGRST202', message: name } };
      } })
    }
  };
  box.window = box;
  vm.createContext(box);
  vm.runInContext(MENU_SRC, box);
  if (opt.itomari !== false) vm.runInContext(BALL_SRC, box);
  vm.runInContext(JS, box);
  const tick = () => new Promise(r => setImmediate(r));
  const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };
  const pick = v => { const r = radios.find(x => x.value === v); radios.forEach(x => { x.checked = x === r; }); r.fire('change'); };
  const firstCheckbox = () => { let c = null; ids.secs.walk(x => { if (!c && x.tagName === 'INPUT' && x.type === 'checkbox' && !x.disabled) c = x; }); return c; };
  return { ids, radios, pvs, db, confirms, settle, pick, firstCheckbox, box, winL };
}


function inputs(p) {
  const out = [];
  p.ids['add-form'].walk(x => { if (x.tagName === 'INPUT' || x.tagName === 'SELECT') out.push(x); });
  return out;   // [名前, 絵文字, リンク先, 説明, 区分, 現場に出さない]
}
function addBtn(p) { let b = null; p.ids['add-form'].walk(x => { if (!b && x.tagName === 'BUTTON' && /^(足す|直す)$/.test(x.textContent)) b = x; }); return b; }
function errText(p) { let s = ''; p.ids['add-form'].walk(x => { if (/ms-err/.test(x.className)) s = x.textContent; }); return s; }
function fill(p, v) {
  const f = inputs(p);
  f[0].value = v.nm || ''; f[1].value = v.ic || ''; f[2].value = v.href || ''; f[3].value = v.note || '';
  if (v.sec) f[4].value = v.sec; else f[4].value = f[4].children[0].value;
  f[5].checked = !!v.officeOnly;
}
function rowOf(p, nm) {
  let li = null;
  p.ids.secs.walk(x => { if (!li && x.tagName === 'LI' && x.textContent.indexOf(nm) >= 0) li = x; });
  return li;
}
function btnIn(el, text) { let b = null; el.walk(x => { if (!b && x.tagName === 'BUTTON' && x.textContent === text) b = x; }); return b; }
function boxesIn(el) { const o = []; el.walk(x => { if (x.tagName === 'INPUT' && x.type === 'checkbox') o.push(x); }); return o; }

(async function main() {
  console.log('\n— 1・2. 印がある時だけ欄を出す —');
  {
    const p = run({ config: null });
    await p.settle();
    t('1a 印がある時は「タイルを足す」の欄を出す', p.ids['add-card'].hidden === false && inputs(p).length === 6, inputs(p).length);
    t('1b 見出しは「タイルを足す」', p.ids['add-h'].textContent === 'タイルを足す');
    const cb = p.firstCheckbox(); cb.checked = false; cb.fire('change');
    p.ids['b-save'].click(); await p.settle();
    t('1c 足したタイルが無くても保存に add: [] を書く', p.db.puts.length === 1 && Array.isArray(p.db.puts[0].add) && p.db.puts[0].add.length === 0, p.db.puts[0]);
  }
  {
    const p = run({ config: null, addOk: false });
    await p.settle();
    t('2a 印の無いデータベースでは欄を出さない', p.ids['add-card'].hidden === true);
    const cb = p.firstCheckbox(); cb.checked = false; cb.fire('change');
    p.ids['b-save'].click(); await p.settle();
    t('2b 印の無いデータベースでは add を書かない（今までどおり保存できる）', p.db.puts.length === 1 && !('add' in p.db.puts[0]), p.db.puts[0]);
  }

  console.log('\n— 3・4. 足す・リンク先の確かめ —');
  {
    const p = run({ config: null });
    await p.settle();
    fill(p, { nm: '架空の外部', ic: '🔗', href: 'https://example.com/x', note: '架空の説明', sec: 'sec-resident' });
    addBtn(p).click(); await p.settle();
    t('3a 足すと選んだ区分の末尾に出て、「足したタイル」の札が付く', !!rowOf(p, '架空の外部') && /足したタイル/.test(rowOf(p, '架空の外部').textContent));
    // 2026-12-07 本人指示: 「足す」だけで止まり各端末に出なかったので、足すを押したらすぐ保存する（前は「保存するが押せる」を確かめていた）
    t('3b 足すを押すとすぐ保存し、保存していない変更は残らない', p.db.puts.length === 1 && /タイル「架空の外部」を足して保存しました/.test(p.ids.msg.textContent) && p.ids['b-save'].disabled, [p.db.puts.length, p.ids.msg.textContent]);
    const a = p.db.puts[0] && p.db.puts[0].add;
    t('3c 保存すると add に1件（区分・名前・絵文字・説明・リンク先）', a && a.length === 1 && a[0].href === 'https://example.com/x' && a[0].sec === 'sec-resident' && a[0].nm === '架空の外部' && a[0].ic === '🔗' && a[0].note === '架空の説明' && !('officeOnly' in a[0]), a);
    t('3d 並びにも足したタイルが入る', p.db.puts[0].order['sec-resident'].slice(-1)[0] === 'https://example.com/x', p.db.puts[0].order['sec-resident']);
    const bad = [['javascript:alert(1)', /リンク先は/], ['//example.com/x', /リンク先は/], ['http://example.com/', /リンク先は/], ['weight-record.html', /最初からあるボタンと同じ/], ['https://example.com/x', /同じリンク先/]];
    let bi = 0;
    for (const [href, re] of bad) {
      const nm = '架空の断り' + (++bi);   // 1件ごとに別の名前で、その行が増えていないことを見る（反証レビュー 2026-12-06）
      fill(p, { nm, href });
      addBtn(p).click(); await p.settle();
      t('4 足さない: ' + href, re.test(errText(p)) && !rowOf(p, nm), errText(p));
    }
    fill(p, { nm: '', href: 'a.html' }); addBtn(p).click(); await p.settle();
    t('4f 名前が空なら足さない', /名前を入れて/.test(errText(p)));
    fill(p, { nm: 'あ'.repeat(21), href: 'a.html' }); addBtn(p).click(); await p.settle();
    t('4g 名前が21字なら足さない', /20字まで/.test(errText(p)));
    t('4h 足さなかった後も保存していない変更は無い', p.ids['b-save'].disabled);
  }

  console.log('\n— 5. 直す・消す・移す —');
  {
    const p = run({ config: { ver: 1, add: [{ href: 'my-page.html', nm: '架空の画面', sec: 'sec-staff' }], hide: { field: ['my-page.html'] } } });
    await p.settle();
    const li = rowOf(p, '架空の画面');
    t('5a 保存済みの足したタイルを読んで出す（直す・消すのボタン付き）', !!li && !!btnIn(li, '直す') && !!btnIn(li, '消す'));
    btnIn(li, '直す').click(); await p.settle();
    t('5b 直すと欄の見出しが「足したタイルを直す」で今の値が入る', p.ids['add-h'].textContent === '足したタイルを直す' && inputs(p)[0].value === '架空の画面' && inputs(p)[2].value === 'my-page.html');
    const f = inputs(p); f[0].value = '架空の画面2'; f[2].value = 'my-page2.html'; f[4].value = 'sec-staff';
    addBtn(p).click(); await p.settle();
    p.ids['b-save'].click(); await p.settle();
    const c = p.db.puts[0];
    t('5c 名前とリンク先を直すと（すぐ保存で）add が新しい値', c.add.length === 1 && c.add[0].href === 'my-page2.html' && c.add[0].nm === '架空の画面2', c.add);
    t('5d 非表示の印も新しいリンク先へ付いていく', c.hide.field.indexOf('my-page2.html') >= 0 && c.hide.field.indexOf('my-page.html') < 0, c.hide);
    // 移す
    const li2 = rowOf(p, '架空の画面2');
    let sel = null; li2.walk(x => { if (!sel && x.tagName === 'SELECT') sel = x; });
    sel.value = 'sec-resident'; sel.fire('change'); await p.settle();
    p.ids['b-save'].click(); await p.settle();
    t('5e 区分を移すと sec が移した先・mv は書かない', p.db.puts[1].add[0].sec === 'sec-resident' && !(p.db.puts[1].mv && p.db.puts[1].mv['my-page2.html']), p.db.puts[1]);
    // 消す
    btnIn(rowOf(p, '架空の画面2'), '消す').click(); await p.settle();
    t('5f 消すと一覧から消える（確かめの窓を出す）', !rowOf(p, '架空の画面2') && p.confirms.some(m => /足したタイル「架空の画面2」を消しますか/.test(m)));
    p.ids['b-save'].click(); await p.settle();
    t('5g 消すと（すぐ保存で）add: [] で、非表示の印も残らない', p.db.puts[2].add.length === 0 && p.db.puts[2].hide.field.indexOf('my-page2.html') < 0, p.db.puts[2]);
  }

  console.log('\n— 5h. 入れかけた文字を消さない（反証レビュー 2026-12-06）—');
  {
    const p = run({ config: null });
    await p.settle();
    const leaving = () => { let blocked = false; (p.winL.beforeunload || []).forEach(fn => fn({ preventDefault() { blocked = true; }, set returnValue(v) {} })); return blocked; };
    t('5h-0 前提: 何も入れていない時は離れる確かめを出さない', !leaving());
    fill(p, { nm: '架空の入れかけ', href: 'https://example.com/draft', note: '架空のメモ', sec: 'sec-resident', officeOnly: true });
    inputs(p).forEach(x => x.fire(x.tagName === 'SELECT' || x.type === 'checkbox' ? 'change' : 'input'));
    let dn = null; p.ids.secs.walk(x => { if (!dn && x.tagName === 'BUTTON' && x.textContent === '↓' && !x.disabled) dn = x; });
    dn.click(); await p.settle();
    const f = inputs(p);
    t('5h-1 一覧の ↓ を押しても欄に入れかけた文字・区分・チェックが残る', f[0].value === '架空の入れかけ' && f[2].value === 'https://example.com/draft' && f[3].value === '架空のメモ' && f[4].value === 'sec-resident' && f[5].checked === true, f.map(x => x.value));
    t('5h-2 入れかけた文字がある時は、画面を離れる前に確かめる', leaving());
    addBtn(p).click(); await p.settle();
    t('5h-3 足した後は欄が空に戻る', inputs(p)[0].value === '' && inputs(p)[2].value === '' && !!rowOf(p, '架空の入れかけ'));
    const li = rowOf(p, '架空の入れかけ');
    btnIn(li, '直す').click(); await p.settle();
    t('5h-4 直すを押すと、その足したタイルの今の値が入る（入れかけの文字は持ち込まない）', inputs(p)[0].value === '架空の入れかけ' && inputs(p)[2].value === 'https://example.com/draft');
  }

  console.log('\n— 6. 引き継ぐ印 —');
  {
    const p = run({ config: { ver: 1, add: [{ href: 'staff-master.html?x=1', nm: '架空の職員の口', sec: 'sec-resident' }, { href: 'payroll.html#a', nm: '架空の給与の口', sec: 'sec-resident' }] } });
    await p.settle();
    const b1 = boxesIn(rowOf(p, '架空の職員の口')), b2 = boxesIn(rowOf(p, '架空の給与の口'));
    t('6a 現場に出ない画面と同じファイルの足したタイルは、現場のチェックを外した形で押せない', b1[2].disabled && !b1[2].checked && !b1[0].disabled, b1.map(x => [x.checked, x.disabled]));
    t('6b 管理者だけの画面と同じファイルの足したタイルは、事務所・現場のチェックを押せない', b2[1].disabled && b2[2].disabled && !b2[0].disabled, b2.map(x => [x.checked, x.disabled]));
    t('6c 札「現場端末・現場のアカウントには出ません」「管理者にだけ出ます」', /現場端末・現場のアカウントには出ません/.test(rowOf(p, '架空の職員の口').textContent) && /管理者にだけ出ます/.test(rowOf(p, '架空の給与の口').textContent));
    p.ids['b-save'].click(); await p.settle();
    t('6d 引き継いだ印は保存に書かない（変更なしなら保存しない）', p.db.puts.length === 0);
  }
  {
    const p = run({ config: null });
    await p.settle();
    fill(p, { nm: '架空の事務', href: 'office-x.html', officeOnly: true, sec: 'sec-staff' });
    addBtn(p).click(); await p.settle();
    p.ids['b-save'].click(); await p.settle();
    t('6e 「現場端末・現場のアカウントには出さない」を付けて足すと officeOnly: true', p.db.puts[0].add[0].officeOnly === true, p.db.puts[0].add);
  }
  {
    const p = run({ config: { ver: 1, add: Array.from({ length: 30 }, (_, i) => ({ href: 'p' + i + '.html', nm: 'p' + i, sec: 'sec-staff' })) } });
    await p.settle();
    t('6f 30個あると「足す」は押せず、上限の文を出す', addBtn(p).disabled && /これ以上は足せません/.test(p.ids['add-form'].textContent));
  }

  console.log('\n— 8. 足す・直す・消すはすぐ保存する（2026-12-07 本人指示）—');
  {
    const p = run({ config: null });
    await p.settle();
    fill(p, { nm: '架空のすぐ', href: 'https://example.com/now', sec: 'sec-resident' });
    addBtn(p).click(); await p.settle();
    t('8a 足すだけで保存に1件届く（保存するを押さない）', p.db.puts.length === 1 && p.db.puts[0].add.length === 1 && p.db.puts[0].add[0].href === 'https://example.com/now', p.db.puts);
    btnIn(rowOf(p, '架空のすぐ'), '直す').click(); await p.settle();
    inputs(p)[0].value = '架空のすぐ2'; inputs(p)[4].value = 'sec-resident';
    addBtn(p).click(); await p.settle();
    t('8b 直すだけで保存に届く', p.db.puts.length === 2 && p.db.puts[1].add[0].nm === '架空のすぐ2' && /直して保存しました/.test(p.ids.msg.textContent), p.db.puts[1]);
    btnIn(rowOf(p, '架空のすぐ2'), '消す').click(); await p.settle();
    t('8c 消すだけで保存に届き add: []', p.db.puts.length === 3 && p.db.puts[2].add.length === 0 && /消して保存しました/.test(p.ids.msg.textContent), p.db.puts[2]);
    t('8d 消す前の確かめの文は「すぐに保存」と書く', p.confirms.some(m => /すぐに保存して各端末のメニューから消えます/.test(m)) && !p.confirms.some(m => /「保存する」を押すまでは、各端末のメニューは変わりません/.test(m) && /足したタイル/.test(m)), p.confirms);
    t('8e 保存した後は保存していない変更が無い', p.ids['b-save'].disabled);
  }
  {
    const p = run({ config: null });
    await p.settle();
    const cb = p.firstCheckbox(); cb.checked = false; cb.fire('change');
    fill(p, { nm: '架空の一緒', href: 'together.html', sec: 'sec-staff' });
    addBtn(p).click(); await p.settle();
    t('8f ほかに保存していない変更があれば一緒に保存し、そう書く', p.db.puts.length === 1 && /ほかの保存していない変更も一緒に保存しました/.test(p.ids.msg.textContent), p.ids.msg.textContent);
  }
  {
    let ng = true;
    const p = run({ config: null, accepts: () => (ng ? { ok: false, error: 'forbidden' } : { ok: true }) });
    await p.settle();
    fill(p, { nm: '架空の失敗', href: 'fail.html', sec: 'sec-staff' });
    addBtn(p).click(); await p.settle();
    t('8g 保存できなかった時もタイルは画面に残り、保存したとは言わない', !!rowOf(p, '架空の失敗') && !p.ids['b-save'].disabled && p.ids.msg.textContent !== '' && !/保存しました/.test(p.ids.msg.textContent), [p.ids.msg.textContent, p.ids['b-save'].disabled]);
    ng = false;
    p.ids['b-save'].click(); await p.settle();
    t('8h 「保存する」で送り直すと add に入る', p.db.puts.length === 2 && p.db.puts[1].add.length === 1 && p.db.puts[1].add[0].href === 'fail.html' && p.ids['b-save'].disabled, p.db.puts[1]);
  }
  {
    const p = run({ config: null, accepts: () => ({ ok: false, error: 'forbidden' }) });
    await p.settle();
    fill(p, { nm: '架空の未保存', href: 'unsaved.html', sec: 'sec-staff' });
    addBtn(p).click(); await p.settle();
    btnIn(rowOf(p, '架空の未保存'), '消す').click(); await p.settle();
    t('8i 保存できなかったタイルを消して保存済みと同じになったら送らず、「ほかの変更も」と言わない', p.db.puts.length === 1 && !/ほかの保存していない変更/.test(p.ids.msg.textContent) && p.ids['b-save'].disabled, [p.db.puts.length, p.ids.msg.textContent]);
  }
  {
    const p = run({ config: { ver: 1, add: [{ href: 'a1.html', nm: '架空のA', sec: 'sec-staff' }, { href: 'b1.html', nm: '架空のB', sec: 'sec-staff' }, { href: 'c1.html', nm: '架空のC', sec: 'sec-staff' }] } });
    await p.settle();
    fill(p, { nm: '架空の入れかけ2', href: 'https://example.com/half', sec: 'sec-staff' });
    inputs(p).forEach(x => x.fire(x.tagName === 'SELECT' || x.type === 'checkbox' ? 'change' : 'input'));
    btnIn(rowOf(p, '架空のB'), '消す').click(); await p.settle();
    t('8j 別のタイルを消して保存しても、新しいタイルの入れかけの文字は残る', p.db.puts.length === 1 && inputs(p)[0].value === '架空の入れかけ2' && inputs(p)[2].value === 'https://example.com/half', inputs(p).map(x => x.value));
    btnIn(rowOf(p, '架空のA'), '直す').click(); await p.settle();
    fill(p, { nm: '架空のA直しかけ', href: 'a1.html', sec: 'sec-staff' });
    inputs(p).forEach(x => x.fire(x.tagName === 'SELECT' || x.type === 'checkbox' ? 'change' : 'input'));
    t('8k 前提: 足したタイル A を直している', p.ids['add-h'].textContent === '足したタイルを直す');
    // 別の足したタイル C を消してすぐ保存しても、A の直しかけは保存しない・畳まない
    btnIn(rowOf(p, '架空のC'), '消す').click(); await p.settle();
    t('8l C を消して保存した後も A の直しかけは残り、保存には直しかけを入れない', p.db.puts.length === 2 && p.ids['add-h'].textContent === '足したタイルを直す' && inputs(p)[0].value === '架空のA直しかけ' && p.db.puts[1].add.some(a => a.href === 'a1.html' && a.nm === '架空のA'), [p.db.puts.length, inputs(p)[0].value]);
  }
  {
    let release;
    const p = run({ config: null, hold: () => new Promise(r => { release = r; }) });
    await p.settle();
    let eb = null; p.ids.secs.walk(x => { if (!eb && x.tagName === 'BUTTON' && x.textContent === '名前を変える') eb = x; });
    eb.click(); await p.settle();   // 区分の名前の欄を開いたまま足す
    fill(p, { nm: '架空の待ち', href: 'wait.html', sec: 'sec-staff' });
    addBtn(p).click(); await p.settle();
    let dec = null; p.ids.secs.walk(x => { if (!dec && x.tagName === 'BUTTON' && x.textContent === '決める') dec = x; });
    t('8m 保存の返事を待つ間、足すは押せない', !!addBtn(p) && addBtn(p).disabled, addBtn(p) && addBtn(p).disabled);
    t('8n 保存の返事を待つ間、区分の名前の欄は開いたままで「決める」は押せない', !!dec && dec.disabled, !!dec);
    p.ids['b-save'].click(); addBtn(p).click(); await p.settle();
    release(); await p.settle();
    let dec2 = null; p.ids.secs.walk(x => { if (!dec2 && x.tagName === 'BUTTON' && x.textContent === '決める') dec2 = x; });
    t('8o 返事の後は保存済みで二重に送らず、区分の名前の欄は開いたまま押せる', p.db.puts.length === 1 && p.ids['b-save'].disabled && /足して保存しました/.test(p.ids.msg.textContent) && !!dec2 && !dec2.disabled, [p.db.puts.length, p.ids.msg.textContent, !!dec2]);
  }

  console.log('\n— 7. 画面の決まり —');
  const page = read('menu-settings.html');
  t('7a 欄は画面にあり、初めは隠してある', /<section class="cd" id="add-card" hidden>/.test(page) && /id="add-form"/.test(page));
  t('7b 画面のコードは innerHTML を使わない', !/innerHTML/.test(JS));
  t('7c 部品の版は3画面でそろう', ['index.html', 'menu-settings.html', 'app-access.html'].every(f => (read(f).match(/su-menu\.js\?v=([0-9.-]+)/g) || []).every(x => x === (PAGE.match(/su-menu\.js\?v=[0-9.-]+/) || [''])[0])));
  t('7d 公開のコードの定義（index.html）に足したタイルを書いていない（既定の並びだけ）', !/"custom"\s*:/.test(INDEX) && !/"add"\s*:/.test(DEF_JSON));

  console.log(`\n────────── 合計: ${pass} 件成功 / ${fail} 件失敗 ──────────`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
