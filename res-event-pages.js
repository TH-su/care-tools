/* res-event-pages.js — 出来事から届いた変更の［確定］で、デイ利用表・貼り薬カレンダーの今ある保存の口を呼ぶ処理（2026-12-23 本人指示・仮置き）
 *
 * 帯（su-res-event.js）の adapters に渡す { state, apply } を作る。画面の中身・通信の口は呼ぶ側から受け取り、ここは順番と文だけを持つ。
 *   ResEventPages.daycare(host) … デイ利用表。host は window.DcrDayHost（週間計画の中身・ログイン・切り替えの状態・共通 DB の呼び方）
 *     入院: 入院の日（過ぎていれば今日）から、戻る予定の前の日（無ければ14日先）までの通所の日を、「当日の変更」の休みとして申し出て、そのまま承認する
 *           （統合 0180 の dcr_day_req_add → dcr_day_req_decide）。もう休みの日・通所の予定の無い日は飛ばす。15日目から先は、入院の印で利用者に数えない
 *     退院: この道で入れた休み（理由が NOTE_IN の承認済み）のうち退院の日から先の分を、いつもの時刻の「送迎の時間の変更」として申し出て承認する
 *           （承認した休みを取り消す口は無く、同じ日は後の承認が勝つため）。ほかの理由の休みには触らない
 *     外泊: 入院と同じ形で休みにする（理由は NOTE_STAY）。入院の印が付かず15日目から先を止める物が無いので、14日先より後に外泊中の通所の日が残る時は、
 *           入れられる分だけ休みにして「確定」にはしない（日が近づいたらもう一度押す）
 *     外泊からの帰り: 退院と同じ形で、外泊で入れた休みだけを戻す（退院は入院・外泊の両方を戻す）。もう入っている次の外泊・入院の間の休みは残す
 *     退去・ご逝去: 値は変えない（入居者マスタで退去にし、週間計画で確定すると、週間計画の印でデイの一覧から外れる）。伝えた記録だけ
 *   ResEventPages.patch(rpc) … 貼り薬カレンダー。rpc(名前, 引数) は答えの data を返す約束
 *     入院: 入院の日（7日より前なら7日前）に「貼り薬をやめた」印（統合 0205・0212 の patch_mark_put の stop）を付ける＝次に貼った日の前まで数えない。
 *           先に今の印を読み、「貼った」印の日には書かない（最後に貼った日の次の日から止める）
 *     退院: 値は変えない（貼り始めた日に「貼った」を付けると数え始める）
 *     外泊・帰り: 値は変えない（家でも貼るので「やめた」を付けない）。確かめた記録だけ
 *     退去・ご逝去: 値は変えない（退去にした方は共通 DB が数えない）。伝えた・確かめた記録だけ
 * ★途中で失敗したら ok:false を返し、記録しない。もう一度押すと残りの日だけ続ける。
 * ★氏名は扱わない（番号・日付・決まった理由の文だけ）。端末に残さない。試験は check/unit/res_event_pages_test.js
 */
(function (root) {
  'use strict';
  var NOTE_IN = '入院（出来事から）', NOTE_OUT = '退院（出来事から）', NOTE_STAY = '外泊（出来事から）', NOTE_BACK = '外泊からの帰り（出来事から）';
  var NOTES = { 'in': NOTE_IN, out: NOTE_OUT, stay_out: NOTE_STAY, stay_back: NOTE_BACK };
  var tick = 0;
  function key() { return 'ev-' + Date.now().toString(36) + '-' + (++tick) + Math.random().toString(36).slice(2, 10); }
  function K() { return root.ResEventCalc; }
  function away(ev) { return K().KINDS[ev.kind].place === 'away'; }

  function daycare(host, now) {
    var D = root.DcrDayCalc;
    function today() { return D.todayJst(typeof now === 'function' ? now() : Date.now()); }
    function rpc(name, args) {
      return Promise.resolve(host.client()).then(function (c) {
        if (!c) throw new Error('client');
        return c.rpc(name, args);
      }).then(function (r) { if (r && r.error) throw r.error; return r ? r.data : null; });
    }
    /* 入居者マスタの番号から週間計画の利用者を引く（1人に決まる時だけ） */
    function find(rid) {
      var d = host.db(), l = d && Array.isArray(d.residents) ? d.residents : null;
      if (!l || !l.length) return { block: '週間計画を読み込んでいます。少し待ってから開き直してください' };
      var hit = l.filter(function (r) { return r && r.masterId != null && String(r.masterId) === rid; });
      if (hit.length > 1) return { block: '週間計画に同じ方が2人います。週間計画で直してから押してください' };
      return { r: hit[0] || null };
    }
    /* 入院・外泊の終わり: 戻る予定の日と、同じ方の後の退院（先の日付も）の早い方の前の日まで。退院を先に確定していても、退院後の日を休みにしない */
    function range(ev, list) {
      var b = away(ev) ? K().endOf(list, ev) : '';
      var t = today(), from = ev.day > t ? ev.day : t, to = D.addDays(t, D.AHEAD);
      if (away(ev) && b && D.addDays(b, -1) < to) to = D.addDays(b, -1);
      return { from: from, to: to, end: b };
    }
    function days(a) { return a.map(function (d) { return D.dateLabel(d); }).join('・'); }
    /* 入院・外泊: 通所の予定のある日（off＝もう休み・todo＝これから休みにする・skip＝その日までに予約の計画へ切り替わる日・
       later＝外泊だけ。14日先より後で、まだ申し出られない初めの通所の日。無ければ空） */
    function absentDays(r, ev, list) {
      var g = range(ev, list), off = [], todo = [], skip = [], extra = [];
      for (var d = g.from; d <= g.to; d = D.addDays(d, 1)) {
        var c = D.changeOf(r, d);
        /* 曜日の予定の無い日の「追加の利用」は、今の口では休みにできない（noplan）。手で直す日として出す */
        if (!D.baseOf(r, D.dowOf(d))) { if (c && c.k === 'extra') extra.push(d); continue; }
        if (c && c.k === 'absent') off.push(d); else if (D.planSwitchBy(r, d)) skip.push(d); else todo.push(d);
      }
      var later = '', last = D.addDays(today(), D.AHEAD), s = D.addDays(last, 1);
      if (ev.kind === 'stay_out') {
        if (ev.day > s) s = ev.day;
        for (var i = 0; i < 7 && !later && (!g.end || s < g.end); i++, s = D.addDays(s, 1)) {
          if (!D.baseOf(r, D.dowOf(s))) continue;
          if (D.planSwitchBy(r, s)) { skip.push(s); break; }   // その日までに予約の計画へ切り替わる（待っても申し出られない）
          later = s;
        }
      }
      return { off: off, todo: todo, skip: skip, extra: extra, end: g.end, later: later };
    }
    function listReq() {
      var t = today();
      return rpc('dcr_day_req_list', { p_from: t, p_to: D.addDays(t, D.AHEAD) }).then(function (d) {
        if (!d || d.ok !== true || !Array.isArray(d.rows)) throw new Error('shape');
        return d.rows;
      });
    }
    /* 14日先より後の外泊の休みが残る時の文 */
    function laterText(a) {
      return D.dateLabel(a.later) + ' から先の休みは、まだ入れられません（14日先まで）。' + D.dateLabel(D.addDays(a.later, -D.AHEAD)) + ' になったら、もう一度［確定］を押してください'
        + (a.end ? '' : '。戻る予定の日が分かったら、入居者マスタの「画面ごとの状況」で入れてください');
    }
    /* 退院・帰り: この道で入れた休み（退院は入院と外泊・帰りは外泊だけ）のうち、今も効いていて、次の外泊・入院の間に入らない分 */
    function mine(rows, r, ev, list, kept) {
      var g = range(ev);
      return rows.filter(function (q) {
        return q && String(q.res) === String(r.id) && q.kind === 'absent' && q.status === 'approved' && q.superseded !== true && (q.note === NOTE_STAY || (q.note === NOTE_IN && ev.kind === 'out')) && q.d >= g.from && q.d <= g.to && !!D.baseOf(r, D.dowOf(q.d)) && (!K().awayOn(list, ev, q.d) || (kept && kept.push(q), false));
      }).sort(function (a, b) { return a.d < b.d ? -1 : 1; });
    }
    function keepText(a) { return a.length ? '（' + days(a.map(function (x) { return x.d; }).sort()) + ' は、次の外泊・入院の分なので残します）' : ''; }
    /* 戻す日を、戻せる日と、その日までに予約の計画へ切り替わって戻せない日（共通 DB が planswitch で断る）に分ける */
    function split(days_, r) {
      var o = { can: [], stuck: [] };
      days_.forEach(function (q) { var d = q.d; (D.planSwitchBy(r, d) ? o.stuck : o.can).push(d); });
      return o;
    }
    function stuckText(a) { return days(a) + ' は予約の計画へ切り替わるため、休みを戻せません。デイと送迎へ「来る日」と伝え、伝え終えたら「見送り」を押してください'; }
    function usable() {
      var ok = false; try { ok = !!host.routed(); } catch (e) { ok = false; }
      return ok ? '' : '当日の変更は、週間計画が新しい保存先へ切り替わってから使えます。それまでは「見送り」にして、今までどおり休みにしてください';
    }
    /* 通所の予定（曜日の予定・14日先までの追加の利用・予約の計画）があるか。退去・ご逝去の文を分けるため */
    function usesDay(r) {
      if (Array.isArray(r.nextPlans) && r.nextPlans.length) return true;
      for (var i = 0, d = today(); i <= D.AHEAD; i++, d = D.addDays(d, 1)) {
        var c = D.changeOf(r, d);
        if (D.baseOf(r, D.dowOf(d)) || (c && c.k === 'extra')) return true;
      }
      return false;
    }
    function state(ev, list) {
      var f = find(ev.rid);
      if (f.block) return { now: '—', block: f.block };
      if (!f.r) return { now: '週間計画に登録がありません', want: '変える物はありません', same: true };
      if (K().isGone(ev.kind)) {
        if (!usesDay(f.r)) return { now: '通所の予定はありません', want: '変える物はありません', same: true };
        return { now: f.r.movedOut ? '退去の扱いになっていて、通所の一覧には出ません' : '通所の一覧に出る方です。入居者マスタで退去にし、週間計画で確定すると外れます' };
      }
      var uo = usable();
      if (away(ev)) {
        var a = absentDays(f.r, ev, list), hand = a.skip.concat(a.extra).sort();
        if (!a.off.length && !a.todo.length && !hand.length && !a.later) return { now: a.end ? '戻るまでに通所の日はありません' : '通所の日はありません（14日先まで）', want: '変える物はありません', same: true };
        if (!a.todo.length && !hand.length && !a.later) return { now: days(a.off) + ' は休みになっています', same: true };
        var nw = [], wt = [];
        if (a.todo.length) { nw.push(days(a.todo) + ' に通所の予定があります'); wt.push(days(a.todo) + ' を休みにする'); }
        if (a.off.length) nw.push(days(a.off) + ' は休みになっています');
        if (a.skip.length) { nw.push(days(a.skip) + ' は予約の計画の日です'); wt.push(days(a.skip) + ' はここでは休みにできません（週間計画の予約の計画で直してください）'); }
        if (a.extra.length) { nw.push(days(a.extra) + ' に追加の利用があります'); wt.push(days(a.extra) + ' の追加の利用はここでは休みにできません（デイへ伝えてください）'); }
        if (a.later && a.todo.length && !uo) wt.push(laterText(a));
        if (!nw.length) nw.push('14日先までに、休みにする通所の日はありません');
        if (!a.end && ev.kind === 'in') wt.push('15日目から先は、入院の印で数えません');
        return { now: nw.join('・'), want: wt.join('。'), block: a.todo.length ? uo : (a.later ? uo || laterText(a) : '') };
      }
      if (uo) return { now: '当日の変更はまだ使えません', want: '変える物はありません', same: true };
      return listReq().then(function (rows) {
        var kept = [], m = mine(rows, f.r, ev, list, kept), w = ['入院', '外泊'].filter(function (x, i) { return m.some(function (q) { return q.note === [NOTE_IN, NOTE_STAY][i]; }); }).join('・');
        if (!m.length) return { now: (ev.kind === 'out' ? '入院' : '外泊') + 'で入れた休みは残っていません' + keepText(kept), want: '変える物はありません', same: true };
        var q = split(m, f.r);
        return { now: days(m.map(function (x) { return x.d; })) + ' が' + w + 'の休みのままです' + keepText(kept),
                 want: (q.can.length ? days(q.can) + ' の休みをやめて、いつもの時刻に戻す（後で週間計画の時刻を直した時は、「当日の変更」もその日の分を直してください）' : '')
                   + (q.stuck.length ? (q.can.length ? '。' : '') + stuckText(q.stuck) : ''),
                 block: q.can.length ? '' : 'ここからは戻せません' };
      });
    }
    /* 1日分を申し出て承認する。前に申し出たまま止まっていた分（同じ理由の承認待ち）は、その行を承認する */
    function one(rows, r, d, kind, note) {
      var p = null, other = false;
      rows.forEach(function (q) { if (q && String(q.res) === String(r.id) && q.d === d && q.status === 'pending') { if (q.note === note && q.kind === kind) p = q; else other = true; } });
      if (other) return Promise.resolve({ ok: false, msg: D.dateLabel(d) + ' に承認待ちの申し出があります。「当日の変更」のタブで先に決めてください。' });
      var made = p ? Promise.resolve({ ok: true, id: p.id }) : (function () {
        var b = kind === 'time' ? D.baseOf(r, D.dowOf(d)) : null;
        var q = D.buildRequest({ k: key(), d: d, id: String(r.id), kind: kind, s: b ? b.s : '', e: b ? b.e : '', note: note }, today());
        if (!q.ok) return Promise.resolve({ ok: false, error: '', msg: q.msg });
        return rpc('dcr_day_req_add', { p: q.p });
      })();
      return made.then(function (a) {
        if (!a || a.ok !== true) return a;
        return rpc('dcr_day_req_decide', { p_id: a.id, p_ok: true });
      }).then(function (x) {
        if (x && x.ok === true) return { ok: true };
        return { ok: false, msg: D.dateLabel(d) + ' を変えられませんでした。' + (x && x.msg ? x.msg : (typeof D.errText === 'function' ? D.errText(x && x.error) : '')) };
      });
    }
    function apply(ev, list) {
      if (K().isGone(ev.kind)) return Promise.resolve({ ok: true });
      var f = find(ev.rid);
      if (f.block || !f.r) return Promise.resolve({ ok: false, msg: f.block || '週間計画に登録がありません' });
      var r = f.r, aw = away(ev), kind = aw ? 'absent' : 'time', note = NOTES[ev.kind], did = 0, stuck = [], later = '';
      return listReq().then(function (rows) {
        var a = aw ? absentDays(r, ev, list) : null, q = aw ? { can: a.todo, stuck: [] } : split(mine(rows, r, ev, list), r), todo = q.can;
        if (a && a.later) later = laterText(a);
        stuck = q.stuck;
        return todo.reduce(function (p, d) {
          return p.then(function (x) { return x.ok ? one(rows, r, d, kind, note).then(function (y) { if (y.ok) did++; return y; }) : x; });
        }, Promise.resolve({ ok: true }));
      }).then(function (x) {
        if (did) host.refresh();
        /* 戻せない日が残る間は「確定」にしない（戻せた分はもう戻っている） */
        if (x.ok && stuck.length) return { ok: false, msg: (did ? did + '日分は戻しました。' : '') + stuckText(stuck) + '。' };
        if (x.ok && later) return { ok: false, msg: (did ? did + '日分を休みにしました。' : '') + later + '。' };
        return x.ok ? x : { ok: false, msg: (did ? did + '日分は変わりました。' : '') + x.msg };
      }, function (e) { if (did) host.refresh(); throw e; });
    }
    /* 押した時に週間計画を取り直す（開いたままの画面の古い予定で決めない） */
    function fresh() { return typeof host.reload === 'function' ? host.reload() : Promise.resolve(true); }
    return { fresh: fresh, state: state, apply: apply };
  }

  function patch(rpc, after) {
    function put(id, day, st) {
      return rpc('patch_mark_put', { p_id: id, p_day: day, p_state: st }).then(function (d) {
        if (d && (d.ok === true || d.error === 'noplan')) return d;
        var e = new Error('patch'); e.code = d && d.error || 'shape'; throw e;
      });
    }
    /* 書く前に今の印を読む（patch_due_list）。「貼った」印の付いた日には書かない＝貼った印を消さない・付けた人を変えない。
       やめる日は、入院の日（7日より前なら7日前）と、最後に貼った日の次の日の、遅い方 */
    function plan(ev) {
      return rpc('patch_due_list').then(function (d) {
        var l = root.PatchDue.normList(d); if (!l) throw new Error('shape');
        var row = null, lo = K().addDays(l.today, -7), day = ev.day < lo ? lo : ev.day;
        l.rows.forEach(function (x) { if (x.id === ev.rid) row = x; });
        if (!row) return { none: true };
        if (row.today === 'stop') return { stopped: true, quiet: true };
        (row.doneDays || []).concat(row.today === 'done' ? [l.today] : []).forEach(function (x) { if (x >= day) day = K().addDays(x, 1); });
        return { day: day, late: day > l.today, quiet: row.tracked !== true || row.today === 'notyet' };
      });
    }
    return {
      state: function (ev) {
        if (ev.kind === 'stay_out' || ev.kind === 'stay_back') return plan(ev).then(function (p) {
          if (p.none) return { now: '貼り薬の予定がない方です', want: '変える物はありません', same: true };
          if (p.quiet) return { now: '貼り薬の予定がある方です。今は貼った印を数えていません', want: ev.kind === 'stay_out' ? '' : '外泊の間に貼り始めた方は、その日に「貼った」を付ける' };
          return ev.kind === 'stay_out' ? { now: '貼り薬の予定がある方です。外泊の間も、貼った印の無い日を数えます' }
            : { now: '外泊の間の、印の無い日も数えています', want: '貼った日をご家族に聞いて、その日に「貼った」を付ける（7日前まで付けられます）' };
        });
        if (K().isGone(ev.kind)) return plan(ev).then(function (p) { return { now: p.none ? '貼り薬の予定がない方か、もう退去にした方です' : '貼り薬の予定がある方です。入居者マスタで退去にすると、この画面から外れます' }; });
        if (ev.kind !== 'in') return { now: '入院で止めた方は、貼った印を数えていません', want: '貼り始めた日に「貼った」を付ける（付けた日から数え始めます）' };
        return plan(ev).then(function (p) {
          if (p.none) return { now: '貼り薬の予定がない方です', want: '変える物はありません', same: true };
          if (p.stopped) return { now: '「やめた」印が付いています（数えていません）', same: true };
          return { now: '貼った印の無い日を数えています', want: K().md(p.day) + 'から次に貼った日の前まで、貼った印を数えない',
                   block: p.late ? '今日の「貼った」印があるので、' + K().md(p.day) + 'になってから確定してください' : '' };
        });
      },
      apply: function (ev) {
        if (ev.kind !== 'in') return Promise.resolve({ ok: true });
        return plan(ev).then(function (p) {
          if (p.none || p.stopped) return { ok: true };
          if (p.late) return { ok: false, msg: K().md(p.day) + 'になってから、もう一度［確定］を押してください。' };
          return put(ev.rid, p.day, 'stop').then(function () { return { ok: true }; });
        }).then(function (x) { try { if (after) after(); } catch (e) { if (root.SUErrors && root.SUErrors.note) root.SUErrors.note('出来事の貼り薬の後', e); } return x; });
      }
    };
  }

  var api = { daycare: daycare, patch: patch, NOTE_IN: NOTE_IN, NOTE_OUT: NOTE_OUT, NOTE_STAY: NOTE_STAY, NOTE_BACK: NOTE_BACK };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ResEventPages = api;
})(typeof window !== 'undefined' ? window : globalThis);
