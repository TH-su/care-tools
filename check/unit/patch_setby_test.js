/* 貼り薬カレンダー（patch-calendar.html）の「設定した職員と時刻」の試験（2026-10-11 新設・監査10月版 第2版 貼り薬カレンダー 第1手）
   実行: node check/unit/patch_setby_test.js
   対象を差し替える: PATCH_HTML=/tmp/変異版.html node check/unit/patch_setby_test.js（変異試験用）

   守ること:
     ①保存した時に、入居者ごとの設定（apc2_res）にも手入力の設定（apc2_setby）にも by・at を残す
     ②by はログインのアカウントからだけ取る。ログインを確かめられない端末では設定を保存しない・欄を止める（2026-12-08 本人指示）。入居者の氏名は入れない
     ③紙の見出しの行に出すのは日時だけ（職員名は出さない）。記録がそろい、設定が確定している時だけ（無い時は hidden＝今の紙のまま）
     ④保存された by・at の形が違えば出さない・名前は textContent で出す（タグとして解釈させない）
     ⑤入居者を選び直した時・起動時に、その設定の by・at を読み直す（別の方の記録を持ち越さない）
   ★このファイルは公開リポジトリの check/unit にある。氏名は使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');
const SRC = fs.readFileSync(process.env.PATCH_HTML || path.join(ROOT, 'patch-calendar.html'), 'utf8');

let pass = 0, fail = 0;
function t(name, ok, info) {
  if (ok) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); }
}
function scanBlock(src, from) {
  let depth = 0, seen = false, q = null;
  for (let i = from; i < src.length; i++) {
    const c = src[i], n = src[i + 1], p = src[i - 1];
    if (q) { if (c === q && p !== '\\') q = null; continue; }
    if (c === '/' && n === '/') { const e = src.indexOf('\n', i); if (e < 0) return -1; i = e; continue; }
    if (c === '/' && n === '*') { const e = src.indexOf('*/', i + 2); if (e < 0) return -1; i = e + 1; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '{') { depth++; seen = true; }
    else if (c === '}') { depth--; if (seen && depth === 0) return i; }
  }
  return -1;
}
function grabFn(name) {
  const start = SRC.indexOf('\nfunction ' + name + '(');
  if (start < 0) throw new Error('関数が見つかりません: ' + name);
  return SRC.slice(start, scanBlock(SRC, start) + 1);
}
function body(name) { return grabFn(name); }

console.log('\n— 名前と時刻の決め方（関数を実際に動かす）—');
function sandbox(store) {
  const sb = {
    localStorage: { getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null), length: Object.keys(store).length, key: i => Object.keys(store)[i] },
    PC_SESSION_RE: /^sb-[a-z0-9]+-auth-token$/, pcWhoAcct: '', pcWhoSt: 'checking', Date
  };
  vm.createContext(sb);
  vm.runInContext(['pcWho', 'pcCanMark', 'pcLoginMsg', 'pcWhoLabel', 'pcSetByOf', 'pcFmtAt', 'pcHasLogin'].map(grabFn).join('\n'), sb);
  return sb;
}
{
  const a = sandbox({});
  t('ログインなし → 記録者は空（端末の用途を名前の代わりにしない）', a.pcWho() === '' && a.pcCanMark() === false);
  const b = sandbox({ su_device_role: 'field' });
  t('ログインなし・現場の端末 → 記録者は空・設定できない', b.pcWho() === '' && b.pcCanMark() === false);
  t('ログインを確かめている途中は「確かめています」を出す', /確かめています/.test(b.pcLoginMsg()));
  vm.runInContext('pcWhoSt = "none"', b);
  t('ログインしていない時は「ログインしてから入れてください」を出す', /ログインしてから入れてください/.test(b.pcLoginMsg()));
  vm.runInContext('pcWhoAcct = "職員甲（staff01）"; pcWhoSt = "ok"', b);
  t('ログイン中はアカウントの名前を記録者にし、設定できる', b.pcWho() === '職員甲（staff01）' && b.pcCanMark() === true && b.pcLoginMsg() === '');
  t('端末の用途の名前（現場の端末／事務所PC）を記録者にする道が無い', !/function pcDeviceLabel/.test(SRC) && !/pcWhoAcct \|\|/.test(body('pcWho')));
  t('ログインの表示名とアカウント', a.pcWhoLabel({ status: 'ok', email: 'staff01@example.com', label: '職員甲' }) === '職員甲（staff01）');
  t('表示名が無ければアカウントだけ', a.pcWhoLabel({ status: 'ok', email: 'staff01@example.com', label: '' }) === 'staff01');
  t('ログインできていない状態は名前にしない', a.pcWhoLabel({ status: 'none', email: 'staff01@example.com' }) === '');
  t('ログインの控え（sb-…-auth-token）があれば「ログインあり」', sandbox({ 'sb-abc-auth-token': '{}' }).pcHasLogin() === true && a.pcHasLogin() === false);
  t('保存された記録: 形が正しければ返す', JSON.stringify(a.pcSetByOf({ by: ' 職員甲 ', at: '2026-10-05T09:00:00+09:00' })) === JSON.stringify({ by: '職員甲', at: '2026-10-05T09:00:00+09:00' }));
  t('保存された記録: 時刻が壊れていれば出さない', a.pcSetByOf({ by: '職員甲', at: 'x' }).by === '');
  t('保存された記録: 名前が無ければ出さない', a.pcSetByOf({ by: '', at: '2026-10-05T09:00:00Z' }).by === '' && a.pcSetByOf(null).by === '');
  t('名前は60文字までに切る', a.pcSetByOf({ by: 'あ'.repeat(80), at: '2026-10-05T09:00:00Z' }).by.length === 60);
  t('時刻の書き方 YYYY/M/D HH:MM', /^\d{4}\/\d{1,2}\/\d{1,2} \d{2}:\d{2}$/.test(a.pcFmtAt('2026-10-05T09:00:00+09:00')));
}

console.log('\n— 保存・読み出し・表示のつなぎ —');
{
  const save = body('saveSettings');
  t('入居者ごとの設定に by・at を残す', /all\[state\.rid\] = \{ start: state\.start\.iso, no: state\.no, prev: state\.prev, by: by, at: at \}/.test(save));
  t('手入力の設定も apc2_setby に by・at を残す', /localStorage\.setItem\(LS_SETBY, JSON\.stringify\(\{ by: by2, at: at2 \}\)\)/.test(save));
  t('by は pcWho()（入居者の氏名ではない）', (save.match(/pcWho\(\)/g) || []).length === 2 && save.indexOf('el.nm') < 0);
  t('保存できた時だけ記録を付ける（入居者ごと）', /setItem\(LS_BYRES[^;]*;\s*state\.setBy = by; state\.setAt = at;/.test(save));
  t('保存に失敗したら前の人の記録を消す（入居者ごと・読めない保存も）',
    /catch \(e\) \{ state\.canSave = false; state\.setBy = ''; state\.setAt = ''; \}/.test(save)
    && /if \(all === null\) \{ state\.canSave = false; state\.storeBad = true; state\.setBy = ''; state\.setAt = ''; return; \}/.test(save));
  const iRm = save.indexOf('localStorage.removeItem(LS_SETBY)'), iStart = save.indexOf('localStorage.setItem(LS_START');
  t('手入力は値を書く前に前の記録を消し、表示中の記録も空にしてから書く',
    iRm > 0 && iRm < iStart && /removeItem\(LS_SETBY\)[^\n]*\n\s*state\.setBy = ''; state\.setAt = '';/.test(save)
    && /state\.setBy = by2; state\.setAt = at2;\s*\} catch/.test(save));
  t('入居者ごとの読み出しで by・at を返す', /by: sb\.by, at: sb\.at/.test(body('resSetting')));
  t('手入力の読み出しで by・at を返す', /by: sb\.by, at: sb\.at/.test(body('legacySetting')));
  t('入居者を選び直したら、その方の記録に入れ替える（無ければ空）', /state\.setBy = set \? set\.by : ''; state\.setAt = set \? set\.at : '';/.test(body('selectResident')));
  t('起動時（手入力）は確定している時だけ記録を読む', /if \(state\.confirmed\) \{ try \{ sb0 = pcSetByOf/.test(body('loadState')));
  const hdr = body('renderHeaderInfo');
  t('紙には、確定済み・記録がそろう時だけ出す', /var byTx = \(state\.confirmed && state\.setBy && state\.setAt\)/.test(hdr));
  t('紙には日時だけを出す（職員名は出さない・本人指示）', /\('設定：' \+ pcFmtAt\(state\.setAt\)\)/.test(hdr) && !/'設定：' \+ state\.setBy/.test(hdr));
  t('名前は textContent で出す', /el\.pby\.textContent = byTx;/.test(hdr) && !/pby\.innerHTML/.test(SRC));
  t('無い時は hidden（紙の見出しの行は今のまま）', /el\.pby\.hidden = !byTx;/.test(hdr));
  t('紙の欄は既定で hidden', /<span class="by" id="p-by" hidden><\/span>/.test(SRC));
  t('起動時に職員名を取り直し、ログインの切り替えにも追従', /pcResolveWho\(\);\n(\/\*[^\n]*\*\/\n)?window\.addEventListener\('storage'[^\n]*pcResolveWho\(\)/.test(SRC) && /visibilitychange[^\n]*pcResolveWho\(\)/.test(SRC));
  t('遅れて返った古い結果は捨てる（世代番号）', /if \(gen !== pcWhoGen\) return;/.test(body('pcResolveWho')));
  const rw = body('pcResolveWho');
  t('ログインの控えが無い時は記録者を空にして止める', /if \(!pcHasLogin\(\)\) \{ pcWhoAcct = ''; pcWhoSt = 'none'; pcWhoShow\(\); return; \}/.test(rw));
  t('確かめられない時に前に取れていなければ止めたまま（unknown）', /if \(!pcWhoAcct\) pcWhoSt = 'unknown'/.test(rw));
}

console.log('\n— ログインしていない端末では設定（貼る印）を付けられない —');
{
  const save = body('saveSettings');
  t('保存の入口で、ログインの名前が無ければ書かずに保存済みの値へ戻す',
    /^\s*\/\*[^*]*\*\/\s*if \(!pcCanMark\(\)\) \{ if \(state\.rid\) selectResident\(state\.rid\); else loadState\(\); return; \}/m.test(save.slice(save.indexOf('{') + 1))
    && save.indexOf('pcCanMark()') < save.indexOf('pcKindSave()') && save.indexOf('pcCanMark()') < save.indexOf('setItem'));
  t('種類を替える時も止め、欄の値を今の種類へ戻す', /if \(!pcCanMark\(\)\) \{ var ks0 = document\.getElementById\('pcKind'\); if \(ks0\) ks0\.value = String\(pcKindCur\); render\(\); return; \}/.test(body('pcKindPick')));
  t('ログインの控えが変わったら前の人の名前を持ち越さず確かめ直す', /PC_SESSION_RE\.test\(e\.key\)\) \{ pcWhoAcct = ''; pcResolveWho\(\); \}/.test(SRC));
  t('回線が戻ったら、確かめられていない端末は確かめ直す', /addEventListener\('online', function \(\) \{ if \(!pcWhoAcct\) pcResolveWho\(\); \}\)/.test(SRC));
  t('確かめが8秒返らなければ「確かめられない」にする', /setTimeout\(function \(\) \{ if \(gen === pcWhoGen && !pcWhoAcct && pcWhoSt === 'checking'\) \{ pcWhoSt = 'unknown'; pcWhoShow\(\); \} \}, 8000\);/.test(body('pcResolveWho')));
  t('手入力の設定を移す時も止める', /if \(!pcCanMark\(\) \|\| !state\.rid/.test(SRC));
  t('設定の読み込み（ファイル）も止める', /if \(!pcCanMark\(\)\) \{ ioShow\('ログインしていないため/.test(body('ioApply')));
  const hdr = body('renderHeaderInfo');
  t('開始日・場所・前日・移す・種類・読み込みの欄を止める',
    /var lk = !pcCanMark\(\);/.test(hdr) && /el\.st\.disabled = lk; el\.no\.disabled = lk; el\.pv\.disabled = lk; el\.adoptbtn\.disabled = lk;/.test(hdr)
    && /ksel\.disabled = lk/.test(hdr) && /iob\.disabled = lk/.test(hdr));
  t('帯でログインが要ることを知らせる', /msg = pcLoginMsg\(\) \+ msg;/.test(SRC));
  /* 実際に動かす: ログインしていない時に saveSettings を呼んでも端末に書かない */
  const store = {};
  let reloaded = 0;
  const sb = { pcWhoAcct: '', localStorage: { setItem: (k, v) => { store[k] = v; }, removeItem: k => { delete store[k]; }, getItem: k => store[k] || null },
    state: { rid: '', start: { iso: '2026-12-01' }, no: 2, prev: 1, confirmed: false, canSave: true },
    LS_START: 'apc2_start', LS_NO: 'apc2_no', LS_PREV: 'apc2_prev', LS_SETBY: 'apc2_setby', LS_BYRES: 'apc2_res',
    loadState: () => { reloaded++; }, selectResident: () => { reloaded++; }, pcKindSave: () => false, readByRes: () => ({}), pcPush: () => {}, Date, JSON };
  vm.createContext(sb);
  vm.runInContext(grabFn('pcWho') + grabFn('pcCanMark') + save, sb);
  vm.runInContext('saveSettings()', sb);
  t('ログインなし: 手入力の設定を書かず、保存済みの値へ戻す', Object.keys(store).length === 0 && reloaded === 1);
  vm.runInContext('state.rid = "X1"; saveSettings()', sb);
  t('ログインなし: 入居者ごとの設定も書かない', Object.keys(store).length === 0 && reloaded === 2);
  vm.runInContext('pcWhoAcct = "職員甲（staff01）"; state.rid = ""; saveSettings()', sb);
  const sbBy = JSON.parse(store.apc2_setby || 'null');
  t('ログインあり: 書いて、記録者はアカウントの名前', store.apc2_start === '2026-12-01' && sbBy && sbBy.by === '職員甲（staff01）');
}

console.log('\n────────── 合計: ' + pass + ' 件成功 / ' + fail + ' 件失敗 ──────────');
process.exit(fail ? 1 : 0);
