/* ats-calc.js — 採用管理（ats.html）の純関数（2026-10-26 新設・代表者承認の凍結仕様 v1）
 *
 * 画面（採用管理）と試験（check/unit/ats_calc_test.js）が使う。通信・端末への保存・画面の部品には触らない。
 *
 * 約束:
 *   1. 応募者の氏名・連絡先・本人希望などの文章は、ここでは計算に使うだけで、どこにも保存しない・送らない
 *   2. 日付の読み方は職員マスタの算出モジュール（staff-master-calc.js の StaffCalc.normDate）と同じ規則を使う
 *      （職員マスタへの登録の照合で、入職日・生年月日の読み方が食い違わないように）。読めない時は null
 *   3. 取り込みは推測で埋めない。読めない日付・知らない採用可否の語は空にして「入れられない理由」を返す
 *   4. 職員マスタへ送る項目は、職員マスタの GAS（staff-api.gs の STAFF_FIELDS）が受け付けるキーだけ。
 *      本人希望・条件・備考の文章は送らない
 *   5. 「登録できたか」の判定の分かれ方は入居申込・調整の masterWriteVerdict と同じ（staffVerdict）。待つのは8分
 *      （職員マスタの GAS の処理中の印 420秒＝7分より長く）
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-12';

  /* 職員マスタの算出モジュール（日付の正規化をそのまま使う）。node では同じフォルダから読む */
  var SC = null;
  function staffCalc() {
    if (SC) return SC;
    if (root && root.StaffCalc) { SC = root.StaffCalc; return SC; }
    try { if (typeof require === 'function') SC = require('./staff-master-calc.js'); } catch (e) { SC = null; }
    return SC;
  }

  /* ── 段階（選考ボードの6列と、終わりの3つ） ── */
  var STAGES = [
    { id: 'applied', no: 1, label: '応募受付' },
    { id: 'screening', no: 2, label: '書類選考' },
    { id: 'interview', no: 3, label: '面接' },
    { id: 'offer', no: 4, label: '内定' },
    { id: 'prep', no: 5, label: '入職準備' },
    { id: 'hired', no: 6, label: '入職完了' }
  ];
  var END_STAGES = [
    { id: 'rejected', label: '不採用' },
    { id: 'declined', label: '辞退' },
    { id: 'lost', label: '連絡途絶' }
  ];
  var OUTCOME_REASONS = ['条件不一致', '他社決定', '連絡途絶', '本人都合', '適性', '定員充足', 'その他'];
  var CHANNELS = ['電話', 'メール', 'SMS', 'LINE', '対面', 'その他'];
  /* 評価項目の既定（設定で管理者が変えられる。各5段階＋コメント） */
  var DEFAULT_EVAL_ITEMS = ['経験・技術', '人柄・話し方', '勤務の希望が合うか', '通勤', '長く続けられそうか', '総合'];
  var DEFAULT_SETTINGS = { evalItems: DEFAULT_EVAL_ITEMS.slice(), retainMonths: 6, lostDays: 90 };
  var FIRST_CONTACT_HOURS = 24;
  var SETTLE_MS = 8 * 60 * 1000;   // 職員マスタの GAS の処理中の印（420秒）より長く待つ（2026-10-26 反証レビュー）

  function stageOf(id) {
    var i;
    for (i = 0; i < STAGES.length; i++) if (STAGES[i].id === id) return STAGES[i];
    return null;
  }
  function endOf(id) {
    var i;
    for (i = 0; i < END_STAGES.length; i++) if (END_STAGES[i].id === id) return END_STAGES[i];
    return null;
  }
  function isEnd(id) { return !!endOf(id); }
  function isStage(id) { return !!(stageOf(id) || endOf(id)); }
  /* 段階の名前（「3. 面接」の形。終わりの3つは名前だけ） */
  function stageLabel(id) {
    var s = stageOf(id);
    if (s) return s.no + '. ' + s.label;
    var e = endOf(id);
    return e ? e.label : '';
  }
  function stageRank(id) { var s = stageOf(id); return s ? s.no : 0; }
  function nextStage(id) {
    var s = stageOf(id);
    if (!s || s.no >= STAGES.length) return null;
    return STAGES[s.no].id;
  }
  /* 段階を動かせるか。入職完了へは職員マスタへ登録済み（staff_id あり）の時だけ。終わりの3つへは理由の窓から */
  function canMove(from, to, hasStaffId) {
    if (!isStage(to)) return { ok: false, reason: 'unknown' };
    if (from === to) return { ok: false, reason: 'same' };
    if (to === 'hired' && !hasStaffId) return { ok: false, reason: 'not_registered' };
    if (from === 'hired') return { ok: false, reason: 'hired' };
    return { ok: true, reason: '' };
  }

  /* ── 文字・日付の下ごしらえ ── */
  function str(v) { return v == null ? '' : String(v); }
  function nfkc(s) { var t = str(s); return t.normalize ? t.normalize('NFKC') : t; }
  function trim(s) { return str(s).replace(/^[\s　]+|[\s　]+$/g, ''); }
  /* 名寄せ用の氏名（NFKC・空白と全角空白を全部除く） */
  function normName(s) { return nfkc(s).replace(/[\s　]+/g, ''); }
  function importKey(name, received) { return normName(name) + '|' + str(received); }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isLeap(y) { return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0; }
  function lastDay(y, m) { return m === 2 ? (isLeap(y) ? 29 : 28) : ([4, 6, 9, 11].indexOf(m) >= 0 ? 30 : 31); }
  function ymd(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(s));
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1 || d > lastDay(y, mo)) return null;
    return { y: y, m: mo, d: d };
  }
  function isDate(s) { return !!ymd(s); }
  function todayJST(now) {
    var d = new Date((typeof now === 'number' ? now : Date.now()) + 9 * 3600000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function addDays(s, n) {
    var o = ymd(s);
    if (!o) return '';
    var t = Date.UTC(o.y, o.m - 1, o.d) + n * 86400000, d = new Date(t);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function daysBetween(a, b) {
    var x = ymd(a), y = ymd(b);
    if (!x || !y) return null;
    return Math.round((Date.UTC(y.y, y.m - 1, y.d) - Date.UTC(x.y, x.m - 1, x.d)) / 86400000);
  }
  /* 月を足す（月末を超える日は月末に寄せる） */
  function addMonths(s, n) {
    var o = ymd(s);
    if (!o) return '';
    var k = o.y * 12 + (o.m - 1) + n, y = Math.floor(k / 12), m = k % 12 + 1;
    return y + '-' + pad2(m) + '-' + pad2(Math.min(o.d, lastDay(y, m)));
  }
  /* 保管期限（選考が終わった日＋月数） */
  function retainUntil(closedOn, months) {
    var n = Number(months);
    if (!isDate(closedOn) || !(n >= 1)) return '';
    return addMonths(closedOn, Math.floor(n));
  }

  /* 年のある日付 → 'YYYY-MM-DD'（全角・和暦・Excel の数字も読む）。年の無い日付・読めない値は null。
     ★職員マスタの StaffCalc.normDate と同じ規則（上限は2年先まで＝入職予定日・返答期限が来年でも読める） */
  function normDate(raw) {
    var c = staffCalc();
    if (!c || typeof c.normDate !== 'function') return null;
    var s = trim(raw);
    if (!s) return null;
    return c.normDate(s, { aheadYears: 2 }) || null;
  }
  /* 満年齢。2/29 生まれは平年 2/28 に加齢する（職員マスタの StaffCalc.age と同じ規則）。読めない・生まれる前は null */
  function ageOn(birth, asOf) {
    var b = ymd(birth), a = ymd(asOf);
    if (!b || !a || str(birth) > str(asOf)) return null;
    var n = a.y - b.y, bd = b.d;
    if (b.m === 2 && bd === 29 && !isLeap(a.y)) bd = 28;
    if (a.m < b.m || (a.m === b.m && a.d < bd)) n -= 1;
    return n;
  }
  /* 'YYYY-MM-DD' → '昭和55年4月3日'（職員マスタの StaffCalc.toWareki。古い版で無ければ ''） */
  function warekiOf(s) {
    var c = staffCalc();
    if (!isDate(s) || !c || typeof c.toWareki !== 'function') return '';
    return str(c.toWareki(s) || '');
  }
  /* 生年月日の欄の読み取り（2026-10-29 本人指示「和暦でも入れられ、入れたら年齢を自動表示（入力の正を取るため）」）。
     返り: {state, ymd, note}。state は 'empty'（空）／'ok'／'warn'（読めたが打ち間違いの疑い＝15歳未満・90歳以上。保存は止めない）／
     'bad'（読めない・今日より先。保存を止める）。ok・warn の note は「昭和55年4月3日・満46歳」 */
  var ERA_OF = { '明治': '明治', '大正': '大正', '昭和': '昭和', '平成': '平成', '令和': '令和', M: '明治', T: '大正', S: '昭和', H: '平成', R: '令和' };
  var BIRTH_BAD_MSG ='生年月日を読めません（例: 1990-04-01・平成2年4月1日・H2.4.1）';
  function birthInfo(raw, today) {
    if (trim(nfkc(raw)) === '') return { state: 'empty', ymd: '', note: '' };
    var v = normDate(raw), t = isDate(today) ? today : todayJST();
    if (!v) return { state: 'bad', ymd: '', note: BIRTH_BAD_MSG };
    if (v > t) return { state: 'bad', ymd: v, note: '生年月日が今日より先の日付です' };
    var age = ageOn(v, t), wk = warekiOf(v);
    /* 和暦で打った時は、その元号の範囲の日か確かめる（「昭和99年」を令和6年として黙って通さない） */
    var em = /^(明治|大正|昭和|平成|令和|[MTSHR])/i.exec(trim(nfkc(raw)));
    if (em && wk) {
      var era = ERA_OF[em[1].length === 1 ? em[1].toUpperCase() : em[1]];
      if (era && wk.indexOf(era) !== 0) return { state: 'bad', ymd: '', note: '元号と年が合いません（' + era + 'の範囲を超えています）' };
    }
    var note = (wk ? wk + '・' : '') + '満' + age + '歳';
    if (age < 15) return { state: 'warn', ymd: v, note: note + '（15歳未満です。生年月日を確かめてください）' };
    if (age >= 90) return { state: 'warn', ymd: v, note: note + '（90歳以上です。生年月日を確かめてください）' };
    return { state: 'ok', ymd: v, note: note };
  }
  /* 年の無い日付（'1/31' '1月31日'）を基準日から補う。年のある日付はそのまま読む。読めなければ null。
     dir が 'past' でない時（就業開始日・返答期限など受付日より後の日付）: 月が基準日の月より前なら翌年。
     dir が 'past' の時（受付日を今日から補う）: 基準日より後の日付になるなら前の年（受付日は先の日付にならない） */
  var RE_MD = /^(\d{1,2})[\/\-.月](\d{1,2})日?$/;
  function completeYear(text, baseDate, dir) {
    var s = nfkc(text).replace(/[\s　]+/g, '').replace(/[（(][日月火水木金土祝・]+[)）]$/, '');
    if (!s) return null;
    var full = normDate(s);
    if (full) return full;
    var m = RE_MD.exec(s), b = ymd(baseDate);
    if (!m || !b) return null;
    var mo = +m[1], d = +m[2], y;
    if (dir === 'past') y = (mo > b.m || (mo === b.m && d > b.d)) ? b.y - 1 : b.y;
    else y = mo < b.m ? b.y + 1 : b.y;
    if (mo < 1 || mo > 12 || d < 1 || d > lastDay(y, mo)) return null;
    return y + '-' + pad2(mo) + '-' + pad2(d);
  }
  /* 「1/31見学のみ」→ {date:'YYYY-01-31', note:'見学のみ'}。日付が無ければ date:null で文章は note に残す。
     日付が2つ以上ある時は決めずに date:null・issue を返す（推測で選ばない）。
     dir は completeYear と同じ（'past' なら年の無い日付を基準日から前へ補う）。yearless は年の無い日付から補った印 */
  var RE_DATE_ANY = /(\d{4}[\/\-.年]\d{1,2}[\/\-.月]\d{1,2}日?|(?:令和|平成|昭和|[RHS])\d{1,2}[\/\-.年]\d{1,2}[\/\-.月]\d{1,2}日?|\d{1,2}[\/月]\d{1,2}日?)/g;
  function splitDateNote(text, baseDate, dir) {
    var s = trim(nfkc(text));
    if (!s) return { date: null, note: '', issue: '' };
    var hits = s.match(RE_DATE_ANY) || [];
    if (!hits.length) return { date: null, note: s, issue: '' };
    if (hits.length > 1) return { date: null, note: s, issue: '日付が2つ以上あります' };
    var d = completeYear(hits[0], baseDate, dir);
    if (!d) return { date: null, note: s, issue: '日付を読めません' };
    var note = trim(s.replace(hits[0], '').replace(/^[\s　]*[（(][日月火水木金土祝]+[)）]/, '').replace(/^[\s　、,・:：]+/, ''));
    return { date: d, note: note, issue: '', yearless: !completeYear(hits[0], '') };
  }
  /* 連絡先の欄 → {phones:[{num,label}], email, issues}。改行・空白で区切り、「↓」より前は旧番号。@ を含むものはメール */
  function parseContacts(text) {
    var s = nfkc(text).replace(/[‐-―−ー－]/g, '-');
    var out = { phones: [], email: '', issues: [] };
    if (!trim(s)) return out;
    var parts = s.split('↓'), oldN = parts.length - 1;
    parts.forEach(function (part, pi) {
      part.split(/[\s　,、;／\/]+/).forEach(function (tok) {
        tok = trim(tok);
        if (!tok) return;
        if (tok.indexOf('@') >= 0) {
          if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(tok)) { if (!out.email) out.email = tok; else out.issues.push('メールが2つ以上あります'); }
          else out.issues.push('メールの形が違います');
          return;
        }
        var digits = tok.replace(/[^0-9]/g, '');
        if (/^[0-9()\-+]+$/.test(tok) && digits.length >= 10 && digits.length <= 11) {
          out.phones.push({ num: tok.replace(/[()]/g, ''), label: pi < oldN ? '旧' : '' });
        } else out.issues.push('電話番号の形が違います');
      });
    });
    return out;
  }

  /* 取り込みの採用可否 → 段階。「採用」＋就業開始日は「入職完了」にはできない（職員マスタへの登録が要る）ので入職準備にして印を残す。
     印を付けるのは採用可否が「採用」の行だけ（「内定」「合格」などは就業開始日があっても内定のまま・印なし） */
  var RE_HIRED = /^(採用|採用決定|内定|合格)$/;
  var RE_REJECT = /^(不採用|不合格|見送り|お見送り)$/;
  var RE_DECLINE = /^(本人断り|辞退|採用辞退|内定辞退|本人辞退)$/;
  var RE_LOST = /^(連絡途絶|連絡なし|音信不通)$/;
  /* 採用可否の語の揺れを読む（2026-10-27 本物の面接者ノートの試算から）。返りは 'hired'／'rejected'／'declined'／'lost'／'hold'／''（読めない）。
     先頭の括弧の前の語（head）と、含む語で決める。辞退・断り・離脱（「採用→…保留」も）は辞退を優先、
     次に不採用・否・不可・見送り は不採用、採用・内定・合格・可 は採用、連絡途絶の語は連絡途絶、保留は保留 */
  function resultHead(res) { return trim(nfkc(res)).replace(/[\s　]+/g, '').split(/[(（]/)[0]; }
  function classifyResult(res) {
    var all = trim(nfkc(res)).replace(/[\s　]+/g, ''), head = resultHead(res);
    if (!all) return '';
    if (/辞退|断り|離脱/.test(all) || /採用.*保留/.test(all)) return 'declined';
    if (/不採用|不合格|見送り|否|不可/.test(all)) return 'rejected';
    if (/採用|内定|合格/.test(head) || head === '可') return 'hired';
    if (/連絡途絶|連絡なし|音信不通|途絶/.test(all)) return 'lost';
    if (/保留/.test(all)) return 'hold';
    return '';
  }
  /* past が true の行（受付日が今日より連絡途絶の日数以上前・受付日の無い行）は、終わった選考として決める（2026-10-27 本人指示）:
       採用可否が採用（採用決定・内定・合格・可を含む）、または空欄で就業開始日がある → 入職完了（取り込み元で入職済みの印 legacy:true）
       辞退の語 → 辞退／不採用の語 → 不採用／空欄（就業開始日なし）・保留 → 連絡途絶／知らない語 → 入れない
     新しい行: 採用（「採用」「可」だけの時に就業開始日があれば入職準備＋印）→ 内定、保留 → 面接、ほかは同じ */
  function deriveStage(row, today, lostDays, past) {
    var r = row || {}, res = trim(nfkc(r.result)).replace(/[\s　]+/g, '');
    var days = Number(lostDays) >= 1 ? Math.floor(Number(lostDays)) : DEFAULT_SETTINGS.lostDays;
    var cls = classifyResult(res), head = resultHead(res);
    var unknown = { stage: null, note: '', issue: '採用可否の「' + res.slice(0, 20) + '」を読めません', legacy: false };
    if (past === true) {
      if (!res) return r.startOn ? { stage: 'hired', note: '', issue: '', legacy: true } : { stage: 'lost', note: '', issue: '', legacy: false };
      if (cls === 'hired') return { stage: 'hired', note: '', issue: '', legacy: true };
      if (cls === 'rejected' || cls === 'declined' || cls === 'lost') return { stage: cls, note: '', issue: '', legacy: false };
      if (cls === 'hold') return { stage: 'lost', note: '', issue: '', legacy: false };
      return unknown;
    }
    if (res) {
      if (cls === 'hired') {
        if (r.startOn && (head === '採用' || head === '可')) return { stage: 'prep', note: '入職済みの印（取り込み元の就業開始日 ' + r.startOn + '）', issue: '' };
        return { stage: 'offer', note: '', issue: '' };
      }
      if (cls === 'rejected' || cls === 'declined' || cls === 'lost') return { stage: cls, note: '', issue: '' };
      if (cls === 'hold') return { stage: 'interview', note: '', issue: '' };
      return { stage: null, note: '', issue: unknown.issue };
    }
    var age = r.received ? daysBetween(r.received, today) : null;
    if (age != null && age > days) return { stage: 'lost', note: '', issue: '' };
    if (r.interviewOn) return { stage: 'interview', note: '', issue: '' };
    return { stage: 'applied', note: '', issue: '' };
  }

  /* ── CSV ── */
  /* RFC 4180 の形（"" の中の改行・カンマ・"" を読む）。先頭の BOM は落とす */
  function parseCsv(text) {
    var s = str(text).replace(/^﻿/, ''), rows = [], row = [], f = '', q = false, i, c;
    for (i = 0; i < s.length; i++) {
      c = s[i];
      if (q) {
        if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; }
        else f += c;
        continue;
      }
      if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && s[i + 1] === '\n') i++;
        row.push(f); rows.push(row); row = []; f = '';
      } else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return trim(x) !== ''; }); });
  }
  /* 見出しの呼び方（取り込み元の表の揺れ）。左が採用管理の項目 */
  var HEADERS = {
    no: ['No', 'NO', 'no', '番号', '通し番号'],
    received: ['受付日', '応募日', '受付', '応募受付日'],
    sources: ['経路', '応募経路', '媒体', '求人媒体'],
    name: ['氏名', '名前', '応募者', '応募者名'],
    kana: ['フリガナ', 'ふりがな', 'カナ', 'よみ'],
    gender: ['性別'],
    birth: ['生年月日', '誕生日'],
    jobs: ['職種', '希望職種', '応募職種'],
    quals: ['資格', '保有資格'],
    address: ['住所'],
    contacts: ['連絡先', '電話', '電話番号', 'TEL', '携帯'],
    email: ['メール', 'メールアドレス', 'mail', 'Email', 'E-mail'],
    wish: ['本人希望', '希望', '希望条件'],
    cond: ['条件', '勤務条件'],
    note: ['備考', 'メモ'],
    interview: ['面接日', '面接', '面接日時'],
    result: ['採用可否', '結果', '合否', '選考結果'],
    startOn: ['就業開始日', '入職日', '勤務開始日', '入職予定日'],
    replyDue: ['返答期限', '回答期限', '返答期限目安', '返答期限の目安'],
    age: ['年齢'],
    resultOn: ['可否連絡日', '結果連絡日', '合否連絡日']
  };
  function headKey(cell) {
    var h = nfkc(cell).replace(/[\s　]+/g, '').toLowerCase(), k, i;
    if (!h) return '';
    for (k in HEADERS) {
      if (!Object.prototype.hasOwnProperty.call(HEADERS, k)) continue;
      for (i = 0; i < HEADERS[k].length; i++) if (nfkc(HEADERS[k][i]).toLowerCase() === h) return k;
    }
    return '';
  }
  /* 見出しの行を探す（先頭10行のうち、氏名を含めて知っている見出しが3つ以上ある最初の行）。
     返り {index, map:{項目: 列番号}, unknown:[知らない見出し]} ／見つからなければ null */
  function detectHeader(rows) {
    var list = Array.isArray(rows) ? rows : [], i, j;
    for (i = 0; i < Math.min(10, list.length); i++) {
      var r = list[i] || [], map = {}, unknown = [], n = 0;
      for (j = 0; j < r.length; j++) {
        var k = headKey(r[j]);
        if (k && !(k in map)) { map[k] = j; n++; }
        else if (trim(r[j])) unknown.push(trim(r[j]));
      }
      if ('name' in map && n >= 3) return { index: i, map: map, unknown: unknown };
    }
    return null;
  }
  function splitList(s) {
    return trim(nfkc(s)).split(/[\s　]*[、,・\/／\n][\s　]*/).map(trim).filter(Boolean);
  }
  /* ── 応募の経路の名寄せ（2026-10-27 本人指示） ──
     経路は決まった名前にそろえる。大小文字・全角半角・空白・記号の揺れは吸収する。表に無い語は「その他」にし、元の書き方を返す。
     媒体の名前を先に当て、当たらない時に「紹介」「様」を含むかを見る（「ハローワーク紹介」はハローワーク） */
  var SOURCE_NAMES = ['Indeed', 'ジョブメドレー', 'ハローワーク', '求人ボックス', 'タイミー', 'ホームページ', '紹介', '求人誌', 'マイベストジョブ',
    '求人案内', 'タウンワーク', 'マッハバイト', 'みんジョブ', 'コメディカル.com', '介護ジョブ', '介護求人ネット', '介護求人ナビ', 'あつまるHD', '介護あるある', 'すぱいす',
    '直接応募', '派遣・紹介会社', 'その他'];
  /* 媒体の名前（打ち間違い・大小文字・全角半角を吸収）。照合は括弧の注記を外した形で行う */
  var SOURCE_RULES = [
    ['Indeed', /indee[dl]|インディード/],
    ['ジョブメドレー', /jobmedley|ジョブメ[ドソト]レー|メドレー/],
    ['ハローワーク', /ハローワーク|ハロワ|hellowork|職業安定所|職安/],
    ['求人ボックス', /求人ボックス|求人box|kyujinbox/],
    ['タイミー', /タイミー|timee/],
    ['マイベストジョブ', /マイベストジョブ|mybestjob/],
    ['タウンワーク', /タウンワーク|townwork/],
    ['マッハバイト', /マッハバイト/],
    ['みんジョブ', /みんジョブ|みんなのジョブ/],
    ['コメディカル.com', /コメディカル/],
    ['介護求人ネット', /介護求人ネット/],
    /* 「（地名）介護求人ナビ」は地名を名前に含むため、決まった名前を「介護求人ナビ」にする（公開リポジトリに地名を書かない） */
    ['介護求人ナビ', /介護求人ナビ/],
    ['介護ジョブ', /介護ジョブ/],
    ['あつまるHD', /あつまる/],
    ['介護あるある', /介護あるある/],
    ['すぱいす', /すぱいす|スパイス/],
    ['ホームページ', /ホームページ|^(自社|当社)?hp$|^(自社|当社)?(web|ウェブ)(サイト)?$|website/],
    ['求人案内', /求人案内|求人案件/],
    ['求人誌', /求人誌|求人情報誌|情報誌|フリーペーパー/],
    ['派遣・紹介会社', /派遣|担当|紹介会社|人材|セントメディア|日研|ミラクス/]
  ];
  /* 照合用の形（NFKC・小文字・空白と「-_.・」を除く） */
  function sourceKey(s) { return nfkc(s).toLowerCase().replace(/[\s　\-_.・･]+/g, ''); }
  /* 1語 → 決まった名前。順に: 媒体の名前 → 派遣・紹介会社 → 紹介（知人・元職員・ケアマネ・様・さん・教会・紹介）→
     直接応募（経由なし・直接・直電）→「ネット」だけはその他 → 漢字1〜4字だけの語（人の名字とみなす）は紹介 → 表に無い語はその他 */
  function canonSource(token) {
    var k = sourceKey(token), i;
    if (!k) return '';
    var core = k.replace(/[(（][^)）]*[)）]/g, '').replace(/^[→⇒]+/, '');
    for (i = 0; i < SOURCE_RULES.length; i++) if (core && SOURCE_RULES[i][1].test(core)) return SOURCE_RULES[i][0];
    if (core && /知人|元職員|ケアマネ|様|さん|教会|紹介/.test(core)) return '紹介';
    if (/経由なし|直接|直電/.test(k)) return '直接応募';
    if (core === 'ネット') return 'その他';
    if (/^[一-鿿々]{1,4}$/.test(core)) return '紹介';
    return 'その他';
  }
  /* 経路の欄 → {list:[決まった名前（重なりなし）], others:[その他にした元の書き方]}。「＆」「&」「・」「、」「,」「/」「+」改行で分ける */
  function canonSources(text) {
    var out = { list: [], others: [] };
    nfkc(text).split(/[&、,，・･\/／+＋\r\n]+/).forEach(function (raw) {
      var tok = trim(raw);
      if (!tok) return;
      var c = canonSource(tok);
      if (!c) return;
      if (out.list.indexOf(c) < 0) out.list.push(c);
      if (c === 'その他' && sourceKey(tok) !== 'その他' && out.others.indexOf(tok) < 0) out.others.push(tok);
    });
    return out;
  }

  /* 取り込み元で入職した方を職員マスタの一覧（退職した方も含む）から探す。
     正規化した氏名が同じで、入職日が就業開始日の前後30日以内の職員がちょうど1人の時だけ見つかったとする。
     返り {state:'found', id} ／ 'none'（いない・2人以上・就業開始日なし）／ 'nolist'（一覧を読めていない） */
  var LEGACY_MATCH_DAYS = 30;
  function legacyStaffMatch(list, name, startOn) {
    if (!Array.isArray(list)) return { state: 'nolist', id: '' };
    var n = normName(name);
    if (!n || !isDate(startOn)) return { state: 'none', id: '' };
    var hits = list.filter(function (r) {
      if (!r || normName(r.name) !== n || !isDate(r.hireDate)) return false;
      var d = daysBetween(startOn, r.hireDate);
      return d != null && Math.abs(d) <= LEGACY_MATCH_DAYS;
    });
    return hits.length === 1 && trim(hits[0].id) ? { state: 'found', id: trim(hits[0].id).slice(0, 40) } : { state: 'none', id: '' };
  }

  var TEXT_MAX = 20000;   // 本人希望・条件・備考（note_text）の上限（データベース 0030）
  var GENDER = { '男': 'M', '男性': 'M', 'M': 'M', 'm': 'M', '女': 'F', '女性': 'F', 'F': 'F', 'f': 'F' };

  /* 行の指紋（行の全部のセルを NFKC・前後の空白を除いてタブでつなぎ、FNV-1a 32bit を2回＝16進12桁）。決まった計算で、同じ行なら同じ値 */
  function rowHash(cells) {
    var t = (Array.isArray(cells) ? cells : []).map(function (x) { return trim(nfkc(x)); }).join('\t');
    function fnv(seed) {
      var h = seed >>> 0, i;
      for (i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
      return h >>> 0;
    }
    var a = fnv(2166136261), b = fnv(a ^ 0x9e3779b9);
    return ('00000000' + a.toString(16)).slice(-8) + ('0000' + (b >>> 16).toString(16)).slice(-4);
  }
  /* 取り込みの1行 → {row（ats_import に渡す1行）, issues:[入れない理由], warns:[元の書き方を備考に残した項目], staff:{state,id}, others:[その他にした経路]}。
     issues があれば入れない。面接者ノートの全部の列を、項目か備考（note_text）の見出しつきの行に残す（2026-10-27 本人指示）。
     ・受付日が空・読めない時は 面接日 → 可否連絡日 → 就業開始日 の順で最初に読める日付を使い、元の書き方を備考に残す。
       どれも読めなければ受付日は空のまま入れ、取り込みの鍵は「正規化氏名|no:元のNo」
     ・今日より連絡途絶の日数以上前の行（受付日の無い行を含む）は、終わった選考として段階を決める（deriveStage の past）
     ・性別・連絡先・生年月日・就業開始日・返答期限・面接日を読めない時は、入れずに止めず、元の書き方を備考に残す */
  function normApplicant(headerMap, cells, today, settings, staffList) {
    var map = headerMap || {}, c = cells || [], issues = [], warns = [], notes = [];
    var st = settings || DEFAULT_SETTINGS;
    var days = Number(st.lostDays) >= 1 ? Math.floor(Number(st.lostDays)) : DEFAULT_SETTINGS.lostDays;
    function cell(k) { return (k in map) ? trim(c[map[k]]) : ''; }
    function keep(label, text) { notes.push(label + ': ' + text); }
    function warn(label, text) { warns.push(label); keep(label + '（元の書き方）', text); }
    var name = trim(nfkc(cell('name')).replace(/[\s　]+/g, ' '));
    if (!name) issues.push('氏名がありません');
    else if (name.length > 80) issues.push('氏名が80字を超えています');
    /* データベースの表の上限（0026・0030）は試算で確かめる（1行の違反で全部が断られないように）。
       資格・住所・メールは超えたら備考へ全文、No は備考へ、採用可否の語は80字に切って全文を備考へ */
    if (cell('kana').length > 80) issues.push('カナが長すぎます');
    var noText = cell('no'), legacyNo = noText.length <= 40 ? noText : '';
    if (noText && !legacyNo) keep('No（元の書き方）', noText);
    /* 日付の欄（受付日を補う時は年の無い日付を今日から前へ補う） */
    var recText = cell('received'), ivText = cell('interview'), roText = cell('resultOn'), stText = cell('startOn');
    function readPast(t) { return t ? (normDate(t) || completeYear(t, today, 'past')) : null; }
    /* 年があるか（基準日なしで読めれば年がある） */
    function hasYear(t) { return !!completeYear(t, ''); }
    var received = readPast(recText), recFrom = '', recYearless = false;
    if (!received) {
      /* 代わりに使う日付は、年が無ければ今日から前へ補う（先の日付にしない・2026-10-27 反証レビュー） */
      var ivPast = ivText ? splitDateNote(ivText, today, 'past') : null;
      var cands = [['面接日', ivPast && ivPast.date, !!(ivPast && ivPast.yearless)], ['可否連絡日', readPast(roText), !!roText && !hasYear(roText)], ['就業開始日', readPast(stText), !!stText && !hasYear(stText)]];
      for (var ci = 0; ci < cands.length; ci++) if (cands[ci][1]) { received = cands[ci][1]; recFrom = cands[ci][0]; recYearless = cands[ci][2]; break; }
      keep('受付日（元の書き方）', (recText || '空欄') + (received ? '（' + recFrom + 'の日付を受付日にしました）' : '（読める日付がありません）'));
    }
    var base = received || today;
    var age = received ? daysBetween(received, today) : null;
    /* 年の無い日付から補った受付日の行は、補った年が取り込む日で変わるので過去の行として決める */
    var past = age == null || age >= days || recYearless;
    /* 経路 */
    var srcText = cell('sources'), src = canonSources(srcText);
    if (srcText) keep('求人媒体（元の書き方）', srcText);
    /* 性別・年齢・生年月日 */
    var g = trim(nfkc(cell('gender')));
    var gender = g ? (GENDER[g] || '') : '';
    if (g && !gender) warn('性別', g);
    if (cell('age')) keep('年齢', cell('age'));
    var birthText = cell('birth'), birth = birthText ? normDate(birthText) : null;
    if (birthText && !birth) warn('生年月日', birthText);
    /* 資格・住所（上限を超えたら備考へ全文） */
    var quals = cell('quals'), address = cell('address');
    if (quals.length > 1000) { warn('資格', quals); quals = ''; }
    if (address.length > 200) { warn('住所', address); address = ''; }
    /* 連絡先 */
    var ctText = cell('contacts'), ct = parseContacts(ctText);
    var email = cell('email') ? trim(nfkc(cell('email'))) : ct.email;
    if (cell('email') && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { warn('メール', cell('email')); email = ''; }
    if (email.length > 200) { warn('メール', email); email = ''; }
    if (ct.issues.length) warn('連絡先', ctText);
    /* 面接日（見学だけの行は面接にしない） */
    var iv = splitDateNote(ivText, base, recYearless ? 'past' : undefined);
    if (ivText) keep('面接日', iv.date ? iv.date + (iv.note ? ' ' + iv.note : '') : ivText);
    if (iv.issue) warns.push('面接日');
    var visitOnly = !!iv.date && /見学/.test(iv.note) && !/面接/.test(iv.note);
    var interviewOn = iv.date && !visitOnly ? iv.date : null;
    /* 返答期限目安・就業開始日 */
    var rdText = cell('replyDue'), replyDue = rdText ? completeYear(rdText, base) : null;
    if (rdText && !replyDue) warn('返答期限目安', rdText);
    var startOn = stText ? completeYear(stText, base) : null;
    if (stText && !startOn) warn('就業開始日', stText);
    /* 採用可否・可否連絡日 */
    var resText = cell('result');
    if (resText) keep('採用可否（元の書き方）', resText);
    if (roText) keep('可否連絡日', roText);
    var ds = deriveStage({ result: resText, startOn: startOn, received: received, interviewOn: iv.date }, today, days, past);
    if (ds.issue) issues.push(ds.issue);
    if (ds.note) notes.push(ds.note);
    /* 本人希望・条件・備考は切らずに全文（2万字まで） */
    var wish = cell('wish'), cond = cell('cond');
    if (cell('note')) notes.push(cell('note'));
    var noteText = notes.join('\n');
    if (wish.length > TEXT_MAX) issues.push('本人希望が2万字を超えています');
    if (cond.length > TEXT_MAX) issues.push('条件が2万字を超えています');
    if (noteText.length > TEXT_MAX) issues.push('備考が2万字を超えています');
    var stage = ds.stage;
    /* 終わった日は取り込み元の終わった日（可否連絡日 → 面接日 → 受付日の順で読める日付・どれも無ければ取り込んだ日）。
       取り込んだ記録は保管期限の対象外（データベースが retain_until を空にする・代表者の決定 2026-10-27） */
    var closed = null;   // データベース（0030）が使うのは不採用・辞退・連絡途絶の行だけ。入職完了の行には送らない
    if (stage && isEnd(stage)) closed = (roText ? completeYear(roText, base) : null) || iv.date || received || today;
    var key = '';
    /* 年の無い日付から補った受付日の行は、取り込む日で鍵が変わらないよう元の No で鍵を作る */
    if (name && received && !recYearless) key = importKey(name, received);
    else if (name && legacyNo) key = normName(name) + '|no:' + legacyNo;
    /* 日付も No も無い行（年の無い日付から補って No も無い行を含む）は、行の全部のセルの指紋で鍵を作る（同じ行なら同じ鍵・2026-10-27） */
    else if (name) key = normName(name) + '|h:' + rowHash(c);
    var row = {
      legacy_no: legacyNo || null,
      received_on: received,
      sources: src.list,
      name: name,
      kana: cell('kana') || null,
      gender: gender,
      birth_date: birth,
      jobs: splitList(cell('jobs')),
      quals_text: quals || null,
      address: address || null,
      phones: ct.phones,
      email: email || null,
      wish_text: wish || null,
      cond_text: cond || null,
      note_text: noteText || null,
      reply_due: replyDue,
      stage: stage,
      closed_on: closed,
      outcome_reason: stage === 'lost' ? '連絡途絶' : null,
      start_on: startOn,
      import_key: key
    };
    /* 取り込み元で入職済みの方（データベース 0030 の項目）。職員マスタで1人だけ見つかれば職員IDを付ける */
    var staff = { state: '', id: '' };
    /* legacy_hired は毎行送る（0030 は項目の無い送信を古い画面として断る） */
    row.legacy_hired = !!ds.legacy;
    /* 採用可否の元の語は、どの段階の行でも legacy_result（80字）と備考（全文）に残す */
    if (resText) row.legacy_result = trim(nfkc(resText)).slice(0, 80);
    if (ds.legacy) {
      staff = legacyStaffMatch(staffList, name, startOn);
      if (staff.state === 'found') row.staff_id = staff.id;
    }
    if (interviewOn) {
      row.interview_on = interviewOn;
      if (iv.note) row.interview_note = iv.note.slice(0, 200);
    }
    return { row: row, issues: issues, warns: warns, staff: staff, others: src.others, past: past };
  }
  /* CSV の全体 → 試算一覧。have は取り込み済みの import_key の一覧（重複は外す）。1回300行まで。
     staffList は職員マスタの一覧（読めなかった時は null＝職員IDを付けず、取り込み元で入職済みの印だけ）。
     summary: 入れられる行の段階ごと・職員マスタで見つかった／見つからなかった採用・面接日のある行・経路ごとの件数、
              入れられない行の理由ごとの件数、その他にした経路の元の書き方（全部の行から・件数つき） */
  var IMPORT_MAX = 300;
  function planImport(text, today, settings, have, staffList) {
    var rows = parseCsv(text), hd = detectHeader(rows);
    if (!hd) return { ok: false, error: '見出しの行（氏名・受付日など）が見つかりません', items: [] };
    var seen = {}, known = {}, items = [];
    var sum = { stages: {}, staffFound: 0, staffMissing: 0, staffList: Array.isArray(staffList), interviewOn: 0, reasons: {}, sources: {}, others: [], warned: 0 };
    var otherN = {};
    (have || []).forEach(function (k) { known[k] = 1; });
    rows.slice(hd.index + 1).forEach(function (cells, i) {
      var r = normApplicant(hd.map, cells, today, settings, staffList), why = r.issues.slice();
      var k = r.row.import_key;
      if (k && known[k]) why.push('取り込み済みです');
      else if (k && seen[k]) why.push(/\|h:/.test(k) ? '同じ内容の行が上にあります' : /\|no:/.test(k) ? '同じ氏名・No の行が上にあります' : '同じ氏名・受付日の行が上にあります');
      if (k) seen[k] = 1;
      r.others.forEach(function (o) { otherN[o] = (otherN[o] || 0) + 1; });
      items.push({ line: hd.index + i + 2, row: r.row, issues: why, warns: r.warns, staff: r.staff, ok: !why.length });
    });
    /* 同じ職員IDが取り込みの中で2行以上に当たったら、どの行にも付けない（取り込み元で入職済みの印だけ・2026-10-27 反証レビュー） */
    var sidN = {};
    items.forEach(function (x) { if (x.ok && x.row.staff_id) sidN[x.row.staff_id] = (sidN[x.row.staff_id] || 0) + 1; });
    items.forEach(function (x) {
      if (x.ok && x.row.staff_id && sidN[x.row.staff_id] > 1) { delete x.row.staff_id; x.staff = { state: 'dup', id: '' }; }
    });
    items.forEach(function (x) {
      var r = { row: x.row, warns: x.warns };
      if (!x.ok) { x.issues.forEach(function (w) { var rk = /^採用可否の「/.test(w) ? '採用可否を読めません' : w; sum.reasons[rk] = (sum.reasons[rk] || 0) + 1; }); return; }
      sum.stages[r.row.stage] = (sum.stages[r.row.stage] || 0) + 1;
      if (r.row.legacy_hired) { if (r.row.staff_id) sum.staffFound++; else sum.staffMissing++; }
      if (r.row.interview_on) sum.interviewOn++;
      if (r.warns.length) sum.warned++;
      (r.row.sources.length ? r.row.sources : ['（経路なし）']).forEach(function (s) { sum.sources[s] = (sum.sources[s] || 0) + 1; });
    });
    sum.others = Object.keys(otherN).sort().map(function (o) { return { text: o, n: otherN[o] }; });
    var n = items.filter(function (x) { return x.ok; }).length;
    return { ok: true, items: items, count: n, tooMany: n > IMPORT_MAX, unknown: hd.unknown, summary: sum };
  }

  /* ── 職員マスタへの登録 ── */
  /* 必須（そろうまで登録のボタンを押せない）。職員マスタの GAS が必ず求めるのは氏名と入職日だけだが、
     採用管理から登録する時は、雇用形態・勤務形態・所属事業所・主所属まで決めてから送る */
  var REQUIRED = [
    { key: 'name', label: '氏名' },
    { key: 'employmentType', label: '雇用形態' },
    { key: 'workStyle', label: '勤務形態' },
    { key: 'sites', label: '所属事業所' },
    { key: 'primarySite', label: '主所属' },
    { key: 'hireDate', label: '入職日' }
  ];
  var WORK_STYLES = ['full_ded', 'full_con', 'part_ded', 'part_con'];
  var SITE_KEYS = [['facility', 'siteFacility'], ['visit', 'siteVisit'], ['day', 'siteDay']];
  /* 応募者の行（入職準備の prep を含む）→ {fields（職員マスタの bulkSave の creates[].fields）, issues:[{key,reason}], rows（確認の表）, missing:[項目名]} */
  function buildStaffCreate(applicant, enums) {
    var a = applicant || {}, p = (a.prep && typeof a.prep === 'object') ? a.prep : {};
    var en = enums || {}, issues = [], f = {}, rows = [];
    function codeOk(list, code) {
      if (!Array.isArray(list)) return true;   // 選択肢を読めていない時は、職員マスタ側の検査に任せる（ボタンは画面で止める）
      return list.some(function (x) { return x && x.code === code; });
    }
    function add(label, value, target) { rows.push({ label: label, value: value, target: target }); }
    var name = trim(a.name);
    if (name) { f.name = name; add('氏名', name, '氏名'); }
    var kana = trim(p.kana || a.kana);
    if (kana) { f.kana = kana; add('フリガナ', kana, 'フリガナ'); }
    var birth = p.birthDate || a.birth_date || '';
    if (birth) {
      if (isDate(birth)) { f.birthDate = birth; add('生年月日', birth, '生年月日'); }
      else issues.push({ key: 'birthDate', reason: '生年月日の形が違います' });
    }
    var g = p.gender || a.gender || '';
    if (g) {
      if (g === 'M' || g === 'F') { f.gender = g; add('性別', g === 'M' ? '男' : '女', '性別'); }
      else issues.push({ key: 'gender', reason: '性別の形が違います' });
    }
    var phone = trim(p.phone || ((a.phones || []).filter(function (x) { return x && x.label !== '旧'; })[0] || {}).num || '');
    if (phone) { f.phone = phone.slice(0, 40); add('電話（主番号）', f.phone, '連絡先'); }
    var addr = trim(p.address || a.address);
    if (addr) { f.address = addr.slice(0, 200); add('住所', f.address, '住所'); }
    var em = p.emergency;
    if (em && typeof em === 'object' && (trim(em.name) || trim(em.phone))) {
      f.emergencyJson = [{ name: trim(em.name), relation: trim(em.relation), phone: trim(em.phone) }];
      add('緊急連絡先', [trim(em.name), trim(em.relation), trim(em.phone)].filter(Boolean).join('・'), '緊急連絡先');
    }
    if (p.employmentType) {
      if (codeOk(en.employmentType, p.employmentType)) { f.employmentType = p.employmentType; add('雇用形態', labelOf(en.employmentType, p.employmentType), '雇用区分'); }
      else issues.push({ key: 'employmentType', reason: '雇用形態が職員マスタの選択肢にありません' });
    }
    var job = trim(p.jobTitle || (a.jobs || [])[0] || '');
    if (job) { f.jobTitle = job.slice(0, 60); add('職種', f.jobTitle, '職種'); }
    var sites = (p.sites && typeof p.sites === 'object') ? p.sites : {}, on = [];
    SITE_KEYS.forEach(function (sk) { if (sites[sk[0]] === true) { f[sk[1]] = true; on.push(sk[0]); } });
    if (on.length) add('所属事業所', on.map(function (x) { return SITE_LABEL[x]; }).join('・'), SITE_KEYS.map(function (sk) { return SITE_LABEL[sk[0]]; }).join('・'));
    if (p.primarySite) {
      if (on.indexOf(p.primarySite) < 0) issues.push({ key: 'primarySite', reason: '主所属が所属事業所に入っていません' });
      else { f.primarySite = p.primarySite; add('主所属', SITE_LABEL[p.primarySite], '主たる事業所'); }
    }
    if (p.workStyle) {
      if (WORK_STYLES.indexOf(p.workStyle) >= 0) { f.workStyle = p.workStyle; add('勤務形態', WORK_LABEL[p.workStyle], '勤務形態'); }
      else issues.push({ key: 'workStyle', reason: '勤務形態の形が違います' });
    }
    var hire = p.hireDate || a.start_on || '';
    if (hire) {
      if (isDate(hire)) { f.hireDate = hire; add('入職日', hire, '入職日'); }
      else issues.push({ key: 'hireDate', reason: '入職日の形が違います' });
    }
    if (f.birthDate && f.hireDate && f.birthDate >= f.hireDate) issues.push({ key: 'hireDate', reason: '入職日が生年月日と同じか、それより前です' });
    var quals = Array.isArray(p.quals) ? p.quals : [];
    var qs = [];
    quals.forEach(function (q) {
      if (!q || !q.code) return;
      if (!codeOk(en.qualCodes, q.code)) { issues.push({ key: 'quals', reason: '資格が職員マスタの選択肢にありません' }); return; }
      if (q.acquiredOn && !isDate(q.acquiredOn)) { issues.push({ key: 'quals', reason: '資格の取得日の形が違います' }); return; }
      qs.push(q.acquiredOn ? { code: q.code, acquiredOn: q.acquiredOn } : { code: q.code });
    });
    if (qs.length) {
      f.qualsJson = qs.slice(0, 20);
      add('資格', qs.map(function (q) { return labelOf(en.qualCodes, q.code) + (q.acquiredOn ? '（' + q.acquiredOn + '）' : ''); }).join('・'), '資格');
    }
    var have = { name: !!f.name, employmentType: !!f.employmentType, workStyle: !!f.workStyle, sites: on.length > 0, primarySite: !!f.primarySite, hireDate: !!f.hireDate };
    var missing = REQUIRED.filter(function (r) { return !have[r.key]; }).map(function (r) { return r.label; });
    return { fields: f, issues: issues, rows: rows, missing: missing, ready: !missing.length && !issues.length };
  }
  var SITE_LABEL = { facility: '施設', visit: '訪問', day: '通所' };
  /* 事業所の区分の名前（施設情報の corpSettings.siteLabels・第6段 SM-02 の続き・代表者の決定 2026-11-14）。
     職員マスタと同じ確かめ（staff-master-calc.js の normSiteLabels・4つ全部を書いた時だけ・1つでも崩れていれば丸ごと今の名前）を使い、
     採用管理が使う3つ（施設・訪問・通所）の名前だけを差し替える。コード・職員マスタへ送る値（fields）・保存の形は変えない。
     SITE_LABEL は公開API が同じ実体を指しているので、中身だけを入れ替える。名前が変わった時だけ true */
  var SITE_LABEL_DEF = { facility: '施設', visit: '訪問', day: '通所' };
  var SITE_LABEL_KEY = '';
  function setSiteLabels(o) {
    var sc = staffCalc(), n = null;
    try { n = (sc && typeof sc.normSiteLabels === 'function') ? sc.normSiteLabels(o) : null; } catch (e) { n = null; }
    var src = n || SITE_LABEL_DEF, key = n ? JSON.stringify(SITE_KEYS.map(function (sk) { return src[sk[0]]; })) : '';
    if (key === SITE_LABEL_KEY) return false;
    SITE_LABEL_KEY = key;
    SITE_KEYS.forEach(function (sk) { SITE_LABEL[sk[0]] = src[sk[0]]; });
    return true;
  }
  var WORK_LABEL = { full_ded: '常勤・専従', full_con: '常勤・兼務', part_ded: '非常勤・専従', part_con: '非常勤・兼務' };
  function labelOf(list, code) {
    if (Array.isArray(list)) for (var i = 0; i < list.length; i++) if (list[i] && list[i].code === code) return str(list[i].label || code);
    return str(code);
  }
  /* 「あと2項目（雇用形態・入職日）」 */
  function missingText(missing) {
    var m = missing || [];
    return m.length ? 'あと' + m.length + '項目（' + m.join('・') + '）' : '';
  }
  /* 送る内容の指紋（staff_sent_key）。同じ中身なら同じ値 */
  function sentKey(fields) {
    var keys = Object.keys(fields || {}).sort(), s = JSON.stringify(keys.map(function (k) { return [k, fields[k]]; })), h = 5381, i;
    for (i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return keys.length + ':' + (h >>> 0).toString(36);
  }
  /* 職員マスタの一覧の1行が、送った方と同じか（職員マスタの sameStaff と同じ: 氏名＋入職日＋生年月日（あれば）） */
  function sameStaff(row, sent) {
    if (!row || !sent || !sent.name || normName(row.name) !== normName(sent.name)) return false;
    if (str(row.hireDate) !== str(sent.hireDate)) return false;
    return !sent.birthDate || str(row.birthDate) === str(sent.birthDate);
  }
  /* 退職日のある職員は照合から外す（辞めた方につながない） */
  function isActiveStaff(r) { return !!r && !trim(r.retireDate); }
  function staffMatches(list, sent) {
    return (Array.isArray(list) ? list : []).filter(function (r) { return isActiveStaff(r) && sameStaff(r, sent); });
  }
  /* 氏名だけ一致する在籍の職員（入職日・生年月日は違う）。新しく登録する前に確かめるため */
  function sameNameActive(list, name) {
    var n = normName(name);
    return n ? (Array.isArray(list) ? list : []).filter(function (r) { return isActiveStaff(r) && normName(r.name) === n; }) : [];
  }
  /* 'hit'＝登録済み／'wait'＝まだ言い切れない（送り直させない）／'absent'＝入っていないと言い切れる
     （入居申込・調整の masterWriteVerdict と同じ分かれ方） */
  function staffVerdict(hit, stamp, nowMs) {
    if (hit) return 'hit';
    var sent = Date.parse(stamp || '');
    if (!isFinite(sent)) return 'absent';
    if (sent - nowMs > SETTLE_MS) return 'absent';
    return (nowMs - sent < SETTLE_MS) ? 'wait' : 'absent';
  }
  function staffWaitMinutes(stamp, nowMs) {
    var sent = Date.parse(stamp || '');
    if (!isFinite(sent)) return 0;
    var left = SETTLE_MS - (nowMs - sent);
    return left > 0 ? Math.ceil(left / 60000) : 0;
  }
  /* 職員マスタの bulkSave の応答 → 'ok'（id を受け取った）／'ng'（断られた・何も書いていない）／'unsure'（書けたか分からない）。
     flush は FLUSH_FAIL_MSG（staff-api.gs の定数の写し・画面が渡す） */
  function staffResult(d, flushMsg) {
    if (!d || typeof d !== 'object') return { kind: 'unsure', id: '' };
    var created = Array.isArray(d.created) ? d.created : [];
    var id = created.length && created[0] && created[0].id ? str(created[0].id) : '';
    if (d.ok === true) return id ? { kind: 'ok', id: id } : { kind: 'unsure', id: '' };
    if (d.inProgress === true || d.partial === true || str(d.error) === str(flushMsg)) return { kind: 'unsure', id: id };
    return { kind: 'ng', id: '', error: str(d.error).slice(0, 200) };
  }

  /* ── 表示の判定 ── */
  /* 初動遅れ（応募受付・書類選考のうち、最初の連絡が無いまま受付から24時間を超えた）。返りは超えた時間（無ければ 0） */
  function firstContactLate(a, nowMs) {
    if (!a || a.first_contact_at || (a.stage !== 'applied' && a.stage !== 'screening')) return 0;
    var t = Date.parse(a.created_at || '');
    if (!isFinite(t) && isDate(a.received_on)) t = Date.parse(a.received_on + 'T00:00:00+09:00');
    if (!isFinite(t)) return 0;
    var h = Math.floor((nowMs - t) / 3600000);
    return h >= FIRST_CONTACT_HOURS ? h : 0;
  }
  /* 返答期限: 'past'（過ぎた）／'soon'（今日・明日）／'' */
  function replyDueState(due, today) {
    var n = daysBetween(today, due);
    if (n == null) return '';
    if (n < 0) return 'past';
    return n <= 1 ? 'soon' : '';
  }
  /* 評価の状態の文「2人中1人提出」 */
  function evalStatusText(submitted, total) {
    var s = Math.max(0, Number(submitted) || 0), t = Math.max(0, Number(total) || 0);
    return t ? t + '人中' + s + '人提出' : '面接官が決まっていません';
  }
  /* 評価の窓で他の面接官の評価を見られるか（自分が提出済みの時だけ） */
  function evalVisible(myEval) { return !!(myEval && myEval.status === 'submitted'); }
  /* 評価の入力の確かめ（各項目 1〜5・総合 1〜5）。提出の時だけ全部要る */
  function evalCheck(items, scores, overall, submit) {
    var miss = [];
    (items || []).forEach(function (k) { var v = scores ? Number(scores[k]) : NaN; if (!(v >= 1 && v <= 5)) miss.push(k); });
    var o = Number(overall);
    if (!(o >= 1 && o <= 5)) miss.push('総合の点');
    return { ok: !submit || !miss.length, missing: miss };
  }
  /* 評価項目の設定の確かめ（1〜12項目・1項目30字まで・重ならない） */
  function normEvalItems(list) {
    var out = [], seen = {};
    (Array.isArray(list) ? list : []).forEach(function (x) {
      var s = trim(nfkc(x)).replace(/[\r\n\t]/g, ' ');
      if (s && s.length <= 30 && !seen[s]) { seen[s] = 1; out.push(s); }
    });
    return out.slice(0, 12);
  }
  /* ── 項目ごとの短い所見（2026-12-06 本人指示） ── */
  var EVAL_NOTE_MAX = 100;
  /* 所見を整える: 今の項目だけ・改行とタブは空白に・前後の空白を除く・100字まで・空は入れない */
  function normEvalNotes(items, notes) {
    var out = {}, src = notes && typeof notes === 'object' && !Array.isArray(notes) ? notes : {};
    (items || []).forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(src, k) || typeof src[k] !== 'string') return;
      var v = trim(src[k].replace(/[\r\n\t]+/g, ' ')).slice(0, EVAL_NOTE_MAX);
      if (v) out[k] = v;
    });
    return out;
  }
  /* 聞いてはいけない事項（厚生労働省「公正な採用選考の基本」の、本人に責任の無い事項・本来自由であるべき事項）の手がかりの語。
     語の一致は完全ではないので、止めずに保存の前に確かめるだけ（2026-12-06 本人指示・語の並びは仮置き）。
     夜勤の可否・通勤の所見に書きやすい、子ども・育児・家族の介護・住まいも入れる */
  var EVAL_NG = [
    { label: '病歴・健康のこと', words: ['病歴', '持病', '既往', '病気', '通院', '入院歴', '服薬', '薬を飲', '手術', '障害', '障がい', '診断', '治療中', 'うつ病', '精神科', '心療内科'] },
    { label: '家族のこと', words: ['家族', '両親', '父親', '母親', '父が', '母が', '父の', '母の', '兄弟', '姉妹', '配偶者', 'ご主人', '主人が', '夫が', '夫の', '妻が', '妻の', '旦那', '奥さん', '子ども', '子供', 'こども', '息子', '娘', '親の介護', '介護している', '実家', '家庭の事情', '家庭環境'] },
    { label: '結婚・妊娠・出産・育児のこと', words: ['結婚', '既婚', '未婚', '独身', '離婚', '妊娠', '出産', '育児', '子育て', '産休', '保育園'] },
    { label: '本籍・出身地のこと', words: ['本籍', '出身地', '出生地', '生まれ', '国籍'] },
    { label: '住まい・資産のこと', words: ['持ち家', '持家', '借家', '賃貸', '住宅ローン', '資産', '財産', '借金'] },
    { label: '思想・信条のこと', words: ['宗教', '信仰', '支持政党', '政党', '思想', '労働組合', '組合活動', '尊敬する人', '愛読書', '購読', '人生観'] }
  ];
  /* 文の中の手がかりの語 → 当たった種類の名前（並びは EVAL_NG の順・重ねない） */
  function evalNgHits(text) {
    var t = nfkc(text).replace(/[\s　]+/g, '');
    if (!t) return [];
    var out = [];
    EVAL_NG.forEach(function (g) {
      if (g.words.some(function (w) { return t.indexOf(w) >= 0; })) out.push(g.label);
    });
    return out;
  }
  /* 評価の全部の欄（項目ごとの所見と全体のコメント）を確かめる → [{field: 項目名 か '全体のコメント', kinds: [...]}] */
  function evalNgCheck(items, notes, comment) {
    var out = [], n = notes || {};
    (items || []).forEach(function (k) { var h = evalNgHits(n[k]); if (h.length) out.push({ field: k, kinds: h }); });
    var c = evalNgHits(comment);
    if (c.length) out.push({ field: '全体のコメント', kinds: c });
    return out;
  }
  /* ── 同じ職種の応募者を項目ごとに比べる表（2026-12-06 本人指示） ──
     rows: ats_eval_compare の rows（提出済みだけ）。apps: 画面にいる応募者（その職種で絞った後）。items: 今の設定の項目。
     返り: { cols: [{id, name, stage, evals}], rows: [{item, old, cells: [{avg, n, notes:[{who, text}]}], best}], overall: 同じ形, none: 評価の無い方の数 }
       ・平均は小数1桁（四捨五入）。best はその行の最も高い平均（2人以上が比べられる時だけ・それ以外は null）
       ・今の設定に無い項目（設定を変える前の評価）は捨てずに old: true の行で後ろに出す
       ・列は apps の並び（評価が1件も無い方は列に出さず none に数える） */
  function round1(x) { return Math.round(x * 10) / 10; }
  function evalCompare(rows, apps, items) {
    var byApp = {};
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || !r.applicant_id) return;
      (byApp[r.applicant_id] = byApp[r.applicant_id] || []).push(r);
    });
    var cols = [], none = 0;
    (apps || []).forEach(function (a) {
      if (!a || !a.id) return;
      if (byApp[a.id] && byApp[a.id].length) cols.push({ id: a.id, name: str(a.name), stage: str(a.stage), evals: byApp[a.id].length });
      else none++;
    });
    var cur = [], seen = {}, old = [];
    (items || []).forEach(function (k) { if (!seen[k]) { seen[k] = 1; cur.push(k); } });
    var objOf = function (o) { return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; };
    cols.forEach(function (c) {
      byApp[c.id].forEach(function (r) {
        Object.keys(objOf(r.scores)).concat(Object.keys(objOf(r.notes))).forEach(function (k) { if (!seen[k]) { seen[k] = 1; old.push(k); } });
      });
    });
    function cellOf(list, pick, noteOf) {
      var sum = 0, n = 0, notes = [];
      list.forEach(function (r) {
        var v = Number(pick(r));
        if (v >= 1 && v <= 5 && Math.floor(v) === v) { sum += v; n++; }
        var t = noteOf ? noteOf(r) : '';
        if (typeof t === 'string' && trim(t)) notes.push({ who: str(r.interviewer), text: trim(t).slice(0, 200) });
      });
      return { avg: n ? round1(sum / n) : null, n: n, notes: notes };
    }
    function rowOf(item, isOld, pick, noteOf) {
      var cells = cols.map(function (c) { return cellOf(byApp[c.id], pick, noteOf); });
      var vals = cells.filter(function (x) { return x.avg != null; }).map(function (x) { return x.avg; });
      return { item: item, old: isOld, cells: cells, best: vals.length >= 2 ? Math.max.apply(null, vals) : null };
    }
    var byKey = function (k) {
      return [function (r) { return objOf(r.scores)[k]; }, function (r) { return objOf(r.notes)[k]; }];
    };
    var outRows = cur.map(function (k) { var f = byKey(k); return rowOf(k, false, f[0], f[1]); })
      .concat(old.map(function (k) { var f = byKey(k); return rowOf(k, true, f[0], f[1]); }));
    var overall = rowOf('総合の点', false, function (r) { return r.overall; }, null);
    return { cols: cols, rows: outRows, overall: overall, none: none };
  }
  /* 応募者の職種の一覧（重ならない・出てきた順・空と200字を超えるものは除く＝比べる口の上限と同じ） */
  function jobList(apps) {
    var out = [];
    (apps || []).forEach(function (a) {
      (a && Array.isArray(a.jobs) ? a.jobs : []).forEach(function (j) { var t = trim(j); if (t && t.length <= 200 && out.indexOf(t) < 0) out.push(t); });
    });
    return out;
  }
  function normSettings(o) {
    var s = o || {}, items = normEvalItems(s.eval_items || s.evalItems);
    var rm = Number(s.retain_months != null ? s.retain_months : s.retainMonths);
    var ld = Number(s.lost_days != null ? s.lost_days : s.lostDays);
    return {
      evalItems: items.length ? items : DEFAULT_EVAL_ITEMS.slice(),
      retainMonths: rm >= 1 && rm <= 60 ? Math.floor(rm) : DEFAULT_SETTINGS.retainMonths,
      lostDays: ld >= 7 && ld <= 365 ? Math.floor(ld) : DEFAULT_SETTINGS.lostDays,
      /* いつもの面接官（0035・2026-10-29）。面接を足す時に初めから入れておく。空なら入れない */
      defaultInterviewer: trim(nfkc(s.default_interviewer != null ? s.default_interviewer : s.defaultInterviewer)).slice(0, 80),
      /* 応募の知らせのメールの読み込み口（代表者の決定 2026-12-04）。決まった形の URL の時だけ持ち、違う形・無い時は空（ボタンを出さない） */
      mailUrl: normMailUrl(s.mail_url != null ? s.mail_url : s.mailUrl),
      /* 経路ごとの費用（2026-12-08 本人指示・列 cost_json）。無い・崩れていれば空 */
      costs: normCosts(s.cost_json != null ? s.cost_json : s.costs)
    };
  }
  /* 読み込み口の URL: 代表のアカウントの専用の GAS（https://script.google.com/macros/s/…/exec）の形だけ。前後の空白は除く。違えば '' */
  var MAIL_URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]{20,200}\/exec$/;
  function normMailUrl(v) {
    var s = typeof v === 'string' ? v.replace(/^\s+|\s+$/g, '') : '';
    return MAIL_URL_RE.test(s) ? s : '';
  }

  /* ── 履歴書の PDF から読んだ文字 → 基本情報の項目（2026-10-29 本人指示「履歴書から各項目へ自動転記」）──
     文字の入った PDF（求人サイトの履歴書・Word などから作った PDF）だけが対象。手書き・スキャンは文字が無いので何も拾わない。
     見出し（氏名・ふりがな・生年月日・住所・電話・メール・免許・資格）の右か次の行を拾う。拾った値は画面で確かめてから欄に入れる。
     返り: {name, kana, birth_date, address, phones[], email, quals_text, found[見出し]} */
  var RS_STOP = /^(ふりがな|フリガナ|氏名|氏 名|名前|生年月日|性別|男|女|男・女|印|現住所|住所|連絡先|電話|電話番号|携帯|TEL|Tel|FAX|メール|メールアドレス|E-mail|Email|e-mail|学歴|職歴|学歴・職歴|免許|資格|免許・資格|志望|本人希望|通勤|扶養|配偶者|年齢|満)$/;
  function parseResume(text) {
    var lines = nfkc(text).replace(/\r/g, '').split('\n').map(function (l) { return l.replace(/[\s　]+/g, ' ').trim(); }).filter(Boolean);
    var out = { name: '', kana: '', birth_date: '', address: '', phones: [], email: '', quals_text: '', found: [] };
    /* 見出しの右（同じ行）か、空なら次の行 */
    function after(re) {
      for (var i = 0; i < lines.length; i++) {
        var m = re.exec(lines[i]);
        if (!m) continue;
        var rest = lines[i].slice(m.index + m[0].length).replace(/^[\s:：]+/, '').trim();
        if (rest) return { v: rest, i: i };
        if (i + 1 < lines.length) return { v: lines[i + 1], i: i + 1 };
      }
      return null;
    }
    /* 見出しの語が来たら止める（同じ行に次の見出しが続く書き方） */
    function cut(v) {
      var toks = str(v).split(' '), keep = [];
      for (var i = 0; i < toks.length; i++) { if (RS_STOP.test(toks[i])) break; keep.push(toks[i]); }
      return keep.join(' ').trim();
    }
    var k = after(/(ふりがな|フリガナ)/);
    if (k) { var km = /^[ぁ-ゖァ-ヺー・ ]+/.exec(cut(k.v)); if (km && km[0].trim().length >= 2) { out.kana = km[0].trim(); out.found.push('フリガナ'); } }
    var n = after(/(^|\s)(氏 ?名|名前)(?![ぁ-ゖ])/);
    if (n) {
      var nv = cut(n.v).replace(/\s*(印|様|\(自署\))$/, '').trim();
      if (nv.length >= 2 && nv.length <= 20 && /[一-龥々〆ぁ-ゖァ-ヺ]/.test(nv) && !/[0-9@〒]/.test(nv)) { out.name = nv; out.found.push('氏名'); }
    }
    var b = after(/生年月日/);
    if (b) {
      var bv = b.v;
      if (!/\d/.test(bv) && b.i + 1 < lines.length) bv = lines[b.i + 1];
      bv = bv.split(/生|[(（]|満/)[0].trim();
      var bi = birthInfo(bv);
      if (bi.state === 'ok' || bi.state === 'warn') { out.birth_date = bi.ymd; out.found.push('生年月日'); }
    }
    if (!out.birth_date) {
      /* JIS の履歴書は「生年月日」の見出しが無く「昭和55年 4月 3日生」とだけ書く */
      var bg = /((明治|大正|昭和|平成|令和|[MTSHR])? ?(\d{1,4}|元) ?年 ?\d{1,2} ?月 ?\d{1,2} ?日) ?生/.exec(lines.join('\n'));
      var bb = bg ? birthInfo(bg[1]) : null;
      if (bb && (bb.state === 'ok' || bb.state === 'warn')) { out.birth_date = bb.ymd; out.found.push('生年月日'); }
    }
    var ad = after(/(現住所|^住所|\s住所)/);
    if (ad) {
      var av = ad.v.split(/\s(電話|TEL|Tel|携帯|メール|E-mail)/)[0].trim();
      if (/^〒?\s*\d{3}-?\d{4}$/.test(av) && ad.i + 1 < lines.length) av = av + ' ' + lines[ad.i + 1];
      av = av.trim();
      if (av.length >= 4 && av.length <= 200) { out.address = av; out.found.push('住所'); }
    }
    var all = lines.join('\n');
    var em = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/.exec(all);
    if (em) { out.email = em[0]; out.found.push('メール'); }
    var re = /0\d{1,4}[-‐−–ー]\d{1,4}[-‐−–ー]\d{3,4}|0[5789]0\d{8}|0\d{9}(?!\d)/g, pm, seen = {};
    while ((pm = re.exec(all)) && out.phones.length < 3) {
      var ph = pm[0].replace(/[‐−–ー]/g, '-');
      if (!seen[ph]) { seen[ph] = 1; out.phones.push(ph); }
    }
    if (out.phones.length) out.found.push('電話');
    for (var i = 0; i < lines.length; i++) {
      if (!/^(年 ?月 ?)?(免許・資格|免許|資格|保有資格)$/.test(lines[i])) continue;
      var qs = [];
      for (var j = i + 1; j < lines.length && qs.length < 8; j++) {
        if (/^(志望|本人希望|通勤|扶養|配偶者|特技|趣味|自己PR|学歴|職歴)/.test(lines[j])) break;
        if (/^(年 ?月|以上)$/.test(lines[j])) continue;
        qs.push(lines[j]);
      }
      if (qs.length) { out.quals_text = qs.join('・').slice(0, 1000); out.found.push('資格'); }
      break;
    }
    return out;
  }

  /* ── 応募者の書類（PDF・0035・2026-10-29 本人指示） ── */
  var FILE_MAX = 20971520;   // 1ファイル 20MB まで（データベースの置き場の上限と同じ）
  var FILE_PER_APPLICANT = 30;
  /* 置く前の確かめ。f は {name, type, size, head}（head はファイルの先頭5文字。読めなければ null）。置けるなら ''、置けない理由を返す */
  function pdfCheck(f) {
    if (!f || typeof f !== 'object') return 'ファイルを読めません';
    var size = Number(f.size);
    if (!(size >= 1)) return '空のファイルです';
    if (size > FILE_MAX) return '20MB を超えています';
    if (!/\.pdf$/i.test(trim(f.name)) && str(f.type) !== 'application/pdf') return 'PDF ではありません';
    if (f.head != null && str(f.head).slice(0, 5) !== '%PDF-') return 'PDF ではありません（中身が PDF の形ではありません）';
    return '';
  }
  /* 台帳に残すファイル名（改行などの制御文字と前後の空白を落として200字まで。空なら「書類.pdf」）。
     文字そのものは直さない（全角のかっこ・異体字をそのまま残す） */
  function fileName(name) {
    var s = trim(str(name).replace(/[\u0000-\u001f\u007f]/g, ''));
    return (s || '書類.pdf').slice(0, 200);
  }
  function fileSizeText(n) {
    var v = Number(n) || 0;
    if (v < 1024) return v + ' B';
    if (v < 1048576) return Math.round(v / 1024) + ' KB';
    return (Math.round(v / 104857.6) / 10) + ' MB';
  }

  /* ── 面接予定 ── */
  /* 面接の一覧 → {today:[], tomorrow:[], later:[]}（later は7日先まで）。時刻の順 */
  function scheduleBuckets(interviews, nowMs) {
    var today = todayJST(nowMs), tm = addDays(today, 1), end = addDays(today, 7), out = { today: [], tomorrow: [], later: [] };
    (interviews || []).forEach(function (iv) {
      var t = Date.parse(iv && iv.held_at || '');
      if (!isFinite(t)) return;
      var d = todayJST(t);
      if (d === today) out.today.push(iv);
      else if (d === tm) out.tomorrow.push(iv);
      else if (d > tm && d <= end) out.later.push(iv);
    });
    ['today', 'tomorrow', 'later'].forEach(function (k) { out[k].sort(function (a, b) { return Date.parse(a.held_at) - Date.parse(b.held_at); }); });
    return out;
  }

  /* ── 集計 ── */
  /* 期間の始まりと終わり（'month' 今月／'3m' 3か月／'fy' 今年度（4月始まり）／'all' 全期間・'year' 年ごと（全期間を年で分ける）） */
  function periodRange(kind, today) {
    var o = ymd(today);
    if (!o) return { from: '', to: '' };
    if (kind === 'month') return { from: o.y + '-' + pad2(o.m) + '-01', to: today };
    if (kind === '3m') return { from: addMonths(today, -3), to: today };
    if (kind === 'fy') return { from: (o.m >= 4 ? o.y : o.y - 1) + '-04-01', to: today };
    return { from: '', to: '' };
  }
  function rate(num, den) {
    if (!(den > 0)) return '—';
    return num + '/' + den + '（' + Math.round(num * 100 / den) + '%）';
  }
  /* 1人の数え方（集計の表と年ごとの表で同じ）:
       面接＝面接の行がある（取り込みで作った面接を含む）か、取り込みの面接日（interview_on）がある
       採用＝内定以上に進んだ（これまでに進んだいちばん先の段階）か、取り込み元で入職済み（legacy_hired）
       入職＝入職完了（取り込み元で入職済みを含む）／辞退＝辞退 */
  function countsOf(a) {
    var reached = Math.max(stageRank(a.stage), stageRank(a.reached));
    return {
      interviewed: (Number(a.interviews) || 0) > 0 || isDate(a.interview_on),
      offered: reached >= stageRank('offer'),
      accepted: reached >= stageRank('offer') || a.legacy_hired === true,
      hired: a.stage === 'hired',
      declined: a.stage === 'declined'
    };
  }
  /* 受付日が期間に入る応募者を数える。a.reached はこれまでに進んだいちばん先の段階（無ければ今の段階）、
     a.interviews は面接の回数。経路が複数の応募はそれぞれの経路に1件ずつ数える */
  function funnel(applicants, from, to) {
    var list = (applicants || []).filter(function (a) {
      var d = str(a && a.received_on);
      if (!d) return !from && !to;
      return (!from || d >= from) && (!to || d <= to);
    });
    var stages = {}, bySrc = {}, multi = 0, tot = { n: list.length, interviewed: 0, offered: 0, accepted: 0, hired: 0, declined: 0 };
    STAGES.concat(END_STAGES).forEach(function (s) { stages[s.id] = 0; });
    list.forEach(function (a) {
      if (a.stage in stages) stages[a.stage]++;
      var k = countsOf(a);
      ['interviewed', 'offered', 'accepted', 'hired', 'declined'].forEach(function (x) { if (k[x]) tot[x]++; });
      /* 経路は決まった名前にそろえる（紹介者の名字などの書き方をそのまま表に出さない・sourceYield と同じ・2026-12-08） */
      var seen = {};
      var srcs = (Array.isArray(a.sources) ? a.sources : []).map(canonSource).filter(function (s) { if (!s || seen[s]) return false; seen[s] = 1; return true; });
      if (!srcs.length) srcs = ['（経路なし）'];
      if (srcs.length > 1) multi++;
      srcs.forEach(function (s) {
        var b = bySrc[s] || (bySrc[s] = { source: s, n: 0, interviewed: 0, offered: 0, accepted: 0, hired: 0, declined: 0 });
        b.n++;
        if (k.interviewed) b.interviewed++;
        if (k.offered) b.offered++;
        if (k.accepted) b.accepted++;
        if (k.hired) b.hired++;
        if (k.declined) b.declined++;
      });
    });
    var sources = Object.keys(bySrc).map(function (k) { var b = bySrc[k]; b.few = b.n < 10; return b; })
      .sort(function (x, y) { return y.n - x.n || (x.source < y.source ? -1 : 1); });
    /* tot は期間の合計（1人を1回だけ数える・経路ごとの表のように重ねない） */
    return { total: list.length, stages: stages, sources: sources, multiSource: multi, tot: tot };
  }
  /* 年ごとの表（受付日の年 × 応募・面接・採用・入職・辞退）。古い年から並べ、受付日の無い方は最後の「（受付日なし）」の行 */
  var NO_YEAR = '（受付日なし）';
  function yearTable(applicants) {
    var by = {};
    (applicants || []).forEach(function (a) {
      if (!a) return;
      var o = ymd(a.received_on), y = o ? String(o.y) : NO_YEAR, k = countsOf(a);
      var r = by[y] || (by[y] = { year: y, n: 0, interviewed: 0, accepted: 0, hired: 0, declined: 0 });
      r.n++;
      if (k.interviewed) r.interviewed++;
      if (k.accepted) r.accepted++;
      if (k.hired) r.hired++;
      if (k.declined) r.declined++;
    });
    return Object.keys(by).sort(function (x, y) { return x === NO_YEAR ? 1 : y === NO_YEAR ? -1 : (x < y ? -1 : 1); }).map(function (y) { return by[y]; });
  }
  /* 集計の期間の既定: 今月の応募が1件も無ければ全期間 */
  function defaultPeriod(applicants, today) {
    var rg = periodRange('month', today);
    var any = (applicants || []).some(function (a) { var d = str(a && a.received_on); return d && d >= rg.from && d <= rg.to; });
    return any ? 'month' : 'all';
  }
  /* ── 経路ごとの歩留まり・3か月定着・採用費用（2026-12-08 本人指示） ──
     期間・経路・人数・金額だけを返し、氏名・電話・応募者の id は返さない。
     経路は決まった名前（canonSource）にそろえ、表に無い書き方（紹介者の名字など）は「紹介」か「その他」に寄せる＝紙と画面に人の名前を出さない */
  var PERIOD_KINDS = ['month', '3m', 'fy', 'pfy', 'all', 'year', 'custom'];
  function periodRange2(kind, today, from, to) {
    var o = ymd(today);
    if (kind === 'pfy') {
      if (!o) return { from: '', to: '' };
      var y = o.m >= 4 ? o.y - 1 : o.y - 2;
      return { from: y + '-04-01', to: (y + 1) + '-03-31' };
    }
    if (kind === 'custom') {
      var f = isDate(from) ? from : '', t = isDate(to) ? to : '';
      if (f && t && f > t) { var x = f; f = t; t = x; }
      return { from: f, to: t };
    }
    return periodRange(kind, today);
  }
  /* 3か月の境目（入職日＋3か月・月末は丸める＝11/30 → 2/28） */
  var RETAIN_MONTHS = 3;
  /* 入職した1人の定着の判定（staffMap は職員ID → 退職日（'' は在籍）・読めていない時は null）
     'yes' 定着／'no' 3か月より前に退職／'wait' まだ3か月たっていない（分母に入れない）／'unknown' 確かめられない */
  function retainState(a, staffMap, today) {
    if (!a || !isDate(a.start_on) || !isDate(today)) return 'unknown';
    var edge = addMonths(a.start_on, RETAIN_MONTHS);
    if (edge > today) return 'wait';
    if (!staffMap || typeof staffMap !== 'object') return 'unknown';
    var id = trim(a.staff_id);
    if (!id || !Object.prototype.hasOwnProperty.call(staffMap, id)) return 'unknown';
    var r = str(staffMap[id]);
    if (!r) return 'yes';
    if (!isDate(r)) return 'unknown';
    return r < edge ? 'no' : 'yes';
  }
  /* 費用の設定: { 経路の決まった名前: {monthly 月額, perHire 入職1人の成功報酬, from 'YYYY-MM' 掲載の始まり, to 'YYYY-MM' 終わり} }。
     金額は 0〜10,000,000 円の整数。崩れた経路はその分だけ捨てる。決まった名前でない経路・「その他」以外の知らない名前は捨てる */
  var COST_MAX = 10000000, COST_KEYS_MAX = 40;
  function costAmount(v) {
    if (v === '' || v == null) return 0;
    var n = Number(typeof v === 'string' ? nfkc(v).replace(/[,，円\s]/g, '') : v);
    return isFinite(n) && n >= 0 && n <= COST_MAX && Math.floor(n) === n ? n : null;
  }
  function normCosts(o) {
    var out = {};
    if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
    var n = 0;
    Object.keys(o).forEach(function (k) {
      if (n >= COST_KEYS_MAX || SOURCE_NAMES.indexOf(k) < 0) return;
      var c = o[k];
      if (!c || typeof c !== 'object' || Array.isArray(c)) return;
      var m = costAmount(c.monthly), h = costAmount(c.perHire);
      var f = str(c.from), t = str(c.to);
      if (m === null || h === null || (f && !isYm(f)) || (t && !isYm(t))) return;
      if (f && t && f > t) return;
      if (!m && !h) return;
      out[k] = { monthly: m, perHire: h, from: f, to: t };
      n++;
    });
    return out;
  }
  /* 期間に入る月の数（from・to は 'YYYY-MM-DD'。日の途中で始まる・終わる月も1か月と数える） */
  function monthsIn(fromYm, toYm) {
    if (!isYm(fromYm) || !isYm(toYm) || fromYm > toYm) return 0;
    var a = fromYm.split('-'), b = toYm.split('-');
    return (+b[0] - +a[0]) * 12 + (+b[1] - +a[1]) + 1;
  }
  /* 1つの経路の月額の掛かる月数＝期間と掲載の期間の重なり（仮置き）。
     期間が月の途中（1日でない日）から始まる時は、その月を数えず次の月から（「3か月」が4か月にならない）。
     期間の始まりも掲載の始まりも無い（全期間で始まりが空）時は、何か月分か決められないので null（月額を入れない・画面で知らせる）。
     終わりが無い時は今日の月まで */
  function feeMonths(c, rg, firstYm, todayYm) {
    var pf = '';
    if (rg.from) { pf = rg.from.slice(0, 7); if (rg.from.slice(8, 10) !== '01' && isYm(pf)) pf = ymAdd(pf, 1); }
    var pt = rg.to ? rg.to.slice(0, 7) : todayYm;
    var f = c.from || '', t = c.to || todayYm;
    if (!pf && !f) return null;
    var s = pf && f ? (pf > f ? pf : f) : (pf || f);
    var e = pt < t ? pt : t;
    return monthsIn(s, e);
  }
  /* 段階を通った数え方: 先の段階に進んだ人は前の段階も通ったと数える（面接の記録が無い内定・取り込みの入職を含む）。
     歩留まりは1つ前の段階との比（面接÷応募・内定÷面接・入職÷内定・定着÷定着を判定できた入職） */
  function passOf(a) {
    var k = countsOf(a), hired = k.hired || a.legacy_hired === true;
    var offered = hired || k.accepted;
    return { interviewed: offered || k.interviewed, offered: offered, hired: hired };
  }
  /* applicants: [{sources, received_on, stage, reached, interviews, interview_on, legacy_hired, start_on, staff_id}]
     staffMap: 職員ID → 退職日（null は職員マスタを読めていない）。costs: normCosts の形 */
  function sourceYield(applicants, opt) {
    opt = opt || {};
    var today = str(opt.today), rg = opt.range || { from: '', to: '' }, costs = normCosts(opt.costs);
    var all = (applicants || []).filter(Boolean);
    var list = all.filter(function (a) {
      var d = str(a.received_on);
      if (!d) return !rg.from && !rg.to;
      return (!rg.from || d >= rg.from) && (!rg.to || d <= rg.to);
    });
    var firstYm = '';
    all.forEach(function (a) { var d = str(a.received_on); if (isDate(d) && (!firstYm || d.slice(0, 7) < firstYm)) firstYm = d.slice(0, 7); });
    var todayYm = isDate(today) ? today.slice(0, 7) : '';
    if (!firstYm) firstYm = todayYm;
    var blank = function (s) { return { source: s, n: 0, interviewed: 0, offered: 0, hired: 0, retained: 0, left: 0, wait: 0, unknown: 0, judged: 0, fDue: 0, fDone: 0, fUnk: 0 }; };
    var by = {}, tot = blank('合計'), multi = 0;
    var add = function (b, p, rs, a0) {
      b.n++;
      if (p.interviewed) b.interviewed++;
      if (p.offered) b.offered++;
      if (p.hired) {
        b.hired++;
        if (rs === 'yes') { b.retained++; b.judged++; }
        else if (rs === 'no') { b.left++; b.judged++; }
        else if (rs === 'wait') b.wait++;
        else b.unknown++;
        /* 定着面談の実施（2026-12-12 本人指示）: 呼ぶ側が1人ずつ followTally で数えた {due, done, unk} を足す（無い方は0） */
        var ft = a0 && a0.follow;
        if (ft && typeof ft === 'object') { b.fDue += ft.due | 0; b.fDone += ft.done | 0; b.fUnk += ft.unk | 0; }
      }
    };
    list.forEach(function (a) {
      var p = passOf(a), rs = p.hired ? retainState(a, opt.staffMap, today) : '';
      add(tot, p, rs, a);
      var seen = {};
      var srcs = (Array.isArray(a.sources) ? a.sources : []).map(canonSource).filter(function (s) { if (!s || seen[s]) return false; seen[s] = 1; return true; });
      if (!srcs.length) srcs = ['（経路なし）'];
      if (srcs.length > 1) multi++;
      srcs.forEach(function (s) { add(by[s] || (by[s] = blank(s)), p, rs, a); });
    });
    /* 費用の設定があって期間に応募が無い経路も、費用が掛かっていれば行を出す */
    Object.keys(costs).forEach(function (s) { if (!by[s] && costs[s].monthly > 0 && feeMonths(costs[s], rg, firstYm, todayYm) > 0) by[s] = blank(s); });
    /* 定着1人あたりは、その行に判定待ち・確かめられない方がいない時だけ出す（まだ分からない方の費用を定着した方だけで割らない） */
    var perRet = function (b) { return b.cost != null && b.retained > 0 && !b.wait && !b.unknown ? Math.round(b.cost / b.retained) : null; };
    var monthTot = 0, anyCost = false, noFrom = [];
    var rows = Object.keys(by).map(function (s) {
      var b = by[s], c = costs[s];
      if (c) {
        var mo = c.monthly ? feeMonths(c, rg, firstYm, todayYm) : 0;
        b.noFrom = mo === null;
        if (b.noFrom) noFrom.push(s);
        b.months = mo || 0;
        b.cost = c.monthly * b.months + c.perHire * b.hired;
        monthTot += c.monthly * b.months; anyCost = true;
      } else { b.months = 0; b.cost = null; b.noFrom = false; }
      b.perHired = b.cost != null && b.hired > 0 ? Math.round(b.cost / b.hired) : null;
      b.perRetained = perRet(b);
      b.few = b.n < 10;
      return b;
    }).sort(function (x, y) { return y.n - x.n || (x.source < y.source ? -1 : 1); });
    /* 合計の成功報酬は1人1回: 経路が2つ以上の方は、費用を入れた経路のうちいちばん高い成功報酬を1回だけ数える（仮置き） */
    var hireFee = 0;
    list.forEach(function (a) {
      if (!passOf(a).hired) return;
      var top = 0;
      (Array.isArray(a.sources) ? a.sources : []).map(canonSource).forEach(function (s) { if (costs[s] && costs[s].perHire > top) top = costs[s].perHire; });
      hireFee += top;
    });
    var costTot = monthTot + hireFee;
    tot.cost = anyCost ? costTot : null;
    tot.perHired = anyCost && tot.hired > 0 ? Math.round(costTot / tot.hired) : null;
    tot.perRetained = anyCost ? perRet(tot) : null;
    tot.noFrom = noFrom.length > 0;
    return { rows: rows, tot: tot, multiSource: multi, noFrom: noFrom, staffRead: !!(opt.staffMap && typeof opt.staffMap === 'object'), range: { from: rg.from || '', to: rg.to || '' } };
  }
  /* 前の段階との比（'—' は前の段階が0） */
  function stepRate(num, den) {
    if (!(den > 0)) return '—';
    return Math.round(num * 100 / den) + '%';
  }
  /* 金額の表示（null は「—」） */
  function yen(n) {
    if (n == null || !isFinite(n)) return '—';
    return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '円';
  }

  /* ── 定着面談（入職から1か月・3か月・2026-12-12 本人指示） ──
     予定は入職日（start_on）から数えるだけで保存しない（入職日を直せば予定も動く）。記録は共通 DB 統合 0204 の ats_follow（面談をした時だけ1行）。
     対象は職員マスタへ登録した入職完了の方（stage 'hired'・職員IDあり・取り込みの過去の採用者は外す）。
     期限は入職日＋1か月・＋3か月（月末は丸める）。この機能を始めた日（FOLLOW_START）より前の期限で記録の無いものは数えない（仮置き）。
     職員マスタで期限の日より前に退職した方の分は数えない（「不要」）。職員マスタを読めない時は退職を確かめられないので、期限を過ぎた分は
     実施率の「確かめられない」に入れ、札と一覧には出す（出さないより出す方に倒す・仮置き） */
  var FOLLOW_KINDS = [{ id: 'm1', months: 1, label: '1か月' }, { id: 'm3', months: 3, label: '3か月' }];
  var FOLLOW_CHOICES = [['good', '順調'], ['mid', 'ふつう'], ['bad', '気がかり']];
  var FOLLOW_ITEMS = [
    { key: 'work', label: '仕事', opts: FOLLOW_CHOICES },
    { key: 'people', label: '人間関係', opts: FOLLOW_CHOICES },
    { key: 'health', label: '体調', opts: FOLLOW_CHOICES },
    { key: 'intent', label: '続ける意向', opts: [['stay', '続けたい'], ['unsure', '迷っている'], ['leave', '辞めたい']] }
  ];
  var FOLLOW_NOTE_MAX = 200;
  var FOLLOW_SOON_DAYS = 14;
  var FOLLOW_START = '2026-12-12';
  /* 聞いてはいけない事項の注意（画面に常に出す・文は仮置き） */
  var FOLLOW_HINT = '定着面談は、仕事を続けやすくするための面談です。聞いてよいのは、仕事の内容・量・覚え方、職場の人間関係、勤務の時間、体調で仕事に差し支えがあるか、続ける気持ちです。' +
    '病名・通院・服薬の中身、家族のこと、結婚・妊娠・出産の予定、本籍・出身地、住まい・資産、宗教・支持政党などは、聞かない・書かない事項です。' +
    '体調は「仕事に差し支えがあるか」と「配慮してほしいこと」だけを書きます。本人が自分から話した時も、仕事の配慮の結論だけを書いてください。';
  /* 所見に当たりそうな語。評価の語（EVAL_NG）から「病歴・健康」を、体調の中身（病名・通院・服薬）の語に入れ替える。
     体調の欄があるので「体調」「疲れ」などは当てない。止めずに保存の前に確かめるだけ */
  var FOLLOW_NG = [{ label: '病名・通院・服薬など体調の中身', words: ['病名', '病歴', '持病', '既往', '病気', '通院', '入院', '服薬', '薬を飲', '手術', '障害', '障がい', '診断', '治療中', 'うつ病', '精神科', '心療内科'] }]
    .concat(EVAL_NG.filter(function (g) { return g.label !== '病歴・健康のこと'; }));
  function followNgHits(text) {
    var t = nfkc(text).replace(/[\s　]+/g, '');
    if (!t) return [];
    var out = [];
    FOLLOW_NG.forEach(function (g) { if (g.words.some(function (w) { return t.indexOf(w) >= 0; })) out.push(g.label); });
    return out;
  }
  function followKind(id) { for (var i = 0; i < FOLLOW_KINDS.length; i++) if (FOLLOW_KINDS[i].id === id) return FOLLOW_KINDS[i]; return null; }
  function followOpt(key, v) {
    for (var i = 0; i < FOLLOW_ITEMS.length; i++) if (FOLLOW_ITEMS[i].key === key) {
      for (var j = 0; j < FOLLOW_ITEMS[i].opts.length; j++) if (FOLLOW_ITEMS[i].opts[j][0] === v) return FOLLOW_ITEMS[i].opts[j][1];
    }
    return '';
  }
  /* 定着面談の対象か（入職完了・職員IDあり・入職日あり・取り込みの過去の採用者でない） */
  function followTarget(a) {
    return !!a && a.stage === 'hired' && !!trim(a.staff_id) && a.legacy_hired !== true && isDate(a.start_on);
  }
  /* 読んだ記録を整える（形の違う行は捨てる）→ 応募者の id → {m1: 行, m3: 行} */
  function normFollowRows(rows) {
    var by = {};
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || !followKind(r.kind) || !str(r.applicantId) || !isDate(r.heldOn)) return;
      var ok = FOLLOW_ITEMS.every(function (it) { return !!followOpt(it.key, r[it.key]); });
      if (!ok) return;
      var o = by[r.applicantId] || (by[r.applicantId] = {});
      o[r.kind] = { id: str(r.id), kind: r.kind, heldOn: r.heldOn, work: r.work, people: r.people, health: r.health, intent: r.intent,
        note: str(r.note).slice(0, FOLLOW_NOTE_MAX), rev: Number(r.rev) || 0 };
    });
    return by;
  }
  /* 1人の2回の予定: [{kind, label, due, state, rec, days, staffKnown}]（対象でない方は []）
     state: 'done' 記録あり／'left' 期限より前に退職（不要）／'before' 始めた日より前の期限（数えない）／
            'over' 期限を過ぎた／'soon' 今日から14日以内（今日を含む）／'later' それより先
     staffMap: 職員ID → 退職日（'' は在籍・'?' は読めない日付）・読めていない時は null */
  function followPlan(a, recs, staffMap, today) {
    if (!followTarget(a) || !isDate(today)) return [];
    var id = trim(a.staff_id);
    var known = !!staffMap && typeof staffMap === 'object' && Object.prototype.hasOwnProperty.call(staffMap, id) && str(staffMap[id]) !== '?';
    var retire = known ? str(staffMap[id]) : '';
    var mine = recs && recs[a.id] ? recs[a.id] : {};
    return FOLLOW_KINDS.map(function (k) {
      var due = addMonths(a.start_on, k.months), rec = mine[k.id] || null, st;
      var days = daysBetween(today, due);
      if (rec) st = 'done';
      else if (isDate(retire) && retire < due) st = 'left';
      else if (due < FOLLOW_START) st = 'before';
      else if (due < today) st = 'over';
      else if (days != null && days <= FOLLOW_SOON_DAYS) st = 'soon';
      else st = 'later';
      return { kind: k.id, label: k.label, due: due, state: st, rec: rec, days: days, staffKnown: known };
    });
  }
  var FOLLOW_STATE_LABEL = { done: '済み', left: '不要（退職）', before: '対象外', over: '期限を過ぎた', soon: '期限が近い', later: '予定' };
  /* 全員の予定を並べる（一覧用）。並びは 期限を過ぎた→期限が近い→予定→済み→不要・対象外、同じ中は期限の早い順。氏名は呼ぶ側が足す */
  var FOLLOW_ORDER = { over: 0, soon: 1, later: 2, done: 3, left: 4, before: 5 };
  function followList(applicants, recs, staffMap, today) {
    var out = [];
    (applicants || []).forEach(function (a) {
      followPlan(a, recs, staffMap, today).forEach(function (p) { p.applicantId = a.id; out.push(p); });
    });
    return out.sort(function (x, y) { return FOLLOW_ORDER[x.state] - FOLLOW_ORDER[y.state] || (x.due < y.due ? -1 : x.due > y.due ? 1 : 0) || (x.kind < y.kind ? -1 : 1); });
  }
  /* 数: {over, soon, later, done} */
  function followCounts(list) {
    var c = { over: 0, soon: 0, later: 0, done: 0 };
    (list || []).forEach(function (p) { if (Object.prototype.hasOwnProperty.call(c, p.state)) c[p.state]++; });
    return c;
  }
  /* メニューの札に残す日付（まだの面談の期限だけ・氏名と番号なし・500件まで）。メニューが今日の日付で数え直す */
  var FOLLOW_MENU_MAX = 500;
  function followMenuDates(list) {
    return (list || []).filter(function (p) { return p.state === 'over' || p.state === 'soon' || p.state === 'later'; })
      .map(function (p) { return p.due; }).sort().slice(0, FOLLOW_MENU_MAX);
  }
  /* 実施率に入れる1人分: {due 期限が来た面談の数, done そのうち済み, unk 退職を確かめられないので入れない数}
     済みは期限の前でも数える（分母にも入れる）。不要・対象外・まだ期限の来ていない分は入れない。
     職員マスタで退職を確かめられない方は、済みも期限を過ぎた分も率に入れず unk に数える
     （済みだけを分母に入れると率が100%に寄るため。3か月定着の「確かめられない」と同じく判定しない側にそろえる） */
  function followTally(a, recs, staffMap, today) {
    var t = { due: 0, done: 0, unk: 0 };
    followPlan(a, recs, staffMap, today).forEach(function (p) {
      if (p.state !== 'done' && p.state !== 'over') return;
      if (!p.staffKnown) { t.unk++; return; }
      t.due++;
      if (p.state === 'done') t.done++;
    });
    return t;
  }
  /* 書く前の確かめ（画面の値）→ 足りない・違う所の文の並び（空なら送ってよい）。startOn は入職日 */
  function followCheck(v, startOn, today) {
    var e = [];
    v = v || {};
    if (!isDate(v.heldOn)) e.push('面談の日を入れてください');
    else if (isDate(today) && v.heldOn > today) e.push('面談の日が今日より先です');
    else if (isDate(startOn) && v.heldOn < startOn) e.push('面談の日が入職日より前です');
    FOLLOW_ITEMS.forEach(function (it) { if (!followOpt(it.key, v[it.key])) e.push('「' + it.label + '」を選んでください'); });
    if (str(v.note).length > FOLLOW_NOTE_MAX) e.push('所見は' + FOLLOW_NOTE_MAX + '字までです');
    return e;
  }
  /* 所見を整える（改行・タブは空白に・前後の空白を除く・200字まで） */
  function normFollowNote(s) { return trim(str(s).replace(/[\r\n\t]+/g, ' ')).slice(0, FOLLOW_NOTE_MAX); }

  /* 選考ボードに出さない方: 取り込み元で入職済み・入職日（start_on）が60日より前の入職完了（「終わった人」の一覧に出す） */
  var BOARD_HIRED_DAYS = 60;
  function boardHidden(a, today) {
    if (!a) return false;
    if (a.legacy_hired === true) return true;
    if (a.stage !== 'hired' || !isDate(a.start_on)) return false;
    var d = daysBetween(a.start_on, today);
    return d != null && d > BOARD_HIRED_DAYS;
  }

  /* ── 保管期限 ── */
  /* 期限を過ぎて消せる行（retain_until が今日より前・職員マスタに登録していない） */
  function purgeable(applicants, today) {
    return (applicants || []).filter(function (a) { return a && !a.staff_id && isDate(a.retain_until) && a.retain_until < today; });
  }

  /* 保管期限で消した記録の1行（操作記録 audit_log の ats_purge の行）を画面に出す形にする（2026-10-29 本人指示「消した件数を記録に残して」）。
     fields は ['count:人数', 'files:台帳の書類の件数', 'removed:置き場から消した件数']（files・removed は 0039 から。それより前の行は null＝記録なし）。人数が読めない行は null */
  function purgeLogRow(r) {
    if (!r || !Array.isArray(r.fields)) return null;
    var count = null, files = null, removed = null;
    r.fields.forEach(function (f) {
      var m = /^(count|files|removed):(\d{1,6})$/.exec(String(f));
      if (m && m[1] === 'count') count = Number(m[2]);
      else if (m && m[1] === 'files') files = Number(m[2]);
      else if (m) removed = Number(m[2]);
    });
    /* 書類の件数は、置き場から消した件数（removed・台帳に無い PDF を含む）があればそれ、無ければ台帳の件数 */
    if (removed !== null) files = Math.max(removed, files || 0);
    if (count === null) return null;
    var t = new Date(r.at), at = '';
    if (!isNaN(t.getTime())) {
      var j = new Date(t.getTime() + 9 * 3600 * 1000);
      at = j.toISOString().slice(0, 10) + ' ' + j.toISOString().slice(11, 16);
    }
    return { at: at, by: typeof r.actor_email === 'string' ? r.actor_email : '', count: count, files: files };
  }

  /* ── 応募の知らせの貼り付け（2026-10-27 本人指示） ──
     求人サイトの応募の知らせ（メール本文・管理画面の応募者の欄）を貼ると、読める項目だけを拾って返す。
     貼った文面はここで読むだけで、返すのは拾った値だけ（文面そのものは返さない・保存しない）。
     確かめた書き方: ジョブメドレーの知らせ（氏名は無い・会員番号／応募求人／希望職種／保有資格）、Indeed の知らせ（「〜さんから応募がありました」）。
     そのほかの書き方は「見出し：値」または「見出し」の次の行の値を拾う（求人ボックス・管理画面の写しは未確認の書き方として扱う） */
  var POST_LABELS = {
    name: ['氏名', 'お名前', '名前', '応募者名', '応募者氏名'],
    kana: ['フリガナ', 'ふりがな', 'カナ', '氏名(カナ)', '氏名(フリガナ)', 'お名前(フリガナ)'],
    gender: ['性別'],
    birth: ['生年月日'],
    age: ['年齢'],
    phone: ['電話番号', '電話', '携帯電話', '携帯電話番号', '携帯番号', 'TEL', '連絡先電話番号'],
    email: ['メールアドレス', 'メール', 'Eメール', 'E-mail', 'Email'],
    address: ['住所', '現住所'],
    quals: ['保有資格', '資格', '所有資格'],
    wantJobs: ['希望職種'],
    jobs: ['応募職種', '職種', '募集職種'],
    posting: ['応募求人', '応募した求人', '求人名', '求人タイトル', '求人'],
    received: ['応募日', '応募日時', '応募受付日', '応募受付日時']
  };
  /* 求人の題名から職種を拾う時の言葉（長いものを先に当てる） */
  var JOB_WORDS = ['サービス提供責任者', '機能訓練指導員', '介護支援専門員', 'ケアマネージャー', '生活相談員', '理学療法士', '作業療法士', '言語聴覚士',
    '准看護師', '看護職員', '看護師', '介護福祉士', '介護職員', '介護スタッフ', '介護職', '訪問介護員', 'ホームヘルパー', 'ヘルパー', '入浴介助',
    '送迎ドライバー', 'ドライバー', '調理師', '調理員', '調理補助', '事務員', '医療事務', '事務', '管理者', '看護助手', '夜勤専従', '清掃'];
  var POST_INVISIBLE = /[­͏؜ᅟᅠ឴឵᠎​-‏‪-‮⁠-⁤ㅤ﻿ﾠ]/g;
  function postLines(text) {
    return nfkc(text).replace(POST_INVISIBLE, '').replace(/\r\n?/g, '\n').split('\n').map(function (l) {
      return trim(l.replace(/^[\s|#>]+|[\s|]+$/g, ''));
    }).filter(Boolean);
  }
  function postLabelKey(s) { return nfkc(s).replace(/^[■□●○◆◇▼▽・*【\[]+|[】\]]+$/g, '').replace(/[\s　]+/g, '').toLowerCase(); }
  function isPostLabel(line) {
    var k = postLabelKey(line), key, i;
    for (key in POST_LABELS) for (i = 0; i < POST_LABELS[key].length; i++) if (postLabelKey(POST_LABELS[key][i]) === k) return true;
    return false;
  }
  /* 見出しの値: 「見出し：値」「見出し 値」（同じ行）／「見出し」だけの行の次の行（次の行が見出しなら無し） */
  /* 「見出し 値」（空白区切り）は、値の形を確かめられる項目だけで読む（文の行「名前 を入力して…」を値にしない） */
  var POST_SPACE_OK = { gender: 1, birth: 1, age: 1, phone: 1, email: 1 };
  function postValue(lines, key) {
    var labels = POST_LABELS[key].map(postLabelKey), i, j;
    for (i = 0; i < lines.length; i++) {
      var raw = lines[i].replace(/^[■□●○◆◇▼▽・*]+/, ''), head = postLabelKey(raw);
      if (labels.indexOf(head) >= 0) {
        var nx = lines[i + 1];
        if (nx && !isPostLabel(nx) && !/^-{3,}$/.test(nx)) return trim(nx);
        continue;
      }
      /* 同じ行: 「【見出し】値」「見出し：値」「見出し（タブ）値」「見出し 値」 */
      var ms = [/^[【\[]([^】\]]+)[】\]][\s　]*(.+)$/.exec(raw), /^([^:：\t]+?)[\s　]*[:：\t][\s　]*(.+)$/.exec(raw), POST_SPACE_OK[key] ? /^([^\s　]+)[\s　]+(.+)$/.exec(raw) : null];
      for (j = 0; j < ms.length; j++) if (ms[j] && labels.indexOf(postLabelKey(ms[j][1])) >= 0 && trim(ms[j][2])) return trim(ms[j][2]);
    }
    return '';
  }
  function cutEllipsis(s) { return trim(str(s).replace(/(\.{2,}|…+)$/, '')); }
  function postList(s) { return cutEllipsis(s).split(/[\s　]*[、,，・\/／][\s　]*/).map(trim).filter(Boolean); }
  /* 求人の題名 → 職種（1）画面で使っている職種のうち題名に含まれる最も長いもの（2）ジョブメドレーの「〜 職種（雇用形態）」
     （3）決まった言葉のうち題名に含まれるもの（4）Indeed の「職種/…」の先頭。拾えなければ '' */
  function jobFromPosting(posting, site, knownJobs) {
    var p = nfkc(posting), best = '';
    (knownJobs || []).forEach(function (j) { var t = trim(nfkc(j)); if (t && p.indexOf(t) >= 0 && t.length > best.length) best = t; });
    if (best) return best;
    if (site === 'ジョブメドレー') {
      var m = /([^\s　]+?)[（(]([^）)]+)[）)][\s　]*$/.exec(p);
      if (m) return m[1];
    }
    for (var i = 0; i < JOB_WORDS.length; i++) if (p.indexOf(JOB_WORDS[i]) >= 0) return JOB_WORDS[i];
    var head = trim(p.split(/[\/／•|]/)[0]);
    return head && head.length <= 20 ? head : '';
  }
  var POST_SKIP_MAIL = /^(no-?reply|noreply|system|info|support|notice|do-?not-?reply)@|@(job-medley\.com|indeed\.com|kyujinbox\.com)$/i;
  /* 貼った文面 → {site, name, kana, gender, birth_date, age, phones:[{num,label}], email, address, quals_text, jobs:[], received_on,
     receivedGuess, member_no, posting, employment, note_text, warns:[], found:[拾えた項目の名前]}。today は 'YYYY-MM-DD' */
  function parsePosting(text, opts) {
    var o = opts || {}, today = isDate(o.today) ? o.today : todayJST();
    var lines = postLines(text), all = lines.join('\n'), out = {
      site: '', name: '', kana: '', gender: '', birth_date: '', age: '', phones: [], email: '', address: '', quals_text: '', jobs: [],
      received_on: today, receivedGuess: true, member_no: '', posting: '', employment: '', note_text: '', warns: [], found: []
    };
    if (!lines.length) return out;
    if (/job-?medley|ジョブメドレー/i.test(all)) out.site = 'ジョブメドレー';
    else if (/求人ボックス|kyujinbox/i.test(all)) out.site = '求人ボックス';
    else if (/indeed/i.test(all)) out.site = 'Indeed';
    function found(n) { if (out.found.indexOf(n) < 0) out.found.push(n); }
    /* 氏名: 見出しから。無ければ Indeed の「〜さんから応募がありました」「〜さんが…の求人に応募しました」 */
    var nm = postValue(lines, 'name');
    if (!nm) {
      lines.some(function (l) {
        var m = /^(.*?)さん(?:から応募がありました|が.+の求人に応募しました)/.exec(l);
        if (!m) return false;
        var s = m[1].split(/\s-\s/).pop().replace(/^(re|fw|fwd)\s*:\s*/i, '').replace(/^\[[^\]]*\]\s*/, '');
        nm = trim(s);
        return !!nm;
      });
    }
    nm = trim(nm.replace(/[\s　]*(様|さん)$/, ''));
    if (nm && nm.length <= 40 && !/[@\d:：]|会員番号/.test(nm)) { out.name = nm; found('氏名'); }
    var kana = postValue(lines, 'kana');
    if (kana && kana.length <= 80) { out.kana = trim(kana); found('フリガナ'); }
    var g = postValue(lines, 'gender');
    if (/^男/.test(g)) { out.gender = 'M'; found('性別'); } else if (/^女/.test(g)) { out.gender = 'F'; found('性別'); }
    var bd = postValue(lines, 'birth'), bm = bd && /(\d{4}[\/\-.年]\d{1,2}[\/\-.月]\d{1,2}日?|(?:令和|平成|昭和|[RHS])\d{1,2}[\/\-.年]\d{1,2}[\/\-.月]\d{1,2}日?)/.exec(bd);
    var b = bm ? normDate(bm[1]) : null;
    if (b && b < today) { out.birth_date = b; found('生年月日'); }
    var ag = /(\d{1,3})[\s　]*歳/.exec(postValue(lines, 'age') || bd || '');
    if (ag && +ag[1] >= 15 && +ag[1] <= 100) { out.age = ag[1]; found('年齢'); }
    /* 電話: 見出しの値だけ（本文の番号は求人サイトの窓口・当方の番号のことがあるため拾わない）。「FAX」より後は見ない */
    var ph = postValue(lines, 'phone').split(/fax|ファックス|ファクス/i)[0], nums = [];
    function addNum(s) { var n = trim(s).replace(/[^\d\-]/g, ''); if (/^0\d{8,10}$/.test(n.replace(/-/g, '')) && nums.indexOf(n) < 0) nums.push(n); }
    if (ph) ph.split(/[\s　,、\/／]+/).forEach(addNum);
    if (nums.length) { out.phones = nums.slice(0, 3).map(function (n) { return { num: n, label: '' }; }); found('電話'); }
    /* メール: 見出しの値。無ければ Indeed の応募者への返信用アドレス（@indeedemail.com）だけ（本文のほかのアドレスは当方・窓口のことがある） */
    var em = postValue(lines, 'email'), ems = [];
    (em || (all.match(/[A-Za-z0-9._%+\-]+@indeedemail\.com/g) || []).join('\n')).replace(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g, function (a) { if (!POST_SKIP_MAIL.test(a) && ems.indexOf(a) < 0) ems.push(a); return a; });
    if (ems.length) { out.email = ems[0].slice(0, 200); found('メール'); }
    var ad = postValue(lines, 'address');
    if (ad && ad.length <= 200) { out.address = ad; found('住所'); }
    var q = postValue(lines, 'quals');
    if (q) {
      out.quals_text = postList(q).join('・').slice(0, 1000); found('資格');
      if (/(\.{2,}|…+)$/.test(q)) out.warns.push('資格は知らせの中では一部しか出ていません。求人サイトの画面で確かめてください。');
    }
    var mem = /会員番号[\s　]*[:：]?[\s　]*(\d{4,12})/.exec(all);
    if (mem) { out.member_no = mem[1]; found('会員番号'); }
    /* 応募した求人: 見出し。無ければ Indeed の「題名 • 地域」「〜さんが（題名）の求人に応募しました」 */
    var post = postValue(lines, 'posting');
    if (!post) lines.some(function (l) { var m = /^(.+?)[\s　]+•[\s　]+/.exec(l); if (m && !/さん/.test(m[1])) { post = m[1]; return true; } return false; });
    if (!post) lines.some(function (l) { var m = /さんが(.+?)の求人に応募しました/.exec(l); if (m) { post = m[1]; return true; } return false; });
    out.posting = trim(post).slice(0, 200);
    if (out.posting) found('応募求人');
    var emp = /[（(](正職員|正社員|契約職員|契約社員|パート・アルバイト|パート|アルバイト|業務委託|派遣)[）)]/.exec(out.posting);
    if (emp) out.employment = emp[1];
    /* 職種: 応募職種の見出し → 求人の題名 → 希望職種の見出し（応募者の希望・知らせでは一部だけのことがある） */
    var jl = postList(postValue(lines, 'jobs'));
    if (!jl.length && out.posting) { var jp = jobFromPosting(out.posting, out.site, o.knownJobs); if (jp) jl = [jp]; }
    var want = postValue(lines, 'wantJobs');
    if (!jl.length && want) jl = postList(want);
    out.jobs = jl.slice(0, 10).map(function (x) { return x.slice(0, 60); });
    if (out.jobs.length) found('職種');
    /* 受付日: 見出しの日付（年が無ければ今日から前へ補う）。無ければ今日（貼った人が直せる） */
    var rv = postValue(lines, 'received'), rm = rv && RE_DATE_ANY.exec(rv);
    RE_DATE_ANY.lastIndex = 0;
    var rd = rm ? completeYear(rm[1], today, 'past') : null;
    if (rd && rd <= today) { out.received_on = rd; out.receivedGuess = false; found('受付日'); }
    if (!out.name) out.warns.push('氏名を読めませんでした（ジョブメドレーの知らせには氏名がありません）。氏名を入れてください。');
    if (out.receivedGuess) out.warns.push('受付日が書かれていないため、今日の日付にしています。違う時は直してください。');
    /* 備考に残すのは、会員番号・応募した求人・雇用形態・希望職種・年齢だけ（貼った文面そのものは残さない） */
    var notes = ['（応募の知らせから）'];
    if (out.member_no) notes.push('会員番号: ' + out.member_no);
    if (out.posting) notes.push('応募求人: ' + out.posting);
    if (out.employment) notes.push('雇用形態: ' + out.employment);
    if (want) notes.push('希望職種: ' + postList(want).join('・'));
    if (out.age && !out.birth_date) notes.push('年齢: ' + out.age + '歳（応募時）');
    out.note_text = notes.length > 1 ? notes.join('\n') : '';
    return out;
  }
  /* 足す前の重なりの確かめ: 同じ会員番号（備考の「会員番号: N」）の方 → 'member'、同じ氏名・同じ受付日の方 → 'name'。無ければ null */
  /* 受付日が知らせに書かれていなかった時（receivedGuess）は、同じ氏名で受付日が前後60日以内の方も重なりとみなす（翌日に貼り直しても二重にしない） */
  var POST_DUP_DAYS = 60;
  function postingDup(p, applicants) {
    var list = applicants || [], hit = null, key = p && p.name ? importKey(p.name, p.received_on) : '', nn = p && p.name ? normName(p.name) : '';
    var mem = p && p.member_no ? new RegExp('(^|\\n)会員番号: ' + String(p.member_no).replace(/\D/g, '') + '(\\n|$)') : null;
    list.some(function (a) {
      if (!a) return false;
      if (mem && mem.test(nfkc(a.note_text || ''))) { hit = { kind: 'member', id: a.id, name: a.name }; return true; }
      if (key && importKey(a.name, a.received_on) === key) { hit = { kind: 'name', id: a.id, name: a.name }; return true; }
      if (p.receivedGuess && nn && normName(a.name) === nn) {
        var gap = daysBetween(a.received_on, p.received_on);
        if (gap != null && Math.abs(gap) <= POST_DUP_DAYS) { hit = { kind: 'name', id: a.id, name: a.name }; return true; }
      }
      return false;
    });
    return hit;
  }

  /* 仕上げ番から届いた応募の行（受付日・経路・氏名・職種・面接日・備考の6列・採用管理_取り込み.csv の1行と同じ値）を、
     今の取り込み（planImport）が読む CSV の文字にする（代表者の決定 2026-12-12）。どのセルも "" で囲み、中の " は2つにする。
     全部のセルが空の行は CSV に入れない（parseCsv が落として行の並びがずれるため）。keep は CSV に入れた行の番号（届いた順）で、
     planImport の items[i] は keep[i] 番目の行に当たる */
  var SB_COLS = ['受付日', '経路', '氏名', '職種', '面接日', '備考'];
  function sbCsv(rows) {
    var q = function (v) { return '"' + str(v).replace(/"/g, '""') + '"'; };
    var lines = [SB_COLS.map(q).join(',')], keep = [];
    (Array.isArray(rows) ? rows : []).forEach(function (r, i) {
      var cells = SB_COLS.map(function (k) { return r && typeof r === 'object' ? str(r[k]) : ''; });
      if (!cells.some(function (x) { return trim(x) !== ''; })) return;
      keep.push(i); lines.push(cells.map(q).join(','));
    });
    return { text: lines.join('\r\n') + '\r\n', keep: keep };
  }

  /* 仕上げ番から届いた応募（帯の道）に「似ている今の記録」（代表者の決定 2026-12-12・照合の仕方は仮置き）。
     仕上げ番の氏名は録音の呼び方のまま・受付日は録音の日なので、鍵（氏名＋受付日）の一致だけでは同じ方を見落とす。そこで
     ・postingDup の receivedGuess（同じ氏名・受付日が前後60日以内）に当たる方
     ・氏名が似ている（sameName が判定する＝敬称と空白を外し、姓か名が同じ）で、受付日が前後60日以内の方
     を似ている記録として返す（[{id, name, received_on}]・最大 max 件＝既定3）。sameName が無い時は上の1つ目だけ。
     届いた行どうしを比べる時も、前の行を {id, name, received_on} の形で渡して使う。読むだけで、何も書き換えない */
  function sbSimilar(p, applicants, sameName, max) {
    var out = [], lim = max > 0 ? max : 3, seen = {};
    if (!p || !trim(p.name)) return out;
    (applicants || []).forEach(function (a) {
      if (!a || out.length >= lim || seen[a.id]) return;
      var hit = !!postingDup({ name: p.name, received_on: p.received_on, receivedGuess: true }, [a]);
      if (!hit && typeof sameName === 'function') {
        var gap = daysBetween(a.received_on, p.received_on);
        hit = gap != null && Math.abs(gap) <= POST_DUP_DAYS && !!sameName(p.name, a.name);
      }
      if (hit) { seen[a.id] = 1; out.push({ id: a.id, name: str(a.name), received_on: str(a.received_on) }); }
    });
    return out;
  }

  /* ── メールから読み込む（代表者の決定 2026-12-04）──
     代表のアカウントの専用の GAS が返す、この30日の応募の知らせ（{at, site, text}）を、上の parsePosting で読む。
     文面（text）はここで読むだけで、返すのは拾った値だけ（文面そのものは返さない）。parsePosting の中は変えない */
  var MAIL_MAX = 50, MAIL_TEXT_MAX = 60000;
  var MAIL_SITES = ['ジョブメドレー', 'Indeed'];
  /* 受付日が知らせに無い時の知らせの文（parsePosting の「今日の日付」はメールでは誤りなので、外側で差し替える） */
  var MAIL_GUESS_WARN = '受付日が書かれていないため、メールが届いた日にしています。違う時は直してください。';
  function mailSite(s) { return MAIL_SITES.indexOf(s) >= 0 ? s : 'その他'; }
  /* 読み込む前の下ごしらえ（反証レビュー 2026-12-04）: 見出しの後ろに長い空白の連なりがあると、parsePosting の行の読み取りが
     字数の2乗で遅くなる（細工した1通で約2分止まった）。メールから読む時だけ、parsePosting の前に次を行う。貼り付けの道は変えない。
     (1) 6万字で切る (2) NFKC に直し、parsePosting が外す見えない文字を先に外す（外した後で空白がつながらないように）
     (3) 改行以外の空白の連なりを1つに詰める（タブを含む連なりはタブ1つ・ほかは半角の空白1つ。タブは「見出し（タブ）値」の区切りなので残す）
     (4) 1行を千字で切る */
  var MAIL_LINE_MAX = 1000;
  function mailText(text) {
    return nfkc(str(text).slice(0, MAIL_TEXT_MAX)).replace(POST_INVISIBLE, '')
      .replace(/[^\S\r\n]{2,}/g, function (r) { return r.indexOf('\t') >= 0 ? '\t' : ' '; })
      .split(/(\r\n?|\n)/).map(function (l) { return l.length > MAIL_LINE_MAX ? l.slice(0, MAIL_LINE_MAX) : l; }).join('');
  }
  /* 受け口の応答 → {kind:'ok', items:[先頭50まで], more} ／ {kind:'auth'} ／ {kind:'ng'}（形が違う・断られた）。message は使わない */
  function mailResult(d) {
    if (!d || typeof d !== 'object') return { kind: 'ng' };
    if (d.ok === false) return { kind: d.error === 'auth' ? 'auth' : 'ng' };
    if (d.ok !== true || !Array.isArray(d.items)) return { kind: 'ng' };
    return { kind: 'ok', items: d.items.slice(0, MAIL_MAX), more: d.more === true || d.items.length > MAIL_MAX };
  }
  /* 知らせの並び → 一覧の行 [{at(ISO), t, day, site, p(parsePosting の結果)}]（新しい順）。
     at の日本時間の日付を today として読み、受付日が無ければその日を受付日にする（先の日付の at は今日に丸める・at が無い／読めない知らせ、text が文字でない知らせは捨てる）。
     同じ人（会員番号が同じ、または氏名＋サイトが同じ）の知らせは新しい1通にまとめる。氏名も会員番号も無い知らせはまとめない */
  function mailRows(items, opts) {
    var o = opts || {}, today = isDate(o.today) ? o.today : todayJST(), groups = {}, order = [];
    (Array.isArray(items) ? items.slice(0, MAIL_MAX) : []).forEach(function (it, idx) {
      if (!it || typeof it !== 'object' || typeof it.text !== 'string') return;
      var t = Date.parse(typeof it.at === 'string' ? it.at : '');
      if (!isFinite(t)) return;
      var day = todayJST(t);
      if (!isDate(day) || day > today) day = today;
      var site = mailSite(it.site);
      var p = parsePosting(mailText(it.text), { today: day, knownJobs: o.knownJobs });
      /* 経路に入れてよいのは決まった2つだけ（知らせの文面から読めなかった時だけ受け口の値を使う） */
      if (!p.site && site !== 'その他') p.site = site;
      if (p.receivedGuess) {
        p.received_on = day;
        p.warns = p.warns.map(function (w) { return /^受付日が書かれていないため/.test(w) ? MAIL_GUESS_WARN : w; });
      }
      var key = p.member_no ? 'm:' + p.member_no : (p.name ? 'n:' + normName(p.name) + '|' + site : 'i:' + idx);
      var row = { at: new Date(t).toISOString(), t: t, day: day, site: site, p: p };
      if (!groups[key]) { groups[key] = row; order.push(key); }
      else if (groups[key].t < t) groups[key] = row;
    });
    return order.map(function (k) { return groups[k]; }).sort(function (a, b) { return b.t - a.t; });
  }
  /* 一覧に出す名前: 氏名 → 会員番号 → 「（氏名なし）」 */
  function mailName(p) {
    if (p && p.name) return p.name;
    if (p && p.member_no) return '会員番号 ' + p.member_no;
    return '（氏名なし）';
  }

  /* ── カレンダー（選考ボードの下・2026-10-27 本人指示） ──
     日付は日本時間で数える（面接の時刻は ISO を +9 時間して日と時刻を出す）。週は日曜はじまり */
  var CAL_KINDS = [
    { id: 'iv', label: '面接' }, { id: 'start', label: '入職' }, { id: 'due', label: '返答期限' }, { id: 'recv', label: '応募' }
  ];
  function isYm(s) { var m = /^(\d{4})-(\d{2})$/.exec(str(s)); return !!(m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 2000 && +m[1] <= 2100); }
  function ymAdd(ym, n) {
    var m = /^(\d{4})-(\d{2})$/.exec(str(ym)), k = (+m[1]) * 12 + (+m[2] - 1) + n;
    return Math.floor(k / 12) + '-' + pad2(k % 12 + 1);
  }
  /* 月の表: {ym, prev, next, weeks:[[ 'YYYY-MM-DD' | '' ×7 ]]}。ym が正しくなければ today の月 */
  function calMonth(ym, today) {
    var t = isDate(today) ? today : todayJST();
    if (!isYm(ym)) ym = t.slice(0, 7);
    var y = +ym.slice(0, 4), mo = +ym.slice(5, 7), first = new Date(Date.UTC(y, mo - 1, 1)).getUTCDay(), last = lastDay(y, mo);
    var cells = [], d, weeks = [];
    for (d = 0; d < first; d++) cells.push('');
    for (d = 1; d <= last; d++) cells.push(ym + '-' + pad2(d));
    while (cells.length % 7) cells.push('');
    for (d = 0; d < cells.length; d += 7) weeks.push(cells.slice(d, d + 7));
    return { ym: ym, prev: ymAdd(ym, -1), next: ymAdd(ym, 1), weeks: weeks };
  }
  function jstParts(iso) {
    var t = Date.parse(iso || '');
    if (!isFinite(t)) return null;
    var x = new Date(t + 9 * 3600000);
    return { date: x.getUTCFullYear() + '-' + pad2(x.getUTCMonth() + 1) + '-' + pad2(x.getUTCDate()), time: pad2(x.getUTCHours()) + ':' + pad2(x.getUTCMinutes()) };
  }
  /* その月の予定: {'YYYY-MM-DD': [{kind, label, date, time, id, name, jobs, round}]}。
     apps は画面で絞り込んだ後の応募者（ここに無い方の面接は出さない）。kinds は {iv:true,...}。
     取り込みで入れた面接日（interview_on）は、その方のその日の面接の記録が無い時だけ出す（二重に出さない） */
  function calEvents(apps, ivs, kinds, ym) {
    var on = kinds || {}, by = {}, byId = {}, ivDay = {}, order = { iv: 0, start: 1, due: 2, recv: 3 };
    if (!isYm(ym)) return by;
    (apps || []).forEach(function (a) { if (a && a.id) byId[a.id] = a; });
    function push(kind, date, time, a, round) {
      if (!on[kind] || !isDate(date) || date.slice(0, 7) !== ym) return;
      (by[date] = by[date] || []).push({ kind: kind, label: (CAL_KINDS.filter(function (k) { return k.id === kind; })[0] || {}).label || '', date: date, time: time || '',
        id: a.id, name: str(a.name), jobs: (a.jobs || []).slice(), round: round == null ? null : round });
    }
    (ivs || []).forEach(function (v) {
      var a = v && byId[v.applicant_id], p = v && jstParts(v.held_at);
      if (!a || !p) return;
      ivDay[a.id + '|' + p.date] = 1;
      push('iv', p.date, p.time, a, Number(v.round) || null);
    });
    Object.keys(byId).forEach(function (id) {
      var a = byId[id];
      if (isDate(a.interview_on) && !ivDay[id + '|' + a.interview_on]) push('iv', a.interview_on, '', a, null);
      /* 不採用・辞退・連絡途絶の方は、入職予定日・返答期限を出さない（面接と応募は記録として出す） */
      if (!isEnd(a.stage)) { push('start', a.start_on, '', a); push('due', a.reply_due, '', a); }
      push('recv', a.received_on, '', a);
    });
    Object.keys(by).forEach(function (d) {
      by[d].sort(function (x, y) {
        return (order[x.kind] - order[y.kind]) || (x.time < y.time ? -1 : x.time > y.time ? 1 : 0) || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0);
      });
    });
    return by;
  }

  /* ── 取り込みの文字コード ── */
  /* UTF-8 として読んで置き換え文字（U+FFFD）が出たら Shift_JIS で読み直す。decoder(label) は TextDecoder を作る関数 */
  function decodeCsv(bytes, decoder) {
    var u = '';
    try { u = decoder('utf-8').decode(bytes); } catch (e) { u = ''; }
    if (u && u.indexOf('�') < 0) return { text: u, enc: 'UTF-8' };
    try { return { text: decoder('shift_jis').decode(bytes), enc: 'Shift_JIS' }; } catch (e) { return { text: u, enc: 'UTF-8' }; }
  }

  var api = {
    VERSION: VERSION,
    STAGES: STAGES, END_STAGES: END_STAGES, OUTCOME_REASONS: OUTCOME_REASONS, CHANNELS: CHANNELS,
    DEFAULT_EVAL_ITEMS: DEFAULT_EVAL_ITEMS, DEFAULT_SETTINGS: DEFAULT_SETTINGS, REQUIRED: REQUIRED, IMPORT_MAX: IMPORT_MAX,
    SITE_LABEL: SITE_LABEL, setSiteLabels: setSiteLabels, WORK_LABEL: WORK_LABEL, SETTLE_MS: SETTLE_MS, HEADERS: HEADERS,
    stageOf: stageOf, endOf: endOf, isEnd: isEnd, isStage: isStage, stageLabel: stageLabel, stageRank: stageRank,
    nextStage: nextStage, canMove: canMove,
    normName: normName, importKey: importKey, normDate: normDate, completeYear: completeYear, splitDateNote: splitDateNote,
    ageOn: ageOn, warekiOf: warekiOf, birthInfo: birthInfo, BIRTH_BAD_MSG: BIRTH_BAD_MSG,
    parseResume: parseResume,
    FILE_MAX: FILE_MAX, FILE_PER_APPLICANT: FILE_PER_APPLICANT, pdfCheck: pdfCheck, fileName: fileName, fileSizeText: fileSizeText,
    parseContacts: parseContacts, deriveStage: deriveStage, parseCsv: parseCsv, detectHeader: detectHeader,
    normApplicant: normApplicant, planImport: planImport,
    SOURCE_NAMES: SOURCE_NAMES, canonSource: canonSource, canonSources: canonSources, legacyStaffMatch: legacyStaffMatch, rowHash: rowHash, classifyResult: classifyResult, TEXT_MAX: TEXT_MAX,
    yearTable: yearTable, defaultPeriod: defaultPeriod, boardHidden: boardHidden, countsOf: countsOf,
    buildStaffCreate: buildStaffCreate, missingText: missingText, sentKey: sentKey, labelOf: labelOf,
    sameStaff: sameStaff, staffMatches: staffMatches, sameNameActive: sameNameActive, staffVerdict: staffVerdict, staffWaitMinutes: staffWaitMinutes, staffResult: staffResult,
    firstContactLate: firstContactLate, replyDueState: replyDueState, evalStatusText: evalStatusText, evalVisible: evalVisible,
    evalCheck: evalCheck, normEvalItems: normEvalItems, normSettings: normSettings,
    EVAL_NOTE_MAX: EVAL_NOTE_MAX, EVAL_NG: EVAL_NG, normEvalNotes: normEvalNotes, evalNgHits: evalNgHits, evalNgCheck: evalNgCheck,
    evalCompare: evalCompare, jobList: jobList,
    scheduleBuckets: scheduleBuckets, periodRange: periodRange, rate: rate, funnel: funnel,
    PERIOD_KINDS: PERIOD_KINDS, periodRange2: periodRange2, RETAIN_MONTHS: RETAIN_MONTHS, retainState: retainState,
    COST_MAX: COST_MAX, costAmount: costAmount, normCosts: normCosts, monthsIn: monthsIn, feeMonths: feeMonths,
    passOf: passOf, sourceYield: sourceYield, stepRate: stepRate, yen: yen,
    FOLLOW_KINDS: FOLLOW_KINDS, FOLLOW_ITEMS: FOLLOW_ITEMS, FOLLOW_NOTE_MAX: FOLLOW_NOTE_MAX, FOLLOW_SOON_DAYS: FOLLOW_SOON_DAYS, FOLLOW_START: FOLLOW_START,
    FOLLOW_HINT: FOLLOW_HINT, FOLLOW_NG: FOLLOW_NG, FOLLOW_STATE_LABEL: FOLLOW_STATE_LABEL, followNgHits: followNgHits, followKind: followKind, followOpt: followOpt,
    followTarget: followTarget, normFollowRows: normFollowRows, followPlan: followPlan, followList: followList, followCounts: followCounts,
    followMenuDates: followMenuDates, followTally: followTally, followCheck: followCheck, normFollowNote: normFollowNote,
    retainUntil: retainUntil, purgeable: purgeable, purgeLogRow: purgeLogRow, decodeCsv: decodeCsv,
    parsePosting: parsePosting, postingDup: postingDup, sbSimilar: sbSimilar, sbCsv: sbCsv, SB_COLS: SB_COLS,
    normMailUrl: normMailUrl, mailResult: mailResult, mailRows: mailRows, mailText: mailText, mailSite: mailSite, mailName: mailName, MAIL_MAX: MAIL_MAX, MAIL_TEXT_MAX: MAIL_TEXT_MAX, MAIL_GUESS_WARN: MAIL_GUESS_WARN,
    JOB_WORDS: JOB_WORDS, CAL_KINDS: CAL_KINDS, isYm: isYm, calMonth: calMonth, calEvents: calEvents,
    todayJST: todayJST, addDays: addDays, addMonths: addMonths, daysBetween: daysBetween, isDate: isDate
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AtsCalc = api;
})(typeof window !== 'undefined' ? window : this);
