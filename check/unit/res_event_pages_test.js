/* 出来事の［確定］でデイ利用表・貼り薬カレンダーの今ある口を呼ぶ順番（res-event-pages.js・2026-12-23 本人指示）の試験。番号・氏名は架空
 *   node check/unit/res_event_pages_test.js */
'use strict';
const path = require('path');
const ROOT = path.resolve(__dirname, '..', '..');
globalThis.ResEventCalc = require(path.join(ROOT, 'res-event-calc.js'));
globalThis.PatchDue = require(path.join(ROOT, 'patch-due-calc.js'));
globalThis.DcrDayCalc = require(path.join(ROOT, 'dcr-day-calc.js'));
const P = require(path.join(ROOT, 'res-event-pages.js'));
const D = globalThis.DcrDayCalc;
let ok = 0, ng = 0;
const t = (n, c, i) => { if (c) ok++; else { ng++; console.log('  ✗ ' + n + (i === undefined ? '' : ' → ' + JSON.stringify(i).slice(0, 400))); } };
const NOW = Date.parse('2026-12-23T03:00:00Z'), TODAY = '2026-12-23';   // 水曜
const ev = (o) => Object.assign({ id: 1, rid: '1001', kind: 'in', day: TODAY, back: '', targets: [], marks: {} }, o);

/* デイ: 月・木に通所（0=月） */
function world(o) {
  o = o || {};
  const res = { id: 'fl01', masterId: 1001, name: '架空 一郎', events: [0, 3].map((d) => ({ id: 'e' + d, dayOfWeek: d, serviceType: 'daycare', startTime: '09:30', endTime: '16:00' })), dcrDay: o.dcrDay || [], nextPlans: o.nextPlans };
  const w = { res, reqs: o.reqs || [], calls: [], refreshed: 0, failAt: o.failAt || 0, n: 0 };
  const rpc = (name, a) => {
    w.calls.push([name, a]);
    if (name === 'dcr_day_req_list') return { ok: true, can_decide: true, rows: w.reqs.map((r) => Object.assign({ superseded: w.reqs.some((z) => z !== r && z.d === r.d && z.status === 'approved' && z.ap > (r.ap || 0)) }, r)) };
    if (name === 'dcr_day_req_add') { const p = a.p, id = 'q' + (w.reqs.length + 1); w.reqs.push({ id, d: p.d, res: p.id, kind: p.kind, note: p.note, s: p.s, e: p.e, status: 'pending' }); return { ok: true, id }; }
    if (name === 'dcr_day_req_decide') {
      if (w.failAt && ++w.n === w.failAt) { w.failAt = 0; return { ok: false, error: 'nodata' }; }
      const r = w.reqs.find((x) => x.id === a.p_id); r.status = 'approved'; r.ap = ++w.seq || (w.seq = 1);
      res.dcrDay = [{ d: r.d, k: r.kind, s: r.s, e: r.e, rq: r.id }].concat(res.dcrDay.filter((x) => x.d !== r.d));
      return { ok: true, rev: 1 };
    }
    return null;
  };
  w.host = { db: () => ({ residents: o.none ? [{ id: 'z', masterId: 9 }] : [res] }), refresh: () => w.refreshed++, routed: () => o.routed !== false, client: () => Promise.resolve({ rpc: (n, a) => Promise.resolve({ data: rpc(n, a), error: null }) }) };
  w.ad = P.daycare(w.host, () => NOW);
  return w;
}
const cur2 = (w, d) => (w.res.dcrDay.find((x) => x.d === d) || {}).k;
const absents = (w) => w.reqs.filter((r) => r.status === 'approved' && r.kind === 'absent').map((r) => r.d).sort().join();

(async () => {
  let w = world(), s = w.ad.state(ev({}));
  t('1a 今日から14日先までの通所の日が候補に出る（まだ何も送らない）', /12\/24/.test(s.want) && /1\/4/.test(s.want) && !s.same && w.calls.length === 0, s);
  let r = await w.ad.apply(ev({}));
  t('1b 確定で全部の通所の日を休みにする（申し出→承認）', r.ok && absents(w) === '2026-12-24,2026-12-28,2026-12-31,2027-01-04' && w.refreshed === 1, [r, absents(w)]);
  t('1c 理由は決まった文だけ・氏名を送らない', w.calls.every((c) => !JSON.stringify(c).includes('架空')) && w.reqs.every((q) => q.note === P.NOTE_IN));
  s = w.ad.state(ev({}));
  t('1d もう一度見ると「休みになっています」・二重に送らない', s.same === true, s);
  const n = w.calls.length; await w.ad.apply(ev({}));
  t('1e もう一度確定しても申し出は増えない', w.calls.slice(n).every((c) => c[0] === 'dcr_day_req_list'));

  w = world(); await w.ad.apply(ev({ back: '2026-12-31' }));
  t('2a 戻る予定の日の前の日まで', absents(w) === '2026-12-24,2026-12-28', absents(w));
  w = world(); await w.ad.apply(ev({ day: '2026-12-01', back: '2026-12-25' }));
  t('2b 過ぎた日は送らない', absents(w) === '2026-12-24');
  t('2c 戻る日がもう過ぎていれば変える物なし', world().ad.state(ev({ day: '2026-12-01', back: '2026-12-10' })).same === true);
  t('2d 週間計画に無い方は変える物なし', world({ none: true }).ad.state(ev({})).same === true);
  t('2e 切り替え前は押せない理由を出す', !!world({ routed: false }).ad.state(ev({})).block);
  w = world({ nextPlans: [{ from: '2026-12-28', events: [] }] }); s = w.ad.state(ev({}));
  t('2f 予約の計画へ切り替わる日は飛ばして知らせる', /予約の計画/.test(s.want), s);
  await w.ad.apply(ev({})); t('2g その日は送らない', absents(w) === '2026-12-24', absents(w));

  w = world({ failAt: 2 }); r = await w.ad.apply(ev({}));
  t('3a 途中で失敗したら ok:false・何日変わったかを出す', r.ok === false && /1日分は変わりました/.test(r.msg) && absents(w) === '2026-12-24', r);
  r = await w.ad.apply(ev({}));
  t('3b もう一度で残りだけ続ける・止まっていた申し出を使う（重ねない）', r.ok && absents(w) === '2026-12-24,2026-12-28,2026-12-31,2027-01-04' && w.reqs.length === 4, [r, w.reqs.length]);
  w = world({ reqs: [{ id: 'o1', d: '2026-12-24', res: 'fl01', kind: 'time', note: '家族の都合', status: 'pending' }] }); r = await w.ad.apply(ev({}));
  t('3c ほかの承認待ちがある日は止めて知らせる', r.ok === false && /承認待ち/.test(r.msg), r);

  /* 退院 */
  w = world(); await w.ad.apply(ev({ day: '2026-12-10' }));
  w.reqs.push({ id: 'm1', d: '2026-12-28', res: 'fl01', kind: 'absent', note: '家族の都合', status: 'approved', ap: 99 }); w.seq = 99;
  w.res.dcrDay = w.res.dcrDay.map((x) => (x.d === '2026-12-28' ? { d: x.d, k: 'absent', rq: 'm1' } : x));
  const out = ev({ id: 2, kind: 'out', day: '2026-12-25' });
  s = await w.ad.state(out);
  t('4a 退院の日から先の、この道で入れた休みだけが候補（ほかの理由の休みは入れない）', /12\/31/.test(s.now) && /1\/4/.test(s.now) && !/12\/24/.test(s.now) && !/12\/28/.test(s.now), s);
  r = await w.ad.apply(out);
  const cur = (d) => (w.res.dcrDay.find((x) => x.d === d) || {}).k;
  t('4b 確定でいつもの時刻に戻る・ほかの休みは残る', r.ok && cur('2026-12-31') === 'time' && cur('2027-01-04') === 'time' && cur('2026-12-24') === 'absent' && cur('2026-12-28') === 'absent', w.res.dcrDay);
  t('4c 戻した後の予定は元の時刻', (() => { const c = D.changeOf(w.res, '2026-12-31'); return c.s === '09:30' && c.e === '16:00'; })());
  t('4d もう一度見ると残っていない', (await w.ad.state(out)).same === true);

  /* 退院を先に確定していても、後から入れる入院の休みは退院の前の日まで（反証レビュー 1） */
  const both = { today: TODAY, rows: [ev({ id: 1, day: '2026-12-22' }), ev({ id: 2, kind: 'out', day: '2026-12-26' })] };
  w = world(); await w.ad.apply(both.rows[0], both);
  t('6a 先の日付の退院があれば、その前の日までだけ休みにする', absents(w) === '2026-12-24', absents(w));
  t('6b 戻る予定の日の方が早ければそちら', (() => { const x = ev({ id: 1, back: '2026-12-24' }); return world().ad.state(x, { today: TODAY, rows: [x, both.rows[1]] }).same === true; })());
  /* 退院に合わせて予約の計画がある（2） */
  w = world(); await w.ad.apply(ev({})); w.res.nextPlans = [{ from: '2026-12-29', events: [] }];
  const o2 = ev({ id: 2, kind: 'out', day: '2026-12-24' });
  s = await w.ad.state(o2); t('6c 戻せる日と戻せない日を分けて出す', !s.block && /12\/31.*戻せません/.test(s.want), s);
  r = await w.ad.apply(o2);
  t('6d 戻せる日だけ戻し、確定にはしない', !r.ok && /戻せません/.test(r.msg) && w.res.dcrDay.filter((x) => x.k === 'time').map((x) => x.d).sort().join() === '2026-12-24,2026-12-28', [r, w.res.dcrDay]);
  s = await w.ad.state(o2); t('6e 残りだけになったら確定は押せない（見送りへ）', !!s.block && !s.same, s);
  /* 追加の利用（5）・全部が予約の計画の日（9） */
  w = world({ dcrDay: [{ d: '2026-12-25', k: 'extra', s: '09:30', e: '16:00' }] }); s = w.ad.state(ev({}));
  t('6f 追加の利用の日を知らせる', /12\/25.*追加の利用/.test(s.now) && /12\/25/.test(s.want), s);
  s = world({ nextPlans: [{ from: TODAY, events: [] }] }).ad.state(ev({}));
  t('6g 全部が予約の計画の日なら「候補のとおり」と言わない', !s.same && /予約の計画/.test(s.now), s);

  /* 外泊（2026-12-23） */
  const so = (o) => ev(Object.assign({ id: 5, kind: 'stay_out', back: '2027-01-01' }, o)), sb = (o) => ev(Object.assign({ id: 6, kind: 'stay_back', day: '2026-12-28' }, o));
  w = world(); r = await w.ad.apply(so());
  t('7a 外泊は出る日から戻る日の前の日まで休み・理由は外泊', r.ok && absents(w) === '2026-12-24,2026-12-28,2026-12-31' && w.reqs.every((q) => q.note === P.NOTE_STAY), [r, absents(w)]);
  s = await w.ad.state(sb()); r = await w.ad.apply(sb());
  t('7b 早く帰ったら、残りの休みだけ戻す', /12\/28.*12\/31.*外泊の休み/.test(s.now) && !/12\/24/.test(s.now) && r.ok && w.res.dcrDay.filter((x) => x.k === 'time').length === 2 && w.reqs.filter((q) => q.kind === 'time').every((q) => q.note === P.NOTE_BACK), [s, r]);
  w = world(); s = w.ad.state(so({ back: '2027-01-12' })); r = await w.ad.apply(so({ back: '2027-01-12' }));
  t('7c 14日先より後に通所の日が残る外泊は、入れられる分だけ休みにして「確定」にしない', /1\/7.*まだ入れられません.*12\/24/.test(s.want) && !r.ok && /4日分を休みにしました.*1\/7/.test(r.msg) && absents(w).split(',').length === 4, [s.want, r]);
  s = w.ad.state(so({ back: '2027-01-12' })); t('7d 残りだけになったら、押せない理由と押せる日を出す', !s.same && /1\/7/.test(s.block), s);
  s = world().ad.state(so({ back: '' })); t('7e 戻る日が空なら入れるよう出す', /戻る予定の日が分かったら/.test(s.want), s);
  s = world().ad.state(so({ day: '2027-01-20', back: '2027-01-25' })); t('7f まだ14日より先の外泊を「変える物なし」と言わない', !s.same && /1\/21/.test(s.block), s);
  t('7g 14日より先でも、通所の日が無ければ変える物なし・日帰りも同じ', world().ad.state(so({ day: '2027-01-22', back: '2027-01-25' })).same === true && world().ad.state(so({ day: '2026-12-24', back: '2026-12-24' })).same === true);
  /* 退院の後に、次の外泊をもう確定してある */
  w = world(); await w.ad.apply(ev({ day: '2026-12-20', back: '2026-12-29' })); await w.ad.apply(so({ day: '2026-12-31', back: '2027-01-02' }));
  const o3 = ev({ id: 2, kind: 'out', day: '2026-12-26' }), l3 = { today: TODAY, rows: [o3, so({ day: '2026-12-31', back: '2027-01-02' })] };
  r = await w.ad.apply(o3, l3);
  t('7h 退院で、次の外泊の休みは戻さない', r.ok && cur2(w, '2026-12-28') === 'time' && cur2(w, '2026-12-31') === 'absent', w.res.dcrDay);
  /* 外泊中に入院 → 退院で、外泊の分の休みも戻る */
  w = world(); await w.ad.apply(so()); r = await w.ad.apply(o3, { today: TODAY, rows: [so(), ev({ id: 7, day: '2026-12-25' }), o3] });
  t('7i 外泊の途中で入院した方は、退院で外泊の休みも戻る', cur2(w, '2026-12-28') === 'time' && cur2(w, '2026-12-31') === 'time' && cur2(w, '2026-12-24') === 'absent', w.res.dcrDay);

  w = world(); await w.ad.apply(ev({ day: '2026-12-10' })); s = await w.ad.state(sb()); await w.ad.apply(sb());
  t('7j 帰りの確定は、入院の休みを戻さない', s.same === true && absents(w).split(',').length === 4, s);
  w = world(); await w.ad.apply(so({ day: '2026-12-31', back: '2027-01-02' })); s = await w.ad.state(sb({ day: '2026-12-26' }), { today: TODAY, rows: [sb({ day: '2026-12-26' }), so({ day: '2026-12-31', back: '2027-01-02' })] });
  t('7k 残した次の外泊の分を日付で出す', s.same && /12\/31.*残します/.test(s.now), s);
  s = world({ nextPlans: [{ from: '2027-01-07', events: [] }] }).ad.state(so({ back: '2027-01-20' }));
  t('7l 14日より先が予約の計画なら、待っても入らないと出す', /予約の計画/.test(s.want) && !/もう一度/.test(s.want), s);
  s = world({ routed: false }).ad.state(so({ back: '2027-01-20' })); t('7m 切り替え前は「もう一度確定」と出さない', !!s.block && !/もう一度/.test(s.want + s.block), s);

  /* 貼り薬 */
  function pt(row, o) {
    const x = { calls: [], after: 0 }; o = o || {};
    x.ad = P.patch((n, a) => {
      if (n === 'patch_due_list') return Promise.resolve({ ok: true, ver: 1, today: TODAY, rows: row ? [Object.assign({ id: '1001', tracked: true, miss: [], today: 'due' }, row)] : [] });
      x.calls.push(a.p_day + a.p_state); return o.bad ? Promise.resolve({ ok: false, error: 'badday' }) : Promise.resolve({ ok: true, prev: null });
    }, () => x.after++);
    return x;
  }
  let q = pt({}); r = await q.ad.apply(ev({}));
  t('5a 入院の日に「やめた」', r.ok && q.calls.join() === '2026-12-23stop' && q.after === 1, q.calls);
  q = pt({}); await q.ad.apply(ev({ day: '2026-12-01' })); t('5b 7日より前なら7日前に', q.calls.join() === '2026-12-16stop');
  q = pt(null); t('5c 貼り薬の無い方は何も送らない', (await q.ad.apply(ev({}))).ok && !q.calls.length && (await q.ad.state(ev({}))).same === true);
  q = pt({ doneDays: ['2026-12-22'] }); r = await q.ad.apply(ev({ day: '2026-12-22' }));
  t('5d 貼った印の日には書かず、次の日から止める（印を消さない・3）', r.ok && q.calls.join() === '2026-12-23stop', q.calls);
  q = pt({ today: 'done' }); s = await q.ad.state(ev({})); r = await q.ad.apply(ev({}));
  t('5e 今日貼った方は押す前に理由を出し、何も書かない（12）', !!s.block && !r.ok && !q.calls.length && /12\/24/.test(r.msg), [s, r]);
  q = pt({ today: 'stop', stopDay: '2026-12-22' }); t('5f もう止めてあれば書かない', (await q.ad.apply(ev({}))).ok && !q.calls.length);
  q = pt({}); t('5g 退院は何も送らない', (await q.ad.apply(ev({ kind: 'out' }))).ok && q.calls.length === 0);
  q = pt({}); s = await q.ad.state(ev({ kind: 'stay_out' })); const s5 = await q.ad.state(ev({ kind: 'stay_back' }));
  t('5i 外泊・帰りは「やめた」を付けない（記録だけ）', (await q.ad.apply(ev({ kind: 'stay_out' }))).ok && (await q.ad.apply(ev({ kind: 'stay_back' }))).ok && !q.calls.length && !s.same && /貼った日をご家族に/.test(s5.want), [s, s5]);
  t('5j 貼り薬の無い方の外泊は変える物なし', (await pt(null).ad.state(ev({ kind: 'stay_out' }))).same === true);
  for (const x of [{ today: 'stop', stopDay: '2026-12-22' }, { tracked: false }, { today: 'notyet' }]) t('5k 数えていない方に「数えます」と出さない', /数えていません/.test((await pt(x).ad.state(ev({ kind: 'stay_out' }))).now));
  for (const kind of ['leave', 'death']) {
    q = pt({}); s = await q.ad.state(ev({ kind }));
    t('5l ' + kind + ': 貼り薬に「やめた」を付けない・退去にした方は変える物なし', (await q.ad.apply(ev({ kind }))).ok && !q.calls.length && /退去にすると/.test(s.now) && /もう退去/.test((await pt(null).ad.state(ev({ kind }))).now));
    w = world(); const n0 = JSON.stringify(w.res.dcrDay); s = await w.ad.state(ev({ kind })); r = await w.ad.apply(ev({ kind }));
    t('7n ' + kind + ': デイの休みを入れない・戻さない', r.ok && JSON.stringify(w.res.dcrDay) === n0 && /通所の一覧/.test(s.now) && !s.block, s);
  }
  for (const kind of ['leave', 'death']) {
    w = world(); w.res.events = []; w.res.dcrDay = []; s = w.ad.state(ev({ kind }));
    t('7o ' + kind + ': 通所の無い方は、デイへ伝える物が無いと出す', s.same === true && /通所の予定はありません/.test(s.now), s);
  }
  t('5h 断られたら失敗にする', await pt({}, { bad: true }).ad.apply(ev({})).then(() => false, () => true));
  console.log('出来事の確定（デイ利用表・貼り薬）: 合格 ' + ok + ' / 不合格 ' + ng);
  process.exit(ng ? 1 : 0);
})();
