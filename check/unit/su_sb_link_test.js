/* 共通部品 su-sb-link.js（仕上げ番から届いた件数の帯と、受け取りの窓のやり取り・代表者の決定 2026-12-12）の試験
   実行: node check/unit/su_sb_link_test.js
   守ること:
     1. 住所の ?sb=on|off で印 su_sb_link を付け外しし、住所から sb だけを消す（ほかの検索の値と # は残す）。つないだその場だけ案内を出す
     2. 件数を聞くのは、印があり・事務所の端末で・画面が start を呼んだ後だけ（印の無い端末・現場の端末・start の前は通信0）。
        聞くのは /link/count だけ。3秒で打ち切り、8秒後に1回だけ聞き直す。遅れた答え（用途が変わった・画面が閉じた・新しく聞いた）は捨てる
     3. 帯: 0件なら出さない。n件なら文とボタン。聞けなかった時だけ「仕上げ番につながりません」。幅700px以下で隠す印（pc）
     4. 窓: ボタンを押した時だけ開く。開けない時はポップアップの許可の文。届いた知らせは origin・source・t・v・nonce・kind・形を確かめ、
        違えば捨てる。同じ nonce の2回目は捨てる。返事（sb-ack）は1回だけで、届いた番号だけを返す。返事の前は新しい窓を開かない。
        記録の知らせ（sb-recorded）で件数を聞き直す
     4b. 手放す（drop）・頁を離れる（pagehide）時は、受け取った後で窓が開いていれば空の返事を1回だけ送る。受け取りの知らせ（sb-got）は
        画面へ渡した直後に1回だけで中身は件数だけ（2026-12-16）。偽の窓は sb-got を log.gots、それ以外を log.posts に分けて記録し、
        窓へ出た全部は log.all で数える（既存の試験の posts は返事だけを数える・仮置き）
     4c. origin・source・t・v・nonce が合って形（kind・件数・長さ・cleanItems）が悪い中身は、画面へ渡さず why:'bad' の空の返事を1回送り待ちを外す。
        nonce 違い・送り主違いには何も返さない。受け取る前に頁を離れた時は、窓が開いていれば sb-gone（中身は nonce だけ）を1回（2026-12-16）
     5. 氏名の似方（敬称・空白を外す・姓か名の一致）
     6. 部品の決まり: console を使わない・innerHTML を使わない・<style> を差し込まない（su-sb-link.css を <link> で読む）・印のほかに端末へ書かない・
        読み込むだけで例外を外に出さない
   ★名前はすべて架空（甲野 一郎 など）。外へは通信しない（fetch と window.open は偽物）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(path.join(ROOT, 'su-sb-link.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ROOT, 'su-sb-link.css'), 'utf8');
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) {
  if (ok) { pass++; say('  ✓ ' + name); }
  else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}

/* 小さな偽の DOM（部品が使う分だけ） */
function mkEl(tag) {
  const el = {
    tagName: String(tag).toUpperCase(), children: [], attrs: {}, listeners: {}, className: '', hidden: false, _text: '', parentNode: null,
    get firstChild() { return this.children[0] || null; },
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); },
    set textContent(v) { this._text = String(v); this.children = []; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    removeChild(c) { this.children = this.children.filter((x) => x !== c); return c; },
    setAttribute(k, v) { this.attrs[k] = String(v); }, removeAttribute(k) { delete this.attrs[k]; },
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); },
    click() { (this.listeners.click || []).forEach((f) => f({})); }
  };
  return el;
}
function mk(opt) {
  opt = opt || {};
  const store = new Map(Object.entries(opt.ls || {}));
  const log = { fetches: [], opens: [], posts: [], gots: [], all: [], replaced: [], sets: [], notes: [], links: [], styles: 0 };
  const timers = [];
  const head = mkEl('head');
  head.appendChild = function (c) { if (c.tagName === 'LINK') log.links.push(c.href); if (c.tagName === 'STYLE') log.styles++; return c; };
  const band = mkEl('div'); band.id = 'sbBand'; band.hidden = true;
  let msgFn = null, leaveFn = null;
  const popup = { closed: false, postMessage(d, o) { const x = { d: JSON.parse(JSON.stringify(d)), o }; log.all.push(x); (d && d.t === 'sb-got' ? log.gots : log.posts).push(x); } };
  const w = {
    Promise, JSON, Object, Array, String, Number, Math, Uint8Array,
    location: { pathname: '/care-tools/ats.html', search: opt.search || '', hash: opt.hash || '' },
    history: { state: null, replaceState(s, _t, u) { log.replaced.push(u); } },
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { log.sets.push(k); store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); }
    },
    crypto: { getRandomValues: (a) => { for (let i = 0; i < a.length; i++) a[i] = (i * 37 + 11) & 255; return a; } },
    setTimeout: (fn, ms) => { timers.push({ fn, ms, done: false }); return timers.length; },
    clearTimeout: (id) => { if (timers[id - 1]) timers[id - 1].done = true; },
    AbortController: function () { this.signal = { aborted: false }; this.abort = () => { this.signal.aborted = true; }; },
    fetch: (url, o) => { log.fetches.push({ url, o }); return opt.fetch ? opt.fetch(url, o, log.fetches.length) : Promise.resolve({ ok: true, json: () => Promise.resolve({ ver: '1', admission: 2, ats: 3 }) }); },
    open: (u, name, feat) => { log.opens.push({ u, name, feat }); return opt.noPopup ? null : popup; },
    addEventListener: (ev, fn) => { if (ev === 'message') msgFn = fn; if (ev === 'pagehide') leaveFn = fn; },
    document: { head, documentElement: head, getElementById: (id) => (id === 'sbBand' ? band : null), createElement: (tag) => mkEl(tag) },
    SUErrors: { note: (a, e, w2) => log.notes.push(w2) }
  };
  w.window = w;
  vm.createContext(w);
  vm.runInContext(SRC, w);
  /* 時計を進める（その時までの約束を全部走らせる） */
  async function flush() { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); }
  async function advance(ms) {
    let now = (w.__now || 0) + ms; w.__now = now;
    for (let guard = 0; guard < 50; guard++) {
      const due = timers.filter((x) => !x.done && (x.at === undefined ? (x.at = (x.base || 0) + x.ms) : x.at) <= now);
      if (!due.length) break;
      due.forEach((x) => { x.done = true; x.fn(); });
      await flush();
    }
    await flush();
  }
  /* 置いた時刻を覚える */
  const origST = w.setTimeout;
  w.setTimeout = (fn, ms) => { const id = origST(fn, ms); timers[id - 1].base = w.__now || 0; return id; };
  vm.runInContext('', w);
  return { w, log, band, store, popup, flush, advance, msg: (ev) => msgFn && msgFn(ev), leave: () => leaveFn && leaveFn({ persisted: false }), S: w.SUSbLink };
}
const okJson = (d) => Promise.resolve({ ok: true, json: () => Promise.resolve(d) });

(async () => {
  say('\n— 0. 純な部分 —');
  {
    const p = mk(); const T = p.S._t;
    t('0-1 sb だけを外す（ほかの値は残す）', JSON.stringify(T.stripSb('?a=1&sb=on&b=2')) === JSON.stringify({ sb: 'on', has: true, search: '?a=1&b=2' }));
    t('0-2 sb だけの時は検索が空', JSON.stringify(T.stripSb('?sb=off')) === JSON.stringify({ sb: 'off', has: true, search: '' }));
    t('0-3 sb が無い時は何もしない', T.stripSb('?sec=x').has === false && T.stripSb('').has === false);
    t('0-4 sbx や xsb は sb と見ない', T.stripSb('?sbx=on&xsb=on').has === false);
    t('0-5 nonce は16進32字', /^[0-9a-f]{32}$/.test(T.makeNonce()));
    const A = (o) => T.cleanItems('admission', o), B = (o) => T.cleanItems('ats', o);
    t('0-6 入居: 番号つきの案件だけ受け取る', A([{ sbid: 's1', cand: { id: 'csb1', name: '甲野 一郎' } }]) && A([{ sbid: 's1', cand: { name: '甲野 一郎' } }]) === null && A([{ sbid: 's1', cand: { id: 5 } }]) === null);
    t('0-7 番号の重なり・形の違う番号・空・多すぎは全部捨てる', A([{ sbid: 's1', cand: { id: 'a' } }, { sbid: 's1', cand: { id: 'b' } }]) === null && A([{ sbid: '<x>', cand: { id: 'a' } }]) === null && A([]) === null && A(Array.from({ length: 301 }, (_, i) => ({ sbid: 's' + i, cand: { id: 'c' + i } }))) === null);
    const row = { 受付日: '2026-12-01', 経路: 'ハローワーク', 氏名: '甲野 一郎', 職種: '介護職', 面接日: '', 備考: '' };
    const okB = B([{ sbid: 'a1', row }]);
    t('0-8 採用: 決まった6列だけを文字にして受け取る', okB && JSON.stringify(Object.keys(okB[0].row)) === JSON.stringify(T.ATS_COLS));
    t('0-9 採用: 知らない列・文字でない値・長すぎる値は捨てる', B([{ sbid: 'a1', row: Object.assign({ 電話: '000' }, row) }]) === null && B([{ sbid: 'a1', row: Object.assign({}, row, { 氏名: { x: 1 } }) }]) === null && B([{ sbid: 'a1', row: Object.assign({}, row, { 備考: 'x'.repeat(20001) }) }]) === null);
    t('0-10 知らない種類は捨てる', T.cleanItems('other', [{ sbid: 'a', row }]) === null);
  }

  say('\n— 1. 住所の印 —');
  {
    const p = mk({ search: '?tab=x&sb=on', hash: '#import' });
    t('1-1 ?sb=on で印を付ける', p.store.get('su_sb_link') === '1');
    t('1-2 住所から sb だけを消す（ほかの値と # は残す）', JSON.stringify(p.log.replaced) === JSON.stringify(['/care-tools/ats.html?tab=x#import']), p.log.replaced);
    t('1-3 端末に書くのは印だけ', JSON.stringify(p.log.sets) === JSON.stringify(['su_sb_link']));
    p.S.start({ kind: 'ats', el: 'sbBand' }); await p.flush();
    t('1-4 つないだその場だけ案内を出す', /仕上げ番とつなぎました/.test(p.band.textContent) && !p.band.hidden, p.band.textContent);
  }
  {
    const p = mk({ search: '?sb=off', ls: { su_sb_link: '1' } });
    t('1-5 ?sb=off で印を外す', !p.store.has('su_sb_link') && JSON.stringify(p.log.replaced) === JSON.stringify(['/care-tools/ats.html']));
  }
  {
    const p = mk({ search: '?sb=on', ls: { su_device_role: 'field' } });
    p.S.start({ kind: 'ats', el: 'sbBand' }); await p.flush();
    t('1-6 現場の端末では印があっても聞かない（通信0）・帯を出さない', p.log.fetches.length === 0 && p.band.hidden === true);
  }

  say('\n— 2・3. 件数を聞く・帯 —');
  {
    const p = mk({ search: '?a=1' });
    t('2-1 読み込んだだけでは聞かない', p.log.fetches.length === 0 && p.log.replaced.length === 0);
    t('2-2 印の無い端末は start でも聞かない', p.S.start({ kind: 'ats', el: 'sbBand' }) === false && p.log.fetches.length === 0);
  }
  {
    const p = mk({ ls: { su_sb_link: '1' } });
    await p.flush();
    t('2-3 start の前は聞かない', p.log.fetches.length === 0);
    p.S.start({ kind: 'ats', el: 'sbBand', pc: true }); await p.flush();
    const f = p.log.fetches[0] || {};
    t('2-4 聞くのは /link/count だけ（GET・保存しない・資格を送らない）', p.log.fetches.length === 1 && f.url === 'http://127.0.0.1:8971/link/count' && f.o.method === 'GET' && f.o.cache === 'no-store' && f.o.credentials === 'omit', f);
    t('2-5 n件なら文とボタン（幅700px以下で隠す印つき）', p.band.hidden === false && p.band.textContent.indexOf('仕上げ番から 3件の応募が届いています') === 0 && /選んで受け取る/.test(p.band.textContent) && /su-sb-pc/.test(p.band.className) && p.band.attrs.role === 'status', [p.band.textContent, p.band.className]);
    t('2-6 見た目は su-sb-link.css を <link> で読む（<style> を差し込まない）', JSON.stringify(p.log.links) === JSON.stringify(['su-sb-link.css?v=2026-12-12']) && p.log.styles === 0, p.log.links);
  }
  {
    const p = mk({ ls: { su_sb_link: '1' }, fetch: () => okJson({ ver: '1', admission: 0, ats: 0 }) });
    p.S.start({ kind: 'admission', el: 'sbBand' }); await p.flush();
    t('3-1 0件なら出さない', p.band.hidden === true && p.band.textContent === '');
  }
  {
    let n = 0;
    const p = mk({ ls: { su_sb_link: '1' }, fetch: () => { n++; return Promise.reject(new Error('Failed to fetch')); } });
    p.S.start({ kind: 'admission', el: 'sbBand' }); await p.flush();
    t('2-7 失敗の1回目ではまだ何も出さない', p.band.hidden === true && n === 1);
    await p.advance(8000);
    t('2-8 8秒後に1回だけ聞き直し、それも駄目なら「仕上げ番につながりません」', n === 2 && /仕上げ番につながりません/.test(p.band.textContent) && /su-sb-quiet/.test(p.band.className), [n, p.band.textContent]);
    await p.advance(60000);
    t('2-9 それ以上は聞かない', n === 2);
  }
  {
    const p = mk({ ls: { su_sb_link: '1' }, fetch: () => new Promise(() => {}) });
    p.S.start({ kind: 'admission', el: 'sbBand' }); await p.flush();
    await p.advance(3100);
    t('2-10 答えない時は3秒で打ち切る（まだ出さず聞き直しを待つ）', p.band.hidden === true && p.log.fetches.length === 1);
    await p.advance(8000); await p.advance(3100);
    t('2-11 聞き直しも答えなければ「つながりません」', p.log.fetches.length === 2 && /仕上げ番につながりません/.test(p.band.textContent));
  }
  {
    let release;
    const p = mk({ ls: { su_sb_link: '1' }, fetch: () => new Promise((r) => { release = r; }) });
    let live = true;
    p.S.start({ kind: 'ats', el: 'sbBand', alive: () => live }); await p.flush();
    live = false; release({ ok: true, json: () => Promise.resolve({ ats: 5 }) }); await p.flush();
    t('2-12 答えの時に画面が閉じていた（世代が変わった）ら捨てる', p.band.hidden === true && !/5件/.test(p.band.textContent));
  }
  {
    let release;
    const p = mk({ ls: { su_sb_link: '1' }, fetch: () => new Promise((r) => { release = r; }) });
    p.S.start({ kind: 'ats', el: 'sbBand' }); await p.flush();
    p.store.set('su_device_role', 'field'); release({ ok: true, json: () => Promise.resolve({ ats: 5 }) }); await p.flush();
    t('2-13 答えの時に端末が現場に変わっていたら捨てる', p.band.hidden === true);
  }
  {
    const p = mk({ ls: { su_sb_link: '1' }, fetch: () => okJson({ ats: -1 }) });
    p.S.start({ kind: 'ats', el: 'sbBand' }); await p.flush(); await p.advance(8000);
    t('2-14 形の違う答え（負の数）は「つながりません」扱い', /仕上げ番につながりません/.test(p.band.textContent));
  }
  {
    const p = mk({ ls: { su_sb_link: '1' }, fetch: () => Promise.resolve({ ok: false, status: 403, json: () => Promise.resolve({ error: 'origin' }) }) });
    p.S.start({ kind: 'ats', el: 'sbBand' }); await p.flush(); await p.advance(8000);
    t('2-15 断られた（403）時も「つながりません」', /仕上げ番につながりません/.test(p.band.textContent));
  }

  say('\n— 4. 受け取りの窓 —');
  const ROW = { 受付日: '2026-12-01', 経路: 'ハローワーク', 氏名: '甲野 一郎', 職種: '介護職', 面接日: '', 備考: '' };
  async function opened(extra) {
    const p = mk(Object.assign({ ls: { su_sb_link: '1' } }, extra || {}));
    const got = [];
    p.S.start({ kind: 'ats', el: 'sbBand', onPress: () => p.S.open('ats', (items, nonce) => got.push({ items, nonce })) }); await p.flush();
    return { p, got };
  }
  {
    const { p } = await opened();
    t('4-1 帯を出しただけでは窓を開かない', p.log.opens.length === 0);
    const btn = p.band.children.find((c) => c.tagName === 'BUTTON'); btn.click();
    const o = p.log.opens[0] || {};
    t('4-2 ボタンで /handoff を開く（種類と nonce・名前と大きさ）', p.log.opens.length === 1 && /^http:\/\/127\.0\.0\.1:8971\/handoff\?kind=ats&n=[0-9a-f]{32}$/.test(o.u) && o.name === 'sbhandoff' && o.feat === 'width=560,height=680', o);
  }
  {
    const { p } = await opened({ noPopup: true });
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    t('4-3 開けない時はポップアップの許可の文', /ポップアップを許可してください/.test(p.band.textContent), p.band.textContent);
  }
  {
    const { p, got } = await opened();
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    const nonce = /n=([0-9a-f]{32})/.exec(p.log.opens[0].u)[1];
    const good = { t: 'sb-handoff', v: 1, kind: 'ats', nonce, items: [{ sbid: 'a1', row: ROW }, { sbid: 'a2', row: Object.assign({}, ROW, { 氏名: '乙川 花子' }) }] };
    p.msg({ origin: 'https://th-su.github.io', source: p.popup, data: good });
    p.msg({ origin: 'http://127.0.0.1:8972', source: p.popup, data: good });
    p.msg({ origin: 'http://localhost:8971', source: p.popup, data: good });
    p.msg({ origin: 'http://127.0.0.1:8971', source: {}, data: good });
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: Object.assign({}, good, { nonce: 'f'.repeat(32) }) });
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: Object.assign({}, good, { v: 2 }) });
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: Object.assign({}, good, { t: 'sb-x' }) });
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: JSON.stringify(good) });
    /* kind 違い・形の悪い items は 2026-12-16 から why:'bad' の空の返事で待ちを外すので、4c-1〜4c-3 へ移した（同じ窓のままだと 4-5 以降の正しい中身を受け取れないため） */
    t('4-4 origin・source・nonce・v・t・文字の知らせのどれかが違えば捨てる（何も返さない）', got.length === 0 && p.log.all.length === 0);
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: good });
    t('4-5 正しい知らせだけ画面へ渡す（nonce つき）', got.length === 1 && got[0].nonce === nonce && got[0].items.length === 2 && got[0].items[1].row.氏名 === '乙川 花子');
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: good });
    t('4-6 同じ nonce の2回目は捨てる', got.length === 1);
    t('4-7 返事の前は pending', p.S.pending(nonce) === true);
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    t('4-8 返事の前は新しい窓を開かず、待つ文を出す', p.log.opens.length === 1 && /前に受け取った分の保存が終わるまで/.test(p.band.textContent));
    t('4-9 違う nonce では返事できない', p.S.ack('0'.repeat(32), ['a1']) === false && p.log.posts.length === 0);
    t('4-10 返事は届いた番号だけ・重なりを除いて1回', p.S.ack(nonce, ['a1', 'zz', 'a1', 5]) === true && p.log.posts.length === 1
      && JSON.stringify(p.log.posts[0]) === JSON.stringify({ d: { t: 'sb-ack', v: 1, nonce, done: ['a1'] }, o: 'http://127.0.0.1:8971' }), p.log.posts);
    t('4-11 2回目の返事はしない', p.S.ack(nonce, ['a2']) === false && p.log.posts.length === 1 && p.S.pending(nonce) === false);
    const before = p.log.fetches.length;
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: { t: 'sb-recorded', v: 1, nonce: 'e'.repeat(32), n: 1 } });
    await p.flush();
    t('4-12 違う nonce の記録の知らせでは聞き直さない', p.log.fetches.length === before);
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: { t: 'sb-recorded', v: 1, nonce, n: 1 } });
    await p.flush();
    t('4-13 記録の知らせで件数を聞き直す', p.log.fetches.length === before + 1);
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    t('4-14 記録の後は次の窓を開ける', p.log.opens.length === 2);
  }
  {
    const { p, got } = await opened();
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    const nonce = /n=([0-9a-f]{32})/.exec(p.log.opens[0].u)[1];
    p.store.set('su_device_role', 'field');
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: { t: 'sb-handoff', v: 1, kind: 'ats', nonce, items: [{ sbid: 'a1', row: ROW }] } });
    t('4-15 端末が現場に変わった後に届いた中身は捨てる', got.length === 0);
  }

  {
    /* 画面が番号を返さずに終わる道（返す物が無い等）は drop で手放す。窓が開いていれば空の返事を1回送り（2026-12-16・前は送らなかった）、次の窓を開ける（2026-12-12） */
    const { p, got } = await opened();
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    const nonce = /n=([0-9a-f]{32})/.exec(p.log.opens[0].u)[1];
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: { t: 'sb-handoff', v: 1, kind: 'ats', nonce, items: [{ sbid: 'a1', row: ROW }] } });
    t('4-16 違う nonce では手放さない', got.length === 1 && p.S.drop('0'.repeat(32)) === false && p.S.pending(nonce) === true);
    t('4-17 手放すと空の返事を1回送って待ちを外す（2026-12-16）', p.S.drop(nonce) === true && p.log.posts.length === 1 && JSON.stringify(p.log.posts[0].d) === JSON.stringify({ t: 'sb-ack', v: 1, nonce, done: [] }) && p.S.pending(nonce) === false);
    t('4-18 手放した後の返事はしない', p.S.ack(nonce, ['a1']) === false && p.log.posts.length === 1);
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    t('4-19 手放した後は次の窓を開ける', p.log.opens.length === 2 && !/前に受け取った分の保存が終わるまで/.test(p.band.textContent));
  }
  {
    /* 仕上げ番の窓が閉じていれば、返事の前でも待ちを外す（窓が閉じた後は返事を届けられない） */
    const { p } = await opened();
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    const nonce = /n=([0-9a-f]{32})/.exec(p.log.opens[0].u)[1];
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: { t: 'sb-handoff', v: 1, kind: 'ats', nonce, items: [{ sbid: 'a1', row: ROW }] } });
    p.popup.closed = true;
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    t('4-20 窓が閉じていれば待ちを外して次の窓を開ける', p.log.opens.length === 2 && !/前に受け取った分の保存が終わるまで/.test(p.band.textContent), p.band.textContent);
  }
  {
    /* 閉じた窓へは返事をしない。偽を返し、送らず、待ちを外す（画面が「知らせました」と出さないように） */
    const { p } = await opened();
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    const nonce = /n=([0-9a-f]{32})/.exec(p.log.opens[0].u)[1];
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: { t: 'sb-handoff', v: 1, kind: 'ats', nonce, items: [{ sbid: 'a1', row: ROW }] } });
    p.popup.closed = true;
    t('4-21 閉じた窓への返事は偽で、送らない', p.S.ack(nonce, ['a1']) === false && p.log.posts.length === 0, p.log.posts);
    t('4-22 閉じた窓への返事の後は待ちを外す', p.S.pending(nonce) === false);
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    t('4-23 閉じた窓への返事の後は次の窓を開ける', p.log.opens.length === 2 && !/前に受け取った分の保存が終わるまで/.test(p.band.textContent), p.band.textContent);
  }
  {
    /* 窓の closed が読めない（例外）時は閉じていないとみなして返事をする（今までどおり） */
    const { p } = await opened();
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    const nonce = /n=([0-9a-f]{32})/.exec(p.log.opens[0].u)[1];
    p.msg({ origin: 'http://127.0.0.1:8971', source: p.popup, data: { t: 'sb-handoff', v: 1, kind: 'ats', nonce, items: [{ sbid: 'a1', row: ROW }] } });
    Object.defineProperty(p.popup, 'closed', { get() { throw new Error('x'); }, configurable: true });
    t('4-24 closed が読めない時は返事をする', p.S.ack(nonce, ['a1']) === true && p.log.posts.length === 1, p.log.posts);
  }

  say('\n— 4b. 空の返事・頁を離れる時・受け取りの知らせ（2026-12-16）—');
  const B8971 = 'http://127.0.0.1:8971';
  async function received(extra, items) {
    const { p, got } = await opened(extra);
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    const nonce = /n=([0-9a-f]{32})/.exec(p.log.opens[0].u)[1];
    p.msg({ origin: B8971, source: p.popup, data: { t: 'sb-handoff', v: 1, kind: 'ats', nonce, items: items || [{ sbid: 'a1', row: ROW }] } });
    return { p, got, nonce };
  }
  const EMPTY = (nonce) => JSON.stringify({ d: { t: 'sb-ack', v: 1, nonce, done: [] }, o: B8971 });
  {
    const { p, got, nonce } = await received(null, [{ sbid: 'a1', row: ROW }, { sbid: 'a2', row: Object.assign({}, ROW, { 氏名: '乙川 花子' }) }, { sbid: 'a3', row: Object.assign({}, ROW, { 氏名: '丙田 三郎' }) }]);
    t('4b-1 受け取りの知らせは画面へ渡した後に1回だけ・中身は件数だけ', got.length === 1 && p.log.gots.length === 1
      && JSON.stringify(p.log.gots[0]) === JSON.stringify({ d: { t: 'sb-got', v: 1, nonce, n: 3 }, o: B8971 }) && Object.keys(p.log.gots[0].d).length === 4, p.log.gots);
    t('4b-2 受け取りの知らせに氏名・番号を入れない', !/甲野|乙川|丙田|"a[1-3]"/.test(JSON.stringify(p.log.gots).split(nonce).join('')));
    p.msg({ origin: B8971, source: p.popup, data: { t: 'sb-handoff', v: 1, kind: 'ats', nonce, items: [{ sbid: 'a4', row: ROW }] } });
    t('4b-3 同じ nonce の2回目では受け取りの知らせを出さない', p.log.gots.length === 1 && p.log.all.length === 1);
    t('4b-4 手放すと空の返事を1回だけ送る（真を返す）', p.S.drop(nonce) === true && p.log.posts.length === 1 && JSON.stringify(p.log.posts[0]) === EMPTY(nonce), p.log.posts);
    t('4b-5 窓へ出たのは受け取りの知らせと空の返事の2つだけ', p.log.all.length === 2 && p.log.all[0].d.t === 'sb-got' && p.log.all[1].d.t === 'sb-ack');
    t('4b-6 手放した後は待たない（pending も偽）', p.S.pending(nonce) === false);
    t('4b-7 2回目の手放し・手放した後の返事は何も送らない', p.S.drop(nonce) === false && p.S.ack(nonce, ['a1']) === false && p.log.all.length === 2);
    p.leave();
    t('4b-8 手放した後に頁を離れても送らない', p.log.all.length === 2);
    const before = p.log.fetches.length;
    p.msg({ origin: B8971, source: p.popup, data: { t: 'sb-recorded', v: 1, nonce, n: 0 } });
    await p.flush();
    t('4b-9 空の返事の後の記録の知らせで件数を聞き直し、次の窓を開ける', p.log.fetches.length === before + 1 && (p.band.children.find((c) => c.tagName === 'BUTTON').click(), p.log.opens.length === 2));
  }
  {
    const { p, nonce } = await received();
    p.popup.closed = true;
    t('4b-10 窓が閉じていれば手放しても空の返事を出さない（待ちは外す）', p.S.drop(nonce) === true && p.log.posts.length === 0 && p.S.pending(nonce) === false, p.log.posts);
    p.leave();
    t('4b-11 その後に頁を離れても何も出さない', p.log.posts.length === 0);
  }
  {
    const { p } = await opened();
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    const nonce = /n=([0-9a-f]{32})/.exec(p.log.opens[0].u)[1];
    t('4b-12 受け取る前の手放しは返事を出さずに待ちを外す', p.S.drop(nonce) === true && p.log.all.length === 0);
    p.leave();
    t('4b-13 受け取る前に頁を離れても何も出さない', p.log.all.length === 0);
  }
  {
    const { p, nonce } = await received();
    t('4b-14 違う nonce の手放しは何も出さない', p.S.drop('0'.repeat(32)) === false && p.log.posts.length === 0 && p.S.pending(nonce) === true);
    p.leave();
    t('4b-15 返事の前に頁を離れると空の返事を1回送る', p.log.posts.length === 1 && JSON.stringify(p.log.posts[0]) === EMPTY(nonce) && p.S.pending(nonce) === false, p.log.posts);
    p.leave();
    t('4b-16 もう一度離れても2回目は送らない', p.log.posts.length === 1);
    t('4b-17 空の返事の後の返事・手放しは何も送らない', p.S.ack(nonce, ['a1']) === false && p.S.drop(nonce) === false && p.log.posts.length === 1);
  }
  {
    const { p, nonce } = await received();
    p.S.ack(nonce, ['a1']);
    p.leave();
    t('4b-18 返事を済ませた後に頁を離れても送らない', p.log.posts.length === 1 && p.log.posts[0].d.done.length === 1);
    t('4b-19 返事の後の手放しは偽で何も出さない', p.S.drop(nonce) === false && p.log.all.length === 2);
  }
  {
    const { p, nonce } = await received();
    p.popup.closed = true;
    p.leave();
    t('4b-20 窓が閉じていれば頁を離れても送らない', p.log.posts.length === 0);
    void nonce;
  }
  {
    /* 画面が受け取りの中で同期に手放した時（入居申込・調整の編集中）: 空の返事の後に受け取りの知らせ */
    const p = mk({ ls: { su_sb_link: '1' } });
    p.S.start({ kind: 'ats', el: 'sbBand', onPress: () => p.S.open('ats', (items, n) => p.S.drop(n)) }); await p.flush();
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    const nonce = /n=([0-9a-f]{32})/.exec(p.log.opens[0].u)[1];
    p.msg({ origin: B8971, source: p.popup, data: { t: 'sb-handoff', v: 1, kind: 'ats', nonce, items: [{ sbid: 'a1', row: ROW }] } });
    t('4b-21 受け取りの中で手放した時は空の返事と受け取りの知らせを1回ずつ（返事が先）', p.log.all.length === 2 && JSON.stringify(p.log.all[0]) === EMPTY(nonce) && p.log.all[1].d.t === 'sb-got' && p.log.all[1].d.n === 1, p.log.all.map((x) => x.d.t));
  }
  {
    /* 窓へ送る時に例外が出ても外に出さない */
    const { p, nonce } = await received();
    p.popup.postMessage = () => { throw new Error('x'); };
    let threw = false;
    try { p.leave(); } catch (e) { threw = true; }
    t('4b-22 頁を離れる時に送れなくても例外を外に出さない', !threw);
    void nonce;
  }
  {
    const { p, nonce } = await received();
    p.popup.postMessage = () => { throw new Error('x'); };
    let r, threw = false;
    try { r = p.S.drop(nonce); } catch (e) { threw = true; }
    t('4b-23 手放しで送れなくても例外を外に出さず、待ちを外す', !threw && r === true && p.S.pending(nonce) === false);
  }

  say('\n— 4c. 形の悪い中身への返事・受け取る前に頁を離れる時（2026-12-16）—');
  const BAD = (nonce) => JSON.stringify({ d: { t: 'sb-ack', v: 1, nonce, done: [], why: 'bad' }, o: B8971 });
  async function openedOnly(extra) {
    const { p, got } = await opened(extra);
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    const nonce = /n=([0-9a-f]{32})/.exec(p.log.opens[0].u)[1];
    return { p, got, nonce };
  }
  const HO = (nonce, extra) => Object.assign({ t: 'sb-handoff', v: 1, kind: 'ats', nonce, items: [{ sbid: 'a1', row: ROW }] }, extra || {});
  {
    const { p, got, nonce } = await openedOnly();
    p.msg({ origin: B8971, source: p.popup, data: HO(nonce, { items: [{ sbid: 'a1', row: Object.assign({ 電話: '0' }, ROW) }] }) });
    t('4c-1 形の悪い中身は画面へ渡さず、why:\'bad\' の空の返事を1回だけ送る', got.length === 0 && p.log.all.length === 1 && JSON.stringify(p.log.all[0]) === BAD(nonce) && p.S.pending(nonce) === false, p.log.all);
    p.msg({ origin: B8971, source: p.popup, data: HO(nonce, { items: [{ sbid: '<x>', row: ROW }] }) });
    p.msg({ origin: B8971, source: p.popup, data: HO(nonce) });
    t('4c-2 返事の後に届いた物（形の悪い2通目・正しい中身）は捨て、何も返さない', got.length === 0 && p.log.all.length === 1, p.log.all);
    t('4c-3 返事の後は返事・手放しをしない', p.S.ack(nonce, ['a1']) === false && p.S.drop(nonce) === false && p.log.all.length === 1);
    p.leave();
    t('4c-4 返事の後に頁を離れても何も出さない（sb-gone も出さない）', p.log.all.length === 1);
    p.band.children.find((c) => c.tagName === 'BUTTON').click();
    t('4c-5 返事の後は次の窓を開ける', p.log.opens.length === 2 && !/前に受け取った分の保存が終わるまで/.test(p.band.textContent));
  }
  {
    const { p, got, nonce } = await openedOnly();
    p.msg({ origin: B8971, source: p.popup, data: HO(nonce, { kind: 'admission' }) });
    t('4c-6 種類が違う中身も why:\'bad\' の空の返事を1回', got.length === 0 && p.log.all.length === 1 && JSON.stringify(p.log.all[0]) === BAD(nonce), p.log.all);
  }
  {
    const many = Array.from({ length: 301 }, (_, i) => ({ sbid: 's' + i, row: ROW }));
    const long = [{ sbid: 'a1', row: Object.assign({}, ROW, { 備考: 'x'.repeat(20001) }) }];
    const outs = [];
    for (const items of [many, long, [], 'x', null]) {
      const { p, got, nonce } = await openedOnly();
      p.msg({ origin: B8971, source: p.popup, data: HO(nonce, { items }) });
      outs.push(got.length === 0 && p.log.all.length === 1 && JSON.stringify(p.log.all[0]) === BAD(nonce));
    }
    t('4c-7 件数・長さが範囲外・items が空や配列でない時も why:\'bad\' を1回', outs.every(Boolean), outs);
  }
  {
    const { p, got, nonce } = await openedOnly();
    const bad = HO(nonce, { items: [{ sbid: 'a1', row: Object.assign({ 電話: '0' }, ROW) }] });
    p.msg({ origin: B8971, source: p.popup, data: Object.assign({}, bad, { nonce: 'f'.repeat(32) }) });
    p.msg({ origin: B8971, source: p.popup, data: Object.assign({}, bad, { nonce: 'zz' }) });
    p.msg({ origin: B8971, source: {}, data: bad });
    p.msg({ origin: 'https://th-su.github.io', source: p.popup, data: bad });
    p.msg({ origin: B8971, source: p.popup, data: Object.assign({}, bad, { v: 2 }) });
    p.msg({ origin: B8971, source: p.popup, data: Object.assign({}, bad, { t: 'sb-x' }) });
    t('4c-8 nonce 違い・送り主違い・origin 違い・v 違い・t 違いの形の悪い中身には何も返さない', got.length === 0 && p.log.all.length === 0 && p.S.pending(nonce) === false, p.log.all);
    p.msg({ origin: B8971, source: p.popup, data: HO(nonce) });
    t('4c-9 その後に届いた正しい中身は今までどおり受け取る', got.length === 1 && p.log.gots.length === 1 && p.log.posts.length === 0);
  }
  {
    const { p, nonce } = await openedOnly();
    p.popup.closed = true;
    p.msg({ origin: B8971, source: p.popup, data: HO(nonce, { kind: 'admission' }) });
    t('4c-10 窓が閉じていれば形の悪い中身にも返さず、待ちを外す', p.log.all.length === 0 && p.S.pending(nonce) === false);
    p.popup.closed = false; p.leave();
    t('4c-11 その後に頁を離れても何も出さない', p.log.all.length === 0);
  }
  {
    const { p, nonce } = await openedOnly();
    p.popup.postMessage = () => { throw new Error('x'); };
    let threw = false;
    try { p.msg({ origin: B8971, source: p.popup, data: HO(nonce, { kind: 'admission' }) }); } catch (e) { threw = true; }
    t('4c-12 形の悪い中身への返事が送れなくても例外を外に出さない', !threw);
  }
  {
    const { p, got, nonce } = await openedOnly();
    p.leave();
    t('4c-13 受け取る前に頁を離れると sb-gone を1回だけ送る（中身は t・v・nonce だけ）', got.length === 0 && p.log.all.length === 1
      && JSON.stringify(p.log.all[0]) === JSON.stringify({ d: { t: 'sb-gone', v: 1, nonce }, o: B8971 }) && Object.keys(p.log.all[0].d).length === 3, p.log.all);
    p.leave();
    t('4c-14 もう一度離れても2回目は送らない', p.log.all.length === 1);
  }
  {
    const { p } = await openedOnly();
    p.popup.closed = true;
    p.leave();
    t('4c-15 窓が閉じていれば受け取る前に離れても sb-gone を出さない', p.log.all.length === 0);
  }
  {
    const { p } = await openedOnly();
    p.popup.postMessage = () => { throw new Error('x'); };
    let threw = false;
    try { p.leave(); } catch (e) { threw = true; }
    t('4c-16 sb-gone を送れなくても例外を外に出さない', !threw);
  }
  {
    const { p, nonce } = await received();
    p.leave();
    t('4c-17 受け取った後に離れた時は今までどおり空の返事（why なし・sb-gone を出さない）', p.log.posts.length === 1 && JSON.stringify(p.log.posts[0]) === EMPTY(nonce) && !p.log.all.some((x) => x.d.t === 'sb-gone'), p.log.all);
  }

  say('\n— 5. 氏名の似方 —');
  {
    const p = mk(); const sim = p.S.similarName;
    t('5-1 敬称と空白を外して同じ', sim('甲野さん', '甲野') && sim('甲野 一郎 様', '甲野一郎') && sim('甲野　一郎', '甲野 一郎'));
    t('5-2 姓か名が同じ', sim('甲野 一郎', '甲野 花子') && sim('乙川 一郎', '甲野 一郎'));
    t('5-3 呼び方（姓だけ）と正式の氏名', sim('甲野さん', '甲野 一郎') && sim('甲野さん', '甲野一郎') && sim('一郎さん', '甲野一郎'));
    t('5-4 違う方・空は似ていない', !sim('甲野 一郎', '乙川 花子') && !sim('', '甲野') && !sim('甲', '甲野一郎') && !sim('甲野一郎', '乙川花子'));
  }

  say('\n— 6. 部品の決まり —');
  {
    const code = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    t('6-1 console を使わない', !/\bconsole\./.test(code));
    t('6-2 innerHTML を使わない', !/innerHTML/.test(code));
    t('6-3 <style> を差し込まない', !/createElement\(\s*['"]style['"]\s*\)/.test(code));
    t('6-4 端末に書くのは印 su_sb_link だけ（sessionStorage を使わない）', (code.match(/setItem\(/g) || []).length === 1 && /setItem\(FLAG, '1'\)/.test(code) && !/sessionStorage/.test(code));
    t('6-5 つなぐのは 127.0.0.1:8971 だけ', (SRC.match(/https?:\/\/[^\s'"]+/g) || []).every((u) => u === 'http://127.0.0.1:8971' || /^http:\/\/127\.0\.0\.1:8971\//.test(u)), SRC.match(/https?:\/\/[^\s'"]+/g));
    t('6-6 CSS の名前は部品の接頭辞 su-sb- のつく物だけ', (CSS.replace(/\/\*[\s\S]*?\*\//g, '').match(/\.[a-zA-Z][\w-]*/g) || []).every((c) => /^\.su-sb-/.test(c)), CSS.match(/\.[a-zA-Z][\w-]*/g));
    t('6-7 CSS は印刷で消す・押す所 44px', /@media print\{\.su-sb-band\{display:none!important\}\}/.test(CSS) && /min-height:44px/.test(CSS));
    let threw = false;
    try { const w = { location: { get search() { throw new Error('x'); } } }; vm.createContext(w); vm.runInContext(SRC, w); } catch (e) { threw = true; }
    t('6-8 読み込むだけで例外を外に出さない（住所が読めない・端末の保存が無い）', !threw);
    const w2 = {}; vm.createContext(w2); vm.runInContext(SRC, w2);
    t('6-9 二重に読み込んでも1つだけ', (() => { const a = w2.SUSbLink; vm.runInContext(SRC, w2); return w2.SUSbLink === a; })());
  }

  say('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('試験そのものが落ちました: ' + (e && e.stack)); process.exit(1); });
