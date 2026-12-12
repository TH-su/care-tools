/* ═══════════ 薬情の取り込み（2026-10-22 代表者の決定）═══════════
   事務所の Mac の道具「薬情よみとり」（yakujo-reader/）が作った結果のファイルを開き、
     1. 誰の書類かを振り分け（名簿の1人にだけ一字一致した時だけ決める・あいまいな一致では決めない）
     2. 1人ずつ、原本の画像・今の定期薬・読んだ行を並べた確認表で人が確かめ
     3. 「薬の変更候補」と同じ反映（入居者マスタGAS の medCand 'apply'・srcKind '薬情'）で書く
   ★管理者だけ・事務所PCだけ・画面だけ（印刷しない）。判定・組み立ては yakujo-calc.js（純関数・check/unit で試験）
   ★結果のファイル・画像・読んだ文字・振り分けはメモリにだけ置く。localStorage・console・不具合報告に出さない。閉じたら捨てる
   ★書くのは「反映」だけ。「反映しない」「保留」は残さない（GAS も断る）。判断の印は S|利用者No|調剤日|指紋
   ★薬の変更候補の判定部（MC-JUDGE）には触らない。世代は2本: 窓の作業（yjGen）と端末の用途（devGen） */
var yjSt=null, yjGen=0, yjBy='', yjOpener=null, yjYakkaP=null;
function yjCalcOk_(){ return typeof YakujoCalc!=='undefined'&&typeof YakujoCalc.judge==='function'; }
/* 入口のボタンは、管理者（Google＋2段階認証）が事務所PCでログインしている時だけ出す */
function yjGate_(){
  var b=$('yjOpen'); if(!b) return;
  b.hidden=true; yjBy=''; yjpPaint_();
  try{ var rb0=$('yrOpen'); if(rb0) rb0.hidden=true; }catch(e){}
  if(getDeviceRole()==='field'||!CFG.url||!mcHasLogin_()||!yjCalcOk_()||typeof Promise==='undefined'){ yjpPurge_(); return; }
  var dg=devGen;
  msAuthLoad_().then(function(){ return window.SUAuth.check(); }).then(function(st){
    if(dg!==devGen||getDeviceRole()==='field') return;
    if(!(st&&st.status===window.SUAuth.STATUS.OK&&st.role==='admin')){ yjpPurge_(); return; }
    yjBy=String(st.email||''); b.hidden=false;
    yjpRefresh_();   /* 写真を入れる帯（2026-10-23） */
    var rb=$('yrOpen'); if(rb) rb.hidden=false;
    yrCountLoad_();   /* メニューの札の数だけ（記録の中身は読まない・一覧は開いた時だけ読む・2026-11-11） */
  }).catch(function(){ /* 聞けない時は出さない */ });
}
/* 薬価基準の品目（定期薬の入力パネルと同じファイル）。読めなくても取り込みは止めない（名前の確かめが弱くなるだけ） */
function yjYakka_(){
  if(window.MedsYakka&&Array.isArray(window.MedsYakka.items)&&window.MedsYakkaYJ) return Promise.resolve(window.MedsYakka.items);
  if(yjYakkaP) return yjYakkaP;
  /* 薬価基準の品目と、同じ成分・剤形・規格のまとまり（meds-yakka-yj.js・2026-11-05）を一緒に読む。どちらかが読めなくても取り込みは止めない */
  var load=function(src, ready){
    return new Promise(function(ok){
      if(ready()) { ok(); return; }
      var s=document.createElement('script'); s.src=src; s.async=true;
      s.onload=function(){ ok(); };
      s.onerror=function(){ if(s.parentNode) s.parentNode.removeChild(s); ok(); };
      document.head.appendChild(s);
    });
  };
  yjYakkaP=Promise.all([
    load(MPK_YAKKA_SRC, function(){ return window.MedsYakka&&Array.isArray(window.MedsYakka.items); }),
    load(YJ_YAKKA_YJ_SRC, function(){ return !!window.MedsYakkaYJ; })
  ]).then(function(){
    var items=window.MedsYakka&&Array.isArray(window.MedsYakka.items)?window.MedsYakka.items:[];
    if(!items.length||!window.MedsYakkaYJ) yjYakkaP=null;   /* 読めなかった方は次に開いた時に読み直す */
    return items;
  });
  return yjYakkaP;
}
var YJ_YAKKA_YJ_SRC='meds-yakka-yj.js?v=2026-11-01';
function yjActive_(){ return roster.filter(function(r){ return r&&r.active!==false; }); }
function yjWho_(id){ for(var i=0;i<roster.length;i++) if(String(roster[i].id)===String(id)) return roster[i]; return null; }
/* 施設で使っている名前（全件データの在籍者の定期薬の行だけ。氏名は渡さない） */
function yjUsed_(exceptId){
  var out=[];
  if(!fullMap) return out;
  Object.keys(fullMap).forEach(function(k){
    if(String(k)===String(exceptId)) return;
    var f=fullMap[k], r=yjWho_(k);
    if(!f||!r||r.active===false) return;
    String(f.medsRegular==null?'':f.medsRegular).split(/\r\n|\r|\n/).forEach(function(l){ if(l.trim()) out.push(l.trim()); });
  });
  return out;
}

/* ── 開く・閉じる ── */
function yjOpen_(){
  if(getDeviceRole()==='field'||!yjCalcOk_()) return;
  if(yjSt&&yjSt.cur&&yjSt.cur.writing) return;
  yjOpener=document.activeElement;
  yjGen++;
  yjSt={phase:'open', res:null, docs:[], cur:null, server:'', msg:'', bulkGen:0, preTotal:0, preDone:0, bulkBusy:false, bulkMsg:''};
  $('mYakujo').classList.add('on'); navEnter();
  yjMetPaint_();
  yjMacLoad_(null);
  yjPaint_();
  try{ $('mYakujoH').focus(); }catch(e){}
  yjPing_();
}
/* 入居者マスタGASが「薬情」を受け付け、変更記録（反映記録）を残す版か（貼り替えの前は反映できない・2026-10-24） */
function yjPing_(){
  var st=yjSt, dg=devGen;   /* ★世代（yjGen）ではなく開いた時の窓で判定する（確認表を開いて世代が進んでも、版の答えを捨てない） */
  apiPostRaw({action:'medCand', op:'ping'},20000).then(function(r){
    if(yjSt!==st||dg!==devGen) return;
    st.server=(r&&r.ok!==false&&/反映記録/.test(String(r.build||'')))?'ok':'old';
  }).catch(function(e){
    if(yjSt!==st||dg!==devGen) return;
    st.server=/不明なaction/.test(String(e&&e.message||e))?'old':'ng';
  }).then(function(){ if(yjSt===st) yjPaint_(); });
}
function yjDirty_(){ return !!(yjSt&&yjSt.cur&&yjSt.cur.loaded&&yjSt.cur.touched); }
async function yjClose_(fromPop){   /* fromPop: mcClose_ と同じ（「戻る」から呼ばれた時はブラウザの窓のまま聞く） */
  if(yjSt&&yjSt.cur&&yjSt.cur.writing) return false;
  if(yjSt&&yjSt.bulkBusy) return false;   /* まとめて反映の途中は閉じない（2026-11-04） */
  var S0=yjSt, c0=yjSt&&yjSt.cur;   /* 窓の答えを待つ間に作業が変わった・反映が始まった時は閉じない（画面の中の窓・2026-11-13・仮置き） */
  var stale=function(){ return yjSt!==S0||(yjSt&&(yjSt.cur!==c0||yjSt.bulkBusy||(yjSt.cur&&yjSt.cur.writing))); };
  if(yjSt&&yjSt.docs.some(function(x){ return x.status==='unsure'; })&&!(fromPop===true?confirm('反映できたか確かめられなかった書類があります。閉じた後、その方の定期薬と変更履歴を確かめてください。閉じてよいですか？'):(await SUDialog.confirm('反映できたか確かめられなかった書類があります。閉じた後、その方の定期薬と変更履歴を確かめてください。閉じてよいですか？')))) return false;
  if(stale()) return false;
  if(yjDirty_()&&!(fromPop===true?confirm('確認表の印・直した行は保存されていません。閉じてよいですか？'):(await SUDialog.confirm('確認表の印・直した行は保存されていません。閉じてよいですか？')))) return false;
  if(stale()) return false;
  yjSt=null; yjGen++;
  $('mYakujo').classList.remove('on');
  $('yjBody').innerHTML='';   /* 画像・読んだ文字・定期薬を画面に残さない */
  try{ var fi=$('yjFile'); if(fi) fi.value=''; }catch(e){}
  if($('sc-list').classList.contains('on')) navLeave();
  try{ if(yjOpener&&yjOpener.focus&&document.contains(yjOpener)) yjOpener.focus(); }catch(e){}
  return true;
}
/* 現場用へ切り替わった時は、中身ごと捨てる（applyDeviceGuard から呼ぶ） */
function yjPurge_(){
  yjSt=null; yjGen++; yjBy='';
  if(typeof yjlReset_==='function') yjlReset_();   /* 薬情の反映記録（定期薬を持つ）も捨てる（2026-10-24） */
  yjpPurge_();   /* 写真を入れる帯（2026-10-23） */
  try{ $('mYakujo').classList.remove('on'); $('yjBody').innerHTML=''; var b=$('yjOpen'); if(b) b.hidden=true; }catch(e){}
  if(typeof yrPurge_==='function') yrPurge_();   /* 薬情の見直しの一覧（全員の記録をメモリに持つ）も捨てる（2026-11-11） */
  try{ var mt=$('yjMetric'); if(mt) mt.textContent=''; var mw=$('yjMetWarn'); if(mw){ mw.textContent=''; mw.hidden=true; } }catch(e){}   /* 一致率の欄と注意も消す（端末の記録は消さない） */
  try{ var mm=$('yjMacs'); if(mm) mm.textContent=''; }catch(e){}   /* 薬情よみとりの Mac の欄も消す */
}

/* ── 取り込みの一致率（2026-10-26 代表者の決定）──
   書類ごとに、日時・薬名の行数・名簿の一致・人が直した行数と種類だけを、この端末（localStorage 'yj_metrics'・形の版 v）に直近30件置き、
   取り込み画面の欄に集計を出す。形を作る・確かめる・数えるのは YakujoCalc（metricOf・metricsLoad・metricsSave・summarize・metricText）。
   ★氏名・薬名・入居者の番号・行の文字は置かない。★読めない・壊れている時は空として扱い、画面を止めない。
   ★記録するのは反映できた時（応答 ok）だけ。★現場端末では記録も表示もしない。★欄は textContent で入れる・印刷しない（#mYakujo ごと） */
var YJ_MET_KEY='yj_metrics';
function yjMetOk_(){ return yjCalcOk_()&&typeof YakujoCalc.metricsLoad==='function'; }
function yjMetRead_(){
  if(getDeviceRole()==='field'||!yjMetOk_()) return [];
  try{ return YakujoCalc.metricsLoad(localStorage.getItem(YJ_MET_KEY)); }catch(e){ return []; }
}
function yjMetAdd_(rec){
  if(getDeviceRole()==='field'||!yjMetOk_()||!rec) return;
  try{ rec.at=new Date().toISOString(); localStorage.setItem(YJ_MET_KEY, YakujoCalc.metricsSave(yjMetRead_(), rec)); }catch(e){}
  yjMetPaint_();
}
function yjMetPaint_(){
  var el=$('yjMetric'), wn=$('yjMetWarn');
  var off=function(){ if(wn){ wn.textContent=''; wn.hidden=true; } };
  if(!el){ off(); return; }
  if(getDeviceRole()==='field'||!yjMetOk_()){ el.textContent=''; off(); return; }
  var sum=YakujoCalc.summarize(yjMetRead_());
  el.textContent=YakujoCalc.metricText(sum);
  /* 一致率が目安を下回った時だけ、取り込みの前（ファイルを選ぶ前から）に注意を出す（2026-12-06 本人指示・値は仮置き） */
  var w=(typeof YakujoCalc.metricAlert==='function')?YakujoCalc.metricAlert(sum):'';
  if(wn){ wn.textContent=w; wn.hidden=!w; }
}

/* ── 直した行の数を共通 DB へ送る（2026-12-08 本人指示・様式の符号は仮置き）──
   反映できた書類ごとに、様式の印（YakujoCalc.docFormat）と、読めた行・人が直した行・直し方の種類（薬名・量・用法・その他）・
   用法を読めなかった行・日数を読めなかった行の数だけを、共通 DB（統合 0183 の yakujo_fix_note）へ送る。月に1回の一覧は定期タスク
   （check/routine/monthly-yakujo-fix.md）が yakujo_fix_month から作る。形を作るのは YakujoCalc.fixNoteOf。
   ★氏名・入居者の番号・薬名・行の文字・薬局の名前は送らない。書類の番号はその場の乱数（書類1件に1つ・送り直しても二重に数えない）。
   ★送るのは反映できた時（応答 ok）だけ・現場端末では送らない・端末には残さない。★送れない・共通 DB にまだ無い時も反映は止めない・画面に出さない */
function yjFixErr_(where, e){
  try{ if(window.SUErrors&&typeof window.SUErrors.note==='function') window.SUErrors.note('薬情の直しの記録', String(where)+'：'+String((e&&(e.code||e.name))||e||'不明').slice(0,40), 'master:yjfix'); }catch(_){ /* 捨ててよい: 記録できなくても反映の動きは変えない */ }
}
function yjDocId_(){
  try{
    var b=new Uint8Array(16); crypto.getRandomValues(b); b[6]=(b[6]&15)|64; b[8]=(b[8]&63)|128;
    var h=Array.prototype.map.call(b,function(v){ return ('0'+v.toString(16)).slice(-2); }).join('');
    return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
  }catch(e){ return ''; }
}
function yjFixOf_(x, c, rows){
  if(getDeviceRole()==='field'||!yjCalcOk_()||typeof YakujoCalc.fixNoteOf!=='function'||!x||!c) return null;
  try{
    if(!x.fixDoc) x.fixDoc=yjDocId_();
    return YakujoCalc.fixNoteOf({doc:x.fixDoc, fmt:c.fmt, typed:c.mode==='typed', autoId:x.a&&x.a.id, pickId:x.pick, rows:rows});
  }catch(e){ yjFixErr_('形', e); return null; }
}
function yjFixSend_(fx){
  if(!fx||getDeviceRole()==='field') return;
  var noFn=function(e){ var k=e&&e.code; return k==='PGRST202'||k==='42883'||k==='PGRST205'||k==='42P01'; };
  try{
    yjMacRpc_('yakujo_fix_note',{p:fx}).then(function(d){
      if(!d||d.ok!==true) yjFixErr_('断り', (d&&d.error)||'応答なし');
    },function(e){ if(!noFn(e)) yjFixErr_('送信', e); });
  }catch(e){ yjFixErr_('送信', e); }
}

/* ── 薬情よみとりの Mac の見張り（2026-12-07 本人指示・日数の目安は仮置き）──
   結果のファイルを開いた時に、そのファイルを作った Mac の印（機械の番号を sha256 した頭16字）・呼び名・道具の版・作った時刻だけを
   共通 DB（統合 0176 の yakujo_mac_note）へ送り、Mac ごとの最後に読んだ時刻（yakujo_mac_list）を取り込み画面の上に出す。
   ★読んだ書類の中身・氏名・薬・画像は送らない。★取り込みの入口と同じ（管理者・事務所PC）時だけ。現場端末では読まない・送らない。
   ★送れない・共通 DB にまだ無い・印の無い前の版の結果のファイルでも、取り込みは止めない。★端末には残さない。欄は textContent で入れる */
function yjMacRpc_(name,args){
  return msAuthLoad_().then(function(){ return window.SUAuth.client().rpc(name,args||{}); }).then(function(r){
    if(r&&r.error) throw r.error;
    return r?r.data:null;
  });
}
function yjMacSet_(lines){
  var el=$('yjMacs'); if(!el) return;
  el.textContent='';
  (lines||[]).forEach(function(l){ var d=document.createElement('div'); d.textContent=l.text; if(l.warn) d.className='yj-warn'; el.appendChild(d); });
}
var yjMacSeq=0;   /* 同じ窓の中で、後から出した読み込みの答えだけを描く（古い一覧で新しい一覧を上書きしない） */
function yjMacLoad_(mac){
  var S=yjSt, dg=devGen, my=++yjMacSeq;
  if(!S||getDeviceRole()==='field'||!yjCalcOk_()||typeof YakujoCalc.macRows!=='function'){ yjMacSet_([]); return; }
  var head='薬情よみとりの Mac（取り込みで開いた結果のファイルから・最後に読んだ時刻）';
  if(!mac) yjMacSet_([{text:head+'：確かめています…'}]);
  var stale=function(){ return yjSt!==S||dg!==devGen||my!==yjMacSeq||getDeviceRole()==='field'; };
  var noFn=function(e){ var c=e&&e.code; return c==='PGRST202'||c==='42883'||c==='PGRST205'||c==='42P01'; };
  var why='';   /* 知らせを共通 DB が断った時の一言（一覧の下に出す） */
  var note=mac?yjMacRpc_('yakujo_mac_note',{p_mac:mac.id,p_name:mac.name,p_ver:mac.ver,p_run_at:mac.at}).then(function(r){
    if(r&&r.ok===false) why=r.error==='full'?'記録できる Mac は20台までのため、この結果のファイルの Mac は記録していません':
      r.error==='format'?'この結果のファイルの Mac は記録できませんでした（その Mac の時計が進んでいる・400日より前のファイルなど）':'この結果のファイルの Mac は記録できませんでした';
  },function(e){ if(noFn(e)) throw e; why='この結果のファイルの Mac は記録できませんでした'; }):Promise.resolve();
  note.then(function(){ return yjMacRpc_('yakujo_mac_list',{}); }).then(function(d){
    if(stale()) return;
    var tail=why?[{text:'⚠ '+why, warn:true}]:[];
    if(!d||d.ok!==true){ yjMacSet_([{text:head+'：確かめられません'}].concat(tail)); return; }
    var rows=YakujoCalc.macRows(d.rows,Date.now());
    if(!rows.length){ yjMacSet_([{text:head+'：まだ記録がありません（薬情よみとり 1.4 から、結果のファイルを開くと出ます）'}].concat(tail)); return; }
    yjMacSet_([{text:head}].concat(rows.map(function(r){ return {text:r.text, warn:r.stale}; }),tail));
  }).catch(function(e){
    if(stale()) return;
    yjMacSet_([{text:head+(noFn(e)?'：まだ使えません（共通 DB の準備の前です）':'：確かめられません')}]);
  });
}

/* ── 1. 結果のファイルを読む ── */
function yjReadFile_(file){
  if(!yjSt||!file) return;
  if(file.size>200*1024*1024){ yjSt.msg='ファイルが大きすぎます（薬情よみとりの結果のファイルを選んでください）'; yjPaint_(); return; }
  var gen=yjGen, fr=new FileReader();
  yjSt.msg='読み込んでいます…'; yjPaint_();
  fr.onload=function(){ if(gen===yjGen) yjLoadText_(String(fr.result||'')); };
  fr.onerror=function(){ if(gen===yjGen&&yjSt){ yjSt.msg='ファイルを読み込めませんでした'; yjPaint_(); } };
  fr.readAsText(file);
}
function yjLoadText_(text){
  if(!yjSt) return;
  var gen=yjGen, res=YakujoCalc.parseResult(text);
  if(!res.ok){ yjSt.msg=res.why; yjPaint_(); return; }
  var act=yjActive_().map(function(r){ return {id:String(r.id), name:r.name, kana:r.kana, active:true}; });
  yjSt.res=res;
  yjSt.docs=res.docs.map(function(d){
    var a=d.error||!d.pages.length?{id:'', why:'読めなかった書類です', cands:[]}:YakujoCalc.assign(d, act);
    /* 自動で決まらなかった書類でも、候補の氏名を出す時は、その方（候補が2名以上なら最初の方）をプルダウンの既定にする（本人指示 2026-11-12）。
       ★人が選んだのと同じ扱い（guess の印）で、まとめて反映には入らない（bulkCheck は自動の一字一致だけを通す）。1人ずつの確認で本人確認を求める */
    var gid='';
    if(!a.id&&!d.error&&d.pages.length){
      /* 候補が2名以上の時は、書類の上の方（前のページ・上の行）に名前がある方を既定にする（番号順にしない・反証レビューの指摘 2026-11-12） */
      var gs=(a.cands||[]).map(function(c){ return String(c.id); }).filter(function(id){ return !!yjWho_(id); }).map(function(id,k){
        var w=yjWho_(id), z=typeof YakujoCalc.nameZoom==='function'?YakujoCalc.nameZoom(d,{name:w.name, kana:w.kana}):null;
        return {id:id, k:k, pos:z&&z.box?[z.page, z.box.y, z.box.x]:[1e9,0,0]};
      });
      gs.sort(function(p,q){ for(var j=0;j<3;j++) if(p.pos[j]!==q.pos[j]) return p.pos[j]-q.pos[j]; return p.k-q.k; });
      gid=gs.length?gs[0].id:'';
    }
    return {d:d, a:a, pick:a.id||gid, guess:!!gid, out:!!(d.error||!d.pages.length), status:''};
  });
  yjSt.phase='assign'; yjSt.msg='';
  yjPaint_();
  if(res.mac) yjMacLoad_(res.mac);   /* どの Mac で読んだかを知らせる（印・呼び名・版・時刻だけ・2026-12-07） */
  yjYakka_().then(function(){ if(gen===yjGen&&yjSt) yjPaint_(); });
}

/* ── 2. 振り分けの確認 ── */
function yjAssignHtml_(){
  var S=yjSt, h='', act=yjActive_().slice().sort(function(a,b){ return String(a.room).localeCompare(String(b.room),'ja',{numeric:true}); });
  var opt=function(sel){ return '<option value="">（選ぶ）</option>'+act.map(function(r){ return '<option value="'+esc(r.id)+'"'+(String(sel)===String(r.id)?' selected':'')+'>'+esc((r.room?r.room+' ':'')+r.name)+'</option>'; }).join(''); };
  h+='<p class="yj-lead">書類ごとに「誰の書類か」を確かめてください。決まっていない書類は、原本を見て方を選ぶか、外してください。</p>';
  /* 結果のファイルを作った時刻（薬情よみとりが書く createdAt）。1日より前なら知らせる（古い結果を最新と思って取り込まない・2026-11-05） */
  var made=S.res&&S.res.createdAt?new Date(S.res.createdAt):null;
  if(made&&!isNaN(made.getTime())){
    var age=(Date.now()-made.getTime())/3600000;
    h+='<p class="'+(age>24?'yj-warn':'yj-sub')+'">'+(age>24?'⚠ ':'')+'この結果のファイルは '+esc(fmtJDate(made.getFullYear()+'-'+('0'+(made.getMonth()+1)).slice(-2)+'-'+('0'+made.getDate()).slice(-2)))+' '+esc(('0'+made.getHours()).slice(-2)+':'+('0'+made.getMinutes()).slice(-2))+' に作ったものです'+(age>24?'（1日より前です。新しい薬情があれば、薬情よみとりで作り直してください）':'')+'</p>';
  }
  h+='<div class="yj-alist">';
  S.docs.forEach(function(x,i){
    var d=x.d, p0=d.pages[0], who=x.a.id?yjWho_(x.a.id):null;
    h+='<div class="yj-arow'+(x.out?' out':'')+'">'+(x.out?'<span class="yj-outtag">取り込まない</span>':'')+
      '<div class="yj-thumb">'+(p0&&p0.img?'<img alt="書類'+d.no+'の1ページ目" src="'+p0.img+'">':'<span>画像なし</span>')+'</div>'+
      '<div class="yj-ainfo"><b>書類'+d.no+'</b>（'+(d.type==='pdf'?'PDF '+d.pages.length+'ページ':'写真')+'）'+
      (d.error?'<div class="yj-warn">⚠ '+esc(d.error)+'</div>':'')+
      (d.note?'<div class="yj-warn">⚠ '+esc(d.note)+'</div>':'')+
      yjHandTag_(d)+
      (x.a.id?'<div class="yj-ok">✓ '+esc(x.a.how)+'：'+esc(who?((who.room?who.room+' ':'')+who.name):'')+'</div>'
             :(!d.error?'<div class="yj-warn">⚠ 振り分けていません：'+esc(x.a.why||'')+'</div>':''))+
      ((x.a.cands||[]).filter(function(c){ return c.id!==x.a.id; }).length?'<div class="yj-sub">候補：'+x.a.cands.filter(function(c){ return c.id!==x.a.id; }).map(function(c){ var w=yjWho_(c.id); return esc((w?w.name:'')+'（'+c.how+'）'); }).join('・')+'</div>':'')+
      yjZoomHtml_(x)+
      (x.guess&&x.pick&&!x.status?'<div class="yj-sub">候補の方を仮に選んでいます。上の拡大した氏名と見比べてください</div>':'')+
      '<label class="yj-lbl">この書類の方 <select data-yjpick="'+i+'"'+(x.out||x.status?' disabled':'')+'>'+opt(x.pick)+'</select></label>'+
      '<label class="yj-chk"><input type="checkbox" data-yjout="'+i+'"'+(x.out?' checked':'')+(d.error||x.status?' disabled':'')+'> この書類は取り込まない</label>'+
      '</div></div>';
  });
  h+='</div>';
  if(S.res&&S.res.skipped.length) h+='<details class="yj-skip"><summary>読まなかったファイル '+S.res.skipped.length+'件</summary><ul>'+
    S.res.skipped.map(function(s){ return '<li>'+esc(s.file)+'：'+esc(s.why)+'</li>'; }).join('')+'</ul></details>';
  var left=S.docs.filter(function(x){ return !x.out&&!x.pick; }).length, n=S.docs.filter(function(x){ return !x.out&&x.pick; }).length;
  h+='<div class="yj-actions"><button type="button" class="btn btn-pri" id="yjGo"'+(left||!n?' disabled':'')+'>この振り分けで進める（'+n+'件）</button>'+
    (left?'<span class="yj-sub">決まっていない書類が '+left+'件あります（方を選ぶか、外してください）</span>':'')+'</div>';
  return h;
}

/* 振り分けの画面で、書類の氏名の所を拡大して見せる（本人指示 2026-11-12）。
   範囲は YakujoCalc.nameZoom（選んでいる方の氏名の行→カナ→1字違い→「様」「氏名」の行→ページの上の方）。
   ★画像は読んだ書類の中身（メモリだけ）を同じ SVG の viewBox で切り出すだけで、端末に保存しない・印刷しない（#mYakujo ごと） */
function yjZoomHtml_(x){
  var d=x.d; if(!d||!d.pages||!d.pages.length||typeof YakujoCalc.nameZoom!=='function') return '';
  var w=x.pick?yjWho_(x.pick):null, z=YakujoCalc.nameZoom(d, w?{name:w.name, kana:w.kana}:null); if(!z) return '';
  var p=null; d.pages.forEach(function(q){ if(!p&&q.no===z.page) p=q; }); if(!p) p=d.pages[0];
  if(!p.img) return '';
  var W=p.w>0?p.w:1000, H=p.h>0?p.h:1400, f=function(v){ return (+v).toFixed(1); };
  var cap=z.hit==='name'?'氏名の所を拡大しています':z.hit==='kana'?'カナの所を拡大しています':z.hit==='near'?'氏名に似た所を拡大しています':z.hit==='label'?'氏名らしい所を拡大しています':'氏名の行が見つからないため、ページの上の方を拡大しています';
  return '<div class="yj-zoomw"><svg class="yj-zoom" viewBox="'+f(z.x*W)+' '+f(z.y*H)+' '+f(z.w*W)+' '+f(z.h*H)+'" preserveAspectRatio="xMinYMin meet" role="img" aria-label="書類'+d.no+'の氏名の所の拡大">'+
    '<image href="'+p.img+'" x="0" y="0" width="'+W+'" height="'+H+'"/>'+
    (z.box?'<rect class="yj-box" x="'+f(z.box.x*W)+'" y="'+f(z.box.y*H)+'" width="'+f(z.box.w*W)+'" height="'+f(z.box.h*H)+'"/>':'')+
    '</svg><div class="yj-sub">'+cap+(d.pages.length>1?'（'+esc(p.no)+'ページ）':'')+'</div></div>';
}

/* ── 3. 1人ずつ確かめる ── */
function yjQueueHtml_(){
  var S=yjSt, h=yjBulkHtml_()+'<p class="yj-lead">1件ずつ開いて、原本と見比べてから反映してください。反映した書類は、もう開けません。</p><div class="yj-queue">';
  S.docs.forEach(function(x,i){
    if(x.out) return;
    var w=yjWho_(x.pick);
    var st=x.status==='done'?'<span class="yj-ok">✓ 反映しました</span>':x.status==='unsure'?'<span class="yj-warn">⚠ 反映できたか確かめ中（その方の定期薬と変更履歴を確かめてください）</span>':x.status==='none'?'<span class="yj-sub">反映する変更はありませんでした</span>':'';
    /* まとめて反映の調べの結果（2026-11-04）: 1人ずつにする理由・まとめての対象か */
    var pr=x.status||!x.pre?'':x.pre.st==='busy'?'<span class="yj-sub">調べています…</span>':x.pre.st==='ok'?'<span class="yj-sub">まとめて反映の対象（上の一覧）</span>'
      :x.pre.st==='none'?'<span class="yj-sub">変更なし（上の一覧）</span>':'<span class="yj-sub">1人ずつ確かめる理由：'+esc((x.pre.why||[]).join('・'))+'</span>';
    h+='<div class="yj-qrow"><span><b>書類'+x.d.no+'</b>　'+esc(w?((w.room?w.room+' ':'')+w.name):'')+'</span>'+(x.status?'':yjHandTag_(x.d))+st+pr+
      (x.status?'':'<button type="button" class="btn btn-sec" data-yjdoc="'+i+'"'+(S.bulkBusy?' disabled':'')+'>確かめる</button>')+'</div>';
  });
  return h+'</div><div class="yj-actions"><button type="button" class="btn btn-gray" id="yjBack"'+(S.bulkBusy?' disabled':'')+'>振り分けに戻る</button></div>';
}
function yjStartDoc_(i, msgAfter){
  var S=yjSt; if(!S||S.bulkBusy) return;
  var x=S.docs[i]; if(!x||x.out||x.status==='done'||x.status==='unsure') return;
  var w=yjWho_(x.pick); if(!w) return;
  /* 1人ずつで開いた書類は、まとめて反映の一覧から外す（開いた後の定期薬と古い違いを並べない・2026-11-04） */
  if(x.pre&&x.pre.st!=='busy') x.pre=null;
  var gen=++yjGen, dg=devGen;
  var dates=YakujoCalc.findDates(x.d);
  var keep=S.cur&&S.cur.di===i?S.cur:null, sd=YakujoCalc.startDate(dates);
  S.cur={di:i, id:String(w.id), name:w.name, room:w.room||'', rec:null, before:'', rows:[], dates:dates,
    date:keep?keep.date:sd.date, importDay:keep?!!keep.importDay:sd.importDay, identity:keep?keep.identity:false, dateChecked:keep?keep.dateChecked:false,
    oldChecked:false, sameDay:'', ack:false, dupChecked:false, busy:true, writing:false, loaded:false, touched:false, msg:msgAfter||'読み込んでいます…',
    /* 手で入れる印の書類（2026-12-06 本人指示）は、手で入れる欄を先に開く（mode 'ask'）。読み直しでは打った行と選んだ道を引き継ぐ */
    manual:yjHand_(x.d), typedText:keep?keep.typedText:'', mode:keep?keep.mode:(yjHand_(x.d)?'ask':'ocr'), focusTyped:!keep&&yjHand_(x.d)};
  S.phase='work'; yjPaint_();
  var cur=S.cur;
  Promise.all([apiGetRetry({action:'getResident',id:cur.id},25000), yjYakka_()]).then(function(r){
    if(gen!==yjGen||dg!==devGen||!yjSt||yjSt.cur!==cur) return;
    var rec=(r[0]&&r[0].record)||r[0];
    if(!rec||String(rec.id)!==cur.id||mcNorm_(rec.name)!==mcNorm_(cur.name)) throw new Error('この方の記録を読めませんでした');
    cur.rec=rec; cur.before=String(rec.medsRegular==null?'':rec.medsRegular).replace(/\r\n?/g,'\n');
    yjBuild_(cur, x.d, r[1]);
    cur.loaded=true; cur.msg=msgAfter||'';
  }).catch(function(e){
    if(gen!==yjGen||dg!==devGen||!yjSt||yjSt.cur!==cur) return;
    cur.msg='読み込めませんでした: '+rmErrWords_(e,'定期薬の読み込み');
  }).then(function(){ if(yjSt&&yjSt.cur===cur){ cur.busy=false; yjPaint_(); } });
}
/* 与薬チェックの時間帯の読み取りで「確認なしで読める」形か（読めない時は印） */
function yjSlotWarn_(line){
  if(!line) return '';
  try{ if(!medsFxOk_()) return ''; var s=medSlotRows_(line); return s.length&&s[0].status!=='ok'&&s[0].status!=='prn'?'与薬チェックで時間帯を読めない書き方です（行を確かめてください）':''; }
  catch(e){ return ''; }
}
function yjBuild_(cur, d, items){
  var Y=YakujoCalc, current=cur.before.split('\n').filter(function(l){ return l.trim(); });
  cur.items=items;   /* 手で入れた行で作り直す時に、同じ薬価基準の品目を使う */
  var typed=cur.mode==='typed'&&typeof Y.typedRows==='function';
  var prs=typed?Y.typedRows(cur.typedText,{prnRe:MED_PRN_RE}):Y.parseRows(d,{prnRe:MED_PRN_RE}), shorts=Y.shortDays(prs), used=yjUsed_(cur.id);
  /* 書類の様式の印と日数を読めなかった行の数（直した行の数を共通 DB へ送る時に使う・2026-12-08 本人指示） */
  try{ cur.fmt=typeof Y.docFormat==='function'?Y.docFormat(prs, d, typed):null; }catch(e){ cur.fmt=null; yjFixErr_('様式の印', e); }
  var yjText=window.MedsYakkaYJ&&typeof window.MedsYakkaYJ.text==='string'?window.MedsYakkaYJ.text:'';
  var specs=prs.map(function(r){ return Y.lineSpec(r, Y.snap(r.raw,{current:current, used:used, items:items||[], yj:yjText})); });
  var lines=specs.map(function(sp){
    var s=sp.spec, l=s.free?'':mpkLine({name:s.name, maker:s.maker, slots:s.slots, dose:s.dose, unit:s.unit, meal:s.meal});
    return l||((s.name||'')+(s.maker?'「'+s.maker+'」':'')+(s.free?' '+s.free:'')).trim();
  });
  var m=Y.matchCurrent(prs.map(function(r,i){ return {line:lines[i], spec:specs[i].spec, raw:r.raw+(r.rest?'　'+r.rest:''), page:r.page, box:r.box}; }), cur.before);
  var slotWarn=lines.map(function(l,i){ return specs[i].spec.free?'':yjSlotWarn_(l); });
  cur.yjOf=yjText?Y.yjLookup(yjText):null;   /* 名前の違う同じ薬（コード9桁）を、知らせと重なりの確かめにも使う（2026-11-05） */
  cur.rows=Y.buildRows(m.pairs, m.left, specs, {short:shorts, slotWarn:slotWarn, yjOf:cur.yjOf});
  /* 手で入れた行・手で入れる印の書類の読み取りの行は、変える・足す行の全部に ⚠ を付け、原本と見比べた印を求める（2026-12-06 本人指示）。
     ★書類に無い今の行（left）は今までどおり（自動で中止にしない） */
  var hw=typed?'手で入れた行です（原本と見比べてください）':(yjHand_(d)?'手で入れる印の書類です（'+Y.manualText(d.manual.why)+'）。読み取りの一致が低いかもしれません。原本と見比べてください':'');
  if(hw) cur.rows.forEach(function(r){ if(r.kind==='change'||r.kind==='add') r.warns.push(hw); });
  /* かかりつけ病院の新しい薬情かどうかは、知らせに使うだけ（本人指示 2026-11-10）。書類に無い今の行を自動で「中止」にしない。
     全部を書類どおりにする時は、人が「すべて入れ替え」を押す（YakujoCalc.replaceAll） */
  cur.plan=typeof Y.clinicPlan==='function'?Y.clinicPlan({hospital:cur.rec&&cur.rec.hospital, doc:d, rows:cur.rows, current:cur.before}):null;
  /* 定期薬の最後の変更の日（変更履歴）と、同じ調剤日の薬情からの反映（変更履歴のラベル） */
  var mh=cur.rec&&Array.isArray(cur.rec.medsHistory)?cur.rec.medsHistory:[], last='';
  mh.forEach(function(e){ var at=e&&typeof e==='object'?String(e.at||'').slice(0,10):''; if(/^\d{4}-\d{2}-\d{2}$/.test(at)&&at>last) last=at; });
  cur.lastChange=last;
  cur.oldChecked=false; cur.ack=false; cur.dupChecked=false; cur.touched=false;
  yjSameDay_(cur);
  cur.tblSig=yjTblSig_(cur);   /* 作った時の確認表の形（手で入れる⇄読み取った行の切り替えで、直した行・印が消える時だけ確かめる・2026-12-06 本人指示） */
}
function yjTblSig_(cur){
  return JSON.stringify([(cur.rows||[]).map(function(r){ return [r.action, r.line, !!r.checked]; }), !!cur.oldChecked, !!cur.ack, !!cur.dupChecked]);
}
function yjSameDay_(cur, today){
  var d=YakujoCalc.useDate(cur, today||todayISO());
  cur.sameDay=''; cur.sameDayFor=d;
  if(!d) return;
  var md=d.slice(5).replace('-','/'), mh=cur.rec&&Array.isArray(cur.rec.medsHistory)?cur.rec.medsHistory:[];
  mh.forEach(function(e){ if(!cur.sameDay&&e&&typeof e==='object'&&String(e.via||'').indexOf('変更候補（薬情 '+md+'）')>=0) cur.sameDay=String(e.at||'反映済み'); });
}
/* today を渡すと、その日で調剤日（取り込んだ日）と「同じ日に反映済み」を決める。
   取り込んだ日を選んだまま0時を過ぎたら、同じ日の確かめも新しい日で作り直し、前の日の「確かめた」は外す */
function yjJudge_(today){
  var c=yjSt.cur, td=today||todayISO(), d=YakujoCalc.useDate(c, td);
  if(c.sameDayFor!==d){ yjSameDay_(c, td); c.ack=false; }
  return YakujoCalc.judge({id:c.id, dates:c.dates, date:d, today:td, identity:c.identity, server:yjSt.server, rows:c.rows, current:c.before,
    lastChange:c.lastChange, oldChecked:c.oldChecked, sameDay:c.sameDay, ack:c.ack, dupChecked:c.dupChecked, dateChecked:c.dateChecked, yjOf:c.yjOf||null});
}
var YJ_KIND={same:'そのまま', change:'変える', add:'足す', left:'書類に無い'};
function yjRowHtml_(r,k){
  /* 書類に無い今の行は、その場で「直す」（先発の行を後発の名前に直す等）こともできる（本人指示 2026-11-10） */
  var acts=r.kind==='same'?[['keep','変えない']]:r.kind==='change'?[['change','書類の行に変える'],['keep','今の行のまま']]
    :r.kind==='add'?[['add','足す'],['skip','足さない']]:[['','（選ぶ）'],['keep','残す'],['edit','直す'],['stop','中止']];
  var need=r.warns.length&&!(r.action==='skip'||r.kind==='same');
  var editable=(r.kind==='change'&&r.action==='change')||(r.kind==='add'&&r.action==='add')||(r.kind==='left'&&r.action==='edit');
  /* 同じ成分の今の行（先発品など）と置き換えるボタン（足す行だけ・押した時だけ今の行を中止にする） */
  var tw=r.kind==='add'&&r.action==='add'&&r.twin!=null&&yjSt&&yjSt.cur&&yjSt.cur.rows[r.twin]&&yjSt.cur.rows[r.twin].kind==='left'?yjSt.cur.rows[r.twin]:null;
  var twBtn=tw?(tw.action==='stop'?'<div class="yj-sub">今の「'+esc(YakujoCalc.lineName(tw.cur))+'」を中止にして置き換えます</div>'
    :'<button type="button" class="btn btn-sec yj-twin" data-yjtwin="'+k+'">今の「'+esc(YakujoCalc.lineName(tw.cur))+'」と置き換える</button>'):'';
  return '<tr class="yj-r'+(need&&!r.checked?' need':'')+'">'+
    '<td><span class="mh-tag">'+YJ_KIND[r.kind]+'</span></td>'+
    '<td class="yj-src">'+(r.raw?esc(r.raw):'<span class="yj-sub">（書類に無い）</span>')+(r.page&&yjSt.res&&yjSt.cur&&yjSt.docs[yjSt.cur.di].d.pages.length>1?'<span class="yj-sub">（'+r.page+'ページ）</span>':'')+'</td>'+
    '<td class="yj-cur">'+(r.cur?esc(r.cur):'<span class="yj-sub">（今は無い）</span>')+'</td>'+
    '<td>'+(editable?'<textarea class="yj-line" rows="3" spellcheck="false" data-yjline="'+k+'" aria-label="反映する行（'+(k+1)+'行目）">'+esc(r.line)+'</textarea>':'<span class="yj-fix">'+esc(r.kind==='left'&&r.action==='stop'?'（中止）':(r.action==='skip'?'（入れない）':(r.kind==='change'||r.kind==='add'?r.line:r.cur)))+'</span>')+'</td>'+
    '<td><select data-yjact="'+k+'" aria-label="この行をどうするか（'+(k+1)+'行目）">'+acts.map(function(a){ return '<option value="'+a[0]+'"'+(r.action===a[0]?' selected':'')+'>'+a[1]+'</option>'; }).join('')+'</select>'+twBtn+
    (need?'<div class="yj-w">'+r.warns.map(function(w){ return '<div>⚠ '+esc(w)+'</div>'; }).join('')+
      '<label class="yj-chk"><input type="checkbox" data-yjchk="'+k+'"'+(r.checked?' checked':'')+'> 原本と見比べて確かめた</label></div>':'')+
    '</td></tr>';
}
function yjWorkHtml_(){
  var S=yjSt, c=S.cur, x=S.docs[c.di], d=x.d, h='';
  h+='<div class="yj-work"><div class="yj-pages" role="region" aria-label="原本の画像">';
  if(d.note) h+='<p class="yj-warn">⚠ '+esc(d.note)+'</p>';
  d.pages.forEach(function(p){
    var W=p.w>0?p.w:1000, H=p.h>0?p.h:1400;
    h+='<div class="yj-page"><div class="yj-pno">'+(d.pages.length>1?p.no+'ページ':'原本')+'</div>'+
      (p.img?'<svg class="yj-psvg" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="書類'+d.no+'の'+p.no+'ページ目の画像（読んだ薬の行に枠）">'+
        '<image href="'+p.img+'" x="0" y="0" width="'+W+'" height="'+H+'"/>'+
        (c.loaded?c.rows.filter(function(r){ return r.box&&r.page===p.no; }).map(function(r){
          return '<rect class="yj-box" x="'+(r.box.x*W).toFixed(1)+'" y="'+(r.box.y*H).toFixed(1)+'" width="'+(r.box.w*W).toFixed(1)+'" height="'+(r.box.h*H).toFixed(1)+'"/>'; }).join(''):'')+
        '</svg>':'<p class="yj-warn">⚠ このページの画像がありません'+(p.error?'（'+esc(p.error)+'）':'')+'</p>')+
      (p.img&&p.error?'<p class="yj-warn">⚠ '+esc(p.error)+'</p>':'')+'</div>';
  });
  h+='</div><div class="yj-side">';
  h+='<h3 class="yj-h3">書類'+d.no+'　'+esc((c.room?c.room+' ':'')+c.name)+' 様</h3>';
  if(c.msg) h+='<p class="mc-msg" role="status">'+esc(c.msg)+'</p>';
  if(c.manual) h+=yjHandHtml_(c, d);
  if(c.manual&&c.mode==='ask'&&c.loaded) return h+'<div class="yj-actions"><button type="button" class="btn btn-gray" id="yjQueue"'+(c.writing?' disabled':'')+'>一覧に戻る（反映しない）</button></div></div></div>';
  if(!c.loaded) return h+(c.busy?'':'<div class="yj-actions"><button type="button" class="btn btn-sec" id="yjRetry">読み直す</button>'+
    '<button type="button" class="btn btn-gray" id="yjQueue">一覧に戻る</button></div>')+'</div></div>';
  var today=todayISO(), j=yjJudge_(today), d=YakujoCalc.useDate(c, today);
  /* 「調剤日」の語の付いた日付が無い時は、取り込んだ日を選べるようにして既定にする（代表者の決定 2026-10-22）。
     取り込んだ日は日付の値でなく印（importDay・選ぶ欄の値 __import__）で持つ＝0時を過ぎても選んだままになる */
  var opts=c.dates.labeled.concat(c.dates.other);
  h+='<div class="yj-meta"><label class="yj-lbl">調剤日 <select id="yjDate"><option value="">（選ぶ）</option>'+
    (c.dates.labeled.length?'':'<option value="__import__"'+(c.importDay?' selected':'')+'>'+esc(fmtJDate(today))+'（取り込んだ日）</option>')+
    opts.map(function(dt){ return '<option value="'+dt+'"'+(!c.importDay&&c.date===dt?' selected':'')+'>'+esc(fmtJDate(dt))+(c.dates.labeled.indexOf(dt)>=0?'':'（調剤日の語の無い日付）')+'</option>'; }).join('')+'</select></label>'+
    '<label class="yj-chk"><input type="checkbox" id="yjId"'+(c.identity?' checked':'')+'> 原本の氏名を見て、'+esc(c.name)+' 様の書類だと確かめた</label>';
  if(c.lastChange&&d&&d<c.lastChange) h+='<label class="yj-chk yj-warn"><input type="checkbox" id="yjOld"'+(c.oldChecked?' checked':'')+'> ⚠ この書類の調剤日（'+esc(fmtJDate(d))+'）は、定期薬の最後の変更（'+esc(fmtJDate(c.lastChange))+'）より前です。古い書類で戻さないことを確かめた</label>';
  if(d&&c.dates.labeled.indexOf(d)<0&&!j.importDay) h+='<label class="yj-chk yj-warn"><input type="checkbox" id="yjDateOk"'+(c.dateChecked?' checked':'')+'> ⚠ 選んだ日付には「調剤日」などの語がありません。原本でこの日付が調剤日だと確かめた</label>';
  if(c.sameDay) h+='<label class="yj-chk yj-warn"><input type="checkbox" id="yjAck"'+(c.ack?' checked':'')+'> ⚠ 同じ日付のこの方の記録（申送・薬情）から、既に反映しています（'+esc(mhAt_(c.sameDay))+'）。変更履歴と見比べ、別の変更だと確かめた</label>';
  h+='</div>';
  if(c.plan&&c.plan.mode==='replace') h+='<p class="yj-sub">かかりつけ病院（'+esc(c.plan.clinic)+'）の書類です。新しく入居した方・先発品から後発品へまとめて切り替わった時など、全部を書類どおりにする時は「すべて入れ替え」を押してください（書類に無い今の薬は、押すまで消しません）</p>';
  /* すべて入れ替え（本人指示 2026-11-10）。書類に無い今の行が1行でもある時だけ出す。押すと確認の窓のあと、書類に無い今の行を全部「中止」にする */
  var lefts=c.rows.filter(function(r){ return r.kind==='left'; });
  if(lefts.length){
    var allOn=lefts.every(function(r){ return r.action==='stop'; });
    h+='<div class="yj-actions"><button type="button" class="btn btn-sec" id="yjAll"'+(c.busy?' disabled':'')+'>'+(allOn&&lefts.some(function(r){ return r.byAll; })?'すべて入れ替えを取り消す':'すべて入れ替え（書類に無い今の薬 '+lefts.length+' 行を中止）')+'</button></div>';
  }
  h+='<div class="yj-tblw"><table class="yj-tbl"><thead><tr><th>区分</th><th>書類（読んだ文字）</th><th>今の定期薬</th><th>反映する行</th><th>どうするか</th></tr></thead><tbody>'+
    c.rows.map(yjRowHtml_).join('')+'</tbody></table></div>';
  h+='<div class="yj-after"><div class="mc-lbl">反映すると、定期薬はこうなります（変える '+j.counts.change+'・足す '+j.counts.add+'・中止 '+j.counts.stop+'）</div><pre class="mc-pre">'+esc(j.after||'（記載なし）')+'</pre></div>';
  j.notes.forEach(function(n){ h+='<p class="yj-warn">⚠ '+esc(n)+'</p>'; });
  if(j.dupStems&&j.dupStems.length) h+='<label class="yj-chk yj-warn"><input type="checkbox" id="yjDup"'+(c.dupChecked?' checked':'')+'> ⚠ 同じ名前の薬が2行になります（'+esc(j.dupStems.join('・'))+'）。量・時点が重ならないことを確かめた</label>';
  if(j.stop) h+='<p class="yj-stop" role="status">反映できません：'+esc(j.stop)+'</p>';
  var noChange=!j.counts.change&&!j.counts.add&&!j.counts.stop;
  h+='<div class="yj-actions"><button type="button" class="btn btn-pri" id="yjApply"'+(j.stop||c.busy||c.stale?' disabled':'')+'>この内容で反映する</button>'+
    (noChange&&!c.writing?'<button type="button" class="btn btn-sec" id="yjNone">変更なし（この書類は終わり）</button>':'')+
    '<button type="button" class="btn btn-gray" id="yjQueue"'+(c.writing?' disabled':'')+'>一覧に戻る（反映しない）</button></div>';
  return h+'</div></div>';
}
/* ── 手で入れる印（2026-12-06 本人指示）──
   薬情よみとり 1.3 が、傾き・字が小さい・手書きらしい・かすれの書類に、読んだ直後に「手で入れる」の印（doc.manual）を付ける。
   印の書類は、確かめる時に「手で入れる欄」を先に開き、人が原本を見て打った行（YakujoCalc.typedRows）で確認表を作る。
   読み取った行で確かめることもできる（その時も変える・足す行に ⚠）。まとめて反映には入れない（YakujoCalc.bulkCheck）。
   ★打った行はメモリ（yjSt.cur）だけに置き、端末に保存しない・印刷しない（#mYakujo ごと） */
function yjHand_(d){ return !!(d&&d.manual&&d.manual.on&&typeof YakujoCalc.manualText==='function'); }
function yjHandTag_(d){
  return yjHand_(d)?'<div class="yj-handtag">✍ 手で入れる書類（'+esc(YakujoCalc.manualText(d.manual.why))+'）</div>':'';
}
var YJ_STALE_MSG='手で入れる欄を直しました。「この行で確認表を作る」を押し直すか「読み取った行に戻す」を押すまで反映できません';
function yjHandHtml_(c, d){
  var h='<div class="yj-hand" role="group" aria-labelledby="yjHandH"><h4 class="yj-handh" id="yjHandH">✍ 手で入れる書類です（'+esc(YakujoCalc.manualText(d.manual.why))+'）</h4>'+
    '<p class="yj-sub">読み取りの一致が低くなりそうな書類です。原本を見て、薬の行を1行に1剤ずつ入れ、「この行で確認表を作る」を押してください（例：〇〇錠5mg 1錠分1 朝食後）。</p>'+
    '<label class="yj-handl" for="yjTyped">手で入れる薬の行</label>'+
    '<textarea class="yj-line yj-typed" id="yjTyped" rows="6" spellcheck="false"'+(c.busy||!c.loaded?' disabled':'')+'>'+esc(c.typedText||'')+'</textarea>'+
    '<div class="yj-actions"><button type="button" class="btn btn-pri" id="yjTypedGo"'+(c.busy||!c.loaded?' disabled':'')+'>この行で確認表を作る</button>'+
    (c.mode==='ocr'?'<span class="yj-sub">今は読み取った行で確かめています</span>'
      :'<button type="button" class="btn btn-sec" id="yjUseOcr"'+(c.busy||!c.loaded?' disabled':'')+'>'+(c.mode==='typed'?'読み取った行に戻す':'読み取った行で確かめる（手で入れない）')+'</button>')+
    '</div>';
  h+='<p class="yj-warn" id="yjTypedStale" role="status"'+(c.stale?'':' hidden')+'>'+esc(YJ_STALE_MSG)+'</p>';
  if(c.mode==='typed') h+='<p class="yj-sub">下の確認表は、手で入れた行で作っています。</p>';
  return h+'</div>';
}

/* 反映で送る本文（1人ずつの反映と、まとめて反映で同じ形・同じ受け口 medCand 'apply'）。how は記録の文に足す言葉（まとめて反映の時だけ） */
function yjBody_(c, x, j, date, rows, how){
  var body={action:'medCand', op:'apply', id:c.id, name:c.name, srcKey:YakujoCalc.srcKey(c.id,date,j.after), srcKind:'薬情', srcDate:date,
    srcText:('薬情の取り込み・調剤日 '+date+(j.importDay?'（書類から読めず取り込んだ日）':'')+'・書類'+x.d.no+'（'+(x.d.type==='pdf'?'PDF '+x.d.pages.length+'ページ':'写真')+'）・薬の行 '+rows.filter(function(r){ return r.kind!=='left'; }).length+(c.mode==='typed'?'・手で入れた行（原本から）':'・文字読み取り（薬情よみとり）')+(how?'・'+how:'')),
    before:c.before, after:j.after, note:'', by:yjBy};
  if(c.ack) body.ackSameDay=true;
  /* 変更記録に残す「書類の行と扱い」（確認表の行・人が選んだ扱い・2026-10-24 代表者の決定） */
  body.docRows=YakujoCalc.logRows(rows);
  return body;
}
/* 送る値を固定して反映する（薬の変更候補の反映と同じ守り・同じ受け口） */
async function yjApply_(){
  var S=yjSt; if(!S||!S.cur||S.cur.busy||!S.cur.loaded) return;
  if(S.cur.mode==='ask') return;   /* 手で入れる印の書類で、まだ行の道を選んでいない時は送らない（2026-12-06） */
  if(S.cur.stale){ S.cur.msg=YJ_STALE_MSG; yjPaint_(); return; }   /* 手で入れる欄を直した後は、確認表を作り直すまで送らない（反証レビュー 2026-12-06 指摘1） */
  /* 判定と送る調剤日は同じ「今日」で決める（取り込んだ日を選んでいる時に0時をまたいでも食い違わない） */
  var c=S.cur, x=S.docs[c.di], today=todayISO(), j=yjJudge_(today);
  if(j.stop){ c.msg='反映できません：'+j.stop; yjPaint_(); return; }
  if(($('sc-edit')&&$('sc-edit').classList.contains('on'))||($('mBulk')&&$('mBulk').classList.contains('on'))){
    c.msg='編集画面・一括編集を閉じてから反映してください'; yjPaint_(); return; }
  var lines=['変える '+j.counts.change+'行・足す '+j.counts.add+'行・中止 '+j.counts.stop+'行'];
  j.notes.forEach(function(n){ lines.push('⚠ '+n); });
  var dg0=devGen, g0=yjGen;
  if(!(await SUDialog.confirm(c.name+' 様の「薬剤情報（定期）」を、確認表のとおりに書き換えます。\n'+lines.join('\n')+'\n\nほかの端末でこの方の編集画面・一括編集を開いている場合は、先に閉じてください。\nよろしいですか？'))) return;
  if(j.counts.stop&&!(await SUDialog.confirm('「中止」が '+j.counts.stop+'行あります。書類どおりの中止で、飲んでいる薬を消していないことを確かめましたか？'))) return;
  if(dg0!==devGen||g0!==yjGen||yjSt!==S||S.cur!==c||c.busy||!c.loaded) return;   /* 窓の間に端末の用途・作業が変わった時は書かない（二重の反映にしない）（画面の中の窓・2026-11-13・仮置き） */
  var dg=devGen, gen=yjGen, sent=j.after, date=YakujoCalc.useDate(c, today);
  var body=yjBody_(c, x, j, date, c.rows, '');
  /* 取り込みの一致率の記録（数だけ）。送る時点の確認表で作り、反映できた時だけ端末に置く */
  var met=yjMetOk_()?YakujoCalc.metricOf({autoId:x.a&&x.a.id, pickId:x.pick, rows:c.rows, manual:x.d.manual, typed:c.mode==='typed'}):null;
  var fix=yjFixOf_(x, c, c.rows);   /* 直した行の数（共通 DB へ・数と符号だけ・2026-12-08） */
  c.busy=true; c.writing=true; c.msg='反映しています…'; yjPaint_();
  /* ログインの証明を添える（保存と同じ取り方・GAS が確かめて変更記録に確かめたメールを残す）。取れない時は送らない */
  rmAccessToken_()['catch'](function(){ return ''; }).then(function(at){
  if(dg!==devGen) return;
  if(!at){ c.msg='ログインし直してから反映してください（何も書いていません）'; return; }
  body.accessToken=at;
  return apiPostRaw(body,40000).then(function(r){
    if(dg!==devGen) return;
    if(r&&r.unverified){ c.msg='ログインを確かめられませんでした。ログインし直してから反映してください（何も書いていません）'; return; }
    if(r&&r.ok===true){
      if(fullMap&&fullMap[c.id]) fullMap[c.id].medsRegular=sent;
      x.status='done'; c.touched=false;
      yjMetAdd_(met); yjFixSend_(fix);
      toast('✅ 定期薬を書き換えました（変更履歴にも残りました）');
      if(yjSt&&yjSt.cur===c){ yjSt.cur=null; yjSt.phase='queue'; }
      if(curResident&&String(curResident.id)===c.id&&$('sc-view')&&$('sc-view').classList.contains('on')) openResident(c.id);
      refreshRoster();
      yrAfterApply_();   /* すべて入れ替えの後の見直し待ちの数を読み直す（2026-11-11） */
      return;
    }
    if(r&&r.already){ x.status='done'; if(yjSt&&yjSt.cur===c){ yjSt.cur=null; yjSt.phase='queue'; } toast('この内容は既に反映されています'); return; }
    if(r&&r.sameDay){ c.sameDay=String(r.sameDay); c.ack=false; c.msg='同じ調剤日の薬情から既に反映しています（何も書いていません）。変更履歴と見比べてください'; return; }
    if(r&&r.conflict){
      /* 見比べている間に定期薬が変わった: 今の定期薬で確認表を作り直す（古い確認表では送らない） */
      if(yjSt&&gen===yjGen&&yjSt.cur===c){ c.writing=false; c.busy=false; yjStartDoc_(c.di,'見比べている間に定期薬が変わりました（何も書いていません）。今の定期薬で確認表を作り直したので、もう一度見比べてください'); }
      return;
    }
    if(r&&r.unknown){ x.status='unsure'; if(yjSt&&yjSt.cur===c){ yjSt.cur=null; yjSt.phase='queue'; } return; }
    c.msg='反映できませんでした: '+String((r&&r.error)||'不明な応答');
  }).catch(function(e){
    if(dg!==devGen) return;
    var m=String(e&&e.message||e);
    /* ★書き込みは再試行しない。届いたか分からない時は確かめ中にする */
    if(mcNoWrite_(m)){ c.msg=(/不明なaction/.test(m)?('まだ反映できません。'+RM_SRV_OLD):'反映できませんでした（'+rmErrWords_(m,'定期薬の反映')+'）')+'（何も書いていません）'; return; }
    x.status='unsure'; if(yjSt&&yjSt.cur===c){ yjSt.cur=null; yjSt.phase='queue'; }
  });
  }).then(function(){ c.busy=false; c.writing=false; if(yjSt) yjPaint_(); });
}

/* ═══════════ まとめて反映（半自動・2026-11-04 代表者の決定）═══════════
   振り分けで進めた時に、裏で1人ずつ定期薬を読み、確認表と同じ組み立て（yjBuild_）で行を作る。YakujoCalc.bulkCheck が
   「人が確かめる所が何も無い」とした方だけを一覧の上にまとめ、違い（変える・足す・残す）を見て、1回の確認で順に反映する。
   それ以外の方は、今までどおり1人ずつの確認表で確かめる（理由を一覧に出す）。
   ★送る形・受け口・守りは1人ずつの反映と同じ（yjBody_・medCand 'apply'・ログインの証明・書き込みは再試行しない・届いたか分からない時は確かめ中）
   ★見比べた後に定期薬が変わっていた・同じ調剤日から反映済みだった方は、何も書かずに1人ずつへ回す
   ★読んだ定期薬・行はメモリ（yjSt.docs[i].pre）にだけ置き、閉じたら捨てる。振り分けに戻ったら読み直す（yjSt.bulkGen）。現場用に変わったら devGen で捨てる */
function yjPreload_(){
  var S=yjSt; if(!S) return;
  var bg=++S.bulkGen, dg=devGen, list=[];
  S.bulkMsg='';
  S.docs.forEach(function(x,i){ x.pre=null; if(!x.out&&!x.status&&x.pick) list.push(i); });
  var dupPick={};
  S.docs.forEach(function(x){ if(!x.out&&x.pick) dupPick[String(x.pick)]=(dupPick[String(x.pick)]||0)+1; });
  S.preTotal=list.length; S.preDone=0;
  var alive=function(){ return yjSt===S&&S.bulkGen===bg&&dg===devGen; };
  /* ★描き直すのは一覧を見ている時だけ（1人ずつの確認表で打っている途中の行を消さない・反証レビューの指摘 2026-11-04） */
  if(S.phase==='queue') yjPaint_();
  var next=function(){
    if(!alive()) return;
    if(!list.length){ if(S.phase==='queue') yjPaint_(); return; }
    var i=list.shift(), x=S.docs[i], w=yjWho_(x.pick);
    var done=function(){ if(!alive()) return; S.preDone++; if(S.phase==='queue') yjPaint_(); next(); };
    if(!w||x.status){ x.pre={st:'ng', why:['名簿の方を確かめられません']}; done(); return; }
    var dates=YakujoCalc.findDates(x.d), lab=(dates&&dates.labeled)||[];
    var cur={di:i, id:String(w.id), name:w.name, room:w.room||'', rec:null, before:'', rows:[], dates:dates,
      date:lab.length===1?String(lab[0]):'', importDay:false};
    x.pre={st:'busy'};
    Promise.all([apiGetRetry({action:'getResident',id:cur.id},25000), yjYakka_()]).then(function(r){
      if(!alive()) return;
      var rec=(r[0]&&r[0].record)||r[0];
      if(!rec||String(rec.id)!==cur.id||mcNorm_(rec.name)!==mcNorm_(cur.name)) throw new Error('この方の記録を読めませんでした');
      cur.rec=rec; cur.before=String(rec.medsRegular==null?'':rec.medsRegular).replace(/\r\n?/g,'\n');
      yjBuild_(cur, x.d, r[1]);
      /* 入居者マスタGASの版（server）は反映する時に確かめる（ここでは判定に入れない） */
      var arg={autoId:x.a&&x.a.id, pickId:x.pick, id:cur.id, dates:dates, today:todayISO(), rows:cur.rows,
        current:cur.before, server:'ok', lastChange:cur.lastChange, sameDay:cur.sameDay, doc:x.d, yjOf:cur.yjOf||null, plan:cur.plan||null};
      var bc=YakujoCalc.bulkCheck(arg);
      /* 同じ方の書類が2枚以上ある時は、どちらが新しいかを人が決める（古い方を先に書かない・反証レビュー 2026-11-05 指摘2） */
      if(dupPick[String(x.pick)]>1&&(bc.ok||bc.none)){ bc.ok=false; bc.none=false; bc.why=['同じ方の書類が '+dupPick[String(x.pick)]+' 枚あります（新しい方を1人ずつで確かめてください）']; }
      x.pre={st:bc.ok?'ok':(bc.none?'none':'ng'), cur:cur, bc:bc, on:true, why:bc.why, arg:arg, leftAct:{}};
    }).catch(function(e){
      if(!alive()) return;
      x.pre={st:'ng', why:['定期薬を読めませんでした（'+rmErrWords_(e,'定期薬の読み込み')+'）']};
    }).then(done);
  };
  next();
}
function yjBulkLists_(){
  var S=yjSt, ok=[], none=[];
  if(S) S.docs.forEach(function(x,i){ if(x.out||x.status||!x.pre) return; if(x.pre.st==='ok') ok.push(i); else if(x.pre.st==='none') none.push(i); });
  return {ok:ok, none:none};
}
function yjBulkHtml_(){
  var S=yjSt, L=yjBulkLists_(), busy=S.preDone<S.preTotal, h='';
  if(!L.ok.length&&!L.none.length&&!busy&&!S.bulkMsg) return '';
  h+='<section class="yj-bulk" aria-labelledby="yjBulkH"><h3 class="yj-h3" id="yjBulkH">まとめて反映できる方</h3>'+
    '<p class="yj-sub">名簿の1人に氏名が一字一致し、調剤日が1つに決まり、⚠ の行が無い書類です。'+
    '下の違いを見て、まとめて反映できます（書類に無い今の薬は残します。消す薬はチェックを付けてください。全部を書類どおりにする方は、チェックを外して1人ずつ開き「すべて入れ替え」を押してください）。違いを原本と見比べたい方は、チェックを外して下の一覧から1人ずつ確かめてください。</p>';
  if(busy) h+='<p class="yj-sub" role="status">まとめて反映できるかを調べています…（'+S.preDone+' / '+S.preTotal+'件）</p>';
  L.ok.forEach(function(i){
    var x=S.docs[i], p=x.pre, c=p.cur;
    h+='<div class="yj-brow"><label class="yj-chk"><input type="checkbox" data-yjbulk="'+i+'"'+(p.on?' checked':'')+(S.bulkBusy?' disabled':'')+'> '+
      '<span><b>書類'+x.d.no+'</b>　'+esc((c.room?c.room+' ':'')+c.name)+' 様（調剤日 '+esc(fmtJDate(p.bc.date))+'）</span></label><ul class="yj-blist">';
    p.bc.rows.forEach(function(r){
      if(r.kind==='change'&&r.action==='change'&&r.line&&r.line!==r.cur) h+='<li><span class="mh-tag">変える</span> '+esc(r.cur)+' → <b>'+esc(r.line)+'</b></li>';
      else if(r.kind==='add'&&r.action==='add'&&r.line) h+='<li><span class="mh-tag">足す</span> <b>'+esc(r.line)+'</b></li>';
    });
    (p.bc.lefts||[]).forEach(function(l){
      var on=l.action==='stop';
      h+='<li><label class="yj-chk'+(on?' yj-warn':'')+'"><input type="checkbox" data-yjbleft="'+i+':'+l.k+'"'+(on?' checked':'')+(S.bulkBusy||(p.bc.older&&!on)?' disabled':'')+'> '+
        '<span class="mh-tag">'+(on?'消す':'残す')+'</span> '+(on?'<s>'+esc(l.cur)+'</s>':esc(l.cur))+'</label></li>';
    });
    if(p.bc.plan&&p.bc.plan.mode==='replace') h+='<li class="yj-sub">かかりつけ病院（'+esc(p.bc.plan.clinic)+'）の書類です。書類に無い今の薬は残します（消す薬はチェックを付けてください）</li>';
    if(p.bc.kept) h+='<li class="yj-sub">書類に無い今の薬 '+p.bc.kept+' 行は残します</li>';
    if(p.bc.older) h+='<li class="yj-warn">⚠ 調剤日は、定期薬の最後の変更（'+esc(fmtJDate(p.bc.older))+'）より前です'+(p.bc.lefts&&p.bc.lefts.length?'（古い書類のため、ここでは消せません。消す時は1人ずつで確かめてください）':'')+'</li>';
    if(p.bc.skipped&&p.bc.skipped.length) h+='<li class="yj-sub">書類にあって定期薬に入れない薬（外用・頓服など）：'+p.bc.skipped.map(esc).join('・')+'</li>';
    h+='</ul></div>';
  });
  if(L.none.length) h+='<div class="yj-brow yj-sub">変更なし（書かずに終わりにします）：'+L.none.map(function(i){ var x=S.docs[i], sk=x.pre.bc&&x.pre.bc.skipped||[]; return '書類'+x.d.no+' '+esc(x.pre.cur.name)+' 様'+(sk.length?'（定期薬に入れない薬：'+sk.map(esc).join('・')+'）':''); }).join('・')+'</div>';
  /* 変更なしの書類でも、書類に無い今の薬（先発と後発の重なりなど）を一覧で消せる（チェックを付けると「まとめて反映できる方」へ移る・反証レビュー 2026-11-10 指摘3） */
  L.none.forEach(function(i){
    var x=S.docs[i], p=x.pre, ls=p.bc&&p.bc.lefts||[];
    if(!ls.length) return;
    h+='<div class="yj-brow"><span class="yj-sub">書類'+x.d.no+'　'+esc(x.pre.cur.name)+' 様の、書類に無い今の薬（消す薬にチェック）</span><ul class="yj-blist">'+
      ls.map(function(l){ return '<li><label class="yj-chk"><input type="checkbox" data-yjbleft="'+i+':'+l.k+'"'+(S.bulkBusy||p.bc.older?' disabled':'')+'> <span class="mh-tag">残す</span> '+esc(l.cur)+'</label></li>'; }).join('')+'</ul></div>';
  });
  var n=L.ok.filter(function(i){ return S.docs[i].pre.on; }).length, can=(n||L.none.length)&&!busy&&!S.bulkBusy&&S.server==='ok';
  if(S.bulkMsg) h+='<p class="mc-msg" role="status">'+esc(S.bulkMsg)+'</p>';
  if(L.ok.length||L.none.length){
    h+='<div class="yj-actions"><button type="button" class="btn btn-pri" id="yjBulkGo"'+(can?'':' disabled')+'>'+
      (n?'チェックした '+n+' 人をまとめて反映':'変更なしの書類を終わりにする')+(n&&L.none.length?'（変更なし '+L.none.length+' 件も終わりにします）':'')+'</button>'+
      (S.server!=='ok'&&!S.bulkBusy?'<span class="yj-sub">入居者マスタの受け口を確かめられないため、まだ反映できません</span>':'')+'</div>';
  }
  return h+'</section>';
}
async function yjBulkApply_(){
  var S=yjSt; if(!S||S.bulkBusy||S.cur||S.phase!=='queue') return;
  if(S.preDone<S.preTotal) return;
  if(S.server!=='ok'){ S.bulkMsg='入居者マスタの受け口を確かめられないため、まとめて反映できません（何も書いていません）'; yjPaint_(); return; }
  if(($('sc-edit')&&$('sc-edit').classList.contains('on'))||($('mBulk')&&$('mBulk').classList.contains('on'))){
    S.bulkMsg='編集画面・一括編集を閉じてから反映してください'; yjPaint_(); return; }
  var L=yjBulkLists_(), ok=L.ok.filter(function(i){ return S.docs[i].pre.on; }), none=L.none;
  if(!ok.length&&!none.length) return;
  var lines=ok.map(function(i){ var p=S.docs[i].pre, j=p.bc.judged; return '・'+p.cur.name+' 様　変える '+j.counts.change+'行・足す '+j.counts.add+'行'+(j.counts.stop?'・消す '+j.counts.stop+'行（'+p.bc.rows.filter(function(r){ return r.kind==='left'&&r.action==='stop'; }).map(function(r){ return YakujoCalc.lineName(r.cur); }).join('・')+'）':'')+(p.bc.kept?'・残す '+p.bc.kept+'行':'')+(p.bc.older?'・⚠ 調剤日が定期薬の最後の変更（'+fmtJDate(p.bc.older)+'）より前':''); });
  var nStop=ok.reduce(function(a,i){ return a+S.docs[i].pre.bc.judged.counts.stop; },0);
  var dg0=devGen, bg0=S.bulkGen, pre0=ok.concat(none).map(function(i){ return S.docs[i].pre; });
  if(!(await SUDialog.confirm((ok.length?'次の '+ok.length+' 人の「薬剤情報（定期）」を、一覧のとおりに書き換えます。\n'+lines.join('\n')+'\n\n':'')+
    (nStop?'消す薬が '+nStop+' 行あります。書類どおりで、飲んでいる薬を消していないことを確かめてください（取りこぼすと飲んでいる薬がマスタから消えます）。\n\n':'')+
    (none.length?'変更なしの '+none.length+' 件は、書かずに終わりにします。\n\n':'')+
    (ok.length?'ほかの端末でこの方々の編集画面・一括編集を開いている場合は、先に閉じてください。\n':'')+'よろしいですか？'))) return;
  /* 窓の間に端末の用途・調べ直し・一覧が変わった時は書かない（調べた時の判定のまま送らない・二重の反映にしない）（画面の中の窓・2026-11-13・仮置き） */
  if(dg0!==devGen||yjSt!==S||S.bulkBusy||S.cur||S.phase!=='queue'||S.bulkGen!==bg0||ok.concat(none).some(function(i,k){ return S.docs[i].pre!==pre0[k]; })) return;
  none.forEach(function(i){ S.docs[i].status='none'; });
  if(!ok.length){ S.bulkMsg='変更なしの '+none.length+' 件を終わりにしました'; yjPaint_(); return; }
  var dg=devGen, res={done:0, already:0, back:0, unsure:0}, stopAll='', ids={};
  S.bulkBusy=true; S.bulkMsg='まとめて反映しています…（0 / '+ok.length+'人）'; yjPaint_();
  var live=function(){ return dg===devGen&&yjSt===S; };
  var step=function(k){
    if(!live()||k>=ok.length||stopAll) return Promise.resolve();
    var i=ok[k], x=S.docs[i], p=x.pre, c=p.cur, j=p.bc.judged;
    var body=yjBody_(c, x, j, p.bc.date, p.bc.rows, 'まとめて反映');
    var met=yjMetOk_()?YakujoCalc.metricOf({autoId:x.a&&x.a.id, pickId:x.pick, rows:p.bc.rows, manual:x.d.manual}):null;
    var fix=yjFixOf_(x, c, p.bc.rows);
    var back=function(why){ x.pre={st:'ng', why:[why]}; res.back++; };
    return rmAccessToken_()['catch'](function(){ return ''; }).then(function(at){
      if(!live()) return;
      if(!at){ stopAll='ログインし直してから反映してください'; return; }
      body.accessToken=at;
      return apiPostRaw(body,40000).then(function(r){
        if(!live()) return;
        if(r&&r.unverified){ stopAll='ログインを確かめられませんでした。ログインし直してください'; return; }
        if(r&&r.ok===true){ if(fullMap&&fullMap[c.id]) fullMap[c.id].medsRegular=j.after; x.status='done'; res.done++; ids[c.id]=1; yjFixSend_(fix); yjMetAdd_(met); return; }
        if(r&&r.already){ x.status='done'; res.already++; return; }
        if(r&&r.sameDay){ back('同じ調剤日の薬情から既に反映していました（何も書いていません）。1人ずつ確かめてください'); return; }
        if(r&&r.conflict){ back('調べた後に定期薬が変わっていました（何も書いていません）。1人ずつ確かめてください'); return; }
        /* ★届いたか分からない時は確かめ中にし、残りの方へは送らない（全体の不調なら確かめる件数を増やさない・2026-11-04） */
        if(r&&r.unknown){ x.status='unsure'; res.unsure++; stopAll='反映できたか確かめられない方がいます'; return; }
        back('反映できませんでした（'+String((r&&r.error)||'不明な応答')+'）。1人ずつ確かめてください');
      }).catch(function(e){
        if(!live()) return;
        var m=String(e&&e.message||e);
        /* ★書き込みは再試行しない。書いていないと分かる時は止める（残りも同じ理由で書けないため）。届いたか分からない時は確かめ中 */
        if(mcNoWrite_(m)){ stopAll=/不明なaction/.test(m)?('まだ反映できません。'+RM_SRV_OLD):'反映できませんでした（'+rmErrWords_(m,'定期薬の反映')+'）'; return; }
        x.status='unsure'; res.unsure++; stopAll='反映できたか確かめられない方がいます';
      });
    }).then(function(){
      if(!live()) return;
      S.bulkMsg='まとめて反映しています…（'+(k+1)+' / '+ok.length+'人）'; yjPaint_();
      return step(k+1);
    });
  };
  step(0).then(function(){
    if(!live()) return;
    S.bulkBusy=false;
    S.bulkMsg='まとめて反映：反映 '+res.done+'人'+(res.already?'・既に反映されていた方 '+res.already+'人':'')+(res.back?'・1人ずつに回した方 '+res.back+'人':'')+(res.unsure?'・反映できたか確かめ中 '+res.unsure+'人（その方の定期薬と変更履歴を確かめてください）':'')+
      (none.length?'・変更なし '+none.length+'件':'')+(stopAll?'。途中で止めました：'+stopAll+'（残りの方は何も書いていません）':'');
    if(res.done){
      toast('✅ '+res.done+' 人の定期薬を書き換えました（変更履歴にも残りました）');
      if(curResident&&ids[String(curResident.id)]&&$('sc-view')&&$('sc-view').classList.contains('on')) openResident(String(curResident.id));
      refreshRoster();
      yrAfterApply_();   /* 見直し待ちの一覧とメニューの札の数を読み直す（2026-11-11 反証レビューの指摘1） */
    }
    yjPaint_();
  });
}

/* ── 描く ── */
function yjPaint_(){
  var S=yjSt, box=$('yjBody'); if(!box) return;
  if(!S){ box.innerHTML=''; return; }
  /* ★描き直しの前後で、焦点（id か data-yj* の印で探し直す）とスクロールの位置を戻す（印1つごとに先頭へ飛ばない） */
  var ae=document.activeElement, fsel='';
  if(ae&&box.contains(ae)){
    if(ae.id) fsel='#'+ae.id;
    else ['data-yjline','data-yjact','data-yjchk','data-yjpick','data-yjout','data-yjdoc','data-yjbulk','data-yjbleft'].some(function(a){ var v=ae.getAttribute(a); if(v!=null){ fsel='['+a+'="'+v+'"]'; return true; } return false; });
  }
  var pg=box.querySelector('.yj-pages'), keepPg=pg?pg.scrollTop:0, keepBody=box.scrollTop;
  var h='';
  if(S.server==='old') h+='<p class="yj-stop">まだ反映はできません（読み込み・振り分け・確認表は見られます）。'+RM_SRV_OLD+'。</p>';
  else if(S.server==='ng') h+='<p class="yj-warn">⚠ 入居者マスタの Google の受け口に届きません。少し待って開き直してください。</p>';
  if(S.phase==='open'){
    h+='<p class="yj-lead">事務所の Mac の「薬情よみとり」で作った結果のファイル（薬情よみとり_日付.json）を選んでください。'+
      'ファイルはこの画面の中だけで読み、端末にもサーバーにも保存しません（閉じると消えます）。</p>'+
      '<label class="yj-file">📂 結果のファイルを選ぶ <input type="file" id="yjFile" accept=".json,application/json"></label>';
    if(S.msg) h+='<p class="mc-msg" role="status">'+esc(S.msg)+'</p>';
  }
  else if(S.phase==='assign') h+=yjAssignHtml_();
  else if(S.phase==='queue') h+=yjQueueHtml_();
  else if(S.phase==='work'&&S.cur) h+=yjWorkHtml_();
  box.innerHTML=h;
  var pg2=box.querySelector('.yj-pages'); if(pg2) pg2.scrollTop=keepPg;
  box.scrollTop=keepBody;
  if(fsel){ try{ var f=box.querySelector(fsel); if(f&&!f.disabled) f.focus({preventScroll:true}); }catch(e){} }
  /* 手で入れる印の書類は、読み込めたら手で入れる欄に焦点を置く（1回だけ・2026-12-06 本人指示） */
  if(S.phase==='work'&&S.cur&&S.cur.focusTyped&&S.cur.loaded&&!S.cur.busy){
    S.cur.focusTyped=false;
    try{ var ty=$('yjTyped'); if(ty&&!ty.disabled){ ty.focus({preventScroll:true}); ty.scrollIntoView({block:'nearest'}); } }catch(e){}
  }
}
function yjWire_(){
  var ob=$('yjOpen'), m=$('mYakujo');
  if(ob) ob.addEventListener('click', yjOpen_);
  if(!m) return;
  m.addEventListener('keydown',function(e){
    if(e.isComposing||e.keyCode===229) return;   /* 変換中の Esc は変換の取り消し（窓は閉じない） */
    if(e.key==='Escape'){ yjClose_(); return; }
    if(e.key==='Tab'){
      var f=Array.prototype.filter.call(m.querySelectorAll('button,select,input,textarea,[tabindex]'),function(x){ return !x.disabled&&x.offsetParent!==null&&x.tabIndex>=0; });
      if(!f.length) return;
      if(e.shiftKey&&document.activeElement===f[0]){ e.preventDefault(); f[f.length-1].focus(); }
      else if(!e.shiftKey&&document.activeElement===f[f.length-1]){ e.preventDefault(); f[0].focus(); }
    }
  });
  m.addEventListener('click',async function(e){
    var t=e.target; if(!t||!t.closest||!yjSt) return;
    if(t.id==='yjClose'){ yjClose_(); return; }
    if(t.id==='yjGo'){ yjSt.phase='queue'; yjPaint_(); yjPreload_(); return; }
    if(t.id==='yjBack'){ if(yjSt.bulkBusy) return; yjSt.bulkGen++; yjSt.docs.forEach(function(x){ x.pre=null; }); yjSt.preTotal=0; yjSt.preDone=0; yjSt.bulkMsg=''; yjSt.phase='assign'; yjPaint_(); return; }
    if(t.id==='yjBulkGo'){ yjBulkApply_(); return; }
    if(t.id==='yjApply'){ yjApply_(); return; }
    if(t.id==='yjAll'&&yjSt.cur&&yjSt.cur.loaded&&!yjSt.cur.busy){
      var ca=yjSt.cur, la=ca.rows.filter(function(r){ return r.kind==='left'; });
      var undo=la.length&&la.every(function(r){ return r.action==='stop'; })&&la.some(function(r){ return r.byAll; });
      if(!undo&&!(await SUDialog.confirm(ca.name+' 様の今の定期薬のうち、書類に無い次の '+la.length+' 行を、すべて「中止」にします。\n'+la.map(function(r){ return '・'+YakujoCalc.lineName(r.cur); }).join('\n')+'\n\nほかの医療機関の薬・頓服の扱いの薬が入っていないか確かめてください。残す薬は、この後に「残す」へ選び直せます。よろしいですか？'))) return;
      if(!yjSt||yjSt.cur!==ca||!ca.loaded||ca.busy) return;   /* 窓の間に確認表が変わった時は当てない（画面の中の窓・2026-11-13・仮置き） */
      ca.rows=YakujoCalc.replaceAll(ca.rows, !undo); ca.dupChecked=false; ca.touched=true; yjPaint_(); return; }
    var twb=t.closest('[data-yjtwin]'); if(twb&&yjSt.cur&&yjSt.cur.loaded&&!yjSt.cur.busy){
      var cw=yjSt.cur, ra=cw.rows[+twb.getAttribute('data-yjtwin')], rl=ra&&ra.twin!=null?cw.rows[ra.twin]:null;
      if(ra&&rl&&rl.kind==='left'){
        /* 今の行を中止にし、足す行の知らせを「置き換えます」に替えて、もう一度確かめを求める（知らせは消さない・反証レビュー 2026-11-10 指摘1） */
        rl.action='stop'; rl.line=rl.cur; delete rl.byAll; rl.byTwin=+twb.getAttribute('data-yjtwin'); rl.checked=false;
        ra.warns=ra.warns.map(function(w){ return w===ra.twinWarn?'今の定期薬の「'+YakujoCalc.lineName(rl.cur)+'」を中止にして、この行に置き換えます。原本と見比べてください':w; });
        ra.checked=false; cw.dupChecked=false; cw.touched=true; }
      yjPaint_(); return; }
    if((t.id==='yjTypedGo'||t.id==='yjUseOcr')&&yjSt.cur&&yjSt.cur.loaded&&!yjSt.cur.busy&&!yjSt.cur.writing){
      var ch=yjSt.cur, ta=$('yjTyped');
      if(ta) ch.typedText=String(ta.value||'');
      if(t.id==='yjTypedGo'&&!YakujoCalc.typedRows(ch.typedText,{prnRe:MED_PRN_RE}).length){ ch.msg='手で入れる薬の行がありません（原本を見て、1行に1剤ずつ入れてください）'; yjPaint_(); return; }
      /* 確認表で直した行・付けた印があれば、作り直す前に確かめる（黙って捨てない・2026-12-06 本人指示） */
      if(ch.mode!=='ask'&&ch.tblSig!=null&&yjTblSig_(ch)!==ch.tblSig){
        if(!(await SUDialog.confirm('確認表で直した行・付けた印は消えます。'+(t.id==='yjTypedGo'?'手で入れた行で':'読み取った行で')+'確認表を作り直してよいですか？'))) return;
        if(!yjSt||yjSt.cur!==ch||!ch.loaded||ch.busy||ch.writing) return;   /* 窓の間に確認表が変わった・反映が始まった時は作り直さない */
        if(ta&&$('yjTyped')) ch.typedText=String($('yjTyped').value||'');
      }
      ch.mode=t.id==='yjTypedGo'?'typed':'ocr'; ch.msg=''; ch.stale=false;
      yjBuild_(ch, yjSt.docs[ch.di].d, ch.items);
      ch.touched=true; yjPaint_(); return; }
    if(t.id==='yjRetry'&&yjSt.cur&&!yjSt.cur.busy){ yjStartDoc_(yjSt.cur.di); return; }
    if(t.id==='yjNone'&&yjSt.cur&&!yjSt.cur.writing){ yjSt.docs[yjSt.cur.di].status='none'; yjSt.cur=null; yjGen++; yjSt.phase='queue'; yjPaint_(); return; }
    if(t.id==='yjQueue'&&yjSt.cur&&!yjSt.cur.writing){
      var qc0=yjSt.cur;
      if(yjDirty_()&&!(await SUDialog.confirm('確認表の印・直した行は保存されていません。一覧に戻ってよいですか？'))) return;
      if(!yjSt||yjSt.cur!==qc0||qc0.writing) return;   /* 窓の間に確認表が変わった・反映が始まった時は戻らない（画面の中の窓・2026-11-13・仮置き） */
      yjSt.cur=null; yjGen++; yjSt.phase='queue'; yjPaint_(); return; }
    var dbn=t.closest('[data-yjdoc]'); if(dbn){ yjStartDoc_(+dbn.getAttribute('data-yjdoc')); return; }
  });
  /* 行を打っている間は描き直さない（打っている欄が消えないように）。打ち始めたら「反映する」はすぐ止める */
  m.addEventListener('input',function(e){
    var t=e.target, c=yjSt&&yjSt.cur; if(!t||!c||!c.loaded||c.busy) return;
    if(t.id==='yjTyped'){ c.typedText=String(t.value||''); c.touched=true;
      /* 確認表を作った後に欄を直したら、作り直すまで「反映する」を止める（直す前の表で書かないように・反証レビュー 2026-12-06 指摘1） */
      /* 読み取った行で確かめている時は欄を使わないので止めない（止めを外すボタンが無いため・差分レビュー 2026-12-06） */
      if(c.mode==='typed'){ c.stale=true; var sb=$('yjApply'); if(sb) sb.disabled=true; var sn=$('yjTypedStale'); if(sn) sn.hidden=false; }
      return; }
    if(t.getAttribute('data-yjline')!=null){ c.touched=true; var ab=$('yjApply'); if(ab) ab.disabled=true; }
  });
  m.addEventListener('change',function(e){
    var t=e.target; if(!t||!yjSt) return;
    if(t.id==='yjFile'){ yjReadFile_(t.files&&t.files[0]); return; }
    var pk=t.getAttribute('data-yjpick'); if(pk!=null){ var dx=yjSt.docs[+pk]; if(dx&&!dx.status){ dx.pick=t.value; dx.guess=false; } yjPaint_(); return; }
    var bl=t.getAttribute('data-yjbleft'); if(bl!=null){ var bp=bl.split(':'), dl=yjSt.docs[+bp[0]], pl=dl&&dl.pre;
      if(pl&&pl.arg&&(pl.st==='ok'||pl.st==='none')&&!yjSt.bulkBusy&&!dl.status){
        pl.leftAct[+bp[1]]=t.checked?'stop':'keep';
        var nb=YakujoCalc.bulkCheck(Object.assign({}, pl.arg, {leftAct:pl.leftAct}));
        pl.bc=nb; pl.why=nb.why; pl.st=nb.ok?'ok':(nb.none?'none':'ng');
      }
      yjPaint_(); return; }
    var bk=t.getAttribute('data-yjbulk'); if(bk!=null){ var db=yjSt.docs[+bk]; if(db&&db.pre&&db.pre.st==='ok'&&!yjSt.bulkBusy) db.pre.on=!!t.checked; yjPaint_(); return; }
    var ou=t.getAttribute('data-yjout'); if(ou!=null){ var dy=yjSt.docs[+ou]; if(dy&&!dy.status&&!dy.d.error) dy.out=!!t.checked; yjPaint_(); return; }
    var c=yjSt.cur; if(!c||!c.loaded||c.busy) return;
    if(t.id==='yjDate'){ c.importDay=(t.value==='__import__'); c.date=c.importDay?'':t.value; yjSameDay_(c); c.oldChecked=false; c.ack=false; c.dateChecked=false; c.touched=true; yjPaint_(); return; }
    if(t.id==='yjId'){ c.identity=!!t.checked; c.touched=true; yjPaint_(); return; }
    if(t.id==='yjOld'){ c.oldChecked=!!t.checked; yjPaint_(); return; }
    if(t.id==='yjAck'){ c.ack=!!t.checked; yjPaint_(); return; }
    if(t.id==='yjDup'){ c.dupChecked=!!t.checked; yjPaint_(); return; }
    if(t.id==='yjDateOk'){ c.dateChecked=!!t.checked; c.touched=true; yjPaint_(); return; }
    var ak=t.getAttribute('data-yjact'); if(ak!=null){ var r=c.rows[+ak]; if(r){ r.action=t.value; r.checked=false; c.dupChecked=false; c.touched=true;
      /* 書類に無い今の行は、選び直したら直した行を今の行に戻す（「直す」は今の行から書き始める）。すべて入れ替えの印も外す */
      if(r.kind==='left'){ r.line=r.cur; delete r.byAll; r.warns=r.warns.filter(function(w){ return w.indexOf('手で直した行')<0&&w.indexOf('与薬チェック')<0; });
        /* 置き換えで中止にした今の行を選び直したら、結んだ足す行の知らせを元に戻し、確かめを外す（両方残るのを黙って通さない・指摘1） */
        if(r.byTwin!=null){ var ta=c.rows[r.byTwin]; if(ta&&ta.twinWarn){ ta.warns=ta.warns.filter(function(w){ return w.indexOf('この行に置き換えます')<0; }); if(ta.warns.indexOf(ta.twinWarn)<0) ta.warns.push(ta.twinWarn); ta.checked=false; } delete r.byTwin; } }
      /* 置き換えた足す行を「足さない」にしたら、結んだ今の行の中止を外して選ぶ前に戻す（両方とも消えるのを防ぐ・指摘2） */
      if(r.kind==='add'){ var tk=+ak; c.rows.forEach(function(x){ if(x.kind==='left'&&x.byTwin===tk&&r.action!=='add'){ x.action=''; x.line=x.cur; delete x.byTwin; x.checked=false; } });
        if(r.action==='add'&&r.twinWarn){ r.warns=r.warns.filter(function(w){ return w.indexOf('この行に置き換えます')<0; }); if(!c.rows.some(function(x){ return x.byTwin===tk; })&&r.warns.indexOf(r.twinWarn)<0) r.warns.push(r.twinWarn); } } } yjPaint_(); return; }
    var ck=t.getAttribute('data-yjchk'); if(ck!=null){ var r2=c.rows[+ck]; if(r2){ r2.checked=!!t.checked; c.touched=true; } yjPaint_(); return; }
    var ln=t.getAttribute('data-yjline'); if(ln!=null){
      /* 行を直したら、同じ規則で判定し直す（与薬チェックで読める形か）。確かめた印は外す */
      var r3=c.rows[+ln]; if(!r3) return;
      r3.line=String(t.value).replace(/[\r\n]+/g,' ').trim(); r3.checked=false; c.dupChecked=false; c.touched=true;
      r3.warns=r3.warns.filter(function(w){ return w.indexOf('与薬チェック')<0&&w.indexOf('手で直した行')<0; });
      var sw=yjSlotWarn_(r3.line); if(sw) r3.warns.push(sw);
      r3.warns.push('手で直した行です（原本と見比べてください）');
      setTimeout(function(){ if(yjSt&&yjSt.cur===c) yjPaint_(); },0); return;
    }
  });
}

