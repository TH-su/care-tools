/* xss_census_test.js — 公開中の全 .html・.js の HTML の代入の点検表（2026-10-25・本人指示）
 *
 * 公開されるファイル（.gitignore のホワイトリストで公開されるもの＝git ls-files に出る .html・.js）を全部読み、
 * innerHTML・outerHTML への代入（+= を含む）と insertAdjacentHTML の呼び出しを1か所ずつ拾い、下の点検表と突き合わせる。
 *   (a) 公開中の対象ファイルが全部、点検表に載っている（新しいファイルは点検表に足すまで落ちる。消えたファイルが表に残っていても落ちる）
 *   (b) ファイルごとに、実物の代入の一覧と点検表の一覧が一致する（増えた・減った・文が変わったで落ちる。合わない文をそのまま出す）
 *   (c) 区分が3つのどれか
 * ★区分が正しいか（本当に esc を通っているか・本当に数だけか）は、点検した人の責任。この試験が見るのは「登録と実物の一致」だけ。
 *   代入を足した・直した時は、入る値を読んで区分を決めてから点検表を直す。利用者・職員の入力やサーバーの文が
 *   esc を通らずに入る代入は、区分を偽って載せない（直すか、代表者に知らせる）。
 *
 * 区分（3つだけ）
 *   固定の文    … 空文字・固定の文字列・固定の骨組み（値は後から textContent 等で入れる）
 *   esc を通る  … 記録・名簿・利用者・職員・自由入力・サーバーの文が esc・escHtml・escapeHtml・escText 等を通って入る
 *   数だけ      … 数・日付の数・決まった表の値（画面の中の定数の表）だけで組み立てる
 *
 * 文の取り方（行番号は使わない）
 *   ・.html は <script> の中（src の無いもの。application/json・importmap は除く）、.js はファイル全体を読む
 *   ・コメント・文字列・正規表現の中は数えない。ただし、コメント・文字列の中に代入の形が出てきたら落とす
 *     （読み取りの誤りで本物の代入を見落とさないため。そういう書き方をした時は書き方を変える）
 *   ・1文 ＝ 代入の左辺の始まり（同じ行の直前の ; { } , または行頭の後）から右辺の終わり（; , 閉じ括弧・式が続かない改行）まで。
 *     insertAdjacentHTML は対応する ) まで。前後の空白を落とし、連続する空白（改行を含む）を1つの空白にする
 *   ・<script> の外（HTML の属性など）に代入の形があったら落とす（CSP で onclick 等は使わない決まり）
 *
 * 除外（同梱した外部の部品。介護ツール自身のコードは除外しない）は下の EXCLUDE_* に理由つきで書く。
 * 除外に当たる物が見つからなくなった時も落とす（除外の一覧が古いまま残らないように）。
 * 架空データ・本番データは使わない（公開ファイルのソースだけを読む）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const T0 = Date.now();

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info === undefined ? '' : '  → ' + String(info).slice(0, 4000))); }
}

/* ══════════════ 除外（同梱した外部の部品）══════════════ */
/* ファイルごと除外する部品。名前の形と、中身の先頭の印の両方が合った時だけ除外する（名前だけ似せたファイルは数える） */
const EXCLUDE_FILES = [
  { re: /^supabase-js-[\d.]+\.js$/, head: '@supabase/supabase-js', why: 'Supabase の公式部品（npm の原本をそのまま同梱）' },
  { re: /^jspdf-[\d.]+\.umd\.js$/, head: 'jsPDF', why: 'jsPDF（PDF を作る部品・原本のまま）' },
  { re: /^chart-js-[\d.]+\.umd\.js$/, head: 'chart.js', why: 'Chart.js（グラフの部品・npm の原本のまま）' },
  { re: /^konva-[\d.]+\.min\.js$/, head: 'Konva JavaScript Framework', why: 'Konva（家族構成図の描画の部品・npm の原本のまま・2026-11-08 に画面の中から切り出した）' },
  { re: /^universe-sandbox\/vendor\/three\.module\.js$/, head: 'Three.js Authors', why: 'three.js（3D の部品・原本のまま）' },
  { re: /^universe-sandbox\/vendor\/OrbitControls\.js$/, head: 'OrbitControls performs orbiting', why: 'three.js の OrbitControls（原本のまま）' }
];
/* フォルダごと除外する物 */
const EXCLUDE_DIRS = [
  { dir: 'check/', why: '検証道具（試験・撮影の道具。画面からは読まれない。試験の中の偽の document や、この点検表の文字列自体を数えてしまうため）' }
];
/* HTML の中に丸ごと埋め込んだ部品（その <script> 1つを除外）。先頭の印の両方が合った時だけ */
const EXCLUDE_BLOCKS = [
  /* 家族構成図に埋め込んでいた Konva は、2026-11-08 に konva-9.3.22.min.js へ切り出した（上の EXCLUDE_FILES） */
];
/* 部品をまとめた成果物の中の、部品側の文（ちょうどこの文だけを除外する） */
const EXCLUDE_STMTS = [
  { file: 'mailer/public/app.js', stmt: 'if(e.namespaceURI!=="http://www.w3.org/2000/svg"||"innerHTML"in e)e.innerHTML=t', why: 'SilverMail の画面の束（esbuild）に入った React（react-dom）の内部。dangerouslySetInnerHTML を入れる所' },
  { file: 'mailer/public/app.js', stmt: 'Io.innerHTML="<svg>"+t.valueOf().toString()+"</svg>"', why: '同上（react-dom の SVG 用の内部）' },
  { file: 'mailer/public/app.js', stmt: 'e.innerHTML="<script><\\/script>"', why: '同上（react-dom が script 要素を作る内部）' }
];

/* ══════════════ 文の取り出し（EXTRACT-BEGIN）══════════════ */
const KW = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'yield', 'await', 'instanceof']);
/* コードの文字だけ 1 にする（コメント・文字列・テンプレートの文字の所・正規表現は 0。テンプレートの ${ } の中はコード） */
function codeMask(s) {
  const n = s.length, m = new Uint8Array(n), stack = [];
  let i = 0, brace = 0, last = '';
  function tmpl() {
    while (i < n) {
      const c = s[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { i++; last = 'x'; return; }
      if (c === '$' && s[i + 1] === '{') { i += 2; stack.push(brace); brace++; last = '{'; return; }
      i++;
    }
  }
  while (i < n) {
    const c = s[i], d = s[i + 1];
    if (c === '/' && d === '/') { while (i < n && s[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { const e = s.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === "'" || c === '"') {
      i++;
      while (i < n && s[i] !== c && s[i] !== '\n') { if (s[i] === '\\') i++; i++; }
      i++; last = 'x'; continue;
    }
    if (c === '`') { i++; tmpl(); continue; }
    if (c === '/' && (last === '' || '(,=:[!&|?{};+-*%<>~^'.includes(last) || KW.has(last))) {
      i++; let cls = false;
      while (i < n && s[i] !== '\n') {
        const e = s[i];
        if (e === '\\') { i += 2; continue; }
        if (e === '[') cls = true; else if (e === ']') cls = false;
        else if (e === '/' && !cls) break;
        i++;
      }
      i++; while (i < n && /[a-z]/.test(s[i])) i++;
      last = 'x'; continue;
    }
    if (c === '{') brace++;
    if (c === '}') {
      if (stack.length && stack[stack.length - 1] === brace - 1) { stack.pop(); brace--; i++; tmpl(); continue; }
      brace--;
    }
    m[i] = 1;
    if (/[A-Za-z0-9_$]/.test(c)) {
      let j = i; while (j < n && /[A-Za-z0-9_$]/.test(s[j])) { m[j] = 1; j++; }
      last = s.slice(i, j); if (!KW.has(last)) last = 'x';
      i = j; continue;
    }
    if (!/\s/.test(c)) last = (c === ')' || c === ']') ? 'x' : c;
    i++;
  }
  return m;
}
const CONT_END = '+-*/%?:=&|^<>~!,.([{';   /* 行の終わりがこれなら式は次の行へ続く */
const CONT_START = '+-*/%?:=&|^<>.,';      /* 次の行の始まりがこれなら式は続いている */
function stmtAt(s, m, at, kind, after) {
  let b = at, depth = 0;
  for (let k = at - 1; k >= 0; k--) {
    const c = s[k];
    if (!m[k]) continue;
    if (c === ')' || c === ']') { depth++; b = k; continue; }
    if (c === '(' || c === '[') { if (depth === 0) { b = k + 1; break; } depth--; b = k; continue; }
    if (depth === 0 && (c === ';' || c === '\n' || c === ',' || c === '{' || c === '}')) { b = k + 1; break; }
    b = k;
  }
  let e = s.length; depth = 0;
  if (kind === 'call') {
    for (let k = after - 1; k < s.length; k++) {
      if (!m[k]) continue;
      const c = s[k];
      if ('([{'.includes(c)) depth++;
      else if (')]}'.includes(c)) { depth--; if (depth === 0) { e = k + 1; break; } }
    }
  } else {
    let lastCode = '=';
    for (let k = after; k < s.length; k++) {
      const c = s[k];
      if (!m[k]) { if (!/\s/.test(c)) lastCode = 'x'; continue; }
      if ('([{'.includes(c)) { depth++; lastCode = c; continue; }
      if (')]}'.includes(c)) { if (depth === 0) { e = k; break; } depth--; lastCode = 'x'; continue; }
      if (depth === 0 && (c === ';' || c === ',')) { e = k; break; }
      if (depth === 0 && c === '\n') {
        if (CONT_END.includes(lastCode)) continue;
        let j = k + 1; while (j < s.length && /\s/.test(s[j])) j++;
        if (j < s.length && m[j] && CONT_START.includes(s[j]) && !(s[j] === '/' && (s[j + 1] === '/' || s[j + 1] === '*'))) continue;
        e = k; break;
      }
      if (!/\s/.test(c)) lastCode = c;
    }
  }
  return s.slice(b, e).replace(/\s+/g, ' ').trim();
}
/* 代入の形。[ 'innerHTML' ] の書き方も拾う */
const SINK = /(?:\.\s*(?:innerHTML|outerHTML)|\[\s*['"](?:innerHTML|outerHTML)['"]\s*\])\s*\+?=(?!=)|(?:\.\s*insertAdjacentHTML|\[\s*['"]insertAdjacentHTML['"]\s*\])\s*\(/g;
function extractJs(src) {
  const m = codeMask(src), out = [], hidden = [];
  SINK.lastIndex = 0; let r;
  while ((r = SINK.exec(src))) {
    if (!m[r.index]) { hidden.push(src.slice(Math.max(0, r.index - 60), r.index + 60).replace(/\s+/g, ' ')); continue; }
    out.push(stmtAt(src, m, r.index, r[0].includes('insertAdjacentHTML') ? 'call' : 'assign', r.index + r[0].length));
  }
  return { out, hidden };
}
function scriptBlocks(html) {
  const res = [], re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi; let r;
  while ((r = re.exec(html))) {
    if (/\bsrc\s*=/i.test(r[1])) continue;
    if (/type\s*=\s*["']?(application\/json|importmap)/i.test(r[1])) continue;
    res.push({ body: r[2], start: r.index + r[0].indexOf('>') + 1, end: r.index + r[0].length });
  }
  return res;
}
/* EXTRACT-END */

/* ══════════════ 点検表 ══════════════ */
const F = '固定の文', E = 'esc を通る', N = '数だけ';
const KINDS = [F, E, N];
const CENSUS = {
  "accounts.html": [],
  "accounts-export.js": [],
  "accounts-enroll.js": [],   // 端末登録の QR（2026-11-08）: 代入なし（textContent と createElementNS だけ）
  "accounts-noemail.js": [],  // Google のアカウントが無い現場の職員の代わりの住所（2026-12-12）: 代入なし（文字を返すだけ）
  "accounts-mfa.js": [],   // 2段階認証を外す（2026-12-05）: 代入なし（textContent と replaceChildren だけ）
  "accounts-history.js": [],   // 取り消しと2段階認証の記録（2026-12-06）: 代入なし（textContent と replaceChildren だけ）
  "patch-due-calc.js": [],   // 貼り薬の印なしの数え方の純関数（2026-12-12）: 代入なし（文字と数を返すだけ）
  "patch-marks.js": [],   // 貼り薬カレンダーの貼った印・帯・一覧の紙（2026-12-12）: 代入なし（textContent・createElement・replaceChildren だけ）
  "su-patch-due-badge.js": [],
  "fam-contact-calc.js": [],   // 家族の連絡の順番の確かめと候補の純関数（2026-12-13）: 代入なし（文字と数を返すだけ）
  "su-fam-order-badge.js": [],   // メニューの連絡の順番の札（2026-12-13）: 代入なし（textContent だけ）
  "rec-complete-calc.js": [],   // 記録の完成度の判定の純関数（2026-12-17）: 代入なし（文字と数を返すだけ）
  "su-rc-badge.js": [],   // メニューの記録の欠けの札（2026-12-17）: 代入なし（su-tile-badge.js が textContent で出す）
  "weight-watch-calc.js": [],   // 体重の見張りの判定・渡す形・文の純関数（2026-12-18）: 代入なし（文字と数を返すだけ）
  "su-ww-badge.js": [],   // メニューの体重の見張りの札（2026-12-18）: 代入なし（su-tile-badge.js が textContent で出す）
  "su-hvmed-badge.js": [],   // メニューの受診の結果の薬の確定待ちの札（2026-12-14）: 代入なし（textContent だけ）
  "su-event-badge.js": [],   // メニューの出来事の未確定の札（2026-12-23）: 代入なし（su-tile-badge.js が textContent で出す）
  "res-event-calc.js": [],   // 出来事の届け先の表・文・数え方の純関数（2026-12-23）: 画面に触らない
  "res-event-pages.js": [],  // 出来事の［確定］でデイ利用表・貼り薬カレンダーの口を呼ぶ処理（2026-12-23）: 画面に触らない
  "su-res-event.js": [],     // 出来事から届いた変更の帯（2026-12-23）: 代入なし（createElement と textContent だけ）
  "rm-event.js": [],         // 入居者マスタの出来事の窓（2026-12-23）: 代入なし（createElement・Option・textContent だけ）
  "su-ins-badge.js": [],   // メニューの証の期限の札（2026-12-20）: 代入なし（su-tile-badge.js が textContent で出す）
  "su-anp-badge.js": [],   // メニューの委員会・研修・訓練の札（2026-12-26）: 代入なし（su-tile-badge.js が textContent で出す）
  "resident-list.html": [],     // 入居者一覧表（2026-12-28）: 画面は骨組みだけ
  "resident-list.js": [],       // 同じ画面の描き方: 代入なし（createElement と文字の部品だけ）
  "resident-list-calc.js": [],  // 紙の表の形の純関数: 画面に触らない
  "annual-plan.html": [],  // 委員会・研修・訓練（2026-12-26）: 画面は骨組みだけ
  "anp-calc.js": [],       // 紙の HTML を文字として組むだけ（全部 esc を通す・試験 anp_calc_test の 7）。画面への代入はしない
  "anp-win.js": [],        // 部品（createElement・textContent）だけで組む
  "anp-tabs.js": [],       // 同上
  "anp.js": [
    [E, "box.innerHTML = html"]   /* 紙の箱（#anp-print）だけ。中身は anp-calc.js の yearSheet・recSheet・staffSheet と cmt-meet-calc.js の sheet が、氏名・名前・人が書いた文を全部 esc で組む */
  ],
  "su-paper-badge.js": [],   // メニューの書類の台帳の札（2026-12-26）: 代入なし（su-tile-badge.js が textContent で出す）
  "su-cert-badge.js": [],   // メニューの認定の申請の札（2026-12-30）: 代入なし（su-tile-badge.js が textContent で出す）
  "res-cert-calc.js": [],   // 認定の申請の並べ方・入力の確かめの純関数（2026-12-30）: 画面に触らない
  "res-paper-calc.js": [],   // 書類の台帳の並べ方・居宅へ聞く文の純関数（2026-12-26）: 画面に触らない
  "res-svc-calc.js": [],   // 自費サービスの月の額と入力の読み取りの純関数（2026-12-26）: 画面に触らない
  "res-ins-calc.js": [],   // 証の期限の日数・区分・負担割合証の確かめの一覧と1行の純関数（2026-12-20）: 画面に触らない
  "su-medwatch-badge.js": [],   // メニューの薬の見守りの「気になる」の札（2026-12-15）: 代入なし（textContent だけ）
  "su-fsemg-badge.js": [],   // メニューの救急の紙の項目なしの札（2026-12-21）: 代入なし（textContent だけ）
  "su-six-calc.js": [],   // メニューの今日の数字の計算（2026-12-25）: 代入なし（純関数だけ）
  "su-six.js": [],   // メニューの今日の数字（2026-12-25）: 代入なし（textContent だけ）
  "su-tile-alert.js": [],   // メニューの注意の札を赤い星と小窓にまとめる部品（2026-12-25）: 代入なし（textContent だけ）
  "su-tile-badge.js": [],   // メニューの4つの札の共通の作り（2026-12-16）: 代入なし（textContent だけ）
  "su-medwatch-band.js": [],    // メニューの見守りの帯（2026-12-15）: 代入なし（createElement と textContent だけ・姓・見る点・申し送りの候補の文も textContent）
  "su-medwatch-sweep.js": [],   // 見る点を付ける処理（2026-12-15）: 画面に触らない
  "med-watch-calc.js": [],      // 見る点の振り分けと文の純関数（2026-12-15・表は 2026-12-16 に med-watch-table.js へ分けた）: 画面に触らない
  "med-watch-table.js": [],
  "med-trace-calc.js": [],      // 服薬情報提供書の純関数と PDF の配置（2026-12-19）: 画面に触らない     // 見る点の表だけ（2026-12-16 に分けた）: 画面に触らない
  "fam-contact-pick.js": [   /* 事故報告書・受診連絡の家族の連絡の順番の候補の箱（2026-12-13）。続柄・氏名・時間帯・方法・電話・ボタンの文・断りの文は esc を通す。番号と固定の文のほかは入れない */
    [E, "box.innerHTML = h"]
  ],   // メニューの貼り薬の札（2026-12-12）: 代入なし（textContent だけ）
  "su-cs-health-auto.js": [],   // メニューの毎朝の接続の確かめ（2026-12-13）: 代入なし（隠したフレームを置くだけ・文字を入れない）
  "help-start.js": [],   // 最初の30分で覚える5つ（2026-12-09）: 代入なし（textContent・hidden・属性だけ）
  "login-invite.js": [],   // 招待の案内の紙（2026-12-05）: 代入なし（textContent と replaceChildren だけ）
  "tp-kasan-calc.js": [],   // 加算の要件の判定（2026-12-12）: 代入なし（純関数・画面に触らない）
  "tp-step-calc.js": [],   // 作業の流れの段の判定（2026-12-22）: 代入なし（純関数・画面に触らない）
  "tp-eval-calc.js": [],   // 3か月ごとの評価の下書き（2026-12-17）: 代入なし（純関数・画面に触らない）
  "tp-pack-calc.js": [],   // 書類一式の並びと「あり／無し」（2026-12-30）: 代入なし（純関数・画面に触らない）
  "enroll.html": [],
  "unsent.html": [],
  "unsent.js": [],   // 未送信の一覧（2026-11-14）: 代入なし（textContent だけ）
  "unsent-calc.js": [],
  "so-accept-calc.js": [],
  "visit-recon-calc.js": [],   // 実績と照合の純関数（2026-12-26）: 代入なし（画面に触らない）
  "visit-recon.js": [],   // 実績と照合の窓（2026-12-26）: 代入なし（textContent だけ）
  "tp-ai-diff-calc.js": [],   // 計画書のAIの案（前回との違い）の純関数（2026-12-07）: 代入なし（画面の部品に触らない）
  "enroll.js": [],
  "su-qr.js": [],
  "accounts.js": [],
  "app-access.html": [],
  "app-access.js": [],
  "admission-kpi-calc.js": [],   // 段階ごとの集計（経路別・2026-12-12）: 代入なし（HTML の文字列を返すだけ・値は esc を通す）
  "admission-flow.html": [
    [E, "$('lgrp').innerHTML = defs.map(function (d) { var on = (listGroup === d[0]); return '<button type=\"button\" data-g=\"' + d[0] + '\" class=\"' + (on ? 'on' : '') + '\" aria-pressed=\"' + (on ? 'true' : 'false') + '\">' + esc(d[1]) + '<b>' + n[d[0]] + '</b></button>'; }).join('')"],
    [N, "$('sumbar').innerHTML = fpill('month', '今月の問い合わせ', inThisMonth) + fpill('working', '進行中', working) + fpill('movein', '今月入居予定', moveThisMonth) + fpill('nudge', '連絡待ち', nudgeAll, 'border-color:#ffcc80') + fpill('over', '期限超過', overAll, 'border-color:#f5c6c0') + (listFilter ? '<button class=\"pill f\" id=\"clearF\" type=\"button\">✕ しぼりこみを解除</button>' : '') + (delCount ? '<button class=\"pill\" id=\"toggleDel\" type=\"button\" style=\"cursor:pointer\">' + (showDeleted ? '削除済みを隠す' : '削除済みも表示 (' + delCount + ')') + '</button>' : '') + (canUndo() ? '<button class=\"pill\" id=\"undoBtn\" type=\"button\" style=\"cursor:pointer\">↩ 元に戻す</button>' : '')"],   /* 件数と固定のボタン */
    [F, "box.innerHTML = (listQ || listFilter) ? '<div class=\"empty\">条件に合う案件がありません。<br>検索語を消すか、しぼりこみを解除してください。' + (listGroup !== 'all' ? '<br>上の「すべて」を押すと、ほかの区分の案件も対象になります。' : '') + '</div>' : (listGroup !== 'all' && DB.candidates.some(function (c) { return !c.deleted; })) ? '<div class=\"empty\">この区分の案件はありません。<br>上の「すべて」を押すと全部を表示します。</div>' : '<div class=\"empty\">まだ案件がありません。<br>問い合わせが来たら右下の「＋」で起票してください。</div>'"],
    [E, "box.innerHTML = h"],
    [E, "$('todayBox').innerHTML = h"],
    [E, "$('viewBox').innerHTML = h"],
    [E, "$('tplBox').innerHTML = '<p class=\"note\">いまのステージ（' + esc(stageLabel(c.stage)) + '）までに必要なものへ最初からチェックが入っています。先の段階のものも必要なら入れてください。</p>' + h"],
    [E, "$('cnBody').innerHTML = (nudge ? '<p class=\"note warn\"><b>' + esc(nudge.title) + '</b><br>' + esc(nudge.why) + '</p>' : '') + (href || (ct && ct.fax) ? '<div class=\"acts\" style=\"display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px\">' + (href ? '<a class=\"btn sm pri\" href=\"' + esc(href) + '\">📞 ' + esc(ct.tel) + ' へ発信</a>' : '') + (ct && ct.fax ? '<button class=\"btn sm\" type=\"button\" id=\"cnFax\">📠 FAX ' + esc(ct.fax) + ' をコピー</button>' : '') + '</div>' : '') + '<div class=\"frow\">' + '<div class=\"fld\"><label for=\"cnAt\">日時</label><input id=\"cnAt\" type=\"datetime-local\"></div>' + '<div class=\"fld\"><label for=\"cnPartner\">相手</label><input id=\"cnPartner\" type=\"text\" value=\"' + esc(partner) + '\"></div>' + '<div class=\"fld\"><label for=\"cnMethod\">手段</label><select id=\"cnMethod\">' + METHODS.map(function (m) { return '<option>' + esc(m) + '</option>'; }).join('') + '</select></div>' + '</div><div class=\"fld\" style=\"margin-top:8px\"><label for=\"cnSummary\">内容（1行）</label>' + '<input id=\"cnSummary\" type=\"text\" value=\"' + esc(summary) + '\"></div>'"],
    [N, "sel.innerHTML = FILE_KINDS.map(function (p) { return '<option value=\"' + esc(p[0]) + '\">' + esc(p[1]) + '</option>'; }).join('')"],
    [E, "$('editBox').innerHTML = h"],
    [E, "box.innerHTML = '<div class=\"viewbar\"><button class=\"btn sm\" id=\"shBack\" type=\"button\">← 詳細へ</button><span class=\"sp\"></span>' + (canUndo() ? '<button class=\"btn sm\" id=\"shUndo\" type=\"button\">↩ 元に戻す</button>' : '') + '<button class=\"btn sm\" id=\"shPrint\" type=\"button\">🖨 印刷</button></div>' + '<p class=\"note\">値の欄を押すと、その場で書き換えられます。紙の様式とまったく同じ並びです。</p>' + '<div class=\"shwrap\">' + renderSheetGrid(c, 'edit') + '</div>'"],
    [F, "$('msBody').innerHTML = '<p class=\"note err\">入居者マスタの接続先が未設定です。<a href=\"connection-settings.html\">接続設定</a>で「入居者マスタ」のURL・合言葉を設定してください。</p>'"],
    [E, "$('msBody').innerHTML = '<p style=\"font-size:0.84375rem\">以下の内容で入居者マスタに<b>新規登録</b>します。登録後の変更はマスタ側で行ってください。</p>' + '<table>' + rows.join('') + '</table>' + '<div class=\"fld\" style=\"max-width:16em\"><label for=\"msAdm\">入居日（予定）</label>' + dateCellHtml('msAdm', '', adm, '入居日（予定）') + '</div>' + '<p class=\"note warn\"><b>登録するとその方は週間計画・デイ利用表に「入居済」として出ます。</b>' + '入居者マスタには「入居前」という区別がないためです。入居日より前に登録する場合は、登録後に' + '<a href=\"care-schedule.html\">週間計画</a>でその方を開き「入居前」を押してください。</p>' + (undone.length ? '<p class=\"note warn\">未完了の連携タスクが ' + undone.length + ' 件あります（登録は可能です。未完了の一覧はマスタの「入居までの経過」欄に注記されます）。</p>' : '')"],
    [E, "box.innerHTML = renderPrintSheet(c)"],
    [F, "box.innerHTML = ''"],
    [F, "out.innerHTML = '<p class=\"note err\">受入れ案内の数の部品を読み込めませんでした。画面を読み込み直してください。</p>'"],   /* 受入れ相談の案内の箱の数（2026-12-17）: 固定の断り */
    [F, "out.innerHTML = ''"],
    [E, "out.innerHTML = h"],   /* 受入れ相談の案内の箱の表: 経路「受入れ案内」の数・期間の表記・刷った回数だけで全部 esc を通す（氏名・紹介元は入れない） */
    [F, "out.innerHTML = '<p class=\"note err\">段階ごとの集計の部品を読み込めませんでした。画面を読み込み直してください（下の集計はそのまま使えます）。</p>'"],   /* 段階ごとの集計（経路別）の断りの文・2026-12-12 */
    [F, "out.innerHTML = '<p class=\"note warn\">始めの日と終わりの日を選んでください（始めの日は終わりの日と同じか前にします）。</p>'"],
    [E, "out.innerHTML = (sum.rows.length ? K.renderTables(sum) : '<p class=\"empty\" style=\"padding:8px 0\">この期間に問い合わせのあった案件はありません。</p>') + '<ul class=\"akp-notes\">' + K.notes(sum).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'"],   /* 経路の名前と数は admission-kpi-calc.js の renderTables が esc を通す・注記は esc・氏名は持たない */
    [E, "box.innerHTML = '<div class=\"pk-hd\"><div class=\"pk-t\">入居申込・調整 段階ごとの集計（経路別）</div>' + '<span class=\"su-print-head\" data-su-print-head=\"name date\"></span></div>' + '<p class=\"pk-per\">期間：' + esc(r.label) + '（問い合わせの日）・' + esc(sum.total.n[0]) + '件</p>' + (sum.rows.length ? K.renderTables(sum) : '<p>この期間に問い合わせのあった案件はありません。</p>') + '<ul class=\"akp-notes\">' + K.notes(sum).map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'"],   /* 集計の紙（同じ組み立て・氏名は持たない） */
    [E, "$('akpRange').innerHTML = '<span class=\"akp-d\">' + dateCellHtml('akpFrom', 'aria-label=\"期間の始めの日\"', '', '期間の始めの日') + '</span>' + '<span class=\"akp-sep\">〜</span><span class=\"akp-d\">' + dateCellHtml('akpTo', 'aria-label=\"期間の終わりの日\"', '', '期間の終わりの日') + '</span>'"],   /* 期間の日付の欄（固定の文と dateCellHtml だけ・dateCellHtml は値を esc する） */
    [F, "box.innerHTML = ''"],
    [E, "$('kpiBox').innerHTML = h"],
    [E, "$('syncBody').innerHTML = '<dl class=\"kv\">' + '<dt>台帳の同期先</dt><dd>' + (t.endpoint ? '設定済み（入居申込・調整の専用サーバー）' : AF_LIVE ? '—' : '<span style=\"color:var(--err)\">未設定</span>') + '</dd>' + '<dt>入居者マスタ</dt><dd>' + (m.url ? '設定済み' : AF_MLIVE ? '—' : '<span style=\"color:var(--err)\">未設定</span>') + '</dd>' + '<dt>状態</dt><dd>' + esc($('syncChip').textContent) + (dirty ? '（未送信の変更あり・<a href=\"unsent.html\">未送信の一覧</a>）' : '') + '</dd>' + '<dt>案件</dt><dd>' + DB.candidates.filter(function (c) { return !c.deleted; }).length + '件（削除済み ' + DB.candidates.filter(function (c) { return c.deleted; }).length + '件）</dd>' + (afIsAdmin_ ? '<dt>サーバー版</dt><dd>' + (caps ? esc(asStr(caps.codeVersion) || '不明') : '<span style=\"color:var(--g6)\">未確認</span>') + ' <button class=\"btn sm\" id=\"syPing\" type=\"button\">確認する</button></dd>' + '<dt>サーバーの防御</dt><dd>' + (caps ? esc(asArr(caps.guards).join('・') || 'なし') : '—') + '</dd>' : '<dt>サーバー</dt><dd>' + (caps ? '確認済み' : '<span style=\"color:var(--g6)\">未確認</span>') + ' <button class=\"btn sm\" id=\"syPing\" type=\"button\">確認する</button></dd>') + '</dl>' + (caps && !serverOk ? '<p class=\"note err\">🛑 <b>接続先が入居申込・調整の専用サーバーではありません</b>（応答した名札: ' + esc(asStr(caps.server) || '不明') + '）。<a href=\"connection-settings.html\">接続設定</a>の「入居申込・調整」に、' + '入居申込・調整用に作った Google の受け口の URL が入っているか確認してください。このまま保存すると、相談者の情報が別の置き場へ書き込まれます。</p>' : '') + (caps && serverOk && !guardOk ? (afIsAdmin_ ? '<p class=\"note err\">⚠️ サーバー側の消失ガード（admwipe）が有効になっていません。Apps Script でコードを保存しただけになっていないか確認してください（デプロイ → デプロイを管理 → 鉛筆 → バージョン「新バージョン」→ デプロイ）。</p>' : '<p class=\"note err\">⚠️ サーバーの守りの設定が済んでいません。管理者に伝えてください。</p>') : '') + '<p class=\"note\">接続先の設定は <a href=\"connection-settings.html\">接続設定</a> で行います（このアプリはそこで入れた値を読むだけです）。</p>' + '<h2 style=\"font-size:0.9375rem;margin:12px 0 6px\">端末のバックアップ</h2>' + '<dl class=\"kv\">' + '<dt>いまの保存</dt><dd>' + (cu ? cu.n + '件（' + esc(fmtDt(cu.at)) + '）' : 'なし') + '</dd>' + '<dt>1世代前</dt><dd>' + (b1 ? b1.n + '件（' + esc(fmtDt(b1.at)) + '）<button class=\"btn sm\" id=\"syR1\" type=\"button\" style=\"margin-left:6px\">復元</button>' : 'なし') + '</dd>' + '<dt>2世代前</dt><dd>' + (b2 ? b2.n + '件（' + esc(fmtDt(b2.at)) + '）<button class=\"btn sm\" id=\"syR2\" type=\"button\" style=\"margin-left:6px\">復元</button>' : 'なし') + '</dd>' + (bd ? '<dt>合わせる前の控え</dt><dd>' + bd.n + '件（' + esc(fmtDt(bd.at)) + '）<button class=\"btn sm\" id=\"syRD\" type=\"button\" style=\"margin-left:6px\">復元</button><button class=\"btn sm\" id=\"syRDdel\" type=\"button\" style=\"margin-left:6px\">消す</button></dd>' : '') + '</dl>' + '<div class=\"btn-row\" style=\"justify-content:flex-start\">' + '<button class=\"btn sm\" id=\"syExport\" type=\"button\">⬇️ 控えのファイルに書き出す</button>' + '<button class=\"btn sm\" id=\"syImport\" type=\"button\">⬆️ 控えのファイルから取り込む</button></div>' + '<p class=\"note\">書き出したファイルには合言葉は含まれません。取り込みは<b>置き換えではなく統合</b>です（今ある案件は消えません）。</p>' + (afIsAdmin_ ? '<h2 style=\"font-size:0.9375rem;margin:12px 0 6px\">Google ドライブに残っている書類</h2><div id=\"syDrv\">' + afDrvHtml_() + '</div>' : '')"],
    [E, "el.innerHTML = afDrvHtml_()"],   /* Google ドライブに残っている書類（書類名・案件名・断りの文は esc を通す・2026-12-07） */
    [E, "box.innerHTML = '<p class=\"note\">1件ずつ「どうする」を選んでから押してください。同じ番号の案件がある行・似ている今の案件がある行は、初めは「もうある（足さない）」にしています。' + '「新しく足す」の案件だけを台帳に足し、保存が終わると仕上げ番の窓が閉じます。</p>' + '<div class=\"sb-scroll\"><table><thead><tr><th>番号</th><th>氏名</th><th>段階</th><th>似ている今の案件</th><th>どうする</th></tr></thead><tbody>' + s.rows.map(function (r, i) { var c = r.cand, sim = r.similar.map(function (d) { return esc(d.name || '（氏名なし）') + '（' + esc(stageLabel(d.stage)) + '）'; }); if (r.inDb) sim.unshift('同じ番号の案件がもう台帳にあります'); if (r.inDel) sim.splice(1, 0, '消した案件です'); if (r.prev >= 0) sim.push('上の行と同じ方かもしれません（' + esc(r.prev + 1) + '番）'); return '<tr><td>' + esc(i + 1) + '</td><td>' + esc(c.name || '（氏名なし）') + (c.kana ? '<br><span class=\"sb-kana\">' + esc(c.kana) + '</span>' : '') + '</td>' + '<td>' + esc(stageLabel(c.stage)) + (c.stageDates && c.stageDates.inquiry ? '<br>' + esc(c.stageDates.inquiry) : '') + '</td>' + '<td>' + (sim.length ? sim.join('<br>') : 'ありません') + '</td>' + '<td><select data-sbc=\"' + esc(i) + '\" aria-label=\"' + esc((i + 1) + '番の案件をどうするか') + '\">' + afSbOptions_(r).map(function (k) { return '<option value=\"' + esc(k) + '\"' + (r.choice === k ? ' selected' : '') + '>' + esc(AF_SB_CHOICE[k]) + '</option>'; }).join('') + '</select></td></tr>'; }).join('') + '</tbody></table></div>'"]   /* 仕上げ番から届いた入居相談の一覧（氏名・ふりがな・段階・似ている案件の氏名・番号は esc を通す・2026-12-12） */
  ],
  "ats-calc.js": [],
  "ats.html": [
    [E, "p.innerHTML=h+'</div><p class=\"muted\">職種の入った応募者がいません。詳細の「応募の職種」を入れると比べられます。</p>'"],  // 評価の比較（職種・氏名・面接官・所見は esc を通す・2026-12-06）
    [E, "p.innerHTML=h+'<p class=\"muted\" role=\"status\">読み込んでいます…</p>'"],  // 評価の比較（職種・氏名・面接官・所見は esc を通す・2026-12-06）
    [E, "p.innerHTML=h+'<p class=\"muted\" role=\"status\">読み込んでいます…</p>'"],  // 評価の比較（職種・氏名・面接官・所見は esc を通す・2026-12-06）
    [E, "p.innerHTML=h+'<p class=\"msg warn\" role=\"alert\">'+esc(cmpData.err)+'</p>'"],  // 評価の比較（職種・氏名・面接官・所見は esc を通す・2026-12-06）
    [E, "p.innerHTML=h+'<p class=\"muted\">この職種で、提出済みの評価のある方はまだいません'+(m.none?'（評価の無い方 '+esc(m.none)+' 人）':'')+'。</p>'"],  // 評価の比較（職種・氏名・面接官・所見は esc を通す・2026-12-06）
    [E, "p.innerHTML=h"],  // 評価の比較（職種・氏名・面接官・所見は esc を通す・2026-12-06）
    [E, "p.innerHTML=h"],  // 定着面談（氏名・面談の日・所見・選んだ値は esc を通す・2026-12-12）
    [E, "box.innerHTML=followInner_(a)"],  // 定着面談（氏名・面談の日・所見・選んだ値は esc を通す・2026-12-12）
    [E, "box.innerHTML=followInner_(a)"],  // 定着面談（氏名・面談の日・所見・選んだ値は esc を通す・2026-12-12）
    [F, "g.innerHTML='<h2>この画面は事務所のパソコンで使います</h2><p>この端末は「現場」として設定されているため、採用管理は開きません。</p><p><a class=\"btn\" href=\"index.html\">メニューへ戻る</a></p>'"],
    [E, "g.innerHTML='<h2>管理者だけが使える画面です</h2><p>'+esc(why)+'</p><p><a class=\"btn pri\" href=\"login.html?next=ats.html\">ログインの画面へ</a></p>'"],
    [F, "$('a-pane').innerHTML=''"],
    [F, "$('a-print').innerHTML=''"],
    [E, "b.innerHTML=bodyHtml_(activeList_(base))"],
    [E, "s.outerHTML=sumHtml_(base,endedCount_())"],
    [E, "p.innerHTML=boardHtml_()"],
    [E, "u.innerHTML='<span>'+esc(text)+'</span><button type=\"button\" class=\"btn sm\" data-act=\"undo\">元に戻す</button>'"],
    [F, "u.innerHTML=''"],
    [F, "p.innerHTML=''"],
    [F, "p.innerHTML=''"],
    [E, "p.innerHTML=detailHtml_(a)"],
    [E, "if(c&&a) c.innerHTML=filesInner_(a)"],
    [F, "v.innerHTML=''"],
    [E, "tmp.innerHTML=h.slice(0,h.indexOf('<iframe'))"],
    [E, "else v.innerHTML=h"],
    [E, "if(d&&evalCtx) d.innerHTML=evalHtml_()"],
    [F, "d.innerHTML=''"],
    [F, "d.innerHTML=''"],
    [E, "p.innerHTML=html"],
    [E, "p.innerHTML=html"],
    [E, "p.innerHTML=html"],
    [E, "p.innerHTML=html"],
    [E, "if(p) p.innerHTML=printSchedHtml_()"],
    [F, "if(p) p.innerHTML=''"],
    [E, "if(p) p.innerHTML=printDashHtml_()"],   /* 採用の集計の紙（経路・人数・金額だけ・esc を通す・氏名は出さない・2026-12-08） */
    [F, "if(p) p.innerHTML=''"],
    [F, "if(p) p.innerHTML=''"],
    [E, "if(p) p.innerHTML=printSheetHtml_(printIv)"],
    [F, "p.innerHTML='<h2>集計</h2><p class=\"muted\">読み込んでいます…</p>'"],
    [E, "p.innerHTML=h+'</div>'"],
    [E, "d.innerHTML='<div class=\"dlg-in\"><h2 id=\"a-dlg-h\">'+esc(o.title)+'</h2>'+(o.lines||[]).map(function(l){ return '<p>'+esc(l)+'</p>'; }).join('')+(o.bodyHtml||'')+ '<div class=\"dlg-btns\"><button type=\"button\" class=\"btn\" data-dlg=\"no\">'+esc(o.no||'やめる')+'</button>'+(o.alt?'<button type=\"button\" class=\"btn ng\" data-dlg=\"alt\">'+esc(o.alt)+'</button>':'')+(o.noOk?'':'<button type=\"button\" class=\"btn '+(o.danger?'ngf':'pri')+'\" data-dlg=\"ok\">'+esc(o.ok)+'</button>')+'</div></div>'"]
  ],
  "care-meeting-calc.js": [],
  "care-plan-calc.js": [],
  "meeting-plan-calc.js": [],
  "care-meeting.html": [
    [E, "w.innerHTML=stepsHtml_(ed)"],   /* 2026-12-06: 手順の帯（足りない欄の名前と理由は FIELDS の名前と決まった文・esc を通る） */
    [E, "w.innerHTML=recZoneHtml_(ed,ed.busy||writeStop||!!ed.conflict,true)"],   /* 2026-12-09: 録音の枠（録音の名前・受け口の知らせは esc を通る） */
    [F, "if(el) el.innerHTML=''"],
    [F, "if(g) g.innerHTML='<p>担当者会議の記録は事務所PCだけで使えます</p>'"],
    [F, "if(kind==='nocfg') g.innerHTML='<p>接続設定で入居者マスタの接続先を入れてください</p><p><a class=\"btn\" href=\"connection-settings.html\">接続設定を開く</a></p>'"],
    [E, "el.innerHTML=pickerHtml_(roster,summary,summaryState,summaryErr)"],
    [E, "if(el) el.innerHTML=whoHtml_(cur)"],
    [F, "el.innerHTML=''"],
    [F, "el.innerHTML='<p class=\"al-none\">記録の一覧を読めていないため、期限の知らせは出していません。</p>'"],
    [E, "el.innerHTML=alertsHtml_(alertsFor_(cur,meetings,CareMeetingCalc.todayJST()))"],
    [E, "if(el) el.innerHTML=cur?bulkHtml_()+listHtml_(meetings,ed&&ed.mode==='edit'?ed.meetingId:'',listState,listErr):''"],   /* 2026-12-06: まとめての取り消し（開催日・開催の理由・知らせの文は esc を通る） */
    [F, "el.innerHTML=''"],
    [E, "el.innerHTML=prevHtml_(prevOf_(meetings,ed))"],
    [E, "box.innerHTML=editorHtml_(ed,cur)"],
    [E, "if(st&&ed&&!ed.view) st.innerHTML=nameStateHtml_(ed)"],
    [E, "d.innerHTML='<div class=\"dlg-in\"><h2 id=\"cm-dlg-h\">'+esc(o.title)+'</h2>'+o.lines.map(function(l){return '<p>'+esc(l)+'</p>'}).join('')+ (o.input?'<label class=\"fl\" for=\"cm-dlg-tx\">理由</label><textarea id=\"cm-dlg-tx\" rows=\"3\" aria-describedby=\"cm-dlg-cnt\"></textarea><span class=\"cnt\" id=\"cm-dlg-cnt\">残り '+NOTE_MAX+' 字</span>':'')+ '<div class=\"dlg-btns\"><button type=\"button\" class=\"btn\" data-dlg=\"no\">やめる</button><button type=\"button\" class=\"btn '+(o.danger?'ng':'pri')+'\" data-dlg=\"ok\"'+(o.input?' disabled':'')+'>'+esc(o.ok)+'</button></div></div>'"],
    [F, "d.innerHTML=''"],
    [E, "if(p&&ed&&cur) p.innerHTML=printHtml_(cur,ed.rec,ed.status)"],
    [F, "if(p) p.innerHTML=''"],
    /* 2026-12-09: 次回の担当者会議の候補日と招集の文（候補日・理由・下書きの値・入力欄・出席をお願いする方の所属と氏名は esc を通る） */
    [F, "el.innerHTML=''"],
    [F, "el.innerHTML=''"],
    [E, "el.innerHTML=nextHtml_()"],
    /* 2026-12-16: 前回決めて反映されていない変更の欄（変更の中身・日付・決めたことの語・知らせは esc を通る・描けない時は空にする） */
    [E, "el.innerHTML=carryHtml_()"],
    [F, "el.innerHTML=''"],
    /* 2026-12-18: 体重管理から届いた議題の候補の欄（候補の1行は weight-watch-calc.js が確かめ直した数から組み、esc を通る・描けない時は空にする） */
    [E, "el.innerHTML=wwHtml_()"],
    [F, "el.innerHTML=''"],
    [E, "if(el&&inv) el.innerHTML=invPvHtml_()"],
    [E, "if(p) p.innerHTML=r.ok?invPrintHtml_(r):''"],
    [F, "if(p) p.innerHTML=''"],
    /* 2026-12-12: 期限内に開いた割合の一覧の紙（氏名・根拠・日付・理由の語は esc を通る・刷り終えたら空にする） */
    [E, "if(p) p.innerHTML=r?otPrintHtml_(r):''"],
    [F, "if(p) p.innerHTML=''"],
    /* 2026-12-20: 出席できない方への照会（照会の文の見本と記録の欄・出した照会の欄・照会の文の紙。相手の名前・会議の日・文は esc を通る・描けない時・刷り終えたら空にする） */
    [E, "if(el&&inv&&inv.inq&&inv.inq.open) el.innerHTML=inqPvHtml_()"],
    [E, "el.innerHTML=inqListHtml_()"],
    [F, "el.innerHTML=''"],
    [E, "if(p) p.innerHTML=d?inqPrintHtml_(d):''"],
    /* 2026-12-20 反証レビュー: 照会の回答の一覧だけの描き直し（相手・要点は esc を通る） */
    [E, "if(el&&ed) el.innerHTML=inqEdListHtml_(ed)"],
    [F, "if(p) p.innerHTML=''"]
  ],
  "equip-calc.js": [],
  "kintai-calc.js": [],
  "kintai-leave.js": [],   /* v4（2026-11-20）: 有給の純関数（DOM に触れない） */
  "kintai-36.js": [],      /* v5（2026-11-20）: 36協定の判定の純関数（DOM に触れない） */
  "kintai-monitor.js": [], /* v5（2026-11-20）: 管理者のホームの箱の純関数（DOM に触れない） */
  "kintai-staffing-calc.js": [],   /* 2026-11-28: 今日の人員配置の純関数（決まりの確かめ・数え方。DOM に触れない） */
  "kintai-staffing.js": [],        /* 2026-11-28: 今日の人員配置と設定の決まりの欄。HTML の文を返すだけで代入しない（代入は kintai.js の m.innerHTML の1か所・外からの値は esc） */
  "kintai-shift-check.js": [],   /* 2026-12-25: シフトと勤怠の予定の突き合わせの純関数（DOM に触れない） */
  "kintai-today.js": [],   /* 2026-11-27: ホームの今日の出勤状況（1人1行）の純関数（DOM に触れない） */
  "kintai-sched-hist.js": [],   /* 2026-12-17: シフトの読み込みで変わった予定の純関数（DOM に触れない・文字を返すだけ。代入は kintai.js の m.innerHTML の1か所・外からの値は esc） */
  "kintai-rules.js": [],
  "kintai-shaho.js": [],
  "kintai-cert-calc.js": [],   /* 2026-11-25: 資格の失効の警告の純関数（判定・箱・入力の確かめ。DOM に触れない） */
  "kintai-cert.js": [],        /* 2026-11-25: 資格のタブとホームの箱。HTML の文を返すだけで代入しない（代入は kintai.js の m.innerHTML の1か所・中身は ctx.esc） */   /* 2026-11-25: 社会保険の加入の知らせの純関数（判定・箱・給与の設定の取り出し。DOM に触れない） */
  "kintai-shaho.js": [],   /* 2026-11-25: 社会保険の加入の知らせの純関数（判定・箱・給与の設定の取り出し。DOM に触れない） */
  "kintai-daitai.js": [],   /* 2026-11-25: 代替休暇の純関数（付与・期限・当て方・箱。DOM に触れない） */
  "kintai-holiday.js": [],   /* 2026-11-25: 日本の祝日の算出と会社の休日の純関数（DOM に触れない） */
  "kintai-yearly.js": [],   /* 2026-11-25: 年別・事業所別の集計の純関数（DOM に触れない） */
  "kintai-views.js": [],
  "kintai-list.js": [],
  "kintai-names.js": [],   /* 2026-12-23: 打刻画面の名前。表示は textContent と createElement だけ（代入0か所） */
  "kintai-rejects.js": [],   /* 2026-12-26: 記録されていない打刻の知らせ。表示は textContent と createElement だけ（代入0か所） */
  "kintai-timecard.js": [],   /* 2026-11-30: 個人の月のタイムカードの文を作るだけ（innerHTML へ入れるのは kintai.js の paint・日付・メモ・事業所名・祝日の名前は ctx.esc を通し、数は月の集計の値だけ） */   /* 2026-11-28: 勤怠一覧・シフト表の文を作るだけ（innerHTML へ入れるのは kintai.js の paint・外からの値は esc を通す） */
  "payroll-getsuhen.js": [],   /* 2026-12-26: 社会保険の等級の見直しの札の文を作るだけ（入れるのは payroll.js の put・氏名・手当の名前・金額は esc を通す） */
  "payroll-list.js": [],   /* 2026-11-28: 給与明細一覧・賞与の表の上の段の文を作るだけ（入れるのは payroll.js の put・外からの値は esc を通す） */   /* 2026-11-25: 年別・事業所別・休日のタブの文を作るだけ（innerHTML へ入れるのは kintai.js の paint） */
  "kintai-allow.js": [],   /* 2026-12-08: 手当の自動の数えの純関数（DOM に触れない） */
  "kintai-leave-kinds.js": [],   /* 段B（2026-11-25）: 休暇の種類を足した分・休業の期間・エラー勤務の残り3種の純関数（DOM に触れない） */
  "kintai-extras.js": [],   /* 段A1（2026-11-25）: 日ごとの補助項目の純関数（掃除・合計・表示・CSV の末尾の列。DOM に触れない） */   /* v5（2026-11-20）: 勤怠の決まりの見張り（休憩不足・勤務の間・連続勤務）の純関数（DOM に触れない・総点検） */
  "kintai-freee-import.js": [],   /* 2026-11-23: freee の月の集計の取り込みの純関数（CSV の読み・突き合わせ・DOM に触れない・統合 0123） */
  "kintai-ledger.js": [],   /* 総点検（2026-11-20）: 年次有給休暇管理簿の行を作る純関数（DOM に触れない） */
  "kintai-shift-plan.js": [],   /* 2026-12-04（ROOT-v8）: シフトの予定から勤怠の職員の行と予定の行を作る純関数（DOM に触れない・受け口が写して使う） */
  "kintai-self-calc.js": [],  /* v5 段5（2026-11-20）: 職員本人の画面の純関数（DOM に触れない） */
  "kintai-self.js": [],       /* v5 段5（2026-11-20）: 職員本人の画面。表示は textContent と createElement だけ（代入0か所） */
  "kintai-board-calc.js": [], /* 段B（2026-11-25）: お知らせと補助項目の申請の純関数（DOM に触れない） */
  "kintai-board.js": [],      /* 段B（2026-11-25）: 管理画面の部品。HTML の文を返すだけで代入しない（代入は kintai.js の m.innerHTML の1か所・中身は esc） */
  "kintai-self-board.js": [], /* 段B（2026-11-25）: 本人の画面の部品。表示は textContent と createElement だけ（代入0か所） */
  "kintai-self-slip.js": [],   // 自分の勤怠の給与明細（2026-11-28）: 代入なし（textContent だけ）
  "kintai-self-visit.js": [],   // 自分の勤怠の支援の時間（2026-12-10）: 代入なし（textContent だけ）
  "kintai-visit-calc.js": [],   // 支援の時間の純関数（2026-12-10）: DOM に触れない
  "kintai-visits.js": [],   // 勤怠管理の支援の時間のタブ（2026-12-10）: 文を組んで返すだけ（代入は kintai.js の paint・外の値は全部 esc）
  "shift-symbols.js": [],
  /* 勤務表の解析の部品（シフト作成・シフト分析が読む・2026-12-05）。画面に HTML を入れる所は無い */
  "shift-parse.js": [],
  "payroll-calc.js": [],
  "payroll-seg.js": [],
  "payroll-rates.js": [],
  "payroll-tax-table.js": [],
  "payroll-export.js": [],
  "payroll-freee-slips.js": [],
  "payroll-yearend-rates.js": [],
  "payroll-yearend.js": [],
  "payroll-withholding-slip.js": [],
  "payroll-yearend-ui.js": [],
  "payroll-santei.js": [],   // 定時決定の純関数（2026-11-26）: 代入なし（DOM に触れない）
  "payroll-santei-ui.js": [],   // 定時決定のタブ（2026-11-26）: 代入なし（文字を返し、入れるのは payroll.js の put・外の値は全部 esc を通す）
  "payroll-santei-card.js": [],   // 算定基礎届の札（2026-12-26）: 代入なし（文字を返し、入れるのは payroll.js の put・外の値は全部 esc を通す）
  "payroll-zuiji.js": [],   // 随時改定の純関数（2026-11-28）: 代入なし（DOM に触れない）
  "payroll-freee-forms.js": [],   /* 2026-12-25: 帳票（freee と同じ形）の文を作るだけ（入れるのは payroll.js の put・外からの値は esc を通す） */
  "kintai-freee-forms.js": [],   /* 2026-12-25: 勤怠の freee と同じ形の紙・CSV の文を作るだけ（外からの値は esc を通す） */
  "staff-roster.js": [   /* 2026-12-25: 労働者名簿の紙。html() が氏名・住所・日付・職種を全部 esc で入れる（ほかは固定の文） */
    [E, "box.innerHTML = html(rows, o)"],
  ],
  "cmt-meet-calc.js": [],   /* 2026-12-25: 委員会の会議の期限・議題の案・紙の文を作るだけ（紙の値は全部 esc を通す） */
  "cmt-meet.js": [   /* 2026-12-25: 議事録・予定・未開催の記録の紙。cmt-meet-calc.js の sheet・listSheet が全部 esc で組んだ文だけを入れる（ほかは h() の textContent） */
    [E, "box.innerHTML = html"],
  ],
  "su-xlsx.js": [],   /* 2026-12-25: Excel のファイルを作る純関数（画面に触れない） */
  "payroll-freee-archive.js": [],   /* 2026-12-19: 過去の明細（freee）のタブの文を作るだけ（入れるのは payroll.js の put・外からの値は esc を通す・探す欄は行の hidden だけを替える） */
  "kintai.html": [],
  "kintai-clock.html": [],
  "kintai-self.html": [],
  "kintai.js": [
    /* 2026-11-20 夜間修復の要情報 reports#14 の直しで、帯の文を変数 bandMsg（断りの文か msgOf(e)）にした。esc を通すのは同じ */
    [E, "$('g-main').innerHTML = '<div class=\"band ng\" role=\"alert\">' + esc(bandMsg) + '</div>'"],
    [F, "m.innerHTML = '<p class=\"empty\">読み込んでいます…</p>'"],
    /* 2026-11-25: 年別・事業所別・休日のタブ（kintai-views.js の paint）も同じ所に入れる。氏名・事業所・休日の名前は ctx.esc を通し、数・日付は部品が作った値だけ（check/unit/kintai_yearly_test.js が esc を確かめる） */
    /* 段B（2026-11-25・統合 0130）: 申請のタブの下にお知らせ・補助項目の申請の欄、締めの画面の上に補助項目の承認待ちの帯（kintai-board.js・読んだ中身は全部 esc を通す・check/unit/kintai_board_test.js の4） */
    /* 2026-11-28: 勤怠一覧・シフト表（kintai-list.js の paint）も同じ所に入れる。氏名・番号・事業所・雇用形態・探す文字は ctx.esc を通し、数は月の集計の値だけ */
    [E, "m.innerHTML = bands() + (kb && tab === 'close' ? kb.closeHtml() : '') + (vwT ? vwApi.paint(tab, vwCtx()) : klT ? KLI.paint(tab, klCtx()) : f()) + (kb && tab === 'requests' ? kb.html() : '')"],
    [E, "$('g-dlg-b').innerHTML = b"],
    [F, "$('g-dlg-f').innerHTML = '<button type=\"button\" class=\"btn\" data-act=\"dlg-close\">閉じる</button>' + (lk ? '' : '<button type=\"button\" class=\"btn pri\" data-act=\"dlg-save\">保存する</button>')"],
    [F, "$('g-edits').innerHTML = '<p class=\"empty\">読み込んでいます…</p>'"],
    [E, "if (tab === 'close' && $('g-edits')) $('g-edits').innerHTML = editsHtml(editsCache)"],
    [E, "if (el) el.innerHTML = '<div class=\"band ng\">' + esc(msgOf(e)) + '</div>'"],
    /* v5 1-5（2026-11-20）: 勤怠の管理者の欄。mgrHtml はメール・役割・足した人・日時・断りの文を全部 esc で入れる（ほかは固定の文） */
    [E, "if (el && tab === 'settings') el.innerHTML = mgrHtml()"],
    [E, "if (gm) gm.innerHTML = mgrHtml()"],
    /* v5 段4（2026-11-20）: 年次有給休暇管理簿の紙。ledgerHtml は氏名・日付・日数・時間を全部 esc で入れる（ほかは固定の文） */
    [E, "if (r) r.innerHTML = ledgerHtml()"],
    /* 2026-12-25: freee と同じ形のタイムカード・出勤簿の紙。kintai-freee-forms.js が値を全部 esc で入れる（ほかは固定の文） */
    [E, "if (r) r.innerHTML = kffPaper ? kffPaper.html : ''"],
    /* 段A1（2026-11-25）: 設定の「補助項目」に空の行を足す。exSetRow(i, null, false) は行の番号（数）と固定の文だけで組む（項目の値は空・保存済みの行は描く時に esc を通す） */
    [N, "tb.insertAdjacentHTML('beforeend', exSetRow(i, null, false))"],
    [F, "g.innerHTML = '<h2>この画面は事務所のパソコンで使います</h2><p>この端末は「現場」として設定されているため、勤怠管理は開きません。出勤・退勤の打刻は「出勤・退勤の打刻」の画面から行います。</p><p><a class=\"btn\" href=\"kintai-clock.html\">打刻の画面へ</a> <a class=\"btn\" href=\"index.html\">メニューへ戻る</a></p>'"]
  ],
  "payroll.html": [],
  "payroll.js": [
    /* 給与の画面は HTML を入れる所を put の1か所に寄せた（2026-11-19）。氏名・金額・理由・サーバーの文は全部 esc を通してから組む（金額も yen の後に esc） */
    [E, "if (el) el.innerHTML = html"]
  ],
  "kintai-clock.js": [
    [E, "p.innerHTML = '<p class=\"lbl\" id=\"k-lbl\">打刻の番号を入れてください</p>' + (msg || '') + '<div class=\"code' + (code ? '' : ' ph') + '\" id=\"k-code\" aria-labelledby=\"k-lbl\">' + (code ? esc(code.replace(/./g, '●').slice(0, -1) + code.slice(-1)) : CODE_HINT) + '</div>' + abcHtml() + keysHtml() + '<button type=\"button\" class=\"back\" data-k=\"home\">最初の画面へ戻る</button>'"],
    [F, "$('k-panel').innerHTML = '<p class=\"lbl\">確かめています…</p>'"],
    [F, "$('k-panel').innerHTML = '<p class=\"lbl\">確かめています…</p>'"],   /* v3: 氏名とパスコードの照合中（固定の文） */
    [E, "p.innerHTML = (msg ? '<p class=\"msg warn\" role=\"alert\">' + esc(msg) + '</p>' : '') + '<button type=\"button\" class=\"h-code\" data-k=\"bycode\">名前が出ない時は 番号で打刻</button>'"],   /* v3.1: 待受（出勤/退勤は HTML に固定）。知らせ（固定の文・friendly の文）は esc を通る */
    [E, "$('k-hist').innerHTML = items.map(function (x) { var k = x.kind === 'in' ? 'in' : 'out'; if (isBrk(x.kind)) k = x.kind; /* v6: 休憩の行（「休憩」「戻り」） */ var ms0 = Date.parse(x.at), d0 = new Date(ms0 + 9 * 3600000); var day = jstDayNo(ms0) === jstDayNo(Date.now()) ? '' : (d0.getUTCMonth() + 1) + '/' + d0.getUTCDate() + ' '; /* 今日でない打刻は日付を添える（総点検 2026-11-20） */ return '<li class=\"h-' + KINDS[k].cls + '\"><span class=\"t\">' + day + hm(ms0) + '</span><span class=\"k\">' + (k === 'in' ? '出勤' : k === 'out' ? '退勤' : KINDS[k].big) + '</span><span class=\"n\">' + esc(x.name) + '</span></li>'; }).join('')"],   /* v3.1: 今日の打刻。名前（サーバーの値）は esc を通る。時刻は hm の数・日付は月と日の数、種類は出勤/退勤の2つに決める（総点検 2026-11-20 で日付を足した） */
    [F, "$('k-panel').innerHTML = '<p class=\"lbl\">名簿を読んでいます…</p>'"],
    [E, "$('k-panel').innerHTML = '<div class=\"pk-top\"><p class=\"pk-q q-' + kd.cls + '\" id=\"k-pkq\">' + esc(q) + '</p>' + '<button type=\"button\" class=\"pk-no\" data-k=\"home\">やめる</button></div>' + (ordered ? '<div class=\"pk-bar\">' : '') + '<div class=\"offs\" role=\"group\" aria-label=\"事業所\">' + OFFICES.map(function (o) { return '<button type=\"button\" class=\"off' + (o[0] === office ? ' on' : '') + '\" data-o=\"' + o[0] + '\" aria-pressed=\"' + (o[0] === office ? 'true' : 'false') + '\">' + o[1] + '</button>'; }).join('') + '</div>' + (ordered ? '<div class=\"srt\" role=\"group\" aria-label=\"名前の並び\">' + SORTS.map(function (o) { return '<button type=\"button\" class=\"so' + (o[0] === sortBy ? ' on' : '') + '\" data-s=\"' + o[0] + '\" aria-pressed=\"' + (o[0] === sortBy ? 'true' : 'false') + '\">' + o[1] + '</button>'; }).join('') + '</div></div>' : '') + (list.length ? (ordered && sortBy === 'kana' ? kanaHtml(list) : '<div class=\"names\" role=\"group\" aria-labelledby=\"k-pkq\">' + list.map(nmBtn).join('') + '</div>') : '<p class=\"state\">この事業所の人は名簿にいません。「全部」を押してください。</p>')"],   /* v3: 氏名を選ぶ。名簿の id・名前は nmBtn（esc を通る）で入れる。並び（SORTS）・行の見出し（ROWS と「その他」）・事業所は画面の中の決まった表（2026-12-23） */
    [E, "$('k-panel').innerHTML = '<p class=\"who\"><span class=\"q-' + kd.cls + '\">' + kd.label + '</span> ' + esc(pickSt.name) + ' さん</p>' + '<p class=\"lbl\" id=\"k-lbl\">パスコードを入れてください</p>' + (msg || '') + '<div class=\"code' + (code ? '' : ' ph') + '\" id=\"k-code\" aria-labelledby=\"k-lbl\">' + (code ? code.replace(/./g, '●') : CODE_HINT) + '</div>' + abcHtml() + keysHtml() + '<button type=\"button\" class=\"back\" data-k=\"home\">やめる</button>'"],   /* v3: パスコード。選んだ人の名前は esc を通る。msg は esc 済みの知らせ、表示は●だけ。案内（passLbl・codeHint）は画面の中の固定の文だけ（2026-12-24） */
    [F, "$('k-panel').innerHTML = '<p class=\"lbl\">記録しています…</p>'"],
    [N, "$('k-foot').innerHTML = h"],
    [E, "$('k-panel').innerHTML = '<p class=\"lbl\">送れなかった打刻</p><p class=\"msg warn\">事務所の勤怠管理にも同じ知らせが出ます。事務所で打刻を足したら「消す」を押します。</p>' + '<table class=\"qlist\"><tbody>' + f.map(function (x) { var d = new Date(x.at + 9 * 3600000); /* 名前で選んだ控え（sid あり）は、●で隠して入れたパスコードを出さず、選んだ名前（名簿から引く・控えには名前を入れない）を出す */ var st = x.sid ? (roster || []).filter(function (s) { return s.id === x.sid; })[0] : null; var who1 = x.sid ? (st ? '選んだ名前 ' + esc(st.name) : '名前で選んだ打刻（今の名簿にいない人・職員ID ' + esc(x.sid) + '）') : '番号 ' + esc(maskCode(x.code)); /* 名簿に居ない人（休止など）は誰の分か分かるように職員ID を出す（番号は出さない） */ return '<tr><td>' + who1 + '</td><td>' + (KINDS[x.kind] ? KINDS[x.kind].label : '') + '</td><td>' + (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + hm(x.at) + '</td><td>' + esc(x.why || '') + '</td></tr>'; }).join('') + '</tbody></table>' + '<button type=\"button\" class=\"back\" data-k=\"clearfail\">事務所へ伝えたので消す</button><button type=\"button\" class=\"back\" data-k=\"back\">戻る</button>'"],  /* 総点検 2026-11-20: 選んだ名前（名簿の値）は esc・番号・職員ID も esc を通る */
    [E, "$('k-panel').innerHTML = (offline ? '<p class=\"msg warn\" role=\"alert\">' + esc(offMsg) + '</p>' : '<p class=\"who\">' + esc(who.name) + ' さん</p><p class=\"' + stCls + '\">' + esc(stTxt || 'どちらかを押してください') + '</p>') + '<div class=\"acts\"><button type=\"button\" class=\"b-in' + (sug === 'in' ? ' sug' : '') + '\" data-p=\"in\">出勤</button>' + '<button type=\"button\" class=\"b-out' + (sug === 'out' ? ' sug' : '') + '\" data-p=\"out\">退勤</button></div>' + (brkOn ? '<div class=\"acts brk\"><button type=\"button\" class=\"b-brk' + (sug === 'break_start' ? ' sug' : '') + '\" data-p=\"break_start\">休憩に入る</button>' + '<button type=\"button\" class=\"b-ret' + (sug === 'break_end' ? ' sug' : '') + '\" data-p=\"break_end\">休憩から戻る</button></div>' : '') + '<button type=\"button\" class=\"back\" data-k=\"back\">番号を入れ直す</button>'"],
    [E, "$('k-panel').innerHTML = '<p class=\"who\">' + esc(who.name) + ' さん</p><p class=\"msg warn ask\" role=\"alert\">' + esc(q) + '</p>' + '<div class=\"acts\"><button type=\"button\" class=\"b-' + KINDS[kind].cls + '\" data-p=\"' + kind + '\" data-sure=\"1\">はい</button>' + '<button type=\"button\" class=\"b-no\" data-k=\"no\">やめる</button></div>'"],
    [E, "$('k-panel').innerHTML = '<div class=\"done\" role=\"alert\">' + (o.name ? '<p class=\"d-name\">' + esc(o.name) + '</p>' : '') + '<p class=\"d-kind\">' + esc(o.big) + '</p>' + (o.time ? '<p class=\"d-time\">' + esc(o.time) + '</p>' : '') + '<p class=\"d-sub\">' + esc(o.sub) + '</p>' + (o.small ? '<p class=\"d-small\">' + esc(o.small) + '</p>' : '') + '<p class=\"d-tap\">画面を押すと、すぐ次の人へ</p>' + '<div class=\"d-bar\" aria-hidden=\"true\"><i></i></div></div>'"]
  ],
  "revenue-calc.js": [],
  "vacancy-calc.js": [],   // 空室と案件の計算の純関数（2026-12-25）: 画面に触らない
  "rm-vacancy.js": [
    [E, "box.innerHTML = h"],   // 空室と案件の節（2026-12-25）: 名前・居室・段階・介護度・日付・文は全部 esc、金額は数だけ（RevenueCalc.yen）を esc
  ],
  "month-bill-calc.js": [],   // 月の請求の下書きの計算の純関数（2026-12-26）: 画面に触らない
  "rm-bill.js": [
    [E, "box.innerHTML = h"],   // 月の請求の下書き（2026-12-26）: 氏名・番号・品目名・知らせの文・日付は全部 esc、金額は数だけ（RevenueCalc.yen）を esc、違いの種類は決まった語
  ],
  "res-photo-calc.js": [],   // 顔写真の純関数（2026-12-02）: 代入なし
  "fs-aud-calc.js": [],   // フェイスシートの渡す相手と渡した控えの純関数（2026-12-20）: 代入なし
  "fs-emg-calc.js": [],   // フェイスシートの病院・救急隊用の紙の純関数（2026-12-21）: 代入なし
  "fs-emg.js": [],   // 病院・救急隊用の紙を組む部品（2026-12-21）: 代入なし（createElement と textContent だけ）
  "su-res-photo.js": [],   // 顔写真の読み書きの部品（2026-12-02）: 代入なし（canvas と img の src だけ）
  "resident-photo.js": [   // 顔写真と写真つき一覧（2026-12-02）。写真は img の src へ形を確かめてから入れる（文字の連結で img を作らない）
    [E, "slot.innerHTML = h"],   /* 固定のボタンと、知らせの文（決まった文）を esc */
    [F, "box.innerHTML = '<div class=\"empty\">この端末では写真つき一覧を使えません</div>'"],
    [E, "box.innerHTML = '<div id=\"phoRoot\"><div id=\"phoRetBox\"></div>' + pickHtml() + '<div id=\"phoWrap\">' + sheetHtml() + '</div></div>'"],   /* 氏名・居室・番号・病名・薬・主治医は esc、人数は数だけ */
    [F, "box.innerHTML = '<div class=\"empty\">写真つき一覧を作れませんでした</div>'"],
    [E, "w.innerHTML = sheetHtml()"],   /* 上と同じカードの組み立て */
    [F, "fig.innerHTML = '<span class=\"pho-none\">写真なし</span>'"],
    [E, "el.innerHTML = cFormHtml(mem)"],   /* 同意の欄（2026-12-06・統合 0169）: 日付・選択肢の値と表示名は esc（表示名は決まった表の文字） */
    [E, "if (b) b.innerHTML = rHtml()"],   /* 消す期限を過ぎた写真の一覧（2026-12-06）: 番号・氏名・居室・わけ・日付は esc、件数は数だけ */
  ],
  "accident-report-calc.js": [],
  "accident-hy.js": [
    [E, "box.innerHTML = '<div class=\"hy-row\"><div class=\"hy-f\"><label class=\"lb\" for=\"a-hy-d\">いつ（日付）</label><input type=\"date\" id=\"a-hy-d\" value=\"' + esc(st.form.d) + '\" min=\"' + esc(C.addDays(t, -C.HY_BACK)) + '\" max=\"' + esc(t) + '\"></div>' + '<div class=\"hy-f\"><label class=\"lb\" for=\"a-hy-h\">何時ごろ</label><select id=\"a-hy-h\">' + hourOpts() + '</select></div></div>' + '<div class=\"hy-f\"><span class=\"lb\" id=\"a-hy-pl\">どこで（いくつでも）</span>' + chips('place') + '</div>' + '<div class=\"hy-f\"><span class=\"lb\" id=\"a-hy-kl\">種類（事故になっていたら何だったか・いくつでも）</span>' + chips('kind') + '</div>' + '<div class=\"hy-f\"><label class=\"lb\" for=\"a-hy-what\">どうなりそうだったか</label><textarea id=\"a-hy-what\" maxlength=\"' + C.HY_TEXT + '\" rows=\"3\" placeholder=\"例：立ち上がる時にふらついて、転びそうになった\"></textarea></div>' + '<div class=\"hy-f\"><label class=\"lb\" for=\"a-hy-act\">その場の対応</label><textarea id=\"a-hy-act\" maxlength=\"' + C.HY_TEXT + '\" rows=\"3\" placeholder=\"例：支えて座ってもらい、けががないことを確かめた\"></textarea></div>' + '<p class=\"sub hy-note\">氏名・居室の番号は書かないでください（集計には場所・時間帯・種類の数だけを使います）。</p>' + (st.off ? '<p class=\"due-ng\">ヒヤリハットはまだ使えません（データベースの準備待ち）。管理者に知らせてください。</p>' : '') + '<p class=\"msg\" id=\"a-hy-msg\" role=\"alert\"></p>' + '<div class=\"hy-send\"><button type=\"button\" class=\"btn pri\" data-hy-act=\"send\" id=\"a-hy-send\"' + (st.off ? ' disabled' : '') + '>送る</button><span class=\"state\" id=\"a-hy-state\" role=\"status\" aria-live=\"polite\"></span></div>'"],
    [F, "box.innerHTML = '<p class=\"empty\">読み込んでいます…</p>'"],
    [E, "box.innerHTML = h"],   /* 自分の一覧・確かめの欄: 日付・場所・種類・本文・書いた人・断りの文は esc（rowHtml）、件数は数だけ */
    [E, "box.innerHTML = h"],   /* 同上 */
  ],
  "accident-report.html": [
    [E, "$('a-res').innerHTML=list.length?list.map(function(r){ return '<li><button type=\"button\" data-act=\"pick\" data-id=\"'+esc(r.id)+'\"><span class=\"rm\">'+esc(r.room)+'</span><span class=\"nm\">'+esc(r.name)+'</span></button></li>'; }).join(''):'<li class=\"empty\">'+(roster.length?'見つかりません。名前・ふりがな・居室の番号で探してください。':'入居者の名簿を読めていません。')+'</li>'"],
    [E, "$('a-recent').innerHTML=rows.length?rows.map(function(r){ return '<li><button type=\"button\" data-act=\"open-recent\" data-rid=\"'+esc(r.resident_id)+'\" data-aid=\"'+esc(r.id)+'\">'+ '<span class=\"dt\">'+esc(C.mdw(r.occurred_on)||'発生日なし')+'</span><span class=\"nm\">'+esc(r.resident_name||'（名前なし）')+watchTag_(wOf[String(r.id)])+'</span>'+kindTag_(r)+'</button></li>'; }).join(''):'<li class=\"empty\">まだ事故報告書はありません。左で入居者を選ぶと書き始められます。</li>'"],   /* 見張りの札（watchTag_）は段階の名前と日数の文を esc（2026-12-06） */
    [F, "$('a-form').innerHTML='<p class=\"empty\">読み込んでいます…</p>'"],
    [F, "$('a-past').innerHTML=''"],
    [F, "$('a-pv').innerHTML=''"],
    [F, "$('a-form').innerHTML=''"],
    [E, "$('a-form').innerHTML=h"],
    [E, "$('a-past').innerHTML=reports.length?reports.map(function(r){ var me=draft&&String(draft.id)===String(r.id); return '<li><button type=\"button\" data-act=\"open\" data-aid=\"'+esc(r.id)+'\" aria-current=\"'+me+'\"><span class=\"k\">'+esc(C.kindLabel(r.report_kind,r.report_no))+'</span>'+ '<span class=\"d\">発生 '+esc(C.mdw(r.occurred_on)||'日付なし')+'</span><span class=\"d\">提出 '+esc(C.mdw(r.submit_date)||'なし')+'</span></button></li>'; }).join(''):'<li class=\"empty\">まだこの方の事故報告書はありません。</li>'"],
    [E, "root.innerHTML=C.paperHtml(paperModel_())"],
    [E, "root.innerHTML=C.paperHtml(paperModel_())"],
    [E, "root.innerHTML=C.paperHtml(paperModel_())"],
    [E, "if(p) p.innerHTML=C.paperHtml(paperModel_())"],
    [F, "if(p) p.innerHTML=''"],
    [F, "$('a-bigpv').innerHTML=''"],
    [E, "box.innerHTML=h"],   /* 提出の期限の欄（2026-12-06）。氏名・番号・日付・注記・出典の URL は esc、決まった文は固定 */
    [E, "box.innerHTML=h+measuresHtml_()+effectHtml_()"],   /* 提出の期限の欄の下に再発防止策の期限切れ・見直しの時期（2026-12-07）と見直す策（2026-12-18・効き目）。氏名・策の文・担当・種別の名前・日付・件数は esc、決まった文は固定 */
    [E, "b.innerHTML=h"],   /* 市への報告の下書きの欄（2026-12-13）。理由・様式の版の文・出典の URL・期限・まだの欄の名前は esc、決まった文は固定 */
    [F, "body.innerHTML='<p class=\"as-none\">読み込んでいます…</p>'"],
    [F, "body.innerHTML='<div class=\"due-ngrow\"><p class=\"due-ng\">事故報告書を読めなかったため、集計できません。読み直してください。</p><button type=\"button\" class=\"btn sm\" data-act=\"due-reload\">読み直す</button></div>'"],
    [E, "body.innerHTML=C.periodHtml(C.periodStats(chains,perFrom,perTo,statsOpts_()))"],   /* 期間のまとめの表（2026-12-09・calc の periodHtml が選択肢の名前と件数を esc） */
    [E, "body.innerHTML=C.statsHtml(C.monthStats(chains,statsYm,statsOpts_()))"],   /* 集計の表（calc の statsHtml が選択肢の名前と件数を esc） */
    [E, "if(p) p.innerHTML=statsPrintHtml_()"],   /* 集計の紙（固定の印の枠＋statsHtml） */
    [F, "if(p) p.innerHTML=''"]
  ],
  "hospital-visit-calc.js": [],
  "hv-med-calc.js": [],
  "hv-med-alert.js": [],
  "rm-lazy.js": [   /* 入居者マスタの窓の部品を押した時に読む入口（2026-12-13）。窓を捨てる時に中身を空にするだけ */
    [F, "if (b) b.innerHTML = ''"]
  ],
  "hv-trace.js": [   /* 受診連絡の服薬情報提供書の窓（2026-12-19）。氏名・居室・変えた薬・見る点・記録・月の表・下書きの欄の値は esc を通す */
    [E, "$('h-dlg-box').innerHTML = h"],
    [E, "$('h-dlg-box').innerHTML = editHtml()"]
  ],
  "rm-ins.js": [   /* 入居者マスタの証の期限の窓（2026-12-20）。氏名・居室・証の名前・日付・割合・写しの名前・知らせる1行は esc を通す */
    [F, "if (b) b.innerHTML = ''"],
    [E, "tr.innerHTML = julyCells(S, L[i], i)"],   // 7月の一覧の1行だけ（氏名・居室・割合・日付は h を通す・2026-12-20 検品）
    [N, "sum.innerHTML = julySumHtml(S)"],          // 確かめ済みの数と期の年だけ
    [E, "b.innerHTML = o"]
  ],
  "rm-cert.js": [   /* 入居者マスタの認定の申請の窓（2026-12-30）。氏名・居室・番号・日付・介護度・状態・断りの文は h（esc と同じ）を通す */
    [F, "if (b) b.innerHTML = ''"],
    [E, "b.innerHTML = o"]
  ],
  "rm-paper.js": [   /* 入居者マスタの書類の台帳の窓（2026-12-26）。氏名・居室・居宅・番号・日付・状態・断りの文は h（esc と同じ）を通す */
    [F, "if (b) b.innerHTML = ''"],
    [E, "b.innerHTML = o"],
    [E, "if (s) s.innerHTML = stHtml(S, rid)"]   // 1行の知らせ（文は h を通す・名前は入れない）
  ],
  "rm-svc.js": [   /* 入居者マスタの自費サービスの窓（2026-12-26）。氏名・居室・番号・打った文字・額・断りの文は h（esc と同じ）を通す */
    [F, "if (b) b.innerHTML = ''"],
    [E, "if (st === S && b) b.innerHTML = ratesHtml(S)"],   // 単価の行と入力（打った文字・額は h を通す）
    [E, "b.innerHTML = o"],
    [E, "if (s) s.innerHTML = x"]               // 1行の知らせ（文は h を通す・名前は入れない）
  ],
  "rm-medwatch.js": [   /* 入居者マスタの薬の見守りの窓（2026-12-15）。氏名・居室・変わった行・見る点・申し送りの候補の文は h（esc と同じ）を通す */
    [F, "if (b) b.innerHTML = ''"],
    [F, "el('mwBody').innerHTML = ''"],
    [E, "b.innerHTML = o"]
  ],
  "rm-hvmed.js": [   /* 窓を捨てる時の空にする代入は rm-lazy.js へ移した（2026-12-13） */
    [F, "el('hvmBody').innerHTML = ''"],
    [E, "box.innerHTML = h + detail(S, S.cur)"],
    [E, "box.innerHTML = h + '<p class=\"yr-note\">読み込んでいます…</p>'"],
    [E, "box.innerHTML = h + '<p class=\"yr-note\">反映待ちはありません。</p>'"],
    [E, "box.innerHTML = h"],
    [E, "if (b && st && st.cur) b.innerHTML = alertHtml(st.cur)"],   /* 知らせの印（文・元・住所は esc を通す・住所は pmda の決まった形だけ） */
    [E, "if (t && st && st.cur && st.cur.loaded && st.cur.plan) t.innerHTML = rowsTable(st.cur)"]   /* 行の横の知らせの印（2026-12-14・行と印の文は esc を通す） */
  ],
  "geno-fam-calc.js": [],
  "rm-genofam.js": [   /* 家族構成図からの直しの候補（2026-12-12）。氏名・続柄・連絡先・理由は esc を通す。窓を捨てる時の空にする代入は rm-lazy.js へ移した（2026-12-13） */
    [F, "el('gfmBody').innerHTML = ''"],
    [E, "box.innerHTML = h + '<p class=\"yr-note\">読み込んでいます…</p>'"],
    [E, "box.innerHTML = h"],
    [E, "box.innerHTML = h"]
  ],
  "geno-fam.js": [   /* 家族構成図の「入居者マスタの家族」の窓（2026-12-12）。氏名・続柄・連絡先・日時は esc を通す */
    [F, "box.innerHTML = '<p class=\"fam-note\">この図では使えません。</p>'"],
    [F, "box.innerHTML = '<p class=\"fam-note\">入居者マスタの家族の欄を読んでいます…</p>'"],
    [F, "box.innerHTML = '<p class=\"fam-note\">入居者マスタの家族の欄を読めませんでした。通信とログインを確かめて、図を開き直してください（図はこのまま使えます）。</p>'"],
    [F, "box.innerHTML = '<p class=\"fam-note\">図を読み込んでいます。少し待ってから開き直してください。</p>'"],
    [E, "box.innerHTML = h.join('')"],
    [N, "o.innerHTML = '<option value=\"\">（決めていない）</option>' + F.ORDERS.map(function (x) { return '<option value=\"' + x + '\">' + x + '番</option>'; }).join('')"],   /* 連絡の順番の選択肢（2026-12-13）。fam-contact-calc.js の定数の表だけ */
    [E, "m.innerHTML = '<option value=\"\">（決めていない）</option>' + ms.map(function (x) { return '<option>' + esc(x) + '</option>'; }).join('')"]   /* 連絡の方法の選択肢。選択肢に無い前の値（入居者マスタの文）を含むので esc を通す */
  ],
  "hospital-visit.html": [
    [F, "g.innerHTML='<h2>この画面は事務所のパソコンで使います</h2><p>この端末は「現場」として設定されているため、受診連絡は開きません。</p><p><a class=\"btn\" href=\"index.html\">メニューへ戻る</a></p>'"],
    [E, "$('h-res').innerHTML=list.length?list.map(function(r){ return '<li><button type=\"button\" data-act=\"pick\" data-id=\"'+esc(r.id)+'\"><span class=\"rm\">'+esc(r.room)+'</span><span class=\"nm\">'+esc(r.name)+'</span></button></li>'; }).join(''):'<li class=\"ro empty\">'+(roster.length?'見つかりません。名前・ふりがな・居室の番号で探してください。':'入居者の名簿を読めていません。')+'</li>'"],
    [N, "$('h-recent-sum').innerHTML='<p class=\"sub\"><span class=\"count\">'+waits.length+'</span> 件 の受診で、結果がまだ書かれていません。</p>'"],
    [E, "$('h-recent').innerHTML=rows.length?rows.map(function(v){ var dt=C.mdw(v.visit_date)||C.mdw(v.letter_date); return '<li><button type=\"button\" data-act=\"open-recent\" data-rid=\"'+esc(v.resident_id)+'\" data-vid=\"'+esc(v.id)+'\">'+ '<span class=\"dt\">'+esc(dt||'日付なし')+'</span><span class=\"nm\">'+esc(v.resident_name||'（名前なし）')+ '<span class=\"hp\">'+esc([v.hospital_name,v.dept,v.visit_kind].filter(Boolean).join('・')||'病院の記載なし')+'</span></span>'+ (C.hasResult(v)?'<span></span>':'<span class=\"wait\">結果まだ</span>')+'</button></li>'; }).join(''):'<li class=\"ro empty\">まだ受診の記録はありません。左で入居者を選ぶと、手紙を書き始められます。</li>'"],
    [F, "$('lp-prev').innerHTML='<p class=\"ro empty\">読み込んでいます…</p>'"],
    [F, "$('lp-meds').innerHTML='<p class=\"ro empty\">読み込んでいます…</p>'"],
    [F, "$('rp-letter').innerHTML='<p class=\"ro empty\">読み込んでいます…</p>'"],
    [F, "$('rp-result').innerHTML=''"],
    [F, "$('rp-paper').innerHTML=''"],
    [E, "$('h-who').innerHTML='<b>'+esc(cur.name)+' 様</b>'+(cur.room?'<span>居室 '+esc(cur.room)+'</span>':'')"],
    [E, "sel.innerHTML=h"],
    [E, "$('lp-prev').innerHTML=h"],
    [E, "$('lp-meds').innerHTML=mh"],
    /* 2026-12-18: 手紙の本文の上に体重管理から届いた手紙の下書き（hvWwHtml_・文は weight-watch-calc.js が確かめ直した数から組み、esc を通る） */
    [E, "$('rp-letter').innerHTML= '<div class=\"grid2\"><div class=\"fi\"><label for=\"f-letter_date\">手紙の日付</label><input type=\"date\" id=\"f-letter_date\" value=\"'+esc(v.letter_date)+'\"></div>'+ '<div class=\"fi\"><label for=\"f-visit_date\">受診日</label><input type=\"date\" id=\"f-visit_date\" value=\"'+esc(v.visit_date)+'\"></div></div>'+ '<h3>宛先の病院</h3>'+chips+ '<div class=\"grid3\" style=\"margin-top:8px\"><div class=\"fi\"><label for=\"f-hospital_name\">病院名</label><input type=\"text\" id=\"f-hospital_name\" maxlength=\"80\" value=\"'+esc(v.hospital_name)+'\"></div>'+ '<div class=\"fi\"><label for=\"f-dept\">受診科</label><input type=\"text\" id=\"f-dept\" maxlength=\"40\" value=\"'+esc(v.dept)+'\"></div>'+ '<div class=\"fi\"><label for=\"f-doctor\">医師名（宛名）</label><input type=\"text\" id=\"f-doctor\" maxlength=\"60\" value=\"'+esc(v.doctor)+'\"></div></div>'+ '<div class=\"fi\" style=\"margin-top:10px\"><label for=\"f-letter_title\">題（空なら「'+esc(settings.titleTail)+'」）</label><input type=\"text\" id=\"f-letter_title\" maxlength=\"40\" value=\"'+esc(v.letter_title)+'\"></div>'+ hvWwHtml_()+ '<div class=\"fi\" style=\"margin-top:10px\"><label for=\"f-letter_body\">本文（枠の中に刷る文）</label><textarea id=\"f-letter_body\" rows=\"18\" maxlength=\"8000\">'+esc(v.letter_body)+'</textarea></div>'+ '<div class=\"acts\"><button type=\"button\" class=\"btn orange sm\" data-act=\"letter-start\"'+(C.trim(v.letter_body)||(!medsOk_()&&!prevHasMeds_())?' disabled':'')+'>前回の薬で書き始める</button>'+ '<span class=\"sub\" style=\"color:var(--ink2);font-size:.9375rem;align-self:center\">本文が空の時だけ使えます。左の「前回の受診」「服薬中の薬」からも差し込めます。</span></div>'"],
    [E, "$('rp-result').innerHTML= '<div class=\"grid2\"><div class=\"fi\"><label for=\"f-visit_kind\">受診種別</label><select id=\"f-visit_kind\">'+opt_(settings.kinds,v.visit_kind)+'</select></div>'+ '<div class=\"fi\"><label for=\"f-visit_date2\">受診日</label><input type=\"date\" id=\"f-visit_date2\" value=\"'+esc(v.visit_date)+'\"></div></div>'+ '<div class=\"fi\" style=\"margin-top:10px\"><span class=\"lb\">受診病院・受診科</span><div class=\"ro\" style=\"min-height:44px;padding:8px 10px\">'+esc([v.hospital_name,v.dept].filter(Boolean).join(' ')||'（手紙のタブで選びます）')+'</div></div>'+ '<div class=\"fi\" style=\"margin-top:10px\"><label for=\"f-result_body\">診察内容</label><textarea id=\"f-result_body\" rows=\"14\" maxlength=\"8000\">'+esc(v.result_body)+'</textarea></div>'+ diffHtml_(v.result_body)+ '<div class=\"acts\"><button type=\"button\" class=\"btn orange sm\" data-act=\"result-start\"'+(C.trim(v.result_body)||!medsOk_()?' disabled':'')+'>今の定期薬で書き始める</button></div>'+ '<div class=\"grid2\" style=\"margin-top:12px\"><div class=\"fi\"><label for=\"f-result1\">結果</label><select id=\"f-result1\">'+opt_(settings.results1,v.result1)+'</select></div>'+ '<div class=\"fi\"><label for=\"f-result2\">結果（もう1つ）</label><select id=\"f-result2\">'+opt_(settings.results2,v.result2)+'</select></div></div>'+ '<div class=\"grid2\" style=\"margin-top:12px\"><div class=\"fi\"><span class=\"lb\" id=\"lb-am\">追加薬</span><div class=\"radios\" role=\"radiogroup\" aria-labelledby=\"lb-am\">'+ ['有','無'].map(function(x){ return '<label><input type=\"radio\" name=\"f-added_med\" value=\"'+x+'\"'+(v.added_med===x?' checked':'')+'>'+x+'</label>'; }).join('')+ '<button type=\"button\" class=\"btn quiet sm\" data-act=\"am-clear\">選び直す</button></div></div>'+ '<div class=\"fi\"><label for=\"f-added_med_note\">追加薬の内容</label><input type=\"text\" id=\"f-added_med_note\" maxlength=\"200\" value=\"'+esc(v.added_med_note)+'\"></div></div>'+ '<div class=\"grid2\" style=\"margin-top:12px\"><div class=\"fi\"><label for=\"f-next_date\">次回の受診日</label><input type=\"date\" id=\"f-next_date\" value=\"'+esc(v.next_date)+'\"></div><div></div></div>'+ '<div class=\"fi\" style=\"margin-top:10px\"><label for=\"f-result_note\">備考</label><textarea id=\"f-result_note\" rows=\"4\" maxlength=\"4000\">'+esc(v.result_note)+'</textarea></div>'+ '<div class=\"fi\" style=\"margin-top:10px\"><label for=\"f-family_contact\">家族への連絡</label><div id=\"rp-famc\"></div><textarea id=\"f-family_contact\" rows=\"3\" maxlength=\"400\">'+esc(v.family_contact)+'</textarea></div>'+ '<div class=\"hvmed\" id=\"rp-hvmed\">'+hvMedHtml_()+'</div>'"],
    [E, "if(b) b.innerHTML=hvMedHtml_()"],
    [E, "$('rp-paper').innerHTML='<div class=\"paperwrap\">'+C.letterHtml(v,settings,facName_())+'</div>'+ '<p class=\"sub\" style=\"color:var(--ink2);font-size:.9375rem\">署名（施設名・肩書と氏名）と定型文は「設定」で変えられます。</p>'"],
    [E, "if(p) p.innerHTML=C.letterHtml(draft,settings,facName_())"],
    [F, "if(p) p.innerHTML=''"],
    [E, "$('h-dlg-box').innerHTML=html"],
    [F, "$('h-dlg-box').innerHTML=''"],
    [E, "if(dv) dv.outerHTML=nh||''"],
    [E, "else if(nh) t.parentNode.insertAdjacentHTML('afterend',nh)"],
    [F, "$('h-who').innerHTML='<b>入居者を選んでください</b>'"],
    [F, "$('h-who').innerHTML='<b>入居者を選んでください</b>'"]
  ],
  "equip-log.html": [],   /* 2026-12-08 本人指示: 画面を部品（createElement・setAttribute・文字の部品）だけで組むようにし、HTML の代入を0か所にした（試験 equip_page_test の 18） */
  "care-schedule.html": [
    [E, "p.innerHTML = h"],   /* 「この方の画面 ▾」の一覧。部品（su-resident-hop.js）が全部の値を esc して返す（試験 resident_hop_test） */
    [F, "cb.innerHTML = ''"],
    [F, "box.innerHTML = '<div class=\"evlist-empty\">まだ控えがありません（保存すると残ります）</div>'"],
    [N, "box.innerHTML = html"],
    [F, "box.innerHTML = '<div class=\"evlist-empty\">試算中は使えません</div>'"],
    [F, "box.innerHTML = '<div class=\"evlist-empty\">同期先が入っていないため、クラウドの履歴は読めません。接続設定の「週間計画・ワースケ・シフト」に接続先のURLと合言葉を入れてください</div>'"],
    [F, "box.innerHTML = '<div class=\"evlist-empty\">読み込み中…</div>'"],
    [E, "box.innerHTML = '<div class=\"evlist-empty\">クラウドの履歴を読めませんでした' + why + '</div>'"],
    [F, "box.innerHTML = '<div class=\"evlist-empty\">クラウドに過去の姿がありません</div>'"],
    [N, "box.innerHTML = html"],
    [E, "sel.innerHTML = '<option value=\"\">-- 利用者を選択 --</option>' + csVisibleResidents().slice().sort(csResidentSort).map(r => `<option value=\"${escHtml(r.id)}\" ${r.id === cur ? 'selected' : ''}>${escHtml(r.name)}</option>` ).join('')"],
    [F, "ul.innerHTML = '<li style=\"font-size: 0.8125rem;color:var(--g6);padding:8px 0\">' + (DB.residents.length ? '対象の利用者がいません（「対象外も表示」で全員表示）' : '利用者が登録されていません') + '</li>'"],
    [E, "ul.innerHTML = vis.slice().sort(csResidentSort).map(r => `<li class=\"res-item ${r.id === DB.currentResidentId ? 'active' : ''}\"> <span>${escHtml(r.name)}${r.external ? ' <span style=\"font-size: 0.6875rem;color:#1565c0\">（外部）</span>' : ''}${(r.targetSchedule === false) ? ' <span style=\"font-size: 0.6875rem;color:var(--g6)\">（対象外）</span>' : ''}${r.movedOut ? ' <span style=\"font-size: 0.6875rem;color:var(--ng)\">（退去）</span>' : ''}${r.preAdmitted ? ' <span style=\"font-size: 0.6875rem;color:var(--pre)\">（入居前）</span>' : ''}${r.hospitalized ? ' <span class=\"hosp-y\" style=\"font-size: 0.6875rem;color:#e65100\">（入院中）</span>' : ''}</span> ${r.movedOut ? `<button class=\"del-res\" ${csOutStyle(r, 'var(--pri)')}${csOutAttr(r)} data-on-click=\"restoreResident\" data-args='[\"${String(r.id).replace(/[^A-Za-z0-9_-]/g,'')}\"]'>復帰</button>` : `<button class=\"del-res\" style=\"color:#e65100\" data-on-click=\"toggleHospitalized\" data-args='[\"${String(r.id).replace(/[^A-Za-z0-9_-]/g,'')}\"]'>${r.hospitalized ? '退院' : '入院'}</button> <button class=\"del-res\" ${csOutStyle(r, 'var(--g7)')}${csOutAttr(r)} data-on-click=\"moveOutResident\" data-args='[\"${String(r.id).replace(/[^A-Za-z0-9_-]/g,'')}\"]'>退去</button> <button class=\"del-res\" style=\"color:var(--pre)\" data-on-click=\"togglePreAdmission\" data-args='[\"${String(r.id).replace(/[^A-Za-z0-9_-]/g,'')}\"]'>${r.preAdmitted ? '入居済' : '入居前'}</button>`} <button class=\"del-res res-del-x\" ${csOutStyle(r, 'var(--ng)')}${csOutAttr(r)} data-on-click=\"removeResident\" data-args='[\"${String(r.id).replace(/[^A-Za-z0-9_-]/g,'')}\"]' aria-label=\"この利用者を削除\"${csMasterOwned(r) ? '' : ' title=\"この利用者を削除\"'}>✕</button> </li>` ).join('')"],
    [N, "$('#col-header').innerHTML = DAYS_JA.map((d, i) => { let unitsHtml = ''; if (res && res.events) { const dayEvents = res.events.filter(ev => ev.dayOfWeek === i); if (dayEvents.length > 0) { // 日合計は減算（同一建物減算）と処遇改善加算を含まない単位数（総合事業＝月額は週次日計から除外） const dayTotal = dayEvents.reduce((s, ev) => SOGO_VISIT_CODES[ev.category] ? s : s + (csUDisplay_(ev, res) || 0), 0); /* 受け口の答えの表示の単位（2026-12-12） */ /* 限度額超過判定は coverage を利用。ただし coverage が 0 になる理由は2つあり、 「限度額を使い切って賄えなかった」だけでなく「そもそも単位が0＝算定対象外」でも 0 になる。 後者（要支援・自立・介護度未設定の通所）まで超過（赤字）にすると誤警告が画面と紙に出るため、 表示単位が正のイベントに限って超過とみなす。 */ const isOver = !!(coverage && dayEvents.some(ev => coverage.get(ev.id) === 0 && (csUDisplay_(ev, res) || 0) > 0)); if (dayTotal > 0 || isOver) { const overClass = isOver ? ' over' : ''; unitsHtml = `<span class=\"day-units${overClass}\">${dayTotal}単位</span>`; } } } return `<div class=\"day-cell ${i===5?'sat':i===6?'sun':''}\">${d}${unitsHtml}</div>`; }).join('')"],
    [F, "inner.innerHTML = ''"],
    [F, "inner.innerHTML = ''"],
    [F, "container.innerHTML = ''"],
    [E, "block.innerHTML = innerHtml"],
    [E, "ghost.innerHTML = drag.blockEl.querySelector('.ev-text').outerHTML"],   /* 画面に出ている支援の札（.ev-text）の写し。札の中身は escHtml を通して作ったもので、outerHTML は文字を & < > へ戻して書き出す */
    [F, "box.innerHTML = ''"],
    [E, "sel.innerHTML = (ent.opts || []) .map(p => `<option value=\"${escHtml(String(p[0]))}\">${escHtml(String(p[1]))}</option>`).join('')"],
    [E, "g.innerHTML = Object.keys(sv).map(code => { const s = sv[code]; const txt = `${s.name} ${s.label}${(Number(s.units) || 0).toLocaleString()}単位`; return `<option value=\"${escHtml(code)}\">${escHtml(txt)}</option>`; }).join('')"],
    [N, "fsel.innerHTML = Object.keys(FACILITY_TYPE_LABELS) .map(k => `<option value=\"${k}\">${escHtml(FACILITY_TYPE_LABELS[k])}</option>`).join('')"],
    [E, "fw.innerHTML = '⚠ 読み込んだ報酬マスタに不足・不正がありました。次の項目は既定値で補っています：<br>' + RM_FILLED_AT_LOAD.map(s => '・' + escHtml(s)).join('<br>')"],
    [F, "fw.innerHTML = ''"],
    [E, "$('#rm-tables').innerHTML = h"],
    [E, "$('#rm-preview-body').innerHTML = h"],
    [F, "body.innerHTML = '<div class=\"evlist-empty\">利用者が選択されていません</div>'"],
    [F, "body.innerHTML = '<div class=\"evlist-empty\">予定が登録されていません</div>'"],
    [E, "body.innerHTML = (_evlistView === 'svc') ? renderEventListBySvc(sorted) : (_evlistView === 'simple') ? renderSimplePlanList(sorted) : renderEventListByDay(sorted)"],
    [E, "desc.innerHTML = '各利用者の介護度・負担・利用状況の横断一覧。' + (!dcDays.length ? '' : (dcDefault ? '月〜土' : escHtml(dcDays.map(d => DAYS_JA[d]).join('・'))) + '＝通所(デイ)利用日に○。') + `報酬額＝使用単位数(月)×${escHtml(String(FEE_PER_UNIT))}円（福祉用具は含まない）。`"],
    [N, "tbody.innerHTML = `<tr><td id=\"rl-empty\" colspan=\"${9 + dcDays.length}\">表示対象の利用者がいません</td></tr>`"],
    [F, "if (tfoot) tfoot.innerHTML = ''"],
    [F, "if (totalEl) totalEl.innerHTML = ''"],
    [E, "tbody.innerHTML = h"],
    [N, "totalEl.innerHTML = '報酬額 総合計' + `<span class=\"rl-total-amt\">¥${csUNum_(totalFee)}</span>` + '<span class=\"rl-total-exp-label\">想定</span>' + `<span class=\"rl-total-exp\">¥${csUNum_(totalFeeExp)}</span>` + `<span class=\"rl-total-sub\">対象 ${list.length}名・報酬額＝使用単位数(月)×${FEE_PER_UNIT}円（福祉用具除く）` + '／想定＝負担限度額で頭打ちにした単位から福祉用具を引いた額</span>'"],
    [N, "tfoot.innerHTML = '<tr>' + `<td class=\"rl-foot-label\" colspan=\"${7 + dcDays.length}\">報酬額 合計</td>` + `<td class=\"rl-fee\">${csUNum_(totalFee)}</td>` + `<td class=\"rl-fee rl-fee-exp\">${totalFeeExp === null ? '—' : totalFeeExp.toLocaleString()}</td>` + '</tr>'"],
    [F, "tbody.innerHTML = '<tr><td colspan=\"8\" style=\"padding:16px;text-align:center;color:var(--g6)\">対象の利用者がいません</td></tr>'"],
    [E, "tbody.innerHTML = h"],
    [F, "if (wkBox) wkBox.innerHTML = ''"],
    [E, "box.innerHTML = buildWeeklySheetHtml_(res)"],
    [F, "if (b) b.innerHTML = ''"],
    [F, "btnsEl.innerHTML = ''"]
  ],
  "connection-settings.html": [],
  "cs-units-calc.js": [],   // 週間計画の単位の計算（2026-12-12）: 画面に触れない純関数
  "cs-recon-calc.js": [],   // 週間計画の請求の照合（2026-12-18）: 画面に触れない純関数
  "cs-recon.js": [],        // 週間計画の請求の照合の窓（2026-12-18）: textContent と createElement だけ
  "daycare-roster.html": [],
  "dcr-day-calc.js": [],
  "dcr-day.js": [],   // 当日の変更（2026-12-07）: 文字は textContent だけで入れる
  "dcr-tr-calc.js": [],
  "dcr-tr.js": [],   // 送迎表（2026-12-08）: 文字は textContent だけで入れる（住所も紙の箱へ textContent で入れる）
  "facesheet.html": [],
  /* 2026-12-12 に画面のスクリプトを3つの部品（一覧・詳細・印刷）へ移した（代入の一覧はそのまま移した・HTML には代入が残っていない） */
  "facesheet-list.js": [
    [E, "box.innerHTML=mealHtml(q)"],
    [F, "box.innerHTML='<div class=\"empty\">'+(roster.length?'該当する入居者がいません':(fsOn_()?'入居者がいません。入居者マスタで登録するか「設定」で接続してください':fsNoCfgMsg_()))+'</div>'"],
    [E, "box.innerHTML=html"]
  ],
  "facesheet-detail.js": [
    [F, "$('hlBand').innerHTML=''"],
    [F, "$('ftabs').innerHTML=''"],
    [F, "$('viewBox').innerHTML='<div class=\"loading\">読み込み中…</div>'"],
    [F, "$('viewBox').innerHTML='<div class=\"empty\">'+fsNoCfgMsg_()+'</div>'"],
    [E, "$('viewBox').innerHTML='<div class=\"empty\">'+esc(String((e&&e.message)||'')==='該当データなし'?'この方の記録が見つかりませんでした。一覧から選び直してください':fsErrWords_(e,'フェイスシートの取得','取得できませんでした。通信の状態を確かめて、しばらくしてからもう一度開いてください'))+'</div>'"],
    [E, "if(c.getAttribute('data-meds-id')===key) c.innerHTML=fullMedsBody('薬剤情報（定期）',curRec.medsRegular)"],
    [E, "$('hlBand').innerHTML=hl.length?'<div class=\"hlband\" role=\"group\" aria-label=\"安全上の注意\">'+hl.join('')+'</div>':''"],
    [E, "if(e.getAttribute('data-du-id')===key)e.innerHTML=html"]
  ],
  "facesheet-print.js": [
    [E, "gb.innerHTML=html"],   // 家族構成図の枠: ほかの端末から届いた絵（JPEG の data URL だけ）を esc を通して img に入れる（統合 0056）
    [F, "box.innerHTML=''"],
    [F, "$('ftabs').innerHTML=''"],
    [E, "$('viewBox').innerHTML='<div class=\"fpanel on\" data-panel=\"safe\">'+sheet(body)+'</div>'"],
    [N, "$('ftabs').innerHTML=TABS.map(function(t){return'<button class=\"ftab'+(t[0]===actTab?' on':'')+'\" role=\"tab\" aria-selected=\"'+(t[0]===actTab?'true':'false')+'\" aria-controls=\"panel-'+t[0]+'\" data-tab=\"'+t[0]+'\">'+esc(t[1])+'</button>'}).join('')"],
    [E, "$('viewBox').innerHTML=TABS.map(function(t){return'<div class=\"fpanel'+(t[0]===actTab?' on':'')+'\" role=\"tabpanel\" id=\"panel-'+t[0]+'\" aria-label=\"'+esc(t[1])+'\" data-panel=\"'+t[0]+'\">'+(P[t[0]]||'')+'</div>'}).join('')"],
    [F, "bar.innerHTML=''"],
    [E, "bar.innerHTML='<span>'+msg+'</span><button type=\"button\" id=\"fromMasterClose\">一覧に戻る</button>'+hop"]
  ],
  "genogram.html": [
    [F, "sel.innerHTML = '<option value=\"\">— 保存済みから読込 —</option>'"]
  ],
  "help-sec.js": [],
  "help-find-calc.js": [],   /* 使い方の探す入口の純関数・画面に入れない（2026-12-06） */
  "help-vocab.js": [],       /* 見つからなかった言葉を数える語の一覧（データだけ・画面に入れない・2026-12-08） */
  "help-alias.js": [],       /* 節の言い換え（データだけ・画面に入れない・2026-12-08） */
  "help-find.js": [],        /* 結果は textContent だけで入れる（2026-12-06） */
  "help-stats.js": [],       /* 管理者の回数の表は textContent だけで入れる（2026-12-06） */
  "help.html": [],
  "index.html": [],
  "kotowaza-jiten.html": [],
  "login.html": [],
  "login.js": [],
  "mailer/public/app.js": [],
  "mailer/public/index.html": [],
  "mailer/server/api.js": [],
  "mailer/server/build.js": [],
  "mailer/server/calendar.js": [],
  "mailer/server/datetime.js": [],
  "mailer/server/demo.js": [],
  "mailer/server/diagnose.js": [],
  "mailer/server/google.js": [],
  "mailer/server/ics.js": [],
  "mailer/server/imap.js": [],
  "mailer/server/index.js": [],
  "mailer/server/mail-service.js": [],
  "mailer/server/sanitize.js": [],
  "mailer/server/schedule-extract.js": [],
  "mailer/server/smtp.js": [],
  "mailer/server/store.js": [],
  "mailer/server/tasks.js": [],
  "mailer/src/api.js": [],
  "mailer/src/calendar-util.js": [],
  "mailer/src/util.js": [],
  "meds-effect-dict.js": [],
  "meds-yakka-naiyo.js": [],
  "meds-yakka-yj.js": [],
  "menu-settings.html": [],
  "menu-settings.js": [],
  "su-app-gate.js": [],
  "su-gas-auth.js": [],
  "moushiokuri-viewer.html": [],
  "overview-compare.html": [],
  "overview-compare.js": [],
  "overview-compare-go.js": [],
  "patch-calendar.html": [],
  "perf-report.html": [],
  "perf-report.js": [
    [N, "$('kpis').innerHTML = kpi('記録した回数', s.n, '回') + kpi('画面が出るまで（中央値）', fmt(s.dcl50), '秒') + kpi('読み込みが終わるまで（中央値）', fmt(s.done50), '秒') + kpi('通信1回（中央値）', fmt(s.one50), '秒')"],
    [F, "$('tApp').innerHTML = '<tr><td class=\"empty\" colspan=\"12\">記録がありません</td></tr>'"],
    [E, "$('tApp').innerHTML = '<thead><tr><th>アプリ</th><th>回数</th><th>画面が出るまで<br>中央値</th><th>遅い時</th>' + '<th>使えるまで<br>中央値</th>' + '<th>起動時の<br>通信回数<br>(GAS/SB/JSON)</th><th>読み込み完了<br>中央値</th><th>遅い時</th><th>通信1回<br>中央値</th>' + '<th>固まり<br>中央値</th><th>画面ファイル<br>大きさ(KB)</th><th>丸ごと<br>取り直し</th></tr></thead><tbody>' + s.apps.map(function (a) { return '<tr><td>' + esc(a.name) + '</td><td>' + a.n + '</td>' + cell(a.dcl50, TH.dcl) + cell(a.dcl90, TH.dcl) + cell(a.ready50, null) + '<td>' + cntText(a) + '</td>' + cell(a.done50, TH.done) + cell(a.done90, TH.done) + cell(a.one50, TH.one) + cell(a.tbt50, TH.tbt) + '<td>' + (a.kb == null ? '—' : Math.round(a.kb)) + '</td><td>' + a.full + '</td></tr>'; }).join('') + '</tbody>'"],
    [E, "$('tEp').innerHTML = s.eps.length ? '<thead><tr><th>接続先</th><th>回数</th><th>中央値</th><th>遅い時</th><th>最長</th></tr></thead><tbody>' + s.eps.map(function (e) { return '<tr><td>' + esc(e.ep) + '</td><td>' + e.n + '</td>' + cell(e.p50, TH.one) + cell(e.p90, TH.one) + cell(e.max, null) + '</tr>'; }).join('') + '</tbody>' : '<tr><td class=\"empty\">記録がありません</td></tr>'"],
    [E, "$('tKind').innerHTML = vs.kinds.length ? '<thead><tr><th>アプリ</th><th>GAS の種類</th><th>見えている時<br>回数</th><th>裏にある時<br>回数</th></tr></thead><tbody>' + vs.kinds.map(function (k) { return '<tr><td>' + esc(k.name) + '</td><td>' + esc(k.k) + '</td><td>' + k.v + '</td><td>' + k.h + '</td></tr>'; }).join('') + '</tbody>' : none"],
    [E, "$('tFile').innerHTML = vs.files.length ? '<thead><tr><th>アプリ</th><th>ファイル</th><th>見えている時<br>回数</th><th>裏にある時<br>回数</th></tr></thead><tbody>' + vs.files.map(function (k) { return '<tr><td>' + esc(k.name) + '</td><td>' + esc(k.k) + '</td><td>' + k.v + '</td><td>' + k.h + '</td></tr>'; }).join('') + '</tbody>' : none"],
    [E, "$('tVis').innerHTML = catRows.length ? '<thead><tr><th>アプリ</th><th>記録した<br>回数</th><th>分類</th><th>見えている時<br>回数</th><th>見えている時<br>合計秒</th>' + '<th>裏にある時<br>回数</th><th>裏にある時<br>合計秒</th></tr></thead><tbody>' + catRows.join('') + '</tbody>' : none"]
  ],
  "resident-master.html": [],
  /* 2026-11-13 に画面のスクリプトを resident-master.js へ移した（代入の一覧はそのまま移した・HTML に残した判定の区間には代入が無い） */
  /* 2026-12-12 に resident-master.js を13の部品へ分けた（並びも中身も変えずに移した）。代入の行は区分・注記を変えずに、実際に入った部品へ載せ直した */
  "resident-master-core.js": [
    [E, "gb.innerHTML=html"],   // 家族構成図の枠: ほかの端末から届いた絵（JPEG の data URL だけ）を esc を通して img に入れる（統合 0056）
    [E, "box.innerHTML=items.map(function(a){ return '<a href=\"'+esc(a.href)+'\" target=\"_blank\" rel=\"noopener\">'+ '<span class=\"ai\" aria-hidden=\"true\">'+esc(a.ic)+'</span>'+ '<span class=\"at\"><span>'+esc(facFill(a.name))+'</span><span class=\"ad\">'+esc(facFill(a.desc))+'</span></span></a>'; }).join('')"],
    [F, "if(!vma) box.innerHTML+='<p class=\"applead\" style=\"margin:4px 0 0\">訪問診療アプリは「☁️同期設定」でURLを登録すると表示されます。</p>'"],
    [E, "box.innerHTML=revHtml()"],   // 収支の見通し（2026-11-07）: 氏名・介護度・予定の名前・知らせの文は esc、金額は数だけ（RevenueCalc.yen）
    [E, "box.innerHTML=mealHtml(q)"],
    [E, "box.innerHTML=mfHtml()"],
    [F, "else box.innerHTML='<div class=\"empty\">写真つき一覧の部品を読み込めませんでした。ページを読み込み直してください</div>'"],   // 写真つき一覧の部品が読めない時（2026-12-02）
    [F, "box.innerHTML='<div class=\"empty\">'+(roster.length?'該当する入居者がいません':'入居者がいません。「同期設定」でURLを設定するか「新規」で登録してください')+'</div>'"],
    [E, "box.innerHTML=html"],
  ],
  "resident-master-sheets.js": [
  ],
  "resident-master-meds.js": [
    [E, "a.innerHTML=esc(st.msg||'')+(st.login ? ' <a href=\"login.html?next=resident-master.html\" target=\"_blank\" rel=\"noopener\">ログイン画面を開く（別のタブ）</a>'+ '<br>ログインしたら、この小窓の「🔄 もう一度確かめる」を押してください。' : '')"],
    [E, "$('msScroll').innerHTML='<table class=\"ms-tbl\"><thead><tr><th>居室</th><th>氏名</th><th>時間帯（定期薬から）</th>'+ '<th>確認が必要な行・読み取れない行</th><th>care-log の今</th><th>差分</th></tr></thead><tbody id=\"msBody\">'+ msRows.map(msRowHtml_).join('')+'</tbody></table>'"],
    [N, "cell.innerHTML=msDfHtml_(row, d)"],   /* 決まった表（MED_SLOT_LBL）の時間帯の名前だけ */
  ],
  "resident-master-medcand.js": [
    [E, "bar.innerHTML=show?('<button type=\"button\" class=\"mc-open\" id=\"mcOpen\"'+(n?'':' disabled')+'>💊 薬の変更候補（'+n+'件）</button>'+ (note?'<span class=\"mc-note\">'+esc(note)+'</span>':'')):''"],
    [E, "if(dm.innerHTML!==want) dm.innerHTML=want"],
    [F, "$('mcListBox').innerHTML=''"],
    [F, "$('mcWork').innerHTML=''"],
    [F, "$('mcBar').innerHTML=''"],
    [F, "if($('mcDMark')) $('mcDMark').innerHTML=''"],
    [F, "$('mcListBox').innerHTML=''"],
    [F, "$('mcWork').innerHTML=''"],
    [E, "$('mcListBox').innerHTML=lh"],
    [E, "$('mcWork').innerHTML=mcBulk?mcBulkHtml_():(mcCur?mcWorkHtml_():'<p class=\"mc-empty\">左の一覧から候補を選んでください。</p>')"],
    [E, "if(dv) dv.innerHTML=mcDiffHtml_()"],
    [E, "if(dv) dv.innerHTML=mcDiffHtml_()"],
  ],
  "resident-master-yakujo.js": [
    [F, "$('yjBody').innerHTML=''"],
    [F, "$('yjBody').innerHTML=''"],
    [F, "box.innerHTML=''"],
    [E, "box.innerHTML=h"],
  ],
  "resident-master-yjphoto.js": [
    [F, "b.innerHTML=''"],
    [E, "b.innerHTML=h"],
    [F, "if(b) b.innerHTML=''"],
  ],
  "resident-master-detail.js": [
    [F, "$('viewBox').innerHTML='<div class=\"loading\">読み込み中…</div>'"],
    [F, "$('viewBox').innerHTML='<div class=\"empty\">同期設定のURLが未設定です</div>'"],
    [E, "$('viewBox').innerHTML='<div class=\"empty\">取得に失敗しました: '+esc(e&&e.gone?String(e.message||''):rmErrWords_(e,'この方の取得'))+ (e&&e.gone?'':'<div style=\"margin-top:12px\"><button class=\"btn btn-sec\" id=\"viewRetry\" type=\"button\">🔄 もう一度読み込む</button></div>'+ '<div style=\"margin-top:8px;font-size:0.8125rem;color:var(--g6)\">混み合う時間帯は、どなたかの保存が終わるまで数十秒かかることがあります。</div>')+ '</div>'"],
    [E, "if(c.getAttribute('data-meds-id')===key) c.innerHTML=medsRegularCell(curResident.medsRegular)"],
    [F, "box.innerHTML='<div class=\"sheet\"><div class=\"sec\"><div class=\"sec-lbl\">薬剤情報</div><div class=\"sec-body\"><div class=\"row-cells\">'+ '<div class=\"cell\" style=\"flex:65\" data-two></div>'+ '<div class=\"cell\" style=\"flex:35;border-right:none\"></div>'+ '</div></div></div></div>'"],
    [E, "cellTwo.innerHTML=medsRegularCell(raw, map||null)"],
    [F, "out.innerHTML='<p class=\"muted\" style=\"color:var(--ng)\">'+esc(MEDS_FX_NG)+'</p>'"],
    [F, "out.innerHTML='<p class=\"muted\" style=\"color:var(--ng)\">先に同期設定のURLと合言葉を保存してください。</p>'"],
    [F, "out.innerHTML='<p class=\"muted\">名簿が空です。先に一覧を読み込んでください。</p>'"],
    [F, "out.innerHTML='<p class=\"muted\">薬効辞書を読み込み中…</p>'"],
    [E, "out.innerHTML='<p class=\"muted\" style=\"color:var(--ng)\">薬効辞書（med_dict）を読み込めないため点検できません'+ esc((mdErr||(e&&e.message))?('（'+(mdErr||e.message)+'）'):'')+'。時間をおいてもう一度お試しください。</p>'"],
    [N, "out.innerHTML='<p class=\"muted\">点検を中止しました（'+i+' / '+targets.length+' 名まで読み取り。1文字も書いていません）。</p>'"],
    [N, "out.innerHTML='<p class=\"muted\">点検中… '+i+' / '+targets.length+' 名</p>' +'<button class=\"btn btn-gray\" type=\"button\" id=\"medsAuditStopBtn\">中止</button>'"],
    [E, "out.innerHTML=h+'</div>'"],
  ],
  "resident-master-yjreview.js": [
    [E, "if(el&&el.getAttribute('data-id')===id) el.innerHTML=yjlHtml_(r.rows)"],
    [F, "el.innerHTML=''"],
    /* 薬情の見直し（2026-11-11）: 印（yrMarkHtml_）と一覧（yrPaint_）の外からの値は全部 esc を通す */
    [E, "el.innerHTML=yrMarkHtml_(id, yjlMem.rows)"],
    [F, "box.innerHTML='<p class=\"yr-note\" role=\"status\">読み込んでいます…</p>'"],
    [E, "box.innerHTML='<p class=\"yr-note\" role=\"alert\">読み込めませんでした：'+esc(A.err)+'</p>'"],
    [E, "box.innerHTML=h"],
    [F, "$('yrBody').innerHTML=''"],
    [F, "if(b) b.innerHTML=''"],
    [F, "if(sl) sl.innerHTML=''"],
  ],
  "resident-master-view.js": [
    [F, "b.innerHTML=''"],
    [E, "$('wisheet').innerHTML=wiHtml_(curResident)"],
    [F, "nav.innerHTML=''"],
    [E, "nav.innerHTML=secs.map(function(s,i){ return '<button type=\"button\" data-vgo=\"'+i+'\">'+esc(viewSecName_(s))+'</button>'; }).join('')+ '<button type=\"button\" class=\"all\" data-vall=\"open\">すべて開く</button>'+ '<button type=\"button\" class=\"all\" data-vall=\"fold\">すべてたたむ</button>'"],
    [E, "$('viewBox').innerHTML=glanceHtml_(r)+h"],
  ],
  "resident-master-edit.js": [
    [E, "$('editBox').innerHTML=h"],
    [N, "box.insertAdjacentHTML('beforeend',bfDisRowsEdit([{}],n))"],   /* 空の既往歴の行（[{}]）と行の番号だけ */
    [F, "bar.innerHTML=''"],
    [E, "bar.innerHTML=html"],
    [E, "box.innerHTML=h"],
    [F, "box.innerHTML='<button class=\"btn btn-sec\" id=\"supportLess\" type=\"button\">直近1年だけ表示に戻す</button>'"],
    [N, "box.innerHTML='<button class=\"btn btn-sec\" id=\"supportMoreBtn\" type=\"button\">以前の記録も編集する（'+hiddenCount+'件）</button>'"],
    [F, "else box.innerHTML=''"],
    [F, "box.innerHTML=''"],
    [E, "if(ls) ls.innerHTML=body"],
    [E, "box.innerHTML='<details class=\"slog-past\"><summary>'+esc(cap)+'</summary>'+ '<div class=\"slog-ro\">'+body+'</div></details>'"],
    [E, "box.innerHTML=h"],
    [E, "box.innerHTML=h"],
    [E, "box.innerHTML=h"],
    [E, "box.innerHTML=h"],
  ],
  "resident-master-revenue.js": [
    [E, "$('revMain').innerHTML=r.main"],   // 収支の見通しの数字の部分だけを差し替える（中身は revHtml と同じ）
    [E, "if(ll) ll.innerHTML=revLimLineText_(r.o.L)"],   // 収支の見通しの限度額の行（介護度の名前は esc・単位は数だけ）
  ],
  "resident-master-a4.js": [
    [E, "if(e.getAttribute('data-du-id')===key)e.innerHTML=html"],
    [F, "box.innerHTML=''"],
    [E, "$('a4sheet').innerHTML=h"],
    [F, "if(b)b.innerHTML=''"],
  ],
  "resident-master-boot.js": [
    [F, "$('bulkScroll').innerHTML='<div class=\"loading\">読み込み中…</div>'"],
    [F, "$('bulkScroll').innerHTML='<div class=\"empty\">対象の方がいません</div>'"],
    [E, "$('bulkScroll').innerHTML='<div class=\"empty\">取得に失敗しました: '+esc(rmErrWords_(e,'一括編集の読み込み'))+'</div>'"],
    [N, "$('bulkTabs').innerHTML=BULK_GROUPS.map(function(g){ return '<button class=\"chip'+(g[0]===bulkGroup?' on':'')+'\" type=\"button\" data-bg=\"'+esc(g[0])+'\">'+esc(g[1])+'</button>'; }).join('')"],
    [E, "$('bulkScroll').innerHTML=h"],
    [E, "$('nameWarnBody').innerHTML= '<p>次の <b>'+nmv.keyChanged.length+'名</b> の氏名を、スペースではなく<b>文字そのもの</b>を変えます。</p>'+ '<div class=\"nw-names\">'+names+'</div>'+ (nmv.dup.length?('<p class=\"nw-danger\"><b>⚠️ 直した後に同姓同名になります: '+esc(nmv.dup.join('・'))+'</b><br>'+ '同姓同名の方は、家族構成図や体重の最新値が同じ方のものとして扱われます。</p>'):'')+ '<p class=\"nw-danger\"><b>1. デイ利用日が、紙の上で誤って読まれることがあります（いちばん重い）</b><br>'+ 'A4様式・詳細画面の印刷・フェイスシートで「▲ 未確認」になります。'+ '<b>週間計画側の記録が利用者Noで紐づいていない方は「未確認」ではなく【空欄】</b>になり、'+ '紙の上で「デイ利用なし」と読まれます。この様式は救急搬送先や処方と同じ紙で'+ '<b>外部（居宅・病院）へ渡ります</b>。<br>'+ '→ <b>印刷の前に、週間計画アプリでも同じ氏名に直してください。</b></p>'+ '<p>スペースの調整と違い、文字が変わると次のことも起きます（<b>エラーは出ません。「無い」ように見えるだけです</b>）。</p>'+ '<ol>'+ '<li><b>排泄ケア記録のマスタ連携が止まります。</b>以後この方をマスタで入院・退去にしても届かず、'+ '居室・ふりがな・介護度も更新されません。<b>自然には戻りません</b>'+ '（排泄ケア記録で氏名を揃えるか「表記ゆれ確認済み」にすると戻ります）</li>'+ '<li><b>家族構成図</b>が「未作成」になります（図そのものは消えていません。'+ 'ジェノグラムで新しい氏名で保存し直すと戻ります）</li>'+ '<li><b>支援経過の取込</b>が見送られます（元のスプレッドシートの氏名も直してください）</li>'+ '<li><b>申送ビューア</b>で居室が出ず、五十音の並びが変わります</li>'+ '<li><b>体重の最新値</b>が古い値に戻ります（体重管理アプリ側が利用者Noで紐づいていない方だけ）</li>'+ '</ol>'+ '<p class=\"muted\">週間計画・ワークスケジュールの表示は自動では変わりません（旧表記のまま残ります）。'+ '週間計画側に利用者Noで紐づいていない行があると、予定ゼロの行が新しく作られることがあります。</p>'"],
  ],
  "shadow-check.html": [],
  "shadow-check.js": [],
  "shift-analyzer.html": [
    [F, "out.innerHTML = '<p class=\"muted\">勤務表を貼り付けて「集計」を押してください。</p>'"],
    [E, "out.innerHTML = '<p class=\"err\">読み取りに失敗しました: ' + esc(e.message) + '</p>'"],
    [E, "out.innerHTML = '<p class=\"err\">' + esc(parsed.error) + '</p>'"],
    [E, "out.innerHTML = '<p class=\"err\">集計中にエラーが発生しました: ' + esc(e2.message) + '</p>'"],
    [E, "$('results').innerHTML = html"],
    [F, "if (res0) res0.insertAdjacentHTML('afterbegin', oldMethodNoticeHTML())"],
    [F, "box.innerHTML = '<p class=\"muted\">保存済みの月はありません。各月を集計→「この月を保存」で蓄積すると、いつでも「表示」で見返せます（このツール専用の保存先。ライブのシフトは汚しません）。</p>'"],
    [E, "box.innerHTML = html"],
    [F, "box.innerHTML = ''"],
    [N, "box.innerHTML = '<section class=\"card accent\"><h3>選択 ' + sel.length + ' 月の期間平均（前3月・前年度判定用）</h3>' + '<div class=\"grid\">' + cell('合算（時間ベース）介福割合', '<b class=\"big\">' + pct(combined) + ' %</b>') + cell('合算 介福＋実務者割合', pct(combinedJ) + ' %') + cell('各月割合の単純平均', pct(simpleAvg) + ' %') + '</div><p class=\"note\">合算＝Σ介福実働÷Σ訪問実働（常勤換算の期間平均に相当）。自治体・様式により採用する平均の取り方が異なる場合はご確認ください。</p></section>'"],
    [E, "box.innerHTML = html"],
    [F, "$('results').innerHTML = ''"]
  ],
  "shift-app.html": [
    [E, "wrap.innerHTML = this.buildSheet(ctx, pm, dcw, null, '')"],
    [E, "wrap.innerHTML = '<div class=\"psplit-page psplit-a\">' + this.buildSheet(ctx, true, dcw, [1, 15], 'sheet-a') + '</div>' + '<div class=\"psplit-page psplit-b\">' + this.buildSheet(ctx, true, dcw, [16, last], 'sheet-b') + '</div>'"],
    [N, "bar.innerHTML = h"],
    [E, "pal.innerHTML = h"],
    [F, "el.innerHTML = '<p class=\"muted\">退避データはありません。</p>'"],
    [E, "el.innerHTML = h + '</table>'"],
    [E, "el.innerHTML = h"],
    [E, "document.getElementById('edSymsList').innerHTML = self.symCheckboxHtml(checkedSet)"],
    [E, "el.innerHTML = h"],
    [E, "document.getElementById('staffImportPreview').innerHTML = h"],
    [N, "document.getElementById('staffImportPreview').innerHTML = '<p>✓ 取込完了: 新規 ' + added + '名 / 更新 ' + updated + '名 / 除外 ' + r.excluded.length + '名' + ((r.skipped && r.skipped.length) ? ' / 形式外 ' + r.skipped.length + '名（未取込・一覧を確認してください）' : '') + '</p>'"],
    [E, "document.getElementById('settingsForm').innerHTML = h"],
    [E, "document.getElementById('drawer').innerHTML = html"],
    [E, "el.innerHTML = h"],
    [E, "document.getElementById('reqPreview').innerHTML = h"],
    [N, "document.getElementById('reqPreview').innerHTML = '<p>✓ ' + n + '名分を登録しました' + (hiddenN ? '（この月に表示しない職員（退職・休職・非表示） ' + hiddenN + '名分は登録していません）' : '') + '</p>'"],
    [N, "out.innerHTML = '<div class=\"panel\"><p class=\"muted\">勤務表を読んでいます（' + months.length + 'か月分）…</p></div>'"],
    [E, "out.innerHTML = self.tokuteiHtml_(ym, W, months, r)"],
    [E, "out.innerHTML = '<div class=\"panel\"><p class=\"muted\">数えられませんでした（' + esc(String(e && e.message || e)) + '）。</p></div>'"],
    [F, "tkOut.innerHTML = ''"],
    [E, "document.getElementById('officialTable').innerHTML = h"],
    [E, "el.innerHTML = h"],
    [E, "el.innerHTML = h"],
    [E, "dlg.innerHTML = h"],
    [E, "wrap.innerHTML = h"],
    [E, "dr.innerHTML = h"],
    [E, "box.innerHTML = h"],
    [E, "document.body.insertAdjacentHTML('afterbegin', '<div style=\"background:#c0392b;color:#fff;padding:10px\">初期化エラー: ' + escText(String(e.message || e)) + '</div>')"]
  ],
  "staff-actual-calc.js": [],   /* 2026-12-08: 職員マスタの勤怠の実績の純関数（DOM に触れない） */
  "staff-master-calc.js": [],
  "staff-master.html": [],
  "staff-master.js": [],
  "su-annot.js": [
    [F, "root.innerHTML = '<div class=\"sua-board\"></div><div class=\"sua-hover\"></div><div class=\"sua-cur\"></div><div class=\"sua-marks\"></div>' + '<div class=\"sua-bar\" role=\"toolbar\" aria-label=\"画面の指摘\">' + '<span class=\"sua-t\" aria-live=\"polite\"></span>' + '<button class=\"sua-btn sub\" type=\"button\" data-a=\"move\">帯を下へ</button>' + '<button class=\"sua-btn pri\" type=\"button\" data-a=\"done\">できた</button>' + '<button class=\"sua-btn sub\" type=\"button\" data-a=\"quit\">やめる</button>' + '</div>'"],
    [F, "marksBox.innerHTML = ''"],
    [N, "box.innerHTML = '<h3>指摘 ' + n + '<span class=\"sua-tag\"></span></h3>' + '<textarea maxlength=\"' + MAX_NOTE + '\" placeholder=\"例：ここの文字が切れる／この枠を右に揃えたい\" aria-label=\"この場所について一言\"></textarea>' + '<p class=\"sua-w\">氏名・居室番号・病名は書かないでください。</p>' + '<p class=\"sua-e\" hidden></p>' + '<div class=\"sua-row\">' + '<button class=\"sua-btn pri\" type=\"button\" data-a=\"ok\">決める</button>' + '<button class=\"sua-btn\" type=\"button\" data-a=\"up\">外側を選ぶ</button>' + '<button class=\"sua-btn\" type=\"button\" data-a=\"del\">' + (mark ? 'この指摘を消す' : '取り消す') + '</button>' + '</div>'"]
  ],
  "su-appnav.js": [],   /* 一覧の名前は textContent・三本線は createElementNS（2026-12-26） */
  "su-auth.js": [],
  "su-cfg-hint.js": [],
  "su-data-gas.js": [],
  "su-data-supabase.js": [],
  "su-data.js": [],
  "su-errors.js": [],
  "su-export-crypt.js": [],
  "su-export.js": [],
  "su-facility.js": [],
  "su-intro.js": [],
  "su-net.js": [],   /* 帯の文は固定の文を textContent で入れる（2026-11-12） */
  "su-office-look.js": [],   /* パンくず・丸い月の並びの文は textContent で入れる（2026-11-27） */
  "su-mfa-self.js": [],   /* 自分の2段階認証の手段（2026-12-08）: 代入なし（textContent と replaceChildren だけ・QR は img.src） */
  "su-dialog.js": [],   /* 窓の文は呼ぶ側の文を textContent で入れる・innerHTML は使わない（2026-11-12） */
  "su-shell.js": [],   /* 役割の札の文は固定の3つの文を textContent で入れる（2026-11-12） */
  "su-resident-hop.js": [],
  "su-cutover-gate.js": [],   /* 判定だけの純関数（画面に触らない）。表は shadow-check.js が el と textContent で作る（試験 cutover_gate_test） */   /* 帯の HTML を作って返すだけ（代入しない）。中の値は全部 esc を通る（試験 resident_hop_test） */
  "su-itomari.js": [],
  "su-kv-shadow.js": [],
  "su-kv.js": [],
  "su-login-band.js": [],   /* 帯の文言・ボタンは textContent と setAttribute だけ（2026-11-02） */
  "su-device-role.js": [],   /* 端末の番号は textContent だけ（2026-11-08・統合 0081） */
  "app-access-devices.js": [],   /* 端末の用途の一覧は createElement と textContent だけ（2026-11-08・統合 0081） */
  "su-master-shadow.js": [],
  "su-menu.js": [],
  "su-patch-sync.js": [],
  "su-perf.js": [],
  "su-print.js": [
    [E, "dlg.innerHTML = '<form method=\"dialog\" class=\"su-pd\">' + '<h2>印刷の設定 <small>' + h(spec.label || name) + '</small></h2>' + (allow.indexOf('paper') >= 0 ? '<label>用紙<select name=\"paper\">' + opts(papers, cur.paper) + '</select></label>' : '') + (allow.indexOf('margin') >= 0 ? '<label>余白<select name=\"margin\">' + opts(MARGIN_CHOICES, mrg) + '</select></label>' : '') + (allow.indexOf('fit') >= 0 && canFit ? '<label>収め方<select name=\"fit\">' + opts(FIT_CHOICES, cur.fit) + '</select></label>' : '') + '<p class=\"su-pd-est\" aria-live=\"polite\"></p>' + '<label class=\"su-pd-remember\"><input type=\"checkbox\" name=\"remember\" checked> この設定を次回も使う（この端末）</label>' + '<div class=\"su-pd-btns\"><button value=\"reset\" type=\"button\">既定に戻す</button><span></span>' + '<button value=\"cancel\" type=\"button\">キャンセル</button><button value=\"print\" type=\"submit\" class=\"su-pd-primary\">印刷</button></div>' + '</form>'"]
  ],
  "su-report.js": [
    [F, "dlg.innerHTML = '<div class=\"sur-in\">' + '<h2>不具合を報告する</h2>' + '<p>何が起きたかを書いてください。端末やエラーの情報は自動で付きます。</p>' + '<p class=\"sur-warn\">この報告は、直す担当が見る場所に載ります。入居者・職員の氏名、居室番号、病名は書かないでください。</p>' + '<label for=\"sur-sym\">何が起きましたか</label>' + '<textarea id=\"sur-sym\" placeholder=\"例：印刷すると右端が切れる／保存を押しても戻ってしまう\"></textarea>' + '<div class=\"sur-ann\" id=\"sur-ann\" hidden>' + '<button class=\"sur-btn\" id=\"sur-pick\" type=\"button\">画面の場所を指して報告</button>' + '<div id=\"sur-ann-box\" hidden>' + '<label>画面の指摘</label><ol id=\"sur-ann-list\"></ol>' + '<canvas id=\"sur-ann-cv\" role=\"img\" aria-label=\"一緒に送る配置図（文字は塗りつぶし）\"></canvas>' + '<div class=\"sur-note\">この絵（配置図）も一緒に送ります。部品の四角と、文字がある所の帯だけです。文字・入力の値・写真は入っていません。</div>' + '<div class=\"sur-row\"><button class=\"sur-btn\" id=\"sur-repick\" type=\"button\">指し直す</button>' + '<button class=\"sur-btn\" id=\"sur-unpick\" type=\"button\">指摘を消す</button></div>' + '</div></div>' + '<label>送る内容（これがそのまま渡ります）</label>' + '<div class=\"sur-pre\" id=\"sur-prev\"></div>' + '<div class=\"sur-row\">' + '<button class=\"sur-btn pri\" id=\"sur-copy\" type=\"button\">この内容をコピー</button>' + '<button class=\"sur-btn\" id=\"sur-send\" type=\"button\" hidden>そのまま送信</button>' + '<button class=\"sur-btn\" id=\"sur-close\" type=\"button\">とじる</button>' + '</div><div class=\"sur-ok\" id=\"sur-msg\" hidden></div>' + '<div class=\"sur-note\" id=\"sur-note\" hidden>この端末はログインしているか送信先が設定されているため、画面でエラーが起きた時は、エラーの種類・ファイル名・行番号・端末の種類だけが自動で送られます（エラーの文の中身、氏名、記録、合言葉は送りません。ログインしている時は、送った人のアカウントが記録に残ります）。</div>' + '</div>'"],
    [F, "list.innerHTML = ''"]
  ],
  "su-roster.js": [],
  "su-staff-names.js": [],
  "su-sync-stale.js": [],
  "su-health-calc.js": [],   /* 判定の純関数・画面に入れない（2026-11-14） */
  "su-health.js": [],        /* 保存の失敗を数えて送るだけ・画面に入れない（2026-11-14） */
  "su-help-send.js": [],     /* 使い方で探した回数を送るだけ・画面に入れない（2026-12-06） */
  "su-voice-calc.js": [],   /* 話して残すの純関数（2026-12-23） */
  "su-voice.js": [],        /* 話して残すの下書きの帯と一覧（文字は textContent・value で入れる・2026-12-23） */
  "voice-note.html": [],
  "voice-note.js": [],      /* 話して残すの画面（文字は textContent で入れる・2026-12-23） */
  "su-sb-link.js": [],      /* 仕上げ番から届いた件数の帯（文字は textContent で入れる・2026-12-12） */
  "su-silent.js": [],        /* 空だった catch の回数を数えて送るだけ・画面に入れない（2026-12-05） */
  "su-health-badge.js": [],  /* 札の文は数と時間を textContent で入れる（2026-11-14） */
  "su-weight-shadow.js": [],
  "su-weight-live.js": [],
  "su-res-full.js": [],
  "su-tp-full.js": [],
  "su-adm-full.js": [],
  "su-res-read.js": [],
  "su-ho-read.js": [],
  "ho-sum-calc.js": [],
  "ho-sum.js": [],
  "su-stf.js": [],
  "su-stf-full.js": [],
  "su-sup.js": [],
  "su-sup-full.js": [],
  "su-sa.js": [],
  "su-sa-full.js": [],
  "su-geno.js": [],
  "su-geno-full.js": [],
  "su-hb-full.js": [],
  "su-doc-full.js": [],
  "su-doc-live.js": [],
  "su-devcfg.js": [],   // 統合 0080（2026-11-08）: 配った接続先と合言葉を返すだけで、画面に何も書かない
  "supplies-calc.js": [],
  "sup-acl.js": [],
  "sup-invoice-calc.js": [],   // 2026-12-12: 請求書の割り付けを数えるだけで、画面に何も書かない（描くのは canvas）
  "sup-dun-calc.js": [],   // 2026-12-15: 下書きの文（文字列）と割合を数えるだけで、画面に何も書かない（画面は textarea の value と textContent で入れる）
  "sup-pay-calc.js": [],   // 2026-12-13: 入金の状態・月ごとの集計・CSV の読み取りと候補を数えるだけで、画面に何も書かない
  "supplies.html": [],
  "support-overview.html": [],
  "training-plan-form.js": [],
  "training-plan.html": [],
  "universe-sandbox/index.html": [],
  "universe-sandbox/js/app.js": [
    [F, "document.getElementById('bodyList').innerHTML = ''"],
    [N, "li.innerHTML = `<span class=\"dot\" style=\"background:#${b.color.toString(16).padStart(6, '0')}\"></span>${b.name}`"],
    [F, "ul.innerHTML = ''"],
    [N, "li.innerHTML = `<span class=\"dot\" style=\"background:#${b.color.toString(16).padStart(6, '0')}\"></span>${b.name}`"],
    [F, "box.innerHTML = '<p class=\"muted\">天体をタップで選択</p>'"],
    [N, "box.innerHTML = ` <div class=\"info-name\" style=\"color:#${b.color.toString(16).padStart(6, '0')}\">${b.name}</div> <div class=\"info-row\"><span>太陽からの距離</span><b>${sunDist.toFixed(3)} AU</b></div> ${parentRow} <div class=\"info-row\"><span>${spdLabel}</span><b>${kms.toFixed(1)} km/s</b></div> <label class=\"info-edit\">質量 (地球比) <input id=\"massEdit\" type=\"number\" step=\"0.1\" min=\"0.001\" value=\"${(sim.mass[i] / EARTH_MASS).toFixed(3)}\"> </label> <button id=\"focusBtn\" class=\"btn small\">この天体を中心に表示</button> `"]
  ],
  "universe-sandbox/js/data.js": [],
  "universe-sandbox/js/physics.js": [],
  "universe-sandbox/sw.js": [],
  "visit-overview.html": [],
  "visit-overview.js": [],
  "visit-overview-go.js": [],
  "weight-record.html": [
    [F, "b.innerHTML = '✅ 同期中'"],
    [F, "b.innerHTML = '⚠️ 接続エラー'"],
    [F, "b.innerHTML = '<span class=\"spin\">🔄</span> 同期中'"],
    [E, "sel.innerHTML = '<option value=\"\">選択してください</option>' + list.map(r=>{ const tag = isDischarged(r) ? '[退去] ' : ''; const cls = isDischarged(r) ? ' class=\"is-discharged\"' : ''; return `<option value=\"${escapeHtml(r.id)}\"${cls}>${tag}${r.room?`[${escapeHtml(r.room)}] `:''}${escapeHtml(r.name||'')}</option>`; }).join('')"],
    [E, "ov.innerHTML = sheetHtml"],
    [F, "body.innerHTML = ''"],
    [E, "tr.innerHTML = ` <td class=\"nm c-nm\"><span class=\"nm-link\" tabindex=\"0\" role=\"button\" data-go-input-rid=\"${escapeHtml(r.id)}\" title=\"${escapeHtml(r.name)}さんの入力画面を開く\">${escapeHtml(r.name)}</span><div class=\"ls-sub\"><span class=\"rm\">${r.room?`室 ${escapeHtml(r.room)}`:''}</span>${hasMf ? `${r.room ? ' · ' : ''}${mfHtml}` : ''}</div></td> <td class=\"c-sp\">${wrSparkSvg(r.id, listMonth)}</td> <td class=\"c-wt\">${wtHtml}</td> <td class=\"c-d1\" data-l=\"前月比\">${a ? diffHtml(a.diff1, a.pct1) + ((a.diff1==null && a.prev3 !== undefined && (a.prev3 || a.prev6)) ? '<div class=\"ls-sub\">前月の記録なし</div>' : '') : '—'}</td> <td class=\"c-d6\" data-l=\"6ヶ月比\">${a ? diffHtml(a.diff6, a.pct6) + (a.diff6!=null && wrCmpNote(a.prev6, 6, listMonth) ? `<div class=\"ls-sub\">${escapeHtml(wrCmpNote(a.prev6, 6, listMonth))}</div>` : '') : '—'}</td> <td class=\"c-st\">${stateHtml}</td> `"],
    [F, "body.innerHTML = `<tr><td colspan=\"6\" class=\"empty\">該当する入居者がいません</td></tr>`"],
    [E, "tbl.innerHTML = head + '<tbody>' + rows + '</tbody>'"],
    [E, "m.innerHTML = `<div class=\"gr-menu-h\">${escapeHtml(r ? r.name : '')}</div>` + `<button type=\"button\" role=\"menuitem\" data-gm=\"input\">${escapeHtml(ymGridLabel(gridMonth))}の体重を入力</button>` + `<button type=\"button\" role=\"menuitem\" data-gm=\"indiv\">個別のグラフを見る</button>` + `<button type=\"button\" role=\"menuitem\" data-gm=\"3y\">3年分の表を見る</button>`"],
    [F, "box.innerHTML = `<div style=\"padding:20px;text-align:center;color:var(--g6);font-size:0.9375rem\">入居者が登録されていません</div>`"],
    [E, "box.innerHTML = residents.map(r=>{ const existingRec = getRecordByDate(r.id, date); // exact-date duplicate const latestAny = getLatestRecordAny(r.id); const isChair = (r.wheelchairKg != null && r.wheelchairKg > 0); const chairKg = isChair ? wcLatestKg_(r.id, ym, date) : null; // 最新の重さ（設定の「最新」の行） // show previous weight (absolute latest) and its date, if any let prevHtml = '<span style=\"color:var(--g5)\">未登録</span>'; if(latestAny){ const dstr = latestAny.measuredOn || ymFmt(latestAny.yearMonth); prevHtml = `<div>前回<br><b>${latestAny.weight.toFixed(1)}</b><small>kg</small></div><div style=\"color:var(--g6);font-size:0.9375rem\">${escapeHtml(dstr)}</div>`; } const chairBadge = isChair ? `<span class=\"bk-wc\">車椅子 ${chairKg.toFixed(1)}kg</span>` : ''; const existBadge = existingRec ? `<span class=\"bk-ex\">${escapeHtml(date)} に既存記録あり（上書き）</span>` : ''; const chairHint = isChair ? `<span class=\"bk-ch\">実測</span>` : ''; const placeholder = latestAny ? (isChair ? (latestAny.rawWeight != null ? latestAny.rawWeight.toFixed(1) : (latestAny.weight + (chairKg||0)).toFixed(1)) : latestAny.weight.toFixed(1)) : ''; return ` <div class=\"bk-row${existingRec?' existing':''}\" data-rid=\"${escapeHtml(r.id)}\" data-existing=\"${existingRec?escapeHtml(existingRec.id):''}\" data-chair=\"${isChair?'1':'0'}\"> <div class=\"bk-nm\"> ${escapeHtml(r.name)} <span class=\"bk-rm\">${r.room?`室 ${escapeHtml(r.room)}`:''}</span> ${chairBadge} </div> <div class=\"bk-prev\">${prevHtml}</div> <div class=\"bk-in\"> <input type=\"number\" step=\"0.1\" min=\"20\" max=\"200\" placeholder=\"${placeholder}\" inputmode=\"decimal\"> <span class=\"bk-unit\">kg</span> </div> <div class=\"bk-badge\"> ${chairHint} ${existBadge} </div> <div class=\"bk-act\"> <button type=\"button\" class=\"bk-save\" data-rid=\"${escapeHtml(r.id)}\" title=\"この入居者だけ保存\">保存</button> </div> </div>`; }).join('')"],
    [N, "$('#bulkSummary').innerHTML = `入力済み: <b>${filled}</b> 名${existing?` （うち<b>${existing}</b>名は既存記録を上書き）`:''}`"],
    [N, "wrap.innerHTML = html"],
    [F, "c.innerHTML = ''"],
    [E, "b.innerHTML = `${escapeHtml(d.n)}${d.s?`<small>${d.s}</small>`:''}`"],
    [F, "c.innerHTML = ''"],
    [N, "b.innerHTML = `${t.n}<small>${t.short}</small>`"],
    [F, "if(inMode==='chair') $('#inWeightHint').innerHTML = ''"],
    [F, "else $('#inChairWeightHint').innerHTML = ''"],
    [N, "hint.innerHTML = bmiPart"],
    [N, "hint.innerHTML = `<span style=\"color:var(--g5)\">前回記録なし</span> ${bmiPart}`"],
    [E, "hint.innerHTML = `前回（${escapeHtml(prevLabel)} ${prevRec.weight.toFixed(1)}kg）比 <b style=\"color:${col}\">${sign}${diff.toFixed(1)}kg (${sign}${pct.toFixed(1)}%)</b> ${bmiPart}`"],
    [F, "box.innerHTML = ''"],
    [F, "box.innerHTML = `<div class=\"iex-empty\">この入居者の記録はまだありません。</div>`"],
    [E, "box.innerHTML = `<div class=\"iex-hd\">入力済み記録 <small>${list.length}件</small></div>${rows}${more}`"],
    [F, "el.innerHTML = `<div class=\"empty\" style=\"grid-column:1/-1\">データがまだありません。入力タブから記録してください。</div>`"],
    [E, "el.innerHTML = cell('最新体重', `${last.weight.toFixed(1)} <small style=\"font-size:0.9375rem;color:var(--g6)\">kg</small>`, ymFmt(last.yearMonth)) + bmiCell + cell('前月比', a?.diff1!=null ? `${a.diff1>0?'+':''}${a.diff1.toFixed(1)}` : '—', a?.diff1!=null ? `${a.pct1>0?'+':''}${a.pct1.toFixed(1)}%` : (recs.length > 1 ? '前月の記録なし' : ''), d1Cls) + cell('6ヶ月比', a?.diff6!=null ? `${a.diff6>0?'+':''}${a.diff6.toFixed(1)}` : '—', a?.diff6!=null ? `${a.pct6>0?'+':''}${a.pct6.toFixed(1)}%${escapeHtml(wrCmpNote(a.prev6, 6, last.yearMonth))}` : '', d6Cls) + (()=>{ const rk = wrNutritionRisk(rid, last.yearMonth); if(!rk || !rk.level) return cell('低栄養リスク', '—', '比べる記録・身長が無い', '', 'color:var(--g5)'); const cls = rk.level === 'high' ? 'rk-v-high' : rk.level === 'mid' ? 'rk-v-mid' : ''; const sub = rk.reasons.length ? escapeHtml(rk.reasons.join('・')) : (rk.compared ? '3%以上の減少なし' : 'BMIのみ（比べる記録なし）'); return `<div class=\"st-i\" title=\"体重とBMIだけで判定（血清アルブミン・食事摂取量は含みません）\"><div class=\"st-l\">低栄養リスク</div><div class=\"st-v ${cls}\">${rk.label}</div><div class=\"st-s\">${sub}</div></div>`; })() + cell('記録期間中', `${min.toFixed(1)}〜${max.toFixed(1)}`, `開始${first.weight.toFixed(1)}→現${last.weight.toFixed(1)} (${diffTotal>0?'+':''}${diffTotal.toFixed(1)}kg)`)"],
    [F, "body.innerHTML = ''"],
    [F, "body.innerHTML = `<tr><td colspan=\"9\" class=\"empty\">記録がありません</td></tr>`"],
    [E, "tr.innerHTML = ` <td style=\"text-align:start;padding-left:10px\">${dateLabel}</td> <td><b>${wrWeightOk(r) ? r.weight.toFixed(1) : '—'}</b>${chairBadge?`<br>${chairBadge}`:''}${r.recheck === 'confirmed' ? '<br><span class=\"rc-badge\" title=\"前回から大きく変わったため、測り直して同じ値だったことを確かめた記録\">測り直し済み</span>' : ''}</td> <td>${bmiHtml}</td> <td>${diffHtml}</td> <td>${escapeHtml(mainLabel(r.stapleForm))}${r.stapleAmount!=null?`<span class=\"sa-chip\">${escapeHtml(r.stapleAmount)}g</span>`:''}</td> <td>${escapeHtml(sideLabel(r.sideForm))}</td> <td>${TOGGLES.filter(t=>r[t.k]).map(t=>`<span class=\"tg-chip\">${t.short}</span>`).join('') || '<span style=\"color:var(--g5)\">—</span>'}</td> <td style=\"text-align:start;max-width:180px;word-break:break-word;white-space:normal\">${r.note?escapeHtml(r.note):'<span style=\"color:var(--g5)\">—</span>'}</td> <td class=\"hist-act\"> <button class=\"bn bo bsm\" data-edit-id=\"${escapeHtml(r.id)}\">編集</button> </td> `"],
    [F, "list.innerHTML = ''"],
    [F, "list.innerHTML = `<div class=\"empty\"> <svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2\" aria-hidden=\"true\"><path d=\"M20 6 9 17l-5-5\"/></svg> <div>対象のアラートはありません</div> </div>`"],
    [E, "div.innerHTML = ` <div class=\"al-ic\">${dir==='dn'?'↓':'↑'}</div> <div class=\"al-body\"> <div class=\"al-nm\">${escapeHtml(resident.name)}<span class=\"rm\">${resident.room?'室 '+escapeHtml(resident.room):''}</span><span class=\"eb ${a.level==='ng'?'eb-ng':'eb-w'}\">${a.level==='ng'?'警告':'注意'}</span></div> <div class=\"al-ms\"> ${a.reasons.map(x=>`<div>${x}</div>`).join('')} ${ack ? `<div class=\"al-ack-info\">✓ ${escapeHtml(wrAckText(ack))}</div>` : ''} <div style=\"margin-top:4px;color:var(--g6)\">対象月：<b>${ymFmt(ym)}</b> 体重：<b>${a.cur.weight.toFixed(1)}kg</b>${(()=>{const b=bmiOf(a.cur.weight,resident.heightCm);return b!=null?` BMI：<b>${b.toFixed(1)}</b>`:'';})()} 食事：<b>${escapeHtml(mainLabel(a.cur.stapleForm))}${a.cur.stapleAmount!=null?` ${escapeHtml(a.cur.stapleAmount)}g`:''}/${escapeHtml(sideLabel(a.cur.sideForm))}</b>${(()=>{const t=TOGGLES.filter(x=>a.cur[x.k]).map(x=>x.n);return t.length?` <b>${t.join('・')}</b>`:'';})()}</div> </div> </div> `"],
    [F, "act.innerHTML = ack ? `<button type=\"button\" class=\"bn bs bsm\" data-al-undo>確認を取り消す</button>` : `<button type=\"button\" class=\"bn bo bsm\" data-al-ack>確認した（対応を残す）</button>`"],
    [E, "f.innerHTML = `<label class=\"sr-only\" for=\"alAct_${escapeHtml(resident.id)}_${dir}\">対応</label>` + `<select id=\"alAct_${escapeHtml(resident.id)}_${dir}\">${WR_ACK_ACTIONS.map(x=>`<option>${escapeHtml(x)}</option>`).join('')}</select>` + `<input type=\"text\" maxlength=\"200\" placeholder=\"ひとこと（任意）\" aria-label=\"ひとこと（任意）\">` + `<button type=\"button\" class=\"bn bp bsm\" data-al-save>保存</button><button type=\"button\" class=\"bn bs bsm\" data-al-cancel>やめる</button>`"],
    [N, "doneBox.innerHTML = `<summary>確認済み（${doneItems.length}件）</summary>`"],
    [F, "c.innerHTML = ''"],
    [E, "b.innerHTML = `${escapeHtml(d.n)}${d.s?`<small>${d.s}</small>`:''}`"],
    [F, "c.innerHTML = ''"],
    [N, "b.innerHTML = `${t.n}<small>${t.short}</small>`"],
    [F, "tbl.innerHTML = ` <dt>主食</dt><dd class=\"empty\">—</dd> <dt>副食</dt><dd class=\"empty\">—</dd> <dt>オプション</dt><dd class=\"empty\">—</dd>`"],
    [E, "tbl.innerHTML = ` <dt>主食</dt><dd>${stapleStr}</dd> <dt>副食</dt><dd>${sideStr}</dd> <dt>オプション</dt><dd>${togStr}</dd>`"],
    [F, "box.innerHTML = ''"],   /* 取り消した記録の窓（2026-12-17）: 読み込みの前に空にする */
    [E, "box.innerHTML = r.rows.map(cxRowHtml_).join('')"],   /* 氏名・日付・体重・取り消した人・時刻・理由・番号は全部 escapeHtml（xss_weight_record_test の W14） */
    [F, "$('#cxList').innerHTML = ''"],
    [F, "box.innerHTML = '<div class=\"dup-none\">重複している入居者・氏名の無い行・持ち主のいない記録・登録を見送った人はいません。</div>'"],
    [E, "box.innerHTML = html"],
    [F, "list.innerHTML = ''"],
    [F, "list.innerHTML = `<div class=\"empty\">入居者が登録されていません。<br>「＋ 追加」から開始してください。</div>`"],
    [E, "div.innerHTML = ` <div class=\"rli-l\"> <div class=\"rli-n\">${escapeHtml(r.name)}${dcTag}</div> <div class=\"rli-s\">${r.room ? '部屋 ' + escapeHtml(r.room) + ' / ' : ''}${hStr}記録 ${n} 件</div> </div> <div class=\"rli-btns\"> <button class=\"bn bo bsm\" data-ed=\"${escapeHtml(r.id)}\">編集</button> </div> `"],
    [E, "body.innerHTML = THR_ROWS.map(({k,label})=>{ const t = THR[k]; const mk = (field, step) => `<input type=\"number\" min=\"0\" step=\"${step}\" data-thr=\"${k}.${field}\" value=\"${escapeHtml(t[field])}\">`; return `<tr> <td>${label}</td> <td class=\"th-w\">${mk('wKg','0.1')}</td> <td class=\"th-w\">${mk('wPct','0.1')}</td> <td class=\"th-ng\">${mk('ngKg','0.1')}</td> <td class=\"th-ng\">${mk('ngPct','0.1')}</td> </tr>`; }).join('')"],
    [N, "el.innerHTML = `<b>検知ルール：</b>${part('前月比', THR.m1)}<br>${part('3ヶ月比', THR.m3)}<br>${part('6ヶ月比', THR.m6)}` + `<br><span style=\"color:var(--g6)\">比べる相手は暦の月です（前月比＝1か月前、3ヶ月比＝3か月前・無ければ2か月前、6ヶ月比＝6か月前・無ければ5→4か月前）。それより前へはさかのぼりません。</span>` + `<br><span style=\"color:var(--g6)\">低栄養リスク（厚労省の区切り・体重とBMIだけで判定）：高＝1か月5%・3か月7.5%・6か月10%以上の減少／中＝どれかの期間で3%以上の減少かBMI 18.5未満。一覧と個別に札を出し、アラートには高リスクだけを上げます。</span>` + `<br><span style=\"color:var(--g6)\">前回の測定から5%以上か2.5kg以上変わった値は、保存の前に「測り直しましたか」と確かめます。</span>`"],   /* しきい値は kg > 0・pct > 0 を満たす時だけ出る＝数に読める値だけ */
    [F, "box.innerHTML = '<div class=\"wc-log-empty\">履歴はありません。車椅子重量を入れると、今日の日付で1行足されます。</div>'"],
    [E, "box.innerHTML = order.map(i=>{ const e = mdChairLog[i]; const latest = (i === latestIdx); return ` <div class=\"wc-log-item${latest ? ' latest' : ''}\"> ${latest ? '<span class=\"wc-log-tag\">最新</span>' : ''} <div class=\"wc-log-row\"> <input type=\"date\" data-wcl-on=\"${i}\" value=\"${escapeHtml(e.on || '')}\" aria-label=\"${latest ? '最新の' : ''}変更日\"> <input type=\"number\" data-wcl-kg=\"${i}\" step=\"0.1\" min=\"1\" max=\"50\" inputmode=\"decimal\" value=\"${e.kg > 0 ? Number(e.kg).toFixed(1) : ''}\" aria-label=\"車椅子の重さ（kg）\"> <span class=\"wc-log-u\">kg</span> <button type=\"button\" class=\"wc-log-del\" data-wcl-del=\"${i}\" aria-label=\"この行を消す\">削除</button> </div> </div>`; }).join('')"],
    [F, "bar.innerHTML=''"],
    [E, "bar.innerHTML=`<span>${msg}</span><button type=\"button\" id=\"fromMasterClose\">${state==='ok'?'解除':'閉じる'}</button>${hop}`"],
    /* 2026-12-18: 体重の見張りの箱（氏名・居室・番号・月・読めなかった理由は escapeHtml を通る・数は数にしてから出す＝xss_weight_record_test の W15） */
    [F, "if(b) b.innerHTML = ''"],
    [E, "box.innerHTML = h"]
  ],
  "work-schedule.html": [
    [F, "if (html !== undefined) e.innerHTML = html"],   /* 盤面の部品 el(tag, cls, html) の第3引数。今は3引数で呼ぶ所が無い（xss_work_schedule_test の W10 が確かめる） */
    [F, "boardEl.innerHTML = ''"],
    [F, "host.innerHTML = ''"],
    [F, "d.innerHTML = '<span class=\"am\"></span><span class=\"as\"></span><span class=\"alt-btns\"></span>'"],
    [F, "e0.innerHTML = '<span class=\"am\">この日の案はまだありません</span>'"],
    [F, "$('altList').innerHTML = '<div class=\"ai\"><span class=\"am\">読み込み中…</span></div>'"],
    [F, "$('altList').innerHTML = ''"],
    [F, "sh.innerHTML = ''"],
    [F, "ch.innerHTML = ''"],
    [F, "d.innerHTML = '<span class=\"am\"></span><span class=\"as\"></span><button class=\"tray-btn\"></button>'"],
    [F, "ch.innerHTML = '<div class=\"ai\"><span class=\"am\">未配置の支援はありません</span></div>'"],
    [F, "d.innerHTML = '<span class=\"am\"></span><span class=\"as\"></span><span class=\"alt-btns\"></span>'"],
    [F, "wrap.innerHTML = ''"],
    [F, "c.innerHTML = '<span class=\"c-name\"></span><br><span class=\"c-sub\"></span>'"],
    [N, "host.innerHTML = html"],
    [N, "$('calGrid').innerHTML = h"],
    [F, "sel.innerHTML = ''"],
    [F, "sel.innerHTML = ''"],
    [F, "dl.innerHTML = ''"],
    [F, "box.innerHTML = ''"],
    [F, "wrap.innerHTML = ''"],
    [F, "wrap.innerHTML = ''"],
    [F, "sel.innerHTML = ''"],
    [F, "wrap.innerHTML = ''"],
    [F, "un.innerHTML = ''"],
    [F, "if (!alerts.unassigned.length) un.innerHTML = '<div class=\"ai\"><span class=\"am\">なし 🎉</span></div>'"],
    [F, "d.innerHTML = '<span class=\"am\"></span><span class=\"as\"></span>'"],
    [F, "br.innerHTML = ''"],
    [F, "if (!alerts.noBreak.length) br.innerHTML = '<div class=\"ai\"><span class=\"am\">なし 🎉</span></div>'"],
    [F, "d.innerHTML = '<span class=\"am\"></span><button class=\"tray-btn\">空き時間に休憩1hを配置</button>'"],
    [F, "bump.innerHTML = ''"],
    [F, "if (!bl.length) bump.innerHTML = '<div class=\"ai\"><span class=\"am\">なし 🎉</span></div>'"],
    [F, "d.innerHTML = '<span class=\"am\"></span><span class=\"as\"></span>'"],
    [F, "oo.innerHTML = ''"],
    [F, "if (!ohl.length) oo.innerHTML = '<div class=\"ai\"><span class=\"am\">なし 🎉</span></div>'"],
    [F, "d.innerHTML = '<span class=\"am\"></span><span class=\"as\"></span>'"],
    [F, "ov.innerHTML = ''"],
    [F, "if (!ol.length) ov.innerHTML = '<div class=\"ai\"><span class=\"am\">なし 🎉</span></div>'"],
    [F, "d.innerHTML = '<span class=\"am\"></span><span class=\"as\"></span>'"],
    [F, "if (outEl) outEl.innerHTML = ''"],
    [N, "if (outEl) outEl.innerHTML = res.html"],
    /* 24時間配置・食事対応表（2026-10-27）。氏名・枠の名前・施設名・案の名前は WSStaffing.paperHtml の esc と画面の escH_ を通る（xss_work_schedule_test の W11 が確かめる） */
    [F, "if (p) p.innerHTML = ''"],
    [F, "if (sl) sl.innerHTML = ''"],
    [E, "$('rpMsg').innerHTML = '<span class=\"ng\">' + escH_(st.err) + '</span>'"],
    [F, "prev.innerHTML = ''"],
    [E, "$('rpMsg').innerHTML = msg.join('<br>')"],
    [E, "prev.innerHTML = WSStaffing.paperHtml(r, st.info)"],
    [F, "host.innerHTML = '<span class=\"off\">選べる職員がいません（職員名簿が読めない・名簿の1人に決まらない職員は選べません）</span>'"],
    [E, "host.innerHTML = h.join('')"],
    [F, "if (p) p.innerHTML = ''"],
    [F, "if (sl) sl.innerHTML = ''"],
    [E, "$('rp-print').innerHTML = st.err ? '' : WSStaffing.paperHtml(st.r, st.info)"],
    [F, "$('rp-print').innerHTML = ''"],
    /* 24時間配置表の期間のまとめて印刷（2026-10-27）。紙面は1日の表と同じ paperHtml を日ごとに並べる（xss_work_schedule_test の W12） */
    [E, "$('rp-print').innerHTML = (st && st.br) ? WSStaffing.rangePaperHtml(st.br.items, staff24RangeInfo_) : ''"],
    [F, "$('rp-print').innerHTML = ''"]
  ],
  "yakujo-calc.js": []
};

/* ══════════════ 公開中のファイルを数える ══════════════ */
console.log('— 公開中の .html・.js —');
let files = [];
try {
  files = execFileSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 })
    .split('\n').filter((f) => /\.(html|js)$/.test(f));
} catch (e) {
  t('git ls-files で公開中のファイルを数えられる', false, e.message);
}
t('公開中の .html・.js を数えられた（0件で空振りにしない）', files.length > 0, files.length);

const exclUsed = { file: new Set(), block: new Set(), stmt: new Set() };
const excludedFiles = [];
const targets = [];
/* シフト作成は 2026-12-07 から画面のスクリプトを部品 shift-app-*.js に出した。点検表は今までどおり shift-app.html の1件で持ち、
   画面が読む部品を元の位置へ戻した形で数える（部品だけを別に数えない・画面が読まない shift-app-*.js は別のファイルとして数える） */
const SHIFT_VIEW = require('./shift-app-view.js');
const SHIFT_APP_PARTS = files.includes('shift-app.html') ? SHIFT_VIEW.shiftAppParts(fs.readFileSync(path.join(ROOT, 'shift-app.html'), 'utf8')) : [];
for (const f of files) {
  if (EXCLUDE_DIRS.some((d) => f.startsWith(d.dir))) continue;
  if (SHIFT_APP_PARTS.includes(f)) continue;
  let src = fs.readFileSync(path.join(ROOT, f), 'utf8');
  if (f === 'shift-app.html') src = SHIFT_VIEW.shiftAppView(ROOT, src);
  const ex = EXCLUDE_FILES.find((x) => x.re.test(f) && src.slice(0, 2000).includes(x.head));
  if (ex) { exclUsed.file.add(ex); excludedFiles.push(f); continue; }
  targets.push({ f, src });
}

/* 実物の代入の一覧 */
const actual = {};
let total = 0;
for (const { f, src } of targets) {
  let out = [], hidden = [], outside = [];
  if (f.endsWith('.html')) {
    const blocks = scriptBlocks(src);
    let rest = '', pos = 0;
    for (const b of blocks) {
      rest += src.slice(pos, b.start); pos = b.end;
      const eb = EXCLUDE_BLOCKS.find((x) => x.file === f && x.heads.every((h) => b.body.slice(0, 600).includes(h)));
      if (eb) { exclUsed.block.add(eb); continue; }
      const x = extractJs(b.body); out = out.concat(x.out); hidden = hidden.concat(x.hidden);
    }
    rest += src.slice(pos);
    rest = rest.replace(/<script\b[^>]*\bsrc\s*=[^>]*>\s*<\/script>/gi, '');
    SINK.lastIndex = 0; let r;
    while ((r = SINK.exec(rest))) outside.push(rest.slice(Math.max(0, r.index - 60), r.index + 60).replace(/\s+/g, ' '));
  } else {
    const x = extractJs(src); out = x.out; hidden = x.hidden;
  }
  out = out.filter((s) => {
    const es = EXCLUDE_STMTS.find((x) => x.file === f && x.stmt === s);
    if (es) { exclUsed.stmt.add(es); return false; }
    return true;
  });
  if (hidden.length) t(f + '：コメント・文字列の中に代入の形が無い（読み違いで本物を見落とさないため）', false, hidden.join(' ／ '));
  if (outside.length) t(f + '：<script> の外に代入の形が無い', false, outside.join(' ／ '));
  actual[f] = out;
  total += out.length;
}

/* 配信で作る2画面（シフト作成・シフト分析）の次の形（2026-12-05 本人指示「英語の例外文は職員向けの1文に」）。
 * 部品 shift-parse.js と2画面は同じ PR で配られる（deploy.sh）。部品が公開中に無い間は今の形だけ、部品がある時は次の形だけを正とする
 * （どちらでも通す形にはしない＝配った後に古い形へ戻ったら落ちる）。置き換えた4か所はどれも固定の文か esc を通る（例外の文は画面に出さない）。
 * 配信が済んだら、点検表の本体を次の形に直し、ここを消してよい。 */
const CENSUS_NEXT_SWAP = {
  "shift-analyzer.html": [
    ["out.innerHTML = '<p class=\"err\">読み取りに失敗しました: ' + esc(e.message) + '</p>'",
     "out.innerHTML = '<p class=\"err\">' + esc(staffErr_(e, '勤務表を読み取れませんでした。日付の行・氏名・区分を含めて選び直して、もう一度貼り付けてください。', '勤務表の読み取り')) + '</p>'"],
    ["out.innerHTML = '<p class=\"err\">集計中にエラーが発生しました: ' + esc(e2.message) + '</p>'",
     "out.innerHTML = '<p class=\"err\">' + esc(staffErr_(e2, '集計できませんでした。ページを読み込み直してから、もう一度「集計」を押してください。', '集計')) + '</p>'"],
  ],
  "shift-app.html": [
    ["out.innerHTML = '<div class=\"panel\"><p class=\"muted\">数えられませんでした（' + esc(String(e && e.message || e)) + '）。</p></div>'",
     "out.innerHTML = '<div class=\"panel\"><p class=\"muted\">数えられませんでした。ページを読み込み直してから、もう一度押してください。</p></div>'"],
    ["document.body.insertAdjacentHTML('afterbegin', '<div style=\"background:#c0392b;color:#fff;padding:10px\">初期化エラー: ' + escText(String(e.message || e)) + '</div>')",
     "document.body.insertAdjacentHTML('afterbegin', '<div style=\"background:#c0392b;color:#fff;padding:10px\">画面を起動できませんでした。ページを読み込み直してください。</div>')"],
  ],
};
const PARSE_PUBLISHED = fs.existsSync(path.join(ROOT, 'shift-parse.js'));
function censusNext_(f) {
  const sw = CENSUS_NEXT_SWAP[f];
  if (!sw) return null;
  return CENSUS[f].map(([k, x]) => { const hit = sw.find((p) => p[0] === x); return [k, hit ? hit[1] : x]; });
}

/* ══════════════ (a) 全部のファイルが点検表に載っている ══════════════ */
console.log('— (a) 点検表に載っているか —');
const missing = targets.map((x) => x.f).filter((f) => !Object.prototype.hasOwnProperty.call(CENSUS, f));
t('公開中の対象ファイル ' + targets.length + ' 本が全部、点検表に載っている（新しいファイルは点検して足す）', missing.length === 0,
  '点検表に無いファイル: ' + missing.map((f) => f + '（代入 ' + actual[f].length + 'か所）').join('、'));
/* shift-parse.js は配信の PR で初めて置かれる（それまでは公開中に無くてよい・2026-12-05） */
const stale = Object.keys(CENSUS).filter((f) => !actual[f] && !(f === 'shift-parse.js' && !PARSE_PUBLISHED));
t('点検表に、公開中に無いファイルが残っていない', stale.length === 0, '公開中に無い: ' + stale.join('、'));

/* ══════════════ (b) ファイルごとに一致する ══════════════ */
console.log('— (b) ファイルごとの代入の一覧が点検表と一致するか —');
let nOk = 0;
for (const f of Object.keys(actual).sort()) {
  if (!Object.prototype.hasOwnProperty.call(CENSUS, f)) continue;
  const diffOf = (rows) => {
    const want = new Map();
    for (const [, s] of rows) want.set(s, (want.get(s) || 0) + 1);
    const got = new Map();
    for (const s of actual[f]) got.set(s, (got.get(s) || 0) + 1);
    const plus = [], minus = [];
    for (const [s, n] of got) for (let i = (want.get(s) || 0); i < n; i++) plus.push(s);
    for (const [s, n] of want) for (let i = (got.get(s) || 0); i < n; i++) minus.push(s);
    return { plus, minus };
  };
  const nx = PARSE_PUBLISHED ? censusNext_(f) : null;
  const rows = nx || CENSUS[f];
  const { plus, minus } = diffOf(rows);
  if (!plus.length && !minus.length) { nOk++; continue; }
  t(f + '：代入 ' + actual[f].length + 'か所が点検表（' + rows.length + 'か所）と一致する' + (nx ? '（部品を読む次の形）' : ''), false,
    '\n      点検表に無い（増えた・文が変わった）:\n' + plus.map((s) => '        + ' + s).join('\n') +
    '\n      実物に無い（減った・文が変わった）:\n' + minus.map((s) => '        - ' + s).join('\n'));
}
t('点検表と一致したファイル ' + nOk + ' 本（代入の総数 ' + total + 'か所）', nOk === Object.keys(actual).filter((f) => CENSUS[f]).length, nOk);

/* ══════════════ (c) 区分が3つのどれか ══════════════ */
console.log('— (c) 区分 —');
const badKind = [];
const sum = { [F]: 0, [E]: 0, [N]: 0 };
for (const f of Object.keys(CENSUS)) for (const row of CENSUS[f]) {
  if (!Array.isArray(row) || row.length !== 2 || !KINDS.includes(row[0]) || typeof row[1] !== 'string') badKind.push(f + ': ' + JSON.stringify(row).slice(0, 200));
  else sum[row[0]]++;
}
t('区分は「固定の文」「esc を通る」「数だけ」のどれか', badKind.length === 0, badKind.join(' ／ '));
console.log('    内訳: 固定の文 ' + sum[F] + '／esc を通る ' + sum[E] + '／数だけ ' + sum[N]);

/* ══════════════ 除外の一覧が古くなっていない ══════════════ */
console.log('— 除外 —');
EXCLUDE_FILES.forEach((x) => t('除外の部品が今もある: ' + x.re.source + '（' + x.why + '）', exclUsed.file.has(x)));
EXCLUDE_BLOCKS.forEach((x) => t('除外の埋め込み部品が今もある: ' + x.file + '（' + x.why + '）', exclUsed.block.has(x)));
EXCLUDE_STMTS.forEach((x) => t('除外の文が今もある: ' + x.file + ' ' + x.stmt.slice(0, 40) + '（' + x.why + '）', exclUsed.stmt.has(x)));
console.log('    除外したファイル: ' + excludedFiles.join('、'));

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗（' + ((Date.now() - T0) / 1000).toFixed(1) + '秒） ──────────');
process.exit(fail ? 1 : 0);
