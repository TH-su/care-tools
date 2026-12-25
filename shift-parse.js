/* shift-parse.js — 勤務表の解析の部品（シフト作成・シフト分析が読む）。組み立てでできるファイルなので直さない。
 * 正本はシフト作成の src/logic/symbols.js・timecalc.js・aggregate.js（tools/build-parse.sh がつなぐ）。
 * 読み込むと window.ShiftSymbols・window.ShiftTimecalc・window.ShiftAggregate ができる。 */
/* ===== src/logic/symbols.js ===== */
/* symbols.js — シフト記号の正規化・パース（純粋関数・依存ゼロ）
 * 旧Safari互換のため ?. / ?? / replaceAll は使用しない */
(function () {
  'use strict';

  /* 全角→半角・揺れ正規化 */
  function normalizeCell(raw) {
    if (raw === null || raw === undefined) return '';
    var s = String(raw);
    var FW = '０１２３４５６７８９';
    var out = '';
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      var fi = FW.indexOf(c);
      if (fi >= 0) { out += String(fi); continue; }
      if (c === '（') { out += '('; continue; }
      if (c === '）') { out += ')'; continue; }
      if (c === '：') { out += ':'; continue; }
      if (c === '～' || c === '〜' || c === '−' || c === 'ー' || c === '－' || c === '―') { out += '-'; continue; }
      if (c === '　' || c === ' ' || c === '\t') { continue; }
      out += c;
    }
    return out;
  }

  /* おすすめ配色（区分別・セル背景＋文字色）。記号コード優先・無ければ区分(cat)で適用。
   * 配色は参考シート「希望シフト回答」(条件付き書式)から抽出した色に統一:
   *   早=#ead1dc / 遅=#cfe2f3 / 休系=#fff2cc+赤文字 / 有=#f4cccc / 日勤・夜勤・明け=白。 */
  var RECOMMENDED_BY_CODE = {
    '早':  { color: '#ead1dc', textColor: '#000000' },
    '日1': { color: '#ffffff', textColor: '#000000' },
    '日2': { color: '#ffffff', textColor: '#000000' },
    '日3': { color: '#ffffff', textColor: '#000000' },
    '遅':  { color: '#cfe2f3', textColor: '#000000' },
    '(21': { color: '#ffffff', textColor: '#000000' },
    '(22': { color: '#ffffff', textColor: '#000000' },
    '7)':  { color: '#ffffff', textColor: '#000000' },
    '8)':  { color: '#ffffff', textColor: '#000000' },
    '休':  { color: '#fff2cc', textColor: '#ff0000' },
    '公':  { color: '#fff2cc', textColor: '#ff0000' },
    '希':  { color: '#fff2cc', textColor: '#ff0000', bold: true },
    '有':  { color: '#f4cccc', textColor: '#000000' },
    '明':  { color: '#ffffff', textColor: '#666666' },
    '欠':  { color: '#fff2cc', textColor: '#ff0000', bold: true }
  };
  var RECOMMENDED_BY_CAT = {
    early: { color: '#ead1dc', textColor: '#000000' },
    mid:   { color: '#ffffff', textColor: '#000000' },
    late:  { color: '#cfe2f3', textColor: '#000000' },
    night: { color: '#ffffff', textColor: '#000000' },
    off:   { color: '#fff2cc', textColor: '#ff0000' }
  };

  /* 記号の色をこの区分の行に出してよいか（2026-07-24 追加）。
   * sym.colorDiv が未設定（既存記号すべて）なら true ＝全区分に出す＝従来と完全に同じ挙動。
   * 「9-12」のように通所でだけ意味を持つ記号に colorDiv:'通所' を設定すると、
   * 施設行・訪問行に同じ値を書いても背景色が付かなくなる（値と実働計算には一切影響しない）。 */
  function colorAppliesTo(sym, division) {
    if (!sym || !sym.colorDiv) return true;
    return sym.colorDiv === division;
  }

  function recommendedFor(sym) {
    var byCode = RECOMMENDED_BY_CODE[normalizeCell(sym.code)] || RECOMMENDED_BY_CODE[sym.code];
    if (byCode) return byCode;
    return RECOMMENDED_BY_CAT[sym.cat] || null;
  }

  /* 記号配列におすすめ配色を適用（color/textColor/bold を上書き）。新しい配列を返す */
  function applyRecommendedColors(symbols) {
    var out = [];
    for (var i = 0; i < symbols.length; i++) {
      var s = {};
      for (var k in symbols[i]) s[k] = symbols[i][k];
      var rec = recommendedFor(s);
      if (rec) {
        s.color = rec.color;
        s.textColor = rec.textColor;
        s.bold = !!rec.bold;
      }
      out.push(s);
    }
    return out;
  }

  /* 既定の記号マスタ（マスタ画面から動的に追加・編集される）。おすすめ配色を適用済み */
  var DEFAULT_SYMBOLS = applyRecommendedColors([
    { code: '早',  label: '早番(7:00-16:00)',   type: 'work', start: '7:00',  end: '16:00', cat: 'early' },
    { code: '日1', label: '日勤1(8:00-17:00)',  type: 'work', start: '8:00',  end: '17:00', cat: 'mid' },
    { code: '日2', label: '日勤2(8:30-17:30)',  type: 'work', start: '8:30',  end: '17:30', cat: 'mid' },
    { code: '日3', label: '日勤3(9:00-18:00)',  type: 'work', start: '9:00',  end: '18:00', cat: 'mid' },
    { code: '遅',  label: '遅番(12:00-21:00)',  type: 'work', start: '12:00', end: '21:00', cat: 'late' },
    { code: '(21', label: '夜勤入り21時',  type: 'nightIn',  start: '21:00', pairEnd: '7:00',  cat: 'night' },
    { code: '(22', label: '夜勤入り22時',  type: 'nightIn',  start: '22:00', pairEnd: '8:00',  cat: 'night' },
    { code: '7)',  label: '夜勤上がり7時', type: 'nightOut', end: '7:00',  cat: 'night' },
    { code: '8)',  label: '夜勤上がり8時', type: 'nightOut', end: '8:00',  cat: 'night' },
    { code: '休',  label: '公休',   type: 'off',       cat: 'off' },
    { code: '希',  label: '希望休', type: 'off',       cat: 'off', sub: '希望休' },
    { code: '公',  label: '公休',   type: 'publicOff', cat: 'off' },
    { code: '有',  label: '有給',   type: 'paidOff',   cat: 'off', fixedWork: 8 },
    { code: '明',  label: '夜勤明け', type: 'off',     cat: 'off' }
  ]);

  /* 別名（取込データの揺れ吸収） */
  var ALIASES = { '希休': '希', '有休': '有', '公休': '公', '希望休': '希', '有給': '有' };

  function timeToMin(t) {
    if (t === null || t === undefined) return null;
    var s = normalizeCell(String(t));
    var m = s.match(/^(\d{1,2})(?::(\d{2}))?$/);
    if (!m) return null;
    var h = parseInt(m[1], 10);
    var mm = m[2] ? parseInt(m[2], 10) : 0;
    if (h > 30 || mm > 59) return null;
    return h * 60 + mm;
  }

  function minToTime(min) {
    var h = Math.floor(min / 60), m = min % 60;
    return h + (m ? ':' + (m < 10 ? '0' + m : m) : ':00');
  }

  function findSymbol(symbols, codeNorm) {
    for (var i = 0; i < symbols.length; i++) {
      if (symbols[i].disabled) continue;
      if (normalizeCell(symbols[i].code) === codeNorm) return symbols[i];
    }
    return null;
  }

  var RE_RANGE = /^(\d{1,2}(?::\d{2})?)-(\d{1,2}(?::\d{2})?)$/;
  var RE_NIGHT_OUT = /^(\d{1,2}(?::\d{2})?)\)/;          // 先頭の「7)」
  var RE_NIGHT_IN = /\((\d{1,2}(?::\d{2})?)$/;            // 末尾の「(21」

  /* セル文字列 → パーツ配列
   * 返値: { raw, norm, parts: [ {kind, ...} ], error }
   *  kind: 'work'{startMin,endMin} / 'nightIn'{startMin,pairEndMin} /
   *        'nightOut'{endMin} / 'off' / 'paidOff'{fixedWork} / 'publicOff'
   */
  function parseCell(raw, symbols) {
    if (!symbols) symbols = DEFAULT_SYMBOLS;
    /* 分割勤務（複合セル）: 「7-9 17-21」のように空白で区切られた複数トークンは
     * normalizeCell が空白を除去して1語に潰し解釈不能になる。先に生文字列を空白で分割し、
     * 2語以上なら各トークンを個別に解釈して parts を結合する。これにより早番(7-9)＋遅番(17-21)が
     * 両方カウントされ、実働時間も正しく合算される（汎用・氏名ハードコード非依存）。 */
    var rawStr = (raw === null || raw === undefined) ? '' : String(raw);
    /* 同行(早遅手当なし)の接尾「/同」「／同」を剥がして goudou フラグ化し、本体(早/遅/18-21等)を通常解釈する。
     * freee 出力側がこのフラグで手当なしコード(151/152/153)へ振り分ける。記号「同」の定義は不要。 */
    var goudou = false;
    var gm = rawStr.match(/[\/／][\s　]*同[\s　]*$/);
    if (gm) { goudou = true; rawStr = rawStr.slice(0, gm.index); }
    var toks = rawStr.split(/[\s　\t]+/);
    var nonEmpty = [];
    for (var ti = 0; ti < toks.length; ti++) { if (toks[ti] !== '') nonEmpty.push(toks[ti]); }
    if (nonEmpty.length >= 2) {
      var multi = { raw: raw, norm: normalizeCell(rawStr), parts: [], error: null, goudou: goudou };
      for (var tk = 0; tk < nonEmpty.length; tk++) {
        var sub = parseCell(nonEmpty[tk], symbols);   /* 各トークンは空白を含まない＝単一解釈へ */
        for (var sp = 0; sp < sub.parts.length; sp++) multi.parts.push(sub.parts[sp]);
        if (sub.error && !multi.error) multi.error = sub.error;
        if (sub.paidNightStart) multi.paidNightStart = true;
        if (sub.offBeforeClose) { multi.offBeforeClose = true; multi.offBeforeCloseCode = sub.offBeforeCloseCode; }
        if (sub.nightAltOff) multi.nightAltOff = true;
      }
      return multi;
    }
    var norm = normalizeCell(rawStr);
    var res = { raw: raw, norm: norm, parts: [], error: null, goudou: goudou };
    if (norm === '') return res;
    if (ALIASES[norm]) norm = ALIASES[norm];

    /* 1) 記号マスタ完全一致 */
    var sym = findSymbol(symbols, norm);
    if (sym) { res.parts.push(symbolToPart(sym)); return res; }

    /* 2) 範囲記号 9-12 / 7-8:30 等 */
    var m = norm.match(RE_RANGE);
    if (m) {
      var st = timeToMin(m[1]), en = timeToMin(m[2]);
      if (st !== null && en !== null && en > st && en <= 24 * 60) {
        res.parts.push({ kind: 'work', startMin: st, endMin: en, cat: rangeCat(st, en) });
        return res;
      }
      res.error = '時刻範囲を解釈できません: ' + norm;
      return res;
    }

    /* 3) 夜勤複合 8)(22 ・単独 7) ・ (21 */
    var rest = norm;
    var mo = rest.match(RE_NIGHT_OUT);
    if (mo) {
      var outSym = findSymbol(symbols, mo[1] + ')');
      var endMin = timeToMin(mo[1]);
      res.parts.push({ kind: 'nightOut', endMin: endMin,
        pairKnown: !!outSym });
      rest = rest.slice(mo[0].length);
    } else if (rest.charAt(0) === ')') {
      /* 上がり時刻を書かない明け「)」「)(希」（2026-08-24 依頼）。時刻不明の夜勤上がりとして扱う。
       * これまでは解釈できずCSVに1行も出なかった。実働時間は timecalc が前日の夜勤入りの
       * 定時上がり(pairEnd)で仮計算し「夜勤上がりが未入力」を警告する（従来の未入力時と同じ扱い）。
       * freee 出力では明けの日＝休み扱いのため、時刻が無くても公休/欠勤を決められる。 */
      res.parts.push({ kind: 'nightOut', endMin: null, pairKnown: false });
      rest = rest.slice(1);
    } else {
      /* 夜勤を有給で休んだ明けの日「有)」「有)(21」「有)(」（代表者の決定 2026-12-01）。
       * 「)」の前が休みの記号（有給・公休・休など＝勤務でない記号）なら、その休みとして読む。夜勤の明けの勤務は無い。
       * 夜勤1回分の有給は明けの日に1日として数える（入りの日の「(」は数えない）。勤務の記号（早・日1 など）は対象にしない。 */
      var mOff = rest.match(/^([^()0-9:\-]+)\)/);
      if (mOff) {
        var offCode = ALIASES[mOff[1]] || mOff[1];
        var offSym = findSymbol(symbols, offCode);
        if (offSym && (offSym.type === 'off' || offSym.type === 'paidOff' || offSym.type === 'publicOff')) {
          res.parts.push(symbolToPart(offSym));
          res.offBeforeClose = true;   /* 「有)」の形（前後の日の確かめ paidNightCheck に使う） */
          res.offBeforeCloseCode = mOff[1];
          rest = rest.slice(mOff[0].length);
        }
      }
    }
    if (rest !== '') {
      var mi = rest.match(RE_NIGHT_IN);
      if (mi && rest.charAt(0) === '(') {
        var inSym = findSymbol(symbols, '(' + mi[1]);
        var stMin = timeToMin(mi[1]);
        var part = { kind: 'nightIn', startMin: stMin,
          pairEndMin: inSym && inSym.pairEnd ? timeToMin(inSym.pairEnd) : null };
        res.parts.push(part);
        rest = '';
      } else if (rest === '(') {
        /* 時刻の無い「(」＝夜勤を有給で休む夜の入りの印（明けの日に「有)」と書く・代表者の決定 2026-12-01）。
         * 勤務にも休みにも有給にも数えない（有給は明けの日に1日）。読めない記号として赤くしない。 */
        res.paidNightStart = true;
        rest = '';
      } else if (rest.charAt(0) === '(') {
        /* 「(有」のような夜枠の代替記号 */
        var alt = rest.slice(1);
        if (ALIASES[alt]) alt = ALIASES[alt];
        var altSym = findSymbol(symbols, alt);
        if (altSym && altSym.type !== 'work') {
          res.parts.push(symbolToPart(altSym));
          res.nightAltOff = true;   /* 夜の枠を休みにした「(有」「7)(有」（paidNightCheck に使う・2026-12-01） */
          rest = '';
        }
      }
    }
    if (res.parts.length === 0 && !res.paidNightStart) {
      res.error = '解釈できない記号: ' + norm;
    } else if (rest !== '') {
      res.error = '一部を解釈できません: ' + norm;
    }
    return res;
  }

  function symbolToPart(sym) {
    if (sym.type === 'work') {
      return { kind: 'work', startMin: timeToMin(sym.start), endMin: timeToMin(sym.end), cat: sym.cat || 'mid', code: sym.code };
    }
    if (sym.type === 'nightIn') {
      return { kind: 'nightIn', startMin: timeToMin(sym.start), pairEndMin: timeToMin(sym.pairEnd), code: sym.code };
    }
    if (sym.type === 'nightOut') {
      return { kind: 'nightOut', endMin: timeToMin(sym.end), pairKnown: true, code: sym.code };
    }
    if (sym.type === 'paidOff') {
      return { kind: 'paidOff', fixedWork: (typeof sym.fixedWork === 'number' ? sym.fixedWork : 8), code: sym.code };
    }
    if (sym.type === 'publicOff') return { kind: 'publicOff', code: sym.code };
    return { kind: 'off', code: sym.code, sub: sym.sub || null };
  }

  /* 範囲記号の早遅分類（残数カウント用）:
   *  開始7:30以前=早系 / 終了20:00(1200分)以降=遅系（開始時刻を問わず・要件2「20時までの勤務は遅番」）。
   *  早番（早朝開始）を優先し、それ以外で20時以降まで勤務する枠は全て遅番に計上する。 */
  function rangeCat(startMin, endMin) {
    if (startMin <= 450) return 'early';
    if (endMin >= 1200) return 'late';   /* 20時以降まで勤務＝遅番（例 9-20/11-20/13-20/12-21/17-21 等） */
    return 'mid';
  }

  /* 職員ごとの「早番に数える開始時刻の上限」（2026-09-28・staff.rules.earlyStartMax・分）。
   * 既定（未設定）は従来どおり: 記号の分類・範囲の rangeCat（開始7:30まで＝早番）をそのまま使う。
   * 設定がある職員は、早番に分類された勤務でも開始がこの時刻より遅ければ日勤(mid)として数える
   * （例: 420＝7:00開始までを早番。7:30開始は日勤）。早番の人数の数え方だけを変え、
   * 勤務時間・区分・freee 出力には関わらない。氏名ではなく職員の設定で持つ（個人情報をコードに書かない）。 */
  var EARLY_START_MAX_CHOICES = [420];   /* 画面で選べる値（7:00まで）。未設定＝従来どおり */
  function earlyStartMaxOf(st) {
    var v = (st && st.rules) ? st.rules.earlyStartMax : null;
    return (typeof v === 'number' && isFinite(v) && v >= 0 && v < 1440) ? v : null;
  }
  function effectiveCat(cat, startMin, earlyStartMax) {
    if (cat !== 'early' || typeof earlyStartMax !== 'number') return cat;
    if (typeof startMin !== 'number') return cat;
    return startMin > earlyStartMax ? 'mid' : 'early';
  }

  /* 夜勤上がりの残業判定（表示ハイライト用）。
   * セル先頭の夜勤上がり（例「8)」）の実際の上がり時刻が、前日の夜勤入りの定時上がり(pairEnd)
   * より遅ければ残業。(21=定時7:00→「8)」は残業／(22=定時8:00→「8)」は通常／「7)」は定時。
   * timecalc の残業計算(endMin > nightIn.pairEndMin)と同じ基準。前日入りが特定できなければ非残業扱い。
   * 戻り値: 装飾すべき先頭夜勤上がり文字列の長さ（0=ハイライト無し）。 */
  function leadingNightOutOvertime(prevRaw, cellRaw, symbols) {
    if (!symbols) symbols = DEFAULT_SYMBOLS;
    var s = (cellRaw === null || cellRaw === undefined) ? '' : String(cellRaw);
    var m = s.match(/^(\d{1,2}(?::\d{2})?|[０-９]{1,2}(?:：[０-９]{2})?)[)）]/);  /* 先頭の「8)」「8）」(全角含む) */
    if (!m) return 0;
    var endMin = timeToMin(normalizeCell(m[1]));
    if (endMin === null) return 0;
    var prev = parseCell(prevRaw, symbols);
    var pairEnd = null, i;
    for (i = 0; i < prev.parts.length; i++) {
      if (prev.parts[i].kind === 'nightIn' && prev.parts[i].pairEndMin != null) { pairEnd = prev.parts[i].pairEndMin; break; }
    }
    if (pairEnd === null) return 0;            /* 前日入り不明＝判定不能＝ハイライトしない（安全側） */
    return endMin > pairEnd ? m[0].length : 0; /* 定時より遅い＝残業＝先頭夜勤上がりを装飾 */
  }

  /* ===== 許可パターン反映用（実シフトから使用中の勤務パターンを検出・安全に記号登録） ===== */

  /* 単一トークンが「範囲勤務(9-12 等)」なら正規化情報を返す。②RE_RANGE と完全同条件（en>st・en≤1440）。
   * 返値の start/end は元の左右辺(コロン有無そのまま)＝timeToMin が②と同値になる。cat も rangeCat で②一致。 */
  function parseRangeToken(norm) {
    var m = String(norm == null ? '' : norm).match(RE_RANGE);
    if (!m) return null;
    var st = timeToMin(m[1]), en = timeToMin(m[2]);
    if (st === null || en === null || !(en > st) || en > 24 * 60) return null;
    return { norm: normalizeCell(norm), start: m[1], end: m[2], startMin: st, endMin: en, cat: rangeCat(st, en) };
  }

  /* 範囲値→記号オブジェクト（回帰ゼロのレシピ: type work・start/end=左右辺・cat=rangeCat・色空・太字なし）。 */
  function buildRangeSymbol(r) {
    return { code: r.norm, type: 'work', start: r.start, end: r.end,
             cat: r.cat, color: '', textColor: '', bold: false };
  }

  /* 1職員のセル生値配列から、勤務系の「使用中記号code」と「未登録の範囲パターン」を集める。
   * 休み系(off/paidOff/publicOff)は常時許可のため除外。夜勤複合(8)(22)は 8) と (22 に分解して既存codeを拾う。 */
  function collectUsedWorkTokens(symbols, values) {
    if (!symbols) symbols = DEFAULT_SYMBOLS;
    var codes = [], ranges = [], seenCode = {}, seenRange = {}, i, v;
    function addCode(c) { if (c && !seenCode[c]) { seenCode[c] = 1; codes.push(c); } }
    for (i = 0; i < (values || []).length; i++) {
      v = values[i];
      var raw = (v === null || v === undefined) ? '' : String(v);
      var toks = raw.split(/[\s　\t]+/);
      for (var ti = 0; ti < toks.length; ti++) {
        if (toks[ti] === '') continue;
        var nt = normalizeCell(toks[ti]);
        if (nt === '') continue;
        if (ALIASES[nt]) nt = ALIASES[nt];
        /* ① 既登録記号: 勤務系(work/nightIn/nightOut)のみ採用。休み系は常時許可＝除外 */
        var sym = findSymbol(symbols, nt);
        if (sym) {
          if (sym.type === 'work' || sym.type === 'nightIn' || sym.type === 'nightOut') addCode(sym.code);
          continue;
        }
        /* ② 未登録の範囲勤務 */
        var r = parseRangeToken(nt);
        if (r) { if (!seenRange[r.norm]) { seenRange[r.norm] = 1; ranges.push(r); } continue; }
        /* ③ 夜勤複合 8)(22 → 8) と (22 の既存記号codeを拾う（単独は①で処理済み） */
        var got = false;
        var mo = nt.match(RE_NIGHT_OUT);
        var rest = nt;
        if (mo) { var oSym = findSymbol(symbols, normalizeCell(mo[1] + ')')); if (oSym) { addCode(oSym.code); got = true; } rest = nt.slice(mo[0].length); }
        var mi = rest.match(RE_NIGHT_IN);
        if (mi && rest.charAt(0) === '(') { var iSym = findSymbol(symbols, normalizeCell('(' + mi[1])); if (iSym) { addCode(iSym.code); got = true; } }
        /* got=false（22-8 等の解釈不能・off外）は無視 */
      }
    }
    return { codes: codes, ranges: ranges };
  }

  /* 範囲パターン群を、既存記号(disabled含む)に同codeが無い時だけ「新規記号オブジェクト配列」として返す（末尾追加用・非破壊）。 */
  function registerRangeSymbols(symbols, rangeObjs) {
    var existing = {}, i;
    for (i = 0; i < (symbols || []).length; i++) existing[normalizeCell(symbols[i].code)] = 1;   /* disabled も含めて重複判定 */
    var news = [], seen = {};
    for (i = 0; i < (rangeObjs || []).length; i++) {
      var code = normalizeCell(rangeObjs[i].norm);
      if (!code || existing[code] || seen[code]) continue;
      seen[code] = 1;
      news.push(buildRangeSymbol({ norm: code, start: rangeObjs[i].start, end: rangeObjs[i].end, cat: rangeObjs[i].cat }));
    }
    return news;
  }

  /* 夜勤を有給で休む書き方（入りの日「(」・明けの日「有)」）の前後の日の確かめ（反証レビュー 2026-12-01）。
   * 「(」は赤くしない代わりに、翌日が「有)」で始まらない時と、「有)」の前日に夜勤入りがある時（同じ夜を勤務と有給で二重に数える）に知らせる。
   * prev・cur・next は parseCell の結果（空のマスは null・月の外で分からない時は undefined＝確かめない）。返値は知らせの文の配列（無ければ空）。
   * 同じ人の区分の行が複数ある時は、日ごとに mergeParsed でまとめてから渡す（「(」と「有)」が別の行に入っても誤って知らせない）。 */
  function mergeParsed(list) {
    var out = null;
    for (var i = 0; i < (list || []).length; i++) {
      var p = list[i];
      if (!p) continue;
      if (!out) out = { parts: [], paidNightStart: false, offBeforeClose: false, offBeforeCloseCode: null, nightAltOff: false };
      for (var j = 0; j < p.parts.length; j++) out.parts.push(p.parts[j]);
      if (p.paidNightStart) out.paidNightStart = true;
      if (p.offBeforeClose) { out.offBeforeClose = true; out.offBeforeCloseCode = p.offBeforeCloseCode; }
      if (p.nightAltOff) out.nightAltOff = true;
    }
    return out;
  }
  function paidNightCheck(prev, cur, next) {
    var out = [];
    if (!cur) return out;
    if (cur.paidNightStart && next !== undefined && !(next && next.offBeforeClose)) {
      out.push('「(」の翌日が「有)」ではありません（夜勤を有給で休む時は明けの日に「有)」と書きます。夜勤に入るなら「(21」のように時刻を書きます）');
    }
    if (cur.offBeforeClose && prev) {
      var mk = '「' + (cur.offBeforeCloseCode || '有') + ')」';
      for (var i = 0; i < prev.parts.length; i++) {
        if (prev.parts[i].kind === 'nightIn') {
          out.push('前日に夜勤入りがあるのに' + mk + 'です（同じ夜を勤務と休みで二重に数えていないか確かめてください。休む夜は前日を「(」と書きます）');
          break;
        }
      }
      if (prev.nightAltOff) out.push('前日の夜の枠が休みなのに' + mk + 'です（同じ夜を2回休みに数えていないか確かめてください。休む夜は前日を「(」と書きます）');
    }
    return out;
  }

  var api = {
    paidNightCheck: paidNightCheck,
    mergeParsed: mergeParsed,
    normalizeCell: normalizeCell,
    timeToMin: timeToMin,
    minToTime: minToTime,
    parseCell: parseCell,
    rangeCat: rangeCat,
    EARLY_START_MAX_CHOICES: EARLY_START_MAX_CHOICES,
    earlyStartMaxOf: earlyStartMaxOf,
    effectiveCat: effectiveCat,
    parseRangeToken: parseRangeToken,
    collectUsedWorkTokens: collectUsedWorkTokens,
    registerRangeSymbols: registerRangeSymbols,
    leadingNightOutOvertime: leadingNightOutOvertime,
    DEFAULT_SYMBOLS: DEFAULT_SYMBOLS,
    ALIASES: ALIASES,
    applyRecommendedColors: applyRecommendedColors,
    colorAppliesTo: colorAppliesTo,
    RECOMMENDED_BY_CODE: RECOMMENDED_BY_CODE
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftSymbols = api;
})();
/* ===== src/logic/timecalc.js ===== */
/* timecalc.js — 月間の実働計算
 * 休憩控除・夜勤ペア・残業判定・区分別集計・区分重複時間の控除・夜勤休日×2 */
(function () {
  'use strict';
  var Sym = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./symbols.js') : window.ShiftSymbols;

  var DEFAULT_SETTINGS = {
    breakThresholdH: 6,   // 拘束がこの時間以上で休憩控除（6 or 7）
    breakH: 1,            // 通常勤務の休憩時間
    nightBreakH: 2,       // 夜勤の休憩時間
    paidLeaveCountsAsWork: true, // 有給を実働時間に算入するか
    fteBaseHours: 160     // 常勤換算の分母（4週）
  };

  function fillSettings(s) {
    var out = {};
    for (var k in DEFAULT_SETTINGS) {
      out[k] = (s && typeof s[k] === 'number') ? s[k] : DEFAULT_SETTINGS[k];
    }
    if (s && typeof s.paidLeaveCountsAsWork === 'boolean') out.paidLeaveCountsAsWork = s.paidLeaveCountsAsWork;
    return out;
  }

  /* 範囲勤務の実働分: 拘束 - 休憩 */
  function workMinutes(boundMin, settings) {
    if (boundMin <= 0) return 0;
    var br = boundMin >= settings.breakThresholdH * 60 ? settings.breakH * 60 : 0;
    return boundMin - br;
  }

  /* 区間 [s,e] と区間リストの重なり合計（分） */
  function overlapMinutes(start, end, intervals) {
    var total = 0;
    for (var i = 0; i < intervals.length; i++) {
      var s = Math.max(start, intervals[i][0]);
      var e = Math.min(end, intervals[i][1]);
      if (e > s) total += e - s;
    }
    return total;
  }

  /* 1職員・1ヶ月分の計算
   * rows: [ { division, cells: {day:str}, isMain } ]（シートの区分行に相当）
   * opts.offDayMultiplier: 夜勤専従=2（夜勤の「休」は2日分の休みとして集計）
   * メイン行と他区分行の勤務時間が同日で重複する場合、重複分はメイン行から控除する
   * （例: 訪問「早」7-16 と 通所 9-12 → 通所3h・訪問は 9h-休憩1h-重複3h=5h）
   */
  function computeStaffMonth(opts) {
    var settings = fillSettings(opts.settings);
    var symbols = opts.symbols || Sym.DEFAULT_SYMBOLS;
    var days = opts.days;
    var rows = opts.rows || [];
    var nightSplit = opts.nightSplit || null;
    var offMult = opts.offDayMultiplier || 1;
    var warnings = [];
    var perDay = {};
    var d;
    for (d = 1; d <= days; d++) {
      perDay[d] = { workMin: 0, divMin: {}, cats: [], overtimeMin: 0, attended: false, off: false, paid: false, warnings: [] };
    }

    function addDiv(day, division, min, isNight) {
      if (min <= 0) return;
      var pd = perDay[day];
      pd.workMin += min;
      if (isNight && nightSplit) {
        for (var dv in nightSplit) {
          var portion = Math.round(min * nightSplit[dv]);
          pd.divMin[dv] = (pd.divMin[dv] || 0) + portion;
        }
      } else {
        pd.divMin[division] = (pd.divMin[division] || 0) + min;
      }
    }

    /* 全行を先にパース */
    var parsedRows = [];
    for (var r = 0; r < rows.length; r++) {
      var parsed = {};
      for (d = 1; d <= days; d++) {
        var raw = rows[r].cells ? rows[r].cells[String(d)] : null;
        if (raw === undefined || raw === null || String(raw) === '') { parsed[d] = null; continue; }
        var p = Sym.parseCell(raw, symbols);
        parsed[d] = p;
        if (p.error) {
          perDay[d].warnings.push(p.error);
          warnings.push({ day: d, msg: p.error });
        }
      }
      parsedRows.push({ row: rows[r], parsed: parsed });
    }
    /* 夜勤の有給「(」「有)」の前後の日の確かめ。区分の行をまとめて日ごとに見る（月の最後の日の翌日・1日の前日は分からないので確かめない・2026-12-01） */
    if (Sym.paidNightCheck && Sym.mergeParsed) {
      var mg = {};
      for (d = 1; d <= days; d++) {
        var lst = [];
        for (var rr = 0; rr < parsedRows.length; rr++) lst.push(parsedRows[rr].parsed[d]);
        mg[d] = Sym.mergeParsed(lst);
      }
      for (d = 1; d <= days; d++) {
        var pn = Sym.paidNightCheck(d > 1 ? mg[d - 1] : undefined, mg[d], d < days ? mg[d + 1] : undefined);
        for (var pw = 0; pw < pn.length; pw++) { perDay[d].warnings.push(pn[pw]); warnings.push({ day: d, msg: pn[pw] }); }
      }
    }

    for (d = 1; d <= days; d++) {
      /* 他区分行（非メイン）の勤務区間を収集（重複控除用） */
      var subIntervals = [];
      for (var r1 = 0; r1 < parsedRows.length; r1++) {
        if (parsedRows[r1].row.isMain) continue;
        var cell1 = parsedRows[r1].parsed[d];
        if (!cell1) continue;
        for (var i1 = 0; i1 < cell1.parts.length; i1++) {
          var pt = cell1.parts[i1];
          if (pt.kind === 'work') subIntervals.push([pt.startMin, pt.endMin]);
        }
      }

      for (var r2 = 0; r2 < parsedRows.length; r2++) {
        var row = parsedRows[r2].row;
        var division = row.division;
        var cell = parsedRows[r2].parsed[d];
        if (!cell) continue;
        for (var i = 0; i < cell.parts.length; i++) {
          var part = cell.parts[i];
          if (part.kind === 'work') {
            perDay[d].attended = true;
            /* 早番の数え方は職員の設定（opts.earlyStartMax）で開始時刻を絞れる（2026-09-28・Sym.effectiveCat） */
            if (part.cat) perDay[d].cats.push(Sym.effectiveCat(part.cat, part.startMin, opts.earlyStartMax));
            var bound = part.endMin - part.startMin;
            var work = workMinutes(bound, settings);
            if (row.isMain && subIntervals.length) {
              /* 同日の他区分勤務と重複する時間はメイン区分から控除 */
              work -= overlapMinutes(part.startMin, part.endMin, subIntervals);
              if (work < 0) work = 0;
            }
            addDiv(d, division, work, false);
          } else if (part.kind === 'nightIn') {
            perDay[d].attended = true;
            perDay[d].cats.push('night');
            var endMin = null, paired = false;
            var next = (d < days) ? parsedRows[r2].parsed[d + 1] : null;
            if (next) {
              for (var j = 0; j < next.parts.length; j++) {
                if (next.parts[j].kind === 'nightOut') { endMin = next.parts[j].endMin; paired = true; break; }
              }
            }
            if (endMin === null) {
              endMin = part.pairEndMin;
              if (d < days) {
                var w1 = (d + 1) + '日に夜勤上がりが未入力（標準ペアで仮計算）';
                perDay[d].warnings.push(w1);
                warnings.push({ day: d, msg: w1 });
              }
              if (endMin === null) endMin = 0;
            }
            var nBound = (1440 - part.startMin) + endMin;
            var nWork = nBound - settings.nightBreakH * 60;
            if (nWork < 0) nWork = 0;
            if (part.pairEndMin !== null && paired && endMin > part.pairEndMin) {
              perDay[d].overtimeMin += (endMin - part.pairEndMin);
            }
            addDiv(d, division, nWork, true);
          } else if (part.kind === 'nightOut') {
            perDay[d].attended = true;
            /* 早遅カウント用: 夜勤明け「8)」(上がり8:00)は早番帯を担うため早番に計上する。
             * 集計(cats)のみに反映し、実働時間・区分には不加算（明け勤務は前日夜勤に含む）。 */
            if (part.endMin === 480) perDay[d].cats.push('early');
            if (d > 1) {
              var prev = parsedRows[r2].parsed[d - 1];
              var hasIn = false;
              if (prev) {
                for (var k2 = 0; k2 < prev.parts.length; k2++) {
                  if (prev.parts[k2].kind === 'nightIn') { hasIn = true; break; }
                }
              }
              if (!hasIn) {
                var w2 = '前日に夜勤入りが無い上がり記号';
                perDay[d].warnings.push(w2);
                warnings.push({ day: d, msg: w2 });
              }
            }
          } else if (part.kind === 'paidOff') {
            perDay[d].paid = true;
            if (cell.offBeforeClose) perDay[d].paidNight = true;   /* 夜勤を有給で休んだ明けの日「有)」（休日の数え方に使う・2026-12-02） */
            perDay[d].paidMin = (perDay[d].paidMin || 0) + part.fixedWork * 60;   /* 常勤の確かめ（有休を勤務とみなす）用・設定に関わらず数える */
            /* 有休を入れた行の区分ごと（特定事業所加算の人の要件で、非常勤の休暇を区分ごとに外すため・2026-10-16）。設定に関わらず数える */
            if (!perDay[d].paidDivMin) perDay[d].paidDivMin = {};
            perDay[d].paidDivMin[division] = (perDay[d].paidDivMin[division] || 0) + part.fixedWork * 60;
            if (settings.paidLeaveCountsAsWork) {
              addDiv(d, division, part.fixedWork * 60, false);
            }
          } else if (part.kind === 'off' || part.kind === 'publicOff') {
            perDay[d].off = true;
          }
        }
      }
    }

    /* 集計 */
    var totals = { workMin: 0, divMin: {}, attendDays: 0, offDays: 0, paidDays: 0, overtimeMin: 0, overtimeCount: 0, workMin28: 0, divMin28: {}, paidMin28: 0, paidDivMin28: {} };
    for (var d3 = 1; d3 <= days; d3++) {
      var pd = perDay[d3];
      totals.workMin += pd.workMin;
      totals.overtimeMin += pd.overtimeMin;
      if (pd.overtimeMin > 0) totals.overtimeCount++;
      if (pd.attended) totals.attendDays++;
      /* 休日数(offDays)＝公休/希望休/公休(off/publicOff) ＋ 有給(paid)。
       * 有給休暇は「支払われる休日」のため休日数に算入する（希望休は元から off で算入済）。
       * ただし勤務系を伴う日(例 7)(有＝夜勤明け+有)は attended 優先で出勤扱い＝休日に重複計上しない。
       * 夜勤専従は1件=2日分(offMult)。paidDays は内訳として別途も保持。 */
      /* 夜勤専従（offMult=2）: 「休」などの休みは1件を2日、有給は1件を1日として数える（代表者の決定 2026-12-02「有給の場合は1日・休は2日」）。
       * 前は有給も2日に数え、夜勤を1回有給で休むと出勤が実際の夜勤の回数より1つ少なく出ていた。日勤の職員（offMult=1）はどちらも1日のまま */
      else if (pd.off) totals.offDays += offMult;
      else if (pd.paid) totals.offDays += 1;
      /* 夜勤専従: 夜勤を有給で休んだ1回（明けの日の「有)」）は、同じ日に次の夜勤入りがあっても（「有)(21」）有給の休日1日に数える。
       * 日勤の職員（offMult=1）は今までどおり出勤を先に取る。前からの「7)(有」は変えていない */
      if (pd.attended && offMult > 1 && pd.paidNight) totals.offDays += 1;
      if (pd.paid) totals.paidDays++;
      for (var dv2 in pd.divMin) {
        totals.divMin[dv2] = (totals.divMin[dv2] || 0) + pd.divMin[dv2];
        if (d3 <= 28) totals.divMin28[dv2] = (totals.divMin28[dv2] || 0) + pd.divMin[dv2];
      }
      if (d3 <= 28) totals.workMin28 += pd.workMin;
      if (d3 <= 28 && pd.paidMin) totals.paidMin28 += pd.paidMin;
      if (d3 <= 28 && pd.paidDivMin) { for (var pdv in pd.paidDivMin) totals.paidDivMin28[pdv] = (totals.paidDivMin28[pdv] || 0) + pd.paidDivMin[pdv]; }
    }
    /* 夜勤専従: 出勤カウントが特殊なため「月の日数 − 休日数」を出勤として扱う
     * （未入力の月に適用すると全日出勤になるため、何らかの入力がある場合のみ） */
    if (offMult > 1 && (totals.attendDays > 0 || totals.offDays > 0)) {
      totals.attendDays = days - totals.offDays;
    }
    return { perDay: perDay, totals: totals, warnings: warnings };
  }

  var api = {
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    fillSettings: fillSettings,
    workMinutes: workMinutes,
    overlapMinutes: overlapMinutes,
    computeStaffMonth: computeStaffMonth
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftTimecalc = api;
})();
/* ===== src/logic/aggregate.js ===== */
/* aggregate.js — 全体集計（事業所別の資格割合・常勤換算・早遅カウント） */
(function () {
  'use strict';
  var TC = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./timecalc.js') : window.ShiftTimecalc;

  function hasQual(staff, q) {
    var qs = staff.qualifications || [];
    for (var i = 0; i < qs.length; i++) { if (qs[i] === q) return true; }
    return false;
  }

  /* 指定区分の実働分(分)を、母集団の総分(den)と資格者分(num)に分けて返す。
   * 母集団=各人 divMin[division]>0 かつ active!==false かつ countInHeadcount!==false（休職/退職/役員除外）。
   * quals: いずれかの資格を持てば num に算入（例: ['介護福祉士'] / ['介護福祉士','実務者研修']）。 */
  function qualMinByDivision(staffList, monthResults, division, quals) {
    var den = 0, num = 0;
    for (var i = 0; i < staffList.length; i++) {
      var st = staffList[i];
      var res = monthResults[st.id];
      if (!res || st.active === false || st.countInHeadcount === false) continue;
      var min = res.totals.divMin[division] || 0;
      if (min <= 0) continue;
      den += min;
      for (var q = 0; q < quals.length; q++) {
        if (hasQual(st, quals[q])) { num += min; break; }
      }
    }
    return { den: den, num: num };
  }

  /* 指定区分の実働に占める資格者割合（%）。qualMinByDivision の den/num から算出（数値は従来同一） */
  function qualPctByDivision(staffList, monthResults, division, quals) {
    var r = qualMinByDivision(staffList, monthResults, division, quals);
    return r.den > 0 ? Math.round(r.num / r.den * 1000) / 10 : 0;
  }

  /* 常勤換算（標準様式1 の数え方・2026-10-16 本人選択）。
   * 様式の記入方法: 常勤換算方法は非常勤の従業者についての方法＝常勤の従業者は実人数で数える。
   * 常勤換算後の人数は「常勤換算の対象時間数（週平均）÷ 常勤が週に勤務すべき時間数」で小数点第2位以下切り捨て。
   * 1人の入力時間は常勤の勤務すべき時間数が上限。
   * 勤務形態（職員マスタで手で入れる・st.workForm）:
   *   A 常勤で専従 … 実人数で1人（換算しない）
   *   B 常勤で兼務 … その区分で働いた時間で換算（本人選択「その事業所の時間で換算」）
   *   C・D 非常勤 … その区分の時間で換算（上限あり）
   *   未設定 … 今までの数え方のまま（時間で換算・上限なし）
   * 常勤の確かめ（A・B）: 4週の勤務（有休は勤務とみなす・本人選択）が常勤の時間に届かなければ知らせる。
   *   短時間勤務制度（st.shortTime）の職員は週30時間以上なら届いたものとする（様式の注記）。
   * 戻り値は区分ごとに { full, convMin, weekAvgH, conv, total, rows, warns }。total は full + conv。 */
  var WORK_FORMS = { A: 1, B: 1, C: 1, D: 1 };
  function workFormOf(st) { var f = st && st.workForm; return (typeof f === 'string' && WORK_FORMS[f]) ? f : ''; }
  function floor1(x) { return Math.floor(x * 10 + 1e-9) / 10; }
  function fteStdByDivision(staffList, monthResults, settings) {
    var s = TC.fillSettings(settings);
    var base = (s && s.fteBaseHours > 0) ? s.fteBaseHours : 0;
    var baseMin = base * 60;
    var out = {};
    function slot(dv) {
      if (!out[dv]) out[dv] = { full: 0, convMin: 0, weekAvgH: 0, conv: 0, total: 0, rows: {}, warns: [] };
      return out[dv];
    }
    for (var i = 0; i < staffList.length; i++) {
      var st = staffList[i];
      var res = monthResults[st.id];
      if (!res || st.active === false || st.countInHeadcount === false) continue;
      var form = workFormOf(st);
      var d28 = res.totals.divMin28 || {};
      var allMin = 0, nDiv = 0, dv;
      for (dv in d28) { if (d28[dv] > 0) { allMin += d28[dv]; nDiv++; } }
      /* 常勤の確かめに使う4週の勤務（有休を勤務とみなす）。有休を実働に入れない設定の時だけ有休の時間を足す */
      var fullMin = allMin + (s.paidLeaveCountsAsWork ? 0 : (res.totals.paidMin28 || 0));
      var shortOk = !!st.shortTime && fullMin >= 30 * 4 * 60;
      var fullShort = (form === 'A' || form === 'B') && baseMin > 0 && fullMin < baseMin && !shortOk;
      for (dv in d28) {
        var min = d28[dv] || 0;
        if (min <= 0) continue;
        var o = slot(dv), row = { form: form, kind: 'conv', min: min, convMin: 0 };
        /* A を1人と数えるのは主区分だけ（反証レビュー指摘: 応援・夜勤折半で区分ごとに1人ずつ数えていた）。
         * ほかの区分の勤務は時間で換算し（上限あり）、知らせる */
        if (form === 'A' && dv === (st.mainDivision || '施設')) {
          row.kind = 'full'; o.full += 1;
          if (nDiv > 1) o.warns.push({ sid: st.id, msg: '常勤で専従（A）ですが、ほかの区分にも勤務があります（ほかの区分の分は時間で換算しています）' });
        } else if (form === 'A') {
          row.convMin = baseMin > 0 ? Math.min(min, baseMin) : min;
          o.convMin += row.convMin;
          o.warns.push({ sid: st.id, msg: '常勤で専従（A）の職員の、主区分（' + (st.mainDivision || '施設') + '）以外の勤務です（時間で換算しています）' });
        } else {
          row.convMin = (form === '' || baseMin <= 0) ? min : Math.min(min, baseMin);   /* 未設定は今までどおり上限なし */
          o.convMin += row.convMin;
        }
        if (fullShort) o.warns.push({ sid: st.id, msg: '常勤（' + form + '）ですが、4週の勤務が常勤の時間（' + base + 'h）に届いていません' });
        o.rows[st.id] = row;
      }
    }
    for (var k in out) {
      var x = out[k];
      x.weekAvgH = Math.round(x.convMin / 60 / 4 * 100) / 100;
      x.conv = base ? floor1(x.convMin / 60 / base) : 0;
      x.total = Math.round((x.full + x.conv) * 10) / 10;
    }
    return out;
  }

  /* 職員配列 + 各人の computeStaffMonth 結果 → 月間指標
   * 介護福祉士割合は訪問介護（特定事業所加算の人材要件）の実働ベースで算出 */
  function computeMetrics(staffList, monthResults, settings) {
    var s = TC.fillSettings(settings);
    var totalMin = 0;
    var divMin28 = {};
    for (var i = 0; i < staffList.length; i++) {
      var st = staffList[i];
      var res = monthResults[st.id];
      if (!res || st.active === false) continue;
      if (st.countInHeadcount === false) continue;
      totalMin += res.totals.workMin;
      for (var dv in res.totals.divMin28) {
        divMin28[dv] = (divMin28[dv] || 0) + res.totals.divMin28[dv];
      }
    }
    /* 常勤換算は標準様式1 の数え方（fteStdByDivision・2026-10-16）。0/不正値の分母は 0（Infinity/NaN を出さない） */
    var fteStd = fteStdByDivision(staffList, monthResults, settings);
    var fte = {};
    for (var dv2 in divMin28) fte[dv2] = fteStd[dv2] ? fteStd[dv2].total : 0;
    /* 行政報告用 訪問資格別 実働分(①訪問総/②うち介福/③うち介福+実務者)。分母denは①、②③はnum */
    var visitKaifuku = qualMinByDivision(staffList, monthResults, '訪問', ['介護福祉士']);
    var visitKaifukuJitsumu = qualMinByDivision(staffList, monthResults, '訪問', ['介護福祉士', '実務者研修']);
    return {
      kaifukuPctVisit: qualPctByDivision(staffList, monthResults, '訪問', ['介護福祉士']),
      kaifukuJitsumuPctVisit: qualPctByDivision(staffList, monthResults, '訪問', ['介護福祉士', '実務者研修']),
      visitTotalMin: visitKaifuku.den,               /* ① 訪問勤務時間合計(分) */
      visitKaifukuMin: visitKaifuku.num,             /* ② うち介護福祉士(分) */
      visitKaifukuJitsumuMin: visitKaifukuJitsumu.num, /* ③ うち介護福祉士＋実務者研修(分) */
      totalHours: Math.round(totalMin / 60 * 100) / 100,
      fteByDivision: fte,
      fteStd: fteStd
    };
  }

  /* 日別の早番・遅番割当数 { day: {early:n, late:n, night:n} } */
  function countCats(staffList, monthResults, days) {
    var out = {};
    for (var d = 1; d <= days; d++) out[d] = { early: 0, late: 0, night: 0, mid: 0 };
    for (var i = 0; i < staffList.length; i++) {
      var st = staffList[i];
      if (st.active === false || st.countInHeadcount === false) continue;
      var res = monthResults[st.id];
      if (!res) continue;
      for (var d2 = 1; d2 <= days; d2++) {
        var cats = res.perDay[d2] ? res.perDay[d2].cats : [];
        var seen = {};
        for (var j = 0; j < cats.length; j++) {
          var c = cats[j];
          if (seen[c]) continue;
          seen[c] = true;
          if (out[d2][c] !== undefined) out[d2][c]++;
        }
      }
    }
    return out;
  }

  /* 日別「訪問介護員(group='visit')の休み数」を数える純粋関数。
   * 夜勤(group='night')・デイ(group='day'=通所)は対象外。集計は各職員の主セル(cells)のみ。
   * isOff(v): セル文字列が休系(休/公/希/有/欠)なら true を返す判定関数。
   * isVisible(st): 当月に表示・集計対象なら true（退職・休職を除外）。省略時は active!==false。
   * 返値: 配列 counts（counts[d] が日d の人数、d=1..days）。 */
  function countVisitOffDays(staff, cells, days, isOff, isVisible) {
    var counts = [], d;
    for (d = 1; d <= days; d++) counts[d] = 0;
    for (var i = 0; i < staff.length; i++) {
      var st = staff[i];
      if (isVisible ? !isVisible(st) : st.active === false) continue;
      if ((st.group || 'visit') !== 'visit') continue;
      var c = (cells && cells[st.id]) || {};
      for (d = 1; d <= days; d++) {
        var v = c[String(d)] || '';
        if (v !== '' && isOff(v)) counts[d]++;
      }
    }
    return counts;
  }

  /* 日別「デイサービス(通所)の職種別出勤者数」を数える純粋関数。
   * 返値: 配列 out（out[d] = {care, nurse, total, careHelp, nurseHelp, totalHelp}）。
   *   care/nurse/total は従来どおり【デイ所属＋応援の合算】（後方互換）。
   *   *Help は そのうち応援(他部署からのヘルプ)ぶん。デイ所属のみ＝ care - careHelp。
   * - mainDivision==='通所' の職員: 主セル(cells)が勤務日(isWork)なら計上。
   * - それ以外(施設/訪問メイン)の職員: 従区分 subCells['通所'] に勤務があれば「通所応援」として計上。
   * - countInHeadcount===false の職員（役員など「頭数に入れない」設定）は数えない。
   *   他の全集計（computeMetrics/countCats/qualPct 等）と同じ基準。ここだけ見ていなかったため、
   *   頭数外の勤務入力が介護士数へ +1 されていた（2026-08-14 修正）。
   * - isNurse(st): 看護師/准看護師資格なら true（→看護師、else 介護士）。
   * - isWork(v): セル文字列が勤務(出勤)なら true（休/公/希/有/欠・空欄は false）。
   * - isVisible(st): 当月に表示対象なら true（省略時 active!==false）。 */
  /* ── タイミー枠（2026-12-04 本人指示「タイミー枠のマスに人数の数字を入れ、その数字を人数として数える」）──
   * タイミー枠＝氏名に「タイミー」を含む職員。印刷に出さない職員の既定（grid.js の staffNoPrint）と同じ正規表現を使う。
   * マスタの「印刷に出す」（noPrint）の上書きには左右されない（紙に出すかと、数え方は別の決まり） */
  var TIMEE_NAME_RE = /タイミー/;
  function isTimeeStaff(st) { return TIMEE_NAME_RE.test(String((st && st.name) || '')); }
  /* タイミー枠のマスの人数。前後の空白（全角も）を除き、全角数字を半角に直して数字だけの時にその整数（0 も可・上限なし）。
   * それ以外（「3人」「9-16」・空）は null */
  function timeeCount(v) {
    if (v === null || v === undefined) return null;
    var s = String(v).replace(/^[\s　]+|[\s　]+$/g, '').replace(/[０-９]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFF10 + 48);
    });
    return /^\d+$/.test(s) ? parseInt(s, 10) : null;
  }
  /* タイミー枠の人数を数えるマス＝通所の行。主区分が通所なら主セル、それ以外は通所の行（subCells['通所']）。
   * 本番の枠はデイの区画（group==='day'）に置いたまま主区分が通所でなく、施設・訪問の行を隠して通所の行に数字を入れている（2026-12-04 実測）ので、
   * 区画では決めない */
  function timeeUsesMain(st) { return !!st && st.mainDivision === '通所'; }
  /* タイミー枠の数字をヘルプ（「3+…」の右）に入れるか: デイの区画の枠・主区分が通所の枠はデイの人数そのものなので入れない */
  function timeeIsHelp(st) { return !(st && (st.group === 'day' || st.mainDivision === '通所')); }
  /* タイミー枠の職種: 看護師の資格があるか氏名に「看」を含めば看護師、ほかは介護士 */
  function timeeIsNurse(st, isNurse) { return !!(isNurse && isNurse(st)) || /看/.test(String((st && st.name) || '')); }
  /* 人数の数字として数える行か（主区分が通所なら主の行・それ以外は通所の応援の行だけ）。ほかの行の数字は今までどおり記号の誤り（反証レビュー 2026-12-04） */
  function timeeCountsRow(st, division, isMain) { return timeeUsesMain(st) ? !!isMain : (!isMain && division === '通所'); }

  /* タイミー介・タイミー看の自動の数（2026-12-10 本人指示）: デイは1日に合計7人、うち看護師（准看護師を含む）2人が毎日必須。
   * 看護師の不足＝2 − 看護師の数（タイミー枠を除く）、介護士の必要数＝7 − max(看護師の数, 2)、介護士の不足＝必要数 − 介護士の数（タイミー枠を除く）。
   * 返すのは、その日にタイミー枠の数字を入れるマスの一覧（各職種の最初のタイミー枠だけ・数えない行やタイミー枠の無い職種は出さない）。
   * 書き換えてよいのは、空か数字だけのマス（「休」などの記号のマスは触らない）。 */
  var DAY_TOTAL_NEED = 7, DAY_NURSE_NEED = 2;
  function timeeAutoCells(staff, cells, subCells, day, isNurse, isWork, isVisible) {
    var others = [], timees = [], i, st;
    for (i = 0; i < staff.length; i++) {
      st = staff[i];
      if (isVisible ? !isVisible(st) : st.active === false) continue;
      if (!isTimeeStaff(st)) { others.push(st); continue; }
      /* 書く先はデイの枠だけ（デイの区画か主区分が通所・通所の行を隠していない）。ほかのタイミー枠には書かない（反証レビュー 2026-12-10） */
      if ((st.group === 'day' || st.mainDivision === '通所') && (st.mainDivision === '通所' || (st.hiddenDivisions || []).indexOf('通所') < 0)) timees.push(st);
    }
    var c = countDaycareByProfession(others, cells, subCells, day, isNurse, isWork, null)[day] || {};
    var nurse = c.nurse || 0, care = c.care || 0;
    var need = { nurse: Math.max(0, DAY_NURSE_NEED - nurse), care: Math.max(0, (DAY_TOTAL_NEED - Math.max(nurse, DAY_NURSE_NEED)) - care) };
    var out = [], done = {};
    for (i = 0; i < timees.length; i++) {
      st = timees[i];
      var kind = timeeIsNurse(st, isNurse) ? 'nurse' : 'care';
      if (done[kind]) continue;
      done[kind] = true;
      var main = timeeUsesMain(st);
      var cur = main ? ((cells && cells[st.id]) || {})[String(day)] : (((subCells && subCells[st.id]) || {})['通所'] || {})[String(day)];
      cur = (cur === undefined || cur === null) ? '' : String(cur);
      if (cur !== '' && timeeCount(cur) === null) continue;   /* 記号のマス（休など）は触らない */
      out.push({ sid: st.id, main: main, division: main ? null : '通所', kind: kind, value: String(need[kind]), cur: cur });
    }
    return out;
  }

  function countDaycareByProfession(staff, cells, subCells, days, isNurse, isWork, isVisible) {
    var out = [], d;
    for (d = 1; d <= days; d++) out[d] = { care: 0, nurse: 0, total: 0, careHelp: 0, nurseHelp: 0, totalHelp: 0 };
    for (var i = 0; i < staff.length; i++) {
      var st = staff[i];
      if (isVisible ? !isVisible(st) : st.active === false) continue;
      var timee = isTimeeStaff(st);
      /* タイミー枠の数字は「頭数に入れない」（countInHeadcount===false）でも数える（2026-12-04 本人指示） */
      if (st.countInHeadcount === false && !timee) continue;
      var nurse = !!(isNurse && isNurse(st));
      var isDaycare = (st.mainDivision === '通所');
      var mainCells = (cells && cells[st.id]) || {};
      var tsuusho = ((subCells && subCells[st.id]) || {})['通所'] || {};
      var tMain = timee && timeeUsesMain(st), tNurse = timee && timeeIsNurse(st, isNurse), tHelp = timee && timeeIsHelp(st);
      for (d = 1; d <= days; d++) {
        if (timee) {
          /* 数字のマスはその数だけ足す。デイの区画でも主区分が通所でもない枠だけヘルプ（「3+…」）に入れる */
          var tn = timeeCount(tMain ? mainCells[String(d)] : tsuusho[String(d)]);
          if (tn !== null) {
            if (tNurse) { out[d].nurse += tn; if (tHelp) out[d].nurseHelp += tn; }
            else { out[d].care += tn; if (tHelp) out[d].careHelp += tn; }
          }
          if (st.countInHeadcount === false) continue;   /* 数字でない値は今までどおり頭数の設定を見る */
        }
        var v = isDaycare ? (mainCells[String(d)] || '') : (tsuusho[String(d)] || '');
        if (timee && timeeCount(v) !== null) continue;   /* 数字は上で数えた（同じマスを2度数えない） */
        if (v !== '' && isWork && isWork(v)) {
          /* タイミー枠は数字の時と同じ看護・ヘルプの分け方で1人と数える（同じ枠で 9-14 と数字の数え方をそろえる・反証レビュー 2026-12-04） */
          var cNurse = timee ? tNurse : nurse, cHelp = timee ? tHelp : !isDaycare;
          if (cNurse) { out[d].nurse++; if (cHelp) out[d].nurseHelp++; }
          else { out[d].care++; if (cHelp) out[d].careHelp++; }
        }
      }
    }
    for (d = 1; d <= days; d++) {
      out[d].total = out[d].care + out[d].nurse;
      out[d].totalHelp = out[d].careHelp + out[d].nurseHelp;
    }
    return out;
  }

  /* 連勤上限の既定値（この値＝「未設定」とみなす。空欄保存時も同じ扱い） */
  var CONS_DEFAULT = 4;

  /* 連勤オレンジ枠の判定ルールを解決する（2026-07-24 追加・純粋関数）。
   *
   * masterSt = マスタ現在値の職員（見つからなければ null）／ snapSt = 当月の凍結名簿の職員。
   *  ① 閾値は【マスタ現在値】を優先する。連勤上限は運用ルールでありスケジュールデータではないため、
   *     確定月の凍結名簿に引きずられると「マスタで直しても過去月に反映されない」状態になる
   *     （許可パターンで先に同じ整理をした 076b817 と同じ考え方）。マスタに居ない職員（退職等）は凍結名簿へフォールバック。
   *  ② 個人設定に【既定値と異なる】連勤上限が入っている職員は、オレンジを出さない（suppress）。
   *     本人の事情を承知のうえで組んでいるため警告が不要、という運用判断。
   *     空欄(null/undefined)と既定値(4)はどちらも「未設定」＝従来どおり4連勤超でオレンジを出す。
   *  ※ 自動作成(autoassign)は従来どおり maxConsecutive を上限として使う＝組み方の制御は変えない。
   *
   * 返り値: { maxC: 閾値, suppress: オレンジを出さないか } */
  function resolveConsRule(masterSt, snapSt) {
    var src = masterSt || snapSt || null;
    var mc = (src && src.rules) ? src.rules.maxConsecutive : null;
    var valid = (typeof mc === 'number' && isFinite(mc) && mc > 0);
    return {
      maxC: valid ? mc : CONS_DEFAULT,
      suppress: valid && mc !== CONS_DEFAULT
    };
  }

  /* ── 特定事業所加算の人の要件（訪問介護・告示95号 第三号イ(5)(6)・2026-10-16 本人選択「(5)と(6)だけ」）──
   * (5) 介護福祉士等の割合: 訪問介護員等の総数（サービス提供責任者を含む＝運営基準 第5条第2項の読み）のうち
   *     介護福祉士 30%以上、または 介護福祉士・実務者研修修了者等 50%以上。常勤換算で、前年度（3月を除く）か前3月の1月あたりの平均。
   *     看護師は1級課程修了者に含めてよい（老企36号 第2の2(12)②）。准看護師は県の計算様式の注記だけが根拠＝参考の行に分ける。
   *     初任者研修は数えない（告示の列挙に無い）。資格は「各月の前月の末日時点」だが、マスタに取得日が無いため今の資格で数える。
   * 月ごとの常勤換算（宮崎県の計算様式の形・国の文書には端数処理の定めが見当たらない）:
   *   常勤で専従（A）が主区分の訪問なら1人。ほかは訪問の時間 ÷ 常勤の時間（1人あたり常勤の時間が上限・勤務形態が未設定でも上限あり＝
   *   様式1 の数え方 fteStdByDivision とはここが違う）。時間は様式1と同じ 1〜28日・fteBaseHours。
   *   端数: 分子（資格者）の換算分は小数点第2位以下切り捨て。分母（総数）は切り捨てない（小数点第3位で切り上げ）。
   *   県の様式は両方を切り捨てるが、分母を切り捨てると割合が上に振れ、届いていないのに「満たす」と出るため（反証レビュー指摘）。
   *   休暇: 常勤（A・B）は勤務とみなす（暦月1月以内）。非常勤（C・D・未設定）は含めない（平成14年3月28日の事務連絡）。
   *   有休は入れた行の区分で見る（timecalc の paidDivMin28。応援の行の有休を主区分のものと取り違えない）。
   * (6) サービス提供責任者: 全員が 実務経験3年以上の介護福祉士、または5年以上の実務者研修修了者等（看護師を含む）。
   *     経験は職員マスタの「介護の実務経験の起算日」（careExpSince・手で入れる）から、その月の前月の末日時点で数える。 */
  var TOKUTEI_DIV = '訪問';
  var Q_KF = ['介護福祉士'];
  var Q_50 = ['介護福祉士', '実務者研修', '看護師'];
  var Q_50J = ['介護福祉士', '実務者研修', '看護師', '准看護師'];
  function hasAnyQual(st, qs) { for (var i = 0; i < qs.length; i++) if (hasQual(st, qs[i])) return true; return false; }
  function tkGroup() { return { full: 0, convMin: 0, fte: 0 }; }
  function tkFinish(g, baseMin) { g.fte = Math.round((g.full + (baseMin > 0 ? floor1(g.convMin / baseMin) : 0)) * 10) / 10; return g; }
  /* 分母（総数）用: 切り捨てない。小数点第3位で切り上げ（割合を甘く見せない向き） */
  function tkFinishDen(g, baseMin) { var x = g.full + (baseMin > 0 ? g.convMin / baseMin : 0); g.fte = Math.ceil(x * 100 - 1e-9) / 100; return g; }

  /* 前月の末日（'YYYY-MM-DD'）。ym は 'YYYY-MM' */
  function prevMonthEnd(ym) {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    var d = new Date(y, m - 1, 0);
    return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate();
  }
  /* since（起算日＝1日目）から asOf（その日まで）に勤めた満年数（どちらも 'YYYY-MM-DD'）。
   * 起算日を1日目に数える＝ 2023-04-01〜2026-03-31 は満3年（反証レビュー指摘: 誕生日の数え方だと1日厳しくなる）。
   * 不正な日付は -1。起算日が asOf より後は -2 */
  function fullYears(since, asOf) {
    var re = /^(\d{4})-(\d{2})-(\d{2})$/;
    var a = re.exec(String(since || '')), b = re.exec(String(asOf || ''));
    if (!a || !b) return -1;
    var nx = new Date(+b[1], +b[2] - 1, +b[3] + 1);   /* asOf の翌日と比べる */
    var by = nx.getFullYear(), bm = nx.getMonth() + 1, bd = nx.getDate();
    var ay = +a[1], am = +a[2], ad = +a[3];
    if (ay > by || (ay === by && (am > bm || (am === bm && ad >= bd)))) return -2;   /* 起算日が asOf の翌日以降＝asOf より後 */
    var n = by - ay;
    if (bm < am || (bm === am && bd < ad)) n--;
    return n;
  }
  /* サービス提供責任者1人の判定。expSince は起算日（マスタの値を優先して呼び出し側で渡す） */
  function svcMgrCheck(st, expSince, asOf) {
    var yrs = expSince ? fullYears(expSince, asOf) : -1;
    var kf = hasQual(st, '介護福祉士');
    var other = hasAnyQual(st, ['実務者研修', '看護師']);
    var need = kf ? 3 : (other ? 5 : 0);
    var r = { sid: st.id, kf: kf, need: need, years: yrs, ok: false, reason: '' };
    if (!need) { r.reason = '資格が要件に当たりません（介護福祉士・実務者研修・看護師のどれも無い）'; return r; }
    if (!expSince || yrs === -1) { r.reason = expSince ? '介護の実務経験の起算日の形が読めません（' + expSince + '）' : '介護の実務経験の起算日が未入力です'; return r; }
    if (yrs < 0) { r.reason = '介護の実務経験の起算日（' + expSince + '）が ' + asOf + ' より後です'; return r; }
    if (yrs >= need) { r.ok = true; return r; }
    r.reason = '実務経験が' + need + '年に届いていません（' + asOf + ' 時点で満' + yrs + '年）';
    return r;
  }

  /* 1か月分。staffList はその月の名簿、monthResults はその月の computeStaffMonth の結果。
   * expOf(st) はその職員の起算日を返す関数（省略時は st.careExpSince）。ym は 'YYYY-MM' */
  function tokuteiMonth(staffList, monthResults, settings, ym, expOf) {
    var s = TC.fillSettings(settings);
    var baseMin = (s && s.fteBaseHours > 0) ? s.fteBaseHours * 60 : 0;
    var den = tkGroup(), kf = tkGroup(), g50 = tkGroup(), g50j = tkGroup();
    var persons = 0, svc = [], asOf = prevMonthEnd(ym);
    for (var i = 0; i < staffList.length; i++) {
      var st = staffList[i];
      var res = monthResults[st.id];
      if (!res || st.active === false || st.countInHeadcount === false) continue;
      var form = workFormOf(st);
      var main = (st.mainDivision || '施設') === TOKUTEI_DIV;
      var min = (res.totals.divMin28 || {})[TOKUTEI_DIV] || 0;
      var paid = (res.totals.paidDivMin28 || {})[TOKUTEI_DIV] || 0;   /* 訪問の行に入れた有休だけ */
      if (paid > 0) {
        if ((form === 'A' || form === 'B') && !s.paidLeaveCountsAsWork) min += paid;          /* 常勤の休暇は勤務とみなす */
        else if (form !== 'A' && form !== 'B' && s.paidLeaveCountsAsWork) min = Math.max(0, min - paid);   /* 非常勤の休暇は含めない */
      }
      var isFull = form === 'A' && main && (min > 0 || paid > 0);
      if (!isFull && min <= 0) {
        /* 訪問の勤務が無い月のサービス提供責任者も表から消さない（反証レビュー指摘: 黙って抜けると残りの人だけで「満たす」と並ぶ） */
        if (st.serviceManager) {
          var c0 = svcMgrCheck(st, expOf ? expOf(st) : st.careExpSince, asOf);
          c0.fullTime = form === 'A' || form === 'B';
          c0.noWork = true;
          svc.push(c0);
        }
        continue;
      }
      persons++;
      var conv = isFull ? 0 : (baseMin > 0 ? Math.min(min, baseMin) : min);
      var add = function (g) { if (isFull) g.full += 1; else g.convMin += conv; };
      add(den);
      if (hasAnyQual(st, Q_KF)) add(kf);
      if (hasAnyQual(st, Q_50)) add(g50);
      if (hasAnyQual(st, Q_50J)) add(g50j);
      if (st.serviceManager) {
        var c = svcMgrCheck(st, expOf ? expOf(st) : st.careExpSince, asOf);
        c.fullTime = form === 'A' || form === 'B';
        svc.push(c);
      }
    }
    tkFinishDen(den, baseMin); tkFinish(kf, baseMin); tkFinish(g50, baseMin); tkFinish(g50j, baseMin);
    var svcOk = 0, svcFull = 0;
    for (var k = 0; k < svc.length; k++) { if (svc[k].ok) svcOk++; if (svc[k].fullTime) svcFull++; }
    return { ym: ym, persons: persons, den: den, kf: kf, g50: g50, g50j: g50j, asOf: asOf,
      svc: svc, svcOk: svcOk, svcFull: svcFull, svcAllOk: svc.length > 0 && svcOk === svc.length };
  }

  /* 割合（%）。小数点第2位以下切り捨て（基準に届いたかを甘く見せない） */
  function tkPct(num, den) { return den > 0 ? floor1(num / den * 100) : null; }
  /* 期間の平均。months は tokuteiMonth の結果（データの無い月は渡さない）。 */
  function tokuteiPeriod(months) {
    var n = months.length, s = { den: 0, kf: 0, g50: 0, g50j: 0 };
    for (var i = 0; i < n; i++) { s.den += months[i].den.fte; s.kf += months[i].kf.fte; s.g50 += months[i].g50.fte; s.g50j += months[i].g50j.fte; }
    var avg = function (v) { return n ? Math.round(v / n * 100) / 100 : 0; };
    var r = { n: n, den: avg(s.den), kf: avg(s.kf), g50: avg(s.g50), g50j: avg(s.g50j) };
    /* 割合は合計どうしで割る（平均の丸めを割合へ持ち込まない） */
    r.kfPct = tkPct(s.kf, s.den); r.g50Pct = tkPct(s.g50, s.den); r.g50jPct = tkPct(s.g50j, s.den);
    r.ok5 = (r.kfPct !== null && r.kfPct >= 30) || (r.g50Pct !== null && r.g50Pct >= 50);
    return r;
  }
  /* 年度と期間の月の並び。ym（表示中の月）を基準に、前年度の4〜2月・今年度の4月〜ym（3月を除く）・ym の前3月 */
  function tokuteiWindows(ym) {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7);
    var fy = m >= 4 ? y : y - 1;
    function key(yy, mm) { while (mm > 12) { mm -= 12; yy++; } while (mm < 1) { mm += 12; yy--; } return yy + '-' + (mm < 10 ? '0' : '') + mm; }
    var prevFy = [], curFy = [], last3 = [];
    for (var i = 0; i < 11; i++) prevFy.push(key(fy - 1, 4 + i));
    for (var j = 0; j < 12; j++) { var k = key(fy, 4 + j); if (k > ym) break; if (+k.slice(5, 7) !== 3) curFy.push(k); }
    for (var t = 3; t >= 1; t--) last3.push(key(y, m - t));
    /* 読む月（重ならない・昇順）。表示中の月は (6) のために必ず入れる（3月は今年度の並びに入らない・反証レビュー指摘） */
    var seen = {}, months = [];
    prevFy.concat(curFy, last3, [ym]).forEach(function (x) { if (!seen[x]) { seen[x] = 1; months.push(x); } });
    months.sort();
    return { fy: fy, prevFy: prevFy, curFy: curFy, last3: last3, months: months };
  }

  /* ── 勤務形態一覧表（標準様式1）の部品（2026-10-16 本人指示「提案の4から進めて」・本人選択）── */
  var SymLib = (typeof require !== 'undefined' && typeof window === 'undefined')
    ? require('./symbols.js') : (typeof window !== 'undefined' ? window.ShiftSymbols : null);
  function hm_(min) { var h = Math.floor(min / 60), m = min % 60; return h + ':' + (m < 10 ? '0' : '') + m; }
  function hNum_(min) { return Math.round(min / 60 * 100) / 100; }
  /* シフト記号表（勤務時間帯）。values は表に出ている記号（重複可）。symbols は記号マスタ。
   * 1行 = { code, start, end, breakH, hours, note }。勤務の時刻・休憩・実働は勤務時間の計算（timecalc）と同じ決まり。
   * 並びは記号マスタの順、マスタに無い書き方（7-16 など）は後ろに出てきた順。 */
  function symbolTable(values, symbols, settings) {
    var s = TC.fillSettings(settings), seen = {}, list = [];
    for (var i = 0; i < values.length; i++) {
      var v = String(values[i] === undefined || values[i] === null ? '' : values[i]).replace(/^\s+|\s+$/g, '');
      if (v && !seen[v]) { seen[v] = 1; list.push(v); }
    }
    var order = {};
    (symbols || []).forEach(function (sy, k) { if (sy && sy.code && order[sy.code] === undefined) order[sy.code] = k; });
    list.sort(function (a, b) {
      var oa = order[a] !== undefined ? order[a] : 1e6, ob = order[b] !== undefined ? order[b] : 1e6;
      return oa - ob;
    });
    var out = [];
    for (var j = 0; j < list.length; j++) {
      var code = list[j], p = SymLib.parseCell(code, symbols);
      var row = { code: code, start: '', end: '', breakH: '', hours: '', note: '' };
      if (!p.error && !p.parts.length && p.paidNightStart) { row.note = '夜勤を有給で休む夜の入りの印（数えない。有給は明けの日の「有)」で1日）'; out.push(row); continue; }
      if (p.error || !p.parts.length) { row.note = '記号マスタに無い書き方です'; out.push(row); continue; }
      var starts = [], ends = [], brMin = 0, workMin = 0, notes = [], unknown = false;
      for (var k = 0; k < p.parts.length; k++) {
        var pt = p.parts[k];
        if (pt.kind === 'work') {
          var bound = pt.endMin - pt.startMin, w = TC.workMinutes(bound, s);
          starts.push(hm_(pt.startMin)); ends.push(hm_(pt.endMin)); brMin += bound - w; workMin += w;
        } else if (pt.kind === 'nightIn') {
          starts.push(hm_(pt.startMin));
          if (typeof pt.pairEndMin === 'number') {
            var nb = (1440 - pt.startMin) + pt.pairEndMin, nbr = Math.min(nb, s.nightBreakH * 60);
            ends.push('翌' + hm_(pt.pairEndMin)); brMin += nbr; workMin += nb - nbr;
            notes.push('夜勤入り（明けの日まで）');
          } else {
            /* 終わりの時刻の無い夜勤入り（例「(16」）は、勤務時間の計算でも翌日の明けの記号で決まる＝ここでは時間を出さない */
            ends.push('翌日の明けの記号で決まる'); unknown = true;
            notes.push('夜勤入り（終わりは明けの記号で決まる）');
          }
        } else if (pt.kind === 'nightOut') {
          notes.push(typeof pt.endMin === 'number' ? '夜勤明け（' + hm_(pt.endMin) + 'まで。時間は入りの日に数える）' : '夜勤明け（時刻なし。時間は入りの日に数える）');
        } else if (pt.kind === 'paidOff') {
          /* 有休を実働に入れない設定では勤務時間に出さない（勤務時間の計算と同じ） */
          if (s.paidLeaveCountsAsWork) { workMin += (pt.fixedWork || 0) * 60; notes.push('有給休暇（' + (pt.fixedWork || 0) + '時間として数える）'); }
          else notes.push('有給休暇（実働には入れない設定）');
        } else if (pt.kind === 'publicOff' || pt.kind === 'off') {
          notes.push('休み');
        }
      }
      row.start = starts.join('・'); row.end = ends.join('・');
      if (starts.length && !unknown) row.breakH = hm_(brMin);
      if ((starts.length || workMin) && !unknown) row.hours = hNum_(workMin);
      row.note = notes.join('・');
      out.push(row);
    }
    return out;
  }
  /* サービス提供責任者の配置基準（様式1 の (12)）。users = { kaigo:[3], shien:[3], tsuin:[3] }（通院等は人数で受け、0.1人として数える）。
   * 平均利用者数 = 3か月の合計 ÷ 3（小数点第2位以下切り捨て）。必要数 = 平均 ÷ 40 の小数点第1位を切り上げ（＝整数へ切り上げ）。
   * 入っていない月があれば complete:false（平均と必要数は出さない） */
  function svcMgrNeed(users) {
    var u = users || {}, rows = ['kaigo', 'shien', 'tsuin'], sumM = [0, 0, 0], complete = true;
    for (var r = 0; r < rows.length; r++) {
      var a = u[rows[r]] || [];
      for (var m = 0; m < 3; m++) {
        var v = a[m];
        if (v === '' || v === null || v === undefined || !isFinite(Number(v)) || Number(v) < 0) { if (rows[r] !== 'tsuin') complete = false; continue; }
        sumM[m] += rows[r] === 'tsuin' ? Number(v) * 0.1 : Number(v);
      }
    }
    sumM = sumM.map(function (x) { return Math.round(x * 10) / 10; });
    var total = Math.round((sumM[0] + sumM[1] + sumM[2]) * 10) / 10;
    if (!complete) return { complete: false, months: sumM, total: total, avg: null, need: null };
    var avg = floor1(total / 3);
    return { complete: true, months: sumM, total: total, avg: avg, need: Math.max(1, Math.ceil(avg / 40 - 1e-9)) };
  }

  /* 一覧表の1行の時間（様式1 の (8)〜(10)）。res は computeStaffMonth の結果、period は 'weeks4' | 'month'。
   * 合計: 4週＝1〜28日、暦月＝月末まで。週平均: 4週＝合計÷4、暦月＝合計÷（日数÷7）（様式の Excel の式）。
   * hourCells: 日ごとのその区分の実働時間（0 は空）。otherDivs: その期間にほかの区分の勤務がある区分（兼務状況の自動の分） */
  function form1Row(res, division, period, days) {
    var isMonth = period === 'month';
    var totalMin = isMonth ? ((res.totals.divMin || {})[division] || 0) : ((res.totals.divMin28 || {})[division] || 0);
    var weekAvgH = isMonth ? Math.round(totalMin / 60 / (days / 7) * 100) / 100 : Math.round(totalMin / 60 / 4 * 100) / 100;
    var hourCells = [];
    for (var d = 1; d <= days; d++) {
      var m = (res.perDay[d] && res.perDay[d].divMin[division]) || 0;
      hourCells.push(m > 0 ? hNum_(m) : '');
    }
    var dm = isMonth ? (res.totals.divMin || {}) : (res.totals.divMin28 || {}), otherDivs = [];
    for (var dv in dm) { if (dv !== division && dm[dv] > 0) otherDivs.push(dv); }
    return { totalMin: totalMin, weekAvgH: weekAvgH, hourCells: hourCells, otherDivs: otherDivs };
  }
  /* 職種（様式1 の (4)）: 職員マスタの「職種（様式1）」、空ならサービス提供責任者の印→訪問は訪問介護員→ほかは空 */
  function form1Job(st, division) {
    if (st && typeof st.jobTitle === 'string' && st.jobTitle) return st.jobTitle;
    if (st && st.serviceManager) return 'サービス提供責任者';
    return division === '訪問' ? '訪問介護員' : '';
  }
  /* 兼務状況（様式1 の (11)）: ほかの区分（表示名）と兼務・短時間勤務制度利用（様式の注）・職員マスタの書き足し */
  function form1Kenmu(otherNames, st) {
    var out = [];
    if (otherNames && otherNames.length) out.push(otherNames.join('・') + 'と兼務');
    if (st && st.shortTime) out.push('短時間勤務制度利用');
    if (st && typeof st.kenmuNote === 'string' && st.kenmuNote) out.push(st.kenmuNote);
    return out.join('／');
  }
  /* 表示中の月の前の3か月（'YYYY-MM'・年をまたぐ） */
  function prev3(ym) {
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7), out = [];
    for (var k = 3; k >= 1; k--) { var mm = m - k, yy = y; while (mm < 1) { mm += 12; yy--; } out.push(yy + '-' + (mm < 10 ? '0' : '') + mm); }
    return out;
  }

  var api = { computeMetrics: computeMetrics, fteStdByDivision: fteStdByDivision, workFormOf: workFormOf,
    symbolTable: symbolTable, svcMgrNeed: svcMgrNeed, form1Row: form1Row, form1Job: form1Job, form1Kenmu: form1Kenmu, prev3: prev3,
    tokuteiMonth: tokuteiMonth, tokuteiPeriod: tokuteiPeriod, tokuteiWindows: tokuteiWindows, svcMgrCheck: svcMgrCheck, fullYears: fullYears, prevMonthEnd: prevMonthEnd, countCats: countCats, hasQual: hasQual, qualPctByDivision: qualPctByDivision, qualMinByDivision: qualMinByDivision, countVisitOffDays: countVisitOffDays, countDaycareByProfession: countDaycareByProfession, timeeAutoCells: timeeAutoCells, DAY_TOTAL_NEED: DAY_TOTAL_NEED, DAY_NURSE_NEED: DAY_NURSE_NEED,
    TIMEE_NAME_RE: TIMEE_NAME_RE, isTimeeStaff: isTimeeStaff, timeeCount: timeeCount, timeeUsesMain: timeeUsesMain, timeeIsHelp: timeeIsHelp, timeeIsNurse: timeeIsNurse, timeeCountsRow: timeeCountsRow, resolveConsRule: resolveConsRule, CONS_DEFAULT: CONS_DEFAULT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.ShiftAggregate = api;
})();
