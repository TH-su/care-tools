/* fam-contact-pick.js — 事故報告書・受診連絡の「家族への連絡」の候補の箱（2026-12-13 本人指示・文と位置は仮置き）
 *
 * 使い方: var p = FamContactPick.mount(箱の要素, {
 *     read: function (body) { return 画面の入居者マスタの読み取り（SUResRead.call を通す）; },
 *     residentId: function () { return 今開いている方の番号（無ければ空）; },
 *     field: function () { return 現場の端末か; },
 *     onPick: function (c, text) { 選んだ時（c は候補・text は電話番号を入れない1行の文） },
 *     note: function (where, e) { su-errors への記録 },
 *     pickLabel: 'この方に連絡した'  // ボタンの文
 *   });
 *   p.reset()  … 開いている方が変わった時（読んだ候補を捨て、遅れて届いた答えも捨てる）
 *
 * 約束:
 *  - 入居者マスタの家族の欄は、人が「家族の連絡の順番を見る」を押した時だけ読む（getSection の family・開いた記録は D だけ）。
 *  - 読んだ家族の欄・候補はこの箱のメモリだけ。端末（localStorage・sessionStorage）に残さない・console に出さない。
 *  - 電話番号は候補の行にだけ出す。onPick へ渡す文（text）には入れない（保存・一覧・紙へ出さない）。
 *  - 現場の端末では読まない（箱に断りの1行だけ出す）。箱は画面だけで印刷しない（fam-contact-pick.css）。
 */
(function (root) {
  'use strict';
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function telHref(p) { var d = String(p || '').replace(/[^0-9+]/g, ''); return d.length >= 3 ? 'tel:' + d : ''; }

  function mount(box, o) {
    var C = root.FamContactCalc, gen = 0, S = { st: 'idle', cands: [], rid: '' };
    if (!box) return { reset: function () {} };
    box.classList.add('fcp');
    function note(w, e) { try { if (o && typeof o.note === 'function') o.note(w, e); } catch (_e) { /* 記録の失敗は止めない */ } }
    function rid() { try { return String((o && o.residentId && o.residentId()) || ''); } catch (e) { return ''; } }
    function field() { try { return !!(o && o.field && o.field()); } catch (e) { return true; } }

    function paint() {
      var h = '<div class="fcp-hd"><span class="fcp-tt">入居者マスタの家族の連絡の順番</span>';
      if (S.st !== 'loading') h += '<button type="button" class="fcp-btn" data-fcp="load">' + (S.st === 'ready' ? '読み直す' : '家族の連絡の順番を見る') + '</button>';
      h += '</div>';
      if (S.st === 'idle') h += '<p class="fcp-note">押すと、入居者マスタの家族の欄から連絡の順番（1〜3）の候補を出します。電話番号はこの欄にだけ出し、報告には入りません。</p>';
      else if (S.st === 'nores') h += '<p class="fcp-note">先に入居者を選んでください。</p>';
      else if (S.st === 'field') h += '<p class="fcp-note">この端末では家族の欄を読みません（事務所のパソコンで開いてください）。</p>';
      else if (S.st === 'loading') h += '<p class="fcp-note" role="status">読み込んでいます…</p>';
      else if (S.st === 'ng') h += '<p class="fcp-ng" role="alert">⚠ 家族の欄を読めませんでした。' + esc(S.msg || '少し待ってから「家族の連絡の順番を見る」をもう一度押してください。') + '</p>';
      else if (S.st === 'ready') {
        if (!S.cands.length) h += '<p class="fcp-note">入居者マスタの家族の欄に、まだ誰も入っていません。</p>';
        else {
          if (S.undecided) h += '<p class="fcp-warn" role="status">⚠ 連絡の順番（1番）が決まっていません。入居者マスタの編集画面の家族の欄で決めてください。</p>';
          h += '<ul class="fcp-list">';
          S.cands.forEach(function (c, i) {
            var tel = c.phone ? (telHref(c.phone) ? '<a class="fcp-tel" href="' + esc(telHref(c.phone)) + '">📞 ' + esc(c.phone) + '</a>' : '<span class="fcp-tel">📞 ' + esc(c.phone) + '</span>') : '<span class="fcp-tel fcp-none">電話の記載なし</span>';
            h += '<li class="fcp-row"><div class="fcp-who"><span class="fcp-ord' + (c.order ? '' : ' fcp-noord') + '">' + (c.order ? esc(c.order) + '番' : '順番なし') + '</span>' +
                 '<span class="fcp-name">' + esc([c.relation, c.name].filter(Boolean).join(' ') || '（氏名なし）') + (c.kp ? '<span class="fcp-kp">KP</span>' : '') + '</span></div>' +
                 '<div class="fcp-meta"><span>つながりやすい時間帯：' + esc(c.time || '—') + '</span><span>連絡の方法：' + esc(c.method || '—') + '</span>' + tel + '</div>' +
                 '<button type="button" class="fcp-btn fcp-pick" data-fcp="pick" data-i="' + i + '">' + esc((o && o.pickLabel) || 'この方を選ぶ') + '</button></li>';
          });
          h += '</ul>';
        }
      }
      box.innerHTML = h;
    }

    function load() {
      var my = ++gen, id = rid();
      if (!id) { S = { st: 'nores', cands: [], rid: '' }; paint(); return; }
      if (field()) { S = { st: 'field', cands: [], rid: id }; paint(); return; }
      if (!C || !o || typeof o.read !== 'function') { S = { st: 'ng', cands: [], rid: id, msg: 'ページを読み込み直してください。' }; paint(); return; }
      S = { st: 'loading', cands: [], rid: id }; paint();
      Promise.resolve().then(function () { return o.read({ action: 'getSection', id: id, section: 'family' }); }).then(function (d) {
        if (my !== gen || field() || rid() !== id) return;
        var sec = d && d.section;
        if (!sec || typeof sec !== 'object' || String(sec.id) !== id) throw new Error('shape');
        var fam = Array.isArray(sec.family) ? sec.family : [];
        S = { st: 'ready', rid: id, cands: C.cands(fam), undecided: C.undecided(fam) };
        paint();
      }).catch(function (e) {
        if (my !== gen) return;
        note('家族の連絡の順番', e);
        S = { st: 'ng', cands: [], rid: id, msg: e && (e.accText || e.hvText) ? (e.accText || e.hvText) : '' };
        paint();
      });
    }

    box.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest ? ev.target.closest('[data-fcp]') : null;
      if (!b || !box.contains(b)) return;
      var a = b.getAttribute('data-fcp');
      if (a === 'load') { load(); return; }
      if (a === 'pick') {
        var c = S.cands[+b.getAttribute('data-i')];
        if (!c || S.st !== 'ready' || S.rid !== rid()) { reset(); return; }   // 方が変わった後の押し間違いは捨てる
        try { if (o && typeof o.onPick === 'function') o.onPick({ order: c.order, name: c.name, relation: c.relation, time: c.time, method: c.method }, C.pickText(c)); }
        catch (e) { note('家族の連絡の順番を選ぶ', e); }
      }
    });
    function reset() { gen++; S = { st: 'idle', cands: [], rid: '' }; paint(); }
    paint();
    return { reset: reset, state: function () { return S.st; } };
  }

  root.FamContactPick = { mount: mount };
})(typeof window !== 'undefined' ? window : this);
