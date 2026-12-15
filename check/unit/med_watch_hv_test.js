/* 受診連絡の「注意の表」の窓の下の「見る点の表（薬の見守り）」の節（hospital-visit.html・2026-12-15 本人指示）の試験
   実行: node check/unit/med_watch_hv_test.js
   守ること: 表は MedWatch.tableRows() を全部・確かめた日と役割の1行（MedWatch.reviewLine）・［見る点の表をすべて確かめた］は can_decide の人だけ。
     押すと確かめの窓の後に版と役割だけを送る（med_watch_review_put）。口が無い時は節ごと出さない（今と同じ見た目）。表の文字はエスケープ。
     開いた時に見る点を付ける処理（su-medwatch-sweep.js）を1回走らせる。注意の表の節・メニューの札（tbl）には触らない。
   ★データはすべて架空。出力に console を使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.join(__dirname, '..', '..');
const H = fs.readFileSync(path.join(ROOT, 'hospital-visit.html'), 'utf8');
const AL = require(path.join(ROOT, 'hv-med-alert.js'));
const MW = require(path.join(ROOT, 'med-watch-calc.js'));
let pass = 0, fail = 0;
const say = (m) => process.stdout.write(m + '\n');
function t(name, ok, info) { if (ok) { pass++; say('  ✓ ' + name); } else { fail++; say('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info).slice(0, 400) : '')); } }
function fnSrc(name) {
  const i = H.indexOf('function ' + name + '(');
  if (i < 0) return '';
  let d = 0, j = H.indexOf('{', i);
  for (; j < H.length; j++) { if (H[j] === '{') d++; else if (H[j] === '}') { d--; if (d === 0) return H.slice(i, j + 1); } }
  return '';
}
const tick = () => new Promise((r) => setTimeout(r, 0));

function box(st) {
  const calls = [], dom = { msg: {}, html: '', checked: st.by || '', alChecked: st.alBy || '', restored: [] };
  const env = {
    window: { HvMedAlert: AL, MedWatch: Object.assign({}, MW, { tableRows: () => (st.rows || MW.tableRows()) }) },
    alRev: null, alRevSt: 'ok', alCan: false, alSaving: false, alSeq: 0,
    mwRev: st.rev === undefined ? null : st.rev, mwRevSt: st.st, mwCan: !!st.can, mwSaving: false, mwSeq: 0, dlgOpen: '',
    esc: (v) => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])),
    openDlg_: (k, h) => { env.dlgOpen = k; dom.html = h; },
    alUrl_: () => {},
    setMsg: (id, m) => { dom.msg[id] = m; },
    note_: () => {},
    writeMenuDue_: () => calls.push({ menu: true }),
    confirm_: (m) => { calls.push({ confirm: m }); return Promise.resolve(st.ok !== false); },
    rpc_: (n, a) => { calls.push({ rpc: n, args: a }); return st.put ? Promise.resolve(st.put) : Promise.reject({ code: 'x' }); },
    friendly_: () => '通信の断り',
    document: {
      querySelector: (q) => (/checked/.test(q) ? (/al-by/.test(q) ? (dom.alChecked ? { value: dom.alChecked } : null) : (dom.checked ? { value: dom.checked } : null)) : { disabled: false }),
      querySelectorAll: (q) => ['薬剤師', '管理薬剤師'].map((v) => ({ value: v, set checked(x) { if (x) dom.restored.push((/al-by/.test(q) ? 'al-by' : 'mw-by') + '=' + v); } }))
    },
    Promise,
  };
  env.window.window = env.window;
  vm.createContext(env);
  vm.runInContext('var window=this.window;' + [fnSrc('alDlg_'), fnSrc('mwSecHtml_'), fnSrc('mwPut_'), fnSrc('mwTake_')].join('\n'), env);
  return { env, calls, dom };
}

(async () => {
  let b = box({ st: 'ok', can: false });
  b.env.alDlg_();
  const sec = b.dom.html.slice(b.dom.html.indexOf('mw-sec'));
  t('★見る点の表の節は、注意の表の文と［表をすべて確かめた］の後ろ（窓の下側）', b.dom.html.indexOf('見る点の表（薬の見守り）') > b.dom.html.indexOf('al-list') && b.dom.html.indexOf('mw-sec') > b.dom.html.indexOf('id="d-msg"') &&
    b.dom.html.indexOf('mw-sec') > b.dom.html.indexOf('data-act="dlg-close"'));
  t('見る点の表を全部並べる', (sec.match(/<li>/g) || []).length === MW.tableRows().length, (sec.match(/<li>/g) || []).length);
  t('確かめがまだの時は ⚠ の行（版つき）', new RegExp('al-line due[^>]*>⚠ 見る点の表：版 ' + MW.VERSION.replace(/\./g, '\\.')).test(sec));
  t('★押せない方には［見る点の表をすべて確かめた］も役割の選びも出さず、押せる人を書く', !/mw-put/.test(sec) && !/name="mw-by"/.test(sec) && /薬の見直し/.test(sec));
  b = box({ st: 'ok', can: true });
  b.env.alDlg_();
  t('★節のボタンは go の紫でない形・名前は「見る点の表（薬の見守り）をすべて確かめた」', /<button type="button" class="btn orange" data-act="mw-put">見る点の表（薬の見守り）をすべて確かめた<\/button>/.test(b.dom.html) && !/class="btn go" data-act="mw-put"/.test(b.dom.html));
  t('★押せる方には役割の選び（初めは選ばない）と［見る点の表（薬の見守り）をすべて確かめた］', /data-act="mw-put"/.test(b.dom.html) && /name="mw-by" value="薬剤師"/.test(b.dom.html) && /name="mw-by" value="管理薬剤師"/.test(b.dom.html) && !/checked/.test(b.dom.html));
  b = box({ st: 'ok', can: true, rows: [{ what: '<b>', points: '<i>', names: '<img src=x onerror=1>', src: '元：&' }] });
  b.env.alDlg_();
  t('★表の文字はエスケープして出す', !/<img|<b>|<i>/.test(b.dom.html.slice(b.dom.html.indexOf('mw-sec'))) && /&lt;img src=x onerror=1&gt;/.test(b.dom.html));
  b = box({ st: 'none', can: true });
  b.env.alDlg_();
  t('★口が無い（0222 の前）時は節ごと出さない', !/mw-sec|見る点の表/.test(b.dom.html) && /注意の表/.test(b.dom.html));
  b = box({ st: 'ng', can: true });
  b.env.alDlg_();
  t('読めない時は読めないと出し、押すボタンを出さない', /mw-sec[\s\S]*読めませんでした/.test(b.dom.html) && !/mw-put/.test(b.dom.html));
  b = box({ st: 'ok', can: true, rev: { version: MW.VERSION, checked: '2026-12-15', by: '薬剤師' } });
  b.env.alDlg_();
  t('今の版の記録がある時は確かめた日と役割の1行（⚠ なし）', /確かめた日 2026-12-15・確かめた人 薬剤師/.test(b.dom.html) && !/mw-sec[\s\S]*al-line due/.test(b.dom.html));

  b = box({ st: 'ok', can: true, by: '' });
  b.env.dlgOpen = 'tbl'; b.env.mwPut_(); await tick();
  t('役割を選ばないと送らない', !b.calls.some((c) => c.rpc) && /役割/.test(b.dom.msg['mw-msg'] || ''));
  b = box({ st: 'ok', can: true, by: '薬剤師', ok: false });
  b.env.dlgOpen = 'tbl'; b.env.mwPut_(); await tick();
  t('確かめの窓でやめたら送らない', b.calls.some((c) => c.confirm) && !b.calls.some((c) => c.rpc));
  b = box({ st: 'ok', can: true, by: '管理薬剤師', alBy: '薬剤師', put: { ok: true, can_decide: true, latest: { version: MW.VERSION, checked: '2026-12-15', by: '管理薬剤師' } } });
  b.env.dlgOpen = 'tbl'; b.env.mwPut_(); await tick(); await tick();
  const put = b.calls.find((c) => c.rpc);
  t('★押すと確かめの窓の後に版と役割だけを送る', put && put.rpc === 'med_watch_review_put' && JSON.stringify(put.args) === JSON.stringify({ p_version: MW.VERSION, p_by: '管理薬剤師' }) && /見る点の表の全部（\d+項目）/.test(b.calls[0].confirm));
  t('★見る点の表を確かめて描き直しても、注意の表で選んでいた役割を戻す', b.dom.restored.includes('al-by=薬剤師') && b.dom.restored.includes('mw-by=管理薬剤師'), b.dom.restored);
  t('残せたら確かめた日の行に替え、メニューの札（注意の表の tbl）には書かない', /確かめた日 2026-12-15・確かめた人 管理薬剤師/.test(b.dom.html) && !b.calls.some((c) => c.menu) && /残しました/.test(b.dom.msg['mw-msg'] || ''));
  b = box({ st: 'ok', can: true, by: '薬剤師', put: { ok: false, error: 'denied' } });
  b.env.dlgOpen = 'tbl'; b.env.mwPut_(); await tick(); await tick();
  t('denied の時は押せる人を書く', /薬の見直し」を許された方だけです/.test(b.dom.msg['mw-msg'] || ''));

  say('■ 置き方');
  t('開いた時に確かめた記録を読み、見る点を付ける処理を1回走らせる', /loadAlertReview_\(\); loadMwReview_\(\); mwSweep_\(\);/.test(H) && /SUMedWatchSweep\.run\(rpc_,function\(\)\{ return view==='app'&&!isField\(\); \}\)/.test(fnSrc('mwSweep_')));
  t('確かめた記録の口は今の版で読む・口が無い時は none', /rpc_\('med_watch_review_get',\{p_version:W\.VERSION\}\)/.test(fnSrc('loadMwReview_')) && /if\(noDb_\(e\)\)\{ mwRevSt='none';/.test(fnSrc('loadMwReview_')));
  t('部品の読み込み（med-watch-calc.js・su-medwatch-sweep.js）', /<script src="med-watch-calc\.js\?v=[^"]+"><\/script>\n<script src="su-medwatch-sweep\.js\?v=[^"]+"><\/script>/.test(H));
  t('押すボタンは data-act で受ける', /if\(a==='mw-put'\) return mwPut_\(\);/.test(H));

  say('\n合格 ' + pass + ' / 不合格 ' + fail);
  process.exit(fail ? 1 : 0);
})().catch((e) => { say('例外: ' + (e && e.stack)); process.exit(1); });
