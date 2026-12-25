/* 左右比較の盤面（全支援 週間俯瞰の ?view=compare）の処理。左右比較（overview-compare.html）を全支援 週間俯瞰へ統合した時に、
   統合の前の画面に直書きしていた2つの処理（左右の連動・幅700px以下のタブ）をそのまま移し、それぞれの頭に盤面の印の確かめを1行だけ足した（本人指示 2026-12-06）。
   比較の盤面（頭の印 data-ov-mode が compare）の時だけ動き、全支援・訪問の盤面では何もしない。
   端末に残すのは今までどおり連動の入／切（ocmp_sync）と選んだタブ（ocmp_tab）だけ。 */
'use strict';
/* 比較の盤面は自分では何も読まない（読むのは左右の枠の中の画面）ので、全支援俯瞰の「接続先が入っていません」の帯（su-cfg-hint.js）を外に出さない。
   統合の前の左右比較はこの部品を読んでいなかった。枠の中の画面は今までどおり自分の帯を出す（2026-12-06） */
(function () {
  if (document.documentElement.getAttribute('data-ov-mode') !== 'compare') return;
  try { if (window.SUCfgHint && typeof window.SUCfgHint.quiet === 'function') window.SUCfgHint.quiet(); } catch (e) { /* 帯の失敗で止めない */ }
})();
/* 左右iframeの表示連動。各iframeが公開する
   window.OVLINK（centerTime/scrollToTime/centerDay/scrollToDay/setZoom/getZoom/onZoom）を使い
   ①縦スクロール＝中央時刻を合わせる ②横スクロール＝中央の曜日位置を合わせる
   ③ズーム＝倍率を揃える（同じ倍率＝1時間の高さが同じ＝同じ時間帯が同じ高さで並ぶ）。
   縦横とも生pxではなく「時刻」「曜日位置」という意味単位でやり取りするため、倍率や盤面幅が違っても一致する。
   同一オリジン前提（GitHub Pages 同ディレクトリ）。
   ★このシェルは iframe の scrollTop/zoom 設定と DOM 読取のみ。共有データ・localStorage へ書き込まない。
   ★エコー抑止に setTimeout/requestAnimationFrame を使わない：背景タブでは rAF が止まりフラグが解除されず
     連動が永久に効かなくなるため。代わりに「自分が設定した値と一致する通知は無視」する値ベース判定を使う。 */
(function () {
  if (document.documentElement.getAttribute('data-ov-mode') !== 'compare') return;   // 比較の盤面（?view=compare）の時だけ動く
  var A = document.getElementById('fVisit');    // 訪問
  var B = document.getElementById('fSupport');  // 全支援
  var syncOn = document.getElementById('syncOn');

  function kit(ifr)   { try { return ifr.contentWindow && ifr.contentWindow.OVLINK; } catch (e) { return null; } }
  function wrapOf(ifr){ try { return ifr.contentDocument && ifr.contentDocument.getElementById('boardWrap'); } catch (e) { return null; } }
  function boardOf(ifr){ try { return ifr.contentDocument && ifr.contentDocument.getElementById('board'); } catch (e) { return null; } }

  // 比較ビューでは各ペインの印刷ボタン・入れ子の切替スイッチ/比較リンクを隠す
  // （iframe内印刷はA3縦1枚を保証できないため入口を閉じる。単独画面の印刷機能は不変）。
  function tidyPane(ifr) {
    try {
      var d = ifr.contentDocument; if (!d) return;
      var pb = d.getElementById('btnPrint'); if (pb) pb.style.display = 'none';
      var pm = d.getElementById('btnPrintMonth'); if (pm) pm.style.display = 'none';   // 4週を1枚（2026-12-09）も枠の中では閉じる
      var pa = d.getElementById('btnPrintAccept'); if (pa) pa.style.display = 'none';   // 受入れ案内（2026-12-17）も枠の中では閉じる
      var hide = d.querySelectorAll('.ovsw, .ovcmp');
      for (var i = 0; i < hide.length; i++) hide[i].style.display = 'none';
      // 枠の中では「← メニュー」も出さない（この画面の見出しに同じ道がある・2026-11-12）
      var back = d.querySelectorAll('.su-menu-row, .su-menu-back');
      for (var j = 0; j < back.length; j++) back[j].style.display = 'none';
    } catch (e) {}
  }

  // ── スクロール連動（縦=時刻・横=曜日の両方。エコー判定は「直前に自分が設定した位置と一致するか」） ──
  var expect = { v: null, s: null };            // プログラム的に設定した直近の {top,left}
  // 相手ペインを「同じ時刻・同じ曜日」に合わせる
  function applyView(ifr, key, t, d) {
    var k = kit(ifr), w = wrapOf(ifr);
    if (!k || !w) return;
    var bt = w.scrollTop, bl = w.scrollLeft;
    k.scrollToTime(t);
    if (d !== null && typeof k.scrollToDay === 'function') k.scrollToDay(d);
    if (w.scrollTop !== bt || w.scrollLeft !== bl) {
      expect[key] = { top: w.scrollTop, left: w.scrollLeft };   // clamp 後の実値を記録
    } else if (!isEcho(key, w)) {
      // 位置が動かなければ scroll イベントは出ないので記録は残さない。ただし「未配送のエコー記録」と
      // 一致する場合は消さない（消すと後から届いた本物のエコーを実操作と誤認して1回押し戻してしまう）。
      expect[key] = null;
    }
  }
  function isEcho(key, w) {
    var e = expect[key];
    return !!e && Math.abs(w.scrollTop - e.top) <= 1 && Math.abs(w.scrollLeft - e.left) <= 1;
  }
  function onScroll(srcIfr, srcKey, dstIfr, dstKey) {
    var w = wrapOf(srcIfr); if (!w) return;
    if (isEcho(srcKey, w)) {
      expect[srcKey] = null; return;            // 自分が設定した分の反響＝無視（連続スクロールは妨げない）
    }
    expect[srcKey] = null;
    if (!syncOn.checked) return;
    var ks = kit(srcIfr); if (!ks) return;
    applyView(dstIfr, dstKey, ks.centerTime(), (typeof ks.centerDay === 'function') ? ks.centerDay() : null);
  }

  // ── ズーム連動（±ボタン・2本指ピンチ・ctrl+wheel はすべて setZoom を通るのでこの1経路で捕捉） ──
  // setZoom → onZoom は同期呼び出しのため、再入フラグだけで反響を止められる（タイマー不要）。
  var inZoom = false;
  function onZoomFrom(srcIfr, dstIfr, dstKey, z) {
    if (!syncOn.checked || inZoom) return;
    inZoom = true;
    try {
      var ks = kit(srcIfr), kd = kit(dstIfr);
      if (ks && kd) {
        if (Math.abs(kd.getZoom() - z) > 0.001) kd.setZoom(z);   // 倍率を揃える
        // 倍率変更後に時刻と曜日を合わせ直す（拡大すると横にもはみ出すため横も必要）
        applyView(dstIfr, dstKey, ks.centerTime(), (typeof ks.centerDay === 'function') ? ks.centerDay() : null);
      }
    } finally { inZoom = false; }
  }

  // ── 起動時：両ペインの倍率を「狭い方に合わせて」揃える（最初から同じ時間スケールで並ぶ） ──
  // ★全支援は N週集計の取得後に描画されるため iframe の load 時点では盤面が空。
  //   空のまま測ると最小幅(50+96×7=722px)で確定してしまい、描画後にはみ出したまま直らない。
  //   そこで #bCanvas に子要素が入る＝描画完了を待ってから測る。
  function rendered(ifr) {
    try {
      var c = ifr.contentDocument && ifr.contentDocument.getElementById('bCanvas');
      return !!(c && c.children.length);
    } catch (e) { return false; }
  }
  function fitZoom(ifr) {
    var bd = boardOf(ifr), w = wrapOf(ifr), k = kit(ifr);
    if (!bd || !w || !k || !w.clientWidth) return null;           // レイアウト未確定
    var z = k.getZoom() || 1;
    // getBoundingClientRect は zoom が必ず反映される。scrollWidth は zoom の扱いにブラウザ差があるため使わない。
    var rect = bd.getBoundingClientRect();
    var natural = (rect.width || bd.scrollWidth) / z;             // 等倍換算した盤面幅
    if (!natural) return null;
    return (natural > w.clientWidth + 4) ? Math.max(0.5, w.clientWidth / natural) : 1;
  }
  var equalized = false;
  function equalize() {
    if (equalized || !syncOn.checked) return;
    var ka = kit(A), kb = kit(B);
    if (!ka || !kb) return;
    if (!rendered(A) || !rendered(B)) return;                     // 両盤面の描画完了まで待つ
    var fa = fitZoom(A), fb = fitZoom(B);
    if (fa === null || fb === null) return;                       // 両ペインのレイアウト確定まで待つ
    var z = Math.min(fa, fb);                                     // 狭い方に合わせる＝両方が収まる
    inZoom = true;                                                // 揃える間の相互通知を止める
    try { ka.setZoom(z); kb.setZoom(z); } finally { inZoom = false; }
    applyView(B, 's', ka.centerTime(), (typeof ka.centerDay === 'function') ? ka.centerDay() : null);
    equalized = true;                                             // 成功後に確定（例外時は次回 tick で再試行）
  }

  // ── 配線（多重登録を防ぐためペインごとに1回だけ） ──
  var bound = { v: false, s: false };
  function bindOnce(ifr, key, other, otherKey) {
    if (bound[key]) return true;
    var w = wrapOf(ifr), k = kit(ifr);
    if (!w || !k) return false;
    w.addEventListener('scroll', function () { onScroll(ifr, key, other, otherKey); }, { passive: true });
    k.onZoom = function (z) { onZoomFrom(ifr, other, otherKey, z); };
    bound[key] = true;
    return true;
  }

  // OVLINK・レイアウト・盤面描画が整うまでポーリング（全支援は N週集計の取得→描画を待つ）。
  // 例外で鎖が死なないよう try で包み、タイマーは常に1本に正規化する（複数鎖が tries を食い合うのを防ぐ）。
  var tries = 0, timer = 0;
  function schedule() {
    if (timer) clearTimeout(timer);
    timer = setTimeout(tick, 200);
  }
  function tick() {
    timer = 0;
    try {
      bindOnce(A, 'v', B, 's');
      bindOnce(B, 's', A, 'v');
      equalize();
    } catch (e) {}                               // 一度の失敗でポーリングを止めない
    if (bound.v && bound.s && equalized) { if (warn) showLegend(); return; }   // 後から整ったら知らせを消す
    if (tries++ > 150) { showGiveUp(); return; } // 約30秒（12週取得＋描画の待ちを含む上限）。あきらめた時は画面で知らせる
    schedule();
  }

  function onLoad(ifr, key) {
    bound[key] = false;                          // iframe 再読込時は配線をやり直す
    expect[key] = null;
    equalized = false;                           // 再読込側は倍率1に戻るため揃え直す（片側だけズレたまま固定になるのを防ぐ）
    tidyPane(ifr);
    tries = 0;
    tick();
  }
  A.addEventListener('load', function () { onLoad(A, 'v'); });
  B.addEventListener('load', function () { onLoad(B, 's'); });

  // 連動の入／切を端末に覚え、読み込み直しても戻す（2026-10-22 代表者の決定 B）。残すのはこの1つだけ・決まった値だけを受け付ける
  var SYNC_KEY = 'ocmp_sync';
  try { if (localStorage.getItem(SYNC_KEY) === '0') syncOn.checked = false; } catch (eS) { /* 読めなければ既定（入） */ }
  syncOn.addEventListener('change', function () {
    try { localStorage.setItem(SYNC_KEY, syncOn.checked ? '1' : '0'); } catch (eW) { /* 残せなくても画面は動く */ }
  });
  // 凡例は連動スイッチの状態に合わせて言い換える
  var legend = document.getElementById('cmpLegend');
  var LEGEND_ON = '連動中：縦に動かすと同じ時刻、横に動かすと同じ曜日、拡大・縮小すると同じ倍率に、もう片方がそろいます。';
  var LEGEND_OFF = '連動を切っています：左右は別々に動きます。「時刻・曜日・倍率を連動」を入れると、次に動かした時からまたそろいます。';
  function showLegend() { warn = null; if (legend) legend.textContent = syncOn.checked ? LEGEND_ON : LEGEND_OFF; }   // 言い換えると、あきらめた知らせも消える
  // 連動の準備ができずにあきらめた時の知らせ（連動が入の時だけ）。凡例の中に textContent で足す
  var warn = null;
  var GIVEUP = '連動の準備ができませんでした。ページを読み込み直してください';
  var GIVEUP_ALT = [['support-overview.html?view=visit', '訪問だけで見る'], ['support-overview.html', '全支援だけで見る']];
  function showGiveUp() {
    if (!legend || !syncOn.checked || warn) return;
    showLegend();
    var el = document.createElement('span');
    el.className = 'sync-warn';
    el.textContent = GIVEUP;
    legend.appendChild(el);
    /* 連動なしで片方だけを見る道（2026-11-13 代表者の決定・文は仮置き）。行き先は見出しの「訪問だけ」「全支援だけ」と同じ・同じタブで開く。
       凡例の子に平らに足す（凡例を言い換えると一緒に消える）。文は textContent で入れる */
    for (var gi = 0; gi < GIVEUP_ALT.length; gi++) {
      var a = document.createElement('a');
      a.className = 'sync-alt';
      a.href = GIVEUP_ALT[gi][0];
      a.textContent = GIVEUP_ALT[gi][1];
      legend.appendChild(a);
    }
    warn = el;
  }
  syncOn.addEventListener('change', showLegend);
  showLegend();
  tick();
})();
/* 幅700px以下のタブ（訪問／全支援）。選んだ方だけを見せ、もう片方は隠すだけで読み込み直さない（2026-11-13 代表者の指示）。
   ★端末に残すのは選んだタブ（ocmp_tab・'visit'／'support'）だけ。それ以外の値は既定の「訪問」。氏名・業務データは残さない。
   ★幅は JS で見ない。.panes の data-tab を書き換えるだけで、効くのは CSS の 700px 以下の中だけ（701px 以上・印刷は変わらない）。 */
(function () {
  if (document.documentElement.getAttribute('data-ov-mode') !== 'compare') return;   // 比較の盤面（?view=compare）の時だけ動く
  var TAB_KEY = 'ocmp_tab';
  var KNOWN = { visit: 'paneVisit', support: 'paneSupport' };
  var panes = document.getElementById('cmpPanes');
  var tabs = [document.getElementById('tabVisit'), document.getElementById('tabSupport')];
  if (!panes || !tabs[0] || !tabs[1]) return;
  function note(where, e) { try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('左右比較のタブ', e, 'ovcmp:' + where); } catch (_) {} }
  function known(v) { return Object.prototype.hasOwnProperty.call(KNOWN, v); }

  // タブを読み上げで「タブ」と分かるのは、タブが出ている 700px 以下の時だけにする（701px 以上は2画面とも見えている）
  var mq = null;
  try { mq = window.matchMedia ? window.matchMedia('screen and (max-width: 700px)') : null; } catch (eM) { note('mq', eM); }
  function applyRoles() {
    var narrow = !!(mq && mq.matches);
    for (var id in KNOWN) {
      if (!known(id)) continue;
      var p = document.getElementById(KNOWN[id]); if (!p) continue;
      if (narrow) { p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', id === 'visit' ? 'tabVisit' : 'tabSupport'); }
      else { p.removeAttribute('role'); p.removeAttribute('aria-labelledby'); }
    }
  }

  function select(v, focus) {
    if (!known(v)) v = 'visit';
    panes.setAttribute('data-tab', v);
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute('data-tab') === v;
      tabs[i].setAttribute('aria-selected', on ? 'true' : 'false');
      tabs[i].tabIndex = on ? 0 : -1;
      if (on && focus) tabs[i].focus();
    }
    return v;
  }
  function save(v) { try { localStorage.setItem(TAB_KEY, v); } catch (eW) { note('save', eW); } }

  var saved = null;
  try { saved = localStorage.getItem(TAB_KEY); } catch (eR) { note('load', eR); }
  select(known(saved) ? saved : 'visit', false);

  for (var i = 0; i < tabs.length; i++) {
    tabs[i].addEventListener('click', function () { save(select(this.getAttribute('data-tab'), false)); });
    tabs[i].addEventListener('keydown', function (ev) {
      var k = ev.key, idx = tabs.indexOf(this), next = -1;
      if (k === 'ArrowRight' || k === 'Right') next = (idx + 1) % tabs.length;
      else if (k === 'ArrowLeft' || k === 'Left') next = (idx + tabs.length - 1) % tabs.length;
      else if (k === 'Home') next = 0;
      else if (k === 'End') next = tabs.length - 1;
      if (next < 0) return;
      ev.preventDefault();
      save(select(tabs[next].getAttribute('data-tab'), true));
    });
  }
  applyRoles();
  if (mq) {
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', applyRoles);
    else if (typeof mq.addListener === 'function') mq.addListener(applyRoles);
  }
})();
