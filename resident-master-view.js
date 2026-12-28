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
/* ═══ 詳細画面のひと目カード・目次・欄をたたむ（2026-10-16 管理者指示・使いやすさ改善の第2弾）═══
   ★どれも画面だけ。紙の様式（.sheet）の中身・並び・寸法には触れない（原則2）。
   ★値は詳細画面と同じ記録（r）から出すだけ。新しく取りに行かない・書き込まない。
   ★たたんだ欄は「欄の見出しの文字」だけを端末に覚える（rmaster_fold）。氏名・記録は保存しない（原則11）。 */
var FOLD_KEY='rmaster_fold';
/* 医療支援経過の本文を、見出しごとに組み立てる（2026-10-20 代表者の決定・表示だけ）。
   記録の形（訪問診療アプリが入れる）: 「【Dr.へ伝えた内容】」の下に数行 →「【診察の結果】」の下に数行。
   ・【Dr.へ伝えた内容】の中身が「特変なし。」（句点なしも）の1行だけなら、見出しごと出さない
   ・【診察の結果】は【診察結果】と出す
   ・見出しの下の文は2文字下げる（折り返した行も同じ位置から始まるよう、行ごとに左の余白で下げる）
   ・空の行は詰める。下に何も無い見出しは出さない。見出しより前の文はそのまま。何も残らなければ '' を返す（その記録は出さない） */
var MEDLOG_HEAD_RE=/^[\s　]*(【[^】]{1,20}】)[\s　]*$/;
var MEDLOG_HEAD_RENAME={'【診察の結果】':'【診察結果】'};
var MEDLOG_DR_HEAD='【Dr.へ伝えた内容】', MEDLOG_DR_NOCHANGE=/^[\s　]*特変なし。?[\s　]*$/;
function medlogBodyHtml_(text){
  var secs=[], cur={head:null, lines:[]};
  String(text==null?'':text).split('\n').forEach(function(ln){
    var m=MEDLOG_HEAD_RE.exec(ln);
    if(m){ secs.push(cur); cur={head:m[1], lines:[]}; return; }
    if(String(ln).replace(/[\s　]/g,'')!=='') cur.lines.push(ln);
  });
  secs.push(cur);
  var out=[];
  secs.forEach(function(sec){
    if(sec.head===null){
      sec.lines.forEach(function(ln){ out.push('<div class="ml-l">'+esc(ln)+'</div>'); });
      return;
    }
    if(sec.head===MEDLOG_DR_HEAD && sec.lines.length===1 && MEDLOG_DR_NOCHANGE.test(sec.lines[0])) return;
    if(!sec.lines.length) return;   /* 下に何も書かれていない見出しは出さない（見出しだけの行を作らない） */
    out.push('<div class="ml-l ml-h">'+esc(MEDLOG_HEAD_RENAME[sec.head]||sec.head)+'</div>');
    sec.lines.forEach(function(ln){ out.push('<div class="ml-l ml-ind">'+esc(String(ln).replace(/^[\s　]+/,''))+'</div>'); });
  });
  return out.join('');
}
/* 医療支援経過で出さない行（2026-10-20 代表者の決定）。「■処方歴■」（記録の実際の書き方）と、指示の言い方「■処方■」、「■残なし■」を含む行、
   それに「処方:」「処方：」で始まる行（見出しの付かない処方の行も含め、全部出さない＝同日の追加指示）。
   ★行の途中に「処方」の字があるだけの行（所見の文など）は出す */
var MEDLOG_HIDE_RE=/■処方歴?■|■残なし■|^[\s　]*処方[\s　]*[:：]/;
/* 処方の変更の印（2026-10-25 本人指示）。医療支援経過で出さない処方の行（MEDLOG_HIDE_RE）の中身を比べ、変わった記録に印を立てる。
   ★複数の病院・クリニックから処方がある方に対応（同日の追加指示）: 比べる相手は【同じ医療機関（clinic）】の、
     処方の行がある直前の記録（日付が前で、処方の行を持ついちばん新しい記録）。医療機関が交互に並んでも、入れ替わりだけでは立てない。
   ★その医療機関の最初の処方でも、ほかの医療機関の処方が前にある時は立てる（処方元が増えた＝薬剤情報に足す必要がある）。
     いちばん古い処方（どの医療機関の処方も前に無い）には立てない（比べる相手が無い）。
   ★医療機関名は全角半角・空白をそろえて比べる。空欄の記録（手入力）は空欄どうしで比べる。
   ★比べるのは処方の行だけ（■残なし■ は除く）。行の頭の印・空白（全角・半角・連続）・行の並びの違いは同じとみなす。処方の行が無い記録には立てない。
   ★同じ日付の中は保存の並びで先の方を新しいとみなす。医療機関名は片方がもう片方を含む名前（4文字以上）を同じとみなし、
     空欄（手入力）の後に医療機関名つきが初めて来た時は空欄の前回と比べる。
   list は保存の並びのまま（日付の新旧は問わない）。戻り値 {changed:[真偽…], clinics:医療機関の数（処方の行がある記録の、空欄を除く）}。
   表示だけで記録は変えない */
function medlogClinicKey_(c){
  var t=String(c==null?'':c); try{ t=t.normalize('NFKC'); }catch(e){}
  return t.replace(/[\s　]+/g,'');
}
function medlogRxChanged_(list){
  var arr=Array.isArray(list)?list:[], out=arr.map(function(){ return false; });
  /* 比べる中身: 処方の行（■残なし■ は残薬の知らせで処方の中身ではないので外す）。行の頭の印（■処方歴■・■処方■・処方:）を外し、
     空白をそろえ、並びを問わない（10/25 反証レビュー指摘2・3） */
  var keyOf=function(s){
    var ls=String((s&&s.text)||'').split('\n').filter(function(ln){ return MEDLOG_HIDE_RE.test(ln) && !/■残なし■/.test(ln); })
      .map(function(ln){ return ln.replace(/■処方歴?■/g,' ').replace(/^[\s　]*処方[\s　]*[:：]/,' ').replace(/[\s　]+/g,' ').trim(); }).filter(String);
    return ls.length?ls.sort().join('\n'):null;
  };
  /* 同じ日付の中は、保存の並びで先の方を新しいとみなす（手入力は先頭に足す・画面の上が新しい・指摘1） */
  var idx=arr.map(function(s,i){ return {i:i, d:String((s&&s.date)||''), c:medlogClinicKey_(s&&s.clinic), k:keyOf(s)}; })
    .sort(function(a,b){ return a.d<b.d?-1:a.d>b.d?1:b.i-a.i; });
  /* 医療機関名は、片方がもう片方を含む名前（4文字以上）を同じ医療機関とみなす（「医療法人…」の有無など・指摘4） */
  var known=[], canon=function(c){
    if(!c) return '';
    for(var j=0;j<known.length;j++){ var q=known[j]; if(q===c || (Math.min(q.length,c.length)>=4 && (q.indexOf(c)>=0 || c.indexOf(q)>=0))) return q; }
    known.push(c); return c;
  };
  var prev={}, any=false, names={}, n=0;
  idx.forEach(function(x){
    if(x.k===null) return;
    var c=canon(x.c);
    if(c&&!names[c]){ names[c]=1; n++; }
    var has=Object.prototype.hasOwnProperty;
    if(has.call(prev,c)){ if(x.k!==prev[c]) out[x.i]=true; }
    else if(c && has.call(prev,'')){ if(x.k!==prev['']) out[x.i]=true; }   /* 空欄（手入力）の後に医療機関名つきが初めて来た時は、空欄の前回と比べる（指摘3） */
    else if(any) out[x.i]=true;   /* この医療機関の最初の処方で、ほかの医療機関の処方が前にある＝処方元が増えた */
    prev[c]=x.k; any=true;
  });
  return {changed:out, clinics:n};
}
var MEDLOG_RX_NOTE='処方の変更あり（薬剤情報を確認）';
var CERT_NEAR_DAYS=60;   /* 認定期限の「近い」の範囲（2026-10-16 代表者の決定）。タブの人数とひと目カードで共用 */
function glanceVal_(v, cls){
  var t=String(v==null?'':v).trim();
  return t ? '<span class="gv'+(cls?' '+cls:'')+'">'+esc(t)+'</span>' : '<span class="gv gnone">未登録</span>';
}
function glanceItem_(k, valHtml){ return '<div><span class="gk">'+esc(k)+'</span>'+valHtml+'</div>'; }
/* 認定の残り。期限切れ・60日以内は赤字にする。読めない日付は推測しない（certExpiryClass と同じ判定） */
function glanceCert_(r){
  var lv=String(r.careLevel||'').trim();
  var c=certExpiryClass(r.careCertEnd, certToday_());
  var end=certYmd_(r.careCertEnd);
  var endTx=end?(end.y+'/'+end.m+'/'+end.d):'';
  var tail, warn=false;
  if(c.key==='none'){ tail='認定期間は未登録'; }
  else if(c.key==='bad'){ tail='認定期間の書き方を確認してください'; warn=true; }
  else if(c.days<0){ tail='認定期限切れ（'+(-c.days)+'日超過・'+endTx+'まで）'; warn=true; }
  else { tail=endTx+'まで（あと'+c.days+'日）'; warn=(c.days<=CERT_NEAR_DAYS); }
  /* 赤字にするのは期限の行だけ（介護度そのものは注意の対象ではない） */
  return '<span class="gv'+(lv?'':' gnone')+'">'+esc(lv||'介護度 未登録')+'</span>'+
         '<span class="gv'+(warn?' warn':(c.key==='none'?' gnone':''))+'">'+esc(tail)+'</span>';
}
/* ── 未入力の判定（2026-10-17 第3弾）──
   新しく入居した方の押さえ漏れを見つけるための目安。保存・印刷には使わない。
   mealSide は getBulk に無いので、一覧では食形態一覧の取得（mealRows）から渡す。渡せない時（undefined）は判定しない。
   ★「自立」の方は認定・居宅を求めない */
function missingOf_(r, mealSide){
  var out=[], fam=Array.isArray(r.family)?r.family:[], lv=String(r.careLevel||'').trim();
  var has=function(v){ return String(v==null?'':v).trim()!==''; };
  if(!has(r.birthDate)) out.push('生年月日');
  if(!lv) out.push('介護度');
  if(lv!=='自立'&&!has(r.careCertEnd)) out.push('認定期間');
  if(!fam.some(function(f){ return f&&f.kp; })) out.push('キーパーソン');
  if(!fam.some(function(f){ return f&&f.emergency; })) out.push('緊急連絡先');
  if(!has(r.hospital)) out.push('主治医');
  if(mealSide!==undefined&&!has(mealSide)) out.push('副食');
  if(lv!=='自立'&&(!has(r.careOffice)||!has(r.careManager))) out.push('居宅・ケアマネ');
  return out;
}
function missHtml(){
  var base=shBase();
  if(!bkRows) return '<div class="sh-sheet" id="missSheet"><div class="loading">'+
    esc(bkLoading?'記録を取得しています…':(bkErr||'取得していません'))+'</div></div>';
  var sideOf={};
  if(mealRows) mealRows.forEach(function(m){ if(m&&m.id!=null) sideOf[String(m.id)]=(m.mealSide==null?'':m.mealSide); });
  var items=base.map(function(r){
    var o=bkOf(r), side=mealRows?(Object.prototype.hasOwnProperty.call(sideOf,String(r.id))?sideOf[String(r.id)]:''):undefined;
    return {r:o, miss:missingOf_(o, side)};
  }).filter(function(it){ return it.miss.length; });
  items.sort(function(a,b){ return (b.miss.length-a.miss.length) || byKana(a.r,b.r); });
  var body=items.map(function(it,i){
    return '<tr><td class="mno">'+(i+1)+'</td><td class="mroom">'+esc(it.r.room||'')+'</td>'+
      '<td><button type="button" class="mname" data-miss-id="'+esc(it.r.id)+'">'+esc(it.r.name||'')+'</button></td>'+
      '<td class="mlist">'+esc(it.miss.join('・'))+'</td></tr>';
  }).join('');
  return '<div class="sh-sheet" id="missSheet">'+
    '<div class="sh-hd"><div class="st1">未入力の一覧</div></div>'+
    '<div class="miss-sum">在籍 <b>'+base.length+'</b>名のうち、未入力のある方 <b>'+items.length+'</b>名'+
      (mealRows?'':'（副食はまだ取得していないので、数えていません）')+'</div>'+
    (items.length
      ? '<table class="misstbl"><thead><tr><th class="mno" scope="col">No</th><th class="mroom" scope="col">居室</th>'+
        '<th scope="col">入居者（押すと詳細を開く）</th><th scope="col">未入力の欄</th></tr></thead><tbody>'+body+'</tbody></table>'
      : '<div class="empty">未入力の欄がある方はいません</div>')+
    '<div class="sh-ft">調べる欄：生年月日・介護度・認定期間・キーパーソン・緊急連絡先・主治医・副食・居宅とケアマネ（自立の方は認定と居宅を除く）</div>'+
  '</div>';
}
/* ── 記録の完成度（2026-12-17 本人指示・札と表の文・位置・項目の中身は仮置き）──
   在籍の方ごとに、決まった項目（認定期間・主治医・服薬の一覧・家族の連絡の順番・顔写真の同意・重要事項の説明の日）の埋まった割合を、
   一覧の札（「記録 n%」）に出し、「📝 未入力」の上に項目ごとの欠けの数の表と、欠けのある方の一覧を出す。決まりは rec-complete-calc.js。
   ★材料は帳票の控え（bkRows＝getBulk）と、顔写真の同意の記録（SUResPhoto.consentGet・事務所・管理者のログインだけ）。読めない項目は
     「確かめられない」で欠けにも割合にも入れない。項目は施設情報の recordComplete で足し引きする（SUFacility.section）。
   ★現場の端末では数えない・出さない。氏名は画面の中だけ。端末に残すのは、管理者のログインを確かめた時のメニューの札の人数と日付だけ（rm_rc_due）。
   ★画面だけ（札も表も印刷しない）。読み直しは帳票の控えを取り直した時（bkEnsure の終わり）と同意を読み直した時だけ（1打鍵ごとには数え直さない） */
var RC_MENU_KEY='rm_rc_due';
var rcCs={map:null, gen:0, busy:false}, rcMemo={bk:null, ro:null, cs:null, it:'', sum:null, byId:null};
/* 担当ごとの今月の数と月ごとの記録（2026-12-18 本人指示・表の文と位置・担当の既定は仮置き）。
   ★共通 DB（統合 0232）の rc_month_put へ送るのは（方の番号・項目・担当・埋まっている／欠け）の組と平均・欠け0の割合・人数だけ（氏名は送らない）。
     送るのは事務所の端末で事務所・管理者としてログインしていると確かめ、施設情報を読めて、在籍の全員を全部の項目で判定できた時だけ。同じ中身は1回だけ。
   ★rc_month_get の答え（月・平均・割合・担当ごとの数だけ）はメモリだけ。口が無い時（統合 0232 の前）は月の表を出さない（今と同じ見た目）。 */
var rcMon={rows:null, gen:0, busy:false, none:false, sig:'', putBusy:false, putP:null, lastRoles:null};
function rcOn_(){ return getDeviceRole()!=='field'&&!!window.RecCompleteCalc; }
function rcItems_(){
  var sec=null;
  try{ sec=(window.SUFacility&&typeof SUFacility.section==='function')?SUFacility.section('recordComplete'):null; }catch(e){ sec=null; /* 捨ててよい: 読めなければ既定の項目 */ }
  return RecCompleteCalc.itemsOf(sec);
}
/* 在籍の方の集計（控え・名簿・同意・項目が同じなら前の答えを使う）。数えられない時は null */
function rcSummary_(){
  if(!rcOn_()||!bkRows) return null;
  var items=rcItems_();
  if(!items.length) return null;
  var ik=JSON.stringify(items);
  if(rcMemo.sum&&rcMemo.bk===bkRows&&rcMemo.ro===roster&&rcMemo.cs===rcCs.map&&rcMemo.it===ik) return rcMemo.sum;
  var sum=RecCompleteCalc.summarize(items, shBase().map(bkOf), {consent:rcCs.map});
  var by={}; sum.people.forEach(function(p){ by[String(p.r.id)]=p.res; });
  rcMemo={bk:bkRows, ro:roster, cs:rcCs.map, it:ik, sum:sum, byId:by};
  return sum;
}
/* 1人分の値（一覧の札と「標準」の行が同じ物を使う）。在籍の方で、判定できた項目がある時だけ */
function rcOf_(r){
  try{
    if(!r||r.active===false) return null;
    var s=rcSummary_(); if(!s) return null;
    var x=rcMemo.byId[String(r.id)]; if(!x||!x.total) return null;
    var t=x.miss.length?('欠け：'+x.miss.join('・')):'決めた項目はすべて入っています';
    if(x.unk.length) t+='（確かめられない：'+x.unk.join('・')+'）';
    return {pct:x.pct, low:x.miss.length>0, title:t};
  }catch(e){ return null; }
}
/* 一覧の箱の札 */
function rcTagHtml_(r){
  var c=rcOf_(r);
  return c?'<span class="tag rc'+(c.low?' rc-low':'')+'" title="'+esc(c.title)+'">記録 '+c.pct+'%</span>':'';
}
/* 「📝 未入力」の上に置く表 */
function rcBlockHtml_(){
  var s=rcSummary_(); if(!s) return '';
  var rows=s.perItem.map(function(p){
    return '<tr><th scope="row">'+esc(p.label)+'</th><td class="rcown">'+esc(RecCompleteCalc.roleLabel(p.owner)||'')+'</td><td class="rcn'+(p.miss?' rc-bad':'')+'">'+p.miss+'</td>'+
      '<td class="rcn">'+(p.na||'')+'</td><td class="rcn">'+(p.unk||'')+'</td></tr>';
  }).join('');
  var lack=s.people.filter(function(p){ return p.res.miss.length; })
    .sort(function(a,b){ return (a.res.pct-b.res.pct)||byKana(a.r,b.r); });
  var list=lack.map(function(p){
    return '<tr><td class="mroom">'+esc(p.r.room||'')+'</td>'+
      '<td><button type="button" class="mname" data-miss-id="'+esc(p.r.id)+'">'+esc(p.r.name||'')+'</button></td>'+
      '<td class="rcn">'+p.res.pct+'%（'+p.res.done+'/'+p.res.total+'）</td><td class="mlist">'+esc(p.res.miss.join('・'))+'</td></tr>';
  }).join('');
  var unkAny=s.perItem.some(function(p){ return p.unk; });
  return '<div class="sh-sheet rc-sheet" id="rcSheet">'+
    '<div class="sh-hd"><div class="st1">記録の完成度</div></div>'+
    '<div class="miss-sum">在籍 <b>'+s.n+'</b>名のうち、欠けのある方 <b>'+s.lacking+'</b>名</div>'+
    '<table class="misstbl rctbl"><thead><tr><th scope="col">項目</th><th scope="col" class="rcown">担当</th><th scope="col" class="rcn">欠けの人数</th>'+
      '<th scope="col" class="rcn">当たらない</th><th scope="col" class="rcn">確かめられない</th></tr></thead><tbody>'+rows+'</tbody></table>'+
    (unkAny?'<p class="rc-note">「確かめられない」は、まだ読めていない項目です（顔写真の同意は事務所・管理者としてログインしている時だけ読めます）。割合にも欠けにも数えていません。</p>':'')+
    (lack.length
      ? '<table class="misstbl rclist"><thead><tr><th class="mroom" scope="col">居室</th><th scope="col">入居者（押すと詳細を開く）</th>'+
        '<th scope="col" class="rcn">完成度</th><th scope="col">欠けている項目</th></tr></thead><tbody>'+list+'</tbody></table>'
      : '<div class="empty">決めた項目に欠けのある方はいません</div>')+
    rcMonthHtml_()+
    '<div class="sh-ft">数える項目：'+esc(s.perItem.map(function(p){ return p.label; }).join('・'))+'（自立の方は認定期間を除く・項目と担当は施設情報で決められます）</div>'+
  '</div>';
}
/* 月ごとの表（新しい月が先）。今月の行は「埋めた/埋める」を担当ごとに・前の月との差を出す。読めていない・口が無い時は出さない */
function rcMonthHtml_(){
  var rows=rcMon.rows; if(!rows||!rows.length) return '';
  var R=RecCompleteCalc.ROLES, D=RecCompleteCalc.diffText;
  var head='<th scope="col">月</th><th scope="col" class="rcn">完成度の平均</th><th scope="col" class="rcn">前の月から</th>'+
    '<th scope="col" class="rcn">欠けが0の方</th><th scope="col" class="rcn">前の月から</th>'+
    R.map(function(r){ return '<th scope="col" class="rcn">'+esc(r[1])+'<br><span class="rc-sub">埋めた/埋める</span></th>'; }).join('');
  var body=rows.map(function(m){
    return '<tr'+(m.cur?' class="rc-cur"':'')+'><th scope="row">'+esc(m.label)+(m.cur?'（今月）':'')+'</th>'+
      '<td class="rcn">'+esc(m.avg)+'%</td><td class="rcn">'+esc(D(m.dAvg))+'</td>'+
      '<td class="rcn">'+esc(m.zero)+'%</td><td class="rcn">'+esc(D(m.dZero))+'</td>'+
      R.map(function(r){ var v=m.roles[r[0]]; return '<td class="rcn">'+(v.t?esc(v.f)+'/'+esc(v.t):'—')+'</td>'; }).join('')+'</tr>';
  }).join('');
  return '<div class="rc-mh">月ごとの記録</div>'+
    '<table class="misstbl rcmon"><thead><tr>'+head+'</tr></thead><tbody>'+body+'</tbody></table>'+
    '<p class="rc-note">「前の月から」は前の月の値との差（％の差）です。前の月までは、その月の最後に数えた値です。「埋める」は今月に欠けていた項目（前の月から残った分を含む）、「埋めた」はそのうち今は入っている項目です。</p>';
}
function rcNoFn_(e){ var c=e&&e.code; return c==='PGRST202'||c==='42883'||c==='PGRST205'||c==='42P01'; }
function rcRpc_(name,args){
  return msAuthLoad_().then(function(){ return window.SUAuth.client().rpc(name,args||{}); }).then(function(r){
    if(r&&r.error) throw r.error;
    return r?r.data:null;
  });
}
/* 月ごとの記録を読む（事務所・管理者のログインの時だけ・答えはメモリだけ） */
function rcMonthLoad_(){
  if(!rcOn_()||rcMon.none||rcMon.busy||typeof mcHasLogin_!=='function'||!mcHasLogin_()) return;
  var gen=++rcMon.gen, dg=devGen;
  rcMon.busy=true;
  rcRpc_('rc_month_get',{p_n:13}).then(function(d){
    if(gen!==rcMon.gen||dg!==devGen||getDeviceRole()==='field') return;
    var v=RecCompleteCalc.monthView(d);
    if(v){ rcMon.rows=v; rcRepaint_(); }
  }).catch(function(e){
    if(gen!==rcMon.gen) return;
    if(rcNoFn_(e)){ rcMon.none=true; return; }   /* 口が無い（統合 0232 の前）＝月の表を出さない */
    if(e&&e.code==='42501') return;               /* 事務所・管理者でない方には出さない */
    rmNote_('記録の完成度（月の記録）', e);
  }).then(function(){ if(gen===rcMon.gen) rcMon.busy=false; });
}
/* 今月の数を送る。答えの担当ごとの数（office・nurse・admin の t・f）を返す（送らなかった・送れなかった時は null） */
function rcMonthPut_(s, st){
  if(rcMon.none) return Promise.resolve(null);
  /* 送っている間に次の数え直しが来たら、前の送信が終わってから送る（古い集計で後から上書きしない・反証レビュー 2026-12-18） */
  if(rcMon.putBusy&&rcMon.putP) return rcMon.putP.then(function(){ return rcMonthPut_(s, st); });
  var pairs=RecCompleteCalc.pairsOf(rcItems_(), s), stats=RecCompleteCalc.statsOf(s);
  if(!pairs||!stats) return Promise.resolve(null);
  var sig=todayISO()+'|'+JSON.stringify(pairs)+'|'+JSON.stringify(stats);
  if(sig===rcMon.sig&&rcMon.lastRoles) return Promise.resolve(rcMon.lastRoles);   /* 同じ中身は送り直さない */
  var gen=rcMon.gen, dg=devGen;
  rcMon.putBusy=true;
  return rcMon.putP=rcRpc_('rc_month_put',{p_pairs:pairs, p_avg:stats.avg, p_zero:stats.zero, p_n:stats.n}).then(function(d){
    if(dg!==devGen||getDeviceRole()==='field') return null;
    if(!(d&&d.ok===true&&d.roles)) { if(d&&d.error) rmNote_('記録の完成度（月の記録）', d.error); return null; }
    rcMon.sig=sig; rcMon.lastRoles={roles:d.roles, ym:d.ym};
    if(gen===rcMon.gen){ rcMon.rows=null; rcMonthLoad_(); }   /* 今月の行を読み直す */
    return rcMon.lastRoles;
  }).catch(function(e){
    if(rcNoFn_(e)) rcMon.none=true; else if(!(e&&e.code==='42501')) rmNote_('記録の完成度（月の記録）', e);
    return null;
  }).then(function(x){ rcMon.putBusy=false; rcMon.putP=null; return x; });
}
/* 顔写真の同意を読む（事務所・管理者のログインの時だけ答えが来る）。読めない時は「確かめられない」のまま */
function rcConsentLoad_(){
  if(!rcOn_()||!bkRows||rcCs.busy) return;
  var P=window.SUResPhoto;
  if(!P||typeof P.consentGet!=='function'||typeof mcHasLogin_!=='function'||!mcHasLogin_()) return;
  var ids=shBase().map(function(r){ return r.id; });
  if(!ids.length) return;
  var gen=++rcCs.gen, dg=devGen;
  rcCs.busy=true;
  Promise.resolve().then(function(){ return P.consentGet(ids); }).then(function(x){
    if(gen!==rcCs.gen||dg!==devGen||getDeviceRole()==='field') return;
    if(!(x&&x.kind==='ok'&&x.map)){ rcCs.map=null; return; }
    /* 問い合わせた方は全員に鍵を置く（記録の無い方は null＝欠け）。問い合わせなかった方（番号の形が合わない・後から名簿に入った方）は鍵が無い＝確かめられない */
    var asked=(window.ResPhotoCalc&&typeof ResPhotoCalc.cleanIds==='function')?ResPhotoCalc.cleanIds(ids):ids, m={};
    asked.forEach(function(id){ var c=x.map[id]; m[String(id)]=(c&&typeof c==='object')?c:null; });
    rcCs.map=m;
  }).catch(function(e){ rmNote_('記録の完成度', e); }).then(function(){
    if(gen!==rcCs.gen) return;
    rcCs.busy=false;
    if(dg!==devGen||getDeviceRole()==='field') return;
    rcRepaint_(); rcSaveDue_();
  });
}
/* 一覧の札・表を描き直す（札の出る表示と未入力の時だけ。入力のある表は描き直さない） */
function rcRepaint_(){
  if(['std','fl2','fl4','kana','adm','miss'].indexOf(curView)>=0) renderRoster();
}
/* メニューの札の控え（人数と日付と今月の担当ごとの数だけ）。管理者としてログインしていると確かめられた時だけ書く。
   今月の数（rc_month_put）は事務所・管理者としてログインしていると確かめられた時に送る（2026-12-18） */
function rcSaveDue_(){
  try{
    if(!rcOn_()||typeof mcHasLogin_!=='function'||!mcHasLogin_()) return;
    if(window.SUFacility&&typeof SUFacility.ready==='function'&&!SUFacility.ready()) return;   /* 施設情報の項目を読めるまで数えない（既定の項目で数えた札を残さない） */
    if(window.SUFacility&&typeof SUFacility.sectionKnown==='function'&&!SUFacility.sectionKnown('recordComplete')) return;   /* 前の版の部品が書いた施設情報の控え（この節を知らない）で数えた札も残さない */
    var s=rcSummary_(); if(!s) return;
    if(!RecCompleteCalc.dueRecord(s, todayISO())) return;   /* 全員を全部の項目で判定できた時だけ */
    var dg=devGen;
    msAuthLoad_().then(function(){ return window.SUAuth.check(); }).then(function(st){
      if(dg!==devGen||getDeviceRole()==='field') return;
      if(!(st&&st.status===window.SUAuth.STATUS.OK&&(st.role==='admin'||st.role==='office'))) return;
      var admin=st.role==='admin';
      return rcMonthPut_(s, st).then(function(x){
        if(!admin||dg!==devGen||getDeviceRole()==='field') return;
        var d=RecCompleteCalc.dueRecord(s, todayISO(), x&&x.roles, x&&x.ym); if(!d) return;
        localStorage.setItem(RC_MENU_KEY, JSON.stringify(d));
      });
    }).catch(function(){ /* 残せなくても画面は動く */ });
  }catch(e){ /* 残せなくても画面は動く */ }
}
/* 端末の用途が変わった時（applyDeviceGuard）に、集計の写し（家族・定期薬を含む）と同意の記録を捨てる。世代も進め、読み込み中の答えを捨てる */
function rcPurge_(){
  rcCs.gen++; rcCs.map=null; rcCs.busy=false;
  rcMemo={bk:null, ro:null, cs:null, it:'', sum:null, byId:null};
  rcMon.gen++; rcMon.rows=null; rcMon.busy=false; rcMon.sig=''; rcMon.lastRoles=null;
}
/* 帳票の控え（getBulk）が届いた後（bkEnsure の終わり） */
function rcAfterBk_(){
  if(!rcOn_()||!bkRows) return;
  rcRepaint_();
  if(rcCs.map) rcSaveDue_();
  rcConsentLoad_();
  if(!rcMon.rows) rcMonthLoad_();
}
/* ── 体重の減り（2026-10-17 第3弾）──
   体重管理アプリの記録（この端末の localStorage・読むだけ）から、最新と 1・3・6か月前を比べる。
   赤字の基準は低栄養の高リスクの目安（1か月5%・3か月7.5%・6か月10%以上の減少・2026-10-17 代表者の決定）。
   ★比べ方は体重管理の画面（analyze）と同じ暦の月：最新の記録の対象月から 1・3・6か月前の月の、その月で最後の記録。
     その月に記録が無ければ、その行は出さない（前は「1か月前の日かそれより前で一番新しい記録」で古さの上限が無く、
     量る日が1日早いだけで2か月前と比べて「1か月で」と出し、低栄養の印を誤って付けていた・2026-12-23）
   ★名寄せは一覧の最新体重（buildWeightIndex）と同じ順序：masterId の一致 → マスタで1人だけの氏名の一致 */
var WT_LOSS_RULE=[[1,5],[3,7.5],[6,10]];
var _wtHistRaw=null,_wtHistDb=null;
function wtRecDate_(rec){ var s=String(rec.measuredOn||(rec.yearMonth?rec.yearMonth+'-01':'')); return certYmd_(s.slice(0,10)); }
/* 記録の対象月（YYYY-MM）。無い・崩れている時は測定日の月 */
function wtRecYm_(rec){
  var s=String(rec.yearMonth||''); if(/^\d{4}-(0[1-9]|1[0-2])$/.test(s)) return s;
  var d=wtRecDate_(rec); return d?d.y+'-'+('0'+d.m).slice(-2):'';
}
function wtYmBack_(ym, n){ var k=Number(ym.slice(0,4))*12+Number(ym.slice(5,7))-1-n; return Math.floor(k/12)+'-'+('0'+(k%12+1)).slice(-2); }
function weightTrendOf(masterId, name){
  var raw=null;
  try{ raw=localStorage.getItem(WTMGR_KEY); }catch(e){ return null; }
  if(!raw) return null;
  if(raw!==_wtHistRaw){ _wtHistRaw=raw; try{ _wtHistDb=JSON.parse(raw); }catch(e){ _wtHistDb=null; } }
  var db=_wtHistDb;
  if(!db||!Array.isArray(db.residents)||!Array.isArray(db.records)) return null;
  var uids=db.residents.filter(function(p){ return p&&p.id!=null&&p.masterId!=null&&String(p.masterId)===String(masterId); })
    .map(function(p){ return String(p.id); });
  if(!uids.length){
    var n=wtNormName(name), dup=0;
    roster.forEach(function(r){ if(wtNormName(r.name)===n) dup++; });
    var hit=db.residents.filter(function(p){ return p&&p.id!=null&&n&&wtNormName(p.name)===n; });
    if(n&&dup<=1&&hit.length===1) uids=[String(hit[0].id)];
  }
  if(!uids.length) return null;
  var recs=db.records.filter(function(rec){
    if(!rec||uids.indexOf(String(rec.residentId))<0) return false;
    var w=Number(rec.weight); return isFinite(w)&&w>=20&&w<=150&&!!wtRecDate_(rec);
  }).sort(function(a,b){ return wtRecKey(a)<wtRecKey(b)?-1:wtRecKey(a)>wtRecKey(b)?1:0; });
  if(!recs.length) return null;
  var last=recs[recs.length-1], ld=wtRecDate_(last), lw=Number(last.weight);
  var out={weight:lw, on:ld, diffs:[], high:false}, lym=wtRecYm_(last);
  WT_LOSS_RULE.forEach(function(rule){
    var ym=wtYmBack_(lym, rule[0]), past=null;
    recs.forEach(function(rec){ if(wtRecYm_(rec)===ym) past=rec; });   /* recs は古い順＝その月で最後の記録が残る */
    if(!past) return;
    var pw=Number(past.weight), kg=Math.round((lw-pw)*10)/10, pct=Math.round((pw-lw)/pw*1000)/10;
    var hi=pct>=rule[1];
    if(hi) out.high=true;
    out.diffs.push({months:rule[0], kg:kg, pct:pct, high:hi});
  });
  return out;
}
function glanceWeight_(r){
  var t=null; try{ t=weightTrendOf(r.id, r.name); }catch(e){ t=null; }
  if(!t) return '';
  var lines=[t.weight.toFixed(1)+'kg（'+t.on.y+'/'+t.on.m+'/'+t.on.d+'）'];
  t.diffs.forEach(function(d){
    lines.push(d.months+'か月で '+(d.kg>0?'+':(d.kg<0?'−':'±'))+Math.abs(d.kg).toFixed(1)+'kg'+
      (d.pct>0?'（−'+d.pct.toFixed(1)+'%）':'')+(d.high?'　⚠ 低栄養の目安を超える減り':''));
  });
  if(!t.diffs.length) lines.push('比べる記録（1・3・6か月前の月）がありません');
  return glanceItem_('体重の変化', '<span class="gv'+(t.high?' warn':'')+'">'+esc(lines.join('\n'))+'</span>');
}
/* ── その方らしさの紙（A4縦1枚・2026-10-17 第3弾・管理者指示）──
   人柄と関わり方だけを載せる（病名・処方・連絡先は載せない＝代表者の決定 2026-10-17）。
   ★「印刷しない」に指定された欄は、枠を残して中身を空にする（A4様式と同じ作法）。
   ★文字は紙1枚に収まる最大（9〜20px）。収まらない時は小さい側で刷り、画面に知らせる */
function wiOff(){
  document.body.classList.remove('wi-on');
  var b=$('wisheet'); if(b){ b.innerHTML=''; b.classList.remove('wi-measure'); }
}
function wiHtml_(r){
  var nop=printHideSet(r);
  var v=function(sec, val){ return nop[sec]?'':String(val==null?'':val); };
  var rh=nop.biz?{}:rhythmOf(r);
  var rhy=RHYTHM_KEYS.map(function(p){ return rh[p[0]]?(p[1]+' '+String(rh[p[0]]).replace(/^0(\d:)/,'$1')):''; }).filter(Boolean).join('　');
  var B=function(k, val, full){
    return '<div class="wis-b'+(full?' full':'')+'"><span class="wis-k">'+esc(k)+'</span><span class="wis-v">'+esc(String(val||'').trim())+'</span></div>';
  };
  var t=new Date();
  return '<div class="wis">'+
    '<div class="wis-hd"><div class="wis-t">その方らしさ（人柄と関わり方）</div>'+
      '<div class="wis-who">'+esc(r.name||'')+(r.room?'<span class="wr">居室 '+esc(r.room)+'</span>':'')+'</div></div>'+
    '<div class="wis-g">'+
      B('呼ばれたい呼び名', v('mind',r.preferredName))+B('意思疎通の方法', v('mind',r.commMethod))+
      B('対応のコツ・なだめ方', v('mind',r.careHints), true)+
      B('性格・気質', v('person',r.personality))+B('趣味・特技', v('person',r.hobby))+
      B('好きな／嫌いな食べ物', v('person',r.foodPref))+B('こだわり・大切な習慣', v('person',r.lifePrefs))+
      B('生育歴・職歴・暮らしぶり', v('history',r.lifeHistory), true)+
      B('価値観・大切にしてきたこと・誇り', v('history',r.values), true)+
      B('本人の希望', v('wishes',r.wishSelf))+B('家族の希望', v('wishes',r.wishFamily))+
      B('本人の強み', v('wishes',r.strengths), true)+
      B('生活リズム', rhy, true)+
    '</div>'+
    '<div class="wis-ft">新しく関わる職員向け　／　作成日 '+t.getFullYear()+'年'+(t.getMonth()+1)+'月'+t.getDate()+'日</div>'+
  '</div>';
}
function wiFit_(){
  var box=$('wisheet'), sh=box&&box.querySelector('.wis'); if(!sh) return true;
  var H=276*96/25.4, fit=false;
  box.classList.add('wi-measure');
  try{
    var lo=0, hi=Math.round((20-9)/0.5), sizeOf=function(k){ return 9+k*0.5; };
    var fits=function(px){ sh.style.setProperty('--wifs',px+'px'); sh.style.height='auto'; return sh.scrollHeight<=H-4; };
    if(fits(sizeOf(lo))){
      fit=true;
      while(lo<hi){ var mid=Math.ceil((lo+hi)/2); if(fits(sizeOf(mid))) lo=mid; else hi=mid-1; }
    }
    sh.style.setProperty('--wifs',sizeOf(lo)+'px');
  }finally{ sh.style.height=''; box.classList.remove('wi-measure'); }
  return fit;
}
function wiPrint(){
  if(!curResident) return;
  wiOff();
  try{
    $('wisheet').innerHTML=wiHtml_(curResident);
    if(!wiFit_()) toast('記載量が多く、1枚に入りきらない部分があります');
  }catch(e){ wiOff(); toast('⚠️ その方らしさの紙を組み立てられませんでした'); return; }
  document.body.classList.add('wi-on');
  var undo=function(){ wiOff(); window.removeEventListener('afterprint',undo); };
  window.addEventListener('afterprint',undo);
  try{ window.print(); }catch(e){ wiOff(); }
}
/* afterprint が来ない環境向け（印刷メディアの離脱を合図に戻す。A4様式と同じ保険） */
try{
  var _wimq=matchMedia('print');
  var _wimqFn=function(e){ if(!e.matches) wiOff(); };
  if(_wimq.addEventListener)_wimq.addEventListener('change',_wimqFn);
  else if(_wimq.addListener)_wimq.addListener(_wimqFn);
}catch(e){}
function glanceHtml_(r){
  var fam=Array.isArray(r.family)?r.family:[];
  var kp=fam.filter(function(f){ return f&&f.kp; });
  var kpTx=kp.map(function(f){
    var nm=String(f.name==null?'':f.name).trim()||'（氏名未記載）';
    var rel=String(f.relation==null?'':f.relation).trim();
    var ph=String(f.phone==null?'':f.phone).trim();
    return nm+(rel?'（'+rel+'）':'')+(ph?'\n'+ph:'');
  }).join('\n');
  var doc=[String(r.hospital||'').trim().replace(/\n+/g,'・'), String(r.doctor||'').trim().replace(/\n+/g,'・')]
    .filter(Boolean).join('　');
  var tel=String(r.hospitalTel||'').trim().replace(/\n+/g,'・');
  var docTx=doc+(tel?'\n'+tel:'');
  /* 選んだアレルゲン・禁食の名前を自由文より前に出す（2026-10-22 代表者の決定）。選んでいなければ今までどおり */
  var alg=algTagLines_(r).concat([r.allergy?('アレルギー：'+String(r.allergy).trim()):'', r.sideEffects?('禁忌等：'+String(r.sideEffects).trim()):''])
    .filter(Boolean).join('\n');
  var meal=[r.mealSide?('副食：'+String(r.mealSide).trim()):'', r.mealStaple?('主食：'+String(r.mealStaple).trim()):'',
            r.thickener?('とろみ：'+String(r.thickener).trim()):''].filter(Boolean).join('\n');
  return '<div class="glance" aria-label="ひと目で確認">'+
    '<div class="glance-hd"><span class="gname">'+esc(r.name||'')+'</span>'+
      (r.room?'<span class="groom">居室 '+esc(r.room)+'</span>':'')+
      (r.hospitalized?'<span class="ghosp hosp-y">🏥 入院中</span>':'')+'</div>'+
    '<div class="glance-g">'+
      glanceItem_('介護度・認定', glanceCert_(r))+
      glanceItem_('キーパーソン', glanceVal_(kpTx))+
      glanceItem_('主治医', glanceVal_(docTx))+
      glanceItem_('アレルギー・禁忌', alg?glanceVal_(alg,'warn'):'<span class="gv gnone">記載なし</span>')+
      glanceItem_('食形態', glanceVal_(meal))+
      glanceWeight_(r)+   /* 体重の変化（体重管理アプリの記録がある端末だけ・2026-10-17） */
      (function(){ var m=missingOf_(r, r.mealSide);   /* 未入力の欄（2026-10-17） */
        return m.length?glanceItem_('未入力', '<span class="gv warn">'+esc(m.join('・'))+'</span>'):''; })()+
    '</div></div>';
}
function foldLoad_(){
  try{
    var a=JSON.parse(localStorage.getItem(FOLD_KEY)||'[]');
    return Array.isArray(a) ? a.filter(function(x){ return typeof x==='string'&&x.length>0&&x.length<=40; }).slice(0,80) : [];
  }catch(e){ return []; }
}
function foldSave_(a){ try{ localStorage.setItem(FOLD_KEY, JSON.stringify(a)); }catch(e){} }
/* 見出し（縦書きの欄名）を持つ欄だけを返す。見出しの無い帯（安全ハイライト等）は対象外 */
function viewSecs_(){
  return Array.prototype.filter.call(document.querySelectorAll('#viewBox .sec'),function(s){
    var l=s.firstElementChild; return !!(l&&l.classList.contains('sec-lbl'));
  });
}
function viewSecName_(s){ return String(s.firstElementChild.textContent||'').trim(); }
function viewFoldSet_(s, folded){
  s.classList.toggle('folded', !!folded);
  s.firstElementChild.setAttribute('aria-expanded', folded?'false':'true');
}
function viewFoldToggle_(s){
  var name=viewSecName_(s), list=foldLoad_(), on=!s.classList.contains('folded');
  viewFoldSet_(s, on);
  if(FOLD_DEFAULT.indexOf(name)>=0) return;   /* 最初からたたむ欄は、開閉を端末に覚えない（次に開いた時もたたんで始まる） */
  list=list.filter(function(x){ return x!==name; });
  if(on) list.push(name);
  foldSave_(list);
}
/* 開いた時に最初からたたんでおく欄（2026-10-20 代表者の決定）。縦に長くなる2欄。
   ★開いた時は毎回たたむ（開いたことは覚えない）。ほかの欄は従来どおり、たたんだ欄だけを覚える */
var FOLD_DEFAULT=['支援経過','医療支援経過'];
var FOLD_NOTE='　▸ 押すと開きます';
function viewNavPaint_(){
  var nav=$('viewToc'); if(!nav) return;
  var secs=viewSecs_(), folded=foldLoad_();
  if(!secs.length){ nav.hidden=true; nav.innerHTML=''; return; }
  secs.forEach(function(s,i){
    var l=s.firstElementChild, nm=viewSecName_(s);
    l.setAttribute('role','button'); l.setAttribute('tabindex','0');
    l.setAttribute('title','押すと、この欄をたたむ／開く');
    /* たたんだ時のタイトル行に件数を添える（支援経過・医療支援経過）。見出しの文字は変えない
       （「印刷しない」の設定と目次は見出しの文字で欄を見分けるため） */
    var cnt=s.getAttribute('data-cnt');
    l.setAttribute('data-fold-note', (cnt!=null?'（全'+cnt+'件）':'')+FOLD_NOTE);
    s.setAttribute('data-vsec', String(i));
    viewFoldSet_(s, folded.indexOf(nm)>=0 || FOLD_DEFAULT.indexOf(nm)>=0);
  });
  nav.innerHTML=secs.map(function(s,i){
    return '<button type="button" data-vgo="'+i+'">'+esc(viewSecName_(s))+'</button>';
  }).join('')+
    '<button type="button" class="all" data-vall="open">すべて開く</button>'+
    '<button type="button" class="all" data-vall="fold">すべてたたむ</button>';
  nav.hidden=false;
}
/* 家族の値を1人分ずつ作る（ご家族氏名・住所・電話番号・緊急連絡先）。記録は1人＝1件なので、住所・電話はその人の件に入っている物だけを使う。
   ★番号は famNo で振る（2名以上の時だけ・家族の並び順）。項目ごとに数え直さない＝住所や電話の無い人がいても、番号と人がずれない。
   ★値の無い項目は ''（詰めない・前後の人の値で埋めない） */
function famItems_(fam){
  return fam.map(function(f,i){
    var no=famNo(i,fam.length); f=f||{};
    return {name:no+famWho(f)+(f.role?' '+f.role:''), addr:f.address?no+f.address:'', tel:f.phone?no+f.phone:'', emg:f.emergency?no+famWho(f):''};
  });
}
/* 狭いスマホだけで出す、1人ずつの段（代表者の決定 2026-12-28 案A）。空の項目も空の欄で出す。0人の時は空の1人分。
   ★hidden を付けておき、resident-master.css の FAMOFF の幅の時だけ出す（その時は項目ごとの行 .row-cells を消す）。
     どちらか片方しか出ないので、紙・読み上げ・文字の検索・コピーで二重にならない。CSS が古い端末でも前の並びのまま */
function famNarrowHtml_(items){
  var c=function(lab,v){ return '<div class="cell"><span class="lab">'+esc(lab)+'</span><div class="fulltext">'+esc(v||'　')+'</div></div>' };
  return '<div class="fam-n" hidden>'+(items.length?items:[{}]).map(function(x){
    return '<div class="fam-p">'+c('ご家族氏名',x.name)+c('住所',x.addr)+c('電話番号',x.tel)+c('緊急連絡先',x.emg)+'</div>';
  }).join('')+'</div>';
}
function renderView(r){
  var fam=Array.isArray(r.family)?r.family:[];
  var fams=famItems_(fam);   /* 広い画面と紙の1文も、狭いスマホの1人ずつの段も、必ずこの1か所から作る */
  var famLines=function(k){ return fams.map(function(x){return x[k]}).filter(Boolean).join('\n') };
  var famName=famLines('name'), famAddr=famLines('addr'), famTel=famLines('tel'), emg=famLines('emg');
  var rhythm=rhythmOf(r);   /* 食事の時刻は施設共通の既定を重ねる（保存済みがあればそちらが勝つ） */
  rmMealSig_=JSON.stringify(mealTimeDefaults_());   /* 描いた時の既定の印（施設情報が後から届いた時に描き直すかを決める・rmMealOnFacility_） */
  var rh=RHYTHM_KEYS.map(function(p){return rhythm[p[0]]?('<span>'+esc(p[1])+' <b>'+esc(rhythm[p[0]])+'</b></span>'):''}).filter(Boolean).join('');
  /* デイ利用日は【週間計画】から出す（2026-08-19 指示・A4様式と同じ正本に揃えた）。
     マスタの r.dayUse は移行時の手書き値で実測で食い違うため使わない（編集画面には残っている） */
  var du=dayUseHtml(r);
  var consents=r.consents||{};
  var cs=CONSENT_KEYS.map(function(p){return consents[p[0]]?('<span>'+esc(p[1])+' <b>'+esc(consents[p[0]])+'</b></span>'):''}).filter(Boolean).join('');

  var h='<div class="sheet">';
  // 安全ハイライト帯（現場で即確認すべき項目）
  var hl=[];
  // 入院中は在不在そのものが変わるため先頭に出す（配薬・記録・食事の手配に直結）
  if(r.hospitalized)hl.push('<span class="hosp-y" style="background:var(--warn-bg);color:var(--warn-tx);border-radius:999px;padding:3px 10px;font-weight:700">🏥 入院中</span>');
  /* ★data-nop-of は「この値がどの欄から来たか」。その欄を『印刷しない』にした時、
     ここに再掲されたぶんも一緒に紙から外すために要る（伏せ漏れの防止・2026-08-17）。
     入院中だけは欄に属さない状態表示なので付けない＝伏せ指定では消えない。 */
  if(r.preferredName)hl.push('<span data-nop-of="mind" style="background:var(--pri-l);color:var(--pri-d);border-radius:999px;padding:3px 10px;font-weight:700">🙂 '+esc(r.preferredName)+'</span>');
  if(r.allergy)hl.push('<span data-nop-of="medical" style="background:var(--ng-l);color:var(--ng);border-radius:999px;padding:3px 10px;font-weight:700">⚠ アレルギー: '+esc(r.allergy)+'</span>');
  if(r.infections)hl.push('<span data-nop-of="medical" style="background:var(--ng-l);color:var(--ng);border-radius:999px;padding:3px 10px;font-weight:700">⚠ 感染症: '+esc(r.infections)+'</span>');
  if(r.medicalCare)hl.push('<span data-nop-of="medical" style="background:var(--warn-bg);color:var(--warn-tx);border-radius:999px;padding:3px 10px;font-weight:700">＋ 医療処置: '+esc(r.medicalCare)+'</span>');
  if(r.mealForm||r.thickener)hl.push('<span data-nop-of="meal" style="background:var(--u-bg);color:var(--u);border-radius:999px;padding:3px 10px;font-weight:700">🍚 '+esc([r.mealForm,r.thickener?('とろみ'+r.thickener):''].filter(Boolean).join(' / '))+'</span>');
  if(r.careHints)hl.push('<span data-nop-of="mind" style="background:var(--warn-bg);color:var(--warn-tx);border-radius:999px;padding:3px 10px;font-weight:700">💡 対応のコツあり</span>');
  if(hl.length)h+='<div class="sec"><div class="sec-body" style="display:flex;gap:8px;flex-wrap:wrap;padding:8px">'+hl.join('')+'</div></div>';
  // この方を各アプリで開く（入居者単位リンク・別タブなので今の画面を失わない）
  h+=perResidentLinksHtml(r);
  h+=rmEditedHtml_(r);   // 最後に直した人（画面だけ・紙には出さない）
  // 利用者基本情報（sec-kihon＝狭いスマホで6段に折り返す所の目印。CSS は resident-master.css の DFIT）
  h+='<div class="sec sec-kihon"><div class="sec-lbl">基本情報</div><div class="sec-body">'+
    '<div class="row-cells">'+
      cell('氏名',r.name,true,'w-name')+cell('性別',r.gender,false,'w-sm')+birthCell('生年月日',r.birthDate)+
      cell('年齢',calcAge(r.birthDate)?calcAge(r.birthDate)+'歳':'',false,'w-sm')+cell('介護度',r.careLevel)+
      cell('認定期間',(r.careCertStart||'')+(r.careCertEnd?(' 〜 '+r.careCertEnd):''),false,'w-cert')+
      cell('負担割合',copayLabel(r.copayRate))+cell('生保',r.welfare?'有':'',false,'w-sm')+
    '</div>'+
    '<div class="row-cells">'+
      /* 居室は 2026-08-15 に追加（帳票に部屋番号が無いのは実務上の欠落・フェイスシートと揃える）。
         ★1行目には入れない。入れると認定期間と生年月日が折り返して紙が伸びる（実測） */
      cell('居室',r.room,false,'w-sm')+cell('入居日',r.admissionDate,false,'w-adm')+
      /* 在籍状態は詳細画面に出ていなかったため「どこで変えるのか分からない」の原因になっていた（2026-08-09 追加）。
         退去の方は赤字で目立たせる。★退去日・ご逝去日は印刷では出さない（管理者指示）。
         ★2026-08-17 追加: 在籍状態と入居期間も紙には出さない。退去済みの方は
           入居日＋入居期間から退去日を引き算で復元できてしまい、「退去」の赤字も紙に載っていた。
           A4様式（renderA4）と同じ扱いに揃えた＝3種類の紙とも退去の事実を残さない。
           画面では従来どおり全部見える（隠すのは紙だけ） */
      '<div class="cell noprint-cell"><span class="lab">在籍状態</span><span class="val"'+
        (r.active===false?' style="color:var(--ng);font-weight:700"':'')+'>'+(r.active===false?'退去':'在籍')+'</span></div>'+
      cell('退去日',r.dischargeDate,false,'noprint-cell')+cell('ご逝去日',r.deathDate,false,'noprint-cell')+
      cell('入居期間',calcStayDays(r.admissionDate,r.dischargeDate)?calcStayDays(r.admissionDate,r.dischargeDate)+'日':'',false,'noprint-cell')+
      /* 体重の正本は体重管理アプリ（同一オリジンの localStorage を読むだけ）。
         記録が無い端末では従来どおりマスタの静的値を「移行時点」と明示して出す。
         ★体重セルは広げない。widthは行で取り合いのため、広げると隣のセル（生活自立度・
           認知症自立度）が折り返して印刷が +6mm 伸びる。測定日は小さい文字で添える。 */
      (function(){var wv=weightView(r);
        return '<div class="cell w-sm"'+(wv.bmiTitle?' title="'+esc(wv.bmiTitle)+'"':'')+'>'+
            '<span class="lab">BMI</span><span class="val">'+esc(wv.bmi||'　')+'</span></div>'+
          cell('身長',r.height?r.height+' cm':'')+
          '<div class="cell"'+(wv.title?' title="'+esc(wv.title)+'"':'')+'>'+
            '<span class="lab">体重</span><span class="val">'+esc(wv.val||'　')+
            (wv.note?'<span class="wt-on">'+esc(wv.note)+'</span>':'')+'</span></div>';})()+
      cell('生活自立度',r.adl)+cell('認知症自立度',r.dementia)+
    '</div></div></div>';
  // 保険・制度／連絡先
  h+='<div class="sec"><div class="sec-lbl">保険・制度／連絡先</div><div class="sec-body">'+
    /* ★1行目も固定%にする。flex比（grow）と固定%が混ざると行どうしで0.3〜0.5pxずれる（実測） */
    '<div class="row-cells">'+cell('電話（本人/居室）',r.phone,false,'w-q')+cell('被保険者番号',r.insuredNo,false,'w-q')+cell('保険者',r.insurer,false,'w-q')+cell('認定日',fmtJDate(r.certDate),false,'w-q')+'</div>'+
    /* 呼ばれたい呼称はこの行から外した（2026-08-15 指示。認知・意思疎通欄の方に残す＝1枚目で2回出さない）。
       ★3セルになっても縦罫線が上の行（4等分）と揃うよう、25%/25%/50% で固定する */
    '<div class="row-cells">'+cell('医療保険',r.medicalInsurance,false,'w-q')+cell('障害者手帳',r.disabilityCert,false,'w-q')+cell('成年後見',r.guardianship,false,'w-h')+'</div>'+
  '</div></div>';
  // 介護度の変更履歴（新しい順）
  /* ★認定期間の新しい順に並べ、期間を先頭に置く（2026-09-19 指示）。
     「いつからいつまでが要介護いくつだったか」を縦に読めるようにするため。
     ★いまの認定内容を必ず【先頭に】出す（表示だけ・1文字も保存しない）。
       出さないと、更新したことがある方は一覧が過去だけ・まだの方は先頭が現在、と
       同じ見出しなのに一番上の意味が人によって変わる（2026-09-19 レビュー M-6）。
       いまと同じ期間の行は現在の行にまとめる（同じ期間が2行に見えるのを防ぐ）。
     ★期間の記載が無い行（手入力・古い自動記録）は【末尾へ】。落とさないが、
       期間順の中に混ぜると、どこに出るか読めない（レビュー L-3）。 */
  var chist=Array.isArray(r.careLevelHistory)?r.careLevelHistory.slice():[];
  var chDue=clhNextDue_(r, todayISO());   /* 認定期間が終わり、次の期間が履歴の行にだけある（2026-12-02） */
  if(chist.length){
    var chCur=clhOf_(r);
    if(!clhEmpty_(chCur)) chist=chist.filter(function(s){ return !clhSame_(s,chCur); });
    chist.sort(function(a,b){
      var ax=clhNorm_(a&&a.certStart), bx=clhNorm_(b&&b.certStart);
      if(!ax!==!bx) return ax?-1:1;                 /* 期間のある行が先、無い行は末尾 */
      if(ax!==bx) return bx.localeCompare(ax);
      return clhNorm_(b&&b.changedAt).localeCompare(clhNorm_(a&&a.changedAt));
    });
    if(!clhEmpty_(chCur)) chist.unshift({value:chCur.value, certStart:chCur.certStart,
      certEnd:chCur.certEnd, certDate:chCur.certDate, __cur:true});
    var chHtml=chist.map(function(s){
      var period=(fmtJDate(s.certStart)||s.certStart||'')+
                 (s.certEnd?(' 〜 '+(fmtJDate(s.certEnd)||s.certEnd)):'');
      var tail=s.__cur ? '現在'
        : [s.changedAt?('記録 '+(fmtJDate(s.changedAt)||s.changedAt)):'', s.note].filter(Boolean).join(' / ');
      return'<div style="display:flex;gap:10px;padding:5px 0;border-bottom:1px dotted var(--g3)"><span style="flex:1 1 150px;min-width:120px;font-weight:700;color:var(--pri-d)">'+esc(period||'（認定期間の記載なし）')+'</span><span style="flex-shrink:0;min-width:80px;font-weight:700">'+esc(s.value||'')+'</span><span style="flex:1 1 auto;color:'+(s.__cur?'var(--pri-d);font-weight:700':'var(--g7)')+'">'+esc(tail)+((s.__cur&&chDue)?'<span class="clh-due">（'+(chDue.ended?'認定期間が終わっています':'履歴に新しい期間があります')+'）</span>':'')+((!s.__cur&&s.changedBy)?'<span class="clh-by"> / 記録した人 '+esc(String(s.changedBy).slice(0,60))+'</span>':'')+'</span></div>';
    }).join('');
    var chDueHtml='';
    if(chDue){
      var dr=chDue.row;
      chDueHtml='<div class="clh-due" role="alert" style="margin:0 0 8px;padding:10px 12px;border:2px solid var(--ng);border-radius:8px;background:var(--ng-l);color:#5c1410;line-height:1.6">'+
        (chDue.ended?'<b>⚠ 認定期間（'+esc(fmtJDate(clhNorm_(r.careCertEnd))||clhNorm_(r.careCertEnd))+'まで）が終わっています。</b><br>'
                    :'<b>⚠ 今の介護度より新しい期間が履歴に入っています。</b><br>')+
        '新しい期間（'+esc(fmtJDate(clhNorm_(dr.certStart))||clhNorm_(dr.certStart))+'〜'+(clhNorm_(dr.certEnd)?esc(fmtJDate(clhNorm_(dr.certEnd))||clhNorm_(dr.certEnd)):'')+'・'+esc(clhNorm_(dr.value))+'）が履歴にだけ入っていて、今の介護度は '+esc(clhNorm_(r.careLevel)||'未登録')+' のままです。'+
        '週間計画などほかのアプリは今の介護度で計算します。'+
        (getDeviceRole()==='field'?'':'<br><button class="btn btn-pri" type="button" data-clh-promote="1" style="margin-top:8px;min-height:44px">新しい期間を今の介護度にする（編集画面で保存）</button>')+
        '</div>';
    }
    h+='<div class="sec"><div class="sec-lbl">介護度の変更履歴</div><div class="sec-body"><div class="cell" style="border-right:none;border-bottom:none">'+chDueHtml+chHtml+'</div></div></div>';
  }
  // 基本事項
  h+='<div class="sec"><div class="sec-lbl">基本事項</div><div class="sec-body">'+
    '<div class="row-cells">'+cell('退去先',r.dischargeTo,false,'noprint-cell')+'<div class="cell" style="flex:3;border-right:none"><span class="lab">同意・確認書</span><div class="rhythm">'+(cs||'　')+'</div></div></div>'+
    '<div class="cell" style="border-right:none"><span class="lab">入居前状況</span><div class="fulltext">'+esc(r.preAdmission||'　')+'</div></div>'+
    '<div class="cell noprint-cell" style="border-right:none;border-bottom:none"><span class="lab">退去後状況（行き先等）</span><div class="fulltext">'+esc(r.postDischarge||'　')+'</div></div></div></div>';
  // 家族情報（2026-08-14 指示: A4幅いっぱいに広げる。家族構成図は下の事業所の横にのみ置く）
  var genoImg=getGenogram(r.id,r.name);
  var genoInner=genoImg
    ? '<img class="geno-img" src="'+esc(genoImg)+'" alt="家族構成図">'
    : '<div class="geno-hint" style="text-align:center;color:var(--g6);font-size: 0.8125rem;padding:10px"><div style="font-size: 2.5rem;line-height:1.1">🧬</div>クリックして<br>家族構成図を作成<br><span style="font-size: 0.6875rem">（ジェノグラムアプリへ）</span></div>';
  h+='<div class="sec sec-fam"><div class="sec-lbl">家族情報</div><div class="sec-body"><div class="row-cells">'+
    '<div class="cell" style="flex:1.2"><span class="lab">ご家族氏名</span><div class="fulltext">'+esc(famName||'　')+'</div></div>'+
    '<div class="cell" style="flex:1.5"><span class="lab">住所</span><div class="fulltext">'+esc(famAddr||'　')+'</div></div>'+
    '<div class="cell"><span class="lab">電話番号</span><div class="fulltext">'+esc(famTel||'　')+'</div></div>'+
    '<div class="cell" style="border-right:none"><span class="lab">緊急連絡先</span><div class="fulltext">'+esc(emg||'　')+'</div></div>'+
  '</div>'+famNarrowHtml_(fams)+'</div></div>';
  // 事業所（左）＋ 家族構成図（右）。印刷では行ごと分割しない（.biz-geno-row＝break-inside:avoid）。
  // 家族構成図の高さは「事業所の4行」と min-height の大きい方（紙は 200px を下限に確保＝図の可読性を落とさない）
  h+='<div class="biz-geno-row" style="display:flex;align-items:stretch;border-top:1px solid var(--g9)">'+
    '<div class="biz-frame" style="flex:2;min-width:0;display:flex"><div class="sec-lbl">事業所</div><div class="sec-body">'+
      '<div class="row-cells">'+cell('居宅介護支援事業所',r.careOffice)+cell('介護支援専門員',r.careManager,false,'w-b2')+cell('電話番号',r.careOfficeTel,false,'w-tel')+cell('FAX番号',r.careOfficeFax,false,'w-b4 w-num')+'</div>'+
      '<div class="row-cells">'+cell('福祉用具',r.welfareEquip)+cell('担当者',r.welfareEquipStaff,false,'w-b2')+cell('電話番号',r.welfareEquipTel,false,'w-tel')+cell('サ責',r.serviceManager,false,'w-b4')+'</div>'+
      '<div class="row-cells">'+cell('前の居宅',r.prevCareOffice)+cell('前の担当',r.prevCareManager,false,'w-b2')+'<div class="cell w-day"><span class="lab">デイ利用日</span><div class="rhythm du-cell" data-du-id="'+esc(r.id)+'" aria-live="polite">'+(du||'　')+'</div></div></div>'+
      '<div class="row-cells"><div class="cell" style="flex:1;border-right:none"><span class="lab">生活リズム</span><div class="rhythm">'+(rh||'　')+'</div></div></div>'+
    '</div></div>'+
    '<div style="flex:1.25;min-width:0;display:flex;border-left:1px solid var(--g9)"><div class="sec-lbl">家族構成図</div><div class="sec-body" style="display:flex;padding:4px">'+
      '<div class="geno-box" data-geno="'+esc(r.id)+'" title="クリックで家族構成図の作成／編集" style="flex:1;min-height:150px;display:flex;align-items:center;justify-content:center;cursor:pointer;background:var(--g0);border:1px dashed var(--g3);border-radius:8px;overflow:hidden">'+genoInner+'</div>'+
    '</div></div>'+
  '</div>';
  /* ══ 入居者基本情報（外部様式）ここから ══
     2026-08-12 管理者の指示で、外部からいただく様式と同じ並び・同じチェック表示にした。
     ★詳細画面と印刷は同じDOM。ここを変えると紙も変わる（今回はそれが指示） */
  var bf=bfView(r);
  /* 既往歴・発症時期・医療機関（様式の1段目）。
     2026-08-15 指示: 縦3×横2列＝6件を出す。番号は左列が上から 1..N、右列が N+1..2N（縦読みのまま）。
     7件以上の方は行が増える（BF_MAX_DISEASES=8 なので最大4行）。★最低は必ず3行 */
  var bfDisN=Math.max(3, Math.ceil(bf.diseases.length/2));
  var bfDisRows='';
  for(var bdi=0; bdi<bfDisN; bdi++){
    var bdL=bf.diseases[bdi]||{}, bdR=bf.diseases[bdi+bfDisN]||{};
    bfDisRows+='<tr><td class="bfno">'+(bdi+1)+'</td><td>'+esc(bdL.name||'')+'</td>'+
               '<td class="bfonset">'+esc(bdL.onset||'')+'</td><td class="bfhosp">'+esc(bdL.hospital||'')+'</td>'+
               '<td class="bfno bfmid">'+(bdi+1+bfDisN)+'</td><td>'+esc(bdR.name||'')+'</td>'+
               '<td class="bfonset">'+esc(bdR.onset||'')+'</td><td class="bfhosp">'+esc(bdR.hospital||'')+'</td></tr>';
  }
  /* 病名とサービス利用状況は1つのセクションにまとめる。
     縦書きの見出し（.sec-lbl）が最低の高さを作るので、小さな枠を分けるとそれだけで紙が伸びる（実測） */
  h+='<div class="sec"><div class="sec-lbl">既往歴・サービス</div><div class="sec-body">'+
    '<div class="cell" style="border-right:none">'+
      /* 見出しは「既往歴」（2026-08-15 指示。データのキーは diseases のまま＝保存内容は不変）。
         横2組なので見出しも2組出す（.bfmid が組の境目の太い縦罫線） */
      '<table class="bfdis"><thead><tr><th class="bfno"></th><th>既往歴</th>'+
      '<th class="bfonset">発症時期</th><th class="bfhosp">医療機関</th>'+
      '<th class="bfno bfmid"></th><th>既往歴</th>'+
      '<th class="bfonset">発症時期</th><th class="bfhosp">医療機関</th></tr></thead>'+
      '<tbody>'+bfDisRows+'</tbody></table>'+
    '</div>'+
    '<div class="cell" style="border-right:none;border-bottom:none">'+
      '<span class="lab">介護保険等サービス利用状況（利用頻度等）</span>'+
      /* ★事業所名はチェックの有無にかかわらず出す。チェックを付け忘れただけで
           入力した事業所名が画面からも紙からも消えると、入力が無かったように見える */
      '<div class="bfwrap">'+BF_SERVICES.map(function(p){
        var s=bfObj(bf.services[p[0]]);
        return bfCk(!!s.on, p[1]+(bfStr(s.name)?('（'+bfStr(s.name)+'）'):''));
      }).join('')+'</div>'+
    '</div></div></div>';
  /* 食事 →（2026-08-15 指示: この2欄を病名・サービスの直下＝1枚目へ移動。順は 食事 → 認知・意思疎通）
     ★備考だけを2行目の横長欄へ（2026-08-14 指示・1行目の各項目の下の無駄をなくす） */
  h+='<div class="sec"><div class="sec-lbl">食事</div><div class="sec-body">'+
    '<div class="row-cells">'+cell('主食',r.mealStaple)+cell('副食',r.mealSide)+cell('食形態',r.mealForm)+cell('とろみ',r.thickener)+cell('義歯',r.denture)+'</div>'+
    '<div class="row-cells"><div class="cell" style="flex:1;border-right:none"><span class="lab">備考</span><div class="fulltext">'+esc(r.mealNote||'　')+'</div></div></div>'+
  '</div></div>';
  /* 認知・精神とコミュニケーションを1つにまとめた（2026-08-12）。
     様式化で「留意点」が上の大表へ移り、コミュニケーションの枠が1行だけになったため、
     縦書き見出しの最低の高さぶん（実測 約120px）が丸ごと無駄になっていた。 */
  h+='<div class="sec"><div class="sec-lbl">認知・意思疎通</div><div class="sec-body">'+
    '<div class="row-cells">'+cell('認知症の種類',r.dementiaType)+cell('HDS-R/MMSE',r.cogScore)+
      cell('呼ばれたい呼称',r.preferredName)+cell('意思疎通手段',r.commMethod)+'</div>'+
    '<div class="cell" style="border-right:none"><span class="lab">対応のコツ・なだめ方</span><div class="fulltext">'+esc(r.careHints||'　')+'</div></div>'+
    '<div class="cell" style="border-right:none;border-bottom:none"><span class="lab">精神疾患の既往／通院</span><div class="fulltext">'+esc(r.psychHistory||'　')+'</div></div>'+
  '</div></div>';
  // 医療情報
  /* 医療機関が2件ぶん1つの欄に入っている方は、表示だけ行に分ける（2026-08-19 指示・A4様式と同じ） */
  var mvH=mpSplit(r.hospital,r.doctor,r.hospitalTel,r.hospitalFax);
  var mvP=mpSplit(r.pharmacy,'',r.pharmacyTel,r.pharmacyFax);
  h+='<div class="sec"><div class="sec-lbl">医療情報</div><div class="sec-body">'+
    /* 2件ぶんが1つの欄に入っている方は表示だけ行に分ける（A4様式・フェイスシートと同じ扱い） */
    '<div class="row-cells">'+cell('かかりつけ病院',mpVal(r.hospital,mvH&&mvH.org))+cell('主治医',mpVal(r.doctor,mvH&&mvH.person))+cell('電話番号',mpVal(r.hospitalTel,mvH&&mvH.tel))+cell('FAX番号',mpVal(r.hospitalFax,mvH&&mvH.fax))+'</div>'+
    '<div class="row-cells">'+cell('救急搬送先（希望）',r.emergencyHospital)+cell('急変時TEL',r.emergencyHospitalTel)+cell('診療曜日',r.visitDay)+'</div>'+
    '<div class="row-cells">'+cell('かかりつけ薬局',mpVal(r.pharmacy,mvP&&mvP.org))+cell('電話番号',mpVal(r.pharmacyTel,mvP&&mvP.tel))+cell('FAX番号',mpVal(r.pharmacyFax,mvP&&mvP.fax))+'</div>'+
    /* 「治療中の病気」の自由文は、上の病名表へ差し替えた（2026-08-12）。
       ★データ（currentDiseases）は消していない。「移行前の記載」に読み取り専用で出す */
    '<div class="row-cells">'+
      '<div class="cell"><span class="lab">副作用・禁忌 等</span><div class="fulltext">'+esc(r.sideEffects||'　')+'</div></div>'+
      /* 上の「既往歴」表（diseases）と区別するため（自由記載）を付ける（2026-08-15 指示）。キーは pastHistory のまま */
      '<div class="cell" style="border-right:none"><span class="lab">既往歴（自由記載）</span><div class="fulltext">'+esc(r.pastHistory||'　')+'</div></div>'+
    '</div>'+
    /* ■薬剤情報（定期）■＋効果・効能は「薬剤情報」欄の先頭へ移した（2026-08-12 指示）。
       医療情報からは外す＝同じ内容を2箇所に出さない */
    /* ■薬備考■ の表示は 2026-08-11 に外した。■問題行動 等■ は 2026-08-12 に
       様式の「行動・心理症状」チェックへ差し替えたため、この行ごと無くした。
       ★medsNotes も problemBehavior もデータは消していない。medsNotes は編集画面の入力欄が
         残っており、problemBehavior は collectForm が既存値を引き継ぐ（下の BF_LEGACY_KEYS）。
         引き継ぎを外すと、保存しただけで dataJson から消える（GAS が丸ごと置き換えるため）。 */
    /* アレルギーは感染症の左隣（2026-08-15 指示。全幅の独立行から移動＝独立行1本ぶんの縦短縮） */
    '<div class="row-cells">'+
      '<div class="cell"><span class="lab">アレルギー</span><div class="fulltext">'+esc(r.allergy||'　')+'</div></div>'+
      '<div class="cell"><span class="lab">感染症</span><div class="fulltext">'+esc(r.infections||'　')+'</div></div>'+
      cell('血液型',r.bloodType)+
      '<div class="cell" style="border-right:none"><span class="lab">医療処置</span><div class="fulltext">'+esc(r.medicalCare||'　')+'</div></div>'+
    '</div>'+
    '<div class="row-cells">'+
      '<div class="cell"><span class="lab">予防接種歴</span><div class="fulltext">'+esc(r.vaccinations||'　')+'</div></div>'+
      '<div class="cell" style="border-right:none"><span class="lab">告知の状況／病識</span><div class="fulltext">'+esc(r.disclosure||'　')+'</div></div>'+
    '</div>'+
  '</div></div>';
  /* 薬剤情報（2026-08-12 指示で「服薬管理」から改名）。
     先頭に ■薬剤情報（定期）■＋効果・効能、その右に頓服・外用等を並べる。
     管理方法・服薬介助は様式の4段階（上の大表）へ移した。 */
  h+=yjpSlot_(r);   // 薬情・お薬シールの写真を入れる帯（管理者・事務所の Mac の Chrome だけ・印刷しない）（2026-10-23）
  h+='<div class="sec"><div class="sec-lbl">薬剤情報</div><div class="sec-body">'+yrSlot_(r)+
    '<div class="row-cells">'+
      /* 左右の境目は 65:35（2026-08-12 指示で 75:25 から10%ぶん左へ寄せた）。
         ★元は 3:1（=75:25）。2:1 まで狭めると薬剤名の長い方で3行折り返したので、
           これ以上は狭めないこと（実測値は data-contracts の印刷欄に記載）。
         ★この比や sec-lbl を変えたら medsAuditCountWrap の測定箱も同じ構成に変えること
           （揃えないと「効能辞書の点検」の折返し実測が実物とずれる。2026-08-15） */
      /* meds-reg / data-meds-id は med_dict の到着後に中身だけ差し替える目印（mdPatchView_） */
      '<div class="cell meds-reg" style="flex:65" data-meds-id="'+esc(String(r.id==null?'':r.id))+'">'+medsRegularCell(r.medsRegular)+'</div>'+
      '<div class="cell" style="flex:35;border-right:none"><span class="lab">頓服・外用等</span><div class="fulltext">'+esc(r.medsPrn||'　')+'</div></div>'+
    '</div>'+
    '<div class="row-cells">'+cell('剤形配慮',r.formAdjust)+cell('服薬拒否',r.medRefusal)+'</div>'+
    '<div class="cell" style="border-right:none;border-bottom:none"><span class="lab">注意を要する薬剤</span><div class="fulltext">'+esc(r.highRiskMeds||'　')+'</div></div>'+
  '</div></div>';
  // 過去の臨時薬（新しい順）
  var plog=Array.isArray(r.medsPastLog)?r.medsPastLog.slice():[];
  plog.sort(function(a,b){return String((b&&b.date)||'').localeCompare(String((a&&a.date)||''))});
  if(plog.length){
    var plogHtml=plog.map(function(s){
      return'<div style="display:flex;gap:10px;padding:5px 0;border-bottom:1px dotted var(--g3)"><span style="flex-shrink:0;font-weight:700;color:var(--pri-d);min-width:92px">'+esc(fmtJDate(s.date)||s.date||'')+'</span><span style="flex:1;white-space:pre-wrap;word-break:break-word">'+esc(s.text||'')+'</span></div>';
    }).join('');
    h+='<div class="sec"><div class="sec-lbl">過去の臨時薬</div><div class="sec-body"><div class="cell" style="border-right:none;border-bottom:none">'+plogHtml+'</div></div></div>';
  }
  // 定期薬の変更履歴（自動記録・新しい順・画面だけ）（2026-10-02 管理者指示）
  h+=mcDetailSlot_(r);   // 薬の変更候補の印（管理者に候補がある時だけ中身が入る・印刷しない）（2026-10-06）
  h+=medsHistHtml_(r.medsHistory);
  h+=yjlSlot_(r);   // 薬情の反映記録（30日）（事務所PCだけ・記録がある時だけ中身が入る・印刷しない）（2026-10-24）
  /* ADL・状態（外部様式の大表）。様式と同じく1つの表にまとめる＝紙が原本と同じ見え方になる。
     ★移乗・更衣・嚥下・水分・視力・聴力・褥瘡は様式に無い項目なので、従来どおり下に残す
       （様式に無い＝消してよい、ではない。原則1） */
  var bfMealTxt=[bfStr(r.mealStaple)?('主食:'+bfStr(r.mealStaple)):'',
                 bfStr(r.mealSide)?('副食:'+bfStr(r.mealSide)):'',
                 bfStr(r.mealForm),
                 (bfStr(r.thickener)&&bfStr(r.thickener)!=='なし')?('とろみ'+bfStr(r.thickener)):''
                ].filter(Boolean).join('　');
  var bfSub={
    move:    bfChkList(BF_MOVE_AID,bf.moveAid)+bfNote(bf.moveAid),
    oral:    bfDenture(r.denture),
    meal:    bfMealTxt?('<span style="font-size:0.875rem">食事形態（'+esc(bfMealTxt)+'）</span>'):'',
    bath:    bfChkList(BF_BATH_PLACE,bf.bathPlace)+bfNote(bf.bathPlace),
    excrete: bfChkList(BF_EXCRETE_WAY,bf.excreteWay)+bfNote(bf.excreteWay)
  };
  var bfRows=BF_ADL_ROWS.map(function(p){
    return '<tr><th class="bfrow">'+esc(p[1])+'</th>'+bfLevelCells(bf.adlGrid[p[0]])+
           '<td class="bfsub">'+(bfSub[p[0]]||'')+'</td></tr>';
  }).join('');
  bfRows+='<tr><th class="bfrow">服薬管理</th>'+bfLevelCells(bf.medLevel)+
    '<td class="bfsub"><span style="font-size:0.875rem;margin-right:6px">薬の有無:</span>'+
      bfCk(bf.medExists==='有','有')+bfCk(bf.medExists==='無','無')+
      '<span style="font-size:0.875rem;margin:0 6px 0 8px">内容:</span>'+
      bfCk(bf.medContent==='別紙参照','別紙参照')+
      bfCk(bf.medContent==='薬局へ確認してください','薬局へ確認してください')+
    '</td></tr>';
  bfRows+='<tr><th class="bfrow">コミュニケーション</th><td class="bfsub" colspan="5">'+
      bfCk(bf.commLevel==='自立','自立')+bfCk(bf.commLevel==='配慮が必要','配慮が必要')+
      '<span style="font-size:0.875rem">（配慮の内容: '+esc(bfStr(r.commNotes)||'　')+'）</span></td></tr>';
  bfRows+='<tr><th class="bfrow">認知症状等</th><td class="bfsub" colspan="5">'+
      bfCk(bf.dementiaExists==='無','無')+bfCk(bf.dementiaExists==='有','有')+
      '<span style="font-size:0.875rem;margin-right:14px">認知症自立度: <b>'+esc(bf.dementia||'　')+'</b></span>'+
      '<span style="font-size:0.875rem">・障害高齢者の日常生活自立度: <b>'+esc(bf.bedriddenRank||'　')+'</b></span></td></tr>';
  bfRows+='<tr><th class="bfrow">　</th><td class="bfsub" colspan="5" style="font-size:0.875rem">'+
      '短期記憶 <b>'+esc(bf.shortMemory||'　')+'</b>　／　意思決定 <b>'+esc(bf.decisionAbility||'　')+'</b>'+
      '　／　伝達能力 <b>'+esc(bf.communicateAbility||'　')+'</b></td></tr>';
  bfRows+='<tr><th class="bfrow">行動・心理症状</th><td class="bfsub" colspan="5">'+
      '<div class="bfwrap">'+bfChkList(BF_BPSD,bf.bpsd)+'</div>'+bfNote(bf.bpsd)+'</td></tr>';
  bfRows+='<tr><th class="bfrow">夜間の状態</th><td class="bfsub" colspan="5">'+
      bfCk(!!bf.night.sleepMed,'睡眠薬使用有')+
      ((bf.night.sleepMed&&bf.nightSleepMed)?'<span style="font-size:0.875rem;margin-right:14px">（'+esc(bf.nightSleepMed)+'）</span>':'')+
      bfChkList(BF_NIGHT,bf.night)+bfNote(bf.night)+'</td></tr>';
  bfRows+='<tr><th class="bfrow">備考</th><td class="bfsub" colspan="5">'+
      '<div class="fulltext">'+esc(bf.formNote||'　')+'</div></td></tr>';
  h+='<div class="sec"><div class="sec-lbl">ADL・状態</div><div class="sec-body">'+
    '<div class="cell" style="border-right:none">'+
      '<table class="bfadl"><thead><tr><th class="bfrow">ADL</th>'+
        BF_LEVELS.map(function(p){return '<th>'+esc(p[1])+'</th>'}).join('')+
        '<th>要支援者は必要事項のみ記入</th></tr></thead><tbody>'+bfRows+'</tbody></table>'+
      '<div style="margin-top:4px;font-size:0.875rem">'+
        bfCk(bf.infoConsent,'この情報を提供することについて、ご本人またはご家族から同意を頂いています。')+
      '</div>'+
    '</div>'+
    '<div class="row-cells">'+cell('移乗',r.transfer)+cell('更衣・整容',r.dress,false,'w-q')+cell('嚥下',r.swallow,false,'w-q')+cell('水分',r.water,false,'w-q')+'</div>'+
    '<div class="row-cells">'+cell('視力',r.vision)+cell('聴力',r.hearing,false,'w-q')+'<div class="cell w-h"><span class="lab">褥瘡</span><div class="fulltext">'+esc(r.pressureUlcer||'　')+'</div></div></div>'+
  '</div></div>';
  /* ★食事・認知・意思疎通の2欄は、2026-08-15 指示で【病名・サービスの直下】へ移した（上を参照）。
     ここには置かない（同じ欄を2箇所に出さない） */
  /* 嗜好・本人らしさ／生活歴／意向・ACP の3欄は【支援経過の上】に置く（2026-08-15 指示で移動）。
     支援経過は件数で高さが伸びるので、その下に固定の欄を置くと紙のどこに出るか毎回変わっていた */
  // 嗜好・本人らしさ
  h+='<div class="sec"><div class="sec-lbl">嗜好・本人らしさ</div><div class="sec-body">'+
    '<div class="row-cells">'+cell('性格・気質',r.personality)+cell('趣味・特技',r.hobby)+cell('喫煙',r.smoking)+cell('飲酒',r.drinking)+'</div>'+
    '<div class="cell" style="border-right:none"><span class="lab">好きな／嫌いな食べ物</span><div class="fulltext">'+esc(r.foodPref||'　')+'</div></div>'+
    '<div class="cell" style="border-right:none;border-bottom:none"><span class="lab">こだわり・大切な習慣</span><div class="fulltext">'+esc(r.lifePrefs||'　')+'</div></div>'+
  '</div></div>';
  // 生活歴
  h+='<div class="sec"><div class="sec-lbl">生活歴</div><div class="sec-body">'+
    '<div class="cell" style="border-right:none"><span class="lab">生育歴・職歴・暮らしぶり</span><div class="fulltext">'+esc(r.lifeHistory||'　')+'</div></div>'+
    '<div class="cell" style="border-right:none;border-bottom:none"><span class="lab">価値観・大切にしてきたこと・誇り</span><div class="fulltext">'+esc(r.values||'　')+'</div></div>'+
  '</div></div>';
  // 意向・ACP
  h+='<div class="sec"><div class="sec-lbl">意向・人生会議（ACP）</div><div class="sec-body">'+
    '<div class="row-cells">'+cell('DNAR',r.dnar)+'<div class="cell" style="flex:3;border-right:none"><span class="lab">主訴</span><div class="fulltext">'+esc(r.complaint||'　')+'</div></div></div>'+
    '<div class="row-cells">'+
      '<div class="cell"><span class="lab">本人の意向</span><div class="fulltext">'+esc(r.wishSelf||'　')+'</div></div>'+
      '<div class="cell" style="border-right:none"><span class="lab">家族の意向</span><div class="fulltext">'+esc(r.wishFamily||'　')+'</div></div>'+
    '</div>'+
    '<div class="cell"><span class="lab">生活目標・ニーズ</span><div class="fulltext">'+esc(r.goal||'　')+'</div></div>'+
    '<div class="cell"><span class="lab">看取り・終末期の意向（ACP）</span><div class="fulltext">'+esc(r.acp||'　')+'</div></div>'+
    '<div class="cell" style="border-right:none;border-bottom:none"><span class="lab">本人の強み（ストレングス）</span><div class="fulltext">'+esc(r.strengths||'　')+'</div></div>'+
  '</div></div>';
  h+=meetingLinkHtml_(r);   // 担当者会議（事務所PCだけ・リンクだけ・印刷しない）（2026-10-25 本人指示）
  h+=hvisitLinkHtml_(r);    // 受診連絡（事務所PCだけ・リンクだけ・印刷しない）（2026-11-28 本人「推奨どおり」）
  // 支援経過（新しい順）
  var slog=Array.isArray(r.supportLog)?r.supportLog.slice():[];
  slog.sort(function(a,b){return String((b&&b.date)||'').localeCompare(String((a&&a.date)||''))});
  /* 2026-08-15 指示: 記録ごとの点線と上下余白を削除して縦圧縮（日付の太字で行の区切りは読める） */
  /* 2026-08-17 指示: 1件ごとに「印刷しない」を選べる。画面には薄く残して印を付ける
     （消してしまうと、伏せたのか記録が無いのかを画面で判別できない） */
  var slogHtml=slog.length?slog.map(function(s){
    var np=!!(s&&s.hide);
    return'<div'+(np?' data-nop-row="1" class="nop-row"':'')+' style="display:flex;gap:10px;padding:1px 0"><span style="flex-shrink:0;font-weight:700;color:var(--pri-d);min-width:92px">'+esc(fmtJDate(s.date)||s.date||'')+'</span><span style="flex:1;white-space:pre-wrap;word-break:break-word">'+(np?'<span class="nop-mark">🚫 印刷しない</span>':'')+esc(s.text||'')+'</span></div>';
  }).join(''):'<span style="color:var(--g5)">　</span>';
  h+='<div class="sec" data-cnt="'+slog.length+'"><div class="sec-lbl">支援経過</div><div class="sec-body"><div class="cell" style="border-right:none;border-bottom:none">'+slogHtml+'</div></div></div>';
  /* 支援経過（自由記載）（2026-12-08 本人指示）。日付の無い自由な文を、書いたまま（改行・字下げも）出す。
     空の時も枠を出す（ほかの欄と同じ）。紙に出すかは「印刷しない欄」で選ぶ（PRINT_SECS の supportFree） */
  h+='<div class="sec sec-sfree"><div class="sec-lbl">支援経過（自由記載）</div><div class="sec-body"><div class="cell" style="border-right:none;border-bottom:none"><div class="fulltext">'+esc(r.supportFree||'　')+'</div></div></div></div>';
  // 医療支援経過（訪問診療。新しい順）
  var mlog=Array.isArray(r.medicalSupportLog)?r.medicalSupportLog.slice():[];
  mlog.sort(function(a,b){return String((b&&b.date)||'').localeCompare(String((a&&a.date)||''))});
  if(mlog.length){
    /* ★訪問診療アプリから毎回入る「■処方歴■」の行と「■残なし■」の行は、画面と紙に出さない（2026-10-20 代表者の決定・行ごと）。
       定期薬は薬剤情報の欄で見られるため。★記録（保存の中身）は1文字も変えない＝編集画面では全部見える。
       行を除いて何も残らない記録は、日付だけの行になるので出さない。 */
    /* 処方の行を消す前に、前回と比べて処方の中身が変わった記録に印を付ける（2026-10-25 本人指示・medlogRxChanged_） */
    var rxRes=medlogRxChanged_(mlog), rxCh=rxRes.changed, rxMulti=rxRes.clinics>=2;
    mlog=mlog.map(function(s,i){
      var t=String((s&&s.text)||'').split('\n').filter(function(ln){ return !MEDLOG_HIDE_RE.test(ln); }).join('\n').replace(/^\n+|\n+$/g,'');
      var o={}; for(var k in s) if(Object.prototype.hasOwnProperty.call(s,k)) o[k]=s[k];
      o.text=t; o.rxChanged=!!rxCh[i]; o.rxClinic=rxMulti?String((s&&s.clinic)||'').trim():''; return o;
    }).filter(function(s){ return String(s.text||'').trim()!=='' || s.rxChanged; });   /* 処方の行しか無くても、変わった記録は印だけで出す */
    /* ★医師名・医療機関名の行と「[訪問診療]」の印も出さない（2026-10-20 代表者の決定。毎回同じで、縦に長くなるだけのため）。
       かかりつけ・主治医は医療情報の欄で見られる。★記録（doctor・clinic・source）は変えない＝編集画面では見える。
       本文が無く医師名だけの記録は、日付だけの行になるので出さない */
    /* ★見出しの整え（2026-10-20 代表者の決定）: 「【Dr.へ伝えた内容】」が「特変なし。」だけの時は見出しごと出さない／
       「【診察の結果】」は「【診察結果】」と出す／2つの見出しの下の文は2文字下げて出す（medlogBodyHtml_）。表示だけで記録は変えない */
    var mlogHtml=mlog.map(function(s){
      var body=medlogBodyHtml_(s.text);
      /* 処方の変更の印は記録の先頭に1行（画面と紙の両方・2026-10-25 本人指示） */
      /* 医療機関が2つ以上の方は、どの医療機関の処方かを後ろに添える（指定の文言は変えない・同日の追加指示） */
      if(s.rxChanged) body='<div class="ml-l ml-rx">'+esc(MEDLOG_RX_NOTE)+(s.rxClinic?'〔'+esc(s.rxClinic)+'〕':'')+'</div>'+body;
      if(!body) return '';
      /* 日付の欄は「2026年12月31日」が入る幅にそろえる（日付の長さで見出しの左端がずれないように・2026-10-20） */
      return'<div style="display:flex;gap:10px;padding:1px 0"><span style="flex-shrink:0;font-weight:700;color:var(--pri-d);width:8.2em;white-space:nowrap">'+esc(fmtJDate(s.date)||s.date||'')+'</span><div style="flex:1;min-width:0">'+body+'</div></div>';
    }).filter(String);
    var mlogCnt=mlogHtml.length;
    mlogHtml=mlogHtml.join('');
    h+='<div class="sec" data-cnt="'+mlogCnt+'"><div class="sec-lbl">医療支援経過</div><div class="sec-body"><div class="cell" style="border-right:none;border-bottom:none">'+mlogHtml+'</div></div></div>';
  }
  /* ★嗜好・本人らしさ／生活歴／意向・ACP の3欄は、2026-08-15 指示で【支援経過の上】へ移した（上を参照）。
     ここには置かない（同じ欄を2箇所に出さない） */
  // 対象アプリ
  var tApps=Array.isArray(r.targetApps)?r.targetApps:null;
  var tBadges=APP_TARGETS.map(function(p){
    var on=tApps?tApps.indexOf(p[0])>=0:true;
    return'<span class="tag" style="background:'+(on?'var(--ok-l);color:var(--ok)':'var(--g1);color:var(--g5)')+'">'+(on?'✓ ':'– ')+esc(p[1])+'</span>';
  }).join(' ');
  h+='<div class="sec"><div class="sec-lbl">対象</div><div class="sec-body"><div class="cell" style="border-right:none;border-bottom:none"><span class="lab">対象アプリ</span><div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:2px">'+tBadges+'</div></div></div></div>';
  /* 移行前の記載（読み取り専用・画面のみ・印刷には出さない）。
     2026-08-12 に様式化した項目の「元の値」。自動変換できなかったぶんが残っているので、
     人が新様式へ写すまで見えるようにしておく。★データは消していない（原則4）。 */
  var bfOld=bfLegacy(r);
  if(bfOld.length){
    h+='<div class="sec sec-bflegacy"><div class="sec-lbl">移行前の記載</div><div class="sec-body">'+
      '<div class="cell" style="border-right:none;background:var(--g0)"><span class="lab">この欄について</span>'+
      '<div class="fulltext">上の様式へ差し替える前の記載です。表示のみで編集できません（印刷には出ません）。'+
      '内容を様式へ写し終えたら、この欄は無視して構いません。</div></div>'+
      bfOld.map(function(o,i){
        var last=(i===bfOld.length-1);
        return '<div class="cell" style="border-right:none'+(last?';border-bottom:none':'')+'">'+
               '<span class="lab">'+esc(o.label)+'</span>'+
               '<div class="fulltext bflegacy">'+esc(o.value)+'</div></div>';
      }).join('')+
    '</div></div>';
  }
  /* 移行時の退避データ（読み取り専用・画面のみ）。
     元スプレッドシートにあってマスタに対応欄が無い値（保険証の有効期限・寝具リース・享年など）は
     unmappedRaw に保存されているが、これまでどの画面にも表示されず死蔵していた（2026-08-08 監査）。
     ★入力欄は作らない。編集できるようにすると collectForm の引き継ぎと二重管理になる。 */
  var uraw=Array.isArray(r.unmappedRaw)?r.unmappedRaw.filter(function(o){return o&&String(o.value==null?'':o.value).replace(/[\s　]/g,'')}):[];
  if(uraw.length){
    h+='<div class="sec sec-unmapped"><div class="sec-lbl">移行時の退避</div><div class="sec-body">'+
      '<div class="cell" style="border-right:none;background:var(--g0)"><span class="lab">この欄について</span>'+
      '<div class="fulltext">元の入居者情報スプレッドシートにあった項目のうち、マスタに対応欄が無いものです。表示のみで編集できません（印刷には出ません）。</div></div>'+
      uraw.map(function(o,i){
        var last=(i===uraw.length-1);
        var lab=String(o.label||'（項目名なし）')+(o.col?('（元シート 列'+o.col+'）'):'');
        return '<div class="cell" style="border-right:none'+(last?';border-bottom:none':'')+'">'+
               '<span class="lab">'+esc(lab)+'</span>'+
               '<div class="fulltext">'+esc(o.value)+'</div></div>';
      }).join('')+
    '</div></div>';
  }
  h+='</div>';
  /* ひと目カード（画面だけ・2026-10-16 第2弾）。紙の様式（.sheet）の外、先頭に置く */
  $('viewBox').innerHTML=glanceHtml_(r)+h;
  /* 「印刷しない」に指定された欄を紙から外す（画面には帯を付けて残す）。
     ★描画のいちばん最後に掛ける。renderView 本体には手を入れない（既存レイアウトの保護） */
  applyPrintHide($('viewBox'),r);
  paintHospBtn(r);
  // ジェノグラム欄クリック → 家系図アプリで作成/編集
  var gb=$('viewBox').querySelector('.geno-box');
  if(gb)gb.addEventListener('click',function(){openGenogram(this.getAttribute('data-geno'))});
  /* ほかの端末で描いた家族構成図が新しければ、枠の中身だけ差し替える（統合 0056） */
  rmGenoCloud_(r);
  try{ if(window.RMPhoto) RMPhoto.paintDetail(r); }catch(e){}   /* 顔写真（ひと目カードの先頭・画面だけ・2026-12-02 本人指示） */
  viewNavPaint_();   /* 目次と、欄をたたむ見出し（画面だけ・2026-10-16 第2弾） */
}

/* ═══════════ 入院/復帰トグル（状態だけの部分更新） ═══════════
   氏名や医療情報は触らず、GAS の setState で hospitalized だけを書き換える。
   排泄記録・週間計画も同じ状態を見る（共有名簿 su_residents_common 経由）ので、
   ここでの変更は保存成功後に共有名簿へも即反映する。記録・履歴は一切消さない。 */
function paintHospBtn(r){
  var b=$('hospBtn'); if(!b)return;
  if(!r||r.id==null){b.hidden=true;return}
  var on=!!r.hospitalized;
  b.hidden=false; b.disabled=false;
  b.textContent=on?'🏠 退院（在籍へ戻す）':'🏥 入院にする';
  b.setAttribute('aria-pressed',on?'true':'false');
}
/* 入院/退院の案内に添える「どなたの」（例「101号室 ○○ 様」）。居室・氏名とも無ければ ''（＝添えない）。
   氏名は記録の表記のまま使う（前後の空白だけ落とす。中の空白・異体字は直さない）。画面に出すだけで、どこにも保存しない */
function hospWho_(r){
  if(!r)return '';
  var room=String(r.room==null?'':r.room).trim(), name=String(r.name==null?'':r.name).trim();
  if(!room&&!name)return '';
  return (room?room+'号室':'')+(room&&name?' ':'')+(name?name+' 様':'の方');
}
/* 入院/退院の成功の案内。who が '' の時は従来どおりの文言 */
function hospDoneMsg_(on,who){
  return on?('🏥 '+(who?who+'を':'')+'入院中にしました'):('🏠 '+(who?who+'の':'')+'入院を解除しました');
}
/* 一覧を見ている時は、詳細で開いていた方の案内でも「どなたの」を添える（一覧では誰の変更か見えないため） */
function hospOnList_(){ var l=$('sc-list'); return !!(l&&l.classList&&l.classList.contains('on')); }
/* 入院/退院の結果の控え（番号→{hz:入院か, at:サーバーが付けた時刻}）。2026-10-02
   結果が届いた時にその方を開き直している最中だと、開き直しの読み取りが書き込みより先に済んでいて、
   古い入院の状態で詳細が描かれることがある。開き直しの記録が届いた時（openResident）にここを見て、
   記録の hospitalizedAt が控えより古ければ控えの値を当て直す。同じか新しければ記録のまま（他端末の変更を潰さない）。
   ★控えるのは「その方をまさに開き直している最中」（curResident が空で、最後に openResident に渡した番号が同じ）の時だけ。
     openResident は呼ぶたびに古い控えを捨てるので、控えの寿命は開き直しの数秒に限られる。期限なしに残すと、
     他端末が古い編集画面から保存して hospitalizedAt が過去へ戻った時に、後日開いた時の正しい記録を控えで隠してしまう。
   持つのは番号・真偽・時刻だけ（氏名は持たない）。どこにも保存しない */
var hospPend_={}, hospOpening_=null;
function hospNote_(sid,hz,at){
  if(sid==null||!at||curResident||hospOpening_!==String(sid))return;
  hospPend_[String(sid)]={hz:!!hz,at:String(at)};
}
function hospApplyPend_(rec){
  if(!rec||rec.id==null)return;
  var k=String(rec.id), p=hospPend_[k]; if(!p)return;
  delete hospPend_[k];
  if(String(rec.hospitalizedAt||'')>=p.at)return;   // 記録の方が新しいか同じ（ISO 形式どうしの文字列比較）
  rec.hospitalized=p.hz; rec.hospitalizedAt=p.at;
}
function toggleHosp(){
  if(!curResident||curResident.id==null)return;
  if(!rmOn_()){toast('⚠️ 入居者マスタの接続先が入っていません。接続設定の「入居者マスタ・フェイスシート」にURLと合言葉を入れてください（画面下の「☁️ 同期設定」からも入れられます）');return}
  var next=!curResident.hospitalized, b=$('hospBtn');
  /* ★取り直しで照合する時のために「誰の・どちらへの変更か」を控える。
     応答を待つ間に別の方を開かれても、控えた id で判定すれば取り違えない。 */
  var sid=curResident.id, want=next;
  var dg=devGen;   // 出した時の世代（現場用へ切り替わると applyDeviceGuard が進める）（2026-10-01）
  /* 案内に添える「どなたの変更か」（押した時点の居室・氏名）。応答までに別の方を開いた時だけ添える（2026-10-02 本人指示） */
  var who=hospWho_(curResident);
  if(b)b.disabled=true;
  setSync('保存中…');
  apiPost({action:'setState',id:sid,hospitalized:next,src:'master'}).then(function(d){
    if(!d||d.ok!==true)throw new Error('更新できませんでした');
    /* ★応答を待つ間に端末が現場用へ切り替わった。開いていた方の記録は捨ててある（applyDeviceGuard）ので、
       画面・名簿には触れずに終える（サーバーへの保存は済んでいる。名簿は次の取り直しで最新になる）。
       これが無いと curResident が null で例外になり、現場端末から取り直しの通信が出て
       「反映を確認しました」と案内してしまう */
    if(dg!==devGen){ if(b)b.disabled=false; return; }
    /* ★結果は控えた番号（sid）の方にだけ書く。応答を待つ間に別の方を開かれていたら、その方の記録・画面には
       触らない（失敗側の取り直しと同じ考え方）。直す前は応答が届いた時点の curResident に書いていたため、
       押していない方に入院の印が付き（退院なら印が消え）、共有名簿にもそのまま配っていた（2026-10-02）。
       別の方の読み込み中（curResident が null）に届いた時も、例外から取り直しへ回さずここで終える */
    var hz=!!d.hospitalized;
    var same=!!(curResident&&String(curResident.id)===String(sid));
    // 一覧キャッシュと共有名簿へも即反映（他アプリはネット無しでも共有名簿を読む）
    for(var i=0;i<roster.length;i++){
      if(String(roster[i].id)===String(sid)){roster[i].hospitalized=hz;break}
    }
    saveRosterCache();writeCommonRoster();
    setSync('保存OK','ok');
    toast(hospDoneMsg_(hz,same&&!hospOnList_()?'':who));
    if(same){
      curResident.hospitalized=hz;
      curResident.hospitalizedAt=d.hospitalizedAt||'';
      renderView(curResident);
    }else{
      hospNote_(sid,hz,d.hospitalizedAt);   // その方を開き直している最中なら、届いた記録が古い時に当て直す
    }
    renderRoster();
  }).catch(function(e){
    if(dg!==devGen){ if(b)b.disabled=false; return; }   // 同上（切り替え後は取り直しの確認をしない）
    /* ★§13: 失敗表示でも書けていることがある。値の上書きなので取り直して現物で判定する */
    setSync('確認中…');
    apiGet({action:'getResident',id:sid},25000).then(function(d){
      /* ★確認を待つ間に現場用へ切り替わった（未保存があってブロックだけの場面）。案内には氏名が載りうるので出さない（2026-10-02） */
      if(dg!==devGen) return;
      var got=(d&&d.record)||null;
      var same=!!(curResident&&String(curResident.id)===String(sid));
      /* ★成否は現物だけで決める。確認を待つ間に別の方を開かれても「反映できているのに失敗」と
         誤報しない。画面の書き換え（curResident・renderView）だけを、いま開いている方が
         同じ id の時に限る。 */
      if(got&&got.hospitalized===want){
        for(var i=0;i<roster.length;i++){
          if(String(roster[i].id)===String(sid)){roster[i].hospitalized=want;break}
        }
        saveRosterCache();writeCommonRoster();
        setSync('保存OK','ok');
        toast(hospDoneMsg_(want,same&&!hospOnList_()?'':who)+'（応答は届きませんでしたが、反映を確認しました）');
        if(same){
          curResident.hospitalized=want;
          curResident.hospitalizedAt=got.hospitalizedAt||'';
          renderView(curResident);
        }else{
          hospNote_(sid,want,got.hospitalizedAt);   // 同上
        }
        renderRoster();
        return;
      }
      setSync('保存失敗','err');toast('⚠️ '+((same&&!hospOnList_())||!who?'':who+'の入院・退院を')+'変更できていません: '+rmErrWords_(e,'入院・退院の切り替え')+'。もう一度お試しください');
    }).catch(function(){
      if(dg!==devGen) return;   // 同上
      var same=!!(curResident&&String(curResident.id)===String(sid));
      setSync('確認できず','err');toast('⚠️ '+((same&&!hospOnList_())||!who?'':who+'の入院・退院を')+'変更できたか確認できませんでした。画面を再読み込みして、入院の表示を確かめてください');
    }).then(function(){ if(b)b.disabled=false; });
  });
}

