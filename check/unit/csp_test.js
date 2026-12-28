/* 業務画面の CSP（2026-10-15 新設・代表者の依頼）
   実行: node check/unit/csp_test.js

   守ること:
     1 対象の業務画面はすべて CSP の meta を <meta charset> の直後（どのスクリプトよりも前）に持ち、
       画面の中のスクリプトの指紋（sha256）が今の中身と合っている（直したら node check/csp.mjs --write を回す）
     2 スクリプトは自サイトと指紋だけ（'unsafe-inline'・'unsafe-eval'・外のサイトを許さない）。通信は自サイト・Google の受け口・Supabase だけ
     3 画面にインラインのイベント属性（onclick= など）と javascript: の URL を書かない（CSP で止まる）
     4 指紋の計算はコメントの中の「<script>」を数えず、src 付き・JSON の札は数えない。英字以外の小文字化で位置がずれない
     5 配信で作る3画面（ワークスケジュール・シフト作成・シフト分析）は、CSP があれば中身と合っていること（次の配信で入る）
   ★実際のブラウザで止まるかは、PR の画素の見比べ（画面の例外）と手元のヘッドレス Chrome で確かめた（2026-10-15） */
'use strict';
const fs = require('fs');
/* 入居者マスタの画面のスクリプトは 2026-11-13 に resident-master.js へ移した（判定の区間 MC-JUDGE だけ HTML に残す）。移す前と同じ文字に戻して確かめる */
const { readMaster } = require('../master-page.cjs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
/* 職員マスタの画面のスクリプトは 2026-11-12 に staff-master.js へ移した。読み込みの札をその中身に戻し、移す前と同じ文字で確かめる */
const stfmPage_ = (h) => h.replace(/<script src="staff-master\.js\?v=[^"]*"><\/script>/, () => '<script>\n' + fs.readFileSync(path.join(__dirname, '..', '..', 'staff-master.js'), 'utf8') + '</script>');

let pass = 0, fail = 0;
function t(label, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + (detail !== undefined ? '  → ' + JSON.stringify(detail) : '')); }
}

(async () => {
  const C = await import(path.join(ROOT, 'check', 'csp.mjs'));

  console.log('\n— 1・2. 対象の画面の CSP —');
  for (const p of C.PAGES) {
    const html = fs.readFileSync(path.join(ROOT, p), 'utf8');
    const why = C.checkPage(html);
    t(p + ': CSP があり、指紋が中身と合う（置き場所も正しい）', why === '', why);
    const m = /data-su-csp content="([^"]*)"/.exec(html);
    const pol = m ? m[1] : '';
    const dir = n => (pol.split(';').map(x => x.trim()).find(x => x.startsWith(n + ' ')) || '');
    t(p + ': スクリプトは自サイトと指紋だけ', /^script-src 'self'( 'sha256-[A-Za-z0-9+/=]+')*$/.test(dir('script-src')), dir('script-src'));
    /* 事務所の Mac の中の道具（127.0.0.1）へもつなぐのは、印 su-csp-connect のある画面だけ。足す住所は csp.mjs の表（LOCAL_CONNECT）から作る
       （議事録の受け口＝担当者会議の記録・本人指示 2026-12-09／仕上げ番＝入居申込・調整と採用管理・代表者の決定 2026-12-12） */
    const mk = /<meta name="su-csp-connect" content="([^"]*)">/.exec(html);
    const extra = mk && C.LOCAL_CONNECT[mk[1]] ? ' ' + C.LOCAL_CONNECT[mk[1]] : '';
    t(p + ': 通信は自サイト・Google の受け口・Supabase だけ（印のある画面だけ表の住所を1つ足す）',
      dir('connect-src') === "connect-src 'self' https://script.google.com https://script.googleusercontent.com https://jhbernqawjrzqwrmqrih.supabase.co wss://jhbernqawjrzqwrmqrih.supabase.co" + extra, dir('connect-src'));
    t(p + ': 印の値は表にある物か、印が無い', !mk || Object.prototype.hasOwnProperty.call(C.LOCAL_CONNECT, mk[1]), mk && mk[1]);
    t(p + ': 既定は自サイト・object は無し・base は無し', dir('default-src') === "default-src 'self'" && dir('object-src') === "object-src 'none'" && dir('base-uri') === "base-uri 'none'");
  }
  t('対象は業務画面28（すでに自分の CSP を持つ画面と配信で作る画面は別。採用管理 2026-10-26・設備・修繕の記録 2026-11-03・勤怠の2画面 2026-11-18・給与 2026-11-19・受診連絡 2026-11-27・事故報告書 2026-11-28・話して残す 2026-12-23・委員会・研修・訓練 2026-12-26・入居者一覧表 2026-12-28）', C.PAGES.length === 28 && C.PAGES.includes('voice-note.html') && C.PAGES.includes('accident-report.html') && C.PAGES.includes('hospital-visit.html') && C.PAGES.includes('equip-log.html') && C.PAGES.includes('kintai.html') && C.PAGES.includes('kintai-clock.html') && C.PAGES.includes('payroll.html'), C.PAGES.length);

  console.log('\n— 3. インラインのイベント属性・javascript: の URL を書かない —');
  for (const p of C.PAGES.concat(['shift-app.html'])) {
    const html = p === 'staff-master.html' ? stfmPage_(fs.readFileSync(path.join(ROOT, p), 'utf8')) : readMaster(path.join(ROOT, p));
    if (p === 'shift-app.html' && !/data-su-csp/.test(html)) continue;   // シフト作成は次の配信で CSP が入ってから見る
    const at = [...html.matchAll(/[\s"'`]on(click|change|input|submit|keydown|keyup|load|error|focus|blur|mouseover|mouseout|dblclick|contextmenu)=\\?["']/g)].map(x => x[0].trim());
    t(p + ': onclick= などを書いていない', at.length === 0, at.slice(0, 5));
    t(p + ': javascript: の URL が無い', !/href=\\?["']javascript:/i.test(html));
    t(p + ': 属性で on○○ を後から足していない', !/setAttribute\(\s*['"]on[a-z]+['"]/.test(html));
  }

  console.log('\n— 4. 指紋の計算 —');
  const sample = '<!doctype html><meta charset="utf-8">\n<!-- 例: <script>alert(1)</script> -->\n<SCRIPT>a()</SCRIPT><script src="x.js"></script><script type="application/json">{"a":1}</script><script type="module">b()</script>';
  t('コメントの中・src 付き・JSON は数えず、大文字の札とモジュールは数える', JSON.stringify(C.inlineScripts(sample)) === JSON.stringify(['a()', 'b()']), C.inlineScripts(sample));
  t('英字以外の小文字化で位置がずれない（İ を含む）', JSON.stringify(C.inlineScripts('<meta charset="utf-8"><p>İİİ</p><script>c()</script>')) === JSON.stringify(['c()']));
  const crypto = require('crypto');
  t('指紋はブラウザと同じ形（sha256 の base64）', C.hashOf('a()') === "'sha256-" + crypto.createHash('sha256').update('a()').digest('base64') + "'");
  const w = C.withMeta(sample);
  t('meta は <meta charset> の直後に入り、2回書いても1つだけ', C.checkPage(w) === '' && C.withMeta(w) === w && (w.match(/data-su-csp/g) || []).length === 1, C.checkPage(w));
  t('中身を1文字変えると「合っていない」になる', /合っていません/.test(C.checkPage(w.replace('a()', 'a( )'))));

  console.log('\n— 4-2. 事務所の Mac の中の道具へつなぐ印の表 —');
  {
    t('表は議事録の受け口と仕上げ番の2つ（127.0.0.1 の決まった口だけ）', JSON.stringify(C.LOCAL_CONNECT) === JSON.stringify({ 'local-minutes': 'http://127.0.0.1:47821', 'local-shiageban': 'http://127.0.0.1:8971' }), C.LOCAL_CONNECT);
    t('前の名前 LOCAL_MINUTES は表の議事録の受け口と同じ', C.LOCAL_MINUTES === C.LOCAL_CONNECT['local-minutes']);
    const base = '<!doctype html><meta charset="utf-8">\n';
    const conn = (h) => (C.policy(h).split(';').map(x => x.trim()).find(x => x.startsWith('connect-src ')) || '');
    const plain = conn(base);
    for (const k of Object.keys(C.LOCAL_CONNECT)) {
      t('印 ' + k + ' の画面は ' + C.LOCAL_CONNECT[k] + ' だけを足す', conn(base + '<meta name="su-csp-connect" content="' + k + '">') === plain + ' ' + C.LOCAL_CONNECT[k]);
    }
    t('知らない値の印は何も足さない', conn(base + '<meta name="su-csp-connect" content="local-other">') === plain && conn(base + '<meta name="su-csp-connect" content="">') === plain && conn(base + '<meta name="su-csp-connect" content="toString">') === plain);
    t('印の無い画面は何も足さない', !/127\.0\.0\.1/.test(plain));
    const marked = C.PAGES.filter(p => /<meta name="su-csp-connect" content="local-shiageban">/.test(fs.readFileSync(path.join(ROOT, p), 'utf8'))).sort();
    t('仕上げ番の印は入居申込・調整と採用管理だけ', JSON.stringify(marked) === JSON.stringify(['admission-flow.html', 'ats.html']), marked);
    const minutes = C.PAGES.filter(p => /<meta name="su-csp-connect" content="local-minutes">/.test(fs.readFileSync(path.join(ROOT, p), 'utf8')));
    t('議事録の受け口の印は担当者会議の記録だけ', JSON.stringify(minutes) === JSON.stringify(['care-meeting.html']), minutes);
  }

  console.log('\n— 5. 配信で作る3画面 —');
  for (const p of C.DEPLOY_BUILT) {
    const f = path.join(ROOT, p);
    if (!fs.existsSync(f)) { t(p + ': 無い', false); continue; }
    const html = fs.readFileSync(f, 'utf8');
    if (!/data-su-csp/.test(html)) { console.log('  ・' + p + ': CSP はまだ（正本の組み立てに入れた。次の配信で入る）'); continue; }
    const why = C.checkPage(html);
    t(p + ': CSP の指紋が中身と合う', why === '', why);
  }

  console.log('\n— 6. 読み込みの順番で表示が変わらない（2026-10-15 の画素の見比べで見つけた）—');
  {
    const cs = fs.readFileSync(path.join(ROOT, 'connection-settings.html'), 'utf8');
    t('接続設定: 説明文の {{通所}} などは、施設情報が後から届いた時にも作り直す（CSP で順番が変わっても同じ表示）',
      /appsP\.setAttribute\('data-fac-tpl', sys\.apps\)/.test(cs) &&
      /SUFacility\.onReady\(function\(\)\{\n    try\{ Array\.prototype\.forEach\.call\(document\.querySelectorAll\('\[data-fac-tpl\]'\), function\(p\)\{ p\.textContent = facText\(p\.getAttribute\('data-fac-tpl'\)\); \}\); \}catch\(e\)\{\}/.test(cs));
  }

  console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  process.exit(fail ? 1 : 0);
})();
