/* 訪問 週間俯瞰（全支援俯瞰の「訪問だけ」＝ support-overview.html?view=visit）の処理。
   統合の前の visit-overview.html の2本のスクリプトを、中身を変えずにここへ移した（本人指示 2026-12-05）。
   全支援の盤面（印 data-ov-mode が visit でない時）では何もしない。全支援の処理と名前がぶつからないよう、1本目は関数の中に入れた。 */
(function () {
'use strict';
if (document.documentElement.getAttribute('data-ov-mode') !== 'visit') return;
/* 統合の前は訪問の toast が window.toast だった（su-errors.js の知らせが使う）。関数で包んだので、全支援の toast ではなく訪問の toast を置き直す（反証レビュー 2026-12-05） */
window.toast = toast;

/* ============================================================================
   訪問 週間俯瞰ビュー — 読み取り専用
   データ源: care-schedule.html と同じ care_schedule_v2（localStorage＋GAS get）。
   ★このツールは care_schedule_v2 に一切書き込まない（put/rev前進/serviceDict書換を行わない）。
   ============================================================================ */

// ── 定数 ──
const LS_KEY  = 'care_schedule_v2';
const DAYS_JA = ['月', '火', '水', '木', '金', '土', '日'];   // dayOfWeek 0..6

// 支援コード → 色分類（care-schedule の WS_SVC_META.cls を移植。コードは版数規律で安定）
const SVC_CLS = {
  '身体０１': 'phys', '身体１': 'phys', '身体２': 'phys',
  '身体１生活１': 'mix', '身体１生活２': 'mix',
  '生活２': 'life', '生活３': 'life',
};
// 総合事業コード → 盤面ラベル（略称）。要介護コードは category をそのまま表示。
/* SOGO-LABEL-BEGIN（訪問俯瞰・全支援俯瞰で一字一句同じ。片方を直したら両方を同じに戻す・試験 check/unit/sogo_label_test.js）
   総合事業コード → 盤面ラベル（略称）。既定はこの表。自治体ごとに違う略称は、週間計画の報酬マスタ（共有データ care_schedule_v2 の
   rateMaster.sogoVisit[コード].label）に正しくある時だけ差し替える（代表者の決定 2026-11-02）。読むだけで書かない・通信は足さない。
   ★知っている4コードだけを見る（マスタにだけあるコードは足さない＝色の分類も変えない）。マスタにそのコードが無い時はそのコードだけ既定。
   ★略称は文字列・1〜8字・前後に空白なし・制御文字なし。1つでも崩れていれば（sogoVisit が無い・配列・行が物でない含む）表ごと既定に戻す。
   ★画面へは textContent・title だけで出す。 */
const SOGO_LABEL = { 'A21121': '【A11】', 'A21221': '【A12】', 'A2111': '【A21】', 'A21211': '【A22】' };
let SOGO_LABEL_NOW = SOGO_LABEL;
function sogoLabelFrom_(rm) {
  try {
    if (!rm || typeof rm !== 'object' || Array.isArray(rm)) return SOGO_LABEL;
    const sv = rm.sogoVisit;
    if (!sv || typeof sv !== 'object' || Array.isArray(sv)) return SOGO_LABEL;
    const out = {};
    for (const code of Object.keys(SOGO_LABEL)) {
      if (!Object.prototype.hasOwnProperty.call(sv, code)) { out[code] = SOGO_LABEL[code]; continue; }
      const s = sv[code];
      if (!s || typeof s !== 'object' || Array.isArray(s)) return SOGO_LABEL;
      const l = s.label;
      if (typeof l !== 'string') return SOGO_LABEL;
      const n = Array.from(l).length;
      if (n < 1 || n > 8 || l !== l.trim() || /[\u0000-\u001f\u007f-\u009f]/.test(l)) return SOGO_LABEL;
      out[code] = l;
    }
    return out;
  } catch (e) { return SOGO_LABEL; /* 捨ててよい: 読めない報酬マスタは既定の略称で描く */ }
}
function sogoLabelApply_(rm) { SOGO_LABEL_NOW = sogoLabelFrom_(rm); }
/* SOGO-LABEL-END */

function codeClass(cat) {
  if (SVC_CLS[cat]) return SVC_CLS[cat];
  if (SOGO_LABEL[cat]) return 'sogo';
  return 'oth';
}
function codeLabel(cat) {
  if (SOGO_LABEL_NOW[cat]) return SOGO_LABEL_NOW[cat];
  return cat || '—';
}

const $ = id => document.getElementById(id);
/* 盤面が空の間は、中身の無い表を読み上げに渡さない（aria-hidden）。空の表示（#boardEmpty の on）と見出しの有無に合わせる。
   見た目・印刷は変えない（アクセシビリティの点検 2026-11-03） */
(function () {
  const em = $('boardEmpty'), bd = $('board'), hd = $('bHeads');
  if (!em || !bd || !hd || typeof MutationObserver !== 'function') return;
  const sync = () => { if (em.classList.contains('on') || !hd.hasChildNodes()) bd.setAttribute('aria-hidden', 'true'); else bd.removeAttribute('aria-hidden'); };
  sync();
  new MutationObserver(sync).observe(em, { attributes: true, attributeFilter: ['class'] });
  new MutationObserver(sync).observe(hd, { childList: true });
})();

// "H:MM" → 0時からの分。不正は null（境界で1回だけ検証し、以降は信頼）
function toMin(t) {
  if (typeof t !== 'string') return null;
  const p = t.split(':');
  if (p.length < 2) return null;
  const h = parseInt(p[0], 10), m = parseInt(p[1], 10);
  if (isNaN(h) || isNaN(m)) return null;
  return h * 60 + m;
}
function minToLabel(min) {
  const h = Math.floor(min / 60), m = min % 60;
  return h + ':' + (m < 10 ? '0' + m : m);
}

// ── データ取得（読み取り専用） ──
let DB = null;

// ── 表示対象ビュー（施設/外部）。リロードで現ビューを維持（UI状態のみ・PIIなし・本ツール専用キー） ──
const VIEW_KEY = 'vov_view';
let VIEW = 'fac';                                          // 'fac'=施設利用者（既定）／'ext'=外部利用者
function savedView() {
  try { const v = localStorage.getItem(VIEW_KEY); if (v === 'fac' || v === 'ext') return v; } catch (e) {}
  return 'fac';
}
function applySegUI() {
  $('segFac').setAttribute('aria-pressed', VIEW === 'fac' ? 'true' : 'false');
  $('segExt').setAttribute('aria-pressed', VIEW === 'ext' ? 'true' : 'false');
}
function setView(view) {
  const v = (view === 'ext') ? 'ext' : 'fac';
  if (v === VIEW) return;
  VIEW = v;
  try { localStorage.setItem(VIEW_KEY, VIEW); } catch (e) {}
  applySegUI();
  render(DB);                                             // 取得済みデータを再描画（再フェッチしない）
}

function loadLocal() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return null;
    const obj = JSON.parse(raw);
    return (obj && Array.isArray(obj.residents)) ? obj : null;
  } catch (e) {
    return null;   // 破損時は握りつぶさず null を返し、既存表示を保持
  }
}

// GAS 接続先（care-schedule と同じ解決順: su_sync_common → ws_settings）
function syncTarget() {
  /* 管理者が全端末へ配った接続先（su-devcfg.js・統合 0080）があればそれを先に使う。配っていない時だけこの端末の値 */
  try {
    const d = window.SUDevCfg && window.SUDevCfg.get('ws');
    if (d) return { endpoint: d.url, token: d.token };
  } catch (e) {}
  try {
    const c = JSON.parse(localStorage.getItem('su_sync_common') || '{}');
    if (c && c.endpoint) return { endpoint: String(c.endpoint).trim(), token: String(c.token || '').trim() };
  } catch (e) {}
  try {
    const s = JSON.parse(localStorage.getItem('ws_settings') || '{}');
    if (s && s.endpoint) return { endpoint: String(s.endpoint).trim(), token: String(s.token || '').trim() };
  } catch (e) {}
  return { endpoint: '', token: '' };
}

// GAS から get のみ（読み取り専用）。put/rev は絶対に触らない。
/* 写しから表示中の帯（2026-10-17 改善プロンプト第2弾の8・代表者の決定）。保存先が Supabase に切り替わっているキー（SUKv.routed）を
   Supabase から読めず（未ログイン・失敗）、Google の写しから表示した時だけ出す。Supabase から読めたら消す。
   スイッチが切のキー（Google が本番）では出さない */
/* ★帯は「いま画面に出ている盤面が写しから読んだものか」を表す（反証レビューの指摘・改善プロンプト第3弾の14）。
   読んだ時は出どころを remoteFromCopy_ に控えるだけで、帯は盤面を描き直した時（refresh で remote を描いた時）にだけ決める。
   取り直しが失敗した・データが無く描き直さない時は帯に触れない（前の盤面のまま＝前の帯のまま） */
let remoteFromCopy_ = false;
/* 盤面の読み先の札（代表者の指示 2026-11-13）。いま出ている盤面を描いた時に、どこから・いつ読んだかを見出しに小さく出す。
   ★全支援俯瞰（support-overview.html）と訪問俯瞰（visit-overview.html）に同じ文面で入れている（片方を直したら両方を一字一句同じに戻す）。
   src: fresh=新しい保存先から読んだ分がある／google=Google から読んだ分（切り替える前のキー）がある／
        copy=切り替えた後なのに Google の写しから読んだ分がある（写しの帯と同じ条件）。
   読んでいない・盤面を空にした時（src が空）は出さない。端末には何も残さない */
function ovSrcText_(src, at) {
  if (!src || !(at instanceof Date) || isNaN(at.getTime())) return '';
  var g = src.copy ? 'Google の写し' : (src.google ? 'Google' : '');
  var where = src.fresh && g ? '新しい保存先と ' + g : (src.fresh ? '新しい保存先' : g);
  if (!where) return '';
  var mm = at.getMinutes();
  return where + (/[A-Za-z]$/.test(where) ? ' ' : '') + 'から読みました ' + at.getHours() + ':' + (mm < 10 ? '0' : '') + mm;   // 英字の後だけ1字あける（Google から）
}
function ovShowSrc_(src, at) {
  var el = document.getElementById('srcState');
  if (!el) return;
  var s = ovSrcText_(src, at);
  el.textContent = s;
  el.hidden = !s;
}
/* 読み先を帯と同じ条件で決める（新しい保存先から読めた／Google（切り替える前）／Google の写し（切り替えた後）） */
function voSrcOf_(fromCopy) {
  if (!fromCopy) return { fresh: true };
  var routed = false;
  try { routed = !!(window.SUKv && SUKv.routed && SUKv.routed(LS_KEY)); } catch (e) { routed = false; }
  return routed ? { copy: true } : { google: true };
}
function showCopyBand_(keys, fromCopy) {
  var el = document.getElementById('copyBand');
  if (!el) return;
  var routed = false;
  try { routed = !!(window.SUKv && SUKv.routed && (keys || []).some(function (k) { return SUKv.routed(k); })); } catch (e) { routed = false; }
  el.hidden = !(fromCopy && routed);
}
/* 接続先が無い時の案内（全支援俯瞰の soNoTargetMsg_ と同じ文・2026-11-12）。現場端末では接続設定を開けないので事務所へ知らせる文にする */
function voNoTargetMsg_() {
  if (ovIsField_()) return 'この端末には週間計画・ワースケ・シフトの接続先が入っていません。事務所に知らせてください。';
  return '週間計画・ワースケ・シフトの接続先が入っていません。接続設定の「週間計画・ワースケ・シフト」の欄に、接続先のURLと合言葉を入れてください。';
}
/* 接続設定へのリンクは事務所PCだけに出す（接続設定は現場では開けない） */
function voShowCsLink_(on) { const a = $('emptyCsLink'); if (a) a.hidden = !on || ovIsField_(); }

/* 接続先・合言葉の無い端末でも、ログインして新しい保存先で使える時（代表者の決定 2026-11-08 A・デイ利用表の DCR_LIVE と同じ作り・2026-11-12）。
   接続先の無い端末だけ、見るだけの読み取りの口（SUKv.readRouted）を8秒で見切り、時間切れの後に届いた答えは使わない（Promise.race）。
   読めた時だけ VO_LIVE を真にし、画面の下の「接続先が入っていません」の帯を出さない。端末には何も書かない・Google へは送らない。
   接続先のある端末の読み方は今までのまま（時間切れを足さない）。
   VO_NOCFG は「直近の取得で、接続先が無くログインだけでも読めなかった」印（状態の欄で「未設定」と「クラウドにデータなし」を分ける） */
let VO_LIVE = false, VO_NOCFG = false;
const VO_LIVE_WAIT_MS = 8000;
const VO_SESSION_RE = /^sb-[a-z0-9]+-auth-token$/;
function voHasSession_() {
  try { for (let i = 0; i < localStorage.length; i++) if (VO_SESSION_RE.test(localStorage.key(i) || '')) return true; } catch (e) {}
  return false;
}
function voLiveRead_() {
  let tm = null;
  const late = new Promise(function (ok) { tm = setTimeout(function () { ok(null); }, VO_LIVE_WAIT_MS); });
  const read = Promise.resolve().then(function () { return SUKv.readRouted({ action: 'get', key: LS_KEY }); });
  return Promise.race([read, late]).then(function (v) { clearTimeout(tm); return (v && v.ok === true) ? v : null; },
                                         function () { clearTimeout(tm); return null; });
}
function voQuietCfgHint_() {
  try { if (window.SUCfgHint && typeof window.SUCfgHint.quiet === 'function') window.SUCfgHint.quiet(); } catch (e) { /* 案内の帯の失敗は止めない */ }
}
async function fetchRemote(silent) {
  VO_NOCFG = false;
  const noCfg = !syncTarget().endpoint;
  /* 統合（2026-09-27）: 週間計画の保存先を Supabase に切り替えた後は、ログインしている端末だけ Supabase から読む（速い）。
     スイッチが切・未ログイン・失敗の時は null が返り、下の Google へ（写し返しで最新）。読むだけ。 */
  if (window.SUKv && SUKv.readRouted && (!noCfg || VO_LIVE || voHasSession_())) {
    const v = noCfg ? await voLiveRead_() : await SUKv.readRouted({ action: 'get', key: LS_KEY });
    if (v && noCfg) { VO_LIVE = true; voQuietCfgHint_(); }   // ログインだけで読めた＝画面の下の「接続先が入っていません」の帯を出さない
    if (v) { remoteFromCopy_ = false; return (v.data && Array.isArray(v.data.residents)) ? v.data : null; }
    /* 使えていた端末で一度読み損なった（遅い回線の時間切れ等）だけでは、接続先を入れる逆の案内を出さない＝取得の失敗として知らせる */
    if (noCfg && VO_LIVE) throw new Error('新しい保存先から読めませんでした');
  }
  const t = syncTarget();
  if (!t.endpoint) { VO_NOCFG = true; if (!silent) toast(voNoTargetMsg_(), true); return null; }
  const res = await fetch(t.endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },   // CORS preflight 回避（care-schedule と同一）
    body: JSON.stringify({ action: 'get', key: LS_KEY, token: t.token }),
    redirect: 'follow'
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const j = await res.json();
  if (!j.ok) throw new Error(j.error || '応答エラー');
  remoteFromCopy_ = true;
  return (j.data && Array.isArray(j.data.residents)) ? j.data : null;
}

// ── 支援枠の抽出 ──
/* ── 現場の端末では氏名を姓だけで出す（2026-10-10・監査10月版 第2版 全支援俯瞰／週間計画俯瞰 第1手・代表者の決定）──
   ★現場の端末（共有キー su_device_role==='field'）だけ。事務所の端末は今までどおりフルネーム。
   ★姓の切れ目は推測しない。①氏名に空白があればその前 ②週間計画の共有データに入居者マスタ由来の切れ目
     （nameCut＝姓の文字数・nameCutLen＝空白を除いた文字数。文字数が合う時だけ）。
     ③どちらも無い氏名は、先頭2文字と「…」で出す（姓とは言い切らない・フルネームは出さない）。
   ★同じ姓の方が画面に2人以上いる時は「姓＋名の1文字目」（まだ重なれば2文字目まで・名は全部は出さない・それでも重なれば①②）で見分ける（代表者の決定 A）。
   ★氏名の後ろの敬称・かっこ書きは外してから切る。空白の有無だけ違う同じ人は1人として扱う。
   ★氏名の文字は保持しない（切れ目の数値だけ）。表示・印刷・読み上げ・吹き出しのどれも同じ表記にする。 */
function ovIsField_() { try { return localStorage.getItem('su_device_role') === 'field'; } catch (e) { return false; } }
/* 氏名の後ろに付いた敬称・かっこ書き（「 様」「（体験）」等）を外す（ワースケの手入力の名前に付くことがある） */
function ovBareName_(name) {
  return String(name == null ? '' : name).trim()
    .replace(/[\s\u3000]*[（(][^（）()]*[)）]$/, '')
    .replace(/[\s\u3000]*(様|さま|さん|氏|殿|ちゃん)$/, '').trim();
}
function ovSplitName_(name, cuts) {
  const raw = ovBareName_(name);
  const toks = raw.split(/[\s\u3000]+/).filter(Boolean);
  if (toks.length === 2) return { sur: toks[0], given: toks[1], known: true };
  const bare = toks.join('');
  const c = cuts && Object.prototype.hasOwnProperty.call(cuts, bare) ? cuts[bare] : null;
  if (c && Number.isInteger(c.cut) && Number.isInteger(c.len) && c.len === bare.length && c.cut > 0 && c.cut < bare.length) {
    return { sur: bare.slice(0, c.cut), given: bare.slice(c.cut), known: true };
  }
  /* 切れ目が分からない：4文字以上は先頭2文字、それ未満は先頭1文字＋「…」（姓とは言い切らない・名を出さない） */
  const n = bare.length >= 4 ? 2 : 1;
  return { sur: bare.length > 1 ? bare.slice(0, n) + '…' : bare, given: bare.slice(n), known: false };
}
/* 氏名 → 画面に出す表記。field でなければそのまま返す関数を返す */
function ovNameLabeler_(names, cuts) {
  if (!ovIsField_()) return function (n) { return String(n == null ? '' : n); };
  /* 空白・敬称の違いだけの同じ人は1人として扱う（鍵＝空白と敬称を除いた氏名） */
  const keyOf = n => ovBareName_(n).replace(/[\s\u3000]+/g, '');
  const parts = {}, bySur = {};
  (names || []).forEach(n => {
    const k = keyOf(n); if (!k || parts[k]) return;
    const p = ovSplitName_(n, cuts); parts[k] = p; (bySur[p.sur] = bySur[p.sur] || []).push(k);
  });
  const label = {};
  Object.keys(bySur).forEach(sur => {
    const group = bySur[sur].sort();
    if (group.length === 1) { label[group[0]] = sur; return; }
    /* 同じ姓：名の頭を足して見分ける（代表者の決定 A）。★名は全部は出さない（最大でも名の文字数−1・かつ2文字まで）。
       それでも重なる人は ①② の番号で見分ける */
    /* 切れ目の分からない人（known=false）の「名」は推測なので足さない＝番号だけで見分ける */
    const pick = (k, w) => { if (!parts[k].known) return ''; const g = parts[k].given; return g.slice(0, Math.min(w, Math.max(0, g.length - 1))); };
    let w = 1, ok = false;
    for (; w <= 2; w++) {
      const seen = {}; ok = !group.some(k => { const v = pick(k, w); if (!v || seen[v]) return true; seen[v] = 1; return false; });
      if (ok) break;
    }
    if (ok) { group.forEach(k => { label[k] = sur + ' ' + pick(k, w); }); return; }
    const circ = '';   // 丸囲み数字は小さくて読めないので使わない。添え字はすべて「(1)」の形（代表者の決定 2026-12-03）
    group.forEach((k, i) => { const g = pick(k, 1); label[k] = sur + (g ? ' ' + g : '') + (circ[i] || '(' + (i + 1) + ')'); });
  });
  return function (n) { const k = keyOf(n); return Object.prototype.hasOwnProperty.call(label, k) ? label[k] : ovSplitName_(n, cuts).sur; };
}
/* 週間計画の利用者から、氏名（空白なし）→ 切れ目 の対応だけを作る（文字は数値以外持たない） */
function ovCutsFrom_(residents) {
  const m = {};
  (Array.isArray(residents) ? residents : []).forEach(r => {
    if (!r || !r.name) return;
    if (Number.isInteger(r.nameCut) && Number.isInteger(r.nameCutLen)) m[String(r.name).replace(/[\s　]+/g, '')] = { cut: r.nameCut, len: r.nameCutLen };
  });
  return m;
}

// care_schedule_v2 の全 visit イベントを収集（daycare・施設業務・休憩は元々存在しない）。
function collectVisits(db, view) {
  const out = [];
  const residents = (db && Array.isArray(db.residents)) ? db.residents : [];
  const wantExt = (view === 'ext');                        // 'ext'＝外部ビュー／それ以外＝施設ビュー
  for (const r of residents) {
    if (!r || r.movedOut) continue;                       // 退居者は俯瞰から除外
    if (!!r.external !== wantExt) continue;               // 週間計画の「外部」指定で施設/外部ビューに振り分け
    const evs = Array.isArray(r.events) ? r.events : [];
    for (const ev of evs) {
      if (!ev || ev.serviceType !== 'visit') continue;    // 訪問支援枠のみ
      const dow = Number(ev.dayOfWeek);
      if (!(dow >= 0 && dow <= 6)) continue;
      const s = toMin(ev.startTime), e = toMin(ev.endTime);
      if (s == null || e == null || e <= s) continue;      // 不正時刻は除外
      out.push({
        dow: dow, s: s, e: e,
        name: String(r.name || '（無名）'),
        cat: String(ev.category || ''),
        hosp: !!r.hospitalized
      });
    }
  }
  return out;
}

// 時間軸の範囲（実データの最小〜最大を時間境界に丸める。無データは 6:00–21:00）
function computeDomain(visits) {
  if (!visits.length) return { lo: 6 * 60, hi: 21 * 60 };
  let lo = Infinity, hi = -Infinity;
  for (const v of visits) { if (v.s < lo) lo = v.s; if (v.e > hi) hi = v.e; }
  lo = Math.floor(lo / 60) * 60;
  hi = Math.ceil(hi / 60) * 60;
  if (hi - lo < 60) hi = lo + 60;
  return { lo, hi };
}

// 1曜日分の重なりをサブレーンに割り当て（連結成分ごとに列数を最小化＝Googleカレンダー方式）
function assignLayout(evs) {
  evs.sort((a, b) => a.s - b.s || a.e - b.e);
  let i = 0;
  while (i < evs.length) {
    // 連結成分（重なりで繋がるクラスタ）を切り出す
    let j = i, clusterEnd = evs[i].e;
    while (j + 1 < evs.length && evs[j + 1].s < clusterEnd) {
      j++; if (evs[j].e > clusterEnd) clusterEnd = evs[j].e;
    }
    const cluster = evs.slice(i, j + 1);
    const colEnds = [];
    for (const ev of cluster) {
      let ci = colEnds.findIndex(end => end <= ev.s);
      if (ci === -1) { ci = colEnds.length; colEnds.push(ev.e); } else { colEnds[ci] = ev.e; }
      ev._col = ci;
    }
    const nc = colEnds.length;
    for (const ev of cluster) ev._ncols = nc;
    i = j + 1;
  }
  return evs;
}

// ── 描画 ──
const HOUR_PX = 54;

/* ═══════════ 入居者マスタの入院状態を重ねる ═══════════ 2026-08-02 追加
 * 排泄ケア記録／入居者マスタで入院にしても、週間計画アプリが受け取った状態を
 * care_schedule_v2 のサーバー版へ push しないため、ここには届いていなかった。
 * ★このツールは care_schedule_v2 に一切書かない（264-265行の不変条件）。
 *   その約束を守るため、描画直前に **メモリ上の db にだけ** 重ねる。保存は一切しない。
 * ★マスタが hospitalized を配信した人だけを上書きし、突合は masterId のみ。 */
var VO_CFG_KEY = 'rmaster_cfg';
var voHospMap = null, voHospRev = null, voHospBusy = false;

function voMasterCfg(){
  try{ var d = window.SUDevCfg && window.SUDevCfg.get('master'); if (d) return { url: d.url, token: d.token }; }catch(e){}
  try{
    var s = localStorage.getItem(VO_CFG_KEY); if(!s) return null;
    var o = JSON.parse(s), u = String((o&&o.url)||'').trim();
    if(!/^https:\/\//i.test(u)) return null;
    return { url:u, token:String((o&&o.token)||'').trim() };
  }catch(e){ return null; }
}
function voApplyHosp(db){
  if(!voHospMap || !db || !Array.isArray(db.residents)) return 0;
  var n=0;
  db.residents.forEach(function(r){
    if(!r || r.masterId==null || r.masterId==='') return;
    var v = voHospMap[String(r.masterId)];
    if(v===undefined) return;                 // マスタ未配信＝触らない
    if(!!r.hospitalized === !!v) return;
    r.hospitalized = !!v; n++;
  });
  return n;
}
/* 接続先が無い端末で、入院の印をログインだけで受け取りに行ってよいか（2026-11-12 商用化の見直し 6）。
   名簿の入口（su-res-read.js）があり、ログインの控えがあり、現場の端末でない時だけ。役割と切り替えの印の確かめは入口が行う */
function voHospLoginOnly_(){
  try{
    if(!window.SUResRead || typeof window.SUResRead.call!=='function') return false;
    if(localStorage.getItem('su_device_role')==='field') return false;
    for(var i=0;i<localStorage.length;i++) if(/^sb-[a-z0-9]+-auth-token$/.test(localStorage.key(i)||'')) return true;
  }catch(e){}
  return false;
}
/* ★2026-09-23: 合言葉を URL に載せないため getRoster は POST 本文へ。GAS の doPost は読み取り action を受ける（gas/README.md）。
   合言葉の無い stateRev 照会（voWatchState）は GET のまま。 */
function voFetchHosp(){
  if(voHospBusy) return Promise.resolve(false);
  var c = voMasterCfg();
  /* 2026-11-12（商用化の見直し 6）: 入居者マスタの接続先が無い端末でも、事務所PCで事務所・管理者としてログインしていて、入居者マスタを
     新しい保存先へ切り替えた後なら、名簿の入口（officeOnly）から入院の印を受け取る（ログインだけで盤面を読む端末に斜線が出なかった）。
     それ以外（ログインの控えが無い・現場の端末・切り替える前）は Google へは何も送らず、今までどおり重ねない */
  var noCfg = !c || !c.token;
  if(noCfg && !voHospLoginOnly_()) return Promise.resolve(false);
  voHospBusy = true;
  /* ログインしている時だけ証明を添える（su-gas-auth.js・GAS が READ_ROLE_CHECK の時に役割を確かめる・代表者の決定 2026-10-29） */
  var raw = function(){
    if(noCfg) return Promise.reject(new Error('入居者マスタの接続先がありません'));
    var rb = {action:'getRoster',token:c.token};
    return (window.SUGasAuth?window.SUGasAuth.addTo(rb):Promise.resolve(rb)).then(function(b){
      return fetch(c.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},
                        body:JSON.stringify(b),cache:'no-store',redirect:'follow'});
    })
      .then(function(r){return r.json()});
  };
  /* 名簿の読み取りは入口（su-roster.js・SURoster）を通す（2026-10-22・入居者マスタの Supabase 移行 段階1）。
     スイッチ master_roster_read が入っている時だけ写しから読み、切・読めない時は raw（上の要求そのまま）を呼ぶ。
     この画面が使うのは利用者No と入院中だけ（写しにある項目）。部品が読み込めない時も raw を呼ぶ。
     masterUrl は版数（action=stateRev）を聞く先。Google の版数が写しの記録と同じ時だけ写しを使う（移行 0019・反証レビューの指摘）。 */
  var old = function(){ if(noCfg) return raw(); try{ return window.SURoster ? window.SURoster.getRoster(raw, {where:'visit', masterUrl:c.url}) : raw(); }catch(e){ return raw(); } };
  /* 2026-11-02（代表者「Google のまま読む」）: 入居者マスタを新しい保存先へ切り替えた後は、事務所PCで事務所・管理者としてログインしている時だけ、名簿を新しい保存先から読む（su-res-read.js の officeOnly）。
     ログインしていない・現場の端末・現場のアカウントは、下の今までの読み方（写し→Google）のまま。部品が無い時も今までどおり */
  var p;
  try{ p = window.SUResRead ? Promise.resolve(window.SUResRead.call({action:'getRoster'}, old, {screen:'visit-overview', officeOnly:true})) : old(); }catch(e){ p = old(); }
  return p
    .then(function(j){
      if(!j || !Array.isArray(j.roster)) return false;
      var m={};
      j.roster.forEach(function(x){
        var mid = x && (x.masterId!=null ? x.masterId : x.id);
        if(mid==null||mid==='') return;
        if(Object.prototype.hasOwnProperty.call(x,'hospitalized')) m[String(mid)] = !!x.hospitalized;
      });
      voHospMap = m;
      if(typeof j.stateRev==='number'||typeof j.srev==='number') voHospRev={rev:j.stateRev,srev:j.srev};
      return true;
    })
    .catch(function(){return false})
    .then(function(ok){ voHospBusy=false; return ok; });
}
/* 版数だけを見張る（合言葉不要・数値2つのみ・個人情報ゼロ） */
function voWatchState(){
  var c = voMasterCfg(); if(document.hidden) return;
  if(!c && !voHospLoginOnly_()) return;   // 接続先が無い端末は、ログインだけで読める時だけ新しい保存先の版数を見張る（2026-11-12）
  /* 2026-11-08（写し返しを止める計画・代表者の決定 2026-11-07 問い6=A）: 入居者マスタを新しい保存先へ切り替えた後は、事務所PCで
     事務所・管理者としてログインしている時だけ、新しい保存先の版数を読む（su-res-read.js の stateRev・応答の形は同じ）。
     それ以外・部品が無い時は下の Google への照会をそのまま送る（送り方は変えない） */
  /* 接続先が無い端末（ログインだけで読む）: Google へは何も聞かない。入口が Google へ戻す時は失敗にして何もしない（2026-11-12） */
  var revN = null;
  if (!c) {
    try { revN = window.SUResRead.stateRev(function () { return Promise.reject(new Error('入居者マスタの接続先がありません')); }, { key: 'visit' }); }
    catch (eN) { return; }
  }
  var gasRev = function () { return fetch(c.url + (c.url.indexOf('?')>=0?'&':'?') + 'action=stateRev',
          {method:'GET',cache:'no-store',redirect:'follow'}); };
  var revP;
  if (revN) revP = revN;
  else try { revP = (window.SUResRead && window.SUResRead.stateRev) ? window.SUResRead.stateRev(gasRev, { key: 'visit' }) : gasRev(); }
  catch (eV) { revP = gasRev(); }
  Promise.resolve(revP)
    .then(function(r){return r.json()})
    .then(function(j){
      if(!j || j.ok!==true) return;
      var ch = !voHospRev || j.rev!==voHospRev.rev || j.srev!==voHospRev.srev;
      voHospRev = {rev:j.rev, srev:j.srev};
      if(!ch) return;
      return voFetchHosp().then(function(ok){ if(ok && DB) render(DB); });
    }).catch(function(){});
}

function render(db) {
  voApplyHosp(db);   // マスタ由来の入院を重ねる（メモリのみ・保存しない）
  sogoLabelApply_(db && db.rateMaster);   // 盤面と同じ共有データの報酬マスタから総合事業の略称を決める（読むだけ）
  const visits = collectVisits(db, VIEW);
  /* 現場の端末では姓だけ（同じ姓は名の頭で見分ける）。この画面に出る全員で同じ表記にする */
  const ovLabel = ovNameLabeler_(visits.map(v => v.name), ovCutsFrom_(db && db.residents));
  const viewLabel = VIEW === 'ext' ? '外部利用者' : '施設利用者';
  $('printTitleTx').textContent = '訪問支援 週間俯瞰（' + viewLabel + '・月〜日）';
  const empty = $('boardEmpty');
  if (!visits.length) {
    $('bHeads').textContent = '';
    $('bCanvas').textContent = '';
    empty.classList.add('on');
    $('emptyMsg').textContent = db ? (viewLabel + 'の訪問支援がありません。') : (VO_NOCFG ? voNoTargetMsg_() : '週間計画のデータが見つかりません。');
    voShowCsLink_(!db && VO_NOCFG);                          // 接続先が無い時だけ接続設定へのリンクを出す（2026-11-12）
    $('hdrSub').textContent = '月〜日／' + viewLabel + 'の訪問支援枠';
    return;
  }
  empty.classList.remove('on');

  const dom = computeDomain(visits);
  const hours = (dom.hi - dom.lo) / 60;
  const canvasH = hours * HOUR_PX;
  const board = $('board');
  board.style.setProperty('--hourPx', HOUR_PX + 'px');
  board.style.setProperty('--canvasH', canvasH + 'px');

  // 曜日別に仕分け
  const byDay = [[], [], [], [], [], [], []];
  for (const v of visits) byDay[v.dow].push(v);

  // ── ヘッダー行 ──
  const heads = document.createDocumentFragment();
  const corner = document.createElement('div');
  corner.className = 'b-head';
  corner.textContent = '時刻';
  heads.appendChild(corner);
  for (let d = 0; d < 7; d++) {
    const h = document.createElement('div');
    h.className = 'b-head';
    h.setAttribute('role', 'columnheader');
    const day = document.createElement('span');
    day.className = 'h-day' + (d === 5 ? ' h-sat' : d === 6 ? ' h-sun' : '');
    day.textContent = DAYS_JA[d];
    const cnt = document.createElement('span');
    const n = byDay[d].length;
    cnt.className = 'h-cnt' + (n === 0 ? ' zero' : '');
    cnt.textContent = n === 0 ? '空き' : n + '件';
    h.appendChild(day); h.appendChild(cnt);
    heads.appendChild(h);
  }
  const bHeads = $('bHeads');
  bHeads.textContent = '';
  bHeads.appendChild(heads);

  // ── 本体（時間軸＋7曜日レーン） ──
  const canvas = document.createDocumentFragment();
  // 時間軸
  const axis = document.createElement('div');
  axis.className = 'b-axis';
  for (let m = dom.lo; m <= dom.hi; m += 60) {
    const tk = document.createElement('div');
    tk.className = 'tick hour';
    tk.style.top = ((m - dom.lo) / 60 * HOUR_PX) + 'px';
    tk.textContent = minToLabel(m);
    axis.appendChild(tk);
  }
  canvas.appendChild(axis);

  // 各曜日レーン
  for (let d = 0; d < 7; d++) {
    const lane = document.createElement('div');
    lane.className = 'b-lane' + (d === 5 ? ' sat' : d === 6 ? ' sun' : '');
    lane.setAttribute('role', 'cell');
    const evs = assignLayout(byDay[d]);
    for (const ev of evs) {
      const card = document.createElement('div');
      const cls = codeClass(ev.cat);
      card.className = 'b-task k-' + cls + (ev.hosp ? ' hosp' : '');
      const top = (ev.s - dom.lo) / 60 * HOUR_PX;
      const hgt = Math.max((ev.e - ev.s) / 60 * HOUR_PX, 18);
      const gap = 2;
      const wPct = 100 / ev._ncols;
      card.style.top = top + 'px';
      card.style.height = (hgt - 1) + 'px';
      card.style.left = 'calc(' + (ev._col * wPct) + '% + ' + gap + 'px)';
      card.style.width = 'calc(' + wPct + '% - ' + (gap * 2) + 'px)';
      // 氏名＋支援コード（要配慮個人情報のため textContent で描画）
      const nm = document.createElement('div');
      nm.className = 't-name';
      nm.textContent = ovLabel(ev.name);
      const cd = document.createElement('div');
      cd.className = 't-code';
      cd.textContent = codeLabel(ev.cat);
      card.appendChild(nm);
      if (hgt >= 26) {
        card.appendChild(cd);                  // 十分な高さ: コードを可視表示
      } else {
        cd.className = 't-code sr-only';        // 低い枠: 視覚は氏名優先、コードは支援技術に残す
        card.appendChild(cd);
      }
      card.title = ovLabel(ev.name) + '　' + codeLabel(ev.cat) + '　' + minToLabel(ev.s) + '〜' + minToLabel(ev.e)
                 + (ev.hosp ? '（入院中）' : '');
      lane.appendChild(card);
    }
    canvas.appendChild(lane);
  }
  const bCanvas = $('bCanvas');
  bCanvas.textContent = '';
  bCanvas.appendChild(canvas);

  const total = visits.length;
  $('hdrSub').textContent = '月〜日／' + viewLabel + 'の訪問支援 ' + total + '件・' + minToLabel(dom.lo) + '〜' + minToLabel(dom.hi);
}

// ── 印刷（A3縦1枚・純CSS） ──
// 盤面は grid の 1fr 列が @page の用紙幅へ自動リフローし、時間軸は固定px高（時間数×54px）で
// A3縦の高さ(≈1527px@96dpi)に収まる。JS変形は使わない（画面幅を測って scale すると印刷リフローと
// 二重になり誤縮小するため）。列数=7固定なので純CSSで1ページ収まりが保証される。
/* 紙の見出しに施設名を刷るので、施設情報を最大3秒待ち、読めなければ刷らない（su-print.js の facGate・2026-11-13）。部品が無い時は今までどおり */
function printNow() {
  if (window.SUPrint && SUPrint.facGate) SUPrint.facGate(function () { window.print(); }, function (msg) { toast(msg, true); });
  else window.print();
}

// ── UI ──
let toastTimer = null;
function toast(msg, isNg) {
  const el = $('toast');
  el.textContent = msg;                              // API 応答・個人情報をそのまま出さない
  el.className = 'on' + (isNg ? ' ng' : '');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.className = ''; }, 2600);
}
function setSyncState(txt) { $('syncState').textContent = txt; }

let busy = false;
async function refresh(silent) {
  silent = silent === true;                                 // 真の時だけ知らせ（toast）を出さない（起動の時の自動の取得・2026-11-12）
  if (busy) return;
  busy = true;
  $('btnRefresh').disabled = true;
  setSyncState('取得中…');
  try {
    const remote = await fetchRemote(silent);
    if (remote) {
      DB = remote;
      render(DB);
      showCopyBand_([LS_KEY], remoteFromCopy_);           // 描き直した盤面の出どころで帯を決める
      ovShowSrc_(voSrcOf_(remoteFromCopy_), new Date());   // 描き直した盤面の読み先と時刻を見出しに出す（2026-11-13）
      setSyncState('取得OK（' + DB.residents.length + '名）');
      if (!silent) toast('最新の週間計画を取得しました');
    } else {
      setSyncState('クラウドにデータなし');
    }
  } catch (e) {
    setSyncState('取得失敗');
    if (!silent) toast('取得に失敗しました。通信環境を確認してください', true);
  } finally {
    busy = false;
    $('btnRefresh').disabled = false;
  }
}

/* 取得の後に、接続先が無い時の表示を決める（2026-11-12）。
   接続先が無く、ログインだけでも読めなかった時は「クラウドにデータなし」と言わず「未設定」とし、盤面が空なら全支援俯瞰と同じ案内と接続設定へのリンクを出す。
   盤面が出た時はリンクを消す */
async function voRefresh_(silent) {
  await refresh(silent === true);
  if (VO_NOCFG) { setSyncState('未設定'); if (!DB) render(DB); }
  else if (DB) voShowCsLink_(false);
}

// ── 起動 ──
function init() {
  VIEW = savedView();                                     // リロード時は前回の表示ビューを復元（既定=施設）
  applySegUI();
  $('segFac').addEventListener('click', () => setView('fac'));
  $('segExt').addEventListener('click', () => setView('ext'));
  $('btnRefresh').addEventListener('click', () => voRefresh_(false));
  $('btnRefresh2').addEventListener('click', () => voRefresh_(false));
  $('btnPrint').addEventListener('click', printNow);

  DB = loadLocal();
  render(DB);
  if (DB) {
    setSyncState('端末キャッシュ表示（' + DB.residents.length + '名）');
  } else {
    setSyncState('データなし');
  }
  try { if (window.SUPerf) SUPerf.ready(); } catch (e) {}

  /* 入居者マスタの入院を重ねる（2026-08-02 追加）。
     接続設定が無い端末では何も起きない＝従来どおりの表示。 */
  voFetchHosp().then(function(ok){ if(ok && DB) render(DB); });
  /* 接続先の無い端末で、ログインの控えがある時だけ、起動の時に黙って新しい保存先から読む（デイ利用表の起動の取得と同じ・2026-11-12 仮置き）。
     接続先のある端末は今までどおり「更新」を押した時だけ読む。ログインの控えも無い端末では呼ばない（何も送らない） */
  if (!syncTarget().endpoint && voHasSession_()) voRefresh_(true);
  /* 別のタブ（接続設定・入居者マスタ）で端末の用途が変わったら、ページを読み込み直して起動の時の守りに任せる（CLAUDE.md §2-5・2026-11-08 商用化の点検）。
     描き直すまで待つと、現場用に変わった後もしばらくフルネームが出たままになっていた */
  window.addEventListener('storage', function (e) {
    if (e && e.key === 'su_device_role' && e.oldValue !== e.newValue) { try { location.reload(); } catch (e2) {} }
  });
  setInterval(function(){ try{ voWatchState(); }catch(e){} }, 60000);
  document.addEventListener('visibilitychange', function(){
    if(!document.hidden){ try{ voWatchState(); }catch(e){} }
  });
}
init();
})();

/* ============================================================================
   週間俯瞰リンクキット（訪問/全支援 共通）— 追加機能を自己完結で提供する。
   ・ビュー切替スイッチ（現在の中央時刻を #t= で引き継ぐ＝行き来しても同じ箇所）
   ・即時カスタムツールチップ（ネイティブ title の約1秒待ち・小ささを解消）
   ・CSS zoom によるボード拡大（±ボタン／ctrl+wheel／2本指ピンチ・印刷は等倍）
   ・比較シェル(overview-compare.html)が呼ぶ window.OVLINK を公開
   ★ render()/computeDomain/assignLayout/印刷CSS には触れない。localStorage へ書き込まない
     （ズーム倍率も非保存＝セッション限り）。 */
(function () {
  'use strict';
  if (document.documentElement.getAttribute('data-ov-mode') !== 'visit') return;
  var ROLE = 'visit';                       // ★ support 側は 'support'
  var HOUR_PX = 54;                         // 両ボード共通（render と同値・座標復元に使用）
  var wrap  = document.getElementById('boardWrap');
  var board = document.getElementById('board');
  var heads = document.getElementById('bHeads');
  var canvas = document.getElementById('bCanvas');
  if (!wrap || !board) return;

  // ── 座標系ヘルパ（既存 DOM を読むだけ・書き換えない） ──
  function parseHM(s) {
    var p = String(s == null ? '' : s).split(':');
    if (p.length < 2) return null;
    var h = parseInt(p[0], 10), m = parseInt(p[1], 10);
    return (isNaN(h) || isNaN(m)) ? null : h * 60 + m;
  }
  // dom.lo（表示開始時刻・分）＝時間軸先頭の .tick.hour ラベル（top:0）。render 無改変で復元。
  function domLo() {
    var t = board.querySelector('.b-axis .tick.hour');
    var v = t ? parseHM(t.textContent) : null;
    return (v == null) ? 6 * 60 : v;        // 取れなければ 6:00（computeDomain の既定と同値）
  }
  function zoomVal() { var z = parseFloat(board.style.zoom); return (z > 0) ? z : 1; }
  function headsH() { return heads ? heads.getBoundingClientRect().height : 0; }   // ズーム込み実測
  // ビューポート中央の時刻（分）
  function centerTime() {
    return domLo() + (wrap.scrollTop + wrap.clientHeight / 2 - headsH()) * 60 / (HOUR_PX * zoomVal());
  }
  // 指定時刻をビューポート中央に置く（範囲外はクランプ＝最も近い表示可能位置に追従）
  function scrollToTime(t) {
    var max = wrap.scrollHeight - wrap.clientHeight;
    var st = (t - domLo()) / 60 * HOUR_PX * zoomVal() + headsH() - wrap.clientHeight / 2;
    wrap.scrollTop = Math.max(0, Math.min(st, max));
  }

  // ── 横方向（曜日）の座標系 ──
  // 列構成は [時間軸][月][火]…[日] の8列で両ボード共通。生のpxではなく「曜日位置」でやり取りすることで、
  // 倍率や盤面幅が違っても同じ曜日が並ぶ（縦を"時刻"で合わせているのと同じ考え方）。
  function axisW() {
    var ax = board.querySelector('.b-axis');
    return ax ? ax.getBoundingClientRect().width : 50 * zoomVal();
  }
  function laneW() {
    var ln = board.querySelector('.b-lane');
    if (ln) { var w0 = ln.getBoundingClientRect().width; if (w0 > 0) return w0; }
    var total = board.getBoundingClientRect().width;
    return Math.max(1, (total - axisW()) / 7);
  }
  // ビューポート中央の曜日位置（0=月の左端 … 7=日の右端）
  function centerDay() {
    return (wrap.scrollLeft + wrap.clientWidth / 2 - axisW()) / laneW();
  }
  // 指定の曜日位置をビューポート中央に置く。範囲外は代入時にブラウザが自動クランプするため
  // 手計算はしない（scrollWidth は zoom 下で値の扱いにブラウザ差があるため当てにしない）。
  function scrollToDay(d) {
    wrap.scrollLeft = d * laneW() + axisW() - wrap.clientWidth / 2;
  }

  // ── ビュー切替（現在時刻を #t= で引き継ぐ） ──
  function wireSwitch() {
    var links = document.querySelectorAll('.ovsw-btn:not([aria-current="page"])');
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener('click', function (e) {
        var base = this.getAttribute('href');
        var t = Math.round(centerTime());
        e.preventDefault();
        location.href = base + '#t=' + t;
      });
    }
  }
  // 到着時：#t=分 があれば初回描画後に一度だけその時刻へ寄せる
  function applyIncomingTime() {
    var m = /[#&]t=(\d+)/.exec(location.hash);
    if (!m || !canvas) return;
    var t = parseInt(m[1], 10);
    if (isNaN(t)) return;
    var done = false, mo = null;
    function tryJump() {
      if (done) return;
      if (canvas.children.length > 0) { done = true; scrollToTime(t); if (mo) mo.disconnect(); }
    }
    mo = new MutationObserver(tryJump);
    mo.observe(canvas, { childList: true });
    tryJump();                                          // 既に描画済みなら即時
    setTimeout(function () { if (mo) mo.disconnect(); }, 12000);   // 保険（集計待ちの上限）
  }

  // ── 即時ツールチップ ──
  var tip = document.createElement('div');
  tip.id = 'ovTip'; tip.setAttribute('role', 'tooltip');
  document.body.appendChild(tip);
  var tipTimer = null, tipEl = null;
  var TIP_SEL = '.b-task, .b-empty-slot, .b-head[title]';
  // title を data-tip へ退避（初回のみ）。aria-label が無ければ複写してから外す（読み上げの退行防止）。
  function tipText(el) {
    if (el.dataset.tip != null) return el.dataset.tip;
    var t = el.getAttribute('title');
    if (t != null) {
      try {
        if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', t);
        el.dataset.tip = t;
        el.removeAttribute('title');
      } catch (e) { return t; }                         // 退避失敗時はネイティブ title を残す（安全側）
      return t;
    }
    return el.getAttribute('aria-label') || '';
  }
  function placeTip(x, y) {
    var vw = window.innerWidth, vh = window.innerHeight, r = tip.getBoundingClientRect();
    var px = x + 14, py = y + 16;
    if (px + r.width > vw - 8) px = x - r.width - 14;
    if (py + r.height > vh - 8) py = y - r.height - 16;
    tip.style.left = Math.max(6, px) + 'px';
    tip.style.top  = Math.max(6, py) + 'px';
  }
  function showTip(el, x, y) {
    var txt = tipText(el);
    if (!txt) { hideTip(); return; }
    tip.textContent = txt;                              // textContent のみ（innerHTML 不使用）
    tip.classList.add('on');
    placeTip(x, y);
  }
  function hideTip() { tip.classList.remove('on'); tipEl = null; clearTimeout(tipTimer); tipTimer = null; }
  wrap.addEventListener('pointerover', function (e) {
    var el = e.target && e.target.closest ? e.target.closest(TIP_SEL) : null;
    if (!el || el === tipEl) return;
    tipEl = el;
    var x = e.clientX, y = e.clientY;
    clearTimeout(tipTimer);
    tipTimer = setTimeout(function () { if (tipEl === el) showTip(el, x, y); }, 90);   // 約90ms＝ほぼ即時
  });
  wrap.addEventListener('pointermove', function (e) {
    if (!tip.classList.contains('on') || !tipEl) return;
    var el = e.target && e.target.closest ? e.target.closest(TIP_SEL) : null;
    if (el === tipEl) placeTip(e.clientX, e.clientY); else hideTip();
  });
  wrap.addEventListener('pointerout', function (e) {
    var to = e.relatedTarget;
    if (to && tipEl && tipEl.contains(to)) return;
    hideTip();
  });
  wrap.addEventListener('scroll', hideTip, { passive: true });
  wrap.addEventListener('pointerdown', hideTip);

  // ── ズーム（CSS zoom・0.5〜2.0・非保存） ──
  var Z_MIN = 0.5, Z_MAX = 2.0;
  var zSupported = !!(window.CSS && CSS.supports && CSS.supports('zoom', '2'));
  function clampZ(z) { return Math.max(Z_MIN, Math.min(Z_MAX, z)); }
  function setZoom(z) {
    z = clampZ(z);
    var t = centerTime();                               // 変更前の中央時刻を保持
    board.style.zoom = (z === 1) ? '' : String(z);
    scrollToTime(t);                                    // 同じ時刻を中央に維持（焦点保持）
    var lv = document.getElementById('ovZoomLv');
    if (lv) lv.textContent = Math.round(z * 100) + '%';
    // 比較シェルが左右の倍率を揃えるための通知（単独表示では未設定＝何も起きない）
    try { if (window.OVLINK && typeof window.OVLINK.onZoom === 'function') window.OVLINK.onZoom(z); } catch (e) {}
  }
  function dist(a, b) { var dx = a.x - b.x, dy = a.y - b.y; return Math.sqrt(dx * dx + dy * dy); }
  function wireZoom() {
    var zc = document.getElementById('ovZoom');
    if (!zSupported) { if (zc) zc.style.display = 'none'; return; }   // 非対応ブラウザは UI ごと隠す
    wrap.style.touchAction = 'pan-x pan-y';             // 1本指スクロールは維持・2本指はこちらで処理
    var zi = document.getElementById('ovZoomIn'), zo = document.getElementById('ovZoomOut'), zl = document.getElementById('ovZoomLv');
    if (zi) zi.addEventListener('click', function () { setZoom(zoomVal() + 0.1); });
    if (zo) zo.addEventListener('click', function () { setZoom(zoomVal() - 0.1); });
    if (zl) zl.addEventListener('click', function () { setZoom(1); });
    wrap.addEventListener('wheel', function (e) {       // ctrl+wheel（トラックパッド/マウス）
      if (!e.ctrlKey) return;
      e.preventDefault();
      setZoom(zoomVal() * (e.deltaY < 0 ? 1.08 : 0.926));
    }, { passive: false });
    var pts = {}, baseDist = 0, baseZ = 1;              // 2本指ピンチ（Pointer Events）
    wrap.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'touch') return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pts);
      if (ids.length === 2) { baseDist = dist(pts[ids[0]], pts[ids[1]]); baseZ = zoomVal(); }
    });
    wrap.addEventListener('pointermove', function (e) {
      if (!pts[e.pointerId]) return;
      pts[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pts);
      if (ids.length === 2 && baseDist > 0) { e.preventDefault(); setZoom(baseZ * dist(pts[ids[0]], pts[ids[1]]) / baseDist); }
    }, { passive: false });
    function up(e) { delete pts[e.pointerId]; baseDist = 0; }
    wrap.addEventListener('pointerup', up);
    wrap.addEventListener('pointercancel', up);
    wrap.addEventListener('gesturestart', function (e) { e.preventDefault(); });   // iOS ページズーム競合抑止
    wrap.addEventListener('gesturechange', function (e) { e.preventDefault(); });
  }
  // 印刷は @media print の zoom:1!important で等倍化。画面のズームは印刷後に復元する。
  var zSave = null;
  window.addEventListener('beforeprint', function () { zSave = board.style.zoom; board.style.zoom = ''; });
  window.addEventListener('afterprint', function () { if (zSave) { board.style.zoom = zSave; zSave = null; } });

  // ── 比較シェル用 API（同一オリジンの overview-compare.html から呼ぶ） ──
  window.OVLINK = {
    role: ROLE,
    centerTime: centerTime,
    scrollToTime: scrollToTime,
    centerDay: centerDay,
    scrollToDay: scrollToDay,
    domLo: domLo,
    setZoom: setZoom,
    getZoom: zoomVal
  };

  // ── 起動 ──
  function boot() { wireSwitch(); wireZoom(); applyIncomingTime(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
