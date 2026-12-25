/* res-event-calc.js — 入居者の出来事（入院・退院など）を、どの画面に「変更の候補」として届けるかの表と純関数（2026-12-23 本人指示・表の中身と文は仮置き）
 *
 * 入居者マスタの「📅 出来事を入れる」の窓（rm-event.js）で出来事を入れると、下の表（KINDS の to）にある届け先の画面に
 * 「出来事から届いた変更 n件」の帯（su-res-event.js）が出る。各担当が今の値と候補を見比べて［確定］か［見送り］を押す。
 *
 * ★届け先の表はこのファイルの1か所だけ。今使えるのは入院・退院・外泊・外泊からの帰り・退去・ご逝去・区分変更の結果。種類を足す時は、KINDS に on:true で1つ足し、
 *   to に届け先と文を足し、画面の値を変える届け先はその画面の確定の処理（adapters）に種類を足せば使える。
 * ★外泊は入院の印を付けない（週間計画の予定・ワークスケジュールの薄い表示・厨房の人数・体重の対象は変わらない）。値が変わるのはデイ利用表の休みだけで、
 *   ほかは「伝えた・確かめた」の記録。貼り薬は家でも貼るので「やめた」を付けない（本人指示 2026-12-23・届け先と文は仮置き）。
 * ★退去・ご逝去（本人指示 2026-12-23・届け先と文は仮置き）: 値が変わるのは入居者マスタの在籍状態と日付（編集画面と同じ保存の口）。週間計画の確定は、名簿から付いた退去の扱いを
 *   今ある保存の口でほかの画面へ届けるだけ（届くまでは、その端末の中だけにある）。ワークスケジュール・デイ利用表は、それで今までどおり外れるので記録だけ。体重管理も名簿から自動で外れ、人がすることが無いので届けない。
 *   退去にすると受診連絡・事故報告書でその方を名簿から選べなくなる（新しく書き始められない）ため、その2つは先に決められる（early）ようにし、入居者マスタの確定の前に知らせる。
 * ★区分変更の結果（本人指示 2026-12-23・届け先と文は仮置き）: 日は新しい認定期間の開始の日（申請した日にさかのぼる）。値が変わるのは入居者マスタの介護度・認定期間・認定日だけで、
 *   前の分は編集画面の保存と同じ形で「介護度の変更履歴」に残す。新しい介護度は確定の時に入居者マスタの窓で入れ、共通 DB の出来事には残さない。居場所の出来事ではないので、
 *   入院・外泊・退去と重なってよい（共通 DB も「不要」にしない）。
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
    /* 介護度の2つは、入院の印の届け先（master・care_schedule）と名前を分ける。前の版の画面を開いたままの端末は、入院でない種類を「退院」として扱うため、
       同じ名前だと入院の印を外してしまう（知らない名前は前の版が捨てる） */
    care_level:    { page: 'resident-master', label: '入居者マスタ（介護度・認定期間）', self: true },
    cs_level:      { page: 'care-schedule', label: '週間計画', link: 'care-schedule.html', self: true },
    billing:       { page: 'resident-master', label: '請求' },
    care_mgr:      { page: 'resident-master', label: '担当（居宅・地域包括）' },
    meeting:       { page: 'resident-master', label: '担当者会議', link: 'care-meeting.html', q: 'resident' },
    training:      { page: 'resident-master', label: '個別機能訓練計画書', link: 'training-plan.html' },
    ins:           { page: 'resident-master', label: '証の期限' },
    weight:        { page: 'weight-record', label: '体重管理', link: 'weight-record.html', self: true },
    family:        { page: 'resident-master', label: 'ご家族への連絡' },
    visit:         { page: 'hospital-visit', label: '受診連絡', link: 'hospital-visit.html', q: 'resident' },
    accident:      { page: 'accident-report', label: '事故報告書', link: 'accident-report.html', q: 'resident' }
  };

  /* 出来事の種類。place: 居場所が変わる出来事か（入った＝away・戻った＝home・もう居ない＝gone）
     past: 先の日付では入れられない
     to の [届け先, 候補の文, { early: その日より前に確定できる, now: 今の状態の文（確かめだけの届け先）, label: 届け先の名前をその種類だけ変える }] */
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
    stay_out: { label: '外泊', icon: '🧳', on: true, place: 'away', back: true, to: [
      ['work_schedule', '外泊の間は支援に入らないことを、各担当へ伝える', { early: true, now: '外泊では薄い表示になりません（予定は出たままです）' }],
      ['daycare', '通所の日を休みにする（利用表・週間名簿の紙は変わらないので、デイへも伝える）', { early: true }],
      ['meal', '止める食事（いつから・いつまで）を厨房へ伝える', { early: true, now: '外泊を入れても、厨房の人数は変わりません' }],
      ['patch', '持って行く貼り薬と、貼る日をご家族へ伝える', { early: true }],
      ['medwatch', '持って行く薬を渡し、飲む時刻と見てほしい様子をご家族へ伝える', { early: true, now: '外泊でも、見守りの帯は出たままです' }],
      ['family', '迎えと帰りの時刻・外泊中の連絡先をご家族と確かめる', { early: true, now: '連絡の順番は下のボタンで見られます' }]
    ] },
    stay_back: { label: '外泊からの帰り', icon: '🏡', on: true, place: 'home', to: [
      ['work_schedule', '支援を始めることを、各担当へ伝える', { early: true, now: '予定は外泊の前のままです' }],
      ['daycare', '外泊で入れた休みを元に戻す', { early: true }],
      ['meal', '食事を始めることを厨房へ伝える', { early: true, now: '帰りを入れても、厨房の人数は変わりません' }],
      ['patch', '外泊の間に貼った日に「貼った」を付ける'],
      ['medwatch', '残った薬を受け取り、飲めたかと体調を確かめる', { now: '見守りの帯は、外泊の前のまま続いています' }],
      ['family', '外泊中の様子（食事・体調・転倒など）をご家族に聞く', { now: '連絡の順番は下のボタンで見られます' }]
    ] },
    leave: { label: '退去', icon: '🚪', on: true, place: 'gone', to: [
      ['family', '退去の日時・荷物・預かり物・精算の進め方を、ご家族と確かめる', { early: true, now: '連絡の順番は下のボタンで見られます' }],
      ['meal', '最後の食事（いつの何食まで）を厨房へ伝える', { early: true, now: '入居者マスタで退去にすると、食事の一覧から外れます' }],
      ['daycare', '通所の最後の日を、デイと送迎へ伝える', { early: true }],
      ['patch', '残った貼り薬と、次に貼る日を、ご家族・退去先へ伝える', { early: true }],
      ['medwatch', '残った薬とお薬手帳を渡し、飲み方をご家族・退去先へ伝える', { early: true, now: '入居者マスタで退去にすると、見守りの帯には出ません' }],
      ['visit', '退去先・次のかかりつけへ渡す手紙・薬の情報が要るかを確かめる', { early: true, now: '退去にした後は、受診連絡で新しく書き始められません。要る時は先に書きます' }],
      ['master', '在籍状態を「退去」にして、退去日を入れる', { label: '入居者マスタ（在籍・退去日）' }],
      ['care_schedule', '退去の扱いを、デイ利用表・ワークスケジュール・厨房の人数へ届ける（週間計画の予定は消さない）'],
      ['work_schedule', '退去の後の支援が出ていないことを確かめる', { now: '入居者マスタで退去にし、週間計画で確定すると、今日とこの後の支援が出なくなります' }]
    ] },
    death: { label: 'ご逝去', icon: '🕊️', on: true, place: 'gone', past: true, to: [
      ['family', 'ご家族へ連絡し、これからの段取り（お迎え・荷物・精算）を確かめる', { now: '連絡の順番は下のボタンで見られます' }],
      ['meal', '食事を止めることを厨房へ伝える', { now: '入居者マスタで退去にすると、食事の一覧から外れます' }],
      ['daycare', 'お休みではなく利用の終わりであることを、デイと送迎へ伝える'],
      ['patch', '残った貼り薬の扱いを、ご家族・薬局と確かめる（医療用麻薬は薬局へ返す）'],
      ['medwatch', '残った薬の扱いを、ご家族・薬局と確かめる（医療用麻薬は薬局へ返す）', { now: '入居者マスタで退去にすると、見守りの帯には出ません' }],
      ['accident', '転倒・誤嚥などの事故が関わる時は、事故報告書を書く', { now: '事故が関わらなければ「見送り」を押します。退去にした後は、新しく書き始められません' }],
      ['master', '在籍状態を「退去」にして、ご逝去日を入れる', { label: '入居者マスタ（在籍・ご逝去日）' }],
      ['care_schedule', '退去の扱いを、デイ利用表・ワークスケジュール・厨房の人数へ届ける（週間計画の予定は消さない）'],
      ['work_schedule', 'この後の支援が出ていないことを確かめる', { now: '入居者マスタで退去にし、週間計画で確定すると、今日とこの後の支援が出なくなります' }]
    ] },
    care_change: { label: '区分変更の結果', icon: '📋', on: true, place: '', past: true, dayLabel: '新しい認定期間の開始の日', to: [
      ['care_level', '新しい介護度と認定期間を入れる（前の分は履歴に残る）'],
      ['cs_level', '新しい介護度で、単位と限度額を見比べる（予定は変えない）'],
      ['billing', '開始の日からの分の請求を確かめる（もう請求した月があれば、直しが要るかを決める）', { now: '新しい介護度は、開始の日にさかのぼって効きます' }],
      ['care_mgr', '要介護と要支援をまたぐ時は、担当の事業所（居宅介護支援事業所・地域包括支援センター）の引き継ぎを確かめる', { now: 'ふつうは、要支援は地域包括支援センター、要介護は居宅介護支援事業所が受け持ちます' }],
      ['meeting', '担当者会議を開き、ケアプランを見直す', { now: '介護度の変更は、担当者会議の時期の1つです' }],
      ['training', '計画書の介護度・目標・加算を見直す', { now: '個別機能訓練計画書の無い方は「見送り」を押します' }],
      ['ins', '新しい被保険者証の写しを受け取り、期限を確かめる', { now: '入居者マスタの「🪪 証の期限」で見られます' }],
      ['family', '新しい介護度と、負担額・使えるサービスの変わる所をご家族へ伝える', { now: '連絡の順番は下のボタンで見られます' }]
    ] }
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
  /* その種類の届け先の名前。opt.noDaycare（通所の事業所の無い施設）ならデイ利用表・個別機能訓練計画書を外す */
  function targetsOf(kind, opt) {
    var k = own(KINDS, kind) ? KINDS[kind] : null;
    if (!k || !k.on) return [];
    return k.to.map(function (x) { return x[0]; }).filter(function (t) { return own(TARGETS, t) && !((t === 'daycare' || t === 'training') && opt && opt.noDaycare); });
  }

  function isCare(kind) { return kind === 'care_change'; }
  /* 日の欄の名前 */
  function dayLabel(kind) { var k = own(KINDS, String(kind)) ? KINDS[kind] : null; return k ? k.dayLabel || k.label + 'の日' : '出来事の日'; }
  /* 窓の入力を確かめ、共通 DB へ送る形にする。{ ok:true, p } か { ok:false, msg } */
  function buildAdd(f, today, opt) {
    f = f || {};
    if (!/^[0-9A-Za-z_-]{1,32}$/.test(String(f.id == null ? '' : f.id))) return { ok: false, msg: 'どなたの出来事かを選んでください' };
    var k = own(KINDS, String(f.kind)) ? KINDS[f.kind] : null;
    if (!k || !k.on) return { ok: false, msg: '出来事の種類を選んでください' };
    if (!isDate(f.day)) return { ok: false, msg: dayLabel(f.kind) + 'を入れてください' };
    if (f.day < addDays(today, -60) || f.day > addDays(today, 60)) return { ok: false, msg: dayLabel(f.kind) + 'は、今日の60日前から' + (k.past ? '今日' : '60日先') + 'までで入れてください' + (isCare(f.kind) ? '。それより前の日は、編集画面の介護度と認定期間で直してください' : '') };
    if (k.past && f.day > today) return { ok: false, msg: dayLabel(f.kind) + 'は、今日までの日で入れてください' };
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
  function evText(ev) { return KINDS[ev.kind].icon + ' ' + md(ev.day) + (isCare(ev.kind) ? 'からの' : ' ') + KINDS[ev.kind].label + (ev.back ? '（戻る予定 ' + md(ev.back) + '）' : ''); }
  /* 届け先の名前（種類によって変わる物だけ表の label） */
  function labelOf(kind, target) { var x = rowOf(kind, target); return x && x[2] && x[2].label || TARGETS[target].label; }
  function isGone(kind) { return own(KINDS, String(kind)) && KINDS[kind].place === 'gone'; }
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
        return { target: t, label: labelOf(ev.kind, t), state: stateOf(ev, t, list.today), mark: own(ev.marks, t) ? ev.marks[t] : null };
      });
      return { ev: ev, cells: cells, left: cells.filter(function (c) { return c.state === 'open' || c.state === 'wait'; }).length };
    });
    return rows.filter(function (r) { return r.left > 0; }).concat(rows.filter(function (r) { return r.left === 0; }));
  }

  /* 同じ方の、この出来事より後の「戻った」出来事のうち、いちばん早い日（無ければ空）。先の日付の退院も数える。入院の終わりは退院だけ（外泊からの帰りでは終わらない） */
  function homeAfter(list, ev) {
    var out = '';
    (list && list.rows || []).forEach(function (x) {
      if (x.rid !== ev.rid || x.id === ev.id || KINDS[x.kind].place !== 'home' || (ev.kind === 'in' && x.kind !== 'out')) return;
      if (x.day < ev.day || (x.day === ev.day && x.id < ev.id)) return;
      if (!out || x.day < out) out = x.day;
    });
    return out;
  }

  /* 離れている間の終わりの日（その日は含めない・分からなければ空）。入院は、退院と戻る予定の早い方。外泊は、帰り（退院）が入っていればその日、無ければ戻る予定 */
  function endOf(list, ev) {
    var h = homeAfter(list, ev);
    if (ev.kind === 'stay_out') return h || ev.back;
    return ev.back && (!h || ev.back < h) ? ev.back : h;
  }
  function isStay(k) { return k === 'stay_out' || k === 'stay_back'; }
  /* 入れてはいけない重なり（無ければ空・あれば職員向けの文）。
     共通 DB は、同じ方の後の出来事が起きると、前の出来事のまだの分を「不要」にする。外泊には入院の印・週間計画・体重の届け先が無いので、
     入院・退院のまだの分を外泊が消すと、入院の印の付け外しが抜ける。入れる前に、先に決めてもらう。hosp＝今、入院の印が付いているか */
  function conflict(list, f, hosp) {
    if (!list || !f || !f.id || !isDate(f.day) || !own(KINDS, String(f.kind)) || !KINDS[f.kind].place) return '';
    /* 居場所の出来事だけを見る（区分変更の結果は、何と重なってもよい） */
    var mine = list.rows.filter(function (x) { return x.rid === String(f.id) && !!KINDS[x.kind].place; }), hit = null, BD = '「画面ごとの状況」';
    function left(x) { return x.targets.some(function (t) { return isOpen(x, t, list.today); }); }
    function find(fn) { hit = null; mine.forEach(function (x) { if (!hit && fn(x)) hit = x; }); return hit; }
    /* 退去・ご逝去: 後の日付の出来事が残っていると、その日に退去のまだの分が「不要」になる */
    if (isGone(f.kind)) {
      if (find(function (x) { return isGone(x.kind) && x.day <= f.day && left(x); }))
        return 'この方の ' + md(hit.day) + ' の' + KINDS[hit.kind].label + 'に、まだ決めていない変更があります。' + BD + 'で先に決めるか、入れ間違いなら取り消してください。';
      if (find(function (x) { return !!KINDS[x.kind].place && x.day > f.day; }))
        return 'この方には、後の日付（' + md(hit.day) + '）の' + KINDS[hit.kind].label + 'が入っています。' + BD + 'で先に取り消してから、' + KINDS[f.kind].label + 'を入れてください。';
      return '';
    }
    if (find(function (x) { return isGone(x.kind) && x.day <= f.day && left(x); }))
      return 'この方の ' + md(hit.day) + ' の' + KINDS[hit.kind].label + 'に、まだ決めていない変更があります。' + BD + 'で先に全部「確定」か「見送り」にするか、入れ間違いなら取り消してから、' + KINDS[f.kind].label + 'を入れてください。';
    if (isStay(f.kind)) {
      if (hosp) return 'この方には入院の印が付いているので、' + KINDS[f.kind].label + 'は入れられません。退院した方は、先に「退院」を入れて確定してください。';
      if (find(function (x) { return !isStay(x.kind) && x.day <= f.day && left(x); }))
        return 'この方の ' + md(hit.day) + ' の' + KINDS[hit.kind].label + 'に、まだ決めていない変更があります。' + BD + 'で先に全部「確定」か「見送り」にしてから、' + KINDS[f.kind].label + 'を入れてください。';
    } else if (find(function (x) { return isStay(x.kind) && x.day > f.day; }))
      return 'この方には、後の日付（' + md(hit.day) + '）の' + KINDS[hit.kind].label + 'が入っています。' + BD + 'で先に取り消してから、' + KINDS[f.kind].label + 'を入れてください。';
    if (f.kind === 'stay_back') {
      /* 前の外泊から帰った日に、次の外泊がもう入っている（同じ日は後に入れた方が後の扱いになるため、順番が逆になる） */
      if (find(function (x) { return x.kind === 'stay_out' && x.day === f.day && x.back !== f.day && mine.some(function (y) { return y.kind === 'stay_out' && y.day < f.day && homeAfter(list, y) === ''; }); }))
        return '同じ日に、次の外泊が入っています。' + BD + 'で次の外泊を取り消し、帰りを先に入れてから、次の外泊を入れ直してください。';
      if (f.day > list.today && find(function (x) { return x.kind === 'stay_out' && x.day <= f.day && x.back && x.back < f.day && x.back >= list.today && homeAfter(list, x) === ''; }))
        return '外泊の戻る予定の日（' + md(hit.back) + '）より後です。先に' + BD + 'で、戻る予定の日を変えてください。';
    }
    return '';
  }

  /* ── 区分変更の結果（入居者マスタの確定で入れる物）── */
  var LEVELS = ['要支援1', '要支援2', '要介護1', '要介護2', '要介護3', '要介護4', '要介護5'];
  function dt(v) { return String(v == null ? '' : v).trim().slice(0, 10).replace(/\//g, '-'); }
  /* 入れた介護度・認定期間の終了・認定日を確かめる。{ ok, v } か { ok:false, msg } */
  function careForm(p, day, today) {
    p = p || {};
    if (LEVELS.indexOf(p.level) < 0) return { ok: false, msg: '新しい介護度を選んでください' };
    if (!isDate(p.end)) return { ok: false, msg: '認定期間の終了の日を入れてください（新しい被保険者証に書いてあります）' };
    if (p.end <= day || p.end > addDays(day, 1500)) return { ok: false, msg: '認定期間の終了の日が合いません。開始は ' + md(day) + ' です。新しい被保険者証を見て入れてください' };
    if (p.cert && (!isDate(p.cert) || p.cert < day || p.cert > today)) return { ok: false, msg: '認定日は、開始の日から今日までの日で入れてください（分からなければ空のまま）' };
    return { ok: true, v: { level: p.level, start: day, end: p.end, cert: p.cert || '' } };
  }
  /* 今の記録（r）に、この日からの区分変更を入れてよいか。
     same＝もうこの日からの期間が入っている・block＝ここからは入れられない理由 */
  function careCheck(r, day, p) {
    var st = String(r.careCertStart == null ? '' : r.careCertStart).trim(), s = dt(st), lv = String(r.careLevel || '').trim();
    if (st && !isDate(s)) return { block: '今の認定期間の開始が日付の形ではないため、ここからは変えられません。編集画面で直してください' };
    if (lv && (!s || !isDate(dt(r.careCertEnd)))) return { block: '今の認定期間の' + (s ? '終了' : '開始') + 'が入っていないため、前の月の介護度が分からなくなります。先に編集画面で入れてください' };
    if (s && s > day) return { block: '今の認定期間（' + md(s) + 'から）より前の日です。編集画面の「介護度の変更履歴」に入れてください' };
    if (s === day && lv) {
      var diff = p && ((p.level && p.level !== lv) || (p.end && p.end !== dt(r.careCertEnd)) || (p.cert && p.cert !== dt(r.certDate)));
      return diff ? { block: 'この日からの期間は、もう「' + lv + '・' + dt(r.careCertEnd) + 'まで」が入っていて、入れた内容と違います。被保険者証と見比べて、違う時は編集画面で直してください' } : { same: true };
    }
    return {};
  }
  /* 履歴にだけ先に入れてある、この日からの期間（無ければ null）。窓の最初の値に使う */
  function careDraft(r, day) {
    var hit = null;
    (Array.isArray(r.careLevelHistory) ? r.careLevelHistory : []).forEach(function (h) { if (!hit && h && dt(h.certStart) === day && LEVELS.indexOf(String(h.value || '').trim()) >= 0) hit = h; });
    return hit ? { level: String(hit.value).trim(), end: isDate(dt(hit.certEnd)) ? dt(hit.certEnd) : '', cert: isDate(dt(hit.certDate)) ? dt(hit.certDate) : '' } : null;
  }

  /* ふつうの担当の事業所の種類。要支援は地域包括支援センター・要介護は居宅介護支援事業所（それ以外・空は分からない。指定を受けた居宅が要支援を受け持つこともあるので、画面では言い切らない） */
  function mgrOf(lv) { lv = String(lv == null ? '' : lv).trim(); return LEVELS.indexOf(lv) < 0 ? '' : lv.indexOf('要支援') === 0 ? '地域包括支援センター' : '居宅介護支援事業所'; }
  /* 介護度が prev から next に変わる時の担当。known＝どちらも分かる・cross＝要介護と要支援をまたぐ */
  function careMgr(prev, next) {
    var a = mgrOf(prev), b = mgrOf(next);
    return { known: !!(a && b), cross: !!(a && b) && a !== b, prev: String(prev || '').trim(), next: String(next || '').trim(), from: a, to: b };
  }
  /* 記録から、この日からの介護度と、その前の介護度を取り出す（分からなければ空）。前＝開始がこの日より前の期間のうち、いちばん新しい物。
     同じ開始の期間か、前の期間より新しい側（上）にある開始の読めない期間に、担当の種類が違う物があれば、前は「分からない」にする（vague）。first＝前の期間が1つも無い */
  function careTurn(r, day) {
    r = r || {};
    var next = '', at = '', bad = [], old = [], prev, vague, out, top;
    [{ value: r.careLevel, certStart: r.careCertStart }].concat(Array.isArray(r.careLevelHistory) ? r.careLevelHistory : []).forEach(function (h, i) {
      var s = h ? dt(h.certStart) : '', v = h ? String(h.value == null ? '' : h.value).trim() : '';
      if (!v) return;
      if (!isDate(s)) bad.push([i, v]);
      else if (s === day) next = next || v;
      else if (s < day) { old.push([s, v, i]); if (s > at) at = s; }
    });
    old = old.filter(function (x) { return x[0] === at; });
    prev = old.length ? old[0][1] : ''; top = old.length ? old[0][2] : Infinity;
    vague = old.concat(bad.filter(function (x) { return x[0] < top; })).some(function (x) { return mgrOf(x[1]) !== mgrOf(prev); });
    out = careMgr(vague ? '' : prev, next); out.vague = vague; out.first = !vague && !prev;
    return out;
  }

  /* その日が、この「戻った」出来事より後の、別の「離れた」出来事（次の外泊・次の入院）の間に入るか。
     入るなら、その日の休みは次の出来事の分なので戻さない（戻る日が決まっていなければ、その日から先は全部） */
  function awayOn(list, ev, d) {
    return (list && list.rows || []).some(function (x) {
      if (x.rid !== ev.rid || x.id === ev.id || KINDS[x.kind].place !== 'away' || x.day > d) return false;
      if (x.day < ev.day || (x.day === ev.day && x.id < ev.id)) return false;
      var e = endOf(list, x);
      return !e || d < e;
    });
  }

  /* 体重を量る対象から外す方（番号 → true）。体重に届く種類（入院・退院）のうち、その方のいちばん後の出来事が「居場所を離れた」出来事で、その体重を確定した時だけ（前の入院の確定を次の入院に効かせない）。
     見送り・まだ・取り消しは数えない＝人が確定した方だけ */
  function weightOff(list) {
    var last = {}, out = {};
    if (!list) return out;
    list.rows.forEach(function (ev) {
      if (!rowOf(ev.kind, 'weight') || ev.day > list.today) return;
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
    evText: evText, labelOf: labelOf, isGone: isGone, isCare: isCare, dayLabel: dayLabel, LEVELS: LEVELS, careForm: careForm, careCheck: careCheck, careDraft: careDraft, careMgr: careMgr, careTurn: careTurn, wantText: wantText, nowText: nowText, linkOf: linkOf, board: board, homeAfter: homeAfter, endOf: endOf, conflict: conflict, awayOn: awayOn, weightOff: weightOff, dueCount: dueCount, badgeText: badgeText, errText: errText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ResEventCalc = api;
})(typeof window !== 'undefined' ? window : this);
