/* visit-recon-calc.js — 全支援 週間俯瞰の「実績と照合」の純関数（2026-12-26 新設・本人の決定「入力はすぐろくのまま、突き合わせだけ作る」）
 *
 * ワイズマンの実績の一覧（1日分・エクセル出力か、コピーして貼った表）と、ワークスケジュールの日ごとの盤面（wsday_…）を突き合わせ、違う訪問だけを返す。
 *
 * 約束:
 *   1. 画面・通信・時計・端末の控えに触れない。引数を書き換えない。どちらのデータも直さない（違いを返すだけ）
 *   2. 表の列は見出しの文字で探す（利用者・開始・終了・サービスコード・訪問職員・止）。列の並びには頼らない
 *   3. 氏名は、空白・「様」・全角と半角・よくある異体字（髙と高 など）の違いだけを同じとみなす。似ている名前を推測で結ばない
 *   4. 区分は身体・生活の数字だけを比べる（時間帯の割増・Ⅱ などの付く字は見ない）。読めない区分（総合事業・自費など）は比べず、数だけ返す
 *   5. 組にするのは同じ方の訪問どうしだけ。始まりが NEAR 分より離れたものは別の訪問とみなす（仮置き）
 *   6. 時刻の変更は、ワイズマンでは元の行を「止」にして新しい行を足す。先に「止」でない行と組にし、残った予定だけを「止」の行と組にする
 *   7. 在宅（週間計画で「外部」の印）の方だけ、外へ行く職員の打刻・変更・中止（care-backend 統合 0301）を並べる（withPunch・2027-01-02 本人の決定 案 (a)）。
 *      打刻が無いだけの訪問は、押し忘れか中止か分からないので、ほかの違いと分けて soft で返す。担当の職員がいない日は「対象外」で、違いに数えない
 */
(function (root) {
  'use strict';

  var TIGHT = 15;                       // 打刻を訪問に結ぶ時の、始まりの時刻の差の上限（仮置き）。隣の訪問に付けないため NEAR より狭くする
  var NEAR = 120;                       // 始まりがこの分数より離れたら別の訪問（仮置き）
  var MAX_ROWS = 3000, MAX_FILE = 8 * 1024 * 1024, MAX_OPEN = 40 * 1024 * 1024;
  var VAR = { '髙': '高', '﨑': '崎', '濵': '浜', '濱': '浜', '邊': '辺', '邉': '辺', '齋': '斎', '齊': '斉', '德': '徳', '瀨': '瀬', '澤': '沢', '廣': '広', '櫻': '桜', '國': '国', '嶋': '島', '𠮷': '吉' };

  function str(v) { return v == null ? '' : String(v); }
  function nfkc(v) { var s = str(v); try { return s.normalize('NFKC'); } catch (e) { return s; } }
  function normName(v) {
    var s = nfkc(v).replace(/\s+/g, '').replace(/(様|さん)$/, '');
    return Array.from(s).map(function (c) { return VAR[c] || c; }).join('');
  }
  /* 職員は、盤面に姓だけで入っていることがあるので、片方がもう片方の頭と同じなら同じ人とみなす */
  function sameStaff(a, b) { a = normName(a); b = normName(b); return !!a && !!b && (a === b || a.indexOf(b) === 0 || b.indexOf(a) === 0); }

  /* 区分を「身2生1」の形にする。読めなければ空 */
  function svcKey(v) {
    var s = nfkc(v).replace(/\s+/g, '').replace(/身体/g, '身').replace(/生活/g, '生');
    var m = /^(身(\d+))?(生(\d))?/.exec(s);
    return m && m[0] ? m[0] : '';
  }
  function toMin(v) {
    if (typeof v === 'number' && isFinite(v)) return v >= 0 && v <= 1 ? Math.round(v * 1440) : null;   // エクセルの時刻（1日＝1）
    var s = nfkc(v).trim();
    if (/^0?\.\d+$/.test(s)) return Math.round(+s * 1440);
    var m = /^(\d{1,2})\s*[:時]\s*(\d{1,2})(?::\d{1,2}|分)?$/.exec(s);
    if (!m || +m[1] > 30 || +m[2] > 59) return null;
    return +m[1] * 60 + +m[2];
  }
  function hm(m) { return Math.floor(m / 60) + ':' + ('0' + m % 60).slice(-2); }

  /* 表（行の配列）から実績の行を取り出す。見出しの行が無ければ { ok:false } */
  function readTable(rows) {
    var h = -1, c = null, i, k;
    for (i = 0; i < rows.length && i < 40 && h < 0; i++) {
      var x = {};
      for (k = 0; k < (rows[i] || []).length; k++) {
        var t = nfkc(rows[i][k]).replace(/\s+/g, '');
        if (/^利用者(氏?名)?$/.test(t) && x.name === undefined) x.name = k;
        else if (/^開始(時刻|時間)?$/.test(t) && x.s === undefined) x.s = k;
        else if (/^終了(時刻|時間)?$/.test(t) && x.e === undefined) x.e = k;
        else if (/^サービス(コード|内容|名)?$/.test(t) && x.svc === undefined) x.svc = k;
        else if (/^(訪問|担当)?職員(氏?名)?$/.test(t) && x.staff === undefined) x.staff = k;
        else if (/^(止|中止|キャンセル)$/.test(t) && x.stop === undefined) x.stop = k;
      }
      if (x.name !== undefined && x.s !== undefined && x.e !== undefined) { h = i; c = x; }
    }
    if (h < 0) return { ok: false, rows: [], bad: 0, svc: false, staff: false };
    var out = [], bad = 0;
    for (i = h + 1; i < rows.length && out.length < MAX_ROWS; i++) {
      var r = rows[i] || [], nm = str(r[c.name]).trim();
      if (!nm) continue;
      var s = toMin(r[c.s]), e = toMin(r[c.e]);
      if (s == null || e == null) { bad++; continue; }
      if (e <= s) e += 1440;
      var st = c.stop === undefined ? '' : nfkc(r[c.stop]).trim();
      out.push({ name: nm, s: s, e: e, svc: c.svc === undefined ? '' : str(r[c.svc]).trim(), staff: c.staff === undefined ? '' : str(r[c.staff]).trim(), stop: !!st && st !== '0' });
    }
    return { ok: true, rows: out, bad: bad, svc: c.svc !== undefined, staff: c.staff !== undefined };
  }

  /* 日ごとの盤面から、置いてある支援だけを取り出す（未配置の札は数だけ） */
  function planOf(day) {
    var by = Object.create(null), out = [], loose = 0;
    ((day && Array.isArray(day.staff)) ? day.staff : []).forEach(function (s) { if (s && s.id != null) by[s.id] = str(s.name); });
    ((day && Array.isArray(day.tasks)) ? day.tasks : []).forEach(function (t) {
      if (!t || t.kind !== 'care' || !str(t.residentName).trim()) return;
      if (typeof t.start !== 'number' || typeof t.end !== 'number' || !(t.end > t.start)) return;
      if (t.staffId == null || t.staffId === '' || t.parked === true) { loose++; return; }
      out.push({ name: str(t.residentName).trim(), s: t.start, e: t.end, svc: str(t.svcCode || t.label).trim(), staff: by[t.staffId] || '' });
    });
    return { rows: out, loose: loose };
  }

  /* 同じ方の中で、近いものから順に組にする */
  function pair(ps, as, used, hit) {
    var c = [];
    ps.forEach(function (p) { if (hit.has(p)) return; as.forEach(function (a) {
      if (used.has(a) || normName(p.name) !== normName(a.name)) return;
      var d = Math.abs(p.s - a.s);
      if (d > NEAR) return;
      c.push({ p: p, a: a, w: d + Math.abs(p.e - a.e) / 4 + (svcKey(p.svc) === svcKey(a.svc) ? 0 : 3) + (sameStaff(p.staff, a.staff) ? 0 : 2) });
    }); });
    c.sort(function (x, y) { return x.w - y.w || x.p.s - y.p.s || x.a.s - y.a.s; });
    c.forEach(function (x) { if (!hit.has(x.p) && !used.has(x.a)) { hit.set(x.p, x.a); used.add(x.a); } });
  }

  function gapKinds(p, a) {
    var k = [], un = 0, x = svcKey(p.svc), y = svcKey(a.svc);
    if (p.s !== a.s || p.e !== a.e) k.push('時刻が違う');
    if (a.svc) { if (!x || !y) un = 1; else if (x !== y) k.push('区分が違う'); }
    if (a.staff && p.staff && !sameStaff(p.staff, a.staff)) k.push('職員が違う');
    return { kinds: k, unread: un };
  }
  /* 予定と実績を組にした一覧（合っている物は kinds が空） */
  function unitsOf(plan, act) {
    var live = act.filter(function (a) { return !a.stop; }), stop = act.filter(function (a) { return a.stop; });
    var hit = new Map(), used = new Set(), out = [];
    pair(plan, live, used, hit);
    pair(plan, stop, used, hit);
    plan.forEach(function (p) {
      var a = hit.get(p), g = !a ? { kinds: ['実績がない'], unread: 0 } : a.stop ? { kinds: ['中止'], unread: 0 } : gapKinds(p, a);
      out.push({ kinds: g.kinds, plan: p, act: a || null, unread: g.unread });
    });
    live.forEach(function (a) { if (!used.has(a)) out.push({ kinds: ['予定にない'], plan: null, act: a, unread: 0 }); });
    return out;
  }
  function startOf(u) { return (u.plan || u.act || u.punch).s; }
  function nameOf(u) { return (u.plan || u.act || u).name; }
  function byStart(x, y) { return startOf(x) - startOf(y) || (nameOf(x) < nameOf(y) ? -1 : 1); }

  /* 突き合わせる。戻り: { same, diffs:[{kinds, plan, act}], unread } */
  function compare(plan, act) {
    var us = unitsOf(plan, act), unread = 0, out = [];
    us.forEach(function (u) { unread += u.unread; if (u.kinds.length) out.push({ kinds: u.kinds, plan: u.plan, act: u.act }); });
    return { same: us.length - out.length, diffs: out.sort(byStart), unread: unread };
  }

  /* 在宅の方の名前 → { assigned, list }。同じ名前の方が2人以上いる時は、誰の打刻か決められないので比べない（推測しない） */
  function punchBook(day, src) {
    var n = Object.create(null), book = Object.create(null), by = Object.create(null);
    (src.residents || []).forEach(function (r) {
      var k = r && r.id != null ? normName(r.name) : ''; if (!k) return;
      (n[k] = n[k] || []).push(r);
    });
    (src.rows || []).forEach(function (x) { if (x && x.res != null) (by[x.res] = by[x.res] || []).push(x); });
    Object.keys(n).forEach(function (k) {
      if (n[k].length !== 1 || n[k][0].external !== true) return;
      var id = String(n[k][0].id), g = Object.create(null), list = [];
      (by[id] || []).forEach(function (x, i) {
        var here = x.d === day, away = !here && x.pd === day;
        if (!here && !away) return;
        if (x.st === 'plan' && x.mv !== true) return;   // 打刻も変更も無い行（元に戻した物）
        if (away && typeof x.ps !== 'number') return;
        var key = x.pd == null ? 'a' + i : x.pd + '/' + x.ps + '/' + x.pe;
        (g[key] = g[key] || []).push({ s: away ? x.ps : x.s, e: away ? x.pe : x.e, svc: away ? '' : str(x.cat), st: away ? 'away' : x.st, mv: x.mv === true,
          ps: x.pd === day && typeof x.ps === 'number' ? x.ps : null, from: here && x.pd && x.pd !== day ? x.pd : '', to: away ? x.d : '', key: key });
      });
      /* 担当が2人以上いる方: 行った人の打刻があれば、行かなかった人の中止・変更は使わない */
      Object.keys(g).forEach(function (q) {
        var done = g[q].filter(function (x) { return x.st === 'done'; });
        list = list.concat(done.length ? done : [g[q].sort(function (x, y) { return (x.st === 'skip') - (y.st === 'skip'); })[0]]);
      });
      book[k] = { list: list, assigned: (src.assign || []).some(function (a) { return a && String(a.res) === id && a.from <= day && (a.to == null || a.to >= day); }) };
    });
    return book;
  }
  /* 同じ名前の方がいて打刻を並べられない在宅の方の数 */
  function twinsOf(src) {
    var n = Object.create(null), c = 0;
    (src.residents || []).forEach(function (r) { var k = r ? normName(r.name) : ''; if (k) n[k] = (n[k] || 0) + 1; });
    (src.residents || []).forEach(function (r) { if (r && r.external === true && n[normName(r.name)] > 1) c++; });
    return c;
  }
  /* 予定・実績に、外の支援の打刻を並べて比べる。src: { residents:[{id,name,external}], rows, assign }（週間計画の利用者と、統合 0301 の答え）。
     戻り: compare と同じ形に、soft（実績はあるのに打刻だけが無い訪問）と、在宅の方の punch を足した物。punch: 打刻の行 か { st:'none' }（打刻なし）か { st:'out' }（担当がいない＝対象外） */
  function withPunch(plan, act, day, src) {
    var us = unitsOf(plan, act), book = punchBook(day, src), unread = 0, out = [], soft = [], same = 0;
    Object.keys(book).forEach(function (k) {
      var b = book[k], mine = us.filter(function (u) { return normName(nameOf(u)) === k; }), c = [], held = new Set(), keys = Object.create(null);
      /* その日のうちに時刻を大きく変えた時: 元の予定と、新しい時刻の実績を1件にまとめる */
      b.list.forEach(function (x) {
        if (x.ps == null || !x.mv || (x.st !== 'done' && x.st !== 'plan')) return;
        var p = null, a = null;
        mine.forEach(function (u) {
          if (u.plan && (!u.act || u.act.stop) && !held.has(u) && u.plan.s === x.ps) p = p || u;
          if (!u.plan && u.act && !u.act.stop && !held.has(u) && Math.abs(u.act.s - x.s) <= NEAR && (!a || Math.abs(u.act.s - x.s) < Math.abs(a.act.s - x.s))) a = u;
        });
        if (!p || !a) return;
        var g = gapKinds(p.plan, a.act);
        p.act = a.act; p.kinds = g.kinds; p.unread = g.unread; p.punch = x; held.add(p); held.add(a); keys[x.key] = 1; x.used = true;
        us.splice(us.indexOf(a), 1); mine.splice(mine.indexOf(a), 1);
      });
      b.list.forEach(function (x) {
        if (x.used) return;
        mine.forEach(function (u) {
          if (held.has(u)) return;
          var d = Infinity, w = x.ps != null ? x.ps : x.s;
          if (u.plan) d = Math.min(Math.abs(u.plan.s - w), Math.abs(u.plan.s - x.s));
          if (u.act) d = Math.min(d, Math.abs(u.act.s - x.s));
          if (d <= TIGHT) c.push({ x: x, u: u, d: d + (x.st === 'done' ? 0 : x.st === 'plan' ? 0.3 : 0.6) });
        });
      });
      c.sort(function (p, q) { return p.d - q.d || p.x.s - q.x.s; });
      c.forEach(function (q) { if (!q.x.used && !q.u.punch) { q.u.punch = q.x; q.x.used = true; keys[q.x.key] = 1; } });
      /* 予定に無い実績が残っていれば、少し離れた打刻（足した支援など）を結ぶ */
      b.list.forEach(function (x) {
        if (x.used || keys[x.key] || (x.st !== 'done' && x.st !== 'plan')) return;
        var best = null;
        mine.forEach(function (u) { if (!u.plan && u.act && !u.punch && Math.abs(u.act.s - x.s) <= NEAR && (!best || Math.abs(u.act.s - x.s) < Math.abs(best.act.s - x.s))) best = u; });
        if (best) { best.punch = x; x.used = true; keys[x.key] = 1; }
      });
      b.list.forEach(function (x) {
        if (x.used || keys[x.key]) return;
        var nm = ''; (src.residents || []).some(function (r) { if (r && normName(r.name) === k) { nm = str(r.name).trim(); return true; } return false; });
        var off = x.st !== 'done' ? null : act.filter(function (a) {
          return a.stop && normName(a.name) === k && Math.abs(a.s - x.s) <= TIGHT && !us.some(function (u) { return u.act === a; });
        })[0];
        if (off) us.push({ name: nm, kinds: ['打刻したのに実績が中止'], plan: null, act: off, punch: x, unread: 0, lone: true });
        else if (x.st === 'done') us.push({ name: nm, kinds: ['打刻したのに実績がない'], plan: null, act: null, punch: x, unread: 0, lone: true });
        else if (x.st === 'plan') us.push({ name: nm, kinds: ['変えた予定の実績がない'], plan: null, act: null, punch: x, unread: 0, lone: true });
      });
      mine.forEach(function (u) {
        var x = u.punch, live = u.act && !u.act.stop;
        function swap(a, t) { var i = u.kinds.indexOf(a); if (i >= 0) u.kinds[i] = t; else u.kinds.push(t); }
        if (!x && ((u.plan && u.plan.e > 1440) || (u.act && u.act.e > 1440))) { u.punch = { st: 'over' }; return; }   // 日をまたぐ訪問は、本人の画面に出ない＝打刻できない
        if (!x) { u.punch = { st: b.assigned ? 'none' : 'out' }; if (b.assigned && live) u.soft = true; return; }
        if (x.st === 'done') {
          if (!u.act) swap('実績がない', '打刻したのに実績がない');
          else if (!live) swap('中止', '打刻したのに実績が中止');
          else {
            if (x.s !== u.act.s || x.e !== u.act.e) u.kinds.push('打刻と時刻が違う');
            var p = svcKey(x.svc), a = svcKey(u.act.svc);
            if (p && a && p !== a) u.kinds.push('打刻と区分が違う');
          }
        } else if (live && x.st === 'skip') u.kinds.push('中止にしたのに実績がある');
        else if (live && x.st === 'away') u.kinds.push('別の日へ変えたのに実績がある');
        else if (live) {
          if (x.s !== u.act.s || x.e !== u.act.e) u.kinds.push('変えた予定と時刻が違う'); else u.soft = true;
        }
      });
    });
    us.forEach(function (u) {
      unread += u.unread;
      var o = { kinds: u.kinds, plan: u.plan, act: u.act, name: nameOf(u), punch: u.punch || null };
      if (u.kinds.length) out.push(o); else if (u.soft) soft.push(o); else same++;
    });
    return { same: same, diffs: out.sort(byStart), unread: unread, soft: soft.sort(byStart), ext: Object.keys(book).length, twins: twinsOf(src) };
  }

  /* ファイルの名前から日付を読む（20261225・2026-12-25・1225）。月日だけなら今日までのいちばん近い年。読めなければ空 */
  function dateOf(name, today) {
    var s = nfkc(name), m = /(^|\D)(20\d\d)[-_.年]?(\d{1,2})[-_.月]?(\d{1,2})(?!\d)/.exec(s), y, d;
    if (m) { y = +m[2]; d = [+m[3], +m[4]]; }
    else { m = /(^|\D)(\d{2})(\d{2})(?!\d)/.exec(s); if (!m) return ''; d = [+m[2], +m[3]]; }
    function key(yy) { var t = new Date(yy, d[0] - 1, d[1]); return t.getMonth() === d[0] - 1 && t.getDate() === d[1] ? yy + '-' + ('0' + d[0]).slice(-2) + '-' + ('0' + d[1]).slice(-2) : ''; }
    if (y) return key(y);
    y = +str(today).slice(0, 4);
    var k = key(y);
    return k && k <= today ? k : key(y - 1);
  }

  /* 貼った表（タブ区切り）・CSV を行の配列にする */
  function splitText(text) {
    var s = str(text).replace(/^\uFEFF/, ''), sep = s.indexOf('\t') >= 0 ? '\t' : ',', rows = [], row = [], f = '', q = false, i, c;
    for (i = 0; i < s.length; i++) {
      c = s[i];
      if (q) { if (c === '"') { if (s[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
      else if (c === '"' && f === '') q = true;
      else if (c === sep) { row.push(f); f = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(f); rows.push(row); row = []; f = ''; }
      else f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }

  /* ── .xlsx を読む（外の部品を使わない・値だけ・式や見た目は見ない） ── */
  function unxml(s) { return s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-fA-F]+);/g, function (m, k) { var t = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }[k]; if (t) return t; var n = k[1] === 'x' ? parseInt(k.slice(2), 16) : +k.slice(1); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }); }
  function texts(x) { var o = '', m, re = /<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g; x = x.replace(/<(?:\w+:)?rPh[\s\S]*?<\/(?:\w+:)?rPh>/g, ''); while ((m = re.exec(x))) o += m[1]; return unxml(o); }
  async function inflate(b, left) {
    var rd = new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = [], n = 0, r;
    while (!(r = await rd.read()).done) { n += r.value.length; if (n > left) { await rd.cancel(); throw new Error('big'); } parts.push(r.value); }
    var o = new Uint8Array(n), p = 0; parts.forEach(function (x) { o.set(x, p); p += x.length; }); return o;
  }
  /* 戻り: シートごとの行の配列。読めない時は Error（message: size / old / zip / big / nodec） */
  async function readXlsx(u8) {
    if (u8.length > MAX_FILE) throw new Error('size');
    if (u8[0] === 0xD0 && u8[1] === 0xCF) throw new Error('old');   // 古い形（.xls）
    var v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), end = -1, i;
    for (i = u8.length - 22; i >= 0 && i > u8.length - 65600; i--) if (v.getUint32(i, true) === 0x06054b50) { end = i; break; }
    if (end < 0) throw new Error('zip');
    if (typeof DecompressionStream !== 'function') throw new Error('nodec');
    var n = v.getUint16(end + 10, true), p = v.getUint32(end + 16, true), dec = new TextDecoder(), ent = Object.create(null), left = MAX_OPEN;
    for (i = 0; i < n; i++) {
      if (p + 46 > u8.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('zip');
      var nl = v.getUint16(p + 28, true);
      ent[dec.decode(u8.subarray(p + 46, p + 46 + nl))] = { m: v.getUint16(p + 10, true), c: v.getUint32(p + 20, true), o: v.getUint32(p + 42, true) };
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    async function get(name) {
      var e = ent[name]; if (!e) return '';
      if (e.o + 30 > u8.length) throw new Error('zip');
      var a = e.o + 30 + v.getUint16(e.o + 26, true) + v.getUint16(e.o + 28, true), b = u8.subarray(a, a + e.c);
      if (e.m === 8) b = await inflate(b, left); else if (e.m !== 0) throw new Error('zip');
      left -= b.length; if (left < 0) throw new Error('big');
      return dec.decode(b);
    }
    var ss = [], m, re = /<(?:\w+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?si>/g, x = await get('xl/sharedStrings.xml');
    while ((m = re.exec(x))) ss.push(texts(m[1]));
    var names = Object.keys(ent).filter(function (k) { return /^xl\/worksheets\/sheet\d+\.xml$/.test(k); }).sort(function (a, b) { return parseInt(a.replace(/\D/g, ''), 10) - parseInt(b.replace(/\D/g, ''), 10); }), out = [];
    for (i = 0; i < names.length && i < 40; i++) {
      var rows = [], rr = /<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g, q;
      x = await get(names[i]);
      while ((m = rr.exec(x)) && rows.length < MAX_ROWS + 50) {
        var row = [], cr = /<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g;
        while ((q = cr.exec(m[1]))) {
          var ref = /\br="([A-Z]{1,3})\d+"/.exec(q[1]), t = (/\bt="(\w+)"/.exec(q[1]) || [])[1], k = row.length, w = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(q[2] || ''), val = '';
          if (ref) { k = 0; ref[1].split('').forEach(function (ch) { k = k * 26 + ch.charCodeAt(0) - 64; }); k--; }
          if (k > 400) continue;
          if (t === 's') val = w ? str(ss[+w[1]]) : ''; else if (t === 'inlineStr') val = texts(q[2] || ''); else if (w) val = !t || t === 'n' ? +w[1] : unxml(w[1]);
          while (row.length < k) row.push('');
          row[k] = val;
        }
        rows.push(row);
      }
      out.push(rows);
    }
    return out;
  }

  root.VisitRecon = { NEAR: NEAR, normName: normName, sameStaff: sameStaff, svcKey: svcKey, toMin: toMin, hm: hm, readTable: readTable, planOf: planOf, compare: compare, withPunch: withPunch, dateOf: dateOf, splitText: splitText, readXlsx: readXlsx };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.VisitRecon;
})(typeof window !== 'undefined' ? window : globalThis);
