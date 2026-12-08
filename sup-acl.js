/* sup-acl.js — 消耗品管理の「誰がどの操作をできるか」の判定（2026-12-08 本人指示）
 *
 * 画面（supplies.html）と受け口（care-backend の sup-write）が、同じこの1つのファイルで決める。
 * 受け口には1バイトも変えずに写す（care-backend の tools/sup-acl-sync.mjs・指紋は check/sup-acl.json）。
 * 中身を変えたら、受け口の写しを取り直して置き直す（変えると check/unit/sup_acl_test.js が落ちて知らせる）。
 *
 * 役割は消耗品管理の GAS の中の役割の2つ:
 *   'admin' … 事務所・管理者（画面では事務所の端末の管理者の合言葉／新しい保存先では事務所・管理者のログイン）
 *   'staff' … 職員（現場の端末・現場のログイン）
 * 判定は消耗品管理の GAS の権限表（ACL）と同じ（受け口の試験が本物の GAS の表と全部の操作で比べる）。
 *   ・価格改定（addPrice・repriceMoves）・価格の取消（voidPrice）・締め（setClosedMonths）と、品目・設定・明細のメモの書き換えは事務所・管理者だけ
 *   ・入出庫の取消（voidMove）は、職員は当日の「個数で数える品目」の入庫・出庫だけ（staffCanVoidMove）
 * 読み込めるだけで何も書かない・通信しない・端末に残さない。
 */
(function (root) {
  'use strict';
  var VERSION = '2026-12-08';

  /* 事務所・管理者だけ（GAS の ACL で staff:false の操作） */
  var OFFICE_ONLY = ['listPrices', 'saveItem', 'addPrice', 'voidPrice', 'setProfiles', 'repriceMoves',
    'setNote', 'setCategories', 'setDefaults', 'setClosedMonths'];
  /* 職員もできる（GAS の ACL で staff:true の操作・中身の条件は GAS と staffCanVoidMove が見る） */
  var ANY = ['list', 'addMoves', 'voidMove', 'listMoves'];

  function has(list, v) { for (var i = 0; i < list.length; i++) if (list[i] === v) return true; return false; }

  /* ログインの役割（res_whoami の role）→ この判定の役割。分からない役割は null（使えない） */
  function roleOfLogin(loginRole) {
    if (loginRole === 'admin' || loginRole === 'office') return 'admin';
    if (loginRole === 'field') return 'staff';
    return null;
  }

  /* その役割でその操作ができるか。知らない操作・知らない役割は false */
  function allow(role, action) {
    var a = String(action == null ? '' : action);
    if (role === 'admin') return has(OFFICE_ONLY, a) || has(ANY, a);
    if (role === 'staff') return has(ANY, a);
    return false;
  }

  /* 職員が入出庫の記録を取り消せるか（取り消し済み・締めた月は、ここより前に呼ぶ側が見る＝GAS と同じ順）。
     o: { move: {type, date}, item: {billType}, today: 'YYYY-MM-DD' } */
  function staffCanVoidMove(o) {
    o = o || {};
    var m = o.move || {}, it = o.item || null;
    if (!it || it.billType !== 'unit') return false;
    if (m.type !== 'in' && m.type !== 'out') return false;
    var d = String(m.date == null ? '' : m.date).trim();
    return /^\d{4}-\d{2}-\d{2}$/.test(d) && d === String(o.today == null ? '' : o.today);
  }

  var api = {
    VERSION: VERSION,
    OFFICE_ONLY: OFFICE_ONLY.slice(),
    ANY: ANY.slice(),
    roleOfLogin: roleOfLogin,
    allow: allow,
    staffCanVoidMove: staffCanVoidMove
  };
  if (typeof module === 'object' && module && module.exports) module.exports = api;
  if (root) root.SupAcl = api;
})(typeof globalThis !== 'undefined' ? globalThis : (typeof window !== 'undefined' ? window : this));
