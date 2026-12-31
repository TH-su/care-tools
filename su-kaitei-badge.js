/*
 * su-kaitei-badge.js — メニューの「週間計画」のタイルに、介護報酬の改定までの日数と、アプリの側の対応がまだの数の札を出す（本人指示 2026-12-31・タイルと文と数え方は仮置き）
 * ★作りは共通の部品 su-tile-badge.js。口は呼ばず、公開のコードの表（kaitei-plan.js の ITEMS）を今日の日付で数えるだけ。
 * ════════════════════════════════════════════════════════════════
 * 札の文の例: 「改定まであと152日・未対応6件（報酬の改定 2027/6/1）」・日を過ぎた項目が残っていれば後ろに「・日を過ぎた未対応1件」・
 *   次の報酬の改定が無ければ「改定の日を過ぎた未対応1件」（日を過ぎた項目が無ければ「改定の未対応1件」）（文は kaitei-plan.js の badgeText）。
 *   日数は報酬の改定の日まで。基準省令など値でない項目の日は使わず、アプリの外の項目は数えない。未対応が0件・表や日付が崩れている時は出さない（今と同じ見た目）。
 * ★管理者の札: 事務所の端末で、管理者としてログインしていると確かめられた時だけ出す。現場の端末では出さない。
 *   氏名・番号・金額・単位数は扱わない。この部品は通信せず、端末に何も残さない。例外を外に出さない。
 * ★.due は付けない（札の付け直しに外されず、「今日やること」の帯にも入れない）。見た目は index.html の .tile .kaiteidue。
 *   使い方（index.html）: SUKaiteiBadge.start(root) / SUKaiteiBadge.apply(root)（組み立て直した後に付け直すだけ）
 *   試験は check/unit/kaitei_plan_test.js
 */
(function () {
  'use strict';
  if (window.SUKaiteiBadge || !window.SUTileBadge) return;

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function text(s) { try { return window.KaiteiPlan ? window.KaiteiPlan.badgeText(s) : ''; } catch (e) { return ''; } }
  var b = window.SUTileBadge.make({
    href: 'care-schedule.html', cls: 'kaiteidue',
    roles: ['admin'],                             /* 管理者だけ・現場の端末では出さない */
    ready: function () { return !!window.KaiteiPlan; },
    rpc: '',
    read: function () { return window.KaiteiPlan.summary(today()); },
    text: text
  });
  window.SUKaiteiBadge = { start: b.start, apply: b.apply, text: text };
})();
