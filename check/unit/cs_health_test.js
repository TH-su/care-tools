/* 接続設定（connection-settings.html）の「接続を確かめる」（2026-12-12 本人指示）。
   1. 判定（csHealthJudge_）: 系統 × 合言葉の種類 × 読み取りの確かめ（readRole）× ログインの役割 × 版 × 崩れた答え の組み合わせ
   2. 版の下限は、画面が切り替える前に求める版（su-geno-full.js・su-sa-full.js の NEED_VERSION）と同じ値
   3. 通信（csHealthPing_）: 送るのは読むだけの ping／stateRev だけ・ping の口の無い系統へ合言葉を送らない・別アプリと分かったら合言葉を送らない
   4. 合言葉・答えの中身（承認の URL など）が判定の結果のどこにも出ない
   5. 画面: 文字は textContent（el()）だけ・版の番号は管理者のログインの時だけ・設定が変わったら古い結果を捨てる・印刷に出さない
   架空の値だけを使う（本番の受け口・合言葉は使わない）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const src = fs.readFileSync(path.join(ROOT, process.env.CONN_HTML || 'connection-settings.html'), 'utf8');
let pass = 0, fail = 0;
function t(label, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + '  → ' + JSON.stringify(detail)); }
}
function cut(name) {
  const h = src.indexOf('function ' + name + '(');
  if (h < 0) throw new Error('関数が見つからない: ' + name);
  let i = src.indexOf('{', h), d = 0;
  for (; i < src.length; i++) { if (src[i] === '{') d++; else if (src[i] === '}') { d--; if (d === 0) return src.slice(h, i + 1); } }
}
function grab(re) { const m = src.match(re); if (!m) throw new Error('見つからない: ' + re); return m[0]; }

const box = { console };
vm.createContext(box);
vm.runInContext([
  grab(/var SYNC_SERVER_ID='silverunix-sync';/),
  grab(/var WIZ_TOKEN_SERVER = \{[^}]*\};/),
  grab(/var WIZ_TOKEN_UNSUPPORTED = \{[^}]*\};/),
  grab(/var CS_VER_NEED = \{[^}]*\};/),
  grab(/var CS_VER_NONE = \{[^}]*\};/),
  grab(/var CS_CAN = \{[^}]*\};/),
  cut('syncTargetVerdict'), cut('syncForeign'), cut('tokenVerdict_'),
  cut('csVerAtLeast_'), cut('csVerOf_'), cut('csHealthJudge_')
].join('\n'), box);
const J = (id, r, login) => box.csHealthJudge_(id, '架空の系統', r, login || { ok: true, role: 'office' });
const ping = (json, status) => ({ reach: 'ok', status: status || 200, json });
const OFFICE = { ok: true, role: 'office' }, ADMIN = { ok: true, role: 'admin' }, FIELD = { ok: true, role: 'field' }, OUT = { ok: false, role: '' }, UNK = { ok: null, role: '' };

console.log('\n— 1. 判定 —');
{
  // 統合同期: 合言葉が通れば読める。書けるかは ping では分からない
  const r = J('ws', ping({ ok: true, server: 'silverunix-sync', codeVersion: '2026-10-17.1' }));
  t('統合同期: 読む できる・書く 確かめられない・版を取る・食い違い0', r.read === 'yes' && r.write === 'unknown' && r.ver === '2026-10-17.1' && r.issues.length === 0 && r.mark === 'part', r);
  const n = J('ws', ping({ ok: false, error: 'unauthorized' }));
  t('統合同期: unauthorized は合言葉違い（読む・書く できない・食い違い1）', n.read === 'no' && n.write === 'no' && n.issues.length === 1 && n.mark === 'ng', n);
  const w = J('ws', ping({ ok: true, server: 'silverunix-admission' }));
  t('統合同期: 別アプリの名札は「別のアプリ」', w.mark === 'ng' && /別のアプリ/.test(w.issues[0].staff), w);
}
{
  const base = { ok: true, server: 'silverunix-admission', codeVersion: '2026-10-29.1' };
  const a = J('adm', ping(Object.assign({ readRole: 'off' }, base)));
  t('入居申込・調整: readRole off は読む・書く できる・✓', a.read === 'yes' && a.write === 'yes' && a.mark === 'ok' && a.issues.length === 0, a);
  const b = J('adm', ping(Object.assign({ readRole: 'on' }, base)), OFFICE);
  t('入居申込・調整: readRole on・事務所でログイン → 読める', b.read === 'yes' && b.issues.length === 0, b);
  const b2 = J('tp', ping({ ok: true, server: 'silverunix-training', codeVersion: '2026-10-29.1', readRole: 'on' }), ADMIN);
  t('計画書: readRole on・管理者でログイン → 読める', b2.read === 'yes' && b2.write === 'yes' && b2.mark === 'ok', b2);
  const c = J('adm', ping(Object.assign({ readRole: 'on' }, base)), FIELD);
  t('入居申込・調整: readRole on・現場のアカウント → 読めない・食い違い（ログインし直す）', c.read === 'no' && c.issues.length === 1 && /ログインし直して/.test(c.issues[0].staff) && /READ_ROLE_CHECK/.test(c.issues[0].admin), c);
  const d = J('tp', ping({ ok: true, server: 'silverunix-training', codeVersion: '2026-10-29.1', readRole: 'on' }), OUT);
  t('計画書: readRole on・ログインしていない → 読めない・食い違い', d.read === 'no' && d.issues.length === 1 && /ログインしていない/.test(d.issues[0].staff), d);
  const e = J('tp', ping({ ok: true, server: 'silverunix-training', codeVersion: '2026-10-29.1', readRole: 'on' }), UNK);
  t('計画書: readRole on・ログインを確かめられない → 確かめられない（食い違いにしない）', e.read === 'unknown' && e.issues.length === 0 && e.mark === 'part', e);
  const f = J('adm', ping(Object.assign({ readRole: 'off', switched: true }, base)), OFFICE);
  t('入居申込・調整: 切り替えた後（switched）は保存しないことを食い違いにしない（書く 使いません・✓）', f.switched === true && f.read === 'yes' && f.write === 'na' && f.issues.length === 0 && f.mark === 'ok', f);
  const f2 = J('adm', ping(Object.assign({ readRole: 'on', switched: true }, base)), FIELD);
  t('入居申込・調整: 切り替えた後でも読み取りの確かめは見る（現場のアカウントは読めない食い違い）', f2.switched === true && f2.read === 'no' && f2.issues.length === 1, f2);
  const f3 = J('master', ping({ ok: true, role: 'field', readRole: 'off', switched: true }));
  t('入居者マスタ: 切り替えた後でも現場用の合言葉は食い違い（ほかの画面がまだ使う）・書くは「できません」のまま', f3.switched === true && f3.write === 'no' && f3.issues.length === 1 && /事務所用でない/.test(f3.issues[0].staff), f3);
  const g = J('adm', ping({ ok: false, error: 'unauthorized' }));
  t('入居申込・調整: 合言葉違い', g.mark === 'ng' && /合言葉が合っていない/.test(g.issues[0].staff), g);
}
{
  const a = J('master', ping({ ok: true, role: 'full', readRole: 'off' }));
  t('入居者マスタ: 事務所用の合言葉は読む・書く できる・版は返さない受け口で ✓', a.read === 'yes' && a.write === 'yes' && a.ver === '' && /返しません/.test(a.verNote) && a.mark === 'ok', a);
  const b = J('master', ping({ ok: true, role: 'field', readRole: 'off' }));
  t('入居者マスタ: 現場用の合言葉は 読む 一部・書く できない・食い違い', b.read === 'part' && b.write === 'no' && b.issues.length === 1 && /事務所用でない/.test(b.issues[0].staff), b);
  const c = J('master', ping({ ok: true, role: 'full', readRole: 'on' }), FIELD);
  t('入居者マスタ: readRole on・現場のアカウントは読めない', c.read === 'no' && c.write === 'yes' && c.issues.length === 1, c);
  const c2 = J('master', ping({ ok: true, role: 'field', readRole: 'on' }), FIELD);
  t('入居者マスタ: 現場用の合言葉は読み取りの確かめの対象外（「ログインし直して」を出さない）', c2.read === 'part' && c2.issues.length === 1 && !/ログインし直して/.test(c2.issues[0].staff), c2);
  const d = J('master', ping({ ok: false, error: '認証エラー' }));
  t('入居者マスタ: 認証エラーは合言葉違い', d.mark === 'ng' && d.read === 'no', d);
}
{
  const a = J('geno', ping({ ok: true, auth: 'ok', role: 'full', codeVersion: '2026-11-03.1', cutover: true }));
  t('家族構成図: 編集できる合言葉・版が下限ちょうど → ✓', a.mark === 'ok' && a.write === 'yes' && a.issues.length === 0, a);
  const b = J('geno', ping({ ok: true, auth: 'ok', role: 'view', codeVersion: '2026-11-03.1' }));
  t('家族構成図: 見るだけの合言葉は 書く できない・食い違い', b.read === 'yes' && b.write === 'no' && /見るだけ/.test(b.issues[0].staff), b);
  const c = J('geno', ping({ ok: true, auth: 'ok', role: 'full', codeVersion: '2026-10-06' }));
  t('家族構成図: 版が下限より古い → 食い違い（古い版）', c.mark === 'ng' && c.issues.length === 1 && /古い版/.test(c.issues[0].staff) && /2026-11-03\.1/.test(c.issues[0].admin), c);
  t('家族構成図: 管理者向けの文にも公開中の版の番号を入れない（番号は管理者の時だけ行に出す）', JSON.stringify(c.issues).indexOf('2026-10-06') < 0, c.issues);
  const d = J('geno', ping(null, 403));
  t('家族構成図: 本当の 403 は合言葉違い', d.mark === 'ng' && d.read === 'no', d);
  const e = J('analyzer', ping({ ok: true, server: 'shiftanalyzer-gas', role: 'ro', codeVersion: '2026-11-03.2' }));
  t('過去シフト: 読むだけの合言葉は書けない・食い違い', e.write === 'no' && e.issues.length === 1, e);
  const f = J('analyzer', ping({ ok: true, server: 'shiftanalyzer-gas', role: 'rw', codeVersion: '2026-11-03.1' }));
  t('過去シフト: 版 2026-11-03.1 は下限 2026-11-03.2 より古い', f.mark === 'ng' && /古い版/.test(f.issues[0].staff), f);
}
{
  const a = J('msk', ping({ ok: true, role: 'full', ver: '2026-11-18b', lastTick: 'x' }));
  t('申送ビューア: 版は ver から・書く口は無い（使いません）・✓', a.ver === '2026-11-18b' && a.write === 'na' && a.mark === 'ok', a);
  const b = J('med', ping({ ok: true }));
  t('薬学管理: {ok:true} は読める・版は返さない・✓', b.read === 'yes' && b.write === 'na' && b.mark === 'ok', b);
}
{
  const z = J('adm', { reach: 'nourl' });
  t('接続先を入れていない系統は食い違いにしない（使わない端末なら空欄でよい）', z.reach === 'none' && z.issues.length === 0 && z.mark === 'part', z);
  const a = J('haiben', { reach: 'unsupported' });
  t('排泄ケア記録: ping の口が無い → つながるだけ・読む・書く 確かめられない・食い違い0', a.reach === 'ok' && a.read === 'unknown' && a.write === 'unknown' && a.issues.length === 0 && a.mark === 'part', a);
  const b = J('adm', { reach: 'notoken' });
  t('合言葉が入っていない → 食い違い', b.mark === 'ng' && /合言葉がこの端末に入っていない/.test(b.issues[0].staff), b);
  const c = J('adm', { reach: 'offline', msg: 'つながりませんでした。' });
  t('つながらない → 食い違い（職員向けの1文に技術の言葉を入れない）', c.reach === 'no' && c.mark === 'ng' && !/GAS|デプロイ|トークン/.test(c.issues[0].staff) && /デプロイ/.test(c.issues[0].admin), c);
  const d = J('master', { reach: 'foreign' });
  t('別アプリの接続先（合言葉なしで分かった時）→ 食い違い', d.mark === 'ng' && /別のアプリ/.test(d.issues[0].staff), d);
}
{
  // 崩れた答えは ✓ にしない
  const bad = [ping('文字'), ping([]), ping({}), ping({ ok: true }), ping(null, 500)];
  const ids = ['ws', 'adm', 'tp', 'master', 'msk', 'geno', 'analyzer'];
  let worst = null;
  ids.forEach(id => bad.forEach(b => { const r = J(id, b); if (r.mark === 'ok' && !(id === 'med')) worst = worst || { id, b, r }; }));
  t('崩れた答え（文字・配列・空・名札なし・500）は どの系統でも ✓ にしない', worst === null, worst);
  const v = J('geno', ping({ ok: true, auth: 'ok', role: 'full', codeVersion: '<img src=x onerror=alert(1)>' }));
  t('版の番号は形を確かめ、形が違えば出さない', v.ver === '' && /返しませんでした/.test(v.verNote), v);
  t('どの系統の判定でも、読む・書くの値は表示の文の鍵にある', ['yes', 'no', 'unknown', 'na', 'part'].every(k => typeof box.CS_CAN[k] === 'string'), box.CS_CAN);
}

console.log('\n— 2. 版の下限は画面が求める版と同じ —');
{
  const need = f => (fs.readFileSync(path.join(ROOT, f), 'utf8').match(/var NEED_VERSION = '([^']+)'/) || [])[1];
  t('家族構成図の下限 = su-geno-full.js の NEED_VERSION', box.CS_VER_NEED.geno === need('su-geno-full.js'), { here: box.CS_VER_NEED.geno, there: need('su-geno-full.js') });
  t('過去シフトの下限 = su-sa-full.js の NEED_VERSION', box.CS_VER_NEED.analyzer === need('su-sa-full.js'), { here: box.CS_VER_NEED.analyzer, there: need('su-sa-full.js') });
}

console.log('\n— 3. 通信: 読むだけ・合言葉を送る先を絞る —');
const SENT = 'TOKEN-SENTINEL-架空-9f8e7d';
function pingBox(answer) {
  const sent = [];
  const store = {
    su_sync_common: JSON.stringify({ endpoint: 'https://script.google.com/macros/s/WS/exec', token: SENT }),
    adm_cfg: JSON.stringify({ url: 'https://script.google.com/macros/s/ADM/exec', token: SENT }),
    rmaster_cfg: JSON.stringify({ url: 'https://script.google.com/macros/s/MA/exec', token: SENT }),
    hbcr_api_url: 'https://script.google.com/macros/s/HB/exec', hbcr_api_token: SENT,
    'genogram:cloudCfg': JSON.stringify({ gasUrl: 'https://script.google.com/macros/s/GE/exec', gasToken: SENT })
  };
  const b = {
    console, JSON, String, Promise, setTimeout, clearTimeout, Object, Number, isFinite,
    RE_GAS_EXEC: /x/, RE_GAS_ANY: /x/,
    localStorage: { getItem: k => (k in store ? store[k] : null) },
    fetch: (url, o) => {
      const body = JSON.parse(o.body); sent.push({ url, body, headers: o.headers });
      const j = answer(url, body);
      const txt = JSON.stringify(j);
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(j), text: () => Promise.resolve(txt) });
    }
  };
  vm.createContext(b);
  vm.runInContext([grab(/var SYSTEMS = \[[\s\S]*?\n\];/), grab(/var SYNC_SERVER_ID='silverunix-sync';/), grab(/var WIZ_TOKEN_SERVER = \{[^}]*\};/),
    grab(/var WIZ_TOKEN_UNSUPPORTED = \{[^}]*\};/), grab(/var CS_VER_NEED = \{[^}]*\};/), grab(/var CS_VER_NONE = \{[^}]*\};/), grab(/var CS_CAN = \{[^}]*\};/),
    cut('lsGetStr'), cut('lsGetObj'), cut('readCur'), cut('probe'), cut('syncTargetVerdict'), cut('syncForeign'), cut('masterTargetVerdict'), cut('verifyMasterUrl'),
    cut('tokenPing_'), cut('tokenVerdict_'), cut('csVerAtLeast_'), cut('csVerOf_'), cut('csHealthJudge_'), cut('csHealthPing_'),
    'this.sysById=function(id){ for(var i=0;i<SYSTEMS.length;i++) if(SYSTEMS[i].id===id) return SYSTEMS[i]; };'].join('\n'), b);
  return { b, sent };
}
(async () => {
  {
    const { b, sent } = pingBox((url, body) => {
      if (/WS/.test(url)) return { ok: true, server: 'silverunix-sync', codeVersion: '2026-10-17.1' };
      if (/ADM/.test(url)) return { ok: true, server: 'silverunix-admission', codeVersion: '2026-10-29.1', readRole: 'off', authUrl: 'https://example.invalid/AUTH-SECRET-URL' };
      if (/MA/.test(url)) return body.action === 'stateRev' ? { ok: true, rev: 3 } : { ok: true, role: 'full', readRole: 'off' };
      if (/GE/.test(url)) return { ok: true, auth: 'ok', role: 'full', codeVersion: '2026-11-03.1' };
      return { ok: false, error: 'unknown action' };
    });
    const results = [];
    for (const id of ['ws', 'adm', 'master', 'haiben', 'geno']) {
      const s = b.sysById(id);
      const r = await b.csHealthPing_(s);
      results.push(b.csHealthJudge_(id, s.title, r, { ok: true, role: 'admin' }));
    }
    const acts = sent.map(x => x.body.action);
    t('送るのは ping と stateRev だけ（書く要求を送らない）', acts.every(a => a === 'ping' || a === 'stateRev'), acts);
    t('本文は text/plain で送る（形を変えない）', sent.every(x => x.headers['Content-Type'] === 'text/plain;charset=utf-8'), '');
    t('合言葉は URL に載せない', sent.every(x => x.url.indexOf(SENT) < 0), '');
    const hb = sent.filter(x => /HB/.test(x.url));
    t('ping の口の無い系統（排泄ケア記録）へは合言葉を送らない', hb.length === 1 && !('token' in hb[0].body), hb);
    const out = JSON.stringify(results);
    t('判定の結果に合言葉が出ない', out.indexOf(SENT) < 0, '');
    t('判定の結果に受け口の答えの中身（承認の URL）が出ない', out.indexOf('AUTH-SECRET-URL') < 0, '');
    t('通しで: 統合同期・入居申込・調整・入居者マスタ・家族構成図が食い違い0', results.filter(r => r.issues.length).length === 0, results.map(r => r.mark));
  }
  {
    const { b, sent } = pingBox((url, body) => (/WS/.test(url) ? { ok: false, error: '不明なaction' } : (/MA/.test(url) ? { ok: false, error: '不明なaction' } : {})));
    const rw = await b.csHealthPing_(b.sysById('ws'));
    const rm = await b.csHealthPing_(b.sysById('master'));
    t('統合同期: 合言葉なしで別アプリと分かったら合言葉を送らない', rw.reach === 'foreign' && sent.filter(x => /WS/.test(x.url)).every(x => !('token' in x.body)), rw);
    t('入居者マスタ: 合言葉なしで別アプリと分かったら合言葉を送らない', rm.reach === 'foreign' && sent.filter(x => /MA/.test(x.url)).every(x => !('token' in x.body)), rm);
  }

  console.log('\n— 4. 画面 —');
  const run = cut('csHealthRun_'), line = cut('csHealthLine_');
  t('文字は el()（textContent）で入れ、innerHTML を使わない', !/innerHTML/.test(run + line + cut('csHealthJudge_')), '');
  t('版の番号は管理者のログインの時だけ出す', /isAdmin \? '版 '\+res\.ver/.test(line) && /all\.login\.role==='admin'/.test(run), '');
  t('確かめている間に設定が変わったら古い結果を捨てる（wizGen）', /var gen=wizGen/.test(run) && /if\(gen!==wizGen\) return;/.test(run), '');
  t('設定を保存し直したら古い結果を消す', /function wizRefresh\(\)\{[^\n]*csHealthClear_\(\)/.test(src), '');
  t('結果を記録に回す時も合言葉・答えを入れない（note は場所の名前と種類だけ）', /SUErrors\.note\('接続を確かめる', e && e\.code \|\| 'error'\)/.test(run), '');
  t('ログインだけで使えるかの確かめが出そろってから対象を決める（画面を開いてすぐ押しても切り替え済みの系統を確かめない）', /Promise\.resolve\(wizLiveAll\)[\s\S]*var list=csHealthTargets_\(\)/.test(run) && /wizLiveAll = Promise\.all\(all\);/.test(cut('wizLiveStart')), '');
  t('ログインだけで使えると後から分かったら古い結果を消し、もう一度押す1行を出す', /wizLive\[id\]=true; wizRender\(\); csLiveApply_\(\); csHealthStale_\(\);/.test(cut('wizLiveStart')) && /もう一度「接続を確かめる」を押してください/.test(cut('csHealthStale_')), '');
  t('確かめの1つが例外を投げても、ほかの確かめを待つ（Promise.all を先に決着させない）', /\.then\(null, function\(\)\{\}\)\);/.test(cut('wizLiveStart')), '');
  t('時間切れ・例外の系統は印を付けずに「確かめられない」と控える', /if\(!settled\) wizLiveUnsure\[id\]=true;/.test(cut('wizLiveStart')) && /wizLiveUnsure\[id\]=true; try/.test(cut('wizLiveStart')), '');
  t('確かめられなかった家族構成図・過去シフトは ✓ にしない', /res\.unsure=true; if\(res\.mark==='ok'\) res\.mark='part';/.test(cut('csHealthUnsure_')), '');
  t('ログインの確かめは10秒で打ち切る（ボタンが戻らない道を作らない）', /ok\(\{ ok:null, role:'' \}\); \}, 10000\)/.test(cut('csHealthLogin_')), '');
  t('ログインだけで使える系統は確かめない', /!wizLive\[s\.id\]/.test(cut('csHealthTargets_')), '');
  t('ボタンの名前は「接続を確かめる」', /id="csHealthRun" type="button">接続を確かめる<\/button>/.test(src), '');
  t('枠は初めは隠し、端末の用途とログインの止めを通った後だけ出す', /id="csHealth" hidden>/.test(src) && /function startApp_\(\)\{[\s\S]*\$\('csHealth'\)\.hidden=false;/.test(src), '');
  t('印刷に出さない', /@media print \{ #csHealth \{ display: none !important; \} \}/.test(src), '');
  t('食い違いは ⚠ の1文と、畳んだ「管理者向けの直し方」で出す', /'⚠ '\+it\.staff/.test(run) && /'管理者向けの直し方'/.test(run), '');
  {
    const cases = [{ reach: 'offline', msg: 'x' }, { reach: 'foreign' }, { reach: 'notoken' }, ping({ ok: false, error: 'unauthorized' }), ping({ ok: false, error: '認証エラー' }),
      ping({ ok: true, server: 'silverunix-admission' }), ping({ ok: true, role: 'field', readRole: 'off' }), ping({ ok: true, auth: 'ok', role: 'view', codeVersion: '2026-11-03.1' }),
      ping({ ok: true, auth: 'ok', role: 'full', codeVersion: '2026-01-01' }), ping({ ok: true, server: 'shiftanalyzer-gas', role: 'rw', codeVersion: '2026-01-01' }),
      ping({ ok: true, server: 'silverunix-training', codeVersion: '2026-10-29.1', readRole: 'on' }), ping({ ok: true, role: 'full', readRole: 'on' })];
    const staff = [];
    ['ws', 'adm', 'tp', 'master', 'msk', 'geno', 'analyzer', 'med'].forEach(id => cases.forEach(c => [OFFICE, FIELD, OUT].forEach(L => J(id, c, L).issues.forEach(i => staff.push(i.staff)))));
    const bad = staff.filter(x => /GAS|デプロイ|トークン|READ_ROLE|codeVersion/.test(x));
    t('職員向けの文に GAS・デプロイ・トークンの語を入れない（全部の分岐の文 ' + staff.length + ' 件）', staff.length > 30 && bad.length === 0, bad.slice(0, 3));
  }

  console.log('\n' + (fail ? '✗ ' : '✓ ') + '接続を確かめる: 合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
