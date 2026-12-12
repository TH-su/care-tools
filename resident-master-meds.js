/* ═══════════ 薬効辞書（薬剤名→効能）2026-09-04 管理者指示 ═══════════
   「病歴・薬一覧」の効能列を出すための辞書。入居者ごとではなく【薬剤名をキーにした共有辞書】。
   ★薬効はAIの下書き。薬剤師（管理者）が確認して初めて「確認済み」に上げる。
     未確認のものは画面でも紙でも ＊ を付けて、確認済みと見分けられるようにする。
   ★辞書に個人情報は入れない（薬剤名と効能だけ）。誰が飲んでいるかは保存しない。
   ★保存先は入居者情報ブックの med_dict タブ（gas/med-dict.gs）。master シートには触れない。 */
var mdDict=null, mdMap=null, mdLoading=false, mdErr='', mdDirty=false, mdBusy='';
/* ★編集中の値は【メモリに持つ】。DOMだけに置くと、背景の取り直し（fullEnsure/mdEnsure）が
   終わった時の再描画で入力が黙って消える（2026-09-04 実測。AIの下書き155件が丸ごと消えた）。
   キーは薬剤名。保存に成功したら捨てる。 */
var mdEdits=Object.create(null);
/* 削除は保存を押すまで確定しない（誤って押しても取り消せるように、印だけ付けて残す） */
var mdDels=Object.create(null);
/* 手で足した薬（まだ辞書に無いもの）。処方に出てこない薬もここから入る */
var mdNew=[];
/* ★一覧から外す印（2026-09-08 管理者指示）。処方欄から拾っただけの行は辞書に実体が無く、
   行を消しても次に開くと処方から拾い直されて【戻ってくる】。消えたままにするには
   「この名前は一覧に出さない」という印をサーバーに残すしかない。
   ★非表示は消去ではない。効能と『確認済み』は残し、「非表示も表示」で戻せる。
   値は true=これから隠す / false=これから戻す（どちらも保存で確定する）。 */
var mdHides=Object.create(null);
var mdShowHidden=false;
/* ★薬剤名の付け替え（2026-09-08 管理者指示）。辞書のキーは薬剤名そのものなので、
   改名は【旧行を消して新行を作る】操作になる。保存を押すまで確定しない。
   キーは元の名前、値は新しい名前。 */
var mdRenames=Object.create(null);
/* いま画面に出す名前（改名が入力中ならそちら）。表示と判定は必ずこの1本を通す
   ——別々に書くと、改名した行の効能や確認済みが元の名前で拾われて食い違う */
function mdShownName(name){
  return Object.prototype.hasOwnProperty.call(mdRenames,name)?mdRenames[name]:name;
}
/* その名前が「いま一覧から外れている」か。保存前の印を、保存済みの状態より優先する */
function mdIsHidden(name, ent){
  if(Object.prototype.hasOwnProperty.call(mdHides,name)) return !!mdHides[name];
  return !!(ent&&ent.hidden);
}
var MD_ORDERS=['kana','count'];
var MD_ORDER_KEY='rmaster_md_order';
var mdOrder=(function(){
  try{ var v=localStorage.getItem(MD_ORDER_KEY); return MD_ORDERS.indexOf(v)>=0?v:'kana'; }
  catch(e){ return 'kana'; }
})();
function setMdOrder(o){
  mdOrder=MD_ORDERS.indexOf(o)>=0?o:'kana';
  try{ localStorage.setItem(MD_ORDER_KEY,mdOrder); }catch(e){}
  paintShBars(); renderRoster();
}

/* 辞書のキー。★サーバーの _mdKey（gas/med-dict.gs）と【同じ規則】にすること。
   食い違うと、画面で引けているのに保存だけ別のキーで入り、次に開くと空に見える。
   ★2026-09-24: 規則の本体は meds-effect-dict.js（MedsEffect.key）へ移した。
     詳細画面・フェイスシート・A3・この辞書タブの保存キーが【同じ1本】を通るようにするため
     （ここに写しを残すと、表示のキーと保存のキーがいつか割れる）。 */
/* 部品が読み込めているか（古い版がキャッシュに残っていると resolveLines が無い）。
   ★無い時は薬効辞書を使う機能を止める（キーの規則を推測で補わない）。 */
function medsFxOk_(){
  return typeof MedsEffect!=='undefined' && typeof MedsEffect.resolveLines==='function'
    && typeof MedsEffect.key==='function' && typeof MedsEffect.drugName==='function';
}
var MEDS_FX_NG='薬効辞書の部品（meds-effect-dict.js）が古いか読み込めていません。ページを再読み込みしてください';
var MEDS_FX_STALE_NOTE='薬効辞書の部品が古いため効能欄を省略しています（再読み込みしてください）';
/* ＊の凡例。詳細画面・A3・フェイスシートで同じ文言にする（＊の意味は「未確認」の1つだけ・2026-09-24 本人了承） */
/* 支援経過（自由記載）の長さの上限（2026-12-08・値は仮置き）。1人の記録（dataJson）は1セル（5万字）に入るため */
var SFREE_MAX=5000;
var MEDS_MARK_NOTE='＊＝薬剤師が未確認の効能';
/* 詳細画面（全項目を印刷）の紙で、上の凡例の代わりに出す文（2026-12-08 本人指示・文言はそのまま） */
var MEDS_MARK_PRINT_NOTE='＊ 最新情報はお薬手帳等を確認してください';
function mdKey(s){ return MedsEffect.key(s); }

/* 内服の1行から薬剤名を取り出す。「エゼミチブ錠10mg 1錠分1 朝食後」→「エゼミチブ錠」
   ★用量は落として同じ薬をまとめる（12mg と 24mg で辞書が2行に割れるのを防ぐ）。
     落とすのは【末尾の数字＋単位】だけ。先頭や途中の数字は薬の名前の一部（例: FK配合散）。
   ★区切りは半角スペースだけでなく【：（コロン）】でも切る（2026-09-08 管理者指示）。
     処方欄には「〇〇錠60mg：1日2回」のようにスペースを入れず用法を続ける書き方が実在し、
     スペースだけで切っていた頃は【行全体が薬剤名】になって効能が永久に引けなかった。
     本番実測（在籍32名・内服248行）: この変更で切り出しが変わる行は7種類。
     引けていたのに引けなくなる行は【0】で、効能の出る行は 233→236 に増える。
     ★半角コロンも入れるのは、全角と半角が混在して打たれるため（どちらか一方だと取りこぼす）。
   ★メーカー名の「」『』は落とす（2026-09-08 管理者指示「メーカー名は不要」）。
     本番実測: 効能が引ける行は 236/248 のまま変わらず、辞書側の
     「〇〇錠10mg「YD」」形の行12件が0名になって整理できるようになる。
   ★★用量は【落としたまま】にする。残すと辞書のキーが用量ごとに割れ、本番実測で
     効能が引ける行が 236→42 に激減した（辞書150件がほぼ用量なしで作られているため）。
     同じ薬の効能は用量が違っても同じなので、割ると薬剤師の確認対象だけが増える
     （148→173種類・22件が用量ちがいで2行以上に分裂）。
     用量は【内服列の表示】に残す（medSplit_ が薬剤名＋用量を出す）。
   ★規則の本体は meds-effect-dict.js の MedsEffect.drugName（2026-09-24 移設・中身は1文字も変えていない）。 */
function mdDrugName(line){ return MedsEffect.drugName(line); }   /* 本体は meds-effect-dict.js（2026-09-24 移設） */
/* 用法・服薬時点の始まりを見分ける形。「1錠分1 朝食後」「1日2回」「週に一回」など。
   ★ここに挙げるのは【実データに出てくる形】だけにする。広げすぎると薬剤名の途中で切れる。
     本番実測（在籍32名・内服248行）で 237行が分けられ、残り11行は用法の記載が無いもの
     （医療機関名・「なし」・用量だけの行）。 */
var MED_USE_RE=/(?:[0-9０-９]+(?:[.．][0-9０-９]+)?\s*(?:錠|包|カプセル|cap|ｇ|g|mL|ml|枚|袋|吸入)?\s*分\s*[0-9０-９]|[0-9０-９]+\s*日\s*[0-9０-９]+\s*(?:回|吸入)|[0-9０-９]+\s*回\s*[0-9０-９]|週に|隔日|朝昼夕食後|朝夕食後|朝昼食後|朝食後|夕食後|昼食後|毎食後|就寝前|起床時|食間|食前|頓用|痛い時|発熱時|不眠時|便秘時)/;
/* 内服の1行を「薬剤名＋用量」と「服薬時点」に分ける（2026-09-08 管理者指示）。
   ★効能を引くキー（mdDrugName）とは【別物】。あちらは薬の同一性、こちらは紙の見せ方。
     一本化しようとすると、どちらかが必ず壊れる——用法の形で切ると効能が引ける行が
     236→222 に減る（実測）ので、キーは従来どおり最初の空白／コロンで切る。
   ★用法の形が見つからない行は【分けない】。無理に切ると薬剤名の途中で切れる。 */
function medSplit_(line){
  var t=mdKey(String(line==null?'':line).replace(/[「『][^」』]*[」』]/g,''));
  if(!t) return {name:'', use:''};
  var m=MED_USE_RE.exec(t);
  if(!m) return {name:t, use:''};
  return {name:mdKey(t.slice(0,m.index).replace(/[ ：:]+$/,'')), use:mdKey(t.slice(m.index))};
}
/* 内服欄（複数行）から薬剤名の配列を返す。順番は原文のまま＝効能列が内服の行と揃う */
function mdNamesOf(medText){
  return String(medText==null?'':medText).split(/\r?\n/).map(mdDrugName);
}

/* ═══════════ 与薬チェック（care-log）へ服薬の時間帯を送る（2026-09-27 代表指示）═══════════
   服薬の時間帯（朝・昼・夕・眠前）は定期薬（medsRegular・1行1剤の自由記述）の用法に書いてある。
   看護師が care-log で手で設定する代わりに、ここで読み取って care-log の med_slots へ送る。
   ★読み取るのは【時間帯だけ】。処方の文面は1文字も書き換えない・構造化して保存しない
     （マスタの定期薬は自由文のまま。care-log へ送るのは slots と、新しく作る時だけ定型の note）。
   ★薬剤名は返さない・送らない・端末に残さない・console に出さない。
   ★判定できない行は推測で埋めない。人が小窓で確かめ、「確認済み」を付けた人だけ送る。
   ★★care-log は med_slots の時間帯に毎日自動で「済」を入れる（0015）。誤って時間帯を【付ける】方向が最も重い。
     そのため【許可リスト方式】にする（2026-09-27 チーフのレビュー3巡目）: 用法の部分から既知の部品
     （用量・分N・1日N回・N回・服薬時点の語・区切り）だけを取り除き、残りが空の時だけ 'ok'。
     1文字でも残れば 'review'（否定・注記・条件・曜日・期間など、禁止語を並べる方式では必ず抜けが出るため）。
     頓用の語が行のどこかにあれば 'prn'（数えない）。時間帯の語が1つも無ければ 'unknown'。
   ★メーカー名の「」『』は判定の前に除かない。用法の部分に「」や記号が残れば review になる。 */
var MED_SLOT_KEYS=['morning','noon','evening','bedtime'];
var MED_SLOT_LBL={morning:'朝',noon:'昼',evening:'夕',bedtime:'眠前'};
/* 頓用の印（行のどこかにあれば時間帯に数えない）。prn は英字の語としてだけ見る（大文字小文字・全角は問わない） */
var MED_PRN_RE=/頓|屯|とんぷく|適宜|必要時|痛時|痛い時|痛む時|発熱時|熱発時|便秘時|不眠時|不穏時|発作時|嘔気時|吐き気時|掻痒時|かゆい時|かゆみ時|咳嗽時|咳の時|めまい時|下痢時|興奮時|(?:^|[^A-Za-z])prn(?![A-Za-z])/i;
/* 「なし」等だけの行は薬の行として数えない（読み取れない行にしない） */
var MED_NONE_RE=/^(?:なし|無し|ナシ|特になし|特に無し|[-－ー―—・])$/;
/* 既知の部品。服薬時点の語は長い順（前から最長一致）。朝・昼・夕の1字は、次が区切り・既知の部品・行末の時だけ */
var MED_SLOT_TOK=[
  ['朝昼夕食後',['morning','noon','evening']], ['朝夕食後',['morning','evening']], ['朝昼食後',['morning','noon']],
  ['昼夕食後',['noon','evening']], ['毎食後',['morning','noon','evening']], ['毎食前',['morning','noon','evening']],
  ['朝食直後',['morning']], ['朝食後',['morning']], ['朝食前',['morning']], ['昼食後',['noon']], ['昼食前',['noon']],
  ['夕食後',['evening']], ['夕食前',['evening']], ['就寝前',['bedtime']], ['就眠前',['bedtime']], ['寝る前',['bedtime']],
  ['眠前',['bedtime']], ['起床時',['morning']]
];
var MED_SLOT_ONE={'朝':'morning','昼':'noon','夕':'evening'};
var MED_DOSE_RE=/^(?:\d+(?:\.\d+)?|\.\d+) ?(?:錠|包|カプセル|cap|mg|μg|µg|mcg|g|mL|ml|滴|枚|本|単位|袋)/i;
var MED_FREQ_RE=/^(?:分 ?\d+|\d+ ?日 ?\d+ ?回|\d+ ?回)/;
var MED_SEP_RE=/^[ 、,，\/／・]+/;
/* 全角の英数字と小数点だけを半角へ（カタカナ等には触れない＝半角カナの「ﾀ」は残り review になる） */
function medAlnumHalf_(s){
  return String(s==null?'':s).replace(/[０-９Ａ-Ｚａ-ｚ．]/g,function(c){ return String.fromCharCode(c.charCodeAt(0)-0xFEE0); });
}
/* 「時」「とき」で終わる条件（眠れない時・便秘の時・イライラ時・〜のとき）は頓用。
   数字の直後の「時」（20時・八時）と、服薬時点の語（起床時・就寝時・食時・食事時・同時）・臨時（臨時の定期薬は頓用ではない
   → 残りの文字で review になり、人が確かめる）は除く */
function medPrnWhen_(t){
  var re=/(時|とき)(?=$|[\s、，,。・\/／)）\]］】])/g, m;
  while((m=re.exec(t))){
    var pre=t.slice(0,m.index);
    if(!pre) continue;
    if(m[1]==='時'&&/[0-9０-９一二三四五六七八九十〇零]\s*$/.test(pre)) continue;   /* 20時・八時は時刻 */
    if(/(?:起床|就寝|就眠|食|食事|同|臨)$/.test(pre)) continue;
    return true;
  }
  return false;
}
/* 先頭が既知の部品か（区切りを含む）。朝・昼・夕の1字の「次」の判定に使う */
function medTokHead_(s){
  if(!s||MED_SEP_RE.test(s)||MED_DOSE_RE.test(s)||MED_FREQ_RE.test(s)||MED_SLOT_ONE[s.charAt(0)]) return true;
  for(var k=0;k<MED_SLOT_TOK.length;k++) if(s.indexOf(MED_SLOT_TOK[k][0])===0) return true;
  return false;
}
/* 用法の部分 → {slots, rest}。rest=true は既知の部品で説明できない文字が残った（＝review） */
function medUseParse_(u){
  var s=medAlnumHalf_(u), got={}, m;
  while(s.length){
    if((m=MED_SEP_RE.exec(s))||(m=MED_DOSE_RE.exec(s))||(m=MED_FREQ_RE.exec(s))){ s=s.slice(m[0].length); continue; }
    var hit=null;
    for(var k=0;k<MED_SLOT_TOK.length;k++) if(s.indexOf(MED_SLOT_TOK[k][0])===0){ hit=MED_SLOT_TOK[k]; break; }
    if(hit){ hit[1].forEach(function(x){ got[x]=true; }); s=s.slice(hit[0].length); continue; }
    var c=s.charAt(0);
    if(MED_SLOT_ONE[c]&&medTokHead_(s.slice(1))){ got[MED_SLOT_ONE[c]]=true; s=s.slice(1); continue; }
    return {slots:[], rest:true};
  }
  return {slots:MED_SLOT_KEYS.filter(function(k){ return !!got[k]; }), rest:false};
}
/* 1行ずつの判定。use は【用法の部分】で、判定と、画面で要確認の行を見せる時に使う（薬剤名は持たない）。
   用法の部分の始まり＝ MED_USE_RE（medSplit_ と同じ形・ただし「」を除かずに探す）の位置と、
   補助の「最初の空白／コロンの後ろ」の位置の【早い方】。用法の前に書かれた注記（「〇〇錠 夕は中止 1錠分1 朝食後」）
   も判定に入れるため。MED_USE_RE が語の途中（「朝食前」の「食前」）から始まった時は、直前の朝・昼・夕・毎を含める。 */
function medSlotRows_(medsRegular){
  var out=[];
  String(medsRegular==null?'':medsRegular).split(/\r\n|\r|\n/).forEach(function(raw){
    var t=mdKey(raw);
    if(!t||MED_NONE_RE.test(t)) return;
    var st=-1, m=MED_USE_RE.exec(t);
    if(m){ st=m.index; while(st>0&&/[朝昼夕毎]/.test(t.charAt(st-1))) st--; }
    var sp=/[ ：:]/.exec(t);
    if(sp&&(st<0||sp.index+1<st)) st=sp.index+1;
    var use=st>=0?mdKey(t.slice(st)):'';
    var sl=[], stt;
    if(MED_PRN_RE.test(medAlnumHalf_(t))||medPrnWhen_(t)) stt='prn';
    else {
      var p=medUseParse_(use);
      if(p.rest) stt='review';
      else { sl=p.slots; stt=sl.length?'ok':'unknown'; }
    }
    out.push({slots:sl, status:stt, use:use});
  });
  return out;
}
/* 定期薬の全文 → {slots:[…], lines:[{slots,status}], unknownCount, reviewCount}。DOM に触れない純関数。
   slots は 'ok' の行の和集合（MED_SLOT_KEYS の順）。lines は空行と「なし」行を除いた行ごと・薬剤名は含めない。
   status: 'ok'／'prn'（頓用・数えない）／'unknown'（時間帯の語が無い）／'review'（既知の部品以外が残った） */
function medSlotsFromText(medsRegular){
  var rows=medSlotRows_(medsRegular), u={}, unk=0, rev=0;
  var lines=rows.map(function(r){
    if(r.status==='unknown') unk++;
    if(r.status==='review') rev++;
    r.slots.forEach(function(k){ u[k]=true; });
    return {slots:r.slots.slice(), status:r.status};
  });
  return {slots:MED_SLOT_KEYS.filter(function(k){ return !!u[k]; }), lines:lines, unknownCount:unk, reviewCount:rev};
}

/* ── 小窓 ──
   msRows: 在籍者ごとの {sid, room, name, bad, auto, sel, unk, rev}（メモリだけ。localStorage に置かない）
     unk＝読み取れない行・rev＝要確認の行の【用法の部分】だけ（薬剤名は持たない）
   msRemote: care-log の現在 {source_id: {rid, cur:{id,rev,slots}|null}}（null＝未取得）
   msGen: 取り直しの世代。閉じた・取り直した後に遅れて届いた応答は捨てる */
var msRows=null, msRemote=null, msAuthSt=null, msGen=0, msBusy=false, msMsg='';
function msToday_(){
  var d=new Date();
  return d.getFullYear()+'-'+('0'+(d.getMonth()+1)).slice(-2)+'-'+('0'+d.getDate()).slice(-2);
}
function msSelArr_(row){ return MED_SLOT_KEYS.filter(function(k){ return !!row.sel[k]; }); }
function msCanon_(a){ a=Array.isArray(a)?a:[]; return MED_SLOT_KEYS.filter(function(k){ return a.indexOf(k)>=0; }); }
function msSlotsLbl_(a){ var x=msCanon_(a); return x.length?x.map(function(k){ return MED_SLOT_LBL[k]; }).join('・'):'なし'; }
/* 'bad'＝マスタを読めなかった／'na'＝care-log 未取得／'unreg'＝care-log に居ない／'same'／'diff' */
function msDiff_(row){
  if(row.bad) return 'bad';
  if(!msRemote) return 'na';
  var c=msRemote[row.sid];
  if(!c||c.rid==null) return 'unreg';
  var want=msSelArr_(row).join(','), have=c.cur?msCanon_(c.cur.slots).join(','):'';
  return want===have?'same':'diff';
}
/* care-log の今の設定から【減る】時間帯（誤って消すと与薬チェックの対象から黙って外れる）。未取得・未設定なら空 */
function msDrop_(row){
  if(row.bad||!msRemote) return [];
  var c=msRemote[row.sid];
  if(!c||!c.cur) return [];
  return msCanon_(c.cur.slots).filter(function(k){ return !row.sel[k]; });
}
function msWarnN_(row){ return row.unk.length+row.rev.length; }
/* ★人の確認の強制（2026-09-27 レビュー3巡目）: 要確認・読み取れない行が1つでもある方は、
   職員がその行の時間帯を見て「確認済み」を付けない限り送らない（okd はメモリだけ・閉じたら消える） */
function msHold_(row){ return msWarnN_(row)>0&&!row.okd; }
function msSendable_(row){ return msDiff_(row)==='diff'&&!msHold_(row); }
/* supabase-js と su-auth.js は押された時に初めて読み込む（入居者マスタの起動を重くしない）。
   写しの部品（su-master-shadow.js）が読み込み中なら、その完了を待つ（2重に読み込まない） */
function msAuthLoad_(){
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
function msOpen_(){
  if(getDeviceRole()==='field') return;
  if(!fullMap){ toast('病歴・薬を取得し終えてから押してください'); return; }
  if(!medsFxOk_()){ toast(MEDS_FX_NG); return; }
  msRows=shBase().map(function(r){
    var rec=fullOf(r), sid=String(r.id==null?'':r.id).trim();
    var row={sid:sid, room:String(r.room||''), name:String(r.name||''), bad:!rec||!sid, auto:[], sel:{}, unk:[], rev:[], okd:false};
    if(row.bad) return row;
    var p=medSlotsFromText(rec.medsRegular);
    row.auto=p.slots;
    p.slots.forEach(function(k){ row.sel[k]=true; });
    var lr=medSlotRows_(rec.medsRegular);
    row.unk=lr.filter(function(x){ return x.status==='unknown'; }).map(function(x){ return x.use; });
    row.rev=lr.filter(function(x){ return x.status==='review'; }).map(function(x){ return x.use; });
    return row;
  });
  msMsg=''; msBusy=false;
  $('mMedSlots').classList.add('on'); navEnter();
  msPaint_();
  try{ $('mMedSlotsH').focus(); }catch(e){}
  msLoadRemote_();
}
function msClose_(){
  if(msBusy) return false;
  msGen++; msRows=null; msRemote=null; msAuthSt=null; msMsg='';
  $('mMedSlots').classList.remove('on');
  if($('sc-list').classList.contains('on')) navLeave();
  try{ if($('histMedSlots')&&$('histMedSlots').offsetParent) $('histMedSlots').focus(); }catch(e){}
  return true;
}
/* care-log の今の設定を読む。ログインしていない・事務所/管理者でない時は読まない・送らない */
function msLoadRemote_(){
  var gen=++msGen;
  msRemote=null; msAuthSt={loading:true, ok:false, msg:'care-log の今の設定を確かめています…'};
  msPaint_();
  var st0=null;
  msAuthLoad_().then(function(){ return window.SUAuth.check(); }).then(function(st){
    if(gen!==msGen) return null;
    st0=st;
    var S=window.SUAuth.STATUS;
    if(!st||st.status!==S.OK){ msAuthSt={ok:false, login:true, msg:msAuthMsg_(st)}; return null; }
    if(st.role!=='office'&&st.role!=='admin'){
      msAuthSt={ok:false, login:true, msg:'いまのアカウント（'+(st.roleLabel||st.role||'')+'）では送れません。事務所・管理者の Google アカウントでログインし直してください。'};
      return null;
    }
    var sb=window.SUAuth.client(), ids=[];
    msRows.forEach(function(r){ if(!r.bad&&ids.indexOf(r.sid)<0) ids.push(r.sid); });
    if(!ids.length) return {};
    return sb.from('residents').select('id,source_id').in('source_id', ids).then(function(r){
      if(r.error) throw r.error;
      var map={}, byRid={}, rids=[];
      (r.data||[]).forEach(function(x){
        var o={rid:x.id, cur:null}; map[String(x.source_id)]=o; byRid[x.id]=o; rids.push(x.id);
      });
      if(!rids.length) return map;
      return sb.from('med_slots').select('id,resident_id,slots,rev').in('resident_id', rids).is('deleted_at', null)
        .then(function(r2){
          if(r2.error) throw r2.error;
          (r2.data||[]).forEach(function(x){
            var o=byRid[x.resident_id]; if(o) o.cur={id:x.id, rev:x.rev, slots:Array.isArray(x.slots)?x.slots:[]};
          });
          return map;
        });
    });
  }).then(function(map){
    if(gen!==msGen||!map) return;
    msRemote=map;
    msAuthSt={ok:true, msg:'care-log に'+((st0&&st0.roleLabel)||'')+'としてログインしています。'};
  }).catch(function(){
    if(gen!==msGen) return;
    msAuthSt={ok:false, msg:'care-log の今の設定を読めませんでした（通信・権限）。「もう一度確かめる」を押してください。'};
  }).then(function(){ if(gen===msGen) msPaint_(); });
}
function msAuthMsg_(st){
  var S=window.SUAuth.STATUS, s=st&&st.status;
  if(s===S.SIGNED_OUT) return 'care-log へ送るには、事務所・管理者の Google アカウントでログインしてください。';
  if(s===S.DENIED) return 'このアカウントは「使える人」に登録されていないか、止められています。管理者に確かめてください。';
  if(s===S.MFA_ENROLL||s===S.MFA_VERIFY) return '管理者の2段階認証（6桁）がまだです。ログイン画面で済ませてください。';
  return 'ログインの状態を確かめられませんでした'+(st&&st.message?'（'+st.message+'）':'')+'。';
}
function msRowHtml_(row,i){
  var d=msDiff_(row), c=msRemote?msRemote[row.sid]:null, cur, df;
  var ck=row.bad ? '<span class="w-empty">取得できず</span>'
    : MED_SLOT_KEYS.map(function(k){
        return '<label class="ms-ck"><input type="checkbox" data-k="'+k+'"'+(row.sel[k]?' checked':'')+
          ' aria-label="'+esc(row.name+' '+MED_SLOT_LBL[k])+'">'+MED_SLOT_LBL[k]+'</label>';
      }).join('');
  /* 用法の部分だけを並べる（薬剤名は出さない）。用法の部分が取れない行は「読み取れません」と書く
     （「記載なし」と書くと、処方欄に用法が無いと誤って案内する） */
  function lst(a){ return '<ul class="ms-unkl">'+a.map(function(u){
    return '<li>'+(u?esc(u):'（用法を読み取れません）')+'</li>'; }).join('')+'</ul>'; }
  var unk=(row.rev.length?'<span class="ms-unkmark">⚠ 確認が必要な行 '+row.rev.length+'</span>'+lst(row.rev):'')+
    (row.unk.length?'<span class="ms-unkmark">⚠ 読み取れない行 '+row.unk.length+'</span>'+lst(row.unk):'')+
    (msWarnN_(row)?'<label class="ms-ck ms-okd"><input type="checkbox" data-k="okd"'+(row.okd?' checked':'')+
      ' aria-label="'+esc(row.name+' 時間帯を確認済み')+'">確認済み</label>':'');
  if(row.bad) cur='—';
  else if(!msRemote) cur=(msAuthSt&&msAuthSt.loading)?'確かめています…':'—';
  else if(!c||c.rid==null) cur='care-log に未登録';
  else if(!c.cur) cur='未設定';
  else cur=esc(msSlotsLbl_(c.cur.slots));
  df=msDfHtml_(row, d);
  return '<tr data-i="'+i+'"'+(msWarnN_(row)?' class="ms-unk"':'')+'>'+
    '<td>'+esc(row.room)+'</td><td class="ms-nm">'+esc(row.name)+'</td>'+
    '<td>'+ck+'</td><td>'+unk+'</td><td class="ms-cur">'+cur+'</td>'+
    '<td class="ms-df'+(d==='diff'?' diff':'')+'">'+df+'</td></tr>';
}
/* 差分の欄。care-log の今から減る時間帯は赤字の「▲ 減る: 夕」で必ず出す（色だけにしない） */
function msDfHtml_(row, d){
  var h = d==='diff' ? '● 変更あり' : d==='same' ? '変更なし' : d==='unreg' ? '送れません' : '—';
  var dr=d==='diff'?msDrop_(row):[];
  if(dr.length) h+='<br><span class="ms-drop">▲ 減る: '+esc(dr.map(function(k){ return MED_SLOT_LBL[k]; }).join('・'))+'</span>';
  if(d==='diff'&&msHold_(row)) h+='<br><span class="ms-hold">□ 確認済みにするまで送りません</span>';
  return h;
}
function msSumText_(){
  if(!msRows) return '';
  var n=0, diff=0, unk=0, unreg=0, bad=0, hold=0;
  msRows.forEach(function(r){
    var d=msDiff_(r); n++;
    if(d==='diff') diff++; if(d==='unreg') unreg++; if(d==='bad') bad++;
    if(msWarnN_(r)) unk++;
    if(msHold_(r)&&!r.bad) hold++;
  });
  return '在籍 '+n+'名　／　変更あり '+(msRemote?diff+'名':'—')+'　／　要確認の方 '+unk+'名（うち確認済みでない方 '+hold+'名）'+
    (unreg?'　／　care-log に未登録 '+unreg+'名（送れません）':'')+
    (bad?'　／　定期薬を取得できなかった方 '+bad+'名（送りません）':'');
}
function msPaintFoot_(){
  var diff=msRows&&msRemote ? msRows.filter(msSendable_).length : 0;
  $('msSum').textContent=msSumText_();
  $('msMsg').textContent=msMsg;
  $('msSend').disabled=msBusy||!(msAuthSt&&msAuthSt.ok)||!diff;
  $('msSend').textContent='📤 送る'+(diff?'（'+diff+'名）':'');
  $('msClose').disabled=msBusy;
  $('msRecheck').disabled=msBusy||!!(msAuthSt&&msAuthSt.loading);
}
function msPaint_(){
  if(!msRows) return;
  var a=$('msAuth'), st=msAuthSt||{};
  a.className='ms-auth'+(st.ok||st.loading?'':' ng');
  a.innerHTML=esc(st.msg||'')+(st.login
    ? '　<a href="login.html?next=resident-master.html" target="_blank" rel="noopener">ログイン画面を開く（別のタブ）</a>'+
      '<br>ログインしたら、この小窓の「🔄 もう一度確かめる」を押してください。'
    : '');
  $('msScroll').innerHTML='<table class="ms-tbl"><thead><tr><th>居室</th><th>氏名</th><th>時間帯（定期薬から）</th>'+
    '<th>確認が必要な行・読み取れない行</th><th>care-log の今</th><th>差分</th></tr></thead><tbody id="msBody">'+
    msRows.map(msRowHtml_).join('')+'</tbody></table>';
  msPaintFoot_();
}
/* チェックを直した時は、その行の差分だけ描き直す（表ごと描き直すとフォーカスが外れる） */
function msOnCheck_(ev){
  var el=ev.target;
  if(!el||el.type!=='checkbox'||!msRows) return;
  var tr=el.closest('tr'), i=tr?+tr.getAttribute('data-i'):-1, row=msRows[i];
  if(!row||row.bad) return;
  var k=el.getAttribute('data-k');
  if(k==='okd') row.okd=!!el.checked;
  else if(MED_SLOT_LBL[k]) row.sel[k]=!!el.checked;
  var d=msDiff_(row), cell=tr.querySelector('.ms-df');
  if(cell){
    cell.innerHTML=msDfHtml_(row, d);
    cell.classList.toggle('diff', d==='diff');
  }
  msPaintFoot_();
}
/* 送る。差分のある人だけ。無ければ insert（client_key・定型 note 付き）、あれば読んだ rev と一致する時だけ update。
   ★update は slots だけ（note は看護師・事務所のメモなので上書きしない）。edited_by は null を明示
     （前にこの行を触った職員が、今回の変更の記入者として残らないように）。
   ★rev が合わない・権限が無い（0行）・23505（他の端末が先に作った）は上書きせず、取り直して見せる */
async function msSend_(){
  if(msBusy||!msRows||!msRemote||!msAuthSt||!msAuthSt.ok) return;
  var tg=msRows.filter(msSendable_);
  var held=msRows.filter(function(r){ return msDiff_(r)==='diff'&&msHold_(r); }).length;
  if(!tg.length){ msMsg='送る変更はありません。'+(held?'（確認済みでない要確認の方 '+held+'名は送りません）':''); msPaintFoot_(); return; }
  var sameN=msRows.filter(function(r){ return msDiff_(r)==='same'; }).length;
  var drop=tg.filter(function(r){ return msDrop_(r).length; });
  var clr=drop.filter(function(r){ return !msSelArr_(r).length; }).length;
  var q=tg.length+'名の服薬の時間帯を care-log へ送ります。';
  if(held) q+='\n・確認済みでない要確認の方 '+held+'名は送りません。';
  if(drop.length) q+='\n・時間帯が減る方が '+drop.length+'名います（そのうち全部なしになる方 '+clr+'名）。';
  var g0=msGen, rm0=msRemote, dg0=devGen;
  if(!(await SUDialog.confirm(q+'\n送りますか？'))) return;
  if(g0!==msGen||rm0!==msRemote||msBusy||dg0!==devGen) return;   /* 窓の間に閉じた・読み直した・端末の用途が変わった時は送らない（画面の中の窓・2026-11-13・仮置き） */
  var sb=window.SUAuth.client(), stamp=String(Date.now()), note='入居者マスタの定期薬から（'+msToday_()+'）';
  var sent=0, fail=0, conflict=0, done=0, remote=msRemote;
  msBusy=true; msMsg='送っています… 0 / '+tg.length; msPaintFoot_();
  var seq=Promise.resolve();
  tg.forEach(function(row){
    seq=seq.then(function(){
      var c=remote[row.sid], slots=msSelArr_(row), p;
      if(c.cur){
        p=sb.from('med_slots').update({slots:slots, edited_by:null})
          .eq('id', c.cur.id).eq('rev', c.cur.rev).is('deleted_at', null).select('id,rev');
      }else{
        p=sb.from('med_slots').insert({resident_id:c.rid, slots:slots, note:note,
          client_key:'rmaster:'+row.sid+':'+stamp, edited_by:null}).select('id,rev');
      }
      return Promise.resolve(p).then(function(r){
        if(r&&r.error){ if(r.error.code==='23505') conflict++; else fail++; return; }
        if(!r||!r.data||!r.data.length){ conflict++; return; }   /* 0行＝rev 不一致か権限なし */
        sent++;
      }, function(){ fail++; }).then(function(){
        done++; msMsg='送っています… '+done+' / '+tg.length; msPaintFoot_();
      });
    });
  });
  seq.then(function(){
    msBusy=false;
    msMsg='送った '+sent+'名・変更なし '+sameN+'名・失敗 '+(fail+conflict)+'名'+
      (held?'・確認待ち '+held+'名（送っていません）':'')+
      (conflict?'\n※うち '+conflict+'名は反映できませんでした（他の端末で先に変更されたか、権限がありません）。最新を取り直して表示しています。確かめてから、もう一度送ってください。':'')+
      (fail?'\n※送れなかった方は、通信を確かめてからもう一度送ってください。':'');
    toast('送った '+sent+'名・失敗 '+(fail+conflict)+'名');
    msLoadRemote_();
  });
}
/* ★2026-09-24: 取得の本体を Promise を返す mdLoad_ に分けた。詳細画面の印刷は辞書の到着を
   【待ってから】刷る（本人決定 Q2）ので、進行中の取得に相乗りして結果を待てる形が要る。
   retry=true は読み取りの通常のやり直し（apiGetRetry）を使う＝印刷の待ちから呼ぶ時。
   ★進行中の取得がやり直し無しで失敗した時、retry=true の呼び出し側はやり直し付きで取り直す
     （背景の取得が1回落ちただけで「読み込めませんでした」を出さない）。 */
/* ★mdGen は取得の世代。端末が現場用に切り替わった時（applyDeviceGuard）に進め、それより前に出した
   取得の応答は【捨てる】。捨てないと、控えを消した後に遅れて届いた応答が mdMap を埋め直す（2026-09-24 レビュー指摘）。 */
var mdPromise=null, mdPromiseRetry=false, mdGen=0;
function mdLoad_(force, retry){
  if(mdPromise){
    if(!retry||mdPromiseRetry) return mdPromise;
    return mdPromise.catch(function(){ return mdLoad_(false,true); });
  }
  if(mdDict&&!force) return Promise.resolve(mdDict);
  /* ★現場端末では取りに行かない。薬剤情報は現場に出さない（SAFE_FIELDS に medsRegular が無い） */
  if(getDeviceRole()==='field') return Promise.reject(new Error('FIELD'));
  if(!medsFxOk_()){ mdErr=MEDS_FX_NG; paintShBars(); return Promise.reject(new Error(MEDS_FX_NG)); }
  if(!CFG.url){ mdErr='入居者マスタの接続先が入っていません。接続設定の「入居者マスタ・フェイスシート」にURLと合言葉を入れてください（画面下の「☁️ 同期設定」からも入れられます）'; paintShBars(); return Promise.reject(new Error('NO_URL')); }
  mdLoading=true; mdErr=''; paintShBars();
  mdPromiseRetry=!!retry;
  var gen=mdGen;
  var p=(retry?apiGetRetry:apiGet)({action:'getMedDict'},30000).then(function(d){
    if(gen!==mdGen) return;          /* 世代が変わった後の応答は使わない */
    /* ★0件は正常（まだ1件も登録していない）。空とエラーを混同しない */
    var rows=(d&&d.rows)||[];
    mdDict=rows; mdMap=Object.create(null);
    for(var i=0;i<rows.length;i++){ var k=mdKey(rows[i].name); if(k) mdMap[k]=rows[i]; }
  }).catch(function(e){
    /* ★parseJson は応答の error を【例外】に変える（.then には来ない）。ここで見分ける。
       ★GASが古い版だと「不明なaction」。何度押しても直らないので、原因が分かる文言にする。
         この画面以外は従来どおり動く＝先に画面を配っても壊れない（multi-device-sync 原則7）。 */
    if(gen!==mdGen) return;
    var m=String((e&&e.message)||e||'');
    mdErr = /不明なaction/.test(m)
      ? ('薬効辞書はまだ使えません。'+RM_SRV_OLD)
      : ('薬効辞書を取得できませんでした'+(m?('：'+rmErrWords_(e,'薬効辞書の取得')):''));
  })
    .then(function(){
      /* 世代が変わっていたら状態には一切触れない（mdLoading/mdPromise は applyDeviceGuard が戻し済み） */
      if(gen!==mdGen) throw new Error('STALE');
      mdLoading=false; mdPromise=null; paintShBars();
      if(curView==='md'||curView==='hist'){ renderRoster(); if(curView==='hist') fitHistSheet(); }
      mdPatchView_();
      if(!mdMap) throw new Error(mdErr||'薬効辞書を取得できませんでした');
      return mdDict;
    });
  mdPromise=p;
  return p;
}
function mdEnsure(force){
  if(mdLoading) return;
  if(mdDict&&!force) return;
  mdLoad_(force,false).catch(function(){ /* 理由は mdErr に入っている（画面に出す） */ });
}
/* 一覧に出す薬剤名を集める。
   ★母集団は【辞書の全行】∪【いまの処方に出てくる薬】∪【この画面で手で足した薬】。
     処方だけを見ていた頃は、管理者が手で足した薬や、処方から消えた薬が一覧から消え、
     編集も削除もできなかった（＝薬でないものを消す手段が無かった）。
   ★人数は処方から数える。辞書にしか無い薬は0名（それ自体は正常）。 */
/* withHidden=true なら非表示のものも含めて返す（重複判定・改名の衝突判定はこちらを使う。
   見えている行だけで判定すると、隠れている同名の行と衝突して保存が落ちる） */
function mdCollect(withHidden){
  var base=shBase(), cnt=Object.create(null), all=Object.create(null);
  base.forEach(function(r){
    var rec=fullOf(r); if(!rec) return;
    var seen=Object.create(null);
    mdNamesOf(rec.medsRegular).forEach(function(n){
      if(!n||seen[n]) return; seen[n]=1;
      cnt[n]=(cnt[n]||0)+1; all[n]=1;
    });
  });
  if(mdDict) for(var i=0;i<mdDict.length;i++){ var k0=mdKey(mdDict[i].name); if(k0) all[k0]=1; }
  for(var j=0;j<mdNew.length;j++){ var k1=mdKey(mdNew[j]); if(k1) all[k1]=1; }
  var out=[];
  for(var k in all) if(Object.prototype.hasOwnProperty.call(all,k)){
    /* ★非表示の行は既定では出さない。「非表示も表示」を押した時だけ出す（戻せる形を残す） */
    /* ★一覧から外すのは【もう保存されている非表示】だけ。押したばかりの印で行を消すと、
       打ち消し線も「戻す」ボタンも見えないまま消え、押し間違いをその場で直せない
       （削除の印は打ち消し線で残るのに、非表示だけ挙動が違った・2026-09-08 レビュー M-6）。 */
    var ent0=(mdMap&&mdMap[k])||null;
    if(!withHidden && !mdShowHidden && ent0 && ent0.hidden && mdIsHidden(k,ent0)) continue;
    out.push({name:k, n:cnt[k]||0});
  }
  if(mdOrder==='count')
    out.sort(function(a,b){ return (b.n-a.n) || String(a.name).localeCompare(String(b.name),'ja'); });
  else
    out.sort(function(a,b){ return String(a.name).localeCompare(String(b.name),'ja'); });
  return out;
}
function mdHtml(){
  if(!fullMap) return '<div class="sh-sheet" id="mdSheet"><div class="loading">'+
    esc(shLoadNote()||'処方を取得しています…')+'</div></div>';
  /* ★照合キーの規則は部品（meds-effect-dict.js）にある。古い版・読めない時は編集させない
     （キーを推測で作って保存すると、辞書の行が割れる） */
  if(!medsFxOk_()) return '<div class="sh-sheet" id="mdSheet"><div class="loading">'+esc(MEDS_FX_NG)+'</div></div>';
  var drugs=mdCollect();
  var known=0, ai=0, shown=0;
  /* ★通し番号は【紙に出る行】で数える。配列の添字を使うと、非表示や削除予定を
     印刷CSSで消した紙が 1,2,5,6… と欠番になる（2026-09-08 レビュー M-7）。 */
  var no=0;
  var body=drugs.map(function(d){
    var e=(mdMap&&mdMap[d.name])||null;
    var eff=e?String(e.effect||''):'';
    var ok=!!(e&&e.ok);
    /* ★編集中の値があれば必ずそちらを出す（再描画で入力を捨てない） */
    if(Object.prototype.hasOwnProperty.call(mdEdits,d.name)){
      eff=String(mdEdits[d.name].effect||''); ok=!!mdEdits[d.name].ok;
    }
    /* ★脚注の件数は【紙に出る行】で数える。削除予定は紙に出ないので数えない
       （数えると「153種類」と書いてあるのに150行しか無い紙になる） */
    var hid=mdIsHidden(d.name,e);
    var gone=!!mdDels[d.name] || hid;
    if(!gone){ shown++; no++; if(eff){ known++; if(!ok) ai++; } }
    /* ★消す／隠すと決めた行では、改名の入力も元の名前に戻して見せる。
       入力欄は disabled で触れないのに新しい名前が出ていると、保存で
       「名前も変わる」と読めてしまう（保存では送らない＝表示と一致させる）。 */
    var nm=gone?d.name:mdShownName(d.name);
    var renamed=(!gone && nm!==d.name);
    /* 状態欄。消す・隠すが決まっている行は、効能の状態より【そちらを先に】見せる */
    var unhide=(Object.prototype.hasOwnProperty.call(mdHides,d.name)&&!mdHides[d.name]);
    /* ★色だけで意味を伝えない（介護現場要件4）。入力欄の色と title は
       タッチ端末では読めないので、状態の欄に文字で「旧 → 新」を出す。 */
    var badge = mdDels[d.name] ? '<span class="mdbadge ai">削除予定</span>'
              : hid ? ('<span class="mdbadge ai">'+
                       (Object.prototype.hasOwnProperty.call(mdHides,d.name)?'非表示にする':'非表示')+'</span>')
              : unhide ? '<span class="mdbadge ai">一覧に戻す</span>'
              : renamed ? ('<span class="mdbadge ai">名前を直す</span><span class="mdren-note">'+
                           esc(d.name)+' → '+esc(nm)+'</span>')
              : (eff?('<span class="mdbadge '+(ok?'ok':'ai')+'">'+(ok?'確認済み':'AI下書き')+'</span>'):'');
    return '<tr data-md="'+esc(d.name)+'"'+(gone?' class="mdgone"':'')+'>'+
      '<td class="mdc">'+(gone?'':String(no))+'</td>'+
      /* ★薬剤名も直せる（2026-09-08 管理者指示）。辞書のキーそのものなので、
         保存時に「旧を消して新を作る」に変換する。人数>0 の行は保存前に確認を出す。 */
      '<td><input class="mdn'+(renamed?' mdren':'')+'" type="text" value="'+esc(nm)+'" maxlength="60" '+
        (gone?'disabled ':'')+'aria-label="薬剤名（'+esc(d.name)+'）"'+
        (renamed?(' title="'+esc(d.name)+' → '+esc(nm)+'（保存で確定）"'):'')+'></td>'+
      '<td class="mdc">'+d.n+'</td>'+
      '<td><input class="mde" type="text" value="'+esc(eff)+'" maxlength="40" '+
        (gone?'disabled ':'')+'aria-label="'+esc(d.name)+' の効能"></td>'+
      '<td class="mdok mdd"><label><input type="checkbox" '+(ok?'checked':'')+(gone?' disabled':'')+
        ' aria-label="'+esc(d.name)+' を確認済みにする"></label></td>'+
      '<td class="mdc">'+badge+'</td>'+
      '<td class="mdc">'+esc(e?(e.at||''):'')+'</td>'+
      '<td class="mdc mdd"><button type="button" class="mddel" data-del="'+esc(d.name)+'">'+
        (gone?'戻す':'削除')+'</button></td>'+
    '</tr>';
  }).join('');
  return '<div class="sh-sheet" id="mdSheet">'+
    '<div class="sh-hd"><div class="st1">薬効辞書</div></div>'+
    '<div class="md-lead">薬剤名と効能の辞書です。効能は「病歴・薬一覧」の効能列に出ます。'+
    '<br><b>「AIで下書き」で入る効能は薬剤師の確認を経ていません。</b>確認したら「確認済み」に印を付けてください。'+
    '未確認のものは一覧と紙で末尾に ＊ が付きます。'+
    '<br><b>薬剤名も効能も、この画面で直せます。</b>直したら「保存」を押してください。'+
    '<br>薬でないものは「削除」を押して保存すると一覧から消えます（押した時点では消えず、保存で確定します）。'+
    'いまの処方に出ている名前は処方欄から拾っているので、辞書の行を消しても戻ってきます。'+
    'そのため<b>「一覧に出さない」印を付けて隠します</b>（効能と「確認済み」は消えません）。'+
    '隠したものは上の「非表示も表示」で見えるようになり、「戻す」で戻せます。'+
    '新しい薬は「＋ 薬を足す」から追加できます。'+
    '<br>人数はいまの処方に出てくる方の数です（0名＝手で足した薬・処方から外れた薬）。'+
    '用量は落として同じ薬をまとめています（例: 12mg と 24mg は同じ1行）。</div>'+
    '<table class="mdtbl"><colgroup>'+
      '<col style="width:4%"><col style="width:28%"><col style="width:6%"><col style="width:24%">'+
      '<col class="mdd" style="width:7%"><col style="width:10%"><col style="width:11%">'+
      '<col class="mdd" style="width:10%"></colgroup>'+
    '<thead><tr><th>No</th><th>薬剤名</th><th>人数</th><th>効能</th><th class="mdd">確認済み</th>'+
      '<th>状態</th><th>更新日</th><th class="mdd">削除</th></tr></thead>'+
    '<tbody>'+body+'</tbody></table>'+
    '<div class="sh-ft">'+shown+'種類　／　効能あり '+known+'　／　うちAI下書き '+ai+
      (Object.keys(mdDels).length?('　／　削除予定 '+Object.keys(mdDels).length):'')+
      (mdPendCount_('hide')?('　／　非表示にする '+mdPendCount_('hide')):'')+
      (mdPendCount_('show')?('　／　戻す '+mdPendCount_('show')):'')+
      (mdPendCount_('ren')?('　／　名前を直す '+mdPendCount_('ren')):'')+
      (mdHiddenTotal_()?('　／　非表示 '+mdHiddenTotal_()+'件'):'')+
      '　／　'+(mdOrder==='count'?'使用人数順':'五十音順')+'　／　印刷日 '+esc(shStamp())+'</div>'+
  '</div>';
}
/* 保存待ちの件数。★脚注と塗り分けで同じ関数を通す（別々に数えると表示だけずれる） */
function mdPendCount_(kind){
  var n=0, k;
  if(kind==='ren'){ for(k in mdRenames) if(Object.prototype.hasOwnProperty.call(mdRenames,k)) n++; return n; }
  for(k in mdHides) if(Object.prototype.hasOwnProperty.call(mdHides,k)){
    if(kind==='hide'? mdHides[k] : !mdHides[k]) n++;
  }
  return n;
}
/* いま実際に隠れている件数（保存済み＋保存待ちの印を織り込む） */
function mdHiddenTotal_(){
  if(!mdDict) return 0;
  var seen=Object.create(null), n=0, i, k;
  for(i=0;i<mdDict.length;i++){
    k=mdKey(mdDict[i].name); if(!k||seen[k]) continue; seen[k]=1;
    if(mdIsHidden(k,mdDict[i])) n++;
  }
  /* 辞書にまだ無い名前を隠した場合（処方から拾った行）もここで数える */
  for(k in mdHides) if(Object.prototype.hasOwnProperty.call(mdHides,k) && mdHides[k] && !seen[k]) n++;
  return n;
}
/* 画面の入力を拾う（保存とAIの両方で使う） */
function mdRead(){
  var out=[], box=$('mdSheet'); if(!box) return out;
  Array.prototype.forEach.call(box.querySelectorAll('tr[data-md]'),function(tr){
    var name=tr.getAttribute('data-md');
    var inp=tr.querySelector('input.mde'), ck=tr.querySelector('.mdok input');
    var v={name:name, effect:inp?inp.value.trim():'', ok:!!(ck&&ck.checked)};
    /* ★メモリの編集を優先。描き直しの直後は DOM が古い値に戻っていることがある */
    if(Object.prototype.hasOwnProperty.call(mdEdits,name)){
      v.effect=String(mdEdits[name].effect||''); v.ok=!!mdEdits[name].ok;
    }
    /* 改名も同じ理由でメモリを正とする（DOM だけ見ると再描画で消える） */
    v.newName=mdShownName(name);
    out.push(v);
  });
  return out;
}
/* 1行ぶんの編集をメモリへ写す（再描画に耐えるように） */
function mdRemember(tr){
  if(!tr) return;
  var name=tr.getAttribute('data-md'); if(!name) return;
  var inp=tr.querySelector('input.mde'), ck=tr.querySelector('.mdok input');
  mdEdits[name]={effect:inp?inp.value.trim():'', ok:!!(ck&&ck.checked)};
  /* ★薬剤名の付け替え。元と同じ（空白のゆれを含む）なら「変更なし」に戻す
     ——戻さないと、触っただけの行が保存対象に残り、旧行の削除と新行の作成が空振りする */
  var nin=tr.querySelector('input.mdn');
  if(nin){
    var nv=mdKey(nin.value);
    if(nv===''||nv===name) delete mdRenames[name];
    else mdRenames[name]=nv;
  }
}
/* ★数え直して決める。「名前を直して元に戻した」だけの行で未保存が立ち続けると、
   保存しても「変更がありません」なのに離脱確認だけ出る（2026-09-08 レビュー L-3）。 */
function mdMarkDirty(tr){ mdRemember(tr); mdRecalcDirty_(); }
/* 薬を手で足す。★辞書に既にある名前は足さない（同じ行が2つできると、どちらが正か分からなくなる） */
async function mdAddDrug(){
  if(curView!=='md') return;
  /* ★辞書が取れていない間は足さない。mdMap が null だと重複判定が必ず素通りし、
     サーバーに既にある薬を「無い」と見なして上書きする＝他端末の効能と『確認済み』を
     黙って潰す（原則4・multi-device-sync 原則3）。 */
  if(!mdDict){ toast('薬効辞書を取得できていないため、追加できません',false); return; }
  /* 入力は画面の中の窓（SUDialog.prompt）で聞く。答えを待つ間に端末の用途（世代 mdGen）・表示・辞書が変わったら、何もしない（2026-11-14 第6段 RM-01） */
  var gen=mdGen, d0=mdDict;
  function same_(){ return gen===mdGen && curView==='md' && mdDict===d0 && !!mdDict; }
  var raw=await SUDialog.prompt('足す薬剤名を入れてください（用量は付けても構いません。末尾の用量は自動で外します）');
  if(!same_()) return;
  if(raw==null) return;
  var name=mdDrugName(raw);
  if(!name){ toast('薬剤名が読み取れませんでした',false); return; }
  /* ★重複判定は【いま一覧に出ている集合】で行う。辞書だけを見ていると、処方から拾って
     一覧に並んでいる薬を「無い」と見なして足し、入力途中の値ごと上書きする */
  /* ★隠れているものも含めて見る。見えている行だけで判定すると、非表示にした薬を
     足し直せてしまい、足したのに一覧へ出てこない（非表示の印が効いたまま） */
  var cur=mdCollect(true), dup=false;
  for(var ci=0;ci<cur.length;ci++) if(cur[ci].name===name){ dup=true; break; }
  if(dup){
    var ent0=(mdMap&&mdMap[name])||null;
    toast(mdIsHidden(name,ent0)
      ? ('「'+name+'」は既にありますが、いまは非表示です。「👁 非表示も表示」から戻せます')
      : ('「'+name+'」は既に一覧にあります'), !mdIsHidden(name,ent0));
    return;
  }
  var eff=await SUDialog.prompt('「'+name+'」の効能（8文字以内が目安・後から直せます）','');
  if(!same_()) return;
  if(eff==null) return;
  mdNew.push(name);
  mdEdits[name]={effect:String(eff||'').trim().slice(0,40), ok:false};   /* 入力欄と同じ上限 */
  mdDirty=true; if($('mdSave')) $('mdSave').disabled=false;
  renderRoster();
  toast('「'+name+'」を足しました。内容を確かめてから「保存」を押してください');
}
/* 「削除」を押した時の動き（2026-09-08 管理者指示で意味を1つに揃えた）。
   ★押した時点では何も消さない（保存で確定する＝押し間違いを戻せる）。
   ★意味は【この名前を一覧から消す】。実現の仕方だけが行の出どころで変わる:
       ①この画面で足したばかり     → 足したこと自体を取り消す（サーバーには何も無い）
       ②処方に出ている名前         → 辞書の行を消しても処方から拾い直されて戻るので、
                                     「一覧に出さない」印を付ける（効能と確認済みは残す）
       ③辞書にしか無い（人数0）    → 辞書の行を消す
     以前は②で「まだ辞書に入っていないので消すものがありません」と断って【消せなかった】。
     一覧から消したいのに消せない＝道具として使えないので、②を非表示で実現する。 */
function mdToggleDel(name){
  if(!name) return;
  /* ★辞書が取れていないと「辞書にあるか」を判定できず、行を消すべき所を非表示にするなど
     取り違える。追加・保存と同じく、取れていない間は触らせない（レビュー L-9） */
  if(!mdDict){ toast('薬効辞書を取得できていないため、いま消せません',false); return; }
  /* 既に印が付いていれば外す（削除・非表示のどちらでも「戻す」で戻る） */
  if(mdDels[name]){ delete mdDels[name]; mdRecalcDirty_(); renderRoster(); return; }
  var ent=(mdMap&&mdMap[name])||null;
  if(Object.prototype.hasOwnProperty.call(mdHides,name)){
    delete mdHides[name]; mdRecalcDirty_(); renderRoster(); return;
  }
  if(ent&&ent.hidden){                       /* 保存済みの非表示を戻す */
    mdHides[name]=false; mdRecalcDirty_(); renderRoster();
    toast('「'+name+'」を一覧に戻します。「保存」を押すと確定します');
    return;
  }
  /* ① 足したばかりの薬 */
  var ni=mdNew.indexOf(name);
  if(ni>=0){
    mdNew.splice(ni,1); delete mdEdits[name]; delete mdRenames[name];
    mdRecalcDirty_(); renderRoster();
    toast('「'+name+'」の追加を取り消しました');
    return;
  }
  /* ② 処方に出ている名前は、辞書の行を消しても戻ってくる → 非表示にする */
  if(mdInRx_(name)){
    mdHides[name]=true; mdRecalcDirty_(); renderRoster();
    toast('「'+name+'」を一覧から外します（処方欄には残ります）。「保存」を押すと確定します');
    return;
  }
  /* ③ 辞書にしか無い行は、行そのものを消す */
  if(ent){ mdDels[name]=1; mdRecalcDirty_(); renderRoster(); return; }
  /* ここに来るのは辞書にも処方にも無い名前＝起こらないはずだが、黙って何もしない画面にしない */
  toast('「'+name+'」は辞書にも処方にも見つかりませんでした',false);
}
/* いまの処方にその薬剤名が出てくるか（＝辞書から消しても一覧に戻ってくるか） */
function mdInRx_(name){
  var list=mdCollect(true);
  for(var i=0;i<list.length;i++) if(list[i].name===name) return list[i].n>0;
  return false;
}
/* 保存できた後の後片づけ。★1本にまとめておく。3箇所に散らしていると、
   保存待ちの種類を1つ足すたびにどれかで消し忘れ、次の保存に古い指示が混ざる。 */
function mdClearPending_(){
  mdDirty=false;
  mdEdits=Object.create(null); mdDels=Object.create(null);
  mdHides=Object.create(null); mdRenames=Object.create(null);
  mdNew=[];
}
/* L-9: 印や編集を全部取り消したら未保存ではなくなる。数え直さないと離脱確認が出続ける */
function mdRecalcDirty_(){
  mdDirty = Object.keys(mdDels).length>0 || Object.keys(mdEdits).length>0
         || Object.keys(mdHides).length>0 || Object.keys(mdRenames).length>0;
  if($('mdSave')) $('mdSave').disabled=!mdDirty;
  paintShBars();
}
/* 改名を送れる形に整える。送ってよければ [{from,to,rowIndexOfMdRead}]、
   送ってはいけない理由があれば {error:'…'} を返す。
   ★止める理由を【保存を押した後】にまとめて見るのは、途中まで書いてから落ちるのを避けるため。
     1件でも駄目なら1文字も送らない（一括編集の savePartial と同じ作法）。 */
function mdRenamePlan_(rows){
  var plan=[], i, k;
  var skip=Object.create(null);          /* 消す・隠す行の改名は送らない（画面でも元に戻して見せている） */
  for(k in mdDels) if(Object.prototype.hasOwnProperty.call(mdDels,k)) skip[k]=1;
  for(k in mdHides) if(Object.prototype.hasOwnProperty.call(mdHides,k) && mdHides[k]) skip[k]=1;
  /* 最終的な名前の集合を作る。★非表示の行も含める（見えていない同名と衝突すると
     旧行を消して新行を作った瞬間に、隠れていた行が別の効能で復活する） */
  var all=mdCollect(true), fin=Object.create(null), src=Object.create(null);
  for(i=0;i<all.length;i++){
    var nm=all[i].name;
    var to=(Object.prototype.hasOwnProperty.call(mdRenames,nm)&&!skip[nm])?mdRenames[nm]:nm;
    if(fin[to]) return {error:'「'+to+'」が2つになります（'+src[to]+' と '+nm+'）。'+
                              '別の名前にするか、どちらかを削除してください'};
    fin[to]=1; src[to]=nm;
  }
  for(k in mdRenames) if(Object.prototype.hasOwnProperty.call(mdRenames,k)){
    if(skip[k]) continue;
    var v=mdKey(mdRenames[k]);
    if(v===''||v===k) continue;
    var row=null;
    for(i=0;i<rows.length;i++) if(rows[i].name===k){ row=rows[i]; break; }
    plan.push({from:k, to:v, effect:row?row.effect:'', ok:row?row.ok:false});
  }
  return {plan:plan};
}
/* ★改名は【旧行を消して新行を作る】＝丸ごと置き換えなので、「変わった行だけ送る」保護が効かない。
   表を開いている間に薬剤師が別端末でその薬の効能や『確認済み』を直していると、それを消す。
   送る直前に1回だけ取り直し、対象の行が開いた時と違っていたら【1文字も書かずに】人へ見せる
   （一括編集の家族欄 bulkFamGuard_ と同じ作法・2026-09-08 レビュー M-4）。
   ★取り直せない時は止めない（現場を止めない）。 */
function mdRenameGuard_(ren){
  if(!ren||!ren.length) return Promise.resolve(null);
  return apiGet({action:'getMedDict'},30000).then(function(d){
    var rows=(d&&d.rows)||[];
    if(!rows.length) return null;
    var sv=Object.create(null), i;
    for(i=0;i<rows.length;i++){ var k=mdKey(rows[i].name); if(k) sv[k]=rows[i]; }
    var moved=[];
    for(i=0;i<ren.length;i++){
      var mine=(mdMap&&mdMap[ren[i].from])||null, now=sv[ren[i].from]||null;
      if(!mine&&!now) continue;
      if(!mine||!now){ moved.push(ren[i].from); continue; }
      if(String(mine.effect||'')!==String(now.effect||'') || !!mine.ok!==!!now.ok ||
         !!mine.hidden!==!!now.hidden) moved.push(ren[i].from);
    }
    return moved.length?{moved:moved, rows:rows}:null;
  }).catch(function(){ return null; });
}
/* 保存。★効能が空の行は送らない（サーバー側でも弾くが、二重の歯止め）。
   空を送って既存の効能を潰さない＝原則4の空上書き保護。 */
async function mdSave(){
  /* ★保存の応答も取得と同じ世代（mdGen）で捨てる。保存の途中で端末が現場用に切り替わると
     （applyDeviceGuard が mdDict・mdMap を消して世代を進める）、遅れて届いた応答が mdDict・mdMap を
     埋め直し、表を描き直していた。世代が変わった後の応答では【何もしない】（ボタンも戻さない・案内も出さない。
     現場用には薬効辞書のタブが無い）。取り直しによる突き合わせも現場では取りに行かない（2026-10-06） */
  var gen=mdGen;
  /* ★同上。取れていない状態で保存すると、サーバー側の効能と『確認済み』を空の表示で潰す */
  if(!mdDict){ toast('薬効辞書を取得できていないため、保存できません',false); return; }
  /* ★送るのは【実際に変えた行】だけ。表示中の全行を送ると、他端末（薬剤師）が付けた
     「確認済み」と直した文言を、こちらの古い表示で黙って上書きする（原則4・
     multi-device-sync 原則3「独立フィールドを丸ごと上書きに同居させない」）。
     変更していない行の更新日まで今日に書き換わり、いつ何が戻ったのか追えなくなる。 */
  var all=mdRead();
  var rp=mdRenamePlan_(all);
  if(rp.error){ toast(rp.error,false); return; }
  var ren=rp.plan, renFrom=Object.create(null), ri;
  for(ri=0;ri<ren.length;ri++) renFrom[ren[ri].from]=ren[ri].to;
  /* ★処方に出ている薬の名前を変えると、その方たちの効能が引けなくなる（引くキーは処方欄の
     薬剤名なので、辞書だけ名前を変えても対応が切れる）。黙って切らずに、影響を数えて確認する。 */
  var warn=[], cntAll=mdCollect(true);
  for(ri=0;ri<ren.length;ri++){
    for(var ci=0;ci<cntAll.length;ci++)
      if(cntAll[ci].name===ren[ri].from && cntAll[ci].n>0){
        warn.push('・'+ren[ri].from+' → '+ren[ri].to+'（'+cntAll[ci].n+'名の処方に出ています）');
        break;
      }
  }
  /* ★用量が付いたままの名前は、処方欄からは【永久に引けない】辞書行になる
     （引く時に末尾の用量を落としてから突き合わせるため）。保存前に知らせる（レビュー L-7）。 */
  var dz=[];
  for(ri=0;ri<ren.length;ri++)
    if(mdDrugName(ren[ri].to)!==ren[ri].to)
      dz.push('・'+ren[ri].to+' →（引く時は「'+mdDrugName(ren[ri].to)+'」になります）');
  if(dz.length && !(await SUDialog.confirm('次の名前には用量が付いています。\n\n'+dz.join('\n')+
      '\n\n効能は【末尾の用量を落とした名前】で引くので、このままだと処方欄と結び付きません。\n'+
      '用量を外した名前にすることをおすすめします。\n\nこのまま進めますか？'))) return;
  if(warn.length && !(await SUDialog.confirm('次の薬は、いまの処方に出ている名前です。\n\n'+warn.join('\n')+
      '\n\n名前を変えると、次の2つが起きます。\n'+
      '1. この方たちの「病歴・薬一覧」の効能列が【空になります】\n'+
      '　（効能は処方欄の薬剤名で引いているためです）\n'+
      '2. 元の名前の行は【一覧に残ります】\n'+
      '　（処方欄から拾っているので、辞書の行を消しても戻ってきます）\n'+
      '　消したい場合は、保存したあと元の名前の行で「削除」も押してください\n\n'+
      '処方欄の書き方そのものを直したい場合は、その方の詳細画面で内服の行を直してください。\n\n'+
      'このまま名前を変えますか？'))) return;
  if(gen!==mdGen||!mdDict) return;   /* 窓の間に端末の用途が変わった（世代が進んだ）時は送らない（画面の中の窓・2026-11-13・仮置き） */

  var items=all.filter(function(x){
    if(mdDels[x.name]) return false;                      /* 消す行は下で del として送る */
    if(renFrom[x.name]) return false;                     /* 改名する行は下で「旧を消して新を作る」 */
    if(x.effect==='') return false;                       /* 空は送らない（空上書き保護） */
    var cur=(mdMap&&mdMap[x.name])||null;
    if(!cur) return true;                                  /* 新しい薬は送る */
    return String(cur.effect||'')!==x.effect || !!cur.ok!==x.ok;   /* 変わった行だけ */
  });
  /* 削除の印が付いた行は del:true で送る（サーバーはその行だけを消す） */
  var dels=[];
  for(var dn in mdDels) if(Object.prototype.hasOwnProperty.call(mdDels,dn)){
    if(mdMap&&mdMap[dn]) dels.push({name:dn, del:true});   /* 辞書に無い行は送る必要がない */
  }
  /* 一覧から外す／戻す印。★辞書に行が無い名前でもサーバーは印だけの行を作る（それが要点） */
  var hides=[];
  for(var hn in mdHides) if(Object.prototype.hasOwnProperty.call(mdHides,hn)){
    var was=!!((mdMap&&mdMap[hn])||{}).hidden;
    if(was===!!mdHides[hn]) continue;                      /* 既にその状態なら送らない */
    hides.push({name:hn, hide:!!mdHides[hn]});
  }
  /* 改名は【旧を消す→新を作る】の2件に開く。★効能が空でも新しい行は作りたいので、
     効能が空の時は del だけを送る（サーバーは効能が空の set を書かない＝空上書き保護） */
  /* ★順番が命。旧の削除と新の作成を1組ずつ交互に積むと、名前が数珠つなぎ（A→B・B→C）や
     入れ替え（A↔B）になった時に【書いた直後の行を次の削除が殺す】。実測で2行が1行になり、
     薬剤師が付けた『確認済み』が失われた（2026-09-08 レビュー H-1）。
     必ず【消す指示を全部先に、書く指示を全部あとに】積む。サーバー側にも
     「この保存で書いた行は消さない」歯止めを置いてあるが、順番で直すのが本筋。 */
  var renItems=[];
  for(ri=0;ri<ren.length;ri++)
    if(mdMap&&mdMap[ren[ri].from]) renItems.push({name:ren[ri].from, del:true});
  for(ri=0;ri<ren.length;ri++)
    if(ren[ri].effect!=='') renItems.push({name:ren[ri].to, effect:ren[ri].effect, ok:ren[ri].ok});
  items=items.concat(dels).concat(hides).concat(renItems);
  if(!items.length){ toast('変更がありません（変えた行・消す行・隠す行だけを保存します）'); return; }
  if(!CFG.url){ toast('入居者マスタの接続先が入っていません。接続設定の「入居者マスタ・フェイスシート」にURLと合言葉を入れてください（画面下の「☁️ 同期設定」からも入れられます）',false); return; }
  if($('mdSave')) $('mdSave').disabled=true;
  mdBusy='保存しています…'; paintShBars();
  mdRenameGuard_(ren).then(function(gd){
  if(gen!==mdGen) return;   /* ★世代が変わった後の応答は使わない（送りもしない） */
  if(gd){
    mdBusy=''; if($('mdSave')) $('mdSave').disabled=false;
    /* 取り直した内容を画面へ反映して、人が見比べてから送り直せるようにする（未保存の変更は残す） */
    mdDict=gd.rows; mdMap=Object.create(null);
    for(var qi=0;qi<gd.rows.length;qi++){ var qk=mdKey(gd.rows[qi].name); if(qk) mdMap[qk]=gd.rows[qi]; }
    renderRoster(); paintShBars();
    SUDialog.alert('保存を中止しました（1文字も書いていません）。\n\n'+
      '表を開いてから、他の端末で次の薬が変わっています（'+gd.moved.length+'件）。\n'+
      gd.moved.map(function(x){ return '・'+x; }).join('\n')+'\n\n'+
      '名前を変える操作は、その行を【丸ごと置き換えます】。このまま送ると相手の変更が消えます。\n'+
      '最新の内容を表に反映しました。見比べてから、もう一度「保存」を押してください。');
    return;
  }
  /* src は送らない。★サーバー側が「指定が無ければ既存の由来を保つ」ようにしてある
     （2026-09-08 レビュー L-6 まで 'ai' で埋めていて、人が直した行も ai に戻っていた）。 */
  apiPost({action:'setMedDict', items:items.map(function(x){
    if(x.del) return {name:x.name, del:true};
    if(typeof x.hide==='boolean') return {name:x.name, hide:x.hide};
    return {name:x.name, effect:x.effect, ok:x.ok};
  })},60000).then(function(d){
    if(gen!==mdGen) return;   /* ★世代が変わった後の応答は使わない（控えの破棄・取り直しもしない） */
    if(d&&d.error) throw new Error(d.error);
    /* ★古い版のGASは hide を知らない。知らないキーは「効能が空」の枝に落ちて【何も書かず】
       {ok:true, added:0, updated:0, deleted:0} を返す。そのまま成功にすると、消えたと信じた行が
       次に開いた時に戻ってくる（無言の取りこぼし・multi-device-sync 原則7）。
       送ったのに件数が返らない時は【失敗として扱い、印を残す】（2026-09-08 レビュー H-2）。 */
    if(hides.length && !((d&&d.hidden)||(d&&d.shown)))
      throw new Error('一覧から外す指示が反映されませんでした。'+
                      '管理者に連絡してください（薬効辞書の Google の受け口の更新が必要です）');
    /* 保存できたので編集メモリ・削除の印・手入力の控えは捨てる */
    mdClearPending_();
    toast('保存しました（追加'+((d&&d.added)||0)+'・更新'+((d&&d.updated)||0)+
          '・削除'+((d&&d.deleted)||0)+
          ((d&&d.hidden)?('・非表示'+d.hidden):'')+((d&&d.shown)?('・戻し'+d.shown):'')+'）');
    /* 保存できた後も辞書を取り直す（更新日・他端末の変更を画面へ反映するため）。
       ★§13（失敗表示でも書かれていることがある）への備えは下の catch 側。 */
    mdBusy=''; mdEnsure(true);
  }).catch(function(e){
    if(gen!==mdGen) return;   /* ★世代が変わった後は取り直さない（現場端末で辞書を取りに行かない） */
    mdBusy='';
    /* ★失敗しても「1文字も書かれていない」と決めつけない（契約 §13）。必ず取り直してから
       文言を決める。辞書は同じ内容を送っても同じ結果になる（冪等）ので、取り直して
       入っていれば成功として扱う。 */
    /* ★削除も数える。数えないと【削除だけの保存】が want===0 になり、実際は消えていても
       「保存できませんでした」と出る（契約 §13 の取り直し確認が削除にだけ効かない状態だった）。 */
    var sent={}, gone={}, hid={};
    items.forEach(function(x){
      if(x.del) gone[x.name]=1;
      else if(typeof x.hide==='boolean') hid[x.name]=x.hide;
      else sent[x.name]=x.effect;
    });
    var want=Object.keys(sent).length+Object.keys(gone).length+Object.keys(hid).length;
    apiGet({action:'getMedDict'},30000).then(function(d){
      if(gen!==mdGen) return;   /* ★取り直しの間に世代が変わったら、mdDict・mdMap を埋め直さない */
      var rows=(d&&d.rows)||[], n=0, have=Object.create(null), hv=Object.create(null);
      for(var i=0;i<rows.length;i++){
        var k=mdKey(rows[i].name); have[k]=1; hv[k]=!!rows[i].hidden;
        if(Object.prototype.hasOwnProperty.call(sent,k) &&
           String(rows[i].effect||'')===sent[k]) n++;
      }
      for(var gk in gone) if(Object.prototype.hasOwnProperty.call(gone,gk) && !have[gk]) n++;
      /* ★非表示も数える。数えないと【隠すだけの保存】が want と合わず、実際は入っていても
         「保存できませんでした」と出る（削除で同じことが起きて 2026-09-04 に直した形と同じ） */
      for(var hk in hid) if(Object.prototype.hasOwnProperty.call(hid,hk)){
        if(!!(hv[hk])===!!hid[hk]) n++;
      }
      if(n===want && want>0){
        mdClearPending_();
        toast('保存できていました（応答は失敗でしたが、取り直して確認しました）');
        mdDict=rows; mdMap=Object.create(null);
        for(var j=0;j<rows.length;j++){ var kk=mdKey(rows[j].name); if(kk) mdMap[kk]=rows[j]; }
        renderRoster();
      }else{
        if($('mdSave')) $('mdSave').disabled=false;
        toast('保存できませんでした：'+rmErrWords_(e,'薬効辞書の保存')+
              '（'+want+'件中 '+n+'件は入っていました）',false);
      }
    }).catch(function(){
      if(gen!==mdGen) return;
      if($('mdSave')) $('mdSave').disabled=false;
      toast('保存できたか確認できませんでした：'+rmErrWords_(e,'薬効辞書の保存'),false);
    }).then(function(){ if(gen!==mdGen) return; paintShBars(); });
  });
  });   /* mdRenameGuard_ の then を閉じる */
}

