/* ═════════ 💴 収支の見通し（2026-11-07 本人指示「ゴール：」）═════════
   施設の利用料（介護度ごとの月額・前払い）と介護報酬（週間計画の限度額−2000単位・2か月後の月末に入金）を、
   月ごとのグラフと表で見る。計算の規則は revenue-calc.js（純関数・check/unit/revenue_calc_test.js）。
   ★読むだけ。入居者マスタ・週間計画には1バイトも書かない。
   ★書くのは「入院中に止まる分」の食費と光熱費の月額（共通 DB の rev_absent_stop・統合 0261）と、「生活保護の方の利用料」の月額（rev_welfare_fee・統合 0267）だけ。
     どちらも事業者ごとに1つなので全部の端末に効く。端末には残さない。
   ★自費サービスの使用と単価は「💴 自費サービス」の正本（共通 DB の res_svc_list）を読むだけで、ここに入力欄を作らない。数え方は res-svc-calc.js（本人指示 2026-12-26）。
     使用・単価・生活保護の印は画面のメモリだけ。端末・住所・console・su-errors に残さない。
   ★端末に残すのは表示の選び（期間・入金/発生）と施設の利用料の表（金額だけ）だけ。氏名・介護度・入院の記録・見通しに足した予定は残さない（メモリだけ）。
   ★現場端末では取りに行かない・出さない。
   ★管理者（2段階認証まで済ませたログイン）だけ。事務所のアカウントにはボタンも中身も出さず、計算のための読み取りもしない（代表者の決定 2026-12-25）。
     直リンク（?view=rev）・前に開いていた表示の控え（rmaster_view）からも開けない。隠すのは集計した金額の画面で、もとの記録の権限は変えていない。
   ★上の「空室と案件」の節（本人指示 2026-12-25）は rm-vacancy.js と vacancy-calc.js。ここは置き場（#revVac）と、読む・捨てるの合図だけを持つ。
   ★入院の期間は入居者マスタの入院/復帰の記録（stateLog）から作る。stateLog は getBulk に無いので、対象の方の分を getResident で1人ずつ読む（同時3本）。 */
var REV_UI_KEY='rmaster_rev_ui', REV_FEES_KEY='rmaster_rev_fees';
var REV_DEFAULT_LIMITS={'要支援1':5032,'要支援2':10531,'要介護1':16765,'要介護2':19705,'要介護3':27048,'要介護4':30938,'要介護5':36217};   /* 週間計画の報酬マスタの既定と同じ（読めなかった時だけ使い、画面に出す） */
/* ── 管理者かの確かめ（薬情の取り込みの入口 yjGate_ と同じ作法）──
   revSt_: wait＝確かめ中／ok＝管理者／no＝管理者でない／err＝確かめられなかった。ok の時だけ読む・計算する・出す。
   again: 開いた後の確かめ直し（画面に戻った時・別のタブでログインが変わった時）。答えが届くまで今の表示のまま、
   通信の失敗では変えない。管理者でなくなったと分かったら、中身を捨てて標準の一覧へ戻す */
var revSt_='wait', revGateGen_=0;
function revOk_(){ return revSt_==='ok'&&getDeviceRole()!=='field'; }
function revGate_(again, fresh){
  var gen=++revGateGen_, dg=devGen;
  function set(s){
    var was=revSt_; revSt_=s;
    var b=$('viewTabs').querySelector('.vtab[data-v="rev"]'); if(b) b.hidden=!revOk_();
    if(revOk_()){ if(curView==='rev'&&was!=='ok'){ revEnsure(false); revRedraw_(); } else { revBack_(); if(window.RmVacancy) window.RmVacancy.back(); } return; }
    if(was==='ok'||s==='no') revPurge_();
    if(curView!=='rev') return;
    if(s==='no') setView('std'); else revRedraw_();
  }
  if(getDeviceRole()==='field'||typeof Promise==='undefined'||!mcHasLogin_()){ set('no'); return; }
  if(!again&&revSt_!=='ok') set('wait');
  msAuthLoad_().then(function(){ return window.SUAuth.check(fresh?{fresh:true}:undefined); }).then(function(st){
    if(gen!==revGateGen_||dg!==devGen) return;
    /* 期限切れの更新が通信で失敗した時は「ログインしていない」と返る。端末にログインの印が残っていれば確かめられなかった扱い（su-app-gate.js と同じ） */
    if(!st||st.status===window.SUAuth.STATUS.ERROR||(st.status===window.SUAuth.STATUS.SIGNED_OUT&&mcHasLogin_())){ if(revSt_!=='ok') set('err'); return; }
    set(st.status===window.SUAuth.STATUS.OK&&st.role==='admin'?'ok':'no');
  }).catch(function(){ if(gen===revGateGen_&&dg===devGen&&revSt_!=='ok') set('err'); });
}
var csRateMaster_=null;   /* 週間計画の報酬マスタ（a4EnsureDayMap が読んだ時に一緒に持つ・メモリだけ） */
var csDouitsu_=null;      /* 週間計画の事業所の設定に入っている同一建物減算（訪問介護）の率 {pct}（同じ応答から・pct が null＝読めない・メモリだけ・2026-12-31） */
var csShare_=null;        /* 週間計画の予定から数えた訪問の割合 {byMid, byName}（同じ応答から作る・氏名は突き合わせにだけ使う・メモリだけ） */
/* 収支の見通しが使う報酬マスタ（限度額・1単位の円）も同じ応答から持つ（2回取らない・メモリだけ・2026-11-07）。
   a4EnsureDayMap はフェイスシートと一字一句同じ共有の処理なので、入居者マスタだけの後処理はここに置く（2026-11-11） */
function a4OnDayData_(data){
  csRateMaster_=(data.rateMaster&&typeof data.rateMaster==='object')?data.rateMaster:null;
  try{ csShare_=revBuildShare_(data); }catch(eS){ csShare_=null; }
  csDouitsu_={pct:revDouitsuPct_(data)};
}
/* 同一建物減算（訪問介護）の率。設定の欄が無い時は、週間計画の単位の計算（cs-units-calc.js）と同じ 0。事業所の設定ごと無い・数として読めない時は null（推測しない） */
function revDouitsuPct_(data){
  var a=data&&data.office&&data.office.visitAddons; if(!a||typeof a!=='object') return null;
  var v=a.douitsuGensan, n=Number(v==null||v===''?0:v); return isFinite(n)&&n>=0&&n<100?n:null;
}
var REV={ stopDb:{}, stopForm:null, stopGen:0, welDb:{}, welForm:null, welGen:0, svc:{}, svcGen:0, force:false, ptrDown:false, mainPending:false, form:{}, st:null, stTried:{}, stRedo:{},   /* stRedo: 名簿の入院の印と違うので読み直す方（届くまで前の記録を残す） */
           stLoading:false, stDone:0, stTotal:0, stBad:0, stGen:0, plan:[], planSeq:0, sel:'', csMsg:'', csAsked:false, bound:false,
          params:{deduct:2000, cutoff:5, lag:2}, ui:{v:2, months:12, basis:'cash', openHosp:'auto', auto:true, startBack:5, split:false} };
var REV_START_BACKS=[0,3,5,11];   /* 表示の始まり: 今月・3か月前・半年前（5か月前＝11月なら6月）・1年前（11か月前）。既定は半年前（2026-11-07 本人指示） */
(function(){
  try{ var u=JSON.parse(localStorage.getItem(REV_UI_KEY)||'{}');
       if(u&&[6,12,18,24].indexOf(u.months)>=0) REV.ui.months=u.months;
       if(u&&(u.basis==='cash'||u.basis==='accrual')) REV.ui.basis=u.basis;
       /* 前の版は、ほかの選びを変えた時も既定の「今月末」を一緒に残していた。選んだのか分からないので、前の版の「今月末」は自動にする */
       if(u&&(u.openHosp==='open'||(u.v===2&&u.openHosp==='eom'))) REV.ui.openHosp=u.openHosp;
       if(u&&typeof u.auto==='boolean') REV.ui.auto=u.auto;
       if(u&&REV_START_BACKS.indexOf(u.startBack)>=0) REV.ui.startBack=u.startBack;
       if(u&&typeof u.split==='boolean') REV.ui.split=u.split; }catch(e){}
})();
/* 本人が押した・選んだ操作の描き直し（入力中の守りを通さない。守りは1分ごとの読み直しにだけ当てる） */
function revRedraw_(){ REV.force=true; renderRoster(); }
function revSaveUi_(){ try{ localStorage.setItem(REV_UI_KEY, JSON.stringify(REV.ui)); }catch(e){} }
/* 施設の利用料の表: 端末で直した表 → 施設情報（residenceFees.monthly）→ 空 の順 */
function revFees_(){
  var C=window.RevenueCalc; if(!C) return {fees:{}, src:''};
  try{ var s=localStorage.getItem(REV_FEES_KEY); if(s){ var f=C.normFees(JSON.parse(s)); if(Object.keys(f).length) return {fees:f, src:'device'}; } }catch(e){}
  try{ var sec=window.SUFacility&&SUFacility.section&&SUFacility.section('residenceFees');
       var f2=C.normFees(sec&&sec.monthly); if(Object.keys(f2).length) return {fees:f2, src:'facility'}; }catch(e){}
  return {fees:{}, src:''};
}
/* 入院中に止まる食費・光熱費の月額: 共通 DB に登録した額 → 施設情報（residenceFees.absentStop）→ 無し の順（本人指示 2026-12-25「私の手作業が極限まで減るよう」＝端末ごとに入れさせない）。
   REV.stopDb.st: 空＝まだ／wait＝読んでいる／ok＝読めた／none＝口が無い（統合 0261 の前）／err＝読めなかった */
function revStop_(){
  var C=window.RevenueCalc, v=null; if(!C) return {stop:null, src:''};
  if(REV.stopDb.st==='ok'){ v=C.normStop(REV.stopDb); if(v) return {stop:v, src:'db', base:REV.stopDb.base}; }
  try{ var sec=window.SUFacility&&SUFacility.section&&SUFacility.section('residenceFees'); v=C.normStop(sec&&sec.absentStop); if(v) return {stop:v, src:'facility'}; }catch(e){}
  return {stop:null, src:''};
}
/* 共通 DB に登録する額は2組。読む・登録する・欄に出す動きは同じで、口の名前と欄だけが違う。状態は REV[db]・REV[form]・REV[gen] に持つ */
var REV_AMT={
  stop:{ key:'stop', db:'stopDb', form:'stopForm', gen:'stopGen', rpc:'rev_absent_stop', ks:[['meal','食費'],['utility','光熱費']], src:'revStopSrc', what:'入院中に止まる額', base:true },
  wel:{ key:'wel', db:'welDb', form:'welForm', gen:'welGen', rpc:'rev_welfare_fee', ks:[['fee','1か月の利用料'],['meal','うち食費'],['utility','うち光熱費']], src:'revWelSrc', what:'生活保護の方の利用料' }
};
/* 生活保護の方の利用料（共通 DB に登録した額だけ・無ければ null＝ほかの方と同じ表で数えて知らせる） */
function revWelfare_(){ return REV.welDb.st==='ok'&&window.RevenueCalc?RevenueCalc.normWelfare(REV.welDb):null; }
function revAmtSrc_(A){ return A.key==='stop'?revStop_().src:(revWelfare_()?'db':''); }
function revAmtTake_(A,d){ var o={st:'ok', rev:+d.rev||0, at:Date.now()}; A.ks.forEach(function(k){ o[k[0]]=d[k[0]]; }); if(A.base) o.base=d.base; REV[A.db]=o; }
function revAmtLive_(A,gen,dg){ return gen===REV[A.gen]&&dg===devGen&&revOk_(); }
function revRpc_(name, args){
  var tm; return Promise.race([rcRpc_(name,args), new Promise(function(ok,ng){ tm=setTimeout(function(){ var e=new Error('時間切れ'); e.code='timeout'; ng(e); },25000); })])
    .then(function(d){ clearTimeout(tm); return d; },function(e){ clearTimeout(tm); throw e; });
}
function revAmtShow_(A){ revAmtPaint_(A); revRedrawMain_(); }
function revAmtLoad_(A,force){
  if(!revOk_()||REV[A.db].st==='wait'||REV[A.db].busy||(!force&&REV[A.db].st)) return;
  var gen=++REV[A.gen], dg=devGen, old=REV[A.db];
  if(old.st!=='ok') REV[A.db]={st:'wait'};
  revRpc_(A.rpc+'_get').then(function(d){
    if(!revAmtLive_(A,gen,dg)) return;
    if(!d||d.ok!==true) throw new Error('shape');
    revAmtTake_(A,d); revAmtShow_(A);
  }).catch(function(e){
    if(!revAmtLive_(A,gen,dg)) return;
    if(!rcNoFn_(e)) rmNote_('収支の見通し（'+A.what+'）', e);
    if(old.st==='ok') old.stale=true; else REV[A.db]={st:rcNoFn_(e)?'none':'err'};   /* 取り直しの失敗では、読めている額を捨てずに知らせる */
    revAmtShow_(A);
  });
}
/* 画面に戻った時の読み直し（ほかの端末で直した額・使用を受け取る・1分あける・入れている途中の額は読み直さない） */
function revBack_(){
  if(curView!=='rev') return;
  ['stop','wel'].forEach(function(k){ var A=REV_AMT[k], D=REV[A.db]; if(!REV[A.form]&&(D.st==='ok'?Date.now()-D.at>60000:D.st==='err')) revAmtLoad_(A,true); });
  if(REV.svc.st==='err'||(REV.svc.st==='ok'&&Date.now()-REV.svc.at>60000)) revSvcLoad_(true);
}
/* 「この額を登録する」: 欄の額をまとめて登録する（入院中に止まる分は、今の利用料の表の要介護1の額＝元にした料金表の印も一緒に）。登録できた時だけ計算に使い、できない時も入れた額は欄に残す */
function revAmtSave_(A){
  var D=REV[A.db], nx={}, bad=false, f1=revFees_().fees['要介護1'];
  if(D.st!=='ok'||D.busy) return;
  A.ks.forEach(function(kk){
    var k=kk[0], el=document.querySelector('#revRoot [data-rev="'+A.key+'"][data-k="'+k+'"]'), raw=el?String(el.value).trim():'';
    if(!el||(el.validity&&el.validity.badInput)){ bad=true; return; }
    if(raw===''){ nx[k]=null; return; }
    var f=RevenueCalc.normStop({meal:raw}); if(!f) bad=true; else nx[k]=f.meal;
  });
  if(bad){ toast('金額は0〜1,000,000円の整数で入れてください'); return; }
  if(A.key==='wel'){
    if(nx.fee==null&&(nx.meal!=null||nx.utility!=null)){ toast('1か月の利用料を入れてください'); return; }
    if(nx.fee!=null&&(nx.meal||0)+(nx.utility||0)>nx.fee){ toast('食費と光熱費の合計が、1か月の利用料より多くなっています'); return; }
  }
  var base=f1==null?null:f1, gen=++REV[A.gen], dg=devGen, args={}; D.busy=true; revAmtPaint_(A);
  A.ks.forEach(function(k){ args['p_'+k[0]]=nx[k[0]]; }); if(A.base) args.p_base=base; args.p_rev=D.rev;
  function same(d){ return A.ks.every(function(k){ return d[k[0]]===nx[k[0]]; }); }
  function done(d){ REV[A.form]=null; revAmtTake_(A,d); toast('登録しました（全部の端末に効きます）'); revAmtShow_(A); }
  function clash(d){ REV[A.form]=null; revAmtTake_(A,d); toast('ほかの端末で先に直されていました。今の額を出したので、確かめてから入れ直してください'); revAmtShow_(A); }
  revRpc_(A.rpc+'_put',args).then(function(d){
    if(!revAmtLive_(A,gen,dg)) return;
    if(d&&d.ok===true){ var o={rev:d.rev, base:base}; A.ks.forEach(function(k){ o[k[0]]=nx[k[0]]; }); done(o); }
    else if(d&&d.error==='conflict') clash(d);
    else throw new Error('shape');
  }).catch(function(e){
    if(!revAmtLive_(A,gen,dg)) return;
    rmNote_('収支の見通し（'+A.what+'の登録）', e);
    if(e&&e.code==='42501'){ D.busy=false; toast('管理者のログインを確かめられず、登録できませんでした。ページを読み込み直してください'); revAmtPaint_(A); return; }
    /* 登録は済んだのに返事だけ届かないことがあるので、読み直して確かめる */
    revRpc_(A.rpc+'_get').then(function(d){
      if(!revAmtLive_(A,gen,dg)) return;
      if(!d||d.ok!==true) throw new Error('shape');
      if(same(d)) done(d); else if((+d.rev||0)!==D.rev) clash(d); else { D.busy=false; toast('登録できませんでした。もう一度「この額を登録する」を押してください'); revAmtPaint_(A); }
    }).catch(function(){ if(!revAmtLive_(A,gen,dg)) return; D.busy=false; toast('登録できたか確かめられませんでした。電波・Wi-Fi を確かめて、もう一度押してください'); revAmtPaint_(A); });
  });
}
function revAmtVal_(A,k){ var F=REV[A.form], s=A.key==='stop'?revStop_().stop:revWelfare_(); return F&&F[k]!=null?F[k]:(s&&s[k]!=null?String(s[k]):''); }
/* 欄に、入れている途中の額か、使っている額を出す */
function revAmtPaint_(A){
  var D=REV[A.db], off=D.st!=='ok'||!!D.busy, l=document.querySelectorAll('#revRoot [data-rev="'+A.key+'"]'), b=document.querySelector('#revRoot [data-rev="'+A.key+'save"]');
  for(var i=0;i<l.length;i++){ var k=l[i].getAttribute('data-k'), v=revAmtVal_(A,k); l[i].readOnly=off; if(!(l[i].validity&&l[i].validity.badInput)&&l[i].value!==v) l[i].value=v; }
  if(b) b.disabled=off;
  var ss=$(A.src); if(ss) ss.textContent=revAmtSrcText_(A);
}
function revAmtSrcText_(A){
  var D=REV[A.db], src=revAmtSrc_(A);
  if(D.busy) return '登録しています…';
  if(src==='db') return '登録済みの額（全部の端末で同じ）';
  return (src==='facility'?'施設情報の額':'まだ入っていません')+({wait:'・登録した額を読んでいます…',none:'・画面から登録する準備がまだです',err:'・登録した額を読めませんでした（「最新に取り直す」で読み直せます）'}[D.st]||'');
}
function revAmtHtml_(A){
  var off=!(REV[A.db].st==='ok'&&!REV[A.db].busy);
  return '<span id="'+A.src+'">'+esc(revAmtSrcText_(A))+'</span><div class="rev-fgrid">'+A.ks.map(function(k){
    return '<label class="rev-lb">'+k[1]+' <input type="number" inputmode="numeric" min="0" max="1000000" step="10" data-rev="'+A.key+'" data-k="'+k[0]+'" value="'+esc(revAmtVal_(A,k[0]))+'"'+(off?' readonly':'')+'></label>';
  }).join('')+'</div>';
}
function revAmtBtn_(A){ return '<p><button type="button" class="rev-btn" data-rev="'+A.key+'save"'+(REV[A.db].st==='ok'&&!REV[A.db].busy?'':' disabled')+'>この額を登録する</button></p>'; }
/* 自費サービスの使用と単価（共通 DB の res_svc_list・読むだけ）。数え方の部品の版は rm-lazy.js の表の物を使う。
   REV.svc.st: 空＝まだ／wait／ok／none＝口が無い／err。by＝入居者の番号ごとの使用の行 */
function revSvcLoad_(force){
  if(!revOk_()||!window.RmLazy||(!force&&REV.svc.st)) return;
  var gen=++REV.svcGen, dg=devGen, old=REV.svc;
  if(old.st!=='ok') REV.svc={st:'wait'};
  function live(){ return gen===REV.svcGen&&dg===devGen&&revOk_(); }
  RmLazy.loadFile(RmLazy.FILES.svc.deps[0]).then(function(){ return live()?revRpc_('res_svc_list'):null; }).then(function(d){
    if(!live()) return;
    if(!d||d.ok!==true||!Array.isArray(d.rows)||!Array.isArray(d.rates)) throw new Error('shape');
    var by=Object.create(null);
    d.rows.forEach(function(x){ if(x&&x.rid!=null) (by[String(x.rid)]=by[String(x.rid)]||[]).push(x); });
    REV.svc={st:'ok', by:by, rates:d.rates, at:Date.now()}; revRedrawMain_();
  }).catch(function(e){
    if(!live()) return;
    if(!rcNoFn_(e)) rmNote_('収支の見通し（自費サービス）', {code:e&&e.code, message:'読めませんでした'});
    if(old.st==='ok') old.stale=true; else REV.svc={st:rcNoFn_(e)?'none':'err'};
    revRedrawMain_();
  });
}
/* 「💴 自費サービス」の窓を閉じた時（rm-svc.js）: 直した使用・単価を見通しに入れる */
function revSvcChanged_(){ if(!revOk_()||!REV.svc.st) return; if(curView==='rev') revSvcLoad_(true); else { REV.svcGen++; REV.svc={}; } }
function revSvcOf_(id){ return REV.svc.st==='ok'&&REV.svc.by[id]||[]; }
function revSvcIn_(){ return REV.svc.st==='ok'&&window.ResSvcCalc?{rates:REV.svc.rates, calc:window.ResSvcCalc}:null; }
function revLimits_(){
  var m=csRateMaster_, lim={}, ok=false;
  if(m&&m.careLimits&&typeof m.careLimits==='object'){
    RevenueCalc.LEVELS.forEach(function(lv){ var v=Number(m.careLimits[lv]); if(isFinite(v)&&v>0){ lim[lv]=v; ok=true; } });
  }
  var fpu=Number(m&&m.feePerUnit);
  return { limits: ok?lim:REV_DEFAULT_LIMITS, fromSchedule: ok, feePerUnit:(isFinite(fpu)&&fpu>0)?fpu:10, fpuFromSchedule:(isFinite(fpu)&&fpu>0) };
}
function revToday_(){ var d=new Date(); return d.getFullYear()+'-'+(d.getMonth()<9?'0':'')+(d.getMonth()+1)+'-'+(d.getDate()<10?'0':'')+d.getDate(); }
/* 見通しに入れる方: 在籍の方＋退去日が「入金がまだ残る月」以降の方 */
function revScope_(){
  var C=RevenueCalc, from=C.addMonths(revStart_(), -(REV.params.lag+1))+'-01';
  return (roster||[]).filter(function(r){
    if(!r) return false;
    if(r.active!==false) return true;
    var b=bkOf(r), lv=_ymd(b.dischargeDate)||_ymd(r.dischargeDate);
    return !!(lv&&lv>=from);
  });
}
/* 週間計画の利用者ごとに、予定の基本単位から訪問の割合を数える（RevenueCalc.serviceShare）。
   引くのは利用者No（氏名も一致する時だけ）→ 利用者No の無い記録は氏名（同姓同名は引かない）。デイ利用欄（a4DaysFor）と同じ作法 */
function revBuildShare_(db){
  if(!window.RevenueCalc) return null;
  var out={byMid:Object.create(null), byName:Object.create(null), dupMid:Object.create(null), dupName:Object.create(null)};
  var rm=(db&&db.rateMaster)||{};
  ((db&&Array.isArray(db.residents))?db.residents:[]).forEach(function(r){
    if(!r) return;
    var sh=RevenueCalc.serviceShare(r.events, r.careLevel, rm), nk=a4NmKey(r.name);
    var mid=(r.masterId==null||r.masterId==='')?null:String(r.masterId), rec={s:sh, nk:nk, mid:mid};
    if(mid){ if(out.byMid[mid]) out.dupMid[mid]=true; else out.byMid[mid]=rec; }
    if(nk){ if(out.byName[nk]) out.dupName[nk]=true; else out.byName[nk]=rec; }
  });
  return out;
}
/* 分けられない理由（画面の内訳の理由の欄に出す） */
function revNoShareWhy_(r){
  if(r.planned) return '入居予定で使う予定が分からない';
  if(!csShare_) return '週間計画を読めなかった';
  return '週間計画の予定から分けられない（予定が無い・利用者No と氏名で結べない）';
}
function revShareOf_(r){
  var m=csShare_; if(!m||!r) return null;
  var nk=a4NmKey(r.name), id=String(r.id);
  if(m.dupMid[id]) return null;
  var a=m.byMid[id]; if(a) return (nk&&a.nk===nk)?a.s:null;
  if(!nk||m.dupName[nk]) return null;
  var b=m.byName[nk]; return (b&&b.mid==null)?b.s:null;
}
function revStart_(){ return RevenueCalc.addMonths(revToday_().slice(0,7), -REV.ui.startBack); }
function revEnsure(force){
  if(!revOk_()) return;
  if(!window.RevenueCalc) return;
  bkEnsure(!!force);
  if(force||!REV.csAsked){
    REV.csAsked=true;
    if(force||!csRateMaster_){ a4DayMap=null; a4DayFailAt=0; }   /* 報酬マスタを捨てた後（revPurge_）は、デイ利用日の控えが新しくても読み直す（控えからは報酬マスタが戻らないため） */
    a4EnsureDayMap().then(function(msg){ REV.csMsg=msg||''; if(curView==='rev') renderRoster(); });
  }
  if(force){ REV.st=null; REV.stTried={}; REV.stBad=0; REV.stGen++; REV.stLoading=false; }
  revLoadStates_();
  revAmtLoad_(REV_AMT.stop,!!force); revAmtLoad_(REV_AMT.wel,!!force); revSvcLoad_(!!force);
}
/* 入院/復帰の記録を読む（同時3本・世代で古い応答を捨てる）。
   ★まだ読んでいない方だけを読む（入居日・退去日が後から届いた・入金のずれを変えた時に、対象に入った方を足して読む）。
   読めなかった方は REV.stTried に入れ、この画面の中では繰り返し取りに行かない（「最新に取り直す」で読み直す） */
function revLoadStates_(){
  if(REV.stLoading) return;
  if(!roster||!roster.length) return;
  if(!REV.st) REV.st={};
  var ids=revScope_().map(function(r){ return String(r.id); }).filter(function(id){ return REV.stRedo[id]||(!REV.st[id]&&!REV.stTried[id]); });
  if(!ids.length) return;
  REV.stRedo={};
  var gen=++REV.stGen, dg=devGen, i=0;
  REV.stLoading=true; REV.stDone=0; REV.stTotal=ids.length;
  function next(){
    if(gen!==REV.stGen||dg!==devGen||i>=ids.length) return Promise.resolve();
    var id=ids[i++];
    return revApiGet_({action:'getResident',id:id}).then(function(d){
      if(gen!==REV.stGen||dg!==devGen) return;
      var rec=d&&d.record;
      if(!rec){ REV.stTried[id]=1; REV.stBad++; return; }
      /* 残すのは入院の期間と今の状態だけ（記録の他の項目はここで捨てる） */
      var ab=RevenueCalc.absencesFromStateLog(rec.stateLog);
      if(rec.hospitalized===true&&!ab.some(function(a){ return !a.to; })){
        var f=RevenueCalc.jstDate(rec.hospitalizedAt)||revToday_();
        ab.push({from:f, to:''});
      }
      REV.st[id]={ab:ab, hz:rec.hospitalized===true};
    }).catch(function(){ if(gen===REV.stGen&&dg===devGen){ REV.stTried[id]=1; REV.stBad++; } })
      .then(function(){ if(gen!==REV.stGen||dg!==devGen) return; REV.stDone++; revPaintStatus_(); return next(); });
  }
  var lanes=[]; for(var k=0;k<3;k++) lanes.push(next());
  Promise.all(lanes).then(function(){
    if(gen!==REV.stGen||dg!==devGen) return;
    REV.stLoading=false;
    if(curView==='rev') renderRoster();
  });
}
/* 入院の記録の読み取り。入居者マスタの他の読み取りと同じ道（SUResRead）を通し、開いた記録の画面名だけを分ける
   （収支の見通しから開いたと見分けられるように・2026-11-07）。SUResRead が無い時は Google へ */
function revApiGet_(params){
  return window.SUResRead ? window.SUResRead.call(params, function(){ return apiGetGas_(params,30000); }, {screen:'resident-master-rev'}) : apiGetGas_(params,30000);
}
/* 「空室と案件」の節（rm-vacancy.js・本人指示 2026-12-25）。管理者の門（revOk_）を通った後にだけ部品を読む＝事務所・現場では部品も案件も読まない */
function revVac_(force){
  if(!revOk_()||!window.RmLazy) return;
  if(window.RmVacancy){ window.RmVacancy.show(!!force); return; }
  RmLazy.loadFile('rm-vacancy.js?v=2026-12-26').then(function(){ if(revOk_()&&curView==='rev'&&window.RmVacancy) window.RmVacancy.show(!!force); })
    .catch(function(){ var b=$('revVac'); if(b&&revOk_()) b.textContent='空室と案件の部品を読めませんでした。電波・Wi-Fi を確かめてから「最新に取り直す」を押してください'; });
}
/* 月の請求の下書き（2026-12-26）。「下書きを作る」を押すまで部品も記録も読まない */
function revBill_(how){
  if(!revOk_()||!window.RmLazy) return;
  if(window.RmBill){ if(how==='open') window.RmBill.open(); else window.RmBill.show(how==='force'); return; }
  if(how!=='open') return;
  var t=$('billOpen'); if(t){ t.disabled=true; t.textContent='読み込み中…'; }
  RmLazy.loadFile('rm-bill.js?v=2026-12-26').then(function(){ if(revOk_()&&curView==='rev'&&window.RmBill) window.RmBill.open(); })
    .catch(function(){ var b=$('billOpen'); if(b){ b.disabled=false; b.textContent='下書きを作る'; } toast('月の請求の部品を読めませんでした。電波・Wi-Fi を確かめて、もう一度押してください'); });
}
/* 同一建物減算が12%になった時の差の見込み（2026-12-31）。「差の見込みを出す」を押すまで部品を読まない */
function revSb_(how){
  if(!revOk_()||!window.RmLazy) return;
  if(window.RmSameBld){ if(how==='open') window.RmSameBld.open(); else window.RmSameBld.show(how==='force'); return; }
  if(how!=='open') return;
  var t=$('sbOpen'); if(t){ t.disabled=true; t.textContent='読み込み中…'; }
  RmLazy.loadFile('rm-samebld.js?v=2026-12-31').then(function(){ if(revOk_()&&curView==='rev'&&window.RmSameBld) window.RmSameBld.open(); })
    .catch(function(e){ rmNote_('同一建物減算の差の見込み（部品）', e); var b=$('sbOpen'); if(b){ b.disabled=false; b.textContent='差の見込みを出す'; } toast('差の見込みの部品を読めませんでした。電波・Wi-Fi を確かめて、もう一度押してください'); });
}
/* 改定のもしも（2027-01-02）。「もしもを入れる」を押すまで部品を読まない */
function revMs_(how){
  if(!revOk_()||!window.RmLazy) return;
  if(window.RmMoshimo){ if(how==='open') window.RmMoshimo.open(); else window.RmMoshimo.show(how==='force'); return; }
  if(how!=='open') return;
  var t=$('msOpen'); if(t){ t.disabled=true; t.textContent='読み込み中…'; }
  RmLazy.loadFile('rm-moshimo.js?v=2027-01-02').then(function(){ if(revOk_()&&curView==='rev'&&window.RmMoshimo) window.RmMoshimo.open(); })
    .catch(function(e){ rmNote_('改定のもしも（部品）', e); var b=$('msOpen'); if(b){ b.disabled=false; b.textContent='もしもを入れる'; } toast('改定のもしもの部品を読めませんでした。電波・Wi-Fi を確かめて、もう一度押してください'); });
}
function revPurge_(){ if(window.RmVacancy) window.RmVacancy.purge(); if(window.RmBill) window.RmBill.purge(); if(window.RmSameBld) window.RmSameBld.purge(); if(window.RmMoshimo) window.RmMoshimo.purge(); csDouitsu_=null; REV.stRedo={}; csShare_=null; REV.form={}; REV.st=null; REV.stTried={}; REV.stBad=0; REV.stGen++; REV.stLoading=false; REV.plan=[]; REV.stopDb={}; REV.stopForm=null; REV.stopGen++; REV.welDb={}; REV.welForm=null; REV.welGen++; REV.svc={}; REV.svcGen++; REV.auto=null; REV.typ=null; REV.autoOpen=false; REV.sel=''; REV.csAsked=false; csRateMaster_=null; }
function revPaintStatus_(){
  var el=$('revStatus'); if(!el) return;
  el.textContent=revStatusText_();
}
function revStatusText_(){
  var a=[];
  if(bkLoading) a.push('入居日・退去日を取得しています…');
  else if(bkErr) a.push('入居日・退去日を取得できませんでした（'+bkErr+'）');
  if(REV.stLoading) a.push('入院の記録を読んでいます（'+REV.stDone+'／'+REV.stTotal+'名）…');
  else if(REV.stBad) a.push('入院の記録を読めなかった方が'+REV.stBad+'名います（入院なしとして数えています）');
  return a.join('　');
}
/* 計算に渡す入居者の並び（予定を重ねる） */
function revResidents_(){
  var C=RevenueCalc, today=revToday_(), nextM1=C.addMonths(today.slice(0,7),1)+'-01';
  var list=revScope_().map(function(r){
    var b=bkOf(r), id=String(r.id), s=REV.st&&REV.st[id];
    var ab=s?s.ab.map(function(a){ return {from:a.from, to:a.to, open:!a.to}; }):[];
    return {key:id, name:r.name||'', careLevel:r.careLevel||b.careLevel||'', admit:_ymd(b.admissionDate), leave:_ymd(b.dischargeDate)||(r.active===false?_ymd(r.dischargeDate):''),
            active:r.active!==false, absences:ab, hz:!!(s?s.hz:r.hospitalized), visitShare:revShareOf_(r), welfare:bulkTruthy(b.welfare), svc:revSvcOf_(id)};
  });
  /* 出来事と、決まった案件の入居を自動で重ねる（本人指示 2026-12-25・読めるまでは重ねない）。
     使う予定の分からない入居は、訪問と通所の割合を今の入居者の平均で分ける（仮置き） */
  var ty=C.typicalStay(list, today), sh=list.filter(function(x){ return x.active&&x.visitShare!=null; }), avgSh=sh.length?sh.reduce(function(s,x){ return s+x.visitShare; },0)/sh.length:null;
  REV.typ=ty; REV.auto=(REV.ui.auto&&window.RmVacancy&&window.RmVacancy.forecast)?window.RmVacancy.forecast(list):null;
  if(REV.auto){ list=REV.auto.list; }
  list.forEach(function(x){ if(x.visitShare==null&&(x.auto||(x.admit&&x.admit>today))) x.visitShare=avgSh; });
  var byKey={}; list.forEach(function(x){ byKey[x.key]=x; });
  REV.plan.forEach(function(p){
    if(p.type==='in') list.push({key:'plan-'+p.seq, name:'入居予定（'+p.label+'）', careLevel:p.level, admit:p.date, planned:true, absences:[], visitShare:(typeof p.share==='number'?p.share:avgSh)});
    var t=byKey[p.id]; if(!t) return;
    if(p.type==='out') t.leave=p.date;
    if(p.type==='hosp') t.absences.push({from:p.date, to:p.to||'', open:!p.to});
    /* 戻る見込み: 戻る日が分からない入院（いちばん新しいもの）に戻る日を入れる */
    if(p.type==='ret'){ var o=t.absences.filter(function(a){ return a.open&&a.from<p.date; }).pop(); if(o){ o.to=p.date; o.open=false; } }
  });
  /* まだ戻っていない入院: 出来事に「戻る予定の日」があればその日。無ければ、これまでの入院の長さの真ん中の値（3件以上ある時）、
     それも無い・もう過ぎている時は今月末（選べる・仮置き） */
  list.forEach(function(x){ (x.absences||[]).forEach(function(a){
    if(!a.open) return;
    if(a.back){ a.to=a.back; return; }
    if(REV.ui.openHosp==='open') return;
    var d=(REV.ui.openHosp==='auto'&&ty)?C.addDays(a.from, ty.days):'';
    a.to=(d&&d>today)?d:(nextM1>a.from?nextM1:C.addMonths(a.from.slice(0,7),1)+'-01');
  }); });
  return list;
}
function revCompute_(){
  var C=RevenueCalc, L=revLimits_(), F=revFees_(), S=revStop_();
  /* 期間＝今月を含めた先の月数。表示の始まり（今月より前の月）はその前に足す＝先の月はいつも見える */
  var out=C.compute({ residents:revResidents_(), start:revStart_(), months:REV.ui.startBack+REV.ui.months,
                      limits:L.limits, fees:F.fees, absentStop:S.stop, welfareFee:revWelfare_(), svc:revSvcIn_(), feePerUnit:L.feePerUnit,
                      deductUnits:REV.params.deduct, cutoffDay:REV.params.cutoff, lagMonths:REV.params.lag });
  out.L=L; out.F=F; out.S=S; out.W=revWelfare_(); return out;
}
/* ── 描く ── */
function revHtml(mainOnly){
  if(getDeviceRole()==='field'){ revPurge_(); if(mainOnly) return null; return '<div class="empty">現場端末では収支の見通しを表示しません</div>'; }
  if(!revOk_()){ if(mainOnly) return null; return '<div class="empty">'+(revSt_==='err'?'管理者のログインを確かめられませんでした。電波・Wi-Fi を確かめてから、ページを読み込み直してください':'管理者のログインを確かめています…')+'</div>'; }
  if(!window.RevenueCalc){ if(mainOnly) return null; return '<div class="empty">収支の計算の部品（revenue-calc.js）を読み込めませんでした。ページを読み込み直してください</div>'; }
  revBind_();
  revLoadStates_();   /* まだ読んでいない方だけ（読み終えていれば何もしない） */
  var C=RevenueCalc, o=revCompute_(), b=REV.ui.basis, P=REV.params;
  if(!o.ok){ if(mainOnly) return null; return '<div class="empty">'+esc(o.error)+'</div>'; }
  var ms=o.months, val=function(M){ return b==='cash'?M.total:M.totalAccrual; };
  var fv=function(M){ return b==='cash'?M.facility:M.facilityAccrual; }, cv=function(M){ return b==='cash'?M.care:M.careAccrual; };
  var vv=function(M){ return b==='cash'?M.careVisit:M.careVisitAccrual; }, dv=function(M){ return b==='cash'?M.careDay:M.careDayAccrual; }, ov=function(M){ return b==='cash'?M.careOther:M.careOtherAccrual; };
  var lv=function(M){ return b==='cash'?M.careLostAbsent+M.facilityLostAbsent+M.selfLostAbsent:M.lostAbsentAccrual; };   /* 入院で減る分（介護報酬＋食費・光熱費＋自費サービス） */
  var xv=function(M){ return b==='cash'?M.self:M.selfAccrual; }, svcOn=ms.some(function(M){ return M.self||M.selfAccrual; });   /* 自費サービス（使っている方がいる時だけ列を出す） */
  if(!REV.sel||!ms.some(function(M){ return M.ym===REV.sel; })){ var cy=revToday_().slice(0,7); REV.sel=ms.some(function(M){ return M.ym===cy; })?cy:ms[0].ym; }
  var h='<div class="rev-hd"><h2>💴 収支の見通し</h2><span class="rev-st" id="revStatus" role="status" aria-live="polite">'+esc(revStatusText_())+'</span>'+
     '<button type="button" class="rev-btn" data-rev="reload">🔄 最新に取り直す</button></div>'+
     '<p class="rev-note">入退居や入院の影響をすぐ見るための見込みです。実際の入金に合わせた補正はしていないので、経営の判断には実際の入金と合わせた数字を使ってください。</p>';
  var hd=h; h='';
  /* 知らせる帯（前提が欠けている時） */
  var warn=[];
  if(!Object.keys(o.F.fees).length) warn.push('施設の利用料の表が入っていません。下の「施設の利用料（月額）」に介護度ごとの月額を入れてください（施設の利用料は0円で数えています）');
  if(!o.L.fromSchedule) warn.push('週間計画の限度額を読めなかったため、全国の既定の限度額で数えています'+(REV.csMsg?'（'+esc(REV.csMsg.replace(/、デイ利用欄は「未確認」で印刷します/,''))+'）':''));
  if(!bkRows&&!bkLoading) warn.push('入居日・退去日がまだ読めていないため、入居した月の日割り・退去を数えていません');
  if(Object.keys(o.F.fees).length){
    var nofee={}; o.months[0].rows.concat(o.months[o.months.length-1].rows).forEach(function(r){ if(r.level&&o.F.fees[r.level]==null) nofee[r.level]=1; });
    var nf=Object.keys(nofee); if(nf.length) warn.push('施設の利用料の表に '+esc(nf.join('・'))+' の額が無いため、その方の施設の利用料は0円で数えています');
  }
  if(Object.keys(o.F.fees).length&&(!o.S.stop||o.S.stop.missing.length)&&REV.stopDb.st&&REV.stopDb.st!=='wait') warn.push('入院中に止まる'+(o.S.stop?esc(o.S.stop.missing.join('・')):'食費・光熱費')+'の額が入っていないため、入院で減る分が少なく出ています。'+({ok:'下の「入院中に止まる分」に月額を1回入れて登録してください（全部の端末に効きます）',none:'額を登録する準備がまだです'}[REV.stopDb.st]||'登録した額を読めませんでした。「最新に取り直す」を押してください'));
  if(o.S.base!=null&&o.F.fees['要介護1']!=null&&o.F.fees['要介護1']!==o.S.base) warn.push('入院中に止まる分は、要介護1の利用料が '+C.yen(o.S.base)+'円の料金表から登録した額です。今の利用料の表（'+C.yen(o.F.fees['要介護1'])+'円）と違うので、税の扱いか料金の改定を確かめて、下の「入院中に止まる分」を直すか、合っていればそのまま「この額を登録する」を押してください');
  if(o.S.stop&&REV.stopDb.st==='err') warn.push('入院中に止まる分は、登録した額を読めなかったため、施設情報の額で数えています。「最新に取り直す」を押してください');
  if(REV.stopDb.stale) warn.push('入院中に止まる分は、登録した額を取り直せなかったため、前に読んだ額で数えています。「最新に取り直す」を押してください');
  if(o.welfareN){
    var WD=REV.welDb, wn='生活保護の方が'+o.welfareN+'名いますが、';
    if(!o.W&&WD.st&&WD.st!=='wait') warn.push(wn+'その方の利用料が入っていないため、ほかの方と同じ利用料の表で数えています（多めに出ます）。'+({ok:'下の「生活保護の方の利用料」に1回入れて登録してください（全部の端末に効きます）',none:'額を登録する準備がまだです'}[WD.st]||'登録した額を読めませんでした。「最新に取り直す」を押してください'));
    else if(o.W&&o.W.missing.length) warn.push('生活保護の方の、入院中に止まる'+esc(o.W.missing.join('・'))+'の額が入っていないため、入院で減る分が少なく出ています。下の「生活保護の方の利用料」に入れて登録してください');
    if(WD.stale) warn.push('生活保護の方の利用料は、登録した額を取り直せなかったため、前に読んだ額で数えています。「最新に取り直す」を押してください');
  }
  if(REV.svc.st==='err'||REV.svc.stale) warn.push('自費サービスを読めなかったため、'+(REV.svc.stale?'前に読んだ内容で数えています':'見通しに入れていません')+'。「最新に取り直す」を押してください');
  if(o.svcNoRate) warn.push('自費サービスの単価が無い月があるため、'+o.svcNoRate+'名の自費サービスを0円で数えている月があります。「💴 自費サービス」で単価を入れてください');
  if(o.warnings.length) warn.push('入居日・介護度の分からない方が'+o.warnings.length+'名います（'+o.warnings.slice(0,5).map(function(w){ return esc(w.name||'予定')+'：'+esc(w.notes[0]); }).join('／')+(o.warnings.length>5?' ほか':'')+'）');
  if(warn.length) h+='<div class="rev-warn" role="note"><b>⚠ 確かめてください</b><ul>'+warn.map(function(w){ return '<li>'+w+'</li>'; }).join('')+'</ul></div>';
  /* 大きな数字（今月・来月は表示の始まりに関わらず今月を基準にする） */
  var cur=revToday_().slice(0,7), ci=0; ms.forEach(function(M,i){ if(M.ym===cur) ci=i; });
  var m0=ms[ci], m1=ms[ci+1]||ms[ci], sumF=0, nF=0, lost=0;
  ms.forEach(function(M,i){ if(i>=ci){ sumF+=val(M); nF++; } lost+=(i>=ci?lv(M):0); });
  var bl=(b==='cash'?'入金':'発生'), sp=REV.ui.split;
  var selfOf=function(M){ return svcOn?'・自費 '+C.yen(xv(M))+'円':''; };
  var subOf=function(M){ return sp ? ('施設 '+C.yen(fv(M))+'円・訪問 '+C.yen(vv(M))+'円・通所 '+C.yen(dv(M))+'円'+(ov(M)?'・分けられない '+C.yen(ov(M))+'円':'')+selfOf(M))
                                   : ('施設 '+C.yen(fv(M))+'円・介護報酬 '+C.yen(cv(M))+'円'+selfOf(M)); };
  h+='<div class="rev-kpi">'+
     revTile_('今月（'+(+m0.ym.slice(5))+'月）の'+bl+'の見込み', val(m0), subOf(m0))+
     revTile_('来月（'+(+m1.ym.slice(5))+'月）の'+bl+'の見込み', val(m1), '前の月との差 '+revDiff_(val(m1)-val(m0)))+
     revTile_('今月から'+nF+'か月の'+bl+'の合計', sumF, '1か月あたり '+C.yen(nF?sumF/nF:0)+'円')+
     revTile_('入院で減る収入（今月から'+nF+'か月の'+bl+'）', -lost, o.S.stop?'介護報酬と'+(o.S.stop.missing.length?(o.S.stop.meal!=null?'食費':'光熱費'):'食費・光熱費')+(svcOn?'・自費サービス':'')+'の日割り':'介護報酬'+(svcOn?'と自費サービス':'')+'だけ（食費・光熱費の額が未入力）')+
     '</div>';
  /* 選び */
  var sb=REV.ui.startBack, sbLab=function(k){ var ym=C.addMonths(cur,-k); return (k===0?'今月':(k===5?'半年前':(k===11?'1年前':k+'か月前')))+'（'+(+ym.slice(5))+'月）から'; };
  h+='<div class="rev-ctl">'+
     '<span class="rev-seg" role="group" aria-label="グラフと表の数え方">'+
       '<button type="button" data-rev="basis" data-val="cash" aria-pressed="'+(b==='cash')+'">お金が入る月で見る</button>'+
       '<button type="button" data-rev="basis" data-val="accrual" aria-pressed="'+(b==='accrual')+'">利用した月で見る</button></span>'+
     '<label class="rev-lb">表示の始まり <select data-rev="startBack">'+REV_START_BACKS.map(function(k){ return '<option value="'+k+'"'+(k===sb?' selected':'')+'>'+esc(sbLab(k))+'</option>'; }).join('')+'</select></label>'+
     '<label class="rev-lb">今月から先 <select data-rev="months">'+[6,12,18,24].map(function(n){ return '<option value="'+n+'"'+(n===REV.ui.months?' selected':'')+'>'+n+'か月（今月を含む）</option>'; }).join('')+'</select></label>'+
     '<label class="rev-chk"><input type="checkbox" data-rev="split"'+(sp?' checked':'')+'> 介護報酬を訪問と通所に分ける</label>'+
     '</div>';
  h+=revAutoHtml_();
  h+=revChart_(ms, b, fv, cv, vv, dv, ov, sp, cur, svcOn?xv:null);
  /* 月ごとの表 */
  h+='<div class="rev-tw"><table class="rev-tbl"><caption>月ごとの'+(b==='cash'?'入金（お金が入る月）':'発生（利用した月）')+'の見込み（円）・行を押すとその月の内訳。今月より前の月も記録から数えた見込みです（実際の入金の記録ではありません。過去の月も今の介護度・今の料金表で数えています）</caption>'+
     '<thead><tr><th scope="col">月</th><th scope="col">人数</th><th scope="col">施設の利用料</th>'+
     (sp?'<th scope="col">訪問</th><th scope="col">通所</th><th scope="col">分けられない分</th>':'')+
     '<th scope="col">介護報酬'+(sp?'（計）':'')+'</th>'+(svcOn?'<th scope="col">自費サービス</th>':'')+'<th scope="col">合計</th><th scope="col">前の月との差</th><th scope="col">入院で減る分</th></tr></thead><tbody>';
  ms.forEach(function(M,i){
    var d=i?val(M)-val(ms[i-1]):null, on=M.ym===REV.sel, tag=M.ym===cur?'（今月）':(M.ym<cur?'（前）':'');
    h+='<tr class="'+(on?'on':'')+(M.ym<cur?' past':'')+'" data-rev="sel" data-ym="'+esc(M.ym)+'" tabindex="0" aria-selected="'+on+'">'+
       '<th scope="row">'+esc(C.ymLabel(M.ym))+tag+'</th><td>'+M.people+'名</td><td>'+C.yen(fv(M))+'</td>'+
       (sp?'<td>'+C.yen(vv(M))+'</td><td>'+C.yen(dv(M))+'</td><td>'+(ov(M)?C.yen(ov(M)):'—')+'</td>':'')+
       '<td>'+C.yen(cv(M))+'</td>'+(svcOn?'<td>'+C.yen(xv(M))+'</td>':'')+'<td class="tot">'+C.yen(val(M))+'</td><td>'+(d==null?'—':revDiff_(d))+'</td><td>'+(lv(M)?'−'+C.yen(lv(M)):'—')+'</td></tr>';
  });
  h+='</tbody></table></div>';
  if(sp) h+='<p class="rev-note">訪問と通所の分け方：その方の週間計画の予定の単位（週間計画が数えた加算込みの単位。無い予定は基本単位）の割合で、介護報酬の見込みを按分しています。週間計画に予定の無い方・結べない方は「分けられない分」です。これから入居する方は、今の入居者の平均の割合で分けています。'+(csShare_?'':'<b>いまは週間計画を読めていないため、全員が「分けられない分」です。</b>')+'</p>';
  h+=revDetail_(ms.filter(function(M){ return M.ym===REV.sel; })[0], b, svcOn, o.W);
  if(mainOnly) return {main:h, o:o};
  return '<div class="rev" id="revRoot">'+hd+'<section id="revVac" class="rev-vac" aria-label="空室と案件"></section>'+
     '<section id="revBill" class="rev-vac" aria-label="月の請求の下書き"><h2>🧾 月の請求の下書き</h2><p class="rev-note">利用料・自費サービス・トロミ代・消耗品を入居者ごとに1枚にまとめ、前の月から消えた項目と、消耗品の入金の遅れを出します。</p><button type="button" class="rev-btn" id="billOpen" data-rev="bill">下書きを作る</button></section>'+
     '<section id="revSb" class="rev-vac" aria-label="同一建物減算の差の見込み"><h2>同一建物減算（訪問介護）が12%になった時の差の見込み</h2><button type="button" class="rev-btn" id="sbOpen" data-rev="samebld">差の見込みを出す</button></section><section id="revMs" class="rev-vac" aria-label="改定のもしも"><h2>改定のもしも（令和9年6月から後の介護報酬の見込み）</h2><p class="rev-note">仮の値（告示前）を人がその場で入れて数えます。保存しません。</p><button type="button" class="rev-btn" id="msOpen" data-rev="moshimo">もしもを入れる</button></section><div id="revMain">'+h+'</div>'+revPlanHtml_()+revPremiseHtml_(o)+'</div>';
}
/* 数字の部分（大きな数字・グラフ・表・内訳・知らせ）だけを差し替える。入力欄はそのまま。
   ★マウスを押している間（押した部品が消えると1回目のクリックが効かない）は、離した後に差し替える */
function revRedrawMain_(){
  if(curView!=='rev'||!$('revMain')) return;
  if(REV.ptrDown){ REV.mainPending=true; return; }
  REV.mainPending=false;
  var r=revHtml(true); if(!r||typeof r!=='object') return;
  var ae=document.activeElement, keep=(ae&&$('revMain').contains(ae))?revFocusKey_(ae):null;
  $('revMain').innerHTML=r.main;
  revPaintStatus_();
  var fs=$('revFeeSrc'); if(fs) fs.textContent=revFeeSrcText_(r.o.F.src);
  ['stop','wel'].forEach(function(k){ var ss=$(REV_AMT[k].src); if(ss) ss.textContent=revAmtSrcText_(REV_AMT[k]); });
  var oa=$('revOpenAuto'); if(oa) oa.textContent=revOpenAutoText_();
  var fr=$('revFeeReset'); if(fr) fr.hidden=(r.o.F.src!=='device');
  /* 前提の欄の文も、週間計画を読み終えた後の値に合わせる（入力欄は作り直さない） */
  var ls=$('revLimSrc'); if(ls) ls.textContent=revLimSrcText_(r.o.L);
  var fp=$('revFpu'); if(fp) fp.textContent=String(r.o.L.feePerUnit);
  var ll=$('revLimLine'); if(ll) ll.innerHTML=revLimLineText_(r.o.L);
  if(keep){ var el=$('revMain').querySelector(keep); if(el) el.focus(); }
  revVac_(false); revBill_(); revSb_(); revMs_();
}
/* 描き直した後に同じ部品へ戻るための目印（属性だけ・中身の値は使わない） */
function revFocusKey_(el){
  if(!el||!el.getAttribute) return null;
  if(el.id) return '#'+el.id;
  var a=el.getAttribute('data-rev'); if(!a) return null;
  var k='[data-rev="'+a+'"]';
  ['data-ym','data-val','data-k','data-lv','data-seq'].forEach(function(n){ var v=el.getAttribute(n); if(v!=null) k+='['+n+'="'+String(v).replace(/["\\]/g,'')+'"]'; });
  return k;
}
function revLimSrcText_(L){ return L.fromSchedule?'週間計画の報酬マスタ':'全国の既定（週間計画を読めなかったため）'; }
function revLimLineText_(L){ var C=RevenueCalc; return '限度額（単位/月）：'+C.LEVELS.map(function(lv){ return esc(lv.replace('要介護','介護').replace('要支援','支援'))+' '+C.yen(L.limits[lv]||0); }).join('・'); }
function revFeeSrcText_(src){ return src==='device'?'この端末で入れた表':(src==='facility'?'施設情報の表':'まだ入っていません'); }
function revOpenAutoText_(){ return '自動：'+(REV.typ?'これまでの入院の長さの真ん中（'+REV.typ.days+'日・'+REV.typ.n+'件）で戻るとみなす':'今月末に戻るとみなす（これまでの入院が3件たまると、その長さで見込みます）'); }
/* 自動で入れている予定の一覧（名前は画面のメモリだけ） */
function revAutoHtml_(){
  var A=REV.auto, on=REV.ui.auto, C=RevenueCalc, st=(window.RmVacancy&&window.RmVacancy.state)?window.RmVacancy.state():'wait';
  var lab={leave:'退去',death:'ご逝去','in':'入院',out:'退院',back:'戻る予定','case':'入居（決まった案件）'};
  var h='<div class="rev-auto"><label class="rev-chk"><input type="checkbox" data-rev="auto"'+(on?' checked':'')+'> 決まった案件の入居と、入れた出来事（退去・入院・退院）を自動で見通しに入れる</label>';
  if(on&&st!=='ok') h+='<p class="rev-note">'+(st==='wait'?'案件と出来事を読んでいます…':'案件か出来事を読めていないため、読めた分だけを入れています。「最新に取り直す」を押してください。')+'</p>';
  if(on&&A){
    if(A.auto.length) h+='<details class="rev-prem" data-rev-auto="1"'+(REV.autoOpen?' open':'')+'><summary id="revAutoSum">自動で入れている予定（'+A.auto.length+'件）</summary><ul>'+A.auto.map(function(x){
      return '<li>'+esc(x.day.replace(/-/g,'/'))+'　'+esc(lab[x.type]||'')+'：'+esc(x.name||'（名前なし）')+(x.level?'（'+esc(x.level.replace('要介護','介護').replace('要支援','支援'))+'）':'')+'</li>'; }).join('')+'</ul></details>';
    else if(st==='ok') h+='<p class="rev-note">自動で入れる予定は、今はありません。</p>';
    var no=[]; if(A.noDate) no.push('入居の予定日が無い'+A.noDate+'件'); if(A.late) no.push('予定日を過ぎた'+A.late+'件'); if(A.noLevel) no.push('介護度が未定の'+A.noLevel+'件');
    if(no.length) h+='<p class="rev-note">入居決定・契約済でも、'+no.join('・')+'は入れていません（<a href="admission-flow.html">入居申込・調整</a>で直すと自動で入ります）。</p>';
  }
  return h+'</div>';
}
function revDiff_(d){ var C=RevenueCalc; return d>0?'＋'+C.yen(d)+'円':(d<0?C.yen(d)+'円':'±0円'); }
function revTile_(lb, v, sub){
  return '<div class="rev-tile"><div class="k">'+esc(lb)+'</div><div class="v">'+esc(RevenueCalc.yen(v))+'<small>円</small></div><div class="s">'+esc(sub)+'</div></div>';
}
/* 介護報酬＝棒（訪問と通所に分ける時は積み上げ）・施設の利用料＝折れ線。同じ円の目盛り1本（2026-11-07 本人指示）。
   数字は表にもある（色だけに頼らない・線と棒で形も違う） */
function revChart_(ms, b, fv, cv, vv, dv, ov, sp, cur, xv){
  var C=RevenueCalc, W=760, H=320, L=64, R=16, T=34, B=44, n=ms.length;
  var max=0; ms.forEach(function(M){ max=Math.max(max, cv(M), fv(M)); });
  var step=revNiceStep_(max/4||1), top=Math.max(step, Math.ceil(max/step)*step);
  var y=function(v){ return T+(H-T-B)*(1-v/top); }, gx=(W-L-R)/n, bw=Math.min(36,gx*0.56);
  var leg=sp
    ? '<span class="rev-leg"><i class="sw v" aria-hidden="true"></i>訪問の介護報酬</span><span class="rev-leg"><i class="sw d" aria-hidden="true"></i>通所の介護報酬</span><span class="rev-leg"><i class="sw o" aria-hidden="true"></i>分けられない分</span>'
    : '<span class="rev-leg"><i class="sw c" aria-hidden="true"></i>介護報酬</span>';
  leg+='<span class="rev-leg"><i class="ln" aria-hidden="true"></i>施設の利用料（折れ線）</span>';
  var s='<figure class="rev-fig"><figcaption>'+leg+'<span class="rev-cap">'+(b==='cash'?'お金が入る月':'利用した月')+'ごと・棒の上は介護報酬（万円）'+(xv?'・自費サービスは下の表だけに出します':'')+'</span></figcaption>'+
        '<svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="月ごとの介護報酬（棒）と施設の利用料（折れ線）のグラフ（数字は下の表と同じ）" class="rev-svg">';
  for(var g=0; g<=top+0.5; g+=step){
    s+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(g).toFixed(1)+'" y2="'+y(g).toFixed(1)+'" class="grid"/>'+
       '<text x="'+(L-6)+'" y="'+(y(g)+4).toFixed(1)+'" text-anchor="end" class="ax">'+esc(revMan_(g))+'</text>';
  }
  /* 今月の位置（今月より前は記録から数えた見込み） */
  ms.forEach(function(M,i){ if(M.ym===cur&&i>0){ var x=L+gx*i; s+='<line x1="'+x.toFixed(1)+'" x2="'+x.toFixed(1)+'" y1="'+(T-18)+'" y2="'+(H-B)+'" class="now"/><text x="'+(x+4).toFixed(1)+'" y="'+(T-8)+'" class="ax nowl">今月→</text>'; } });
  var pts=[], thin=n>24;   /* 25本以上は月の名前と数を1本おき（今月と選んだ月は必ず出す）＝隣と重ならない */
  ms.forEach(function(M,i){
    var cx=L+gx*i+gx/2, x=cx-bw/2, base=y(0), on=M.ym===REV.sel, c=cv(M), f=fv(M);
    var parts=sp?[['v',vv(M)],['d',dv(M)],['o',ov(M)]]:[['c',c]];
    var tip=C.ymLabel(M.ym)+'：介護報酬 '+C.yen(c)+'円'+(sp?'（訪問 '+C.yen(vv(M))+'円・通所 '+C.yen(dv(M))+'円'+(ov(M)?'・分けられない '+C.yen(ov(M))+'円':'')+'）':'')+'・施設の利用料 '+C.yen(f)+'円'+(xv?'・自費サービス '+C.yen(xv(M))+'円':'')+'・合計 '+C.yen(c+f+(xv?xv(M):0))+'円';
    s+='<g class="bar'+(on?' on':'')+(M.ym<cur?' past':'')+'" data-rev="sel" data-ym="'+esc(M.ym)+'" tabindex="0" role="button" aria-label="'+esc(tip)+'"><title>'+esc(tip)+'</title>'+
       '<rect class="hit" x="'+(cx-gx/2).toFixed(1)+'" y="'+T+'" width="'+gx.toFixed(1)+'" height="'+(H-T-B)+'"/>';
    var acc=0, live=parts.filter(function(p){ return p[1]>0; });
    live.forEach(function(p,k){
      var y0=y(acc), y1=y(acc+p[1]); acc+=p[1];
      var gap=(k>0)?2:0, hgt=Math.max(0,(y0-gap)-y1);
      s+=(k===live.length-1)?revTopBar_(x, y1, bw, hgt, p[0]):'<rect class="'+p[0]+'" x="'+x.toFixed(1)+'" y="'+y1.toFixed(1)+'" width="'+bw.toFixed(1)+'" height="'+hgt.toFixed(1)+'"/>';
    });
    var showLb=!thin||i%2===0||on||M.ym===cur;
    s+=(showLb?'<text x="'+cx.toFixed(1)+'" y="'+(y(c)-6).toFixed(1)+'" text-anchor="middle" class="lbl">'+esc(revMan_(c,1))+'</text>'+
       '<text x="'+cx.toFixed(1)+'" y="'+(H-B+16)+'" text-anchor="middle" class="ax'+(on?' on':'')+'">'+(+M.ym.slice(5))+'月</text>':'')+
       ((i===0||M.ym.slice(5)==='01')?'<text x="'+cx.toFixed(1)+'" y="'+(H-B+32)+'" text-anchor="middle" class="ax yr">'+M.ym.slice(0,4)+'年</text>':'')+
       '</g>';
    pts.push([cx, y(f), f]);
  });
  /* 施設の利用料の折れ線（2px・点は8px）。最後の点の横に名前を直接書く */
  if(pts.length){
    s+='<polyline class="fline" points="'+pts.map(function(p){ return p[0].toFixed(1)+','+p[1].toFixed(1); }).join(' ')+'"/>';
    pts.forEach(function(p){ s+='<circle class="fdot" cx="'+p[0].toFixed(1)+'" cy="'+p[1].toFixed(1)+'" r="4"/>'; });
  }
  s+='<line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(0)+'" y2="'+y(0)+'" class="base"/></svg></figure>';
  return s;
}
function revTopBar_(x, y, w, h, cls){
  if(h<=0) return '';
  var r=Math.min(4, h, w/2);
  return '<path class="'+cls+'" d="M'+x.toFixed(1)+' '+(y+h).toFixed(1)+'V'+(y+r).toFixed(1)+'Q'+x.toFixed(1)+' '+y.toFixed(1)+' '+(x+r).toFixed(1)+' '+y.toFixed(1)+
         'H'+(x+w-r).toFixed(1)+'Q'+(x+w).toFixed(1)+' '+y.toFixed(1)+' '+(x+w).toFixed(1)+' '+(y+r).toFixed(1)+'V'+(y+h).toFixed(1)+'Z"/>';
}
function revNiceStep_(v){ var p=Math.pow(10, Math.floor(Math.log(v)/Math.LN10)), q=v/p; return (q<=1?1:q<=2?2:q<=5?5:10)*p; }
function revMan_(v, d){ var m=v/10000; return (d?(Math.round(m*10)/10):Math.round(m))+(d?'':'万'); }
/* 選んだ月の人ごとの内訳 */
function revDetail_(M, b, svcOn, W){
  if(!M) return '';
  var C=RevenueCalc, P=REV.params;
  var rows=M.rows.slice().sort(function(x,y){ return (b==='cash'?(y.facility+y.care+y.self)-(x.facility+x.care+x.self):(y.facilityAccrual+y.careAccrual+y.selfAccrual)-(x.facilityAccrual+x.careAccrual+x.selfAccrual)); });
  var h='<section class="rev-det" aria-labelledby="revDetH"><h3 id="revDetH">'+esc(C.ymLabel(M.ym))+'の内訳（'+(b==='cash'?'この月に入るお金':'この月に利用した分')+'）</h3>';
  if(!rows.length) return h+'<p class="rev-note">この月に数える方はいません</p></section>';
  var sp=REV.ui.split;
  h+='<div class="rev-tw"><table class="rev-tbl det"><thead><tr><th scope="col">入居者</th><th scope="col">介護度</th><th scope="col">施設の利用料</th>'+(sp?'<th scope="col">訪問</th><th scope="col">通所</th><th scope="col">分けられない</th>':'')+'<th scope="col">介護報酬</th>'+(svcOn?'<th scope="col">自費サービス</th>':'')+'<th scope="col">合計</th><th scope="col">内訳の理由</th></tr></thead><tbody>';
  var sf=0, sc=0, sv=0, sd=0, so=0, sx=0;
  rows.forEach(function(r){
    var f=b==='cash'?r.facility:r.facilityAccrual, c=b==='cash'?r.care:r.careAccrual, x=b==='cash'?r.self:r.selfAccrual, why=[];
    var rv=b==='cash'?r.careVisit:r.careVisitAccrual, rd=b==='cash'?r.careDay:r.careDayAccrual, ro=b==='cash'?r.careOther:r.careOtherAccrual;
    sf+=f; sc+=c; sv+=rv; sd+=rd; so+=ro; sx+=x;
    if(r.welfare) why.push(W?'生活保護の利用料':'生活保護（額が未登録なので、ほかの方と同じ利用料）');
    if(b==='cash'){
      if(r.admitHere) why.push('入居した月：この月の日割り（'+r.stay+'日）＋翌月分');
      else if(r.facility>0) why.push('施設の利用料は翌月分');
      if(r.facilityLostAbsent) why.push('前の月の入院 '+r.facilityAbsentDays+'日で食費・光熱費 −'+C.yen(r.facilityLostAbsent)+'円');
      if(r.care){
        var w=(+r.careFor.slice(5))+'月分の介護報酬';
        if(r.svcAdmit) w+='（入居した月の日割り '+r.svcStay+'／'+r.svcMd+'日'+(r.svcDeducted?'・−'+P.deduct+'単位':'・'+P.cutoff+'日以降の入居なので差し引かない')+'）';
        else if(r.svcStay<r.svcMd) w+='（退去まで '+r.svcStay+'／'+r.svcMd+'日）';
        if(r.svcAbsent) w+='・入院 '+r.svcAbsent+'日で −'+C.yen(r.careLostAbsent)+'円';
        why.push(w);
      }
      if(r.self||r.selfLostAbsent) why.push((+r.selfFor.slice(5))+'月分の自費サービス'+(r.selfLostAbsent?'（入院で −'+C.yen(r.selfLostAbsent)+'円）':''));
    }else{
      if(r.admitHere) why.push('入居した月（'+r.stay+'／'+r.md+'日）');
      if(r.leaveHere) why.push('退去した月（'+r.stay+'／'+r.md+'日）');
      if(r.absent) why.push('入院 '+r.absent+'日で −'+C.yen(r.lostAbsentAccrual)+'円');
    }
    if(sp&&c&&r.visitShare==null) why.push('訪問・通所に分けられない：'+revNoShareWhy_(r));
    if(r.planned) why.push(r.key.indexOf('case-')===0?'決まった案件（自動）':'見通しに足した予定');
    if(r.notes.length) why.push('⚠ '+r.notes[0]);
    h+='<tr'+(r.planned?' class="plan"':'')+'><th scope="row">'+esc(r.name||'（名前なし）')+'</th><td>'+esc((r.level||'—').replace('要介護','介護'))+'</td><td>'+C.yen(f)+'</td>'+(sp?'<td>'+(r.visitShare==null?'—':C.yen(rv))+'</td><td>'+(r.visitShare==null?'—':C.yen(rd))+'</td><td>'+(ro?C.yen(ro):'—')+'</td>':'')+'<td>'+C.yen(c)+'</td>'+(svcOn?'<td>'+(x?C.yen(x):'—')+'</td>':'')+'<td class="tot">'+C.yen(f+c+x)+'</td><td class="why">'+esc(why.join('　'))+'</td></tr>';
  });
  h+='</tbody><tfoot><tr><th scope="row">合計</th><td></td><td>'+C.yen(sf)+'</td>'+(sp?'<td>'+C.yen(sv)+'</td><td>'+C.yen(sd)+'</td><td>'+C.yen(so)+'</td>':'')+'<td>'+C.yen(sc)+'</td>'+(svcOn?'<td>'+C.yen(sx)+'</td>':'')+'<td class="tot">'+C.yen(sf+sc+sx)+'</td><td></td></tr></tfoot></table></div></section>';
  return h;
}
/* 見通しに足す予定（メモリだけ・保存しない） */
function revPlanHtml_(){
  var C=RevenueCalc, opts=revScope_().filter(function(r){ return r.active!==false; }).slice().sort(byKana)
        .map(function(r){ return '<option value="'+esc(r.id)+'">'+esc(r.name||'')+'</option>'; }).join('');
  var h='<section class="rev-plan" aria-labelledby="revPlanH"><h3 id="revPlanH">見通しに予定を足す（この画面の中だけ・保存しません）</h3>'+
    '<p class="rev-note">決まった案件の入居・退去・入院・退院は自動で入るので、ふだんは入れなくて大丈夫です。「もし1人増えたら」を試す時に使います。</p>'+
    '<div class="rev-form">'+
    '<label class="rev-lb">種類 <select id="revPType"><option value="in">入居予定</option><option value="out">退去予定</option><option value="hosp">入院予定</option><option value="ret">入院中の方が戻る見込み</option></select></label>'+
    '<label class="rev-lb" id="revPWhoL">入居者 <select id="revPWho">'+opts+'</select></label>'+
    '<label class="rev-lb" id="revPShL">使う予定 <select id="revPSh"><option value="">今の入居者の平均</option><option value="1">訪問だけ</option><option value="0">通所だけ</option><option value="0.5">半々</option></select></label>'+
    '<label class="rev-lb" id="revPLvL">介護度 <select id="revPLv">'+['要介護1','要介護2','要介護3','要介護4','要介護5','要支援1','要支援2'].map(function(l){ return '<option>'+l+'</option>'; }).join('')+'</select></label>'+
    '<label class="rev-lb"><span id="revPDateLb">入居日</span> <input type="date" id="revPDate"></label>'+
    '<label class="rev-lb" id="revPToL">戻る日（空＝未定） <input type="date" id="revPTo"></label>'+
    '<button type="button" class="rev-btn pri" data-rev="addplan">＋ 足す</button></div>'+
    '<p class="rev-note" id="revPMsg" role="status" aria-live="polite"></p>';
  if(REV.plan.length){
    h+='<ul class="rev-plist">'+REV.plan.map(function(p){
      var who=p.type==='in'?('介護度 '+p.level.replace('要介護','')):(p.name||'');
      var lb={in:'入居予定',out:'退去予定',hosp:'入院予定',ret:'戻る見込み'}[p.type];
      return '<li><span>'+esc(lb)+'：'+esc(who)+'　'+esc(p.date.replace(/-/g,'/'))+(p.type==='hosp'?'〜'+esc(p.to?p.to.replace(/-/g,'/'):'未定'):'')+'</span>'+
             '<button type="button" class="rev-btn" data-rev="delplan" data-seq="'+p.seq+'" aria-label="'+esc(lb+' '+who+' を外す')+'">外す</button></li>';
    }).join('')+'</ul>';
  }
  return h+'</section>';
}
/* 計算の前提（いつも見える所に出す）と、変えられる数字 */
function revPremiseHtml_(o){
  var C=RevenueCalc, P=REV.params, L=o.L, F=o.F;
  var h='<details class="rev-prem" open><summary>計算の前提（数字を変えると、すぐに計算し直します・この画面の中だけ）</summary><ul>'+
    '<li>介護報酬（1か月まるごと居た月）＝（介護度の限度額 − <input type="number" inputmode="numeric" min="0" max="10000" step="100" data-rev="p" data-k="deduct" value="'+P.deduct+'" aria-label="差し引く単位"> 単位）× <span id="revFpu">'+esc(String(L.feePerUnit))+'</span>円'+
      '（限度額と1単位の円は<span id="revLimSrc">'+revLimSrcText_(L)+'</span>）</li>'+
    '<li>入居した月は日割り。入居日が <input type="number" inputmode="numeric" min="1" max="31" data-rev="p" data-k="cutoff" value="'+P.cutoff+'" aria-label="差し引きをやめる日"> 日以降なら、その月は差し引かない</li>'+
    '<li>介護報酬は利用した月の <input type="number" inputmode="numeric" min="0" max="6" data-rev="p" data-k="lag" value="'+P.lag+'" aria-label="入金までの月数"> か月後の月末に入る（入院の日・退去の後の日は日割りで減る）</li>'+
    '<li>施設の利用料は前払い：入居した月に「その月の日割り＋翌月分」、以後は毎月「翌月分」。退去した月は退去日までの日割り（返金の時期のずれは見ない）</li>'+
    '<li>入院中に入るのは家賃と管理費だけ：食費と光熱費は入院した日から日割りで止まり、翌月の受け取りから差し引く</li>'+
    '<li>生活保護の方（入居者マスタの「生保」に印がある方）は、介護度によらず下の「生活保護の方の利用料」で数える。介護報酬は同じ額（自己負担の分も公費で入るため）</li>'+
    '<li>自費サービスは「💴 自費サービス」に入れた使用と単価から数え、利用した月の翌月に入る（税込み）。パックは1日でも居れば1か月分、自費支援とトロミ代は入院の日と居ない日を日割りで引く。これから入居する方の分は入れていない</li>'+
    '<li>戻る日が分からない入院は <select data-rev="openHosp" aria-label="戻る日が分からない入院の数え方"><option value="auto" id="revOpenAuto"'+(REV.ui.openHosp==='auto'?' selected':'')+'>'+esc(revOpenAutoText_())+'</option><option value="eom"'+(REV.ui.openHosp==='eom'?' selected':'')+'>今月末に戻るとみなす</option><option value="open"'+(REV.ui.openHosp==='open'?' selected':'')+'>戻らない（ずっと入院）とみなす</option></select>（出来事に「戻る予定の日」があれば、その日を使います）</li>'+
    '<li>入院の期間は、入居者マスタの「🏥 入院／復帰」を押した日から作る（「📅 出来事を入れる」で入れた入院・退院は、上の「自動で見通しに入れる」にチェックがある間、押した日ではなく出来事の日で数える）</li>'+
    '</ul>';
  h+='<div class="rev-fees"><b>施設の利用料（月額・円）</b>　<span id="revFeeSrc">'+revFeeSrcText_(F.src)+'</span>'+
     '<div class="rev-fgrid">'+['要介護1','要介護2','要介護3','要介護4','要介護5','要支援1','要支援2'].map(function(lv){
       var v=F.fees[lv]; return '<label class="rev-lb">'+esc(lv)+' <input type="number" inputmode="numeric" min="0" max="1000000" step="10" data-rev="fee" data-lv="'+esc(lv)+'" value="'+(v==null?'':v)+'"></label>';
     }).join('')+'</div>'+
     '<b>入院中に止まる分（月額・円）</b>　'+revAmtHtml_(REV_AMT.stop)+'<p class="rev-note">上の利用料（月額）に含まれている食費と光熱費を、同じ税の扱い（税込みなら税込み）で入れ、「この額を登録する」を押すと、全部の端末に効きます。</p>'+revAmtBtn_(REV_AMT.stop)+
     '<b>生活保護の方の利用料（月額・円）</b>　'+revAmtHtml_(REV_AMT.wel)+'<p class="rev-note">1か月の利用料（家賃・管理費・食費・光熱費の合計）と、そのうちの食費と光熱費を、上の利用料と同じ税の扱いで入れます。</p>'+revAmtBtn_(REV_AMT.wel)+
     '<button type="button" class="rev-btn" id="revFeeReset" data-rev="feereset"'+(F.src==='device'?'':' hidden')+'>この端末の表を消して施設情報の表に戻す</button>'+
     '<p class="rev-note">画面で直した利用料の表（金額だけ）はこの端末に残します。氏名・介護度・入院の記録・足した予定は残しません。</p></div>';
  h+='<p class="rev-note" id="revLimLine">'+revLimLineText_(L)+'</p>';
  return h+'</details>';
}
/* 押す・選ぶ（1回だけ付ける・CSP のため直書きの onclick は使わない） */
function revBind_(){
  if(REV.bound) return; REV.bound=true;
  var box=$('rosterBox'); if(!box) return;
  function pick(e){ var t=e.target; while(t&&t!==box){ if(t.getAttribute&&t.getAttribute('data-rev')) return t; t=t.parentNode; } return null; }
  box.addEventListener('click',async function(e){
    if(curView!=='rev') return; var t=pick(e); if(!t) return; var a=t.getAttribute('data-rev');
    if(a==='reload'){ REV.stopForm=null; REV.welForm=null; revEnsure(true); revRedraw_(); revVac_(true); revBill_('force'); revSb_('force'); revMs_('force'); }
    else if(a==='bill') revBill_('open');
    else if(a==='samebld') revSb_('open');
    else if(a==='moshimo') revMs_('open');
    else if(a==='basis'){ REV.ui.basis=t.getAttribute('data-val')==='accrual'?'accrual':'cash'; revSaveUi_(); revRedrawMain_(); }
    else if(a==='sel'){ REV.sel=t.getAttribute('data-ym')||''; revRedrawMain_(); var d=$('revDetH'); if(d&&d.scrollIntoView) d.scrollIntoView({block:'nearest'}); }
    else if(a==='addplan') revAddPlan_();
    else if(a==='stopsave') revAmtSave_(REV_AMT.stop);
    else if(a==='welsave') revAmtSave_(REV_AMT.wel);
    else if(a==='delplan'){ var sq=+t.getAttribute('data-seq'); REV.plan=REV.plan.filter(function(p){ return p.seq!==sq; }); revRedraw_(); }
    else if(a==='feereset'){ if(!(await SUDialog.confirm('この端末で入れた施設の利用料の表を消して、施設情報の表に戻します。よろしいですか？'))) return; if(curView!=='rev') return; try{ localStorage.removeItem(REV_FEES_KEY); }catch(e2){} revRedraw_(); }
  });
  box.addEventListener('toggle',function(e){ if(e.target&&e.target.getAttribute&&e.target.getAttribute('data-rev-auto')) REV.autoOpen=e.target.open; },true);   /* 描き直しても開いたまま */
  /* マウス・指を押している間は数字の部分を差し替えない（押した部品を消さない） */
  box.addEventListener('pointerdown',function(){ if(curView==='rev') REV.ptrDown=true; });
  window.addEventListener('pointerup',function(){ if(!REV.ptrDown) return; REV.ptrDown=false; if(REV.mainPending) setTimeout(revRedrawMain_,0); });
  window.addEventListener('pointercancel',function(){ REV.ptrDown=false; if(REV.mainPending) setTimeout(revRedrawMain_,0); });
  /* 予定の欄の入れかけの値はメモリに控え、画面を作り直しても戻す（端末には残さない） */
  box.addEventListener('input',function(e){ if(curView!=='rev') return; revFormKeep_(e.target); var A=e.target&&e.target.getAttribute&&REV_AMT[e.target.getAttribute('data-rev')]; if(A) revAmtKeep_(A,e.target); });
  box.addEventListener('keydown',function(e){
    if(curView!=='rev'||(e.key!=='Enter'&&e.key!==' ')) return; var t=pick(e); if(!t||t.getAttribute('data-rev')!=='sel') return;
    e.preventDefault(); REV.sel=t.getAttribute('data-ym')||''; revRedrawMain_();
    var again=box.querySelector('[data-rev="sel"][data-ym="'+REV.sel+'"]'); if(again) again.focus();
  });
  box.addEventListener('change',function(e){
    if(curView!=='rev') return; var t=e.target, a=t&&t.getAttribute&&t.getAttribute('data-rev');
    revFormKeep_(t);
    if(t&&t.id==='revPType'){ revPaintForm_(); return; }
    if(!a) return;
    if(a==='months'){ var n=+t.value; if([6,12,18,24].indexOf(n)>=0){ REV.ui.months=n; revSaveUi_(); } revRedrawMain_(); }
    else if(a==='startBack'){ var sbk=+t.value; if(REV_START_BACKS.indexOf(sbk)>=0){ REV.ui.startBack=sbk; revSaveUi_(); } revRedrawMain_(); revLoadStates_(); }
    else if(a==='split'){ REV.ui.split=!!t.checked; revSaveUi_(); revRedrawMain_(); }
    else if(a==='auto'){ REV.ui.auto=!!t.checked; revSaveUi_(); revRedrawMain_(); }
    else if(a==='openHosp'){ REV.ui.openHosp=['open','eom'].indexOf(t.value)>=0?t.value:'auto'; revSaveUi_(); revRedrawMain_(); }
    else if(a==='p'){
      var k=t.getAttribute('data-k'), v=Math.floor(Number(t.value)), rg={deduct:[0,10000],cutoff:[1,31],lag:[0,6]}[k];
      if(rg&&isFinite(v)&&v>=rg[0]&&v<=rg[1]){ REV.params[k]=v; }
      else { toast('入れられる数は '+(rg?rg[0]+'〜'+rg[1]:'')+' です'); t.value=REV.params[k]; }
      revRedrawMain_();
    }
    else if(a==='fee'){
      var cur=revFees_().fees, nx={}; RevenueCalc.LEVELS.forEach(function(lv){ if(cur[lv]!=null) nx[lv]=cur[lv]; });
      var lv=t.getAttribute('data-lv'), s=String(t.value).trim();
      if(s===''){ delete nx[lv]; }
      else { var f=RevenueCalc.normFees((function(){ var o={}; o[lv]=s; return o; })()); if(f[lv]==null){ toast('金額は0〜1,000,000円の整数で入れてください'); t.value=(cur[lv]==null?'':cur[lv]); return; } nx[lv]=f[lv]; }
      try{ localStorage.setItem(REV_FEES_KEY, JSON.stringify(nx)); }catch(e3){ toast('この端末に表を残せませんでした（読み込み直すと消えます）'); }
      revRedrawMain_();
    }
  });
}
/* 入れている途中の額（メモリだけ・数字として読めない間は控えない） */
function revAmtKeep_(A,t){ var F=REV[A.form]||(REV[A.form]={}); if(t.validity&&t.validity.badInput) delete F[t.getAttribute('data-k')]; else F[t.getAttribute('data-k')]=String(t.value); }
var REV_FORM_IDS=['revPType','revPWho','revPLv','revPSh','revPDate','revPTo'];
function revFormKeep_(t){ if(t&&t.id&&REV_FORM_IDS.indexOf(t.id)>=0) REV.form[t.id]=String(t.value||''); }
function revPaintForm_(){
  REV_FORM_IDS.forEach(function(id){ var el=$(id), v=REV.form[id]; if(el&&v!=null&&el.value!==v){ el.value=v; if(el.value!==v) delete REV.form[id]; } });
  var ty=($('revPType')||{}).value||'in';
  var show=function(id,on){ var el=$(id); if(el) el.hidden=!on; };
  show('revPWhoL', ty!=='in'); show('revPLvL', ty==='in'); show('revPShL', ty==='in'); show('revPToL', ty==='hosp');
  var lb=$('revPDateLb'); if(lb) lb.textContent={in:'入居日',out:'退去日',hosp:'入院日',ret:'戻る日'}[ty]||'日付';
}
function revAddPlan_(){
  var ty=($('revPType')||{}).value||'in', d=($('revPDate')||{}).value||'', to=($('revPTo')||{}).value||'', msg=$('revPMsg');
  var say=function(s){ if(msg) msg.textContent=s; };
  if(!RevenueCalc.isYmd(d)){ say('日付を入れてください'); return; }
  var p={seq:++REV.planSeq, type:ty, date:d};
  if(ty==='in'){ p.level=($('revPLv')||{}).value||'要介護1'; p.label=d.slice(5).replace('-','/')+'・'+p.level.replace('要介護','介護');
    var shv=($('revPSh')||{}).value; if(shv==='1'||shv==='0'||shv==='0.5') p.share=Number(shv); }
  else {
    var id=($('revPWho')||{}).value||'', r=(roster||[]).filter(function(x){ return String(x.id)===String(id); })[0];
    if(!r){ say('入居者を選んでください'); return; }
    p.id=String(r.id); p.name=r.name||'';
    if(ty==='hosp'){ if(to&&!(RevenueCalc.isYmd(to)&&to>d)){ say('戻る日は入院日より後の日にしてください'); return; } p.to=to; }
  }
  REV.plan.push(p); REV.form={revPType:ty}; revRedraw_();
}
