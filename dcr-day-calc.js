/* デイ利用表「当日の変更」の純関数（2026-12-07 本人指示）。
   現場の端末から当日の変更（休み・追加の利用・送迎の時間の変更）を申し出として送り、事務所が承認した時だけ
   週間計画（care_schedule_v2）の利用者の dcrDay（日付つきの当日の変更・共通 DB 統合 0180 の dcr_day_req_decide が書く）に入る。
   ここは画面・通信・端末の控えに触れない（決まりと文字の組み立てだけ）。試験は check/unit/dcr_day_calc_test.js。
   ★昼食薬の服薬の記録はここに足さない（2026-12-06 の決定）。種類は休み・追加・時間の変更の3つだけ。 */
(function (root) {
  'use strict';

  var KINDS = ['absent', 'extra', 'time'];
  var KIND_LABEL = { absent: '休み', extra: '追加の利用', time: '送迎の時間の変更' };
  var STATUS_LABEL = { pending: '承認待ち', approved: '承認済み', rejected: '却下', withdrawn: '取り下げ' };
  var DAYS_JA = ['月', '火', '水', '木', '金', '土', '日'];
  var AHEAD = 14;          // 申し出られるのは今日〜14日先（共通 DB と同じ）
  var NOTE_MAX = 40;

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* 日本時間の今日（'YYYY-MM-DD'）。now はミリ秒（試験で渡す） */
  function todayJst(now) {
    var d = new Date((typeof now === 'number' ? now : Date.now()) + 9 * 3600 * 1000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  function isDate(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var t = Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
    var d = new Date(t);
    return d.getUTCFullYear() === +s.slice(0, 4) && d.getUTCMonth() === +s.slice(5, 7) - 1 && d.getUTCDate() === +s.slice(8, 10);
  }
  function addDays(s, n) {
    var d = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) + n * 86400000);
    return d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
  }
  /* 曜日（0=月〜6=日・週間計画の dayOfWeek と同じ） */
  function dowOf(s) {
    var w = new Date(Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))).getUTCDay();   // 0=日
    return (w + 6) % 7;
  }
  function dateLabel(s, today) {
    var t = (+s.slice(5, 7)) + '/' + (+s.slice(8, 10)) + '（' + DAYS_JA[dowOf(s)] + '）';
    if (today && s === today) t += ' 今日';
    else if (today && s === addDays(today, 1)) t += ' 明日';
    return t;
  }
  /* 選べる日（今日〜14日先） */
  function dateChoices(today) {
    var out = [];
    for (var i = 0; i <= AHEAD; i++) out.push(addDays(today, i));
    return out;
  }

  /* 時刻を 'HH:MM' にそろえる（'9:30' → '09:30'）。読めなければ null */
  function normTime(t) {
    var m = /^(\d{1,2}):(\d{2})$/.exec(String(t == null ? '' : t).trim());
    if (!m) return null;
    var h = +m[1], mi = +m[2];
    if (h > 23 || mi > 59) return null;
    return pad2(h) + ':' + pad2(mi);
  }

  /* 利用者のその曜日の通所の予定（デイ利用表の buildModel と同じ: serviceType 'daycare'・時刻が読めて終わり＞始め・同じ曜日に2件あれば後の1件）。無ければ null */
  function baseOf(r, dow) {
    var evs = (r && Array.isArray(r.events)) ? r.events : [], hit = null;
    for (var i = 0; i < evs.length; i++) {
      var ev = evs[i];
      if (!ev || ev.serviceType !== 'daycare' || Number(ev.dayOfWeek) !== dow) continue;
      var s = normTime(ev.startTime), e = normTime(ev.endTime);
      if (!s || !e || e <= s) continue;
      hit = { s: s, e: e, b: !!ev.bathing };
    }
    return hit;
  }

  /* 利用者のその日の承認済みの変更（dcrDay）。形が崩れていれば null（受け取ったデータを信じない） */
  function changeOf(r, day) {
    var list = (r && Array.isArray(r.dcrDay)) ? r.dcrDay : [];
    for (var i = 0; i < list.length; i++) {
      var x = list[i];
      if (!x || typeof x !== 'object' || x.d !== day || KINDS.indexOf(x.k) < 0) continue;
      if (x.k === 'absent') return { k: 'absent', rq: typeof x.rq === 'string' ? x.rq : '' };
      var s = normTime(x.s), e = normTime(x.e);
      if (!s || !e || e <= s) continue;
      return { k: x.k, s: s, e: e, b: x.k === 'extra' ? x.b === true : undefined, rq: typeof x.rq === 'string' ? x.rq : '' };
    }
    return null;
  }

  /* その日の通所の一覧（承認した変更を反映）。退去・入居前の方は出さない。並びはふりがな→氏名 */
  function dayView(residents, day) {
    var dow = dowOf(day), out = [];
    (Array.isArray(residents) ? residents : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || r.movedOut || r.preAdmitted) return;
      var base = baseOf(r, dow), chg = changeOf(r, day);
      if (chg && chg.k === 'extra' && base) chg = null;     // 予定のある曜日の「追加」は当てない（共通 DB も受けない）
      if (chg && chg.k !== 'extra' && !base) chg = null;    // 予定の無い曜日の休み・時間の変更は当てない
      if (!base && !chg) return;
      var eff = null;
      if (!chg) eff = base;
      else if (chg.k === 'time') eff = { s: chg.s, e: chg.e, b: base.b };
      else if (chg.k === 'extra') eff = { s: chg.s, e: chg.e, b: !!chg.b };
      out.push({ id: r.id == null ? '' : String(r.id), name: String(r.name || '（無名）'), kana: String(r.kana || ''),
                 base: base, chg: chg, eff: eff });
    });
    out.sort(function (a, b) { return (a.kana || a.name).localeCompare(b.kana || b.name, 'ja'); });
    return out;
  }

  /* その日までに予約の計画（nextPlans）へ切り替わる方か（曜日の予定が変わるので申し出を受けない・共通 DB の planswitch と同じ） */
  function planSwitchBy(r, day) {
    return !!(r && Array.isArray(r.nextPlans) && r.nextPlans.some(function (p) { return p && typeof p === 'object' && isDate(p.from) && p.from <= day; }));
  }

  /* 申し出の窓で選べる方。休み・時間の変更＝その曜日に通所の予定がある方／追加＝予定の無い方。週間計画の id のある方だけ・同じ id が2人いる方は出さない */
  function candidates(residents, day, kind) {
    var dow = dowOf(day), seen = {}, dup = {};
    var list = (Array.isArray(residents) ? residents : []).filter(function (r) { return r && typeof r === 'object' && r.id != null && r.id !== ''; });
    list.forEach(function (r) { var k = String(r.id); if (seen[k]) dup[k] = true; seen[k] = true; });
    var out = [];
    list.forEach(function (r) {
      if (r.movedOut || r.preAdmitted || dup[String(r.id)] || planSwitchBy(r, day)) return;
      var has = !!baseOf(r, dow);
      if ((kind === 'extra') === has) return;
      out.push({ id: String(r.id), name: String(r.name || '（無名）'), kana: String(r.kana || ''), base: baseOf(r, dow) });
    });
    out.sort(function (a, b) { return (a.kana || a.name).localeCompare(b.kana || b.name, 'ja'); });
    return out;
  }

  /* 申し出の窓の入力を確かめ、共通 DB へ送る形にする。{ok:true, p} か {ok:false, msg}（職員向けの文） */
  function buildRequest(f, today) {
    f = f || {};
    if (!isDate(f.d) || f.d < today || f.d > addDays(today, AHEAD)) return { ok: false, msg: '日付は今日から' + AHEAD + '日先までで選んでください' };
    if (KINDS.indexOf(f.kind) < 0) return { ok: false, msg: '変更の種類を選んでください' };
    if (f.id == null || f.id === '') return { ok: false, msg: '利用者を選んでください' };
    if (typeof f.k !== 'string' || !/^[0-9a-z-]{1,40}$/.test(f.k)) return { ok: false, msg: '画面を読み込み直してください' };
    var p = { k: f.k, d: f.d, id: String(f.id), kind: f.kind };
    if (f.kind !== 'absent') {
      var s = normTime(f.s), e = normTime(f.e);
      if (!s || !e) return { ok: false, msg: (f.kind === 'time' ? '迎え・送りの時刻' : '来る時刻・帰る時刻') + 'を入れてください' };
      if (e <= s) return { ok: false, msg: '終わりの時刻は始めの時刻より後にしてください' };
      p.s = s; p.e = e;
      if (f.kind === 'extra') p.b = f.b === true;
    }
    var note = String(f.note == null ? '' : f.note).replace(/^[\s　]+|[\s　]+$/g, '');
    if (note) {
      if (note.length > NOTE_MAX) return { ok: false, msg: '理由は' + NOTE_MAX + '字までにしてください' };
      if (/[\u0000-\u001f\u007f<>{}]/.test(note)) return { ok: false, msg: '理由に使えない文字（< > { } など）があります' };
      p.note = note;
    }
    return { ok: true, p: p };
  }

  /* 変更の中身の短い文（「休み」「追加の利用 10:00〜15:30（入浴）」「送迎の時間の変更 10:15〜15:00」） */
  function changeText(k, s, e, b) {
    if (k === 'absent') return KIND_LABEL.absent;
    var t = KIND_LABEL[k] + ' ' + s + '〜' + e;
    if (k === 'extra' && b) t += '（入浴）';
    return t;
  }

  /* 時刻（ISO）を日本時間の 'M/D HH:MM' に。読めなければ '' */
  function atText(iso) {
    var t = Date.parse(iso);
    if (!isFinite(t)) return '';
    var d = new Date(t + 9 * 3600 * 1000);
    return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + pad2(d.getUTCHours()) + ':' + pad2(d.getUTCMinutes());
  }

  /* 共通 DB の一覧の1行を画面の形にそろえる（形の崩れた行は捨てる） */
  function normRow(x) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !isDate(x.d) || KINDS.indexOf(x.kind) < 0 || !STATUS_LABEL[x.status]) return null;
    return { id: x.id, d: x.d, res: x.res == null ? '' : String(x.res), kind: x.kind,
             s: normTime(x.s), e: normTime(x.e), b: x.b === true, note: typeof x.note === 'string' ? x.note : '',
             status: x.status, reqWho: typeof x.req_who === 'string' ? x.req_who : '', reqAt: atText(x.req_at),
             decWho: typeof x.dec_who === 'string' ? x.dec_who : '', decAt: atText(x.dec_at),
             mine: x.mine === true, superseded: x.superseded === true, reflected: x.reflected === true ? true : (x.reflected === false ? false : null) };
  }

  /* ケアログ（デイの記録アプリ）でその日に休みの記録がある方の番号（共通 DB の daycare_rest_list の答え・氏名も理由も無い）。
     旗が切（on が true でない）・形が崩れている時は null（何も出さない）。答えは { 番号: true } */
  function restMap(res) {
    if (!res || res.ok !== true || res.on !== true || !Array.isArray(res.rows)) return null;
    var out = {};
    res.rows.forEach(function (x) { if (typeof x === 'string' && x !== '') out[x] = true; });
    return out;
  }
  /* その方に「ケアログで休み」を出すか（dayView の1行）。もう承認済みの休みの方には出さない＝同じことを2回言わない */
  function restShown(p, map) { return !!(map && p && p.id && map[p.id] === true && !(p.chg && p.chg.k === 'absent')); }

  /* 共通 DB の断りを職員向けの文に */
  function errText(code) {
    switch (code) {
      case 'dup': return 'この方のこの日には、承認待ちの申し出がもうあります。先に取り下げてください';
      case 'baddate': return '日付は今日から' + AHEAD + '日先までで選んでください';
      case 'badtime': return '時刻の形が合いません。始めと終わりを入れ直してください';
      case 'badnote': return '理由は' + NOTE_MAX + '字まで・< > { } は使えません';
      case 'missing': return 'この方が週間計画に見つかりませんでした。画面の［更新］を押してからやり直してください';
      case 'noplan': return 'この方はこの曜日に通所の予定がありません（休み・時間の変更にはできません）';
      case 'planswitch': return 'この方はこの日までに週間計画の予約の計画へ切り替わるので、申し出られません。事務所へ口頭で伝えてください';
      case 'already': return 'この方はこの曜日にもう通所の予定があります（追加にはできません）';
      case 'notlive': return '週間計画が新しい保存先へ切り替わるまで使えません';
      case 'decided': return 'この申し出はもう決まっています。一覧を読み直しました';
      case 'past': return '過ぎた日の変更は週間計画へ反映できません（却下はできます）';
      case 'superseded': return '同じ日に後から承認した別の申し出があるので、反映し直しませんでした';
      case 'notfound': return 'この申し出が見つかりません。一覧を読み直しました';
      case 'nodata': return '週間計画がまだ保存されていません。事務所に連絡してください';
      case 'badinput': return '送る中身の形が合いませんでした。画面を読み込み直してください';
      default: return 'サーバーから思わぬ返事がありました';
    }
  }

  var api = { KINDS: KINDS, KIND_LABEL: KIND_LABEL, STATUS_LABEL: STATUS_LABEL, AHEAD: AHEAD, NOTE_MAX: NOTE_MAX,
              todayJst: todayJst, isDate: isDate, addDays: addDays, dowOf: dowOf, dateLabel: dateLabel, dateChoices: dateChoices,
              normTime: normTime, baseOf: baseOf, changeOf: changeOf, dayView: dayView, candidates: candidates,
              buildRequest: buildRequest, planSwitchBy: planSwitchBy, changeText: changeText, atText: atText, normRow: normRow, errText: errText,
              restMap: restMap, restShown: restShown };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.DcrDayCalc = api;
})(typeof window !== 'undefined' ? window : this);
