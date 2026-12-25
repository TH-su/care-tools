/* 入居申込・調整の添付書類を新しい保存先だけで扱う道と、Google ドライブに残っている書類を移す道（su-doc-live.js・統合 0174・2026-12-07 本人指示）の試験。
   架空データのみ（案件 id・ファイル名・ドライブの id は見本）。
   守ること:
     N 新しい保存先だけ（liveOnly）: ログインしていない・使えないアカウント・切り替えた後でない・関数が無い時も Google へ送る関数を呼ばず、職員向けの断りを返す
     D ドライブの id（doc_drive_ids）: 台帳の id を受け取る・断り（管理者でない・口が無い・切り替えた後でない）を職員向けの文にする
     M 目録から残っている書類を選ぶ（leftOnDrive）: 台帳にある id・形の違う id と案件・重なりを外す・案件と置いた日の順・入力を書き換えない
     A 移す（adopt）: 置き場へ「事業者 id/adm/案件/ドライブの id/指紋の頭16字」に置き、ドライブの id のまま台帳へ足す。もう移してあった（dup）は成功の扱い。
       断られたらこの送信で置いた物を消す。前の試みで置いた物がある（409）時はそのまま台帳へ足す。時間切れは置いた物を消さない
   実行: node check/unit/su_doc_adopt_test.js */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const SRC = fs.readFileSync(path.join(__dirname, '..', '..', 'su-doc-live.js'), 'utf8');
let pass = 0, fail = 0;
function t(n, c, e) { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (e !== undefined ? '  → ' + JSON.stringify(e).slice(0, 500) : '')); } }
const TEN = '00000000-0000-4000-8000-000000000001';
const sha = s => crypto.createHash('sha256').update(Buffer.from(s)).digest('hex');
const b64 = s => Buffer.from(s).toString('base64');
const DID = 'drvMIHON0000000001';

function world(o = {}) {
  o = Object.assign({ flag: true, login: true, status: 'ok', adm: 'live', ids: ['drvMIHON0000000009'] }, o);
  const st = { gas: 0, rpcs: [], uploads: [], removes: [], adopt: null };
  const ls = {};
  if (o.login) ls['sb-abc-auth-token'] = '{}';
  const client = {
    rpc: async (fn, a) => {
      st.rpcs.push(fn);
      if (fn === 'doc_mode_get') {
        if (o.modeMissing) return { error: { code: 'PGRST202' } };
        return { data: { ok: true, tenant: TEN, stf: { mode: 'live' }, adm: { mode: o.adm } } };
      }
      if (fn === 'doc_drive_ids') {
        if (o.idsMissing) return { error: { code: 'PGRST202' } };
        if (o.idsDenied) return { error: { code: '42501' } };
        if (o.idsRefuse) return { data: { ok: false, error: o.idsRefuse } };
        return { data: { ok: true, ids: o.ids } };
      }
      if (fn === 'doc_list') return { data: { ok: true, files: {} } };
      if (fn === 'doc_adopt') {
        st.adopt = a;
        if (o.adoptHang) return new Promise(() => {});
        if (o.adoptMissing) return { error: { code: 'PGRST202' } };
        if (o.adoptRefuse) return { data: { ok: false, error: o.adoptRefuse } };
        return { data: { ok: true, file: Object.assign({}, a.p_meta, { fid: a.p_drive_id, key: 'k' }) } };
      }
      return { data: null };
    },
    storage: { from: (b) => ({
      upload: async (key, blob, opt) => {
        st.uploads.push({ b, key, type: opt.contentType, upsert: opt.upsert });
        if (o.uploadExists) return { error: { statusCode: '409', message: 'The resource already exists' } };
        if (o.uploadFail) return { error: { statusCode: '403' } };
        return { data: { path: key } };
      },
      remove: async (keys) => { st.removes.push(keys); return { data: [] }; },
      download: async () => ({ error: { statusCode: '400' } })
    }) }
  };
  const w = {
    setTimeout, clearTimeout, Promise, Object, Error, String, Number, JSON, Math, Array, Uint8Array, Blob, atob, btoa,
    crypto: crypto.webcrypto,
    localStorage: { get length() { return Object.keys(ls).length; }, key: i => Object.keys(ls)[i], getItem: k => (k in ls ? ls[k] : null), setItem: () => {}, removeItem: () => {} },
    fetch: async () => { if (o.fetchFail) throw new Error('offline'); return { ok: true, json: async () => ({ supabase: { docs: !!o.flag } }) }; },
    SUAuth: { STATUS: { OK: 'ok' }, check: async () => ({ status: o.status }), client: () => client }
  };
  w.window = w; vm.createContext(w); vm.runInContext(SRC, w);
  const gasCall = () => { st.gas++; return Promise.resolve({ ok: true, files: { 'case-1': [{ fid: 'drv_old' }] } }); };
  return { D: w.SUDocLive, st, gasCall };
}
const drv = (extra) => Object.assign({ fid: DID, name: '見本.pdf', kind: 'other', title: '見本の書類', mime: 'application/pdf', addedAt: '2026-10-01T01:00:00.000Z', by: '事務 甲', dataB64: b64('PDF-DUMMY') }, extra || {});
const LIVE = { liveOnly: true };

(async () => {
  console.log('N 新しい保存先だけ（liveOnly）');
  for (const [label, opt, re] of [['スイッチ docs が切', { flag: false }, /新しい保存先だけ/], ['ログインしていない', { status: 'signed_out' }, /ログイン/],
                                   ['印が写しの期間', { adm: 'shadow' }, /新しい保存先だけ/], ['0065 の前（関数が無い）', { modeMissing: true }, /新しい保存先だけ/]]) {
    for (const action of ['filesGet', 'uploadFile', 'removeFile', 'downloadFile']) {
      const w = world(opt);
      const r = await w.D.adm({ action, cid: 'case-1', fid: 'drv_x', name: '見本.pdf', mime: 'application/pdf', dataB64: b64('X') }, w.gasCall, LIVE);
      t('N ' + label + ' の ' + action + ' → Google へ送らず断る', w.st.gas === 0 && r && r.ok === false && re.test(String(r.error)) && !w.st.uploads.length, { r, gas: w.st.gas });
    }
  }
  {
    const w = world({ adm: 'shadow' });
    const r = await w.D.adm({ action: 'filesGet' }, w.gasCall);
    t('N liveOnly を付けない呼び出し（職員マスタと同じ道）は今までどおり Google へ', w.st.gas === 1 && r.ok === true);
    const w2 = world();
    const r2 = await w2.D.adm({ action: 'filesGet' }, w2.gasCall, LIVE);
    t('N 切り替えた後は新しい保存先の台帳から一覧を作る（Google へ送らない）', w2.st.gas === 0 && r2.ok === true && w2.st.rpcs.includes('doc_list'), r2);
    /* 反証レビュー 2026-12-07: スイッチを一度も読めない（通信が切れている）時は「新しい保存先だけ」ではなく「取り直して」と出す */
    const w3 = world({ fetchFail: true });
    const r3 = await w3.D.adm({ action: 'filesGet', cid: 'case-1' }, w3.gasCall, LIVE);
    t('N スイッチを読めない（通信が切れている）→ Google へ送らず「取り直して」の文', w3.st.gas === 0 && r3.ok === false && /取り直して/.test(String(r3.error)) && !/新しい保存先だけ/.test(String(r3.error)), r3);
    t('N 断りの文に技術用語を出さない', !/rpc|PGRST|Supabase|storage|bucket/i.test(String((await world({ adm: 'shadow' }).D.adm({ action: 'filesGet' }, () => 0, LIVE)).error)));
  }
  console.log('D ドライブの id（doc_drive_ids）');
  {
    const w = world({ ids: ['drvMIHON0000000009', 'drvMIHON0000000008'] });
    const r = await w.D.driveIds('adm');
    t('D 台帳の id を文字の並びで受け取る', r.ok === true && r.ids.length === 2 && r.ids[0] === 'drvMIHON0000000009', r);
    const r2 = await world({ idsDenied: true }).D.driveIds('adm');
    t('D 管理者でない（2段階認証なし）→ 管理者だけの文', r2.ok === false && /管理者だけ/.test(r2.error), r2);
    const r3 = await world({ idsMissing: true }).D.driveIds('adm');
    t('D 口がまだ無い（0174 の前）→「まだ使えません」', r3.ok === false && /まだ使えません/.test(r3.error), r3);
    const w4 = world({ adm: 'shadow' });
    const r4 = await w4.D.driveIds('adm');
    t('D 切り替えた後でない → 口を呼ばずに断る', r4.ok === false && !w4.st.rpcs.includes('doc_drive_ids'), r4);
    const r5 = await world({ status: 'signed_out' }).D.driveIds('adm');
    t('D ログインしていない → ログインを促す文', r5.ok === false && /ログイン/.test(r5.error), r5);
  }
  console.log('M 目録から残っている書類を選ぶ（leftOnDrive）');
  {
    const D = world().D;
    const files = {
      'case-2': [{ fid: 'drvMIHON0000000003', name: 'b.pdf', addedAt: '2026-10-03T00:00:00.000Z' }, { fid: 'drvMIHON0000000002', name: 'a.pdf', addedAt: '2026-10-02T00:00:00.000Z' }],
      'case-1': [{ fid: 'drvMIHON0000000009', name: '移した.pdf' }, { fid: 'drvMIHON0000000004', name: 'c.pdf', addedAt: '2026-10-04T00:00:00.000Z' }, { fid: 'short' }, null],
      '../bad': [{ fid: 'drvMIHON0000000005' }],
      'case-3': 'こわれた値'
    };
    files['case-3b'] = [{ fid: 'drvMIHON0000000004' }];
    const before = JSON.stringify(files);
    const out = D.leftOnDrive(files, ['drvMIHON0000000009']);
    const ids = out.map(x => x.cid + ':' + x.file.fid);
    t('M 台帳にある id・短すぎる id・形の違う案件・壊れた値を外し、同じ id は1件にする', JSON.stringify(ids) === JSON.stringify(['case-1:drvMIHON0000000004', 'case-2:drvMIHON0000000002', 'case-2:drvMIHON0000000003']), ids);
    t('M 返す形は画面の目録と同じ（fid・name・kind・title・size・mime・addedAt・by）', Object.keys(out[0].file).join(',') === 'fid,name,kind,title,size,mime,addedAt,by', out[0]);
    t('M 入力を書き換えない', JSON.stringify(files) === before);
    t('M 壊れた入力でも例外を出さず空', D.leftOnDrive(null, null).length === 0 && D.leftOnDrive([], 'x').length === 0);
  }
  console.log('A 移す（adopt）');
  {
    const w = world();
    const r = await w.D.adopt('case-1', drv());
    const u = w.st.uploads[0] || {};
    t('A 置き場の名前は「事業者 id/adm/案件/ドライブの id/指紋の頭16字」・上書きしない', u.b === 'doc-files' && u.key === TEN + '/adm/case-1/' + DID + '/' + sha('PDF-DUMMY').slice(0, 16) && u.upsert === false && u.type === 'application/pdf', u);
    const a = w.st.adopt || {};
    t('A 台帳へはドライブの id のまま・指紋・大きさ・置いた日と置いた人（目録の値）を渡す', a.p_kind === 'adm' && a.p_owner === 'case-1' && a.p_drive_id === DID && a.p_sha256 === sha('PDF-DUMMY')
      && a.p_meta.size === 9 && a.p_meta.addedAt === '2026-10-01T01:00:00.000Z' && a.p_meta.by === '事務 甲' && !('dataB64' in a.p_meta), a);
    t('A 成功 → 目録と同じ形（置き場の名前を返さない）・Google へは送らない', r.ok === true && r.file.fid === DID && !('key' in r.file) && w.st.gas === 0 && !w.st.removes.length, r);
    const w2 = world({ adoptRefuse: 'dup' });
    const r2 = await w2.D.adopt('case-1', drv());
    t('A もう移してあった（dup）→ 成功の扱い（already）で、この送信で置いた物は消す', r2.ok === true && r2.already === true && w2.st.removes.length === 1 && w2.st.removes[0][0] === w2.st.uploads[0].key, r2);
    const w3 = world({ adoptRefuse: 'toomany' });
    const r3 = await w3.D.adopt('case-1', drv());
    t('A 台帳が断った（上限）→ 置いた物を消し、職員向けの文', r3.ok === false && /上限/.test(r3.error) && w3.st.removes.length === 1, r3);
    const w4 = world({ adoptRefuse: 'denied' });
    const r4 = await w4.D.adopt('case-1', drv());
    t('A 管理者でない → 管理者だけの文・置いた物を消す', r4.ok === false && /管理者だけ/.test(r4.error) && w4.st.removes.length === 1, r4);
    const w5 = world({ uploadExists: true });
    const r5 = await w5.D.adopt('case-1', drv());
    t('A 前の試みで置いた物がある（409）→ そのまま台帳へ足す', r5.ok === true && w5.st.rpcs.includes('doc_adopt'), r5);
    const w5b = world({ uploadExists: true, adoptRefuse: 'toomany' });
    await w5b.D.adopt('case-1', drv());
    t('A 前の試みで置いた物は、この送信が断られても消さない（自分で置いた物だけ消す）', !w5b.st.removes.length);
    const w6 = world({ uploadFail: true });
    const r6 = await w6.D.adopt('case-1', drv());
    t('A 置き場に置けない → 台帳へ足さない', r6.ok === false && !w6.st.rpcs.includes('doc_adopt'), r6);
    const w7 = world({ adoptMissing: true });
    const r7 = await w7.D.adopt('case-1', drv());
    t('A 口がまだ無い → 置いた物を消し「まだ使えません」', r7.ok === false && /まだ使えません/.test(r7.error) && w7.st.removes.length === 1, r7);
    const w8 = world({ adoptHang: true });
    w8.D._times(50);
    const r8 = await w8.D.adopt('case-1', drv());
    t('A 台帳の返事が来ない（時間切れ）→ 置いた物を消さない（入ったか分からないため）・止まらずに断る', r8.ok === false && !w8.st.removes.length, r8);
    const w9 = world();
    const r9 = await w9.D.adopt('case-1', drv({ mime: 'application/x-msdownload' }));
    t('A 入居申込・調整で扱わない形 → 置かない', r9.ok === false && !w9.st.uploads.length, r9);
    const w10 = world();
    const r10 = await w10.D.adopt('case-1', drv({ dataB64: Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64') }));
    t('A 10MB を超える → 置かない', r10.ok === false && /大きすぎます/.test(r10.error) && !w10.st.uploads.length, r10);
    for (const [label, owner, fid] of [['案件の形が違う', '../case', DID], ['ドライブの id の形が違う', 'case-1', 'a/b'], ['ドライブの id が短い', 'case-1', 'short']]) {
      const wx = world();
      const rx = await wx.D.adopt(owner, drv({ fid }));
      t('A ' + label + ' → 置かない', rx.ok === false && !wx.st.uploads.length, rx);
    }
    const w11 = world({ adm: 'shadow' });
    const r11 = await w11.D.adopt('case-1', drv());
    t('A 切り替えた後でない → 置かない（Google へも送らない）', r11.ok === false && !w11.st.uploads.length && w11.st.gas === 0, r11);
    const w12 = world();
    const r12 = await w12.D.adopt('case-1', drv({ dataB64: '' }));
    t('A 中身が空 → 置かない', r12.ok === false && !w12.st.uploads.length, r12);
  }
  console.log(`\n合格 ${pass} / 不合格 ${fail}`);
  process.exitCode = fail ? 1 : 0;
})();
