'use strict';

/* ════════════════════════════════════════════════════════════════
   職員マスタ 2026-11-06.2
   ・算出／日付正規化／CSV は staff-master-calc.js（window.StaffCalc）が正本。
   ・端末に残すのは接続設定とUI状態だけ（stfm_*）。業務データは残さない。
   ・添付書類（filesJson）はサーバー専用列。保存ペイロード・書出・取込には載せない。
   ════════════════════════════════════════════════════════════════ */

/* 画面の中の窓（su-dialog.js）が読めなかった時の受け口（2026-11-12）。ブラウザの窓に落とし、呼ぶ側と同じ約束（Promise）で答える。
   この画面は CSP で直書きのスクリプトを置かないため、体重管理の HTML の受け口と同じ中身をここに置く */
if (!window.SUDialog) window.SUDialog = {
  alert: function (m) { try { window.alert(m); } catch (_) { /* 何もしない */ } return Promise.resolve(); },
  confirm: function (m) { var r = false; try { r = !!window.confirm(m); } catch (_) { /* 何もしない */ } return Promise.resolve(r); },
  busy: function () { return false; },
  idle: function () { return Promise.resolve(); }
};
/* 画面の中の窓が出ている間に届いた一覧・委員会の応答は、窓が全部閉じて答えの後の処理が終わってから当てる（2026-11-12・仮置き）。
   ブラウザの窓と違い、答えを待つ間も応答の処理は動くため、窓の前に掴んだ行・外部委員の一覧が入れ替わり、答えの後の保存が
   新しい版（rev・committeesAt）に古い中身を載せて送られる（他の端末の変更を黙って消す）。窓が出ていない時は今までどおりすぐ当てる */
function smAfterDialog_(v) {
  try {
    if (window.SUDialog && typeof window.SUDialog.busy === 'function' && window.SUDialog.busy()) {
      return window.SUDialog.idle().then(function () { return v; });
    }
  } catch (e) { /* 判定できない時は今までどおりすぐ当てる */ }
  return v;
}

var BUILD = '2026-11-06.2';
var DEVICE_KEY = 'su_device_role';
var CFG_KEY = 'stfm_cfg';
/* 接続先は https の GAS だけ。127.0.0.1 は動作検証用のローカル模擬APIを許すため（インターネット側からは到達しない） */
var URL_OK_RE = /^(https:\/\/|http:\/\/127\.0\.0\.1[:\/])/;
var UI_KEYS = {
  scr: 'stfm_scr', filter: 'stfm_filter', sort: 'stfm_sort', sortDir: 'stfm_sortDir',
  dashPeriod: 'stfm_dashPeriod', dashYear: 'stfm_dashYear', dashFrom: 'stfm_dashFrom',
  dashTo: 'stfm_dashTo', asOf: 'stfm_asof',
  /* 委員会（2026-09-22.1）。残すのは「どの委員会を開いていたか」と「列を出すか」だけ＝画面の状態。
     cmtView は委員会タブの表に出す列の区分（2026-09-22.6）。どれも画面の状態だけで、
     氏名・記録・トークン等の業務データと個人情報は1文字も保存しない */
  cmtSel: 'stfm_cmtSel', cmtCol: 'stfm_cmtCol', cmtView: 'stfm_cmtView',
  /* 必要書類と開催の条件を開いているか（2026-11-06）。'1' か '0' だけ。画面の状態だけ */
  cmtDocs: 'stfm_cmtDocs',
  /* 初回の案内を出しているか（2026-10-11）。'1' の間だけ出す。画面の状態だけ */
  wiz: 'stfm_wiz'
};
var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
var MAX_ROWS_PER_SAVE = 200;

/* ── 小道具 ───────────────────────────────────────────── */
function $(id) { return document.getElementById(id); }
function txt(v) { return (v === null || v === undefined) ? '' : String(v); }

/* DOM は必ず createElement / textContent で組む（HTML文字列の代入はしない） */
function h(tag, opt, kids) {
  var n = document.createElement(tag), k, v;
  if (opt) {
    for (k in opt) {
      if (!Object.prototype.hasOwnProperty.call(opt, k)) continue;
      v = opt[k];
      if (v === null || v === undefined || v === false) continue;
      if (k === 'text') { n.textContent = txt(v); }
      else if (k === 'cls') { n.className = txt(v); }
      else if (k === 'val') { n.value = txt(v); }
      else if (k.indexOf('on') === 0 && typeof v === 'function') { n.addEventListener(k.slice(2), v); }
      else if (v === true) { n.setAttribute(k, ''); }
      else { n.setAttribute(k, txt(v)); }
    }
  }
  if (kids !== null && kids !== undefined) {
    (Array.isArray(kids) ? kids : [kids]).forEach(function (c) {
      if (c === null || c === undefined || c === false) return;
      n.appendChild(typeof c === 'object' ? c : document.createTextNode(txt(c)));
    });
  }
  return n;
}
function clearNode(n) { if (n) n.replaceChildren(); }

function toast(msg) {
  var t = $('toast');
  t.textContent = txt(msg);
  t.classList.add('on');
  if (toast._t) clearTimeout(toast._t);
  toast._t = setTimeout(function () { t.classList.remove('on'); }, 2600);
}

/* 3状態の表示（読み込み中／エラー／空／通常メッセージ） */
function setState(id, kind, title, detail, actionLabel, actionFn) {
  var box = $(id);
  if (!box) return;
  clearNode(box);
  box.className = 'state' + (kind ? ' ' + kind : '');
  if (!kind && !title) { box.hidden = true; return; }
  box.hidden = false;
  if (title) box.appendChild(h('b', { text: title }));
  if (detail) box.appendChild(h('p', { text: detail }));
  if (actionLabel && actionFn) {
    box.appendChild(h('p', null, h('button', { type: 'button', cls: 'btn', onclick: actionFn, text: actionLabel })));
  }
}

/* ── 計算モジュール ───────────────────────────────────── */
function SC() { return window.StaffCalc; }
function labelOf(group, code) {
  var E = (SC() && SC().ENUMS) || {};
  var g = E[group] || {};
  var c = txt(code);
  if (!c) return '';
  if (g[c]) return txt(g[c]);
  /* calc.js が差し替え（setEnums）を持たない版でも、サーバーから来た名前で出す。
     どちらにも無ければ従来どおりコードをそのまま返す */
  return txt(serverEnumLabel(group, c) || c);
}
function enumPairs(group) {
  var E = (SC() && SC().ENUMS) || {};
  var g = E[group] || {};
  var out = [], k;
  for (k in g) { if (Object.prototype.hasOwnProperty.call(g, k)) out.push([k, txt(g[k])]); }
  return out;
}
function fieldLabel(k) {
  var L = (SC() && SC().LABELS) || {};
  return txt(L[k] || FALLBACK_LABELS[k] || k);
}
var FALLBACK_LABELS = {
  id: '職員ID', legacyNo: '職員No', name: '氏名', kana: 'フリガナ', birthDate: '生年月日',
  gender: '性別', phone: '電話', address: '住所', emergencyJson: '緊急連絡先',
  employmentType: '雇用区分', jobTitle: '職種', position: '役職', siteFacility: '施設',
  siteVisit: '訪問', siteDay: '通所', siteCm: '居宅', primarySite: '主たる事業所',
  workStyle: '勤務形態', hireDate: '入職日', retireDate: '退職日', onLeave: '休職',
  careStartDate: '介護就職', qualsJson: '資格', empInsNo: '雇用保険番号', note: '備考',
  siteRatiosJson: '兼務比率', committeesJson: '所属委員会', sitesJson: '所属（足した区分）', filesJson: '添付書類'
};

/* ── 列の型 ──────────────────────────────────────────── */
var BOOL_FIELDS = ['siteFacility', 'siteVisit', 'siteDay', 'siteCm', 'onLeave'];
var ARR_FIELDS = ['qualsJson', 'emergencyJson', 'committeesJson'];
var STR_FIELDS = ['legacyNo', 'name', 'kana', 'birthDate', 'gender', 'phone', 'address',
  'employmentType', 'jobTitle', 'position', 'primarySite', 'workStyle', 'hireDate',
  'retireDate', 'careStartDate', 'note'];

function truthy(v) {
  if (v === true) return true;
  if (v === 1) return true;
  if (typeof v === 'string') { return ['true', '1', 'yes', '○', '◯', 'TRUE'].indexOf(v.trim()) >= 0; }
  return false;
}
function toArr(v) {
  if (Array.isArray(v)) return v.slice();
  if (typeof v === 'string' && v.trim()) {
    try { var a = JSON.parse(v); return Array.isArray(a) ? a : []; } catch (e) { return []; }
  }
  return [];
}
function normRow(raw) {
  var r = {
    id: txt(raw && raw.id), rev: Number(raw && raw.rev) || 0,
    updatedAt: txt(raw && raw.updatedAt), updatedBy: txt(raw && raw.updatedBy)
  };
  STR_FIELDS.forEach(function (k) { r[k] = txt(raw ? raw[k] : ''); });
  BOOL_FIELDS.forEach(function (k) { r[k] = truthy(raw ? raw[k] : false); });
  ARR_FIELDS.forEach(function (k) { r[k] = toArr(raw ? raw[k] : null); });
  /* 添付書類の目録。サーバーだけが書き換える列なので ARR_FIELDS には入れない
     （collectForm・diffFields・EXPORT_COLS・取込の対応表のどれにも載せない） */
  r.filesJson = toArr(raw ? raw.filesJson : null);
  /* 兼務比率。所属の正は真偽4列で、こちらは表示・保存のためだけに持つ（集計には使わない） */
  r.siteRatiosJson = toRatioObj(raw ? raw.siteRatiosJson : null);
  /* 足した区分の所属（2026-12-06）。形の違う値は落とす。受け口が古い版の時は空 */
  r.sitesJson = toArr(raw ? raw.sitesJson : null).filter(function (c, i, a) { return typeof c === 'string' && /^x[a-z0-9]{6}$/.test(c) && a.indexOf(c) === i; });
  return r;
}

/* 兼務比率を {facility:20, visit:80} の形にそろえる。知らないキー・数にできない値は落とす。
   並びは SITE_UI の順で作るので、JSON.stringify で比べられる（未保存の判定に使う） */
function toRatioObj(v) {
  var src = v, out = {}, i, n;
  if (typeof src === 'string') {
    if (!src.trim()) return out;
    try { src = JSON.parse(src); } catch (e) { return out; }
  }
  if (!src || typeof src !== 'object' || Array.isArray(src)) return out;
  /* 並びは SITE_UI の順、その後に欄のまだ無い足した区分（法人設定を読む前に読んだ行でも、足した区分の比率を落とさない） */
  var codes = SITE_UI.map(function (s) { return s.code; });
  Object.keys(src).sort().forEach(function (c) { if (/^x[a-z0-9]{6}$/.test(c) && codes.indexOf(c) < 0) codes.push(c); });
  for (i = 0; i < codes.length; i++) {
    if (!Object.prototype.hasOwnProperty.call(src, codes[i])) continue;
    n = Number(src[codes[i]]);
    if (!isFinite(n)) continue;
    n = Math.round(n);
    /* 0〜100 の外は 0/100 へ丸めずに落とす（算出モジュールと同じ扱い）。
       100 に丸めると合計がちょうど100になり、値がおかしいことに誰も気づけなくなる */
    if (n < 0 || n > 100) continue;
    out[codes[i]] = n;
  }
  return out;
}

function sameVal(a, b, key) {
  /* 兼務比率は素のオブジェクト。文字にすると常に同じに見えるので、そろえてから比べる */
  if (key === 'siteRatiosJson') return JSON.stringify(toRatioObj(a)) === JSON.stringify(toRatioObj(b));
  /* 資格は並び順と空の取得日をそろえてから比べる（開いた直後に未保存扱いにしないため） */
  if (key === 'qualsJson' && SC() && typeof SC().normQuals === 'function') {
    return JSON.stringify(SC().normQuals(a)) === JSON.stringify(SC().normQuals(b));
  }
  /* 所属委員会も並びをマスタ順にそろえてから比べる（同じ理由） */
  if (key === 'committeesJson') return JSON.stringify(cmtNormList(a)) === JSON.stringify(cmtNormList(b));
  /* 足した区分の所属は並びを問わない（開いた直後に未保存扱いにしないため） */
  if (key === 'sitesJson') return JSON.stringify(xSitesOf({ sitesJson: a }).sort()) === JSON.stringify(xSitesOf({ sitesJson: b }).sort());
  if (Array.isArray(a) || Array.isArray(b)) return JSON.stringify(a || []) === JSON.stringify(b || []);
  if (typeof a === 'boolean' || typeof b === 'boolean') return !!a === !!b;
  return txt(a) === txt(b);
}

/* ── 画面の状態（メモリのみ） ─────────────────────────── */
var ST = {
  rows: [], byId: {}, loaded: false, loading: false, ver: 0,
  screen: 'list', filter: 'active', sort: 'kana', sortDir: 'asc', q: '',
  asOf: '', dashPeriod: 'fy', dashYear: 0, dashFrom: '', dashTo: '',
  bulk: false, dirty: {}, conflicts: {},
  detail: null, imp: null, busy: false,
  /* caps: ping が返す「サーバーが持っている機能」。null＝まだ確かめられていない */
  caps: null, capsRetried: false, filesBusy: false,
  /* authOk: 合言葉が通ったか（初回の案内の2段目・2026-10-11）。疎通確認（ping）は合言葉を見ないので別に持つ */
  authOk: false,
  /* live: 接続先・合言葉の無い端末で、ログインだけで新しい保存先を使える（SUStf.liveReady・2026-11-08 代表者「端末ごとの設定を極限までなくす」）。
     liveTried: その確かめを起動の後に1回だけ行ったか（端末には残さない） */
  live: false, liveTried: false,
  /* enums: サーバー（meta.enumsJson）の選択肢。null＝まだ取れていない＝calc.js の既定値で動く
     enumsAt: 選択肢を最後に保存した時刻（サーバーの目印）。null＝受け取れていない＝突き合わせを求めない */
  enums: {}, enumUsage: {}, enumsAt: null, enumDraft: null, enumBusy: false,
  /* dropFile: 落としたファイルを「ファイルを選ぶ」欄へ移せない端末のための控え（端末には残さない） */
  dropFile: null,
  /* 委員会（2026-09-22.1）。マスタと集計は calc.js が正本。ここは外部委員と画面の状態だけ持つ。
     cmtAt: setCommittees の後勝ち防止に使う目印（委員会だけの更新時刻。空文字＝まだ一度も保存
            されていない＝これも正しい値なので、そのまま expect に載せる。全体版の ver は使わない。
            ver は職員を1名保存しただけでも進み、誰も委員会を触っていなくても競合になるため）
     cmtLoaded: サーバーから委員会を取れているか。false のまま外部委員を足すと、サーバーにいる
            外部委員を空で全置換して消す。取れるまで編集させない（cmtWhyNoEdit で止める）
     cmtOpen: 開いている（構成図を行の直下に出している）委員会。cmtSel は「次に開く時の既定」として
            端末に残すが、開いているかどうかは端末に残さない（2026-09-22.4）
     cmtAuto: 表を初めて描けた時に一度だけ既定の委員会を開くための印 */
  cmtSel: '', cmtAt: '', cmtLoaded: false, cmtExternals: {}, cmtBusy: false, cmtCol: false,
  /* 委員会タブの表に出す列（2026-09-22.6）。既定は両方オン＝2026-09-22.5 と同じ見え方で始まる */
  cmtReq: true, cmtOrg: true,
  cmtOpen: '', cmtAuto: false,
  /* 必要書類と開催の条件の開閉（2026-11-06）。cmtServerCodes: サーバーが返した委員会の code（返さなければ null）*/
  cmtDocsOpen: false, cmtServerCodes: null,
  /* 読み直し待ち（2026-09-23.8）。書けたか分からない送信の後は、一覧を読み直すまで同じ送信を止める。
     listOkAt: 最後に成功した一覧の読み込みを【始めた】時刻（ms）。listOkN: 成功した回数（ボタンで読めたかの判定）
     impHold: CSV の試算を止める期限。この時刻以降に始めた読み込みが成功したら外す（0＝止めていない）
     fileHold: 書類の追加を止めている職員。{ 職員ID: { at: 期限, known: 送る前の書類ID, name, kind, size } }
     impBusy: CSV の取り込みを送っている途中（試算を止める） */
  listOkAt: 0, listOkN: 0, impHold: 0, fileHold: {}, impBusy: false
};

function asOfDate() { return ST.asOf || SC().today(); }
function jpDate(d) {
  var m = DATE_RE.exec(txt(d));
  return m ? txt(d).replace(/-/g, '/') : txt(d);
}
function statusInfo(row) {
  var s = SC().statusOf(row, asOfDate());
  if (s === 'retired') return { k: s, mark: '○', text: '退職済' + (row.retireDate ? '（' + jpDate(row.retireDate) + '）' : '') };
  if (s === 'retiring') return { k: s, mark: '●', text: '在職（退職予定 ' + jpDate(row.retireDate) + '）' };
  if (s === 'leave') return { k: s, mark: '◐', text: '休職' };
  return { k: 'active', mark: '●', text: '在職' };
}

/* ── localStorage（UI状態と接続設定だけ） ───────────────── */
function lsGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function lsSet(key, val) { try { localStorage.setItem(key, txt(val)); } catch (e) { /* 保存できなくても動作は続ける */ } }
function pickAllowed(key, allowed, def) {
  var v = lsGet(key);
  return (v !== null && allowed.indexOf(v) >= 0) ? v : def;
}
function loadCfg() {
  var o = null;
  try { o = JSON.parse(lsGet(CFG_KEY) || '{}'); } catch (e) { o = null; }
  if (!o || typeof o !== 'object') o = {};
  return { url: txt(o.url), token: txt(o.token), by: txt(o.by) };
}
function saveCfg(patch) {
  var cur = loadCfg(), k;                     /* read-modify-write（他のキーを消さない） */
  for (k in patch) { if (Object.prototype.hasOwnProperty.call(patch, k) && patch[k] !== undefined) cur[k] = txt(patch[k]); }
  lsSet(CFG_KEY, JSON.stringify(cur));
}
/* 送れるか: この端末に接続先と合言葉がある、またはログインだけで新しい保存先を使える（ST.live）時 */
function cfgReady() { var c = loadCfg(); return (URL_OK_RE.test(c.url) && !!c.token) || ST.live === true; }
/* 接続先・合言葉の無い端末で、ログインだけで新しい保存先を使えるかを確かめる（2026-11-08 代表者「端末ごとの設定を極限までなくす」）。
   使える時は ST.live を立てる。部品が無い・分からない時は今までどおり（接続先の設定を求める） */
var liveProbeP = null;
function probeLive() {
  if (ST.live === true) return Promise.resolve(true);
  if (!(window.SUStf && typeof window.SUStf.liveReady === 'function')) return Promise.resolve(false);
  if (!liveProbeP) {
    liveProbeP = window.SUStf.liveReady().then(function (v) { ST.live = v === true; return ST.live; }, function () { return false; });
    liveProbeP.then(function () { liveProbeP = null; });
  }
  return liveProbeP;
}

/* ── 通信 ─────────────────────────────────────────────── */
function mkErr(msg, hint) {
  var e = new Error(msg);
  e.userMsg = msg;
  e.hint = hint || '';
  return e;
}
/* 職員に出す原因の文。画面が組んだ文（userMsg）だけを出し、それ以外の例外（英語の文など）は職員向けの一文に替えて、
   元の例外は不具合報告の記録（SUErrors.note）に1回だけ残す。通信の失敗は apiPost / apiPing が userMsg 付きにするので記録に流れない */
var ERR_SCREEN_MSG = '画面の処理がうまくいきませんでした';
function stfmNote_(e) {
  try {
    if (e && typeof e === 'object') { if (e.stfmNoted) return; e.stfmNoted = true; }
    if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('画面の処理の失敗', e, 'staff-master');
  } catch (_) { /* 記録できなくても画面の案内は出す */ }
}
function errText(e) {
  if (e && e.userMsg) return txt(e.userMsg);
  if (!e) return '';
  stfmNote_(e);
  return ERR_SCREEN_MSG;
}
function errHint(e) { return txt(e && e.hint) || '時間をおいてもう一度お試しください。続くときは設定画面で接続先URLと合言葉を確かめてください。'; }
/* 検証NGの明細（サーバーの detail）。何が引っかかったかを先頭5件（n 指定で先頭n件）だけ本文に足す */
function errDetail(e, n) {
  var a = (e && Array.isArray(e.detail)) ? e.detail : [];
  var head = a.slice(0, (typeof n === 'number' && n > 0) ? n : 5).map(function (x) { return txt(x); }).filter(Boolean);
  if (!head.length) return '';
  return ' 内訳: ' + head.join(' / ') + (a.length > head.length ? '（ほか ' + (a.length - head.length) + '件）' : '');
}
/* 途中まで書けた応答（ok:false・partial:true）か。保存できた分は画面に反映する */
function isPartial(e) { return !!(e && e.partial === true); }
function partialList(e, key) { return (e && Array.isArray(e[key])) ? e[key] : []; }
/* サーバーが保存を確定できたか確かめられなかった応答（2026-09-23.7。staff-api.gs の FLUSH_FAIL_MSG・2026-09-23.5〜）。
   書けているかもしれない＝「失敗しました」とも「保存しました」とも言わず、送り直しも促さない。
   ★文言はサーバーの FLUSH_FAIL_MSG と1文字も違えない（gas/tests/staff_flush_screen_test.js で照合）。
     ずれると見分けられず、書類の追加で同じ書類が2つ入る。 */
var FLUSH_FAIL_MSG = '保存を確定できたか確かめられませんでした。画面を開き直して、保存されているか確かめてください';
function isUnconfirmed(e) { return !!(e && e.unconfirmed === true); }
/* 使える応答を受け取れなかった（2026-09-23.8）。①応答が無く打ち切った ②通信に失敗した ③HTTP が成功でない
   ④応答を読めない・空だった。GAS の Web アプリは POST を処理してから結果を返す作りで、画面があきらめた後も
   サーバーの処理は続くことがある＝書けたか分からない。送る前に止めた時（接続先・合言葉が未設定）と、
   サーバーが断った時（ok:false）には付けない。 */
function isNoAnswer(e) { return !!(e && e.noAnswer === true); }
function markNoAnswer(e) { e.noAnswer = true; return e; }
/* 書けたかもしれない（確定を確かめられなかった／応答を受け取れなかった）＝送り直しを促さない */
function mayHaveWritten(e) { return isUnconfirmed(e) || isNoAnswer(e); }
/* 見出しに添える原因。応答を受け取れなかった時だけ（確定を確かめられなかった時は見出しそのものが原因） */
function unsureWhy(e) { return isNoAnswer(e) ? '（' + errText(e) + '）' : ''; }
/* 受付番号（2026-09-23.9。staff-api.gs の reqId・2026-09-23.9〜）。書く action にだけ付ける（サーバーの REQ_ACTIONS と同じ6つ）。
   ★ブラウザは接続が切れた後に同じ本文を黙って送り直すことがある。本文ごと同じ番号になるので、サーバーは2回目を
     実行せず1回目の応答を返す（新規登録・CSV取込・書類の追加が二重にならない）。
   ★人が押し直した時は apiPost がもう一度呼ばれる＝新しい番号になる。前の送信が入っていなかった時にちゃんと送れる。
   ★番号を知らない古いサーバーは reqId を読み飛ばす（今までどおり動く）。 */
var REQ_WRITE_ACTIONS = ['bulkSave', 'importRows', 'uploadFile', 'removeFile', 'setEnums', 'setCommittees', 'setCorp'];
/* 16進32文字。crypto が無い・使えない端末は時刻と Math.random から英数字32文字で作る
   （どちらもサーバーの /^[A-Za-z0-9_-]{16,64}$/ に合う） */
function newReqId() {
  try {
    var c = (typeof crypto !== 'undefined') ? crypto : null;
    if (c && typeof c.getRandomValues === 'function') {
      var a = c.getRandomValues(new Uint8Array(16)), s = '', i;
      for (i = 0; i < a.length; i++) s += (a[i] < 16 ? '0' : '') + a[i].toString(16);
      return s;
    }
  } catch (e) { /* 下の代替で作る */ }
  var out = Date.now().toString(36);
  while (out.length < 32) out += Math.floor(Math.random() * 4294967296).toString(36);
  return out.slice(0, 32);
}

/* ログインの証明（Supabase の access_token）を取り出す（2026-10-15・入居者マスタの rmAccessToken_ と同じ考え方）。
   職員マスタGAS（staff-api.gs の verifyEditor_）が確かめ、書いた人（職員の updatedBy・staff_bak・選択肢などの *By）を決める
   （画面が送る by は記録に使われない）。ログインの控えが端末に無ければ問い合わせずに ''。取り出せない・3秒で返らない時も ''
   （GAS は「未確認」と記録し、保存は止めない）。証明は書く要求の本文にだけ添え、端末・URL・記録には残さない */
var STFM_SESSION_RE = /^sb-[a-z0-9]+-auth-token$/;
function stfmHasLogin_() {
  try { for (var i = 0; i < localStorage.length; i++) if (STFM_SESSION_RE.test(localStorage.key(i) || '')) return true; } catch (e) { /* 読めない端末はログインなし */ }
  return false;
}
/* supabase-js と su-auth.js は使う時にだけ読み込む（職員マスタの起動を重くしない・入居者マスタの msAuthLoad_ と同じ形） */
function stfmAuthLoad_() {
  if (window.SUAuth) return Promise.resolve();
  function has(re) { return Array.prototype.some.call(document.scripts, function (s) { return re.test(s.getAttribute('src') || ''); }); }
  function load(src) {
    return new Promise(function (ok, ng) {
      var s = document.createElement('script'); s.src = src; s.async = true;
      s.onload = function () { ok(); }; s.onerror = function () { ng(new Error('load')); };
      document.head.appendChild(s);
    });
  }
  function wait(ready) {
    return new Promise(function (ok, ng) {
      var n = 0; (function tick() { if (ready()) return ok(); if (++n > 100) return ng(new Error('timeout')); setTimeout(tick, 100); })();
    });
  }
  var p = window.supabase ? Promise.resolve()
    : (has(/^supabase-js-/) ? wait(function () { return !!window.supabase; }) : load('supabase-js-2.112.4.js'));
  return p.then(function () {
    if (window.SUAuth) return null;
    return has(/^su-auth\.js/) ? wait(function () { return !!window.SUAuth; }) : load('su-auth.js?v=2026-11-21');
  });
}
function stfmAccessToken_() {
  if (!stfmHasLogin_()) return Promise.resolve('');
  var get = stfmAuthLoad_().then(function () { return (window.SUAuth && typeof window.SUAuth.client === 'function') ? window.SUAuth.client().auth.getSession() : null; })
    .then(function (r) { return (r && r.data && r.data.session && r.data.session.access_token) || ''; })['catch'](function () { return ''; });
  return Promise.race([get, new Promise(function (ok) { setTimeout(function () { ok(''); }, 3000); })]);
}

/* timeoutMs を渡すと待ち時間を変えられる（省略時は 45 秒。大きい添付だけ長く待たせる） */
function apiPost(action, body, timeoutMs) {
  /* 起動の段のどこかで落ちた画面は、選択肢や欄が組み立て途中のことがある。そのまま保存すると空の欄を「消した」として送り、
     性別・勤務形態などを消してしまうので、書く action は送らずに止める（読むのは今までどおり・2026-12-14 反証レビュー） */
  if (typeof ST !== 'undefined' && ST.bootFails && REQ_WRITE_ACTIONS.indexOf(action) >= 0) {
    return Promise.reject(mkErr('画面の準備が途中で止まったため、保存を止めています', 'この画面のままでは、何度押しても保存できません。画面を読み込み直してから入力し直してください。入力した内容は保存されていません。'));
  }
  var cfg = loadCfg(), payload = { action: action, token: cfg.token }, k;
  var noCfg = !URL_OK_RE.test(cfg.url) ? mkErr('接続先が設定されていません', '右上の歯車（設定）で接続先URLと合言葉を入れて保存してください。')
    : (!cfg.token ? mkErr('合言葉が設定されていません', '右上の歯車（設定）で合言葉を入れて保存してください。') : null);
  /* 接続先・合言葉の無い端末でも、ログインして新しい保存先で使える時（ST.live・SUStf.liveReady）は受け口へ送る（2026-11-08 代表者「端末ごとの設定を極限までなくす」）。
     途中で写しの期間へ戻っていた時・添付を Google へ送る時は Google へ送れないので、今までと同じ「接続先が設定されていません」にする */
  if (noCfg && !(ST.live === true && window.SUStf)) return Promise.reject(noCfg);
  if (body) { for (k in body) { if (Object.prototype.hasOwnProperty.call(body, k)) payload[k] = body[k]; } }
  /* 受付番号（REQ_WRITE_ACTIONS）。apiPost を呼ぶたびに新しい番号＝ブラウザの黙った送り直しだけが同じ番号になる */
  if (REQ_WRITE_ACTIONS.indexOf(action) >= 0) payload.reqId = newReqId();
  var ctl = (typeof AbortController === 'function') ? new AbortController() : null;
  var ms = Number(timeoutMs);
  if (!isFinite(ms) || ms <= 0) ms = 45000;
  var timer = 0;
  function arm() { timer = ctl ? setTimeout(function () { ctl.abort(); }, ms) : 0; }
  function send(p) {
    var opt = { method: 'POST', body: JSON.stringify(p), redirect: 'follow' };
    if (ctl) opt.signal = ctl.signal;
    /* 新しい保存先への切り替え（統合 0045・su-stf.js）。スイッチが切・部品が無い時は今までどおり Google へ（送り方は変えない） */
    function viaStf() {
      if (noCfg) return window.SUStf.send(p, function () { return Promise.reject(noCfg); }, { screen: 'staff-master', url: '', timeoutMs: ms });
      if (window.SUStf) return window.SUStf.send(p, function () { return fetch(cfg.url, opt); }, { screen: 'staff-master', url: cfg.url, timeoutMs: ms });
      return fetch(cfg.url, opt);
    }
    /* 添付書類の正本の切り替え（統合 0065・su-doc-live.js）。書類の置く・消すと一覧の書類の欄だけを、切り替えた後は新しい保存先で扱う。
       スイッチが切・部品が無い時は今までどおり（送り方は変えない） */
    if (window.SUDocLive) return window.SUDocLive.staff(p, viaStf, { timeoutMs: ms });
    return viaStf();
  }
  /* 書く action にだけログインの証明を添える（2026-10-15）。ログインの控えが無い端末は今までどおりすぐ送る。
     読む action は、ログインしている時だけ su-gas-auth.js で証明を添える（GAS が READ_ROLE_CHECK の時に役割を確かめる・代表者の決定 2026-10-29） */
  /* 打ち切りの時計: 読む action で証明を取る時は、証明を取った後に始める（待ち時間を減らさない・2026-10-29）。ほかは今までどおり先に始める */
  var viaAuth = REQ_WRITE_ACTIONS.indexOf(action) < 0 && !!window.SUGasAuth;
  if (!viaAuth) arm();
  var sent = (REQ_WRITE_ACTIONS.indexOf(action) >= 0 && stfmHasLogin_())
    ? stfmAccessToken_().then(function (at) { if (at) payload.accessToken = at; return send(payload); })
    : viaAuth ? window.SUGasAuth.addTo(payload).then(function (p) { arm(); return send(p); })
    : send(payload);
  return sent.then(function (res) {
    if (!res.ok) throw markNoAnswer(mkErr('サーバーが応答しませんでした（応答の番号 ' + res.status + '）', '通信環境を確かめ、時間をおいてもう一度お試しください。'));
    return res.text();
  }).then(function (t) {
    var d = null;
    try { d = JSON.parse(t); } catch (e) { throw markNoAnswer(mkErr('サーバーの応答を読み取れませんでした', '設定の接続先URLが、職員マスタの Google の受け口の URL（終わりが /exec）になっているか確かめてください。')); }
    if (!d || typeof d !== 'object') throw markNoAnswer(mkErr('サーバーの応答が空でした', '時間をおいてもう一度お試しください。'));
    if (d.ok !== true) {
      var ne = mkErr(txt(d.error) || 'サーバーが処理を断りました', '入力内容を見直すか、設定の合言葉を確かめてください。');
      if (Array.isArray(d.detail)) ne.detail = d.detail;            /* 検証NGの明細を呼び出し側へ渡す */
      if (d.partial === true) {                                     /* 途中まで書けている＝例外にせず反映させる */
        ne.partial = true;
        ne.ver = Number(d.ver) || 0;
        ne.applied = Array.isArray(d.applied) ? d.applied : [];
        ne.created = Array.isArray(d.created) ? d.created : [];
        ne.conflicts = Array.isArray(d.conflicts) ? d.conflicts : [];
        ne.warnings = Array.isArray(d.warnings) ? d.warnings : [];
        ne.by = txt(d.by);                                          /* 記録した「誰が」（2026-10-15・無ければ ''） */
        ne.hint = '保存できた分はこの画面に反映しました。残りは一覧を取り直してから送り直してください。';
      }
      /* 確定できたか分からない（partial で来ることもある）。入力や合言葉の誤りではないので案内を差し替える */
      if (txt(d.error) === FLUSH_FAIL_MSG) {
        ne.unconfirmed = true;
        ne.hint = 'サーバーに書けていることがあります。最新の状態を取り直して確かめてから、必要ならやり直してください。';
      }
      /* 同じ受付番号の送信をサーバーがまだ処理している（2026-09-23.9）。応答を受け取れなかった時と同じく、
         書けたか分からない＝あきらめた時刻から6分たつまで「入っていない」と言わない（recheckAfter が noAnswer を見る） */
      if (d.inProgress === true) {
        markNoAnswer(ne);
        ne.hint = 'サーバーが前の送信をまだ処理しています。しばらく待ってから一覧を読み直して、保存されているか確かめてください。';
      }
      throw ne;
    }
    return d;
  }).catch(function (e) {
    if (e && e.name === 'AbortError') {
      var ae = mkErr('応答がないため中断しました', '通信環境を確かめ、時間をおいてもう一度お試しください。保存の場合はサーバー側に入っていることがあるので、再読み込みで確かめてください。');
      ae.aborted = true;
      throw markNoAnswer(ae);
    }
    if (e && e.userMsg) throw e;
    throw markNoAnswer(mkErr('通信に失敗しました', '通信環境を確かめ、時間をおいてもう一度お試しください。'));
  }).then(function (d) {
    if (timer) clearTimeout(timer);
    return d;
  }, function (e) {
    if (timer) clearTimeout(timer);
    throw e;
  });
}

function apiPing() {
  var cfg = loadCfg();
  if (!URL_OK_RE.test(cfg.url)) {
    return Promise.reject(mkErr('接続先が設定されていません', '接続先URLを入れて保存してから、もう一度お試しください。'));
  }
  return fetch(cfg.url + (cfg.url.indexOf('?') >= 0 ? '&' : '?') + 'action=ping', { method: 'GET', redirect: 'follow' })
    .then(function (res) {
      if (!res.ok) throw mkErr('サーバーが応答しませんでした（応答の番号 ' + res.status + '）', '接続先URLが、管理者から受け取った職員マスタの Google の受け口の URL（終わりが /exec）か確かめてください。');
      return res.text();
    })
    .then(function (t) {
      var d = null;
      try { d = JSON.parse(t); } catch (e) { throw mkErr('応答を読み取れませんでした', '接続先URLが職員マスタの Google の受け口の URL（終わりが /exec）か確かめてください。続く時は管理者に、受け口の公開設定が「全員」になっているか確かめてもらってください。'); }
      if (!d || d.ok !== true) throw mkErr(txt(d && d.error) || '接続できませんでした', '接続先URLを確かめてください。続く時は管理者に、Google の受け口の公開設定を確かめてもらってください。');
      return d;
    })
    .catch(function (e) {
      if (e && e.userMsg) throw e;
      throw mkErr('接続できませんでした', '通信環境と接続先URLを確かめてください。');
    });
}

/* ── 端末ガード ───────────────────────────────────────── */
function applyDeviceGuard() {
  var blocked = false;
  try { blocked = localStorage.getItem(DEVICE_KEY) === 'field'; } catch (e) { blocked = false; }
  $('deviceBlock').classList.toggle('on', blocked);   /* su_device_role は読むだけ・書かない */
  return blocked;
}
/* 開いている間に用途が「現場用」に変わった時（別のタブの接続設定で変えた・別のアプリで変えてから「戻る」で戻った）も、
   読み込み直して起動の止めに任せる（2026-10-17 改善プロンプト第2弾の7・代表者の決定 B）。直す前は起動の時しか見ておらず、
   開いたままの画面では職員の一覧・書類・雇用保険番号の取得を続けられた。
   保存していない編集がある時は、止める画面だけ出して読み込み直さない（編集を黙って捨てない。読み込み直しは人の操作で）。 */
function onDeviceRoleChange_(e) {
  if (!e || (e.key !== DEVICE_KEY && e.key !== null)) return;
  var field = false;
  try { field = localStorage.getItem(DEVICE_KEY) === 'field'; } catch (x) { field = false; }
  if (!field || $('deviceBlock').classList.contains('on')) return;
  var dirty = hasUnsaved();
  applyDeviceGuard();
  if (!dirty) location.reload();
}
window.addEventListener('storage', function (e) { try { onDeviceRoleChange_(e); } catch (err) { /* 判定できない時は今のまま */ } });
window.addEventListener('pageshow', function (e) { try { if (e && e.persisted) onDeviceRoleChange_({ key: DEVICE_KEY }); } catch (err) { /* 同上 */ } });

/* ── 画面切替 ─────────────────────────────────────────── */
var SCREEN_IDS = { list: 'scr-list', detail: 'scr-detail', dash: 'scr-dash', io: 'scr-io', cmt: 'scr-cmt', settings: 'scr-settings' };
var SAVED_SCREENS = ['list', 'dash', 'io', 'cmt', 'settings'];   /* detail は保存しない */
var TAB_IDS = ['tabList', 'tabDash', 'tabIo', 'tabCmt', 'tabSet'];

async function showScreen(key) {
  if (!SCREEN_IDS[key]) key = 'list';
  /* 保存を送っている間は詳細を離れない（2026-09-23.8）。離れて別の方を開くと、届いた応答（新しい職員ID・
     確かめ待ち）がその方の画面に書き込まれ、次の「保存」で別の方の行を書き換える */
  if (ST.screen === 'detail' && key !== 'detail' && ST.detail && ST.detail.saving) {
    toast('保存中です。終わるまでお待ちください');
    return;
  }
  if (ST.screen === 'detail' && key !== 'detail') {
    var leaveMsg = confirmLeaveDetail();
    if (leaveMsg !== null && !(await window.SUDialog.confirm(leaveMsg))) return;
  }
  ST.screen = key;
  Object.keys(SCREEN_IDS).forEach(function (k) {
    $(SCREEN_IDS[k]).classList.toggle('on', k === key);
  });
  TAB_IDS.forEach(function (id) {
    var b = $(id), t = b.getAttribute('data-scr');
    var on = (t === key) || (key === 'detail' && t === 'list');
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  /* リンク（?scr=）で開いた最初の1回は、端末の控えを書かない（次に普通に開いた時の画面を変えない） */
  if (ST.fromLink && ST.fromLink === key) ST.fromLink = '';
  else { ST.fromLink = ''; if (SAVED_SCREENS.indexOf(key) >= 0) lsSet(UI_KEYS.scr, key); }
  if (key === 'dash') renderDash();
  /* 刷るものは毎回「一覧と構成員」に戻す（2026-09-22.6）。端末にも残さない＝
     前回の設定が残って、欠けた紙を実地指導に出してしまうことを防ぐ */
  if (key === 'cmt') { resetCmtPrintWhat(); renderCmt(); }
  window.scrollTo(0, 0);
}

/* 詳細を離れる前に聞く文を返す（聞かない時は null）。聞くのは呼ぶ側（showScreen）が画面の中の窓で行う（2026-11-12） */
function confirmLeaveDetail() {
  if (!ST.detail) return null;
  /* 登録を確かめている途中（2026-09-23.8）。離れると止めていた印も消える＝確かめる手順を先に伝える
     （職員IDを受け取った方は入力が未保存に見えないので、ここで聞かないと黙って離れてしまう） */
  var p = ST.detail.pending;
  if (p) {
    return ('この方が登録されたか、まだ確かめていません。移動すると、この画面の入力は消えます。\n'
      + '移動した後は、一覧で「再読み込み」を押してこの方がいるか確かめ、いない時だけ「＋ 新規」から入れ直してください'
      + (p.kind === 'create' && Date.now() < p.at ? '（いないと判断できるのは ' + hhmm(p.at) + ' 以降に読み込んだ時です）' : '')
      + '。確かめずに入れ直すと、同じ方が二重に登録されることがあります。\n移動しますか？');
  }
  if (!detailDirty()) return null;
  return '保存していない入力があります。破棄して移動しますか？';
}

/* ════════════════════════════════════════════════════════════════
   一覧
   ════════════════════════════════════════════════════════════════ */
var LIST_COLS = [
  { k: 'legacyNo', label: 'No', kind: 'num' },
  { k: 'name', label: '氏名（フリガナ）', kind: 'name' },
  { k: 'status', label: '状態', kind: 'status' },
  { k: 'primarySite', label: '事業所', kind: 'enum', enumKey: 'primarySite', edit: 'select' },
  { k: 'jobTitle', label: '職種', kind: 'text', edit: 'text' },
  { k: 'position', label: '役職', kind: 'text', edit: 'text' },
  { k: 'employmentType', label: '雇用区分', kind: 'enum', enumKey: 'employmentType', edit: 'select' },
  { k: 'workStyle', label: '勤務形態', kind: 'enum', enumKey: 'workStyle', edit: 'select' },
  { k: 'hireDate', label: '入職日', kind: 'date', edit: 'date' },
  { k: 'retireDate', label: '退職日', kind: 'date', edit: 'date' },
  { k: 'onLeave', label: '休職', kind: 'bool', edit: 'check' },
  { k: 'tenure', label: '勤続', kind: 'calc' },
  { k: 'quals', label: '資格', kind: 'quals' },
  /* 委員会は既定で出さない（off）。「委員会の列を出す」で切り替える（2026-09-22.1） */
  { k: 'committees', label: '委員会', kind: 'cmt', off: true },
  { k: 'note', label: '備考', kind: 'text', edit: 'text' }
];
/* いま出す列。off の列は切り替えが入の時だけ並べる（既存の列の並びは変えない） */
function visibleCols() {
  return LIST_COLS.filter(function (c) { return !c.off || ST.cmtCol; });
}
var SORT_OF_COL = { legacyNo: 'no', name: 'kana', hireDate: 'hire', retireDate: 'retire', primarySite: 'office' };
/* 一括編集で日付として直すセル（詳細フォームと同じく西暦・和暦のどちらでも打てる） */
var DATE_COL_KEYS = {};
LIST_COLS.forEach(function (c) { if (c.edit === 'date') DATE_COL_KEYS[c.k] = true; });

function buildListHead() {
  var tr = h('tr');
  visibleCols().forEach(function (c) {
    var sortKey = SORT_OF_COL[c.k];
    var th = h('th', { scope: 'col', cls: (c.kind === 'name' ? 'cname' : '') });
    if (sortKey) {
      var dir = (ST.sort === sortKey) ? (ST.sortDir === 'asc' ? '▲' : '▼') : '';
      th.setAttribute('aria-sort', ST.sort === sortKey ? (ST.sortDir === 'asc' ? 'ascending' : 'descending') : 'none');
      th.appendChild(h('button', {
        type: 'button', cls: 'sortb', text: c.label + (dir ? ' ' + dir : ''),
        'aria-label': c.label + 'で並べ替え',
        onclick: function () { toggleSort(sortKey); }
      }));
    } else {
      th.textContent = c.label;
    }
    tr.appendChild(th);
  });
  var head = $('listHead');
  clearNode(head);
  head.appendChild(tr);
}

function toggleSort(key) {
  if (ST.sort === key) ST.sortDir = (ST.sortDir === 'asc' ? 'desc' : 'asc');
  else { ST.sort = key; ST.sortDir = 'asc'; }
  lsSet(UI_KEYS.sort, ST.sort); lsSet(UI_KEYS.sortDir, ST.sortDir);
  buildListHead();
  renderList();
}

function sortedRows() {
  var key = ST.sort, dir = (ST.sortDir === 'desc') ? -1 : 1;
  var arr = ST.rows.slice();
  arr.sort(function (a, b) {
    var x = '', y = '';
    if (key === 'no') { x = padNo(a.legacyNo); y = padNo(b.legacyNo); }
    else if (key === 'hire') { x = txt(a.hireDate); y = txt(b.hireDate); }
    else if (key === 'retire') {
      /* 退職日の無い方（在職中）は、昇順でも降順でも最後に置く。
         空文字をそのまま比べると昇順で先頭に来てしまい、退職者を古い順に見たい時に邪魔になる */
      var ra = txt(a.retireDate), rb = txt(b.retireDate);
      if (ra && !rb) return -1;
      if (!ra && rb) return 1;
      x = ra; y = rb;
    }
    else if (key === 'office') { x = labelOf('primarySite', a.primarySite); y = labelOf('primarySite', b.primarySite); }
    else { x = SC().normKana(a.kana || a.name); y = SC().normKana(b.kana || b.name); }
    if (x === y) return txt(a.id) < txt(b.id) ? -1 : 1;
    return (x < y ? -1 : 1) * dir;
  });
  return arr;
}
function padNo(v) {
  var s = txt(v).trim();
  return /^\d+$/.test(s) ? ('00000000' + s).slice(-8) : ('zzzz' + s);
}

function cellValue(row, col) {
  var d = ST.dirty[row.id];
  if (d && Object.prototype.hasOwnProperty.call(d, col.k)) return d[col.k];
  return row[col.k];
}

function qualsText(row) {
  var arr = toArr(row.qualsJson);
  if (!arr.length) return '';
  return arr.map(function (q) { return labelOf('qualCodes', q && q.code); }).filter(Boolean).join('・');
}
function tenureText(row) {
  var t = SC().tenure(row.hireDate, row.retireDate, asOfDate());
  return (t && t.text) ? t.text : '—';
}

function buildRow(row) {
  var tr = h('tr', { 'data-id': row.id });
  visibleCols().forEach(function (col) {
    var td = h('td', { 'data-f': col.k, cls: (col.kind === 'name' ? 'cname' : (col.kind === 'num' ? 'num' : '')) });
    if (col.kind === 'name') {
      td.appendChild(h('button', {
        type: 'button', cls: 'namebtn', text: txt(row.name) || '（氏名未入力）',
        onclick: function (ev) { ev.stopPropagation(); openDetail(row.id); }
      }));
      if (row.kana) td.appendChild(h('div', { cls: 'kana', text: row.kana }));
    } else if (col.kind === 'status') {
      var si = statusInfo(mergedRow(row.id));
      td.appendChild(h('span', { text: si.mark + ' ' + si.text }));
    } else if (col.kind === 'calc') {
      td.textContent = tenureText(row);
    } else if (col.kind === 'quals') {
      td.textContent = qualsText(row);
    } else if (col.kind === 'cmt') {
      td.textContent = cmtRowText(row);
    } else if (ST.bulk && col.edit) {
      td.appendChild(buildCellEditor(row, col));
    } else {
      td.textContent = viewText(row, col);
    }
    tr.appendChild(td);
  });
  if (!ST.bulk) {
    tr.addEventListener('click', function () { openDetail(row.id); });
  }
  markRowState(tr, row.id);
  return tr;
}

function viewText(row, col) {
  var v = cellValue(row, col);
  if (col.kind === 'enum') return labelOf(col.enumKey, v);
  if (col.kind === 'date') return v ? jpDate(v) : '';
  if (col.kind === 'bool') return v ? '◐ 休職' : '';
  return txt(v);
}

function buildCellEditor(row, col) {
  var v = cellValue(row, col), el;
  var lab = col.label + '・' + (txt(row.name) || row.id);
  if (col.edit === 'select') {
    el = h('select', { 'data-f': col.k, 'aria-label': lab });
    el.appendChild(h('option', { value: '' }, '—'));
    choicePairs(col.enumKey).forEach(function (p) { el.appendChild(h('option', { value: p[0] }, p[1])); });
    addKeptOption(el, col.enumKey, v);        /* 「非表示」の値でも欄から消さない */
    el.value = txt(v);
  } else if (col.edit === 'date') {
    el = h('input', {
      type: 'text', 'data-f': col.k, 'aria-label': lab, autocomplete: 'off',
      placeholder: '2026-09-10 / R8.9.10'
    });
    el.value = txt(v);
    setCellDateTitle(el);
  } else if (col.edit === 'check') {
    el = h('input', { type: 'checkbox', 'data-f': col.k, 'aria-label': lab });
    el.checked = !!v;
  } else {
    el = h('input', { type: 'text', 'data-f': col.k, 'aria-label': lab, autocomplete: 'off' });
    el.value = txt(v);
  }
  return el;
}

/* 日付セルの読み下しは title に入れる（表の行の高さを変えないため） */
function setCellDateTitle(el) {
  var w = warekiOf(el.value);
  if (w) el.setAttribute('title', w); else el.removeAttribute('title');
}

function mergedRow(id) {
  var r = ST.byId[id] || {}, m = {}, k;
  for (k in r) { if (Object.prototype.hasOwnProperty.call(r, k)) m[k] = r[k]; }
  var d = ST.dirty[id] || {};
  for (k in d) { if (Object.prototype.hasOwnProperty.call(d, k)) m[k] = d[k]; }
  return m;
}

/* m は「保存後にその行がどうなるか」・d は未保存の変更（無ければ既定値の検査はしない） */
function rowErrors(m, d) {
  var errs = {};
  if (d && Object.prototype.hasOwnProperty.call(d, 'hireDate') && !txt(m.hireDate)) {
    errs.hireDate = '入職日は空にできません';   /* 黙って送らずに止める（原則4・空上書き保護） */
  }
  ['hireDate', 'retireDate', 'careStartDate', 'birthDate'].forEach(function (f) {
    if (m[f] && !DATE_RE.test(txt(m[f]))) errs[f] = '日付は 2025-04-01 の形で入れてください';
  });
  if (m.hireDate && m.retireDate && !errs.hireDate && !errs.retireDate && txt(m.retireDate) < txt(m.hireDate)) {
    errs.retireDate = '退職日が入職日より前です';
  }
  if (m.birthDate && m.hireDate && !errs.birthDate && !errs.hireDate && txt(m.hireDate) <= txt(m.birthDate)) {
    errs.hireDate = '入職日は生年月日より後にしてください';
  }
  return errs;
}

function markRowState(tr, id) {
  var d = ST.dirty[id] || {};
  var errs = rowErrors(mergedRow(id), d);
  Array.prototype.forEach.call(tr.children, function (td) {
    var f = td.getAttribute('data-f');
    var isDirty = Object.prototype.hasOwnProperty.call(d, f);
    td.classList.toggle('dirty', isDirty && !errs[f]);
    td.classList.toggle('cellerr', !!errs[f]);
    if (errs[f]) td.setAttribute('title', errs[f]); else td.removeAttribute('title');
    if (isDirty && !td.querySelector('.mk')) {
      td.appendChild(h('span', { cls: 'mk', 'aria-label': '変更あり', title: '変更あり', text: ' ✎' }));
    } else if (!isDirty) {
      var mk = td.querySelector('.mk');
      if (mk) mk.remove();
    }
  });
  tr.classList.toggle('conflict', !!ST.conflicts[id]);
}

function renderList() {
  var body = $('listBody');
  clearNode(body);
  if (!ST.loaded && !ST.rows.length) { applyFilter(); return; }
  var frag = document.createDocumentFragment();
  sortedRows().forEach(function (r) { frag.appendChild(buildRow(r)); });
  body.appendChild(frag);
  Object.keys(ST.conflicts).forEach(function (id) { showConflictRow(id); });
  markActRows();
  applyFilter();
  updateBulkBar();
}

function applyFilter() {
  var q = SC().normKana(SC().normName(ST.q));
  var body = $('listBody');
  var shown = 0, counts = { all: 0, active: 0, retired: 0 };
  ST.rows.forEach(function (r) {
    var st = SC().statusOf(mergedRow(r.id), asOfDate());
    counts.all++;
    if (st === 'retired') counts.retired++; else counts.active++;
  });
  Array.prototype.forEach.call(body.children, function (tr) {
    if (tr.classList.contains('cexp')) return;
    var id = tr.getAttribute('data-id');
    var row = ST.byId[id];
    if (!row) return;
    var st = SC().statusOf(mergedRow(id), asOfDate());
    var okFilter = (ST.filter === 'all') || (ST.filter === 'retired' ? st === 'retired' : st !== 'retired');
    var hay = SC().normKana(SC().normName(txt(row.name) + txt(row.kana) + txt(row.jobTitle)));
    var okQ = !q || hay.indexOf(q) >= 0;
    var vis = okFilter && okQ;
    tr.hidden = !vis;
    var next = tr.nextElementSibling;
    if (next && next.classList.contains('cexp')) next.hidden = !vis;
    if (vis) shown++;
  });
  /* 一度も読めていない間は件数を出さない（「0」と出すと、職員が消えたように見える・2026-12-14） */
  $('lb_all').textContent = ST.loaded ? 'すべて ' + counts.all : 'すべて';
  $('lb_active').textContent = ST.loaded ? '在職中 ' + counts.active : '在職中';
  $('lb_retired').textContent = ST.loaded ? '退職済 ' + counts.retired : '退職済';
  /* 読み込んでいない・読み込み中でもない・何の案内も出ていない＝空の表だけが残る形を作らない（2026-12-14 本人指示）。
     起動の途中で止まった時も、読み込む道を必ず見せる */
  /* 案内の箱は、隠れている時と、中身が空の時（開いた直後は見えているが空）の両方を「何も出ていない」と見る */
  var lsBox = $('listState');
  if (!ST.loaded && !ST.loading && lsBox && (lsBox.hidden || !String(lsBox.textContent || '').trim())) {
    setState('listState', 'warn', '職員の一覧をまだ読み込めていません',
      '職員のデータは消えていません。下のボタンで読み込んでください。続く時は、画面を読み込み直してください。',
      '一覧を読み込む', function () { loadList(); });
  }
  $('listCount').textContent = ST.loaded ? (shown + '名を表示（全 ' + counts.all + '名）') : '—';
  if (ST.loaded && counts.all > 0 && shown === 0) {
    setState('listState', '', '該当する職員がいません', '検索語や絞り込みを見直してください。');
    $('listState').hidden = false;
  } else if (ST.loaded && counts.all > 0) {
    setState('listState', '', '', '');
  }
}

function loadList(quiet) {
  if (ST.loading) return Promise.resolve();
  if (!cfgReady()) {
    $('listWrap').hidden = true;
    setState('listState', 'warn', '接続先が未設定です', '右上の歯車（設定）で、接続先URLと合言葉を入れて保存してください。', '設定を開く', function () { showScreen('settings'); });
    return Promise.resolve();
  }
  ST.loading = true;
  var startedAt = Date.now();                /* 読み直し待ち（2026-09-23.8）は、始めた時刻で「失敗の後の読み込みか」を見る */
  if (!quiet) setState('listState', '', '読み込み中…', '職員データを取得しています。');
  /* 送る前の処理で例外が出ても「読み込み中」の印を立てたままにしない（立ったままだと、再読み込みのボタンも黙って何もしなくなる・2026-12-14） */
  /* 委員会タブの描き直しが落ちても、一覧の要求は送る（描き直しの失敗は記録だけ） */
  try { if (ST.screen === 'cmt') renderCmt(); } catch (e) { bootFail_('renderCmt', e, true); }   /* 委員会タブに「読み込んでいます」を出す */
  var req;
  try { req = apiPost('list', {}); } catch (e) { req = Promise.reject(e); }
  return req.then(smAfterDialog_).then(function (d) {
    var rows = Array.isArray(d.rows) ? d.rows : null;
    ST.ver = Number(d.ver) || ST.ver;
    if (rows === null) {
      /* rows が配列でない＝空扱い。ただし既存の表示は消さない（原則4） */
      setState('listState', 'err', '職員データが受け取れませんでした',
        'サーバーの応答に一覧が含まれていません。画面には前回の内容を残しています。もう一度読み込んでください。続く時は、職員マスタの Google の受け口の版を確かめるよう管理者へ知らせてください。',
        'もう一度読み込む', function () { loadList(); });
      return;
    }
    ST.rows = rows.map(normRow);
    ST.byId = {};
    ST.rows.forEach(function (r) { ST.byId[r.id] = r; });
    ST.loaded = true;
    if (startedAt > ST.listOkAt) ST.listOkAt = startedAt;
    ST.listOkN++;
    if (!ST.rows.length) {
      $('listWrap').hidden = true;
      setState('listState', '', '職員がまだ登録されていません', '「＋ 新規」で登録するか、「取込・書出」から CSV を取り込んでください。');
      $('listState').hidden = false;
    } else {
      $('listWrap').hidden = false;
      setState('listState', '', '', '');
    }
    buildListHead();
    renderList();
    /* 不具合報告の伏せ字の名簿へ、氏名・フリガナ・在籍だけを写す（2026-10-14・su-staff-names.js。現場の端末・未ログインでは何もしない） */
    try {
      if (window.SUStaffNames) SUStaffNames.push(ST.rows.map(function (r) {
        return { id: r.id, name: r.name, kana: r.kana, active: statusInfo(r).k !== 'retired' };
      }));
    } catch (e) { /* 写しの失敗で一覧を止めない */ }
    loadActuals();                    /* 勤怠の実績（2026-12-08・メモリだけ・読めなくても一覧は動く） */
    updateFilesBtn();                 /* 行が入れ替わるので書類の件数を取り直す */
    /* 起動直後の ping だけ落ちていると「書類」が押せないままになる。読み込めた時に1回だけ取り直す */
    if (ST.caps === null && !ST.capsRetried) { ST.capsRetried = true; refreshCaps(); }
    if (ST.screen === 'dash') renderDash();
    if (ST.screen === 'cmt') renderCmt();     /* 人数・構成図は職員データから作る */
  }).catch(function (e) {
    if (!ST.rows.length) $('listWrap').hidden = true;
    setState('listState', 'err', '読み込みに失敗しました（' + errText(e) + '）', errHint(e), 'もう一度読み込む', function () { loadList(); });
  }).then(doneLoadList, doneLoadList);
}
/* 読み込みの後始末。委員会タブは「読み込んでいます」のまま止めない（失敗時も description を出す） */
function doneLoadList() {
  ST.loading = false;
  if (ST.screen === 'cmt') renderCmt();
}

/* ── 読み直し待ち（2026-09-23.8）───────────────────────────
   書けたか分からない送信（新規登録・CSV取込・書類の追加）の後は、一覧を読み直すまで同じ送信を止める。
   ★数えるのは「失敗の後に【始めた】読み込みが成功したこと」。失敗の前から走っていた読み込みは、書き込みより
     前の名簿を読んでいることがあるので数えない（読み込み中に loadList を呼んでも素通りするため、回数ではなく
     始めた時刻で見る）。
   ★応答を受け取れなかった時は、画面があきらめた後もサーバーが書き続けることがある（Apps Script の1回の実行は
     最長6分）。入っていれば読み直した時点で「入っていた」と言えるが、「入っていない」と言えるのは、画面が
     あきらめてから6分たった後に始めた読み込みだけ（本人裁定 2026-09-23「6分待ち」）。
     数え始めは送った時刻ではなく、あきらめた時刻。サーバーは送信を受け取り終えてから処理を始めるので、
     始まるのは送った時刻より遅いことがある（書類は送信だけで最長120秒）。あきらめた時刻より遅くはならない。 */
var SERVER_MAX_MS = 6 * 60 * 1000;
/* この時刻以降に始めた読み込みが成功したら確かめられる、という期限。失敗を受け取ったその場で呼ぶ */
function recheckAfter(e) {
  var now = Date.now();
  return isNoAnswer(e) ? now + SERVER_MAX_MS : now;
}
function reloadedSince(t) { return !t || ST.listOkAt >= t; }
/* 案内に出す時刻（分に切り上げる＝表示の時刻に押せば必ず間に合う） */
function hhmm(ms) {
  var d = new Date(Math.ceil(ms / 60000) * 60000);
  return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2);
}
/* 読み直し待ちのボタンから一覧を読み込み直す。done('ok'＝この呼び出しで読めた／'busy'＝ほかの読み込みの途中で
   今回は読んでいない／'fail'＝読めなかった) */
function reloadList(done) {
  if (ST.loading) { done('busy'); return; }
  var n = ST.listOkN;
  loadList(true).then(function () { done(ST.listOkN > n ? 'ok' : 'fail'); });
}
/* 読み直せなかった時の案内。同じボタンをもう一度出す */
function showReloadNg(stateId, r, label, fn) {
  if (r === 'busy') {
    setState(stateId, 'warn', '一覧を読み込んでいる途中です', '少し待ってから、もう一度「' + label + '」を押してください。', label, fn);
    return;
  }
  setState(stateId, 'err', '一覧を読み込めませんでした',
    '通信環境と、設定の接続先・合言葉を確かめてから、もう一度「' + label + '」を押してください。', label, fn);
}

/* ── 一括編集 ─────────────────────────────────────────── */
async function setBulk(on) {
  /* 一括保存の送信中は終わらせない（捨てた後に応答が来ると、保存前の値が未保存として作り直される・2026-12-03） */
  if (ST.busy) return;
  if (!on && dirtyCount().rows > 0) {
    if (!(await window.SUDialog.confirm('保存していない変更があります。破棄して一括編集を終わりますか？'))) return;
    if (ST.busy) return;
    ST.dirty = {};
  }
  ST.bulk = !!on;
  ST.conflicts = {};
  $('bulkBtn').textContent = ST.bulk ? '一括編集を終了' : '一括編集';
  $('bulkBar').hidden = !ST.bulk;
  renderList();
}
function dirtyCount() {
  var rows = 0, cells = 0, id, k;
  for (id in ST.dirty) {
    if (!Object.prototype.hasOwnProperty.call(ST.dirty, id)) continue;
    rows++;
    for (k in ST.dirty[id]) { if (Object.prototype.hasOwnProperty.call(ST.dirty[id], k)) cells++; }
  }
  return { rows: rows, cells: cells };
}
function updateBulkBar() {
  var c = dirtyCount();
  $('bulkCount').textContent = '✎ 未保存 ' + c.rows + '名 / ' + c.cells + '項目';
  $('bulkSaveBtn').textContent = '一括保存' + (c.cells ? '（' + c.cells + '）' : '');
  $('bulkSaveBtn').disabled = (c.cells === 0) || ST.busy;
  /* 送信中は「取消」と「一括編集を終了」を押せない（2026-12-03） */
  $('bulkCancel').disabled = !!ST.busy;
  $('bulkBtn').disabled = !!ST.busy;
}
/* 「取消」＝未保存の変更をすべて捨てる。一括保存の送信中は何もしない（2026-12-03） */
async function bulkDiscard() {
  if (ST.busy || !dirtyCount().cells) return;
  if (!(await window.SUDialog.confirm('未保存の変更をすべて捨てます。よろしいですか？'))) return;
  if (ST.busy) return;
  ST.dirty = {}; ST.conflicts = {}; renderList();
}
function setDirty(id, f, val) {
  var row = ST.byId[id];
  if (!row) return;
  var d = ST.dirty[id] || (ST.dirty[id] = {});
  if (sameVal(row[f], val)) delete d[f]; else d[f] = val;
  if (!Object.keys(d).length) delete ST.dirty[id];
  var tr = $('listBody').querySelector('tr[data-id="' + cssEsc(id) + '"]');
  if (tr) {
    markRowState(tr, id);
    var stTd = tr.querySelector('td[data-f="status"]');
    if (stTd) { var si = statusInfo(mergedRow(id)); clearNode(stTd); stTd.appendChild(h('span', { text: si.mark + ' ' + si.text })); }
  }
  updateBulkBar();
}
function cssEsc(s) { return txt(s).replace(/["\\]/g, '\\$&'); }

function onCellChange(ev) {
  var el = ev.target;
  if (!el || !el.getAttribute) return;
  var f = el.getAttribute('data-f');
  if (!f) return;
  var tr = el.closest('tr');
  if (!tr) return;
  var id = tr.getAttribute('data-id');
  var v = (el.type === 'checkbox') ? !!el.checked : txt(el.value);
  setDirty(id, f, v);
}

/* セルを離れた時に日付を 'YYYY-MM-DD' へ直す。読めない値はそのまま残し、
   rowErrors がその行を検証エラーにして一括保存を止める（勝手に捨てない） */
function onCellBlur(ev) {
  var el = ev.target;
  if (!el || !el.getAttribute || el.tagName !== 'INPUT') return;
  var f = el.getAttribute('data-f');
  if (!f || !DATE_COL_KEYS[f]) return;
  var tr = el.closest('tr');
  var id = tr && tr.getAttribute('data-id');
  if (!id) return;
  var raw = txt(el.value).trim();
  var v = raw === '' ? '' : SC().normDate(raw);
  el.value = v ? v : raw;
  setCellDateTitle(el);
  setDirty(id, f, txt(el.value));
}

function onCellKey(ev) {
  var el = ev.target;
  if (!el || !el.getAttribute || !el.getAttribute('data-f')) return;
  var f = el.getAttribute('data-f');
  var tr = el.closest('tr');
  var id = tr && tr.getAttribute('data-id');
  if (ev.key === 'Escape') {
    var row = ST.byId[id];
    if (row) {
      if (el.type === 'checkbox') el.checked = !!row[f]; else el.value = txt(row[f]);
      setDirty(id, f, el.type === 'checkbox' ? !!row[f] : txt(row[f]));
    }
    ev.preventDefault();
    return;
  }
  var isText = (el.tagName === 'INPUT' && el.type !== 'checkbox');
  if (!isText) return;
  var move = 0;
  if (ev.key === 'Enter') move = ev.shiftKey ? -1 : 1;
  else if (ev.key === 'ArrowDown' && el.type === 'text') move = 1;
  else if (ev.key === 'ArrowUp' && el.type === 'text') move = -1;
  if (!move) return;
  ev.preventDefault();
  var rows = Array.prototype.filter.call($('listBody').children, function (r) { return !r.hidden && !r.classList.contains('cexp'); });
  var i = rows.indexOf(tr);
  var t = rows[i + move];
  if (!t) return;
  var next = t.querySelector('[data-f="' + f + '"] input, [data-f="' + f + '"] select');
  if (next && next.focus) { next.focus(); if (next.select) next.select(); }
}

async function bulkSave() {
  if (ST.busy) return;
  var ids = Object.keys(ST.dirty);
  if (!ids.length) return;
  if (ids.length > MAX_ROWS_PER_SAVE) {
    toast('一度に保存できるのは ' + MAX_ROWS_PER_SAVE + '名までです');
    return;
  }
  /* 一覧に無い職員（他端末で消えた・読み込み直しで落ちた）は送らない。入力は消さずに残す */
  var gone = ids.filter(function (id) { return !ST.byId[id]; });
  if (gone.length) {
    ids = ids.filter(function (id) { return !!ST.byId[id]; });
    setState('listState', 'warn', '一覧に無い職員が ' + gone.length + '名います',
      'その ' + gone.length + '名分の変更は送りません（他の端末で消えたか、読み込み直しで一覧から落ちた行です）。一覧を取り直して確かめてください。'
      + (ids.length ? ' 残りの ' + ids.length + '名は続けて保存します。' : ''),
      '一覧を取り直す', function () { loadList(); });
    $('listState').hidden = false;
    if (!ids.length) return;
  }
  var bad = [];
  ids.forEach(function (id) { if (Object.keys(rowErrors(mergedRow(id), ST.dirty[id])).length) bad.push(id); });
  if (bad.length) {
    setState('listState', 'err', '入力に誤りがあります（' + bad.length + '名）', '赤い枠のセルを直してから、もう一度「一括保存」を押してください。');
    $('listState').hidden = false;
    var tr0 = $('listBody').querySelector('tr[data-id="' + cssEsc(bad[0]) + '"] td.cellerr input');
    if (tr0 && tr0.focus) tr0.focus();
    return;
  }
  var willRetire = 0;
  var rows = ids.map(function (id) {
    var row = ST.byId[id], d = ST.dirty[id];
    if (Object.prototype.hasOwnProperty.call(d, 'retireDate') && d.retireDate && !row.retireDate) willRetire++;
    return { id: id, rev: row.rev, fields: cleanFields(d) };
  }).filter(function (r) { return Object.keys(r.fields).length > 0; });
  if (!rows.length) { toast('送る変更がありません'); return; }
  var c = { rows: rows.length, cells: rows.reduce(function (n, r) { return n + Object.keys(r.fields).length; }, 0) };
  /* 主たる事業所・兼務比率を送る時は、足した区分の所属（今の値）も添える（受け口は sitesJson の無い保存を旧い画面とみなし、
     足した区分の主たる事業所を空にする変更を受けないため・2026-12-06）。数（c.cells）には数えない */
  rows.forEach(function (r) { withSitesJson(r.fields, xSitesOf(ST.byId[r.id])); });
  var msg = c.rows + '名 / ' + c.cells + '項目を保存します。直した項目だけが書き換わります。'
    + (willRetire ? '\n※ ' + willRetire + '名に退職日が入ります（退職済の扱いになります）。' : '');
  if (!(await window.SUDialog.confirm(msg))) return;
  ST.busy = true;
  updateBulkBar();
  setState('listState', '', '保存中…', 'サーバーに送っています。');
  var cfg = loadCfg();
  /* 送った項目と値を id ごとに控える（送信中に直したセルを応答で「保存済み」にしないため・2026-12-03） */
  var sent = {};
  rows.forEach(function (r) { sent[r.id] = r.fields; });
  apiPost('bulkSave', { rows: rows, by: cfg.by || '' }).then(function (d) {
    handleSaveResult(d, sent);
  }).catch(function (e) {
    if (isPartial(e)) {
      /* 途中まで書けている。保存できた分だけ画面に反映し、残りは未保存のまま残す */
      handleSaveResult({
        ver: e.ver, applied: partialList(e, 'applied'), created: partialList(e, 'created'),
        conflicts: partialList(e, 'conflicts'), warnings: partialList(e, 'warnings'), partial: true
      }, sent);
      var okN = partialList(e, 'applied').length;
      setState('listState', 'warn', okN + '名は保存できました',
        '残りは保存できていません。一覧を取り直してから、もう一度「一括保存」を押して送り直してください。' + errDetail(e),
        '一覧を取り直す', function () { loadList(); });
      $('listState').hidden = false;
      return;
    }
    if (mayHaveWritten(e)) {
      /* 書けたか分からない（確定を確かめられなかった／応答を受け取れなかった 2026-09-23.8）。
         更新だけの保存は版（rev）で照合される＝送り直しても二重には書かない */
      setState('listState', 'warn', '保存できたか確かめられませんでした' + unsureWhy(e),
        '入力した内容はこの画面に残しています。もう一度「一括保存」を押すと送り直します。保存できていた方は「他の端末が先に保存」と出て止まる（二重には書きません）ので、その方は「サーバー値を採用」を選んでください。');
      $('listState').hidden = false;
      return;
    }
    setState('listState', 'err', '保存に失敗しました（' + errText(e) + '）',
      errHint(e) + ' 入力した内容はこの画面に残しています。もう一度「一括保存」を押すと送り直します。' + errDetail(e));
    $('listState').hidden = false;
  }).then(function () { ST.busy = false; updateBulkBar(); }, function () { ST.busy = false; updateBulkBar(); });
}

/* 空上書き保護つきの送信値づくり */
function cleanFields(d) {
  var out = {}, k;
  for (k in d) {
    if (!Object.prototype.hasOwnProperty.call(d, k)) continue;
    /* 氏名は一括編集の対象外だが、混ざっても空では上書きしない。入職日は rowErrors で止める
       （主たる事業所は空＝未設定を許す） */
    if (k === 'name' && !txt(d[k])) continue;
    out[k] = d[k];
  }
  return out;
}

function handleSaveResult(d, sent) {
  var applied = Array.isArray(d.applied) ? d.applied : [];
  var conflicts = Array.isArray(d.conflicts) ? d.conflicts : [];
  var warnings = Array.isArray(d.warnings) ? d.warnings : [];
  ST.ver = Number(d.ver) || ST.ver;
  applied.forEach(function (a) {
    var id = txt(a && a.id), row = ST.byId[id], dd = ST.dirty[id];
    if (!row) return;
    var sf = sent && Object.prototype.hasOwnProperty.call(sent, id) ? sent[id] : null;
    if (sf) {
      /* 送った項目だけを行に写す。未保存から外すのは「今も送った値と同じ」項目だけ。
         送信中に直した（元へ戻したも含む）項目は、今の値のまま未保存に残す */
      Object.keys(sf).forEach(function (k) {
        var has = !!dd && Object.prototype.hasOwnProperty.call(dd, k);
        var now = has ? dd[k] : row[k];
        row[k] = sf[k];
        if (sameVal(now, sf[k], k)) { if (has) delete dd[k]; }
        else if (dd) dd[k] = now;
        else { dd = ST.dirty[id] = {}; dd[k] = now; }
      });
      if (dd && !Object.keys(dd).length) delete ST.dirty[id];
    } else if (dd) { Object.keys(dd).forEach(function (k) { row[k] = dd[k]; }); delete ST.dirty[id]; }
    row.rev = Number(a.rev) || row.rev;
    delete ST.conflicts[id];
    var tr = $('listBody').querySelector('tr[data-id="' + cssEsc(id) + '"]');
    if (tr) {
      var next = tr.nextElementSibling;
      if (next && next.classList.contains('cexp')) next.remove();
      var fresh = buildRow(row);
      tr.replaceWith(fresh);
      Array.prototype.forEach.call(fresh.children, function (td) { td.classList.add('saved'); });
      setTimeout(function () { Array.prototype.forEach.call(fresh.children, function (td) { td.classList.remove('saved'); }); }, 1000);
    }
  });
  conflicts.forEach(function (c) {
    var id = txt(c && c.id);
    ST.conflicts[id] = { serverRev: Number(c.serverRev) || 0, serverRow: normRow(c.serverRow || {}) };
    showConflictRow(id);
  });
  applyFilter();
  updateBulkBar();
  var parts = [applied.length + '名保存'];
  if (conflicts.length) parts.push(conflicts.length + '名競合');
  if (d.partial === true) parts.push('途中で中断');
  toast(parts.join('・'));
  if (conflicts.length) {
    setState('listState', 'warn', '他の端末が先に保存した方がいます（' + conflicts.length + '名）',
      '赤枠の行で「サーバー値を採用」か「自分の値で上書き」を選んでください。上書きを選んだ行は、もう一度「一括保存」を押すと送ります。');
    $('listState').hidden = false;
  } else if (warnings.length) {
    setState('listState', 'warn', '保存しましたが確認事項があります（' + warnings.length + '件）', warnings.map(function (w) { return txt(w); }).join(' / '));
    $('listState').hidden = false;
  } else {
    setState('listState', '', '', '');
  }
}

function showConflictRow(id) {
  var info = ST.conflicts[id];
  var tr = $('listBody').querySelector('tr[data-id="' + cssEsc(id) + '"]');
  if (!info || !tr) return;
  tr.classList.add('conflict');
  var stTd = tr.querySelector('td[data-f="status"]');
  if (stTd) { clearNode(stTd); stTd.appendChild(h('span', { text: '⚠ 競合' })); }
  var next = tr.nextElementSibling;
  if (next && next.classList.contains('cexp')) next.remove();
  var d = ST.dirty[id] || {};
  var box = h('div');
  Object.keys(d).forEach(function (k) {
    var mine = fmtVal(k, d[k]);
    var theirs = fmtVal(k, info.serverRow[k]);
    box.appendChild(h('div', { text: fieldLabel(k) + '： 自分「' + mine + '」／サーバー「' + theirs + '」' }));
  });
  var btns = h('div', { cls: 'row' }, [
    h('button', { type: 'button', cls: 'btn sm', text: 'サーバー値を採用', onclick: function () { takeServer(id); } }),
    h('button', { type: 'button', cls: 'btn sm warnb', text: '自分の値で上書き', onclick: function () { takeMine(id); } })
  ]);
  var td = h('td', { colspan: String(visibleCols().length) }, [
    h('b', { text: '⚠ 他の端末がこの方を先に保存しています（この行は保存していません）' }), box, btns
  ]);
  var er = h('tr', { cls: 'cexp' }, td);
  tr.after(er);
}
function fmtVal(k, v) {
  if (v === true) return 'あり';
  if (v === false) return 'なし';
  if (k === 'primarySite' || k === 'employmentType' || k === 'workStyle') return labelOf(k, v) || '（空）';
  return txt(v) || '（空）';
}
function takeServer(id) {
  var info = ST.conflicts[id];
  if (!info) return;
  var row = ST.byId[id];
  Object.keys(info.serverRow).forEach(function (k) { row[k] = info.serverRow[k]; });
  row.rev = info.serverRev || row.rev;
  delete ST.dirty[id];
  delete ST.conflicts[id];
  refreshRow(id);
  updateBulkBar();
  toast('サーバーの値に戻しました');
}
function takeMine(id) {
  var info = ST.conflicts[id];
  if (!info) return;
  var row = ST.byId[id], d = ST.dirty[id] || {};
  Object.keys(info.serverRow).forEach(function (k) {
    if (!Object.prototype.hasOwnProperty.call(d, k)) row[k] = info.serverRow[k];
  });
  row.rev = info.serverRev || row.rev;   /* 版を差し替えて再送できるようにする（この時点では送らない） */
  delete ST.conflicts[id];
  refreshRow(id);
  updateBulkBar();
  toast('もう一度「一括保存」を押すと送ります');
}
function refreshRow(id) {
  var tr = $('listBody').querySelector('tr[data-id="' + cssEsc(id) + '"]');
  if (!tr) return;
  var next = tr.nextElementSibling;
  if (next && next.classList.contains('cexp')) next.remove();
  tr.replaceWith(buildRow(ST.byId[id]));
  applyFilter();
}

/* ════════════════════════════════════════════════════════════════
   詳細フォーム
   ════════════════════════════════════════════════════════════════ */
/* ── 所属事業所（兼務可）───────────────────────────────────────
   並び・列名・欄のidはこの表が正。calc.js が古い版でも画面が動くように持っておく。
   所属の正は既存の真偽4列で、比率（siteRatiosJson）は表示・保存のためだけに持つ。 */
var SITE_UI = [
  { code: 'facility', col: 'siteFacility', label: '施設', chk: 'f_siteFacility', ratio: 'f_ratio_facility', grp: 'sg_facility' },
  { code: 'visit', col: 'siteVisit', label: '訪問', chk: 'f_siteVisit', ratio: 'f_ratio_visit', grp: 'sg_visit' },
  { code: 'day', col: 'siteDay', label: '通所', chk: 'f_siteDay', ratio: 'f_ratio_day', grp: 'sg_day' },
  { code: 'cm', col: 'siteCm', label: '居宅', chk: 'f_siteCm', ratio: 'f_ratio_cm', grp: 'sg_cm' }
];
var SITE_CHK_BY_COL = {};
SITE_UI.forEach(function (s) { SITE_CHK_BY_COL[s.col] = s.chk; });
var SITE_ACTIVE_DEF = ['facility', 'visit', 'day'];   /* 居宅は休止中のため入力欄の既定から外す */
var XCODE_RE_UI = /^x[a-z0-9]{6}$/;
/* 送る変更に主たる事業所か兼務比率がある時は、足した区分の所属も添える（受け口が区分の一覧に対応している時だけ）。
   受け口は「sitesJson を送る保存＝区分の一覧を知る画面」とみなし、そうでない保存では足した区分の主たる事業所・比率を守る */
function withSitesJson(fields, xs) {
  if (!fields || !capsHas('siteList') || Object.prototype.hasOwnProperty.call(fields, 'sitesJson')) return;
  if (!Object.prototype.hasOwnProperty.call(fields, 'primarySite') && !Object.prototype.hasOwnProperty.call(fields, 'siteRatiosJson')) return;
  fields.sitesJson = Array.isArray(xs) ? xs.slice() : [];
}
/* 職員の行の足した区分（sitesJson）。calc.js の sitesOf が正。古い版なら空 */
function xSitesOf(row) {
  var f = SC() ? SC().sitesOf : null;
  if (typeof f === 'function') { try { var a = f(row); if (Array.isArray(a)) return a.slice(); } catch (e) { /* 古い版に備える */ } }
  return [];
}
/* ── 足した区分の欄（2026-12-06 本人指示）──
   旧い4つ（施設・訪問・通所・居宅）は HTML に書いた欄のまま。足した区分（x の区分）の欄は、法人設定の区分の一覧から
   この関数が #siteRow の末尾に作り、SITE_UI の後ろに足す（col は無い＝所属は sitesJson）。消した区分も、印の付いた方にだけ出す。
   作り直す時は、開いている方の入力中のチェックと比率を引き継ぐ（法人設定の読み込みで入力を消さない） */
function rebuildXSites() {
  var row = $('siteRow');
  if (!row) return;
  var keep = {};
  SITE_UI.forEach(function (s) {
    if (s.col) return;
    var c = $(s.chk), r = $(s.ratio);
    keep[s.code] = { on: !!(c && c.checked), v: r ? r.value : '' };
    var g = $(s.grp); if (g && g.parentNode) g.parentNode.removeChild(g);
  });
  for (var i = SITE_UI.length - 1; i >= 0; i--) if (!SITE_UI[i].col) SITE_UI.splice(i, 1);
  var L = SC() ? SC().SITE_LABEL : null, live = (SC() && Array.isArray(SC().SITE_X)) ? SC().SITE_X.slice() : [];
  var codes = live.slice();
  if (L) Object.keys(L).forEach(function (c) { if (XCODE_RE_UI.test(c) && codes.indexOf(c) < 0) codes.push(c); });
  codes.forEach(function (code) {
    var e = { code: code, col: '', label: siteLabelOf(code), chk: 'f_xs_' + code, ratio: 'f_xr_' + code, grp: 'sg_' + code, x: true };
    SITE_UI.push(e);
    var g = h('span', { cls: 'sgrp', id: e.grp });
    var cb = h('input', { type: 'checkbox', id: e.chk });
    g.appendChild(cb);
    g.appendChild(h('label', { 'for': e.chk }, e.label));
    g.appendChild(h('label', { cls: 'sr-only', 'for': e.ratio }, e.label + 'の兼務比率（パーセント）'));
    var ri = h('input', { type: 'number', cls: 'ratio', id: e.ratio, min: '0', max: '100', step: '1', inputmode: 'numeric', autocomplete: 'off', 'aria-describedby': 'w_sites' });
    g.appendChild(ri);
    g.appendChild(h('span', { cls: 'unit', 'aria-hidden': 'true' }, '%'));
    g.hidden = live.indexOf(code) < 0;
    row.appendChild(g);
    cb.addEventListener('change', function () { syncSiteRatios(); onFormInput(); });
    ri.addEventListener('input', function () { syncSiteRatios(); onFormInput(); });
    ri.addEventListener('change', function () { syncSiteRatios(); onFormInput(); });
    if (keep[code]) { cb.checked = keep[code].on; ri.value = keep[code].v; }
    else if (ST.detail && ST.detail.base) {
      /* 法人設定が詳細を開いた後に届いた時: 欄はその方の保存済みの値で付ける（作った欄を空のまま保存して所属を消さない・反証レビュー 2026-12-06） */
      var b = ST.detail.base, rv = (b.siteRatiosJson && typeof b.siteRatiosJson === 'object') ? b.siteRatiosJson[code] : undefined;
      cb.checked = xSitesOf(b).indexOf(code) >= 0;
      ri.value = (typeof rv === 'number' && isFinite(rv)) ? String(rv) : '';
    }
  });
  if (ST.detail) {
    /* 開いている方の欄の出し分け（使わない区分は印のある方だけ）と主たる事業所の選択肢を今の一覧に合わせる */
    SITE_UI.forEach(function (s) {
      var grp = $(s.grp), c = $(s.chk);
      if (grp) grp.hidden = !siteIsActive(s.code) && !(c && c.checked);
    });
    syncSiteRatios();
  }
  refillPrimarySite();
}
/* 主たる事業所の選択肢。使う区分と厨房、それに開いている方が今持っている値（消した区分でも残す＝保存で落とさない） */
function refillPrimarySite() {
  var sel = $('f_primarySite');
  if (!sel) return;
  var cur = sel.value, keepCode = (ST.detail && ST.detail.base) ? txt(ST.detail.base.primarySite) : '';
  fillSelect('f_primarySite', 'primarySite', '—', keepCode);
  for (var i = sel.options.length - 1; i >= 0; i--) {
    var v = sel.options[i].value;
    if (XCODE_RE_UI.test(v) && !siteIsActive(v) && v !== keepCode && v !== cur) sel.remove(i);
  }
  addKeptOption(sel, 'primarySite', cur);
  sel.value = cur;
}
/* 区分の名前。施設情報（corpSettings.siteLabels）で calc.js が差し替えた名前を読む。古い calc.js なら上の表の名前（第6段 SM-02） */
function siteLabelOf(code) {
  var L = SC() ? SC().SITE_LABEL : null;
  if (L && typeof L[code] === 'string' && L[code]) return L[code];
  var lab = code;
  SITE_UI.forEach(function (s) { if (s.code === code) lab = s.label; });
  return lab;
}

/* 既定で欄を出す事業所か（calc.js が新しければそちらの指定に従う） */
function siteIsActive(code) {
  var a = (SC() && Array.isArray(SC().SITE_ACTIVE) && SC().SITE_ACTIVE.length) ? SC().SITE_ACTIVE : SITE_ACTIVE_DEF;
  return a.indexOf(code) >= 0;
}
/* その方がその事業所に所属しているか。厨房の導出は calc.js が持つ（古い版なら真偽列だけで見る） */
function belongsToSite(row, code) {
  var f = SC() ? SC().belongsTo : null;
  if (typeof f === 'function') { try { return !!f(row, code); } catch (e) { /* 古い版に備える */ } }
  var col = '';
  SITE_UI.forEach(function (s) { if (s.code === code) col = s.col; });
  return truthy(row ? row[col] : false);
}
/* 表示用の兼務比率。厨房の 50:50 の導出も calc.js が返す（古い版なら保存されている値だけ） */
function siteRatiosOf(row) {
  var f = SC() ? SC().siteRatios : null;
  if (typeof f === 'function') {
    try { var o = f(row); if (o && typeof o === 'object') return o; } catch (e) { /* 古い版に備える */ }
  }
  return toRatioObj(row ? row.siteRatiosJson : null);
}

/* 厨房の方（所属の印がひとつも無い）を、施設：通所＝1：1 の兼務として開くための値。
   判定と比率は算出モジュールに任せる＝同じ規則を画面側に書き写さない。導出が働かなければ null */
function kitchenDerivedOf(base) {
  if (!base) return null;
  var any = xSitesOf(base).length > 0;                         /* 足した区分の印も入力値が正 */
  SITE_UI.forEach(function (s) { if (s.col && truthy(base[s.col])) any = true; });
  if (any) return null;                                        /* 印があるなら入力値が正 */
  var ratios = siteRatiosOf(base);
  if (!ratios || !Object.keys(ratios).length) return null;     /* 厨房でなければ空が返る */
  var out = {}, xs = [];
  SITE_UI.forEach(function (s) {
    var on = Object.prototype.hasOwnProperty.call(ratios, s.code);
    if (s.col) out[s.col] = on; else if (on) xs.push(s.code);
  });
  if (xs.length) out.sitesJson = xs;
  out.siteRatiosJson = ratios;
  return out;
}

var FORM_MAP = {
  legacyNo: 'f_legacyNo', name: 'f_name', kana: 'f_kana', gender: 'f_gender', birthDate: 'f_birthDate',
  phone: 'f_phone', address: 'f_address', hireDate: 'f_hireDate', retireDate: 'f_retireDate',
  careStartDate: 'f_careStartDate', primarySite: 'f_primarySite', jobTitle: 'f_jobTitle',
  position: 'f_position', employmentType: 'f_employmentType', workStyle: 'f_workStyle', note: 'f_note'
};

/* ── 日付欄（西暦・和暦のどちらでも打てる） ─────────────────────
   保存する値は今までどおり 'YYYY-MM-DD' のみ。欄を離れた時と保存の直前に
   StaffCalc.normDate() を通して直し、読めた時だけ和暦の読み下しを下に出す */
var DATE_FIELD_IDS = ['f_birthDate', 'f_hireDate', 'f_retireDate', 'f_careStartDate', 'f_cwDate'];
var DATE_ERR_ID = {
  f_birthDate: 'e_birthDate', f_hireDate: 'e_hireDate', f_retireDate: 'e_retireDate',
  f_careStartDate: 'e_careStartDate', f_cwDate: 'e_cwDate'
};
var DATE_NOTE_ID = {
  f_birthDate: 'r_birthDate', f_hireDate: 'r_hireDate', f_retireDate: 'r_retireDate',
  f_careStartDate: 'r_careStartDate', f_cwDate: 'r_cwDate'
};
var DATE_BAD_MSG = '日付を読み取れません。2026-09-10 または R8.9.10 の形で入れてください';

/* 'YYYY-MM-DD' → '令和8年9月10日'。それ以外・空は ''（計算モジュールが古い版でも落ちない） */
function warekiOf(v) {
  var s = txt(v).trim();
  if (!DATE_RE.test(s)) return '';
  var f = SC() ? SC().toWareki : null;
  return (typeof f === 'function') ? txt(f(s) || '') : '';
}

function setDateNote(id, msg) {
  var n = $(DATE_NOTE_ID[id]);
  if (!n) return;
  n.textContent = txt(msg);
  n.hidden = !msg;
}

/* 欄の値を 'YYYY-MM-DD' に直す。空はそのまま空。読めない値は打ち直せるように残す */
function normalizeDateField(id) {
  var el = $(id);
  if (!el) return true;
  var raw = txt(el.value).trim();
  if (raw === '') {
    if (el.value !== '') el.value = '';
    setDateNote(id, '');
    return true;
  }
  var v = SC().normDate(raw);
  el.value = v ? v : raw;
  setDateNote(id, v ? warekiOf(v) : '');
  return !!v;
}
function normalizeDateFields() { DATE_FIELD_IDS.forEach(function (id) { normalizeDateField(id); }); }
function refreshDateNotes() { DATE_FIELD_IDS.forEach(function (id) { setDateNote(id, warekiOf($(id).value)); }); }

/* ── 職員No（自動採番と重複の注意） ───────────────────────────── */

/* 読み込み済みの全職員から最大値+1。ゼロ埋めは既存で最も多い桁数に合わせる（001…178 → 179） */
function nextLegacyNo() {
  var max = null, lens = {};
  ST.rows.forEach(function (r) {
    var digits = txt(r.legacyNo).replace(/[^0-9]/g, '');
    if (!digits) return;
    var n = parseInt(digits, 10);
    if (!isFinite(n)) return;
    if (max === null || n > max) max = n;
    lens[digits.length] = (lens[digits.length] || 0) + 1;
  });
  var width = 0, bestN = 0;
  Object.keys(lens).forEach(function (k) {
    var len = Number(k);
    /* 同数なら桁の多い方に合わせる（ゼロ埋めの並びを崩さない） */
    if (lens[k] > bestN || (lens[k] === bestN && len > width)) { width = len; bestN = lens[k]; }
  });
  var s = String(max === null ? 1 : max + 1);
  while (s.length < width) s = '0' + s;
  return s;
}

/* 他の方と番号が重なっていたら注意を出す（主キーは職員IDなので保存は止めない） */
function updateLegacyDup() {
  var box = $('w_legacyNo');
  if (!box) return;
  var v = txt($('f_legacyNo').value).trim();
  var mine = ST.detail ? txt(ST.detail.id) : '';
  var hit = false;
  if (v) {
    for (var i = 0; i < ST.rows.length; i++) {
      if (txt(ST.rows[i].id) === mine) continue;
      if (txt(ST.rows[i].legacyNo).trim() === v) { hit = true; break; }
    }
  }
  box.textContent = hit ? 'この職員Noは他の方が使っています' : '';
  box.hidden = !hit;
}

/* keepCode: いま入っている値。「非表示」にされた選択肢でも欄から消さない
   （開いて保存しただけで値が変わってしまうのを防ぐ） */
function fillSelect(id, group, emptyLabel, keepCode) {
  var s = $(id);
  clearNode(s);
  s.appendChild(h('option', { value: '' }, emptyLabel || '—'));
  choicePairs(group).forEach(function (p) { s.appendChild(h('option', { value: p[0] }, p[1])); });
  addKeptOption(s, group, keepCode);
}
function addKeptOption(sel, group, code) {
  var c = txt(code), i;
  if (!c) return;
  for (i = 0; i < sel.options.length; i++) { if (sel.options[i].value === c) return; }
  sel.appendChild(h('option', { value: c }, labelOf(group, c)));
}

/* keepCodes: その方が持っている資格コード。「非表示」でもチップを残す（保存で落とさないため） */
function buildQualChips(keepCodes) {
  var box = $('qualChips');
  clearNode(box);
  var seen = {};
  choicePairs('qualCodes').forEach(function (p) {
    seen[p[0]] = true;
    box.appendChild(qualChip(p[0], p[1]));
  });
  (Array.isArray(keepCodes) ? keepCodes : []).forEach(function (c) {
    var code = txt(c);
    if (!code || seen[code]) return;
    seen[code] = true;
    box.appendChild(qualChip(code, labelOf('qualCodes', code)));
  });
}
function qualChip(code, label) {
  return h('button', {
    type: 'button', cls: 'chip', 'data-code': code, 'aria-pressed': 'false', text: label,
    onclick: function (ev) { toggleQual(ev.currentTarget); }
  });
}
function toggleQual(btn) {
  var on = btn.getAttribute('aria-pressed') === 'true';
  btn.setAttribute('aria-pressed', on ? 'false' : 'true');
  btn.textContent = (on ? '' : '✓ ') + labelOf('qualCodes', btn.getAttribute('data-code'));
  syncCwDate();
  onFormInput();
}
function syncCwDate() {
  var cw = $('qualChips').querySelector('[data-code="cw"]');
  var on = !!(cw && cw.getAttribute('aria-pressed') === 'true');
  $('f_cwDate').disabled = !on;
  if (!on) { $('f_cwDate').value = ''; setDateNote('f_cwDate', ''); }
}

/* 詳細画面の見出しの下の行（2026-10-11・監査10月版 第2版 職員マスタ）。最終更新の更新元と日時を足す。
   更新元はサーバーが保存のたびに書く updatedBy（2026-10-15 からはログインを確かめたメール／「未確認」。旧い GAS は設定の「この端末の名前」）、日時は updatedAt。
   更新元が空の保存は日時だけ。どちらも無い古い行は今までどおり「職員ID／版」だけ。textContent で出す */
function fmtUpdatedAt(v) {
  var t = txt(v), d = new Date(t);
  if (!t || isNaN(d.getTime())) return '';
  var p2 = function (n) { return (n < 10 ? '0' : '') + n; };
  return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + p2(d.getHours()) + ':' + p2(d.getMinutes());
}
function dtMetaText(row, extra) {
  if (!row) return '未登録';
  var s = '職員ID ' + row.id + '／版 ' + row.rev + (extra || '');
  var at = fmtUpdatedAt(row.updatedAt), by = txt(row.updatedBy).replace(/[\r\n\t]/g, ' ').trim().slice(0, 40);
  if (at) s += '／最終更新 ' + (by ? by + '　' : '') + at;
  return s;
}
/* 保存に成功した行に、手元で最終更新を入れる（サーバーの応答には更新元・日時が無いため）。
   次に一覧を読み直すとサーバーが書いた値に置き換わる。更新元はサーバーと同じく設定の「この端末の名前」 */
/* by（2026-10-15）: サーバーがこの保存で記録した「誰が」（応答の by・確かめたメール／「未確認」）。
   応答に無い（旧い GAS）時だけ、今までどおり設定の「この端末の名前」で書き戻す */
function stampSavedRow(row, by) {
  if (!row) return;
  row.updatedAt = new Date().toISOString();
  var sv = txt(by).replace(/[\r\n\t]/g, ' ').trim();
  row.updatedBy = sv || txt(loadCfg().by).replace(/[\r\n\t]/g, ' ').trim().slice(0, 40);
}

function openDetail(id) {
  var row = id ? ST.byId[id] : null;
  if (id && !row) { toast('この職員が見つかりません。再読み込みしてください'); return; }
  /* 一括編集の未保存とこの画面の入力が二重になるのを防ぐ（どちらが正か分からなくなる） */
  if (id && ST.bulk && ST.dirty[id]) { toast('一括編集を保存するか取消してから開いてください'); return; }
  var base = row ? normRow(row) : normRow({});
  /* 新規は職員Noを自動で入れておく。取消でもこの番号に戻るよう base 側に持たせる
     （既存の職員は保存されている値をそのまま出す＝採番しない） */
  if (!id) base.legacyNo = nextLegacyNo();
  /* 厨房の方は所属の印が無く、施設：通所＝1：1 の兼務として画面に出す（本人裁定 2026-09-10）。
     その導出値を base にも持たせ、開いただけで「未保存」に見えないようにする。
     ★導出のままサーバーへ部分更新すると、印は false のままなので次に開いた時また導出が働き、
       1つでも残した所属が元の施設・通所に戻ってしまう。そのため保存時は所属4列と比率を送って確定させる
       （下の kitchenDerived）。4つとも外した時は導出の条件そのものなので、次に開くとまた 50:50 で出る。 */
  var derived = kitchenDerivedOf(base);
  if (derived) { for (var dk in derived) { if (Object.prototype.hasOwnProperty.call(derived, dk)) base[dk] = derived[dk]; } }
  ST.detail = { id: id || '', rev: row ? row.rev : 0, base: base, quals: {}, insShown: false,
                conflict: null, kitchenDerived: !!derived };
  /* 資格は code → 元のアイテムの写しで持つ（その他の名称 label と取得日を落とさない） */
  toArr(base.qualsJson).forEach(function (q) {
    if (!q || !q.code) return;
    var o = { code: txt(q.code) };
    if (txt(q.label)) o.label = txt(q.label);
    if (txt(q.acquiredOn)) o.acquiredOn = txt(q.acquiredOn);
    ST.detail.quals[o.code] = o;
  });
  rebuildDetailChoices();
  fillForm(base);
  $('dtName').textContent = row ? (txt(row.name) || '（氏名未入力）') : '（新規の職員）';
  $('dtMeta').textContent = dtMetaText(row);
  setState('dtState', '', '', '');
  updateDerived();
  updateDirtyUi();
  updateFilesBtn();
  resetHist();
  showScreen('detail');
  $('f_name').focus();
}

/* ── 変更の記録（2026-12-06 本人指示「職員ごとの変更の記録（誰が・いつ・何を）を詳細の画面で見られるように」）──
   共通 DB の控え（stf_bak）から、保存ごとの「いつ・誰が・どの項目」を読む（SUStf.history・値は受け取らない＝雇用保険番号・連絡先は出さない）。
   ・開いた時だけ読む（開くたびに取り直す）。端末には何も残さない
   ・読んでいる間に別の方へ移った・閉じた時は答えを捨てる（世代 HIST.gen と開いている方の番号で見る）
   ・読めない時は「確かめられません」と出し、「記録はありません」とは言わない
   ・Google の保存先（切り替える前）では「この保存先ではまだ見られません」 */
var HIST = { gen: 0 };
var HIST_OP = { bulkSave: '保存', importRows: 'CSV の取り込み', uploadFile: '書類を足した', removeFile: '書類を外した' };
function resetHist() {
  var b = $('histBox');
  if (!b) return;
  HIST.gen++;
  b.open = false;
  b.hidden = !(ST.detail && ST.detail.id);
  clearNode($('histList'));
  setState('histState', '', '', '');
}
function onHistToggle() {
  var b = $('histBox');
  if (!b || !b.open) { HIST.gen++; return; }
  if (!ST.detail || !ST.detail.id) return;
  loadHist(ST.detail.id);
}
function histWhyText(why) {
  if (why === 'google') return ['この保存先ではまだ見られません', '変更の記録は、職員マスタを新しい保存先に切り替えた後の端末で見られます。'];
  if (why === 'login') return ['確かめられません', 'この端末はログインしていません。ログインしてから、もう一度開いてください。'];
  if (why === 'denied') return ['確かめられません', 'このアカウントでは変更の記録を見られません（事務所・管理者だけ）。'];
  if (why === 'old') return ['確かめられません', '変更の記録の仕組みがまだ用意されていません。管理者へ知らせてください。'];
  return ['確かめられません', '記録を読めませんでした。少し待ってから、閉じてもう一度開いてください。'];
}
function loadHist(id) {
  var gen = ++HIST.gen, list = $('histList');
  clearNode(list);
  if (!window.SUStf || typeof window.SUStf.history !== 'function') {
    setState('histState', 'warn', '確かめられません', '画面の部品が古い版です。この画面を読み込み直してください。');
    return;
  }
  setState('histState', '', '読み込み中…', '');
  window.SUStf.history(id).then(function (d) {
    if (gen !== HIST.gen || !ST.detail || ST.detail.id !== id) return;   /* 別の方へ移った・閉じた＝捨てる */
    if (!d || d.ok !== true) {
      var w = histWhyText(d && d.why);
      setState('histState', d && d.why === 'google' ? '' : 'warn', w[0], w[1]);
      return;
    }
    if (!d.items.length) {
      setState('histState', '', '記録はまだありません', '新しい保存先に切り替えた後、この方を保存した記録がありません。');
      return;
    }
    setState('histState', '', '', '');
    d.items.forEach(function (it) {
      var keys = it.keys.map(function (k) { return fieldLabel(k); }).filter(function (v, i, a) { return v && a.indexOf(v) === i; });
      var when = fmtUpdatedAt(it.at) || txt(it.at);
      var li = h('li');
      li.appendChild(h('span', { cls: 'hist-when' }, when));
      li.appendChild(document.createTextNode('　' + (txt(it.by) || '（不明）') + '　' + (HIST_OP[it.op] || '保存')));
      li.appendChild(h('span', { cls: 'hist-what' }, keys.length ? keys.join('・') : '（項目の変わりなし）'));
      list.appendChild(li);
    });
    if (d.since) list.appendChild(h('li', { cls: 'muted' }, (fmtUpdatedAt(d.since) || txt(d.since)) + ' より前の記録はありません（切り替えた後の分だけ）'));
  });
}

/* ── 勤怠の実績（2026-12-08 本人指示「兼務比率と常勤換算を、勤怠の締めた月の実績から計算した値として並べて出し、差が幅を超える職員に印」）──
   共通 DB の kintai_actuals_get（統合 0182・勤怠の管理の人だけ）から、締めた月分（新しい方から3か月分まで）の
   事業所ごとの実働を読み、staff-actual-calc.js で実績の兼務比率・常勤換算を数えて並べる。
   ・読むのは一覧を読み込んだ時に1回だけ。答えはメモリだけに置き、端末には何も残さない
   ・遅れて届いた答えは世代（ACT.gen）で捨てる
   ・兼務比率の書き換えは「実績の比率を入れる」を押した時だけで、欄へ入れるだけ（保存は今の「保存」に任せる）
   ・画面だけ（印刷には出さない）。締めた月が無い時は「実績なし」、読めない時は「確かめられません」 */
var ACT = { gen: 0, st: 'idle', why: '', norm: null };
function actCalc() { return window.StaffActualCalc || null; }
function actWhyText(why) {
  if (why === 'login') return '確かめられません（この端末はログインしていません）';
  if (why === 'denied') return '確かめられません（勤怠を見られるアカウントではありません。勤怠の管理の名簿に載った事務所・管理者だけが見られます）';
  if (why === 'old') return '確かめられません（勤怠の実績を読む仕組みがまだ用意されていません。管理者へ知らせてください）';
  if (why === 'part') return '確かめられません（画面の部品が古い版です。この画面を読み込み直してください）';
  return '確かめられません（勤怠の実績を読めませんでした。少し待ってから画面を読み込み直してください）';
}
function actNote(where, e) {
  try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note(where, e, 'staff-master'); } catch (x) { /* 記録の失敗で止めない */ }
}
function loadActuals() {
  var gen = ++ACT.gen, C = actCalc();
  function done(st, why, norm) {
    if (gen !== ACT.gen) return;                          /* 新しい読み込みが始まった＝捨てる */
    ACT.st = st; ACT.why = why || ''; ACT.norm = norm || null;
    markActRows(); renderActDetail();
  }
  if (!C) { done('err', 'part'); return; }
  if (!stfmHasLogin_()) { done('err', 'login'); return; }
  ACT.st = 'loading'; renderActDetail();
  var call = stfmAuthLoad_().then(function () {
    if (!window.SUAuth || typeof window.SUAuth.client !== 'function') throw { why: 'part' };
    return window.SUAuth.client().rpc('kintai_actuals_get', { p_n: C.DEF.months });
  });
  var timer = new Promise(function (ok) { setTimeout(function () { ok({ timeout: true }); }, 20000); });
  Promise.race([call, timer]).then(function (r) {
    if (r && r.timeout) { done('err', 'err'); return; }
    var e = r && r.error;
    if (e) {
      var code = txt(e.code), msg = txt(e.message);
      if (code === '42501') { done('err', 'denied'); return; }
      if (code === 'PGRST202' || code === '42883' || /could not find the function/i.test(msg)) { done('err', 'old'); return; }
      actNote('勤怠の実績', code || 'rpc');
      done('err', 'err'); return;
    }
    var norm = C.normalize(r ? r.data : null);
    if (!norm) { actNote('勤怠の実績', 'shape'); done('err', 'err'); return; }
    done('ok', '', norm);
  })['catch'](function (e) {
    if (e && e.why) { done('err', e.why); return; }
    actNote('勤怠の実績', e);
    done('err', 'err');
  });
}
/* 職員の行（保存済み）から手で入れた比率と実績を数える。数えられない時は null */
function actOfRow(row) {
  var C = actCalc();
  if (!C || ACT.st !== 'ok' || !row || !row.id) return null;
  var rows = ACT.norm.byMaster[row.id] || [];
  var act = C.actualOf(rows, { workStyle: txt(row.workStyle), primarySite: txt(row.primarySite) });
  var sites = SITE_UI.filter(function (s) { return belongsToSite(row, s.code); }).map(function (s) { return s.code; });
  var hand = C.handRatios(siteRatiosOf(row), sites);
  /* 厨房の方は比率が法人設定から出した値（手で入れた値ではない）ので比べない */
  return { act: act, hand: hand, cmp: C.compare(ACT.norm, row.id, hand, act, { kitchen: !!kitchenDerivedOf(row) }) };
}
/* 一覧の氏名の横の印（差が幅を超える方だけ・画面だけ） */
function markActRows() {
  var body = $('listBody');
  if (!body) return;
  Array.prototype.forEach.call(body.querySelectorAll('td.cname .act-gap'), function (n) { n.remove(); });
  if (ACT.st !== 'ok') return;
  Array.prototype.forEach.call(body.children, function (tr) {
    var id = tr.getAttribute('data-id'), row = id ? ST.byId[id] : null, td = tr.querySelector('td.cname');
    if (!row || !td) return;
    var a = actOfRow(row);
    if (!a || !a.cmp.gap) return;
    td.appendChild(h('span', { cls: 'act-gap', title: '兼務比率が勤怠の実績と' + a.cmp.maxGap + 'ポイント違います' }, '⚠ 実績と差'));
  });
}
/* 詳細の入力中の所属・比率から、手で入れた比率を作る（入れ直しで印が消えるように入力中の値で比べる） */
function actHandFromForm() {
  var C = actCalc(), ratios = {}, sites = [];
  SITE_UI.forEach(function (s) {
    var c = $(s.chk), ri = $(s.ratio);
    if (!c || !c.checked) return;
    sites.push(s.code);
    var v = ri ? txt(ri.value).trim() : '';
    if (/^[0-9]{1,3}$/.test(v) && Number(v) <= 100) ratios[s.code] = Number(v);
  });
  return C ? C.handRatios(ratios, sites) : null;
}
function actPctText(pct) {
  var out = [];
  actCalc().OFFICES.forEach(function (k) { if (Object.prototype.hasOwnProperty.call(pct, k)) out.push(siteLabelOf(k) + ' ' + pct[k] + '%'); });
  return out.join('・');
}
function actFteText(fte) {
  if (!fte) return '';
  var out = [];
  actCalc().OFFICES.forEach(function (k) { if (fte[k] > 0) out.push(siteLabelOf(k) + ' ' + fte[k].toFixed(1)); });
  return '常勤換算 ' + (out.length ? out.join('・') + '（計 ' + fte.total.toFixed(1) + '）' : '0.0');
}
function renderActDetail() {
  var box = $('actBox'), line = $('actLine'), sub = $('actSub'), btn = $('actFill');
  if (!box || !line || !sub || !btn) return;
  var C = actCalc();
  var id = ST.detail && ST.detail.id;
  box.hidden = !id;
  if (!id) return;
  box.classList.remove('gap');
  btn.hidden = true;
  sub.textContent = '';
  var head = '勤怠の実績：';
  if (ACT.st === 'idle' || ACT.st === 'loading') { line.textContent = head + '読み込み中…'; return; }
  if (ACT.st !== 'ok' || !C) { line.textContent = head + actWhyText(ACT.why); return; }
  if (!ACT.norm.months.length) { line.textContent = head + '実績なし（勤怠の締めた月がありません）'; return; }
  var rows = ACT.norm.byMaster[id] || [];
  var label = C.monthsLabel(ACT.norm.months);
  if (!rows.length) { line.textContent = head + '実績なし（' + label + 'に、この方の勤怠がありません。勤怠管理で職員マスタと結ばれていない方もここに入ります）'; return; }
  var act = C.actualOf(rows, { workStyle: txt($('f_workStyle').value), primarySite: txt($('f_primarySite').value) });
  if (!(act.workMin > 0)) { line.textContent = head + '実績なし（' + label + 'に実働がありません）'; return; }
  var hand = actHandFromForm(), cmp = C.compare(ACT.norm, id, hand, act, { kitchen: !!ST.detail.kitchenDerived });
  if (cmp.state === 'imported') {
    /* freee から取り込んだ月分は実働を全部主の事業所に入れているので、事業所ごとの値は出さない（比べない・入れない） */
    line.textContent = head + label + '　実働 ' + Math.round(act.workMin / 60) + '時間';
    sub.textContent = 'freee から取り込んだ月分を含みます。取り込んだ月分は事業所ごとの内訳が無いため、兼務比率・常勤換算は出さず、比べていません。';
    return;
  }
  line.textContent = head + label + '　兼務比率 ' + actPctText(act.pct) + '　' + actFteText(act.fte);
  var notes = [];
  if (cmp.state === 'gap') {
    box.classList.add('gap');
    notes.push('⚠ 手で入れた兼務比率と最大 ' + cmp.maxGap + 'ポイント違います（幅 ' + C.DEF.gapPt + 'ポイントを超えています）');
  }
  else if (cmp.state === 'unknown') notes.push('主の事業所が決まっていない勤務があるため、比べていません');
  else if (cmp.state === 'kitchen') notes.push('厨房の方の兼務比率は法人設定から出した値のため、比べていません');
  else if (cmp.state === 'nohand') notes.push('兼務比率が入っていないため、比べていません');
  else if (cmp.state === 'other') notes.push('勤怠に無い区分（居宅など）に比率があるため、比べていません');
  if (act.fullShort) notes.push('常勤の時間（週' + C.DEF.weekHours + '時間・有休を含む）に届いていない月分があります');
  if (act.unknownMin >= 1) notes.push('常勤換算には主の事業所が分からない ' + Math.round(act.unknownMin / 60) + '時間を入れていません');
  notes.push('常勤換算は標準様式1 の数え方で、常勤の時間を週' + C.DEF.weekHours + '時間として数えた目安です（シフト作成の常勤換算とは基準の時間が違うことがあります）。職員マスタには保存しません');
  sub.textContent = notes.join('。') + '。';
  /* 比べられる時（勤怠に無い区分・分からない分が無い）で、比率を保存できる受け口の時だけ「実績の比率を入れる」 */
  btn.hidden = !(capsHas('siteRatio') && (cmp.state === 'gap' || cmp.state === 'ok' || cmp.state === 'nohand') && Object.keys(act.pct).length > 0);
  btn.disabled = cmp.state === 'ok' && cmp.maxGap === 0;
}
/* 「実績の比率を入れる」: 欄へ入れるだけ。保存は人が「保存」を押した時 */
function onActFill() {
  var C = actCalc();
  if (!C || ACT.st !== 'ok' || !ST.detail || !ST.detail.id) return;
  var rows = ACT.norm.byMaster[ST.detail.id] || [];
  var act = C.actualOf(rows, { workStyle: txt($('f_workStyle').value), primarySite: txt($('f_primarySite').value) });
  var vals = C.fillValues(act, actHandFromForm());
  var changed = 0, added = [];
  SITE_UI.forEach(function (s) {
    if (!Object.prototype.hasOwnProperty.call(vals, s.code)) return;
    var c = $(s.chk), ri = $(s.ratio), g = $(s.grp);
    if (!c || !ri) return;
    if (!c.checked && vals[s.code] > 0) { c.checked = true; if (g) g.hidden = false; changed++; added.push(siteLabelOf(s.code)); }
    if (c.checked && ri.value !== String(vals[s.code])) { ri.disabled = false; ri.value = String(vals[s.code]); changed++; }
  });
  syncSiteRatios();
  onFormInput();
  /* 所属に足した事業所があれば名前を出す（所属は勤怠・シフトなども読むので、保存の前に確かめられるように） */
  toast(!changed ? '兼務比率はもう実績の値と同じです'
    : '兼務比率の欄に実績の値を入れました' + (added.length ? '（所属に「' + added.join('」「') + '」を足しました）' : '') + '。「保存」を押すまで保存されません');
}
function initAct() {
  var btn = $('actFill');
  if (btn) btn.addEventListener('click', onActFill);
  ['f_workStyle', 'f_primarySite'].forEach(function (id) { var el = $(id); if (el) el.addEventListener('change', renderActDetail); });
}

/* 所属事業所の欄をこの方の値で作り直す。居宅（休止中）は付いている方にだけ出す＝外せる */
function fillSites(r) {
  var ratios = siteRatiosOf(r);
  SITE_UI.forEach(function (s) {
    var chk = $(s.chk), ri = $(s.ratio), grp = $(s.grp);
    var on = belongsToSite(r, s.code);
    if (chk) chk.checked = on;
    if (ri) ri.value = Object.prototype.hasOwnProperty.call(ratios, s.code) ? String(ratios[s.code]) : '';
    /* 使う事業所は出す・使わない事業所は印のある方だけ出す（2026-10-11 から法人設定で入れ替わるので、出す側も書く） */
    if (grp) grp.hidden = !siteIsActive(s.code) && !on;
  });
  syncSiteRatios();
}

/* チェックの入っていない事業所の比率欄は空にして押せなくする。
   合計が100でないときだけ注意を1行出す（保存は止めない）。
   サーバーが兼務比率を持たない版なら、比率欄だけ使えなくする（チェックは従来どおり使える） */
function syncSiteRatios() {
  var canRatio = capsHas('siteRatio');
  var total = 0, n = 0, bad = 0;
  SITE_UI.forEach(function (s) {
    var chk = $(s.chk), ri = $(s.ratio);
    if (!chk || !ri) return;
    var on = !!chk.checked;
    if (!on && ri.value !== '') ri.value = '';
    ri.disabled = !on || !canRatio;
    var v = txt(ri.value).trim();
    /* 数え方は collectForm と同じにする。ここだけ小数を数えると、
       「合計100%」と出ているのに保存されない値ができる（2026-09-10 レビュー 中3） */
    if (on && v !== '') {
      if (/^[0-9]{1,3}$/.test(v) && Number(v) <= 100) { total += Number(v); n++; }
      else bad++;
    }
  });
  renderActDetail();
  var w = $('w_sites');
  if (!w) return;
  var msg = '';
  if (ST.caps === null) msg = '接続を確かめられていないため、兼務比率はまだ入力できません。設定画面の「接続テスト」で確かめてください';
  else if (!canRatio) msg = '職員マスタの Google の受け口が古い版のため、兼務比率はまだ保存できません。管理者へ知らせてください';
  else if (bad) msg = '兼務比率は 0〜100 の整数で入れてください（小数や範囲外は保存されません）';
  else if (n && total !== 100) msg = '兼務比率の合計が100%になっていません（現在 ' + total + '%）。このままでも保存できます';
  w.textContent = msg;
  w.hidden = !msg;
}

function fillForm(r) {
  Object.keys(FORM_MAP).forEach(function (k) { $(FORM_MAP[k]).value = txt(r[k]); });
  /* 職員Noが空の方（取込前に登録された等）には、次に空いている番号を候補として薄く示す。
     勝手に入れはしない（原則6）。人が打つか、この番号を見て決められるようにするだけ。 */
  $('f_legacyNo').placeholder = txt($('f_legacyNo').value) ? '' : nextLegacyNo();
  $('f_onLeave').checked = !!r.onLeave;
  var em = toArr(r.emergencyJson)[0] || {};
  $('f_emName').value = txt(em.name);
  $('f_emRel').value = txt(em.relation);
  $('f_emPhone').value = txt(em.phone);
  var codes = {};
  toArr(r.qualsJson).forEach(function (q) { if (q && q.code) codes[q.code] = true; });
  Array.prototype.forEach.call($('qualChips').children, function (b) {
    var c = b.getAttribute('data-code'), on = !!codes[c];
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.textContent = (on ? '✓ ' : '') + labelOf('qualCodes', c);
  });
  syncCwDate();
  $('f_cwDate').value = txt(ST.detail && ST.detail.quals && ST.detail.quals.cw ? ST.detail.quals.cw.acquiredOn : '');
  $('f_empIns').value = '';
  $('f_empIns').placeholder = '••••（「表示」で確認）';
  $('f_empIns').readOnly = true;
  $('f_empIns').setAttribute('aria-readonly', 'true');
  $('insShow').hidden = false;
  $('insHide').hidden = true;
  ['e_name', 'e_hireDate', 'e_retireDate', 'e_birthDate', 'e_careStartDate', 'e_cwDate',
    'e_primarySite', 'e_empIns'].forEach(function (id) {
      $(id).hidden = true; $(id).textContent = '';
    });
  ['f_name', 'f_hireDate', 'f_retireDate', 'f_birthDate', 'f_careStartDate', 'f_cwDate',
    'f_primarySite'].forEach(function (id) {
      $(id).removeAttribute('aria-invalid');
    });
  fillSites(r);
  fillCmtPicker(r);
  refreshDateNotes();
  updateLegacyDup();
}

function collectForm() {
  var o = {};
  Object.keys(FORM_MAP).forEach(function (k) { o[k] = txt($(FORM_MAP[k]).value).trim(); });
  o.note = txt($('f_note').value);
  o.onLeave = !!$('f_onLeave').checked;
  var em = { name: txt($('f_emName').value).trim(), relation: txt($('f_emRel').value).trim(), phone: txt($('f_emPhone').value).trim() };
  o.emergencyJson = (em.name || em.relation || em.phone) ? [em] : [];
  var quals = [];
  Array.prototype.forEach.call($('qualChips').children, function (b) {
    if (b.getAttribute('aria-pressed') !== 'true') return;
    var code = b.getAttribute('data-code');
    var src = (ST.detail && ST.detail.quals) ? ST.detail.quals[code] : null;
    var q = { code: code };
    if (src && txt(src.label)) q.label = txt(src.label);        /* その他の名称は画面に無いので元の値を持ち回る */
    var acq = (code === 'cw') ? txt($('f_cwDate').value) : txt(src ? src.acquiredOn : '');
    if (acq) q.acquiredOn = acq;
    quals.push(q);
  });
  o.qualsJson = quals;
  /* 所属事業所は画面のチェックが正（2026-09-10.8 で編集できるようにした）。
     欄の無い列だけ、これまでどおり読み込んだ値をそのまま持ち回る */
  BOOL_FIELDS.forEach(function (k) {
    if (k === 'onLeave') return;
    var chk = $(SITE_CHK_BY_COL[k] || '');
    o[k] = chk ? !!chk.checked : !!(ST.detail && ST.detail.base[k]);
  });
  /* 足した区分の所属は、受け口が区分の一覧に対応している時だけ送る。欄の無い区分（知らない区分）の印は持ち回る */
  if (capsHas('siteList')) {
    var xs = [];
    SITE_UI.forEach(function (s) { var c = $(s.chk); if (!s.col && c && c.checked) xs.push(s.code); });
    xSitesOf(ST.detail ? ST.detail.base : null).forEach(function (c) {
      var known = false;
      SITE_UI.forEach(function (s) { if (s.code === c) known = true; });
      if (!known && xs.indexOf(c) < 0) xs.push(c);
    });
    o.sitesJson = xs;
  }
  /* 兼務比率はサーバーが対応している時だけ送る（対応していない版は受け付けない項目として全件中止になる） */
  if (capsHas('siteRatio')) {
    var ratios = {};
    SITE_UI.forEach(function (s) {
      var chk = $(s.chk), ri = $(s.ratio);
      if (!chk || !chk.checked || !ri) return;
      var v = txt(ri.value).trim();
      if (!/^[0-9]{1,3}$/.test(v)) return;          /* 空欄・整数でない値はキーを作らない */
      var nv = Number(v);
      if (nv < 0 || nv > 100) return;
      ratios[s.code] = nv;
    });
    /* 欄の無い足した区分（法人設定がまだ届かない・読めない）の比率は、所属と同じく持ち回る（反証レビュー 2026-12-06） */
    var br = (ST.detail && ST.detail.base && ST.detail.base.siteRatiosJson && typeof ST.detail.base.siteRatiosJson === 'object') ? ST.detail.base.siteRatiosJson : {};
    Object.keys(br).forEach(function (c) {
      if (!XCODE_RE_UI.test(c) || Object.prototype.hasOwnProperty.call(ratios, c)) return;
      var known = false;
      SITE_UI.forEach(function (s) { if (s.code === c) known = true; });
      if (!known && xSitesOf(ST.detail.base).indexOf(c) >= 0) ratios[c] = br[c];
    });
    o.siteRatiosJson = ratios;
  }
  /* 所属委員会もサーバーが対応している時だけ送る（対応していない版は受け付けない項目として全件中止になる） */
  if (capsHas('committee')) o.committeesJson = collectCmtPicker();
  if (ST.detail && ST.detail.insShown) o.empInsNo = txt($('f_empIns').value).trim();
  return o;
}

function detailDirty() {
  if (!ST.detail) return false;
  var cur = collectForm(), base = ST.detail.base, k;
  for (k in cur) {
    if (!Object.prototype.hasOwnProperty.call(cur, k)) continue;
    if (k === 'empInsNo') { if (!sameVal(txt(ST.detail.insBase), cur[k])) return true; continue; }
    if (!sameVal(base[k], cur[k], k)) return true;
  }
  return false;
}

function updateDerived() {
  var cur = collectForm();
  var asOf = asOfDate();
  var age = SC().age(cur.birthDate, asOf);
  $('f_age').value = (age === null || age === undefined) ? '—' : (age + '歳');
  var t = SC().tenure(cur.hireDate, cur.retireDate, asOf);
  $('f_tenure').value = (t && t.text) ? t.text : '—';
  var c = SC().tenure(cur.careStartDate, cur.retireDate, asOf);
  $('f_careYears').value = (c && typeof c.years === 'number') ? (c.years + '年') : '—';
  var w = $('f_cwDate').value ? SC().tenure($('f_cwDate').value, '', asOf) : null;
  $('f_cwYears').value = (w && typeof w.years === 'number') ? (w.years + '年') : '—';
  var si = statusInfo({ hireDate: cur.hireDate, retireDate: cur.retireDate, onLeave: cur.onLeave });
  $('dtStatus').textContent = si.mark + ' ' + si.text;
}

function updateDirtyUi() {
  var d = detailDirty();
  /* 登録できたか確かめている間は押せない（理由は dtState に出ている。2026-09-23.8） */
  $('dtSave').disabled = !d || ST.busy || !!(ST.detail && ST.detail.pending);
  $('dtCancel').disabled = !d;
}
function onFormInput() {
  updateDerived();
  updateDirtyUi();
  updateLegacyDup();
}

function showFieldError(fieldId, errId, msg) {
  var f = $(fieldId), e = $(errId);
  if (msg) {
    f.setAttribute('aria-invalid', 'true');
    e.textContent = '⚠ ' + msg;
    e.hidden = false;
  } else {
    f.removeAttribute('aria-invalid');
    e.textContent = '';
    e.hidden = true;
  }
}

function validateDetail() {
  var cur = collectForm(), bad = [];
  showFieldError('f_name', 'e_name', '');
  showFieldError('f_hireDate', 'e_hireDate', '');
  showFieldError('f_retireDate', 'e_retireDate', '');
  showFieldError('f_birthDate', 'e_birthDate', '');
  showFieldError('f_careStartDate', 'e_careStartDate', '');
  showFieldError('f_cwDate', 'e_cwDate', '');
  showFieldError('f_primarySite', 'e_primarySite', '');
  /* 読み取れない日付。ここで止めるので、以降の日付どうしの比べ算には 'YYYY-MM-DD' しか来ない */
  var badDate = {};
  DATE_FIELD_IDS.forEach(function (id) {
    var v = txt($(id).value).trim();
    if (!v || DATE_RE.test(v)) return;
    showFieldError(id, DATE_ERR_ID[id], DATE_BAD_MSG);
    badDate[id] = true;
    bad.push(id);
  });
  if (!cur.name) { showFieldError('f_name', 'e_name', '氏名を入れてください'); bad.push('f_name'); }
  if (!cur.hireDate) { showFieldError('f_hireDate', 'e_hireDate', '入職日を入れてください'); bad.push('f_hireDate'); }
  /* 主たる事業所は必須にしない（旧データの退職者は所属不明。空＝未設定・全体集計のみ） */
  if (!badDate.f_birthDate && !badDate.f_hireDate && cur.birthDate && cur.hireDate && cur.hireDate <= cur.birthDate) {
    showFieldError('f_hireDate', 'e_hireDate', '入職日は生年月日より後の日付にしてください'); bad.push('f_hireDate');
  }
  if (!badDate.f_retireDate && !badDate.f_hireDate && cur.retireDate && cur.hireDate && cur.retireDate < cur.hireDate) {
    showFieldError('f_retireDate', 'e_retireDate', '退職日は入職日以降にしてください'); bad.push('f_retireDate');
  }
  var cwDate = txt($('f_cwDate').value);
  if (!badDate.f_cwDate && cwDate && cwDate > SC().today()) {
    showFieldError('f_cwDate', 'e_cwDate', '取得日が未来の日付になっています'); bad.push('f_cwDate');
  }
  return bad;
}

function saveDetail() {
  if (!ST.detail || ST.busy) return;
  /* 登録できたか確かめている間は送らない（2026-09-23.8）。Ctrl+S はボタンを通らないので、ここで止める */
  if (ST.detail.pending) { showDetailPending(); return; }
  /* 厨房の導出で開いた方は、保存で所属と比率を実データに確定させる（下の kitchenDerived）。法人設定を読み込めていない間・
     開いた後で法人設定が変わった時に送ると、古い（既定の）比率がその方の行に書き込まれ、後で兼務先を変えても数え直しに
     入らなくなる（2026-10-11 レビュー 中）。送らずに止めて、取り直してから開き直してもらう */
  if (ST.detail.kitchenDerived && (ST.detail.corpStale || (capsHas('corp') && !CORP.loaded))) {
    setState('dtState', 'warn', '保存していません',
      ST.detail.corpStale ? '開いた後で法人設定（厨房の方の数え方）が変わりました。一覧に戻ってこの方を開き直してから保存してください。'
        : '法人設定（厨房の方の数え方）をまだ読み込めていません。設定タブの「法人設定」で「読み込み直す」を押し、この方を開き直してから保存してください。');
    return;
  }
  normalizeDateFields();                 /* 打ちかけの和暦も送る前に 'YYYY-MM-DD' へ直す */
  updateDerived();
  var bad = validateDetail();
  if (bad.length) { $(bad[0]).focus(); toast('赤い欄を直してください'); return; }
  var cur = collectForm();
  var cfg = loadCfg();
  var body, dropped = [];
  if (ST.detail.id) {
    var base = {}, k;
    for (k in ST.detail.base) { if (Object.prototype.hasOwnProperty.call(ST.detail.base, k)) base[k] = ST.detail.base[k]; }
    if (ST.detail.insShown) base.empInsNo = txt(ST.detail.insBase);
    var fields = SC().diffFields(base, cur) || {};
    ['name', 'hireDate'].forEach(function (f) {
      if (Object.prototype.hasOwnProperty.call(fields, f) && !txt(fields[f])) { delete fields[f]; dropped.push(fieldLabel(f)); }
    });
    /* 厨房の導出で開いた行は、差分が無くても所属4列と兼務比率を送って実データに確定させる。
       送らないと印が false のままで、次に開いた時にまた導出が働く（人が外した所属が戻る） */
    if (ST.detail.kitchenDerived) {
      var siteTouched = false;
      SITE_UI.forEach(function (su) { if (su.col && !!cur[su.col] !== !!ST.detail.base[su.col]) siteTouched = true; });
      if (cur.sitesJson && !sameVal(cur.sitesJson, ST.detail.base.sitesJson, 'sitesJson')) siteTouched = true;
      if (capsHas('siteRatio')) {
        SITE_UI.forEach(function (su) { if (su.col) fields[su.col] = !!cur[su.col]; });
        if (cur.sitesJson) fields.sitesJson = cur.sitesJson;
        fields.siteRatiosJson = cur.siteRatiosJson || {};
      } else if (siteTouched) {
        /* 兼務比率を保存できない版。所属だけは確定させないと、外した所属がまた導出で戻る。
           所属を触っていないなら何も送らない＝導出の 50:50 を黙って捨てない（レビュー 中2） */
        SITE_UI.forEach(function (su) { if (su.col) fields[su.col] = !!cur[su.col]; });
        if (cur.sitesJson) fields.sitesJson = cur.sitesJson;
      }
    }
    if (!Object.keys(fields).length) { toast('変更はありません'); return; }
    withSitesJson(fields, cur.sitesJson || xSitesOf(ST.detail.base));
    body = { rows: [{ id: ST.detail.id, rev: ST.detail.rev, fields: fields }], by: cfg.by || '' };
  } else {
    body = { creates: [{ tempId: 'new1', fields: cur }], by: cfg.by || '' };
  }
  var dt = ST.detail;
  ST.busy = true;
  /* 送っている間はこの画面を離れさせない（showScreen）。離れて別の方を開くと、応答がその方の画面に書き込まれる */
  dt.saving = true;
  updateDirtyUi();
  setState('dtState', '', '保存中…', 'サーバーに送っています。');
  /* 送る前にいた職員ID・送った内容を控える（書けたか分からない時に、その場で照合するため）。
     一覧を一度も読めていない時は、送る前にいた方が分からない＝known を null にして、照合で見分けられないと言う */
  dt.sent = { known: ST.loaded ? Object.keys(ST.byId) : null, form: cur };
  apiPost('bulkSave', body).then(function (d) {
    applyDetailResult(d, cur, dropped, null);
  }).catch(function (e) {
    /* 途中まで書けている応答（partial）は、書けた分だけ画面に反映してから案内する */
    if (isPartial(e)) { applyDetailResult(e, cur, dropped, e); return; }
    if (mayHaveWritten(e)) {
      /* 書けたか分からない（確定を確かめられなかった／応答を受け取れなかった 2026-09-23.8）。
         新規は職員IDを受け取れていないので、送り直すと同じ方が二重に登録され得る（サーバーが版を進める所で
         落ちると、新規を含んでも partial で返らない。2026-09-23.7 以前のサーバー。2026-09-23.9 からは職員ID付きの
         partial で返る）＝送り直しのボタンは出さず、「保存」を止めて、その場で
         一覧を読み直して照合する（本人裁定 2026-09-23「その場で照合」）。
         更新は版（rev）で照合される＝送り直しても二重には書かない */
      if (body.creates) {
        holdNewDetail(e, '登録できたか確かめられませんでした' + unsureWhy(e));
        return;
      }
      setState('dtState', 'warn', '保存できたか確かめられませんでした' + unsureWhy(e),
        '入力した内容はこの画面に残しています。「保存」をもう一度押すと送り直します。保存できていた時は「他の端末がこの方を先に保存しています」と出て止まる（二重には書きません）ので、「サーバー値を採用」を選んでください。',
        'もう一度保存する', function () { saveDetail(); });
      return;
    }
    setState('dtState', 'err', '保存に失敗しました（' + errText(e) + '）',
      errHint(e) + ' 入力した内容はこの画面に残しています。「保存」をもう一度押すと送り直します。' + errDetail(e),
      'もう一度保存する', function () { saveDetail(); });
  }).then(function () { ST.busy = false; dt.saving = false; updateDirtyUi(); },
          function () { ST.busy = false; dt.saving = false; updateDirtyUi(); });
}

/* 保存応答を画面へ反映する。partialErr が入っていれば「途中まで保存」の案内にする */
function applyDetailResult(d, cur, dropped, partialErr) {
  var created = Array.isArray(d.created) ? d.created : [];
  var applied = Array.isArray(d.applied) ? d.applied : [];
  var conflicts = Array.isArray(d.conflicts) ? d.conflicts : [];
  ST.ver = Number(d.ver) || ST.ver;
  if (conflicts.length) {
    var c = conflicts[0];
    ST.detail.conflict = { serverRev: Number(c.serverRev) || 0, serverRow: normRow(c.serverRow || {}) };
    showDetailConflict();
    return;
  }
  var unsure = !!(partialErr && isUnconfirmed(partialErr));
  if (created.length) {
    var nid = txt(created[0].id);
    var nrow = normRow(cur);
    nrow.id = nid;
    nrow.rev = Number(created[0].rev) || 1;
    if (unsure) {
      /* 職員IDは受け取ったが、登録が確定したか分からない（2026-09-23.8・引き継ぎ②）。書き込みが消えていると
         採番（nextId）も消え、同じIDが他端末の新規登録に振り直され得る＝一覧に仮の行を足さず（開いて使えないように）、
         その場で一覧を読み直して「そのIDに同じ氏名の方がいる」と確かめるまで「保存」「書類」を止める。
         newBase は新規のフォームの基準。登録できていなかった時に新規へ戻すために控える */
      ST.detail.pending = { kind: 'id', id: nid, sent: sentKey(cur), newBase: ST.detail.base };
    } else {
      ST.rows.push(nrow);
      ST.byId[nid] = nrow;
    }
    ST.detail.id = nid;
    ST.detail.rev = nrow.rev;
    ST.detail.base = normRow(nrow);
    if (!unsure) stampSavedRow(nrow, d.by);  /* 届いたか確かめ中の時は、まだ最終更新を入れない */
    $('dtMeta').textContent = dtMetaText(nrow, unsure ? '（確かめ中）' : '');
    buildListHead();
    renderList();
  } else if (applied.length) {
    var row = ST.byId[ST.detail.id];
    if (row) {
      Object.keys(cur).forEach(function (f) { if (f !== 'empInsNo') row[f] = cur[f]; });
      row.rev = Number(applied[0].rev) || row.rev;
      ST.detail.rev = row.rev;
      ST.detail.base = normRow(row);
      if (ST.detail.insShown) ST.detail.insBase = txt(cur.empInsNo);
      stampSavedRow(row, d.by);
      $('dtMeta').textContent = dtMetaText(row);
      refreshRow(row.id);
    }
  }
  $('dtName').textContent = txt(cur.name) || '（氏名未入力）';
  var warn = Array.isArray(d.warnings) ? d.warnings : [];
  if (unsure) {
    /* 書けたか分からない（サーバーが確定を確かめられなかった）。「保存できました」とは言わない。
       ・職員IDを受け取った新規 … 上で pending を立てた。確かめるまで「保存」「書類」を止める
       ・職員IDを受け取れなかった新規（新規の行を書く所で落ちた）… ⑨経路と同じく、その場で照合する
       ・更新 … 版（rev）で照合される＝押し直しても二重には書かない。読み直して確かめてもらう */
    var unsureTitle = (!created.length && !ST.detail.id) ? '登録できたか確かめられませんでした' : '保存できたか確かめられませんでした';
    if (created.length) showDetailPending(unsureTitle);
    else if (!ST.detail.id) holdNewDetail(partialErr, unsureTitle);
    else setState('dtState', 'warn', unsureTitle,
      '一覧に戻って「再読み込み」を押し、読み込めたこと（「読み込みに失敗しました」と出ていないこと）と、保存されているかを確かめてください。');
    toast(unsureTitle);
  } else if (partialErr) {
    var okN = created.length + applied.length;
    setState('dtState', 'warn', okN ? 'この方の分は保存できました' : '保存できませんでした',
      (okN ? '同じ送信のほかの行は保存できていません。' : 'サーバーが途中で止まりました。')
      + '一覧を取り直してから、残りを送り直してください。' + errDetail(partialErr));
    toast(okN ? '一部だけ保存しました' : '保存できませんでした');
  } else if (dropped.length) {
    setState('dtState', 'warn', '一部の項目は保存していません', dropped.join('・') + ' は空にできないため送っていません。値を入れて保存し直してください。');
    toast('保存しました');
  } else if (warn.length) {
    setState('dtState', 'warn', '保存しましたが確認事項があります', warn.map(function (w) { return txt(w); }).join(' / '));
    toast('保存しました');
  } else {
    setState('dtState', '', '', '');
    toast('保存しました');
  }
  updateDirtyUi();
  updateFilesBtn();          /* 新規は登録できた時点で「書類」が押せるようになる */
}

/* ── 登録できたか確かめる（2026-09-23.8）──────────────────────
   新規登録が書けたか分からない時は、この画面の「保存」を止め、その場で一覧を読み直して照合する
   （本人裁定 2026-09-23「その場で照合」。入力を消さずに済む）。止めている間の印が ST.detail.pending:
     kind 'create' … 職員IDを受け取れていない。送る前に無かった行から、氏名＋入職日（＋生年月日）が同じ方を探す
     kind 'id'     … 職員IDは受け取ったが確定が分からない。そのIDの行に同じ氏名の方がいるかを見る
   ★「保存」の入口は saveDetail だけ（ボタン・Ctrl+S・送り直しのボタン）。書類と雇用保険番号の表示も止める。 */
function sentKey(cur) { return { name: txt(cur.name), hireDate: txt(cur.hireDate), birthDate: txt(cur.birthDate) }; }
/* 氏名の照合は CSV 取込の名寄せと同じ（算出モジュールの normName。無い版では空白だけ外す） */
function nameKey(s) {
  var sc = SC();
  return (sc && typeof sc.normName === 'function') ? sc.normName(txt(s)) : txt(s).replace(/\s+/g, '');
}
function sameStaff(row, sent, nameOnly) {
  if (!row || !sent.name || nameKey(row.name) !== nameKey(sent.name)) return false;
  if (nameOnly) return true;
  if (txt(row.hireDate) !== sent.hireDate) return false;
  return !sent.birthDate || txt(row.birthDate) === sent.birthDate;
}
/* 職員IDを受け取れなかった新規の「保存」を止める。e は失敗の応答（期限の決め方に使う） */
function holdNewDetail(e, title) {
  var s = ST.detail.sent || { known: ST.loaded ? Object.keys(ST.byId) : null, form: collectForm() };
  ST.detail.pending = { kind: 'create', at: recheckAfter(e), known: s.known, form: s.form, sent: sentKey(s.form) };
  updateDirtyUi();
  showDetailPending(title);
}
function showDetailPending(title) {
  var p = ST.detail && ST.detail.pending;
  if (!p) return;
  var why = (p.kind === 'id')
    ? '職員ID ' + p.id + ' を受け取りましたが、登録が確定したかをサーバーが確かめられませんでした。登録できていなかった時は、この職員IDが別の方に振り直されていることがあるため、確かめるまで「保存」と「書類」を止めています。'
    : 'この画面で「保存」を押し直すと、登録されていた時に同じ方が二重に登録されるため、確かめるまで「保存」を止めています。'
      + (Date.now() < p.at ? 'サーバーがまだ書き込んでいる途中のことがあるため、「登録されていない」と判断できるのは ' + hhmm(p.at) + ' 以降です（登録されていれば、すぐに分かります）。' : '');
  setState('dtState', 'warn', title || '登録を確かめるまで保存できません',
    why + '下の「一覧を読み込み直して確かめる」を押すと、この方が登録されたかを確かめます（入力はこのまま残ります）。',
    '一覧を読み込み直して確かめる', recheckDetail);
}
function recheckDetail() {
  var dt = ST.detail, p = dt && dt.pending;
  if (!p) return;
  setState('dtState', '', '確かめています…', '職員データを取得しています。');
  reloadList(function (r) {
    if (ST.detail !== dt || dt.pending !== p) return;            /* 画面を離れた・もう確かめ済み */
    if (r !== 'ok') { showReloadNg('dtState', r, '一覧を読み込み直して確かめる', recheckDetail); return; }
    if (p.kind === 'id') { settleIdPending(dt, p); return; }
    var hits = ST.rows.filter(function (row) { return (!p.known || p.known.indexOf(txt(row.id)) < 0) && sameStaff(row, p.sent); });
    if (hits.length && !p.known) {
      /* 送る前に一覧を読めていなかった＝前からいた同姓同名の方と見分けられない。別の方を採ると、
         「保存」でその方の行を書き換えてしまうので、採らずに止めたままにする */
      setState('dtState', 'warn', '氏名・入職日が同じ方がいます',
        '職員ID ' + hits.map(function (x) { return txt(x.id); }).join('・')
        + ' の方がいます。送る前にこの画面が一覧を読み込めていなかったため、今回登録された方か、前から登録されていた方かを見分けられません。'
        + '一覧で開いて確かめてください。この画面の「保存」は止めたままにします。');
      return;
    }
    if (hits.length === 1) { adoptCreated(dt, p, hits[0]); return; }
    if (hits.length > 1) {
      setState('dtState', 'warn', '同じ方が ' + hits.length + '名 登録されています',
        '氏名・入職日が同じ方が新しく ' + hits.length + '名 登録されています（職員ID '
        + hits.map(function (x) { return txt(x.id); }).join('・') + '）。一覧で確かめてください。この画面の「保存」は止めたままにします。');
      return;
    }
    if (!reloadedSince(p.at)) {
      setState('dtState', 'warn', 'まだ見当たりません',
        'サーバーがまだ書き込んでいる途中のことがあるため、' + hhmm(p.at) + ' 以降に、もう一度下のボタンを押してください。「保存」はそれまで止めています（入力はこのまま残ります）。',
        '一覧を読み込み直して確かめる', recheckDetail);
      return;
    }
    dt.pending = null;
    updateDirtyUi();
    setState('dtState', 'ok', '登録されていませんでした', '「保存」を押すと登録します（入力はこのまま残っています）。');
  });
}
/* 登録されていた＝この画面をその方の編集に切り替える（applyDetailResult の新規と同じ控え方） */
function adoptCreated(dt, p, row) {
  var nrow = normRow(p.form);
  nrow.id = txt(row.id);
  nrow.rev = Number(row.rev) || 1;
  dt.pending = null;
  dt.id = nrow.id;
  dt.rev = nrow.rev;
  dt.base = normRow(nrow);
  stampSavedRow(nrow, row && row.updatedBy);   /* 読み直した一覧の行＝サーバーが記録した値 */
  $('dtMeta').textContent = dtMetaText(nrow);
  $('dtName').textContent = txt(p.form.name) || '（氏名未入力）';
  updateDirtyUi();
  updateFilesBtn();
  setState('dtState', 'ok', '登録されていました',
    '職員ID ' + nrow.id + ' で登録されていました。この画面はこの方の編集に切り替えました（「保存」を押しても二重には登録されません）。');
  toast('登録されていました');
}
/* 職員IDを受け取った新規。そのIDに同じ氏名の方がいれば確定。いなければ（消えた・別の方に振り直された）新規に戻す。
   ★サーバーは応答を返している＝その実行は終わっている。読み直しで見えない書き込みが後から入ることはない */
function settleIdPending(dt, p) {
  var row = ST.byId[p.id];
  dt.pending = null;
  if (row && sameStaff(row, p.sent, true)) {
    dt.rev = Number(row.rev) || dt.rev;
    if (dt.base) dt.base.rev = dt.rev;
    $('dtMeta').textContent = dtMetaText({ id: p.id, rev: dt.rev, updatedAt: row.updatedAt, updatedBy: row.updatedBy });
    updateDirtyUi();
    updateFilesBtn();
    setState('dtState', 'ok', '登録を確かめました', '職員ID ' + p.id + ' で登録されていました。「保存」と「書類」を使えます。');
    return;
  }
  dt.id = '';
  dt.rev = 0;
  dt.base = p.newBase;
  $('dtMeta').textContent = '未登録';
  updateDirtyUi();
  updateFilesBtn();
  setState('dtState', 'warn', '登録できていませんでした',
    (row ? '職員ID ' + p.id + ' は別の方に振り直されていました。' : '')
    + 'この方はまだ登録されていません。入力はこの画面に残しています。「保存」を押すと新規として登録します。');
}

function showDetailConflict() {
  var info = ST.detail.conflict;
  setState('dtState', 'err', '⚠ 他の端末がこの方を先に保存しています',
    'この画面の内容は保存していません（サーバーには1文字も書いていません）。どちらを残すか選んでください。');
  var box = $('dtState');
  box.appendChild(h('p', { cls: 'muted', text: 'サーバー側の更新: ' + (txt(info.serverRow.updatedAt) || '不明') + '／版 ' + info.serverRev }));
  box.appendChild(h('div', { cls: 'row' }, [
    h('button', {
      type: 'button', cls: 'btn sm', text: 'サーバー値を採用（入力を破棄）', onclick: async function () {
        if (!(await window.SUDialog.confirm('この画面の入力を破棄して、サーバーの内容に入れ替えます。よろしいですか？'))) return;
        var row = ST.byId[ST.detail.id];
        if (row) { Object.keys(info.serverRow).forEach(function (k) { row[k] = info.serverRow[k]; }); row.rev = info.serverRev || row.rev; refreshRow(row.id); }
        openDetail(ST.detail.id);
      }
    }),
    h('button', {
      type: 'button', cls: 'btn sm warnb', text: '自分の値で上書き（もう一度 保存を押す）', onclick: function () {
        var row = ST.byId[ST.detail.id];
        if (row) { row.rev = info.serverRev || row.rev; }
        ST.detail.rev = info.serverRev || ST.detail.rev;
        ST.detail.base = normRow(info.serverRow);
        ST.detail.conflict = null;
        setState('dtState', 'warn', '版を最新に合わせました', 'もう一度「保存」を押すと、この画面の内容で上書きします。');
        updateDirtyUi();
      }
    })
  ]));
}

function revealIns() {
  if (!ST.detail || !ST.detail.id) { toast('先に保存してから使えます'); return; }
  /* 確かめ中の職員IDは別の方に振り直されていることがある＝その方の番号を読み出さない（2026-09-23.8） */
  if (ST.detail.pending) { showDetailPending(); return; }
  showFieldError('f_empIns', 'e_empIns', '');
  $('insShow').disabled = true;
  /* 応答の前に別の職員・新規を開いたら、届いた番号は今の画面に入れない（入れると新規がその番号で登録される・2026-12-03） */
  var dt = ST.detail;
  apiPost('getSecure', { id: dt.id }).then(function (d) {
    if (ST.detail !== dt) return;
    ST.detail.insShown = true;
    ST.detail.insBase = txt(d.empInsNo);
    var f = $('f_empIns');
    f.value = txt(d.empInsNo);
    f.readOnly = false;
    f.removeAttribute('aria-readonly');
    f.placeholder = '';
    $('insShow').hidden = true;
    $('insHide').hidden = false;
    updateDirtyUi();
  }).catch(function (e) {
    if (ST.detail !== dt) return;
    showFieldError('f_empIns', 'e_empIns', errText(e) + '／' + errHint(e));
  }).then(function () { $('insShow').disabled = false; }, function () { $('insShow').disabled = false; });
}
async function hideIns() {
  if (!ST.detail) return;
  var v = txt($('f_empIns').value);
  var f = $('f_empIns');
  if (!sameVal(v, txt(ST.detail.insBase)) && !(await window.SUDialog.confirm('雇用保険番号の変更は保存されていません。隠すと入力は失われます。よろしいですか？'))) return;
  ST.detail.insShown = false;
  f.value = v ? ('••••' + v.replace(/[^0-9]/g, '').slice(-4)) : '';
  f.readOnly = true;
  f.setAttribute('aria-readonly', 'true');
  $('insShow').hidden = false;
  $('insHide').hidden = true;
  updateDirtyUi();
}

/* ════════════════════════════════════════════════════════════════
   添付書類（Drive保存）
   ・画面が持つのは目録（filesJson）だけ。PDF・画像の本体は Google ドライブ。
   ・filesJson はサーバー専用列。collectForm / diffFields / EXPORT_COLS / 取込には載せない。
   ・端末（stfm_*）には何も残さない。
   ════════════════════════════════════════════════════════════════ */
var FILE_KINDS = [
  ['resume', '履歴書'], ['license', '資格者証'], ['idcard', '免許証・身分証'],
  ['contract', '契約書'], ['health', '健康診断'], ['other', 'その他']
];
var FILE_MIMES = ['application/pdf', 'image/jpeg', 'image/png'];
var FILE_EXT_MIME = { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png' };
var FILE_MAX_BYTES = 10 * 1024 * 1024;
var FILE_MAX_COUNT = 100;
/* Drive のファイルIDに使われる文字だけ。ほかの文字が混ざったものは「開く」を出さない */
var FID_RE = /^[A-Za-z0-9_-]+$/;
var FD_PICK_HELP = 'ファイルは Google ドライブに保存します。この画面には保存しません。';
var fdOpener = null;

function capsHas(name) { return !!(ST.caps && ST.caps.indexOf(name) >= 0); }

function fileKindLabel(code) {
  var c = txt(code), out = '';
  FILE_KINDS.forEach(function (p) { if (!out && p[0] === c) out = p[1]; });
  return out || (c ? c : '—');
}
function fmtBytes(v) {
  var n = Number(v);
  if (!isFinite(n) || n < 0) return '—';
  if (n < 1024 * 1024) return String(Math.max(1, Math.round(n / 1024))) + ' KB';
  return String(Math.round(n / (1024 * 1024) * 10) / 10) + ' MB';
}
function fmtAdded(v) {
  var s = txt(v).slice(0, 10);
  return DATE_RE.test(s) ? s.replace(/-/g, '/') : '';
}
function normFile(o) {
  return {
    fid: txt(o && o.fid), name: txt(o && o.name), kind: txt(o && o.kind), title: txt(o && o.title),
    size: Number(o && o.size) || 0, mime: txt(o && o.mime), addedAt: txt(o && o.addedAt), by: txt(o && o.by)
  };
}

/* 開いている職員の書類目録（無ければ空） */
function detailFiles() {
  var id = ST.detail ? txt(ST.detail.id) : '';
  var row = id ? ST.byId[id] : null;
  return row ? toArr(row.filesJson) : [];
}

/* 「📎 書類 (n)」の件数と、押せないときの理由を作り直す */
function updateFilesBtn() {
  var b = $('filesBtn');
  if (!b) return;
  var id = ST.detail ? txt(ST.detail.id) : '';
  var cfg = loadCfg();
  var n = detailFiles().length;
  b.textContent = '📎 書類 (' + n + ')';
  b.setAttribute('aria-label', '添付書類 ' + n + '件');
  var why = '';
  if (!id) why = '先に保存してください';
  else if (ST.detail.pending) why = '登録を確かめるまで使えません（「一覧を読み込み直して確かめる」を押してください）';
  /* ログインだけで使っている端末（ST.live）は、書類の正本も新しい保存先の時だけ使える（Google ドライブへは接続先が無いと送れない） */
  else if ((!URL_OK_RE.test(cfg.url) || !cfg.token) && !(ST.live === true && window.SUDocLive && window.SUDocLive.liveNow('stf'))) why = '右上の歯車（設定）で接続先を設定してください';
  else if (ST.caps === null) why = '接続を確かめられていません。設定画面の「接続テスト」で確かめてください';
  else if (!capsHas('files')) why = '職員マスタの Google の受け口が古い版のため、まだ使えません。管理者へ知らせてください';
  b.disabled = !!why;
  if (why) b.setAttribute('title', why); else b.removeAttribute('title');
  /* title は指してみないと読めない。押せない理由は固定バーにも1行出す */
  var wy = $('filesWhy');
  if (wy) { wy.textContent = why; wy.hidden = !why; }
}

/* 疎通確認の送り先。接続先がある端末は今までどおり Google へ（apiPing）。接続先が無くログインだけで使っている端末（ST.live）は、
   新しい保存先の受け口へ ping を送る（Google へは送らない・2026-11-08）。どちらでもない時は null（呼ばない） */
function pingNow_() {
  if (URL_OK_RE.test(loadCfg().url)) return apiPing();
  if (ST.live === true) return apiPost('ping', {});
  return null;
}
/* サーバーが持っている機能を ping で確かめる（失敗しても画面は動かす） */
function refreshCaps() {
  var ping = pingNow_();
  if (!ping) { ST.caps = null; updateFilesBtn(); updateEnumBtn(); return Promise.resolve(); }
  return ping.then(function (d) {
    setCaps(d);
  }).catch(function () {
    ST.caps = null;
    updateFilesBtn();
    updateEnumBtn();
    syncCmtPicker();
    if (ST.screen === 'cmt') renderCmt();
    if (ST.detail) syncSiteRatios();
  });
}
function setCaps(d) {
  ST.caps = (d && Array.isArray(d.caps)) ? d.caps.map(txt) : [];
  updateFilesBtn();
  updateEnumBtn();
  syncCmtPicker();                       /* 所属委員会の欄を開ける／閉じる */
  if (ST.screen === 'cmt') renderCmt();
  if (ST.detail) syncSiteRatios();       /* 詳細を開いたまま分かった時に比率欄を開ける */
}

/* 保存された行の版を書き戻す（詳細フォームの楽観ロックが古い版で競合しないように） */
function applyFilesRev(row, rev, by) {
  var n = Number(rev);
  if (isFinite(n) && n > 0) row.rev = n;
  if (ST.detail && txt(ST.detail.id) === txt(row.id)) {
    ST.detail.rev = row.rev;
    if (ST.detail.base) ST.detail.base.filesJson = toArr(row.filesJson);
    stampSavedRow(row, by);                /* 書類の追加・削除もサーバーは更新元・日時を書く（by は応答の記録した値） */
    $('dtMeta').textContent = dtMetaText(row);
  }
}

function fillFileKinds() {
  var s = $('fdKind');
  if (!s) return;
  clearNode(s);
  s.appendChild(h('option', { value: '' }, '— 選んでください'));
  FILE_KINDS.forEach(function (p) { s.appendChild(h('option', { value: p[0] }, p[1])); });
  s.value = '';
}

function renderFiles() {
  var body = $('fdBody');
  if (!body) return;
  clearNode(body);
  var arr = detailFiles();
  $('fdListWrap').hidden = !arr.length;
  $('fdEmpty').hidden = !!arr.length;
  arr.forEach(function (f) {
    var fid = txt(f && f.fid);
    var nm = txt(f && f.title) || txt(f && f.name) || 'この書類';
    var act = h('td', { cls: 'act' });
    if (window.SUDocLive && window.SUDocLive.liveNow('stf')) {
      /* 書類の正本が新しい保存先の時（統合 0065）は、新しい保存先から読んで別のタブで開く（ドライブの書類の URL では開けない書類がある） */
      act.appendChild(h('button', {
        type: 'button', cls: 'btn sm', text: '開く', 'aria-label': nm + ' を開く（別のタブ）',
        onclick: function () { openLiveFile(fid, nm); }
      }));
    } else if (FID_RE.test(fid)) {
      act.appendChild(h('a', {
        cls: 'open', href: 'https://drive.google.com/file/d/' + fid + '/view',
        target: '_blank', rel: 'noopener', 'aria-label': nm + ' を開く（別のタブ）', text: '開く'
      }));
    } else {
      act.appendChild(h('span', { cls: 'muted', text: 'このIDでは開けません' }));
    }
    var del = h('button', {
      type: 'button', cls: 'btn sm warnb', text: '削除', 'aria-label': nm + ' を削除',
      onclick: function () { removeFileEntry(fid, f); }
    });
    /* fid が読めなくても削除は押せる（サーバーは目録との一致で消すので、開けない要素も外せる） */
    del.disabled = ST.filesBusy;
    act.appendChild(del);
    body.appendChild(h('tr', null, [
      h('td', { text: fileKindLabel(f && f.kind) }),
      h('td', { text: txt(f && f.title) }),
      h('td', { text: txt(f && f.name) }),
      h('td', { cls: 'num', text: fmtBytes(f && f.size) }),
      h('td', { cls: 'num', text: fmtAdded(f && f.addedAt) }),
      act
    ]));
  });
}

/* 新しい保存先の書類を開く（統合 0065）。押した時にすぐ空のタブを開き（後から開くとポップアップとして止められる）、読めたらそのタブに出す。
   タブを開けない端末では、端末に保存させる（名前に形の拡張子を付ける）。読んだ中身は端末に残さない（タブの URL は5分で捨てる） */
var openingLive = false;
var LIVE_EXT = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png' };
function openLiveFile(fid, nm) {
  var id = ST.detail ? txt(ST.detail.id) : '';
  if (!id || !txt(fid) || openingLive) return;   /* 押している間は重ねて開かない（空のタブを何枚も開かない） */
  openingLive = true;
  var w = null;
  try { w = window.open('', '_blank'); } catch (e) { w = null; }
  setState('fdState', '', '取り出しています…', '新しい保存先から書類を読んでいます。');
  window.SUDocLive.open('stf', id, txt(fid)).then(function (r) {
    openingLive = false;
    if (!r || !r.ok || !r.blob) {
      try { if (w) w.close(); } catch (e) { /* 何もしない */ }
      setState('fdState', 'err', '開けませんでした', txt(r && r.error) || 'もう一度お試しください。');
      return;
    }
    var url = URL.createObjectURL(r.blob);
    if (w) { w.location.href = url; }
    else {
      var a = document.createElement('a');
      var ext = LIVE_EXT[txt(r.blob.type)] || '', base = txt(nm) || 'document';
      a.href = url; a.download = (ext && base.slice(-ext.length).toLowerCase() !== ext) ? base + ext : base; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    }
    /* 開いたタブで「保存」を押せるよう、5分は残す（ページを閉じれば消える） */
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) { /* 何もしない */ } }, 300000);
    setState('fdState', '', '', '');
  }, function () { openingLive = false; });
}

function setFilesBusy(on) {
  ST.filesBusy = !!on;
  $('fdUpload').disabled = ST.filesBusy;
  $('fdUpload').textContent = ST.filesBusy ? '送信中…' : 'アップロード';
  $('fdFile').disabled = ST.filesBusy;
  $('fdKind').disabled = ST.filesBusy;
  $('fdTitleIn').disabled = ST.filesBusy;
  /* 送信中は「閉じる」も止める（Esc と同じ。2026-09-23.8）。閉じて開き直すと送信中の印が外れ、
     同じ書類をもう一度送れてしまう */
  $('fdClose').disabled = ST.filesBusy;
  renderFiles();                       /* 送信中は削除も押せなくする（版がずれないように） */
}

function openFiles() {
  var b = $('filesBtn');
  if (!b || b.disabled) return;
  var id = ST.detail ? txt(ST.detail.id) : '';
  if (!id) return;
  var row = ST.byId[id];
  fdOpener = b;
  $('fdTitle').textContent = '添付書類 — ' + (txt(row && row.name) || '（氏名未入力）');
  $('fdFile').value = '';
  ST.dropFile = null;
  $('fdTitleIn').value = '';
  fillFileKinds();
  $('fdPick').textContent = FD_PICK_HELP;
  setState('fdState', '', '', '');
  setFilesBusy(false);
  setDropHot(false);
  bindWinDrop(true);                   /* 外に落とされてもブラウザがファイルを開かないようにする */
  var dlg = $('filesDlg');
  if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
}
function closeFiles() {
  if (ST.filesBusy) return;
  var dlg = $('filesDlg');
  bindWinDrop(false);                  /* close が起きない古い端末でも必ず外す */
  if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
}

function pickedFile() {
  var el = $('fdFile');
  if (el && el.files && el.files[0]) return el.files[0];
  return ST.dropFile || null;          /* 欄へ移せなかった端末で落としたファイル */
}
/* 種類が空で来る端末があるので、その時だけ拡張子から補う */
function fileMime(f) {
  var t = txt(f && f.type).toLowerCase();
  if (t === 'image/jpg') t = 'image/jpeg';
  if (t) return t;
  var m = /\.([A-Za-z0-9]+)$/.exec(txt(f && f.name));
  return m ? txt(FILE_EXT_MIME[m[1].toLowerCase()]) : '';
}
/* 送る前に画面側でも確かめる（サーバーに断られてから気づかせない） */
function checkPicked(f) {
  if (!f) return 'ファイルを選んでください。';
  if (FILE_MIMES.indexOf(fileMime(f)) < 0) {
    return 'この形式は保存できません。PDF・JPEG・PNG のいずれかを選び直してください。';
  }
  if (Number(f.size) > FILE_MAX_BYTES) {
    return 'ファイルが大きすぎます（' + fmtBytes(f.size) + '／上限 10MB）。スキャンの解像度を下げるか、分けて取り込んでから選び直してください。';
  }
  if (detailFiles().length >= FILE_MAX_COUNT) {
    return 'この方の書類は上限の ' + FILE_MAX_COUNT + '件に達しています。古い書類を削除してから追加してください。';
  }
  return '';
}
function onFilePick() {
  var f = pickedFile();
  if (!f) {
    $('fdPick').textContent = FD_PICK_HELP;
    setState('fdState', '', '', '');
    $('fdUpload').disabled = ST.filesBusy;
    return;
  }
  $('fdPick').textContent = txt(f.name) + '（' + fmtBytes(f.size) + '）';
  var msg = checkPicked(f);
  if (msg) {
    setState('fdState', 'warn', 'このファイルは送れません', msg);
    $('fdUpload').disabled = true;                     /* 送らずに止める（通信も起こさない） */
  } else {
    setState('fdState', '', '', '');
    $('fdUpload').disabled = ST.filesBusy;
  }
}

/* ── ドラッグ&ドロップ（2026-09-10.3 追加）──────────────
   落としたファイルは「ファイルを選ぶ」欄へ入れ直し、検査も送信もこれまでと同じ経路に流す。
   この画面は1件ずつ送る作りなので、2件以上落とされたら最初の1件だけを受け取る。 */
function setDropHot(on) {
  var z = $('fileDrop');
  if (z) z.classList.toggle('hot', !!on);
}
/* ダイアログの外に落とされた時に、ブラウザがそのファイルを開いて画面が変わるのを止める */
function blockWinDrop(e) { if (e) e.preventDefault(); }
function bindWinDrop(on) {
  if (on) {
    window.addEventListener('dragover', blockWinDrop);
    window.addEventListener('drop', blockWinDrop);
  } else {
    window.removeEventListener('dragover', blockWinDrop);
    window.removeEventListener('drop', blockWinDrop);
  }
}
function setDroppedFile(f) {
  var el = $('fdFile');
  ST.dropFile = null;
  if (!el) { ST.dropFile = f; return; }
  el.value = '';                                       /* 前に選んだファイルを必ず外してから入れ直す */
  try {
    if (typeof DataTransfer === 'function') {
      var dt = new DataTransfer();
      dt.items.add(f);
      el.files = dt.files;
    }
  } catch (err) { /* 欄へ移せない端末。下の控えで受ける */ }
  if (!(el.files && el.files.length === 1)) ST.dropFile = f;
}
function onDropOver(e) {
  e.preventDefault();                                  /* これが無いと drop が起きない */
  if (e.dataTransfer) { try { e.dataTransfer.dropEffect = ST.filesBusy ? 'none' : 'copy'; } catch (err) { /* 端末による */ } }
  setDropHot(!ST.filesBusy);
}
function onDropLeave(e) {
  if (e) e.preventDefault();
  setDropHot(false);
}
function onFileDrop(e) {
  e.preventDefault();
  setDropHot(false);
  if (ST.filesBusy) {
    setState('fdState', 'warn', 'いま送信中です', '前の書類を送り終えてから、もう一度落としてください。');
    return;
  }
  var list = (e.dataTransfer && e.dataTransfer.files) ? e.dataTransfer.files : null;
  var n = list ? list.length : 0;
  if (!n) {
    setState('fdState', 'warn', 'ファイルを受け取れませんでした',
      'フォルダやリンクではなく、ファイルそのものを落としてください。「ファイルを選ぶ」からも選べます。');
    return;
  }
  var f = list[0];
  var msg = checkPicked(f);                            /* 検査は「ファイルを選ぶ」と同じ */
  setDroppedFile(f);
  onFilePick();                                        /* ファイル名の表示・送れるかの判定も同じ経路 */
  if (n > 1) {
    if (msg) {
      setState('fdState', 'warn', 'このファイルは送れません',
        msg + '（' + n + '件落とされましたが、1件ずつお願いします。最初の1件だけを受け取りました）');
    } else {
      setState('fdState', 'warn', '1件ずつお願いします',
        n + '件落とされました。この画面は1件ずつ送る作りです。最初の1件「' + txt(f.name) +
        '」だけを受け取りました。残りは、これを送ったあとにもう一度落としてください。');
    }
  }
}
/* ドロップ領域はキーボードでも使えるボタン。押したら「ファイルを選ぶ」と同じ画面を開く */
function openFilePicker() {
  if (ST.filesBusy) {
    setState('fdState', 'warn', 'いま送信中です', '前の書類を送り終えてから、もう一度お選びください。');
    return;
  }
  var el = $('fdFile');
  if (el && typeof el.click === 'function') el.click();
}

function readAsB64(f) {
  return new Promise(function (resolve, reject) {
    var fr = new FileReader();
    fr.onerror = function () {
      reject(mkErr('ファイルを読めませんでした', 'ファイルが開かれたままになっていないか確かめ、もう一度選び直してください。'));
    };
    fr.onload = function () {
      var s = txt(fr.result), i = s.indexOf(',');
      var b64 = (s.slice(0, 5) === 'data:' && i > 0) ? s.slice(i + 1) : '';
      if (!b64) {
        reject(mkErr('ファイルを読み取れませんでした', '別の形式で保存し直してから、もう一度選び直してください。'));
        return;
      }
      resolve(b64);                                    /* 'data:…;base64,' を外した本体だけを送る */
    };
    fr.readAsDataURL(f);
  });
}

function uploadPicked() {
  if (ST.filesBusy) return;
  var id = ST.detail ? txt(ST.detail.id) : '';
  if (!id) {
    setState('fdState', 'warn', '先に職員を保存してください', 'この方はまだ登録されていません。「保存」で登録してから書類を追加してください。');
    return;
  }
  /* 前の追加が入ったか確かめるまで送らない（2026-09-23.8）。確かめられた時はここで外れて、そのまま送る */
  if (ST.fileHold[id] && checkFileHold(id)) return;
  var f = pickedFile();
  var msg = checkPicked(f);
  if (msg) { setState('fdState', 'warn', 'このファイルは送れません', msg); return; }
  var kind = txt($('fdKind').value);
  if (!kind) {
    setState('fdState', 'warn', '書類の種類を選んでください', '履歴書・資格者証・免許証・身分証・契約書・健康診断・その他 から選んでください。');
    $('fdKind').focus();
    return;
  }
  var title = txt($('fdTitleIn').value).trim().slice(0, 60);
  var cfg = loadCfg();
  /* 書けたか分からなかった時の照合に使う（送る前にあった書類ID・送った名前と種類と大きさ） */
  var known = detailFiles().map(function (x) { return txt(x && x.fid); });
  setFilesBusy(true);
  setState('fdState', '', '送信中…', 'Google ドライブに保存しています。大きいファイルは少し時間がかかります。');
  readAsB64(f).then(function (b64) {
    return apiPost('uploadFile', {
      id: id, name: txt(f.name).slice(0, 120), mime: fileMime(f), kind: kind,
      title: title, dataB64: b64, by: cfg.by || ''
    }, 120000);                                        /* 10MB の送信は 45 秒では終わらないことがある */
  }).then(function (d) {
    var row = ST.byId[id];
    var nf = normFile(d && d.file);
    ST.ver = Number(d && d.ver) || ST.ver;
    if (row && nf.fid) row.filesJson = toArr(row.filesJson).concat([nf]);
    if (row) applyFilesRev(row, d && d.rev, d && d.file && d.file.by);
    $('fdFile').value = '';
    ST.dropFile = null;
    $('fdTitleIn').value = '';
    $('fdPick').textContent = FD_PICK_HELP;
    renderFiles();
    updateFilesBtn();
    if (nf.fid) {
      setState('fdState', 'ok', '追加しました', fileKindLabel(nf.kind) + '「' + (nf.title || nf.name) + '」を保存しました。');
      toast('書類を追加しました');
    } else {
      setState('fdState', 'warn', '保存はできましたが一覧に出せませんでした',
        'サーバーの応答に書類の情報が足りません。いったん閉じて「再読み込み」を押し、一覧に出ているか確かめてください。');
    }
  }).catch(function (e) {
    if (mayHaveWritten(e)) {
      /* 送れたか送れていないか分からない（応答を受け取れなかった／サーバーが確定を確かめられなかった）。
         ここで「もう一度」と促すと同じ書類が2つ入る＝この方への追加を止め、書類の一覧を読み直して確かめる（2026-09-23.8） */
      var hold = ST.fileHold[id] = { at: recheckAfter(e), known: known,
        name: txt(f.name).slice(0, 120), kind: kind, size: Number(f.size) || 0 };
      setState('fdState', 'warn', e.aborted ? '送信に時間がかかっています' : '追加できたか確かめられませんでした' + unsureWhy(e),
        fileHoldText(hold), '書類の一覧を読み込み直す', function () { reloadForFiles(id); });
      return;
    }
    setState('fdState', 'err', '追加できませんでした（' + errText(e) + '）',
      errHint(e) + ' 選んだファイルはそのまま残しています。直したうえで、もう一度「アップロード」を押してください。' + errDetail(e, 3));
  }).then(function () { setFilesBusy(false); }, function () { setFilesBusy(false); });
}

/* ── 書類の追加の読み直し待ち（2026-09-23.8）─────────────────
   書けたか分からない追加の後は、その方への追加を止め、書類の一覧（＝職員一覧）を読み直して確かめる。
   送る前に無かった書類IDで、名前・種類・大きさが同じものがあれば「入っていた」（いつ読み直しても言える）。
   無ければ「入っていない」と言えるのは期限の後に始めた読み込みだけ（上の「読み直し待ち」の★）。 */
function fileNameKey(s) { return txt(s).replace(/[\r\n\t]/g, ' ').trim(); }   /* サーバーの validateUpload_ と同じ均し方 */
function landedFile(id, hold) {
  var row = ST.byId[id];
  var nm = fileNameKey(hold.name);
  return toArr(row && row.filesJson).filter(function (x) {
    var fid = txt(x && x.fid);
    return !!fid && hold.known.indexOf(fid) < 0 && fileNameKey(x.name) === nm && txt(x.kind) === hold.kind
      && (!hold.size || !Number(x.size) || Number(x.size) === hold.size);
  })[0] || null;
}
function fileHoldText(hold) {
  return '同じ書類が2つ入らないよう、この方への書類の追加は止めています。'
    + (Date.now() < hold.at ? 'サーバーがまだ保存している途中のことがあるため、' + hhmm(hold.at) + ' 以降に' : '')
    + '下の「書類の一覧を読み込み直す」を押して、書類が入っていないことを確かめてから追加してください（入っていれば、すぐに分かります）。';
}
function showFileHold(id) {
  var hold = ST.fileHold[id];
  if (!hold) return;
  setState('fdState', 'warn', '前の書類が入ったか、まだ確かめられていません', fileHoldText(hold),
    '書類の一覧を読み込み直す', function () { reloadForFiles(id); });
}
/* いまの一覧で前の追加を確かめる。true＝送らない（入っていた・まだ確かめられない）／false＝止めを外した */
function checkFileHold(id) {
  var hold = ST.fileHold[id];
  if (!hold) return false;
  var got = landedFile(id, hold);
  if (got) {
    delete ST.fileHold[id];
    $('fdFile').value = '';
    ST.dropFile = null;
    $('fdTitleIn').value = '';
    $('fdPick').textContent = FD_PICK_HELP;
    renderFiles();
    updateFilesBtn();
    setState('fdState', 'ok', '追加されていました', fileKindLabel(got.kind) + '「' + (txt(got.title) || txt(got.name))
      + '」は保存されていました。同じ書類が2つ入らないよう、選んだファイルは外しました。');
    return true;
  }
  if (!reloadedSince(hold.at)) { showFileHold(id); return true; }
  delete ST.fileHold[id];
  return false;
}
function reloadForFiles(id) {
  setState('fdState', '', '読み込み中…', '書類の一覧を取り直しています。');
  reloadList(function (r) {
    renderFiles();
    updateFilesBtn();
    if (r !== 'ok') { showReloadNg('fdState', r, '書類の一覧を読み込み直す', function () { reloadForFiles(id); }); return; }
    if (!ST.fileHold[id]) { setState('fdState', '', '', ''); return; }   /* もう確かめ済み */
    if (checkFileHold(id)) return;
    setState('fdState', 'ok', '書類は入っていませんでした', '「アップロード」を押すと追加します。');
  });
}

async function removeFileEntry(fid, f) {
  if (ST.filesBusy) return;
  var id = ST.detail ? txt(ST.detail.id) : '';
  if (!id || !txt(fid)) return;
  var nm = txt(f && f.title) || txt(f && f.name) || 'この書類';
  if (!(await window.SUDialog.confirm(nm + ' を書類の一覧から外します。\nGoogle ドライブの「削除済み」フォルダへ移動します。元に戻す時は Google ドライブで戻せます。\nよろしいですか？'))) return;
  var cfg = loadCfg();
  setFilesBusy(true);
  setState('fdState', '', '削除中…', 'サーバーに送っています。');
  apiPost('removeFile', { id: id, fid: txt(fid), by: cfg.by || '' }).then(function (d) {
    var row = ST.byId[id];
    ST.ver = Number(d && d.ver) || ST.ver;
    if (row) {
      row.filesJson = toArr(row.filesJson).filter(function (x) { return txt(x && x.fid) !== txt(fid); });
      applyFilesRev(row, d && d.rev, d && d.by);
    }
    renderFiles();
    updateFilesBtn();
    var ws = (d && Array.isArray(d.warnings)) ? d.warnings.map(txt).filter(function (w) { return !!w; }) : [];
    if (ws.length) {
      setState('fdState', 'warn', '一覧からは外しました', ws.join(' / ') + ' Google ドライブ側は手で移してください');
    } else {
      setState('fdState', 'ok', '削除しました', nm + ' を一覧から外しました。Google ドライブの「削除済み」フォルダに残っています。');
    }
    toast('書類を削除しました');
  }).catch(function (e) {
    if (mayHaveWritten(e)) {
      /* 応答を受け取れなかった＝削除は済んでいるかもしれない。「できませんでした」とは言わない（2026-12-03） */
      setState('fdState', 'warn', '削除できたか確かめられませんでした' + unsureWhy(e),
        '一覧を読み込み直してください（閉じて「再読み込み」を押すと最新の状態になります）。' + errDetail(e, 3));
      return;
    }
    setState('fdState', 'err', '削除できませんでした（' + errText(e) + '）',
      errHint(e) + ' 一覧はそのままです。閉じて「再読み込み」を押すと最新の状態になります。' + errDetail(e, 3));
  }).then(function () { setFilesBusy(false); }, function () { setFilesBusy(false); });
}

/* ════════════════════════════════════════════════════════════════
   ダッシュボード
   ════════════════════════════════════════════════════════════════ */
function currentPeriod() {
  var asOf = asOfDate();
  if (ST.dashPeriod === 'custom') {
    var f = DATE_RE.test(ST.dashFrom) ? ST.dashFrom : '';
    var t = DATE_RE.test(ST.dashTo) ? ST.dashTo : '';
    if (!f || !t || f > t) return null;
    return { from: f, to: t };
  }
  /* period(kind, y, m, asOf)。年度・暦年では月を使わないので null を渡す（ここで asOf を第3引数に
     渡すと基準日が届かず、過去の基準日で期間末をクランプできなくなる。2026-09-10 修正） */
  var p = SC().period(ST.dashPeriod, ST.dashYear, null, asOf);
  return (p && p.from && p.to) ? p : null;
}

function renderDash() {
  var cards = $('dashCards'), comp = $('dashComp');
  $('yearLabel').textContent = ST.dashYear ? (ST.dashYear + (ST.dashPeriod === 'fy' ? '年度' : '年')) : '—';
  $('yearBox').hidden = (ST.dashPeriod === 'custom');
  $('customBox').hidden = (ST.dashPeriod !== 'custom');
  if (!ST.loaded) {
    cards.hidden = true; comp.hidden = true;
    if (ST.loading) setState('dashState', '', '読み込み中…', '職員データを取得しています。');
    else setState('dashState', 'warn', '職員データがまだありません', '「一覧」で読み込むか、設定で接続先を入れてください。', '一覧を開く', function () { showScreen('list'); });
    $('rangeLabel').textContent = '—';
    return;
  }
  if (!ST.rows.length) {
    cards.hidden = true; comp.hidden = true;
    setState('dashState', '', '集計できる職員がいません', '職員を登録すると集計を表示します。');
    return;
  }
  var p = currentPeriod();
  if (!p) {
    cards.hidden = true; comp.hidden = true;
    setState('dashState', 'warn', '期間を決められません', '開始日と終了日を、開始日が先になるように入れてください。');
    $('rangeLabel').textContent = '—';
    return;
  }
  setState('dashState', '', '', '');
  $('rangeLabel').textContent = jpDate(p.from) + ' 〜 ' + jpDate(p.to) + '（基準日 ' + jpDate(asOfDate()) + '）';
  cards.hidden = false; comp.hidden = false;
  clearNode(cards);
  var asOf = asOfDate();
  var head = SC().headAt(ST.rows, asOf);
  cards.appendChild(kpiCard('在職者数', num(head), '名', '基準日 ' + jpDate(asOf) + ' 時点（期間ではありません）'));
  var tv = safeTurnover(p.from, p.to);
  /* 退職者数・入職者数は「指定した期間の実数」。離職率の脚注に小さく出すだけでは見落とされるため、
     独立したカードにして期間を明記する（2026-09-10 管理者の指摘） */
  var span = jpDate(p.from) + ' 〜 ' + jpDate(p.to);
  cards.appendChild(kpiCard('退職者数（期間）', num(tv && tv.leavers), '名', span));
  cards.appendChild(kpiCard('入職者数（期間）', num(tv && tv.hires), '名', span));
  cards.appendChild(kpiCard('離職率（期間）', pct(tv && tv.rate), '%', turnoverSub(tv), turnoverRef(tv)));
  var from12 = shiftYear(asOf, -1);
  var tv12 = from12 ? safeTurnover(from12, asOf) : null;
  cards.appendChild(kpiCard('離職率（直近12か月）', pct(tv12 && tv12.rate), '%', tv12 ? turnoverSub(tv12) : '—', turnoverRef(tv12)));
  cards.appendChild(kpiCard('平均勤続年数', num(SC().averageTenureYears(ST.rows, asOf)), '年', '在職者のみ'));
  cards.appendChild(kpiCard('平均年齢', num(SC().averageAge(ST.rows, asOf)), '歳', '在職者のみ（生年月日のある方）'));
  clearNode(comp);
  [['employmentType', '雇用区分別'], ['jobTitle', '職種別']].forEach(function (pair) {
    comp.appendChild(compCard(pair[1], pair[0]));
  });
  /* 事業所別は表（在籍数・退職者数・離職率）。古い計算モジュールでは従来の構成比カードに戻す */
  comp.appendChild(siteCard(p.from, p.to, asOf) || compCard('事業所別', 'primarySite'));
}

function shiftYear(d, n) {
  var m = DATE_RE.exec(txt(d));
  if (!m) return '';
  var y = Number(txt(d).slice(0, 4)) + n;
  return String(y) + txt(d).slice(4);
}
function safeTurnover(from, to) {
  try {
    var t = SC().turnover(ST.rows, from, to, {});
    return (t && typeof t === 'object') ? t : null;
  } catch (e) { return null; }
}
function num(v) {
  return (typeof v === 'number' && isFinite(v)) ? String(v) : '—';
}
function pct(v) {
  return (typeof v === 'number' && isFinite(v)) ? String(Math.round(v * 10) / 10) : '—';
}
/* 離職率カードの脚注。母数は平均在籍者数（人数）、rateRef は別の割り方の率なので分けて出す */
function turnoverSub(tv) {
  if (!tv) return '期首の在職者がいません';
  return '退職 ' + num(tv.leavers) + '名 ／ 母数（平均在籍者数） ' + num(tv.avgHead) + '名';
}
function turnoverRef(tv) {
  if (!tv || tv.rateRef === undefined || tv.rateRef === null) return '';
  return '参考（÷期首在籍）' + pct(tv.rateRef) + '%';
}
function kpiCard(title, value, unit, sub, ref) {
  var kids = [
    h('div', { cls: 't', text: title }),
    h('div', { cls: 'v' }, [document.createTextNode(value), h('span', { cls: 'u', text: unit })]),
    h('div', { cls: 'sub2', text: sub })
  ];
  if (ref) kids.push(h('div', { cls: 'sub2', text: ref }));
  return h('div', { cls: 'kpi' }, kids);
}
function compCard(title, key) {
  var card = h('div', { cls: 'cd' }, h('h3', { cls: 'sub', text: title }));
  var list = [];
  try { list = SC().composition(ST.rows, key) || []; } catch (e) { list = []; }
  if (!list.length) { card.appendChild(h('p', { cls: 'muted', text: 'データがありません' })); return card; }
  var max = 0;
  list.forEach(function (it) { if (Number(it.count) > max) max = Number(it.count); });
  list.forEach(function (it) {
    var w = max ? Math.round((Number(it.count) / max) * 100) : 0;
    var lab = (key === 'jobTitle') ? txt(it.label) : (labelOf(key, it.label) || txt(it.label) || '（未設定）');
    var bar = h('div', { cls: 'bar' }, h('span'));
    bar.firstChild.style.width = w + '%';
    card.appendChild(h('div', { cls: 'brow' }, [
      h('span', { cls: 'bl', text: lab }),
      h('span', { cls: 'bv', text: num(Number(it.count)) + '名（' + pct(Number(it.pct)) + '%）' }),
      bar
    ]));
  });
  return card;
}

/* 事業所別の在籍数・退職者数・離職率。数え方は実人数（兼務は所属する事業所すべてで1名）。
   計算モジュールが siteStats を持たない古い版なら null を返し、従来の構成比カードに戻す */
function siteCard(from, to, asOf) {
  var f = SC() ? SC().siteStats : null;
  if (typeof f !== 'function') return null;
  var list = [];
  try { list = f(ST.rows, from, to, asOf, {}) || []; } catch (e) { return null; }
  if (!list.length) return null;
  var body = h('tbody');
  list.forEach(function (x) {
    /* 居宅は休止中。在籍も退職者もいない期間は行ごと出さない（既存データは消さない） */
    if (x.site === 'cm' && !Number(x.head) && !Number(x.leavers)) return;
    var rate = pct(x.rate);
    body.appendChild(h('tr', null, [
      h('th', { scope: 'row', text: txt(x.label) }),
      h('td', { cls: 'num', text: num(x.head) + '名' }),
      h('td', { cls: 'num', text: num(x.leavers) + '名' }),
      h('td', { cls: 'num', text: (rate === '—') ? '—' : (rate + '%') })
    ]));
  });
  var tbl = h('table', { cls: 'small-tbl' }, [
    h('caption', { cls: 'sr-only', text: '事業所別の在籍数・退職者数・離職率' }),
    h('thead', null, h('tr', null, [
      h('th', { scope: 'col', text: '事業所' }),
      h('th', { scope: 'col', text: '在籍数' }),
      h('th', { scope: 'col', text: '退職者数' }),
      h('th', { scope: 'col', text: '離職率' })
    ])),
    body
  ]);
  return h('div', { cls: 'cd' }, [
    h('h3', { cls: 'sub', text: '事業所別' }),
    h('div', { cls: 'tbl-wrap' }, tbl),
    h('p', { cls: 'muted', text: '兼務の方は所属する事業所すべてで1名として数えます。合計は在職者数と一致しません。離職率の母数（平均在籍者数）は役員兼使用人を既定で除きます' })
  ]);
}

/* ════════════════════════════════════════════════════════════════
   CSV 取込
   ════════════════════════════════════════════════════════════════ */
var IMPORT_KEYS = [
  ['legacyNo', '職員No'], ['id', '職員ID'], ['name', '氏名'], ['kana', 'フリガナ'], ['gender', '性別'],
  ['birthDate', '生年月日'], ['hireDate', '入職日'], ['retireDate', '退職日'], ['jobTitle', '職種'],
  ['position', '役職'], ['employmentType', '雇用区分'], ['workStyle', '勤務形態'],
  ['primarySite', '主たる事業所'], ['phone', '電話'], ['address', '住所'], ['careStartDate', '介護就職'],
  ['siteFacility', '施設'], ['siteVisit', '訪問'], ['siteDay', '通所'], ['siteCm', '居宅'],
  ['quals', '資格'], ['qualDate', '資格取得日'], ['empInsNo', '雇用保険番号'], ['note', '備考']
];
/* 選び直したときに mapLegacyRow へ渡す見出し（旧スプシの見出し語に合わせる） */
var LEGACY_HEADER = {
  legacyNo: 'No', id: '職員ID', name: '氏名', kana: 'フリガナ', gender: '性別', birthDate: '生年月日',
  hireDate: '入職日', retireDate: '退職日', jobTitle: '職種', position: '役職', employmentType: '雇用',
  workStyle: '勤務形態', primarySite: '主たる事業所', phone: '連絡先', address: '住所',
  careStartDate: '介護就職', siteFacility: '施設', siteVisit: '訪問', siteDay: '通所', siteCm: '居宅',
  quals: '資格', qualDate: '資格取得日', empInsNo: '雇用保険番号', note: '備考'
};
var HEADER_ALIAS = {
  /* 見出しの別名は消さない（過去に書き出した CSV を読めなくしないため。'旧no' は改称前の見出し） */
  'no': 'legacyNo', '職員no': 'legacyNo', '旧no': 'legacyNo', '職員id': 'id', 'id': 'id',
  '氏名': 'name', '名前': 'name', '姓名': 'name', 'フリガナ': 'kana', 'ふりがな': 'kana', 'カナ': 'kana',
  '性別': 'gender', '生年月日': 'birthDate', '入職日': 'hireDate', '入社日': 'hireDate',
  '退職日': 'retireDate', '職種': 'jobTitle', '役職': 'position', '雇用': 'employmentType',
  '雇用形態': 'employmentType', '雇用区分': 'employmentType', '形態': 'employmentType',
  '勤務形態': 'workStyle', '主たる事業所': 'primarySite', '事業所': 'primarySite',
  '連絡先': 'phone', '電話': 'phone', '電話番号': 'phone', '携帯': 'phone', '住所': 'address',
  '介護就職': 'careStartDate', '施設': 'siteFacility', '訪問': 'siteVisit', '通所': 'siteDay',
  '居宅': 'siteCm', '資格': 'quals', '資格取得日': 'qualDate', '雇用保険番号': 'empInsNo', '備考': 'note'
};

/* 取り込む項目の名前。事業所の区分は今の名前で出す */
function importKeyLabel(p) { return SITE_CHK_BY_COL[p[0]] ? fieldLabel(p[0]) : p[1]; }
function guessKey(header) {
  var s = SC().normName(header);
  if (!s) return '';
  /* 事業所の区分は、施設情報で名前を変えた時も今の名前で読む（書き出した CSV の見出し）。今の名前を先に見て、旧い名前は後で見る（第6段 SM-02） */
  if (HEADER_ALIAS[s] && !SITE_CHK_BY_COL[HEADER_ALIAS[s]]) return HEADER_ALIAS[s];
  var site = '';
  SITE_UI.forEach(function (u) { if (!site && SC().normName(siteLabelOf(u.code)) === s) site = u.col; });
  if (site) return site;
  if (HEADER_ALIAS[s]) return HEADER_ALIAS[s];
  var hit = '';
  IMPORT_KEYS.forEach(function (p) { if (!hit && SC().normName(importKeyLabel(p)) === s) hit = p[0]; });
  return hit;
}

function onCsvFile(ev) {
  var file = ev.target.files && ev.target.files[0];
  $('impMapWrap').hidden = true;
  $('impResult').hidden = true;
  ST.imp = null;
  if (!file) { setState('impState', '', '', ''); return; }
  setState('impState', '', '読み込み中…', 'ファイルを解析しています。');
  var fr = new FileReader();
  fr.onerror = function () {
    setState('impState', 'err', 'ファイルを読めませんでした', 'ファイルが開かれたままになっていないか確かめ、もう一度選び直してください。');
  };
  fr.onload = function () {
    var text = decodeCsv(fr.result);
    if (text === null) {
      setState('impState', 'err', '文字コードを判別できませんでした', 'Excel なら「CSV UTF-8（カンマ区切り）」で保存し直してから選び直してください。');
      return;
    }
    var rows2d = [];
    try { rows2d = SC().parseCsv(text) || []; } catch (e) { rows2d = []; }
    rows2d = rows2d.filter(function (r) { return r && r.join('').trim() !== ''; });
    if (rows2d.length < 2) {
      setState('impState', '', 'このファイルには取り込む行がありません', '1行目が見出し、2行目以降がデータの CSV を選んでください。');
      return;
    }
    ST.imp = { header: rows2d[0].map(txt), body: rows2d.slice(1), sel: [], payloadJson: '', plan: null };
    ST.imp.sel = ST.imp.header.map(function (hd) { return guessKey(hd); });
    setState('impState', '', '読み込みました', ST.imp.body.length + '行を読み込みました。列の対応を確かめてください。');
    renderMapTable();
  };
  fr.readAsArrayBuffer(file);
}

function decodeCsv(buf) {
  try {
    var u = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return u;
  } catch (e) { /* UTF-8 でなければ Shift_JIS を試す */ }
  try {
    return new TextDecoder('shift_jis').decode(buf);
  } catch (e2) { return null; }
}

function renderMapTable() {
  var head = $('impMapHead'), body = $('impMapBody');
  clearNode(head); clearNode(body);
  head.appendChild(h('tr', null, [
    h('th', { scope: 'col', text: 'CSVの見出し' }),
    h('th', { scope: 'col', text: '取り込む項目' }),
    h('th', { scope: 'col', text: '1行目の値' })
  ]));
  ST.imp.header.forEach(function (hd, i) {
    var selId = 'map_' + i;
    var sel = h('select', { id: selId, 'aria-label': '「' + (hd || '（見出しなし）') + '」列の取り込み先' });
    sel.appendChild(h('option', { value: '__auto' }, '自動判定（見出しのまま）'));
    sel.appendChild(h('option', { value: '' }, '取り込まない'));
    IMPORT_KEYS.forEach(function (p) { sel.appendChild(h('option', { value: p[0] }, importKeyLabel(p))); });
    sel.value = ST.imp.sel[i] ? ST.imp.sel[i] : '__auto';
    sel.addEventListener('change', function () {
      ST.imp.sel[i] = (sel.value === '__auto') ? guessKey(ST.imp.header[i]) : sel.value;
      ST.imp.autoAt = ST.imp.autoAt || {};
      ST.imp.autoAt[i] = (sel.value === '__auto');
      $('impResult').hidden = true;
      ST.imp.payloadJson = '';
    });
    var sample = txt((ST.imp.body[0] || [])[i]);
    body.appendChild(h('tr', null, [
      h('th', { scope: 'row', text: hd || '（見出しなし）' }),
      h('td', null, sel),
      h('td', { text: sample.length > 24 ? sample.slice(0, 24) + '…' : sample })
    ]));
  });
  $('impMapWrap').hidden = false;
}

function mappedHeader() {
  return ST.imp.header.map(function (hd, i) {
    var selEl = $('map_' + i);
    var raw = selEl ? selEl.value : (ST.imp.sel[i] || '__auto');
    if (raw === '__auto') {
      /* 名前を変えた事業所の区分の見出しは、取り込みの規則（mapLegacyRow）が読む旧い見出しへ置き換える（今の名前のままなら同じ語） */
      var g = guessKey(hd);
      return (g && SITE_CHK_BY_COL[g]) ? LEGACY_HEADER[g] : hd;
    }
    if (raw === '') return '';
    return LEGACY_HEADER[raw] || hd;
  });
}

function buildImportPlan() {
  var hdr = mappedHeader();
  var plan = { creates: [], updates: [], same: [], ask: [] };
  ST.imp.body.forEach(function (cells, idx) {
    var res = null;
    try { res = SC().mapLegacyRow(hdr, cells); } catch (e) { res = null; }
    if (!res || !res.fields) {
      plan.ask.push({ no: idx + 2, name: txt(cells[0]), issues: ['この行を読み取れませんでした'] });
      return;
    }
    /* calc.js の issues は {key, reason} の配列。理由の文だけを表示に使う（文字列で来ても通す） */
    var issues = Array.isArray(res.issues) ? res.issues.map(function (x) { return txt(x && typeof x === 'object' ? x.reason : x); }) : [];
    var fields = res.fields;
    if (!txt(fields.name)) issues.push('氏名が読み取れません');
    var m = issues.length ? { row: null, issue: '' } : matchExisting(fields);
    if (m && m.issue) issues.push(m.issue);
    if (issues.length) { plan.ask.push({ no: idx + 2, name: txt(fields.name), issues: issues }); return; }
    if (m.row) {
      var diff = importDiff(m.row, fields);
      if (!Object.keys(diff).length) { plan.same.push({ no: idx + 2, name: txt(fields.name), id: m.row.id }); return; }
      plan.updates.push({ no: idx + 2, name: txt(fields.name), id: m.row.id, rev: m.row.rev, before: m.row, fields: diff });
    } else {
      plan.creates.push({ no: idx + 2, name: txt(fields.name), fields: cleanCreate(fields) });
    }
  });
  return plan;
}
function cleanCreate(fields) {
  var out = {}, k;
  for (k in fields) {
    if (!Object.prototype.hasOwnProperty.call(fields, k)) continue;
    if (k === 'id' || k === 'rev' || k === 'updatedAt' || k === 'updatedBy') continue;
    out[k] = fields[k];
  }
  return out;
}
function importDiff(existing, fields) {
  var out = {}, k;
  for (k in fields) {
    if (!Object.prototype.hasOwnProperty.call(fields, k)) continue;
    if (k === 'id' || k === 'rev' || k === 'updatedAt' || k === 'updatedBy') continue;
    var b = fields[k];
    if (b === '' || b === null || b === undefined) continue;        /* 空欄で既存を消さない */
    if (Array.isArray(b) && !b.length) continue;
    if (sameVal(existing[k], b)) continue;
    out[k] = b;
  }
  return out;
}
function matchExisting(fields) {
  if (txt(fields.id) && ST.byId[txt(fields.id)]) return { row: ST.byId[txt(fields.id)], issue: '' };
  var n = SC().normName(txt(fields.name));
  if (!n) return { row: null, issue: '氏名が読み取れません' };
  var cands = ST.rows.filter(function (r) { return SC().normName(r.name) === n; });
  if (!cands.length) return { row: null, issue: '' };
  var bd = txt(fields.birthDate);
  if (!bd) return { row: null, issue: '同じ氏名の職員がいますが、CSV に生年月日がないため同一人物か判断できません' };
  var exact = cands.filter(function (r) { return txt(r.birthDate) === bd; });
  if (exact.length === 1) return { row: exact[0], issue: '' };
  if (exact.length > 1) return { row: null, issue: '同じ氏名・生年月日の職員が複数登録されています' };
  var blank = cands.filter(function (r) { return !txt(r.birthDate); });
  if (blank.length) return { row: null, issue: '同じ氏名の職員がいますが、登録側に生年月日がありません' };
  return { row: null, issue: '' };
}

function runDryRun() {
  if (!ST.imp || ST.impBusy) return;
  if (!ST.loaded) { setState('impState', 'warn', '先に職員データを読み込んでください', '「一覧」を開いて読み込んでから、もう一度試算してください。'); return; }
  /* 取り込みの後は、一覧を読み直すまで試算しない（2026-09-23.8）。古い一覧で試算すると、取り込めた方が
     新規に数えられて二重に登録される（取り込みが成功した直後も、読み直しが済むまでは同じ） */
  if (ST.impHold) {
    if (!reloadedSince(ST.impHold)) { showImpHold(); return; }
    ST.impHold = 0;
  }
  setState('impState', '', '試算中…', 'サーバーに内容を確かめています。');
  var plan = buildImportPlan();
  ST.imp.plan = plan;
  var cfg = loadCfg();
  var payload = {
    rows: plan.updates.map(function (u) { return { id: u.id, rev: u.rev, fields: u.fields }; }),
    creates: plan.creates.map(function (c, i) { return { tempId: 'csv' + (i + 1), fields: c.fields }; }),
    by: 'CSV取込'
  };
  ST.imp.payloadJson = JSON.stringify(payload);
  if (!payload.rows.length && !payload.creates.length) {
    renderImportResult(plan, null);
    setState('impState', '', '取り込む内容がありません', '新規も更新もありませんでした。列の対応と「要確認」の行を見直してください。');
    return;
  }
  apiPost('dryRun', payload).then(function (d) {
    renderImportResult(plan, d);
    setState('impState', '', '試算しました', '内容を確かめて「取り込む」を押してください。');
  }).catch(function (e) {
    ST.imp.payloadJson = '';
    setState('impState', 'err', '試算に失敗しました（' + errText(e) + '）', errHint(e) + errDetail(e));
  });
}

function renderImportResult(plan, srv) {
  var head = $('impResHead'), body = $('impResBody');
  clearNode(head); clearNode(body);
  var conflicts = (srv && Array.isArray(srv.conflicts)) ? srv.conflicts.length : 0;
  var warns = (srv && Array.isArray(srv.warnings)) ? srv.warnings : [];
  $('impSummary').textContent = '新規 ' + plan.creates.length + '件／更新 ' + plan.updates.length
    + '件／要確認 ' + plan.ask.length + '件／変更なし ' + plan.same.length + '件'
    + (conflicts ? '／サーバー側が新しい ' + conflicts + '件' : '')
    + (warns.length ? '／注意 ' + warns.length + '件' : '')
    + '。要確認の行は取り込みません。空欄は既存の値を消しません。';
  head.appendChild(h('tr', null, [
    h('th', { scope: 'col', text: 'CSV行' }),
    h('th', { scope: 'col', text: '区分' }),
    h('th', { scope: 'col', text: '氏名' }),
    h('th', { scope: 'col', text: '内容' })
  ]));
  plan.creates.forEach(function (c) {
    body.appendChild(impRow(c.no, '新規', 'new', c.name, Object.keys(c.fields).map(function (k) { return fieldLabel(k) + '=' + fmtVal(k, c.fields[k]); }).join('、')));
  });
  plan.updates.forEach(function (u) {
    body.appendChild(impRow(u.no, '更新', 'upd', u.name, Object.keys(u.fields).map(function (k) {
      return fieldLabel(k) + '：' + fmtVal(k, u.before[k]) + ' → ' + fmtVal(k, u.fields[k]);
    }).join('、')));
  });
  plan.ask.forEach(function (a) {
    body.appendChild(impRow(a.no, '要確認', 'ask', a.name, a.issues.join(' / ') + '（取り込みません）'));
  });
  plan.same.forEach(function (s) {
    body.appendChild(impRow(s.no, '変更なし', '', s.name, '—'));
  });
  $('impRunBtn').disabled = !(plan.creates.length || plan.updates.length) || !ST.imp.payloadJson;
  $('impResult').hidden = false;
}
function impRow(no, kind, cls, name, detail) {
  return h('tr', null, [
    h('td', { cls: 'num', text: String(no) }),
    h('td', null, h('span', { cls: 'badge' + (cls ? ' ' + cls : ''), text: kind })),
    h('td', { text: txt(name) }),
    h('td', { text: txt(detail) })
  ]);
}

async function runImport() {
  if (!ST.imp || !ST.imp.plan || !ST.imp.payloadJson) { toast('先に「内容を確認する（試算）」を押してください'); return; }
  var plan = ST.imp.plan;
  var payload = {
    rows: plan.updates.map(function (u) { return { id: u.id, rev: u.rev, fields: u.fields }; }),
    creates: plan.creates.map(function (c, i) { return { tempId: 'csv' + (i + 1), fields: c.fields }; }),
    by: 'CSV取込'
  };
  if (JSON.stringify(payload) !== ST.imp.payloadJson) {
    setState('impState', 'err', '試算したときと内容が変わっています', '安全のため送信を中止しました。もう一度「内容を確認する（試算）」を押してから取り込んでください。');
    return;
  }
  if (!(await window.SUDialog.confirm('新規 ' + plan.creates.length + '件、更新 ' + plan.updates.length + '件を取り込みます。よろしいですか？'))) return;
  setState('impState', '', '取り込み中…', 'サーバーに送っています。');
  $('impRunBtn').disabled = true;
  /* 送っている間は試算も止める。試算は取り込む前の一覧で計画を作り直し、「取り込む」をまた押せるようにする
     ＝応答を待つ間に同じ新規をもう一度送れてしまう（ST.impHold は応答を受け取ってから立つ） */
  setImpBusy(true);
  apiPost('bulkSave', payload).then(function (d) {
    var created = Array.isArray(d.created) ? d.created.length : 0;
    var applied = Array.isArray(d.applied) ? d.applied.length : 0;
    var conflicts = Array.isArray(d.conflicts) ? d.conflicts.length : 0;
    setState('impState', 'ok', '取り込みました', '新規 ' + created + '件／更新 ' + applied + '件'
      + (conflicts ? '／競合で見送り ' + conflicts + '件（一覧を読み込み直してから、もう一度試算してください）' : '') + '。');
    ST.imp.payloadJson = '';
    $('impResult').hidden = true;
    ST.impHold = Date.now();             /* 取り込んだ方はまだ一覧に無い＝すぐ下の読み直しが済むまで試算させない */
    loadList(true);
  }).catch(function (e) {
    var unsure = mayHaveWritten(e);
    if (isPartial(e) || unsure) {
      /* 途中まで書けている、または書けたか分からない。同じ creates を送ると二重登録になるので、試算の控えを捨てて押せなくする。
         ★確定を確かめられなかった時は partial で返らないこともある（サーバーが版を進める所で落ちると、
           新規を含んでも ok:false だけで来る）＝partial かどうかで分けず、同じく止める
         ★一覧を読み直すまで試算も止める（2026-09-23.8）。下の loadList は失敗しても取込画面には出ないので、
           試算の入口（runDryRun）で「失敗の後に始めた読み込みが成功したか」を見る */
      var cN = partialList(e, 'created').length, aN = partialList(e, 'applied').length;
      ST.imp.payloadJson = '';
      ST.imp.plan = null;
      $('impRunBtn').disabled = true;
      $('impResult').hidden = true;
      ST.impHold = recheckAfter(e);
      if (unsure) {
        var wait = Date.now() < ST.impHold;
        setState('impState', 'warn', '取り込めたか確かめられませんでした（' + (isNoAnswer(e) ? errText(e) + '。' : '')
          + '新規 ' + payload.creates.length + '件／更新 ' + payload.rows.length + '件を送りました）',
          (wait ? 'サーバーがまだ書き込んでいる途中のことがあるため、' + hhmm(ST.impHold) + ' 以降に下の「一覧を読み込み直す」を押してください。'
                : '一覧を読み込み直しています。読み込めなかった時は、下の「一覧を読み込み直す」を押してください。')
          + '読み込み直すまで試算は止めています'
          + (payload.creates.length ? '（読み込み直す前に試算すると、取り込めた分が新規に数えられ、二重に登録されます）' : '')
          + '。読み込み直したら「内容を確認する（試算）」からやり直してください。取り込めていた方は、新規ではなく「変更なし」などとして出ます。',
          '一覧を読み込み直す', reloadForImport);
      } else {
        setState('impState', 'warn', '途中まで取り込みました（新規 ' + cN + '件／更新 ' + aN + '件）',
          '残りは取り込めていません。一覧を読み込み直したうえで、もう一度「内容を確認する（試算）」からやり直してください'
          + '（同じ内容をそのまま送ると、取り込めた分が二重に登録されます）。' + errDetail(e));
      }
      loadList(true);
      return;
    }
    setState('impState', 'err', '取り込みに失敗しました（' + errText(e) + '）', errHint(e) + ' 試算の内容は残しています。もう一度「取り込む」を押すと送り直します。' + errDetail(e));
    $('impRunBtn').disabled = false;
  }).then(function () { setImpBusy(false); }, function () { setImpBusy(false); });
}
function setImpBusy(on) {
  ST.impBusy = !!on;
  $('impDryBtn').disabled = ST.impBusy;
}
/* 試算を止めている理由と、読み直しのボタン（2026-09-23.8） */
function showImpHold() {
  var wait = Date.now() < ST.impHold;
  /* 待っている間は、読み直した後でも同じ案内になる（「まだ読み込めていません」とは言わない） */
  setState('impState', 'warn', '先に一覧を読み込み直してください',
    (wait ? 'サーバーがまだ書き込んでいる途中のことがあるため、' + hhmm(ST.impHold) + ' までは試算を止めています。'
            + hhmm(ST.impHold) + ' 以降に下のボタンで読み込み直してください。'
          : '前回の取り込みがどこまで入ったかを、この画面はまだ読み込めていません。下のボタンで読み込み直してから、「内容を確認する（試算）」を押してください。')
    + 'このまま試算すると、取り込めていた方が新規に数えられ、二重に登録されます。',
    '一覧を読み込み直す', reloadForImport);
}
function reloadForImport() {
  setState('impState', '', '読み込み中…', '職員データを取得しています。');
  reloadList(function (r) {
    if (r !== 'ok') { showReloadNg('impState', r, '一覧を読み込み直す', reloadForImport); return; }
    if (!reloadedSince(ST.impHold)) { showImpHold(); return; }
    ST.impHold = 0;
    setState('impState', 'ok', '一覧を読み込み直しました',
      '「内容を確認する（試算）」からやり直してください。取り込めていた方は、新規ではなく「変更なし」などとして出ます。');
  });
}

/* ════════════════════════════════════════════════════════════════
   CSV 書出
   ════════════════════════════════════════════════════════════════ */
var EXPORT_COLS = ['id', 'legacyNo', 'name', 'kana', 'birthDate', 'gender', 'phone', 'address',
  'emergencyJson', 'employmentType', 'jobTitle', 'position', 'siteFacility', 'siteVisit', 'siteDay',
  'siteCm', 'siteRatiosJson', 'primarySite', 'workStyle', 'hireDate', 'retireDate', 'onLeave',
  'careStartDate', 'qualsJson', 'note'];

function exportCell(row, k) {
  if (BOOL_FIELDS.indexOf(k) >= 0) return row[k] ? '1' : '0';
  /* 足した区分の所属は区分の名前を「・」でつなぐ（2026-12-06・取り込みは今は読まない＝仮置き） */
  if (k === 'sitesJson') return xSitesOf(row).map(function (c) { return siteLabelOf(c); }).join('・');
  if (k === 'qualsJson') {
    return toArr(row.qualsJson).map(function (q) {
      return labelOf('qualCodes', q && q.code) + (q && q.acquiredOn ? '(' + txt(q.acquiredOn) + ')' : '');
    }).join('・');
  }
  if (k === 'siteRatiosJson') {
    var r = siteRatiosOf(row), out = [];
    SITE_UI.forEach(function (s) {
      if (Object.prototype.hasOwnProperty.call(r, s.code)) out.push(siteLabelOf(s.code) + String(r[s.code]));
    });
    return out.join('/');
  }
  if (k === 'emergencyJson') return toArr(row.emergencyJson).length ? JSON.stringify(row.emergencyJson) : '';
  if (k === 'gender' || k === 'employmentType' || k === 'workStyle' || k === 'primarySite') return labelOf(k, row[k]);
  return txt(row[k]);
}

/* 労働者名簿（freee と同じ形・紙は staff-roster.js・2026-12-25）。読み込んである一覧だけを使い、通信も保存もしない */
function fillRosterWho() {
  var sel = $('rstWho'), keep = sel.value;
  while (sel.options.length > 2) sel.remove(2);
  if (ST.loaded && window.StaffRoster) window.StaffRoster.pick(ST.rows, 'all', '').forEach(function (r) { sel.appendChild(h('option', { value: r.id, text: (r.legacyNo ? txt(r.legacyNo) + ' ' : '') + (txt(r.name) || '（氏名未入力）') })); });
  sel.value = keep; if (sel.selectedIndex < 0) sel.value = 'in';
}
function runRoster() {
  if (!ST.loaded || !ST.rows.length) { setState('rstState', 'warn', '印刷する職員がいません', '先に「一覧」で職員データを読み込んでください。'); return; }
  if (!window.StaffRoster) { setState('rstState', 'err', '印刷の部品を読み込めていません', 'ページを読み込み直してください。'); return; }
  var rows = window.StaffRoster.pick(ST.rows, $('rstWho').value, asOfDate());
  if (!rows.length) { setState('rstState', 'warn', '印刷する職員がいません', '「出す職員」を選び直してください。'); return; }
  var noAddr = rows.filter(function (r) { return !r.address || !r.birthDate || !r.hireDate; }).length;
  setState('rstState', noAddr ? 'warn' : 'ok', rows.length + '名分の労働者名簿を組みました', noAddr ? '住所・生年月日・入職日のどれかが未入力の方が ' + noAddr + ' 名います（その欄は空欄です）。' : '');
  window.StaffRoster.print(rows, { sameAddr: $('rstSame').checked, genderOf: function (r) { return labelOf('gender', r.gender); } }, function (e) { setState('rstState', 'err', '印刷を開けませんでした（' + errText(e) + '）', ''); });
}

/* 介護福祉士の割合（通所・サービス提供体制強化加算・2026-12-31 本人指示）。窓と紙は staff-kyoka.js・数え方は svc-kyoka-calc.js。
   ここは材料（読み込んである一覧・勤怠の実績の読み口）と、この画面の道具を渡すだけ */
function kyokaInit() {
  if (!window.StaffKyoka) {
    $('kyokaBtn').addEventListener('click', function () { toast('画面の部品を読み込めていません。画面を読み込み直してください'); });
    return;
  }
  window.StaffKyoka.init({
    h: h, clearNode: clearNode, setState: setState, note: actNote, whyText: actWhyText, actual: actCalc,
    loaded: function () { return !!(ST.loaded && ST.rows.length); }, rows: function () { return ST.rows; },
    nameOf: function (id) { return ST.byId[id] ? txt(ST.byId[id].name) : ''; }, openDetail: openDetail,
    jobOf: function (id) { return ST.byId[id] ? txt(ST.byId[id].jobTitle) : ''; },
    today: function () { return SC().today(); }, hasLogin: stfmHasLogin_,
    rpc: function (name, args) {
      return stfmAuthLoad_().then(function () {
        if (!window.SUAuth || typeof window.SUAuth.client !== 'function') throw { why: 'part' };
        return window.SUAuth.client().rpc(name, args);
      });
    },
    facilityName: function () {
      try { return txt(window.SUFacility.nameOf('通所')) || txt(window.SUFacility.nameOf('施設名')); } catch (e) { return ''; /* 捨ててよい: 読めなければ刷らずに知らせる */ }
    }
  });
}

async function runExport() {
  if (!ST.loaded || !ST.rows.length) {
    setState('expState', 'warn', '書き出す職員がいません', '先に「一覧」で職員データを読み込んでください。');
    return;
  }
  var withIns = !!$('expIns').checked;
  var withCalc = !!$('expCalc').checked;
  var cols = EXPORT_COLS.slice();
  /* 足した区分がある時だけ、兼務比率の前に1列足す（足した区分が無ければ今と同じ列） */
  var hasX = (SC() && Array.isArray(SC().SITE_X) && SC().SITE_X.length) || ST.rows.some(function (r) { return xSitesOf(r).length > 0; });
  if (hasX) cols.splice(cols.indexOf('siteRatiosJson'), 0, 'sitesJson');
  if (withIns) cols.push('empInsNo');
  var msg = ST.rows.length + '名を CSV に書き出します。\n列数: ' + (cols.length + (withCalc ? 2 : 0))
    + '\n雇用保険番号: ' + (withIns ? '含める（取り扱いに注意してください）' : '含めない')
    + '\n年齢・勤続の列: ' + (withCalc ? '付ける' : '付けない')
    + '\n\n氏名・生年月日・住所・電話を含むファイルです。よろしいですか？';
  if (!(await window.SUDialog.confirm(msg))) return;
  setState('expState', '', '書き出しています…', '');
  var work = withIns ? fetchAllSecure() : Promise.resolve({});
  work.then(function (secure) {
    var header = cols.map(fieldLabel);
    if (withCalc) { header = header.concat(['年齢', '勤続年数']); }
    var out = [header];
    var asOf = asOfDate();
    ST.rows.forEach(function (row) {
      var line = cols.map(function (k) { return (k === 'empInsNo') ? txt(secure[row.id]) : exportCell(row, k); });
      if (withCalc) {
        var a = SC().age(row.birthDate, asOf);
        var t = SC().tenure(row.hireDate, row.retireDate, asOf);
        line = line.concat([(a === null || a === undefined) ? '' : String(a), (t && t.text) ? t.text : '']);
      }
      out.push(line);
    });
    var csv = SC().toCsv(out);
    var blob = new Blob([csv], { type: 'text/csv' });
    var url = URL.createObjectURL(blob);
    var a = h('a', { href: url, download: '職員一覧_' + SC().today().replace(/-/g, '') + '.csv' });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    setState('expState', 'ok', '書き出しました', ST.rows.length + '名分をダウンロードしました。保存先の取り扱いに注意してください。');
  }).catch(function (e) {
    setState('expState', 'err', '書き出しに失敗しました（' + errText(e) + '）', errHint(e));
  });
}

function fetchAllSecure() {
  var map = {}, i = 0;
  function step() {
    if (i >= ST.rows.length) return Promise.resolve(map);
    var row = ST.rows[i++];
    setState('expState', '', '雇用保険番号を取得中…', i + ' / ' + ST.rows.length + '名');
    return apiPost('getSecure', { id: row.id }).then(function (d) {
      map[row.id] = txt(d.empInsNo);
      return step();
    });
  }
  return step();
}

/* ════════════════════════════════════════════════════════════════
   設定
   ════════════════════════════════════════════════════════════════ */
function fillSettings() {
  var cfg = loadCfg();
  $('cfgUrl').value = cfg.url;
  $('cfgToken').value = cfg.token;
  $('cfgBy').value = cfg.by;
}
function onSaveCfg() {
  var url = txt($('cfgUrl').value).trim();
  if (url && !URL_OK_RE.test(url)) {
    setState('cfgState', 'err', '接続先URLの形が違います', 'https:// で始まる、職員マスタの Google の受け口の URL（終わりが /exec）を貼り付けてください。');
    $('cfgUrl').focus();
    return;
  }
  saveCfg({ url: url, token: txt($('cfgToken').value).trim(), by: txt($('cfgBy').value).trim() });
  ST.authOk = false;                    /* 接続先・合言葉が変わったかもしれない＝通るか確かめ直す（初回の案内） */
  setState('cfgState', 'ok', '保存しました', '「接続テスト」で通じるか確かめてください。');
  refreshCaps();
  loadList();
  loadEnums();
  loadCommittees();
  loadCorp();
  renderWiz();
}
function onTest() {
  setState('cfgState', '', '確認中…', 'サーバーに問い合わせています。');
  (pingNow_() || apiPing()).then(function (d) {
    setCaps(d);                       /* 使える機能はここでも取り直す（書類ボタンの可否に効く） */
    var caps = Array.isArray(d.caps) ? d.caps.join('・') : '—';
    setState('cfgState', 'ok', '接続できました', '版 ' + txt(d.build || d.ver) + '／使える機能: ' + caps
      + (d.authRequired === true && URL_OK_RE.test(loadCfg().url) ? '／合言葉が必要です' : ''));
    loadEnums();                      /* 合言葉が通るかも確かめる（初回の案内の2段目。疎通確認は合言葉を見ないため） */
  }).catch(function (e) {
    setState('cfgState', 'err', '接続できませんでした（' + errText(e) + '）', errHint(e));
  });
}

/* ════════════════════════════════════════════════════════════════
   法人設定（2026-10-11・監査10月版 第2版 職員マスタ）
   ・使う事業所と、厨房の方（事業所の印が1つも無い方）の兼務先・比率。正本はサーバー（meta.corpJson）。
   ・規則と既定は staff-master-calc.js（normCorp・setCorp）が正本。画面は表示と編集だけ。
   ・取れない（古いGAS・未接続）間は calc.js の既定のまま動く＝今と同じ。保存だけ止めて理由を出す。
   ════════════════════════════════════════════════════════════════ */
/* 後勝ちを断られた時のサーバーの文面（gas/staff-api.gs の CORP_CONFLICT_MSG と1字一句そろえる） */
var CORP_CONFLICT_MSG = '他の端末が先に法人設定を変えました。開き直してから、もう一度お願いします';
var CORP_CODES_DEF = ['facility', 'visit', 'day', 'cm'];
/* gen: 読み込みと保存の世代。遅れて届いた古い読み込みの応答は捨てる（保存の後に保存前の値へ戻さない） */
var CORP = { at: null, by: '', isDefault: true, loaded: false, busy: false, gen: 0, listOn: false, list: null };

function corpCodes() { return (SC() && Array.isArray(SC().SITE_CODES)) ? SC().SITE_CODES : CORP_CODES_DEF; }
function corpLabel(code) { var L = SC() ? SC().SITE_LABEL : null; return (L && L[code]) || code; }
function corpNow() {
  if (SC() && typeof SC().corp === 'function') { try { return SC().corp(); } catch (e) { /* 古い版に備える */ } }
  return { activeSites: ['facility', 'visit', 'day'], kitchenSites: { facility: 50, day: 50 } };
}

/* 欄は起動時に1回だけ作る（コードの4つは変わらない） */
function buildCorpForm() {
  var sw = $('corpSites'), kw = $('corpKitchen');
  if (!sw || !kw) return;
  clearNode(sw); clearNode(kw);
  corpCodes().forEach(function (c) {
    var w = document.createElement('span'); w.className = 'chkwrap';
    var cb = document.createElement('input'); cb.type = 'checkbox'; cb.id = 'corpA_' + c;
    var lb = document.createElement('label'); lb.htmlFor = cb.id; lb.textContent = corpLabel(c);
    cb.addEventListener('change', syncCorpForm);
    w.appendChild(cb); w.appendChild(lb); sw.appendChild(w);
    var f = document.createElement('div'); f.className = 'fld s3';
    var kl = document.createElement('label'); kl.htmlFor = 'corpK_' + c; kl.textContent = corpLabel(c) + '（%）';
    var ki = document.createElement('input'); ki.type = 'number'; ki.id = 'corpK_' + c;
    ki.min = '1'; ki.max = '100'; ki.step = '1'; ki.inputMode = 'numeric'; ki.autocomplete = 'off';
    ki.addEventListener('input', syncCorpForm);
    f.appendChild(kl); f.appendChild(ki); kw.appendChild(f);
  });
  fillCorpForm(corpNow());
}
function fillCorpForm(c) {
  if (CORP.listOn) { CORP.list = corpSeedList(c); buildCorpListForm(c.kitchenSites); return; }
  corpCodes().forEach(function (code) {
    var cb = $('corpA_' + code), ki = $('corpK_' + code);
    if (cb) cb.checked = c.activeSites.indexOf(code) >= 0;
    if (ki) ki.value = Object.prototype.hasOwnProperty.call(c.kitchenSites, code) ? String(c.kitchenSites[code]) : '';
  });
  syncCorpForm();
}
/* 使わない事業所の比率欄は押せなくする（値は残す＝チェックを戻せば元どおり。送るのは押せる欄だけ） */
function syncCorpForm() {
  if (CORP.listOn) { syncCorpList(); return; }
  var sum = 0, n = 0, locked = !!corpWhy() || CORP.busy;
  corpCodes().forEach(function (code) {
    var cb = $('corpA_' + code), ki = $('corpK_' + code);
    if (!cb || !ki) return;
    cb.disabled = locked;
    ki.disabled = locked || !cb.checked;
    if (!ki.disabled && txt(ki.value).trim() !== '') { sum += Number(ki.value) || 0; n++; }
  });
  var el = $('corpSum');
  if (el) el.textContent = n ? ('合計 ' + sum + '%' + (sum !== 100 ? '（100 にしてください）' : '')) : '兼務先がありません（1つ以上に比率を入れてください）';
}
function readCorpForm() {
  if (CORP.listOn) return readCorpList();
  var out = { activeSites: [], kitchenSites: {} };
  corpCodes().forEach(function (code) {
    var cb = $('corpA_' + code), ki = $('corpK_' + code);
    if (cb && cb.checked) out.activeSites.push(code);
    if (cb && cb.checked && ki && txt(ki.value).trim() !== '') out.kitchenSites[code] = Number(ki.value);
  });
  return out;
}
/* 保存の前に画面で見る（サーバーも同じ規則で見る）。問題が無ければ '' */
function corpFormError(o) {
  if (o.sites) { var le = corpListError(o); if (le) return le; }
  /* 区分の一覧が保存済みなのに、受け口が一覧に対応していない（1版戻した等）時は、旧い形で上書きして一覧を落とさない（受け口も断る） */
  else if (corpNow().sites) return '区分の一覧が新しい形で保存されています。受け口が古い版のため、ここでは保存できません。管理者へ知らせてください';
  var ks = Object.keys(o.kitchenSites), sum = 0, bad = '';
  if (!o.activeSites.length) return '使う事業所を1つ以上選んでください';
  if (!ks.length) return '厨房の方の兼務先を1つ以上選び、比率を入れてください';
  ks.forEach(function (k) {
    var v = o.kitchenSites[k];
    if (!isFinite(v) || Math.floor(v) !== v || v < 1 || v > 100) bad = bad || ('比率は 1〜100 の整数で入れてください（' + (o.sites ? corpListLabel(k) : corpLabel(k)) + '）');
    else sum += v;
  });
  if (bad) return bad;
  if (sum !== 100) return '厨房の比率の合計を 100 にしてください（いま ' + sum + '）';
  if (SC() && typeof SC().normCorp === 'function' && !SC().normCorp(o)) return '法人設定の形が正しくありません';
  return '';
}
/* ── 事業所の区分の一覧の編集（2026-12-06 本人指示「5つ以上も作れる様にし、削除・編集もできる様にして」）──
   受け口が 'siteList' を名乗る時だけ、「使う事業所」のチェックをこの一覧に替える。一覧＝使う区分。
   ・足す: 名前の欄を1行足す（コードは保存の時に決まったものを変えない）。12まで
   ・名前を変える: 欄を直す（旧い4つも変えられる。法人設定の名前が施設情報の名前より先・仮置き）
   ・消す: 在職中の職員（休職中・厨房の兼務を含む）が1人でもいる区分は消せない（2026-12-06 本人決定）。サーバーも保存の時に同じ判定で断る。
     足した区分は消しても墓標（gone）で一覧に残す＝コードを使い回さない・退職者の古い印に名前を出す
   ・初めて開いた時（法人設定に一覧が無い）は、今の使う事業所のうち、施設情報の offices に書いた事業所の分から始める
     （offices に無い事業所でも、在職中の職員がいれば残す＝勝手に消さない） */
var CORP_SITES_NOTE = '職員の詳細で、所属の欄を出す事業所です。外しても、その事業所に所属が付いている方には欄が出ます（外せるように）。';
var CORP_LIST_NOTE = '職員の詳細で所属の欄を出す区分です。足す・名前を変える・消すができます（' + 12 + 'まで・名前は8字まで）。在職中の職員がいる区分は消せません。保存を押すまで確定しません。';
var KIND_OF_SITE = { facility: '施設', visit: '訪問', day: '通所' };
function corpListMode() { return capsHas('siteList') && !!(SC() && typeof SC().normSites === 'function' && typeof SC().sitesInUse === 'function'); }
function corpListLabel(code) {
  var L = CORP.list || [];
  for (var i = 0; i < L.length; i++) if (L[i].code === code) return txt(L[i].label) || corpLabel(code);
  return corpLabel(code);
}
/* 施設情報の offices に名前が書いてある種類（施設・訪問・通所）。読めない時は null（絞らない） */
function officeKindsPresent() {
  try {
    var g = (window.SUFacility && typeof window.SUFacility.get === 'function') ? window.SUFacility.get() : null;
    if (!g || !Array.isArray(g.offices)) return null;
    var out = {};
    g.offices.forEach(function (o) { if (o && txt(o.name).trim()) out[o.kind] = true; });
    return out;
  } catch (e) { return null; }
}
function corpSeedList(c) {
  if (c && Array.isArray(c.sites)) return JSON.parse(JSON.stringify(c.sites));
  var kinds = officeKindsPresent(), out = [];
  (c && Array.isArray(c.activeSites) ? c.activeSites : []).forEach(function (code) {
    if (kinds && KIND_OF_SITE[code] && !kinds[KIND_OF_SITE[code]]) {
      /* offices に無い事業所は始めの一覧に入れない。ただし在職中の職員がいる（または一覧を読めていない）時は残す */
      if (!ST.loaded || SC().sitesInUse(ST.rows, [code], SC().today()).length) out.push({ code: code, label: corpLabel(code) });
      return;
    }
    out.push({ code: code, label: corpLabel(code) });
  });
  if (!out.length) (c && Array.isArray(c.activeSites) ? c.activeSites : []).forEach(function (code) { out.push({ code: code, label: corpLabel(code) }); });
  return out;
}
function corpLiveList() { return (CORP.list || []).filter(function (x) { return !x.gone; }); }
/* 一覧と厨房の比率の欄を作り直す。kitchen: 比率の初めの値（無ければ今の欄の値を引き継ぐ） */
function buildCorpListForm(kitchen) {
  var lw = $('corpList'), kw = $('corpKitchen');
  if (!lw || !kw) return;
  var keepK = {};
  Array.prototype.forEach.call(kw.querySelectorAll('input[id^="corpK_"]'), function (el) { keepK[el.id.slice(6)] = el.value; });
  clearNode(lw); clearNode(kw);
  corpLiveList().forEach(function (it) {
    var idx = CORP.list.indexOf(it);
    var row = h('div', { cls: 'row corp-site', 'data-code': it.code });
    var inId = 'corpL_' + it.code;
    row.appendChild(h('label', { cls: 'sr-only', 'for': inId }, '区分の名前'));
    var inp = h('input', { type: 'text', id: inId, maxlength: '8', autocomplete: 'off', val: it.label, 'aria-describedby': 'corpListNote' });
    inp.addEventListener('input', function () {
      CORP.list[idx].label = inp.value;
      var kl = document.querySelector('label[for="corpK_' + it.code + '"]'); if (kl) kl.textContent = (inp.value.trim() || '（名前なし）') + '（%）';
      syncCorpList();
    });
    row.appendChild(inp);
    row.appendChild(h('button', { type: 'button', cls: 'btn sm', 'aria-label': '「' + (it.label || '名前なし') + '」の区分を消す', onclick: function () { onCorpSiteDelete(it.code); } }, '消す'));
    lw.appendChild(row);
    var f = h('div', { cls: 'fld s3' });
    f.appendChild(h('label', { 'for': 'corpK_' + it.code }, (txt(it.label).trim() || '（名前なし）') + '（%）'));
    var ki = h('input', { type: 'number', id: 'corpK_' + it.code, min: '1', max: '100', step: '1', inputmode: 'numeric', autocomplete: 'off' });
    if (kitchen) ki.value = Object.prototype.hasOwnProperty.call(kitchen, it.code) ? String(kitchen[it.code]) : '';
    else ki.value = keepK[it.code] || '';
    ki.addEventListener('input', syncCorpForm);
    f.appendChild(ki); kw.appendChild(f);
  });
  syncCorpList();
}
function syncCorpList() {
  var sum = 0, n = 0, locked = !!corpWhy() || CORP.busy, live = corpLiveList();
  live.forEach(function (it) {
    var ki = $('corpK_' + it.code), inp = $('corpL_' + it.code);
    if (inp) inp.disabled = locked;
    if (!ki) return;
    ki.disabled = locked;
    if (txt(ki.value).trim() !== '') { sum += Number(ki.value) || 0; n++; }
  });
  Array.prototype.forEach.call(document.querySelectorAll('#corpList button'), function (b) { b.disabled = locked || live.length <= 1; });
  var add = $('corpSiteAdd');
  if (add) add.disabled = locked || live.length >= ((SC() && SC().SITE_MAX) || 12);
  var el = $('corpSum');
  if (el) el.textContent = n ? ('合計 ' + sum + '%' + (sum !== 100 ? '（100 にしてください）' : '')) : '兼務先がありません（1つ以上に比率を入れてください）';
}
function readCorpList() {
  var out = { sites: [], activeSites: [], kitchenSites: {} };
  /* まだ保存していない足した区分の名前が、一覧に無い旧い区分（居宅など）の名前と同じなら、その旧い区分を戻す
     （新しいコードを作らない＝その区分の旧い印を持つ方の所属がそのまま生きる・仮置き 2026-12-06） */
  var savedCodes = (corpNow().sites || []).map(function (x) { return x.code; });
  var inList = (CORP.list || []).map(function (x) { return x.code; });
  var legFree = {};
  ['facility', 'visit', 'day', 'cm'].forEach(function (c) { if (inList.indexOf(c) < 0) legFree[SC().normName(siteLabelOf(c))] = c; });
  (CORP.list || []).forEach(function (it) {
    var code = it.code, lab = txt(it.label).trim();
    if (!it.gone && SC().XCODE_RE.test(code) && savedCodes.indexOf(code) < 0 && lab && legFree[SC().normName(lab)]) {
      var leg = legFree[SC().normName(lab)];
      delete legFree[SC().normName(lab)];
      var ki0 = $('corpK_' + code);
      out.sites.push({ code: leg, label: lab });
      out.activeSites.push(leg);
      if (ki0 && txt(ki0.value).trim() !== '') out.kitchenSites[leg] = Number(ki0.value);
      return;
    }
    var x = { code: it.code, label: txt(it.label).trim() };
    if (it.gone) x.gone = true;
    out.sites.push(x);
    if (it.gone) return;
    out.activeSites.push(it.code);
    var ki = $('corpK_' + it.code);
    if (ki && txt(ki.value).trim() !== '') out.kitchenSites[it.code] = Number(ki.value);
  });
  return out;
}
/* 外した区分（今の使う区分にあって、新しい一覧に無い区分）。在職中の職員の判定に使う */
function corpRemovedCodes(o) {
  var now = corpNow().activeSites || [];
  return now.filter(function (c) { return o.activeSites.indexOf(c) < 0; });
}
function corpInUseText(hits) {
  return hits.map(function (x) { return x.label + ': ' + x.n + '名（' + x.names.join('、') + (x.n > x.names.length ? ' ほか' : '') + '）'; }).join('／');
}
function corpListError(o) {
  var live = o.sites.filter(function (x) { return !x.gone; }), names = [], i;
  if (!live.length) return '区分を1つ以上残してください';
  if (live.length > ((SC() && SC().SITE_MAX) || 12)) return '区分は' + ((SC() && SC().SITE_MAX) || 12) + 'までです';
  for (i = 0; i < live.length; i++) {
    var e = SC().siteLabelError(live[i].label, names);
    if (e) return e;
    names.push(SC().normName(live[i].label.trim()));
  }
  /* 一覧に入っていない旧い区分（居宅など）の今の名前とも重ねない（ダッシュボード・所属の欄に同じ名前が2つ並ぶため・反証レビュー 2026-12-06） */
  var inList = o.sites.map(function (x) { return x.code; });
  var LEG = ['facility', 'visit', 'day', 'cm'];
  for (i = 0; i < LEG.length; i++) {
    if (inList.indexOf(LEG[i]) >= 0) continue;
    var ln = siteLabelOf(LEG[i]);
    for (var j = 0; j < live.length; j++) {
      if (SC().normName(live[j].label.trim()) === SC().normName(ln)) return '「' + live[j].label.trim() + '」は、一覧に無い区分（' + ln + '）と同じ名前です。別の名前にしてください';
    }
  }
  var rm = corpRemovedCodes(o);
  if (rm.length) {
    if (!ST.loaded) return '区分を消す時は、先に職員の一覧を読み込んでください（在職中の方がいないかを確かめるため）';
    var hits = SC().sitesInUse(ST.rows, rm, SC().today());
    if (hits.length) return '区分を消せません（在職中の職員がいます）。先にその方々の所属を外してください。' + corpInUseText(hits);
  }
  return '';
}
async function onCorpSiteDelete(code) {
  if (corpWhy() || CORP.busy) return;
  var lab = corpListLabel(code);
  if (ST.loaded) {
    var hits = SC().sitesInUse(ST.rows, [code], SC().today());
    if (hits.length) {
      setState('corpState', 'warn', '「' + lab + '」は消せません', 'この区分に在職中の職員がいます。先にその方々の所属を外してください。' + corpInUseText(hits));
      return;
    }
  }
  if (!(await window.SUDialog.confirm('「' + lab + '」の区分を一覧から消します。\n保存を押すまで確定しません。よろしいですか？'))) return;
  var savedIt = null;
  (corpNow().sites || []).forEach(function (x) { if (x.code === code) savedIt = x; });
  var saved = !!savedIt;
  CORP.list = CORP.list.map(function (x) { return x; }).filter(function (x) {
    if (x.code !== code) return true;
    if (SC().XCODE_RE.test(code) && saved) { x.gone = true; x.label = savedIt.label; return true; }   /* 墓標の名前は保存した名前（直しかけの名前で形の確かめに落ちない） */   /* 保存した足した区分は墓標で残す */
    return false;
  });
  setState('corpState', '', '', '');
  buildCorpListForm(null);
}
function onCorpSiteAdd() {
  if (corpWhy() || CORP.busy) return;
  if (corpLiveList().length >= ((SC() && SC().SITE_MAX) || 12)) return;
  var taken = (CORP.list || []).map(function (x) { return x.code; });
  var code = SC().newSiteCode(function () { var a = new Uint32Array(1); window.crypto.getRandomValues(a); return a[0] / 4294967296; }, taken);
  if (!code) return;
  CORP.list.push({ code: code, label: '' });
  buildCorpListForm(null);
  var inp = $('corpL_' + code); if (inp) inp.focus();
}
function corpWhy() {
  var cfg = loadCfg();
  if ((!URL_OK_RE.test(cfg.url) || !cfg.token) && ST.live !== true) return '接続先URLと合言葉を入れて保存してください';
  if (ST.caps === null) return '接続を確かめられていません。「接続テスト」で確かめてください';
  if (!capsHas('corp')) return '職員マスタの Google の受け口を新しい版に替えると、ここで変えられます。管理者へ知らせてください（いまは既定のまま動いています）';
  if (!(SC() && typeof SC().setCorp === 'function')) return '画面の部品が古い版のままです。この画面を再読み込みしてください（続く時は管理者へ知らせてください）';
  if (!CORP.loaded) return 'いまの法人設定を読み込めていません。「読み込み直す」を押してください';
  return '';
}
function updateCorpUi() {
  var why = corpWhy(), s = $('corpSave'), r = $('corpReload'), w = $('corpWhy');
  if (!s) return;
  /* 受け口が区分の一覧に対応したら、使う事業所のチェックを区分の一覧の編集に替える（対応していない間は今のまま） */
  var lm = corpListMode();
  if (lm !== !!CORP.listOn && !CORP.busy) {
    CORP.listOn = lm;
    var sw = $('corpSites'), lw = $('corpListBox');
    if (sw) sw.hidden = lm;
    if (lw) lw.hidden = !lm;
    var note = $('corpSitesNote'); if (note) note.textContent = lm ? CORP_LIST_NOTE : CORP_SITES_NOTE;
    var lg = $('corpSitesLegend'); if (lg) lg.textContent = lm ? '事業所の区分' : '使う事業所';
    if (lm) fillCorpForm(corpNow()); else buildCorpForm();
  }
  s.disabled = !!why || CORP.busy;
  if (r) r.disabled = CORP.busy || !capsHas('corp');
  if (w) { w.textContent = why; w.hidden = !why; }
  var m = $('corpMeta');
  if (m) {
    var tx = '';
    if (CORP.loaded && CORP.isDefault) tx = '既定のままです（まだ一度も保存していません）';
    else if (CORP.loaded) {
      var at = fmtUpdatedAt(txt(CORP.at).replace(/#.*$/, ''));   /* 目印は「時刻#版」。時刻だけを出す */
      tx = at ? ('最終更新 ' + (CORP.by ? CORP.by + '　' : '') + at) : '';
    }
    m.textContent = tx; m.hidden = !tx;
  }
  syncCorpForm();
}
/* サーバーの応答を calc.js に当てる。中身が変わった時だけ、集計・一覧を描き直す */
function applyCorpResp(d) {
  var before = JSON.stringify(corpNow());
  var ok = !!(SC() && typeof SC().setCorp === 'function' && SC().setCorp(d && d.corp));
  if (ok) { rebuildXSites(); refreshSiteLabelsDom(); }   /* 区分の一覧・名前が変わったら詳細の欄と名前を合わせる */
  CORP.at = (d && typeof d.corpAt === 'string') ? d.corpAt : null;
  CORP.by = txt(d && d.corpBy).replace(/[\r\n\t]/g, ' ').trim().slice(0, 40);
  CORP.isDefault = !!(d && d.isDefault === true);
  CORP.loaded = ok && CORP.at !== null;
  if (ok && JSON.stringify(corpNow()) !== before) {
    if (ST.detail && ST.detail.kitchenDerived) ST.detail.corpStale = true;   /* 開いている厨房の方は開き直してから保存 */
    if (ST.screen === 'dash') renderDash();
    else if (ST.screen === 'list' && !ST.bulk) renderList();
  }
  return ok;
}
/* 起動時・接続設定の保存時・「読み込み直す」。取れなくても既定のまま動く（旧GASでも止めない） */
function loadCorp() {
  if (!cfgReady()) { updateCorpUi(); return Promise.resolve(false); }
  var gen = ++CORP.gen;
  return apiPost('getCorp', {}).then(function (d) {
    if (gen !== CORP.gen) return CORP.loaded;          /* 後から保存か読み込みが始まった＝古い応答は当てない */
    ST.authOk = true;                                  /* 合言葉が通った（初回の案内の2段目） */
    var ok = applyCorpResp(d);
    if (!CORP.busy) fillCorpForm(corpNow());
    updateCorpUi();
    return ok;
  }).catch(function () {
    if (gen !== CORP.gen) return CORP.loaded;
    CORP.loaded = false; updateCorpUi(); return false;
  });
}
function onCorpReload() {
  setState('corpState', '', '読み込み中…', 'いまの法人設定を取り直しています。');
  loadCorp().then(function (ok) {
    if (ok) setState('corpState', '', '', '');
    else setState('corpState', 'err', '読み込めませんでした', '接続先と合言葉を確かめてください。続く時は、職員マスタの Google の受け口の版を確かめるよう管理者へ知らせてください。いまは既定のまま動いています。');
  });
}
function setCorpBusy(on) { CORP.busy = !!on; updateCorpUi(); }
function saveCorp() {
  if ($('corpSave').disabled) return;
  var o = readCorpForm(), err = corpFormError(o);
  if (err) { setState('corpState', 'warn', '保存できません', err); return; }
  setCorpBusy(true);
  CORP.gen++;                                          /* 読み込み中の応答は捨てる（保存の結果を正にする） */
  setState('corpState', '', '保存中…', 'サーバーに送っています。');
  apiPost('setCorp', { corp: o, by: loadCfg().by, expect: CORP.at }).then(function (d) {
    applyCorpResp(d);
    fillCorpForm(corpNow());
    setState('corpState', 'ok', '保存しました', 'この端末の集計は今から、ほかの端末は次に開いた時から新しい設定になります。');
    toast('法人設定を保存しました');
  }).catch(function (e) {
    if (errText(e) === CORP_CONFLICT_MSG) {
      setState('corpState', 'err', CORP_CONFLICT_MSG,
        'この画面の内容は保存していません。「開き直す」で最新の法人設定を取り直してから、もう一度直してください。',
        '開き直す', function () { CORP.busy = false; onCorpReload(); });
      return;
    }
    setState('corpState', 'err', '保存できませんでした（' + errText(e) + '）', errHint(e) + errDetail(e, 3));
  }).then(function () { setCorpBusy(false); }, function () { setCorpBusy(false); });
}

/* ── 初回の案内（2026-10-11）。接続先が空のまま開いた端末だけ。閉じるまで（再読み込みしても）出す ── */
function wizSteps() {
  var cfg = loadCfg();
  return [URL_OK_RE.test(cfg.url) && !!cfg.token, ST.authOk === true, !!cfg.by];
}
function startWizIfNew() {
  var cfg = loadCfg();
  if ((URL_OK_RE.test(cfg.url) && cfg.token) || ST.live === true) return false;   /* ログインだけで使える（ST.live）端末にも出さない */
  if (lsGet(UI_KEYS.wiz) === '0') return false;        /* 一度閉じた端末には出し直さない */
  lsSet(UI_KEYS.wiz, '1');
  return true;
}
function renderWiz() {
  var card = $('wizCard');
  if (!card) return;
  var on = lsGet(UI_KEYS.wiz) === '1' && ST.live !== true;   /* ログインだけで使える端末には接続先の入力を求めない（端末の印は書き換えない） */
  card.hidden = !on;
  if (!on) return;
  var st = wizSteps(), all = st[0] && st[1] && st[2];
  ['wizS1', 'wizS2', 'wizS3'].forEach(function (id, i) {
    var li = $(id); if (!li) return;
    li.classList.toggle('done', st[i]);
    li.firstChild.textContent = st[i] ? '✓ 済み' : 'まだ';
  });
  $('wizTitle').textContent = all ? 'この端末の設定が済みました' : 'はじめに：この端末の設定';
}
function closeWiz() {
  lsSet(UI_KEYS.wiz, '0');
  renderWiz();
  var b = $('cfgUrl'); if (b) b.focus();
}

/* ════════════════════════════════════════════════════════════════
   選択肢の管理（雇用区分・資格。2026-09-10.6 追加）
   ・正本はサーバー（meta.enumsJson）。取れなければ calc.js の既定値のまま動く。
   ・「非表示」は新しく選ばせないだけで、既にその値が入っている方の表示には使う。
   ════════════════════════════════════════════════════════════════ */
var ENUM_GROUPS = [
  { g: 'employmentType', name: '雇用区分', body: 'edBodyEmp', add: 'edAddEmp' },
  { g: 'qualCodes', name: '資格', body: 'edBodyQual', add: 'edAddQual' }
];
var ENUM_LABEL_MAX = 30;
var ENUM_CODE_RE = /^[A-Za-z0-9_]{1,24}$/;
var ENUM_MAX_ROWS = 60;
/* 後勝ちを断られた時のサーバーの文面（gas/staff-api.gs の ENUM_CONFLICT_MSG と1字一句そろえる）。
   この文面の時だけ「開き直す」を出す＝入力し直しの手間を、他のエラーには掛けない */
var ENUM_CONFLICT_MSG = '他の端末が先に選択肢を変えました。開き直してから、もう一度お願いします';
/* 既定コード（calc.js が持っている分）は起動時に控える。サーバーが削除を断るので画面でも押せなくする */
var DEFAULT_ENUM_CODES = { employmentType: [], qualCodes: [] };
var edOpener = null;

/* サーバーが返した enumsAt を控える。文字列でなければ null＝古いGAS＝expect を送らない（従来どおり） */
function noteEnumsAt(d) {
  ST.enumsAt = (d && typeof d.enumsAt === 'string') ? d.enumsAt : null;
}
function isManagedEnum(group) { return group === 'employmentType' || group === 'qualCodes'; }
function enumGroupDef(group) {
  var out = null;
  ENUM_GROUPS.forEach(function (x) { if (x.g === group) out = x; });
  return out;
}
function snapshotDefaultEnumCodes() {
  ENUM_GROUPS.forEach(function (x) {
    DEFAULT_ENUM_CODES[x.g] = enumPairs(x.g).map(function (p) { return p[0]; });
  });
}
function isDefaultEnumCode(group, code) {
  return (DEFAULT_ENUM_CODES[group] || []).indexOf(txt(code)) >= 0;
}

function normEnumList(v) {
  if (!Array.isArray(v)) return null;
  var out = [], seen = {}, i, it;
  for (i = 0; i < v.length; i++) {
    it = v[i];
    var code = txt(it && it.code), label = txt(it && it.label);
    /* 形が違うものが1つでもあれば、そのグループは丸ごと使わない（中途半端な差し替えをしない） */
    if (!ENUM_CODE_RE.test(code) || !label || label.length > ENUM_LABEL_MAX || seen[code]) return null;
    seen[code] = true;
    out.push({ code: code, label: label, hidden: !!(it && it.hidden === true) });
  }
  return out.length ? out : null;
}
/* サーバーから来た選択肢を画面と calc.js に反映する。使えなければ何もしない（既定値のまま） */
function applyEnums(o) {
  if (!o || typeof o !== 'object') return false;
  var next = {}, got = false;
  ENUM_GROUPS.forEach(function (x) {
    var a = normEnumList(o[x.g]);
    if (a) { next[x.g] = a; got = true; }
    else if (ST.enums && ST.enums[x.g]) { next[x.g] = ST.enums[x.g]; }
  });
  if (!got) return false;
  ST.enums = next;
  if (SC() && typeof SC().setEnums === 'function') SC().setEnums(next);
  return true;
}
function serverEnumList(group) {
  var a = ST.enums && ST.enums[group];
  return Array.isArray(a) ? a : null;
}
function serverEnumLabel(group, code) {
  var a = serverEnumList(group), i;
  for (i = 0; a && i < a.length; i++) { if (a[i].code === code) return a[i].label; }
  return '';
}
/* 新しく選ばせる並び（「非表示」を除く）。管理していないグループは従来どおり */
function choicePairs(group) {
  if (!isManagedEnum(group)) return enumPairs(group);
  if (SC() && typeof SC().visibleEnum === 'function') {
    var v = SC().visibleEnum(group);
    if (Array.isArray(v)) {
      return v.map(function (p) { return [txt(p && p[0]), txt(p && p[1])]; });
    }
  }
  var a = serverEnumList(group);
  if (a) {
    return a.filter(function (x) { return !x.hidden; }).map(function (x) { return [x.code, x.label]; });
  }
  return enumPairs(group);
}

/* 詳細を開いた方が持っているコードは、「非表示」でも欄・チップに残す */
function detailKeepCodes() {
  var d = ST.detail, out = [], k;
  if (d && d.quals) {
    for (k in d.quals) { if (Object.prototype.hasOwnProperty.call(d.quals, k)) out.push(k); }
  }
  return out;
}
function rebuildDetailChoices() {
  var d = ST.detail;
  buildQualChips(detailKeepCodes());
  buildCmtPicker();
  fillSelect('f_employmentType', 'employmentType', '—', d && d.base ? d.base.employmentType : '');
}
/* 選択肢が入れ替わったあとに画面を作り直す。開きかけの詳細の入力は保つ（押した資格・選んだ区分） */
function refreshChoiceUi() {
  var pressed = [], cur = txt($('f_employmentType').value);
  Array.prototype.forEach.call($('qualChips').children, function (b) {
    if (b.getAttribute('aria-pressed') === 'true') pressed.push(txt(b.getAttribute('data-code')));
  });
  var keep = pressed.slice();
  detailKeepCodes().forEach(function (c) { if (keep.indexOf(c) < 0) keep.push(c); });
  buildQualChips(keep);
  Array.prototype.forEach.call($('qualChips').children, function (b) {
    var c = txt(b.getAttribute('data-code')), on = pressed.indexOf(c) >= 0;
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
    b.textContent = (on ? '✓ ' : '') + labelOf('qualCodes', c);
  });
  fillSelect('f_employmentType', 'employmentType', '—', cur);
  $('f_employmentType').value = cur;
  if (ST.detail) syncCwDate();
  if (ST.loaded) renderList();               /* 一覧に出ている名前も入れ替える */
}

function normUsage(u) {
  var out = {};
  ENUM_GROUPS.forEach(function (x) {
    var g = u && u[x.g], m = {}, k, n;
    if (!g || typeof g !== 'object') return;
    for (k in g) {
      if (!Object.prototype.hasOwnProperty.call(g, k)) continue;
      n = Number(g[k]);
      m[txt(k)] = (isFinite(n) && n > 0) ? Math.floor(n) : 0;
    }
    out[x.g] = m;
  });
  return out;
}
/* 使用件数。null＝サーバーから受け取れていない（分からない） */
function enumUsageOf(group, item) {
  if (item && item.isNew) return 0;
  var m = ST.enumUsage && ST.enumUsage[group];
  if (!m) return null;
  var n = Number(m[txt(item && item.code)]);
  return isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/* 起動時に1回。取れなくても既定値で動く（旧GASでも止めない） */
function loadEnums() {
  if (!cfgReady()) return Promise.resolve(false);
  return apiPost('getEnums', {}).then(function (d) {
    ST.authOk = true;                    /* 合言葉が通った（初回の案内の2段目。2026-10-11） */
    renderWiz();
    ST.enumUsage = normUsage(d.usage);
    noteEnumsAt(d);
    if (!applyEnums(d.enums)) return false;
    refreshChoiceUi();
    return true;
  }).catch(function () { return false; });
}

function updateEnumBtn() {
  var b = $('enumBtn');
  if (!b) return;
  var why = '';
  if (!cfgReady()) why = '接続先URLと合言葉を入れて保存してください';
  else if (ST.caps === null) why = '接続を確かめられていません。「接続テスト」で確かめてください';
  else if (!capsHas('enums')) why = '職員マスタの Google の受け口が古い版のため、まだ使えません。管理者へ知らせてください';
  b.disabled = !!why;
  if (why) b.setAttribute('title', why); else b.removeAttribute('title');
  var wy = $('enumWhy');
  if (wy) { wy.textContent = why; wy.hidden = !why; }
  updateCorpUi();                  /* 法人設定の欄と初回の案内も、同じ時に可否が変わる（2026-10-11） */
  renderWiz();
}

function draftFromCurrent() {
  var out = {};
  ENUM_GROUPS.forEach(function (x) {
    var a = serverEnumList(x.g);
    out[x.g] = a ? a.map(function (it) { return { code: it.code, label: it.label, hidden: !!it.hidden }; })
      : enumPairs(x.g).map(function (p) { return { code: p[0], label: p[1], hidden: false }; });
  });
  return out;
}
function nextEnumCode(group) {
  var used = {}, i;
  (ST.enumDraft && ST.enumDraft[group] || []).forEach(function (it) { used[it.code] = true; });
  (serverEnumList(group) || []).forEach(function (it) { used[it.code] = true; });
  for (i = 1; i <= 999; i++) { if (!used['x' + i]) return 'x' + i; }
  return '';
}

function openEnums() {
  var b = $('enumBtn');
  if (!b || b.disabled) return;
  edOpener = b;
  var dlg = $('enumDlg');
  /* 開いている dialog に showModal をもう一度呼ぶと例外になる（＝再試行で画面が固まる）。
     開く操作はここだけ、中身の取り直しは loadEnumDialog だけが行う */
  if (!dlg.open && !dlg.hasAttribute('open')) {
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  }
  loadEnumDialog();
}
/* いまの選択肢と使用件数を取り直してダイアログの中身を作る。「もう一度読み込む」もこれを呼ぶ */
function loadEnumDialog() {
  ST.enumBusy = false;
  ST.enumDraft = null;
  ENUM_GROUPS.forEach(function (x) { clearNode($(x.body)); });
  $('edSave').disabled = true;
  setState('edState', '', '読み込み中…', 'いまの選択肢と使用件数を取り直しています。');
  /* 使用件数は「いま」の値でないと削除の可否を誤る。開くたびに取り直す */
  apiPost('getEnums', {}).then(function (d) {
    ST.enumUsage = normUsage(d.usage);
    noteEnumsAt(d);
    var ok = applyEnums(d.enums);
    if (ok) refreshChoiceUi();
    ST.enumDraft = draftFromCurrent();
    renderEnumRows();
    $('edSave').disabled = false;
    if (ok) setState('edState', '', '', '');
    else setState('edState', 'warn', 'サーバーの選択肢を読み取れませんでした',
      'この画面には、いま使っている選択肢を出しています。保存すると、この内容でサーバーを上書きします。');
  }).catch(function (e) {
    ST.enumDraft = null;
    $('edSave').disabled = true;             /* 読めていない内容で上書きさせない */
    setState('edState', 'err', 'いまの選択肢を取り出せませんでした（' + errText(e) + '）',
      errHint(e), 'もう一度読み込む', function () { loadEnumDialog(); });
  });
}
function closeEnums() {
  /* 送信中は閉じない（閉じても通信は止まらず、結果を出す先が無くなる。Esc と同じ扱い） */
  if (ST.enumBusy) return;
  var dlg = $('enumDlg');
  if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
}

function setEnumBusy(on) {
  ST.enumBusy = !!on;
  $('edSave').disabled = ST.enumBusy || !ST.enumDraft;
  $('edSave').textContent = ST.enumBusy ? '保存中…' : '保存';
  ENUM_GROUPS.forEach(function (x) { $(x.add).disabled = ST.enumBusy; });
  renderEnumRows();
}

function renderEnumRows() {
  ENUM_GROUPS.forEach(function (x) {
    var body = $(x.body);
    if (!body) return;
    clearNode(body);
    var list = (ST.enumDraft && ST.enumDraft[x.g]) || [];
    list.forEach(function (it, i) { body.appendChild(enumRow(x, it, i, list.length)); });
  });
}
function enumRow(gx, it, i, total) {
  var idBase = 'ed_' + gx.g + '_' + i;
  var n = enumUsageOf(gx.g, it);
  var name = it.label || it.code;
  var lab = h('input', {
    type: 'text', id: idBase + '_label', cls: 'edlab', autocomplete: 'off',
    maxlength: String(ENUM_LABEL_MAX), val: it.label, disabled: ST.enumBusy,
    oninput: function (ev) { it.label = txt(ev.currentTarget.value); }
  });
  var codeTd = h('td', null, [
    h('span', { cls: 'ed-code', text: it.code }),
    it.hidden ? h('span', { cls: 'badge', text: '非表示' }) : null
  ]);
  var up = h('button', {
    type: 'button', cls: 'btn sm', text: '↑', 'aria-label': name + ' を上へ移動',
    disabled: (i === 0 || ST.enumBusy) ? true : null,
    onclick: function () { moveEnumRow(gx.g, i, -1); }
  });
  var down = h('button', {
    type: 'button', cls: 'btn sm', text: '↓', 'aria-label': name + ' を下へ移動',
    disabled: (i >= total - 1 || ST.enumBusy) ? true : null,
    onclick: function () { moveEnumRow(gx.g, i, 1); }
  });
  up.id = idBase + '_up';
  down.id = idBase + '_down';
  var vis = h('button', {
    type: 'button', cls: 'btn sm', text: it.hidden ? '表示する' : '非表示にする',
    'aria-label': name + (it.hidden ? ' を表示する' : ' を非表示にする'),
    disabled: ST.enumBusy ? true : null,
    onclick: function () { it.hidden = !it.hidden; renderEnumRows(); focusEnumEl(idBase + '_vis'); }
  });
  vis.id = idBase + '_vis';
  var why = '';
  if (n === null) why = '使用件数を受け取れていないため削除できません。開き直して確かめてください';
  else if (n > 0) why = n + '名が使っています。非表示にできます';
  else if (isDefaultEnumCode(gx.g, it.code)) why = 'もとから用意されている選択肢は削除できません。非表示にできます';
  var del = h('button', {
    type: 'button', cls: 'btn sm warnb', text: '削除', 'aria-label': name + ' を削除',
    disabled: (why || ST.enumBusy) ? true : null,
    onclick: function () { removeEnumRow(gx.g, i); }
  });
  if (why) del.setAttribute('title', why);
  return h('tr', null, [
    h('td', null, [h('label', { cls: 'sr-only', for: idBase + '_label' }, gx.name + ' ' + (i + 1) + '番目のラベル'), lab]),
    codeTd,
    h('td', { cls: 'ed-use num', text: (n === null) ? '—' : (n + '名') }),
    h('td', { cls: 'act' }, [up, down]),
    h('td', { cls: 'act' }, vis),
    h('td', { cls: 'act' }, del)
  ]);
}
function focusEnumEl(id) {
  var el = $(id);
  if (el && typeof el.focus === 'function' && !el.disabled) el.focus();
}
function moveEnumRow(group, i, step) {
  if (ST.enumBusy || !ST.enumDraft) return;
  var a = ST.enumDraft[group], j = i + step;
  if (!a || j < 0 || j >= a.length) return;
  var t = a[i]; a[i] = a[j]; a[j] = t;
  renderEnumRows();
  var base = 'ed_' + group + '_' + j;
  var want = step < 0 ? base + '_up' : base + '_down';
  var el = $(want);
  focusEnumEl((el && !el.disabled) ? want : (base + '_label'));
}
async function removeEnumRow(group, i) {
  if (ST.enumBusy || !ST.enumDraft) return;
  var a = ST.enumDraft[group];
  if (!a || !a[i]) return;
  if (!(await window.SUDialog.confirm('「' + (a[i].label || a[i].code) + '」を選択肢から消します。よろしいですか？'))) return;
  a.splice(i, 1);
  renderEnumRows();
  var gx = enumGroupDef(group);
  if (gx) focusEnumEl(gx.add);
  setState('edState', '', '', '');
}
function addEnumRow(group) {
  if (ST.enumBusy || !ST.enumDraft) return;
  var a = ST.enumDraft[group];
  if (!a) return;
  if (a.length >= ENUM_MAX_ROWS) {
    setState('edState', 'warn', 'これ以上は増やせません', '選択肢は1グループ ' + ENUM_MAX_ROWS + '件までです。使っていないものを消すか、非表示にしてください。');
    return;
  }
  var code = nextEnumCode(group);
  if (!code) return;
  a.push({ code: code, label: '', hidden: false, isNew: true });
  renderEnumRows();
  focusEnumEl('ed_' + group + '_' + (a.length - 1) + '_label');
  setState('edState', '', '', '');
}

/* 送る前に画面側でも確かめる（サーバーに断られてから気づかせない） */
function checkEnumDraft() {
  var out = [], first = '';
  ENUM_GROUPS.forEach(function (x) {
    var a = (ST.enumDraft && ST.enumDraft[x.g]) || [], byLabel = {};
    if (!a.length) out.push(x.name + ': 選択肢が1つもありません');
    a.forEach(function (it, i) {
      var lb = txt(it.label).trim();
      if (!lb) {
        out.push(x.name + ' ' + (i + 1) + '番目: ラベルを入れてください');
        if (!first) first = 'ed_' + x.g + '_' + i + '_label';
        return;
      }
      if (lb.length > ENUM_LABEL_MAX) {
        out.push(x.name + ' 「' + lb.slice(0, 12) + '」: ' + ENUM_LABEL_MAX + '字までです');
        if (!first) first = 'ed_' + x.g + '_' + i + '_label';
        return;
      }
      if (byLabel[lb]) {
        out.push(x.name + ' 「' + lb + '」: 同じ名前が2つあります');
        if (!first) first = 'ed_' + x.g + '_' + i + '_label';
        return;
      }
      byLabel[lb] = true;
    });
  });
  return { errs: out, focus: first };
}
function enumsToSend() {
  var out = {};
  ENUM_GROUPS.forEach(function (x) {
    out[x.g] = ((ST.enumDraft && ST.enumDraft[x.g]) || []).map(function (it) {
      return { code: it.code, label: txt(it.label).trim(), hidden: !!it.hidden };
    });
  });
  return out;
}
function saveEnums() {
  if (ST.enumBusy || !ST.enumDraft) return;
  var c = checkEnumDraft();
  if (c.errs.length) {
    setState('edState', 'warn', '保存できません', c.errs.slice(0, 3).join(' / ')
      + (c.errs.length > 3 ? '（ほか ' + (c.errs.length - 3) + '件）' : ''));
    focusEnumEl(c.focus);
    return;
  }
  setEnumBusy(true);
  setState('edState', '', '保存中…', 'サーバーに送っています。');
  var payload = { enums: enumsToSend(), by: loadCfg().by };
  /* 開いてから他の端末が保存していたら断ってもらう。enumsAt を受け取れていない
     （＝古いGAS）時だけ省く＝そのサーバーでは従来どおり通る */
  if (typeof ST.enumsAt === 'string') payload.expect = ST.enumsAt;
  apiPost('setEnums', payload).then(function (d) {
    ST.enumUsage = normUsage(d.usage);
    noteEnumsAt(d);
    applyEnums(d.enums);
    refreshChoiceUi();
    ST.enumDraft = draftFromCurrent();
    renderEnumRows();
    setState('edState', 'ok', '保存しました', '詳細画面の選択肢と資格を入れ替えました。');
    toast('選択肢を保存しました');
  }).catch(function (e) {
    if (errText(e) === ENUM_CONFLICT_MSG) {
      /* 後勝ちを断られた＝サーバーの方が新しい。1文字も書かれていないので、取り直してからやり直す */
      setState('edState', 'err', ENUM_CONFLICT_MSG,
        'この画面の内容は保存していません。「開き直す」で最新の選択肢を取り直してから、もう一度直してください。',
        '開き直す', function () { loadEnumDialog(); });
      return;
    }
    setState('edState', 'err', '保存できませんでした（' + errText(e) + '）', errHint(e) + errDetail(e, 3));
  }).then(doneEnumSave, doneEnumSave);
}
/* 保存の後始末。行を作り直した拍子にフォーカスが body へ落ちるので、保存ボタンへ戻す */
function doneEnumSave() {
  setEnumBusy(false);
  focusEnumEl('edSave');
}

/* ════════════════════════════════════════════════════════════════
   委員会（2026-09-22.1 追加）
   ・委員会マスタ・並び・集計・警告は staff-master-calc.js が正本。画面は表示と編集だけ。
   ・職員の所属は staff の committeesJson 1列だけに持つ（構成図と職員一覧は同じ列を見る）。
   ・外部委員（運営懇談会だけ）は meta 側。setCommittees で保存し、staff には持たない。
   ・算出モジュール・GAS が古い版でも画面は落とさない（案内を出して編集だけ止める）。
   ════════════════════════════════════════════════════════════════ */
var CMT_ROLES_DEF = [['chair', '委員長'], ['officer', '担当者'], ['member', '委員']];
/* 種別のコード（2026-09-22.2）。表示する文言は算出モジュールの COMMITTEE_KINDS が正本で、
   画面には持たない。ここに置くのは「どれが委員会か」「どの役割を許すか」という判定用のコードだけ */
var CMT_KIND_MAIN = 'committee';  /* これ以外は委員会ではない（委員長・委員を置かない・詳細では畳む） */
var CMT_ROLE_OFFICER = 'officer'; /* 委員会でない体制に置ける唯一の役割 */
var CMT_ROLE_MEMBER = 'member';   /* 委員会に追加する時の既定の役割 */
var CMT_BASIS_PRINT_MAX = 24;     /* 紙だけ根拠を短くする字数（§5-6。画面は全文のまま） */
/* 紙だけ「いつから」を短くする字数（2026-09-23.2）。根拠と同じ作法・別の定数にして個別に詰められる
   ようにする（A4横2枚を守るため。画面はいつも全文）。
   ★30 で実測したら3枚になったので 20 まで詰めた（当事業所の月を9件すべてに入れた最悪ケース）。
     この値を戻す時は必ず紙で Pages を測り直すこと。 */
var CMT_STARTED_PRINT_MAX = 20;
var CMT_SITE_STARTED_MAX = 40;    /* 当事業所が始めた月。サーバー（COMMITTEE_SITE_STARTED_MAX）と同じ */
var CMT_SITE_STARTED_LONG_MSG = '当事業所が始めた月が長すぎます（上限 ' + CMT_SITE_STARTED_MAX + '字）';
var CMT_ALIAS_MAX = 40;           /* 通称（2026-11-06.2）。入力欄の maxlength と同じ */
var CMT_ALIAS_LONG_MSG = '通称が長すぎます（上限 ' + CMT_ALIAS_MAX + '字）';
var CMT_ALIAS_NO_CAPS_MSG = 'まだ準備ができていません。管理者に伝えてください。';   // 職員に見える文（受け口の版・配備の話は出さない・2026-11-13・文は仮置き）
var CMT_SITE_STARTED_LABEL = '当事業所: ';   /* 表と紙の2段目の頭に付ける言い方 */
var CMT_EXT_CODE = 'kondan';      /* 外部の方を足せるのは運営懇談会だけ（本人裁定 2026-09-22） */
/* 要件を確認できるページ（2026-09-22.5）。サーバー（COMMITTEE_URL_RE / COMMITTEE_URL_MAX）・
   算出モジュールと1字一句そろえる。画面はこの値をリンクにするので、通すのは http/https だけ。 */
/* 表に出す列の区分（2026-09-22.6）。端末に残す値はこの4つだけ＝未知の値は既定へ落とす。
   both=両方 / req=要件だけ / org=体制だけ / none=両方オフ（名称と対象事業所だけの短い表）。
   ★両方オフも意図した状態として受け入れる（片方を消したらもう片方が戻る、という分かりにくい
     挙動にしない）。 */
var CMT_VIEWS = ['both', 'req', 'org', 'none'];
/* 刷るもの（2026-09-22.6）。端末には残さない＝画面を開くたび必ず「一覧と構成員」に戻る */
var CMT_PRINT_WHATS = ['both', 'tbl', 'org', 'docs'];
var CMT_URL_MAX = 300;
var CMT_URL_RE = /^https?:\/\//i;
var CMT_URL_NG_MSG = 'URLは https:// または http:// で始まるものを入れてください';
var CMT_URL_LONG_MSG = 'URLが長すぎます（上限 ' + CMT_URL_MAX + '字）';
var CMT_EXT_NAME_MAX = 40;
var CMT_EXT_NOTE_MAX = 40;
var CMT_EXT_MAX = 10;
var CMT_MAX_PER_STAFF = 20;
var CMT_NO_CAPS_MSG = '職員マスタの Google の受け口が古い版のため、委員会はまだ保存できません。管理者へ知らせてください';
/* 「対象外」の言い回しだけは画面側で持つ（委員会の説明文はサーバーのマスタが正本） */
var CMT_OFF_MSG = '現在は対象外（認知症加算を算定する場合に必要）';
/* 後勝ちを断られた時のサーバーの文面（gas/staff-api.gs と1字一句そろえる）。
   この文面の時だけ「開き直す」を出す＝入力し直しの手間を、他のエラーには掛けない */
var CMT_CONFLICT_MSG = '他の端末が先に委員会を変えました。開き直してから、もう一度お願いします';
var cmtAddOpener = null;
var cmtExtOpener = null;
/* 詳細フォームで「計画と訓練・選任」を開いているか。画面を開いている間だけ覚える（端末には残さない） */
var cmtMoreOpen = false;

/* ── 算出モジュールの窓口（古い版でも落ちないように全部ここを通す） ── */
function cmtRolePairs() {
  var a = SC() ? SC().COMMITTEE_ROLES : null;
  if (Array.isArray(a) && a.length) {
    return a.map(function (p) { return [txt(p && p[0]), txt(p && p[1])]; });
  }
  return CMT_ROLES_DEF.map(function (p) { return [p[0], p[1]]; });
}
function cmtRoleCodes() { return cmtRolePairs().map(function (p) { return p[0]; }); }
/* 種別の一覧。文言は算出モジュールが正本。持っていない旧版では空を返し、区切りも畳みも出さない
   （＝2026-09-22.1 と同じ見え方のまま動く） */
function cmtKindPairs() {
  var a = SC() ? SC().COMMITTEE_KINDS : null;
  if (!Array.isArray(a)) return [];
  return a.map(function (p) { return [txt(p && p[0]), txt(p && p[1])]; })
    .filter(function (p) { return !!p[0] && !!p[1]; });
}
/* 種別の鍵を色分け用の class にする（2026-09-23）。マスタが増えて知らない鍵が来ても
   壊れないよう、英小文字・数字・ハイフンだけを通し、外れたら色を付けない（既定の灰色のまま）*/
function cmtKindCls(key) {
  var k = txt(key);
  return /^[a-z0-9-]{1,24}$/.test(k) ? ' kind-' + k : '';
}
function cmtKindOf(code) { var d = cmtDefOf(code); return txt(d && d.kind); }
/* 委員会か。種別を持たないマスタ（旧版）はすべて委員会として扱う＝段も役割も従来どおり */
function cmtIsCommittee(code) { var k = cmtKindOf(code); return !k || k === CMT_KIND_MAIN; }
function cmtHasRole(members, role) {
  var hit = false, r = txt(role);
  (members || []).forEach(function (m) { if (txt(m && m.role) === r) hit = true; });
  return hit;
}
/* 構成図に出す段。委員会でなければ担当者だけ（§5-3）。
   ただし、すでに人が入っている段は消さない（消すと画面からその人を外せなくなる） */
function cmtTierPairs(code, members) {
  if (cmtIsCommittee(code)) return cmtRolePairs();
  return cmtRolePairs().filter(function (p) {
    return p[0] === CMT_ROLE_OFFICER || cmtHasRole(members, p[0]);
  });
}
/* 「＋ 追加」で選べる役割。委員会でなければ担当者だけ（§5-3） */
function cmtAddRolePairs(code) {
  if (cmtIsCommittee(code)) return cmtRolePairs();
  return cmtRolePairs().filter(function (p) { return p[0] === CMT_ROLE_OFFICER; });
}
/* 紙だけの短縮（§5-6）。画面はいつも全文。切れたことが分かるよう「ほか」「…」を残す。
   ★2026-09-23.2 で字数を引数にした（根拠と「いつから」で別々に詰められるようにするため）。
     根拠の振る舞いは 1 ミリも変えていない＝cmtBasisShort は今までどおり CMT_BASIS_PRINT_MAX で呼ぶ */
function cmtTextShort(v, max) {
  var t = txt(v), cut = -1;
  if (t.length <= max) return t;
  ['／', '（'].forEach(function (sep) {
    var i = t.indexOf(sep);
    if (i > 0 && i <= max && (cut < 0 || i < cut)) cut = i;
  });
  if (cut > 0) return t.slice(0, cut) + ' ほか';
  return t.slice(0, max) + '…';
}
function cmtBasisShort(v) { return cmtTextShort(v, CMT_BASIS_PRINT_MAX); }
/* 制度の対象開始月の短縮（2026-09-23.2）。紙だけ。画面は全文 */
function cmtStartedShort(v) { return cmtTextShort(v, CMT_STARTED_PRINT_MAX); }
function cmtRoleLabel(code) {
  var c = txt(code), out = '';
  cmtRolePairs().forEach(function (p) { if (!out && p[0] === c) out = p[1]; });
  return out || c;
}
/* 委員会に対応した算出モジュールか（対応していなければ画面は案内だけ出す） */
function cmtReady() {
  return !!(SC() && typeof SC().committees === 'function' && typeof SC().committeeStats === 'function');
}
function cmtMaster() {
  if (!cmtReady()) return [];
  try { var a = SC().committees(); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function cmtDefOf(code) {
  var c = txt(code), out = null;
  if (SC() && typeof SC().committeeOf === 'function') {
    try { out = SC().committeeOf(c); } catch (e) { out = null; }
    if (out) return out;
  }
  cmtMaster().forEach(function (d) { if (!out && txt(d && d.code) === c) out = d; });
  return out;
}
/* 画面と紙に出す名前（2026-11-06.2）。通称があれば「通称（正式名）」、無ければ正式名 */
function cmtDisplayName(alias, label) {
  var a = txt(alias).trim(), l = txt(label).trim();
  if (a && l && a !== l) return a + '（' + l + '）';
  return a || l;
}
function cmtLabelOf(code) {
  var d = cmtDefOf(code);
  return cmtDisplayName(d && d.alias, d && d.label) || txt(code);
}
/* 正式名だけ（通称を付けない）。通称の欄の読み上げ名など、通称が二重になる所で使う */
function cmtFormalOf(code) {
  var d = cmtDefOf(code);
  return txt(d && d.label) || txt(code);
}

/* ── 表に出す列（2026-09-22.6）───────────────────────────
   ★出さない列は【描かない】。CSS で隠すだけにすると、種別の見出し行（cmtGroupsOf が作る
     colspan）と、構成図を開いた行（cmt-open）の colspan が実際の列数とずれる。 */
/* いまの状態を端末に残す1つの値へ畳む */
function cmtViewKey() {
  return ST.cmtReq ? (ST.cmtOrg ? 'both' : 'req') : (ST.cmtOrg ? 'org' : 'none');
}
/* 端末に残っていた値を読み込む。既知の4つ以外は既定（両方オン）へ落とす */
function applyCmtView(v) {
  var k = txt(v);
  if (CMT_VIEWS.indexOf(k) < 0) k = 'both';
  ST.cmtReq = (k === 'both' || k === 'req');
  ST.cmtOrg = (k === 'both' || k === 'org');
}
/* その区分の列を出すか。区分を持たない列（名称・対象事業所）はいつも出す */
function cmtColOn(grp) {
  var g = txt(grp);
  if (g === 'req') return !!ST.cmtReq;
  if (g === 'org') return !!ST.cmtOrg;
  return true;
}
/* 見出しの <th> は起動時に全部控えておき、出す物だけを並べ直す
   （文言は HTML が正本。画面のJSに二重に持たない）*/
var CMT_TH_ALL = null;
function cmtThAll() {
  if (!CMT_TH_ALL) {
    var t = $('cmtTbl'), r = t && t.tHead && t.tHead.rows[0];
    CMT_TH_ALL = r ? Array.prototype.slice.call(r.cells) : [];
  }
  return CMT_TH_ALL;
}
function buildCmtHead() {
  var t = $('cmtTbl'), r = t && t.tHead && t.tHead.rows[0];
  if (!r) return;
  var all = cmtThAll();
  clearNode(r);
  all.forEach(function (th) {
    if (cmtColOn(th.getAttribute('data-cmtgrp'))) r.appendChild(th);
  });
}
/* チェックを変えた時。端末に残すのは畳んだ1つの値だけ */
function onCmtViewChange() {
  ST.cmtReq = !!$('cmtReqChk').checked;
  ST.cmtOrg = !!$('cmtOrgChk').checked;
  lsSet(UI_KEYS.cmtView, cmtViewKey());
  renderCmt();
}
/* 刷るもの。未知の値は「一覧と構成員」に落とす */
function cmtPrintWhat() {
  var sel = $('cmtPrintWhat');
  var v = txt(sel && sel.value);
  return CMT_PRINT_WHATS.indexOf(v) >= 0 ? v : 'both';
}
/* 毎回「一覧と構成員」に戻す（端末に残さない）。
   実地指導に出す紙なので、前回の設定が残って欠けた紙が出る方が危ない */
function resetCmtPrintWhat() {
  var sel = $('cmtPrintWhat');
  if (sel) sel.value = 'both';
}
/* 出荷時の既定（COMMITTEE_DEFAULTS）。いまのマスタ（cmtDefOf）とは別物で、
   「既定に戻す」を出すかどうかの判定にだけ使う。持っていない旧版では null */
function cmtShippedOf(code) {
  /* 所在自治体を当てた後の既定（2026-10-11）。熊本市・未設定では COMMITTEE_DEFAULTS と同じ値 */
  var a = SC() ? (typeof SC().localDefaults === 'function' ? SC().localDefaults() : SC().COMMITTEE_DEFAULTS) : null, c = txt(code), out = null;
  if (!Array.isArray(a)) return null;
  a.forEach(function (d) { if (!out && txt(d && d.code) === c) out = d; });
  return out;
}
/* 画面が受け付ける URL か（空は「入れない」で正しい値）。文面はサーバーの差し戻し文と同じ */
function cmtUrlNg(v) {
  var t = txt(v).trim();
  if (!t) return '';
  if (t.length > CMT_URL_MAX) return CMT_URL_LONG_MSG;
  if (!CMT_URL_RE.test(t)) return CMT_URL_NG_MSG;
  return '';
}
function cmtStatsNow() {
  if (!cmtReady()) return [];
  try { var a = SC().committeeStats(ST.rows, asOfDate()); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function cmtMembersNow(code) {
  if (!(SC() && typeof SC().committeeMembers === 'function')) return [];
  try { var a = SC().committeeMembers(ST.rows, txt(code), asOfDate()); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}

/* 対象事業所。配列でも文字列でも受ける（算出モジュールの持ち方に画面を合わせる） */
function cmtSitesText(v) {
  if (Array.isArray(v)) {
    return v.map(function (c) {
      var lab = '';
      SITE_UI.forEach(function (s) { if (s.code === txt(c)) lab = siteLabelOf(s.code); });
      return lab || txt(c);
    }).filter(Boolean).join('・') || '—';   /* ★対象の事業所が無い委員会（2026-09-23.4 生産性向上）は空白でなく「—」 */
  }
  return txt(v);
}

/* ── 職員1人ぶんの所属（同じ事実を2か所に持たないため、正はこの列だけ） ──
   マスタの並びにそろえ、不正な役割・重複を落とす。マスタに無いコードは落とさず末尾に残す
   （マスタが縮んだ時に、黙って所属を消してしまわないため） */
function cmtNormList(v) {
  var byCode = {}, order = [], out = [];
  var roles = cmtRoleCodes();
  toArr(v).forEach(function (it) {
    var c = txt(it && it.code), r = txt(it && it.role);
    if (!c || roles.indexOf(r) < 0) return;
    if (Object.prototype.hasOwnProperty.call(byCode, c)) return;   /* 重複は先勝ち */
    byCode[c] = r;
    order.push(c);
  });
  cmtMaster().forEach(function (d) {
    var c = txt(d && d.code);
    if (Object.prototype.hasOwnProperty.call(byCode, c)) { out.push({ code: c, role: byCode[c] }); delete byCode[c]; }
  });
  order.forEach(function (c) {
    if (Object.prototype.hasOwnProperty.call(byCode, c)) { out.push({ code: c, role: byCode[c] }); delete byCode[c]; }
  });
  return out;
}
function cmtRoleOfRow(row, code) {
  var c = txt(code), r = '';
  cmtNormList(row ? row.committeesJson : null).forEach(function (it) { if (it.code === c) r = it.role; });
  return r;
}
/* いまの所属に「この委員会はこの役割」を反映した新しい配列を返す（role が空なら外す） */
function cmtWithRole(row, code, role) {
  var c = txt(code), r = txt(role), out = [], hit = false;
  cmtNormList(row ? row.committeesJson : null).forEach(function (it) {
    if (it.code !== c) { out.push({ code: it.code, role: it.role }); return; }
    hit = true;
    if (r) out.push({ code: c, role: r });
  });
  if (!hit && r) out.push({ code: c, role: r });
  return cmtNormList(out);
}
/* 一覧の「委員会」列の文字 */
function cmtRowText(row) {
  return cmtNormList(row ? row.committeesJson : null).map(function (it) {
    return cmtLabelOf(it.code) + '（' + cmtRoleLabel(it.role) + '）';
  }).join('・');
}

/* ── 外部委員（meta 側。氏名以外の個人情報は持たない） ── */
function cmtNormExternals(o) {
  var out = {}, k;
  if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
  for (k in o) {
    if (!Object.prototype.hasOwnProperty.call(o, k)) continue;
    if (!Array.isArray(o[k])) continue;
    out[txt(k)] = o[k].map(function (x) {
      return { name: txt(x && x.name).slice(0, CMT_EXT_NAME_MAX), note: txt(x && x.note).slice(0, CMT_EXT_NOTE_MAX) };
    }).filter(function (x) { return !!x.name; }).slice(0, CMT_EXT_MAX);
  }
  return out;
}
function cmtExternalsOf(code) {
  var a = ST.cmtExternals && ST.cmtExternals[txt(code)];
  return Array.isArray(a) ? a : [];
}

/* ── サーバーの受け口がまだ知らない係（2026-11-06）──────────────
   既定に係が増えても、古い受け口は知らない code の所属を受け付けない。
   委員会マスタを一度送れば受け口が覚えるので、それまでは所属の欄を止めて登録を促す */
function cmtCodesOf(list) {
  if (!Array.isArray(list) || !list.length) return null;
  return list.map(function (c) { return txt(c && c.code); });
}
function cmtMissingOnServer() {
  if (!Array.isArray(ST.cmtServerCodes)) return [];
  var a = SC() ? (typeof SC().localDefaults === 'function' ? SC().localDefaults() : SC().COMMITTEE_DEFAULTS) : null;
  if (!Array.isArray(a)) return [];
  /* 上限（20件）で画面のマスタに入らなかった既定は数えない＝登録しても送られないので、ボタンが消えなくなる */
  var inList = (SC() && typeof SC().committees === 'function') ? SC().committees().map(function (x) { return txt(x && x.code); }) : null;
  var out = [];
  a.forEach(function (d) {
    var c = txt(d && d.code);
    if (inList && inList.indexOf(c) < 0) return;
    if (c && ST.cmtServerCodes.indexOf(c) < 0 && out.indexOf(c) < 0) out.push(c);
  });
  return out;
}
/* 委員会タブの要約の末尾に出す「新しい係をサーバーに登録する」。描くたびに作り直す（box は呼び出し側が空にしている）*/
function renderCmtReg(box) {
  if (!box || !ST.cmtLoaded) return;
  var miss = cmtMissingOnServer();
  if (!miss.length) return;
  /* 紙には出さない。ブラウザ直の印刷（.cmt-print が付かない）でも隠すため id を付けた箱に入れる */
  box.appendChild(h('div', { id: 'cmtRegBox' }, [
    h('p', { cls: 'muted', text: 'サーバーの受け口がまだ知らない係があります。職員の所属を保存する前に登録してください' }),
    h('button', {
      type: 'button', cls: 'btn pri', id: 'cmtRegBtn',
      disabled: (!cmtCanEdit() || ST.cmtBusy),
      onclick: function () { cmtSaveMaster(cmtMaster(), '新しい係を登録しました'); }
    }, '新しい係をサーバーに登録する（' + miss.length + '件）')
  ]));
}

/* ── 必要書類と開催の条件（2026-11-06）─────────────────────
   中身は算出モジュールの committeeDocs(code) が正本。旧版の部品（関数が無い）と独自の係（null）では出さない */
var CMT_MEET_ITEMS = [
  ['freq', '開催の回数'], ['attend', '出席・構成'], ['method', '開き方'],
  ['minutes', '議事録・記録'], ['notify', '周知'], ['keep', '保存']
];
var CMT_DOCS_NONE_MSG = 'この係に決まった書類はありません';
function cmtDocsOf(code) {
  if (!(SC() && typeof SC().committeeDocs === 'function')) return null;
  var o = null;
  try { o = SC().committeeDocs(txt(code)); } catch (e) { o = null; }
  if (!o || typeof o !== 'object') return null;
  return { docs: Array.isArray(o.docs) ? o.docs : [], meet: (o.meet && typeof o.meet === 'object') ? o.meet : {} };
}
function cmtMeetText(meet, k) { return txt(meet && meet[k]) || '—'; }
function cmtDocsTable(docs, capText) {
  return h('table', { cls: 'small-tbl' }, [
    h('caption', { cls: 'sr-only', text: capText }),
    h('thead', null, h('tr', null, ['書類', '種別', '対象事業所', '頻度と保存', '根拠'].map(function (t) {
      return h('th', { scope: 'col', text: t });
    }))),
    h('tbody', null, docs.map(function (x) {
      return h('tr', null, [
        h('td', { text: txt(x && x.name) }),
        h('td', { text: txt(x && x.kind) }),
        h('td', { text: cmtSitesText(x && x.sites) }),
        h('td', { text: txt(x && x.freq) }),
        h('td', { text: txt(x && x.basis) })
      ]);
    }))
  ]);
}
function renderCmtDocs() {
  var wrap = $('cmtDocsWrap'), btn = $('cmtDocsBtn'), box = $('cmtDocs');
  if (!wrap || !btn || !box) return;
  clearNode(box);
  var code = cmtSelected();
  var o = code ? cmtDocsOf(code) : null;
  if (!o) {
    wrap.hidden = true;
    btn.hidden = true;
    box.hidden = true;
    btn.setAttribute('aria-expanded', 'false');
    return;
  }
  var open = !!ST.cmtDocsOpen;
  wrap.hidden = false;
  btn.hidden = false;
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  btn.textContent = open ? '📄 必要書類と開催の条件を閉じる' : '📄 必要書類と開催の条件';
  var name = cmtLabelOf(code) || code;
  box.setAttribute('aria-label', name + ' の必要書類と開催の条件');
  box.hidden = !open;
  if (!open) return;
  var dl = h('dl');
  CMT_MEET_ITEMS.forEach(function (p) {
    dl.appendChild(h('dt', { text: p[1] }));
    dl.appendChild(h('dd', { text: cmtMeetText(o.meet, p[0]) }));
  });
  box.appendChild(dl);
  if (!o.docs.length) { box.appendChild(h('p', { cls: 'muted', text: CMT_DOCS_NONE_MSG })); return; }
  box.appendChild(h('div', { cls: 'tbl-wrap' }, cmtDocsTable(o.docs, name + ' の必要書類')));
}
function toggleCmtDocs() {
  ST.cmtDocsOpen = !ST.cmtDocsOpen;
  lsSet(UI_KEYS.cmtDocs, ST.cmtDocsOpen ? '1' : '0');
  renderCmtDocs();
}
/* 紙にだけ出す「必要書類と開催の条件」。刷るものが docs の時だけ CSS で出す。描くたびに作り直す */
function renderCmtPrintDocs(stats) {
  var box = $('cmtPrintDocs');
  if (!box) return;
  clearNode(box);
  box.appendChild(h('h2', { text: '必要書類と開催の条件' }));
  (stats || []).forEach(function (x) {
    var code = txt(x && x.code);
    if (!code) return;
    var name = cmtDisplayName(x && x.alias, x && x.label) || cmtLabelOf(code) || code;
    var d = cmtDefOf(code);
    var sites = cmtSitesText((x && x.sites !== undefined) ? x.sites : (d && d.sites));
    var off = !!((x && x.inactive) || (d && d.inactive));
    var blk = h('div', { cls: 'cmt-pdoc' }, h('h3', { text: name + '　' + sites + (off ? '（現在は対象外）' : '') }));
    var o = cmtDocsOf(code);
    if (!o) { blk.appendChild(h('p', { text: CMT_DOCS_NONE_MSG })); box.appendChild(blk); return; }
    CMT_MEET_ITEMS.forEach(function (p) {
      blk.appendChild(h('p', { text: p[1] + '：' + cmtMeetText(o.meet, p[0]) }));
    });
    if (!off) {
      if (o.docs.length) blk.appendChild(cmtDocsTable(o.docs, name + ' の必要書類'));
      else blk.appendChild(h('p', { text: CMT_DOCS_NONE_MSG }));
    }
    box.appendChild(blk);
  });
}

/* ── サーバーから受け取った委員会を画面に入れる（取得経路はここに集約する） ── */
function applyCommittees(d) {
  ST.cmtAt = txt(d && d.committeesAt);      /* 空文字も正しい値（まだ一度も保存されていない） */
  ST.cmtExternals = cmtNormExternals(d && d.externals);
  ST.cmtLoaded = true;
  /* サーバーが知っている係（2026-11-06）。空でない配列の時だけ控える＝古い受け口でも判定を誤らない */
  ST.cmtServerCodes = cmtCodesOf(d && d.committees);
  if (SC() && typeof SC().setCommittees === 'function') {
    try { SC().setCommittees(d && d.committees); } catch (e) { /* 既定のまま動かす */ }
  }
  buildCmtPicker();
  if (ST.detail) fillCmtPicker(mergedDetailRow());
  if (ST.screen === 'cmt') renderCmt();
  if (ST.loaded && ST.cmtCol) renderList();
}
/* 取れなかった時の後始末。編集は止めるが、画面は落とさない（旧GASでも起動を妨げない） */
function failCommittees() {
  ST.cmtLoaded = false;
  syncCmtPicker();
  if (ST.screen === 'cmt') renderCmt();
}
/* ── 起動時に1回。取れなくても既定のマスタで「閲覧だけ」できる ── */
/* 施設情報の所在自治体と法人設定を委員会の既定に当てる（2026-10-11・#10）。
   熊本市・未設定は今と1字も変わらない（setLocality が false を返し、描き直しもしない）。
   施設情報は通信で読むので、読めた時（端末の控えがあれば直ちに）に1回当てる */
function applyLocality() {
  if (!window.SUFacility || !SC() || typeof SC().setLocality !== 'function') return;
  /* 端末の控えで読めていれば、通信を待たずにまず当てる（熊本市以外の施設で、起動直後に熊本市の文言のまま刷られないように）。
     通信が終わったら（施設情報が変わっていれば）もう一度当てる。同じなら setLocality が false を返し何もしない */
  if (typeof window.SUFacility.ready === 'function' && window.SUFacility.ready()) applyLocalityNow();
  window.SUFacility.onReady(applyLocalityNow);
}
function applyLocalityNow() {
  var cs = typeof window.SUFacility.corpSettings === 'function' ? window.SUFacility.corpSettings() : {};
  /* 法人設定の委員会の既定（2026-11-02・判断5）。書いていない・読み口の無い古い施設情報部品では null＝今の既定のまま。
     形は計算部品（setLocality）が確かめ、崩れていれば丸ごと捨てる */
  var cd = null;
  try { cd = typeof window.SUFacility.section === 'function' ? window.SUFacility.section('committeeDefaults') : null; } catch (e) { cd = null; /* 捨ててよい: 読めなければ今の既定で動く */ }
  applySiteLabelsNow();
  var changed = false;
  try {
    changed = SC().setLocality({ municipality: window.SUFacility.municipality(),
      homeGuidelineName: cs.homeGuidelineName, homeGuidelineUrl: cs.homeGuidelineUrl, committeeDefaults: cd });
  } catch (e) { changed = false; }
  if (!changed) return;
  buildCmtPicker();
  if (ST.detail) fillCmtPicker(mergedDetailRow());
  if (ST.screen === 'cmt') renderCmt();
  if (ST.loaded && ST.cmtCol) renderList();
}
/* 事業所の区分の名前を施設情報（corpSettings.siteLabels）から当てる（第6段 SM-02・代表者の決定 2026-11-14）。
   書いていない・崩れている時は setSiteLabels が今の名前のまま false を返し、画面に1つも触らない。
   差し替えるのは文字だけで、コード・保存の列・保存済みの値・入力中の値は変えない */
function applySiteLabelsNow() {
  if (!SC() || typeof SC().setSiteLabels !== 'function') return;
  var sl = null;
  try { sl = typeof window.SUFacility.section === 'function' ? window.SUFacility.section('siteLabels') : null; } catch (e) { sl = null; /* 捨ててよい: 読めなければ今の名前で動く */ }
  var changed = false;
  try { changed = SC().setSiteLabels(sl); } catch (e) { changed = false; }
  if (!changed) return;
  refreshSiteLabelsDom();
  if (ST.loaded) renderList();
  if (ST.screen === 'dash') renderDash();
  if (ST.screen === 'cmt') renderCmt();
}
/* 区分の名前を画面の欄（所属のチェック・比率・法人設定・主たる事業所）に当て直す。文字だけを変え、値は変えない */
function refreshSiteLabelsDom() {
  SITE_UI.forEach(function (u) {
    var lab = siteLabelOf(u.code), el;
    el = document.querySelector('label[for="' + u.chk + '"]'); if (el) el.textContent = lab;
    el = document.querySelector('label[for="' + u.ratio + '"]'); if (el) el.textContent = lab + 'の兼務比率（パーセント）';
    el = document.querySelector('label[for="corpA_' + u.code + '"]'); if (el) el.textContent = lab;
    el = document.querySelector('label[for="corpK_' + u.code + '"]'); if (el) el.textContent = lab + '（%）';
    var sel = $('f_primarySite'), i;
    if (sel) for (i = 0; i < sel.options.length; i++) { if (sel.options[i].value === u.code) sel.options[i].textContent = lab; }
  });
}
function loadCommittees() {
  if (!cfgReady()) { failCommittees(); return Promise.resolve(false); }
  return apiPost('getCommittees', {}).then(smAfterDialog_).then(function (d) {
    applyCommittees(d);
    return true;
  }).catch(function () { failCommittees(); return false; });
}
/* ── ダイアログを開くたびに取り直す（選択肢の管理＝loadEnumDialog と同じ作法）──
   外部委員の送信は「その委員会の全置換」なので、読めていない内容のまま追加させると
   他の端末が登録した外部委員を消す。取れるまで「追加する」を押させない。 */
function loadCmtDialog(stateId, doId, refill) {
  $(doId).disabled = true;
  setState(stateId, '', '読み込み中…', 'いまの委員会と外部委員を取り直しています。');
  apiPost('getCommittees', {}).then(smAfterDialog_).then(function (d) {
    applyCommittees(d);
    setState(stateId, '', '', '');
    refill();                               /* 押せるかどうかは refill が最終判断する */
  }).catch(function (e) {
    failCommittees();
    $(doId).disabled = true;                /* 読めていない内容で上書きさせない */
    setState(stateId, 'err', 'いまの委員会を取り出せませんでした（' + errText(e) + '）',
      errHint(e) + ' このまま登録すると、ほかの端末が登録した外部委員を消してしまうため、追加は止めています。',
      'もう一度読み込む', function () { loadCmtDialog(stateId, doId, refill); });
  });
}
/* 詳細を開いている方の「いまの所属」。開いていなければ空の行 */
function mergedDetailRow() {
  if (!ST.detail) return {};
  return { committeesJson: collectCmtPicker() };
}

/* ── 編集できるか（サーバーが対応していなければ閲覧だけ） ── */
function cmtWhyNoEdit() {
  if (!cfgReady()) return '右上の歯車（設定）で接続先を設定してください';
  if (ST.caps === null) return '接続を確かめられていません。設定画面の「接続テスト」で確かめてください';
  if (!capsHas('committee')) return CMT_NO_CAPS_MSG;
  /* 読めていない内容で保存させない。外部委員は全置換なので、空のまま送ると既存が消える */
  if (!ST.cmtLoaded) return '委員会をまだ読み取れていません。取り直せるまで登録・削除はできません';
  return '';
}
function cmtCanEdit() { return !cmtWhyNoEdit(); }

/* ── 詳細フォームの「所属委員会」欄 ───────────────────────── */
/* 欄は2つの箱に分かれる（1行目 = 委員会／2行目 = 畳んでいる種別）。読み書きは必ずここを通す */
function cmtPickerSelects() {
  var out = [];
  ['cmtBox', 'cmtMore'].forEach(function (id) {
    var b = $(id);
    if (!b) return;
    Array.prototype.forEach.call(b.querySelectorAll('select[data-cmt]'), function (s) { out.push(s); });
  });
  return out;
}
/* 畳んでいる種別の見出し（例「計画と訓練・選任」）。文言は COMMITTEE_KINDS が正本 */
function cmtMoreLabel() {
  return cmtKindPairs().filter(function (p) { return p[0] !== CMT_KIND_MAIN; })
    .map(function (p) { return p[1]; }).join('・');
}
function buildCmtPicker() {
  var box = $('cmtBox'), more = $('cmtMore');
  if (!box) return;
  var keep = {};
  cmtPickerSelects().forEach(function (s) { keep[txt(s.getAttribute('data-cmt'))] = txt(s.value); });
  ['cmtBox', 'cmtMore'].forEach(function (id) {
    var b = $(id);
    if (b) Array.prototype.forEach.call(b.querySelectorAll('.cgrp'), function (g) { g.remove(); });
  });
  var why = $('cmtDtWhy'), btn = $('cmtMoreBtn');
  var folds = cmtKindPairs().length > 0;      /* 種別を持たないマスタ（旧版）は畳まない＝従来どおり1行 */
  cmtMaster().forEach(function (d) {
    var code = txt(d && d.code);
    if (!code) return;
    var full = cmtLabelOf(code) + (d && d.inactive ? '（' + CMT_OFF_MSG + '）' : '');
    var id = 'f_cmt_' + code;
    var sel = h('select', { id: id, 'data-cmt': code, 'aria-label': '所属委員会 ' + full });
    sel.appendChild(h('option', { value: '' }, 'なし'));
    /* 委員会でない体制に置けるのは担当者だけ（§5-3）。ただし既に入っている役割は選択肢に残す
       （残さないと select の値が消えて、保存した覚えのない取り消しが起きる） */
    var cur = Object.prototype.hasOwnProperty.call(keep, code) ? keep[code] : '';
    cmtRolePairs().forEach(function (p) {
      if (!cmtIsCommittee(code) && p[0] !== CMT_ROLE_OFFICER && p[0] !== cur) return;
      sel.appendChild(h('option', { value: p[0] }, p[1]));
    });
    sel.value = cur;
    sel.addEventListener('change', onFormInput);
    var grp = h('span', { cls: 'cgrp' }, [
      h('label', { for: id, cls: (d && d.inactive) ? 'off' : '', title: full, text: cmtLabelOf(code) }),
      sel
    ]);
    if (folds && !cmtIsCommittee(code) && more) { more.appendChild(grp); return; }
    if (btn && btn.parentNode === box) box.insertBefore(grp, btn);
    else if (why && why.parentNode === box) box.insertBefore(grp, why);
    else box.appendChild(grp);
  });
  var sub = $('lbl_cmtMore');
  if (sub) sub.textContent = cmtMoreLabel();
  syncCmtMore();
  syncCmtPicker();
}
/* 畳んだ種別を出すかどうか。中身が入っている時は畳めない（設定済みの値を隠さないため） */
function cmtMoreForced() {
  var more = $('cmtMore'), hit = false;
  if (!more) return false;
  Array.prototype.forEach.call(more.querySelectorAll('select[data-cmt]'), function (s) { if (txt(s.value)) hit = true; });
  return hit;
}
function syncCmtMore() {
  var more = $('cmtMore'), btn = $('cmtMoreBtn');
  if (!more || !btn) return;
  var n = more.querySelectorAll('select[data-cmt]').length;
  var forced = cmtMoreForced();
  var open = forced || (n > 0 && cmtMoreOpen);
  more.hidden = !(n > 0 && open);
  btn.hidden = (n === 0) || forced;
  btn.setAttribute('aria-expanded', open ? 'true' : 'false');
  /* ★名前の無いボタンにしない（2026-09-23 hig-audit critical）。種別名は算出モジュールが正本なので
     画面には持たないが、取れない時（古いモジュール）でも読み上げ名が空にならないよう既定の語へ落とす */
  btn.textContent = (open ? '－ ' : '＋ ') + (cmtMoreLabel() || 'ほかの種別');
}
function toggleCmtMore() {
  cmtMoreOpen = !cmtMoreOpen;
  syncCmtMore();
}
function fillCmtPicker(r) {
  var box = $('cmtBox');
  if (!box) return;
  var cur = {};
  cmtNormList(r ? r.committeesJson : null).forEach(function (it) { cur[it.code] = it.role; });
  cmtPickerSelects().forEach(function (s) {
    var c = txt(s.getAttribute('data-cmt'));
    s.value = Object.prototype.hasOwnProperty.call(cur, c) ? cur[c] : '';
  });
  syncCmtMore();
  syncCmtPicker();
}
/* 欄から所属の配列を作る。マスタに無いコード（画面に欄が無い分）は元の値をそのまま持ち回る */
function collectCmtPicker() {
  var out = [], shown = {};
  cmtPickerSelects().forEach(function (s) {
    var c = txt(s.getAttribute('data-cmt')), r = txt(s.value);
    shown[c] = true;
    if (c && r) out.push({ code: c, role: r });
  });
  var base = (ST.detail && ST.detail.base) ? ST.detail.base.committeesJson : null;
  cmtNormList(base).forEach(function (it) { if (!shown[it.code]) out.push({ code: it.code, role: it.role }); });
  return cmtNormList(out).slice(0, CMT_MAX_PER_STAFF);
}
function syncCmtPicker() {
  var box = $('cmtBox');
  if (!box) return;
  var why = cmtWhyNoEdit();
  var none = !cmtMaster().length;
  var miss = why ? [] : cmtMissingOnServer();   /* サーバーが知らない係（2026-11-06）は登録するまで止める */
  cmtPickerSelects().forEach(function (s) {
    s.disabled = !!why;
    if (why) s.setAttribute('title', why); else s.removeAttribute('title');
    if (!why && miss.indexOf(txt(s.getAttribute('data-cmt'))) >= 0) {
      s.disabled = true;
      s.setAttribute('title', '委員会タブで『新しい係をサーバーに登録する』を押してから');
    }
  });
  var btn = $('cmtMoreBtn');
  if (btn) btn.disabled = false;               /* 開閉は表示だけの操作なので、保存できない時も使える */
  var w = $('cmtDtWhy');
  if (!w) return;
  var msg = why || (none ? '委員会マスタを読み取れていません' : '');
  w.textContent = msg;
  w.hidden = !msg;
}

/* ── 委員会タブ ───────────────────────────────────────── */
/* 選んでいる委員会。localStorage の値はマスタと突き合わせてから使う（壊れた値で起動不能にしない） */
function cmtSelected() {
  var list = cmtMaster(), i;
  if (!list.length) return '';
  for (i = 0; i < list.length; i++) { if (txt(list[i].code) === txt(ST.cmtSel)) return txt(ST.cmtSel); }
  return txt(list[0].code);
}
/* 人が押した時の入口。toggle=true（委員会名のボタン）は、開いているものをもう一度押すと閉じる。
   行そのものを押した時は閉じない（読もうとして畳んでしまうのを防ぐ）*/
function cmtPick(code, toggle) {
  ST.linkCmt = '';            /* 人が委員会を押したら、リンクの指定は使わない */
  code = txt(code);
  if (!code) return;
  if (toggle && txt(ST.cmtOpen) === code) { cmtCollapse(); return; }
  ST.cmtSel = code;
  lsSet(UI_KEYS.cmtSel, ST.cmtSel);
  ST.cmtOpen = code;
  renderCmtOrg();
  placeCmtOrg(true);                 /* 人が押した時だけ、その行を固定ヘッダの下へ送る */
  markCmtRows();
}
/* 畳む。stfm_cmtSel はそのまま残す（次に開く時の既定）*/
function cmtCollapse() {
  ST.cmtOpen = '';
  placeCmtOrg(false);
  markCmtRows();
}
/* 構成図のカードは表の行の中へ移すので、参照を控えて使う（表を組み直す途中でも見失わない）*/
var CMT_ORG_CARD = null;
function cmtOrgCardEl() {
  if (!CMT_ORG_CARD) CMT_ORG_CARD = $('cmtOrgCard');
  return CMT_ORG_CARD;
}
/* 委員会コードから表の行を探す（コードを選択子に埋めず、属性で突き合わせる）*/
function cmtRowOf(code) {
  var body = $('cmtBody'), c = txt(code), found = null;
  if (!body || !c) return null;
  Array.prototype.forEach.call(body.children, function (tr) {
    if (!found && txt(tr.getAttribute('data-cmt')) === c) found = tr;
  });
  return found;
}
/* 構成図を表の外の置き場へ戻す。表（tbody）を空にする前に必ず通す＝行と一緒に消さない */
function cmtParkOrg() {
  var card = cmtOrgCardEl(), home = $('cmtOrgHome');
  if (!card || !home) return;
  if (card.parentNode !== home) home.appendChild(card);
  card.hidden = true;
  card.removeAttribute('aria-label');
}
/* 構成図のカードを、開いている委員会の行のすぐ下へ「移す」（複製しない）。
   開けるのは1件だけ。閉じている時は置き場へ戻して隠す。
   scrollRow が true の時だけ、その行を画面の先頭（固定ヘッダの下）へ送る */
function placeCmtOrg(scrollRow) {
  var body = $('cmtBody'), card = cmtOrgCardEl(), home = $('cmtOrgHome');
  if (!body || !card || !home) return;
  var tr = txt(ST.cmtOpen) ? cmtRowOf(ST.cmtOpen) : null;
  if (!tr) ST.cmtOpen = '';          /* マスタから消えた委員会を開いたままにしない */
  var keep = null;
  Array.prototype.slice.call(body.children).forEach(function (r) {
    if (!r.classList.contains('cmt-open')) return;
    if (tr && !keep && r.previousElementSibling === tr) { keep = r; return; }
    home.appendChild(card);          /* 畳む行の中身は先に置き場へ戻してから行を外す */
    if (r.parentNode) r.parentNode.removeChild(r);
  });
  if (!tr) {
    if (card.parentNode !== home) home.appendChild(card);
    card.hidden = true;
    card.removeAttribute('aria-label');
    return;
  }
  var row = keep;
  if (!row) {
    row = h('tr', { cls: 'cmt-open' }, h('td', { colspan: String(cmtColCount()) }));
    body.insertBefore(row, tr.nextSibling);
  }
  var cell = row.firstElementChild;
  /* ★列を出し入れしても幅いっぱいのまま（2026-09-22.6）。作り直した行だけでなく、
     残した行（keep）の colspan も実際の列数に合わせ直す */
  cell.setAttribute('colspan', String(cmtColCount()));
  if (card.parentNode !== cell) cell.appendChild(card);
  card.hidden = false;
  /* 列の見出しとの関係が切れるので、中身だけで何か分かる名前を付ける */
  card.setAttribute('aria-label', (cmtLabelOf(ST.cmtOpen) || txt(ST.cmtOpen)) + ' の構成図');
  if (scrollRow) cmtScrollRowIntoView(tr);
}
/* 押した行を固定ヘッダの下へ送る。ずらす量は CSS の scroll-margin-top（--hdr-h）に任せる。
   「動きを減らす」設定の端末では滑らせない */
function cmtScrollRowIntoView(tr) {
  if (!tr || typeof tr.scrollIntoView !== 'function') return;
  var reduce = false;
  try { reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  catch (e) { reduce = false; }
  try { tr.scrollIntoView({ block: 'start', inline: 'nearest', behavior: reduce ? 'auto' : 'smooth' }); }
  catch (e) { tr.scrollIntoView(true); }      /* 引数付きを解さない端末 */
}
/* 委員会名のボタンの読み上げ名。いま押すと何が起きるかを出す */
function cmtNameBtnLabel(code, isOpen) {
  return (cmtLabelOf(code) || txt(code)) + (isOpen ? ' の構成図を閉じる' : ' の構成図を開く');
}

function renderCmt() {
  var why = cmtWhyNoEdit();
  var w = $('cmtWhy');
  if (w) { w.textContent = why; w.hidden = !why; }
  /* 表も構成図も職員データから作る。空のまま描くと「全委員会0名＋警告」の誤った表が出て、
     しかもそれを刷れてしまう。数え終わるまでは表を出さず、印刷も押させない */
  if (!cmtReady() || !ST.loaded) {
    $('cmtWrap').hidden = true;
    $('cmtSumCard').hidden = true;     /* 数え終わるまで要約も出さない（表と同じ扱い）*/
    if ($('cmtMeetCard')) $('cmtMeetCard').hidden = true;
    $('cmtTblNote').hidden = true;
    cmtCollapse();                 /* 構成図は置き場へ戻して隠す（表の中に出しっぱなしにしない）*/
    ST.cmtAuto = false;            /* 次に読めた時、もう一度おすすめの委員会を開く */
    $('cmtPrintBtn').disabled = true;
    clearNode($('cmtPrintAll'));
    clearNode($('cmtPrintDocs'));
    if (!cmtReady()) {
      setState('cmtState', 'warn', '画面の部品が委員会に対応していません',
        '画面の部品が古い版のままです。この画面を再読み込みしてください（続く時は管理者へ知らせてください）。');
    } else if (ST.loading) {
      setState('cmtState', '', '職員データを読み込んでいます', '人数と構成図は職員データから作ります。少しお待ちください。');
    } else {
      setState('cmtState', 'warn', '職員データがまだありません',
        '「一覧」で読み込むか、設定で接続先を入れてください。', '一覧を開く', function () { showScreen('list'); });
    }
    return;
  }
  var stats = cmtStatsNow();
  if (!stats.length) {
    $('cmtWrap').hidden = true;
    $('cmtSumCard').hidden = true;
    $('cmtTblNote').hidden = true;
    if ($('cmtMeetCard')) $('cmtMeetCard').hidden = true;
    cmtCollapse();
    ST.cmtAuto = false;
    $('cmtPrintBtn').disabled = true;
    clearNode($('cmtPrintAll'));
    clearNode($('cmtPrintDocs'));
    setState('cmtState', '', '委員会が登録されていません', '委員会マスタを読み取れませんでした。');
    return;
  }
  setState('cmtState', '', '', '');
  $('cmtWrap').hidden = false;
  $('cmtTblNote').hidden = false;
  $('cmtPrintBtn').disabled = false;
  /* 表を初めて描けた時だけ、選んでいる委員会を開く。開き直した直後なので画面は動かさない
     （人が押していないのに表示位置を動かさない）。以後の開閉は人の操作に従う */
  if (!ST.cmtAuto) { ST.cmtAuto = true; ST.cmtOpen = cmtSelected(); }
  /* リンクで指された委員会: マスタに見つかった時に1回だけ開く（マスタが後から届いた時もここで開く・端末の控えは書かない） */
  if (ST.linkCmt && cmtMaster().some(function (d) { return txt(d && d.code) === ST.linkCmt; })) { ST.cmtSel = ST.linkCmt; ST.cmtOpen = ST.linkCmt; ST.linkCmt = ''; }
  renderCmtSum(stats);             /* 表の上に「いま埋まっていない所」を出す（2026-09-22.5）*/
  renderCmtTable(stats);           /* 中で placeCmtOrg → markCmtRows まで通る */
  renderCmtOrg();
  renderCmtPrint(stats);
  renderCmtPrintDocs(stats);       /* 紙にだけ出す「必要書類と開催の条件」（2026-11-06）*/
  if (window.CmtMeet) window.CmtMeet.renderSum();   /* 会議の期限と議事録（2026-12-25）*/
}

/* 種別（委員会／計画と訓練／選任）でまとめる。見出しの文言は算出モジュールの COMMITTEE_KINDS から取り、
   画面には持たない（§5-2）。種別を持たない旧版のマスタでは見出しを出さず、1つの並びのまま出す */
function cmtGroupsOf(stats) {
  var groups = [], used = {};
  cmtKindPairs().forEach(function (p) {
    var rows = stats.filter(function (x) { return txt(x && x.kind) === p[0]; });
    rows.forEach(function (x) { used[txt(x && x.code)] = true; });
    if (rows.length) groups.push({ key: p[0], label: p[1], rows: rows });
  });
  /* 種別の分からない行は落とさず、見出しなしで最後に置く（マスタが増えても行が消えない） */
  var rest = stats.filter(function (x) { return !used[txt(x && x.code)]; });
  if (rest.length) groups.push({ key: '', label: '', rows: rest });
  return groups;
}
function cmtColCount() {
  var t = $('cmtTbl');
  var r = t && t.tHead && t.tHead.rows[0];
  return (r && r.cells.length) || 1;
}
/* 未充足の要約（2026-09-22.5）。算出モジュールが既に返している警告（committeeStats の warn）を
   文言ごとに数えるだけで、ここで新しい判定は書かない。押すと最初の該当行を開き、画面の先頭へ送る
   （別担当が入れた cmtPick の経路をそのまま使う）。
   ★描画のたびに作り直すだけにし、aria-live は付けない（件数が動くたびに読み上げでうるさくしない）*/
function renderCmtSum(stats) {
  var card = $('cmtSumCard'), box = $('cmtSum');
  if (!card || !box) return;
  clearNode(box);
  card.hidden = false;
  var order = [], byMsg = {};
  (stats || []).forEach(function (x) {
    var ws = Array.isArray(x && x.warn) ? x.warn : [];
    ws.forEach(function (m) {
      var k = txt(m);
      if (!k) return;
      if (!Object.prototype.hasOwnProperty.call(byMsg, k)) { byMsg[k] = { n: 0, code: txt(x && x.code) }; order.push(k); }
      byMsg[k].n++;                       /* 同じ文言は1つの委員会につき1回しか出ない */
    });
  });
  if (!order.length) {
    box.appendChild(h('p', { cls: 'none', text: 'いま埋まっていない所はありません' }));
    renderCmtReg(box);                  /* サーバーが知らない係の登録（2026-11-06）*/
    return;
  }
  order.forEach(function (k) {
    var e = byMsg[k];
    box.appendChild(h('button', {
      type: 'button', cls: 'cmt-sumbtn', 'data-warn': k, 'data-n': String(e.n),
      /* 読み上げ名には文言を全文で残す（画面のボタンは括弧の補足だけを外して短くする）*/
      'aria-label': k + '　' + e.n + '件。最初の1件（' + (cmtLabelOf(e.code) || e.code) + '）を開く',
      onclick: function () { cmtPick(e.code, false); }
    }, [h('span', { text: cmtSumLabel(k) }), h('span', { cls: 'n', text: e.n + '件' })]));
  });
  renderCmtReg(box);                    /* サーバーが知らない係の登録（2026-11-06）*/
}
/* ボタンに出す短い言い方。括弧の補足だけを外す（文言そのものは算出モジュールが正本）*/
function cmtSumLabel(msg) {
  var t = txt(msg), i = t.indexOf('（');
  return (i > 0) ? t.slice(0, i) : t;
}

function renderCmtTable(stats) {
  var body = $('cmtBody');
  cmtParkOrg();                    /* 表を空にする前に構成図を外へ出す（行と一緒に消さない）*/
  clearNode(body);
  buildCmtHead();                  /* ★行より先に見出しを組む＝cmtColCount() が実際の列数を返す */
  cmtGroupsOf(stats).forEach(function (g) {
    if (g.label) {
      body.appendChild(h('tr', { cls: 'kind' + cmtKindCls(g.key) },
        h('th', { scope: 'colgroup', colspan: String(cmtColCount()), text: g.label })));
    }
    g.rows.forEach(function (x) { body.appendChild(cmtTableRow(x)); });
  });
  placeCmtOrg(false);              /* 行を作り直したので、開いている委員会の直下へ置き直す */
  markCmtRows();
}
function cmtTableRow(x) {
  var code = txt(x && x.code);
  var nameCell = h('th', { scope: 'row' }, h('button', {
    type: 'button', cls: 'cmt-name', text: cmtDisplayName(x.alias, x.label) || code,
    /* 開いているかどうかは markCmtRows が付け直す（読み上げ名も「開く／閉じる」で入れ替わる）*/
    'aria-expanded': 'false', 'aria-label': cmtNameBtnLabel(code, false),
    onclick: function (ev) { ev.stopPropagation(); cmtPick(code, true); }
  }));
  /* 法令上の扱いが未確定のもの（§5-5）。行の印だけでなく文字でも出す */
  if (x.todo) nameCell.appendChild(h('span', { cls: 'cmt-badge', text: '要確認' }));
  /* 何を確認すればよいか（2026-09-22.5）。実地指導で「これから確認します」と説明できるよう紙にも出す */
  if (x.todo && txt(x.todoNote)) nameCell.appendChild(h('span', { cls: 'cmt-todonote', text: txt(x.todoNote) }));
  /* 通称（§5-4）は 2026-11-06.2 から名称の前に出す（cmtDisplayName）ので、名前の下には出さない */
  if (x.inactive) nameCell.appendChild(h('span', { cls: 'cmt-note', text: CMT_OFF_MSG }));
  /* 補足（研修や担当者の重ね方）は集計に含まれないことがあるので、無ければマスタから取る。
     紙は1枚に収める約束なので、この補足だけ印刷では出さない（画面には必ず出す） */
  var nt = txt(x.note) || txt((cmtDefOf(code) || {}).note);
  if (nt) nameCell.appendChild(h('span', { cls: 'cmt-note mst', text: nt }));
  var warn = h('td');
  var ws = Array.isArray(x.warn) ? x.warn : [];
  if (ws.length) ws.forEach(function (m) { warn.appendChild(h('span', { cls: 'cmt-flag', text: '⚠ ' + txt(m) })); });
  else warn.textContent = '—';
  /* 根拠は画面では全文、紙では短縮（§5-6）。出し分けは CSS だけで行い、画面の表示は変えない。
     短くしても同じ文になる根拠は、二重に持たず1つだけ置く（紙でも画面でも同じものが出る） */
  var basis = txt(x.basis), shortBasis = cmtBasisShort(basis);
  var basisCell = h('td');
  if (shortBasis === basis) {
    basisCell.appendChild(h('span', { text: basis }));
  } else {
    basisCell.appendChild(h('span', { cls: 'cmt-basis-screen', text: basis }));
    basisCell.appendChild(h('span', { cls: 'cmt-basis-print', text: shortBasis }));
  }
  /* 有料老人ホームの国の指針の項と時期（「委員会・研修・訓練」と同じ文・画面だけ・紙は .cmt-note.mst で隠す・2027-01-01 本人指示） */
  var guide = !x.inactive && window.StaffCalc && StaffCalc.committeeGuide ? StaffCalc.committeeGuide(code, x.sites) : null;   /* 対象外にした行には出さない */
  if (guide) basisCell.appendChild(h('span', { cls: 'cmt-note mst cmt-guide', text: guide.basis }));
  /* いつから（2026-09-23.2）。上段＝制度の対象開始月（見出し語は付けない）、
     下段＝当事業所が始めた月。下段は値がある時だけ出す（無い行に「—」を並べない＝読みにくいため）。
     紙の短縮は根拠と同じ作法で、出し分けは CSS だけで行う（画面の表示は変えない） */
  var started = txt(x.startedAt), shortStarted = cmtStartedShort(started);
  var startedCell = h('td');
  if (started) {
    if (shortStarted === started) {
      startedCell.appendChild(h('span', { text: started }));
    } else {
      startedCell.appendChild(h('span', { cls: 'cmt-basis-screen', text: started }));
      startedCell.appendChild(h('span', { cls: 'cmt-basis-print', text: shortStarted }));
    }
  } else {
    startedCell.appendChild(h('span', { text: '—' }));
  }
  if (guide) startedCell.appendChild(h('span', { cls: 'cmt-note mst cmt-guide', text: guide.since }));
  if (txt(x.siteStartedAt)) {
    startedCell.appendChild(h('span', { cls: 'cmt-sitestarted', text: CMT_SITE_STARTED_LABEL + txt(x.siteStartedAt) }));
  }
  var cls = [];
  if (x.inactive) cls.push('off');
  if (x.todo) cls.push('todo');
  /* 列の並びと区分は見出し（data-cmtgrp）と1対1。出さない列はここで落とす＝描かない（2026-09-22.6）*/
  var cells = [
    ['',    nameCell],
    ['',    h('td', { text: cmtSitesText(x.sites) })],
    ['req', h('td', { text: txt(x.purpose) || '—' })],
    ['req', h('td', { text: txt(x.freq) })],
    ['req', h('td', { text: txt(x.training) || '—' })],
    ['req', h('td', { text: txt(x.drill) || '—' })],
    ['req', basisCell],
    ['req', startedCell],
    ['req', h('td', { text: txt(x.penalty) || '—' })],
    ['org', h('td', { cls: 'n', text: cmtCountText(x) })],
    ['org', warn]
  ];
  var tr = h('tr', { 'data-cmt': code, cls: cls.join(' ') },
    cells.filter(function (c) { return cmtColOn(c[0]); }).map(function (c) { return c[1]; }));
  tr.addEventListener('click', function () { cmtPick(code, false); });
  return tr;
}
/* 人数の内訳。委員会でなければ担当者だけを出す（§5-3 と同じ扱い。存在しない役割の0を刷らない）。
   ただし、すでに人が入っている役割は隠さない（0名と読み違えないため）。役割の文言は算出モジュールが正本 */
function cmtCountText(x) {
  var code = txt(x && x.code);
  var pairs = cmtRolePairs().filter(function (p) {
    if (cmtIsCommittee(code)) return true;
    return p[0] === CMT_ROLE_OFFICER || Number(x && x[p[0]]) > 0;
  });
  return num(Number(x && x.total)) + '名（' + pairs.map(function (p) {
    return p[1] + ' ' + num(Number(x && x[p[0]]) || 0);
  }).join('／') + '）';
}
function markCmtRows() {
  var sel = cmtSelected(), open = txt(ST.cmtOpen);
  Array.prototype.forEach.call($('cmtBody').children, function (tr) {
    if (tr.classList.contains('kind')) return;      /* 種別の見出し行は選べない */
    if (tr.classList.contains('cmt-open')) return;  /* 構成図を出している行そのもの */
    var code = txt(tr.getAttribute('data-cmt'));
    var on = code === sel;
    tr.classList.toggle('sel', on);
    var b = tr.querySelector('.cmt-name');
    if (!b) return;
    if (on) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
    var isOpen = code === open;
    b.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    b.setAttribute('aria-label', cmtNameBtnLabel(code, isOpen));
    /* 中身を指せるのは、いま開いているボタンだけ（閉じているボタンは何も出していない）*/
    if (isOpen) b.setAttribute('aria-controls', 'cmtOrgCard'); else b.removeAttribute('aria-controls');
  });
}
/* 表のキー操作。Esc で畳んで委員会名のボタンへ戻り、↑↓ でボタン間を移る（種別の見出し行は飛ばす）。
   Enter / Space は button の既定のまま（開閉）*/
function cmtNameButtons() {
  var body = $('cmtBody');
  return body ? Array.prototype.slice.call(body.querySelectorAll('.cmt-name')) : [];
}
function onCmtTblKey(ev) {
  if (ev.key === 'Escape') {
    if (!txt(ST.cmtOpen)) return;
    var tr = cmtRowOf(ST.cmtOpen);
    var back = tr && tr.querySelector('.cmt-name');
    cmtCollapse();
    if (back && typeof back.focus === 'function') back.focus();
    ev.preventDefault();
    return;
  }
  if (ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
  var t = ev.target;
  if (!t || !t.classList || !t.classList.contains('cmt-name')) return;
  var list = cmtNameButtons(), i = list.indexOf(t);
  if (i < 0) return;
  var n = i + (ev.key === 'ArrowDown' ? 1 : -1);
  if (n < 0 || n >= list.length) return;            /* 端では動かさない（表の外へ飛ばさない）*/
  ev.preventDefault();
  list[n].focus();
}

function renderCmtOrg() {
  var box = $('cmtOrg');
  if (!box) return;
  clearNode(box);
  var code = cmtSelected();
  var d = cmtDefOf(code);
  $('cmtOrgTitle').textContent = '構成図 — ' + (cmtLabelOf(code) || '—');
  var notes = [];
  if (d && d.inactive) notes.push(CMT_OFF_MSG);
  if (d && txt(d.note)) notes.push(txt(d.note));
  notes.push('在職中の方だけを出しています（基準日 ' + jpDate(asOfDate()) + '）。');
  $('cmtOrgNote').textContent = notes.join(' ');
  var members = cmtMembersNow(code);
  var canEdit = cmtCanEdit();
  cmtTierPairs(code, members).forEach(function (p) {
    box.appendChild(cmtTier(p[1], members.filter(function (m) { return txt(m && m.role) === p[0]; })
      .map(function (m) { return cmtStaffCard(code, m.row, canEdit); })));
  });
  var isExt = (code === CMT_EXT_CODE) || cmtExternalsOf(code).length > 0;
  if (isExt) {
    box.appendChild(cmtTier('外部委員', cmtExternalsOf(code).map(function (x, i) {
      return cmtExtCard(code, x, i, canEdit);
    })));
  }
  $('cmtExtBtn').hidden = (code !== CMT_EXT_CODE);
  var unreg = cmtMissingOnServer().indexOf(code) >= 0;   /* サーバーが知らない係は登録するまで足せない（2026-11-06）*/
  $('cmtAddBtn').disabled = !canEdit || ST.cmtBusy || unreg;
  $('cmtAddBtn').title = unreg ? '委員会タブで『新しい係をサーバーに登録する』を押してから' : '';
  $('cmtExtBtn').disabled = !canEdit || ST.cmtBusy;
  var wy = $('cmtEditWhy');
  var why = cmtWhyNoEdit();
  if (wy) { wy.textContent = why; wy.hidden = !why; }
  renderCmtUrl();                  /* 要件を確認できるページ（2026-09-22.5）*/
  renderCmtSiteStarted();          /* 当事業所が始めた月（2026-09-23.2）*/
  renderCmtAlias();                /* 通称（2026-11-06.2）*/
  renderCmtDocs();                 /* 必要書類と開催の条件（2026-11-06）*/
  if (window.CmtMeet) window.CmtMeet.renderOrg();   /* 会議と議事録（2026-12-25）*/
}
/* ── 要件を確認できるページ（2026-09-22.5）──────────────────
   いま開いている委員会の url を出し、書き換えて保存できるようにする。
   保存は外部委員と同じ setCommittees の経路を通す（競合検出・権限・排他を新しく作らない）。 */
var cmtUrlCode = '';        /* いま欄に出している委員会 */
var cmtUrlSaved = '';       /* その委員会のマスタの値（＝保存済み。手つかずかの判定に使う）*/
function renderCmtUrl() {
  var inp = $('cmtUrl');
  if (!inp) return;
  var code = cmtSelected();
  var cur = txt((cmtDefOf(code) || {}).url);
  /* 入力中の値は消さない。委員会が変わった時と、まだ手を付けていない時だけ入れ直す */
  if (code !== cmtUrlCode || txt(inp.value) === cmtUrlSaved) inp.value = cur;
  cmtUrlCode = code;
  cmtUrlSaved = cur;
  /* 編集できない状態（読み取り専用・未接続）では欄ごと無効にする＝「＋ 追加」と同じ判定 */
  inp.disabled = !cmtCanEdit() || ST.cmtBusy;
  inp.setAttribute('aria-label', '要件を確認できるページ — ' + (cmtLabelOf(code) || txt(code)));
  syncCmtUrl();
}
/* 欄の中身に合わせて「開く」「既定に戻す」「保存」と差し戻し文を出し入れする */
function syncCmtUrl() {
  var inp = $('cmtUrl');
  if (!inp) return;
  var v = txt(inp.value).trim();
  var ng = cmtUrlNg(v);
  var lock = inp.disabled;
  var err = $('cmtUrlErr');
  err.textContent = ng;
  err.hidden = !ng;
  if (ng) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid');
  /* 「開く」は形が正しい時だけ出す。★href は検証を通した後にだけ入れる */
  var a = $('cmtUrlOpen');
  if (!v || ng) {
    a.hidden = true;
    a.removeAttribute('href');
    a.removeAttribute('aria-label');
  } else {
    a.href = v;
    a.hidden = false;
    a.setAttribute('aria-label', (cmtLabelOf(cmtUrlCode) || cmtUrlCode) + ' の要件を確認できるページを新しいタブで開く');
  }
  /* 「既定に戻す」は、出荷時の既定があって、いまの欄がそれと違う時だけ */
  var def = txt((cmtShippedOf(cmtUrlCode) || {}).url);
  var rst = $('cmtUrlReset');
  rst.hidden = !def || v === def;
  rst.disabled = lock;
  /* 「保存」は保存済みの値と違う時だけ。形が正しくなければ押させない */
  var dirty = (v !== cmtUrlSaved);
  var sv = $('cmtUrlSave');
  sv.hidden = !dirty;
  sv.disabled = lock || !!ng;
  var nt = $('cmtUrlNote');
  nt.textContent = dirty ? 'まだ保存していません' : '';
  nt.hidden = !dirty;
}
/* 既定に戻す＝欄を出荷時の値にするところまで（保存は「保存」で行う＝保存の入口を増やさない）*/
function onCmtUrlReset() {
  var inp = $('cmtUrl'), b = $('cmtUrlReset');
  if (!inp || inp.disabled || !b || b.disabled) return;
  inp.value = txt((cmtShippedOf(cmtUrlCode) || {}).url);
  syncCmtUrl();
  if (typeof inp.focus === 'function') inp.focus();
}
function onCmtUrlSave() {
  var inp = $('cmtUrl'), b = $('cmtUrlSave');
  if (!inp || inp.disabled || !b || b.disabled || ST.cmtBusy) return;
  var v = txt(inp.value).trim();
  var ng = cmtUrlNg(v);
  if (ng) { setState('cmtState', 'warn', '保存できません', ng); return; }
  var code = cmtUrlCode;
  if (!code) return;
  cmtSaveMaster(cmtMasterWithUrl(code, v), '「' + cmtLabelOf(code) + '」の参照先を保存しました');
}
/* いまのマスタの写しに、1件だけ url を差し替えたものを作る。
   ★元の行は書き換えない（cmtMaster() は算出モジュールの実体を共有する浅い写し）*/
function cmtMasterWithUrl(code, url) {
  var c0 = txt(code);
  return cmtMaster().map(function (c) {
    if (txt(c && c.code) !== c0) return c;
    var o = {}, k;
    for (k in c) { if (Object.prototype.hasOwnProperty.call(c, k)) o[k] = c[k]; }
    o.url = txt(url);
    return o;
  });
}

/* ── 当事業所が始めた月（2026-09-23.2）────────────────────────
   制度の対象開始月（startedAt）は既定から引き直す側なので画面から書き換えない。ここで扱うのは
   「当事業所が実際に始めた月」だけ＝url とまったく同じ扱い（書き換え可・空でよい・書式は縛らない）。
   保存は既存の cmtSaveState の経路をそのまま使う（新しい保存口を作らない）。 */
var cmtSsCode = '';         /* いま欄に出している委員会 */
var cmtSsSaved = '';        /* その委員会のマスタの値（＝保存済み。手つかずかの判定に使う）*/
function renderCmtSiteStarted() {
  var inp = $('cmtSiteStarted');
  if (!inp) return;
  var code = cmtSelected();
  var cur = txt((cmtDefOf(code) || {}).siteStartedAt);
  /* 入力中の値は消さない。委員会が変わった時と、まだ手を付けていない時だけ入れ直す（url と同じ）*/
  if (code !== cmtSsCode || txt(inp.value) === cmtSsSaved) inp.value = cur;
  cmtSsCode = code;
  cmtSsSaved = cur;
  inp.disabled = !cmtCanEdit() || ST.cmtBusy;
  inp.setAttribute('aria-label', '当事業所が始めた月 — ' + (cmtLabelOf(code) || txt(code)));
  syncCmtSiteStarted();
}
/* 欄の中身に合わせて「保存」と差し戻し文を出し入れする */
function syncCmtSiteStarted() {
  var inp = $('cmtSiteStarted');
  if (!inp) return;
  var v = txt(inp.value).trim();
  var ng = (v.length > CMT_SITE_STARTED_MAX) ? CMT_SITE_STARTED_LONG_MSG : '';
  var err = $('cmtSiteStartedErr');
  err.textContent = ng;
  err.hidden = !ng;
  if (ng) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid');
  /* 「保存」は保存済みの値と違う時だけ（空にする操作も「違う」に含まれる）*/
  var dirty = (v !== cmtSsSaved);
  var sv = $('cmtSiteStartedSave');
  sv.hidden = !dirty;
  sv.disabled = inp.disabled || !!ng;
  var nt = $('cmtSiteStartedNote');
  nt.textContent = dirty ? 'まだ保存していません' : '';
  nt.hidden = !dirty;
}
function onCmtSiteStartedSave() {
  var inp = $('cmtSiteStarted'), b = $('cmtSiteStartedSave');
  if (!inp || inp.disabled || !b || b.disabled || ST.cmtBusy) return;
  var v = txt(inp.value).trim();
  if (v.length > CMT_SITE_STARTED_MAX) { setState('cmtState', 'warn', '保存できません', CMT_SITE_STARTED_LONG_MSG); return; }
  var code = cmtSsCode;
  if (!code) return;
  cmtSaveMaster(cmtMasterWithSiteStarted(code, v),
    '「' + cmtLabelOf(code) + '」の当事業所が始めた月を保存しました', '当事業所が始めた月を保存できません');
}
/* いまのマスタの写しに、1件だけ siteStartedAt を差し替えたものを作る（cmtMasterWithUrl と同じ）*/
function cmtMasterWithSiteStarted(code, v) {
  var c0 = txt(code);
  return cmtMaster().map(function (c) {
    if (txt(c && c.code) !== c0) return c;
    var o = {}, k;
    for (k in c) { if (Object.prototype.hasOwnProperty.call(c, k)) o[k] = c[k]; }
    o.siteStartedAt = txt(v);
    return o;
  });
}

/* ── 通称（呼び名・2026-11-06.2）──────────────────────────────
   url とまったく同じ作法（書き換え可）。空で保存すると算出モジュールとサーバーが既定の通称へ引き直す。
   ★受け口が alias を知らない（caps に無い）古い版では、送っても既定へ戻されるので欄ごと止める（閲覧はできる）。
   保存は cmtSaveMaster（既存の唯一の保存口）を通す。 */
var cmtAliasCode = '';      /* いま欄に出している委員会 */
var cmtAliasSaved = '';     /* その委員会のマスタの値（＝保存済み。手つかずかの判定に使う）*/
var cmtAliasSent = null;    /* 保存で送った時の欄の値。保存が終わるまで控える（null＝送っていない）*/
var cmtAliasSentAt = '';    /* 送った時の committeesAt。変わっていれば保存できた＝欄をマスタの値で入れ直す */
function renderCmtAlias() {
  var inp = $('cmtAlias');
  if (!inp) return;
  var code = cmtSelected();
  var cur = txt((cmtDefOf(code) || {}).alias);
  /* 入力中の値は消さない。委員会が変わった時と、まだ手を付けていない時だけ入れ直す（url と同じ）。
     ★保存できた後（送った値のまま・committeesAt が進んだ）も入れ直す。保存の時点で既定へ引き直された値が欄とずれないため。
       送っている途中（cmtBusy）は待ち、失敗した時（committeesAt が同じ）は入力をそのまま残す */
  var sentDone = false;
  if (cmtAliasSent !== null && !ST.cmtBusy) {
    sentDone = (txt(inp.value).trim() === cmtAliasSent) && (txt(ST.cmtAt) !== txt(cmtAliasSentAt));
    cmtAliasSent = null;
  }
  if (code !== cmtAliasCode || txt(inp.value) === cmtAliasSaved || sentDone) inp.value = cur;
  cmtAliasCode = code;
  cmtAliasSaved = cur;
  inp.disabled = !cmtCanEdit() || !capsHas('alias') || ST.cmtBusy;
  /* 読み上げ名は正式名で（cmtLabelOf だと通称が二重に読まれる）*/
  inp.setAttribute('aria-label', '通称（呼び名） — ' + cmtFormalOf(code));
  syncCmtAlias();
}
/* 欄の中身に合わせて「既定に戻す」「保存」と差し戻し文を出し入れする */
function syncCmtAlias() {
  var inp = $('cmtAlias');
  if (!inp) return;
  var v = txt(inp.value).trim();
  var ng = (v.length > CMT_ALIAS_MAX) ? CMT_ALIAS_LONG_MSG : '';
  var lock = inp.disabled;
  var err = $('cmtAliasErr');
  err.textContent = ng;
  err.hidden = !ng;
  if (ng) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid');
  /* 「既定に戻す」は、出荷時の既定があって、いまの欄がそれと違う時だけ */
  var def = txt((cmtShippedOf(cmtAliasCode) || {}).alias).trim();
  var rst = $('cmtAliasReset');
  rst.hidden = !def || v === def;
  rst.disabled = lock;
  /* 「保存」は保存済みの値と違う時だけ（空にする操作も「違う」に含まれる）*/
  var dirty = (v !== cmtAliasSaved);
  var sv = $('cmtAliasSave');
  sv.hidden = !dirty;
  sv.disabled = lock || !!ng;
  var nt = $('cmtAliasNote');
  var noCaps = !capsHas('alias');
  nt.textContent = noCaps ? CMT_ALIAS_NO_CAPS_MSG : (dirty ? 'まだ保存していません' : '');
  nt.hidden = !noCaps && !dirty;
}
/* 既定に戻す＝欄を出荷時の値にするところまで（保存は「保存」で行う＝保存の入口を増やさない）*/
function onCmtAliasReset() {
  var inp = $('cmtAlias'), b = $('cmtAliasReset');
  if (!inp || inp.disabled || !b || b.disabled) return;
  inp.value = txt((cmtShippedOf(cmtAliasCode) || {}).alias);
  syncCmtAlias();
  if (typeof inp.focus === 'function') inp.focus();
}
function onCmtAliasSave() {
  var inp = $('cmtAlias'), b = $('cmtAliasSave');
  if (!inp || inp.disabled || !b || b.disabled || ST.cmtBusy) return;
  if (!capsHas('alias')) { setState('cmtState', 'warn', '保存できません', CMT_ALIAS_NO_CAPS_MSG); return; }
  var v = txt(inp.value).trim();
  if (v.length > CMT_ALIAS_MAX) { setState('cmtState', 'warn', '保存できません', CMT_ALIAS_LONG_MSG); return; }
  var code = cmtAliasCode;
  if (!code) return;
  /* 空で保存＝出荷時の既定の通称の文字そのものを送る。★空文字は送らない（受け口は空を「古い画面からの送信」と見分ける）*/
  var send = (v === '') ? txt((cmtShippedOf(code) || {}).alias).trim() : v;
  /* 保存の後は欄をマスタの値で入れ直す（renderCmtAlias）。前の既定の通称などは保存の時点で既定へ引き直されるため */
  cmtAliasSent = v;
  cmtAliasSentAt = ST.cmtAt;
  cmtSaveMaster(cmtMasterWithAlias(code, send), '「' + cmtFormalOf(code) + '」の通称を保存しました', '通称を保存できません');
}
/* いまのマスタの写しに、1件だけ alias を差し替えたものを作る（cmtMasterWithUrl と同じ）*/
function cmtMasterWithAlias(code, v) {
  var c0 = txt(code);
  return cmtMaster().map(function (c) {
    if (txt(c && c.code) !== c0) return c;
    var o = {}, k;
    for (k in c) { if (Object.prototype.hasOwnProperty.call(c, k)) o[k] = c[k]; }
    o.alias = txt(v);
    return o;
  });
}

function cmtTier(label, cards) {
  var wrap = h('div', { cls: 'cmt-cards' });
  if (cards.length) cards.forEach(function (c) { wrap.appendChild(c); });
  else wrap.appendChild(h('span', { cls: 'cmt-empty', text: '—（まだいません）' }));
  return h('div', { cls: 'cmt-tier' }, [h('span', { cls: 'tl', text: label }), wrap]);
}
function cmtStaffCard(code, row, canEdit) {
  var nm = txt(row && row.name) || '（氏名未入力）';
  var sub = [txt(row && row.position), txt(row && row.jobTitle)].filter(Boolean).join('／');
  var kids = [h('span', { cls: 'nm', text: nm })];
  if (sub) kids.push(h('span', { cls: 'jb', text: sub }));
  /* 入れ替え（2026-12-25）。別の方を選ぶ窓は cmt-meet.js が持ち、保存は下の cmtSaveMany を通す */
  if (window.CmtMeet) {
    kids.push(h('button', {
      type: 'button', cls: 'sw', text: '入れ替え', 'aria-label': nm + ' を別の方に入れ替える',
      disabled: (!canEdit || ST.cmtBusy) ? true : null,
      onclick: function () { window.CmtMeet.swap(code, row); }
    }));
  }
  kids.push(h('button', {
    type: 'button', cls: 'x', text: '×', 'aria-label': nm + ' をこの委員会から外す',
    disabled: (!canEdit || ST.cmtBusy) ? true : null,
    onclick: function () { cmtRemoveStaff(code, txt(row && row.id)); }
  }));
  return h('span', { cls: 'cmt-card' }, kids);
}
function cmtExtCard(code, x, i, canEdit) {
  var nm = txt(x && x.name);
  var kids = [h('span', { cls: 'nm', text: nm })];
  if (txt(x && x.note)) kids.push(h('span', { cls: 'jb', text: txt(x.note) }));
  kids.push(h('button', {
    type: 'button', cls: 'x', text: '×', 'aria-label': nm + ' をこの委員会から外す',
    disabled: (!canEdit || ST.cmtBusy) ? true : null,
    onclick: function () { cmtRemoveExternal(code, i); }
  }));
  return h('span', { cls: 'cmt-card ext' }, kids);
}

/* 紙にだけ出す「各委員会の構成員」。1枚に収めるため、カードではなく1行にまとめる */
function renderCmtPrint(stats) {
  var box = $('cmtPrintAll');
  if (!box) return;
  clearNode(box);
  $('cmtPrintTtl').textContent = '委員会一覧と構成員（基準日 ' + jpDate(asOfDate()) + '）';
  box.appendChild(h('h3', { cls: 'sub', text: '各委員会の構成員' }));
  stats.forEach(function (x) {
    var code = txt(x && x.code);
    var members = cmtMembersNow(code);
    var parts = cmtTierPairs(code, members).map(function (p) {
      var names = members.filter(function (m) { return txt(m && m.role) === p[0]; })
        .map(function (m) { return txt(m.row && m.row.name) || '（氏名未入力）'; });
      return p[1] + '：' + (names.length ? names.join('・') : '—');
    });
    var ext = cmtExternalsOf(code);
    if (code === CMT_EXT_CODE || ext.length) {
      parts.push('外部委員：' + (ext.length ? ext.map(function (e) { return txt(e.name); }).join('・') : '—'));
    }
    /* 1枚に収めるため、委員会名と構成員は同じ行に続けて出す */
    box.appendChild(h('div', { cls: 'cmt-pblk' }, [
      h('span', { cls: 'ttl', text: (cmtDisplayName(x.alias, x.label) || code) + (x.inactive ? '（' + CMT_OFF_MSG + '）' : '') + '　' }),
      h('span', { cls: 'mem', text: parts.join('　／　') })
    ]));
  });
}

function printCmt() {
  if ($('cmtPrintBtn').disabled) return;
  /* ★紙は常に全列（2026-09-22.6。2026-09-23.2 から11列）。画面で列を畳んでいても、刷る直前に全列へ戻して組み直し、
     刷り終わったら画面の設定へ戻す＝列の切替を紙に1ミリも持ち込まない */
  var keepReq = ST.cmtReq, keepOrg = ST.cmtOrg;
  var restoreCols = (!keepReq || !keepOrg);
  if (restoreCols) { ST.cmtReq = true; ST.cmtOrg = true; renderCmt(); }
  /* 刷るもの（一覧と構成員／一覧だけ／構成員だけ）。出し入れするのは中身だけで、
     用紙（@page cmt = A4横・余白10mm）と列幅の決め打ちは3択のどれでも変えない */
  var what = cmtPrintWhat();
  document.body.classList.add('cmt-print');
  if (what !== 'both') document.body.classList.add('cmt-p-' + what);
  var cleaned = false;
  var done = function () {
    if (cleaned) return;
    cleaned = true;
    document.body.classList.remove('cmt-print');
    document.body.classList.remove('cmt-p-tbl');
    document.body.classList.remove('cmt-p-org');
    document.body.classList.remove('cmt-p-docs');
    if (restoreCols) { ST.cmtReq = keepReq; ST.cmtOrg = keepOrg; renderCmt(); }
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  /* 保険その2: afterprint が来ない端末（一部の iPad 等）向け。印刷メディアを抜けたら外す */
  try {
    if (window.matchMedia) {
      var mq = window.matchMedia('print');
      var onMq = function (ev) {
        if (ev.matches) return;
        done();
        if (mq.removeEventListener) mq.removeEventListener('change', onMq);
        else if (mq.removeListener) mq.removeListener(onMq);
      };
      if (mq.addEventListener) mq.addEventListener('change', onMq);
      else if (mq.addListener) mq.addListener(onMq);
    }
  } catch (e) { /* matchMedia の無い端末。下の保険で戻す */ }
  /* ★保険は window.print() の【前】に張る。短い時間で外すと、印刷が確定する前に
     「各委員会の構成員」と見出しが消え、@page も効かず、画面用のボタンが紙に出る。
     印刷がポリシーで拒否される環境では print() が例外を投げ、後ろに置くと保険に到達しない */
  setTimeout(done, 60000);
  try { window.print(); }
  catch (e) { done(); }              /* 印刷を開けない端末ではその場で後始末する */
}

/* ── 保存（職員の所属＝bulkSave／外部委員＝setCommittees） ── */
function setCmtBusy(on) {
  ST.cmtBusy = !!on;
  renderCmtOrg();
}
function cmtSaveStaff(id, list, okMsg) {
  var row = ST.byId[txt(id)];
  if (!row) { setState('cmtState', 'warn', 'この職員が見つかりません', '一覧を読み込み直してから、もう一度お願いします。'); return; }
  if (ST.dirty[row.id]) {
    setState('cmtState', 'warn', 'この方は一覧で編集中です',
      (txt(row.name) || 'この方') + ' に未保存の変更があります。一覧の「一括保存」か「取消」をしてから、もう一度お願いします。');
    return;
  }
  if (ST.cmtBusy) return;
  var cfg = loadCfg();
  setCmtBusy(true);
  setState('cmtState', '', '保存中…', 'サーバーに送っています。');
  apiPost('bulkSave', {
    rows: [{ id: row.id, rev: row.rev, fields: { committeesJson: list.length ? list : null } }],
    by: cfg.by || ''
  }).then(function (d) {
    var applied = Array.isArray(d.applied) ? d.applied : [];
    var conflicts = Array.isArray(d.conflicts) ? d.conflicts : [];
    ST.ver = Number(d.ver) || ST.ver;
    if (conflicts.length) {
      setState('cmtState', 'warn', '他の端末がこの方を先に保存しています',
        'この変更は保存していません（サーバーには1文字も書いていません）。一覧を取り直してから、もう一度お願いします。',
        '一覧を取り直す', function () { loadList(); });
      return;
    }
    if (!applied.length) {
      setState('cmtState', 'warn', '保存できたか確かめられませんでした',
        'サーバーの応答に結果が含まれていません。一覧を取り直して、内容を確かめてください。',
        '一覧を取り直す', function () { loadList(); });
      return;
    }
    row.committeesJson = list;
    row.rev = Number(applied[0].rev) || row.rev;
    if (ST.detail && txt(ST.detail.id) === txt(row.id)) {
      ST.detail.rev = row.rev;
      if (ST.detail.base) ST.detail.base.committeesJson = list;
    }
    setState('cmtState', 'ok', okMsg, '');
    toast(okMsg);
    renderCmt();
    if (ST.loaded) renderList();
  }).catch(function (e) {
    setState('cmtState', 'err', '保存できませんでした（' + errText(e) + '）', errHint(e) + errDetail(e, 3));
  }).then(function () { setCmtBusy(false); }, function () { setCmtBusy(false); });
}
/* 何人かの所属をまとめて保存する（係の割り振りの案・入れ替え・2026-12-25）。保存の口は cmtSaveStaff と同じ bulkSave。
   changes: [{ id, list }]。1人でもほかの端末と食い違えば、食い違った方は書かれない（サーバーが断る）ので一覧を取り直してもらう */
function cmtSaveMany(changes, okMsg) {
  if (ST.cmtBusy) return 'ほかの保存が終わってから、もう一度お願いします。';
  if (!cmtCanEdit()) return 'この端末では保存できません。';
  var rows = [], lists = {}, bad = '';
  (changes || []).forEach(function (c) {
    var row = ST.byId[txt(c && c.id)];
    if (!row) { bad = bad || '職員が見つかりません。一覧を読み込み直してから、もう一度お願いします。'; return; }
    if (ST.dirty[row.id]) { bad = bad || (txt(row.name) || 'この方') + ' に未保存の変更があります。一覧の「一括保存」か「取消」をしてから、もう一度お願いします。'; return; }
    if (c.list.length > CMT_MAX_PER_STAFF) { bad = bad || '1人が入れる委員会は ' + CMT_MAX_PER_STAFF + '件までです。'; return; }
    lists[row.id] = c.list;
    rows.push({ id: row.id, rev: row.rev, fields: { committeesJson: c.list.length ? c.list : null } });
  });
  if (bad) { setState('cmtState', 'warn', '保存していません', bad); return bad; }
  if (!rows.length) return '';
  var cfg = loadCfg();
  setCmtBusy(true);
  setState('cmtState', '', '保存中…', 'サーバーに送っています。');
  apiPost('bulkSave', { rows: rows, by: cfg.by || '' }).then(function (d) {
    var applied = Array.isArray(d.applied) ? d.applied : [];
    var conflicts = Array.isArray(d.conflicts) ? d.conflicts : [];
    ST.ver = Number(d.ver) || ST.ver;
    applied.forEach(function (a) {
      var row = ST.byId[txt(a && a.id)];
      if (!row || !Object.prototype.hasOwnProperty.call(lists, row.id)) return;
      row.committeesJson = lists[row.id];
      row.rev = Number(a.rev) || row.rev;
      if (ST.detail && txt(ST.detail.id) === txt(row.id)) {
        ST.detail.rev = row.rev;
        if (ST.detail.base) ST.detail.base.committeesJson = lists[row.id];
      }
    });
    renderCmt();
    if (conflicts.length || applied.length !== rows.length) {
      var done = {}, left = [];
      applied.forEach(function (x) { done[txt(x && x.id)] = true; });
      rows.forEach(function (r) { if (!done[txt(r.id)]) left.push(txt((ST.byId[r.id] || {}).name) || 'この方'); });
      setState('cmtState', 'warn', '一部を保存できませんでした',
        rows.length + '人のうち ' + applied.length + '人を保存しました。保存していない方: ' + left.join('、') + '。ほかの端末が先に保存した方は書いていません。一覧を取り直して、構成図を確かめてから、もう一度お願いします。',
        '一覧を取り直す', function () { loadList(); });
    } else {
      setState('cmtState', 'ok', okMsg, '');
      toast(okMsg);
    }
    if (ST.loaded) renderList();
  }).catch(function (e) {
    setState('cmtState', 'err', '保存できませんでした（' + errText(e) + '）', errHint(e) + errDetail(e, 3));
  }).then(function () { setCmtBusy(false); }, function () { setCmtBusy(false); });
}
/* 会議と議事録（cmt-meet.js・2026-12-25）へ渡す道具。部品が無い時は何もしない＝今までの画面のまま */
function cmtMeetInit() {
  if (!window.CmtMeet || !window.CmtMeetCalc) return;
  window.CmtMeet.init({
    h: h, clearNode: clearNode, setState: setState, toast: toast,
    confirm: function (m) { return window.SUDialog.confirm(m); },
    rerender: function () { renderCmt(); },
    rows: function () { return ST.rows; }, byId: function (id) { return ST.byId[txt(id)] || null; },
    today: function () { return SC().today(); },
    statusOf: function (r) { return SC().statusOf(r, SC().today()); },
    listOf: function (r) { return cmtNormList(r ? r.committeesJson : null); },
    roleOf: cmtRoleOfRow, withRole: cmtWithRole, maxPerStaff: CMT_MAX_PER_STAFF,
    master: cmtMaster, defOf: cmtDefOf, labelOf: cmtLabelOf, roleLabel: cmtRoleLabel,
    membersOf: cmtMembersNow, externalsOf: cmtExternalsOf,
    selected: function () { return txt(ST.cmtOpen); }, open: function (code) { cmtPick(code, false); },
    canEdit: cmtCanEdit, saveMany: cmtSaveMany, asOf: asOfDate,
    facilityName: function () { try { return window.SUFacility ? txt(window.SUFacility.nameOf('施設名')) : ''; } catch (e) { return ''; } }
  });
}
async function cmtRemoveStaff(code, id) {
  var row = ST.byId[txt(id)];
  if (!row || !cmtCanEdit() || ST.cmtBusy) return;
  var nm = txt(row.name) || 'この方';
  if (!(await window.SUDialog.confirm(nm + ' を「' + cmtLabelOf(code) + '」から外します。よろしいですか？'))) return;
  cmtSaveStaff(row.id, cmtWithRole(row, code, ''), nm + ' を外しました');
}
function cmtAddStaff(code, id, role) {
  var row = ST.byId[txt(id)];
  if (!row) return;
  if (cmtMissingOnServer().indexOf(code) >= 0) {        /* 古いサーバーは知らない code を断る＝送らずに止める（2026-11-06）*/
    setState('cmtState', 'warn', 'この係はまだサーバーに登録されていません',
      '委員会タブの「新しい係をサーバーに登録する」を押してから、もう一度お願いします。');
    return;
  }
  var next = cmtWithRole(row, code, role);
  if (next.length > CMT_MAX_PER_STAFF) {
    setState('cmtAddState', 'warn', 'これ以上は増やせません',
      '1人が入れる委員会は ' + CMT_MAX_PER_STAFF + '件までです。');
    return;
  }
  cmtSaveStaff(row.id, next, (txt(row.name) || 'この方') + ' を' + cmtRoleLabel(role) + 'に登録しました');
}

function cmtSaveExternals(next, okMsg) {
  cmtSaveState(cmtMaster(), next, okMsg, '外部委員を登録できません');
}
/* 委員会マスタだけを書き換える（要件を確認できるページ。2026-09-22.5）。
   外部委員はいま画面が持っているものをそのまま送り返す＝この保存で消さない */
function cmtSaveMaster(next, okMsg, ngTtl) {
  cmtSaveState(next, ST.cmtExternals || {}, okMsg, ngTtl || '要件を確認できるページを保存できません');
}
/* setCommittees の唯一の入口（委員会マスタ＋外部委員の全置換）。
   ★後勝ち防止（committeesAt）・権限・排他はここ1か所に持つ＝保存の入口を増やさない */
function cmtSaveState(committees, externals, okMsg, ngTtl) {
  if (ST.cmtBusy) return;
  /* 最後の関門。読めていない・保存できない状態のまま全置換を送らせない */
  var why = cmtWhyNoEdit();
  if (why) { setState('cmtState', 'warn', ngTtl, why); return; }
  var cfg = loadCfg();
  var payload = { committees: committees, externals: externals, by: cfg.by || '' };
  /* 開いてから他の端末が委員会を保存していたら断ってもらう。目印は委員会だけの committeesAt で、
     全体版の ver は使わない（職員を1名保存しただけでも進むため、誰も委員会を触っていなくても
     競合になる）。空文字は「まだ一度も保存されていない」という正しい値なので、必ず載せる。 */
  payload.expect = ST.cmtAt;
  setCmtBusy(true);
  setState('cmtState', '', '保存中…', 'サーバーに送っています。');
  apiPost('setCommittees', payload).then(function (d) {
    ST.cmtAt = txt(d && d.committeesAt);          /* 次の expect にそのまま使う */
    ST.cmtExternals = cmtNormExternals((d && d.externals) || externals);
    ST.cmtLoaded = true;
    /* 受け口が覚えた係（2026-11-06）。返ってきた時だけ控え直す＝登録できたらボタンが消える */
    if (Array.isArray(d && d.committees) && d.committees.length) ST.cmtServerCodes = cmtCodesOf(d.committees);
    if (SC() && typeof SC().setCommittees === 'function' && Array.isArray(d && d.committees)) {
      try { SC().setCommittees(d.committees); } catch (e) { /* 既定のまま動かす */ }
    }
    setState('cmtState', 'ok', okMsg, '');
    toast(okMsg);
    renderCmt();
  }).catch(function (e) {
    if (errText(e) === CMT_CONFLICT_MSG) {
      /* 後勝ちを断られた＝サーバーの方が新しい。1文字も書かれていないので、取り直してからやり直す */
      setState('cmtState', 'err', CMT_CONFLICT_MSG,
        'この変更は保存していません。「開き直す」で最新の委員会を取り直してから、もう一度お願いします。',
        '開き直す', function () { loadCommittees(); });
      return;
    }
    setState('cmtState', 'err', '保存できませんでした（' + errText(e) + '）',
      errHint(e) + ' 画面の内容は変えていません。' + errDetail(e, 3));
  }).then(function () { setCmtBusy(false); }, function () { setCmtBusy(false); });
}
async function cmtRemoveExternal(code, i) {
  var list = cmtExternalsOf(code);
  if (!list[i] || !cmtCanEdit() || ST.cmtBusy) return;
  var nm = txt(list[i].name);
  if (!(await window.SUDialog.confirm(nm + ' を「' + cmtLabelOf(code) + '」の外部委員から外します。よろしいですか？'))) return;
  var next = {}, k;
  for (k in ST.cmtExternals) { if (Object.prototype.hasOwnProperty.call(ST.cmtExternals, k)) next[k] = ST.cmtExternals[k].slice(); }
  next[txt(code)] = list.filter(function (x, j) { return j !== i; });
  cmtSaveExternals(next, nm + ' を外しました');
}

/* ── ダイアログ（作法は添付書類・選択肢の管理と同じ） ── */
function openCmtAdd() {
  var b = $('cmtAddBtn');
  if (!b || b.disabled) return;
  if (!cmtSelected()) return;
  cmtAddOpener = b;
  /* 開いている dialog に showModal をもう一度呼ぶと例外になる（＝再試行で画面が固まる）。
     開く操作はここだけ、中身の取り直しは loadCmtDialog だけが行う */
  var dlg = $('cmtAddDlg');
  if (!dlg.open && !dlg.hasAttribute('open')) {
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  }
  loadCmtDialog('cmtAddState', 'cmtAddDo', refillCmtAdd);
  $('cmtAddRole').focus();
}
/* 取り直した委員会で中身を作り直す。役割→在職者の順に選ぶ並びは変えない */
function refillCmtAdd() {
  var code = cmtSelected();
  /* 委員会でなければ「担当者を追加」。2語とも算出モジュールの役割名から作る（画面に文言を持たない） */
  var who = cmtRoleLabel(cmtIsCommittee(code) ? CMT_ROLE_MEMBER : CMT_ROLE_OFFICER);
  $('cmtAddTtl').textContent = who + 'を追加 — ' + cmtLabelOf(code);
  var rs = $('cmtAddRole');
  var keep = txt(rs.value);
  var pairs = cmtAddRolePairs(code);                 /* 委員会でなければ担当者だけ（§5-3） */
  var codes = pairs.map(function (p) { return p[0]; });
  clearNode(rs);
  pairs.forEach(function (p) { rs.appendChild(h('option', { value: p[0] }, p[1])); });
  if (keep && codes.indexOf(keep) >= 0) rs.value = keep;
  else rs.value = (codes.indexOf(CMT_ROLE_MEMBER) >= 0) ? CMT_ROLE_MEMBER : txt(codes[0]);
  fillCmtPersonSelect(code);
}
function fillCmtPersonSelect(code) {
  var sel = $('cmtAddPerson');
  clearNode(sel);
  sel.appendChild(h('option', { value: '' }, '— 選んでください'));
  var asOf = asOfDate(), n = 0;
  ST.rows.slice().sort(function (a, b) {
    var x = SC().normKana(a.kana || a.name), y = SC().normKana(b.kana || b.name);
    return x === y ? 0 : (x < y ? -1 : 1);
  }).forEach(function (r) {
    if (SC().statusOf(r, asOf) === 'retired') return;            /* 在職者だけ */
    if (cmtRoleOfRow(r, code)) return;                           /* すでにこの委員会にいる方は出さない */
    var sub = [txt(r.position), txt(r.jobTitle)].filter(Boolean).join('／');
    sel.appendChild(h('option', { value: r.id }, (txt(r.name) || '（氏名未入力）') + (sub ? '（' + sub + '）' : '')));
    n++;
  });
  $('cmtAddDo').disabled = (n === 0);
  if (!n) {
    setState('cmtAddState', 'warn', '追加できる方がいません',
      '在職中の方は全員この委員会に入っています。');
  }
}
function closeCmtAdd() {
  if (ST.cmtBusy) return;
  var dlg = $('cmtAddDlg');
  if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
}
function doCmtAdd() {
  var code = cmtSelected();
  var id = txt($('cmtAddPerson').value);
  var role = txt($('cmtAddRole').value);
  if (!id) {
    setState('cmtAddState', 'warn', '職員を選んでください', '在職中の方から選べます。');
    $('cmtAddPerson').focus();
    return;
  }
  var pairs = cmtAddRolePairs(code);
  if (pairs.map(function (p) { return p[0]; }).indexOf(role) < 0) {
    setState('cmtAddState', 'warn', '役割を選んでください',
      pairs.map(function (p) { return p[1]; }).join('・') + 'のいずれかを選んでください。');
    $('cmtAddRole').focus();
    return;
  }
  closeCmtAdd();
  cmtAddStaff(code, id, role);
}

function openCmtExt() {
  var b = $('cmtExtBtn');
  if (!b || b.disabled) return;
  cmtExtOpener = b;
  $('cmtExtName').value = '';
  $('cmtExtNote').value = '';
  var dlg = $('cmtExtDlg');
  if (!dlg.open && !dlg.hasAttribute('open')) {
    if (typeof dlg.showModal === 'function') dlg.showModal(); else dlg.setAttribute('open', '');
  }
  /* 送信は「その委員会の外部委員の全置換」。開くたびに取り直してからでないと足せない */
  loadCmtDialog('cmtExtState', 'cmtExtDo', refillCmtExt);
  $('cmtExtName').focus();
}
function refillCmtExt() {
  var code = cmtSelected();
  $('cmtExtTtl').textContent = '外部の方を追加 — ' + cmtLabelOf(code);
  if (cmtExternalsOf(code).length >= CMT_EXT_MAX) {
    $('cmtExtDo').disabled = true;
    setState('cmtExtState', 'warn', 'これ以上は増やせません',
      '外部委員は1委員会 ' + CMT_EXT_MAX + '名までです。');
    return;
  }
  $('cmtExtDo').disabled = false;
}
function closeCmtExt() {
  if (ST.cmtBusy) return;
  var dlg = $('cmtExtDlg');
  if (typeof dlg.close === 'function') dlg.close(); else dlg.removeAttribute('open');
}
function doCmtExt() {
  var code = cmtSelected();
  var nm = txt($('cmtExtName').value).trim();
  var nt = txt($('cmtExtNote').value).trim();
  if (!nm || nm.length > CMT_EXT_NAME_MAX) {
    setState('cmtExtState', 'warn', '氏名を入れてください', '1字以上 ' + CMT_EXT_NAME_MAX + '字までで入れてください。');
    $('cmtExtName').focus();
    return;
  }
  if (nt.length > CMT_EXT_NOTE_MAX) {
    setState('cmtExtState', 'warn', '備考が長すぎます', CMT_EXT_NOTE_MAX + '字までで入れてください。');
    $('cmtExtNote').focus();
    return;
  }
  var cur = cmtExternalsOf(code);
  if (cur.length >= CMT_EXT_MAX) {
    setState('cmtExtState', 'warn', 'これ以上は増やせません',
      '外部委員は1委員会 ' + CMT_EXT_MAX + '名までです。');
    return;
  }
  var next = {}, k;
  for (k in ST.cmtExternals) { if (Object.prototype.hasOwnProperty.call(ST.cmtExternals, k)) next[k] = ST.cmtExternals[k].slice(); }
  next[txt(code)] = cur.concat([{ name: nm, note: nt }]);
  closeCmtExt();
  cmtSaveExternals(next, nm + ' を外部委員に登録しました');
}

/* ════════════════════════════════════════════════════════════════
   起動
   ════════════════════════════════════════════════════════════════ */
function restoreUi() {
  ST.screen = pickAllowed(UI_KEYS.scr, SAVED_SCREENS, 'list');
  /* ほかの画面（委員会・研修・訓練）からのリンク: ?scr=cmt で委員会のタブ、&cmt=記号 でその委員会を開く（2027-01-01）。
     決まった値だけを受け、開いただけでは端末に書かない（ST.fromLink の間は showScreen が控えを書かない・記号はマスタと突き合わせてから使う）。
     受け取ったら URL から印を外す＝読み込み直した時は、人が最後に選んだ画面と委員会に戻る */
  var urlCmt = '';
  try {
    var uq = new URLSearchParams(location.search), us = txt(uq.get('scr')), uc = txt(uq.get('cmt'));
    if (SAVED_SCREENS.indexOf(us) >= 0) { ST.screen = us; ST.fromLink = us; }
    if (/^[A-Za-z0-9_]{1,24}$/.test(uc)) urlCmt = uc;
    if (uq.has('scr') || uq.has('cmt')) {
      uq.delete('scr'); uq.delete('cmt');
      var rest = uq.toString();
      history.replaceState(null, '', location.pathname + (rest ? '?' + rest : '') + location.hash);
    }
  } catch (e) { actNote('開き方', e); }
  ST.filter = pickAllowed(UI_KEYS.filter, ['all', 'active', 'retired'], 'active');
  ST.sort = pickAllowed(UI_KEYS.sort, ['no', 'kana', 'hire', 'retire', 'office'], 'kana');
  ST.sortDir = pickAllowed(UI_KEYS.sortDir, ['asc', 'desc'], 'asc');
  ST.dashPeriod = pickAllowed(UI_KEYS.dashPeriod, ['fy', 'cy', 'custom'], 'fy');
  var y = Number(lsGet(UI_KEYS.dashYear));
  ST.dashYear = (isFinite(y) && y >= 2000 && y <= 2100) ? y : defaultYear();
  var f = txt(lsGet(UI_KEYS.dashFrom)), t = txt(lsGet(UI_KEYS.dashTo)), a = txt(lsGet(UI_KEYS.asOf));
  ST.dashFrom = DATE_RE.test(f) ? f : '';
  ST.dashTo = DATE_RE.test(t) ? t : '';
  ST.asOf = DATE_RE.test(a) ? a : '';
  /* 委員会: 開いていた委員会と列の出し入れ。コードはマスタと突き合わせてから使う（cmtSelected） */
  ST.cmtSel = txt(lsGet(UI_KEYS.cmtSel));
  ST.linkCmt = urlCmt;      /* リンクで指された委員会。マスタに見つかった時に1回だけ開く（renderCmt） */
  ST.cmtCol = (lsGet(UI_KEYS.cmtCol) === '1');
  $('cmtColChk').checked = ST.cmtCol;
  /* 出す列（2026-09-22.6）。★既知の値だけを受け入れ、壊れた値・未知の値は既定（両方オン）へ落とす
     ＝壊れた値で「名称と対象事業所だけの表」になって起動できなくならない（dev-principles 11） */
  applyCmtView(lsGet(UI_KEYS.cmtView));
  /* 必要書類と開催の条件の開閉（2026-11-06）。'1' だけを開くとして受け、それ以外は閉じる */
  ST.cmtDocsOpen = (lsGet(UI_KEYS.cmtDocs) === '1');
  $('cmtReqChk').checked = ST.cmtReq;
  $('cmtOrgChk').checked = ST.cmtOrg;
  $('fl_' + ST.filter).checked = true;
  $('pd_' + ST.dashPeriod).checked = true;
  $('dashFrom').value = ST.dashFrom;
  $('dashTo').value = ST.dashTo;
  $('dashAsOf').value = ST.asOf;
}
function defaultYear() {
  var t = SC().today();
  var y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  return (ST.dashPeriod === 'fy' && m < 4) ? (y - 1) : y;
}

function bindEvents() {
  TAB_IDS.forEach(function (id) {
    $(id).addEventListener('click', function () { showScreen($(id).getAttribute('data-scr')); });
  });
  $('reloadBtn').addEventListener('click', function () { loadList(); });
  $('newBtn').addEventListener('click', function () { openDetail(''); });
  $('bulkBtn').addEventListener('click', function () { setBulk(!ST.bulk); });
  $('bulkCancel').addEventListener('click', bulkDiscard);
  $('bulkSaveBtn').addEventListener('click', bulkSave);
  $('q').addEventListener('input', function () { ST.q = txt($('q').value); applyFilter(); });
  /* 委員会の列（既定は出さない）。残すのは表示の状態だけで、業務データは残さない */
  $('cmtColChk').addEventListener('change', function () {
    ST.cmtCol = !!$('cmtColChk').checked;
    lsSet(UI_KEYS.cmtCol, ST.cmtCol ? '1' : '0');
    buildListHead();
    renderList();
  });
  Array.prototype.forEach.call(document.querySelectorAll('input[name="stfmFilter"]'), function (r) {
    r.addEventListener('change', function () {
      if (!r.checked) return;
      ST.filter = r.value; lsSet(UI_KEYS.filter, ST.filter); applyFilter();
    });
  });
  $('listBody').addEventListener('input', onCellChange);
  $('listBody').addEventListener('change', onCellChange);
  $('listBody').addEventListener('keydown', onCellKey);
  $('listBody').addEventListener('focusout', onCellBlur);   /* blur は上がってこないので focusout で受ける */

  $('backBtn').addEventListener('click', function () { showScreen('list'); });
  $('dtSave').addEventListener('click', saveDetail);
  $('dtCancel').addEventListener('click', async function () {
    if (!ST.detail) return;
    if (!(await window.SUDialog.confirm('入力を捨てて、読み込んだ内容に戻します。よろしいですか？'))) return;
    fillForm(ST.detail.base); onFormInput();
  });
  $('insShow').addEventListener('click', revealIns);
  $('insHide').addEventListener('click', hideIns);

  /* 添付書類（ダイアログ。Esc と「閉じる」で閉じ、開いたボタンへ戻る） */
  $('filesBtn').addEventListener('click', openFiles);
  $('fdClose').addEventListener('click', closeFiles);
  $('fdFile').addEventListener('change', function () { ST.dropFile = null; onFilePick(); });
  $('fdUpload').addEventListener('click', uploadPicked);
  /* ドロップ領域（押す＝「ファイルを選ぶ」と同じ／落とす＝同じ検査経路） */
  $('fileDrop').addEventListener('click', openFilePicker);
  $('fileDrop').addEventListener('dragenter', onDropOver);
  $('fileDrop').addEventListener('dragover', onDropOver);
  $('fileDrop').addEventListener('dragleave', onDropLeave);
  $('fileDrop').addEventListener('drop', onFileDrop);
  /* 送信中の Esc は無視する（閉じても通信は止まらず、結果を出す先が無くなる） */
  $('filesDlg').addEventListener('cancel', function (ev) {
    if (ST.filesBusy) ev.preventDefault();
  });
  $('filesDlg').addEventListener('close', function () {
    bindWinDrop(false);                /* 閉じたら window の受けを外す（ほかの画面に影響させない） */
    setDropHot(false);
    var b = fdOpener;
    fdOpener = null;
    if (b && typeof b.focus === 'function' && !b.disabled) b.focus();
  });
  ['f_legacyNo', 'f_name', 'f_kana', 'f_gender', 'f_birthDate', 'f_phone', 'f_address', 'f_emName',
    'f_emRel', 'f_emPhone', 'f_hireDate', 'f_retireDate', 'f_careStartDate', 'f_primarySite',
    'f_jobTitle', 'f_position', 'f_employmentType', 'f_workStyle', 'f_empIns', 'f_onLeave',
    'f_cwDate', 'f_note'].forEach(function (id) {
      $(id).addEventListener('input', onFormInput);
      $(id).addEventListener('change', onFormInput);
    });
  initAct();
  /* 所属事業所（チェック＝所属／数値＝兼務比率）。外した事業所の比率は空にして押せなくする */
  SITE_UI.forEach(function (s) {
    var chk = $(s.chk), ri = $(s.ratio);
    if (chk) chk.addEventListener('change', function () { syncSiteRatios(); onFormInput(); });
    if (ri) {
      ri.addEventListener('input', function () { syncSiteRatios(); onFormInput(); });
      ri.addEventListener('change', function () { syncSiteRatios(); onFormInput(); });
    }
  });
  /* 日付欄は離れた時に正規化してから検証する（validateDetail より先に登録する） */
  DATE_FIELD_IDS.forEach(function (id) {
    $(id).addEventListener('blur', function () {
      normalizeDateField(id);
      if (!ST.detail) return;
      onFormInput();
      validateDetail();
    });
  });
  ['f_name', 'f_hireDate', 'f_retireDate', 'f_birthDate', 'f_cwDate'].forEach(function (id) {
    $(id).addEventListener('blur', function () { if (ST.detail) validateDetail(); });
  });

  Array.prototype.forEach.call(document.querySelectorAll('input[name="stfmPeriod"]'), function (r) {
    r.addEventListener('change', function () {
      if (!r.checked) return;
      ST.dashPeriod = r.value; lsSet(UI_KEYS.dashPeriod, ST.dashPeriod); renderDash();
    });
  });
  $('yearPrev').addEventListener('click', function () { stepYear(-1); });
  $('yearNext').addEventListener('click', function () { stepYear(1); });
  $('dashFrom').addEventListener('change', function () {
    ST.dashFrom = DATE_RE.test($('dashFrom').value) ? $('dashFrom').value : '';
    lsSet(UI_KEYS.dashFrom, ST.dashFrom); renderDash();
  });
  $('dashTo').addEventListener('change', function () {
    ST.dashTo = DATE_RE.test($('dashTo').value) ? $('dashTo').value : '';
    lsSet(UI_KEYS.dashTo, ST.dashTo); renderDash();
  });
  $('dashAsOf').addEventListener('change', function () {
    ST.asOf = DATE_RE.test($('dashAsOf').value) ? $('dashAsOf').value : '';
    lsSet(UI_KEYS.asOf, ST.asOf);
    renderDash();
    if (ST.loaded) renderList();
  });

  $('csvFile').addEventListener('change', onCsvFile);
  $('impDryBtn').addEventListener('click', runDryRun);
  $('impRunBtn').addEventListener('click', runImport);
  $('expBtn').addEventListener('click', runExport);
  $('rstBtn').addEventListener('click', runRoster);
  $('rstWho').addEventListener('focus', fillRosterWho);
  kyokaInit();

  /* 選択肢の管理（ダイアログ。Esc と「閉じる」で閉じ、開いたボタンへ戻る） */
  $('enumBtn').addEventListener('click', openEnums);
  $('corpSave').addEventListener('click', saveCorp);
  $('corpReload').addEventListener('click', onCorpReload);
  $('corpSiteAdd').addEventListener('click', onCorpSiteAdd);
  $('histBox').addEventListener('toggle', onHistToggle);
  $('wizClose').addEventListener('click', closeWiz);
  $('edClose').addEventListener('click', closeEnums);
  $('edSave').addEventListener('click', saveEnums);
  ENUM_GROUPS.forEach(function (x) {
    $(x.add).addEventListener('click', function () { addEnumRow(x.g); });
  });
  /* 送信中の Esc は無視する（閉じても通信は止まらず、結果を出す先が無くなる） */
  $('enumDlg').addEventListener('cancel', function (ev) {
    if (ST.enumBusy) ev.preventDefault();
  });
  $('enumDlg').addEventListener('close', function () {
    var b = edOpener;
    edOpener = null;
    if (b && typeof b.focus === 'function' && !b.disabled) b.focus();
  });

  /* 委員会（構成図の編集と印刷。ダイアログの作法は添付書類・選択肢の管理と同じ） */
  $('cmtPrintBtn').addEventListener('click', printCmt);
  /* 出す列（2026-09-22.6）。残すのは表示の状態だけで、業務データは残さない */
  $('cmtReqChk').addEventListener('change', onCmtViewChange);
  $('cmtOrgChk').addEventListener('change', onCmtViewChange);
  $('cmtMoreBtn').addEventListener('click', toggleCmtMore);
  $('cmtTbl').addEventListener('keydown', onCmtTblKey);
  $('cmtAddBtn').addEventListener('click', openCmtAdd);
  cmtMeetInit();                   /* 会議と議事録（2026-12-25）*/
  /* 要件を確認できるページ（2026-09-22.5）。打つたびに「開く」「既定に戻す」「保存」を出し入れする */
  $('cmtUrl').addEventListener('input', syncCmtUrl);
  $('cmtUrlReset').addEventListener('click', onCmtUrlReset);
  $('cmtUrlSave').addEventListener('click', onCmtUrlSave);
  /* 当事業所が始めた月（2026-09-23.2）。打つたびに「保存」を出し入れする（url と同じ作法）*/
  $('cmtSiteStarted').addEventListener('input', syncCmtSiteStarted);
  $('cmtSiteStartedSave').addEventListener('click', onCmtSiteStartedSave);
  /* 通称（2026-11-06.2）。打つたびに「既定に戻す」「保存」を出し入れする（url と同じ作法）*/
  $('cmtAlias').addEventListener('input', syncCmtAlias);
  $('cmtAliasReset').addEventListener('click', onCmtAliasReset);
  $('cmtAliasSave').addEventListener('click', onCmtAliasSave);
  /* 必要書類と開催の条件（2026-11-06）。開閉だけ＝保存できない時も使える */
  $('cmtDocsBtn').addEventListener('click', toggleCmtDocs);
  $('cmtExtBtn').addEventListener('click', openCmtExt);
  $('cmtAddClose').addEventListener('click', closeCmtAdd);
  $('cmtAddDo').addEventListener('click', doCmtAdd);
  $('cmtExtClose').addEventListener('click', closeCmtExt);
  $('cmtExtDo').addEventListener('click', doCmtExt);
  $('cmtAddDlg').addEventListener('cancel', function (ev) { if (ST.cmtBusy) ev.preventDefault(); });
  $('cmtExtDlg').addEventListener('cancel', function (ev) { if (ST.cmtBusy) ev.preventDefault(); });
  $('cmtAddDlg').addEventListener('close', function () {
    var b = cmtAddOpener;
    cmtAddOpener = null;
    if (b && typeof b.focus === 'function' && !b.disabled) b.focus();
  });
  $('cmtExtDlg').addEventListener('close', function () {
    var b = cmtExtOpener;
    cmtExtOpener = null;
    if (b && typeof b.focus === 'function' && !b.disabled) b.focus();
  });
  /* 印刷が終わったら画面の見え方を必ず戻す（印刷だけのための印を残さない）。
     列の戻しは printCmt の done が持つ（こちらは印を落とすだけの保険） */
  window.addEventListener('afterprint', function () {
    document.body.classList.remove('cmt-print');
    document.body.classList.remove('cmt-p-tbl');
    document.body.classList.remove('cmt-p-org');
    document.body.classList.remove('cmt-p-docs');
  });

  $('saveCfgBtn').addEventListener('click', onSaveCfg);
  $('testBtn').addEventListener('click', onTest);
  $('cfgShowToken').addEventListener('change', function () {
    $('cfgToken').type = $('cfgShowToken').checked ? 'text' : 'password';
  });

  document.addEventListener('keydown', function (e) {
    if (!(e.metaKey || e.ctrlKey) || (e.key !== 's' && e.key !== 'S')) return;
    if (ST.screen === 'detail') { e.preventDefault(); saveDetail(); }
    else if (ST.screen === 'list' && ST.bulk) { e.preventDefault(); bulkSave(); }
  });
  /* 見出しの「← メニュー」で離れる時の確かめ（2026-11-12 反証レビュー）。iOS Safari は beforeunload の確かめを出さないため、
     押した時に beforeunload と同じ判定（hasUnsaved）で聞く。「はい」の時は直後の beforeunload で二重に聞かない */
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a.su-menu-back') : null;
    if (!a || !hasUnsaved()) return;
    if (!confirm('保存していない変更があります。メニューへ移ると消えます。移りますか？')) { e.preventDefault(); return; }
    smMenuLeaveOk_ = true; setTimeout(function () { smMenuLeaveOk_ = false; }, 3000);
  });
  /* 見出しの「使い方」で離れる時も、「← メニュー」と同じ判定（hasUnsaved）で確かめる（代表者の決定 2026-11-13） */
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a.su-help-link') : null;
    if (!a || !hasUnsaved()) return;
    if (!confirm('保存していない変更があります。使い方へ移ると消えます。移りますか？')) { e.preventDefault(); return; }
    smMenuLeaveOk_ = true; setTimeout(function () { smMenuLeaveOk_ = false; }, 3000);
  });
  window.addEventListener('beforeunload', function (e) {
    if (smMenuLeaveOk_) return;
    if (!hasUnsaved()) return;
    e.preventDefault();
    e.returnValue = '';
  });
}
function stepYear(n) {
  ST.dashYear = ST.dashYear + n;
  if (ST.dashYear < 2000) ST.dashYear = 2000;
  if (ST.dashYear > 2100) ST.dashYear = 2100;
  lsSet(UI_KEYS.dashYear, ST.dashYear);
  renderDash();
}
var smMenuLeaveOk_ = false;   // 「← メニュー」の確かめで「はい」を押した直後（2026-11-12）
function hasUnsaved() {
  if (dirtyCount().cells > 0) return true;
  return !!(ST.detail && ST.screen === 'detail' && detailDirty());
}

/* ログインの役割の確かめ（2026-10-29 代表者の決定・su-app-gate.js）。端末の用途の止めの後・職員の一覧や控えを読む前に確かめる。
   開けない時（現場のアカウント・ログインなし・確かめられない）は何も読まず、覆いの画面だけを出す。部品が読めない時も開かない */
function init() {
  if (applyDeviceGuard()) return;
  if (!window.SUAppGate) { appGateMissing_(); return; }
  window.SUAppGate.run('staff-master', { dirty: function () { return hasUnsaved() || !!(ST.detail && ST.detail.saving); } }).then(function (ok) { if (ok) bootStart_(); });
}
function appGateMissing_() {
  document.body.textContent = '';
  var p = document.createElement('p');
  p.textContent = 'ログインを確かめる部品を読み込めませんでした。ページを読み込み直してください。';
  document.body.appendChild(p);
}
/* 起動の1段ずつ（2026-12-14 本人指示「同じエラーが起きないよう改善せよ」）。
   直す前は、起動のどこか1段で例外が出ると、そこで起動が止まり、一覧を読みに行かないまま「すべて 0」の空の表が残った
   （職員が消えたように見えた）。1段が落ちても次の段へ進み、一覧の読み込みまで必ず届くようにする。
   落ちた段の名前は su-errors.js の記録（note）に残す（不具合の報告に場所が載る）。 */
/* 欄や選択肢を組み立てる段。ここが落ちた画面は欄が組み立て途中のことがあるので、書く送信を止める（apiPost）。
   読み込みや表示の段が落ちても欄は揃っているので、記録だけにして保存は止めない */
var BOOT_BUILD_STEPS = ['snapshotDefaultEnumCodes', 'fillSelect', 'buildQualChips', 'buildCmtPicker', 'fillFileKinds', 'fillSettings', 'buildCorpForm', 'bindEvents'];
function bootStep_(name, fn) {
  try { return fn(); } catch (e) { bootFail_(name, e, BOOT_BUILD_STEPS.indexOf(name) < 0); return undefined; }
}
function bootFail_(name, e, noteOnly) {
  if (!noteOnly) ST.bootFails = (ST.bootFails || 0) + 1;   /* noteOnly＝記録だけ（画面の組み立ては済んでいるので保存は止めない） */
  try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('職員マスタの起動', e, 'stfm:' + name); } catch (x) { /* 記録できなくても起動は続ける */ }
}
function start_() {
  if (!window.StaffCalc || typeof window.StaffCalc.today !== 'function') {
    $('calcBlock').classList.add('on');
    return;
  }
  bootStep_('restoreUi', restoreUi);
  bootStep_('snapshotDefaultEnumCodes', snapshotDefaultEnumCodes);      /* 既定コード（消せない）を、差し替えの前に控える */
  bootStep_('fillSelect', function () {
    fillSelect('f_gender', 'gender', '—');
    fillSelect('f_primarySite', 'primarySite', '—');
    fillSelect('f_employmentType', 'employmentType', '—');
    fillSelect('f_workStyle', 'workStyle', '—');
  });
  bootStep_('buildQualChips', buildQualChips);
  bootStep_('buildCmtPicker', buildCmtPicker);            /* 所属委員会の欄は委員会マスタから組み立てる */
  bootStep_('fillFileKinds', fillFileKinds);
  bootStep_('fillSettings', fillSettings);
  bootStep_('buildCorpForm', buildCorpForm);             /* 法人設定の欄（中身は calc.js の今の値＝既定。サーバーの値は loadCorp で当てる） */
  bootStep_('bindEvents', bindEvents);
  bootStep_('buildListHead', buildListHead);
  bootStep_('showScreen', function () {
    var p = showScreen(ST.screen);
    if (p && typeof p.then === 'function') p.then(null, function (e) { bootFail_('showScreen', e, true); });
  });
  bootStep_('bulkBar', function () { $('bulkBar').hidden = true; });
  /* 接続先・合言葉の無い端末は、ログインだけで新しい保存先を使えるかを先に1回だけ確かめてから読む（2026-11-08 代表者「端末ごとの設定を極限までなくす」）。
     使えない・分からない時は今までどおり（初回の案内と「接続先が未設定です」） */
  if (!cfgReady() && !ST.liveTried) {
    ST.liveTried = true;
    setState('listState', '', '読み込み中…', '職員データを取得しています。');
    probeLive().then(startLoads_, startLoads_);
  } else startLoads_();
}

/* 起動の読み込み。接続先が空のまま開いた端末（ログインだけでは使えない端末）は、設定タブに初回の案内を出す。開く画面は変えない
   （再読み込みで現在地を保つ・承認した計画の範囲。一覧の「接続先が設定されていません」の案内から設定タブへ進む） */
function startLoads_() {
  /* 段ごとに守る。ほかの段で例外が出ても、一覧は必ず読みに行く（2026-12-14） */
  bootStep_('startWizIfNew', startWizIfNew);
  bootStep_('renderWiz', renderWiz);
  bootStep_('updateFilesBtn', updateFilesBtn);
  bootStep_('updateEnumBtn', updateEnumBtn);
  bootStep_('refreshCaps', function () { var p = refreshCaps(); if (p && typeof p.then === 'function') p.then(null, function (e) { bootFail_('refreshCaps', e, true); }); });               /* サーバーが持っている機能を先に確かめる（書類ボタンの可否） */
  bootStep_('loadList', loadList);
  bootStep_('loadEnums', loadEnums);                 /* 選択肢はサーバーが正本。取れなければ既定値のまま動く */
  bootStep_('loadCorp', loadCorp);                  /* 法人設定（使う事業所・厨房の数え方）。取れなければ既定のまま＝今と同じ */
  bootStep_('loadCommittees', loadCommittees);            /* 委員会マスタと外部委員。取れなければ既定のマスタで動く */
  bootStep_('applyLocality', applyLocality);             /* 委員会の熊本市基準を施設情報の所在自治体と法人設定から決める（熊本市・未設定は今のまま） */
}

/* 開ける時だけ呼ぶ（init の確かめの後）。起動の外側で落ちた時も黙らず、一覧を読みに行く道を残す（2026-12-14）。
   入口（init）に読み込みの名前を書かない決まり（app_gate_test）があるので、ここに分ける */
function bootStart_() {
  try { start_(); } catch (e) {
    bootFail_('start', e);
    try { if (!ST.loaded && !ST.loading) loadList(); } catch (x) { bootFail_('loadList', x); }
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
