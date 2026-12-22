/* tp-step-calc.js — 個別機能訓練計画書（training-plan.html）の「作業の流れ」の純関数（2026-12-22 新設・本人指示）
 *
 * 編集の画面を5つの段に分けて1段ずつ出す。この部品は、選んでいる期の今の中身から
 * 「どの段が済んでいるか」「次にする段」「次にすることの1行」を決めるだけ。
 * 画面（training-plan.html）と試験（check/unit/tp_step_calc_test.js）が同じこのファイルを使う。
 * 通信・端末への保存・画面の部品には触らない（localStorage も document も読まない）。外部の AI へは送らない。
 *
 * 約束:
 *   1. 段の名前は代表者が決めた5つ（NAMES・2026-12-22）。文を変える時は代表者に確かめる。
 *   2. 済みの印は案内のためだけの物。保存・印刷・状態の決まりは画面の今の守りのまま（この部品は何も止めない）。
 *   3. 入力は決まった項目だけ（氏名・病名・計画の文は受け取らない）。
 */
(function (root) {
  'use strict';

  var NAMES = ['期を選ぶ・作る', '基本事項を入れる', '本人の様子を選んで AI に案を作らせる', '案を確かめて確定し、内容を直す', '保存して印刷し、説明と署名を記録する'];
  var STATUS = ['none', 'draft_ai', 'reviewed', 'printed', 'signed'];

  function s_(v) { return v == null ? '' : String(v); }
  function t_(v) { return s_(v).replace(/^[\s\u3000]+|[\s\u3000]+$/g, ''); }
  function clampStep(n) { n = Number(n); return (n >= 1 && n <= 5 && Math.floor(n) === n) ? n : 1; }

  /* i: { hasPlan, status, pending, pendingCount, planner, periodFrom, periodTo, explainedDate, signOn }
     pending はこの期に置いてある AI の案（まだ確定していない）があるか。pendingCount は前回と違う所の件数。
     返す: { done:[5つの真偽], next:1〜5（全部済みは 0）, msg:次にすることの1行 } */
  function stateOf(i) {
    i = i || {};
    var has = !!i.hasPlan;
    var st = STATUS.indexOf(s_(i.status)) >= 0 ? s_(i.status) : 'none';
    var rank = STATUS.indexOf(st);
    var pending = has && !!i.pending;
    var basics = !!t_(i.planner) && !!t_(i.periodFrom) && !!t_(i.periodTo);
    var done = [
      has,
      has && (basics || rank >= 2),   /* 確かめの済んだ期（取り込んだ古い期など）は、空の欄があっても戻さない */
      has && (pending || rank >= 1),
      has && !pending && rank >= 2,
      has && rank >= 4
    ];
    var next = 0;
    for (var k = 0; k < 5; k++) if (!done[k]) { next = k + 1; break; }
    var msg;
    if (!has) msg = '計画がまだありません。作成日を確かめて「この日付で計画を追加」を押してください。';
    else if (next === 2) msg = '計画期間と計画作成者を入れてください。';
    else if (next === 3) msg = '本人の様子（傾向は必須）を選び、「AIに文案を作らせる」のボタンで案を作ってください。手で書く時は、4 で内容を書き、5 で状態を「確認・修正済」にしてください。';
    else if (next === 4) msg = pending
      ? (Number(i.pendingCount) > 0
        ? 'AIの案があります。1件ずつ「採る」「採らない」を選んで「確定する」を押してください。'
        : 'AIの案に前回と違う所はありませんでした。4 の「閉じる」を押してください。')
      : '内容を確かめて直し、5 で状態を「確認・修正済」にしてください。';
    else if (next === 5) msg = (st === 'printed')
      ? (!t_(i.explainedDate) ? '説明日を入れてください。'
        : (t_(i.signOn) ? '状態を「家族署名受領済」にして保存してください。' : '署名の受領日を入れてください。'))
      : '保存して「印刷プレビューへ」から印刷し、説明日と署名の受領日を入れてください。';
    else msg = 'この期は署名の受領まで済んでいます。次の期を作る時は、1 の「この日付で計画を追加」を押してください。';
    return { done: done, next: next, msg: msg };
  }

  /* 期を開いた・選び直した時に初めに出す段。全部済みの期は fallback（1＝次の期を作る／4＝中身を見る） */
  function openStep(i, fallback) {
    var s = stateOf(i);
    return s.next || clampStep(fallback);
  }

  root.TPStep = { NAMES: NAMES, stateOf: stateOf, openStep: openStep, clampStep: clampStep };
})(typeof window !== 'undefined' ? window : globalThis);
