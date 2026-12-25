/* equip-calc.js — 設備・修繕の記録（equip-log.html）の純関数（2026-11-03 新設・本人の決定 2026-11-03「1〜10 は推奨案・11 を追加」）
 *
 * 画面（設備・修繕の記録）と試験（check/unit/equip_calc_test.js・equip_page_test.js）が使う。
 * 通信・端末への保存・画面の部品には触らない（localStorage も読まない・書かない）。
 *
 * 約束（共通 DB の設備・修繕の移行（eq_*）と同じ決まり）:
 *   1. 場所の鍵: 居室 'room:<部屋番号>'／図面の名前の箱 'area:<階キー>:<名前>'（例 'area:f1:浴室1'・2026-11-03 階つきに変更。
 *      別の階の同じ名前の箱を分けるため。階キーが無い・形が違う時と、変更前に保存した鍵は 'area:<名前>'）／図面に無い場所 'place:<eq_places.id>'。
 *      図面は施設情報の roomPlan の cells の room と t だけを使う（入居者の氏名は扱わない）
 *   2. 並び・年度の集計の基準日は 対応日 → 完了日 → 故障日 の順で最初にある日。3つとも無い記録は集計に入れず「日付なし」に別に数える
 *   3. 年度は 4月1日〜翌年3月31日。年度の名前は始まりの年（2026年度 = 2026-04-01〜2027-03-31）
 *   4. 取り消した記録は集計・予定から外す（記録そのものは画面に印つきで残す）
 *   5. 増やした項目の値（extra）の確かめは共通 DB（eq_save_asset／eq_save_event）と同じ規則。画面は保存の前に同じ規則で知らせる
 *   6. 日付の順の逆転（故障日 ≤ 依頼日 ≤ 対応日 ≤ 完了日 が崩れる）は知らせるだけで、保存は止めない
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-15';

  /* 設備の種類（ROOT の 10 種・固定）。保存するのは code */
  var CATEGORIES = [
    { code: 'aircon', label: '空調' }, { code: 'kitchen', label: '厨房' }, { code: 'it', label: 'PC・通信' },
    { code: 'furniture', label: '家具・寝具' }, { code: 'water', label: '水回り' }, { code: 'electric', label: '電気・照明' },
    { code: 'fire', label: '消防・防災' }, { code: 'building', label: '建物' }, { code: 'vehicle', label: '車両' }, { code: 'other', label: 'その他' }
  ];
  /* 対応の種類（ROOT の 7 種・固定） */
  var EVENT_TYPES = [
    { code: 'purchase', label: '購入' }, { code: 'repair', label: '修理' }, { code: 'cleaning', label: '清掃' },
    { code: 'inspection', label: '点検' }, { code: 'replace', label: '交換' }, { code: 'dispose', label: '廃棄' }, { code: 'other', label: 'その他' }
  ];
  /* 設備の状態 */
  var STATUSES = [{ code: 'active', label: '使用中' }, { code: 'repairing', label: '修理中' }, { code: 'retired', label: '廃棄' }];
  /* 事業所の種類（共通 DB の kind）→ 施設情報の種類のキー（SUFacility.officeName に渡す） */
  var OFFICE_KINDS = [{ code: 'facility', fac: '施設' }, { code: 'visit', fac: '訪問' }, { code: 'daycare', fac: '通所' }];
  /* 増やせる項目の種類 */
  var FTYPES = [{ code: 'date', label: '日付' }, { code: 'text', label: '文字' }, { code: 'number', label: '数' }, { code: 'select', label: '選択肢' }];
  var TARGETS = ['asset', 'event'];
  var TEXT_MAX = 500;
  var SOON_DAYS = 30;
  /* 「法定」の印の値（2026-11-13 代表者の指示）。設備に付ける選択肢の項目でこの値を選んだ設備を法定点検の設備として数える */
  var LEGAL_VALUE = '法定';
  /* 画面のタブ（端末に残すのは名前だけ） */
  var TABS = ['map', 'assets', 'events', 'sched', 'plan', 'cost', 'vendors', 'fields'];
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
  var ID_RE = /^[0-9A-Za-z][0-9A-Za-z_-]{0,63}$/;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function codeIn(list, v) { for (var i = 0; i < list.length; i++) if (list[i].code === v) return true; return false; }
  function labelOf(list, v) { for (var i = 0; i < list.length; i++) if (list[i].code === v) return list[i].label; return v == null ? '' : String(v); }

  /* 画面に入れる値は全部これを通す（数字・日付も） */
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* 実在する暦の日付か（YYYY-MM-DD だけ） */
  function isDate(s) {
    if (typeof s !== 'string') return false;
    var m = DATE_RE.exec(s);
    if (!m) return false;
    var y = +m[1], mo = +m[2], d = +m[3];
    if (mo < 1 || mo > 12 || d < 1) return false;
    var last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    return d <= last;
  }
  function dateOrEmpty(s) { return isDate(s) ? s : ''; }
  function todayJST(now) {
    var d = new Date((typeof now === 'number' ? now : Date.now()) + 9 * 3600000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function addDays(s, n) {
    if (!isDate(s)) return '';
    var m = DATE_RE.exec(s);
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }

  /* 場所の鍵（図面の箱・その他の場所から作る）。作れない時は空。
     名前の箱は階キー（roomPlan の鍵 f1・f2 …）を付ける。階キーが無い・形が違う時は階なしの 'area:<名前>' */
  var FLOOR_KEY_RE = /^[A-Za-z0-9_-]{1,20}$/;
  function placeKeyOf(x, floorKey) {
    if (!isObj(x)) return '';
    if (typeof x.room === 'string' && x.room.trim()) return 'room:' + x.room.trim();
    if (typeof x.room === 'number' && isFinite(x.room)) return 'room:' + String(x.room);
    if (typeof x.t === 'string' && x.t.trim()) return 'area:' + (typeof floorKey === 'string' && FLOOR_KEY_RE.test(floorKey) ? floorKey + ':' : '') + x.t.trim();
    if (x.r == null && x.c == null && (typeof x.id === 'string' || typeof x.id === 'number') && String(x.id)) return 'place:' + String(x.id);
    return '';
  }
  /* 場所の鍵 → 画面に出す名前（その他の場所は eq_places の名前・見つからない時は「（消えた場所）」）。
     階つきの名前の箱は「名前（N階）」（階の名前は floorLabel・間取りに無い階は「名前（階キー）」）。階なしの古い鍵は名前だけ */
  function placeLabel(key, places, plan) {
    var k = String(key || '');
    if (k.indexOf('room:') === 0) return k.slice(5);
    if (k.indexOf('area:') === 0) {
      var rest = k.slice(5), j = rest.indexOf(':');
      if (j > 0 && j < rest.length - 1 && FLOOR_KEY_RE.test(rest.slice(0, j))) {
        var fk = rest.slice(0, j), fl = isObj(plan) && has(plan, fk) && isObj(plan[fk]) ? floorLabel(plan[fk].title, fk) : fk;
        return rest.slice(j + 1) + '（' + fl + '）';
      }
      return rest;
    }
    if (k.indexOf('place:') === 0) {
      var id = k.slice(6), list = Array.isArray(places) ? places : [];
      for (var i = 0; i < list.length; i++) if (list[i] && String(list[i].id) === id) return String(list[i].name || '');
      return '（見つからない場所）';
    }
    return k ? k : '（場所なし）';
  }
  /* 場所の鍵 → 事業所の種類。居室・図面の箱は施設、その他の場所は eq_places の kind。分からなければ空 */
  function placeKind(key, places) {
    var k = String(key || '');
    if (k.indexOf('room:') === 0 || k.indexOf('area:') === 0) return 'facility';
    if (k.indexOf('place:') === 0) {
      var id = k.slice(6), list = Array.isArray(places) ? places : [];
      for (var i = 0; i < list.length; i++) if (list[i] && String(list[i].id) === id) return codeIn(OFFICE_KINDS, list[i].kind) ? list[i].kind : '';
    }
    return '';
  }

  /* 次回の予定日 = 基準の日 + 周期（月）。月末は丸める（1月31日 + 1か月 = 2月28日／29日）。周期が 1〜120 の整数でない・日付が無い時は空 */
  function nextDueDate(base, months) {
    var n = Number(months);
    if (!isDate(base) || !isFinite(n) || Math.floor(n) !== n || n < 1 || n > 120) return '';
    var m = DATE_RE.exec(base);
    var y = +m[1], mo = +m[2] - 1 + n, d = +m[3];
    y += Math.floor(mo / 12); mo = mo % 12;
    var last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    return y + '-' + pad2(mo + 1) + '-' + pad2(Math.min(d, last));
  }
  /* 期限の判定: 'overdue'（期限切れ＝今日より前）／'soon'（今日〜30日以内）／'ok'（それ以外）／''（日付なし） */
  function dueStatus(due, today) {
    if (!isDate(due)) return '';
    var t = isDate(today) ? today : todayJST();
    if (due < t) return 'overdue';
    if (due <= addDays(t, SOON_DAYS)) return 'soon';
    return 'ok';
  }
  /* 基準日（対応日 → 完了日 → 故障日 の順で最初にある日・無ければ空） */
  function effectiveDate(ev) {
    if (!isObj(ev)) return '';
    return dateOrEmpty(ev.handled_on) || dateOrEmpty(ev.done_on) || dateOrEmpty(ev.found_on) || '';
  }
  /* 日付の順の逆転の知らせ（故障日 ≤ 依頼日 ≤ 対応日 ≤ 完了日）。入っている日どうしだけを比べる。知らせるだけで保存は止めない */
  var DATE_STEPS = [['found_on', '故障日'], ['requested_on', '依頼日'], ['handled_on', '対応日'], ['done_on', '完了日']];
  function dateOrderWarnings(ev) {
    var out = [];
    if (!isObj(ev)) return out;
    for (var i = 0; i < DATE_STEPS.length; i++) {
      var a = dateOrEmpty(ev[DATE_STEPS[i][0]]);
      if (!a) continue;
      for (var j = i + 1; j < DATE_STEPS.length; j++) {
        var b = dateOrEmpty(ev[DATE_STEPS[j][0]]);
        if (b && b < a) out.push(DATE_STEPS[j][1] + '（' + b + '）が' + DATE_STEPS[i][1] + '（' + a + '）より前になっています');
      }
    }
    return out;
  }
  /* 年度（4月始まり・始まりの年で呼ぶ）。日付でなければ null */
  function fiscalYearOf(s) {
    if (!isDate(s)) return null;
    var y = +s.slice(0, 4), mo = +s.slice(5, 7);
    return mo >= 4 ? y : y - 1;
  }
  function isCancelled(ev) { return !!(ev && ev.cancelled_at); }
  function amountOf(ev) { var n = Number(ev && ev.amount); return isFinite(n) && n >= 0 ? Math.floor(n) : 0; }

  /* 記録の事業所の種類: 記録の kind → 設備の kind → 場所の鍵 の順 */
  function eventOffice(ev, assets, places) {
    if (!isObj(ev)) return '';
    if (codeIn(OFFICE_KINDS, ev.kind)) return ev.kind;
    var list = Array.isArray(assets) ? assets : [];
    if (ev.asset_id != null) for (var i = 0; i < list.length; i++) if (list[i] && list[i].id === ev.asset_id && codeIn(OFFICE_KINDS, list[i].kind)) return list[i].kind;
    return placeKind(ev.place_key, places);
  }

  /* 費用の集計（eq_summary と同じ形）: 年度の記録だけを、取り消しを除いて事業所・種類（対応の種類）・業者ごとに数える。
     基準日の無い記録は undated に別に数える（年度に関係なく・取り消しは除く） */
  function summarize(events, fy, ctx) {
    ctx = ctx || {};
    var out = { by_office: {}, by_kind: {}, by_vendor: {}, total: { count: 0, amount: 0 }, undated: { count: 0, amount: 0 } };
    var list = Array.isArray(events) ? events : [];
    var year = Number(fy);
    function add(map, k, a) { if (!has(map, k)) map[k] = { count: 0, amount: 0 }; map[k].count++; map[k].amount += a; }
    for (var i = 0; i < list.length; i++) {
      var ev = list[i];
      if (!isObj(ev) || isCancelled(ev)) continue;
      var a = amountOf(ev), d = effectiveDate(ev);
      if (!d) { out.undated.count++; out.undated.amount += a; continue; }
      if (fiscalYearOf(d) !== year) continue;
      out.total.count++; out.total.amount += a;
      add(out.by_office, eventOffice(ev, ctx.assets, ctx.places) || '', a);
      add(out.by_kind, ev.etype == null ? '' : String(ev.etype), a);
      add(out.by_vendor, ev.vendor_id == null ? '' : String(ev.vendor_id), a);
    }
    return out;
  }

  /* 予定の一覧: 使用中・修理中の設備ごとに、いちばん新しい（取り消していない）記録の次回予定日 → 設備の次回予定日 →
     周期と基準（いちばん新しい記録の基準日か購入日）から出した日 の順で決める。設備に付かない記録の次回予定日も並べる */
  function schedule(assets, events, today) {
    var out = [], al = Array.isArray(assets) ? assets : [], el = Array.isArray(events) ? events : [];
    function latest(id) {
      var best = null, bd = '';
      for (var i = 0; i < el.length; i++) {
        var ev = el[i];
        if (!isObj(ev) || isCancelled(ev) || ev.asset_id !== id) continue;
        var d = effectiveDate(ev) || '';
        if (!best || d > bd) { best = ev; bd = d; }
      }
      return best;
    }
    for (var i = 0; i < al.length; i++) {
      var a = al[i];
      if (!isObj(a) || a.status === 'retired') continue;
      var ev = latest(a.id), due = '', src = '';
      if (ev && isDate(ev.next_due)) { due = ev.next_due; src = 'event'; }
      else if (isDate(a.next_due)) { due = a.next_due; src = 'asset'; }
      else if (a.cycle_months) { due = nextDueDate((ev && effectiveDate(ev)) || dateOrEmpty(a.bought_on), a.cycle_months); src = due ? 'interval' : ''; }
      if (!due) continue;
      out.push({ asset_id: a.id, place_key: a.place_key, due: due, status: dueStatus(due, today), src: src });
    }
    for (var j = 0; j < el.length; j++) {
      var e = el[j];
      if (!isObj(e) || isCancelled(e) || e.asset_id != null || !isDate(e.next_due)) continue;
      out.push({ asset_id: null, event_id: e.id, place_key: e.place_key, due: e.next_due, status: dueStatus(e.next_due, today), src: 'event' });
    }
    out.sort(function (x, y) { return x.due < y.due ? -1 : x.due > y.due ? 1 : 0; });
    return out;
  }

  /* 「法定」の印（2026-11-13 代表者の指示・消防設備・エレベーター・受水槽など）。新しい列は作らず「増やした項目」で持つ:
     付け先が設備・種類が選択肢・「使わない」でない項目のどれかで「法定」（LEGAL_VALUE）を選んでいる設備だけを法定とする。
     選択肢に「法定」が残っている項目だけを見る。ほかの値（「任意」など）・文字の項目に書いた「法定」・使わないにした項目の値は数えない */
  function isLegalAsset(asset, fields) {
    if (!isObj(asset) || !isObj(asset.extra)) return false;
    var fl = Array.isArray(fields) ? fields : [];
    for (var i = 0; i < fl.length; i++) {
      var f = fl[i];
      if (!isObj(f) || f.id == null || f.target !== 'asset' || f.ftype !== 'select' || f.disabled) continue;
      if (!Array.isArray(f.options) || f.options.indexOf(LEGAL_VALUE) < 0) continue;   // 選択肢から「法定」を外した項目は数えない（設定の画面 hasLegalField_ と同じ判定・反証レビューの指摘）
      if (asset.extra[String(f.id)] === LEGAL_VALUE) return true;
    }
    return false;
  }
  /* メニューのタイルの札に残す件数（2026-11-13 代表者の指示）。予定の一覧（schedule）の status だけで数える:
     overdue＝期限切れ・soon＝今日から30日以内・legal＝期限切れのうち法定の印の設備（overdue の内数・設備に付かない予定は数えない）。
     返すのは件数と数えた日だけ（設備名・場所は入れない）。today が 年-月-日 でない時は null（今日の日付に落とさない） */
  function menuDueSummary(assets, events, fields, today) {
    if (!isDate(today)) return null;
    var al = Array.isArray(assets) ? assets : [], byId = {};
    for (var i = 0; i < al.length; i++) if (isObj(al[i]) && al[i].id != null) byId[String(al[i].id)] = al[i];
    var fd = openFindings(assets, events, today);
    /* find＝指摘が残っている設備の数・findOver＝そのうち直す期限を過ぎた数（2026-12-13 本人指示・鍵の無い前の控えはメニューが今までどおり読む） */
    var out = { v: 1, at: today, eq: true, overdue: 0, soon: 0, legal: 0, find: fd.open, findOver: fd.over };
    /* fdue＝残っている指摘の直す期限の日付だけ（設備ごとにいちばん早い日・期限の無い分は入れない・500件まで）。
       メニューが今日の日付で数え直し、画面を開いた後に期限が過ぎても赤の札にする（設備名・場所は入れない・2026-12-13 本人指示） */
    /* 年が 1000〜9999 でない日付（年を2桁で打った 0026 など）がある時は、メニューの日付の読み方で読めず札が全部消えるので、fdue を書かずに findOver に任せる */
    var fdue = fd.items.map(function (u) { return u.due; }).filter(isDate).sort();
    if (fdue.length <= 500 && fdue.every(function (x) { return /^[1-9]\d{3}-/.test(x); })) out.fdue = fdue;
    schedule(assets, events, today).forEach(function (x) {
      if (x.status === 'overdue') {
        out.overdue++;
        if (x.asset_id != null && has(byId, String(x.asset_id)) && isLegalAsset(byId[String(x.asset_id)], fields)) out.legal++;
      } else if (x.status === 'soon') out.soon++;
    });
    return out;
  }

  /* 点検の指摘（2026-12-13 本人指示・共通 DB 0211）。点検の記録に「指摘の有無・決まった語・自由記載・直す期限・直した日」を持つ。
     決まった語の一覧（固定・保存するのは code・共通 DB は英小文字 1〜20 文字・10 個まで・重なりなしだけを確かめる・語と並びは仮置き） */
  var FINDING_TAGS = [
    { code: 'repair', label: '要修理' }, { code: 'replace', label: '要交換' }, { code: 'adjust', label: '要調整' },
    { code: 'clean', label: '要清掃' }, { code: 'wear', label: '劣化' }, { code: 'broken', label: '破損' },
    { code: 'fault', label: '動作不良' }, { code: 'legal', label: '法令の基準に合わない' }, { code: 'watch', label: '経過観察' },
    { code: 'other', label: 'その他' }
  ];
  var FINDING_NOTE_MAX = 1000;
  /* 指摘の欄を出す記録の種類（点検だけ） */
  var FINDING_TYPES = ['inspection'];
  /* 保存された語の並びを、形の合う code だけ・重なりなしで返す（知らない code も消さずに残す＝後で語を減らしても前の記録を書き換えない） */
  function findingTagsOf(v) {
    var out = [];
    (Array.isArray(v) ? v : []).forEach(function (c) { if (typeof c === 'string' && /^[a-z]{1,20}$/.test(c) && out.indexOf(c) < 0 && out.length < 10) out.push(c); });
    return out;
  }
  /* 指摘が残っている記録＝取り消していない・指摘あり（true）・直した日が空 */
  function isFindingOpen(ev) { return isObj(ev) && !isCancelled(ev) && ev.finding === true && !isDate(ev.fixed_on); }
  /* 1件の指摘の状態: 'none'（書いていない・指摘なし・取り消し）／'fixed'（直した）／'over'（直す期限を過ぎた＝期限の翌日から）／'open'（残っている）。
     期限の当日はまだ期限内（仮置き） */
  function findingState(ev, today) {
    if (!isObj(ev) || isCancelled(ev) || ev.finding !== true) return 'none';
    if (isDate(ev.fixed_on)) return 'fixed';
    return isDate(ev.fix_due) && isDate(today) && ev.fix_due < today ? 'over' : 'open';
  }
  /* 指摘が残っている設備の数（メニューの札・予定のタブ・年間の計画が同じ数え方を使う）。
     ・設備ごとに1つと数える（同じ設備に残りが2件あっても1）。設備に付かない場所だけの記録は、記録ごとに1つと数える（仮置き）
     ・廃棄した設備の指摘は数えない（仮置き）。後の点検で「指摘なし」でも、前の指摘は直した日を入れるまで残す（仮置き）
     ・直す期限を過ぎた指摘が1件でもある設備は over に数える（open の内数）
     opt: {kind（事業所の種類で絞る・空は全部）, places}
     返す: {open, over, items:[{key, asset_id, place_key, over, due（いちばん早い直す期限・無ければ ''）, events:[{event_id, date, fix_due, tags, state}]}]}
     items の並びは 期限切れ → 直す期限の早い順 → 期限なし */
  function openFindings(assets, events, today, opt) {
    opt = opt || {};
    var kind = codeIn(OFFICE_KINDS, opt.kind) ? opt.kind : '';
    var byId = {}, units = {}, order = [];
    (Array.isArray(assets) ? assets : []).forEach(function (a) { if (isObj(a) && a.id != null) byId[String(a.id)] = a; });
    (Array.isArray(events) ? events : []).forEach(function (e) {
      if (!isFindingOpen(e)) return;
      var a = e.asset_id != null ? byId[String(e.asset_id)] : null;
      if (a && a.status === 'retired') return;
      if (kind && eventOffice(e, assets, opt.places) !== kind) return;
      var key = a ? 'a:' + String(a.id) : 'e:' + String(e.id);
      if (!has(units, key)) { units[key] = { key: key, asset_id: a ? a.id : null, place_key: a ? a.place_key : e.place_key, over: false, due: '', events: [] }; order.push(key); }
      var u = units[key], st = findingState(e, today);
      u.events.push({ event_id: e.id, date: effectiveDate(e) || '', fix_due: isDate(e.fix_due) ? e.fix_due : '', tags: findingTagsOf(e.finding_tags), state: st });
      if (st === 'over') u.over = true;
      if (isDate(e.fix_due) && (!u.due || e.fix_due < u.due)) u.due = e.fix_due;
    });
    var items = order.map(function (k) { return units[k]; });
    items.forEach(function (u) { u.events.sort(function (x, y) { return x.date < y.date ? 1 : x.date > y.date ? -1 : 0; }); });
    items.sort(function (x, y) {
      if (x.over !== y.over) return x.over ? -1 : 1;
      if (!!x.due !== !!y.due) return x.due ? -1 : 1;
      return x.due < y.due ? -1 : x.due > y.due ? 1 : 0;
    });
    return { open: items.length, over: items.filter(function (u) { return u.over; }).length, items: items };
  }
  /* 入力の窓の値から、保存する5つの値を作る（共通 DB の eq_finding_ok と同じ形）。
     f: {has: 'yes'|'no'|''（書かない）, tags: [code], note, fix_due, fixed_on}。etype が点検でなければ5つとも空（null）を送る
     ＝種類を点検からほかへ変えた時に、前の指摘を残さない（送らない＝今の値のまま、と区別するため null を明示する） */
  function findingFromForm(f, etype) {
    var empty = { finding: null, finding_tags: null, finding_note: null, fix_due: null, fixed_on: null };
    var errors = [];
    if (FINDING_TYPES.indexOf(etype) < 0 || !isObj(f) || (f.has !== 'yes' && f.has !== 'no')) return { value: empty, errors: errors };
    if (f.has === 'no') return { value: { finding: false, finding_tags: null, finding_note: null, fix_due: null, fixed_on: null }, errors: errors };
    var tags = [];
    /* keep: 前の記録にあった、今の一覧に無い語（後で語を減らしても前の記録を書き換えない・形は findingTagsOf と同じ） */
    var keep = findingTagsOf(f.keep);
    (Array.isArray(f.tags) ? f.tags : []).forEach(function (c) { if ((codeIn(FINDING_TAGS, c) || keep.indexOf(c) >= 0) && tags.indexOf(c) < 0) tags.push(c); });
    var note = typeof f.note === 'string' ? f.note.replace(/\s+$/, '') : '';
    if (note.length > FINDING_NOTE_MAX) errors.push('指摘の中身（自由記載）は ' + FINDING_NOTE_MAX + ' 文字までにしてください');
    if (!tags.length && !note.trim()) errors.push('指摘の中身を、決まった語か自由記載のどちらかで書いてください');
    var due = f.fix_due || '', fixed = f.fixed_on || '';
    if (due && !isDate(due)) errors.push('直す期限の日付を確かめてください');
    if (fixed && !isDate(fixed)) errors.push('直した日の日付を確かめてください');
    return {
      value: { finding: true, finding_tags: tags.length ? tags : null, finding_note: note.trim() ? note : null, fix_due: isDate(due) ? due : null, fixed_on: isDate(fixed) ? fixed : null },
      errors: errors
    };
  }
  /* 一覧・窓に出す短い文（決まった語の名前を「・」でつなぐ。無ければ自由記載の頭 30 文字） */
  function findingLabel(ev) {
    if (!isObj(ev) || ev.finding !== true) return '';
    var t = findingTagsOf(ev.finding_tags).map(function (c) { return labelOf(FINDING_TAGS, c); }).join('・');
    if (t) return t;
    var n = String(ev.finding_note || '').replace(/\s+/g, ' ').trim();
    return n.length > 30 ? n.slice(0, 30) + '…' : n;
  }

  /* 時系列の並び: 基準日の新しい順。基準日の無い記録は作った時刻（created_at）で並べ、日付のある記録の後ろに置く */
  function sortEvents(events) {
    var list = (Array.isArray(events) ? events : []).filter(isObj).slice();
    list.sort(function (a, b) {
      var da = effectiveDate(a), db = effectiveDate(b);
      if (da && !db) return -1;
      if (!da && db) return 1;
      var ka = da || String(a.created_at || ''), kb = db || String(b.created_at || '');
      if (ka !== kb) return ka < kb ? 1 : -1;
      var ca = String(a.created_at || ''), cb = String(b.created_at || '');
      return ca < cb ? 1 : ca > cb ? -1 : 0;
    });
    return list;
  }

  /* 増やした項目の定義を付け先ごとに並び順で（使わない項目も含む・並び → 名前） */
  function fieldsFor(fields, target) {
    return (Array.isArray(fields) ? fields : []).filter(function (f) { return isObj(f) && f.target === target; })
      .sort(function (a, b) { var sa = Number(a.sort) || 0, sb = Number(b.sort) || 0; return sa !== sb ? sa - sb : String(a.name) < String(b.name) ? -1 : 1; });
  }
  function sameVal(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  function emptyVal(v) { return v == null || (typeof v === 'string' && v.trim() === ''); }

  /* 増やした項目の値の確かめ（共通 DB と同じ規則）。
     extra: 画面が送る {項目の id: 値}・fields: 定義の一覧・target: 'asset'|'event'・prev: 今の保存値（新しい行は {}）。
     返す {ok, errors:[{key, msg}], value}: value は保存してよい形（空の値は鍵ごと落とす・数は数にする・使わない項目の今の値は残す） */
  function validateExtra(extra, fields, target, prev) {
    var errors = [], value = {}, defs = {};
    var p = isObj(prev) ? prev : {};
    (Array.isArray(fields) ? fields : []).forEach(function (f) { if (isObj(f) && f.id != null) defs[String(f.id)] = f; });
    var x = isObj(extra) ? extra : {};
    Object.keys(x).forEach(function (k) {
      var v = x[k], f = defs[k];
      if (!f) { errors.push({ key: k, msg: '項目の定義に無い鍵です（' + k + '）' }); return; }
      if (f.target !== target) { errors.push({ key: k, msg: '付け先の違う項目です（' + (f.name || k) + '）' }); return; }
      /* 今の保存値と同じ値は確かめ直さない（選択肢を後から外しても、入っている値のまま保存し直せる・共通 DB と同じ） */
      if (has(p, k) && sameVal(p[k], v)) { value[k] = p[k]; return; }
      if (f.disabled) {
        if (emptyVal(v) && !has(p, k)) return;
        errors.push({ key: k, msg: '「' + (f.name || k) + '」は使わない項目のため、新しい値は入れられません' });
        return;
      }
      if (emptyVal(v)) return;
      if (f.ftype === 'date') {
        if (!isDate(v)) { errors.push({ key: k, msg: '「' + (f.name || k) + '」は 年-月-日 の日付で入れてください' }); return; }
        value[k] = v;
      } else if (f.ftype === 'number') {
        var n = typeof v === 'number' ? v : (typeof v === 'string' && /^\s*-?(\d+\.?\d*|\.\d+)\s*$/.test(v) ? Number(v) : NaN);
        if (!isFinite(n)) { errors.push({ key: k, msg: '「' + (f.name || k) + '」は数で入れてください' }); return; }
        value[k] = n;
      } else if (f.ftype === 'select') {
        var opts = Array.isArray(f.options) ? f.options : [];
        if (typeof v !== 'string' || opts.indexOf(v) < 0) { errors.push({ key: k, msg: '「' + (f.name || k) + '」は選択肢から選んでください' }); return; }
        value[k] = v;
      } else if (f.ftype === 'text') {
        if (typeof v !== 'string') { errors.push({ key: k, msg: '「' + (f.name || k) + '」は文字で入れてください' }); return; }
        if (v.length > TEXT_MAX) { errors.push({ key: k, msg: '「' + (f.name || k) + '」は ' + TEXT_MAX + ' 字までです（いま ' + v.length + ' 字）' }); return; }
        value[k] = v;
      } else {
        errors.push({ key: k, msg: '項目の種類が分かりません（' + (f.name || k) + '）' });
      }
    });
    /* 使わない項目の今の値は、送られていなくても残す（項目をやめても入れた値は消さない） */
    Object.keys(p).forEach(function (k) { var f = defs[k]; if (f && f.disabled && !has(x, k)) value[k] = p[k]; });
    return { ok: errors.length === 0, errors: errors, value: value };
  }

  /* 項目の定義の確かめ（名前 1〜20字・同じ付け先で重ねない・選択肢は select の時だけ 1〜30個） */
  function validateField(row, fields) {
    var errs = [];
    if (!isObj(row)) return ['項目の中身がありません'];
    var name = typeof row.name === 'string' ? row.name.trim() : '';
    if (!name || name.length > 20) errs.push('項目の名前は 1〜20 字で入れてください');
    if (TARGETS.indexOf(row.target) < 0) errs.push('付け先を選んでください');
    if (!codeIn(FTYPES, row.ftype)) errs.push('項目の種類を選んでください');
    (Array.isArray(fields) ? fields : []).forEach(function (f) {
      if (isObj(f) && f.target === row.target && String(f.id) !== String(row.id == null ? '' : row.id) && String(f.name || '').trim() === name) errs.push('同じ名前の項目がもうあります（' + name + '）');
    });
    if (row.ftype === 'select') {
      var o = Array.isArray(row.options) ? row.options : [];
      if (o.length < 1 || o.length > 30) errs.push('選択肢は 1〜30 個にしてください');
      else if (o.some(function (s) { return typeof s !== 'string' || !s.trim(); })) errs.push('空の選択肢があります');
    }
    return errs;
  }

  /* 金額の確かめ（税込・円・0 以上の整数） */
  function parseAmount(v) {
    if (v == null || v === '') return { ok: true, value: 0 };
    var s = typeof v === 'number' ? String(v) : String(v).replace(/[,，\s円]/g, '').replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); });
    if (!/^\d+$/.test(s)) return { ok: false, value: null };
    var n = Number(s);
    if (!isFinite(n) || n > 2147483647) return { ok: false, value: null };
    return { ok: true, value: n };
  }

  /* CSV（UTF-8 の BOM 付き・改行は CRLF・RFC4180 の引用符）。
     固定の列のあとに、記録向けの増やした項目を並び順で足す（値が入っている項目は使わない項目でも列に出す） */
  var CSV_FIXED = ['基準日', '故障日', '依頼日', '対応日', '完了日', '事業所', '場所', '設備', '種類', '業者', '金額', '内容', '取り消し'];
  function csvCell(v) {
    var s = v == null ? '' : String(v);
    /* 表計算で数式として動かないよう、= + - @ タブ CR で始まる文字は先頭に ' を付ける（数の列はそのまま） */
    if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }
  function buildCsv(events, ctx) {
    ctx = ctx || {};
    var list = Array.isArray(events) ? events.filter(isObj) : [];
    var assets = Array.isArray(ctx.assets) ? ctx.assets : [], vendors = Array.isArray(ctx.vendors) ? ctx.vendors : [];
    var officeName = typeof ctx.officeName === 'function' ? ctx.officeName : function (k) { return k || ''; };
    var defs = fieldsFor(ctx.fields, 'event').filter(function (f) {
      if (!f.disabled) return true;
      for (var i = 0; i < list.length; i++) if (isObj(list[i].extra) && has(list[i].extra, String(f.id)) && !emptyVal(list[i].extra[String(f.id)])) return true;
      return false;
    });
    function nameById(arr, id) { for (var i = 0; i < arr.length; i++) if (arr[i] && arr[i].id === id) return String(arr[i].name || ''); return ''; }
    var rows = [CSV_FIXED.concat(defs.map(function (f) { return String(f.name || ''); }))];
    list.forEach(function (ev) {
      var ex = isObj(ev.extra) ? ev.extra : {};
      rows.push([
        effectiveDate(ev), dateOrEmpty(ev.found_on), dateOrEmpty(ev.requested_on), dateOrEmpty(ev.handled_on), dateOrEmpty(ev.done_on),
        officeName(eventOffice(ev, assets, ctx.places)), placeLabel(ev.place_key, ctx.places, ctx.plan), ev.asset_id != null ? nameById(assets, ev.asset_id) : '',
        labelOf(EVENT_TYPES, ev.etype), ev.vendor_id != null ? nameById(vendors, ev.vendor_id) : '', amountOf(ev), ev.body == null ? '' : String(ev.body),
        isCancelled(ev) ? '取り消し' : ''
      ].concat(defs.map(function (f) { var v = ex[String(f.id)]; return v == null ? '' : v; })));
    });
    return '﻿' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }

  /* 端末に残す UI の状態の復元（既知の値だけ・それ以外は既定へ）。
     raw = {tab, floor, filter}（端末の控えを読んだ文字列のまま）・ctx = {floors:[階キー]} */
  var FILTER_DEF = { etype: '', kind: '', place: '', vendor: '', fy: '' };
  /* ── 探す（上部の検索1つ・2026-11-03 U2）。検索語は端末に保存しない（画面のメモリだけ） ──
     検索語を正規化して語に分ける（全角・半角と大文字・小文字をそろえる・空白で区切る・10語まで・1語100字まで） */
  function normText(v) {
    var s = v == null ? '' : String(v);
    try { if (typeof s.normalize === 'function') s = s.normalize('NFKC'); } catch (e) { /* 古い環境はそのまま */ }
    return s.toLowerCase();
  }
  function queryTerms(q) {
    return normText(q).split(/\s+/).filter(Boolean).slice(0, 10).map(function (w) { return w.slice(0, 100); });
  }
  /* 文字の列のどれかに、検索語の全部の語が入っているか（語どうしは AND）。検索語が空なら常に合う */
  function matchQuery(texts, q) {
    var terms = queryTerms(q);
    if (!terms.length) return true;
    var hay = (Array.isArray(texts) ? texts : []).map(normText).join('\n');
    for (var i = 0; i < terms.length; i++) if (hay.indexOf(terms[i]) < 0) return false;
    return true;
  }
  function vendorNameOf(id, vendors) {
    if (id == null) return '';
    var list = Array.isArray(vendors) ? vendors : [];
    for (var i = 0; i < list.length; i++) if (list[i] && String(list[i].id) === String(id)) return String(list[i].name || '');
    return '';
  }
  /* 増やした項目のうち、文字と選択肢の値（日付・数は探す対象にしない） */
  function extraTexts(row, fields, target) {
    var out = [], x = isObj(row) && isObj(row.extra) ? row.extra : {};
    fieldsFor(fields, target).forEach(function (f) {
      if (f.ftype !== 'text' && f.ftype !== 'select') return;
      var v = x[String(f.id)];
      if (typeof v === 'string' && v) out.push(v);
    });
    return out;
  }
  /* 設備の探す文字: 名前・メーカー・型番・製造番号・購入先の業者名・増やした項目（文字・選択肢） */
  function assetTexts(a, ctx) {
    ctx = ctx || {};
    if (!isObj(a)) return [];
    return [a.name, a.maker, a.model, a.serial, vendorNameOf(a.vendor_id, ctx.vendors)].concat(extraTexts(a, ctx.fields, 'asset'))
      .filter(function (v) { return v != null && v !== ''; }).map(String);
  }
  /* 対応の記録の探す文字: 内容・業者名・増やした項目（文字・選択肢）・付いている設備の名前・メーカー・型番・製造番号 */
  function eventTexts(e, ctx) {
    ctx = ctx || {};
    if (!isObj(e)) return [];
    var out = [e.body, vendorNameOf(e.vendor_id, ctx.vendors)].concat(extraTexts(e, ctx.fields, 'event'));
    if (e.finding === true) { out.push(e.finding_note); findingTagsOf(e.finding_tags).forEach(function (c) { out.push(labelOf(FINDING_TAGS, c)); }); }   // 点検の指摘も探す（2026-12-13）
    if (e.asset_id != null) {
      var list = Array.isArray(ctx.assets) ? ctx.assets : [];
      for (var i = 0; i < list.length; i++) {
        var a = list[i];
        if (a && String(a.id) === String(e.asset_id)) { out.push(a.name, a.maker, a.model, a.serial); break; }
      }
    }
    return out.filter(function (v) { return v != null && v !== ''; }).map(String);
  }
  function matchAsset(a, q, ctx) { return matchQuery(assetTexts(a, ctx), q); }
  function matchEvent(e, q, ctx) { return matchQuery(eventTexts(e, ctx), q); }
  /* 予定の1行（schedule の要素）: 設備の行は設備で、設備に付かない記録の行は記録で照らす */
  function matchSchedule(x, q, ctx) {
    if (!queryTerms(q).length) return true;
    if (!isObj(x)) return false;
    ctx = ctx || {};
    var list = x.asset_id != null ? ctx.assets : ctx.events, id = x.asset_id != null ? x.asset_id : x.event_id;
    list = Array.isArray(list) ? list : [];
    for (var i = 0; i < list.length; i++) if (list[i] && String(list[i].id) === String(id)) return x.asset_id != null ? matchAsset(list[i], q, ctx) : matchEvent(list[i], q, ctx);
    return false;
  }

  /* ── 図面の印（U3）: 場所ごとに 設備の数（廃棄を除く）・期限切れの予定がある・修理中の設備がある ── */
  function placeMarks(assets, events, today) {
    var out = {};
    function at(k) { if (!has(out, k)) out[k] = { count: 0, overdue: false, repairing: false }; return out[k]; }
    (Array.isArray(assets) ? assets : []).forEach(function (a) {
      if (!isObj(a) || a.status === 'retired' || !a.place_key) return;
      var m = at(String(a.place_key));
      m.count++;
      if (a.status === 'repairing') m.repairing = true;
    });
    schedule(assets, events, today).forEach(function (x) { if (x.status === 'overdue' && x.place_key) at(String(x.place_key)).overdue = true; });
    return out;
  }
  /* 階の切替ボタンの名前: 間取りの title から「N階」を抜けたら「N階」、抜けなければ title のまま（title が無ければ鍵） */
  function floorLabel(title, key) {
    var s = title == null || title === '' ? String(key == null ? '' : key) : String(title);
    var n = s;
    try { if (typeof n.normalize === 'function') n = n.normalize('NFKC'); } catch (e) { /* そのまま */ }
    var m = /(\d+)\s*階/.exec(n);
    return m ? String(Number(m[1])) + '階' : s;
  }

  /* ── 設備のカルテ（U7） ── */
  /* 日付まであと何日か（今日 = 0・過ぎたら負）。日付でなければ null */
  function daysUntil(date, today) {
    if (!isDate(date)) return null;
    var t = isDate(today) ? today : todayJST();
    var a = DATE_RE.exec(date), b = DATE_RE.exec(t);
    return Math.round((Date.UTC(+a[1], +a[2] - 1, +a[3]) - Date.UTC(+b[1], +b[2] - 1, +b[3])) / 86400000);
  }
  /* 設備1件の対応の記録（新しい順・取り消しも印つきで含む）と累計費用（取り消しを除く） */
  function assetHistory(asset, events) {
    var id = isObj(asset) ? asset.id : null;
    var list = sortEvents((Array.isArray(events) ? events : []).filter(function (e) { return isObj(e) && id != null && e.asset_id != null && String(e.asset_id) === String(id); }));
    var total = { count: 0, amount: 0 };
    list.forEach(function (e) { if (!isCancelled(e)) { total.count++; total.amount += amountOf(e); } });
    return { events: list, total: total };
  }

  /* ── 添付（写真・PDF・2026-12-06 本人指示「点検・修理の記録に写真（PDF・画像）を添えられるように・1件10MBまで」） ──
     置き場（Storage の非公開の eq-files）が受けるのは JPEG・PNG・PDF・1件 10MB まで（共通 DB 0061 と同じ決まり）。
     画面は送る前にこの判定で振り分ける:
       keep   … そのまま送る（JPEG・PNG は 3MB まで・PDF は 10MB まで）
       shrink … 写真を端末の中で縮めて JPEG にしてから送る（3MB を超える JPEG・PNG、HEIC・WebP など置き場が受けない写真）
       reject … 送らない（PDF の 10MB 超え・写真でも PDF でもない・空のファイル）。reason は職員に出す文
     縮めるのは長い辺 IMG_MAX_SIDE まで・JPEG の質 0.85（領収書の字が読める大きさ・仮置き） */
  var FILE_MAX = 10485760;
  var IMG_KEEP_MAX = 3145728;
  var IMG_MAX_SIDE = 2560;
  var FILE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' };
  var EXT_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp' };
  function fileTypeOf(f) {
    var t = f && typeof f === 'object' ? String(f.type || '').toLowerCase() : '';
    if (t === 'image/jpg' || t === 'image/pjpeg') t = 'image/jpeg';
    if (t) return t;
    var m = /\.([A-Za-z0-9]{1,5})$/.exec(String(f && f.name || ''));
    return m && has(EXT_TYPES, m[1].toLowerCase()) ? EXT_TYPES[m[1].toLowerCase()] : '';
  }
  function fileUploadPlan(f) {
    var type = fileTypeOf(f), size = Number(f && f.size);
    if (!(size > 0)) return { action: 'reject', type: type, reason: '空のファイルは付けられません' };
    if (type === 'application/pdf') return size <= FILE_MAX ? { action: 'keep', type: type } : { action: 'reject', type: type, reason: 'PDF は 10MB までです' };
    if (type === 'image/jpeg' || type === 'image/png') return size <= IMG_KEEP_MAX ? { action: 'keep', type: type } : { action: 'shrink', type: type };
    if (/^image\//.test(type)) return { action: 'shrink', type: type };
    return { action: 'reject', type: type, reason: 'JPEG・PNG・PDF と写真だけ付けられます' };
  }
  /* 縮めた後の大きさ（長い辺を max に・小さい物は大きくしない・整数） */
  function shrinkSize(w, h, max) {
    w = Math.floor(Number(w)); h = Math.floor(Number(h)); max = Math.floor(Number(max)) || IMG_MAX_SIDE;
    if (!(w > 0) || !(h > 0)) return null;
    var r = Math.min(1, max / Math.max(w, h));
    return { w: Math.max(1, Math.round(w * r)), h: Math.max(1, Math.round(h * r)) };
  }
  /* 縮めて JPEG にした時の名前（拡張子を .jpg に替える・200字まで） */
  function jpegName(name) {
    var s = String(name == null ? '' : name).replace(/[\u0000-\u001f]/g, '').trim();
    s = s.replace(/\.[A-Za-z0-9]{1,5}$/, '');
    return (s || '写真').slice(0, 196) + '.jpg';
  }
  /* ファイルの大きさを読みやすく（1KB 未満も 1KB・1MB 以上は小数1桁） */
  function sizeLabel(n) {
    n = Number(n);
    if (!(n > 0)) return '0KB';
    if (n < 1048576) return Math.max(1, Math.ceil(n / 1024)) + 'KB';
    return (Math.round(n / 104857.6) / 10).toFixed(1) + 'MB';
  }
  /* 台帳の行（{event_id}）から記録ごとの添付の数 {記録の id: 件数} */
  function fileCounts(rows) {
    var out = {};
    (Array.isArray(rows) ? rows : []).forEach(function (r) { if (isObj(r) && r.event_id != null) { var k = String(r.event_id); out[k] = (out[k] || 0) + 1; } });
    return out;
  }
  /* 画面の上の「いまの状況」（期限切れ・30日以内・修理中・使用中の設備・今年度の費用と件数） */
  function overview(assets, events, today) {
    var t = isDate(today) ? today : todayJST();
    var sc = schedule(assets, events, t), out = { overdue: 0, soon: 0, repairing: 0, active: 0, fy: fiscalYearOf(t), fyAmount: 0, fyCount: 0 };
    sc.forEach(function (x) { if (x.status === 'overdue') out.overdue++; else if (x.status === 'soon') out.soon++; });
    (Array.isArray(assets) ? assets : []).forEach(function (a) { if (!isObj(a) || a.status === 'retired') return; out.active++; if (a.status === 'repairing') out.repairing++; });
    var s = summarize(events, out.fy, {});
    out.fyAmount = s.total.amount; out.fyCount = s.total.count;
    return out;
  }

  function restoreUiState(raw, ctx) {
    raw = isObj(raw) ? raw : {};
    var floors = (ctx && Array.isArray(ctx.floors)) ? ctx.floors : [];
    var tab = TABS.indexOf(raw.tab) >= 0 ? raw.tab : 'map';
    var floor = (typeof raw.floor === 'string' && floors.indexOf(raw.floor) >= 0) ? raw.floor : (floors[0] || '');
    var f = {};
    var src = raw.filter;
    if (typeof src === 'string') { try { src = JSON.parse(src); } catch (e) { src = null; } }
    src = isObj(src) ? src : {};
    f.etype = codeIn(EVENT_TYPES, src.etype) ? src.etype : '';
    f.kind = codeIn(OFFICE_KINDS, src.kind) ? src.kind : '';
    f.place = (typeof src.place === 'string' && /^(?:(?:room|place):[^\u0000-\u001f]{1,60}|area:(?:[A-Za-z0-9_-]{1,20}:)?[^\u0000-\u001f]{1,60})$/.test(src.place)) ? src.place : '';
    f.vendor = (typeof src.vendor === 'string' && ID_RE.test(src.vendor)) ? src.vendor : '';
    f.fy = (typeof src.fy === 'string' && /^(20\d\d)$/.test(src.fy)) ? src.fy : '';
    return { tab: tab, floor: floor, filter: f };
  }

  /* 添付の保管期間（2026-12-08 本人指示）: 設備を廃棄してから何年（1〜30）。'' は「決めない」。形が違えば null */
  var KEEP_YEARS_MAX = 30;
  function keepYearsOf(v) {
    if (v === null || v === undefined || v === '') return '';
    var s = String(v).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).trim();
    if (s === '') return '';
    if (!/^\d{1,2}$/.test(s)) return null;
    var n = Number(s);
    return n >= 1 && n <= KEEP_YEARS_MAX ? n : null;
  }
  /* 保管期間を過ぎた添付の一覧（共通 DB 0190 の eq_file_retain_list の答え）を、画面で使う形に確かめる。
     置き場の名前は台帳と同じ形（事業者/記録/添付.jpg|png|pdf）だけ。形の違う行は出さず、数を bad に足す（黙って消す候補にしない）。
     答え自体の形が違えば null */
  var OBJ_KEY_RE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|pdf)$/;
  function retainRows(d) {
    if (!isObj(d) || d.ok !== true || !Array.isArray(d.files)) return null;
    var years = d.years === null || d.years === undefined ? '' : keepYearsOf(d.years);
    if (years === null) return null;
    var undated = Number(d.undated);
    var total = Number(d.total);
    var out = { years: years, files: [], bad: 0, undated: isFinite(undated) && undated >= 0 ? Math.floor(undated) : 0, total: 0 };
    d.files.forEach(function (f) {
      if (!isObj(f) || f.id == null || typeof f.object_key !== 'string' || !OBJ_KEY_RE.test(f.object_key) ||
          typeof f.rev !== 'number' || !isFinite(f.rev) || !isDate(f.retired_on) || !isDate(f.until)) { out.bad++; return; }
      out.files.push({ id: String(f.id), rev: f.rev, name: String(f.name == null ? '' : f.name), size: Number(f.size) || 0,
        mime: String(f.mime || ''), object_key: f.object_key, event_id: f.event_id == null ? null : String(f.event_id), asset_id: f.asset_id == null ? null : String(f.asset_id),
        asset_name: String(f.asset_name == null ? '' : f.asset_name), retired_on: f.retired_on, until: f.until,
        added_on: isDate(f.added_on) ? f.added_on : '' });
    });
    /* total: 期限を過ぎた添付の全部の数（一覧は500件まで）。無い・崩れている時は一覧の数（前の答えの形） */
    out.total = isFinite(total) && total >= out.files.length + out.bad ? Math.floor(total) : out.files.length + out.bad;
    return out;
  }

  /* ── 年間の計画（2026-12-12 本人指示・文と見込みの出し方は仮置き） ──
     耐用年数（共通 DB 0197 の eq_settings.life_years）: 設備の種類のコード → { years: 1〜100, basis: 根拠の資料（500 文字まで） }。
     書いていない種類は「決めていない」。 */
  var LIFE_YEARS_MAX = 100, LIFE_BASIS_MAX = 500, LIFE_KEY_RE = /^[a-z]{1,20}$/;
  /* 年数の入力（全角の数字も読む）: 1〜100 の整数 → 数・空 → ''・ほか → null */
  function lifeYearsOf(v) {
    if (v === null || v === undefined || v === '') return '';
    var s = String(v).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).trim();
    if (s === '') return '';
    if (!/^\d{1,3}$/.test(s)) return null;
    var n = Number(s);
    return n >= 1 && n <= LIFE_YEARS_MAX ? n : null;
  }
  /* 共通 DB の答えの耐用年数を守りの形にする（形の違う種類は捨てる・知らない種類のコードでも形が合えば残す＝保存で消さない） */
  function normLife(d) {
    var out = {};
    if (!isObj(d)) return out;
    Object.keys(d).forEach(function (k) {
      var v = d[k];
      if (!LIFE_KEY_RE.test(k) || !isObj(v)) return;
      var y = v.years;
      if (typeof y !== 'number' || Math.floor(y) !== y || y < 1 || y > LIFE_YEARS_MAX) return;
      var b = v.basis == null ? '' : String(v.basis);
      out[k] = { years: y, basis: b.length > LIFE_BASIS_MAX ? b.slice(0, LIFE_BASIS_MAX) : b };
    });
    return out;
  }
  /* 設定の画面の入力 rows [{code, years, basis}] と今の値 cur から、保存する表を作る（共通 DB の eq_life_put と同じ規則）。
     年数も根拠も空の種類は書かない（決めていない）。根拠だけで年数が空・範囲外・根拠が長すぎる時は errors に入れる。
     画面に無い種類（cur にあって rows に無いコード）は今の値のまま残す */
  function lifeFromForm(rows, cur) {
    var value = {}, errors = [], seen = {};
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!isObj(r) || !LIFE_KEY_RE.test(String(r.code || ''))) return;
      var code = String(r.code), name = labelOf(CATEGORIES, code);
      seen[code] = 1;
      var y = lifeYearsOf(r.years), b = String(r.basis == null ? '' : r.basis).replace(/\r\n?/g, '\n').trim();
      if (y === '' && b === '') return;
      if (y === null || y === '') { errors.push({ code: code, msg: name + 'の耐用年数は 1〜' + LIFE_YEARS_MAX + ' の年数で入れてください' + (y === '' ? '（根拠の資料だけは残せません）' : '') }); return; }
      if (b.length > LIFE_BASIS_MAX) { errors.push({ code: code, msg: name + 'の根拠の資料は ' + LIFE_BASIS_MAX + ' 文字までにしてください' }); return; }
      value[code] = { years: y, basis: b };
    });
    var c = normLife(cur);
    Object.keys(c).forEach(function (k) { if (!seen[k]) value[k] = c[k]; });
    if (Object.keys(value).length > 30) errors.push({ code: '', msg: '耐用年数を決められるのは 30 種類までです' });
    return { value: value, errors: errors };
  }
  /* 月を足す（月末は丸める・回数の上限なし）。日付でなければ空 */
  function addMonths(base, n) {
    if (!isDate(base) || typeof n !== 'number' || !isFinite(n) || Math.floor(n) !== n) return '';
    var m = DATE_RE.exec(base), t = (+m[1]) * 12 + (+m[2] - 1) + n;
    if (t < 0) return '';
    var y = Math.floor(t / 12), mo = t % 12, last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    return y + '-' + pad2(mo + 1) + '-' + pad2(Math.min(+m[3], last));
  }
  /* 設備の更新の目安の日（購入日 + 耐用年数）。購入日・年数が無ければ空 */
  function renewDate(asset, life) {
    if (!isObj(asset) || !isDate(asset.bought_on)) return '';
    var l = normLife(life)[String(asset.category || '')];
    return l ? addMonths(asset.bought_on, l.years * 12) : '';
  }
  var INSPECT_TYPES = ['inspection', 'cleaning'];
  /* 年間の計画: 年度 fy（4月〜翌3月）の、
       months  … 12 か月 [{ym, month, plan:[{asset_id, event_id, place_key, date}], done:[{event_id, asset_id, place_key, date, etype}],
                 estInspect, estRenew, estRepair, est, act, actCount, noPrice}]
                 plan は点検・清掃の予定（予定の一覧 schedule の次回予定日から、周期ごとに年度の終わりまで）、done はその月に行った点検・清掃の記録
       carry   … 年度の始まりより前の予定日のまま残っている予定（期限切れのまま）[{asset_id, event_id, place_key, due}]
       renew   … 更新が近い設備 [{asset_id, until, years, basis, price, status: 'over'（年度より前に過ぎた）| 'this'（この年度）| 'next'（来年度）}]
       noBought … 耐用年数を決めた種類なのに購入日の無い設備の数（更新の目安を出せない）
       noLife  … 使っている設備があるのに耐用年数を決めていない種類のコード
       total   … {estInspect, estRenew, estRepair, est, act, actCount, prevRepair, overPrice}
     見込みの出し方（仮置き）: 点検・清掃 = その設備のいちばん新しい点検・清掃の記録の金額（金額の無い予定は noPrice に数える）／
       更新 = この年度に目安の来る設備の購入金額（目安の月に置く）／修理 = 前の年度の修理・交換の実績の合計を 12 か月に割る（端数は3月）。
     実績 = その月の取り消していない記録の金額の合計（費用のタブと同じ基準日・同じ数え方）。
     opt: {life, today, kind（事業所の種類で絞る・空は全部）, places} */
  function annualPlan(assets, events, fy, opt) {
    opt = opt || {};
    var year = Number(fy);
    if (!isFinite(year) || Math.floor(year) !== year || year < 2000 || year > 2200) return null;
    var start = year + '-04-01', end = (year + 1) + '-03-31', nextEnd = (year + 2) + '-03-31';
    var today = isDate(opt.today) ? opt.today : todayJST();
    var life = normLife(opt.life), kind = codeIn(OFFICE_KINDS, opt.kind) ? opt.kind : '', places = opt.places;
    var al = (Array.isArray(assets) ? assets : []).filter(function (a) { return isObj(a) && a.id != null && (!kind || a.kind === kind); });
    var el = (Array.isArray(events) ? events : []).filter(function (e) { return isObj(e) && !isCancelled(e) && (!kind || eventOffice(e, assets, places) === kind); });
    var live = al.filter(function (a) { return a.status !== 'retired'; });
    var byId = {};
    al.forEach(function (a) { byId[String(a.id)] = a; });
    var months = [];
    for (var i = 0; i < 12; i++) {
      var ym = addMonths(start, i).slice(0, 7);
      months.push({ ym: ym, month: +ym.slice(5, 7), plan: [], done: [], estInspect: 0, estRenew: 0, estRepair: 0, est: 0, act: 0, actCount: 0, noPrice: 0 });
    }
    function monthOf(d) { if (!isDate(d) || d < start || d > end) return null; var k = (+d.slice(0, 4) - year) * 12 + (+d.slice(5, 7)) - 4; return months[k] || null; }
    /* その設備のいちばん新しい点検・清掃の金額（0 より大きい物） */
    function lastInspectPrice(id) {
      var best = '', amt = 0;
      el.forEach(function (e) {
        if (e.asset_id !== id || INSPECT_TYPES.indexOf(e.etype) < 0) return;
        var d = effectiveDate(e), a = amountOf(e);
        if (d && a > 0 && d > best) { best = d; amt = a; }
      });
      return amt;
    }
    var carry = [];
    /* 点検・清掃の予定（予定の一覧と同じ次回予定日を起点に、周期で年度の終わりまで） */
    schedule(live, el, today).forEach(function (x) {
      var a = x.asset_id != null ? byId[String(x.asset_id)] : null;
      if (x.asset_id == null && kind && placeKind(x.place_key, places) !== kind) return;
      var cyc = a ? Number(a.cycle_months) : NaN;
      cyc = isFinite(cyc) && Math.floor(cyc) === cyc && cyc >= 1 && cyc <= 120 ? cyc : 0;
      var price = a ? lastInspectPrice(a.id) : 0;
      /* 年度の前から残る＝年度の始まりより前で、しかも今日の時点で過ぎている予定だけ（来年度を選んだ時、まだ期限前の予定を残りに数えない・反証レビュー 2026-12-12） */
      if (x.due < start && (!today || x.due < today)) carry.push({ asset_id: x.asset_id, event_id: x.event_id == null ? null : x.event_id, place_key: x.place_key, due: x.due });
      var d = x.due, n = 0;
      if (d < start && cyc) { while (d < start && n < 2000) { n++; d = addMonths(x.due, n * cyc); } }
      while (d && d <= end) {
        var m = monthOf(d);
        if (m) {
          m.plan.push({ asset_id: x.asset_id, event_id: x.event_id == null ? null : x.event_id, place_key: x.place_key, date: d });
          if (price > 0) m.estInspect += price; else m.noPrice++;
        }
        if (!cyc) break;
        n++; d = addMonths(x.due, n * cyc);
      }
    });
    /* 行った点検・清掃と、月ごとの実績・前の年度の修理 */
    var prevRepair = 0, pStart = (year - 1) + '-04-01', pEnd = year + '-03-31';
    el.forEach(function (e) {
      var d = effectiveDate(e);
      if (!d) return;
      if ((e.etype === 'repair' || e.etype === 'replace') && d >= pStart && d <= pEnd) prevRepair += amountOf(e);
      var m = monthOf(d);
      if (!m) return;
      m.act += amountOf(e); m.actCount++;
      if (INSPECT_TYPES.indexOf(e.etype) >= 0) m.done.push({ event_id: e.id, asset_id: e.asset_id == null ? null : e.asset_id, place_key: e.place_key, date: d, etype: e.etype });
    });
    var per = Math.floor(prevRepair / 12);
    months.forEach(function (m, k) { m.estRepair = k === 11 ? prevRepair - per * 11 : per; });
    /* 更新が近い設備 */
    var renew = [], noBought = 0, noLifeMap = {}, overPrice = 0;
    live.forEach(function (a) {
      var c = String(a.category || ''), l = life[c];
      if (!l) { noLifeMap[c] = 1; return; }
      if (!isDate(a.bought_on)) { noBought++; return; }
      var until = addMonths(a.bought_on, l.years * 12);
      if (!until || until > nextEnd) return;
      var st = until < start ? 'over' : until <= end ? 'this' : 'next';
      var price = Math.max(0, Math.floor(Number(a.price)) || 0);
      renew.push({ asset_id: a.id, until: until, years: l.years, basis: l.basis, price: price, status: st });
      if (st === 'this') monthOf(until).estRenew += price;
      else if (st === 'over') overPrice += price;
    });
    renew.sort(function (x, y) { return x.until < y.until ? -1 : x.until > y.until ? 1 : 0; });
    var total = { estInspect: 0, estRenew: 0, estRepair: prevRepair, est: 0, act: 0, actCount: 0, prevRepair: prevRepair, overPrice: overPrice, noPrice: 0, plan: 0, done: 0 };
    months.forEach(function (m) {
      m.plan.sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : 0; });
      m.done.sort(function (x, y) { return x.date < y.date ? -1 : x.date > y.date ? 1 : 0; });
      m.est = m.estInspect + m.estRenew + m.estRepair;
      total.estInspect += m.estInspect; total.estRenew += m.estRenew; total.est += m.est;
      total.act += m.act; total.actCount += m.actCount; total.noPrice += m.noPrice; total.plan += m.plan.length; total.done += m.done.length;
    });
    var noLife = CATEGORIES.map(function (c) { return c.code; }).filter(function (c) { return noLifeMap[c]; });
    Object.keys(noLifeMap).forEach(function (c) { if (noLife.indexOf(c) < 0) noLife.push(c); });
    /* 指摘の残り（2026-12-13 本人指示）: 年度に関わらず今日の時点で残っている数（事業所の絞りに従う）。紙の見出しの下と画面に出す */
    var fd = openFindings(assets, events, today, { kind: kind, places: places });
    /* 更新を考える（2026-12-14 本人指示）: 年度に関わらず今日から3年前まで（事業所の絞りに従う）。紙と画面で同じ一覧 */
    return { fy: year, start: start, end: end, months: months, carry: carry, renew: renew, noBought: noBought, noLife: noLife, total: total,
      findings: { open: fd.open, over: fd.over }, rethink: rethinkList(assets, events, today, { kind: kind }) };
  }

  /* ── 更新を考える（2026-12-14 本人指示・3年・50%・3回・見込みの費用＝購入金額は仮置き） ──
     設備ごとに、今日から 3 年前の同じ日〜今日（基準日で数える・日付の無い記録と取り消した記録は数えない）の
       指摘の数（点検の「指摘あり」の記録の数・直した指摘も数える）・修繕の回数と費用（修理・交換の記録・年間の計画の修理の見込みと同じ組）を数え、
       (1) 修繕の費用の合計が更新の見込みの費用の 50% を超えた（ちょうど 50% は入れない）
       (2) 同じ指摘（決まった語の同じ符号）が 3 回以上
     のどちらかに当たる設備を「更新を考える」の一覧にする。自由記載だけの指摘は指摘の数には入るが「同じ指摘」には数えない。
     更新の見込みの費用は、今は設備の購入金額（年間の計画の「見込み：更新」と同じ）。入っていない・0 の設備は (1) を確かめず noCost に数える（(2) では一覧に入る）。
     数えるのは廃棄していない設備だけ（設備の無い場所だけの記録は数えない）。opt: {kind（事業所の種類で絞る・空は全部）}
     返す: {from, to, rows:[設備ごとの数・全部], items:[一覧に入る設備], noCost:台数, noCostIds} */
  var RETHINK_YEARS = 3, RETHINK_SAME = 3, RETHINK_REPAIR_TYPES = ['repair', 'replace'];
  /* 更新の見込みの費用（今は購入金額・入っていない・0・形の違う値は 0）。別の欄を作った時はここだけを直す */
  function renewCostOf(asset) {
    var n = Number(isObj(asset) ? asset.price : NaN);
    return isFinite(n) && n > 0 ? Math.floor(n) : 0;
  }
  /* 割合の短い文（切り捨てで 50 になっても、50% を超えて一覧に入った設備は「50%超」と書く＝ちょうど 50% と見分ける・反証レビュー 2026-12-14） */
  function rethinkRatioText(r) {
    if (!isObj(r) || r.ratio == null) return '';
    return r.overCost && r.ratio <= 50 ? '50%超' : r.ratio + '%';
  }
  function rethinkList(assets, events, today, opt) {
    opt = opt || {};
    var t = isDate(today) ? today : todayJST(), from = addMonths(t, -RETHINK_YEARS * 12);
    var kind = codeIn(OFFICE_KINDS, opt.kind) ? opt.kind : '';
    var rows = [], byId = {};
    (Array.isArray(assets) ? assets : []).forEach(function (a) {
      if (!isObj(a) || a.id == null || a.status === 'retired' || (kind && a.kind !== kind)) return;
      var k = String(a.id);
      if (has(byId, k)) return;
      var r = { asset_id: a.id, findCount: 0, tags: {}, repairCount: 0, repairSum: 0, cost: renewCostOf(a), ratio: null, overCost: false, same: [] };
      byId[k] = r; rows.push(r);
    });
    (Array.isArray(events) ? events : []).forEach(function (e) {
      if (!isObj(e) || isCancelled(e) || e.asset_id == null) return;
      var r = byId[String(e.asset_id)], d = effectiveDate(e);
      if (!r || !d || d < from || d > t) return;
      if (e.finding === true) { r.findCount++; findingTagsOf(e.finding_tags).forEach(function (c) { r.tags[c] = (r.tags[c] || 0) + 1; }); }
      if (RETHINK_REPAIR_TYPES.indexOf(e.etype) >= 0) { r.repairCount++; r.repairSum += amountOf(e); }
    });
    var items = [], noCostIds = [];
    rows.forEach(function (r) {
      if (r.cost > 0) { r.ratio = Math.floor(r.repairSum * 100 / r.cost); r.overCost = r.repairSum * 2 > r.cost; }
      else noCostIds.push(r.asset_id);
      Object.keys(r.tags).forEach(function (c) { if (r.tags[c] >= RETHINK_SAME) r.same.push({ code: c, count: r.tags[c] }); });
      r.same.sort(function (x, y) { return y.count - x.count || (x.code < y.code ? -1 : x.code > y.code ? 1 : 0); });
      if (r.overCost || r.same.length) items.push(r);
    });
    /* 並び: 両方に当たる → 費用の割合の大きい順（費用の無い設備は後）→ 同じ指摘の多い順 */
    items.sort(function (x, y) {
      var bx = x.overCost && x.same.length ? 1 : 0, by = y.overCost && y.same.length ? 1 : 0;
      if (bx !== by) return by - bx;
      var rx = x.ratio == null ? -1 : x.ratio, ry = y.ratio == null ? -1 : y.ratio;
      if (rx !== ry) return ry - rx;
      return (y.same[0] ? y.same[0].count : 0) - (x.same[0] ? x.same[0].count : 0);
    });
    return { from: from, to: t, years: RETHINK_YEARS, rows: rows, items: items, noCost: noCostIds.length, noCostIds: noCostIds };
  }

  /* ── 来年度の更新の予算案（2026-12-15 本人指示・急ぐ順の決め方・月の置き方・影響の持たせ方・文は仮置き） ──
     来年度＝今日の年度の次の年度（4月〜翌3月）。予算案に入れる設備は、廃棄していない設備のうち
       (1) 耐用年数から出した更新の目安が来年度の終わりまでに来る（来年度の中・来年度の前に過ぎる）設備（annualPlan の renew の over・this）
       (2)「更新を考える」の一覧（rethinkList・今日から3年）に入っている設備
     のどちらか（両方に当たる設備は1行）。数え方は全部ここで決め、画面は数えない。
     見込みの費用＝更新の見込みの費用（renewCostOf・今は購入金額）。入っていない・0 の設備は合計に入れず noCost に数える。
     置く月: 目安が来年度の中にある設備はその月・来年度の前に過ぎる設備と目安の無い（「更新を考える」だけの）設備は来年度の4月（仮置き）。
     急ぐ順（仮置き）: 安全の理由がある → 止まった時の影響（大 → 中 → 小 → 決めていない）→ 修繕費の割合の大きい順（割合の無い設備は後）
       → 置く月の早い順 → 設備の番号。
     安全の理由＝「法定」の印の設備（isLegalAsset）／直していない指摘に「法令の基準に合わない」「破損」「動作不良」がある／直す期限を過ぎた指摘がある。
     止まった時の影響＝設備に付ける選択肢の項目（増やした項目）で IMPACTS の値（影響大・影響中・影響小）を選んだもの（「法定」の印と同じ持たせ方・新しい列は作らない）。
     修繕費の割合＝今日から3年の修理・交換の費用の合計 ÷ 更新の見込みの費用（rethinkList と同じ数）。
     補助金の候補＝施設情報の equipSubsidies（subsidiesOf で読む）のうち、締め切りが今日以後で、対象の種類に設備の種類が入っている物の名前（決め打ちしない）。
     月ごとの支出の見込み＝更新（上の置き方）・点検・清掃と修理（来年度の annualPlan の見込みと同じ。annualPlan の更新の見込みは使わない＝二重に数えない）。
     opt: {life, today, kind（事業所の種類で絞る・空は全部）, places, fields, subsidies（施設情報の equipSubsidies の生の値）} */
  var IMPACTS = [{ code: 'high', value: '影響大', label: '大', rank: 3 }, { code: 'mid', value: '影響中', label: '中', rank: 2 }, { code: 'low', value: '影響小', label: '小', rank: 1 }];
  var SAFETY_TAGS = ['legal', 'broken', 'fault'];
  var SUBSIDY_MAX = 30, SUBSIDY_NAME_MAX = 60, SUBSIDY_NOTE_MAX = 200;
  /* 設備の止まった時の影響（IMPACTS の1つ・決めていなければ null）。使わない項目・選択肢から外した値は数えない（isLegalAsset と同じ読み方） */
  function impactOf(asset, fields) {
    if (!isObj(asset) || !isObj(asset.extra)) return null;
    var fl = Array.isArray(fields) ? fields : [];
    for (var i = 0; i < fl.length; i++) {
      var f = fl[i];
      if (!isObj(f) || f.id == null || f.target !== 'asset' || f.ftype !== 'select' || f.disabled || !Array.isArray(f.options)) continue;
      var v = asset.extra[String(f.id)];
      if (f.options.indexOf(v) < 0) continue;
      for (var k = 0; k < IMPACTS.length; k++) if (IMPACTS[k].value === v) return IMPACTS[k];
    }
    return null;
  }
  /* 施設情報の equipSubsidies を読む: { items: [{ name（1〜60字）, deadline（年-月-日）, categories（設備の種類の符号の並び・1つ以上）, url（https:// ・任意）, note（200字まで・任意） }] }（30件まで）。
     崩れた候補は items に入れず bad に「どこ・なぜ」だけを入れる（値は出さない）。書いていない（null・undefined）時は items も bad も空。
     締め切りが today より前の候補は expired の印を付けて残す（当てはめない）。貼る前の確かめ（check/facility-secret-check.mjs）も同じ関数を使う */
  function subsidiesOf(sec, today) {
    var out = { items: [], bad: [] };
    if (sec === null || sec === undefined) return out;
    function bad(where, why) { out.bad.push({ where: 'equipSubsidies' + where, why: why }); }
    if (!isObj(sec)) { bad('', '{ } のかたまりではありません（書かない時は equipSubsidies ごと消してください）'); return out; }
    Object.keys(sec).forEach(function (k) { if (k !== 'items') bad('.' + k, '知らない項目です（items だけを書きます）'); });
    if (!Array.isArray(sec.items)) { bad('.items', '一覧（[ ]）ではありません'); return out; }
    if (sec.items.length > SUBSIDY_MAX) { bad('.items', SUBSIDY_MAX + '件までです'); return out; }
    var t = isDate(today) ? today : todayJST(), names = {};
    sec.items.forEach(function (s, i) {
      var w = '.items[' + i + ']';
      if (!isObj(s)) { bad(w, '{ } のかたまりではありません'); return; }
      var why = [];
      var nm = typeof s.name === 'string' ? s.name.trim() : '';
      if (!nm || nm.length > SUBSIDY_NAME_MAX || /[<>\r\n]/.test(nm)) why.push('name は1〜' + SUBSIDY_NAME_MAX + '字（< > と改行は使えない）');
      else if (has(names, nm)) why.push('同じ name の候補が2つあります');
      if (!isDate(s.deadline)) why.push('deadline（締め切り）は 年-月-日（例 2027-05-31）で書く');
      var cats = Array.isArray(s.categories) ? s.categories : null;
      if (!cats || !cats.length || cats.length > CATEGORIES.length || !cats.every(function (c) { return codeIn(CATEGORIES, c); }))
        why.push('categories（対象の設備の種類）は ' + CATEGORIES.map(function (c) { return c.code; }).join('・') + ' から1つ以上の並び');
      if (s.url !== undefined && (typeof s.url !== 'string' || !/^https:\/\/[^\s<>"']+$/.test(s.url))) why.push('url は https:// で始まる住所');
      if (s.note !== undefined && (typeof s.note !== 'string' || s.note.length > SUBSIDY_NOTE_MAX || /[<>]/.test(s.note))) why.push('note は' + SUBSIDY_NOTE_MAX + '字まで（< > は使えない）');
      Object.keys(s).forEach(function (k) { if (['name', 'deadline', 'categories', 'url', 'note'].indexOf(k) < 0) why.push('知らない項目 ' + k); });
      if (why.length) { bad(w, why.join('・')); return; }
      names[nm] = 1;
      var uniq = [];
      cats.forEach(function (c) { if (uniq.indexOf(c) < 0) uniq.push(c); });
      out.items.push({ name: nm, deadline: s.deadline, categories: uniq, url: s.url || '', note: s.note || '', expired: s.deadline < t });
    });
    out.items.sort(function (x, y) { return x.deadline < y.deadline ? -1 : x.deadline > y.deadline ? 1 : x.name < y.name ? -1 : 1; });
    return out;
  }
  function budgetPlan(assets, events, opt) {
    opt = opt || {};
    var today = isDate(opt.today) ? opt.today : todayJST(), fy = fiscalYearOf(today) + 1;
    var kind = codeIn(OFFICE_KINDS, opt.kind) ? opt.kind : '';
    var P = annualPlan(assets, events, fy, { life: opt.life, today: today, kind: kind, places: opt.places });
    if (!P) return null;
    var byId = {};
    (Array.isArray(assets) ? assets : []).forEach(function (a) { if (isObj(a) && a.id != null && !has(byId, String(a.id))) byId[String(a.id)] = a; });
    var R = P.rethink, rowOf = {};
    R.rows.forEach(function (r) { rowOf[String(r.asset_id)] = r; });
    /* 指摘は事業所で絞らず設備の番号だけで引く（記録の事業所は保存した時の設備の事業所で、設備の事業所を後で変えると絞りで落ちるため） */
    var fd = openFindings(assets, events, today, { places: opt.places }), findOf = {};
    fd.items.forEach(function (u) { if (u.asset_id != null) findOf[String(u.asset_id)] = u; });
    var sub = subsidiesOf(opt.subsidies, today), live = sub.items.filter(function (s) { return !s.expired; });
    var cand = {}, order = [];
    function add(id, k, v) {
      var key = String(id), a = byId[key];
      if (!a || a.status === 'retired') return;
      if (!has(cand, key)) { cand[key] = { asset: a, renew: null, rethink: false }; order.push(key); }
      cand[key][k] = v;
    }
    P.renew.forEach(function (x) { if (x.status === 'over' || x.status === 'this') add(x.asset_id, 'renew', x); });
    R.items.forEach(function (r) { add(r.asset_id, 'rethink', true); });
    var startYm = P.start.slice(0, 7);
    var items = order.map(function (key) {
      var c = cand[key], a = c.asset, r = rowOf[key] || null, u = findOf[key] || null;
      var ym = c.renew && c.renew.status === 'this' ? c.renew.until.slice(0, 7) : startYm;
      var why = c.renew ? (c.renew.status === 'this' ? 'life' : 'over') : 'rethink';
      var safety = [];
      if (isLegalAsset(a, opt.fields)) safety.push('法定点検の設備');
      if (u) {
        var tags = [];
        u.events.forEach(function (e) { e.tags.forEach(function (t) { if (SAFETY_TAGS.indexOf(t) >= 0 && tags.indexOf(t) < 0) tags.push(t); }); });
        SAFETY_TAGS.forEach(function (t) { if (tags.indexOf(t) >= 0) safety.push('直していない指摘（' + labelOf(FINDING_TAGS, t) + '）'); });
        if (u.over) safety.push('直す期限を過ぎた指摘');
      }
      var imp = impactOf(a, opt.fields), cost = renewCostOf(a);
      return {
        asset_id: a.id, kind: a.kind || '', category: a.category || '', ym: ym, why: why, until: c.renew ? c.renew.until : '', rethink: c.rethink,
        cost: cost, safety: safety, impact: imp ? imp.code : '', impactLabel: imp ? imp.label : '', impactRank: imp ? imp.rank : 0,
        ratio: r && r.cost > 0 ? r.ratio : null, overCost: !!(r && r.overCost), repairSum: r ? r.repairSum : 0, repairCount: r ? r.repairCount : 0, same: r ? r.same : [],
        subsidies: live.filter(function (s) { return s.categories.indexOf(a.category) >= 0; }).map(function (s) { return s.name; })
      };
    });
    items.sort(function (x, y) {
      var sx = x.safety.length ? 1 : 0, sy = y.safety.length ? 1 : 0;
      if (sx !== sy) return sy - sx;
      if (x.impactRank !== y.impactRank) return y.impactRank - x.impactRank;
      var rx = x.ratio == null ? -1 : x.ratio, ry = y.ratio == null ? -1 : y.ratio;
      if (rx !== ry) return ry - rx;
      if (x.ym !== y.ym) return x.ym < y.ym ? -1 : 1;
      var ix = String(x.asset_id), iy = String(y.asset_id);
      return ix < iy ? -1 : ix > iy ? 1 : 0;
    });
    items.forEach(function (x, i) { x.rank = i + 1; });
    var total = { renew: 0, renewCount: 0, noCost: 0, inspect: P.total.estInspect, repair: P.total.estRepair, all: 0, noPrice: 0 };
    var months = P.months.map(function (m) {
      return { ym: m.ym, month: m.month, renew: 0, renewCount: 0, renewNames: [], inspect: m.estInspect, repair: m.estRepair, total: 0, noPrice: m.noPrice };
    });
    var mOf = {};
    months.forEach(function (m) { mOf[m.ym] = m; });
    items.forEach(function (x) {
      if (!x.cost) { total.noCost++; return; }
      var m = mOf[x.ym];
      if (!m) return;
      m.renew += x.cost; m.renewCount++; m.renewNames.push(String(byId[String(x.asset_id)].name || ''));
      total.renew += x.cost; total.renewCount++;
    });
    months.forEach(function (m) { m.total = m.renew + m.inspect + m.repair; total.all += m.total; total.noPrice += m.noPrice || 0; });
    return { fy: fy, start: P.start, end: P.end, today: today, kind: kind, items: items, months: months, total: total,
      subsidies: sub.items, subsidyBad: sub.bad.length, rethinkFrom: R.from, prevRepair: P.total.prevRepair };
  }
  /* 月ごとの支出の見込みの CSV（UTF-8 の BOM 付き・CRLF・buildCsv と同じ引用符と数式の守り）。
     列は 名前・種類（capex＝設備の購入など／exp＝その月の費用）・事業所・年月・金額（税込）・区分・内訳（仮置き）。
     1か月に「設備の更新」「点検・清掃」「修理」の3行まで（0円の行は出さない）。金額は税込の円。
     点検・清掃と修理は、受け取る側の見通しが修繕・点検を平均で既に入れている時は足さない（内訳に書く）。
     ctx: {officeLabel（事業所の欄に書く文字・既定は「全部」）} */
  var BUDGET_CSV_HEAD = ['名前', '種類', '事業所', '年月', '金額（税込）', '区分', '内訳'];
  function buildBudgetCsv(B, ctx) {
    ctx = ctx || {};
    var off = typeof ctx.officeLabel === 'string' && ctx.officeLabel ? ctx.officeLabel : '全部';
    var rows = [BUDGET_CSV_HEAD];
    var repNote = B && B.fy ? (B.fy - 1) + '年度の4月から' + String(B.today || '') + 'までの修理・交換の実績を12か月に割った額（年度の途中なら少なめ）。見通しが修繕を平均で入れている時は足さない' : '';
    (B && Array.isArray(B.months) ? B.months : []).forEach(function (m) {
      if (m.renew > 0) rows.push(['設備の更新 ' + m.renewCount + '台', 'capex', off, m.ym, m.renew, '設備の購入など', m.renewNames.join('・')]);
      if (m.inspect > 0) rows.push(['設備の点検・清掃', 'exp', off, m.ym, m.inspect, 'その月の費用', '前回の点検・清掃の金額から。見通しが点検を平均で入れている時は足さない']);
      if (m.repair > 0) rows.push(['設備の修理', 'exp', off, m.ym, m.repair, 'その月の費用', repNote]);
    });
    return '﻿' + rows.map(function (r) { return r.map(csvCell).join(','); }).join('\r\n') + '\r\n';
  }

  var api = {
    VERSION: VERSION, CATEGORIES: CATEGORIES, EVENT_TYPES: EVENT_TYPES, STATUSES: STATUSES, OFFICE_KINDS: OFFICE_KINDS, FTYPES: FTYPES,
    TARGETS: TARGETS, TABS: TABS, TEXT_MAX: TEXT_MAX, SOON_DAYS: SOON_DAYS, LEGAL_VALUE: LEGAL_VALUE, CSV_FIXED: CSV_FIXED, FILTER_DEF: FILTER_DEF,
    esc: esc, isDate: isDate, todayJST: todayJST, addDays: addDays, labelOf: labelOf,
    placeKeyOf: placeKeyOf, placeLabel: placeLabel, placeKind: placeKind, eventOffice: eventOffice,
    nextDueDate: nextDueDate, dueStatus: dueStatus, effectiveDate: effectiveDate, dateOrderWarnings: dateOrderWarnings,
    fiscalYearOf: fiscalYearOf, summarize: summarize, schedule: schedule, sortEvents: sortEvents,
    fieldsFor: fieldsFor, validateExtra: validateExtra, validateField: validateField, parseAmount: parseAmount,
    buildCsv: buildCsv, restoreUiState: restoreUiState,
    queryTerms: queryTerms, matchQuery: matchQuery, assetTexts: assetTexts, eventTexts: eventTexts, matchAsset: matchAsset, matchEvent: matchEvent, matchSchedule: matchSchedule,
    placeMarks: placeMarks, floorLabel: floorLabel, daysUntil: daysUntil, assetHistory: assetHistory,
    isLegalAsset: isLegalAsset, menuDueSummary: menuDueSummary,
    FILE_MAX: FILE_MAX, IMG_KEEP_MAX: IMG_KEEP_MAX, IMG_MAX_SIDE: IMG_MAX_SIDE, FILE_TYPES: FILE_TYPES,
    fileTypeOf: fileTypeOf, fileUploadPlan: fileUploadPlan, shrinkSize: shrinkSize, jpegName: jpegName, sizeLabel: sizeLabel, fileCounts: fileCounts, overview: overview,
    KEEP_YEARS_MAX: KEEP_YEARS_MAX, keepYearsOf: keepYearsOf, retainRows: retainRows,
    LIFE_YEARS_MAX: LIFE_YEARS_MAX, LIFE_BASIS_MAX: LIFE_BASIS_MAX, lifeYearsOf: lifeYearsOf, normLife: normLife, lifeFromForm: lifeFromForm,
    addMonths: addMonths, renewDate: renewDate, annualPlan: annualPlan,
    RETHINK_YEARS: RETHINK_YEARS, RETHINK_SAME: RETHINK_SAME, renewCostOf: renewCostOf, rethinkList: rethinkList, rethinkRatioText: rethinkRatioText,
    IMPACTS: IMPACTS, SAFETY_TAGS: SAFETY_TAGS, SUBSIDY_MAX: SUBSIDY_MAX, BUDGET_CSV_HEAD: BUDGET_CSV_HEAD,
    impactOf: impactOf, subsidiesOf: subsidiesOf, budgetPlan: budgetPlan, buildBudgetCsv: buildBudgetCsv,
    FINDING_TAGS: FINDING_TAGS, FINDING_NOTE_MAX: FINDING_NOTE_MAX, FINDING_TYPES: FINDING_TYPES,
    findingTagsOf: findingTagsOf, isFindingOpen: isFindingOpen, findingState: findingState, openFindings: openFindings,
    findingFromForm: findingFromForm, findingLabel: findingLabel
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EquipCalc = api;
})(typeof window !== 'undefined' ? window : this);
