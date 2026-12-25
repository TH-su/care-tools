/* su-res-photo.js — 入居者の顔写真の読み書きの共通部品（window.SUResPhoto・2026-12-02 新設・本人指示 2026-12-02）
 *
 * 写真の置き場は共通 DB（統合 0147）の res_photo_get / res_photo_put / res_photo_del だけ。この部品はそれを呼ぶだけで、
 * 端末（localStorage・sessionStorage・IndexedDB）には写真を書かない（メモリだけ）。console にも出さない。
 *
 * 約束（CLAUDE.md §2-6 の作法）:
 *   ・読み込むだけでは何もしない。読めなくても画面は動く（画面は window.SUResPhoto が無い時、写真を出さないだけ）
 *   ・例外を外に出さない。どの関数も Promise を返し、失敗は {kind:…} の答えにする
 *   ・現場の端末（localStorage.su_device_role==='field'）では常に使えない（呼ばない）
 *   ・それ以外は、事務所・管理者としてログインしている時だけ使える（SUAuth.check）。最終の判定はデータベース（42501 で断る）
 *   ・ログインの控えが端末に無い時は、ログインの部品（supabase-js）を読みに行かない
 *
 * 使い方:
 *   SUResPhoto.configure({ authLoad: fn })   ログインの部品を読み込む関数（画面の msAuthLoad_ など）
 *   SUResPhoto.usable()        → {ok:true, role} / {ok:false, why:'field'|'nologin'|'role'|'line'|'nocalc'}
 *   SUResPhoto.get(ids)        → {kind:'ok', map:{番号:{photo,rev,at}}} / {kind:'nofunc'|'denied'|'line'|'fail'|…, map}
 *   SUResPhoto.put(id, url, rev) → {kind:'ok', rev, at, unchanged} / {kind:'conflict', rev} / {kind:'bad'|…}
 *   SUResPhoto.del(id, rev)    → {kind:'ok', rev, deleted} / {kind:'conflict', rev} / …
 *   SUResPhoto.shrink(file)    → {ok:true, dataUrl, w, h} / {ok:false, msg}   （長い辺 600px・JPEG・位置情報などは落ちる）
 *   SUResPhoto.consentGet(ids) → {kind:'ok', map:{番号:{agreed,on,by,doc,rev}}} / {kind:…, map}   （統合 0169）
 *   SUResPhoto.consentPut(id, {agreed,on,by,doc}, rev, today) → {kind:'ok', rev, photoDeleted} / {kind:'conflict', rev} / {kind:'bad', code}
 *   SUResPhoto.index()         → {kind:'ok', rows:[{id,rev,at,agreed,on}]} / {kind:'denied'|'nofunc'|…}  管理者（2段階認証）だけ・写真の中身は来ない
 *   put は同意の記録が無い方で {kind:'noconsent'} を返す（データベースが断る・0169）
 *   SUResPhoto.MSG             職員に出す文（res-photo-calc.js の MSG）
 * 純関数は res-photo-calc.js（window.ResPhotoCalc）。こちらより先に読み込む。
 */
(function (g) {
  'use strict';
  if (g.SUResPhoto) return;
  var C = g.ResPhotoCalc || null;
  var authLoad = null;
  var FILE_MAX = 40 * 1024 * 1024;   /* これより大きいファイルは読まない（端末のメモリを守る） */

  function configure(o) { try { if (o && typeof o.authLoad === 'function') authLoad = o.authLoad; } catch (e) { /* 何もしない */ } }
  function isField() { try { return g.localStorage.getItem('su_device_role') === 'field'; } catch (e) { return false; } }
  function hasLogin() {
    try {
      var ls = g.localStorage;
      for (var i = 0; i < ls.length; i++) if (/^sb-[a-z0-9]+-auth-token$/.test(ls.key(i) || '')) return true;
    } catch (e) { /* 読めない時はログインなし */ }
    return false;
  }
  function ready() {
    return Promise.resolve().then(function () {
      if (!g.SUAuth && authLoad) return authLoad();
      return null;
    }).then(function () {
      if (!g.SUAuth || typeof g.SUAuth.client !== 'function') throw new Error('noauth');
      return g.SUAuth;
    });
  }

  function usable() {
    if (!C) return Promise.resolve({ ok: false, why: 'nocalc' });
    if (isField()) return Promise.resolve({ ok: false, why: 'field' });
    if (!hasLogin()) return Promise.resolve({ ok: false, why: 'nologin' });
    return ready().then(function (A) {
      if (typeof A.check !== 'function') return { ok: false, why: 'line' };
      return Promise.resolve(A.check()).then(function (st) {
        if (isField()) return { ok: false, why: 'field' };
        var okSt = st && A.STATUS && st.status === A.STATUS.OK;
        if (okSt && (st.role === 'admin' || st.role === 'office')) return { ok: true, role: st.role };
        return { ok: false, why: okSt ? 'role' : 'nologin' };
      });
    }).catch(function () { return { ok: false, why: 'line' }; });
  }

  /* 1回の rpc。現場の端末・ログインなしでは呼ばない */
  function rpc(name, args) {
    if (!C) return Promise.resolve({ kind: 'nocalc' });
    if (isField()) return Promise.resolve({ kind: 'field' });
    if (!hasLogin()) return Promise.resolve({ kind: 'nologin' });
    return ready().then(function (A) {
      return Promise.resolve(A.client().rpc(name, args)).then(C.rpcKind);
    }).catch(function () { return { kind: 'line' }; });
  }

  function get(ids) {
    if (!C) return Promise.resolve({ kind: 'nocalc', map: {} });
    var list = C.cleanIds(ids), map = Object.create(null);
    if (!list.length) return Promise.resolve({ kind: 'ok', map: map });
    var parts = C.chunk(list, C.BATCH), i = 0;
    function next() {
      if (i >= parts.length) return Promise.resolve({ kind: 'ok', map: map });
      var part = parts[i++];
      return rpc('res_photo_get', { p_ids: part }).then(function (x) {
        if (x.kind !== 'ok') return { kind: x.kind, code: x.code, map: map };
        var got = C.getRows(x.data, part);
        for (var k in got) map[k] = got[k];
        return next();
      });
    }
    return next().catch(function () { return { kind: 'line', map: map }; });
  }

  function put(id, dataUrl, rev) {
    if (!C) return Promise.resolve({ kind: 'nocalc' });
    id = id == null ? '' : String(id);
    if (!C.idOk(id)) return Promise.resolve({ kind: 'bad', code: 'badid' });
    if (!C.photoOk(dataUrl)) return Promise.resolve({ kind: 'bad', code: 'badphoto' });
    return rpc('res_photo_put', { p_id: id, p_photo: dataUrl, p_rev: rev == null ? null : rev }).then(function (x) {
      if (x.kind === 'bad' && x.code === 'noconsent') return { kind: 'noconsent' };
      if (x.kind !== 'ok') return x;
      var s = C.saveResult(x.data);
      return s ? { kind: 'ok', rev: s.rev, at: s.at, unchanged: s.unchanged } : { kind: 'fail', code: 'shape' };
    });
  }

  function del(id, rev) {
    if (!C) return Promise.resolve({ kind: 'nocalc' });
    id = id == null ? '' : String(id);
    if (!C.idOk(id)) return Promise.resolve({ kind: 'bad', code: 'badid' });
    return rpc('res_photo_del', { p_id: id, p_rev: rev == null ? null : rev }).then(function (x) {
      if (x.kind !== 'ok') return x;
      var s = C.saveResult(x.data);
      return s ? { kind: 'ok', rev: s.rev, deleted: s.deleted } : { kind: 'fail', code: 'shape' };
    });
  }


  /* 同意の記録（統合 0169）。読むのも書くのも事務所・管理者だけ（データベースが決める） */
  function consentGet(ids) {
    if (!C || typeof C.consentRows !== 'function') return Promise.resolve({ kind: 'nocalc', map: {} });
    var list = C.cleanIds(ids), map = Object.create(null);
    if (!list.length) return Promise.resolve({ kind: 'ok', map: map });
    var parts = C.chunk(list, 200), i = 0;
    function next() {
      if (i >= parts.length) return Promise.resolve({ kind: 'ok', map: map });
      var part = parts[i++];
      return rpc('res_photo_consent_get', { p_ids: part }).then(function (x) {
        if (x.kind !== 'ok') return { kind: x.kind, code: x.code, map: map };
        var got = C.consentRows(x.data, part);
        for (var k in got) map[k] = got[k];
        return next();
      });
    }
    return next().catch(function () { return { kind: 'line', map: map }; });
  }
  function consentPut(id, o, rev, today) {
    if (!C || typeof C.consentArgs !== 'function') return Promise.resolve({ kind: 'nocalc' });
    id = id == null ? '' : String(id);
    if (!C.idOk(id)) return Promise.resolve({ kind: 'bad', code: 'badid' });
    var a = C.consentArgs(o, today);
    if (!a) return Promise.resolve({ kind: 'bad', code: 'badvalue' });
    return rpc('res_photo_consent_put', { p_id: id, p_agreed: a.agreed, p_on: a.on, p_by: a.by, p_doc: a.doc,
                                          p_rev: rev == null ? null : rev }).then(function (x) {
      if (x.kind !== 'ok') return x;
      var d = x.data || {};
      return { kind: 'ok', rev: (typeof d.rev === 'number') ? d.rev : null, photoDeleted: d.photoDeleted === true, unchanged: d.unchanged === true };
    });
  }
  /* 管理者の一覧（写真の中身は来ない）。行の形は res-photo-calc.js の retainList が確かめる */
  function index() {
    return rpc('res_photo_index', {}).then(function (x) {
      if (x.kind !== 'ok') return x;
      return { kind: 'ok', rows: (x.data && Array.isArray(x.data.rows)) ? x.data.rows : [] };
    });
  }

  /* 画像を読む。向き（EXIF）は from-image で立てる。使えない時は素直に読む。読めない形式（HEIC など）は null */
  function decode(file) {
    function viaImg() {
      return new Promise(function (ok) {
        var url = null;
        try { url = g.URL.createObjectURL(file); } catch (e) { ok(null); return; }
        var im = new g.Image();
        im.onload = function () { ok({ src: im, w: im.naturalWidth, h: im.naturalHeight, done: function () { try { g.URL.revokeObjectURL(url); } catch (e) { /* 何もしない */ } } }); };
        im.onerror = function () { try { g.URL.revokeObjectURL(url); } catch (e) { /* 何もしない */ } ok(null); };
        im.src = url;
      });
    }
    if (typeof g.createImageBitmap !== 'function') return viaImg();
    var bm = function (b) { return { src: b, w: b.width, h: b.height, done: function () { try { b.close(); } catch (e) { /* 何もしない */ } } }; };
    return Promise.resolve().then(function () { return g.createImageBitmap(file, { imageOrientation: 'from-image' }); }).then(bm)
      .catch(function () { return Promise.resolve().then(function () { return g.createImageBitmap(file); }).then(bm); })
      .catch(function () { return viaImg(); });
  }

  function shrink(file) {
    var M = C ? C.MSG : { badfmt: '写真を読めませんでした', toobig: '写真を読めませんでした', nofile: '写真を選んでください' };
    if (!C) return Promise.resolve({ ok: false, msg: M.badfmt });
    if (!file || typeof file !== 'object' || !(file.size > 0)) return Promise.resolve({ ok: false, msg: M.nofile });
    if (file.size > FILE_MAX) return Promise.resolve({ ok: false, msg: M.toobig });
    return decode(file).then(function (im) {
      if (!im || !(im.w > 0) || !(im.h > 0)) { if (im) im.done(); return { ok: false, msg: M.badfmt }; }
      try {
        var side = C.SIDE_MAX;
        for (var round = 0; round < 4; round++) {
          var sz = C.fitSize(im.w, im.h, side);
          if (!sz) break;
          var cv = g.document.createElement('canvas');
          cv.width = sz.w; cv.height = sz.h;
          var cx = cv.getContext('2d');
          if (!cx) break;
          cx.fillStyle = '#fff'; cx.fillRect(0, 0, sz.w, sz.h);   /* 透明の PNG が黒くならないよう白で塗ってから描く */
          cx.drawImage(im.src, 0, 0, sz.w, sz.h);
          for (var q = 0; q < C.QUALITIES.length; q++) {
            var u = cv.toDataURL('image/jpeg', C.QUALITIES[q]);
            if (C.photoOk(u)) { im.done(); return { ok: true, dataUrl: u, w: sz.w, h: sz.h }; }
          }
          side = Math.round(side * 0.75);
        }
      } catch (e) { /* 描けない（壊れた絵など） */ }
      im.done();
      return { ok: false, msg: M.toobig };
    }).catch(function () { return { ok: false, msg: M.badfmt }; });
  }

  g.SUResPhoto = { configure: configure, usable: usable, get: get, put: put, del: del, shrink: shrink,
                   consentGet: consentGet, consentPut: consentPut, index: index,
                   MSG: C ? C.MSG : {}, isField: isField };
})(typeof window !== 'undefined' ? window : this);
