/* 職員マスタ（staff-master.js）の「遅れて届いた応答」と「書けたか分からない削除」の試験（2026-12-03）
   実行: node check/unit/staff_late_reply_test.js
   対象を差し替える: STAFF_JS=/tmp/変異版.js node check/unit/staff_late_reply_test.js
   守ること:
     1 雇用保険番号の「表示」の応答の前に別の職員・新規を開いたら、届いた番号を今の画面に入れない（失敗の知らせも出さない）
     2 一括保存の送信中に直したセルは、応答で「保存済み」にしない（送った項目だけを行に写し、
       今も送った値と同じ項目だけを未保存から外す。送信中に元へ戻した項目は戻した値のまま未保存に残す）
     2' 一括保存の送信中は「取消」「一括編集を終了」で未保存の変更を捨てさせない（押せない・押しても何もしない）。
       捨てた後に応答が来ると保存前の値が未保存として作り直され、次の一括保存で保存済みの値を古い値で上書きするため
     3 書類の削除で応答を受け取れなかった（書けたか分からない）時は「削除できませんでした」と言わない
   画面の実関数を名前で切り出し、通信と画面の部品は架空のものに差し替えて呼ぶ。氏名・実データは使わない。 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const SRC = fs.readFileSync(process.env.STAFF_JS || path.join(__dirname, '..', '..', 'staff-master.js'), 'utf8');
let pass = 0, fail = 0;
function t(name, ok, info) { if (ok) { pass++; console.log('  ✓ ' + name); } else { fail++; console.log('  ✗ ' + name + (info !== undefined ? '  → ' + JSON.stringify(info) : '')); } }
function grab(name) {
  let i = SRC.indexOf('\nfunction ' + name + '(');
  if (i < 0) i = SRC.indexOf('\nasync function ' + name + '(');
  if (i < 0) throw new Error('関数が見つかりません: ' + name);
  let d = 0, seen = false;
  for (let k = SRC.indexOf('{', i); k < SRC.length; k++) {
    if (SRC[k] === '{') { d++; seen = true; } else if (SRC[k] === '}') { d--; if (seen && d === 0) return SRC.slice(i, k + 1); }
  }
  throw new Error('終わりが見つかりません: ' + name);
}
/* 外から解決できる約束（応答の届く順を試験が決める） */
function deferred() { let res, rej; const p = new Promise((a, b) => { res = a; rej = b; }); return { p, res, rej }; }
const flush = () => new Promise((r) => setImmediate(r));
function el(v) { return { value: v || '', hidden: false, disabled: false, readOnly: true, placeholder: '', removeAttribute() {}, focus() {}, querySelector() { return null; } }; }

const hasFn = (n) => SRC.indexOf('\nfunction ' + n + '(') >= 0 || SRC.indexOf('\nasync function ' + n + '(') >= 0;
function makeSb(extra) {
  const els = { f_empIns: el(''), insShow: el(''), insHide: el(''), listBody: el(''), listState: el(''), bulkSaveBtn: el(''), bulkCount: el('') };
  const sb = {
    ST: { detail: null, byId: {}, dirty: {}, conflicts: {}, busy: false, ver: 0 },
    MAX_ROWS_PER_SAVE: 200,
    calls: [], states: [], fieldErrs: [], toasts: [],
    $: (id) => els[id] || (els[id] = el('')),
    txt: (v) => (v === undefined || v === null ? '' : String(v)),
    toast: (m) => sb.toasts.push(m),
    showDetailPending() {},
    showFieldError: (f, e, m) => sb.fieldErrs.push(m),
    errText: () => '応答がありません', errHint: () => '', errDetail: () => '',
    updateDirtyUi() {}, updateBulkBar() {}, applyFilter() {}, markRowState() {}, statusInfo: () => ({ mark: '', text: '' }),
    clearNode() {}, h: () => ({}), renderList() {}, cssEsc: (s) => s, buildRow: () => ({}), normRow: (r) => r, showConflictRow() {},
    rowErrors: () => ({}), loadCfg: () => ({ by: '' }), loadList() {},
    setState: (id, kind, title, body) => sb.states.push({ id, kind, title, body }),
    setFilesBusy() {}, renderFiles() {}, updateFilesBtn() {}, applyFilesRev() {}, toArr: (v) => (Array.isArray(v) ? v : []),
    SC: () => null, toRatioObj: (v) => v, cmtNormList: (v) => v, capsHas: () => false,
    window: { SUDialog: { confirm: () => Promise.resolve(true) } },
    apiPost: (action, body) => { const d = deferred(); sb.calls.push({ action, body, d }); return d.p; },
    els
  };
  vm.createContext(sb);
  vm.runInContext(['sameVal', 'revealIns', 'setDirty', 'cleanFields', 'bulkSave', 'handleSaveResult', 'mergedRow',
    'isPartial', 'partialList', 'isUnconfirmed', 'isNoAnswer', 'mayHaveWritten', 'unsureWhy', 'removeFileEntry', 'withSitesJson', 'xSitesOf'].concat(extra || []).map(grab).join('\n'), sb);
  return sb;
}

(async () => {
  console.log('\n— 1 雇用保険番号の「表示」の遅れた応答 —');
  {
    const sb = makeSb();
    sb.ST.detail = { id: 'S001' };
    sb.revealIns();
    sb.ST.detail = { id: '', insShown: false };            /* 応答の前に新規を開いた */
    sb.calls[0].d.res({ empInsNo: '1234-567890-1' });
    await flush(); await flush();
    t('1a 新規の画面に前の方の番号を入れない', sb.els.f_empIns.value === '' && sb.ST.detail.insShown === false && sb.ST.detail.insBase === undefined,
      [sb.els.f_empIns.value, sb.ST.detail]);
    t('1b 「表示」のボタンは押せるまま戻す', sb.els.insShow.disabled === false);
  }
  {
    const sb = makeSb();
    sb.ST.detail = { id: 'S001' };
    sb.revealIns();
    sb.ST.detail = { id: 'S002' };                          /* 別の職員を開いた */
    const before = sb.fieldErrs.length;
    sb.calls[0].d.rej(new Error('x'));
    await flush(); await flush();
    t('1c 失敗の応答も、別の職員の画面には知らせを出さない', sb.fieldErrs.length === before, sb.fieldErrs);
  }
  {
    const sb = makeSb();
    sb.ST.detail = { id: 'S001' };
    sb.revealIns();
    sb.calls[0].d.res({ empInsNo: '1234-567890-1' });
    await flush(); await flush();
    t('1d 同じ方のままなら今までどおり番号を出す', sb.els.f_empIns.value === '1234-567890-1' && sb.ST.detail.insShown === true);
  }

  console.log('\n— 2 一括保存の送信中に直したセル —');
  async function bulkScene(during) {
    const sb = makeSb();
    sb.ST.byId.S1 = { id: 'S1', rev: 1, phone: '', note: '' };
    sb.ST.dirty.S1 = { phone: '111' };
    const p = sb.bulkSave();
    await flush(); await flush();
    during(sb);
    sb.calls[0].d.res({ ver: 2, applied: [{ id: 'S1', rev: 2 }] });
    await p; await flush(); await flush();
    return sb;
  }
  {
    const sb = await bulkScene((s) => { s.setDirty('S1', 'phone', '222'); s.setDirty('S1', 'note', 'メモ'); });
    t('2a 送った値は行に写る', sb.ST.byId.S1.phone === '111' && sb.ST.byId.S1.rev === 2, sb.ST.byId.S1);
    t('2b 送信中に直した値は未保存のまま残る', sb.ST.dirty.S1 && sb.ST.dirty.S1.phone === '222', sb.ST.dirty);
    t('2c 送信中に直した別の項目も未保存のまま残り、行には写らない', sb.ST.dirty.S1 && sb.ST.dirty.S1.note === 'メモ' && sb.ST.byId.S1.note === '', [sb.ST.dirty, sb.ST.byId.S1]);
  }
  {
    const sb = await bulkScene((s) => { s.setDirty('S1', 'phone', ''); });
    t('2d 送信中に元の値へ戻した項目は、戻した値のまま未保存に残る', sb.ST.dirty.S1 && sb.ST.dirty.S1.phone === '' && sb.ST.byId.S1.phone === '111', [sb.ST.dirty, sb.ST.byId.S1]);
  }
  {
    const sb = await bulkScene(() => {});
    t('2e 送信中に触らなければ未保存から外れる', !sb.ST.dirty.S1 && sb.ST.byId.S1.phone === '111', sb.ST.dirty);
  }

  console.log("\n— 2' 一括保存の送信中の「取消」「一括編集を終了」 —");
  {
    const extra = ['dirtyCount', 'updateBulkBar', 'setBulk'].concat(hasFn('bulkDiscard') ? ['bulkDiscard'] : []);
    const sb = makeSb(extra);
    sb.ST.bulk = true;
    sb.ST.byId.S1 = { id: 'S1', rev: 1, phone: '', note: '' };
    sb.ST.dirty.S1 = { phone: '111' };
    const p = sb.bulkSave();
    await flush(); await flush();
    t("2'a 送信中は「取消」と「一括編集を終了」を押せない", sb.els.bulkCancel && sb.els.bulkCancel.disabled === true && sb.els.bulkBtn && sb.els.bulkBtn.disabled === true,
      [sb.els.bulkCancel && sb.els.bulkCancel.disabled, sb.els.bulkBtn && sb.els.bulkBtn.disabled]);
    await sb.setBulk(false);
    if (typeof sb.bulkDiscard === 'function') await sb.bulkDiscard();
    await flush();
    t("2'b 送信中に押しても一括編集は終わらず、未保存の変更も捨てない", sb.ST.bulk === true && sb.ST.dirty.S1 && sb.ST.dirty.S1.phone === '111', [sb.ST.bulk, sb.ST.dirty]);
    t("2'c 「取消」は送信中に何もしない部品（bulkDiscard）になっている", typeof sb.bulkDiscard === 'function');
    sb.calls[0].d.res({ ver: 2, applied: [{ id: 'S1', rev: 2 }] });
    await p; await flush(); await flush();
    t("2'd 応答の後は保存済みになり、古い値を未保存として作り直さない", !sb.ST.dirty.S1 && sb.ST.byId.S1.phone === '111', sb.ST.dirty);
    t("2'e 応答の後は「取消」「一括編集を終了」を押せる", sb.els.bulkCancel.disabled === false && sb.els.bulkBtn.disabled === false);
    sb.ST.dirty.S1 = { note: 'メモ' };
    if (typeof sb.bulkDiscard === 'function') await sb.bulkDiscard();
    t("2'f 送信中でなければ「取消」で今までどおり捨てる", !sb.ST.dirty.S1, sb.ST.dirty);
  }

  console.log('\n— 6 書類の削除で応答を受け取れなかった時 —');
  {
    const sb = makeSb();
    sb.ST.detail = { id: 'S1' };
    sb.ST.byId.S1 = { id: 'S1', filesJson: [] };
    const p = sb.removeFileEntry('F1', { title: '見本の書類' });
    await flush(); await flush();
    const e = new Error('timeout'); e.noAnswer = true;
    sb.calls[0].d.rej(e);
    await p; await flush(); await flush();
    const last = sb.states[sb.states.length - 1];
    t('6a 「削除できませんでした」と言わず、確かめられなかったと出す', last && last.kind === 'warn' && /削除できたか確かめられませんでした/.test(last.title) && /一覧を読み込み直してください/.test(last.title + last.body), last);
  }
  {
    const sb = makeSb();
    sb.ST.detail = { id: 'S1' };
    const p = sb.removeFileEntry('F1', { title: '見本の書類' });
    await flush(); await flush();
    sb.calls[0].d.rej(new Error('断られた'));
    await p; await flush(); await flush();
    const last = sb.states[sb.states.length - 1];
    t('6b サーバーが断った時は今までどおり「削除できませんでした」', last && last.kind === 'err' && /削除できませんでした/.test(last.title), last);
  }

  console.log(`\n${pass} 件合格／${fail} 件不合格`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.log('  ✗ 試験が止まりました: ' + (e && e.stack || e)); process.exit(1); });
