/* hv-med-calc.js — 受診の結果の薬の変更を、入居者マスタの定期薬へ「反映の候補」として渡す流れの純関数（2026-12-05 本人指示）
 *
 * 受診連絡（hospital-visit.html）が渡す形を作り、入居者マスタ（resident-master.html の rm-hvmed.js）が直し案と記録の行を作る。
 * 通信・端末への保存・画面の部品には触らない（localStorage も読まない・書かない）。試験は check/unit/hv_med_calc_test.js。
 *
 * 約束:
 *   1. 渡すのは診察内容の【…受診前】【…受診後】の2つの塊（1行1剤の文）だけ。2つが同じ・どちらかが空なら渡さない
 *   2. 直し案は「今の定期薬」から作る。受診後に無くなった行（中止）・形の変わった行（量・用法の変更）は、今の定期薬に
 *      同じ文の行（前後の空白・全角半角の違いは見ない）がある時だけ直し案に入れる。無い時は直し案を変えずに ⚠ を付けて人に回す（推測しない）
 *   3. 受診後に増えた行は末尾に足す。今の定期薬に同じ文の行が既にある時は足さない（二重にしない）。同じ薬の名前の行がある時は ⚠
 *   4. 自動では書かない。直し案は人が直せ、反映は人が押す。記録の行（docRows）は、送る時の「今の定期薬」と「直し案」の違いから作る
 *      （人が直した所も含めて、実際に定期薬へ効く違いだけを書く。扱いの語は 変える・足す・中止＝反映記録の数え方 yakujo-calc.js の logCount と同じ）
 *   5. 印（srcKey）は受診と渡した内容ごとに1つ（'S|利用者No|受診日|受診の番号と渡した内容の指紋8桁'）。同じ内容を二重に反映しない
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-05';
  var LOG_MAX = 8000;

  function str(v) { return v == null ? '' : String(v); }
  function nfkc(s) { var t = str(s); try { return t.normalize('NFKC'); } catch (e) { return t; } }
  /* 1行1剤の文を行にする（前後の空白を落とし、空行を除く） */
  function lines(text) {
    return str(text).replace(/\r\n?/g, '\n').split('\n').map(function (l) { return l.replace(/^[\s　]+|[\s　]+$/g, ''); })
      .filter(function (l) { return l !== ''; });
  }
  /* 同じ文か（全角半角・空白の数の違いは見ない） */
  function cmp(s) { return nfkc(s).replace(/\s+/g, ' ').trim(); }
  /* 薬の名前の目安（行の最初の語から量・剤形の手前まで）。取れなければ '' */
  function stem(s) {
    var t = nfkc(s).replace(/^【[^】]*】/, '').trim().split(/\s/)[0] || '';
    var m = t.match(/^(.+?)(?:OD)?(?:錠|カプセル|散|顆粒|細粒|末|液|シロップ|ゼリー|DS|テープ|貼付|軟膏|クリーム|点眼)/);
    var n = (m ? m[1] : t).replace(/[0-9.]+(?:mg|μg|µg|mL|ml|g|%)?$/i, '');
    return n.length >= 2 ? n : '';
  }

  /* 診察内容から【…受診前】【…受診後】の塊を取り出す（2026-12-05・反証レビュー4回で直した）。
     見出しは行の頭の【…】のうち、名前に「受診」を含むか、名前全体が欄の名前（所見・検査・指示・処置・次回 など SEC）のものだけ。
     【臨時】【頓用】【劇】【般】【処置薬】など、ほかの【…】で始まる行は見出しにせず、剤形の語（錠・mg・包・貼 など FORM）がある時だけ薬の行として読む。
     剤形の語の無い【…】の行（【今後】様子観察・【処方】28日分・【内服】だけの行）は読み飛ばす（塊を切らない・薬にもしない）。
     見出しと同じ行の文も、剤形の語がある時だけ塊に入れる（「Do 28日分」「（下記のとおり）」は入れない）。
     渡す塊は見出しの次の行から、次の見出しか最初の空行まで（空行の後の所見・説明を薬として渡さない＝増やす側に倒さない）。
     空行の後に書いた薬は渡らないが、読み取りで外れた行は handoff が欄の全体と照らし、同じ文が残っていれば中止・追加にしない。
     渡す行は受診連絡の画面に並べ、人が確かめる */
  var HEAD = /^[ \t　]*【([^】\n]*)】(.*)$/;
  var SEC = /^[\s　]*(?:[0-9０-９／\/月日\s　]*)?(?:所見|検査|検査結果|指示|医師の指示|処置|診断|経過|次回|次回受診|予約|備考|その他|方針|今後の方針|説明|結果|主訴|病名|状態|様子|メモ|コメント|連絡|申し?送り|バイタル)[\s　]*$/;
  var FORM = /錠|カプセル|包|散|顆粒|シロップ|ドライシロップ|内用液|液|貼|テープ|パップ|軟膏|クリーム|ゲル|ローション|吸入|点眼|点鼻|坐|注|[mｍ][gｇ]|㎎|μg|[mｍ][lLｌＬ]|単位/;
  function isSec(name) { return /受診/.test(name) || SEC.test(name); }
  function head(line) { var m = HEAD.exec(line); return m && isSec(m[1]) ? m : null; }
  /* 欄でない【…】で始まる行のうち、剤形の語が無いもの（説明・印だけ）は読み飛ばす */
  function label(line) { var m = HEAD.exec(line); return !!m && !isSec(m[1]) && !FORM.test(m[2]); }
  function section(text, re) {
    var ls = str(text).replace(/\r\n?/g, '\n').split('\n'), i = 0, out = [], m = null;
    for (; i < ls.length; i++) { m = head(ls[i]); if (m && re.test(m[1])) break; }
    if (i >= ls.length) return null;
    var rest = m[2].replace(/^[\s　]+|[\s　]+$/g, '');
    if (rest && FORM.test(rest) && !/^[（(]/.test(rest)) out.push(rest);
    for (i++; i < ls.length && !head(ls[i]); i++) if (!label(ls[i])) out.push(ls[i]);
    return out;
  }
  function cut(raw) {
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var l = raw[i].replace(/^[\s　]+|[\s　]+$/g, '');
      if (l === '') { if (out.length) break; continue; }
      out.push(l);
    }
    return out.join('\n');
  }
  function blocks(text) {
    var b = section(text, /受診前/), a = section(text, /受診後/);
    return { before: b ? cut(b) : '', after: a ? cut(a) : '', hasBefore: !!b, hasAfter: !!a,
             rawBefore: b ? b.join('\n') : '', rawAfter: a ? a.join('\n') : '' };
  }
  /* 「（定期薬の記載なし）」の行は薬ではない */
  function medOnly(text) { return lines(text).filter(function (l) { return !/^（定期薬の記載なし）$/.test(l); }); }

  /* 受診連絡の画面が渡す形。{ok:true, before, after, added, removed} か {ok:false, why}（why は職員向けの文）
     読み取りで外した行のために、無くなった行が受診後の欄のどこかに同じ文で残っていれば「中止」にしない（受診後へ戻す）。
     増えた行が受診前の欄のどこかに同じ文で残っていれば「追加」にしない（受診前へ戻す）＝取り違えは消す側に倒さない */
  function handoff(resultBody) {
    var b = blocks(resultBody);
    if (!b.hasBefore || !b.hasAfter)
      return { ok: false, why: '診察内容に【受診前】と【受診後】の薬の欄がありません。「今の定期薬で書き始める」で欄を入れてから、受診後の薬を直してください。' };
    var bl = medOnly(b.before), al = medOnly(b.after);
    if (!bl.length && !al.length) return { ok: false, why: '受診前・受診後の薬が書かれていません。' };
    var rawA = {}, rawB = {};
    lines(b.rawAfter).forEach(function (l) { rawA[cmp(l)] = 1; });
    lines(b.rawBefore).forEach(function (l) { rawB[cmp(l)] = 1; });
    var d = diff(bl, al);
    d.removed.forEach(function (l) { if (rawA[cmp(l)]) al.push(l); });
    d.added.forEach(function (l) { if (rawB[cmp(l)]) bl.push(l); });
    d = diff(bl, al);
    /* 受診後に薬が1行も無いのに受診前にある時は、全部の中止として渡さない（読めない書き方の時に飲んでいる薬を消さない・反証レビュー3回目）。
       全部やめる時は「（定期薬の記載なし）」と書いてもらう */
    if (!al.length && bl.length && !/（定期薬の記載なし）/.test(b.after))
      return { ok: false, why: '受診後の欄に薬の行がありません（「Do」「下記のとおり」などの書き方は読めません）。受診後の薬を1行ずつ書いてください。全部やめる時は「（定期薬の記載なし）」と1行書いてください。' };
    /* 受診前の薬が全部「中止」になり、足す行にも剤形の語（錠・mg など）が1つも無い時は渡さない（「前回と同じ 14日分」のような1行だけの受診後で、飲んでいる薬を全部消さない・反証レビュー4回目） */
    if (bl.length && d.removed.length === bl.length && !/（定期薬の記載なし）/.test(b.after) && !d.added.some(function (x) { return FORM.test(x); }))
      return { ok: false, why: '受診前の薬がすべて中止になる書き方です（受診後の欄が「前回と同じ」などで、薬の名前が読めません）。受診後の薬を1行ずつ書いてください。全部やめる時は「（定期薬の記載なし）」と1行書いてください。' };
    if (!d.added.length && !d.removed.length) return { ok: false, why: '受診前と受診後の薬が同じです（渡す変更がありません）。' };
    var before = bl.join('\n') || '（定期薬の記載なし）', after = al.join('\n') || '（定期薬の記載なし）';
    if (before.length > 5000 || after.length > 5000) return { ok: false, why: '薬の欄が長すぎます（5000字まで）。' };
    return { ok: true, before: before, after: after, added: d.added, removed: d.removed };
  }

  /* 2つの行の並びの違い（同じ文が2つあれば2つ目も数える） */
  function diff(a, b) {
    var left = {}, removed = [], added = [];
    b.forEach(function (l) { var k = cmp(l); left[k] = (left[k] || 0) + 1; });
    a.forEach(function (l) { var k = cmp(l); if (left[k] > 0) left[k]--; else removed.push(l); });
    var used = {};
    a.forEach(function (l) { var k = cmp(l); used[k] = (used[k] || 0) + 1; });
    b.forEach(function (l) { var k = cmp(l); if (used[k] > 0) used[k]--; else added.push(l); });
    return { added: added, removed: removed };
  }
  /* 中止の行と足す行を、同じ薬の名前で1対1に組む（量・用法の変更）。組めない行はそのまま */
  function pair(removed, added) {
    var rows = [], taken = {};
    removed.forEach(function (r) {
      var s = stem(r), j = -1;
      if (s) for (var i = 0; i < added.length; i++) if (!taken[i] && stem(added[i]) === s) { j = i; break; }
      if (j >= 0) { taken[j] = 1; rows.push({ kind: 'change', from: r, to: added[j] }); }
      else rows.push({ kind: 'stop', from: r, to: '' });
    });
    added.forEach(function (a, i) { if (!taken[i]) rows.push({ kind: 'add', from: '', to: a }); });
    return rows;
  }

  /* 直し案を作る。current は今の定期薬（文）、before・after は渡された受診前・受診後の塊。
     返す形 {rows:[{kind, from, to, state, note}], after, warn:[文], changed:真偽}
       state: 'ok'（直し案に入れた）／'missing'（今の定期薬に同じ文の行が無い＝入れていない）／'already'（もう同じ行がある＝足さない）
     warn: 人に確かめてほしいこと（受診前の薬と今の定期薬が違う・同じ名前の薬が2行になる など） */
  function plan(current, before, after) {
    var cur = lines(current), bl = medOnly(before), al = medOnly(after);
    var d = diff(bl, al), rows = pair(d.removed, d.added), out = cur.slice(), warn = [];
    function findIdx(line) { var k = cmp(line); for (var i = 0; i < out.length; i++) if (cmp(out[i]) === k) return i; return -1; }
    rows.forEach(function (r) {
      if (r.kind === 'change' || r.kind === 'stop') {
        var i = findIdx(r.from);
        if (i < 0) { r.state = 'missing'; r.note = '今の定期薬に「' + r.from + '」の行がありません。直し案には入れていません（下の欄で直してください）'; return; }
        if (r.kind === 'change') {
          if (findIdx(r.to) >= 0) { out.splice(i, 1); r.state = 'ok'; r.note = '変えた後の行は今の定期薬に既にあるので、前の行だけを消しました'; return; }
          out[i] = r.to;
        } else out.splice(i, 1);
        r.state = 'ok'; r.note = '';
        return;
      }
      if (findIdx(r.to) >= 0) { r.state = 'already'; r.note = '今の定期薬に同じ行があるので足しません'; return; }
      var s = stem(r.to), same = s ? out.filter(function (l) { return stem(l) === s; }) : [];
      out.push(r.to); r.state = 'ok';
      r.note = same.length ? '同じ名前の薬の行が今の定期薬にあります（' + same.join('、') + '）。2行になってよいか確かめてください' : '';
    });
    var bSet = bl.map(cmp).sort().join('\n'), cSet = cur.map(cmp).sort().join('\n');
    if (!bl.length && cur.length) warn.push('受診前の薬が「記載なし」ですが、今の定期薬には薬があります。今の定期薬を見ながら直し案を確かめてください。');
    if (bl.length && bSet !== cSet) warn.push('受診前の薬（受診連絡に書いたもの）と、今の定期薬が同じではありません。受診の後にほかで変わった可能性があります。今の定期薬を見ながら直し案を確かめてください。');
    if (rows.some(function (r) { return r.state === 'missing'; })) warn.push('今の定期薬に見つからない行があります（⚠ の行）。直し案に入れていないので、必要なら下の欄で直してください。');
    if (rows.some(function (r) { return r.state === 'ok' && r.note && r.kind === 'add'; })) warn.push('同じ名前の薬が2行になる所があります（⚠ の行）。量・時点が重ならないか確かめてください。');
    var txt = out.join('\n');
    return { rows: rows, after: txt, warn: warn, changed: out.map(cmp).join('\n') !== cur.map(cmp).join('\n') };
  }

  /* 反映記録の「行と扱い」。送る時の今の定期薬（current）と直し案（after）の違いだけを書く（人が直した所も含む）。
     1行1件「扱い｜受診の結果の行｜反映する行」。扱いの語は 変える・足す・中止（yakujo-calc.js の logCount が数える語） */
  function docRows(current, after) {
    var d = diff(lines(current), lines(after)), rows = pair(d.removed, d.added);
    var one = function (s) { return str(s).replace(/[\r\n|｜]+/g, ' ').trim(); };
    var out = rows.map(function (r) {
      if (r.kind === 'change') return '変える｜' + one(r.from) + '｜' + one(r.to);
      if (r.kind === 'stop') return '中止｜' + one(r.from) + '｜（中止）';
      return '足す｜（受診の結果）｜' + one(r.to);
    });
    var all = out.join('\n');
    if (all.length <= LOG_MAX) return all;
    var keep = [], len = 0;
    for (var i = 0; i < out.length; i++) {
      var tail = '\n…（以下 ' + (out.length - i) + ' 行）';
      if (len + out[i].length + 1 + tail.length > LOG_MAX) { keep.push('…（以下 ' + (out.length - i) + ' 行）'); break; }
      keep.push(out[i]); len += out[i].length + 1;
    }
    return keep.join('\n');
  }

  function fnv8(s) {
    var t = str(s), h = 0x811c9dc5;
    for (var i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function isIso(d) { return /^\d{4}-\d{2}-\d{2}$/.test(str(d)); }
  /* 日本時間の日付 */
  function jstDate(iso) {
    var t = Date.parse(str(iso)); if (!isFinite(t)) return '';
    var d = new Date(t + 9 * 3600000);
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
  }
  /* 反映の日付（受診日。無ければ渡した日）と印。番号の形が違えば null（送らない） */
  function srcOf(row) {
    var id = str(row && row.resident_id), vid = str(row && row.visit_id);
    if (!/^[0-9A-Za-z_-]{1,40}$/.test(id) || !vid) return null;
    var date = isIso(row.visit_date) ? str(row.visit_date) : jstDate(row.handed_at);
    if (!isIso(date)) return null;
    /* 印は受診と渡した内容ごとに1つ（渡し直した新しい内容を、前の内容の反映済みと取り違えない・反証レビュー 2026-12-05） */
    return { id: id, date: date, key: 'S|' + id + '|' + date + '|' + fnv8('hv:' + vid.toLowerCase() + '|' + str(row.med_before) + '|' + str(row.med_after)) };
  }
  /* 記録の本文（判断の記録 med_cand の本文。氏名・薬は入れない） */
  function srcText(row) {
    var s = srcOf(row);
    return '受診の結果・受診日 ' + (s ? s.date : '') + (str(row && row.hospital_name) ? '・' + str(row.hospital_name).slice(0, 80) : '') + '・受診連絡から渡した薬の変更';
  }

  var api = { VERSION: VERSION, lines: lines, stem: stem, blocks: blocks, handoff: handoff, diff: diff, plan: plan, docRows: docRows,
              srcOf: srcOf, srcText: srcText, fnv8: fnv8, jstDate: jstDate };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HvMedCalc = api;
})(typeof window !== 'undefined' ? window : this);
