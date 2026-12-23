/* res-event-pages.js — 出来事から届いた変更の［確定］で、デイ利用表・貼り薬カレンダーの今ある保存の口を呼ぶ処理（2026-12-23 本人指示・仮置き）
 *
 * 帯（su-res-event.js）の adapters に渡す { state, apply } を作る。画面の中身・通信の口は呼ぶ側から受け取り、ここは順番と文だけを持つ。
 *   ResEventPages.daycare(host) … デイ利用表。host は window.DcrDayHost（週間計画の中身・ログイン・切り替えの状態・共通 DB の呼び方）
 *     入院: 入院の日（過ぎていれば今日）から、戻る予定の前の日（無ければ14日先）までの通所の日を、「当日の変更」の休みとして申し出て、そのまま承認する
 *           （統合 0180 の dcr_day_req_add → dcr_day_req_decide）。もう休みの日・通所の予定の無い日は飛ばす。15日目から先は、入院の印で利用者に数えない
 *     退院: この道で入れた休み（理由が NOTE_IN の承認済み）のうち退院の日から先の分を、いつもの時刻の「送迎の時間の変更」として申し出て承認する
 *           （承認した休みを取り消す口は無く、同じ日は後の承認が勝つため）。ほかの理由の休みには触らない
 *   ResEventPages.patch(rpc) … 貼り薬カレンダー。rpc(名前, 引数) は答えの data を返す約束
 *     入院: 入院の日（7日より前なら7日前）に「貼り薬をやめた」印（統合 0205・0212 の patch_mark_put の stop）を付ける＝次に貼った日の前まで数えない。
 *           先に今の印を読み、「貼った」印の日には書かない（最後に貼った日の次の日から止める）
 *     退院: 値は変えない（貼り始めた日に「貼った」を付けると数え始める）
 * ★途中で失敗したら ok:false を返し、記録しない。もう一度押すと残りの日だけ続ける。
 * ★氏名は扱わない（番号・日付・決まった理由の文だけ）。端末に残さない。試験は check/unit/res_event_pages_test.js
 */
(function (root) {
  'use strict';
  var NOTE_IN = '入院（出来事から）', NOTE_OUT = '退院（出来事から）';
  var tick = 0;
  function key() { return 'ev-' + Date.now().toString(36) + '-' + (++tick) + Math.random().toString(36).slice(2, 10); }
  function K() { return root.ResEventCalc; }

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
    /* 入院の終わり: 戻る予定の日と、同じ方の後の退院（先の日付も）の早い方の前の日まで。退院を先に確定していても、退院後の日を休みにしない */
    function range(ev, list) {
      var h = ev.kind === 'in' ? K().homeAfter(list, ev) : '', b = ev.back && (!h || ev.back < h) ? ev.back : h;
      var t = today(), from = ev.day > t ? ev.day : t, to = D.addDays(t, D.AHEAD);
      if (ev.kind === 'in' && b && D.addDays(b, -1) < to) to = D.addDays(b, -1);
      return { from: from, to: to, end: b };
    }
    function days(a) { return a.map(function (d) { return D.dateLabel(d); }).join('・'); }
    /* 入院: 通所の予定のある日（off＝もう休み・todo＝これから休みにする・skip＝その日までに予約の計画へ切り替わる日） */
    function absentDays(r, ev, list) {
      var g = range(ev, list), off = [], todo = [], skip = [], extra = [];
      for (var d = g.from; d <= g.to; d = D.addDays(d, 1)) {
        var c = D.changeOf(r, d);
        /* 曜日の予定の無い日の「追加の利用」は、今の口では休みにできない（noplan）。手で直す日として出す */
        if (!D.baseOf(r, D.dowOf(d))) { if (c && c.k === 'extra') extra.push(d); continue; }
        if (c && c.k === 'absent') off.push(d); else if (D.planSwitchBy(r, d)) skip.push(d); else todo.push(d);
      }
      return { off: off, todo: todo, skip: skip, extra: extra, end: g.end };
    }
    function listReq() {
      var t = today();
      return rpc('dcr_day_req_list', { p_from: t, p_to: D.addDays(t, D.AHEAD) }).then(function (d) {
        if (!d || d.ok !== true || !Array.isArray(d.rows)) throw new Error('shape');
        return d.rows;
      });
    }
    /* 退院: この道で入れた休みのうち、今も効いている分 */
    function mine(rows, r, ev) {
      var g = range(ev);
      return rows.filter(function (q) {
        return q && String(q.res) === String(r.id) && q.kind === 'absent' && q.status === 'approved' && q.superseded !== true && q.note === NOTE_IN && q.d >= g.from && q.d <= g.to && !!D.baseOf(r, D.dowOf(q.d));
      }).map(function (q) { return q.d; }).sort();
    }
    /* 戻す日を、戻せる日と、その日までに予約の計画へ切り替わって戻せない日（共通 DB が planswitch で断る）に分ける */
    function split(days_, r) {
      var o = { can: [], stuck: [] };
      days_.forEach(function (d) { (D.planSwitchBy(r, d) ? o.stuck : o.can).push(d); });
      return o;
    }
    function stuckText(a) { return days(a) + ' は予約の計画へ切り替わるため、休みを戻せません。デイと送迎へ「来る日」と伝え、伝え終えたら「見送り」を押してください'; }
    function usable() {
      var ok = false; try { ok = !!host.routed(); } catch (e) { ok = false; }
      return ok ? '' : '当日の変更は、週間計画が新しい保存先へ切り替わってから使えます。それまでは「見送り」にして、今までどおり休みにしてください';
    }
    function state(ev, list) {
      var f = find(ev.rid);
      if (f.block) return { now: '—', block: f.block };
      if (!f.r) return { now: '週間計画に登録がありません', want: '変える物はありません', same: true };
      var uo = usable();
      if (ev.kind === 'in') {
        var a = absentDays(f.r, ev, list), hand = a.skip.concat(a.extra).sort();
        if (!a.off.length && !a.todo.length && !hand.length) return { now: a.end ? '戻るまでに通所の日はありません' : '通所の日はありません（14日先まで）', want: '変える物はありません', same: true };
        if (!a.todo.length && !hand.length) return { now: days(a.off) + ' は休みになっています', same: true };
        var nw = [], wt = [];
        if (a.todo.length) { nw.push(days(a.todo) + ' に通所の予定があります'); wt.push(days(a.todo) + ' を休みにする'); }
        if (a.off.length) nw.push(days(a.off) + ' は休みになっています');
        if (a.skip.length) { nw.push(days(a.skip) + ' は予約の計画の日です'); wt.push(days(a.skip) + ' はここでは休みにできません（週間計画の予約の計画で直してください）'); }
        if (a.extra.length) { nw.push(days(a.extra) + ' に追加の利用があります'); wt.push(days(a.extra) + ' の追加の利用はここでは休みにできません（デイへ伝えてください）'); }
        if (!a.end) wt.push('15日目から先は、入院の印で数えません');
        return { now: nw.join('・'), want: wt.join('。'), block: a.todo.length ? uo : '' };
      }
      if (uo) return { now: '当日の変更はまだ使えません', want: '変える物はありません', same: true };
      return listReq().then(function (rows) {
        var m = mine(rows, f.r, ev);
        if (!m.length) return { now: '入院で入れた休みは残っていません', want: '変える物はありません', same: true };
        var q = split(m, f.r);
        return { now: days(m) + ' が入院の休みのままです',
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
      var f = find(ev.rid);
      if (f.block || !f.r) return Promise.resolve({ ok: false, msg: f.block || '週間計画に登録がありません' });
      var r = f.r, kind = ev.kind === 'in' ? 'absent' : 'time', note = ev.kind === 'in' ? NOTE_IN : NOTE_OUT, did = 0, stuck = [];
      return listReq().then(function (rows) {
        var q = ev.kind === 'in' ? { can: absentDays(r, ev, list).todo, stuck: [] } : split(mine(rows, r, ev), r), todo = q.can;
        stuck = q.stuck;
        return todo.reduce(function (p, d) {
          return p.then(function (x) { return x.ok ? one(rows, r, d, kind, note).then(function (y) { if (y.ok) did++; return y; }) : x; });
        }, Promise.resolve({ ok: true }));
      }).then(function (x) {
        if (did) host.refresh();
        /* 戻せない日が残る間は「確定」にしない（戻せた分はもう戻っている） */
        if (x.ok && stuck.length) return { ok: false, msg: (did ? did + '日分は戻しました。' : '') + stuckText(stuck) + '。' };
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
        if (row.today === 'stop') return { stopped: true };
        (row.doneDays || []).concat(row.today === 'done' ? [l.today] : []).forEach(function (x) { if (x >= day) day = K().addDays(x, 1); });
        return { day: day, late: day > l.today };
      });
    }
    return {
      state: function (ev) {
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

  var api = { daycare: daycare, patch: patch, NOTE_IN: NOTE_IN, NOTE_OUT: NOTE_OUT };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ResEventPages = api;
})(typeof window !== 'undefined' ? window : globalThis);
