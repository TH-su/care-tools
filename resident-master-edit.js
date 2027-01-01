/* ═══════════ 編集フォーム ═══════════ */
var editing=null, editBaseUpdatedAt='';
/* 未知値の救済（データ消失防止）:
   select の選択肢に無い既存値は、どの option にも selected が付かず先頭の空 option が選ばれ、
   編集画面を開いて保存しただけで値が空になって消える。同様に type=date は ISO 形式でない値を
   受け付けず空表示になり保存で消える。いずれも警告が出ない無言の消失なので、
   未知値は「（既存値）」付きの option として足す／date は text にフォールバックして必ず保持する。 */
/* ═══ 介護度・認定期間の履歴（2026-09-19 管理者指示）═══
   従来は【介護度の値が変わった時だけ】変更前を残していた。介護度が同じまま期間だけ延びる
   更新認定（要介護3のまま R8.4.1〜R10.3.31 → R10.4.1〜R12.3.31）では前の期間が上書きされ、
   「いつからいつまでが要介護いくつだったか」が追えなかった。
   実測（2026-09-22・在籍33名を1人ずつ照会）: 履歴があるのは【3名・3件】だけで、
   3件とも介護度の変更によるもの（＝期間だけの更新は1件も残っていない）。
   ★入居者マスタの GAS（ファイル「コード.gs」＝ gas/master.gs）の _clh* と【同じ規則】にすること。
     片方だけ直すと、同じ操作でも1人ずつ保存したか一括編集したかで履歴が残ったり残らなかったりする。
   ★中身が同じかは【介護度・認定期間(開始/終了)・認定日の4つだけ】で見る。記録日・備考は見ない。
     見てしまうと、同じ内容の行が記録日違いでいくつも積み上がる。 */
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
/* 履歴にだけ入れた新しい期間が、今の介護度に移っていない時に、その行を返す（無ければ null）（2026-12-02 本人指示）。
   今の介護度は自動では切り替わらない。週間計画などほかのアプリは今の介護度（careLevel）だけを読むので、
   次の期間（更新認定・区分変更）を履歴の行にだけ入れたままにすると、開始日を過ぎても前の介護度で計算され、週間計画の介護度が前の介護度へ戻る。
   条件: 履歴の行の介護度が入っていて、開始が今日以前・終了が空か今日以後で、
         開始が今の認定期間(終了)より後（今の期間が終わった＝更新認定）か、今の認定期間(開始)より後（区分変更）。
   いくつも当たる時は開始がいちばん新しい行。返す ended は今の認定期間が終わっているか。書くのは人が保存した時だけ（ここは読むだけ） */
var CLH_YMD_RE=/^\d{4}-\d{2}-\d{2}$/;
function clhNextDue_(r, today){
  if(!r||!Array.isArray(r.careLevelHistory)) return null;
  var end=clhNorm_(r.careCertEnd), cst=clhNorm_(r.careCertStart), td=clhNorm_(today);
  if(!CLH_YMD_RE.test(td)) return null;
  var endOk=CLH_YMD_RE.test(end), cstOk=CLH_YMD_RE.test(cst);
  if(!endOk&&!cstOk) return null;
  var best=null, bi=-1;
  r.careLevelHistory.forEach(function(s,i){
    if(!s||typeof s!=='object') return;
    var st=clhNorm_(s.certStart), en=clhNorm_(s.certEnd);
    if(!clhNorm_(s.value)||!CLH_YMD_RE.test(st)) return;
    if(st>td) return;
    if(en&&(!CLH_YMD_RE.test(en)||en<td)) return;
    if(!((endOk&&st>end)||(cstOk&&st>cst))) return;
    if(!best||st>clhNorm_(best.certStart)){ best=s; bi=i; }
  });
  return best?{index:bi,row:best,ended:(endOk&&end<td)}:null;
}
/* 変更前の一式を1件返す（積む必要が無ければ null）。
   ★editing.careLevelHistory は【書き換えない】。書き換えると、画面に出ている履歴の行と
     配列の位置が1つずれ、保存に失敗してもう一度押した時に collectCareHist が
     別の行の値を書き込む＝自動記録が別の内容に化けて、さらに二重に積まれる
     （2026-09-19 レビュー M-4。入力欄の取り違え＝M-046 と同型）。
     保存するものだけに足せば、何度押しても結果は常に1件で同じになる。
   返さないのは3つの時だけ: 1 何も変わっていない 2 変更前が丸ごと空（残す中身が無い）
   3 同じ中身が既に履歴の先頭にある（＝1件目を作ってあっても二重にならない）。 */
function clhEntryFor_(rec){
  var before=clhOf_(editing), after=clhOf_(rec);
  if(clhSame_(before,after)) return null;
  if(clhEmpty_(before)) return null;
  var hist=Array.isArray(editing.careLevelHistory)?editing.careLevelHistory:[];
  if(hist.length&&clhSame_(hist[0],before)) return null;
  return {value:before.value, certStart:before.certStart, certEnd:before.certEnd,
          certDate:before.certDate, changedAt:todayISO(),
          changedBy:(typeof rmWho_==='function')?rmWho_():'',   /* 記録した人（2026-10-10・画面だけに出す） */
          note:(before.value!==after.value)?'区分変更（自動記録）':'更新認定（自動記録）'};
}
function isISODate(s){return /^\d{4}-\d{2}-\d{2}$/.test(String(s||''))}
function dtype(v){return (v&&!isISODate(v))?'text':'date'}
/* アレルゲン・禁食を選ぶ欄（2026-10-22 代表者の決定）。見た目は様式のチェック（.bfe）に寄せる。
   ★data-k を付けない（collectForm の汎用の回収が 'on' を拾うため）。回収は collectForm の data-algtag / data-forbtag */
function algEditHtml_(r){
  var a=algPick_(r&&r.allergenTags,ALG_ALLERGENS), f=algPick_(r&&r.forbiddenTags,algForbiddenList_());
  var ck=function(attr,p,sel){
    return '<label class="bfe"><input type="checkbox" '+attr+'="'+esc(p[0])+'"'+(sel.indexOf(p[0])>=0?' checked':'')+'>'+esc(p[1])+'</label>';
  };
  return '<div class="algtags">'+
    '<div class="bfe-h">アレルゲン</div>'+
    '<div class="bfe-body" role="group" aria-label="アレルゲン">'+
      ALG_ALLERGENS.map(function(p){ return ck('data-algtag',p,a); }).join('')+'</div>'+
    '<div class="bfe-h">禁食</div>'+
    ALG_FORBIDDEN_GROUPS.map(function(g){
      return '<div class="bfe-row"><span class="bfe-lab">'+esc(g[0])+'</span>'+
        '<span class="bfe-body" role="group" aria-label="'+esc('禁食 '+g[0])+'">'+
        g[1].map(function(p){ return ck('data-forbtag',p,f); }).join('')+'</span></div>';
    }).join('')+
    /* 画面だけの案内（2026-10-22 代表者の決定・文言は指定どおり）。紙・食形態一覧・注意の帯は自由文だけを出すため */
    '<p class="algtags-note">紙・食形態一覧・注意の帯には上の自由文だけが出ます。自由文は消さずに残してください</p>'+
  '</div>';
}
function fld(k,label,val,type,opts){
  var v=esc(val==null?'':val);
  var wide=(type==='textarea');
  if(type==='select'){
    var sv=(val==null?'':String(val));
    var known=opts.map(String).indexOf(sv)>=0;
    var extra=(sv&&!known)?'<option value="'+esc(sv)+'" selected>'+esc(sv)+'（既存値）</option>':'';
    var o='<option value=""></option>'+extra+opts.map(function(x){return'<option value="'+esc(x)+'"'+(String(val)===String(x)?' selected':'')+'>'+esc(x)+'</option>'}).join('');
    return'<div class="fld"><label>'+esc(label)+'</label><select data-k="'+k+'">'+o+'</select></div>';
  }
  if(type==='textarea')return'<div class="fld wide"><label>'+esc(label)+'</label><textarea data-k="'+k+'">'+v+'</textarea></div>';
  /* 'lines' … 1行入力（input）では改行を入れられないが、2つの医院・2人の医師を
     「1行に1件」で入れたい欄に使う（2026-08-19 指示）。保存の経路は input と同じ
     （collectForm は data-k の value を読むだけ）ので、既存データは1バイトも変わらない。
     ★入力欄を広げる（.wide）と編集画面の並びが変わるので付けない。高さだけ2行ぶん。 */
  if(type==='lines')return'<div class="fld"><label>'+esc(label)+'</label><textarea data-k="'+k+'" class="lines" rows="2">'+v+'</textarea></div>';
  if(type==='checkbox')return'<div class="fld"><label>'+esc(label)+'</label><select data-k="'+k+'"><option value=""'+(!val?' selected':'')+'>無</option><option value="1"'+(val?' selected':'')+'>有</option></select></div>';
  // ISO でない日付は text で表示（空にして消さない）
  var t=(type||'text');
  if(t==='date'&&val&&!isISODate(val))t='text';
  return'<div class="fld"><label>'+esc(label)+'</label><input data-k="'+k+'" type="'+t+'" value="'+v+'"></div>';
}
/* 編集画面の見出しの文字と入力欄を結び付ける（2026-12-23）。文字を押しても欄に入らず、読み上げで欄の名前が出なかった。
   欄は行の追加・描き直しで何度も作り直されるので、箱（editBox）の中が変わるたびに、まだ結び付いていない分だけを結ぶ。
   欄の値・data-k・保存の形には触れない。1つの見出しに入力が2つ以上ある箱は、結び先が決まらないので何もしない */
var fldLblSeq_=0;
function fldLabels_(root){
  Array.prototype.forEach.call(root.querySelectorAll('.fld>label:not([for])'),function(lb){
    if(lb.querySelector('input,select,textarea')) return;
    var cs=lb.parentNode.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),select,textarea');
    if(cs.length!==1) return;
    var c=cs[0];
    if(!c.id) c.id='rm-f-'+(++fldLblSeq_);
    lb.htmlFor=c.id;
  });
}
(function(){
  try{
    var box=document.getElementById('editBox');
    if(!box||typeof MutationObserver!=='function') return;
    fldLabels_(box);
    new MutationObserver(function(){ fldLabels_(box); }).observe(box,{childList:true,subtree:true});
  }catch(e){ try{ if(window.SUErrors&&typeof window.SUErrors.note==='function') window.SUErrors.note('見出しと欄の結び付け', String((e&&e.name)||'Error').slice(0,40), 'master:edit.labels'); }catch(_){ /* 捨ててよい: 記録できなくても編集の動きは変えない */ } }
})();
/* 2行入力の欄（.lines）を中身の行数に合わせる。入力中も追随させる。
   ★44px を下回らせない（タップ領域）。★高さを一度 auto に戻してから測る
     （前回の高さが残っていると縮まない）。 */
function fitLines(){
  var box=$('editBox'); if(!box)return;
  Array.prototype.forEach.call(box.querySelectorAll('textarea.lines'),function(t){
    if(t._lfit)return;
    t._lfit=true;
    var fit=function(){
      t.style.height='auto';
      /* ★+2 は上下の枠線ぶん（*{box-sizing:border-box} なので高さに枠線が含まれる）。
         足さないと overflow:hidden で最終行の下が2px 欠ける＝まさに見せたかった2行目が切れる。
         既存の autoGrow（支援経過）も同じ +2 を入れている。 */
      t.style.height=Math.max(t.scrollHeight + 2, 44)+'px';
    };
    t.addEventListener('input',fit);
    fit();
    /* ★画面がまだ表示されていない時に測ると scrollHeight が 0 に近く、最小の44pxで止まる。
       表示された後にもう一度測る（実測で2件目が隠れた）。 */
    setTimeout(fit,0);
  });
}
function openEdit(rec){
  editing=rec?JSON.parse(JSON.stringify(rec)):{id:null,active:true,family:[],rhythm:{}};
  /* ★楽観ロックの基準（GAS §14）。この画面を開いた時点の updatedAt を控え、保存時に同送する。
     編集中に他端末が保存していれば GAS が 'conflict' で止める（後勝ちの丸ごと上書き防止）。 */
  editBaseUpdatedAt=(rec&&rec.updatedAt)?String(rec.updatedAt):'';
  supportShowAll=false;      // 別の方を開いたら「直近1年」に戻す（前の方の展開状態を持ち越さない）
  supKeep=[];                // 同上（前の方で日付を直した記録を持ち越さない）
  if(!Array.isArray(editing.family))editing.family=[];
  if(!editing.rhythm)editing.rhythm={};
  if(!Array.isArray(editing.supportLog))editing.supportLog=[];
  if(!Array.isArray(editing.careLevelHistory))editing.careLevelHistory=[];
  if(!Array.isArray(editing.medicalSupportLog))editing.medicalSupportLog=[];
  if(!Array.isArray(editing.medsPastLog))editing.medsPastLog=[];
  if(!editing.dayUse||typeof editing.dayUse!=='object')editing.dayUse={};
  if(!editing.consents||typeof editing.consents!=='object')editing.consents={};
  if(!editing.xref||typeof editing.xref!=='object')editing.xref={};
  if(!editing.xref.vma||typeof editing.xref.vma!=='object')editing.xref.vma={};
  var r=editing;
  var levels=['','要支援1','要支援2','要介護1','要介護2','要介護3','要介護4','要介護5','自立'];
  var h='';
  h+='<div class="cd"><div class="fgroup"><h3>基本情報</h3><div class="fgrid fg-rest fg-kihon">'+
    fld('name','氏名',r.name)+fld('kana','ふりがな',r.kana)+fld('room','居室',r.room)+
    fld('gender','性別',r.gender,'select',['女','男'])+
    /* 生年月日は和暦でも打てる（2026-08-12 指示）。下の入力欄に「昭和15.1.1」等を入れると
       上の日付欄が自動で埋まる。★読み取れない文字を打っても既存の日付は消さない */
    '<div class="fld"><label for="f-birthDate">生年月日</label>'+
      '<input id="f-birthDate" data-k="birthDate" type="'+(r.birthDate&&!isISODate(r.birthDate)?'text':'date')+'" value="'+esc(r.birthDate||'')+'">'+
      '<input id="f-birthWareki" type="text" class="wareki-in" autocomplete="off" spellcheck="false"'+
        ' placeholder="和暦でも可（例 昭和15.1.1）" aria-label="生年月日を和暦で入力">'+
      '<span id="f-birthEcho" class="wareki-echo"></span>'+
    '</div>'+
    fld('careLevel','介護度',r.careLevel,'select',levels)+
    fld('careCertStart','認定期間(開始)',r.careCertStart,'date')+fld('careCertEnd','認定期間(終了)',r.careCertEnd,'date')+
    fld('copayRate','負担割合',r.copayRate,'select',['1','2','3'])+fld('welfare','生保',r.welfare,'checkbox')+
    fld('admissionDate','入居日',r.admissionDate,'date')+
    /* ★在籍状態は入居日のすぐ隣に置く（2026-08-09 管理者指示）。
       以前は「認知症自立度」の右＝18項目の最後尾にあり、探しても見つからなかった */
    fld('active','在籍状態',r.active===false?'退去':'在籍','select',['在籍','退去'])+
    fld('dischargeDate','退去日',r.dischargeDate,'date')+
    fld('deathDate','ご逝去日',r.deathDate,'date')+
    fld('height','身長(cm)',r.height,'number')+fld('weight','体重(kg)',r.weight,'number')+
    '<p class="muted" style="grid-column:1/-1;margin:-4px 0 4px;font-size:0.8125rem">体重の最新値は<b>体重管理アプリ</b>が正です。ここは移行時点の記録で、詳細画面には体重管理アプリの最新値が出ます。</p>'+
    /* 認知症自立度（dementia）は「入居者基本情報（様式）」へ移した（2026-08-12）。
       ここに残すと同じ項目の入力欄が2つになり、後から開いた方が勝つ */
    fld('adl','生活自立度',r.adl)+
  '</div></div></div>';

  // 保険・制度／連絡先
  h+='<div class="cd"><div class="fgroup"><h3>保険・制度／連絡先</h3><div class="fgrid fg-rest fg-hoken">'+
    fld('phone','電話番号（本人/居室）',r.phone)+
    fld('insuredNo','被保険者番号',r.insuredNo)+fld('insurer','保険者（市区町村）',r.insurer)+
    fld('certDate','認定日',r.certDate,'date')+
    fld('medicalInsurance','医療保険種別',r.medicalInsurance,'select',['','後期高齢者','国保','社保','その他'])+
    fld('disabilityCert','障害者手帳（種別・等級）',r.disabilityCert)+
    fld('guardianship','成年後見（類型・後見人）',r.guardianship)+
    /* 重要事項の説明の日（2026-12-17 本人指示・位置は仮置き）。記録の完成度で数える。欄を描いている時は必ず送る（空にする時は ''） */
    fld('disclosureDate','重要事項の説明の日',r.disclosureDate,'date')+
  '</div></div></div>';

  // 介護度の変更履歴（時系列・後編集可）
  h+='<div class="cd"><div class="fgroup"><h3>介護度の変更履歴</h3><div id="careHistList"></div>'+
    '<button class="btn btn-sec" id="careHistAdd" type="button">＋ 履歴を追加</button>'+
    '<p class="muted" style="margin-top:6px">介護度を変更して保存すると、変更前の値が自動で履歴に残ります（後から日付・内容の編集可）。</p></div></div>';

  // 対象アプリ（各ケアアプリに表示・記録するか）
  var curTargets=Array.isArray(r.targetApps)?r.targetApps:defaultTargetApps();
  h+='<div class="cd"><div class="fgroup"><h3>対象アプリ（チェックした人だけ各アプリに表示・記録されます）</h3><div class="fgrid">'+
    APP_TARGETS.map(function(p){
      var on=curTargets.indexOf(p[0])>=0;
      return'<label class="fld" style="flex-direction:row;align-items:center;gap:8px;cursor:pointer;border:1px solid var(--g2);border-radius:8px;padding:10px"><input type="checkbox" data-target="'+p[0]+'"'+(on?' checked':'')+' style="width:auto">'+esc(p[1])+'</label>';
    }).join('')+
  '</div><p class="muted" style="margin-top:6px">既定は全てON。対象外の人だけチェックを外してください（既存記録は削除されません）。</p></div></div>';

  /* 印刷しない欄（2026-08-17 指示）。ご家族へお渡しする紙で伏せたい欄を、この方について選ぶ。
     ★データは消さない・画面にも従来どおり出る。効くのは紙だけ
       （入居者マスタの「🖨️ 印刷」「🖨️ A4様式」／フェイスシートの印刷）。
     ★現場タブレットには届かない（安全情報しか送っていないため。設定の有無に関係なく従来どおり） */
  var curHide=printHideSet(r);
  h+='<div class="cd"><div class="fgroup"><h3>印刷しない欄（ご家族へお渡しする紙で伏せる）</h3><div class="fgrid">'+
    PRINT_SECS.map(function(p){
      var on=!!curHide[p[0]];
      return'<label class="fld" style="flex-direction:row;align-items:center;gap:8px;cursor:pointer;border:1px solid var(--g2);border-radius:8px;padding:10px;min-height:44px"><input type="checkbox" data-psec="'+p[0]+'"'+(on?' checked':'')+' style="width:auto">'+esc(p[1])+'</label>';
    }).join('')+
  '</div><p class="muted" style="margin-top:6px">チェックした欄は<b>紙に出ません</b>（画面には「🚫 この欄は印刷しません」と出ます）。支援経過は1件ごとにも選べます（下の「支援経過」欄）。</p></div></div>';

  h+='<div class="cd"><div class="fgroup"><h3>基本事項</h3><div class="fgrid">'+
    fld('dischargeTo','退去先（自宅/病院/他施設 等）',r.dischargeTo)+
  '</div>'+
    fld('preAdmission','入居前状況',r.preAdmission,'textarea')+
    fld('postDischarge','退去後状況（行き先等）',r.postDischarge,'textarea')+'</div></div>';

  h+='<div class="cd"><div class="fgroup"><h3>家族情報</h3><div id="famList"></div>'+
    '<button class="btn btn-sec" id="famAdd" type="button">＋ 家族を追加</button></div></div>';

  // 同意・確認書（有無だけでなく取扱方法の文言も入るため全て文字列）
  h+='<div class="cd"><div class="fgroup"><h3>同意・確認書</h3><div class="fgrid">'+
    CONSENT_KEYS.map(function(p){
      return'<div class="fld"><label>'+esc(p[1])+'</label><input data-consent="'+p[0]+'" value="'+esc((r.consents&&r.consents[p[0]])||'')+'"></div>';
    }).join('')+
  '</div><p class="muted" style="margin-top:6px">「有」等の記号のほか、郵便物開封・主治医薬管理は取扱方法をそのまま記入できます。</p></div></div>';

  h+='<div class="cd"><div class="fgroup"><h3>事業所</h3><div class="fgrid fg-office">'+
    fld('careOffice','居宅介護支援事業所',r.careOffice)+fld('careManager','介護支援専門員',r.careManager)+
    fld('careOfficeTel','電話番号',r.careOfficeTel)+fld('careOfficeFax','FAX番号',r.careOfficeFax)+
    fld('welfareEquip','福祉用具',r.welfareEquip)+fld('welfareEquipStaff','担当者',r.welfareEquipStaff)+fld('welfareEquipTel','電話番号',r.welfareEquipTel)+
    fld('serviceManager','サービス提供責任者',r.serviceManager)+
    fld('prevCareOffice','前の居宅介護支援事業所',r.prevCareOffice)+fld('prevCareManager','前の担当ケアマネ',r.prevCareManager)+
    /* 「デイ利用日」の入力欄は 2026-08-19 に廃止した（管理者の裁定＝案②）。
       表示は3枚の紙（A4様式・詳細画面の印刷・フェイスシート）とも週間計画から出すので、
       ここで入力しても何も変わらない＝直そうとした職員の時間を黙って溶かす欄だった。
       ★データ（dayUse）は消していない。詳細画面の「移行前の記載」に読み取り専用で出る
         （bfLegacyDayUse）。保存時の引き継ぎは collectForm を参照（外すと保存だけで消える）。
       ★利用日を直すのは【週間計画アプリ】。ここではない。 */
  '</div><h3 style="margin-top:14px">生活リズム</h3><div class="fgrid">'+
    /* 食事の時刻は施設共通の既定を最初から入れておく（2026-08-12 指示）。
       ★入っている値は上書きしない。空欄の方にだけ既定を出す */
    RHYTHM_KEYS.map(function(p){var rv=rhythmOf(r);return'<div class="fld"><label>'+esc(p[1])+'</label><input data-rhythm="'+p[0]+'" type="time" value="'+esc(rv[p[0]]||'')+'"></div>'}).join('')+
  '</div></div></div>';

  h+='<div class="cd"><div class="fgroup"><h3>医療情報</h3><div class="fgrid fg-rest fg-iryo">'+
    /* ★この4つだけ2行入力（2026-08-19 指示）。移行時に2つの医院の情報が区切りなしで
       1つの欄に入った方がおり（例: 病院名が2つ続けて入っている）、紙の上で読み分けられない。
       機械的に分ける規則は無い（医院名のどこで切れるか判定できない）ので、
       人が改行で分けられるようにした。改行は3枚の紙とも pre-wrap でそのまま出る。 */
    fld('hospital','かかりつけ病院',r.hospital,'lines')+fld('doctor','主治医',r.doctor,'lines')+
    fld('hospitalTel','電話番号',r.hospitalTel,'lines')+fld('hospitalFax','FAX番号',r.hospitalFax,'lines')+
    fld('emergencyHospital','救急搬送先（希望）',r.emergencyHospital)+fld('emergencyHospitalTel','急変時 連絡先TEL',r.emergencyHospitalTel,'tel')+
    fld('visitDay','診療曜日',r.visitDay)+
    fld('pharmacy','かかりつけ薬局',r.pharmacy)+fld('pharmacyTel','電話番号',r.pharmacyTel)+fld('pharmacyFax','FAX番号',r.pharmacyFax)+
    fld('bloodType','血液型',r.bloodType,'select',['','A','B','O','AB','不明'])+
  '</div>'+
    fld('allergy','アレルギー',r.allergy,'textarea')+
    algEditHtml_(r)+   /* アレルゲン・禁食を選ぶ欄（2026-10-22 代表者の決定）。自由文の欄は残す */
    fld('infections','感染症（B/C肝炎・結核・MRSA・疥癬 等）',r.infections,'textarea')+
    fld('medicalCare','医療処置（経管栄養/吸引/在宅酸素/ストーマ/カテーテル/インスリン/褥瘡処置 等）',r.medicalCare,'textarea')+
    /* 「治療中の病気」は様式の病名表へ、「問題行動 等」は様式の行動・心理症状へ移した（2026-08-12）。
       入力欄は無くしたが、既存の値は collectForm が引き継ぐので消えない（BF_LEGACY_KEYS） */
    fld('sideEffects','副作用・禁忌 等',r.sideEffects,'textarea')+
    fld('pastHistory','既往歴（自由記載）',r.pastHistory,'textarea')+
    fld('vaccinations','予防接種歴',r.vaccinations,'textarea')+
    fld('disclosure','告知の状況／病識',r.disclosure,'textarea')+
    /* 薬剤情報（定期）と薬備考の入力欄は「薬剤情報」欄（頓服・外用等の上）へ移した
       （2026-08-12 指示）。★入力欄は必ずどこかに1つ残す。無くすと collectForm が拾わなくなり、
         保存しただけで dataJson から消える（GAS が丸ごと置き換えるため）。 */
  '</div></div>';

  // 入居者基本情報（外部様式）
  h+=bfEditHtml(r);

  /* 薬剤情報（2026-08-12 指示で「服薬管理」から改名）。
     管理方法・服薬介助度は様式の4段階へ移し、薬剤情報（定期）・薬備考をここへ移した。 */
  h+='<div class="cd"><div class="fgroup"><h3>薬剤情報</h3><div class="fgrid">'+
    fld('formAdjust','剤形配慮',r.formAdjust,'select',['','なし','粉砕','簡易懸濁','OD錠','脱カプセル'])+
    fld('medRefusal','服薬拒否',r.medRefusal,'select',['','なし','時々あり','あり'])+
  '</div>'+
    /* 医療情報から移設（2026-08-12 指示）。頓服・外用等のすぐ上に置く */
    /* 定期薬の入力パネル（2026-10-01）。欄のすぐ上に置く。欄そのもの（ラベル・data-k・並び）は変えない */
    mpkPanelHtml_()+
    fld('medsRegular','薬剤情報（定期）',r.medsRegular,'textarea')+
    fld('medsNotes','薬備考',r.medsNotes,'textarea')+
    fld('medsPrn','頓服・外用等（使用条件を含めて記入）',r.medsPrn,'textarea')+
    fld('highRiskMeds','注意を要する薬剤（向精神薬/抗凝固薬/麻薬 等）',r.highRiskMeds,'textarea')+'</div></div>';

  // 過去の臨時薬（日付付きの時系列記録）
  h+='<div class="cd"><div class="fgroup"><h3>過去の臨時薬</h3><div id="medsPastList"></div>'+
    '<button class="btn btn-sec" id="medsPastAdd" type="button">＋ 臨時薬を追加</button></div></div>';

  /* ADL（様式に無い項目だけ残す）。移動・排泄・入浴・障害高齢者自立度は様式へ移した（2026-08-12） */
  h+='<div class="cd"><div class="fgroup"><h3>ADL（様式に無い項目）</h3><div class="fgrid">'+
    fld('transfer','移乗',r.transfer,'select',['','自立','見守り','一部介助','全介助'])+
    fld('dress','更衣・整容',r.dress,'select',['','自立','一部介助','全介助'])+
    fld('swallow','嚥下',r.swallow,'select',['','問題なし','むせあり','要注意','嚥下障害'])+
    fld('water','水分摂取／制限',r.water)+
    fld('vision','視力（眼鏡）',r.vision)+fld('hearing','聴力（補聴器）',r.hearing)+
  '</div>'+fld('pressureUlcer','褥瘡（有無・部位）',r.pressureUlcer,'textarea')+'</div></div>';

  // 認知・精神
  h+='<div class="cd"><div class="fgroup"><h3>認知・精神</h3><div class="fgrid fg-rest fg-shu">'+
    fld('dementiaType','認知症の種類',r.dementiaType,'select',['','アルツハイマー型','レビー小体型','脳血管性','前頭側頭型','混合型','その他'])+
    fld('cogScore','HDS-R／MMSE 等',r.cogScore)+
  '</div>'+
    fld('careHints','対応のコツ・なだめ方（最重要）',r.careHints,'textarea')+
    fld('psychHistory','精神疾患の既往／通院',r.psychHistory,'textarea')+
  '</div></div>';

  // コミュニケーション
  h+='<div class="cd"><div class="fgroup"><h3>コミュニケーション</h3><div class="fgrid fg-rest fg-komyu">'+
    fld('preferredName','呼ばれたい呼称・愛称',r.preferredName)+
    fld('commMethod','主な意思疎通手段',r.commMethod,'select',['','言語','筆談','ジェスチャー','視線','その他'])+
  /* 留意点（commNotes）は様式の「配慮の内容」へ移した（2026-08-12）。ここには置かない */
  '</div></div></div>';

  // 食事（食事形態・義歯）
  h+='<div class="cd"><div class="fgroup"><h3>食事</h3><div class="fgrid fg-rest fg-shoku">'+
    fld('mealStaple','主食',r.mealStaple)+fld('mealSide','副食',r.mealSide)+
    /* 副食の入力の手助け（2026-10-17 第3弾）。押すと先頭の形態の語だけを入れ替える＝後ろの備考はそのまま。
       保存の形（自由文1つ）は変えない。4区分のどれにも当たらない時・空欄の時は、配布用の一覧でどう出るかを知らせる */
    '<div class="fld full mside-aid"><span class="msa-l">副食の形態：</span>'+
      ['常食','一口大','刻み','ミキサー'].map(function(w){ return '<button type="button" class="msa-b" data-mside="'+w+'">'+w+'</button>'; }).join('')+
      '<span class="msa-warn" id="msaWarn" role="status" aria-live="polite"></span></div>'+
    fld('mealForm','食形態',r.mealForm,'select',['','常食','軟菜','きざみ','極きざみ','ミキサー','ペースト','ゼリー'])+
    fld('thickener','とろみ',r.thickener,'select',['','なし','薄め','中間','濃いめ'])+
  /* 義歯（denture）は様式の「口腔清潔」へ移した（2026-08-12）。同じキーの入力欄を2つ作らない */
  '</div>'+fld('mealNote','備考',r.mealNote,'textarea')+'</div></div>';

  // 嗜好・本人らしさ
  h+='<div class="cd"><div class="fgroup"><h3>嗜好・本人らしさ</h3><div class="fgrid fg-rest fg-shiko">'+
    fld('personality','性格・気質',r.personality)+fld('hobby','趣味・特技',r.hobby)+
    fld('smoking','喫煙',r.smoking,'select',['','なし','あり','過去喫煙'])+
    fld('drinking','飲酒',r.drinking,'select',['','なし','あり','時々'])+
  '</div>'+
    fld('foodPref','好きな／嫌いな食べ物',r.foodPref,'textarea')+
    fld('lifePrefs','こだわり・大切な習慣',r.lifePrefs,'textarea')+
  '</div></div>';

  // 生活歴
  h+='<div class="cd"><div class="fgroup"><h3>生活歴</h3>'+
    fld('lifeHistory','生育歴・職歴・暮らしぶり',r.lifeHistory,'textarea')+
    fld('values','価値観・人生で大切にしてきたこと・誇り',r.values,'textarea')+'</div></div>';

  // 意向・ACP
  h+='<div class="cd"><div class="fgroup"><h3>意向・人生会議（ACP）</h3>'+
    fld('complaint','主訴（困りごと）',r.complaint,'textarea')+
    fld('wishSelf','本人の意向・希望',r.wishSelf,'textarea')+
    fld('wishFamily','家族の意向・希望',r.wishFamily,'textarea')+
    fld('goal','生活目標・ニーズ',r.goal,'textarea')+
    '<div class="fgrid">'+fld('dnar','DNAR',r.dnar,'select',['','未確認','DNAR（蘇生不要）','フルコード（蘇生希望）'])+'</div>'+
    fld('acp','看取り・終末期の意向（ACP／事前指示）',r.acp,'textarea')+
    fld('strengths','本人の強み（ストレングス）',r.strengths,'textarea')+'</div></div>';

  // 支援経過（日付付きの時系列記録）
  //   2026-08-17 指示: ①これまでの記録を全部読める一覧を上に置く ②入力行は既定で直近1年ぶん
  //   （それ以前は下のボタンで展開）③入力欄は中身の長さに合わせて伸びる
  h+='<div class="cd"><div class="fgroup"><h3 class="h3-inline">支援経過</h3>'+
    /* 見出しの右にも同じボタンを置く（2026-08-19 指示）。記録が多い方だと入力行が
       画面の下まで続くため、上からでも足せるようにする */
    '<button class="btn btn-sec h3-btn" id="supportAddTop" type="button">＋ 経過を追加</button>'+
    '<div id="supportRO"></div><div id="supportList"></div>'+
    '<div class="row-btns"><div id="supportMore"></div>'+
    '<button class="btn btn-sec" id="supportAdd" type="button">＋ 経過を追加</button></div></div></div>';

  // 支援経過（自由記載）（2026-12-08 本人指示）。日付も型も無い1つの空欄に、何でも自由に書ける。書いた文は改行・字下げのまま残す（collectForm）
  h+='<div class="cd"><div class="fgroup"><h3>支援経過（自由記載）</h3>'+
    '<div class="fld wide"><label for="supportFreeTa">自由に記載できます（日付・書き方の決まりはありません）</label>'+
    /* ★開始タグの直後に改行を1つ置く。HTML は textarea の頭の改行を1つ捨てるので、置かないと1行目を空けた文が開くたびに1行ずつ詰まる（反証レビュー 2026-12-08）。
       長さは SFREE_MAX まで（1人の記録は1セルに入るため・定期薬の MEDS_MAX_LEN と同じ作法） */
    '<textarea data-k="supportFree" id="supportFreeTa" class="sfree-ta" maxlength="'+SFREE_MAX+'">\n'+esc(r.supportFree==null?'':r.supportFree)+'</textarea></div>'+
    '<p class="muted" style="margin-top:6px">'+SFREE_MAX+'字まで書けます。紙に出すかどうかは、上の「印刷しない欄」で選べます。</p></div></div>';

  // 医療支援経過（訪問診療の受け皿）。2026-10-19 から訪問診療アプリが保存のたびに自動で入れる（代表者の判断: 医療支援経過に全文）。
  //   入れるのは入居者マスタGASの setMedLog（med-log-link.gs）。source='vma' の記録は読み取り専用で、直すのは訪問診療アプリ側。
  //   この画面を開いたまま保存しても、GAS の saveResident が source='vma' の記録はシートにある方を残す（_medLogKeepVma_）。
  h+='<div class="cd"><div class="fgroup"><h3>医療支援経過（訪問診療）</h3><div id="medLogList"></div>'+
    '<button class="btn btn-sec" id="medLogAdd" type="button">＋ 診察記録を追加</button>'+
    '<p class="muted" style="margin-top:6px">訪問診療アプリで診察記録を保存すると、診察日の日付でここに自動で入ります（「訪問診療より取込」の印）。その記録はここでは直せません。直す時は訪問診療アプリで直して保存し直してください。</p></div></div>';

  // 訪問診療連携キー（2026-08-02 改訂）
  //   実際の突合キーは「入居者ID（このレコードの id）」に一本化されている。訪問診療アプリは
  //   getRoster の masterId（＝この id）を patients.master_id に入れて突合しており（index.php の
  //   vmMapMasterRecord / api.php の import_patients・import_daycare は master_id しか見ない）、
  //   下段の xref.vma.patientId を読むコードは care-tools・訪問診療アプリの双方に1つも無い。
  //   旧文言は「ここに入れると自動連携の鍵になります」と書いており、事実と食い違っていた。
  //   ★入力欄と保存済みの値はそのまま残す（原則1・原則4）。消さずに、効かない旨だけを明示する。
  h+='<div class="cd"><div class="fgroup"><h3>訪問診療連携キー</h3><div class="fgrid">'+
    '<div class="fld"><label>入居者ID（実際に使われる鍵・自動）</label><input type="text" value="'+esc(r.id)+'" readonly aria-readonly="true" style="background:var(--g0)"></div>'+
    '<div class="fld"><label>訪問診療 患者ID（xref.vma・現在は未使用）</label><input data-xref-vma-pid type="text" value="'+esc((r.xref&&r.xref.vma&&r.xref.vma.patientId)||'')+'"></div>'+
  '</div><p class="muted" style="margin-top:6px">訪問診療アプリは上段の<b>入居者ID</b>で自動的に突合します（手入力は不要です）。下段の「訪問診療 患者ID」は<b>現在どのアプリからも参照されていません</b>。入力済みの値はそのまま保存し続けますが、入れても連携先は変わりません。</p></div></div>';

  $('editBox').innerHTML=h;
  renderFamRows();
  renderSupportRows();
  renderCareHistRows();
  renderMedLogRows();
  renderMedsPastRows();
  mpkInit_();
  $('medsPastAdd').addEventListener('click',function(){collectMedsPast();editing.medsPastLog.unshift({date:todayISO(),text:''});renderMedsPastRows()});
  $('famAdd').addEventListener('click',function(){editing.family.push({name:'',relation:'',role:'',address:'',phone:'',emergency:false,kp:false,contactOrder:'',contactTime:'',contactMethod:''});collectFam();renderFamRows()});
  /* 上下2つの「＋ 経過を追加」は同じ動き。★足した行へ移動する＝上のボタンから押した時に
     「何も起きなかった」と見えるのを防ぐ（入力行は画面のずっと下にある） */
  var supAdd=function(){
    collectSupport();
    editing.supportLog.unshift({date:todayISO(),text:''});
    renderSupportRows();
    /* ★足した行は日付順に並べ直した位置へ入る（いちばん上とは限らない）。
       unshift した直後なので元の位置は 0＝data-si="0" の行を名指しで探す。
       画面の先頭の行を掴むと、別の日の記録へカーソルが載る。 */
    var nrow=$('supportList')?$('supportList').querySelector('.fam-row[data-si="0"]'):null;
    var t=nrow?nrow.querySelector('textarea,input'):null;
    if(t){ try{ t.scrollIntoView({block:'center',behavior:'auto'}); t.focus(); }catch(e){} }
  };
  $('supportAdd').addEventListener('click',supAdd);
  $('supportAddTop').addEventListener('click',supAdd);
  $('careHistAdd').addEventListener('click',function(){collectCareHist();editing.careLevelHistory.unshift({value:r.careLevel||'',certStart:'',certEnd:'',certDate:'',changedAt:todayISO(),changedBy:(typeof rmWho_==='function')?rmWho_():'',note:''});renderCareHistRows()});
  $('medLogAdd').addEventListener('click',function(){collectMedLog();editing.medicalSupportLog.unshift({date:todayISO(),text:'',source:'manual',srcId:'',doctor:'',clinic:''});renderMedLogRows()});
  /* 病名の行を1行足す。既に入力された行は触らない（作り直すと入力中の文字が消える）。
     行を消すボタンは作らない＝3つとも空にすれば保存時に落ちる（誤削除の入口を作らない） */
  /* 生年月日：和暦入力欄 ⇄ 日付欄。読めた時だけ日付欄を書き換える（読めない入力で既存値を消さない） */
  (function(){
    var d=$('f-birthDate'), w=$('f-birthWareki'), echo=$('f-birthEcho');
    if(!d||!w||!echo) return;
    function paint(){
      var jp=fmtWarekiJp(d.value);
      echo.textContent = jp ? ('＝ '+jp) : '';
    }
    w.addEventListener('input',function(){
      var raw=w.value.trim();
      if(!raw){ echo.textContent=''; paint(); return; }
      var iso=parseAnyDate(raw);
      if(iso){
        if(d.type!=='date') d.type='date';
        d.value=iso; w.setCustomValidity(''); paint();
      }else{
        echo.textContent='（まだ読み取れません）';
      }
    });
    d.addEventListener('change',paint);
    paint();
  })();
  (function(){   /* 副食の入力の手助け（2026-10-17 第3弾） */
    var inp=$('editBox').querySelector('[data-k="mealSide"]'), warn=$('msaWarn');
    if(!inp) return;
    var paint=function(){
      if(!warn) return;
      var c=mfCat_(inp.value);
      warn.textContent = c==='none' ? '空欄です（配布用の食形態一覧では「未設定」に出ます）'
        : c==='other' ? '常食・一口大・刻み・ミキサーのどれの語も入っていません（配布用の一覧では「その他」に出ます）' : '';
    };
    Array.prototype.forEach.call($('editBox').querySelectorAll('.msa-b'),function(b){
      b.addEventListener('click',function(){
        var rest=String(inp.value||'').replace(/^[\s　]*(常食|一口大|1口大|１口大|刻み食|刻み|きざみ|ミキサー食|ミキサー)[\s　、,，]*/,'');
        inp.value=this.getAttribute('data-mside')+(rest?'　'+rest:'');
        try{ inp.dispatchEvent(new Event('input',{bubbles:true})); }catch(e){}
        paint();
      });
    });
    inp.addEventListener('input',paint);
    paint();
  })();
  $('bfDisAdd').addEventListener('click',function(){
    var box=$('bfDisList'), n=box.querySelectorAll('.bfe-row').length;
    if(n>=BF_MAX_DISEASES){ toast('既往歴は'+BF_MAX_DISEASES+'行までです'); return; }
    box.insertAdjacentHTML('beforeend',bfDisRowsEdit([{}],n));
  });
  showScreen('edit');
  /* ★画面に出してから組み立てる。非表示のうちは高さ（scrollHeight）が0になり、
     支援経過の入力欄を中身に合わせて伸ばせない（見た目は56pxのままになる） */
  buildEditTabs();
  growAllSupport();
  editSnapTake_();   /* 開いた時点の入力欄の中身を控える（未保存の変更の判定に使う・2026-10-16） */
  /* ★fitLines も画面に出してから呼ぶ（growAllSupport と同じ理由・2026-08-20 レビュー指摘で移動）。
     非表示のうちは scrollHeight が 0 に近く、最小の44pxで止まって2件目が隠れる。
     関数の中に setTimeout の保険も残してあるが、作法をこちらへ揃える。 */
  fitLines();
  sfreeGrowInit_();
}
/* 支援経過（自由記載）の入力欄を中身に合わせて伸ばす（2026-12-08）。空でも書きやすい広さ（240px）は残す。画面に出してから呼ぶ（growAllSupport と同じ理由） */
function sfreeGrowInit_(){
  var ta=$('supportFreeTa'); if(!ta) return;
  var g=function(){ ta.style.height='auto'; ta.style.height=Math.max(240,(ta.scrollHeight||0)+2)+'px'; };
  g(); ta.addEventListener('input',g);
}
/* ══ 編集画面の見出しタブ（2026-08-17 指示）══
   フォームの見出し（.fgroup > h3）からタブを作り、押すとその欄へジャンプする。
   ★openEdit 本体（23枚のカード）には一切手を入れない後処理方式。カードを増減しても
     タブは自動で追従する（＝見出しとタブが食い違わない）。
   ★表示の切替ではないので、入力中の値は失われない。 */
function hdrH(){ var e=document.querySelector('.hdr'); return e?e.offsetHeight:52 }
/* 編集画面のボタン帯の高さ（タブ帯を貼り付ける位置に使う）。
   ★ボタンが折り返して2行になる端末があるので実測する。取れない時は1行ぶんの60px */
function editBarH(){
  var e=document.querySelector('#sc-edit .detail-actions');
  var v=e?Math.round(e.getBoundingClientRect().height):0;
  return v>0?v:60;
}
function buildEditTabs(){
  var bar=$('editTabs'), box=$('editBox');
  if(!bar||!box)return;
  /* タブ帯はヘッダーの直下に貼り付ける。ヘッダーの高さは端末幅で変わるので実測して渡す */
  document.documentElement.style.setProperty('--hdr-h',hdrH()+'px');
  document.documentElement.style.setProperty('--eact-h',editBarH()+'px');
  var hs=box.querySelectorAll('.fgroup>h3');
  if(!hs.length){bar.hidden=true;bar.innerHTML='';return}
  var html='';
  Array.prototype.forEach.call(hs,function(h3,i){
    /* ★行き先は「その見出しが始める区画」。カードに見出しが1つならカード、
         2つ以上あるならその見出しそのものにする。
       ★以前はいつでもカードに id を付けていたため、【1枚のカードに見出しが2つある場合に
         後の見出しが id を上書きし、前のタブが行き先を失って押しても何も起きなかった】。
         実際「事業所」タブがそうなっていた（同じカードに「生活リズム」がある）。
         行き先が消えるとタブの現在地表示（markEditTab）も光らなくなる。
         2026-09-08 管理者指摘。 */
    var card=h3.closest?h3.closest('.cd'):null;
    var only=!!(card&&card.querySelectorAll('.fgroup>h3').length===1);
    var target=(card&&only)?card:h3;
    target.id='ecd-'+i;
    /* タブの文字は見出しの先頭部分だけにする（「対象アプリ（チェックした人だけ…）」のような
       長い見出しがそのまま並ぶと、タブ帯が本文より高くなる）。全文は title で読める */
    var full=(h3.textContent||'').trim();
    var short=full.split(/[（(]/)[0].trim()||full;
    html+='<button type="button" class="etab" data-go="ecd-'+i+'" title="'+esc(full)+'">'+esc(short)+'</button>';
  });
  bar.innerHTML=html;
  bar.hidden=false;
  Array.prototype.forEach.call(bar.querySelectorAll('.etab'),function(b){
    b.addEventListener('click',function(){ gotoEditSec(this.getAttribute('data-go')) });
  });
  markEditTab();
}
/* ヘッダーとタブ帯のぶんだけ上に余白を取ってスクロールする（見出しが帯の下に隠れないように）。
   ★編集画面は縦に1万px を超えることがある（実測）。遠い欄へ滑らかに動かすと、長く流れ続けて
     「どこへ行くのか分からない」ので、離れている時は瞬時に飛ぶ。
   ★動きを減らす設定（prefers-reduced-motion）を尊重する（規約）。 */
function gotoEditSec(id){
  var el=$(id), bar=$('editTabs');
  if(!el)return;
  var off=hdrH()+(bar?bar.offsetHeight:0)+8;
  var y=el.getBoundingClientRect().top+window.pageYOffset-off;
  if(y<0)y=0;
  var reduce=!!(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var far=Math.abs(y-window.pageYOffset)>1200;
  window.scrollTo({top:y,behavior:(reduce||far)?'auto':'smooth'});
  markEditTab();
}
/* いま画面のどの欄にいるかをタブに反映する（現在地の明示・HIG「深さ」） */
function markEditTab(){
  var bar=$('editTabs'); if(!bar||bar.hidden)return;
  var tabs=bar.querySelectorAll('.etab'), cur=null;
  var line=hdrH()+bar.offsetHeight+16;
  Array.prototype.forEach.call(tabs,function(b){
    var el=$(b.getAttribute('data-go'));
    if(el&&el.getBoundingClientRect().top<=line) cur=b;
  });
  /* いちばん上（まだどの見出しも越えていない）なら先頭の欄を現在地にする。
     ★これが無いと、編集画面を開いた直後はどのタブも光らず「現在地が分からない」 */
  if(!cur&&tabs.length) cur=tabs[0];
  /* 現在地は色だけで伝えない（読み上げにも渡す。色覚特性への配慮＝介護現場要件4） */
  Array.prototype.forEach.call(tabs,function(b){
    b.classList.toggle('on',b===cur);
    if(b===cur)b.setAttribute('aria-current','true'); else b.removeAttribute('aria-current');
  });
  if(cur&&cur.offsetTop!=null){
    /* タブ帯が2行を超えて隠れている時は、選択中のタブを見える位置へ寄せる */
    var top=cur.offsetTop, bot=top+cur.offsetHeight;
    if(top<bar.scrollTop||bot>bar.scrollTop+bar.clientHeight) bar.scrollTop=top-4;
  }
}
/* ══ 支援経過（編集画面）══ 2026-08-17 指示で3点を変更した
   ①入力行は既定で直近1年ぶんだけ（それ以前はボタンで展開）
   ②入力欄は中身の長さに合わせて伸ばす（全文が見える）
   ③これまでの記録を読むだけの一覧を上に出す（折りたたみ・新しい順・全件）
   ★畳んだ行も editing.supportLog にそのまま残る。collectSupport は【画面に出ている行だけ】を
     書き戻す方式なので、出していない行は元の値のまま保存される（原則4・消さない）。
   ★行の data-si には【元の配列の位置】を入れること。絞り込み後の連番を入れると、
     保存・削除・印刷除外が別の日の記録に当たる（表示と書き込み対象のずれ＝§6-⑨ と同型）。 */
var supportShowAll=false;
var SUP_RECENT_DAYS=366;        // 「直近1年」。うるう年ぶん1日多く見る
function supIsRecent(s){
  var p=parseIsoDate(String((s&&s.date)||'').slice(0,10));
  if(!p)return true;            // 日付が無い・読めない記録は常に出す（隠れて編集できなくなるのを防ぐ）
  var now=new Date();
  var today=new Date(now.getFullYear(),now.getMonth(),now.getDate());
  return (today-new Date(p.y,p.m-1,p.d))/86400000 <= SUP_RECENT_DAYS;   // 未来日付も「直近」に含める
}
function autoGrow(ta){
  if(!ta)return;
  ta.style.height='auto';
  var need=ta.scrollHeight;
  ta.style.height=Math.max(56,need?need+2:56)+'px';
  ta._supAuto=ta.style.height; ta._supHand=0;   /* 自動で決めた高さを控える（手で広げた欄と見分ける・下の supFit_） */
}
function growAllSupport(){
  var box=$('supportList'); if(!box)return;
  Array.prototype.forEach.call(box.querySelectorAll('.slog-ta'),autoGrow);
}
/* 幅が変わった時（スマホを横に向けた時など）も、支援経過の内容の欄の高さを合わせ直す（2026-12-28）。欄の幅が段の折り返しで変わり、下の行が隠れるため。
   ★スマホの幅（640px 以下）から・へ変わる時だけ。広い幅どうしでは何もしない（PC の動きは前のまま）。高さだけの変化（文字の盤・上下の帯の出入り）でも何もしない */
var supMq_=window.matchMedia?window.matchMedia('(max-width:640px)'):{matches:false};
var supW_=window.innerWidth, supNarrow_=!!supMq_.matches, supPrinting_=false, supTimer_=0, supBack_=null;
function supShown_(){ var b=$('supportList'); return !!(b&&b.getClientRects().length); }
/* 幅が変わった時の測り直し。手で広げた欄（今の高さが、最後に自動で決めた高さと違う）は、中身が収まる間は手の高さを保つ */
function supFit_(ta){
  var hand=ta.style.height===ta._supAuto?(ta._supHand||0):(parseFloat(ta.style.height)||0);
  autoGrow(ta);
  if(hand>(parseFloat(ta.style.height)||0)) ta.style.height=hand+'px';
  ta._supHand=hand; ta._supAuto=ta.style.height;
}
function supEach_(fn){ var b=$('supportList'); if(b) Array.prototype.forEach.call(b.querySelectorAll('.slog-ta'),fn); }
window.addEventListener('resize',function(){
  if(supPrinting_||window.innerWidth===supW_) return;
  var was=supNarrow_; supW_=window.innerWidth; supNarrow_=!!supMq_.matches;
  if((was||supNarrow_)&&supShown_()) supEach_(supFit_);
});
/* スマホからの紙: 紙の字は画面より大きくなる事があり（基準の字を大きくした端末）、広がった欄で決めた低い高さのままだと下の行が切れる。
   紙に入る直前だけ、段を折り返す前の細い欄（枠と余白 18px・日付の欄 160px・間 6px を引いた幅）で測った高さにする＝紙は折り返す前と同じ。
   刷り終えたら（取り消した時も）、刷る前の高さと見ていた所へ戻す */
window.addEventListener('beforeprint',function(){
  if(supPrinting_) supPrintEnd_(false);   /* 前の回の終わりの合図が来ないまま、もう一度刷る時 */
  if(!supNarrow_||!supShown_()) return;
  var w=Math.max(40,$('supportList').clientWidth-184); supPrinting_=true;
  supBack_={x:window.pageXOffset,y:window.pageYOffset,w:window.innerWidth};
  supEach_(function(ta){
    var h=ta.style.height, ow=ta.style.width, hand=h===ta._supAuto?(ta._supHand||0):(parseFloat(h)||0);
    ta.style.width=w+'px'; autoGrow(ta); ta.style.width=ow;
    if(hand>(parseFloat(ta.style.height)||0)) ta.style.height=hand+'px';
    ta._supPrn={from:h,auto:ta._supAuto,hand:ta._supHand,to:ta.style.height};
  });
  clearTimeout(supTimer_);   /* 前の回の保険が、この回の途中で働かないように */
  supTimer_=setTimeout(function(){ supPrintEnd_(false); },60000);   /* 保険: afterprint が来ない端末でも戻す */
});
/* toBack＝刷る前に見ていた所へ戻す。終わりの合図が来ない時（保険）は、もう別の所を見ているかもしれないので、今見ている行を動かさない */
function supPrintEnd_(toBack){
  if(!supPrinting_) return;
  clearTimeout(supTimer_); supPrinting_=false; supNarrow_=!!supMq_.matches; supW_=window.innerWidth;
  var b=supBack_, moved=!b||b.w!==supW_, box=$('supportList'), at=null, was=0;
  if(box&&(!toBack||moved)&&supShown_()){   /* 目印: 上の端が画面に入っている行 → 無ければ画面にかかっている行 → 一覧を過ぎていれば一覧の下の端 */
    var rows=Array.prototype.slice.call(box.children), y=function(e){ return e.getBoundingClientRect(); };
    var row=rows.filter(function(e){ return y(e).top>=0&&y(e).top<window.innerHeight; })[0]||rows.filter(function(e){ return y(e).top<0&&y(e).bottom>0; })[0];
    if(row) at=function(){ return y(row).top; }; else if(y(box).bottom<=0) at=function(){ return y(box).bottom; };
    if(at) was=at();
  }
  supEach_(function(ta){
    var m=ta._supPrn; ta._supPrn=null;
    if(!m||ta.style.height!==m.to) return;   /* 刷っている間に打ち直した欄・描き直した欄は、もう合っている */
    ta.style.height=m.from; ta._supAuto=m.auto; ta._supHand=m.hand;
    if(moved&&supShown_()) supFit_(ta);
  });
  if(toBack&&!moved) window.scrollTo(b.x,b.y);
  else if(at) window.scrollBy(0,at()-was);
}
window.addEventListener('afterprint',function(){ supPrintEnd_(true); });
/* ── 日付の順に並べて描く（2026-09-17 管理者指示）──
   過去の日付をあとから足すと、追加した順のまま離れた場所に残り、前後の日付とつながらない。
   ★並べ替えるのは【描く順】だけ。editing.supportLog の並びは1件も動かさない
     （行の data-si は元の位置のまま＝保存・削除・印刷除外の当たり先がずれない。上の★印と同じ理由）。
   ★新しい順（上が最新）。同じ日付は元の並びを保つ＝描き直すたびに順が揺れない。
   ★比べ方は【詳細画面・印刷・A4様式と逐語同一】にする（localeCompare の降順）。
     ここだけ自前の数値化にすると、ISO でない日付（「平成30年4月1日」等）で上下が逆になり、
     同じ記録が直す画面と刷る紙で別の場所に出る（2026-09-17 レビュー指摘）。
     ISO と空文字ではどちらの規則でも結果は同じ＝日付が空・読めない記録は末尾に来る
     （移行時に日付を確定できなかった記録。migrate.gs の _splitLog は date:'' のまま残す）。 */
function supOrder_(all){
  var idx=[]; for(var i=0;i<all.length;i++) idx.push(i);
  idx.sort(function(a,b){
    var x=String((all[a]&&all[a].date)||''), y=String((all[b]&&all[b].date)||'');
    if(x!==y) return y.localeCompare(x);   /* 新しい順（詳細画面・印刷と同じ式） */
    return a-b;                            /* 同じ日付は元の並び（安定）*/
  });
  return idx;
}
/* この編集画面で日付を直した記録。1年より前の日付に直しても画面から消さない
   （消えると「直したら記録が無くなった」と見え、打ち直しを招く）。
   ★覚えるのは配列の要素そのもの＝参照で見分ける。位置（添字）で覚えると、
     行の追加・削除でずれて【別の記録】を指す（§6-⑨ と同型）。 */
var supKeep=[];
function supShownIdx_(){
  var all=editing.supportLog, out=[];
  supOrder_(all).forEach(function(i){
    var s=all[i];
    if(supportShowAll||supIsRecent(s)||supKeep.indexOf(s)>=0) out.push(i);
  });
  return out;
}
function renderSupportRows(){
  var box=$('supportList');if(!box)return;
  var all=editing.supportLog, h='', order=supShownIdx_();
  order.forEach(function(i){
    var s=all[i];
    h+='<div class="fam-row" data-si="'+i+'" style="grid-template-columns:160px 1fr">'+
      '<div class="fld"><label>日付</label><input data-sk="date" type="'+dtype(s.date)+'" value="'+esc(s.date||'')+'"></div>'+
      '<div class="fld"><label>内容</label><textarea data-sk="text" class="slog-ta" style="min-height:56px">'+esc(s.text||'')+'</textarea></div>'+
      '<label class="rowchk" style="grid-column:1/-1"><input type="checkbox" data-shide="1"'+(s.hide?' checked':'')+'>🚫 この記録は印刷しない</label>'+
      '<button class="fam-del" type="button" data-sdel="'+i+'" style="grid-column:1/-1">削除</button>'+
    '</div>';
  });
  box.innerHTML=h;
  Array.prototype.forEach.call(box.querySelectorAll('.slog-ta'),function(ta){
    autoGrow(ta);
    ta.addEventListener('input',function(){autoGrow(this)});
  });
  Array.prototype.forEach.call(box.querySelectorAll('[data-sdel]'),function(b){b.addEventListener('click',function(){collectSupport();editing.supportLog.splice(parseInt(this.getAttribute('data-sdel')),1);renderSupportRows()})});
  /* 日付を入れ直したら、その場で正しい位置へ移す（＝次に開いた時に順が崩れていない）。
     ★引き金は focusout（日付欄から離れた時）。★change は使えない。
       <input type="date"> は【打鍵1つごとに】change を出し、途中の値に空文字や別の日付が混じる。
       実測（2026-09-17・Chrome 実機／月の欄から 2,0,2,4 と打鍵）:
         change 4回 → "2026-02-17" → "" → "2026-02-02" → "2026-02-24"／focusout は1回だけ。
       change で描き直すと、入力欄が打鍵の途中で消えて残りの打鍵が本文欄へ流れ込み、
       壊れた日付（0002-09-17 等）と混ざった本文がそのまま保存される（M-046 と同型）。
     ★描き直すのは【並びか顔ぶれが実際に変わる時だけ】。
     ★描き直したら、職員が向かおうとしていた欄（relatedTarget）へ戻す。戻さないと、
       別の行を押した指が「押した瞬間に消えた欄」を押したことになる。 */
  Array.prototype.forEach.call(box.querySelectorAll('[data-sk="date"]'),function(inp){
    var was=null;
    inp.addEventListener('focusin',function(){ was=this.value; });
    inp.addEventListener('focusout',function(e){
      if(was!==null&&was===this.value) return;            /* 通り過ぎただけ（値は変わっていない） */
      var row=this.closest?this.closest('.fam-row'):(this.parentNode&&this.parentNode.parentNode);
      var si=row?row.getAttribute('data-si'):null;
      /* 次に向かった欄。描き直した後、同じ記録の同じ欄へ戻すために控える */
      var rt=e&&e.relatedTarget, rtRow=(rt&&rt.closest)?rt.closest('.fam-row'):null;
      var rtSi=rtRow?rtRow.getAttribute('data-si'):null, rtSk=rt?rt.getAttribute('data-sk'):null;
      collectSupport();
      var rec=(si==null)?null:all[parseInt(si,10)];
      if(rec&&supKeep.indexOf(rec)<0) supKeep.push(rec);   /* 1年より前に直しても消さない */
      if(supShownIdx_().join(',')===order.join(',')) return;
      renderSupportRows();
      var back=(rtSi!=null&&rtSk)?box.querySelector('.fam-row[data-si="'+rtSi+'"] [data-sk="'+rtSk+'"]'):null;
      if(back){ try{ back.focus(); }catch(e2){} return; }
      /* 行き先が分からない時は、動いた行を見える位置に出すだけ（勝手にカーソルを奪わない） */
      var moved=(si==null)?null:box.querySelector('.fam-row[data-si="'+si+'"]');
      if(moved){ try{ moved.scrollIntoView({block:'center',behavior:'auto'}); }catch(e2){} }
    });
  });
  renderSupportMore(all.length-order.length);
  renderSupportRO();
}
/* 「以前の記録も編集する」／「直近1年だけに戻す」。★切り替える前に必ず collectSupport()
   （入力中の内容を editing へ戻してから描き直す＝打ちかけの文字を捨てない） */
function renderSupportMore(hiddenCount){
  var box=$('supportMore'); if(!box)return;
  if(supportShowAll){
    box.innerHTML='<button class="btn btn-sec" id="supportLess" type="button">直近1年だけ表示に戻す</button>';
    $('supportLess').addEventListener('click',function(){collectSupport();supportShowAll=false;renderSupportRows()});
  }else if(hiddenCount>0){
    box.innerHTML='<button class="btn btn-sec" id="supportMoreBtn" type="button">以前の記録も編集する（'+hiddenCount+'件）</button>';
    $('supportMoreBtn').addEventListener('click',function(){collectSupport();supportShowAll=true;renderSupportRows()});
  }else box.innerHTML='';
}
/* これまでの記録を通しで読むための一覧（読むだけ・編集は下の入力行で行う）
   ★器（<details>）は一度作ったら【作り直さない】。中身だけを入れ替える。理由は2つ:
     ①作り直して open を戻すと toggle がまた出る。toggle は非同期に飛ぶので、中で描き直す
       この作りでは【開いた瞬間から描き直しが止まらない輪】になる。
       2026-08-17 の実装がこれで、開くと 1秒あたり約4.4万回まわっていた（2026-09-17 実測で発見・修正）。
       止まらないあいだ collectSupport も同じ回数走るため、iPad では入力が重くなる。
     ②器を残すと、開いたまま日付を直して並べ替えても畳まれない（読みながら直せる）。 */
function renderSupportRO(){
  var box=$('supportRO'); if(!box)return;
  var all=editing.supportLog.slice();
  if(!all.length){box.innerHTML='';return}
  all.sort(function(a,b){return String((b&&b.date)||'').localeCompare(String((a&&a.date)||''))});
  var body=all.map(function(s){
      return '<div class="l"><span class="d">'+esc(fmtJDate(s.date)||s.date||'')+'</span>'+
        '<span class="t">'+(s&&s.hide?'<span class="nop-mark">🚫 印刷しない</span>':'')+esc(s.text||'')+'</span></div>';
    }).join('');
  var cap='これまでの記録をまとめて読む（'+all.length+'件・新しい順）';
  var det=box.querySelector('details');
  if(det){
    var sm=det.querySelector('summary'), ls=det.querySelector('.slog-ro');
    if(sm) sm.textContent=cap;
    if(ls) ls.innerHTML=body;
    return;                                   /* ★器はそのまま＝toggle を出さない */
  }
  box.innerHTML='<details class="slog-past"><summary>'+esc(cap)+'</summary>'+
    '<div class="slog-ro">'+body+'</div></details>';
  /* ★開いた時に中身を作り直す。下の入力欄で直した内容を取り込んでから出す
     （取り込まないと「直したのに一覧が古い」と見える） */
  det=box.querySelector('details');
  if(det)det.addEventListener('toggle',function(){
    if(!this.open)return;
    collectSupport(); renderSupportRO();
  });
}
function collectSupport(){
  var box=$('supportList');if(!box)return;
  Array.prototype.forEach.call(box.querySelectorAll('.fam-row'),function(row){
    var i=parseInt(row.getAttribute('data-si'));if(isNaN(i)||!editing.supportLog[i])return;
    Array.prototype.forEach.call(row.querySelectorAll('[data-sk]'),function(inp){
      editing.supportLog[i][inp.getAttribute('data-sk')]=inp.value.trim?inp.value.trim():inp.value;
    });
    /* 「印刷しない」は true の時だけ持たせる（false を書くと、使っていない方のデータに
       意味のないキーが増える）。★画面に出ている行だけを見る＝畳んだ行の指定は元のまま残る */
    var ck=row.querySelector('[data-shide]');
    if(ck){ if(ck.checked) editing.supportLog[i].hide=true; else delete editing.supportLog[i].hide }
  });
}
/* ── 過去の臨時薬（日付付きの時系列記録・supportLog と同型） ── */
function renderMedsPastRows(){
  var box=$('medsPastList');if(!box)return;var h='';
  editing.medsPastLog.forEach(function(s,i){
    h+='<div class="fam-row" data-pi="'+i+'" style="grid-template-columns:160px 1fr">'+
      '<div class="fld"><label>日付</label><input data-pk="date" type="'+dtype(s.date)+'" value="'+esc(s.date||'')+'"></div>'+
      '<div class="fld"><label>薬剤・内容</label><textarea data-pk="text" style="min-height:56px">'+esc(s.text||'')+'</textarea></div>'+
      '<button class="fam-del" type="button" data-pdel="'+i+'" style="grid-column:1/-1">削除</button>'+
    '</div>';
  });
  box.innerHTML=h;
  Array.prototype.forEach.call(box.querySelectorAll('[data-pdel]'),function(b){b.addEventListener('click',function(){collectMedsPast();editing.medsPastLog.splice(parseInt(this.getAttribute('data-pdel')),1);renderMedsPastRows()})});
}
function collectMedsPast(){
  var box=$('medsPastList');if(!box)return;
  Array.prototype.forEach.call(box.querySelectorAll('.fam-row'),function(row){
    var i=parseInt(row.getAttribute('data-pi'));if(isNaN(i)||!editing.medsPastLog[i])return;
    Array.prototype.forEach.call(row.querySelectorAll('[data-pk]'),function(inp){
      editing.medsPastLog[i][inp.getAttribute('data-pk')]=inp.value.trim?inp.value.trim():inp.value;
    });
  });
}
/* ══════════ 定期薬の入力パネル（2026-10-01 代表承認・凍結仕様）══════════
   「薬剤情報（定期）」（medsRegular・1行1剤の自由文）を手打ちせず、候補とボタンで1行を組み立てて足す。
   ★保存の形は変えない。パネルは textarea の値を書き換えて input イベントを出すだけで、保存は従来どおり
     collectForm が textarea（data-k="medsRegular"）から拾う。パネルの部品には data-k を付けない。
   ★用法の読み取り（medSlotRows_ / medSlotsFromText）は変えない。こちらが作る1行は、時間帯15通り×食後/食前の
     全30通りで medSlotsFromText が 'ok' と読み、選んだ時間帯と一致する形にしてある（check/unit/meds_picker_test.js）。
   ★薬の候補（meds-yakka-naiyo.js・厚労省の薬価基準収載品目リストを加工）は薬剤名欄に初めて触れた時に読み込む。
   ★薬のデータ・入力途中の値は localStorage に置かない・console に出さない。
   純関数（mpkNorm〜mpkSearchAll）は DOM に触れない（テストが下の印から印までを抜き出して確かめる）。
   ★2026-10-01 追加（検収指示）: 施設で実際に使っている書き方（全件データ fullMap の定期薬）を候補の先頭に出す。
     厚労省リストは後発品の多くが統一名（「◯◯ベシル酸塩5mg口腔内崩壊錠」等）で、現場の書き方と合わないため。
     候補に持つのは【薬剤名＋規格と人数だけ】。氏名は受け取らない・持たない（mpkUsedNames は行の配列だけを受け取る）。 */
/* ══ mpk-pure-begin ══ */
/* 検索用の正規化: 全角英数→半角・半角カナ→全角カナ（NFKC）／ひらがな→カタカナ／英字は小文字／空白と中黒を除く */
function mpkNorm(s){
  var t=String(s==null?'':s);
  try{ if(t.normalize) t=t.normalize('NFKC'); }catch(e){}
  t=t.replace(/[ぁ-ゖ]/g,function(c){ return String.fromCharCode(c.charCodeAt(0)+0x60); });
  return t.toLowerCase().replace(/[\s　・･]/g,'');
}
/* 品目ごとの正規化済みの名前（同じ配列なら作り直さない。配列が捨てられれば控えも消える＝WeakMap） */
var mpkNormMemo_=(typeof WeakMap==='function')?new WeakMap():null;
function mpkKeys_(arr, nameOf){
  var k=mpkNormMemo_&&mpkNormMemo_.get(arr);
  if(!k){ k=arr.map(function(x){ return mpkNorm(nameOf(x)); }); if(mpkNormMemo_) mpkNormMemo_.set(arr,k); }
  return k;
}
/* q を正規化して2文字以上の時だけ探す。前方一致→部分一致の順、それぞれの中で isUsed(品名) が真のものが先。
   items は [品名, 既定の単位, [メーカー…]] の配列。戻り値は items の要素そのもの（最大 limit 件・既定8） */
function mpkSearch(q, items, isUsed, limit){
  var n=mpkNorm(q), lim=(limit>0)?Math.floor(limit):8;
  if(n.length<2||!Array.isArray(items)) return [];
  var keys=mpkKeys_(items, function(it){ return it&&it[0]; }), b=[[],[],[],[]];
  for(var i=0;i<items.length;i++){
    var p=keys[i].indexOf(n);
    if(p<0) continue;
    var used=false;
    if(typeof isUsed==='function'){ try{ used=!!isUsed(items[i][0]); }catch(e){ used=false; } }
    b[(p===0?0:2)+(used?0:1)].push(items[i]);
  }
  return b[0].concat(b[1],b[2],b[3]).slice(0,lim);
}
/* 1行に改行を混ぜない（textarea の1行＝1剤の約束を壊さない） */
function mpkOneLine_(s){ return String(s==null?'':s).replace(/[\r\n]+/g,' ').trim(); }
/* 1行を作る。作れない時は ''。
   free（手で書く用法）があれば「薬剤名「メーカー」 free」。無ければ時間帯が1つ以上要る:
   「薬剤名 合計量単位分N いつ」（例 アムロジピンOD錠5mg 1錠分1 朝食後／酸化マグネシウム錠330mg 2錠分2 朝夕食後）。
   合計量＝1回量×N（小数1桁に丸め・整数なら小数点なし）。N＝朝昼夕のうち選んだ数＋（眠前なら1）。
   いつ＝朝昼夕が3つ→「毎食後」、1〜2つ→「朝夕食後」の形、眠前→「就寝前」。両方なら「・」でつなぐ。 */
function mpkLine(o){
  o=o||{};
  var name=mpkOneLine_(o.name);
  if(!name) return '';
  var maker=mpkOneLine_(o.maker);
  var head=name+(maker?'「'+maker+'」':'');
  var free=mpkOneLine_(o.free);
  if(free) return head+' '+free;
  var sl=Array.isArray(o.slots)?o.slots:[];
  var m=['朝','昼','夕'].filter(function(k){ return sl.indexOf(k)>=0; });
  var bed=sl.indexOf('眠前')>=0;
  var n=m.length+(bed?1:0);
  if(!n) return '';
  var dose=Number(o.dose);
  if(!(isFinite(dose)&&dose>0)) return '';
  var unit=mpkOneLine_(o.unit);
  if(!unit) return '';
  var meal=o.meal;
  if(m.length&&meal!=='食後'&&meal!=='食前') return '';
  var when=[];
  if(m.length===3) when.push('毎'+meal);
  else if(m.length) when.push(m.join('')+meal);
  if(bed) when.push('就寝前');
  var total=Math.round(dose*n*10)/10;
  return head+' '+String(total)+unit+'分'+n+' '+when.join('・');
}
/* textarea の文字列を「行の中身＋行末の改行」の並びに分ける（改行の種類も含めて元へ戻せる形） */
function mpkSeg_(text){
  var s=String(text==null?'':text), out=[], re=/([^\r\n]*)(\r\n|\r|\n|$)/g, m;
  while((m=re.exec(s))){ out.push({b:m[1], e:m[2]}); if(!m[2]) break; }
  return out;
}
function mpkJoin_(segs){ return segs.map(function(x){ return x.b+x.e; }).join(''); }
/* 空行を除いた idx 番目の行が mpkSeg_ の何番目か（無ければ -1） */
function mpkPos_(segs, idx){
  var k=-1;
  for(var i=0;i<segs.length;i++){ if(segs[i].b.trim()){ k++; if(k===idx) return i; } }
  return -1;
}
/* 空行を除いた行の配列（idx はこの配列の位置） */
function mpkLines(text){
  return mpkSeg_(text).filter(function(x){ return !!x.b.trim(); }).map(function(x){ return x.b; });
}
/* 末尾に1行足す。text が空、または「なし」等（MED_NONE_RE）だけの時は line で置き換える。他の行は1文字も変えない */
function mpkAppend(text, line){
  var s=String(text==null?'':text), l=mpkOneLine_(line);
  if(!l) return s;
  var t=s.trim();
  if(!t||MED_NONE_RE.test(t)) return l;
  return /(?:\r\n|\r|\n)$/.test(s)?(s+l):(s+'\n'+l);
}
/* idx 番目の行を消す（その行の改行ごと）。最後の行を消した時は、前の行の改行も外す（末尾に空行を残さない） */
function mpkRemoveAt(text, idx){
  var segs=mpkSeg_(text), k=mpkPos_(segs, idx);
  if(k<0) return String(text==null?'':text);
  var last=(segs[k].e==='');
  segs.splice(k,1);
  if(last&&k>0) segs[k-1].e='';
  return mpkJoin_(segs);
}
/* idx 番目の行の中身だけを line に置き換える（改行はそのまま） */
function mpkReplaceAt(text, idx, line){
  var segs=mpkSeg_(text), k=mpkPos_(segs, idx), l=mpkOneLine_(line);
  if(k<0||!l) return String(text==null?'':text);
  segs[k].b=l;
  return mpkJoin_(segs);
}
/* 施設で使っている書き方を1行から取り出す。medSplit_ の左側（薬剤名＋規格）で、「メーカー」付きならそのまま残す。
   用法の無い行（medSplit_ で分けられない行）・「なし」等は候補にしない（''）。
   ★左側に空白を含む名前（「◯◯錠5mg 1錠 朝食後」の「1錠」まで入った形・注記つき等）も候補にしない。
     空白を含む名前で1行を作ると、用法の読み取り（medSlotRows_）が最初の空白から先を用法とみなして 'review' になるため。 */
/* 薬剤名の先頭が括弧・記号（病名・注記の前置き）なら薬剤名として扱わない */
var MPK_NAME_HEAD_NG=/^[（(【\[［〔〈《＜<「『※★☆●○◎■□◆◇・･*＊#＃\-－―—]/;
/* 薬剤名として安全か（2026-10-01 反証レビュー high）。名前に「朝」「夕」や「：」など用法として読まれる文字が
   混ざっていると、作った行が【誤った時間帯のまま 'ok'】で読まれる（例「◯◯錠50mg：朝」＋「1錠分1 夕食前」→朝・夕）。
   判定は既存の読み取り（medSlotRows_）を正解として使う: 名前＋「1錠分1 就寝前」がちょうど眠前だけ、
   名前＋「1錠分1 朝食後」がちょうど朝だけ、の両方で 'ok' になる時だけ true。 */
function mpkNameSafe(name){
  var n=mpkOneLine_(name);
  if(!n||MPK_NAME_HEAD_NG.test(n)) return false;
  function one(use, want){
    var r=medSlotRows_(n+' '+use);
    return r.length===1&&r[0].status==='ok'&&r[0].slots.join(',')===want;
  }
  return one('1錠分1 就寝前','bedtime')&&one('1錠分1 朝食後','morning');
}
/* 作った1行の最終確認。slots は選んだ時間帯（'朝','昼','夕','眠前'）。
   'ok'＝読み取りが 'ok' で選んだ時間帯と一致／'mismatch'＝'ok' なのに違う（追加を止める）／
   'review'＝'ok' 以外（要確認・時間帯の語なし・頓用。追加は許し、要確認になると知らせる） */
function mpkLineCheck(line, slots){
  var r=medSlotRows_(line);
  if(r.length!==1||r[0].status!=='ok') return 'review';
  var map={'朝':'morning','昼':'noon','夕':'evening','眠前':'bedtime'};
  var want=MED_SLOT_KEYS.filter(function(k){ return (Array.isArray(slots)?slots:[]).some(function(x){ return map[x]===k; }); });
  return r[0].slots.join(',')===want.join(',')?'ok':'mismatch';
}
/* 手書きの用法（free）を使う時の確認（2026-10-01 再点検 medium）。'ok'|'mismatch'。
   名前＋free が 'ok' で読めるのに、名前を無害な X に替えた「X＋free」と読み方が違う（'ok' でない・時間帯が違う）時は、
   名前の中の語（「：朝」「 朝」など）が用法として読まれている＝ 'mismatch'。それ以外は 'ok'（止めない） */
function mpkFreeCheck(name, free){
  var n=mpkOneLine_(name), f=mpkOneLine_(free);
  var a=medSlotRows_(n+' '+f);
  if(a.length!==1||a[0].status!=='ok') return 'ok';
  var b=medSlotRows_('X '+f);
  if(b.length!==1||b[0].status!=='ok'||b[0].slots.join(',')!==a[0].slots.join(',')) return 'mismatch';
  return 'ok';
}
/* 「直す」で薬剤名欄に入れる名前。施設の候補と同じ切り出し（「メーカー」を残す）で、安全な名前だけ。
   取り出せない行（用法と分けられない・空白やコロンが残る等）は ''＝組み立てに入らず欄で直接直してもらう */
function mpkEditName(line){ return mpkUsedName_(line); }
/* 空行を除いた idx 番目の行が、文字列の何文字目から何文字目か（textarea で選択して見せる用）。無ければ null */
function mpkLineRange(text, idx){
  var segs=mpkSeg_(text), k=mpkPos_(segs, idx), at=0;
  if(k<0) return null;
  for(var i=0;i<k;i++) at+=segs[i].b.length+segs[i].e.length;
  return [at, at+segs[k].b.length];
}
function mpkUsedName_(line){
  var t=mdKey(line);
  if(!t||MED_NONE_RE.test(t)) return '';
  var sp=medSplit_(line);
  if(!sp.use||!sp.name) return '';
  var name=sp.name, m=MED_USE_RE.exec(t);
  if(m){
    var full=mdKey(t.slice(0,m.index).replace(/[ ：:]+$/,''));
    if(full&&mdKey(full.replace(/[「『][^」』]*[」』]/g,''))===sp.name) name=full;   /* 「メーカー」付きの形を残す */
  }
  return (/\s/.test(name)||!mpkNameSafe(name))?'':name;
}
/* 施設で使っている書き方の一覧。引数は【1人ぶんの定期薬の行の配列】の配列（氏名・id は受け取らない）。
   同じ書き方は1件にまとめ、使っている人数（1人の中の重複は1と数える）を n に持つ。人数の多い順・同数は初出順 */
function mpkUsedNames(perPerson){
  var cnt=Object.create(null), order=[];
  (Array.isArray(perPerson)?perPerson:[]).forEach(function(lines){
    if(!Array.isArray(lines)) return;
    var seen=Object.create(null);
    lines.forEach(function(l){
      if(typeof l!=='string') return;
      var nm=mpkUsedName_(l);
      if(!nm||seen[nm]) return;
      seen[nm]=1;
      if(!cnt[nm]){ cnt[nm]=0; order.push(nm); }
      cnt[nm]++;
    });
  });
  return order.map(function(nm,i){ return {name:nm, n:cnt[nm], i:i}; })
    .sort(function(a,b){ return (b.n-a.n)||(a.i-b.i); })
    .map(function(x){ return {name:x.name, n:x.n}; });
}
/* 名前から既定の単位を決める（施設で使っている書き方を選んだ時） */
function mpkUnitOf(name){
  var s=String(name==null?'':name);
  if(s.indexOf('カプセル')>=0) return 'カプセル';
  if(/顆粒|細粒|散/.test(s)) return 'g';
  if(/シロップ|液/.test(s)) return 'mL';
  return '錠';
}
/* 候補をまとめて返す: ①施設で使用中（前方一致→部分一致、その中は人数の多い順）②厚労省リスト（mpkSearch のまま）。
   合計の上限は limit（既定8）。同じ文字列が両方にあれば①だけ。
   戻り値 [{src:'used'|'yakka', name, unit, makers:[…], n}]（n は①の人数・②は0） */
function mpkSearchAll(q, used, items, limit){
  var n=mpkNorm(q), lim=(limit>0)?Math.floor(limit):8;
  if(n.length<2) return [];
  var u=Array.isArray(used)?used.filter(function(x){ return x&&x.name; }):[];
  var keys=mpkKeys_(u, function(x){ return x.name; }), pre=[], mid=[], names=Object.create(null);
  for(var i=0;i<u.length;i++){
    names[u[i].name]=1;
    var p=keys[i].indexOf(n);
    if(p<0) continue;
    (p===0?pre:mid).push({i:i, x:u[i]});
  }
  function byN(a,b){ return ((b.x.n||0)-(a.x.n||0))||(a.i-b.i); }
  var out=pre.sort(byN).concat(mid.sort(byN)).map(function(o){
    return {src:'used', name:o.x.name, unit:mpkUnitOf(o.x.name), makers:[], n:o.x.n||0};
  }).slice(0,lim);
  if(out.length<lim&&Array.isArray(items)){
    var y=mpkSearch(q, items, null, items.length);
    for(var k=0;k<y.length&&out.length<lim;k++){
      if(names[y[k][0]]) continue;
      out.push({src:'yakka', name:y[k][0], unit:y[k][1], makers:Array.isArray(y[k][2])?y[k][2]:[], n:0});
    }
  }
  return out;
}
/* ══ mpk-pure-end ══ */

/* 候補データの置き場所。?v= はデータの適用日（作り直したら一緒に上げる） */
var MPK_YAKKA_SRC='meds-yakka-naiyo.js?v=2026-10-01';
var MPK_DOSES=['0.5','1','2','3'], MPK_UNITS=['錠','包','カプセル','g','mL'], MPK_SLOTS=['朝','昼','夕','眠前'], MPK_MEALS=['食後','食前'];
/* 画面の状態（メモリだけ。編集画面を開くたびに作り直す）
   ld: 候補データ ''=未読込／'loading'／'ok'／'ng'（読み込めなかった・次に触れた時にもう一度） */
/* fl: 施設で使っている薬（全件データ fullMap）''=未着手／'loading'／'ok'／'ng'。flTimer は読み込み完了の見張り */
var mpk={ld:'', fl:'', flTimer:0, candSig:'', pick:null, cands:[], dose:null, unit:'錠', slots:{}, meal:'食後', editIdx:-1, editOrig:'', undo:null};
function mpkTa_(){ var b=$('editBox'); return b?b.querySelector('textarea[data-k="medsRegular"]'):null; }
function mpkChips_(attr, vals, lbl, desc){
  return vals.map(function(v){
    return '<button type="button" class="chip" '+attr+'="'+esc(v)+'" aria-pressed="false"'+
      (desc?' aria-describedby="'+desc+'"':'')+'>'+esc(lbl?lbl(v):v)+'</button>';
  }).join('');
}
/* 「毎」ボタン＝朝・昼・夕の3つをまとめて切り替える。状態は持たず slots から毎回求める
   （MPK_SLOTS には足さない＝保存する行の組み立ては変えない）。眠前・食後/食前には触らない */
function mpkAllOn_(slots){ return !!(slots['朝']&&slots['昼']&&slots['夕']); }
function mpkAllToggle_(slots){
  var v=!mpkAllOn_(slots);
  ['朝','昼','夕'].forEach(function(k){ slots[k]=v; });
  return slots;
}
/* 編集画面のパネル（openEdit が「薬剤情報（定期）」の欄のすぐ上に入れる）。中身は固定の文言だけ */
function mpkPanelHtml_(){
  return '<div class="mpk" id="mpkBox" role="group" aria-labelledby="mpkTitle">'+
    '<h4 class="mpk-h" id="mpkTitle">候補から足す</h4>'+
    '<div class="mpk-editing" id="mpkEditing" hidden></div>'+
    '<div class="mpk-f">'+
      '<label class="mpk-lb" for="mpkName">薬剤名（2文字以上で候補が出ます）</label>'+
      '<input type="text" id="mpkName" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"'+
        ' placeholder="例 アムロジピン" aria-describedby="mpkCandMsg mpkErrName">'+
      '<div class="mpk-msg" id="mpkUsedMsg" role="status" aria-live="polite"></div>'+
      '<div class="mpk-msg" id="mpkCandMsg" role="status" aria-live="polite"></div>'+
      '<div class="mpk-cand" id="mpkCand" aria-label="薬剤名の候補"></div>'+
      '<div class="mpk-err" id="mpkErrName" role="alert"></div>'+
    '</div>'+
    '<div class="mpk-f" id="mpkMakerF" hidden>'+
      '<label class="mpk-lb" for="mpkMaker">メーカー（任意）</label><select id="mpkMaker"></select>'+
    '</div>'+
    '<div class="mpk-f mpk-inline" role="group" aria-labelledby="mpkDoseLb">'+
      '<span class="mpk-lb" id="mpkDoseLb">1回量</span>'+
      '<div class="mpk-row">'+mpkChips_('data-mpk-dose',MPK_DOSES,null,'mpkErrDose')+
        '<label class="mpk-other">その他<input type="number" id="mpkDoseOther" min="0.5" step="0.5" inputmode="decimal" aria-describedby="mpkErrDose"></label>'+
      '</div>'+
      '<div class="mpk-err" id="mpkErrDose" role="alert"></div>'+
    '</div>'+
    '<div class="mpk-f mpk-inline" role="group" aria-labelledby="mpkUnitLb">'+
      '<span class="mpk-lb" id="mpkUnitLb">単位</span>'+
      '<div class="mpk-row">'+mpkChips_('data-mpk-unit',MPK_UNITS)+'</div>'+
    '</div>'+
    '<div class="mpk-f" role="group" aria-labelledby="mpkWhenLb">'+
      '<span class="mpk-lb" id="mpkWhenLb">いつ飲むか（時間帯は複数選べます。「毎」は朝・昼・夕）</span>'+
      '<div class="mpk-row">'+
        '<button type="button" class="chip" data-mpk-all="1" aria-pressed="false" aria-label="毎（朝・昼・夕の3回）" aria-describedby="mpkErrWhen">毎</button>'+
        mpkChips_('data-mpk-slot',MPK_SLOTS,null,'mpkErrWhen')+'<span class="mpk-sep" aria-hidden="true"></span>'+mpkChips_('data-mpk-meal',MPK_MEALS)+'</div>'+
      '<div class="mpk-err" id="mpkErrWhen" role="alert"></div>'+
    '</div>'+
    '<div class="mpk-f">'+
      '<label class="mpk-lb" for="mpkFree">用法を手で書く（週1回・隔日・食間など。入れた時はこちらを使います）</label>'+
      '<input type="text" id="mpkFree" autocomplete="off" spellcheck="false" aria-describedby="mpkErrWhen" placeholder="例 1錠 週1回 起床時">'+
    '</div>'+
    '<div class="mpk-f">'+
      '<span class="mpk-lb" id="mpkPvLb">できあがる1行</span>'+
      '<div class="mpk-pv none" id="mpkPreview" aria-live="polite" aria-labelledby="mpkPvLb"></div>'+
      '<div class="mpk-pvnote" id="mpkPvNote" aria-live="polite"></div>'+
    '</div>'+
    '<div class="mpk-row">'+
      '<button type="button" class="btn btn-pri" id="mpkAdd" aria-describedby="mpkErrAdd">この行を追加</button>'+
      '<button type="button" class="btn btn-gray" id="mpkCancel" hidden>やめる</button>'+
    '</div>'+
    '<div class="mpk-err" id="mpkErrAdd" role="alert"></div>'+
    '<div class="mpk-st"><span class="mpk-msg" id="mpkMsg" role="status" aria-live="polite"></span>'+
      '<button type="button" class="btn btn-sec" id="mpkUndo" hidden>元に戻す</button></div>'+
    '<h4 class="mpk-h" style="margin-top:14px">いまの定期薬</h4>'+
    '<div id="mpkList"></div>'+
    '<p class="muted" style="margin:8px 0 0">この下の「薬剤情報（定期）」の欄を手で直すこともできます。</p>'+
  '</div>';
}
/* 候補データを読み込む（薬剤名欄に初めて触れた時だけ）。読み込めなくても入力は止めない */
function mpkLoad_(){
  if(window.MedsYakka&&Array.isArray(window.MedsYakka.items)){ mpk.ld='ok'; return; }
  if(mpk.ld==='loading') return;
  mpk.ld='loading';
  var s=document.createElement('script');
  s.src=MPK_YAKKA_SRC; s.async=true;
  s.onload=function(){ mpk.ld=(window.MedsYakka&&Array.isArray(window.MedsYakka.items))?'ok':'ng'; mpkRenderCand_(); };
  s.onerror=function(){ mpk.ld='ng'; if(s.parentNode) s.parentNode.removeChild(s); mpkRenderCand_(); };
  document.head.appendChild(s);
  mpkRenderCand_();
}
/* 施設で使っている薬の一覧（候補の①）。全件データ（fullMap）の在籍者の定期薬から、行の文字だけを渡して作る。
   ★氏名・id は渡さない。結果（薬剤名＋規格と人数）も控えに残さず、描くたびに作り直す
     （fullMap への参照を持ち続けると、現場端末へ切り替えた時に fullMap を捨てても要配慮情報がメモリに残る）。 */
/* 薬効辞書の部品（MedsEffect）が読めているか。読めていない時は施設の候補・「直す」の組み立て・行の確認を使わない
   （照合キー mdKey が例外を投げる。厚労省の候補と追加はそのまま動かす） */
function mpkFxOk_(){ try{ return medsFxOk_(); }catch(e){ return false; } }
/* 行の確認（mpkLineCheck）を例外で止めない形で呼ぶ。部品が読めていない時は 'nofx' */
function mpkCheck_(line, slots){
  if(!mpkFxOk_()) return 'nofx';
  try{ return mpkLineCheck(line, slots); }catch(e){ return 'nofx'; }
}
/* mpkFreeCheck を例外で止めない形で呼ぶ。部品が読めていない時は 'nofx' */
function mpkFreeCk_(name, free){
  if(!mpkFxOk_()) return 'nofx';
  try{ return mpkFreeCheck(name, free); }catch(e){ return 'nofx'; }
}
/* 薬剤名＋「メーカー」（mpkLine が行の先頭に置く形） */
function mpkHead_(c){ return c.name+(c.maker?'「'+c.maker+'」':''); }
function mpkUsedList_(){
  if(typeof fullMap==='undefined'||!fullMap||getDeviceRole()==='field'||!mpkFxOk_()) return [];
  try{
    return mpkUsedNames(shBase().map(function(r){
      var rec=fullOf(r);
      return rec?String(rec.medsRegular==null?'':rec.medsRegular).split(/\r\n|\r|\n/):null;
    }).filter(Boolean));
  }catch(e){ return []; }
}
/* 全件データの読み込み（薬剤名欄に初めて触れた時）。既存の fullEnsure を呼ぶだけ。
   ★fullEnsure の完了時の処理は一覧画面の状態バーの描き直しと、病歴・家族一覧を開いていた時の一覧の描き直しだけで、
     画面の切り替え・トースト・編集画面（editBox）への書き込みは無い（2026-10-01 確認）。だから自動で呼ぶ。
   完了の知らせは無いので、fullLoading が下りるのを見張る（編集画面を閉じたら見張りをやめる） */
function mpkFullWatch_(){
  if(mpk.flTimer) return;
  mpk.flTimer=setInterval(function(){
    if(!$('mpkBox')){ clearInterval(mpk.flTimer); mpk.flTimer=0; return; }
    if(typeof fullLoading!=='undefined'&&fullLoading) return;
    clearInterval(mpk.flTimer); mpk.flTimer=0;
    mpk.fl=fullMap?'ok':'ng';
    mpkRenderCand_();
  },400);
}
function mpkFullLoad_(){
  if(typeof fullMap==='undefined'||typeof fullEnsure!=='function'){ mpk.fl='ng'; mpkRenderCand_(); return; }
  if(fullMap){ mpk.fl='ok'; mpkRenderCand_(); return; }
  if(getDeviceRole()==='field'){ mpk.fl='ng'; mpkRenderCand_(); return; }   /* 現場端末では薬剤情報を取りに行かない */
  if(!fullLoading){ try{ fullEnsure(false); }catch(e){} }
  if(fullMap) mpk.fl='ok';
  else if(fullLoading){ mpk.fl='loading'; mpkFullWatch_(); }
  else mpk.fl='ng';                                                           /* 接続先が無い等ですぐ失敗した */
  mpkRenderCand_();
}
function mpkRenderCand_(){
  var box=$('mpkCand'), msg=$('mpkCandMsg'), inp=$('mpkName');
  if(!box||!msg||!inp) return;
  var um=$('mpkUsedMsg');
  var umText=(mpk.fl==='loading')?'施設で使っている薬を読み込み中…'
    :(mpk.fl==='ng')?'施設で使っている薬を読み込めませんでした（厚労省の一覧から選べます）':'';
  var q=inp.value, cands=[], text='';
  if(!(mpk.pick&&q===mpk.pick.name)&&mpkNorm(q).length>=2){   /* 候補から選んだ直後・2文字未満は出さない */
    var yk=(mpk.ld==='ok'&&window.MedsYakka&&Array.isArray(window.MedsYakka.items))?window.MedsYakka.items:null;
    cands=mpkSearchAll(q, mpkUsedList_(), yk, 8);
    /* 厚労省の一覧が読み込み中・失敗の時。候補が1件も無ければ従来の文言、施設の候補だけ出ている時は一言添える */
    var ykBusy=(mpk.ld==='loading'||mpk.ld===''), ykNg=(mpk.ld==='ng');
    text=!cands.length
      ? (ykBusy?'候補を読み込み中…（このまま入力できます）':ykNg?'候補を読み込めませんでした（手で書けます）':'候補なし（このまま使えます）')
      : '候補 '+cands.length+'件（押すと薬剤名に入ります）'+(ykBusy?'。厚労省の一覧は読み込み中です':ykNg?'。厚労省の一覧は読み込めませんでした':'');
  }
  mpk.cands=cands;
  /* ★前回と同じ内容なら DOM を作り直さない（2026-10-01 反証レビュー low）。日本語入力の確定などで input が
     重なって来ると、押しかけたボタンが作り直されて消え、1回目のクリックが空振りする */
  var sig=umText+'\u0001'+text+'\u0001'+cands.map(function(c){ return c.src+':'+c.name+':'+c.n; }).join('\u0002');
  if(sig===mpk.candSig&&box.childNodes.length===cands.length) return;
  mpk.candSig=sig;
  if(um) um.textContent=umText;
  msg.textContent=text;
  box.textContent='';
  cands.forEach(function(c,i){
    var b=document.createElement('button');
    b.type='button'; b.setAttribute('data-mpk-cand',String(i));
    var nm=document.createElement('span'); nm.textContent=c.name; b.appendChild(nm);
    if(c.src==='used'){ var u=document.createElement('span'); u.className='mpk-used'; u.textContent='施設で使用中（'+c.n+'名）'; b.appendChild(u); }
    box.appendChild(b);
  });
}
/* 候補を選ぶ: 薬剤名を確定し、既定の単位を選ぶ。メーカーがある品（厚労省リスト）だけメーカー欄を出す。
   施設で使っている書き方は名前をそのまま使う（メーカー欄は出さない・単位は名前から） */
function mpkPick_(c){
  var inp=$('mpkName'); if(!inp||!c) return;
  mpk.pick=c; inp.value=c.name;
  if(MPK_UNITS.indexOf(c.unit)>=0) mpk.unit=c.unit;
  mpkRenderMaker_();
  mpkRenderCand_();
  mpkPaint_();
  try{ inp.focus(); }catch(e){}
}
function mpkRenderMaker_(){
  var f=$('mpkMakerF'), sel=$('mpkMaker');
  if(!f||!sel) return;
  sel.textContent='';
  var mk=(mpk.pick&&mpk.pick.src==='yakka'&&Array.isArray(mpk.pick.makers))?mpk.pick.makers:[];
  f.hidden=!mk.length;
  if(!mk.length) return;
  [''].concat(mk).forEach(function(v){
    var o=document.createElement('option'); o.value=v; o.textContent=v||'付けない'; sel.appendChild(o);
  });
  sel.value='';
}
function mpkCur_(){
  var sel=$('mpkMaker'), f=$('mpkMakerF');
  return {
    name:($('mpkName')?$('mpkName').value:'').trim(),
    maker:(f&&!f.hidden&&sel)?sel.value:'',
    dose:mpk.dose, unit:mpk.unit,
    slots:MPK_SLOTS.filter(function(k){ return !!mpk.slots[k]; }),
    meal:mpk.meal,
    free:($('mpkFree')?$('mpkFree').value:'').trim()
  };
}
/* チップの選択表示とプレビューを描き直す */
function mpkPaint_(){
  var box=$('mpkBox'); if(!box) return;
  function set(attr, on){
    Array.prototype.forEach.call(box.querySelectorAll('['+attr+']'),function(b){
      var v=on(b.getAttribute(attr));
      b.classList.toggle('on',v); b.setAttribute('aria-pressed',v?'true':'false');
    });
  }
  var other=$('mpkDoseOther'), otherOn=!!(other&&other.value!=='');
  set('data-mpk-dose',function(v){ return !otherOn&&mpk.dose!==null&&Number(v)===mpk.dose; });
  set('data-mpk-unit',function(v){ return v===mpk.unit; });
  set('data-mpk-slot',function(v){ return !!mpk.slots[v]; });
  set('data-mpk-all',function(){ return mpkAllOn_(mpk.slots); });
  set('data-mpk-meal',function(v){ return v===mpk.meal; });
  var pv=$('mpkPreview'), nt=$('mpkPvNote');
  if(pv){
    var c=mpkCur_(), line=c.name.length>=2?mpkLine(c):'';
    pv.textContent=line||'（薬剤名・1回量・いつ飲むか を選ぶと、ここに1行ができます）';
    pv.classList.toggle('none',!line);
    /* 手書きの用法が空の時だけ、読み取りで要確認になる行を先に知らせる（'mismatch' は追加の時に止める） */
    /* 追加の時と同じ判定で先に知らせる（mismatch は追加の時に止める・部品が無い時は追加できない） */
    var note='';
    if(line){
      var ck=c.free?mpkFreeCk_(mpkHead_(c), c.free):mpkCheck_(line, c.slots);
      if(ck==='nofx') note='部品を読み込めていないため、ここからは追加できません。画面を再読み込みするか、下の欄に直接書いてください';
      else if(ck==='mismatch') note='薬剤名に『朝』『夕』などの言葉や『：』が入っているため、時間帯を正しく読み取れません。薬剤名を直してください';
      else if(ck==='review') note='この行は、与薬チェックへ送る時に『要確認』になります';
    }
    if(nt&&nt.textContent!==note) nt.textContent=note;
  }
}
function mpkErr_(id, text){ var e=$(id); if(e) e.textContent=text||''; }
function mpkClearErr_(){ ['mpkErrName','mpkErrDose','mpkErrWhen','mpkErrAdd'].forEach(function(id){ mpkErr_(id,''); }); }
function mpkMsg_(text, undo){
  var m=$('mpkMsg'), u=$('mpkUndo');
  if(m) m.textContent=text||'';
  if(u) u.hidden=!undo;
}
/* 「いまの定期薬」の行一覧（textarea から作る。中身は textContent で入れる） */
function mpkRenderList_(){
  var box=$('mpkList'), ta=mpkTa_();
  if(!box||!ta) return;
  var ls=mpkLines(ta.value);
  box.textContent='';
  if(!ls.length){
    var p=document.createElement('p'); p.className='mpk-empty'; p.textContent='まだ入っていません。上で1行ずつ足せます。';
    box.appendChild(p); return;
  }
  var ol=document.createElement('ol'); ol.className='mpk-ls';
  ls.forEach(function(l,i){
    var li=document.createElement('li'); if(i===mpk.editIdx) li.className='on';
    var tx=document.createElement('span'); tx.className='tx'; tx.textContent=l; li.appendChild(tx);
    if(i===mpk.editIdx){ var tg=document.createElement('span'); tg.className='tag-ed'; tg.textContent='✎ 直しています'; li.appendChild(tg); }
    var bt=document.createElement('span'); bt.className='bt';
    var e=document.createElement('button'); e.type='button'; e.className='btn btn-sec'; e.textContent='直す';
    e.setAttribute('data-mpk-edit',String(i)); e.setAttribute('aria-label',(i+1)+'行目を直す');
    var s=document.createElement('button'); s.type='button'; s.className='btn btn-ng'; s.textContent='中止';
    s.setAttribute('data-mpk-stop',String(i)); s.setAttribute('aria-label',(i+1)+'行目を中止（行を消す）');
    bt.appendChild(e); bt.appendChild(s); li.appendChild(bt);
    ol.appendChild(li);
  });
  box.appendChild(ol);
}
/* textarea を書き換えて input を出す（手で書き換えた時と同じ経路に乗せる） */
function mpkSetTa_(ta, v){
  ta.value=v;
  var ev;
  try{ ev=new Event('input',{bubbles:true}); }catch(e){ ev=document.createEvent('Event'); ev.initEvent('input',true,true); }
  ta.dispatchEvent(ev);
}
/* 薬剤名とメーカーだけ空に戻す（1回量・時間帯は続けて使えるよう残す） */
function mpkResetName_(){
  var inp=$('mpkName'); if(inp) inp.value='';
  mpk.pick=null; mpkRenderMaker_(); mpkRenderCand_(); mpkPaint_();
}
function mpkEditEnd_(){
  mpk.editIdx=-1; mpk.editOrig='';
  var a=$('mpkAdd'), c=$('mpkCancel'), n=$('mpkEditing');
  if(a) a.textContent='この行を追加';
  if(c) c.hidden=true;
  if(n){ n.hidden=true; n.textContent=''; }
  mpkRenderList_();
}
/* 「直す」: その行の薬剤名部分（medSplit_ の左側。分けられない行は行全体）を薬剤名欄へ入れる。
   ★置き換えるまで元の行は変えない */
function mpkEditStart_(i){
  var ta=mpkTa_(); if(!ta) return;
  var ls=mpkLines(ta.value);
  if(!(i>=0&&i<ls.length)) return;
  mpkClearErr_(); mpkMsg_('');
  /* 薬剤名欄に入れる名前は施設の候補と同じ切り出し（「メーカー」を残す）。安全な名前を取り出せない行は
     組み立てに入らず、行は変えずに下の欄へ案内する（2026-10-01 反証レビュー high:
     「◯◯錠5mg 1錠 眠前」の左側を名前にすると「眠前」が名前に残り、時間帯を変えても眠前が残ったまま 'ok' になる） */
  var nm='';
  if(mpkFxOk_()){ try{ nm=mpkEditName(ls[i]); }catch(e){ nm=''; } }
  if(!nm){
    /* 直し中の状態を終え、薬剤名・メーカーも空に戻す（前に直していた行の名前が残って二重に足されるのを防ぐ） */
    mpkEditEnd_(); mpkResetName_();
    mpkMsg_('この行は書き方が特殊なため、下の欄で直接直してください');
    var rg=mpkLineRange(ta.value, i);
    try{ ta.focus(); if(rg) ta.setSelectionRange(rg[0], rg[1]); }catch(e){}
    return;
  }
  mpk.editIdx=i; mpk.editOrig=ls[i];
  var inp=$('mpkName');
  if(inp) inp.value=nm;
  mpk.pick=null; mpkRenderMaker_();
  var a=$('mpkAdd'), c=$('mpkCancel'), n=$('mpkEditing');
  if(a) a.textContent='この行を置き換える';
  if(c) c.hidden=false;
  if(n){ n.hidden=false; n.textContent='直している行（'+(i+1)+'行目）：'+ls[i]; }
  mpkRenderList_(); mpkRenderCand_(); mpkPaint_();
  if(inp){ try{ inp.focus(); inp.scrollIntoView({block:'center',behavior:'auto'}); }catch(e){} }
}
/* 「この行を追加」／「この行を置き換える」。足りない物は欄のそばに理由を出して止める */
function mpkCommit_(){
  var ta=mpkTa_(); if(!ta) return;
  mpkClearErr_();
  /* 薬効辞書の部品（MedsEffect）が読めていない時は、作った行の時間帯を確かめられないので追加・置き換えを止める
     （2026-10-01 再点検で安全側へ変更。下の欄への手入力は従来どおりできる） */
  if(!mpkFxOk_()){
    mpkErr_('mpkErrAdd','部品を読み込めていないため、ここからは追加できません。画面を再読み込みするか、下の欄に直接書いてください');
    try{ $('mpkAdd').focus(); }catch(e){}
    return;
  }
  var c=mpkCur_();
  if(c.name.length<2){ mpkErr_('mpkErrName','薬剤名を2文字以上入れてください（候補に無い薬もそのまま使えます）。'); try{ $('mpkName').focus(); }catch(e){} return; }
  /* 「用法を手で書く」を使う時は1回量を必須にしない（行には手書きの用法だけが入る＝mpkLine のとおり） */
  if(!c.free&&!(c.dose>0)){
    mpkErr_('mpkErrDose','1回量を選んでください（「その他」は0.5刻みの数）。「用法を手で書く」に入れた時は不要です。');
    var d=$('mpkBox').querySelector('[data-mpk-dose]'); if(d) try{ d.focus(); }catch(e){}
    return;
  }
  if(!c.free&&!c.slots.length){
    mpkErr_('mpkErrWhen','飲む時間帯（朝・昼・夕・眠前）を選ぶか、「用法を手で書く」に入れてください。');
    var w=$('mpkBox').querySelector('[data-mpk-slot]'); if(w) try{ w.focus(); }catch(e){}
    return;
  }
  var line=mpkLine(c);
  if(!line){
    mpkErr_('mpkErrWhen','この組み合わせでは1行を作れません。食後か食前を選んでください。');
    var w2=$('mpkBox').querySelector('[data-mpk-slot]'); if(w2) try{ w2.focus(); }catch(e){}
    return;
  }
  /* ★最終ゲート（2026-10-01 反証レビュー high）: 時間帯をボタンで選んだ行は、既存の読み取りで確かめる。
     'ok' なのに選んだ時間帯と違う＝薬剤名の中の語が用法として読まれている。誤った時間帯のまま保存させない */
  /* 手書きの用法の時も、名前の中の語が用法として読まれていないかを確かめる（2026-10-01 再点検 medium） */
  if(c.free?(mpkFreeCk_(mpkHead_(c), c.free)==='mismatch'):(mpkCheck_(line, c.slots)==='mismatch')){
    mpkErr_('mpkErrName','薬剤名に『朝』『夕』などの言葉や『：』が入っているため、時間帯を正しく読み取れません。薬剤名を直してください');
    try{ $('mpkName').focus(); }catch(e){}
    return;
  }
  var msg;
  if(mpk.editIdx>=0){
    if(mpkLines(ta.value)[mpk.editIdx]!==mpk.editOrig){
      mpkEditEnd_(); mpkMsg_('直していた行が書き換わったため、置き換えをやめました。もう一度「直す」を押してください。');
      return;
    }
    var idx=mpk.editIdx;
    mpk.editIdx=-1; mpk.undo=null;
    mpkSetTa_(ta, mpkReplaceAt(ta.value, idx, line));
    msg=(idx+1)+'行目を置き換えました。';
  }else{
    mpk.undo=null;
    mpkSetTa_(ta, mpkAppend(ta.value, line));
    msg='1行追加しました。';
  }
  mpkEditEnd_();
  mpkResetName_();
  mpkMsg_(msg);
  try{ $('mpkName').focus(); }catch(e){}
}
/* 「中止」: その行を消す。confirm() は使わず、直後に「元に戻す」を1回分だけ出す */
function mpkStop_(i){
  var ta=mpkTa_(); if(!ta) return;
  var ls=mpkLines(ta.value);
  if(!(i>=0&&i<ls.length)) return;
  var before=ta.value, after=mpkRemoveAt(before, i);
  if(after===before) return;
  if(mpk.editIdx>=0){ mpkEditEnd_(); mpkResetName_(); }
  mpk.undo={before:before, after:after};
  mpkSetTa_(ta, after);
  mpkMsg_((i+1)+'行目を消しました：'+ls[i], true);
  var u=$('mpkUndo');
  if(u&&window.SUUndo&&window.SUUndo.renew) window.SUUndo.renew(u);   /* 続けて消した時も、いま出した帯として Command＋Z が効く（su-undo.js） */
  if(u) try{ u.focus(); }catch(e){}
}
function mpkUndo_(){
  var ta=mpkTa_(), u=mpk.undo;
  mpk.undo=null;
  if(!ta||!u){ mpkMsg_(''); return; }
  if(ta.value!==u.after){ mpkMsg_('その後に欄が書き換わったため、元に戻せませんでした。下の欄で直してください。'); return; }
  mpkSetTa_(ta, u.before);
  mpkMsg_('元に戻しました。');
}
/* textarea を（手でも・パネルからでも）書き換えた時。行一覧を描き直し、古くなった「元に戻す」「直す」を外す */
function mpkOnTa_(){
  var ta=mpkTa_(); if(!ta) return;
  if(mpk.undo&&ta.value!==mpk.undo.after){ mpk.undo=null; mpkMsg_(''); }
  if(mpk.editIdx>=0&&mpkLines(ta.value)[mpk.editIdx]!==mpk.editOrig){
    mpkEditEnd_(); mpkResetName_();
    mpkMsg_('直していた行が書き換わったため、直すのをやめました。');
  }
  mpkRenderList_();
}
/* openEdit から呼ぶ。編集画面を開くたびに状態を作り直す（前の方の入力途中の値を持ち越さない） */
function mpkInit_(){
  var box=$('mpkBox'), ta=mpkTa_();
  if(!box||!ta) return;
  mpk.pick=null; mpk.cands=[]; mpk.candSig=''; mpk.dose=null; mpk.unit='錠'; mpk.slots={}; mpk.meal='食後';
  mpk.editIdx=-1; mpk.editOrig=''; mpk.undo=null;
  if(window.MedsYakka&&Array.isArray(window.MedsYakka.items)) mpk.ld='ok';
  else if(mpk.ld!=='loading') mpk.ld='';
  if(mpk.flTimer){ clearInterval(mpk.flTimer); mpk.flTimer=0; }
  mpk.fl=(typeof fullMap!=='undefined'&&fullMap)?'ok':((typeof fullLoading!=='undefined'&&fullLoading)?'loading':'');
  if(mpk.fl==='loading') mpkFullWatch_();
  var inp=$('mpkName');
  inp.addEventListener('focus',function(){
    if(mpk.ld!=='ok') mpkLoad_();
    if(mpk.fl===''||mpk.fl==='ng') mpkFullLoad_();
  });
  /* 変換中（isComposing）も描く（ひらがな→カタカナの正規化で変換中から候補を出す元の設計）。押しかけたボタンが
     消えないよう、候補が前回と同じなら mpkRenderCand_ が DOM を作り直さない。確定（compositionend）でも描く */
  var onName=function(){
    if(mpk.pick&&inp.value!==mpk.pick.name){ mpk.pick=null; mpkRenderMaker_(); }
    mpkErr_('mpkErrName','');
    mpkRenderCand_(); mpkPaint_();
  };
  inp.addEventListener('input',onName);
  inp.addEventListener('compositionend',onName);
  $('mpkMaker').addEventListener('change',mpkPaint_);
  $('mpkFree').addEventListener('input',function(){ mpkErr_('mpkErrWhen',''); mpkPaint_(); });
  $('mpkDoseOther').addEventListener('input',function(){
    var v=this.value===''?NaN:Number(this.value);
    mpk.dose=(isFinite(v)&&v>0&&Math.abs(v*2-Math.round(v*2))<1e-9)?v:null;
    mpkErr_('mpkErrDose',''); mpkPaint_();
  });
  box.addEventListener('click',function(e){
    var t=e.target&&e.target.closest?e.target.closest('button'):null;
    if(!t||!box.contains(t)) return;
    var v;
    if((v=t.getAttribute('data-mpk-cand'))!==null){ mpkPick_(mpk.cands[parseInt(v,10)]); return; }
    if((v=t.getAttribute('data-mpk-dose'))!==null){ mpk.dose=Number(v); $('mpkDoseOther').value=''; mpkErr_('mpkErrDose',''); mpkPaint_(); return; }
    if((v=t.getAttribute('data-mpk-unit'))!==null){ mpk.unit=v; mpkPaint_(); return; }
    if(t.getAttribute('data-mpk-all')!==null){ mpkAllToggle_(mpk.slots); mpkErr_('mpkErrWhen',''); mpkPaint_(); return; }
    if((v=t.getAttribute('data-mpk-slot'))!==null){ mpk.slots[v]=!mpk.slots[v]; mpkErr_('mpkErrWhen',''); mpkPaint_(); return; }
    if((v=t.getAttribute('data-mpk-meal'))!==null){ mpk.meal=v; mpkPaint_(); return; }
    if((v=t.getAttribute('data-mpk-edit'))!==null){ mpkEditStart_(parseInt(v,10)); return; }
    if((v=t.getAttribute('data-mpk-stop'))!==null){ mpkStop_(parseInt(v,10)); return; }
    if(t.id==='mpkAdd'){ mpkCommit_(); return; }
    if(t.id==='mpkCancel'){ mpkEditEnd_(); mpkResetName_(); mpkMsg_(''); try{ $('mpkName').focus(); }catch(e2){} return; }
    if(t.id==='mpkUndo'){ mpkUndo_(); return; }
  });
  ta.addEventListener('input',mpkOnTa_);
  mpkMsg_('');
  mpkRenderMaker_(); mpkRenderCand_(); mpkRenderList_(); mpkPaint_();
}
/* ── 介護度の変更履歴（時系列・後編集可） ── */
function renderCareHistRows(){
  var box=$('careHistList');if(!box)return;var h='';
  var levels=['','要支援1','要支援2','要介護1','要介護2','要介護3','要介護4','要介護5','自立'];
  editing.careLevelHistory.forEach(function(s,i){
    h+='<div class="fam-row" data-ci="'+i+'" style="grid-template-columns:repeat(2,1fr)">'+
      '<div class="fld"><label>介護度</label><select data-ck="value">'+
        ((s.value&&levels.indexOf(String(s.value))<0)?'<option value="'+esc(s.value)+'" selected>'+esc(s.value)+'（既存値）</option>':'')+
        levels.map(function(x){return'<option value="'+esc(x)+'"'+(String(s.value||'')===String(x)?' selected':'')+'>'+esc(x)+'</option>'}).join('')+'</select></div>'+
      '<div class="fld"><label>変更日</label><input data-ck="changedAt" type="'+dtype(s.changedAt)+'" value="'+esc(s.changedAt||'')+'"></div>'+
      '<div class="fld"><label>認定日</label><input data-ck="certDate" type="'+dtype(s.certDate)+'" value="'+esc(s.certDate||'')+'"></div>'+
      '<div class="fld"><label>認定期間(開始)</label><input data-ck="certStart" type="'+dtype(s.certStart)+'" value="'+esc(s.certStart||'')+'"></div>'+
      '<div class="fld"><label>認定期間(終了)</label><input data-ck="certEnd" type="'+dtype(s.certEnd)+'" value="'+esc(s.certEnd||'')+'"></div>'+
      '<div class="fld full"><label>備考</label><input data-ck="note" value="'+esc(s.note||'')+'"></div>'+
      '<button class="fam-del" type="button" data-chdel="'+i+'" style="grid-column:1/-1">削除</button>'+
    '</div>';
  });
  box.innerHTML=h;
  Array.prototype.forEach.call(box.querySelectorAll('[data-chdel]'),function(b){b.addEventListener('click',function(){collectCareHist();editing.careLevelHistory.splice(parseInt(this.getAttribute('data-chdel')),1);renderCareHistRows()})});
}
function collectCareHist(){
  var box=$('careHistList');if(!box)return;
  Array.prototype.forEach.call(box.querySelectorAll('.fam-row'),function(row){
    var i=parseInt(row.getAttribute('data-ci'));if(isNaN(i)||!editing.careLevelHistory[i])return;
    Array.prototype.forEach.call(row.querySelectorAll('[data-ck]'),function(inp){
      editing.careLevelHistory[i][inp.getAttribute('data-ck')]=inp.value.trim?inp.value.trim():inp.value;
    });
  });
}
/* 編集画面で、新しい期間の履歴の行を今の介護度の欄（介護度・認定期間・認定日）へ入れる（保存はしない・2026-12-02）。
   履歴の行は消さない（備考・変更日・記録した人を残す。詳細画面は今と同じ期間の行を今の行にまとめて出す）。
   欄が受け取れない値（選択肢に無い介護度・日付でない日付）の時は、どの欄も変えずに止める（空の介護度で保存させない） */
function clhPromoteInEdit_(due){
  var box=$('editBox'); if(!box||!editing||!Array.isArray(editing.careLevelHistory)||!due) return false;
  collectCareHist();
  var s=editing.careLevelHistory[due.index];
  if(!s||!clhSame_(s,due.row)){ toast('履歴の行が変わったため入れられません。編集画面で手で入れてください'); return false; }   /* 開いた画面の行が違う時は何もしない（取り違えない） */
  var want={careLevel:clhNorm_(s.value), careCertStart:clhNorm_(s.certStart), careCertEnd:clhNorm_(s.certEnd), certDate:clhNorm_(s.certDate)};
  var keys=['careLevel','careCertStart','careCertEnd','certDate'], els={}, old={}, i, k;
  for(i=0;i<keys.length;i++){ k=keys[i]; els[k]=box.querySelector('[data-k="'+k+'"]'); if(!els[k]){ toast('介護度の欄が見つからないため入れられません。編集画面で手で入れてください'); return false; } old[k]={type:els[k].type,value:els[k].value}; }
  for(i=1;i<keys.length;i++){ k=keys[i]; if(want[k]&&!isISODate(want[k])){ toast('履歴の行の日付が読めないため入れられません。編集画面で手で入れてください'); return false; } }
  for(i=0;i<keys.length;i++){ k=keys[i]; if(i>0&&els[k].type==='text') els[k].type='date'; els[k].value=want[k]; }
  for(i=0;i<keys.length;i++){ k=keys[i];
    if(els[k].value!==want[k]){
      for(var j=0;j<keys.length;j++){ els[keys[j]].type=old[keys[j]].type; els[keys[j]].value=old[keys[j]].value; }
      toast('履歴の行の介護度を選択肢から選べないため入れられません。編集画面で手で入れてください'); return false;
    }
  }
  toast('新しい期間を今の介護度の欄へ入れました。「保存」を押すと反映します');
  return true;
}
/* ── 医療支援経過（訪問診療の受け皿。source='vma' は読み取り専用表示） ── */
function renderMedLogRows(){
  var box=$('medLogList');if(!box)return;var h='';
  editing.medicalSupportLog.forEach(function(s,i){
    var isVma=(s.source==='vma');
    h+='<div class="fam-row" data-mi="'+i+'" style="grid-template-columns:160px 1fr 1fr">'+
      '<div class="fld"><label>診察日</label><input data-mk="date" type="'+dtype(s.date)+'" value="'+esc(s.date||'')+'"'+(isVma?' readonly':'')+'></div>'+
      '<div class="fld"><label>担当医</label><input data-mk="doctor" value="'+esc(s.doctor||'')+'"'+(isVma?' readonly':'')+'></div>'+
      '<div class="fld"><label>医療機関</label><input data-mk="clinic" value="'+esc(s.clinic||'')+'"'+(isVma?' readonly':'')+'></div>'+
      '<div class="fld full"><label>内容'+(isVma?' <span style="color:var(--pri-d);font-size: 0.6875rem">（訪問診療より取込）</span>':'')+'</label><textarea data-mk="text" style="min-height:56px"'+(isVma?' readonly':'')+'>'+esc(s.text||'')+'</textarea></div>'+
      (isVma?'':'<button class="fam-del" type="button" data-mdel="'+i+'" style="grid-column:1/-1">削除</button>')+
    '</div>';
  });
  box.innerHTML=h;
  Array.prototype.forEach.call(box.querySelectorAll('[data-mdel]'),function(b){b.addEventListener('click',function(){collectMedLog();editing.medicalSupportLog.splice(parseInt(this.getAttribute('data-mdel')),1);renderMedLogRows()})});
}
function collectMedLog(){
  var box=$('medLogList');if(!box)return;
  Array.prototype.forEach.call(box.querySelectorAll('.fam-row'),function(row){
    var i=parseInt(row.getAttribute('data-mi'));if(isNaN(i)||!editing.medicalSupportLog[i])return;
    Array.prototype.forEach.call(row.querySelectorAll('[data-mk]'),function(inp){
      editing.medicalSupportLog[i][inp.getAttribute('data-mk')]=inp.value.trim?inp.value.trim():inp.value;
    });
    if(!editing.medicalSupportLog[i].source)editing.medicalSupportLog[i].source='manual';
  });
}
function renderFamRows(){
  var box=$('famList');var h='';
  editing.family.forEach(function(f,i){
    h+='<div class="fam-row" data-i="'+i+'">'+
      '<div class="fld"><label>氏名</label><input data-fk="name" value="'+esc(f.name)+'"></div>'+
      '<div class="fld"><label>続柄</label><input data-fk="relation" value="'+esc(f.relation)+'"></div>'+
      '<div class="fld"><label>役割（KP/金銭管理等）</label><input data-fk="role" value="'+esc(f.role)+'"></div>'+
      '<div class="fld"><label>電話番号</label><input data-fk="phone" value="'+esc(f.phone)+'"></div>'+
      // 住所は郵便番号・番地・建物名で複数行になることがある。input だと改行が除去され、
      // 開いて保存しただけで行構成が失われるため textarea にする。
      '<div class="fld full"><label>住所</label><textarea data-fk="address" rows="2">'+esc(f.address)+'</textarea></div>'+
      /* ★プルダウンからチェックボックスへ（2026-09-07 指示）。押す回数が減り、
         入っているかどうかが一目で分かる。押せる範囲は44pxを確保する（介護現場要件2） */
      /* ★外側は label にしない（for も包含も無い label は、読み上げに宛先の無いラベルとして出る）。
         押せる範囲44pxは .fchk 側で確保している。 */
      '<div class="fld"><span class="lb">連絡先の区分</span>'+
        '<label class="fchk"><input type="checkbox" data-fk="emergency"'+(f.emergency?' checked':'')+'><span>緊急連絡先</span></label>'+
        '<label class="fchk"><input type="checkbox" data-fk="kp"'+(f.kp?' checked':'')+'><span>KP（キーパーソン）</span></label>'+
      '</div>'+
      famContactFields_(f,i)+
      '<button class="fam-del" type="button" data-del="'+i+'">削除</button>'+
    '</div>';
  });
  box.innerHTML=h;
  Array.prototype.forEach.call(box.querySelectorAll('[data-del]'),function(b){b.addEventListener('click',function(){collectFam();editing.family.splice(parseInt(this.getAttribute('data-del')),1);renderFamRows()})});
}
/* 家族ごとの連絡の順番（1〜3）・つながりやすい時間帯・連絡の方法（2026-12-13 本人指示・選択肢と文は仮置き）。
   決まりと選択肢は fam-contact-calc.js（FamContactCalc）。選択肢に無い前の値は消さずに1つ目に足して出す。
   電話番号はここでは今までどおりの欄のまま（事故報告書・受診連絡の候補にだけ出し、紙・一覧には出さない） */
function famContactFields_(f,i){
  var C=typeof window!=='undefined'?window.FamContactCalc:null; if(!C) return '';
  var ord=C.orderOf(f), met=String(f.contactMethod==null?'':f.contactMethod).trim();
  var id='famCo'+i, idT='famCt'+i, idM='famCm'+i;
  var oo='<option value=""'+(ord?'':' selected')+'>（決めていない）</option>'+C.ORDERS.map(function(o){return '<option value="'+o+'"'+(ord===o?' selected':'')+'>'+o+'番</option>'}).join('');
  var ms=C.METHODS.slice(); if(met&&ms.indexOf(met)<0) ms.unshift(met);
  var mo='<option value=""'+(met?'':' selected')+'>（決めていない）</option>'+ms.map(function(m){return '<option value="'+esc(m)+'"'+(met===m?' selected':'')+'>'+esc(m)+'</option>'}).join('');
  return '<div class="fld"><label for="'+id+'">連絡の順番</label><select id="'+id+'" data-fk="contactOrder">'+oo+'</select></div>'+
    '<div class="fld"><label for="'+idM+'">連絡の方法</label><select id="'+idM+'" data-fk="contactMethod">'+mo+'</select></div>'+
    '<div class="fld full"><label for="'+idT+'">つながりやすい時間帯</label><input id="'+idT+'" data-fk="contactTime" maxlength="'+C.MAX.contactTime+'" value="'+esc(f.contactTime==null?'':f.contactTime)+'"></div>';
}
function collectFam(){
  Array.prototype.forEach.call($('famList').querySelectorAll('.fam-row'),function(row){
    var i=parseInt(row.getAttribute('data-i'));if(isNaN(i)||!editing.family[i])return;
    Array.prototype.forEach.call(row.querySelectorAll('[data-fk]'),function(inp){
      var k=inp.getAttribute('data-fk');
      /* チェックボックスは checked を見る（value は 'on' 固定なので value で見ると必ず true になる） */
      editing.family[i][k]=(k==='emergency'||k==='kp')?!!inp.checked:inp.value.trim();
    });
  });
}
function collectForm(){
  var rec={};
  Array.prototype.forEach.call($('editBox').querySelectorAll('[data-k]'),function(inp){
    var k=inp.getAttribute('data-k');var v=inp.value;
    if(k==='active'){rec.active=(v!=='退去');return}
    if(k==='welfare'){rec.welfare=!!v;return}
    /* 支援経過（自由記載）は書いたままを残す（先頭の字下げを消さない）。末尾の空白・改行だけ外す（2026-12-08） */
    if(k==='supportFree'){rec.supportFree=String(v==null?'':v).replace(/\s+$/,'').slice(0,SFREE_MAX);return}
    rec[k]=(typeof v==='string')?v.trim():v;
  });
  rec.rhythm={};
  Array.prototype.forEach.call($('editBox').querySelectorAll('[data-rhythm]'),function(inp){if(inp.value)rec.rhythm[inp.getAttribute('data-rhythm')]=inp.value});
  // 入力欄が描画されていない場合は既存値を温存する（部分フォームでの全消しを防ぐ安全側フォールバック）
  /* デイ利用日は 2026-08-19 に入力欄を廃止した（案②）。★既存の値は必ず引き継ぐ。
     引き継がないと、編集画面で保存しただけで dataJson から消える（GAS は丸ごと置き換えるため）。
     BF_LEGACY_KEYS の7項目とまったく同じ作法。 */
  if(editing.dayUse)rec.dayUse=editing.dayUse;
  var csEls=$('editBox').querySelectorAll('[data-consent]');
  if(csEls.length){rec.consents={};Array.prototype.forEach.call(csEls,function(inp){var v=(inp.value||'').trim();if(v)rec.consents[inp.getAttribute('data-consent')]=v})}
  else if(editing.consents)rec.consents=editing.consents;
  /* アレルゲン・禁食（2026-10-22 代表者の決定）。欄が描かれている時は必ず配列で送る（何も選ばなければ []）。
     描かれていない時は既存値を引き継ぐ（dayUse と同じ作法）。★画面で選べる符号は既知の一覧で照合する。
     画面が知らない既存の符号（後で品目を増やした時に、古い画面で保存した場合など）は消さずに残す（2026-10-22・印刷しない欄 printHide と同じ作法） */
  var algAt=$('editBox').querySelectorAll('[data-algtag]'), algFt=$('editBox').querySelectorAll('[data-forbtag]');
  if(algAt.length||algFt.length){
    var algOn=function(els,attr){ var o=[]; Array.prototype.forEach.call(els,function(el){ if(el.checked)o.push(el.getAttribute(attr)); }); return o; };
    var algBoth=ALG_ALLERGENS.concat(algForbiddenList_());   /* 反対側の一覧の符号は「知らない符号」として残さない */
    rec.allergenTags=algKeepUnknown_(algPick_(algOn(algAt,'data-algtag'),ALG_ALLERGENS),editing.allergenTags,algBoth);
    rec.forbiddenTags=algKeepUnknown_(algPick_(algOn(algFt,'data-forbtag'),algForbiddenList_()),editing.forbiddenTags,algBoth);
  }else{
    if(editing.allergenTags!==undefined)rec.allergenTags=editing.allergenTags;
    if(editing.forbiddenTags!==undefined)rec.forbiddenTags=editing.forbiddenTags;
  }
  /* ── 入居者基本情報（様式）の回収（2026-08-12）──
     入力欄が描画されていない時は既存値を温存する（部分フォームでの全消し防止・dayUse と同じ作法） */
  var bfEls=$('editBox').querySelectorAll('[data-bfck],[data-bftx],[data-bfsel],[data-bfradio]');
  if(bfEls.length){
    var bfTmp={};
    Array.prototype.forEach.call($('editBox').querySelectorAll('[data-bfck]'),function(el){
      bfSet(bfTmp,el.getAttribute('data-bfck'),!!el.checked);
    });
    Array.prototype.forEach.call($('editBox').querySelectorAll('[data-bftx],[data-bfsel]'),function(el){
      bfSet(bfTmp,el.getAttribute('data-bftx')||el.getAttribute('data-bfsel'),bfStr(el.value));
    });
    Array.prototype.forEach.call($('editBox').querySelectorAll('[data-bfradio]'),function(el){
      if(el.checked) bfSet(bfTmp,el.getAttribute('data-bfradio'),bfStr(el.value));
    });
    /* 病名は3つとも空の行を落とす（＝行を消す唯一の手段。誤削除のボタンを作らない） */
    rec.diseases=bfArr(bfTmp.diseases).map(function(d){
      d=bfObj(d);
      return {name:bfStr(d.name),onset:bfStr(d.onset),hospital:bfStr(d.hospital)};
    }).filter(function(d){ return d.name||d.onset||d.hospital; });
    rec.services={};
    BF_SERVICES.forEach(function(p){
      var s=bfObj(bfTmp.services && bfTmp.services[p[0]]);
      if(s.on||bfStr(s.name)) rec.services[p[0]]={on:!!s.on,name:bfStr(s.name)};
    });
    rec.adlGrid   = bfPrune(bfTmp.adlGrid);
    rec.moveAid   = bfPrune(bfTmp.moveAid);
    rec.bathPlace = bfPrune(bfTmp.bathPlace);
    rec.excreteWay= bfPrune(bfTmp.excreteWay);
    rec.bpsd      = bfPrune(bfTmp.bpsd);
    rec.night     = bfPrune(bfTmp.night);
    rec.medLevel  = bfStr(bfTmp.medLevel);
    rec.medExists = bfStr(bfTmp.medExists);
    rec.medContent= bfStr(bfTmp.medContent);
    rec.commLevel = bfStr(bfTmp.commLevel);
    rec.dementiaExists     = bfStr(bfTmp.dementiaExists);
    rec.shortMemory        = bfStr(bfTmp.shortMemory);
    rec.decisionAbility    = bfStr(bfTmp.decisionAbility);
    rec.communicateAbility = bfStr(bfTmp.communicateAbility);
    rec.nightSleepMed = bfStr(bfTmp.nightSleepMed);   /* 薬剤名は night の外（現場へ渡さない） */
    rec.formNote    = bfStr(bfTmp.formNote);
    rec.infoConsent = !!bfTmp.infoConsent;
    /* 以後この方は「様式で入力済み」として扱い、旧自由文からの推定を止める。
       これを立てないと「—」に戻した項目が次の表示で復活する */
    rec.bfSaved = true;
  }else{
    BF_FORM_KEYS.forEach(function(k){ if(editing[k]!==undefined) rec[k]=editing[k]; });
  }
  /* 様式へ置き換えた旧項目には入力欄が無い。引き継がないと保存のたびに消える
     （GAS は dataJson を丸ごと置き換えるため）。現場タブレットの安全情報にも使われている値なので、
     消すと現場のフェイスシートから移動・服薬管理・問題行動が空になる。 */
  BF_LEGACY_KEYS.forEach(function(p){ if(editing[p[0]]!==undefined) rec[p[0]]=editing[p[0]]; });
  /* 対象アプリ。チェック欄が描かれている時だけ欄から集める。欄が無い時は開いた時の値をそのまま引き継ぐ
     （空の配列で送ると名簿の対象アプリの列が空になり、「未設定＝全アプリに表示」に戻るため・2026-11-11） */
  var tgEls=$('editBox').querySelectorAll('[data-target]');
  if(tgEls.length){
    rec.targetApps=[];
    Array.prototype.forEach.call(tgEls,function(inp){if(inp.checked)rec.targetApps.push(inp.getAttribute('data-target'))});
  }else if(Array.isArray(editing.targetApps))rec.targetApps=editing.targetApps.slice();
  /* 印刷しない欄（2026-08-17）。入力欄が描画されていない時は既存値を温存する
     （部分フォームでの全消し防止・dayUse / consents と同じ作法）。
     ★1つもチェックが無ければキー自体を持たせない＝「全部印刷する」に戻る。
     ★★画面にチェック欄が無いキー（＝この版の PRINT_SECS に無い欄）は必ず温存する。
       将来 欄を増やした後、GitHub Pages のキャッシュで旧版のまま動いている端末がその方を
       保存すると、丸ごと作り直しでは新しい欄の伏せ指定が消え、次の印刷から紙に載る。
       倒れる向きが情報漏えい側なので、知らないものは触らない（multi-device-sync 原則3・4）。 */
  var psEls=$('editBox').querySelectorAll('[data-psec]');
  if(psEls.length){
    var psOn=[], psKnown={};
    Array.prototype.forEach.call(psEls,function(inp){
      var k=inp.getAttribute('data-psec'); psKnown[k]=1;
      if(inp.checked)psOn.push(k);
    });
    var psOld=(editing.printHide&&Array.isArray(editing.printHide.secs))?editing.printHide.secs:[];
    psOld.forEach(function(k){ if(!psKnown[k]&&psOn.indexOf(k)<0)psOn.push(k) });
    if(psOn.length)rec.printHide={secs:psOn};
  }else if(editing.printHide)rec.printHide=editing.printHide;
  collectMedsPast();
  rec.medsPastLog=editing.medsPastLog.filter(function(s){return s&&(s.date||s.text)});
  collectFam();
  rec.family=editing.family.filter(function(f){return f.name||f.phone||f.address});
  collectSupport();
  rec.supportLog=editing.supportLog.filter(function(s){return s&&(s.date||s.text)});
  // 介護度の変更履歴：手動編集を回収し、介護度か認定期間が変わっていれば変更前を自動で残す
  //   ★足すのは【保存する側】だけ（画面の行と配列をずらさない。上の clhEntryFor_ を参照）
  //   ★認定日だけを入れた手入力行を落とさないよう certDate も残す条件に入れる（2026-09-19 レビュー L-1）
  collectCareHist();
  var clhNew=clhEntryFor_(rec);
  rec.careLevelHistory=(clhNew?[clhNew]:[]).concat(editing.careLevelHistory)
    .filter(function(s){return s&&(s.value||s.changedAt||s.note||s.certStart||s.certEnd||s.certDate)});
  // 医療支援経過（訪問診療の受け皿）
  collectMedLog();
  rec.medicalSupportLog=editing.medicalSupportLog.filter(function(s){return s&&(s.date||s.text)});
  rec.id=editing.id;
  // 訪問診療連携キー（xref.vma.patientId）
  var vmaInp=$('editBox').querySelector('[data-xref-vma-pid]');
  if(vmaInp){var pid=(vmaInp.value||'').trim();editing.xref=editing.xref||{};editing.xref.vma=editing.xref.vma||{};if(pid)editing.xref.vma.patientId=pid;else delete editing.xref.vma.patientId;if(editing.xref.vma&&!Object.keys(editing.xref.vma).length)delete editing.xref.vma;}
  if(editing.xref&&Object.keys(editing.xref).length)rec.xref=editing.xref;
  // 移行時の退避データは画面に入力欄が無いため、rec に引き継がないと保存のたびに消える
  if(editing.unmappedRaw&&editing.unmappedRaw.length)rec.unmappedRaw=editing.unmappedRaw;
  /* ★入院の状態（hospitalized / hospitalizedAt / stateLog）は【送らない】（2026-10-02 本人指示）。
     書き手は setState だけ（入院/退院ボタン・週間計画・排泄記録）。入居者マスタGASの saveResident は、
     送られてこなかったこの3キーを保存の時点の値で残す（SAVE_PRESERVE・2026-08-08〜。本番と正本の一致は 2026-10-02 に照合済み）。
     直す前は編集画面を開いた時点の値を引き継いで送っていたため、
       ・入院/退院ボタンの応答を待つ間に「✏️編集」を押して保存すると、押した入院/退院が取り消される
       ・編集画面を開いている間に他の端末・他のアプリで入院/退院が切り替わると、保存で元に戻る
     が起きていた。入居者マスタGASの setState（この画面の入院/退院ボタン・週間計画）は保存と同じロックで順に処理されるので、
     どちらが先に届いても入院の値は残る。★排泄記録GASはマスタの表へ直接書く別のスクリプトで、このロックを通らない。
     保存がサーバーで読んでから書くまでの1秒未満に排泄記録が入院を書くと、その分は消えうる（直す前は編集画面を開いている間ずっとだった）。
     ★新規登録は元から3キーを持たない（従来どおり）。保存後に GAS が返す記録には残した値が入る（afterSaveOk_ はそれで描く）。
     ★入力欄から同じ名前が紛れ込んでも送らないよう、ここで必ず外す */
  delete rec.hospitalized; delete rec.hospitalizedAt; delete rec.stateLog;
  // ホワイトリスト適用
  var clean={};ALLOWED_KEYS.forEach(function(k){if(rec[k]!==undefined)clean[k]=rec[k]});
  return clean;
}
function saveResident(){
  var rec=collectForm();
  if(!rec.name){toast('⚠️ 氏名は必須です');return}
  /* 家族の連絡の順番は1人に1つ（同じ順番が2人にある・氏名の無い人に順番がある時は保存しない・2026-12-13 本人指示） */
  var FCC=typeof window!=='undefined'?window.FamContactCalc:null;
  if(FCC&&Array.isArray(rec.family)){
    var fcErr=FCC.check(rec.family);
    if(fcErr.length){ SUDialog.alert('家族の連絡の順番を確かめてください。\n'+fcErr.join('\n')); return; }
  }
  /* 対象アプリを3つ全部外した保存は止める（全部外すと名簿の対象アプリの列が空になり、すべてのアプリに表示される扱いに戻るため。
     一括編集と同じ決まり・2026-11-11 本人指示） */
  if(Array.isArray(rec.targetApps)&&!rec.targetApps.length){
    SUDialog.alert('チェックを1つ以上入れてください。\n全部外すと、すべてのアプリに表示されてしまいます。');
    return;
  }
  if(!rmOn_()){toast('⚠️ 入居者マスタの接続先が入っていません。接続設定の「入居者マスタ・フェイスシート」にURLと合言葉を入れてください（画面下の「☁️ 同期設定」からも入れられます）');return}
  rec.updatedAt=new Date().toISOString();
  if(typeof rmWho_==='function'){ rec.updatedBy=rmWho_(); rec.updatedByAt=rec.updatedAt; }   /* 最後に直した人（GAS は dataJson に丸ごと残す） */
  /* ★baseUpdatedAt は record の外に添える（旧GASは未知の項目を無視＝後方互換。
     record 内に入れると旧GASが dataJson へ焼き込んでしまう）。新規(idなし)や
     解釈できない値は送らない＝GAS側も従来動作。 */
  var body={action:'saveResident',record:rec};
  if(isFinite(Date.parse(editBaseUpdatedAt))) body.baseUpdatedAt=editBaseUpdatedAt;
  var dg=devGen;   // 出した時の世代（後処理 afterSaveOk_ が、切り替え後に届いた応答か見分ける）（2026-10-01）
  var ed=editing;  // 保存を出した時の編集対象（切り替え後に届いた時、この編集画面だけを閉じる）（2026-10-01）
  var seqAtSave=(typeof openResident==='function'&&openResident.seq)||0;   // 保存を出した時の開く回の番号（待つ間に別の方を開いたら、届いた保存の結果で画面を替えない・反証レビュー 2026-12-03）
  $('saveBtn').disabled=true;setSync('保存中…');
  rmAccessToken_().then(function(at){ if(at) body.accessToken=at; return apiPost(body); }).then(function(d){   /* 証明を添える（2026-10-13） */
    var saved=(d&&d.record)||d;
    setSync('保存OK','ok');toast('✅ 保存しました');
    /* ★切り替えをはさんで届いた応答が、その後に開いた別の方の編集画面の照合用の時刻を書き換えないように。
       事務所PCのままなら常に dg===devGen なので従来どおり（2026-10-01） */
    /* 照合の時刻は保存を出した編集画面のままの時だけ書く（待つ間に開き直した別の編集画面の時刻を書き換えると、古い中身が競合で止まらずに書かれる・反証レビュー 2026-12-03） */
    if(editing===ed) editBaseUpdatedAt=String((saved&&saved.updatedAt)||rec.updatedAt||'');
    afterSaveOk_(rec,saved,dg,ed,seqAtSave);
  }).catch(function(e){
    /* ★楽観ロックの競合（GAS §14）。サーバーは1文字も書いていないと確定しているので、
       §13の「実は書けているかも」の取り直し確認はしない（取り直すと他端末の版で
       「サーバー側にも入っていない」と誤案内してしまう）。入力は画面に残す。 */
    var m0=String((e&&e.message)||e);
    /* ★サーバーが中身を見て断った保存（2026-10-17・GAS の入口の守り：氏名が空・項目が少なすぎる・控えを残せない）。
       1文字も書いていないと確定しているので、取り直しの確認には進まず、断った理由をそのまま見せる。入力は画面に残す */
    var rf=m0.indexOf('refused:');
    if(rf>=0){
      setSync('保存を止めました','err');
      SUDialog.alert('⚠️ 保存を止めました（1文字も書き込んでいません。この画面の内容は残っています）。\n\n'+m0.slice(rf+8).trim());
      return;
    }
    if(m0.indexOf('conflict')>=0){
      setSync('競合','err');
      SUDialog.alert('⚠️ 他の端末がこの方を先に保存しています。\nこの画面の内容は保存されていません（1文字も書き込んでいません）。\n\n次の手順で直し直してください：\n1) いま直した箇所を控える（メモ・スクリーンショット）\n2) 一覧に戻って開き直し、最新の内容を確かめる\n3) 必要な箇所をもう一度直して保存する\n\n※開き直さずにもう一度保存しても、同じ理由で保存できません。');
      return;
    }
    /* ★新規登録（番号がまだ無い方）は、下の取り直しで確かめられない（2026-09-23）。
       番号はサーバーが保存の時に振るので、画面はまだ知らない。番号なしで getResident を引くと
       必ず「無い」と返り、「サーバー側にも入っていない」と誤って断定してしまう。
       それを信じて入れ直すと、1回目が実は入っていた時に別の番号で二重登録になる
       （タイムアウト・302 の後でも起きていた穴。ロック解放前の flush を確かめられなかった時も同じ形）。
       どちらとも言えないので「確認できず」に回す。新規の判定は gas/master.gs の saveResident が
       新しい番号を振る条件（null・未定義・空文字）と同じにする。 */
    if(rec.id==null||rec.id===''){
      setSync('確認できず','err');
      toast('⚠️ 保存できたか確認できませんでした。画面を再読み込みして、内容が入っているか確かめてください（もう一度保存する前に必ず確認）');
      return;
    }
    /* ★保存が「失敗」と返っても、サーバーには書かれていることがある（data-contracts §13・2026-08-19 実測）。
       GAS の /exec は 302 を返し、fetch がそれを GET で追うと doGet が合言葉なしで走って
       「認証エラー」を返す。doPost の実行そのものは完了している。タイムアウトでも同じ形になる。
       ここで「失敗しました」とだけ出すと、職員は同じ保存をやり直す＝二重反映と混雑の悪化を招く。
       **必ず取り直して、実際に入っているかを確かめてから表示を決める。** */
    setSync('確認中…');
    return apiGet({action:'getResident',id:rec.id},25000).then(function(d){
      var got=(d&&d.record)||null;
      if(got&&saveStampSame_(got.updatedAt,rec.updatedAt)){
        setSync('保存OK','ok');
        toast('✅ 保存しました（通信の応答は届きませんでしたが、保存されていることを確認しました）');
        if(editing===ed) editBaseUpdatedAt=String(got.updatedAt||'');   // 同上（別の方・開き直した編集画面へ書き込まない）
        afterSaveOk_(rec,got,dg,ed,seqAtSave);
        return;
      }
      /* ★取り直した更新時刻が送った時刻より1秒以上新しい時は、この保存の後に一括編集・食形態一覧・訪問診療の
         定期薬などの部分更新が書いた（2026-11-11 からこれらも更新時刻を進める）かもしれない＝今回の保存が入ったかは
         どちらとも言えない。「入っていない」と断定せず「確認できず」に回す（断定するとやり直しで二重反映になる） */
      var pg=got?Date.parse(got.updatedAt):NaN, ps=Date.parse(rec.updatedAt);
      if(isFinite(pg)&&isFinite(ps)&&pg-ps>=1000){
        setSync('確認できず','err');
        toast('⚠️ 保存できたか確認できませんでした。画面を再読み込みして、内容が入っているか確かめてください（もう一度保存する前に必ず確認）');
        return;
      }
      setSync('保存失敗','err');
      toast('⚠️ 保存できませんでした（サーバー側にも入っていないことを確認しました）。もう一度お試しください');
    }).catch(function(){
      /* 確認そのものができなかった＝どちらとも言えない。「失敗した」と断定しない。
         断定すると、実際には保存できている時にやり直して二重反映になる */
      setSync('確認できず','err');
      toast('⚠️ 保存できたか確認できませんでした。画面を再読み込みして、内容が入っているか確かめてください（もう一度保存する前に必ず確認）');
    });
  }).then(function(){$('saveBtn').disabled=false});
}
/* 保存の目印の照合。updatedAt はクライアントが決めた値をGASがそのまま書くので、
   これが一致すれば「今回の保存が入った」と言い切れる。
   ★スプレッドシートは ISO 文字列を日付セルへ自動変換することがあるので、
     文字列一致ではなく【時刻として】比べる（1秒未満の差は同一とみなす）。 */
function saveStampSame_(a,b){
  var pa=Date.parse(a), pb=Date.parse(b);
  return isFinite(pa)&&isFinite(pb)&&Math.abs(pa-pb)<1000;
}
/* 一括保存の「実物確認」。送った変更(changes)とサーバーの現物(rows)を突き合わせ、
   全項目一致した方だけを「保存済み」と判定する。判定を純関数に切り出すのは
   check/unit/master_confirm_test.js で機械検証するため（画面の配線はここを呼ぶだけにする）。
   ★真偽値はサーバーが boolean、送信側が文字列のことがあるため String() で寄せて比べる。 */
/* 家族の配列を、比較できる形に揃える。★サーバーの _famNorm（gas/master.gs）と同じ規則。
   食い違うと「送ったのに一致しない」＝いつまでも未保存の色が残る。 */
function famCmp_(v){
  if(Object.prototype.toString.call(v)!=='[object Array]') return [];
  var K=['name','relation','role','phone','address','emergency','kp','contactOrder','contactTime','contactMethod'], out=[];   /* 連絡の3つ（2026-12-13）も GAS の _famNorm と同じ */
  for(var i=0;i<v.length;i++){
    var f=v[i]; if(!f||typeof f!=='object') continue;
    var o={};
    for(var j=0;j<K.length;j++){
      var k=K[j];
      o[k]=(k==='emergency'||k==='kp')?!!bulkTruthy(f[k]):String(f[k]==null?'':f[k]).trim();
      if(k==='contactOrder'&&!/^[123]$/.test(o[k])) o[k]='';
      if(k==='contactTime') o[k]=o[k].slice(0,40);
      if(k==='contactMethod') o[k]=o[k].slice(0,20);
    }
    if(o.name===''&&o.phone===''&&o.address==='') continue;
    out.push(o);
  }
  return out;
}
/* 対象アプリの配列を比べる形にそろえる（APP_TARGETS の順・知らない値と重複は落とす）。配列でなければ空 */
function appsCmp_(v){
  var a=(Object.prototype.toString.call(v)==='[object Array]')?v:[], out=[];
  for(var j=0;j<APP_TARGETS.length;j++) if(a.indexOf(APP_TARGETS[j][0])>=0) out.push(APP_TARGETS[j][0]);
  return out;
}
function verifyAppliedRows_(changes,rows){
  var byId={},i;
  for(i=0;i<(rows||[]).length;i++){ var r=rows[i]; if(r&&r.id!=null) byId[String(r.id)]=r; }
  var applied=[],kept=[];
  for(i=0;i<(changes||[]).length;i++){
    var c=changes[i]; if(!c||c.id==null){ continue; }
    var sv=byId[String(c.id)], ok=!!sv;
    /* ★保存データが壊れている行(broken)は全項目を空で返してくるため、「空にする指定」と一致してしまう。保存済みと認めない */
    if(ok&&sv.broken===true) ok=false;
    if(ok){ for(var k in c.fields){ if(!Object.prototype.hasOwnProperty.call(c.fields,k)) continue;
      /* ★家族は配列。String() で比べると両方 "[object Object]" になり、
         【入っていなくても「保存済み」と判定する】。中身で比べる（2026-09-07）。 */
      if(k==='family'){
        if(JSON.stringify(famCmp_(sv[k]))!==JSON.stringify(famCmp_(c.fields[k]))){ ok=false; break; }
        continue;
      }
      /* ★対象アプリも配列。並びをそろえて中身で比べる。サーバーに無い（未設定）時は「3つ全部」とみなさず未保存に残す */
      if(k==='targetApps'){
        if(Object.prototype.toString.call(sv[k])!=='[object Array]'||
           JSON.stringify(appsCmp_(sv[k]))!==JSON.stringify(appsCmp_(c.fields[k]))){ ok=false; break; }
        continue;
      }
      if(String(sv[k]==null?'':sv[k])!==String(c.fields[k]==null?'':c.fields[k])){ ok=false; break; } } }
    (ok?applied:kept).push(String(c.id));
  }
  return {applied:applied,kept:kept};
}
/* 保存が通った後の共通処理（正常応答でも、取り直しで確認できた時でも同じことをする）。
   ★2026-08-19: ここで openResident() を呼んで【同じ内容をもう一度サーバーから取り直していた】。
     GAS 1往復は実測 1〜3.5秒かかるので、保存のたびに丸ごと1往復ぶん待たされていた
     （実行ログでもサーバー側は健全＝遅さの実体はクライアントの往復回数だった）。
     GAS が返す record は「保全キーを引き継いだ後の確定値」＝取り直したものと同じなので、
     それで画面を組み立てる。
   ★ただし応答に record が無い／id が取れない時は、従来どおり取り直す（安全側）。 */
function afterSaveOk_(rec,saved,dg,ed,seqAtSave){
  /* dg を渡さない呼び出し・dg が今の devGen と同じ時は従来どおり */
  if(dg!==undefined&&dg!==devGen){
    /* ★保存の応答を待つ間に端末が現場用へ切り替わった（2026-10-01）。保存そのものは済んでいて知らせ（トースト）も出ている。
       名簿の書き換えと詳細画面への切り替え（開いていた方の記録を入れ直して描く）はしない。名簿は次の取り直しで最新になる。
       ★ただし編集画面は閉じる。開いたままだと、事務所PCへ戻した後にもう一度保存でき、新規登録は別の番号で二重に登録される。
         閉じるのは「この保存を出した編集画面がまだ開いている時」だけ（その後に開いた別の方の編集画面は閉じない） */
    bkMarkStale_();   /* 帳票の控えが古くなった印は立てる（事務所PCへ戻した後、認定期限が保存前のまま「最新」に見えないように） */
    /* ★現場用のまま／ダイアログを開いている時は、閉じる時に「戻る」（history.back）を出さない。出すと、管理者がブロック画面から
       開いた同期設定を popstate が勝手に閉じ、直後の読み込み直しとも競り合う（saveSyncCfg が closeSync を通さないのと同じ理由）。
       その時に積んだままの履歴の段は、popstate と起動時の処理が消費する */
    if(ed&&editing===ed&&$('sc-edit')&&$('sc-edit').classList.contains('on')){
      /* ★「戻る」を出さないのは、現場用のままの時と、何かのダイアログ（同期設定・一括編集など）を開いている最中だけ。
         事務所PCへ戻った後なら、従来どおり「戻る」で積んだ段を消費する（消費しないと、一覧で「戻る」を
         1回押しても何も起きない状態が残る）（2026-10-02） */
      if(getDeviceRole()==='field'||navTopModal()){
        _navInPop=true;
        try{ showScreen('list'); }finally{ _navInPop=false; }
      }else showScreen('list');
    }
    /* ブロックだけにしていた理由（未保存）がもう無ければ、読み込み直して起動時のガードに任せる。
       ★管理者が同期設定を開いている最中は読み込み直さない（事務所PCへ戻す操作の途中で画面を失わせない） */
    if(getDeviceRole()==='field'&&devBlocked_&&!devDirty_().length&&!($('mSync')&&$('mSync').classList.contains('on'))) devReload_();
    return;
  }
  var full=(saved&&saved.id!=null&&saved.name!=null)?saved:null;
  var row=normRosterRow(full||rec);
  var idx=-1;for(var i=0;i<roster.length;i++){if(String(roster[i].id)===String(row.id)){idx=i;break}}
  /* ★応答が不十分で送った内容（rec）から行を作った時は、入院の印を名簿の今の値から引き継ぐ。
     編集画面は入院の3キーを送らない（collectForm・2026-10-02）ので、rec から作ると入院の印が抜け、
     一覧と共有名簿でその方の入院が一時的に消える */
  if(!full&&idx>=0&&!('hospitalized' in row)&&('hospitalized' in roster[idx])) row.hospitalized=roster[idx].hospitalized;
  if(idx>=0)roster[idx]=row;else roster.push(row);
  saveRosterCache();writeCommonRoster();
  bkMarkStale_();   /* 帳票の控え（getBulk）が古くなった印。認定期限は次に描く時に取り直す */
  /* 保存を待つ間に別の方を開いていたら、名簿の更新だけにして画面は替えない（押した方の画面を守る） */
  if(seqAtSave!==undefined&&typeof openResident==='function'&&(openResident.seq||0)!==seqAtSave) return;
  if(!full){ openResident(row.id); return; }        // 応答が不十分な時だけ取り直す
  /* 取り直さずに詳細画面を出す（openResident の描画部分と同じ手順） */
  showScreen('view');
  saveOpenId(full.id);
  openResident.seq=(openResident.seq||0)+1;   // 開く途中の別の方の応答が後から届いても、この画面を差し替えない（反証レビュー 2026-12-03）
  curResident=full; setViewActions(true); renderView(full);
  try{ paintHospBtn(full); }catch(e){}
  try{ a4EnsureDayMap().then(function(){ patchDayUse(full); }).catch(function(){}); }catch(e){}
}

/* ═══════════ 画面遷移 ═══════════ */
function showScreen(name){
  try{a4Off();}catch(e){}   // 画面が動いたらA4様式モードは無効（a4-on 残留の保険）
  try{wiOff();}catch(e){}   // その方らしさの紙も同じ（2026-10-17）
  if(name!=='edit') editSnap_=null;   /* 編集画面を離れたら控えを捨てる（保存後・取消後に聞かない） */
  ['list','view','edit'].forEach(function(s){var el=$('sc-'+s);if(el)el.classList.toggle('on',s===name)});
  Array.prototype.forEach.call(document.querySelectorAll('.bnav button'),function(b){b.classList.toggle('on',b.getAttribute('data-sc')===name)});
  /* 見出しタブは編集画面のものなので、他の画面へ移ったら隠す（sticky が一覧に貼り付いて残らないように） */
  if($('editTabs')&&name!=='edit')$('editTabs').hidden=true;
  if($('viewToc')&&name!=='view')$('viewToc').hidden=true;   /* 詳細の目次も同じ（2026-10-16 第2弾） */
  if(name==='list'){
    window.scrollTo(0,0);
    saveOpenId(null);   // 一覧へ戻ったら「開いていた方」を忘れる（次の再読み込みは一覧で開く）
    /* 非表示中に再描画された誕生日表は縮小できていない。一覧へ戻った時に測り直す */
    if(curView==='bday'){ try{ fitBdaySheet(); }catch(e){} }
    /* 居室一覧も同じ（非表示で測れなかった時だけ・2026-10-23） */
    if(curView==='room'&&roomFitWait_){ try{ fitRoomScreen_(); }catch(e){} }
    /* ケアマネ一覧も同じ（詳細・編集画面の間に描き直されて採寸できていない時だけ）。
       測らないと倍率も掛からず、印刷の後に紙の大きさが画面に残る（cmZoomRestore_ は採寸の値が要る） */
    if(curView==='cm'&&cmFitPx==null){ try{ fitCmSheet(); }catch(e){} }
    /* 保存の後に認定期限へ戻った時（保存直後の取り直しが失敗していた時の再挑戦を含む） */
    if(curView==='cert') certEnsureFresh_();
    navLeave();
  }
  /* 画面を移ったら body.meal-on を付け直す/外す。mealViewActive_() は一覧が表示中かも見るので、
     詳細・編集画面へ移れば必ず外れる（A4様式の a4Off と同じく、印から取り残しを作らない） */
  try{ paintMealBar(); }catch(e){}
  if(name!=='list'){
    navEnter();
  }
}

/* ── ブラウザの「戻る」・左スワイプで一覧へ戻す（2026-08-13 管理者の指示） ──
   従来は画面切替が履歴に乗らず、個人画面で「戻る」を押すと介護ツールメニューまで出てしまった。
   個人画面・編集画面に入る時に履歴を【1段だけ】積み、戻る1回＝一覧・もう1回＝メニューにする。
   ・積むのは常に1段だけ（詳細→編集で重ねない。編集からの戻るも一覧＝現状の導線と同じ深さ）
   ・UI操作（←一覧・下タブ・保存後の遷移など）で一覧へ戻る時は、積んだ1段を history.back() で
     消費する。消費しないと「一覧に見えるのに、ページを出るのに戻るが2回要る」状態になる
   ・popstate 経由の一覧表示では back() を呼ばない（呼ぶと往復が止まらない）
   ・モーダル（同期設定・アプリ一覧・一括編集）が開いている時の「戻る」は【モーダルを閉じるだけ】。
     一括編集は closeBulk の未保存確認に従い、取り消されたら段を積み直して何も変えない
   ・判定は JS 変数（_navPushed）で持つ。csvStripViewParam の replaceState が
     履歴エントリの state を消しても壊れないようにするため */
var _navPushed=false,_navInPop=false;
function navEnter(){
  if(_navPushed)return;
  try{history.pushState({rmScr:1},'');_navPushed=true;}catch(e){}
}
function navLeave(){
  if(!_navPushed||_navInPop)return;
  _navPushed=false;
  try{history.back();}catch(e){}
}
/* 開いている操作モーダルがあれば「閉じる関数」を返す（閉じたら true を返す関数）。
   一括編集は closeBulk 内の未保存確認に従う（取り消しなら開いたまま false） */
function navTopModal(){
  /* 印刷前の薬効辞書待ち（2026-09-24）。戻る＝「キャンセル」と同じ（待っている印刷を取り消す） */
  if($('mMedWait')&&$('mMedWait').classList.contains('on'))return function(){mdPrintCancel_();return true};
  /* 与薬チェックへ時間帯を送る小窓（2026-09-27）。送っている間は閉じない（false＝開いたまま） */
  if($('mMedSlots')&&$('mMedSlots').classList.contains('on'))return function(){return msClose_()};
  /* 薬の変更候補（2026-10-06）。反映・記録の送信中は閉じない（false＝開いたまま） */
  if($('mMedCand')&&$('mMedCand').classList.contains('on'))return function(){return mcClose_(true)};
  /* 薬情の取り込み（2026-10-22）。反映の送信中は閉じない（false＝開いたまま） */
  if($('mYakujo')&&$('mYakujo').classList.contains('on'))return function(){return yjClose_(true)};
  /* 薬情の見直し（2026-11-11）。読むだけの一覧なので、いつでも閉じる */
  if($('mYjRev')&&$('mYjRev').classList.contains('on'))return function(){yrClose_();return true};
  /* 受診の結果の薬（2026-12-05）。反映・見送りの送信中は閉じない（false＝開いたまま） */
  if(typeof RmHvMed!=='undefined'&&RmHvMed&&RmHvMed.isOpen())return function(){return RmHvMed.close(true)};
  /* 家族構成図からの直しの候補（2026-12-12）。反映・見送りの送信中は閉じない（false＝開いたまま） */
  if(typeof RmGenoFam!=='undefined'&&RmGenoFam&&RmGenoFam.isOpen())return function(){return RmGenoFam.close(true)};
  /* 薬の見守り（2026-12-15）。読むだけの一覧なので、いつでも閉じる */
  if(typeof RmMedWatch!=='undefined'&&RmMedWatch&&RmMedWatch.isOpen())return function(){return RmMedWatch.close(true)};
  /* 出来事を入れる（2026-12-23）。送っている間は閉じない（false＝開いたまま） */
  if(typeof RmEvent!=='undefined'&&RmEvent&&RmEvent.isOpen())return function(){return RmEvent.close(true)};
  if($('mBulk')&&$('mBulk').classList.contains('on'))return function(){var p=closeBulk(true);if(p&&typeof p.then==='function')return p.then(function(){return !$('mBulk').classList.contains('on')});return !$('mBulk').classList.contains('on')};
  if($('mSync')&&$('mSync').classList.contains('on'))return function(){closeSync();return true};
  if($('mApps')&&$('mApps').classList.contains('on'))return function(){closeApps();return true};
  return null;
}
window.addEventListener('popstate',function(ev){
  /* 進む/戻るの両対応: いま居るエントリが「積んだ段」かどうかで旗を合わせる */
  _navPushed=!!(ev&&ev.state&&ev.state.rmScr);
  /* ★積んだ段へ「着地」した popstate（進むボタン・一部ブラウザの読み込み直後の発火）では
     画面を変えない。ここで一覧へ落とすと、復元した個人画面が勝手に閉じる */
  if(_navPushed)return;
  /* ★画面の中の窓（su-dialog.js）が出ている間の「戻る」は、段を積み直して何もしない（ブラウザの窓の間は戻るを押せなかったのと同じ）（画面の中の窓・2026-11-13・仮置き） */
  if(window.SUDialog&&typeof SUDialog.busy==='function'&&SUDialog.busy()){ try{history.pushState({rmScr:1},'');_navPushed=true;}catch(e){} return; }
  /* ★モーダルが開いていれば、戻る1回ぶんは「閉じる」に充てる（画面は変えない） */
  var m=navTopModal();
  if(m){
    var closed;
    _navInPop=true;
    try{closed=m();}finally{_navInPop=false;}
    /* 閉じる前の確かめを画面の中の窓で聞いた時は、答えを待ってから同じ順で段を積み直す（2026-11-13） */
    if(closed&&typeof closed.then==='function'){
      closed.then(function(c){ if(!c||!$('sc-list').classList.contains('on')){ try{history.pushState({rmScr:1},'');_navPushed=true;}catch(e){} } });
      return;
    }
    /* 取り消された（開いたまま）か、個人画面の上のモーダルだった場合は段を積み直す */
    if(!closed||!$('sc-list').classList.contains('on')){
      try{history.pushState({rmScr:1},'');_navPushed=true;}catch(e){}
    }
    return;
  }
  if($('sc-list').classList.contains('on'))return;   // UI操作の消費分・一覧での戻る＝何もしない
  /* ★編集画面で未保存の変更がある時は確かめる。やめたら段を積み直して画面は変えない（2026-10-16） */
  var lok=editLeaveOk_(true);
  if(lok!==true){
    /* 確かめを画面の中の窓で聞いた時は答えを待つ（やめたら段を積み直す・離れるなら一覧へ）（2026-11-13） */
    if(lok&&typeof lok.then==='function'){
      lok.then(function(ok){
        if(!ok){ try{history.pushState({rmScr:1},'');_navPushed=true;}catch(e){} return; }
        if($('sc-list').classList.contains('on'))return;
        _navInPop=true;
        try{showScreen('list');}finally{_navInPop=false;}
      });
      return;
    }
    try{history.pushState({rmScr:1},'');_navPushed=true;}catch(e){}
    return;
  }
  _navInPop=true;
  try{showScreen('list');}finally{_navInPop=false;}
});

/* ═══════════ A4様式印刷（旧「利用者基本情報」1枚様式・2026-08-13 管理者の指示）═══════════
   旧スプレッドシートで使っていたA4たて1枚の様式を模倣して出力する。
   ・既存の詳細印刷（🖨️ 印刷）には一切触れない。A4様式ボタンを押した印刷だけがこの見た目になる
   ・生年月日は和暦＋（西暦）で出す（旧様式の「生年月日|西暦」2列に対応）
   ・体重は weightView（正本＝体重管理アプリの最新値）を使う
   ・支援経過は新しい順に「紙に入るだけ」出す（1枚固定の様式のため。全件は従来の詳細印刷で出る）
   ・文字は --a4fs 基準で、長文の方は a4Fit() が 12.0→7.5px の範囲で自動的に縮めて1枚に収める */
/* A4様式のヘッダに刷る施設表記。番号が変わったらここ1箇所だけ直す（公開している代表番号） */
/* ★2026-09-24: 帳票右上の施設名・電話は施設情報（facility-profile.json の 施設・su-facility.js）から引く */
/* ── 印刷の前に施設情報を待つ（2026-10-14 代表者の依頼）──
   帳票に刷る施設名・電話・事業所名・階の分け方は施設情報（facility-profile.json・su-facility.js）から引く。
   読む前に刷ると、施設名が空欄・階が既定（１階・２階）のままの紙が黙って出る。
   ・読めていれば（端末の控えでも）すぐ true
   ・まだなら SUFacility.onReady を最大 SU_FAC_WAIT_MS（3秒）待ち、読めたかどうかを返す（読めないと分かればその時点で false）
   ・su-facility.js が無い・応答しない時は false
   入居者マスタ・デイ利用表・フェイスシートで同じ中身（試験 facility_print_gate が一字一句同じかを見る） */
var SU_FAC_WAIT_MS = 3000;
var SU_FAC_NG_MSG = '⚠️ 施設情報が読めません。施設名や階を正しく刷れないため、印刷を中止しました。通信を確かめて画面を再読み込みしてから、もう一度押してください';
function suFacReady_(ms) {
  return new Promise(function (ok) {
    var F = window.SUFacility, done = false, tm = null;
    function fin() {
      if (done) return;
      done = true;
      if (tm) clearTimeout(tm);
      var r = false;
      try { r = !!F.ready(); } catch (e) { r = false; }
      ok(r);
    }
    if (!F || typeof F.ready !== 'function') { ok(false); return; }
    try { if (F.ready()) { ok(true); return; } } catch (e) { ok(false); return; }
    tm = setTimeout(fin, ms == null ? SU_FAC_WAIT_MS : ms);
    try { if (typeof F.onReady === 'function') F.onReady(fin); } catch (e) { /* 呼べなくても、上でかけた時計で必ず終わる */ }
  });
}
function a4Facility(){
  var o=(window.SUFacility && SUFacility.ready()) ? SUFacility.office('施設') : null;
  return { name: o ? (o.formalName||o.name) : '', tel: o ? o.tel : '' };
}
function a4Cell(h,v,flex,cls){
  return '<div class="a4-c"'+(flex?' style="flex:'+flex+'"':'')+'>'+
    '<span class="a4-h">'+esc(h)+'</span><span class="a4-v'+(cls?' '+cls:'')+'">'+esc(String(v==null?'':v).trim()||'　')+'</span></div>';
}
/* 薬備考から、移行時の確認用の注記を落として紙に出す（2026-08-18 指示）。
   実物: 【内服(定期薬)欄の2列目・分類未確認（定期薬の続き／効能／中止のいずれか要確認）】
   これは migrate.gs（MEDS_EXTRA_TAG）が付ける【作業上の印】で、元の薬タブの2列目を
   分類できないまま薬備考へ退避したことを示す。外部へ渡す様式に載せる内容ではない。
   ★データからは消さない。消すと「まだ分類を確かめていない」方が分からなくなり、
     migrate.gs の verifyImport がこの文言で数えている件数も合わなくなる。
     編集画面の「薬備考」欄では従来どおり見える（人が確かめて消すまで残す）。
   ★行の中に含まれていれば落とす（行頭一致にしない）。退避の実装は注記の直後に改行を入れるが、
     元データ側で行が結合されている方がいても取りこぼさないため。 */
function a4MedsNotes(v){
  return String(v==null?'':v).split('\n')
    .filter(function(ln){ return ln.indexOf('【内服(定期薬)欄の2列目')<0 })
    .join('\n').replace(/^\n+/,'');
}
/* 入居期間（日数）。★2026-08-17 から【呼び出し無し】（A4様式から入居期間の欄を外したため）。
   消さずに残す: 消すと復活させる時に parseIsoDate を引き算する同じ不具合を作り直すことになる。
   ★2026-08-17 修正: parseIsoDate は {y,m,d} のオブジェクトを返すので、
   そのまま引き算すると必ず NaN になり、A4様式の「入居期間」は【常に空欄】だった（実測）。
   詳細画面と同じ csvLocalDate（ローカル0時の Date）に揃える。
   ★new Date('YYYY-MM-DD') は UTC 0時になるため使わない。JST 0〜9時に1日ずれる */
function a4Days(from,to){
  var a=csvLocalDate(from); if(!a)return'';
  /* ★退去日が日付として読めない時は【空を返す】。移行では退去日欄の「未定」「-」等の
     自由記述がそのまま入りうる（migrate.gs が利用者No単位で警告を出す設計）。
     ここで今日まで数えると、同じ方の同じ日の紙で A4 だけ日数が出て詳細画面は空欄になる。
     ★詳細画面 calcStayDays・フェイスシート fsStayDays と3本とも同じ向き（空欄）に揃えること */
  var b=to?csvLocalDate(to):new Date();
  if(!b)return'';
  var d=Math.floor((b-a)/86400000);
  return (isFinite(d)&&d>=0)?String(d):'';
}
