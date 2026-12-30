/* 打刻の画面（kintai-clock.js）の試験が使う、ごく小さい偽の画面（2026-12-30 新設）
   打刻の画面は HTML の文字列を組まず、部品を1つずつ作って入れる（createElement・textContent・setAttribute・appendChild）。
   試験はここの偽の部品で同じ道を通し、できた中身を innerHTML（読むだけ）・textContent・querySelector で確かめる。
   ★innerHTML への代入は例外にする（画面が HTML の文字列を組む形へ戻ったら、試験が落ちて知らせる）。
   これは道具で、試験ではない（単独で実行しても何もしない）。 */
'use strict';
function esc(s) { return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
/* 選び方: タグ・#id・.class・[attr]・[attr="値"] の組と、空白（子孫） */
function parseSel(sel) {
  return String(sel).trim().split(/\s+/).map((part) => {
    const o = { tag: null, id: null, cls: [], attrs: [] };
    part.replace(/^[a-zA-Z][a-zA-Z0-9-]*/, (m) => { o.tag = m.toUpperCase(); return ''; })
      .replace(/#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g, (m, id, c, a, v) => { if (id) o.id = id; else if (c) o.cls.push(c); else o.attrs.push([a, v]); return ''; });
    return o;
  });
}
function hit(e, o) {
  if (!e || e.nodeType !== 1) return false;
  if (o.tag && e.tagName !== o.tag) return false;
  if (o.id && e.id !== o.id) return false;
  const cl = String(e.className || '').split(/\s+/);
  if (!o.cls.every((c) => cl.indexOf(c) >= 0)) return false;
  return o.attrs.every(([a, v]) => { const x = e.getAttribute(a); return x != null && (v === undefined || x === v); });
}
function matches(e, parts) {
  if (!hit(e, parts[parts.length - 1])) return false;
  let i = parts.length - 2, p = e.parentNode;
  for (; i >= 0 && p; p = p.parentNode) if (hit(p, parts[i])) i--;
  return i < 0;
}
function walk(e, out) { e.children.forEach((c) => { if (c.nodeType === 1) { out.push(c); walk(c, out); } }); return out; }
function makeDoc() {
  const byId = {};
  function textNode(t) { return { nodeType: 3, parentNode: null, children: [], textContent: String(t), get outerHTML() { return esc(this.textContent); } }; }
  function node(tag) {
    const attrs = {}; let text = '';
    const e = {
      tagName: String(tag).toUpperCase(), nodeType: 1, children: [], parentNode: null, className: '', hidden: false, disabled: false, value: '',
      classList: {
        list() { return String(e.className || '').split(/\s+/).filter(Boolean); },
        contains(c) { return this.list().indexOf(c) >= 0; },
        add(c) { if (!this.contains(c)) e.className = this.list().concat([c]).join(' '); },
        remove(c) { e.className = this.list().filter((x) => x !== c).join(' '); },
        toggle(c, on) { const want = on === undefined ? !this.contains(c) : !!on; if (want) this.add(c); else this.remove(c); return want; }
      },
      setAttribute(k, v) { if (k === 'class') { e.className = String(v); return; } attrs[k] = String(v); if (k === 'id') byId[String(v)] = e; if (k === 'disabled') e.disabled = true; if (k === 'hidden') e.hidden = true; },
      getAttribute(k) { if (k === 'class') return e.className || null; return k in attrs ? attrs[k] : null; },
      removeAttribute(k) { delete attrs[k]; },
      appendChild(c) { if (c.parentNode) c.parentNode.removeChild(c); c.parentNode = e; e.children.push(c); return c; },
      removeChild(c) { e.children = e.children.filter((x) => x !== c); c.parentNode = null; return c; },
      querySelectorAll(sel) { const parts = parseSel(sel); return walk(e, []).filter((x) => matches(x, parts)); },
      querySelector(sel) { return e.querySelectorAll(sel)[0] || null; },
      closest(sel) { const parts = parseSel(sel); for (let p = e; p; p = p.parentNode) if (p.nodeType === 1 && matches(p, parts)) return p; return null; },
      focus() {}, addEventListener() {}
    };
    Object.defineProperty(e, 'id', { get() { return attrs.id || ''; }, set(v) { attrs.id = String(v); byId[String(v)] = e; } });
    Object.defineProperty(e, 'firstChild', { get() { return e.children[0] || null; } });
    Object.defineProperty(e, 'textContent', {
      get() { return text + e.children.map((c) => c.textContent).join(''); },
      set(v) { e.children.forEach((c) => { c.parentNode = null; }); e.children = []; text = String(v == null ? '' : v); }
    });
    Object.defineProperty(e, 'outerHTML', { get() {
      const t = e.tagName.toLowerCase();
      const a = (e.className ? ' class="' + esc(e.className) + '"' : '') + Object.keys(attrs).map((k) => ' ' + k + '="' + esc(attrs[k]) + '"').join('') + (e.disabled && !('disabled' in attrs) ? ' disabled' : '');
      return '<' + t + a + '>' + e.innerHTML + '</' + t + '>';
    } });
    Object.defineProperty(e, 'innerHTML', {
      get() { return esc(text) + e.children.map((c) => c.outerHTML).join(''); },
      set() { throw new Error('innerHTML への代入（打刻の画面は部品の組み立てで描く）'); }
    });
    return e;
  }
  const root = node('html');
  const doc = {
    root, byId,
    createElement: (t) => node(t),
    createTextNode: (t) => textNode(t),
    /* 画面に初めからある箱（k-panel など）は、聞かれた時に作って根に置く */
    getElementById(id) { if (!byId[id]) { const n = node('div'); n.id = id; root.appendChild(n); } return byId[id]; },
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    querySelector: (sel) => root.querySelector(sel)
  };
  return doc;
}
module.exports = { makeDoc };
