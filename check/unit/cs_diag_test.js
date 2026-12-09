/* 接続設定（connection-settings.html）の「接続を確かめる」（本人指示 2026-12-09）。
   1. 系統ごとに、つながるか・公開中の版の番号（ping の codeVersion／ver）・この端末の用途で読める／書けるかを出す
   2. 食い違い（つながらない・合言葉が違う・別のアプリ・事務所の端末に見るだけの合言葉・現場の端末に事務所用の入居者マスタの合言葉）には、職員向けの1文と管理者向けの直し方を出す
   3. 合言葉そのものは画面にも送り先の URL にも出さない。送るのは読むだけの ping だけ
   4. 確かめる口の無い系統（排泄・体重・報告先）・合言葉の無い系統は合言葉を送らない
   架空の接続先・合言葉だけを使う。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, 'connection-settings.html'), 'utf8');
let pass = 0, fail = 0;
function t(label, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + '  → ' + JSON.stringify(detail)); }
}
function grab(re) { const m = src.match(re); if (!m) throw new Error('見つからない: ' + re); return m[0]; }
function cut(name) {
  const h = src.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('関数が見つからない: ' + name);
  let i = src.indexOf('{', h), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } }
}

const URL_A = 'https://script.google.com/macros/s/FAKE_DIAG/exec';
const TOKEN = 'kasou-himitsu-9z';
function makeBox(store, answer) {
  const sent = [];
  const box = {
    RE_GAS_EXEC: /^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/, RE_GAS_ANY: /^https:\/\/script\.google\.com\/.*\/exec(\?|#|$)/,
    localStorage: { getItem: k => (k in store ? store[k] : null) },
    JSON, String, Object, Promise, setTimeout, clearTimeout, isFinite, Number,
    fetch: function (url, opt) {
      sent.push({ url, opt });
      const a = answer(JSON.parse(opt.body), url);
      if (a === 'down') return Promise.reject(new Error('offline'));
      return Promise.resolve({
        ok: a.status === 200, status: a.status,
        json: () => Promise.resolve(a.json),
        text: () => Promise.resolve(JSON.stringify(a.json))
      });
    }
  };
  vm.createContext(box);
  vm.runInContext([
    grab(/var SYSTEMS = \[[\s\S]*?\n\];/),
    cut('lsGetStr'), cut('lsGetObj'), cut('readCur'), cut('sysById'),
    grab(/var SYNC_SERVER_ID='[^']+';/), cut('syncTargetVerdict'), cut('syncTargetMessage'), cut('syncForeign'),
    cut('masterTargetVerdict'), grab(/var MASTER_WRONG_MSG='[^']+';/), cut('verifyMasterUrl'), cut('probe'),
    grab(/var WIZ_TOKEN_SERVER = \{[^}]+\};/), cut('tokenVerdict_'), grab(/var WIZ_TOKEN_UNSUPPORTED = \{[^}]+\};/),
    cut('tokenPing_'), grab(/var CS_DIAG_VER_RE=[^\n]+/), cut('csDiagVer_'), cut('csDiagOf_'), cut('csDiagOne_')
  ].join('\n') + '\nthis.sysById=sysById;', box);
  box.sent = sent;
  return box;
}
function cfg(store, id, url, token) {
  if (id === 'ws') store.su_sync_common = JSON.stringify({ endpoint: url, token });
  else if (id === 'geno') store['genogram:cloudCfg'] = JSON.stringify({ gasUrl: url, gasToken: token });
  else if (id === 'haiben') { store.hbcr_api_url = url; store.hbcr_api_token = token; }
  else store[{ adm: 'adm_cfg', tp: 'tp_cfg', master: 'rmaster_cfg', msk: 'msk_cfg', analyzer: 'shiftanalyzer:v1:cloud', med: 'med_cfg' }[id]] = JSON.stringify({ url, token });
}
function allText(o) { return JSON.stringify(o); }

(async function main() {
  const box0 = makeBox({}, () => ({ status: 200, json: {} }));
  const of = (v, j, role, id) => box0.csDiagOf_('計画書', v, j, role, id || 'tp');

  console.log('\n— 1. 版の番号 —');
  t('codeVersion を出す', of('ok', { ok: true, codeVersion: '2026-12-01.2' }, 'office').ver === '2026-12-01.2');
  t('codeVersion が無ければ ver を出す', of('ok', { ok: true, ver: 17 }, 'office').ver === '17');
  t('決まった形でない版は出さない（長すぎ・記号）', of('ok', { ok: true, codeVersion: '<b>x</b>' }, 'office').ver === '' && of('ok', { ok: true, codeVersion: 'a'.repeat(60) }, 'office').ver === '');
  t('つながらない時は版を出さない', of('offline', null, 'office').ver === '');

  console.log('\n— 2. 読める・書ける と 食い違い —');
  let d = of('ok', { ok: true }, 'office');
  t('通った合言葉は読める・書ける・食い違いなし', d.read === true && d.write === true && d.issue === '' && d.staff === '', d);
  d = of('readonly', { ok: true, role: 'ro' }, 'field');
  t('現場の端末の見るだけの合言葉は、読める・書けない・食い違いなし', d.read === true && d.write === false && d.issue === '', d);
  d = of('readonly', { ok: true, role: 'ro' }, 'office');
  t('事務所の端末の見るだけの合言葉は食い違い（office-ro）', d.issue === 'office-ro' && d.write === false && /事務所用/.test(d.staff) && /端末の用途/.test(d.admin), d);
  d = box0.csDiagOf_('入居者マスタ', 'limited', { ok: true, role: 'field' }, 'office', 'master');
  t('事務所の端末の入居者マスタに現場用の合言葉は食い違い', d.issue === 'office-ro', d);
  d = box0.csDiagOf_('入居者マスタ', 'limited', { ok: true, role: 'field' }, 'field', 'master');
  t('現場の端末の入居者マスタに現場用の合言葉は正しい形', d.issue === '' && d.read === true && d.write === false, d);
  d = box0.csDiagOf_('入居者マスタ', 'ok', { ok: true, role: 'full' }, 'field', 'master');
  t('現場の端末の入居者マスタに事務所用の合言葉は食い違い（field-full）', d.issue === 'field-full' && /現場用/.test(d.staff), d);
  d = of('ng', { error: 'unauthorized' }, 'office');
  t('合言葉が違う時は読めない・書けない・職員向けと管理者向けの文', d.issue === 'token' && d.read === false && d.write === false && /事務所へ知らせて/.test(d.staff) && /全端末へ配る/.test(d.admin), d);
  d = of('wrong', null, 'office');
  t('別のアプリの接続先', d.issue === 'wrong' && /別のアプリ/.test(d.staff), d);
  d = of('offline', null, 'field');
  t('つながらない', d.reach === false && d.issue === 'offline' && /アクセスできるユーザー/.test(d.admin), d);
  d = of('unknown', { ok: true, foo: 1 }, 'office');
  t('決まった形でない答えは読み書きを「確かめられません」にし、食い違いとも言わない', d.read === null && d.write === null && d.issue === '', d);
  d = of('nocheck', { ok: true }, 'office');
  t('確かめる口の無い系統は、つながるだけ', d.reach === true && d.read === null && d.issue === '', d);
  ['offline', 'token', 'wrong', 'office-ro', 'field-full'].forEach(k => {
    const r = [of('offline', null, 'office'), of('ng', {}, 'office'), of('wrong', null, 'office'), of('readonly', {}, 'office'),
      box0.csDiagOf_('入居者マスタ', 'ok', { ok: true, role: 'full' }, 'field', 'master')].find(x => x.issue === k);
    t('職員向けは1文（' + k + '）', r && (r.staff.match(/。/g) || []).length <= 2 && !/GAS|URL|デプロイ/.test(r.staff), r && r.staff);
  });

  console.log('\n— 3. 送る形と合言葉を出さないこと —');
  {
    const store = {}; cfg(store, 'tp', URL_A, TOKEN);
    const b = makeBox(store, () => ({ status: 200, json: { ok: true, server: 'silverunix-training', codeVersion: '2026-12-09.1' } }));
    const r = await b.csDiagOne_(b.sysById('tp'));
    const s = b.sent[0];
    t('POST・text/plain・本文は {action:"ping", token} だけ', s.opt.method === 'POST' && s.opt.headers['Content-Type'] === 'text/plain;charset=utf-8' && JSON.stringify(JSON.parse(s.opt.body)) === JSON.stringify({ action: 'ping', token: TOKEN }), s.opt);
    t('合言葉を URL に載せない', !s.url.includes(TOKEN), s.url);
    const d2 = b.csDiagOf_('計画書', r.verdict, r.json, 'office', 'tp');
    t('答えから版と読み書きを出す', d2.ver === '2026-12-09.1' && d2.read === true && d2.write === true, d2);
    t('出す1行に合言葉を含めない', !allText(d2).includes(TOKEN), d2);
  }
  {
    const store = {}; cfg(store, 'haiben', URL_A, TOKEN);
    const b = makeBox(store, () => ({ status: 200, json: { ok: true } }));
    const r = await b.csDiagOne_(b.sysById('haiben'));
    t('確かめる口の無い系統は合言葉を送らない', b.sent.every(x => !x.opt.body.includes(TOKEN)) && r.verdict === 'nocheck', b.sent.map(x => x.opt.body));
  }
  {
    const store = {}; cfg(store, 'tp', URL_A, '');
    const b = makeBox(store, () => ({ status: 200, json: { ok: true } }));
    const r = await b.csDiagOne_(b.sysById('tp'));
    t('合言葉の無い系統は つながるかだけ・「合言葉が入っていません」の印', r.verdict === 'nocheck' && r.noToken === true, r);
  }
  {
    const store = {}; cfg(store, 'ws', URL_A, TOKEN);
    const b = makeBox(store, () => ({ status: 200, json: { error: '不明なaction' } }));
    const r = await b.csDiagOne_(b.sysById('ws'));
    t('統合同期が別アプリと分かったら合言葉を送らない', r.verdict === 'wrong' && b.sent.every(x => !x.opt.body.includes(TOKEN)), b.sent.map(x => x.opt.body));
  }
  {
    const store = {}; cfg(store, 'adm', URL_A, TOKEN);
    const b = makeBox(store, () => 'down');
    const r = await b.csDiagOne_(b.sysById('adm'));
    t('つながらない時は offline', r.verdict === 'offline', r);
  }

  console.log('\n— 4. 画面の作り —');
  const run = cut('csDiagRun_');
  const blk = src.slice(src.indexOf('/* ═══════════ 接続を確かめる：'), src.indexOf('function wizRender(){'));
  t('ボタン「接続を確かめる」（押す所は .btn.sm＝44px）', /<button class="btn sm" id="csDiagRun" type="button">接続を確かめる<\/button>/.test(src) && /\.btn\.sm \{ min-height: 44px;/.test(src), '');
  t('結果は読み上げの対象（role=status）', /<div id="csDiagOut" role="status"><\/div>/.test(src), '');
  t('管理者向けの直し方は畳んで出す（details）', /el\('details','cs-diag-adm'\)/.test(run) && /'管理者向けの直し方'/.test(run), '');
  t('確かめている間に設定が変わったら古い結果は出さない', /var gen=wizGen;/.test(run) && /if\(gen!==wizGen\) return;/.test(run), '');
  t('console・端末の保存・innerHTML・token の表示が無い', !/console\./.test(blk) && !/setItem/.test(blk) && !/innerHTML/.test(blk) && !/c\.token\)[^;]*el\(/.test(blk), '');
  t('印刷に出さない', /@media print \{ #csDiag \{ display: none; \} \}/.test(src), '');

  console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log('  ✗ 例外: ' + e.message); process.exit(1); });
