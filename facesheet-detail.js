/* ═══════════ 詳細取得（都度取得・キャッシュしない） ═══════════ */
var curRec=null;
/* 要求世代カウンタ。★通信の返る順番は要求順とは限らない。遅れて返った前の方の応答で
   画面を書き換えると、いま開いている方の画面に別人の内容が出る（取り違え）。
   自分の世代が最新でなければ、応答は黙って捨てる。 */
var openSeq=0;
/* 詳細画面の「この方を写真つき一覧で開く」の行き先。番号だけを付ける（形が違えば番号なし＝一覧の先頭で開く）。氏名は付けない（2026-12-06） */
function fsPhoLinkFor_(id){
  var a=$('phoLinkView'); if(!a) return;
  var s=id==null?'':String(id).trim();
  a.setAttribute('href','resident-master.html?view=pho'+(/^[0-9A-Za-z_-]{1,32}$/.test(s)?'&id='+encodeURIComponent(s):''));
}
function openResident(id){
  var seq=++openSeq;
  fsGenoMem_=null;   /* 前の方に届いた家族構成図の絵を捨てる（開き直したら取り直す・統合 0056） */
  if(typeof fsAudForget_==='function') fsAudForget_();   /* 渡す相手は社内用へ戻し、前の方の渡した控えを捨てる（開き直したら1回読む・2026-12-20） */
  showScreen('view');
  saveOpenId(id);   /* 再読み込みでこの方の画面へ戻すための印（利用者Noのみ・sessionStorage） */
  fsPhoLinkFor_(id);   /* 詳細画面の写真つき一覧の入口を、この方の番号つきにする（2026-12-06） */
  /* 一覧から別の方を選んだ時は、前の方のバーを必ず消す（バーが取り違えの元にならないように）。
     マスタから来た直後は boot() が改めて出すので、ここで消して差し支えない。 */
  if(fromMasterActive&&!openingFromMaster)setFromMasterBar('off');
  $('vName').textContent='';$('hlBand').innerHTML='';$('ftabs').innerHTML='';
  $('viewBox').innerHTML='<div class="loading">読み込み中…</div>';
  if(!fsOn_()){$('viewBox').innerHTML='<div class="empty">'+fsNoCfgMsg_()+'</div>';return}
  // 現場タブレットは安全項目のみをサーバから取得（機微情報は端末に届かない）
  var req=isField()?apiGet({action:'getSection',id:id,section:'facesheet_safe'}):apiGet({action:'getResident',id:id});
  /* 薬効辞書（med_dict）も同時に取りに行く（2026-09-24 本人決定・案A）。
     ★本人の画面は辞書を待たずに描く（辞書が遅い・止まっている時に画面ごと待たせない＝レビュー指摘）。
       届くまでは効能欄なしの1列＋画面だけの「読み込み中」、届いたら fsMdPatch_ が欄の中身だけ差し替える。
     ★取れた辞書はこの画面を開いている間だけ控える（毎回取り直さない）。取れなかった時は次に開いた時に取り直す。
     ★現場端末では取らない（薬剤情報は現場に出さない） */
  if(!isField()) fsMdEnsure_(false,false).catch(function(e){
    /* 取れなかった理由は fsMdErr（画面に出す）。その失敗と捨てた古い応答（STALE）は印 fsMdQuiet が付くので記録しない＝接続先の無い端末で開くたびに記録が溜まらない。
       それ以外（欄の差し替えの中の例外など）だけ記録する（2026-12-07 本人指示） */
    if(e&&e.fsMdQuiet) return;
    if(typeof fsCatchNote_==='function') fsCatchNote_('c.mdEnsure.1', e);
  });
  req.then(function(d){
    if(seq!==openSeq)return;                    // 旧要求の応答＝別人の内容なので捨てる
    var rec=isField()?((d&&d.section)||d):((d&&d.record)||d);
    if(!rec||(rec.id==null&&!rec.name))throw new Error('該当データなし');
    curRec=rec; setSync('取得OK','ok'); renderFaceSheet(rec);
    /* 本人確認バーは正本の氏名で更新する（前の方の氏名を残さない） */
    if(fromMasterActive)setFromMasterBar('ok',rec.name,id);
  }).catch(function(e){
    if(seq!==openSeq)return;                    // 旧要求の失敗で、いま開いている方の画面を潰さない
    /* ★「該当データなし」の時だけ印を忘れる。通信失敗では忘れない
       （電波が悪いだけで、次の再読み込みから復元されなくなるのを防ぐ） */
    if(String((e&&e.message)||'')==='該当データなし') saveOpenId(null);
    setSync('取得失敗','err');$('viewBox').innerHTML='<div class="empty">'+esc(String((e&&e.message)||'')==='該当データなし'?'この方の記録が見つかりませんでした。一覧から選び直してください':fsErrWords_(e,'フェイスシートの取得','取得できませんでした。通信の状態を確かめて、しばらくしてからもう一度開いてください'))+'</div>';
    if(fromMasterActive)setFromMasterBar('fail')});
}

/* ═══════════ 最新体重（体重管理アプリのデータを読むだけ・向こうは一切変更しない） ═══════════
   同一オリジン（th-su.github.io）なので localStorage を直接読める。書き込みは一切しない。
   ★体重の正本は体重管理アプリ。マスタ dataJson の weight は移行時の静的値で古い。
   ★rec.weight は車椅子控除済みの正味体重（weight-record.html が保存時に計算済み）。補正しない。
   ★実装は resident-master.html:521-601 の写し。名寄せ（masterId優先→氏名一致）と
     同姓同名除外の仕様をズラすと別人の体重が付くため、あちらを直したらここも直す。 */
var WTMGR_KEY='wtmgr_v1';
/* 氏名の正規化は weight-record.html の suNormName と同一仕様（空白を除去するだけ） */
function wtNormName(s){ return String(s==null?'':s).replace(/\s+/g,'').trim(); }
/* 最新判定のソートキーも weight-record.html の recDateKey と同一仕様 */
function wtRecKey(r){ return (r.measuredOn||(r.yearMonth?r.yearMonth+'-01':''))+'#'+(r.createdAt||''); }

var _wtRaw=null,_wtCache=null;
function loadWeightSource(){
  var empty={latest:{},midByUid:{},uidByName:{}};
  var db,raw;
  try{
    raw=localStorage.getItem(WTMGR_KEY);
    if(!raw){ _wtRaw=null;_wtCache=null; return empty; }
    if(raw===_wtRaw && _wtCache) return _wtCache;   // 同じ生文字列なら再parseしない
    db=JSON.parse(raw);
  }catch(e){ return empty; }
  if(!db||!Array.isArray(db.residents)||!Array.isArray(db.records)) return empty;

  var midByUid={}, nameCount={}, uidOfName={};
  db.residents.forEach(function(p){
    if(!p||p.id==null) return;
    if(p.masterId!=null&&p.masterId!=='') midByUid[String(p.id)]=String(p.masterId);
    var n=wtNormName(p.name);
    if(n){ nameCount[n]=(nameCount[n]||0)+1; uidOfName[n]=String(p.id); }
  });
  var latest={};
  db.records.forEach(function(rec){
    if(!rec||rec.residentId==null) return;
    /* 体重アプリは数値化に失敗した体重を 0 に丸めて保存する。0kg を最新値として
       拾わないよう、入力バリデーションと同じ 20〜150kg 以外は最新判定から除外する。 */
    var wv=Number(rec.weight);
    if(!isFinite(wv)||wv<20||wv>150) return;
    var uid=String(rec.residentId), k=wtRecKey(rec);
    if(!latest[uid]||k>latest[uid].k) latest[uid]={k:k,weight:wv,on:rec.measuredOn||rec.yearMonth||''};
  });
  /* ★同姓同名が複数いる氏名は名寄せに使わない（別人の体重が付くのを防ぐ） */
  var uidByName={};
  Object.keys(nameCount).forEach(function(n){ if(nameCount[n]===1) uidByName[n]=uidOfName[n]; });
  _wtRaw=raw; _wtCache={latest:latest, midByUid:midByUid, uidByName:uidByName};
  return _wtCache;
}
/* 名簿（su_residents_common の写し）に対して {masterId:{weight,on}} を作る */
function buildWeightIndex(list){
  var idx={}, src=loadWeightSource(), used={};
  // ① masterId 一致（確実な紐付けを優先）
  Object.keys(src.midByUid).forEach(function(uid){
    var w=src.latest[uid], mid=src.midByUid[uid];
    if(!w) return;
    if(!idx[mid]||w.k>idx[mid].k) idx[mid]=w;   // 同じ masterId が2件あれば新しい方
    used[uid]=true;
  });
  /* ★マスタ側の同姓同名も除外する。数えるのは必ず名簿全体（絞り込み後の list ではない） */
  var dup={};
  roster.forEach(function(r){ var n=wtNormName(r.name); if(n) dup[n]=(dup[n]||0)+1; });
  // ② 氏名の正規化一致（体重アプリ側に masterId が無い人向け）
  list.forEach(function(r){
    var mid=String(r.masterId);
    if(idx[mid]) return;
    var n=wtNormName(r.name);
    if(!n||dup[n]!==1) return;          // 名簿側に同名が複数 → 紐づけない
    var uid=src.uidByName[n];
    if(!uid||used[uid]) return;
    var w=src.latest[uid];
    if(w){ idx[mid]=w; used[uid]=true; }
  });
  return idx;
}
/* 表示中の1名分だけ取り出す。該当が無ければ null（＝マスタの静的値にフォールバック）。
   体重アプリ未使用の端末・壊れたJSON・名寄せ不能でも例外を出さず null を返す。 */
function latestWeightOf(masterId){
  if(masterId==null||masterId==='') return null;
  try{
    var idx=buildWeightIndex(roster), k=String(masterId);
    if(!Object.prototype.hasOwnProperty.call(idx,k)) return null;   // 'constructor' 等を拾わない
    var w=idx[k];
    return (w&&typeof w.weight==='number')?w:null;
  }catch(e){ return null; }
}
/* 基本情報の「体重」「BMI」セルを作る。
   体重管理アプリに記録があればそれを正として測定日を添え、BMI も最新体重で計算し直す。
   記録が無い端末・未登録の入居者は従来どおりマスタの静的値（移行時点の値）を出す。 */
function weightCells(r){
  var lw=latestWeightOf(r&&r.id);
  var wVal, wSub, bmi, bSub;
  if(lw){
    var on=lw.on?String(lw.on).slice(0,10):'';
    wVal=lw.weight+' kg';
    wSub=on?('最新 '+on+' 測定'):'体重管理アプリの最新値';
    bmi=calcBMI(r.height,lw.weight);
    bSub=bmi?'最新体重で計算':'';
  }else{
    wVal=r.weight?r.weight+' kg':'';
    wSub=r.weight?'（移行時点）':'';
    bmi=calcBMI(r.height,r.weight);
    bSub=bmi?'（移行時点）':'';
  }
  return {weightCell:cell('体重',wVal,false,wSub), bmiCell:cell('BMI',bmi,false,bSub)};
}

/* ═══════════ 表示ヘルパ ═══════════ */
/* sub は値の出所・測定日など小さな補足（省略時は従来と完全に同じ出力） */
/* cls は任意。印刷で消す欄に 'noprint-cell' を付ける（既存の呼び出しは第5引数なし＝従来どおり） */
function cell(lab,val,big,sub,cls){return'<div class="cell'+(cls?(' '+cls):'')+'"><span class="lab">'+esc(lab)+'</span><span class="val'+(big?' big':'')+'">'+esc(val==null||val===''?'　':val)+'</span>'+
  (sub?'<span class="sub">'+esc(sub)+'</span>':'')+'</div>'}
function full(lab,val){return'<div class="cell" style="border-right:none"><span class="lab">'+esc(lab)+'</span><div class="fulltext">'+esc(val==null||val===''?'　':val)+'</div></div>'}
/* full() と同じ長文セルだが【右の仕切り線を残す】版。横に2つ以上並べる時、最後以外はこちらを使う
   （full() を並べると縦罫線が消え、入居者マスタと見た目が食い違う。2026-08-15 レビュー指摘） */
function fcell(lab,val){return'<div class="cell"><span class="lab">'+esc(lab)+'</span><div class="fulltext">'+esc(val==null||val===''?'　':val)+'</div></div>'}
/* ── 薬剤情報（定期）を「薬剤｜効果・効能」の2列で描く（2026-08-11 追加）──
   効能は表示のたびに引き直す【参考表示】で、保存はしない。
   ★2026-09-24 本人決定（案A）: 効能の正本を med_dict（薬剤師確認）へ一本化した。
     引き方は MedsEffect.resolveLines の1本だけ（入居者マスタの詳細画面・A3と同じ）。
     med_dict に無い薬だけ予備辞書（meds-effect-dict.js）で埋め、＊（未確認）を付ける。
   入居者マスタの medsRegularCell と同じ判断で、次のどれかなら従来どおり1列で出す:
     ①部品が古い・読めない ②薬剤情報が空 ③1行も引けなかった ④行数がずれた
     ⑤med_dict を取れていない（本人決定 Q1: 予備辞書だけで埋めない。画面にだけ理由を出す）
   ★行数がずれたまま並べると【別の薬の効能が並ぶ】ため、必ず1列へ戻す。 */
/* med_dict の控え（この画面を開いている間だけメモリに持つ。端末には保存しない＝本人決定 Q1）。
   ★現場端末では取らない（薬剤情報は SAFE_FIELDS に無い＝現場には出さない）。 */
var fsMdMap=null, fsMdLoading=false, fsMdErr='';
var FS_MARK_NOTE='＊＝薬剤師が未確認の効能';   /* 入居者マスタの MEDS_MARK_NOTE と同じ文言 */
function fsMedsFxOk_(){
  return typeof MedsEffect!=='undefined' && typeof MedsEffect.resolveLines==='function'
    && typeof MedsEffect.key==='function';
}
/* med_dict を取る。成功なら key(name) → 行 の表を返す。retry=true は通常のやり直し付き（印刷の待ち）。 */
function fsMdFetch_(retry){
  if(isField()) return Promise.reject(new Error('FIELD'));
  if(!fsMedsFxOk_()) return Promise.reject(new Error('薬効辞書の部品が古いか読み込めていません。ページを再読み込みしてください'));
  if(!CFG.url) return Promise.reject(new Error(fsNoCfgMsg_(true)));   /* 薬効辞書は Google だけ（ログインだけで使える端末でも、今までと同じ「接続先が未設定」・2026-11-08） */
  return (retry?apiGetRetry:apiGet)({action:'getMedDict'},30000).then(function(d){
    /* ★0件は正常（まだ1件も登録していない）。空とエラーを混同しない */
    var rows=(d&&d.rows)||[], map=Object.create(null);
    for(var i=0;i<rows.length;i++){ var k=MedsEffect.key(rows[i]&&rows[i].name); if(k) map[k]=rows[i]; }
    return map;
  }).catch(function(e){
    /* ★GASが古い版だと「不明なaction」。何度押しても直らないので、原因が分かる文言にする */
    var m=String((e&&e.message)||e||'');
    if(/不明なaction/.test(m)){ fsNote_('薬効辞書の取得', e);
      throw new Error('薬効辞書はまだ使えません（入居者マスタの Google の受け口を新しい版に替える必要があります。管理者へ知らせてください）'); }
    throw new Error(fsErrWords_(e,'薬効辞書の取得','薬効辞書を取得できませんでした。通信の状態を確かめて、しばらくしてからもう一度お試しください'));
  });
}
/* 控えを用意する（入居者マスタの mdLoad_ と同じ作り）。取得中なら相乗りする。
   ★retry=true の呼び出し（印刷の待ち）は、進行中の取得がやり直し無しで落ちた時にやり直し付きで取り直す。
   ★fsMdGen は取得の世代。現場端末へ切り替わったら進め、それより前の応答は捨てる（控えを埋め直させない）。
   ★届いたら（成否どちらでも）いま開いている方の欄だけ差し替える（fsMdPatch_ が data-meds-id で確かめる）。 */
var fsMdPromise=null, fsMdPromiseRetry=false, fsMdGen=0;
/* 想定どおりの断り（現場の端末・捨てた古い応答 STALE・取れなかった理由を画面に出した失敗）の例外に印を付ける。
   先取りの受け口はこの印の無い例外（欄の差し替えの中の例外など）だけを記録する。共有の fsMdErr を後から読まないので、
   受け口が走る順に左右されない（2026-12-07 反証レビュー指摘） */
function fsMdQuiet_(e){ if(e&&typeof e==='object'&&Object.isExtensible(e)) e.fsMdQuiet=true; return e; }
function fsMdEnsure_(force, retry){
  if(fsMdPromise){
    if(!retry||fsMdPromiseRetry) return fsMdPromise;
    return fsMdPromise.catch(function(){ return fsMdEnsure_(false,true); });
  }
  if(fsMdMap&&!force) return Promise.resolve(fsMdMap);
  if(isField()) return Promise.reject(fsMdQuiet_(new Error('FIELD')));
  var gen=fsMdGen;
  fsMdLoading=true; fsMdErr=''; fsMdPromiseRetry=!!retry;
  fsMdPatch_();
  var p=fsMdFetch_(retry).then(function(map){
    if(gen!==fsMdGen) throw fsMdQuiet_(new Error('STALE'));
    fsMdMap=map; fsMdErr='';
  },function(e){
    if(gen!==fsMdGen) throw fsMdQuiet_(new Error('STALE'));
    fsMdErr=String((e&&e.message)||'');
  }).then(function(){
    fsMdLoading=false; fsMdPromise=null;
    fsMdPatch_();
    if(!fsMdMap) throw fsMdQuiet_(new Error(fsMdErr||'薬効辞書を取得できませんでした'));
    return fsMdMap;
  });
  fsMdPromise=p;
  return p;
}
/* セルの【中身だけ】を返す（2026-08-12 分離）。呼び出し側が幅を決めた枠へ入れられるようにする。
   1列へ戻す条件に当たった時は、従来と同じ「見出し＋本文」を返す。 */
function fullMedsBody(lab,val){
  var plain = '<span class="lab">'+esc(lab)+'</span><div class="fulltext">'+esc(String(val==null?'':val)||'　')+'</div>';
  var raw = String(val == null ? '' : val);
  if(!raw.trim()) return plain;
  /* ① 部品が古い。★1列で出し、理由は画面だけ（紙には足さない） */
  if(!fsMedsFxOk_()) return plain+(isField()?'':'<div class="meds-note" role="status">'+esc('薬効辞書の部品が古いため効能欄を省略しています（再読み込みしてください）')+'</div>');
  if(!fsMdMap){
    /* ⑤ ★紙には何も足さない（理由は画面だけ・meds-note は印刷で消える） */
    if(isField()) return plain;
    var why = fsMdLoading ? '薬効辞書を読み込み中…'
      : ('薬効辞書を読み込めないため効能欄を省略しています'+(fsMdErr?('（'+fsMdErr+'）'):''));
    return plain+'<div class="meds-note" role="status">'+esc(why)+'</div>';
  }
  var lines, effs;
  try{
    lines = raw.replace(/\r\n/g,'\n').split('\n');
    effs  = MedsEffect.resolveLines(raw, fsMdMap);
  }catch(e){ return plain; }
  if(!Array.isArray(effs) || effs.length !== lines.length) return plain;
  var hit = false, mark = false;
  for(var k=0;k<effs.length;k++){
    if(effs[k].src==='dict'||effs[k].src==='static') hit = true;
    if(effs[k].mark) mark = true;
  }
  if(!hit) return plain;
  var h = '<div class="meds2">'+
    '<div class="meds2-h">'+esc(lab)+'</div><div class="meds2-h">効果・効能</div>';
  for(var i=0;i<lines.length;i++){
    var t = effs[i].text;
    h += '<div class="meds2-d">'+esc(lines[i]||'　')+'</div>'+
         '<div class="meds2-e">'+((t && t!=='—') ? esc(t+effs[i].mark) : '<span class="meds2-na">—</span>')+'</div>';
  }
  /* ＊の凡例は列見出しに書かず、表の下の脚注に置く（2026-09-24 本人決定）。＊が無ければ出さない */
  return h+'</div>'+(mark?('<div class="meds2-ft">'+esc(FS_MARK_NOTE)+'</div>'):'');
}
/* med_dict が後から届いた時（印刷前の再試行）に、薬剤情報の欄の【中身だけ】を差し替える。
   ★同じ欄が「医療・服薬」タブと「全体」タブの2箇所に出るので全部を書き換える（patchDayUse と同じ）。
   ★data-meds-id が一致する欄だけ（別の方の欄へ書かない）。 */
function fsMdPatch_(){
  if(!curRec||curRec.id==null) return;
  var key=String(curRec.id);
  Array.prototype.forEach.call(document.querySelectorAll('#viewBox .meds-reg'),function(c){
    if(c.getAttribute('data-meds-id')===key) c.innerHTML=fullMedsBody('薬剤情報（定期）',curRec.medsRegular);
  });
}
function sec(lbl,body){return'<div class="sec"><div class="sec-lbl">'+esc(lbl)+'</div><div class="sec-body">'+body+'</div></div>'}
/* 様式に置き換えた「元の記載」。入居者マスタと同じ内容を、こちらでも画面だけに出す。
   ★出さないと、様式へ写し終えるまで治療中の病気などがこの帳票から丸ごと消える
     （フェイスシートは独立した帳票なので「マスタを開けば見られる」では埋まらない）。
   ★事務所ビュー専用。現場タブレットには元から値が来ない（安全情報に無い）。 */
var BF_LEGACY_KEYS=[['currentDiseases','治療中の病気'],['mobility','移動'],['excretion','排泄'],
  ['bath','入浴'],['medMgmt','服薬 管理方法'],['medAssist','服薬介助'],['problemBehavior','問題行動 等']];
/* デイ利用日（旧 dayUse）を1行に畳む。2026-08-19 に入力欄を廃止した（表示は3枚の紙とも
   週間計画から出すようになったため・管理者の裁定＝案②）。
   ★曜日→時間帯のオブジェクトなので BF_LEGACY_KEYS（文字列キーの表）には入れられない。
   ★元の値は書き換えない。移行前の記載は「人が元の記載を確かめるためのもの」なので、
     見た目のために改行を「/」へ潰す以外は1文字も触らない。 */
function bfLegacyDayUse(d){
  d=(d&&typeof d==='object'&&!Array.isArray(d))?d:{};
  return DAYUSE_KEYS.map(function(p){
    /* 元データは「9-」で改行して「16」と続く【縦書き】（旧スプレッドシート由来・実測）。
       ハイフンで切れている改行は詰めて 9-16 に戻し、それ以外の改行は「/」で区切る
       （2つの時間帯が並んでいる時に 9-1315-17 のような読めない文字列にしないため）。 */
    var v=bfStr(d[p[0]]).split(/\s*\n\s*/).reduce(function(a,x){
      if(!a)return x;
      return a+((/-$/.test(a)||/^-/.test(x))?'':'/')+x;
    },'');
    return v?(p[1]+' '+v):'';
  }).filter(String).join('　');
}
function bfLegacy(r){
  r=r||{};
  var out=BF_LEGACY_KEYS.map(function(p){ return {label:p[1], value:bfStr(r[p[0]])}; })
                        .filter(function(x){ return x.value!==''; });
  var du=bfLegacyDayUse(r.dayUse);
  if(du)out.push({label:'デイ利用日', value:du});
  return out;
}
function bfLegacySec(r){
  if(isField()) return '';
  var list=bfLegacy(r);
  if(!list.length) return '';
  return '<div class="sec sec-bflegacy"><div class="sec-lbl">移行前の記載</div><div class="sec-body">'+
    '<div class="cell" style="border-right:none;background:var(--g0)"><span class="lab">この欄について</span>'+
    '<div class="fulltext">上の様式へ差し替える前の記載です。表示のみ（印刷には出ません）。'+
    '入力は入居者マスタで行います。</div></div>'+
    list.map(function(o,i){
      var last=(i===list.length-1);
      return '<div class="cell" style="border-right:none'+(last?';border-bottom:none':'')+'">'+
             '<span class="lab">'+esc(o.label)+'</span>'+
             '<div class="fulltext bflegacy">'+esc(o.value)+'</div></div>';
    }).join('')+'</div></div>';
}
function sheet(inner){return'<div class="sheet">'+inner+'</div>'}
function logList(arr,withMeta){
  var a=Array.isArray(arr)?arr.slice():[];
  a.sort(function(x,y){return String((y&&y.date)||(y&&y.changedAt)||'').localeCompare(String((x&&x.date)||(x&&x.changedAt)||''))});
  if(!a.length)return'<div class="cell" style="border-right:none;border-bottom:none"><span style="color:var(--g5)">　</span></div>';
  return'<div class="cell" style="border-right:none;border-bottom:none">'+a.map(function(s){
    var d=fmtJDate(s.date||s.changedAt)||s.date||s.changedAt||'';
    var meta=withMeta?[s.doctor,s.clinic].filter(Boolean).join(' / '):'';
    var tag=(s.source==='vma')?' <span style="color:var(--pri-d);font-size: 0.6875rem">[訪問診療]</span>':'';
    /* 1件ごとの「印刷しない」（入居者マスタで指定・2026-08-17）。画面には薄く残して印を付ける
       ＝伏せたのか記録が無いのかを画面で見分けられるようにする */
    var np=!!(s&&s.hide);
    return'<div class="logline'+(np?' nop-row':'')+'"'+(np?' data-nop-row="1"':'')+'><span class="d">'+esc(d)+'</span><span class="t">'+(np?'<span class="nop-mark">🚫 印刷しない</span>':'')+esc(s.text||s.value||'')+(meta?'<br><span style="color:var(--g6);font-size: 0.75rem">'+esc(meta)+'</span>':'')+tag+'</span></div>';
  }).join('')+'</div>';
}
/* ══ 印刷しない欄（2026-08-17 指示）══
   指定の正本は入居者マスタの編集画面（dataJson の printHide）。ここは読んで反映するだけで書かない。
   ★入居者マスタ resident-master.html の PRINT_SECS / printHideSet / applyPrintHide と
     逐語同一にすること（食い違うと、伏せたつもりの欄がこちらの紙にだけ載る）。
   ★現場タブレットには printHide が届かない（安全情報しか送っていない）が、そもそも
     ここで伏せたい要配慮情報は現場へ送られていないので、表示は従来どおりで問題ない。 */
var PRINT_SECS=[
  ['basic','基本情報'],['insurance','保険・制度／連絡先'],['careHist','介護度の変更履歴'],
  ['basicItems','基本事項'],['family','家族情報'],['biz','事業所'],['geno','家族構成図'],
  ['disease','既往歴・サービス'],['meal','食事'],['mind','認知・意思疎通'],
  ['medical','医療情報'],['meds','薬剤情報'],['pastMeds','過去の臨時薬'],['adl','ADL・状態'],
  ['person','嗜好・本人らしさ'],['history','生活歴'],['wishes','意向・人生会議（ACP）'],
  ['support','支援経過'],['supportFree','支援経過（自由記載）'],['medSupport','医療支援経過'],['targetApps','対象']
];
function printHideSet(r){
  var v=r&&r.printHide, out={};
  var arr=(v&&Array.isArray(v.secs))?v.secs:[];
  var known={}; PRINT_SECS.forEach(function(p){known[p[0]]=1});
  arr.forEach(function(k){ if(known[String(k)]) out[String(k)]=true });
  return out;
}
function applyPrintHide(box,r){
  if(!box)return;
  var hid=printHideSet(r), lab2key={};
  PRINT_SECS.forEach(function(p){lab2key[p[1]]=p[0]});
  Array.prototype.forEach.call(box.querySelectorAll('.sec-lbl'),function(lbl){
    var key=lab2key[(lbl.textContent||'').trim()];
    if(!key||!hid[key])return;
    var frame=lbl.parentElement; if(!frame)return;
    frame.setAttribute('data-nop','1');
    var body=frame.querySelector('.sec-body');
    if(body&&!body.querySelector('.nop-tag')){
      var tag=document.createElement('div');
      tag.className='nop-tag';
      tag.textContent='🚫 この欄は印刷しません（画面には出ます）';
      body.insertBefore(tag,body.firstChild);
    }
  });
  /* 事業所と家族構成図は1つの行（.biz-geno-row）に横並びで入っている。
     ・両方を伏せる → 中身が空のまま行の上罫線（border-top）だけが紙に1本残る（実測1px）→ 行ごと外す
     ・事業所だけ伏せる → 右隣（家族構成図）の枠の左罫線が【紙の左内縁】に来て、シート枠のすぐ内側に
       余分な縦線が1本走る（行の高さぶん・実測150px超）→ 見えている先頭の枠の左罫線を紙でだけ消す */
  Array.prototype.forEach.call(box.querySelectorAll('.biz-geno-row'),function(row){
    var lbls=row.querySelectorAll('.sec-lbl');
    if(!lbls.length)return;
    var frames=Array.prototype.map.call(lbls,function(l){return l.parentElement});
    var vis=frames.filter(function(f){return f&&f.getAttribute('data-nop')!=='1'});
    if(!vis.length){ row.setAttribute('data-nop','1'); return }
    /* ★先頭が伏せられた時だけ付ける。伏せていない時に付けると、指定ゼロの方の帳票にも
       クラスが載る（今は見た目が変わらないが、将来の CSS 変更で効きはじめる） */
    if(vis[0]!==frames[0]) vis[0].classList.add('nop-first');
  });
  /* ★再掲の始末。安全情報の帯（詳細画面の先頭）とフェイスシートの「サマリ」は、他の欄の値を
     抜き出して**もう一度**出している。元の欄を伏せてもここに残ると伏せ漏れになる
     （アレルギー・感染症・医療処置は、まさに家族向けの紙から外したい類の情報）。
     由来を data-nop-of に書いておき、その欄が伏せられていれば一緒に紙から外す。 */
  Array.prototype.forEach.call(box.querySelectorAll('[data-nop-of]'),function(el){
    if(hid[el.getAttribute('data-nop-of')]) el.setAttribute('data-nop-row','1');
  });
  /* ★中身が全部伏せられた入れ物は、入れ物ごと外す。
     残すと紙に「空の帯」「空の行」＝罫線と余白だけが出る（安全情報の帯は実測17px）。
     見出し（.sec-lbl）を持たない枠＝安全情報の帯なので、枠そのものも外す。
     見出しを持つ枠（＝欄）は外さない＝欄の存在は残す（伏せたのは中身の再掲だけ）。 */
  var conts=[];
  Array.prototype.forEach.call(box.querySelectorAll('[data-nop-row]'),function(el){
    if(el.parentElement&&conts.indexOf(el.parentElement)<0)conts.push(el.parentElement);
  });
  conts.forEach(function(p){
    if(!p.children.length)return;
    var allHid=Array.prototype.every.call(p.children,function(c){return c.hasAttribute('data-nop-row')});
    if(!allHid)return;
    p.setAttribute('data-nop-row','1');
    var sec=p.closest?p.closest('.sec'):null;
    if(sec&&!sec.querySelector('.sec-lbl'))sec.setAttribute('data-nop','1');
  });
  /* ★行の最後のセルを伏せると、その手前のセルの右罫線が【紙の右端】に縦線として残る（実測）。
     見えている最後のセルの右罫線を紙でだけ消して、従来と同じ見え方に戻す。
     クラスで付けること（style に直接書くと、伏せたセルが見えている画面側の罫線まで変わる）。 */
  /* ★紙で消えるのは printHide だけではない。退去日・ご逝去日・在籍状態・入居期間・退去先には
     元から .noprint-cell が付いている。どちらの理由で消えても同じ穴（右端に罫線が残る）なので
     両方を「紙で消える」とみなす */
  function nopHidden_(c){ return c.hasAttribute('data-nop-row')||c.classList.contains('noprint-cell') }
  Array.prototype.forEach.call(box.querySelectorAll('.row-cells'),function(row){
    var cells=row.querySelectorAll('.cell');
    if(!cells.length||!nopHidden_(cells[cells.length-1]))return;
    for(var i=cells.length-1;i>=0;i--){
      if(!nopHidden_(cells[i])){ cells[i].classList.add('nop-last'); break }
    }
  });
}
/* 再掲セルに「どの欄から来た値か」を書き込む。★ラッパーの div で包まないこと
   （.sec-body 直下の罫線構造が変わる）。
   ★cell() に列幅クラスを渡すと '<div class="cell w-sm"' になる。固定文字列で置換すると
     【何も起きず例外も出ない】＝伏せ漏れに化けるので、クラス付きも拾える正規表現で置換し、
     当たらなかった時は開発中に気づけるよう画面へ出す（値は出さない＝個人情報を残さない）。 */
function nopOf(html,key){
  var s=String(html);
  var out=s.replace(/<div class="(cell[^"]*)"/, '<div class="$1" data-nop-of="'+key+'"');
  if(out===s){ try{ toast('⚠ 印刷除外の紐づけに失敗しました（'+key+'）'); }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.printExcludeToast.1', e); } }
  return out;
}
/* ═══ 介護度・認定期間の履歴（2026-09-19 管理者指示）═══
   ★入居者マスタ（resident-master.html の renderView）と【同じ規則】で見せること。
     片方だけ直すと、同じ方の同じ記録が、直す画面と外部へ渡す紙で別の順に出る。
   ・認定期間の新しい順。期間の記載が無い行は末尾（落とさない）
   ・いまの認定内容を必ず先頭に出す（表示だけ・保存はしない）
   ・いまと同じ期間の行は「現在」の行にまとめる（同じ期間が2行に見えない） */
var CLH_KEYS=['value','certStart','certEnd','certDate'];
function clhNorm_(v){ return String(v==null?'':v).trim(); }
function clhSame_(a,b){
  if(!a||!b) return false;
  for(var i=0;i<CLH_KEYS.length;i++) if(clhNorm_(a[CLH_KEYS[i]])!==clhNorm_(b[CLH_KEYS[i]])) return false;
  return true;
}
function clhOf_(src){
  if(!src) return {value:'',certStart:'',certEnd:'',certDate:''};
  return {value:clhNorm_(src.careLevel), certStart:clhNorm_(src.careCertStart),
          certEnd:clhNorm_(src.careCertEnd), certDate:clhNorm_(src.certDate)};
}
function clhEmpty_(s){
  for(var i=0;i<CLH_KEYS.length;i++) if(clhNorm_(s[CLH_KEYS[i]])) return false;
  return true;
}
function careHistHtml(r){
  var a=Array.isArray(r&&r.careLevelHistory)?r.careLevelHistory.slice():[];
  if(!a.length)return'<div class="cell" style="border-right:none;border-bottom:none"><span style="color:var(--g5)">　</span></div>';
  var cur=clhOf_(r);
  if(!clhEmpty_(cur)) a=a.filter(function(s){ return !clhSame_(s,cur); });
  a.sort(function(x,y){
    var ax=clhNorm_(x&&x.certStart), bx=clhNorm_(y&&y.certStart);
    if(!ax!==!bx) return ax?-1:1;                 /* 期間のある行が先、無い行は末尾 */
    if(ax!==bx) return bx.localeCompare(ax);
    return clhNorm_(y&&y.changedAt).localeCompare(clhNorm_(x&&x.changedAt));
  });
  if(!clhEmpty_(cur)) a.unshift({value:cur.value, certStart:cur.certStart, certEnd:cur.certEnd,
                                 certDate:cur.certDate, __cur:true});
  return'<div class="cell" style="border-right:none;border-bottom:none">'+a.map(function(s){
    var period=(fmtJDate(s.certStart)||s.certStart||'')+
               (s.certEnd?(' 〜 '+(fmtJDate(s.certEnd)||s.certEnd)):'');
    var sub=s.__cur?'現在'
      :[s.changedAt?('記録 '+(fmtJDate(s.changedAt)||s.changedAt)):'', s.note].filter(Boolean).join(' / ');
    /* 記録した人は画面だけ（紙は変えない・2026-10-10）。sub は丸ごとエスケープされるので外で足す */
    var by=(!s.__cur&&s.changedBy)?'<span class="clh-by" style="color:var(--g6);font-size: 0.75rem"> / 記録した人 '+esc(String(s.changedBy).slice(0,60))+'</span>':'';
    return'<div class="logline"><span class="d">'+esc(period||'（認定期間の記載なし）')+'</span><span class="t"><b>'+esc(s.value||'')+'</b>'+(sub?'<span style="color:var(--g6);font-size: 0.75rem"> 　'+esc(sub)+'</span>':'')+by+'</span></div>';
  }).join('')+'</div>';
}

/* ═══════════ 入居者基本情報（外部様式）── 正規化（resident-master.html から移植） ═══════════
   2026-08-12 管理者の指示で、外部からいただく「入居者基本情報」の様式に合わせた表示に追従させた。
   ★本ファイルは【閲覧専用】。編集フォーム側の部品（bfSet / bfEdit* / bfPrune / BF_FORM_KEYS）と
     「移行前の記載」（bfLegacy）は移植していない。前者は入力欄が無いため、後者はマスタ側だけの
     移行支援表示のため（元の値はマスタの詳細画面で見られる。データはどちらも1バイトも消していない）。
   方針（マスタ側と同一）:
   ・保存済みの新項目があれば【必ずそれを優先】する。旧値からの推定と混ぜない
   ・旧値からの変換は「機械的に確実な分だけ」。曖昧なものは空のままにする
   ・変換は【表示のためだけ】。このアプリは書き込み経路を持たない */
function bfObj(v){ return (v && typeof v==='object' && !Array.isArray(v)) ? v : {}; }
function bfArr(v){ return Array.isArray(v) ? v : []; }
function bfHas(s,re){ return re.test(String(s==null?'':s)); }
function bfStr(v){ return String(v==null?'':v).trim(); }
function bfCount(o){ return Object.keys(bfObj(o)).length; }
/* 自立／見守り／一部介助／全介助 のどれかへ寄せる。判定できなければ '' を返す */
function bfLevelOf(s){
  var t=bfStr(s);
  if(!t) return '';
  if(/全介助|寝たきり/.test(t))            return 'full';
  if(/一部介助|部分介助/.test(t))          return 'part';
  if(/見守り|声かけ|手渡し/.test(t))       return 'watch';
  if(/自立|独歩|自己管理|問題なし/.test(t)) return 'self';
  return '';
}
/* 認知症自立度の表記ゆれを正す。「Ⅲa」と「IIIa」が混在すると様式の表記に揃わない。
   ★文字列【全体】が変換形と一致する時だけ直す。「Ⅲa（H30判定）」のような補足つきは1文字も触らない */
var BF_RANK_ALIAS={'I':'Ⅰ','II':'Ⅱ','III':'Ⅲ','IV':'Ⅳ','Ⅰ':'Ⅰ','Ⅱ':'Ⅱ','Ⅲ':'Ⅲ','Ⅳ':'Ⅳ'};
function bfNormRank(s){
  var t=bfStr(s);
  if(t==='' || BF_DEMENTIA_RANKS.indexOf(t)>0) return t;
  var m=/^([IVⅠⅡⅢⅣ]+)\s*([ab]?)$/i.exec(t);
  if(!m) return t;
  var head=BF_RANK_ALIAS[m[1].toUpperCase()] || BF_RANK_ALIAS[m[1]];
  if(!head) return t;
  var cand=head+(m[2]||'').toLowerCase();
  return BF_DEMENTIA_RANKS.indexOf(cand)>0 ? cand : t;
}
/* 表示用に正規化した1名分を返す（純関数・引数を書き換えない） */
function bfView(r){
  r=r||{};
  var v={};
  v.diseases  = bfArr(r.diseases).filter(function(d){ return d && (bfStr(d.name)||bfStr(d.onset)||bfStr(d.hospital)); });
  v.services  = bfObj(r.services);
  v.bpsd      = bfObj(r.bpsd);
  v.night     = bfObj(r.night);
  /* ★様式を一度でも保存したら、旧データからの推定を【全部止める】。
       止めないと「—（未選択）」に戻した項目が旧自由文から毎回復活し、選び直せない。
       未入力（まだ様式を触っていない）と、明示的に空（人が空にした）を区別する
       ＝multi-device-sync 原則4。 */
  var derive = !r.bfSaved;
  var g = bfObj(r.adlGrid);
  v.adlGrid = { move:    g.move    || (derive ? bfLevelOf(r.mobility)  : ''),
                oral:    g.oral    || '',
                meal:    g.meal    || '',
                bath:    g.bath    || '',
                excrete: g.excrete || (derive ? bfLevelOf(r.excretion) : '') };
  /* 補助チェックは「保存済みが1つでもあれば、それが人の意思」＝推定を足さない */
  v.moveAid = bfObj(r.moveAid);
  if(derive && !bfCount(v.moveAid)){
    v.moveAid={};
    if(bfHas(r.mobility,/歩行器/))        v.moveAid.walker=true;
    if(bfHas(r.mobility,/車椅子|車いす/)) v.moveAid.wheelchair=true;
  }
  v.excreteWay = bfObj(r.excreteWay);
  if(derive && !bfCount(v.excreteWay)){
    v.excreteWay={};
    if(bfHas(r.excretion,/おむつ|オムツ/))  v.excreteWay.diaper=true;
    if(bfHas(r.excretion,/ポータブル|PWC/)) v.excreteWay.pwc=true;
    if(bfHas(r.excretion,/カテーテル/))     v.excreteWay.catheter=true;
  }
  v.bathPlace = bfObj(r.bathPlace);
  if(derive && !bfCount(v.bathPlace)){
    v.bathPlace={};
    if(bfHas(r.bath,/清拭/)) v.bathPlace.wipe=true;   /* 一般浴・機械浴からは場所を決めない */
  }
  v.medLevel   = bfStr(r.medLevel)   || (derive ? (bfLevelOf(r.medAssist)||bfLevelOf(r.medMgmt)) : '');
  /* 薬の有無だけは確実に決まる（定期薬が入っていれば「有」）。ただし保存後は人の入力を尊重する */
  v.medExists  = bfStr(r.medExists)  || (derive && bfStr(r.medsRegular) ? '有' : '');
  v.medContent = bfStr(r.medContent);
  v.commLevel  = bfStr(r.commLevel);            /* 自由文からは推定しない */
  v.dementia   = bfNormRank(r.dementia);        /* 既存キーをそのまま使う（自立度） */
  v.dementiaKnown  = BF_DEMENTIA_RANKS.indexOf(v.dementia) > 0;
  v.dementiaExists = bfStr(r.dementiaExists) || (derive && (v.dementia||bfStr(r.dementiaType)) ? '有' : '');
  v.bedriddenRank      = bfStr(r.bedriddenRank);
  v.shortMemory        = bfStr(r.shortMemory);
  v.decisionAbility    = bfStr(r.decisionAbility);
  v.communicateAbility = bfStr(r.communicateAbility);
  /* ★睡眠薬の【薬剤名】は night の中に入れない。night は現場タブレットの安全情報に
       含める（夜勤の判断に要る）が、getSection はオブジェクトを丸ごと返すため、
       中に薬剤名を置くと現場端末へ実処方が渡ってしまう（安全情報は「服薬の薬剤名は含めない」契約）。
       トップレベルの別キーにして、SAFE_FIELDS に入れないことで確実に止める。 */
  v.nightSleepMed = bfStr(r.nightSleepMed);
  v.formNote    = bfStr(r.formNote);
  v.infoConsent = !!r.infoConsent;
  return v;
}
/* ── 描画部品（画面＝印刷面で共用。マスタ側と同じ見た目にする） ──
   ★□は固定寸法なので、未チェック時は✓を【出さない】。透明の✓を置くと、画面読み上げと
     コピー＆ペーストで全項目が「✓」になり、チェック済みと区別できなくなる。 */
function bfCk(on,label){
  return '<span class="bfck'+(on?' on':'')+'" role="img" aria-label="'+esc(label)+(on?'（該当）':'（該当なし）')+'">'+
         '<i aria-hidden="true">'+(on?'✓':'')+'</i>'+esc(label)+'</span>';
}
/* 4段階のセルを1行ぶん。選ばれていない段階も枠だけ出す（様式と同じ見え方にする） */
function bfLevelCells(cur){
  return BF_LEVELS.map(function(p){
    return '<td class="bfc">'+(cur===p[0]?'<i class="bfmark">✓</i>':'')+'</td>';
  }).join('');
}
function bfChkList(defs,obj){
  obj=bfObj(obj);
  return defs.map(function(p){ return bfCk(!!obj[p[0]], p[1]); }).join('');
}
/* 補足の自由文（様式の「（　　）」に相当）。空なら1文字も出さない＝行の高さを増やさない */
function bfNote(o){
  var n=bfStr(bfObj(o).note);
  return n ? '<span style="margin-left:2px;font-size:0.875rem">（'+esc(n)+'）</span>' : '';
}
/* 義歯は既存キー denture（無/有/部分義歯/総義歯）をそのまま使う。新しいキーを増やさない */
function bfDenture(v){
  var t=bfStr(v), has=(t!=='' && t!=='無');
  return '<span style="font-size:0.875rem;margin-right:6px">義歯:</span>'+bfCk(has,'有')+bfCk(t==='無','無')+
         ((t==='部分義歯'||t==='総義歯') ? '<span style="font-size:0.875rem">（'+esc(t)+'）</span>' : '');
}

/* ── 様式の表を組み立てる（事務所ビューと現場ビューで共用） ──
   マスタ側は1つの大表だが、本ファイルはカテゴリタブに分かれるため
   「4段階の列を持つ表（ADL・服薬）」と「持たない表（認知・意思疎通）」の2つに分ける。
   行の中身・並びはマスタ側と同じにしてあるので、紙の見え方は原本に揃う。 */
function bfTable(head,subHead,rows){
  return '<table class="bfadl"><thead><tr><th class="bfrow">'+esc(head)+'</th>'+
    BF_LEVELS.map(function(p){return '<th>'+esc(p[1])+'</th>'}).join('')+
    '<th>'+esc(subHead||'')+'</th></tr></thead><tbody>'+rows+'</tbody></table>';
}
/* ※ 4段階の列を持たない表（bfPlainTable）は 2026-08-15 に廃止した。
   認知・意思疎通の行を入居者マスタと同じくADLの大表へ集約したため、呼び出しが無くなった。 */
/* 4段階の列を持つ表に混ぜる行は colspan=5（自立〜全介助＋補足）で1セルにする。
   持たない表では colspan を付けない（付けると罫線が1列ぶん伸びる） */
function bfWideCell(span){ return '<td class="bfsub"'+(span?' colspan="5"':'')+'>'; }
/* ADL 5行（移動・口腔清潔・食事・入浴・排泄）。補足は様式の「（　　）」に相当する部分 */
function bfAdlRows(r,bf){
  var mealTxt=[bfStr(r.mealStaple)?('主食:'+bfStr(r.mealStaple)):'',
               bfStr(r.mealSide)?('副食:'+bfStr(r.mealSide)):'',
               bfStr(r.mealForm),
               (bfStr(r.thickener)&&bfStr(r.thickener)!=='なし')?('とろみ'+bfStr(r.thickener)):''
              ].filter(Boolean).join('　');
  var sub={
    move:    bfChkList(BF_MOVE_AID,bf.moveAid)+bfNote(bf.moveAid),
    oral:    bfDenture(r.denture),
    meal:    mealTxt?('<span style="font-size:0.875rem">食事形態（'+esc(mealTxt)+'）</span>'):'',
    bath:    bfChkList(BF_BATH_PLACE,bf.bathPlace)+bfNote(bf.bathPlace),
    excrete: bfChkList(BF_EXCRETE_WAY,bf.excreteWay)+bfNote(bf.excreteWay)
  };
  return BF_ADL_ROWS.map(function(p){
    return '<tr><th class="bfrow">'+esc(p[1])+'</th>'+bfLevelCells(bf.adlGrid[p[0]])+
           '<td class="bfsub">'+(sub[p[0]]||'')+'</td></tr>';
  }).join('');
}
/* 服薬管理の1行。withContent=false（現場タブレット）では「内容」のチェックを出さない。
   medContent は SAFE_FIELDS に無く必ず空になるため、空の□が「別紙参照ではない」と誤読される。 */
function bfMedRow(bf,withContent){
  return '<tr><th class="bfrow">服薬管理</th>'+bfLevelCells(bf.medLevel)+
    '<td class="bfsub"><span style="font-size:0.875rem;margin-right:6px">薬の有無:</span>'+
      bfCk(bf.medExists==='有','有')+bfCk(bf.medExists==='無','無')+
      (withContent?('<span style="font-size:0.875rem;margin:0 6px 0 8px">内容:</span>'+
        bfCk(bf.medContent==='別紙参照','別紙参照')+
        bfCk(bf.medContent==='薬局へ確認してください','薬局へ確認してください')):'')+
    '</td></tr>';
}
/* コミュニケーション・認知症状等・短期記憶／意思決定／伝達能力（要配慮情報＝事務所のみ）。
   span=true で4段階の列を持つ表（ADLの大表）に混ぜられる＝colspan=5 で1セルにする
   （2026-08-15: 入居者マスタと同じく大表へ集約したため引数を追加。false は従来どおり） */
function bfMindRows(r,bf,span){
  return '<tr><th class="bfrow">コミュニケーション</th>'+bfWideCell(span)+
      bfCk(bf.commLevel==='自立','自立')+bfCk(bf.commLevel==='配慮が必要','配慮が必要')+
      '<span style="font-size:0.875rem">（配慮の内容: '+esc(bfStr(r.commNotes)||'　')+'）</span></td></tr>'+
    '<tr><th class="bfrow">認知症状等</th>'+bfWideCell(span)+
      bfCk(bf.dementiaExists==='無','無')+bfCk(bf.dementiaExists==='有','有')+
      '<span style="font-size:0.875rem;margin-right:14px">認知症自立度: <b>'+esc(bf.dementia||'　')+'</b></span>'+
      '<span style="font-size:0.875rem">・障害高齢者の日常生活自立度: <b>'+esc(bf.bedriddenRank||'　')+'</b></span></td></tr>'+
    '<tr><th class="bfrow">　</th>'+bfWideCell(span)+'<span style="font-size:0.875rem">'+
      '短期記憶 <b>'+esc(bf.shortMemory||'　')+'</b>　／　意思決定 <b>'+esc(bf.decisionAbility||'　')+'</b>'+
      '　／　伝達能力 <b>'+esc(bf.communicateAbility||'　')+'</b></span></td></tr>';
}
/* 行動・心理症状／夜間の状態（どちらも SAFE_FIELDS にあるので現場でも出す） */
function bfBpsdRows(bf,span){
  return '<tr><th class="bfrow">行動・心理症状</th>'+bfWideCell(span)+
      '<div class="bfwrap">'+bfChkList(BF_BPSD,bf.bpsd)+'</div>'+bfNote(bf.bpsd)+'</td></tr>'+
    '<tr><th class="bfrow">夜間の状態</th>'+bfWideCell(span)+
      bfCk(!!bf.night.sleepMed,'睡眠薬使用有')+
      /* 睡眠薬の薬剤名は night の外（nightSleepMed）。現場タブレットには渡らない
         ＝安全情報に入れていないので、field ではここが空になるのが正しい */
      ((bf.night.sleepMed&&bf.nightSleepMed)?'<span style="font-size:0.875rem;margin-right:14px">（'+esc(bf.nightSleepMed)+'）</span>':'')+
      bfChkList(BF_NIGHT,bf.night)+bfNote(bf.night)+'</td></tr>';
}
/* 様式の備考（事務所のみ。formNote は SAFE_FIELDS に無い）。span は bfMindRows と同じ意味 */
function bfNoteRow(bf,span){
  return '<tr><th class="bfrow">備考</th>'+bfWideCell(span)+'<div class="fulltext">'+esc(bf.formNote||'　')+'</div></td></tr>';
}
/* 情報提供の同意（事務所のみ。infoConsent は SAFE_FIELDS に無い） */
function bfConsentLine(bf){
  return '<div style="margin-top:4px;font-size:0.875rem">'+
    bfCk(bf.infoConsent,'この情報を提供することについて、ご本人またはご家族から同意を頂いています。')+'</div>';
}
/* 要配慮情報の塊を現場タブレットで描かないための門番（三重防御の3枚目）。
   ①サーバ（getSection facesheet_safe）②renderFaceSheet の SAFE_FIELDS フィルタ に続き、
   ③描画の入口でも落とす。病名・サービス・備考・同意は SAFE_FIELDS に無く値も来ないが、
   将来この関数を現場ビューから呼んでしまっても要配慮情報が出ないようにしておく。 */
function bfOfficeOnly(html){ return isField()?'':html; }
/* 病名表＋介護保険等サービス利用状況（要配慮情報＝事務所のみ。現場では呼ばない）。
   病名は最低3行の枠を出す（原本と同じ見え方にする） */
function bfDiseaseServiceBody(bf){
  /* 縦3×横2組＝6件（2026-08-15 指示。入居者マスタと同じ形。番号は左列 1..N・右列 N+1..2N） */
  var n=Math.max(3, Math.ceil(bf.diseases.length/2));
  var rows='';
  for(var i=0;i<n;i++){
    var dL=bf.diseases[i]||{}, dR=bf.diseases[i+n]||{};
    rows+='<tr><td class="bfno">'+(i+1)+'</td><td>'+esc(dL.name||'')+'</td>'+
          '<td class="bfonset">'+esc(dL.onset||'')+'</td><td class="bfhosp">'+esc(dL.hospital||'')+'</td>'+
          '<td class="bfno bfmid">'+(i+1+n)+'</td><td>'+esc(dR.name||'')+'</td>'+
          '<td class="bfonset">'+esc(dR.onset||'')+'</td><td class="bfhosp">'+esc(dR.hospital||'')+'</td></tr>';
  }
  return '<div class="cell" style="border-right:none">'+
      /* 見出しは「既往歴」（2026-08-15 指示。入居者マスタと表記を揃える。データのキーは diseases のまま） */
      '<table class="bfdis"><thead><tr><th class="bfno"></th><th>既往歴</th>'+
      '<th class="bfonset">発症時期</th><th class="bfhosp">医療機関</th>'+
      '<th class="bfno bfmid"></th><th>既往歴</th>'+
      '<th class="bfonset">発症時期</th><th class="bfhosp">医療機関</th></tr></thead>'+
      '<tbody>'+rows+'</tbody></table>'+
    '</div>'+
    '<div class="cell" style="border-right:none;border-bottom:none">'+
      '<span class="lab">介護保険等サービス利用状況（利用頻度等）</span>'+
      /* ★事業所名はチェックの有無にかかわらず出す（2026-08-15・入居者マスタと同じ扱い）。
         チェックを付け忘れただけで、入力した事業所名が画面からも紙からも消えるのを防ぐ */
      '<div class="bfwrap">'+BF_SERVICES.map(function(p){
        var s=bfObj(bf.services[p[0]]);
        return bfCk(!!s.on, p[1]+(bfStr(s.name)?('（'+bfStr(s.name)+'）'):''));
      }).join('')+'</div>'+
    '</div>';
}

/* ═══════════ 安全ハイライト帯（共通） ═══════════ */
function renderHlBand(r){
  var hl=[];
  /* 入院中は在不在そのものが変わる（配薬・食事・記録の手配に直結）ため先頭に出す。
     現場ロール（安全項目のみ）でも見えるよう SAFE_FIELDS に hospitalized を含めている。
     受信値は !!v で正規化する（文字列 'true' 等が来ても真偽で扱う）。 */
  /* ★data-nop-of は「この値がどの欄から来たか」。その欄を『印刷しない』にした時、
     ここに再掲されたぶんも一緒に紙から外すために要る（伏せ漏れの防止・2026-08-17）。
     ★この帯は #viewBox の【外】にあるので、applyPrintHide を別途この帯にも掛けること
       （掛け忘れると、医療情報を伏せてもアレルギー・感染症・医療処置が紙に残る）。
     入院中だけは欄に属さない状態表示なので付けない＝伏せ指定では消えない。 */
  /* data-fs-aud-part は描いても何も効かない印。ご家族用の紙を刷る間だけ、この札を外す（fs-aud-calc.js・本人指示 2026-12-20） */
  if(!!r.hospitalized)hl.push('<span class="hlchip hl-warn hosp-y" data-fs-aud-part="hosp">🏥 入院中</span>');
  if(r.preferredName)hl.push('<span class="hlchip hl-info" data-nop-of="mind">🙂 呼称: '+esc(r.preferredName)+'</span>');
  if(r.allergy)hl.push('<span class="hlchip hl-danger" data-nop-of="medical">⚠ アレルギー: '+esc(r.allergy)+'</span>');
  if(r.infections)hl.push('<span class="hlchip hl-danger" data-nop-of="medical">⚠ 感染症: '+esc(r.infections)+'</span>');
  if(r.medicalCare)hl.push('<span class="hlchip hl-warn" data-nop-of="medical">＋ 医療処置: '+esc(r.medicalCare)+'</span>');
  if(r.mealForm||r.thickener)hl.push('<span class="hlchip hl-info" data-nop-of="meal">🍚 食事: '+esc([r.mealForm,r.thickener?('とろみ'+r.thickener):''].filter(Boolean).join(' / '))+'</span>');
  if(r.careHints)hl.push('<span class="hlchip hl-warn" data-nop-of="mind">💡 対応のコツあり</span>');
  $('hlBand').innerHTML=hl.length?'<div class="hlband" role="group" aria-label="安全上の注意">'+hl.join('')+'</div>':'';
}

/* ═══════════ フェイスシート描画 ═══════════ */
/* ★以下は resident-master.html からの【逐語コピー】。1文字も変えないこと（機械照合あり:
   gas/tests/printhide_test.js）。食い違うと、同じ方の詳細画面とフェイスシートで別の
   デイ利用日が出る。関数名の a4 接頭辞は入居者マスタのA4様式で作ったことに由来する
   （このファイルにA4様式は無いが、逐語同一を保つため名前は変えない）。 */
/* ═════════ デイ利用（週間計画 care_schedule_v2 の読み取り専用参照）2026-08-19 指示 ═════════
   A4様式の右上に「月〜土 × 利用時間帯」を出すため、入居者マスタが【統合GAS】
   （週間計画・ワースケ・シフト共通のGAS）の読み手として新しく加わる。
   ★書き込みは一切しない。localStorage にも書かない（su_sync_common は読むだけ）。
     データ契約は .claude/rules/data-contracts.md §2 に追記済み。
   ★通所（デイ）の予定の正本は care_schedule_v2 のみ（§5・§6-⑧）。マスタ側の dayUse は
     移行時の旧スプレッドシート由来の手書き値で、実測で現在値と食い違う。ここでは使わない。
   ★取得できない時は【空欄のまま刷る】。古い値で埋めない。空欄になったことは画面に出して知らせる。 */
var A4_DOW_JA=['月','火','水','木','金','土','日'];  // dayOfWeek 0..6（週間計画・デイ利用表と同じ並び）
/* 通所の営業曜日（施設情報 daycareDays）を dayOfWeek の並びで返す。読み方はデイ利用表の dcrDays_ と同じ決まり
   （「月」〜「日」の1文字の並び・1つでも崩れていれば全部を既定・書いていなければ月〜土）。
   ★記録（a4BuildDayMap）は7曜日を全部持ち、出す時にこの曜日だけを並べる（施設情報が後から読めても描き直しで合う） */
var A4_DC_DAYS_DEFAULT=[0,1,2,3,4,5];
function a4DcDays_(){
  var v=null;
  try{ v=(window.SUFacility&&typeof SUFacility.section==='function')?SUFacility.section('daycareDays'):null; }catch(e){ v=null; /* 捨ててよい: 読めない時は既定の曜日 */ }
  if(!Array.isArray(v)||!v.length||v.length>7)return A4_DC_DAYS_DEFAULT.slice();
  var out=[];
  for(var i=0;i<v.length;i++){
    var d=(typeof v[i]==='string')?A4_DOW_JA.indexOf(v[i].trim()):-1;
    if(d<0||out.indexOf(d)>=0)return A4_DC_DAYS_DEFAULT.slice();
    out.push(d);
  }
  return out.sort(function(a,b){return a-b;});
}
/* 取得結果を使い回す時間。★2026-08-19 に 120秒→10分へ延ばした。週間計画（通所の予定）は
   週単位の予定表で頻繁には変わらないのに、詳細画面を開くたびに取りに行くと
   通信が積み上がる（同じ script.google.com へマスタGASと並ぶため、ブラウザの
   同時接続数も食い合う）。紙に載せる用途では10分の鮮度で十分。 */
var A4_DAY_TTL=600000;
var A4_DAY_FAIL_TTL=30000;                          // 失敗を覚えておく時間（押すたびに待たせない）
var a4DayMap=null;                                  // {at, byMid, byName, dupMid, dupName} ／ null=未取得
var a4DayPromise=null;                              // 取得中の重複起動を防ぐ
var a4DayFailAt=0, a4DayFailMsg='';                 // 直近の失敗（短時間だけ覚える）
function a4NmKey(s){ return String(s==null?'':s).replace(/\s+/g,''); }
/* 統合GASの接続先。デイ利用表・全支援俯瞰と同じ解決順（su_sync_common → ws_settings）。
   ★読む側でもURLの形を確かめる（デイ利用表等には無い上乗せ）。ワースケ・シフトが【書く時】に
     使っている門番と同じ正規表現。この関数は接続先へ合言葉を送るので、localStorage が壊れた・
     別の値が入った時に見ず知らずの URL へ合言葉を渡さないため（所有アプリの門番を迂回しない）。 */
var A4_GAS_RE=/^https:\/\/script\.google\.com\/macros\/s\/.+\/exec/;
function a4SyncTarget(){
  /* 管理者が全端末へ配った接続先（su-devcfg.js・統合 0080）があればそれを先に使う（形の確かめは同じ式） */
  try{ var d=window.SUDevCfg&&window.SUDevCfg.get('ws');
       if(d&&A4_GAS_RE.test(d.url)) return {endpoint:d.url, token:d.token}; }catch(e){ /* 部品が無い・壊れている時は端末の値で動く */ }
  try{ var c=JSON.parse(localStorage.getItem('su_sync_common')||'{}');
       if(c&&A4_GAS_RE.test(String(c.endpoint||'').trim()))
         return {endpoint:String(c.endpoint).trim(), token:String(c.token||'').trim()}; }catch(e){}
  try{ var w=JSON.parse(localStorage.getItem('ws_settings')||'{}');
       if(w&&A4_GAS_RE.test(String(w.endpoint||'').trim()))
         return {endpoint:String(w.endpoint).trim(), token:String(w.token||'').trim()}; }catch(e){}
  return {endpoint:'', token:''};
}
/* 「09:00」→「9」／「13:30」→「13.5」。★端数は嘘をつかず時刻のまま出す（例 9:10）。
   .25/.5/.75 以外を無理に小数へ丸めると、紙の上で実際と違う終了時刻になる。
   ★時・分とも範囲を見る。壊れた値（'30:00' 等）をそのまま紙に出さない唯一の関所。 */
function a4HM(t){
  var p=String(t==null?'':t).split(':');
  if(p.length<2)return'';
  var h=parseInt(p[0],10), m=parseInt(p[1],10);
  if(!isFinite(h)||!isFinite(m)||h<0||h>23||m<0||m>59)return'';
  if(m===0)return String(h);
  if(m===15)return h+'.25';
  if(m===30)return h+'.5';
  if(m===45)return h+'.75';
  return h+':'+(m<10?'0'+m:m);
}
/* 週間計画のDBから「その方の月〜土の通所時間帯」を引ける形に畳む。氏名は突合にのみ使う。
   ★継承キー（toString 等）に当たらないよう素のオブジェクトにしない。 */
function a4BuildDayMap(db){
  /* ★allMid/allName は「週間計画にその方の記録が在るか」だけを見るための索引（2026-09-04 追加）。
     通所の有無を問わず【全員】を入れる。これが無いと
       「週間計画にその方の記録が無い」＝確かめられない  と
       「記録はあるが通所を使っていない」＝本当に利用なし  を区別できず、
     前者まで空欄で刷ってしまう（§12 が明文で禁じた『デイ利用なし』と読まれる状態）。
     ★上の byMid/byName（通所索引）には一切足さない・触らない。あちらへ通所の無い行まで入れると
       重複判定(dupMid/dupName)の対象が広がり、いま ok で引けている方まで unknown へ倒れる。 */
  var out={at:Date.now(), byMid:Object.create(null), byName:Object.create(null),
           dupMid:Object.create(null), dupName:Object.create(null),
           allMid:Object.create(null), allName:Object.create(null),
           dupAllMid:Object.create(null), dupAllName:Object.create(null)};
  /* ★通所索引に入れるのは【営業曜日に】通所の予定がある行だけ（営業曜日でない曜日だけの行は、前の「日曜だけの行」と同じく
     通所の無い行として扱う）。表に出ない曜日の予定で引く行・重複の判定を変えないため（2026-12-08 反証レビュー high）。
     どの営業曜日で組み立てたかを dc に残し、施設情報が変わったら a4EnsureDayMap が取り直す */
  var dc=a4DcDays_(); out.dc=dc.join();
  var res=(db&&Array.isArray(db.residents))?db.residents:[];
  res.forEach(function(r){
    if(!r)return;
    /* 在籍確認用の索引は、通所を1件も持たない方も含めて先に作る（下の early return より前） */
    var mid0=(r.masterId==null||r.masterId==='')?null:String(r.masterId);
    var nk0=a4NmKey(r.name);
    var all={name:String(r.name||''), mid:mid0};
    if(mid0){ if(out.allMid[mid0])out.dupAllMid[mid0]=true; else out.allMid[mid0]=all; }
    if(nk0){ if(out.allName[nk0])out.dupAllName[nk0]=true; else out.allName[nk0]=all; }
    var days=['','','','','','',''], any=false;
    (Array.isArray(r.events)?r.events:[]).forEach(function(ev){
      if(!ev||ev.serviceType!=='daycare')return;
      var d=Number(ev.dayOfWeek);
      if(!(d>=0&&d<7))return;                       // 7曜日とも控える（出すのは営業曜日だけ・a4DcDays_）
      var a=a4HM(ev.startTime), b=a4HM(ev.endTime);
      if(!a||!b)return;
      /* 同じ曜日に複数の通所予定がある方は【両方出す】。1枠しか持たない形にして後勝ちで
         落とすと、紙だけが実際より少ない利用日数に見える（デイ利用表は件数を数えて警告している） */
      var lab=a+'-'+b;
      days[d]=days[d]?(days[d]+'／'+lab):lab;
      if(dc.indexOf(d)>=0)any=true;
    });
    if(!any)return;
    var mid=(r.masterId==null||r.masterId==='')?null:String(r.masterId);
    var rec={name:String(r.name||''), mid:mid, days:days};
    /* ★同じ利用者Noの行が2つある時は【黙って後勝ちにしない】。旧表記の重複行は
       実在しうる（data-contracts §6-⑧）。どちらが正か分からないので「未確認」に倒す */
    if(mid){ if(out.byMid[mid])out.dupMid[mid]=true; else out.byMid[mid]=rec; }
    var nk=a4NmKey(r.name);
    if(nk){ if(out.byName[nk])out.dupName[nk]=true; else out.byName[nk]=rec; }
  });
  return out;
}
/* 取得（必要な時だけ・失敗しても投げない）。返すのは画面に出す注意文（不要なら空文字）。
   ★待ち時間は 25秒＝このアプリの apiGet と同じ。統合GAS も書き込みで LockService を待つので、
     短くすると朝の混雑時に必ず切れて「未確認」の紙になる（2026-08-18 に入居者マスタ側で直した件と同型）。 */
function a4EnsureDayMap(){
  /* ★現場端末では取りに行かない・持っているものも使わない。全利用者の氏名を含む一覧を
     現場のタブレットへ降ろさないため（安全情報に載せていない項目と同じ扱い）。
     ★a4DayFail_ を通す。通さないと a4DayMap も a4DayFailAt も立たないままなので、
       現場画面に欄を出した瞬間に【永久に「取得中…」】になる（3値の unknown にすら倒れない）。 */
  if(getDeviceRole()==='field')return Promise.resolve(a4DayFail_('現場端末ではデイ利用日を表示しません'));
  var now=Date.now(), age;
  /* 組み立てた時と営業曜日（施設情報）が違えば古い控えとして取り直す（施設情報が後から届いた端末） */
  if(a4DayMap&&a4DayMap.dc===a4DcDays_().join()){ age=now-a4DayMap.at; if(age>=0&&age<A4_DAY_TTL)return Promise.resolve(''); }
  if(a4DayPromise)return a4DayPromise;
  /* 直近に失敗したばかりなら押すたびに25秒待たせない（現場を止めない）。覚えるのは30秒だけ＝
     統合GASが復旧すれば自動的に取りに行く */
  if(a4DayFailAt){ age=now-a4DayFailAt; if(age>=0&&age<A4_DAY_FAIL_TTL)return Promise.resolve(a4DayFailMsg); }
  /* ★出した時の世代。応答を待つ間に現場用へ切り替わったら、届いた応答は控えにも失敗の印にも入れない（2026-10-01） */
  var dg=devGen;
  var t=a4SyncTarget();
  /* 週間計画の接続先の無い端末は、新しい保存先から読めた時だけ使う（2026-11-08 代表者「端末ごとの設定を極限までなくす」）。
     読めない時は今までと同じ「接続先が未設定」で、Google へは送らない */
  if(!t.endpoint&&!(window.SUKv&&SUKv.readRouted))return Promise.resolve(a4DayFail_('週間計画の接続先が未設定のため、デイ利用欄は「未確認」で印刷します'));
  /* 統合（2026-09-27）: 週間計画の保存先を Supabase に切り替えた後は、ログインしている端末だけ Supabase から読む。
     スイッチが切・未ログイン・失敗の時は null＝今までどおり Google（写し返しで最新）。読むだけ。 */
  var viaKv=(window.SUKv&&SUKv.readRouted)?SUKv.readRouted({action:'get', key:'care_schedule_v2'}):Promise.resolve(null);
  a4DayPromise=viaKv.then(function(v){
      if(v) return JSON.stringify(v);
      if(!t.endpoint) throw new Error('A4_NO_EP');
      return fetchWithTimeout(t.endpoint,{method:'POST',
        headers:{'Content-Type':'text/plain;charset=utf-8'},
        body:JSON.stringify({action:'get', key:'care_schedule_v2', token:t.token})},25000)
        .then(function(r){ return r.text(); });
    })
    .then(function(txt){
      if(dg!==devGen) return '';   // 切り替え後に届いた応答（a4DayMap に入れない）
      var j=JSON.parse(txt);
      /* ★空の名簿は成功として扱わない。全員ぶん空欄の紙は「誰もデイを使っていない」と読まれる
         （名簿取得の emptyGuarded と同じ作法・multi-device-sync 原則4） */
      if(!j||!j.ok||!j.data||!Array.isArray(j.data.residents)||!j.data.residents.length)
        throw new Error(String((j&&j.error)||'応答が不正です'));
      a4DayMap=a4BuildDayMap(j.data); a4DayFailAt=0; a4DayFailMsg='';
      /* 画面ごとの後処理（入居者マスタは収支の見通しの報酬マスタを同じ応答から持つ・無い画面は何もしない・2026-11-11） */
      if(typeof a4OnDayData_==='function') a4OnDayData_(j.data);
      return '';
    })
    .catch(function(e){ if(dg!==devGen) return ''; if(e&&e.message==='A4_NO_EP') return a4DayFail_('週間計画の接続先が未設定のため、デイ利用欄は「未確認」で印刷します'); return a4DayFail_('週間計画を取得できなかったため、デイ利用欄は「未確認」で印刷します'); })
    /* ★切り替え後に始まった新しい取得の印（a4DayPromise）を、古い応答が消さないように世代を見る */
    .then(function(msg){ if(dg===devGen) a4DayPromise=null; return msg; });
  return a4DayPromise;
}
function a4DayFail_(msg){ a4DayFailAt=Date.now(); a4DayFailMsg=msg; return msg; }
/* その方の月〜土を返す。★戻り値は必ず3値の state を持つ:
     'ok'      … 通所予定が引けた（days に入る）
     'none'    … 週間計画は取れていて、その方に通所予定が無い＝【本当に利用なし】
     'unknown' … 確かめられなかった（未取得／氏名が食い違う／絞り込めない／重複行）
   ★'none' と 'unknown' を必ず分ける。どちらも空欄で刷ると、週3回通っている方の紙が
     「デイ利用なし」と読まれる。この様式は救急搬送先・処方と同じ紙で外部へ渡すので、
     printHide の「伏せたセルは空欄にせず、セルごと外す（空欄は誤った安心に変わる）」と同じ考え方。
   ★利用者Noで引いた後も氏名を突き合わせる（data-contracts §6-⑨ の不変条件2）。 */
function a4DaysFor(r){
  /* ★why は「なぜ確かめられなかったか」。人が次に取るべき行動が違うので画面で出し分ける
     （取得し直す／週間計画にその方を作る／氏名を揃える）。 */
  var UNK=function(why){ return {state:'unknown', days:null, why:why}; };
  if(!a4DayMap||!r)return UNK('fetch');
  var nk=a4NmKey(r.name);
  if(r.id!=null&&r.id!==''){
    var key=String(r.id);
    if(a4DayMap.dupMid[key])return UNK('name');     // 同じ利用者Noの行が2つ＝どちらか分からない
    var rec=a4DayMap.byMid[key];
    if(rec)return (nk&&a4NmKey(rec.name)===nk)?{state:'ok', days:rec.days}:UNK('name');
  }
  if(!nk)return UNK('name');                         // 氏名が無ければ確かめようがない
  if(a4DayMap.dupName[nk])return UNK('name');        // 同姓同名は引かない
  var byNm=a4DayMap.byName[nk];
  /* ★利用者Noを持つ記録は氏名では拾わない。その記録は【別の方】に束縛済みで、拾うと
     利用者Noの違う方の紙に他人の通所日が載る（§6-⑨ の「食い違いが確定した」状態）。 */
  if(byNm)return (byNm.mid==null)?{state:'ok', days:byNm.days}:UNK('name');
  /* ═══ ここから下は「通所索引で引けなかった」だけ（2026-09-04 追加）═══
     空欄（＝デイ利用なし）で刷ってよいのは、週間計画にその方の記録が【確かに在る】と
     言い切れる時だけ。言い切れないまま空欄にすると、氏名を直した方や利用者Noを持たない
     記録の方の紙が「デイ利用なし」と読まれる。§15 で氏名の一括編集を解禁したため、
     これは机上の話ではなくなった（週間計画には masterId を持たない記録が実在する）。
     ★判定の作法は上の通所索引とまったく同じ＝利用者Noで引いた後も氏名を突き合わせ、
       重複・食い違い・絞り込めない時は【出さない側】へ倒す（§6-⑨ の不変条件2）。 */
  if(r.id!=null&&r.id!==''){
    var akey=String(r.id);
    if(a4DayMap.dupAllMid[akey])return UNK('name');
    var arec=a4DayMap.allMid[akey];
    if(arec)return (a4NmKey(arec.name)===nk)?{state:'none', days:null}:UNK('name');
  }
  if(a4DayMap.dupAllName[nk])return UNK('name');
  var aNm=a4DayMap.allName[nk];
  if(aNm)return (aNm.mid==null)?{state:'none', days:null}:UNK('name');
  return UNK('absent');                              // 週間計画にこの方の記録が無い＝確かめられない
}
/* 「未確認」の理由の文言。★空欄で刷る誤りを塞いだ以上、なぜ確かめられなかったのかまで
   人に見せないと、直しようがないまま「未確認」の紙が出続ける。 */
var A4_UNK_WHY={fetch:'週間計画を取得できませんでした',
                absent:'週間計画にこの方の記録がありません',
                name:'週間計画の氏名と一致しません'};
/* ═══ デイ利用日の表示（詳細画面・フェイスシート・それぞれの印刷で共用）═══
   2026-08-19 の指示で【3枚の紙をすべて週間計画に揃えた】。入居者マスタの dayUse
   （移行時の旧スプレッドシート由来の手書き値）はここでは使わない。
   ★A4様式と同じ3値。「利用なし（空欄）」と「確かめられなかった（未確認）」を必ず区別する。
     空欄で出すと『デイを使っていない方』と読まれるため。
   ★この関数と patchDayUse は resident-master.html と facesheet.html で【逐語同一】にすること。
     食い違うと、同じ方の詳細画面とフェイスシートで別の利用日が出る。 */
function dayUseHtml(r){
  /* まだ取りに行っている最中。終わり次第 patchDayUse が差し替える */
  if(!a4DayMap&&!a4DayFailAt)return '<span class="du-note">取得中…</span>';
  var info=a4DaysFor(r);
  /* ★記号と文字を併記する（色だけで意味を伝えない・介護現場要件4） */
  if(info.state==='unknown')
    return '<span class="du-unk">▲ 未確認</span><span class="du-note">'+
           esc(A4_UNK_WHY[info.why]||A4_UNK_WHY.fetch)+'</span>';
  if(!info.days)return '';
  return a4DcDays_().map(function(d){
    return info.days[d]?('<span>'+esc(A4_DOW_JA[d])+' <b>'+esc(info.days[d])+'</b></span>'):'';
  }).filter(Boolean).join('');
}
/* 取得が終わった後に画面のデイ利用日を差し替える。
   ★フェイスシートは同じ欄を【カテゴリタブと「全体」タブの2箇所】に出すので、必ず全部を書き換える
     （片方だけだと、そのタブから印刷した時だけ古い表示が載る）。
   ★★書き換えるのは data-du-id が一致する欄だけ。呼び出し側の「いま開いている方」の記憶だけに
     頼ると、25秒待っているあいだに別の方が描画された欄へ上書きしてしまう（＝別人のデイ利用日が
     画面と紙に出る）。欄そのものに持ち主を書いておけば、呼び出しを増やしても構造的に起きない。 */
function patchDayUse(r){
  if(!r||r.id==null||r.id==='')return;
  var key=String(r.id);
  var els=document.querySelectorAll('.du-cell');
  if(!els.length)return;
  var html=dayUseHtml(r)||'　';
  Array.prototype.forEach.call(els,function(e){
    if(e.getAttribute('data-du-id')===key)e.innerHTML=html;
  });
}
/* 取得済みで、まだ有効期限内か（＝押しても待たずに済むか）。
   ★「取得しています…」を出すかどうかの判定に使う。a4DayMap の有無だけで見ると、
     期限切れ（120秒）の再取得で【無言のまま最大25秒】待たせることになる。 */
function duFresh(){
  if(!a4DayMap)return false;
  var age=Date.now()-a4DayMap.at;
  return age>=0&&age<A4_DAY_TTL;
}
