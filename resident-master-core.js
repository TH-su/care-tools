/* ═══════════════════════════════════════════════════════════════
   入居者マスタ / 管理アプリ
   - 保存先: Google スプレッドシート + GAS Web App（トークン認証）
   - 機微情報（医療・家族連絡先等）は localStorage に保存しない
   - 一覧/検索用の roster（id/氏名/ふりがな/居室/介護度）のみ端末キャッシュ
   - 描画は全て esc() でエスケープ（XSS防止）。保存はホワイトリスト方式
   ─ 他アプリ連携用 API（GAS）─
     POST {action:'getRoster', token[, since]}       → 軽量リスト
     POST {action:'getResident', token, id}          → 個人フル
     POST {action:'getSection', token, id, section:'medical'}
       ↑読み取り3つは POST 本文で受ける（合言葉を URL に載せない。GET の読み取りは閉じた・2026-10-17 コメントを実態に合わせた）
     POST {action:'saveResident', token, record}    → upsert
     POST {action:'setState', token, id, hospitalized, src} → 入院中フラグだけを部分更新
     GET  ?action=stateRev（トークン不要）           → {ok:true,rev:N,srev:M} 版数のみ（追い読み用・個人情報ゼロ）
                                                       rev=自GASの状態版数／srev=排泄記録GASが書いた時刻(meta!A1)
   ═══════════════════════════════════════════════════════════════ */

/* ── 設定（端末ローカル。機微情報ではない） ── */
var CFG_KEY='rmaster_cfg';
var ROSTER_KEY='rmaster_roster'; // 一覧・検索用のキャッシュ（氏名・居室・介護度・生年月日・身長）。
                                 // 病名・処方・家族連絡先などは保存しない。事務所端末専用。
var CFG={url:'', token:'', vmaUrl:''};
(function loadCfg(){try{var s=localStorage.getItem(CFG_KEY);if(s){var o=JSON.parse(s);CFG.url=o.url||'';CFG.token=o.token||'';CFG.vmaUrl=o.vmaUrl||''}}catch(e){}})();
/* 使う接続先: 管理者が全端末へ配った値（su-devcfg.js・統合 0080）が先、配っていない時だけこの端末の値。
   設定の窓の入力欄に出すのは端末の値だけ（配った合言葉は画面に出さない）。訪問診療の URL（vmaUrl）は配らない */
function rmLocalCfg_(){try{var o=JSON.parse(localStorage.getItem(CFG_KEY)||'{}');return{url:String((o&&o.url)||''),token:String((o&&o.token)||'')}}catch(e){return{url:'',token:''}}}
function rmDistCfg_(){try{var d=window.SUDevCfg&&window.SUDevCfg.get('master');if(d)return{url:d.url,token:d.token}}catch(e){ /* 部品が無い・壊れている時は端末の値で動く */ }return null}
(function(){var d=rmDistCfg_();if(d){CFG.url=d.url;CFG.token=d.token}})();
/* 配った値が後から届いた・変わった時は使う接続先を作り直す（設定の窓を開いている間は触らない＝試しの値を上書きしない） */
try{if(window.SUDevCfg)window.SUDevCfg.onChange(function(){var m=document.getElementById('mSync');if(m&&m.classList.contains('on'))return;var o=rmDistCfg_()||rmLocalCfg_();CFG.url=o.url;CFG.token=o.token})}catch(e){ /* 部品が無い・壊れている時は端末の値で動く */ }

/* ── 端末の用途（事務所PC専用ガード。全管理系アプリ共通の同一オリジンキー） ──
   'field'（現場タブレット）の端末では入居者マスタを表示しない（誤操作防止・機微情報の非表示）。
   未設定/'office' は従来どおり全機能。あくまで運用上の誤操作防止であり厳密な認証ではない。 */
var DEVICE_KEY='su_device_role';
function getDeviceRole(){try{return localStorage.getItem(DEVICE_KEY)||'office'}catch(e){return'office'}}
/* ── 最後に直した人（2026-10-10・監査10月版 第2版 入居者マスタ 第2手）──
   保存（saveResident）のたびに updatedBy（誰が）と updatedByAt（その保存の updatedAt）を記録に載せる。GAS は記録を丸ごと
   dataJson に残すので GAS の変更は要らない。★GAS 側の別経路（薬の変更候補の反映など）も updatedAt を進めるため、
   updatedByAt と updatedAt がずれていたら「その後に別の経路で更新された」と出す（直した人を取り違えない）。
   ★誰が＝ログイン中（su-auth で ok）ならメール全体、確かめられない時は「未確認」（2026-10-13）。正本は GAS が証明を確かめた値（master.gs の stampMasterEditor_）。
   起動時・別タブでのログイン/ログアウト・画面に戻った時に取り直し、世代番号で遅れた結果を捨てる。 */
var rmWhoAcct_='', rmWhoGen_=0;
function rmWho_(){ return rmWhoAcct_ || '未確認'; }   // 2026-10-13: ログイン中はメール全体・それ以外は「未確認」（正本は GAS が確かめた値）
function rmWhoLabel_(st){
  if(!st || ['ok','mfa_verify','mfa_enroll'].indexOf(st.status)<0 || !st.email) return '';
  return String(st.email).trim().toLowerCase().slice(0,120);   // 表示名（画面側の名前）は使わない
}
/* ログインの証明（Supabase の access_token）を取り出す（2026-10-13・代表者の依頼）。GAS（master.gs の stampMasterEditor_）が
   Supabase の my_account で確かめ、詳細画面の保存の「最後に直した人」を決める（画面が送った名前は使わない）。
   ログインしていない・取り出せない・3秒で返らない時は ''（GAS は「未確認」と記録する）。証明は端末に控えない */
function rmAccessToken_(){
  if(typeof mcHasLogin_!=='function' || !mcHasLogin_()) return Promise.resolve('');
  var get=msAuthLoad_().then(function(){ return (window.SUAuth && typeof window.SUAuth.client==='function') ? window.SUAuth.client().auth.getSession() : null; })
    .then(function(r){ return (r && r.data && r.data.session && r.data.session.access_token) || ''; })['catch'](function(){ return ''; });
  return Promise.race([get, new Promise(function(ok){ setTimeout(function(){ ok(''); }, 3000); })]);
}
function rmResolveWho_(){
  var gen=++rmWhoGen_;
  if(typeof mcHasLogin_!=='function' || !mcHasLogin_()){ rmWhoAcct_=''; return; }
  msAuthLoad_().then(function(){ return window.SUAuth ? window.SUAuth.check() : null; }).then(function(st){
    if(gen!==rmWhoGen_) return;
    if(!st || st.status==='error') return;   // 確かめられなかった＝前の値のまま
    rmWhoAcct_=rmWhoLabel_(st);
  }).catch(function(){});
}
function rmEditedFmt_(iso){
  var d=new Date(iso); if(isNaN(d.getTime())) return '';
  function p2(n){ return ('0'+n).slice(-2); }
  return d.getFullYear()+'/'+(d.getMonth()+1)+'/'+d.getDate()+' '+p2(d.getHours())+':'+p2(d.getMinutes());
}
function rmEditedHtml_(r){
  if(!r) return '';
  var at=rmEditedFmt_(r.updatedAt), byAt=rmEditedFmt_(r.updatedByAt), by=String(r.updatedBy==null?'':r.updatedBy).trim().slice(0,60);
  if(by && byAt){
    /* ★対象は詳細画面の「保存」だけ。薬の変更候補の反映・一括編集・食形態一覧・訪問診療からの定期薬の更新は
       updatedAt だけを進める（直した人の印は触らない・2026-11-11 から一括編集・食形態一覧・定期薬も進める）ので、
       ここには「その後…」として出る。入院・退院の切り替え（setState）・排泄記録GAS・医療支援経過への転記（setMedLog）は
       updatedAt を進めないので注記で断る（審査の指摘・言い切らない。支援経過の取り込み・介護度の履歴の初期作成も 2026-11-11 から進める）。updatedAt の方が1秒以上新しい時だけ「その後…」を添える */
    var t='詳細画面の「保存」で最後に直した人：'+esc(by)+'（'+esc(byAt)+'）';
    var a=new Date(r.updatedAt).getTime(), b=new Date(r.updatedByAt).getTime();
    if(at && isFinite(a) && isFinite(b) && a-b>=1000) t+='。その後 '+esc(at)+' に、薬の変更候補の反映・一括編集など別の経路で更新されています';
    return '<p class="rm-edited">'+t+'<span class="rm-edited-note">（入院・退院の切り替えや、経過記録の転記など一部の更新は含みません）</span></p>';
  }
  if(at) return '<p class="rm-edited">最後の更新：'+esc(at)+'（誰が直したかの記録はありません）</p>';
  return '';
}
function setDeviceRole(v){
  try{
    localStorage.setItem(DEVICE_KEY,v);
    /* ★現場端末に切り替えたら一覧キャッシュを消す。
       画面は applyDeviceGuard でブロックされるが、キャッシュを残すと
       端末内に氏名・生年月日が残り続けるため。
       ★「開いていた方」の番号も同じ場所で消す（消す責務を2箇所に割らない）。 */
    if(v==='field'){ localStorage.removeItem(ROSTER_KEY); saveOpenId(null); roster=[]; }
  }catch(e){ rmNote_('端末の役割', e); }
}
/* devGen は「現場用へ切り替わった回数」。applyDeviceGuard がブロックした時にだけ進む
   （事務所PCのままなら進まない＝これを見る判定は全部いままでどおりに倒れる）。
   通信を出した時の値を控え、応答が届いた時に違っていたら「切り替えより前に出した通信」として捨てる。
   devBlocked_ は、いまブロック中か（別タブ経由の切り替えを二重に処理しないため）。
   rosterPurged_ は、ブロックで名簿（roster）を空にした後、まだサーバーから取り直していない印。
   立っている間は、空・欠けた名簿から一覧キャッシュと共有名簿を書かない（事務所PCへ戻した直後に、
   切り替え前の応答が届いて共有名簿が0名・1名に縮むのを止める）。事務所PCのまま使っている間は立たない。 */
var devGen=0, devBlocked_=false, rosterPurged_=false;

/* ── 家族構成図（ジェノグラム）連携 ──
   ジェノグラムアプリが保存したサムネイルを、同一オリジンの共有キー su_genograms から読んで
   「家族構成図」欄に出す（画面・印刷とも）。欄クリックでアプリへ遷移し作成/編集。
   キーは2種類: [masterId]（マスタから開いた時）と 'name:'+空白除去した氏名（常に書かれる）。
   ★書き手はジェノグラムアプリのみ。ここは読み取り専用（data-contracts §2）。 */
var SU_GENO_KEY='su_genograms';
var GENOGRAM_APP='genogram.html'; // 家系図アプリのパス（用意でき次第ここを合わせる）
/* 家族構成図のサムネイルを探す。masterId → 氏名 の順に見る（2026-08-12）。
   ★氏名で探す経路が無いと、ジェノグラムアプリを直接開いて作った図が一切出ない
     （書き出しが ?resident= 付きの時しか走らなかったため）。
   ★正規化は空白除去のみ（他アプリの名寄せと同じ作法）。同姓同名は同じ図を指す。

   ★2026-08-13（実害）: masterId のキーに入っている図は、記録側の氏名(rec.name)と必ず突き合わせる。
     ジェノグラムアプリを ?resident=<この方> 付きで開いたまま【別の方の文書】を保存すると、
     その masterId のキーに別人の図が入り、この方の欄に他人の家族構成図が出ていた。
     氏名が食い違う記録・誰のものか確かめられない記録は使わず、氏名キーへ回す。
     ＝「出さない側」へ倒す。別人の家族を出すより、未作成として出す方が安全。 */
function getGenogramRec(id,name){
  try{
    var raw=localStorage.getItem(SU_GENO_KEY); if(!raw)return null;
    var m=JSON.parse(raw); if(!m||typeof m!=='object')return null;
    var nm=String(name==null?'':name).replace(/\s+/g,'');
    var g=m[String(id)];
    if(g&&g.image){
      var rn=String(g.name==null?'':g.name).replace(/\s+/g,'');
      if(!nm||!rn||rn!==nm) g=null;   // 誰の図か確かめられない／別人の図 → 使わない
    }
    if(!(g&&g.image)&&nm) g=m['name:'+nm];
    return (g&&typeof g.image==='string'&&g.image)?{image:g.image,at:String(g.updatedAt==null?'':g.updatedAt)}:null;
  }catch(e){return null}
}
function getGenogram(id,name){
  var g=getGenogramRec(id,name);
  return g?g.image:null;
}
/* ── ほかの端末で描いた家族構成図を出す（統合 0056・代表者の決定 2026-11-03）──
   ★ここから genoPaintBoxes までは入居者マスタ・フェイスシートで【逐語同一】（check/unit/genogram_cloud_test.js が照合する）。
   ログインの控えがある時だけ geno_thumb_get（その方の masterId）を読み、届いた絵の日時が端末の控えより新しい（または端末に無い）時だけ、
   その方の画面の家族構成図の枠の中身を差し替える。読んだ絵は端末に保存しない（メモリだけ）。
   関数が無い（準備前）・ログインなし・断られた時は今までどおり端末の控えだけで出す。 */
/* geno_thumb_get の応答 {data, error} を分ける（純関数）。絵は JPEG の data URL・100万字以下（共通 DB と同じ上限）・日時が読める時だけ ok */
function genoCloudKind(r){
  var e=r&&r.error;
  if(e){
    var c=String(e.code==null?'':e.code);
    if(c==='PGRST202'||c==='42883'||/Could not find the function/.test(String(e.message||''))) return {kind:'nofunc'};
    if(c==='42501'||/^PGRST30[123]$/.test(c)) return {kind:'denied'};   // 権限が無い・ログインの証明が古い
    if(!c) return {kind:'line'};                                       // 届かない（番号の無い失敗）
    return {kind:'fail',code:c.slice(0,20)};
  }
  var d=r?r.data:null;
  if(!d||typeof d!=='object'||d.ok!==true) return (d&&d.error==='badid')?{kind:'empty'}:{kind:'fail',code:(d&&typeof d.error==='string')?d.error.slice(0,20):'shape'};
  if(d.row==null) return {kind:'empty'};
  var w=d.row;
  if(typeof w!=='object'||typeof w.image!=='string'||w.image.indexOf('data:image/jpeg;base64,')!==0||w.image.length>1000000||
     typeof w.at!=='string'||!isFinite(Date.parse(w.at))) return {kind:'fail',code:'shape'};
  return {kind:'ok',row:{image:w.image,at:w.at}};
}
/* 届いた絵で差し替えるか（純関数）。日時は文字列でなく時刻で比べる（端末は +09:00・データベースは +00:00 で返る）。同じ日時・同じ絵は差し替えない */
function genoRemoteWins(local,row){
  if(!row||typeof row.image!=='string'||!row.image) return false;
  var rt=Date.parse(row.at); if(!isFinite(rt)) return false;
  if(!local||!local.image) return true;
  if(local.image===row.image) return false;
  var lt=Date.parse(local.at);
  return !isFinite(lt)||rt>lt;
}
/* geno_thumb_get を1回読む。例外は外に出さない。authLoad はその画面のログインの部品の読み込み */
function genoCloudGet(id,authLoad){
  var has=false;
  try{ for(var i=0;i<localStorage.length;i++) if(/^sb-[a-z0-9]+-auth-token$/.test(localStorage.key(i)||'')){ has=true; break; } }catch(e){ has=false; }
  if(!has||id==null||id==='') return Promise.resolve({kind:'nologin'});
  return Promise.resolve().then(authLoad).then(function(){
    if(!window.SUAuth||typeof window.SUAuth.client!=='function') return {kind:'line'};
    return Promise.resolve(window.SUAuth.client().rpc('geno_thumb_get',{p_resident_id:String(id)})).then(genoCloudKind);
  }).catch(function(){ return {kind:'line'}; });   // 部品を読み込めない（圏外など）＝回線の失敗と同じ扱い
}
/* その方の画面の家族構成図の枠（.geno-box・data-geno がその方）の中身だけを、届いた絵に差し替える。差し替えた枠の数を返す */
function genoPaintBoxes(root,id,name,row){
  if(!root||!genoRemoteWins(getGenogramRec(id,name),row)) return 0;
  var n=0, html='<img class="geno-img" src="'+esc(row.image)+'" alt="家族構成図">';
  Array.prototype.forEach.call(root.querySelectorAll('.geno-box'),function(gb){
    if(gb.getAttribute('data-geno')!==String(id)) return;
    gb.innerHTML=html; n++;
  });
  return n;
}
/* 開いている方の、ほかの端末から届いた家族構成図（{id, row}・メモリだけ。端末には保存しない）。
   同じ方の描き直しでは取り直さずにこれを使う。別の方を開いた時・現場用へ変わった時に捨てる（統合 0056） */
var rmGenoMem_=null;
function rmGenoCloud_(r){
  if(getDeviceRole()==='field'||!r||r.id==null||r.id==='') return;
  var id=String(r.id);
  if(rmGenoMem_&&rmGenoMem_.id===id){ if(rmGenoMem_.row) genoPaintBoxes($('viewBox'),id,r.name,rmGenoMem_.row); return; }
  var mem={id:id,row:null}; rmGenoMem_=mem;
  var dg=devGen;
  genoCloudGet(id,msAuthLoad_).then(function(x){
    /* 出した時と違う方・現場用へ変わった後に届いた応答は捨てる */
    if(dg!==devGen||getDeviceRole()==='field'||rmGenoMem_!==mem||!curResident||String(curResident.id)!==id) return;
    if(x.kind==='fail') rmNote_('geno_thumb_get', x.code);
    if(x.kind!=='ok') return;
    mem.row=x.row;
    genoPaintBoxes($('viewBox'),id,curResident.name,x.row);
  });
}
/* 渡すのは番号だけ。氏名は URL に載せない（家族構成図が共有名簿で引く・代表者の決定 2026-11-13） */
function openGenogram(id){
  if(id==null)return;
  location.href=GENOGRAM_APP+'?resident='+encodeURIComponent(id);
}

/* ── ユーティリティ ── */
function $(id){return document.getElementById(id)}
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
function toast(m){var t=$('toast');t.textContent=m;t.classList.add('on');clearTimeout(toast._t);toast._t=setTimeout(function(){t.classList.remove('on')},2600)}
function setSync(txt,cls){var e=$('syncStatus');e.textContent=txt;e.className='sync'+(cls?(' '+cls):'')}

function todayISO(){var d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function fmtJDate(iso){if(!iso)return'';var p=String(iso).slice(0,10).split('-');if(p.length<3)return iso;return p[0]+'年'+parseInt(p[1],10)+'月'+parseInt(p[2],10)+'日'}
function calcAge(birthISO){if(!birthISO)return'';var b=new Date(birthISO);if(isNaN(b))return'';var n=new Date();var a=n.getFullYear()-b.getFullYear();var m=n.getMonth()-b.getMonth();if(m<0||(m===0&&n.getDate()<b.getDate()))a--;return a>=0&&a<140?a:''}
function calcBMI(h,w){h=parseFloat(h);w=parseFloat(w);if(!h||!w)return'';var b=w/Math.pow(h/100,2);return isFinite(b)?b.toFixed(1):''}
/* ISO(YYYY-MM-DD) を【ローカルの0時】の Date にする。不正なら null。
   new Date('2020-04-01') は UTC 0時になるため、ローカルの「今」と引き算すると時差ぶんずれる */
function csvLocalDate(iso){
  var p=parseIsoDate(iso);
  if(p) return new Date(p.y,p.m-1,p.d);
  var d=new Date(iso);            // 非ISO（旧データの表記ゆれ）は従来どおり解釈する
  return isNaN(d)?null:d;
}
/* 入居期間（日数）。★2026-08-15 修正: 開始日を new Date('YYYY-MM-DD') で作ると UTC 0時になり、
   「今」はローカル時刻なので日本時間の 0〜9時だけ結果が1日少なくなっていた（フェイスシートと
   食い違う）。両方ともローカルの0時基準に揃える。 */
function calcStayDays(adm,dis){if(!adm)return'';var a=csvLocalDate(adm);if(!a)return'';var end=dis?csvLocalDate(dis):new Date();if(!end)return'';var d=Math.floor((end-a)/86400000);return d>=0?d:''}
function copayLabel(v){return v?(String(v).replace(/[^0-9]/g,'')+'割'):''}

/* ── マスタ項目スキーマ（編集フォーム生成・連携の単一定義） ──
   フェイスシート拡張（2026）：施設運用スコープの項目を追加。新項目は全て GAS dataJson に
   自動収容されるためスプレッドシートの列変更は不要。su_residents_common には一切載せない。 */
var SECTIONS={
  /* hospitalized / hospitalizedAt は編集フォームには出さない。詳細画面の「入院/復帰」トグルと
     GAS の setState だけが書き手（多端末で同時に触るため部分更新の専用経路に固定する）。 */
  basic:['gender','birthDate','phone','careLevel','careCertStart','careCertEnd','certDate','copayRate','welfare',
         'insuredNo','insurer','medicalInsurance','disabilityCert','guardianship',
         'admissionDate','dischargeDate','deathDate','height','weight','adl','dementia',
         'hospitalized','hospitalizedAt'],
  careHistory:['careLevelHistory'],
  note:['preAdmission','postDischarge','dischargeTo'],
  family:['family'],
  consents:['consents'],
  office:['careOffice','careManager','careOfficeTel','careOfficeFax','welfareEquip','welfareEquipStaff','welfareEquipTel',
          'serviceManager','prevCareOffice','prevCareManager','dayUse','rhythm'],
  medical:['hospital','doctor','hospitalTel','hospitalFax','emergencyHospital','emergencyHospitalTel','visitDay',
           'pharmacy','pharmacyTel','pharmacyFax',
           'allergy','infections','bloodType','medicalCare','vaccinations','disclosure',
           'currentDiseases','sideEffects','pastHistory','medsRegular','medsNotes','problemBehavior'],
  meds:['medMgmt','medAssist','highRiskMeds','formAdjust','medRefusal','medsPrn','medsPastLog'],
  adl_detail:['swallow','water','excretion','bath','dress','mobility','transfer','bedriddenRank','pressureUlcer','vision','hearing'],
  cognitive:['dementiaType','cogScore','careHints','psychHistory'],
  comm:['preferredName','commMethod','commNotes'],
  meal:['mealStaple','mealSide','mealForm','thickener','denture','mealNote'],
  person:['personality','hobby','foodPref','lifePrefs','smoking','drinking'],
  history:['lifeHistory','values'],
  wishes:['complaint','wishSelf','wishFamily','goal','acp','dnar','strengths'],
  support:['supportLog'],
  medSupport:['medicalSupportLog']
  /* ★入居者基本情報（外部様式）の18項目は、ここにも GAS の SECTIONS にも載せない。
     載せる必要が無い＝どの getSection からも読まれないため（呼ばれているのは
     facesheet_safe と meds_view の2つだけ・2026-08-12 実測）。
     保存は saveResident が dataJson を丸ごと書き、事務所PCの表示は getResident が
     丸ごと返すので、GAS を1行も変えずに新項目が往復する。
     現場タブレット（facesheet_safe の20項目）へは意図的に出さない
     ＝要配慮情報を現場端末のキャッシュに増やさない（personal-info.md）。 */
};
// 現場タブレット（field）で閲覧してよい「安全情報のみ」の正準リスト。
// GAS getSection 'facesheet_safe' と facesheet.html の field 限定ビューが共有する契約。
// 家族連絡先・経済・詳細病歴・服薬詳細は含めない。
// 服薬管理3項目（管理方法・介助度・拒否）は現場ケアに直結するため安全情報に含める（2026-07 決定）。
// hospitalized（入院中の真偽のみ・病名等は含めない）は現場の見落とし防止のため追加（2026-08）。
// この20項目は resident-master.html / facesheet.html / gas master.gs の facesheet_safe の3箇所で一致必須。
// 2026-08-12: 様式化した8項目（要配慮でなく現場のケアに直結するもの）を追加。28項目。
// 2026-10-22（代表者の決定）: 選んだアレルゲン・禁食の符号（allergenTags・forbiddenTags）を追加。30項目。
// ★病名・サービス事業所・備考・同意は含めない（要配慮情報を現場端末に増やさない）。
var SAFE_FIELDS=['name','kana','room','gender','preferredName','allergy','infections','medicalCare',
  'formAdjust','careHints','mealForm','thickener','swallow','denture','mobility','problemBehavior',
  'medMgmt','medAssist','medRefusal','hospitalized',
  'adlGrid','moveAid','excreteWay','bathPlace','medLevel','medExists','bpsd','night',
  'allergenTags','forbiddenTags'];
/* ALG-TAGS-BEGIN ══ アレルゲン・禁食の選択（2026-10-22 代表者の決定）══
   ★この印の間は resident-master.html と facesheet.html で【逐語同一】（check/unit/allergen_tags_test.js が照合）。
   保存は dataJson の allergenTags・forbiddenTags（符号の文字列の配列）。名前は保存しない（符号→名前はここで引く）。
   アレルゲンは表示義務の8品目だけ。符号・名前・まとまりは決定どおり。変える時は2画面を同時に直す。 */
var ALG_ALLERGENS=[['ebi','えび'],['kani','かに'],['kurumi','くるみ'],['komugi','小麦'],['soba','そば'],
  ['tamago','卵'],['nyu','乳'],['rakkasei','落花生']];
var ALG_FORBIDDEN_GROUPS=[
  ['薬との飲み合わせ',[['grapefruit','グレープフルーツ'],['vitk','納豆・青汁など（ビタミンK）'],['dairy','牛乳などの乳製品'],
    ['alcohol','アルコール'],['caffeine','カフェイン']]],
  ['食事の制限',[['salt','塩分'],['sugar','糖分'],['potassium','カリウム'],['protein','たんぱく質'],['water','水分']]],
  ['その他',[['raw','生もの'],['religion','宗教・信条']]]];
/* 禁食の符号を1列に並べた一覧（まとまりの順） */
function algForbiddenList_(){
  var out=[]; ALG_FORBIDDEN_GROUPS.forEach(function(g){ g[1].forEach(function(p){ out.push(p); }); }); return out;
}
/* 既知の符号だけを一覧の順に残す（未知の符号・重複・文字列でないものは捨てる）。配列でなければ [] */
function algPick_(codes,list){
  var on={}; if(Array.isArray(codes)) codes.forEach(function(c){ if(typeof c==='string') on[c]=1; });
  return list.filter(function(p){ return on[p[0]]===1; }).map(function(p){ return p[0]; });
}
/* 符号→名前（一覧の順）。未知の符号は出さない */
function algNames_(codes,list){
  var nm={}; list.forEach(function(p){ nm[p[0]]=p[1]; });
  return algPick_(codes,list).map(function(c){ return nm[c]; });
}
/* 画面に出す行（選んだ品目が無ければ []）。例: ['アレルゲン：えび・卵','禁食：塩分'] */
function algTagLines_(r){
  r=r||{};
  var a=algNames_(r.allergenTags,ALG_ALLERGENS), f=algNames_(r.forbiddenTags,algForbiddenList_());
  return (a.length?['アレルゲン：'+a.join('・')]:[]).concat(f.length?['禁食：'+f.join('・')]:[]);
}
/* ALG-TAGS-END */
/* 画面が知らない既存の符号を、選んだ符号の後ろに残す（形の崩れた値・重複は捨てる） */
function algKeepUnknown_(picked,prev,list){
  var known={}; list.forEach(function(p){ known[p[0]]=1; });
  var out=picked.slice(), seen={}; out.forEach(function(c){ seen[c]=1; });
  if(Array.isArray(prev)) prev.forEach(function(c){
    if(typeof c==='string' && /^[a-z0-9_-]{1,30}$/.test(c) && !known[c] && !seen[c]){ out.push(c); seen[c]=1; }
  });
  return out;
}
// 対象アプリ（各ケアアプリに表示・記録する対象者かのフラグ）
// 既定は全てON（介護現場では対象者の取りこぼしを避けるため。対象外を明示的に外す運用）
var APP_TARGETS=[['excretion','排泄記録'],['weight','体重記録'],['schedule','週間計画']];
function defaultTargetApps(){return APP_TARGETS.map(function(p){return p[0]})}
// 保存時に許可するキー（ホワイトリスト）
var ALLOWED_KEYS=['id','name','kana','room','gender','careLevel','active','updatedAt','targetApps',
  'birthDate','phone','careCertStart','careCertEnd','certDate','copayRate','welfare',
  'insuredNo','insurer','medicalInsurance','disabilityCert','guardianship','disclosureDate','careLevelHistory',
  'admissionDate','dischargeDate','deathDate','height','weight','adl','dementia',
  'preAdmission','postDischarge','dischargeTo','family','consents',
  'careOffice','careManager','careOfficeTel','careOfficeFax',
  'welfareEquip','welfareEquipStaff','welfareEquipTel','serviceManager','prevCareOffice','prevCareManager','dayUse','rhythm',
  'hospital','doctor','hospitalTel','hospitalFax','emergencyHospital','emergencyHospitalTel','visitDay',
  'pharmacy','pharmacyTel','pharmacyFax',
  'allergy','infections','bloodType','medicalCare','vaccinations','disclosure',
  'currentDiseases','sideEffects','pastHistory','medsRegular','medsNotes','problemBehavior',
  'medMgmt','medAssist','highRiskMeds','formAdjust','medRefusal','medsPrn','medsPastLog',
  'swallow','water','excretion','bath','dress','mobility','transfer','bedriddenRank','pressureUlcer','vision','hearing',
  'dementiaType','cogScore','careHints','psychHistory',
  'preferredName','commMethod','commNotes',
  'mealStaple','mealSide','mealForm','thickener','denture','mealNote',
  'personality','hobby','foodPref','lifePrefs','smoking','drinking',
  'lifeHistory','values',
  'complaint','wishSelf','wishFamily','goal','acp','dnar','strengths',
  'supportLog','medicalSupportLog','xref',
  /* 支援経過（自由記載）（2026-12-08 本人指示）。日付の無い自由な文の1欄。GAS・新しい保存先は dataJson を丸ごと保存するので、ここに載せるだけで往復する */
  'supportFree',
  // 状態（入院中）。書き手は setState だけだが、GAS から戻った record を素通しできるよう許可する。
  // ★編集画面の保存では collectForm がこの直前で3キーを外すので、ここに載っていても送られない（GAS が保存時点の値を残す・2026-10-02）。
  //   一覧から消していないのは、外す処理（collectForm の delete）を消した時に入院の値ごと消えないための保険
  'hospitalized','hospitalizedAt','stateLog',
  /* 入居者基本情報（外部様式）の18項目（2026-08-12 追加）。既存キーと併存させ、置き換えない */
  'diseases','services','adlGrid','moveAid','bathPlace','excreteWay',
  'medLevel','medExists','medContent','commLevel',
  'dementiaExists','shortMemory','decisionAbility','communicateAbility','bpsd','night',
  'nightSleepMed','formNote','infoConsent','bfSaved',
  // 移行元スプレッドシートにあったがマスタに対応項目が無い値の原文退避。
  // 2026-08-08 から詳細画面の「移行時の退避」欄に読み取り専用で表示する（印刷には出さない）。
  // 入力欄は作らないため、保存時はここを通して引き継ぐ（下の collectForm）。
  // （介護保険証の有効期限・寝具リース・享年など）
  'unmappedRaw',
  /* 印刷しない欄（2026-08-17 追加）。{secs:[欄のキー,…]}。
     ★ここに載せないと、編集画面でチェックしても保存の最後のホワイトリストで落ちる（無言で効かない） */
  'printHide',
  /* 選んだアレルゲン・禁食の符号の配列（2026-10-22 代表者の決定）。上の ALG-TAGS の一覧で照合して送る */
  'allergenTags','forbiddenTags'];
var RHYTHM_KEYS=[['wake','起床'],['breakfast','朝食'],['lunch','昼食'],['snack','おやつ'],['dinner','夕食'],['sleep','就寝']];
/* 食事の時刻は施設共通（2026-08-12 指示）。起床・就寝はその方ごとなので既定を置かない。
   ★これは「その方の記録が無いときに施設の標準を出す」重ね合わせ。保存済みの値があれば必ずそちらが勝つ。 */
var RHYTHM_DEFAULTS={breakfast:'08:00', lunch:'12:00', snack:'15:00', dinner:'17:30'};
/* MEAL-TIMES-BEGIN ══ 食事の時刻の施設の既定（2026-11-02・品質改善 第3期 便8）══
   入居者マスタとフェイスシートで一字一句同じ（試験 meal_times_facility が確かめる）。
   ・既定は上の RHYTHM_DEFAULTS（今の値のまま）。施設情報（facility-profile.json の mealTimes）に
     breakfast・lunch・snack・dinner の4つが全部「00:00〜23:59 の HH:MM」で書いてあり、ほかの項目が無い時だけ差し替える
   ・1つでも崩れていれば（欠け・知らない項目・文字でない・形の違い）丸ごと捨てて既定を使う
   ・描くたびに読む（施設情報が後から届いた時に、届く前の既定を握ったままにしない）
   ・入居者ごとに保存した時刻が勝つ重ね合わせは呼ぶ側のまま（変えていない） */
var MEAL_TIME_KEYS=['breakfast','lunch','snack','dinner'];
function mealTimeDefaults_(){
  var d={}, s=null, out={}, n=0, ok=true, k;
  MEAL_TIME_KEYS.forEach(function(x){ d[x]=RHYTHM_DEFAULTS[x]; });
  try{ s=(window.SUFacility&&typeof SUFacility.section==='function')?SUFacility.section('mealTimes'):null; }catch(e){ s=null; /* 捨ててよい: 読めなければ今の既定で描く */ }
  if(!s||typeof s!=='object'||Array.isArray(s)) return d;
  for(k in s){
    if(!Object.prototype.hasOwnProperty.call(s,k)) continue;
    n++;
    if(MEAL_TIME_KEYS.indexOf(k)<0){ ok=false; break; }
    var v=s[k];
    if(typeof v!=='string'||!/^\d{2}:\d{2}$/.test(v)||Number(v.slice(0,2))>23||Number(v.slice(3))>59){ ok=false; break; }
    out[k]=v;
  }
  if(!ok||n!==MEAL_TIME_KEYS.length) return d;
  return out;
}
/* MEAL-TIMES-END */
/* 施設情報が後から届いた時に、開いている方の詳細画面を1回だけ描き直す（2026-11-02・便8）。
   ★端末に施設情報の控えが無く応答が遅いと、詳細画面の生活リズムは届く前の既定（画面の既定）で描き終わり、
     「🖨️ 全項目を印刷」はその画面をそのまま刷る。1枚にまとめた印刷・その方らしさの紙は刷る直前に組むので、ここでは触らない。
   ★描いた時と既定が違う時だけ描き直す（施設情報に mealTimes が無ければ印は同じ＝何もしない＝画面・紙は変わらない）。
   ★詳細画面を開いている時だけ（編集画面は入力中の値を消さないため描き直さない）。現場端末では何もしない。
   ★印刷の準備中（body.su-printing）は描き直さず、終わるのを待ってから1回だけ（居室一覧の rmRoomOnFacility_ と同じ65秒まで） */
var rmMealSig_=null;
function rmMealOnFacility_(tries){
  if(getDeviceRole()==='field'||!curResident||rmMealSig_===null) return;
  var sc=$('sc-view'); if(!sc||!sc.classList.contains('on')) return;
  if(document.body&&document.body.classList.contains('su-printing')){
    if((tries||0)<130) setTimeout(function(){ rmMealOnFacility_((tries||0)+1); },500);
    return;
  }
  var sig=null; try{ sig=JSON.stringify(mealTimeDefaults_()); }catch(e){ sig=null; }
  if(sig===null||sig===rmMealSig_) return;
  try{ renderView(curResident); }catch(e){ try{ if(window.SUErrors&&typeof window.SUErrors.note==='function') window.SUErrors.note('描き直しの失敗', String((e&&e.name)||'Error').slice(0,40), 'master:meal.rerender'); }catch(_){ /* 捨ててよい: 記録できなくても続きの動きは変えない */ } }
}
document.addEventListener('DOMContentLoaded',function(){
  try{ if(window.SUFacility&&typeof SUFacility.onReady==='function') SUFacility.onReady(function(){ setTimeout(rmMealOnFacility_,0); }); }catch(e){ /* 捨ててよい: 読み口が無ければ既定のまま描く（描き直す相手が無い） */ }
});
function rhythmOf(r){
  var src=(r&&r.rhythm&&typeof r.rhythm==='object')?r.rhythm:{}, out={}, md=mealTimeDefaults_();
  RHYTHM_KEYS.forEach(function(p){
    var v=String(src[p[0]]==null?'':src[p[0]]).trim();
    out[p[0]] = v || md[p[0]] || '';
  });
  return out;
}
// デイ利用日（曜日ごとの利用時間帯）。rhythm{} と同型のオブジェクトで保持する。
var DAYUSE_KEYS=[['mon','月'],['tue','火'],['wed','水'],['thu','木'],['fri','金'],['sat','土']];
// 同意・確認書。郵便物開封／主治医・薬管理は「有無」でなく取扱方法の文言が入るため全て文字列で受ける。
var CONSENT_KEYS=[['photo','写真使用'],['supplies','消耗品提供'],['moneyMgmt','金銭管理'],['mailOpen','郵便物開封'],
  ['visitPolicy','面会'],['doctorMed','主治医・薬管理'],['healthFood','健康管理・差し入れ'],['nightCheck','夜間安否']];

/* ═══════════ 入居者基本情報（外部様式）の選択肢 ═══════════
   2026-08-12 管理者の指示で、外部からいただく「入居者基本情報」の様式に合わせて
   チェック式へ差し替えた。転記の手間を減らし、画面と紙をコンパクトにするのが目的。
   ★既存キー（mobility・excretion・medMgmt 等）は1つも消していない。
     入力欄を新様式へ移しただけで、値は「移行前の記載」として読み取り専用で残る。
     消すと訪問診療アプリ・現場タブレットの安全情報20項目・一括編集が壊れる。 */
var BF_LEVELS=[['self','自立'],['watch','見守り'],['part','一部介助'],['full','全介助']];
var BF_ADL_ROWS=[['move','移動方法'],['oral','口腔清潔'],['meal','食　事'],['bath','入　浴'],['excrete','排　泄']];
/* 様式の並び順（左列→中列→右列）をそのまま保つ。印刷が原本と同じ見た目になる */
var BF_SERVICES=[['homeCare','訪問介護'],['homeBath','訪問入浴'],['shortStay','短期入所'],
  ['homeNurse','訪問看護'],['dayCare','通所介護'],['dayRehab','通所リハ'],
  ['homeRehab','訪問リハ'],['smallMulti','小規模多機能'],['groupHome','グループホーム'],
  ['tokuyo','特養'],['roken','老健'],['svcOther','その他'],
  ['welfareRent','福祉用具貸与']];
var BF_MOVE_AID=[['walker','歩行器'],['wheelchair','車いす']];
var BF_BATH_PLACE=[['home','自宅（浴室）'],['visitBath','訪問入浴'],['dayBath','通所系'],['wipe','清拭のみ']];
var BF_EXCRETE_WAY=[['toilet','トイレ'],['pwc','PWC'],['catheter','膀胱留置カテーテル'],['selfCath','自己導尿'],['diaper','オムツ']];
var BF_BPSD=[['hallu','幻視・幻聴'],['unrest','不穏'],['delusion','妄想'],['violence','暴言・暴力'],
  ['dayNight','昼夜逆転'],['unclean','不潔行為'],['wander','徘徊'],['resist','介護への抵抗'],['bpsdOther','その他']];
var BF_NIGHT=[['good','良眠'],['bad','不眠'],['nightOther','その他']];
var BF_DEMENTIA_RANKS=['','自立','Ⅰ','Ⅱa','Ⅱb','Ⅲa','Ⅲb','Ⅳ','M'];
var BF_SHORT_MEMORY=['','問題なし','問題あり'];
var BF_DECISION=['','自立','いくらか困難','見守りが必要','判断できない'];
var BF_TRANSMIT=['','伝えられる','いくらか困難','具体的要求に限られる','伝えられない'];
var BF_MED_CONTENT=['','別紙参照','薬局へ確認してください'];
var BF_YESNO=['','有','無'];
var BF_COMM_LEVEL=['','自立','配慮が必要'];
var BF_MAX_DISEASES=8;   // 病名表の行数上限（誤操作で無限に増やさない）

/* ═══════════ API（トークン付き・タイムアウト・エラー処理） ═══════════ */
/* ★通信の待ち時間（2026-08-18 見直し）。
   従来 apiGet=12秒 / apiPost=15秒だったが、入居者マスタのGASは書き込み（保存・入院切替・
   一括編集・定期薬連携）で LockService のロックを【最大20秒】待つ設計。つまり誰かが保存中だと
   クライアント側が先に切れる＝混み合う朝ほど「取得に失敗しました: タイムアウト」が必ず出ていた。
   ロック待ち20秒＋処理時間を吸収できる長さにする。GAS の実行上限は6分なので、この程度は許容。
   ★これは症状の緩和であって、GAS の同時実行が詰まること自体は解消しない。
     読み取りだけ自動で1回やり直す（apiGetRetry）と、失敗画面に再試行ボタンを併せて置く。 */
/* ★2026-09-23: 合言葉を URL に載せないため POST 本文へ。GAS の doPost は読み取り action を受ける（gas/README.md）。
   値は GET の時と同じく文字列にして送る。関数名・待ち時間・判定は従来どおり。 */
function apiGet(params,timeoutMs){
  if(!CFG.url)return Promise.reject(new Error('NO_URL'));
  var body={};
  Object.keys(params).forEach(function(k){body[k]=String(params[k])});
  body.token=CFG.token;
  /* ログインしている時だけ証明を添える（su-gas-auth.js・GAS が READ_ROLE_CHECK の時に役割を確かめる・代表者の決定 2026-10-29） */
  return (window.SUGasAuth?window.SUGasAuth.addTo(body):Promise.resolve(body)).then(function(b){
    return fetchWithTimeout(CFG.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(b)},timeoutMs||25000);
  }).then(parseJson);
}
/* ★投げない版。`{ok:false, error, detail}` を throw せずそのまま返す。
   既存の apiPost は error があれば必ず throw するため、savePartial の
   「誰が・なぜ弾かれたか」（detail）と「1文字も書いていない」という確定情報が届かない。
   既存の呼び出し（saveResident / setState）の挙動は変えないため、別関数にする。 */
function apiPostRaw(body,timeoutMs){
  if(!CFG.url)return Promise.reject(new Error('NO_URL'));
  body.token=CFG.token;
  /* 薬の変更候補（medCand）だけ、ログインしている時に証明を添える（su-gas-auth.js・代表者の決定 2026-10-29）。
     ほかの書き込み（savePartial・saveMealList）の本文は今までどおり */
  var sendP=(body.action==='medCand'&&window.SUGasAuth)?window.SUGasAuth.addTo(body):Promise.resolve(body);
  return sendP.then(function(b){
    return fetchWithTimeout(CFG.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(b)},timeoutMs||35000);
  })
    .then(function(r){ return r.text().then(function(t){
      var d; try{ d=JSON.parse(t); }catch(e){ throw new Error('応答が不正です'); }
      if(d && d.ok===undefined && d.error) throw new Error(d.error);   // ok を持たない応答は従来どおり
      return d;
    })});
}
function apiPost(body,timeoutMs){
  if(!CFG.url)return Promise.reject(new Error('NO_URL'));
  body.token=CFG.token;
  // text/plain で送信（GAS の CORS プリフライト回避）
  return fetchWithTimeout(CFG.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(body)},timeoutMs||35000).then(parseJson);
}
/* 入居者マスタの正本を Supabase へ切り替えた後は、保存を切り替えの口（su-res-read.js の write）がサーバーの小さなプログラム（res-write）へ送る
   （正本の切り替えの手順5・2026-10-29 代表者の決定 案1）。スイッチ master_live が切の間・部品が無い時は、今までの apiPost をそのまま呼ぶ（本文・送り方は1バイトも変えない） */
var apiPostGas_=apiPost;
apiPost=function(body,timeoutMs){return window.SUResRead?window.SUResRead.write(body,function(){return apiPostGas_(body,timeoutMs)},{screen:'resident-master',parse:'throw'}):apiPostGas_(body,timeoutMs)};
/* 入居者マスタの正本を Supabase へ切り替えた後は、保存を切り替えの口（su-res-read.js の write）がサーバーの小さなプログラム（res-write）へ送る
   （正本の切り替えの手順5・2026-10-29 代表者の決定 案1）。スイッチ master_live が切の間・部品が無い時は、今までの apiPostRaw をそのまま呼ぶ（本文・送り方は1バイトも変えない） */
var apiPostRawGas_=apiPostRaw;
apiPostRaw=function(body,timeoutMs){return window.SUResRead?window.SUResRead.write(body,function(){return apiPostRawGas_(body,timeoutMs)},{screen:'resident-master',parse:'raw'}):apiPostRawGas_(body,timeoutMs)};
/* 入居者マスタの正本を Supabase へ切り替えた後は、読み取りを切り替えの口（su-res-read.js）が Supabase から読む（正本の切り替えの手順4・2026-10-29）。
   スイッチ master_live が切の間・部品が無い時は、今までの apiGet をそのまま呼ぶ（本文・送り方は1バイトも変えない）。読み取り以外の本文はそのまま通す */
var apiGetGas_=apiGet;
apiGet=function(params,timeoutMs){return window.SUResRead?window.SUResRead.call(params,function(){return apiGetGas_(params,timeoutMs)},{screen:'resident-master'}):apiGetGas_(params,timeoutMs)};
/* 接続先・合言葉の無い端末でも、ログインして新しい保存先で使える時（2026-11-08 代表者「端末ごとの設定を極限までなくす」）。
   起動の時に SUResRead.liveReady で1回だけ確かめる（端末には何も書かない）。使える時（RM_LIVE）は、上の読み取り・保存の口（SUResRead を通る）へ
   接続先なしで送る＝Google へは送らない。部品が無い・分からない・時間切れの時は今までどおり（接続先の設定を求める）。
   Google へ直接行く処理（全項目の写し・薬効辞書・薬の変更候補・薬情の取り込み）は、今までどおり接続先がある時だけ */
var RM_LIVE=false, rmLiveTried_=false, rmLiveP_=null;
function rmOn_(){ return !!CFG.url||RM_LIVE; }
function rmProbeLive_(){
  if(rmLiveP_) return rmLiveP_;   /* 確かめている間に呼び直されても、確かめは1本だけ */
  var p=(window.SUResRead&&typeof window.SUResRead.liveReady==='function')?Promise.resolve().then(function(){ return window.SUResRead.liveReady(undefined,{roster:true}); }):Promise.resolve(false);
  rmLiveP_=p.then(function(v){ return v===true; },function(){ return false; }).then(function(v){
    RM_LIVE=v; rmLiveTried_=true;
    if(v&&!CFG.url){ try{ if(window.SUCfgHint&&typeof window.SUCfgHint.quiet==='function') window.SUCfgHint.quiet(); }catch(e){ /* 案内の帯の失敗は止めない */ } }
    return v;
  });
  return rmLiveP_;
}
/* 端末の控え（localStorage の名簿）だけで一覧を描く。通信はしない。ログインの役割の確かめ（su-app-gate.js）を通った後にだけ呼ばれ、
   確かめの後の loadData が同じ控えで描き直す（今までは確かめの往復が終わるまで「読み込み中…」のままだった）。控えが無い時・描けない時は描かずに確かめを待つ */
function rmPaintCache_(){
  /* 控えが無い（初めての端末）時は描かない。描くと確かめの間だけ「接続先が入っていません」の案内が出る（反証レビュー 2026-12-14）。「読み込み中…」のまま確かめを待つ */
  try{ loadRosterCache(); if(!roster||!roster.length) return; paintAdmBar();renderRoster(); }
  catch(e){ try{ rmNote_('控えの名簿の描画', e); }catch(x){ /* 記録の部品が無い時（試験の箱）は何もしない */ } return; }
  try{ if(window.SUPerf) SUPerf.ready(); }catch(e){ /* 記録できなくても止めない */ }
}
/* 接続先の無い事務所PCは、確かめ終わってから fn を進める（確かめている間は一覧の「読み込み中…」のまま。現場の端末は確かめない） */
function rmLiveGate_(fn){
  if(CFG.url||rmLiveTried_||getDeviceRole()==='field'){ fn(); return; }
  setSync('同期中…');
  /* 開いた時（rmStart_）だけ、確かめを待つ間にこの端末の控えの名簿を先に出す（2026-12-14 本人指示「読み込みの遅さを直す」・確かめの後の loadData も同じ控えを描き直す）。
     同期設定の保存の後（fn が loadData）は今までどおり出さない（確かめの間に押した方を開き直す道が無いため・反証レビュー 2026-12-14） */
  if(typeof rmStartBody_==='function'&&fn===rmStartBody_) rmPaintCache_();
  rmProbeLive_().then(function(){ if(getDeviceRole()==='field') return; fn(); });
}
/* 読み取りだけ1回やり直す。★書き込みは絶対に再試行しない（同じ保存が2回通り、
   他端末の変更を巻き戻す・支援経過が二重になる等の実害が出る）。
   間隔を1.2秒空けるのは、GAS の同時実行が詰まっている瞬間を外すため。 */
function apiGetRetry(params,timeoutMs,tries){
  tries=tries||2;
  return apiGet(params,timeoutMs).catch(function(e){
    if(tries<=1)throw e;
    return new Promise(function(r){setTimeout(r,1200)}).then(function(){
      return apiGetRetry(params,timeoutMs,tries-1);
    });
  });
}
function fetchWithTimeout(url,opt,ms){
  return new Promise(function(res,rej){
    var ctl=('AbortController'in window)?new AbortController():null;
    if(ctl)opt.signal=ctl.signal;
    var t=setTimeout(function(){if(ctl)ctl.abort();rej(new Error('タイムアウト'))},ms);
    fetch(url,opt).then(function(r){clearTimeout(t);res(r)}).catch(function(e){clearTimeout(t);rej(e)});
  });
}
/* 入居者マスタの全項目の写し（統合 0034・代表者の決定 2026-10-29「自動で写す」）: 管理者が事務所PCで開いて一覧を読めた時、
   その日まだ写していなければ、20秒後に裏で全員分を写す（su-res-full.js・1ページで1回だけ・同時に3本まで読む）。
   全項目一致なら何も出さず、違い・止まった時だけ見出しの下に帯で知らせる（画面だけ・印刷しない）。
   管理者以外・ログインしていない・現場端末では何もしない。用途が変わった後（devGen）・画面が隠れている時は始めない。
   Google へは読むだけで、送り方は apiGet と同じ形（POST・text/plain・合言葉は本文・ログイン中は証明を添える）。
   断りの応答（ok:false）も写しの部品が見分けるので、apiGet の parseJson（error で投げる）は通さない */
var rmResFullDone_=false;
function rmResFullAuto_(){
  if(rmResFullDone_||!window.SUResFull||getDeviceRole()==='field'||!CFG.url)return;
  rmResFullDone_=true;
  var dg=devGen;
  setTimeout(function(){
    if(dg!==devGen||getDeviceRole()==='field'||document.hidden)return;
    SUResFull.auto({gas:function(b){
      var body=Object.assign({},b,{token:CFG.token});
      return (window.SUGasAuth?window.SUGasAuth.addTo(body):Promise.resolve(body)).then(function(x){
        return fetchWithTimeout(CFG.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(x)},60000);
      }).then(function(r){return r.json()});
    }}).then(function(res){
      if(dg!==devGen||getDeviceRole()==='field')return;
      var t=SUResFull.autoNote(res), el=document.getElementById('rfBand');
      if(!el||!t)return;
      el.textContent=t; el.hidden=false;
    }).catch(function(e){ rmNote_('全項目の写し（自動）', e); });
  },20000);
}
function parseJson(r){return r.text().then(function(t){var d;try{d=JSON.parse(t)}catch(e){throw new Error('応答が不正です')}if(d&&d.error)throw new Error(d.error);return d})}
/* 職員に見せる断りの文（2026-11-02 品質改善 便4）: 技術の言葉（GAS・トークン・英語の例外文）を画面に出さない。
   ・接続先が無い時の文 … 「何が足りないか」と「次にすること」を出す（入居申込・調整の案内と同じ形）。一部の試験が関数だけを切り出して
     動かすため、定数にせず各所に同じ文を書く（文は一字一句同じにする）
   ・RM_SRV_OLD    … Google の受け口（入居者マスタの GAS）が古い時。職員がすること（管理者に連絡）と管理者がすることを分ける
   ・rmErrWords_   … 例外の文を職員向けの短い言葉にする。元の文は動作記録（rmNote_）へ残す。
     ラテン文字（Google・URL を除く）を含む文は英語の例外文・内部の印とみなして出さない。日本語だけの文（サーバーの断り）はそのまま。
     ★通信の失敗（Failed to fetch・Load failed・時間切れ・中断など）は記録に流さない（圏外・現場の端末で自動の不具合報告を増やさない） */
var RM_SRV_OLD='管理者に連絡してください（入居者マスタの Google の受け口の更新が必要です）';
function rmErrWords_(e, where){
  var m=String((e&&e.message)||e||'');
  if(!/Failed to fetch|Load failed|NetworkError|network|timeout|timed out|abort|タイムアウト|時間切れ|届きませんでした|オフライン|^NO_URL$/i.test(m)) rmNote_(where||'断りの文', e);
  if(m==='NO_URL') return '接続先が入っていません';
  if(/不明なaction/.test(m)) return 'Google の受け口が古い版です';
  if(/認証エラー/.test(m)) return '合言葉が通りませんでした';
  if(!m||/[A-Za-z]/.test(m.replace(/Google|URL/g,''))) return '通信がうまくいきませんでした';
  return m;
}
/* 保存の失敗でサーバーが返した文を職員向けにする（2026-11-12 商用化の見直し）。日本語の文はそのまま、英語の項目名や例外文が混ざる時は決まった文にする。
   空の時は「理由が分かりませんでした」（以前は「原因不明」だけで次にすることが無かった） */
function rmSaveErrWords_(d, where){
  var m=String((d&&d.error)||'');
  if(!m) return '理由が分かりませんでした。もう一度保存を押してください';
  if(/[A-Za-z]/.test(m.replace(/Google|URL/g,''))) return '通信がうまくいきませんでした（'+where+'）。もう一度保存を押してください';
  return m;
}
/* 接続先が無い時の案内（接続設定へのリンクつき）。外からの値は入れない（固定の文と textContent だけ） */
function rmNoUrlGuide_(){
  var d=document.createElement('div'); d.className='rm-nourl'; d.style.marginTop='10px';
  d.appendChild(document.createTextNode('入居者マスタの接続先が入っていません。'));
  var a=document.createElement('a'); a.href='connection-settings.html'; a.textContent='接続設定';
  d.appendChild(a);
  d.appendChild(document.createTextNode('の「入居者マスタ・フェイスシート」にURLと合言葉を入れてください（画面下の「☁️ 同期設定」からも入れられます）。'));
  return d;
}

/* ═══════════ roster（軽量一覧） ═══════════ */
var roster=[]; // [{id,name,kana,room,gender,careLevel,active,updatedAt,birthDate,height,hospitalized,dischargeDate}]（後4つは normRosterRow 参照）
function loadRosterCache(){try{var s=localStorage.getItem(ROSTER_KEY);if(s)roster=JSON.parse(s)||[]}catch(e){roster=[]}}
/* ★現場端末には氏名・生年月日入りの一覧を書かない（2026-10-01）。切り替えた後に遅れて届いた応答
   （入院トグル・保存の後処理など）からの書き戻しを、呼び出し元ごとではなく出口で止める。
   ★名簿を捨てた後、取り直すまで（rosterPurged_）も書かない（欠けた名簿でキャッシュを縮めない） */
function saveRosterCache(){if(getDeviceRole()==='field'||rosterPurged_)return;try{localStorage.setItem(ROSTER_KEY,JSON.stringify(roster))}catch(e){ rmNote_('名簿の控え', e); }}
function refreshRoster(){
  /* ★現場端末では取りに行かない（追い読み srevTick や一括保存の後始末から呼ばれうる）（2026-10-01） */
  if(getDeviceRole()==='field')return Promise.resolve(false);
  if(!rmOn_()){setSync('未接続');renderRoster();return Promise.resolve(false)}
  setSync('同期中…');
  var dg=devGen;   // 出した時の世代。現場へ切り替わると applyDeviceGuard が進める
  return apiGet({action:'getRoster'}).then(function(d){
    /* ★出した後に現場へ切り替わった応答は、版数の更新も含めて何もしない（一覧キャッシュ・共有名簿を書き戻さない） */
    if(dg!==devGen||getDeviceRole()==='field')return false;
    if(d)srevSeen(d.stateRev,srevPickMeta(d));               // 同梱の版数2つで追い読みの基準を更新（1往復で最新化）
    var list=(d&&d.roster)||d||[];
    var emptyGuarded=false;
    if(Array.isArray(list)){
      if(!list.length&&roster.length){
        // サーバ空応答×ローカル非空＝シート初期化ミス等の疑い。唯一の書き手が共有名簿(su_residents_common)を
        // 空配信すると全消費アプリの名簿供給が止まるため、ローカルを温存して警告のみ（空上書き保護）
        emptyGuarded=true;
        toast('⚠️ サーバーから空の一覧が返されたため、ローカルの一覧を保持しました');
      }else{
        roster=list.map(normRosterRow);rosterPurged_=false;rosterFetchedAt_=new Date().toISOString();saveRosterCache();writeCommonRoster();   // サーバーから取り直せたので「名簿を捨てた印」を下ろす（emptyGuarded 側では下ろさない）
        /* 統合 0004（2026-09-26・段階移行の①）: 基本項目の写しを Supabase へ。事務所・管理者として Google で
           ログインしている時だけ書く（それ以外・現場端末では何もしない）。失敗しても一覧の動きは変えない */
        /* 写しの記録には、この一覧と一緒に届いた版数（stateRev・srev）も残す（移行 0019・2026-10-22・反証レビューの指摘）。
           名簿を写しから読む画面は、Google の今の版数と同じ時だけ写しを使う */
        /* 訪問日・かかりつけ病院の写し（移行 0022・代表者の決定 2026-10-24）: 正規化する前の名簿（list）を渡し、部品が利用者No と2項目だけを拾う。
           一覧（roster）・端末の控え・共有名簿には2項目を入れない（normRosterRow は変えない） */
        if(window.SUMasterShadow&&getDeviceRole()!=='field')SUMasterShadow.push(roster,{stateRev:d&&d.stateRev,srev:srevPickMeta(d),care:list});
        if(typeof rmResFullAuto_==='function')rmResFullAuto_();   // 全項目の写し（自動・1日1回）。一覧の動きには関わらない
      }
    }
    if(emptyGuarded){setSync('要確認（サーバー応答が空）','err');}else{setSync('同期OK','ok');}
    renderRoster();
    if(typeof Event==='function'&&window.dispatchEvent)window.dispatchEvent(new Event('rm-roster'));   // 先に開いた「書類の台帳」の氏名と並びを直す
    /* 病名・定期薬を使う表（家族一覧・病歴・薬効辞書・写真つき一覧）のまま開いた時は、名簿が届くまで取得を待っている（fullEnsure）。
       届いたここで1回だけ呼び直す（まだ取っていない・取得中でない・知らせが無い時だけ・全体の見直し 2026-12-03 反証レビュー） */
    if((curView==='fam'||curView==='hist'||curView==='md'||curView==='pho')&&!fullMap&&!fullLoading&&!fullErr&&shBase().length)fullEnsure(false);
    return true;
  }).catch(function(e){
    if(dg!==devGen||getDeviceRole()==='field')return false;   // 同上（切り替え後の失敗は知らせない）
    setSync('オフライン','err');renderRoster();
    if(e.message!=='NO_URL')toast('⚠️ 一覧の取得に失敗しました（'+(typeof rmErrWords_==='function'?rmErrWords_(e,'一覧の取得'):'通信がうまくいきませんでした')+'）。少し待ってから、もう一度お試しください');
    return false;
  });
}
function _toTargetArr(v){
  if(Array.isArray(v))return v.slice();
  if(typeof v==='string'&&v)return v.split(',').map(function(s){return s.trim()}).filter(Boolean);
  return null; // 未設定（フラグ無し）は null のまま＝消費側で「従来どおり表示」の no-op 扱い
}
/* 受け取った日付は YYYY-MM-DD 以外を '' として扱う（受信を信じない。書式違いを消費側へ流さない） */
function _ymd(v){ return /^\d{4}-\d{2}-\d{2}$/.test(String(v==null?'':v)) ? String(v) : ''; }
function normRosterRow(r){
  var t=_toTargetArr(r.targetApps);
  /* ★getRoster(master.gs) に項目を足したら、ここにも足さないと黙って捨てられる。
     birthDate / height は一覧カード表示用（GAS 側 ROSTER_EXTRA と対応）。
     ★height はさらに共有名簿 su_residents_common へも配信する（writeCommonRoster）。
       ここで拾い損ねると体重アプリの身長が空になり手入力へ戻るため落とさないこと。
     ★hospitalized（入院中）・dischargeDate（退去者のみ）も共有名簿へ配信する。
       退去日は退去者の行にしか入らない（在籍者は ''）。 */
  var o={id:r.id,name:r.name||'',kana:r.kana||'',room:r.room||'',gender:r.gender||'',careLevel:r.careLevel||'',active:r.active!==false,updatedAt:r.updatedAt||'',
         birthDate:r.birthDate||'',height:r.height||'',dischargeDate:_ymd(r.dischargeDate)};
  /* hospitalized は GAS が配信してきた時だけ具現化する（能力宣言・multi-device-sync 原則7）。
     旧GAS・旧キャッシュには項目自体が無く、ここで !!r.hospitalized と書くと「全員 false の明示配信」に
     化けて、消費側の master常勝が現場の入院フラグを一括で倒す（デプロイ順の事故）。無い時は無い、を保つ。 */
  if('hospitalized' in r)o.hospitalized=!!r.hospitalized;
  if(t)o.targetApps=t;
  return o;
}

/* ═══════════ stateRev 追い読み（状態伝播の高速化・自GASの版数照会） ═══════════
   自分のGASの ?action=stateRev（トークン不要・応答は {ok:true,rev:整数,srev:整数} のみ＝個人情報ゼロ）を
   表示中だけ60秒間隔で照会し、版数が前回と変わった時（＝他端末の入院/復帰・入退去）だけ
   refreshRoster() を実行する。rev＝自GASの状態版数／srev＝排泄記録GASがマスタへ直接書いた時刻
   （排泄記録発の入院・退院は rev を動かせないため、どちらか一方でも動いたら再取得する。
   srev を返さない旧GASでは rev のみで判定＝従来動作のまま）。成功すれば writeCommonRoster が既存フローで発火し、
   同一オリジンの各アプリ（排泄・体重・週間計画・薬学）の共有名簿へ伝播する。
   URL未設定の端末は tick が無動作＝現状動作のまま。照会失敗・未対応GASは無音で
   現状動作へフォールバックし5分ごとに再プローブする（work-schedule のヘッドポーリングと同型）。 */
var SREV_POLL_MS=60000;      // 表示中の照会間隔（60秒）
var SREV_MIN_GAP_MS=10000;   // 直近照会から10秒未満はskip（interval と visible 復帰の重複防止）
var SREV_REPROBE_MS=300000;  // 失敗・未対応時の再プローブ間隔（5分）
var srevLast=null;           // 前回観測した rev（null=未観測。初回は基準の記録のみで再取得しない）
var srevMetaLast=null;       // 前回観測した srev（null=未観測 or 旧GAS＝srev を返さない）
var srevFailAt=0;            // 直近失敗時刻（0=正常。失敗中は5分休止→自動再プローブ）
var srevBusy=false;          // 照会〜名簿再取得の直列化（多重発火防止）
var srevAt=0;                // 直近照会の開始時刻（スロットル用）
var srevBound=false;         // タイマー・リスナーの二重登録防止
/* マスタGAS URL（https 以外・未設定は ''＝無効。壊れた保存値では通信しない） */
function srevMasterUrl(){var u=String(CFG.url||'');return /^https:\/\//.test(u)?u:''}
function srevRefresh(){return refreshRoster()}   // 版数変化時: 既存関数（成功時 writeCommonRoster が既存フローで発火）
/* 応答から srev（排泄記録GAS発の更新時刻）を取り出す。数値でなければ null＝旧GAS互換で rev のみ判定 */
function srevPickMeta(d){return (d&&typeof d.srev==='number'&&isFinite(d.srev)&&d.srev>=0)?d.srev:null}
/* getRoster / stateRev 応答に同梱される版数で基準を更新（1往復で最新化・取得済みの変化を再照会で拾い直さない） */
function srevSeen(rev,sv){
  if(typeof rev==='number'&&isFinite(rev))srevLast=rev;
  if(typeof sv==='number'&&isFinite(sv)&&sv>=0)srevMetaLast=sv;
}
function srevTick(){
  if(document.hidden)return;                       // hidden 中はスキップ（visible 復帰時に即時1回）
  if(getDeviceRole()==='field')return;             // 現場端末では動かさない（init 前段ガードの防御的二重化）
  if(srevBusy)return;
  if(window.SUDialog&&typeof SUDialog.busy==='function'&&SUDialog.busy())return;   // 画面の中の窓が出ている間は名簿を取り直さない（次の回に任せる）（画面の中の窓・2026-11-13・仮置き）
  var mu=srevMasterUrl();if(!mu&&!RM_LIVE)return;  // URL未設定の端末は現状動作のまま（ログインだけで使える端末は新しい保存先の版数だけを読む・2026-11-08）
  var gap=Date.now()-srevAt;
  if(gap>=0&&gap<SREV_MIN_GAP_MS)return;           // 負値（端末時計の巻き戻し）では締め出さない
  if(srevFailAt){
    var fg=Date.now()-srevFailAt;
    if(fg>=0&&fg<SREV_REPROBE_MS)return;           // 失敗後は5分休止してから再プローブ
  }
  srevBusy=true;srevAt=Date.now();
  var url=mu+(mu.indexOf('?')>=0?'&':'?')+'action=stateRev';   // トークンを付けない（版数のみ・シートも開かない）
  /* ★待ち時間 10秒（2026-08-19 に 5秒から延長）。実行ログの実測でサーバー側の処理が
     最大3.5秒かかっており、通信を足すと5秒を超えて空振りしていた。空振りすると
     srevFailAt により【5分間まるごと休止】するため、他端末の変更が最大6分遅れて届く
     （実行ログに6分間隔の穴として現れていた）。 */
  /* 2026-11-08（写し返しを止める計画・代表者の決定 2026-11-07 問い6=A）: 入居者マスタを新しい保存先へ切り替えた後は、事務所PCで
     事務所・管理者としてログインしている時だけ、新しい保存先の版数を読む（su-res-read.js の stateRev・応答の形は同じ）。
     それ以外・部品が無い時は下の Google への照会をそのまま送る（送り方は変えない） */
  var gasRev=function(){if(!mu)return Promise.reject(new Error('NO_URL'));return fetchWithTimeout(url,{method:'GET',cache:'no-store',redirect:'follow'},10000)};   // 接続先の無い端末は Google へ聞かない
  var revP;try{revP=(window.SUResRead&&window.SUResRead.stateRev)?window.SUResRead.stateRev(gasRev,{key:'srev'}):gasRev()}catch(eR){revP=gasRev()}
  return Promise.resolve(revP)
    .then(function(r){return r.text()})
    .then(function(t){
      var d=null;try{d=JSON.parse(t)}catch(e){}
      if(!d||d.ok!==true||typeof d.rev!=='number'||!isFinite(d.rev)){srevFailAt=Date.now();return}   // 未対応GAS（{error:..}/HTML）
      srevFailAt=0;
      var sv=srevPickMeta(d);
      if(sv!==null&&srevMetaLast===null)srevMetaLast=sv;   // srev の初回基準（旧GAS応答では触らない）
      if(srevLast===null){srevLast=d.rev;return}   // 初回は基準の記録のみ（名簿は起動時に取得済み）
      var revCh=(d.rev!==srevLast),metaCh=(sv!==null&&sv!==srevMetaLast);
      if(!revCh&&!metaCh)return;                   // rev も srev も動いていない＝本体取得ゼロ
      var prev=srevLast,seen=d.rev,prevM=srevMetaLast,seenM=sv;
      return Promise.resolve(srevRefresh()).then(function(ok){
        /* 成功時のみ前進（失敗時は据え置き＝次tickで自動再試行）。getRoster 応答の版数
           （srevSeen）が先に前進させていたら上書きしない（新しい観測を古い値へ戻さない） */
        if(ok===false)return;
        if(srevLast===prev)srevLast=seen;
        if(seenM!==null&&srevMetaLast===prevM)srevMetaLast=seenM;
      });
    })
    .catch(function(e){srevFailAt=Date.now()})     // 通信失敗も無音フォールバック（現状動作のまま）
    .then(function(){srevBusy=false});
}
function srevStart(){
  if(srevBound)return;
  srevBound=true;
  setInterval(function(){try{srevTick()}catch(e){ rmNote_('版の確認', e); }},SREV_POLL_MS);
  document.addEventListener('visibilitychange',function(){
    if(!document.hidden){try{srevTick()}catch(e){ rmNote_('版の確認', e); }}   // 復帰時に即時1回（10秒スロットルは tick 内蔵）
  });
}

/* ═══════════ アプリ横断リンク（ハブ＆スポーク） ═══════════
   入居者マスタをハブに各アプリへ飛ぶ。遷移は別タブ＝作業中の画面を失わない。
   ★care-tools 配下は相対パス。排便ケアだけは別パス配信のため ../haiben-record/ を使う。
   ★訪問診療は別オリジン（別WordPress・要ログイン・URLが端末依存）。
     設定されている時だけ出す＝壊れたリンクを踏ませない。 */
var APP_LINKS=[
  {href:'care-schedule.html',                     ic:'📅', name:'週間計画',       desc:'週間ケア計画・単位の管理'},
  {href:'daycare-roster.html',                    ic:'🍵', name:'{{通所}}利用表', desc:'通所の利用予定と帳票', office:'通所'},
  {href:'facesheet.html',                         ic:'📄', name:'フェイスシート', desc:'入居者の基本情報を1枚に'},
  {href:'weight-record.html',                     ic:'⚖️', name:'体重管理',       desc:'体重の記録と推移'},
  {href:'../haiben-record/haiben-record.html',    ic:'🚽', name:'排泄ケア記録',   desc:'排泄の記録'},
  {href:'genogram.html',                          ic:'🌳', name:'ジェノグラム',   desc:'家系図の作成'},
  {href:'moushiokuri-viewer.html',                ic:'📝', name:'申送ビューア',   desc:'申し送り・バイタル・食事量'},
  {href:'training-plan.html',                     ic:'🏃', name:'機能訓練計画書', desc:'{{通所}} 個別機能訓練計画書', office:'通所'}
];
/* その事業所がこの施設にあるか（2026-12-13 代表者の決定「通所・訪問の無い施設も導入できるようにする」）。
   office の付いたリンク（通所だけのアプリ）は、施設情報に通所が無い施設では出さない。読めない・部品の無い時は出す（今までどおり） */
function appLinkShown(a){
  if(!a||!a.office) return true;
  try{ return !(window.SUFacility&&typeof SUFacility.has==='function'&&SUFacility.has(a.office)===false); }catch(e){ return true; /* 捨ててよい: 確かめられない時は今までどおり出す */ }
}
/* ── 入居者単位リンク（この方を各アプリで開く） ──
   ★載せてよいのは「?masterId= を実際に解釈する受け側が実装済みのアプリ」だけ。
     未実装のアプリを載せると、パラメータが無視されて【前回開いていた別人が選択済みの画面】が開く。
     職員はその方の画面だと信じて入力するため、別人への誤記録に直結する（2026-08-01 レビュー指摘）。
     受け側を実装したら、ここに1行足す（data-contracts.md §9 の手順に従う）。
   ★氏名はURLに載せない。共用端末のアドレスバー補完・履歴に氏名が並ぶうえ、
     受け側が未検証の氏名を「本人確認」として表示すると、かえって取り違えの根拠になる。
     受け側はサーバから引いた正本の氏名を表示する。
   ★訪問診療は別オリジン（別サイト）なので対象外＝素のURLのまま開く。 */
var PER_RESIDENT_APPS={
  'facesheet.html':1,
  'genogram.html':1,
  'weight-record.html':1,                    /* 2026-08-01 受信実装（該当なしは一覧へ逃がす） */
  'care-schedule.html':1,                    /* 2026-08-01 受信実装（該当なしは選択を変えない） */
  '../haiben-record/haiben-record.html':1,   /* 2026-08-01 受信実装（該当なしは選択を空にする） */
  'moushiokuri-viewer.html':1,               /* 2026-08-07 受信実装検証済み（該当なしは通知のみ・?masterId= を解釈） */
  'training-plan.html':1                     /* 2026-09-03 受信実装（?masterId= を形式検証・該当なしは一覧のまま通知） */
};
function residentLink(href,id,name){
  if(id==null||id==='')return href;
  if(!Object.prototype.hasOwnProperty.call(PER_RESIDENT_APPS,href))return href;
  /* ジェノグラムだけは受け口の名前が ?resident=。氏名は渡さない（家族構成図が共有名簿で番号から引く・代表者の決定 2026-11-13） */
  if(href==='genogram.html'){
    return href+'?resident='+encodeURIComponent(id);
  }
  return href+'?masterId='+encodeURIComponent(id);
}
/* 外部URLは http/https 以外を弾く（javascript: 等を踏ませない）。 */
function safeHttpUrl(u){
  var t=String(u==null?'':u).trim();
  if(!t) return '';
  return /^https?:\/\//i.test(t) ? t : '';
}
/* 表示名の {{施設}}{{訪問}}{{通所}} を事業所の呼び名に（施設情報・su-facility.js）。読めない時は一般名 */
function facFill(t){
  if(window.SUFacility && typeof SUFacility.fill==='function') return SUFacility.fill(t);
  return String(t==null?'':t).replace(/\{\{(施設|訪問|通所)\}\}/g,function(a,k){return {'施設':'施設','訪問':'訪問介護','通所':'通所介護'}[k];});
}
function renderAppList(){
  var box=$('appList'); if(!box) return;
  var items=APP_LINKS.filter(appLinkShown);
  var vma=safeHttpUrl(CFG.vmaUrl);
  if(vma) items.push({href:vma, ic:'🩺', name:'訪問診療', desc:'訪問診療の予定・記録（別サイト）'});
  box.innerHTML=items.map(function(a){
    return '<a href="'+esc(a.href)+'" target="_blank" rel="noopener">'+
      '<span class="ai" aria-hidden="true">'+esc(a.ic)+'</span>'+
      '<span class="at"><span>'+esc(facFill(a.name))+'</span><span class="ad">'+esc(facFill(a.desc))+'</span></span></a>';
  }).join('');
  /* 訪問診療URLが未設定のときだけ、設定場所を案内する（毎回は出さない） */
  if(!vma) box.innerHTML+='<p class="applead" style="margin:4px 0 0">訪問診療アプリは「☁️同期設定」でURLを登録すると表示されます。</p>';
}
function openApps(){ renderAppList(); $('mApps').classList.add('on'); navEnter(); }
function closeApps(){ $('mApps').classList.remove('on'); if($('sc-list').classList.contains('on'))navLeave(); }

/* ═══════════ 最新体重（体重管理アプリのデータを読むだけ・向こうは一切変更しない） ═══════════
   同一オリジン（th-su.github.io）なので localStorage を直接読める。
   ★体重の正本は体重管理アプリ。マスタ側の weight は移行時の静的値で古いため使わない。
   ★rec.weight は車椅子控除済みの正味体重（weight-record.html で保存時に計算済み）。補正しない。 */
var WTMGR_KEY='wtmgr_v1';
/* 氏名の正規化は weight-record.html:2248 の suNormName と同一仕様にする。
   ここがズレると名寄せが外れて別人の体重が付く。 */
function wtNormName(s){ return String(s==null?'':s).replace(/\s+/g,'').trim(); }
/* 最新判定のソートキーも weight-record.html:2072-2075 の recDateKey と同一仕様。 */
function wtRecKey(r){ return (r.measuredOn||(r.yearMonth?r.yearMonth+'-01':''))+'#'+(r.createdAt||''); }

/* 体重アプリの localStorage から「uidごとの最新1件」と名寄せ索引を作る。
   体重アプリ未使用の端末・壊れたJSONでは空を返す（一覧は従来どおり表示される）。 */
var _wtRaw=null,_wtCache=null;
function loadWeightSource(){
  var empty={latest:{},midByUid:{},uidByName:{}};
  var db,raw;
  try{
    raw=localStorage.getItem(WTMGR_KEY);
    if(!raw){ _wtRaw=null;_wtCache=null; return empty; }
    /* ★検索は1打鍵ごとに renderRoster を呼ぶ。体重DBはMB級になりうるため
       生文字列が同じ間は再parseしない（打鍵ごとの遅延を出さない）。 */
    if(raw===_wtRaw && _wtCache) return _wtCache;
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
    /* ★体重アプリは数値化に失敗した体重を 0 に丸めて保存する（normalizeRecord）。
       0 を最新値として拾うと「0kg」がカードに出るため、入力バリデーションと同じ
       20〜150kg の範囲外は最新判定から除外する。 */
    var wv=Number(rec.weight);
    if(!isFinite(wv)||wv<20||wv>150) return;
    var uid=String(rec.residentId), k=wtRecKey(rec);
    if(!latest[uid]||k>latest[uid].k) latest[uid]={k:k,weight:wv,on:rec.measuredOn||rec.yearMonth||''};
  });
  /* ★同姓同名が複数いる氏名は名寄せに使わない（別人の体重が付くのを防ぐ）。 */
  var uidByName={};
  Object.keys(nameCount).forEach(function(n){ if(nameCount[n]===1) uidByName[n]=uidOfName[n]; });
  _wtRaw=raw; _wtCache={latest:latest, midByUid:midByUid, uidByName:uidByName};
  return _wtCache;
}

/* 表示中の一覧に対して {masterId: {weight,on}} を作る。 */
function buildWeightIndex(list){
  var idx={}, src=loadWeightSource(), used={};
  // ① masterId 一致（確実な紐付けを優先）
  Object.keys(src.midByUid).forEach(function(uid){
    var w=src.latest[uid], mid=src.midByUid[uid];
    if(!w) return;
    /* 同じ masterId の体重アプリ側レコードが2件ある場合は新しい方を採る
       （列挙順に依存して古い方が勝つのを防ぐ） */
    if(!idx[mid]||w.k>idx[mid].k) idx[mid]=w;
    used[uid]=true;
  });
  /* ★マスタ側の同姓同名も除外する。ここを list（検索・在籍で絞った後）で数えると
     検索文字列によって紐づく相手が変わるため、必ず roster 全体で数える。 */
  var dup={};
  roster.forEach(function(r){ var n=wtNormName(r.name); if(n) dup[n]=(dup[n]||0)+1; });
  // ② 氏名の正規化一致（体重アプリ側に masterId が無い人向け）
  list.forEach(function(r){
    if(idx[String(r.id)]) return;
    var n=wtNormName(r.name);
    if(!n||dup[n]!==1) return;          // マスタ側に同名が複数 → 紐づけない
    var uid=src.uidByName[n];
    if(!uid||used[uid]) return;
    var w=src.latest[uid];
    if(w){ idx[String(r.id)]=w; used[uid]=true; }
  });
  return idx;
}
/* 詳細画面用に1名分だけ取り出す（2026-08-11 追加）。
   ★一覧の weightIdx は renderRoster が作るもので、詳細画面（openResident→renderView）は
     その経路を通らない。ここで roster 全体から作り直す（loadWeightSource が生文字列を
     キャッシュしているので、体重DBが同じ間は再parseされない）。
   ★該当が無ければ null を返し、呼び出し側はマスタの静的値へフォールバックする。
   ★フェイスシートの latestWeightOf と同じ契約。あちらを直したらこちらも直す。 */
function latestWeightOf(masterId){
  if(masterId==null||masterId==='') return null;
  try{
    var idx=buildWeightIndex(roster), k=String(masterId);
    if(!Object.prototype.hasOwnProperty.call(idx,k)) return null;   /* 'constructor' 等を拾わない */
    var w=idx[k];
    return (w&&typeof w.weight==='number')?w:null;
  }catch(e){ return null; }
}
/* 測定日を短く出す。同じ年なら「8/11」、違う年は「2025/8/11」。
   ★セル幅が狭い（A4で約65px）ため、長い文字列を入れると折り返して印刷の高さが増える。
     実測（A4本文幅718px・セル幅1.8倍）: 括弧の中を【4文字まで】に収めれば
     「8/11」「25/12/3」「旧記録」のいずれでも印刷の高さは1pxも増えない。
     5文字（例「移行時点」＋括弧）にすると折り返して +23px(6mm) 増える。 */
function wtShortDate(on){
  var s=String(on||'').slice(0,10), y=String(new Date().getFullYear());
  var m=s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  /* ★括弧内の文字数には印刷の予算がある（実測: これを超えると1行増えて +6mm）。
     今年 → 「8/11」／昨年以前 → 「25/12」（日は落とす。正確な日付はツールチップにある） */
  if(m) return (y===m[1]) ? (+m[2])+'/'+(+m[3]) : m[1].slice(2)+'/'+(+m[2]);
  /* 体重アプリは measuredOn を空で保存できる。その時は対象月（yearMonth）しか無い */
  var m2=s.match(/^(\d{4})-(\d{2})$/);
  if(m2) return (y===m2[1]) ? (+m2[2])+'月' : m2[1].slice(2)+'/'+(+m2[2]);
  return '';
}
/* 詳細画面の「体重」「BMI」に出す値を作る。
   体重の正本は体重管理アプリ。記録があればそれを使い、測定日を添える。
   記録が無い端末・未登録の方は、マスタの静的値に「移行時点」と明示して出す。
   ★BMI に注記は付けない（セルが狭く折り返すため）。体重セルの日付から出所が分かる。 */
function weightView(r){
  var lw=latestWeightOf(r&&r.id), out={};
  if(lw){
    out.val   = lw.weight+' kg';
    out.note  = wtShortDate(lw.on) || '最新';     /* 日付が読めない記録でも出所は示す */
    out.bmi   = calcBMI(r.height, lw.weight);
    out.title = '体重管理アプリの最新値'+(lw.on?('（'+String(lw.on).slice(0,10)+' 測定）'):'')
              + '／同期状況により古い場合があります';
    out.bmiTitle = out.bmi ? ('身長（入居者マスタ）と最新体重で計算'
              +(lw.on?('（'+String(lw.on).slice(0,10)+' 測定）'):'')) : '';
  }else{
    out.val   = r.weight ? (r.weight+' kg') : '';
    /* ★注記を出さない。体重アプリに記録が無い方は【改修前とまったく同じ表示】にして、
       印刷の高さが1pxも変わらないことを構造的に保証する（実測で「旧記録」は+6mm）。
       出所はツールチップで示す。日付が付いていない＝体重アプリの記録ではない、と読める */
    out.note  = '';
    out.bmi   = calcBMI(r.height, r.weight);
    out.title = r.weight ? 'この端末の体重管理アプリに記録が見つかりません。移行時点の値です' : '';
    out.bmiTitle = out.bmi ? '移行時点の体重で計算' : '';
  }
  return out;
}
var weightIdx={};   // renderRoster が毎回作り直す（体重アプリで記録したら再読込で反映）

/* ═══════════ 共通情報の自動コピー（全アプリ連携） ═══════════
   同一オリジンの全ツールが共有する localStorage キーに、識別/表示用の共通項目だけを
   書き出す。各アプリはこれを読み込んで自分の入居者リストへ自動反映する（ネットワーク不要・
   即時・オフライン可）。機微情報（医療・家族連絡先等）は一切含めない。
   ─ 連携契約 ─
     key: 'su_residents_common'
     value: { v:1, updatedAt:ISO, residents:[{masterId,name,kana,room,gender,careLevel,active,height,hospitalized[,dischargeDate]}] }
     ★height（cm・未入力は ''）は 2026-07-31 追加。体重管理アプリの BMI 計算から
       二重入力をなくすために配信する。消費側の作法は「非空ならマスタ常勝で上書き／
       空なら消費側の手入力を温存」。身長は月単位でしか変わらないためマスタを正にできる。
     ★hospitalized（true/false）は 2026-08 追加。入院中の真偽だけで病名等は含めない。
       消費側の作法は「マスタ常勝で自アプリの入院フラグへ反映」。記録は一切消さない。
     ★dischargeDate（YYYY-MM-DD）は active===false の行にだけ載せる（在籍者には載せない）。
       消費側は active=false を退去の「正」として扱い、退去日はこの値を使う（無ければ当日）。
     ★ここに機微情報（病名・処方・家族連絡先・体重の実測値など）は足さない。
       この値は全アプリの端末 localStorage に残るため、増やすほど回収できなくなる。 */
var COMMON_KEY='su_residents_common';
/* この画面がサーバーから名簿を取り直せた時刻（ISO・メモリだけ）。共有名簿に fetchedAt として添える（2026-12-02）。
   共有名簿の updatedAt は「書いた時刻」で、端末の控えの名簿（何週間も前のことがある）を書いた時にも今の時刻になる。
   週間計画は介護度をそろえる時に、この「取り直した時刻」で新しさを決める（取り直せていない時は添えない） */
var rosterFetchedAt_='';
var COMMON_FIELDS=['name','kana','room','gender','careLevel','height','hospitalized'];
function writeCommonRoster(){
  /* ★現場端末では書かない（2026-10-01）。切り替えで roster を空にした後に届いた応答（入院トグル・保存の後処理）が、
     共有名簿を0名・1名で上書きするのを止める。ここは共有名簿の唯一の書き手なので、
     空配信・縮小配信は全消費アプリの名簿を壊す。
     ★名簿を捨てた後、取り直すまで（rosterPurged_）も書かない（事務所PCへ戻した直後に届いた古い応答で縮めない） */
  if(getDeviceRole()==='field'||rosterPurged_)return;
  try{
    var residents=roster.map(function(r){
      var e={masterId:r.id,name:r.name||'',kana:r.kana||'',room:r.room||'',gender:r.gender||'',careLevel:r.careLevel||'',active:r.active!==false,
             height:r.height||''};       // 空文字＝マスタ未登録（消費側は手入力を温存する合図）
      // hospitalized はキーが実在する時だけ配信（無い＝旧GAS/旧キャッシュ。false 捏造で現場フラグを倒さない）
      if('hospitalized' in r)e.hospitalized=!!r.hospitalized;
      // 退去日は退去者の行にだけ載せる（在籍者に退去日を配らない）
      if(e.active===false)e.dischargeDate=_ymd(r.dischargeDate);
      if(Array.isArray(r.targetApps))e.targetApps=r.targetApps.slice(); // 対象アプリのフラグも配信
      return e;
    });
    var cm={v:1,updatedAt:new Date().toISOString(),residents:residents};
    if(typeof rosterFetchedAt_==='string'&&rosterFetchedAt_)cm.fetchedAt=rosterFetchedAt_;
    localStorage.setItem(COMMON_KEY,JSON.stringify(cm));
  }catch(e){/* 共有キャッシュは失敗しても本体運用に影響させない */}
}

/* ═══ 開いていた方も再読み込みで失わない（2026-08-13 管理者の指示・原則11の適用） ═══
   ★このキーだけは「選択中の入居者」＝業務データに紐づく状態なので、通常のUI状態保存
     （タブid・ビューid）とは扱いを分ける。守ること:
     ・保存するのは【利用者Noだけ】。氏名・生年月日・記録は1文字も残さない
     ・**sessionStorage を使う（localStorage ではない）**。理由は下記
     ・復元は openResident(id) 経由＝サーバーから取り直して描く（キャッシュを表示しない）
     ・名簿に居ない番号なら一覧へ倒す（前回の別人を開かない・未知値は既定へ）
     ・URLで画面を指定して開かれた時（?view=bday 等）は復元しない（明示指定が勝つ）
     ・接続先が未設定なら復元しない（詳細は取得できず、エラー画面に固定されるため）
     ・編集画面からの再読み込みは【詳細画面】へ戻す（未保存の入力を復元しない＝
       半端な入力が残ったフォームで保存されるより、開き直してもらう方が安全）
     ・現場端末（su_device_role==='field'）では保存も復元もしない

   ★localStorage にしない理由（2026-08-13 レビュー指摘・2件とも実害の側）:
     ①**タブをまたいで混線する**。別のアプリから新しいタブでこの画面を開いて別の方を見ると、
       先に開いていたタブを再読み込みした時に【その別の方】が出る
     ②**日をまたいで残る**。夕方に詳細を開いたまま閉じた事務所PCが、翌朝いちばんに
       他人の病名・処方・家族連絡先の画面で起動する。CLAUDE.md 介護現場要件9
       「肩越しの覗き見を想定し、詳細は明示操作で開く」と正面から衝突する
     sessionStorage ならタブ単位・タブを閉じたら消えるので、再読み込みでは残りつつ
     ①②が同時に消える（原則11 が求めているのは「リロード」であって「翌日の起動」ではない）。 */
var OPEN_KEY='rmaster_open_id';
function saveOpenId(id){
  try{
    if(id==null||id==='')sessionStorage.removeItem(OPEN_KEY);
    else sessionStorage.setItem(OPEN_KEY,String(id));
  }catch(e){/* 保存できなくても本体の操作は続ける */}
}
function readOpenId(){
  try{var v=sessionStorage.getItem(OPEN_KEY);return(v==null||v==='')?null:v}catch(e){return null}
}

/* 絞り込みも再読み込みで失わない（dev-principles 原則11）。保存するのは種別idのみ。
   VIEW_KEY と同じく配列＋indexOf で照合する（オブジェクトだと 'toString' 等が truthy になる） */
var FILTER_KEY='rmaster_filter';
var FILTERS=['active','out','all'];
var curFilter=(function(){try{var v=localStorage.getItem(FILTER_KEY);return FILTERS.indexOf(v)>=0?v:'active'}catch(e){return'active'}})();
/* ═══════════ 表示パターン（タブ） ═══════════
   タブは「並べ方」だけを変える。検索窓・在籍/退去フィルタは全タブで同じに効く。 */
var VIEW_KEY='rmaster_view';
/* 配列＋indexOf にする。オブジェクトだと VIEWS['toString'] 等が truthy になり
   不正値がそのまま採用されて「どのタブも点灯しないのに標準表示」になる */
var VIEWS=['std','fl2','fl4','kana','adm','bday','meal','mf','cm','lvl','room','fam','hist','md','cert','miss','rev','pho'];   /* pho＝写真つき一覧（2026-12-02 本人指示・resident-photo.js） */
/* ★介護ツールメニューの「誕生日一覧」は ?view=bday でこの画面のタブを直接ひらく。
   アプリを増やさず表示だけを指定する（名簿の取得・端末ガード・同期設定を二重に持たない）。
   ・値は VIEWS のホワイトリスト照合
   ・★URL指定は保存しない（在メモリのみ）。保存すると「入居者マスタ」タイルから開いた時まで
     誕生日ビューになり、名簿を見たい職員が毎回タブを押し直すことになる（2つの導線を独立させる）
   ・URLに view を残すのは、この指定のまま再読込しても留まるため（原則11）。
     職員が自分でタブを選んだ時点で setView が URL から view を外し、以後は保存値が普通に効く
   ・未知の値はURLから外して無視する（この値を作る導線は存在しない。IIFEはDOM構築前に走るので
     ここでトーストは出せない＝出そうとすると例外になる） */
function csvStripViewParam(){
  try{
    var p=new URLSearchParams(location.search);
    if(p.get('view')===null) return;
    p.delete('view');
    var q=p.toString();
    history.replaceState(null,'',location.pathname+(q?'?'+q:'')+location.hash);
  }catch(e){}
}
var curView=(function(){
  var fromUrl=null;
  try{
    var v=new URLSearchParams(location.search).get('view');
    if(v&&VIEWS.indexOf(v)>=0) fromUrl=v;
    else if(v!==null) csvStripViewParam();   // 未知の値は残さない
  }catch(e){/* URLSearchParams 非対応の旧ブラウザ等は保存値で続行 */}
  if(fromUrl) return fromUrl;
  try{var s=localStorage.getItem(VIEW_KEY);return VIEWS.indexOf(s)>=0?s:'std'}catch(e){return'std'}
})();
function paintTabs(){
  Array.prototype.forEach.call($('viewTabs').querySelectorAll('.vtab'),function(b){
    /* 食形態のタブは「配膳・編集用（meal）」と「配布用（mf）」の両方で点灯する（2026-10-16 第1弾） */
    var dv=b.getAttribute('data-v');
    var on=dv===curView||(dv==='meal'&&curView==='mf');
    b.classList.toggle('on',on); b.setAttribute('aria-selected',on?'true':'false');
  });
  Array.prototype.forEach.call(document.querySelectorAll('.mfseg button'),function(b){
    b.setAttribute('aria-pressed', b.getAttribute('data-mfv')===curView?'true':'false');
  });
}
async function setView(v){
  var next=VIEWS.indexOf(v)>=0?v:'std';
  if(next==='rev'&&!revOk_()) next='std';   /* 収支の見通しは管理者だけ（代表者の決定 2026-12-25） */
  var dg0=devGen, cv0=curView;   /* 窓の答えを待つ間に端末の用途・表示が変わったら切り替えない（画面の中の窓・2026-11-13・仮置き） */
  /* ★食形態一覧に未保存の変更があるまま離れさせない（変更はメモリにしか無い）。
     止めた時はタブの点灯も元へ戻す（押した見た目だけ変わって中身が変わらないのを防ぐ） */
  if(curView==='meal'&&next!=='meal'){ var mok=mealLeaveOk('ほかの表示に切り替える'); if(mok!==true&&!(await mok)){ paintTabs(); return } }
  /* 薬効辞書の未保存も同じ（メモリにしか無い） */
  if(curView==='md'&&next!=='md'&&mdDirty&&
     !(await SUDialog.confirm('薬効辞書に未保存の変更があります。\n切り替えると失われます。よろしいですか？'))){ paintTabs(); return }
  if(dg0!==devGen||curView!==cv0){ paintTabs(); return }
  /* ★「失われます」に同意したのだから、本当に捨てる。残すと、破棄したはずの改名（＝旧行の削除）や
     非表示が、あとから別の保存に紛れてサーバーの行を消す（2026-09-08 レビュー M-3）。 */
  if(curView==='md') mdClearPending_();
  curView=next;
  if(window.RMPhoto&&RMPhoto.focusTo) RMPhoto.focusTo(null);   /* 入口から送る途中のカードは、タブを選び直したら捨てる（2026-12-06） */
  try{localStorage.setItem(VIEW_KEY,curView)}catch(e){}
  /* 職員が自分でタブを選んだ時点で、メニュー由来の ?view= 指定を手放す。
     残したままだと、選び直したあとに再読込するたびメニューの指定へ引き戻される */
  csvStripViewParam();
  paintTabs(); paintAdmBar(); paintBdayBar(); paintMealBar(); paintShBars(); renderRoster();
  rmSyncPrintTarget_();   /* ★印刷対象の付け替え。移していない画面では対象なしにする */
  if(curView==='meal') mealLoad(false);   /* 表を出してから取りに行く（進捗を画面に出すため） */
  if(curView==='mf')   mealLoad(false);   /* 配布用も食形態一覧と同じデータ（getMealList）で作る */
  if(curView==='miss'){ bkEnsure(false); mealLoad(false); }   /* 未入力は getBulk＋副食（getMealList）で作る（2026-10-17） */
  if(curView==='adm')  admEnsure();       /* 入居日は名簿に無いので、このタブで1回だけ取る */
  if(curView==='cm'||curView==='lvl'||curView==='cert') bkEnsure(false);  /* CM表・介護度別・認定期限も名簿に無い項目を使う */
  if(curView==='cert') certEnsureFresh_();   /* 保存の後に入った時だけ取り直す（印が無ければ何もしない） */
  if(curView==='fam'||curView==='hist'){ bkEnsure(false); fullEnsure(false); mdEnsure(false); }
  /* ★「最新に取り直す」ボタンは廃止したが、他端末（薬剤師）の更新が永久に見えないのは困る。
     このビューへ入るたびに取り直す。★未保存の変更がある時は取り直さない（入力を捨てないため）。 */
  if(curView==='md'){ bkEnsure(false); fullEnsure(false); mdEnsure(!mdDirty); }
  if(curView==='rev') revEnsure(false);   /* 収支の見通し: 入居日（getBulk）・週間計画の限度額・入院の記録を読む（2026-11-07） */
  if(curView==='pho'){ bkEnsure(false); fullEnsure(false); }   /* 写真つき一覧: 介護度・主治医（getBulk）と病名・定期薬（getListFull）を使う（2026-12-02） */
}

/* ═══════════ 入居日順（2026-09-02 指示） ═══════════
   左に入居年月日・右に既存のカード（押すと詳細へ）。
   ★並び順は保存する UI 状態のみ（原則11）。氏名・記録は1文字も保存しない。 */
/* 入居日は【共有名簿には無い】項目。名簿(getRoster)に足すとGASの貼り替えが要るうえ、
   1つのタブのためだけに全アプリへ配る構造物が太る。食形態一覧が getMealList で
   自前に取るのと同じ作法で、このタブを開いた時に getBulk から1回だけ取る。
   ★メモリのみ（localStorage に業務データを置かない）。★取れなくても一覧は必ず描く。 */
var admMap=null, admLoading=false, admErr='';
function admOf(r){
  if(admMap){ var v=admMap[String(r.id)]; if(v) return v; }
  return _ymd(r.admissionDate);   /* 将来 GAS 側が名簿に載せた時は、そちらも使える */
}
/* 入居日は帳票の控え（bkRows・同じ getBulk）から作る（2026-10-29）。
   以前はこのタブだけで getBulk をもう1回取っていた（起動で bkEnsure が同じものを取り済み）。
   ★控えが取れていればその場で作る。取れていなければ bkEnsure に任せ、終わった所（bkEnsure の終端）で作る。 */
function admFromBk_(){
  if(!bkRows) return false;
  var m={};
  for(var i=0;i<bkRows.length;i++){
    var x=bkRows[i]; if(!x||x.id==null) continue;
    var v=_ymd(x.admissionDate); if(v) m[String(x.id)]=v;
  }
  admMap=m; admErr='';
  return true;
}
/* bkEnsure の終端から呼ぶ。入居日を待っている時・作り済みの時だけ控えから作り直す */
function admAfterBk_(){
  if(!admLoading&&!admMap) return;
  if(admLoading){
    /* ★届いた控えが保存より前のもの（取得中に保存が通った）なら、取り直してから作る。
       取り直しが始まらない時（取得中など）は下で今の控えから作る＝待ちを残さない */
    if(bkStale_&&!bkErr&&!bkLoading){ bkEnsure(true); if(bkLoading) return; }
    if(bkErr||!admFromBk_()){
      /* ★空応答・通信の失敗を成功として扱わない（全員「未登録」の画面を正しい結果として見せない） */
      admErr=/通信/.test(bkErr)?'入居日を取得できませんでした（通信）':'入居日を取得できませんでした';
    }
  } else admFromBk_();
  admLoading=false; paintAdmBar();
  if(curView==='adm') renderRoster();
}
function admEnsure(){
  if(getDeviceRole()==='field') return;   /* ★現場端末では取りに行かない（2026-10-01） */
  if(admMap||admLoading) return;
  if(!rmOn_()){ admErr='入居者マスタの接続先が入っていません。接続設定の「入居者マスタ・フェイスシート」にURLと合言葉を入れてください（画面下の「☁️ 同期設定」からも入れられます）'; paintAdmBar(); return; }
  /* ★保存の後で控えが古い時（bkStale_）は使わずに取り直す（保存した入居日を出すため） */
  if(!bkStale_&&admFromBk_()){ paintAdmBar(); if(curView==='adm') renderRoster(); return; }   // 控えから作れた（呼び出し元は先に描いているので描き直す）
  admLoading=true; admErr=''; paintAdmBar();
  bkEnsure(bkStale_);   /* 取得中なら相乗り・終われば admAfterBk_ が作る */
  if(!bkLoading) admAfterBk_();   // bkEnsure が取りに行けなかった時（URL なし等）に待ちを残さない
}
var ADM_ORDER_KEY='rmaster_adm_order';
var ADM_ORDERS=['desc','asc'];
var admOrder=(function(){
  try{var v=localStorage.getItem(ADM_ORDER_KEY);return ADM_ORDERS.indexOf(v)>=0?v:'desc'}catch(e){return'desc'}
})();
function setAdmOrder(o){
  admOrder=ADM_ORDERS.indexOf(o)>=0?o:'desc';
  try{localStorage.setItem(ADM_ORDER_KEY,admOrder)}catch(e){}
  paintAdmBar(); renderRoster();
}
function paintAdmBar(){
  var bar=$('admBar'); if(!bar) return;
  bar.style.display=(curView==='adm')?'flex':'none';
  Array.prototype.forEach.call(bar.querySelectorAll('.achip'),function(b){
    var on=b.getAttribute('data-o')===admOrder;
    b.classList.toggle('on',on); b.setAttribute('aria-pressed',on?'true':'false');
  });
}
/* 入居日で並べる。同じ日は居室→ヨミで安定させる（日付だけだと描画のたびに順が揺れる）。 */
function byAdmission(a,b){
  var x=admOf(a), y=admOf(b);
  if(x!==y) return (admOrder==='asc') ? (x<y?-1:1) : (x<y?1:-1);
  return byRoom(a,b);
}
function admHtml(list){
  /* ★入居日が無い方を落とさない（居室未登録を「階未設定」に出すのと同じ方針）。
     落とすと画面から消え、入力漏れに誰も気づけない。
     ★旧GAS（ROSTER_EXTRA に admissionDate が無い版）では全員ここに入る＝
       「機能が壊れた」ではなく「サーバー側の貼り替えがまだ」だと分かる文言にする。 */
  var dated=[], none=[];
  list.forEach(function(r){ (admOf(r)?dated:none).push(r); });
  dated.sort(byAdmission); none.sort(byRoom);
  var note=$('admNote');
  if(note) note.textContent=admLoading ? '入居日を取得中…'
    : admErr ? ('⚠ '+admErr+'（下の一覧は入居日なしで出しています）')
    : dated.length ? ('入居日あり '+dated.length+'名'+(none.length?(' ／ 未登録 '+none.length+'名'):''))
    : (list.length?'入居日が登録されている方がいません':'');
  var rows=dated.map(function(r){
    var d=String(admOf(r)).split('-');
    return '<div class="adm-row">'+
      '<div class="adm-d"><span class="yr">'+esc(d[0])+'年</span>'+
        esc(parseInt(d[1],10)+'月'+parseInt(d[2],10)+'日')+'</div>'+
      rcardHtml(r)+'</div>';
  }).join('');
  var noneRows=none.map(function(r){
    return '<div class="adm-row"><div class="adm-d none">入居日<br>未登録</div>'+rcardHtml(r)+'</div>';
  }).join('');
  var h='<div class="admlist">'+rows+'</div>';
  if(none.length) h+='<div class="rsec nofloor" style="margin-top:14px"><h3>入居日が未登録'+
    '<span class="cnt">'+none.length+'名</span></h3><div class="admlist">'+noneRows+'</div></div>';
  return h;
}

/* ═══════════ 誕生日一覧（年度単位） ═══════════
   ★年齢は「年度末＝翌年3月31日時点」。その年度に誕生日を迎えた後の年齢になる。
     例）2026年度: 4/24生まれ→2027-03-31時点で82歳／3/21生まれ→同79歳。
     この定義は管理者の現行の手作り表と一致することを実物で照合済み（2026-08-04）。 */
/* 年度: 4月始まり。1〜3月は前年度に属する。 */
function fyOfDate(d){ return d.getMonth()+1>=4 ? d.getFullYear() : d.getFullYear()-1; }
var bdayFY=fyOfDate(new Date());
/* 年度末（翌年3/31）時点の満年齢。誕生月が1〜3月なら年度末は誕生日の後なので +1 年で数える。 */
function ageAtFyEnd(iso,fy){
  var p=parseIsoDate(iso); if(!p) return '';
  var endYear = (p.m<=3) ? fy+1 : fy;          // その誕生日が属する暦年
  var a=endYear-p.y;
  return (a>=0&&a<140)?a:'';
}
/* ISO(YYYY-MM-DD)を分解。不正・非ISOは null（表示側で素通しさせる） */
function parseIsoDate(iso){
  var s=String(iso==null?'':iso).slice(0,10);
  var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if(!m) return null;
  var y=+m[1],mo=+m[2],d=+m[3];
  /* 存在しない日付（2/31 等）を弾く。うるう年もこれで正しく判定される */
  var t=new Date(y,mo-1,d);
  if(t.getFullYear()!==y||t.getMonth()!==mo-1||t.getDate()!==d) return null;
  return {y:y,m:mo,d:d};
}
/* 和暦（写真の表記に合わせる: S19.04.24）。改元日は境界を含めて厳密に判定する。 */
var ERAS=[
  {c:'R', name:'令和', y:2019, m:5,  d:1},
  {c:'H', name:'平成', y:1989, m:1,  d:8},
  {c:'S', name:'昭和', y:1926, m:12, d:25},
  {c:'T', name:'大正', y:1912, m:7,  d:30},
  {c:'M', name:'明治', y:1868, m:1,  d:25}
];
function fmtWareki(iso){
  var p=parseIsoDate(iso);
  if(!p) return String(iso==null?'':iso);          // 非ISOは原文のまま（勝手に消さない）
  var key=p.y*10000+p.m*100+p.d;
  for(var i=0;i<ERAS.length;i++){
    var e=ERAS[i];
    if(key>=e.y*10000+e.m*100+e.d){
      var n=p.y-e.y+1;
      return e.c+(n<10?'0':'')+n+'.'+(p.m<10?'0':'')+p.m+'.'+(p.d<10?'0':'')+p.d;
    }
  }
  return p.y+'.'+(p.m<10?'0':'')+p.m+'.'+(p.d<10?'0':'')+p.d;   // 明治より前は西暦で出す
}
/* 読み下し形の和暦（例「昭和15年1月1日」）。誕生日一覧の詰めた表記（S15.01.01）とは別用途で、
   詳細画面・印刷・フェイスシートに西暦と並べて出す（2026-08-12 指示）。
   ★明治より前は和暦にしない（元号表を持っていないので、当てずっぽうを出さない）。 */
function fmtWarekiJp(iso){
  var p=parseIsoDate(iso);
  if(!p) return '';
  var key=p.y*10000+p.m*100+p.d;
  for(var i=0;i<ERAS.length;i++){
    var e=ERAS[i];
    if(key>=e.y*10000+e.m*100+e.d){
      var n=p.y-e.y+1;
      return e.name+(n===1?'元':n)+'年'+p.m+'月'+p.d+'日';
    }
  }
  return '';
}
/* 和暦・西暦のどちらで打たれても ISO(YYYY-MM-DD) に直す（2026-08-12 指示）。
   受ける形の例:
     昭和15年1月1日 ／ 昭和15.1.1 ／ 昭和15/1/1 ／ S15.1.1 ／ s15-1-1 ／ 昭和元年12月25日
     1940-01-01 ／ 1940/1/1 ／ 1940年1月1日
   ★読み取れなければ空を返す。**呼び出し側は空のとき元の値を書き換えないこと**
     （読めなかった入力で既存の生年月日を消さない）。
   ★存在しない日付（昭和64年2月30日 等）は parseIsoDate が弾く。 */
function parseAnyDate(input){
  /* 全角の数字・英字（Ｓ１５）も受ける。現場は変換のまま打つことがある */
  var s=String(input==null?'':input).trim()
        .replace(/[０-９Ａ-Ｚａ-ｚ]/g,function(c){return String.fromCharCode(c.charCodeAt(0)-0xFEE0)})
        .replace(/[．。・]/g,'.').replace(/[／]/g,'/').replace(/[－ー―‐]/g,'-')
        .replace(/\s+/g,'');
  if(!s) return '';
  var pad=function(n){ n=+n; return (n<10?'0':'')+n; };
  /* 西暦（4桁始まり） */
  var m=/^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(s);
  if(m) return parseIsoDate(m[1]+'-'+pad(m[2])+'-'+pad(m[3])) ? m[1]+'-'+pad(m[2])+'-'+pad(m[3]) : '';
  /* 和暦 */
  m=/^(明治|大正|昭和|平成|令和|[MTSHRmtshr])(元|\d{1,2})[-/.年](\d{1,2})[-/.月](\d{1,2})日?$/.exec(s);
  if(!m) return '';
  var head=m[1].toUpperCase(), era=null;
  for(var i=0;i<ERAS.length;i++){
    if(ERAS[i].name===m[1] || ERAS[i].c===head){ era=ERAS[i]; break; }
  }
  if(!era) return '';
  var n=(m[2]==='元')?1:+m[2];
  if(!(n>=1)) return '';
  var y=era.y+n-1, mo=+m[3], d=+m[4];
  var iso=y+'-'+pad(mo)+'-'+pad(d);
  if(!parseIsoDate(iso)) return '';
  /* その元号の開始日より前は受け付けない（昭和1年1月1日のような実在しない日付を作らない）。
     終わりは次の元号の開始日で判定する（元号最終年の途中までは有効） */
  var key=y*10000+mo*100+d, start=era.y*10000+era.m*100+era.d;
  if(key<start) return '';
  var idx=ERAS.indexOf(era);
  if(idx>0){ var nx=ERAS[idx-1]; if(key>=nx.y*10000+nx.m*100+nx.d) return ''; }
  return iso;
}
/* 生年月日のセル。西暦を主にして、和暦は小さい文字で添える。
   ★同じ大きさで括弧書きにしてはいけない。セルの幅は行で取り合いなので、
     広げると隣のセルが折り返して印刷が伸びる（体重欄で実測した失敗と同型）。 */
function birthCell(lab,iso){
  var w=fmtWarekiJp(iso);
  return '<div class="cell w-birth"><span class="lab">'+esc(lab)+'</span><span class="val">'+
         esc(fmtJDate(iso)||'　')+(w?'<span class="bd-w">'+esc(w)+'</span>':'')+'</span></div>';
}
function paintBdayBar(){
  var bar=$('bdayBar'); if(!bar) return;
  var on=(curView==='bday');
  bar.style.display=on?'flex':'none';
  document.body.classList.toggle('bday-on',on);   // 印刷CSSをこのビュー限定にするため
  var lab=$('bdayFY'); if(lab) lab.textContent=bdayFY+'年度';
  /* 年度は現在年度の前後5年まで。無制限に押すと全員の年齢が空欄になり、
     「年齢が高い順」の表も意味のない並びのまま印刷されてしまう */
  var base=fyOfDate(new Date());
  if($('bdayPrev'))$('bdayPrev').disabled=(bdayFY<=base-5);
  if($('bdayNext'))$('bdayNext').disabled=(bdayFY>=base+5);
}
/* 誕生日順（4月始まり）と年齢順の2表をA4縦1枚に並べる。
   ★このビューは帳票専用。他の4タブと違い、行をタップしても詳細へは遷移させない
     （紙に起こすための一覧であり、行が押せると印刷前に画面が切り替わって邪魔になる）。 */
function bdayHtml(list){
  /* ★対象は【在籍者のみ】に固定する（2026-09-04 管理者承認）。
     絞り込みチップ（在籍／退去／在籍＋退去）には従わない。従っていた頃は、
     チップが端末ごとに localStorage へ保存されるせいで【同じ表なのに端末で人数が変わり】、
     「在籍＋退去」のままの端末では143名が並んでA4縦1枚に物理的に入らなかった
     （Macは1枚・PCは6枚に割れる、という報告の原因）。
     誕生日を祝うための帳票なので、退去された方を載せる用途がない。 */
  list = (list || []).filter(function(r){ return r && r.active !== false; });
  /* 除外は「未登録」と「書式が不正」を必ず分ける。
     一覧カードには生年月日が出ているのに、この表からだけ消えて「未登録」と説明されると
     現場が欠落に気づけない（編集フォームは非ISOの既存値を温存する設計のため実在しうる）。 */
  var rows=[],noBd=0,badBd=[];
  list.forEach(function(r){
    if(parseIsoDate(r.birthDate)) rows.push(r);
    else if(!String(r.birthDate||'').trim()) noBd++;
    else badBd.push(r);
  });
  /* 表1: 4月始まりの誕生日順（月→日→ふりがな） */
  var byDate=rows.slice().sort(function(a,b){
    var A=parseIsoDate(a.birthDate),B=parseIsoDate(b.birthDate);
    var am=(A.m+8)%12, bm=(B.m+8)%12;              // 4月=0 …… 3月=11
    return am-bm || A.d-B.d || String(a.kana||'').localeCompare(String(b.kana||''),'ja');
  });
  /* 表2: 年齢が高い順（同年齢は誕生日が早い順） */
  var byAge=rows.slice().sort(function(a,b){
    var aa=ageAtFyEnd(a.birthDate,bdayFY), ba=ageAtFyEnd(b.birthDate,bdayFY);
    if(ba!==aa) return (ba||0)-(aa||0);
    var A=parseIsoDate(a.birthDate),B=parseIsoDate(b.birthDate);
    return A.y-B.y || A.m-B.m || A.d-B.d;
  });
  /* 誕生月は同じ月をまとめて縦結合する（写真どおり） */
  var mrow=[],prev=null;
  byDate.forEach(function(r,i){
    var m=parseIsoDate(r.birthDate).m;
    if(m!==prev){ mrow.push({i:i,m:m,n:1}); prev=m; } else { mrow[mrow.length-1].n++; }
  });
  var spanAt={},monAt={};
  mrow.forEach(function(g){ spanAt[g.i]=g.n; monAt[g.i]=g.m; });
  var t1=byDate.map(function(r,i){
    /* 月の変わり目の行に mstart を付け、その行の上辺を太線にする（月の区切りを見やすく） */
    return '<tr'+(spanAt[i]?' class="mstart"':'')+'>'+
      '<td class="bno">'+(i+1)+'</td>'+
      (spanAt[i]?('<td class="bm" rowspan="'+spanAt[i]+'">'+monAt[i]+'</td>'):'')+
      '<td class="bn">'+esc(r.name)+'</td>'+
      '<td class="bd">'+esc(fmtWareki(r.birthDate))+'</td>'+
      '<td class="ba">'+esc(ageAtFyEnd(r.birthDate,bdayFY))+'</td></tr>';
  }).join('');
  var t2=byAge.map(function(r,i){
    return '<tr>'+
      '<td class="bno">'+(i+1)+'</td>'+
      '<td class="bn">'+esc(r.name)+'</td>'+
      '<td class="bd">'+esc(fmtWareki(r.birthDate))+'</td>'+
      '<td class="ba">'+esc(ageAtFyEnd(r.birthDate,bdayFY))+'</td></tr>';
  }).join('');
  var today=new Date();
  var stamp=today.getFullYear()+'.'+(today.getMonth()+1)+'.'+today.getDate();
  /* 書式が不正な方は紙から消さず、氏名だけ末尾に出して確認を促す */
  var badLine = badBd.length
    ? '<div class="bday-bad">生年月日の書式が不正で表に載せられませんでした（要確認）：'+
        badBd.map(function(r){return esc(r.name)}).join('・')+'</div>'
    : '';
  var notes=[];
  if(noBd) notes.push('生年月日が未登録の'+noBd+'名は除く');
  if(badBd.length) notes.push('書式が不正な'+badBd.length+'名は下記');
  var base=fyOfDate(today);
  var fyNote = (bdayFY!==base) ? '　※'+bdayFY+'年度の表示（年齢は'+(bdayFY+1)+'年3月31日時点）' : '';
  /* ★どの絞り込みで出した紙かを必ず残す。
     この画面は検索欄と在籍/退去チップが効くが、印刷ではどちらも紙に写らない。
     残さないと「一部だけの表」が完全な一覧に見え、誕生会の対象者が漏れる。
     在籍フィルタは端末に保存されるため、前回「退去」のままの端末もありうる。 */
  /* ★この表は絞り込みに関係なく在籍者のみ（上の filter）。紙にもそう書く。
     「一部だけの表」が完全な一覧に見えると誕生会の対象者が漏れるため、範囲は必ず紙に残す。 */
  var scope='在籍のみ';
  var qNow=(($('q')&&$('q').value)||'').trim();
  var scopeNote='　／　対象 '+scope+(qNow?'　／　検索「'+esc(qNow)+'」で絞り込み中':'');
  return '<div class="bday-sheet" id="bdaySheet">'+
    '<div class="bday-hd"><div class="bt1">☆誕生日一覧☆</div>'+
      '<div class="bt2">'+bdayFY+'年度　誕生日後の年齢</div></div>'+
    '<div class="bday-2col">'+
      '<div class="bcol"><div class="bcol-t">誕生日順</div>'+
        '<table class="btbl bt-date"><thead><tr><th>No.</th><th>誕生月</th><th>利用者名</th><th>生年月日</th><th>年齢</th></tr></thead><tbody>'+t1+'</tbody></table></div>'+
      '<div class="bcol"><div class="bcol-t">年齢順</div>'+
        '<table class="btbl bt-age"><thead><tr><th>No.</th><th>利用者名</th><th>生年月日</th><th>年齢</th></tr></thead><tbody>'+t2+'</tbody></table></div>'+
    '</div>'+
    badLine+
    '<div class="bday-ft">'+rows.length+'名'+
      (notes.length?'（'+notes.join('／')+'）':'')+fyNote+scopeNote+
      '　／　印刷日 '+stamp+'</div>'+
  '</div>';
}
/* 居室 → 階。daycare-roster.html の roomToFloor と同一仕様（判定を2箇所でずらさない）。
   全角数字は半角へ寄せる（自由テキスト欄のため "２０１" の混入がありうる）。
   0 = 階を判定できない（居室未登録・1/2以外で始まる） */
function roomToFloor(room){
  /* ★2026-09-24: 階の決め方は施設情報（facility-profile.json の floors・su-facility.js）に従う。
     既定は１階・２階＝これまでと同じ「居室番号の先頭が 1 か 2」。読めない時もこの既定で判定する */
  if(window.SUFacility && typeof SUFacility.floorOf==='function') return SUFacility.floorOf(room);
  var s=String(room==null?'':room).trim()
    .replace(/[０-９]/g,function(c){return String.fromCharCode(c.charCodeAt(0)-0xFEE0)});
  var m=s.match(/^([12])/);
  return m?parseInt(m[1],10):0;
}
/* 階の見出し（１階 など）。施設情報の floors から引く */
function floorLbl(no){
  return (window.SUFacility && typeof SUFacility.floorLabel==='function') ? SUFacility.floorLabel(no) : (no===1?'１階':no===2?'２階':no+'階');
}
/* 居室番号の数値順（"99" より "101" が後ろ。文字列比較だと逆になる） */
function roomNo(room){
  var s=String(room==null?'':room).replace(/[０-９]/g,function(c){return String.fromCharCode(c.charCodeAt(0)-0xFEE0)});
  var m=s.match(/\d+/); return m?parseInt(m[0],10):9e15;   // 居室番号なし＝末尾へ（ES5 のため MAX_SAFE_INTEGER は使わない）
}
function byRoom(a,b){ return roomNo(a.room)-roomNo(b.room)
  || String(a.kana||'').localeCompare(String(b.kana||''),'ja'); }
function byKana(a,b){ return String(a.kana||a.name||'').localeCompare(String(b.kana||b.name||''),'ja'); }

/* 五十音の行分け。ヨミの先頭文字を清音・大書き・ひらがなに正規化してから分類する。
   （ヤマダ/やまだ→や行、が→か行、ぱ→は行、ぁ→あ行） */
var KANA_BASE={'が':'か','ぎ':'き','ぐ':'く','げ':'け','ご':'こ','ざ':'さ','じ':'し','ず':'す','ぜ':'せ','ぞ':'そ',
  'だ':'た','ぢ':'ち','づ':'つ','で':'て','ど':'と','ば':'は','び':'ひ','ぶ':'ふ','べ':'へ','ぼ':'ほ',
  'ぱ':'は','ぴ':'ひ','ぷ':'ふ','ぺ':'へ','ぽ':'ほ','ゔ':'う',
  /* 旧かな・小書き。ヰ/ヱ/ヵ/ヶ もカタカナ→ひらがな変換後にここへ落ちる。
     現代仮名遣いの読みに合わせる（ゐ→い・ゑ→え）。高齢入居者の名簿では実際に起こりうる */
  'ゐ':'い','ゑ':'え','ゕ':'か','ゖ':'け',
  'ぁ':'あ','ぃ':'い','ぅ':'う','ぇ':'え','ぉ':'お','っ':'つ','ゃ':'や','ゅ':'ゆ','ょ':'よ','ゎ':'わ'};
var KANA_ROWS=[['あ行','あいうえお'],['か行','かきくけこ'],['さ行','さしすせそ'],['た行','たちつてと'],
  ['な行','なにぬねの'],['は行','はひふへほ'],['ま行','まみむめも'],['や行','やゆよ'],
  ['ら行','らりるれろ'],['わ行','わをん']];
/* 半角カタカナ → ひらがな（0xFF66「ｦ」起点の並び順そのまま）。
   長年運用のスプレッドシートは半角カナが混ざりうる。寄せないと「その他」に落ちる。 */
var KANA_HALF='をぁぃぅぇぉゃゅょっーあいうえおかきくけこさしすせそたちつてとなにぬねのはひふへほまみむめもやゆよらりるれろわん';
function kanaRowOf(r){
  var s=String(r.kana||'').trim();
  if(!s) return '';                                  // ヨミが無い人は「その他」へ（落とさない）
  var c=s.charAt(0);
  var cd=c.charCodeAt(0);
  if(cd>=0x30A1&&cd<=0x30F6) c=String.fromCharCode(cd-0x60);      // 全角カタカナ→ひらがな
  else if(cd>=0xFF66&&cd<=0xFF9D) c=KANA_HALF.charAt(cd-0xFF66);  // 半角カタカナ→ひらがな
  c=KANA_BASE[c]||c;
  for(var i=0;i<KANA_ROWS.length;i++){ if(KANA_ROWS[i][1].indexOf(c)>=0) return KANA_ROWS[i][0]; }
  return '';                                         // ひらがな以外（英字等）も「その他」へ
}
/* 1人分のカード。全タブで同じ見た目にする（一貫性） */
function rcardHtml(r){
  /* ★既存の居室・介護度・退去タグの並びは動かさない（現場の見慣れた順序を壊さない）。
     生年月日・身長・体重はその後ろに足し、値が無い項目はタグごと出さない。 */
  var w=weightIdx[String(r.id)];
  /* tabindex・role … キーボードと読み上げでも開けるように（2026-12-23）。Enter・Space は下の押す処理と同じ所で受ける */
  return '<div class="rcard" data-id="'+esc(r.id)+'" tabindex="0" role="button">'+
    /* 入院中の札は氏名と同じ行の右端（2026-12-26 本人指示）。札の無い方の並びは前のまま */
    (r.hospitalized?'<div class="nmr"><div class="nmk">':'')+
    '<div class="nm">'+esc(r.name)+'</div>'+
    (r.kana?'<div class="kn">'+esc(r.kana)+'</div>':'')+
    (r.hospitalized?'</div><span class="tag hosp">入院中</span></div>':'')+
    '<div class="meta">'+
      (r.room?'<span class="tag room">'+esc(r.room)+'号室</span>':'')+
      (r.careLevel?'<span class="tag care">'+esc(r.careLevel)+'</span>':'')+
      (r.active===false?'<span class="tag out">退去</span>':'')+
      (r.birthDate?'<span class="tag bd">'+esc(fmtJDate(r.birthDate))+'生</span>':'')+
      (r.height?'<span class="tag ht">'+esc(r.height)+'cm</span>':'')+
      (w?'<span class="tag wt" title="この端末の体重管理アプリにある最新値（同期状況により古い場合があります）">'+esc(w.weight)+'kg'+(w.on?'（'+esc(String(w.on).slice(0,10))+'）':'')+'</span>':'')+
      /* 利用者No（2026-12-07 本人指示・位置は仮置き）。点検の紙やほかの画面が番号だけで示す方を、一覧で辿れるように。
         ★既存の札の並びは動かさず末尾に足す。画面だけ（紙には出さない・.tag.no は @media print で隠す） */
      (r.id!=null&&String(r.id)!==''?'<span class="tag no">No.'+esc(r.id)+'</span>':'')+
      /* 記録の完成度（2026-12-17 本人指示・位置は仮置き）。番号の札の後ろ。画面だけ・現場の端末では出さない（rcTagHtml_ は resident-master-view.js） */
      (typeof rcTagHtml_==='function'?rcTagHtml_(r):'')+
    '</div></div>';
}
/* ── 「標準」＝行で並べる（2026-12-26 本人指示）──
   PC は階ごとの表を左右に2つ（1人2段）、スマホは見出しの無い1人2段。形は CSS（RROW-BEGIN）が幅で切り替え、中身は1通りだけ作る。
   ★並び順は一覧の並び（居室→ふりがな）のまま階に分けるだけ。階が決まらない方は「階未設定」に出す（落とさない） */
var RR_IC_H='<svg class="rr-ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.8v3.8M8 10.9v.2"/></svg>';
var RR_IC_L='<svg class="rr-ic" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.2 14.4 13.6H1.6Z"/><path d="M8 6.6v3.2M8 11.6v.2"/></svg>';
/* 体重の測った日を短く出す（12/18）。11か月より前は年を付ける（前の年の同じ月と読み違えないように） */
function rrDay_(on){
  var m=/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/.exec(String(on||'')); if(!m) return '';
  var n=new Date(), old=(n.getFullYear()-m[1])*12+(n.getMonth()+1-m[2])>=11;
  return old?m[1]+'/'+parseInt(m[2],10):m[3]?parseInt(m[2],10)+'/'+parseInt(m[3],10):parseInt(m[2],10)+'月';
}
/* 1人分の行。押すと箱と同じ動き。記録の完成度は箱の札と同じ値（rcOf_・resident-master-view.js） */
function rrowHtml(r){
  var w=weightIdx[String(r.id)], d=w?rrDay_(w.on):'', hz=!!r.hospitalized, out=r.active===false;
  var c=typeof rcOf_==='function'?rcOf_(r):null, low=!!(c&&c.low);
  return '<div class="rrow'+(hz?' wn':'')+(hz||out||low?' st':'')+((hz||out)&&low?' st2':'')+'" data-id="'+esc(r.id)+'" tabindex="0" role="button">'+
    '<span class="rr-room">'+(r.room?esc(r.room):'—')+'</span>'+
    '<span class="rr-nk"><span class="nm">'+esc(r.name)+'</span>'+(r.kana?'<span class="kn">'+esc(r.kana)+'</span>':'')+'</span>'+
    '<span class="rr-care"><span class="rr-lv">'+(r.careLevel?esc(r.careLevel):'—')+'</span>'+
      (hz||out?'<span class="rr-st">'+(out?'<span class="rr-out">退去</span>':'')+(out&&hz?' ':'')+(hz?'<span class="rr-hs">'+RR_IC_H+'入院中</span>':'')+'</span>':'')+'</span>'+
    '<span class="rr-bd">'+(r.birthDate?esc(fmtJDate(r.birthDate)):'—')+'</span>'+
    '<span class="rr-body"><span class="rr-kg"'+(w?' title="この端末の体重管理アプリにある最新値（'+esc(String(w.on||'').slice(0,10))+'・同期状況により古い場合があります）"':'')+'>'+
      (w?esc(w.weight)+'kg'+(d?'<span class="rr-on">（'+esc(d)+'）</span>':''):'体重 —')+'</span>'+
      '<span class="rr-ht">'+(r.height?esc(r.height)+'cm':'身長 —')+'</span></span>'+
    '<span class="rr-rec">'+(c?'<span class="rr-rc '+(low?'rr-low':'rr-full')+'" title="'+esc(c.title)+'">'+(low?RR_IC_L+'欠け ':'')+c.pct+'%</span>':'')+
      (r.id!=null&&String(r.id)!==''?'<span class="rr-no">No.'+esc(r.id)+'</span>':'')+'</span></div>';
}
function rrSecHtml_(title,people,nofloor){
  var short=!nofloor&&title.length<=3;   /* 長い階の名前・階未設定は、見出しの行の上に1行で出す */
  return '<section class="rr-sec'+(nofloor?' nofloor':'')+(people.length?'':' rr-zero')+'" role="group" aria-label="'+esc(title)+' '+people.length+'名">'+
    (short?'':'<h3>'+esc(title)+'</h3>')+
    '<div class="rr-head" aria-hidden="true"><span class="rr-fl">'+(short?esc(title):'居室')+'</span><span>氏名<small>'+people.length+'名</small></span><span>介護度</span><span>生年月日</span><span>体重・身長</span><span class="rr-hrec">記録・No.</span></div>'+
    (people.length?people.map(rrowHtml).join(''):'<p class="rr-none">該当する方はいません</p>')+'</section>';
}
/* 階の番号は施設情報の floors() だけから作る（フェイスシートの fsFloorNos_ と同じ考え方・読めない時は１階・２階） */
function stdFloorNos_(){
  var fs=null, out=[];
  try{ fs=(window.SUFacility&&typeof SUFacility.floors==='function')?SUFacility.floors():null; }catch(e){ fs=null; /* 捨ててよい: 読めない時は既定の2階建て */ }
  (Array.isArray(fs)?fs:[]).forEach(function(x){ var n=x&&x.no; if(typeof n==='number'&&n%1===0&&n>=1&&n<=9&&out.indexOf(n)<0) out.push(n); });
  return (out.length?out:[1,2]).sort(function(a,b){return a-b});
}
var stdFloorSig_=null;
function stdSigOf_(){ return stdFloorNos_().map(function(n){return n+floorLbl(n)}).join('/'); }
function stdHtml_(list){
  var nos=stdFloorNos_(), fb={0:[]}; stdFloorSig_=stdSigOf_();
  nos.forEach(function(n){fb[n]=[]});
  list.forEach(function(r){var f=roomToFloor(r.room);(fb[f]||fb[0]).push(r)});
  return '<div class="rr-wrap">'+nos.map(function(n){return rrSecHtml_(floorLbl(n),fb[n])}).join('')+
    (fb[0].length?rrSecHtml_('階未設定（居室が未登録・'+nos.join('/')+'以外で始まる）',fb[0],true):'')+'</div>';
}
/* 施設情報が描いた後に届き、階が変わった時だけ描き直す */
function stdFloorOnFacility_(){
  var sc=$('sc-list');
  if(stdFloorSig_===null||curView!=='std'||!sc||!sc.classList.contains('on')||stdSigOf_()===stdFloorSig_) return;
  renderRoster();
}
/* 上に貼り付く見出しの高さを写す（表の見出しの行が、画面の見出しの下に隠れないように） */
function rrTop_(){
  var h=typeof document!=='undefined'?document.querySelector('.hdr'):null, b=$('rosterBox');
  if(h&&b&&b.style) b.style.setProperty('--rr-top',h.offsetHeight+'px');
}
/* 人数の横に、行の色・印の意味を添える（決まった文だけ）。人数の欄は読み上げの欄（aria-live）なので、別の要素に出す */
function rrKeys_(texts){
  var el=$('rosterKeys'); if(!el) return;
  el.textContent=''; el.hidden=!texts.length;
  texts.forEach(function(t){ var s=document.createElement('span'); s.textContent=t; el.appendChild(s); });
}
document.addEventListener('DOMContentLoaded',function(){
  window.addEventListener('resize',rrTop_);
  try{ if(window.SUFacility&&typeof SUFacility.onReady==='function') SUFacility.onReady(function(){ setTimeout(stdFloorOnFacility_,0); }); }catch(e){ /* 捨ててよい: 読み口が無ければ既定の2階建てのまま */ }
});
/* 検索語が利用者Noの形（「122」「No122」「No.122」「№122」・全角数字も可）なら数字だけを返す。違えば ''。
   ★番号は【完全一致】で引く（「12」で 112・120 を拾わない）。氏名・ふりがな・居室の部分一致は今のまま */
function rmNoQuery_(q){
  var s=String(q||'').replace(/[０-９]/g,function(c){return String.fromCharCode(c.charCodeAt(0)-0xFEE0);})
    .replace(/\s+/g,'').replace(/^(?:no\.?|ｎｏ[\.．]?|№|利用者no\.?|番号)/i,'');
  return /^\d{1,9}$/.test(s)?String(parseInt(s,10)):'';
}
function secHtml(title,people,extraClass){
  if(!people.length) return '';                      // 該当者ゼロの区画は見出しごと出さない
  return '<div class="rsec'+(extraClass?' '+extraClass:'')+'"><h3>'+esc(title)+
    '<span class="cnt">'+people.length+'名</span></h3><div class="rlist">'+
    people.map(rcardHtml).join('')+'</div></div>';
}

/* 一覧の並べ替えの比べ方（2026-10-28）。localeCompare(…,'ja') は呼ぶたびに比べ方の表を作り直して遅い
   （起動のたび・検索の1打鍵ごとに通る）。同じ 'ja' の Intl.Collator を1つ作って使い回す＝並び順は同じ。
   作れない古いブラウザでは今までの localeCompare に戻す */
var rmJaCmp_=(function(){
  try{ var c=new Intl.Collator('ja'); return function(a,b){ return c.compare(a,b); }; }
  catch(e){ return function(a,b){ return a.localeCompare(b,'ja'); }; }
})();
function renderRoster(){
  var q=($('q').value||'').trim().toLowerCase();
  var box=$('rosterBox');
  var qNo=rmNoQuery_(q);
  var list=roster.filter(function(r){
    if(curFilter==='active'&&r.active===false)return false;
    if(curFilter==='out'&&r.active!==false)return false;
    if(q){var hay=((r.name||'')+' '+(r.kana||'')+' '+(r.room||'')).toLowerCase();
      if(hay.indexOf(q)<0&&!(qNo&&String(r.id)===qNo))return false}
    return true;
  }).sort(function(a,b){return rmJaCmp_(String(a.room||''),String(b.room||''))||rmJaCmp_(String(a.kana||''),String(b.kana||''))});
  /* 体重の索引は描画のたびに作り直す。体重アプリで記録した後、再読込すれば反映される。
     体重アプリ未使用の端末では空になり、体重タグが出ないだけで一覧は従来どおり出る。 */
  try{ weightIdx=buildWeightIndex(list); }catch(e){ weightIdx={}; }   // 体重が出ないだけで一覧は必ず描画する
  var cntEl=$('rosterCount');
  if(cntEl) cntEl.textContent=list.length?(list.length+'名'):'';
  if(cntEl&&cntEl.classList) cntEl.classList.toggle('rr-on-std',curView==='std');   /* 「標準」の画面の幅と人数の字（0名の時も幅を変えない） */
  rrKeys_([]);
  /* ★食形態一覧は【自前のデータ】（getMealList）で描く。共有名簿が空でも表は出せるので、
     下の「入居者がいません」より手前で片付ける。件数はビュー専用バーに出す。 */
  /* ★帳票ビューは母集団が roster（絞り込み前）なので、絞り込み後の件数を出すと
     シート脚注の人数と食い違う。meal と同じく空にする */
  if(cntEl && (curView==='cm'||curView==='lvl'||curView==='fam'||curView==='hist'||curView==='md'))
    cntEl.textContent='';
  if(cntEl && curView==='cert') cntEl.textContent='';   /* 認定期限も同じ（母集団は shBase＝絞り込み前） */
  if(cntEl && curView==='miss') cntEl.textContent='';   /* 未入力も同じ（2026-10-17） */
  if(curView==='rev'){
    /* 収支の見通し（2026-11-07）。母集団は名簿の絞り込み前なので、検索語・絞り込みで0名でも「該当なし」にしない。
       ★1分ごとの読み直し・裏の読み込みの終わりは、数字の部分（#revMain）だけを差し替える＝入力欄・予定の欄・押そうとした部品を消さない。
       画面全体を作り直すのは、初めて開いた時と本人の操作（REV.force）の時だけ */
    if(cntEl) cntEl.textContent='';
    if(!REV.force&&getDeviceRole()!=='field'&&$('revRoot')&&box.contains($('revRoot'))){ revRedrawMain_(); return; }
    REV.force=false;
    box.innerHTML=revHtml();
    revPaintForm_();
    revVac_(false);   /* 空室と案件の節（2026-12-25） */
    revBill_();   /* 月の請求の下書き（2026-12-26・開いている時だけ描く） */
    revSb_();   /* 同一建物減算の差の見込み（2026-12-31・開いている時だけ描く） */
    revMs_();   /* 改定のもしも（2027-01-02・開いている時だけ描く） */
    return;
  }
  if(curView==='meal'){
    if(cntEl) cntEl.textContent='';
    box.innerHTML=mealHtml(q);
    mealBindCells(box);
    /* ★ここでは用紙フィット（fitMealSheet）を掛けない。検索は1打鍵ごとにこの関数を通るので、
       毎回かけると二分探索＋充填で数十回の強制レイアウトが走り、入力が引っかかる
       （2026-08-24 レビュー指摘 M-4）。画面に要るのは氏名列の幅だけなので軽い方だけ掛ける。
       用紙に収まるかの判定と警告は「取得のあと」と「印刷の直前」に行う。 */
    mealScreenReset_();
    paintMealBar();
    return;
  }
  /* 食形態一覧表（配布用）も自前のデータ（getMealList）で描く。★検索窓は効かせない
     （配る紙が一部の方だけになるのを防ぐ。母集団は在籍の全員） */
  if(curView==='mf'){
    if(cntEl) cntEl.textContent='';
    box.innerHTML=mfHtml();
    fitMfSheet();
    paintShBars();
    return;
  }
  /* 写真つき一覧（2026-12-02 本人指示）。母集団は名簿の絞り込み前なので、検索語で0名でも「該当なし」にしない。描画は resident-photo.js */
  if(curView==='pho'){
    if(cntEl) cntEl.textContent='';
    if(window.RMPhoto) RMPhoto.listRender(box);
    else box.innerHTML='<div class="empty">写真つき一覧の部品を読み込めませんでした。ページを読み込み直してください</div>';
    return;
  }
  if(!list.length){box.innerHTML='<div class="empty">'+(roster.length?'該当する入居者がいません':'入居者がいません。「同期設定」でURLを設定するか「新規」で登録してください')+'</div>';
    /* 接続先が無い時は、何が足りないかと接続設定へのリンクを添える（2026-11-02 便4・現場端末は接続設定を使わないので出さない） */
    if(!roster.length&&!rmOn_()&&getDeviceRole()!=='field'){ if(box.firstChild) box.firstChild.appendChild(rmNoUrlGuide_()); }
    return}
  var html;
  if(curView==='fl2'||curView==='fl4'){
    /* ★階が判定できない人（居室未登録等）を必ず「階未設定」として出す。
       落とすと画面から消え、誰も気づけない（daycare-roster と同じ方針）。 */
    /* 区画は １階・２階 と、施設情報の floors にある3階以上（下の階から・2026-11-14 第6段 K5）。3階以上が無ければ今と同じ並び */
    var fNos=[1,2]; ((window.SUFacility&&typeof SUFacility.floors==='function')?SUFacility.floors():[]).forEach(function(x){ if(x&&x.no>2&&fNos.indexOf(x.no)<0) fNos.push(x.no); }); fNos.sort(function(a,b){return a-b});
    var fb={0:[]}; fNos.forEach(function(n){fb[n]=[]});
    list.forEach(function(r){var f=roomToFloor(r.room);(fb[f]||fb[0]).push(r)});
    fNos.forEach(function(n){fb[n].sort(byRoom)}); fb[0].sort(byKana);
    var secs=fNos.map(function(n){return secHtml(floorLbl(n)+'入居者',fb[n])}),
        s0=secHtml('階未設定（居室が未登録・'+fNos.join('/')+'以外で始まる）',fb[0],'nofloor');
    html=(curView==='fl2')
      // 左右に1列ずつ。階未設定はその下に全幅で。
      // ★片側が0名でも空の div を置く。置かないと残った側が左列に寄り「左=1階」が崩れる
      ? '<div class="fl-2col">'+secs.map(function(x){return x||'<div></div>'}).join('')+'</div>'+s0
      : '<div class="fl-4col">'+secs.join('')+s0+'</div>';    // 上に1階4列・下に2階4列（3階以上はその下・K5）
  }else if(curView==='kana'){
    var bucket={},other=[];
    list.forEach(function(r){var k=kanaRowOf(r); if(!k){other.push(r);return} (bucket[k]=bucket[k]||[]).push(r)});
    html=KANA_ROWS.map(function(p){
      var a=bucket[p[0]]; if(!a) return '';
      return secHtml(p[0],a.sort(byKana));
    }).join('')+secHtml('その他',other.sort(byKana),'nofloor');   // ヨミ未登録・五十音で分類できないヨミ
  }else if(curView==='adm'){
    html=admHtml(list);
  }else if(curView==='bday'){
    html=bdayHtml(list);
  }else if(curView==='cm'){
    html=cmHtml();
  }else if(curView==='lvl'){
    html=lvlHtml();
  }else if(curView==='room'){
    html=roomHtml();
  }else if(curView==='fam'){
    html=famHtml();
  }else if(curView==='hist'){
    html=histHtml();
  }else if(curView==='md'){
    html=mdHtml();
  }else if(curView==='miss'){
    html=(typeof rcBlockHtml_==='function'?rcBlockHtml_():'')+missHtml();   /* 記録の完成度の表を未入力の上に（2026-12-17 本人指示・位置は仮置き） */
  }else if(curView==='cert'){
    html=certHtml();
  }else{
    html=stdHtml_(list);
    /* 黄色の行・欠けの意味を、人数の横に添える（その行がある時だけ） */
    rrKeys_((list.some(function(r){return r.hospitalized})?['黄色の行＝入院中']:[]).concat(html.indexOf('rr-low')>=0?['欠け＝決めた項目に空きがある方']:[]));
    rrTop_();
  }
  box.innerHTML=html;
  Array.prototype.forEach.call(box.querySelectorAll('.rcard,.rrow'),function(el){
    el.addEventListener('click',function(){openResident(this.getAttribute('data-id'))});
    el.addEventListener('keydown',function(e){
      if(e.target!==this||(e.key!=='Enter'&&e.key!==' ')||e.isComposing) return;
      e.preventDefault();openResident(this.getAttribute('data-id'));
      var vb=$('viewBox'); if(vb){vb.tabIndex=-1;vb.style.outline='none';vb.focus({preventScroll:true});}   /* 開いた先へ移す（位置が画面の先頭に戻っていた） */
    });
  });
  if(curView==='bday') fitBdaySheet();
  try{ certBadgePaint_(); }catch(e){}   /* 名簿が変わったら数え直す（2026-10-16 第2弾） */
  if(curView==='cm')   fitCmSheet();
  if(curView==='lvl')  fitLvlSheet();
  if(curView==='room') fitRoomScreen_();   /* 文字の大きさを当てる（計算で決める・2026-10-23） */
  /* ★ここでは fitHistSheet を掛けない。検索は1打鍵ごとにこの関数を通るので、毎回かけると
     248行×最大6サイズ＝1488回の文字幅計測に加え、表全体の強制レイアウトが6往復走って
     入力が引っかかる（食形態一覧で 2026-08-24 に同じ判断をしている）。
     しかも hist の母集団は検索を見ないので出力は1pxも変わらない＝丸ごと無駄仕事。
     採寸は「取得のあと」と「印刷の直前」に行う。 */
}
