/*
 * su-medwatch-sweep.js — 薬の見守り（2026-12-15 本人指示）の「見る点を付ける」処理。入居者マスタ（rm-medwatch.js）と受診連絡が使う
 * ════════════════════════════════════════════════════════════════
 * 共通 DB（統合 0222）の見守りの行は、入居者マスタの定期薬の変更履歴から共通 DB が作る。薬の種類から見る点を決めるのは画面の表
 * （med-watch-table.js・振り分けは med-watch-calc.js）なので、事務所の画面が開いた時（と入居者マスタで定期薬を保存・反映した後）に、
 *   med_watch_list(21) → MedWatch.needClassify(rows) → 選ばれた行だけ med_watch_classify を1件ずつ（最大20件・見た変わった行を添える）
 * 呼んで見る点を付ける。付く前の行は、現場の帯が6つ全部を出す（共通 DB の決まり）。
 * ★呼ぶ側が事務所・管理者としてログインしていることを確かめてから呼ぶ（この部品は役割を確かめない・最後の判定は共通 DB）。
 * ★失敗しても画面は止めない（答えに ok:false を返すだけ・例外を外に出さない）。同時に2本走らせない。
 *   走っている間に呼ばれたら「終わったらもう1回」の印を立て、先の回は最後まで走らせ（後の呼び出しで途中で止めない）、終わった後に1回だけ走り直す
 *   （走っている間に何度呼ばれても走り直しは1回・その呼び出しには走り直しの答えを返す・引数は最後の呼び出しの物）。
 * ★薬の行は画面のメモリの中だけ（端末に残さない・外部の AI へ送らない）。
 *   SUMedWatchSweep.run(rpc, alive, onList) … rpc(名前, 引数) は答えの data を返す約束（断られた時は例外）・alive() が false になったら途中でやめる・
 *     onList(data) は一覧を読めた時にすぐ（見る点を付け終えるのを待たずに）1回呼ぶ（入居者マスタのボタンをすぐ出すため・例外は捨てる）。
 *     見る点を付けるのは、確定した日が今日−9日以降の行だけ（MedWatch.needClassify(rows, today)・帯に出ない古い行は付けない）
 *   答え: { ok, none（口がまだ無い）, data（med_watch_list の答え・付けた行の points と version は付けた値に直す）, todo（付ける数）, done（付けた数） }
 *   ★med_watch_list は返した方を共通 DB の開いた記録（res_open_log）に残すので、呼ぶのは開いた時・保存の後だけにする（呼び直さない）
 *   試験は check/unit/med_watch_sweep_test.js
 */
(function () {
  'use strict';
  if (window.SUMedWatchSweep) return;
  var MAX = 20, DAYS = 21;
  var running = null, again = null;   // again: 走っている間に呼ばれた時の走り直し { args, promise, resolve }

  function noFn(e) { var c = e && e.code; return c === 'PGRST202' || c === '42883' || c === 'PGRST205' || c === '42P01'; }
  function note(where, e) {
    try { if (window.SUErrors && typeof window.SUErrors.note === 'function') window.SUErrors.note('薬の見守りの見る点: ' + where, e && e.message || e); } catch (x) { /* 記録できなくても止めない */ }
  }

  function run(rpc, alive, onList) {
    if (running) {
      if (!again) { var a = { args: null }; a.promise = new Promise(function (res) { a.resolve = res; }); again = a; }
      again.args = [rpc, alive, onList];
      return again.promise;
    }
    return once(rpc, alive, onList);
  }
  function once(rpc, alive, onList) {
    var ok = function () { try { return typeof alive !== 'function' || alive() === true; } catch (e) { return false; } };
    var p;
    try {
      var M = window.MedWatch;
      if (typeof rpc !== 'function' || !M || typeof M.needClassify !== 'function') return Promise.resolve({ ok: false });
      p = Promise.resolve().then(function () { return rpc('med_watch_list', { p_days: DAYS }); }).then(function (d) {
        if (!d || d.ok !== true || d.ver !== 1 || !Array.isArray(d.rows)) return { ok: false };
        try { if (typeof onList === 'function' && ok()) onList(d); } catch (e) { note('一覧の後', e); }
        var todo = M.needClassify(d.rows, d.today).slice(0, MAX), done = 0, stop = false, byId = {};
        d.rows.forEach(function (r) { if (r && typeof r.id === 'number') byId[r.id] = r; });
        var chain = Promise.resolve();
        todo.forEach(function (x) {
          chain = chain.then(function () {
            if (stop || !ok()) { stop = true; return; }
            /* 見た変わった行（p_changes）も添える: その間に同じ日の薬が足された行は共通 DB が changed で断る（次に開いた時に付け直す） */
            return rpc('med_watch_classify', { p_id: x.id, p_points: x.points, p_version: x.version, p_changes: byId[x.id].changes }).then(function (r) {
              if (r && r.ok === true) { done++; byId[x.id].points = x.points; byId[x.id].version = x.version; }
              /* この画面の表より新しい版で付けた行がある（統合 0224・配った直後に開いたままの古い画面）: 残りも同じ答えなので、この回は付けずに終える。
                 読み込み直せば新しい版の表で付く。黙ると困る失敗ではないので文に残さない */
              else if (r && r.error === 'oldversion') stop = true;
              else if (!(r && r.error === 'changed')) note('付ける', { message: 'ok:false ' + (r && r.error || '') });
            }, function (e) { note('付ける', e); if (noFn(e)) stop = true; });
          });
        });
        return chain.then(function () { return { ok: true, data: d, todo: todo.length, done: done }; });
      }, function (e) {
        if (noFn(e)) return { ok: false, none: true };
        note('一覧', e);
        return { ok: false };
      }).catch(function (e) { note('一覧', e); return { ok: false }; });
    } catch (e) { note('一覧', e); return Promise.resolve({ ok: false }); }
    running = p.then(null, function () { return { ok: false }; }).then(function (v) {
      running = null;
      var a = again; again = null;
      if (a) { var r = once.apply(null, a.args); a.resolve(r); }
      return v;
    });
    return running;
  }

  window.SUMedWatchSweep = { run: run, MAX: MAX, DAYS: DAYS };
})();
