/* ── 薬情の反映記録（30日）（2026-10-24 代表者の決定）──
   入居者マスタGAS（med-cand.gs の op 'yjLog'）から、その方の薬情の取り込みの反映記録（30日以内・新しい順）を読み、
   詳細画面の「定期薬の変更履歴」の下に出す。★事務所PCだけ（現場端末では取りに行かない・出さない）。管理者に限らない
   ★記録はメモリにだけ置く（localStorage に書かない）。開き直すと取り直す。0件・読めない時は欄ごと出さない
   ★応答は、開いている方（curResident.id）と世代（yjlGen・devGen）が出した時と同じ時だけ使う
   ★印刷しない（@media print で消す・PRINT_SECS に入れない） */
var yjlGen=0, yjlMem={id:'', rows:null};
/* 控えを捨てて世代を進める（開き直し・現場用への切り替えで呼ぶ。届いた応答は世代で捨てる） */
function yjlReset_(){ yjlMem={id:'', rows:null}; yjlGen++; }
/* at（ISO）を日本時間の yyyy-MM-dd HH:mm にする */
function yjlAt_(s){
  var t=String(s==null?'':s), d=new Date(t); if(!t||isNaN(d.getTime())) return t;
  var j=new Date(d.getTime()+9*3600000); function p2(n){ return ('0'+n).slice(-2); }
  return j.getUTCFullYear()+'-'+p2(j.getUTCMonth()+1)+'-'+p2(j.getUTCDate())+' '+p2(j.getUTCHours())+':'+p2(j.getUTCMinutes());
}
function yjlHtml_(rows){
  var str=function(v){ return typeof v==='string'?v:''; };
  var list=Array.isArray(rows)?rows.filter(function(e){ return e&&typeof e==='object'&&!Array.isArray(e); }):[];
  if(!list.length) return '';
  var body=list.map(function(e){
    return '<details class="yjl-e"><summary><span class="mh-at">'+esc(yjlAt_(e.at))+'</span>'+
      '<span class="mh-via">調剤日 '+esc(str(e.srcDate))+'</span><span class="mh-via">確かめた人 '+esc(str(e.by))+'</span></summary>'+
      '<div class="yjl-lbl">書類の行と扱い</div><pre class="yjl-pre">'+esc(str(e.docRows))+'</pre>'+
      '<div class="yjl-lbl">反映前</div><pre class="yjl-pre">'+esc(str(e.before)||'（記載なし）')+'</pre>'+
      '<div class="yjl-lbl">反映後</div><pre class="yjl-pre">'+esc(str(e.after))+'</pre></details>';
  }).join('');
  return '<div class="sec sec-yjlog"><div class="sec-lbl">薬情の反映記録（30日）</div><div class="sec-body">'+
    '<div class="cell" style="border-right:none;border-bottom:none">'+body+'</div></div></div>';
}
/* 詳細画面の枠（renderView が置く）。この方の記録をまだ取っていなければ取りに行く。届いたら枠の中身だけ入れる */
function yjlSlot_(r){
  if(getDeviceRole()==='field'||!r||r.id==null||r.id==='') return '';
  var id=String(r.id);
  if(yjlMem.id!==id){ yjlMem={id:id, rows:null}; yjlLoad_(id); }
  return '<div class="yjl-slot" id="yjlSlot" data-id="'+esc(id)+'">'+(yjlMem.rows?yjlHtml_(yjlMem.rows):'')+'</div>';
}
/* 詳細画面の「担当者会議」の欄（2026-10-25 本人指示）。担当者会議のページへのリンクだけを出す。
   ★渡すのは利用者No（resident=）だけ。氏名・居室は URL に載せない（あちらがサーバーから読む）
   ★現場端末では欄ごと出さない（担当者会議のページも現場端末では使えないため）。印刷しない（.sec-cmeet を @media print で消す）
   ★他の画面へのリンク（この方を各アプリで開く）と同じく別タブで開く＝マスタで見ていた内容を失わない */
function meetingLinkHtml_(r){
  if(getDeviceRole()==='field'||!r||r.id==null||r.id==='') return '';
  return '<div class="sec sec-cmeet"><div class="sec-lbl">担当者会議</div><div class="sec-body">'+
    '<div class="cell" style="border-right:none;border-bottom:none">'+
    '<a class="rlink" target="_blank" rel="noopener" href="'+esc('care-meeting.html?resident='+encodeURIComponent(String(r.id)))+'">📋 担当者会議の記録を開く</a>'+
    '</div></div></div>';
}
/* 詳細画面の「受診連絡」の欄（2026-11-28 本人「推奨どおり」）。受診連絡の画面へのリンクだけを出す。担当者会議の欄と同じ決まり:
   ★渡すのは利用者No（resident=）だけ。氏名・居室は URL に載せない（あちらがサーバーから読む）
   ★現場端末では欄ごと出さない（受診連絡も現場端末では使えないため）。印刷しない（.sec-hvisit を @media print で消す）
   ★別タブで開く＝マスタで見ていた内容を失わない */
function hvisitLinkHtml_(r){
  if(getDeviceRole()==='field'||!r||r.id==null||r.id==='') return '';
  return '<div class="sec sec-hvisit"><div class="sec-lbl">受診連絡</div><div class="sec-body">'+
    '<div class="cell" style="border-right:none;border-bottom:none">'+
    '<a class="rlink" target="_blank" rel="noopener" href="'+esc('hospital-visit.html?resident='+encodeURIComponent(String(r.id)))+'">🏥 受診連絡（病院への手紙・受診の結果）を開く</a>'+
    '</div></div></div>';
}
function yjlLoad_(id){
  if(getDeviceRole()==='field'||!CFG.url) return;
  var gen=++yjlGen, dg=devGen;
  apiPostRaw({action:'medCand', op:'yjLog', id:id},25000).then(function(r){
    if(gen!==yjlGen||dg!==devGen||getDeviceRole()==='field') return;
    if(!curResident||String(curResident.id)!==id||yjlMem.id!==id) return;   /* 開いている方が違えば捨てる */
    if(!r||r.ok!==true||!Array.isArray(r.rows)) return;                    /* 古いGAS・読めない時は欄を出さない */
    yjlMem.rows=r.rows;
    var el=$('yjlSlot'); if(el&&el.getAttribute('data-id')===id) el.innerHTML=yjlHtml_(r.rows);
    yrPaintSlot_();   /* 見直しの印（薬剤情報の欄の頭・2026-11-11） */
  })['catch'](function(){ /* 読めない時は欄を出さない（画面は止めない） */ });
}
/* ── 薬情の反映の見直し（2026-11-11 代表者の決定）──
   まとめて反映・完全入れ替え（すべて入れ替え・11/10 夜の自動の中止）で定期薬を消した・変えた方に、詳細画面の「薬剤情報」の欄の頭へ
   「まとめて反映（日時・確かめた人）」の印を7日間出し、看護職・薬剤師が「見直した」を押すと消す。
   7日を過ぎて見直されていない方は赤い「期限切れ」の印にし、反映から14日まで残す（2026-11-13 代表者の決定・期限切れの語のほかの文は仮置き）。管理者には一覧（🔎 薬情の見直し）と、
   メニューの札の数（rm_yjrev_due・件数と日付だけ）を出す。
   ★印を出すかは YakujoCalc.reviewMark（純関数・check/unit/yakujo_review_test.js）。記録は反映記録（yjLog・yjAudit）を使う
   ★「見直した」を押せるかはサーバー（入居者マスタの GAS／res-write の yjReview）が、ログインと「アプリの使える人」の「薬の見直し」
     （yj-review）で決める。管理者は常に可・事務所は許された人だけ・現場は不可。画面は押せる人を決めない
   ★事務所PCだけ・画面だけ（印刷しない）。記録はメモリにだけ置き、localStorage にはメニューの札の件数と日付だけを書く
   ★応答は、出した時の世代（yrGen・devGen）と開いている方が同じ時だけ使う */
var yrGen=0, yrCountGen=0, yrAudit=null, yrBusy=false, yrMsg={}, yrOpener=null, yrShown={id:'', marks:[]};
var YR_MENU_KEY='rm_yjrev_due';
var YR_SRV_OLD='まだ使えません（入居者マスタの受け口の更新が必要です。管理者に連絡してください）';
function yrCalcOk_(){ return typeof YakujoCalc!=='undefined'&&typeof YakujoCalc.reviewMark==='function'; }
function yrKey_(m){ return m.id+'\n'+m.srcKey+'\n'+m.at; }
function yrMarksOf_(rows, id){
  if(!yrCalcOk_()||!Array.isArray(rows)) return [];
  var now=Date.now();
  return rows.map(function(e){
    var m=YakujoCalc.reviewMark(e, now);
    if(m&&!m.id) m.id=String(id==null?'':id);
    return m;
  }).filter(function(m){ return m&&m.srcKey&&m.at; });
}
function yrGoneText_(m){
  if(!m.gone.length) return m.stop?('中止 '+m.stop+'行（消えた行は記録から読めませんでした）'):'';
  return '定期薬から無くなった行'+(m.change?'（中止の行と、変える前の行）':'')+'：'+m.gone.join('、');
}
/* 詳細画面の「薬剤情報」の欄の頭の枠（renderView が置く）。中身は反映記録が届いた時に入る */
function yrSlot_(r){
  if(getDeviceRole()==='field'||!r||r.id==null||r.id==='') return '';
  var id=String(r.id);
  return '<div class="yr-slot" id="yrSlot" data-id="'+esc(id)+'">'+(yjlMem.id===id&&yjlMem.rows?yrMarkHtml_(id, yjlMem.rows):'')+'</div>';
}
function yrMarkHtml_(id, rows){
  var ms=yrMarksOf_(rows, id);
  yrShown={id:String(id), marks:ms};   /* 押したボタンは、描いた時の印を指す（描いた後に7日を過ぎた印で並びがずれないように・反証レビューの指摘4） */
  if(!ms.length) return '';
  var login=mcHasLogin_();
  return '<div class="yr-box" role="note">'+ms.map(function(m, i){
    var g=yrGoneText_(m), msg=yrMsg[yrKey_(m)]||'';
    var over=m.overdue===true;
    return '<div class="yr-mark'+(over?' yr-over':'')+'"><div class="yr-t">⚠ '+(over?'<span class="yr-tag">期限切れ</span> ':'')+'見直してください：'+esc(m.text)+'</div>'+
      (g?'<div class="yr-g">'+esc(g)+(m.truncated?'（記録が長く、途中までです）':'')+'</div>':'')+
      '<div class="yr-u">'+(over?'見直しの期限（'+esc(m.until)+'）を過ぎています。'+esc(m.end)+' まで出します。':esc(m.until)+' までに見直してください（過ぎると「期限切れ」になり、'+esc(m.end)+' まで出します）。')+'看護職・薬剤師が今の定期薬を見直したら「見直した」を押してください。</div>'+
      '<div class="yr-acts">'+(login?'<button type="button" class="btn btn-ok yr-done" data-i="'+i+'"'+(yrBusy?' disabled':'')+'>✔ 見直した</button>':'<span class="yr-msg">「見直した」はログインしてから押せます</span>')+
      (msg?'<span class="yr-msg" role="status">'+esc(msg)+'</span>':'')+'</div></div>';
  }).join('')+'</div>';
}
function yrPaintSlot_(){
  try{
    var el=$('yrSlot'); if(!el) return;
    var id=el.getAttribute('data-id');
    if(getDeviceRole()==='field'||yjlMem.id!==id||!yjlMem.rows){ el.innerHTML=''; return; }
    el.innerHTML=yrMarkHtml_(id, yjlMem.rows);
  }catch(e){ rmNote_('見直しの印', e); }
}
/* 「見直した」を押した（i は印の並びの番号） */
async function yrReview_(i){
  if(yrBusy||getDeviceRole()==='field') return;
  var el=$('yrSlot'); if(!el) return;
  var id=el.getAttribute('data-id');
  if(yjlMem.id!==id||!yjlMem.rows||yrShown.id!==id) return;
  var m=yrShown.marks[i]; if(!m) return;
  var dg0=devGen;
  if(!(await SUDialog.confirm('「'+m.text+'」の反映を見直しましたか？\n今の定期薬が処方どおりかを確かめてから押してください。\n押すとこの印は消え、反映記録に見直した時刻とあなたのログインが残ります。'))) return;
  /* 窓の間に端末の用途・開いている方・印が変わった・送り始めた時は送らない（画面の中の窓・2026-11-13・仮置き） */
  var el1=$('yrSlot');   /* 描き直しで印の物は作り直されるので、同じ印か（番号・印・時刻）で比べる */
  if(yrBusy||dg0!==devGen||getDeviceRole()==='field'||!el1||el1.getAttribute('data-id')!==id||yjlMem.id!==id||yrShown.id!==id||!yrShown.marks.some(function(x){ return yrKey_(x)===yrKey_(m); })) return;
  var key=yrKey_(m), dg=devGen, gen=yrGen;
  yrBusy=true; yrMsg[key]='残しています…'; yrPaintSlot_();
  function done(msg){ yrMsg[key]=msg||''; }
  rmAccessToken_()['catch'](function(){ return ''; }).then(function(at){
    if(dg!==devGen) return;
    if(!at){ done('ログインし直してから押してください（何も書いていません）'); return; }
    return apiPostRaw({action:'medCand', op:'yjReview', id:m.id, srcKey:m.srcKey, at:m.at, accessToken:at},30000).then(function(r){
      if(dg!==devGen) return;
      if(r&&r.ok===true){
        var ra=String(r.reviewedAt||new Date().toISOString()), rb=String(r.reviewedBy||'');
        [yjlMem.rows, yrAudit&&yrAudit.rows].forEach(function(list){
          (Array.isArray(list)?list:[]).forEach(function(e){
            if(e&&String(e.id||id)===m.id&&e.srcKey===m.srcKey&&e.at===m.at){ e.reviewedAt=ra; e.reviewedBy=rb; }
          });
        });
        done(''); toast(r.already?'この反映は既に見直されています（'+(rb||'記録あり')+'）':'✅ 見直した印を残しました');
        if(yrAudit&&Array.isArray(yrAudit.rows)) yrSaveDue_(); else yrCountLoad_();
        if(gen===yrGen) yrPaint_();
        return;
      }
      if(r&&r.denied) done('「見直した」は、管理者が「アプリの使える人」の「薬の見直し」で許した方だけが押せます。管理者は2段階認証を済ませてから押してください（何も書いていません）');
      else if(r&&r.unverified) done('ログインを確かめられませんでした。ログインし直してから押してください（何も書いていません）');
      else if(r&&r.missing) done('反映記録が見つかりませんでした（30日を過ぎて消えた可能性があります）');
      else if(r&&/不明な操作/.test(String(r.error||''))) done(YR_SRV_OLD);
      else done('残せませんでした：'+rmErrWords_(String((r&&r.error)||'不明な応答'),'見直しの印'));
    }).catch(function(e){
      if(dg!==devGen) return;
      var s=String(e&&e.message||e);
      if(/受け付けていません|不明なaction|不明な操作/.test(s)) done(YR_SRV_OLD);
      else done('残せたか分かりません（'+rmErrWords_(s,'見直しの印')+'）。画面を開き直して、印が消えているか確かめてください');
    });
  }).then(function(){ yrBusy=false; if(dg===devGen) yrPaintSlot_(); });
}
/* 管理者の一覧（全員の反映記録・30日）を読む。メニューの札の数もここで書く */
function yrAuditLoad_(){
  if(getDeviceRole()==='field'||!CFG.url||!yrCalcOk_()) return;
  var gen=++yrGen, dg=devGen;
  if(yrAudit) yrAudit.loading=true; else yrAudit={loading:true};
  yrPaint_();
  rmAccessToken_()['catch'](function(){ return ''; }).then(function(at){
    if(!at) return {ok:false, error:'ログインし直してから開いてください'};
    return apiPostRaw({action:'medCand', op:'yjAudit', accessToken:at, screen:'resident-master'},40000);
  }).then(function(r){
    if(gen!==yrGen||dg!==devGen||getDeviceRole()==='field') return;
    if(!r||r.ok!==true||!Array.isArray(r.rows)){
      var er=String((r&&r.error)||'不明な応答');
      yrAudit={err:/不明な操作/.test(er)?YR_SRV_OLD:rmErrWords_(er,'見直しの一覧')}; return;
    }
    yrAudit={rows:r.rows, more:!!r.more, at:Date.now()};
    yrSaveDue_();
  })['catch'](function(e){
    if(gen!==yrGen||dg!==devGen) return;
    var s=String(e&&e.message||e);
    yrAudit={err:/受け付けていません|不明なaction|不明な操作/.test(s)?YR_SRV_OLD:rmErrWords_(s,'見直しの一覧')};
  }).then(function(){ if(gen===yrGen) yrPaint_(); });
}
/* 札の数だけを読む（countOnly: サーバーは時刻・まとめて反映か・扱いの語・見直したかだけを返し、薬の名前・番号を返さない＝開いた記録も残らない）。
   ページを開いた時と反映の後に呼ぶ。全員分の中身は「🔎 薬情の見直し」を開いた時だけ読む（審査の指摘・必要最小限の取得） */
function yrCountLoad_(){
  if(getDeviceRole()==='field'||!CFG.url||!yrCalcOk_()) return;
  var gen=++yrCountGen, dg=devGen;
  rmAccessToken_()['catch'](function(){ return ''; }).then(function(at){
    if(!at) return null;
    return apiPostRaw({action:'medCand', op:'yjAudit', countOnly:true, accessToken:at},40000);
  }).then(function(r){
    if(gen!==yrCountGen||dg!==devGen||getDeviceRole()==='field') return;
    if(r&&r.ok===true&&Array.isArray(r.rows)) yrSaveDueRows_(r.rows);
  })['catch'](function(){ /* 数えられない時は札を前のままにする（画面は止めない） */ });
}
/* 反映の後: 一覧を開いていれば読み直し、開いていなければ次に開いた時に読み直す。札の数も読み直す */
function yrAfterApply_(){
  var m=$('mYjRev');
  if(m&&m.classList.contains('on')) yrAuditLoad_(); else { yrGen++; yrAudit=null; }
  yrCountLoad_();
}
function yrSaveDueRows_(rows){
  try{
    if(getDeviceRole()==='field'||!Array.isArray(rows)||!yrCalcOk_()) return;
    var d=YakujoCalc.reviewMenuDue(rows, Date.now(), todayISO());
    if(d) localStorage.setItem(YR_MENU_KEY, JSON.stringify(d));
  }catch(e){ /* 残せなくても画面は動く */ }
}
/* メニューの札（管理者にだけ出る・件数と日付だけ）。全員の記録を読めた時だけ書く */
function yrSaveDue_(){ if(yrAudit&&Array.isArray(yrAudit.rows)) yrSaveDueRows_(yrAudit.rows); }
function yrPaint_(){
  var box=$('yrBody'), m=$('mYjRev'); if(!box||!m||!m.classList.contains('on')) return;
  var A=yrAudit, h='';
  if(!A||A.loading&&!A.rows){ box.innerHTML='<p class="yr-note" role="status">読み込んでいます…</p>'; return; }
  if(A.err){ box.innerHTML='<p class="yr-note" role="alert">読み込めませんでした：'+esc(A.err)+'</p>'; return; }
  var now=Date.now(), pend=[], nOver=0;
  A.rows.forEach(function(e){ var k=YakujoCalc.reviewMark(e, now); if(k){ pend.push(k); if(k.overdue===true) nOver++; } });
  var open=function(id){ return '<button type="button" class="btn btn-gray yr-go" data-id="'+esc(id)+'">開く</button>'; };
  h+='<h3 class="yr-sec">見直し待ち '+pend.length+' 件'+(nOver?'（うち<span class="yr-over-n">期限切れ '+nOver+' 件</span>）':'')+'</h3>';
  h+='<p class="yr-note">まとめて反映・すべて入れ替えで定期薬を消した・変えた方と、受診連絡から渡された受診の結果を反映した方です。反映から7日間、詳細画面の「薬剤情報」の欄に印が出ます。7日を過ぎて見直されていない方は「期限切れ」（赤）にし、反映から14日まで印を出します。</p>';
  if(pend.length){
    h+='<div class="yr-wrap"><table class="yr-tbl"><thead><tr><th scope="col">番号</th><th scope="col">印</th><th scope="col">無くなった行</th><th scope="col">見直しの期限</th><th scope="col"></th></tr></thead><tbody>'+
      pend.map(function(k){
        var over=k.overdue===true;
        return '<tr'+(over?' class="yr-over"':'')+'><td>'+esc(k.id)+'</td><td>'+(over?'<span class="yr-tag">期限切れ</span> ':'')+esc(k.text)+'</td><td>'+esc(yrGoneText_(k)||'なし（変えただけ）')+'</td><td>'+
          (over?'期限切れ（'+esc(k.until)+'）・'+esc(k.end)+' まで出します':esc(k.until))+'</td><td>'+open(k.id)+'</td></tr>';
      }).join('')+
      '</tbody></table></div>';
  }
  var au=YakujoCalc.replaceAudit(A.rows);
  h+='<h3 class="yr-sec">完全入れ替えで定期薬を消した反映 '+au.length+' 件</h3>';
  h+='<p class="yr-note">11/10 夜の公開（21:51ごろ）から自動の中止をやめた公開（23:19ごろ）までは、かかりつけ病院の名前が書類にある方の「書類に無い今の薬」を自動で中止にしていました。'+
     'その間の中止は、自動か人が選んだかを記録から見分けられないため全部出しています（古い画面を開いたままの端末を見込み、11/10 の終わりまでを含めます）。それ以後は「すべて入れ替え」を押した反映だけです。'+
     '「無くなった行」は反映の前後の差で、変える前の行も含みます。反映記録は30日で消えます。</p>';
  if(au.length){
    h+='<div class="yr-wrap"><table class="yr-tbl"><thead><tr><th scope="col">番号</th><th scope="col">日時</th><th scope="col">種類</th><th scope="col">無くなった行</th><th scope="col">確かめた人</th><th scope="col">見直し</th><th scope="col"></th></tr></thead><tbody>'+
      au.map(function(x){
        var kind=(x.type==='all'?'すべて入れ替え':'自動の中止の期間（中止 '+x.stop+'行）')+(x.bulk?'・まとめて反映':'');
        var gone=x.gone.length?x.gone.join('、')+(x.truncated?'（記録は途中まで）':''):'（読めませんでした）';
        return '<tr><td>'+esc(x.id)+'</td><td>'+esc(x.at)+'</td><td>'+esc(kind)+'</td><td>'+esc(gone)+'</td><td>'+esc(x.by||'不明')+'</td><td>'+
          esc(x.reviewedAt?(x.reviewedAt+' '+x.reviewedBy):'まだ')+'</td><td>'+open(x.id)+'</td></tr>';
      }).join('')+'</tbody></table></div>';
  } else h+='<p class="yr-note">ありません。</p>';
  if(A.more) h+='<p class="yr-note">記録が500件を超えたため、古い分は出していません。</p>';
  box.innerHTML=h;
}
function yrOpen_(){
  if(getDeviceRole()==='field') return;
  var m=$('mYjRev'); if(!m) return;
  yrOpener=document.activeElement;
  m.classList.add('on'); navEnter();
  try{ $('mYjRevH').focus(); }catch(e){}
  if(!yrAudit||yrAudit.err) yrAuditLoad_(); else yrPaint_();
}
function yrClose_(){
  var m=$('mYjRev'); if(!m||!m.classList.contains('on')) return;
  m.classList.remove('on'); $('yrBody').innerHTML='';
  if($('sc-list').classList.contains('on')) navLeave();
  try{ if(yrOpener&&yrOpener.focus&&document.contains(yrOpener)) yrOpener.focus(); }catch(e){}
}
function yrPurge_(){
  yrGen++; yrCountGen++; yrAudit=null; yrMsg={}; yrBusy=false;
  try{ var m=$('mYjRev'); if(m) m.classList.remove('on'); var b=$('yrBody'); if(b) b.innerHTML=''; var o=$('yrOpen'); if(o) o.hidden=true; var sl=$('yrSlot'); if(sl) sl.innerHTML=''; }catch(e){}
}
function yrWire_(){
  var ob=$('yrOpen'), m=$('mYjRev');
  if(ob) ob.addEventListener('click', yrOpen_);
  document.addEventListener('click', function(e){
    var t=e.target&&e.target.closest?e.target.closest('.yr-done'):null;
    if(t&&!t.disabled) yrReview_(Number(t.getAttribute('data-i')));
  });
  if(!m) return;
  m.addEventListener('keydown', function(e){
    if(e.isComposing||e.keyCode===229) return;
    if(e.key==='Escape'){ yrClose_(); return; }
    if(e.key==='Tab'){
      var f=Array.prototype.filter.call(m.querySelectorAll('button,[tabindex]'),function(x){ return !x.disabled&&x.offsetParent!==null&&x.tabIndex>=0; });
      if(!f.length) return;
      if(e.shiftKey&&document.activeElement===f[0]){ e.preventDefault(); f[f.length-1].focus(); }
      else if(!e.shiftKey&&document.activeElement===f[f.length-1]){ e.preventDefault(); f[0].focus(); }
    }
  });
  m.addEventListener('click', function(e){
    var t=e.target; if(!t||!t.closest) return;
    if(t.id==='yrClose'||t===m){ yrClose_(); return; }
    if(t.id==='yrReload'){ yrAuditLoad_(); return; }
    var g=t.closest('.yr-go');
    if(g){ var id=g.getAttribute('data-id'); yrClose_(); if(id) openResident(id); }
  });
}
