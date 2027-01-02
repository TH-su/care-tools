/*
 * app-access-calc.js — アプリの使える人（app-access.html）の「変更の記録」「メニューの試し見」「紙」の純関数（本人指示 2027-01-02・文は仮置き）
 * ════════════════════════════════════════════════════════════════
 * 通信しない・画面を触らない・端末に何も残さない。試験は check/unit/app_access_more_test.js
 * ・parseField / describe … 共通 DB の操作の記録（統合 0300 の app_access_log）の1項目「種類|前|後|残り」を読み、
 *     「どのアプリのどの区分を・どう変えたか」の1行にする。読めない項目は出さずに数える（作り話をしない）。
 * ・dbStop … 「―」にするとデータの読み書きまで止まるアプリ（給与 0287・勤怠管理 0274・受診連絡 0275）。ほかのアプリへ広げる時は代表者に聞く。
 * ・preview … 区分ごとの「今出ているメニュー」。メニューが本人の決まりから数えるのと同じ部品（su-app-gate.js の hiddenHrefs・grantHrefs と
 *     su-menu.js の withAcc・view）を渡して数える（この部品の中に別の計算を持たない）。
 * ・sheet … 紙（区分 × アプリ）の行。氏名・メールアドレスは入れない。
 */
(function (root) {
  'use strict';

  var DB_STOP = { payroll: 1, kintai: 1, 'hospital-visit': 1 };
  function dbStop(key) { return Object.prototype.hasOwnProperty.call(DB_STOP, String(key)); }

  /* メニューの定義の {{通所}} などの印は、中の語だけにして出す（画面の表の区分の名前と同じ外し方） */
  function plain(t) { return String(t == null ? '' : t).replace(/\{\{(.+?)\}\}/g, '$1'); }

  var VAL = { t: true, f: false, '-': null };
  function val(s) { return Object.prototype.hasOwnProperty.call(VAL, s) ? { ok: true, v: VAL[s] } : { ok: false }; }

  /* 1項目を読む。形が違えば null */
  function parseField(f) {
    if (typeof f !== 'string' || !f || f.length > 600) return null;
    if (f === 'reset') return { kind: 'reset' };
    if (f === 'same') return { kind: 'same' };
    var p = f.split('|');
    if (p[0] === 'more') return p.length === 2 && /^[1-9]\d{0,5}$/.test(p[1]) ? { kind: 'more', n: +p[1] } : null;
    if (p[0] === 'role' || p[0] === 'grp') {
      if (p.length < 5) return null;
      var b = val(p[1]), a = val(p[2]);
      if (!b.ok || !a.ok || !p[3]) return null;
      var key = p.slice(4).join('|');
      return key ? { kind: p[0], before: b.v, after: a.v, col: p[3], key: key } : null;
    }
    if (p[0] === 'acct') {
      if (p.length < 5) return null;
      var b2 = val(p[1]), a2 = val(p[2]);
      if (!b2.ok || !a2.ok || !p[3]) return null;
      var em = p.slice(4).join('|');
      return em ? { kind: 'acct', before: b2.v, after: a2.v, key: p[3], email: em } : null;
    }
    if (p[0] === 'who') {
      if (p.length < 4 || !p[1] || !p[2]) return null;
      var e = p.slice(3).join('|');
      return e ? { kind: 'who', before: p[1] === '-' ? null : p[1], after: p[2] === '-' ? null : p[2], email: e } : null;
    }
    return null;
  }

  function word(v, op) { return v === null ? '決まりなし' : (v ? (op ? '押せる' : '使える') : '―'); }

  /* 記録の1行（1回の保存・1回の取り消し）を、画面に出す形にする。
     names = { app(鍵) → {nm, op} か null, col(列の鍵) → 名前か '', person(メール) → 名前か '', grp(区分の鍵) → 名前か '' }
     答え: { head: 見出しの1語, lines: [文], note: 補いの文 } */
  function describe(row, names) {
    var out = { head: '', lines: [], note: '' };
    if (!row || typeof row !== 'object') return out;
    var n = names || {};
    function app(k) { var a = typeof n.app === 'function' ? n.app(k) : null; return a && a.nm ? a : { nm: '（今の表に無いアプリ）', op: false }; }
    function col(k) { var c = typeof n.col === 'function' ? n.col(k) : ''; return c || '（今は無い区分）'; }
    function who(e) { var p = typeof n.person === 'function' ? n.person(e) : ''; return p || '（今は一覧に無い人）'; }
    function grp(k) { if (k === null) return '区分なし'; var g = typeof n.grp === 'function' ? n.grp(k) : ''; return g || '（今は無い区分）'; }
    if (row.kind === 'kintai_self_device') {
      out.head = '端末の取り消し';
      var c = typeof row.n === 'number' && row.n >= 1 && Math.floor(row.n) === row.n ? row.n : 0;
      out.lines.push('退職した方の「自分の勤怠」の端末を' + (c ? ' ' + c + '台' : '') + '取り消しました。');
      return out;
    }
    if (row.kind === 'app_access') {
      out.head = '保存';
      out.note = '変えた所の記録はありません（変えた所を残す仕組みが入る前の保存です）。';
      return out;
    }
    if (row.kind !== 'app_access_diff') return out;
    out.head = '保存';
    var fs = Array.isArray(row.fields) ? row.fields : [], bad = 0, more = 0;
    fs.forEach(function (f) {
      var d = parseField(f);
      if (!d) { bad++; return; }
      if (d.kind === 'reset') { out.head = '全部を既定に戻した'; return; }
      if (d.kind === 'same') { out.note = '変わった所はありません。'; return; }
      if (d.kind === 'more') { more += d.n; return; }
      if (d.kind === 'role' || d.kind === 'grp') {
        var a = app(d.key);
        out.lines.push('「' + a.nm + '」の「' + col(d.col) + '」を ' + word(d.before, a.op) + ' → ' + word(d.after, a.op));
      } else if (d.kind === 'acct') {
        var a2 = app(d.key);
        out.lines.push(who(d.email) + ' さんだけの決まり：「' + a2.nm + '」を ' + word(d.before, a2.op) + ' → ' + word(d.after, a2.op));
      } else if (d.kind === 'who') {
        out.lines.push(who(d.email) + ' さんの区分を ' + grp(d.before) + ' → ' + grp(d.after));
      }
    });
    var tail = [];
    if (more) tail.push('ほか ' + more + ' か所（多いので省いています）');
    if (bad) tail.push('読めない記録 ' + bad + ' 件');
    if (tail.length) out.note = (out.note ? out.note + ' ' : '') + tail.join('・');
    return out;
  }

  /* 日時（日本時間）「1月2日 14:05」。読めない時は '' */
  function when(iso) {
    var t = typeof iso === 'string' ? Date.parse(iso) : NaN;
    if (!isFinite(t)) return '';
    var d = new Date(t + 9 * 3600000);
    function z(x) { return x < 10 ? '0' + x : '' + x; }
    return (d.getUTCMonth() + 1) + '月' + d.getUTCDate() + '日 ' + z(d.getUTCHours()) + ':' + z(d.getUTCMinutes());
  }

  /* 区分ごとの「今出ているメニュー」。
     G = SUAppGate・M = SUMenu・def = メニューの定義・menuCfg = メニューの設定（clean 済み・無ければ null）
     saved = 決まり {role, grp}・tier = 'office'|'field'・grp = 区分の鍵か null
     答え: [{title, tiles:[{nm, href}]}]（ボタンの無い区分は入れない）／数えられない時は null */
  function preview(G, M, def, menuCfg, saved, tier, grp) {
    try {
      if (!G || !M || !def || !Array.isArray(def.sections) || (tier !== 'office' && tier !== 'field')) return null;
      var acc = { rules: (saved && saved.role) || {}, mine: null, grp: grp || null, grpRules: (saved && saved.grp) || {} };
      var hrefs = [];
      var add = function (h) { if (typeof h === 'string' && h && hrefs.indexOf(h) < 0) hrefs.push(h); };
      (G.APPS || []).forEach(function (a) { if (!a.op) add(a.href); });
      Object.keys(acc.grpRules).forEach(add);
      if (menuCfg && Array.isArray(menuCfg.add)) menuCfg.add.forEach(function (t) { add(t && t.href); });
      def.sections.forEach(function (s) { (s && Array.isArray(s.tiles) ? s.tiles : []).forEach(function (t) { add(t && t.href); }); });
      var keep = M.KEEP || {};
      var hidden = G.hiddenHrefs(hrefs, tier, acc).filter(function (h) { return !keep[h]; });
      var v = M.view(def, M.withAcc(menuCfg || null, hidden, G.grantHrefs(tier, acc)), tier, null, null);
      if (!v || !Array.isArray(v.sections)) return null;
      var out = [];
      v.sections.forEach(function (s) {
        if (!s || !Array.isArray(s.tiles)) return;
        var tiles = s.tiles.filter(function (t) { return t && typeof t.href === 'string'; })
          .map(function (t) { return { nm: plain(t.nm || t.href), href: t.href }; });
        if (tiles.length) out.push({ title: plain(s.title), tiles: tiles });
      });
      return out;
    } catch (e) { return null; }
  }

  /* 紙の行。secs = 画面の表の行 [{title, rows:[{nm, key, app, same}]}]・cols = 表の列・cellOf(row, col) → '使える'|'―' など画面のます目の字
     答え: { cols:[名前], groups:[{title, rows:[{nm, stop, same, cells:['○'|'―']}]}], n: 行の数 } */
  function sheet(secs, cols, cellOf) {
    var groups = [], n = 0;
    (secs || []).forEach(function (s) {
      var rows = [];
      (s.rows || []).forEach(function (r) {
        if (r.app && r.app.op) return;   // 操作の許可（ボタンを押せるか）はアプリではないので紙に出さない
        var o = { nm: plain(r.nm), stop: !!(r.app && dbStop(r.app.key) && !r.same), same: r.same ? plain(r.same) : '', cells: [] };
        if (!r.same) o.cells = cols.map(function (c) { var t = cellOf(r, c); return t === '使える' ? '○' : '―'; });
        rows.push(o); n++;
      });
      if (rows.length) { groups.push({ title: plain(s.title), rows: rows }); n++; }
    });
    return { cols: cols.map(function (c) { return String(c.nm) + (c.grp ? '' : '（区分なし）'); }), groups: groups, n: n };
  }
  /* 紙の字の大きさの段（行の数から・1枚に収めるため）。0＝ふつう・1＝小さめ・2＝小さい・3＝いちばん小さい */
  function sheetSize(n) { return n <= 34 ? 0 : n <= 42 ? 1 : n <= 52 ? 2 : 3; }

  /* 退職した方に残っている端末の札の文（メニュー・su-retdev-badge.js と同じ文であることを試験で確かめる） */
  function badgeText(d) {
    function int(v) { return typeof v === 'number' && Math.floor(v) === v && v >= 1 && v <= 100000; }
    if (!d || d.ok !== true || !int(d.staff) || !int(d.devices)) return '';
    return '退職者の端末 ' + d.devices + '台（アプリの使える人で取り消す）';
  }

  var api = { DB_STOP: DB_STOP, dbStop: dbStop, parseField: parseField, describe: describe, when: when, preview: preview, sheet: sheet, sheetSize: sheetSize, badgeText: badgeText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AACalc = api;
})(typeof window !== 'undefined' ? window : this);
