/* ═══ 印刷の前に薬効辞書（med_dict）を待つ（2026-09-24 本人決定 Q2・入居者マスタ mdPrintGate_ と同じ作り）═══
   ★時間切れで黙って1列へ落として刷らない。待っている間は「読み込み中…」とキャンセルを必ず見せる。
   ★取得が確定的に失敗したら（通常のやり直し apiGetRetry の後）自動では刷らない。
     「再試行」「効能欄なしで印刷」（人が明示的に選ぶ）「やめる」を出す。
   ★待っているあいだに別の方へ移っていたら刷らない（printWithDayUse と同じ守り）。 */
var fsMdPrintSeq=0;
function fsMdWaitUi_(msg, acts){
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
  var f=box.querySelector('button'); if(f){ try{ f.focus(); }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.dlgFocus.1', e); } }
}
/* 待っている印刷を取り消す（キャンセル・やめる の共通） */
function fsMdPrintCancel_(){ fsMdPrintSeq++; fsMdWaitUi_(null); }
function fsMdPrintGate_(go){
  var r=curRec;
  var need=!!(r&&String(r.medsRegular||'').trim()&&fsMedsFxOk_()&&!fsMdMap&&!isField());
  if(!need){ go(); return; }
  var seq=++fsMdPrintSeq, who=duCurId_(), oseq=openSeq;
  function stillOk(){ return who!==null&&who===duCurId_()&&oseq===openSeq; }
  function goIfOk(){
    if(!stillOk()){ toast('別の方の画面へ移ったため、印刷を中止しました。もう一度押してください'); return; }
    go();
  }
  function wait(){
    fsMdWaitUi_('薬効辞書を読み込み中…\n効能欄を付けて印刷するため、届くまでお待ちください。',
      [['キャンセル','btn-gray',fsMdPrintCancel_]]);
    /* 控えが無い（前回の取得が失敗・取得中）時だけここへ来る＝取り直しが自然な場面。
       画面の欄は fsMdEnsure_ が（いま開いている方の欄だけ）差し替える */
    fsMdEnsure_(false,true).then(function(){
      if(seq!==fsMdPrintSeq) return;            /* キャンセル済み＝画面だけ直して刷らない */
      fsMdWaitUi_(null);
      goIfOk();
    },function(){
      if(seq!==fsMdPrintSeq) return;
      if(!stillOk()){ fsMdPrintCancel_(); toast('別の方の画面へ移ったため、印刷を中止しました。もう一度押してください'); return; }
      fsMdWaitUi_('薬効辞書を読み込めませんでした'+(fsMdErr?('（'+fsMdErr+'）'):'')+'。\n'+
        '効能欄を付けて印刷するには「再試行」を押してください。',
        [['再試行','btn-sec',wait],
         ['効能欄なしで印刷','btn-gray',function(){ fsMdPrintSeq++; fsMdWaitUi_(null); goIfOk(); }],
         ['やめる','btn-gray',fsMdPrintCancel_]]);
    });
  }
  wait();
}
/* ⌘/Ctrl+P（OSの印刷）は上の待ちを通らない（2026-09-24 レビュー指摘）。紙は変えない
   （画面どおり＝効能欄なしの1列で刷られる）が、刷った後に画面へ理由を必ず出す。
   ★見るのは【紙に出るパネル】の薬剤情報の欄だけ（全体を印刷中は「全体」、それ以外は開いているタブ）。
   ★ボタン経路（fsPrintViaBtn_）は、辞書を待った後か「効能欄なしで印刷」を人が選んだ後なので出さない。 */
var fsPrintViaBtn_=false, fsPrintWarnPending_=false;
function fsPrintByBtn_(fn){ fsPrintViaBtn_=true; try{ fn(); } finally { fsPrintViaBtn_=false; } }
window.addEventListener('beforeprint',function(){
  if(fsPrintViaBtn_) return;
  var sc=$('sc-view');
  if(!sc||!sc.classList.contains('on')||isField()) return;
  if(!curRec||!String(curRec.medsRegular||'').trim()) return;
  var sel=document.body.classList.contains('fs-all-on')?'#panel-all':'#viewBox .fpanel.on';
  if(document.querySelector(sel+' .meds-reg .meds-note')) fsPrintWarnPending_=true;
});
function fsPrintWarnFlush_(){
  if(!fsPrintWarnPending_) return;
  fsPrintWarnPending_=false;
  toast('薬効辞書の読み込み前に印刷されたため、効能欄なしで印刷されました。画面の印刷ボタンをお使いください');
}
window.addEventListener('afterprint',fsPrintWarnFlush_);
/* afterprint が来ない環境向け（印刷メディアを抜けたのを合図にする） */
try{
  var _fsmdmq=matchMedia('print');
  var _fsmdmqFn=function(e){ if(!e.matches) fsPrintWarnFlush_(); };
  if(_fsmdmq.addEventListener)_fsmdmq.addEventListener('change',_fsmdmqFn);
  else if(_fsmdmq.addListener)_fsmdmq.addListener(_fsmdmqFn);
}catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsPrintWarnMq.1', e); }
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
/* いまこの瞬間に開いている方の利用者No（印刷の待ち時間中に別の方へ移ったかの判定に使う）。
   入居者マスタの a4CurId_ と同じ役目。curRec は開き直すたびに別のオブジェクトになるので
   同一性ではなく利用者Noで比べる。 */
function duCurId_(){ return (curRec&&curRec.id!=null)?String(curRec.id):null; }
function renderFaceSheet(r){
  // 二重防御: 現場端末では SAFE_FIELDS 以外を描画対象から落とす。
  // サーバ(getSection facesheet_safe)が唯一の関門だが、GASが旧バージョンのまま等で
  // 想定外の項目が返っても現場画面には出さない。3箇所契約を「動作」で担保する。
  if(isField()){
    var s={id:r.id};
    SAFE_FIELDS.forEach(function(k){if(r[k]!==undefined)s[k]=r[k]});
    r=s;
  }
  $('vName').textContent=(r.name||'')+(r.room?('（'+r.room+'）'):'');
  renderHlBand(r);
  if(isField()){renderFieldView(r);return}
  renderOfficeView(r);
}

/* 現場の「アレルギー」欄（2026-10-22 代表者の決定）。選んだアレルゲン・禁食の名前を自由文より前に出す。
   ★選んでいない方は今までと1文字も同じ（full('アレルギー',r.allergy)）。現場端末は印刷ボタンが出ない（applyRoleBadge） */
function fieldAllergy_(r){
  var tl=algTagLines_(r);
  if(!tl.length) return full('アレルギー',r.allergy);
  return full('アレルギー',tl.concat(r.allergy?[String(r.allergy)]:[]).join('\n'));
}
/* 現場タブレット：安全情報のみ（サーバから安全項目しか来ない） */
function renderFieldView(r){
  $('ftabs').innerHTML='';
  var bf=bfView(r);
  /* 様式の表（2026-08-12 追加）。現場に届く8項目（adlGrid・moveAid・excreteWay・bathPlace・
     medLevel・medExists・bpsd・night）ぶんだけを出す。
     ★病名・サービス・備考・同意は SAFE_FIELDS に無い＝値が来ないので【行ごと出さない】。
       空のチェック欄は「付いていない」と読めてしまい、誤った申し送りの根拠になる。
     ★下の自由文セル（移動・服薬 管理方法・服薬介助・気になる行動）は【残す】。
       様式へ写し終えるまでは自由文にしか無い情報（ふらつき・拒否の場面など）があり、
       夜勤帯の判断材料を現場端末から失わせないため（原則1・原則4）。 */
  var body=
    sec('ケア要点',
      '<div class="cell" style="border-right:none">'+
        bfTable('ADL','補足',bfAdlRows(r,bf)+bfMedRow(bf,false)+bfBpsdRows(bf,true))+'</div>'+
      '<div class="row-cells">'+cell('呼ばれたい呼称',r.preferredName)+cell('移動',r.mobility)+cell('食形態',r.mealForm)+cell('とろみ',r.thickener)+'</div>'+
      '<div class="row-cells">'+cell('嚥下',r.swallow)+cell('義歯',r.denture)+cell('剤形配慮',r.formAdjust)+'</div>'+
      '<div class="row-cells">'+cell('服薬 管理方法',r.medMgmt)+cell('服薬介助',r.medAssist)+cell('服薬拒否',r.medRefusal)+'</div>'+
      fieldAllergy_(r)+
      full('感染症',r.infections)+
      full('医療処置',r.medicalCare)+
      full('対応のコツ・なだめ方',r.careHints)+
      '<div class="cell" style="border-right:none;border-bottom:none"><span class="lab">気になる行動（BPSD）</span><div class="fulltext">'+esc(r.problemBehavior||'　')+'</div></div>'
    );
  $('viewBox').innerHTML='<div class="fpanel on" data-panel="safe">'+sheet(body)+'</div>';
}

/* 事務所PC：全項目をタブで切替（印刷時は全タブ展開） */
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

function renderOfficeView(r){
  var bf=bfView(r);   // 入居者基本情報（外部様式）の表示用データ（2026-08-12 追加）
  var rhythm=(function(src){   /* 食事の時刻は施設共通の既定を重ねる（保存済みが優先） */
    src=(src&&typeof src==='object')?src:{};
    var o={}, md=mealTimeDefaults_();
    fsMealSig_=JSON.stringify(md);   /* 描いた時の既定の印（施設情報が後から届いた時に描き直すかを決める・fsMealOnFacility_） */
    Object.keys(md).forEach(function(k){ o[k]=md[k]; });
    Object.keys(src).forEach(function(k){ var v=String(src[k]==null?'':src[k]).trim(); if(v) o[k]=v; });
    return o;
  })(r.rhythm);
  var RH=[['wake','起床'],['breakfast','朝食'],['lunch','昼食'],['snack','おやつ'],['dinner','夕食'],['sleep','就寝']];
  var rh=RH.map(function(p){return rhythm[p[0]]?('<span>'+esc(p[1])+' <b>'+esc(rhythm[p[0]])+'</b></span>'):''}).filter(Boolean).join('');
  /* デイ利用日は【週間計画】から出す（2026-08-19 指示・入居者マスタのA4様式・詳細画面と同じ正本に揃えた）。
     マスタの r.dayUse は移行時の手書き値で実測で食い違うため使わない */
  var du=dayUseHtml(r);
  var consents=r.consents||{};
  var cs=CONSENT_KEYS.map(function(p){return consents[p[0]]?('<span>'+esc(p[1])+' <b>'+esc(consents[p[0]])+'</b></span>'):''}).filter(Boolean).join('');
  var fam=Array.isArray(r.family)?r.family:[];
  var famName=fam.map(function(f,i){return famNo(i,fam.length)+famWho(f)+(f.role?' '+f.role:'')}).join('\n');
  /* 住所（2026-08-15 指示で追加・入居者マスタと同じ表示）。事務所ビュー専用＝現場端末には
     family そのものが届かない（SAFE_FIELDS に無い）ので、ここは office のみで評価される。 */
  /* ★番号は famNo で振る（2名以上の時だけ・家族欄と同じ番号）。列ごとに数え直さない */
  var famAddr=fam.map(function(f,i){return f.address?(famNo(i,fam.length)+f.address):''}).filter(Boolean).join('\n');
  var famTel=fam.map(function(f,i){return f.phone?(famNo(i,fam.length)+f.phone):''}).filter(Boolean).join('\n');
  /* ★緊急連絡先は電話番号も出す（入居者マスタは氏名と続柄だけだが、現場での連絡に要るため
     本アプリでは従来どおり残す。情報を減らす方向へは揃えない） */
  /* ★番号は家族の並び順で振る（緊急だけ数え直すと、家族欄の番号と食い違う） */
  var emg=fam.map(function(f,i){ return f&&f.emergency
    ? (famNo(i,fam.length)+famWho(f)+(f.phone?(' '+String(f.phone).trim()):'')) : ''; })
    .filter(Boolean).join('\n');

  /* ══ セクションを1本ずつ組み立てる（2026-08-15 指示）══
     ★同じHTMLを2箇所に書かない。カテゴリタブと「全体」タブは、この S を並べ替えて使う。
       片方だけ直して食い違う事故を構造で防ぐ（タブを足しても保守は1箇所のまま）。
     ★セクション名・項目の所属・並びは入居者マスタ（renderView）に合わせてある。
       あちらの配置を変えたらこちらも変えること。 */
  var S={};
  // サマリ（本アプリ固有。マスタには無い「要点の再掲」）
  /* ★サマリは他の欄の値の再掲。nopOf で「どの欄から来たか」を書いておき、その欄を
     『印刷しない』にした時はここも紙から外す（伏せ漏れの防止・2026-08-17）。
     ★空欄にせず、セルごと外す。アレルギー欄が空欄で紙に出ると、ご家族は「アレルギーなし」と
       読む＝伏せたことが誤った安心に変わる。 */
  /* ★氏名だけは伏せない。どなたの帳票かが分からなくなると、紙そのものが取り違えの元になる
     （伏せたい情報は中身であって、誰の紙かではない）。他は全て由来の欄に紐づける */
  S.summary=sec('サマリ',
    '<div class="row-cells">'+cell('氏名',r.name,true)+nopOf(cell('呼称',r.preferredName),'mind')+nopOf(cell('介護度',r.careLevel),'basic')+nopOf(cell('居室',r.room),'basic')+'</div>'+
    '<div class="row-cells">'+nopOf(cell('年齢',calcAge(r.birthDate)?calcAge(r.birthDate)+'歳':''),'basic')+nopOf(cell('性別',r.gender),'basic')+nopOf(cell('移動',r.mobility),'adl')+nopOf(cell('食形態',[r.mealForm,r.thickener?('とろみ'+r.thickener):''].filter(Boolean).join('/')),'meal')+'</div>'+
    nopOf(full('アレルギー / 感染症',[r.allergy,r.infections].filter(Boolean).join(' ／ ')),'medical')+
    nopOf(full('医療処置',r.medicalCare),'medical')+
    '<div class="cell" data-nop-of="mind" style="border-right:none;border-bottom:none"><span class="lab">対応のコツ</span><div class="fulltext">'+esc(r.careHints||'　')+'</div></div>'
  );
  var chist=careHistHtml(r);
  var wt=weightCells(r);   // 体重・BMI は体重管理アプリの最新値を優先（無ければマスタの静的値）
  /* 基本情報。★在籍状態・入居期間・居室・生活自立度・認知症自立度は 2026-08-15 に
     入居者マスタと同じ所属へ揃えて追加した（生活自立度は ADL タブから移動）。 */
  S.basic=sec('基本情報',
    '<div class="row-cells">'+cell('氏名',r.name,true)+cell('性別',r.gender)+birthCell('生年月日',r.birthDate)+cell('年齢',calcAge(r.birthDate)?calcAge(r.birthDate)+'歳':'')+'</div>'+
    '<div class="row-cells">'+cell('居室',r.room)+cell('介護度',r.careLevel)+cell('認定期間',(r.careCertStart||'')+(r.careCertEnd?(' 〜 '+r.careCertEnd):''))+cell('負担割合',copayLabel(r.copayRate))+cell('生保',r.welfare?'有':'')+'</div>'+
    '<div class="row-cells">'+cell('入居日',r.admissionDate)+
      /* ★2026-08-17: 在籍状態と入居期間は紙に出さない（入居者マスタ・A4様式と同じ扱い）。
         退去済みの方は入居日＋入居期間から退去日を復元でき、「退去」の赤字も紙に載っていた */
      '<div class="cell noprint-cell"><span class="lab">在籍状態</span><span class="val"'+(r.active===false?' style="color:var(--ng);font-weight:700"':'')+'>'+(r.active===false?'退去':'在籍')+'</span></div>'+
      cell('入居期間',fsStayDays(r.admissionDate,r.dischargeDate)?fsStayDays(r.admissionDate,r.dischargeDate)+'日':'',false,'','noprint-cell')+
      cell('退去日',r.dischargeDate,false,'','noprint-cell')+cell('ご逝去日',r.deathDate,false,'','noprint-cell')+'</div>'+
    '<div class="row-cells">'+cell('身長',r.height?r.height+' cm':'')+wt.weightCell+wt.bmiCell+
      cell('生活自立度',r.adl)+cell('認知症自立度',r.dementia)+'</div>'
  );
  S.insurance=sec('保険・制度／連絡先',
    '<div class="row-cells">'+cell('電話（本人/居室）',r.phone)+cell('被保険者番号',r.insuredNo)+cell('保険者',r.insurer)+cell('認定日',fmtJDate(r.certDate))+'</div>'+
    /* ★呼ばれたい呼称はここから外した（2026-08-15・マスタと同じく認知・意思疎通のみに置く） */
    '<div class="row-cells">'+cell('医療保険',r.medicalInsurance)+cell('障害者手帳',r.disabilityCert)+cell('成年後見',r.guardianship)+'</div>'
  );
  S.careHist=sec('介護度の変更履歴',chist);
  S.basicItems=sec('基本事項',
    '<div class="row-cells">'+cell('退去先',r.dischargeTo,false,'','noprint-cell')+'<div class="cell" style="flex:3;border-right:none"><span class="lab">同意・確認書</span><div class="rhythm">'+(cs||'　')+'</div></div></div>'+
    full('入居前状況',r.preAdmission)+
    '<div class="cell noprint-cell" style="border-right:none;border-bottom:none"><span class="lab">退去後状況（行き先等）</span><div class="fulltext">'+esc(r.postDischarge||'　')+'</div></div>');
  /* 医療情報。★2026-08-15: 入居者マスタと同じ並び・同じ所属に揃えた
     （血液型はアレルギー・感染症の行へ／かかりつけ薬局のFAX番号を追加／既往歴（自由記載）と
       副作用・禁忌を同じ行に）。 */
  S.disease=bfOfficeOnly(sec('既往歴・サービス',bfDiseaseServiceBody(bf)));
  S.legacy=fsAudMark_(bfLegacySec(r),'legacy');
  /* 医療機関が2件ぶん1つの欄に入っている方は、表示だけ行に分ける（2026-08-19 指示） */
  var mfH=mpSplit(r.hospital,r.doctor,r.hospitalTel,r.hospitalFax);
  var mfP=mpSplit(r.pharmacy,'',r.pharmacyTel,r.pharmacyFax);
  S.medical=
    sec('医療情報',
      /* 2件ぶんが1つの欄に入っている方は表示だけ行に分ける（入居者マスタと同じ扱い・2026-08-19） */
      '<div class="row-cells">'+cell('かかりつけ病院',mpVal(r.hospital,mfH&&mfH.org))+cell('主治医',mpVal(r.doctor,mfH&&mfH.person))+cell('電話番号',mpVal(r.hospitalTel,mfH&&mfH.tel))+cell('FAX番号',mpVal(r.hospitalFax,mfH&&mfH.fax))+'</div>'+
      '<div class="row-cells">'+cell('救急搬送先（希望）',r.emergencyHospital)+cell('急変時TEL',r.emergencyHospitalTel)+cell('診療曜日',r.visitDay)+'</div>'+
      '<div class="row-cells">'+cell('かかりつけ薬局',mpVal(r.pharmacy,mfP&&mfP.org))+cell('電話番号',mpVal(r.pharmacyTel,mfP&&mfP.tel))+cell('FAX番号',mpVal(r.pharmacyFax,mfP&&mfP.fax))+'</div>'+
      /* 上の「既往歴」表（diseases）と区別するため（自由記載）を付ける（2026-08-15 指示・マスタと同表記）。
         ★full() は必ず border-right:none を付けるので、横に並べる時は【最後以外】に使わない
           （使うと仕切りの縦罫線が消える）。最後だけ full()、手前は fcell() を使う。 */
      '<div class="row-cells">'+fcell('副作用・禁忌 等',r.sideEffects)+full('既往歴（自由記載）',r.pastHistory)+'</div>'+
      '<div class="row-cells">'+fcell('アレルギー',r.allergy)+fcell('感染症',r.infections)+cell('血液型',r.bloodType)+full('医療処置',r.medicalCare)+'</div>'+
      '<div class="row-cells">'+fcell('予防接種歴',r.vaccinations)+
        '<div class="cell" style="border-right:none"><span class="lab">告知の状況／病識</span><div class="fulltext">'+esc(r.disclosure||'　')+'</div></div></div>'
    );
  S.meds=
    /* 「管理方法」「服薬介助」の自由文は様式の4段階＋薬の有無・内容へ差し替えた（2026-08-12）。
       ★剤形配慮・服薬拒否は様式に無い項目なので従来どおり残す（様式に無い＝消してよい、ではない） */
    /* 2026-08-12 指示: 「服薬」→「薬剤情報」に改名し、■薬剤情報（定期）■＋効果・効能を先頭へ。
       頓服・外用等はその右に並べる（入居者マスタと同じ並び） */
    sec('薬剤情報',
      '<div class="row-cells">'+
        /* 左右の比は 65:35（入居者マスタと同値。2026-08-15 に 3:1 から揃えた） */
        /* meds-reg / data-meds-id は med_dict の到着後に中身だけ差し替える目印（fsMdPatch_） */
        '<div class="cell meds-reg" style="flex:65" data-meds-id="'+esc(String(r.id==null?'':r.id))+'">'+fullMedsBody('薬剤情報（定期）',r.medsRegular)+'</div>'+
        '<div class="cell" style="flex:35;border-right:none"><span class="lab">頓服・外用等</span><div class="fulltext">'+esc(r.medsPrn||'　')+'</div></div>'+
      '</div>'+
      /* ★服薬管理の4段階はADLの大表へ移した（2026-08-15・マスタと同じ所属）。ここには置かない */
      '<div class="row-cells">'+cell('剤形配慮',r.formAdjust)+cell('服薬拒否',r.medRefusal)+'</div>'+
      /* 薬備考の【表示だけ】を外した（2026-08-11 管理者の指示・入居者マスタ側と揃える）。
         ★medsNotes のデータは消していない。フェイスシートは読み取り専用なので保存経路も無い。 */
      '<div class="row-cells">'+full('注意を要する薬剤',r.highRiskMeds)+'</div>'
    );
  S.pastMeds=sec('過去の臨時薬',logList(r.medsPastLog,false));
  /* ADL・状態。★2026-08-15: 入居者マスタと同じく【1つの大表】へ集約した
     （服薬管理・コミュニケーション・認知症状等・短期記憶等・行動心理症状・夜間の状態・備考・同意）。
     生活自立度は基本情報へ移動。障害高齢者自立度は表の「認知症状等」行に出る。 */
  S.adl=sec('ADL・状態',
    '<div class="cell" style="border-right:none">'+
      bfTable('ADL','要支援者は必要事項のみ記入',
        bfAdlRows(r,bf)+fsAudMark_(bfMedRow(bf,true),'adlMed')+bfMindRows(r,bf,true)+fsAudNightNoteMark_(fsAudNightMark_(bfBpsdRows(bf,true)))+bfOfficeOnly(bfNoteRow(bf,true)))+
      bfOfficeOnly(bfConsentLine(bf))+'</div>'+
    '<div class="row-cells">'+cell('移乗',r.transfer)+cell('更衣・整容',r.dress)+cell('嚥下',r.swallow)+cell('水分',r.water)+'</div>'+
    '<div class="row-cells">'+cell('視力',r.vision)+cell('聴力',r.hearing)+
      '<div class="cell" data-fs-aud-part="bedsore" style="flex:2;border-right:none"><span class="lab">褥瘡</span><div class="fulltext">'+esc(r.pressureUlcer||'　')+'</div></div></div>'
  );
  S.meal=sec('食事',
    '<div class="row-cells">'+cell('主食',r.mealStaple)+cell('副食',r.mealSide)+cell('食形態',r.mealForm)+cell('とろみ',r.thickener)+cell('義歯',r.denture)+'</div>'+
    '<div class="row-cells"><div class="cell" style="flex:1;border-right:none"><span class="lab">備考</span><div class="fulltext">'+esc(r.mealNote||'　')+'</div></div></div>'
  );
  /* 認知・意思疎通。★2026-08-15: 表の行（コミュニケーション・認知症状等・短期記憶等・
     行動心理症状・夜間・備考・同意）はADLの大表へ移した（マスタと同じ所属）。ここは4項目と自由文だけ。 */
  S.mind=sec('認知・意思疎通',
    '<div class="row-cells">'+fsAudMark_(cell('認知症の種類',r.dementiaType),'dementia')+fsAudMark_(cell('HDS-R/MMSE',r.cogScore),'dementia')+
      cell('呼ばれたい呼称',r.preferredName)+cell('意思疎通手段',r.commMethod)+'</div>'+
    full('対応のコツ・なだめ方',r.careHints)+
    '<div class="cell" data-fs-aud-part="psych" style="border-right:none;border-bottom:none"><span class="lab">精神疾患の既往／通院</span><div class="fulltext">'+esc(r.psychHistory||'　')+'</div></div>'
  );
  var genoImg=getGenogram(r.id,r.name);
  var genoInner=genoImg?('<img class="geno-img" src="'+esc(genoImg)+'" alt="家族構成図">'):'<span class="geno-hint" style="text-align:center;color:var(--g6);font-size: 0.8125rem;padding:10px"><span class="geno-hint-ic" style="font-size: 2.5rem">🧬</span>ジェノグラムアプリで作成</span>';
  /* 家族情報。★住所を追加し、4項目1行の並びをマスタに揃えた（2026-08-15）。
     ★家族構成図は家族情報の一部。PC・MacBook（幅900px以上）と紙では、家族情報の4項目の行の下を
       左に事業所・右に家族構成図の横並びにし、家族情報と事業所をそれぞれ太線で囲む（本人指示 2026-11-03）。
       iPhone・iPad 縦（899px以下）は縦に積む（家族情報 → 家族構成図 → 事業所）。並べ替えは CSS だけで行う。
     ★このセクションは「家族・事業所」タブと「全体」タブの2箇所に描かれる。したがって
       家族構成図の枠に id を付けてはいけない（id が重複し、片方のクリックが効かなくなる）。
       クリックの配線はクラス .geno-box で【全部】に対して行う。 */
  S.family=sec('家族情報',
    '<div class="row-cells">'+
      '<div class="cell" style="flex:1.2"><span class="lab">ご家族氏名</span><div class="fulltext">'+esc(famName||'　')+'</div></div>'+
      '<div class="cell" style="flex:1.5"><span class="lab">住所</span><div class="fulltext">'+esc(famAddr||'　')+'</div></div>'+
      '<div class="cell"><span class="lab">電話番号</span><div class="fulltext">'+esc(famTel||'　')+'</div></div>'+
      '<div class="cell" style="border-right:none"><span class="lab">緊急連絡先</span><div class="fulltext">'+esc(emg||'　')+'</div></div>'+
    '</div>'
  );
  /* ★data-nop-of="geno" が要る。この帳票では家族構成図が見出し（.sec-lbl）を持たない1セルで、
     見出し文字列からは特定できない。付けないと「家族構成図」を印刷しないにしても
     【マスタの紙からは消え、こちらの紙には出る】。家族構成図は疎遠・離別などの関係性が読み取れるので、
     伏せ漏れの実害が大きい（2026-08-17）。
     ★家族構成図は家族情報の一部なので、包み（.fb-geno）に data-nop-of="family" を付け、
       「家族情報」を印刷しないにした時も一緒に紙から外す（2026-11-03）。 */
  var genoCell='<div class="cell" data-nop-of="geno" style="border-right:none;border-bottom:none"><span class="lab">家族構成図</span><button type="button" class="geno-box" aria-label="家族構成図を作成・編集する" data-geno="'+esc(r.id)+'">'+genoInner+'</button></div>';
  S.biz=sec('事業所',
    '<div class="row-cells">'+cell('居宅介護支援事業所',r.careOffice)+cell('介護支援専門員',r.careManager)+cell('電話番号',r.careOfficeTel)+cell('FAX番号',r.careOfficeFax)+'</div>'+
    '<div class="row-cells">'+cell('福祉用具',r.welfareEquip)+cell('担当者',r.welfareEquipStaff)+cell('電話番号',r.welfareEquipTel)+cell('サ責',r.serviceManager)+'</div>'+
    '<div class="row-cells">'+cell('前の居宅',r.prevCareOffice)+cell('前の担当',r.prevCareManager)+
      '<div class="cell" style="flex:2;border-right:none"><span class="lab">デイ利用日</span><div class="rhythm du-cell" data-du-id="'+esc(r.id)+'" aria-live="polite">'+(du||'　')+'</div></div></div>'+
    '<div class="row-cells"><div class="cell" style="flex:1;border-right:none"><span class="lab">生活リズム</span><div class="rhythm">'+(rh||'　')+'</div></div></div>'
  );
  S.famBiz='<div class="fam-biz">'+S.family+'<div class="fb-row">'+S.biz+'<div class="fb-geno" data-nop-of="family">'+genoCell+'</div></div></div>';
  S.person=sec('嗜好・本人らしさ',
    '<div class="row-cells">'+cell('性格・気質',r.personality)+cell('趣味・特技',r.hobby)+cell('喫煙',r.smoking)+cell('飲酒',r.drinking)+'</div>'+
    full('好きな／嫌いな食べ物',r.foodPref)+
    '<div class="cell" style="border-right:none;border-bottom:none"><span class="lab">こだわり・大切な習慣</span><div class="fulltext">'+esc(r.lifePrefs||'　')+'</div></div>'
  );
  S.history=sec('生活歴',
    full('生育歴・職歴・暮らしぶり',r.lifeHistory)+
    '<div class="cell" style="border-right:none;border-bottom:none"><span class="lab">価値観・大切にしてきたこと・誇り</span><div class="fulltext">'+esc(r.values||'　')+'</div></div>'
  );
  S.wishes=sec('意向・人生会議（ACP）',
    '<div class="row-cells">'+fsAudMark_(cell('DNAR',r.dnar),'dnar')+'<div class="cell" style="flex:3;border-right:none"><span class="lab">主訴</span><div class="fulltext">'+esc(r.complaint||'　')+'</div></div></div>'+
    '<div class="row-cells">'+fcell('本人の意向',r.wishSelf)+full('家族の意向',r.wishFamily)+'</div>'+
    full('生活目標・ニーズ',r.goal)+
    full('看取り・終末期の意向（ACP）',r.acp)+
    '<div class="cell" style="border-right:none;border-bottom:none"><span class="lab">本人の強み（ストレングス）</span><div class="fulltext">'+esc(r.strengths||'　')+'</div></div>'
  );
  S.support=sec('支援経過',logList(r.supportLog,false));
  S.medSupport=sec('医療支援経過',logList(r.medicalSupportLog,true));

  /* ══ タブの組み立て（上の S を並べるだけ）══
     ★「全体」タブは入居者マスタ（renderView）と同じ順序。カテゴリタブと同じ S を使うので、
       項目を直せば両方に同時に反映される（二重管理にならない）。 */
  var P={
    summary: sheet(S.summary),
    basic:   sheet(S.basic+S.insurance+S.careHist+S.basicItems),
    medical: sheet(S.legacy+S.disease+S.medical+S.meds+S.pastMeds),
    adl:     sheet(S.adl+S.meal),
    mind:    sheet(S.mind),
    family:  sheet(S.famBiz),
    person:  sheet(S.person+S.history),
    wishes:  sheet(S.wishes),
    log:     sheet(S.support+S.medSupport),
    all:     sheet(S.basic+S.insurance+S.careHist+S.basicItems+S.famBiz+
                   S.disease+S.meal+S.mind+S.medical+S.meds+S.pastMeds+S.adl+
                   S.person+S.history+S.wishes+S.support+S.medSupport+S.legacy)
  };

  var TABS=[['summary','サマリ'],['basic','基本・制度'],['medical','医療・服薬'],['adl','ADL・食事'],
    ['mind','認知・コミュ'],['family','家族・事業所'],['person','嗜好・生活歴'],['wishes','意向・人生会議（ACP）'],['log','経過'],
    ['all','全体']];
  // 保存済みタブ（既知のタブidのみ採用。未保存・不正値・localStorage不可はサマリ）
  var actTab=(function(){try{var v=localStorage.getItem(TAB_KEY);return TABS.map(function(t){return t[0]}).indexOf(v)>=0?v:'summary'}catch(e){return'summary'}})();
  $('ftabs').setAttribute('role','tablist');
  $('ftabs').innerHTML=TABS.map(function(t){return'<button class="ftab'+(t[0]===actTab?' on':'')+'" role="tab" aria-selected="'+(t[0]===actTab?'true':'false')+'" aria-controls="panel-'+t[0]+'" data-tab="'+t[0]+'">'+esc(t[1])+'</button>'}).join('');
  $('viewBox').innerHTML=TABS.map(function(t){return'<div class="fpanel'+(t[0]===actTab?' on':'')+'" role="tabpanel" id="panel-'+t[0]+'" aria-label="'+esc(t[1])+'" data-panel="'+t[0]+'">'+(P[t[0]]||'')+'</div>'}).join('');
  /* 入居者マスタで「印刷しない」に指定された欄を紙から外す（画面には帯を付けて残す）。
     ★全パネルに一括で掛ける。同じ欄がカテゴリタブと「全体」タブの2箇所に出るため、
       片方だけに掛けると、そのタブから印刷したときだけ載る。
     ★安全情報の帯（#hlBand）は #viewBox の【外】にあるので別途掛ける。掛けないと
       医療情報を伏せてもアレルギー・感染症・医療処置が紙の先頭に残る（印刷CSSにも
       #hlBand の非表示指定は無く、.hlchip は色付きで刷る指定まで入っている）。 */
  applyPrintHide($('viewBox'),r);
  applyPrintHide($('hlBand'),r);
  /* デイ利用日（週間計画）は別のGASから取るので、届いたらその欄だけ差し替える。
     ★差し替える前に「いま開いている方」と一致するか確かめる（別人の値を出さない）。
     ★現場端末では a4EnsureDayMap が取りに行かない＝この欄は「未確認」のまま
       （そもそも現場向けの表示には事業所欄が無いので画面には出ない）。 */
  try{
    a4EnsureDayMap().then(function(){ patchDayUse(r); }).catch(function(e){ fsNoteAs_('デイ利用日', '欄の差し替え', e); });
  }catch(e){ fsNoteAs_('デイ利用日', '取得の呼び出し', e); }

  Array.prototype.forEach.call($('ftabs').querySelectorAll('.ftab'),function(b){
    b.addEventListener('click',function(){
      var k=this.getAttribute('data-tab');
      try{localStorage.setItem(TAB_KEY,k)}catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.saveTab.1', e); }   // 次に開いたとき同じカテゴリで開く
      Array.prototype.forEach.call($('ftabs').querySelectorAll('.ftab'),function(x){x.classList.toggle('on',x===b);x.setAttribute('aria-selected',x===b?'true':'false')});
      Array.prototype.forEach.call($('viewBox').querySelectorAll('.fpanel'),function(p){p.classList.toggle('on',p.getAttribute('data-panel')===k)});
      window.scrollTo(0,0);
    });
  });
  /* ★家族構成図の枠は「家族・事業所」タブと「全体」タブの2箇所に出る。
     querySelectorAll で【全部】に配線する（id で1つだけ拾うと片方が押せない）。 */
  Array.prototype.forEach.call($('viewBox').querySelectorAll('.geno-box'),function(gb){
    var go=function(){
      /* 渡すのは番号だけ。氏名は URL に載せない（家族構成図が共有名簿で引く・代表者の決定 2026-11-13） */
      var id=gb.getAttribute('data-geno');
      if(id!=null&&id!=='')location.href=GENOGRAM_APP+'?resident='+encodeURIComponent(id);
    };
    /* 枠は <button>。Enter・スペースはボタンの既定で click になる（前の div 用のキー操作は要らない） */
    gb.addEventListener('click',go);
  });
  /* 渡した控えを読む（開いた方ごとに1回・事務所の画面だけ・本人指示 2026-12-20）。家族構成図の読みは最後のまま（試験 genogram_cloud_test の 6b） */
  fsHoLoad_(r);
  /* ほかの端末で描いた家族構成図が新しければ、枠の中身だけ差し替える（統合 0056・事務所の画面だけ） */
  fsGenoCloud_(r);
}
/* 開いている方の、ほかの端末から届いた家族構成図（{id, row}・メモリだけ。端末には保存しない）。
   同じ方の描き直し（食形態一覧の後など）では取り直さずにこれを使う。別の方を開いた時・現場用へ変わった時に捨てる */
var fsGenoMem_=null;
function fsGenoCloud_(r){
  if(isField()||!r||r.id==null||r.id==='') return;
  var id=String(r.id);
  if(fsGenoMem_&&fsGenoMem_.id===id){ if(fsGenoMem_.row) genoPaintBoxes($('viewBox'),id,r.name,fsGenoMem_.row); return; }
  var mem={id:id,row:null}; fsGenoMem_=mem;
  var seq=openSeq, dg=devGen;
  genoCloudGet(id,fsAuthLoad_).then(function(x){
    /* 出した時と違う方・現場用へ変わった後に届いた応答は捨てる */
    if(seq!==openSeq||dg!==devGen||isField()||fsGenoMem_!==mem||duCurId_()!==id) return;
    if(x.kind==='fail') fsNoteAs_('家族構成図', 'geno_thumb_get', x.code);
    if(x.kind!=='ok') return;
    mem.row=x.row;
    genoPaintBoxes($('viewBox'),id,curRec&&curRec.name,x.row);
  });
}
/* supabase-js と su-auth.js は使う時にだけ読み込む（フェイスシートの起動を重くしない・入居者マスタの msAuthLoad_ と同じ形） */
function fsAuthLoad_(){
  if(window.SUAuth) return Promise.resolve();
  function has(re){ return Array.prototype.some.call(document.scripts,function(s){ return re.test(s.getAttribute('src')||''); }); }
  function load(src){
    return new Promise(function(ok,ng){
      var s=document.createElement('script'); s.src=src; s.async=true;
      s.onload=function(){ ok(); }; s.onerror=function(){ ng(new Error('load')); };
      document.head.appendChild(s);
    });
  }
  function wait(ready){
    return new Promise(function(ok,ng){
      var n=0; (function tick(){ if(ready()) return ok(); if(++n>100) return ng(new Error('timeout')); setTimeout(tick,100); })();
    });
  }
  var p=window.supabase ? Promise.resolve()
    : (has(/^supabase-js-/) ? wait(function(){ return !!window.supabase; }) : load('supabase-js-2.112.4.js'));
  return p.then(function(){
    if(window.SUAuth) return null;
    return has(/^su-auth\.js/) ? wait(function(){ return !!window.SUAuth; }) : load('su-auth.js?v=2026-11-21');
  });
}

/* ジェノグラム（同一オリジン共有・読み取り専用） */
/* 家族構成図のサムネイルを探す。masterId → 氏名 の順に見る（2026-08-12・入居者マスタと同じ実装）。
   ★氏名で探す経路が無いと、ジェノグラムアプリを直接開いて作った図が一切出ない。
   ★正規化は空白除去のみ。同姓同名は同じ図を指す。

   ★2026-08-13（実害）: masterId のキーに入っている図は、記録側の氏名(rec.name)と必ず突き合わせる。
     ジェノグラムアプリを ?resident=<この方> 付きで開いたまま【別の方の文書】を保存すると、
     その masterId のキーに別人の図が入り、この方の欄に他人の家族構成図が出ていた。
     ★入居者マスタと【逐語同一】にすること（check/unit/genogram_key_test.js が文字列で照合する）。 */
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

/* ═══════════ 画面遷移・ナビ ═══════════ */
function showScreen(name){
  ['list','view'].forEach(function(s){var el=$('sc-'+s);if(el)el.classList.toggle('on',s===name)});
  Array.prototype.forEach.call(document.querySelectorAll('.bnav button'),function(b){b.classList.toggle('on',b.getAttribute('data-sc')===name)});
  if(name==='list'){window.scrollTo(0,0);saveOpenId(null)}   /* 一覧へ戻ったら復元の印を消す */
  if(name==='list') fsAudForget_();   /* 渡す相手は社内用へ戻し、渡した控え（メモリだけ）を捨てる（2026-12-20） */
  /* ★詳細画面へ移ったら body.meal-on を外す（＝食形態一覧の用紙指定・印刷CSSを効かせない）。
     外さないと、食形態一覧を開いたまま個票を刷った時にA3で出てしまう。 */
  paintMealBar();
}
function applyRoleBadge(){
  var wasOffice=(fsRoleApplied_==='office');
  var f=isField();var e=$('roleBadge');e.textContent=f?'現場':'事務所';e.className='role'+(f?' field':'');
  /* ★誕生日ビューは現場端末では使えない（生年月日が端末に届かないので空の帳票になる）。
     タブごと隠し、既に選ばれていたら標準へ戻す（「壊れている」と誤解されないように） */
  var bt=$('viewTabs')?$('viewTabs').querySelector('.vtab[data-v="bday"]'):null;
  if(bt) bt.style.display=f?'none':'';
  if(f&&curView==='bday') setView('std');
  /* ★食形態一覧も現場端末では使えない（主食・副食・備考は安全情報に無く、値が届かない）。
     誕生日ビューと同じくタブごと隠し、選ばれていたら標準へ戻す */
  var mt=$('viewTabs')?$('viewTabs').querySelector('.vtab[data-v="meal"]'):null;
  if(mt) mt.style.display=f?'none':'';
  if(f&&curView==='meal') setView('std');
  $('printBtn').style.display=f?'none':'';
  var pa=$('printAllBtn'); if(pa) pa.style.display=f?'none':'';   /* 現場端末では印刷させない（従来と同じ） */
  var pl=$('phoLinkRow'); if(pl) pl.hidden=f;
  var pv=$('phoLinkView'); if(pv) pv.hidden=f;   /* 詳細画面の入口も同じ（2026-12-06） */   /* 写真つき一覧の入口は事務所の端末だけ（入居者マスタは事務所向け・現場では写真を出さない） */
  var aw=$('fsAudWrap'); if(aw) aw.hidden=f||typeof fsAudCalc_!=='function'||!fsAudCalc_();   /* 渡す相手の選びも印刷と同じく事務所の端末だけ。部品が読めない時は出さない（選んでも伏せられないため・2026-12-20） */
  if(f&&typeof fsAudForget_==='function') fsAudForget_();   /* 現場用へ変わったら社内用へ戻し、渡した控え（メモリだけ）も捨てる */
  if(f) saveOpenId(null);   /* 現場端末では開いていた方を覚えない */
  /* ★現場端末になったら、週間計画から取ったデイ利用の控え（全利用者の氏名を含む）も捨てる。
     localStorage には元から書いていないが、メモリに残すと再読み込みまで端末内に居続ける。
     入居者マスタ applyDeviceGuard と同じ守り（片方だけに入れない）。 */
  if(f){ a4DayMap=null; a4DayPromise=null; a4DayFailAt=0; a4DayFailMsg=''; }
  /* 世代も進める。切り替えより前に出した週間計画の取得の応答で、捨てた控えが戻らないように（入居者マスタ applyDeviceGuard の devGen++ と同じ守り） */
  if(f) devGen++;
  /* 薬効辞書の控えも捨てる（現場では使わない。入居者マスタ applyDeviceGuard と同じ守り） */
  if(f){ fsMdMap=null; fsMdErr=''; fsMdLoading=false; fsMdGen++; fsMdPromise=null; fsMdPromiseRetry=false; }
  /* 食形態一覧の控え（全入居者の氏名・食事・アレルギーを含む）も同じ理由で捨てる */
  if(f){ mealRows=null; mealVia=''; mealSeq++; mealLoading=false; mealMsg=''; }
  /* ほかの端末から届いた家族構成図の絵（メモリだけ）も捨てる（統合 0056） */
  if(f) fsGenoMem_=null;
  /* ★事務所PCとして描いた画面のまま現場用へ変わった時は、開いていた方の記録と画面も捨てて一覧へ戻す
     （病名・処方・家族連絡先を含む全項目の画面が、現場用の表示のまま残らないように）。
     この後ページを読み込み直すが、読み込み直しが効かなかった時の保険として先に消す。
     ★現場端末として起動した後（安全情報の画面を開いている時）には触らない */
  if(f&&wasOffice){
    curRec=null; openSeq++;
    $('vName').textContent=''; $('hlBand').textContent=''; $('ftabs').textContent=''; $('viewBox').textContent='';
    showScreen('list');
  }
  fsRoleApplied_=f?'field':'office';
}
/* 「🖨️ 全体を印刷」＝全体タブ1枚だけを刷る（2026-08-15 指示）。
   ★押した時だけ body へ印を付け、印刷が終わったら必ず外す。付けっぱなしにすると
     次に従来の「印刷」を押した時まで全体1枚しか出ず、既存の紙を壊す。
   ★外す経路は3つ（afterprint／印刷メディア終了／保険のタイマー）。1つでも動けば戻る。 */
function fsPrintAll(){
  var off=function(){document.body.classList.remove('fs-all-on')};
  document.body.classList.add('fs-all-on');
  try{ window.addEventListener('afterprint',off,{once:true}); }catch(e){ window.addEventListener('afterprint',off); }
  try{
    if(window.matchMedia){
      var mq=window.matchMedia('print');
      var h=function(ev){ if(!ev.matches){ off();
        if(mq.removeEventListener)mq.removeEventListener('change',h); else if(mq.removeListener)mq.removeListener(h); } };
      if(mq.addEventListener)mq.addEventListener('change',h); else if(mq.addListener)mq.addListener(h);
    }
  }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsPrintAll.1', e); }
  setTimeout(off,60000);   /* 保険: afterprint が来ないブラウザでも必ず戻す */
  window.print();
}

/* ═══════════ 渡す相手（社内用・ケアマネ用・ご家族用）と渡した控え（本人指示 2026-12-20・伏せる範囲と文と位置は仮置き）═══════════
   ・伏せる欄と部品の表は fs-aud-calc.js（FsAudCalc.MAP）の1か所だけ。ここは表に従って紙から外すだけ。
     ケアマネ用は表が空＝中身は社内用と同じで、紙の余白に「ケアマネ用」と出すだけ（代表者の決定 2026-12-20）
   ・入居者マスタと逐語同一の「印刷しない欄」（PRINT_SECS・printHideSet・applyPrintHide・data-nop 系の CSS）は1字も変えず、
     印刷の間だけ（beforeprint → afterprint）、本人の printHide の欄と版の欄を合わせた仮の記録で applyPrintHide をそのまま呼ぶ。
     罫線・空の入れ物・サマリと安全上の注意の帯の再掲（data-nop-of）の後始末はそちらが受け持つ
   ・部品（data-fs-aud-part の印。描く時に renderOfficeView が付ける・効かない属性だけ）は、行は data-nop-row、欄の枠は data-nop で外す
   ・印刷の前の付き方を控え、後で控えに無かった属性・クラス・印（.nop-tag）だけを外して元の DOM に戻す
   ・社内用・詳細の画面が出ていない時・現場の端末・開いている方が無い時は何もしない（今の紙と1画素も変えない）
   ・選びは端末に残さない（localStorage・sessionStorage・URL に置かない）。別の方を開いた時・一覧へ戻った時・現場用へ変わった時は社内用へ戻す
   ・渡した控えは共通 DB（fs_handout_list・fs_handout_put・fs_handout_void）にだけ置き、番号・相手の種類・日付だけ。画面の控えはメモリだけ
   ・外部の AI へは送らない */
function fsAudCalc_(){ var C=window.FsAudCalc; return (C&&typeof C.plan==='function'&&typeof C.rpcKind==='function')?C:null; }
function fsAudKind_(){ var s=$('fsAud'), C=fsAudCalc_(); return (s&&C)?C.normKind(s.value):'staff'; }
/* 描いた HTML の頭の要素に部品の印を付ける（効かない属性だけ・空の時はそのまま） */
function fsAudMark_(html,part){ return String(html).replace(/^<(tr|div)\b/,'<$1 data-fs-aud-part="'+part+'"'); }
/* 夜間の状態の行の「睡眠薬使用有」の□と薬剤名（服薬の中身）だけを、素の span で包んで印を付ける（行のほかの項目は残す）。
   bfBpsdRows は入居者マスタの描き方と同じ形のまま変えず、描いた文字列の側で包む。class・style を足さない＝画面と紙の見た目は変わらない。
   □の形（bfCk）が見つからない時は何もしない（印が無ければ伏せる物も無い） */
var FS_AUD_NIGHT_RE=/(<span class="bfck(?: on)?" role="img" aria-label="睡眠薬使用有[^"]*">[\s\S]*?<\/span>)(<span style="font-size:0\.875rem;margin-right:14px">（[^<]*）<\/span>)?/;
function fsAudNightMark_(html){ return String(html).replace(FS_AUD_NIGHT_RE,function(m){ return '<span data-fs-aud-part="nightMed">'+m+'</span>'; }); }
/* 夜間の状態の補足の自由文（bfNote(bf.night)・書いた方だけ）を素の span で包む。夜間の状態の行は bfBpsdRows の最後なので、
   文字列の終わりの「（補足）</td></tr>」だけに当てる（行動・心理症状の補足は後ろに行が続くので当たらない）。bfNote は変えない */
var FS_AUD_NNOTE_RE=/(<span style="margin-left:2px;font-size:0\.875rem">（[^<]*）<\/span>)(<\/td><\/tr>)$/;
function fsAudNightNoteMark_(html){ return String(html).replace(FS_AUD_NNOTE_RE,function(m,a,b){ return '<span data-fs-aud-part="nightNote">'+a+'</span>'+b; }); }
/* 印の外に残った文字（印の付いた要素の中の文字は数えない） */
function fsAudOutText_(el){
  var out='', it=document.createTreeWalker(el,NodeFilter.SHOW_TEXT,null), n;
  while((n=it.nextNode())){ if(!(n.parentElement&&n.parentElement.closest('[data-fs-aud-part]'))) out+=n.nodeValue; }
  return out;
}
/* 伏せる部品の文字が、印の外に残っていないか（包む正規表現から一部が外れた時・印を付け忘れた時の漏れを見つける）。
   夜間の状態の行の「睡眠薬使用有」・睡眠薬の薬剤名・夜間の補足と、安全上の注意の帯の「入院中」を見る。parts は伏せる部品の一覧 */
function fsAudNightLeak_(vb,rec,parts){
  var name=String((rec&&rec.nightSleepMed)||'').trim(), leak=false;
  var nt=(parts.indexOf('nightNote')>=0&&rec&&rec.night&&typeof rec.night==='object')?bfStr(bfObj(rec.night).note):'';
  var med=parts.indexOf('nightMed')>=0;
  Array.prototype.forEach.call(vb.querySelectorAll('[data-fs-aud-part="nightMed"]'),function(w){
    var td=w.closest('td'); if(!td) return;
    var out=fsAudOutText_(td);
    if(med&&(out.indexOf('睡眠薬使用有')>=0||(name&&out.indexOf(name)>=0))) leak=true;
    if(nt&&out.indexOf('（'+nt+'）')>=0) leak=true;
  });
  var hb=$('hlBand');
  if(parts.indexOf('hosp')>=0&&hb&&fsAudOutText_(hb).indexOf('入院中')>=0) leak=true;
  return leak;
}
function fsAudNotePaint_(){
  var n=$('fsAudNote'), C=fsAudCalc_();
  if(n){ var t=C?C.note(fsAudKind_()):''; n.textContent=t; n.hidden=!t; }
  fsHoPaint_();
}
function fsAudReset_(){ var s=$('fsAud'); if(s) s.value='staff'; fsAudNotePaint_(); }
/* 別の方を開いた時・一覧へ戻った時・現場用へ変わった時: 社内用へ戻し、渡した控えも捨てる */
function fsAudForget_(){ fsHoMem_=null; fsAudReset_(); }

var fsAudState_=null, fsAudMqSeen_=false;
function fsAudSnap_(b){
  var q=function(s){ return Array.prototype.slice.call(b.querySelectorAll(s)); };
  return {box:b, first:b.firstElementChild, nop:q('[data-nop]'), row:q('[data-nop-row]'), last:q('.nop-last'), firstc:q('.nop-first'), tags:q('.nop-tag')};
}
function fsAudRestore_(s){
  var b=s.box;
  if(!b||b.firstElementChild!==s.first) return;   /* 印刷の間に描き直された＝新しい DOM には版の印が無い */
  var q=function(sel){ return Array.prototype.slice.call(b.querySelectorAll(sel)); };
  q('[data-nop]').forEach(function(el){ if(s.nop.indexOf(el)<0) el.removeAttribute('data-nop'); });
  q('[data-nop-row]').forEach(function(el){ if(s.row.indexOf(el)<0) el.removeAttribute('data-nop-row'); });
  q('.nop-last').forEach(function(el){ if(s.last.indexOf(el)<0) el.classList.remove('nop-last'); });
  q('.nop-first').forEach(function(el){ if(s.firstc.indexOf(el)<0) el.classList.remove('nop-first'); });
  q('.nop-tag').forEach(function(el){ if(s.tags.indexOf(el)<0&&el.parentNode) el.parentNode.removeChild(el); });
  q('.fs-aud-lastvis').forEach(function(el){ el.classList.remove('fs-aud-lastvis'); });
}
/* 欄の最後のセルを外した時、手前の見えているセルの下の線が欄の境目の線と重ならないよう、紙でだけ消す（自分のクラス・applyPrintHide は変えない） */
function fsAudTidy_(el){
  if(!el||!el.classList||!el.classList.contains('cell')||!el.parentElement) return;
  var hid=function(c){ return c.hasAttribute('data-nop-row')||c.getAttribute('data-nop')==='1'||c.classList.contains('noprint-cell')||c.classList.contains('nop-tag'); };
  for(var n=el.nextElementSibling;n;n=n.nextElementSibling){ if(!hid(n)) return; }
  for(var p=el.previousElementSibling;p;p=p.previousElementSibling){
    if(hid(p)) continue;
    if(p.getAttribute('class')) p.classList.add('fs-aud-lastvis');
    return;
  }
}
function fsAudOn_(){
  if(fsAudState_) fsAudOff_();   /* 前の回の印が残っていれば先に外す（控えに自分の印を入れない） */
  fsAudLastFail_=false;
  var C=fsAudCalc_(), raw=($('fsAud')||{}).value;
  var v=$('sc-view'), vb=$('viewBox');
  if(!v||!v.classList.contains('on')||isField()||!curRec||!vb||!vb.querySelector('.fpanel')) return;
  /* 部品が読めないのに社内用以外が選ばれている＝何を伏せるか分からない。伏せ損ねたまま刷らない */
  if(!C){ if(raw&&raw!=='staff') fsAudBlock_(null); return; }
  var k=fsAudKind_(); if(k==='staff') return;
  var pl=C.plan(k), st={kind:k, boxes:[], style:null, block:null};
  fsAudState_=st;
  if(pl.secs.length||pl.parts.length){
    /* ★伏せる物がある版は、伏せを最後まで付けられなかった時に紙へ中身を1つも出さない（fail-closed・2026-12-20）。
       途中まで付けた印は控えから元へ戻し、断りの1行だけを刷る */
    try{
      if(typeof applyPrintHide!=='function'||typeof printHideSet!=='function') throw new Error('applyPrintHide');
      var boxes=[vb,$('hlBand')].filter(Boolean);
      boxes.forEach(function(b){ st.boxes.push(fsAudSnap_(b)); });
      pl.parts.forEach(function(p){
        var how=C.partHow(p);
        if(!how) throw new Error('partHow');
        /* 安全上の注意の帯（#hlBand）は #viewBox の外なので、両方の箱で探す（入院中の札） */
        boxes.forEach(function(b){ Array.prototype.forEach.call(b.querySelectorAll('[data-fs-aud-part="'+p+'"]'),function(el){
          if(how==='frame') el.setAttribute('data-nop','1');
          else { el.setAttribute('data-nop-row','1'); fsAudTidy_(el); }
        }); });
      });
      /* 必ず描かれる部品の印が、刷るパネルに1つも無い＝描き方が変わって印が外れた。伏せ損ねになるので止める */
      var allMode=document.body.classList.contains('fs-all-on');
      pl.parts.forEach(function(p){
        var pk=C.needIn(p,allMode); if(!pk) return;
        var pn=vb.querySelector('.fpanel[data-panel="'+pk+'"]');
        if(!pn||!pn.querySelector('[data-fs-aud-part="'+p+'"]')) throw new Error('part:'+p);
      });
      if(fsAudNightLeak_(vb,curRec,pl.parts)) throw new Error('part:leak');
      var tmp={printHide:{secs:Object.keys(printHideSet(curRec)).concat(pl.secs)}};
      boxes.forEach(function(b){ applyPrintHide(b,tmp); });
      /* 欄が全部外れた紙（ご家族用の「医療・服薬」）は、枠と下の余白だけが残らないよう紙ごと外す */
      Array.prototype.forEach.call(vb.querySelectorAll('.sheet'),function(sh){
        var kids=sh.children;
        if(kids.length&&Array.prototype.every.call(kids,function(c){ return c.getAttribute('data-nop')==='1'||c.classList.contains('sec-bflegacy'); })) sh.setAttribute('data-nop','1');
      });
    }catch(e){
      st.boxes.forEach(function(sn){ try{ fsAudRestore_(sn); }catch(e2){ fsNoteAs_('印刷の準備','渡す相手の印を戻す',e2); } });
      st.boxes=[];
      fsNoteAs_('印刷の準備','渡す相手の版',e);
      fsAudBlock_(st);
      return;
    }
    /* 薬剤情報を外した紙では「効能欄なしで印刷されました」の知らせは要らない */
    if(pl.secs.indexOf('meds')>=0&&typeof fsPrintWarnPending_!=='undefined') fsPrintWarnPending_=false;
  }
  var mark=C.pageMark(k);
  if(mark){
    var s=document.createElement('style'); s.id='fsAudPage';
    /* 紙の上の余白の左上の箱（右上は「施設情報が未設定」の印が使う）。大きさ・色はその印と同じ */
    s.textContent='@media print{@page{@top-left{content:"'+String(mark).replace(/["\\\n]/g,'')+'";font-size:7pt;color:#000;vertical-align:bottom;padding-bottom:1mm}}}';
    document.head.appendChild(s); st.style=s;
  }
}
/* 伏せを付けられなかった時の紙: 入居者の中身（#hlBand・#viewBox）を出さず、断りの1行だけを刷る（印刷の間だけ・fsAudOff_ で外す） */
var FS_AUD_FAIL_MSG='ご家族用の紙を準備できませんでした。読み込み直して、もう一度印刷してください。';
var fsAudLastFail_=false;
function fsAudBlock_(st){
  fsAudLastFail_=true;
  if(!st){ st={kind:'?', boxes:[], style:null, block:null}; fsAudState_=st; }
  var b=document.getElementById('fsAudBlock');
  if(!b){
    b=document.createElement('style'); b.id='fsAudBlock';
    b.textContent='@media print{#hlBand,#viewBox{display:none !important}#sc-view::after{content:"'+FS_AUD_FAIL_MSG+'";display:block;margin:10mm 0;font-size:12pt;font-weight:700;color:#000}}';
    document.head.appendChild(b);
  }
  st.block=b;
}
function fsAudOff_(){
  var st=fsAudState_; fsAudState_=null;
  if(st){
    st.boxes.forEach(function(s){ try{ fsAudRestore_(s); }catch(e){ fsNoteAs_('印刷の準備','渡す相手の印を外す',e); } });
    if(st.style&&st.style.parentNode) st.style.parentNode.removeChild(st.style);
  }
  ['fsAudPage','fsAudBlock'].forEach(function(id){ var x=document.getElementById(id); if(x&&x.parentNode) x.parentNode.removeChild(x); });
  /* ボタンからでない印刷（Cmd+P）で紙を準備できなかった時は、ここで知らせる（ボタンからの時は fsAudPrint_ が知らせる） */
  if(fsAudLastFail_&&!fsPrintViaBtn_){ fsAudLastFail_=false; try{ toast(FS_AUD_FAIL_MSG,10000); }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsAudOff_.1', e); } }
}
/* fsAudOn_ の外で例外が出ても、伏せる版なら中身を刷らない（fail-closed） */
window.addEventListener('beforeprint',function(){ try{ fsAudOn_(); }catch(e){ fsNoteAs_('印刷の準備','渡す相手の版',e); try{ var r=($('fsAud')||{}).value; if(r&&r!=='staff') fsAudBlock_(fsAudState_); }catch(e2){ fsAudBlock_(null); } } });
window.addEventListener('afterprint',function(){ fsAudOff_(); });
/* afterprint が来ない環境向け（印刷メディアを抜けたら外す）。「抜けた」と読むのは beforeprint の後に matches:true を一度見た後の false だけ
   （fsFacUnsetMqSeen_ と同じ守り。beforeprint の中で style を足すと true より先に false が1回届き、そこで外すと伏せずに刷られる） */
try{
  if(window.matchMedia){
    var _fsaudmq=window.matchMedia('print');
    window.addEventListener('beforeprint',function(){ fsAudMqSeen_=!!_fsaudmq.matches; });
    var _fsaudFn=function(ev){ if(ev.matches){ fsAudMqSeen_=true; return; } if(!fsAudMqSeen_) return; fsAudMqSeen_=false; fsAudOff_(); };
    if(_fsaudmq.addEventListener)_fsaudmq.addEventListener('change',_fsaudFn); else if(_fsaudmq.addListener)_fsaudmq.addListener(_fsaudFn);
  }
}catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsAudMq.1', e); }
/* ボタンから刷った後の一言（ケアマネ用・ご家族用の時だけ）。施設情報が未設定の知らせが出ている時は、その後に出す */
var FS_AUD_AFTER_MSG='渡したら「渡した控え」に記録してください';
function fsAudPrint_(fn){
  var k=fsAudKind_();
  fsAudLastFail_=false;
  fn();
  var failed=fsAudLastFail_; fsAudLastFail_=false;
  if(k==='staff'&&!failed) return;
  /* 「渡した控え」に記録してもらう一言は、控えの箱が出ている時だけ（ログインなし・関数なし・権限なしでは記録できないので出さない） */
  if(!failed){ var ho=$('fsHo'); if(!ho||ho.hidden) return; }
  var msg=failed?FS_AUD_FAIL_MSG:FS_AUD_AFTER_MSG;
  var t=$('toast'), busy=!!(t&&t.classList.contains('on'));
  var show=function(){ try{ toast(msg,failed?10000:6000); }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsAudPrint_.1', e); } };
  if(busy) setTimeout(show,FS_FAC_UNSET_MS); else show();
}

/* ── 渡した控え（共通 DB・番号と相手の種類と日付だけ・答えはメモリだけ）── */
var fsHoMem_=null;   /* {id, state:'load'|'ok'|'err'|'off', rows, today, msg, busy} */
function fsHoHasLogin_(){
  try{ for(var i=0;i<localStorage.length;i++) if(/^sb-[a-z0-9]+-auth-token$/.test(localStorage.key(i)||'')) return true; }
  catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsHoHasLogin_.1', e); }
  return false;
}
function fsHoRpc_(name,args){
  return Promise.resolve().then(fsAuthLoad_).then(function(){
    var C=fsAudCalc_();
    if(!C||!window.SUAuth||typeof window.SUAuth.client!=='function') return {kind:'line'};
    return Promise.resolve(window.SUAuth.client().rpc(name,args)).then(function(r){ return C.rpcKind(r); });
  }).catch(function(e){ fsNoteAs_('渡した控え', name, e); return {kind:'line'}; });
}
/* 出した時と同じ方・同じ用途・同じ控えのままか（遅れて届いた答えを捨てる） */
function fsHoFresh_(m,os,dg){ return fsHoMem_===m&&os===openSeq&&dg===devGen&&!isField()&&duCurId_()===m.id; }
function fsHoLoad_(r){
  if(isField()||!fsAudCalc_()||!r||r.id==null||r.id==='') return;
  var id=String(r.id);
  if(fsHoMem_&&fsHoMem_.id===id){ fsHoPaint_(); return; }   /* 同じ方の描き直しでは読み直さない */
  var m={id:id, state:'load', rows:[], today:null, msg:'', busy:false}; fsHoMem_=m;
  if(!fsHoHasLogin_()){ m.state='off'; fsHoPaint_(); return; }   /* ログインしていない端末では呼ばない */
  fsHoPaint_();
  var os=openSeq, dg=devGen;
  fsHoRpc_('fs_handout_list',{p_resident_id:id}).then(function(x){
    if(!fsHoFresh_(m,os,dg)) return;
    var C=fsAudCalc_();
    if(x.kind==='ok'){ var L=C.listRows(x.data); m.rows=L.rows; m.today=L.today; m.state='ok'; }
    else if(x.kind==='nofunc'||x.kind==='denied'||(x.kind==='fail'&&x.code==='badid')) m.state='off';
    else { m.state='err'; if(x.kind==='fail') fsNoteAs_('渡した控え','fs_handout_list',x.code); }
    fsHoPaint_();
  });
}
function fsHoPaint_(){
  var box=$('fsHo'); if(!box) return;
  var C=fsAudCalc_(), m=fsHoMem_, v=$('sc-view');
  var show=!!(C&&m&&m.state!=='off'&&!isField()&&v&&v.classList.contains('on')&&duCurId_()===m.id);
  box.hidden=!show;
  if(!show) return;
  var list=$('fsHoList'), btn=$('fsHoPut'), msg=$('fsHoMsg');
  list.textContent='';
  if(m.state==='load') list.textContent='読み込み中…';
  else if(m.state==='err') list.textContent='控えを読めませんでした';
  else if(!m.rows.length) list.textContent='まだ記録はありません';
  else m.rows.slice(0,5).forEach(function(row){
    var t=C.lineText(row,m.today);
    var it=document.createElement('span'); it.className='fs-ho-item';
    var tx=document.createElement('span'); tx.textContent=t;
    var b=document.createElement('button'); b.type='button'; b.className='btn btn-gray fs-ho-void'; b.textContent='取り消す';
    b.setAttribute('aria-label',t+' の控えを取り消す'); b.disabled=!!m.busy;
    b.addEventListener('click',function(){ fsHoVoid_(row); });
    it.appendChild(tx); it.appendChild(b); list.appendChild(it);
  });
  btn.hidden=(m.state!=='ok');
  btn.disabled=!!m.busy;
  btn.textContent='「'+C.label(fsAudKind_())+'」を今日渡したと記録';
  msg.textContent=m.msg||'';
}
function fsHoPut_(){
  var m=fsHoMem_, C=fsAudCalc_();
  if(!m||!C||m.state!=='ok'||m.busy||isField()) return;
  var to=fsAudKind_(), os=openSeq, dg=devGen;
  m.busy=true; m.msg='記録しています…'; fsHoPaint_();
  fsHoRpc_('fs_handout_put',{p_resident_id:m.id, p_to:to}).then(function(x){
    m.busy=false;
    if(!fsHoFresh_(m,os,dg)) return;
    var res=(x.kind==='ok')?C.putResult(x.data,to):null;
    if(!res){
      m.msg=(x.kind==='denied')?'記録できませんでした。事務所か管理者のアカウントでログインしてから押してください':'記録できませんでした。通信の状態を確かめて、もう一度押してください';
      if(x.kind==='fail') fsNoteAs_('渡した控え','fs_handout_put',x.code);
    }else{
      if(!m.rows.some(function(w){ return w.id===res.row.id; })) m.rows.unshift(res.row);
      if(!m.today) m.today=res.row.on;
      m.msg=(res.state==='written')?('記録しました（'+C.lineText(res.row,m.today)+'）'):'今日の分は記録済みです';
    }
    fsHoPaint_();
  });
}
function fsHoVoid_(row){
  var m=fsHoMem_, C=fsAudCalc_();
  if(!m||!C||m.busy||isField()) return;
  var os=openSeq, dg=devGen;
  Promise.resolve(window.SUDialog.confirm('「'+C.lineText(row,m.today)+'」の控えを取り消しますか？')).then(function(ok){
    if(!ok||m.busy||!fsHoFresh_(m,os,dg)) return;
    m.busy=true; m.msg='取り消しています…'; fsHoPaint_();
    return fsHoRpc_('fs_handout_void',{p_id:Number(row.id)}).then(function(x){
      m.busy=false;
      if(!fsHoFresh_(m,os,dg)) return;
      var r=(x.kind==='ok')?C.voidResult(x.data):((x.kind==='fail'&&x.code==='notfound')?'notfound':null);
      if(r){ m.rows=m.rows.filter(function(w){ return w.id!==row.id; });
        m.msg=(r==='notfound')?'この控えは見つかりませんでした（ほかの端末で取り消した後かもしれません）':'取り消しました'; }
      else{ m.msg='取り消せませんでした。通信の状態を確かめて、もう一度押してください'; if(x.kind==='fail') fsNoteAs_('渡した控え','fs_handout_void',x.code); }
      fsHoPaint_();
    });
  }).catch(function(e){ m.busy=false; fsNoteAs_('渡した控え','取り消し',e); fsHoPaint_(); });
}

/* ═══════════ 設定モーダル ═══════════ */
function openSync(){
  /* ★合言葉は欄に入れない（2026-11-08 商用化の点検・接続設定 connection-settings.html と同じ形）。保存した合言葉を欄に入れて開くと、
     ☁️設定を押した人なら誰でも読めた。空欄のまま保存・テストした時は、保存してある合言葉をそのまま使う（saveSync・testSync） */
  var _lc=readSavedCfg_();$('cfgUrl').value=_lc.url;$('cfgToken').value='';$('cfgDeviceRole').value=getDeviceRole();
  $('mSync').classList.add('on');
}
function closeSync(){$('mSync').classList.remove('on')}
/* ★接続テストの「世代」。テストと保存が同じ入力欄の同じ値を使うため、
   CFG の値比較では「テスト中に保存されたか」を判別できない。保存・テストのたびに
   進めるカウンタで判定する（care-schedule csPreGen_ と同型）。 */
var cfgTestGen_=0;
/* ═══ 入居者マスタのGASかを確かめる（2026-10-10）═══
   別アプリのGAS（薬学管理・申送ビューア等）の URL と合言葉を組で入れても、今までは保存でき、
   ［接続テスト］も「接続できました」と出た（その GAS の ping が通るため）。保存後は訓練計画書などが
   「名簿を取得できませんでした（不明なaction）」になった（2026-10-10 実発生）。
   合言葉なしの {action:'stateRev'} に {ok:true, rev:数値} を返すのは入居者マスタだけ（本番で実測）。
   ★判定（masterTargetVerdict）は接続設定・入居者マスタと一字一句同じにする（gas/tests で突き合わせる）。 */
function masterTargetVerdict(j){
  if(!j || typeof j!=='object') return 'offline';
  if(j.ok===true && j.rev!=null && j.rev!=='' && isFinite(Number(j.rev))) return 'ok';
  /* 別アプリと断定するのは、他のGASの決まった断り文句（合言葉なしへの拒否・知らない action）と、版数を持たない ok だけ。
     入居者マスタ自身が一時的な不調でエラーを返すこともある（転送の揺れ・内部の例外）ので、それ以外は「確かめられない」に倒す
     （正しい入居者マスタの保存を、誤った理由で止めない） */
  if(j.ok===true) return 'wrong';
  if(/unauthorized|認証エラー|不明なaction|unknown action/i.test(String(j.error||''))) return 'wrong';
  return 'offline';
}
var MASTER_WRONG_MSG='このURLは入居者マスタのGASではありません（薬学管理・申送など別のアプリのGASの可能性があります）';
function verifyMasterUrl(url){
  var ac=(typeof AbortController==='function') ? new AbortController() : null;
  return new Promise(function(resolve){
    var done=false;
    function fin(v){ if(done) return; done=true; clearTimeout(timer); resolve(v); }
    var timer=setTimeout(function(){ if(ac) ac.abort(); fin('offline'); }, 30000);
    try{
      fetch(url, {
        method:'POST',
        headers:{ 'Content-Type':'text/plain;charset=utf-8' },
        body: JSON.stringify({ action:'stateRev' }),
        signal: ac ? ac.signal : undefined
      }).then(function(r){ return r.json(); })
        .then(function(j){ fin(masterTargetVerdict(j)); }, function(){ fin('offline'); });
    }catch(e){ fin('offline'); }
  });
}
/* 職員に見える断りの文（2026-11-13 第6段 FS-02・文は仮置き）。MASTER_WRONG_MSG は入居者マスタ・接続設定と3画面で一字一句同じ文のまま残し（非公開の試験が確かめる・判定と verifyMasterUrl の並びも3画面と同じに保つ）、画面にはこちらを出す */
var MASTER_WRONG_SAY='この接続先は入居者マスタのものではありません（薬学管理・申送など別のアプリの接続先の可能性があります）';
function saveSync(){
  /* ★URL を変える保存は、書き込む前に入居者マスタのGASかを確かめる（2026-10-10）。
     別アプリのGASと分かった時だけ止め、今の接続先を残す。通信できず確かめられない時は止めない。
     確かめ終わったら、以下の従来の保存をそのまま通す（_checked の間だけ確かめを飛ばす）。
     比べる相手は保存済みの値（CFG はテストの間だけ試しの値に置き換わっていることがある）。 */
  var _nu=($('cfgUrl').value||'').trim();
  if(!saveSync._checked && _nu && _nu!==String(readSavedCfg_().url||'').trim()){
    /* 確かめている間はボタンを押せなくし、ボタンの文字で知らせる（通知を増やさない＝現場用への切り替えで読み込み直す前に余計な表示を出さない） */
    /* 確かめている間は入力欄も触れなくする（確かめた URL と、あとで書く URL を食い違わせない） */
    var _sb=$('syncSave'), _st=_sb?_sb.textContent:'';
    var _ins=['cfgUrl','cfgToken','cfgDeviceRole'].map(function(id){ return $(id); }).filter(Boolean);
    var _wasOpen=!!($('mSync') && $('mSync').classList.contains('on'));
    if(_sb){ _sb.disabled=true; _sb.textContent='確かめています…'; }
    _ins.forEach(function(e){ e.disabled=true; });
    verifyMasterUrl(_nu).then(function(v){
      if(_sb){ _sb.disabled=false; _sb.textContent=_st; }
      _ins.forEach(function(e){ e.disabled=false; });
      /* 確かめている間に設定の窓を閉じた・入力が変わった時は書かない（遅れて届いた答えで、取りやめた保存を走らせない） */
      if((_wasOpen && !$('mSync').classList.contains('on')) || ($('cfgUrl').value||'').trim()!==_nu) return;
      if(v==='wrong'){ SUDialog.alert('保存していません：'+MASTER_WRONG_SAY+'。\n今の接続先のままです。'); return; }
      saveSync._checked=true;
      try{ saveSync(); }finally{ saveSync._checked=false; }
      /* 確かめられなかった知らせは、保存の知らせの後に出す（先に出すと上書きされて見えない） */
      if(v==='offline') toast('保存しました。ただし通信できず、入居者マスタの接続先かは確かめられませんでした');
    });
    return;
  }
  /* ★判定は端末に保存された用途ではなく、この画面が事務所PCとして描かれているか（fsRoleApplied_）で見る。別のタブで用途が変わっていて、保存値と画面がずれている時にも正しく倒すため */
  var toField=($('cfgDeviceRole').value==='field'&&fsRoleApplied_==='office');
  cfgTestGen_++;   /* 飛行中のテストの巻き戻しを無効化する（保存値が正） */
  CFG.url=($('cfgUrl').value||'').trim();CFG.token=($('cfgToken').value||'').trim()||String(readSavedCfg_().token||'').trim();   /* 空欄なら今の合言葉のまま */
  /* ★このキーは入居者マスタと共用。丸ごと書き換えると、マスタ側が入れた項目
     （訪問診療URL vmaUrl 等）を黙って消してしまう。既存値を読み、自分が扱う
     url/token だけを差し替えて書き戻す（.claude/rules/data-contracts.md §1-2）。 */
  /* ★保存できたかは書き戻して読み直すまで分からない（プライベートモード・容量超過では
     setItem が例外にならず黙って残らない環境がある）。成功トーストだけ出して実際は
     保存されていない、という silent fail を作らないため一致を検証する
     （connection-settings.html writeSys と同方式）。 */
  var saved=false;
  try{
    var _c={};
    try{var _s=localStorage.getItem(CFG_KEY);if(_s)_c=JSON.parse(_s)}catch(e){_c={}}
    if(!_c||typeof _c!=='object'||Object.prototype.toString.call(_c)!=='[object Object]')_c={};
    _c.url=CFG.url;_c.token=CFG.token;
    localStorage.setItem(CFG_KEY,JSON.stringify(_c));
    var _b={};
    try{var _r=localStorage.getItem(CFG_KEY);if(_r)_b=JSON.parse(_r)}catch(e){_b={}}
    if(!_b||typeof _b!=='object')_b={};
    saved=(String(_b.url==null?'':_b.url)===CFG.url && String(_b.token==null?'':_b.token)===CFG.token);
  }catch(e){saved=false}
  try{ var _dc=window.SUDevCfg&&window.SUDevCfg.get('master'); if(_dc){CFG.url=_dc.url;CFG.token=_dc.token} }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.distCfgBoot.1', e); /* 部品が無い・壊れている時は端末の値で動く */ }   /* 配った値がある間は、それを使い続ける */
  setDeviceRole($('cfgDeviceRole').value==='field'?'field':'office');
  /* ★現場用へ切り替えた時は、起動し直さずにページごと読み込み直す（2026-10-01）。
     用途を書けなかった時（プライベートモード等）は isField() が偽のままなので、従来どおり下へ進み失敗を知らせる */
  if(toField&&isField()){
    applyRoleBadge(); closeSync();
    /* ★接続先を書けなかった時は、読み込み直すとトーストが消えるので先に知らせる（文言は下のトーストと同じ） */
    /* 画面の中の窓は止まらないので、OK を押してから読み込み直す（先に読み込み直すと文が見えない）。
       事務所の画面は上の applyRoleBadge が捨てて一覧へ戻し、世代も進めてある（窓の間に届いた応答は捨てる） */
    if(!saved){ SUDialog.alert('⚠️ 保存できませんでした（プライベートモード等）').then(fsReload_, fsReload_); return; }
    fsReload_(); return;
  }
  applyRoleBadge();closeSync();boot();
  toast(saved?'✅ 保存しました':'⚠️ 保存できませんでした（プライベートモード等）');
}
function testSync(){
  /* ★テストのために CFG を書き換えるが、保存せず閉じた場合に未保存のURLを
     そのセッション中ずっと使い続けてしまう。テスト前の値を退避し、成否によらず戻す
     （resident-master.html testSync と同パターン）。 */
  var myGen=++cfgTestGen_;
  /* 戻り先は「いまの CFG」ではなく保存済みの永続値から取る。CFG を写すと、テスト飛行中に
     もう一度テストを押した時に前回の"未保存の試行値"が戻り先になり、この関数が消そうとした
     「未保存URLをセッション中使い続ける」状態がそのまま再発する。 */
  var saved=fsEffCfg_();
  var tried={url:($('cfgUrl').value||'').trim(),token:($('cfgToken').value||'').trim()||String(readSavedCfg_().token||'').trim()};   /* 空欄なら、この端末に保存してある合言葉で試す（管理者が配った合言葉は、入れた住所へ送らない・2026-11-12） */
  CFG.url=tried.url;CFG.token=tried.token;
  if(!CFG.url){CFG.url=saved.url;CFG.token=saved.token;toast('接続先のURLを入力してください（入居者マスタと同じ値です）');return}
  setSync('テスト中…');
  apiGet({action:'ping'}).then(function(){
      /* ★ping が通っても入居者マスタとは限らない（別アプリのGASも自分の合言葉なら通る）。名乗りまで確かめる（2026-10-10） */
      return verifyMasterUrl(tried.url).then(function(v){
        /* 窓の答えは待たない（待つと、試しの接続先が窓を閉じるまで CFG に残る） */
        if(v==='wrong'){ setSync('別アプリの接続先','err'); SUDialog.alert('⚠️ '+MASTER_WRONG_SAY+'。'); return; }
        setSync('接続OK','ok'); toast(v==='ok'?'✅ 接続できました（入居者マスタの接続先と確認）':'✅ 接続できました');
      });
    })
    .catch(function(e){setSync('接続失敗','err');toast('⚠️ '+fsErrWords_(e,'接続テスト','接続できませんでした。接続先のURLと合言葉が入居者マスタと同じかを確かめてください'))})
    /* テスト中に保存・再テストされた場合（世代が進む）は巻き戻さない */
    .then(function(){if(myGen===cfgTestGen_){CFG.url=saved.url;CFG.token=saved.token}});
}

/* ═══════════ 起動 ═══════════ */
/* ── 入居者単位リンクの受け口（入居者マスタから ?masterId=&name= で来た時） ──
   ★取り違え防止（dev-principles 原則11）: 誰を開いたのかを画面上部に必ず出し、
     一覧へ戻る導線を添える。URLの氏名は「本人確認の表示」にだけ使い、
     データの取得・保存には使わない（正本はサーバから引く masterId のレコード）。
   ★不正・未知の値は無視して通常どおり一覧を出す（壊れたURLで起動不能にしない）。 */
function readMasterIdParam(){
  var p=null; try{p=new URLSearchParams(location.search)}catch(e){return null}   // 旧ブラウザは機能無効
  if(!p)return null;
  if(!p.get('masterId'))return null;                        // 指定なし＝通常起動
  var id=String(p.get('masterId')).trim();
  if(!/^[0-9A-Za-z_-]{1,32}$/.test(id)){                    // 想定外の形式は開かない
    try{toast('⚠️ 指定された入居者を開けませんでした（一覧から選んでください）')}catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.openFailToast.1', e); }
    return null;
  }
  return {id:id};
}
/* 本人確認バー。★氏名はURLから取らず、サーバから取得した正本の氏名だけを出す。
   未検証の氏名を「本人確認」として見せると、取り違えの根拠にされてしまうため。 */
var fromMasterActive=false;
var openingFromMaster=false;   /* boot() がマスタ由来で開いている最中だけ true */
function setFromMasterBar(state,name,id){
  var bar=$('fromMaster'); if(!bar)return;
  if(state==='off'){ bar.style.display='none'; bar.innerHTML=''; fromMasterActive=false; return; }
  fromMasterActive=true;
  /* 入居者マスタからも、ほかの画面の「この方の画面：」からも来るので、来た元の名前は書かない（代表者の決定 2026-11-02 案A） */
  var msg = state==='ok'   ? '<b>'+esc(name||'')+'</b>さんを開いています'
          : state==='fail' ? 'この方を開こうとしましたが、<b>取得できませんでした</b>'
          :                  'この方を読み込み中…';
  /* 同じ方の別の画面へ移るボタン（su-resident-hop.js・同じタブで移る）。正本の氏名が届いた時だけ並べる */
  var hop=(state==='ok'&&typeof SUResHop==='object'&&SUResHop)?SUResHop.html('facesheet.html',id,name):'';
  bar.innerHTML='<span>'+msg+'</span><button type="button" id="fromMasterClose">一覧に戻る</button>'+hop;
  bar.style.display='flex';
  $('fromMasterClose').addEventListener('click',function(){
    clearMasterIdParam(); setFromMasterBar('off'); curRec=null; showScreen('list');
  });
}
/* 一覧へ戻ったら URL の指定も消す。残すと設定保存など boot() の再実行で勝手に開き直す。 */
function clearMasterIdParam(){
  try{ if(location.search) history.replaceState(null,'',location.pathname); }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.clearQuery.1', e); }
}
var _fsRestored=false;   /* 画面復元は起動時の1回だけ（設定保存の再起動で勝手に開き直さない） */
function boot(){
  /* 接続先の無い事務所PCは、ログインだけで使えるかを確かめてから始める（2026-11-08・確かめは1回だけ。確かめている間は一覧の「読み込み中…」のまま） */
  if(!CFG.url&&!fsLiveTried_&&!isField()){ setSync('同期中…'); fsProbeLive_().then(function(){ boot(); }); return; }
  applyRoleBadge();
  var has=loadCommonRoster();
  paintTabs(); paintBdayBar(); paintMealBar();
  renderRoster();
  try { if (window.SUPerf) SUPerf.ready(); } catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.perfReady.1', e); }
  /* 食形態一覧を開いたまま再読み込みした時も、そのビューのまま中身を取りに行く（原則11）。
     ★名簿が届いてから呼ぶ。1人ずつ取得へ落ちる経路は名簿を土台にするため、
       空の名簿のまま呼ぶと「0名の表」ができてしまう（それを紙にすると全員が消えて見える）。 */
  var mealKick=function(){ if(curView==='meal'&&!isField()) mealLoad(false) };
  /* ★事務所端末は毎回 getRoster で取り直す（生年月日・身長・入院中のタグは共有名簿に無いため）。
     現場端末は共有名簿を優先し、それが空の時だけ getRoster を呼ぶ（一覧が真っ白になるのを防ぐ）。
     ★現場端末に余分な項目が届いた場合でも、一覧タグ側（rcardHtml）で落とすので画面には出ない。 */
  if(fsOn_()&&!isField())refreshRosterFromGas().then(mealKick,mealKick);
  else if(!has&&CFG.url)refreshRosterFromGas().then(mealKick,mealKick);
  else if(roster.length){setSync('名簿OK','ok');mealKick()}
  else setSync('未接続');
  var from=readMasterIdParam();
  if(from){
    openingFromMaster=true;
    setFromMasterBar('loading');
    openResident(from.id);
    openingFromMaster=false;
    _fsRestored=true;   /* マスタ由来で開いた回は復元しない（指定された方が優先） */
    return;
  }
  /* 再読み込みでも同じ方の画面に留まる（原則11）。次の5つを【全部】満たす時だけ復元する:
     ①マスタ由来の指定が無い ②接続先がある ③現場端末でない ④保存された利用者Noがある
     ⑤いま手元の名簿にその番号が居る。1つでも欠ければ一覧のまま。 */
  if(!_fsRestored){
    _fsRestored=true;
    var op=readOpenId();
    if(op!=null&&fsOn_()&&!isField()&&roster.some(function(r){return String(r.masterId)===String(op)})) openResident(op);
  }
}
/* 入居者マスタが別タブで共有名簿を更新したら追随する。
   ★事務所端末は getRoster で取り直す。共有名簿だけを読み直すと、生年月日・身長・入院中の
     タグが一覧から消えてしまう（次に開き直すまで戻らない）。 */
window.addEventListener('storage',function(e){
  if(e.key!==COMMON_KEY)return;
  loadCommonRoster();
  if(!isField()&&fsOn_()) refreshRosterFromGas(); else renderRoster();
});
/* 開いたまま別のタブ（入居者マスタ等）で端末の用途が現場用に変わった時も、すぐ従う（2026-10-01 本人決定）。
   storage イベントは別のタブの書き込みでだけ届く。key が null は別のタブでの localStorage.clear()。
   ★事務所PCへ戻された時は何もしない（表示は現場用のまま＝安全側。再読み込みで事務所表示になる）
   ★現場用として描き済みの画面（fsRoleApplied_==='field'）では何もしない＝読み込み直しを繰り返さない */
function onDeviceRoleChange_(e){
  if(!e||(e.key!==DEVICE_KEY&&e.key!==null))return;
  if(!isField()||fsRoleApplied_!=='office')return;
  applyRoleBadge();
  fsReload_();
}
window.addEventListener('storage',function(e){ try{ onDeviceRoleChange_(e); }catch(err){ fsNoteAs_('端末の用途', '別のタブでの切り替え', err); } });
/* 同じタブで別のアプリへ移り、そこで用途が変わってから「戻る」で戻ると、ページがそのまま復元されて
   storage イベントは届かない。復元された時にも同じ判定を通す */
window.addEventListener('pageshow',function(e){ try{ if(e&&e.persisted) onDeviceRoleChange_({key:DEVICE_KEY}); }catch(err){ fsNoteAs_('端末の用途', '戻るで復元した時の切り替え', err); } });
document.addEventListener('DOMContentLoaded',function(){
  vfInit_();   /* スマホの「表示」のボタン（一覧の部品・2026-12-28） */
  $('q').addEventListener('input',renderRoster);
  /* ビュー切替。矢印キーでも移動できるようにする（role="tab" の期待に合わせる） */
  var vtabs=$('viewTabs').querySelectorAll('.vtab');
  Array.prototype.forEach.call(vtabs,function(b,i){
    b.addEventListener('click',function(){setView(this.getAttribute('data-v'))});
    b.addEventListener('keydown',function(e){
      var n=null;
      if(e.key==='ArrowRight'||e.key==='ArrowDown')n=(i+1)%vtabs.length;
      else if(e.key==='ArrowLeft'||e.key==='ArrowUp')n=(i-1+vtabs.length)%vtabs.length;
      if(n===null)return;
      e.preventDefault(); vtabs[n].focus(); setView(vtabs[n].getAttribute('data-v'));
    });
  });
  /* 誕生日ビューの年度送りと印刷。★年度は端末に保存しない（古い年度のまま刷らせない） */
  $('bdayPrev').addEventListener('click',function(){bdayFY--;paintBdayBar();renderRoster()});
  $('bdayNext').addEventListener('click',function(){bdayFY++;paintBdayBar();renderRoster()});
  $('bdayPrint').addEventListener('click',function(){fsFacGate_(bdayPrintGo_)});
  /* 食形態一覧の取り直しとA3印刷 */
  if($('mealReload')) $('mealReload').addEventListener('click',function(){mealLoad(true)});
  if($('mealPrint')) $('mealPrint').addEventListener('click',function(){fsFacGate_(fsPrintMeal)});
  Array.prototype.forEach.call($('filterRow').querySelectorAll('.chip'),function(c){
    c.addEventListener('click',function(){
      curFilter=this.getAttribute('data-f');
      try{localStorage.setItem(FILTER_KEY,curFilter)}catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.saveFilter.1', e); }   /* 次回も同じ絞り込みで開く */
      Array.prototype.forEach.call($('filterRow').querySelectorAll('.chip'),function(x){x.classList.toggle('on',x===c)});
      renderRoster();
    });
  });
  /* 保存済みの絞り込みを点灯に反映（既定は在籍） */
  Array.prototype.forEach.call($('filterRow').querySelectorAll('.chip'),function(x){
    x.classList.toggle('on',x.getAttribute('data-f')===curFilter);
  });
  $('btnMaster').addEventListener('click',function(){window.open('resident-master.html','_blank')});
  $('backBtn').addEventListener('click',function(){curRec=null;showScreen('list')});
  /* ★薬効辞書（med_dict）が届くまで待ってから、従来どおりデイ利用日を待って刷る（2026-09-24 本人決定 Q2） */
  $('printBtn').addEventListener('click',function(){fsFacGateA4_(function(){fsMdPrintGate_(function(){printWithDayUse(curRec,duCurId_,function(){fsAudPrint_(function(){fsPrintByBtn_(function(){window.print()})})})})})});
  $('printAllBtn').addEventListener('click',function(){fsFacGateA4_(function(){fsMdPrintGate_(function(){printWithDayUse(curRec,duCurId_,function(){fsAudPrint_(function(){fsPrintByBtn_(fsPrintAll)})})})})});
  /* 渡す相手の選び（端末に残さない）と、渡した控えの記録（2026-12-20） */
  if($('fsAud')) $('fsAud').addEventListener('change',fsAudNotePaint_);
  if($('fsHoPut')) $('fsHoPut').addEventListener('click',fsHoPut_);
  fsAudReset_();   /* 読み込み直しでブラウザが前の選びを戻しても、社内用から始める */
  Array.prototype.forEach.call(document.querySelectorAll('.bnav button'),function(b){
    b.addEventListener('click',function(){var sc=this.getAttribute('data-sc');if(sc==='sync')openSync();else showScreen(sc)});
  });
  $('syncClose').addEventListener('click',closeSync);
  $('syncSave').addEventListener('click',saveSync);
  $('syncTest').addEventListener('click',testSync);
  boot();
});
