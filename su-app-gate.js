/*
 * su-app-gate.js — 事務所向けのアプリを開く前に、ログインの役割で「開けるか」を確かめる共通部品（2026-10-29 代表者の決定）
 * ════════════════════════════════════════════════════════════════
 * 決まり（代表者の決定 2026-10-29「推奨どおり」）:
 *   ・アプリの中身（端末の控え・通信）を読む前に確かめる。開けない時は何も読まず、覆いの画面だけを出す
 *   ・ログインしていない端末・使える人に無いアカウント・確かめられない時（通信できない等）も開かない
 *   ・管理者はいつでも開ける（締め出し防止）。2段階認証の6桁をまだ入れていない管理者は事務所として扱う
 *   ・どの役割・どのアカウントが開けるかは、管理者が「アプリの使える人」（app-access.html）で決める（care-backend 0033）。
 *     0033 がまだ無い時は、下の APPS の既定（管理者・事務所は開ける・現場は開けない）で決める
 *   ・端末の用途が「現場」の端末は、各アプリが今までどおり先に止める（この設定では外せない）
 * ★この部品は「読み込めなくても動く」部品ではない（CLAUDE.md §2-6 の逆）。各アプリは window.SUAppGate が無い時は開かない。
 * ★判定はブラウザの中なので、これは「この端末で画面を開かせない」守り。データそのものの守りは、データベース（RLS）と
 *   GAS の合言葉が受け持つ（GAS が読み取りの時に役割を確かめる直しは別の作業）。
 * ★開いた後にログインが変わった（別のタブでログアウト・アカウントを替えた）時、画面に戻った時（1分に1回まで）も確かめ直す。
 *   開けなくなったら、保存していない入力が無ければ読み込み直す（起動の時の確かめに任せる）。入力がある時は覆いだけを出す。
 *   確かめ直しで通信できなかった時は今のまま（開いた後の一時的な通信の失敗で作業を止めない）。遅れて届いた答えは世代で捨てる。
 * ★端末に何も書かない。覚えるのは su-auth.js の同じタブの控え（5分）だけ。
 */
(function () {
  'use strict';
  if (window.SUAppGate) return;
  var SELF = document.currentScript || null;   // 読み込みの行の印（data-soft）を読むため、最初に控える
  /* この部品の置き場。画面と同じフォルダから読まれた時は ''（今までどおり）。同じサイトの別のフォルダのアプリ（排泄ケア記録・ケアログ・厨房）から
     読まれた時だけ、読み込んだ住所のフォルダ（su-appnav.js の baseOf と同じ決め方・別のサイトの住所は ''）。第3段・本人指示 2026-12-29 */
  function baseOf(src, href) {
    try {
      var u = new URL(String(src || ''), href), page = new URL('.', href), dir = new URL('.', u);
      if (!/^https?:$/.test(u.protocol) || u.origin !== page.origin) return '';
      return dir.pathname === page.pathname ? '' : dir.href;
    } catch (e) { return ''; }
  }
  var BASE = '';
  try { BASE = SELF && SELF.src ? baseOf(SELF.src, location.href) : ''; } catch (e) { BASE = ''; }

  /* アプリの一覧（正本）。key はデータベースの設定の鍵、def は 0033 の設定が無い時の既定 */
  var APPS = [
    /* fieldGrant: 既定は現場不可だが、管理者が現場の段・現場の区分に「使える」を付けられるアプリ（メニューで事務所専用の印の無い入居者マスタだけ） */
    { key: 'resident-master', href: 'resident-master.html', ic: '🗂️', nm: '入居者マスタ', def: { office: true, field: false }, fieldGrant: true },
    /* 入居者一覧表（2026-12-28 本人指示）。歯科の記入表と、ご家族への連絡などのチェック表を部屋順で刷る。全員の氏名と居室が1枚に並ぶので事務所・管理者だけ */
    { key: 'resident-list', href: 'resident-list.html', ic: '📑', nm: '入居者一覧表', def: { office: true, field: false } },
    { key: 'staff-master', href: 'staff-master.html', ic: '🪪', nm: '職員マスタ', def: { office: true, field: false } },
    { key: 'admission-flow', href: 'admission-flow.html', ic: '🚪', nm: '入居申込・調整', def: { office: true, field: false } },
    { key: 'care-meeting', href: 'care-meeting.html', ic: '🤝', nm: '担当者会議の記録', def: { office: true, field: false } },
    { key: 'training-plan', href: 'training-plan.html', ic: '🏃', nm: '個別機能訓練計画書', def: { office: true, field: false } },
    { key: 'connection-settings', href: 'connection-settings.html', ic: '🔌', nm: '接続設定', def: { office: true, field: false } },
    { key: 'equip-log', href: 'equip-log.html', ic: '🔧', nm: '設備・修繕の記録', def: { office: true, field: false } },
    /* 委員会・研修・訓練（2026-12-26 本人指示）。年間計画と開いた記録・受けた記録。職員の氏名と出欠を扱うので事務所・管理者だけ（現場の端末も止める＝二重） */
    { key: 'annual-plan', href: 'annual-plan.html', ic: '📚', nm: '委員会・研修・訓練', def: { office: true, field: false } },
    /* 受診連絡（2026-11-27 本人指示）。病院あての手紙と受診の結果。処方・病状を扱うので事務所・管理者だけ（現場の端末も止める＝二重） */
    { key: 'hospital-visit', href: 'hospital-visit.html', ic: '🏥', nm: '受診連絡', def: { office: true, field: false } },
    /* 事故報告書（2026-11-28 本人指示）。行政へ出す事故報告書。2026-12-18 の本人指示「事務所と同じに全部」で現場も既定で開ける
       （データベースの関数 acc_*（統合 0231）も現場を通す）。管理者は「アプリの使える人」で現場を外せる */
    { key: 'accident-report', href: 'accident-report.html', ic: '🚑', nm: '事故報告書', def: { office: true, field: true } },
    /* ヒヤリハット（2026-12-08 本人指示）。事故報告書の画面の ?view=hiyari と現場の端末で開く「書く画面」。現場も既定で開ける
       （書けるのは短い様式だけ・見られるのは自分が書いた分だけ・事故報告書は読まない。データベースの関数 hy_*（統合 0187）が役割を確かめる） */
    { key: 'hiyari', href: 'accident-report.html?view=hiyari', ic: '⚠️', nm: 'ヒヤリハット', def: { office: true, field: true } },
    /* 話して残す（2026-12-23 本人指示）。話した録音を事務所の Mac の中で文字にし、下書きを見比べて確定する画面。現場も既定で開ける
       （現場に見えるのは自分のアカウントで話した分だけ・データベースの関数 vn_*（統合 0250）が役割を確かめる） */
    { key: 'voice-note', href: 'voice-note.html', ic: '🎙️', nm: '話して残す', def: { office: true, field: true } },
    /* 勤怠管理（2026-11-18 新設）。打刻の画面は現場のタブレットで使うので現場も既定で開ける（データベースが現場に許すのは
       番号で名前を引くことと打刻することだけ）。管理画面（修正・承認・締め・出力）は事務所・管理者だけ */
    { key: 'kintai-clock', href: 'kintai-clock.html', ic: '⏱️', nm: '出勤・退勤の打刻', def: { office: true, field: true } },
    { key: 'kintai', href: 'kintai.html', ic: '🗓️', nm: '勤怠管理', def: { office: true, field: false } },
    /* 給与（2026-11-19 新設）。開けるのは管理者と総務だけに固定（onlyGrp・本人指示 2026-12-31・統合 0287）。「アプリの使える人」の表・人ごとの決まりでは変えられない。
       データベースも同じ決まりで断り、さらに給与の名簿・二段階のログイン・暗証番号を確かめる */
    { key: 'payroll', href: 'payroll.html', ic: '💴', nm: '給与', def: { office: false, field: false }, onlyGrp: 'soumu' },
    /* 画面ではなく操作の許可（2026-11-11 代表者の決定「管理者が人ごとに許す」）。入居者マスタの詳細画面の「見直した」
       （薬情のまとめて反映・完全入れ替えの後の見直しの印を消す）を押せる人。看護職・薬剤師のアカウントにだけ許す。
       既定は押せない。管理者は常に押せる。現場は許しても押せない（入居者マスタの GAS／res-write が決める・この部品の run では使わない） */
    { key: 'yj-review', href: 'resident-master.html#yj-review', ic: '💊', nm: '薬の見直し（見直したを押せる）', op: true, def: { office: false, field: false } }
  ];
  /* 管理者＋2段階認証に固定のもの（設定では変えない・図に鍵の印で出すだけ） */
  var FIXED = [
    { key: 'ats', href: 'ats.html', ic: '🙋', nm: '採用管理' },
    { key: 'accounts', href: 'accounts.html', ic: '👥', nm: '使える人の管理' },
    { key: 'menu-settings', href: 'menu-settings.html', ic: '🧭', nm: 'メニューの設定' },
    { key: 'app-access', href: 'app-access.html', ic: '🔐', nm: 'アプリの使える人' }
  ];
  var ROLE_LABEL = { admin: '管理者', office: '事務所', field: '現場' };
  var SESSION_RE = /^sb-[a-z0-9]+-auth-token$/;
  var V_AUTH = 'su-auth.js?v=2026-11-21';
  var V_SB = 'supabase-js-2.112.4.js';
  var V_CSS = 'su-app-gate.css?v=2026-11-27';

  function appOf(key) { for (var i = 0; i < APPS.length; i++) if (APPS[i].key === key) return APPS[i]; return null; }
  function isBool(v) { return v === true || v === false; }
  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

  /* 区分（2026-12-29 本人指示・共通 DB 統合 0273）。役割（段）の下に付ける印で、総務・事務は事務所の段、施設・訪問・通所・調理は現場の段にだけ付く。
     訪問・通所だけは事務所の段の人にも付けられる（tier: 'any'・責任者や事業所のアカウントのため・区分は増やさない・本人指示 2026-12-30・統合 0276）。
     現場の段の人には、区分の「使える」で現場に開けないアプリ（既定で現場は不可・操作の許可。fieldGrant の入居者マスタは除く＝今までどおり付けられる）を開けない（同じ区分の事務所の人のための「使える」を現場の人に当てない）。
     個人情報を守る段（管理者・事務所・現場）は変えない。区分で決めるのは「メニューに出す・画面を開かせる」だけ */
  var GROUPS = [
    { key: 'soumu', nm: '総務', tier: 'office' },
    { key: 'jimu', nm: '事務', tier: 'office' },
    { key: 'shisetsu', nm: '施設', tier: 'field' },
    { key: 'houmon', nm: '訪問', tier: 'any' },
    { key: 'tsusho', nm: '通所', tier: 'any' },
    { key: 'chori', nm: '調理', tier: 'field' }
  ];
  /* その段に付けられる区分か（合わない区分・知らない区分は無いものとして扱う＝段の決まりで動く） */
  function grpOk(grp, role) {
    for (var i = 0; i < GROUPS.length; i++) if (GROUPS[i].key === grp) return GROUPS[i].tier === role || (GROUPS[i].tier === 'any' && (role === 'office' || role === 'field'));
    return false;
  }

  /* その役割・その人の決まりで開けるか（純関数・アプリの使える人の画面も同じものを使う）
     rules = 設定の role（{アプリ:{office,field}}）、acct = その人の分（{アプリ:真偽}）、
     grp = その人の区分（無くてよい）、grpRules = 設定の grp（{アプリ:{区分:真偽}}）。どれも無くてよい。
     順: 管理者 → その人だけの決まり → 区分の決まり → 役割（段）の決まり → 既定。
     返す src: admin（管理者は常に開ける）／acct（その人だけの決まり）／grp（区分の決まり）／role（役割の決まり）／default（既定）／fixed（開ける区分が固定のアプリ＝給与）／unknown（一覧に無いアプリ＝開けない） */
  /* 区分の付け忘れの守り（本人指示 2026-12-30）。現場の段で区分の無い人には、現場の人に付く区分（施設・訪問・通所・調理）のどれかが
     「―」と決めた物を出さない（区分を付けるまで、いちばん狭い見え方にする）。その人だけの決まりと、段の決まりの「使える」は先に効く。
     事務所の段には当てない（管理者の行の人が6桁の前に事務所の段・区分なしで動くため）。g = そのアプリ・リンク先の区分の決まり */
  function nogrpDeny(g, grp, role) {
    if (role !== 'field' || grpOk(grp, role) || !isObj(g)) return false;
    for (var i = 0; i < GROUPS.length; i++) if ((GROUPS[i].tier === 'field' || GROUPS[i].tier === 'any') && g[GROUPS[i].key] === false) return true;
    return false;
  }
  function effective(key, role, rules, acct, grp, grpRules) {
    var a = appOf(key);
    if (!a) return { allow: false, src: 'unknown' };
    if (role === 'admin') return { allow: true, src: 'admin' };
    if (role !== 'office' && role !== 'field') return { allow: false, src: 'unknown' };
    if (a.onlyGrp) return { allow: grp === a.onlyGrp && grpOk(grp, role), src: 'fixed' };   // 給与: 管理者と総務だけ（残っている決まりは見ない・本人指示 2026-12-31）
    if (isObj(acct) && isBool(acct[key])) return { allow: acct[key], src: 'acct' };
    if (grpOk(grp, role) && isObj(grpRules) && isObj(grpRules[key]) && isBool(grpRules[key][grp])
        && !(role === 'field' && grpRules[key][grp] === true && !a.def.field && !a.fieldGrant)) return { allow: grpRules[key][grp], src: 'grp' };
    if (isObj(rules) && isObj(rules[key]) && isBool(rules[key][role])) return { allow: rules[key][role], src: 'role' };
    if (a.def[role] && nogrpDeny(isObj(grpRules) ? grpRules[key] : null, grp, role)) return { allow: false, src: 'nogrp' };
    return { allow: !!a.def[role], src: 'default' };
  }

  /* メニューのボタンのリンク先 → 開く前に確かめるアプリ（無ければ null＝確かめの無いアプリ）。
     同じリンク先のアプリが先。無ければ、同じサイトのファイル名が同じで ? や # の付かないアプリ（誕生日一覧 → 入居者マスタ）。操作の許可（op）は当てない */
  function appOfHref(href) {
    var h = String(href == null ? '' : href), i;
    for (i = 0; i < APPS.length; i++) if (!APPS[i].op && APPS[i].href === h) return APPS[i];
    if (/^[a-z][a-z0-9+.-]*:/i.test(h) || h.charAt(0) === '.' || h.charAt(0) === '/') return null;
    var base = h.split('#')[0].split('?')[0];
    for (i = 0; i < APPS.length; i++) if (!APPS[i].op && APPS[i].href === base) return APPS[i];
    return null;
  }
  /* メニューのボタンを、その人に出すか（純関数・メニューとアプリの使える人の画面が同じものを使う・2026-12-29 本人指示「使えないアカウントにはボタンも表示されない」）。
     acc = app_access_mine の答えの形 {rules, mine, grp, grpRules}。
     確かめのあるアプリのボタンは effective と同じ答え。確かめの無いアプリのボタンは、
     その人だけの決まり → 区分の決まり → 段の決まり（grpRules[リンク先].office／field）→ 出す。
     返す src: admin／acct／grp／role／nogrp（区分の付け忘れの守り）／default。app は当たったアプリ（無ければ null） */
  function tileAllowed(href, role, acc) {
    var a = appOfHref(href), c = isObj(acc) ? acc : {};
    if (role === 'admin') return { allow: true, src: 'admin', app: a };
    if (a) { var e = effective(a.key, role, c.rules, c.mine, c.grp, c.grpRules); return { allow: e.allow, src: e.src, app: a }; }
    if (role !== 'office' && role !== 'field') return { allow: true, src: 'default', app: null };
    var h = String(href == null ? '' : href);
    if (isObj(c.mine) && isBool(c.mine[h])) return { allow: c.mine[h], src: 'acct', app: null };
    var g = isObj(c.grpRules) && isObj(c.grpRules[h]) ? c.grpRules[h] : null;
    if (g && grpOk(c.grp, role) && isBool(g[c.grp])) return { allow: g[c.grp], src: 'grp', app: null };
    if (g && isBool(g[role])) return { allow: g[role], src: 'role', app: null };
    if (nogrpDeny(g, c.grp, role)) return { allow: false, src: 'nogrp', app: null };
    return { allow: true, src: 'default', app: null };
  }
  /* メニューで隠すリンク先の一覧（純関数）。hrefs はメニューのボタンのリンク先。管理者・役割の分からない時は何も隠さない */
  function hiddenHrefs(hrefs, role, acc) {
    var out = [];
    if (role !== 'office' && role !== 'field' || !Array.isArray(hrefs)) return out;
    hrefs.forEach(function (h) { if (typeof h === 'string' && out.indexOf(h) < 0 && !tileAllowed(h, role, acc).allow) out.push(h); });
    return out;
  }

  /* 管理者専用のボタンのうち、この人にも出してよいリンク先（純関数・本人指示 2026-12-31）。開ける区分が固定のアプリ（給与）で、その区分の人の時だけ。
     メニューは、この一覧にある時だけ出す（読めない・確かめられない時は出さない） */
  function grantHrefs(role, acc) {
    var c = isObj(acc) ? acc : {};
    if (role !== 'office' && role !== 'field') return [];
    return APPS.filter(function (a) { return a.onlyGrp && effective(a.key, role, c.rules, c.mine, c.grp, c.grpRules).allow; }).map(function (a) { return a.href; });
  }

  /* 開く前の確かめを持たない画面の「軽い確かめ」（第2段・2026-12-29 本人指示「第2段も進めて」）。
     その画面のメニューのボタンのリンク先（SOFT の値）が、ログインしている人に「出さない」と決まっている時だけ画面を覆う。
     ログインしていない・確かめられない・決まりを読めない・管理者 の時は覆わない（今までどおり開く）。
     ＝部品が読めなくても画面は動く。データの守りではない（データは今までどおり段とデータベースが決める）。 */
  var SOFT = {
    'weight-record.html': { href: 'weight-record.html', nm: '体重管理' },
    'care-schedule.html': { href: 'care-schedule.html', nm: '週間計画' },
    'support-overview.html': { href: 'visit-overview.html', nm: '週間計画俯瞰' },
    'facesheet.html': { href: 'facesheet.html', nm: 'フェイスシート' },
    'genogram.html': { href: 'genogram.html', nm: 'ジェノグラム' },
    'patch-calendar.html': { href: 'patch-calendar.html', nm: '貼り薬カレンダー' },
    'moushiokuri-viewer.html': { href: 'moushiokuri-viewer.html', nm: '申送ビューア' },
    'supplies.html': { href: 'supplies.html', nm: '消耗品管理' },
    'daycare-roster.html': { href: 'daycare-roster.html', nm: 'デイ利用表' },
    /* 別の正本から配る3画面（読み込みの行は正本に書く）と、同じサイトの別のフォルダのアプリ（鍵はメニューのボタンのリンク先・第3段 2026-12-29） */
    'shift-app.html': { href: 'shift-app.html', nm: 'シフト作成', drag: true },
    'work-schedule.html': { href: 'work-schedule.html', nm: 'ワークスケジュール', drag: true },
    'shift-analyzer.html': { href: 'shift-analyzer.html', nm: '過去シフト分析' },
    /* tk＝そのアプリのログインの控えの名前（ほかのアプリの控え＝別の人の証明で聞かない）。also＝同じアプリを開くほかのボタン（1つでも「出す」なら覆わない）。
       drag＝指・マウスで動かす編集のある画面（押しただけでも「触った」に数える）（反証レビュー 2026-12-29） */
    'https://th-su.github.io/haiben-record/haiben-record.html': { href: 'https://th-su.github.io/haiben-record/haiben-record.html', nm: '排泄ケア記録', tk: 'sb-jhbernqawjrzqwrmqrih-auth-token' },
    'https://th-su.github.io/care-log/': { href: 'https://th-su.github.io/care-log/', nm: 'ケアログ', tk: 'sb-jhbernqawjrzqwrmqrih-auth-token', also: ['https://th-su.github.io/care-log/#/record/daycare'] },
    'https://th-su.github.io/kitchen-app/': { href: 'https://th-su.github.io/kitchen-app/', nm: '厨房メニュー管理', tk: 'kitchen-app-auth' }
  };
  function softOfHref(href) {
    for (var k in SOFT) if (Object.prototype.hasOwnProperty.call(SOFT, k) && SOFT[k].href === href) return SOFT[k];
    return null;
  }
  /* 純関数。返す {block, why, role, src}。block が真の時だけ覆う */
  function softDecide(href, hasSession, st, mine) {
    var no = { block: false };
    if (!softOfHref(href) || !hasSession || !st || !st.status) return no;
    if (st.status !== 'ok') return no;   // 6桁の前の管理者（mfa_verify・mfa_enroll）は覆わない（管理者を事務所の決まりで止めない）
    if (!isObj(mine) || mine.error || mine.missing) return no;
    var role = mine.role;
    if (role !== 'office' && role !== 'field') return no;
    var t = tileAllowed(href, role, mine);
    if (t.allow) return no;
    var a = softOfHref(href), acc = { rules: mine.rules, mine: mine.mine, grp: mine.grp, grpRules: mine.grpRules };
    if (a && a.also) for (var i = 0; i < a.also.length; i++) if (tileAllowed(a.also[i], role, acc).allow) return no;
    return { block: true, why: 'role', role: role, src: t.src };
  }

  /* 確かめた材料から結論を出す（純関数）。
     hasSession: 端末にログインの印があるか／st: SUAuth.check() の答え（無い・例外は null）
     mine: app_access_mine の答え {role, rules, mine, grp, grpRules}・関数がまだ無い時は {missing:true}・失敗は {error:true}・呼んでいない時は null
     返す why: ok／signedout／denied／error／role（役割・決まりで開けない）／unknown */
  function decide(key, hasSession, st, mine) {
    if (!appOf(key)) return { allow: false, why: 'unknown' };
    if (!hasSession) return { allow: false, why: 'signedout' };
    if (!st || !st.status) return { allow: false, why: 'error' };
    if (st.status === 'signed_out') return { allow: false, why: 'signedout' };
    if (st.status === 'denied') return { allow: false, why: 'denied' };
    if (st.status === 'error') return { allow: false, why: 'error' };
    var role;
    var mfaPending = st.status === 'mfa_verify' || st.status === 'mfa_enroll';
    if (mfaPending) role = 'office';   // 6桁の前の管理者は事務所（データベースの my_role と同じ）
    else if (st.status === 'ok') role = st.role;
    else return { allow: false, why: 'error' };
    if (role !== 'admin' && role !== 'office' && role !== 'field') return { allow: false, why: 'denied' };
    if (role === 'admin') return { allow: true, why: 'ok', role: role, src: 'admin' };
    if (!mine || mine.error) return { allow: false, why: 'error', role: role };
    var rules = null, acct = null, grp = null, grpRules = null;
    if (!mine.missing) {
      /* データベースの答えの役割が正（画面の控えより新しい）。無い・知らない役割は使える人に無い扱い */
      if (mine.role !== 'admin' && mine.role !== 'office' && mine.role !== 'field') return { allow: false, why: 'denied' };
      role = mine.role;
      if (role === 'admin') return { allow: true, why: 'ok', role: role, src: 'admin' };
      rules = mine.rules; acct = mine.mine; grp = mine.grp; grpRules = mine.grpRules;
    }
    var e = effective(key, role, rules, acct, grp, grpRules);
    return { allow: e.allow, why: e.allow ? 'ok' : (mfaPending ? 'mfa' : 'role'), role: role, src: e.src };
  }

  function hasSession() {
    try { for (var i = 0; i < localStorage.length; i++) if (SESSION_RE.test(localStorage.key(i) || '')) return true; } catch (e) { /* 読めない端末はログインなし */ }
    return false;
  }
  function authLoad() {
    if (window.SUAuth) return Promise.resolve();
    function has(re) { return Array.prototype.some.call(document.scripts, function (s) { return re.test(String(s.getAttribute('src') || '').split('/').pop()); }); }
    function load(src) {
      return new Promise(function (ok, ng) {
        var s = document.createElement('script'); s.src = BASE + src; s.async = true;
        s.onload = function () { ok(); }; s.onerror = function () { ng(new Error('load')); };
        document.head.appendChild(s);
      });
    }
    function wait(ready) {
      return new Promise(function (ok, ng) { var n = 0; (function tick() { if (ready()) return ok(); if (++n > 100) return ng(new Error('timeout')); setTimeout(tick, 100); })(); });
    }
    var p = window.supabase ? Promise.resolve() : (has(/^supabase-js-/) ? wait(function () { return !!window.supabase; }) : load(V_SB));
    return p.then(function () {
      if (window.SUAuth) return null;
      return has(/^su-auth\.js/) ? wait(function () { return !!window.SUAuth; }) : load(V_AUTH);
    });
  }
  function withTimeout(p, ms) {
    return Promise.race([p, new Promise(function (ok, ng) { setTimeout(function () { ng(new Error('timeout')); }, ms); })]);
  }
  function note(where, e) { try { if (window.SUErrors && typeof SUErrors.note === 'function') SUErrors.note('アプリの使える人: ' + where, e); } catch (x) { /* 記録できなくても止めない */ } }
  var noteNow = note;

  /* 開いた後の確かめ直し（recheck）で、通信の都合で確かめられなかっただけの失敗か（2026-11-21・不具合の自動報告 reports#11 の原因）。
     548分開いたままの PC が目覚めた直後の確かめ直しが15秒で打ち切られ、「確かめられない」が不具合として報告されていた。
     確かめ直しは確かめられなくても画面を止めない（recheck の why==='error'）＝職員に見える症状は無い。
     拾うのは、この部品が自分で作る打ち切り・読み込めない（Error の 'timeout'・'load'）と、supabase-js が通信の失敗を返す
     素のオブジェクト（Error の形でない・message に fetch / network / load failed）だけ。画面のコードの例外（TypeError など）は拾わない。
     開いた時の確かめ（run）は今までどおり全部記録する（覆いが出たまま＝職員に見える） */
  function quietNet(e) {
    if (e instanceof Error) return e.message === 'timeout' || e.message === 'load';
    return !!e && typeof e === 'object' && /failed to fetch|network|load failed/i.test(String(e.message || ''));
  }
  /* 確かめる（一度だけ）。結論 {allow, why, role, src} を返す。例外は外に出さない。
     again: 開いた後の確かめ直し（通信の都合の失敗は記録しない・上の quietNet） */
  function probe(key, fresh, again) {
    function note(where, e) { if (!(again && quietNet(e))) noteNow(where, e); }
    if (!appOf(key)) return Promise.resolve(decide(key, true, null, null));
    if (!hasSession()) return Promise.resolve(decide(key, false, null, null));
    var st = null;
    /* 本人の分（app_access_mine）は、ログインの確かめの控え（su-auth.js の同じタブの5分の控え）が無い時だけ、確かめと同時に聞き始める
       （控えが無い時の確かめは my_account・allowed_accounts の往復がある。その後に本人の分を聞くと往復が1つ増えるため・代表者「進めて」2026-12-05）。
       控えがある時は確かめがすぐ終わるので、今までどおり確かめの後に、要る時だけ聞く（管理者・使える人に無い人には聞かない）。
       同時に聞いた答えを使うのは、確かめの結論が「本人の分が要る」の時だけ。要らない時は答えを捨てる（記録もしない）。
       同時に聞いた答えが断り（error。supabase-js は通信の失敗も例外でなく error で返す）だった時は、確かめの後にもう一度だけ聞き直す
       （確かめの途中のログインの更新と重なった場合に備える）。この部品の15秒の打ち切りは聞き直さない（待つ時間の上限は直す前と同じ約30秒）。 */
    var early = null;
    function ask() {
      return withTimeout(window.SUAuth.client().rpc('app_access_mine'), 15000).then(function (r) {
        if (r && r.error) {
          var c = r.error.code, m = String(r.error.message || '');
          if (c === 'PGRST202' || /app_access_mine/.test(m) && /could not find|not find the function/i.test(m)) return { mine: { missing: true } };
          if (c === '42501') return { mine: { role: null } };   // 使える人に無い・止められた
          return { mine: { error: true }, dbErr: r.error };
        }
        var d0 = r && r.data;
        if (!isObj(d0) || d0.ok !== true) return { mine: { error: true } };
        return { mine: { role: d0.role, rules: isObj(d0.rules) ? d0.rules : null, mine: isObj(d0.mine) ? d0.mine : null,
          grp: typeof d0.grp === 'string' ? d0.grp : null, grpRules: isObj(d0.grpRules) ? d0.grpRules : null } };
      }, function (e) { return { thrown: e }; });
    }
    /* 控えが「使える」形で残っているか（期限切れの控えは su-auth.js が使わず消しもしないので、期限まで見る・反証レビュー 2026-12-05） */
    function memoHeld() {
      try {
        var o = JSON.parse(sessionStorage.getItem('su_auth_ok_v1') || 'null');
        return !!o && o.v === 1 && typeof o.u === 'number' && Date.now() < o.u;
      } catch (e) { return false; }
    }
    return withTimeout(authLoad().then(function () {
      if (!fresh && !memoHeld()) { try { early = ask(); } catch (e) { early = null; } }
      return window.SUAuth.check(fresh ? { fresh: true } : undefined);
    }), 15000)
      .then(function (s) {
        st = s;
        /* 端末にログインの印が残っているのに「ログインしていない」と答えた時は、期限切れの更新が通信の失敗で通らなかった場合がある
           （supabase-js は通信の失敗では印を消さない）。確かめられない扱いにして「もう一度確かめる」を出す（反証レビューの指摘） */
        if (st && st.status === 'signed_out' && hasSession()) st = { status: 'error' };
        /* データベースに聞くまでもない結論（ログインなし・使える人に無い・確かめられない・管理者）はここで決める */
        var pre = decide(key, true, st, { missing: true });
        if (pre.why === 'signedout' || pre.why === 'denied' || pre.why === 'error' || pre.why === 'unknown' || pre.src === 'admin') return { pre: pre };
        var got = early ? early.then(function (x) { return x.dbErr ? ask() : x; }) : ask();
        return got.then(function (x) {
          if (x.thrown) throw x.thrown;
          if (x.dbErr) note('本人の分を読めない', x.dbErr);
          return x;
        });
      })
      .then(function (x) { return x.pre || decide(key, true, st, x.mine); })
      .catch(function (e) { note('確かめられない', e); return decide(key, true, st && st.status === 'ok' ? st : null, { error: true }); });
  }

  // ─── 覆いの画面 ───
  var MSG = {
    field: 'このページは事務所・管理者のアカウントでだけ開けます。いまのアカウント（現場）では開けません。事務所・管理者の Google アカウントでログインし直してください。',
    role: 'このページは、いまのアカウント（{r}）では開けません。開ける人は、管理者が「アプリの使える人」の画面で決めています。開く必要がある時は、管理者に伝えてください。',
    signedout: 'このページはログインしてから開きます。事務所・管理者の Google アカウントでログインしてください。',
    denied: 'このアカウントは、介護ツールを使える人に入っていないか、止められています。管理者に確かめてください。',
    error: 'ログインを確かめられませんでした。電波・Wi-Fi を確かめてから「もう一度確かめる」を押してください。',
    mfa: '管理者のアカウントは、ログインの画面で2段階認証（認証アプリの6桁）を済ませると開けます。',
    unknown: 'このページの決まりを読めませんでした。ページを読み込み直してください。'
  };
  /* 覆いの理由 → 使い方の言葉のまとまりの印（help-find-calc.js の GATE_TOPIC と同じ） */
  var HELP_TOPIC = { field: 'open', role: 'open', denied: 'open', unknown: 'open', signedout: 'login', mfa: 'login', error: 'offline' };
  var box = null, mo = null;
  function inertOne(c) {
    if (c !== box && c.setAttribute && !c.hasAttribute('inert')) { c.setAttribute('inert', ''); c.setAttribute('data-sug-inert', ''); }
  }
  function ensureCss() {
    try {
      if (document.querySelector('link[data-su-app-gate]')) return;
      var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = BASE + V_CSS; l.setAttribute('data-su-app-gate', '');
      (document.head || document.documentElement).appendChild(l);
    } catch (e) { /* 見た目が付かなくても、文字とボタンは出る */ }
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function nextName() { if (BASE) return ''; var m = /([a-z0-9][a-z0-9-]*\.html)$/.exec(location.pathname || ''); return m ? m[1] : ''; }
  function show(d, name) {
    ensureCss();
    if (!document.body) { document.addEventListener('DOMContentLoaded', function () { show(d, name); }); return; }
    if (!box) {
      box = el('div', 'sug');
      box.id = 'su-app-gate';
      box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-labelledby', 'sug-h');
      document.body.appendChild(box);
    }
    document.documentElement.classList.add('sug-on');
    /* 覆いの下の画面は押せない・Tab で入れない・読み上げない（inert）。覆いの下のボタンで通信を起こさせない（反証レビューの指摘）。
       開いている窓（showModal）は覆いより上に出て覆いのボタンを押せなくするので閉じる。後から足された部品（不具合を報告のボタン等）にも付ける */
    try { Array.prototype.forEach.call(document.querySelectorAll('dialog[open]') || [], function (dl) { try { dl.close(); } catch (e) { dl.removeAttribute('open'); } }); } catch (e) { /* 何もしない */ }
    Array.prototype.forEach.call(document.body.children || [], inertOne);
    try {
      if (!mo && typeof MutationObserver === 'function') {
        mo = new MutationObserver(function (list) {
          if (!box) return;
          list.forEach(function (m) { Array.prototype.forEach.call(m.addedNodes || [], function (n) { if (n.nodeType === 1 && n.parentNode === document.body) inertOne(n); }); });
        });
        mo.observe(document.body, { childList: true });
      }
    } catch (e) { /* 見張れなくても、出した時の子には付いている */ }
    box.textContent = '';
    var cd = el('div', 'sug-cd');
    if (!d) {
      var sp = el('p', 'sug-spin', 'ログインを確かめています…');
      sp.id = 'sug-h';
      cd.appendChild(sp);
      box.appendChild(cd);
      return;
    }
    var h = el('h2', 'sug-h', d.why === 'error' ? '確かめられませんでした' : (d.why === 'signedout' ? 'ログインしてください' : (d.why === 'mfa' ? '2段階認証を済ませてください' : 'このページは開けません')));
    h.id = 'sug-h';
    cd.appendChild(el('p', 'sug-app', name || ''));
    cd.appendChild(h);
    var t = d.why === 'role' ? ((d.role === 'field' && d.src === 'default') ? MSG.field : MSG.role.replace('{r}', ROLE_LABEL[d.role] || '')) : (MSG[d.why] || MSG.unknown);
    cd.appendChild(el('p', 'sug-msg', t));
    if (d.dirty) cd.appendChild(el('p', 'sug-warn', '保存していない入力があるため、画面は読み込み直さずに残しています。別のタブで開けるアカウントにログインし直すと、この覆いが消え、続きを保存できます。'));
    var acts = el('div', 'sug-acts');
    if (d.why === 'error' || d.why === 'unknown') {
      var b = el('button', 'sug-btn pri', d.why === 'error' ? 'もう一度確かめる' : '読み込み直す');
      b.type = 'button';
      b.addEventListener('click', function () { location.reload(); });
      acts.appendChild(b);
    }
    if (d.why !== 'unknown') {
      var nx = nextName();
      var a = el('a', 'sug-btn' + (d.why === 'error' ? '' : ' pri'), 'ログインの画面へ');
      a.href = BASE + 'login.html' + (nx ? '?next=' + encodeURIComponent(nx) : '');
      acts.appendChild(a);
    }
    /* 断りの文から、使い方の「困っていることから探す」の対処へ1押しで飛ぶ（2026-12-06 本人指示・文は仮置き）。
       印は help-find-calc.js の GATE_TOPIC と同じ値（check/unit/help_find_test.js が確かめる）。画面の名前（ファイル名）だけを渡す */
    var hlp = el('a', 'sug-btn', '対処を見る（使い方）');
    var nxh = nextName();
    hlp.href = BASE + 'help.html?t=' + (HELP_TOPIC[d.why] || 'open') + (HELP_TOPIC[d.why] ? '&why=' + d.why : '') + (nxh ? '&from=' + nxh.replace(/\.html$/, '') : '');
    /* 保存していない入力がある時は、案内（別のタブで…）と同じく別のタブで開く（同じタブで離れて入力を失わない・反証レビュー） */
    if (d.dirty) { hlp.target = '_blank'; hlp.rel = 'noopener'; }
    acts.appendChild(hlp);
    var m = el('a', 'sug-btn', 'メニューへ'); m.href = BASE + 'index.html';
    acts.appendChild(m);
    cd.appendChild(acts);
    box.appendChild(cd);
    try { var f0 = acts.firstChild; if (f0) f0.focus(); } catch (e) { /* 何もしない */ }   // 読み上げは窓の名前（見出し）から始まる
  }
  function hide() {
    if (box && box.parentNode) box.parentNode.removeChild(box);
    box = null;
    try { if (mo) { mo.disconnect(); mo = null; } } catch (e) { /* 何もしない */ }
    try {
      Array.prototype.forEach.call(document.querySelectorAll('[data-sug-inert]') || [], function (c) { c.removeAttribute('inert'); c.removeAttribute('data-sug-inert'); });
    } catch (e) { /* 何もしない */ }
    document.documentElement.classList.remove('sug-on');
  }

  /* 画面の入口から呼ぶ。開けるなら true、開けないなら覆いを出して false で終わる。
     opts.dirty: 保存していない入力があるかを返す関数（開いた後に開けなくなった時、読み込み直してよいかに使う） */
  var gen = 0, watching = null, lastAt = 0;
  function run(key, opts) {
    opts = opts || {};
    var a = appOf(key);
    var name = a ? a.nm : '';
    var my = ++gen;
    show(null, name);
    return probe(key, false).then(function (d) {
      if (my !== gen) return false;
      if (!d.allow) {
        /* 画面が断りの代わりに行き先を決める時（例: 事故報告書を現場のアカウントで開いた時はヒヤリを書く画面へ・2026-12-08）。
           行き先の画面も自分の確かめを通る。onDeny が真を返した時だけ覆いを出さない（例外・偽は今までどおり覆う） */
        var moved = false;
        try { moved = !!(opts.onDeny && opts.onDeny({ why: d.why, role: d.role })); } catch (e) { moved = false; }
        if (!moved) show(d, name);
        return false;
      }
      hide();
      lastAt = Date.now();
      watch(key, name, opts);
      return true;
    });
  }
  function recheck(key, name, opts, fresh) {
    var my = ++gen;
    lastAt = Date.now();
    return probe(key, fresh, true).then(function (d) {
      if (my !== gen) return;
      if (d.allow) { if (box) hide(); return; }   // 開けるアカウントに戻った（入力があって覆いだけ出していた時は覆いを外す）
      if (d.why === 'error') return;               // 開いた後の一時的な通信の失敗では止めない
      var dirty = false;
      try { dirty = !!(opts.dirty && opts.dirty()); } catch (e) { dirty = true; }   // 判断できない＝入力ありとして扱う（黙って捨てない）
      d.dirty = dirty;
      show(d, name);                                // 先に覆う（読み込み直しを「留まる」で取りやめても、画面は覆われたまま）
      if (!dirty) location.reload();
    });
  }
  function watch(key, name, opts) {
    if (watching) return;
    watching = key;
    window.addEventListener('storage', function (e) {
      try { if (e && (e.key === null || SESSION_RE.test(e.key || ''))) recheck(key, name, opts, true); } catch (x) { note('確かめ直し', x); }
    });
    window.addEventListener('pageshow', function (e) {
      try { if (e && e.persisted) recheck(key, name, opts, true); } catch (x) { note('確かめ直し', x); }
    });
    document.addEventListener('visibilitychange', function () {
      try { if (!document.hidden && Date.now() - lastAt > 60000) recheck(key, name, opts, false); } catch (x) { note('確かめ直し', x); }
    });
  }

  /* 別のフォルダのアプリ（自分のログインの部品を持つ）では、ログインの部品（su-auth.js・supabase-js）を足さない（同じ控えを2つの部品が更新し合わないため）。
     端末のログインの控えの証明を読むだけで本人の決まり（app_access_mine）を1回聞く。控えは書き換えない・更新しない。
     期限切れ・読めない・断られた時は覆わない。住所と鍵は su-auth.js と同じ公開用の物（これだけでは何も読めない・試験が同じ値かを確かめる） */
  var SB_URL = 'https://jhbernqawjrzqwrmqrih.supabase.co';
  var SB_PUB = 'sb_publishable_D8mWQenb7E8q7q6On45HaQ_GKxAE_zI';
  function tokenOf(key) {
    try {
      var v = JSON.parse(localStorage.getItem(key) || 'null');
      if (!isObj(v) || typeof v.access_token !== 'string' || !v.access_token || !(Number(v.expires_at) * 1000 > Date.now() + 5000)) return '';
      /* 2段階認証を登録した人（管理者）が6桁を通す前は、データベースが事務所と答えるので確かめない（管理者を事務所の決まりで覆わない） */
      var fs = isObj(v.user) && Array.isArray(v.user.factors) ? v.user.factors : [];
      var hasMfa = fs.some(function (f) { return isObj(f) && f.status === 'verified'; });
      if (hasMfa) {
        var pl = JSON.parse(atob(String(v.access_token.split('.')[1] || '').replace(/-/g, '+').replace(/_/g, '/')));
        if (!isObj(pl) || pl.aal !== 'aal2') return '';
      }
      return v.access_token;
    } catch (e) { return ''; }
  }
  function softProbeOut(href) {
    var a0 = softOfHref(href), tk = a0 && a0.tk ? tokenOf(a0.tk) : '';
    if (!tk || typeof fetch !== 'function') return Promise.resolve({ block: false });
    return withTimeout(fetch(SB_URL + '/rest/v1/rpc/app_access_mine', { method: 'POST', cache: 'no-store',
      headers: { 'apikey': SB_PUB, 'Authorization': 'Bearer ' + tk, 'Content-Type': 'application/json' }, body: '{}' })
      .then(function (r) { return r.ok ? r.json() : null; }), 15000)
      .then(function (d0) {
        if (!isObj(d0) || d0.ok !== true) return { block: false };
        return softDecide(href, true, { status: 'ok', role: d0.role }, { role: d0.role, rules: isObj(d0.rules) ? d0.rules : null, mine: isObj(d0.mine) ? d0.mine : null,
          grp: typeof d0.grp === 'string' ? d0.grp : null, grpRules: isObj(d0.grpRules) ? d0.grpRules : null });
      })
      .catch(function () { return { block: false }; });
  }
  /* 軽い確かめを1回行う。例外は外に出さない・確かめられない時は何もしない */
  var softOn = null;
  function softProbe(href, fresh) {
    if (BASE) return softProbeOut(href);
    if (!hasSession()) return Promise.resolve({ block: false });
    var st = null;
    return withTimeout(authLoad().then(function () { return window.SUAuth.check(fresh ? { fresh: true } : undefined); }), 15000)
      .then(function (s) {
        st = s;
        if (!st || st.status !== 'ok' || st.role === 'admin') return null;
        return withTimeout(window.SUAuth.client().rpc('app_access_mine'), 15000);
      })
      .then(function (r) {
        var d0 = r && !r.error ? r.data : null;
        if (!isObj(d0) || d0.ok !== true) return { block: false };
        return softDecide(href, true, st, { role: d0.role, rules: isObj(d0.rules) ? d0.rules : null, mine: isObj(d0.mine) ? d0.mine : null,
          grp: typeof d0.grp === 'string' ? d0.grp : null, grpRules: isObj(d0.grpRules) ? d0.grpRules : null });
      })
      .catch(function () { return { block: false }; });
  }
  function soft(page) {
    var a = Object.prototype.hasOwnProperty.call(SOFT, page) ? SOFT[page] : null;
    if (!a || softOn) return Promise.resolve(false);
    softOn = a;
    /* 入力を始めた後に覆う時は、保存していない入力の案内を出し、使い方は別のタブで開く（黙って離れさせない）。
       開いている窓（dialog）がある間は覆わず、閉じてから覆う（窓を勝手に閉じて入力を失わせない・反証レビュー 2026-12-29） */
    var touched = false, covered = false;
    try {
      document.addEventListener('input', function () { touched = true; }, true);
      document.addEventListener('change', function () { touched = true; }, true);
      if (a.drag) document.addEventListener('pointerdown', function () { touched = true; }, true);
    } catch (e) { /* 案内を出さないだけ */ }
    function cover(d, my) {
      if (my !== gen) return;
      var open = null;
      try { open = document.querySelector('dialog[open]'); } catch (e) { open = null; }
      if (open) { setTimeout(function () { cover(d, my); }, 2000); return; }
      d.dirty = touched;
      covered = true;
      show(d, a.nm);
    }
    function go(fresh) {
      var my = ++gen;
      return softProbe(a.href, fresh).then(function (d) {
        if (my !== gen) return false;
        if (d.block) { cover(d, my); return true; }
        if (covered) { covered = false; if (box) hide(); }
        return false;
      });
    }
    try {
      window.addEventListener('storage', function (e) { try { if (e && (e.key === null || SESSION_RE.test(e.key || ''))) go(true); } catch (x) { /* 覆わない */ } });
      window.addEventListener('pageshow', function (e) { try { if (e && e.persisted) go(true); } catch (x) { /* 覆わない */ } });
      /* 覆っている間に画面へ戻った時は確かめ直す（管理者が決まりを直したら、読み込み直さずに開く） */
      document.addEventListener('visibilitychange', function () { try { if (!document.hidden && covered) go(true); } catch (x) { /* 今のまま */ } });
    } catch (e) { /* 覆わない */ }
    return go(false);
  }
  /* 今の画面の表の鍵（純関数）。care-tools の画面はファイル名、別のフォルダのアプリはメニューのリンク先と同じ道（/アプリ/ と /アプリ/index.html は同じ） */
  function softKeyOf(href, base) {
    try {
      var u = new URL(String(href || '')), path = u.pathname.replace(/index\.html$/, '');
      if (!base) { var f = u.pathname.split('/').pop(); return Object.prototype.hasOwnProperty.call(SOFT, f) ? f : null; }
      for (var k in SOFT) if (Object.prototype.hasOwnProperty.call(SOFT, k) && /^https:/.test(k) && new URL(k).pathname === path) return k;
    } catch (e) { /* 分からない画面は覆わない */ }
    return null;
  }
  /* 読み込みの行を持たない画面（別の正本から配る3画面・別のフォルダのアプリ）は、どの画面にもある丸の部品（su-appnav.js）がこの部品を読み、ここを呼ぶ。
     base は丸の部品が決めた care-tools の置き場（care-tools の画面では ''）。表に無い画面では何もしない */
  function softAuto(base) {
    try {
      if (softOn) return false;
      if (typeof base === 'string' && base && !BASE) BASE = baseOf(base + 'su-app-gate.js', location.href);
      var k = softKeyOf(location.href, BASE);
      if (!k) return false;
      soft(k);
      return true;
    } catch (e) { return false; }
  }
  try {
    var softPage = SELF && SELF.getAttribute ? SELF.getAttribute('data-soft') : null;
    if (softPage) { if (softPage === 'auto') softAuto(''); else soft(softPage); }
  } catch (e) { /* 覆わない＝今までどおり開く */ }

  window.SUAppGate = { SOFT: SOFT, softOfHref: softOfHref, softDecide: softDecide, soft: soft, softAuto: softAuto, softKeyOf: softKeyOf, baseOf: baseOf, APPS: APPS, FIXED: FIXED, ROLE_LABEL: ROLE_LABEL, GROUPS: GROUPS, grpOk: grpOk, effective: effective, decide: decide, run: run,
    appOfHref: appOfHref, tileAllowed: tileAllowed, hiddenHrefs: hiddenHrefs, grantHrefs: grantHrefs };
})();
