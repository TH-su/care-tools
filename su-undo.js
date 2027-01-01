/* su-undo.js — Command＋Z（Windows は Ctrl＋Z）で、画面に今ある「元に戻す」のボタンを押す（2027-01-01 本人指示）
 *
 * 何をするか: 読み込みの行の data-undo に書いたボタン（CSS の書き方・カンマ区切り）のうち、今、人が押せる物を1つ選び、代わりに押す。
 *   例 <script src="su-undo.js?v=2027-01-01" data-undo="#b-undo"></script>
 *   aria-modal の無い窓がある画面は、data-block にその窓の書き方を足す（例 data-block=".modal"・無くてもよい）。開いている間は、画面の外のボタンを押さない。
 *   直前の1件だけを戻すボタンは、data-undo-fresh にも書く（data-undo の一部・無くてもよい）。出た後に別の操作（押す・打つ）があったら、キーでは押さない
 *   （キーは「直前にした事」を戻す物なので、前の操作が戻るのを防ぐ。ボタンは今までどおり効く。同じ要素を使い回す画面では、下の renew で知らせるまでキーが効かない）。
 *   同じ要素を使い回して出し直す画面は、出す所で SUUndo.renew(ボタン) を呼ぶ（新しく出た物として扱う）。
 *   応答を待ってからボタンを出す画面は、操作の頭で SUUndo.seq()（人の操作を数える番号）を取り、出す時に進んでいたらボタンに data-undo-skip を付ける。付いた物はキーでは押さない。
 * 何をしないか（CLAUDE.md §2-6 共通部品の決まり）:
 *   - 新しい履歴は持たない。戻す中身・確かめの窓・知らせは、ボタン自身の今ある処理に任せる
 *   - 入力欄の中では動かない（ブラウザの文字の取り消しに任せ、既定の動きも止めない）
 *   - 押せるボタンが無い時・上に窓や覆いが載っている時は何もしない（既定の動きも止めない）
 *   - 端末に何も書かない・通信しない。例外を外に出さない。二重に読み込んでも1つしか動かない
 * su-dialog.js の窓が出ている間のキーは、あちらが window の capture で先に止めるので、ここには届かない（こちらは bubble で受ける）。 */
(function () {
  'use strict';
  try {
    if (window.SUUndo) return;
    var me = document.currentScript;   // 読み込みの時だけ取れる（キーの時には null）
    function listOf(name) {
      return String((me && me.getAttribute(name)) || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
    }
    var SELECTORS = listOf('data-undo'), BLOCKS = listOf('data-block'), FRESH = listOf('data-undo-fresh');
    var stale = FRESH.length ? new WeakSet() : null;   // 出た後に別の操作があったボタン
    var count = 0;   // 人の操作の数（fresh の指定がある画面だけ）

    function found(list) {
      var out = [];
      list.forEach(function (s) {
        try {
          Array.prototype.forEach.call(document.querySelectorAll(s), function (el) { if (out.indexOf(el) < 0) out.push(el); });
        } catch (e) { /* 読めない書き方は飛ばし、ほかの物は使う */ }
      });
      return out.sort(function (a, b) { return (a.compareDocumentPosition(b) & 4) ? -1 : 1; });   // 4＝b が後ろ
    }
    function drawn(el) {
      if (!el.isConnected || el.closest('[hidden]') || !el.getClientRects().length) return false;
      var c = getComputedStyle(el);
      return c.visibility !== 'hidden' && c.display !== 'none';
    }
    function windowOpen(btn) {
      return !!document.querySelector('dialog[open]')
        || Array.prototype.some.call(document.querySelectorAll('[aria-modal="true"]'), drawn)
        || found(BLOCKS).some(function (w) { return !w.contains(btn) && drawn(w); });   // ボタンを中に含む窓は、覆いではないので数えない
    }
    function pick() {
      var onTop = null, away = null;
      try {
        found(SELECTORS).forEach(function (el) {
          if (el.disabled || el.hasAttribute('data-undo-skip') || (stale && stale.has(el)) || !drawn(el)) return;
          var r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
          if (x < 0 || y < 0 || x >= window.innerWidth || y >= window.innerHeight) { away = el; return; }
          var hit = document.elementFromPoint(x, y);
          if (hit && el.contains(hit)) onTop = el;   // 上に窓や覆いが載っている物は外す
        });
        if (onTop) return onTop;
        return away && !windowOpen(away) ? away : null;
      } catch (e) { return null; /* 確かめられない時は押さない */ }
    }
    function typing(el) {
      return !!el && (/^(INPUT|TEXTAREA|SELECT)$/.test(String(el.tagName).toUpperCase()) || el.isContentEditable === true);
    }
    function undoKey(e) { return (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && String(e.key).toLowerCase() === 'z'; }
    /* 操作の時点で出ている物だけを古いとする。ボタンを出した操作そのものの時は、まだ出ていないので古くならない */
    function age(e) {
      try {
        if (e.isTrusted === false) return;   // 画面が自分で出した出来事（戻す処理が欄に値を入れた時など）は、人の操作ではない
        if (e.type === 'keydown' && (undoKey(e) || /^(Meta|Control|Shift|Alt)$/.test(e.key))) return;
        count++;
        found(FRESH).forEach(function (el) { if (!el.disabled && drawn(el) && !el.contains(e.target)) stale.add(el); });
      } catch (err) { /* 確かめられなくても、画面の操作は止めない */ }
    }
    if (stale) ['pointerdown', 'keydown', 'input', 'compositionstart'].forEach(function (t) { document.addEventListener(t, age, true); });
    document.addEventListener('keydown', function (e) {
      try {
        if (!undoKey(e)) return;
        if (e.isComposing || e.repeat || e.defaultPrevented) return;
        if (typing(e.target) || typing(document.activeElement)) return;
        var btn = pick();
        if (!btn) return;
        e.preventDefault();
        btn.click();
      } catch (err) { /* キーが効かなくても、ボタンは今までどおり押せる */ }
    });
    window.SUUndo = { pick: pick, seq: function () { return count; }, renew: function (el) { if (stale && el) stale.delete(el); } };
  } catch (e) { /* この部品が動かなくても画面は動く */ }
})();
