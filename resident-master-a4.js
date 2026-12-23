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
/* ═══ 印刷の前に薬効辞書（med_dict）を待つ（2026-09-24 本人決定 Q2）═══
   ★時間切れで黙って1列へ落として刷らない。待っている間は「読み込み中…」とキャンセルを必ず見せる。
   ★取得が確定的に失敗したら（通常のやり直し apiGetRetry の後）自動では刷らない。
     「再試行」「効能欄なしで印刷」（人が明示的に選ぶ）「やめる」を出す。
   ★待っているあいだに別の方・別の画面へ移っていたら刷らない（printWithDayUse と同じ守り）。
   need()  … 待つ必要があるか（辞書が未取得で、効能欄を出しうる時だけ true）
   stillOk() … 刷ってよいか（いま開いている方・画面が押した時と同じか）
   go()    … 実際に刷る（従来の印刷経路をそのまま呼ぶ） */
var mdPrintSeq=0;
function mdWaitUi_(msg, acts){
  var m=$('mMedWait'); if(!m) return;
  if(msg===null){ m.classList.remove('on'); return; }
  $('mMedWaitMsg').textContent=msg;
  var box=$('mMedWaitAct'); box.innerHTML='';
  acts.forEach(function(a){
    var b=document.createElement('button');
    b.type='button'; b.className='btn '+a[1]; b.textContent=a[0];
    b.addEventListener('click',a[2]);
    box.appendChild(b);
  });
  m.classList.add('on');
  var f=box.querySelector('button'); if(f){ try{ f.focus(); }catch(e){} }
}
/* ⌘/Ctrl+P（OSの印刷）は上の待ちを通らない（2026-09-24 レビュー指摘）。紙は変えない
   （画面どおり＝効能欄なしの1列で刷られる）が、刷った後に画面へ理由を必ず出す。
   ★対象は詳細画面の通常印刷だけ。A4様式（body.a4-on）は薬剤情報の欄を刷らないので対象外。
   ★ボタン経路（mdPrintViaBtn_）は、辞書を待った後か「効能欄なしで印刷」を人が選んだ後なので出さない。 */
var mdPrintViaBtn_=false, mdPrintWarnPending_=false;
var MEDS_KEYPRINT_NOTE='薬効辞書の読み込み前に印刷されたため、効能欄なしで印刷されました。画面の印刷ボタンをお使いください';
window.addEventListener('beforeprint',function(){
  if(mdPrintViaBtn_) return;
  var sc=$('sc-view');
  if(!sc||!sc.classList.contains('on')||document.body.classList.contains('a4-on')) return;
  if(!curResident||!String(curResident.medsRegular||'').trim()) return;
  if(document.querySelector('#viewBox .meds-reg .meds-note')) mdPrintWarnPending_=true;
});
function mdPrintWarnFlush_(){
  if(!mdPrintWarnPending_) return;
  mdPrintWarnPending_=false;
  toast(MEDS_KEYPRINT_NOTE);
}
window.addEventListener('afterprint',mdPrintWarnFlush_);
/* afterprint が来ない環境向け（印刷メディアを抜けたのを合図にする。他の保険と同じ作法） */
try{
  var _mdmq=matchMedia('print');
  var _mdmqFn=function(e){ if(!e.matches) mdPrintWarnFlush_(); };
  if(_mdmq.addEventListener)_mdmq.addEventListener('change',_mdmqFn);
  else if(_mdmq.addListener)_mdmq.addListener(_mdmqFn);
}catch(e){}
/* 待っている印刷を取り消す（キャンセル・やめる・ブラウザの「戻る」の3経路で共通） */
function mdPrintCancel_(){ mdPrintSeq++; mdWaitUi_(null); }
function mdPrintGate_(need, stillOk, go){
  if(!need()){ go(); return; }
  var seq=++mdPrintSeq;
  function stop(){ mdPrintCancel_(); }
  function goIfOk(){
    if(!stillOk()){ toast('別の方の画面へ移ったため、印刷を中止しました。もう一度押してください'); return; }
    go();
  }
  function wait(){
    mdWaitUi_('薬効辞書を読み込み中…\n効能欄を付けて印刷するため、届くまでお待ちください。',
      [['キャンセル','btn-gray',stop]]);
    mdLoad_(false,true).then(function(){
      if(seq!==mdPrintSeq) return;          /* キャンセル済み＝何もしない */
      mdWaitUi_(null);
      goIfOk();
    },function(e){
      if(seq!==mdPrintSeq) return;
      var why=mdErr||String((e&&e.message)||'');
      mdWaitUi_('薬効辞書を読み込めませんでした'+(why?('（'+why+'）'):'')+'。\n'+
        '効能欄を付けて印刷するには「再試行」を押してください。',
        [['再試行','btn-sec',wait],
         ['効能欄なしで印刷','btn-gray',function(){ mdPrintSeq++; mdWaitUi_(null); goIfOk(); }],
         ['やめる','btn-gray',stop]]);
    });
  }
  wait();
}
/* 印刷の直前に、デイ利用日が「取得中…」のまま紙に載るのを防ぐ。取得を待って画面を
   差し替えてから刷る。★取れなくても必ず刷る（欄が「未確認」になるだけ）。
   ★★待っているあいだに別の方の画面へ移っていたら刷らない。A4様式（a4Print）と同じ守りで、
     片方にだけ入れない。curId は「いまこの瞬間に開いている方の利用者No」を返す関数
     （その変数名がアプリごとに違うので関数で受け取る）。
   ★取得できなかった理由（接続先が未設定 等）は必ず画面にも出す。紙の「未確認」だけでは
     直せる原因が操作者に伝わらない。
   ★連打は無言で捨てない（押したのに何も起きないと壊れたと判断される）。 */
var duPrinting=false;
function printWithDayUse(rec,curId,doPrint){
  if(duPrinting){ toast('デイ利用（週間計画）を取得しています。少しお待ちください'); return; }
  duPrinting=true;
  var who=(rec&&rec.id!=null)?String(rec.id):null;
  if(!duFresh())toast('デイ利用（週間計画）を取得しています…');
  a4EnsureDayMap().then(function(warn){
    duPrinting=false;
    if(who!==curId()){
      toast('別の方の画面へ移ったため、印刷を中止しました。もう一度押してください');
      return;
    }
    if(warn)toast(warn);
    patchDayUse(rec);
    doPrint();
  }).catch(function(){ duPrinting=false; });
}
/* ══ 1つの欄に2件ぶんが区切りなしで入っている時、表示だけ行に分ける（2026-08-19 指示）══
   移行元のスプレッドシートで、2つの医院の情報が1つのセルに続けて入力されていた方がいる
   （病院名が2つ続く／電話番号が続けて12桁 等）。紙の上で読み分けられず、救急搬送先や
   処方と同じ紙で外部へ渡すため、誤読の危険がそのまま残る。
   ★データには一切触らない。紙と画面の【見え方】だけを変える。元の文字は1つも足さない・消さない。
   ★件数は【電話番号】だけで決める。形が決まっていて確実に数えられる唯一の項目だから。
     電話が1件しか無い方には何もしない＝取り違えの余地を作らない。
   ★分けられない項目は元のまま出す（1つでも分けられなければ全部やめる、にはしない）。
   ★この4本は resident-master.html と facesheet.html で【逐語同一】にすること。
     食い違うと、同じ方の詳細画面とフェイスシートで別の分かれ方をする。 */
var MP_TEL_RE=/0\d{1,3}-\d{2,4}-\d{3,4}/g;
var MP_ORG_RE=/(クリニック|病院|医院|診療所|センター|歯科|薬局|薬店)/g;
function mpStr(v){ return String(v==null?'':v).trim(); }
/* 電話・FAX: 「番号だけが2つ以上つながっている」時だけ分ける。
   「096-000-0000（内線2）」のように番号以外の文字が1つでも混ざるなら触らない。 */
function mpTel(v){
  var s=mpStr(v);
  if(!s||/[\n\r]/.test(s))return null;          // 既に分かれているなら触らない
  var m=s.match(MP_TEL_RE);
  if(!m||m.length<2)return null;
  if(m.join('')!==s.replace(/[\s　]+/g,''))return null;
  return m;
}
/* 医院名: 医療機関を表す語で切る。歯止めは4つ。1つでも欠けると【実在しない機関名】を紙に作る。
   ①最後がその語で終わっていない時は切り方が分からないので触らない
   ②切った先が「附属」「分院」等で始まる時は、そこは1つの名前の途中なので切らない
   ③★切った先が医療機関の語そのもので始まる時も切らない。
     これが無いと「◯◯歯科クリニック」が「◯◯歯科」「クリニック」に割れる。
     歯科のいちばん普通の名乗り方なので実害が大きい（2026-08-20 のレビュー指摘）
   ④★切り出した1件の「固有の部分」が2文字未満なら分割そのものをやめる。
     「◯◯病院前薬局」を「◯◯病院」「前薬局」と割らない（固有部分が「前」の1文字＝不自然）。
     ★1文字の固有名（「森クリニック」等）も分けない側へ倒れるが、外部へ渡る紙に
       実在しない機関名を出すよりは「分けずに1行のまま出す」方が安全。 */
var MP_ORG_NG=/^(附属|付属|分院|別院|本院|新館|別館|東館|西館|南館|北館|前|裏|横|第[0-9０-９一二三四五六七八九十]|クリニック|病院|医院|診療所|センター|歯科|薬局|薬店)/;
function mpOrgOk(part){
  var s=String(part).replace(new RegExp(MP_ORG_RE.source,'g'),'').replace(/[\s　・]/g,'');
  return s.length>=2;
}
function mpOrg(v,n){
  var s=mpStr(v);
  if(!s||!(n>=2)||/[\n\r]/.test(s))return null;
  var re=new RegExp(MP_ORG_RE.source,'g'), out=[], last=0, m;
  while((m=re.exec(s))){
    var e=m.index+m[0].length;
    if(MP_ORG_NG.test(s.slice(e)))continue;     // ここで切ると1つの名前を割ってしまう
    out.push(s.slice(last,e)); last=e;
  }
  if(last!==s.length)return null;
  if(out.length!==n)return null;
  for(var i=0;i<out.length;i++) if(!mpOrgOk(out[i])) return null;
  return out;
}
/* 氏名: 「姓 名」が n 組つながっている形の時だけ分ける。
   ★あいだのかたまりが【4文字ちょうど】の時だけ分ける（名2文字＋姓2文字）。
     5文字以上は「名3＋姓2」とも「名2＋姓3」とも読めて決められない。
     例「太郎長谷川」は「太郎長／谷川」とも「太郎／長谷川」とも読めるので、
     実在しない氏名を紙に出さないよう【分けない】側へ倒す（元のまま1行で出る）。
     ★この制限を外すと3文字姓の方の氏名が1文字ずれて紙に載る。版面は整って見えるので
       読み手が誤りに気づけない（2026-08-20 のレビュー指摘）。緩めないこと。 */
var MP_NAME_NG=/^[々ゝゞヽヾー・]/;
function mpPerson(v,n){
  var s=mpStr(v);
  if(!s||!(n>=2)||/[\n\r]/.test(s))return null;
  var sp=[], re=/[ 　]/g, m;
  while((m=re.exec(s)))sp.push(m.index);
  if(sp.length!==n)return null;                 // 「姓 名」が n 組の形でなければ触らない
  var out=[], start=0;
  for(var i=1;i<n;i++){
    if(sp[i]-(sp[i-1]+1)!==4)return null;       // ★4文字ちょうど以外は決められないので分けない
    var cut=sp[i]-2;
    if(cut<=sp[i-1]+1)return null;              // 前の方の名が空になる＝仮定が成り立たない
    if(MP_NAME_NG.test(s.slice(cut)))return null;  // 姓の先頭になり得ない字＝仮定が外れている
    out.push(s.slice(start,cut)); start=cut;
  }
  out.push(s.slice(start));
  return out;
}
/* 1つの医療機関グループ（機関名・担当者・電話・FAX）をまとめて判定する */
function mpSplit(org,person,tel,fax){
  var t=mpTel(tel), f=mpTel(fax), n=t?t.length:0;
  if(!n)return null;
  return {n:n, org:mpOrg(org,n), person:mpPerson(person,n), tel:t,
          fax:(f&&f.length===n)?f:null};
}
/* 表示値。分けられなかった項目は元の値をそのまま返す */
function mpVal(v,arr){ return (arr&&arr.length)?arr.join('\n'):v; }
function renderA4(r){
  /* デイ利用（週間計画）は【伏せる処理より先に】引く。基本情報を伏せると描画用コピーから
     氏名が消え、§6-⑨ の「利用者Noで引いた後に氏名を突き合わせる」が通らなくなるため
     （関係の無い欄を伏せただけでデイ利用が空欄になってしまう）。 */
  var dayInfo=a4DaysFor(r);
  /* ══ 印刷しない欄（2026-08-17 指示）══
     A4様式は欄の構成が固定なので「枠は残して中身を空にする」。枠ごと消すと外部様式の体裁
     （原本との対応）が崩れ、受け取った側がどの欄が抜けたのか分からなくなる。
     ★描画用のコピーだけを空にする。元の r には一切触らない（画面・保存に影響させない）。
     ★詳細画面の欄名とA4の欄名は1対1ではない。A4の「基本事項」は詳細の【基本情報＋基本事項】、
       A4の「治療中の病気」は詳細の【既往歴・サービス】由来、「問題行動 等」は【ADL・状態】由来、
       生活リズムは詳細の【事業所】欄の中にある。値がどの欄から来ているかで振り分ける。
     ★A4に出ない欄（認知・意思疎通／嗜好／生活歴／意向・ACP 等）はここに書かない＝指定しても
       A4の見た目は変わらない（通常の「🖨️ 印刷」では効く）。 */
  var nop=printHideSet(r), nopW=false;
  if(Object.keys(nop).length){
    var A4_CLR={
      basic:['name','kana','gender','birthDate','careLevel','careCertStart','careCertEnd','certDate',
             'copayRate','welfare','admissionDate','dischargeDate','height','weight','adl','bedriddenRank','dementia'],
      /* ★dischargeDate と postDischarge は 2026-08-17 に A4 から描画ごと外したので、
         ここで消しても見た目は変わらない。詳細画面との対応表として残置する */
      basicItems:['preAdmission','postDischarge'],
      family:['family'],
      biz:['careOffice','careManager','careOfficeTel','careOfficeFax',
           'welfareEquip','welfareEquipStaff','welfareEquipTel','rhythm'],
      medical:['hospital','doctor','hospitalTel','hospitalFax','emergencyHospital',
               'pharmacy','pharmacyTel','pharmacyFax','allergy','sideEffects','pastHistory'],
      meds:['medsRegular','medsNotes'],
      meal:['mealStaple','mealSide','mealNote'],
      disease:['diseases','currentDiseases'],
      adl:['bpsd','problemBehavior'],
      support:['supportLog']
    };
    var cp=JSON.parse(JSON.stringify(r));
    Object.keys(A4_CLR).forEach(function(k){
      if(!nop[k])return;
      A4_CLR[k].forEach(function(f){ delete cp[f] });
    });
    nopW=!!nop.basic;   // 体重・BMIは体重管理アプリ（localStorage）から引くので別途止める
    r=cp;
  }
  var w=nopW?null:weightView(r);
  var wkg=(w&&w.val)?w.val:(r.weight?r.weight+' kg':'');
  var bmi=nopW?'':((w&&w.bmi)?w.bmi:calcBMI(r.height,r.weight));
  /* 生活リズムは「保存が無い方にも施設共通の既定時刻を重ねて出す」仕様（2026-08-12 裁定）なので、
     rhythm を消すだけでは既定が出てしまう。事業所欄を伏せた時はここで止める */
  var rh=nop.biz?{}:rhythmOf(r);
  /* デイ利用は詳細画面では【事業所】欄の中（dayUse が rhythm の隣）なので、生活リズムと同じ扱いにする。
     ★確かめられなかった時（未取得・氏名の食い違い等）は空欄にせず「?」と「（未確認）」を紙に出す。
       空欄のままだと『デイを使っていない方』と区別が付かず、週3回通っている方の紙が
       「利用なし」と読まれる（伏せた欄を空欄にしないのと同じ理由）。
     ★事業所欄を伏せた時は【意図して空にしている】ので「未確認」とは書かない。 */
  var dayUnk=!nop.biz&&dayInfo.state==='unknown';
  /* 縦書きの中でハイフンだけを縦棒に見せる（縦組みの「9 から 13.5 まで」の読み）。
     ★文字は1つも変えない。包むだけ＝コピーすれば「9-13.5」のまま、データにも触れない。
     ★esc() の後に包む。esc はハイフンを変換しないので、この順で安全。 */
  var a4DayTxt=function(s){ return esc(s).replace(/-/g,'<i class="hy">-</i>'); };

  var dayArr=nop.biz?null:dayInfo.days;
  /* 欄の数は様式の6つのまま（営業曜日が7日の施設だけ7つ）。営業曜日が6日より少ない施設は、残りを見出しの無い空の欄にする（仮置き） */
  var a4Dc=a4DcDays_(), a4DcN=Math.max(6,a4Dc.length), dayCells='';
  for(var a4i=0;a4i<a4DcN;a4i++){
    var a4d=(a4i<a4Dc.length)?a4Dc[a4i]:-1;
    dayCells+='<div class="a4-day-c"><span class="a4-day-h">'+(a4d<0?'':esc(A4_DOW_JA[a4d]))+'</span>'+
              '<span class="a4-day-v">'+(a4d<0?'':a4DayTxt(dayUnk?'?':((dayArr&&dayArr[a4d])||'')))+'</span></div>';
  }
  /* ★「治療中の病気」「問題行動」は様式化後の正データ（diseases[]・bpsd）から組み立てる。
     旧キー（currentDiseases / problemBehavior）は2026-08-12に入力欄が廃止された凍結値で、
     新規登録の方は恒久的に空・移行済みの方は古い病名のまま。旧キーは【様式が空の時の控え】に回す。
     この帳票は救急搬送先・処方と同じ紙に載る＝外部への申し送り想定なので、ここが最重要（H1）。 */
  /* 医療機関が2件ぶん1つの欄に入っている方は、表示だけ行に分ける（2026-08-19 指示）。
     ★伏せる処理（printHide）の後の r を渡す＝伏せた欄は元から空なので何も起きない。 */
  var mpH=mpSplit(r.hospital,r.doctor,r.hospitalTel,r.hospitalFax);
  var mpP=mpSplit(r.pharmacy,'',r.pharmacyTel,r.pharmacyFax);
  var bf=bfView(r);
  var disTxt=bf.diseases.length
    ? bf.diseases.map(function(d){
        return bfStr(d.name)+(bfStr(d.onset)?'（'+bfStr(d.onset)+'）':'');
      }).filter(String).join('、')
    /* 旧キー（自由文）は1病名1行で入っている方がいる。紙では「、」で区切って同じ行に続ける
       （2026-10-08 管理者の指示）。行末の読点は落として「、、」にしない。データは変えない */
    : String(r.currentDiseases||'').split(/\r?\n/).map(function(x){
        return x.replace(/[、,，\s　]+$/,'').trim();
      }).filter(String).join('、');
  var bpsdTxt=BF_BPSD.filter(function(p){return bf.bpsd[p[0]]}).map(function(p){return p[1]}).join('、');
  if(bfStr(bf.bpsd.note))bpsdTxt+=(bpsdTxt?'／':'')+bfStr(bf.bpsd.note);
  if(!bpsdTxt)bpsdTxt=String(r.problemBehavior||'');
  /* 生活リズム: 旧様式と同じ縦タイムライン。起床・就寝は記録がある方だけ出す */
  var rhyRows=RHYTHM_KEYS.map(function(p){
    var v=rh[p[0]]; if(!v)return'';
    /* 旧様式は「8:00」表記。既定値（08:00）の先頭0だけ落とし、記録値の中身は変えない */
    var tv=String(v).replace(/^0(\d:)/,'$1');
    /* 「20:00〜21:00」のような幅の広い時刻は「〜」の【前】で折り返す。文字は1つも変えず、
       改行位置だけ決める。
       ★2026-08-20 実測（--a4fs:12px 固定・記録1件で a4Fit が縮めない条件）:
         「〜21:00」は12pxで約42px あり時刻列(30px)に入りきらないので、さらに「〜」の後で
         折り返して【3行】になる（6:00 / 〜 / 07:00）。読みにくいが枠からはみ出しはしない
         （11条件で `scrollWidth>clientWidth` と枠外への突き抜けを機械照合し、いずれも0件）。
         ★実データにこの表記は現在1件も無い（2026-08-17 実測）。
         入るようになって3行が気になる場合は、この行だけ時刻を小さくするか、
         時刻列を広げてラベル側（余裕7px）から取る。どちらも実測してから決めること。 */
    var tmHtml=(tv.length>6&&tv.indexOf('〜')>=0)
      ? tv.split('〜').map(function(x){return esc(x)}).join('<br>〜')
      : esc(tv);
    return '<div class="a4-rhy-i"><span class="tm">'+tmHtml+'</span><b>'+esc(p[1])+'</b></div>';
  }).filter(String).join('');
  /* 家族: 1行1名。緊急連絡先列にはその方が緊急連絡先なら氏名を出す（旧様式の列構成） */
  var fam=Array.isArray(r.family)?r.family.filter(function(f){return f&&(f.name||f.phone||f.address)}):[];
  var famRows=fam.length?fam.map(function(f){
    var nm=famWho(f);   /* KP は氏名の後に :KP（他の画面と同じ見せ方に揃える） */
    return '<div class="a4-row">'+
      a4Cell('',nm,'1.1')+a4Cell('',f.address||'','1.5')+a4Cell('',f.phone||'','1')+
      a4Cell('',f.emergency?nm:'','1')+'</div>';
  }).join(''):'<div class="a4-row">'+a4Cell('','','1.1')+a4Cell('','','1.5')+a4Cell('','','1')+a4Cell('','','1')+'</div>';
  /* 支援経過: 新しい順（詳細画面と同じ並び）。1枚固定の様式なので入るだけ出す。
     ★1件ごとに「印刷しない」が付いた記録はここで落とす（2026-08-17） */
  var slog=Array.isArray(r.supportLog)?r.supportLog.filter(function(s){return s&&!s.hide}):[];
  slog.sort(function(a,b){return String((b&&b.date)||'').localeCompare(String((a&&a.date)||''))});
  var slogRows=slog.map(function(s){
    return '<div class="a4-slog-r"><span class="d">'+esc(fmtJDate(s.date)||s.date||'')+'</span>'+
      '<span class="t">'+esc(s.text||'')+'</span></div>';
  }).join('');
  var certTerm=[r.careCertStart,r.careCertEnd].filter(Boolean).map(function(d){return String(d).slice(0,10)}).join(' 〜 ');
  var h=
  '<div class="a4s">'+
    '<div class="a4-head"><div class="a4-title">■利用者基本情報■</div>'+
      '<div class="a4-fac">'+esc(a4Facility().name)+'<br>TEL：'+esc(a4Facility().tel)+'</div></div>'+
    /* ── 基本事項 ── */
    '<div class="a4-sec"><div class="a4-lbl">基本事項</div><div class="a4-bd">'+
      '<div class="a4-row">'+
        a4Cell('氏名',r.name,'1.6')+a4Cell('性別',r.gender,'0.55','ctr')+
        a4Cell('生年月日',fmtWarekiJp(r.birthDate)||r.birthDate,'1.35')+
        a4Cell('西暦',parseIsoDate(r.birthDate)?('（'+String(r.birthDate).slice(0,10).replace(/-/g,'/')+'）'):'','1.1','ctr nowrap')+
        a4Cell('年齢',calcAge(r.birthDate),'0.5','ctr')+a4Cell('介護度',r.careLevel,'0.7','ctr')+
        a4Cell('認定期間',certTerm,'1.3')+a4Cell('負担割合',r.copayRate,'0.7','ctr')+
        /* 生保の有無（2026-08-17 指示）: 受給なし＝「無」・受給あり＝「有」と出す。
           ★welfare は真偽値。そのまま渡すと紙に「true」「false」と英字が出ていた（実測）。
           ★真偽の判定は bulkTruthy を通す。素の truthy で見ると、旧形式の '無'・'なし'・'0' が
             入っていた時に一括編集画面は「無」・この紙は「有」と食い違う（請求・公費に直結する）。
           ★基本情報を「印刷しない」にした時だけは空欄にする。伏せた欄に「無」と断定を出すと、
             伏せたことが「受給なし」という誤った事実として紙に残る（未入力の方は従来どおり「無」）。 */
        a4Cell('生保の有無',(nop.basic?'':(bulkTruthy(r.welfare)?'有':'無')),'0.8','ctr')+
      '</div>'+
      '<div class="a4-row">'+
        /* 退去日はこの様式に出さない（2026-08-17 指示）。詳細画面の「🖨️ 印刷」でも
           2026-08-09 の指示で出していない（.noprint-cell）ので、これで紙は3種類とも揃う。
           ★かつてここに「入居期間は残す」と書いていたが、同日の指示で撤回した（下を参照） */
        a4Cell('入居日',fmtJDate(r.admissionDate)||r.admissionDate,'1.2')+
        /* 入居期間もこの様式に出さない（2026-08-17 指示）。退去日を紙から外しても、
           入居日＋入居期間から退去日を引き算で復元できてしまうため。
           ★退去済みの方だけ空欄にする形は採らない。その方だけ空欄だと「退去済み」と分かり、
             退去の事実を紙に残さないという目的を部分的に損なう。
           ★ただし目的を達しているのは【この様式だけ】。詳細画面の「🖨️ 印刷」と
             フェイスシートの紙には、在籍中の方も【退去済みの方も】入居期間が今も出る
             （cell('入居期間',…) に .noprint-cell が付いていない）。さらに在籍状態「退去」も
             両方の紙に出るため、そちらからは退去日が引き算で復元できる。
             3枚を揃えるかは未裁定（2026-08-17 時点）。揃える時は2ファイル各1行の追加で済む。
           ★a4Days は残す。消すと復活時に同じ不具合（常に空欄）を作り直すことになる */
        a4Cell('BMI',bmi,'0.6','ctr')+a4Cell('身長',r.height?r.height+' cm':'','0.8','ctr')+
        a4Cell('体重',wkg+(w&&w.val&&w.note?'（'+w.note+'）':''),'0.9','ctr')+
        a4Cell('生活自立度',r.bedriddenRank,'0.9','ctr')+a4Cell('認知症自立度',bfNormRank(r.dementia),'1','ctr')+
      '</div>'+
      '<div class="a4-row" style="flex:1;min-height:0"><div class="a4-c" style="flex:0 0 58px"><span class="a4-h">入居前状況</span></div>'+
        '<div class="a4-c a4-free" style="flex:1">'+esc(r.preAdmission||'')+'</div></div>'+
      /* 退去後状況の欄は 2026-08-17 の指示で様式から外した。
         ★データ（postDischarge）は消していない。編集画面の入力欄も詳細画面の表示も従来どおり残る
           （詳細画面では .noprint-cell が付いており、元から紙には出ていない）。
         副作用（意図的）: この行が無くなったぶん、上の「入居前状況」（flex:1）が縦に広がる */
    '</div></div>'+
    /* ── 家族情報 ── */
    '<div class="a4-sec"><div class="a4-lbl">家族情報</div><div class="a4-bd">'+
      /* 列名だけの行。a4-hd で値行（全角スペース1文字）を消し、上下を最大限詰める（2026-08-19 指示） */
      '<div class="a4-row a4-hd">'+a4Cell('ご家族氏名','','1.1')+a4Cell('住所','','1.5')+a4Cell('電話番号','','1')+a4Cell('緊急連絡先','','1')+'</div>'+
      famRows+
    '</div></div>'+
    /* ── 事業所＋医療情報（右にデイ利用＋生活リズム）── */
    '<div class="a4-mid"><div class="a4-mid-l">'+
      '<div class="a4-sec"><div class="a4-lbl">事業所</div><div class="a4-bd">'+
        '<div class="a4-row">'+a4Cell('居宅介護支援事業所',r.careOffice,'1.3')+a4Cell('介護支援専門員',r.careManager,'1')+
          a4Cell('電話番号',r.careOfficeTel,'1')+a4Cell('FAX番号',r.careOfficeFax,'1')+'</div>'+
        '<div class="a4-row">'+a4Cell('福祉用具',r.welfareEquip,'1.3')+a4Cell('担当者',r.welfareEquipStaff,'1')+
          a4Cell('電話番号',r.welfareEquipTel,'1')+a4Cell('',' ','1')+'</div>'+
      '</div></div>'+
      '<div class="a4-sec" style="flex:1;min-height:0"><div class="a4-lbl">医療情報</div><div class="a4-bd">'+
        '<div class="a4-row">'+a4Cell('かかりつけ病院',mpVal(r.hospital,mpH&&mpH.org),'1.3')+a4Cell('主治医',mpVal(r.doctor,mpH&&mpH.person),'1')+
          a4Cell('電話番号',mpVal(r.hospitalTel,mpH&&mpH.tel),'1')+a4Cell('FAX番号',mpVal(r.hospitalFax,mpH&&mpH.fax),'1')+'</div>'+
        '<div class="a4-row">'+a4Cell('救急搬送先（希望）',r.emergencyHospital,'1.3')+a4Cell('かかりつけ薬局',mpVal(r.pharmacy,mpP&&mpP.org),'1')+
          a4Cell('電話番号',mpVal(r.pharmacyTel,mpP&&mpP.tel),'1')+a4Cell('FAX番号',mpVal(r.pharmacyFax,mpP&&mpP.fax),'1')+'</div>'+
        /* アレルギー・副作用 等は従来の7割の幅（2026-10-08 管理者の指示）。合計2.6は変えず、
           減らしたぶん（0.3）を治療中の病気・既往歴へ回す＝1.0:1.6 → 0.7:1.9 */
        '<div class="a4-row">'+a4Cell('アレルギー',r.allergy,'0.7')+a4Cell('治療中の病気',disTxt,'1.9')+'</div>'+
        '<div class="a4-row">'+a4Cell('副作用・禁忌 等',r.sideEffects,'0.7')+a4Cell('既往歴',r.pastHistory,'1.9')+'</div>'+
        '<div class="a4-meds">'+
          '<div><span class="a4-bh">■薬剤情報（定期）■</span><div class="a4-free" style="padding:0">'+esc(r.medsRegular||'')+'</div></div>'+
          '<div><span class="a4-bh">■薬備考■</span><div class="a4-free" style="padding:0">'+esc(a4MedsNotes(r.medsNotes))+'</div></div>'+
          '<div><span class="a4-bh">■問題行動 等■</span><div class="a4-free" style="padding:0">'+esc(bpsdTxt)+'</div></div>'+
        '</div>'+
      '</div></div>'+
    '</div>'+
    /* 右列＝デイ利用（上）＋生活リズム（下）。2026-08-19 指示 */
    '<div class="a4-rt">'+
      '<div class="a4-day"><div class="a4-day-t">'+(dayUnk?'デイ利用（未確認）':'デイ利用')+'</div>'+
        '<div class="a4-day-g">'+dayCells+'</div></div>'+
      /* ★時刻が1件も無い時は矢印線を出さない（2026-08-19）。線は絶対配置で下端に▼を
         はみ出させる作りなので、中身が空だと枠から6px 飛び出す（事業所欄を伏せた時に実測）。
         枠そのものは残す＝A4様式は「枠を残して中身を空にする」（printHide の作法）。 */
      '<div class="a4-rhy"><div class="a4-rhy-t">生活リズム</div><div class="a4-rhy-list">'+
        (rhyRows?'<i class="a4-rhy-ln" aria-hidden="true"></i>':'')+rhyRows+'</div></div>'+
    '</div></div>'+
    /* ── 食事 ── */
    '<div class="a4-sec"><div class="a4-lbl">食事</div><div class="a4-bd"><div class="a4-row">'+
      '<div class="a4-c" style="flex:1.3"><span class="a4-bh">■主食■</span><span class="a4-v">'+esc(r.mealStaple||'　')+'</span></div>'+
      '<div class="a4-c" style="flex:1"><span class="a4-bh">■副食■</span><span class="a4-v">'+esc(r.mealSide||'　')+'</span></div>'+
      '<div class="a4-c" style="flex:1.6"><span class="a4-bh">■備考■</span><span class="a4-v">'+esc(r.mealNote||'　')+'</span></div>'+
    '</div></div></div>'+
    /* ── 支援経過（残りの紙面を全部使う）── */
    /* ★件数を必ずタイトル側に出す（枠の末尾に置くと、切れた時に注記ごと消える） */
    '<div class="a4-slog"><div class="a4-slog-t">【支援経過】'+
      (slog.length?('（全'+slog.length+'件・入りきらない分は「🖨️ 全項目を印刷」で出力できます）'):'')+
    '</div><div class="a4-slog-bx">'+slogRows+'</div></div>'+
  '</div>';
  $('a4sheet').innerHTML=h;
}
/* 長文の方でも1枚に収まるよう、固定部（支援経過を除く）の高さを見て文字を縮める。
   ★276mm≒1043px（190mm=718px 基準）。支援経過に最低 90px 残す。
   ★90px の中身は 12px 時: 見出し16.2＋枠3＋余白2＝21.2px、本文に残るのは約69px＝4行
     （10.5px の頃は5行だった）。上限を変えたらこの行数も測り直す。 */
function a4Fit(){
  var box=$('a4sheet'), sheet=box.querySelector('.a4s');
  if(!sheet)return true;
  var slog=sheet.querySelector('.a4-slog');
  box.classList.add('a4-measure');
  var fit=false;
  try{
    var budget=1043-90;
    /* ★上限は 12.0px（2026-08-17 指示「余白を縮めて文字を大きく」。従来は 10.5px 固定で頭打ち）。
       ★これ以上上げない理由: 固定部は 13.5px でも 559px（上限953px）で収まるが、
         支援経過の枠は【紙の残り全部】なので、文字を大きくするほど載る件数が減る。
         実測（記録60件）: 10.5px=47件 / 12.0px=37件 / 13.5px=28件。
         12.0px は「1割強 大きくなったと分かる」と「40件前後は載る」の折り合い。
         変える時はこの数字を測り直してから決めること。
       ★★上限を上げられない第2の理由（高さとは別の制約）:
         ・縦書き見出し .a4-lbl は幅 17px 固定。行ボックスの幅は --a4fs×0.95×1.35 なので
           12.0px で 15.4px（内寸16px に対し余裕0.6px）。12.5px で超え、縦罫線を越えて本文に重なる
         ・デイ利用 .a4-day-c の内寸は約13.5px（右列88px÷6列・2026-08-19 に 100px から細くした）。
           縦書き1文字の幅は --a4fs×0.85 なので 12.0px では 10.2px＝余裕は3.3px しかない。
           【上限を上げる時はこの3つ目も一緒に見る】こと（15.8px 相当で列からはみ出す）
         ・生活リズム .a4-rhy は 88px 固定・時刻列 .tm は 30px 固定。「20:00〜21:00」のような
           範囲表記は 12px で約39px となり時刻列を超えるので「〜」の前で折り返す
           （実データには現在1件も無い＝2026-08-17 実測。折り返せば 12px でも枠に収まることは
             2026-08-19 に実測済み＝紙は縦に伸びるが、はみ出しは起きない）
         高さ（budget）だけを測って上げると、この2つが先に壊れる。上げるなら固定幅も
         calc(var(--a4fs)*…) へ連動させること（見た目が変わるので要承認）
       ★下限 7.5px は変えない。ここを下げると読めない紙になる */
    for(var fs=12.0; fs>=7.5; fs-=0.5){
      sheet.style.setProperty('--a4fs',fs+'px');
      sheet.style.height='auto';
      if(slog)slog.style.display='none';
      var hFixed=sheet.getBoundingClientRect().height;
      if(slog)slog.style.display='';
      if(hFixed<=budget){fit=true;break;}
    }
  }finally{
    /* ★高さの一時指定は例外時も必ず戻す。残ると 276mm 固定が効かず用紙をまたぐ */
    sheet.style.height='';
    box.classList.remove('a4-measure');
  }
  return fit;
}
/* A4様式モードの解除。★冪等にして複数の経路から呼ぶ。
   afterprint が来ない環境（一部のiPad等）で body.a4-on が残ると、
   次に押した通常の🖨️印刷が【前に開いていた別の方のA4様式】になる（＝別人の帳票事故）。
   内容も消す＝前の方の氏名・処方をDOMに残さない。 */
function a4Off(){
  document.body.classList.remove('a4-on');
  var b=$('a4sheet'); if(b)b.innerHTML='';
}
function a4Print(){
  if(!curResident)return;
  /* デイ利用は別のGAS（統合GAS＝週間計画・ワースケ・シフト共通）から取るので、
     取得を待ってから組み立てる。★取れなくても紙は必ず出す（デイ利用欄が空欄になるだけ）。
     空欄になったことは画面に出して知らせる（古い値で埋めない）。
     ★2回目以降は取得済みを使い回すので待ち時間は出ない（A4_DAY_TTL）。 */
  /* ★取得を待つあいだの連打を無視する。待たせている間にもう一度押されると、
     取得は1本にまとまる（a4DayPromise）が then が2回走り、印刷ダイアログが2枚開く */
  if(a4Printing)return;
  a4Printing=true;
  /* ★比較は利用者No。curResident は開き直すたびに別のオブジェクトになるので、
     同一性で見ると「同じ方を開き直しただけ」でも中止になる */
  var whoId=a4CurId_();
  /* ★取得中は必ず知らせる。TTL切れの再取得でも無言で待たせない（判定は duFresh に一本化） */
  if(!duFresh())toast('デイ利用（週間計画）を取得しています…');
  /* ★帳票右上の施設名・電話（a4Facility）は施設情報から引く。読めていなければ最大3秒待ち、読めなければ刷らない（2026-10-14） */
  Promise.all([suFacReady_(), a4EnsureDayMap()]).then(function(rs){
    var facOk=rs[0], warn=rs[1];
    a4Printing=false;
    if(!facOk){ toast(SU_FAC_NG_MSG); return; }
    /* 待っているあいだに別の方の画面へ移っていたら刷らない（別人の帳票を出さない）。
       ★黙って終わらせない。押したのに何も起きないと、操作者は壊れたと判断する */
    if(whoId!==a4CurId_()){
      toast('別の方の画面へ移ったため、1枚にまとめた印刷を中止しました。もう一度押してください');
      return;
    }
    if(warn)toast(warn);
    a4PrintNow();
  });
}
function a4CurId_(){ return (curResident&&curResident.id!=null)?String(curResident.id):null; }
var a4Printing=false;
function a4PrintNow(){
  if(!curResident)return;
  a4Off();   // 前回分が残っていても必ず作り直す
  try{
    renderA4(curResident);
    if(!a4Fit())toast('記載量が多く、1枚には一部が入りません。全件は「🖨️ 全項目を印刷」をお使いください');
  }catch(e){ a4Off(); toast('⚠️ 1枚にまとめた印刷を組み立てられませんでした'); return; }
  document.body.classList.add('a4-on');
  var undo=function(){a4Off();window.removeEventListener('afterprint',undo)};
  window.addEventListener('afterprint',undo);
  try{ window.print(); }catch(e){ a4Off(); }
}
/* 保険その2: afterprint が発火しない環境向け（印刷メディアの離脱を合図に戻す） */
try{
  var _a4mq=matchMedia('print');
  var _a4mqFn=function(e){ if(!e.matches)a4Off(); };
  if(_a4mq.addEventListener)_a4mq.addEventListener('change',_a4mqFn);
  else if(_a4mq.addListener)_a4mq.addListener(_a4mqFn);
}catch(e){}

