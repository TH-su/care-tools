/* 体重管理の「取消の印」と「ログインしていない端末は見るだけ」（2026-12-17 本人指示・共通 DB 統合 0228）の試験。
   HTML と su-weight-live.js から対象の関数だけを切り出して vm で動かす（写経しない＝実物を試す）。架空のデータだけを使う。

   守りたいこと:
   1. 記録の取消は理由を必ず聞く（空・キャンセルなら何もしない・200字まで）。送る delRecord には理由を添える。行を消すのはサーバーの印だけ
   2. 理由は新しい保存先へだけ送る（Google へ送る形 apiPostGas_ の本文は変えない）
   3. ログインしていない端末は見るだけ: 帯と同じ判定で止める。人が押す書き込みの入口は全部 wrLoginDeny を通る
      （接続先の設定・この端末の中だけの全データ削除は止めない）
   4. 記録した人はログインのアカウント: 確かめが終わる前でも、この端末のログインの控えのメールを使う（「未確認」にしない）
   5. 取り消された記録の保存をサーバーが断った時（canceled）は、送り直しに積まない
   6. 取り消した記録の一覧・戻す・完全に消すは、データベースの口（管理者だけ）を呼ぶだけ。断られたら職員向けの文を返す
   対象は環境変数 WEIGHT_HTML で差し替えられる（worktree で検証するため）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const HTML = process.env.WEIGHT_HTML || path.join(__dirname, '..', '..', 'weight-record.html');
const LIVE = path.join(path.dirname(HTML), 'su-weight-live.js');
const src = fs.readFileSync(HTML, 'utf8');
const live = fs.readFileSync(LIVE, 'utf8');

let pass = 0, fail = 0;
function t(label, ok, detail) {
  if (ok) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.log('  ✗ ' + label + (detail === undefined ? '' : '  → ' + JSON.stringify(detail))); }
}
function cutFrom(text, head) {
  const at = text.indexOf(head);
  if (at < 0) throw new Error('見つからない: ' + head);
  let i = text.indexOf('{', at), depth = 0;
  for (; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}') { depth--; if (depth === 0) return text.slice(at, i + 1); }
  }
  throw new Error('終わりが見つからない: ' + head);
}
const cut = name => cutFrom(src, 'function ' + name + '(');

async function main() {
  /* ── 1. 取消の理由を聞く ── */
  {
    const answers = [];
    const ctx = { SUDialog: { prompt: async () => answers.shift() }, WR_CANCEL_REASON_MAX: 200 };
    vm.createContext(ctx);
    vm.runInContext('var _wrSaveQuietUntil = 0; var WR_SAVE_QUIET_MS = 700;\n' + cutFrom(src, 'async function wrAskCancelReason_('), ctx);
    const ask = (...a) => { answers.length = 0; answers.push(...a); return ctx.wrAskCancelReason_('見本 の記録を取り消します。'); };
    t('1a 理由を入れれば前後の空白を外して返す', await ask('  別の方の体重を入れた  ') === '別の方の体重を入れた');
    t('1b キャンセルは null（取り消さない）', await ask(null) === null);
    t('1b2 理由の窓を閉じた後は「記録を保存」を0.7秒受けない（キャンセルでも）', ctx._wrSaveQuietUntil > Date.now() + 500);
    t('1c 空なら聞き直し、次に入れた理由を返す', await ask('   ', '2回入れた') === '2回入れた');
    t('1d 3回とも空なら null（取り消さない）', await ask('', ' ', '') === null);
    t('1e 200字を超える理由は聞き直す', await ask('あ'.repeat(201), '短い理由') === '短い理由');
    t('1f 改行は空白1つにまとめる', await ask('打ち間違い\n\n同じ日') === '打ち間違い 同じ日');
  }
  {
    const del = cut('deleteRecordById');
    t('1g 取り消す時は理由を聞き、キャンセルなら何もしない', /wrAskCancelReason_\(/.test(del) && /if\(reason == null\) return;/.test(del));
    t('1h 送る delRecord に理由を添える', /apiPush\('delRecord', \{ id, reason \}\)/.test(del));
    t('1i 理由を入れている間のログアウト・同期・消えた記録を確かめ直す',
      (del.match(/wrLoginDeny\(\) \|\| wrSyncDeny\(\)/g) || []).length >= 2 && /const recNow = getRecordById\(id\);\s*if\(!recNow\) return;/.test(del));
    t('1j 画面の文は「取消」（削除と言わない）・「管理者が戻せます」は新しい保存先から読んでいる時だけ',
      /SUWeightLive\.readFromSupabase\(\)\) \? '記録を取り消しました（管理者が戻せます）' : '記録を取り消しました'/.test(del) && !/記録を削除しました/.test(del));
    t('1k ボタンの名前は「この記録を取り消す」「取消」', src.includes('id="inEditDelete">この記録を取り消す</button>')
      && src.includes('data-iex-del="${escapeHtml(r.id)}">取消</button>') && !src.includes('id="inEditDelete">この記録を削除</button>'));
    const others = (src.match(/apiPush\('delRecord', \{[^}]*\}\)/g) || []);
    t('1l 記録を取り消す送信は全部理由を添える（' + others.length + ' か所）', others.length >= 3 && others.every(x => /reason/.test(x)), others);
  }

  /* ── 2. 理由は新しい保存先へだけ ── */
  {
    const post = cut('apiPost');
    const gas = cut('apiPostGas_');
    t('2a 新しい保存先への送信に理由を入れる', /SUWeightLive\.post\(action, \{[^}]*reason: data\.reason \}/.test(post));
    t('2b Google へ送る本文には理由を入れない（形を変えない）', !/reason/.test(gas));
  }

  /* ── 3. 見るだけ ── */
  {
    const toasts = [];
    const store = {};
    const ctx = {
      localStorage: { getItem: k => (k in store ? store[k] : null), key: i => Object.keys(store)[i] || null, get length() { return Object.keys(store).length; } },
      document: { getElementById: () => ({ hidden: true }), body: { classList: { toggle: () => {} } } },
      toast: (m, k) => toasts.push([m, k]),
      wrResolveWho_: () => {},
      WR_SESSION_RE: /^sb-[a-z0-9]+-auth-token$/,
      wrWhoAcct_: ''
    };
    vm.createContext(ctx);
    vm.runInContext(['wrHasSession_', 'wrSessionEmail_', 'wrNoLoginBand_'].map(cut).join('\n')
      + '\nvar wrViewOnly_ = false;\n' + cut('wrLoginDeny'), ctx);
    t('3a ログインの控えが無い端末は止める（見るだけ）', ctx.wrLoginDeny() === true && /見るだけ/.test((toasts[0] || [])[0] || ''));
    store['sb-abcd-auth-token'] = JSON.stringify({ user: { email: 'Mihon.Taro@Example.com' } });
    t('3b 控えのある端末は通す', ctx.wrLoginDeny() === false);
    t('3c 控えのメールを小文字で読む', ctx.wrSessionEmail_() === 'mihon.taro@example.com');
    vm.runInContext('wrNoLoginBand_(true)', ctx);
    t('3d 確かめて「ログインしていない」と分かった（帯を出した）時は止める', ctx.wrLoginDeny() === true);
    vm.runInContext('wrNoLoginBand_(false)', ctx);
    t('3e 帯を消した（ログインした・確かめられなかった）時は通す', ctx.wrLoginDeny() === false);
    store['sb-abcd-auth-token'] = '{壊れた';
    t('3f 控えが読めない（記録した人をアカウントにできない）時は止める', ctx.wrSessionEmail_() === '' && ctx.wrLoginDeny() === true);
    vm.runInContext("wrWhoAcct_ = 'kakunin@example.com'", ctx);
    t('3g 確かめ済みのアカウントがあれば控えが読めなくても通す', ctx.wrLoginDeny() === false);
  }
  {
    /* 人が押す書き込みの入口は全部 wrLoginDeny を通る。入口＝現場の止め（wrFieldDeny）か同期の止め（wrSyncDeny）を呼ぶ所（関数の定義を除く）。
       止めないのは、接続先の設定2つ・この端末の中だけの全データ削除・書き出し2つ（読むだけ）・入居者の窓を開くだけ（保存は #mdSave が止める）・
       取り消した記録の窓（管理者の操作・データベースが確かめる）と、その窓の中の戻す・完全に消す */
    const ALLOW = ['#btnApiSave', '#btnApiClear', '#cfgClear', '#cfgExport', '#cfgCsv', 'function openResident(', '#cxOpen', "$('#cxMk')"];
    const bare = [];
    const re = /wr(Field|Sync)Deny\(\)/g;
    let m;
    while ((m = re.exec(src))) {
      const at = m.index;
      if (/function\s+$/.test(src.slice(at - 12, at))) continue;          // 定義
      const head = src.lastIndexOf('\n', at);
      const around = src.slice(Math.max(0, at - 260), at + 260);
      if (/wrLoginDeny\(\)/.test(around)) continue;
      const lineStart = src.lastIndexOf('addEventListener', at) > src.lastIndexOf('function ', at) ? src.lastIndexOf('$(', at) : src.lastIndexOf('function ', at);
      const ctxText = src.slice(Math.max(0, lineStart - 2000), at);
      const near = src.slice(Math.max(0, at - 400), at + 10);
      if (ALLOW.some(k => near.includes(k)) || /\$\('#cxMk'\)/.test(src.slice(Math.max(0, at - 1600), at))) continue;
      bare.push(src.slice(head + 1, src.indexOf('\n', at)).trim().slice(0, 90) + ' …' + (near.match(/#\w+|function \w+/g) || []).slice(-1));
      void ctxText;
    }
    t('3h 書き込みの入口は全部 wrLoginDeny を通る（通らないのは決めた読むだけ・接続先・全データ削除・管理者の窓だけ）', bare.length === 0, bare);
    for (const f of ['wrMergeResidents', 'wrMergeAfterSync', 'wrAdoptOrphans', 'wrClearOrphans', 'wrLinkSkippedMaster', 'wrCreateSkippedMaster']) {
      t('3m 整理の入口 ' + f + ' もログインしていなければ止める', /^async function \w+\([^)]*\)\{\n  if\(wrFieldDeny\(\)[^\n]*\n  if\(wrLoginDeny\(\)\) return false;/.test(cutFrom(src, 'async function ' + f + '(')));
    }
    const n = (src.match(/if\(wrLoginDeny\(\) \|\| wrSyncDeny\(\)\)/g) || []).length;
    t('3i 保存・直す・取消・一括・入居者・基準値・確認の印・取込・見本・復元の入口が止まる（' + n + ' か所）', n >= 18);
    for (const k of ["$('#inSave').addEventListener", 'async function bulkSave(', 'async function saveSingleBulkRow(', "$('#mdSave').addEventListener"]) {
      const at = src.indexOf(k);
      t('3j ' + k + ' の先頭で止める', at > 0 && /wrLoginDeny\(\)/.test(src.slice(at, at + 300)));
    }
    t('3k 帯の文は「見るだけ」と言う', /id="wrNoLogin"[^>]*>この端末はログインしていません。見るだけになっています/.test(src));
    {
      /* 窓を閉じた直後の押下が「記録を保存」へ抜けない（2026-12-17）。窓の部品は閉じてすぐ窓を外すので close の知らせは届かない＝窓ごとに直接守りを掛ける */
      const ask = src.slice(src.indexOf('async function wrAskCancelReason_('), src.indexOf('async function wrAskCancelReason_(') + 600);
      t('3n 「記録を保存」は保存の途中と窓が閉じた直後は受けない', /if\(_wrSaveBusy \|\| Date\.now\(\) < _wrSaveQuietUntil\) return;/.test(src) && /finally\{ _wrSaveBusy = false; \}/.test(src));
      t('3o 測り直しの確かめ・取消の理由の窓を閉じた後と保存の終わりに守りを掛ける', /await wrRecheckConfirm\(\[wrRecheckDesc\(info\)\]\); _wrSaveQuietUntil = Date\.now\(\) \+ WR_SAVE_QUIET_MS;/.test(src)
        && /await SUDialog\.prompt\(msg, ''\);\n\s*_wrSaveQuietUntil = Date\.now\(\) \+ WR_SAVE_QUIET_MS;/.test(ask)
        && /await alertChairChange_\(\[chairAsk\]\);\n\s*_wrSaveQuietUntil = Date\.now\(\) \+ WR_SAVE_QUIET_MS;/.test(src));
    }
    t('3l 見るだけの時は書き込みのボタンを淡色にする（画面だけ）', /body\.wr-view-only :is\(#inSave,#inEditDelete,\[data-iex-del\]/.test(src));
  }

  /* ── 4. 記録した人 ── */
  {
    const who = cutFrom(src, 'function wrWho_(');
    t('4a 記録した人は確かめたアカウント、無ければ控えのメール', /return wrWhoAcct_ \|\| wrSessionEmail_\(\) \|\| '未確認';/.test(who));
  }

  /* ── 5. 取り消された記録の保存は積み直さない ── */
  {
    const drain = cut('_writeDrain');
    t('5a 送る順番の中で canceled は未送信に積まない', /r && r\.code === 'canceled'[\s\S]{0,400}dropStalePending\(item\)/.test(drain)
      && !/r\.code === 'canceled'[\s\S]{0,300}enqueuePending/.test(drain.slice(drain.indexOf("r.code === 'canceled'"), drain.indexOf('}else{', drain.indexOf("r.code === 'canceled'")))));
    const flush = cut('flushPendingQueue');
    t('5b 未送信の送り直しでも canceled は残さない', /if\(r && r\.code === 'canceled'\) nCx\+\+; else if\(!\(r && r\.ok !== false\)\) remain\.push\(item\)/.test(flush));
    t('5e 送り直しで canceled があった時は「同期しました」と出さず、保存できなかったと知らせる',
      /if\(nCx\) toast\('⚠️ 取り消された記録の直し ' \+ nCx[\s\S]{0,120}\n\s*else if\(remain\.length === 0 && extra\.length === 0 && q\.length > 0\) toast\('✅ 未送信データを同期しました'\)/.test(flush));
    t('5g 送り直しの最中に同期で外した記録の直しも「保存できなかった」と数える（黙って捨てない）',
      /if\(fr\.skip\)\{[\s\S]{0,200}_wrCxIds\.has\(String\(_pqItemId\(item\)\)\)\) nCx\+\+;/.test(flush)
      && /cxIds\.forEach\(id => _wrCxIds\.add\(id\)\)/.test(src) && !/localStorage[^;\n]*_wrCxIds/.test(src));
    t('5f 手元の記録は、サーバーが返す取り消した番号の一覧で外れる（注記がコードと合う）', /canceled）で外れる/.test(drain));
  }

  /* ── 5・6. su-weight-live.js（データベースの答えを偽物にして動かす） ── */
  {
    const calls = [];
    let answer = null;
    const ls = { 'sb-abcd-auth-token': '{"user":{"email":"a@example.com"}}', su_backend_flags: JSON.stringify({ supabase: { weight: true } }) };
    const win = {
      SUAuth: { client: () => ({ rpc: (n, a) => { calls.push([n, a]); return Promise.resolve(typeof answer === 'function' ? answer(n, a) : answer); } }) },
      supabase: {},
      fetch: () => Promise.resolve({ ok: true, json: () => Promise.resolve({ supabase: { weight: true } }) })
    };
    const ctx = {
      window: win, setTimeout, clearTimeout, Promise, JSON,
      localStorage: { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: k => { delete ls[k]; }, key: i => Object.keys(ls)[i] || null, get length() { return Object.keys(ls).length; } },
      document: { scripts: [{ getAttribute: () => 'su-auth.js' }], hidden: false, addEventListener: () => {}, createElement: () => ({}), head: { appendChild: () => {} } },
      navigator: {},
      fetch: win.fetch
    };
    win.document = ctx.document;
    vm.createContext(ctx);
    vm.runInContext(live, ctx);
    const L = win.SUWeightLive;
    t('6a 部品に一覧・戻す・完全に消すの3つがある', L && typeof L.canceledList === 'function' && typeof L.restore === 'function' && typeof L.purge === 'function');

    answer = { data: { ok: true, rows: [{ id: 'w-1', data: { residentId: 'r1', weight: 40 }, deletedAt: '2026-12-17T01:00:00Z', deletedBy: 'x@example.com', reason: '見本' }, { id: 5, data: {} }, 'x'] } };
    let r = await L.canceledList();
    t('6b 一覧は weight_canceled_list を呼び、形の正しい行だけ返す', calls.pop()[0] === 'weight_canceled_list' && r.ok && r.rows.length === 1 && r.rows[0].reason === '見本', r);
    answer = { data: null, error: { code: '42501', message: 'not allowed' } };
    r = await L.canceledList();
    t('6c 管理者でない時は「管理者（2段階認証）…だけ」の文', !r.ok && r.error === '管理者（2段階認証）でログインしている時だけ使えます', r);
    answer = { data: { ok: false, error: 'shadow' } };
    r = await L.restore('w-1');
    t('6d 戻すは weight_restore を番号だけで呼ぶ・写しの期間は使えないと言う', JSON.stringify(calls.pop()) === '["weight_restore",{"p_id":"w-1"}]' && !r.ok && /切り替わっていない/.test(r.error), r);
    answer = { data: { ok: false, error: 'notcanceled' } };
    r = await L.purge('w-1');
    t('6e 完全に消すは weight_purge を呼ぶ・取り消していない記録は消さないと言う', calls.pop()[0] === 'weight_purge' && !r.ok && /取り消されていない/.test(r.error), r);
    answer = { data: null, error: { code: 'PGRST202', message: 'no function' } };
    r = await L.restore('w-1');
    t('6f 口がまだ無い時は「準備がまだ」の文（Google へは流さない）', !r.ok && /準備がまだ/.test(r.error), r);
    const before = calls.length;
    r = await L.purge('');
    t('6g 番号の無い・長すぎる番号はデータベースを呼ばない', calls.length === before && !r.ok && !(await L.restore('x'.repeat(81))).ok && calls.length === before);
    t('6h 職員向けの文に英語のコードを出さない', !/[A-Za-z]{3,}/.test([r.error].join('')));
    delete ls['sb-abcd-auth-token'];
    r = await L.canceledList();
    t('6i ログインしていない時は呼ばずに断る', calls.length === before && !r.ok && /ログインしていない/.test(r.error), r);
    ls['sb-abcd-auth-token'] = '{"user":{"email":"a@example.com"}}';

    /* 全件の読み込みは取り消した番号の一覧（canceled）を渡す（形の正しい番号だけ） */
    answer = (n) => n === 'weight_get_all' ? { data: { ok: true, ver: 2, residents: [], records: [], thresholds: null, canceled: ['w-1', 5, '', 'x'.repeat(81), 'w-2'] } } : { data: 'server' };
    r = await L.getAll(() => Promise.resolve({ ok: true }));
    t('6j 全件の読み込みは取り消した番号の一覧を、形の正しい番号だけ渡す', r && r.ok && JSON.stringify(r.canceled) === '["w-1","w-2"]', r);
    answer = (n) => n === 'weight_get_all' ? { data: { ok: true, ver: 2, residents: [], records: [], thresholds: null } } : { data: 'server' };
    r = await L.getAll(() => Promise.resolve({ ok: true }));
    t('6k 一覧の無い答え（0228 の前）では canceled の鍵を付けない（何も外さない）', r && r.ok && !('canceled' in r), r);
    answer = { data: { ok: false, error: 'notmirrored' } };
    r = await L.purge('w-1');
    t('6l 取消が Google へ写る前は「1時間ほど後に」と言う', !r.ok && /Google の控えに写っていない/.test(r.error), r);
    t('6m 管理者の口はスイッチが切の間は呼ばない', /return ensureFlags\(\)\.then\(function \(\) \{\s*if \(!switchOn\(\)\) return \{ data: \{ ok: false, error: 'shadow' \} \};/.test(live));

    /* 取消の保存の断り（canceled）: code を付けて返す・本番の健康に数えない */
    const fails = [];
    win.SUHealth = { fail: (k, i) => fails.push(i) };
    answer = (n) => n === 'weight_mirror_state' ? { data: 'server' } : { data: { ok: false, error: 'canceled' } };
    r = await L.post('saveRecord', { record: { id: 'w-1', weight: 41 } }, {}, () => Promise.resolve({ ok: true }));
    t('5c 取り消された記録の保存は code:canceled を付けて返し、本番の健康に数えない', !r.ok && r.code === 'canceled' && /取り消されている/.test(r.error) && fails.length === 0, { r, fails });
    answer = (n, a) => n === 'weight_mirror_state' ? { data: 'server' } : { data: { ok: true, ver: 2 } };
    r = await L.post('delRecord', { id: 'w-1', reason: '見本の理由' }, { id: 'w-1', reason: '見本の理由' }, () => Promise.resolve({ ok: true }));
    const sent = calls.filter(c => c[0] === 'weight_write').pop();
    t('5d 取消はデータベースへ理由つきで送る', r.ok && sent && sent[1].p_action === 'delRecord' && sent[1].p_payload.reason === '見本の理由', sent);
  }

  /* ── 8. 同期の時に、取り消した番号の記録を手元から外す（ほかの端末で取り消した記録が残り続けない） ── */
  {
    const sync = src.slice(src.indexOf('function syncFromAPI('));   // 中の文字列に括弧があるので、括弧で切らずに印で切る
    const a8 = sync.indexOf('    /* 取り消された記録（2026-12-17'), b8 = sync.indexOf('    const pendIds = pendingWriteIds();');
    const snip = a8 > 0 && b8 > a8 ? sync.slice(a8, b8) : '';
    const run = (records, pq, canceled, flushing, editing) => {
      const toasts = []; let saved = null, cleared = 0;
      const c = { DB: { records: records.slice() }, json: canceled === undefined ? {} : { canceled }, _pqFlushing: !!flushing, editingRecordId: editing == null ? null : editing,
        clearInputForm: () => { cleared++; }, loadPendingQueue: () => pq.slice(), savePendingQueue: q => { saved = q; }, toast: (m, k) => toasts.push([m, k]),
        _pqItemId: it => (it && it.data && it.data.record ? it.data.record.id : null), Set, Array, String, _wrCxIds: new Set() };
      vm.createContext(c);
      vm.runInContext(snip, c);
      return { ids: c.DB.records.map(r => r.id), saved, toasts, cleared, editing: c.editingRecordId, cx: [...c._wrCxIds] };
    };
    const recs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const pq = [{ action: 'saveRecord', data: { record: { id: 'b' } } }, { action: 'saveRecord', data: { record: { id: 'c' } } }, { action: 'delRecord', data: { id: 'b' } }];
    let r = run(recs, pq, ['b', 9, ''], false, 'b');
    t('8a サーバーが返した取り消した番号の記録だけを手元から外す', snip && JSON.stringify(r.ids) === '["a","c"]', r);
    t('8b その記録の未送信の直しも外し（ほかは残す）、送っていない直しが保存されないと知らせる',
      r.saved && r.saved.length === 2 && r.saved.every(it => !(it.action === 'saveRecord' && it.data.record.id === 'b')) && r.toasts.length === 1 && r.toasts[0][1] === 'err', r);
    t('8c 直している最中の記録なら入力の欄を空にする', r.cleared === 1 && r.editing === null, r);
    r = run(recs, [], undefined);
    t('8d 一覧の無い答え（Google）では何も外さない', JSON.stringify(r.ids) === '["a","b","c"]' && r.saved === null && r.toasts.length === 0, r);
    r = run(recs, [], ['zz']);
    t('8e 手元に無い番号だけなら何も変えず、知らせない', JSON.stringify(r.ids) === '["a","b","c"]' && r.toasts.length === 0, r);
    r = run(recs, pq, ['c'], true);
    t('8f 送り直しの最中は未送信の控えを書き換えない（記録は外し、送り直しが数えるよう番号を覚える）', JSON.stringify(r.ids) === '["a","b"]' && r.saved === null && JSON.stringify(r.cx) === '["c"]', r);
  }

  /* ── 7. 取り消した記録の窓 ── */
  {
    t('7a 設定に「取り消した記録」の欄と窓がある', src.includes('id="cxOpen"') && src.includes('id="cxMk"') && src.includes('aria-labelledby="cxTitle"'));
    t('7b 窓の中の値は全部エスケープして入れる', /escapeHtml\(h\.name\)/.test(src) && /escapeHtml\(x\.deletedBy/.test(src) && /escapeHtml\(x\.reason/.test(src) && /data-cx-restore="\$\{escapeHtml\(x\.id\)\}"/.test(src));
    t('7c 完全に消す前に「もう戻せません」と確かめる', /完全に消すと、もう戻せません。よろしいですか？/.test(src));
    t('7d 現場の端末では開かない', /\$\('#cxOpen'\)\?\.addEventListener\('click', \(\)=>\{\s*if\(wrFieldDeny\(\)\) return;/.test(src));
    t('7e 窓は印刷しない', /@media print\{#cxMk\{display:none !important\}\}/.test(src));
    t('7f 一覧を端末に残さない（localStorage に書かない）', !/localStorage[^;]*cx/i.test(cutFrom(src, 'async function cxLoad_(')));
  }

  console.log(`\nweight_void_test: 合格 ${pass} / 不合格 ${fail}`);
  if (fail) process.exit(1);
}
main().catch(e => { console.error(e); process.exit(1); });
