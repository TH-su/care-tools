/* ═══════════════════════════════════════════════════════════════
   フェイスシート（閲覧・印刷専用ビューア）
   - 正本は resident-master.html（編集はそちら）。本アプリは読み取り専用。
   - 名簿は共有キー su_residents_common を購読（書き込まない）。
   - 体重・BMI は同一オリジンの体重管理アプリ（localStorage wtmgr_v1）の最新値を優先し、
     無いときだけマスタの静的値（移行時点）を出す。wtmgr_v1 も読むだけで書き込まない。
   - 詳細は入居者マスタGAS（rmaster_cfg）から都度取得・端末キャッシュしない。
   - 事務所PC=全項目+A4印刷 / 現場タブレット=安全情報のみ（getSection facesheet_safe）。
   - 機微情報は localStorage に保存しない。console.log にPIIを出さない。描画は全て esc()。
   ═══════════════════════════════════════════════════════════════ */
var CFG_KEY='rmaster_cfg';        // 入居者マスタと共通の接続設定（URL/token）
var COMMON_KEY='su_residents_common';
var DEVICE_KEY='su_device_role';
var SU_GENO_KEY='su_genograms';
var TAB_KEY='fsheet_tab';        // 詳細のカテゴリタブを端末に保持（タブidは個人情報でない）
/* 開いていた方を再読み込み後も表示するための印（2026-08-15）。
   ★sessionStorage を使う（localStorage にしない）。localStorage にすると
     タブをまたいで別人が出る／翌朝に他人の画面で起動する（介護現場要件9 と衝突）。
   ★保存するのは【利用者Noだけ】。氏名・記録は1文字も入れない。
   ★復元は openResident＝サーバーから取り直す（キャッシュを出さない）。
   入居者マスタの rmaster_open_id と同じ契約（.claude/rules/data-contracts.md §2）。 */
var OPEN_KEY='fsheet_open_id';
function saveOpenId(id){try{if(id==null||id==='')sessionStorage.removeItem(OPEN_KEY);else sessionStorage.setItem(OPEN_KEY,String(id))}catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.saveOpenId.1', e); }}
function readOpenId(){try{var v=sessionStorage.getItem(OPEN_KEY);return(v&&/^[0-9A-Za-z_-]{1,32}$/.test(v))?v:null}catch(e){return null}}
var GENOGRAM_APP='genogram.html';
var CFG={url:'',token:''};
/* 保存済みの接続設定を読む（接続テストの戻り先＝確定値の取得にも使う）。読めない時は空を返す。 */
function readSavedCfg_(){
  try{var s=localStorage.getItem(CFG_KEY);if(s){var o=JSON.parse(s);return{url:o.url||'',token:o.token||''}}}catch(e){ fsNote_('接続設定の読込', e); }
  return {url:'',token:''};
}
/* 使う接続先: 管理者が全端末へ配った値（su-devcfg.js・統合 0080）が先、配っていない時だけ保存済みの端末の値。
   設定の窓の入力欄に出すのは端末の値だけ（配った合言葉は画面に出さない） */
function fsDistCfg_(){ try{ var d=window.SUDevCfg&&window.SUDevCfg.get('master'); if(d) return {url:d.url, token:d.token}; }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsDistCfg_.1', e); /* 部品が無い・壊れている時は端末の値で動く */ } return null; }
function fsEffCfg_(){ return fsDistCfg_()||readSavedCfg_(); }
(function loadCfg(){var o=fsEffCfg_();CFG.url=o.url;CFG.token=o.token})();
/* 配った値が後から届いた・変わった時は使う接続先を作り直す（設定の窓を開いている間は触らない＝試しの値を上書きしない） */
try{ if(window.SUDevCfg) window.SUDevCfg.onChange(function(){ var m=document.getElementById('mSync'); if(m&&m.classList.contains('on')) return; var o=fsEffCfg_(); CFG.url=o.url; CFG.token=o.token; }); }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.devCfgChange.1', e); /* 部品が無い・壊れている時は端末の値で動く */ }

// 現場タブレットで閲覧してよい安全項目（resident-master.html / master.gs の facesheet_safe と一致）
// 服薬管理3項目は現場ケアに直結するため安全情報に含める（2026-07 決定）。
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
/* ★デイ利用日の【現在値】の表示は週間計画（dayUseHtml）へ移した。この表を今も使うのは
   「移行前の記載」（bfLegacyDayUse）＝旧 dayUse を人が確かめるための読み取り専用表示だけ。 */
var DAYUSE_KEYS=[['mon','月'],['tue','火'],['wed','水'],['thu','木'],['fri','金'],['sat','土']];
var CONSENT_KEYS=[['photo','写真使用'],['supplies','消耗品提供'],['moneyMgmt','金銭管理'],['mailOpen','郵便物開封'],
  ['visitPolicy','面会'],['doctorMed','主治医・薬管理'],['healthFood','健康管理・差し入れ'],['nightCheck','夜間安否']];

/* ═══════════ 入居者基本情報（外部様式）の選択肢 ═══════════
   resident-master.html の同名ブロックの【逐語コピー】。本ファイルは閲覧専用なので
   選択肢配列そのものを使うのは bfNormRank（BF_DEMENTIA_RANKS）だけだが、
   ★あえて全部そのまま持つ：マスタ側で選択肢が増えた時に diff 1本で追随できるようにするため。
   増減させる時は resident-master.html と同時に直すこと（片方だけ直さない）。 */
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

function $(id){return document.getElementById(id)}
function esc(s){return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
/* 接続先が未設定の端末で出す案内（何が足りないか・どこに何を入れるか）。外からの値を含まない固定の文なので innerHTML に入れてよい。
   ★現場端末では接続設定を開けないので、リンクを出さず事務所へ知らせる文にする。asText=true はリンクなしの文（textContent 用） */
function fsNoCfgMsg_(asText){
  if(isField()) return 'この端末には入居者マスタの接続先が入っていません。事務所に知らせてください。';
  return '入居者マスタの接続先が未設定です。'+(asText?'接続設定':'<a href="connection-settings.html">接続設定</a>')+
    'のページの「入居者マスタ・フェイスシート」に、接続先のURLと合言葉を入れてください（画面下の「☁️ 設定」からも入れられます）。';
}
/* 失敗を職員に出す文。ラテン文字を含まない日本語だけの断り（ログインしていない等・su-res-read.js が返す）はそのまま出し、
   障害ではないので記録しない。英語・技術の文の時だけ fallback の文に替え、通信の失敗でなければ元の文を記録（fsNote_）に残す（入居者マスタの rmErrWords_ と同じ考え方） */
function fsErrWords_(e, where, fallback){
  var m=String((e&&e.message)||e||'');
  if(m==='NO_URL') return fallback;
  if(m&&!/[A-Za-z]/.test(m.replace(/Google|URL/g,''))) return m;
  /* 通信の失敗（圏外・時間切れ・中断）は記録に流さない（圏外・現場の端末で自動の不具合報告を増やさない・入居者マスタと同じ判定） */
  if(!/Failed to fetch|Load failed|NetworkError|network|timeout|timed out|abort|タイムアウト|時間切れ|届きませんでした|オフライン/i.test(m)) fsNote_(where, e);
  return fallback;
}
/* ms: 出しておく長さ（既定 2.6 秒）。読み切るのに時間の掛かる案内（印刷を止めた理由と頼み先）だけ長くする（2026-12-05） */
function toast(m,ms){var t=$('toast');t.textContent=m;t.classList.add('on');clearTimeout(toast._t);toast._t=setTimeout(function(){t.classList.remove('on')},(typeof ms==='number'&&ms>0)?ms:2600)}
function setSync(txt,cls){var e=$('syncStatus');e.textContent=txt;e.className='sync'+(cls?(' '+cls):'')}
function getDeviceRole(){try{return localStorage.getItem(DEVICE_KEY)||'office'}catch(e){return'office'}}
function setDeviceRole(v){try{localStorage.setItem(DEVICE_KEY,v)}catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.setDeviceRole.1', e); }}
function isField(){return getDeviceRole()==='field'}
/* いまの画面が「どちらの用途として描かれているか」。applyRoleBadge が毎回書く（起動前は null）。
   事務所PCとして描いた画面のまま用途が現場用に変わった時（同じタブの設定保存・別のタブ・「戻る」での復元）に、
   ページごと読み込み直すための印（2026-10-01 本人決定・入居者マスタ resident-master.html と同じ直し方）。
   読み込み直すと、開いていた方の全項目の画面・メモリの記録・進行中の通信がまとめて消え、
   現場端末としての起動（安全情報だけ）からやり直せる。 */
var fsRoleApplied_=null;
/* devGen は「現場用で描いた回数」。applyRoleBadge が現場用で描く時に進む（事務所PCのままなら進まない）。
   デイ利用モジュール（入居者マスタと逐語同一）が、通信を出した時の値と応答が届いた時の値を比べ、違っていたら
   切り替えより前に出した通信として捨てる。読み込み直しが効かなかった時に、全利用者の氏名を含む一覧がメモリへ戻らないように（2026-10-02） */
var devGen=0;
function fsReload_(){ try{ location.reload(); }catch(e){ fsNoteAs_('端末の用途', '読み込み直し', e); } }
function suNormName(s){return String(s||'').replace(/\s+/g,'').trim()}
function fmtJDate(iso){if(!iso)return'';var p=String(iso).slice(0,10).split('-');if(p.length<3)return iso;return p[0]+'年'+parseInt(p[1],10)+'月'+parseInt(p[2],10)+'日'}
/* 和暦（2026-08-12 追加・入居者マスタと同じ定義）。生年月日を西暦と並べて出すために使う。
   ★ここは閲覧専用なので、和暦から西暦へ直す処理（parseAnyDate）は持たない。入力はマスタ側だけ。 */
var ERAS=[
  {c:'R', name:'令和', y:2019, m:5,  d:1},
  {c:'H', name:'平成', y:1989, m:1,  d:8},
  {c:'S', name:'昭和', y:1926, m:12, d:25},
  {c:'T', name:'大正', y:1912, m:7,  d:30},
  {c:'M', name:'明治', y:1868, m:1,  d:25}
];
function parseIsoDate(iso){
  var s=String(iso==null?'':iso).slice(0,10);
  var m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(s); if(!m) return null;
  var y=+m[1],mo=+m[2],d=+m[3];
  var t=new Date(y,mo-1,d);
  if(t.getFullYear()!==y||t.getMonth()!==mo-1||t.getDate()!==d) return null;
  return {y:y,m:mo,d:d};
}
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
/* 西暦を主に、和暦は小さい文字で添える（セルを広げない＝印刷の改ページ位置を動かさない） */
function birthCell(lab,iso){
  var w=fmtWarekiJp(iso);
  return '<div class="cell"><span class="lab">'+esc(lab)+'</span><span class="val">'+
         esc(fmtJDate(iso)||'　')+(w?'<span class="bd-w">'+esc(w)+'</span>':'')+'</span></div>';
}
/* 食事の時刻は施設共通（入居者マスタと同じ既定）。保存済みの値があればそちらが勝つ */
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
/* 施設情報が後から届いた時に、開いている方の事務所の表示を1回だけ描き直す（2026-11-02・便8）。
   ★端末に施設情報の控えが無く応答が遅いと、生活リズムは届く前の既定（画面の既定）で描き終わり、
     印刷の関門（fsFacGate_）は届くのを待つだけで描き直さないため、紙に届く前の既定が出る。
   ★描いた時と既定が違う時だけ描き直す（施設情報に mealTimes が無ければ印は同じ＝何もしない＝画面・紙は変わらない）。
   ★onReady の中でその場で描く（印刷の関門の続きはその後に回るので、刷る前に描き直しが済む）。現場端末・一覧の画面では何もしない */
var fsMealSig_=null;
function fsMealOnFacility_(){
  if(isField()||!curRec||fsMealSig_===null) return;
  var sc=$('sc-view'); if(!sc||!sc.classList.contains('on')) return;
  var sig=null; try{ sig=JSON.stringify(mealTimeDefaults_()); }catch(e){ sig=null; }
  if(sig===null||sig===fsMealSig_) return;
  try{ renderFaceSheet(curRec); }catch(e){ fsNoteAs_('描き直しの失敗', 'meal.rerender', String((e&&e.name)||'Error').slice(0,40)); }
}
/* 施設情報が後から届いた時に、階別の一覧を1回だけ描き直す（2026-12-05）。
   ★描いた時の階の並び（fsFloorSig_）と届いた後の並びが違う時だけ描き直す（施設情報が既定の2階建てなら何もしない＝画面は変わらない）。
   ★一覧の画面で「階別」「階別4列」を見ている時だけ。まだ描いていない（印が無い）時は何もしない */
var fsFloorSig_=null;
function fsFloorOnFacility_(){
  if(fsFloorSig_===null) return;
  if(typeof curView==='undefined'||(curView!=='std'&&curView!=='fl2'&&curView!=='fl4')) return;
  var sc=$('sc-list'); if(!sc||!sc.classList.contains('on')) return;
  if(fsFloorNos_().join('/')===fsFloorSig_) return;
  try{ renderRoster(); }catch(e){ fsNoteAs_('描き直しの失敗', 'floor.rerender', String((e&&e.name)||'Error').slice(0,40)); }
}
document.addEventListener('DOMContentLoaded',function(){
  try{ if(window.SUFacility&&typeof SUFacility.onReady==='function') SUFacility.onReady(fsMealOnFacility_); }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.mealOnFac.1', e); /* 捨ててよい: 読み口が無ければ既定のまま描く（描き直す相手が無い） */ }
  try{ if(window.SUFacility&&typeof SUFacility.onReady==='function') SUFacility.onReady(fsFloorOnFacility_); }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.floorOnFac.1', e); /* 捨ててよい: 読み口が無ければ既定の2階建てのまま */ }
  window.addEventListener('resize',rrTop_);
});
/* 年齢は入居者マスタの写真つき一覧と同じ部品（res-photo-calc.js の ageOn）で数える（2026-12-07 本人指示・同じ計算を2つ持たない）。
   ★部品に渡すのは「YYYY-MM-DD」ちょうどの時だけ。時刻つき（…T15:00:00Z など）や別の書き方・無い日付（2月30日など）・部品が読めない時は、
     今までの数え方（端末の時計の日付）のまま＝表示は変わらない */
function calcAge(birthISO){if(!birthISO)return'';try{var P=(typeof window!=='undefined')?window.ResPhotoCalc:null;if(P&&typeof P.ageOn==='function'&&/^\d{4}-\d{2}-\d{2}$/.test(String(birthISO))){var d0=new Date(),t0=d0.getFullYear()+'-'+String(d0.getMonth()+1).padStart(2,'0')+'-'+String(d0.getDate()).padStart(2,'0'),a0=P.ageOn(String(birthISO),t0);if(a0!=null)return a0}}catch(e){if(typeof fsCatchNote_==='function') fsCatchNote_('c.calcAge.1',e)}var b=new Date(birthISO);if(isNaN(b))return'';var n=new Date();var a=n.getFullYear()-b.getFullYear();var m=n.getMonth()-b.getMonth();if(m<0||(m===0&&n.getDate()<b.getDate()))a--;return a>=0&&a<140?a:''}
function calcBMI(h,w){h=parseFloat(h);w=parseFloat(w);if(!h||!w)return'';var b=w/Math.pow(h/100,2);return isFinite(b)?b.toFixed(1):''}
/* 入居期間（日数）。退去日があればそこまで、無ければ今日まで。不正な日付は空を返す
   （入居者マスタ calcStayDays と同じ考え方。閲覧専用なので計算だけを持つ） */
function fsStayDays(fromISO,toISO){
  var a=parseIsoDate(fromISO); if(!a) return '';
  /* ★退去日が日付として読めない時は【空を返す】。今日まで数えると、同じ方の同じ日の紙で
     入居者マスタの詳細画面（空欄）と食い違う。3本とも同じ向きに揃える（2026-08-17） */
  var b=null;
  if(toISO){ b=parseIsoDate(toISO); if(!b) return ''; }
  var s=new Date(a.y,a.m-1,a.d), e=b?new Date(b.y,b.m-1,b.d):new Date();
  var d=Math.floor((e-s)/86400000);
  return (isFinite(d)&&d>=0)?d:'';
}
function copayLabel(v){return v?(String(v).replace(/[^0-9]/g,'')+'割'):''}

/* ═══════════ GAS API（読み取り専用・トークン付き） ═══════════ */
/* ★通信の待ち時間（2026-08-18 見直し）。
   従来 apiGet=12秒 / apiPost=15秒だったが、入居者マスタのGASは書き込み（保存・入院切替・
   一括編集・定期薬連携）で LockService のロックを【最大20秒】待つ設計。つまり誰かが保存中だと
   クライアント側が先に切れる＝混み合う朝ほど「取得に失敗しました: タイムアウト」が必ず出ていた。
   ロック待ち20秒＋処理時間を吸収できる長さにする。GAS の実行上限は6分なので、この程度は許容。
   ★これは症状の緩和であって、GAS の同時実行が詰まること自体は解消しない。
     読み取りだけ自動で1回やり直す（apiGetRetry）と、失敗画面に再試行ボタンを併せて置く。 */
/* ★2026-09-23: 合言葉を URL に載せないため POST 本文へ。GAS の doPost は読み取り action を受ける（gas/README.md）。
   値は GET の時と同じく文字列にして送る。text/plain は CORS preflight を起こさないため。 */
function apiGet(params,timeoutMs){
  if(!CFG.url)return Promise.reject(new Error('NO_URL'));
  var body={};
  Object.keys(params).forEach(function(k){body[k]=String(params[k])});
  body.token=CFG.token;
  /* ログインしている時だけ証明を添える（su-gas-auth.js・GAS が READ_ROLE_CHECK の時に役割を確かめる・代表者の決定 2026-10-29） */
  return (window.SUGasAuth?window.SUGasAuth.addTo(body):Promise.resolve(body)).then(function(b){
    return fetchWithTimeout(CFG.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(b),redirect:'follow'},timeoutMs||25000);
  }).then(parseJson);
}
/* 入居者マスタの正本を Supabase へ切り替えた後は、読み取りを切り替えの口（su-res-read.js）が Supabase から読む（正本の切り替えの手順4・2026-10-29）。
   スイッチ master_live が切の間・部品が無い時は、今までの apiGet をそのまま呼ぶ（本文・送り方は1バイトも変えない）。読み取り以外の本文はそのまま通す */
var apiGetGas_=apiGet;
apiGet=function(params,timeoutMs){return window.SUResRead?window.SUResRead.call(params,function(){return apiGetGas_(params,timeoutMs)},{screen:'facesheet'}):apiGetGas_(params,timeoutMs)};
/* 接続先・合言葉の無い端末でも、ログインして新しい保存先で使える時（2026-11-08 代表者「端末ごとの設定を極限までなくす」）。
   起動の時に SUResRead.liveReady で1回だけ確かめる（端末には何も書かない）。使える時（FS_LIVE）は、上の読み取りの口（SUResRead を通る）へ
   接続先なしで送る＝Google へは送らない。部品が無い・分からない・時間切れ・現場の端末は今までどおり（接続先の設定を求める）。
   薬効辞書（Google だけにある）は、今までどおり接続先がある時だけ */
var FS_LIVE=false, fsLiveTried_=false, fsLiveP_=null;
function fsOn_(){ return !!CFG.url||FS_LIVE; }
function fsProbeLive_(){
  if(fsLiveP_) return fsLiveP_;   /* 確かめている間に呼び直されても、確かめは1本だけ */
  var p=(window.SUResRead&&typeof window.SUResRead.liveReady==='function')?Promise.resolve().then(function(){ return window.SUResRead.liveReady(); }):Promise.resolve(false);
  fsLiveP_=p.then(function(v){ return v===true; },function(){ return false; }).then(function(v){
    FS_LIVE=v; fsLiveTried_=true;
    if(v&&!CFG.url){ try{ if(window.SUCfgHint&&typeof window.SUCfgHint.quiet==='function') window.SUCfgHint.quiet(); }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.cfgHintQuiet.1', e); /* 案内の帯の失敗は止めない */ } }
    return v;
  });
  return fsLiveP_;
}
/* 読み取りだけ自動でやり直す（入居者マスタ resident-master.html の同名関数と逐語同一）。
   ★2026-08-24 実測: 30名を1人ずつ取ると、混み合う時間帯に1名ぶんが落ちることがある。
     帳票では1人の欠けがそのまま紙の穴になるため、読み取りは1回だけやり直す。 */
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
function parseJson(r){return r.text().then(function(t){var d;try{d=JSON.parse(t)}catch(e){throw new Error('応答が不正です')}if(d&&d.error)throw new Error(d.error);return d})}

/* ═══════════ 名簿（su_residents_common 購読・read-only） ═══════════ */
var roster=[]; // [{masterId,name,kana,room,gender,careLevel,active,targetApps?}]
// ※共有キーには height も載る（2026-07-31 追加・体重アプリ向け）が、本アプリは身長も
//   マスタGASの詳細レコードから取るため取り込まない（名簿は識別・検索用に限る）
function loadCommonRoster(){
  try{
    var raw=localStorage.getItem(COMMON_KEY);if(!raw){roster=[];return false}
    var o=JSON.parse(raw);var list=(o&&o.residents)||[];
    roster=list.map(function(c){
      return{masterId:c.masterId,name:c.name||'',kana:c.kana||'',room:c.room||'',
        gender:c.gender||'',careLevel:c.careLevel||'',active:c.active!==false,
        targetApps:Array.isArray(c.targetApps)?c.targetApps.slice():null};
    });
    return roster.length>0;
  }catch(e){roster=[];return false}
}
/* GASの軽量roster（非機微）を取得する。
   ★2026-08-15: 共有名簿が空のときのフォールバックに加え、事務所端末では毎回これで取り直す。
     一覧カードの生年月日・身長・入院中タグ（入居者マスタと同じ表示）は共有名簿に無く、
     ここからしか取れないため（共有名簿へ生年月日を足すのは要配慮情報の拡散＝規約違反）。
   ★現場端末では呼ばない（端末に生年月日等を増やさない。boot() 側で分岐）。 */
function refreshRosterFromGas(){
  if(!fsOn_()){renderRoster();return Promise.resolve(false)}
  setSync('同期中…');
  return apiGet({action:'getRoster'}).then(function(d){
    var list=(d&&d.roster)||d||[];
    if(Array.isArray(list)){
      /* ★空上書き保護: サーバーが空 × 手元が非空なら【書き換えない】。
         通信は成功しているので catch には入らない＝ここで守らないと名簿が消える（原則4）。 */
      if(!list.length&&roster.length){
        setSync('要確認（サーバー応答が空）','err');
        toast('⚠️ サーバーの名簿が空でした。手元の一覧はそのまま表示しています');
        renderRoster();return false;
      }
      roster=list.map(function(r){
        var t=r.targetApps;
        var o={masterId:r.id!=null?r.id:r.masterId,name:r.name||'',kana:r.kana||'',room:r.room||'',
          gender:r.gender||'',careLevel:r.careLevel||'',active:r.active!==false,
          birthDate:r.birthDate||'',height:r.height||'',
          targetApps:(typeof t==='string'&&t)?t.split(',').map(function(x){return x.trim()}).filter(Boolean):(Array.isArray(t)?t:null)};
        /* ★入院中は「キーが有る時だけ」具現化する。旧GASの応答に !! を掛けると
           『全員 false の明示配信』に化け、入院タグが一律で消える（マスタ normRosterRow と同じ作法） */
        if(Object.prototype.hasOwnProperty.call(r,'hospitalized')) o.hospitalized=!!r.hospitalized;
        return o;
      });
    }
    setSync('同期OK','ok');renderRoster();return true;
  }).catch(function(e){setSync('オフライン','err');renderRoster();if(e.message!=='NO_URL'){toast('⚠️ '+fsErrWords_(e,'一覧の取得','一覧を取得できませんでした。通信の状態を確かめて、しばらくしてから開き直してください'))}return false});
}

/* ═══════════ 一覧の表示パターン（2026-08-15: 入居者マスタと同じ5ビューへ）═══════════
   ★以下は resident-master.html の一覧実装からの移植。並べ方だけを変え、検索と在籍フィルタは
     全ビューで同じに効く。あちらの仕様を直したらこちらも直すこと。
   ★保存するのはビューid・絞り込みidだけ（UI状態のみ・原則11／care-tools-html.md）。 */
var FILTER_KEY='fsheet_filter';
var FILTERS=['active','out','all'];
var curFilter=(function(){try{var v=localStorage.getItem(FILTER_KEY);return FILTERS.indexOf(v)>=0?v:'active'}catch(e){return'active'}})();
var VIEW_KEY='fsheet_view';
/* 配列＋indexOf にする。オブジェクトだと VIEWS['toString'] 等が truthy になり
   不正値がそのまま採用されて「どのタブも点灯しないのに標準表示」になる */
var VIEWS=['std','fl2','fl4','kana','bday','meal'];
function fsStripViewParam(){
  try{
    var p=new URLSearchParams(location.search);
    if(p.get('view')===null) return;
    p.delete('view');
    var q=p.toString();
    history.replaceState(null,'',location.pathname+(q?'?'+q:'')+location.hash);
  }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsStripViewParam.1', e); }
}
var curView=(function(){
  var fromUrl=null;
  try{
    var v=new URLSearchParams(location.search).get('view');
    if(v&&VIEWS.indexOf(v)>=0) fromUrl=v;
    else if(v!==null) fsStripViewParam();   // 未知の値は残さない
  }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.viewParamRead.1', e); /* URLSearchParams 非対応の旧ブラウザ等は保存値で続行 */ }
  if(fromUrl) return fromUrl;
  try{var s=localStorage.getItem(VIEW_KEY);return VIEWS.indexOf(s)>=0?s:'std'}catch(e){return'std'}
})();
function paintTabs(){
  var t=$('viewTabs'); if(!t) return;
  Array.prototype.forEach.call(t.querySelectorAll('.vtab'),function(b){
    var on=b.getAttribute('data-v')===curView;
    b.classList.toggle('on',on); b.setAttribute('aria-selected',on?'true':'false');
  });
}
function setView(v){
  curView=VIEWS.indexOf(v)>=0?v:'std';
  /* ★現場端末では誕生日ビューへ入らない（生年月日が端末に届かず空の帳票になる）。
     タブも隠しているが、保存値や将来の呼び出し経路からも入れないよう入口で止める。
     ★食形態一覧も同じ（主食・副食・備考は安全情報に無く、現場端末には値が来ない）。 */
  if(isField()&&(curView==='bday'||curView==='meal')) curView='std';
  try{localStorage.setItem(VIEW_KEY,curView)}catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.saveView.1', e); }
  fsStripViewParam();
  paintTabs(); paintBdayBar(); paintMealBar(); renderRoster();
  if(curView==='meal') mealLoad(false);   /* 表を出してから取りに行く（進捗を画面に出すため） */
}

/* ═══════════ 誕生日一覧（年度単位・入居者マスタと同じ定義）═══════════
   年齢は「年度末＝翌年3月31日時点」。その年度に誕生日を迎えた後の年齢になる。 */
function fyOfDate(d){ return d.getMonth()+1>=4 ? d.getFullYear() : d.getFullYear()-1; }
var bdayFY=fyOfDate(new Date());   /* ★端末に保存しない（去年の年度のまま印刷する事故を防ぐ） */
function ageAtFyEnd(iso,fy){
  var p=parseIsoDate(iso); if(!p) return '';
  var endYear = (p.m<=3) ? fy+1 : fy;          // その誕生日が属する暦年
  var a=endYear-p.y;
  return (a>=0&&a<140)?a:'';
}
/* 詰めた和暦（S19.04.24）。詳細画面の読み下し形 fmtWarekiJp とは別用途 */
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
function paintBdayBar(){
  var bar=$('bdayBar'); if(!bar) return;
  var on=(curView==='bday');
  bar.style.display=on?'flex':'none';
  document.body.classList.toggle('bday-on',on);   // 印刷CSSをこのビュー限定にするため
  var lab=$('bdayFY'); if(lab) lab.textContent=bdayFY+'年度';
  var base=fyOfDate(new Date());
  if($('bdayPrev'))$('bdayPrev').disabled=(bdayFY<=base-5);
  if($('bdayNext'))$('bdayNext').disabled=(bdayFY>=base+5);
}
/* 誕生日順（4月始まり）と年齢順の2表をA4縦1枚に並べる。
   ★このビューは帳票専用。行をタップしても詳細へは遷移させない（.rcard を作らない）。 */
function bdayHtml(list){
  /* ★対象は【在籍者のみ】に固定する（2026-09-04 管理者承認）。
     絞り込みチップ（在籍／退去／在籍＋退去）には従わない。従っていた頃は、
     チップが端末ごとに localStorage へ保存されるせいで【同じ表なのに端末で人数が変わり】、
     「在籍＋退去」のままの端末では143名が並んでA4縦1枚に物理的に入らなかった
     （Macは1枚・PCは6枚に割れる、という報告の原因）。
     誕生日を祝うための帳票なので、退去された方を載せる用途がない。 */
  list = (list || []).filter(function(r){ return r && r.active !== false; });
  /* 除外は「未登録」と「書式が不正」を必ず分ける（欠落に気づけなくなるため） */
  var rows=[],noBd=0,badBd=[];
  list.forEach(function(r){
    if(parseIsoDate(r.birthDate)) rows.push(r);
    else if(!String(r.birthDate||'').trim()) noBd++;
    else badBd.push(r);
  });
  var byDate=rows.slice().sort(function(a,b){
    var A=parseIsoDate(a.birthDate),B=parseIsoDate(b.birthDate);
    var am=(A.m+8)%12, bm=(B.m+8)%12;              // 4月=0 …… 3月=11
    return am-bm || A.d-B.d || String(a.kana||'').localeCompare(String(b.kana||''),'ja');
  });
  var byAge=rows.slice().sort(function(a,b){
    var aa=ageAtFyEnd(a.birthDate,bdayFY), ba=ageAtFyEnd(b.birthDate,bdayFY);
    if(ba!==aa) return (ba||0)-(aa||0);
    var A=parseIsoDate(a.birthDate),B=parseIsoDate(b.birthDate);
    return A.y-B.y || A.m-B.m || A.d-B.d;
  });
  var mrow=[],prev=null;
  byDate.forEach(function(r,i){
    var m=parseIsoDate(r.birthDate).m;
    if(m!==prev){ mrow.push({i:i,m:m,n:1}); prev=m; } else { mrow[mrow.length-1].n++; }
  });
  var spanAt={},monAt={};
  mrow.forEach(function(g){ spanAt[g.i]=g.n; monAt[g.i]=g.m; });
  var t1=byDate.map(function(r,i){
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
  var badLine = badBd.length
    ? '<div class="bday-bad">生年月日の書式が不正で表に載せられませんでした（要確認）：'+
        badBd.map(function(r){return esc(r.name)}).join('・')+'</div>'
    : '';
  var notes=[];
  if(noBd) notes.push('生年月日が未登録の'+noBd+'名は除く');
  if(badBd.length) notes.push('書式が不正な'+badBd.length+'名は下記');
  var base=fyOfDate(today);
  var fyNote = (bdayFY!==base) ? '　※'+bdayFY+'年度の表示（年齢は'+(bdayFY+1)+'年3月31日時点）' : '';
  /* ★どの絞り込みで出した紙かを必ず残す（残さないと一部だけの表が完全な一覧に見える） */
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
/* 施設情報を待ってから刷る（読めなければ刷らずに知らせる）。ボタンの4つの入口（印刷・まとめて印刷・誕生日一覧・食形態一覧）が通る */
/* ★施設情報を待つ数秒の間の二重押しを無視する（2回押すと印刷の画面が2回開いていた・2026-10-14 監査10月版 第4版 7）。
   suFacReady_ は必ず終わる（最大3秒）ので、印は必ず外れる */
var fsFacWaiting_=false;
/* 印刷を止めた時の職員向けの案内（2026-12-05）。1文で「次にすること（読み込み直す）」と「直らない時に誰へ何を伝えるか」を書く。
   ★この案内が出る時は施設情報そのものが読めていない＝問い合わせ先（SUFacility.support()）も空なので、頼む相手は決まりの言い方
     （メニューの「困った時」と同じ「施設の管理者」）で書く。
   ★入居者マスタ・デイ利用表と一字一句そろえる区画（SU_FAC_NG_MSG・試験 facility_print_gate）は変えない。フェイスシートの関門だけがこちらを出す */
var FS_FAC_NG_MS=10000;   /* 10秒（70字ほどを読み切る長さ） */
var FS_FAC_NG_MSG='⚠️ 施設情報が読めず印刷を止めたので、画面を読み込み直しても同じ時は、施設の管理者に「フェイスシートで施設情報が読めない」と伝えてください';
function fsFacGate_(go){
  if(fsFacWaiting_)return;
  fsFacWaiting_=true;
  suFacReady_().then(function(ok){ fsFacWaiting_=false; if(!ok){ toast(FS_FAC_NG_MSG,FS_FAC_NG_MS); return; } go(); });
}
/* ── A4 の紙（1人分の「印刷」と「全体を印刷」）は、施設情報が読めなくても止めずに刷る（2026-12-06 本人指示）──
   ・施設情報を待つのは上と同じ（最大3秒・二重押しは無視）。読めた時は今までどおり
   ・読めない時は、階・食事の時刻は既定のままの今の紙で刷り（紙に施設名・事業所番号の欄はもともと無い）、紙の右上の余白に「施設情報が未設定」の印を付ける
     （印は beforeprint の fsFacUnsetOn_ が施設情報の今の状態を見て付ける。待つ間に届いた時は付かない）
   ・待つ間に別の方・一覧へ移った時は刷らない（押した時に開いていた方の詳細の画面のままの時だけ刷る）
   ・知らせは印刷の後に出す（fsFacUnsetOff_）。刷る前に出すと、印刷の窓・デイ利用日の知らせに隠れて読めなかった
   ・誕生日一覧・食形態一覧は今までどおり止める（fsFacGate_） */
var FS_FAC_UNSET_MS=8000;
var FS_FAC_UNSET_MSG='施設情報が読めなかったため、紙の右上に「施設情報が未設定」の印を付けて印刷しました';
function fsFacGateA4_(go){
  if(fsFacWaiting_)return;
  fsFacWaiting_=true;
  var rec0=curRec;
  suFacReady_().then(function(ok){
    fsFacWaiting_=false;
    var v=document.getElementById('sc-view');
    if(!rec0 || curRec!==rec0 || !(v && v.classList.contains('on'))) return;   /* 待つ間に画面が移った */
    go();
  });
}
/* 施設情報が読めているか（読めない・確かめられない時は false＝未設定として印を出す） */
function fsFacIsSet_(){
  try{ return !!(window.SUFacility && typeof SUFacility.ready==='function' && SUFacility.ready()); }
  catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsFacIsSet_.1', e); return false; }
}
/* 印刷の直前に印を付ける。A4 の紙（その方の詳細の画面＝1人分・全体）を刷る時で、施設情報が読めていない時だけ。
   一覧の画面（誕生日一覧・食形態一覧を含む）の紙には付けない。ボタンからも Cmd/Ctrl+P からも beforeprint を通る。
   ★印は紙の上の余白（@page の右上の箱）に出す。本文の中に置くと、2枚目からの表の見出しに重なった（2026-12-06 実測）。
     余白に置くので本文は1pxも動かず、どのページにも出る。
   ★用紙の指定と同じく、静的な CSS に書かず印刷の直前だけ <style id="fsFacUnsetPage"> を足し、終わったら必ず外す
     （外す経路は afterprint／印刷メディアの終了・食形態一覧の A3 の指定と同じ作り） */
var FS_FAC_UNSET_CSS='@media print{@page{@top-right{content:"施設情報が未設定";font-size:7pt;color:#000;vertical-align:bottom;padding-bottom:1mm}}}';
function fsFacUnsetOn_(){
  var on=false, v=document.getElementById('sc-view');
  try{ on=!!(v && v.classList.contains('on')) && !fsFacIsSet_(); }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsFacUnsetOn_.1', e); on=false; }
  document.body.classList.toggle('fs-fac-unset-on', on);
  var st=document.getElementById('fsFacUnsetPage');
  if(on && !st){
    st=document.createElement('style'); st.id='fsFacUnsetPage'; st.textContent=FS_FAC_UNSET_CSS;
    document.head.appendChild(st);
  }else if(!on && st && st.parentNode){ st.parentNode.removeChild(st); }
}
function fsFacUnsetOff_(){
  var was=document.body.classList.contains('fs-fac-unset-on');
  document.body.classList.remove('fs-fac-unset-on');
  if(was){ try{ toast(FS_FAC_UNSET_MSG,FS_FAC_UNSET_MS); }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsFacUnsetOff_.1', e); } }
  var st=document.getElementById('fsFacUnsetPage'); if(st && st.parentNode) st.parentNode.removeChild(st);
}
window.addEventListener('beforeprint',fsFacUnsetOn_);
window.addEventListener('afterprint',fsFacUnsetOff_);
/* afterprint が来ない環境向け（印刷メディアを抜けたら外す）。
   ★「抜けた」と読むのは beforeprint の後に matches:true を一度見た後の false だけ。beforeprint の中で style を足すと
     true より先に false が1回届く Chrome の PDF 出力があり（食形態一覧の A3 で実測・2026-12-04）、そこで外すと印が紙に出ない */
var fsFacUnsetMqSeen_=false;
try{
  if(window.matchMedia){
    var _fsfumq=window.matchMedia('print');
    window.addEventListener('beforeprint',function(){ fsFacUnsetMqSeen_=!!_fsfumq.matches; });
    var _fsfuFn=function(ev){ if(ev.matches){ fsFacUnsetMqSeen_=true; return; } if(!fsFacUnsetMqSeen_) return; fsFacUnsetMqSeen_=false; fsFacUnsetOff_(); };
    if(_fsfumq.addEventListener)_fsfumq.addEventListener('change',_fsfuFn); else if(_fsfumq.addListener)_fsfumq.addListener(_fsfuFn);
  }
}catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsFacUnsetMq.1', e); }
/* 居室 → 階（0 = 判定できない）。全角数字は半角へ寄せる */
function roomToFloor(room){
  /* ★2026-09-24: 階の決め方は施設情報（facility-profile.json の floors・su-facility.js）に従う。
     既定は１階・２階＝これまでと同じ「居室番号の先頭が 1 か 2」。読めない時もこの既定で判定する */
  if(window.SUFacility && typeof SUFacility.floorOf==='function') return SUFacility.floorOf(room);
  var s=String(room==null?'':room).trim()
    .replace(/[０-９]/g,function(c){return String.fromCharCode(c.charCodeAt(0)-0xFEE0)});
  var m=s.match(/^([12])/);
  return m?parseInt(m[1],10):0;
}
/* FLOOR-NOS-BEGIN 階別の一覧に並べる階の番号（下の階から）。施設情報の floors() だけから作る（2026-12-05）。
   ★以前は １階・２階 を必ず置き、3階以上だけを floors から足していた＝平屋や1階の無い施設でも空の「２階入居者」が出ていた。
   ★floors() の no は 1〜9 の整数だけを使う（floorOf が居室番号の先頭1桁で判定するため）。重なりは1つにする。
   ★使える階が1つも無い・施設情報の部品が無い・例外の時は １階・２階（floors() の既定と同じ＝今までの紙と画面のまま） */
function fsFloorNos_(){
  var fs=null, out=[];
  try{ fs=(window.SUFacility&&typeof SUFacility.floors==='function')?SUFacility.floors():null; }catch(e){ fs=null; /* 捨ててよい: 読めない時は既定の2階建て */ }
  (Array.isArray(fs)?fs:[]).forEach(function(x){
    var n=x&&x.no;
    if(typeof n==='number'&&n%1===0&&n>=1&&n<=9&&out.indexOf(n)<0) out.push(n);
  });
  if(!out.length) out=[1,2];
  return out.sort(function(a,b){return a-b});
}
/* FLOOR-NOS-END */
/* 階の見出し（１階 など）。施設情報の floors から引く */
function floorLbl(no){
  return (window.SUFacility && typeof SUFacility.floorLabel==='function') ? SUFacility.floorLabel(no) : (no===1?'１階':no===2?'２階':no+'階');
}
/* 居室番号の数値順（"99" より "101" が後ろ。文字列比較だと逆になる） */
function roomNo(room){
  var s=String(room==null?'':room).replace(/[０-９]/g,function(c){return String.fromCharCode(c.charCodeAt(0)-0xFEE0)});
  var m=s.match(/\d+/); return m?parseInt(m[0],10):9e15;
}
function byRoom(a,b){ return roomNo(a.room)-roomNo(b.room)
  || String(a.kana||'').localeCompare(String(b.kana||''),'ja'); }
function byKana(a,b){ return String(a.kana||a.name||'').localeCompare(String(b.kana||b.name||''),'ja'); }
/* 五十音の行分け（清音・大書き・ひらがなへ寄せてから分類） */
var KANA_BASE={'が':'か','ぎ':'き','ぐ':'く','げ':'け','ご':'こ','ざ':'さ','じ':'し','ず':'す','ぜ':'せ','ぞ':'そ',
  'だ':'た','ぢ':'ち','づ':'つ','で':'て','ど':'と','ば':'は','び':'ひ','ぶ':'ふ','べ':'へ','ぼ':'ほ',
  'ぱ':'は','ぴ':'ひ','ぷ':'ふ','ぺ':'へ','ぽ':'ほ','ゔ':'う',
  'ゐ':'い','ゑ':'え','ゕ':'か','ゖ':'け',
  'ぁ':'あ','ぃ':'い','ぅ':'う','ぇ':'え','ぉ':'お','っ':'つ','ゃ':'や','ゅ':'ゆ','ょ':'よ','ゎ':'わ'};
var KANA_ROWS=[['あ行','あいうえお'],['か行','かきくけこ'],['さ行','さしすせそ'],['た行','たちつてと'],
  ['な行','なにぬねの'],['は行','はひふへほ'],['ま行','まみむめも'],['や行','やゆよ'],
  ['ら行','らりるれろ'],['わ行','わをん']];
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
var weightIdx={};
/* 1人分のカード。全ビューで同じ見た目にする。
   ★既存の居室・介護度・退去タグの並びは動かさない。生年月日・身長・体重はその後ろに足し、
     値が無い項目はタグごと出さない（現場端末では生年月日等が来ないので自然に出ない）。
   ★キーボードでも開けるよう、カードは本物のボタン（button）にする。中身は span（ボタンの中に div は置けない）。 */
function rcardHtml(r){
  /* ★現場端末では 生年月日・身長・体重・入院中 のタグを出さない（2026-08-15 レビュー指摘）。
     体重は同一オリジンの体重管理アプリ（localStorage）から作るため【サーバー側の役割制御が効かない】。
     ここで落とさないと、詳細画面は守られているのに一覧だけ素通りする
     （安全情報28項目に体重・生年月日は含まれない／介護現場要件9「一覧では最小限に」）。 */
  var office=!isField();
  var w=office&&Object.prototype.hasOwnProperty.call(weightIdx,String(r.masterId))?weightIdx[String(r.masterId)]:null, hz=office&&!!r.hospitalized;
  return '<button type="button" class="rcard" aria-label="'+esc(r.name)+(r.room?('　'+esc(r.room)+'号室'):'')+(hz?'　入院中':'')+' のフェイスシートを開く" data-id="'+esc(r.masterId)+'">'+
    /* 入院中の札は氏名と同じ行の右端（2026-12-26 本人指示）。札の無い方の並びは前のまま */
    (hz?'<span class="nmr"><span class="nmk">':'')+
    '<span class="nm">'+esc(r.name)+'</span>'+
    (r.kana?'<span class="kn">'+esc(r.kana)+'</span>':'')+
    (hz?'</span><span class="tag hosp">入院中</span></span>':'')+
    '<span class="meta">'+
      (r.room?'<span class="tag room">'+esc(r.room)+'号室</span>':'')+
      (r.careLevel?'<span class="tag care">'+esc(r.careLevel)+'</span>':'')+
      (r.active===false?'<span class="tag out">退去</span>':'')+
      ((office&&r.birthDate)?'<span class="tag bd">'+esc(fmtJDate(r.birthDate))+'生</span>':'')+
      ((office&&r.height)?'<span class="tag ht">'+esc(r.height)+'cm</span>':'')+
      (w?'<span class="tag wt" title="この端末の体重管理アプリにある最新値（同期状況により古い場合があります）">'+esc(w.weight)+'kg'+(w.on?'（'+esc(String(w.on).slice(0,10))+'）':'')+'</span>':'')+
    '</span></button>';
}
/* ── 「標準」＝行で並べる（2026-12-26 本人指示）──
   PC は階ごとの表を左右に2つ（1人2段）、スマホは見出しの無い1人2段。形は CSS（RROW-BEGIN）が幅で切り替え、中身は1通りだけ作る。
   ★並び順は一覧の並び（居室→ふりがな）のまま階に分けるだけ。階が決まらない方は「階未設定」に出す（落とさない） */
var RR_IC_H='<svg class="rr-ic" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.2"/><path d="M8 4.8v3.8M8 10.9v.2"/></svg>';
/* 体重の測った日を短く出す（12/18）。11か月より前は年を付ける（前の年の同じ月と読み違えないように） */
function rrDay_(on){
  var m=/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?/.exec(String(on||'')); if(!m) return '';
  var n=new Date(), old=(n.getFullYear()-m[1])*12+(n.getMonth()+1-m[2])>=11;
  return old?m[1]+'/'+parseInt(m[2],10):m[3]?parseInt(m[2],10)+'/'+parseInt(m[3],10):parseInt(m[2],10)+'月';
}
/* 1人分の行。押すと箱と同じ動き（本物のボタン）。★現場の端末で出さない項目は rcardHtml と同じ（生年月日・身長・体重・入院中） */
function rrowHtml(r){
  var office=!isField(), hz=office&&!!r.hospitalized, out=r.active===false;
  var w=office&&Object.prototype.hasOwnProperty.call(weightIdx,String(r.masterId))?weightIdx[String(r.masterId)]:null, d=w?rrDay_(w.on):'';
  return '<button type="button" class="rrow'+(hz?' wn':'')+(hz||out?' st':'')+'" aria-label="'+esc(r.name)+(r.room?('　'+esc(r.room)+'号室'):'')+(out?'　退去':'')+(hz?'　入院中':'')+' のフェイスシートを開く" data-id="'+esc(r.masterId)+'">'+
    '<span class="rr-room">'+(r.room?esc(r.room):'—')+'</span>'+
    '<span class="rr-nk"><span class="nm">'+esc(r.name)+'</span>'+(r.kana?'<span class="kn">'+esc(r.kana)+'</span>':'')+'</span>'+
    '<span class="rr-care"><span class="rr-lv">'+(r.careLevel?esc(r.careLevel):'—')+'</span>'+
      (hz||out?'<span class="rr-st">'+(out?'<span class="rr-out">退去</span>':'')+(out&&hz?' ':'')+(hz?'<span class="rr-hs">'+RR_IC_H+'入院中</span>':'')+'</span>':'')+'</span>'+
    (office?'<span class="rr-bd">'+(r.birthDate?esc(fmtJDate(r.birthDate)):'—')+'</span>'+
      '<span class="rr-body"><span class="rr-kg"'+(w?' title="この端末の体重管理アプリにある最新値（'+esc(String(w.on||'').slice(0,10))+'・同期状況により古い場合があります）"':'')+'>'+
        (w?esc(w.weight)+'kg'+(d?'<span class="rr-on">（'+esc(d)+'）</span>':''):'体重 —')+'</span>'+
        '<span class="rr-ht">'+(r.height?esc(r.height)+'cm':'身長 —')+'</span></span>':'')+
    '</button>';
}
function rrSecHtml_(title,people,nofloor){
  var short=!nofloor&&title.length<=3;   /* 長い階の名前・階未設定は、見出しの行の上に1行で出す */
  return '<section class="rr-sec'+(nofloor?' nofloor':'')+(people.length?'':' rr-zero')+'" role="group" aria-label="'+esc(title)+' '+people.length+'名">'+
    (short?'':'<h3>'+esc(title)+'</h3>')+
    '<div class="rr-head" aria-hidden="true"><span class="rr-fl">'+(short?esc(title):'居室')+'</span><span>氏名<small>'+people.length+'名</small></span><span>介護度</span>'+(isField()?'':'<span>生年月日</span><span>体重・身長</span>')+'</div>'+
    (people.length?people.map(rrowHtml).join(''):'<p class="rr-none">該当する方はいません</p>')+'</section>';
}
function stdHtml_(list){
  var nos=fsFloorNos_(), fb={0:[]}; fsFloorSig_=nos.join('/');
  nos.forEach(function(n){fb[n]=[]});
  list.forEach(function(r){var f=roomToFloor(r.room);(fb[f]||fb[0]).push(r)});
  return '<div class="rr-wrap '+(isField()?'rr-field':'rr-norec')+'">'+nos.map(function(n){return rrSecHtml_(floorLbl(n),fb[n])}).join('')+
    (fb[0].length?rrSecHtml_('階未設定（居室が未登録・'+nos.join('/')+'以外で始まる）',fb[0],true):'')+'</div>';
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
function secHtml(title,people,extraClass){
  if(!people.length) return '';                      // 該当者ゼロの区画は見出しごと出さない
  return '<div class="rsec'+(extraClass?' '+extraClass:'')+'"><h3>'+esc(title)+
    '<span class="cnt">'+people.length+'名</span></h3><div class="rlist">'+
    people.map(rcardHtml).join('')+'</div></div>';
}
function renderRoster(){
  var q=($('q').value||'').trim().toLowerCase();
  var box=$('rosterBox');
  var list=roster.filter(function(r){
    if(curFilter==='active'&&r.active===false)return false;
    if(curFilter==='out'&&r.active!==false)return false;
    if(r.room==='STAFF')return false;                /* ★職員行は出さない（本アプリ固有） */
    if(q){var hay=((r.name||'')+' '+(r.kana||'')+' '+(r.room||'')).toLowerCase();if(hay.indexOf(q)<0)return false}
    return true;
  }).sort(function(a,b){return String(a.room||'').localeCompare(String(b.room||''),'ja')||String(a.kana||'').localeCompare(String(b.kana||''),'ja')});
  /* 体重の索引は描画のたびに作り直す。失敗しても空にして一覧は必ず描画する。
     ★現場端末では索引そのものを作らない（体重は安全情報に含めない・rcardHtml と二重で守る） */
  try{ weightIdx=isField()?{}:buildWeightIndex(list); }catch(e){ weightIdx={}; }
  var cntEl=$('rosterCount');
  if(cntEl) cntEl.textContent=list.length?(list.length+'名'):'';
  if(cntEl&&cntEl.classList) cntEl.classList.toggle('rr-on-std',curView==='std');   /* 「標準」の画面の幅と人数の字（0名の時も幅を変えない） */
  rrKeys_([]);
  /* ★食形態一覧は【自前のデータ】（getMealList）で描く。共有名簿が空でも表は出せるので、
     下の「入居者がいません」より手前で片付ける。件数はビュー専用バーに出す。 */
  if(curView==='meal'){
    if(cntEl) cntEl.textContent='';
    box.innerHTML=mealHtml(q);
    /* ★用紙フィットは1打鍵ごとに走らせない。二分探索＋充填で数十回の強制レイアウトが要るため、
       検索窓の入力が引っかかる（2026-08-24 レビュー指摘 M-4）。150ms 待って最後の1回だけ掛ける。
       ★印刷経路（ボタン・Cmd+P）は直前に必ず自前で掛け直すので、紙の結果はこの遅延に左右されない。 */
    clearTimeout(fitMealSheet._t);
    fitMealSheet._t=setTimeout(function(){ try{ fitMealSheet(); }catch(e){ fsNoteAs_('印刷の準備', '食形態一覧の用紙フィット', e); } },150);
    return;
  }
  if(!list.length){box.innerHTML='<div class="empty">'+(roster.length?'該当する入居者がいません':(fsOn_()?'入居者がいません。入居者マスタで登録するか「設定」で接続してください':fsNoCfgMsg_()))+'</div>';return}
  var html;
  if(curView==='fl2'||curView==='fl4'){
    /* ★階が判定できない人（居室未登録等）を必ず「階未設定」として出す。落とすと誰も気づけない */
    /* 区画は施設情報の floors() の階だけ（下の階から・2026-12-05）。既定（floors 未設定）は １階・２階＝今までと同じ並び */
    var fNos=fsFloorNos_(); fsFloorSig_=fNos.join('/');
    var fb={0:[]}; fNos.forEach(function(n){fb[n]=[]});
    list.forEach(function(r){var f=roomToFloor(r.room);(fb[f]||fb[0]).push(r)});
    fNos.forEach(function(n){fb[n].sort(byRoom)}); fb[0].sort(byKana);
    var secs=fNos.map(function(n){return secHtml(floorLbl(n)+'入居者',fb[n])}),
        s0=secHtml('階未設定（居室が未登録・'+fNos.join('/')+'以外で始まる）',fb[0],'nofloor');
    html=(curView==='fl2')
      /* ★片側が0名でも空の div を置く。置かないと残った側が左列に寄り「左=1階」が崩れる */
      ? '<div class="fl-2col">'+secs.map(function(x){return x||'<div></div>'}).join('')+'</div>'+s0
      : '<div class="fl-4col">'+secs.join('')+s0+'</div>';
  }else if(curView==='kana'){
    var bucket={},other=[];
    list.forEach(function(r){var k=kanaRowOf(r); if(!k){other.push(r);return} (bucket[k]=bucket[k]||[]).push(r)});
    html=KANA_ROWS.map(function(p){
      var a=bucket[p[0]]; if(!a) return '';
      return secHtml(p[0],a.sort(byKana));
    }).join('')+secHtml('その他',other.sort(byKana),'nofloor');
  }else if(curView==='bday'){
    html=bdayHtml(list);
  }else{
    html=stdHtml_(list);
    /* 黄色の行の意味を、人数の横に添える（その行がある時だけ） */
    if(!isField()&&list.some(function(r){return r.hospitalized})) rrKeys_(['黄色の行＝入院中']);
    rrTop_();
  }
  box.innerHTML=html;
  Array.prototype.forEach.call(box.querySelectorAll('.rcard,.rrow'),function(el){
    /* カードは本物のボタンなので、Enter・Space でもこの click が1回だけ届く（自前の keydown を足すと2回開く） */
    el.addEventListener('click',function(){openResident(this.getAttribute('data-id'))});
  });
  if(curView==='bday') fitBdaySheet();
}
/* A4縦1枚に収める。行数で決め打ちせず、実際の高さを測って収まるまで縮める */
/* ═══ 誕生日一覧を刷る（2026-09-04 追加）═══
   ★刷る直前に必ず採寸し直す。描画時の1回だけだと、窓の幅を変えた後・別のタブを見ている間に
     再描画された後などに【未調整のまま】刷られる（食形態一覧は既に同じ備えをしている）。
   ★ボタンと ⌘/Ctrl+P の両方を通す。PCでは⌘/Ctrl+Pで刷る人が多い。 */
function bdayViewActive_(){
  var s=document.getElementById('bdaySheet');
  return !!(typeof curView!=='undefined' && curView==='bday' && s && s.offsetParent);
}
function bdayPrintGo_(){
  try{ if(bdayViewActive_()) fitBdaySheet(); }catch(e){ fsNoteAs_('印刷の準備', '誕生日表の用紙フィット', e); }
  window.print();
}
window.addEventListener('beforeprint',function(){
  if(!bdayViewActive_()) return;
  try{ fitBdaySheet(); }catch(e){ fsNoteAs_('印刷の準備', '誕生日表の用紙フィット（Cmd/Ctrl+P）', e); }
});
var BDAY_PRINT_H_PX = 277 * 96 / 25.4;   // A4縦297mm − 上下マージン10mm
var BDAY_PRINT_W_PX = 190 * 96 / 25.4;   // A4縦210mm − 左右マージン10mm
function fitBdaySheet(){
  var sheet=$('bdaySheet'); if(!sheet) return;
  /* ★非表示のときは測らない（offsetHeight が 0 になり「収まった」と誤判定する） */
  if(!sheet.offsetParent) return;
  var tbls=sheet.querySelectorAll('.btbl');
  var cols=sheet.querySelectorAll('.bcol');
  var hd=sheet.querySelector('.bday-hd'), ft=sheet.querySelector('.bday-ft');
  if(!tbls.length||!cols.length) return;
  function measure(){
    var tall=0;
    for(var i=0;i<cols.length;i++) tall=Math.max(tall,cols[i].offsetHeight);
    /* ★書式不正の氏名行(.bday-bad)も印刷に出るので必ず数える。.bday-warn は紙に出ないので数えない */
    var bad=sheet.querySelector('.bday-bad');
    return (hd?hd.offsetHeight:0)+tall+(ft?ft.offsetHeight:0)+(bad?bad.offsetHeight+4:0)+16;
  }
  function width(){
    var w=0;
    for(var i=0;i<tbls.length;i++) w+=tbls[i].offsetWidth;
    var gapPx=0;
    try{ gapPx=parseFloat(getComputedStyle(sheet.querySelector('.bday-2col')).columnGap)||0; }catch(e){ gapPx=10; }
    return w+gapPx;
  }
  function apply(s){
    var p = s>=11 ? 3 : s>=9 ? 2 : s>=8 ? 1 : 0;
    for(var i=0;i<tbls.length;i++){ tbls[i].style.fontSize=s+'px'; }
    sheet.style.setProperty('--bpad', p+'px');
    /* 大小は必ず「☆誕生日一覧☆ ＞ 誕生日順/年齢順 ＞ 本文」の順にする */
    sheet.style.setProperty('--btitle', Math.round(s*1.7)+'px');
    sheet.style.setProperty('--bhd1',   Math.round(s*2.1)+'px');
    sheet.style.setProperty('--bhd2',   Math.round(s*1.4)+'px');
  }
  /* 高さにも安全余裕を置く（幅と同じ考え方）。境目ぴったりだと、端末の行の丸め方が
     1px違うだけで最終行が2枚目へ落ちる。8px＝約2mm。 */
  function tooTall(){ return measure()>BDAY_PRINT_H_PX-8; }
  function tooWide(){ return width()>BDAY_PRINT_W_PX-6; }   /* 幅は6pxの安全余裕（紙では左右が切れる） */
  function fits(){ return !tooTall() && !tooWide(); }
  var MAX=22, MIN=7, STEP=0.25;
  var lo=0, hi=Math.round((MAX-MIN)/STEP);
  var sizeOf=function(k){ return Math.round((MIN+k*STEP)*100)/100; };
  apply(sizeOf(lo));
  if(fits()){
    while(lo<hi){
      var mid=Math.ceil((lo+hi)/2);
      apply(sizeOf(mid));
      if(fits()) lo=mid; else hi=mid-1;
    }
  }
  apply(sizeOf(lo));
  /* それでも収まらない時は黙って溢れさせない。画面にだけ理由を出す（印刷物には出さない） */
  var over=!fits(), wide=tooWide();
  var warn=sheet.querySelector('.bday-warn');
  if(over&&!warn){
    warn=document.createElement('div'); warn.className='bday-warn';
    warn.textContent = wide
      ? '⚠️ お名前の長い方がいるため、A4縦1枚の幅に収まりません。この方の氏名表記をご確認ください（紙では左右が切れます）。'
      : '⚠️ 人数が多く、この文字サイズではA4縦1枚に収まりません。上の「在籍／退去」で絞り込むか、2枚に分けて印刷してください。';
    sheet.insertBefore(warn,sheet.firstChild);
  }else if(!over&&warn){ warn.parentNode.removeChild(warn); }
}

/* ═══════════ 食形態一覧（A3縦1枚の配膳表・2026-08-24 追加）═══════════
   Googleスプレッドシート「入居者情報」の【食事形態】タブを、入居者マスタ（正本）のデータから
   作り直したもの。手作業の転記をやめる。原本の壊れた列（表の右外に出ている「0g」）は写さず、
   備考の文字切れ（原本は3行目が切れている）も作らない。

   ★取得は action=getMealList（在籍者ぶんを1往復・約3秒）。GASがまだ古い端末では
     getResident の1人ずつ取得へ自動で落ちる（在籍30名で約13秒・2026-08-24 実測）。
   ★端末に保存しない（localStorage には書かない）。メモリにも帳票に出す項目だけを残す。
   ★誰か1人を黙って落とさない。取得できなかった方も行は必ず出し、欄に「⚠取得できず」を出す
     （空欄のままだと「特に指示なし」と読めてしまい、配膳の事故につながる）。 */
var MEAL_KEYS=['id','name','kana','room','careLevel','copayRate','birthDate',
               'mealStaple','mealSide','mealNote','allergy','sideEffects','broken','err'];
/* 原本の列幅（CSS px 実測・合計1298px）の比。A3縦の印字可能幅いっぱいに同じ比で配る。
   ★1点だけ原本と変えている: 【入居者】を 7.70% → 9.65% に広げ、そのぶんを連番・居室・年齢・
     介護度（どれも数字1〜3桁で余っている列）から回した。原本の紙幅(1298px)より A3縦の
     印字可能幅が狭いぶん、お名前が2行に折り返してしまうため。数字列は削っても見出しが収まる幅を残す。
   ★これは【下限】。実データの最長氏名が1行で収まらない時は fitMealSheet() が氏名列をさらに広げ、
     増やしたぶんを下の MEAL_FLEX（主食〜禁忌等の5列）から比のまま差し引く（2026-08-24 指示）。 */
var MEAL_COLS=[
  ['',      2.600,'mno'],  ['居室',    3.600,''],   ['入居者',  9.650,'mnm'],
  ['年齢',   3.600,'mnum'],['介護度',   4.500,'mnum'],['負担|割合',4.006,'mnum'],
  ['主食',  15.177,''],    ['副食',    14.869,''],  ['食事備考',17.268,''],
  ['アレルギー',12.327,''],['禁忌等',  12.404,'']
];
var MEAL_NAME_COL=2;                  /* 氏名列の位置（MEAL_COLS の添字） */
var MEAL_FLEX=[6,7,8,9,10];           /* 氏名列を広げた時に幅を出す列（主食・副食・備考・アレルギー・禁忌） */
var MEAL_NAME_PCT_MAX=16;             /* 氏名列の上限%。これを超えるくらいなら文字を小さくする */
var mealRows=null;      /* 取得できた行（メモリのみ・端末には残さない） */
var mealLoading=false;  /* 取得中（連打防止） */
var mealMsg='';         /* 画面に出す状態（進捗・失敗の理由） */
var mealVia='';         /* 'bulk'（1往復）／'one'（1人ずつ）。脚注に出す */
var mealSeq=0;          /* 応答の追い越し対策。古い応答で新しい表を潰さない */

function mealPick_(o){
  var r={};
  for(var i=0;i<MEAL_KEYS.length;i++){ var k=MEAL_KEYS[i]; if(o[k]!==undefined&&o[k]!==null) r[k]=o[k]; }
  return r;
}
function mealSetMsg_(m){ mealMsg=m; var e=$('mealStatus'); if(e) e.textContent=m; }
/* いま食形態一覧を「画面に出している」か。詳細画面へ移った時に用紙指定が効かないようにするため、
   ビューidだけでなく一覧画面が表示中かも見る（見ないと個票の印刷までA3になる） */
function mealViewActive_(){
  var sc=$('sc-list');
  return curView==='meal' && !!sc && sc.classList.contains('on');
}
function paintMealBar(){
  var bar=$('mealBar'); if(!bar) return;
  var on=mealViewActive_();
  bar.style.display=on?'flex':'none';
  document.body.classList.toggle('meal-on',on);   // 印刷CSSをこのビュー限定にするため
  /* ★この表は在籍固定（配膳表のため）。押しても表が変わらない在籍/退去チップは画面から外す。
     他のビューへ戻ったら必ず出し直す（既存の絞り込みは1つも変えていない） */
  var fr=$('filterRow'); if(fr) fr.style.display=on?'none':'';
  var st=$('mealStatus');
  if(st) st.textContent = on ? (mealMsg || (mealRows?(mealRows.length+'名'):'')) : '';
  var rl=$('mealReload'), pr=$('mealPrint');
  if(rl) rl.disabled=mealLoading;
  if(pr) pr.disabled=mealLoading||!mealRows||!mealRows.length;
}
/* 同時に n 本まで走らせる。GASは1件あたり約2.5秒で、直列だと30名で75秒かかる（2026-08-24 実測）。
   6本で13秒。これ以上増やしてもGAS側の同時実行の上限に当たるだけで速くならない。 */
function mealPool_(items,n,fn,onTick){
  return new Promise(function(res){
    var out=new Array(items.length), next=0, done=0;
    if(!items.length){ res(out); return }
    function run(){
      if(next>=items.length) return;
      var k=next++;
      fn(items[k]).then(function(v){ out[k]=v },function(){ out[k]=null })
        .then(function(){
          done++; if(onTick) onTick(done,items.length);
          if(done===items.length) res(out); else run();
        });
    }
    for(var i=0,lanes=Math.min(n,items.length);i<lanes;i++) run();
  });
}
function mealLoad(force){
  if(mealLoading) return;
  if(mealRows&&!force) return;
  if(!fsOn_()){ mealRows=null; mealSetMsg_(fsNoCfgMsg_(true)); paintMealBar(); renderRoster(); return }
  var seq=++mealSeq;
  mealLoading=true; mealVia=''; mealSetMsg_('取得中…'); paintMealBar(); renderRoster();
  apiGet({action:'getMealList'},30000).then(function(d){
    if(seq!==mealSeq) return;                       // 追い越された応答は捨てる
    var rows=(d&&d.rows)||[];
    if(!Array.isArray(rows)) throw new Error('応答が不正です');
    /* ★職員マーカー行（居室 STAFF）は配膳表に載せない。一覧・1人ずつ取得の経路と同じ扱いにする
       （現在マスタに該当行は無いが、増えた時に一括取得の経路にだけ幽霊行が出るのを防ぐ） */
    mealRows=rows.filter(function(r){ return String(r.room==null?'':r.room).trim().toUpperCase()!=='STAFF' })
                 .map(mealPick_);
    mealVia='bulk'; mealLoading=false;
    mealSetMsg_(''); paintMealBar(); renderRoster();
  }).catch(function(e){
    if(seq!==mealSeq) return;
    /* GASがまだ古い（getMealList 未実装）＝「不明なaction」。1人ずつ取得へ落として同じ表を作る。
       ★ここで諦めると、GASを貼り替えるまで帳票が出せない。配信の順序に縛られないようにする。 */
    if(/不明なaction/.test(String((e&&e.message)||''))){ mealLoadOneByOne_(seq); return }
    mealLoading=false; mealRows=null;
    mealSetMsg_(fsErrWords_(e,'食形態一覧の取得','取得できませんでした。通信の状態を確かめて、しばらくしてからもう一度お試しください'));
    paintMealBar(); renderRoster();
  });
}
function mealLoadOneByOne_(seq){
  var list=roster.filter(function(r){ return r.active!==false && r.room!=='STAFF' });
  if(!list.length){
    /* ★名簿がまだ届いていない（起動直後・オフライン等）。ここで空の表を作ると、
       0名の紙が「全員ぶんの一覧」として出てしまう。作らずに理由を出す。 */
    mealRows=null; mealVia=''; mealLoading=false;
    mealSetMsg_('名簿を読み込めていないため作れませんでした。「🔄 最新に取り直す」を押してください');
    paintMealBar(); renderRoster(); return;
  }
  mealSetMsg_('取得中… 0/'+list.length+'名');
  var fromRoster=function(r,extra){
    var o={id:r.masterId,name:r.name,kana:r.kana,room:r.room,careLevel:r.careLevel,birthDate:r.birthDate};
    if(extra) for(var k in extra){ if(Object.prototype.hasOwnProperty.call(extra,k)) o[k]=extra[k]; }
    return mealPick_(o);
  };
  mealPool_(list,6,function(r){
    return apiGetRetry({action:'getResident',id:r.masterId}).then(function(d){
      /* ★通信は成功したが中身が空（名簿にはいるがマスタに無い等）は「取れなかった」として扱う。
         空欄のまま出すと「特に指示なし」と読めてしまい、この帳票では事故になる */
      if(!d||(!d.record&&!d.name)) return fromRoster(r,{err:true});
      var rec=(d&&d.record)||d||{};
      return fromRoster(r,{name:rec.name||r.name, copayRate:rec.copayRate, birthDate:rec.birthDate||r.birthDate,
        mealStaple:rec.mealStaple, mealSide:rec.mealSide, mealNote:rec.mealNote,
        allergy:rec.allergy, sideEffects:rec.sideEffects});
    }).catch(function(){ return fromRoster(r,{err:true}) });   /* 1人ぶん取れなくても行は残す */
  },function(done,total){ if(seq===mealSeq) mealSetMsg_('取得中… '+done+'/'+total+'名') })
  .then(function(out){
    if(seq!==mealSeq) return;
    /* 想定外の例外で null になった枠も、名簿の情報で行を作って必ず埋める（人を消さない） */
    mealRows=out.map(function(v,i){ return v || fromRoster(list[i],{err:true}) });
    mealVia='one'; mealLoading=false; mealSetMsg_(''); paintMealBar(); renderRoster();
  });
}
/* 介護度は原本と同じく数字だけにする（要介護4 → 4）。要支援は「支1」。
   それ以外（事業対象者・空欄など）は原文のまま出す（勝手に丸めない・原則6） */
function mealCareLv_(v){
  var s=String(v==null?'':v).trim().replace(/[０-９]/g,function(c){return String.fromCharCode(c.charCodeAt(0)-0xFEE0)});
  var m=/要介護\s*([1-5])/.exec(s); if(m) return m[1];
  m=/要支援\s*([1-2])/.exec(s); if(m) return '支'+m[1];
  return s;
}
/* 介護度の数値（平均に使う）。要支援・事業対象者は平均に入れない */
function mealCareNum_(v){ var s=mealCareLv_(v); return /^[1-5]$/.test(s)?parseInt(s,10):null }
/* 負担割合は原本と同じ表記（1／2／3／保護）。既存の copayLabel() は数字以外を落として
   「保護」が「割」に化けるため、この帳票では使わない */
function mealCopay_(v){ return String(v==null?'':v).trim() }

function mealHtml(q){
  if(!mealRows){
    /* ★失敗の理由（mealMsg）が無い間は「読み込み中」。起動直後の名簿待ちで、
       失敗していないのに失敗の文言を出さない */
    return (mealLoading||!mealMsg)
      ? '<div class="loading">'+esc(mealMsg||'読み込み中…')+'</div>'
      : '<div class="empty">'+esc(mealMsg)+
        '<br>上の「🔄 最新に取り直す」を押すか、「設定」で接続をご確認ください</div>';
  }
  var rows=mealRows.slice();
  if(q) rows=rows.filter(function(r){
    var hay=((r.name||'')+' '+(r.kana||'')+' '+(r.room||'')).toLowerCase();
    return hay.indexOf(q)>=0;
  });
  rows.sort(byKana);                                   /* 原本と同じ五十音順 */
  if(!rows.length) return '<div class="empty">該当する入居者がいません</div>';

  var nMiss=0, ageSum=0, ageN=0, careSum=0, careN=0;
  var body=rows.map(function(r,i){
    var miss=(r.err===true||r.broken===true);
    if(miss) nMiss++;
    var age=calcAge(r.birthDate);
    if(age!=='') { ageSum+=age; ageN++; }
    var cn=mealCareNum_(r.careLevel);
    if(cn!==null){ careSum+=cn; careN++; }
    /* 値が無い欄は、取得できなかった行では「⚠取得できず」にする。
       空欄のままだと「特に指示なし」と読めてしまう（配膳の事故につながる） */
    var v=function(s){
      s=String(s==null?'':s);
      if(s!=='') return esc(s);
      return miss?'<span class="mbad">⚠取得できず</span>':'';
    };
    return '<tr>'+
      '<td class="mno mnum">'+(i+1)+'</td>'+
      '<td class="mnum">'+esc(r.room)+'</td>'+
      /* ★氏名セルには必ず mnm を付ける（折り返し禁止と、列幅を決める実測の対象がこの class） */
      '<td class="mnm">'+esc(r.name)+'</td>'+
      '<td class="mnum">'+v(age)+'</td>'+
      '<td class="mnum">'+esc(mealCareLv_(r.careLevel))+'</td>'+
      '<td class="mnum">'+v(mealCopay_(r.copayRate))+'</td>'+
      '<td>'+v(r.mealStaple)+'</td>'+
      '<td>'+v(r.mealSide)+'</td>'+
      '<td>'+v(r.mealNote)+'</td>'+
      '<td>'+v(r.allergy)+'</td>'+
      '<td>'+v(r.sideEffects)+'</td></tr>';
  }).join('');

  var today=new Date();
  var stamp=today.getFullYear()+'/'+(today.getMonth()+1)+'/'+today.getDate();
  var avg=[];
  if(ageN) avg.push('平均年齢 '+(Math.round(ageSum/ageN*10)/10));
  if(careN) avg.push('平均介護度 '+(Math.round(careSum/careN*100)/100));
  var notes=['在籍'+rows.length+'名'];
  if(q) notes.push('検索「'+q+'」で絞り込み中');
  if(nMiss) notes.push('⚠ '+nMiss+'名は情報を取得できませんでした（表では「⚠取得できず」と表示）');
  if(mealVia==='one') notes.push('1人ずつ取得（入居者マスタの一括取得がまだ使えません）');
  notes.push('退去の方は載せていません');
  notes.push('この表は「🚫 印刷しない」の指定を反映していません（施設内の配膳用）');
  notes.push('入居者マスタの内容から自動作成');

  return '<div class="meal-sheet" id="mealSheet">'+
    '<div class="meal-hd"><span class="mt1">食形態一覧</span>'+
      '<span class="mt2">'+esc(avg.join('　'))+'</span>'+
      '<span class="mt3">印刷日 '+stamp+'</span></div>'+
    '<table class="mtbl"><colgroup>'+
      MEAL_COLS.map(function(c){return '<col style="width:'+c[1]+'%">'}).join('')+
    '</colgroup><thead><tr>'+
      /* 見出しの「|」は改行位置の指定（原本と同じ「負担／割合」の切れ方にする）。
         見出し文字はこちらで持つ固定値なので、esc したあとに置き換えても入力は混ざらない */
      MEAL_COLS.map(function(c){return '<th'+(c[2]?' class="'+c[2]+'"':'')+'>'+esc(c[0]).replace(/\|/g,'<br>')+'</th>'}).join('')+
    '</tr></thead><tbody>'+body+'</tbody></table>'+
    '<div class="meal-ft">'+esc(notes.join('　／　'))+'</div>'+
  '</div>';
}

/* A3縦1枚を「いっぱいまで」使う（2026-08-24 指示）。行数で決め打ちせず、実際に測って決める。
   ①文字サイズ … 1枚に収まる最大を二分探索で採る
   ②氏名列の幅 … 試す文字サイズごとに【実データの最長氏名が1行で収まる幅】へ広げ、増やしたぶんを
                  主食〜禁忌等の5列から比のまま差し引く。上限16%を超えるならその文字サイズは不採用
                  （＝文字を小さくしてでも氏名は折り返さない）
   ③余った高さ … 全行の上下余白(--mpv)へ均等に配り、表の下端を印字可能面の下端へ寄せる。
                  原本（9pt文字・53pxの行）と同じ「小さめの文字＋ゆったりした行」になる
   ★測る時だけ表の幅を【紙の幅】に固定する。画面の幅（最大980px）のまま測ると備考の折返し
     行数が変わり、紙に載る高さを読み違える（daycare-roster の withPrintMetrics_ と同じ考え方）。 */
var MEAL_PAGE_MM = 8;                    /* 用紙の余白。プリンタの印字不能域（約5mm）を避けつつ最大限使う */
var MEAL_PRINT_W_PX = (297-MEAL_PAGE_MM*2) * 96 / 25.4;   // A3縦の印字可能幅 ≈1062px
var MEAL_PRINT_H_PX = (420-MEAL_PAGE_MM*2) * 96 / 25.4;   // 同 高さ ≈1527px
var MEAL_FS_MIN=7, MEAL_FS_MAX=22, MEAL_FS_STEP=0.25;
var MEAL_PV_BASE=0.3;                    /* セル上下余白の下限（em・CSS の .mtbl td 既定と一致させる） */
/* 最長氏名の幅を「文字サイズ1pxあたり何px」で測る。実データから測るので入居者が入れ替われば自動で追従。
   ★氏名セルと同じ書体・字間で測る（違う書体で測ると紙で1行に収まらない）。 */
function mealNameRatio_(tbl){
  var cell=tbl.querySelector('tbody .mnm'); if(!cell) return 0;
  var cs=getComputedStyle(cell), probe=document.createElement('span');
  probe.style.cssText='position:absolute;left:-9999px;top:-9999px;visibility:hidden;white-space:nowrap;'+
    'font-family:'+cs.fontFamily+';font-weight:'+cs.fontWeight+';letter-spacing:'+cs.letterSpacing+';font-size:100px';
  document.body.appendChild(probe);
  var max=0, cells=tbl.querySelectorAll('tbody .mnm');
  for(var i=0;i<cells.length;i++){
    probe.textContent=cells[i].textContent||'';
    if(probe.offsetWidth>max) max=probe.offsetWidth;
  }
  probe.parentNode.removeChild(probe);
  return max/100;
}
function fitMealSheet(){
  var sheet=$('mealSheet'); if(!sheet) return;
  if(!sheet.offsetParent) return;     /* 非表示のときは測らない（0px で「収まった」と誤判定する） */
  var tbl=sheet.querySelector('.mtbl'); if(!tbl) return;
  var cols=tbl.querySelectorAll('col');
  if(cols.length!==MEAL_COLS.length) return;   /* 表の形が違う＝何もしない（勝手に壊さない） */
  var st=document.createElement('style');
  st.textContent='#mealSheet{width:'+Math.round(MEAL_PRINT_W_PX)+'px !important;max-width:none !important;'+
    'overflow:visible !important;padding:0 !important}'+
    '#mealSheet .mtbl{min-width:0 !important}'+
    '#mealSheet .meal-warn{display:none !important}';   /* 警告は紙に出ないので高さに数えない */
  document.head.appendChild(st);

  var nameRatio=mealNameRatio_(tbl);
  var rowCnt=tbl.rows.length||1;
  var setFs=function(s){ sheet.style.setProperty('--mfs',s+'px') };
  var setPv=function(v){ sheet.style.setProperty('--mpv',(Math.round(v*1000)/1000)+'em') };
  /* 氏名列を「最長氏名が1行で収まる幅」へ広げる。広げきれない（上限超え）時は false を返す */
  var layout=function(fs){
    var innerW=tbl.clientWidth||MEAL_PRINT_W_PX;
    var needPx=nameRatio*fs + fs*0.5 + 3;      /* 文字幅＋左右padding(.25em×2)＋罫線と安全代 */
    var base=MEAL_COLS[MEAL_NAME_COL][1];
    var want=Math.max(base, needPx/innerW*100);
    var pct=Math.min(want, MEAL_NAME_PCT_MAX);
    var delta=pct-base, sum=0, i;
    for(i=0;i<MEAL_FLEX.length;i++) sum+=MEAL_COLS[MEAL_FLEX[i]][1];
    for(i=0;i<MEAL_COLS.length;i++){
      var w=MEAL_COLS[i][1];
      if(i===MEAL_NAME_COL) w=pct;
      else if(MEAL_FLEX.indexOf(i)>=0) w=w-delta*(w/sum);
      cols[i].style.width=(Math.round(w*1000)/1000)+'%';
    }
    return want<=MEAL_NAME_PCT_MAX;
  };
  /* ★収まりの判定にも詰め方にも、印字可能高さの1%（約15px＝4mm）を安全代として残す。
     ぎりぎりまで使うと、測定時と実印刷のわずかな差（プリンタ余白の丸め・フォントの実測差）で
     最終行が2枚目へ落ちる。「紙いっぱい」より「必ず1枚」を優先する（2026-08-24 レビュー指摘 M-1）。 */
  var fitH=MEAL_PRINT_H_PX*0.99;
  var nameOk=true, heightOk=true;
  var test=function(fs){
    setFs(fs); setPv(MEAL_PV_BASE);
    nameOk=layout(fs);
    heightOk=(sheet.offsetHeight<=fitH);
    return nameOk&&heightOk;
  };
  var sizeOf=function(k){ return Math.round((MEAL_FS_MIN+k*MEAL_FS_STEP)*100)/100 };
  var lo=0, hi=Math.round((MEAL_FS_MAX-MEAL_FS_MIN)/MEAL_FS_STEP);
  if(test(sizeOf(lo))){
    while(lo<hi){
      var mid=Math.ceil((lo+hi)/2);
      if(test(sizeOf(mid))) lo=mid; else hi=mid-1;
    }
  }
  var fs=sizeOf(lo);
  test(fs);                                  /* 採用値で最終状態にそろえる（nameOk/heightOk もここの値） */
  /* 氏名がどうしても1行に収まらない時だけ折り返しへ戻す。文字を欠けさせるより折る（最後の逃げ道） */
  tbl.classList.toggle('namewrap',!nameOk);

  /* ③ 余った高さを全行の上下余白へ配る。★足しすぎて2枚目に落ちるのは絶対に避ける（最後に必ず戻す） */
  var fillTo=fitH;
  var pv=MEAL_PV_BASE;
  if(heightOk){
    for(var t=0;t<8;t++){
      var gap=fillTo-sheet.offsetHeight;
      if(gap<2) break;
      pv+=(gap/(2*rowCnt))/fs;                /* px → em（セルの上下2辺・全行に等しく足す） */
      setPv(pv);
    }
    var guard=0;
    while(sheet.offsetHeight>fillTo && pv>MEAL_PV_BASE && guard++<60){
      var over=sheet.offsetHeight-fillTo;
      pv=Math.max(MEAL_PV_BASE, pv-Math.max(0.02,(over/(2*rowCnt))/fs));
      setPv(pv);
    }
  }
  var usedPct=Math.round(sheet.offsetHeight/MEAL_PRINT_H_PX*100);
  st.remove();
  /* 収まらない時は黙って溢れさせない。画面にだけ理由を出す（印刷物には出さない） */
  var warn=sheet.querySelector('.meal-warn'), msg='';
  if(!heightOk) msg='⚠️ 人数が多い（または備考が長い）ため、いちばん小さい文字でもA3縦1枚に収まりません。'+
      '検索で絞り込むか、2枚に分けて印刷してください。';
  else if(!nameOk) msg='⚠️ お名前が長い方がいるため、1行に収めきれませんでした（その方だけ2行になります）。'+
      'お名前の表記をご確認ください。';
  if(msg){
    if(!warn){ warn=document.createElement('div'); warn.className='meal-warn'; sheet.insertBefore(warn,sheet.firstChild); }
    warn.textContent=msg;
  }else if(warn){ warn.parentNode.removeChild(warn); }
  return {fs:fs, pv:pv, usedPct:usedPct, nameOk:nameOk, heightOk:heightOk};   /* 検証用（画面には出さない） */
}

/* 「🖨️ A3縦で印刷」。用紙の指定は静的CSSに書かず、印刷の直前だけ注入して必ず外す。
   ★静的に書くと従来のA4印刷（個票・全体・誕生日一覧）まで用紙が変わる。
   ★外し忘れると、次に個票を刷った時までA3で出る。外す経路は3つ
     （afterprint／印刷メディアの終了／保険のタイマー）。1つでも動けば戻る。 */
function fsMealPageOn(){
  if($('fsMealPage')) return;
  var st=document.createElement('style');
  st.id='fsMealPage';
  st.textContent='@media print{@page{size:A3 portrait;margin:'+MEAL_PAGE_MM+'mm}}';
  document.head.appendChild(st);   /* ページ冒頭の静的 @page より後ろへ足す＝後勝ち */
}
function fsMealPageOff(){ var st=$('fsMealPage'); if(st&&st.parentNode) st.parentNode.removeChild(st) }
function fsPrintMeal(){
  if(!mealViewActive_()) return;
  fitMealSheet();                  /* 直前に測り直す（窓の幅・取得内容が変わっていることがある） */
  fsMealPageOn();
  var off=function(){ fsMealPageOff() };
  try{ window.addEventListener('afterprint',off,{once:true}); }catch(e){ window.addEventListener('afterprint',off); }
  /* ★「抜けた」と読むのは matches:true を一度見た後の false だけ。Chrome 158.0.8127.107 以降の PDF 出力では、
     beforeprint の中で style を足すと（fitMealSheet の採寸）true より先に false が1回届き、そこで外すと
     A3 の指定が消えて A4 で刷られていた（2026-12-04 実測）。true が来ない時は afterprint と下の保険が外す */
  try{
    if(window.matchMedia){
      var mq=window.matchMedia('print'), seen=!!mq.matches;
      var h=function(ev){ if(ev.matches){ seen=true; return; } if(!seen) return; off();
        if(mq.removeEventListener)mq.removeEventListener('change',h); else if(mq.removeListener)mq.removeListener(h); };
      if(mq.addEventListener)mq.addEventListener('change',h); else if(mq.addListener)mq.addListener(h);
    }
  }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsPrintMeal.1', e); }
  setTimeout(off,60000);           /* 保険: afterprint が来ないブラウザでも必ず戻す */
  window.print();
}
/* OSの印刷ショートカット（Cmd/Ctrl+P）とPDF出力は上の関数を通らない。
   ★食形態一覧を画面に出している時だけ同じ用紙指定を通す。他のビュー・詳細画面では何もしない
     ＝従来の紙（A4）は1pxも変わらない。 */
window.addEventListener('beforeprint',function(){
  if(!mealViewActive_()) return;
  fitMealSheet();      /* ★ここでも測り直す。ボタンを通らない経路では未調整のまま刷られる */
  fsMealPageOn();
  setTimeout(fsMealPageOff,60000);   /* 保険その3: afterprint も matchMedia も来ない環境向け */
});
window.addEventListener('afterprint',function(){ fsMealPageOff(); });
/* 保険その2: afterprint が発火しない環境（一部のiPad等）向け。印刷メディアを抜けたら必ず外す。
   ★ボタン経路(fsPrintMeal)は3経路で外すが、Cmd/Ctrl+P・PDF出力は上の beforeprint 経由なので、
     ここで同じ保険を張らないと A3 の用紙指定が残り、次に個票を刷るとA3で出る
     （原則2・2026-08-24 レビュー指摘 H-2）。
   ★「抜けた」と読むのは beforeprint の後に matches:true を一度見た後の false だけ（上のボタン経路と同じ理由）。 */
var fsMealMqSeen_=false;
(function(){
  try{
    if(!window.matchMedia) return;
    var mq=window.matchMedia('print');
    window.addEventListener('beforeprint',function(){ fsMealMqSeen_=!!mq.matches; });
    var h=function(ev){ if(ev.matches){ fsMealMqSeen_=true; return; } if(!fsMealMqSeen_) return; fsMealMqSeen_=false; fsMealPageOff(); };
    if(mq.addEventListener) mq.addEventListener('change',h); else if(mq.addListener) mq.addListener(h);
  }catch(e){ if(typeof fsCatchNote_==='function') fsCatchNote_('c.fsMealMq.1', e); }
})();


/* スマホ（640px 以下）でタブの段を「表示：〇〇」のボタン1つに畳む（2026-12-28 代表者の決定）。入居者マスタの vfInit_（resident-master-boot.js）と同じ動き。
   ★VF-SAME から関数の終わりまでは、入居者マスタと一字一句同じにする（試験 fs_view_fold_test が確かめる）。片方を直したらもう片方も直す。
   タブそのもの（.vtab）は1組だけで、押した後の動き（setView）・現場の端末で隠す条件は今のまま。ここは開け閉めと、ボタンの字をタブに合わせることだけ */
function vfInit_(){
  var vt=$('viewTabs'), bar=$('vfBar'), keys=$('rosterKeys'), q=$('vfQ'), sc=$('sc-list');
  if(!vt||!bar||!keys||!q||!sc||!window.matchMedia||!window.MutationObserver) return;
  var mq=window.matchMedia('(max-width:640px)'), wide=window.innerWidth, qOpen=false, last=null;   /* last＝今タブに置いている焦点 */
  var groups=[{row:$('vfSee'),btn:$('vfSeeBtn'),word:'表示'}];
  function tabsOf(row){ return Array.prototype.filter.call(row.querySelectorAll('.vtab'),function(b){ return b.style.display!=='none'; }); }
  function groupOf(el){ return groups.filter(function(g){ return g.row.contains(el); })[0]; }
  function openNow(){ return groups.filter(function(g){ return g.row.classList.contains('vf-open'); })[0]; }
  /* 開くのは1つだけ（row が無ければ両方閉じる） */
  function show(row){
    groups.forEach(function(g){
      var on=g.row===row;
      g.row.classList.toggle('vf-open',on); g.btn.setAttribute('aria-expanded',on?'true':'false');
      g.btn.querySelector('.vf-ar').textContent=on?'▴':'▾';
    });
    /* 一覧が短い時も、開いた選択肢の下の端まで送って見られるように、画面の丈を足す（閉じたら戻す） */
    sc.style.minHeight=row?Math.ceil(row.getBoundingClientRect().bottom-sc.getBoundingClientRect().top+12)+'px':'';
  }
  function paint(){
    groups.forEach(function(g){
      var t=g.row.querySelector('.vtab.on'), name=t?t.textContent.trim():'';
      g.btn.querySelector('.vf-nm').textContent=g.word+(name?'：'+name:'');
      g.btn.setAttribute('data-on',t?'1':'0');
    });
  }
  /* 行の意味の一言: 絞り込み・人数と同じ行に入れば出し、入らなければ「？」で開く */
  function legend(){
    keys.classList.remove('vf-shut','vf-two'); q.hidden=true;   /* 「？」の無い時の幅で測る */
    if(!mq.matches||keys.hidden) return;
    keys.style.whiteSpace='nowrap';
    var over=keys.scrollWidth>keys.clientWidth;
    keys.style.whiteSpace='';
    q.hidden=!over; q.setAttribute('aria-expanded',over&&qOpen?'true':'false');
    keys.classList.toggle('vf-two',over); keys.classList.toggle('vf-shut',over&&!qOpen);
  }
  /* VF-SAME ここから下は入居者マスタの vfInit_ と同じ */
  groups.forEach(function(g){
    g.btn.addEventListener('click',function(e){
      var open=g.btn.getAttribute('aria-expanded')!=='true';
      show(open?g.row:null);
      if(open&&e.detail===0){ var t=g.row.querySelector('.vtab.on')||tabsOf(g.row)[0]; if(t) t.focus(); }   /* キーボードで開いた時は選択肢へ */
    });
  });
  q.addEventListener('click',function(){ qOpen=!qOpen; legend(); });
  /* 選んだら閉じる。setView より先に閉じて焦点をボタンへ戻す（保存していない時の確かめの窓は、閉じた後に焦点を元の所＝見えているボタンへ返せる） */
  vt.addEventListener('click',function(e){
    var t=e.target.closest('.vtab'), g=t&&mq.matches&&groupOf(t); if(!g) return;
    show(null); g.btn.focus();
  },true);
  /* 矢印の鍵: 開いた選択肢の中を回るだけ（選ぶのは Enter）。畳んでいる段のタブへは行かない。広い幅は今までどおり */
  vt.addEventListener('keydown',function(e){
    var t=mq.matches&&e.target.closest('.vtab'); if(!t) return;
    var d=(e.key==='ArrowRight'||e.key==='ArrowDown')?1:(e.key==='ArrowLeft'||e.key==='ArrowUp')?-1:0; if(!d) return;
    e.preventDefault(); e.stopPropagation();
    var l=tabsOf(groupOf(t).row); l[(l.indexOf(t)+d+l.length)%l.length].focus();
  },true);
  document.addEventListener('keydown',function(e){
    var g=e.key==='Escape'&&openNow(); if(g){ show(null); g.btn.focus(); }
  });
  /* 別の所を押した・焦点が外へ移った時は閉じる */
  function away(e){
    var t=e.target; if(vt.contains(t)){ if(e.type==='focusin') last=t; return; }
    last=null; if(openNow()&&!bar.contains(t)) show(null);
  }
  /* 開いている時に外を押した1回は「閉じるだけ」にする（下の行やボタンまで一緒に動かさない）。
     mousedown も止める（検索欄に焦点が入って文字の盤が出る・選ぶ欄が開くのを防ぐ）。送り始めた時は pointercancel で忘れ、次の押しは普通に効く。
     鍵で押した時（detail＝0）は止めない */
  var eat=false;
  document.addEventListener('pointerdown',function(e){ eat=!!(mq.matches&&openNow()&&!vt.contains(e.target)&&!bar.contains(e.target)); },true);
  document.addEventListener('pointercancel',function(){ eat=false; },true);
  document.addEventListener('mousedown',function(e){ if(eat) e.preventDefault(); },true);
  document.addEventListener('click',function(e){
    if(!eat) return;
    eat=false; if(e.detail===0) return;
    e.preventDefault(); e.stopPropagation();
  },true);
  ['pointerdown','click','focusin'].forEach(function(n){ document.addEventListener(n,away); });
  /* 幅が変わった時（端末を横にする・境目をまたぐ）だけ閉じる。高さだけの変化（スマホの上下の帯の出入り）では閉じない */
  window.addEventListener('resize',function(){
    if(window.innerWidth!==wide){
      wide=window.innerWidth;
      var g=mq.matches&&last&&groupOf(last);
      show(null); if(g) g.btn.focus();   /* 広い幅でタブに置いた焦点は、畳むと消えるのでボタンへ移す */
    }
    legend();
  });
  new MutationObserver(paint).observe(vt,{subtree:true,childList:true,attributes:true,attributeFilter:['aria-selected','hidden','aria-label']});
  new MutationObserver(legend).observe(keys,{attributes:true,attributeFilter:['hidden'],childList:true});
  new MutationObserver(legend).observe(sc,{attributes:true,attributeFilter:['class']});   /* 詳細などから一覧へ戻った時に測り直す（一覧が隠れている間に描き直されると、幅が0で測れず、「？」が消えて一言が開いたままになる） */
  if(document.fonts&&document.fonts.ready) document.fonts.ready.then(legend);
  paint(); legend();
}
