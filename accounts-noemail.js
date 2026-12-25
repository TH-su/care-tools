/* Google のアカウントを持たない現場の職員の「代わりの住所」（2026-12-12 本人指示・決まりは .claude/rules/login.md）
   ════════════════════════════════════════════════════════════════
   目的: 使える人の管理で、メールアドレスの無い現場の職員を足せるようにする。許可リストの行はメールアドレスが鍵なので、
     画面が「実在しえない住所」（f- と乱数12文字 @noemail.invalid）を作って入れる。本人はこの住所を知らなくてよく、
     招待の QR か8文字の番号（accounts-enroll.js・統合 0163）だけで、自分のスマホで初めてのログインと端末の登録を済ませる。
   ★ドメインは予約済みの .invalid だけ（RFC 2606）。この住所の Google アカウントは作れないので、Google で入る道は無い。
   ★住所の頭は乱数だけ。氏名・施設名・番号から作らない（公開リポジトリ・個人情報）。
   ★画面に住所は出さない（show が「Google なし」の札と見分けの印＝乱数12文字に置き換える）。
   ★読み込むだけで効き、ほかの部品の動きには触れない。 */
(function () {
  'use strict';
  var DOMAIN = 'noemail.invalid';
  var ABC = 'abcdefghjkmnpqrstuvwxyz23456789';   // 見間違えやすい i・l・o・0・1 を使わない31字
  var SHAPE = /^f-[a-z0-9]{12}@noemail\.invalid$/;
  var LABEL = 'Google なし（招待の QR で入る）';
  // 札の後ろの見分けの印: 住所の f- の後ろ12文字。体重管理などの「記録した人」に出る住所（f-〇〇@…）と、管理の画面の行を結べるように出す（2026-12-12 反証レビュー）

  // Google なしの行か（作った形のものだけ・大文字小文字は問わない）
  function is(email) {
    return typeof email === 'string' && SHAPE.test(email.trim().toLowerCase());
  }
  // 新しい代わりの住所を作る（暗号の乱数・作れない端末では null）
  function make() {
    var c = (typeof crypto !== 'undefined' && crypto && crypto.getRandomValues) ? crypto : null;
    if (!c) return null;
    var b = new Uint8Array(12);
    c.getRandomValues(b);
    var s = '';
    for (var i = 0; i < b.length; i++) s += ABC.charAt(b[i] % ABC.length);
    return 'f-' + s + '@' + DOMAIN;
  }
  // 見分けの印（Google なしの行だけ・ほかは空）
  function mark(email) {
    return is(email) ? email.trim().toLowerCase().slice(2, 14) : '';
  }
  // 画面に出す文字: Google なしの行は札と見分けの印、それ以外はそのまま
  function show(email) {
    return is(email) ? LABEL + '・見分け ' + mark(email) : (email == null ? '' : String(email));
  }

  window.SUNoEmail = { DOMAIN: DOMAIN, LABEL: LABEL, is: is, make: make, show: show, mark: mark };
})();
