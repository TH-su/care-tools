/*
 * so-accept-calc.js — 全支援 週間俯瞰の「受入れ相談がしやすい時間帯」の案内の数え方（純関数・2026-12-17 本人指示・帯の区切りと言葉は仮置き）
 * ════════════════════════════════════════════════════════════════
 * ★「空き」は盤面と同じ空き帯の判定（support-overview.html の computeGaps・GAP_RATIO・GAP_MIN）が出すもの＝支援が薄い時間帯。
 *   判定そのものはここに写さず、画面の computeGaps を opts.gaps で受け取って使う（二重に持たない）。
 *   定員・職員の数から受け入れられるかは判断しない（データが無い）。
 * ★数えるのは施設の分（外部の支援を除く）だけ。事業所ごと（施設＝施設と夜勤の列・訪問）・曜日ごと・時間帯ごと
 *   （朝 6-9／日中 9-17／夕 17-21／夜 21-6）に「W週のうち何週空いていたか」を数える。
 *   データの無い曜日（その週のその曜日に日ごとの盤面が無い）は空きに数えない（盤面の computeGaps と同じ）。
 * ★時間帯は、その事業所の時刻の範囲の中だけで見る。範囲に1時間も入らない帯は「—」（時間外）。
 *   範囲は「週ごとのいちばん早い始まり・いちばん遅い終わり」の真ん中の値（1時間に丸める）で決める。1つの週に1枠だけ早い・遅い枠があっても
 *   範囲が広がって帯がまるごと「—」から印に変わらないようにするため（反証レビュー 2026-12-17）。範囲を決める週は opts.domFrom・opts.domW で渡せ、
 *   札の比べでは今の4週と前の4週に同じ範囲を使う。
 *   1つの週・曜日・帯で、空きの時間が「その帯のうち範囲に入る時間の半分」以上（短くても GAP_MIN 分以上）あれば、その週は「空いていた」とする
 *   （8時間の日中に1時間の空きがあるだけで空いていたとしないため・仮置き）。
 * ★氏名は受け取らない（slim で事業所・曜日・週・時刻だけにしてから数える）。利用者の数も出さない。
 * ★メニューの札: 同じ集計の中で、今の4週（週 0〜3）と1つ前の4週（週 1〜4）の印（◎と○）の数を曜日ごとに比べ、
 *   増えた曜日の数だけを menuDue で {"v":1,"at":"YYYY-MM-DD","soacc":true,"n":n} にする（数と数えた日だけ）。
 * 例外を外に出さない（読めない時は null）。
 */
(function (root) {
  'use strict';

  var BANDS = [
    { id: 'am', label: '朝', range: '6〜9時' },
    { id: 'day', label: '日中', range: '9〜17時' },
    { id: 'eve', label: '夕', range: '17〜21時' },
    { id: 'night', label: '夜', range: '21〜6時' }
  ];
  /* 分（0 = その日の0時）がどの帯か。24時を過ぎた分（夜勤の枠の続き）は夜 */
  function bandOf(m) {
    if (m >= 1260 || m < 360) return 'night';
    if (m < 540) return 'am';
    if (m < 1020) return 'day';
    return 'eve';
  }
  var ZONES = ['facility', 'visit'];
  function zoneOf(z) { return (z === 'facility' || z === 'night') ? 'facility' : 'visit'; }

  /* 集計（ingestDay が作った agg の値）から、施設の分（外部でない）の枠を、事業所・曜日・週・時刻だけにする（氏名は落とす） */
  function slim(aggValues) {
    var out = [];
    try {
      var list = Array.isArray(aggValues) ? aggValues : Array.from(aggValues || []);
      for (var i = 0; i < list.length; i++) {
        var b = list[i];
        if (!b || b.ext) continue;
        var dow = b.dow;
        if (!(dow >= 0 && dow <= 6 && Math.floor(dow) === dow)) continue;
        var occ = Array.isArray(b.occ) ? b.occ : [];
        for (var j = 0; j < occ.length; j++) {
          var o = occ[j];
          if (!o || typeof o.s !== 'number' || typeof o.e !== 'number' || !isFinite(o.s) || !isFinite(o.e) || !(typeof o.w === 'number')) continue;
          out.push({ zone: zoneOf(b.zone), dow: dow, wi: o.w, s: o.s, e: (o.e > o.s ? o.e : o.s + 20) });
        }
      }
    } catch (e) { return []; }
    return out;
  }

  function hasWeek(observed, d, wi) {
    var o = observed && observed[d];
    if (!o) return false;
    if (typeof o.has === 'function') return o.has(wi);
    return Array.isArray(o) && o.indexOf(wi) >= 0;
  }
  function markOf(n) { return n >= 3 ? '◎' : n === 2 ? '○' : ''; }

  /* 数える。cards は slim の答え・observed は曜日ごとの「データのあった週」（Set か配列）。
     opts: { from: 始めの週（0 が今週）, W: 週の数, gaps: 画面の computeGaps, slot: 30, gapMin: 60, zones: 数える事業所の並び,
             domFrom・domW: 時刻の範囲を決める週（既定は from・W）, skip(曜日, 週): true の日は数えない（今週のまだ来ていない日など） }
     答え: { W, from, zones: [{ zone, dom:{lo,hi}, cells: [曜日][帯] = { n: 空いていた週, obs: データのあった週, out: 時間外, mark } }] } か null */
  function count(cards, observed, opts) {
    try {
      var o = opts || {};
      var from = o.from | 0, W = o.W | 0, slot = o.slot | 0, gapMin = o.gapMin | 0;
      if (W < 1 || slot < 1 || gapMin < 1 || typeof o.gaps !== 'function' || !Array.isArray(cards)) return null;
      var zones = Array.isArray(o.zones) ? o.zones.filter(function (z) { return ZONES.indexOf(z) >= 0; }) : ZONES.slice();
      var domFrom = (o.domFrom == null) ? from : (o.domFrom | 0), domW = (o.domW == null) ? W : (o.domW | 0);
      if (domW < 1) return null;
      var skip = (typeof o.skip === 'function') ? o.skip : null;
      var res = { W: W, from: from, zones: [] };
      for (var zi = 0; zi < zones.length; zi++) {
        var z = zones[zi];
        var mine = cards.filter(function (c) { return c && c.zone === z && c.wi >= from && c.wi < from + W; });
        if (!mine.length) continue;   // W週に1枠も無い事業所は表を出さない（出すと全部が空きに見える）
        var domCards = cards.filter(function (c) { return c && c.zone === z && c.wi >= domFrom && c.wi < domFrom + domW; });
        if (!domCards.length) domCards = mine;
        /* 週ごとのいちばん早い始まり・いちばん遅い終わりの真ん中の値（外れた1枠で範囲を広げない） */
        var wk = {};
        domCards.forEach(function (c) {
          var r = wk[c.wi] || (wk[c.wi] = { lo: Infinity, hi: -Infinity });
          if (c.s < r.lo) r.lo = c.s; if (c.e > r.hi) r.hi = c.e;
        });
        var los = [], his = [];
        Object.keys(wk).forEach(function (k) { los.push(wk[k].lo); his.push(wk[k].hi); });
        los.sort(function (a, b) { return a - b; }); his.sort(function (a, b) { return a - b; });
        var lo = los[Math.floor((los.length - 1) / 2)], hi = his[Math.ceil((his.length - 1) / 2)];
        lo = Math.floor(lo / 60) * 60; hi = Math.ceil(hi / 60) * 60;
        if (hi - lo < 60) hi = lo + 60;
        var dom = { lo: lo, hi: hi };
        /* 帯ごとの時間外（範囲の中に入る分が gapMin に足りない帯） */
        var inDom = {};
        BANDS.forEach(function (b) { inDom[b.id] = 0; });
        for (var m = lo; m < hi; m += slot) inDom[bandOf(m)] += slot;
        var cells = [];
        for (var d = 0; d < 7; d++) {
          var row = [];
          BANDS.forEach(function (b) { row.push({ n: 0, obs: 0, out: inDom[b.id] < gapMin, mark: '' }); });
          cells.push(row);
        }
        for (var wi = from; wi < from + W; wi++) {
          var cov = [{}, {}, {}, {}, {}, {}, {}], obs = [];
          for (var dd = 0; dd < 7; dd++) obs.push(hasWeek(observed, dd, wi) && !(skip && skip(dd, wi)) ? new Set([0]) : new Set());
          mine.forEach(function (c) {
            if (c.wi !== wi) return;
            for (var bb = Math.floor(c.s / slot); bb < Math.ceil(c.e / slot); bb++) cov[c.dow][bb * slot] = new Set([0]);
          });
          var g = o.gaps(cov, obs, dom);
          for (var d2 = 0; d2 < 7; d2++) {
            if (!obs[d2].size) continue;   // データの無い曜日は空きに数えない
            var gapIn = {};
            BANDS.forEach(function (b) { gapIn[b.id] = 0; });
            var list = (g && g[d2]) || [];
            for (var k = 0; k < list.length; k++) {
              for (var mm = list[k].s; mm < list[k].e; mm += slot) gapIn[bandOf(mm)] += slot;
            }
            for (var bi = 0; bi < BANDS.length; bi++) {
              var cell = cells[d2][bi];
              if (cell.out) continue;
              cell.obs++;
              if (gapIn[BANDS[bi].id] >= Math.max(gapMin, inDom[BANDS[bi].id] / 2)) cell.n++;
            }
          }
        }
        cells.forEach(function (r) { r.forEach(function (c) { c.mark = c.out ? '' : markOf(c.n); }); });
        res.zones.push({ zone: z, dom: dom, cells: cells });
      }
      return res;
    } catch (e) { return null; }
  }

  /* 曜日ごとの印（◎と○）の数 */
  function marksByDow(res) {
    var out = [0, 0, 0, 0, 0, 0, 0];
    if (!res || !Array.isArray(res.zones)) return out;
    res.zones.forEach(function (z) {
      for (var d = 0; d < 7; d++) (z.cells[d] || []).forEach(function (c) { if (c && c.mark) out[d]++; });
    });
    return out;
  }
  /* 前の4週より印が増えた曜日の数。比べるのは両方に表のある事業所だけ（片方にしか無い事業所で数を水増ししない） */
  function grewDows(cur, prev) {
    if (!cur || !prev || !Array.isArray(cur.zones) || !Array.isArray(prev.zones)) return 0;
    var pz = {}, cz = {};
    prev.zones.forEach(function (z) { pz[z.zone] = true; });
    cur.zones.forEach(function (z) { cz[z.zone] = true; });
    var both = function (r, other) { return { zones: r.zones.filter(function (z) { return other[z.zone]; }) }; };
    var a = marksByDow(both(cur, pz)), b = marksByDow(both(prev, cz)), n = 0;
    for (var d = 0; d < 7; d++) if (a[d] > b[d]) n++;
    return n;
  }
  /* メニューの札の鍵（so_menu_due）に書く中身。数と数えた日だけ。形が違う時は null（書かない） */
  function menuDue(n, today) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(today || ''))) return null;
    if (!(typeof n === 'number' && n >= 0 && n <= 7 && Math.floor(n) === n)) return null;
    return JSON.stringify({ v: 1, at: String(today), soacc: true, n: n });
  }

  /* ── この端末で受入れ案内を刷った回数（2026-12-17 本人指示・仮置き）──
     鍵 so_accept_printed に {"v":1,"d":{"YYYY-MM-DD":回数}} だけを置く（氏名・事業所・時刻は持たない）。
     数えるのは印刷の窓を出した回数（実際に紙に出たかは端末から分からない）。200日より前の日は書く時に落とす。
     書くのは全支援 週間俯瞰（printedBump）、読むのは入居申込・調整（printedSum）。読めない・崩れた控えは空として扱う。 */
  var PRINTED_KEY = 'so_accept_printed';
  var PRINTED_KEEP_DAYS = 200;
  function isYmd(s) { return typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s + 'T00:00:00Z')) && new Date(s + 'T00:00:00Z').toISOString().slice(0, 10) === s; }
  function printedRead(raw) {
    var out = {};
    try {
      var o = typeof raw === 'string' && raw ? JSON.parse(raw) : null;
      if (!o || typeof o !== 'object' || o.v !== 1 || !o.d || typeof o.d !== 'object' || Array.isArray(o.d)) return out;
      Object.keys(o.d).forEach(function (k) {
        var n = o.d[k];
        if (isYmd(k) && typeof n === 'number' && n > 0 && n <= 9999 && Math.floor(n) === n) out[k] = n;
      });
    } catch (e) { return {}; }
    return out;
  }
  /* 今日の回数を1つ足した新しい中身（文字列）。today の形が違う時は null（書かない） */
  function printedBump(raw, today) {
    if (!isYmd(today)) return null;
    var d = printedRead(raw), lim = new Date(Date.parse(today + 'T00:00:00Z') - PRINTED_KEEP_DAYS * 86400000).toISOString().slice(0, 10), keep = {};
    Object.keys(d).sort().forEach(function (k) { if (k >= lim && k <= today) keep[k] = d[k]; });
    keep[today] = Math.min(9999, (keep[today] || 0) + 1);
    return JSON.stringify({ v: 1, d: keep });
  }
  /* from〜to（両端を含む・YYYY-MM-DD）の回数の合計。形が違う時は 0 */
  function printedSum(raw, from, to) {
    if (!isYmd(from) || !isYmd(to) || from > to) return 0;
    var d = printedRead(raw), n = 0;
    Object.keys(d).forEach(function (k) { if (k >= from && k <= to) n += d[k]; });
    return n;
  }

  root.SOAccept = { BANDS: BANDS, bandOf: bandOf, slim: slim, count: count, marksByDow: marksByDow, grewDows: grewDows, menuDue: menuDue, MENU_DUE_KEY: 'so_menu_due',
    PRINTED_KEY: PRINTED_KEY, printedRead: printedRead, printedBump: printedBump, printedSum: printedSum };
})(typeof window !== 'undefined' ? window : this);
