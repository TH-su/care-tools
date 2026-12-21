/* 勤務表の解析の部品（shift-parse.js）が読めたかの確かめ（2026-12-05）。build.sh・build-analyzer.sh が画面のスクリプトの先頭に入れる。
 * 部品が読めない（通信が切れた・古い控えが残った）まま進むと、勤務の時間・常勤換算が数えられず、画面の途中で黙って止まる。
 * その時は画面の上に職員向けの1文を出し、ここで止める（保存・同期は始めない）。読めていれば何もしない。 */
if (!window.ShiftSymbols || !window.ShiftTimecalc || !window.ShiftAggregate) {
  (function () {
    var MSG = '勤務表の計算の部品を読み込めませんでした。通信状況を確かめてから、ページを読み込み直してください。';
    try {
      var box = document.createElement('div');
      box.id = 'shiftParseMissing';
      box.setAttribute('role', 'alert');
      box.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#c0392b;color:#fff;padding:12px 16px;font-size:16px;line-height:1.5';
      box.textContent = MSG;
      (document.body || document.documentElement).appendChild(box);
    } catch (e) { /* 出せなくても下で止める */ }
    throw new Error(MSG);
  })();
}
/* ===== src/logic/lzstring.js ===== */
/* lzstring.js — LZ-String v1.4.4 (minified) localStorage圧縮用
 * compressToUTF16 / decompressFromUTF16 のみ store.js から使用。
 * 旧Safari互換: ES3級・依存ゼロ。JSON文字列をUTF-16安全な文字列へ圧縮し
 * localStorage実効容量を約4〜5倍に拡張する（排泄記録アプリ haiben-record と同一版）。 */
var LZString=function(){var o=String.fromCharCode,n="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz+/=",e="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-$",t={},i={compressToBase64:function(o){if(null==o)return"";var r=i._compress(o,6,function(o){return n.charAt(o)});switch(r.length%4){default:case 0:return r;case 1:return r+"===";case 2:return r+"==";case 3:return r+"="}},decompressFromBase64:function(r){return null==r?"":""==r?null:i._decompress(r.length,32,function(e){return s(n,r.charAt(e))})},compressToUTF16:function(n){return null==n?"":i._compress(n,15,function(n){return o(n+32)})+" "},decompressFromUTF16:function(r){return null==r?"":""==r?null:i._decompress(r.length,16384,function(o){return r.charCodeAt(o)-32})},compress:function(r){return i._compress(r,16,function(r){return o(r)})},_compress:function(o,r,n){if(null==o)return"";var e,t,i,s={},u={},a="",p="",c="",l=2,f=3,h=2,d=[],m=0,v=0;for(i=0;i<o.length;i+=1)if(a=o.charAt(i),Object.prototype.hasOwnProperty.call(s,a)||(s[a]=f++,u[a]=!0),p=c+a,Object.prototype.hasOwnProperty.call(s,p))c=p;else{if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;h>e;e++)m<<=1,v==r-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;8>e;e++)m=m<<1|1&t,v==r-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;h>e;e++)m=m<<1|t,v==r-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;16>e;e++)m=m<<1|1&t,v==r-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}l--,0==l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;h>e;e++)m=m<<1|1&t,v==r-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;l--,0==l&&(l=Math.pow(2,h),h++),s[p]=f++,c=String(a)}if(""!==c){if(Object.prototype.hasOwnProperty.call(u,c)){if(c.charCodeAt(0)<256){for(e=0;h>e;e++)m<<=1,v==r-1?(v=0,d.push(n(m)),m=0):v++;for(t=c.charCodeAt(0),e=0;8>e;e++)m=m<<1|1&t,v==r-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}else{for(t=1,e=0;h>e;e++)m=m<<1|t,v==r-1?(v=0,d.push(n(m)),m=0):v++,t=0;for(t=c.charCodeAt(0),e=0;16>e;e++)m=m<<1|1&t,v==r-1?(v=0,d.push(n(m)),m=0):v++,t>>=1}l--,0==l&&(l=Math.pow(2,h),h++),delete u[c]}else for(t=s[c],e=0;h>e;e++)m=m<<1|1&t,v==r-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;l--,0==l&&(l=Math.pow(2,h),h++)}for(t=2,e=0;h>e;e++)m=m<<1|1&t,v==r-1?(v=0,d.push(n(m)),m=0):v++,t>>=1;for(;;){if(m<<=1,v==r-1){d.push(n(m));break}v++}return d.join("")},decompress:function(o){return null==o?"":""==o?null:i._decompress(o.length,32768,function(r){return o.charCodeAt(r)})},_decompress:function(n,e,t){var s,u,a,p,c,l,f,h=[],d=4,m=4,v=3,w="",b=[],g={val:t(0),position:e,index:1};for(s=0;3>s;s+=1)h[s]=s;for(a=0,c=Math.pow(2,2),l=1;l!=c;)p=g.val&g.position,g.position>>=1,0==g.position&&(g.position=e,g.val=t(g.index++)),a|=(p>0?1:0)*l,l<<=1;switch(a){case 0:for(a=0,c=Math.pow(2,8),l=1;l!=c;)p=g.val&g.position,g.position>>=1,0==g.position&&(g.position=e,g.val=t(g.index++)),a|=(p>0?1:0)*l,l<<=1;f=o(a);break;case 1:for(a=0,c=Math.pow(2,16),l=1;l!=c;)p=g.val&g.position,g.position>>=1,0==g.position&&(g.position=e,g.val=t(g.index++)),a|=(p>0?1:0)*l,l<<=1;f=o(a);break;case 2:return""}for(h[3]=f,u=f,b.push(f);;){if(g.index>n)return"";for(a=0,c=Math.pow(2,v),l=1;l!=c;)p=g.val&g.position,g.position>>=1,0==g.position&&(g.position=e,g.val=t(g.index++)),a|=(p>0?1:0)*l,l<<=1;switch(f=a){case 0:for(a=0,c=Math.pow(2,8),l=1;l!=c;)p=g.val&g.position,g.position>>=1,0==g.position&&(g.position=e,g.val=t(g.index++)),a|=(p>0?1:0)*l,l<<=1;h[m++]=o(a),f=m-1,d--;break;case 1:for(a=0,c=Math.pow(2,16),l=1;l!=c;)p=g.val&g.position,g.position>>=1,0==g.position&&(g.position=e,g.val=t(g.index++)),a|=(p>0?1:0)*l,l<<=1;h[m++]=o(a),f=m-1,d--;break;case 2:return b.join("")}if(0==d&&(d=Math.pow(2,v),v++),h[f])w=h[f];else{if(f!==m)return null;w=u+u.charAt(0)}b.push(w),h[m++]=u+w.charAt(0),d--,u=w,0==d&&(d=Math.pow(2,v),v++)}}};function s(o,r){if(!t[o]){t[o]={};for(var n=0;n<o.length;n++)t[o][o.charAt(n)]=n}return t[o][r]}return i}();
if(typeof window!=='undefined')window.LZString=LZString;
/* テスト用にCommonJSでも公開（ブラウザ動作には影響しない） */
if(typeof module!=='undefined'&&module.exports){module.exports=LZString;}
/* ===== src/logic/esc.js ===== */
/* esc.js — 画面へ文字を差し込む時のエスケープ（純粋関数・2026-10-14）
 *
 * 背景（代表者の依頼）:
 *   同じ中身の esc() が grid・master・requests・official・freee_ui・facility の6か所と、app.js の escText の計7か所にあり、
 *   ' を書き換えるのは escText だけだった。ここ1か所にまとめ、各画面は呼ぶだけにする（ids.js の newStaffId と同じ作法）。
 *
 * 書き換える文字: & < > " ' の5つ。属性値（"…"）にもテキストにも使える。表示時には元の文字に戻るので見た目は変わらない。
 * null・undefined は空文字にする（今までの7か所と同じ）。
 */
(function () {
  'use strict';
  var MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[&<>"']/g, function (c) { return MAP[c]; });
  }
  var api = { esc: esc };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftEsc = api;
})();
/* ===== src/logic/devicerole.js ===== */
/* devicerole.js — 端末の役割（事務所PC／現場端末）で止める操作を決める（純粋関数・2026-10-14 代表者の依頼）
 *
 * 役割は週間計画（care-schedule.html）・入居者マスタなどと同じ共有キー su_device_role を【読むだけ】（書かない＝設定は接続設定の画面）。
 *   'field' の時だけ現場端末。無い・読めない・ほかの値は事務所PC（既知の値だけを信じる）。
 * 週間計画は現場端末で起動ごと止めるが、シフト作成は現場でも見る・書くので、起動は止めず次の操作だけを止める（画面からも隠す）:
 *   lock          月のロック（🔒 この月を確定）
 *   confirm       編集用シフトの確定（✓ この編集用を確定＝予定（確定版）を書き換える）
 *   cells         複数のマスをまとめて消す（1マスずつは消せる）
 *   draftDelete   編集用シフトの削除（タブの ×）
 *   staffDelete   職員の削除（マスタ）
 *   symbolDelete  記号の削除（マスタ）
 *   sync          同期先（GAS の URL・合言葉）の変更
 *   tokutei       特定事業所加算の人の要件（過去の月の勤務表をまとめて読み、氏名つきの表を出す・2026-10-16）
 *   svcUsers      行政提出の一覧表の前3か月の利用者数の保存（設定を書き換える・2026-10-16）
 *   backupExport  全データの書き出し（JSON。職員の氏名・資格・勤務表を丸ごと端末へ落とす・2026-10-17 改善プロンプト第2弾の7）
 *   freeeCsv      freee 用の CSV の出力（職員の氏名・従業員コードつき・同上）
 *   monthExport   月の受け渡しの書き出し（1か月分の勤務を端末へ落とす・2026-11-05）
 *   monthImport   月の受け渡しの取り込み（編集用を新しく作る・同上）
 */
(function () {
  'use strict';
  var DEVICE_KEY = 'su_device_role';
  var MSG = {
    lock: '現場の端末では、月のロック（確定）は変えられません。事務所のパソコンで操作してください',
    confirm: '現場の端末では、編集用シフトを確定できません。事務所のパソコンで操作してください',
    cells: '現場の端末では、複数のマスをまとめて消せません。1マスずつ消してください',
    draftDelete: '現場の端末では、編集用シフトを削除できません。事務所のパソコンで操作してください',
    staffDelete: '現場の端末では、職員を削除できません。事務所のパソコンで操作してください',
    symbolDelete: '現場の端末では、記号を削除できません。事務所のパソコンで操作してください',
    sync: '現場の端末では、同期先を変えられません。事務所のパソコンで設定してください',
    tokutei: '現場の端末では、特定事業所加算の人の要件は数えません。事務所のパソコンで操作してください',
    svcUsers: '現場の端末では、利用者数を保存できません。事務所のパソコンで操作してください',
    backupExport: '現場の端末では、全データの書き出しはできません。事務所のパソコンで操作してください',
    freeeCsv: '現場の端末では、freee用のCSVは出せません。事務所のパソコンで操作してください',
    monthExport: '現場の端末では、月の書き出しはできません。事務所のパソコンで操作してください',
    monthImport: '現場の端末では、月の取り込みはできません。事務所のパソコンで操作してください'
  };
  function readRole(ls) {
    try { return (ls && ls.getItem(DEVICE_KEY)) === 'field' ? 'field' : 'office'; } catch (e) { return 'office'; }
  }
  /* role の端末で action を止めるか。cells は消すマスの数（2つ以上で止める） */
  function blocks(role, action, n) {
    if (role !== 'field') return false;
    if (action === 'cells') return Number(n) > 1;
    return Object.prototype.hasOwnProperty.call(MSG, action);
  }
  function message(action) { return Object.prototype.hasOwnProperty.call(MSG, action) ? MSG[action] : ''; }

  var api = { DEVICE_KEY: DEVICE_KEY, readRole: readRole, blocks: blocks, message: message };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftDevice = api;
})();
/* ===== src/logic/ids.js ===== */
/* ids.js — 職員 ID の作り方と点検・部品探しの安全な書き方（純粋関数・2026-10-11）
 *
 * 背景（監査10月版 第2版 シフト作成 第1手）:
 *   職員 ID を作る関数が master.js（newId）と facility.js（genId）の2か所にあり、同期・バックアップ・名簿の取り込みで
 *   受け取った ID の形を誰も確かめていなかった。シフト表のマスや下書きのタブを探す querySelector は、ID を
 *   そのまま "…[data-sid=\"" + id + "\"]" と組み込んでいたので、引用符などが混ざると探し方が壊れていた。
 *
 * 方針:
 *   ・作る ID はここ1か所（newStaffId）。形は今までと同じ（'s'＋時刻36進＋乱数4桁）
 *   ・決まった形＝英数字・_・- だけ（監査の指定どおり長さの上限は付けない）。外れていても、データは消さずに残す（2026-10-11 本人裁定）。
 *     見つけた件数を画面と記録で知らせるだけ（ID そのものは記録に残さない＝名前が入っていることがあるため）
 *   ・部品探しで引用符の中に入れる値は cssAttr で包む（" と \ と改行だけを書き換える。普通の ID は1文字も変わらない）
 */
(function () {
  'use strict';
  var STAFF_ID_RE = /^[A-Za-z0-9_-]+$/;

  function newStaffId() {
    return 's' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }
  function isValidStaffId(id) {
    return typeof id === 'string' && STAFF_ID_RE.test(id);
  }
  /* 職員の配列のうち、形の違う ID の数（id の無い行・空の行は数えない＝別の守りが扱う） */
  function countInvalidStaffIds(list) {
    if (Object.prototype.toString.call(list) !== '[object Array]') return 0;
    var n = 0;
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (!s || typeof s !== 'object' || s.id === undefined || s.id === null || s.id === '') continue;
      if (!isValidStaffId(s.id)) n++;
    }
    return n;
  }
  /* querySelector の "…" の中に入れる値。CSS の文字列の書き方で " \ 改行 だけを書き換える */
  function cssAttr(v) {
    return String(v === undefined || v === null ? '' : v)
      .replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n|\r/g, '\\a ').replace(/\f/g, '\\c ');   /* 改ページも CSS では改行扱い */
  }

  var api = {
    STAFF_ID_RE: STAFF_ID_RE,
    newStaffId: newStaffId,
    isValidStaffId: isValidStaffId,
    countInvalidStaffIds: countInvalidStaffIds,
    cssAttr: cssAttr
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftIds = api;
})();
/* ===== src/logic/importers.js ===== */
/* importers.js — 希望休TSV取込・職員マスタTSV取込（コピペ方式） */
(function () {
  'use strict';

  /* 氏名正規化: 全半角スペース除去 */
  function normalizeName(name) {
    if (!name) return '';
    return String(name).replace(/[\s　]+/g, '');
  }

  /* 取込時に除外する姓（フォームのダミー回答等）。**この既定は必ず空のまま**にすること＝
   * 公開される dist/shift-app.html に氏名の文字列を載せないための一線（過去にここへ直書きして公開した）。
   * 実際の値は設定画面で入力し settings.excludeSurnames（=同期対象・公開物ではない）に保存され、
   * setExcludeSurnames で注入される。tests/importers.test.js がこの既定が空であることを検査する。 */
  var EXCLUDE_SURNAMES = [];

  function setExcludeSurnames(list) {
    if (Object.prototype.toString.call(list) !== '[object Array]') list = [];   /* 手編集バックアップ等で配列以外が来ても壊さない */
    EXCLUDE_SURNAMES = [];
    for (var i = 0; i < (list || []).length; i++) {
      var s = normalizeName(list[i]);
      if (s && EXCLUDE_SURNAMES.indexOf(s) < 0) EXCLUDE_SURNAMES.push(s);
    }
    return EXCLUDE_SURNAMES.length;
  }

  function isExcludedName(name) {
    var n = normalizeName(name);
    if (n === '') return false;   /* 空は除外対象にしない（空リスト時の全件除外を防ぐ） */
    for (var i = 0; i < EXCLUDE_SURNAMES.length; i++) {
      if (n.indexOf(EXCLUDE_SURNAMES[i]) === 0) return true;
    }
    return false;
  }

  function splitTSV(text) {
    var lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    var rows = [];
    for (var i = 0; i < lines.length; i++) {
      if (lines[i] === '') continue;
      rows.push(lines[i].split('\t'));
    }
    return rows;
  }

  /* 希望休フォーム回答の取込
   * 想定列: タイムスタンプ | 氏名 | 1日 | 2日 | ... | 31日（ヘッダ行は[N日]表記を自動検出）
   * 同一人物の複数回答は最新タイムスタンプを採用
   * 返値: { entries: {正規化名: {day: '希'|'有'}}, matched:[], unmatched:[], excluded:[] }
   */
  function parseRequestTSV(text, staffList) {
    var rows = splitTSV(text);
    var result = { entries: {}, matched: [], unmatched: [], excluded: [], errors: [] };
    if (rows.length === 0) { result.errors.push('データがありません'); return result; }

    /* ヘッダ行の判定: [N日] または タイムスタンプ を含む行 */
    var dayCols = null; /* {colIndex: dayNumber} */
    var startRow = 0;
    var header = rows[0];
    var headerLooks = false;
    for (var c = 0; c < header.length; c++) {
      if (/\[\s*(\d{1,2})\s*日\s*\]/.test(header[c]) || header[c].indexOf('タイムスタンプ') >= 0) { headerLooks = true; break; }
    }
    if (headerLooks) {
      dayCols = {};
      for (var c2 = 0; c2 < header.length; c2++) {
        var m = header[c2].match(/\[\s*(\d{1,2})\s*日\s*\]/);
        if (m) {
          var dnum = parseInt(m[1], 10);
          if (dnum >= 1 && dnum <= 31) dayCols[c2] = dnum; /* 月外(0/32以上)の日番号は無視 */
        }
      }
      startRow = 1;
    }

    var staffByNorm = {};
    for (var i = 0; i < (staffList || []).length; i++) {
      staffByNorm[normalizeName(staffList[i].name)] = staffList[i];
    }

    var latest = {}; /* 正規化名 → {ts, days} */
    for (var r = startRow; r < rows.length; r++) {
      var row = rows[r];
      if (row.length < 3) continue;
      var ts = row[0];
      var name = row[1];
      /* 氏名らしき列を探す（2列目が空なら3列目） */
      if (normalizeName(name) === '' && row.length > 2) name = row[2];
      var norm = normalizeName(name);
      if (norm === '') continue;
      if (isExcludedName(norm)) {
        if (result.excluded.indexOf(name) < 0) result.excluded.push(name);
        continue;
      }
      var days = {};
      if (dayCols) {
        for (var c3 in dayCols) {
          var v = row[c3];
          if (!v) continue;
          v = String(v);
          if (v.indexOf('有') >= 0) days[dayCols[c3]] = '有';
          else if (v.indexOf('希') >= 0 || v.indexOf('休') >= 0 || v.indexOf('×') >= 0) days[dayCols[c3]] = '希';
        }
      } else {
        /* ヘッダ無し: 3列目以降を1日,2日…とみなす */
        for (var c4 = 2; c4 < row.length && c4 - 1 <= 31; c4++) {
          var v2 = row[c4];
          if (!v2) continue;
          v2 = String(v2);
          if (v2.indexOf('有') >= 0) days[c4 - 1] = '有';
          else if (v2.indexOf('希') >= 0 || v2.indexOf('休') >= 0 || v2.indexOf('×') >= 0) days[c4 - 1] = '希';
        }
      }
      if (!latest[norm] || String(ts) >= String(latest[norm].ts)) {
        latest[norm] = { ts: ts, days: days, rawName: name };
      }
    }

    for (var nm in latest) {
      result.entries[nm] = latest[nm].days;
      if (staffByNorm[nm]) {
        if (result.matched.indexOf(latest[nm].rawName) < 0) result.matched.push(latest[nm].rawName);
      } else {
        if (result.unmatched.indexOf(latest[nm].rawName) < 0) result.unmatched.push(latest[nm].rawName);
      }
    }
    return result;
  }

  /* 職員マスタの取込（マスタシート範囲のコピペ）
   * columnMap: {name, division, note, qualifications:{資格名: col}} 省略時は自動推定
   * 返値: {staff: [...], excluded: [...], errors: [...]} （id・order等は呼出側で付与）
   */
  var QUAL_NAMES = ['初任者研修', '実務者研修', '介護福祉士', '看護師', '准看護師'];

  function guessStaffColumns(rows) {
    /* ヘッダ行から推定。なければ「特徴|連絡|氏名|区分」のシート並びを既定とする */
    var map = { name: 2, division: 3, note: 0, quals: null, headerRows: 0 };
    if (rows.length === 0) return map;
    var header = rows[0];
    var found = false;
    for (var c = 0; c < header.length; c++) {
      var h = String(header[c]);
      if (h.indexOf('氏名') >= 0 || h.indexOf('名前') >= 0) { map.name = c; found = true; }
      else if (h.indexOf('区分') >= 0) { map.division = c; found = true; }
      else if (h.indexOf('特徴') >= 0 || h.indexOf('メモ') >= 0 || h.indexOf('条件') >= 0) { map.note = c; found = true; }
    }
    if (found) {
      map.headerRows = 1;
      map.quals = {};
      for (var c2 = 0; c2 < header.length; c2++) {
        for (var q = 0; q < QUAL_NAMES.length; q++) {
          if (String(header[c2]).indexOf(QUAL_NAMES[q]) >= 0) map.quals[QUAL_NAMES[q]] = c2;
        }
      }
    }
    return map;
  }

  function parseStaffTSV(text, columnMap) {
    var rows = splitTSV(text);
    var map = columnMap || guessStaffColumns(rows);
    var result = { staff: [], excluded: [], skipped: [], errors: [] };
    /* 氏名判定: 漢字は CJK統合(一-龥)＋CJK互換漢字(豈-﫿 ＝「﨑」等の異体字)を許可。
     * カタカナ名の長音「ー」も許可。BMP内のみ＝旧Safariでも安全。
     * 形式外は無言スキップせず skipped に記録し取込UIで報告する（登録漏れの静かな事故を防ぐ）。 */
    var NAME_RE = /^[一-龥々〆豈-﫿ぁ-んァ-ヶーa-zA-Z]{1,10}[\s　]?[一-龥々〆豈-﫿ぁ-んァ-ヶーa-zA-Z]{0,10}$/;
    for (var r = map.headerRows || 0; r < rows.length; r++) {
      var row = rows[r];
      var name = row[map.name] ? String(row[map.name]).trim() : '';
      if (name === '') continue; /* 区分サブ行（氏名なし）はスキップ */
      if (!NAME_RE.test(name)) { result.skipped.push(name); continue; }
      if (isExcludedName(name)) { result.excluded.push(name); continue; }
      var division = row[map.division] ? String(row[map.division]).trim() : '';
      if (['施設', '訪問', '通所'].indexOf(division) < 0) division = '施設';
      var quals = [];
      if (map.quals) {
        for (var q in map.quals) {
          var v = row[map.quals[q]];
          if (v && String(v).indexOf('有') >= 0) quals.push(q);
        }
      }
      result.staff.push({
        name: name,
        normName: normalizeName(name),
        mainDivision: division,
        note: row[map.note] ? String(row[map.note]).trim() : '',
        qualifications: quals
      });
    }
    if (result.staff.length === 0) result.errors.push('職員行を検出できませんでした。列の対応を確認してください。');
    return result;
  }

  var api = {
    normalizeName: normalizeName,
    isExcludedName: isExcludedName,
    setExcludeSurnames: setExcludeSurnames,
    splitTSV: splitTSV,
    parseRequestTSV: parseRequestTSV,
    parseStaffTSV: parseStaffTSV,
    guessStaffColumns: guessStaffColumns,
    QUAL_NAMES: QUAL_NAMES
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftImporters = api;
})();
/* ===== src/logic/autoassign.js ===== */
/* autoassign.js — シフト自動作成（決定的: 乱数不使用。同じ入力→同じ提案）
 * Phase0 夜勤専従サイクル → Phase1 希望休 → Phase2 貪欲割当 → Phase3 休埋め → Phase4 修復 → Phase5 検証 */
(function () {
  'use strict';
  var Sym = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./symbols.js') : window.ShiftSymbols;

  /* 夜勤専従の6日サイクル（実シート準拠: 4連続入り→上がりのみ→休） */
  var NIGHT_CYCLE = ['(22', '8)(22', '8)(21', '7)(21', '7)', '休'];

  /* 事業所ごとの定休日（曜日番号）。施設プロファイル未設定・取得不可の環境（テスト等）でも
   * 従来と同じ挙動（通所のみ日曜が自動割当の対象外）になるようフォールバックに使う。 */
  var DEFAULT_CLOSED_WEEKDAYS = { '施設': [], '訪問': [], '通所': [0] };

  /* 施設プロファイル（ui/facility.js・work-scheduleと共有）の定休日を取り出す。
   * ロジック層はUI層へ直接依存できないため window 経由で参照し、取れなければ既定へ倒す。 */
  function closedWeekdaysMap() {
    try {
      if (typeof window === 'undefined' || !window.ShiftFacility ||
          typeof window.ShiftFacility.loadFacilityProfile !== 'function') return null;
      var p = window.ShiftFacility.loadFacilityProfile();
      if (!p || !p.offices || !p.offices.length) return null;
      var m = {};
      for (var i = 0; i < p.offices.length; i++) {
        var o = p.offices[i];
        if (!o || !o.key) continue;
        m[o.key] = (o.closedWeekdays && typeof o.closedWeekdays.length === 'number') ? o.closedWeekdays : [];
      }
      return m;
    } catch (e) { return null; }
  }

  function normName(n) { return String(n).replace(/[\s　]+/g, ''); }

  function autoAssign(opts) {
    var days = opts.days;
    var staff = opts.staff || [];
    var symbols = opts.symbols || Sym.DEFAULT_SYMBOLS;
    var settings = opts.settings || {};
    var requests = opts.requests || {};
    var dailyNeeds = opts.dailyNeeds || {};
    var monthNeeds = opts.monthNeeds || {};
    var prevCells = opts.prevCells || {};
    var prevDays = opts.prevDays || 31;
    var report = [];

    /* 出力セル（既存入力を保持） */
    var cells = {};
    var i, d, st;
    for (i = 0; i < staff.length; i++) {
      cells[staff[i].id] = {};
      var ex = (opts.existingCells || {})[staff[i].id] || {};
      for (var k in ex) { if (ex[k] !== '') cells[staff[i].id][k] = ex[k]; }
    }

    var active = [];
    for (i = 0; i < staff.length; i++) {
      st = staff[i];
      if (st.active === false || st.countInHeadcount === false) continue;
      if (/タイミー/.test(String(st.name || ''))) continue;   /* タイミー枠は人数の数字を人が入れる行＝自動作成で勤務・休みを入れない（aggregate.js の TIMEE_NAME_RE と同じ式・2026-12-04 本人指示の人数入力に合わせた仮置き） */
      /* 氏名が「派遣」だけの仮の行（人を決める前の行）には勤務・休みを入れない（grid.js の isPlaceholderStaff と同じ判定・本人指示 2026-12-21） */
      if (String(st.name || '').replace(/[\s\u3000（）()]/g, '') === '派遣') continue;
      if (typeof opts.isVisible === 'function' && !opts.isVisible(st)) continue;   /* 退職月より後の職員には勤務を入れない（2026-11-13） */
      active.push(st);
    }

    function dow(day) { return new Date(opts.year, opts.month - 1, day).getDay(); }
    /* 事業所の定休日（プロファイル優先・未設定は既定）。1回の autoAssign 中は同じ値を使う。 */
    var closedMap = closedWeekdaysMap();
    function closedWeekdaysOf(division) {
      var key = division || '施設';
      if (closedMap && Object.prototype.toString.call(closedMap[key]) === '[object Array]') return closedMap[key];
      return DEFAULT_CLOSED_WEEKDAYS[key] || [];
    }
    function needFor(day, cat) {
      if (dailyNeeds[day] && typeof dailyNeeds[day][cat] === 'number') return dailyNeeds[day][cat];
      if (typeof monthNeeds[cat] === 'number') return monthNeeds[cat];
      var wd = settings.weekdayNeeds || {};
      var w = wd[dow(day)] || wd[String(dow(day))];
      return w && typeof w[cat] === 'number' ? w[cat] : 0;
    }
    /* stf を渡すと、その職員の「早番に数える開始時刻の上限」で早番を数え直す（2026-09-28・Sym.effectiveCat）。
     * 省略時は従来どおり（遅番の数・遅⇒早の判定は開始時刻の上限と無関係なので渡さない）。 */
    function catOf(value, stf) {
      var p = Sym.parseCell(value, symbols);
      var cats = [];
      var esm = stf ? Sym.earlyStartMaxOf(stf) : null;
      for (var x = 0; x < p.parts.length; x++) {
        if (p.parts[x].kind === 'work') cats.push(Sym.effectiveCat(p.parts[x].cat || 'mid', p.parts[x].startMin, esm));
        if (p.parts[x].kind === 'nightIn') cats.push('night');
      }
      return cats;
    }
    function isOff(value) {
      if (!value) return false;
      var p = Sym.parseCell(value, symbols);
      for (var x = 0; x < p.parts.length; x++) {
        var kd = p.parts[x].kind;
        if (kd === 'off' || kd === 'publicOff' || kd === 'paidOff') return true;
      }
      return false;
    }
    function isWork(value) {
      if (!value) return false;
      var p = Sym.parseCell(value, symbols);
      for (var x = 0; x < p.parts.length; x++) {
        var kd = p.parts[x].kind;
        if (kd === 'work' || kd === 'nightIn' || kd === 'nightOut') return true;
      }
      return false;
    }
    /* 連勤判定用: 夜勤「上がりのみ」の日は勤務にカウントしない（勤務は前日入りで終了） */
    function isWorkForCons(value) {
      if (!value) return false;
      var p = Sym.parseCell(value, symbols);
      for (var x = 0; x < p.parts.length; x++) {
        var kd = p.parts[x].kind;
        if (kd === 'work' || kd === 'nightIn') return true;
      }
      return false;
    }

    /* ── Phase 1: 希望休（先に確定・不可侵） ── */
    for (i = 0; i < active.length; i++) {
      st = active[i];
      var req = requests[normName(st.name)];
      if (!req) continue;
      for (var rd in req) {
        var day1 = String(parseInt(rd, 10));
        if (!cells[st.id][day1]) cells[st.id][day1] = req[rd];
      }
    }

    /* ── Phase 0(順序はPhase1の後): 夜勤専従サイクル ── */
    var nightIdx = 0;
    for (i = 0; i < active.length; i++) {
      st = active[i];
      var isNight = (st.group === 'night') || (st.rules && st.rules.nightDedicated);
      if (!isNight) continue;
      /* 前月末からサイクル位置を推定 */
      var pos = -1;
      var prev = prevCells[st.id] || {};
      var lastVal = prev[String(prevDays)] || '';
      if (lastVal) {
        var norm = Sym.normalizeCell(lastVal);
        for (var c = 0; c < NIGHT_CYCLE.length; c++) {
          if (Sym.normalizeCell(NIGHT_CYCLE[c]) === norm) { pos = c; break; }
        }
      }
      if (pos < 0) pos = (nightIdx * 2 + NIGHT_CYCLE.length - 1) % NIGHT_CYCLE.length; /* 推定不可→2日ずらし */
      nightIdx++;
      for (d = 1; d <= days; d++) {
        pos = (pos + 1) % NIGHT_CYCLE.length;
        var dk = String(d);
        if (cells[st.id][dk]) continue; /* 希望休・既入力を尊重（サイクルは進める） */
        cells[st.id][dk] = NIGHT_CYCLE[pos];
      }
    }

    /* 補助: 連勤数（その日を含めない直前の連続出勤数。前月末も参照） */
    function consBefore(stf, day) {
      var n = 0;
      for (var dd = day - 1; dd >= 1; dd--) {
        if (isWorkForCons(cells[stf.id][String(dd)])) n++; else return n;
      }
      for (var pd = prevDays; pd >= 1; pd--) {
        var pv = (prevCells[stf.id] || {})[String(pd)];
        if (pv === undefined) return n;
        if (isWorkForCons(pv)) n++; else return n;
      }
      return n;
    }
    function workDays(stf) {
      var n = 0;
      for (var dd = 1; dd <= days; dd++) { if (isWork(cells[stf.id][String(dd)])) n++; }
      return n;
    }
    function lateCount(stf) {
      var n = 0;
      for (var dd = 1; dd <= days; dd++) {
        if (catOf(cells[stf.id][String(dd)] || '').indexOf('late') >= 0) n++;
      }
      return n;
    }
    function symbolFor(stf, cat) {
      var allow = stf.allowedSymbols && stf.allowedSymbols.length ? stf.allowedSymbols : null;
      var esm = Sym.earlyStartMaxOf(stf);
      for (var x = 0; x < symbols.length; x++) {
        var s = symbols[x];
        if (s.disabled || s.type !== 'work' || s.cat !== cat) continue;
        /* 早番を割り当てる時、その職員では早番に数えない記号（開始が上限より遅い）は使わない */
        if (Sym.effectiveCat(s.cat, Sym.timeToMin(s.start), esm) !== cat) continue;
        if (allow && allow.indexOf(s.code) < 0) continue;
        return s.code;
      }
      return null;
    }
    function canAssign(stf, day, cat) {
      var dk = String(day);
      if (cells[stf.id][dk]) return false;
      var r = stf.rules || {};
      if (stf.group === 'night' || r.nightDedicated) return false;
      if (cat === 'early' && r.lateOnly) return false;
      if (cat === 'late' && r.earlyOnly) return false;
      if ((r.fixedOffWeekdays || []).indexOf(dow(day)) >= 0) return false;
      /* 事業所の定休日は自動割当の対象外（既存の固定休曜日と同じ扱い）。曜日は施設プロファイルの
       * closedWeekdays が正（既定は通所=日曜のみ）＝施設ごとの休業日を設定で変えられる。
       * 割り当てられないので Phase3 が '休' を埋め、Phase4 もここで拒否されるため休のまま残る。
       * 定休日に出す必要がある日は手動でセルに入力すれば以後の自動作成も既存入力として尊重する。 */
      if (closedWeekdaysOf(stf.mainDivision).indexOf(dow(day)) >= 0) return false;
      if (r.weekdaysOnly && (dow(day) === 0 || dow(day) === 6)) return false;
      var maxCons = r.maxConsecutive || 4;
      if (consBefore(stf, day) >= maxCons) return false;
      if (r.orderRule === 'earlyToLate' && cat === 'early') {
        var yest = cells[stf.id][String(day - 1)];
        if (yest && catOf(yest).indexOf('late') >= 0) return false; /* 遅⇒早 禁止 */
      }
      if (cat === 'late' && r.lateMax && lateCount(stf) >= r.lateMax) return false;
      var target = r.monthlyTarget || 24;
      if (workDays(stf) >= target) return false;
      return symbolFor(stf, cat) !== null;
    }

    function assignedCount(day, cat) {
      var n = 0;
      for (var x = 0; x < active.length; x++) {
        if (catOf(cells[active[x].id][String(day)] || '', active[x]).indexOf(cat) >= 0) n++;
      }
      return n;
    }

    /* ── Phase 2: 貪欲割当（早→遅の順で日毎に充足） ── */
    var cats = ['early', 'late'];
    for (d = 1; d <= days; d++) {
      for (var ci = 0; ci < cats.length; ci++) {
        var cat2 = cats[ci];
        var guard = 0;
        while (assignedCount(d, cat2) < needFor(d, cat2) && guard++ < 50) {
          var best = null, bestScore = -1e9;
          for (i = 0; i < active.length; i++) {
            st = active[i];
            if (!canAssign(st, d, cat2)) continue;
            var r2 = st.rules || {};
            var deficit = (r2.monthlyTarget || 24) - workDays(st); /* 目標まで残り多い人を優先 */
            var score = deficit * 10 - consBefore(st, d);
            if (score > bestScore) { bestScore = score; best = st; }
          }
          if (!best) break;
          cells[best.id][String(d)] = symbolFor(best, cat2);
        }
      }
    }

    /* ── Phase 3: 残りの空セルを休で埋める ── */
    for (i = 0; i < active.length; i++) {
      st = active[i];
      for (d = 1; d <= days; d++) {
        if (!cells[st.id][String(d)]) cells[st.id][String(d)] = '休';
      }
    }

    /* ── Phase 4: 修復（不足日に休→出勤の振替を試す） ── */
    var passes = 0;
    var improved = true;
    while (improved && passes++ < 5) {
      improved = false;
      for (d = 1; d <= days; d++) {
        for (var ci2 = 0; ci2 < cats.length; ci2++) {
          var cat3 = cats[ci2];
          while (assignedCount(d, cat3) < needFor(d, cat3)) {
            var done = false;
            for (i = 0; i < active.length && !done; i++) {
              st = active[i];
              var dk2 = String(d);
              if (cells[st.id][dk2] !== '休') continue; /* 自動配置の休のみ振替対象 */
              cells[st.id][dk2] = '';
              if (canAssign(st, d, cat3)) {
                cells[st.id][dk2] = symbolFor(st, cat3);
                improved = true; done = true;
              } else {
                cells[st.id][dk2] = '休';
              }
            }
            if (!done) break;
          }
        }
      }
    }

    /* ── Phase 5: 検証レポート ── */
    for (d = 1; d <= days; d++) {
      for (var ci3 = 0; ci3 < cats.length; ci3++) {
        var cat4 = cats[ci3];
        var need = needFor(d, cat4);
        var asg = assignedCount(d, cat4);
        if (asg < need) {
          report.push({ day: d, type: 'shortage', msg: d + '日: ' + (cat4 === 'early' ? '早番' : '遅番') + 'が ' + (need - asg) + '名 不足' });
        }
      }
    }
    for (i = 0; i < active.length; i++) {
      st = active[i];
      var run = 0;
      var maxC = (st.rules && st.rules.maxConsecutive) || 4;
      for (d = 1; d <= days; d++) {
        if (isWorkForCons(cells[st.id][String(d)])) {
          run++;
          if (run > maxC) report.push({ day: d, staffId: st.id, type: 'consecutive', msg: st.name + ': ' + d + '日時点で' + run + '連勤（上限' + maxC + '）' });
        } else run = 0;
      }
      var r3 = st.rules || {};
      if (r3.monthlyTarget) {
        var wd2 = workDays(st);
        if (Math.abs(wd2 - r3.monthlyTarget) >= 2) {
          report.push({ staffId: st.id, type: 'target', msg: st.name + ': 出勤' + wd2 + '日（目標' + r3.monthlyTarget + '日）' });
        }
      }
    }

    return { cells: cells, report: report };
  }

  /* 事業所の定休日の曜日（施設情報の closedWeekdays・取れなければ既定）。タイミー介・看の自動の数が休みの曜日を触らないのに使う（2026-12-10） */
  function closedWeekdays(division) {
    var m = closedWeekdaysMap();
    if (m && Object.prototype.hasOwnProperty.call(m, division)) return m[division];
    return DEFAULT_CLOSED_WEEKDAYS[division] || [];
  }
  var api = { autoAssign: autoAssign, NIGHT_CYCLE: NIGHT_CYCLE, closedWeekdays: closedWeekdays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftAutoAssign = api;
})();
/* ===== src/logic/holidays.js ===== */
/* holidays.js — 日本の祝日計算（1980〜2099年対応・振替休日・国民の休日含む） */
(function () {
  'use strict';

  function nthMonday(year, month, n) {
    var first = new Date(year, month - 1, 1).getDay();
    var offset = (8 - first) % 7; /* 最初の月曜まで */
    return 1 + offset + (n - 1) * 7;
  }
  function shunbun(y) { return Math.floor(20.8431 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4)); }
  function shubun(y) { return Math.floor(23.2488 + 0.242194 * (y - 1980) - Math.floor((y - 1980) / 4)); }

  /* 年間の祝日 {'M-D': 名称} */
  function yearHolidays(y) {
    var h = {};
    h['1-1'] = '元日';
    h['1-' + nthMonday(y, 1, 2)] = '成人の日';
    h['2-11'] = '建国記念の日';
    if (y >= 2020) h['2-23'] = '天皇誕生日';
    h['3-' + shunbun(y)] = '春分の日';
    h['4-29'] = '昭和の日';
    h['5-3'] = '憲法記念日';
    h['5-4'] = 'みどりの日';
    h['5-5'] = 'こどもの日';
    h['7-' + nthMonday(y, 7, 3)] = '海の日';
    h['8-11'] = '山の日';
    h['9-' + nthMonday(y, 9, 3)] = '敬老の日';
    h['9-' + shubun(y)] = '秋分の日';
    h['10-' + nthMonday(y, 10, 2)] = 'スポーツの日';
    h['11-3'] = '文化の日';
    h['11-23'] = '勤労感謝の日';

    /* 国民の休日: 祝日に挟まれた平日（敬老の日と秋分の日の間など） */
    var keiro = nthMonday(y, 9, 3), shu = shubun(y);
    if (shu - keiro === 2) {
      var mid = new Date(y, 8, keiro + 1);
      if (mid.getDay() !== 0 && !h['9-' + (keiro + 1)]) h['9-' + (keiro + 1)] = '国民の休日';
    }

    /* 振替休日: 祝日が日曜 → 直後の祝日でない日 */
    var keys = [];
    for (var k in h) keys.push(k);
    for (var i = 0; i < keys.length; i++) {
      var parts = keys[i].split('-');
      var dt = new Date(y, parseInt(parts[0], 10) - 1, parseInt(parts[1], 10));
      if (dt.getDay() !== 0) continue;
      var nd = new Date(dt.getTime());
      do { nd.setDate(nd.getDate() + 1); } while (h[(nd.getMonth() + 1) + '-' + nd.getDate()]);
      h[(nd.getMonth() + 1) + '-' + nd.getDate()] = '振替休日';
    }
    return h;
  }

  /* 指定月の祝日 {day: 名称} */
  function holidaysOf(year, month) {
    var all = yearHolidays(year);
    var out = {};
    for (var k in all) {
      var parts = k.split('-');
      if (parseInt(parts[0], 10) === month) out[parseInt(parts[1], 10)] = all[k];
    }
    return out;
  }

  var api = { holidaysOf: holidaysOf, yearHolidays: yearHolidays };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftHolidays = api;
})();
/* ===== src/logic/freee.js ===== */
/* freee.js — freee勤怠「スケジュールインポートCSV」生成（純粋関数）
 * 形式: #従業員コード※,勤務日※,全日休暇,パターンコード（cp932/Shift-JIS）
 * パターン表は freee のパターンコード一覧（非個人情報）を埋め込み、
 * 記号の出退勤時刻と自動対応させる。従業員コードは貼付取込でDBに保存する。
 * 旧Safari互換のため ?. / ?? / replaceAll は使用しない */
(function () {
  'use strict';
  var Sym = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./symbols.js') : window.ShiftSymbols;

  /* freee勤務パターン。DEFAULT_FREEE_PATTERNS を既定とし、実行時は localStorage キー
   * shift_freee_patterns_v1（設定の「freee勤務パターンマスタ」で編集）を優先する（空保存で既定へ復帰）。
   * 日をまたぐ夜勤は end に +1440 した通し分で持つ（例: 21:00→翌7:00 は 1260→1860）。
   * ★ソース保持/公開分離: 施設の実データ（実名系ラベル）はソースの STRIP 区間に保持し、
   *   build.sh が公開ビルド(dist)では generic 版へ置換する（2026-07-21 運用方針）。 */
  var PATTERN_STORE_KEY = 'shift_freee_patterns_v1';
  var DEFAULT_FREEE_PATTERNS = [{"code":"101","name":"早7-16","start":420,"end":960},{"code":"102","name":"遅12-21","start":720,"end":1260},{"code":"103","name":"夜専①21-7","start":1260,"end":1860},{"code":"104","name":"夜専②23-9","start":1380,"end":1980},{"code":"105","name":"日①8-17","start":480,"end":1020},{"code":"106","name":"7-18","start":420,"end":1080},{"code":"107","name":"7-14:30","start":420,"end":870},{"code":"108","name":"デイ9-13:30","start":540,"end":810},{"code":"109","name":"7-9","start":420,"end":540},{"code":"110","name":"7-11","start":420,"end":660},{"code":"111","name":"7-12","start":420,"end":720},{"code":"112","name":"9-14","start":540,"end":840},{"code":"113","name":"13-16","start":780,"end":960},{"code":"114","name":"9:30-15","start":570,"end":900},{"code":"115","name":"日③9-18","start":540,"end":1080},{"code":"116","name":"遅11-20","start":660,"end":1200},{"code":"117","name":"日②8:30-17:30","start":510,"end":1050},{"code":"118","name":"厨①6:30-15:30","start":390,"end":930},{"code":"119","name":"厨②10-19","start":600,"end":1140},{"code":"120","name":"厨④7-16","start":420,"end":960},{"code":"121","name":"健有","start":540,"end":1080},{"code":"122","name":"早7-18","start":420,"end":960},{"code":"123","name":"夜①21-7","start":1260,"end":1860},{"code":"124","name":"夜②23-9","start":1380,"end":1980},{"code":"125","name":"早7-17","start":420,"end":960},{"code":"126","name":"9-20","start":540,"end":1200},{"code":"127","name":"7-16","start":420,"end":960},{"code":"128","name":"12-21","start":720,"end":1260},{"code":"129","name":"11-20","start":660,"end":1200},{"code":"130","name":"7-18","start":420,"end":1080},{"code":"131","name":"8-17","start":480,"end":1020},{"code":"132","name":"夜専①21-7(-8）","start":1260,"end":1860},{"code":"133","name":"23-9","start":1380,"end":1980},{"code":"134","name":"遅11:30‐20:30","start":690,"end":1230},{"code":"135","name":"18-21","start":1080,"end":1260},{"code":"136","name":"9-13","start":540,"end":780},{"code":"137","name":"12-21","start":720,"end":1260},{"code":"138","name":"9-15","start":540,"end":900},{"code":"139","name":"夜③22-8","start":1320,"end":1920},{"code":"140","name":"7-21","start":420,"end":1260},{"code":"141","name":"遅13-22","start":780,"end":1320},{"code":"142","name":"早7-16(6:30-)","start":420,"end":960},{"code":"143","name":"6:30-21","start":390,"end":1260},{"code":"144","name":"6:30-9","start":390,"end":540},{"code":"145","name":"早6:30-1530","start":390,"end":930},{"code":"146","name":"9:30-13:30","start":570,"end":810},{"code":"147","name":"7-22","start":420,"end":1320},{"code":"151","name":"遅12-21早遅手当なし","start":720,"end":1260},{"code":"152","name":"18-21早遅手当なし","start":1080,"end":1260},{"code":"153","name":"早7-16早遅手当なし","start":420,"end":960},{"code":"154","name":"16-21","start":960,"end":1260},{"code":"155","name":"夜①21-7(-8）","start":1260,"end":1860},{"code":"156","name":"夜専①21-7(-9）","start":1260,"end":1860},{"code":"157","name":"夜専③22-8","start":1320,"end":1920},{"code":"158","name":"15-17","start":900,"end":1020},{"code":"159","name":"9-12","start":540,"end":720},{"code":"160","name":"14:30-16:30","start":870,"end":990},{"code":"161","name":"22-8","start":1320,"end":1920},{"code":"163","name":"9-16:30","start":540,"end":990},{"code":"164","name":"9-17","start":540,"end":1020},{"code":"165","name":"7:30-16:30","start":450,"end":990},{"code":"166","name":"8:30-16","start":510,"end":960},{"code":"200","name":"健/有","start":540,"end":1080},{"code":"201","name":"7-18","start":420,"end":1080},{"code":"202","name":"健診","start":540,"end":780},{"code":"203","name":"健診（胃カメラ無し）","start":540,"end":600},{"code":"A999","name":"7-20","start":420,"end":1200}];
  var FREEE_PATTERNS = [];

  function pmMinToHM(min) {
    var m = ((min % 1440) + 1440) % 1440;
    var h = Math.floor(m / 60), mm = m % 60;
    return h + ':' + (mm < 10 ? '0' + mm : mm);
  }
  function pmHMToMin(s) {
    var t = String(s == null ? '' : s).replace(/^\s+|\s+$/g, '');
    var m = t.match(/^(\d{1,2}):(\d{2})$/);
    if (m) return parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    var m2 = t.match(/^(\d{1,2})$/);
    if (m2) return parseInt(m2[1], 10) * 60;
    return null;
  }
  /* 「コード,名称,開始HH:MM,終了HH:MM」形式のテキスト → パターン配列。
   * 終了<=開始は日またぎとみなし +1440。空行・4項目未満・時刻不正の行は無視する。 */
  function parsePatternsText(text) {
    var out = [];
    var lines = String(text == null ? '' : text).split(/\r?\n/);
    for (var i = 0; i < lines.length; i++) {
      var parts = lines[i].split(',');
      if (parts.length < 4) continue;
      var code = parts[0].replace(/^\s+|\s+$/g, '');
      var name = parts[1].replace(/^\s+|\s+$/g, '');
      var start = pmHMToMin(parts[2]);
      var end = pmHMToMin(parts[3]);
      if (!code || start == null || end == null) continue;
      if (end <= start) end += 1440; /* 日またぎ */
      out.push({ code: code, name: name, start: start, end: end });
    }
    return out;
  }
  /* パターン配列 → 編集テキスト（終了は %1440 でHH:MM表記＝日またぎは 7:00 等に戻る）。 */
  function serializePatterns(arr) {
    var lines = [];
    for (var i = 0; i < arr.length; i++) {
      var p = arr[i];
      lines.push([p.code, p.name, pmMinToHM(p.start), pmMinToHM(p.end)].join(','));
    }
    return lines.join('\n');
  }
  function loadStoredPatterns() {
    try {
      if (typeof localStorage === 'undefined') return null;
      var raw = localStorage.getItem(PATTERN_STORE_KEY);
      if (!raw) return null;
      var arr = JSON.parse(raw);
      return (arr && arr.length) ? arr : null;
    } catch (e) { return null; }
  }
  /* 旧公開ビルドが配っていた仮パターン表の指紋（コード13件・実際の freee 表と時刻が食い違う）。
   * これが端末に保存されたままだと 8:30-17:30→106 のような取り違えが起きるため、
   * 完全一致した時だけ破棄して既定へ戻す。施設が自分で編集した表は破棄しない。 */
  var STALE_PLACEHOLDER_SIG = '101:420-960|102:720-1260|103:1260-1860|104:1380-1980|105:540-1080|'
    + '106:510-1050|107:540-840|108:780-1020|109:540-780|110:390-930|111:660-1200|112:1320-1920|200:540-1080';
  function patternsSignature(arr) {
    var parts = [];
    for (var i = 0; i < arr.length; i++) parts.push(arr[i].code + ':' + arr[i].start + '-' + arr[i].end);
    return parts.join('|');
  }
  /* 保存済みマスタ（無ければ既定）で FREEE_PATTERNS の中身を差し替える。
   * 保存済みがある場合も、既定にしか無いコードは末尾へ追記する（新設コードが端末ごとに
   * 欠けたままになるのを防ぐ）。既存行は書き換えない＝先頭一致優先なので既存の対応は不変。 */
  function reloadPatterns() {
    var stored = loadStoredPatterns();
    if (stored && patternsSignature(stored) === STALE_PLACEHOLDER_SIG) {
      try { if (typeof localStorage !== 'undefined') localStorage.removeItem(PATTERN_STORE_KEY); } catch (e) {}
      stored = null;
    }
    var next;
    if (stored) {
      next = [];
      var have = {}, h;
      for (h = 0; h < stored.length; h++) { next.push(stored[h]); have[String(stored[h].code)] = true; }
      for (h = 0; h < DEFAULT_FREEE_PATTERNS.length; h++) {
        if (!have[String(DEFAULT_FREEE_PATTERNS[h].code)]) next.push(DEFAULT_FREEE_PATTERNS[h]);
      }
    } else {
      next = DEFAULT_FREEE_PATTERNS;
    }
    FREEE_PATTERNS.length = 0;
    for (var i = 0; i < next.length; i++) FREEE_PATTERNS.push(next[i]);
    return FREEE_PATTERNS;
  }
  /* テキストを保存（空ならキー削除＝既定復帰）し、即メモリへ反映。反映後の件数を返す。 */
  function savePatternsText(text) {
    var arr = parsePatternsText(text);
    try {
      if (typeof localStorage !== 'undefined') {
        if (arr.length) localStorage.setItem(PATTERN_STORE_KEY, JSON.stringify(arr));
        else localStorage.removeItem(PATTERN_STORE_KEY);
      }
    } catch (e) {}
    reloadPatterns();
    return FREEE_PATTERNS.length;
  }
  /* 使用中のパターン表の内訳（画面表示用）。
   * source 'default' = 既定表そのまま / 'device' = この端末で編集した表を使用中。
   * device の場合、既定にしか無いコードは reloadPatterns が末尾へ追記している。 */
  function patternsStatus() {
    var stored = loadStoredPatterns();
    if (stored && patternsSignature(stored) === STALE_PLACEHOLDER_SIG) stored = null;
    if (!stored) {
      return { source: 'default', total: FREEE_PATTERNS.length, stored: 0, addedFromDefault: 0 };
    }
    var have = {}, i, add = 0;
    for (i = 0; i < stored.length; i++) have[String(stored[i].code)] = true;
    for (i = 0; i < DEFAULT_FREEE_PATTERNS.length; i++) {
      if (!have[String(DEFAULT_FREEE_PATTERNS[i].code)]) add++;
    }
    return { source: 'device', total: FREEE_PATTERNS.length, stored: stored.length, addedFromDefault: add };
  }
  function getPatterns() { return FREEE_PATTERNS; }
  reloadPatterns();
  var SJIS_MAP = {"弔":[146,162],"込":[141,158],"看":[138,197],"給":[139,139],"ま":[130,220],"入":[147,252],"は":[130,205],"欠":[140,135],"い":[130,162],"ジ":[131,87],"忌":[138,245],"項":[141,128],"し":[130,181],"デ":[131,102],"公":[140,246],"登":[147,111],"全":[145,83],"更":[141,88],"ー":[129,91],"対":[145,206],"※":[129,166],"同":[147,175],"投":[147,138],"に":[130,201],"象":[143,219],"代":[145,227],"希":[138,243],"望":[150,93],"傷":[143,157],"有":[151,76],"別":[149,202],"介":[137,238],"明":[150,190],"替":[145,214],"行":[141,115],"下":[137,186],"日":[147,250],"注":[146,141],"最":[141,197],"引":[136,248],"休":[139,120],"勤":[139,206],"須":[144,123],"後":[140,227],"従":[143,93],"特":[147,193],"合":[141,135],"読":[147,199],"暇":[137,201],"）":[129,106],"ド":[131,104],"年":[148,78],"必":[149,75],"す":[130,183],"終":[143,73],"次":[142,159],"振":[144,85],"を":[130,240],"改":[137,252],"目":[150,218],"。":[129,66],"力":[151,205],"が":[130,170],"産":[142,89],"る":[130,233],"前":[145,79],"ン":[131,147],"れ":[130,234],"ル":[131,139],"さ":[130,179],"病":[149,97],"業":[139,198],"ス":[131,88],"と":[130,198],"員":[136,245],"護":[140,236],"録":[152,94],"、":[129,65],"半":[148,188],"て":[130,196],"了":[151,185],"タ":[131,94],"（":[129,105],"コ":[131,82],"務":[150,177],"既":[138,249],"じ":[130,182],"場":[143,234],"慶":[140,99],"ケ":[131,80],"パ":[131,112],"ュ":[131,133],"た":[130,189],"で":[130,197],"新":[144,86]};

  /* 休み記号 → freee「全日休暇」名。空文字=その日は出力しない */
  var DEFAULT_OFF_NAMES = { '休': '公休', '公': '公休', '希': '公休', '有': '有給休暇', '明': '' };
  /* 夜勤明けに希望休が併記された日（「7)(希」）に出力する freee の全日休暇名。
   * 単独の「希」は従来どおり公休（要件2）で、この名称は明け＋希望休の組み合わせにだけ使う。 */
  var ABSENCE_NAME = '欠勤';

  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function daysInMonth(ym) {
    var p = ym.split('-');
    return new Date(parseInt(p[0], 10), parseInt(p[1], 10), 0).getDate();
  }

  function findPatternByTime(startMin, endMin) {
    for (var i = 0; i < FREEE_PATTERNS.length; i++) {
      var p = FREEE_PATTERNS[i];
      if (p.start === startMin && p.end === endMin) return p;
    }
    return null;
  }

  /* 記号コード → 自動候補パターン（無ければ null）。off系は {off:true} */
  function suggestForSymbol(symbols, code) {
    var norm = Sym.normalizeCell(code);
    var parsed = Sym.parseCell(norm, symbols);
    if (!parsed || parsed.error || !parsed.parts.length) return null;
    var part = parsed.parts[0];
    if (part.kind === 'work') {
      return findPatternByTime(part.startMin, part.endMin);
    }
    if (part.kind === 'nightIn') {
      var end = part.pairEndMin < part.startMin ? part.pairEndMin + 1440 : part.pairEndMin;
      return findPatternByTime(part.startMin, end);
    }
    return null;
  }

  /* 夜勤ペア表: 「入り時刻-明け時刻」→ パターンコード（freeeパターン一覧表の注記どおり3系統）
   *  SENJU=夜勤専従職員用 / RINJI=臨時夜勤用(夜勤手当あり) / NOALLOW=夜勤手当なし系職員用。
   *  手当なし系の判定は氏名でなく非公開 roster の rules.nightPairNoAllowance フラグで行う。 */
  var NIGHT_PAIR_SENJU   = { '21-7': '103', '21-8': '132', '21-9': '156', '22-8': '157', '23-9': '104' };
  var NIGHT_PAIR_RINJI   = { '21-7': '123', '21-8': '155', '22-8': '139', '23-9': '124' };
  var NIGHT_PAIR_NOALLOW = { '22-8': '161', '23-9': '133' };

  function normNameKey(name) { return String(name == null ? '' : name).replace(/[\s　]/g, ''); }

  function nightPairTableFor(st) {
    if (st && st.rules && st.rules.nightPairNoAllowance) return NIGHT_PAIR_NOALLOW;   /* 夜勤手当なし系(rulesフラグ) */
    if (st.group === 'night') return NIGHT_PAIR_SENJU;
    return NIGHT_PAIR_RINJI;
  }

  /* 分→ペア表キー用の時刻文字列（21:00→'21'・14:30→'14:30'） */
  function minToHKey(min) {
    var h = Math.floor(min / 60), m = min % 60;
    return h + (m ? ':' + (m < 10 ? '0' + m : m) : '');
  }

  /* 勤務パーツを開始順に並べ、連続(9-18と7-9等)・重複(遅と16-21等)の区間を合算する */
  function mergeWorkSpans(parts) {
    var arr = [];
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].startMin == null || parts[i].endMin == null) continue;
      arr.push({ startMin: parts[i].startMin, endMin: parts[i].endMin });
    }
    arr.sort(function (a, b) { return (a.startMin - b.startMin) || (a.endMin - b.endMin); });
    var out = [];
    for (var j = 0; j < arr.length; j++) {
      var last = out.length ? out[out.length - 1] : null;
      if (last && arr[j].startMin <= last.endMin) {
        if (arr[j].endMin > last.endMin) last.endMin = arr[j].endMin;
      } else {
        out.push({ startMin: arr[j].startMin, endMin: arr[j].endMin });
      }
    }
    return out;
  }

  /* 1日分の入力値を収集: 主区分セル＋全副区分セル（シフト表の下段行） */
  function collectDayRaw(cells, subDivs, dayKey) {
    var vals = [];
    var v = cells[dayKey];
    if (v !== undefined && v !== null && String(v).trim() !== '') vals.push(String(v));
    for (var dv in subDivs) {
      if (!Object.prototype.hasOwnProperty.call(subDivs, dv)) continue;
      var sv = (subDivs[dv] || {})[dayKey];
      if (sv !== undefined && sv !== null && String(sv).trim() !== '') vals.push(String(sv));
    }
    return vals;
  }

  /* CSV生成
   * opts: { ym, staff[{id,name,empCode,active,mainDivision,group}], cells{staffId:{day:'記号'}},
   *         subCells{staffId:{区分:{day:'記号'}}}（副区分行=シフト表の下段。省略可）,
   *         symbols, patternMap{記号:コード}, offNames{記号:休暇名},
   *         division: ''|'全'|'施設'|'訪問'|'通所'（主区分で絞り込み・空/全は全職員） }
   * 主区分＋副区分の勤務は連続/重複区間を合算して1パターンに解決する（例: 9-18＋7-9→7-18）。
   * 夜勤は前日の入りと当日の明けを2日間走査でペアリングし専用コードを出す（例: (22→8)は22-8）。
   * 明けのみの日（連勤最後の朝）は「公休」を出力する。
   * 返値: { csv, rows, staffCount, warnings:[{name,day,raw,reason}] } */
  function buildCsv(opts) {
    var ym = opts.ym;
    var nDays = daysInMonth(ym);
    var patternMap = opts.patternMap || {};
    var offNames = opts.offNames || DEFAULT_OFF_NAMES;
    var division = opts.division || '';
    var subCellsAll = opts.subCells || {};
    var lines = ['#従業員コード※,勤務日※,全日休暇,パターンコード'];
    var warnings = [];
    var staffCount = 0;
    var noCode = []; /* シフト入力済みだが従業員コード未設定で出力できなかった職員名 */
    for (var i = 0; i < opts.staff.length; i++) {
      var st = opts.staff[i];
      if (st.active === false) continue;
      if (typeof opts.isVisible === 'function' && !opts.isVisible(st)) continue;   /* 退職月より後の職員は出さない（シフト表に出ない行・2026-11-13） */
      if (division && division !== '全' && (st.mainDivision || '施設') !== division) continue;
      var cells = opts.cells[st.id] || {};
      var subDivs = subCellsAll[st.id] || {};
      if (!st.empCode) {
        for (var nd = 1; nd <= nDays; nd++) {
          if (collectDayRaw(cells, subDivs, String(nd)).length) { noCode.push(st.name); break; }
        }
        continue;
      }
      staffCount++;
      /* 前計算: 全日をパースして分類（翌日の夜勤明けを参照するため2パス構成） */
      var dayInfo = {};
      for (var pd = 1; pd <= nDays; pd++) {
        var vals = collectDayRaw(cells, subDivs, String(pd));
        if (!vals.length) continue;
        var joined = vals.join(' ');
        /* 生文字列のまま parseCell へ（normalizeCell が空白を潰す前に分割させる＝複合セル対応） */
        var parsed = Sym.parseCell(joined, opts.symbols);
        var parts = parsed && parsed.parts ? parsed.parts : [];
        if (!Sym.normalizeCell(joined)) continue;
        /* 夜勤を有給で休む夜の入りの印「(」だけの日は出さない（有給は明けの日「有)」に1日・代表者の決定 2026-12-01） */
        if (!parts.length && parsed && parsed.paidNightStart && !parsed.error) continue;
        var info = { raw: joined, norm: Sym.normalizeCell(joined), single: vals.length === 1,
                     goudou: !!(parsed && parsed.goudou),
                     offBeforeClose: !!(parsed && parsed.offBeforeClose),   /* 「有)」の形（休暇名を記号「有」で引く・2026-12-01） */   /* 同行(早遅手当なし)接尾「/同」 */
                     workParts: [], nightIn: null, nightOut: null, offPart: null };
        for (var pi = 0; pi < parts.length; pi++) {
          var pk = parts[pi].kind;
          if (pk === 'work') info.workParts.push(parts[pi]);
          else if (pk === 'nightIn') { if (!info.nightIn) info.nightIn = parts[pi]; }
          else if (pk === 'nightOut') { if (!info.nightOut) info.nightOut = parts[pi]; }
          else if (!info.offPart) info.offPart = parts[pi];
        }
        dayInfo[pd] = info;
      }
      for (var d = 1; d <= nDays; d++) {
        var info2 = dayInfo[d];
        if (!info2) continue;
        var norm = info2.norm;
        var dateStr = ym.split('-').join('/') + '/' + pad2(d);
        /* 1) 夜勤入り: 当日の入り×翌日の明けをペアリングして専用コード（2日間走査） */
        if (info2.nightIn && info2.nightIn.startMin != null) {
          var code = null;
          var next = dayInfo[d + 1];
          var pairTable = nightPairTableFor(st);
          if (next && next.nightOut && next.nightOut.endMin != null) {
            code = pairTable[minToHKey(info2.nightIn.startMin) + '-' + minToHKey(next.nightOut.endMin)] || null;
          }
          if (!code) code = patternMap[norm] || null;
          if (!code && info2.nightIn.pairEndMin != null) {
            /* 翌日の明け不明（月末等）は記号の定時明けでペア表→時刻検索へフォールバック */
            code = pairTable[minToHKey(info2.nightIn.startMin) + '-' + minToHKey(info2.nightIn.pairEndMin)] || null;
            if (!code) {
              var endF = info2.nightIn.pairEndMin < info2.nightIn.startMin
                ? info2.nightIn.pairEndMin + 1440 : info2.nightIn.pairEndMin;
              var patN = findPatternByTime(info2.nightIn.startMin, endF);
              if (patN) code = patN.code;
            }
          }
          if (code) {
            lines.push(st.empCode + ',' + dateStr + ',,' + code);
          } else {
            warnings.push({ name: st.name, day: d, raw: String(info2.raw),
                            reason: 'パターン未対応（対応表で指定してください）' });
          }
          /* 「有)(21」のように同じ日に有給と夜勤入りがある時、freee の1日1行には夜勤だけを出す。有給を黙って落とさない（2026-12-01） */
          if (info2.offPart && info2.offPart.kind === 'paidOff') {
            warnings.push({ name: st.name, day: d, raw: String(info2.raw),
                            reason: '同じ日の有給は出していません（夜勤入りを出しました。有給は freee で手で入れてください）' });
          }
          continue;
        }
        /* 2) 勤務: 主＋副区分の時間帯を合算して1パターンへ */
        if (info2.workParts.length) {
          var spans = mergeWorkSpans(info2.workParts);
          var codeW = null;
          /* 分割時間セル(「7-9 17-21」等)は非連続で spans が複数残る。間の時間を無視し
           * 最小start〜最大end の単一区間に潰す＝通し時間のパターン(例 7-21→コード140)へ解決。 */
          var finalSpan = null;
          if (spans.length) {
            var sMin = spans[0].startMin, eMax = spans[0].endMin, si;
            for (si = 1; si < spans.length; si++) {
              if (spans[si].startMin < sMin) sMin = spans[si].startMin;
              if (spans[si].endMin > eMax) eMax = spans[si].endMin;
            }
            finalSpan = { startMin: sMin, endMin: eMax };
          }
          /* 同行(早遅手当なし): 通し区間で手当なしコードへ振り分け（対応表・時刻検索より優先） */
          if (info2.goudou && finalSpan) {
            if (finalSpan.startMin === 720 && finalSpan.endMin === 1260) codeW = '151';       /* 遅12-21早遅手当なし */
            else if (finalSpan.startMin === 420 && finalSpan.endMin === 960) codeW = '153';   /* 早7-16早遅手当なし */
            else if (finalSpan.startMin === 1080 && finalSpan.endMin === 1260) codeW = '152'; /* 18-21早遅手当なし */
          }
          /* 特例休憩2h職員(rules.break2h): 12-21勤務は休憩2時間の専用コード137へ */
          if (!codeW && st && st.rules && st.rules.break2h &&
              finalSpan && finalSpan.startMin === 720 && finalSpan.endMin === 1260) codeW = '137';
          /* 特例: 職員別の時間帯→専用コード上書き(非公開 roster の rules.freeeCodeByTime・氏名非依存)。
           * 値は "開始分-終了分": "コード"(全曜日) または { code, weekdaysOnly:true }(平日=月〜金のみ適用)。
           * 例: 早7-16→専用コード = {"420-960":"127"} / 平日の日1(8-17)→専用コード = {"480-1020":{"code":"131","weekdaysOnly":true}}
           * 該当職員が当該ルールを持ち、通し区間(finalSpan)が一致した時のみ発火＝他職員・他コードに非干渉。
           * 実際の職員バインドは非公開 staff-roster.json に置く(公開コードに実名を書かない・privacy方針)。 */
          if (!codeW && st && st.rules && st.rules.freeeCodeByTime && finalSpan) {
            var ov = st.rules.freeeCodeByTime[finalSpan.startMin + '-' + finalSpan.endMin];
            if (typeof ov === 'string') {
              codeW = ov;
            } else if (ov && ov.code) {
              var applyOv = true;
              if (ov.weekdaysOnly) {
                var ymp = ym.split('-');
                var wd = new Date(parseInt(ymp[0], 10), parseInt(ymp[1], 10) - 1, d).getDay();
                applyOv = (wd >= 1 && wd <= 5);   /* 月(1)〜金(5)のみ＝平日 */
              }
              if (applyOv) codeW = ov.code;
            }
          }
          if (!codeW) codeW = patternMap[norm] || null;
          if (!codeW && finalSpan) {
            var patW = findPatternByTime(finalSpan.startMin, finalSpan.endMin);
            if (patW) codeW = patW.code;
          }
          if (codeW) {
            lines.push(st.empCode + ',' + dateStr + ',,' + codeW);
          } else {
            warnings.push({ name: st.name, day: d, raw: String(info2.raw),
                            reason: 'パターン未対応（対応表で指定してください）' });
          }
          continue;
        }
        /* 3) 明けのみ（勤務・入り無し）: 連勤最後の明けの日は「公休」を出力。
         *    「7)(有」のように休暇が併記されていればその休暇名を出力する。
         *    例外: 「7)(希」（明け＋希望休）は欠勤として出力する（2026-08-22 依頼）。 */
        if (info2.nightOut) {
          var nameN = '公休';
          if (info2.offPart) {
            var okey = info2.offPart.code ? Sym.normalizeCell(info2.offPart.code) : '';
            if (Sym.ALIASES && Sym.ALIASES[okey]) okey = Sym.ALIASES[okey];
            if (okey === '希') { nameN = ABSENCE_NAME; }
            else nameN = Object.prototype.hasOwnProperty.call(offNames, okey)
              ? offNames[okey]
              : (info2.offPart.kind === 'paidOff' ? '有給休暇' : '公休');
            if (!nameN) nameN = '公休'; /* 明けの日は必ず休み扱い（空設定でも公休へ） */
          }
          lines.push(st.empCode + ',' + dateStr + ',' + nameN + ',');
          continue;
        }
        /* 4) 休みのみ: 「希休」「希望休」等のエイリアスを「希」へ正規化してから休暇名を引く */
        if (info2.offPart) {
          var offKey = (Sym.ALIASES && Sym.ALIASES[norm]) ? Sym.ALIASES[norm] : norm;
          /* 「有)」「有)(」のように休みの記号に印が付いた日は、休みの記号そのもの（「有」）で休暇名を引く（反証レビュー 2026-12-01: 設定の休暇名が効かなかった） */
          if (info2.offBeforeClose && !Object.prototype.hasOwnProperty.call(offNames, offKey) && info2.offPart.code) {
            var ck = Sym.normalizeCell(info2.offPart.code);
            offKey = (Sym.ALIASES && Sym.ALIASES[ck]) ? Sym.ALIASES[ck] : ck;
          }
          var name = Object.prototype.hasOwnProperty.call(offNames, offKey)
            ? offNames[offKey]
            : (info2.offPart.kind === 'paidOff' ? '有給休暇' : '公休');
          /* 希望休(希)は必ず公休として出力する。保存設定で空になっていても公休を強制
           * （「明」等の意図的な空出力には影響させないため offKey==='希' に限定・要件2） */
          if ((!name || name === '') && offKey === '希') name = '公休';
          if (name) lines.push(st.empCode + ',' + dateStr + ',' + name + ',');
          continue;
        }
        /* 5) 解釈不能記号: 対応表に指定があれば使用、無ければ警告 */
        var code2 = patternMap[norm];
        if (code2) {
          lines.push(st.empCode + ',' + dateStr + ',,' + code2);
        } else {
          warnings.push({ name: st.name, day: d, raw: String(info2.raw),
                          reason: 'パターン未対応（対応表で指定してください）' });
        }
      }
    }
    return { csv: lines.join('\r\n') + '\r\n', rows: lines.length - 1,
             staffCount: staffCount, warnings: warnings, noCode: noCode };
  }

  /* cp932(Shift-JIS)エンコード。ASCII+埋め込みマップ外の文字は '?' に置換し unknown へ記録 */
  function encodeSjis(str) {
    var bytes = [];
    var unknown = [];
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      var cc = str.charCodeAt(i);
      if (cc < 0x80) { bytes.push(cc); continue; }
      var m = SJIS_MAP[ch];
      if (m) { for (var j = 0; j < m.length; j++) bytes.push(m[j]); }
      else { bytes.push(63); if (unknown.indexOf(ch) < 0) unknown.push(ch); }
    }
    return { bytes: new Uint8Array(bytes), unknown: unknown };
  }

  /* freee従業員一覧（コピペ文字列）→ [{code, fullName}]。
   * 行内の「英字+数字」トークンをコード、数字を含まない日本語セルを氏名とみなす */
  function parseEmployeePaste(text) {
    var out = [];
    var lines = String(text || '').split(/\r\n|\r|\n/);
    for (var i = 0; i < lines.length; i++) {
      var cells = lines[i].split(/[\t,]/);
      if (cells.length < 2) cells = lines[i].trim().split(/\s{2,}|\s/);
      var code = null, name = null;
      for (var c = 0; c < cells.length; c++) {
        var v = String(cells[c]).trim();
        if (!v) continue;
        if (!code && /^[A-Za-z]\d{2,5}$/.test(v)) { code = v; continue; }
        if (!name && /[぀-ヿ㐀-鿿]/.test(v) && !/[0-9０-９@]/.test(v) && v.length >= 2) {
          name = v.split('　').join(' ');
        }
      }
      if (code && name) out.push({ code: code, fullName: name });
    }
    return out;
  }

  /* 取込結果を職員へ突合（完全一致 → 姓一致が一意な場合のみ） */
  function matchEmployees(staffList, parsed) {
    var assigned = {}, ambiguous = [], unmatched = [];
    for (var i = 0; i < parsed.length; i++) {
      var p = parsed[i];
      var flat = p.fullName.split(' ').join('');
      var exact = [], prefix = [];
      for (var s = 0; s < staffList.length; s++) {
        var nm = String(staffList[s].name).split(' ').join('').split('　').join('');
        if (!nm) continue;
        if (nm === flat) exact.push(staffList[s]);
        else if (flat.indexOf(nm) === 0) prefix.push(staffList[s]);
      }
      var hit = exact.length === 1 ? exact[0] : (exact.length === 0 && prefix.length === 1 ? prefix[0] : null);
      if (hit) assigned[hit.id] = p.code;
      else if (exact.length + prefix.length > 1) ambiguous.push(p);
      else unmatched.push(p);
    }
    return { assigned: assigned, ambiguous: ambiguous, unmatched: unmatched };
  }

  var api = {
    FREEE_PATTERNS: FREEE_PATTERNS,
    DEFAULT_FREEE_PATTERNS: DEFAULT_FREEE_PATTERNS,
    DEFAULT_OFF_NAMES: DEFAULT_OFF_NAMES,
    findPatternByTime: findPatternByTime,
    suggestForSymbol: suggestForSymbol,
    buildCsv: buildCsv,
    encodeSjis: encodeSjis,
    parseEmployeePaste: parseEmployeePaste,
    matchEmployees: matchEmployees,
    getPatterns: getPatterns,
    patternsStatus: patternsStatus,
    reloadPatterns: reloadPatterns,
    parsePatternsText: parsePatternsText,
    serializePatterns: serializePatterns,
    savePatternsText: savePatternsText
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftFreee = api;
})();
/* この部品が最後まで動いた印（次の部品と画面の確かめが見る） */
(window.ShiftAppParts = window.ShiftAppParts || {}).symbols = 'bcf9d8c47d3b';
