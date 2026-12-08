/* yakujo-calc.js — 薬情の取り込み（入居者マスタ）の純関数（2026-10-22・代表者の決定）
 *
 * 薬情よみとり（yakujo-reader/・事務所の Mac の道具）が作った「結果のファイル」を読み、
 *   1. 誰の書類か（振り分け）
 *   2. 調剤日
 *   3. 薬の行（薬名・量・用法・日数）
 * を組み立てる。DOM・通信・保存に触れない（入居者マスタの画面が使い、check/unit の試験が確かめる）。
 *
 * 守ること
 * - 読んだ文字・画像は引数で受け取って返すだけ。どこにも保存しない・送らない・console に出さない
 * - 振り分けは「名簿の1人にだけ一字一致」の時だけ決める。あいまいな一致（文字の近さ）では決めない
 *   （書類にカナがある時は、氏名とカナが同じ1人に一致した時だけ。カナが無い時は、その方と同姓同名・
 *     氏名が1字違いの在籍者がいない時だけ・代表者の決定 2026-10-22）
 * - 迷う所は決めずに「確かめる」の印（warn）を付けて返す。反映を止めるかどうかは画面が決める
 */
(function (root) {
  'use strict';

  var MAX_DOCS = 20, MAX_PAGES = 10, MAX_LINES = 3000, MAX_TEXT = 300;
  /* 手で入れる印の理由（薬情よみとり 1.3 が読んだ直後に付ける・2026-12-06 本人指示）。決まった符号だけを受け取り、並びもこの順にそろえる */
  var MANUAL_CODES = ['skew', 'small', 'hand', 'faint'];
  var MANUAL_WORDS = { skew: '傾き', small: '字が小さい', hand: '手書きらしい', faint: 'かすれ（FAX など）' };
  function manualOf(m) {
    var w = m && typeof m === 'object' && Array.isArray(m.why) ? m.why : [];
    var why = MANUAL_CODES.filter(function (c) { return w.indexOf(c) >= 0; });
    var on = !!(m && typeof m === 'object' && m.on === true) && why.length > 0;
    return { on: on, why: on ? why : [] };
  }
  /* 理由の符号 → 画面の文（「傾き・字が小さい」）。知らない符号は出さない */
  function manualText(why) {
    return (Array.isArray(why) ? MANUAL_CODES.filter(function (c) { return why.indexOf(c) >= 0; }) : []).map(function (c) { return MANUAL_WORDS[c]; }).join('・');
  }

  function nfkc(s) { var t = String(s == null ? '' : s); try { t = t.normalize('NFKC'); } catch (e) {} return t; }
  /* 照合用: NFKC・空白を除く・末尾の敬称を除く */
  function nz(s) { return nfkc(s).replace(/[\s　]+/g, '').replace(/(様|さま|さん|殿|氏)$/, ''); }
  /* カナ照合用: ひらがなにそろえ、空白と敬称（さま・様）を除く */
  function kn(s) {
    var t = nfkc(s).replace(/[\s　]+/g, '');
    t = t.replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); });
    return t.replace(/(さま|様|さん|どの)$/, '');
  }
  function reEsc(c) { return c.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&'); }
  /* 名前を「前後に別の字が続かない」形で探す正規表現（空白は字の間にあってよい）。
     例: 名簿「森 誠」は「大森 誠 様」「森 誠一」には一致しない。前に「氏名」「患者名」などの見出しが付くのはよい */
  var NAME_HEAD = '(?:(?<![\\p{L}\\p{N}])|(?<=氏名|患者名|患者氏名|お名前|名前|患者|利用者名|利用者))';
  var NAME_TAIL = '(?=[\\s\u3000]*(?:様|さま|さん|殿|どの|氏)|[^\\p{L}\\p{N}]|$)';
  function wordRe(chars) {
    if (!chars.length) return null;
    try { return new RegExp(NAME_HEAD + chars.map(reEsc).join('[\\s\u3000]*') + NAME_TAIL, 'u'); } catch (e) { return null; }
  }
  function nameRe(name) { return wordRe(Array.from(nz(name))); }
  function kanaRe(kana) { var k = kn(kana); return k.length >= 3 ? wordRe(Array.from(k)) : null; }
  function hira(s) { return nfkc(s).replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); }); }
  function num(v, lo, hi) { var n = Number(v); if (!isFinite(n)) return lo; return Math.min(hi, Math.max(lo, n)); }

  /* ── 1. 結果のファイルを読む（形を確かめ、余計な物を捨てる）── */
  function parseResult(text) {
    var d;
    try { d = typeof text === 'string' ? JSON.parse(text) : text; } catch (e) { return { ok: false, why: 'ファイルを読めません（薬情よみとりの結果のファイルではありません）' }; }
    if (!d || typeof d !== 'object' || d.kind !== 'yakujo-yomitori') return { ok: false, why: '薬情よみとりの結果のファイルではありません' };
    if (d.v !== 1) return { ok: false, why: 'この結果のファイルの版（' + String(d.v) + '）には対応していません。薬情よみとりと入居者マスタを新しくしてください' };
    if (!Array.isArray(d.docs)) return { ok: false, why: '結果のファイルの中身が足りません' };
    var docs = [];
    d.docs.slice(0, MAX_DOCS).forEach(function (x, i) {
      if (!x || typeof x !== 'object') return;
      var pages = [];
      (Array.isArray(x.pages) ? x.pages : []).slice(0, MAX_PAGES).forEach(function (p, j) {
        if (!p || typeof p !== 'object') return;
        var img = typeof p.img === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p.img) ? p.img : '';
        var lines = [];
        (Array.isArray(p.lines) ? p.lines : []).slice(0, MAX_LINES).forEach(function (l) {
          if (!l || typeof l !== 'object') return;
          var t = nfkc(l.t).replace(/[\r\n\t]+/g, ' ').trim().slice(0, MAX_TEXT);
          if (!t) return;
          lines.push({ t: t, x: num(l.x, 0, 1), y: num(l.y, 0, 1), w: num(l.w, 0, 1), h: num(l.h, 0, 1), c: num(l.c, 0, 1) });
        });
        var codes = p.codes && typeof p.codes === 'object' ? p.codes : {};
        pages.push({ no: Math.round(num(p.no, j + 1, 999)) || (j + 1), w: Math.round(num(p.w, 0, 20000)), h: Math.round(num(p.h, 0, 20000)), img: img, lines: lines,
          error: String(p.error == null ? '' : p.error).slice(0, 200),
          qr: Math.round(num(codes.qr, 0, 99)) });
      });
      docs.push({ no: i + 1, file: String(x.file == null ? '' : x.file).slice(0, 200), type: x.type === 'pdf' ? 'pdf' : 'photo',
        error: String(x.error == null ? '' : x.error).slice(0, 200), note: String(x.note == null ? '' : x.note).slice(0, 300),
        pagesTotal: Math.round(num(x.pagesTotal, 0, 9999)) || pages.length, pages: pages,
        /* 手で入れる印（薬情よみとり 1.3 から）。前の版の結果のファイルには無い＝印なし。読めない書類には付けない */
        manual: x.error ? { on: false, why: [] } : manualOf(x.manual) });
    });
    var skipped = (Array.isArray(d.skipped) ? d.skipped : []).slice(0, 200).map(function (s) {
      return { file: String(s && s.file || '').slice(0, 200), why: String(s && s.why || '').slice(0, 200) };
    });
    var created = typeof d.createdAt === 'string' ? d.createdAt.slice(0, 40) : '';
    return { ok: true, createdAt: created, docs: docs, skipped: skipped, mac: macOf(d.reader, created) };
  }

  /* ── 1b. どの Mac で読んだか（薬情よみとり 1.4 から・本人指示 2026-12-07）──
     結果のファイルの reader.mac（id＝Mac の機械の番号を sha256 した頭16字・name＝人が付けた呼び名）と、道具の版・作った時刻だけを拾う。
     形が1つでも違えば null（前の版の結果のファイル＝印なし。取り込みは今までどおり・見張りに知らせないだけ）。
     ★共通 DB の yakujo_mac_note（統合 0176）が確かめる形と同じにする */
  var MAC_NAME_BAD = /[\u0000-\u001f\u007f-\u009f<>{}]/;
  function macName(v) {
    var n = typeof v === 'string' ? v.trim() : '';
    return n && Array.from(n).length <= 20 && !MAC_NAME_BAD.test(n) ? n : '';
  }
  function macOf(reader, createdAt) {
    if (!reader || typeof reader !== 'object' || !reader.mac || typeof reader.mac !== 'object') return null;
    var id = String(reader.mac.id == null ? '' : reader.mac.id), name = macName(reader.mac.name), ver = String(reader.version == null ? '' : reader.version);
    var at = String(createdAt || ''), t = Date.parse(at);
    if (!/^[0-9a-f]{16}$/.test(id) || !name || !/^\d{1,2}\.\d{1,2}$/.test(ver)) return null;
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(at) || isNaN(t)) return null;
    return { id: id, name: name, ver: ver, at: new Date(t).toISOString() };
  }
  /* 見張りの一覧（yakujo_mac_list の rows）→ 画面の行。新しい順・形の違う行は捨てる。
     stale＝最後に動いてから MAC_STALE_DAYS 日を過ぎた（仮置き）。文は textContent で入れる。印は頭8字だけ出す */
  var MAC_STALE_DAYS = 14;
  function macRows(rows, nowMs) {
    var now = typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now();
    return (Array.isArray(rows) ? rows : []).map(function (r) {
      if (!r || typeof r !== 'object') return null;
      var id = String(r.mac == null ? '' : r.mac), name = macName(r.name), t = Date.parse(String(r.last_run_at || ''));
      if (!/^[0-9a-f]{16}$/.test(id) || !name || isNaN(t)) return null;
      var ver = /^\d{1,2}\.\d{1,2}$/.test(String(r.ver || '')) ? String(r.ver) : '';
      /* 何日前は日本時間の日付どうしの差（前の日の夜は「1日前」・24時間未満でも「今日」にしない） */
      var jday = function (ms) { return Math.floor((ms + 9 * 3600000) / 86400000); };
      var days = Math.max(0, jday(now) - jday(t));
      var j = new Date(t + 9 * 3600000);   /* 日本時間で書く */
      var when = (j.getUTCMonth() + 1) + '/' + j.getUTCDate() + ' ' + ('0' + j.getUTCHours()).slice(-2) + ':' + ('0' + j.getUTCMinutes()).slice(-2);
      var ago = days === 0 ? '今日' : days + '日前';
      var stale = now - t > MAC_STALE_DAYS * 86400000;
      return { id: id, t: t, stale: stale,
        text: (stale ? '⚠ ' : '') + name + '（' + id.slice(0, 8) + '）：最後に読んだ ' + when + '（' + ago + '）' + (ver ? '・版 ' + ver : '') +
          (stale ? '・' + MAC_STALE_DAYS + '日より前です。この Mac で薬情よみとりが動いているか確かめてください' : '') };
    }).filter(function (x) { return x; }).sort(function (a, b) { return b.t - a.t || (a.id < b.id ? -1 : 1); });
  }

  /* 2つの文字列の違いの数（上限 cap を超えたら cap+1） */
  function dist(a, b, cap) {
    cap = cap == null ? 3 : cap;
    if (Math.abs(a.length - b.length) > cap) return cap + 1;
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev.push(j);
    for (i = 1; i <= a.length; i++) {
      cur = [i]; var best = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > cap) return cap + 1;
      prev = cur;
    }
    return prev[b.length];
  }

  /* ── 2. 誰の書類か ──
     roster: [{id, name, kana, active}]。在籍（active が true）の方だけを相手にする。
     戻り値 {id, how, why, cands:[{id, how}], pages:[{ids, kana}]}
       id が '' の時は未振分（why に理由） */
  function assign(doc, roster) {
    var act = (Array.isArray(roster) ? roster : []).filter(function (r) { return r && r.active === true && nz(r.name).length >= 2; })
      .map(function (r) { return { id: r.id, name: r.name, kana: r.kana, active: true, nre: nameRe(r.name), kre: kanaRe(r.kana) }; });
    var res = { id: '', how: '', why: '', cands: [], pages: [] };
    var nameHit = {}, kanaHit = {}, kanaLines = 0, pageIds = [];
    doc.pages.forEach(function (p) {
      var ids = {};
      p.lines.forEach(function (l) {
        var t = nfkc(l.t), h = hira(l.t), k = kn(l.t);
        if (/^[ぁ-ゖー]{3,}$/.test(k) && k.length <= 20) kanaLines++;
        act.forEach(function (r) {
          if (r.nre && r.nre.test(t)) { ids[r.id] = 1; nameHit[r.id] = 1; }
          if (r.kre && r.kre.test(h)) kanaHit[r.id] = 1;
        });
      });
      var list = Object.keys(ids);
      pageIds.push(list);
      res.pages.push({ ids: list });
    });
    var names = Object.keys(nameHit), kanas = Object.keys(kanaHit);
    names.forEach(function (id) { res.cands.push({ id: id, how: kanaHit[id] ? '氏名とカナ' : '氏名' }); });
    kanas.forEach(function (id) { if (!nameHit[id]) res.cands.push({ id: id, how: 'カナ' }); });
    if (!names.length) {
      /* 似た名前の候補（1字違い）は出すが、決めない */
      act.forEach(function (r) {
        var n = nz(r.name), near = false;
        doc.pages.forEach(function (p) { p.lines.forEach(function (l) {
          var z = nz(l.t);
          for (var w = n.length - 1; w <= n.length + 1 && !near; w++) {
            for (var s = 0; s + w <= z.length && !near; s++) if (w > 0 && dist(n, z.slice(s, s + w), 1) === 1) near = true;
          }
        }); });
        if (near && !kanaHit[r.id]) res.cands.push({ id: r.id, how: '似た名前' });
      });
      res.why = kanas.length ? 'カナだけが一致しました（氏名が読めていません）' : '名簿の方の氏名が見つかりません';
      return res;
    }
    if (names.length > 1) { res.why = '名簿の ' + names.length + ' 名の氏名が見つかりました（どの方か決められません）'; return res; }
    var id = names[0];
    var mixed = pageIds.some(function (l) { return l.length && (l.length > 1 || l[0] !== id); });
    if (mixed) { res.why = 'ページごとに氏名が違います'; return res; }
    if (kanas.length && !(kanas.length === 1 && kanaHit[id])) { res.why = '氏名とカナが別の方に一致しました'; return res; }
    if (kanaHit[id]) { res.id = id; res.how = '氏名とカナが一致'; return res; }
    if (kanaLines) { res.why = '書類にカナがありますが、この方のカナと一致しません'; return res; }
    /* カナの無い書類: 同姓同名・氏名が1字違いの在籍者がいれば決めない（代表者の決定 2026-10-22） */
    var me = act.filter(function (r) { return String(r.id) === String(id); })[0], mn = nz(me.name);
    var twin = act.some(function (r) { return String(r.id) !== String(id) && dist(nz(r.name), mn, 1) <= 1; });
    if (twin) { res.why = '名簿に、同じ名前か1字違いの方がいます（どの方か確かめてください）'; return res; }
    res.id = id; res.how = '氏名が一致（カナなし）';
    return res;
  }

  /* ── 3. 調剤日 ── 'YYYY-MM-DD' の一覧。labeled は「調剤日」などの語の近く、other はそれ以外（生年月日は除く） */
  var ERA = { '明治': 1867, '大正': 1911, '昭和': 1925, '平成': 1988, '令和': 2018, 'M': 1867, 'T': 1911, 'S': 1925, 'H': 1988, 'R': 2018 };
  function ymd(y, m, d) {
    y = +y; m = +m; d = +d;
    if (!(y >= 2000 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCMonth() !== m - 1) return '';
    return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + d).slice(-2);
  }
  function datesIn(t) {
    /* 空白を詰めない（「2026/10/1 1/2」を 2026-10-11 と読まない）。区切りの前後の空白だけは許す */
    var s = nfkc(t), out = [], m;
    var re1 = /(?<!\d)(20\d\d)\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})(?!\d)/g;
    while ((m = re1.exec(s))) { var a = ymd(m[1], m[2], m[3]); if (a) out.push(a); }
    var re2 = /(令和|平成|(?<![A-Za-z])[RH])\s*(元|\d{1,2})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})(?!\d)/g;
    while ((m = re2.exec(s))) { var y = ERA[m[1]] + (m[2] === '元' ? 1 : +m[2]); var b = ymd(y, m[3], m[4]); if (b) out.push(b); }
    return out;
  }
  var DATE_LABEL = /調剤|処方|交付|発行|お渡し|受付日|作成日/, BIRTH = /生年月日|生まれ|誕生/;
  /* 先の予定の日付（次回処方予定日・次回受診日・有効期限など）は調剤日の候補にしない */
  var NOT_DISPENSE = /次回|予定|まで|期限|有効|予約/;
  function findDates(doc) {
    var labeled = {}, other = {};
    doc.pages.forEach(function (p) {
      p.lines.forEach(function (l, i) {
        var ds = datesIn(l.t);
        if (!ds.length) return;
        if (BIRTH.test(l.t) || NOT_DISPENSE.test(l.t)) return;
        var prevT = i > 0 ? p.lines[i - 1].t : '';
        var lab = DATE_LABEL.test(l.t) || (DATE_LABEL.test(prevT) && !datesIn(prevT).length && Math.abs(p.lines[i - 1].y - l.y) < 0.03);
        ds.forEach(function (d) { (lab ? labeled : other)[d] = 1; });
      });
    });
    return { labeled: Object.keys(labeled).sort(), other: Object.keys(other).filter(function (d) { return !labeled[d]; }).sort() };
  }

  /* ── 4. 薬の行 ── */
  var FORM = /(錠|カプセル|ｶﾌﾟｾﾙ|散|顆粒|細粒|末|内用液|液|シロップ|ゼリー|ドライシロップ|DS|OD|テープ|パップ|貼付|軟膏|クリーム|ローション|点眼|点鼻|吸入|坐剤|坐薬|注|ゲル|スプレー)/;
  var TOPICAL = /(テープ|パップ|貼付|軟膏|クリーム|ローション|点眼|点鼻|吸入|坐剤|坐薬|注|ゲル|スプレー|外用|塗布|貼る)/;
  var USAGE_HEAD = /^(1日|１日|1回|１回|毎食|朝|昼|夕|就寝|寝る|起床|食前|食後|食間|頓|分\d|\d+日分|\d+回分)/;
  var NOT_DRUG = /(お薬の名前|薬品名|薬剤名|用法|用量|1日量|1回量|日数|効能|効果|副作用|注意|服用|保管|説明|薬局|病院|医院|クリニック|調剤|処方|電話|TEL|〒|様$)/i;
  /* 行の頭の番号（「1.」「1)」「(1)」「Rp1」「1 」など）を外す。量の欄（「1錠」）は外さない */
  var ENUM = /^(?:Rp\.?\s*\d{1,2}[.)．:、]?\s*|\(\d{1,2}\)\s*|（\d{1,2}）\s*|\d{1,2}[.)．:、]\s*|\d{1,2}\s+(?=[ァ-ヶー【(（A-Za-z一-龥]))/;
  function stripEnum(t) { return nfkc(t).replace(/^\s+/, '').replace(ENUM, ''); }
  function looksDrug(t) {
    var s = stripEnum(t).replace(/\s+/g, '');
    if (s.length < 3 || s.length > 60) return false;
    if (USAGE_HEAD.test(s) || /^\d/.test(s)) return false;
    if (!FORM.test(s)) return false;
    if (NOT_DRUG.test(s) && !/^(【[^】]*】)?[ァ-ヶー]{2,}/.test(s)) return false;
    return /^(【[^】]*】|\([^)]*\)|（[^）]*）)?[ァ-ヶーA-Za-z一-龥]/.test(s);
  }
  /* 同じページで、高さの中心が近い行を1つの「横の並び」にまとめる */
  function visualRows(page) {
    var ls = page.lines.slice().sort(function (a, b) { return (a.y + a.h / 2) - (b.y + b.h / 2); }), rows = [];
    ls.forEach(function (l) {
      var cy = l.y + l.h / 2, r = rows[rows.length - 1];
      if (r && Math.abs(r.cy - cy) <= Math.max(0.006, Math.min(r.h, l.h) * 0.6)) { r.items.push(l); r.cy = (r.cy * (r.items.length - 1) + cy) / r.items.length; r.h = Math.max(r.h, l.h); }
      else rows.push({ cy: cy, h: l.h, items: [l] });
    });
    rows.forEach(function (r) { r.items.sort(function (a, b) { return a.x - b.x; }); });
    return rows;
  }
  /* 表の見出しから「量の欄が1日量か1回量か」を読む */
  function doseHeader(page) {
    var t = page.lines.map(function (l) { return nfkc(l.t).replace(/\s+/g, ''); }).join('|');
    var d = /1日量|一日量|1日用量/.test(t), o = /1回量|一回量|1回用量/.test(t);
    return d && !o ? 'day' : (o && !d ? 'dose' : '');
  }
  var UNIT = '(錠|カプセル|包|g|mL|ml|枚|本|個|滴|噴霧|吸入|袋|cc)';   /* 「回」は量の単位にしない（1日1回を量と取り違えない） */
  function parseUse(text, header, prnRe) {
    var s = nfkc(text).replace(/\s+/g, ''), r = { per: '', amount: 0, unit: '', times: 0, slots: [], meal: '', days: 0, prn: false, extra: [] }, m;
    if ((m = new RegExp('1回(\\d+(?:\\.\\d+)?)' + UNIT).exec(s))) { r.per = 'dose'; r.amount = +m[1]; r.unit = m[2]; }
    else if ((m = new RegExp('1日(?:量)?(\\d+(?:\\.\\d+)?)' + UNIT).exec(s))) { r.per = 'day'; r.amount = +m[1]; r.unit = m[2]; }
    else if ((m = new RegExp('(?:^|[^\\d.日回分])(\\d+(?:\\.\\d+)?)' + UNIT).exec(s))) { r.per = header || ''; r.amount = +m[1]; r.unit = m[2]; }
    if ((m = /1日(\d)回/.exec(s)) || (m = /分(\d)/.exec(s))) r.times = +m[1];
    if ((m = /(\d+)日分/.exec(s))) r.days = +m[1];
    if ((m = /(\d+)回分/.exec(s))) { r.days = 0; r.extra.push(m[0]); }
    var slots = {};
    if (/毎食後/.test(s)) { slots['朝'] = slots['昼'] = slots['夕'] = 1; r.meal = '食後'; }
    else if (/毎食前/.test(s)) { slots['朝'] = slots['昼'] = slots['夕'] = 1; r.meal = '食前'; }
    else if ((m = /([朝昼夕]{1,3})食(後|前)/.exec(s))) { m[1].split('').forEach(function (c) { slots[c] = 1; }); r.meal = '食' + m[2]; }
    if (/就寝前|寝る前|眠前/.test(s)) slots['眠前'] = 1;
    r.slots = ['朝', '昼', '夕', '眠前'].filter(function (k) { return slots[k]; });
    if (/起床時|食間|食直前|食直後|隔日|週|曜|月[・、]|日おき|偶数日|奇数日/.test(s)) r.extra.push((/起床時|食間|食直前|食直後|隔日|週\d*回?|[月火水木金土日]曜|日おき|偶数日|奇数日/.exec(s) || [''])[0]);
    /* 曜日を2つ以上並べた指定（月水金・火金・月/水/金）。日付の「10月」「18日」は数字の後ろなので数えない */
    else if ((m = /(?:^|[^0-9年月])((?:[月火水木金土日][・,、/]?){2,})(?![0-9])/.exec(nfkc(text).replace(/\s+/g, ' ').replace(/(\d) (?=\d)/g, '$1').replace(/ /g, '')))) r.extra.push(m[1]);
    var re = prnRe instanceof RegExp ? prnRe : /頓|屯|とんぷく|適宜|必要時|痛時|発熱時|便秘時|不眠時|不穏時/;
    if (re.test(s)) r.prn = true;
    return r;
  }
  /* ── 4-2. 見出しの付いた枠の書式（2026-11-05・実際の薬情で確かめた形）──
     1剤ごとに「お薬名」「用法」「1回量」の見出しが左に付き、1回量の段では量が時点の欄（起床時・朝・昼・夕・就寝前）の下に置かれる書式。
     この書式では、薬の名前の下に「白色の錠剤」（色・形）と「1回量 1錠 14日分(計14錠)」が別の並びに出るため、
     並びごとに読む parseRows では、色・形の行を薬と取り違え、量・日数がどの薬のものか分からなくなっていた（取り込みが実用にならなかった原因）。
     ここでは「お薬名」から次の「お薬名」までを1剤の枠として、名前・用法・1回量・日数をその枠の中だけから読む。
     ★時点は用法の文から読み、時点の欄に置かれた量と合わない時は確かめる印（extra）を付ける（決めつけない）。
     ★見出しが足りない書類（この書式でない書類）は null を返し、今までの読み方（parseRows）に任せる */
  /* 文字読み取りのよくある読み違いを、薬の名前の中だけで直す（実際の薬情で見た形・2026-11-05）。
     規格の単位 μg が「ug」「mcg」「kg」に、数字の 0 が英字の「O」に、カタカナの「ヘベペ」がひらがなに、「カプセル」が「カブセル」になる。
     直すのは名前だけ（量・用法の文には当てない）。直した後も、名前が一字一致しなければ今までどおり ⚠ になる */
  function cleanDrugName(s) {
    var t = nfkc(s).replace(/\s+/g, '');
    t = t.replace(/(\d)(?:ug|mcg|kg)(?![A-Za-z])/gi, '$1μg').replace(/(\d)µg/g, '$1μg');
    t = t.replace(/(^|[^A-Za-z])O(?=[.]\d)/g, '$10').replace(/(\d[.])O/g, '$10');
    t = t.replace(/[へべぺ](?=[ァ-ヶー])/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); });
    t = t.replace(/カブセル/g, 'カプセル').replace(/:(?=「)/g, '');
    t = t.replace(/[〇○◯](?=D錠)/g, 'O').replace(/(\d):(\d)/g, '$1.$2').replace(/(^|[^A-Za-z0-9])O:(\d)/g, '$10.$2');
    return t;
  }
  var LBL_SLOTS = [['起床時', /^起床時?$/], ['朝', /^朝$/], ['昼', /^昼$/], ['夕', /^[夕タ]$/], ['眠前', /^(就寝前|就寝|寝る前|眠前)$/]];
  function parseLabeled(doc, opts) {
    var all = [];
    doc.pages.forEach(function (p, pi) {
      p.lines.forEach(function (l) { all.push({ t: nfkc(l.t).replace(/\s+/g, ' ').trim(), x: l.x, y: l.y, w: l.w, h: l.h, gy: pi + l.y, page: pi + 1 }); });
    });
    var isName = function (l) { return /^お薬名/.test(l.t.replace(/\s+/g, '')); };
    var anchors = all.filter(isName);
    if (!anchors.length || !all.some(function (l) { return /^1回量$/.test(l.t.replace(/\s+/g, '')); }) || !all.some(function (l) { return /^用法$/.test(l.t.replace(/\s+/g, '')); })) return null;
    anchors.sort(function (a, b) { return a.gy - b.gy; });
    var sameRow = function (a, b) { return a.page === b.page && Math.abs((a.y + a.h / 2) - (b.y + b.h / 2)) <= Math.max(0.008, Math.min(a.h, b.h) * 0.8); };
    var STOP = /^[*＊※]|お薬の飲み合わせ|相互作用/;
    var out = [];
    anchors.forEach(function (an, ai) {
      var top = an.gy - 0.012, end = ai + 1 < anchors.length ? anchors[ai + 1].gy - 0.012 : Infinity;
      var stop = all.filter(function (l) { return l.gy > an.gy && l.gy < end && STOP.test(l.t); }).sort(function (a, b) { return a.gy - b.gy; })[0];
      if (stop) end = stop.gy;
      var blk = all.filter(function (l) { return l.gy >= top && l.gy < end; });
      /* 名前: 見出しの行の「お薬名」の後ろ、無ければ同じ並びの右側（見出しより右の行を左から） */
      var name = an.t.replace(/^お薬名\s*/, '').trim(), nameBox = an;
      if (!name) {
        var rr = blk.filter(function (l) { return l !== an && sameRow(l, an) && l.x > an.x; }).sort(function (a, b) { return a.x - b.x; });
        if (rr.length) { name = rr.map(function (l) { return l.t; }).join(''); nameBox = rr[0]; }
      }
      name = name.replace(/\s+/g, '');
      /* 薬局が名前の後ろに付ける「(処方名:…)」「(変更前:…)」は名前に含めない（書類の文として own に残す） */
      var note = '', nm = /[(（](処方名|変更前)[:：].*$/.exec(name);
      if (nm) { note = nm[0]; name = name.slice(0, nm.index); }
      name = cleanDrugName(name);
      if (!name) return;
      /* 用法: 「用法」の見出しの右（同じ並び）と、その下の <外用>・<内服> などの見出しの右の文 */
      var useLbls = blk.filter(function (l) { return /^用法$/.test(l.t.replace(/\s+/g, '')); });
      var useTxt = [];
      useLbls.forEach(function (ul) {
        blk.filter(function (l) { return l !== ul && sameRow(l, ul) && l.x > ul.x + ul.w * 0.5 && !/^[残薬]$/.test(l.t); }).sort(function (a, b) { return a.x - b.x; })
          .forEach(function (l) { useTxt.push(l.t); });
        blk.filter(function (l) { return /^[<＜(（][^>＞)）]{1,4}[>＞)）]$/.test(l.t) && l.gy > ul.gy && l.gy - ul.gy < 0.03; }).forEach(function (sub) {
          useTxt.push(sub.t);
          blk.filter(function (l) { return l !== sub && sameRow(l, sub) && l.x > sub.x; }).sort(function (a, b) { return a.x - b.x; }).forEach(function (l) { useTxt.push(l.t); });
        });
      });
      /* 1回量の段: 量を時点の欄へ当てる（欄の見出しの横の位置。見つからない欄は並びの間隔から推す） */
      var qLbls = blk.filter(function (l) { return /^1回量$/.test(l.t.replace(/\s+/g, '')); }), qLbl = qLbls[0];
      var multi = useLbls.length > 1 || qLbls.length > 1;
      var doses = [], days = 0, total = '';
      if (qLbl) {
        var qRow = blk.filter(function (l) { return l !== qLbl && sameRow(l, qLbl) && l.x > qLbl.x; });
        qRow.forEach(function (l) {
          var s = l.t.replace(/\s+/g, ''), m;
          if ((m = /(\d+)日分/.exec(s))) { days = +m[1]; total = s; return; }
          if ((m = new RegExp('^(\\d+(?:\\.\\d+)?)' + UNIT + '$').exec(s))) doses.push({ cx: l.x + l.w / 2, amount: +m[1], unit: m[2] });
        });
        var hdr = blk.filter(function (l) { return l.page === qLbl.page && l.gy < qLbl.gy + 0.005 && qLbl.gy - l.gy < 0.04; });
        var cols = LBL_SLOTS.map(function (s) {
          var h = hdr.filter(function (l) { return s[1].test(l.t.replace(/\s+/g, '')); })[0];
          return h ? h.x + h.w / 2 : null;
        });
        var known = cols.map(function (c, i) { return c == null ? null : [i, c]; }).filter(Boolean);
        if (known.length >= 2) {
          var n = known.length, sx = 0, sy = 0, sxx = 0, sxy = 0;
          known.forEach(function (k) { sx += k[0]; sy += k[1]; sxx += k[0] * k[0]; sxy += k[0] * k[1]; });
          var b = (n * sxy - sx * sy) / (n * sxx - sx * sx), a = (sy - b * sx) / n;
          cols = cols.map(function (c, i) { return c == null ? a + b * i : c; });
          var gap = Math.abs(b) || 0.09;
          doses.forEach(function (d) {
            var bi = -1, bd = Infinity;
            cols.forEach(function (c, i) { var dd = Math.abs(c - d.cx); if (dd < bd) { bd = dd; bi = i; } });
            d.slot = bd <= gap * 0.6 ? LBL_SLOTS[bi][0] : '';
          });
        }
      }
      var own = useTxt.join(' ');
      var amounts = doses.map(function (d) { return d.amount; }), units = doses.map(function (d) { return d.unit; });
      var same = amounts.length && amounts.every(function (v) { return v === amounts[0]; }) && units.every(function (u) { return u === units[0]; });
      var rest = own + (same ? ' 1回' + amounts[0] + units[0] : '') + (days ? ' ' + days + '日分' : '');
      var use = parseUse(rest, 'dose', opts.prnRe);
      /* 「お薬名」の見出しを1つ読み落とすと、2剤が1つの枠に入る。用法・1回量の見出しが2つ以上ある枠は決めつけない（反証レビュー 2026-11-05 指摘3） */
      if (multi) use.extra.push('1つの枠に用法・1回量が2つ以上あります（薬の名前を読み落としているかもしれません）');
      if (amounts.length && !same) use.extra.push('時点ごとに量が違います（' + doses.map(function (d) { return (d.slot || '?') + d.amount + d.unit; }).join('・') + '）');
      var colSlots = doses.map(function (d) { return d.slot; });
      /* 時点の欄の見出しを読めず量を欄へ当てられない時は、量の数と用法の時点の数を比べる（量の読み落としを素通りさせない・指摘4） */
      if (doses.length && !colSlots.every(function (s2) { return s2; }) && !use.prn && use.slots.length && doses.length !== use.slots.length)
        use.extra.push('量の数（' + doses.length + '）と用法の時点の数（' + use.slots.length + '）が合いません');
      if (colSlots.length && colSlots.every(function (s) { return s; })) {
        var cs = ['朝', '昼', '夕', '眠前'].filter(function (k) { return colSlots.indexOf(k) >= 0; });
        if (colSlots.indexOf('起床時') >= 0 && use.extra.indexOf('起床時') < 0) use.extra.push('起床時');
        if (!use.prn && use.slots.length && cs.join() !== use.slots.join()) use.extra.push('時点の欄（' + colSlots.join('・') + '）と用法が合いません');
      }
      out.push({ page: nameBox.page, vrow: 0, box: { x: nameBox.x, y: nameBox.y, w: nameBox.w, h: nameBox.h }, raw: name,
        own: (own + (note ? ' ' + note : '') + (amounts.length ? ' 1回量 ' + doses.map(function (d) { return (d.slot ? d.slot + ' ' : '') + d.amount + d.unit; }).join(' ') : '') + (total ? ' ' + total : '')).trim(),
        rest: rest.trim().slice(0, 200), use: use, topical: TOPICAL.test(name + ' ' + own), labeled: true });
    });
    return out.length ? out : null;
  }

  /* 手で入れた行（手で入れる印の書類で、人が原本を見て打った行・2026-12-06 本人指示）→ parseRows と同じ形の行。
     1行に1剤。行の頭の番号は外し、名前と用法を最初の「空白＋数字・1日・毎食・朝・昼・夕・就寝」で分ける（parseRows の薬名の行と同じ切り方）。
     施設の定期薬の書き方（「2錠分2 朝夕食後」）は1日量として読む。薬に見えない行も捨てずに返し、名前の一致の確かめ（lineSpec の ⚠）に任せる。
     page は 0・box は null（原本に枠を描かない）・typed の印を付ける。最大 60 行・1行 200 字 */
  function typedRows(text, opts) {
    opts = opts || {};
    var out = [];
    String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n').slice(0, 200).forEach(function (l) {
      if (out.length >= 60) return;
      var t0 = stripEnum(l).replace(/[\t　]+/g, ' ').trim().slice(0, 200);
      if (!t0) return;
      var name = t0.replace(/\s+/g, ''), rest = '';
      /* 規格（5mg・0.5% など・単位はインスリンの量にも使うので切る）の前の空白では切らない（名前から規格が落ちないように・反証レビュー 2026-12-06 指摘2） */
      var cut = /\s(?=(?:\d(?![\d.,]*\s*(?:mg|ｍｇ|μg|µg|mcg|%|％|mEq)))|1日|毎食|朝|昼|夕|就寝)/i.exec(t0);
      if (cut) { name = t0.slice(0, cut.index).replace(/\s+/g, ''); rest = t0.slice(cut.index).trim(); }
      var use = parseUse(rest, null, opts.prnRe);
      if (!use.per && new RegExp('\\d(?:\\.\\d+)?' + UNIT + '分\\d').test(nfkc(rest).replace(/\s+/g, ''))) use.per = 'day';
      out.push({ page: 0, box: null, raw: name, own: rest, rest: rest, use: use, topical: TOPICAL.test(name + ' ' + rest), typed: true });
    });
    return out;
  }

  /* 書類の薬の行を組み立てる。opts.prnRe（頓用の言葉・画面の MED_PRN_RE を渡す） */
  function parseRows(doc, opts) {
    opts = opts || {};
    var lab = parseLabeled(doc, opts);
    if (lab) return lab;
    var out = [];
    doc.pages.forEach(function (p, pi) {
      var header = doseHeader(p), rows = visualRows(p);
      /* 用法を Rp ごとに薬の上へ書く書類か（最初の用法の行が、最初の薬の行より上にある） */
      var USE_SLOT = /毎食[前後]|[朝昼夕]{1,3}食[前後]|就寝前|寝る前|眠前|起床時/, USE_COUNT = /1日\d回|分\d|\d+日分|\d+回分/;
      var isDrugRow = function (rw) { return rw.items.some(function (x) { return looksDrug(x.t); }); };
      var isUseRow = function (rw) {
        if (isDrugRow(rw)) return false;
        var tx = nfkc(rw.items.map(function (x) { return x.t; }).join('')).replace(/\s+/g, '');
        return USE_SLOT.test(tx) && USE_COUNT.test(tx);
      };
      var firstDrug = -1, firstUse = -1;
      rows.forEach(function (rw, ri) { if (firstDrug < 0 && isDrugRow(rw)) firstDrug = ri; if (firstUse < 0 && isUseRow(rw)) firstUse = ri; });
      var useAbove = firstUse >= 0 && firstDrug >= 0 && firstUse < firstDrug;
      for (var i = 0; i < rows.length; i++) {
        var items = rows[i].items;
        for (var j = 0; j < items.length; j++) {
          if (!looksDrug(items[j].t)) continue;
          /* 同じ並びの右側と、次の薬の行が来るまでの下の2並びを、用量・用法として読む */
          var rest = items.slice(j + 1).filter(function (x) { return !looksDrug(x.t); }).map(function (x) { return x.t; });
          for (var k = i + 1; k < rows.length && k <= i + 2; k++) {
            if (rows[k].items.some(function (x) { return looksDrug(x.t); })) break;
            /* 用法を薬の上に書く書類では、下の用法の行は次の組のもの */
            if (useAbove && isUseRow(rows[k])) break;
            /* 離れた並び（表の外・次の表の見出し）は読まない */
            if (rows[k].cy - rows[i].cy > Math.max(0.05, rows[i].h * 4)) break;
            if (rows[k].items.some(function (x) { return /お薬の名前|薬品名|薬剤名|^用法$|^日数$|1日量|1回量|説明書|薬剤情報|提供書|^\(?\d+\/\d+\)?$/.test(nfkc(x.t).replace(/\s+/g, '')); })) break;
            rest = rest.concat(rows[k].items.map(function (x) { return x.t; }));
          }
          var t0 = stripEnum(items[j].t), name = t0.replace(/\s+/g, ''), inline = '';
          /* 薬名の行に用量・用法が続けて書かれている時（例「〇〇錠5mg 1錠 1日1回朝食後」）は分ける */
          var cut = /\s(?=\d|1日|毎食|朝|昼|夕|就寝)/.exec(t0);
          if (cut) { name = t0.slice(0, cut.index).replace(/\s+/g, ''); inline = t0.slice(cut.index); }
          var own = (inline + ' ' + rest.join(' ')).trim();
          out.push({ page: pi + 1, vrow: i, box: { x: items[j].x, y: items[j].y, w: items[j].w, h: items[j].h }, raw: name,
            own: own, rest: own.slice(0, 200), use: null, topical: TOPICAL.test(name + ' ' + own) });
        }
      }
      /* まとめて書かれた用法（Rp ごとに「1日1回朝食後 14日分」と、薬の上か下に1行だけある形）を、
         自分の行に時点の語が無い薬へ当てる。上下どちらに書く書類かは、そのページで最初に出るのが
         薬の行か用法の行かで決める（決めきれない時は当てない＝用法が読めない ⚠ のまま） */
      var mine = out.filter(function (r) { return r.page === pi + 1; });
      var useRows = [];
      rows.forEach(function (rw, ri) { if (isUseRow(rw)) useRows.push({ ri: ri, t: rw.items.map(function (x) { return x.t; }).join(' ') }); });
      if (mine.length && useRows.length) {
        var before = useAbove;
        mine.forEach(function (r) {
          if (/食後|食前|就寝前|寝る前|眠前|起床時|毎食/.test(nfkc(r.own).replace(/\s+/g, ''))) return;
          var g = null, k2;
          if (before) { for (k2 = useRows.length - 1; k2 >= 0; k2--) if (useRows[k2].ri < r.vrow) { g = useRows[k2]; break; } }
          else { for (k2 = 0; k2 < useRows.length; k2++) if (useRows[k2].ri > r.vrow) { g = useRows[k2]; break; } }
          /* 間に別の用法の行を挟まない（その組の用法だけ）・離れすぎない */
          if (g && Math.abs(rows[g.ri].cy - rows[r.vrow].cy) <= 0.25) { r.group = g.t; r.rest = (r.own + ' ' + g.t).trim().slice(0, 200); }
        });
      }
      mine.forEach(function (r) { r.use = parseUse(r.rest, header, opts.prnRe); r.topical = TOPICAL.test(r.raw + ' ' + r.rest); });
    });
    return out;
  }

  /* ── 5. 名前を確かめる（寄せる）──
     読んだ名前が、次のどれかと一字まで同じかを見る（上ほど優先）。
       current … この方の今の定期薬の名前（施設の書き方）
       used    … 施設で使っている名前（全件データの定期薬の名前・氏名は受け取らない）
       items   … 薬価基準の品目（[[品名, 単位, [屋号…]], …]）
     後発品の多くは薬価基準では統一名（「◯◯ベシル酸塩5mg錠」）で、薬情の書き方（「◯◯錠5mg「屋号」」）と合わないため、
     施設の書き方を先に見る（定期薬の入力パネルと同じ考え・2026-10-01）。
     戻り値 {name, maker, unit, source:'current'|'used'|'yakka'|'', makerOk, near:[候補], ambiguous, dist} */
  /* 照合の鍵（書き込む名前には使わない）。μg の書き方（ug・mcg）と「カブセル」の違いはここで吸収する（施設の定期薬にも同じ揺れがある・2026-11-05） */
  function drugKey(s) { return nfkc(s).replace(/\s+/g, '').replace(/^【[^】]*】/, '').replace(/^[(（][^)）]*[)）]/, '').replace(/(\d)(?:ug|mcg)(?![A-Za-z])/gi, '$1μg').replace(/カブセル/g, 'カプセル'); }
  function splitMaker(s) {
    var t = nfkc(s).replace(/\s+/g, ''), m = /「([^」]+)」$/.exec(t);
    return m ? { base: t.slice(0, m.index), maker: m[1] } : { base: t.replace(/「[^」]*$/, ''), maker: '' };
  }
  function strength(s) { var m = /(\d+(?:\.\d+)?)(mg|μg|µg|g|mL|ml|%)/i.exec(s); return m ? m[1] + m[2].toLowerCase().replace('µ', 'μ') : ''; }
  /* 行の頭の薬の名前。施設の定期薬は名前の後ろを全角の「：」で区切る書き方もある（「〇〇錠5mg：1日1回」・2026-11-05 実データ） */
  function lineName(s) { return String(s || '').trim().split(/[\s：]/)[0] || ''; }
  /* 規格と剤形の並びだけが違う同じ薬（薬情「〇〇錠30mg「屋号」」と薬価基準の一般名「〇〇30mg錠」）を同じとみなす鍵
     （2026-11-05・実際の薬情で、後発品の多くがこの違いだけで一字一致しなかった）。規格の数字が無い名前は作らない（広く結ばない）。
     長音・ハイフンの違い（「アスパラーCA」と「アスパラ－CA」）は両方から外して比べる */
  function canonKey(s) {
    var t = drugKey(s).replace(/[ー\-‐－]/g, ''), st = '', fm = '';
    t = t.replace(/(\d+(?:\.\d+)?)(mg|μg|g|mL|%)/i, function (m, v, u) {
      /* 規格の単位の違い（500μg と 0.5mg）はそろえる（一般名は mg・薬情は μg と書くことがある・反証レビュー 2026-11-05 指摘3） */
      st = /^μg$/i.test(u) ? String(Number(v) / 1000) + 'mg' : m.toLowerCase();
      return '';
    });
    t = t.replace(/(OD)?(錠|カプセル|散|顆粒|細粒|内用液|液|シロップ|ゼリー|テープ|パップ|軟膏|クリーム|ローション|点眼液|ゲル)/, function (m) { fm = m; return ''; });
    return t && st && fm ? t + '|' + fm + '|' + st : '';
  }
  function yakkaCanon(items) {
    if (yakkaCanon.memo && yakkaCanon.memo.items === items) return yakkaCanon.memo.keys;
    var keys = items.map(function (it) { return canonKey(it && it[0]); });
    yakkaCanon.memo = { items: items, keys: keys };
    return keys;
  }
  /* 薬価基準収載医薬品コードの先頭9桁（成分・剤形・規格）で、名前の違う同じ薬（先発の商品名と後発品）を結ぶ（meds-yakka-yj.js・2026-11-05）。
     鍵は品名（屋号・かっこ書きを外す）と、塩の名前（ベシル酸塩など）を外した形・口腔内崩壊錠を OD錠 とした形の、規格と剤形の並びをそろえた鍵。
     ★1つの鍵が2つ以上のコードに当たる時は結ばない（別の剤形・規格・塩を同じにしない） */
  var YJ_SALT = /(ベシル酸塩|塩酸塩|臭化水素酸塩|マレイン酸塩|フマル酸塩|酒石酸塩|メシル酸塩|クエン酸塩|硫酸塩|リン酸塩|酢酸塩|コハク酸塩|ナトリウム水和物|カリウム水和物|カルシウム水和物|水和物|ナトリウム|カリウム|カルシウム)(?=[0-9]|錠|OD|カプセル|$)/g;
  function yjKeys(name) {
    var a = drugKey(splitMaker(name).base).replace(/[(（][^)）]*[)）]$/, '').replace(/口腔内崩壊錠/g, 'OD錠'), out = [];
    [a, a.replace(YJ_SALT, '')].forEach(function (v) { var k = canonKey(v) || v; if (k && out.indexOf(k) < 0) out.push(k); });
    return out;
  }
  function yjIndex(text) {
    if (typeof text !== 'string' || !text) return null;
    if (yjIndex.memo && yjIndex.memo.text === text) return yjIndex.memo.idx;
    var idx = {};
    text.split('\n').forEach(function (line) {
      var t = line.split('\t'); if (t.length !== 2 || !/^[0-9A-Z]{9}$/.test(t[0])) return;
      t[1].split('|').forEach(function (nm) { yjKeys(nm).forEach(function (k) { if (!idx[k]) idx[k] = t[0]; else if (idx[k] !== t[0]) idx[k] = '*'; }); });
    });
    yjIndex.memo = { text: text, idx: idx };
    return idx;
  }
  function yjOf(name, idx) {
    if (!idx) return '';
    var got = '';
    var ks = yjKeys(name);
    for (var i = 0; i < ks.length; i++) { var y = idx[ks[i]]; if (!y || y === '*') continue; if (got && got !== y) return ''; got = y; }
    return got;
  }
  function yakkaKeys(items) {
    if (yakkaKeys.memo && yakkaKeys.memo.items === items) return yakkaKeys.memo.keys;
    var keys = items.map(function (it) { return drugKey(it && it[0]); });
    yakkaKeys.memo = { items: items, keys: keys };
    return keys;
  }
  function snap(raw, ctx) {
    ctx = ctx || {};
    var sm = splitMaker(raw), base = drugKey(sm.base), mk = nfkc(sm.maker);
    var res = { name: '', maker: '', unit: '', source: '', makerOk: false, near: [], ambiguous: false, dist: 0 };
    if (!base) return res;
    /* 施設の書き方（今の定期薬・施設で使っている名前）: 名前と屋号の組で見る */
    var fac = [];
    (Array.isArray(ctx.current) ? ctx.current : []).forEach(function (l) { var x = splitMaker(lineName(l)); if (x.base) fac.push({ base: drugKey(x.base), name: x.base, maker: x.maker, src: 'current' }); });
    (Array.isArray(ctx.used) ? ctx.used : []).forEach(function (l) { var x = splitMaker(lineName(l)); if (x.base) fac.push({ base: drugKey(x.base), name: x.base, maker: x.maker, src: 'used' }); });
    var i, f;
    /* 今の定期薬に同じ薬が別の屋号で書かれている時は、どの照合で決まっても屋号の不一致として ⚠ にする
       （ほかの方の屋号なしの名前で結んで、今の行の屋号を黙って消さない・反証レビュー 2026-11-05 指摘2） */
    var ck0 = canonKey(base), clash = mk ? fac.filter(function (x) { return x.src === 'current' && x.maker && nfkc(x.maker) !== mk && (x.base === base || (ck0 && canonKey(x.base) === ck0)); }) : [];
    var mark = function (r) { if (clash.length && r.source) { r.makerOk = false; r.near = clash.slice(0, 3).map(function (x) { return x.name + '「' + x.maker + '」'; }); } return r; };
    for (i = 0; i < fac.length; i++) {
      f = fac[i];
      /* 施設の書き方に屋号が無い時は、書類の屋号を問わず同じ薬とし、施設の書き方（屋号なし）のまま使う
         （施設の定期薬は多くが屋号を書かない。屋号だけの違いで「変える」にしない・2026-11-05 実データで確かめた）。
         施設の書き方に屋号があって書類と違う時は、今までどおり一致にしない */
      if ((f.base === base || (canonKey(f.base) && canonKey(f.base) === canonKey(base))) && (!mk || !f.maker || nfkc(f.maker) === mk)) {
        res.name = f.name; res.maker = f.maker ? (mk ? sm.maker : (f.src === 'current' ? f.maker : '')) : ''; res.source = f.src; res.makerOk = true; return mark(res);
      }
    }
    /* 名前が違っても、コード9桁（成分・剤形・規格）が同じ施設の書き方の薬があれば同じ薬とする（先発の商品名⇔後発品）。
       書き込む名前は書類の名前（実際に調剤された品）にし、今の定期薬の行と結ぶために施設の名前を alias に持つ（仮置き 2026-11-05） */
    var yidx = yjIndex(ctx.yj), ymine = yjOf(base, yidx);
    if (ymine) {
      for (i = 0; i < fac.length; i++) {
        f = fac[i];
        if (yjOf(f.base, yidx) !== ymine) continue;
        res.name = sm.base.replace(/\s+/g, ''); res.maker = f.maker ? sm.maker : ''; res.source = f.src; res.makerOk = true; res.alias = f.name; res.yj = ymine;
        return mark(res);
      }
    }
    var items = Array.isArray(ctx.items) ? ctx.items : [], keys = yakkaKeys(items), hit = -1;
    for (i = 0; i < keys.length; i++) if (keys[i] === base) { hit = i; break; }
    if (hit < 0) { var ck = canonKey(base), cks = ck ? yakkaCanon(items) : []; for (i = 0; i < cks.length; i++) if (cks[i] === ck) { hit = i; break; } }
    if (hit >= 0) {
      var it = items[hit], list = Array.isArray(it[2]) ? it[2] : [];
      res.name = String(it[0]); res.unit = String(it[1] || ''); res.source = 'yakka'; res.maker = sm.maker;
      /* 薬価基準の屋号の一覧は欠けが多い（一覧に無い屋号の製品もある）。一覧に無いだけでは止めず、
         一覧の屋号と1字だけ違う時（読み違いの疑い）だけ確かめる印を付ける */
      res.makerOk = true;
      if (mk && !list.some(function (x) { return nfkc(x) === mk; })) {
        var nm = list.filter(function (x) { return dist(nfkc(x), mk, 1) === 1; });
        if (nm.length) { res.makerOk = false; res.near = nm.slice(0, 3).map(function (x) { return res.name + '「' + x + '」'; }); }
      }
      return mark(res);
    }
    /* 一字一致が無い: 近い名前を候補に出す（決めない）。規格の数字が同じものだけ */
    var st = strength(base), sc = [];
    fac.forEach(function (f2) { if (st && f2.base.indexOf(st) < 0) return; var d = dist(base, f2.base, 3); if (d <= 3) sc.push({ n: f2.name + (f2.maker ? '「' + f2.maker + '」' : ''), d: d, p: 0 }); });
    for (i = 0; i < keys.length; i++) {
      if (st && keys[i].indexOf(st) < 0) continue;
      var d = dist(base, keys[i], 3);
      if (d <= 3) sc.push({ n: String(items[i][0]), d: d, p: 1 });
    }
    sc.sort(function (a, b) { return a.d - b.d || a.p - b.p; });
    var seen = {};
    sc = sc.filter(function (o) { if (seen[o.n]) return false; seen[o.n] = 1; return true; });
    res.near = sc.slice(0, 3).map(function (o) { return o.n; });
    if (sc.length) { res.dist = sc[0].d; res.ambiguous = sc.length > 1 && sc[1].d - sc[0].d <= 1; }
    return res;
  }

  /* ── 5-2. 1剤1行の材料（入居者マスタの mpkLine に渡す形）と、確かめる印 ──
     戻り値 {spec:{name, maker, slots, dose, unit, meal, free}, warn:[文], skip:bool（頓服・外用など、既定では入れない）} */
  function fmtNum(n) { return String(Math.round(n * 100) / 100); }
  function lineSpec(row, sn) {
    var u = row.use, warn = [], sm = splitMaker(row.raw);
    var name = sn && sn.source ? sn.name : sm.base, maker = sn && sn.source ? ((sn.source === 'current' || sn.source === 'used') ? sn.maker : (sn.maker || sm.maker)) : sm.maker;   /* 施設の書き方に合わせた時は、その屋号（無ければ無し）を使う */
    var unit = u.unit || (sn && sn.unit) || '';
    var spec = { name: name, maker: maker, slots: [], dose: 0, unit: unit, meal: u.meal || '', free: '', alias: sn && sn.alias ? sn.alias : '' };
    var skip = false;
    if (!sn || !sn.source) warn.push(sn && sn.near && sn.near.length ? '薬の名前が一字一致しません（近い名前: ' + sn.near.join('・') + '）' : '薬の名前が、今の定期薬・施設で使っている名前・薬価基準のどれとも一字一致しません');
    else if (!sn.makerOk) warn.push('屋号「' + sm.maker + '」が一致しません' + (sn.near && sn.near.length ? '（近い名前: ' + sn.near.join('・') + '）' : ''));
    if (sn && sn.ambiguous) warn.push('近い名前が複数あり、決めきれません');
    var usage = row.rest.replace(/\s+/g, ' ').trim();
    if (u.prn) { warn.push('頓服の書き方です（定期薬に入れるかを決めてください）'); skip = true; }
    if (row.topical) { warn.push('外用・注射の薬のようです（内服の定期薬の欄に入れるかを決めてください）'); skip = true; }
    var n = u.slots.length;
    if (!u.prn && n && u.amount > 0 && unit && (u.meal || (n === 1 && u.slots[0] === '眠前')) && !u.extra.length) {
      var per = u.per;
      if (!per) { warn.push('量が1日量か1回量か読めません（1日量として計算しました）'); per = 'day'; }
      var nMeal = u.slots.filter(function (k) { return k !== '眠前'; }).length;
      spec.slots = u.slots.slice(); spec.meal = nMeal ? u.meal : '';
      spec.dose = per === 'dose' ? u.amount : u.amount / n;
      if (u.times && u.times !== n) warn.push('「1日' + u.times + '回」と時点の数（' + n + '）が合いません');
      if (Math.round(spec.dose * 2) !== spec.dose * 2) warn.push('1回量が ' + fmtNum(spec.dose) + unit + ' になります（割り切れません）');
    } else {
      spec.free = usage.replace(/\d+日分/g, '').replace(/\s+/g, ' ').trim();
      if (!skip) warn.push(u.extra.length ? '毎日の決まった時点ではない書き方です（' + u.extra.join('・') + '）' : '用法・用量が読めません');
    }
    return { spec: spec, warn: warn, skip: skip };
  }
  /* 書類の中で日数が他と違う・短い行（臨時の疑い） */
  function shortDays(rows) {
    var cnt = {}, best = 0, mode = 0;
    rows.forEach(function (r) { var d = r.use.days; if (d) { cnt[d] = (cnt[d] || 0) + 1; if (cnt[d] > best) { best = cnt[d]; mode = d; } } });
    return rows.map(function (r) { var d = r.use.days; return !!(d && ((mode && d < mode) || d < 7)); });
  }

  /* ── 6. 今の定期薬との対応付け ── 名前の語幹（剤形の語の手前・規格を除く）で結ぶ */
  /* 同じ薬かを見る鍵: 剤形の語の手前（語幹）と、剤形の語の後ろ（規格の数字を除く）の組。
     語幹が3文字未満の時は結ばない（「架空錠N」と「架空錠Z」のように頭だけ同じ別の薬を結ばない） */
  function stem(s) {
    var t = drugKey(splitMaker(String(s).split(/\s/)[0] || '').base);
    var m = /^(.+?)(OD)?(錠|カプセル|散|顆粒|細粒|末|内用液|液|シロップ|ゼリー|DS|テープ|パップ|軟膏|クリーム|点眼)(.*)$/.exec(t);
    var n = (m ? m[1] : t).replace(/\d+(?:\.\d+)?(?:mg|μg|g|mL|%)?$/i, '');
    if (n.length < 3) return '';
    /* 剤形の語の後ろは、かっこ書き（屋号など）と規格の数字を除いた英字だけを比べる（例「錠N」と「錠Z」は別の薬） */
    var tail = m ? m[4].replace(/[「『(（【<＜][^」』)）】>＞]*[」』)）】>＞]?/g, '').replace(/\d+(?:\.\d+)?(?:mg|μg|g|mL|%)/ig, '').replace(/[^A-Za-z]/g, '').toUpperCase() : '';
    return n + '|' + tail;
  }
  /* 知らせ・重なりの確かめに使う「同じ薬か」の鍵（語幹が取れない短い名前は、規格を除いた名前そのもの）。
     行どうしを結ぶのには使わない（結ぶのは stem だけ。知らせを出しすぎる側に倒す） */
  function ident(l) {
    var k = stem(l); if (k) return k.split('|')[0];
    var n = drugKey(splitMaker(lineName(l)).base).replace(/\d+(?:\.\d+)?(?:mg|μg|g|mL|%)/ig, '');
    return n.length >= 2 ? n : '';
  }
  /* rows: [{line}]（作った行）, current: 今の定期薬の全文 → {pairs:[{row, cur, kind}], left:[今の行で対応の無いもの]}
     kind: 'same'（同じ行）・'change'（同じ薬で中身が違う）・'add'（今に無い） */
  /* 今の行と、組み立てた材料（spec）が同じ意味か。名前（屋号を含む）が同じで、1日の量・単位・時点・食前後が同じ時だけ真。
     読めない・決めきれない時は偽（＝変更として人が見比べる） */
  function sameMeaning(curLine, spec) {
    if (!spec || spec.free || !spec.slots || !spec.slots.length || !(spec.dose > 0)) return false;
    var c = String(curLine || '').trim(), nm = splitMaker(lineName(c));
    if (drugKey(nm.base) !== drugKey(spec.name) || nfkc(nm.maker) !== nfkc(spec.maker || '')) return false;
    var u = parseUse(c.slice(lineName(c).length), 'day');
    if (!u.slots.length || !(u.amount > 0) || u.prn || u.extra.length) return false;
    var tot = u.per === 'dose' ? u.amount * u.slots.length : u.amount;
    if (u.slots.join() !== spec.slots.join()) return false;
    if ((u.meal || '') !== (spec.meal || '')) return false;
    if ((u.unit || '') !== (spec.unit || '')) return false;
    return Math.abs(tot - spec.dose * spec.slots.length) < 1e-9;
  }
  function matchCurrent(rows, current) {
    var cur = String(current == null ? '' : current).split(/\r\n|\r|\n/).map(function (l) { return l.replace(/\s+$/, ''); }).filter(function (l) { return l.trim(); });
    var used = {}, pairs = [];
    var cmp = function (s) { return nfkc(s).replace(/\s+/g, ' ').trim(); };
    rows.forEach(function (r) {
      var line = r.line || '', j, hit = -1;
      for (j = 0; j < cur.length; j++) if (!used[j] && cmp(cur[j]) === cmp(line)) { hit = j; break; }
      if (hit >= 0) { used[hit] = 1; pairs.push({ row: r, cur: cur[hit], kind: 'same' }); return; }
      var a = drugKey(splitMaker(lineName(line)).base);
      for (j = 0; j < cur.length; j++) if (!used[j] && drugKey(splitMaker(lineName(cur[j])).base) === a && a) { hit = j; break; }
      if (hit < 0) { var st = stem(line); if (st) for (j = 0; j < cur.length; j++) if (!used[j] && stem(cur[j]) === st) { hit = j; break; } }
      /* 名前の違う同じ薬（コード9桁が同じ・snap が alias に施設の名前を持たせた）を今の行と結ぶ */
      if (hit < 0 && r.spec && r.spec.alias) { var al = drugKey(splitMaker(r.spec.alias).base); for (j = 0; j < cur.length; j++) if (!used[j] && drugKey(splitMaker(lineName(cur[j])).base) === al) { hit = j; break; } }
      if (hit >= 0) {
        used[hit] = 1;
        /* 書き方だけが違う（同じ薬・同じ屋号で、1日の量・単位・時点・食前後が同じ）なら、今の行のまま（kind 'same'・how 'meaning'） */
        if (r.spec && sameMeaning(cur[hit], r.spec)) { pairs.push({ row: r, cur: cur[hit], kind: 'same', how: 'meaning' }); return; }
        pairs.push({ row: r, cur: cur[hit], kind: 'change' });
        return;
      }
      pairs.push({ row: r, cur: '', kind: 'add' });
    });
    return { pairs: pairs, left: cur.filter(function (l, j) { return !used[j]; }) };
  }

  /* ── 7. 反映する全文を作る ──
     current の並びを保ち、変える行は置き換え、中止の行は除き、足す行は末尾に足す。
     decisions: {change:[{from, to}], stop:[行], add:[行]} */
  function buildAfter(current, dec) {
    /* 今の定期薬の行（空行・行の並びを含む）はそのまま残し、変える・中止の行だけを差し替える。足す行は最後の薬の行の後ろに足す */
    var raw = String(current == null ? '' : current).split(/\r\n|\r|\n/);
    var stop = (dec.stop || []).slice(), chg = (dec.change || []).slice(), out = [];
    raw.forEach(function (l0) {
      var l = l0.replace(/\s+$/, '');
      if (!l.trim()) { out.push(l0); return; }
      var si = stop.indexOf(l); if (si >= 0) { stop.splice(si, 1); return; }
      for (var i = 0; i < chg.length; i++) if (chg[i].from === l) { out.push(chg[i].to); chg.splice(i, 1); return; }
      out.push(l0);
    });
    var tail = [];
    while (out.length && !out[out.length - 1].trim()) tail.unshift(out.pop());
    (dec.add || []).forEach(function (l) { out.push(l); });
    return out.concat(tail).join('\n').replace(/\s+$/, '');
  }

  /* ── 8. 確認表の行を作る ──
     pairs（matchCurrent の結果）と left（書類に無い今の行）から、確認表の行を作る。
     specs: pairs と同じ並びの lineSpec の結果（spec・warn・skip）。lines: pairs と同じ並びの作った行（mpkLine）。
     戻り値の行 {kind:'same'|'change'|'add'|'left', cur, line, raw, warns:[], action, checked:false}
       action の既定: same=keep（変えない）・change=change（書類の行へ）・add=add（足す。頓服・外用は skip）・left=''（決めるまで反映できない）
       書類の用法を組めなかった change は、今の行のまま（keep）を既定にして印を付ける */
  function buildRows(pairs, left, specs, opts) {
    opts = opts || {};
    var rows = [];
    pairs.forEach(function (p, i) {
      var sp = specs[i] || { warn: [], skip: false, spec: {} }, w = sp.warn.slice();
      if (opts.short && opts.short[i]) w.push('日数が他の行より短い・7日未満です（臨時の処方の疑い）');
      if (opts.slotWarn && opts.slotWarn[i]) w.push(opts.slotWarn[i]);
      var r = { kind: p.kind, cur: p.cur || '', line: p.row.line || '', raw: p.row.raw || '', page: p.row.page || 1, box: p.row.box || null,
        warns: w, action: '', checked: false };
      if (p.kind === 'same') { r.action = 'keep'; r.line = p.cur; }
      else if (p.kind === 'change') {
        if (sp.spec && sp.spec.free) { r.action = 'keep'; r.warns.push('書類の用法を読めなかったので、今の行のままにしています（原本と見比べてください）'); }
        else r.action = 'change';
      } else if (p.kind === 'add') r.action = sp.skip ? 'skip' : 'add';
      /* 自動で作った行（人が直す前）。取り込みの一致率（metricOf）が「人が直したか」を比べる元（2026-10-26 代表者の決定） */
      r.auto = r.line;
      rows.push(r);
    });
    (left || []).forEach(function (l) {
      rows.push({ kind: 'left', cur: l, line: l, raw: '', page: 0, box: null, warns: [], action: '', checked: false, auto: l });
    });
    var nameOf = function (l) { return drugKey(splitMaker(lineName(l)).base); };
    var lefts = rows.filter(function (r) { return r.kind === 'left'; });
    rows.forEach(function (r) {
      /* 名前の語幹で結んだ「変える」で規格が違う（増量・減量か、別の薬の重なりか）（設計書 §4-3） */
      if (r.kind === 'change') {
        var a = strength(nameOf(r.cur)), b = strength(nameOf(r.line || r.raw));
        if (a && b && a !== b) r.warns.push('規格が今の行（' + a + '）と違います（' + b + '）。増量・減量か、別の薬の重なりかを確かめてください');
      }
      /* 対応の付かない「足す」と、書類に無い今の行が同じ方の中に同時にある（先発↔後発などの書き方違いの疑い・設計書 §4-3） */
      if (r.kind === 'add' && lefts.length) r.warns.push('今の定期薬に、書類に無い薬が ' + lefts.length + ' 行あります。名前の書き方違い（先発・後発など）で同じ薬でないか確かめてください');
    });
    /* 書類に無い今の行のうち、書類の薬と同じ語幹の行（1つの薬を時点ごとに2行に分けて書いている等）には知らせを付ける */
    /* 名前の違う同じ薬（コード9桁が同じ・opts.yjOf）も同じ薬として知らせる。施設が1つの薬を時点ごとに2行で書き、
       書類が後発品の名前で1行の時、片方の行だけ結ばれて、もう片方が「残す」になり量が二重になるのを防ぐ（反証レビュー 2026-11-05 指摘1） */
    var yjf = typeof opts.yjOf === 'function' ? opts.yjOf : null;
    var yjOfLine = function (l) { if (!yjf) return ''; try { return String(yjf(lineName(l)) || ''); } catch (e) { return ''; } };
    /* 同じ成分（コードの先頭7桁）の「足す」と書類に無い今の行を結ぶ（先発→後発の切り替えで、後発品が足す行・先発品が残す行に分かれる時・本人指示 2026-11-10）。
       自動では消さない。足す行に知らせと結んだ今の行の番号（twin）を付け、画面の「置き換える」で人が今の行を中止にする */
    var ingOf = function (l) { var y = yjOfLine(l); return /^\w{7}/.test(y) ? y.slice(0, 7) : ''; };
    rows.forEach(function (r) {
      if (r.kind !== 'add') return;
      var ia = ingOf(r.line) || ingOf(r.raw), sa = ident(r.line || r.raw);
      if (!ia && !sa) return;
      for (var k = 0; k < rows.length; k++) {
        var x = rows[k];
        if (x.kind !== 'left') continue;
        var ib = ingOf(x.cur);
        var byCode = !!(ia && ib && ia === ib);
        if (byCode || (sa && ident(x.cur) === sa)) {
          r.twin = k;
          /* コードで結んだ時だけ「同じ成分」と言い切る。名前の語幹だけで結んだ時は「同じ薬かもしれない」にとどめる（反証レビュー 2026-11-10 指摘5） */
          r.twinWarn = byCode
            ? '今の定期薬の「' + lineName(x.cur) + '」と同じ成分です。先発品から後発品への切り替えなら「今の行と置き換える」を押してください（両方飲む薬なら、そのまま足してください）'
            : '今の定期薬の「' + lineName(x.cur) + '」と同じ薬かもしれません（名前が似ています）。切り替えなら「今の行と置き換える」を押してください（別の薬なら、そのまま足してください）';
          r.warns.push(r.twinWarn);
          break;
        }
      }
    });
    lefts.forEach(function (r) {
      var st = ident(r.cur), ly = yjOfLine(r.cur);
      var same = rows.filter(function (x) { return x.kind !== 'left' && ((st && ident(x.line || x.raw) === st) || (ly && (yjOfLine(x.line) === ly || yjOfLine(x.raw) === ly || yjOfLine(x.cur) === ly))); })[0];
      if (same) r.warns.push('書類の「' + lineName(same.raw || same.line) + '」と同じ薬の名前です（行の分け方が違うかもしれません。量・時点が重ならないか確かめてください）');
    });
    return rows;
  }

  /* ── 9. 反映できるか（設計書 §4-3）──
     st: {id, dates:{labeled, other}, date, today, identity, server, rows, current, lastChange, oldChecked, sameDay, ack, dupChecked, dateChecked}
     戻り値 {stop:'理由（あれば反映できない）', notes:[知らせるだけ], after, counts:{change, add, stop}, dupStems, importDay:取り込んだ日を調剤日にしたか} */
  function judge(st) {
    var rows = st.rows || [], current = String(st.current == null ? '' : st.current), notes = [], stop = '';
    var dec = { change: [], stop: [], add: [] };
    rows.forEach(function (r) {
      if (r.kind === 'change' && r.action === 'change' && r.line && r.line !== r.cur) dec.change.push({ from: r.cur, to: r.line });
      else if (r.kind === 'add' && r.action === 'add' && r.line) dec.add.push(r.line);
      else if (r.kind === 'left' && r.action === 'stop') dec.stop.push(r.cur);
      /* 書類に無い今の行をその場で直した（先発の行を後発の名前に直す等・本人指示 2026-11-10） */
      else if (r.kind === 'left' && r.action === 'edit' && r.line && r.line.trim() && r.line !== r.cur) dec.change.push({ from: r.cur, to: r.line });
    });
    var after = buildAfter(current, dec);
    var lines = after.split('\n').filter(function (l) { return l.trim(); });
    var counts = { change: dec.change.length, add: dec.add.length, stop: dec.stop.length };
    var unchecked = rows.filter(function (r) { return r.warns && r.warns.length && !r.checked && !(r.action === 'skip' || (r.kind === 'same')); }).length;
    var undecided = rows.filter(function (r) { return r.kind === 'left' && r.action !== 'keep' && r.action !== 'stop' && r.action !== 'edit'; }).length;
    var emptyEdit = rows.filter(function (r) { return r.kind === 'left' && r.action === 'edit' && !String(r.line || '').trim(); }).length;
    var labeled = (st.dates && st.dates.labeled) || [], other = (st.dates && st.dates.other) || [];
    var seen = {}, dup = 0, stems = {}, dupStems = [];
    lines.forEach(function (l) { var k = nfkc(l).replace(/\s+/g, ' ').trim(); if (seen[k]) dup++; seen[k] = 1; });
    /* 同じ薬（語幹）が2行以上になり、そのどれかが今回足す・変える行（設計書 §4-3・薬の変更候補の dupS と同じ考え） */
    var touched = {};
    /* 同じ薬の鍵: 語幹（ident）と、渡された時はコード9桁（st.yjOf・名前の違う同じ薬も重なりとして見る） */
    var keysOf = function (l) { var ks = [], k = ident(l); if (k) ks.push(k); if (typeof st.yjOf === 'function') { try { var y = st.yjOf(lineName(l)); if (y) ks.push('YJ:' + y); } catch (e) { /* 引けない時は語幹だけ */ } } return ks; };
    dec.add.concat(dec.change.map(function (x) { return x.to; })).forEach(function (l) { keysOf(l).forEach(function (k) { touched[k] = 1; }); });
    var listed = {};
    lines.forEach(function (l) { keysOf(l).forEach(function (k) { stems[k] = (stems[k] || 0) + 1; if (stems[k] === 2 && touched[k] && !listed[lineName(l)]) { listed[lineName(l)] = 1; dupStems.push(lineName(l)); } }); });
    /* 「調剤日」の語の付いた日付が無い書類は、取り込んだ日（今日）を調剤日として記録し、止めない
       （最新の薬情だけを読む運用のため・代表者の決定 2026-10-22） */
    var importDay = !labeled.length && !!st.today && String(st.date) === String(st.today);
    if (!st.id) stop = '振り分け先（どの方の書類か）が決まっていません';
    else if (st.server === 'old') stop = '入居者マスタGASの貼り替えがまだのため、反映できません（確認表は見られます）';
    else if (st.server !== 'ok') stop = '入居者マスタGASに届きません。少し待って開き直してください';
    else if (!st.date) stop = labeled.length > 1 ? '調剤日が2つ以上あります。この書類の調剤日を1つ選んでください' : '調剤日を選んでください';
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(String(st.date))) stop = '調剤日の形が正しくありません';
    else if (labeled.indexOf(String(st.date)) < 0 && !importDay && !st.dateChecked) stop = '選んだ日付（' + st.date + '）には「調剤日」などの語がありません。原本でこの日付が調剤日か確かめて、印を付けてください';
    else if (st.today && String(st.date) > String(st.today)) stop = '調剤日（' + st.date + '）が今日より後です。書類の日付を確かめてください（次回の予定日などを読んでいないか）';
    else if (!st.identity) stop = '書類の氏名を見て、この方の書類だと確かめたら、印を付けてください';
    else if (undecided) stop = '書類に無い今の薬が ' + undecided + ' 行あります。「残す」「直す」「中止」のどれかを選んでください';
    else if (emptyEdit) stop = '「直す」の行が空です（' + emptyEdit + ' 行）。消す時は「中止」を選んでください';
    else if (unchecked) stop = '⚠ の行が ' + unchecked + ' 行あります。原本と見比べて「確かめた」に印を付けてください';
    else if (st.lastChange && String(st.date) < String(st.lastChange) && !st.oldChecked)
      stop = 'この書類の調剤日は、定期薬の最後の変更（' + st.lastChange + '）より前です。古い書類で戻さないか確かめて、印を付けてください';
    else if (st.sameDay && !st.ack) stop = '同じ調剤日のこの方の記録から、既に反映しています。同じ変更でないかを変更履歴と見比べ、別の変更なら印を付けてください';
    else if (!counts.change && !counts.add && !counts.stop) stop = '反映する変更はありません（今の定期薬のままです）';
    else if (!lines.length) stop = '反映すると定期薬が空になります。全部の薬を止める時は編集画面で直してください';
    else if (after.length > 5000) stop = '反映する定期薬が長すぎます（5000字まで）';
    else if (/[（(]不明[）)]/.test(after)) stop = '「（不明）」が残っています。用量・用法を確かめて書き直してください';
    else if (dup) stop = '同じ行が2つになります（' + dup + '行）。足す行と今の行が重なっていないか確かめてください';
    else if (dupStems.length && !st.dupChecked) stop = '同じ名前の薬が2行になります（' + dupStems.join('・') + '）。量・時点が重ならないか確かめて、印を付けてください';
    if (importDay) notes.push('書類から調剤日を読めないため、取り込んだ日（' + st.today + '）を調剤日として記録します。最新の薬情か確かめてください');
    if (counts.stop) notes.push('「中止」が ' + counts.stop + ' 行あります。書類どおりの中止か確かめてください（取りこぼすと飲んでいる薬がマスタから消えます）');
    return { stop: stop, notes: notes, after: after, counts: counts, dupStems: dupStems, importDay: importDay };
  }

  /* 書類を開いた時の調剤日の既定（代表者の決定 2026-10-22）。
     「調剤日」の語の付いた日付が1つならそれ・2つ以上なら選ばせる（空）・0なら「取り込んだ日」を選んでおく。
     取り込んだ日は日付の値でなく印（importDay）で持ち、使う時に useDate でその時の今日へ直す
     （画面を開いたまま0時を過ぎても、昨日の日付が残って止まったり、確かめていない日付で反映したりしない） */
  function startDate(dates) {
    var labeled = (dates && dates.labeled) || [];
    return { date: labeled.length === 1 ? String(labeled[0]) : '', importDay: !labeled.length };
  }
  function useDate(c, today) {
    if (!c) return '';
    return c.importDay ? String(today || '') : String(c.date || '');
  }

  /* ── 9-1. 書類の医療機関と、書類に無い今の薬の扱い（本人指示 2026-11-10）──
     同じ医療機関からの処方なら、新しい薬情がすべて正しい（完全入れ替え）。ただし書類の薬が3剤以下で、その医療機関の定期薬より
     2剤以上少ない時は臨時薬と判断し、足す・変えるだけにする（書類に無い今の薬は残す）。
     定期薬の行には医療機関の記録が無いため、入れ替えるのは「かかりつけ病院が1つだけ入っていて、その名前が書類に書いてある」方だけ。
     かかりつけ病院が無い・2つ以上・書類に名前が見つからない時は、今までどおり書類に無い今の薬を残す側に倒す（ほかの医療機関の薬を消さない）。
     名前は全角半角・空白をそろえ、4文字以上の名前（かっこ書きは除く）が書類の【1つの行】に含まれる時だけ一致とする。「薬局」を含む行
     （門前の薬局の名前に病院名が入る）は照合に使わない。法人の頭書き（医療法人〇〇会 など）を除いた名前でも探すが、病院・医院・クリニック
     などの一般の語を除いて固有の名前が2文字以上残る時だけ使う（「内科医院」だけで別の医院に当てない・反証レビュー 2026-11-10 指摘2）。
     書類の薬の数（nDoc）は定期薬に書く行だけで数える（外用・頓服で定期薬に入れない行は数えない・同 指摘1）。
     st: {hospital:かかりつけ病院の欄（1行1件）, doc:(parseResult の書類1件), rows:(確認表の行), current:今の定期薬の全文}
     戻り値 {mode:'replace'（入れ替え）|'temp'（臨時薬・足すだけ）|'keep'（残す）, clinic:一致した名前, why:'keep・temp の理由', nDoc, nReg} */
  function clinicKey(s) {
    return nfkc(s).replace(/[（(【\[][^）)】\]]*[）)】\]]?/g, '').replace(/[\s\u3000・･]/g, '');
  }
  function clinicPlan(st) {
    st = st || {};
    var seen = {}, hs = [];
    String(st.hospital == null ? '' : st.hospital).split(/\r\n|\r|\n/).forEach(function (l) {
      var k = clinicKey(l); if (k && !seen[k]) { seen[k] = 1; hs.push({ name: String(l).trim(), key: k }); }
    });
    var doc = st.doc && typeof st.doc === 'object' ? st.doc : null, txts = [];
    (doc && Array.isArray(doc.pages) ? doc.pages : []).forEach(function (p) {
      (p && Array.isArray(p.lines) ? p.lines : []).forEach(function (l) { var k = clinicKey(l && l.t); if (k && k.indexOf('薬局') < 0) txts.push(k); });
    });
    var rows = Array.isArray(st.rows) ? st.rows : [];
    var nDoc = rows.filter(function (r) { return r && r.kind !== 'left' && !(r.kind === 'add' && r.action === 'skip'); }).length;
    var nReg = String(st.current == null ? '' : st.current).split(/\r\n|\r|\n/).filter(function (l) { return l.trim(); }).length;
    var found = function (h) {
      var ks = [h.key], b = h.key.replace(/^(社会医療法人|特定医療法人|医療法人社団|医療法人財団|医療法人|一般社団法人|社会福祉法人)[^会団]{1,20}?[会団]/, '');
      if (b !== h.key && b.replace(/(総合病院|病院|医院|クリニック|診療所|内科|外科|整形外科|皮膚科|眼科|耳鼻咽喉科|精神科|心療内科|歯科|泌尿器科|循環器科|消化器科|呼吸器科|脳神経外科|中央|医療センター|センター)/g, '').length >= 2) ks.push(b);
      return ks.some(function (k) { return k.length >= 4 && txts.some(function (t) { return t.indexOf(k) >= 0; }); });
    };
    var out = { mode: 'keep', clinic: '', why: '', nDoc: nDoc, nReg: nReg };
    if (!hs.length) { out.why = 'かかりつけ病院が入っていないため、書類に無い今の薬は残します'; return out; }
    if (hs.length > 1) { out.why = 'かかりつけ病院が2つ以上のため、書類に無い今の薬は残します（消す薬は1行ずつ選んでください）'; return out; }
    if (!txts.length || !found(hs[0])) { out.why = '書類にかかりつけ病院（' + hs[0].name + '）の名前が見つからないため、書類に無い今の薬は残します'; return out; }
    out.clinic = hs[0].name;
    if (nDoc <= 3 && nDoc <= nReg - 2) { out.mode = 'temp'; out.why = '書類の薬が ' + nDoc + ' 剤で、定期薬（' + nReg + ' 剤）より2剤以上少ないため、臨時薬と判断し、足す・変えるだけにします（書類に無い今の薬は残します）'; return out; }
    out.mode = 'replace';
    return out;
  }
  /* 確認表の行に扱いの既定を当てる（入れ替えの時だけ、書類に無い今の行で、まだ選んでいない行を「中止」にする）。行の写しを返す */
  function planRows(rows, plan) {
    return (Array.isArray(rows) ? rows : []).map(function (r) {
      var o = {}; for (var k in r) if (Object.prototype.hasOwnProperty.call(r, k)) o[k] = r[k];
      if (plan && plan.mode === 'replace' && o.kind === 'left' && !o.action) { o.action = 'stop'; o.byPlan = true; }
      return o;
    });
  }

  /* すべて入れ替え（本人指示 2026-11-10）。人がボタンで選んだ時だけ、書類に無い今の行をすべて「中止」にする（on が偽なら、この印で中止にした行を選ぶ前に戻す）。
     書類の行（足す・変える）は変えない。自動では使わない（かかりつけ病院の名前などから推し量って消さない）。行の写しを返す */
  function replaceAll(rows, on) {
    return (Array.isArray(rows) ? rows : []).map(function (r) {
      var o = {}; for (var k in r) if (Object.prototype.hasOwnProperty.call(r, k)) o[k] = r[k];
      if (o.kind !== 'left') return o;
      /* 中止にする前の選び（直した行を含む）を控え、取り消すとそれに戻す。中止にした行・戻した行は「確かめた」を外す（反証レビュー 2026-11-10 指摘3） */
      if (on) { if (o.action !== 'stop') { o.prevAct = o.action || ''; o.prevLine = o.line; o.action = 'stop'; o.byAll = true; o.line = o.cur; o.checked = false; } }
      else if (o.byAll) { o.action = o.prevAct || ''; o.line = o.prevLine != null ? o.prevLine : o.cur; delete o.byAll; delete o.prevAct; delete o.prevLine; o.checked = false; }
      return o;
    });
  }

  /* ── 9-2. まとめて反映できるか（半自動・代表者の決定 2026-11-04）──
     確認表を1人ずつ開かずに反映してよいのは、人が確かめる所が何も無い書類だけ。次を全部満たす時だけ ok:
       1. 振り分けが名簿の1人への一字一致で決まり（assign の id）、人が別の方へ選び直していない
       2. 「調剤日」の語の付いた日付がちょうど1つ（取り込んだ日・語の無い日付・2つ以上は1人ずつ）
       3. 書き換える・足す・入れない・書類に無い、のどの行にも ⚠ が無い（名前が今の定期薬・施設で使っている名前・薬価基準のどれかに一字一致・
          屋号が合う・用法用量を組めた・頓服や外用や臨時の疑いが無い・規格の違いや書き方違いの疑いが無い）。
          今の行と同じ意味の行（kind 'same'＝何も書き換えない行）の ⚠ は、確認表と同じく確かめを求めない（judge と同じ扱い）。
          書類にあって「入れない」になった足す行（外用・頓服など・定期薬に何も書かない行）も問わず、一覧に名前を出して人が見る
          （実際の薬情はほぼ全員に外用薬が載り、これで止めるとまとめて反映が使えなかった・2026-11-05 仮置き）
       4. 書類に無い今の薬（⚠ の無いもの）は、いつも「残す」を既定にする（clinicPlan の結果は知らせに使うだけで、自動で中止にしない・本人指示 2026-11-10）。
          人が一覧で選び直した扱い（st.leftAct: {行の番号: 'keep'|'stop'}）はその既定より先に効く（一覧で消せる・本人指示 2026-11-10）。
          調剤日が定期薬の最後の変更より前で、中止の行がある時は1人ずつへ回す（古い書類で新しい薬を消さない・本人指示 2026-11-10）
       5. 同じ名前の薬が2行にならない（変える・足す行の数は問わない・本人指示 2026-11-07）
       6. 調剤日が今日より後・同じ調剤日の薬情から反映済み、のどれでもない（定期薬の最後の変更より前の書類も止めない・本人指示 2026-11-07）
       7. 書類そのものに ⚠ が無い（薬情よみとりの読み残しの知らせ note・読めなかったページ・画像の無いページ・
          途中までしか読んでいないページ数。確認表で ⚠ として見せるもの＝読めなかった薬が「書類に無い今の薬」として残り、
          変更を取りこぼしたまま「反映済み」になるのを防ぐ・反証レビューの指摘 2026-11-04）
     氏名の確かめ（identity）は 1 の一字一致で代える。古い書類（最後の変更より前）の印は付いたものとして扱う（本人指示 2026-11-07）。
     それ以外の確かめの印（同じ日・重なり・語の無い日付）は付けない＝judge が止めるものはそれ以外全部止まる。
     変更が1行も無い書類は none（書かずに「変更なし」で終える）。
     st: {autoId, pickId, id, dates, today, rows, current, server, lastChange, sameDay, doc:(parseResult の書類1件), plan:(clinicPlan の結果), leftAct}
     戻り値 {ok, none, why:[1人ずつにする理由], rows:(左の行に扱いを当てた写し), judged:(judge の結果), date, kept:(残す行の数),
       older:(調剤日が最後の変更より前ならその変更の日・違えば空), plan, lefts:[{k:行の番号, cur, action}]（⚠ の無い書類に無い今の行・一覧で選び直せる）} */
  function bulkCheck(st) {
    st = st || {};
    var why = [], src = Array.isArray(st.rows) ? st.rows : [];
    var rows = src.map(function (r) {
      var o = {}; for (var k in r) if (Object.prototype.hasOwnProperty.call(r, k)) o[k] = r[k];
      o.warns = Array.isArray(r.warns) ? r.warns.slice() : [];
      o.checked = false;
      /* 書類に無い今の薬は、いつも「残す」が既定（消すのは人が一覧で選んだ時だけ・自動で中止にしない・本人指示 2026-11-10） */
      if (o.kind === 'left' && !o.warns.length) o.action = 'keep';
      return o;
    });
    var la = st.leftAct && typeof st.leftAct === 'object' ? st.leftAct : {};
    rows.forEach(function (o, k) {
      if (o.kind === 'left' && !o.warns.length && (la[k] === 'keep' || la[k] === 'stop')) o.action = la[k];
    });
    var labeled = (st.dates && Array.isArray(st.dates.labeled)) ? st.dates.labeled : [];
    var date = labeled.length === 1 ? String(labeled[0]) : '';
    if (!st.autoId || String(st.autoId) !== String(st.pickId) || String(st.id) !== String(st.autoId)) why.push('振り分けが名簿の一字一致で決まっていません');
    if (!labeled.length) why.push('書類から調剤日を読めません');
    else if (labeled.length > 1) why.push('調剤日が2つ以上あります');
    /* 入れない足す行でも、毎日使う書き方（1日N回・朝夕などの時点）の外用は、新しい定期の貼り薬などを黙って落とさないよう1人ずつへ回す（反証レビュー 2026-11-05 指摘1）。
       頓服・「適宜」「数回」などの書き方だけを問わない */
    var dailySkip = function (r) { var t = nfkc(r.raw || '').replace(/\s+/g, ''); return /1日\d回|毎食|[朝昼夕]{1,3}食|就寝前|眠前|起床時/.test(t) && !/頓|屯|適宜|必要時|数回|痛時|発熱時|便秘時|不眠時|かゆい時|疼痛時/.test(t); };
    var skipOk = function (r) { return r.kind === 'add' && r.action === 'skip' && !dailySkip(r); };
    var warned = rows.filter(function (r) { return r.warns.length && r.kind !== 'same' && !skipOk(r); }).length;
    if (warned) why.push('⚠ の行が ' + warned + ' 行あります');
    if (!rows.some(function (r) { return r.kind !== 'left'; })) why.push('書類から薬の行を読めません');
    var doc = st.doc && typeof st.doc === 'object' ? st.doc : null, pages = doc && Array.isArray(doc.pages) ? doc.pages : [];
    if (!doc || doc.error || !pages.length) why.push('書類を読めていません');
    else {
      if (doc.note) why.push('書類に読み残しの知らせがあります（' + doc.note + '）');
      if (pages.some(function (p) { return !p || p.error; })) why.push('読めなかったページがあります');
      else if (pages.some(function (p) { return !p.img; })) why.push('原本の画像が無いページがあります');
      if (doc.pagesTotal && doc.pagesTotal > pages.length) why.push('全部のページを読んでいません');
      /* 読み取りの一致が低くなりそうな書類（手で入れる印）は、まとめて反映に入れない（2026-12-06 本人指示） */
      var mo = manualOf(doc.manual);
      if (mo.on) why.push('手で入れる印の書類です（' + manualText(mo.why) + '）');
    }
    var j = judge({ id: st.id, dates: st.dates, date: date, today: st.today, identity: true, server: st.server, rows: rows, current: st.current,
      lastChange: st.lastChange, oldChecked: true, sameDay: st.sameDay, ack: false, dupChecked: false, dateChecked: false, yjOf: st.yjOf });
    var n = j.counts.change + j.counts.add, noChange = !n && !j.counts.stop;
    var older = !!(st.lastChange && date && date < String(st.lastChange)) ? String(st.lastChange) : '';
    if (j.counts.stop && older) why.push('調剤日が定期薬の最後の変更より前で、消す行があります');
    if (j.importDay) why.push('取り込んだ日を調剤日にしています');
    if (j.stop && !(noChange && /^反映する変更はありません/.test(j.stop)) && !why.length) why.push(j.stop);
    var kept = rows.filter(function (r) { return r.kind === 'left' && r.action === 'keep'; }).length;
    var skipped = rows.filter(function (r) { return r.kind === 'add' && r.action === 'skip'; }).map(function (r) { return lineName(r.raw || r.line); });
    /* 消す行が無ければ止めずに一覧で知らせる（調剤日が定期薬の最後の変更より前・本人指示 2026-11-07） */
    var lefts = [];
    rows.forEach(function (o, k) { if (o.kind === 'left' && !o.warns.length) lefts.push({ k: k, cur: o.cur, action: o.action }); });
    return { ok: !why.length && !noChange, none: !why.length && noChange, why: why, rows: rows, judged: j, date: date, kept: kept, skipped: skipped, older: older,
      plan: st.plan || null, lefts: lefts };
  }

  /* 指紋（FNV-1a 32bit・小文字の16進8桁）。入居者マスタの判断の印 S|利用者No|調剤日|指紋 に使う */
  function fnv8(s) {
    var t = nfkc(s).replace(/\s+/g, ' ').trim(), h = 0x811c9dc5;
    for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function srcKey(id, date, after) { return 'S|' + String(id) + '|' + String(date) + '|' + fnv8(after); }

  /* ── 10. 変更記録の「書類の行と扱い」（2026-10-24 代表者の決定）──
     確認表の行（buildRows の戻り値・人が選んだ action を含む）から、1行1件「扱い｜書類の行｜反映する行」を作る。
     扱いの語は action に合わせる（keep＝変えない／書類に無い今の行は残す・change＝変える・add＝足す・stop＝中止・skip＝入れない）。
     書類に無い今の行（kind 'left'）は書類の欄を「（書類に無い今の行）」にする。全体を LOG_MAX 字に収める（超える時は末尾を「…（以下 N 行）」で切る） */
  var LOG_MAX = 8000;
  function logOne(s) { return String(s == null ? '' : s).replace(/[\r\n]+/g, ' ').trim(); }
  function logRows(rows) {
    var list = (Array.isArray(rows) ? rows : []).filter(function (r) { return r && typeof r === 'object'; });
    /* ★扱いの語は「実際に定期薬へ効いたか」で決める（judge が数える条件と同じ・10/25 反証レビュー指摘1）。
       選んだ扱いが「変える」「足す」でも、反映先が空・今の行と同じなら定期薬は変わらないので、そう書く */
    var out = list.map(function (r) {
      var a = String(r.action || ''), left = r.kind === 'left', cur = logOne(r.cur), line = logOne(r.line);
      var doc = left ? '（書類に無い今の行）' : logOne(r.raw), word, to;
      if (r.kind === 'change' && a === 'change' && r.line && r.line !== r.cur) { word = '変える'; to = line; }
      else if (r.kind === 'add' && a === 'add' && r.line) { word = '足す'; to = line; }
      else if (left && a === 'stop') { word = r.byAll ? '中止（すべて入れ替え）' : '中止'; to = '（中止）'; }
      else if (left && a === 'edit') { if (r.line && r.line.trim() && r.line !== r.cur) { word = '直す'; to = line; } else { word = '残す'; to = cur; } }
      else if (a === 'change' || a === 'add') {
        word = r.kind === 'add' ? '入れない（反映先が空）' : '変えない（反映先が空か今の行と同じ）';
        to = cur || '（入れない）';
      }
      else if (a === 'skip') { word = '入れない'; to = cur || '（入れない）'; }
      else if (a === 'keep') { word = left ? '残す' : '変えない'; to = cur || line; }
      else { word = '（未選択）'; to = cur || line; }
      return word + '｜' + doc + '｜' + to;
    });
    var all = out.join('\n');
    if (all.length <= LOG_MAX) return all;
    var keep = [], len = 0;
    for (var i = 0; i < out.length; i++) {
      var tail = '…（以下 ' + (out.length - i - 1) + ' 行）';
      var add = (keep.length ? 1 : 0) + out[i].length;
      var rest = out.length - i - 1;
      /* この行を入れた後に残りがあれば、その知らせの分も空けておく */
      if (len + add + (rest ? 1 + tail.length : 0) > LOG_MAX) break;
      keep.push(out[i]); len += add;
    }
    if (!keep.length) {
      /* 1行目だけで収まらない時は、1行目を切って「…」を付ける（残りの行があれば、その知らせも付ける） */
      var more1 = out.length > 1 ? '\n…（以下 ' + (out.length - 1) + ' 行）' : '';
      return out[0].slice(0, LOG_MAX - 1 - more1.length) + '…' + more1;
    }
    return keep.join('\n') + '\n…（以下 ' + (out.length - keep.length) + ' 行）';
  }

  /* ── 11. 取り込みの一致率（2026-10-26 代表者の決定）──
     書類ごとに「薬名の行数・名簿の一致・人が直した行数と直した種類」を、氏名・薬名・入居者の番号なしで記録し、
     この端末に直近 METRIC_MAX 件だけ置く（置く・読むのは画面。ここは形を作る・確かめる・数えるだけ）。
     直した種類（correctionKinds）: 自動で作った行と人が直した後の行を比べる。比べ方は sameMeaning と同じ読み方
       薬名 … 行の頭の名前を drugKey（空白・【般】などの頭書きを除く・規格の数字は残す）と屋号で比べる。
              規格（5mg→10mg）の違いは薬名の直しに数える（drugKey・薬価基準の一字一致では別の品目＝読み違いの直し）
       量   … 1日量（1回量×時点の数に直す）と1回量のどちらかが違う
       単位 … 錠・包・g など（parseUse の単位）
       時点 … 朝・昼・夕・眠前と食前後
     どの種類にも当たらない直し（用法を読めない行・起床時などの書き足し・語の並べ替え）は「その他」に数える */
  var METRIC_MAX = 30, METRIC_V = 1;
  var METRIC_KINDS = ['name', 'dose', 'unit', 'time'];
  function cmpLine(s) { return nfkc(s).replace(/\s+/g, ' ').trim(); }
  function lineFacts(l) {
    var c = cmpLine(l), head = lineName(c), nm = splitMaker(head);
    var u = parseUse(c.slice(head.length), 'day'), n = u.slots.length;
    var ok = !!(n && u.amount > 0);
    return { name: drugKey(nm.base) + '「' + nfkc(nm.maker) + '」',
      day: ok ? Math.round((u.per === 'dose' ? u.amount * n : u.amount) * 1000) / 1000 : 0,
      once: ok ? Math.round((u.per === 'dose' ? u.amount : u.amount / n) * 1000) / 1000 : 0,
      amount: u.amount, unit: nfkc(u.unit), time: u.slots.join('・') + '|' + (u.meal || '') };
  }
  /* 戻り値 {changed, name, dose, unit, time, other}（どれも真偽）。changed が偽なら他は全部偽 */
  function correctionKinds(autoLine, fixedLine) {
    var res = { changed: false, name: false, dose: false, unit: false, time: false, other: false };
    if (cmpLine(autoLine) === cmpLine(fixedLine)) return res;
    res.changed = true;
    var a = lineFacts(autoLine), b = lineFacts(fixedLine);
    res.name = a.name !== b.name;
    res.dose = (a.day || b.day) ? (a.day !== b.day || a.once !== b.once) : a.amount !== b.amount;
    res.unit = a.unit !== b.unit;
    res.time = a.time !== b.time;
    res.other = !(res.name || res.dose || res.unit || res.time);
    return res;
  }
  /* 書類1件の記録。in: {at（ISO の日時）, autoId（自動で振り分けた方）, pickId（人が決めた方）, rows（確認表の行・auto を持つ）}
     ★返すのは数と日時だけ（id・氏名・薬名・行の文字は入れない）。
     薬名の行数＝書類から読めた行（kind 'left' 以外）。人が直した行＝反映に使った行（変える・足す・反映先が空でない）で、自動の行と文字が違うもの
     （今の行と同じ文字に直し戻した行も、読み違いの直しとして数える。扱いの切り替えだけ（今の行のまま・足さない）は数えない） */
  function metricOf(inp) {
    inp = inp || {};
    var rows = (Array.isArray(inp.rows) ? inp.rows : []).filter(function (r) { return r && typeof r === 'object'; });
    var rec = { at: String(inp.at || ''), rows: 0, match: !!inp.autoId && String(inp.autoId) === String(inp.pickId == null ? '' : inp.pickId),
      fixed: 0, name: 0, dose: 0, unit: 0, time: 0, other: 0, unread: 0 };
    /* 手で入れる印の理由（符号だけ）と、手で入れた行で反映したか（2026-12-06）。手で入れた行は読み取りの行ではないので、行の数に入れない
       （入れると「直さずに使えた行」が上がり、一致率の注意が出なくなる） */
    var mo = manualOf(inp.manual);
    if (mo.on) rec.mk = mo.why;
    if (inp.typed) { rec.typed = true; return rec; }
    rows.forEach(function (r) {
      if (r.kind === 'left') return;
      rec.rows++;
      /* 用法を読めなかった行（buildRows が今の行のままにして印を付けた行）。人が直して使った行は直した行の方に数える（2026-12-06 反証レビュー 指摘1） */
      var unread = Array.isArray(r.warns) && r.warns.some(function (w) { return /用法を読めなかった/.test(String(w)); });
      /* 反映に使った行（judge と同じく、反映先が空の行は使っていない） */
      var used = ((r.kind === 'change' && r.action === 'change') || (r.kind === 'add' && r.action === 'add')) && !!String(r.line || '').trim();
      if (!used || typeof r.auto !== 'string') { if (unread) rec.unread++; return; }
      var k = correctionKinds(r.auto, r.line);
      if (!k.changed) { if (unread) rec.unread++; return; }
      rec.fixed++;
      METRIC_KINDS.concat('other').forEach(function (n) { if (k[n]) rec[n]++; });
    });
    return rec;
  }
  /* 1件を確かめる（決まった項目だけを拾い直す・ほかの項目は捨てる）。壊れていれば null */
  function cleanMetric(o) {
    if (!o || typeof o !== 'object' || Array.isArray(o)) return null;
    var at = String(o.at || '');
    if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(at) || isNaN(Date.parse(at))) return null;
    if (typeof o.match !== 'boolean') return null;
    var rec = { at: at, rows: 0, match: o.match, fixed: 0, name: 0, dose: 0, unit: 0, time: 0, other: 0, unread: 0 }, bad = false;
    var isN = function (n) { return typeof n === 'number' && isFinite(n) && n >= 0 && n <= 10000 && Math.floor(n) === n; };
    ['rows', 'fixed', 'name', 'dose', 'unit', 'time', 'other'].forEach(function (k) {
      var n = o[k];
      if (!isN(n)) bad = true; else rec[k] = n;
    });
    /* unread（用法を読めなかった行）は 2026-12-06 に足した項目。前からの記録には無いので、無ければ0（あって形が違えば壊れた記録） */
    if (o.unread !== undefined) { if (!isN(o.unread)) bad = true; else rec.unread = o.unread; }
    /* mk（手で入れる印の理由）・typed（手で入れた行で反映した）は 2026-12-06 に足した項目。無ければ付けない。
       mk は決まった符号だけの並び（知らない符号・空・並びでない時は壊れた記録）。typed の記録は読み取りの行を数えない */
    if (o.mk !== undefined) {
      if (!Array.isArray(o.mk) || !o.mk.length || o.mk.some(function (c) { return MANUAL_CODES.indexOf(c) < 0; })) bad = true;
      else rec.mk = MANUAL_CODES.filter(function (c) { return o.mk.indexOf(c) >= 0; });
    }
    if (o.typed !== undefined) { if (o.typed !== true) bad = true; else rec.typed = true; }
    if (rec.typed && rec.rows) bad = true;
    if (bad || rec.fixed + rec.unread > rec.rows) return null;
    return rec;
  }
  /* 端末に置いた文字列 → 記録の並び（古い順）。読めない・版が違う・形が違う時は空（壊れた1件は捨てる） */
  function metricsLoad(raw) {
    var o;
    try { o = JSON.parse(String(raw == null ? '' : raw)); } catch (e) { return []; }
    if (!o || typeof o !== 'object' || o.v !== METRIC_V || !Array.isArray(o.list)) return [];
    return o.list.map(cleanMetric).filter(function (x) { return x; }).slice(-METRIC_MAX);
  }
  /* 1件足して、古いものから落として METRIC_MAX 件にする → 端末に置く文字列 */
  function metricsSave(list, rec) {
    var l = (Array.isArray(list) ? list : []).map(cleanMetric).filter(function (x) { return x; });
    var r = cleanMetric(rec); if (r) l.push(r);
    return JSON.stringify({ v: METRIC_V, list: l.slice(-METRIC_MAX) });
  }
  /* 直近の集計。{n, match, rows, fixed, name, dose, unit, time, other} */
  function summarize(list) {
    var s = { n: 0, match: 0, rows: 0, fixed: 0, name: 0, dose: 0, unit: 0, time: 0, other: 0, unread: 0, mk: 0, typed: 0, mkWhy: {} };
    (Array.isArray(list) ? list : []).map(cleanMetric).filter(function (x) { return x; }).slice(-METRIC_MAX).forEach(function (r) {
      s.n++; if (r.match) s.match++;
      if (r.mk) { s.mk++; r.mk.forEach(function (c) { s.mkWhy[c] = (s.mkWhy[c] || 0) + 1; }); }
      if (r.typed) s.typed++;
      ['rows', 'fixed', 'name', 'dose', 'unit', 'time', 'other', 'unread'].forEach(function (k) { s[k] += r[k]; });
    });
    return s;
  }
  /* 取り込み画面の欄の文（画面は textContent で入れる） */
  function metricText(s) {
    if (!s || !(s.n > 0)) return 'まだ記録がありません';
    return '直近 ' + s.n + ' 件：名簿の一致 ' + s.match + '/' + s.n + ' 件（' + Math.round(s.match / s.n * 100) + '%）・人が直した行 ' +
      s.fixed + '/' + s.rows + ' 行（薬名 ' + s.name + '・量 ' + s.dose + '・単位 ' + s.unit + '・時点 ' + s.time + '・その他 ' + s.other + '）' +
      (s.mk > 0 ? '・手で入れる印 ' + s.mk + ' 件（' + MANUAL_CODES.filter(function (c) { return s.mkWhy && s.mkWhy[c]; }).map(function (c) { return MANUAL_WORDS[c] + ' ' + s.mkWhy[c]; }).join('・') + '／手で入れた行で反映 ' + (s.typed || 0) + ' 件）' : '');
  }

  /* ── 11-2. 直した行の数を共通 DB へ送る形（2026-12-08 本人指示・様式の符号と目安は仮置き）──
     反映できた書類ごとに、直し方の種類（薬名・量・用法・その他）と様式の印の数だけを共通 DB（統合 0183 の yakujo_fix_note）へ送り、
     月に1回、直しの多い種類と様式の上位を一覧にする（読み方の規則を足す時の材料）。端末の記録（metricOf・yj_metrics）とは別で、端末の記録は変えない。
     ★送るのは決まった符号と数だけ（氏名・入居者の番号・薬名・行の文字・薬局の名前は入れない）。
     様式の印（docFormat）は、読み方の道筋と量の見出しから作る決まった符号:
       box … 「お薬名・用法・1回量」の見出しの枠の書式（parseLabeled が読んだ行）
       row-<見出し> … 薬の行ごとに用量・用法が並ぶ書式
       grp-<見出し> … 用法を Rp ごとにまとめて1行に書く書式（まとめた用法を当てた行がある）
       typed … 人が原本を見て手で入れた行
       <見出し> は量の見出し（day＝1日量・dose＝1回量・none＝見出しなし・最初に見出しのあるページで決める）
     種類の読み替え（依頼の4つ）: 薬名＝name、量＝dose か unit、用法＝time（時点と食前後）、その他＝other。
     ★日数は定期薬の行（1行1剤の自由文）に持たないので、確認表で人が日数を直すことは無い。代わりに「日数（N日分）を読めなかった内服の定期の行」を数える（no_days・外用・頓服・N回分は数えない） */
  var FMT_RE = /^(box|typed|(row|grp)-(day|dose|none))$/;
  function docFormat(prs, doc, typed) {
    var list = (Array.isArray(prs) ? prs : []).filter(function (r) { return r && typeof r === 'object'; });
    /* 日数を読めなかった行は、日数が書いてあるはずの内服の定期の行だけで数える（反証レビュー 2026-12-08 指摘1）。
       外用（topical）・頓服（prn）・「N回分」の行は日数を書かない書き方なので数えない。用法を読めなかった行（use なし）は unread で数えるので重ねない */
    var noDays = list.filter(function (r) {
      var u = r.use;
      if (!u || typeof u !== 'object' || r.topical || u.prn) return false;
      if (Array.isArray(u.extra) && u.extra.some(function (e) { return /回分/.test(String(e)); })) return false;
      return !(u.days > 0);
    }).length;
    if (typed) return { code: 'typed', noDays: 0 };
    if (list.some(function (r) { return r.labeled; })) return { code: 'box', noDays: noDays };
    var head = 'none', pages = doc && Array.isArray(doc.pages) ? doc.pages : [];
    for (var i = 0; i < pages.length; i++) {
      var h = pages[i] && Array.isArray(pages[i].lines) ? doseHeader(pages[i]) : '';
      if (h) { head = h; break; }
    }
    return { code: (list.some(function (r) { return r.group; }) ? 'grp-' : 'row-') + head, noDays: noDays };
  }
  /* in: {rows（確認表の行）, autoId, pickId, fmt（docFormat の戻り値）, typed, doc（書類の番号・乱数の uuid）}
     戻り値: 送る形 {doc, fmt, match, rows, fixed, name, qty, usage, other, unread, no_days}。形が作れない時は null */
  function fixNoteOf(inp) {
    inp = inp || {};
    var doc = String(inp.doc || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(doc)) return null;
    var f = inp.fmt && typeof inp.fmt === 'object' ? inp.fmt : null;
    var code = inp.typed ? 'typed' : (f && FMT_RE.test(String(f.code)) ? String(f.code) : '');
    if (!code) return null;
    var m = metricOf({ autoId: inp.autoId, pickId: inp.pickId, rows: inp.rows, typed: !!inp.typed });
    var out = { doc: doc, fmt: code, match: !!m.match, rows: m.rows, fixed: 0, name: 0, qty: 0, usage: 0, other: 0, unread: m.unread,
      no_days: inp.typed ? 0 : Math.min(m.rows, Math.max(0, Math.floor(Number(f && f.noDays) || 0))) };
    if (!inp.typed) {
      (Array.isArray(inp.rows) ? inp.rows : []).forEach(function (r) {
        if (!r || typeof r !== 'object' || r.kind === 'left') return;
        var used = ((r.kind === 'change' && r.action === 'change') || (r.kind === 'add' && r.action === 'add')) && !!String(r.line || '').trim();
        if (!used || typeof r.auto !== 'string') return;
        var k = correctionKinds(r.auto, r.line);
        if (!k.changed) return;
        out.fixed++;
        if (k.name) out.name++;
        if (k.dose || k.unit) out.qty++;
        if (k.time) out.usage++;
        if (k.other) out.other++;
      });
    }
    var cap = function (n) { return Math.min(500, n); };
    ['rows', 'fixed', 'name', 'qty', 'usage', 'other', 'unread', 'no_days'].forEach(function (k) { out[k] = cap(out[k]); });
    if (out.fixed + out.unread > out.rows) return null;
    return out;
  }
  /* 月の一覧（yakujo_fix_month の答え）→ 直しの多い種類と様式の上位の文の並び（定期タスクと画面が同じ文を使う）。
     目安（FIX_RULE）: 様式ごとに、書類が minDocs 件以上で、ある種類の直した行が読めた行の share% 以上の時、「読み方の規則を足す候補」にする */
  var FIX_KINDS = [['name', '薬名'], ['qty', '量'], ['usage', '用法'], ['other', 'その他']];
  var FIX_RULE = { minDocs: 3, share: 10 };
  var FMT_WORDS = { box: '見出しの枠の書式', typed: '手で入れた行', row: '行ごとの書式', grp: '用法をまとめて書く書式', day: '1日量', dose: '1回量', none: '量の見出しなし' };
  function fmtWord(code) {
    var c = String(code || ''), m = /^(row|grp)-(day|dose|none)$/.exec(c);
    return m ? FMT_WORDS[m[1]] + '（' + FMT_WORDS[m[2]] + '）' : (FMT_WORDS[c] || '不明な様式');
  }
  function fixMonthLines(d) {
    if (!d || d.ok !== true || !d.total || typeof d.total !== 'object') return null;
    var n = function (v) { return typeof v === 'number' && isFinite(v) && v >= 0 ? Math.floor(v) : 0; };
    var t = d.total, out = { month: String(d.month || ''), total: [], kinds: [], fmts: [], rules: [] };
    out.total.push('書類 ' + n(t.docs) + ' 件・読めた行 ' + n(t.rows) + ' 行・人が直した行 ' + n(t.fixed) + ' 行・用法を読めなかった行 ' + n(t.unread) + ' 行・日数を読めなかった内服の行 ' + n(t.no_days) + ' 行');
    out.kinds = FIX_KINDS.map(function (k) { return { key: k[0], word: k[1], n: n(t[k[0]]) }; })
      .filter(function (k) { return k.n > 0; })
      .sort(function (a, b) { return b.n - a.n || FIX_KINDS.map(function (x) { return x[0]; }).indexOf(a.key) - FIX_KINDS.map(function (x) { return x[0]; }).indexOf(b.key); })
      .map(function (k, i) { return (i + 1) + '. ' + k.word + ' ' + k.n + ' 行'; });
    (Array.isArray(d.fmts) ? d.fmts : []).forEach(function (g) {
      if (!g || !FMT_RE.test(String(g.fmt))) return;
      var rows = n(g.rows), docs = n(g.docs);
      var ks = FIX_KINDS.map(function (k) { return { word: k[1], n: n(g[k[0]]) }; }).filter(function (k) { return k.n > 0; }).sort(function (a, b) { return b.n - a.n; });
      out.fmts.push(fmtWord(g.fmt) + '：書類 ' + docs + ' 件・直した行 ' + n(g.fixed) + '/' + rows + ' 行' + (ks.length ? '（' + ks.map(function (k) { return k.word + ' ' + k.n; }).join('・') + '）' : '') +
        (n(g.no_days) ? '・日数を読めなかった内服の行 ' + n(g.no_days) : ''));
      if (g.fmt === 'typed' || docs < FIX_RULE.minDocs || !rows) return;
      ks.forEach(function (k) { if (k.n * 100 >= FIX_RULE.share * rows) out.rules.push({ fmt: String(g.fmt), kind: k.word, n: k.n, rows: rows, docs: docs, text: fmtWord(g.fmt) + ' の' + k.word + '（' + k.n + '/' + rows + ' 行）' }); });
    });
    return out;
  }

  /* 一致率の注意（2026-12-06 本人指示・値は仮置き）──
     直近の記録（summarize の戻り値）で、名簿の一致率か行の一致率（人が直さずに使えた行の割合）が目安を「下回った」（未満）時だけ、
     取り込み画面の上に出す注意の文を返す。出さない時は ''。
     行の一致率＝（読めた行 − 人が直した行 − 用法を読めなかった行）÷ 読めた行。外用・頓服で足さなかった行は読めた行のまま数える。
     ★記録が METRIC_ALERT.minN 件に満たない時は出さない（1・2件の外れで出し続けない）。行が0の時は行の一致率を見ない。
     ★文に出すのは件数と％と目安だけ（氏名・薬名は記録に無い）。画面は textContent で入れる */
  var METRIC_ALERT = { minN: 5, match: 90, line: 80 };
  /* 目安との比べは丸める前の整数で行う（a/b < th% ⇔ a×100 < th×b）。出す％は小数1桁へ切り捨て（79.95% を 80% と見せない・反証レビュー 指摘2） */
  function below(a, b, th) { return a * 100 < th * b; }
  function pct(a, b) { return Math.floor(a / b * 1000) / 10; }
  function metricAlert(s) {
    if (!s || typeof s !== 'object' || !(s.n >= METRIC_ALERT.minN)) return '';
    var low = [], num = function (v) { return typeof v === 'number' && isFinite(v) && v >= 0 ? v : 0; };
    var n = num(s.n), match = Math.min(num(s.match), n);
    if (below(match, n, METRIC_ALERT.match)) low.push('名簿の一致 ' + pct(match, n) + '%（目安 ' + METRIC_ALERT.match + '% 以上）');
    var rows = num(s.rows);
    if (rows > 0) {
      /* 直さずに使えた行＝読めた行から、人が直した行と用法を読めなかった行（今の行のままにした行）を除いた行 */
      var good = Math.max(0, rows - num(s.fixed) - num(s.unread));
      if (below(good, rows, METRIC_ALERT.line)) low.push('直さずに使えた行 ' + pct(good, rows) + '%（目安 ' + METRIC_ALERT.line + '% 以上）');
    }
    if (!low.length) return '';
    return '⚠ 直近 ' + s.n + ' 件の読み取りの一致が下がっています：' + low.join('・') +
      '。この先の書類は、振り分けた方と確認表の薬名・量・時点を、いつもより丁寧に確かめてから反映してください。';
  }

  /* ── 12. 反映の見直しの印（2026-11-11 代表者の決定）──
     まとめて反映・完全入れ替えで定期薬を消した・変えた方に、詳細画面の「薬剤情報」の欄で7日間「見直してください」の印を出し、
     7日を過ぎて見直されていない方は赤い「期限切れ」の印にして反映から14日まで残し（2026-11-13 代表者の決定）、
     看護職・薬剤師（管理者が「アプリの使える人」で許した人）が「見直した」を押すと消す。ここは記録の1件から印を出すかを決めるだけ。
     記録の1件 e は入居者マスタGAS の yjLog・yjAudit の行 { at, id, srcKey, docRows, before, after, by, how, reviewedAt, reviewedBy }。
     ★変更記録の書類の行（docRows）は logRows の「扱い｜書類の行｜反映後」の並び。中止の行には消した薬の名前が無いので、
       消えた薬は反映前（before）と反映後（after）の行の差で出す（変える行の元の行も混ざるので、そう書く）
     ★自動の中止の期間（AUTO_STOP_FROM〜TO）: 8205e6d・507916f（同じ取り込み 71dfe76 で公開）から、7ef0a62（e8fc33e で公開）で
       自動の中止をやめるまでは、かかりつけ病院の名前が書類にある方の書類に無い今の薬を既定で「中止」にしていた。
       この間の記録は、自動の中止と人が選んだ中止が同じ語（中止）で、見分けられない。古い画面を開いたままの端末を見込み、
       終わりは 11/10 の終わり（日本時間）にする */
  var REVIEW_DAYS = 7, REVIEW_KEEP_DAYS = 14, DAY_MS = 86400000;
  var AUTO_STOP_FROM = Date.parse('2026-11-10T12:47:00Z'), AUTO_STOP_TO = Date.parse('2026-11-10T15:00:00Z');
  var STOP_ALL = '中止（すべて入れ替え）';
  function atMs(v) { var t = Date.parse(String(v == null ? '' : v)); return isFinite(t) ? t : NaN; }
  /* 日本時間の YYYY-MM-DD HH:mm */
  function jst(ms) {
    if (!isFinite(ms)) return '';
    var d = new Date(ms + 9 * 3600000); function p2(n) { return ('0' + n).slice(-2); }
    return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()) + ' ' + p2(d.getUTCHours()) + ':' + p2(d.getUTCMinutes());
  }
  /* 変更記録の書類の行を数える。truncated は「…（以下 N 行）」で切れていた時（数えた数は少ない側） */
  function logCount(docRows) {
    var c = { change: 0, add: 0, stop: 0, stopAll: 0, edit: 0, truncated: false };
    String(docRows == null ? '' : docRows).split('\n').forEach(function (l) {
      if (/^…（以下 \d+ 行）$/.test(l)) { c.truncated = true; return; }
      if (/…$/.test(l)) c.truncated = true;   // 1行目だけで収まらず切った行（logRows）
      var w = l.split('｜')[0];
      if (w === '変える') c.change++;
      else if (w === '足す') c.add++;
      else if (w === STOP_ALL) c.stopAll++;
      else if (w === '中止') c.stop++;
      else if (w === '直す') c.edit++;
    });
    return c;
  }
  /* 反映前にあって反映後に無い行（同じ行が2つあれば2つ目も数える）。行末の空白は見ない */
  function goneLines(before, after) {
    function lines(x) { return String(x == null ? '' : x).replace(/\r\n?/g, '\n').split('\n').map(function (l) { return l.replace(/\s+$/, ''); }).filter(function (l) { return l.trim() !== ''; }); }
    var left = {}, out = [];
    lines(after).forEach(function (l) { left[l] = (left[l] || 0) + 1; });
    lines(before).forEach(function (l) { if (left[l] > 0) left[l]--; else out.push(l); });
    return out;
  }
  /* 記録の1件の種類。'bulk' まとめて反映で消した・変えた／'all' すべて入れ替え／'auto' 自動の中止の期間の中止／
     'hv' 受診の結果の反映（受診連絡から渡した薬の変更・how が '受診'・2026-12-05 本人指示。どの変更も見直しの対象）／null 印の対象外 */
  function reviewKind(e) {
    if (!e || typeof e !== 'object') return null;
    var c = logCount(e.docRows), t = atMs(e.at);
    if (e.how === '受診') return 'hv';
    if (e.how === 'まとめて反映' && (c.change + c.stop + c.stopAll + c.edit) > 0) return 'bulk';
    if (c.stopAll > 0) return 'all';
    if (c.stop > 0 && t >= AUTO_STOP_FROM && t < AUTO_STOP_TO) return 'auto';
    return null;
  }
  var KIND_LABEL = { bulk: 'まとめて反映', all: 'すべて入れ替え', auto: '完全入れ替え', hv: '受診の結果の反映' };
  function str(v) { return typeof v === 'string' ? v : ''; }
  /* 印（詳細画面の「薬剤情報」の欄）。出さない時は null。nowMs は今（ミリ秒）
     出すのは: 種類がある・反映から14日未満・見直していない（reviewedAt が空）・時刻が読める・先の時刻でない（1分のずれまで）
     反映から7日以上（14日未満）は overdue（期限切れ・2026-11-13 代表者の決定）。until は見直しの期限（7日）、end は印を出す終わり（14日）。
     ★反映記録は GAS が30日で消すので、14日はその内側（消える前に印が終わる） */
  function reviewMark(e, nowMs) {
    var k = reviewKind(e), t = atMs(e && e.at);
    if (!k || !isFinite(t) || !isFinite(nowMs)) return null;
    if (str(e.reviewedAt)) return null;
    if (nowMs - t >= REVIEW_KEEP_DAYS * DAY_MS || t - nowMs > 60000) return null;
    var c = logCount(e.docRows);
    return { kind: k, label: KIND_LABEL[k], at: str(e.at), id: str(e.id), srcKey: str(e.srcKey), by: str(e.by),
      text: KIND_LABEL[k] + '（' + jst(t) + '・確かめた人 ' + (str(e.by) || '不明') + '）',
      until: jst(t + REVIEW_DAYS * DAY_MS), end: jst(t + REVIEW_KEEP_DAYS * DAY_MS), overdue: nowMs - t >= REVIEW_DAYS * DAY_MS, stop: c.stop + c.stopAll, change: c.change + c.edit, truncated: c.truncated,
      gone: goneLines(e.before, e.after) };
  }
  /* 見直し待ちの数（印が出る記録の数・期限切れも含む）と、そのうち期限切れの数。同じ記録（id・srcKey・at）は1つに数える */
  function reviewCounts(rows, nowMs) {
    var seen = {}, n = 0, over = 0;
    (Array.isArray(rows) ? rows : []).forEach(function (e) {
      var m = reviewMark(e, nowMs); if (!m) return;
      var k = m.id + '\n' + m.srcKey + '\n' + m.at; if (seen[k]) return; seen[k] = 1; n++;
      if (m.overdue) over++;
    });
    return { pending: n, overdue: over };
  }
  function reviewPending(rows, nowMs) { return reviewCounts(rows, nowMs).pending; }
  /* メニューの札の控え（index.html の dueText・dueLegal が読む・管理者にだけ出す）。today は YYYY-MM-DD。件数と日付だけ（氏名・番号を持たない）
     v:2（2026-11-13）: review は見直し待ちの数（期限切れも含む）、overdue はそのうち期限切れの数。メニューは v:1（overdue なし）の控えも読む */
  function reviewMenuDue(rows, nowMs, today) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today || ''))) return null;
    var c = reviewCounts(rows, nowMs);
    return { v: 2, at: String(today), admin: true, review: Math.min(c.pending, 9999), overdue: Math.min(c.overdue, 9999) };
  }
  /* 管理者の一覧: 自動の中止の期間の中止と、すべて入れ替えの中止がある記録（新しい順）。
     type は 'auto'（期間の中・自動と手の中止を見分けられない）／'all'（すべて入れ替え） */
  function replaceAudit(rows) {
    var out = [];
    (Array.isArray(rows) ? rows : []).forEach(function (e) {
      if (!e || typeof e !== 'object' || e.how === '受診') return;   /* 受診の結果の反映は入れ替えではない（見直し待ちの表に出す・2026-12-05） */
      var t = atMs(e.at), c = logCount(e.docRows), type = null;
      if (!isFinite(t) || t < AUTO_STOP_FROM) return;
      if (c.stopAll > 0) type = 'all';
      else if (c.stop > 0 && t < AUTO_STOP_TO) type = 'auto';
      if (!type) return;
      out.push({ t: t, type: type, at: jst(t), id: str(e.id), srcDate: str(e.srcDate), by: str(e.by), bulk: e.how === 'まとめて反映',
        stop: c.stop + c.stopAll, change: c.change + c.edit, truncated: c.truncated, gone: goneLines(e.before, e.after),
        reviewedAt: jst(atMs(e.reviewedAt)), reviewedBy: str(e.reviewedAt) ? str(e.reviewedBy) : '' });
    });
    out.sort(function (a, b) { return b.t - a.t; });
    return out;
  }

  /* ── 13. 振り分けの画面で氏名の所を拡大する範囲（本人指示 2026-11-12）──
     doc: parseResult の書類1件。person: {name, kana}（プルダウンで選んでいる方。無ければ null）。
     戻り値 {page（1始まり）, x, y, w, h（拡大して見せる範囲・ページに対する 0〜1）, box（読んだ行の枠・無ければ null）, hit}
       hit: 'name'（その方の氏名の行）・'kana'（カナの行）・'near'（1字違いの行）・'label'（「様」「氏名」などの行）・'top'（見つからない時はページの上の方）
     書類にページが無い時は null。画像の有無は見ない（画面が確かめる） */
  var ZOOM_LABEL = /(様|さま|殿)\s*$|氏名|患者名|お名前|利用者名/;
  function nameZoom(doc, person) {
    var pages = doc && Array.isArray(doc.pages) ? doc.pages : [];
    if (!pages.length) return null;
    var nre = person && nz(person.name).length >= 2 ? nameRe(person.name) : null, kre = person ? kanaRe(person.kana) : null;
    var pn = person ? nz(person.name) : '';
    function find(test) {
      for (var i = 0; i < pages.length; i++) {
        var ls = Array.isArray(pages[i].lines) ? pages[i].lines : [];
        for (var j = 0; j < ls.length; j++) if (ls[j] && ls[j].w > 0 && ls[j].h > 0 && test(ls[j])) return { pi: i, l: ls[j] };
      }
      return null;
    }
    var f = null, hit = 'top', at = null;   /* at: 行の中で見つけた所（字の位置 i・字数 n・行の字数 len） */
    if (nre && (f = find(function (l) { var t = nfkc(l.t), m = nre.exec(t); if (m) at = { i: m.index, n: m[0].length, len: t.length }; return !!m; }))) hit = 'name';
    else if (kre && (f = find(function (l) { var t = hira(l.t), m = kre.exec(t); if (m) at = { i: m.index, n: m[0].length, len: t.length }; return !!m; }))) hit = 'kana';
    else if (pn.length >= 2 && (f = find(function (l) {
      var z = nz(l.t);
      for (var w = pn.length - 1; w <= pn.length + 1; w++) for (var s = 0; w > 0 && s + w <= z.length; s++) if (dist(pn, z.slice(s, s + w), 1) === 1) return true;
      return false;
    }))) hit = 'near';
    else if ((f = find(function (l) { return ZOOM_LABEL.test(nfkc(l.t)); }))) hit = 'label';
    if (!f) return { page: pages[0].no || 1, x: 0, y: 0, w: 1, h: 0.25, box: null, hit: 'top' };
    var b = f.l, cx = b.x + b.w / 2;
    var w = Math.min(0.7, Math.max(0.4, b.w + 0.1)), h = Math.min(0.3, Math.max(0.06, b.h * 4));
    /* 行が横に長く範囲に入りきらない時は、氏名の字の位置（字数の割合で見積もる）を中心にする。
       位置が分からない行（1字違い・見出し）は行の頭から見せる（氏名は行の頭にあることが多い・反証レビューの指摘 2026-11-12） */
    if (b.w + 0.02 > w) {
      if (at && at.len > 0) cx = b.x + b.w * (at.i + at.n / 2) / at.len;
      else cx = b.x - 0.02 + w / 2;
    }
    var x = Math.min(1 - w, Math.max(0, cx - w / 2)), y = Math.min(1 - h, Math.max(0, b.y + b.h / 2 - h / 2));
    return { page: pages[f.pi].no || (f.pi + 1), x: x, y: y, w: w, h: h, box: { x: b.x, y: b.y, w: b.w, h: b.h }, hit: hit };
  }

  var api = { parseResult: parseResult, assign: assign, findDates: findDates, datesIn: datesIn, parseUse: parseUse,
    parseRows: parseRows, typedRows: typedRows, manualOf: manualOf, manualText: manualText, MANUAL_CODES: MANUAL_CODES, looksDrug: looksDrug, stripEnum: stripEnum, snap: snap, lineSpec: lineSpec, shortDays: shortDays, splitMaker: splitMaker, stem: stem, matchCurrent: matchCurrent, sameMeaning: sameMeaning, buildRows: buildRows, judge: judge, buildAfter: buildAfter,
    startDate: startDate, useDate: useDate, bulkCheck: bulkCheck, clinicPlan: clinicPlan, planRows: planRows, replaceAll: replaceAll, parseLabeled: parseLabeled, cleanDrugName: cleanDrugName, canonKey: canonKey, yjIndex: yjIndex, yjOf: yjOf, yjLookup: function (text) { var idx = yjIndex(text); return idx ? function (name) { return yjOf(name, idx); } : null; }, lineName: lineName, drugKey: drugKey,
    fnv8: fnv8, srcKey: srcKey, logRows: logRows, nz: nz, kn: kn, dist: dist,
    correctionKinds: correctionKinds, docFormat: docFormat, fixNoteOf: fixNoteOf, fixMonthLines: fixMonthLines, FIX_RULE: FIX_RULE, metricOf: metricOf, metricsLoad: metricsLoad, metricsSave: metricsSave, summarize: summarize, metricText: metricText, metricAlert: metricAlert, macOf: macOf, macRows: macRows, MAC_STALE_DAYS: MAC_STALE_DAYS,
    METRIC_MAX: METRIC_MAX, METRIC_ALERT: METRIC_ALERT,
    logCount: logCount, goneLines: goneLines, reviewKind: reviewKind, reviewMark: reviewMark, reviewPending: reviewPending, reviewCounts: reviewCounts,
    reviewMenuDue: reviewMenuDue, replaceAudit: replaceAudit, jst: jst, REVIEW_DAYS: REVIEW_DAYS, REVIEW_KEEP_DAYS: REVIEW_KEEP_DAYS, AUTO_STOP_FROM: AUTO_STOP_FROM, AUTO_STOP_TO: AUTO_STOP_TO, nameZoom: nameZoom };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.YakujoCalc = api;
})(typeof window !== 'undefined' ? window : this);
