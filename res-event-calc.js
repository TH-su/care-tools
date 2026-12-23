/* res-event-calc.js — 入居者の出来事（入院・退院など）を、どの画面に「変更の候補」として届けるかの表と純関数（2026-12-23 本人指示・表の中身と文は仮置き）
 *
 * 入居者マスタの「📅 出来事を入れる」の窓（rm-event.js）で出来事を入れると、下の表（KINDS の to）にある届け先の画面に
 * 「出来事から届いた変更 n件」の帯（su-res-event.js）が出る。各担当が今の値と候補を見比べて［確定］か［見送り］を押す。
 *
 * ★届け先の表はこのファイルの1か所だけ。ほかの種類（外泊・外泊から帰り・退去・ご逝去・区分変更の結果）は、KINDS の on を true にし、
 *   to に届け先と文を足し、画面の値を変える届け先はその画面の確定の処理（adapters）に種類を足せば使える（今は入院と退院だけ）。
 * ★自動では何も書き換えない。ここは表と計算だけで、通信・画面・端末の控えに触れない。
 * ★請求にかかわる単位はここでも画面でも計算しない（週間計画が今までどおり共通 DB の受け口 cs-units に聞く）。
 * ★共通 DB（統合 0249）の答えは番号・種類・日付・届け先の名前・誰がいつ決めたかだけで、氏名は持たない（氏名は画面の名簿から引く）。
 * 試験は check/unit/res_event_calc_test.js
 */
(function (root) {
  'use strict';

  /* 届け先: page＝帯を出す画面（入居者マスタは窓の中）・label＝職員に見せる名前・link＝開く画面（番号だけを添える時は q に印の名前）
     self＝確定を押すとその画面の今ある保存の口で値が変わる届け先（それ以外は「確かめた」の記録だけ） */
  var TARGETS = {
    master:        { page: 'resident-master', label: '入居者マスタ（入院の印）', self: true },
    care_schedule: { page: 'care-schedule', label: '週間計画', link: 'care-schedule.html', self: true },
    work_schedule: { page: 'resident-master', label: 'ワークスケジュール', link: 'work-schedule.html' },
    daycare:       { page: 'daycare-roster', label: 'デイ利用表', link: 'daycare-roster.html', self: true },
    meal:          { page: 'resident-master', label: '食事' },
    patch:         { page: 'patch-calendar', label: '貼り薬カレンダー', link: 'patch-calendar.html', self: true },
    medwatch:      { page: 'resident-master', label: '薬の見守り' },
    weight:        { page: 'weight-record', label: '体重管理', link: 'weight-record.html', self: true },
    family:        { page: 'resident-master', label: 'ご家族への連絡' },
    visit:         { page: 'hospital-visit', label: '受診連絡', link: 'hospital-visit.html', q: 'resident' },
    accident:      { page: 'accident-report', label: '事故報告書', link: 'accident-report.html', q: 'resident' }
  };

  /* 出来事の種類。place: 居場所が変わる出来事か（入った＝away・戻った＝home・もう居ない＝gone）
     to の [届け先, 候補の文, { early: その日より前に確定できる, now: 今の状態の文（確かめだけの届け先） }] */
  var KINDS = {
    'in': { label: '入院', icon: '🏥', on: true, place: 'away', back: true, to: [
      ['master', '入院の印を付ける'],
      ['care_schedule', '入院中にして、予定を止める（予定は消さない）'],
      ['work_schedule', '支援が薄い表示（入院中）になっていて、押印されないことを確かめる', { now: '入院の印が付くと、支援は薄い表示になります' }],
      ['daycare', '通所の日を休みにする', { early: true }],
      ['meal', '食事を止める', { early: true, now: '入院の印が付くと、厨房の人数から外れます' }],
      ['patch', '貼り薬の「貼った印」を数えない'],
      ['medwatch', '見守りの帯に出ていないことを確かめる', { now: '入院の印が付くと、見守りの帯には出ません' }],
      ['weight', '体重を量る対象から外す'],
      ['family', '順番どおりにご家族へ連絡する', { early: true, now: '連絡の順番は下のボタンで見られます' }],
      ['visit', '入院先へ渡す手紙・薬の情報が要るかを確かめる', { early: true, now: '受診連絡に続けて書けます' }],
      ['accident', '転倒などの事故での入院なら、事故報告書を書く', { now: '事故での入院でなければ「見送り」を押します' }]
    ] },
    'out': { label: '退院', icon: '🏠', on: true, place: 'home', to: [
      ['master', '入院の印を外す'],
      ['care_schedule', '入院中を外して、予定を元に戻す'],
      ['work_schedule', '支援が元の表示に戻っていることを確かめる', { now: '入院の印が外れると、支援は元の表示に戻ります' }],
      ['daycare', '入院で入れた休みを元に戻す', { early: true }],
      ['meal', '食事を始める（食形態が変わっていないかも確かめる）', { early: true, now: '入院の印が外れると、厨房の人数に戻ります' }],
      ['patch', '貼り始める日を確かめる'],
      ['medwatch', '入院中に変わった薬を定期薬に入れたかを確かめる', { now: '定期薬を直すと、見守りが始まります' }],
      ['weight', '体重を量る対象に戻す'],
      ['family', '順番どおりにご家族へ連絡する', { early: true, now: '連絡の順番は下のボタンで見られます' }],
      ['visit', '退院の時の薬・次の受診を受診連絡に入れる', { now: '受診連絡に続けて書けます' }]
    ] },
    /* ── ここから下は名前だけ（まだ使えない）。on を true にし、to を足すと窓に出る ── */
    stay_out:    { label: '外泊', icon: '🧳', on: false, place: 'away', back: true, to: [] },
    stay_back:   { label: '外泊から帰り', icon: '🏠', on: false, place: 'home', to: [] },
    leave:       { label: '退去', icon: '🚪', on: false, place: 'gone', to: [] },
    death:       { label: 'ご逝去', icon: '🕊️', on: false, place: 'gone', to: [] },
    care_change: { label: '区分変更の結果', icon: '📋', on: false, place: '', to: [] }
  };
  var MARKS = { done: '確定', skip: '見送り' };
  var DAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = new Date(s + 'T00:00:00Z');
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }
  function addDays(s, n) { var d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  /* 日本時間の今日。now はミリ秒（試験で渡す） */
  function todayJst(now) { var d = new Date((typeof now === 'number' ? now : Date.now()) + 9 * 3600000); return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()); }
  function md(s) { return isDate(s) ? (+s.slice(5, 7)) + '/' + (+s.slice(8, 10)) + '（' + DAYS_JA[new Date(s + 'T00:00:00Z').getUTCDay()] + '）' : ''; }
  /* 時刻（共通 DB の時計）を日本時間の「12/23 9:05」にする。読めなければ空 */
  function stamp(at) {
    var t = Date.parse(at); if (!isFinite(t)) return '';
    var d = new Date(t + 9 * 3600000);
    return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + d.getUTCHours() + ':' + pad2(d.getUTCMinutes());
  }

  function kindsOn() { return Object.keys(KINDS).filter(function (k) { return KINDS[k].on && KINDS[k].to.length; }); }
  function rowOf(kind, target) {
    var k = own(KINDS, kind) ? KINDS[kind] : null, hit = null;
    if (k) k.to.forEach(function (x) { if (x[0] === target) hit = x; });
    return hit;
  }
  /* その種類の届け先の名前。opt.noDaycare（通所の事業所の無い施設）ならデイ利用表を外す */
  function targetsOf(kind, opt) {
    var k = own(KINDS, kind) ? KINDS[kind] : null;
    if (!k || !k.on) return [];
    return k.to.map(function (x) { return x[0]; }).filter(function (t) { return own(TARGETS, t) && !(t === 'daycare' && opt && opt.noDaycare); });
  }

  /* 窓の入力を確かめ、共通 DB へ送る形にする。{ ok:true, p } か { ok:false, msg } */
  function buildAdd(f, today, opt) {
    f = f || {};
    if (!/^[0-9A-Za-z_-]{1,32}$/.test(String(f.id == null ? '' : f.id))) return { ok: false, msg: 'どなたの出来事かを選んでください' };
    var k = own(KINDS, String(f.kind)) ? KINDS[f.kind] : null;
    if (!k || !k.on) return { ok: false, msg: '出来事の種類を選んでください' };
    if (!isDate(f.day)) return { ok: false, msg: k.label + 'の日を入れてください' };
    if (f.day < addDays(today, -60) || f.day > addDays(today, 60)) return { ok: false, msg: k.label + 'の日は、今日の60日前から60日先までで入れてください' };
    var back = String(f.back == null ? '' : f.back);
    if (back && k.back) {
      if (!isDate(back)) return { ok: false, msg: '戻る予定の日の形が違います' };
      if (back < f.day) return { ok: false, msg: '戻る予定の日は、' + k.label + 'の日より後にしてください' };
      if (back > addDays(f.day, 400)) return { ok: false, msg: '戻る予定の日が遠すぎます。分からない時は空のままにしてください' };
    }
    if (!/^[0-9a-z-]{1,40}$/.test(String(f.key || ''))) return { ok: false, msg: '画面を読み込み直してください' };
    return { ok: true, p: { p_id: String(f.id), p_kind: f.kind, p_day: f.day, p_back: k.back && back ? back : null, p_targets: targetsOf(f.kind, opt), p_key: f.key } };
  }

  /* 共通 DB の一覧（res_event_list）の答えの形を確かめる。形の違う行は捨てる・全体の形が違えば null */
  function normList(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || d.ver !== 1 || !isDate(d.today) || !Array.isArray(d.rows)) return null;
    var rows = [];
    d.rows.forEach(function (r) {
      if (!r || typeof r !== 'object' || typeof r.id !== 'number' || !isDate(r.day) || !own(KINDS, String(r.kind))) return;
      if (typeof r.rid !== 'string' || !/^[0-9A-Za-z_-]{1,32}$/.test(r.rid) || !Array.isArray(r.targets)) return;
      var marks = {}, m = r.marks && typeof r.marks === 'object' ? r.marks : {};
      /* この画面が知らない届け先（後の版の画面で入れた分）は出さない */
      var ts = r.targets.filter(function (t) { return typeof t === 'string' && own(TARGETS, t); });
      ts.forEach(function (t) {
        var x = own(m, t) ? m[t] : null;
        if (x && (x.s === 'done' || x.s === 'skip')) marks[t] = { s: x.s, who: typeof x.who === 'string' ? x.who : '', at: typeof x.at === 'string' ? x.at : '' };
      });
      rows.push({ id: r.id, rid: r.rid, kind: r.kind, day: r.day, back: isDate(r.back) ? r.back : '', targets: ts, sup: r.sup === true,
                  who: typeof r.who === 'string' ? r.who : '', at: typeof r.at === 'string' ? r.at : '', marks: marks });
    });
    return { today: d.today, rows: rows };
  }

  /* 1つの出来事の1つの届け先の状態:
       done（確定済み）・skip（見送り済み）・sup（後の出来事で不要）・wait（その日になったら確定できる）・open（まだ） */
  function stateOf(ev, target, today) {
    var m = own(ev.marks, target) ? ev.marks[target] : null;
    if (m) return m.s;
    if (ev.sup) return 'sup';
    var x = rowOf(ev.kind, target);
    if (ev.day > today && !(x && x[2] && x[2].early)) return 'wait';
    return 'open';
  }
  /* まだ決めていないか（帯・一覧・札の数に入れるか）。wait も「まだ」に入れる（共通 DB の res_event_due と同じ） */
  function isOpen(ev, target, today) { var s = stateOf(ev, target, today); return s === 'open' || s === 'wait'; }

  /* その画面の帯に並べる行（日の早い順・同じ日なら入れた順） */
  function pageItems(list, page) {
    if (!list) return [];
    var out = [];
    list.rows.forEach(function (ev) {
      ev.targets.forEach(function (t) {
        if (TARGETS[t].page !== page || !isOpen(ev, t, list.today)) return;
        out.push({ ev: ev, target: t, state: stateOf(ev, t, list.today), order: orderIn(ev.kind, t) });
      });
    });
    out.sort(function (a, b) { return a.ev.day !== b.ev.day ? (a.ev.day < b.ev.day ? -1 : 1) : (a.ev.id - b.ev.id || a.order - b.order); });
    return out;
  }
  function orderIn(kind, target) { var k = KINDS[kind], n = 99; k.to.forEach(function (x, i) { if (x[0] === target) n = i; }); return n; }

  /* 出来事の1行の文（氏名は入れない） */
  function evText(ev) { return KINDS[ev.kind].icon + ' ' + md(ev.day) + ' ' + KINDS[ev.kind].label + (ev.back ? '（戻る予定 ' + md(ev.back) + '）' : ''); }
  function wantText(ev, target) { var x = rowOf(ev.kind, target); return x ? x[1] : ''; }
  function nowText(ev, target) { var x = rowOf(ev.kind, target); return x && x[2] && x[2].now || ''; }
  /* 開く画面の住所。番号だけを添える（氏名は入れない）。無ければ空 */
  function linkOf(target, rid) {
    var t = own(TARGETS, target) ? TARGETS[target] : null;
    if (!t || !t.link) return '';
    return t.link + (t.q && rid ? '?' + t.q + '=' + encodeURIComponent(rid) : '');
  }

  /* 出来事ごとに、どの画面がまだ決めていないか（新しい順はそのまま）。まだの分がある出来事を先に並べる */
  function board(list) {
    if (!list) return [];
    var rows = list.rows.map(function (ev) {
      var cells = ev.targets.slice().sort(function (a, b) { return orderIn(ev.kind, a) - orderIn(ev.kind, b); }).map(function (t) {
        return { target: t, label: TARGETS[t].label, state: stateOf(ev, t, list.today), mark: own(ev.marks, t) ? ev.marks[t] : null };
      });
      return { ev: ev, cells: cells, left: cells.filter(function (c) { return c.state === 'open' || c.state === 'wait'; }).length };
    });
    return rows.filter(function (r) { return r.left > 0; }).concat(rows.filter(function (r) { return r.left === 0; }));
  }

  /* 同じ方の、この出来事より後の「戻った」出来事のうち、いちばん早い日（無ければ空）。先の日付の退院も数える */
  function homeAfter(list, ev) {
    var out = '';
    (list && list.rows || []).forEach(function (x) {
      if (x.rid !== ev.rid || x.id === ev.id || KINDS[x.kind].place !== 'home') return;
      if (x.day < ev.day || (x.day === ev.day && x.id < ev.id)) return;
      if (!out || x.day < out) out = x.day;
    });
    return out;
  }

  /* 体重を量る対象から外す方（番号 → true）。その方のいちばん後の出来事が「居場所を離れた」出来事で、その体重を確定した時だけ（前の入院の確定を次の入院に効かせない）。
     見送り・まだ・取り消しは数えない＝人が確定した方だけ */
  function weightOff(list) {
    var last = {}, out = {};
    if (!list) return out;
    list.rows.forEach(function (ev) {
      if (!KINDS[ev.kind].place || ev.day > list.today) return;
      var o = own(last, ev.rid) ? last[ev.rid] : null;
      if (!o || ev.day > o.day || (ev.day === o.day && ev.id > o.id)) last[ev.rid] = ev;
    });
    Object.keys(last).forEach(function (r) { var m = own(last[r].marks, 'weight') ? last[r].marks.weight : null; if (KINDS[last[r].kind].place !== 'home' && m && m.s === 'done') out[r] = true; });
    return out;
  }

  /* 共通 DB の数（res_event_due）の答えから札・ボタンの文を作る。形が違えば null・0件は '' */
  function dueCount(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || typeof d.n !== 'number' || !isFinite(d.n) || d.n < 0 || Math.floor(d.n) !== d.n) return null;
    return d.n;
  }
  function badgeText(d) { var n = dueCount(d); return n ? '出来事の未確定' + n + '件' : ''; }

  /* 断られた時の職員向けの文 */
  function errText(d) {
    var e = d && typeof d === 'object' ? String(d.error || '') : '';
    if (e === 'dup') return '同じ方の同じ日に、同じ出来事がもう入っています。「画面ごとの状況」で見てください。';
    if (e === 'decided') return (d.who ? d.who + 'さんが' : 'ほかの方が') + 'もう「' + (MARKS[d.state] || '決定') + '」にしています。';
    if (e === 'superseded') return '後の出来事が入ったため、この変更は要らなくなりました。';
    if (e === 'void' || e === 'missing') return 'この出来事は取り消されています。';
    if (e === 'baddate') return '日付が受け付けられる範囲にありません。';
    if (e === 'badback') return '戻る予定の日が受け付けられません。出来事の日より後の日を入れてください。';
    if (e === 'badkey' || e === 'badid' || e === 'badkind' || e === 'badtarget' || e === 'badstate') return '受け付けられませんでした。画面を読み込み直してください。';
    return '受け付けられませんでした。少し待ってから、もう一度押してください。';
  }

  var api = { TARGETS: TARGETS, KINDS: KINDS, MARKS: MARKS, isDate: isDate, addDays: addDays, todayJst: todayJst, md: md, stamp: stamp,
    kindsOn: kindsOn, targetsOf: targetsOf, buildAdd: buildAdd, normList: normList, stateOf: stateOf, isOpen: isOpen, pageItems: pageItems,
    evText: evText, wantText: wantText, nowText: nowText, linkOf: linkOf, board: board, homeAfter: homeAfter, weightOff: weightOff, dueCount: dueCount, badgeText: badgeText, errText: errText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ResEventCalc = api;
})(typeof window !== 'undefined' ? window : this);
