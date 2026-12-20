/* fs-aud-calc.js — フェイスシートの「渡す相手」（社内用・ケアマネ用・ご家族用）と「渡した控え」の純関数（本人指示 2026-12-20・伏せる範囲と文と位置は仮置き）
 *
 * 画面（facesheet.html の印刷の部品 facesheet-print.js）と試験（check/unit/fs_aud_calc_test.js）が使う。
 * 通信・端末への保存・画面の部品には触らない（localStorage も読まない・書かない）。
 *
 * 約束:
 *   1. 相手の種類は staff（社内用）・cm（ケアマネ用）・family（ご家族用）の3つだけ。知らない値は staff（normKind）
 *   2. 伏せる欄と部品の対応表は、このファイルの MAP の1か所だけに置く（後で代表者の答えで中身だけ直せるように）
 *        secs  … 入居者マスタと逐語同一の「印刷しない欄」の表（PRINT_SECS）のキー。画面は applyPrintHide をそのまま使う
 *        parts … 画面が描く時に付ける印（data-fs-aud-part）の名前。外し方は PART_HOW（row＝セル・行／frame＝欄の枠ごと）
 *      ケアマネ用は表が空（中身は社内用と同じ・紙の余白の印だけ・代表者の決定 2026-12-20）
 *   3. 紙の余白の印の文（pageMark）と画面の一言（note）は、対応表から組み立てる（表と食い違わない）
 *   4. 渡した控え（共通 DB の fs_handout_list・fs_handout_put・fs_handout_void）の答えを確かめ、形の崩れた行は捨てる（listRows）
 *   5. 失敗の種類は nofunc（関数がまだ無い）・denied（権限が無い）・line（届かない）・fail（そのほか）に分ける（rpcKind・家族構成図の genoCloudKind と同じ考え方）
 *   6. 控えに残すのは入居者の番号・相手の種類・渡した日だけ（日付はデータベースの今日・画面からは送らない）
 */
(function (root) {
  'use strict';
  var VERSION = '2026-12-20';
  var KINDS = ['staff', 'cm', 'family'];
  var LABEL = { staff: '社内用', cm: 'ケアマネ用', family: 'ご家族用' };
  /* ── 伏せる対応表（ここだけ）── */
  var MAP = {
    staff:  { secs: [], parts: [] },
    /* ケアマネ用は連絡先を伏せない＝中身は社内用と同じで、紙の余白に「ケアマネ用」と出すだけ（代表者の決定 2026-12-20） */
    cm:     { secs: [], parts: [] },
    family: { secs: ['disease', 'medical', 'meds', 'pastMeds', 'medSupport'], parts: ['legacy', 'psych', 'adlMed', 'nightMed', 'nightNote', 'bedsore', 'dementia', 'dnar', 'hosp'] }
  };
  /* 部品の外し方（画面が使う）。row＝印の付いたセル・行に data-nop-row／frame＝欄の枠に data-nop。
     画面が印（data-fs-aud-part）を付けているのはこの9つだけ（nightMed は夜間の状態の行の「睡眠薬使用有」の□と薬剤名だけ・nightNote は同じ行の補足の自由文だけ・行は残す。bedsore は ADL・状態の褥瘡のセル、dementia は認知・意思疎通の認知症の種類と HDS-R/MMSE の2つのセル、dnar は意向の DNAR のセル、hosp は安全上の注意の帯の「入院中」の札）。部品を足す時は画面の描き方にも印を足す */
  var PART_HOW = { psych: 'row', adlMed: 'row', nightMed: 'row', nightNote: 'row', bedsore: 'row', dementia: 'row', dnar: 'row', hosp: 'row', legacy: 'frame' };
  /* 事務所の描き方で必ず描かれる部品と、その部品が載るカテゴリのパネル（data-panel）。印刷の時、その部品が載るはずのパネルを刷るのに
     印が0件なら、画面は伏せを付けられないとみなして中身を刷らない（fail-closed）。「全体を印刷」は全体のパネル（all）で見る。
     legacy（移行前の記載）・nightNote（夜間の補足）・hosp（入院中の札）は書いてある方・入院中の方だけに描かれるので入れない
     （補足と入院中は、画面が印の外に文字が残っていないかを別に見る） */
  var MUST_PANEL = { psych: 'mind', adlMed: 'adl', nightMed: 'adl', bedsore: 'adl', dementia: 'mind', dnar: 'wishes' };
  /* 画面の一言に出す名前 */
  var SEC_LABEL = { disease: '既往歴・サービス', medical: '医療情報', meds: '薬剤情報', pastMeds: '過去の臨時薬', medSupport: '医療支援経過' };
  var PART_LABEL = { legacy: '移行前の記載', psych: '精神疾患の既往', adlMed: '服薬管理（ADL の表）', nightMed: '夜間の状態の睡眠薬', nightNote: '夜間の状態の補足', bedsore: '褥瘡', dementia: '認知症の種類・HDS-R/MMSE', dnar: 'DNAR', hosp: '入院中の札' };
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

  function normKind(v) { return KINDS.indexOf(v) >= 0 ? v : 'staff'; }
  function label(k) { return LABEL[normKind(k)]; }
  function plan(k) { var m = MAP[normKind(k)]; return { secs: m.secs.slice(), parts: m.parts.slice() }; }
  function partHow(p) { return PART_HOW[p] || null; }
  /* 部品 p の印が必ずあるはずのパネル名（無ければ null）。allMode は「全体を印刷」 */
  function needIn(p, allMode) { return MUST_PANEL[p] ? (allMode ? 'all' : MUST_PANEL[p]) : null; }
  function pageMark(k) { k = normKind(k); return k === 'staff' ? '' : LABEL[k]; }
  /* 画面の一言。社内用は空（今までどおり全部の欄を出す） */
  function note(k) {
    k = normKind(k);
    if (k === 'staff') return '';
    var m = MAP[k];
    if (!m.secs.length && !m.parts.length) return LABEL[k] + 'の紙は、社内用と同じ内容です（紙の余白に「' + LABEL[k] + '」と出ます）。';
    var names = m.secs.map(function (s) { return SEC_LABEL[s]; }).concat(m.parts.map(function (p) { return PART_LABEL[p]; }));
    var tail = m.secs.length ? 'と、サマリ・安全上の注意の帯の同じ内容' : '';
    return LABEL[k] + 'の紙には、' + names.join('／') + tail + 'を出しません。';
  }
  function dateOk(s) {
    var m = DATE_RE.exec(typeof s === 'string' ? s : '');
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    var dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }
  function idOk(v) { return typeof v === 'number' ? (isFinite(v) && v > 0 && Math.floor(v) === v) : (typeof v === 'string' && /^[1-9][0-9]{0,17}$/.test(v)); }
  /* rpc の答え {data, error} を分ける */
  function rpcKind(r) {
    var e = r && r.error;
    if (e) {
      var c = String(e.code == null ? '' : e.code);
      if (c === 'PGRST202' || c === '42883' || /Could not find the function/.test(String(e.message || ''))) return { kind: 'nofunc' };
      if (c === '42501' || /^PGRST30[123]$/.test(c)) return { kind: 'denied' };
      if (!c) return { kind: 'line' };
      return { kind: 'fail', code: c.slice(0, 20) };
    }
    var d = r ? r.data : null;
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { kind: 'fail', code: 'shape' };
    if (d.ok !== true) return { kind: 'fail', code: typeof d.error === 'string' ? d.error.slice(0, 20) : 'shape' };
    return { kind: 'ok', data: d };
  }
  /* fs_handout_list の答え（rpcKind の ok の data）から、形の正しい行だけを {id, to, on} で返す。today も確かめる */
  function listRows(d) {
    var out = { today: null, rows: [] };
    if (!d || typeof d !== 'object') return out;
    out.today = dateOk(d.today) ? d.today : null;
    var rows = Array.isArray(d.rows) ? d.rows : [];
    rows.forEach(function (w) {
      if (!w || typeof w !== 'object') return;
      if (!idOk(w.id) || KINDS.indexOf(w.to) < 0 || !dateOk(w.on)) return;
      out.rows.push({ id: String(w.id), to: w.to, on: w.on });
    });
    return out;
  }
  /* fs_handout_put の答え。written・already の時だけ {state, row}。ほかは null */
  function putResult(d, to) {
    if (!d || typeof d !== 'object' || d.ok !== true) return null;
    if (!idOk(d.id) || !dateOk(d.on) || KINDS.indexOf(to) < 0) return null;
    var st = d.written === true ? 'written' : d.already === true ? 'already' : null;
    return st ? { state: st, row: { id: String(d.id), to: to, on: d.on } } : null;
  }
  /* fs_handout_void の答え。voided・already・notfound か null */
  function voidResult(d) {
    if (!d || typeof d !== 'object') return null;
    if (d.ok === true) return d.voided === true ? 'voided' : d.already === true ? 'already' : null;
    return d.error === 'notfound' ? 'notfound' : null;
  }
  /* 控えの1行の表示文（今年は「12/20 ご家族用」・違う年は「2025/12/20 ご家族用」） */
  function lineText(row, today) {
    if (!row || !dateOk(row.on) || KINDS.indexOf(row.to) < 0) return '';
    var m = DATE_RE.exec(row.on), y = m[1], md = (+m[2]) + '/' + (+m[3]);
    var ty = dateOk(today) ? today.slice(0, 4) : null;
    return (ty === y ? md : (y + '/' + md)) + ' ' + LABEL[row.to];
  }

  var api = { VERSION: VERSION, KINDS: KINDS.slice(), LABEL: LABEL, MAP: MAP, PART_HOW: PART_HOW,
              normKind: normKind, label: label, plan: plan, partHow: partHow, needIn: needIn, pageMark: pageMark, note: note,
              dateOk: dateOk, rpcKind: rpcKind, listRows: listRows, putResult: putResult, voidResult: voidResult, lineText: lineText };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FsAudCalc = api;
})(typeof window !== 'undefined' ? window : this);
