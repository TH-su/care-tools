/* A4縦1枚に収める。行数で決め打ちせず、実際の高さを測って収まるまで縮める。
   ★高さは「見出し＋（左右の表のうち高い方）＋脚注」で計算する。
     .bday-2col はスマホ幅だと1列になるが、印刷は必ず2列なので
     シート全体の高さを測ると縦積み分を二重に数えてしまう。
   ★行は nowrap なので、行の高さは列幅ではなく文字サイズだけで決まる。
     つまり画面幅が印刷幅と違っても、この見積りは印刷とずれない。 */
/* ═══ 誕生日一覧を刷る（2026-09-04 追加）═══
   ★刷る直前に必ず採寸し直す。描画時の1回だけだと、窓の幅を変えた後・別のタブを見ている間に
     再描画された後などに【未調整のまま】刷られる（食形態一覧は既に同じ備えをしている）。
   ★ボタンと ⌘/Ctrl+P の両方を通す。PCでは⌘/Ctrl+Pで刷る人が多い。 */
function bdayViewActive_(){
  var s=document.getElementById('bdaySheet');
  return !!(typeof curView!=='undefined' && curView==='bday' && s && s.offsetParent);
}
function bdayPrintGo_(){
  try{ if(bdayViewActive_()) fitBdaySheet(); }catch(e){}
  window.print();
}
window.addEventListener('beforeprint',function(){
  if(!bdayViewActive_()) return;
  try{ fitBdaySheet(); }catch(e){}
});
var BDAY_PRINT_H_PX = 277 * 96 / 25.4;   // A4縦297mm − 上下マージン10mm
var BDAY_PRINT_W_PX = 190 * 96 / 25.4;   // A4縦210mm − 左右マージン10mm
function fitBdaySheet(){
  var sheet=$('bdaySheet'); if(!sheet) return;
  /* ★一覧が非表示のときは測らない。非表示要素の offsetHeight は 0 になり、
     「収まった」と誤判定して12pxのまま固定され、警告も出なくなる。
     （詳細画面を開いている間に60秒ポーリングで再描画される経路が実在する） */
  if(!sheet.offsetParent) return;
  var tbls=sheet.querySelectorAll('.btbl');
  var cols=sheet.querySelectorAll('.bcol');       // 表タイトル＋表。高さはこちらで測る
  var hd=sheet.querySelector('.bday-hd'), ft=sheet.querySelector('.bday-ft');
  /* 計測対象（.bcol）が無いのに走ると tall=0 で「収まった」と誤判定するため、両方を要求する */
  if(!tbls.length||!cols.length) return;
  function measure(){
    var tall=0;
    for(var i=0;i<cols.length;i++) tall=Math.max(tall,cols[i].offsetHeight);
    /* ★書式不正の氏名行(.bday-bad)も印刷に出るので必ず数える。
       数え落とすと、縮小が上限ぎりぎりで止まったときにこの行だけ2枚目へ落ちる
       （しかも over=false なので警告も出ない）。.bday-warn は印刷に出ないので数えない。 */
    var bad=sheet.querySelector('.bday-bad');
    return (hd?hd.offsetHeight:0)+tall+(ft?ft.offsetHeight:0)+(bad?bad.offsetHeight+4:0)+16;
  }
  /* 表は内容ぴったりの幅なので、文字を大きくすると縦にも横にも育つ。
     幅（190mm）と高さ（277mm）の両方に収まる範囲で【いちばん大きい文字】を選び、
     用紙を使い切る。上限22pxは、少人数のときに文字が巨大になりすぎないための歯止め。
     下限7pxはこれ以下だと紙で読めないため、無理に縮めず警告に倒す。 */
  function width(){
    var w=0;
    for(var i=0;i<tbls.length;i++) w+=tbls[i].offsetWidth;
    /* gap は CSS 側と二重管理にしない（片方だけ変えると幅判定が無言でズレる） */
    var gapPx=0;
    try{ gapPx=parseFloat(getComputedStyle(sheet.querySelector('.bday-2col')).columnGap)||0; }catch(e){ gapPx=10; }
    return w+gapPx;
  }
  function apply(s){
    var p = s>=11 ? 3 : s>=9 ? 2 : s>=8 ? 1 : 0;   // 文字が大きいほど余白も広げて紙を埋める
    for(var i=0;i<tbls.length;i++){ tbls[i].style.fontSize=s+'px'; }
    sheet.style.setProperty('--bpad', p+'px');
    /* 見出しの大小は必ず「☆誕生日一覧☆ ＞ 誕生日順/年齢順 ＞ 本文」の順にする。
       表タイトルだけを本文比で拡大すると、人数が少ない時に表題より大きくなり、
       紙を見た人が主題を取り違える。全部を本文比で連動させて順序を保証する。 */
    sheet.style.setProperty('--btitle', Math.round(s*1.7)+'px');
    sheet.style.setProperty('--bhd1',   Math.round(s*2.1)+'px');
    sheet.style.setProperty('--bhd2',   Math.round(s*1.4)+'px');
  }
  /* ★幅は 6px の安全余裕を引く。offsetWidth は整数丸めで、罫線の外周分も
     完全には含まれない。1pxでも超えると紙では左右が切れ、しかも縦の溢れと違って
     2枚目に出ないため情報が失われる（気づけない）。 */
  /* 高さにも安全余裕を置く（幅と同じ考え方）。境目ぴったりだと、端末の行の丸め方が
     1px違うだけで最終行が2枚目へ落ちる。8px＝約2mm。 */
  function tooTall(){ return measure()>BDAY_PRINT_H_PX-8; }
  function tooWide(){ return width()>BDAY_PRINT_W_PX-6; }
  function fits(){ return !tooTall() && !tooWide(); }
  /* --bpad は s に対し単調非増加、--btitle は単調非減少なので fits() は s について単調。
     よって二分探索でよい（0.25刻みの線形走査だと1打鍵あたり最大61回の強制レイアウトになる）。 */
  var MAX=22, MIN=7, STEP=0.25;
  var lo=0, hi=Math.round((MAX-MIN)/STEP);      // 0=MIN … hi=MAX
  var sizeOf=function(k){ return Math.round((MIN+k*STEP)*100)/100; };
  apply(sizeOf(lo));
  if(fits()){
    while(lo<hi){
      var mid=Math.ceil((lo+hi)/2);
      apply(sizeOf(mid));
      if(fits()) lo=mid; else hi=mid-1;
    }
  }
  var size=sizeOf(lo);
  apply(size);
  /* それでも収まらない時は黙って溢れさせない。画面にだけ理由を出す（印刷物には出さない）。 */
  var over=!fits(), wide=tooWide();
  var warn=sheet.querySelector('.bday-warn');
  if(over&&!warn){
    warn=document.createElement('div'); warn.className='bday-warn';
    /* 原因（縦＝人数が多い／横＝氏名が長い）で対処が違うので文言を分ける */
    warn.textContent = wide
      ? '⚠️ お名前の長い方がいるため、A4縦1枚の幅に収まりません。この方の氏名表記をご確認ください（紙では左右が切れます）。'
      : '⚠️ 人数が多く、この文字サイズではA4縦1枚に収まりません。上の「在籍／退去」で絞り込むか、2枚に分けて印刷してください。';
    sheet.insertBefore(warn,sheet.firstChild);
  }else if(!over&&warn){ warn.parentNode.removeChild(warn); }
}

/* ═══════════ 個人フル取得・表示（都度取得・キャッシュしない） ═══════════ */
/* ═══════════ 帳票ビュー（CM表・介護度別）2026-09-04 指示 ═══════════
   Googleスプレッドシート「入居者情報」の【現入居者家族CM表】【介護度別表】と同じ見た目にする。
   ★どちらも【在籍者のみ・五十音順】（管理者指示）。絞り込みチップには従わない。
     従うと端末ごとに保存された設定で人数が変わり、同じ帳票なのに紙が変わる（誕生日一覧と同じ轍）。
   ★書かない。この2ビューはマスタを1バイトも更新しない（読み取り専用）。
   ★居宅・CM・電話・入居日は【共有名簿(getRoster)には無い】項目なので getBulk から取る。
     入居日順タブ(admEnsure)と同じ出どころだが、あちらは入居日しか持たないため別に持つ。 */
var bkRows=null, bkLoading=false, bkErr='';
/* 控えが古くなった印（2026-09-26 認定期限タブ用）。1人ずつ・一括編集の保存が通るたびに立てる。
   ★控え（bkRows）そのものは捨てない＝CM表・介護度別など既存タブの取得回数は変えない。
   bkStaleSeq_ は印を立てた回数。取得を始めた時の値と比べ、保存【より後】に取れた控えの時だけ印を下ろす。 */
var bkStale_=false, bkStaleSeq_=0;
function bkEnsure(force){
  if(getDeviceRole()==='field') return;   /* ★現場端末では取りに行かない（2026-10-01） */
  if(bkLoading) return;
  if(bkRows&&!force) return;
  if(!rmOn_()){ bkErr='入居者マスタの接続先が入っていません。接続設定の「入居者マスタ・フェイスシート」にURLと合言葉を入れてください（画面下の「☁️ 同期設定」からも入れられます）'; paintShBars(); return; }
  var seq=bkStaleSeq_;
  /* ★出した時の世代。応答を待つ間に現場用へ切り替わったら（devGen が進む）、届いた応答は捨てる（2026-10-01） */
  var dg=devGen;
  bkLoading=true; bkErr=''; paintShBars();
  apiGet({action:'getBulk'},30000).then(function(d){
    if(dg!==devGen) return;   // 切り替え後に届いた応答（控えに入れない）
    var rows=(d&&d.rows)||[];
    /* ★空応答を成功として扱わない（全員が空欄の帳票を正しい結果として刷らせない） */
    if(!rows.length){ bkErr='取得できませんでした（0件）'; return; }
    bkRows=rows;
    if(seq===bkStaleSeq_) bkStale_=false;   /* 保存より後に取れた控え＝最新 */
  }).catch(function(){ if(dg!==devGen) return; bkErr='取得できませんでした（通信）'; })
    .then(function(){ if(dg!==devGen) return;   // 取得中の印は applyDeviceGuard が下ろし済み（新しい取得の印を消さない）
      bkLoading=false; paintShBars();
      if(curView==='cm'||curView==='lvl'||curView==='cert'||curView==='miss'||curView==='rev'||curView==='pho') renderRoster();
      admAfterBk_();   /* 入居日順タブは同じ控えから作る（2026-10-29） */
      try{ rcAfterBk_(); }catch(e){}   /* 記録の完成度の札と表（2026-12-17）。同意を読み直してから描き直す */
      /* 取得中に保存が通った時は、いま届いた控えは保存前のもの。認定期限を表示中なら1回だけ取り直す
         （失敗しただけの時は seq が同じなので取り直さない＝失敗の繰り返しで往復が止まらなくならない） */
      if(seq!==bkStaleSeq_) certEnsureFresh_(); });
}
/* 名簿の1件に、getBulk 側の項目を重ねた読み取り用の写しを返す（マスタは書き換えない） */
function bkOf(r){
  var o={id:r.id, name:r.name, kana:r.kana, room:r.room, careLevel:r.careLevel, active:r.active};
  if(bkRows){
    for(var i=0;i<bkRows.length;i++){
      var x=bkRows[i];
      if(x&&String(x.id)===String(r.id)){
        for(var k in x){ if(Object.prototype.hasOwnProperty.call(x,k)) o[k]=x[k]; }
        break;
      }
    }
  }
  return o;
}
/* ═══ 家族の見せ方（2026-09-07 管理者指示）═══
   ★この3つは resident-master.html と facesheet.html で【逐語同一】にすること。
     食い違うと、同じ方の詳細画面とフェイスシートで別の家族表示になる。
   ・2名以上いる時だけ番号を振る（1名の時に「(1)」だけ出ても意味がない）
   ・KP（キーパーソン）は氏名の直後に :KP。続柄より前に置く＝氏名とひと続きで読める
   ・番号は【家族の並び順】で固定する。緊急連絡先の列でも同じ番号を使うので、
     どの番号が誰かが2つの列をまたいで一致する（ここを別々に振ると誰の電話か分からなくなる） */
var FAM_MARKS='';   // 丸囲み数字は小さくて読めないので使わない。番号はすべて下の「(1)」の形（代表者の決定 2026-12-03）
function famNo(i, n){
  if(n<2) return '';
  return (i<FAM_MARKS.length? FAM_MARKS.charAt(i) : ('('+(i+1)+')'))+' ';
}
function famWho(f){
  if(!f) return '';
  var nm=String(f.name==null?'':f.name).trim();
  var rel=String(f.relation==null?'':f.relation).trim();
  /* ★氏名が空でも空文字を返さない。返すと家族列だけ欠番になり、電話・住所に残った
     同じ番号が【誰のものか分からなくなる】（番号を2列で一致させるのが今回の要点）。
     移行データには氏名が空で電話・住所だけある家族が実在しうる（migrate.gs が警告つきで残す）。
     A4様式の緊急連絡先セルも空欄になり「緊急連絡先なし」と読まれる。 */
  if(!nm) return rel?('（'+rel+'）'):'（氏名未記載）';
  return nm+(f.kp?':KP':'')+(rel?('（'+rel+'）'):'');
}
/* 在籍者だけを五十音順で返す（帳票5種の共通の母集団）。
   ★引数は取らない。renderRoster が渡す list は【検索語と絞り込みチップで既に削られた後】なので、
     それを母集団にすると「検索したまま切り替えて刷った紙」が一部だけの表になるのに、
     脚注は『対象 在籍のみ』と断言してしまう（受け取った側は完全な一覧だと読む）。
     介護度別に至っては平均介護度・介護4以上割合が誤った母集団の値になる＝経営数値の紙。
     退去チップのままだと0名の紙が出る。帳票は必ず roster（絞り込み前）から作る。 */
function shBase(){
  return (roster||[]).filter(function(r){ return r && r.active!==false; }).slice().sort(byKana);
}
function paintShBars(){
  var c=$('cmBar'), l=$('lvlBar'), f=$('famBar'), h=$('histBar');
  if(c) c.style.display=(curView==='cm')?'flex':'none';
  try{ cmPinchBind_(curView==='cm'); }catch(e){}   /* CM表のピンチのリスナーは CM表の間だけ（2026-10-23） */
  if(l) l.style.display=(curView==='lvl')?'flex':'none';
  var rm=$('roomBar'); if(rm) rm.style.display=(curView==='room')?'flex':'none';
  if($('roomStatus')) $('roomStatus').textContent=(curView==='room')
    ? (roster&&roster.length?'':'名簿を取得しています…') : '';
  if(f) f.style.display=(curView==='fam')?'flex':'none';
  if(h) h.style.display=(curView==='hist')?'flex':'none';
  var msg = bkLoading ? '取得しています…' : (bkErr || (bkRows?'':'未取得'));
  if($('cmStatus'))  $('cmStatus').textContent  = (curView==='cm')  ? msg : '';
  /* 見た目は aria-pressed のCSS（.sh-bar button[aria-pressed="true"]）で出す。
     .on は .achip 用のクラスで、このバーでは詳細度で負けて効かない（同じバーの mdchip と揃える） */
  if($('cmBar')) Array.prototype.forEach.call($('cmBar').querySelectorAll('.cmchip'),function(b){
    b.setAttribute('aria-pressed', (b.getAttribute('data-m')===cmMode)?'true':'false');
  });
  if($('lvlStatus')) $('lvlStatus').textContent = (curView==='lvl') ? msg : '';
  /* 認定期限（2026-09-26 追加）。CM表・介護度別と同じ getBulk の控えを使うので状態も同じ文言 */
  var ce=$('certBar'); if(ce) ce.style.display=(curView==='cert')?'flex':'none';
  /* 未入力の一覧（2026-10-17 第3弾） */
  var msb=$('missBar'); if(msb) msb.style.display=(curView==='miss')?'flex':'none';
  if($('missStatus')) $('missStatus').textContent=(curView==='miss')
    ? ((bkLoading||mealLoading)?'取得しています…':(bkErr||(bkRows?'':'未取得'))) : '';
  /* 食形態一覧表（配布用・2026-10-15）。状態は食形態一覧と同じ取得（mealLoad）のもの */
  var mfb=$('mfBar'); if(mfb) mfb.style.display=(curView==='mf')?'flex':'none';
  if($('mfStatus')) $('mfStatus').textContent=(curView==='mf')
    ? (mealLoading?'取得しています…':(mealMsg||(mealRows?'':'未取得'))) : '';
  if($('mfReload')) $('mfReload').disabled=mealLoading||mealSaving;
  if($('mfPrint'))  $('mfPrint').disabled=mealLoading||!mealRows||!mealRows.length;
  if($('mfDate')&&$('mfDate').value!==mfDate) $('mfDate').value=mfDate;
  /* 控えがある状態での取り直し中は、表は前回のまま・状態欄だけで知らせる */
  if($('certStatus')) $('certStatus').textContent = (curView==='cert')
    ? ((bkLoading&&bkRows)?'最新を取得しています…':msg) : '';
  /* 家族・病歴は1名ずつ取るので、進み具合まで出す（無言で30秒待たせない） */
  var wmsg = (typeof shLoadNote==='function') ? shLoadNote() : '';
  if($('famStatus'))  $('famStatus').textContent  = (curView==='fam')  ? wmsg : '';
  if($('histStatus')) $('histStatus').textContent = (curView==='hist') ? wmsg : '';
  var m=$('mdBar'); if(m) m.style.display=(curView==='md')?'flex':'none';
  if($('mdStatus')) $('mdStatus').textContent=(curView==='md')
    ? (mdBusy || (mdLoading?'薬効辞書を取得しています…':(mdErr||wmsg))) : '';
  if($('mdProg')) $('mdProg').textContent=(curView==='md'&&mdDict)
    ? ('辞書 '+mdDict.length+'件'+(mdDirty?'　※未保存の変更があります':'')) : '';
  if($('mdSave')) $('mdSave').disabled=!mdDirty;
  if($('mdBar')) Array.prototype.forEach.call($('mdBar').querySelectorAll('.mdchip'),function(b){
    var on=b.getAttribute('data-o')===mdOrder;
    b.classList.toggle('on',on); b.setAttribute('aria-pressed',on?'true':'false');
  });
  /* 非表示の切替。件数も出す（0件なら押しても何も増えないことが分かる） */
  var hb=$('mdHidden');
  if(hb&&curView==='md'){
    var hn=mdHiddenTotal_();
    hb.textContent=(mdShowHidden?'👁 非表示を隠す':'👁 非表示も表示')+(hn?('（'+hn+'）'):'');
    /* 見た目は aria-pressed のCSSで出す（.on は .mdchip 用で、このボタンには効かない） */
    hb.setAttribute('aria-pressed',mdShowHidden?'true':'false');
  }
  try{ certBadgePaint_(); }catch(e){}   /* 認定期限タブの人数（2026-10-16 第2弾） */
  try{ if(window.RMPhoto) RMPhoto.paintBar(); }catch(e){}   /* 写真つき一覧の帯（2026-12-02） */
}
/* 認定期限タブの人数（期限切れ＋60日以内・2026-10-16 第2弾）。在籍者だけを数える（認定期限一覧と同じ母集団） */
function certBadgePaint_(){
  var b=document.querySelector('.vtab[data-v="cert"]'); if(!b) return;
  var n=0;
  if(bkRows){
    var today=certToday_();
    shBase().forEach(function(r){
      var c=certExpiryClass(bkOf(r).careCertEnd, today);
      if(c.days!=null&&c.days<=CERT_NEAR_DAYS) n++;
    });
  }
  var sp=b.querySelector('.vt-badge');
  if(n>0){
    if(!sp){ sp=document.createElement('span'); sp.className='vt-badge'; sp.setAttribute('aria-hidden','true'); b.appendChild(sp); }
    sp.textContent=String(n);
    b.setAttribute('aria-label','認定期限（期限切れと'+CERT_NEAR_DAYS+'日以内 '+n+'名）');
  }else{
    if(sp&&sp.parentNode) sp.parentNode.removeChild(sp);
    b.removeAttribute('aria-label');
  }
}
/* 介護度の数値化。「要介護3」→3。要支援・空は null（1〜5の列に入れない） */
function lvNum(v){
  var m=/要介護\s*([1-5１-５])/.exec(String(v==null?'':v));
  if(!m) return null;
  return '12345'.indexOf(String(m[1]).replace(/[１-５]/g,function(c){
    return String.fromCharCode(c.charCodeAt(0)-0xFEE0); }))+1;
}
function shStamp(){
  var t=new Date();
  return t.getFullYear()+'.'+(t.getMonth()+1)+'.'+t.getDate();
}
/* 今日時点の満年齢 */
function ageNow(iso){
  var p=parseIsoDate(iso); if(!p) return null;
  var t=new Date(), a=t.getFullYear()-p.y;
  var m=t.getMonth()+1, d=t.getDate();
  if(m<p.m||(m===p.m&&d<p.d)) a--;
  return (a>=0&&a<140)?a:null;
}
/* 入居からの日数 */
function daysSince(iso){
  var p=parseIsoDate(iso); if(!p) return null;
  var a=new Date(p.y,p.m-1,p.d), t=new Date();
  var n=Math.floor((new Date(t.getFullYear(),t.getMonth(),t.getDate())-a)/86400000);
  return (n>=0&&n<40000)?n:null;
}

/* ═══ 現入居者家族CM表（A4横1枚）═══ */
/* 見せ方の切替（2026-09-17 管理者指示）。kana＝従来どおり在籍者を五十音順に1本の表、
   office＝担当居宅ごとにまとめる。
   ★端末に保存するのは【表示モードという文字ひとつ】だけ（原則11）。氏名・記録は1文字も入れない。
   ★母集団・列の構成・A4横1枚に収める仕組みは2つの表示で同じ（切替で人数も紙の形も変わらない）。 */
var CM_MODES=['kana','office'];
var CM_MODE_KEY='rmaster_cm_mode';
var cmMode=(function(){
  try{ var v=localStorage.getItem(CM_MODE_KEY); return CM_MODES.indexOf(v)>=0?v:'kana'; }
  catch(e){ return 'kana'; }
})();
function setCmMode(v){
  cmMode=CM_MODES.indexOf(v)>=0?v:'kana';
  try{ localStorage.setItem(CM_MODE_KEY,cmMode); }catch(e){}
  paintShBars(); renderRoster();
}
/* ═══ CM表の大きさ（画面だけ・2026-10-23 本人指示「パソコンで見ると文字が小さすぎる」）═══
   採寸（shFit_）は A4横1枚に収まる文字の大きさを決めるもの。画面ではその px に倍率を掛けて見せる。
   ★紙には倍率を掛けない（fitCmSheet(m)＝su-print の採寸では掛けない）＝紙は1画素も変わらない。
   ★倍率を変えた時は採寸をやり直さない。覚えておいた採寸の px に掛け直すだけ（ピンチ中に重くしない）。
   ★端末に残すのは倍率の数ひとつだけ（rmaster_cm_zoom・原則11）。読む時は数で範囲内の時だけ使う。 */
var CM_ZOOM_KEY='rmaster_cm_zoom', CM_ZOOM_MIN=0.5, CM_ZOOM_MAX=3, CM_ZOOM_STEP=0.1;
function cmZoomRead_(){
  try{
    var s=localStorage.getItem(CM_ZOOM_KEY);
    if(typeof s!=='string'||!/^\d+(\.\d+)?$/.test(s)) return 1;
    var n=Number(s);
    return (isFinite(n)&&n>=CM_ZOOM_MIN&&n<=CM_ZOOM_MAX)?n:1;
  }catch(e){ return 1; }
}
var cmZoom=cmZoomRead_();
var cmFitPx=null;      /* 画面の採寸で決まった px（倍率を掛ける前）。測れなかった時は null */
var cmZoomRaf=0;
/* 倍率を決める。描き直しは requestAnimationFrame で1コマに1回へ間引く（ピンチは1秒に何十回も来る） */
function cmZoomSet_(z){
  var n=Number(z); if(!isFinite(n)) return;
  cmZoom=Math.min(CM_ZOOM_MAX, Math.max(CM_ZOOM_MIN, n));
  if(cmZoomRaf) return;
  var raf=window.requestAnimationFrame||function(f){ return setTimeout(f,16); };
  cmZoomRaf=raf(function(){
    cmZoomRaf=0;
    try{ localStorage.setItem(CM_ZOOM_KEY, String(Math.round(cmZoom*1000)/1000)); }catch(e){}
    cmZoomApply_(); cmZoomPaint_(); cmZoomAnnounce_();
  });
}
/* 倍率の読み上げは、操作が止まってから（最後の変化から500ms 後に1回）だけ届ける。
   見えている倍率の文字（#cmZoomVal）は cmZoomPaint_ が1コマごとに書く。読み上げは #cmZoomSr（画面には出ない）。 */
var cmZoomSrT=0;
function cmZoomAnnounce_(){
  if(cmZoomSrT) clearTimeout(cmZoomSrT);
  cmZoomSrT=setTimeout(function(){
    cmZoomSrT=0;
    var s=$('cmZoomSr'); if(s) s.textContent=Math.round(cmZoom*100)+'%';
  }, 500);
}
/* 「−」「＋」は1回で1割。端数（ピンチの後の 1.23 など）はそのまま1割ずつ動かす */
function cmZoomStep_(d){ cmZoomSet_(Math.round((cmZoom+d)*100)/100); }
/* 文字の大きさ px から、表・余白・合計欄・見出しの大きさを決める（採寸と倍率の両方がここを通る＝式は1つ） */
function cmApplyPx_(sh, px){
  sh.style.setProperty('--cmpad', (px>=16?3:px>=14?2:1)+'px');
  sh.style.setProperty('--cmpx',  (px>=14?8:6)+'px');
  sh.style.setProperty('--cmsum', Math.round(px*1.05)+'px');
  sh.style.setProperty('--shd1',  Math.round(px*1.5)+'px');
  var t=sh.querySelector('.cmtbl'); if(t) t.style.fontSize=px+'px';
}
/* 覚えておいた採寸の px × 倍率を画面のCM表へ当てる。
   ★印刷の準備中（su-printing / cm-on）は触らない（紙の採寸が当てた大きさを上書きしない）。
   ★採寸の値が無い時（非表示の間に描き直された）だけ、表示されていれば1回測る。 */
function cmZoomApply_(){
  var b=document.body;
  if(b&&(b.classList.contains('su-printing')||b.classList.contains('cm-on'))) return;
  var sh=$('cmSheet'); if(!sh) return;
  if(cmFitPx==null){ if(sh.offsetParent) fitCmSheet(); return; }
  cmApplyPx_(sh, cmFitPx*cmZoom);
}
/* バーの表示（今の倍率・端で押せない） */
function cmZoomPaint_(){
  var v=$('cmZoomVal'), o=$('cmZoomOut'), i=$('cmZoomIn');
  if(v) v.textContent=Math.round(cmZoom*100)+'%';
  if(o) o.disabled=cmZoom<=CM_ZOOM_MIN+1e-9;
  if(i) i.disabled=cmZoom>=CM_ZOOM_MAX-1e-9;
}
/* ピンチを扱ってよいか: CM表を開いていて、指・ポインタがCM表の上にある時だけ。
   ★ほかの画面・CM表の外ではページ全体の拡大を奪わない（preventDefault しない）。 */
function cmPinchOk_(target){
  if(curView!=='cm'||!shViewActive_('cm')) return false;
  var sh=$('cmSheet');
  return !!(sh&&target&&sh.contains(target));
}
var cmGesture=null, cmTouch=null;
/* トラックパッドのピンチ（Chrome・Edge・Firefox は ctrlKey 付きの wheel）と Ctrl＋マウスホイール。
   1回の量は ±10 で頭打ち＝ホイール1目盛りで約1割、トラックパッドは細かく無段階に動く。 */
function cmOnWheel_(e){
  if(!e||!e.ctrlKey||!cmPinchOk_(e.target)) return;
  e.preventDefault();
  if(cmGesture) return;   /* Safari のピンチ中は gesture の方で動かす（二重に掛けない） */
  var dy=Number(e.deltaY)||0;
  if(e.deltaMode===1) dy*=33; else if(e.deltaMode===2) dy*=800;   /* 行・ページ単位の端末を px 相当へ */
  dy=Math.max(-10, Math.min(10, dy));
  if(dy) cmZoomSet_(cmZoom*Math.exp(-dy/100));
}
/* Safari のピンチ（gesturestart／gesturechange の scale は始めた時からの倍率）。
   ★始まりで前の状態を必ず捨てる（描き直し・画面の切り替えで gestureend が届かなかった時の残りを使わない）。
   ★途中でも CM表の上かを確かめ直す（ほかのビューへ移った後のピンチを奪わない）。 */
function cmOnGestureStart_(e){
  cmGesture=null;
  if(!e||!cmPinchOk_(e.target)) return;
  e.preventDefault();
  cmGesture={z:cmZoom};
}
function cmOnGestureChange_(e){
  if(!cmGesture||!e) return;
  if(!cmPinchOk_(e.target)){ cmGesture=null; return; }
  e.preventDefault();
  if(cmTouch) return;     /* タッチ画面では2本指の処理が動かす（iPad は touch と gesture が両方来る） */
  var s=Number(e.scale);
  if(isFinite(s)&&s>0) cmZoomSet_(cmGesture.z*s);
}
function cmOnGestureEnd_(e){
  if(!cmGesture) return;
  if(e) e.preventDefault();
  cmGesture=null;
}
/* タッチ画面の2本指。2本の指がどちらもCM表の上にある間だけ扱う（1本指のスクロールには触らない） */
function cmTouchDist_(ts){
  var dx=ts[0].clientX-ts[1].clientX, dy=ts[0].clientY-ts[1].clientY;
  return Math.sqrt(dx*dx+dy*dy);
}
function cmOnTouchStart_(e){
  cmTouch=null;            /* 前の2本指の状態を必ず捨ててから判定する（ジェスチャーと同じ） */
  var ts=e&&e.touches;
  if(!ts||ts.length!==2) return;
  if(!cmPinchOk_(ts[0].target)||!cmPinchOk_(ts[1].target)) return;
  var d=cmTouchDist_(ts); if(!(d>0)) return;
  cmTouch={d:d, z:cmZoom};
}
function cmOnTouchMove_(e){
  var ts=e&&e.touches;
  if(!cmTouch||!ts||ts.length!==2) return;
  if(!cmPinchOk_(ts[0].target)||!cmPinchOk_(ts[1].target)){ cmTouch=null; return; }
  e.preventDefault();
  var d=cmTouchDist_(ts);
  if(d>0) cmZoomSet_(cmTouch.z*d/cmTouch.d);
}
function cmOnTouchEnd_(e){
  var ts=e&&e.touches;
  if(cmTouch&&(!ts||ts.length<2)) cmTouch=null;
}
/* 印刷・設定画面の試算の後に、紙の採寸が表へ当てた大きさを画面の大きさ（採寸 px × 倍率）へ戻す。
   ★su-print の後始末の中（su-printing がまだ付いている）で呼ばれるので、cmZoomApply_ の門は通さない。
   ★例外を外へ出さない。出すと後始末の続き（putSnap＝画面の style・警告の復元）が飛ぶ。
     画面の大きさが戻らないだけで、次の描き直し（renderRoster）で採寸し直される。
     ★rmNote_ は使わない（あちらは「保存・同期の失敗」の記録の口。これは保存・同期ではない）。 */
function cmZoomRestore_(){
  try{
    var sh=$('cmSheet'); if(!sh||cmFitPx==null) return;
    cmApplyPx_(sh, cmFitPx*cmZoom);
  }catch(e){}
}
/* ピンチのリスナーは CM表を表示している間だけ一覧の箱に付ける（paintShBars から呼ぶ）。
   ★wheel・touchmove・gesture は preventDefault を使うので passive:false＝付いている間はブラウザがスクロールの前に
     この処理を待つ。ほかのビュー（現場の iPhone など）のスクロールを重くしないため、CM表以外では外す。 */
var cmPinchBound=false;
/* [イベント, 受け手, passive]。touchstart/end は止めないので passive（スクロールを待たせない） */
var CM_PINCH_EVS=[['wheel',cmOnWheel_,false],['gesturestart',cmOnGestureStart_,false],
  ['gesturechange',cmOnGestureChange_,false],['gestureend',cmOnGestureEnd_,false],
  ['touchstart',cmOnTouchStart_,true],['touchmove',cmOnTouchMove_,false],
  ['touchend',cmOnTouchEnd_,true],['touchcancel',cmOnTouchEnd_,true]];
function cmPinchBind_(on){
  on=!!on;
  var box=$('rosterBox');
  if(!box||on===cmPinchBound) return;
  CM_PINCH_EVS.forEach(function(x){
    if(on) box.addEventListener(x[0], x[1], {passive:x[2]});
    else box.removeEventListener(x[0], x[1]);
  });
  cmPinchBound=on;
  if(!on){ cmGesture=null; cmTouch=null; }   /* 外す時は途中の状態も捨てる */
}
var CM_COLS=[['no','No',''],['room','居室',''],['name','入居者','cnm'],['adm','入居日',''],
  ['days','日数','cnum'],['age','年齢','cnum'],['lv','介護度',''],
  ['office','居宅','cof'],['cm','CM','ccm'],['tel','CM TEL',''],['fax','CM FAX','']];
function cmHtml(){
  var base=shBase();
  if(!bkRows) return '<div class="sh-sheet" id="cmSheet"><div class="loading">'+
    esc(bkLoading?'居宅・担当ケアマネを取得しています…':(bkErr||'取得していません'))+'</div></div>';
  var rows=base.map(bkOf);
  /* 平均は【全員】から出す。表示の切替で数字が動かないよう、行を組むのとは別に1回だけ数える */
  var ages=[], lvs=[];
  rows.forEach(function(r){
    var ag=ageNow(r.birthDate), lv=lvNum(r.careLevel);
    if(ag!=null) ages.push(ag);
    if(lv!=null) lvs.push(lv);
  });
  var groups=(cmMode==='office')?cmGroups_(rows):null;
  var body='', no=0;
  if(groups){
    groups.forEach(function(g){
      body+='<tr class="cmgrp"><th colspan="'+CM_COLS.length+'" scope="colgroup">'+
        esc(g.key===CM_NO_OFFICE?'（居宅の登録なし）':g.name)+
        (g.cms.length?('　'+esc(g.cms.join('・'))):'')+'　'+g.list.length+'名</th></tr>';
      g.list.forEach(function(r){ body+=cmRowHtml_(r,++no); });
    });
  }else{
    rows.forEach(function(r){ body+=cmRowHtml_(r,++no); });
  }
  var avgAge=ages.length?(ages.reduce(function(a,b){return a+b},0)/ages.length):null;
  var avgLv =lvs.length ?(lvs.reduce(function(a,b){return a+b},0)/lvs.length) :null;
  return '<div class="sh-sheet" id="cmSheet">'+
    '<div class="sh-hd"><div class="st1">現入居者家族CM表'+(groups?'（居宅別）':'')+'</div></div>'+
    '<div class="cm-sum">'+
      '<span>平均年齢 <b>'+(avgAge==null?'—':avgAge.toFixed(2))+'</b></span>'+
      '<span>平均介護度 <b>'+(avgLv==null?'—':avgLv.toFixed(2))+'</b></span>'+
      '<span>'+esc(shStamp())+'</span>'+
    '</div>'+
    '<table class="cmtbl"><thead><tr>'+
      CM_COLS.map(function(c){ return '<th>'+esc(c[1])+'</th>'; }).join('')+
    '</tr></thead><tbody>'+body+'</tbody></table>'+
    '<div class="sh-ft">'+rows.length+'名　／　対象 在籍のみ・'+
      (groups?cmFootNote_(groups):'五十音順')+
      '　／　印刷日 '+esc(shStamp())+'</div>'+
  '</div>';
}
/* 脚注の「N事業所」。★居宅が未登録の組は事業所として数えない（実在の居宅と混ぜると
   「うちは何か所と付き合っているか」を読み違える）。未登録が居る時は人数を別に添える。 */
function cmFootNote_(groups){
  var real=0, none=0;
  groups.forEach(function(g){ if(g.key===CM_NO_OFFICE) none=g.list.length; else real++; });
  return '居宅別 '+real+'事業所（各居宅の中は五十音順）'+(none?('・居宅の登録なし '+none+'名'):'');
}
/* 1人ぶんの行。No は【表全体の通し番号】＝並べ方を変えても「全員載っている」ことを数で確かめられる */
function cmRowHtml_(r, no){
  var ag=ageNow(r.birthDate), dy=daysSince(r.admissionDate), lv=lvNum(r.careLevel);
  var v={no:no, room:r.room||'', name:r.name||'',
         adm:(_ymd(r.admissionDate)?_ymd(r.admissionDate).replace(/-/g,'/'):''),
         days:(dy==null?'':dy), age:(ag==null?'':ag), lv:(lv==null?(r.careLevel||''):lv),
         office:r.careOffice||'', cm:r.careManager||'',
         tel:r.careOfficeTel||'', fax:r.careOfficeFax||''};
  return '<tr>'+CM_COLS.map(function(c){
    return '<td class="'+(c[2]||(c[0]==='no'?'cno':''))+'">'+esc(v[c[0]])+'</td>';
  }).join('')+'</tr>';
}
/* 担当居宅ごとのまとまり（2026-09-17 管理者指示）。
   ★並びは担当人数の多い順、同数は【居宅名順】（localeCompare の ja）。
     ★「五十音順」とは呼ばない。漢字で始まる居宅名は読みではなく部首・画数で並ぶ
       （careOffice に読み仮名の列が無いため、読み順には並べられない）。
       決まった順で安定しているので探す用途には足りる。居宅の【中】は shBase() の
       byKana なので本当に五十音順（脚注の文言もそちら）。
   ★居宅が未登録の方は【落とさず】最後にまとめる。落とすと合計が合わず、しかも誰が漏れたのか
     分からなくなる（介護度別表で同じ判断をしている）。
   ★束ねるキーは空白を除いた居宅名＝表記ゆれ（全角空白の有無）で同じ居宅が2つに割れない。
     見出しに出すのは最初に出てきた表記のまま（固有名詞を勝手に直さない＝原則6）。
   ★渡す rows は五十音順なので、各居宅の中も五十音順のまま並ぶ。 */
var CM_NO_OFFICE='\u0000';   /* 居宅未登録の置き場。居宅名として実在しない文字なので衝突しない */
function cmGroups_(rows){
  var map=Object.create(null), keys=[];
  rows.forEach(function(r){
    var nm=String(r.careOffice==null?'':r.careOffice).trim();
    var k=nm.replace(/[\s\u3000]+/g,'') || CM_NO_OFFICE;
    if(!map[k]){ map[k]={key:k, name:nm, list:[], cms:[]}; keys.push(k); }
    map[k].list.push(r);
    var cm=String(r.careManager==null?'':r.careManager).trim();
    if(cm&&map[k].cms.indexOf(cm)<0) map[k].cms.push(cm);
  });
  return keys.map(function(k){ return map[k]; }).sort(function(a,b){
    if(a.key===CM_NO_OFFICE) return 1;          /* 未登録はいつでも最後 */
    if(b.key===CM_NO_OFFICE) return -1;
    if(a.list.length!==b.list.length) return b.list.length-a.list.length;
    return String(a.name).localeCompare(String(b.name),'ja');
  });
}

/* ═══ 食形態一覧表（配布用・A4縦1枚・2026-10-15 管理者指示）═══
   紙の原本「[食形態一覧表]」（スキャン 2026/10/15）を、入居者マスタの【副食】から作り直したもの。
   ・区分は 常食／1口大／刻み／ミキサー の4つ（原本の順）。副食の文字に含まれる語で決める
     （「刻み ハーフ食」→刻み、「軟菜 一口大」→1口大）。見る順はミキサー→刻み→一口大→常食
     ＝形態の強い方を先に当てる（両方の語を含む書き方でも、手のかかる方へ寄せる）
   ・副食が空欄の方は「未設定」として最後に出す（2026-10-15 本人決定。配る紙から黙って抜けないように）
   ・4区分のどれの語も含まない方（現在0名）は「その他」とし、副食の文字を添えて出す（同じ理由）
   ・各区分の中は ２階→１階→階未設定 の順、階の中は五十音順（原本と同じ）
   ・入院中の方も載せる（2026-10-15 本人決定）。退去の方は getMealList が返さない
   ・更新日は画面の欄で決める（既定は今日・2026-10-15 本人決定）。端末には保存しない
   ★読み取り専用。マスタを1バイトも書かない。データは食形態一覧と同じ mealRows（getMealList）を使い、
     未保存の変更（mealDirty）は使わない＝紙に載るのは保存済みの内容だけ。 */
var MF_CATS=[['jo','常食'],['hito','1口大'],['kizami','刻み'],['mix','ミキサー']];
var mfDate=todayISO(), mfDateTouched=false;
/* 更新日を人が直していない間は、描く時と印刷の直前にその時点の今日へ入れ直す（開いたまま日をまたいでも前日の日付で配らない・2026-12-23） */
function mfDateFresh_(){ if(!mfDateTouched) mfDate=todayISO(); }
function mfViewActive_(){ return shViewActive_('mf'); }
function mfCat_(side){
  var s=String(side==null?'':side).replace(/[\s　]+/g,'')
    .replace(/[０-９]/g,function(c){return String.fromCharCode(c.charCodeAt(0)-0xFEE0)});
  if(!s) return 'none';
  if(/ミキサー|ﾐｷｻｰ/.test(s)) return 'mix';
  if(/刻|きざみ|キザミ/.test(s)) return 'kizami';
  if(/一口|1口|ひと口|ひとくち/.test(s)) return 'hito';
  if(/常食/.test(s)) return 'jo';
  return 'other';
}
/* 令和の略記（R8.9.15）。令和より前の日付は西暦のまま（2018.4.1）出す */
function mfWareki_(iso){
  var p=parseIsoDate(iso); if(!p) return '';
  var y=p.y, m=p.m, d=p.d;
  var reiwa=(y>2019)||(y===2019&&m>=5);
  return (reiwa?('R'+(y-2018)):String(y))+'.'+m+'.'+d;
}
function mfHtml(){
  mfDateFresh_();
  if(!mealRows){
    return '<div class="sh-sheet" id="mfSheet">'+((mealLoading||!mealMsg)
      ? '<div class="loading">'+esc(mealMsg||'読み込み中…')+'</div>'
      : '<div class="empty">'+esc(mealMsg)+'<br>上の「🔄 最新に取り直す」を押すか、「同期設定」で接続をご確認ください</div>')+'</div>';
  }
  var buckets={jo:[],hito:[],kizami:[],mix:[],none:[],other:[]};
  var nBroken=0;
  mealRows.forEach(function(r){
    if(r.broken===true) nBroken++;
    buckets[mfCat_(r.mealSide)].push(r);
  });
  var cats=MF_CATS.slice();
  if(buckets.other.length) cats.push(['other','その他']);
  if(buckets.none.length)  cats.push(['none','未設定']);
  var fl2=floorLbl(2), fl1=floorLbl(1);
  /* 3階以上（施設情報の floors にある階・上の階から）は ２階 の上に並べる（2026-11-14 第6段 K5）。無ければ今と同じ */
  var fUp=[]; ((window.SUFacility&&typeof SUFacility.floors==='function')?SUFacility.floors():[]).forEach(function(x){ if(x&&x.no>2&&fUp.indexOf(x.no)<0) fUp.push(x.no); }); fUp.sort(function(a,b){return b-a});
  var secs=cats.map(function(c){
    var a=buckets[c[0]];
    var by={2:[],1:[],0:[]}; fUp.forEach(function(n){by[n]=[]});
    a.forEach(function(r){ var f=roomToFloor(r.room); (by[f]||by[0]).push(r); });
    var rows=fUp.map(function(n){return [n,'［'+floorLbl(n)+'］']}).concat([[2,'［'+fl2+'］'],[1,'［'+fl1+'］'],[0,'［階未設定］']]).map(function(fp){
      var list=by[fp[0]].sort(byKana);
      if(!list.length) return '';
      return '<div class="mf-row"><span class="mf-fl">'+esc(fp[1])+'</span><span class="mf-nms">'+
        list.map(function(r,i){
          var raw=(c[0]==='other')?'<span class="mf-raw">（'+esc(r.mealSide)+'）</span>':'';
          return '<span class="mf-nm">'+esc(r.name)+raw+(i<list.length-1?'／':'')+'</span>';
        }).join('')+'</span></div>';
    }).join('');
    return '<div class="mf-sec"><div class="mf-cat">'+esc(c[1])+'（'+a.length+'名）</div>'+rows+'</div>';
  }).join('');
  var notes=[];
  if(buckets.none.length) notes.push('副食が空欄の方 '+buckets.none.length+'名は「未設定」に出しています');
  if(buckets.other.length) notes.push('副食が4区分のどれにも当たらない方 '+buckets.other.length+'名は「その他」に出しています');
  if(mealDirtyCells()) notes.push('食形態一覧に未保存の変更があります（この表は保存済みの内容で作っています）');
  notes.push('区分は副食の欄から決めています。入院中の方も載せています');
  return '<div class="sh-sheet" id="mfSheet">'+
    '<div class="mf-page">'+
      '<div class="mf-title">[食形態一覧表]</div>'+secs+
      '<div class="mf-ft"><span class="mf-upd">'+esc(mfWareki_(mfDate))+' 更新</span>'+
        '<span class="mf-tot">計 '+mealRows.length+' 名</span></div>'+
    '</div>'+
    (nBroken?'<div class="mf-note mf-bad">⚠ '+nBroken+'名は保存データが壊れていて、副食を読めませんでした（「未設定」に出ています）</div>':'')+
    '<div class="mf-note">'+esc(notes.join('　／　'))+'</div>'+
  '</div>';
}
/* A4縦1枚に収まる最大の文字にする。★紙の幅でページを組んでから測る（画面の窓の広さで紙の文字が変わらない）。
   収まったかの見方: (1) ページの中身が紙の高さに入る (2) どの行も横にはみ出さない。
   ★測る間はページの最小の高さ（下端に「計」を寄せる指定）を外す。外さないと常に紙の高さ以上と測られる。 */
function fitMfSheet(m){
  var sh=$('mfSheet'); if(!sh) return null;
  var pg=sh.querySelector('.mf-page'); if(!pg||!sh.offsetParent) return null;
  var W=m?Math.round(m.wPx):Math.round((210-20)*96/25.4), H=m?m.hPx:(297-20)*96/25.4;
  pg.style.setProperty('--mfw', W+'px');
  pg.style.minHeight='';
  function fits(){
    if(pg.scrollHeight>H-8) return false;
    var ns=pg.querySelectorAll('.mf-row');
    for(var i=0;i<ns.length;i++) if(ns[i].scrollWidth>ns[i].clientWidth+1) return false;
    return true;
  }
  var MIN=8, MAX=40, STEP=0.25, lo=0, hi=Math.round((MAX-MIN)/STEP);
  var sizeOf=function(k){ return Math.round((MIN+k*STEP)*100)/100; };
  var apply=function(px){ pg.style.setProperty('--mffs', px+'px'); };
  apply(sizeOf(lo));
  var ok=fits();
  if(ok){
    while(lo<hi){
      var mid=Math.ceil((lo+hi)/2);
      apply(sizeOf(mid));
      if(fits()) lo=mid; else hi=mid-1;
    }
  }
  apply(sizeOf(lo));
  var h=pg.scrollHeight;
  ok=fits();
  /* 「計」をページの下端へ寄せる（原本の配置）。紙の高さを超えない値にする */
  pg.style.minHeight=Math.floor(H-8)+'px';
  var r={size:sizeOf(lo), fits:ok, h:h, w:W, H:Math.round(H), W:W};
  shWarn_(sh, r); return r;
}

/* ═══ 介護度別表（A4縦1枚）═══
   ★スクリーンショットの様式どおり: 介護度1〜5の列に氏名を積み、右に平均介護度と介護4以上割合、
     最下段に人数と合計。空欄の行も枠を出す（原本と同じ）。
   ★1〜5に当てはまらない方（要支援・未登録）は【落とさず】表の下に別記する。
     落とすと合計が合わず、しかも誰が漏れたのか分からなくなる。 */
var LVL_MIN_ROWS=18;   /* 原本と同じ行数。人数が多い時はその分だけ伸ばす */
function lvlHtml(){
  var base=shBase();
  var cols=[[],[],[],[],[]], other=[];
  base.forEach(function(r){
    var n=lvNum(r.careLevel);
    if(n) cols[n-1].push(r); else other.push(r);
  });
  var cnt=cols.map(function(a){ return a.length; });
  var total=cnt.reduce(function(a,b){ return a+b; },0);
  var sum=0; cols.forEach(function(a,i){ sum+=a.length*(i+1); });
  var avg=total?(sum/total):null;
  var hi=total?((cnt[3]+cnt[4])/total*100):null;
  var nrow=Math.max(LVL_MIN_ROWS, cnt.reduce(function(a,b){ return Math.max(a,b); },0));
  var head='<tr><td class="lvlbl">介護度</td>'+
    [1,2,3,4,5].map(function(n){ return '<td class="lvh">'+n+'</td>'; }).join('')+'</tr>';
  var body='';
  for(var i=0;i<nrow;i++){
    body+='<tr><td class="lvrow">'+(i+1)+'</td>'+
      cols.map(function(a){ return '<td class="lvn">'+esc(a[i]?a[i].name:'')+'</td>'; }).join('')+
    '</tr>';
  }
  var foot='<tr><td class="lvlbl">人数</td>'+
    cnt.map(function(n){ return '<td class="lvcnt">'+n+'</td>'; }).join('')+'</tr>';
  var otherLine = other.length
    ? '<div class="lvl-other">※ 介護度1〜5に当てはまらない方 '+other.length+'名（要支援・未登録）は上の表と平均に含めていません</div>'
    : '';
  return '<div class="sh-sheet" id="lvlSheet">'+
    '<div class="sh-hd"><div class="st1">介護度別表</div></div>'+
    '<div class="lvlwrap">'+
      '<table class="lvltbl"><tbody>'+head+body+foot+'</tbody></table>'+
      '<div class="lvl-side">'+
        '<div><div class="k">合計</div><div class="v">'+total+'</div></div>'+
        '<div><div class="k">平均介護度</div><div class="v">'+(avg==null?'—':avg.toFixed(2))+'</div></div>'+
        '<div><div class="k">介護4以上割合</div><div class="v">'+(hi==null?'—':hi.toFixed(1)+'%')+'</div></div>'+
      '</div>'+
    '</div>'+otherLine+
    '<div class="sh-ft">在籍 '+base.length+'名（表に載せた '+total+'名'+
      (other.length?('・該当外 '+other.length+'名'):'')+'）　／　五十音順　／　印刷日 '+
      esc(shStamp())+'</div>'+
  '</div>';
}

/* ═══ 要介護認定 期限一覧（2026-09-26 管理者指示・A4縦）═══
   在籍者を認定の満了日が近い順に並べ、期限の近さを色＋文字で示す。
   ★読み取り専用（マスタを1バイトも書かない）。careCertStart/careCertEnd は共有名簿に無いので
     CM表・介護度別と同じ getBulk の控え（bkRows）から取る。
   ★母集団は shBase()（在籍者のみ）。絞り込みチップ・検索語には従わない（帳票5種と同じ理由）。 */
/* 'YYYY-MM-DD' だけを日付として読む（前後の空白は許す）。存在しない日付は null。
   ★和暦・スラッシュ区切り・時刻付きは推測で読まない。時刻付きの ISO はタイムゾーンで日付が
     1日ずれうるので、読めるものとして扱わない。 */
function certYmd_(s){
  var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s==null?'':s).trim());
  if(!m) return null;
  var y=+m[1], mo=+m[2], d=+m[3], t=new Date(y,mo-1,d);
  if(t.getFullYear()!==y||t.getMonth()!==mo-1||t.getDate()!==d) return null;
  return {y:y, m:mo, d:d};
}
/* 満了日から区分を決める。DOM に触れない純関数。
   endStr … careCertEnd の値／todayStr … 基準日 'YYYY-MM-DD'（端末のローカル日付。読めない時は今日）
   戻り値 {key, label, days}
     key: none＝空／bad＝YYYY-MM-DD として読めない／over＝満了日＜今日／
          m0＝今月／m1＝来月／m2＝再来月／later＝それ以降（区分表示なし）
     days: 満了日−今日 の日数（負＝超過）。none・bad は null
   ★区分は【年月】で比べる（残り日数では比べない）。9/30 満了は 9/1 に見ても 9/29 に見ても「今月満了」。
   ★満了日の当日は期限内（その日まで有効）＝「今月満了」・days=0。 */
function certExpiryClass(endStr, todayStr){
  if(String(endStr==null?'':endStr).trim()==='') return {key:'none', label:'未登録', days:null};
  var e=certYmd_(endStr);
  if(!e) return {key:'bad', label:'形式不明', days:null};
  var t=certYmd_(todayStr);
  if(!t){ var n=new Date(); t={y:n.getFullYear(), m:n.getMonth()+1, d:n.getDate()}; }
  var days=Math.round((Date.UTC(e.y,e.m-1,e.d)-Date.UTC(t.y,t.m-1,t.d))/86400000);
  if(days<0) return {key:'over', label:'期限切れ', days:days};
  var mm=(e.y*12+e.m)-(t.y*12+t.m);
  if(mm===0) return {key:'m0', label:'今月満了', days:days};
  if(mm===1) return {key:'m1', label:'来月満了', days:days};
  if(mm===2) return {key:'m2', label:'2か月後', days:days};
  return {key:'later', label:'', days:days};
}
/* 並び: 期限切れ（超過の長い順）→ 満了日の近い順（今月・来月・2か月後・それ以降）→ 形式不明 → 未登録。
   同じ満了日はかな順。a/b は {r:入居者, c:certExpiryClass の結果}。
   ★区分の順位は配列＋indexOf で引く（オブジェクトだと 'toString' 等が truthy になる＝VIEWS と同じ理由） */
var CERT_RANK=['over','near','bad','none'];
function certOrder_(a, b){
  function rk(k){ return CERT_RANK.indexOf(k==='m0'||k==='m1'||k==='m2'||k==='later'?'near':k); }
  var ga=rk(a.c.key), gb=rk(b.c.key);
  if(ga!==gb) return ga-gb;
  if(a.c.days!=null&&b.c.days!=null&&a.c.days!==b.c.days) return a.c.days-b.c.days;
  return byKana(a.r,b.r);
}
/* 基準日（端末のローカル日付）。作成日の表示と区分の判定で同じ値を使う */
function certToday_(){
  var t=new Date();
  return t.getFullYear()+'-'+('0'+(t.getMonth()+1)).slice(-2)+'-'+('0'+t.getDate()).slice(-2);
}
function certHtml(){
  var base=shBase();
  if(!bkRows) return '<div class="sh-sheet" id="certSheet"><div class="loading">'+
    esc(bkLoading?'認定期間を取得しています…':(bkErr||'取得していません'))+'</div></div>';
  var today=certToday_();
  var items=base.map(function(r){ var o=bkOf(r); return {r:o, c:certExpiryClass(o.careCertEnd, today)}; });
  items.sort(certOrder_);
  var cnt={over:0, m0:0, m1:0, m2:0, later:0, bad:0, none:0};
  items.forEach(function(it){ cnt[it.c.key]++; });
  function n(k){ return '<b>'+cnt[k]+'</b>'; }
  var body=items.map(function(it, i){ return certRowHtml_(it, i+1); }).join('');
  return '<div class="sh-sheet" id="certSheet">'+
    '<div class="sh-hd"><div class="st1">要介護認定 期限一覧</div>'+
      '<div class="cert-sub">作成日 '+esc(fmtJDate(today))+'</div></div>'+
    '<div class="cert-sum">期限切れ '+n('over')+'・今月満了 '+n('m0')+'・来月満了 '+n('m1')+
      '・2か月後 '+n('m2')+'・未登録 '+n('none')+'（形式不明 '+n('bad')+'）</div>'+
    '<table class="certtbl"><thead><tr>'+
      ['No','居室','入居者','介護度','認定期間','満了まで','区分'].map(function(h){
        return '<th scope="col">'+esc(h)+'</th>'; }).join('')+
    '</tr></thead><tbody>'+body+'</tbody></table>'+
    '<div class="sh-ft">在籍 '+items.length+'名　／　対象 在籍のみ・満了日の近い順　／　区分は作成日の月を基準に判定</div>'+
  '</div>';
}
/* 1人ぶんの行。★形式不明の満了日は生の値を出さない（区分の列で「形式不明」と示す）。
   開始日も YYYY-MM-DD で読めない時は出さない（読めない値を日付のように見せない）。 */
function certRowHtml_(it, no){
  var r=it.r, c=it.c;
  var sTxt=certYmd_(r.careCertStart)?fmtJDate(String(r.careCertStart).trim()):'';
  var eOk=(c.key!=='none'&&c.key!=='bad');
  var pd=eOk
    ? ((sTxt?'<span>'+esc(sTxt)+'</span>':'')+'<span>〜'+esc(fmtJDate(String(r.careCertEnd).trim()))+'</span>')
    : (sTxt?'<span>'+esc(sTxt)+'〜</span>':'—');
  /* 満了日の当日は「あと 0日」だと切れたように読めるので「本日満了」と書く（区分の札は今月満了のまま） */
  var dy=(c.days==null)?'—':(c.days<0?((-c.days)+'日超過'):c.days===0?'本日満了':('あと '+c.days+'日'));
  var tag=c.label?('<span class="cert-tag k-'+c.key+'">'+esc(c.label)+'</span>'):'';
  return '<tr>'+
    '<td class="cert-no">'+no+'</td>'+
    '<td>'+esc(r.room||'')+'</td>'+
    '<td class="cert-nm">'+esc(r.name||'')+'</td>'+
    '<td>'+esc(r.careLevel||'')+'</td>'+
    '<td class="cert-pd">'+pd+'</td>'+
    '<td class="cert-dy'+(c.key==='over'?' cert-ov':'')+'">'+esc(dy)+'</td>'+
    '<td>'+tag+'</td>'+
  '</tr>';
}
/* 保存が通った時に呼ぶ（詳細画面の保存・一括編集の保存）。印を立てるだけで控えは捨てない。
   認定期限を表示中ならその場で1回取り直す＝「作成日 今日」の紙に保存前の満了日・介護度を載せない。 */
function bkMarkStale_(){
  bkStale_=true; bkStaleSeq_++;
  certEnsureFresh_();
}
/* 認定期限を表示している時だけ、印が立っていれば取り直す。★印が無ければ何もしない
   （初回の取得は従来どおり setView・loadData の bkEnsure(false) が受け持つ。
   現場端末では保存できず印も立たないので、ここから要配慮情報を取りに行くことはない） */
function certEnsureFresh_(){
  if(curView!=='cert'||!bkStale_) return;
  bkEnsure(true);
}

/* ═══ 用紙いっぱいに大きく刷る（誕生日一覧の fitBdaySheet と同じ考え方）═══
   実際の高さ・幅を測り、収まる範囲でいちばん大きい文字を二分探索で選ぶ。
   ★行数で決め打ちしない。人数も氏名の長さも変わるため、決め打ちは必ずどこかで破れる。 */
function shFit_(sheet, wMM, hMM, apply, minPx, maxPx, widthSel, m, wSlack){
  if(!sheet||!sheet.offsetParent) return null;   /* 非表示では測らない（高さ0で「収まった」と誤判定） */
  /* 用紙の印字面。★m（su-print が確定した実際の用紙）が渡された時はそれを使う＝職員が
     用紙を変えたら採寸も追従する。渡されない時は従来どおり mm の直書き（既定と同値）。 */
  var H=m?m.hPx:(hMM-20)*96/25.4, W=m?m.wPx:(wMM-20)*96/25.4;
  function tall(){ return sheet.scrollHeight; }
  /* ★測るのは「紙に並ぶもの全部」。表だけを測ると、横に並ぶパネル（介護度別の
     合計・平均介護度・介護4以上割合）の幅が抜け、収まったと誤判定して紙で表が圧縮される
     （2026-09-04 実測: 表711px＝上限ぴったりでも、実際に並ぶ幅は832px＞718px）。 */
  function wide(){
    var t=widthSel?sheet.querySelector(widthSel):sheet.querySelector('table');
    if(!t) t=sheet.querySelector('table');
    return t?Math.max(t.offsetWidth, t.scrollWidth):sheet.scrollWidth;
  }
  /* 幅の安全余裕。既定は6px（端末ごとの丸めで最終列が欠けるのを防ぐ）。
     ★CM表のように【紙で表を width:100% にしている】帳票は、紙幅ぴったりになるのが正常なので
       余裕を引くと常に不合格になり、文字が下限まで潰れる（2026-09-12 実測: 全用紙で6px）。
       そういう帳票は 0（ぴったりを許す）を渡す。高さの余裕(8px)は共通で引く。 */
  var WS=(wSlack==null)?6:wSlack;
  /* 丸めの許容は【安全余裕を捨てた帳票にだけ】足す。既定（余裕6px）の閾値を動かすと、
     用紙によっては文字が1段階変わる＝既定経路の挙動を黙って変えることになる。 */
  var WTOL=(WS===0)?0.5:0;
  function fits(){ return tall()<=H-8 && wide()<=W-WS+WTOL; }
  var STEP=0.25, lo=0, hi=Math.round((maxPx-minPx)/STEP);
  var sizeOf=function(k){ return Math.round((minPx+k*STEP)*100)/100; };
  apply(sizeOf(lo));
  if(fits()){
    while(lo<hi){
      var mid=Math.ceil((lo+hi)/2);
      apply(sizeOf(mid));
      if(fits()) lo=mid; else hi=mid-1;
    }
  }
  apply(sizeOf(lo));
  return {size:sizeOf(lo), fits:fits(), h:tall(), w:wide(), H:Math.round(H), W:Math.round(W)};
}
function fitCmSheet(m){
  var sh=$('cmSheet'); if(!sh) return null;
  /* ★余白は文字が十分大きくなってから広げる。先に余白を取ると、その高さのぶんだけ
     文字を小さくすることになる（1行あたり2pxの余白は33行で66px＝文字1.5px分）。 */
  var r=shFit_(sh, 297, 210, function(px){       /* A4横 */
    cmApplyPx_(sh, px);
  }, 6, 22, null, m, 0);   /* ★紙では .cmtbl{width:100%}＝紙幅ぴったりが正常。幅の余裕は引かない */
  /* 画面の時だけ、採寸の px を覚えて倍率を掛ける（2026-10-23）。★m 付き＝紙の採寸では掛けない・覚えない。
     返す値（r）は採寸の結果のまま＝「1枚に収まりません」の判定も紙の見込みのまま。 */
  if(!m){ cmFitPx=r?r.size:null; if(r) cmZoomApply_(); }
  shWarn_(sh, r); return r;
}
/* 1階・2階をA4横1枚ずつに、全体を1つの文字の大きさで収める（2026-09-08 管理者指示・2026-10-23 本人指示で決め方を改めた）。
   ★図の形（列幅・行高・縦横比）は原本の実測値で固定してある。ここで決めるのは【文字の大きさ】だけ。
   ★★文字の大きさは、文字の幅を【測らずに】、間取りの比と氏名の文字数から計算で決める（roomFontPx_）。
     以前は端末で文字の幅を実際に測って「いちばん長い氏名が1行に入る最大」を探し、画面ではさらにあふれを測って下げていた。
     Windows では拡大縮小のたびに文字の描き方（画素への丸め）が変わり、測るたびに結果が揺れて、画面では氏名が大きすぎる・
     小さすぎる、紙では大きすぎる（測った時より刷った時の文字が広い）になった（2026-10-23 本人の実機での確認）。
     計算で決めれば、Mac でも Windows でも、拡大縮小しても、画面と紙で同じ割合（--rpk＝紙の幅に対する割合・画面は cqw）になる。
   ★2枚（1階・2階）は【同じ文字サイズ】。原本も1階・2階で同じ大きさ。
   ★紙の高さに入るかだけは、表題の高さがあるので紙の幅で実際に確かめる（入らなければ 0.25px ずつ下げる）。 */
/* 日本語の文字（漢字・かな・全角の記号・全角の空白）はどの書体でも1字＝1字分（1em）の幅で作られている。
   半角の文字（英数字・半角の空白・半角カナ）は書体で幅が違うので、0.62字分と多めに見る（半角の大文字は 0.7字分）。
   見た目に幅の無い文字（異体字の印・結合の濁点・幅の無い空白）は0字と数える（異体字つきの氏名で全体を小さくしない）。
   RP_SAFE はマスの中の幅のうち氏名に使ってよい割合（字と字の間の丸め・書体の差のゆとり） */
var RP_EM_HALF=0.62, RP_SAFE=0.95, RP_PX_MIN=5, RP_PX_MAX=26;
function rpEmLen_(s){
  var t=String(s==null?'':s), n=0;
  for(var i=0;i<t.length;i++){
    var c=t.charCodeAt(i);
    if(c>=0xD800&&c<=0xDBFF){
      var lo=t.charCodeAt(i+1);
      i++;
      if(c===0xDB40&&lo>=0xDD00&&lo<=0xDDEF) continue;   /* 異体字の印（IVS）は0字 */
      n+=1; continue;                                     /* 「𠮷」のような2つで1文字の漢字は1字 */
    }
    if((c>=0xFE00&&c<=0xFE0F)||c===0x3099||c===0x309A||(c>=0x200B&&c<=0x200D)) continue;   /* 異体字の印・結合の濁点・幅の無い空白 */
    if(c>=0x41&&c<=0x5A){ n+=0.7; continue; }              /* 半角の大文字は少し広い */
    n+=(c>=0x1100&&!(c>=0xFF61&&c<=0xFF9F))?1:RP_EM_HALF;
  }
  return n;
}
/* 間取り（plans: {階:{cols,rows,ar,cells}}）・在籍（occ: 居室番号→[{name}]）・図の幅 W（px）から、
   全体で1つの文字の大きさ（px・0.25px 刻みに切り下げ）を出す。文字の幅は測らない（計算だけ）。見るもの:
   ・居室の氏名（2名なら1行ずつ）と空室の用途: 1行の字数 × 大きさ が「マスの中の幅 × RP_SAFE」に収まる
   ・居室の高さ: 上の番号（上から0.30字・行の高さ1.25字）と、真ん中の氏名（1行1.25字×行数）が重ならない（氏名か用途がある時だけ）
   ・固定の名前の箱（厨房など）: 折り返してよい（今までどおり）が、行数×1.25字 がマスの中の高さに収まる
   マスの中＝マスの広さから罫線（1px×2）と余白（居室は1px×2・ほかは横1px×2・縦2px×2）を引いた広さ */
function roomFontPx_(plans, occ, W){
  var best=RP_PX_MAX;
  function sum(a,from,n){ var s=0; for(var i=from;i<from+n&&i<a.length;i++) s+=a[i]; return s; }
  Object.keys(plans||{}).forEach(function(key){
    var p=plans[key];
    if(!p||!Array.isArray(p.cells)||!Array.isArray(p.cols)||!Array.isArray(p.rows)) return;
    var cols=p.cols.map(function(x){ return rpNum_(x,1); }), rows=p.rows.map(function(x){ return rpNum_(x,1); });
    var cw=sum(cols,0,cols.length), rw=sum(rows,0,rows.length);
    var ar=Array.isArray(p.ar)?p.ar:[], gH=W*rpNum_(ar[1],1)/rpNum_(ar[0],1);
    if(!cw||!rw) return;
    p.cells.forEach(function(cl){
      if(!cl) return;
      var w=sum(cols,rpNum_(cl.c,1)-1,rpNum_(cl.cs,1))/cw*W, h=sum(rows,rpNum_(cl.r,1)-1,rpNum_(cl.rs,1))/rw*gH;
      if(cl.room){
        var inW=w-4, inH=h-4, who=(occ&&occ[cl.room])||[];
        var lines=who.length ? who.map(function(x){ return String(x&&x.name||'').trim(); }) : (cl.note?[String(cl.note)]:[]);
        lines.forEach(function(s){ var e=rpEmLen_(s); if(e>0) best=Math.min(best, inW*RP_SAFE/e); });
        if(lines.length) best=Math.min(best, inH/(3.1+1.25*lines.length));   /* 番号だけの空室は重なる氏名が無い */
      }else if(cl.t){
        var e2=rpEmLen_(cl.t), inW2=w-4, inH2=h-6;
        /* 折り返す行数は「1行に入る全角の字数」で数える（多めに見る）。1字も入らない大きさは使わない */
        for(var f=Math.floor(best*4)/4; f>RP_PX_MIN; f=Math.round((f-0.25)*100)/100){
          var per=Math.floor(inW2*RP_SAFE/f);
          if(per>=1 && Math.ceil(e2/per)*1.25*f<=inH2) break;
          best=Math.min(best, Math.round((f-0.25)*100)/100);
        }
      }
    });
  });
  return Math.max(RP_PX_MIN, Math.min(RP_PX_MAX, Math.floor(best*4)/4));
}
/* 居室一覧の紙（roomSheetHtml が施設情報の間取り roomPlan の鍵ごとに描く・#roomSheet_<鍵>）を描いた順に全部。
   ★2026-12-08: 以前は roomSheet_f1・roomSheet_f2 の2枚だけを測り・戻し・数えていた＝3階建ての施設（roomPlan の f3）では
     3枚目が文字の大きさの採寸・紙の枚数・印刷後の戻しから外れていた。2階建て（f1・f2）の施設では今までと同じ2枚 */
function roomSheetEls_(){
  return Array.prototype.slice.call(document.querySelectorAll('.rp-sheet[id^="roomSheet_"]'));
}
function fitRoomSheets(m){
  var shs=roomSheetEls_();
  if(!shs.length) return null;
  /* ★m（su-print が確定した実際の用紙）があればそれを使う。無ければ従来どおり A4横10mm */
  var PW=m?Math.round(m.wPx):Math.round((297-20)*96/25.4), PH=m?m.hPx:(210-20)*96/25.4;
  /* 紙幅に対する割合で当てる（画面でも同じ比率になる）。
     ★--rpfs は当てない。当てると CSS 側の calc(var(--rpk)*1cqw) を上書きしてしまい、画面でも紙の px がそのまま使われる。 */
  function apply(px){
    var k=Math.round(px*100/PW*1000)/1000;
    shs.forEach(function(sh){ sh.style.setProperty('--rpk', k); });
  }
  var best=roomFontPx_(roomPlanData(), roomOccupants(), PW);
  apply(best);                                  /* 割合は見えていなくても決まる（非表示の間も同じ大きさにしておく） */
  if(!shs[0].offsetParent) return null;         /* 紙の高さは見えている時だけ確かめる（showScreen で測り直す） */
  /* ★確かめる間は【紙と同じ幅】に固定する（画面のままだと器の幅を測るので、窓の広さで紙の大きさが変わる・契約 §17）。
     ★脚注（.sh-ft）は紙では印刷の CSS で消えているので、確かめる間は外す（画面と紙で同じ大きさにするため） */
  var saved=shs.map(function(sh){ var ft=sh.querySelector('.sh-ft'); return [sh.style.width, sh.style.padding, ft, ft?ft.style.display:'']; });
  try{
    shs.forEach(function(sh,i){ sh.style.padding='0'; sh.style.width=PW+'px'; if(saved[i][2]) saved[i][2].style.display='none'; });
    while(best>RP_PX_MIN && shs.some(function(sh){ return sh.scrollHeight>PH-8; })){
      best=Math.round((best-0.25)*100)/100;
      apply(best);
    }
  }finally{
    shs.forEach(function(sh,i){ sh.style.width=saved[i][0]; sh.style.padding=saved[i][1]; if(saved[i][2]) saved[i][2].style.display=saved[i][3]; });
  }
  apply(best);                                  /* 元の幅に戻してからもう一度当てる */
  return shs.map(function(sh){
    var g=sh.querySelector('.rp-grid');
    return {size:best, fits:true, h:sh.scrollHeight, w:g?g.offsetWidth:0, H:Math.round(PH), W:PW};
  });
}
/* 画面で居室一覧の大きさを当てる入口（描画・一覧へ戻った時）。
   ★割合は窓の幅・拡大縮小・書体に関係なく1つに決まるので、窓の大きさが変わっても測り直さない。
   ★非表示で紙の高さを確かめられなかった時（null）は印を立て、一覧が表示されたら確かめ直す（showScreen）。 */
var roomFitWait_=false;
function fitRoomScreen_(){
  var rs=fitRoomSheets();
  var shs=roomSheetEls_();
  roomFitWait_=(rs==null&&shs.length>0);
  return rs;
}
function fitLvlSheet(m){
  var sh=$('lvlSheet'); if(!sh) return null;
  var r=shFit_(sh, 210, 297, function(px){       /* A4縦 */
    sh.style.setProperty('--lvfs', px+'px');
    sh.style.setProperty('--lvpad', (px>=13?4:px>=10?3:2)+'px');
    sh.style.setProperty('--lvcw', Math.round(px*7.6)+'px');
    sh.style.setProperty('--shd1', Math.round(px*1.8)+'px');
  }, 6, 20, '.lvlwrap', m);
  shWarn_(sh, r); return r;
}
/* 収まらない時は黙って溢れさせない。画面にだけ理由を出す（紙には出さない） */
function shWarn_(sheet, r){
  var w=sheet.querySelector('.sh-warn');
  if(r&&!r.fits){
    if(!w){ w=document.createElement('div'); w.className='sh-warn'; sheet.insertBefore(w, sheet.firstChild); }
    w.textContent='1枚に収まりません（人数か氏名が長すぎます）。紙が複数枚になります。';
  }else if(w&&w.parentNode){ w.parentNode.removeChild(w); }
}
/* ═══════════ 印刷 — 共通モジュール su-print へ委譲（2026-09-12 M2-a）═══════════
   CM表・居室一覧・介護度別・家族情報・病歴薬・薬効辞書の6帳票を SUPrint.define で宣言する。
   @page の注入・採寸窓・後始末・用紙/余白/収め方の設定画面はモジュールが受け持つ。
   ★このファイルには【まだ移していない印刷】が同居している（誕生日一覧・食形態一覧・個票・A4様式）。
     それらは facesheet.html と逐語同一の資産で、facesheet と同時に移すまで旧方式のまま。
     同居のあいだ、移していない画面で印刷した時に「最後に見ていた帳票」の用紙が乗らないよう、
     各ビューに when（＝その帳票を画面に出している時だけ準備する）を必ず付ける。
   ★採寸そのものは既存の fit 関数をそのまま使う（fit.measure）。用紙1枚に収める考え方・
     安全余裕・警告の出し方は移行前と同じものを使い続ける（原則1・原則2）。 */
/* いま帳票を「画面に出している」か。ビューidだけ見ると、詳細画面（個票・A4様式）を刷る時にも
   用紙がA4横／A3横へ化ける（既存の mealViewActive_ が同じ穴を塞いでいる）。 */
function shViewActive_(kind){
  var sc=$('sc-list');
  return curView===kind && !!sc && sc.classList.contains('on');
}
/* su-print へ登録する7帳票。並びは画面のタブ順。 */
var RM_PRINT_VIEWS=['cm','room','lvl','fam','hist','md','cert','mf','pho'];
function definePrintViews_(){
  if(!window.SUPrint){
    toast('印刷モジュール（su-print.js）を読み込めていません。ページを再読み込みしてください');
    return;
  }
  function def(kind, spec){
    /* ★設定画面は開いた時と用紙を変えるたびに試算する（＝before を通って採寸が走り、
       画面に生きているシートの style と警告文を書き換える）。印刷せずキャンセルしても
       戻らないと、試算した用紙の文字サイズと「1枚に収まりません」がそのまま画面に残る。
       採寸を委譲しているビューは su-print 側の復元（apply/cssVar）に乗らないので、
       ここで style 属性と警告DOMを丸ごと退避・復元する（fitRoomSheets の saved と同じ作法）。 */
    var snap=null;
    function takeSnap(){
      var sels=(typeof spec.restoreSel==='function')?spec.restoreSel():(spec.restoreSel||[]);
      snap=sels.map(function(sel){
        var e=$(sel); if(!e) return null;
        var w=e.querySelector('.sh-warn');
        return [e, e.getAttribute('style'), w?w.textContent:null];
      });
    }
    function putSnap(){
      (snap||[]).forEach(function(t){
        if(!t) return;
        if(t[1]==null) t[0].removeAttribute('style'); else t[0].setAttribute('style', t[1]);
        var w=t[0].querySelector('.sh-warn');
        if(t[2]==null){ if(w&&w.parentNode) w.parentNode.removeChild(w); }
        else { if(!w){ w=document.createElement('div'); w.className='sh-warn'; t[0].insertBefore(w, t[0].firstChild); }
               w.textContent=t[2]; }
      });
      snap=null;
    }
    var base={
      root:'body', stamp:false, margin:10,
      /* ★後始末の保険は旧実装と同じ60秒のまま（3秒へ短くしない）。このツールは body 全体へ
         印刷CSSを当てる作りなので、プレビューを開いている最中に外れると紙面が別物になる。 */
      clearDelay:60000,
      when: function(){ return shViewActive_(kind); },
      /* 紙に何を出すかは既存の @media print（body.<kind>-on）が決める。
         before/after はそのクラスの付け外しだけを受け持つ（紙面の設計は移行前のまま）。
         ★ビュー固有の前後処理は onBefore/onAfter で足す（before/after を丸ごと差し替えると
           クラスの付け外しが抜ける）。 */
      before: function(){ takeSnap(); document.body.classList.add(kind+'-on'); if(spec.onBefore) spec.onBefore(); },
      after:  function(){
        document.body.classList.remove(kind+'-on');
        if(spec.onAfter) spec.onAfter();
        putSnap();                 /* ★試算・印刷でいじった画面側を元へ戻す */
        rmPaintPrintLabels_();     /* 保存した用紙を読み上げラベルへ即反映 */
      }
    };
    for(var k in spec) if(Object.prototype.hasOwnProperty.call(spec,k)
        &&k!=='onBefore'&&k!=='onAfter'&&k!=='restoreSel') base[k]=spec[k];
    SUPrint.define(kind, base);
  }
  /* 採寸は既存関数へ委ねる（su-print の採寸窓＝@media print を画面へ一時適用し、
     html/body を紙幅に固定した状態で呼ばれる）。
     ★need（必要寸法）は必ず数で埋める。fitHistSheet のように w/h を返さない関数があり、
       空のまま渡すと見込み枚数の計算が NaN になって「常に1枚」と表示される。
       返り値に無い時はシートの実寸を測って補う。 */
  function measureWith(fn, sel){
    return function(st){
      var r=fn(st.metrics);
      if(!r) return {};
      var w=r.w, h=r.h;
      if(!(w>0)||!(h>0)){
        var el=sel?$(sel):null;
        if(el){ w=Math.max(el.scrollWidth, Math.ceil(el.getBoundingClientRect().width));
                h=Math.max(el.scrollHeight, Math.ceil(el.getBoundingClientRect().height)); }
      }
      return {fontPx:r.size, need:{w:w||0, h:h||0}, diag:r};
    };
  }
  def('cm', { label:'現入居者家族CM表', paper:'A4 landscape', restoreSel:['cmSheet'],
    fit:{ mode:'height', measure: measureWith(fitCmSheet, 'cmSheet') },
    /* 画面の大きさ（倍率）へ戻す（2026-10-23）。紙の採寸は表の文字の大きさを直接書くため、
       シートの style を戻す putSnap だけでは表が紙の大きさのまま残る */
    onAfter: function(){ cmZoomRestore_(); } });
  def('lvl', { label:'介護度別一覧', paper:'A4 portrait', restoreSel:['lvlSheet'],
    fit:{ mode:'height', measure: measureWith(fitLvlSheet, 'lvlSheet') } });
  /* 居室一覧は1回の印刷で1階・2階の2枚。図の縦横比は原本どおりで動かさないので用紙と余白だけ。 */
  def('room', { label:'入居者居室一覧（1階・2階）', paper:'A4 landscape',
    allowUser:['paper','margin'], restoreSel:function(){ return roomSheetEls_().map(function(e){ return e.id; }); },
    fit:{ mode:'height', measure: function(st){
      var rs=fitRoomSheets(st.metrics);
      if(!rs||!rs.length) return {};
      var h=0, w=0;
      for(var i=0;i<rs.length;i++){ h+=rs[i].h; if(rs[i].w>w) w=rs[i].w; }
      return {fontPx:rs[0].size, need:{w:w, h:h}, diag:rs};
    } },
    pagesOf: function(st, dflt){
      var n=roomSheetEls_().length;
      return n||dflt;   /* 間取りの階の数だけ（2階建てなら1階・2階の2枚。各シートが1枚に収まることは採寸で保証） */
    } });
  /* 家族情報は文字サイズ固定（12px）＝収め方の対象外。縮めず複数ページに流すのが設計。 */
  def('fam', { label:'家族情報一覧', paper:'A3 portrait', margin:10, allowUser:['paper','margin'],
    restoreSel:['famSheet'],
    fit:{ mode:'none' },
    onBefore: function(){ wApplyFs($('famSheet'), 12); },
    /* ★印刷用に当てた文字サイズは必ず画面から外す。設定画面は用紙を変えるたびに
       見込み枚数を測り直す＝印刷しなくても before を通るので、戻さないと画面に残る。 */
    onAfter: function(){
      var sh=$('famSheet'); if(!sh) return;
      sh.style.removeProperty('--wfs'); sh.style.removeProperty('--wpad'); sh.style.removeProperty('--shd1');
    } });
  /* 病歴・薬は「1行に収まる率が基準以上で、かつページ数が最小の中でいちばん大きい文字」。
     高さ・幅の単純比較では書けないので、探索ごと既存関数へ委ねる。 */
  /* ★余白は HIST_PAGE_MM から渡す＝@page と採寸（HIST_PAGE_W/H）の出どころを1つに保つ。
     別々に書くと、余白を変えた時に紙と採寸が黙ってずれる（data-contracts の不変条件）。 */
  /* ★余白は職員に開放しない（allowUser に margin を入れない）。理由は2つ:
       ①@page と採寸（HIST_PAGE_W/H）の出どころを HIST_PAGE_MM の1つに保てる
       ②実測で A3縦・余白15mm の1条件だけ、見込み枚数が実枚数より1枚少なく出る。原因が
         特定できていないので、未解明の条件を職員に選ばせない（他11条件は一致・下の pagesOf 参照）。
     用紙は開放する（A3縦→A4縦・A3横は実測で見込み＝実枚数）。 */
  def('hist', { label:'病歴・薬一覧', paper:'A3 portrait', margin:HIST_PAGE_MM, allowUser:['paper'],
    restoreSel:['histSheet'],
    fit:{ mode:'height', measure: measureWith(fitHistSheet, 'histSheet') },
    /* 見込み枚数。採寸が数えた枚数（紙の割り方を模したもの）と、必要高さ÷紙高の単純計算の
       【多い方】を採る＝少なく見せない側へ倒す。
       ★既知の限界（2026-09-12 実測）: A3縦・余白15mm の1条件だけ、両方の見積りが2枚と出るのに
         実際は3枚になる（他11条件は一致）。原因は未特定（塊単位の改ページの模写が、この境界でだけ
         実際と1つずれる）。採寸の模写は【文字サイズの決定にも使っている】ので推測で触らない。
         代わりに上の allowUser から margin を外し、この条件に到達できないようにしてある。 */
    pagesOf: function(st, dflt){
      var d=st.fitted&&st.fitted.diag;
      var modeled=(d&&d.pages>0)?d.pages:0;
      return Math.max(modeled, dflt||1) || 1;
    } });
  /* 薬効辞書は採寸なし（複数ページにそのまま流す） */
  def('md', { label:'薬効辞書', paper:'A4 portrait' });
  /* 認定期限一覧（2026-09-26 追加）も採寸なし（人数が多い時は複数ページにそのまま流す。
     列見出しは各ページの先頭に繰り返す＝印刷CSSの .certtbl thead） */
  def('cert', { label:'要介護認定 期限一覧', paper:'A4 portrait' });
  /* 食形態一覧表（配布用・2026-10-15）。A4縦1枚に、文字をできるだけ大きく収める */
  def('mf', { label:'食形態一覧表（配布用）', paper:'A4 portrait', restoreSel:['mfSheet'],
    fit:{ mode:'height', measure: measureWith(fitMfSheet, 'mfSheet') } });
  /* 写真つき一覧（2026-12-02 本人指示・用紙は仮置き）。文字の大きさは固定（縮めない）で、人数が多い時は複数ページに流す。
     1人のカードはページをまたがない（印刷の CSS の .pho-card） */
  def('pho', { label:'写真つき一覧', paper:'A4 portrait', allowUser:['paper','margin'], restoreSel:['phoSheet'], fit:{ mode:'none' },
    /* 見込み枚数はカードを割らない送り方で数える（高さ÷紙の高さだと少なく出る）。多い方を採る＝少なく見せない */
    pagesOf: function(st, dflt){
      var n=0; try{ n=(window.RMPhoto&&RMPhoto.pagesOf)?RMPhoto.pagesOf(st.metrics.hPx):0; }catch(e){ n=0; }
      return Math.max(n||0, dflt||1);
    } });
  rmSyncPrintTarget_();
}
/* いま開いているタブを su-print の印刷対象にする。
   ★移していない画面（標準・階別・五十音・入居日・誕生日・食形態・詳細）では null を渡す。
     渡さないと、それらの画面で ⌘/Ctrl+P を押した時に最後の帳票の用紙・幅固定が乗る。 */
function rmSyncPrintTarget_(){
  if(!window.SUPrint) return;
  /* ★画面を移る時点で印刷の状態を落とす。afterprint も pagehide も matchMedia も来ない環境では
     保険タイマー（60秒）まで用紙指定と印刷用クラスが残り、その間に未移行の画面（誕生日一覧など）で
     印刷すると前の帳票の用紙が乗る。clear は冪等なので毎回呼んでよい。 */
  try{ SUPrint.clear(); }catch(e){}
  SUPrint.setActive(RM_PRINT_VIEWS.indexOf(curView)>=0?curView:null);
  rmPaintPrintLabels_();
}
/* 印刷ボタンの読み上げラベル。★可視テキスト（「A4横で印刷」等）を必ず含める
   （音声操作は画面に見えている文字で呼ぶため・WCAG 2.5.3）。7本まとめて付ける。 */
var RM_PRINT_BTN={cm:'cmPrint',room:'roomPrint',lvl:'lvlPrint',fam:'famPrint',hist:'histPrint',md:'mdPrint',cert:'certPrint',mf:'mfPrint',pho:'phoPrint'};
/* 各帳票の既定の用紙（definePrintViews_ の paper と同じ値。片方だけ変えない） */
var RM_PRINT_PAPER={cm:'A4 landscape',room:'A4 landscape',lvl:'A4 portrait',fam:'A3 portrait',
  hist:'A3 portrait',md:'A4 portrait',cert:'A4 portrait',mf:'A4 portrait',pho:'A4 portrait'};
/* ★ボタンの文字は「🖨️ 印刷（A4横）」の形にそろえ、かっこの中はその帳票で【いま使う用紙】を出す
   （2026-10-16 代表者の決定）。設定画面で用紙を変えたら、ボタンの文字も変わる＝文字と紙がずれない */
function rmPaintPrintLabels_(){
  if(!window.SUPrint) return;
  Object.keys(RM_PRINT_BTN).forEach(function(kind){
    var btn=$(RM_PRINT_BTN[kind]); if(!btn) return;
    var paper=RM_PRINT_PAPER[kind]||null;
    try{ var pf=SUPrint.prefs(kind).get(); if(pf&&pf.paper) paper=pf.paper; }catch(e){}
    if(paper&&SUPrint.paperLabel){
      var pl=String(SUPrint.paperLabel(paper)).replace(/\s+/g,'');
      btn.textContent='🖨️ 印刷（'+pl+(kind==='room'?'・1階と2階の2枚':'')+'）';
    }
    var txt=(btn.textContent||'').replace(/^\s*🖨️\s*/,'').trim();
    btn.setAttribute('aria-haspopup','dialog');
    btn.setAttribute('aria-label', txt+' — 用紙と余白の設定を開く');
  });
}
/* 印刷ボタン: 用紙・余白・収め方を選ぶ設定画面を開く */
function rmPrint_(kind){
  if(!window.SUPrint){ toast('印刷モジュール（su-print.js）を読み込めていません'); return; }
  if(!shViewActive_(kind)) return;
  /* ★病歴・薬一覧は効能列を持つので、薬効辞書（med_dict）が届くまで待ってから設定画面を開く
     （2026-09-24 本人決定 Q2。詳細画面の印刷と同じ待ち方） */
  if(kind==='hist'){
    mdPrintGate_(function(){ return medsFxOk_()&&!mdMap&&getDeviceRole()!=='field'; },
      function(){ return shViewActive_('hist'); },
      function(){ SUPrint.openDialog(kind); });
    return;
  }
  /* 写真つき一覧は、写真の読み込みと施設情報（紙の見出しの施設名）を待ってから設定画面を開く（2026-12-02） */
  if(kind==='pho'){
    if(window.RMPhoto) RMPhoto.printGate(function(){ if(shViewActive_('pho')) SUPrint.openDialog(kind); });
    return;
  }
  if(kind==='mf'){ var mfWas=mfDate; mfDateFresh_(); if(mfDate!==mfWas) renderRoster(); }   /* 日をまたいだ時だけ、更新日を今日にして描き直してから開く */
  SUPrint.openDialog(kind);
}
/* ═══════════ 家族情報一覧・病歴薬一覧（2026-09-04 指示）═══════════
   スプレッドシート「入居者情報」の【家族情報一覧】【病歴・薬】と同じ列で一覧にする。
   ★在籍者のみ・五十音順（CM表・介護度別と同じ母集団 shBase）。
   ★家族・病名・処方は【共有名簿にも getBulk にも無い】。1名ずつ getResident で取る。
     在籍32名で32回。同時に5本までにして、進み具合を画面に出す（無言で30秒待たせない）。
   ★取れなかった方は【空欄にせず「取得できず」と出す】。空欄だと「家族なし」「薬なし」に読める。
   ★読み取り専用。この2ビューはマスタを1バイトも更新しない。
   ★2026-10-28（本人指示）: まず GAS の getListFull で在籍者の5項目（家族・病名・病名の旧自由文・既往歴・定期薬）を1回で読む。
     1人ずつだと在籍40名ほどで40往復・約3.5MB を受け取り、使うのは約30KB だけだった。
     読み取り口の無い古い GAS（不明なaction）・通信の失敗の時は全員を、rows に居ない方（名簿とシートのずれ）だけは、今までどおり1人ずつ取る。
     rows の行は「オブジェクトで id が null でない」ものだけを使う（受け取った値を信じない）。 */
var fullMap=null, fullLoading=false, fullErr='', fullDone=0, fullTotal=0, fullBad=null, fullGen=0;
function fullEnsure(force){
  /* ★現場端末では取りに行かない（薬効辞書の mdLoad_ と同じ。fullMap は処方を持つ） */
  if(getDeviceRole()==='field') return;
  if(fullLoading) return;
  if(fullMap&&!force) return;
  if(!rmOn_()){ fullErr='入居者マスタの接続先が入っていません。接続設定の「入居者マスタ・フェイスシート」にURLと合言葉を入れてください（画面下の「☁️ 同期設定」からも入れられます）'; paintShBars(); return; }
  var ids=shBase().map(function(r){ return r.id; });
  /* 名簿をまだ一度も受け取っていない（控えも無い）間は「在籍者が居ません」と決めつけない。名簿が届くと名簿の受け取り（refreshRoster）が呼び直す
     （写真つき一覧のまま開くと、名簿が届くまでの一瞬この文が出ていた・全体の見直し 2026-12-03） */
  if(!ids.length){ if(!rosterFetchedAt_&&!(roster&&roster.length)){ paintShBars(); return; } fullErr='在籍者が居ません'; paintShBars(); return; }
  var gen=++fullGen;
  fullLoading=true; fullErr=''; fullDone=0; fullTotal=ids.length;
  var got={}, bad=[], LANES=5;
  paintShBars();
  /* 1人ずつ取る道（同時5本）。list に渡した方だけを取る */
  function oneByOne(list){
    var i=0;
    function next(){
      if(gen!==fullGen) return Promise.resolve();          /* 取り直しに追い越されたら捨てる */
      if(i>=list.length) return Promise.resolve();
      var id=list[i++];
      return apiGet({action:'getResident',id:id},30000).then(function(d){
        if(gen!==fullGen) return;                            /* 世代が変わった後に届いた応答は控えにも入れない */
        var rec=(d&&d.record)||null;
        if(rec&&rec.id!=null) got[String(id)]=rec; else bad.push(id);
      }).catch(function(){ bad.push(id); })
        .then(function(){ if(gen!==fullGen) return; fullDone++; paintShBars(); return next(); });
    }
    var lanes=[]; for(var k=0;k<LANES;k++) lanes.push(next());
    return Promise.all(lanes);
  }
  /* まとめて読む道。戻り値は「1人ずつ取る方の id の並び」（世代が変わっていたら null＝何もしない） */
  apiGet({action:'getListFull'},60000).then(function(d){
    if(gen!==fullGen) return null;                          /* 世代が変わった後に届いた応答は控えにも入れない */
    if(!d||!Array.isArray(d.rows)) return ids;              /* rows が無い応答は古い GAS とみなして全員を1人ずつ */
    var byId=Object.create(null);
    d.rows.forEach(function(row){
      if(!row||typeof row!=='object'||Array.isArray(row)||row.id==null) return;
      var k=String(row.id);
      if(!(k in byId)) byId[k]=row;                         /* 同じ id が2つ来たら先の行（GAS と同じ先勝ち） */
    });
    var rest=[];
    ids.forEach(function(id){ var k=String(id); if(k in byId) got[k]=byId[k]; else rest.push(id); });
    fullDone=ids.length-rest.length; paintShBars();
    return rest;
  }, function(e){
    if(gen!==fullGen) return null;
    /* ★古い GAS の「不明なaction」以外で断られた時だけ記録に残す。黙って1人ずつに戻ると、
       新しい GAS を配った後も遅いままなのに誰も気づけない（記録するのは失敗の種類だけ） */
    var em=String((e&&e.message)||'');
    if(em.indexOf('不明なaction')<0){
      try{ if(window.SUErrors&&typeof window.SUErrors.note==='function') window.SUErrors.note('まとめ読みの失敗', em==='タイムアウト'?'タイムアウト':String((e&&e.name)||'Error').slice(0,40), 'master:listFull'); }catch(_){}
    }
    return ids;                                             /* 古い GAS（不明なaction）・通信の失敗は全員を1人ずつ */
  }).then(function(rest){
    if(rest===null||gen!==fullGen) return;
    if(rest.length) return oneByOne(rest);
  }).then(function(){
    if(gen!==fullGen) return;
    /* ★1件も取れなければ成功として扱わない（全員空欄の帳票を正しい結果として刷らせない） */
    if(!Object.keys(got).length){ fullErr='取得できませんでした'; return; }
    fullMap=got; fullBad=bad;
  }).catch(function(){ if(gen===fullGen) fullErr='取得できませんでした（通信）'; })
    .then(function(){
      if(gen!==fullGen) return;
      fullLoading=false; paintShBars();
      /* 薬効辞書の一覧（md）も描き直す（2026-11-03）。辞書の方が先に届くと、辞書の側の描き直しは済んだ後なので、
         ここで描き直さないと表が「取得しています… 0 / N名」のまま止まっていた。
         書きかけ（mdEdits 等）は入力の度にメモリへ控えてあるので描き直しで消えない。表の中で入力している最中だけは
         入力の場所を動かさないよう描き直さない（その時は上の paintShBars で帯の数だけ直す） */
      var mdTyping=curView==='md'&&document.activeElement&&document.activeElement.closest&&document.activeElement.closest('#rosterBox');
      if(curView==='fam'||curView==='hist'||curView==='pho'||(curView==='md'&&!mdTyping)){ renderRoster(); if(curView==='hist') fitHistSheet(); }
    });
}
function fullOf(r){ return (fullMap&&fullMap[String(r.id)])||null; }
/* ★取得できなかった理由は【全部】出す。1つでも欠けると、その列が全員空欄の紙になり
   「無い」と読まれる（getBulk が落ちれば負担割合が、辞書が落ちれば効能が空欄になる）。
   この画面自身が wCell と §12 で「空欄で刷らない」を明文化しているので、その例外を作らない。 */
/* 名簿をまだ一度も受け取っていない（控えも無い）か。この間は病名・定期薬の取得（fullEnsure）が待っている（2026-12-03 全体の見直し） */
function fullWaitRoster_(){ return !rosterFetchedAt_&&!(roster&&roster.length); }
var FULL_WAIT_NOTE='名簿をまだ受け取っていません（名簿が届くと取りに行きます）';
function shLoadNote(){
  var a=[];
  if(fullLoading) a.push('取得しています… '+fullDone+' / '+fullTotal+'名');
  else if(fullErr) a.push(fullErr);
  else if(!fullMap) a.push(fullWaitRoster_()?FULL_WAIT_NOTE:'未取得');   /* 名簿待ちの時は原因を出す（反証レビュー 2026-12-03） */
  else if(fullBad&&fullBad.length) a.push('取得できなかった方が '+fullBad.length+'名います');
  if(bkErr) a.push('介護度・負担割合を取得できませんでした（'+bkErr+'）');
  else if(!bkRows&&!bkLoading) a.push('介護度・負担割合が未取得です');
  if(mdErr) a.push(mdErr);
  else if(!mdDict&&!mdLoading) a.push('薬効辞書が未取得です（効能の列は空欄になります）');
  return a.join('　／　');
}
/* 値が無い時に空欄で出さない（空欄は「無い」と読まれる）。取れていない時は「取得できず」と書く */
function wCell(rec, v){
  if(!rec) return '<span class="w-empty">取得できず</span>';
  var t=String(v==null?'':v).trim();
  return t?esc(t):'';
}
/* ownBody=true の時、body は <tbody> を自前で含む（1人＝1 tbody の帳票用）。
   ftNote は脚注の末尾に足す凡例（省略時は従来と完全に同じ出力） */
function wSheet(id, title, cols, body, n, note, ownBody, ftNote){
  return '<div class="sh-sheet" id="'+id+'">'+
    '<div class="sh-hd"><div class="st1">'+esc(title)+'</div></div>'+
    (note?('<div class="lvl-other">'+esc(note)+'</div>'):'')+
    '<table class="wtbl"><colgroup>'+cols.map(function(c){
      return '<col style="width:'+c[2]+'%">'; }).join('')+'</colgroup>'+
    '<thead><tr>'+cols.map(function(c){ return '<th>'+esc(c[1])+'</th>'; }).join('')+'</tr></thead>'+
    (ownBody?body:('<tbody>'+body+'</tbody>'))+'</table>'+
    '<div class="sh-ft">'+n+'名　／　対象 在籍のみ・五十音順　／　印刷日 '+esc(shStamp())+
      (ftNote?('　／　'+esc(ftNote)):'')+'</div>'+
  '</div>';
}

/* ═══ 家族情報一覧（A3横・複数ページ）═══
   原本の列のうち、各種証の期限・寝具リース・同意確認書は【作らない】（管理者指示・2026-09-04。
   マスタに該当欄が無く、空欄の列を並べても意味がないため）。 */
/* ★家族は全員入るので、家族・電話・住所を広めに取る（2026-09-07 指示） */
/* ★介護度は数字だけとは限らない。histLv は「要支援1」「自立」等をそのまま返し、
   .wct は nowrap なので狭いと隣の列へ重なる。負担割合の「保護」も同様（2026-09-07 レビュー M-2）。 */
var FAM_COLS=[['no','No',3],['name','入居者',10],['lv','介護度',6],['pay','負担割合',6],
  ['em','緊急連絡先',13],['emtel','電話',11],['fam','家族',15],['famtel','電話',11],['addr','住所',25]];
function famPay(v){
  var t=String(v==null?'':v).trim();
  if(!t) return '';
  return /^[123]$/.test(t) ? (t+'割') : t;   /* 「保護」等はそのまま出す */
}
function famHtml(){
  var base=shBase();
  /* ★取得前に「全員 取得できず」の表を刷らせない（病歴薬と同じ作法） */
  if(!fullMap) return '<div class="sh-sheet" id="famSheet"><div class="loading">'+
    esc(shLoadNote()||'家族情報を取得しています…')+'</div></div>';
  var body=base.map(function(r0,i){
    var b=bkOf(r0), rec=fullOf(r0);
    var fam=(rec&&Array.isArray(rec.family))?rec.family:[];
    var n=fam.length;
    /* ★「家族」は登録している方を【全員】出す（緊急連絡先の方も含む）。
       「緊急連絡先」は緊急の印が付いた方【だけ】。2026-09-07 管理者指示。
       ★番号は家族の並び順で1回だけ振り、電話・住所・緊急連絡先にも同じ番号を使う。
       列ごとに数え直すと「①の電話」が別人のものになる。
       ★電話や住所が空の方はその列に出さない（番号が同じなので誰のものかは分かる）。 */
    function pick(get, only){
      return fam.map(function(f,k){
        if(!f) return '';
        if(only && !f.emergency) return '';
        var t=String(get(f)==null?'':get(f)).trim();
        return t?(famNo(k,n)+t):'';
      }).filter(Boolean).join('\n');
    }
    var v={no:(i+1), name:b.name||'', lv:histLv(b.careLevel), pay:famPay(b.copayRate),
           em:    pick(famWho, true),
           emtel: pick(function(f){ return f.phone; }, true),
           fam:   pick(famWho, false),
           famtel:pick(function(f){ return f.phone; }, false),
           addr:  pick(function(f){ return f.address; }, false)};
    return '<tr>'+FAM_COLS.map(function(c){
      if(c[0]==='no') return '<td class="wno">'+v.no+'</td>';
      if(c[0]==='name'||c[0]==='lv'||c[0]==='pay') return '<td class="wct">'+esc(v[c[0]])+'</td>';
      /* 電話は1つずつ1行に収める（折り返すと市外局番と番号が分かれて読みにくい） */
      var cls=(c[0]==='emtel'||c[0]==='famtel')?' class="ftel"':'';
      return '<td'+cls+'>'+wCell(rec, v[c[0]])+'</td>';
    }).join('')+'</tr>';
  }).join('');
  return wSheet('famSheet','家族情報一覧',FAM_COLS,body,base.length, shLoadNote());
}

/* ═══ 病歴・薬一覧（A3縦・複数ページ）═══
   原本の列どおり（過去の臨時薬だけは 2026-09-04 の指示で外した）。
   効能は薬効辞書（med_dict）から引き、薬剤師未確認のものには ＊ を付ける。
   ★2026-09-24 本人決定（案A・Q4）: 詳細画面・フェイスシートと同じ MedsEffect.resolveLines を通す。
     med_dict に無い薬は予備辞書（meds-effect-dict.js）で埋めて ＊（未確認）を付ける。
     med_dict が取れていない時は予備辞書だけで埋めない（効能列は空のまま・理由は注記に出る）。 */
/* ★過去の臨時薬は載せない（2026-09-04 管理者指示）。そのぶんの幅を内服へ回す。
   ★内服は「服薬時点まで含めて1行」に収まる幅を最優先で取る（32%）。 */
/* ★過去の臨時薬は載せない（2026-09-04 管理者指示）。そのぶんの幅を内服へ回す。
   ★内服は「服薬時点まで含めて1行」を最優先にするので、紙幅の46%を割り当てる。
     実測（2026-09-04・248行）: 中央値35桁・48桁以内が95%・最長81桁。
     A3縦の印字幅1047px×46% ＝ 約481px＝全角48桁（文字10px時）。 */
/* ★過去の臨時薬（2026-09-04）と頓服・外用等（同日の追加指示）は載せない。
   空いた幅は病名・既往歴へ多めに回す。この2列は rowspan で1人ぶんの高さを決めるため、
   狭いと行数が増えて【薬剤の行数より tbody が高くなり】紙が増える。 */
/* ★2026-09-08 管理者指示: 内服列が幅を取りすぎていたので狭め、効能との間に「服薬時点」を足した。
   幅は実データの桁数で決めた（在籍32名・内服248行の実測）:
     薬剤名＋用量 … 中央12桁／95%17桁／最大26桁
     服薬時点     … 中央 8桁／95%13桁／最大21桁
   17:13 の比で 26%:20% とし、病名・既往歴の幅（rowspan で1人ぶんの高さを決める）は変えない。 */
var HIST_COLS=[['no','No',3],['name','入居者',8],['lv','介護度',3],['dis','治療中の病気',16],
  ['past','既往歴',16],['med','内服（定期薬）',26],['time','服薬時点',20],['eff','効能',8]];
/* ★手で二重に持たない（片方だけ直すと採寸が黙ってずれる）。列の定義から引く */
function histColPct_(id, dflt){
  for(var i=0;i<HIST_COLS.length;i++) if(HIST_COLS[i][0]===id) return HIST_COLS[i][2];
  return dflt;
}
var HIST_MED_PCT=histColPct_('med',26);
var HIST_TIME_PCT=histColPct_('time',20);
var HIST_FIT_RATIO=0.95;    /* この割合が1行に収まる最大の文字サイズを選ぶ */
var HIST_FS_MAX=13;         /* 文字サイズの上限 */
var HIST_FS_MIN=8;          /* 下限。これより小さいと紙で読めない */
/* ★用紙の寸法は1箇所で持つ。余白を変えた時に採寸と @page が黙ってずれないようにする
   （HIST_MED_PCT を列定義から引いているのと同じ理由）。 */
var HIST_PAGE_MM=10;                                   /* @page の margin と必ず同じ値 */
/* ★@page の指定は su-print が spec.paper / spec.margin から作る（HIST_PAGE_CSS は廃止）。
   ここに残る HIST_PAGE_MM / _W / _H は「用紙が渡されなかった時の既定」＝画面描画時の採寸専用。 */
var HIST_PAGE_W=(297-HIST_PAGE_MM*2)*96/25.4;          /* A3縦の印字幅 */
var HIST_PAGE_H=(420-HIST_PAGE_MM*2)*96/25.4;          /* A3縦の印字高さ */
function histDiseases(rec){
  if(!rec) return '';
  /* 様式の病名表（diseases）があればそれを使い、無ければ旧自由文（currentDiseases）に落とす */
  if(Array.isArray(rec.diseases)&&rec.diseases.length){
    return rec.diseases.map(function(d){
      if(!d) return '';
      var t=String(d.name||'').trim();
      if(!t) return '';
      var sub=[String(d.onset||'').trim(), String(d.hospital||'').trim()].filter(String).join('・');
      return sub?(t+'（'+sub+'）'):t;
    }).filter(String).join('\n');
  }
  return String(rec.currentDiseases||'').trim();
}
/* 介護度は数字だけ出す（2026-09-04 管理者指示）。要支援・未登録は元の文字のまま
   （勝手に落とすと「介護度が無い方」と「要支援の方」が紙で同じに見える）。 */
function histLv(v){
  var n=lvNum(v);
  return n ? String(n) : String(v==null?'':v).trim();
}
/* ★1人ぶんを【薬剤1つ＝1行】に割る（2026-09-04 管理者指示）。
   内服と効能を別セルの改行で並べていた時は、内服のどれかが折り返すと以後の効能が
   1行ずつ下へずれて【別の薬の効能】が並んだ。行そのものを分ければ構造的にずれない。
   氏名・病名・既往歴・頓服は rowspan でまとめる（原本と同じ見え方）。 */
function histHtml(){
  var base=shBase();
  if(!fullMap) return '<div class="sh-sheet" id="histSheet"><div class="loading">'+
    esc(shLoadNote()||'病歴・薬を取得しています…')+'</div></div>';
  /* ★部品が古い・読めない時は表そのものを出さない（medSplit_ も照合キーも部品の中にある） */
  var fxOk=medsFxOk_();
  if(!fxOk) return '<div class="sh-sheet" id="histSheet"><div class="loading">'+esc(MEDS_FX_NG)+'</div></div>';
  var anyMark=false;
  var body=base.map(function(r0,i){
    var b=bkOf(r0), rec=fullOf(r0);
    var med=rec?String(rec.medsRegular||''):'';
    var lines=med.split(/\r?\n/).map(function(x){ return x.trim(); }).filter(String);
    if(!lines.length) lines=[''];
    /* ★効能は1本の規則（resolveLines）で引く。行数は入力と必ず同じ＝内服の行と揃う */
    var effs=(mdMap&&fxOk)?MedsEffect.resolveLines(lines, mdMap):null;
    if(effs&&effs.length!==lines.length) effs=null;   /* 行数がずれたら効能を出さない（別の薬の効能を並べない） */
    if(effs) for(var q=0;q<effs.length;q++) if(effs[q].mark) anyMark=true;
    var span=lines.length;
    var head=[
      '<td class="wno" rowspan="'+span+'">'+(i+1)+'</td>',
      '<td class="wct hnm" rowspan="'+span+'">'+esc(b.name||'')+'</td>',
      '<td class="wct" rowspan="'+span+'">'+esc(histLv(b.careLevel))+'</td>',
      '<td rowspan="'+span+'">'+wCell(rec, histDiseases(rec))+'</td>',
      '<td rowspan="'+span+'">'+wCell(rec, rec?String(rec.pastHistory||''):'')+'</td>'
    ].join('');
    var rows='';
    for(var k=0;k<lines.length;k++){
      var eff=effs?esc(effs[k].text+effs[k].mark):'';
      /* ★内服列は「薬剤名＋用量」、服薬時点列は「1錠分1 夕食後」等（2026-09-08 管理者指示）。
         効能は従来どおり mdDrugName で引く（resolveLines の中で。この分け方とは別経路。上のコメント参照）。 */
      var pt=medSplit_(lines[k]);
      rows+='<tr>'+(k===0?head:'')+
        '<td class="hmed">'+(lines[k]?esc(pt.name):(rec?'':'<span class="w-empty">取得できず</span>'))+'</td>'+
        '<td class="htime">'+esc(pt.use)+'</td>'+
        '<td class="heff">'+eff+'</td></tr>';
    }
    return '<tbody class="hgrp">'+rows+'</tbody>';
  }).join('');
  /* ＊の凡例は列見出しでなく脚注に置く（2026-09-24 本人決定）。＊が1つも無い紙には出さない */
  return wSheet('histSheet','病歴・薬一覧',HIST_COLS,body,base.length, shLoadNote(), true,
    anyMark?MEDS_MARK_NOTE:'');
}

/* この2つは1枚に収まらない（原本も521行/656行）。文字を無理に縮めず、読める大きさを保ったまま
   複数ページで刷る。見出しは印刷CSSで各ページの先頭に繰り返す。 */
function wApplyFs(sheet, px){
  if(!sheet) return;
  sheet.style.setProperty('--wfs', px+'px');
  sheet.style.setProperty('--wpad', (px>=12?3:2)+'px');
  sheet.style.setProperty('--shd1', Math.round(px*1.8)+'px');
}
/* 病歴・薬の文字サイズを【紙の幅】を基準に決める（2026-09-04 管理者指示）。
   ★画面の幅で決めてはいけない。窓の広さで紙の中身が変わってしまう。
   ★狙いは「他より極端に長い記載でなければ1行に収まる」。全部を1行にしようとすると
     最長81桁に引きずられて全体が読めない大きさになるので、95%を基準にする。
   ★測るのは実データの文字幅（span を作って実測）。桁数の決め打ちだと、半角と全角、
     メーカー名のかっこ書きで簡単に外れる。 */
function fitHistSheet(m){
  var sh=$('histSheet'); if(!sh||!sh.offsetParent) return null;
  /* ★用紙。m があれば su-print が確定した実際の用紙、無ければ従来どおり A3縦10mm（同値） */
  var PGW=m?m.wPx:HIST_PAGE_W, PGH=m?m.hPx:HIST_PAGE_H;
  /* ★2026-09-08 追加: 内服だけでなく【服薬時点も】測る。片方しか測らないと、
     測らなかった列が折り返して行が高くなり、紙が増えたまま「1行に収まっている」と判定する。
     測るのは列ごとに違う幅なので、文字列と幅を組にして持つ。 */
  var cells=sh.querySelectorAll('td.hmed'), tcells=sh.querySelectorAll('td.htime');
  if(!cells.length){ wApplyFs(sh,11); return null; }
  var texts=[], i;
  var colPx=PGW*HIST_MED_PCT/100 - 14;    /* 左右の余白ぶんを引く */
  var colPxT=PGW*HIST_TIME_PCT/100 - 14;
  for(i=0;i<cells.length;i++){ var t=cells[i].textContent.trim(); if(t) texts.push([t,colPx]); }
  for(i=0;i<tcells.length;i++){ var t2=tcells[i].textContent.trim(); if(t2) texts.push([t2,colPxT]); }
  if(!texts.length){ wApplyFs(sh,11); return null; }
  var probe=document.createElement('span');
  probe.style.cssText='position:absolute;visibility:hidden;white-space:nowrap;left:-9999px;top:0';
  probe.style.fontFamily=getComputedStyle(sh).fontFamily;
  document.body.appendChild(probe);
  function okRatio(px){
    probe.style.fontSize=px+'px';
    var n=0;
    for(var k=0;k<texts.length;k++){
      probe.textContent=texts[k][0];
      if(probe.offsetWidth<=texts[k][1]) n++;      /* ★各セルを【その列の幅】で見る */
    }
    return n/texts.length;
  }
  /* ★選び方（2026-09-04 追加指示「なるべくA3縦1枚に」）:
       ①内服が1行に収まる割合が HIST_FIT_RATIO 以上 かつ
       ②【ページ数がいちばん少ない】中で、いちばん大きい文字。
     32名・248薬剤なので1枚には物理的に入らない。小さくすればページは減るが、
     ある所から先は行数が下限に達して【小さくしても減らない】。その手前で止めるのが最良点。
     実測（2026-09-04・頓服列を外した後）: 11px＝4ページ／10px＝4／9px＝3／8px＝3／7px＝3。
     ＝9px が「3ページを出す最大の文字」。
     ★★採寸のあいだは【紙と同じ幅・余白】に固定する。画面のままだと表の幅が 948px（.scr の
       max-width 980px − padding）で、紙の 1047px より約1割狭い。1行率は紙基準で数えているのに
       高さだけ画面基準で測ると、同じセルについて2つの条件が食い違う。しかも窓を狭めた端末では
       さらに縮んで【同じデータ・同じ紙なのに、押した端末の窓幅で紙の文字サイズが変わる】。
       この関数の冒頭に書いたとおり、それは避けなければならない。 */
  var tblEl=sh.querySelector('table');
  var best=HIST_FS_MIN, ratio=0, bestPages=Infinity, over=0;
  var savedW=sh.style.width, savedP=sh.style.padding;
  /* ★紙のページ割りを模す。ceil(全体の高さ÷ページ高) では次の4つを数え落とす:
       ①各ページ先頭で繰り返す thead ②見出し・注記・脚注 ③break-inside:avoid による
       ページ下端の余白（1人ぶんの塊が丸ごと次ページへ送られる）。いずれもページを増やす側。 */
  function pagesFor(){
    if(!tblEl) return 1;
    var headH=tblEl.tHead?tblEl.tHead.offsetHeight:0;
    var extra=Math.max(0, sh.offsetHeight-tblEl.offsetHeight);   /* 見出し＋注記＋脚注 */
    var gs=tblEl.querySelectorAll('tbody.hgrp');
    var avail=PGH-extra-headH, pages=1, y=0;
    for(var gi=0;gi<gs.length;gi++){
      var h=gs[gi].offsetHeight;
      if(y && y+h>avail){ pages++; y=0; avail=PGH-headH; }
      y+=h;
    }
    return pages;
  }
  try{
    sh.style.padding='0'; sh.style.width=Math.round(PGW)+'px';   /* 印刷CSSと同条件 */
    for(var px=HIST_FS_MAX;px>=HIST_FS_MIN;px--){
      var rr=okRatio(px);
      if(rr<HIST_FIT_RATIO) continue;               /* 1行に収まらない大きさは採らない */
      wApplyFs(sh, px);
      var pages=pagesFor();
      /* 同じページ数なら大きい方を残す（先に見た方＝大きい方が勝つ） */
      if(pages<bestPages){ bestPages=pages; best=px; ratio=rr; }
    }
    if(!isFinite(bestPages)) ratio=okRatio(HIST_FS_MIN);   /* どの大きさでも1行にならない時 */
    wApplyFs(sh, best);
    /* ★M-2: 1人ぶんに使える高さは【2ページ目以降＝ページ高 − 繰り返す thead】。
       ページ高そのままで見ると、その差の帯域で警告が出ないまま紙が割れる。 */
    var headH2=tblEl&&tblEl.tHead?tblEl.tHead.offsetHeight:0;
    var limit=PGH-headH2;
    over=0;
    var gs2=sh.querySelectorAll('tbody.hgrp');
    for(var gj=0;gj<gs2.length;gj++) if(gs2[gj].offsetHeight>limit) over++;
    bestPages=pagesFor();
  }finally{
    /* ★例外が出ても、画面のフォントと幅を必ず元に戻す（途中で試したサイズのまま残さない） */
    try{ wApplyFs(sh, best); }catch(e2){}
    sh.style.width=savedW; sh.style.padding=savedP;
    if(probe.parentNode) probe.parentNode.removeChild(probe);
  }
  /* ★1人ぶん（tbody）が1ページに収まらないと break-inside:avoid は無視され、rowspan が
     ページ境界で割れる。割れた続きのページには氏名も介護度も出ないので【誰の処方か分からない紙】になる。
     黙って出さず、画面にだけ知らせる（印刷CSSで .sh-warn は消える）。判定は上の try の中で済ませた。 */
  var w2=sh.querySelector('.sh-warn');
  if(over||ratio<1){
    if(!w2){ w2=document.createElement('div'); w2.className='sh-warn'; sh.insertBefore(w2, sh.firstChild); }
    w2.textContent=(over?('1ページに収まらない方が '+over+'名います（紙が途中で割れ、続きのページに氏名が出ません）。'):'')+
      (ratio<1?('内服が1行に収まらない記載が '+Math.round((1-ratio)*texts.length)+'件あります。'):'');
  }else if(w2&&w2.parentNode){ w2.parentNode.removeChild(w2); }
  return {size:best, ratio:Math.round(ratio*100)/100, lines:texts.length,
          colPx:Math.round(colPx), overPage:over, pages:bestPages};
}
/* ★shHistFitted_（ボタン経路と beforeprint の二度打ち防止）は不要になった。
   su-print は準備済みかを state で見るので、1回の印刷で採寸が2度走ることが構造的に起きない。 */
/* ═══════════ 入居者居室一覧（部屋番号割当表）2026-09-08 管理者指示 ═══════════
   紙の原本（1階・2階の2枚）を模して、間取りの箱をそのまま並べる。
   ★氏名は【マスタの居室番号から引く】。図に氏名を書き込まない（書くと入退去のたびに
     コードを直すことになり、必ず現実とずれる。実際、原本の写真では 220 に氏名があるが
     いまは空室）。
   ★間取り（どの箱がどこにあるか・厨房や機能訓練室などの名前）は建物の形なので定数に持つ。
   ★居室に固定の用途がある場合（101〜105 の倉庫・102 応接室・201 洗濯場）は note に書く。
     その部屋に入居者が登録されたら【氏名が勝つ】（用途が変わった時に黙って古い表示を出さない）。

   ── セルの書き方 ──
   {r:行, c:列, rs:縦の連結, cs:横の連結, room:'116'}            … 居室（番号＋氏名）
   {r:…, c:…, t:'厨房'}                                          … 固定の名前の箱
   {r:…, c:…, t:'', sides:'lt'}                                  … 罫線を一部だけ引く箱
        sides は l/t/r/b の組み合わせ。省略＝四方すべて。
        原本には「厨房の左下がリネンに切り取られている」ようなL字の箱があり、
        4辺すべてを引くと箱が割れて見えるので、辺を選べるようにしてある。 */
/* ★2026-09-24: 間取り図のデータは施設情報（facility-profile.json の roomPlan・su-facility.js）へ移した。
   形（上の説明どおり）は変えていない。無ければ居室一覧は「設定されていません」と出す */
function roomPlanData(){
  return (window.SUFacility && typeof SUFacility.roomPlan==='function' && SUFacility.roomPlan()) || {};
}
/* 施設情報が後から届いた時に、居室一覧を描き直す（2026-10-23 代表者の指示）。
   ★端末に施設情報の控え（su_facility_json_v1）が無く、facility-profile.json の応答が遅いと、居室一覧は届く前に
     「間取り図が設定されていません」で描き終わり、届いた後も描き直さなかった（架空データ・2.5秒の遅れで再現）。
   ★SUFacility.onReady は読めた時（読めないと分かった時も）に1回だけ呼ぶ。居室一覧を開いていて、描いた時と
     間取りが違う時だけ描き直す（控えのある端末では、控えとサーバーの間取りが同じなら何もしない＝描画を増やさない）。
   ★onReady は読み込み済みならその場で呼ぶので、init（DOMContentLoaded の現場端末の守り・印刷の登録）が済んだ後へ回す。
   ★印刷の準備中（body.su-printing）は描き直さない（刷っている紙面を作り直さない）。終わるのを待ってから1回だけ。
     この画面は印刷の後始末の保険を60秒にしている（definePrintViews_ の clearDelay）ので、待つのはそれより長い65秒まで。
     待つ間も毎回、居室一覧・事務所PCのままかを確かめ直す。現場端末では何もしない */
var rmRoomPlanSig_=null;
function rmRoomOnFacility_(tries){
  if(curView!=='room'||getDeviceRole()==='field') return;
  if(document.body&&document.body.classList.contains('su-printing')){
    if((tries||0)<130) setTimeout(function(){ rmRoomOnFacility_((tries||0)+1); },500);
    return;
  }
  var sig=null; try{ sig=JSON.stringify(roomPlanData()); }catch(e){ sig=null; }
  if(sig!==null&&sig===rmRoomPlanSig_) return;
  /* 描き直しの例外は外に出さないまま、記録だけ残す（2026-10-27・改善プロンプト第6弾の2）。
     ★種類は保存・同期の失敗と分ける。渡すのは例外の名前（TypeError 等）だけ＝例外の文・名簿の中身は送らない
     ★記録できなくても続きの動きは変えない（note の呼び出しも try で包む） */
  try{ renderRoster(); }catch(e){ try{ if(window.SUErrors&&typeof window.SUErrors.note==='function') window.SUErrors.note('描き直しの失敗', String((e&&e.name)||'Error').slice(0,40), 'master:roster.render'); }catch(_){} }
}
document.addEventListener('DOMContentLoaded',function(){
  try{ if(window.SUFacility&&typeof SUFacility.onReady==='function') SUFacility.onReady(function(){ setTimeout(rmRoomOnFacility_,0); }); }catch(e){}
});
/* 居室番号 → 在籍者。★同じ番号に2名いることが実際にある（実測 2026-09-08: 208 が2名）ので、
   先に見つけた1名で切り捨てず【配列で持つ】。捨てると片方の方が紙から消える。 */
function roomOccupants(){
  var m=Object.create(null);
  (roster||[]).forEach(function(r){
    if(!r||r.active===false) return;
    var k=String(r.room==null?'':r.room).trim();
    if(!k) return;
    (m[k]=m[k]||[]).push(r);
  });
  for(var k2 in m) if(Object.prototype.hasOwnProperty.call(m,k2)) m[k2].sort(byKana);
  return m;
}
function roomSideCls(sides){
  if(sides==null) return '';
  var out=' rp-nb';
  ['l','t','r','b'].forEach(function(x){ if(String(sides).indexOf(x)>=0) out+=' rp-'+x; });
  return out;
}
/* 間取り図の数（列幅・行高・縦横比・マスの位置）は数に直してから style に入れる（2026-10-16・設定の値が属性を抜けないように）。
   正しい設定では今までと同じ文字列になる（1.5→'1.5'・'12'→'12'） */
function rpNum_(x, d){ var n=Number(x); return (isFinite(n) && n>0) ? n : d; }
function roomCellHtml(cl, occ){
  var st='grid-row:'+rpNum_(cl.r,1)+' / span '+rpNum_(cl.rs,1)+';grid-column:'+rpNum_(cl.c,1)+' / span '+rpNum_(cl.cs,1)+';';
  if(cl.room){
    var who=occ[cl.room]||[];
    /* ★氏名の後ろに「様」を付けない（画面・紙とも・代表者の決定 2026-10-23）。氏名の文字は1文字も直さない */
    var body = who.length
      ? who.map(function(x){ return esc(String(x.name||'').trim()); }).join('<br>')
      : (cl.note?esc(cl.note):'');
    /* ★2名以上は「同じ番号に2名」と分かる形で両方出す（黙って1名にしない） */
    return '<div class="rp-cell rp-room'+(who.length>1?' rp-dup':'')+'" style="'+st+'">'+
      '<div class="rp-no">'+esc(cl.room)+'</div>'+
      '<div class="rp-nm">'+body+'</div></div>';
  }
  return '<div class="rp-cell'+roomSideCls(cl.sides)+'" style="'+st+'">'+
    (cl.t?('<div class="rp-lb">'+esc(cl.t)+'</div>'):'')+'</div>';
}
function roomFloorHtml(key){
  var p=roomPlanData()[key], occ=roomOccupants();
  /* ★列幅・行高・縦横比はすべて原本の実測値。図の形を計算で作らない
     （2026-09-08 管理者指示「居室のサイズや罫線の位置など、全て全く同じように」）。 */
  var st='grid-template-columns:'+p.cols.map(function(x){return rpNum_(x,1)+'fr'}).join(' ')+';'+
         'grid-template-rows:'+p.rows.map(function(x){return rpNum_(x,1)+'fr'}).join(' ')+';'+
         'aspect-ratio:'+rpNum_(p.ar[0],1)+' / '+rpNum_(p.ar[1],1)+';';
  return '<div class="sh-sheet rp-sheet" id="roomSheet_'+esc(key)+'">'+
    '<div class="rp-hd'+(p.align==='left'?' rp-hd-l':'')+'">'+esc(p.title)+'</div>'+
    '<div class="rp-body">'+
      '<div class="rp-grid" style="'+st+'">'+p.cells.map(function(c){return roomCellHtml(c,occ)}).join('')+'</div>'+
    '</div>'+
    '<div class="sh-ft">'+roomFtNote(key,occ)+'　／　印刷日 '+esc(shStamp())+'</div>'+
  '</div>';
}
/* 脚注。★人数は【この紙に出た方】で数える。名簿の在籍数を出すと、居室番号が図に無い方が
   いた時に「32名」と書いてあるのに紙には31名しか出ていない紙になる。 */
function roomFtNote(key,occ){
  var RP=roomPlanData(), p=RP[key], n=0, dup=0, rooms=Object.create(null), all=Object.create(null), fk;
  /* ★「図に無い居室番号」は【全階ぶんの図】と突き合わせる。この階だけで見ると、
     もう一方の階の番号が全部「図に無い」と並ぶ（実測で1階の脚注に2階の21室が出た）。 */
  for(fk in RP) if(Object.prototype.hasOwnProperty.call(RP,fk))
    RP[fk].cells.forEach(function(c){ if(c.room) all[c.room]=1; });
  p.cells.forEach(function(c){ if(c.room){ rooms[c.room]=1; var w=occ[c.room]||[]; n+=w.length; if(w.length>1) dup++; } });
  var out=[], k;
  for(k in occ) if(Object.prototype.hasOwnProperty.call(occ,k) && !all[k]) out.push(k);
  return n+'名'+(dup?('　／　★同じ居室に2名以上 '+dup+'室'):'')+
         (out.length?('　／　★図に無い居室番号 '+out.map(esc).join('・')):'')+   /* 居室番号は名簿の入力＝esc を通す（2026-10-16 全数点検） */
         '　／　対象 在籍のみ';
}
function roomHtml(){
  if(!roster||!roster.length) return '<div class="sh-sheet"><div class="loading">名簿を取得しています…</div></div>';
  var plan=roomPlanData(), keys=Object.keys(plan);
  try{ rmRoomPlanSig_=JSON.stringify(plan); }catch(e){ rmRoomPlanSig_=null; }   /* 描いた時の間取り（施設情報が届いた時に、変わった時だけ描き直す） */
  if(!keys.length) return '<div class="sh-sheet"><div class="loading">間取り図が設定されていません（施設情報 facility-profile.json の roomPlan）</div></div>';
  return keys.map(function(k){ return roomFloorHtml(k); }).join('');
}

