# check/shift-direct-patch.py — 一時のファイル（正本へ当てた後、この PR を取り込む前に消す）
# シフト作成の正本（シフト作成・管理アプリの src/ui/app.js）へ、「確定版の直しを編集用タブへ自動では入れない」直しを当てる（2026-12-30 本人指示）。
#   python3 check/shift-direct-patch.py <正本の src/ui/app.js のパス>
# 置き換える元の文が1か所ずつ見つからない時は、何も書かずに止まる（正本が配った版と違う）。配った束（shift-app-grid.js）にもそのまま当たる。
# 当てた後の確かめ: 組み立てた画面の置き場で node check/shift_direct_e2e.mjs --root <置き場> が45項目合格。
import sys
f=sys.argv[1]; s=open(f,encoding='utf-8').read()
def rep(old,new,n=1):
    global s
    assert s.count(old)==n, (s.count(old), old[:80])
    s=s.replace(old,new)

# 1. 編集用タブを開いた時: 確定版の直しを入れない
rep("""      this.takeDirect_();   /* 編集用の説明（まだ入っていないマスの数）より前 */
""","")
# 2. 「元に戻す」の後: 入れない
rep("""      this.takeDirect_();   /* 控えより後に確定版で直した分は、戻した編集用にも入れる（「元に戻す」で確定版の直しを落とさない） */
""","")
# 3. 確定を押した時: 自動では入れず、全部を並べて聞く
rep("""        /* 確定版で直した分を編集用へ入れてから確定する（2026-12-24）。履歴を読む間に月を移った・編集権が無くなった時は確定しない */""",
"""        /* 確定版で直した分は、編集用へ自動では入れない。どちらを残すかを聞いてから確定する（2026-12-30 本人指示）。
         * 履歴を読む間に月を移った・編集権が無くなった時は確定しない */""")
rep("""          self.takeDirect_(id);
          var left = self.directPending_(id);
          if (left && left.take.length) {   /* 編集用へ保存できなかった */
            self.confirmInfo('確定を中止しました', '確定版で直した分を編集用へ入れられなかったため、確定を中止しました。予定は変わっていません。\\n少し待ってから、もう一度押してください。');
            return;
          }
          if (self.layer === 'draft:' + id) self.rerender();
          self.askDirectClash_(id, function () { self.confirmDraftAsk_(id, draft); });""",
"""          self.askDirectClash_(id, function () { self.confirmDraftAsk_(id, draft); });""")
# 4. 見出しの説明
rep("""    /* ── 確定した後に確定版で直した分を、編集用へ引き継ぐ（2026-12-24 本人指示「シフトが30分前に巻き戻る」）──
     * 確定すると画面は確定版へ移る。その後の直しは確定版だけに入り、編集用は確定した時のまま残るので、編集用を開くと戻って見え、
     * もう一度確定すると直しが消えていた。見比べは directedits.js（純関数）。 */""",
"""    /* ── 確定した後に確定版で直した分を、次の確定で黙って消さない（2026-12-24 本人指示「シフトが30分前に巻き戻る」）──
     * 確定すると画面は確定版へ移る。その後の直しは確定版だけに入り、編集用は確定した時のまま残るので、
     * もう一度確定すると直しが消えていた。見比べは directedits.js（純関数）。
     * 編集用タブは編集の履歴でもあるので、確定版の直しを編集用へ自動では入れない（2026-12-30 本人指示。2026-12-24 の「編集用を開いた時に
     * 入れる」を置き換えた）。編集用には「入れていないマスの数」を知らせるだけにし、編集用へ入れるのは、確定を押した時の窓で
     * 人が「確定版の直しを入れる」を選んだ時だけ（askDirectClash_）。タブを開く・読み直す・「元に戻す」では、編集用へ何も書かない。 */""")
rep("""    /* 編集用へまだ入っていない、確定版の直し。old … この仕組みが入る前の直しも、保存の履歴から見つける（読めていれば・確定を押した時だけ）。
     * 前からの直しは勝手には入れない: 全部「どちらを残すか聞くマス」にする（2026-12-24 本人指示「全ての月で現在の入力内容が変わらないように」） */""",
"""    /* 編集用へ入っていない、確定版の直し。old … この仕組みが入る前の直しも、保存の履歴から見つける（読めていれば・確定を押した時だけ）。
     * take（編集用では触っていないマス）も clash（編集用でも別の値にしたマス）も、勝手には入れない: 確定の時に並べて聞く */""")
# 5. settleWithTimee_: same を「触っていないマスの一覧」でも受ける
rep("""     * same … auto は、編集用では触っていないマス（確定した時のまま） */""",
"""     * same … auto のうち、編集用では触っていないマス（確定した時のまま）の一覧 */""")
rep("""        if (same && auto.indexOf(k) >= 0) return true;""",
"""        if (same && same.indexOf(k) >= 0 && auto.indexOf(k) >= 0) return true;""")
# 6. takeDirect_ を外し、数える関数に置き換える
a=s.index("    /* 編集用を開いた時・確定を押した時: 編集用で触っていないマスは、確定版の今の値を入れて知らせる。")
b=s.index("    /* 確定を押した時: 記録が無い月（この仕組みが入る前に確定した月）の元の値を、保存の履歴から1回だけ読む。")
assert 0<a<b
s=s[:a]+"""    /* 編集用へ入れていない、確定版の直しのうち、人に聞くマス（確定の窓に並べる・編集用の説明に数を出す）。
     * 人が入れた数でないタイミーの数（その日の人数から決まった数）は数えない: 聞かずに、選んだ方の人数に合わせる。読むだけで何も書かない */
    directAsk_: function (id, old) {
      var r = this.directPending_(id, old);
      if (!r) return null;
      var all = r.take.concat(r.clash), auto = all.length ? this.directTimee_(this.getSched('plan'), all) : [];
      return { all: all, take: r.take, seen: r.seen, auto: auto, list: all.filter(function (k) { return auto.indexOf(k) < 0; }) };
    },
"""+s[b:]
# 7. 確定の前の窓: take も clash も並べて聞く
rep("""    /* 確定の前に、両方で別の値にしたマスを一覧で見せて、どちらを残すか選んでもらう */
    askDirectClash_: function (id, next) {
      var D = window.ShiftDirect, r = this.directPending_(id, true), self = this, ym0 = this.ym, layer = 'draft:' + id;
      if (!r || !r.clash.length) { next(); return; }
      var plan = this.getSched('plan'), shown = this.layer === layer ? this.sched : this.getSched(layer), p = D.flat(plan), d = D.flat(shown), auto = this.directTimee_(plan, r.clash);
      var list = r.clash.filter(function (k) { return auto.indexOf(k) < 0; });   /* 人が触っていないタイミーの数は聞かず、選んだ方の人数に合わせる */
      if (!list.length) { next(); return; }""",
"""    /* 確定の前に、確定した後に確定版で直したマス（編集用では触っていないマスも、両方で別の値にしたマスも）を一覧で見せて、
     * どちらを残すか選んでもらう。編集用へ書くのは、ここで人が選んだ時だけ（2026-12-30 本人指示） */
    askDirectClash_: function (id, next) {
      var D = window.ShiftDirect, r = D ? this.directAsk_(id, true) : null, self = this, ym0 = this.ym, layer = 'draft:' + id;
      if (!r || !r.list.length) { next(); return; }
      var plan = this.getSched('plan'), shown = this.layer === layer ? this.sched : this.getSched(layer), p = D.flat(plan), d = D.flat(shown), auto = r.auto;
      var list = r.list;   /* 人が触っていないタイミーの数は聞かず、選んだ方の人数に合わせる */""")
rep("""        self.settleWithTimee_(self.getSched('plan'), sched, r.clash, auto, put);""",
"""        D.settle(self.getSched('plan'), sched, r.seen, false);   /* もう同じ値のマスは「見た」の印だけ */
        self.settleWithTimee_(self.getSched('plan'), sched, r.all, auto, put, r.take);""")
# 8. 確定の確かめに足す文: 聞かないタイミーの数は並べない
rep("""      var keys = D.lost(plan, draft, id, known), p = D.flat(plan), d = D.flat(draft);
      if (!keys.length) return '';""",
"""      var keys = D.lost(plan, draft, id, known), p = D.flat(plan), d = D.flat(draft);
      if (known && keys.length) { var autoL = this.directTimee_(plan, keys); keys = keys.filter(function (k) { return autoL.indexOf(k) < 0; }); }   /* 人数から決まったタイミーの数は並べない */
      if (!keys.length) return '';""")
# 9. 編集用の説明
rep("""          var dp = null;
          try { dp = this.directPending_(this.layer.slice(6)); } catch (eD) { dp = null; }
          var nd = dp ? dp.take.length + dp.clash.length : 0;
          stamp.textContent = '未確定の編集用です。完成したら［✓ この編集用を確定］で予定へ反映' +
            (nd ? '（確定した後に確定版で直した ' + nd + 'マスは、まだこの編集用に入っていません）' : '');""",
"""          var dp = null;
          try { dp = this.directAsk_(this.layer.slice(6)); } catch (eD) { dp = null; }
          var nd = dp ? dp.list.length : 0;
          stamp.textContent = '未確定の編集用です。完成したら［✓ この編集用を確定］で予定へ反映' +
            (nd ? '（確定した後に確定版で直した ' + nd + 'マスは、この編集用には入れていません。確定を押した時に、どちらを残すか選べます）' : '');""")
rep("""        self.toast('✎ 編集モードになりました（この端末だけが編集できます）');   /* 先に出す（描き直しの中で出る「編集用にも入れました」を消さない） */""",
"""        self.toast('✎ 編集モードになりました（この端末だけが編集できます）');""")
rep("""      if (window.ShiftDirect) window.ShiftDirect.seeAll(plan, copy);   /* この後に確定版で直した分を引き継ぐための印（2026-12-24） */""",
"""      if (window.ShiftDirect) window.ShiftDirect.seeAll(plan, copy);   /* この後に確定版で直した分を見分けるための印（2026-12-24） */""")

# 10. 自動のタイミーの数とみなすのは、編集用の側でもそのマスが「人数から決まった数」のままの時だけ（反証レビュー 指摘1）
rep("""    /* 確定版のタイミーのマスのうち、人が入れた数でなく、その日の人数から決まった数の物。職員の直しと同じには扱わない（下の followTimee_） */
    directTimee_: function (plan, keys) {
      var self = this, A = window.ShiftAggregate, p = window.ShiftDirect.flat(plan);
      return keys.filter(function (k) {
        var st = A && A.isTimeeStaff && self.findMonthStaff_(k.split('\\t')[1]);
        return !!(st && A.isTimeeStaff(st)) && self.timeeAutoOf_(plan, parseInt(k.split('\\t').pop(), 10))[k] === String(p[k]);
      });
    },""",
"""    /* 確定版のタイミーのマスのうち、人が入れた数でなく、その日の人数から決まった数の物。職員の直しと同じには扱わない（下の settleWithTimee_）。
     * draft を渡した時は、編集用の側でもそのマスが「編集用の人数から決まった数」のままの時だけ（空のマス・人が入れた数のマスは、
     * 確定で確定版の数が消える・置き換わるので、人に聞く側へ回す。2026-12-30） */
    directTimee_: function (plan, keys, draft) {
      var self = this, A = window.ShiftAggregate, D = window.ShiftDirect, p = D.flat(plan), d = draft ? D.flat(draft) : null, memo = {};
      function autoOf(sched, tag, day) { var m = tag + day; return memo[m] || (memo[m] = self.timeeAutoOf_(sched, day)); }
      return keys.filter(function (k) {
        var st = A && A.isTimeeStaff && self.findMonthStaff_(k.split('\\t')[1]), day = parseInt(k.split('\\t').pop(), 10);
        if (!(st && A.isTimeeStaff(st)) || autoOf(plan, 'p', day)[k] !== String(p[k])) return false;
        return !d || (d[k] !== undefined && autoOf(draft, 'd', day)[k] === String(d[k]));
      });
    },""")
rep("""      var all = r.take.concat(r.clash), auto = all.length ? this.directTimee_(this.getSched('plan'), all) : [];""",
"""      var layer = 'draft:' + id, draft = layer === this.layer && this.sched ? this.sched : this.getSched(layer);
      var all = r.take.concat(r.clash), auto = all.length ? this.directTimee_(this.getSched('plan'), all, draft) : [];""")
rep("""      if (known && keys.length) { var autoL = this.directTimee_(plan, keys); keys = keys.filter(function (k) { return autoL.indexOf(k) < 0; }); }   /* 人数から決まったタイミーの数は並べない */""",
"""      if (known && keys.length) { var autoL = this.directTimee_(plan, keys, draft); keys = keys.filter(function (k) { return autoL.indexOf(k) < 0; }); }   /* 人数から決まったタイミーの数は並べない */
      var asked = this._directAsked;   /* 直前の窓で「編集用のままにする」と選んだマスは、もう一度は並べない */
      if (asked && asked.ym === this.ym && asked.id === id && asked.at === D.at(plan)) keys = keys.filter(function (k) { return asked.keys.indexOf(k) < 0 || !asked.same(k); });""")
# 11. 「編集用のままにする」では編集用へ何も書かない（見た印も書かない）。確定をやめた後にもう一度押せば、もう一度聞く（反証レビュー 指摘2）
rep("""      var D = window.ShiftDirect, r = D ? this.directAsk_(id, true) : null, self = this, ym0 = this.ym, layer = 'draft:' + id;
      if (!r || !r.list.length) { next(); return; }""",
"""      var D = window.ShiftDirect, r = D ? this.directAsk_(id, true) : null, self = this, ym0 = this.ym, layer = 'draft:' + id;
      this._directAsked = null;
      if (!r || !r.list.length) { next(); return; }""")
rep("""        var sched = self.layer === layer ? self.sched : self.getSched(layer);
        D.settle(self.getSched('plan'), sched, r.seen, false);   /* もう同じ値のマスは「見た」の印だけ */
        self.settleWithTimee_(self.getSched('plan'), sched, r.all, auto, put, r.take);
        if (self.saveSched(layer, sched) !== true) {""",
"""        if (!put) {
          /* 編集用のまま: 編集用へは何も書かない（見た印も書かない）。続く確定の確かめに同じマスを二度並べないための、この1回だけのメモ。
           * 確定をやめた時は、次に確定を押した時にもう一度聞く。聞いた後に確定版でまた直したマスは、確かめの文に出す */
          var p0 = D.flat(self.getSched('plan'));
          self._directAsked = { ym: ym0, id: id, at: D.at(self.getSched('plan')), keys: r.all.slice(),
            same: function (k) { var now = D.flat(self.getSched('plan')); return JSON.stringify(now[k]) === JSON.stringify(p0[k]); } };
          next();
          return;
        }
        var sched = self.layer === layer ? self.sched : self.getSched(layer);
        D.settle(self.getSched('plan'), sched, r.seen, false);   /* もう同じ値のマスは「見た」の印だけ */
        self.settleWithTimee_(self.getSched('plan'), sched, r.all, auto, true, r.take);
        if (self.saveSched(layer, sched) !== true) {""")

# 12. 聞かないタイミーの数の決め方を1か所に（directAutoKeys_）
rep("""    /* 編集用へ入れていない、確定版の直しのうち、人に聞くマス（確定の窓に並べる・編集用の説明に数を出す）。""",
"""    /* keys のうち、人に聞かないタイミーの数（確定版でその日の人数から決まった数と同じ値のマス）:
     *   編集用の側でも「編集用の人数から決まった数」のままのマス … 編集用が自分の人数で決める
     *   編集用では空・人が入れた数でも、同じ日に職員のマスの直しが並び、その日のデイの職員の人数が確定版と編集用で違うマス
     *     … その日の職員の直しを入れれば数も付いて来る（settleWithTimee_）
     * どちらでもないマス（人数は同じなのに数だけが違う）は、人が入れた数かもしれないので聞く */
    directAutoKeys_: function (plan, keys, draft) {
      var mine = this.directTimee_(plan, keys, draft), any = this.directTimee_(plan, keys), days = {}, cp = null, cd = null, self = this;
      function dayOf(k) { return /^[cs]\\t/.test(k) ? k.split('\\t').pop() : ''; }
      function differ(day) {
        if (!cp) { cp = self.timeeDayCounts_(plan, true) || {}; cd = self.timeeDayCounts_(draft, true) || {}; }
        var a = cp[day] || {}, b = cd[day] || {};
        return (a.care || 0) !== (b.care || 0) || (a.nurse || 0) !== (b.nurse || 0);
      }
      if (any.length > mine.length) keys.forEach(function (k) { var d = dayOf(k); if (d && any.indexOf(k) < 0 && days[d] === undefined) days[d] = differ(d); });
      return any.filter(function (k) { return mine.indexOf(k) >= 0 || days[dayOf(k)] === true; });
    },
    /* 編集用へ入れていない、確定版の直しのうち、人に聞くマス（確定の窓に並べる・編集用の説明に数を出す）。""")
rep("""auto = all.length ? this.directTimee_(this.getSched('plan'), all, draft) : [];""",
"""auto = all.length ? this.directAutoKeys_(this.getSched('plan'), all, draft) : [];""")
rep("""{ var autoL = this.directTimee_(plan, keys, draft);""","""{ var autoL = this.directAutoKeys_(plan, keys, draft);""")
assert 'takeDirect_' not in s
open(f,'w',encoding='utf-8').write(s)
print('ok')
