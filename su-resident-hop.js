/* su-resident-hop.js — 「この方の画面：」の行き来のボタン（代表者の決定 2026-11-02 案A）
 *
 * ある方で開いている画面の本人確認の帯（「〇〇さんを開いています」）の中に、同じ方の別の画面へ移るボタンを並べる。
 * ・同じタブで移る（target を付けない）。保存していない編集の確かめは、各画面の「離れる前の確かめ」に任せる
 * ・行き先へ渡すのは入居者マスタの番号（利用者No）だけ。氏名は URL に載せない
 *   （家族構成図も番号だけ。氏名は家族構成図が共有名簿で番号から引く・代表者の決定 2026-11-13）
 * ・現場の端末（su_device_role==='field'）では、事務所向けの画面（入居者マスタ・週間計画・申送ビューア・計画書・担当者会議・受診連絡・事故報告書）と、
 *   家族構成図（fieldHide）への行き先を出さない
 * ・今の画面は出さない。番号の形が正しくない時は何も出さない
 * ・画面だけ（.srh は @media print で消す）。外からの値は全部エスケープする。例外を外に出さない
 * 使い方: SUResHop.html('facesheet.html', 番号, 氏名) が帯に足す HTML を返す（出せない時は ''）。
 *   氏名は行き先へ渡さない（2026-11-13）。氏名が分からない時に家族構成図のボタンを出さない決まりにだけ使う（今までの見た目のまま）
 */
(function () {
  'use strict';
  if (window.SUResHop) return;

  /* 行き先（並び順＝帯に並ぶ順）。office: 事務所向け（現場の端末では出さない） */
  var TARGETS = [
    { href: 'resident-master.html', ic: '🗂️', nm: '入居者マスタ', q: 'id', office: true },
    { href: 'facesheet.html', ic: '📄', nm: 'フェイスシート', q: 'masterId' },
    { href: 'genogram.html', ic: '🌳', nm: '家族構成図', q: 'resident', fieldHide: true, needName: true },   // 現場の端末・氏名の分からない時は出さない（番号だけで渡すようにした後も今までどおり）
    { href: 'care-schedule.html', ic: '📅', nm: '週間計画', q: 'masterId', office: true },
    { href: 'weight-record.html', ic: '⚖️', nm: '体重管理', q: 'masterId' },
    { href: 'moushiokuri-viewer.html', ic: '📝', nm: '申送ビューア', q: 'masterId', office: true },   // 現場の端末では起動時に止まる画面
    { href: '../haiben-record/haiben-record.html', ic: '🚽', nm: '排泄ケア記録', q: 'masterId' },
    { href: 'training-plan.html', ic: '🏃', nm: '計画書', q: 'masterId', office: true, kind: '通所' },   // kind: その事業所が施設に無い時は出さない（2026-12-13）
    { href: 'care-meeting.html', ic: '🤝', nm: '担当者会議', q: 'resident', office: true },
    { href: 'hospital-visit.html', ic: '🏥', nm: '受診連絡', q: 'resident', office: true },   // 2026-12-25 本人の指示で足した3つ
    { href: 'accident-report.html', ic: '⚠️', nm: '事故報告書', q: 'resident', office: true },
    { href: '../care-log/#/karte/m/', ic: '📈', nm: 'ケアログのカルテ', path: true }   // ケアログは番号を URL の最後に付けて受ける（氏名は渡さない）
  ];
  var ID_RE = /^[0-9A-Za-z_-]{1,32}$/;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function isField() {
    try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return false; }
  }
  function linkOf(t, id) {
    if (t.path) return t.href + encodeURIComponent(id);
    return t.href + '?' + t.q + '=' + encodeURIComponent(id);
  }
  /* その事業所がこの施設にあるか（2026-12-13 代表者の決定「通所・訪問の無い施設も導入できるようにする」）。施設情報に書いていない時だけ false・読めない時は true（今までどおり出す） */
  function hasOffice(k) {
    try { return !(window.SUFacility && typeof SUFacility.has === 'function' && SUFacility.has(k) === false); } catch (e) { return true; }
  }
  /* 帯に並べる行き先の一覧（試験からも使う） */
  function targets(current, id, name, field) {
    if (id == null) return [];
    id = String(id).trim();
    if (!ID_RE.test(id)) return [];
    var out = [];
    for (var i = 0; i < TARGETS.length; i++) {
      var t = TARGETS[i];
      if (t.href === current) continue;
      if (field && t.office) continue;
      if (field && t.fieldHide) continue;
      if (t.needName && !name) continue;
      if (t.kind && !hasOffice(t.kind)) continue;
      out.push({ href: linkOf(t, id), ic: t.ic, nm: t.nm });
    }
    return out;
  }
  function html(current, id, name) {
    try {
      var list = targets(current, id, name, isField());
      if (!list.length) return '';
      return '<span class="srh" role="group" aria-label="この方の画面">' +
        '<span class="srh-lbl">この方の画面：</span>' +
        list.map(function (t) {
          return '<a class="srh-a" href="' + esc(t.href) + '"><span aria-hidden="true">' + esc(t.ic) + '</span> ' + esc(t.nm) + '</a>';
        }).join('') + '</span>';
    } catch (e) {
      try { if (window.SUErrors && typeof SUErrors.note === 'function') SUErrors.note('行き来の帯', e && e.message, 'su-resident-hop.js'); } catch (e2) { /* 記録もできない時は黙る（画面の動きを止めない） */ }
      return '';
    }
  }
  /* 同じ帯を、HTML の文字列を使わずに部品で組み立てて返す（文字列を差し込まない決まりの画面向け）。出せない時は null */
  function node(current, id, name) {
    try {
      var list = targets(current, id, name, isField());
      if (!list.length) return null;
      var wrap = document.createElement('span');
      wrap.className = 'srh'; wrap.setAttribute('role', 'group'); wrap.setAttribute('aria-label', 'この方の画面');
      var lbl = document.createElement('span'); lbl.className = 'srh-lbl'; lbl.textContent = 'この方の画面：';
      wrap.appendChild(lbl);
      list.forEach(function (t) {
        var a = document.createElement('a'); a.className = 'srh-a'; a.href = t.href;
        var ic = document.createElement('span'); ic.setAttribute('aria-hidden', 'true'); ic.textContent = t.ic;
        a.appendChild(ic); a.appendChild(document.createTextNode(' ' + t.nm));
        wrap.appendChild(a);
      });
      return wrap;
    } catch (e) {
      try { if (window.SUErrors && typeof SUErrors.note === 'function') SUErrors.note('行き来の帯', e && e.message, 'su-resident-hop.js'); } catch (e2) { /* 記録もできない時は黙る（画面の動きを止めない） */ }
      return null;
    }
  }
  window.SUResHop = { html: html, node: node, targets: targets, TARGETS: TARGETS };
})();
