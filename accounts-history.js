/*
 * accounts-history.js — 使える人の管理（accounts.html）の「取り消しと2段階認証の記録」（2026-12-06 本人指示・care-backend 統合 0163）
 * ════════════════════════════════════════════════════════════════
 * 1. 管理者の画面が開いた時（accounts.js の start）に show() が呼ばれ、データベースの account_history を1回読む。「読み直す」でもう一度読む
 * 2. 1件1行で、いつ・何をした（QR・招待を出した／端末を登録した・招待で初めてログインした／取り消した／2段階認証を外す依頼・承認・取り下げ・期限切れ）・
 *    誰に・誰が・承認した人（2段階認証を外した時だけ）を出す。自動の取り消しは理由（アカウントの変更・180日使わなかった）を出し、人は出さない
 * ★読めるかどうかはデータベース（管理者＋2段階認証＝aal2 でなければ 42501）が決める。この画面は見せ方だけ。
 * ★データベースにまだ口が無い時（0163 の前）は「まだ使えません」と出すだけ（ほかの欄は今までどおり）。
 * ★端末には何も残さない。表示はすべて textContent。番号・ハッシュはデータベースが返さない。
 */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var KIND = {
    issue: '端末登録の QR を出した',
    invite: '招待を出した',
    bound: '端末を登録した',
    'invite-used': '招待で初めてログインし、端末を登録した',
    revoke: '端末・QR を取り消した',
    'mfa-request': '2段階認証を外す依頼を出した',
    'mfa-approve': '2段階認証を外した（承認）',
    'mfa-cancel': '2段階認証を外す依頼を取り下げた',
    'mfa-expire': '2段階認証を外す依頼が期限切れ（24時間）'
  };
  var WHY = { admin: '', account: 'アカウントの変更で自動', idle: '180日使わなかったので自動', unknown: '自動' };
  var ROLE = { field: '現場', office: '事務所', admin: '管理者' };
  var DEV = { field: '現場の端末', office: '事務所PC' };
  var busy = false;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function note(text, kind) {
    var m = $('hi-msg');
    if (!m) return;
    m.className = 'msg ' + (text ? kind || 'ng' : '');
    m.textContent = text || '';
  }
  function missing(err) {
    var c = err && err.code, m = String(err && err.message || '');
    return c === 'PGRST202' || c === '42883' || /could not find the function|does not exist/i.test(m);
  }
  function friendly(err) {
    var code = err && err.code;
    var m = String(err && err.message || err || '');
    if (code === '42501' || /permission denied/i.test(m)) return 'この記録を見る権限がありません。管理者として2段階認証まで済んでいるか確かめてください。';
    if (/failed to fetch|network|load failed/i.test(m)) return '通信できませんでした。電波・Wi-Fi を確かめてから「読み直す」を押してください。';
    return '記録を読めませんでした。少し待ってから「読み直す」を押してください。';
  }
  function fmt(iso) {
    var d = new Date(iso);
    if (!iso || isNaN(d)) return '';
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function who(label, email) {
    var l = typeof label === 'string' ? label : '';
    var e = typeof email === 'string' ? email : '';
    if (e && window.SUNoEmail) e = window.SUNoEmail.show(e);   // Google なしの代わりの住所は札にする（2026-12-12）
    if (l && e) return l + '（' + e + '）';
    return l || e || '';
  }

  /* 1件を1行にする（純粋に組み立てるだけ・試験から呼ぶ） */
  function line(r) {
    var li = el('li');
    var left = el('div');
    var head = KIND[r.kind] || '記録';
    left.appendChild(el('div', 'nm', head));
    var target = who(r.targetLabel, r.target);
    if (target) {
      var tl = '対象: ' + target;
      if (r.kind && r.kind.indexOf('mfa-') === 0 && ROLE[r.deviceRole]) tl += '・' + ROLE[r.deviceRole];
      left.appendChild(el('div', 'em', tl));
    }
    var tags = el('div', 'tags');
    tags.appendChild(el('span', 'tag', fmt(r.at)));
    if (r.kind === 'revoke') {
      var why = Object.prototype.hasOwnProperty.call(WHY, r.why) ? WHY[r.why] : WHY.unknown;
      if (r.why === 'admin' && r.by) tags.appendChild(el('span', 'tag', '取り消した人: ' + who(r.byLabel, r.by)));
      else tags.appendChild(el('span', 'tag', why || WHY.unknown));
    } else if (r.kind === 'mfa-approve') {
      if (r.by) tags.appendChild(el('span', 'tag', '依頼した人: ' + who(r.byLabel, r.by)));
      tags.appendChild(el('span', 'tag', '承認した人: ' + (who(r.approverLabel, r.approver) || '分かりません')));
      if (typeof r.factorsRemoved === 'number') tags.appendChild(el('span', 'tag', r.factorsRemoved > 0 ? '外した数 ' + r.factorsRemoved : '外すものはありませんでした'));
    } else if (r.kind === 'mfa-request') {
      if (r.by) tags.appendChild(el('span', 'tag', '依頼した人: ' + who(r.byLabel, r.by)));
    } else if (r.kind === 'mfa-cancel') {
      if (r.by) tags.appendChild(el('span', 'tag', '取り下げた人: ' + who(r.byLabel, r.by)));
    } else if (r.kind === 'issue' || r.kind === 'invite') {
      if (r.by) tags.appendChild(el('span', 'tag', '出した人: ' + who(r.byLabel, r.by)));
    }
    if (r.kind && r.kind.indexOf('mfa-') !== 0) {
      if (r.deviceLabel) tags.appendChild(el('span', 'tag', '呼び名: ' + r.deviceLabel));
      if (DEV[r.deviceRole]) tags.appendChild(el('span', 'tag', DEV[r.deviceRole]));
    }
    left.appendChild(tags);
    li.appendChild(left);
    return li;
  }

  function render(rows) {
    var ul = $('hi-list');
    if (!rows.length) { ul.replaceChildren(el('li', 'muted', 'まだ記録はありません。')); return; }
    ul.replaceChildren.apply(ul, rows.map(line));
  }

  async function reload() {
    if (busy) return;
    busy = true;
    var btn = $('b-hi-reload');
    if (btn) btn.disabled = true;
    note('');
    try {
      var r = await SUAuth.client().rpc('account_history', {});
      if (r.error) throw r.error;
      var j = r.data;
      if (!j || j.ok !== true || !Array.isArray(j.rows)) throw new Error('bad shape');
      render(j.rows.filter(function (x) { return x && typeof x === 'object'; }));
    } catch (e) {
      $('hi-list').replaceChildren();
      note(missing(e) ? 'まだ使えません（データベースの準備が済んでいません）。' : friendly(e), 'warn');
    } finally {
      busy = false;
      if (btn) btn.disabled = false;
    }
  }

  function show() {
    var sec = $('sec-history');
    if (!sec) return Promise.resolve();
    sec.hidden = false;
    return reload();
  }

  var b = $('b-hi-reload');
  if (b) b.addEventListener('click', function () { reload(); });
  window.SUAccountsHistory = { show: show, _line: line };
})();
