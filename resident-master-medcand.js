/* ═══════════ 薬の変更候補（2026-10-06 代表者の決定・案B）═══════════
   申送の原文の薬の行（直近14日・2026-10-10 から。それまでは AI 要約の「服薬関連」）から「薬剤情報（定期）」を直す候補を出し、管理者が見比べて
   「反映する／反映しない」を決める。判断と反映はサーバー（入居者マスタGAS の med-cand.gs・action 'medCand'）が受ける。
   ★管理者（Google＋2段階認証でログイン中・role 'admin'）にだけ出す。現場端末では何もしない（取りにも行かない）。
     これは「出すかどうか」の判定で、権限の境目ではない。定期薬の書き換えは従来どおり事務所の合言葉で守られ、
     反映できる中身は編集画面で直せる範囲と同じ。
   ★申送の本文・定期薬は端末に保存しない（メモリだけ。閉じたら捨てる）。
   ★判断の材料は申送の【原文】。AI 要約（ledger）は見出しとして並べるだけで、原文が見つからない候補は反映させない（反証レビュー指摘3）。
   ★定期薬と記録は外部の AI へ送らない（代表者の決定 2026-10-27。AI の直し案は止めた）。直し案は人が手で書く。
   ★差分（追加・中止・変更）を画面が自分で数えて見せ、人が「反映する」を押した時だけ書く。
     同じ薬の二重・「（不明）」は ⚠ で知らせ、二重と（不明）は反映させない。
   ★反映はサーバーが「見比べた時の定期薬（before）」と今の値が同じ時だけ書き、同じ候補の二度目の反映は断る。
   ★候補の印は「利用者No・記録の日付・本文の指紋」（台帳の並び順は使わない＝台帳が作り直されても判断がずれない）。
   ★世代は2本: 一覧の読み込み（mcGen）と、開いている候補の作業（mcWorkGen）。閉じても一覧の読み直しは捨てない（2回目の指摘D）。
     書き込みの応答は devGen だけで捨てる（読み直しで成功が消えないように）。
   ★同じ方・同じ日に既に反映した記録があれば、⛔ で示し「別の変更だと確かめた」印を付けた時だけ反映できる
     （申送の要約が作り直されると本文が変わり、候補の印も変わるため・2回目の指摘A）。
   ★「医師・薬局に確認してから」は「保留」として残し、一覧に出し続ける（2回目の指摘B）。 */
/* 開ける候補すべて（変更らしい候補＋畳んだ候補） */
function mcAll_(){ return mcSt?mcSt.cands.concat(mcSt.others||[]):[]; }
function mcCountFor_(id){
  if(!mcSt) return 0;
  return mcSt.cands.filter(function(c){ return c.id===String(id); }).length;
}
/* 一覧の上の帯と、開いている詳細画面の印を描き直す */
function mcPaint_(){
  var bar=$('mcBar');
  if(bar){
    var n=mcSt?mcSt.cands.length:0, note='';
    if(mcSt&&!mcSt.loading){
      if(mcSt.server==='old') note='まだ使えません。'+RM_SRV_OLD;
      else if(mcSt.server==='ng') note='判断の記録を読めませんでした（通信）。少し待って開き直してください';
      else if(mcSt.msk==='none') note='申送ビューアの接続が未設定のため、候補を作れません';
      else if(mcSt.msk==='ng') note='申送を読めませんでした（通信）';
      else if(mcSt.lag) note=mcSt.lag;
    }
    var show=!!(mcSt&&!mcSt.loading&&(n>0||note));
    bar.style.display=show?'':'none';
    bar.innerHTML=show?('<button type="button" class="mc-open" id="mcOpen"'+(n?'':' disabled')+'>💊 薬の変更候補（'+n+'件）</button>'+
      (note?'<span class="mc-note">'+esc(note)+'</span>':'')):'';
  }
  var dm=$('mcDMark');
  if(dm){
    var id=dm.getAttribute('data-id'), k=mcCountFor_(id);
    var want=k?'<span>💊 薬の変更候補があります（'+k+'件）</span> <button type="button" class="btn btn-sec mc-dbtn" data-id="'+esc(id)+'">見比べる</button>':'';
    if(dm.innerHTML!==want) dm.innerHTML=want;
  }
  if($('mMedCand')&&$('mMedCand').classList.contains('on')) mcPaintModal_();
}
/* 詳細画面の印（renderView が置く。中身は mcPaint_ が入れる。管理者でない・候補が無い時は空＝高さ0） */
function mcDetailSlot_(r){
  if(mcSt) setTimeout(function(){ var dm=$('mcDMark'); if(dm&&mcSt) mcPaint_(); },0);   /* 描画の後で印を入れる */
  return '<div class="mc-dmark" id="mcDMark" data-id="'+esc(String(r&&r.id!=null?r.id:''))+'"></div>';
}
/* 現場用へ切り替わった時に、画面に残る中身も消す（applyDeviceGuard から呼ぶ・指摘5） */
function mcPurge_(){
  mcSt=null; mcCur=null; mcBulk=null; mcGen++; mcWorkGen++;
  try{
    $('mMedCand').classList.remove('on'); $('mcListBox').innerHTML=''; $('mcWork').innerHTML='';
    $('mcBar').innerHTML=''; $('mcBar').style.display='none';
    if($('mcDMark')) $('mcDMark').innerHTML='';
  }catch(e){}
}

/* ── 確認画面 ── */
var mcFilterId='';
function mcOpen_(id){
  if(!mcSt||getDeviceRole()==='field') return;
  if($('mMedCand').classList.contains('on')&&mcCur&&mcCur.busy) return;   /* 送信・読み込み中は開き直さない（2回目の指摘L） */
  if(mcBulk&&mcBulk.busy) return;
  mcOpener=document.activeElement;
  mcFilterId=id?String(id):''; mcCur=null; mcBulk=null;
  $('mMedCand').classList.add('on'); navEnter();
  mcPaintModal_();
  try{ $('mMedCandH').focus(); }catch(e){}
}
/* ★閉じられないのは書き込みの送信中だけ（AI・読み込みの待ちでは閉じられる・指摘14）。
   手で直した直し案は、確かめてから捨てる */
async function mcClose_(fromPop){   /* fromPop: ブラウザの「戻る」（popstate）から呼ばれた時（fromPop）は、ブラウザの窓のまま聞く。画面の中の窓だと、窓が出ている間にもう一度「戻る」を押せてしまい、保存していない変更が確かめなしでページごと消える（実測・2026-11-13） */
  if(mcCur&&mcCur.writing) return false;
  if(mcBulk&&mcBulk.busy) return false;
  mcBulk=null;
  var cur0=mcCur;
  if(mcCur&&mcCur.loaded&&mcCur.edited&&!(fromPop===true?confirm('直し案の変更は保存されていません。閉じてよいですか？'):(await SUDialog.confirm('直し案の変更は保存されていません。閉じてよいですか？')))) return false;
  if(mcCur!==cur0||(mcCur&&mcCur.writing)) return false;   /* 窓の間に作業が変わった・反映が始まった時は閉じない（画面の中の窓・2026-11-13・仮置き） */
  mcCur=null; mcFilterId=''; mcWorkGen++;   /* ★一覧の読み直し（mcGen）は捨てない（2回目の指摘D） */
  $('mMedCand').classList.remove('on');
  $('mcListBox').innerHTML=''; $('mcWork').innerHTML='';   /* 閉じたら本文・定期薬を画面に残さない */
  if($('sc-list').classList.contains('on')) navLeave();
  try{ if(mcOpener&&mcOpener.focus&&document.contains(mcOpener)) mcOpener.focus(); else if($('mcOpen')) $('mcOpen').focus(); }catch(e){}
  return true;
}
function mcList_(){
  if(!mcSt) return [];
  return mcSt.cands.filter(function(c){ return !mcFilterId||c.id===mcFilterId; });
}
function mcItemHtml_(c){
  var on=mcCur&&mcCur.c.srcKey===c.srcKey;
  return '<button type="button" class="mc-item'+(on?' on':'')+'" data-src="'+esc(c.srcKey)+'" aria-pressed="'+(on?'true':'false')+'">'+
    '<span class="mc-ih">'+esc(fmtJDate(c.srcDate)||c.srcDate)+(c.time?' '+esc(c.time):'')+'　'+esc(c.room?c.room+' ':'')+esc(c.name)+'</span>'+
    (c.hold?'<span class="mc-redo">保留中（'+esc(c.hold)+'）</span>':'')+
    (c.sameDay?'<span class="mc-redo">⛔ この日の記録から反映済みあり</span>':'')+
    (c.daySkip?'<span class="mc-redo">この日のこの方の記録は、以前「反映しない」と判断済み（'+esc(c.daySkip)+'）</span>':'')+
    (c.dayHold?'<span class="mc-redo">この日のこの方の記録に、保留中の判断あり（'+esc(c.dayHold)+'）</span>':'')+
    (mcSt&&mcSt.unsure&&mcSt.unsure[c.srcKey]?'<span class="mc-redo">反映できたか確かめ中</span>':'')+
    '<span class="mc-it">'+esc(c.text)+'</span></button>';
}
function mcPaintModal_(){
  /* 描き直しで「反映しない」の理由が消えないように控える */
  if(mcCur){ var s0=$('mcNoteSel'), t0=$('mcNote'); if(s0) mcCur.noteSel=s0.value; if(t0) mcCur.noteTxt=t0.value; }
  var L=mcList_(), lh='';
  if(mcFilterId) lh+='<p class="mc-filter">この方の候補だけを出しています <button type="button" class="btn btn-gray mc-all">全員の候補を出す</button></p>';
  if(mcSt&&mcSt.loading) lh+='<p class="mc-empty">読み込んでいます…</p>';
  else if(!L.length) lh+='<p class="mc-empty">反映を待っている候補はありません。</p>';
  lh+=L.map(mcItemHtml_).join('');
  /* 変更らしくない記録も消さずに畳んで出す（その日だけの見合わせ・頓服・下剤の追加・塗布など）。開けば反映もできる */
  var LO=(mcSt&&mcSt.others||[]).filter(function(c){ return !mcFilterId||c.id===mcFilterId; });
  if(LO.length) lh+='<details class="mc-low"'+(mcCur&&mcCur.c.low?' open':'')+'><summary>定期薬の変更ではなさそうな記録 '+LO.length+'件（その日だけの見合わせ・頓服・下剤・塗布など）</summary>'+
    LO.map(mcItemHtml_).join('')+'</details>';
  if(mcSt&&mcSt.unmatched) lh+='<p class="mc-sub">名簿の在籍者1名に名前が合わない記録 '+mcSt.unmatched+'件は出していません（氏名は出しません）。</p>';
  if(mcSt&&mcSt.noName) lh+='<p class="mc-sub">名前の欄が空の薬の行 '+mcSt.noName+'件は出していません（本文の先頭に名前がある書き方などで名前を読めなかった行です。申送の原文で確かめてください）。</p>';
  if(mcSt&&mcSt.sumOnly) lh+='<p class="mc-sub">AI 要約に服薬関連があるのに、その方のその日の原文に定期薬の変更らしい行が見つからない記録 '+mcSt.sumOnly+'件は候補にしていません（要約には他の方の内容が混ざることがあるため）。申送の原文を確かめてください。</p>';
  $('mcListBox').innerHTML=lh;
  $('mcWork').innerHTML=mcBulk?mcBulkHtml_():(mcCur?mcWorkHtml_():'<p class="mc-empty">左の一覧から候補を選んでください。</p>');
  var bb=$('mcBulkBtn'); if(bb) bb.disabled=!!(mcBulk||!mcList_().length||(mcCur&&mcCur.busy));
  var ta=$('mcAfter'); if(ta&&mcCur&&ta.value!==mcCur.after) ta.value=mcCur.after;
  if(mcCur){ var s1=$('mcNoteSel'), t1=$('mcNote'); if(s1&&mcCur.noteSel) s1.value=mcCur.noteSel; if(t1&&mcCur.noteTxt) t1.value=mcCur.noteTxt; }
}
/* ── まとめて片付ける（2026-10-07 代表者の決定）。選んだ候補を「反映しない」として残す。定期薬には触らない ──
   ★1件ずつ順に送り、失敗したらそこで止める（送れた分は残る）。書き込みは再試行しない。既に反映済みの候補は飛ばす */
var mcBulk=null;   /* {sel:{srcKey:1}, why, busy, msg} */
/* まとめて選べる候補（保留中・反映できたか確かめ中は選ばせない＝医師・薬局の確認待ちを閉じない） */
function mcBulkable_(c){ return !c.hold&&!c.dayHold&&!(mcSt&&mcSt.unsure&&mcSt.unsure[c.srcKey]); }
async function mcBulkOpen_(){
  if(!mcSt||mcSt.server!=='ok'||(mcCur&&mcCur.busy)) return;
  var cur0=mcCur, st0=mcSt;
  if(mcCur&&mcCur.edited&&!(await SUDialog.confirm('直し案の変更は保存されていません。まとめて片付ける画面へ移ってよいですか？'))) return;
  if(mcCur!==cur0||mcSt!==st0||(mcCur&&mcCur.busy)) return;   /* 窓の間に作業・一覧が変わった時は移らない（画面の中の窓・2026-11-13・仮置き） */
  mcCur=null; mcWorkGen++;
  mcBulk={sel:{}, why:'', busy:false, msg:''};
  mcPaintModal_();
}
function mcBulkHtml_(){
  var L=mcList_(), n=L.filter(function(c){ return mcBulk.sel[c.srcKey]&&mcBulkable_(c); }).length, dis=mcBulk.busy?' disabled':'';
  var h='<p class="ms-lead">選んだ候補を<b>「反映しない」</b>として残します。定期薬は書き換えません。一覧から消え、朝回診でも数えなくなります。'+
    '処方の変更が本当にあった記録は選ばず、1件ずつ見比べて反映してください。</p>'+
    '<div class="mc-bulkbar"><button type="button" class="btn btn-gray" id="mcBulkAll"'+dis+'>すべて選ぶ</button>'+
    '<button type="button" class="btn btn-gray" id="mcBulkNone"'+dis+'>すべて外す</button></div><div class="mc-bulkls">';
  h+=L.map(function(c){
    var can=mcBulkable_(c);
    return '<label class="ms-ck mc-bulkit"><input type="checkbox" data-bsrc="'+esc(c.srcKey)+'"'+(can&&mcBulk.sel[c.srcKey]?' checked':'')+(can?dis:' disabled')+'>'+
      '<span><b>'+esc(fmtJDate(c.srcDate)||c.srcDate)+'　'+esc(c.room?c.room+' ':'')+esc(c.name)+'</b>'+
      (c.hold||c.dayHold?'（保留中のため、ここでは選べません）':'')+(can||c.hold||c.dayHold?'':'（確かめ中のため選べません）')+
      (c.sameDay?'<br>⛔ この日の記録から反映済みあり':'')+(c.daySkip?'<br>以前「反映しない」と判断済みの日（'+esc(c.daySkip)+'）':'')+'<br>'+esc(c.text)+'</span></label>';
  }).join('');
  h+='</div><div class="mc-dec"><label class="mc-lbl" for="mcBulkWhy">反映しない理由（まとめて同じ理由で残します）</label>'+
    '<select id="mcBulkWhy"'+dis+'><option value="">選んでください</option><option>既に反映済み</option><option>定期薬の変更ではない</option><option>その他</option></select>'+
    '<input id="mcBulkNote" type="text" maxlength="100" placeholder="補足（「その他」の時は必須）" aria-label="反映しない理由の補足" autocomplete="off"'+dis+'></div>'+
    '<div class="mc-foot"><span class="grow" id="mcMsg" role="status" aria-live="polite">'+esc(mcBulk.msg||'')+'</span>'+
    '<button class="btn btn-gray" type="button" id="mcBulkBack"'+dis+'>戻る</button>'+
    '<button class="btn btn-ok" type="button" id="mcBulkRun"'+(n&&!mcBulk.busy?'':' disabled')+'>選んだ '+n+'件を「反映しない」にする</button></div>';
  return h;
}
async function mcBulkRun_(){
  if(!mcBulk||mcBulk.busy||!mcSt) return;
  var why=$('mcBulkWhy')?$('mcBulkWhy').value:'', more=$('mcBulkNote')?String($('mcBulkNote').value||'').trim():'';
  var L=mcList_().filter(function(c){ return mcBulk.sel[c.srcKey]&&mcBulkable_(c); });
  if(!L.length) return;
  var setMsg=function(m){ mcBulk.msg=m; var e0=$('mcMsg'); if(e0) e0.textContent=m; };
  if(!why){ setMsg('反映しない理由を選んでください'); try{ $('mcBulkWhy').focus(); }catch(e){} return; }
  if(why==='その他'&&!more){ setMsg('「その他」の時は補足を書いてください'); try{ $('mcBulkNote').focus(); }catch(e){} return; }
  if(more) why=(why+'：'+more).slice(0,200);
  var dg0=devGen, b0=mcBulk, st0=mcSt;
  if(!(await SUDialog.confirm(L.length+'件を「反映しない」として残します（理由: '+why+'）。定期薬は書き換えません。よろしいですか？'))) return;
  if(dg0!==devGen||mcBulk!==b0||b0.busy||mcSt!==st0) return;   /* 窓の間に端末の用途・作業が変わった時は送らない（二重に残さない）（画面の中の窓・2026-11-13・仮置き） */
  var dg=devGen, b=mcBulk, i=0, ok=0, skip=0;
  b.busy=true; b.why=why; mcPaintModal_();
  function step(){
    if(dg!==devGen||mcBulk!==b) return;
    if(i>=L.length){ b.busy=false; mcBulk=null; toast('「反映しない」を '+ok+'件 残しました'+(skip?'（ほかで判断済みの '+skip+'件は飛ばしました）':'')); mcLoad_();
      try{ $('mMedCandH').focus(); }catch(e){} return; }
    var c=L[i++]; b.msg='残しています… '+i+' / '+L.length; var m0=$('mcMsg'); if(m0) m0.textContent=b.msg;
    apiPostRaw(mcBody_({c:c},'decide',{status:'見送り', note:why}),30000).then(function(r){
      if(dg!==devGen) return;
      if(r&&r.ok===true){ ok++; return step(); }
      if(r&&r.already){ skip++; return step(); }
      throw new Error(String((r&&r.error)||'不明な応答'));
    }).catch(function(e){
      if(dg!==devGen||mcBulk!==b) return;
      var m=String(e&&e.message||e);
      /* ★確実に書いていない失敗と、届いたか分からない失敗を分けて知らせる（1件ずつの「反映しない」と同じ） */
      b.busy=false; b.msg='途中で止めました（'+ok+'件は残しました）。'+
        (mcNoWrite_(m)?'最後の1件は何も書いていません（'+rmErrWords_(m,'変更候補のまとめ')+'）':'最後の1件は残せたか確かめられませんでした（'+rmErrWords_(m,'変更候補のまとめ')+'）。一覧を取り直して確かめてください');
      mcLoad_(); mcPaintModal_();
    });
  }
  step();
}
async function mcPick_(key){
  if(mcCur&&mcCur.busy) return;
  if(mcBulk&&mcBulk.busy) return;
  var st0=mcSt, cur0=mcCur;   /* 窓の答えを待つ間に一覧・作業が変わったら開かない（画面の中の窓・2026-11-13・仮置き） */
  /* 「反映できたか確かめ中」の候補は、人が確かめたと答えた時だけ開く（2026-10-07 審査の指摘）。
     黙って止めると画面の中に出口が無かった。反映済みだった場合は、サーバーの二重反映止め（already）が止める。
     ★まとめて片付けるの取りやめの確認より前に聞く（取りやめた後に止めると、動かない画面が残る） */
  if(mcSt&&mcSt.unsure&&mcSt.unsure[key]){
    if(!(await SUDialog.confirm('この候補は前回「反映できたか分からない」で止まっています。\n\n'+
                'この方の定期薬と変更履歴を確かめて、まだ反映されていないと分かった時だけ「OK」を押してください。\n'+
                '（反映されていた時は「キャンセル」を押し、ページを読み込み直してください）'))) return;
    if(mcSt!==st0||mcCur!==cur0||(mcBulk&&mcBulk.busy)) return;
    delete mcSt.unsure[key];
    mcPaint_();
  }
  if(mcBulk&&Object.keys(mcBulk.sel).length&&!(await SUDialog.confirm('まとめて片付けるの選択を取りやめて、この候補を開きますか？'))) return;
  if(mcSt!==st0||mcCur!==cur0||(mcBulk&&mcBulk.busy)) return;
  mcBulk=null;
  if(mcCur&&mcCur.edited&&!(await SUDialog.confirm('直し案の変更は保存されていません。開き直してよいですか？'))) return;
  if(mcSt!==st0||mcCur!==cur0||(mcCur&&mcCur.busy)) return;
  var c=null; mcAll_().forEach(function(x){ if(x.srcKey===key&&(!mcFilterId||x.id===mcFilterId)) c=x; });
  if(!c) return;
  mcCur={c:c, before:null, after:'', ai:null, busy:true, writing:false, msg:'今の定期薬を読み込んでいます…', loaded:false, edited:false};
  mcPaintModal_();
  mcFetchRec_(mcCur,'');
}
/* その方の記録（今の定期薬・変更履歴）を読み直して作業を作り直す。候補を選んだ時と、競合の後（2回目の指摘F） */
function mcFetchRec_(cur,msgAfter){
  var gen=mcWorkGen, dg=devGen, c=cur.c;
  cur.busy=true; cur.loaded=false;
  apiGetRetry({action:'getResident',id:c.id},25000).then(function(d){
    if(gen!==mcWorkGen||dg!==devGen||mcCur!==cur) return;
    var rec=(d&&d.record)||d;
    if(!rec||String(rec.id)!==c.id||mcNorm_(rec.name)!==mcNorm_(c.name)) throw new Error('この方の記録を読めませんでした');
    cur.rec=rec; cur.before=String(rec.medsRegular==null?'':rec.medsRegular).replace(/\r\n?/g,'\n');
    cur.after=cur.before; cur.ai=null; cur.edited=false; cur.ack=false; cur.loaded=true; cur.msg=msgAfter||'';
  }).catch(function(e){
    if(gen!==mcWorkGen||dg!==devGen||mcCur!==cur) return;
    cur.msg='読み込めませんでした: '+rmErrWords_(e,'定期薬の読み込み');
  }).then(function(){ if(mcCur===cur){ cur.busy=false; mcPaintModal_(); } });
}
/* 差分（追加・中止・変更）。サーバーの変更履歴（_mhDiff）と同じ数え方 */
function mcLines_(t){ return String(t==null?'':t).split(/\r\n|\r|\n/).map(function(s){return s.trim()}).filter(function(s){return s!==''}); }
function mcCmp_(s){ return String(s).replace(/\s+/g,' '); }
function mcName_(s){
  var n=String(s).split(/[\s：:]/)[0].replace(/「[^」]*」/g,'').replace(/^【[^】]*】/,'');
  if(/朝|昼|夕|食|就寝|眠前|寝る前|起床|頓/.test(n)||!/錠|カプセル|散|顆粒|細粒|末|液|シロップ|ゼリー|DS/.test(n)) return '';
  n=n.replace(/[0-9０-９]+(?:[.．][0-9０-９]+)?(?:mg|ｍｇ|μg|µg|mL|ml|ｍＬ|g|ｇ|%|％)/gi,'');
  return n.length>=3?n:'';
}
/* 薬の名前の目安（二重・記録との突き合わせ用）。剤形の語の手前までをそろえて返す。取れなければ '' */
function mcStem_(s){
  var t=mcNfkc_(s).replace(/^【[^】]*】/,'').trim().split(/\s/)[0];
  var m=t.match(/^(.+?)(?:OD)?(?:錠|カプセル|散|顆粒|細粒|末|液|シロップ|ゼリー|DS|テープ|貼付)/);
  var n=(m?m[1]:t).replace(/[0-9.]+(?:mg|μg|µg|mL|ml|g|%)?$/i,'');
  return n.length>=2?n:'';
}
function mcDiff_(before,after){
  var b=mcLines_(before), a=mcLines_(after), left={}, del=[], add=[], i;
  for(i=0;i<a.length;i++){ var ka=mcCmp_(a[i]); left[ka]=(left[ka]||0)+1; }
  for(i=0;i<b.length;i++){ var kb=mcCmp_(b[i]); if(left[kb]) left[kb]--; else del.push(b[i]); }
  var right={};
  for(i=0;i<b.length;i++){ var kc=mcCmp_(b[i]); right[kc]=(right[kc]||0)+1; }
  for(i=0;i<a.length;i++){ var kd=mcCmp_(a[i]); if(right[kd]) right[kd]--; else add.push(a[i]); }
  if(!del.length&&!add.length) return null;
  var cnt=function(arr){ var m={}; arr.forEach(function(s){ var k=mcName_(s); if(k) m[k]=(m[k]||0)+1; }); return m; };
  var cd=cnt(del), ca=cnt(add), used={}, chg=[], del2=[];
  del.forEach(function(s){
    var k=mcName_(s);
    if(k&&cd[k]===1&&ca[k]===1){
      for(var j=0;j<add.length;j++){ if(!used[j]&&mcName_(add[j])===k){ used[j]=true; chg.push({from:s,to:add[j]}); return; } }
    }
    del2.push(s);
  });
  return {add:add.filter(function(s,j){return !used[j]}), del:del2, chg:chg};
}
/* 反映できない理由（あれば文字列）と、知らせるだけの注意。差分の欄と「反映する」の押せる・押せないを1か所で決める */
function mcCheck_(){
  var cur=mcCur, d=mcDiff_(cur.before,cur.after), stop='', warn=[];
  if(!d) return {d:null, stop:'直し案は今の定期薬と同じです（反映する変更はありません）', warn:warn};
  if(!mcLines_(cur.after).length) stop='直し案が空です。全部の薬を止める時は編集画面で直してください';
  else if(cur.after.length>5000) stop='直し案が長すぎます（5000字まで）';
  else if(/[（(]不明[）)]/.test(cur.after)) stop='直し案に「（不明）」が残っています。用量・用法を確かめて書き直してください（指摘12）';
  else if(!(mcRaw_(cur.c).length)) stop='この候補は申送の原文が見つからないため、反映できません（反映しないは選べます）';
  else if(mcSameDay_(cur)&&!cur.ack) stop='この日のこの方の記録から、既に反映しています。同じ変更でないかを変更履歴と見比べ、別の変更なら下の「確かめました」に印を付けてください';
  /* 同じ行が2つになる（二重反映・AI の重ね書き）は止める。規格違いの同じ薬（例 1mg と 0.5mg の併用）はあり得るので
     知らせるだけにする（指摘1） */
  var seenL={}, dupL=0, stems={}, addSt={}, dupS=0;
  mcLines_(cur.after).forEach(function(l){ var k=mcCmp_(l); if(seenL[k]) dupL++; seenL[k]=1; });
  (d.add.concat(d.chg.map(function(x){return x.to}))).forEach(function(l){ var k=mcStem_(l); if(k) addSt[k]=1; });
  mcLines_(cur.after).forEach(function(l){ var k=mcStem_(l); if(!k) return; if(stems[k]&&addSt[k]) dupS++; stems[k]=1; });
  if(!stop&&dupL) stop='同じ行が2つあります（'+dupL+'行）。既に反映済みでないか、変更履歴と見比べてください';
  if(dupS) warn.push('足す・変える薬と同じ名前の薬が、ほかの行にもあります。二重になっていないか確かめてください');
  /* AI の説明に無い変更（追加・変更・中止のすべて）と、記録の本文に名前が出てこない薬の変更（指摘4） */
  var told={}, src=mcNfkc_(cur.c.text+'\n'+mcRawMed_(cur.c).map(function(e){return e.body}).join('\n'));
  if(cur.ai&&cur.ai.ok) cur.ai.changes.forEach(function(x){ told[mcCmp_(x.from)]=1; told[mcCmp_(x.to)]=1; });
  var nAi=0, nSrc=0;
  d.add.forEach(function(x){ if(cur.ai&&cur.ai.ok&&!told[mcCmp_(x)]) nAi++; var k=mcStem_(x); if(k&&src.indexOf(k)<0) nSrc++; });
  d.del.forEach(function(x){ if(cur.ai&&cur.ai.ok&&!told[mcCmp_(x)]) nAi++; var k=mcStem_(x); if(k&&src.indexOf(k)<0) nSrc++; });
  d.chg.forEach(function(x){ if(cur.ai&&cur.ai.ok&&!(told[mcCmp_(x.from)]&&told[mcCmp_(x.to)])) nAi++; var k=mcStem_(x.to); if(k&&src.indexOf(k)<0) nSrc++; });
  if(nAi) warn.push('AI の説明に無い変更が '+nAi+'か所あります。取りこぼし・書き換えでないか確かめてください');
  if(nSrc) warn.push('記録の本文に名前が出てこない薬の変更が '+nSrc+'か所あります');
  if(cur.c.many>1) warn.push('この方のこの日の薬の行が '+cur.c.many+'件あります。1件ずつ反映すると重なることがあります');
  if(d.del.length) warn.push('「中止」が '+d.del.length+'行あります。記録どおりの中止か確かめてください（取りこぼすと飲んでいる薬がマスタから消えます）');
  return {d:d, stop:stop, warn:warn};
}
function mcRaw_(c){ return (mcSt&&mcSt.raw&&mcSt.raw[c.rawKey])||[]; }
/* 原文のうち薬に関わる行だけ（AI に送る・薬名の突き合わせに使う。要配慮情報を必要以上に送らない・2回目の指摘E） */
function mcRawMed_(c){ return mcRaw_(c).filter(function(e){ return mcIsMedRow_(e.body,!!c.hinted); }); }   /* 候補と同じ規則（2026-10-10） */
/* 同じ方・同じ日に既に反映した記録があるか（判断の記録・変更履歴の経路のどちらか） */
function mcSameDay_(cur){
  if(cur.c.sameDay) return cur.c.sameDay;
  var md=cur.c.srcDate.slice(5).replace('-','/'), hit='';
  (cur.rec&&Array.isArray(cur.rec.medsHistory)?cur.rec.medsHistory:[]).forEach(function(e){
    if(!hit&&e&&typeof e==='object'&&String(e.via||'').indexOf('変更候補（申送 '+md+'）')>=0) hit=String(e.at||'反映済み');
  });
  return hit;
}
function mcWorkHtml_(){
  var c=mcCur.c, h='', raw=mcRaw_(c);
  var sums=Array.isArray(c.sums)?c.sums:[];
  h+='<div class="mc-src"><div class="mc-lbl">この候補の原文（'+esc(fmtJDate(c.srcDate)||c.srcDate)+'・'+esc(c.name)+' 様の行）</div>'+
     '<div class="mc-txt"><b>'+(c.shift?esc(c.shift)+' ':'')+(c.time?esc(c.time)+' ':'')+'</b>'+esc(c.text)+'</div>'+
     '<div class="mc-lbl" style="margin-top:6px">同じ日のこの方の原文（全部）</div>'+
     (raw.length?raw.map(function(e){ return '<div class="mc-txt">'+(e.shift?'<b>'+esc(e.shift)+'</b> ':'')+(e.time?esc(e.time)+' ':'')+esc(e.body)+'</div>'; }).join('')
       :'<p class="mc-warn">⚠ 同じ日のこの方の原文が見つかりません（反映はできません）</p>')+
     '<div class="mc-lbl" style="margin-top:6px">AI 要約（参考・他の方の内容が混ざることがあります）</div>'+
     (sums.length?sums.map(function(t){ return '<div class="mc-txt mc-sum">'+esc(t)+'</div>'; }).join('')
       :'<div class="mc-txt mc-sum">（この日のこの方の服薬関連の要約はありません）</div>')+'</div>';
  if(!mcCur.loaded) return h+(mcCur.msg?'<p class="mc-msg" role="status">'+esc(mcCur.msg)+'</p>':'');
  /* この記録の日付より後の変更履歴（先に手で直してあった・既に反映済みに気づけるように・指摘1） */
  var mh=(mcCur.rec&&Array.isArray(mcCur.rec.medsHistory)?mcCur.rec.medsHistory:[]).filter(function(e){
    return e&&typeof e==='object'&&String(e.at||'').slice(0,10)>=c.srcDate; });
  if(mh.length) h+='<div class="mc-warn">⚠ この記録の日付より後に、定期薬の変更が'+mh.length+'件あります: '+
    mh.slice(0,5).map(function(e){ return esc(mhAt_(e.at))+(e.via?'（'+esc(String(e.via))+'）':''); }).join('／')+'</div>';
  h+='<div class="mc-cols"><div class="mc-col"><div class="mc-lbl">今の定期薬（'+esc(c.name)+'）</div>'+
     '<pre class="mc-pre">'+esc(mcCur.before||'（記載なし）')+'</pre></div>'+
     '<div class="mc-col"><label class="mc-lbl" for="mcAfter">直し案（全文・この欄を直せます）</label>'+
     '<textarea id="mcAfter" class="mc-ta" spellcheck="false"'+(mcCur.busy?' disabled':'')+'></textarea></div></div>';
  var sd=mcSameDay_(mcCur);
  if(sd) h+='<p class="mc-warn">⛔ この日のこの方の記録から、既に反映しています（'+esc(mhAt_(sd))+'）。</p>'+
    '<label class="ms-ck mc-ack"><input type="checkbox" id="mcAck"'+(mcCur.ack?' checked':'')+(mcCur.busy?' disabled':'')+'>同じ変更ではないことを、変更履歴と見比べて確かめました</label>';
  h+='<div class="mc-diff" id="mcDiff">'+mcDiffHtml_()+'</div>';
  h+='<div class="mc-dec"><label class="mc-lbl" for="mcNoteSel">反映しない時の理由</label>'+
     '<select id="mcNoteSel"><option value="">選んでください</option><option>既に反映済み</option><option>頓服・外用・臨時の薬</option>'+
     '<option>定期薬の変更ではない</option><option value="保留">医師・薬局に確認してから（保留・一覧に残す）</option><option>その他</option></select>'+
     '<input id="mcNote" type="text" maxlength="100" placeholder="補足（任意）" aria-label="反映しない理由の補足（任意）" autocomplete="off"></div>';
  var can=mcCanApply_();
  h+='<div class="mc-foot"><span class="grow" id="mcMsg" role="status" aria-live="polite">'+esc(mcCur.msg||'')+'</span>'+
     '<button class="btn btn-gray" type="button" id="mcSkip"'+(mcCur.busy?' disabled':'')+'>反映しない</button>'+
     '<button class="btn btn-ok" type="button" id="mcApply"'+(can?'':' disabled')+'>✅ 反映する</button></div>';
  return h;
}
function mcCanApply_(){
  var k=mcCheck_();
  return !!(k.d&&!k.stop&&!mcCur.busy&&mcSt&&mcSt.server==='ok'&&!mcSt.loading&&
    mcAll_().some(function(x){ return x.srcKey===mcCur.c.srcKey; })&&!(mcSt.unsure&&mcSt.unsure[mcCur.c.srcKey]));
}
function mcDiffHtml_(){
  var k=mcCheck_(), d=k.d, h='';
  if(d){
    var li=[];
    d.add.forEach(function(x){ li.push('<li><span class="mh-tag add">追加</span><span>'+esc(x)+'</span></li>'); });
    d.chg.forEach(function(x){ li.push('<li><span class="mh-tag chg">変更</span><span><span class="mh-from">'+esc(x.from)+'</span> → '+esc(x.to)+'</span></li>'); });
    d.del.forEach(function(x){ li.push('<li><span class="mh-tag del">中止</span><span>'+esc(x)+'</span></li>'); });
    h+='<div class="mc-lbl">反映すると、次のように変わります（変更履歴にもこのとおり残ります）</div><ul class="mh-ls">'+li.join('')+'</ul>';
  }
  if(k.stop) h+='<p class="'+(d?'mc-warn':'mc-sub')+'">'+(d?'⛔ ':'')+esc(k.stop)+'</p>';
  k.warn.forEach(function(w){ h+='<p class="mc-warn">⚠ '+esc(w)+'</p>'; });
  return h;
}

/* ── AI の直し案は止めた（代表者の決定 2026-10-27）──
   今の定期薬（処方）を外部の AI へ送らないため、直し案を AI に頼む処理（旧 mcAiRun_・mcAiAsk_）と伏せ字（旧 mcMask_）を外した。
   直し案は人が手で書く。薬効の下書き（mdAiAsk・薬剤名だけを送る）はこの決定の外で、残している。 */

/* ── 反映する／反映しない ── */
function mcBody_(cur,op,extra){
  var c=cur.c, b={action:'medCand', op:op, id:c.id, name:c.name, srcKey:c.srcKey, srcKind:MC_KIND, srcDate:c.srcDate,
    srcText:c.text, by:(mcSt&&mcSt.by)||''};
  if(op==='apply'&&cur.ack) b.ackSameDay=true;
  for(var k in extra) if(Object.prototype.hasOwnProperty.call(extra,k)) b[k]=extra[k];
  return b;
}
function mcDone_(cur){
  if(mcSt) mcSt.cands=mcSt.cands.filter(function(x){ return x.srcKey!==cur.c.srcKey; });
  if(mcCur===cur) mcCur=null;
  mcPaint_();
}
/* 結果が分からない・既に反映済み・競合の時は、判断の一覧を取り直す（二重反映を避ける・指摘1） */
function mcRecheck_(cur,msg,unsure){
  if(mcCur===cur){ cur.msg=msg; }
  if(unsure&&mcSt){ mcSt.unsure=mcSt.unsure||{}; mcSt.unsure[cur.c.srcKey]=1; }
  mcLoad_();
}
/* 読み直しの後も「反映できたか確かめ中」の印を残す（2026-10-07・審査の指摘）。
   以前は読み直しのたびに印を全部消していたため、結果が分からなかった候補が数秒で「未判断」に見え、
   開く・反映するの止め（mcPick_・mcCanApply_）も外れていた。
   サーバーの判断の記録で「反映」か「見送り」と確定した候補の印だけを外す（保留・記録なしは残す）。
   印はこの画面を開いている間だけのもの（端末には保存しない） */
function mcKeepUnsure_(prev,dec){
  var out={}, k;
  if(!prev||typeof prev!=='object') return out;
  for(k in prev){
    if(!Object.prototype.hasOwnProperty.call(prev,k)||!prev[k]) continue;
    var d=dec&&Object.prototype.hasOwnProperty.call(dec,k)?dec[k]:null;
    if(d&&(d.status==='反映'||d.status==='見送り')) continue;
    out[k]=1;
  }
  return out;
}
/* 確実に書いていない失敗（合言葉・権限・貼り替え前）かどうか（2回目の指摘J） */
function mcNoWrite_(m){ return /不明なaction|認証エラー|保存できません|参照専用|NO_URL/.test(String(m||'')); }
async function mcApply_(){
  if(!mcCur||mcCur.busy||!mcCur.loaded||!mcCanApply_()) return;
  var cur=mcCur, d=mcDiff_(cur.before,cur.after);
  /* ★この端末で編集画面・一括編集が開いていたら止める（保存すると反映が巻き戻るため・指摘8） */
  if(($('sc-edit')&&$('sc-edit').classList.contains('on'))||($('mBulk')&&$('mBulk').classList.contains('on'))){
    cur.msg='編集画面・一括編集を閉じてから反映してください'; mcPaintModal_(); return; }
  var k=mcCheck_();
  var lines=['追加 '+d.add.length+'行・変更 '+d.chg.length+'行・中止 '+d.del.length+'行'];
  k.warn.forEach(function(w){ lines.push('⚠ '+w); });
  var dg0=devGen;
  if(!(await SUDialog.confirm(cur.c.name+' 様の「薬剤情報（定期）」を直し案のとおりに書き換えます。\n'+lines.join('\n')+'\n\n'+
    'ほかの端末でこの方の編集画面・一括編集を開いている場合は、先に閉じてください。\nよろしいですか？'))) return;
  if(d.del.length&&!(await SUDialog.confirm('「中止」が '+d.del.length+'行あります。記録どおりの中止で、飲んでいる薬を消していないことを確かめましたか？'))) return;
  if(dg0!==devGen||mcCur!==cur||cur.busy||!cur.loaded) return;   /* 窓の間に端末の用途・作業が変わった時は書かない（二重の反映にしない）（画面の中の窓・2026-11-13・仮置き） */
  var dg=devGen, sent=cur.after, before=cur.before;    /* ★送る値を固定する（送信中に欄が変わっても控えを間違えない・指摘9） */
  cur.busy=true; cur.writing=true; cur.msg='反映しています…'; mcPaintModal_();
  apiPostRaw(mcBody_(cur,'apply',{before:before, after:sent, note:''}),40000).then(function(r){
    if(dg!==devGen) return;
    if(r&&r.ok===true){
      if(fullMap&&fullMap[cur.c.id]) fullMap[cur.c.id].medsRegular=sent;
      toast('✅ 定期薬を書き換えました（変更履歴にも残りました）');
      cur.edited=false; mcDone_(cur);
      if(curResident&&String(curResident.id)===cur.c.id&&$('sc-view')&&$('sc-view').classList.contains('on')) openResident(cur.c.id);
      refreshRoster();
      return;
    }
    if(r&&r.already){ cur.edited=false; mcDone_(cur); toast(r.already==='見送り'?'この候補は「反映しない」と判断済みです':'この候補は既に反映されています'); mcLoad_(); return; }
    if(r&&r.sameDay){ cur.c.sameDay=String(r.sameDay); cur.msg='同じ日のこの方の記録から既に反映しています（何も書いていません）。変更履歴と見比べてください'; return; }
    if(r&&r.conflict){
      /* 競合の後は記録ごと読み直す（変更履歴の ⚠ も新しくする・2回目の指摘F） */
      mcFetchRec_(cur,'見比べている間に定期薬が変わりました（何も書いていません）。今の定期薬と変更履歴を読み直したので、もう一度見比べてください');
      mcLoad_();
      return;
    }
    if(r&&r.unknown){ cur.loaded=false; mcRecheck_(cur,'反映できたか確かめられませんでした。閉じて、この方の定期薬と変更履歴を確かめてください（もう一度押さないでください）',true); return; }
    cur.msg='反映できませんでした: '+String((r&&r.error)||'不明な応答');
  }).catch(function(e){
    if(dg!==devGen) return;
    var m=String(e&&e.message||e);
    /* ★書き込みは再試行しない（同じ反映が2回通らないように）。届いたか分からない時は読み直しを促す */
    if(mcNoWrite_(m)){ cur.msg=(/不明なaction/.test(m)?('まだ反映できません。'+RM_SRV_OLD):'反映できませんでした（'+rmErrWords_(m,'定期薬の反映')+'）')+'（何も書いていません）'; return; }
    cur.loaded=false;
    mcRecheck_(cur,'反映できたか確かめられませんでした（'+rmErrWords_(m,'定期薬の反映')+'）。閉じて、この方の定期薬と変更履歴を確かめてください（もう一度押さないでください）',true);
  }).then(function(){ cur.busy=false; cur.writing=false; if(mcCur===cur) mcPaintModal_(); });
}
function mcSkip_(){
  if(!mcCur||mcCur.busy) return;
  var cur=mcCur, sel=$('mcNoteSel'), inp=$('mcNote');
  var why=sel?sel.value:'', more=inp?String(inp.value||'').trim():'';
  if(!(mcSt&&mcSt.server==='ok')){ cur.msg='判断の記録を読めていないため、残せません'; mcPaintModal_(); return; }
  if(!why){ cur.msg='反映しない理由を選んでください'; mcPaintModal_(); try{ $('mcNoteSel').focus(); }catch(e){} return; }
  var dg=devGen;
  cur.busy=true; cur.writing=true; cur.msg='残しています…'; mcPaintModal_();
  var hold=(why==='保留');
  apiPostRaw(mcBody_(cur,'decide',{status:hold?'保留':'見送り', note:((hold?'医師・薬局に確認してから':why)+(more?'：'+more:'')).slice(0,200)}),30000).then(function(r){
    if(dg!==devGen) return;
    if(r&&r.ok===true){
      cur.edited=false;
      if(hold){ toast('保留にしました（一覧に残ります）'); if(mcCur===cur) mcCur=null; mcLoad_(); return; }
      toast('「反映しない」を残しました'); mcDone_(cur); return;
    }
    if(r&&r.already){ cur.edited=false; mcDone_(cur); toast('この候補は既に反映されています'); return; }
    cur.msg='残せませんでした: '+String((r&&r.error)||'不明な応答');
  }).catch(function(e){
    if(dg!==devGen) return;
    var m=String(e&&e.message||e);
    cur.msg=mcNoWrite_(m)?((/不明なaction/.test(m)?('まだ残せません。'+RM_SRV_OLD):'残せませんでした（'+rmErrWords_(m,'変更候補の判断')+'）')+'（何も書いていません）'):'残せたか確かめられませんでした（'+rmErrWords_(m,'変更候補の判断')+'）';
  }).then(function(){ cur.busy=false; cur.writing=false; if(mcCur===cur) mcPaintModal_(); });
}
function mcWire_(){
  var bar=$('mcBar'), m=$('mMedCand');
  if(bar) bar.addEventListener('click',function(e){ if(e.target&&e.target.id==='mcOpen') mcOpen_(''); });
  if($('viewBox')) $('viewBox').addEventListener('click',function(e){
    var b=e.target&&e.target.closest?e.target.closest('.mc-dbtn'):null;
    if(b) mcOpen_(b.getAttribute('data-id'));
  });
  if(!m) return;
  m.addEventListener('keydown',function(e){
    if(e.key==='Escape'){ mcClose_(); return; }
    /* 確認画面の外（裏の一覧・帯）へ Tab で出ない（2回目の指摘L） */
    if(e.key==='Tab'){
      var f=Array.prototype.filter.call(m.querySelectorAll('button,select,input,textarea,[tabindex]'),function(x){ return !x.disabled&&x.offsetParent!==null&&x.tabIndex>=0; });
      if(!f.length) return;
      if(e.shiftKey&&document.activeElement===f[0]){ e.preventDefault(); f[f.length-1].focus(); }
      else if(!e.shiftKey&&document.activeElement===f[f.length-1]){ e.preventDefault(); f[0].focus(); }
    }
  });
  m.addEventListener('change',function(e){
    var bs=e.target&&e.target.getAttribute&&e.target.getAttribute('data-bsrc');
    if(bs&&mcBulk&&!mcBulk.busy){
      if(e.target.checked) mcBulk.sel[bs]=1; else delete mcBulk.sel[bs];
      var n=mcList_().filter(function(c){ return mcBulk.sel[c.srcKey]; }).length, rb=$('mcBulkRun');
      if(rb){ rb.disabled=!n; rb.textContent='選んだ '+n+'件を「反映しない」にする'; }
      return;
    }
    if(e.target&&e.target.id==='mcAck'&&mcCur&&!mcCur.busy){
      mcCur.ack=!!e.target.checked;
      var dv=$('mcDiff'); if(dv) dv.innerHTML=mcDiffHtml_();
      var ab=$('mcApply'); if(ab) ab.disabled=!mcCanApply_();
    }
  });
  m.addEventListener('click',async function(e){
    var t=e.target; if(!t||!t.closest) return;
    var it=t.closest('.mc-item'); if(it){ mcPick_(it.getAttribute('data-src')); return; }
    if(t.closest('.mc-all')){ mcFilterId=''; mcPaintModal_(); return; }
    if(t.id==='mcApply') mcApply_();
    else if(t.id==='mcSkip') mcSkip_();
    else if(t.id==='mcClose') mcClose_();
    else if(t.id==='mcReload'&&!(mcCur&&mcCur.writing)&&!(mcBulk&&mcBulk.busy)){ var rc0=mcCur; if(mcCur&&mcCur.edited&&!(await SUDialog.confirm('直し案の変更は保存されていません。取り直してよいですか？'))) return; if(mcCur!==rc0||(mcCur&&mcCur.writing)||(mcBulk&&mcBulk.busy)) return; mcCur=null; mcBulk=null; mcLoad_(); }
    else if(t.id==='mcBulkBtn') mcBulkOpen_();
    else if(mcBulk&&!mcBulk.busy&&(t.id==='mcBulkAll'||t.id==='mcBulkNone')){
      mcBulk.sel={}; if(t.id==='mcBulkAll') mcList_().forEach(function(c){ if(mcBulkable_(c)) mcBulk.sel[c.srcKey]=1; });
      var w=$('mcBulkWhy'); if(w) mcBulk.why=w.value;
      mcPaintModal_(); var w2=$('mcBulkWhy'); if(w2&&mcBulk.why) w2.value=mcBulk.why;
    }
    else if(t.id==='mcBulkBack'&&mcBulk&&!mcBulk.busy){ mcBulk=null; mcPaintModal_(); }
    else if(t.id==='mcBulkRun') mcBulkRun_();
  });
  m.addEventListener('input',function(e){
    if(!mcCur||mcCur.busy) return;
    if(e.target&&e.target.id==='mcAfter'){
      mcCur.after=String(e.target.value).replace(/\r\n?/g,'\n'); mcCur.edited=(mcCur.after!==mcCur.before);
      var dv=$('mcDiff'); if(dv) dv.innerHTML=mcDiffHtml_();
      var ab=$('mcApply'); if(ab) ab.disabled=!mcCanApply_();
    }
  });
}

