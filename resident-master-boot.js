/* ═══════════ 端末用途ガード ═══════════ */
function applyDeviceGuard(){
  var blocked=(getDeviceRole()==='field');
  /* 現場端末と判明した時点で一覧キャッシュを消す。setDeviceRole でも消しているが、
     他アプリの設定画面から 'field' へ切り替えられた端末はこの経路を通らないため、
     次回起動のガード時に自己回復させる（端末内に氏名・生年月日を残さない）。 */
  /* 現場端末と判った時点で「開いていた方」の番号も消す（他アプリの設定画面から
     'field' へ切り替えられた端末は setDeviceRole を通らないので、ここでも保険をかける） */
  if(blocked){ try{ localStorage.removeItem(ROSTER_KEY); saveOpenId(null); }catch(e){ rmNote_('名簿の消去（現場端末）', e); } roster=[]; rosterPurged_=true;
    /* 週間計画から取ったデイ利用の一覧（氏名を含む）も端末に残さない。localStorage には
       元から書いていないが、メモリ上の控えもここで捨てる */
    a4DayMap=null; a4DayPromise=null; a4DayFailAt=0; a4DayFailMsg='';
    if(typeof revPurge_==='function') revPurge_();   /* 収支の見通しの控え（入院の期間・足した予定・報酬マスタ）も捨てる（2026-11-07） */
    /* 帳票5種の控えも捨てる。fullMap は病名・処方・家族連絡先を持つ（要配慮情報） */
    bkRows=null; fullMap=null; fullBad=null; mdDict=null; mdMap=null;
    if(typeof rcPurge_==='function') rcPurge_();   /* 記録の完成度の集計の写し（家族・定期薬を含む）と同意の記録も捨てる（2026-12-17） */
    /* 取得中の全件データも捨てる。世代を進めないと、切り替えた後に届いた応答で fullMap（処方を含む）が
       メモリに戻る。取得中の印も下ろす（下ろさないと、事務所PCへ戻した時に「取得中」のまま
       二度と取りに行かない）（2026-10-01） */
    fullGen++; fullLoading=false; fullErr=''; fullDone=0; fullTotal=0;
    /* 世代を進める。切り替えより前に出した名簿の取得（refreshRoster）は、応答が届いても捨てる（2026-10-01） */
    devGen++;
    /* 捨てていなかった控えも捨てる: 入居日・食形態一覧（アレルギーを含む）・開いていた方の記録（病名・処方を含む）。
       ★未保存の入力（mealDirty）は捨てない（原則4）。開いていた方を捨てたら、編集・印刷も押せない状態へ戻す */
    admMap=null; mealRows=null;
    rmGenoMem_=null;   /* ほかの端末から届いた家族構成図の絵（メモリだけ）も捨てる（統合 0056） */
    try{ if(window.RMPhoto) RMPhoto.purge(); }catch(e){}   /* 顔写真・写真つき一覧の選びと写真（メモリだけ）も捨てる（2026-12-02） */
    mcPurge_();   /* 薬の変更候補（申送の本文・定期薬を持つ）も、確認画面・帯の中身ごと捨てる（2026-10-06） */
    yjPurge_();   /* 薬情の取り込み（書類の画像・読んだ文字・定期薬を持つ）も、中身ごと捨てる（2026-10-22） */
    if(typeof RmHvMed!=='undefined'&&RmHvMed) RmHvMed.purge();   /* 受診の結果の薬（候補と定期薬を持つ）も捨てる（2026-12-05） */
    if(typeof RmGenoFam!=='undefined'&&RmGenoFam) RmGenoFam.purge();   /* 家族構成図からの直しの候補（候補と家族の欄を持つ）も捨てる（2026-12-12） */
    if(typeof RmMedWatch!=='undefined'&&RmMedWatch) RmMedWatch.purge();   /* 薬の見守り（氏名と変わった薬の行を持つ）も捨てる（2026-12-15） */
    if(typeof RmEvent!=='undefined'&&RmEvent) RmEvent.purge();   /* 出来事の窓（氏名と出来事を持つ）も捨てる（2026-12-23） */
    if(typeof RmSvc!=='undefined'&&RmSvc) RmSvc.purge();   /* 自費サービス（氏名と使用・額を持つ）も捨てる（2026-12-26） */
    if(typeof RmPaper!=='undefined'&&RmPaper) RmPaper.purge();   /* 書類の台帳（氏名と居宅・書類の日付を持つ）も捨てる（2026-12-26） */
    if(typeof RmCert!=='undefined'&&RmCert) RmCert.purge();   /* 認定の申請（氏名と申請の日付を持つ）も捨てる（2026-12-30） */
    if(typeof RmIns!=='undefined'&&RmIns) RmIns.purge();   /* 証の期限（氏名と証の期限・割合を持つ）も捨てる（2026-12-20） */
    /* 取得中の印も下ろす。応答側は世代（devGen）で捨てるので、ここで下ろさないと
       事務所PCへ戻した時に「取得中」のまま二度と取りに行かない（fullLoading と同じ）（2026-10-01）。
       ★mealSeq は進めない。食形態一覧の保存の確認（取り直しで突き合わせる所）が mealSeq を見ているので、
         進めると確認が捨てられ、保存できた方も未保存の色のまま残る */
    bkLoading=false; bkErr=''; admLoading=false; admErr='';
    mealLoading=false; mealMsg='';
    curResident=null; setViewActions(false); paintHospBtn(null);
    if($('viewBox')) $('viewBox').textContent='';
    /* 表示中・表示し終えた案内も消す。入院/退院の案内には居室・氏名が載ることがあり、案内はブロック表示より上に出る（2026-10-02）。
       残ったタイマーは表示を下ろすだけなので止めなくてよい */
    if($('toast')){ $('toast').textContent=''; $('toast').classList.remove('on'); }
    /* 取得中の薬効辞書も捨てる（世代を進めて、遅れて届く応答を無視させる） */
    mdGen++; mdPromise=null; mdPromiseRetry=false; mdLoading=false; mdErr='';
    /* ★保存中・AIに尋ねている間の印も下ろす。どちらの応答も世代で捨てる（mdSave・mdAiFill）ので、
       ここで下ろさないと事務所PCへ戻した時に「保存しています…」「AIに尋ねています…」が残り続ける（2026-10-06）。
       ★AIのボタンも戻す。保存のボタンは paintShBars が未保存の有無で戻すが、AIのボタンは戻す所が尋ね終わりにしか無い。
         未保存があって読み込み直さずに事務所PCへ戻した時（loadData）に、押せないまま残らないようにする */
    mdBusy=''; if($('mdAi')) $('mdAi').disabled=false;
    /* ★薬効辞書に保存していない編集がある時は、その編集だけは捨てない（2026-10-01）。別のタブで現場用へ
       変わった時は、未保存があると読み込み直さずブロックだけにする（onDeviceRoleStorage_）。ここで捨てると、
       事務所PCへ戻しても編集が戻らない。同期設定からの切り替えは未保存があると先に止めるので、ここへは来ない */
    if(!(typeof mdDirty!=='undefined'&&mdDirty)) mdClearPending_();
    mdShowHidden=false;
    /* 与薬チェックへ送る小窓の控え（氏名・居室）も捨てる（2026-09-27） */
    msGen++; msRows=null; msRemote=null; msAuthSt=null; msBusy=false;
    if($('mMedSlots')) $('mMedSlots').classList.remove('on'); }
  $('deviceBlock').classList.toggle('on',blocked);
  devBlocked_=blocked;
  return blocked;
}
/* 開いたまま別のタブ（フェイスシート等）で端末の用途が現場用に変わった時も、すぐ従う
   （体重管理 weight-record.html と同じ作法・2026-10-01 本人決定）。storage イベントは別タブの書き込みでだけ届く
   （このタブの saveSyncCfg は自分で読み込み直す）。key が null は別タブでの localStorage.clear()。
   ★未保存の入力がある時は読み込み直さない（入力を捨てない）。ブロック表示だけにする。
   ★事務所PCへ戻された時は何もしない（ブロック画面の「管理者の方」から戻す従来の手順のまま） */
function onDeviceRoleStorage_(e){
  if(!e||(e.key!==DEVICE_KEY&&e.key!==null))return;
  if(getDeviceRole()!=='field'||devBlocked_)return;
  var dirty=devDirty_();
  applyDeviceGuard();
  if(!dirty.length)devReload_();
}
window.addEventListener('storage',function(e){ try{ onDeviceRoleStorage_(e); }catch(err){} });
/* 同じタブで別のアプリへ移り、そこで用途が現場用に変わってから「戻る」で戻ると、ページがそのまま復元されて
   storage イベントは届かない。復元された時にも同じ判定を通す（2026-10-01） */
window.addEventListener('pageshow',function(e){ try{ if(e&&e.persisted) onDeviceRoleStorage_({key:DEVICE_KEY}); }catch(err){} });
/* キャッシュ即時表示＋（URLがあれば）ネット同期。init と端末解除後で共用 */
function loadData(){
  paintAdmBar();loadRosterCache();renderRoster();
  try { if (window.SUPerf) SUPerf.ready(); } catch (e) {}
  /* 認定期限タブの人数のため、認定期間（getBulk）を裏で1回取る（2026-10-16 第2弾）。
     ★現場端末では取りに行かない（bkEnsure 側でも止める）。取れなければ人数を出さないだけ */
  if(getDeviceRole()!=='field') bkEnsure(false);
  if(curView==='adm') admEnsure();   /* 再読込でこのタブに戻った時も取りに行く（原則11） */
  if(roster.length)writeCommonRoster(); // 共有キーを最新化（他アプリが即参照可）
  /* 食形態一覧のタブを開いたまま再読み込みした時は、この表のデータも取りに行く
     （名簿とは別のAPIで作るため、renderRoster だけでは空のままになる） */
  if(curView==='meal'||curView==='mf'||curView==='miss') mealLoad(false);
  /* 帳票5種も同じ（名簿とは別のAPIで作るので renderRoster だけでは空のまま。
     バーも出さないと🔄・💾・🖨️のボタンが1つも出ない画面になる） */
  paintShBars();
  if(curView==='cm'||curView==='lvl'||curView==='cert') bkEnsure(false);
  if(curView==='fam'||curView==='hist'||curView==='md'){ bkEnsure(false); fullEnsure(false); mdEnsure(false); }
  if(curView==='pho'){ bkEnsure(false); fullEnsure(false); }   /* 写真つき一覧のまま読み込み直した時も取りに行く（原則11・2026-12-02） */
  if(rmOn_())refreshRoster();else setSync('未接続');
  srevStart(); // stateRev 追い読み開始（URL未設定中は tick が無動作・二重呼びは内部ガード）
  mcStart();   // 薬の変更候補（管理者だけ・現場端末では何もしない）（2026-10-06）
  revGate_();  // 収支の見通し（管理者だけ・現場端末では出さない）（代表者の決定 2026-12-25）
  yjGate_();   // 薬情の取り込みの入口（管理者だけ・現場端末では出さない）（2026-10-22）
  if(typeof RmHvMed!=='undefined'&&RmHvMed) RmHvMed.gate();   // 受診の結果の薬（rm-hvmed.js・事務所・管理者だけ・現場端末では出さない）（2026-12-05）
  if(typeof RmGenoFam!=='undefined'&&RmGenoFam) RmGenoFam.gate();   // 家族構成図からの直しの候補（rm-genofam.js・事務所・管理者だけ・現場端末では出さない）（2026-12-12）
  if(typeof RmMedWatch!=='undefined'&&RmMedWatch) RmMedWatch.gate();   // 薬の見守り（rm-medwatch.js・見る点を付けてボタンを出す・事務所・管理者だけ・現場端末では出さない）（2026-12-15）
  if(typeof RmEvent!=='undefined'&&RmEvent) RmEvent.gate();   // 出来事を入れる（rm-event.js・入口と件数は rm-lazy.js・事務所・管理者だけ・現場端末では出さない）（2026-12-23）
  if(typeof RmIns!=='undefined'&&RmIns) RmIns.gate();   // 証の期限（rm-ins.js・入口と件数は rm-lazy.js・事務所・管理者だけ・現場端末では出さない）（2026-12-20）
  if(typeof RmPaper!=='undefined'&&RmPaper) RmPaper.gate();   // 書類の台帳（rm-paper.js・入口と件数は rm-lazy.js・事務所・管理者だけ・現場端末では出さない）（2026-12-26）
  if(typeof RmCert!=='undefined'&&RmCert) RmCert.gate();   // 認定の申請（rm-cert.js・入口と件数は rm-lazy.js・事務所・管理者だけ・現場端末では出さない）（2026-12-30）
  if(typeof RmSvc!=='undefined'&&RmSvc) RmSvc.gate();   // 自費サービス（rm-svc.js・入口と人数は rm-lazy.js・事務所・管理者だけ・現場端末では出さない）（2026-12-26）
}

/* ═══════════ 同期設定 ═══════════ */
/* ★合言葉は欄に入れない（2026-11-12 商用化の見直し・フェイスシート・接続設定と同じ形）。保存した合言葉を欄に入れて開くと、
   ☁️設定を押した人なら誰でも読めた。空欄のまま保存・テストした時は、保存してある合言葉をそのまま使う（saveSyncCfg・testSync） */
function openSync(){var _lc=rmLocalCfg_();$('cfgUrl').value=_lc.url;$('cfgToken').value='';if($('cfgVmaUrl'))$('cfgVmaUrl').value=CFG.vmaUrl||'';if($('cfgDeviceRole'))$('cfgDeviceRole').value=getDeviceRole();$('mSync').classList.add('on');navEnter()}
function closeSync(){$('mSync').classList.remove('on');if($('sc-list').classList.contains('on'))navLeave()}
/* 現場用へ切り替えると消えてしまう「メモリにしか無い入力」が残っている場所の名前を返す（無ければ空配列） */
function devDirty_(){
  var a=[];
  try{ if(mealDirtyCells()) a.push('食形態一覧'); }catch(e){ rmNote_('未保存の確認', e); }
  try{ if(typeof mdDirty!=='undefined'&&mdDirty) a.push('薬効辞書'); }catch(e){ rmNote_('未保存の確認', e); }
  try{ if(bulkCellCount()) a.push('一括編集'); }catch(e){ rmNote_('未保存の確認', e); }
  try{ if($('sc-edit')&&$('sc-edit').classList.contains('on')) a.push('編集画面（開いたまま）'); }catch(e){}
  return a;
}
/* 現場用へ切り替わった時はページごと読み込み直す（根治・2026-10-01 本人決定）。
   進行中の通信・メモリの控え・ブロック表示の下に透けて残る画面を1つずつ捨てる代わりに、
   毎回通っている「起動時のガード」に任せる。読み込みを足すたびに同じ穴が開いていた
   （薬効辞書・与薬の小窓・全件データ・今回で4回目）。 */
function devReload_(){ try{ location.reload(); }catch(e){} }
/* ═══ 入居者マスタのGASかを確かめる（2026-10-10）═══
   別アプリのGAS（薬学管理・申送ビューア等）の URL と合言葉を組で入れても、今までは保存でき、
   ［接続テスト］も「接続OK」と出た（その GAS の ping が通るため）。保存後は訓練計画書などが
   「名簿を取得できませんでした（不明なaction）」になった（2026-10-10 実発生）。
   合言葉なしの {action:'stateRev'} に {ok:true, rev:数値} を返すのは入居者マスタだけ（本番で実測）。
   ★判定（masterTargetVerdict）は接続設定・フェイスシートと一字一句同じにする（gas/tests で突き合わせる）。 */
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
/* 職員に見える取り違えの断りの文（2026-11-13 第6段 RM-01 反証・文は仮置き）。MASTER_WRONG_MSG はフェイスシート・接続設定と3画面で一字一句同じ文のまま残し
   （非公開の試験が確かめる・判定と verifyMasterUrl の並びも3画面と同じに保つ）、画面にはこちらを出す（フェイスシートと同じ文） */
var MASTER_WRONG_SAY='この接続先は入居者マスタのものではありません（薬学管理・申送など別のアプリの接続先の可能性があります）';
function saveSyncCfg(){
  /* ★URL を変える保存は、書き込む前に入居者マスタのGASかを確かめる（2026-10-10）。
     別アプリのGASと分かった時だけ止め、今の接続先を残す。通信できず確かめられない時は止めない。
     確かめ終わったら、以下の従来の保存をそのまま通す（_checked の間だけ確かめを飛ばす）。 */
  var _nu=($('cfgUrl').value||'').trim(), _cu='';
  /* 比べる相手は保存済みの値（CFG はテストの間だけ試しの値に置き換わっていることがある） */
  try{ var _sc=JSON.parse(localStorage.getItem(CFG_KEY)||'{}'); _cu=String((_sc&&_sc.url)||'').trim(); }catch(e){ _cu=''; }
  if(!saveSyncCfg._checked && _nu && _nu!==_cu){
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
      saveSyncCfg._checked=true;
      var _r; try{ _r=saveSyncCfg(); }finally{ saveSyncCfg._checked=false; }
      /* 確かめられなかった知らせは、保存の知らせの後に出す（先に出すと上書きされて見えない）。画面の中の窓で止めた時は、窓を閉じた後に出す（2026-11-13） */
      if(v==='offline') Promise.resolve(_r).then(function(){ toast('保存しました。ただし通信できず、入居者マスタの接続先かは確かめられませんでした'); });
    });
    return;
  }
  /* ★現場用への切り替えは読み込み直すので、メモリにしか無い入力が消える。残っていたら止めて、
     設定も保存しない（半端な状態を作らない） */
  var _toField=!!($('cfgDeviceRole')&&$('cfgDeviceRole').value==='field'&&getDeviceRole()!=='field');
  if(_toField){
    var _dirty=devDirty_();
    if(_dirty.length){
      return SUDialog.alert('保存していない変更があります（'+_dirty.join('・')+'）。\n先に保存するか取り消してから、現場用に切り替えてください。\n\n設定は保存していません。');
    }
  }
  var _oldLc=rmLocalCfg_(), _tkIn=$('cfgToken').value.trim();
  CFG.url=$('cfgUrl').value.trim();CFG.token=_tkIn||(CFG.url?_oldLc.token.trim():'');   /* 空欄なら今の合言葉のまま（URL も空にした時は合言葉も消す） */
  var _tkKept=!_tkIn&&!!CFG.url&&!!_oldLc.token&&CFG.url!==_oldLc.url.trim();   /* 接続先を変えて、合言葉は前のままにした */
  if($('cfgVmaUrl'))CFG.vmaUrl=$('cfgVmaUrl').value.trim();
  /* ★このキーはフェイスシートと共用。起動時に読んだ CFG をそのまま書くと、
     起動後に相手側が入れた項目を古い値で潰しうる。保存の直前に読み直し、
     自分が扱う項目だけを差し替えて書き戻す（.claude/rules/data-contracts.md §1-2）。 */
  try{
    var _c={};
    try{var _s=localStorage.getItem(CFG_KEY);if(_s)_c=JSON.parse(_s)}catch(e){_c={}}
    if(!_c||typeof _c!=='object'||Object.prototype.toString.call(_c)!=='[object Object]')_c={};
    _c.url=CFG.url;_c.token=CFG.token;
    /* vmaUrl は入力欄がある時だけ書く。CFG.vmaUrl は起動時のスナップショットなので、
       欄が無い状態で書くと、別タブが後から設定した値を古い値で潰してしまう。 */
    if($('cfgVmaUrl'))_c.vmaUrl=CFG.vmaUrl||'';
    localStorage.setItem(CFG_KEY,JSON.stringify(_c));
  }catch(e){ rmNote_('接続先の控え', e); }
  try{ var _dc=window.SUDevCfg&&window.SUDevCfg.get('master'); if(_dc){CFG.url=_dc.url;CFG.token=_dc.token} }catch(e){ /* 部品が無い・壊れている時は端末の値で動く */ }   /* 配った値がある間は、それを使い続ける */
  if($('cfgDeviceRole'))setDeviceRole($('cfgDeviceRole').value);
  /* ★closeSync は通さない。一覧画面だと history.back() が走り、読み込み直しと競り合う。
     残った履歴の段は、起動時の現場端末の処理（init）が消費する */
  if(_toField){ applyDeviceGuard(); devReload_(); return; }
  closeSync();
  if(_tkKept) toast('合言葉は前の接続先のものを使っています。違う時は合言葉も入れて保存し直してください');
  // 現場タブレットに設定された場合は即ブロック。事務所PCなら解除して読み込み。
  if(applyDeviceGuard())return;
  /* ★ログインの役割の確かめ（su-app-gate.js）をまだ通っていない時（現場端末の止めの画面から事務所PCへ戻した時）は、
     ここで読まずに確かめに任せる（2026-10-29 反証レビューの指摘・確かめを通らずに名簿を読む経路を閉じる） */
  if(!rmGateOk_){ rmGate_(); return; }
  rmLiveGate_(loadData);
}
function testSync(){
  if(!$('cfgUrl').value.trim()){toast('URLを入力してください');return}
  var saved={url:CFG.url,token:CFG.token};CFG.url=$('cfgUrl').value.trim();CFG.token=$('cfgToken').value.trim()||rmLocalCfg_().token.trim();   /* 空欄なら、この端末に保存してある合言葉で試す（管理者が配った合言葉は、入れた住所へ送らない） */
  var _tu=CFG.url;
  apiGet({action:'ping'},8000).then(function(){
    /* ★ping が通っても入居者マスタとは限らない（別アプリのGASも自分の合言葉なら通る）。名乗りまで確かめる（2026-10-10）。
       確かめは合言葉も CFG も使わないので、試しの接続先はここで戻す（メモリに残る時間を延ばさない） */
    CFG.url=saved.url;CFG.token=saved.token;
    return verifyMasterUrl(_tu).then(function(v){
      if(v==='wrong') return SUDialog.alert('⚠️ '+MASTER_WRONG_SAY+'。');
      else toast(v==='ok'?'✅ 接続OK（入居者マスタの接続先と確認）':'✅ 接続OK');
    });
  }).catch(function(e){toast('⚠️ つながりませんでした（'+rmErrWords_(e,'接続テスト')+'）。URLと合言葉を確かめてください')}).then(function(){CFG.url=saved.url;CFG.token=saved.token});
}

/* ═══════════ 一括編集 ═══════════ 2026-08-08 追加
 * 一覧の上にモーダルで表を重ね、複数の方をまとめて直す。
 *
 * ── 守っていること ──
 *   1. **既存の関数を1つも変更しない**（追加だけ）。`renderRoster` を呼ばないので、
 *      一覧の検索・タブ・印刷・誕生日一覧のフィット処理に一切影響しない
 *   2. 保存は GAS の `savePartial`。**直した項目だけ**を書き、他の約100項目には触れない
 *      （`saveResident` は dataJson を丸ごと置換するので使わない）
 *   3. **氏名は 2026-09-02 に解禁した**（照合用＝旧氏名 / 書き込み＝新氏名 を分ける・§15）。
 *      在籍・支援経過・家族・入院フラグ・退避データは**列に出さない**。
 *      サーバー側 `BULK_FIELDS` でも拒否する（二重の歯止め）
 *   4. 絞り込みは**行の表示/非表示だけ**。再描画しないので、入力中の値とフォーカスが消えない
 *      （一覧の `renderRoster` は 1打鍵ごとに innerHTML を作り直すため、その経路は使わない）。
 *      ※`refreshBulkNames_`（保存が氏名不一致で失敗した時だけ）は例外的に再描画する。
 *        値は `bulkDirty` から復元されるが、フォーカスとスクロール位置は飛ぶ
 *   5. セルごとにイベントを付けず、`tbody` に1つだけ付ける（138行×12列でも重くならない）
 *   6. 変更は `bulkDirty` に持ち、DOM を正本にしない。列グループを切り替えても消えない
 *   7. 保存前に「対象人数・項目・他アプリへ波及する項目」を出して確認を取る
 */
var BULK_LEVELS=['','要支援1','要支援2','要介護1','要介護2','要介護3','要介護4','要介護5','自立'];
/* 列の定義。★GAS の BULK_FIELDS に無いキーを足してもサーバーが拒否する（先に GAS を直すこと） */
/* 家族の一括編集の枠。実データの最大が3名なので3枠。増やす時はここだけ直す
   （列の生成も保存も、この数から導いている＝二重管理しない）。 */
var BULK_FAM_SLOTS=3;
var BULK_FAM_ITEMS=[['name','氏名','text'],['relation','続柄','text'],
                    ['phone','電話','text'],['address','住所','text'],
                    ['emergency','緊急','check'],['kp','KP','check']];
var BULK_FAM_COLS=(function(){
  var out=[], i, j;
  for(i=0;i<BULK_FAM_SLOTS;i++)
    for(j=0;j<BULK_FAM_ITEMS.length;j++)
      out.push(['fam'+i+'_'+BULK_FAM_ITEMS[j][0], (i+1)+'.'+BULK_FAM_ITEMS[j][1],
                BULK_FAM_ITEMS[j][2]]);
  /* ★枠に入りきらない家族が居ることを見せる（実測 2026-09-07: 退去者6名が4名登録。
     一括編集は退去者も含む143名を出すので、この画面に必ず現れる）。
     保存では触らず残しているが、【居ることが画面に出ない】と「3名だけ」と誤解する。
     読み取り専用の列（'note'）にして、直すのは詳細画面へ誘導する。 */
  out.push(['famMore','枠外','note']);
  return out;
})();
/* 'fam0_name' → {i:0, key:'name'}。合わない文字列には null を返す（他の項目と取り違えない） */
function bulkFamKey(k){
  var m=/^fam(\d+)_([A-Za-z]+)$/.exec(String(k==null?'':k));
  if(!m) return null;
  var i=parseInt(m[1],10);
  if(!(i>=0&&i<BULK_FAM_SLOTS)) return null;
  for(var j=0;j<BULK_FAM_ITEMS.length;j++) if(BULK_FAM_ITEMS[j][0]===m[2]) return {i:i, key:m[2]};
  return null;
}
/* 対象アプリの一括編集（2026-11-11）。サーバーが受けるのは targetApps の配列1つだけ（家族と同じ作法）。
   画面は APP_TARGETS の3つをチェックの列に開き、送る時に配列1つへ組み直す。
   ★未設定（targetApps が無い）の方は「全部に表示」なので3つともチェック済みで見せるだけ。触っていない方は送らない（既定を書き込まない）。 */
var BULK_APP_COLS=APP_TARGETS.map(function(p){ return ['tgt_'+p[0], p[1], 'check']; });
/* 'tgt_weight' → 'weight'。合わない文字列には null */
function bulkAppKey(k){
  var m=/^tgt_([a-z]+)$/.exec(String(k==null?'':k));
  if(!m) return null;
  for(var j=0;j<APP_TARGETS.length;j++) if(APP_TARGETS[j][0]===m[1]) return m[1];
  return null;
}
/* サーバーから取った時の対象アプリ（配列）。無い・形が違う時は未設定＝全部 */
function bulkAppsOrig_(r){
  var t=(r&&Object.prototype.toString.call(r.targetApps)==='[object Array]')?r.targetApps:null;
  return t?t.slice():defaultTargetApps();
}
/* 変更のあったチェックから、その方の対象アプリを APP_TARGETS の順で組み直す */
function bulkAppsBuild(r, dirty){
  var orig=bulkAppsOrig_(r), out=[];
  for(var j=0;j<APP_TARGETS.length;j++){
    var a=APP_TARGETS[j][0], dk='tgt_'+a;
    var on=Object.prototype.hasOwnProperty.call(dirty,dk)?bulkTruthy(dirty[dk]):(orig.indexOf(a)>=0);
    if(on) out.push(a);
  }
  return out;
}
var BULK_GROUPS=[
  ['basic','基本',[
    ['kana','ふりがな','text'],['gender','性別','select',['','女','男']],
    ['careLevel','介護度','select',BULK_LEVELS],
    ['birthDate','生年月日','date'],['admissionDate','入居日','date'],
    ['dischargeDate','退去日','date'],['dischargeTo','退去先','text'],
    /* 体重は一括編集から外した（2026-08-11 管理者の指示）。正本は体重管理アプリで、
       ここから138名分をまとめて入れると古い値を作り続けることになる。
       1名ずつの編集画面には残してある（消すと保存済みの体重が次の保存で消えるため）。 */
    ['height','身長cm','number'],
    ['adl','生活自立度','text'],['dementia','認知症自立度','text']]],
  ['system','保険・制度',[
    ['careCertStart','認定開始','date'],['careCertEnd','認定満了','date'],['certDate','認定日','date'],
    ['copayRate','負担割合','select',['','1','2','3']],['welfare','生保','check'],
    ['insuredNo','被保険者番号','text'],['insurer','保険者','text'],
    ['medicalInsurance','医療保険','select',['','後期高齢者','国保','社保','その他']],
    ['disabilityCert','障害者手帳','text'],['guardianship','成年後見','text'],
    ['phone','電話（本人/居室）','text'],['disclosureDate','重要事項の説明の日','date']]],
  ['office','事業所',[
    ['careOffice','居宅介護支援事業所','text'],['careManager','介護支援専門員','text'],
    ['careOfficeTel','居宅TEL','text'],['careOfficeFax','居宅FAX','text'],
    ['welfareEquip','福祉用具','text'],['welfareEquipStaff','福祉用具 担当','text'],['welfareEquipTel','福祉用具TEL','text'],
    ['serviceManager','サービス提供責任者','text'],
    ['prevCareOffice','前の居宅','text'],['prevCareManager','前の担当ケアマネ','text']]],
  ['medical','医療機関',[
    /* ★この4つは 'lines'（1行の textarea）。医院が2件ある方は値に改行が入っており、
       <input type="text"> では往復で改行が落ちて【2行に分けた医院名が1行へ戻る】
       （2026-08-20 レビュー指摘。textarea なら値をそのまま持ち帰れる）。 */
    ['hospital','かかりつけ病院','lines'],['doctor','主治医','lines'],
    ['hospitalTel','病院TEL','lines'],['hospitalFax','病院FAX','lines'],
    ['emergencyHospital','救急搬送先','text'],['emergencyHospitalTel','急変時TEL','text'],
    ['visitDay','診療曜日','text'],
    ['pharmacy','かかりつけ薬局','text'],['pharmacyTel','薬局TEL','text'],['pharmacyFax','薬局FAX','text'],
    ['bloodType','血液型','select',['','A','B','O','AB','不明']]]],
  /* ★薬剤情報（2026-09-07 管理者指示）。複数行の項目は 'lines'（1行の textarea）にする。
     <input type="text"> だと往復で改行が落ち、【何剤も並んだ処方が1行に潰れる】
     （医院名で同じことが起きたので 2026-08-20 に 'lines' を用意した）。
     ★medsRegular は訪問診療アプリの setMeds と同じ項目。契約 §2 を読んでから触ること。 */
  ['meds','薬剤',[
    ['medsRegular','薬剤情報（定期）','lines'],
    ['medsPrn','頓服・外用等','lines'],
    ['medsNotes','薬備考','lines'],
    ['highRiskMeds','注意を要する薬剤','lines'],
    ['formAdjust','剤形配慮','select',['','なし','粉砕','簡易懸濁','OD錠','脱カプセル']],
    ['medRefusal','服薬拒否','select',['','なし','時々あり','あり']]]],
  /* ★家族情報（2026-09-07 管理者指示）。家族は【配列】なので、1人あたり
     BULK_FAM_SLOTS 人ぶんの枠に開いて1セルずつ編集する。
     実測（2026-09-07・在籍32名）: 0名1人・1名6人・2名14人・3名11人＝【最大3名】。
     ★4人目以降が居る方は、この画面の枠に出ない。保存の時も【触らずそのまま残す】
       （枠に無いものを消してしまうと、画面に一度も出なかった家族が黙って消える）。 */
  ['family','家族',BULK_FAM_COLS],
  /* ★対象アプリ（2026-11-11）。3つ全部は外せない（保存の前に止める・サーバーでも断る） */
  ['apps','対象アプリ',BULK_APP_COLS]
];
/* 直すと現場アプリ側の値まで置き換わる項目（data-contracts §5「マスタ非空常勝」）。保存前に必ず知らせる */
var BULK_DOWNSTREAM={room:'居室',careLevel:'介護度',height:'身長',kana:'ふりがな',gender:'性別',
  dischargeDate:'退去日',doctor:'主治医',visitDay:'診療曜日',hospital:'かかりつけ病院'};
var bulkRows=null, bulkDirty={}, bulkGroup='basic', bulkLoading=false;
/* ★氏名の取り直し（refreshBulkNames_）が飛んでいる間に保存が成功したり表を閉じたりすると、
   遅れて届いた古い応答が bulkRows[].name を旧値へ書き戻す。書き戻すと以後サーバーの照合が
   永久に通らなくなる（M-5 で潰した袋小路が別経路で復活する）。世代が変わった応答は捨てる。 */
var bulkGen=0;

/* ★真偽の解釈は必ずここ1箇所。表示側と差分判定側で解釈が違うと、
   旧形式（'有'・'1'）の行でチェックを外しても「変更なし」と判定され、
   生活保護の終了が無言で反映されない（請求・公費に直結する） */
function bulkTruthy(v){
  return (v===true||v==='true'||v==='1'||v===1||v==='有'||v==='○'||v==='●'||v==='あり');
}
function bulkGroupDef(id){ for(var i=0;i<BULK_GROUPS.length;i++) if(BULK_GROUPS[i][0]===id) return BULK_GROUPS[i][2]; return BULK_GROUPS[0][2]; }
function bulkDirtyCount(){ var n=0,k; for(k in bulkDirty) if(Object.keys(bulkDirty[k]).length) n++; return n; }
function bulkCellCount(){ var n=0,k; for(k in bulkDirty) n+=Object.keys(bulkDirty[k]).length; return n; }
/* 表示中の値。未保存の変更があればそれを、無ければ取得時の値を返す */
/* サーバーから取った時の値（未保存の変更は見ない）。
   ★表示（bulkVal）と差分判定（onBulkInput）は【必ずこの1本】を通す。
     別々に書くと、家族の枠のように r[k] に存在しないキーで
     「表示は配列から・判定は r[k]（常に空）」となり、
     値を空にする／チェックを外す操作が【変更なし】と見なされて黙って捨てられる
     （2026-09-07 レビュー H-1。KPと緊急連絡先が付けられるのに外せなかった）。 */
function bulkOrig_(r,k){
  var fk=bulkFamKey(k);
  if(fk){
    var arr=(r&&Object.prototype.toString.call(r.family)==='[object Array]')?r.family:[];
    var f=arr[fk.i];
    if(!f) return (fk.key==='emergency'||fk.key==='kp')?false:'';
    return (f[fk.key]==null)?((fk.key==='emergency'||fk.key==='kp')?false:''):f[fk.key];
  }
  /* 対象アプリのチェックも r[k] には無い。配列から引く（未設定は全部チェック済み） */
  var ak=bulkAppKey(k);
  if(ak) return bulkAppsOrig_(r).indexOf(ak)>=0;
  return (r&&r[k]==null)?'':(r?r[k]:'');
}
function bulkVal(r,k){
  var d=bulkDirty[r.id];
  if(d&&Object.prototype.hasOwnProperty.call(d,k)) return d[k];
  return bulkOrig_(r,k);
}
/* 変更のあった枠から、その方の家族の配列を組み立て直す。
   ★4人目以降（枠に出ていない家族）は元のまま残す。枠の数だけで作り直すと、
     画面に一度も出なかった家族が黙って消える（原則4）。
   ★氏名・電話・住所がすべて空の枠は落とす（空の行を増やさない）。サーバー側の
     _famNorm と同じ規則にすること（片方だけ緩いと、画面と保存結果が食い違う）。 */
function bulkFamBuild(r, dirty){
  var orig=(r&&Object.prototype.toString.call(r.family)==='[object Array]')?r.family:[];
  var out=[], i, j;
  for(i=0;i<BULK_FAM_SLOTS;i++){
    var src=orig[i]||{}, o={};
    for(j=0;j<BULK_FAM_ITEMS.length;j++){
      var key=BULK_FAM_ITEMS[j][0], dk='fam'+i+'_'+key;
      var v=Object.prototype.hasOwnProperty.call(dirty,dk)?dirty[dk]:src[key];
      o[key]=(key==='emergency'||key==='kp')?bulkTruthy(v):String(v==null?'':v).trim();
    }
    /* 枠に出ない項目（role など）は元の値を引き継ぐ */
    o.role=String((src&&src.role)==null?'':src.role).trim();
    /* 連絡の順番・時間帯・方法（2026-12-13）も枠に出ないので、氏名（空白を除く）が元と同じ時だけ元の値を引き継ぐ。
       枠の氏名を別の人に書き換えた時は引き継がない（前の人の順番を新しい人に付けない・空で送る） */
    var sameNm=String((src&&src.name)||'').replace(/[\s　]+/g,'')===o.name.replace(/[\s　]+/g,'');
    ['contactOrder','contactTime','contactMethod'].forEach(function(ck){ o[ck]=(sameNm&&src&&src[ck]!=null)?String(src[ck]).trim():''; });
    if(o.name===''&&o.phone===''&&o.address==='') continue;
    out.push(o);
  }
  for(i=BULK_FAM_SLOTS;i<orig.length;i++) if(orig[i]) out.push(orig[i]);   /* 4人目以降はそのまま */
  return out;
}

function openBulk(){
  if(!rmOn_()){ toast('⚠️ 入居者マスタの接続先が入っていません。接続設定の「入居者マスタ・フェイスシート」にURLと合言葉を入れてください（画面下の「☁️ 同期設定」からも入れられます）'); return; }
  $('mBulk').classList.add('on');
  navEnter();   // 戻る（スワイプ）1回で、ページを出ずにこのモーダルを閉じられるようにする
  if(bulkRows){ renderBulk(); return; }
  if(bulkLoading) return;
  bulkLoading=true;
  $('bulkScroll').innerHTML='<div class="loading">読み込み中…</div>';
  /* 138名×40項目を1往復で取る。1人ずつ取ると2分以上かかるため専用アクションを使う */
  var dg=devGen;   // 出した時の世代。現場用へ切り替わった後に届いた応答は、表に入れず描かない（2026-10-01）
  /* 切り替えをはさんで届いた応答の後始末（成功側・失敗側で共通）。true＝古い世代の応答なので以降は何もしない */
  var staleGen=function(){
    if(dg===devGen) return false;
    bulkLoading=false;
    /* 一括編集を開いたまま切り替えをはさんだ時: 事務所PCへ戻っていれば取り直す。現場用のままなら中断を知らせる
      （「読み込み中…」のまま無言で止めない） */
    if(!bulkRows&&$('mBulk')&&$('mBulk').classList.contains('on')){
      if(getDeviceRole()!=='field') openBulk();
      else $('bulkScroll').textContent='読み込みを中断しました。閉じて開き直してください';
    }
    return true;
  };
  apiGet({action:'getBulk'},30000).then(function(d){
    if(staleGen()) return;
    bulkLoading=false;
    var rows=(d&&d.rows)||[];
    if(!rows.length){ $('bulkScroll').innerHTML='<div class="empty">対象の方がいません</div>'; return; }
    /* 一覧と同じ並び（居室→ふりがな） */
    rows.sort(function(a,b){
      var ra=String(a.room||''),rb=String(b.room||'');
      if(ra!==rb) return ra<rb?-1:1;
      return String(a.kana||a.name||'').localeCompare(String(b.kana||b.name||''),'ja');
    });
    bulkRows=rows; renderBulk();
  }).catch(function(e){
    if(staleGen()) return;   // 同上（切り替え後の失敗は画面に出さない）
    bulkLoading=false;
    $('bulkScroll').innerHTML='<div class="empty">取得に失敗しました: '+esc(rmErrWords_(e,'一括編集の読み込み'))+'</div>';   /* 英語の例外文を職員に出さない（2026-11-12 商用化の見直し） */
  });
}
async function closeBulk(fromPop){   /* fromPop: mcClose_ と同じ（「戻る」から呼ばれた時はブラウザの窓のまま聞く）。ボタンの出来事（Event）が渡っても true だけを見る */
  var g0=bulkGen;
  if(bulkCellCount() && !(fromPop===true?confirm('保存していない変更が '+bulkCellCount()+'件あります。破棄して閉じますか？'):(await SUDialog.confirm('保存していない変更が '+bulkCellCount()+'件あります。破棄して閉じますか？')))) return;
  if(g0!==bulkGen) return;   /* 窓の間に保存が始まった・閉じた時は何もしない（画面の中の窓・2026-11-13・仮置き） */
  bulkGen++;                     // 実行中の氏名取り直しの応答を無効にする
  bulkDirty={}; bulkRows=null;   // ★次に開いた時は必ず取り直す（古い表を現在値として出さない）
  paintBulkDirty(); $('mBulk').classList.remove('on');
  if($('sc-list').classList.contains('on'))navLeave();
}

function renderBulk(){
  /* タブ（列グループ） */
  $('bulkTabs').innerHTML=BULK_GROUPS.map(function(g){
    return '<button class="chip'+(g[0]===bulkGroup?' on':'')+'" type="button" data-bg="'+esc(g[0])+'">'+esc(g[1])+'</button>';
  }).join('');
  var cols=bulkGroupDef(bulkGroup);
  var h='<table class="bulk-tbl"><thead><tr>'+
    '<th class="bk-name">氏名</th><th class="bk-room">居室</th>'+
    cols.map(function(c){ return '<th>'+esc(c[1])+'</th>'; }).join('')+
    '</tr></thead><tbody id="bulkBody">';
  for(var i=0;i<bulkRows.length;i++){
    var r=bulkRows[i], cls=[];
    if(r.active===false) cls.push('bulk-out');
    if(r.broken) cls.push('bulk-broken');
    /* ★列グループを切り替えると作り直すので、未保存の印もここで復元する。
       復元しないと「値は残っているのに色が消える」＝直したことを見失う */
    var dj=bulkDirty[r.id]||{};
    var mark=function(k){ return Object.prototype.hasOwnProperty.call(dj,k)?' dirty':''; };
    h+='<tr data-id="'+esc(r.id)+'" class="'+cls.join(' ')+'">'+
       /* ★氏名も直せる（2026-09-02 指示）。title は【開いた時の氏名】＝サーバーが
          「別の方に変わっていないか」の照合に使う値。直している最中でも元が誰か分かる */
       '<td class="bk-name'+mark('name')+'" title="'+esc(r.name)+(r.broken?' ／ 保存データの形式が不正です':'')+'">'+
         bulkCell(r,['name','氏名','text'])+'</td>'+
       '<td class="bk-room'+mark('room')+'">'+bulkCell(r,['room','居室','text'])+'</td>';
    for(var c=0;c<cols.length;c++) h+='<td class="'+mark(cols[c][0]).replace(/^ /,'')+'">'+bulkCell(r,cols[c])+'</td>';
    h+='</tr>';
  }
  h+='</tbody></table>';
  $('bulkScroll').innerHTML=h;
  paintBulkDirty(); applyBulkFilter();
}
/* 1セル分のHTML。★属性値に入れるものは必ず esc() を通す（5文字版） */
function bulkCell(r,c){
  var k=c[0], type=c[2];
  /* 枠に入りきらない家族の人数。読み取り専用なので bulkVal を通さない（未保存の変更を持たない） */
  if(type==='note'&&k==='famMore'){
    var fa=(r&&Object.prototype.toString.call(r.family)==='[object Array]')?r.family:[];
    var ex=fa.length-BULK_FAM_SLOTS;
    if(ex<=0) return '<span class="bk-note bk-note-0">—</span>';
    return '<span class="bk-note" title="この画面の枠は'+BULK_FAM_SLOTS+'名ぶんです。'+ex+
           '名は枠に出ていませんが、保存しても消えません。直すにはその方を開いて「家族」タブへ">+'+
           ex+'名</span>';
  }
  var v=bulkVal(r,k);
  /* ★家族の形が壊れていて読めなかった行（getBulk が familyBad を立てる）は、家族の枠を
     【入力欄にしない】。空欄の入力欄を出すと、1つ触った時点で bulkFamBuild が
     「家族なし」から組み直し、読めなかった元の家族を空で上書きする（原則4）。
     直すのは詳細画面（その方を開いて「家族」タブ）。2026-09-07 レビュー M-4。 */
  if(r&&r.familyBad&&bulkFamKey(k))
    return '<span class="bk-lock" title="家族の情報を読み取れませんでした。ここでは直せません（触ると元の情報が消えます）。その方を開いて「家族」タブで入れ直してください">読取不可</span>';
  var base='data-id="'+esc(r.id)+'" data-k="'+esc(k)+'"';
  if(type==='select'){
    var opts=c[3]||[''], sv=String(v==null?'':v);
    var has=false, s='';
    for(var i=0;i<opts.length;i++){
      var o=String(opts[i]);
      if(o===sv) has=true;
      s+='<option value="'+esc(o)+'"'+(o===sv?' selected':'')+'>'+esc(o||'—')+'</option>';
    }
    /* 想定外の値は選択肢に足して残す（勝手に空へ倒さない） */
    if(!has&&sv) s='<option value="'+esc(sv)+'" selected>'+esc(sv)+'</option>'+s;
    return '<select '+base+'>'+s+'</select>';
  }
  if(type==='check'){
    /* ★真偽の表現ゆれに広く対応する。移行データに '1'・'有' が入っていると
       生保の方が OFF に見える（要配慮情報かつ請求に直結するので誤認の代償が大きい） */
    return '<input type="checkbox" '+base+' data-type="check"'+(bulkTruthy(v)?' checked':'')+' style="min-width:0;width:auto">';
  }
  /* ★type=date は ISO 形式でない値を表示できない。number も同様。
     既存の fld() と同じく text へ落として値を必ず見せる（空欄に見えると
     「入っていない」と誤解し、上書きの判断を誤る） */
  var tp=type;
  var ph='';
  if(type==='date'&&v&&!/^\d{4}-\d{2}-\d{2}$/.test(String(v))){ tp='text'; ph=' placeholder="YYYY-MM-DD"'; }
  if(type==='number'&&v&&!/^-?\d+(\.\d+)?$/.test(String(v))) tp='text';
  /* ★改行入りの値は1行では潰れて見える。全文をマウスでも読めるようにする */
  var ttl=/[\r\n]/.test(String(v==null?'':v)) ? (' title="'+esc(String(v))+'"') : '';
  /* 'lines' … 値に改行が入りうる列。textarea にして往復で改行を保つ。
     ★input のままだと、そのセルを1文字直しただけで改行が消えた1行が保存される。
     ★行の高さは1行ぶん（rows=1）。表の見た目は input とほぼ変わらない。 */
  if(type==='lines')
    return '<textarea '+base+' rows="1" class="bk-lines"'+ttl+'>'+esc(v)+'</textarea>';
  return '<input type="'+esc(tp)+'" '+base+ph+ttl+' value="'+esc(v)+'">';
}

/* 変更の記録。取得時の値に戻したら「変更なし」に戻す */
function onBulkInput(e){
  var el=e.target; if(!el||!el.getAttribute) return;
  var id=el.getAttribute('data-id'), k=el.getAttribute('data-k');
  if(!id||!k) return;
  var r=null; for(var i=0;i<bulkRows.length;i++) if(String(bulkRows[i].id)===String(id)){ r=bulkRows[i]; break; }
  if(!r) return;
  var nv=(el.getAttribute('data-type')==='check')?el.checked:el.value;
  var ov=bulkOrig_(r,k);   /* ★表示と同じ経路で引く（家族の枠は r[k] に存在しない） */
  /* ★<input type="text"> は値に改行を保持できない（HTMLの value sanitization が \r\n を消す）。
     2026-08-19 に「かかりつけ病院」等を2行入力にしたので、医院が2件ある方の値には改行が入る。
     この表でそのセルに触れると、ブラウザが落とした改行のせいで【変更あり】と誤認し、
     保存すると2行に分けた医院名が1行へ戻ってしまう。
     改行を取り除いただけの値は「変更なし」として扱う（実際に文字を直した時だけ変更とする）。 */
  /* ★この救済は textarea には当てない。textarea は改行を保持できるので、
     「2行を1行にまとめた」という【本当の編集】まで変更なしとして捨ててしまう
     （2026-09-07 に処方4項目を lines にしたので、複数行が常態＝踏む確率が高い）。 */
  var isTa=(el.tagName==='TEXTAREA');
  var same=(el.getAttribute('data-type')==='check')?(nv===bulkTruthy(ov))
          :(String(nv)===String(ov) || (!isTa && String(nv)===String(ov).replace(/[\r\n]/g,'')));
  bulkDirty[id]=bulkDirty[id]||{};
  if(same) delete bulkDirty[id][k]; else bulkDirty[id][k]=nv;
  if(!Object.keys(bulkDirty[id]).length) delete bulkDirty[id];
  var td=el.parentElement; if(td&&td.classList) td.classList.toggle('dirty',!same);
  paintBulkDirty();
}
function paintBulkDirty(){
  var people=bulkDirtyCount(), cells=bulkCellCount();
  var msg=$('bulkDirtyMsg'); if(msg) msg.textContent=cells?('未保存の変更: '+people+'名 / '+cells+'項目'):'変更はありません';
  var b=$('bulkSave'); if(b) b.disabled=!cells;
}
/* 絞り込みは行の表示/非表示だけ。★再描画しないこと（入力中の値とフォーカスが消える） */
function applyBulkFilter(){
  if(!bulkRows) return;
  var q=($('bulkQ').value||'').trim().toLowerCase();
  var showOut=$('bulkOut').checked;
  var body=$('bulkBody'); if(!body) return;
  var n=0;
  for(var i=0;i<body.rows.length;i++){
    var tr=body.rows[i], r=bulkRows[i];
    var hide=(!showOut&&r.active===false);
    if(!hide&&q){
      /* ★氏名は「開いた時の値」と「直している途中の値」の両方で当てる。
         片方だけだと、直した氏名で探しても出てこない（L-10） */
      var hay=(String(r.name||'')+' '+String(bulkVal(r,'name')||'')+' '+
               String(r.kana||'')+' '+String(r.room||'')).toLowerCase();
      hide=hay.indexOf(q)<0;
    }
    tr.classList.toggle('bulk-hide',hide);
    if(!hide) n++;
  }
  $('bulkCount').textContent=n+'名を表示';
}

/* 利用者Noを氏名へ。表に No 列が無いため、No だけ出しても誰のことか辿れない */
function bulkWho(id){
  if(bulkRows) for(var i=0;i<bulkRows.length;i++)
    if(String(bulkRows[i].id)===String(id))
      return bulkRows[i].name + (bulkRows[i].room ? ('（'+bulkRows[i].room+'）') : '');
  return 'No'+id;
}
/* サーバーからの「No12: …」を氏名（居室）へ置き換える。表に利用者No列が無いため */
function bulkNamed(msg){
  return String(msg).replace(/No(\d+)/g, function(m,n){ return bulkWho(n); });
}
/* 氏名の正規化。★サーバーの _bulkNorm（gas/master.gs）と【同じ規則】にすること。
   食い違うと、画面が「表記だけの調整」と判定した変更をサーバーが別人と見なして止める。
   他アプリの名寄せ（a4NmKey・wtNormName・ジェノグラムのキー）も同じ空白除去のみ。 */
function bulkNormName(s){ return String(s==null?'':s).replace(/\s+/g,''); }

/* 氏名を直す方を「表記だけ（スペース）」と「文字そのものが変わる」に分ける。
   ★名寄せが空白除去のみなので、前者は他アプリに1バイトも影響しない。
     後者だけが、家族構成図・デイ利用日・体重の最新値・支援経過の取込を静かに欠けさせる。
   ★この2つを同じ重さで警告しないこと。安全な変更に重い警告を出すと読み飛ばされ、
     危険な変更が同じ重さで並ぶと軽く見える＝両方向に効く劣化になる。
   引数の changes は saveBulk が組み立てたもの（c.name＝旧氏名／c.fields.name＝新氏名）。 */
function bulkNameReview(changes){
  var out={bad:[],spaceOnly:[],keyChanged:[],dup:[]}, i;
  for(i=0;i<changes.length;i++){
    var c=changes[i];
    if(!Object.prototype.hasOwnProperty.call(c.fields,'name')) continue;
    var nv=String(c.fields.name==null?'':c.fields.name), ov=String(c.name==null?'':c.name);
    if(bulkNormName(nv)===''){ out.bad.push(bulkWho(c.id)+'：氏名が空です'); continue; }
    if(/[\r\n\t]/.test(nv)){ out.bad.push(bulkWho(c.id)+'：氏名に改行・タブが入っています'); continue; }
    (bulkNormName(nv)===bulkNormName(ov)?out.spaceOnly:out.keyChanged).push({id:c.id,old:ov,now:nv});
  }
  /* 直した【後】の氏名で同姓同名になる方を見つける。名寄せが空白除去のみなので、
     同姓同名は家族構成図・体重の最新値などで同じ方として扱われる（契約書 §5・§6-⑨）。
     ★bulkVal を使う＝まだ保存していない変更も織り込んだ「保存後の姿」で数える */
  var map={}, j;
  for(j=0;j<bulkRows.length;j++){
    var rr=bulkRows[j];
    if(rr.active===false) continue;                    /* 退去者との衝突までは追わない */
    var kk=bulkNormName(bulkVal(rr,'name'));
    if(kk) (map[kk]=map[kk]||[]).push(rr);
  }
  var seen={};
  for(i=0;i<out.keyChanged.length;i++){
    var key=bulkNormName(out.keyChanged[i].now);
    if(seen[key]||!map[key]||map[key].length<2) continue;
    seen[key]=1;
    out.dup.push(out.keyChanged[i].now+'（'+map[key].length+'名）');
  }
  return out;
}

/* サーバーの現在の氏名だけを取り直して表に反映する（2026-09-02 レビュー M-5）。
   ★未保存の変更は1つも捨てない。捨てると「閉じて開き直す」しか手が無くなり、
     同じ表で直していた【他の方の変更まで道連れ】になる（原則4）。
   ★自分も氏名を直していた方は、相手の変更を黙って上書きしない。氏名の変更だけ取り下げ、
     何が起きたかを見せて人に決めさせる（他の項目の未保存はそのまま残す）。 */
function refreshBulkNames_(){
  var gen=bulkGen;                                   /* 追い越された応答を捨てるための世代 */
  var back=function(){ if($('bulkSave')) $('bulkSave').disabled=!bulkCellCount(); };
  if($('bulkSave')) $('bulkSave').disabled=true;     /* 取り直し中は押させない（M-1） */
  setSync('氏名を確認中…');
  apiGet({action:'getBulk'},30000).then(function(d){
    /* ★閉じられた／その間に保存が走った＝この応答は古い。1バイトも触らない */
    if(!bulkRows||gen!==bulkGen){ setSync(''); return; }
    var rows=(d&&d.rows)||[], byId={}, i, moved=[], both=[];
    if(!rows.length){ setSync('確認できず','err'); back(); return; }   // 空応答を成功として扱わない
    for(i=0;i<rows.length;i++) if(rows[i]&&rows[i].id!=null) byId[String(rows[i].id)]=rows[i];
    for(i=0;i<bulkRows.length;i++){
      var r=bulkRows[i], key=String(r.id), sv=byId[key];
      /* ★型を確かめてから使う。旧版・改造版のサーバーが name を返さないと
         文字列 'undefined' を照合キーに焼き付けてしまう（multi-device-sync 原則10） */
      if(!sv||typeof sv.name!=='string') continue;
      if(sv.name===String(r.name==null?'':r.name)) continue;
      var dd=bulkDirty[key];
      if(dd&&Object.prototype.hasOwnProperty.call(dd,'name')){
        both.push(String(r.name)+' → '+sv.name);
        delete dd.name;
        if(!Object.keys(dd).length) delete bulkDirty[key];
      }else{
        moved.push(String(r.name)+' → '+sv.name);
      }
      r.name=sv.name;                            // 照合に使う「開いた時の氏名」を現物へ合わせる
    }
    renderBulk(); paintBulkDirty(); back();
    if(!moved.length&&!both.length){
      setSync('変わっていません','err');
      SUDialog.alert('サーバー側の氏名は、表と同じでした。\n\nもう一度「保存」を押してください。'+
        '\nそれでも同じ理由で止まる場合は、表を閉じて開き直してください'+
        '（未保存の変更は失われます。先に控えを取ってください）。');
      return;
    }
    setSync('氏名を最新にしました','ok');
    /* ★「相手」を断定しない。同じ分岐は【この表からの直前の保存】が
       B列まで通って dataJson で失敗した時にも起きる（§15 の不変条件9） */
    SUDialog.alert('この方の氏名が、いま保存しようとした内容と食い違っていました。\n'+
      '（他の端末で直された場合と、この表からの直前の保存が途中で止まった場合があります）\n\n'+
      '表の氏名をサーバーの現在の値にしました。'+
      '未保存の変更（黄色いセル）はそのまま残っています。もう一度「保存」を押してください。\n\n'+
      (moved.length?('・氏名が変わっていた方: '+moved.slice(0,10).join('／')+
        (moved.length>10?(' ほか'+(moved.length-10)+'名'):'')+'\n'):'')+
      (both.length?('・あなたも氏名を直していた方: '+both.slice(0,10).join('／')+'\n'+
        '　→ この方の【氏名の変更だけ】取り下げました（他の項目の変更は残っています）。\n'+
        '　　現在の氏名を上書きしてよいか確かめてから、入れ直してください。\n'):''));
  }).catch(function(){ setSync('確認できず','err'); back(); });
}

async function saveBulk(){
  /* ★氏名の前後の空白は落とす（1人ずつの編集画面 collectForm が .trim() しているのと同じ作法）。
     名寄せは空白除去なので突合には影響しないが、共有名簿に配られて【全アプリの表示】に残る。
     落とした結果が元と同じなら「変更なし」に戻す（空白だけ足して消しても未保存が残らない）。 */
  Object.keys(bulkDirty).forEach(function(id){
    var d0=bulkDirty[id];
    if(!d0||typeof d0.name!=='string') return;
    d0.name=d0.name.trim();
    var r0=null; for(var i0=0;i0<bulkRows.length;i0++) if(String(bulkRows[i0].id)===String(id)) r0=bulkRows[i0];
    if(r0&&d0.name===String(r0.name==null?'':r0.name)){
      delete d0.name;
      if(!Object.keys(d0).length) delete bulkDirty[id];
    }
  });
  var changes=[], ids=Object.keys(bulkDirty), hitDown={}, famIds=[], appsNone=[];
  for(var i=0;i<ids.length;i++){
    var id=ids[i], f=bulkDirty[id], r=null;
    for(var j=0;j<bulkRows.length;j++) if(String(bulkRows[j].id)===String(id)){ r=bulkRows[j]; break; }
    if(!r) continue;
    var k; for(k in f) if(BULK_DOWNSTREAM[k]) hitDown[k]=1;
    /* ★家族の枠（fam0_name 等）は、そのままでは送らない。サーバーが受けるのは family の
       配列1つだけ。枠を1つでも直していたら、その方の家族を組み立て直して差し替える。
       ★枠のキーは必ず取り除く（残すと「一括編集できません」でその方の保存が丸ごと落ちる）。 */
    var famHit=false, appHit=false, snd={};
    for(k in f){
      if(!Object.prototype.hasOwnProperty.call(f,k)) continue;
      /* ★読めなかった行は家族を組み立て直さない（画面でも触れないが、二重の歯止め） */
      if(bulkFamKey(k)){ if(!r.familyBad) famHit=true; continue; }
      /* ★対象アプリのチェック（tgt_*）もそのままでは送らない。targetApps の配列1つに組み直す */
      if(bulkAppKey(k)){ appHit=true; continue; }
      snd[k]=f[k];
    }
    if(famHit){ snd.family=bulkFamBuild(r,f); famIds.push(String(r.id)); }
    if(appHit){
      var apps=bulkAppsBuild(r,f);
      /* 開いた時と同じ組み合わせ（未設定の方は3つ全部）に戻っていれば送らない＝既定を書き込まない */
      if(JSON.stringify(apps)!==JSON.stringify(appsCmp_(bulkAppsOrig_(r)))){
        snd.targetApps=apps;
        if(!apps.length) appsNone.push(bulkWho(r.id));
      }
    }
    if(!Object.keys(snd).length) continue;
    /* 氏名を一緒に送る。サーバーが照合して、開いてから別の方に変わっていたら中止する */
    changes.push({id:r.id,name:r.name,fields:snd});
  }
  /* ★trim で dirty が空になった時、ここで戻ると黄色いセルと「未保存 1名」が残る（L-1） */
  if(!changes.length){ paintBulkDirty(); if(bulkRows) renderBulk(); toast('変更がありません'); return; }
  /* ★対象アプリを3つ全部外した方は送らない。J 列が空になると、読む側は「未設定＝全部に表示」と読み、全部に表示へ戻ってしまう
     （サーバーでも断るが、ここで止めた方が氏名で示せる） */
  if(appsNone.length){
    SUDialog.alert(appsNone.slice(0,10).join('\n')+
      (appsNone.length>10?('\nほか '+(appsNone.length-10)+'名'):'')+
      '\n\nチェックを1つ以上入れてください。\n全部外すと、すべてのアプリに表示されてしまいます。');
    return;
  }
  var appsHit=false;
  for(var q1=0;q1<changes.length;q1++) if(Object.prototype.hasOwnProperty.call(changes[q1].fields,'targetApps')) appsHit=true;
  /* 退去日を入れても在籍は自動で変わらない。共有名簿には active===false の方の退去日しか
     載らないため、「入れたのに他アプリに出ない」になる。保存前に必ず知らせる */
  var leftOpen=[];
  for(var q2=0;q2<changes.length;q2++){
    var cc=changes[q2];
    if(!Object.prototype.hasOwnProperty.call(cc.fields,'dischargeDate')) continue;
    if(!String(cc.fields.dischargeDate||'').trim()) continue;
    for(var q3=0;q3<bulkRows.length;q3++)
      if(String(bulkRows[q3].id)===String(cc.id)&&bulkRows[q3].active!==false){ leftOpen.push(bulkWho(cc.id)); break; }
  }
  /* ── 氏名の点検。空・改行は【送る前に】止める。サーバーでも止まるが、ここで止めた方が
     「どの方か」を氏名で示せる（サーバーは利用者Noしか知らない） ── */
  var nmv=bulkNameReview(changes);
  if(nmv.bad.length){
    SUDialog.alert('保存できません。氏名を直してから、もう一度「保存」を押してください。\n\n'+nmv.bad.join('\n')+
      '\n\n氏名を空にすると、この方を全てのアプリで探せなくなります。');
    return;
  }
  /* 1段階目は件数だけ。危険な方（文字が変わる）は2段階目で1件ずつ出す */
  var nmMsg='';
  if(nmv.spaceOnly.length||nmv.keyChanged.length)
    nmMsg='✏️ 氏名を直す方: '+(nmv.spaceOnly.length+nmv.keyChanged.length)+'名\n'+
      (nmv.spaceOnly.length?('　・表記だけの調整（スペース）: '+nmv.spaceOnly.length+'名 … 他のアプリへの影響はありません\n'):'')+
      (nmv.keyChanged.length?('　・文字そのものが変わる: '+nmv.keyChanged.length+'名 … このあと、もう一度確認します\n'):'')+'\n';
  /* ★BULK_DOWNSTREAM に name は入れていない。あちらは「直すと現場アプリ側の値まで
     置き換わる」項目の一覧だが、週間計画・ワースケは氏名を更新しない（masterId で
     紐づけるだけ）ため、同じ文言に混ぜると事実と違う案内になる。氏名は専用の警告で扱う */
  var down=Object.keys(hitDown).map(function(k){return BULK_DOWNSTREAM[k]}).join('・');
  var msg=changes.length+'名 / '+bulkCellCount()+'項目を保存します。\n\n'+nmMsg+
    (leftOpen.length?('⚠ 在籍のまま退去日を入れた方が '+leftOpen.length+'名います（'+leftOpen.slice(0,10).join(',')+'）。\n'+
      '　在籍状態は自動で変わりません。1人ずつの編集画面で「退去」に変えるまで、他アプリには退去日が伝わりません。\n\n'):'')+
    '直した項目だけが書き換わり、他の項目には触れません。\n'+
    (down?('\n⚠ '+down+' は週間計画・体重管理・排泄ケア記録にもそのまま伝わります。\n'):'')+
    (appsHit?'\n⚠ 対象アプリ: チェックを外したアプリには、その方が表示されなくなります（記録は消えません）。\n':'')+
    '\nよろしいですか？';
  var g0=bulkGen, dg0=devGen;
  if(!(await SUDialog.confirm(msg))) return;
  if(!bulkRows||g0!==bulkGen||dg0!==devGen) return;   /* 窓の間に表を閉じた・取り直した・端末の用途が変わった時は送らない（画面の中の窓・2026-11-13・仮置き） */
  /* ── 2段階目（2026-09-02 管理者の裁定＝案B）。文字そのものが変わる氏名だけ、もう一度確認する。
     氏名は他の項目と違い、直した瞬間に別のアプリの表示が【エラーを出さずに】欠ける。
     「無い」ように見えるだけなので、後から誰も気づけない。だから件数ではなく1件ずつ出す。
     ★スペースだけの調整はここへ来ない（1段階のまま）。
     ★自前のモーダルで出す。native の confirm を2枚続けると Chrome のダイアログ抑止を招く
       （openNameWarn_ の見出しコメント参照・2026-09-02 レビュー M-2）。 */
  if(nmv.keyChanged.length){ openNameWarn_(nmv,function(){ saveBulkGo_(changes,nmv); }); return; }
  saveBulkGo_(changes,nmv);
}

/* 氏名を直す時の2段階目。危険度の高い順に並べる（いちばん上が「紙が誤って読まれる」＝
   取り返しがつかないもの）。★native の confirm は使わない。1クリックで confirm を2枚
   続けて出すと Chrome が2枚目に「このページでこれ以上ダイアログを表示しない」を出し、
   チェックされると以後 confirm は無条件 false・alert は無音＝【保存ボタンが無反応になる】。
   ★本文に入れる氏名は必ず esc() を通す（5文字版）。 */
function openNameWarn_(nmv,onOk){
  var names=nmv.keyChanged.slice(0,10).map(function(o){
      return '<div>「'+esc(o.old)+'」 → <b>「'+esc(o.now)+'」</b></div>'; }).join('')+
    (nmv.keyChanged.length>10?('<div class="muted">ほか '+(nmv.keyChanged.length-10)+'名</div>'):'');
  $('nameWarnBody').innerHTML=
    '<p>次の <b>'+nmv.keyChanged.length+'名</b> の氏名を、スペースではなく<b>文字そのもの</b>を変えます。</p>'+
    '<div class="nw-names">'+names+'</div>'+
    (nmv.dup.length?('<p class="nw-danger"><b>⚠️ 直した後に同姓同名になります: '+esc(nmv.dup.join('・'))+'</b><br>'+
      '同姓同名の方は、家族構成図や体重の最新値が同じ方のものとして扱われます。</p>'):'')+
    '<p class="nw-danger"><b>1. デイ利用日が、紙の上で誤って読まれることがあります（いちばん重い）</b><br>'+
      'A4様式・詳細画面の印刷・フェイスシートで「▲ 未確認」になります。'+
      '<b>週間計画側の記録が利用者Noで紐づいていない方は「未確認」ではなく【空欄】</b>になり、'+
      '紙の上で「デイ利用なし」と読まれます。この様式は救急搬送先や処方と同じ紙で'+
      '<b>外部（居宅・病院）へ渡ります</b>。<br>'+
      '→ <b>印刷の前に、週間計画アプリでも同じ氏名に直してください。</b></p>'+
    '<p>スペースの調整と違い、文字が変わると次のことも起きます（<b>エラーは出ません。「無い」ように見えるだけです</b>）。</p>'+
    '<ol>'+
      '<li><b>排泄ケア記録のマスタ連携が止まります。</b>以後この方をマスタで入院・退去にしても届かず、'+
        '居室・ふりがな・介護度も更新されません。<b>自然には戻りません</b>'+
        '（排泄ケア記録で氏名を揃えるか「表記ゆれ確認済み」にすると戻ります）</li>'+
      '<li><b>家族構成図</b>が「未作成」になります（図そのものは消えていません。'+
        'ジェノグラムで新しい氏名で保存し直すと戻ります）</li>'+
      '<li><b>支援経過の取込</b>が見送られます（元のスプレッドシートの氏名も直してください）</li>'+
      '<li><b>申送ビューア</b>で居室が出ず、五十音の並びが変わります</li>'+
      '<li><b>体重の最新値</b>が古い値に戻ります（体重管理アプリ側が利用者Noで紐づいていない方だけ）</li>'+
    '</ol>'+
    '<p class="muted">週間計画・ワークスケジュールの表示は自動では変わりません（旧表記のまま残ります）。'+
      '週間計画側に利用者Noで紐づいていない行があると、予定ゼロの行が新しく作られることがあります。</p>';
  var ok=$('nameWarnOk'), no=$('nameWarnCancel');
  function shut(){ $('mNameWarn').classList.remove('on');
    ok.removeEventListener('click',go); no.removeEventListener('click',shut); }
  function go(){ shut(); onOk(); }
  ok.addEventListener('click',go); no.addEventListener('click',shut);
  $('mNameWarn').classList.add('on');
  ok.focus();
}

/* 送信本体。1段階目（＋氏名を直した時は2段階目）を通った後だけ呼ばれる。 */
/* ★家族は【丸ごと置き換え】で送る。表を開いた時のスナップショットから作るので、
   開いている間に他端末・他タブがその方に家族を足していると、それを消してしまう
   （savePartial は書く直前に行を読み直すが、family だけはその意味が消える）。
   送る直前に取り直し、対象の方の家族が開いた時と違っていたら【1文字も書かずに】人へ見せる
   （氏名の refreshBulkNames_ と同じ作法・2026-09-07 レビュー H-2）。
   ★対象アプリ（targetApps・2026-11-11）も3つ丸ごと置き換わるので同じ守りを通す（反証レビューの指摘）。
     取り直しは家族と合わせて1回の getBulk。未設定（配列が無い）と設定済みは別のものとして比べる。 */
function bulkAppsSame_(a,b){
  var aa=Object.prototype.toString.call(a)==='[object Array]', ba=Object.prototype.toString.call(b)==='[object Array]';
  if(!aa||!ba) return aa===ba;
  return JSON.stringify(appsCmp_(a))===JSON.stringify(appsCmp_(b));
}
function bulkFamGuard_(famIds,appIds){
  famIds=famIds||[]; appIds=appIds||[];
  if(!famIds.length&&!appIds.length) return Promise.resolve(null);
  return apiGet({action:'getBulk'},30000).then(function(d){
    var rows=(d&&d.rows)||[];
    if(!rows.length) return null;              /* 取れなければ従来どおり進む（保存を止めない） */
    var byId={}, i;
    for(i=0;i<rows.length;i++) if(rows[i]&&rows[i].id!=null) byId[String(rows[i].id)]=rows[i];
    var moved=[];
    for(i=0;i<famIds.length;i++){
      var id=famIds[i], sv=byId[id], mine=null;
      for(var j=0;j<bulkRows.length;j++) if(String(bulkRows[j].id)===id){ mine=bulkRows[j]; break; }
      if(!sv||!mine) continue;
      if(JSON.stringify(famCmp_(sv.family))!==JSON.stringify(famCmp_(mine.family))) moved.push(id);
    }
    var appMoved=[];
    for(i=0;i<appIds.length;i++){
      var aid=appIds[i], asv=byId[aid], amine=null;
      for(var aj=0;aj<bulkRows.length;aj++) if(String(bulkRows[aj].id)===aid){ amine=bulkRows[aj]; break; }
      if(!asv||!amine) continue;
      if(!bulkAppsSame_(asv.targetApps,amine.targetApps)) appMoved.push(aid);
    }
    return (moved.length||appMoved.length)?{moved:moved, appMoved:appMoved, rows:rows}:null;
  }).catch(function(){ return null; });        /* 通信できない時は止めない（現場を止めない） */
}
function saveBulkGo_(changes,nmv){
  bulkGen++;                     /* 実行中の氏名取り直しがあれば、その応答を無効にする */
  var btn=$('bulkSave'); btn.disabled=true;
  if($('bulkClose')) $('bulkClose').disabled=true;
  /* ★終わったら全ての終端で「保存」と「閉じる」を両方戻す。閉じるが死ぬと、未保存の確認を挟むこのモーダルから出られなくなる */
  setSync('保存中…');
  /* ★家族・対象アプリを含む保存だけ、送る直前に割り込みを確かめる（他は従来どおり素通し＝往復を増やさない） */
  var famIds2=[], appIds2=[]; for(var ci=0;ci<changes.length;ci++){
    if(changes[ci].fields&&Object.prototype.hasOwnProperty.call(changes[ci].fields,'family'))
      famIds2.push(String(changes[ci].id));
    if(changes[ci].fields&&Object.prototype.hasOwnProperty.call(changes[ci].fields,'targetApps'))
      appIds2.push(String(changes[ci].id));
  }
  bulkFamGuard_(famIds2,appIds2).then(function(g){
  if(g){
    btn.disabled=false; if($('bulkClose')) $('bulkClose').disabled=false;
    setSync('中止しました','err');
    /* 取り直した家族・対象アプリを表に反映して、人が見比べてから送り直せるようにする（未保存の変更は残す）。
       対象アプリは未設定（配列が無い）なら控えからも消す＝「全部に表示」として見せる */
    var gApps=g.appMoved||[];
    for(var gi=0;gi<g.rows.length;gi++){
      var sv=g.rows[gi]; if(!sv||sv.id==null) continue;
      for(var gj=0;gj<bulkRows.length;gj++)
        if(String(bulkRows[gj].id)===String(sv.id)){
          if(g.moved.length) bulkRows[gj].family=sv.family;
          if(gApps.length){
            if(Object.prototype.toString.call(sv.targetApps)==='[object Array]') bulkRows[gj].targetApps=sv.targetApps.slice();
            else delete bulkRows[gj].targetApps;
          }
        }
    }
    renderBulk();
    SUDialog.alert('保存を中止しました（1文字も書いていません）。\n\n'+
      (g.moved.length?('表を開いてから、他の端末で家族情報が変わった方がいます（'+g.moved.length+'名）。\n'+
        '家族は枠の内容で【丸ごと置き換わる】ので、このまま送ると相手の変更が消えます。\n\n'):'')+
      (gApps.length?('表を開いてから、他の端末で対象アプリが変わった方がいます（'+gApps.length+'名）。\n'+
        '対象アプリは3つの組み合わせで【丸ごと置き換わる】ので、このまま送ると相手の変更が消えます。\n\n'):'')+
      '最新の内容を表に反映しました。見比べてから、もう一度「保存」を押してください。');
    return;
  }
  apiPostRaw({action:'savePartial',changes:changes},60000).then(async function(d){
    /* ★保存中に「閉じる」が押されると bulkRows が null になる。
       サーバー側は保存済みなので、失敗として報告しない（一覧の更新だけ行う） */
    if(!bulkRows){ setSync(d&&d.ok?'保存OK':'保存失敗',d&&d.ok?'ok':'err'); refreshRoster();
      if(d&&d.ok) bkMarkStale_();   /* 帳票の控えが古くなった印（認定期限は次に描く時に取り直す） */
      if($('bulkClose')) $('bulkClose').disabled=false; return; }
    if(!d||d.ok!==true){
      setSync('保存失敗','err');
      var det=(d&&d.detail&&d.detail.length)?('\n\n'+d.detail.map(bulkNamed).join('\n')):'';
      /* ★氏名の一括編集は 2026-09-02 に足した。入居者マスタのGAS（Apps Script「入居者マスタAPI」）を
         貼り替えるまでの間、氏名だけがサーバーに弾かれる。その時の文言は
         「「name」は一括編集できません」で、現場には何のことか分からない。理由を添える。
         ★データは1文字も変わらない（安全側に落ちる）ので、氏名以外はそのまま使ってよい。 */
      /* ★判定はサーバーが返す【固定文言】だけに合わせる。「氏名」で広く見ると
         「氏名が変わっています（別の方の可能性）」＝他端末との競合にも当たり、
         関係の無いGASの貼り替えへ現場を誘導する（2026-09-02 レビュー指摘 M-4）。 */
      /* 家族・薬剤も 2026-09-07 に足した項目。古いGASのままだと同じ形で弾かれる */
      var hint2=/「(家族情報|薬剤情報（定期）|頓服・外用等|薬備考|注意を要する薬剤|剤形配慮|服薬拒否)」は一括編集できません/.test(det)
        ? '\n\n※ 家族情報と薬剤情報の一括編集は、まだ使えません。データは1文字も変わっていません。'
          +'\n'+RM_SRV_OLD+'。'
        : '';
      /* 対象アプリは 2026-11-11 に足した項目。古いGASのままだと「targetApps」の名前で弾かれる */
      var hintApps=/「(対象アプリ|targetApps)」は一括編集できません/.test(det)
        ? '\n\n※ 対象アプリの一括編集は、まだ使えません。データは1文字も変わっていません。'
          +'\n'+RM_SRV_OLD+'。'
        : '';
      var hint=((nmv.spaceOnly.length||nmv.keyChanged.length)&&/「name」は一括編集できません/.test(det))
        ? '\n\n※ 氏名の一括編集は、まだ使えません。氏名以外の項目は従来どおり保存できます。'
          +'\n'+RM_SRV_OLD+'。'
        : '';
      /* ★サーバーがロックを外す前の確定（flush）を確かめられなかった時（2026-09-23）は、
         書き込めている方がいることがある。「1文字も書き込んでいません」と断定しない。
         判定はサーバーの固定文言（gas/master.gs の FLUSH_FAIL_MSG）の一部だけに合わせる。
         見出し以外（未保存の印・ボタンの戻し方）は他の失敗と同じ。 */
      var failHead=/確定できたか確かめられませんでした/.test(String((d&&d.error)||''))
        ? '保存できたか確かめられませんでした（書き込めている方もいます）。'
        : '保存できませんでした。1文字も書き込んでいません。';
      await SUDialog.alert(failHead+'\n\n'+rmSaveErrWords_(d,'一括保存')+det+hint+hint2+hintApps);
      /* ★「氏名が変わっています」＝サーバー側の氏名が動いた（他端末の編集、または
         直前の書き込みが B列まで通って dataJson で失敗した行）。この状態は照合が
         二度と通らず、表を閉じる以外に手が無かった＝【他の方の未保存も道連れ】になる。
         閉じさせずに、氏名だけ取り直して照合をやり直せるようにする（原則4・2026-09-02 レビュー M-5）。 */
      if($('bulkClose')) $('bulkClose').disabled=false;
      /* ★保存ボタンは取り直しの終端で戻す。ここで戻すと、getBulk が飛んでいる間に
         押し直せてしまい、成功した保存を古い応答が旧氏名へ巻き戻す（M-1） */
      if(/氏名が変わっています/.test(det)){ refreshBulkNames_(); return; }
      btn.disabled=false; return;
    }
    if(d.saved>0){ setSync('保存OK','ok'); toast('✅ '+d.saved+'名を保存しました'); }
    else setSync('保存できず','err');
    if(d.saved>0) bkMarkStale_();   /* 帳票の控えが古くなった印（認定期限は次に描く時に取り直す） */
    /* ★書けなかった方の変更は【残す】。ローカルへ焼き付けて未保存マークを消すと、
       画面は新しい値・サーバーは旧値のまま、しかも比較対象が新値になるので
       二度と送れなくなる（無言の消失）。サーバーは失敗した id を warnIds で返す。 */
    var failed = {};
    if(d.warnIds&&d.warnIds.length) for(var w=0;w<d.warnIds.length;w++) failed[String(d.warnIds[w])]=1;
    /* ★失敗の一覧(warn)はあるのに id(warnIds)が無い応答＝どれが失敗したか分からない。
       その時は【全員ぶん未保存のまま残す】（消してしまうと二度と送れない・原則4）。
       現行GASは必ず両方返すので通らない道だが、古い版・改造版に当たった時の安全側 */
    if(d.warn&&d.warn.length&&!(d.warnIds&&d.warnIds.length))
      for(var w2=0;w2<changes.length;w2++) failed[String(changes[w2].id)]=1;
    var kept=0;
    for(var i2=0;i2<changes.length;i2++){
      var c=changes[i2];
      if(failed[String(c.id)]){ kept++; continue; }        // 失敗した方は dirty のまま残す
      var r2=null;
      for(var j2=0;j2<bulkRows.length;j2++) if(String(bulkRows[j2].id)===String(c.id)){ r2=bulkRows[j2]; break; }
      if(r2){ var kk; for(kk in c.fields) r2[kk]=c.fields[kk]; }
      delete bulkDirty[String(c.id)];
    }
    if(d.warn&&d.warn.length)
      await SUDialog.alert('一部が保存できませんでした（'+kept+'名）。その方の変更は黄色のまま残してあります。\n\n'+d.warn.map(bulkNamed).join('\n'));
    paintBulkDirty();  // 未保存が残る方がいれば「保存」を押せる状態に戻す（全件成功なら無効のまま）
    renderBulk();
    refreshRoster();   // 一覧と共有名簿を最新化（他アプリへも伝わる）
    if($('bulkClose')) $('bulkClose').disabled=false;
  }).catch(function(e){
    /* ★保存が「失敗」と返っても、サーバーには書かれていることがある（契約書 §13）。
       1人保存と同じく、必ず取り直して実物を確かめてから表示を決める。
       一括の updatedAt はサーバーが決めた時刻（2026-11-11 から書いた方だけ進む）で画面は知らない＝目印に使えないため、
       送った項目の【値そのもの】を getBulk で突き合わせる。 */
    setSync('確認中…');
    apiGet({action:'getBulk'},30000).then(async function(d){
      var v=verifyAppliedRows_(changes,(d&&d.rows)||[]);
      var aN=v.applied.length,kN=v.kept.length,ap={},x;
      if(aN>0) bkMarkStale_();   /* 実物で保存を確認できた方がいる＝帳票の控えが古くなった印 */
      for(x=0;x<v.applied.length;x++)ap[v.applied[x]]=1;
      if(bulkRows){
        for(var i2=0;i2<changes.length;i2++){
          var c=changes[i2]; if(!ap[String(c.id)]) continue;      // 未確認の方は黄色のまま残す（原則4）
          var r2=null;
          for(var j2=0;j2<bulkRows.length;j2++) if(String(bulkRows[j2].id)===String(c.id)){ r2=bulkRows[j2]; break; }
          if(r2){ var kk; for(kk in c.fields) r2[kk]=c.fields[kk]; }
          delete bulkDirty[String(c.id)];
        }
        paintBulkDirty(); renderBulk();
      }
      if(kN===0){
        setSync('保存OK','ok');
        toast('✅ 保存しました（応答は届きませんでしたが、全'+aN+'名分の保存を確認しました）');
      }else{
        setSync('保存失敗','err');
        await SUDialog.alert('通信の応答が届かなかったため、保存の実物を確認しました。\n\n✅ 保存済み: '+aN+'名（表の色を戻しました）\n⚠️ 未保存: '+kN+'名（黄色のまま残しています）\n\n未保存の方は、もう一度「保存」を押してください。同じ値の上書きなので二重には反映されません。');
      }
      refreshRoster();
    }).catch(async function(){
      setSync('確認できず','err');
      await SUDialog.alert('保存できたか確認できませんでした（通信が不安定です）。\n変更は黄色のまま残しています。\n\n電波の良い場所で、もう一度「保存」を押してください。同じ値の上書きなので二重には反映されません。');
    }).then(function(){ if($('bulkSave')) $('bulkSave').disabled=false;
      if($('bulkClose')) $('bulkClose').disabled=false; });
  });
  });   /* bulkFamGuard_ の then を閉じる */
}

/* スマホ（640px 以下）で「見る」「帳票」のタブの2段を畳む2つのボタン（2026-12-27 代表者の決定 案B）。
   タブそのもの（.vtab）は1組だけで、押した後の動き（setView）・隠す条件（管理者だけの収支の見通し）は今のまま。ここは開け閉めと、ボタンの字をタブに合わせることだけ。
   ★ボタンの字はタブの点灯・名前・人数の印から写す（タブが変わるたびに MutationObserver で写し直す）＝表示を変える経路ごとに書き足さなくてよい */
function vfInit_(){
  var vt=$('viewTabs'), bar=$('vfBar'), keys=$('rosterKeys'), q=$('vfQ'), sc=$('sc-list');
  if(!vt||!bar||!keys||!q||!sc||!window.matchMedia||!window.MutationObserver) return;
  var mq=window.matchMedia('(max-width:640px)'), wide=window.innerWidth, qOpen=false, last=null;   /* last＝今タブに置いている焦点 */
  var groups=[{row:$('vfSee'),btn:$('vfSeeBtn'),word:'表示'},{row:$('vfRep'),btn:$('vfRepBtn'),word:'帳票'}];
  function tabsOf(row){ return Array.prototype.filter.call(row.querySelectorAll('.vtab'),function(b){ return !b.hidden; }); }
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
      var t=g.row.querySelector('.vtab.on'), bd=(t||g.row).querySelector('.vt-badge'), old=g.btn.querySelector('.vt-badge');
      var name=t?Array.prototype.filter.call(t.childNodes,function(n){ return n.nodeType===3; }).map(function(n){ return n.data; }).join('').trim():'';
      g.btn.querySelector('.vf-nm').textContent=g.word+(name?'：'+name:'');
      if(old) old.remove();
      if(bd) g.btn.insertBefore(bd.cloneNode(true),g.btn.querySelector('.vf-ar'));   /* 認定期限の人数は畳んでも見せる（ほかの帳票を選んでいる間は出さない） */
      var said=bd&&bd.closest('.vtab').getAttribute('aria-label');   /* 人数の印は絵だけなので、読み上げはタブの名前を使う */
      if(said) g.btn.setAttribute('aria-label',g.word+'：'+said); else g.btn.removeAttribute('aria-label');
      g.btn.setAttribute('data-on',t?'1':'0');
    });
  }
  /* 印の意味の一言: 1行に入れば出し、入らなければ「？」で開く */
  function legend(){
    keys.classList.remove('vf-shut','vf-two');
    if(!mq.matches||keys.hidden){ q.hidden=true; return; }
    keys.style.whiteSpace='nowrap';
    var over=keys.scrollWidth>keys.clientWidth;
    keys.style.whiteSpace='';
    q.hidden=!over; q.setAttribute('aria-expanded',over&&qOpen?'true':'false');
    keys.classList.toggle('vf-two',over); keys.classList.toggle('vf-shut',over&&!qOpen);
  }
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

/* ═══════════ 初期化 ═══════════ */
function init(){
  definePrintViews_();   /* ★最初の描画より前に登録する（setView → rmSyncPrintTarget_ が使うため） */
  // ── 先に全イベントを登録（ブロック中でも「端末設定変更」が機能するように） ──
  $('deviceUnlock').addEventListener('click',function(){$('deviceBlock').classList.remove('on');openSync()});
  $('q').addEventListener('input',renderRoster);
  // 表示パターンのタブ（リロードしても選んだタブが維持される）
  var vtabs=Array.prototype.slice.call($('viewTabs').querySelectorAll('.vtab'));
  vtabs.forEach(function(b,i){
    b.addEventListener('click',function(){
      var v=this.getAttribute('data-v');
      if(v==='meal'&&curView==='mf') return;   /* 食形態の中で配布用を見ている時は、そのまま */
      setView(v);
    });
    /* role="tab" を名乗る以上、←→で移動できないと支援技術の期待と食い違う */
    b.addEventListener('keydown',function(e){
      var d=(e.key==='ArrowRight'||e.key==='ArrowDown')?1:(e.key==='ArrowLeft'||e.key==='ArrowUp')?-1:0;
      if(!d)return;
      e.preventDefault();
      var k=i; do{ k=(k+d+vtabs.length)%vtabs.length; }while(vtabs[k].hidden&&k!==i);   /* 隠しているタブ（管理者だけの収支の見通し）は飛ばす（2026-12-25） */
      var n=vtabs[k];
      n.focus(); setView(n.getAttribute('data-v'));
    });
  });
  vfInit_();   /* スマホの「表示」「帳票」のボタン（2026-12-27） */
  // 保存された表示パターンのタブ状態だけ先に反映する。
  // ここで描画すると (a) 名簿読込前なので「入居者がいません」が一瞬出る
  // (b) 現場端末ガードで return する経路でも描画してしまう。描画は loadData に任せる。
  paintTabs(); paintBdayBar(); paintMealBar(); paintShBars();
  /* 誕生日ビューの年度切替・印刷。年度は端末に保存しない（毎回その日の年度で開く＝
     去年の年度のまま印刷してしまう事故を防ぐ） */
  if($('admBar'))Array.prototype.forEach.call($('admBar').querySelectorAll('.achip'),function(b){
    b.addEventListener('click',function(){setAdmOrder(this.getAttribute('data-o'))});
  });
  if($('bdayPrev'))$('bdayPrev').addEventListener('click',function(){bdayFY--;paintBdayBar();renderRoster()});
  if($('bdayNext'))$('bdayNext').addEventListener('click',function(){bdayFY++;paintBdayBar();renderRoster()});
  if($('bdayPrint'))$('bdayPrint').addEventListener('click',function(){bdayPrintGo_()});
  /* CM表・介護度別（2026-09-04 追加） */
  if($('cmPrint'))  $('cmPrint').addEventListener('click',function(){rmPrint_('cm')});
  if($('lvlPrint')) $('lvlPrint').addEventListener('click',function(){rmPrint_('lvl')});
  if($('roomPrint')) $('roomPrint').addEventListener('click',function(){rmPrint_('room')});
  if($('cmReload')) $('cmReload').addEventListener('click',function(){bkEnsure(true)});
  /* CM表の見せ方（五十音順／居宅別）2026-09-17 追加 */
  if($('cmBar')) Array.prototype.forEach.call($('cmBar').querySelectorAll('.cmchip'),function(b){
    b.addEventListener('click',function(){ setCmMode(this.getAttribute('data-m')) });
  });
  /* CM表の大きさ（2026-10-23 本人指示）: ボタンとピンチの両方。ピンチは CM表の上でだけ扱う（cmPinchOk_） */
  if($('cmZoomOut'))   $('cmZoomOut').addEventListener('click',function(){ cmZoomStep_(-CM_ZOOM_STEP) });
  if($('cmZoomIn'))    $('cmZoomIn').addEventListener('click',function(){ cmZoomStep_(CM_ZOOM_STEP) });
  if($('cmZoomReset')) $('cmZoomReset').addEventListener('click',function(){ cmZoomSet_(1) });
  cmZoomPaint_();
  /* ピンチのリスナーは CM表を表示している間だけ付ける（cmPinchBind_・paintShBars から）。ここでも今のビューで1回そろえる */
  cmPinchBind_(curView==='cm');
  if($('lvlReload'))$('lvlReload').addEventListener('click',function(){bkEnsure(true)});
  if($('famPrint')) $('famPrint').addEventListener('click',function(){rmPrint_('fam')});
  if($('histPrint'))$('histPrint').addEventListener('click',function(){rmPrint_('hist')});
  if($('famReload'))$('famReload').addEventListener('click',function(){bkEnsure(true); fullEnsure(true)});
  if($('histReload'))$('histReload').addEventListener('click',function(){bkEnsure(true); fullEnsure(true); mdEnsure(true)});
  /* 与薬チェックへ時間帯を送る（2026-09-27 追加） */
  if($('histMedSlots'))$('histMedSlots').addEventListener('click',msOpen_);
  if($('msClose'))  $('msClose').addEventListener('click',function(){msClose_()});
  if($('msRecheck'))$('msRecheck').addEventListener('click',function(){ if(!msBusy) msLoadRemote_(); });
  if($('msSend'))   $('msSend').addEventListener('click',msSend_);
  if($('msScroll')) $('msScroll').addEventListener('change',msOnCheck_);
  if($('mMedSlots'))$('mMedSlots').addEventListener('keydown',function(e){ if(e.key==='Escape') msClose_(); });
  mcWire_();   /* 薬の変更候補（2026-10-06 追加） */
  yjWire_();   /* 薬情の取り込み（2026-10-22 追加） */
  yrWire_();   /* 薬情の反映の見直し（2026-11-11 追加） */
  yjpWire_();   /* 薬情・お薬シールの写真を入れる帯（2026-10-23 追加） */
  /* 薬効辞書（2026-09-04 追加） */
  if($('mdAdd'))   $('mdAdd').addEventListener('click',mdAddDrug);
  if($('mdBar'))   Array.prototype.forEach.call($('mdBar').querySelectorAll('.mdchip'),function(b){
    b.addEventListener('click',function(){ setMdOrder(this.getAttribute('data-o')) });
  });
  if($('mdHidden')) $('mdHidden').addEventListener('click',function(){
    mdShowHidden=!mdShowHidden; paintShBars(); renderRoster();
  });
  if($('mdAi'))    $('mdAi').addEventListener('click',mdAiFill);
  if($('mdSave'))  $('mdSave').addEventListener('click',mdSave);
  if($('mdPrint')) $('mdPrint').addEventListener('click',function(){rmPrint_('md')});
  /* 認定期限（2026-09-26 追加） */
  if($('certPrint')) $('certPrint').addEventListener('click',function(){rmPrint_('cert')});
  if($('certReload'))$('certReload').addEventListener('click',function(){bkEnsure(true)});
  /* 食形態の「配膳・編集用（A3）／配布用（A4）」の切り替え（2026-10-16 第1弾） */
  Array.prototype.forEach.call(document.querySelectorAll('.mfseg button'),function(b){
    b.addEventListener('click',function(){ setView(this.getAttribute('data-mfv')); });
  });
  /* 未入力の一覧（2026-10-17 第3弾）。氏名を押すとその方の詳細を開く */
  if($('missReload')) $('missReload').addEventListener('click',function(){
    bkEnsure(true);
    if(!mealDirtyCells()) mealLoad(true);   /* 食形態一覧の未保存の変更がある時は取り直さない（消さない） */
  });
  if($('rosterBox')) $('rosterBox').addEventListener('click',function(e){
    if(curView!=='miss') return;
    var b=e.target&&e.target.closest?e.target.closest('[data-miss-id]'):null;
    if(b) openResident(b.getAttribute('data-miss-id'));
  });
  /* 食形態一覧表（配布用・2026-10-15） */
  if($('mfPrint'))  $('mfPrint').addEventListener('click',function(){rmPrint_('mf')});
  if($('mfReload')) $('mfReload').addEventListener('click',async function(){
    /* 食形態一覧の未保存の変更は、取り直すと消える（同じデータを共有しているため） */
    var mok=mealLeaveOk('サーバーから取り直す'); if(mok!==true){ if(!(await mok)) return; if(mealSaving) return; }   /* 窓の間に保存が始まった時は取り直さない（画面の中の窓・2026-11-13・仮置き） */
    mealDirty={}; mealLoad(true);
  });
  if($('mfDate')) $('mfDate').addEventListener('change',function(){
    var v=String(this.value||'');
    mfDateTouched=/^\d{4}-\d{2}-\d{2}$/.test(v);
    mfDate=mfDateTouched?v:todayISO();   /* 空・不正は今日へ戻す */
    if(curView==='mf') renderRoster();
  });
  /* 入力・チェックの変更を拾う（行は描き直されるので親で受ける） */
  if($('rosterBox')) $('rosterBox').addEventListener('click',function(e){
    if(curView!=='md') return;
    var b=e.target&&e.target.closest?e.target.closest('.mddel'):null;
    if(b) mdToggleDel(b.getAttribute('data-del'));
  });
  if($('rosterBox')) $('rosterBox').addEventListener('input',function(e){
    if(curView==='md'&&e.target&&e.target.classList&&
       (e.target.classList.contains('mde')||e.target.classList.contains('mdn')))
      mdMarkDirty(e.target.closest('tr[data-md]'));
  });
  if($('rosterBox')) $('rosterBox').addEventListener('change',function(e){
    if(curView==='md'&&e.target&&e.target.type==='checkbox')
      mdMarkDirty(e.target.closest('tr[data-md]'));
  });
  /* 食形態一覧: 取り直し・保存・A3縦印刷 */
  if($('mealReload'))$('mealReload').addEventListener('click',async function(){
    var mok=mealLeaveOk('サーバーから取り直す'); if(mok!==true){ if(!(await mok)) return; if(mealSaving) return; }   /* 窓の間に保存が始まった時は取り直さない（画面の中の窓・2026-11-13・仮置き） */
    mealDirty={}; mealLoad(true);
  });
  if($('mealSave'))$('mealSave').addEventListener('click',mealSaveGo);
  if($('mealPrint'))$('mealPrint').addEventListener('click',msPrintMeal);
  Array.prototype.forEach.call($('filterRow').querySelectorAll('.chip'),function(c){
    c.addEventListener('click',function(){curFilter=this.getAttribute('data-f');
      try{localStorage.setItem(FILTER_KEY,curFilter)}catch(e){}
      Array.prototype.forEach.call($('filterRow').querySelectorAll('.chip'),function(x){x.classList.toggle('on',x===c)});renderRoster()});
  });
  /* 保存済みの絞り込みをチップの点灯へ反映（HTMLは「在籍」固定のため） */
  Array.prototype.forEach.call($('filterRow').querySelectorAll('.chip'),function(x){
    x.classList.toggle('on',x.getAttribute('data-f')===curFilter)});
  Array.prototype.forEach.call(document.querySelectorAll('.bnav button'),function(b){
    b.addEventListener('click',async function(){var sc=this.getAttribute('data-sc');
      /* ★編集画面から一覧・新規へ移る時は、未保存の変更を確かめる（同期設定・アプリは上に重なるだけなので聞かない） */
      if(sc==='new'||sc==='list'){ var lok=editLeaveOk_(); if(lok!==true&&!(await lok)) return; }
      if(sc==='new'){openEdit(null)}else if(sc==='sync'){openSync()}else if(sc==='apps'){openApps()}else{showScreen('list')}});
  });
  $('backBtn').addEventListener('click',function(){showScreen('list')});
  /* 詳細の目次・欄をたたむ（2026-10-16 第2弾）。描き直しても効くよう、親でまとめて受ける */
  if($('viewToc')) $('viewToc').addEventListener('click',function(e){
    var b=e.target&&e.target.closest?e.target.closest('button'):null; if(!b) return;
    var all=b.getAttribute('data-vall');
    if(all){
      var secs=viewSecs_(), names=[];
      secs.forEach(function(s){ viewFoldSet_(s, all==='fold'); if(all==='fold') names.push(viewSecName_(s)); });
      foldSave_(names);
      return;
    }
    var s=document.querySelector('#viewBox .sec[data-vsec="'+b.getAttribute('data-vgo')+'"]'); if(!s) return;
    if(s.classList.contains('folded')) viewFoldToggle_(s);   /* たたんだ欄へ飛んだ時は開く */
    try{ s.scrollIntoView({behavior:'smooth', block:'start'}); }catch(err){ s.scrollIntoView(); }
  });
  if($('viewBox')){
    var vlbl=function(e){ var l=e.target&&e.target.closest?e.target.closest('.sec-lbl[role="button"]'):null;
      return (l&&l.parentNode&&$('viewBox').contains(l))?l.parentNode:null; };
    $('viewBox').addEventListener('click',function(e){ var s=vlbl(e); if(s) viewFoldToggle_(s); });
    $('viewBox').addEventListener('keydown',function(e){
      if(e.key!=='Enter'&&e.key!==' ') return;
      var s=vlbl(e); if(!s) return;
      e.preventDefault(); viewFoldToggle_(s);
    });
  }
  $('editBtn').addEventListener('click',function(){if(curResident)openEdit(curResident)});
  /* 認定期間が終わった方の「次の期間を今の介護度にする」（2026-12-02）。編集画面を開き、履歴の行を今の介護度の欄へ移すだけで保存はしない。
     保存を押すと、今までの今の介護度は「区分変更／更新認定（自動記録）」として履歴に残る（clhEntryFor_） */
  document.addEventListener('click',function(ev){
    var b=ev.target&&ev.target.closest?ev.target.closest('[data-clh-promote]'):null;
    if(!b||!curResident) return;
    var eb=$('editBtn'); if(!eb||eb.disabled) return;
    var due=clhNextDue_(curResident, todayISO()); if(!due) return;
    openEdit(curResident);
    clhPromoteInEdit_(due);
  });
  /* ★通常の印刷は必ず通常の見た目で刷る（a4-on の残留を構造的に封じる） */
  /* ★a4Off は【刷る直前】に呼ぶ。クリック時に呼ぶだけだと、取得を待っているあいだに
     「A4様式」を押された場合に body.a4-on が付いたままとなり、通常の印刷がA4様式の紙を出す
     （「通常の印刷は必ず通常の見た目で刷る」という既存の不変条件を壊さない）。a4Off は冪等 */
  /* ★薬効辞書（med_dict）が届くまで待ってから刷る（2026-09-24 本人決定 Q2）。待ちの後は従来どおり
     デイ利用日を待つ printWithDayUse へ渡す（待ちを2段に重ねるだけで、どちらの守りも外さない） */
  $('printBtn').addEventListener('click',function(){
    var who=a4CurId_();
    /* ★ボタン経路の印刷は mdPrintViaBtn_ を立てて刷る（⌘/Ctrl+P の見張りと見分けるため） */
    mdPrintGate_(function(){
      var r=curResident;
      return !!(r&&String(r.medsRegular||'').trim()&&medsFxOk_()&&!mdMap&&getDeviceRole()!=='field');
    },function(){
      var sc=$('sc-view');
      return who!==null&&who===a4CurId_()&&!!sc&&sc.classList.contains('on');
    },function(){
      printWithDayUse(curResident,a4CurId_,function(){
        a4Off(); mdPrintViaBtn_=true;
        try{ window.print(); } finally { mdPrintViaBtn_=false; }
      });
    });
  });
  $('a4Btn').addEventListener('click',a4Print);
  if($('wiBtn')) $('wiBtn').addEventListener('click',wiPrint);   /* その方らしさの紙（2026-10-17 第3弾） */
  /* 編集画面のスクロールに合わせて「今いる欄」のタブを光らせる（現在地の明示・HIG）。
     passive でスクロール性能を落とさず、1フレーム1回に間引く。
     タブが無い画面では markEditTab が即座に戻るので他画面には影響しない */
  var tabTick=false;
  window.addEventListener('scroll',function(){
    if(tabTick)return; tabTick=true;
    requestAnimationFrame(function(){ tabTick=false; try{markEditTab()}catch(e){} });
  },{passive:true});
  $('hospBtn').addEventListener('click',toggleHosp);
  $('editCancel').addEventListener('click',async function(){
    var lok=editLeaveOk_(); if(lok!==true){ if(!(await lok)) return; if(!$('sc-edit').classList.contains('on')) return; }   /* 未保存の変更があれば確かめる（2026-10-16）。画面の中の窓の答えを待ち、窓の間に編集画面を離れていた時は何もしない（画面の中の窓・2026-11-13・仮置き） */
    if(curResident)openResident(curResident.id);else showScreen('list')});
  $('saveBtn').addEventListener('click',saveResident);
  /* ── 一括編集（2026-08-08 追加）。既存のリスナーには一切触れない ── */
  $('bulkOpen').addEventListener('click',openBulk);
  $('bulkClose').addEventListener('click',closeBulk);
  $('bulkSave').addEventListener('click',saveBulk);
  $('bulkQ').addEventListener('input',applyBulkFilter);
  $('bulkOut').addEventListener('change',applyBulkFilter);
  /* セルごとではなく表全体に1つだけ付ける（138行×12列でも重くならない） */
  $('bulkScroll').addEventListener('input',onBulkInput);
  $('bulkScroll').addEventListener('change',onBulkInput);
  $('bulkTabs').addEventListener('click',function(e){
    var b=e.target.closest?e.target.closest('[data-bg]'):null;
    if(!b) return;
    bulkGroup=b.getAttribute('data-bg');
    renderBulk();          // 未保存の変更は bulkDirty に残っているので消えない
  });
  /* 背景のうす暗い部分を押したら閉じる（中身のクリックでは閉じない） */
  $('mBulk').addEventListener('click',function(e){ if(e.target===$('mBulk')) closeBulk(); });
  $('syncClose').addEventListener('click',closeSync);
  if($('medsAuditRun')) $('medsAuditRun').addEventListener('click',runMedsAudit);
  /* 薬剤名リンクは1箇所でまとめて受ける（行ごとに登録しない） */
  document.addEventListener('click',function(ev){
    var a = ev.target && ev.target.closest ? ev.target.closest('a.mlink') : null;
    if(!a) return;
    /* 新しいタブを開けた時だけリンクの既定の動きを止める（塞がれた時はリンクのまま KEGG の検索が開く） */
    if(openOkusuri(a.getAttribute('data-q'))) ev.preventDefault();
  });
  $('appsClose').addEventListener('click',closeApps);
  $('mApps').addEventListener('click',function(e){if(e.target===this)closeApps()});
  $('syncTest').addEventListener('click',testSync);
  $('syncSave').addEventListener('click',saveSyncCfg);
  $('mSync').addEventListener('click',function(e){if(e.target===this)closeSync()});
  // ── 端末用途ガード：現場タブレットはデータを一切読み込まずブロック表示 ──
  if(applyDeviceGuard()){
    setSync('現場端末','err');
    /* 現場端末は入居者マスタを読まないので接続先が要らない。「接続先が入っていません」の帯を出さない（2026-11-10 本人指示） */
    try{ if(window.SUCfgHint&&typeof window.SUCfgHint.quiet==='function') window.SUCfgHint.quiet(); }catch(e){ /* 案内の帯の失敗は止めない */ }
    /* 現場端末でも、前回残った履歴の段は消費しておく（残すと「戻る」が1回空振りする） */
    try{ if(history.state&&history.state.rmScr)history.back(); }catch(e){}
    return;
  }
  /* ログインの役割の確かめ（2026-10-29 代表者の決定・su-app-gate.js）。端末の用途の止めの後・名簿の控え（loadData）を読む前に確かめる。
     誕生日（?view=bday）を含む画面全体が対象。開けない時（現場のアカウント・ログインなし・確かめられない）は何も読まず、
     覆いの画面だけを出す。名簿の控えは消さない（事務所PCの控え）。部品が読めない時も開かない */
  rmGate_();
}
/* 確かめが通ったか（通るまでは名簿を読まない）。保存していない入力の判定は、ページを閉じる時の確かめ（beforeunload）と同じものに
   薬の変更候補の直し案を足したもの（反証レビューの指摘・読み込み直しで黙って捨てない） */
var rmGateOk_=false;
function rmGateDirty_(){
  if(devDirty_().length) return true;
  if(typeof yjSt!=='undefined'&&yjSt&&((yjSt.cur&&yjSt.cur.writing)||yjDirty_()||yjSt.docs.some(function(x){ return x.status==='unsure'; }))) return true;
  if(typeof yjpBusy!=='undefined'&&yjpBusy) return true;
  if(typeof mcCur!=='undefined'&&mcCur&&mcCur.edited) return true;
  return false;
}
function rmGate_(){
  if(!window.SUAppGate){
    document.body.textContent='';
    var gp=document.createElement('p'); gp.textContent='ログインを確かめる部品を読み込めませんでした。ページを読み込み直してください。';
    document.body.appendChild(gp);
    return;
  }
  window.SUAppGate.run('resident-master',{dirty:rmGateDirty_}).then(function(ok){ if(ok) rmStart_(); });
}
function rmStart_(){
  rmGateOk_=true;
  /* 接続先の無い事務所PCは、ログインだけで使えるかを確かめてから読み始める（2026-11-08・確かめは1回だけ） */
  rmLiveGate_(rmStartBody_);
}
function rmStartBody_(){
  loadData();
  /* ★前回開いていた方の詳細画面へ戻す（原則11）。復元順は「保存済みタブ・絞り込みの後」。
     次のどれかに当たれば開かない＝迷ったら一覧のままにする（開かない側へ倒す）:
     ・URLで画面が指定されている（?view=bday 等）… メニューの「🎂 誕生日一覧」を押したのに
       詳細画面が覆いかぶさると、誕生日表を出したつもりで入居者の詳細に着地する
     ・接続先が未設定 … 詳細は取得できないのでエラー画面に固定される（一覧はキャッシュで動く）
     ・名簿にその番号が居ない … 前回の別人・退去済みを開かない */
  /* ★再読み込み時、前回積んだ履歴段が残っていることがある（pushState の state は再読込後も残る）。
     二重に積まないよう、復元より【先】に旗を立てる（個人画面を復元するなら残った段をそのまま使う） */
  var _hadNavState=false;
  try{ if(history.state&&history.state.rmScr){ _hadNavState=true; _navPushed=true; } }catch(e){}
  var _urlView=(function(){try{return new URLSearchParams(location.search).get('view')}catch(e){return null}})();
  /* ★?view=pho&id=番号 は、写真つき一覧をその方のカードの位置で開く（フェイスシートの入口・2026-12-06・仮置き）。
     詳細画面は開かない（下の ?id= の口とは別）。番号は su-resident-hop.js と同じ形だけ受け、URL から外してメモリだけで渡す（RMPhoto.focusTo） */
  /* ★下の ?id= の口が数字の番号を URL から外すより【先】に読む（後で読むと数字の番号が消えていて送れない・反証レビュー 2026-12-06） */
  var _phoId=null;
  if(_urlView==='pho'){
    _phoId=(function(){try{var v=new URLSearchParams(location.search).get('id');return (v&&/^[0-9A-Za-z_-]{1,32}$/.test(v))?v:null}catch(e){return null}})();
    try{ var _pp=new URLSearchParams(location.search); if(_pp.get('id')!==null){ _pp.delete('id'); var _pq=_pp.toString();
         history.replaceState(history.state,'',location.pathname+(_pq?'?'+_pq:'')+location.hash); } }catch(e){}
    if(_phoId!==null && curView==='pho' && window.RMPhoto && RMPhoto.focusTo) RMPhoto.focusTo(_phoId);
  }
  /* ★?id=番号 で、その方の詳細画面を直接開く（2026-10-17 第3弾・管理者指示）。他のアプリやメモから1回で開くための口。
     ・受けるのは数字だけ。開いたら URL から id を外す（次の再読み込みは下の sessionStorage の控えで戻る＝従来どおり）
     ・名簿の控えに居なくても開く（初めての端末でも開けるように）。番号の確かめはサーバーが行い、無ければ詳細画面に失敗が出る
     ・現場端末はこの手前で止まっている（上の applyDeviceGuard）＝ここまで来ない */
  var _urlId=(function(){try{var v=new URLSearchParams(location.search).get('id');return (v&&/^\d{1,9}$/.test(v))?v:null}catch(e){return null}})();
  if(_urlId!==null){
    try{ var _p=new URLSearchParams(location.search); _p.delete('id'); var _q=_p.toString();
         history.replaceState(history.state,'',location.pathname+(_q?'?'+_q:'')+location.hash); }catch(e){}
  }
  var _openId=readOpenId();
  if(_urlId!==null && !_urlView && rmOn_()) openResident(_urlId);
  else if(!_urlView && rmOn_() && _openId!=null &&
     roster.some(function(r){return String(r.id)===String(_openId)})) openResident(_openId);
  /* 個人画面を復元しなかったのに段が残っている場合は消費する（一覧からの戻るを1回で出られるように） */
  if(_hadNavState&&$('sc-list').classList.contains('on')){ _navPushed=false; try{history.back();}catch(e){} }
}
document.addEventListener('DOMContentLoaded',init);
document.addEventListener('DOMContentLoaded',function(){ try{ rmResolveWho_(); }catch(e){} });
window.addEventListener('storage',function(e){ if(e.key===null || /^sb-[a-z0-9]+-auth-token$/.test(e.key||'')){ try{ rmResolveWho_(); }catch(e2){} } });
document.addEventListener('visibilitychange',function(){ if(!document.hidden){ try{ rmResolveWho_(); }catch(e){} } });
/* 収支の見通し（管理者だけ）も、開いた後にログインが変わったら確かめ直す。入口の確かめ（rmGate_）を通る前は何もしない（2026-12-25） */
window.addEventListener('storage',function(e){ if(rmGateOk_&&(e.key===null||/^sb-[a-z0-9]+-auth-token$/.test(e.key||''))){ try{ revGate_(true,true); }catch(e2){ rmNote_('収支の見通しの確かめ直し', e2); } } });
document.addEventListener('visibilitychange',function(){ if(rmGateOk_&&!document.hidden){ try{ revGate_(true); }catch(e){ rmNote_('収支の見通しの確かめ直し', e); } } });
/* 自費サービスの窓も、ログインが替わった時・画面に戻った時に確かめ直す（事務所・管理者でなくなったら中身を捨てる・通信で確かめられなかっただけの時はそのまま）（2026-12-26） */
function svcRecheck_(){ if(rmGateOk_&&!document.hidden&&typeof RmSvc!=='undefined'&&RmSvc&&RmSvc.refresh) RmSvc.refresh(); if(rmGateOk_&&!document.hidden&&typeof RmPaper!=='undefined'&&RmPaper&&RmPaper.refresh) RmPaper.refresh(); if(rmGateOk_&&!document.hidden&&typeof RmCert!=='undefined'&&RmCert&&RmCert.refresh) RmCert.refresh(); }   /* 書類の台帳・認定の申請も同じ条件で確かめ直す（2026-12-26・2026-12-30） */
window.addEventListener('storage',function(e){ if(e.key===null||/^sb-[a-z0-9]+-auth-token$/.test(e.key||'')) svcRecheck_(); });
document.addEventListener('visibilitychange',svcRecheck_);
