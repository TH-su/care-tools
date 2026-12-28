/* 使い方・困った時（help.html）の「画面ごとの使い方」へ、住所の ?sec=<画面> から飛ぶ部品（2026-11-13 代表者の指示）
 *   help.html?sec=care-schedule のように、決まった値（対応表 SEC にある画面）の時だけ、その画面の節までスクロールして見出しに焦点を当てる。
 *   決まっていない値・壊れた値の時は何もしない（値を画面に書かない・記録にも残さない）。
 *   読み込めなくても、使い方の画面はそのまま読める（この部品は見出しへ移すだけ）。
 *   画面の中のスクリプトを増やさないよう、同じサイトの外のファイルにしている（help.html の CSP は script-src 'self' と指紋1つ）。
 */
(function () {
  'use strict';
  /* 受ける値 → 見出しの id（help.html の各節の h2）。ここに無い値は受けない。
     値は画面のファイル名から .html を除いたもの（ログインの画面だけは、前からある「ログインが必要です」の帯の節 h-login と分けて h-login-screen・2026-12-06）。
     公開している画面（.html）に節が無いと check/unit/help_sections_test.js が落ちる */
  var SEC = {
    'index': 'h-index',
    'login': 'h-login-screen',
    'enroll': 'h-enroll',
    'resident-master': 'h-resident-master',
    'resident-list': 'h-resident-list',
    'facesheet': 'h-facesheet',
    'genogram': 'h-genogram',
    'weight-record': 'h-weight-record',
    'patch-calendar': 'h-patch-calendar',
    'moushiokuri-viewer': 'h-moushiokuri-viewer',
    'admission-flow': 'h-admission-flow',
    'care-meeting': 'h-care-meeting',
    'hospital-visit': 'h-hospital-visit',
    'accident-report': 'h-accident-report',
    'voice-note': 'h-voice-note',
    'equip-log': 'h-equip-log',
    'annual-plan': 'h-annual-plan',
    'supplies': 'h-supplies',
    'care-schedule': 'h-care-schedule',
    'work-schedule': 'h-work-schedule',
    'visit-overview': 'h-visit-overview',
    'support-overview': 'h-support-overview',
    'overview-compare': 'h-overview-compare',
    'daycare-roster': 'h-daycare-roster',
    'training-plan': 'h-training-plan',
    'shift-app': 'h-shift-app',
    'shift-analyzer': 'h-shift-analyzer',
    'staff-master': 'h-staff-master',
    'ats': 'h-ats',
    'kintai': 'h-kintai',
    'kintai-clock': 'h-kintai-clock',
    'kintai-self': 'h-kintai-self',
    'payroll': 'h-payroll',
    'connection-settings': 'h-connection-settings',
    'accounts': 'h-accounts',
    'app-access': 'h-app-access',
    'menu-settings': 'h-menu-settings',
    'shadow-check': 'h-shadow-check',
    'perf-report': 'h-perf-report',
    'unsent': 'h-unsent'
  };
  function want() {
    var q = String(window.location.search || '');
    var m = /[?&]sec=([a-z-]{1,40})(?:&|$)/.exec(q);
    if (!m || !Object.prototype.hasOwnProperty.call(SEC, m[1])) return null;
    return SEC[m[1]];
  }
  function go() {
    try {
      var id = want();
      if (!id) return;
      var h = document.getElementById(id);
      if (!h) return;
      if (typeof h.scrollIntoView === 'function') h.scrollIntoView({ block: 'start' });
      if (typeof h.focus === 'function') h.focus({ preventScroll: true });
    } catch (e) {
      try { if (window.SUErrors && typeof SUErrors.note === 'function') SUErrors.note('使い方の節へ移る', e); } catch (x) { /* 記録できなくても止めない */ }
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go);
  else go();
})();
