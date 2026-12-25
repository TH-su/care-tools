/* kintai-names.js — 勤怠の管理画面（kintai.html）の「打刻画面の名前」（2026-12-23 本人指示・文と位置は仮置き）
 *
 * ・打刻の画面の「名前を選ぶ所」に出す人を、1人ずつ「出す／出さない」で切り替える窓。押すとすぐ保存する（元に戻せるので理由は聞かない・だれがいつ変えたかは直しの履歴に残る）。
 * ・使えるのは管理者と事務所。決めるのはデータベース（統合 0252 の kintai_clock_names_get・kintai_clock_names_put）で、この画面では決めない。
 *   勤怠の名簿（勤怠の管理者）に載っていない事務所の人には、勤怠管理の中身の代わりにこの一覧だけを出す（only）。
 * ・読むのは名前・事業所・出すか、だけ（番号・時間・有給は受け取らない）。名前は画面のメモリだけで、端末に残さない。
 * ・表示は textContent と createElement だけ（代入0か所）。画面だけで印刷しない。
 */
(function () {
  'use strict';
  var LEAD = '「出さない」にした人は、打刻画面の名前を選ぶ所に出なくなります。タブレットには5分ほどで届きます。';
  var LEAD2 = '打刻の記録・勤怠・有給は変わりません。番号での打刻は、出さない人も使えます（同じ誕生日の人がほかにいる人は、名前を出さないと打刻できません）。新しい職員は「出す」で始まります。';
  var ONLY = 'このアカウントで使えるのは「打刻画面の名前」だけです。勤怠管理のほかの画面も使う時は、管理者に「設定」タブの「勤怠の管理者」で足してもらってください（管理者の方は、ログインの画面で2段階認証を済ませると使えます）。';
  /* 勤怠管理を使える人の窓だけに出す（名簿に無い事務所の人には社保の見張りが無い） */
  var LEAD3 = '職員マスタと結んでいない人を「出さない」にすると、社保の知らせと「職員マスタとの突き合わせ」の一覧にも出なくなります。';
  var WAIT_MS = 12000;   /* 返事を待つ長さ（打刻の画面と同じ） */
  var dlg = null;

  function rpc(name, args) {
    var call = Promise.resolve().then(function () { return window.SUAuth.client().rpc(name, args || {}); });
    return Promise.race([call, new Promise(function (_, ng) { setTimeout(function () { ng(new Error('timeout')); }, WAIT_MS); })]).then(function (r) {
      if (r && r.error) throw r.error;
      var d = r ? r.data : null;
      if (!d || d.ok !== true) { var e = new Error('ng'); e.kintai = (d && d.error) || 'ng'; throw e; }
      return d;
    });
  }
  function isNet(e) { return !(e && e.kintai) && (navigator.onLine === false || /failed to fetch|network|load failed|timeout/i.test(String((e && e.message) || ''))); }
  function noDb(e) { var c = e && e.code; return c === 'PGRST202' || c === '42883'; }
  function msgOf(e) {
    if (e && e.kintai === 'notfound') return 'この人は休止になったか、もういません。開き直してください。';
    if (e && e.code === '42501') return 'このアカウントでは切り替えられません（切り替えられるのは事務所・管理者だけです）。';
    if (noDb(e)) return 'まだ使えません（データベースの更新が必要です）。管理者に知らせてください。';
    if (isNet(e)) return '通信できませんでした。電波・Wi-Fi を確かめてから、もう一度押してください。';
    return 'うまくいきませんでした。少し待ってから、もう一度押してください。';
  }
  function note(w, e) {
    if (e && (e.code === '42501' || e.kintai === 'notfound' || noDb(e))) return;   /* 決まりどおりの断り・まだ無い仕組みは不具合の報告に回さない */
    try { if (window.SUErrors && window.SUErrors.note) window.SUErrors.note('打刻画面の名前: ' + w, e); } catch (_) { /* 記録できなくても続ける */ }
  }
  function el(tag, cls, text) { var x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; }
  function btn(cls, text) { var b = el('button', cls, text); b.type = 'button'; return b; }
  function rowsOf(d) {
    return (d && Array.isArray(d.staff) ? d.staff : []).filter(function (s) { return s && typeof s.id === 'string' && s.id && typeof s.name === 'string' && s.name; })
      .map(function (s) { return { id: s.id, name: s.name, office: typeof s.office === 'string' ? s.office : '', on: s.visible !== false }; });
  }

  /* 一覧を box の中に組む。opt: officeName（事業所の呼び名）・onChange(id, on)（保存できた時）。読めたら true、読めなければ理由を投げる */
  function fill(box, opt) {
    box.textContent = '';
    var wait = el('p', 'empty', '名前を読んでいます…'); wait.setAttribute('role', 'status'); box.appendChild(wait);
    return rpc('kintai_clock_names_get').then(function (d) {
      var rows = rowsOf(d), off = false;
      box.textContent = '';
      box.appendChild(el('p', 'kn-lead', LEAD));
      box.appendChild(el('p', 'help', LEAD2));
      if (opt && opt.manage) box.appendChild(el('p', 'help', LEAD3));
      var bar = el('div', 'kn-bar'), all = btn('btn', ''), hid = btn('btn', ''), msg = el('span', 'kn-msg');
      bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '一覧に並べる人');
      msg.setAttribute('role', 'status'); msg.setAttribute('aria-live', 'polite');
      bar.appendChild(all); bar.appendChild(hid);
      box.appendChild(bar); box.appendChild(msg);
      var ul = el('ul', 'kn-list'); box.appendChild(ul);
      function count() {
        var n = rows.filter(function (r) { return !r.on; }).length;
        all.textContent = '全員 ' + rows.length + '人'; hid.textContent = '出さない人だけ ' + n + '人';
        all.setAttribute('aria-pressed', String(!off)); hid.setAttribute('aria-pressed', String(off));
      }
      /* 絞り込みは押した時だけ当てる（切り替えた人の行が指の下から消えないように） */
      function filter() {
        var n = 0;
        rows.forEach(function (r) { r.li.hidden = off && r.on; if (!r.li.hidden) n++; });
        none.hidden = n > 0;
        none.textContent = rows.length ? '「出さない」にしている人はいません。' : '職員がいません。';
      }
      function show(r) {
        r.li.classList.toggle('off', !r.on);
        r.bOn.setAttribute('aria-pressed', String(r.on)); r.bOff.setAttribute('aria-pressed', String(!r.on));
      }
      function say(t, ng) { msg.classList.toggle('ng', !!ng); msg.textContent = t; }
      /* 失敗はその人の行に残す（続けて別の人を切り替えても消えない）。窓を閉じた後の失敗は窓で知らせる */
      function bad(r, t) {
        r.err.textContent = t; r.err.hidden = false; say(r.name + ' さん: ' + t, true);
        if (!document.body.contains(box)) alert('打刻画面の名前: ' + r.name + ' さん\n' + t);
      }
      function done(r, to) {
        var ch = r.on !== to; r.on = to; show(r); count();
        try { if (ch && opt && opt.onChange) opt.onChange(r.id, to); } catch (e) { note('画面への反映', e); }
      }
      /* 今と同じ方を押した時も送る（ほかの人が先に変えていた時に正しく直る。もう同じならデータベースは何も変えない） */
      function set(r, to) {
        if (r.busy) return;
        r.busy = true; r.li.setAttribute('aria-busy', 'true'); r.li.classList.add('busy');
        r.err.hidden = true; r.err.textContent = ''; say(r.name + ' さん: 保存しています…');
        rpc('kintai_clock_names_put', { p_staff_id: r.id, p_visible: to }).then(function () {
          done(r, to); say(r.name + ' さんを' + (to ? '「出す」' : '「出さない」') + 'にしました。');
        })['catch'](function (e) {
          note('保存', e);
          if (!isNet(e)) { bad(r, '保存していません。' + msgOf(e)); return; }
          /* 返事だけが届かないことがあるので、今の印を読み直して決める（保存できたのに「していません」と言わない） */
          say(r.name + ' さん: 保存できたか確かめています…');
          return rpc('kintai_clock_names_get').then(function (d2) {
            var now = rowsOf(d2).filter(function (x) { return x.id === r.id; })[0];
            if (now && now.on === to) { done(r, to); say(r.name + ' さんを' + (to ? '「出す」' : '「出さない」') + 'にしました。'); }
            else bad(r, '保存していません。' + msgOf(now ? e : { kintai: 'notfound' }));
          }, function () { bad(r, '保存できたか確かめられません。電波・Wi-Fi を確かめてから、もう一度押してください。'); });
        }).then(function () { r.busy = false; r.li.removeAttribute('aria-busy'); r.li.classList.remove('busy'); });
      }
      rows.forEach(function (r) {
        var li = el('li'), nm = el('div', 'kn-nm'), g = el('div', 'kn-sw');
        nm.appendChild(el('b', '', r.name));
        var of = opt && opt.officeName ? opt.officeName(r.office) : '';
        if (of) nm.appendChild(el('span', 'raw', of));
        r.err = el('span', 'kn-err'); r.err.hidden = true; nm.appendChild(r.err);
        g.setAttribute('role', 'group'); g.setAttribute('aria-label', r.name + ' さんを打刻画面に');
        r.bOn = btn('', '出す'); r.bOff = btn('', '出さない');
        r.bOn.addEventListener('click', function () { set(r, true); });
        r.bOff.addEventListener('click', function () { set(r, false); });
        g.appendChild(r.bOn); g.appendChild(r.bOff);
        li.appendChild(nm); li.appendChild(g); r.li = li; show(r); ul.appendChild(li);
      });
      var none = el('p', 'empty'); box.appendChild(none);
      all.addEventListener('click', function () { off = false; count(); filter(); });
      hid.addEventListener('click', function () { off = true; count(); filter(); });
      count(); filter();
      return true;
    });
  }

  /* 窓で開く（勤怠管理を使える人・画面の上のボタンから） */
  function open(opt) {
    if (!dlg) {
      dlg = el('dialog', 'no-print'); dlg.id = 'kn-dlg'; dlg.setAttribute('aria-labelledby', 'kn-h');
      var h = el('div', 'dlg-h', '打刻画面の名前'), b = el('div', 'dlg-b'), f = el('div', 'dlg-f'), c = btn('btn pri', '閉じる');
      h.id = 'kn-h'; h.tabIndex = -1; dlg._h = h; c.addEventListener('click', function () { dlg.close(); b.textContent = ''; });
      f.appendChild(c); dlg.appendChild(h); dlg.appendChild(b); dlg.appendChild(f); document.body.appendChild(dlg);
      dlg.addEventListener('close', function () { if (!dlg.open) b.textContent = ''; });   /* 閉じたら名前を画面に残さない（Esc で閉じた時も）。すぐ開き直した窓の中身は消さない */
      dlg._b = b;
    }
    if (dlg.open) return;
    var box = el('div'); dlg._b.textContent = ''; dlg._b.appendChild(box); dlg.showModal(); dlg._h.focus();
    fill(box, opt)['catch'](function (e) {
      note('読み込み', e);
      box.textContent = ''; var p = el('div', 'band ng', msgOf(e)); p.setAttribute('role', 'alert'); box.appendChild(p);
    });
  }

  /* 勤怠の名簿に無い事務所の人: 断りの帯（host の中にもう出ている）を、この一覧だけの画面に替える。読めない時は帯のまま */
  function only(host, opt) {
    var box = el('div');
    return fill(box, opt).then(function () {
      host.textContent = '';
      var b = el('div', 'band warn', ONLY), cd = el('section', 'cd kn-only no-print'), h = el('h2', '', '打刻画面の名前');
      b.setAttribute('role', 'status'); h.id = 'kn-oh'; cd.setAttribute('aria-labelledby', 'kn-oh');
      cd.appendChild(h); cd.appendChild(box); host.appendChild(b); host.appendChild(cd);
      document.documentElement.classList.add('kn-only-on');   /* 使えないタブ・月分の行を隠す（kintai.html の CSS） */
      return true;
    }, function (e) { note('読み込み', e); return false; });
  }
  window.KintaiNames = { open: open, only: only };
})();
