/* シフト作成の部品の並びの確かめ（2026-12-07）。build.sh が shift-app-sync.js・shift-app-print.js・shift-app-grid.js の先頭に入れる
 * （「['symbols']」を、その部品より前に読み終えているはずの部品の名前の並びに置き換える）。
 * 画面のスクリプトは機能ごとの部品（記号・同期・印刷・勤務表）に分かれ、1本ずつ別に動く。前の部品が読めなかった・途中で止まったまま
 * 次の部品が動くと、保存・同期の守り（editlock・synccore）抜きで画面が動きうるので、前の部品が最後まで動いた印がそろわない時は
 * 画面の上に職員向けの1文を出し、ここで止める（保存・同期は始めない）。印は組み立ての印（build.sh の BUILD_ID・"ba50d5087f83" を置き換える）で、
 * 違う組み立ての部品（古い控えとの混ざり）もそろっていないとみなす。そろっていれば何もしない。
 * そろわない時は1回だけ自動で読み込み直す（下の説明）。 */
(function () {
  var need = ['symbols'];
  var have = window.ShiftAppParts || {};
  for (var i = 0; i < need.length; i++) {
    if (have[need[i]] === 'ba50d5087f83') continue;
    var MSG = '画面の部品を読み込めませんでした。通信状況を確かめてから、ページを読み込み直してください。';
    try {
      if (!document.getElementById('shiftParseMissing') && !document.getElementById('shiftPartsMissing')) {
        var box = document.createElement('div');
        box.id = 'shiftPartsMissing';
        box.setAttribute('role', 'alert');
        box.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:99999;background:#c0392b;color:#fff;padding:12px 16px;font-size:16px;line-height:1.5';
        box.textContent = MSG;
        (document.body || document.documentElement).appendChild(box);
      }
    } catch (e) { /* 出せなくても下で止める */ }
    /* 1回だけ自動で読み込み直す（2026-12-16・TH-su/care-tools-reports#22）。開いたままのタブや戻したタブが前の配信の画面を
     * 端末の控えから出し、控えに無い部品だけを公開中の新しい版で読むと、組み立ての印が食い違ってここで止まる。読み込み直せば
     * 画面と部品が同じ版にそろうので、職員の手を待たずに1回だけ読み込み直す（同じタブで5分に1回まで・タブの控え sessionStorage に
     * 時刻だけを置く・控えが使えない端末では今までどおり知らせるだけ）。止める（throw）のは今までどおり＝混ざった部品のまま画面を動かさない。
     * この止めは今までどおり不具合の報告にも残る（Chrome は先に付けたエラーの見張りから順に呼ぶので、ここから報告を止められないため）。 */
    var err = new Error(MSG), again = false;
    try {
      var RK = 'shift_parts_reload_at', now = Date.now(), last = Number(sessionStorage.getItem(RK)) || 0;
      if (!(last && now >= last && now - last < 300000)) {
        sessionStorage.setItem(RK, String(now));
        again = sessionStorage.getItem(RK) === String(now);
      }
    } catch (e) { again = false; }
    if (again) {
      try { setTimeout(function () { location.reload(); }, 0); } catch (e) { /* 読み込み直せなくても下で止める */ }
    }
    throw err;
  }
})();
/* ===== src/logic/synccore.js ===== */
/* synccore.js — 同期の判断ロジック（純粋関数・ネットワーク非依存） */
(function () {
  'use strict';

  /* プル時の判断
   * local: {rev, dirty}  server: {rev}
   * → 'take-server' | 'keep-local' | 'conflict'
   */
  function decideOnPull(local, server) {
    var lRev = local && typeof local.rev === 'number' ? local.rev : 0;
    var dirty = !!(local && local.dirty);
    var sRev = server && typeof server.rev === 'number' ? server.rev : 0;
    if (sRev > lRev) return dirty ? 'conflict' : 'take-server';
    return 'keep-local';
  }

  /* サーバ側エントリが「ローカルに適用してよい有効なデータ」か。
   * data が null/undefined のもの（破損ファイルや旧バグで作られたnull）は false。
   * これを false と判定したエントリは絶対にローカルへ上書きしない（=データ消失防止）。 */
  function isUsableServerData(entry) {
    return !!(entry && entry.data !== null && entry.data !== undefined);
  }

  /* 送信キュー: キーと baseRev のみ保持（データ本体は持たず、push時に localStorage から live 取得する）。
   * ＝ _meta にデータを二重保存しない＝localStorage肥大化と保存の重さを根治。baseRevは最初の値を保持。 */
  function SyncQueue() {
    this.items = {}; /* key -> {baseRev, queuedAt, epoch?} */
  }
  /* epoch＝登録時に保持していた編集権（リース）の世代。競合時の「ローカル優先」を
   * リース連続保持中に限定する判定材料（editlock.js の conflictDecision が使う）。
   * baseRev/queuedAt と同じく既存キーは据え置き＝最初の値（最古の未送信の世代）を保つ。 */
  SyncQueue.prototype.enqueue = function (key, baseRev, now, epoch) {
    if (this.items[key]) {
      /* 既存は baseRev 据え置き＝サーバ側の競合検知を維持（最新データはpush時にlive取得） */
    } else {
      var it = { baseRev: (typeof baseRev === 'number') ? baseRev : 0, queuedAt: now || 0 };
      if (typeof epoch === 'number') it.epoch = epoch;   /* 無指定は付けない＝旧形式と同じ「不明」 */
      this.items[key] = it;
    }
  };
  /* 由来の印（第4層のサーバガード用・2026-08-23）。
   * enqueue は既存キーを据え置く仕様のため、印だけは last-write-wins の専用setterで持つ。
   * origin を渡さない呼び出し（＝通常のユーザー編集）は印を消す＝正当な書き込みが
   * 「既定値/バックアップ由来」と誤認されてサーバに拒否され続けるのを防ぐ。 */
  SyncQueue.prototype.markOrigin = function (key, origin) {
    var it = this.items[key];
    if (!it) return;
    if (origin) it.origin = String(origin);
    else if (it.origin !== undefined) delete it.origin;
  };
  SyncQueue.prototype.keys = function () {
    var out = [];
    for (var k in this.items) out.push(k);
    return out;
  };
  SyncQueue.prototype.take = function (key) {
    var it = this.items[key];
    delete this.items[key];
    return it;
  };
  SyncQueue.prototype.size = function () { return this.keys().length; };
  SyncQueue.prototype.toJSON = function () { return this.items; };
  SyncQueue.fromJSON = function (obj) {
    var q = new SyncQueue();
    if (obj) {
      for (var k in obj) {
        var it = obj[k] || {};
        /* 旧形式 {data, baseRev, queuedAt} の data は読み捨て＝肥大化した既存_metaを起動時に自動スリム化。
         * epoch を持たない旧形式は付けないまま復元＝「世代不明」として競合時は退避側に倒れる（安全側）。 */
        var rec = { baseRev: (typeof it.baseRev === 'number') ? it.baseRev : 0, queuedAt: it.queuedAt || 0 };
        if (typeof it.epoch === 'number') rec.epoch = it.epoch;
        /* 由来の印もリロードを跨いで復元する（消えると未送信の既定値が印なしで着地し、
         * サーバの出荷時リセット拒否をすり抜ける）。 */
        if (typeof it.origin === 'string') rec.origin = it.origin;
        q.items[k] = rec;
      }
    }
    return q;
  };

  /* push応答の判断: {ok, rev} | {conflict, serverRev} */
  function applyPushResult(result) {
    if (result && result.ok) return { status: 'pushed', rev: result.rev };
    if (result && result.conflict) return { status: 'conflict', serverRev: result.serverRev };
    return { status: 'error', message: result && result.error ? result.error : '不明な応答' };
  }

  /* 職員マスタの保護マージ（バックアップ/名簿インポート用・純粋関数）。
   * インポートで staff を全体置換しない:
   * ・突合は id 一致 → 氏名(空白除去)一致の順。同名が既存/インポート内で重複する名前は氏名突合しない（誤マージ防止）
   * ・マッチ職員: 既存レコードをベースに「インポート側がそのプロパティを持つ場合のみ」上書き
   *   ＝empCode(freeeコード)/status/retireMonth/rules 等を持たない古い名簿を取り込んでも消えない・先祖返りしない
   * ・既存にのみ居る職員: 常に温存（インポートで職員が消える経路を仕様として塞ぐ。不要なら個別削除で対応）
   * ・インポートにのみ居る職員: 追加
   * 返り値: { staff, report: { preserved(フィールド温存が発生した人数), added, keptLocalOnly } } */
  /* プレーンなオブジェクト（配列・null を除く）か */
  function isPlainObj(o) {
    return !!o && typeof o === 'object' && Object.prototype.toString.call(o) !== '[object Array]';
  }
  /* rules の1段マージ: base をベースに、imp が持つ項目だけ上書きする。
   * 空値('' / null / undefined)の取込は base の非空値を上書きしない（トップレベルと同じ安全側）。 */
  function mergeRules(base, imp) {
    var out = {}, k;
    for (k in base) if (Object.prototype.hasOwnProperty.call(base, k)) out[k] = base[k];
    for (k in imp) {
      if (!Object.prototype.hasOwnProperty.call(imp, k)) continue;
      var v = imp[k];
      if ((v === '' || v === null || v === undefined) &&
          out[k] !== undefined && out[k] !== null && out[k] !== '') continue;
      out[k] = v;
    }
    return out;
  }
  /* 取込側に無い項目を温存したか（report.preserved の計上用） */
  function rulesKept(mergedRules, imp) {
    for (var k in mergedRules) {
      if (Object.prototype.hasOwnProperty.call(mergedRules, k) &&
          !Object.prototype.hasOwnProperty.call(imp, k)) return true;
    }
    return false;
  }
  function mergeStaffPreserve(existing, imported) {
    var ex = (Object.prototype.toString.call(existing) === '[object Array]') ? existing : [];
    var im = (Object.prototype.toString.call(imported) === '[object Array]') ? imported : [];
    function norm(n) { return String(n === null || n === undefined ? '' : n).replace(/[\s　]/g, ''); }
    var i, k, s, nm;
    var dupName = {}, cnt = {};
    for (i = 0; i < ex.length; i++) { nm = norm(ex[i] && ex[i].name); if (nm) cnt[nm] = (cnt[nm] || 0) + 1; }
    for (nm in cnt) if (cnt[nm] > 1) dupName[nm] = true;
    var cnt2 = {};
    for (i = 0; i < im.length; i++) { nm = norm(im[i] && im[i].name); if (nm) cnt2[nm] = (cnt2[nm] || 0) + 1; }
    for (nm in cnt2) if (cnt2[nm] > 1) dupName[nm] = true;
    var used = [], exIdxById = {}, exIdxByName = {};
    for (i = 0; i < ex.length; i++) {
      used.push(false);
      s = ex[i];
      if (!s) { used[i] = true; continue; }
      if (s.id !== undefined && s.id !== null) exIdxById[String(s.id)] = i;
      nm = norm(s.name);
      if (nm && !dupName[nm]) exIdxByName[nm] = i;
    }
    var out = [], preserved = 0, added = 0;
    for (i = 0; i < im.length; i++) {
      var rec = im[i];
      if (!rec) continue;
      var bi = -1;
      if (rec.id !== undefined && rec.id !== null && exIdxById[String(rec.id)] !== undefined) bi = exIdxById[String(rec.id)];
      else { nm = norm(rec.name); if (nm && exIdxByName[nm] !== undefined) bi = exIdxByName[nm]; }
      if (bi >= 0 && !used[bi]) {
        used[bi] = true;
        var base = ex[bi], merged = {}, kept = false;
        for (k in base) if (Object.prototype.hasOwnProperty.call(base, k)) merged[k] = base[k];
        for (k in rec) {
          if (!Object.prototype.hasOwnProperty.call(rec, k)) continue;
          var v = rec[k];
          /* rules は1段深くマージする（2026-08-22）。トップレベルと同じ「インポート側が持つ項目だけ
           * 上書き」を rules の中にも適用する＝古い名簿を取り込んでも、そこに無い個人別設定
           * （freeeCodeByTime・break2h 等）が消えない。取込で先祖返りさせないという本関数の
           * 方針を rules へ広げたもので、項目を消す操作はマスタ画面での個別編集に寄せる。 */
          if (k === 'rules' && isPlainObj(v) && isPlainObj(merged[k])) {
            merged[k] = mergeRules(merged[k], v);
            if (rulesKept(merged[k], v)) kept = true;
            continue;
          }
          /* 空値('' / null)のインポートは既存の非空値を上書きしない（コード入力前に取った古いバックアップの
           * empCode:'' 等で freeeコードが消えるのを防ぐ＝安全側。空へ戻したい場合はマスタ画面で個別に消す） */
          if ((v === '' || v === null || v === undefined) &&
              merged[k] !== undefined && merged[k] !== null && merged[k] !== '') { kept = true; continue; }
          merged[k] = v;
        }
        for (k in base) {
          if (Object.prototype.hasOwnProperty.call(base, k) && !Object.prototype.hasOwnProperty.call(rec, k)) { kept = true; break; }
        }
        if (kept) preserved++;
        out.push(merged);
      } else { out.push(rec); added++; }
    }
    var keptLocalOnly = 0;
    for (i = 0; i < ex.length; i++) {
      if (used[i]) continue;
      out.push(ex[i]);
      keptLocalOnly++;
    }
    return { staff: out, report: { preserved: preserved, added: added, keptLocalOnly: keptLocalOnly } };
  }

  /* 競合時の解決方針（2026-07-23 巻き戻り事故対応）。
   * queuedAt = そのキーの最初の未送信編集の時刻（SyncQueue.enqueue は既存キーを据え置くため「最古」を保つ）。
   * 未送信が STALE_UNSENT_MS を超えて古い場合は、ローカル全面優先を止めてサーバ版を採用する
   * （眠っていた端末の古いスナップショットが、他端末の新しい編集を丸ごと巻き戻すのを防ぐ）。
   * queuedAt が不明(0/欠落)の未送信は年代を保証できないため stale 扱い＝安全側。
   * 返り値: 'local-wins' | 'server-wins-stale' */
  var STALE_UNSENT_MS = 6 * 60 * 60 * 1000;
  function conflictPolicy(queuedAt, now) {
    if (typeof queuedAt !== 'number' || queuedAt <= 0) return 'server-wins-stale';
    if (typeof now === 'number' && (now - queuedAt) > STALE_UNSENT_MS) return 'server-wins-stale';
    return 'local-wins';
  }

  var api = { decideOnPull: decideOnPull, isUsableServerData: isUsableServerData, SyncQueue: SyncQueue, applyPushResult: applyPushResult, mergeStaffPreserve: mergeStaffPreserve, conflictPolicy: conflictPolicy, STALE_UNSENT_MS: STALE_UNSENT_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftSyncCore = api;
})();
/* ===== src/logic/editlock.js ===== */
/* editlock.js — 編集リース（サーバ発行の単一編集権）の判断ロジック
 * 純粋関数のみ（ネットワーク/DOM非依存）。旧Safari互換: ?. / ?? / replaceAll は使用しない。 */
(function () {
  'use strict';

  var LEASE_TTL_MS = 30 * 60 * 1000;      /* サーバ側TTLと同値（残り時間の表示・更新間隔の算定に使う） */
  var RENEW_BEFORE_MS = 20 * 60 * 1000;   /* 残り20分未満で更新＝TTL30分に対し約10分間隔のハートビート */
  /* 無操作の解除しきい値（2026-08-18）。従来はタブを開いていれば延長し続けたため、
   * 席を離れた端末が編集権を持ち続け、他の端末が強制引き継ぎでしか編集できなかった。 */
  var IDLE_RELEASE_MS = 30 * 60 * 1000;   /* 無操作30分で編集モードを自動解除 */
  var IDLE_WARN_MS = 27 * 60 * 1000;      /* 解除の3分前に予告（続けたい人が操作で取り消せる猶予） */

  /* 鮮度ガード（STALE_UNSENT_MS / conflictPolicy）は synccore.js のものをそのまま使う＝二重定義を作らない。
   * 解決は「呼び出し時」に行う（結合ビルドの読み込み順・テストのrequire順に依存しないため）。 */
  function core_() {
    if (typeof window !== 'undefined' && window.ShiftSyncCore) return window.ShiftSyncCore;
    if (typeof require === 'function') {
      try { return require('./synccore.js'); } catch (e) {}
    }
    return null;
  }

  function isNum_(v) { return typeof v === 'number' && isFinite(v); }

  /* サーバ応答 {token, epoch, expiresAt} の防御的正規化。
   * 型が揃わない・欠ける応答は null＝「リース無し」として扱う（不正な値で編集モードに入らない）。
   * tabId は同一端末2タブの判定に使うローカル情報なので、付いていればそのまま持ち越す
   * （落とすと再読み込みでタブの持ち主が分からなくなる）。 */
  function normalizeLease(raw) {
    if (!raw || typeof raw !== 'object') return null;
    if (typeof raw.token !== 'string' || raw.token === '') return null;
    if (!isNum_(raw.epoch)) return null;
    if (!isNum_(raw.expiresAt) || raw.expiresAt <= 0) return null;
    var out = { token: raw.token, epoch: raw.epoch, expiresAt: raw.expiresAt };
    if (typeof raw.tabId === 'string' && raw.tabId !== '') out.tabId = raw.tabId;
    return out;
  }

  /* リースがローカル時計で有効か（token あり かつ 期限が未来）。now 不明は無効＝安全側。 */
  function isLeaseValid(lease, now) {
    if (!lease || typeof lease.token !== 'string' || lease.token === '') return false;
    if (!isNum_(lease.expiresAt) || !isNum_(now)) return false;
    return lease.expiresAt > now;
  }

  /* 更新の要否。残りTTLが RENEW_BEFORE_MS 未満なら true。
   * 失効済み（残りが負）も true＝ハートビートでサーバ検証に回す。リース無しは false（更新対象が無い）。 */
  function shouldRenew(lease, now) {
    if (!lease || !isNum_(lease.expiresAt) || !isNum_(now)) return false;
    return (lease.expiresAt - now) < RENEW_BEFORE_MS;
  }

  /* 無操作の状態判定（純関数）。'active'＝継続 / 'warn'＝解除予告 / 'expired'＝解除。
   * 起点や現在時刻が数値で取れない時は 'active'＝解除しない（判定できないことを理由に
   * 編集中の端末を降格させると、厳格モードのサーバーでは未送信の送信先を失う）。
   * 端末時計の巻き戻り等で起点が未来になった場合も負の経過＝'active'。 */
  function idleState(lastActivityAt, now) {
    if (!isNum_(lastActivityAt) || !isNum_(now)) return 'active';
    var idle = now - lastActivityAt;
    if (idle >= IDLE_RELEASE_MS) return 'expired';
    if (idle >= IDLE_WARN_MS) return 'warn';
    return 'active';
  }

  /* 競合時の解決判定（本改修の芯・2026-08-17）。
   * 従来は「未送信が6時間以内ならローカル全面優先」だったため、失効した端末が持つ古い全量が
   * 他端末の新しい編集を丸ごと巻き戻せた。ローカル優先を「編集権を連続保持している端末」に限定する。
   * input = {editMode, leaseValid, queuedEpoch, currentEpoch, queuedAt, now}
   * 返り値: 'local-wins' | 'server-wins-rescue'（rescue＝退避してサーバ版を採用） */
  function conflictDecision(input) {
    var inp = input || {};
    if (!inp.editMode) return 'server-wins-rescue';        /* 閲覧端末は書き込み側に立たない */
    if (!inp.leaseValid) return 'server-wins-rescue';      /* 失効中の編集は他端末に引き継がれている可能性 */
    /* epoch＝編集権の世代。刻印が無い（旧キュー）・現在の世代と違う（失効→再取得・強制引き継ぎ）
     * 未送信は、その間の他端末の編集を上書きしうるため退避側へ倒す。 */
    if (!isNum_(inp.queuedEpoch)) return 'server-wins-rescue';
    if (!isNum_(inp.currentEpoch) || inp.queuedEpoch !== inp.currentEpoch) return 'server-wins-rescue';
    var SC = core_();
    if (!SC) return 'server-wins-rescue';                  /* 鮮度判定ができない＝安全側 */
    if (SC.conflictPolicy(inp.queuedAt, inp.now) === 'server-wins-stale') return 'server-wins-rescue';
    return 'local-wins';
  }

  /* push のエラー文字列の分類。'lost'＝編集権を失った（退避して降格する）、
   * 'unsupported'＝旧サーバ（従来動作へ）、'rejected'＝そのキーだけ受け付けられない（キー単位で止める）、
   * 'account'＝この端末のアカウントでは保存できない（その回の送信を止め、自動では送り直さない）、
   * 'other'＝通信/一過性（従来の再試行へ）。 */
  function classifyPushError(msg) {
    var m = String(msg === null || msg === undefined ? '' : msg);
    if (m === 'editlock' || m === 'editlock-required' || m === 'locklost' || m === 'lockheld') return 'lost';
    /* 'guard'＝サーバ側のデータ保護で拒否された（一括消失・出荷時リセット・古いバックアップ復元）。
     * 通信失敗と同じ 'other' に落とすと、同じ内容を無言で送り続ける無限リトライになる。 */
    if (m === 'schedwipe' || m === 'staffshrink' || m === 'defaultsoverwrite' || m === 'backupoverwrite') return 'guard';
    /* 'rejected'＝保存先がそのキーを受け付けない（2026-10-16）。badkey＝キーの形が保存先の判定と合わない。
     * 待っても直らないので、通信失敗（'other'）に落とすと先頭のそのキーで送信が毎回止まり、
     * 後ろの正常なキーまで送られなくなる。キー単位で止める側へ回す。 */
    if (m === 'badkey') return 'rejected';
    /* 'account'＝この端末のアカウント（役割）では保存できない（forbidden・2026-10-16）。保存先は役割が
     * 書けない側ならキーを見ずに全部断るので、キー単位ではなくその回の送信ごと止める。待っても戻らない
     * ＝閲覧専用トークンと同じく自動では送り直さない。 */
    if (m === 'forbidden') return 'account';
    /* 接続先が「もう存在しない」と確定できるエラー（2026-09-08 に HTTP 404 を追加）。
     * unknown action … 旧世代のデプロイが生きているが対応アクションが無い
     * HTTP 404       … デプロイがアーカイブ/削除された＝そのURLは二度と復活しない
     * どちらもサーバー側の確定的な答えなので、稼働中URLへの自動切替を許す。
     * 通信失敗（fetchの例外・タイムアウト）は一時的でありうるため 'other' のまま＝勝手に切り替えない。
     * ★404を入れた理由: 404では自動切替が働かず、その端末だけ永久にオフラインのままだった
     *   （接続先は端末のlocalStorageにあるため、他の端末は正常に見える／再起動でも直らない）。 */
    if (m === 'unknown action' || m === 'HTTP 404') return 'unsupported';
    return 'other';
  }

  /* 同一端末2タブの二重編集ゲート。local:editLease の記録 {tabId, expiresAt} で判定する。
   * 記録なし・自タブ・期限切れは true（＝このタブで編集ONにできる）。
   * 他タブが未失効で保持している間だけ false。期限で自動的に true へ戻るため、
   * タブがクラッシュしても端末が恒久的にロックアウトされない。 */
  function canEnableEditInThisTab(leaseRec, tabId, now) {
    if (!leaseRec || typeof leaseRec !== 'object') return true;
    var owner = leaseRec.tabId;
    if (typeof owner !== 'string' || owner === '') return true;          /* 持ち主不明の記録は縛りにしない */
    if (typeof tabId === 'string' && tabId !== '' && owner === tabId) return true;
    if (!isNum_(leaseRec.expiresAt)) return true;                        /* 期限不明＝記録として無効 */
    if (!isNum_(now)) return false;                                      /* 判定不能は二重編集を防ぐ側 */
    return !(leaseRec.expiresAt > now);
  }

  var api = {
    normalizeLease: normalizeLease,
    isLeaseValid: isLeaseValid,
    shouldRenew: shouldRenew,
    conflictDecision: conflictDecision,
    classifyPushError: classifyPushError,
    canEnableEditInThisTab: canEnableEditInThisTab,
    idleState: idleState,
    LEASE_TTL_MS: LEASE_TTL_MS,
    RENEW_BEFORE_MS: RENEW_BEFORE_MS,
    IDLE_RELEASE_MS: IDLE_RELEASE_MS,
    IDLE_WARN_MS: IDLE_WARN_MS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftEditLock = api;
})();
/* ===== src/logic/netpolicy.js ===== */
/* netpolicy.js — 接続先の死活判定ポリシー（純粋関数・2026-09-13）
 *
 * 背景（実測・ワースケ src/logic/netpolicy.js 2026-09-12 と同じ観測）:
 *   統合GASのエンドポイント自体が健全でも、Googleのフロントは
 *     ・一時的な HTTP 404（3〜14秒後に到着・約1.5%）
 *   を数分単位のクラスタで返す。
 *   シフトは 2026-09-08 以降「404＝デプロイ消滅」と即断して接続先の自動切替
 *   (healStaleTarget) を起動していたため、ws_settings が古い接続先を保持している端末では
 *   URLも合言葉も勝手に別の値へ書き換わっていた。su_sync_common は同一オリジンの
 *   全ツール共通のキーなので、巻き添えはシフト1本では済まない。
 *
 * 方針: 1回の404では何も判定しない。
 *   ・速い404（FAST_404_MS 未満で返ったもの）だけを数える。遅い404はフロントの詰まり
 *   ・DEAD_MIN_COUNT 回以上 かつ 初回から DEAD_MIN_SPAN_MS 以上たって初めて確認pingを打つ
 *   ・その確認pingも404だった時だけ「消滅」と確定する
 *   ・成功が1回でも返ったら計数をリセット（クラスタ障害を持ち越さない）
 *   ・確定後 LATCH_MS は再確定しない＝確認pingと警告の連打を止める
 *
 * 旧Safari互換: ?. / ?? / テンプレートリテラル / let / const / アロー関数は使用しない */
(function () {
  'use strict';

  var FAST_404_MS = 15000;        /* これ未満で返ってきた404だけを死活判定に数える */
  var DEAD_MIN_COUNT = 3;         /* 確定に必要な速い404の回数 */
  var DEAD_MIN_SPAN_MS = 20000;   /* 初回404からの最低経過（クラスタ障害を除外） */
  var CONFIRM_TIMEOUT_MS = 8000;  /* 確認pingのタイムアウト */
  var LATCH_MS = 60000;           /* 確定後、この間は再確定しない */

  function isNum_(v) { return typeof v === 'number' && isFinite(v); }

  /* 404の連続を数えて「本当にデプロイが消えた」候補かどうかを判定する器。
   * note の kind: 'notfound'（速い404だけ計上）／'ok'（リセット）／それ以外は無視。
   * タイムアウト・通信失敗で途切れても404のカウントは消さない（障害クラスタは両者が混ざる）。 */
  function createDeadDetector() {
    var count = 0, firstAt = 0, confirmedAt = 0;
    function note(kind, now, elapsedMs) {
      if (kind === 'ok') { count = 0; firstAt = 0; confirmedAt = 0; return; }  /* 復旧＝ラッチも解く */
      if (kind !== 'notfound') return;
      var el = isNum_(elapsedMs) ? elapsedMs : 0;
      if (el >= FAST_404_MS) return;   /* 遅い404＝フロントの詰まり。死活の材料にしない */
      count++;
      if (!firstAt) firstAt = isNum_(now) ? now : 0;
    }
    /* 確定直後の LATCH_MS 間は false を返す＝同じ障害で確認pingを何度も打たない。
     * ラッチ中の404は通常の一時失敗として扱われる。 */
    function shouldConfirm(now) {
      if (!isNum_(now)) return false;
      if (confirmedAt > 0 && (now - confirmedAt) < LATCH_MS) return false;
      return count >= DEAD_MIN_COUNT && firstAt > 0 && (now - firstAt) >= DEAD_MIN_SPAN_MS;
    }
    function markConfirmed(now) { confirmedAt = isNum_(now) ? now : 0; }
    function reset() { count = 0; firstAt = 0; confirmedAt = 0; }
    function state() { return { count: count, firstAt: firstAt, confirmedAt: confirmedAt }; }
    return { note: note, shouldConfirm: shouldConfirm, markConfirmed: markConfirmed,
             reset: reset, state: state };
  }

  /* ── 読み取りの待ち方（2026-09-28）──────────────────────────────────────────
   * 背景（実測 2026-09-28 19:45〜19:56）: 統合同期GASの本体は1件1.5〜3秒で完了していたのに、
   *   Google の受付側で要求が止まり、端末の問い合わせは8〜33秒・失敗が続いた（実行一覧に届いていない）。
   *   シフトは1回の失敗でその月を「読み込めていません」にし、人が［再取得］を押すまで取り直さなかった。
   * 方針: 読むだけの要求（何度送っても害が無い）だけを、1回30秒で打ち切って最大3回まで送り直す。
   *   保存・編集権の要求は送り直さない（時間切れでも届いている場合があり、送り直すと競合・二重反映を作る）。
   *   ※「GET として届いた＝未実行」とは言えない（doPost 完了後に転送先の GET が doGet に届く実測あり・
   *     テーマ data-contracts-resident.md §13）。GET 由来の HTML 障害ページは読むだけの要求の送り直しで吸収する。 */
  var READ_ACTIONS = { pull: 1, head: 1, shiftStatus: 1, lockStatus: 1, ping: 1, list: 1, get: 1 };
  var READ_TIMEOUT_MS = 30000;
  var READ_MAX_ATTEMPTS = 3;
  function isReadAction(action) { return READ_ACTIONS[String(action == null ? '' : action)] === 1; }
  /* 次の試行までの待ち（attempt は1始まり） */
  function retryDelayMs(attempt) { return attempt <= 1 ? 1500 : 4000; }
  /* 送り直してよい失敗か（通信断・時間切れ・受付側の404/429/5xx・本文がJSONでない）。
   * GAS が JSON で断った（合言葉違い・競合など）ものは含めない＝送り直しても結果は同じ。 */
  function isTransientErr(err) {
    var m = String(err && err.message ? err.message : err);
    if (/^timeout$/.test(m)) return true;
    if (/^HTTP (404|408|429|5\d\d)$/.test(m)) return true;
    if (err && err.name === 'SyntaxError') return true;                         /* HTMLの障害ページ */
    if (err && (err.name === 'TypeError' || err.name === 'AbortError')) return true;   /* fetch の通信失敗 */
    return false;
  }
  /* 月の取得に失敗した後、自動で取り直すまでの待ち（n は続けて失敗した回数・1始まり）。30→60→120秒で頭打ち */
  function monthRetryDelayMs(n) {
    var k = Math.max(1, Number(n) || 1);
    return Math.min(30000 * Math.pow(2, Math.min(k - 1, 4)), 120000);
  }

  /* ── 保存の応答待ちの知らせ（代表者の決定 2026-11-01）──────────────────────────
   * 背景（実測）: 保存（push）にサーバーが応答しないと、同期の札が「⟳ 同期中…」のまま60秒以上たっても何も出なかった。
   * 方針: 保存は今までどおり打ち切らない・送り直さない（上の 2026-09-28 の方針）。送ってからこの時間たっても応答が
   *   無い時だけ、札を「未送信あり」にして待っていることを知らせる。応答が来たら知らせの時計は止める。 */
  var WRITE_NOTICE_MS = 45000;

  var api = {
    WRITE_NOTICE_MS: WRITE_NOTICE_MS,
    READ_TIMEOUT_MS: READ_TIMEOUT_MS,
    READ_MAX_ATTEMPTS: READ_MAX_ATTEMPTS,
    isReadAction: isReadAction,
    retryDelayMs: retryDelayMs,
    isTransientErr: isTransientErr,
    monthRetryDelayMs: monthRetryDelayMs,
    createDeadDetector: createDeadDetector,
    FAST_404_MS: FAST_404_MS,
    DEAD_MIN_COUNT: DEAD_MIN_COUNT,
    DEAD_MIN_SPAN_MS: DEAD_MIN_SPAN_MS,
    CONFIRM_TIMEOUT_MS: CONFIRM_TIMEOUT_MS,
    LATCH_MS: LATCH_MS
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftNetPolicy = api;
})();
/* ===== src/logic/monthpkg.js ===== */
/* monthpkg.js — 1か月分の勤務表の受け渡し（純粋関数・2026-11-05 代表者の依頼）
 *
 * 目的: 別の端末・別のファイルで作った月を、本番の勤務表へ「職員の番号で突き合わせて」移す。
 *   これまでの写し方（マスのコピー＆貼り付け）は行の位置で合わせるため、職員の追加・並べ替え・非表示があると
 *   別の人の行に入る。色・太字・日ごとの必要人数・メモも移らなかった。
 *
 * 書き出す物（build）: 月・元の版の名前・職員の番号の並び・勤務（主の行と分割の行）・色・太字・メモ・必要人数。
 *   職員の氏名は入れない（番号だけ。どの端末で開いても名簿は相手側のもの）。
 * 取り込み（apply）: 土台（相手の予定の写し）に重ねる。
 *   ファイルにある職員で、相手の名簿にもいる人 … その人の行を丸ごとファイルの内容に置き換える（空の行は空にする）
 *   ファイルにあって相手の名簿にいない人      … 取り込まない（数と番号を知らせる）
 *   相手の名簿にいてファイルにいない人        … 土台のまま（数を知らせる）
 *   必要人数（日ごと・月）                    … ファイルに入っている時だけ置き換える（空なら土台のまま）
 * その月だけの並び（2026-11-08 追加）: 作業用ファイルで変えた帯ごとの並び・所属の帯・区分の行の非表示を番号つきで運ぶ（下の layoutDiff）。
 *   取り込みで作る編集用の名簿の写しに重ね、確定の時に、ロックしたことのある月は予定の名簿の写しへ、
 *   ロックしていない月は職員の登録へ反映する（勤務表で並べ替えた時と同じ・app.js confirmDraftAsk_ の layoutImported）。
 * 希望休（2026-11-08 追加）: 勤務表の希望休は「名前 → 日 → 希／有」で持つ。ファイルには氏名を入れないため、
 *   書き出す時に職員の番号へ置き換え（requestsToIds）、取り込む時に相手の名前へ戻して足す（mergeRequests）。
 *   取り込みは足すだけ: 相手に無い日だけ入れ、相手に先に入っている希望休は消さない・書き換えない（数を知らせる）。
 * 土台は書き換えない（写しを返す）。
 */
(function () {
  'use strict';
  var APP = 'shiftapp-month';
  var VERSION = 1;
  var MAX_STAFF = 500, MAX_VAL = 40;
  var hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };
  function isObj(v) { return !!v && typeof v === 'object' && Object.prototype.toString.call(v) === '[object Object]'; }
  function safeKey(k) { return typeof k === 'string' && k !== '__proto__' && k !== 'constructor' && k !== 'prototype' && k.length > 0 && k.length <= 80; }
  function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
  function validYm(ym) { return typeof ym === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(ym); }
  function daysOf(ym) { return new Date(+ym.slice(0, 4), +ym.slice(5, 7), 0).getDate(); }
  /* 日→記号 の表だけを残す（1〜その月の日数・文字列・長さの上限） */
  function cleanDays(src, days) {
    var out = {};
    if (!isObj(src)) return out;
    for (var d in src) {
      if (!hasOwn(src, d)) continue;
      var n = Number(d);
      if (!(n >= 1 && n <= days && String(n) === d)) continue;
      var v = src[d];
      if (typeof v !== 'string' || v === '' || v.length > MAX_VAL) continue;
      out[d] = v;
    }
    return out;
  }
  function hasAny(o) { for (var k in o) { if (hasOwn(o, k)) return true; } return false; }

  var REQ_VALS = { '希': 1, '有': 1 };
  function normName(n) { return String(n || '').replace(/[\s　]+/g, ''); }
  /* 希望休（名前で持つ）を職員の番号で持つ形にする。staffList の名前で引けない行は落とす */
  function requestsToIds(reqsByName, staffList, ym) {
    var out = {}, days = validYm(ym) ? daysOf(ym) : 31, byName = {};
    (staffList || []).forEach(function (st) { if (st && safeKey(st.id) && st.name) byName[normName(st.name)] = st.id; });
    if (!isObj(reqsByName)) return out;
    for (var nm in reqsByName) {
      if (!hasOwn(reqsByName, nm)) continue;
      var sid = byName[normName(nm)];
      if (!sid) continue;
      var row = reqsByName[nm], o = out[sid] || {};
      if (!isObj(row)) continue;
      for (var d in row) {
        if (!hasOwn(row, d)) continue;
        var n = Number(d);
        if (n >= 1 && n <= days && String(n) === d && REQ_VALS[row[d]] === 1) o[d] = row[d];
      }
      if (hasAny(o)) out[sid] = o;
    }
    return out;
  }
  /* 取り込み側の希望休（名前で持つ）に、ファイルの希望休（番号で持つ）を足す。cur は書き換えない。
   * 足すだけ: 相手に無い日だけ入れる。相手に先に入っている日は、違っていても書き換えない（kept に数える） */
  function mergeRequests(cur, reqById, staffList, ym) {
    var out = clone(isObj(cur) ? cur : {}) || {}, days = validYm(ym) ? daysOf(ym) : 31, byId = {};
    var added = 0, kept = 0, unknown = [];
    (staffList || []).forEach(function (st) { if (st && safeKey(st.id) && st.name) byId[st.id] = st.name; });
    if (!isObj(reqById)) return { requests: out, added: 0, kept: 0, unknown: [] };
    for (var sid in reqById) {
      if (!hasOwn(reqById, sid) || !safeKey(sid)) continue;
      var name = byId[sid];
      if (!name) { unknown.push(sid); continue; }
      /* 読む側（希望休の画面・勤務表の警告・自動作成）はどれも空白を除いた名前で引く。足すのも比べるのも
       * 必ずその行にする（空白入りの古い行へ足すと、どの画面からも見えない・2026-11-08 反証レビュー） */
      var key = normName(name);
      if (!safeKey(key)) continue;
      var row = isObj(out[key]) ? out[key] : {}, src = reqById[sid];
      if (!isObj(src)) continue;
      for (var d in src) {
        if (!hasOwn(src, d)) continue;
        var n = Number(d), v = src[d];
        if (!(n >= 1 && n <= days && String(n) === d) || REQ_VALS[v] !== 1) continue;
        var curV = row[d] || '';
        if (!curV) { row[d] = v; added++; }
        else if (curV !== v) kept++;
      }
      if (hasAny(row)) out[key] = row;
    }
    return { requests: out, added: added, kept: kept, unknown: unknown };
  }

  /* その月だけの並び（2026-11-08 追加・同日 反証レビューで作り直し）
   * 運ぶのは「作業用ファイルで実際に変えた分」だけ: 書き出す時に、編集用タブの名簿の写し（cur）と、そのタブを作った時の
   * 並びの控え（base＝meta.layoutBase）を比べる（今の職員の登録と比べると、古い写しとのずれまで運んでしまう・反証レビュー）。
   *   order  … 帯（night/visit/day）ごとの勤務表の並び。並びか顔ぶれが違う帯だけ、番号の並び（配列）で運ぶ
   *   group  … 所属の帯が違う人だけ
   *   hidden … 区分の行の非表示が違う人だけ（空の配列＝すべて表示に戻す）
   * 何も変えていなければ空（取り込み側は何もしない）。氏名は運ばない。
   * 取り込み側（applyLayout）は、渡された名簿（編集用の写し・職員の登録・予定の写しのどれでも）をその場で書き換える。
   *   帯の並びは、その帯の人たちが今持っている shiftOrder の番号を並べ直して振り直す（ほかの帯の番号とぶつからない）。
   *   ファイルの並びにいない人は、その帯の後ろへ今の順のまま回す。 */
  var LAYOUT_GROUPS = { night: 1, visit: 1, day: 1 };
  var LAYOUT_DIVS = { '施設': 1, '訪問': 1, '通所': 1 };
  function grpOf(st) { return (st && LAYOUT_GROUPS[st.group] === 1) ? st.group : 'visit'; }
  function ordOf(st) { return typeof st.shiftOrder === 'number' ? st.shiftOrder : (st.order || 0); }
  function cleanHidden(a) {
    if (!Array.isArray(a)) return null;
    var out = [];
    a.forEach(function (d) { if (typeof d === 'string' && LAYOUT_DIVS[d] === 1 && out.indexOf(d) < 0) out.push(d); });
    return out.sort();
  }
  function groupSeq(list, ids, g) {
    var want = {};
    (ids || []).forEach(function (id) { want[id] = 1; });
    return (list || []).filter(function (st) { return st && want[st.id] && grpOf(st) === g; })
      .slice().sort(function (a, b) { return ordOf(a) - ordOf(b); }).map(function (st) { return st.id; });
  }
  function layoutDiff(base, cur, ids) {
    var out = { order: {}, group: {}, hidden: {} }, byBase = {}, any = false;
    (base || []).forEach(function (st) { if (st && safeKey(st.id)) byBase[st.id] = st; });
    var want = {};
    (ids || []).forEach(function (id) { if (safeKey(id)) want[id] = 1; });
    (cur || []).forEach(function (st) {
      if (!st || !want[st.id]) return;
      var b = byBase[st.id];
      if (!b || grpOf(b) !== grpOf(st)) { out.group[st.id] = grpOf(st); any = true; }
      var hc = cleanHidden(st.hiddenDivisions) || [], hb = (b && cleanHidden(b.hiddenDivisions)) || [];
      if (hc.join('|') !== hb.join('|')) { out.hidden[st.id] = hc; any = true; }
    });
    Object.keys(LAYOUT_GROUPS).forEach(function (g) {
      var sc = groupSeq(cur, ids, g), sb = groupSeq(base, ids, g);
      if (sc.join('|') !== sb.join('|')) { out.order[g] = sc; any = true; }
    });
    return any ? out : {};
  }
  /* 差の基準にする並びの控え（氏名を持たない）。編集用タブを作った時に meta.layoutBase として持つ */
  function layoutBaseOf(list) {
    return (list || []).filter(function (st) { return st && safeKey(st.id); }).map(function (st) {
      var o = { id: st.id, group: grpOf(st), shiftOrder: ordOf(st) };
      var h = cleanHidden(st.hiddenDivisions); if (h) o.hiddenDivisions = h;
      return o;
    });
  }
  function hasLayout(layout) {
    return isObj(layout) && ((isObj(layout.order) && hasAny(layout.order)) || (isObj(layout.group) && hasAny(layout.group)) ||
      (isObj(layout.hidden) && hasAny(layout.hidden)));
  }
  function applyLayout(list, layout, rosterIds) {
    if (!Array.isArray(list) || !hasLayout(layout)) return 0;
    var roster = {}, byId = {}, changed = {}, i;
    (rosterIds || []).forEach(function (id) { roster[id] = 1; });
    for (i = 0; i < list.length; i++) { if (list[i] && roster[list[i].id]) byId[list[i].id] = list[i]; }
    var G = isObj(layout.group) ? layout.group : {}, H = isObj(layout.hidden) ? layout.hidden : {}, O = isObj(layout.order) ? layout.order : {};
    for (var sid in G) {
      if (!hasOwn(G, sid) || !byId[sid] || LAYOUT_GROUPS[G[sid]] !== 1) continue;
      if (byId[sid].group !== G[sid]) { byId[sid].group = G[sid]; changed[sid] = 1; }
    }
    for (sid in H) {
      if (!hasOwn(H, sid) || !byId[sid]) continue;
      var h = cleanHidden(H[sid]);
      if (h === null) continue;
      if ((cleanHidden(byId[sid].hiddenDivisions) || []).join('|') !== h.join('|')) { byId[sid].hiddenDivisions = h; changed[sid] = 1; }
    }
    Object.keys(LAYOUT_GROUPS).forEach(function (g) {
      if (!Array.isArray(O[g])) return;
      var members = list.filter(function (st) { return st && byId[st.id] === st && grpOf(st) === g; })
        .sort(function (a, b) { return ordOf(a) - ordOf(b); });
      if (!members.length) return;
      var nums = members.map(ordOf).sort(function (a, b) { return a - b; });
      for (var k = 1; k < nums.length; k++) { if (nums[k] <= nums[k - 1]) nums[k] = nums[k - 1] + 1; }   /* 同じ番号が並んでいたらずらす */
      var inFile = {}, seq = [];
      O[g].forEach(function (id) { var st = byId[id]; if (st && grpOf(st) === g && !inFile[id]) { inFile[id] = 1; seq.push(st); } });
      members.forEach(function (st) { if (!inFile[st.id]) seq.push(st); });
      seq.forEach(function (st, idx) { if (st.shiftOrder !== nums[idx]) { st.shiftOrder = nums[idx]; changed[st.id] = 1; } });
    });
    return Object.keys(changed).length;
  }

  /* 書き出し。sched は勤務表（cells・subCells・colors・bold・notes・dailyNeeds・monthNeeds）、staffIds はその月の職員の番号の並び */
  function build(sched, ym, staffIds, fromLabel, now, reqById, layoutIn) {
    if (!validYm(ym)) throw new Error('月の指定が正しくありません');
    var s = sched || {}, ids = [], seen = {};
    (staffIds || []).forEach(function (id) { if (safeKey(id) && !seen[id]) { seen[id] = 1; ids.push(id); } });
    var days = daysOf(ym);
    var cells = {}, subCells = {}, colors = {}, bold = {}, notes = {};
    ids.forEach(function (sid) {
      var c = cleanDays(s.cells && s.cells[sid], days);
      if (hasAny(c)) cells[sid] = c;
      var sc = s.subCells && s.subCells[sid], o = {};
      if (isObj(sc)) for (var dv in sc) { if (hasOwn(sc, dv) && safeKey(dv)) { var dd = cleanDays(sc[dv], days); if (hasAny(dd)) o[dv] = dd; } }
      if (hasAny(o)) subCells[sid] = o;
      if (s.notes && typeof s.notes[sid] === 'string' && s.notes[sid]) notes[sid] = s.notes[sid];
    });
    [['colors', colors], ['bold', bold]].forEach(function (p) {
      var src = s[p[0]];
      if (!isObj(src)) return;
      for (var k in src) {
        if (!hasOwn(src, k)) continue;
        var sid = String(k).split('|')[0];
        if (seen[sid]) p[1][k] = src[k];
      }
    });
    return {
      app: APP, version: VERSION, ym: ym, from: String(fromLabel || ''),
      exportedAt: (now || new Date()).toISOString(),
      staffIds: ids,
      data: { cells: cells, subCells: subCells, colors: colors, bold: bold, notes: notes,
              dailyNeeds: clone(isObj(s.dailyNeeds) ? s.dailyNeeds : {}), monthNeeds: clone(isObj(s.monthNeeds) ? s.monthNeeds : {}),
              layout: hasLayout(layoutIn) ? clone(layoutIn) : {},
              requests: (function () { var r = {}; if (isObj(reqById)) for (var k in reqById) { if (hasOwn(reqById, k) && seen[k] && isObj(reqById[k]) && hasAny(reqById[k])) r[k] = clone(reqById[k]); } return r; })() }
    };
  }

  /* 読んだファイルの形を確かめる。正しくなければ理由の文を投げる */
  function parse(obj) {
    if (!isObj(obj) || obj.app !== APP) {
      if (isObj(obj) && obj.app === 'shiftapp') throw new Error('これは全データのバックアップです。「この月を書き出す」で作ったファイルを選んでください');
      throw new Error('月の受け渡し用のファイルではありません');
    }
    if (Number(obj.version) !== VERSION) throw new Error('ファイルの版が違います（' + String(obj.version) + '）');
    if (!validYm(obj.ym)) throw new Error('ファイルの月が読めません');
    if (!Array.isArray(obj.staffIds) || obj.staffIds.length > MAX_STAFF) throw new Error('職員の並びが読めません');
    if (!isObj(obj.data)) throw new Error('勤務の中身が読めません');
    return obj;
  }

  /* 取り込み。base は土台の勤務表、rosterIds は取り込む側のその月の職員の番号 */
  function apply(base, pkg, rosterIds) {
    parse(pkg);
    var out = clone(base || {}) || {};
    ['cells', 'subCells', 'colors', 'bold', 'notes', 'dailyNeeds', 'monthNeeds'].forEach(function (k) { if (!isObj(out[k])) out[k] = {}; });
    var days = daysOf(pkg.ym), d = pkg.data;
    var roster = {}, inFile = {};
    (rosterIds || []).forEach(function (id) { roster[id] = 1; });
    var matched = [], unknown = [];
    pkg.staffIds.forEach(function (sid) {
      if (!safeKey(sid) || inFile[sid]) return;
      inFile[sid] = 1;
      if (roster[sid]) matched.push(sid); else unknown.push(sid);
    });
    var matchedSet = {};
    matched.forEach(function (sid) {
      matchedSet[sid] = 1;
      var c = cleanDays(isObj(d.cells) ? d.cells[sid] : null, days);
      if (hasAny(c)) out.cells[sid] = c; else delete out.cells[sid];
      var sc = isObj(d.subCells) ? d.subCells[sid] : null, o = {};
      if (isObj(sc)) for (var dv in sc) { if (hasOwn(sc, dv) && safeKey(dv)) { var dd = cleanDays(sc[dv], days); if (hasAny(dd)) o[dv] = dd; } }
      if (hasAny(o)) out.subCells[sid] = o; else delete out.subCells[sid];
      var nt = isObj(d.notes) ? d.notes[sid] : null;
      if (typeof nt === 'string' && nt) out.notes[sid] = nt.slice(0, 500); else delete out.notes[sid];
    });
    ['colors', 'bold'].forEach(function (k) {
      var key;
      for (key in out[k]) { if (hasOwn(out[k], key) && matchedSet[String(key).split('|')[0]]) delete out[k][key]; }
      var src = isObj(d[k]) ? d[k] : {};
      for (key in src) {
        if (!hasOwn(src, key) || !safeKey(key)) continue;
        if (!matchedSet[String(key).split('|')[0]]) continue;
        var v = src[key];
        if (k === 'bold' ? v === true : (typeof v === 'string' && v.length <= 40)) out[k][key] = v;
      }
    });
    /* 必要人数は、ファイルに入っている時だけ置き換える（空のファイルで本番の値を消さない・2026-11-05 反証レビュー） */
    var needs = false;
    if (isObj(d.dailyNeeds) && hasAny(d.dailyNeeds)) { out.dailyNeeds = clone(d.dailyNeeds); needs = true; }
    if (isObj(d.monthNeeds) && hasAny(d.monthNeeds)) { out.monthNeeds = clone(d.monthNeeds); needs = true; }
    var missing = (rosterIds || []).filter(function (id) { return !inFile[id]; });
    return { sched: out, report: { matched: matched.length, unknown: unknown, missing: missing, needs: needs } };
  }

  /* 編集用タブの名簿（2026-12-16 本人指示「編集用タブで調整した内容を確定で確定版に反映できる作り」）。
   * 予定がマスタに追従している月では、確定版はいつも職員の登録（master）を読む。編集用タブも同じ名簿を見せないと、
   * 作った後に登録で足した人・在籍に戻した人がタブにだけ出ず、退職にした人がタブにだけ残る（1月の「予定(初期)」の実例）。
   * そこで、タブの名簿の写し（snap）は「タブで変えた並び・所属の帯・行の表示」を運ぶ物として読み、名簿そのものは登録から組み立てる:
   *   - 顔ぶれ・氏名・状態・退職月・在籍の印・資格・許可の記号など＝登録の値（確定版と同じ）
   *   - 並び・帯・行の表示＝作った時の控え（base）とタブの写しが違う所だけタブの値（layoutDiff と applyLayout・月の取り込みと同じ道）
   *   - 写しにだけ居て登録に居ない人は出さない（確定版にも出ない）。セル・写しそのものは触らない
   * 返すのは新しい配列（登録の物を書き換えない）。master が空の時は写しをそのまま返す（登録を読めていない時に表を空にしない） */
  function localLayoutIds(master, snap, base, onlyIds) {
    var inM = {}, inB = {}, out = [], only = null;
    if (Array.isArray(onlyIds)) { only = {}; onlyIds.forEach(function (id) { only[id] = 1; }); }
    (master || []).forEach(function (st) { if (st && safeKey(st.id)) inM[st.id] = 1; });
    (base || []).forEach(function (st) { if (st && safeKey(st.id)) inB[st.id] = 1; });
    (snap || []).forEach(function (st) { if (st && safeKey(st.id) && inM[st.id] && inB[st.id] && (!only || only[st.id]) && out.indexOf(st.id) < 0) out.push(st.id); });
    return out;
  }
  /* タブで変えた分だけ（基準に居ない人・登録に居ない人は数えない。onlyIds を渡すとその人たちだけ）。基準が無い時は空 */
  function localLayout(master, snap, base, onlyIds) {
    if (!Array.isArray(base) || !Array.isArray(snap)) return {};
    return layoutDiff(base, snap, localLayoutIds(master, snap, base, onlyIds));
  }
  function draftRoster(master, snap, base) {
    if (!Array.isArray(master) || !master.length) return Array.isArray(snap) ? snap : [];
    var list = master.filter(function (st) { return st && safeKey(st.id); }).map(clone);
    var lay = localLayout(master, snap, base);
    if (hasLayout(lay)) applyLayout(list, lay, localLayoutIds(master, snap, base));
    return list;
  }

  var api = { APP: APP, VERSION: VERSION, build: build, parse: parse, apply: apply, requestsToIds: requestsToIds, mergeRequests: mergeRequests, layoutDiff: layoutDiff, layoutBaseOf: layoutBaseOf, hasLayout: hasLayout, applyLayout: applyLayout,
    localLayout: localLayout, draftRoster: draftRoster };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftMonthPkg = api;
})();
/* ===== src/logic/directedits.js ===== */
/* directedits.js — 確定した後に確定版（予定）で直した分を、編集用へ引き継ぐための見比べ（純関数・2026-12-24 本人指示）
 *
 * なぜ要るか: 確定すると画面は確定版へ移るので、その後の直しは確定版に入る。編集用は確定した時のまま残るため、
 *   編集用を開くと「確定した時点」に戻って見え、そのまま確定すると確定版の直しが消えていた（シフトが30分前に戻る）。
 *
 * 持つ物（どちらも勤務表の中＝勤務表と同時に保存・同期される）:
 *   予定.meta.directEdits   = { v:1, base:{ マス: 確定した時の値 } }        … 確定の後に確定版で直したマスだけ
 *     part:true は「途中から記録した」（この仕組みが入る前の直しが抜けている）。sum は保存した時の中身の指紋で、合わない時も途中からとみなす
 *     （記録を付けない前の版の画面が、記録を残したまま中身だけを変えた）
 *   編集用.meta.directSeen  = { at: 予定の confirmedAt, v:{ マス: 引き継いだ・見比べ済みの確定版の値 } }
 * マスの鍵は、勤務（c）・区分の行（s）・連絡事項（n）・色（k）・太字（b）・日ごとの必要数（d）・月の必要数（m）を道でつなぐ（区切りはタブ）。 */
(function () {
  'use strict';
  var PARTS = [['c', 'cells', 2], ['s', 'subCells', 3], ['n', 'notes', 1], ['k', 'colors', 1], ['b', 'bold', 1], ['d', 'dailyNeeds', 2], ['m', 'monthNeeds', 1]];
  var SEP = '\t';
  /* 一度に消すマスがこれより多い時は、引き継がずに確定の時に選んでもらう（確定版をまとめて消した後に、編集用まで空にしない） */
  var MAX_BLANK = 20;

  function has(o, k) { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  function blank(v) { return v === undefined || v === null || v === '' || v === false; }
  function same(a, b) { return (blank(a) && blank(b)) || JSON.stringify(a) === JSON.stringify(b); }

  /* 勤務表の中身 → { マス: 値 }（空のマスは入れない） */
  function flat(sched) {
    var out = {};
    function walk(o, depth, path) {
      for (var k in (o || {})) {
        if (!has(o, k)) continue;
        if (depth > 1) walk(o[k], depth - 1, path + SEP + k);
        else if (!blank(o[k])) out[path + SEP + k] = o[k];
      }
    }
    PARTS.forEach(function (p) { walk(sched && sched[p[1]], p[2], p[0]); });
    return out;
  }
  function part_(key) { for (var i = 0; i < PARTS.length; i++) if (PARTS[i][0] === key.charAt(0)) return PARTS[i]; return null; }
  function setAt(sched, key, value) {
    var path = key.split(SEP), p = part_(key), o, i;
    if (!p) return;
    o = sched[p[1]] || (sched[p[1]] = {});
    for (i = 1; i < path.length - 1; i++) o = o[path[i]] || (o[path[i]] = {});
    if (blank(value)) delete o[path[path.length - 1]]; else o[path[path.length - 1]] = value;
  }
  function at(plan) { return String((plan && plan.meta && plan.meta.confirmedAt) || ''); }
  /* 中身の指紋（32ビット・並び順に左右されない） */
  function sumOf(f) {
    var h = 0x811c9dc5, s = Object.keys(f).sort().map(function (k) { return k + SEP + JSON.stringify(f[k]); }).join('\n');
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = (h + (h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24)) >>> 0; }
    return h.toString(36);
  }
  function recOf(plan) {
    var r = plan && plan.meta && plan.meta.directEdits;
    if (!r || r.v !== 1 || !r.base) return null;
    return r.part || r.sum === sumOf(flat(plan)) ? r : { v: 1, base: r.base, part: true };
  }
  function keysOf(a, b) { var o = {}, k; for (k in a) o[k] = 1; for (k in b) o[k] = 1; return Object.keys(o); }

  /* 予定を保存する時の記録。prev＝保存済みの予定、next＝これから保存する予定（next.meta に書く）。
   * 記録は必ず保存済みの版の記録から作る（「元に戻す」で古い記録が渡っても取りこぼさない）。確定の時刻が違う時＝確定・確定前へ戻した時は、渡された物のまま。
   * auto＝開いた時の自動の調整（人の直しではない）: マスは足さずに指紋だけ付け直す。記録の無い月には作らない */
  function record(prev, next, auto) {
    if (!next) return;
    if (!prev || at(prev) !== at(next)) {
      var r = next.meta && next.meta.directEdits;
      if (r && r.v === 1 && !r.sum) r.sum = sumOf(flat(next));
      return;
    }
    var p = flat(prev), n = flat(next), old = recOf(prev), base = {}, k;
    if (auto && !old) return;
    if (old) for (k in old.base) if (has(old.base, k)) base[k] = old.base[k];
    keysOf(p, n).forEach(function (key) {
      if (auto || same(p[key], n[key])) return;
      if (!has(base, key)) base[key] = blank(p[key]) ? '' : p[key];
    });
    for (k in base) if (has(base, k) && same(base[k], n[k])) delete base[k];   /* 確定した時の値に戻ったマス */
    var rec = { v: 1, base: base, sum: sumOf(n) };
    if (old ? old.part : at(prev)) rec.part = true;
    if (!next.meta) next.meta = {};
    next.meta.directEdits = rec;
  }

  /* 記録が無い（途中からの）月の元の値を、保存の履歴から作る。draftAt＝確定した時に効いていた編集用（＝確定した中身）。
   * 使う側は、ここから見つかったマスを自動では入れず、どちらを残すかを人に選んでもらう */
  function fromHistory(plan, draftAt) {
    var d = flat(draftAt), base = {};
    keysOf(flat(plan), d).forEach(function (k) { base[k] = blank(d[k]) ? '' : d[k]; });
    return { v: 1, base: base };
  }

  /* その編集用が、今の確定版と結び付いているか（その編集用を確定した・その確定版から作った） */
  function linked(plan, draft, draftId) {
    if (!plan || !draft || draftId === 'auto') return false;
    var s = draft.meta && draft.meta.directSeen;
    return (!!at(plan) && plan.meta.confirmedDraftId === draftId) || !!(s && s.at === at(plan));
  }
  /* 編集用へまだ入っていない、確定版の直し。null＝結び付いていない。
   *   take … 編集用では触っていないマス＝確定版の値を入れてよい／clash … 編集用でも別の値にしたマス＝人が選ぶ／seen … もう同じ値 */
  function pending(plan, draft, draftId, rec) {
    if (!linked(plan, draft, draftId)) return null;
    rec = rec || recOf(plan);
    if (!rec) return null;
    var p = flat(plan), d = flat(draft), s = draft.meta && draft.meta.directSeen, seen = s && s.at === at(plan) && s.v ? s.v : {};
    var out = { take: [], clash: [], seen: [] }, blanks = [];
    keysOf(rec.base, seen).forEach(function (k) {
      var was = has(seen, k) ? seen[k] : rec.base[k];
      if (same(p[k], was)) return;                 /* 前に見てから、確定版は変わっていない */
      if (same(d[k], p[k])) out.seen.push(k);
      else if (same(d[k], was)) (blank(p[k]) ? blanks : out.take).push(k);
      else out.clash.push(k);
    });
    if (blanks.length > MAX_BLANK) out.clash = out.clash.concat(blanks); else out.take = out.take.concat(blanks);
    return out;
  }
  /* 確定すると編集用の内容に置き換わる、確定版の直しのうち、まだ選んでもらっていないマス（確定の確かめに並べる）。
   * known … 確定版で直したマスが全部分かっている（記録がそろっている）。分からない時は、違うマスを全部返す */
  function lost(plan, draft, draftId, known) {
    if (!at(plan) || draftId === 'auto') return [];
    var p = flat(plan), d = flat(draft), s = draft.meta && draft.meta.directSeen, seen = s && s.at === at(plan) && s.v ? s.v : {}, r = recOf(plan);
    return (known && r ? Object.keys(r.base) : keysOf(p, d)).filter(function (k) { return !same(p[k], d[k]) && !(has(seen, k) && same(seen[k], p[k])); });
  }
  /* keys のマスを「確定版の今の値を見た」にする。put なら値も編集用へ入れる */
  function settle(plan, draft, keys, put) {
    var p = flat(plan), s;
    if (!draft.meta) draft.meta = {};
    s = draft.meta.directSeen;
    if (!s || s.at !== at(plan) || !s.v) s = draft.meta.directSeen = { at: at(plan), v: {} };
    keys.forEach(function (k) {
      s.v[k] = blank(p[k]) ? '' : p[k];
      if (put) setAt(draft, k, p[k]);
    });
  }
  /* 確定版の写しから編集用を作った時: 今までの直しは全部入っている */
  function seeAll(plan, draft) { var r = recOf(plan); settle(plan, draft, r ? Object.keys(r.base) : [], false); }

  var api = { flat: flat, record: record, fromHistory: fromHistory, pending: pending, linked: linked, lost: lost, settle: settle, seeAll: seeAll, recOf: recOf, at: at, MAX_BLANK: MAX_BLANK };
  if (typeof window !== 'undefined') window.ShiftDirect = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
/* ===== src/ui/store.js ===== */
/* store.js — localStorageキャッシュ + GAS同期エンジン
 * 旧Safari互換: ?. / ?? / replaceAll / structuredClone は使用しない */
(function () {
  'use strict';
  /* 知らせの文が指す書き出しの場所（SA-02） */
  var BACKUP_HINT_ = '［マスタ→設定→バックアップ→控えのファイルに書き出す］';
  var SC = (typeof window !== 'undefined') ? window.ShiftSyncCore : null;
  /* 編集リースの判断（editlock.js・純関数）。解決は呼び出し時＝結合ビルドの読み込み順に依存しない。
   * 未読込の環境（editlock.js を含まないビルド）では下の 2 ヘルパが従来動作へ倒れる＝新旧どちらでも壊れない。 */
  var _el = null;
  function EL_() {
    if (!_el && typeof window !== 'undefined' && window.ShiftEditLock) _el = window.ShiftEditLock;
    return _el;
  }
  function leaseValid_(lease, now) {
    var e = EL_();
    return e ? e.isLeaseValid(lease, now) : false;
  }
  function classifyPushError_(msg) {
    var e = EL_();
    if (e) return e.classifyPushError(msg);
    return (String(msg) === 'unknown action') ? 'unsupported' : 'other';
  }
  /* 編集リースの「サーバ未対応」判定（2026-09-24）。lockCapable=false へ落とすのは、サーバ本体が
   * 答えた確定エラー 'unknown action' の時だけにする。classifyPushError は HTTP 404 も 'unsupported' に
   * 数えるが（接続先の死活判定用＝endpointLooksDead_ が確認pingで裏を取ってから切り替える）、
   * Google のフロントは一時的な 404 を返すことがあり、1回の 404 で未対応へ落とすと、そのタブは
   * ずっと「共有ロックなしで編集」になり、厳格モードのサーバで送信が拒否されて編集できなくなる。
   * ロック系の 404 は通信失敗と同じ扱い（判定据え置き・次の機会に再試行）。 */
  function lockUnsupported_(msg) {
    return String(msg) === 'unknown action';
  }
  /* 接続先の死活判定ポリシー（netpolicy.js・純関数）。解決は呼び出し時＝読み込み順に依存しない。
   * 未読込のビルドでは null＝「404では切り替えない（最も安全な側）」へ倒れる。 */
  var _np = null;
  function NP_() {
    if (!_np && typeof window !== 'undefined' && window.ShiftNetPolicy) _np = window.ShiftNetPolicy;
    return _np;
  }

  /* 接続先が存在しない時の案内（2026-09-08）。この端末の設定が古い世代のデプロイを指している状態で、
   * 自動切替の当てが無い場合に出す。原因は端末ごとの保存値なので、他の端末は正常に見える。 */
  var DEAD_ENDPOINT_MSG = 'この端末の同期先が見つかりません。' +
    '正常に同期できている端末の［マスタ→設定→同期設定］の接続先のURLをコピーして、この端末に貼り直してください。';
  /* 接続先が「シフトの同期先ではない」と答えた時の案内（2026-09-24）。応答は返っているので「見つかりません」は
   * 原因の説明として正しくない。相手は別アプリのGAS（入居者マスタ・薬・申送＝「不明なaction」）か、
   * 統合同期GASの古い版（'unknown action'）。直し方は同じ（正常な端末のURLを貼り直す）。 */
  var WRONG_ENDPOINT_MSG = 'この端末の同期先が、シフトの同期先ではありません（別のアプリの接続先か、古い版を指しています）。' +
    '正常に同期できている端末の［マスタ→設定→同期設定］の接続先のURLをコピーして、この端末に貼り直してください。';
  /* 通信の失敗・保存先の断りの中の文（'timeout'・'HTTP 500'・'Failed to fetch'・'forbidden' など英語の印）を、職員に見せる1文に置き換える（2026-12-05 本人指示）。
   * 中の判定（netpolicy の isTransientErr・editlock の classifyPushError など）は今までどおり英語の印で行うので、Error の文そのものは変えない。
   * 置き換えるのは画面に出す所（同期の札の詳細・編集モードに切り替えられない時の窓・特定事業所加算の数え）だけ。日本語の文（サーバーの断りなど）はそのまま出す。
   * 印ごとに原因に合う文にする（反証レビュー 2026-12-05: 役割で断られた forbidden などを「インターネットを確かめて」にしない）。
   * 通信の文はつながらなかった時だけ。知らない印は原因を言い切らず、元の印は記録（SUErrors）へ残す。文は仮置き
   * once=true は送り直さない場面（編集モードへの切り替えなど）＝「自動で取り直します」と言わず、もう一度押してもらう */
  function staffNetMsg_(msg, once) {
    var m = String(msg === null || msg === undefined ? '' : msg);
    if (/[ぁ-んァ-ヶ一-龥]/.test(m)) return m;
    var again = once ? 'しばらくしてから、もう一度お試しください。' : '自動で取り直します。';
    if (m === 'timeout') return 'サーバーの応答が時間内に返りませんでした。' + again;
    if (/^(Failed to fetch|Load failed|NetworkError\b.*|The network connection was lost\.?|The Internet connection appears to be offline\.?)$/.test(m)) {
      return 'サーバーと通信できませんでした。インターネットにつながっているかを確かめてください。' + again;
    }
    if (/^HTTP (408|429|5\d\d)$/.test(m)) return 'サーバーが一時的に応答できませんでした。' + again;
    if (m === 'HTTP 404' || m === 'unknown action') return endpointFailMsg_(m);   /* 接続先が無い・シフトの同期先ではない（直し方は接続先の貼り直し） */
    /* 新しい保存先（su-kv.js）の断りの印。'login' はログインしていない時だけでなく、2段階認証の待ち・使える人に入っていない時にも返るので、原因を1つに言い切らない */
    if (m === 'login') return 'ログインの確かめが済んでいないため（ログインしていない・2段階認証の待ち・使える人に入っていない など）、保存先に送れませんでした。画面の下の案内に従ってください。入力はこの端末に残っています。';
    if (m === 'shadow') return '保存先の切り替えの途中のため、今は送れません。入力はこの端末に残っていて、切り替えが済むと自動で送ります。';
    if (m === 'unauthorized') return '合言葉が合わず、サーバーに受け付けてもらえませんでした。［マスタ→設定→接続テスト］で確かめてください。';
    if (m === 'forbidden') return 'このアカウントでは勤務表を保存できません。使える人の役割を管理者に確かめてください。入力はこの端末に残っています。';
    if (m === 'editlock' || m === 'editlock-required' || m === 'locklost' || m === 'lockheld') {
      return 'ほかの端末が編集モードで使っているか、この端末の編集モードが切れたため、保存先が受け付けませんでした。編集モードに切り替え直してください。';
    }
    if (m === 'schedwipe' || m === 'staffshrink' || m === 'defaultsoverwrite' || m === 'backupoverwrite') {
      return '勤務表を大きく消す・前の控えで上書きする変更だったため、保存先がデータを守るために受け付けませんでした。この端末の内容を確かめてから、管理者に知らせてください。';
    }
    if (m === 'conflict') return 'ほかの端末が先に保存した内容と重なりました。最新を読み直してから、もう一度直してください。';
    if (m === 'badkey') return '保存先がこの項目を受け付けませんでした。管理者に知らせてください。';
    if (/^HTTP \d+$/.test(m)) return 'サーバーから思わぬ応答が返りました。しばらくしてから、もう一度お試しください。';
    try { if (typeof window !== 'undefined' && window.SUErrors) window.SUErrors.note('シフト作成の通信', m.slice(0, 200), 'staffNetMsg_'); } catch (eN) { /* 記録できなくても下の文は出す */ }
    return '保存先とのやり取りがうまくいきませんでした。しばらくしてから、もう一度お試しください。続く時は［不具合を報告］から知らせてください。';
  }
  function endpointFailMsg_(msg) { return isWrongEndpointErr_(msg) ? WRONG_ENDPOINT_MSG : DEAD_ENDPOINT_MSG; }
  /* 保存（push）の応答を WRITE_NOTICE_MS 待っても返らない時に、同期の札の詳細へ出す文（代表者の決定 2026-11-01・文言は指定どおり） */
  var WRITE_WAIT_MSG = 'サーバーの応答を待っています。届いていることもあるので、同じ所を直し直さず、しばらく待ってからこの札を押して確かめてください';

  /* GAS 同期URLの形式（master.js の手入力検証・ワースケ・週間計画と同一規則）。
   * 自動切替(healStaleTarget)で採用する時にも当てる＝壊れた値が su_sync_common 経由で
   * 同一オリジンの全ツールへ伝播するのを防ぐ。 */
  var GAS_ENDPOINT_RE = /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/;
  /* 統合同期GAS（ワークスケジュールアプリ/gas/Code.gs）が ping で名乗る名前（2026-09-24）。
   * 自動切替(healStaleTarget)はこの名乗りを確かめた時だけ採用する。ok/role だけでは採用しない:
   * 入居者マスタのGASの ping は { ok:true, role } を返し、旧シフト専用GAS(shiftapp-gas)は別の名を名乗る。
   * ws_settings に別アプリのURLと合言葉が組で入った端末では、以前の緩い条件だと
   * su_sync_common（週間計画・ワースケ・シフト共通）ごと別アプリのGASへ書き換わった（2026-09-24 実例）。 */
  var SYNC_SERVER_ID = 'silverunix-sync';
  /* 「相手がこのアプリの同期GASではない」とサーバ本体が答えたエラー。
   * 'unknown action' … 統合GASの旧世代・旧シフト専用GAS（英語）
   * '不明なaction'   … 入居者マスタ・薬・申送のGAS（日本語）。この接続先へ送り続けても永久に通らない */
  function isWrongEndpointErr_(msg) {
    var m = String(msg);
    return m === 'unknown action' || m === '不明なaction';
  }
  /* ═══ 同期先の判定（2026-09-25）══════════════════════════════════════════
   * 3アプリ共通の接続先（su_sync_common）に書いてよいのは、URL と合言葉の組で ping し、
   * 統合同期GASと確認できた組だけ。以前の手動保存は URL の【形】しか見ておらず、別アプリの
   * GASのURLも同じ形なので通っていた。［接続テスト］は【保存してから】確かめ、入居者マスタの
   * GASにも「✓ 接続OK」と出していた（応答が返れば OK としていた）。
   * 判定はワークスケジュール netpolicy.js の syncTargetVerdict と同じ物差し（別ファイルのため写し）:
   *   'ok' … ok:true かつ server==='silverunix-sync'
   *   'wrong' … 別アプリのGAS（'不明なaction'／'unknown action'／ok:true なのに同期GASと名乗らない）
   *   'auth' … 合言葉違い（または別アプリの認証エラー）／'offline' … 確かめられなかった */
  function syncTargetVerdict(j) {
    if (!j || typeof j !== 'object') return 'offline';
    if (j.ok === true && j.server === SYNC_SERVER_ID) return 'ok';
    if (j.error === '不明なaction' || j.error === 'unknown action') return 'wrong';
    if (j.error === '認証エラー') return 'wrong';   /* 日本語の「認証エラー」は入居者マスタ・申送のGASの合言葉違いの文言（統合同期GASは英語の unauthorized だけ）＝別アプリ */
    if (j.ok === true) return 'wrong';
    if (j.error) return 'auth';
    return 'wrong';
  }
  function syncTargetMessage(v) {
    if (v === 'ok') return 'シフトの同期先を確認しました';
    if (v === 'wrong') return 'このURLは週間計画・ワークスケジュール・シフトの同期先ではありません（別のアプリの接続先です）';
    if (v === 'auth') return '合言葉が違うか、別のアプリの接続先です';
    return '同期先に接続できず、確かめられませんでした。通信できる状態でもう一度保存してください';
  }

  var PREFIX = 'shiftapp:v1:';
  /* 圧縮データの識別子（制御文字）。JSONの先頭文字（{ [ " 数字 t f n -）にも
   * compressToUTF16の出力（文字コード32以上）にも現れないため平文/圧縮の判別が曖昧にならない。
   * ソースへ生の制御文字を埋め込まないよう fromCharCode で生成（編集/ビルド/gitで壊れない）。 */
  var LZ_MAGIC = String.fromCharCode(1);
  var META_KEY = PREFIX + '_meta';   // {revs:{}, dirty:{}, queue:{}, lastSync}
  var SYNC_KEY = PREFIX + '_sync';   // {url, token} 端末ごと（後方互換）
  /* 同一オリジンの3アプリ（ワースケ/週間計画/シフト）共通の接続先。
     どれか1アプリで保存すれば全アプリが同じ接続先を使う＝設定の食い違いを防止。
     形式 {endpoint, token, updatedAt}（ワースケ/週間計画と同じフィールド名）。 */
  var COMMON_SYNC_KEY = 'su_sync_common';

  /* 消失防止の保護対象キー: 職員・記号(マスタ) ＋ freee設定 ＋ 勤務表(sched:*) ＋ 希望休(req:*) ＋ 編集用一覧(drafts:*)。
   * これらは「空」で非空ローカルを上書きしてはならない（クラウド/他端末経由の消失を防ぐ）。
   * freee は対応表(patternMap)と休暇名(offNames)を持つ設定で、消えると勤怠CSVの出力が崩れるため
   * 2026-08-22 に追加した（同期・バックアップ取込の対象キーでありながら未保護だった）。 */
  var PROTECTED_KEYS = { staff: 1, symbols: 1, freee: 1 };
  /* このアプリ自身が同期するキー（2026-09-23）。
   * ★サーバの SHIFT_LOCK_KEY_RE（ワークスケジュールアプリ/gas/Code.gs）と必ず同じ式にすること。★
   * 同期先の GAS・Drive フォルダは他アプリ（ワースケの日次ファイル wsday_*・週間計画の care_schedule_v2・
   * ws_weekly_master_v1・アナライザの months など）と共有しており、keyless 全量pull はそれらも全部返す。
   * 以前はそれを全部 shiftapp:v1:<key> へ保存していたため、ワースケの約140件・11MB で端末の保存容量を
   * 使い切り、本物のシフト編集が「端末への保存に失敗しました」で保存できなくなった。
   * これに当たらないキーは、取り込まない・送らない・起動時に端末から掃除する（purgeForeignKeys_）。
   * 端末ローカルのキー（_meta・_sync などの _ 始まり、local:*）はこの式の対象外＝掃除側で別に温存する。 */
  var SHIFT_SYNC_KEY_RE = /^(staff|symbols|settings|freee|sched:.+|req:.+|drafts:.+)$/;
  function isShiftKey(key) { return SHIFT_SYNC_KEY_RE.test(String(key)); }
  function isProtectedKey(key) {
    var k = String(key);
    return PROTECTED_KEYS[k] === 1 || k.indexOf('sched:') === 0 || k.indexOf('req:') === 0 ||
           k.indexOf('drafts:') === 0;
  }
  /* 勤務表(plan/actual/draft)は {cells, subCells, ...} 形。勤務セルが1つでも入っていれば「データあり」 */
  function schedHasData(sched) {
    if (!sched || typeof sched !== 'object') return false;
    var sid, day, div, row, divs, r2;
    var cells = sched.cells;
    if (cells) {
      for (sid in cells) {
        if (!Object.prototype.hasOwnProperty.call(cells, sid)) continue;
        row = cells[sid];
        for (day in row) {
          if (Object.prototype.hasOwnProperty.call(row, day) && row[day] !== '' && row[day] !== null && row[day] !== undefined) return true;
        }
      }
    }
    var sub = sched.subCells;
    if (sub) {
      for (sid in sub) {
        if (!Object.prototype.hasOwnProperty.call(sub, sid)) continue;
        divs = sub[sid];
        for (div in divs) {
          if (!Object.prototype.hasOwnProperty.call(divs, div)) continue;
          r2 = divs[div];
          for (day in r2) {
            if (Object.prototype.hasOwnProperty.call(r2, day) && r2[day] !== '' && r2[day] !== null && r2[day] !== undefined) return true;
          }
        }
      }
    }
    /* 勤務セルが空でも、ロック確定/職員スナップショットを持つ予定は「データあり」とみなす。
     * （実績のみ運用でplanが勤務セル空の月をロックした場合に、同期の空判定でmeta.locked/staffSnapが
     *  空サーバ上書きで消えるのを防ぐ＝過去ロック月の保護を維持） */
    var meta = sched.meta;
    if (meta && (meta.locked || (meta.staffSnap && meta.staffSnap.length))) return true;
    return false;
  }
  function isEmptyish(v) {
    if (v === null || v === undefined) return true;
    if (Object.prototype.toString.call(v) === '[object Array]') return v.length === 0;
    if (typeof v === 'object') {
      /* 勤務表形式（cells/subCells を持つ）は勤務セルの有無で判定する。
       * （{cells:{}, meta:{…}} のように他キーがあるため、汎用の空判定では誤って「非空」になるのを防ぐ） */
      if (v.cells !== undefined || v.subCells !== undefined) return !schedHasData(v);
      for (var k in v) { if (Object.prototype.hasOwnProperty.call(v, k)) return false; }
      return true;
    }
    return false;
  }
  /* staff退行シグネチャ: ローカルはempCode(freeeコード)の運用実績あり(3名以上)なのにサーバ版は0件。
   * 古い名簿による巻き戻し（非空同士のため上の空上書き防御を通過してしまう）とみなし適用を拒否する。
   * 拒否後は既存の空上書き拒否と同じ「ローカル保持＋修復再送」経路に乗る＝同期プロトコルは無変更。
   * 全端末で意図的に empCode を全消去する運用は想定しない（発生しても各端末で消せば収束）。 */
  function staffLooksDegraded(serverData, localVal) {
    if (Object.prototype.toString.call(serverData) !== '[object Array]' ||
        Object.prototype.toString.call(localVal) !== '[object Array]') return false;
    var sc = 0, lc = 0, i;
    for (i = 0; i < serverData.length; i++) if (serverData[i] && serverData[i].empCode) sc++;
    for (i = 0; i < localVal.length; i++) if (localVal[i] && localVal[i].empCode) lc++;
    return lc >= 3 && sc === 0;
  }
  /* 本人の承認を得れば force で通してよい拒否理由（＝正当な業務でも起きうる件数ガード）。
   * 既定値の投入・端末バックアップからの復元は機械が作った書き込みなので、ここには入れない。 */
  var GUARD_FORCEABLE = { schedwipe: 1, staffshrink: 1 };
  /* 端末バックアップが「前のセッションのもの」と言える最小の時間差（旧版キューの由来判定に使う）。 */
  var STALE_BACKUP_MS = 60 * 1000;
  function sameJson_(a, b) {
    try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; }
  }
  /* 中身が「工場出荷の記号そのもの」か。既定投入の直後に走る配色移行（全記号の userColored=false 化）
   * まで含めて突き合わせる＝新品端末が作る2通りのどちらでも判定できる。
   * 利用者が1文字でも直していれば一致しない＝正当な編集を誤って印付けしない。 */
  function isFactorySymbols_(val) {
    if (Object.prototype.toString.call(val) !== '[object Array]') return false;
    var Sym = (typeof window !== 'undefined') ? window.ShiftSymbols : null;
    if (!Sym || !Sym.DEFAULT_SYMBOLS) return false;
    if (sameJson_(val, Sym.DEFAULT_SYMBOLS)) return true;
    var migrated = [], i, k, o;
    for (i = 0; i < Sym.DEFAULT_SYMBOLS.length; i++) {
      o = {};
      for (k in Sym.DEFAULT_SYMBOLS[i]) o[k] = Sym.DEFAULT_SYMBOLS[i][k];
      o.userColored = false;
      migrated.push(o);
    }
    return sameJson_(val, migrated);
  }
  /* サーバ値をローカルへ適用してよいか。保護キーは「非空ローカルを空で上書き」を拒否 */
  function mayApplyServer(key, serverData, localVal) {
    if (serverData === null || serverData === undefined) return false; /* 破損/null */
    if (isProtectedKey(key) && isEmptyish(serverData) && !isEmptyish(localVal)) return false; /* 空で上書き禁止 */
    if (String(key) === 'staff' && staffLooksDegraded(serverData, localVal)) return false; /* 古い名簿の巻き戻り拒否 */
    return true;
  }

  /* このアプリ自身のキー(shiftapp:v1:*)のみ圧縮。共有キー(su_sync_common/ws_settings)は
   * 他アプリが平文JSONで読むため圧縮しない＝クロスアプリ互換を維持。 */
  /* 編集用ドラフトの本体のキー（sched:YYYY-MM:draft:<id>）か */
  function isDraftBodyKey_(key) { return /^sched:\d{4}-\d{2}:draft:.+$/.test(String(key)); }
  function isOwnKey(key) { return String(key).indexOf(PREFIX) === 0; }
  function encodeVal(key, val) {
    var s = JSON.stringify(val);
    if (isOwnKey(key) && typeof LZString !== 'undefined' && LZString && LZString.compressToUTF16) {
      try {
        var c = LZString.compressToUTF16(s);
        if (c) return LZ_MAGIC + c;   /* 圧縮成功＝マジック付きで保存 */
      } catch (e) {}
    }
    return s;   /* 共有キー or 圧縮不可＝平文 */
  }
  /* 容量逼迫時に「安全に再生成できるゴミ」だけを解放（実データ＝勤務表/希望休/職員/記号は削除しない）。
   * 解放対象: 職員バックアップ(スナップショット) ＋ 中身が空のドラフト(削除済みの残骸)。 */
  function reclaimSpace(skipKey) {
    var toRemove = [], i, k;
    var backupKey = PREFIX + 'local:staffBackup';
    if (backupKey !== skipKey && localStorage.getItem(backupKey) !== null) toRemove.push(backupKey);
    for (i = 0; i < localStorage.length; i++) {
      k = localStorage.key(i);
      if (!k || k === skipKey) continue;
      if (k.indexOf(PREFIX + 'sched:') === 0 && k.indexOf(':draft:') > 0) {
        if (!schedHasData(lsGet(k))) toRemove.push(k);   /* 空ドラフトのみ＝純粋なゴミ */
      }
    }
    var freed = false;
    for (i = 0; i < toRemove.length; i++) {
      try { localStorage.removeItem(toRemove[i]); freed = true; } catch (e) {}
    }
    return freed;
  }
  function lsGet(key) {
    try {
      var raw = localStorage.getItem(key);
      if (raw === null || raw === undefined || raw === '') return null;
      if (raw.charAt(0) === LZ_MAGIC) {                  /* 圧縮データ＝復号 */
        var dec = LZString.decompressFromUTF16(raw.slice(1));
        return dec ? JSON.parse(dec) : null;
      }
      return JSON.parse(raw);                            /* 平文（既存データ/共有キー）＝後方互換 */
    } catch (e) { return null; }
  }
  function lsSet(key, val) {
    var payload;
    try { payload = encodeVal(key, val); }
    catch (e) { return false; }
    try { localStorage.setItem(key, payload); return true; }
    catch (e1) {
      /* QuotaExceeded等: ゴミを解放して1回だけ再試行（実データは消さない） */
      if (reclaimSpace(key)) {
        try { localStorage.setItem(key, payload); return true; }
        catch (e2) { return false; }
      }
      return false;
    }
  }

  /* 止めて知らせる窓は、画面の中の窓（care-tools の su-dialog.js）で出す。読めない時はブラウザの窓に落とす（文はそのまま・代表者の決定 2026-11-13）。
   * 画面の中の窓は待たずに先へ進む（同期は止めない）。窓を出せない環境では何もしない */
  function suAlert_(msg) {
    try { if (window.SUDialog) { window.SUDialog.alert(msg); return; } } catch (e) { /* ブラウザの窓へ */ }
    try { alert(msg); } catch (e2) { /* 何もしない */ }
  }

  var Store = {
    alertBox: suAlert_,
    meta: null,
    queue: null,
    status: 'nosync',     // nosync | synced | dirty | syncing | offline | conflict | storeerror | readonly
    statusDetail: '',
    listeners: [],
    onResolved: null,      // 競合解決後に呼ばれる（UIの再読込用）
    pushTimer: null,
    storeError: false,     // localStorage書き込みに失敗中
    readOnly: false,       // 閲覧専用トークン（push不可）
    _scopeKeys: null,      // 起動時プルのkeyed窓（app側がbootで設定＝recoverNow時も同じ窓で取得）
    /* 編集リース（サーバ発行の単一編集権・2026-08-17）。既定は閲覧モード＝アップロード完全ゼロ。
     * editMode は「サーバ検証を通ったリースを保持している」時だけ app 側が true にする。 */
    editMode: false,
    lease: null,           // {token, epoch, expiresAt, tabId} 正規化済み
    lockCapable: null,     // サーバのリース対応（null=未判定 / true / false=旧サーバ）
    heldConflicts: null,   // 閲覧中に解決を保留した競合キー（移行バナー用）
    onBlockedWrite: null,  // 閲覧モードで編集が拒否された時の通知（見逃し経路の可視化）
    onLockLostStart: null, // 編集権喪失の処理開始（UIが入力を遮断する）
    onLockLost: null,      // 編集権喪失の処理完了（引数=サーバ版を採用した件数）
    onLockLostFail: null,  // 退避に失敗して中断（引数=キー配列・ローカルは温存）
    onLeaseReacquired: null, // 失効後に同じ端末で取り直した時（引数=世代差。UIが最新取得を行う）
    onServerGuard: null,     // サーバのデータ保護で書き込みが拒否された（引数=キー, エラー種別）
    onKeyReject: null,       // 保存先がそのキーを受け付けない（badkey）。キーは端末に残したまま（引数=キー, エラー種別）
    onAccountReject: null,   // この端末のアカウント（役割）では保存できない（forbidden）。送れるようになるまでに1回だけ（引数=エラー種別）
    lastReacquireGap: 0,   // 直近の取り直しでの世代差（1=自分だけ／1超=不在中に別の端末が編集した可能性）
    /* ── サーバ状態の確認済み印（2026-08-23・巻き戻り防止の第2層） ──
     * serverSeen[key]=true は「そのキーについてサーバの状態を確認できた」の意味。
     * pull が成功した時だけ立てる＝取得できていない間は、既定値や端末バックアップで
     * サーバを上書きしない（未取得の空/古い内容での上書き＝巻き戻りの根本経路を塞ぐ）。
     * 永続化しない（リロード後は取り直すまで未確認＝安全側）。 */
    serverSeen: null,
    serverSeenAll: false,  // keyless全量pullが成功した＝全キーを確認済みとして扱える
    dataFresh: null,       // null=未判定 / true=直近のpullが成功 / false=取得に失敗している

    init: function () {
      this.meta = lsGet(META_KEY) || { revs: {}, dirty: {}, lastSync: null };
      this.queue = SC.SyncQueue.fromJSON(this.meta.queue);
      /* リースは端末ローカルに永続（再読み込みでの編集モード復帰はサーバ検証後に app が行う）。
       * 不正な記録は normalizeLease が null にする＝壊れた値で編集モードに入らない。 */
      var el = EL_();
      this.lease = el ? el.normalizeLease(this.getLocal('editLease')) : null;
      this.heldConflicts = {};
      this.serverSeen = {};
      this.serverSeenAll = false;
      this._serverUnseen = {};
      this.dataFresh = null;
      this._guardBlocked = {};
      this._guardRejects = {};
      this._forceTried = {};
      this._rejectKind = {};
      this._accountRejected = null;
      /* 他アプリのキーの掃除（2026-09-23）。未送信の印付け・saveMeta より先に行う＝容量が満杯の端末でも
       * 先に空きを作ってから _meta を書き戻せる。同期の書き込みではない（何も送らない）ので
       * 閲覧モード・閲覧専用トークンでも実行する。 */
      this.purgeForeignKeys_();
      this.pruneOldDrafts_();
      this.markLegacyOrigins_();
      /* fromJSONが旧形式のデータ複製を落とすため、ここで一度書き戻すと肥大化した既存_metaが
       * 即座にスリム化され、容量を即時回復できる（圧縮も同時に適用される）。 */
      this.saveMeta();
      this.pruneConflictRescue();
      this.updateStatus();
      this.bindRecovery();
    },
    /* このアプリの同期キーか（SHIFT_SYNC_KEY_RE）。テスト・他モジュールからの判定用。 */
    isShiftKey: function (key) { return isShiftKey(key); },
    /* 他アプリのキーを端末から掃除する（2026-09-23・keyless 全量pull で溜まった残骸の回収）。
     * 対象は shiftapp:v1: の下だけ。残すのは ①_ 始まり（_meta・_sync・_healLog）②local:*（端末設定・退避キー・
     * 端末識別子・編集リース）③シフトの同期キー。それ以外（wsday_*・care_schedule_v2・months など）を消す。
     * shiftapp:v1: 以外のキー（ワースケ本体の wsday_*・アナライザの shiftanalyzer:v1:* 等）には一切触れない。
     * _meta の revs/dirty・未送信キュー・メモリ上の印からも同じキーを落とす（残すと送信・競合判定に紛れる）。
     * 例外は投げない（起動を止めない）。戻り値＝localStorage から消した件数（lastPurgeCount にも残す＝診断用）。 */
    purgeForeignKeys_: function () {
      var removed = 0, changed = false, doomed = [], i, k, rest;
      try {
        for (i = 0; i < localStorage.length; i++) {
          k = localStorage.key(i);
          if (!k || k.indexOf(PREFIX) !== 0) continue;
          rest = k.slice(PREFIX.length);
          if (rest.charAt(0) === '_' || rest.indexOf('local:') === 0 || isShiftKey(rest)) continue;
          doomed.push(k);   /* 走査中に消すと添字がずれるため、先に集めてから消す */
        }
      } catch (e) {}
      for (i = 0; i < doomed.length; i++) {
        try { localStorage.removeItem(doomed[i]); removed++; } catch (e2) {}
      }
      try {
        var m = this.meta;
        var maps = m ? [m.revs, m.dirty] : [];
        for (i = 0; i < maps.length; i++) {
          if (!maps[i] || typeof maps[i] !== 'object') continue;
          for (k in maps[i]) {
            if (Object.prototype.hasOwnProperty.call(maps[i], k) && !isShiftKey(k)) { delete maps[i][k]; changed = true; }
          }
        }
        if (this.queue) {
          var qk = this.queue.keys();
          for (i = 0; i < qk.length; i++) {
            if (!isShiftKey(qk[i])) { this.queue.take(qk[i]); changed = true; }
          }
        }
        /* メモリ上の印（init 済みなら空だが、起動後に呼ばれても取り残さない） */
        var sets = [this._corruptKeys, this._guardBlocked, this._guardRejects, this._forceTried, this._rejectKind,
                    this.heldConflicts, this.serverSeen, this._serverUnseen, this._conflictRetries];
        for (i = 0; i < sets.length; i++) {
          if (!sets[i] || typeof sets[i] !== 'object') continue;
          for (k in sets[i]) {
            if (Object.prototype.hasOwnProperty.call(sets[i], k) && !isShiftKey(k)) delete sets[i][k];
          }
        }
        if (changed) this.saveMeta();
      } catch (e3) {}
      this.lastPurgeCount = removed;
      return removed;
    },
    /* 古い月の編集用ドラフト本体（sched:YYYY-MM:draft:<id>）を端末から片づける（2026-12-14・同じサイトの保存領域の不足の直し）。
     * 消すのは、今月から3か月より前の月の本体で、サーバーに写しがある（rev を持つ）・未送信の印（dirty）が無い・
     * 送信待ち（キュー）に無い物だけ。同期先が無い端末では何も消さない（サーバーに写しが無いため）。
     * 月の本体・希望休・ドラフトの一覧（drafts:YM）・退避した編集（local:*）・_meta の他のキーには触れない。
     * 消した本体の rev も外すので、その月を開けば月の取得の第2弾（draftBodyKeys_）と maybePullDraftBody_ がサーバーから取り直す。
     * 何も送らない（端末の中だけ）ので閲覧モードでも行う。例外は投げない。戻り値＝消した件数（lastDraftPruneCount にも残す）。 */
    pruneOldDrafts_: function (nowMs) {
      var removed = 0, doomed = [], i, k, rest, mm, ym, cut;
      try {
        var cfg = this.getSyncConfig ? this.getSyncConfig() : null;
        if (!cfg || !cfg.url || !this.meta || !this.meta.revs) { this.lastDraftPruneCount = 0; return 0; }
        var d = new Date(typeof nowMs === 'number' ? nowMs : Date.now());
        var y = d.getFullYear(), m = d.getMonth() + 1 - 3;
        while (m < 1) { m += 12; y--; }
        cut = y + '-' + (m < 10 ? '0' : '') + m;   /* この月より前を片づける（今月と前の3か月は残す） */
        var queued = {};
        var qk = this.queue ? this.queue.keys() : [];
        for (i = 0; i < qk.length; i++) queued[qk[i]] = 1;
        var dirty = this.meta.dirty || {};
        for (i = 0; i < localStorage.length; i++) {
          k = localStorage.key(i);
          if (!k || k.indexOf(PREFIX + 'sched:') !== 0) continue;
          rest = k.slice(PREFIX.length);
          mm = isDraftBodyKey_(rest) ? /^sched:(\d{4})-(\d{2}):/.exec(rest) : null;
          if (!mm) continue;
          ym = mm[1] + '-' + mm[2];
          if (!(ym < cut)) continue;
          if (typeof this.meta.revs[rest] !== 'number' || !(this.meta.revs[rest] > 0)) continue;   /* サーバーに写しが無い */
          if (dirty[rest] || queued[rest] === 1) continue;                                           /* 未送信の印・送信待ち */
          if (this._corruptKeys && this._corruptKeys[rest]) continue;
          doomed.push(rest);   /* 走査中に消すと添字がずれるため、先に集めてから消す */
        }
      } catch (e) { doomed = []; }
      if (doomed.length) {
        /* 先に rev を外した _meta を書き、書けた時だけ本体を消す（rev だけが残ると、取り直す時に「同じ版」と見て取り直さないため） */
        var saved = {}, ok = false;
        for (i = 0; i < doomed.length; i++) { saved[doomed[i]] = this.meta.revs[doomed[i]]; delete this.meta.revs[doomed[i]]; }
        try { ok = this.saveMeta() === true; } catch (e3) { ok = false; }
        if (!ok) {
          for (k in saved) { if (Object.prototype.hasOwnProperty.call(saved, k)) this.meta.revs[k] = saved[k]; }
        } else {
          for (i = 0; i < doomed.length; i++) {
            try { localStorage.removeItem(PREFIX + doomed[i]); removed++; } catch (e2) {}
            if (this.serverSeen) delete this.serverSeen[doomed[i]];
          }
        }
      }
      this.lastDraftPruneCount = removed;
      return removed;
    },
    /* 旧版（由来の印を持たない版）で積まれた未送信に、内容から印を付け直す。
     * 印が無いまま送ると「工場出荷の記号」「端末内の古い名簿」がサーバのガードを素通りする。
     * 誤検知を避けるため、機械が作った書き込みだけが満たす条件に限定する:
     *   symbols … 中身が工場出荷の既定値そのもの（利用者が1文字でも直せば一致しない）
     *   staff   … 中身が端末バックアップと同一 かつ そのバックアップが積まれた時刻より十分古い
     *              （通常の職員編集は保存直後にバックアップを更新するので時刻差が出ない＝誤検知しない）
     * 誤って印が付いても、サーバ側に中身が無ければ従来どおり通る＝初回セットアップは壊れない。 */
    markLegacyOrigins_: function () {
      if (!this.queue || !this.queue.markOrigin) return;
      try {
        var sym = this.queue.items['symbols'];
        if (sym && !sym.origin && isFactorySymbols_(lsGet(PREFIX + 'symbols'))) {
          this.queue.markOrigin('symbols', 'defaults');
        }
        var st = this.queue.items['staff'];
        if (st && !st.origin && typeof st.queuedAt === 'number' && st.queuedAt > 0) {
          var bk = lsGet(PREFIX + 'local:staffBackup');
          var at = (bk && bk.at) ? Date.parse(bk.at) : NaN;
          if (bk && bk.staff && isFinite(at) && (st.queuedAt - at) >= STALE_BACKUP_MS &&
              sameJson_(lsGet(PREFIX + 'staff'), bk.staff)) {
            this.queue.markOrigin('staff', 'backup');
          }
        }
      } catch (e) {}
    },
    /* 退避キー(local:conflictRescue:* / local:importRescue:*)の掃除（2026-07-23 巻き戻り事故対応）。
     * ①savedAt が14日を超えたもの ②同一元キー系列で最新3世代を超える古いもの、を削除する。
     * ②が無いと1つのキーの退避が世代ごとに無制限へ積み上がり、容量を圧迫する。
     * パース不能・時刻不明の退避キーは消さない（安全側）。reclaimSpace の解放対象には含めない
     * ＝再生成不能な復旧資産のため容量逼迫時も温存する。 */
    pruneConflictRescue: function () {
      try {
        var prefixes = [PREFIX + 'local:conflictRescue:', PREFIX + 'local:importRescue:'];
        var maxAge = 14 * 24 * 60 * 60 * 1000;
        var maxGen = 3;
        var now = Date.now();
        var series = {};   /* 元キー系列（プレフィクス+元キー）→ 残った退避キーの一覧 */
        for (var i = localStorage.length - 1; i >= 0; i--) {
          var k = localStorage.key(i);
          if (!k) continue;
          var pi = -1;
          for (var p = 0; p < prefixes.length; p++) { if (k.indexOf(prefixes[p]) === 0) { pi = p; break; } }
          if (pi < 0) continue;
          var v = lsGet(k);
          if (!v || typeof v.savedAt !== 'number') continue;   /* パース不能・時刻不明は消さない（安全側） */
          if ((now - v.savedAt) > maxAge) {
            try { localStorage.removeItem(k); } catch (e) {}
            continue;
          }
          /* 末尾の :タイムスタンプ を落とした部分が元キー（元キー自身が : を含むため lastIndexOf） */
          var rest = k.slice(prefixes[pi].length);
          var cut = rest.lastIndexOf(':');
          var base = prefixes[pi] + (cut > 0 ? rest.slice(0, cut) : rest);
          if (!series[base]) series[base] = [];
          series[base].push({ key: k, at: v.savedAt });
        }
        for (var b in series) {
          if (!Object.prototype.hasOwnProperty.call(series, b)) continue;
          var arr = series[b];
          if (arr.length <= maxGen) continue;
          arr.sort(function (x, y) { return y.at - x.at; });   /* 新しい順 */
          for (var j = maxGen; j < arr.length; j++) {
            try { localStorage.removeItem(arr[j].key); } catch (e) {}
          }
        }
      } catch (e) {}
    },
    /* 手元の未送信データを復旧用の退避キー(local:conflictRescue:*)へ写す。
     * 世代ごとに :Date.now() の別キー＝2回目以降が1回目を無言上書きしない（掃除は14日でprune）。
     * 同一キー・同一内容の再退避はセッション内で1回に抑える（競合の再試行で重複コピーが
     * 増えて容量を食わないため。判定は内容のみ）。
     * 戻り値: 退避済み（同一内容の既存退避を含む）なら true。 */
    rescueLocal_: function (key, localVal, baseRev) {
      if (!this._rescuedSig) this._rescuedSig = {};
      var sig = null;
      try { sig = JSON.stringify(localVal); } catch (e) {}
      if (sig !== null && this._rescuedSig[key] === sig) return true;
      var ok = lsSet(PREFIX + 'local:conflictRescue:' + key + ':' + Date.now(),
        { savedAt: Date.now(), baseRev: baseRev || 0, data: localVal });
      if (ok && sig !== null) this._rescuedSig[key] = sig;
      return ok;
    },
    /* ネットワーク復帰・タブ復帰で自動的に同期を再試行する（オフライン固着の自動復帰）。
     * 旧Safari互換: addEventListener のみ使用。多重登録を _recoveryBound で防止。 */
    bindRecovery: function () {
      if (this._recoveryBound) return;
      if (typeof window === 'undefined' || !window.addEventListener) return;
      this._recoveryBound = true;
      var self = this;
      window.addEventListener('online', function () { self.recoverNow(); });
      /* 離脱時の即時flush: schedulePush の1500msデバウンス窓中にタブ破棄されると
       * クラウド伝播が次回起動まで遅延する(ローカル/キューは同期保存済み=消失はしない)。
       * pagehide(iOSで確実)＋visibilitychange(hidden) でタイマーを潰し即時push試行。
       * 送信失敗しても永続キューが従来どおり担保(recoverNow/次回起動で再送)＝安全側のみの変更。 */
      var flushNow_ = function () {
        try {
          if (self.pushTimer) { clearTimeout(self.pushTimer); self.pushTimer = null; }
          if (self.queue.size() > 0) self.pushQueued();
        } catch (e) {}
      };
      window.addEventListener('pagehide', flushNow_);
      if (typeof document !== 'undefined' && document.addEventListener) {
        document.addEventListener('visibilitychange', function () {
          if (!document.hidden) self.recoverNow();
          else flushNow_();
        });
      }
    },
    saveMeta: function () {
      this.meta.queue = this.queue.toJSON();
      return lsSet(META_KEY, this.meta);
    },

    /* ---- データアクセス ---- */
    get: function (key, fallback) {
      var v = lsGet(PREFIX + key);
      return v === null ? (fallback === undefined ? null : fallback) : v;
    },
    /* 保存。localStorageへの書き込みに失敗したら storeError を立て、明示通知する。
     * （データはメモリ上のqueueに残るため同期は試みるが、端末再起動で失われる旨を警告する）
     * opts.auto = 起動時の既定値補完など「ユーザー操作でない自動書き込み」の印。
     * 閲覧モードでは一切書かない（ローカルにも書かない＝次回起動での再送も作らない）:
     *   auto → 黙って 'skipped'（呼び出し側のメモリ内適用だけで従来の表示を維持する）
     *   それ以外 → false ＋ onBlockedWrite 通知（遮断し切れていない編集入口を可視化する） */
    set: function (key, data, opts) {
      if (!this.editMode) {
        if (opts && opts.auto) return 'skipped';
        if (this.onBlockedWrite) { try { this.onBlockedWrite(key); } catch (eB) {} }
        return false;
      }
      var ok = lsSet(PREFIX + key, data);
      this.meta.dirty[key] = true;
      /* 正常な値で上書きできたら破損フラグを解除＝再送対象に復帰 */
      if (ok && this._corruptKeys) delete this._corruptKeys[key];
      /* キューはキー+baseRev+リース世代のみ登録（データ本体はlsSetで保存済み・push時にlive取得） */
      this.queue.enqueue(key, this.meta.revs[key] || 0, Date.now(), this.lease ? this.lease.epoch : undefined);
      /* 由来の印。ユーザーが手で編集した set（auto でない）は必ず印を消す＝正当な編集が
       * 「既定値/バックアップ由来」と誤認されてサーバに拒否され続けるのを防ぐ。
       * origin を持たない自動書き込み（既定値を作った直後の配色移行・並び順採番など）は
       * 印を据え置く＝送る中身は依然として既定値/バックアップ由来なので、印を落とすと
       * 出荷時リセットがそのまま着地してしまう。 */
      if (this.queue.markOrigin) {
        if (opts && opts.origin) this.queue.markOrigin(key, opts.origin);
        else if (!(opts && opts.auto)) this.queue.markOrigin(key, null);
      }
      /* サーバのデータ保護で止めたキーは、人が実際に編集した時だけ再送対象へ戻す
       * （自動書き込みで解除すると 既定値の再投入→再拒否 のループが復活する）。 */
      if (ok && !(opts && opts.auto) && this._guardBlocked) {
        delete this._guardBlocked[key];
        if (this._guardRejects) this._guardRejects[key] = 0;
        if (this._rejectKind) delete this._rejectKind[key];
        /* 次に大きく減る保存をしたら、もう一度きちんと本人に確認する */
        if (this._forceTried) delete this._forceTried[key];
      }
      var metaOk = this.saveMeta();
      this.schedulePush();
      if (ok && metaOk) {
        if (this.storeError) { this.storeError = false; }
        this.updateStatus();
        return true;
      }
      this.storeError = true;
      this.updateStatus('storeerror',
        '端末への保存に失敗しました（保存容量の上限の可能性）。データが失われる前に' + BACKUP_HINT_ + 'で保全してください。');
      return false;
    },
    /* 同期対象外のローカル設定（端末ごと） */
    getLocal: function (key, fallback) {
      var v = lsGet(PREFIX + 'local:' + key);
      return v === null ? (fallback === undefined ? null : fallback) : v;
    },
    setLocal: function (key, data) { lsSet(PREFIX + 'local:' + key, data); },
    /* 端末識別子（サーバがリースの保持者を判定するのに使う）。同期対象外のローカル設定として永続。
     * 個人情報は含めない（乱数＋時刻のみ）。 */
    ensureDeviceId: function () {
      var id = this.getLocal('deviceId');
      if (typeof id === 'string' && id) return id;
      id = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      this.setLocal('deviceId', id);
      return id;
    },
    /* キーを実削除（localStorageから除去＋メタ/キューからも除去）。削除済みドラフトのゴミ蓄積を防ぐ。 */
    remove: function (key) {
      /* 閲覧モードは削除もしない（他端末が編集中の内容を消さない） */
      if (!this.editMode) {
        if (this.onBlockedWrite) { try { this.onBlockedWrite(key); } catch (eB) {} }
        return false;
      }
      try { localStorage.removeItem(PREFIX + key); } catch (e) {}
      if (this.meta) {
        if (this.meta.revs) delete this.meta.revs[key];
        if (this.meta.dirty) delete this.meta.dirty[key];
      }
      if (this.queue) this.queue.take(key);
      if (this._corruptKeys) delete this._corruptKeys[key];
      if (this._guardBlocked) delete this._guardBlocked[key];
      if (this._rejectKind) delete this._rejectKind[key];
      this.saveMeta();
    },

    /* そのキーについてサーバの状態を確認できたか（自動書き込みのゲート）。
     * 同期未設定の端末は常に true＝単独運用の挙動を変えない。
     * 参照は必ずこのメソッド経由にする（生のmapを直接見ると2つの例外を書き写し損なう）。 */
    hasServerSeen: function (key) {
      var cfg = this.getSyncConfig();
      if (!cfg || !cfg.url) return true;
      /* 全量pull（同期バッジ）で一度は確認できても、その後そのキーの再取得に失敗したら
       * そのキーだけ未確認へ戻す。serverSeenAll より先に見る＝一度押したバッジで
       * 月別ゲートがセッション中ずっと無効化されるのを防ぐ。 */
      if (this._serverUnseen && this._serverUnseen[key]) return false;
      if (this.serverSeenAll) return true;
      return !!(this.serverSeen && this.serverSeen[key] === true);
    },
    /* この端末で新しく作ったキー（サーバにまだ存在しないことが手元で確定している）。
     * pull では決して現れないため、これを確認済みに数えないと新規ドラフトが永久に編集不可になる。 */
    noteLocallyCreated_: function (key) {
      if (!this.serverSeen) this.serverSeen = {};
      this.serverSeen[String(key)] = true;
      if (this._serverUnseen) delete this._serverUnseen[String(key)];
    },
    /* 編集権を取った時: 版を確かめ直したキー（keys）のほかは「確かめ済み」を外す（2026-12-24 本人指示「シフトが巻き戻る」）。
     * 閲覧の間に一度読んだだけの編集用・ほかの月は、その後にほかの端末が保存していても古いまま編集できていた。外したキーは開いた時に取り直す。
     * この端末でだけ作った・まだ1度も送っていないキー（版が無い）はサーバーに無いので残す。未送信でも、サーバーに版がある物は外す
     * （残すと、読めていないのに帯も出ず、古いまま直せて、つながった時に消える） */
    keepSeenOnly_: function (keys) {
      var keep = {}, i, k, old = this.serverSeen || {}, dirty = (this.meta && this.meta.dirty) || {}, revs = (this.meta && this.meta.revs) || {};
      for (i = 0; i < keys.length; i++) if (this.hasServerSeen(keys[i])) keep[keys[i]] = true;
      for (k in old) if (old[k] === true && dirty[k] && !(revs[k] > 0)) keep[k] = true;
      this.serverSeen = keep;
      this.serverSeenAll = false;
    },
    /* pull が成功した時だけ印を立てる（pullAll からのみ呼ぶ）。
     * keyed pull＝要求したキーは応答に無くても「サーバに存在しない」と確認できた＝true。
     * keyless pull＝サーバ側の全キーが返るため、以後どのキーも確認済みとして扱える。 */
    markServerSeen_: function (optKeys, entries, optExclude) {
      if (!this.serverSeen) this.serverSeen = {};
      if (!this._serverUnseen) this._serverUnseen = {};
      var i, k;
      /* 応答は受け取ったが手元へ反映できなかったキー（保存失敗・サーバ側破損）は
       * 「中身を持っていない」＝確認済みに数えない。数えると空のまま編集できてしまう。 */
      var skip = {};
      if (Object.prototype.toString.call(optExclude) === '[object Array]') {
        for (i = 0; i < optExclude.length; i++) skip[String(optExclude[i])] = true;
      }
      var mark_ = function (self, key) {
        /* 下書きの本体が端末に無いのに rev がある（サーバーに写しがあるのに取り込めていない）キーは、確認済みに数えない
           （数えると空の表のまま編集でき、サーバーの下書きを空に近い形で上書きする・2026-12-14 反証レビュー） */
        if (isDraftBodyKey_(key) && lsGet(PREFIX + key) === null && self.meta && self.meta.revs &&
            self.meta.revs[key] > 0 && !(self.meta.dirty && self.meta.dirty[key])) {
          delete self.serverSeen[key];
          self._serverUnseen[key] = true;
          return;
        }
        if (skip[key]) {
          delete self.serverSeen[key];
          self._serverUnseen[key] = true;   /* 全量pull済みでもこのキーだけは未確認へ戻す */
          return;
        }
        self.serverSeen[key] = true;
        delete self._serverUnseen[key];
      };
      if (Object.prototype.toString.call(optKeys) === '[object Array]') {
        for (i = 0; i < optKeys.length; i++) mark_(this, String(optKeys[i]));
      } else {
        /* 全量pull＝サーバの全キーが返る。以前の失敗で未確認へ戻したキーもここで解消する
         * （取り込めなかったキーは、この直後の entries ループで立て直される）。 */
        this.serverSeenAll = true;
        this._serverUnseen = {};
      }
      for (k in entries) {
        /* 他アプリのキーは取り込んでいない＝確認済みにも数えない（applyPullEntries_ と同じ線引き） */
        if (Object.prototype.hasOwnProperty.call(entries, k) && isShiftKey(k)) mark_(this, k);
      }
    },
    /* rev突合(shiftStatus)で「サーバの方が新しくない」と分かったキーも確認済みに数える。
     * revが進んでいるキーは中身を持っていない＝立てない（続く pullAll の成功で立つ）。 */
    noteRevsSeen_: function (revs) {
      if (!revs || typeof revs !== 'object') return;
      if (!this.serverSeen) this.serverSeen = {};
      for (var k in revs) {
        if (!Object.prototype.hasOwnProperty.call(revs, k)) continue;
        var sv = (typeof revs[k] === 'number') ? revs[k] : 0;
        if (sv > ((this.meta && this.meta.revs && this.meta.revs[k]) || 0)) continue;
        /* rev が一致していても、その中身を手元に持っていなければ「確認できた」ではない
         * （復号不能・保存失敗でエントリだけ消えても _meta の rev は残るため）。
         * 未送信のキーも数えない（送る側の内容が正で、サーバ状態を見たことにはならない）。 */
        if (lsGet(PREFIX + k) === null) continue;
        if (this.meta && this.meta.dirty && this.meta.dirty[k]) continue;
        this.serverSeen[k] = true;
        if (this._serverUnseen) delete this._serverUnseen[k];
      }
    },

    /* 接続先の解決: 共通キー（他アプリと共有）を優先し、無ければ従来キー。 */
    getSyncConfig: function () {
      var common = lsGet(COMMON_SYNC_KEY);
      if (common && common.endpoint) {
        return { url: String(common.endpoint).trim(), token: String(common.token || '').trim() };
      }
      var legacy = lsGet(SYNC_KEY);
      if (legacy && legacy.url) {
        return { url: String(legacy.url).trim(), token: String(legacy.token || '').trim() };
      }
      return legacy;
    },
    setSyncConfig: function (cfg) {
      lsSet(SYNC_KEY, cfg); /* 後方互換のため従来キーも維持 */
      /* 共通キーへ反映＝同一オリジンのワースケ/週間計画も同じ接続先を使う */
      if (cfg && cfg.url) {
        lsSet(COMMON_SYNC_KEY, { endpoint: cfg.url, token: cfg.token || '', updatedAt: Date.now() });
      }
      this.clearRetry();   /* 接続先を変えたら再試行バックオフをリセット */
      this.updateStatus();
    },

    /* ---- 接続先の死活判定（2026-09-13） ----
     * 404は一過性でありうる（健全な接続先にもGoogleのフロントが「速い404」を返す・実測 約1.5%）。
     * 1回の404で接続先を切り替えると、端末に保存された su_sync_common の URL も合言葉も
     * 書き換わり、同一オリジンの全ツールが巻き添えになる。切替は確定できた時だけに限る。 */
    noteEndpoint_: function (kind, elapsedMs) {
      var np = NP_();
      if (!np) return;
      if (!this._dead) this._dead = np.createDeadDetector();
      this._dead.note(kind, Date.now(), elapsedMs);
    },
    resetDeadDetector_: function () { if (this._dead) this._dead.reset(); },
    /* 現在の接続先へ確認pingを1回だけ打ち、HTTPステータスを返す（届かない時は0）。
     * gasCall/api を通さない＝再試行・計数・状態表示に影響させない。 */
    confirmPingStatus_: function (url, token) {
      var np = NP_();
      var timeoutMs = np ? np.CONFIRM_TIMEOUT_MS : 8000;
      return new Promise(function (resolve) {
        var done = false, timer = null;
        function once(v) { if (done) return; done = true; if (timer) clearTimeout(timer); resolve(v); }
        timer = setTimeout(function () { once(0); }, timeoutMs);
        try {
          fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ action: 'ping', token: token || '' }),
            redirect: 'follow'
          }).then(function (r) { once(r.status); }).catch(function () { once(0); });
        } catch (e) { once(0); }
      });
    },
    /* 接続先を切り替えてよいか。Promise<boolean>。
     *   unknown action／不明なaction … サーバ本体が答えた確定エラー＝即座に合図とする
     *   HTTP 404       … 速い404が3回以上・初回から20秒以上たった時に確認pingを打ち、
     *                     それも404だった時だけ true（60秒はラッチして連打しない） */
    endpointLooksDead_: function (msg) {
      var self = this;
      if (isWrongEndpointErr_(msg)) return Promise.resolve(true);
      if (String(msg) !== 'HTTP 404') return Promise.resolve(false);
      var np = NP_();
      if (!np || !this._dead) return Promise.resolve(false);   /* 判定器が無い＝切り替えない */
      var now = Date.now();
      if (!this._dead.shouldConfirm(now)) return Promise.resolve(false);
      var cfg = this.getSyncConfig();
      if (!cfg || !cfg.url) return Promise.resolve(false);
      this._dead.markConfirmed(now);
      return this.confirmPingStatus_(cfg.url, cfg.token).then(function (st) {
        if (st !== 404) {
          /* 本体は応答している＝フロントの一時障害。計数を畳んで最初からやり直す */
          if (st >= 200 && st < 300) self.resetDeadDetector_();
          return false;
        }
        return true;
      });
    },
    /* 一時的な通信失敗を現場の言葉にする（'HTTP 404' とだけ出しても何をすればよいか分からない） */
    friendlyNetErr_: function (msg) {
      var m = String(msg);
      if (m === 'HTTP 404') return '一時的な応答エラーです（自動で再試行します）';
      return staffNetMsg_(m);
    },
    /* 送り直さない場面で出す文（編集モードへの切り替えなど・2026-12-05） */
    staffNetMsgOnce_: function (msg) { return staffNetMsg_(msg, true); },

    /* 接続先(su_sync_common)が古い死んだGAS・別アプリのGAS(unknown action／不明なaction)のとき、
     * ワースケ設定(ws_settings)の稼働中URLへ自動切替する。ws_settings の endpoint が現在と異なり、
     * そこへの ping が ok:true かつ server==='silverunix-sync'（＝統合同期GASが名乗った）のときだけ
     * su_sync_common を上書きする。ok/role だけの応答（入居者マスタ等のGAS）・別の server 名
     * （旧シフト専用GAS）・通信失敗・unauthorized では上書きしない（誤切替・unauthorized固着の防止）。
     * 週間計画(care-schedule)の healStaleTarget と同じ方針を Promise 方式で移植（旧Safari互換）。 */
    healStaleTarget: function () {
      var self = this;
      var ws = lsGet('ws_settings') || {};
      var wsEp = String(ws.endpoint || '').trim();
      var cur = this.getSyncConfig();
      var curUrl = (cur && cur.url) ? String(cur.url).trim() : '';
      if (!wsEp || wsEp === curUrl) return Promise.resolve(false); /* 代替先が無い／既に同一 */
      /* 形式の壊れた値を共通キーへ流し込まない（手入力の誤URLが全ツールへ伝播するのを防ぐ門番と同じ規則） */
      if (!GAS_ENDPOINT_RE.test(wsEp)) return Promise.resolve(false);
      var wsTok = String(ws.token || '').trim();
      /* 確かめの ping は打ち切り時間つき（2026-09-24）。相手が応答を返さないと _healing が立ったままになり、
       * その間は同期が止まる。打ち切った後に届いた応答では書き換えない（遅れて届いた応答で勝手に切り替えない）。 */
      var np = NP_();
      var timeoutMs = np ? np.CONFIRM_TIMEOUT_MS : 8000;
      return new Promise(function (resolve) {
        var done = false, timer = null;
        function once(v) { if (done) return; done = true; if (timer) clearTimeout(timer); resolve(v); }
        timer = setTimeout(function () { once(false); }, timeoutMs);
        try {
          fetch(wsEp, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ action: 'ping', token: wsTok }),
            redirect: 'follow'
          }).then(function (r) {
            if (!r.ok) return null;
            return r.json();
          }).then(function (j) {
            if (done) return;   /* 打ち切り後の応答＝採用しない */
            if (j && !j.error && j.ok === true && j.server === SYNC_SERVER_ID) {
              lsSet(COMMON_SYNC_KEY, { endpoint: wsEp, token: wsTok, updatedAt: Date.now() });
              self.noteHealed_(curUrl, wsEp);   /* 切替を記録＝「勝手に変わった」を後から追跡できる */
              self.resetDeadDetector_();        /* 新しい接続先を前の404で疑わない */
              once(true);
              return;
            }
            once(false);
          }).catch(function () { once(false); }); /* 通信失敗では上書きしない */
        } catch (e) { once(false); }
      });
    },

    /* 接続先を自動で切り替えた事実を端末に残す（直近5件）。原因調査のための足跡で、業務データではない。
     * 圧縮しない平文キー＝現場のPCで localStorage を開けばそのまま読める。 */
    noteHealed_: function (fromUrl, toUrl) {
      try {
        var k = PREFIX + '_healLog';
        var log = [];
        try { log = JSON.parse(localStorage.getItem(k) || '[]'); } catch (e0) { log = []; }
        if (Object.prototype.toString.call(log) !== '[object Array]') log = [];
        log.push({ at: new Date().toISOString(), from: String(fromUrl || ''), to: String(toUrl || '') });
        while (log.length > 5) log.shift();
        localStorage.setItem(k, JSON.stringify(log));
      } catch (e) {}
      try { console.warn('同期先を自動切替しました:', fromUrl, '->', toUrl); } catch (e2) {}
    },

    /* オフライン時のバックオフ自動再試行。15s→30s→60s(上限)。
     * 成功時に clearRetry() でリセット。online/visibilitychange でも recoverNow() が走る。 */
    scheduleRetry: function () {
      var self = this;
      if (this._retryTimer) return; /* 既に予約済み */
      var delay = this._retryDelay || 15000;
      this._retryTimer = setTimeout(function () {
        self._retryTimer = null;
        self._retryDelay = Math.min((self._retryDelay || 15000) * 2, 60000);
        self.recoverNow();
      }, delay);
    },
    clearRetry: function () {
      if (this._retryTimer) { clearTimeout(this._retryTimer); this._retryTimer = null; }
      this._retryDelay = 15000;
    },
    /* 復帰トリガ。オフライン or 未送信がある時のみ再同期（健全時の無駄打ちを避ける）。 */
    recoverNow: function () {
      var self = this;
      var cfg = this.getSyncConfig();
      if (!cfg || !cfg.url) return;
      if (this.status === 'syncing' || this._pushInFlight) return; /* 同期中は再同期を起動しない（並行push回避） */
      if (this.status !== 'offline' && this.queue.size() === 0) return;
      /* 閲覧モードは取得のみ（未送信が残っていても送らない＝アップロード完全ゼロ） */
      if (!this.editMode) { this.pullAll(this._scopeKeys || null); return; }
      if (this.queue.size() > 0) {
        /* 送信前に編集権を検証する。失効中に送ると、他端末が引き継いだ後のサーバへ
         * 古い全量をぶつけることになる（巻き戻りの再発経路）。
         * サーバ未対応の間は検証を挟まず従来どおり送る（新×旧の同期不変）。 */
        if (this.lockCapable !== true) { this.pushQueued(); return; }
        this.verifyLease().then(function (r) {
          if (r === 'lost') return;   /* 閲覧へ降格済み＝送らない */
          self.pushQueued();
        });
        return;
      }
      this.pullAll(this._scopeKeys || null);
    },

    /* ---- 状態通知 ---- */
    onChange: function (fn) { this.listeners.push(fn); },
    notify: function () {
      for (var i = 0; i < this.listeners.length; i++) {
        try { this.listeners[i](this.status, this.statusDetail); } catch (e) {}
      }
    },
    updateStatus: function (s, detail) {
      if (s) { this.status = s; this.statusDetail = detail || ''; this.notify(); return; }
      var cfg = this.getSyncConfig();
      if (this.storeError) {
        this.status = 'storeerror';
        /* statusDetail は set() で設定済みのものを保持 */
      } else if (!cfg || !cfg.url) {
        this.status = 'nosync'; this.statusDetail = '';
      } else if (this.readOnly) {
        this.status = 'readonly';
        this.statusDetail = '閲覧専用の合言葉：この端末の編集は共有されません';
      } else if (this.queue.size() > 0) {
        this.status = 'dirty'; this.statusDetail = this.pushWaitDetail_();
      } else if (this.dataFresh === false) {
        /* 取得に失敗している間は「✓ 同期済み」と言わない（画面は端末内の内容にすぎない）。
         * 新しい状態は作らず既存の offline へ倒す＝バッジ辞書もCSSも無改変。
         * null（未判定＝起動直後）は従来どおり synced のまま＝バッジが一瞬赤く点滅しない。 */
        this.status = 'offline';
        this.statusDetail = 'サーバから最新を取得できていません（画面は端末内の内容です）。通信状況を確認してください';
      } else {
        this.status = 'synced'; this.statusDetail = '';
      }
      this.notify();
    },

    /* ---- 通信 ---- */
    api: function (payload) {
      var cfg = this.getSyncConfig();
      if (!cfg || !cfg.url || !cfg.token) {
        return Promise.reject(new Error('同期未設定'));
      }
      var self = this;
      var t0 = Date.now();
      /* 読むだけの要求は1回30秒で打ち切り、受付側の一時障害なら最大3回まで送り直す（2026-09-28・netpolicy 参照）。
       * 保存・編集権の要求は従来どおり1回だけ・時間切れなし（失敗に見えても届いていることがあり、送り直すと二重反映になる）。 */
      var np = NP_();
      var isRead = !!(np && np.isReadAction && np.isReadAction(payload && payload.action));
      function wait_(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
      function once_(p, attempt) {
        p.token = cfg.token;
        var ctl = (isRead && typeof AbortController !== 'undefined') ? new AbortController() : null;
        var req = fetch(cfg.url, {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, /* プリフライト回避 */
          body: JSON.stringify(p),
          redirect: 'follow',
          signal: ctl ? ctl.signal : undefined
        }).then(function (r) {
          if (!r.ok) {
            /* 404だけは死活判定の材料として数える（確定は endpointLooksDead_ の確認pingで行う）。
             * 500・429・fetch失敗は一時的でありうるので数えない。
             * 送り直しの2回目以降は数えない＝1回の要求につき材料は1つ（送り直しで消滅の判定を早めない）。 */
            if (r.status === 404 && attempt === 1) self.noteEndpoint_('notfound', Date.now() - t0);
            throw new Error('HTTP ' + r.status);
          }
          self.noteEndpoint_('ok', 0);   /* 応答が返った＝この接続先は生きている（計数リセット） */
          return r.json();
        });
        if (!isRead || !np) return req;
        var timer = null;
        var limit = new Promise(function (ok, ng) {
          timer = setTimeout(function () {
            try { if (ctl) ctl.abort(); } catch (eA) {}
            ng(new Error('timeout'));
          }, np.READ_TIMEOUT_MS);
        });
        return Promise.race([req, limit]).then(function (v) { clearTimeout(timer); return v; },
                                              function (e) { clearTimeout(timer); throw e; });
      }
      function rawGas(p) {
        var attempt = 0;
        var maxAtt = (np && isRead) ? np.READ_MAX_ATTEMPTS : 1;
        function run_() {
          attempt++;
          return once_(p, attempt).then(null, function (err) {
            if (isRead && attempt < maxAtt && np.isTransientErr(err)) return wait_(np.retryDelayMs(attempt)).then(run_);
            throw err;
          });
        }
        return run_();
      }
      /* 統合 0009（2026-09-27）: 保存先の切り替えスイッチ（su-backend.json の shift）が入ったら、勤務表の読み書き・編集権は
         Supabase が受け持つ（応答は Google と同じ形）。スイッチが切・su-kv.js が無い時は今までどおり Google（rawGas）。
         ※公開リポ（care-tools ba50e84）へ直接入った変更を正本へ移植（2026-09-28） */
      var sent = (window.SUKv && SUKv.handlesShift && SUKv.handlesShift(payload)) ? SUKv.callShift(payload, rawGas) : rawGas(payload);
      /* 保存（push）の応答待ちの知らせ（代表者の決定 2026-11-01・netpolicy の WRITE_NOTICE_MS）。
       * 打ち切らない・送り直さない（要求そのものには触れない）。応答が無いまま時間がたった時だけ、送信中の札を
       * 「未送信あり」（dirty＝キューにまだ残っている）にして待っていることを知らせる。応答が来たら（成功・断り・失敗の
       * どれでも）時計を止め、後の扱いは今までどおり（applyPushResult・鎖の末尾の updateStatus）に任せる。
       * 送信中（syncing かつ _pushInFlight）の札だけを置き換える＝保存失敗・閲覧専用・競合などの札は上書きしない。 */
      if (!isRead && np && np.WRITE_NOTICE_MS > 0 && payload && payload.action === 'push') {
        /* 世代: この push の時計だけが、この push の知らせの印を立てる・下ろす */
        var noticeGen = (self._pushWaitSeq = (self._pushWaitSeq || 0) + 1);
        var noticeDone = false;
        var noticeT = setTimeout(function () {
          /* この push がまだ送信中の時だけ（応答が来た・送信の鎖が終わった後は何もしない） */
          if (noticeDone || !self._pushInFlight) return;
          self._pushWaitNotice = noticeGen;
          /* 札を書き換えるのは、保存の送信中の札か、送信中にセルを直して出た「未送信あり」の時だけ。
           * 読み込み中（サーバから取得中…）・保存失敗・閲覧専用・競合などの札は書き換えず、印だけ立てる
           * （読み込みが終わった時の updateStatus() で、印により文が出る）。 */
          if ((self.status === 'syncing' && self.statusDetail === '送信中…') || self.status === 'dirty') {
            self.updateStatus('dirty', self.pushWaitDetail_());
          }
        }, np.WRITE_NOTICE_MS);
        var stopNotice = function () {
          noticeDone = true;
          clearTimeout(noticeT);
          if (self._pushWaitNotice !== noticeGen) return;
          self._pushWaitNotice = 0;
          /* 応答が来たら文を消す（札は作り直すだけ。後の扱いは今までどおり） */
          if (self.status === 'dirty' && String(self.statusDetail).indexOf(WRITE_WAIT_MSG) >= 0) self.updateStatus();
        };
        sent = sent.then(function (v) { stopNotice(); return v; }, function (e) { stopNotice(); throw e; });
      }
      return sent.then(function (json) {
        /* 統合 0007（2026-09-26）: Google が返した勤務表の版をそのまま Supabase へ写す（写しの期間だけ・事務所／管理者の
           ログイン時だけ）。写すのは data だけ（合言葉・編集券は送らない）。アプリの動きは変えない（失敗しても何もしない） */
        if (window.SUKvShadow && json) { try { SUKvShadow.fromSync(payload, json); } catch (eSh) {} }
        /* サーバが返した付随情報（was/now＝件数など）を捨てない。
         * 捨てると「サーバーには480マス、今回の保存は30マス」の確認文が作れず、
         * 本人が force で通すかどうかを判断できない。 */
        if (json && json.error) {
          var e = new Error(json.error);
          e.detail = json;
          throw e;
        }
        return json;
      });
    },

    ping: function () {
      var self = this;
      return this.api({ action: 'ping' }).then(function (res) {
        if (res && res.role) self.readOnly = (res.role === 'ro');
        return res;
      });
    },

    /* 入力された URL と合言葉の組を、保存せずに ping して判定する（2026-09-25）。
     * 保存済みの接続先（api）を使わない＝確かめる前に書かない。解決値は syncTargetVerdict の判定。
     * 死活判定の計数（noteEndpoint_）にも触れない＝純粋な確認。 */
    verifySyncTarget: function (url, token, timeoutMs) {
      return new Promise(function (resolve) {
        var done = false;
        function fin(v) { if (done) return; done = true; clearTimeout(t); resolve(v); }
        var t = setTimeout(function () { fin('offline'); }, timeoutMs || 30000);
        try {
          fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
            body: JSON.stringify({ action: 'ping', token: token || '' }),
            redirect: 'follow'
          }).then(function (r) { return r.json(); })
            .then(function (j) { fin(syncTargetVerdict(j)); })
            .catch(function () { fin('offline'); });
        } catch (e) { fin('offline'); }
      });
    },
    syncTargetMessage: function (v) { return syncTargetMessage(v); },

    /* pullで得た per-key エントリ群をローカルへ適用（保護判定・rev前進・競合収集）。
     * pullAll 本体から抽出（挙動は完全不変）＝keyed窓/全量どちらのpullでも同じ適用ロジックを共有する。
     * 返り値 {conflicts, corrupt, storeFailed}（いずれもキー名の配列）は呼び出し側が状態通知/競合解決に使う。 */
    applyPullEntries_: function (entries) {
      var conflicts = [];
      var corrupt = [];
      var storeFailed = [];
      for (var key in entries) {
        /* 他アプリのキー（共有フォルダの wsday_*・care_schedule_v2 等）は完全に素通りする（2026-09-23）。
         * 保存も rev 記録も競合・破損・保存失敗の集計も再送もしない＝端末の容量を他アプリに食わせない。 */
        if (!isShiftKey(key)) continue;
        var server = entries[key];
        var lv = lsGet(PREFIX + key);
        /* サーバが破損(null)、または保護キー(職員/記号)を「空」でローカルの非空に上書きする場合は
         * 絶対に適用しない（職員名などの消失防止）。ローカルに有効データがあればサーバを修復するため再送。 */
        if (!mayApplyServer(key, server.data, lv)) {
          corrupt.push(key);
          /* 修復再送は編集モードのみ（閲覧端末はアップロード完全ゼロ＝失効した端末の
           * 古い全量がサーバへ着地する経路を作らない） */
          if (lv !== null && lv !== undefined && !isEmptyish(lv) && !this.readOnly && this.editMode) {
            /* 修復のため再送（実データはpush時にlsGetでlive取得） */
            this.queue.enqueue(key, (server && typeof server.rev === 'number') ? server.rev : 0, Date.now(),
              this.lease ? this.lease.epoch : undefined);
          }
          continue;
        }
        var local = { rev: this.meta.revs[key] || 0, dirty: !!this.meta.dirty[key] };
        /* 下書きの本体が端末に無いのに rev だけが残っている時は、rev を基準にしない（2026-12-14 反証レビュー）。
         * 古い月の下書きを片づけた後、先に開いていた別のタブが古い rev を _meta に書き戻すと、
         * 「サーバーの rev ＝ 端末の rev」で取り直さず、本体の無いまま編集できてしまうため。未送信の印がある時は従来どおり。 */
        if (isDraftBodyKey_(key) && (lv === null || lv === undefined) && !local.dirty) local.rev = 0;
        var decision = SC.decideOnPull(local, server);
        if (decision === 'take-server') {
          /* 書き込み成功時のみrevを前進。失敗時に進めると「旧データ×最新rev」になり、
           * 以後の編集pushが他端末の新しい内容を正当上書きする（lost-update） */
          if (lsSet(PREFIX + key, server.data)) {
            this.meta.revs[key] = server.rev;
            delete this.meta.dirty[key];
          } else {
            storeFailed.push(key);
          }
        } else if (decision === 'conflict') {
          if (this.editMode) {
            /* モーダルを出さず自動解決（ローカルに未送信編集あり＝リース連続保持ならローカル優先） */
            conflicts.push(key);
          } else {
            /* 閲覧モードは自動解決しない: サーバ版を適用も退避もせず、revも進めず現状維持。
             * 旧版で溜まった未送信の扱いは、編集モードへ切り替えた本人が移行バナーで決める。 */
            if (!this.heldConflicts) this.heldConflicts = {};
            this.heldConflicts[key] = {
              serverRev: (server && typeof server.rev === 'number') ? server.rev : 0,
              hasServerData: true
            };
          }
        }
      }
      return { conflicts: conflicts, corrupt: corrupt, storeFailed: storeFailed };
    },

    /* 起動時プル: サーバの各キーとローカルを突合。
     * optKeys（配列）を渡すと keyed pull＝そのキーだけ取得（全量転送の回避）。
     * 無指定は従来どおり keyless 全量プル（全量取得のエスケープハッチとして温存）。
     * 手動同期（バッジ・［今すぐ同期］）は 2026-09-23 から表示月の窓に絞った keyed pull（App.manualSync_）。 */
    pullAll: function (optKeys) {
      var self = this;
      var cfg = this.getSyncConfig();
      if (!cfg || !cfg.url) return Promise.resolve('nosync');
      this.updateStatus('syncing', 'サーバから取得中…');
      var payload = { action: 'pull' };
      if (Object.prototype.toString.call(optKeys) === '[object Array]') payload.keys = optKeys;
      return this.api(payload).then(function (res) {
        if (res.role) self.readOnly = (res.role === 'ro');
        var entries = res.entries || {};
        /* 取得できた＝このpullで要求したキーはサーバの状態を確認できた（応答に無い＝不在と確認できた）。
         * applyPullEntries_ は entries しか受け取らないため、optKeys を知るこの場所で印を立てる。 */
        self.dataFresh = true;
        var applied = self.applyPullEntries_(entries);
        /* 反映まで済んでから印を立てる（保存失敗・破損のキーは除外＝手元に中身が無いまま
         * 「確認済み」になってサーバを空で上書きする経路を作らない）。 */
        self.markServerSeen_(optKeys, entries, applied.storeFailed.concat(applied.corrupt));
        var conflicts = applied.conflicts;
        var corrupt = applied.corrupt;
        var storeFailed = applied.storeFailed;
        self.saveMeta();
        self.meta.lastSync = Date.now();
        if (storeFailed.length) {
          self.storeError = true;
          self.updateStatus('storeerror',
            '端末への保存に失敗しました（保存容量の上限の可能性）。サーバ版の取り込みを保留しています（' + storeFailed.join(', ') + '）。' + BACKUP_HINT_ + 'で保全してください。');
        } else if (corrupt.length) {
          self.updateStatus('offline',
            'サーバ側に破損データがありました（' + corrupt.join(', ') + '）。ローカルを保持し、修復のため再送します。');
        } else {
          self.clearRetry();   /* 取得成功＝復帰：バックオフをリセット */
          self.updateStatus();
        }
        for (var ci = 0; ci < conflicts.length; ci++) {
          self.autoResolveConflict(conflicts[ci], (entries[conflicts[ci]] && entries[conflicts[ci]].rev) || 0, entries[conflicts[ci]] && entries[conflicts[ci]].data);
        }
        /* 未送信があれば送る（破損サーバの修復再送を含む） */
        if (self.queue.size() > 0) self.pushQueued();
        return 'ok';
      }).catch(function (err) {
        var msg = String(err && err.message ? err.message : err);
        /* 取得できなかった＝serverSeen は一切立てない（この後の自動書き込みを止める根拠）。
         * 要求したキーは「今この瞬間は確認できていない」＝全量pull済みでも未確認へ戻す。 */
        self.dataFresh = false;
        if (Object.prototype.toString.call(optKeys) === '[object Array]') {
          if (!self._serverUnseen) self._serverUnseen = {};
          for (var ui = 0; ui < optKeys.length; ui++) self._serverUnseen[String(optKeys[ui])] = true;
        }
        /* 接続先URLが死んでいる(unknown action / 確定した404)ときは ws_settings の稼働URLへ
         * 自動切替して1回だけ再試行。判定は push 側と同じ endpointLooksDead_ に寄せる
         * （2箇所で条件がずれないように）。404は確認pingを通るまで切り替えない。 */
        if ((classifyPushError_(msg) === 'unsupported' || isWrongEndpointErr_(msg)) && !self._healing) {
          self._healing = true;
          return self.endpointLooksDead_(msg).then(function (isDead) {
            if (!isDead) {   /* 一過性の404＝接続先はそのまま。再試行で復帰する */
              self._healing = false;
              self.updateStatus('offline', self.friendlyNetErr_(msg));
              self.scheduleRetry();
              return 'offline';
            }
            return self.healStaleTarget().then(function (healed) {
              self._healing = false;
              /* 同じ要求をそのまま出し直す（keyed だった取得を keyless 全量へ広げない。
               * 全量pull は共有フォルダの他アプリのファイルまで返す＝容量逼迫の原因。無指定なら従来どおり無指定） */
              if (healed) return self.pullAll(optKeys);
              /* 切替先も無い＝この端末の接続先が古いまま。原因も直し方も現場に伝える
                 （'HTTP 404' とだけ出しても何をすればよいか分からない）。 */
              self.updateStatus('offline', endpointFailMsg_(msg));
              self.scheduleRetry();
              return 'offline';
            });
          });
        }
        self.updateStatus('offline', self.friendlyNetErr_(msg));
        self.scheduleRetry();   /* 一過性失敗(コールドスタートタイムアウト等)から自動復帰 */
        return 'offline';
      });
    },

    /* 競合解決は autoResolveConflict が正（モーダルなしの自動解決）。 */

    /* サーバ版を採用。server.dataがnull（push競合でデータ未取得）の場合は、
     * 先に単一キーpullで実データを取得してから書き込む。取得失敗時は
     * localStorageを書き換えず・revも進めず競合を保留（=データを失わない）。 */
    adoptServer: function (c, done) {
      var self = this;
      function writeReal(data, rev) {
        var localVal = lsGet(PREFIX + c.key);
        if (!mayApplyServer(c.key, data, localVal)) {
          /* 破損/null、または保護キーを空で上書きになる: 何も壊さず保留し、
           * ローカルに有効データがあれば修復のため再送 */
          /* 修復再送は編集モードのみ（閲覧端末からの再送経路を作らない・applyPullEntries_ と同方針） */
          if (localVal !== null && localVal !== undefined && !isEmptyish(localVal) && !self.readOnly && self.editMode) {
            /* 修復のため再送（実データはpush時にlsGetでlive取得） */
            self.queue.enqueue(c.key, (typeof rev === 'number') ? rev : (c.server ? c.server.rev : 0), Date.now(),
              self.lease ? self.lease.epoch : undefined);
            self.saveMeta();
            self.schedulePush();
          }
          self.updateStatus('offline', 'サーバ版が空/破損のため競合を保留し、ローカルを保持しました（修復のため再送します）');
          done();
          return;
        }
        if (!lsSet(PREFIX + c.key, data)) {
          /* 端末への書き込み失敗: rev/dirty/queueは据え置き（次回pullで再判定＝安全側）。
           * revだけ進めると旧データでの正当上書き（lost-update）経路になる */
          self.storeError = true;
          self.updateStatus('storeerror',
            '端末への保存に失敗しました（保存容量の上限の可能性）。サーバ版の取り込みを保留しました。' + BACKUP_HINT_ + 'で保全してください。');
          done();
          return;
        }
        self.meta.revs[c.key] = rev;
        delete self.meta.dirty[c.key];
        self.queue.take(c.key);
        self.saveMeta();
        self.updateStatus();
        done();
      }
      if (c.server && c.server.data !== null && c.server.data !== undefined) {
        writeReal(c.server.data, c.server.rev); /* pull由来: 実データを保有済み */
        return;
      }
      /* push競合由来: 実データを取りに行く */
      this.api({ action: 'pull', keys: [c.key] }).then(function (res) {
        var entry = res.entries && res.entries[c.key];
        if (entry) writeReal(entry.data, entry.rev);
        else writeReal(null, 0);
      }).catch(function () { writeReal(null, 0); });
    },

    /* 競合の自動解決（モーダルなし）。
     * ローカルに有効データがある＝編集中なのでローカルを優先し、baseRevをサーバ版に合わせて再送。
     * ローカルが空ならサーバ版を採用。多端末同時編集での無限再試行は上限で打ち切る。 */
    autoResolveConflict: function (key, serverRev, serverData) {
      var self = this;
      if (!this._conflictRetries) this._conflictRetries = {};
      var localVal = lsGet(PREFIX + key);
      if (localVal !== null && localVal !== undefined && !isEmptyish(localVal)) {
        var n = (this._conflictRetries[key] || 0) + 1;
        this._conflictRetries[key] = n;
        if (n > 4) {
          /* 収束しない（他端末が連続更新中など）: 打ち切ってキュー保持。次の同期で再試行。
           * 鮮度ガードもこの上限の内側に置く＝adoptServer 不成立(保護キーの空拒否等)で
           * 再push→再競合→再staleを繰り返す経路も4回で終端する（無限alertループ防止）。 */
          this.updateStatus('dirty', '同期の調整中です（自動で再試行します）');
          return;
        }
        var qItem = this.queue.items[key];
        /* 退避は鮮度に関係なく毎回行う（2026-08-08 監査S1）。この後のローカル優先の再送は
         * 他端末がサーバへ入れた編集をサーバ上から置き換えるため、上書き前の手元コピーが
         * 復旧の材料になる。退避の成否は主経路を止めない（失敗しても従来どおり進む）。 */
        var rescued = this.rescueLocal_(key, localVal, qItem ? qItem.baseRev : 0);
        /* 解決方針（2026-07-23 鮮度ガード → 2026-08-17 リース連続保持を追加）:
         * ローカル全面優先は「編集モード ∧ リース有効 ∧ 未送信の世代=現在の世代 ∧ 鮮度内」の時だけ。
         * それ以外は 退避→サーバ版採用→告知の順（失効端末・閲覧端末の古い全量で巻き戻さない）。
         * 判定は editlock.js の純関数に集約。未読込の環境では従来の鮮度ガードのみへ倒す（挙動不変）。
         * 退避が失敗したらローカル優先の従来経路へ倒す（データを消さない）。
         * 回数リセットはしない（退避経路も上記の上限で終端させる）。 */
        var elNow = Date.now();
        /* サーバがリース未対応（lockCapable!==true）の間は判定を従来の鮮度ガードだけに保つ
         * ＝計画の互換マトリクス「新クライアント×旧サーバ＝同期は不変」を厳守する
         * （リースが存在しない環境で epoch 不一致を理由に退避へ倒すと、従来動作を変えてしまう）。 */
        var el = (this.lockCapable === true) ? EL_() : null;
        var policy = el ? el.conflictDecision({
          editMode: this.editMode,
          leaseValid: el.isLeaseValid(this.lease, elNow),
          queuedEpoch: qItem ? qItem.epoch : undefined,
          currentEpoch: this.lease ? this.lease.epoch : undefined,
          queuedAt: qItem ? qItem.queuedAt : 0,
          now: elNow
        }) : (SC.conflictPolicy(qItem ? qItem.queuedAt : 0, elNow) === 'server-wins-stale' ? 'server-wins-rescue' : 'local-wins');
        if (policy === 'server-wins-rescue' && rescued) {
          this.adoptServer({ key: key, server: { rev: serverRev, data: (serverData !== undefined ? serverData : null) } }, function () {
            if (self.onResolved) { try { self.onResolved(); } catch (e) {} }
          });
          /* 文言は「完了報告」でなく「実行宣言」: adoptServer は非同期で失敗もありうるため「採用しました」とは言わない。
           * 事由は鮮度だけでなくリース失効・世代不連続も含むため一般化した言い方にする。 */
          var staleMsg = '他の端末の版が新しいため、サーバの最新版に合わせます（元の編集は端末内に退避済み）: ' + key;
          this.updateStatus('conflict', staleMsg);   /* ステータス表示は毎回でよい */
          /* alert はキーごとセッション1回だけ（1.5秒間隔での連続ポップアップを防ぐ） */
          if (!this._staleAlerted) this._staleAlerted = {};
          if (!this._staleAlerted[key]) {
            suAlert_('⚠ ' + staleMsg + '\n最新の内容を確認し、必要な編集はやり直してください。');
            this._staleAlerted[key] = true;
          }
          return;
        }
        /* 再送で置き換えられる側（サーバ版）も退避する（2026-08-08 監査S1）。pull競合経路では
         * serverData が引数で手元にあるので、:server 名前空間の退避キーへ写してから進む。
         * push競合経路は serverData を持たない（null）ため対象外＝追加取得はしない
         * （プロトコル不変・退避失敗は主経路を止めない）。 */
        if (serverData !== undefined && serverData !== null && !isEmptyish(serverData)) {
          this.rescueLocal_(key + ':server', serverData, serverRev);
        }
        /* ローカル優先: サーバの最新revを基準に再送（次のpushで上書き成功）。
         * SyncQueue.enqueueは既存キーのbaseRevを据え置くため、baseRevを直接更新する（重要）。 */
        this.meta.revs[key] = serverRev;
        if (this.queue.items[key]) {
          this.queue.items[key].baseRev = serverRev;   /* 実データはpush時にlive取得 */
        } else {
          this.queue.enqueue(key, serverRev, Date.now(), this.lease ? this.lease.epoch : undefined);
        }
        this.saveMeta();
        this.schedulePush();
      } else {
        /* ローカルが空: サーバ版を採用（空で上書きしない） */
        this._conflictRetries[key] = 0;
        this.adoptServer({ key: key, server: { rev: serverRev, data: null, needsPull: true } }, function () {
          if (self.onResolved) { try { self.onResolved(); } catch (e) {} }
        });
      }
    },

    /* まだ送っていない変更の件数（2026-10-19・月を移る時の送信とページを閉じる時の確認に使う）。
     * 同期が未設定なら 0（送る先が無い＝確認を出しても解消しない）。端末の内容が読めないキー（_corruptKeys）は数えない
     * （送信でも飛ばされ、確認を出し続けるだけになる・レビュー指摘）。
     * sendableOnly … データ保護・保存先の拒否で止めたキー（_guardBlocked）も除く＝今送って意味のあるものだけ。
     *   閉じる時の確認では除かない（止めたキーの内容はこの端末にしか無いため、知らせるのが妥当）。 */
    unsentCount: function (sendableOnly) {
      var cfg = this.getSyncConfig ? this.getSyncConfig() : null;
      if (!cfg || !cfg.url) return 0;
      var qk = this.queue.keys(), n = 0, i;
      for (i = 0; i < qk.length; i++) {
        if (this._corruptKeys && this._corruptKeys[qk[i]]) continue;
        if (sendableOnly && this._guardBlocked && this._guardBlocked[qk[i]]) continue;
        n++;
      }
      return n;
    },

    schedulePush: function () {
      var self = this;
      if (this.pushTimer) clearTimeout(this.pushTimer);
      this.pushTimer = setTimeout(function () { self.pushQueued(); }, 1500);
    },

    pushQueued: function () {
      var self = this;
      var cfg = this.getSyncConfig();
      if (!cfg || !cfg.url) return Promise.resolve('nosync');
      if (this.readOnly) { this.updateStatus(); return Promise.resolve('readonly'); }
      /* 閲覧モードは一切送信しない（未送信が残っていてもサーバへ触れない＝アップロード完全ゼロ）。
       * これはサーバの対応状況に関係なく普遍（旧サーバ相手でも閲覧端末は送らない）。 */
      if (!this.editMode) { this.updateStatus(); return Promise.resolve('viewonly'); }
      /* リースがローカル時計で失効している: 送らずサーバへ検証に行く（結果に応じて続行 or 閲覧へ降格）。
       * 失効中の送信は、他端末が引き継いだ後のサーバへ古い全量をぶつける経路になる。
       * サーバ未対応（lockCapable!==true）ではリース自体が存在しないため検査せず従来どおり送る（新×旧の同期不変）。 */
      /* _leaseVerified＝直前の検証でサーバが「有効」と答えた印。端末の時計がサーバより進んでいると
       * ローカル判定では常に失効に見え、検証→送信→検証…の無限ループになる。サーバの答えを1回だけ
       * 信じて送信へ進める（消費したら元に戻す＝失効の検知そのものは失わない）。 */
      if (this.lockCapable === true && !this._leaseVerified && !leaseValid_(this.lease, Date.now())) {
        /* 検証で延長・取り直しができたら、そのまま送信を続ける（空きリースなら送れるはずの
         * 未送信を、確認のためだけに次の操作まで留め置かない）。 */
        this.verifyLease().then(function (r) {
          if (r === 'ok' || r === 'reacquired') self.pushQueued();
        });
        return Promise.resolve('leasecheck');
      }
      this._leaseVerified = false;
      if (this._pushInFlight) return Promise.resolve('busy'); /* 再入ガード: 並行pushによる冗長通信/競合ノイズを防ぐ */
      var keys = this.queue.keys();
      if (keys.length === 0) { this.updateStatus(); return Promise.resolve('empty'); }
      this._pushInFlight = true;
      this.updateStatus('syncing', '送信中…');

      var chain = Promise.resolve();
      keys.forEach(function (key) {
        chain = chain.then(function () {
          var item = self.queue.items[key];
          if (!item) return null;
          /* 他アプリのキーは送らない（2026-09-23）。旧版の全量pull・古いバックアップの取込で積まれた残骸が
           * 共有フォルダの他アプリのファイル（ワースケの日次ファイル等）を上書きしないよう、キューから外すだけ。 */
          if (!isShiftKey(key)) { self.queue.take(key); return null; }
          /* サーバのデータ保護で拒否されたキーは送らない（1.5秒ごとの再送ループを作らない）。
           * 人が実際に編集した時（auto でない set）だけブロックが解ける。 */
          if (self._guardBlocked && self._guardBlocked[key]) return null;
          /* データ本体はキューに持たず、送信直前に localStorage から最新を取得（_meta二重保存の解消） */
          var liveData = lsGet(PREFIX + key);
          if (liveData === null || liveData === undefined) {
            /* 「キー不在」と「存在するが復号不能(破損)」を区別する。
             * 不在＝送るものが無いのでtake。破損＝黙って捨てず保持し警告（後でエクスポート/修復可能に）。
             * 破損キーは送れないため _corruptKeys に記録し、後の再武装(schedulePush)対象から除外＝
             * 破損キー単独での無限再送ループ(1.5s毎)を防ぐ。 */
            if (!self._corruptKeys) self._corruptKeys = {};
            if (localStorage.getItem(PREFIX + key) === null) { self.queue.take(key); delete self._corruptKeys[key]; }
            else { self._corruptKeys[key] = true; try { console.warn('同期スキップ: ローカルデータを読めません（破損の可能性）:', key); } catch (e) {} }
            return null;
          }
          var payload = self.buildPushPayload_(key, item, liveData);
          return self.api(payload)
            .then(function (res) {
              if (res && res.readOnly) { self.readOnly = true; throw new Error('__READONLY__'); }
              var r = SC.applyPushResult(res);
              if (r.status === 'pushed') {
                self.queue.take(key);
                self.meta.revs[key] = r.rev;
                delete self.meta.dirty[key];
                if (self._conflictRetries) self._conflictRetries[key] = 0;
                self._accountRejected = null;   /* 送れた＝このアカウントで保存できる（役割が戻った） */
                /* 送信できた＝保留していた競合は解消済み（移行バナーに残骸を残さない） */
                if (self.heldConflicts) delete self.heldConflicts[key];
                self.saveMeta();
              } else if (r.status === 'conflict') {
                /* モーダルを出さず自動解決（編集中のローカルを優先・空なら取得）。
                 * 多端末同時編集時の無限ループ防止に再試行回数を上限管理。 */
                self.autoResolveConflict(key, r.serverRev, null);
              }
            })
            .catch(function (err) {
              /* サーバのデータ保護による拒否だけをキー単位で受け止める。
               * それ以外は必ず投げ直す＝既存の外側 catch（編集権喪失・旧サーバ切替・再試行）を変えない。 */
              var m2 = String(err && err.message ? err.message : err);
              if (m2 === '__READONLY__') throw err;
              var k2 = classifyPushError_(m2);
              /* 保存先がこのキーを受け付けない（badkey）: このキーだけ止めて、後ろのキーは同じ回に送る。
               * forbidden（アカウント単位）はここでは受けず、外側の catch でその回の送信ごと止める。 */
              if (k2 === 'rejected') return self.handleKeyReject_(key, m2);
              if (k2 !== 'guard') throw err;
              return self.handleGuardReject_(key, m2, err && err.detail ? err.detail : null);
            });
        });
      });
      return chain.then(function () {
        self._pushInFlight = false;
        self.meta.lastSync = Date.now();
        self.saveMeta();
        self.clearRetry();   /* 送信成功＝復帰：バックオフをリセット */
        self.updateStatus();
        /* 送信中に届いた新規編集を取りこぼさず後追い送信。ただし「送信可能(=破損でない)」キーが
         * 残っている時だけ再武装＝破損キー単独での無限ループ(1.5s毎の再送/バッジ点滅)を防ぐ。 */
        var qk = self.queue.keys(), hasSendable = false;
        for (var qi = 0; qi < qk.length; qi++) {
          if (self._corruptKeys && self._corruptKeys[qk[qi]]) continue;
          if (self._guardBlocked && self._guardBlocked[qk[qi]]) continue;
          hasSendable = true; break;
        }
        if (hasSendable) self.schedulePush();
        return 'ok';
      }).catch(function (err) {
        self._pushInFlight = false;   /* 先にフラグ解除＝heal後の再送(self.pushQueued)が再入できるように */
        if (err && err.message === '__READONLY__') {
          self.updateStatus('readonly', '閲覧専用の合言葉のため、この端末の編集はサーバへ送信されません');
          return 'readonly';
        }
        var msg = String(err && err.message ? err.message : err);
        var kind = classifyPushError_(msg);
        /* 編集権を失った（他端末が保持・強制引き継ぎ・厳格モードで券なし）: これを通信失敗として
         * 再試行に流すと同じ古い全量を送り続ける。退避→サーバ版採用→閲覧へ降格へ回す。 */
        if (kind === 'lost') { self.handleLockLost(); return 'locklost'; }
        /* この端末のアカウント（役割）では保存できない: 送り直しを予約しない（待っても戻らない）。
         * キューと端末の内容はそのまま残す（閲覧専用トークンの扱いと同型）。 */
        if (kind === 'account') return self.handleAccountReject_(msg);
        /* 接続先URLが死んでいる(unknown action / 確定した404)ときは ws_settings の稼働URLへ
         * 自動切替して1回だけ再送。404は確認pingを通るまで切り替えない（pull側と同条件）。 */
        if ((kind === 'unsupported' || isWrongEndpointErr_(msg)) && !self._healing) {
          self._healing = true;
          return self.endpointLooksDead_(msg).then(function (isDead) {
            if (!isDead) {   /* 一過性の404＝未送信は保持したまま再試行で復帰する */
              self._healing = false;
              self.updateStatus('offline', self.friendlyNetErr_(msg));
              self.scheduleRetry();
              return 'offline';
            }
            return self.healStaleTarget().then(function (healed) {
              self._healing = false;
              if (healed) return self.pushQueued();
              self.updateStatus('offline', endpointFailMsg_(msg));
              self.scheduleRetry();
              return 'offline';
            });
          });
        }
        self.updateStatus('offline', self.friendlyNetErr_(msg));
        self.scheduleRetry();
        return 'offline';
      });
    },

    /* ---- 編集リース（サーバ発行の単一編集権・2026-08-17） ----
     * どのメソッドも専用の catch を持ち healStaleTarget を発火させない
     * （旧サーバの unknown action で接続先を勝手に切り替えるのを防ぐ）。
     * 応答は editlock.js の normalizeLease で防御的に正規化し、不正なら「リース無し」として扱う。 */

    /* サーバがリースに対応しているかの能力検出（lockStatus を1回）。
     * 返り値: 保持者情報 {name, expiresAt} または null。判定結果は Store.lockCapable。 */
    probeLockSupport: function () {
      var self = this;
      var cfg = this.getSyncConfig();
      if (!cfg || !cfg.url) return Promise.resolve(null);
      return this.api({ action: 'lockStatus' }).then(function (res) {
        self.lockCapable = true;
        var lock = (res && res.lock && typeof res.lock === 'object') ? res.lock : null;
        if (!lock) return null;
        return {
          name: (typeof lock.name === 'string') ? lock.name : '',
          expiresAt: (typeof lock.expiresAt === 'number') ? lock.expiresAt : 0
        };
      }).catch(function (err) {
        var msg = String(err && err.message ? err.message : err);
        /* 旧サーバ＝機能保留（従来動作のまま）。通信失敗・一時的な404は据え置き（null）＝次の機会に再判定。 */
        if (lockUnsupported_(msg)) self.lockCapable = false;
        return null;
      });
    },

    /* 編集権の取得。takeover=true は他端末保持中の強制引き継ぎ（サーバが epoch+1 で発行）。
     * tabId は呼び出し側（app）が渡す＝store は DOM/sessionStorage に触らない。
     * 返り値: {ok:true, lease} / {ok:false, error:'lockheld'|'badresponse'|通信エラー文} */
    acquireLease: function (name, takeover, tabId) {
      var self = this;
      var payload = { action: 'lockAcquire', deviceId: this.ensureDeviceId(),
                      name: String(name === null || name === undefined ? '' : name) };
      if (takeover) payload.takeover = true;
      return this.api(payload).then(function (res) {
        var el = EL_();
        var lease = el ? el.normalizeLease(res && res.lease) : null;
        if (!lease) return { ok: false, error: 'badresponse' };
        if (typeof tabId === 'string' && tabId) lease.tabId = tabId;
        self.lease = lease;
        self.lockCapable = true;
        self.setLocal('editLease', lease);
        return { ok: true, lease: lease };
      }).catch(function (err) {
        var msg = String(err && err.message ? err.message : err);
        if (lockUnsupported_(msg)) self.lockCapable = false;   /* 404 では落とさない（lockUnsupported_ 参照） */
        return { ok: false, error: msg };
      });
    },

    /* 編集権の期限延長（ハートビート）。応答が {lease:{…}} でも {expiresAt} だけでも受ける。 */
    renewLease: function () {
      var self = this;
      if (!this.lease || !this.lease.token) return Promise.resolve({ ok: false, error: 'nolease' });
      var cur = this.lease;
      /* 券は必ず editToken で送る。api() が payload.token に認証トークンを入れるため、
       * token フィールドに載せると認証トークンで上書きされ券が届かない（2026-08-17 契約確定）。 */
      return this.api({ action: 'lockRenew', deviceId: this.ensureDeviceId(), editToken: cur.token }).then(function (res) {
        var el = EL_();
        var lease = el ? el.normalizeLease(res && res.lease) : null;
        if (!lease && el) {
          /* サーバの延長応答は {ok, lease:{expiresAt}} で token/epoch を含まない（不変なので省かれる）。
           * 期限だけを受けて現行の券・世代を維持する（上位 {ok, expiresAt} 形も受ける）。 */
          var exp = (res && res.lease && typeof res.lease.expiresAt === 'number') ? res.lease.expiresAt
                  : ((res && typeof res.expiresAt === 'number') ? res.expiresAt : null);
          if (exp !== null) lease = el.normalizeLease({ token: cur.token, epoch: cur.epoch, expiresAt: exp });
        }
        if (!lease) return { ok: false, error: 'badresponse' };   /* 形式不明＝現行リースを据え置き（何も壊さない） */
        if (cur.tabId) lease.tabId = cur.tabId;
        self.lease = lease;
        self.setLocal('editLease', lease);
        return { ok: true, lease: lease };
      }).catch(function (err) {
        var msg = String(err && err.message ? err.message : err);
        if (lockUnsupported_(msg)) self.lockCapable = false;   /* 404 では落とさない（lockUnsupported_ 参照） */
        return { ok: false, error: msg };
      });
    },

    /* 編集権の返却（編集モードOFF）。成功でリースと編集モードを解除する。 */
    releaseLease: function () {
      var self = this;
      var cur = this.lease;
      if (!cur || !cur.token) { this.clearLease_(); this.updateStatus(); return Promise.resolve({ ok: true }); }
      return this.api({ action: 'lockRelease', deviceId: this.ensureDeviceId(), editToken: cur.token }).then(function () {
        self.clearLease_();
        self.updateStatus();
        return { ok: true };
      }).catch(function (err) {
        /* 返却できなかった: リースは保持したまま（勝手に編集モードを落とすと未送信の送信先を失う）。
         * TTL30分で自動失効するため他端末が引き継げなくなることはない。 */
        return { ok: false, error: String(err && err.message ? err.message : err) };
      });
    },

    /* リースと編集モードの解除（業務データには触れない）。 */
    clearLease_: function () {
      this.lease = null;
      this.editMode = false;
      this.setLocal('editLease', null);
    },

    /* 送信前・タブ復帰時の検証。
     * 'ok'=延長できた／'reacquired'=失効していたが同じ端末で取り直した（編集継続）／
     * 'lost'=他端末が保持していた（退避して降格）／'network'=通信できない（編集モード維持）。
     *
     * サーバは「他端末が保持中」も「失効・空き」も同じ locklost を返す（保持者名は例外化で失われる）。
     * これを一律に喪失として扱うと、昼休憩やスリープで30分放置しただけの端末が、誰とも競合していないのに
     * 未送信を全部退避して閲覧へ降格してしまう。凍結仕様の遷移マトリクスどおり、まず同じ端末での
     * 取り直しを1回試し、他端末が持っていた時（lockheld）だけ降格する。
     * 取り直すと epoch が進むため、旧世代の未送信は競合時に自動退避される＝巻き戻り防止は既存機構が担保。 */
    verifyLease: function () {
      var self = this;
      return this.renewLease().then(function (r) {
        if (r && r.ok) { self._leaseVerified = true; return 'ok'; }
        var err = r ? r.error : '';
        if (err === 'nolease') return 'nolease';
        if (lockUnsupported_(err)) return 'unsupported';   /* 旧サーバ＝機能保留（編集モード維持） */
        /* 一時的な HTTP 404 は 'network'（編集モード維持・次の延長で再試行）。未対応とは数えない */
        if (classifyPushError_(err) !== 'lost') return 'network';
        var rec = self.lease || {};
        var oldEpoch = (typeof rec.epoch === 'number') ? rec.epoch : null;
        return self.acquireLease(self.getLocal('deviceName', ''), false, rec.tabId).then(function (a) {
          if (a && a.ok) {
            /* epoch はサーバで acquire ごとに +1・解放後も保持される単調カウンタ。
             * 差が1なら「自分が取り直しただけ」、1を超えるなら【不在の間に別の端末が取得していた】
             * ＝この端末の表示は古い可能性がある。編集を続ける前に最新を取り込む（鮮度確認）。
             * 判定できない時も取り込む＝安全側（1往復増えるだけ）。 */
            var ne = (a.lease && typeof a.lease.epoch === 'number') ? a.lease.epoch : null;
            self.lastReacquireGap = (oldEpoch === null || ne === null) ? 999 : (ne - oldEpoch);
            self._leaseVerified = true;
            if (self.onLeaseReacquired) {
              try {
                var pr = self.onLeaseReacquired(self.lastReacquireGap);
                if (pr && pr.then) return pr.then(function () { return 'reacquired'; },
                                                  function () { return 'reacquired'; });
              } catch (eR) {}
            }
            return 'reacquired';
          }
          if (String(a && a.error) === 'lockheld') { self.handleLockLost(); return 'lost'; }
          /* 取り直しにも失敗（通信不能・応答不正）: 何も壊さず編集モードを維持する */
          return 'network';
        });
      });
    },

    /* サーバのデータ保護（一括消失・出荷時リセット・古いバックアップ復元）で拒否された時の受け止め。
     * 手順: ①そのキーを再送対象から外す ②手元の内容を退避 ③退避できた時だけサーバ版を取り込む
     * ④利用者へ日本語で伝える。退避に失敗したら何も採用しない（復旧材料が無い状態で手元を消さない）。
     * handleLockLost は流用しない（あれはキュー全キーを巻き戻す＝拒否された1キー以外の未送信まで失う）。 */
    handleGuardReject_: function (key, err, detail) {
      var self = this;
      if (!this._guardBlocked) this._guardBlocked = {};
      if (!this._guardRejects) this._guardRejects = {};
      if (!this._forceTried) this._forceTried = {};
      this._guardBlocked[key] = true;               /* 即ブロック＝1.5秒ごとの再送ループに入らせない */
      var n = (this._guardRejects[key] || 0) + 1;
      this._guardRejects[key] = n;
      /* 件数ガード（勤務表の一括減少・名簿の大幅減）は、正当な業務でも発火する
       * ＝自動作成の取り消し／編集用の確定／バックアップの取り込み。黙って巻き戻すと
       * 利用者は同じ操作を繰り返すだけで前へ進めない（サーバ側の唯一の迂回路が使われない）。
       * 件数を示して本人に選ばせ、承認された時だけ 1 回だけ force で通す。
       * 既定値の投入・端末バックアップからの復元には出さない＝機械が作った書き込みなので
       * 「はい」1回で症状（工場出荷リセット・古い名簿での置換）が再発する。 */
      if (GUARD_FORCEABLE[String(err)] && !this._forceTried[key] && this.onGuardConfirm) {
        this._forceTried[key] = true;
        var ask = null;
        try { ask = this.onGuardConfirm(key, String(err), detail || null); } catch (eC) { ask = null; }
        if (ask && ask.then) {
          return ask.then(function (yes) {
            if (!yes) return self.finishGuardReject_(key, err, n);
            return self.forcePush_(key).then(function (done) {
              return done ? 'forced' : self.finishGuardReject_(key, err, n);
            });
          }, function () { return self.finishGuardReject_(key, err, n); });
        }
      }
      return this.finishGuardReject_(key, err, n);
    },

    /* 保存先がそのキーを受け付けない時（badkey＝キーの形が合わない）の受け止め。
     * 待っても直らないので、データ保護の拒否と同じくキー単位で送信を止める（_guardBlocked を共用＝
     * 鎖でスキップ・自動の再武装から除外・人が編集した set() と remove() で解除・起動し直すと送り直す）。
     * データ保護の拒否と違い、退避もサーバ版の取り込みもしない＝キューと端末の内容はそのまま残す。 */
    handleKeyReject_: function (key, err) {
      if (!this._guardBlocked) this._guardBlocked = {};
      if (!this._rejectKind) this._rejectKind = {};
      this._guardBlocked[key] = true;
      this._rejectKind[key] = String(err);
      try { console.warn('同期スキップ: 保存先がこのキーを受け付けません（' + String(err) + '）:', key); } catch (eW) {}
      this.updateStatus('dirty', this.rejectDetail_());
      if (this.onKeyReject) { try { this.onKeyReject(key, String(err)); } catch (eK) {} }
      return 'rejected';
    },
    /* この端末のアカウント（役割）では保存できない時（forbidden）の受け止め。保存先は役割が書けない側なら
     * キーを見ずに全部断るので、キー単位では止めずにその回の送信を止める。送り直しは予約しない
     * （予約済みの送り直しも解く）。次に送るのは、本人の保存・編集・編集モードON後の復帰など人の操作が
     * きっかけの送信だけ。キューと端末の内容はそのまま残す。知らせは、送れるようになるまでに1回だけ。 */
    handleAccountReject_: function (err) {
      var first = !this._accountRejected;
      this._accountRejected = String(err);
      this.clearRetry();
      if (first) { try { console.warn('同期停止: この端末のアカウントでは保存できません（' + String(err) + '）'); } catch (eW) {} }
      this.updateStatus('dirty', this.rejectDetail_());
      if (first && this.onAccountReject) { try { this.onAccountReject(String(err)); } catch (eA) {} }
      return 'forbidden';
    },
    /* 保存先がキーを受け付けずに止めているキーのうち、まだキューに残っているもの（データ保護で止めたキーは含めない）。 */
    rejectedQueuedKeys: function () {
      var ks = [], k;
      if (!this._rejectKind || !this.queue) return ks;
      for (k in this._rejectKind) {
        if (Object.prototype.hasOwnProperty.call(this._rejectKind, k) && this.queue.items[k] &&
            this._guardBlocked && this._guardBlocked[k]) ks.push(k);
      }
      return ks;
    },
    /* 「未送信あり」の札の詳細。保存の応答待ちの知らせ（_pushWaitNotice）が立っている間は、送信中にセルを直して
     * 札を作り直しても知らせの文を残す（代表者の決定 2026-11-01）。立っていなければ従来どおり rejectDetail_ のまま。 */
    pushWaitDetail_: function () {
      var rd = this.rejectDetail_();
      if (!this._pushWaitNotice) return rd;
      return rd ? (WRITE_WAIT_MSG + '／' + rd) : WRITE_WAIT_MSG;
    },
    /* 受け付けられずに止めている時の説明。無ければ空文字＝従来の表示のまま。 */
    rejectDetail_: function () {
      if (!this.queue) return '';
      var out = [];
      if (this._accountRejected && this.queue.size() > 0) {
        out.push('この端末のアカウントでは勤務表を保存できません（役割）。変更は端末に残しています。管理者に知らせてください');
      }
      var ks = this.rejectedQueuedKeys();
      if (ks.length) out.push('このキーは保存先が受け付けない形です（' + ks.join(', ') + '）。端末に残しています。管理者に知らせてください');
      return out.join('／');
    },

    /* push 1件分の payload を組む（通常送信と強制送信で同じ形にする）。 */
    buildPushPayload_: function (key, item, optLive) {
      var liveData = (optLive === undefined) ? lsGet(PREFIX + key) : optLive;
      var payload = { action: 'push', key: key, data: liveData, baseRev: item.baseRev };
      /* 編集券。サーバはリース有効中これが一致しない書き込みを拒否する（クライアント側の
       * チェックだけでは未リロード端末・失効レースを防げないため）。
       * 認証トークン(token)とは別フィールド。リースが無い運用（旧サーバ）では付けない
       * ＝undefined を混ぜず、旧サーバへのリクエスト内容を従来と同一に保つ。 */
      if (this.editMode && this.lease && this.lease.token) payload.editToken = this.lease.token;
      /* 由来の印。サーバは「無から作った既定値」「端末内の古いバックアップ」で
       * 現役データを潰す書き込みだけを拒否できる。旧サーバは未知フィールドとして無視する
       * （無い時はフィールドごと付けない＝旧サーバへのリクエストを従来と同一に保つ）。 */
      if (item.origin === 'defaults') payload.defaultsInit = true;
      else if (item.origin === 'backup') payload.restoreFromBackup = true;
      return payload;
    },

    /* 本人の承認を得た1回だけの強制送信。成功で true。
     * 失敗（通信不能・競合・別の拒否）は false を返すだけで再送も再帰もしない
     * ＝呼び出し側が従来の 退避→サーバ版採用 へ進む（無限ループを作らない）。 */
    forcePush_: function (key) {
      var self = this;
      var item = this.queue.items[key];
      if (!item) return Promise.resolve(false);
      var live = lsGet(PREFIX + key);
      if (live === null || live === undefined) return Promise.resolve(false);
      var payload = this.buildPushPayload_(key, item, live);
      payload.force = true;
      return this.api(payload).then(function (res) {
        var r = SC.applyPushResult(res);
        if (r.status !== 'pushed') return false;
        self.queue.take(key);
        self.meta.revs[key] = r.rev;
        delete self.meta.dirty[key];
        if (self.heldConflicts) delete self.heldConflicts[key];
        delete self._guardBlocked[key];
        self._guardRejects[key] = 0;
        self.saveMeta();
        self.updateStatus();
        if (self.onGuardForced) { try { self.onGuardForced(key); } catch (eF) {} }
        return true;
      }, function () { return false; });
    },

    /* 拒否をそのまま受け入れる時の後始末（退避→サーバ版の取り込み→通知）。 */
    finishGuardReject_: function (key, err, n) {
      var self = this;
      var item = this.queue.items[key];
      var lv = lsGet(PREFIX + key);
      if (lv !== null && lv !== undefined && !this.rescueLocal_(key, lv, item ? item.baseRev : 0)) {
        /* 退避できなかった: キューもローカルも触らずに中断する（何も失わない側へ倒す） */
        this.storeError = true;
        this.updateStatus('storeerror',
          'サーバ側のデータを守るため、この端末の変更は保留しました。端末内への退避に失敗したため、サーバの最新版の取り込みを中止しています（' + key + '）。' + BACKUP_HINT_ + 'で保全してください。');
        return Promise.resolve('rescuefail');
      }
      this.queue.take(key);
      delete this.meta.dirty[key];
      if (this.heldConflicts) delete this.heldConflicts[key];
      this.saveMeta();
      function notify_() {
        if (self.onServerGuard) { try { self.onServerGuard(key, err); } catch (eG) {} }
        if (self.onResolved) { try { self.onResolved(); } catch (eR) {} }
      }
      if (n > 4) {
        /* 取り直しを繰り返さない（既存 autoResolveConflict の4回上限と同型の終端） */
        this.updateStatus('conflict', 'サーバ側のデータを守るため、この端末の変更を保留しました（' + key + '）');
        notify_();
        return Promise.resolve('blocked');
      }
      return new Promise(function (resolve) {
        /* サーバ版を取り直して画面へ反映（保護判定・rev前進・キュー解消は adoptServer が担う） */
        self.adoptServer({ key: key, server: { rev: (self.meta.revs[key] || 0), data: null, needsPull: true } }, function () {
          self.saveMeta();
          self.updateStatus('conflict', 'サーバ側のデータを守るため、この端末の変更を保留しました（' + key + '）');
          notify_();
          resolve('guard');
        });
      });
    },

    /* 編集権の喪失（他端末が保持・強制引き継ぎ・厳格モードで券なし）。
     * 手順: ①入力遮断の通知 ②未送信キーの手元データを全部退避 ③1件でも退避に失敗したら中断
     * （採用もキュー解消もせず全データ温存＝復旧材料が無い状態でローカルを消さない）
     * ④全退避成功ならサーバ版を採用 ⑤キュー解消・閲覧へ降格 ⑥件数を通知。 */
    handleLockLost: function () {
      var self = this;
      if (this._lockLostInFlight) return Promise.resolve('busy');
      this._lockLostInFlight = true;
      if (this.onLockLostStart) { try { this.onLockLostStart(); } catch (eS) {} }
      var keys = this.queue.keys();
      var failed = [];
      var i, key, item, lv;
      for (i = 0; i < keys.length; i++) {
        key = keys[i];
        item = this.queue.items[key];
        lv = lsGet(PREFIX + key);
        if (lv === null || lv === undefined) continue;   /* 送るものが無い＝退避の対象外 */
        if (!this.rescueLocal_(key, lv, item ? item.baseRev : 0)) failed.push(key);
      }
      if (failed.length) {
        this._lockLostInFlight = false;
        this.storeError = true;
        this.updateStatus('storeerror',
          '他の端末が編集モードになりました。この端末の未送信の編集を端末内へ退避できなかったため、サーバ版の取り込みを中止しました（' + failed.join(', ') + '）。' + BACKUP_HINT_ + 'で保全してから画面を再読み込みしてください。');
        if (this.onLockLostFail) { try { this.onLockLostFail(failed); } catch (eF) {} }
        return Promise.resolve('rescuefail');
      }
      var chain = Promise.resolve();
      var adopted = 0;
      keys.forEach(function (k) {
        chain = chain.then(function () {
          return new Promise(function (resolve) {
            /* 実データはサーバから取り直す（needsPull）。保護判定・rev前進・キュー解消は adoptServer が担う。 */
            self.adoptServer({ key: k, server: { rev: self.meta.revs[k] || 0, data: null, needsPull: true } }, function () {
              adopted++;
              resolve();
            });
          });
        });
      });
      return chain.then(function () {
        /* 採用が保留になったキー（保護判定の空拒否等）もキューから外す＝失効した編集が
         * 後から再送される経路を残さない。手元の内容は上で退避済み。
         * 保留中の競合記録も落とす（未送信が無くなった後に移行バナーが残らないように）。 */
        for (var j = 0; j < keys.length; j++) {
          self.queue.take(keys[j]);
          if (self.heldConflicts) delete self.heldConflicts[keys[j]];
        }
        self.clearLease_();
        self.saveMeta();
        self.updateStatus();
        if (self.onLockLost) { try { self.onLockLost(adopted); } catch (eL) {} }
        self._lockLostInFlight = false;
        return 'ok';
      });
    },

    /* ---- 移行バナー（旧版で溜まった未送信の扱い） ---- */
    /* 閲覧中に解決を保留した競合キーの一覧。[{key, baseRev(=キューの基準rev), serverRev}] */
    getHeldConflicts: function () {
      var out = [];
      var h = this.heldConflicts || {};
      for (var key in h) {
        if (!Object.prototype.hasOwnProperty.call(h, key)) continue;
        var item = this.queue ? this.queue.items[key] : null;
        out.push({
          key: key,
          baseRev: item ? item.baseRev : 0,
          serverRev: h[key] ? h[key].serverRev : 0
        });
      }
      return out;
    },
    /* 「この端末の版で置き換える」（キー別・編集モードで本人が明示選択した時だけ）。
     * 手元の内容を現在のリース世代・時刻で積み直す＝以後の競合解決で正当にローカル優先になる
     * （旧キューのまま送ると世代不一致で必ず退避側へ倒れるため、ここで「今の編集」として宣言する）。
     * 置き換えられるサーバ版は competing 側の退避（autoResolveConflict）で保全される。 */
    resolveHeldKeep: function (key) {
      if (!this.editMode) return false;   /* 閲覧モードでは書かない（アップロード完全ゼロ） */
      var live = lsGet(PREFIX + key);
      if (live === null || live === undefined) return false;   /* 送るものが無い */
      this.queue.take(key);               /* 旧世代の登録を外してから積み直す（enqueue は既存キーを据え置くため） */
      var ok = this.set(key, live);
      if (this.heldConflicts) delete this.heldConflicts[key];
      return ok;
    },
    /* 「サーバ版を採用」（キー別）。退避→単一キー採用→保留記録とキューを解消。
     * 退避に失敗したら中断して温存（復旧材料が無い状態でローカルを消さない）。 */
    resolveHeldAdopt: function (key) {
      var self = this;
      var h = (this.heldConflicts && this.heldConflicts[key]) ? this.heldConflicts[key] : null;
      var item = this.queue ? this.queue.items[key] : null;
      var lv = lsGet(PREFIX + key);
      if (lv !== null && lv !== undefined && !isEmptyish(lv) &&
          !this.rescueLocal_(key, lv, item ? item.baseRev : 0)) {
        this.storeError = true;
        this.updateStatus('storeerror',
          'この端末の編集を退避できなかったため、サーバ版の取り込みを中止しました（' + key + '）。' + BACKUP_HINT_ + 'で保全してください。');
        return Promise.resolve({ ok: false, error: 'rescuefail' });
      }
      return new Promise(function (resolve) {
        self.adoptServer({ key: key, server: { rev: (h && h.serverRev) || 0, data: null, needsPull: true } }, function () {
          if (self.heldConflicts) delete self.heldConflicts[key];
          self.queue.take(key);
          self.saveMeta();
          self.updateStatus();
          if (self.onResolved) { try { self.onResolved(); } catch (eR) {} }
          resolve({ ok: true });
        });
      });
    },
    /* 「破棄して最新を取得」: 保留中の競合キーだけでなく未送信キュー全体を対象に、
     * 退避 → 未送信の解消（dirty も落とす） → サーバから取り直す。
     * 退避に失敗したキーは触らず温存（復旧材料が無い状態でローカルを消さない）。
     * 返り値: {adopted(取り直したキー数), kept(温存したキー)} */
    resolveHeldDiscard: function () {
      var self = this;
      var base = {}, list = this.getHeldConflicts(), i, k, lv;
      for (i = 0; i < list.length; i++) base[list[i].key] = list[i].baseRev;
      var qk = this.queue ? this.queue.keys() : [];
      for (i = 0; i < qk.length; i++) {
        if (!Object.prototype.hasOwnProperty.call(base, qk[i])) {
          base[qk[i]] = this.queue.items[qk[i]] ? this.queue.items[qk[i]].baseRev : 0;
        }
      }
      var kept = [], targets = [];
      for (k in base) {
        if (!Object.prototype.hasOwnProperty.call(base, k)) continue;
        lv = lsGet(PREFIX + k);
        if (lv !== null && lv !== undefined && !isEmptyish(lv) && !this.rescueLocal_(k, lv, base[k])) { kept.push(k); continue; }
        targets.push(k);
      }
      for (i = 0; i < targets.length; i++) {
        this.queue.take(targets[i]);
        /* dirty を落とすまでが「解消」。残すと次のプルで再び競合と判定され保留に戻る。 */
        if (this.meta && this.meta.dirty) delete this.meta.dirty[targets[i]];
        if (this.heldConflicts) delete this.heldConflicts[targets[i]];
      }
      this.saveMeta();
      this.updateStatus();
      if (kept.length) {
        this.storeError = true;
        this.updateStatus('storeerror',
          '未送信の編集を端末内へ退避できなかったため、一部のキーは取り直しを中止しました（' + kept.join(', ') + '）。' + BACKUP_HINT_ + 'で保全してください。');
      }
      if (!targets.length) return Promise.resolve({ adopted: 0, kept: kept });
      return this.pullAll(targets).then(function () {
        if (self.onResolved) { try { self.onResolved(); } catch (eR) {} }
        return { adopted: targets.length, kept: kept };
      });
    },

    /* ---- バックアップ ---- */
    exportAll: function () {
      var out = { exportedAt: new Date().toISOString(), app: 'shiftapp', version: 1, data: {} };
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        /* 他アプリのキー（旧版の全量pullが溜めた wsday_*・care_schedule_v2・months 等）は書き出さない（2026-09-23）。
         * 保存容量が満杯の時の案内は「控えのファイルに書き出すで保全」なので、残骸があると他アプリのデータ
         * 約11MBを抱えたファイルになる。書き出すのはシフトの同期キーだけ（_meta・_sync・local:* は従来どおり対象外。
         * _healLog など _ 始まりの端末記録もシフトの同期キーではないので、これ以降は書き出さない）。 */
        if (k && k.indexOf(PREFIX) === 0 && k !== META_KEY && k !== SYNC_KEY && k.indexOf(PREFIX + 'local:') !== 0 &&
            isShiftKey(k.slice(PREFIX.length))) {
          out.data[k.slice(PREFIX.length)] = lsGet(k);
        }
      }
      return out;
    },
    importAll: function (obj) {
      if (!obj || obj.app !== 'shiftapp' || !obj.data) throw new Error('バックアップ形式が不正です');
      var n = 0, staffReport = null, skipped = [];
      for (var key in obj.data) {
        /* 他アプリのキーは取り込まない（2026-09-23）。残骸入りの古いバックアップを戻しても、端末の容量を
         * 食わず・未送信にも積まない（積むと共有フォルダの他アプリのファイルを上書きしうる）。
         * 退避も件数(count)への計上もしない。飛ばしたキー名は戻り値 skipped（配列）で返す。 */
        if (!isShiftKey(key)) { skipped.push(String(key)); continue; }
        /* 勤務表(sched:*)は取込で全面置換されるため、上書き前に1世代退避する（取込ミスからの復旧材料）。
         * 退避キーは pruneConflictRescue が14日/3世代で掃除する。退避の成否は取込を止めない。 */
        if (String(key).indexOf('sched:') === 0) {
          var cur = lsGet(PREFIX + key);
          if (cur !== null && cur !== undefined && !isEmptyish(cur)) {
            lsSet(PREFIX + 'local:importRescue:' + key + ':' + Date.now(),
              { savedAt: Date.now(), baseRev: this.meta.revs[key] || 0, data: cur });
          }
        }
        if (key === 'staff' && SC && SC.mergeStaffPreserve) {
          /* 職員マスタは全体置換せず保護マージ＝古い名簿(empCode/退職/新規職員を持たない)を
           * 取り込んでも freeeコード消失・退職の先祖返り・職員消失を起こさない */
          var mg = SC.mergeStaffPreserve(this.get('staff', []), obj.data[key]);
          this.set(key, mg.staff);
          staffReport = mg.report;
        } else this.set(key, obj.data[key]);
        n++;
      }
      return { count: n, staffReport: staffReport, skipped: skipped };
    }
  };

  if (typeof window !== 'undefined') window.ShiftStore = Store;
  /* 純粋関数はテスト用にCommonJSでも公開（ブラウザ動作には影響しない） */
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { isProtectedKey: isProtectedKey, isEmptyish: isEmptyish,
                       schedHasData: schedHasData, mayApplyServer: mayApplyServer,
                       staffLooksDegraded: staffLooksDegraded,
                       syncTargetVerdict: syncTargetVerdict, syncTargetMessage: syncTargetMessage };
  }
})();
/* この部品が最後まで動いた印（次の部品と画面の確かめが見る） */
(window.ShiftAppParts = window.ShiftAppParts || {}).sync = 'ba50d5087f83';
