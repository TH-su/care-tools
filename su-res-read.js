/*
 * su-res-read.js — 入居者マスタを Supabase の正本から読む口（正本の切り替えの手順4・2026-10-29 代表者の決定 B）
 * ════════════════════════════════════════════════════════════════
 * 画面は今までの Google への読み取り（getRoster・getResident・getSection・getBulk・getListFull・getMedsBulk・getMealList）を
 *   SUResRead.call(本文, Google へ送る関数, { screen: '画面の名前' }) に通す。
 * ・スイッチ su-backend.json の supabase.master_live が切（今）・読めない時は、Google へ送る関数をそのまま呼ぶ
 *   ＝本文も送り方も1バイトも変わらない（CLAUDE.md §2-3）。
 * ・スイッチが入の時は、データベースの印（統合 0036 の res_mode）が「切り替えた後」の時だけ Supabase から読む。
 *   印が写しの期間の時・関数が無い（0036 の前）時は Google（切り替えは1回で、読み手と書き手は同じ印で動く）。
 * ・Supabase から読む時は、入居者マスタの GAS の読み取り関数の写し（下の GAS の箱・コメントを除き一字一句同じ）を、
 *   写しの記録から組み立てた仮の行に当てて、Google と同じ形の応答を作る（形の作り直しを二重に書かない）。
 * ・スイッチが入で印が「切り替えた後」なのに Supabase で断られた時は、Google へ流さない（CLAUDE.md §4）。
 * ・読んだ中身は端末に保存しない（画面が今までどおり扱う）。現場の端末・現場のアカウントは、データベースが
 *   現場の項目だけを返す（res_get）。名簿だけを読む画面の入口（officeOnly）は、現場の端末の現場のアカウントには
 *   名簿の口（res_roster）だけを呼び、Google が現場の合言葉に返す形にそろえる（2026-11-08 代表者の決定 A）。
 * ★共通部品の決まり: 読み込むだけで効く・読み込めなくても動く（画面は SUResRead が無ければ Google へ送る）・例外を外に出さない。
 */
(function (root) {
  'use strict';
  if (root.SUResRead) return;
  var FLAG = 'master_live';
  var FLAGS_URL = 'su-backend.json';
  var FLAGS_LS = 'su_backend_flags';
  var GET_MAX = 200;

  /* ── 入居者マスタの GAS（版58・master.gs）の読み取り関数の写し。コメントを除き一字一句同じ。
   *    rows（仮の行）を入れてから呼ぶ。シートの読み方（_sheet）だけを、仮の行を返すものに置き換える ── */
  var GAS = (function () {
    var ROWS = [];
    function _sheet() {
      var v = [HEADERS].concat(ROWS);
      return {
        getDataRange: function () { return { getValues: function () { return v.map(function (r) { return r.slice(); }); } }; },
        getLastRow: function () { return v.length; },
        getLastColumn: function () { return HEADERS.length; },
        getRange: function (r, c, nr, nc) {
          return { getValues: function () {
            var out = [];
            for (var i = r - 1; i < r - 1 + (nr || 1); i++) {
              var row = v[i] || [], o = [];
              for (var j = c - 1; j < c - 1 + (nc || 1); j++) o.push(row[j] === undefined ? '' : row[j]);
              out.push(o);
            }
            return out;
          } };
        }
      };
    }
    var HEADERS = ['id','name','kana','room','gender','careLevel','active','updatedAt','dataJson','targetApps'];
    function _truthy(v){ return v!==false && v!=='false' && v!=='退去' && v!==''; }
    var FAMILY_KEYS = ['name','relation','role','phone','address','emergency','kp','contactOrder','contactTime','contactMethod'];
    var FAMILY_CONTACT_MAX  = { contactTime:40, contactMethod:20 };
    var FAMILY_MAX  = 10;
    var ROSTER_EXTRA = ['birthDate','height','dischargeDate','doctor','visitDay','hospital'];
    var FACESHEET_SAFE = ['name','kana','room','gender','preferredName','allergy','infections','medicalCare',
      'formAdjust','careHints','mealForm','thickener','swallow','denture','mobility','problemBehavior',
      'medMgmt','medAssist','medRefusal','hospitalized',
      'adlGrid','moveAid','excreteWay','bathPlace','medLevel','medExists','bpsd','night',
      'allergenTags','forbiddenTags'];
    var BULK_FIELDS = [
      'name',
      'kana','room','gender','careLevel','birthDate','admissionDate','dischargeDate','dischargeTo',
      'height','adl','dementia',
      'careCertStart','careCertEnd','certDate','copayRate','welfare','insuredNo','insurer',
      'medicalInsurance','disabilityCert','guardianship','phone',
      'disclosureDate',
      'careOffice','careManager','careOfficeTel','careOfficeFax',
      'welfareEquip','welfareEquipStaff','welfareEquipTel','serviceManager',
      'prevCareOffice','prevCareManager',
      'hospital','doctor','hospitalTel','hospitalFax','emergencyHospital','emergencyHospitalTel',
      'visitDay','pharmacy','pharmacyTel','pharmacyFax','bloodType',
      'medsRegular','medsPrn','medsNotes','highRiskMeds','formAdjust','medRefusal'
    ];
    var LIST_FULL_KEYS = ['family','diseases','currentDiseases','pastHistory','medsRegular'];
    function _famNorm(v){
      if(!v) return [];
      if(Object.prototype.toString.call(v) !== '[object Array]') return [];
      var out = [];
      for(var i = 0; i < v.length && out.length < FAMILY_MAX; i++){
        var f = v[i];
        if(!f || typeof f !== 'object') continue;
        var o = {};
        for(var k = 0; k < FAMILY_KEYS.length; k++){
          var key = FAMILY_KEYS[k];
          if(key === 'emergency' || key === 'kp') o[key] = (f[key] === true || f[key] === 'true' || f[key] === 1 || f[key] === '1');
          else if(key === 'contactOrder'){ var co = String(f[key] == null ? '' : f[key]).trim(); o[key] = /^[123]$/.test(co) ? co : ''; }
          else if(FAMILY_CONTACT_MAX[key]) o[key] = String(f[key] == null ? '' : f[key]).trim().slice(0, FAMILY_CONTACT_MAX[key]);
          else o[key] = String(f[key] == null ? '' : f[key]).trim();
        }
        if(o.name === '' && o.phone === '' && o.address === '') continue;
        out.push(o);
      }
      return out;
    }
    function getRosterSafe(){
      return getRoster(null,true).filter(function(r){ return r.active!==false; })
        .map(function(r){ return {id:r.id, name:r.name, kana:r.kana, room:r.room, gender:r.gender, careLevel:r.careLevel, active:true}; });
    }
    function getRoster(since, skipExtra){
      var sh=_sheet(), v=sh.getDataRange().getValues(), out=[], s=since?new Date(since).getTime():0;
      for(var i=1;i<v.length;i++){ var r=v[i]; if(r[0]==='') continue;
        if(s){ var u=r[7]?new Date(r[7]).getTime():0; if(u<s) continue; }
        var e={ id:r[0], name:r[1], kana:r[2], room:r[3], gender:r[4], careLevel:r[5],
                active:_truthy(r[6]), updatedAt:r[7], targetApps:String(r[9]||'') };
        if(!skipExtra){
          var d=null; try{ d=JSON.parse(r[8]||'{}'); }catch(err){ d=null; }
          if(d && Object.prototype.hasOwnProperty.call(d,'hospitalized')){
            e.hospitalized = (d.hospitalized === true || d.hospitalized === 'true');
          }
          for(var k=0;k<ROSTER_EXTRA.length;k++){
            var key=ROSTER_EXTRA[k];
            if(e[key]!==undefined) continue;
            var val=(d && d[key]!=null) ? d[key] : '';
            e[key]=(typeof val==='object') ? '' : String(val);
            if(e[key].indexOf('\n')>=0 || e[key].indexOf('\r')>=0)
              e[key]=e[key].replace(/[\r\n]+/g,' ');
          }
        }
        out.push(e);
      }
      return out;
    }
    function _findRow(sh,id){
      var ids=sh.getRange(1,1,Math.max(sh.getLastRow(),1),1).getValues();
      for(var i=1;i<ids.length;i++){ if(String(ids[i][0])===String(id)) return i+1; }
      return -1;
    }
    function getResident(id){
      var sh=_sheet(), row=_findRow(sh,id); if(row<0) return null;
      var v=sh.getRange(row,1,1,HEADERS.length).getValues()[0], data={};
      try{ data=JSON.parse(v[8]||'{}'); }catch(e){}
      data.id=v[0]; data.name=v[1]; data.kana=v[2]; data.room=v[3]; data.gender=v[4];
      data.careLevel=v[5]; data.active=_truthy(v[6]); data.updatedAt=v[7];
      if(v[9]) data.targetApps=String(v[9]).split(',').map(function(x){return x.trim();}).filter(String);
      return data;
    }
    function getSection(id, section){
      var rec=getResident(id); if(!rec) return null;
      var map={
        basic:['gender','birthDate','phone','careLevel','careCertStart','careCertEnd','certDate','copayRate','welfare','insuredNo','insurer','medicalInsurance','disabilityCert','guardianship','admissionDate','dischargeDate','deathDate','height','weight','adl','dementia'],
        careHistory:['careLevelHistory'],
        note:['preAdmission','postDischarge','dischargeTo'],
        family:['family'],
        consents:['consents'],
        office:['careOffice','careManager','careOfficeTel','careOfficeFax','welfareEquip','welfareEquipStaff','welfareEquipTel','serviceManager','prevCareOffice','prevCareManager','dayUse','rhythm'],
        medical:['hospital','doctor','hospitalTel','hospitalFax','emergencyHospital','emergencyHospitalTel','visitDay','pharmacy','pharmacyTel','pharmacyFax','allergy','infections','bloodType','medicalCare','vaccinations','disclosure','currentDiseases','sideEffects','pastHistory','medsRegular','medsNotes','problemBehavior'],
        meds:['medMgmt','medAssist','highRiskMeds','formAdjust','medRefusal','medsPrn','medsPastLog'],
        adl_detail:['swallow','water','excretion','bath','dress','mobility','transfer','bedriddenRank','pressureUlcer','vision','hearing'],
        cognitive:['dementiaType','cogScore','careHints','psychHistory'],
        comm:['preferredName','commMethod','commNotes'],
        meal:['mealStaple','mealSide','mealForm','thickener','denture','mealNote'],
        person:['personality','hobby','foodPref','lifePrefs','smoking','drinking'],
        history:['lifeHistory','values'],
        wishes:['complaint','wishSelf','wishFamily','goal','acp','dnar','strengths'],
        support:['supportLog'],
        medSupport:['medicalSupportLog'],
        meds_view:['medsRegular','medsNotes'],
        meds_hist:['medsHistory'],
        facesheet_safe:FACESHEET_SAFE
      };
      var keys=map[section]; if(!keys) return null;
      var out={id:rec.id,name:rec.name}; keys.forEach(function(k){ out[k]=rec[k]; }); return out;
    }
    function getBulk(){
      var sh = _sheet(), last = sh.getLastRow();
      if(last < 2) return [];
      var v = sh.getRange(1, 1, last, Math.max(sh.getLastColumn(), 10)).getValues(), out = [];
      var seenId = {};
      for(var i = 1; i < v.length; i++){
        if(v[i][0] === '' || v[i][0] == null) continue;
        var sid0 = String(v[i][0]);
        if(seenId[sid0]) continue;
        seenId[sid0] = 1;
        var d = {}, broken = false;
        var s = String(v[i][8] == null ? '' : v[i][8]).trim();
        if(s !== ''){
          if(s.charAt(0) !== '{') broken = true;
          else{ try{ var p = JSON.parse(s); if(p && typeof p === 'object') d = p; else broken = true; }catch(e){ broken = true; } }
        }
        var o = { id: v[i][0], name: String(v[i][1] || ''), active: _truthy(v[i][6]) };
        if(d.family != null && Object.prototype.toString.call(d.family) !== '[object Array]') o.familyBad = true;
        o.family = _famNorm(d.family);
        if(broken) o.broken = true;
        for(var k = 0; k < BULK_FIELDS.length; k++){
          var f = BULK_FIELDS[k], val = d[f];
          if(val == null) o[f] = '';
          else if(typeof val === 'object') o[f] = '';
          else if(typeof val === 'boolean') o[f] = val;
          else o[f] = String(val);
        }
        o.name = String(v[i][1] || '');
        o.kana = String(v[i][2] || ''); o.room = String(v[i][3] || '');
        o.gender = String(v[i][4] || ''); o.careLevel = String(v[i][5] || '');
        if(v[i][9]) o.targetApps = String(v[i][9]).split(',').map(function(x){return x.trim();}).filter(String);
        out.push(o);
      }
      return out;
    }
    function getListFull_(){
      var sh = _sheet(), last = sh.getLastRow();
      if(last < 2) return [];
      var v = sh.getRange(1, 1, last, Math.max(sh.getLastColumn(), 10)).getValues(), out = [], seen = {};
      for(var i = 1; i < v.length; i++){
        if(v[i][0] === '' || v[i][0] == null) continue;
        var sid = String(v[i][0]);
        if(seen[sid]) continue;
        seen[sid] = 1;
        if(!_truthy(v[i][6])) continue;
        var d = {};
        try{ d = JSON.parse(v[i][8] || '{}'); }catch(e){ d = {}; }
        if(!d || typeof d !== 'object' || Object.prototype.toString.call(d) === '[object Array]') continue;
        var o = { id: v[i][0] };
        for(var k = 0; k < LIST_FULL_KEYS.length; k++){
          var key = LIST_FULL_KEYS[k];
          if(Object.prototype.hasOwnProperty.call(d, key)) o[key] = d[key];
        }
        out.push(o);
      }
      return out;
    }
    function getMedsBulk_(ids){
      var want = {}, n = 0;
      var list = Object.prototype.toString.call(ids) === '[object Array]' ? ids : String(ids == null ? '' : ids).split(',');
      for(var j = 0; j < list.length && n < 100; j++){
        var k = String(list[j] == null ? '' : list[j]).trim();
        if(k && /^[0-9A-Za-z_-]{1,32}$/.test(k) && !want[k]){ want[k] = 1; n++; }
      }
      if(!n) return [];
      var sh = _sheet(), last = sh.getLastRow();
      if(last < 2) return [];
      var v = sh.getRange(1, 1, last, Math.max(sh.getLastColumn(), 10)).getValues(), out = [], seen = {};
      for(var i = 1; i < v.length; i++){
        var sid = String(v[i][0] == null ? '' : v[i][0]);
        if(!sid || !want[sid] || seen[sid]) continue;
        seen[sid] = 1;
        if(!_truthy(v[i][6])) continue;
        var d = {}, js = String(v[i][8] == null ? '' : v[i][8]).trim();
        if(js.charAt(0) === '{'){ try{ var pj = JSON.parse(js); if(pj && typeof pj === 'object') d = pj; }catch(e){} }
        out.push({ id: v[i][0], medsRegular: d.medsRegular == null ? '' : String(d.medsRegular),
                   medsHistory: Object.prototype.toString.call(d.medsHistory) === '[object Array]' ? d.medsHistory : [] });
      }
      return out;
    }
    var MEAL_FIELDS = ['mealStaple','mealSide','mealNote','allergy','sideEffects'];
    var MEAL_EXTRA = ['copayRate','birthDate'];
    function getMealList(){
      var sh = _sheet(), last = sh.getLastRow();
      if(last < 2) return [];
      var v = sh.getRange(1, 1, last, Math.max(sh.getLastColumn(), 10)).getValues(), out = [];
      var keys = MEAL_FIELDS.concat(MEAL_EXTRA);
      var seenId = {};
      for(var i = 1; i < v.length; i++){
        if(v[i][0] === '' || v[i][0] == null) continue;
        var sid = String(v[i][0]);
        if(seenId[sid]) continue;
        seenId[sid] = 1;
        if(!_truthy(v[i][6])) continue;
        var d = {}, broken = false;
        var s = String(v[i][8] == null ? '' : v[i][8]).trim();
        if(s !== ''){
          if(s.charAt(0) !== '{') broken = true;
          else{ try{ var p = JSON.parse(s); if(p && typeof p === 'object') d = p; else broken = true; }catch(e){ broken = true; } }
        }
        var o = { id: v[i][0], name: String(v[i][1] || ''), kana: String(v[i][2] || ''),
                  room: String(v[i][3] || ''), careLevel: String(v[i][5] || '') };
        if(broken) o.broken = true;
        for(var k = 0; k < keys.length; k++){
          var val = d[keys[k]];
          o[keys[k]] = (val == null || typeof val === 'object') ? '' : String(val);
        }
        out.push(o);
      }
      return out;
    }
    return { setRows: function (rows) { ROWS = rows; }, HEADERS: HEADERS,
             getRoster: getRoster, getRosterSafe: getRosterSafe, getResident: getResident, getSection: getSection,
             getBulk: getBulk, getListFull_: getListFull_, getMedsBulk_: getMedsBulk_, getMealList: getMealList };
  })();

  /* 写しの記録（getResident と同じ形）から、入居者マスタのシートの1行（HEADERS の順）を組み立てる */
  function toRow(rec) {
    rec = rec || {};
    // 対象アプリの列（J）は配列の時だけ（GAS の saveResident と同じ。res-write の仮のシートとも同じ組み立て）
    var apps = Array.isArray(rec.targetApps) ? rec.targetApps.join(',') : '';
    return [rec.id == null ? '' : rec.id, rec.name == null ? '' : rec.name, rec.kana == null ? '' : rec.kana,
            rec.room == null ? '' : rec.room, rec.gender == null ? '' : rec.gender, rec.careLevel == null ? '' : rec.careLevel,
            rec.active === false ? false : true, rec.updatedAt == null ? '' : rec.updatedAt, JSON.stringify(rec), apps];
  }
  /* 仮の行に GAS の読み取り関数を当てて、Google と同じ応答（JSON にして戻した形）を作る。
   * 版数（stateRev・srev）は同梱しない（古い GAS の応答と同じ形）。画面は版数を見張り（下の stateRev。事務所PCの事務所・管理者で
   * 切り替えた後は新しい保存先の版数、それ以外は Google の stateRev）で見ていて、ここで別の数を返すと見張りの数と食い違って
   * 取り直しが続くため。画面は同梱が無い時は見張りの値を基準にする */
  function answer(action, body, recs, safe) {
    GAS.setRows((recs || []).map(toRow));
    var o;
    try {
      // 現場の端末の現場のアカウント（safe）は、Google が現場の合言葉に返す形（getRosterSafe・在籍者の7項目だけ）にそろえる
      if (action === 'getRoster' && safe) o = { roster: GAS.getRosterSafe() };
      else if (action === 'getRoster') o = { roster: GAS.getRoster(body.since) };
      else if (action === 'getResident') o = { record: GAS.getResident(body.id) };
      else if (action === 'getSection') o = { section: GAS.getSection(body.id, body.section) };
      else if (action === 'getBulk') o = { rows: GAS.getBulk() };
      else if (action === 'getListFull') o = { rows: GAS.getListFull_() };
      else if (action === 'getMedsBulk') o = { rows: GAS.getMedsBulk_(body.ids) };
      else if (action === 'getMealList') o = { rows: GAS.getMealList() };
      else throw new Error('unknown');
    } finally { GAS.setRows([]); }
    return JSON.parse(JSON.stringify(o));
  }
  var ACTIONS = ['getRoster', 'getResident', 'getSection', 'getBulk', 'getListFull', 'getMedsBulk', 'getMealList'];

  /* ── スイッチ（su-roster.js と同じ読み方）── */
  var ownFlags = null;
  function flags() {
    try { if (root.SUKv && typeof root.SUKv._flags === 'function') return root.SUKv._flags(); } catch (e) { /* 何もしない */ }
    if (ownFlags) return ownFlags;
    try { return JSON.parse(localStorage.getItem(FLAGS_LS) || 'null'); } catch (e) { return null; }
  }
  function switchOn() { var f = flags(); return !!(f && f.supabase && typeof f.supabase === 'object' && f.supabase[FLAG] === true); }
  function refreshFlags() {
    if (root.SUKv && typeof root.SUKv._flags === 'function') return Promise.resolve();
    return Promise.race([
      fetch(FLAGS_URL + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { if (j && j.supabase && typeof j.supabase === 'object') ownFlags = { supabase: j.supabase }; }, function () {}),
      new Promise(function (ok) { setTimeout(ok, 3000); })
    ]);
  }

  /* ── ログインの部品を必要な時だけ読む ── */
  function loadScript(src) {
    return new Promise(function (ok, ng) {
      var s = document.createElement('script');
      s.src = src; s.onload = function () { ok(); }; s.onerror = function () { ng(new Error('load')); };
      document.head.appendChild(s);
    });
  }
  /* 読み込み中は同じ読み込みを使う（同時に呼ばれてもログインの部品を2本差し込まない・反証レビュー 2026-12-03）。失敗は貼り付けない */
  var authLoading = null;
  function loadAuth() {
    if (root.SUAuth) return Promise.resolve(root.SUAuth);
    if (authLoading) return authLoading;
    var p = root.supabase ? Promise.resolve() : loadScript('supabase-js-2.112.4.js');
    var run = p.then(function () { return root.SUAuth ? null : loadScript('su-auth.js?v=2026-11-21'); }).then(function () { return root.SUAuth || null; });
    authLoading = run;
    var clear = function () { if (authLoading === run) authLoading = null; };
    run.then(clear, clear);
    return run;
  }

  function fail(text, code) { var e = new Error(text); e.code = code || 'res_read'; return e; }
  function dbErr(err) {
    var c = String(err && (err.code || err.message) || '');
    if (c === '42501') return fail('入居者の記録を読む権限がありません。ログインし直してください。', c);
    return fail('入居者の記録を読めませんでした（新しい保存先）。少し待ってから、もう一度開いてください。', c || 'db');
  }

  /* 名簿の口（res_roster）への相乗り（2026-11-16）: 同じログインの部品（sb）で同時に走っている名簿の読み取りがあれば、その答えを使う
     （開いた時の getRoster と getBulk が2本ずつ読んでいた）。走っている間だけ・終わったら外す。答えは読むだけで書き換えない。
     現場の道（safe）は今までどおり1本ずつ（別の決まりの答えと混ぜない）。1人ずつの記録（res_get・開いた記録を残す）は相乗りさせない。
     相乗りは同じアカウント（メール・役割）の時だけ（ログインの部品の入れ物は1つを使い回すため。別のタブで替わったら読み直す・2026-12-03 反証レビュー） */
  var rosterRun = null;
  function rosterShared(sb, who) {
    if (rosterRun && rosterRun.sb === sb && rosterRun.who === who) return rosterRun.p;
    var run = { sb: sb, who: who, p: Promise.resolve(sb.rpc('res_roster')) };
    rosterRun = run;
    var clear = function () { if (rosterRun === run) rosterRun = null; };
    run.p.then(clear, clear);
    return run.p;
  }

  /* io（試験で差し替える）: { auth() → Promise<SUAuth> }
   * safe: 現場の端末の現場のアカウントの名簿（officeOnly の現場の道）。名簿の口（res_roster）だけを呼び、1人ずつの記録（res_get）は呼ばない */
  /* 名簿の口の先回り（2026-12-03・開く時の通信の段を1つ減らす）: 印（res_mode_get）をまだ控えていない時だけ、印の答えを待たずに
     名簿の口（res_roster）を同時に出し、答えを「先回りの控え」（メモリだけ・端末には残さない）に置く。
     控えを使うのは印が「切り替えた後」と答えて名簿・一覧を読む時だけで、それ以外（写しの期間・確かめられない）は使わずに捨てる。
     ・出すのは、ログインして事務所・管理者と確かめられ、端末の用途が現場でない時だけ（現場の端末・現場のアカウントでは出さない）
     ・名簿・一覧の読み取り（ids を持たない getRoster・getBulk・getListFull・getMealList）と、起動の確かめ（liveReady）を
       { roster: true } で呼んだ時（この後すぐ名簿を読む入居者マスタだけ）だけ。
       1人ずつの記録（res_get・医療と家族を含み開いた記録を残す）は先回りしない
     ・使う時は、出した時と今のアカウント（メール・役割）と入れ物（sb）が同じ時だけ（待つ間にアカウントが替わったら読み直す・反証レビュー）
     ・控えは、同時に読む組が受け取ったら捨てる（その後の読み直しは読み直す）。受け取られなくても出してから8秒・保存（write）の後で
       捨てる（古い名簿を使い回さない）。印が「切り替えた後」でない・読めない時も捨てる。断り・届かないは、今までの相乗りと同じく
       受け取った組の失敗になる
     ・相乗り（rosterShared）を通すので、同時に開く getRoster と getBulk でも名簿の口は1本
     ・使われない先回りの失敗は外へ投げない（処理されない失敗を不具合として報告しない） */
  var AHEAD_MS = 8000;
  var ahead = null;
  function whoOf(st) { return st ? String(st.email || '') + '|' + String(st.role || '') : ''; }
  function rosterPrime(A, st) {
    try {
      if (devRole() === 'field') return;
      if (!A || !st || st.status !== (A.STATUS || {}).OK || (st.role !== 'office' && st.role !== 'admin')) return;
      var sb = A.client();
      var who = whoOf(st);
      if (ahead && ahead.sb === sb && ahead.who === who && Date.now() - ahead.at < AHEAD_MS) return;
      var slot = { sb: sb, who: who, at: Date.now(), p: null };
      slot.p = rosterShared(sb, who);
      slot.p.catch(function () { /* 使われない先回りの失敗は捨てる（本番の読み取りが自分で確かめ直す） */ });
      ahead = slot;
    } catch (e) { /* 先回りできなくても今までどおり読む */ }
  }
  function rosterAhead(body, io) {
    var a = body.action;
    if (a === 'getResident' || a === 'getSection' || a === 'getMedsBulk') return;
    if (devRole() === 'field') return;
    Promise.resolve().then(function () { return io && io.auth ? io.auth() : loadAuth(); }).then(function (A) {
      if (!A) return null;
      return A.check().then(function (st) { rosterPrime(A, st); });
    }).catch(function () { /* 確かめられない時は先回りしない */ });
  }
  /* 控えを受け取る。受け取った組（同時に読む getRoster と getBulk）が答えを手にしたら捨てるので、その後の読み直しは名簿の口を読み直す */
  function aheadFor(sb, st) {
    var s = ahead;
    if (!s || s.sb !== sb || s.who !== whoOf(st) || Date.now() - s.at >= AHEAD_MS) return null;
    var done = function () { if (ahead === s) ahead = null; };
    return s.p.then(function (r) { done(); return r; }, function (e) { done(); throw e; });
  }

  async function readSupabase(body, opts, io, safe) {
    var A = await (io && io.auth ? io.auth() : loadAuth());
    if (!A) throw fail('ログインの部品を読み込めませんでした。ページを読み込み直してください。', 'noauth');
    var st = await A.check();
    if (!st || st.status !== A.STATUS.OK) throw fail('この端末はログインしていません。ログインしてから開いてください。', 'signed_out');
    var sb = A.client();
    var screen = String(opts && opts.screen || '');
    var action = body.action;
    if (safe) {
      if (action !== 'getRoster' || st.role !== 'field') throw fail('この端末では読めません。', 'field');
      var fr = await sb.rpc('res_roster');
      if (fr.error) throw dbErr(fr.error);
      if (!fr.data || fr.data.ok !== true) throw dbErr({ code: fr.data && fr.data.error });
      return answer(action, body, fr.data.rows || [], true);
    }
    /* 家族の欄だけ（getSection の family）は、事務所・管理者なら家族の欄だけの口（res_family_get・統合 0202・開いた記録は D だけ）で読む。
       医療などほかの項目は端末へ届かない。口が無い時（0202 の前）だけ今までの全項目の口で読む（2026-12-12 本人指示） */
    if (action === 'getSection' && body.section === 'family' && (st.role === 'office' || st.role === 'admin')) {
      var fg = await sb.rpc('res_family_get', { p_id: String(body.id == null ? '' : body.id), p_screen: screen });
      var fc = String(fg && fg.error && (fg.error.code || fg.error.message) || '');
      if (!(fg && fg.error && /PGRST202|42883/.test(fc))) {
        if (!fg || fg.error) throw dbErr(fg && fg.error);
        if (!fg.data || fg.data.ok !== true) throw dbErr({ code: fg.data && fg.data.error });
        return answer(action, body, fg.data.rows || []);
      }
    }
    var ids;
    if (action === 'getResident' || action === 'getSection') ids = [String(body.id == null ? '' : body.id)];
    else if (action === 'getMedsBulk') ids = String(body.ids == null ? '' : body.ids).split(',').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 100);
    else {
      // 名簿・一覧は、正本の全員の利用者No をまず読む（res_roster は名簿の項目だけを返す・開いた記録は残さない）
      // 先回りの控えがあればその答え（断り・届かないも今までの相乗りと同じに扱う）、無ければ今までどおり読む
      var pre = aheadFor(sb, st);
      var rr = pre ? await pre : await rosterShared(sb, whoOf(st));
      if (rr.error) throw dbErr(rr.error);
      if (!rr.data || rr.data.ok !== true) throw dbErr({ code: rr.data && rr.data.error });
      if (action === 'getRoster') return answer(action, body, rr.data.rows || []);
      ids = (rr.data.rows || []).map(function (r) { return String(r.id); });
    }
    var recs = [];
    for (var i = 0; i < ids.length; i += GET_MAX) {
      var g = await sb.rpc('res_get', { p_ids: ids.slice(i, i + GET_MAX), p_screen: screen });
      if (g.error) throw dbErr(g.error);
      if (!g.data || g.data.ok !== true) throw dbErr({ code: g.data && g.data.error });
      recs = recs.concat(g.data.rows || []);
    }
    return answer(action, body, recs);
  }

  /* 画面の入口。gasFn(body) は今までどおり Google へ送る関数（この部品は本文を変えずに渡す） */
  function call(body, gasFn, opts, io) {
    try {
      if (!body || ACTIONS.indexOf(body.action) < 0 || !switchOn()) return gasFn(body);
    } catch (e) { return gasFn(body); }
    if (opts && opts.officeOnly) return officeOnly(body, gasFn, opts, io);
    if (!modeFresh()) rosterAhead(body, io);
    return mode(io).then(function (m) {
      if (m !== 'live') return gasFn(body);
      if (!caughtUp) { caughtUp = true; mirrorSoon(io); }   // 開いた時に1回、Google への写し返しの残りを追いつかせる（待たない・指摘5）
      return readSupabase(body, opts, io);
    });
  }
  /* 名簿だけを読む画面（デイ利用表・全支援俯瞰・訪問俯瞰・ワークスケジュール・体重管理・週間計画の名簿）の入口
   * （2026-11-02 代表者「Google のまま読む」・2026-11-08 代表者の決定 A で現場の端末の現場のアカウントを足した）。
   * ・事務所PC（端末の用途が現場でない）で、事務所・管理者としてログインしている時は、上の call と同じ決まりで読む
   *   （印が「切り替えた後」なら新しい保存先・写しの期間なら Google。ログインした後の断り・届かないは Google へ流さない）
   * ・現場の端末で、現場のアカウントとしてログインしている時は、名簿（getRoster）だけを同じ決まりで新しい保存先から読む。
   *   読むのは名簿の口（res_roster・現場には在籍者の7項目だけ・開いた記録は残さない）だけで、応答は Google が現場の合言葉に返す
   *   形（getRosterSafe）にそろえる。1人ずつの記録（res_get・C 医療・D 家族）は読まない
   * ・ログインしていない・確かめられない・事務所PCの現場のアカウント・現場の端末の事務所・管理者のアカウント・名簿でない読み取りは、
   *   今までどおり Google へ送る関数をそのまま呼ぶ（本文も送り方も変えない。Google は1時間ごとの写し返しで追いつく）
   * ・遅れて届いた答えは捨てる（CLAUDE.md §2-5）: 出した時と答えの時で端末の用途（現場かどうか）が違えば失敗にする */
  function devRole() { try { return String(localStorage.getItem('su_device_role') || ''); } catch (e) { return ''; } }
  function officeOnly(body, gasFn, opts, io) {
    var field = devRole() === 'field';
    // ワークスケジュールは別の正本から配る画面のため、現場の端末では今までどおり Google（代表者の決定 2026-11-08 A・仮置き）
    if (field && (body.action !== 'getRoster' || String(opts && opts.screen || '') === 'work-schedule')) return gasFn(body);
    return Promise.resolve().then(function () { return io && io.auth ? io.auth() : loadAuth(); })
      .then(function (A) { return A ? A.check().then(function (st) { return { A: A, st: st }; }) : null; })
      .catch(function () { return null; })
      .then(function (x) {
        var r = x && x.st && x.st.status === x.A.STATUS.OK ? x.st.role : '';
        var ok = field ? r === 'field' : (r === 'office' || r === 'admin');
        if (!ok) return gasFn(body);
        return mode(io).then(function (m) {
          if (m !== 'live') return gasFn(body);
          return readSupabase(body, opts, io, field).then(function (d) {
            if ((devRole() === 'field') !== field) throw fail('遅れて届いた名簿を捨てました。', 'stale');
            return d;
          });
        });
      });
  }
  /* 全員の認定期間だけを読む入口（2026-12-09 本人指示・担当者会議の記録の選ぶ画面）。
   * 画面は SUResRead.certs(Google へ送る関数, { screen }) を呼ぶ。Google へ送る関数は今までの入居者マスタの一覧（getBulk）を送る。
   * ・スイッチ master_live が切・印が写しの期間の時は、Google へ送る関数をそのまま呼ぶ（本文も送り方も変えない）
   * ・印が「切り替えた後」の時は、認定期間だけの口（res_cert_list・統合 0191・読むだけで開いた記録を残さない）だけを呼ぶ。
   *   全項目の口（res_get・全員分の開いた記録を残す）へも Google へも流さない。口が無い（0191 の前）・断られた・届かない時は失敗にする
   *   （画面は「認定期間を読めなかった」として、前回から6か月の分だけで数える）
   * ・現場の端末・現場のアカウントでは読まない（失敗にする）。出した時と答えの時で端末の用途が変われば捨てる
   * ・答えは { rows: [{ id, active, careCertStart, careCertEnd, careChange }], certOnly: true }。形の違う行は捨て、日付は年-月-日の形の時だけ残す。
   *   careChange は介護度の履歴のうち区分変更を記録したいちばん新しい日（無ければ ''）。Google の一覧には無い（画面は無い時は数えない） */
  var YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
  function ymdOr(v) { var s = typeof v === 'string' ? v.slice(0, 10) : ''; return YMD_RE.test(s) ? s : ''; }
  function certs(gasFn, opts, io) {
    try { if (!switchOn()) return gasFn(); } catch (e) { return gasFn(); }
    if (devRole() === 'field') return Promise.reject(fail('この端末では読めません。', 'field'));
    return mode(io).then(function (m) {
      if (m !== 'live') return gasFn();
      return readCerts(io);
    });
  }
  async function readCerts(io) {
    var A = await (io && io.auth ? io.auth() : loadAuth());
    if (!A) throw fail('ログインの部品を読み込めませんでした。ページを読み込み直してください。', 'noauth');
    var st = await A.check();
    if (!st || st.status !== A.STATUS.OK) throw fail('この端末はログインしていません。ログインしてから開いてください。', 'signed_out');
    if (st.role !== 'office' && st.role !== 'admin') throw fail('この端末では読めません。', 'field');
    var r = await A.client().rpc('res_cert_list');
    if (r && r.error) throw dbErr(r.error);
    if (!r || !r.data || r.data.ok !== true || !Array.isArray(r.data.rows)) throw dbErr({ code: r && r.data && r.data.error });
    if (devRole() === 'field') throw fail('遅れて届いた認定期間を捨てました。', 'stale');
    var rows = [];
    r.data.rows.forEach(function (x) {
      if (!x || typeof x !== 'object' || (typeof x.id !== 'string' && typeof x.id !== 'number')) return;
      rows.push({ id: String(x.id), active: x.active !== false, careCertStart: ymdOr(x.careCertStart), careCertEnd: ymdOr(x.careCertEnd), careChange: ymdOr(x.careChange) });
    });
    return { rows: rows, certOnly: true };
  }
  /* データベースの印（res_mode）。スイッチが入の時だけ読む（体重の切り替え 0032 と同じ決まり）。
   * ・印が写しの期間・関数がまだ無い（0036 の前）時は 'shadow'（Google から読む）
   * ・ログインしていない・使えないアカウント・通信の失敗は、Google へ流さずに失敗にする（スイッチが入の間は Google を正としない） */
  var modeCache = null, modeAt = 0;
  /* 走っている確かめへの相乗り（2026-11-16）: 開いた時に名簿と一覧を同時に読む画面（入居者マスタの getRoster と getBulk など）は、
     印を2本ずつ聞いていた。同じ io で走っている間に呼ばれたら、その答え（失敗も同じ）を使う。終わったら外す＝失敗を貼り付けない */
  var modeRun = null;
  function modeFresh() { return !!(modeCache && Date.now() - modeAt < 60000); }
  function mode(io) {
    if (modeCache && Date.now() - modeAt < 60000) return Promise.resolve(modeCache);
    if (modeRun && modeRun.io === io) return modeRun.p;
    var run = { io: io, p: null };
    // 印が「切り替えた後」でない・読めなかった時は、名簿の口の先回りの控えを捨てる（失敗した控えでやり直しまで失敗させない・
    // 前の試みの名簿を使い回さない・2026-12-03 反証レビュー）
    run.p = modeAsk(io).then(function (m) { if (m !== 'live') ahead = null; return m; }, function (e) { ahead = null; throw e; });
    modeRun = run;
    var clear = function () { if (modeRun === run) modeRun = null; };
    run.p.then(clear, clear);
    return run.p;
  }
  function modeAsk(io) {
    return Promise.resolve().then(function () { return io && io.auth ? io.auth() : loadAuth(); }).then(function (A) {
      if (!A) throw fail('ログインの部品を読み込めませんでした。ページを読み込み直してください。', 'noauth');
      return A.check().then(function (st) {
        if (!st || st.status !== A.STATUS.OK) throw fail('この端末はログインしていません。ログインしてから開いてください。', 'signed_out');
        return A.client().rpc('res_mode_get').then(function (r) {
          var c = String(r && r.error && (r.error.code || '') || '');
          if (r && r.error && /PGRST202|42883/.test(c)) return 'shadow';
          if (!r || r.error || !r.data) throw dbErr(r && r.error);
          var m = r.data.mode === 'live' ? 'live' : 'shadow';
          modeCache = m; modeAt = Date.now();
          return m;
        });
      });
    });
  }

  /* ── 保存（正本の切り替えの手順5・2026-10-29 代表者の決定 案1）──
   * 画面の保存の関数を SUResRead.write(本文, Google へ送る関数, { screen, parse }) に通す。
   * ・スイッチ master_live が切・印が写しの期間・0036 の前は、Google へ送る関数をそのまま呼ぶ（本文・送り方は1バイトも変えない）
   * ・印が「切り替えた後」の時だけ、サーバーの小さなプログラム res-write（入居者マスタの GAS の保存の処理をそのまま動かす）へ同じ本文を送る。
   *   合言葉（token）は送らない（res-write はログインから役割を決める）。応答は GAS と同じ形
   * ・parse は画面の読み方に合わせる: 'throw'＝応答に error があれば失敗にする（parseJson と同じ）、
   *   'raw'＝ok を持たない応答の error だけ失敗にする（入居者マスタの apiPostRaw と同じ）、'json'＝そのまま返す
   * ・スイッチが入の間は、ログインしていない・届かない時に Google へ流さない（体重の切り替えと同じ決まり） */
  var WRITE_MS = 90000;
  function parseAs(d, how) {
    if (!d || typeof d !== 'object') throw fail('応答が不正です', 'bad');
    if (how === 'throw' && d.error) throw new Error(d.error);
    if (how === 'raw' && d.ok === undefined && d.error) throw new Error(d.error);
    return d;
  }
  async function postWrite(body, io) {
    var A = await (io && io.auth ? io.auth() : loadAuth());
    if (!A) throw fail('ログインの部品を読み込めませんでした。ページを読み込み直してください。', 'noauth');
    var st = await A.check();
    if (!st || st.status !== A.STATUS.OK) throw fail('この端末はログインしていません。ログインしてから保存してください。', 'signed_out');
    var send = {};
    Object.keys(body).forEach(function (k) { if (k !== 'token') send[k] = body[k]; });
    var call = A.client().functions.invoke('res-write', { body: send });
    var r = await Promise.race([call, new Promise(function (ok) { setTimeout(function () { ok({ timeout: true }); }, WRITE_MS); })]);
    if (r && r.timeout) throw fail('新しい保存先の応答がありません（時間切れ）。保存されたか、画面を開き直して確かめてください。', 'timeout');
    if (r && r.error) {
      var d = null;
      try { if (r.error.context && typeof r.error.context.json === 'function') d = await r.error.context.json(); } catch (e) { d = null; }
      if (d && typeof d === 'object' && d.error) return d;   // res-write の断り（GAS と同じ {error} の形）
      throw fail('新しい保存先に届きませんでした。保存されたか、画面を開き直して確かめてください。', 'network');
    }
    return r ? r.data : null;
  }
  /* 本番の健康（統合 0088）: 新しい保存先（res-write）への保存の失敗だけを、理由で数える（su-health.js が無ければ何もしない）。
     受け口の断りは印（code）のあるものだけ数える（入居者マスタの GAS と同じ処理が返す競合などの断りは数えない）。答え・投げ方は変えない */
  function health(info) { try { if (root.SUHealth) root.SUHealth.fail('res', info); } catch (e) { /* 数えられなくても止めない */ } }
  /* 保存の口（res-write）を通るが、入居者マスタの中身を変えない読むだけの操作（2026-12-14・本人指示「読み込みの遅さを直す」）。
   * 入居者マスタを開くと、薬の変更候補の一覧（medCand:list）と薬情の見直しの件数（medCand:yjAudit）がこの口を通り、そのたびに
   * Google への写し返し（resMirror）を追加で送っていた（開いた時の追いつきの1回とは別に、もう1〜2回）。写し返しは Google で1本ずつしか
   * 走らない（ほかの写し返し・保存を待たせる）ので、書いていない時は送らない。受け口は中身が変わらない時は何も書かない（res-write の changes）。
   * 職員マスタの写し返し（su-stf.js の WRITE_ACTIONS）と同じ考え方。ここに無い操作は今までどおり送る（迷ったら送る側）。
   * medCand:yjLog は入れない（30日を過ぎた反映記録の行を消すことがある＝中身が変わる・反証レビュー 2026-12-14） */
  var READ_ONLY_OPS = { 'getMedDict': 1, 'medCand:ping': 1, 'medCand:list': 1, 'medCand:yjAudit': 1,
                        'meeting:ping': 1, 'meeting:list': 1, 'meeting:summary': 1 };
  function readOnlyOp(body) {
    try {
      var a = String(body.action);
      var k = (a === 'medCand' || a === 'meeting') ? a + ':' + String(body.op || '') : a;
      return READ_ONLY_OPS[k] === 1;
    } catch (e) { return false; }
  }
  function write(body, gasFn, opts, io) {
    try {
      if (!body || typeof body.action !== 'string' || !switchOn()) return gasFn(body);
    } catch (e) { return gasFn(body); }
    var viaDb = false;
    ahead = null;   // 保存の後の読み直しに、保存の前の名簿の先回りを使わない
    return mode(io).then(function (m) {
      if (m !== 'live') return gasFn(body);
      viaDb = true;
      return postWrite(body, io).then(function (d) {
        if (d && typeof d === 'object' && d.error && typeof d.code === 'string') health({ code: d.code });
        var out = parseAs(d, opts && opts.parse);
        if (!readOnlyOp(body)) mirrorSoon(io);   // 保存できたら、Google へ写し返す（待たない・失敗しても保存の結果は変えない）。読むだけの操作の後は送らない（下の READ_ONLY_OPS）
        return out;
      }, function (e) {
        var c = String(e && e.code || '');
        health(c === 'signed_out' ? { code: 'login' } : c === 'timeout' ? { timeout: true } : c === 'network' ? { network: true } : {});
        throw e;
      });
    }, function (e) {
      // 印を確かめられず保存を送れなかった（スイッチが入の間は Google へ流さない）
      if (!viaDb) { var c = String(e && e.code || ''); health(c === '42501' ? { pg: c } : c === 'signed_out' ? { code: 'login' } : { network: true }); }
      throw e;
    });
  }

  /* ── Google への写し返し（2026-10-29）──
   * 切り替えた後に新しい保存先で保存できたら、入居者マスタの GAS（接続設定 rmaster_cfg の接続先）に resMirror を送る。
   * GAS はログインした人の証明で新しい保存先から「前に写した版より後に変わった分」を読み、Google のシートへ書く（取りこぼしても次で続きから写る）。
   * 送り方は各画面の GAS への保存と同じ（POST・text/plain・redirect:'follow'・res.json()）。合言葉は Google へだけ送る。
   * 1本ずつ送り、送っている間に次の保存があれば、終わった後にもう1回だけ送る。失敗は記録だけ残す（画面には出さない） */
  var mirroring = null, mirrorAgain = false, caughtUp = false;
  function noteErr(where, e) {
    try { if (root.SUErrors && typeof root.SUErrors.note === 'function') root.SUErrors.note('入居者マスタの写し返し: ' + where, e && e.message || e); } catch (x) { /* 記録できなくても止めない */ }
  }
  async function mirrorPost(io) {
    var cfg = null;
    /* 接続先は、管理者が全端末へ配った値（su-devcfg.js・統合 0080）が先、配っていない時だけこの端末の rmaster_cfg */
    try { cfg = io && io.cfg ? io.cfg() : ((root.SUDevCfg && root.SUDevCfg.get('master')) || JSON.parse(localStorage.getItem('rmaster_cfg') || 'null')); } catch (e) { cfg = null; }
    var url = String(cfg && cfg.url || '').trim(), token = String(cfg && cfg.token || '').trim();
    if (!url || !token) return null;   // 接続先の無い端末は送らない（ほかの端末・戻す時の写し返しで追いつく）
    var A = await (io && io.auth ? io.auth() : loadAuth());
    if (!A) return null;
    var s = await A.client().auth.getSession();
    var at = s && s.data && s.data.session && s.data.session.access_token;
    if (!at) return null;
    var f = io && io.fetch ? io.fetch : root.fetch.bind(root);
    var r = await f(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                           body: JSON.stringify({ action: 'resMirror', token: token, accessToken: at }), redirect: 'follow' });
    var j = await r.json();
    /* Google が「ほかの保存が終わるのを待っています」で断った時は記録しない（2026-11-21・不具合の自動報告 reports#13 の原因）。
       GAS は写し返しを1本ずつ（鍵を30秒待って取れなければこの文で断る）。本番では前の写し返しが約5分鍵を持っている間に
       開いた画面の写し返しが断られていた（2026-11-12 18:03 に読み始め 18:07 に済んだ印）。前の写し返しと、ほかの端末・
       1時間ごとの写し返しが同じ所から続きを写すので取りこぼさない。文の違う断り・中身のない失敗は今までどおり記録する */
    if (j && j.ok !== true && /^(Error: )?refused: ほかの保存が終わるのを待っています。/.test(String(j.error || ''))) return j;
    if (!j || j.ok !== true) noteErr('Google が受け付けませんでした', j && j.error);
    else if (j.more === true) mirrorAgain = true;   // 1回で写しきれなかった残りは続けて送る
    return j;
  }
  function mirrorSoon(io) {
    if (mirroring) { mirrorAgain = true; return mirroring; }
    mirroring = mirrorPost(io).catch(function (e) { noteErr('送れませんでした', e); return null; }).then(function (j) {
      mirroring = null;
      if (mirrorAgain) { mirrorAgain = false; return mirrorSoon(io); }
      return j;
    });
    return mirroring;
  }

  /* ── 版数の見張り（2026-11-08・写し返しを止める計画の入居者マスタの順2・代表者の決定 2026-11-07 問い6=A）──
   * 画面の版数の見張り（今までは入居者マスタの GAS の stateRev を聞いていた）を SUResRead.stateRev(Google へ聞く関数, { as, key }) に通す。
   * ・名簿だけを読む画面の入口（officeOnly）と同じ決まり: スイッチ master_live が入・事務所PC（端末の用途が現場でない）・
   *   事務所・管理者としてログイン・データベースの印が「切り替えた後」の時だけ、新しい保存先の版数（res_mode の state_rev・
   *   res_mode_get が返す stateRev）を { ok:true, rev, srev:0 } の形で返す（訪問診療の clinic-write の stateRev と同じ形・数字だけ）。
   *   srev は新しい保存先には無いので 0（入院の印は res_set_hosp が state_rev を進める）
   * ・現場の端末（端末の用途が現場）は、現場のアカウントとしてログインしている時だけ同じ決まりで新しい保存先の版数を返す（2026-11-08 代表者の決定 A）
   * ・それ以外（スイッチが切・ログインしていない・確かめられない・事務所PCの現場のアカウント・現場の端末の事務所・管理者のアカウント・
   *   写しの期間・0036 の前）は、Google へ聞く関数をそのまま呼ぶ（送り方も応答も1バイトも変えない）
   * ・ログインした後に印を読めない・断られた・時間切れは、Google へ流さずに失敗にする（画面は今までの「照会の失敗」として扱う）
   * ・名簿を新しい保存先から読む時（call・officeOnly）は版数を同梱しないので、画面の基準はこの見張りの数だけで決まる
   *   （Google の版数と数え方は同じ向きに進むが同じ数ではないため、読み先が替わった時に1回だけ名簿を読み直す）
   * ・遅れて届いた答えは捨てる（CLAUDE.md §2-5）: 同じ key で後から出した問い合わせがある・出した時と答えの時で端末の用途（現場かどうか）が違う時は失敗にする
   * ・as: 'response'（既定・fetch の応答と同じく json()・text() を持つ）／'json'（読んだ形のまま）。端末には何も残さない */
  var REV_MS = 10000, revSeq = {};
  function revBody(n) {
    var b = { ok: true, rev: n, srev: 0 };
    return { ok: true, status: 200,
             json: function () { return Promise.resolve({ ok: b.ok, rev: b.rev, srev: b.srev }); },
             text: function () { return Promise.resolve(JSON.stringify(b)); } };
  }
  function isFieldDev() { return devRole() === 'field'; }
  /* 2026-11-08 代表者の決定 A: 現場の端末でも、現場のアカウントとしてログインしている時は同じ決まりで新しい保存先の版数を読む
   * （名簿の入口 officeOnly の現場の道と読み先をそろえる。版数は数字だけ）。現場の端末の事務所・管理者のアカウントは今までどおり Google。
   * 出した時と答えの時で端末の用途（現場かどうか）が違えば捨てる */
  function stateRev(gasFn, opts, io) {
    var field;
    try { if (!switchOn()) return gasFn(); field = isFieldDev(); } catch (e) { return gasFn(); }
    var key = String(opts && opts.key || 'page'), as = opts && opts.as === 'json' ? 'json' : 'response';
    var my = (revSeq[key] = (revSeq[key] || 0) + 1);
    var ms = opts && typeof opts.timeoutMs === 'number' ? opts.timeoutMs : REV_MS;
    return Promise.resolve().then(function () { return io && io.auth ? io.auth() : loadAuth(); })
      .then(function (A) { return A ? A.check().then(function (st) { return { A: A, st: st }; }) : null; })
      .catch(function () { return null; })
      .then(function (x) {
        var rl = x && x.st && x.st.status === x.A.STATUS.OK ? x.st.role : '';
        var ok = field ? rl === 'field' : (rl === 'office' || rl === 'admin');
        if (!ok) return gasFn();
        var q =Promise.resolve().then(function () { return x.A.client().rpc('res_mode_get'); });
        var r = Promise.race([q, new Promise(function (done) { setTimeout(function () { done({ timeout: true }); }, ms); })]);
        return r.then(function (d) {
          if (d && d.timeout) throw fail('新しい保存先の版数を読めませんでした（時間切れ）。', 'timeout');
          var c = String(d && d.error && (d.error.code || '') || '');
          if (d && d.error && /PGRST202|42883/.test(c)) return gasFn();   // 0036 の前＝写しの期間と同じ
          if (!d || d.error || !d.data) throw dbErr(d && d.error);
          var m = d.data.mode === 'live' ? 'live' : 'shadow';
          modeCache = m; modeAt = Date.now();   // 名簿の読み取り（call）と同じ印で動く
          if (m !== 'live') return gasFn();
          var n = Number(d.data.stateRev);
          if (typeof d.data.stateRev !== 'number' || !isFinite(n)) throw fail('新しい保存先の版数の形が違います。', 'shape');
          if (my !== revSeq[key] || isFieldDev() !== field) throw fail('遅れて届いた版数を捨てました。', 'stale');
          return as === 'json' ? { ok: true, rev: n, srev: 0 } : revBody(n);
        }, function (e) { throw dbErr(e); });
      });
  }

  /* この端末が「入居者マスタの接続先・合言葉なしで、ログインだけで」入居者マスタを読み書きできるか（2026-11-08 代表者「端末ごとの設定を極限までなくす」）。
   * スイッチ master_live が入・現場の端末でない・ログインが確かめられた（OK）・役割が事務所か管理者・印が「切り替えた後」の5つがそろう時だけ true。
   * それ以外・分からない・時間切れ（8秒）は false（false の時、画面は今までどおり接続先の設定を求める）。
   * 読むだけで、端末には何も書かない（スイッチはこの部品の中にだけ覚える）。受け口へも Google へも送らない。例外は外へ出さない */
  function liveReady(io, opts) {
    try {
      var role = '';
      try { role = String(localStorage.getItem('su_device_role') || ''); } catch (e) { role = ''; }
      if (role === 'field') return Promise.resolve(false);
      var tm = null;
      var late = new Promise(function (ok) { tm = setTimeout(function () { ok(false); }, 8000); });
      var probe = Promise.resolve().then(function () { return refreshFlags(); }).then(function () {
        if (!switchOn()) return false;
        return Promise.resolve().then(function () { return io && io.auth ? io.auth() : loadAuth(); }).then(function (A) {
          if (!A) return false;
          return Promise.resolve().then(function () { return A.check(); }).then(function (st) {
            if (!st || st.status !== (A.STATUS || {}).OK) return false;
            if (st.role !== 'admin' && st.role !== 'office') return false;
            if (opts && opts.roster === true && !modeFresh()) rosterPrime(A, st);   // 起動の確かめの後に読む名簿を、印と同時に先回り（上の rosterPrime）
            return mode(io).then(function (m) { return m === 'live'; });
          });
        });
      }).then(function (v) { return v === true; }, function (e) {
        try { if (root.SUErrors && typeof root.SUErrors.note === 'function') root.SUErrors.note('入居者マスタの新しい保存先: 使える状態', e && e.message || e); } catch (x) { /* 記録できなくても止めない */ }
        return false;
      });
      return Promise.race([probe, late]).then(function (v) { clearTimeout(tm); return v === true; }).then(null, function () { return false; });
    } catch (e) { return Promise.resolve(false); }
  }

  root.SUResRead = { call: call, certs: certs, write: write, mirror: mirrorSoon, stateRev: stateRev, liveReady: liveReady, refreshFlags: refreshFlags, _answer: answer, _toRow: toRow, _gas: GAS, _reset: function () { modeCache = null; modeAt = 0; modeRun = null; rosterRun = null; ahead = null; authLoading = null; ownFlags = null; mirroring = null; mirrorAgain = false; caughtUp = false; revSeq = {}; } };
})(typeof window !== 'undefined' ? window : this);
