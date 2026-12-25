/* su-cutover-gate.js — 正本を切り替える前の確かめの表（2026-11-03 代表者の依頼）
 *
 * 写しの見比べ（shadow-check）の6つの「切り替える／本番にする」ボタン（入居者マスタ・入居申込・調整・訓練計画書・体重・職員マスタ・排泄ケア記録）の前に出す4項目を判定する。
 * 排泄ケア記録（hb）は 2026-11-13 に足した（代表者の指示・cross 6）。
 * 4項目が全部そろった時だけボタンを押せる。そろわない項目には理由を出す。最後に決めるのは今までどおりデータベース（各 *_set_mode）。
 *   1 写しと正本の差が0件の日が3日以上続いている（統合 0055 の shadow_diff_days。見比べた日だけを数える。
 *     今日まだ見比べていなければ昨日までで数え、今日の見比べで差があれば0日）
 *     差の記録（0055・0058）が受け付ける種類は DIFF_KINDS だけ。それ以外の種類は「確かめられません」で満たさない（甘くしない）。
 *     排泄ケア記録は統合 0086・0087 で差の記録が受け付けるようになった（2026-11-13 代表者の決定）。流れる前は行が無いので0日で満たさない
 *     貼り薬（patch）は統合 0185・0186 で差の記録が受け付けるようになった（2026-12-08 本人指示）。切り替えのボタンは無い（読むスイッチ patch_read は
 *     2026-10-30 に入っている）ので表には出さず、写しの見比べの「貼り薬の写し」に差0の連続日数を出すだけ（patchDiffs・streak）
 *   2 ログインしていない端末が0台（統合 0048 の device_seen_summary。この7日に開いた端末。数が分からない時は満たさない扱い＝代表者の決定 2026-11-03。
 *     この7日に1台も届いていない時も「分からない」（送るのが止まっても古い行は90日残り、7日の数が全部0になるため・反証レビュー指摘2）。
 *     排泄ケア記録は、同じ答えの hb の欄（統合 0062・排泄ケア記録を開いた端末）で数える。欄が無い時も「分からない」
 *   3 毎晩の業務の流れの通し試験（.github/workflows/flow-check.yml）の最後の回が合格で、26時間以内（公開リポジトリなので GitHub から読むだけ）
 *   4 今日（日本時間）すでに別の正本を切り替えていない（1日1つまで。操作の記録 audit_log の「本番にした」記録で数える＝entity が *_mode で値に live、
 *     または kv_families で項目に mode:live（週間計画・ワークスケジュール・勤務表）。後から足した正本（家族構成図など）も *_mode なら数える。
 *     写しの期間に戻した記録は数えない。同じ正本の切り替え直しは数えない。今日本番にしてから戻した日も数える）
 * ★純関数だけ（時計・画面・通信を使わない）。読んで渡すのは shadow-check.js の loadGate。試験: node check/unit/cutover_gate_test.js
 * ★受け口の確かめ（2026-11-07）: 「切り替える」の前に、その種類の受け口（Edge Function）が本番で答えるかを確かめる（fnReady）。
 *   切り替えた後の画面が読み書きを送る受け口が配られていないと、切り替えは成功しても画面が使えなくなるため（備品で起きた）。
 *   送るのは中身の無い OPTIONS だけ（書き込む操作は送らない・ログインの情報も付けない）。通信は渡された io.fetch だけが行う。
 *   答えの見分け: 404（Supabase は受け口が無い時 404 と NOT_FOUND を返す）→ 無い。2xx・404 以外の 4xx（OPTIONS は 204、ログイン無しは 401 など）→ ある。
 *   5xx（起動できない 503 など）→ 正しく動いていない。届かない・答えを読めない（ブラウザが中身を見せない時を含む）・それ以外 → 確かめられない。
 *   ある時だけ進める。戻す（写しの期間に戻す）には使わない（受け口が無くても戻せるように）
 * ★出すのは日数・台数・試験の結果・正本の名前だけ（氏名・中身を扱わない）
 */
(function (root) {
  'use strict';

  var NEED_DAYS = 3;
  var FLOW_MAX_MS = 26 * 3600 * 1000;
  var KINDS = { res: '入居者マスタ', tp: '個別機能訓練計画書', adm: '入居申込・調整', stf: '職員マスタ', weight: '体重', hb: '排泄ケア記録' };
  /* 差の記録（shadow_diff_note・統合 0055／0058）が受け付ける種類。ここに無い種類は差の日数を確かめられないので押せない */
  var DIFF_KINDS = ['res', 'tp', 'adm', 'stf', 'weight', 'hb', 'patch'];
  /* 操作の記録（audit_log）の entity → [種類, 正本の名前]。値の配列（entity_ids）に 'live' がある行が「本番にした」記録。
   * ここに無い *_mode も「本番にした」記録として数える（名前は entity のまま。正本を足した時に数え漏れないように・反証レビュー指摘3） */
  var CUT_ENTITY = {
    res_mode: ['res', '入居者マスタ'], tp_mode: ['tp', '個別機能訓練計画書'], adm_mode: ['adm', '入居申込・調整'], stf_mode: ['stf', '職員マスタ'],
    weight_mode: ['weight', '体重'], sup_mode: ['sup', '備品'], sa_mode: ['sa', 'シフト分析'], geno_mode: ['geno', '家族構成図'],
    hb_mode: ['hb', '排泄ケア記録'], doc_mode: ['doc', '添付書類']
  };
  /* 週間計画・ワークスケジュール・勤務表は entity が kv_families・entity_ids が種類・fields に 'mode:live'（統合 0007・0009） */
  var KV_FAMILY = { care: '週間計画', ws_master: 'ワークスケジュール', wsday: 'ワークスケジュール', shift: '勤務表' };

  /* 種類 → 切り替えた後に画面が読み書きを送る受け口（su-sup.js・su-stf.js・su-data-supabase.js の GROUPS・su-res-read.js）。
   * ここに無い種類（排泄ケア記録・添付書類・家族構成図・シフト分析・体重など）は受け口を使わないので確かめない */
  var FN_OF = { sup: 'sup-write', stf: 'stf-write', adm: 'adm-write', tp: 'tp-write', res: 'res-write' };
  var FN_BASE = 'https://jhbernqawjrzqwrmqrih.supabase.co/functions/v1/';
  function fnFor(kind) { return Object.prototype.hasOwnProperty.call(FN_OF, kind) ? FN_OF[kind] : ''; }
  /* 答えの番号 → 'ready'（ある）・'missing'（無い）・'broken'（正しく動いていない）・'unknown'（確かめられない） */
  function fnState(status) {
    if (typeof status !== 'number' || !isFinite(status) || status <= 0) return 'unknown';
    if (status === 404) return 'missing';
    if (status >= 200 && status < 300) return 'ready';
    if (status >= 400 && status < 500 && status !== 408 && status !== 429) return 'ready';
    if (status >= 500 && status < 600) return 'broken';
    return 'unknown';
  }
  function fnWhy(name, state) {
    if (state === 'missing') return '新しい保存先の受け口（' + name + '）がまだ本番に配られていません。配った後に押してください。';
    if (state === 'broken') return '新しい保存先の受け口（' + name + '）が本番で正しく動いていません。直した後に押してください。';
    return '新しい保存先の受け口（' + name + '）が本番で答えるかを確かめられませんでした（まだ配られていないか、通信が届きません）。配られているかを確かめ、少し待ってから押してください。';
  }
  /* 受け口が本番で答えるかを確かめる。io.fetch(url, init) は Response の形（status）を返す Promise。
   * 返す: { ok, state, status, why }。例外は外へ出さない（確かめられない時は ok:false） */
  async function fnReady(name, io) {
    var out = { ok: false, state: 'unknown', status: 0, why: '' };
    if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(name) || !io || typeof io.fetch !== 'function') { out.why = fnWhy(String(name || ''), 'unknown'); return out; }
    try {
      var r = await io.fetch(FN_BASE + name, { method: 'OPTIONS', credentials: 'omit', cache: 'no-store', redirect: 'error' });
      out.status = r && typeof r.status === 'number' ? r.status : 0;
      out.state = (r && r.type === 'opaque') ? 'unknown' : fnState(out.status);
    } catch (e) {
      out.state = 'unknown';
    }
    out.ok = out.state === 'ready';
    if (!out.ok) out.why = fnWhy(name, out.state);
    return out;
  }

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  /* 日本時間の日付（YYYY-MM-DD）。読めない時は '' */
  function jstDay(t) {
    var ms = typeof t === 'number' ? t : Date.parse(String(t || ''));
    if (!isFinite(ms)) return '';
    return new Date(ms + 9 * 3600 * 1000).toISOString().slice(0, 10);
  }
  /* 日本時間のその日の0時（ISO 形式・UTC）。操作の記録を今日の分だけ読む時に使う */
  function jstDayStartIso(day) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day || ''))) return '';
    return new Date(Date.parse(day + 'T00:00:00Z') - 9 * 3600 * 1000).toISOString();
  }
  function prevDay(day) { return new Date(Date.parse(day + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10); }
  /* 日本時間の「11/3 2:47」 */
  function jstShort(t) {
    var ms = Date.parse(String(t || ''));
    if (!isFinite(ms)) return '—';
    var d = new Date(ms + 9 * 3600 * 1000);
    return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + d.getUTCHours() + ':' + pad(d.getUTCMinutes());
  }

  /* 1 差が0件の連続日数。rows = shadow_diff_days の rows（{kind, day, checks, worst}）。
   * 返す: { days, todayWorst（今日の差・見比べていなければ null）, lastDay（数えた最後の日） } */
  function streak(rows, kind, today) {
    var by = {};
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (r && r.kind === kind && /^\d{4}-\d{2}-\d{2}$/.test(String(r.day)) && Number(r.checks) > 0) by[r.day] = Number(r.worst) || 0;
    });
    var todayWorst = Object.prototype.hasOwnProperty.call(by, today) ? by[today] : null;
    if (todayWorst != null && todayWorst > 0) return { days: 0, todayWorst: todayWorst };
    var d = todayWorst != null ? today : prevDay(today), n = 0;
    while (Object.prototype.hasOwnProperty.call(by, d) && by[d] === 0 && n < 400) { n++; d = prevDay(d); }
    return { days: n, todayWorst: todayWorst };
  }

  /* 1b 貼り薬の写しの差の件数（統合 0185）。d = SUPatchSync.diff の答え。数えるのは「この端末の控えにあって、サーバーに届いていない」分＝
   * 端末だけにある・未送信（この端末の方が新しい）・形の違いで断られた（送れていない＝差として数える・甘くしない）。
   * サーバーだけにある・ほかの端末で新しい設定は、この端末の控えが古いだけでデータは失われていないので数えない
   * （数えると、控えの古い端末で管理者が開くだけでその日が「差あり」になる・反証レビュー 2026-12-08）。日時の無い古い設定は送らない約束なので数えない。
   * 形が違う答え（配列でない欄）は1件と数える（0件とみなさない）。返す: 0〜100000 の整数 */
  function patchDiffs(d) {
    if (!d || typeof d !== 'object') return 1;
    var n = 0;
    ['onlyLocal', 'differLocal', 'refused'].forEach(function (k) { n += Array.isArray(d[k]) ? d[k].length : 1; });
    return Math.min(n, 100000);
  }

  /* 2 ログインしていない端末（この7日）。sum = device_seen_summary の data。返す: 台数 か null（分からない）。
   * この7日に1台も届いていなければ（ログイン中の端末も0台）、送るのが止まっている＝分からない。
   * kind が 'hb'（排泄ケア記録）の時は hb の欄（統合 0062）を数える */
  var FULL_NEAR = 450;   // 端末の記録の上限（500行）の近く
  function unlogged(sum, kind) {
    var key = kind === 'hb' ? 'hb' : 'rows';
    var rows = sum && Array.isArray(sum[key]) ? sum[key] : null;
    if (!rows || !rows.length) return null;
    var seen = rows.reduce(function (n, x) { return n + (Number(x && x.d7) || 0); }, 0);
    if (!(seen > 0)) return null;
    /* 端末の記録は1施設500行まで。上限の近くまで埋まっている時は、新しく来た端末が記録されず数え漏れうる（ログインなしの受け口へ偽の印を
     * 送って埋める場面を含む）ので、分からない（押せない側）に倒す。今の施設は数十台で、普段は効かない（反証レビュー 2026-11-28・しきい値は仮置き） */
    var all30 = rows.reduce(function (n, x) { return n + (Number(x && x.d30) || 0); }, 0);
    if (all30 >= FULL_NEAR) return null;
    return rows.reduce(function (n, x) { return n + (x && x.login === false ? (Number(x.d7) || 0) : 0); }, 0);
  }

  /* 3 毎晩の通し試験。runs = GitHub の workflow_runs。毎晩の回（schedule）と手で回した回（workflow_dispatch）の、終わったうち最新 */
  function lastNightly(runs) {
    var c = (Array.isArray(runs) ? runs : []).filter(function (r) {
      return r && (r.event === 'schedule' || r.event === 'workflow_dispatch') && r.status === 'completed' && isFinite(Date.parse(r.created_at));
    });
    c.sort(function (a, b) { return Date.parse(b.created_at) - Date.parse(a.created_at); });
    return c[0] || null;
  }

  /* 4 今日すでに切り替えた別の正本の名前（重なりなし）。audit = audit_log の行（at・entity・entity_ids・fields） */
  function cutsToday(audit, today, kind) {
    var out = [];
    function add(name) { if (out.indexOf(name) < 0) out.push(name); }
    (Array.isArray(audit) ? audit : []).forEach(function (r) {
      if (!r || jstDay(r.at) !== today) return;
      var ids = Array.isArray(r.entity_ids) ? r.entity_ids : [], ent = String(r.entity || '');
      if (ent === 'kv_families') {
        if (Array.isArray(r.fields) && r.fields.indexOf('mode:live') >= 0) ids.forEach(function (f) { add(KV_FAMILY[f] || String(f)); });
        return;
      }
      if (!/^[a-z_]+_mode$/.test(ent) || ids.indexOf('live') < 0) return;
      var e = CUT_ENTITY[ent];
      if (e && e[0] === kind) return;
      add(e ? e[1] : ent);
    });
    return out;
  }

  /* 判定。o = {
   *   kind: 'res'|'tp'|'adm'|'stf'|'weight'|'hb', now: ミリ秒, today?: 'YYYY-MM-DD'（データベースの日付・無ければ now から）,
   *   diff: { rows } | { error: 'missing'|'denied'|'other' },
   *   dev:  { data } | { error },
   *   flow: { runs } | { error },
   *   cut:  { audit } | { error } }
   * 返す: { ok, items: [{ key, label, ok, value, why }] }（why は満たさない時だけ） */
  function judge(o) {
    o = o || {};
    var kind = o.kind, today = /^\d{4}-\d{2}-\d{2}$/.test(String(o.today || '')) ? o.today : jstDay(o.now);
    var items = [];

    var it1 = { key: 'diff', label: '写しと正本の差が0件の連続日数（3日以上）', ok: false, value: '—', why: '' };
    var d = o.diff || {};
    if (!KINDS[kind]) it1.why = '正本の種類が分かりません。';
    else if (DIFF_KINDS.indexOf(kind) < 0) { it1.value = '確かめられません'; it1.why = KINDS[kind] + 'の差の記録はまだ残していないので、差が0件の日数を確かめられません。確かめられるようになるまで押せません。'; }
    else if (d.error === 'missing') it1.why = '差の記録の準備（データベース 0055）がまだです。';
    else if (d.error === 'denied') it1.why = '差の記録を見られるのは管理者（2段階認証まで済んだ状態）だけです。';
    else if (d.error || !Array.isArray(d.rows)) it1.why = '差の記録を読めませんでした（少し待って読み込み直してください）。';
    else {
      var s = streak(d.rows, kind, today);
      it1.value = s.days + '日';
      if (s.todayWorst != null && s.todayWorst > 0) it1.why = '今日の見比べで差が ' + s.todayWorst + '件 ありました。差を直してから、差が0件の日を3日続けてください。';
      else if (s.days < NEED_DAYS) it1.why = '差が0件の日が ' + s.days + '日 続いています（あと ' + (NEED_DAYS - s.days) + '日）。見比べなかった日があると、そこで数え直しになります。';
      else it1.ok = true;
    }
    items.push(it1);

    var it2 = { key: 'device', label: 'ログインしていない端末の数（0台）', ok: false, value: '—', why: '' };
    var v = o.dev || {};
    if (v.error === 'missing') it2.why = '端末の数の準備（データベース 0048）がまだです。';
    else if (v.error === 'denied') it2.why = '端末の数を見られるのは管理者（2段階認証まで済んだ状態）だけです。';
    else if (v.error) it2.why = '端末の数を読めませんでした（少し待って読み込み直してください）。';
    else {
      var n = unlogged(v.data, kind), isHb = kind === 'hb';
      if (n == null) it2.why = isHb ? 'この7日に、排泄ケア記録を開いた端末の数が届いていません（排泄ケア記録の画面が新しい版になると、開いた日に届きます）。分からない時は0台とみなしません。'
        : 'この7日に端末の数が届いていません（端末の数を送るスイッチ device_seen が入ると、端末が画面を開いた日に届きます）。分からない時は0台とみなしません。';
      else {
        it2.value = n + '台';
        if (n > 0) it2.why = 'この7日に、ログインしていない端末が ' + n + '台 ' + (isHb ? '排泄ケア記録' : '入居者マスタを読む画面') + 'を開いています。その端末でログインしてください。';
        else it2.ok = true;
      }
    }
    items.push(it2);

    var it3 = { key: 'flow', label: '今夜の業務の流れの通し試験（flow-check）が合格', ok: false, value: '—', why: '' };
    var f = o.flow || {};
    if (f.error || !Array.isArray(f.runs)) it3.why = '通し試験の結果を読めませんでした（GitHub に届きません。少し待って読み込み直してください）。';
    else {
      var r = lastNightly(f.runs);
      if (!r) it3.why = '毎晩の通し試験の結果が見つかりません。';
      else {
        var ok = r.conclusion === 'success', at = jstShort(r.created_at);
        it3.value = (ok ? '合格' : '不合格') + '（' + at + '）';
        if (!ok) it3.why = '最後の毎晩の通し試験（' + at + '）が合格していません。直して通るまで切り替えないでください。';
        else if (!(o.now - Date.parse(r.created_at) <= FLOW_MAX_MS)) it3.why = '最後に合格した毎晩の通し試験（' + at + '）が26時間より前です。今夜の回が終わってから押してください。';
        else it3.ok = true;
      }
    }
    items.push(it3);

    var it4 = { key: 'oneday', label: '今日すでに別の正本を切り替えていない（1日1つまで）', ok: false, value: '—', why: '' };
    var c = o.cut || {};
    if (c.error === 'denied') it4.why = '今日の切り替えの記録を見られるのは管理者（2段階認証まで済んだ状態）だけです。';
    else if (c.error || !Array.isArray(c.audit)) it4.why = '今日の切り替えの記録を読めませんでした（少し待って読み込み直してください）。';
    else {
      var done = cutsToday(c.audit, today, kind);
      it4.value = done.length ? done.join('・') + 'を切り替え済み' : 'なし';
      if (done.length) it4.why = '今日すでに' + done.join('・') + 'を切り替えました。正本の切り替えは1日1つです。明日以降に押してください。';
      else it4.ok = true;
    }
    items.push(it4);

    return { ok: items.every(function (x) { return x.ok; }), items: items };
  }

  var api = {
    NEED_DAYS: NEED_DAYS, FLOW_MAX_MS: FLOW_MAX_MS, KINDS: KINDS, DIFF_KINDS: DIFF_KINDS,
    judge: judge, streak: streak, patchDiffs: patchDiffs, unlogged: unlogged, lastNightly: lastNightly, cutsToday: cutsToday,
    jstDay: jstDay, jstDayStartIso: jstDayStartIso,
    FN_OF: FN_OF, FN_BASE: FN_BASE, fnFor: fnFor, fnState: fnState, fnReady: fnReady
  };
  root.SUCutGate = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : this);
