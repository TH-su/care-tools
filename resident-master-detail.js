/* ═══ AIで効能の下書きを作る ═══
   ★2026-09-24〜 訓練計画アプリと同じく、個別機能訓練計画書の専用GASに中継を頼む（キーはGASにだけある）。
     接続先は同一オリジンの localStorage 'tp_cfg'（訓練計画の接続設定）を読むだけ。書かない。
     以前は 'tp_ai_key' を共用してブラウザから直接呼んでいた（訓練計画が起動時にそのキーを消す）。
   ★薬効は【下書き】。確認済みには自動で上げない。分からない薬は空のまま返させる（推測で埋めない）。
   ★送るのは薬剤名だけ。入居者の氏名・人数・処方の並びは1文字も送らない。 */
var MD_AI_MODEL='claude-sonnet-5-6';
var MD_AI_CHUNK=25;      /* 1回に尋ねる薬剤名の数。★大きくしすぎると応答が上限で切れて丸ごと捨てる
                            （2026-09-04 実測: 40件×max_tokens 2000 で2つ目の塊から AI_BAD_JSON） */
var MD_AI_MAXTOK=8000;   /* 応答の上限。薬剤名が長い塊でも切れない大きさにする */
var MD_AI_TIMEOUT=150000;   /* 中継の分だけ長め（GASは画面が諦めても呼び終える＝早く諦めると二重に払う） */
/* 訓練計画の接続設定（URL と合言葉）を読むだけ。形が違えば空＝使えない */
function mdAiCfg(){
  try{
    var a=JSON.parse(localStorage.getItem('tp_cfg')||'{}');
    var u=String((a&&a.url)||'').trim(), t=String((a&&a.token)||'').trim();
    if(!/^https:\/\/script\.google\.com\/.*\/exec(\?|#|$)/.test(u)||!t) return null;
    return {url:u, token:t};
  }catch(e){ return null; }
}
function mdAiAsk(names){
  var body={ model:MD_AI_MODEL, max_tokens:MD_AI_MAXTOK, messages:[{role:'user', content:
    '次の日本の医薬品それぞれについて、主な効能を日本語の短い語（8文字以内）で答えてください。\n'+
    '・一般名でも商品名でも、その薬の代表的な用途を1つだけ書く（例: 高血圧／胃酸抑制／便秘／解熱鎮痛／抗血栓）\n'+
    '・特定できない、または自信が無いものは必ず空文字 "" にする。推測で埋めないこと\n'+
    '・出力はJSON配列のみ。説明文は書かない。形式: [{"name":"（入力そのまま）","effect":"（8文字以内 or 空）"}]\n\n'+
    names.join('\n') }] };
  return mdAiProxy_(body).then(function(j){ return mdAiParse(j, names); });
}
/* 個別機能訓練計画書の専用GASへ AI を頼む（効能の下書きだけが使う出口・2026-10-10 で切り出し。薬の変更候補の下書きは 2026-10-27 に止めた）。
   返すのは Anthropic の応答（content を持つ JSON）。★時間切れは再送しない（GAS は画面が諦めても呼び終える） */
/* 薬効の下書きを AI の中継の新しい受け口（su-ai・統合 0028・用途 med_effect）から送るか。
   スイッチ su-backend.json の master_ai が入の時だけ（2026-11-01 代表者「今作り、切で置く」）。切の間は今までどおり計画書の GAS を通る。
   終わりの時刻 master_ai_until があれば、過ぎた・読めない時は切（2026-11-02 本人指示）。この画面は su-data.js を読み込まないので、
   判定は su-data.js の flagOn の写し（mdFlagOn_）。食い違わないことは check/unit/master_ai_supa_test.js の F で比べる */
function mdFlagOn_(f, flag, now){
  if(!f||typeof f!=='object'||f[flag]!==true) return false;
  if(!Object.prototype.hasOwnProperty.call(f, flag+'_until')) return true;
  var u=f[flag+'_until'];
  if(typeof u!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(u)) return false;
  var end=Date.parse(u);
  return typeof now==='number'&&isFinite(end)&&now<end;
}
function mdAiViaSupa_(){
  try{
    var f=(window.SUKv&&typeof SUKv._flags==='function')?SUKv._flags():JSON.parse(localStorage.getItem('su_backend_flags')||'null');
    return !!(f&&mdFlagOn_(f.supabase,'master_ai',Date.now()));
  }catch(e){ return false; }
}
/* su-ai へ送る。応答は計画書の GAS と同じ形（{ok, status, data|detail} か {ok:false, error}）。
   受け口に届く前に通信が切れた時だけ、2秒待って1回だけ送り直す（計画書の AI の下書きと同じ・届いていれば回数を二重に使うので、それ以外は送り直さない） */
function mdAiSupa_(body){
  return msAuthLoad_().then(function(){
    if(!window.SUAuth) throw new Error('AI_NO_PROXY');
    return SUAuth.check();
  }).then(function(st){
    if(!st||st.status!==SUAuth.STATUS.OK) throw new Error('AI_LOGIN');
    function once(){
      return Promise.resolve(SUAuth.client().functions.invoke('su-ai',{body:{purpose:'med_effect', body:body}})).then(function(r){
        if(r&&r.error){
          var ctx=r.error.context, nm=String(r.error.name||'');
          return Promise.resolve(ctx&&typeof ctx.json==='function'?ctx.json().catch(function(){ return null; }):null).then(function(d){
            if(d&&typeof d==='object'&&d.ok===false&&typeof d.error==='string') return d;
            var e=new Error('AI_NETWORK'); e.retry=!(ctx&&typeof ctx.status==='number')&&nm!=='FunctionsRelayError'; throw e;
          });
        }
        return r?r.data:null;
      });
    }
    return once().catch(function(e){
      if(!e||e.retry!==true) throw e;
      return new Promise(function(ok){ setTimeout(ok,2000); }).then(once);
    });
  });
}
function mdAiProxy_(body){
  if(mdAiViaSupa_()) return mdAiSupaRun_(body);
  var cfg=mdAiCfg();
  if(!cfg) return Promise.reject(new Error('AI_NO_PROXY'));
  /* text/plain で送る（CORS の事前確認を起こさない・su-data-gas.js と同じ作法）。合言葉は本文にだけ載せる */
  /* ログインしている時だけ証明を添える（su-gas-auth.js・計画書の GAS が READ_ROLE_CHECK の時に役割を確かめる・代表者の決定 2026-10-29） */
  var req={action:'ai', token:cfg.token, body:body};
  var to=null;
  var pr=new Promise(function(res,rej){
    /* 時間切れの時計は証明を取った後に始める（待ち時間を減らさない・2026-10-29） */
    (window.SUGasAuth?window.SUGasAuth.addTo(req):Promise.resolve(req)).then(function(b){
      to=setTimeout(function(){ rej(new Error('AI_TIMEOUT')); }, MD_AI_TIMEOUT);
      var opt={method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'}, redirect:'follow',
               body:JSON.stringify(b)};
      return fetch(cfg.url,opt);
    }).then(function(r){
      if(!r.ok) throw new Error('AI_NETWORK');
      return r.json().then(function(j){
        if(!j||typeof j!=='object') throw new Error('AI_BAD_JSON');
        if(j.ok!==true){
          var map={ai_no_key:'AI_NO_KEY', ai_limit:'AI_LIMIT', ai_bad_request:'AI_BAD_REQUEST', ai_fetch:'AI_FETCH',
                   ai_busy:'AI_BUSY', unauthorized:'AI_PROXY_AUTH', 'unknown action':'AI_PROXY_OLD'};
          throw new Error(map[String(j.error||'')]||'AI_PROXY');
        }
        var st=Number(j.status)||0;
        if(st<200||st>=300){ var err=new Error('AI_HTTP_'+st); err.detail=String(j.detail||'').slice(0,200); throw err; }
        if(!j.data||typeof j.data!=='object') throw new Error('AI_BAD_JSON');
        return j.data;
      });
    }).then(res, rej);
  });
  return pr.then(function(j){ clearTimeout(to); return j; },
                 function(e){ clearTimeout(to); throw e; });
}
/* su-ai の応答を、計画書の GAS の時と同じ断り（AI_…）に読み替える。時間切れは同じ長さ（MD_AI_TIMEOUT） */
function mdAiSupaRun_(body){
  var to=null;
  var tm=new Promise(function(res,rej){ to=setTimeout(function(){ rej(new Error('AI_TIMEOUT')); }, MD_AI_TIMEOUT); });
  return Promise.race([mdAiSupa_(body), tm]).then(function(j){
    clearTimeout(to);
    if(!j||typeof j!=='object') throw new Error('AI_BAD_JSON');
    if(j.ok!==true){
      var map={ai_no_key:'AI_NO_KEY', ai_limit:'AI_LIMIT', ai_bad_request:'AI_BAD_REQUEST', ai_fetch:'AI_FETCH',
               ai_bad_json:'AI_BAD_JSON', ai_server:'AI_PROXY', ai_forbidden:'AI_FORBIDDEN', ai_name_found:'AI_NAME_FOUND', login:'AI_LOGIN'};
      throw new Error(map[String(j.error||'')]||'AI_PROXY');
    }
    var st=Number(j.status)||0;
    if(st<200||st>=300){ var err=new Error('AI_HTTP_'+st); err.detail=String(j.detail||'').slice(0,200); throw err; }
    if(!j.data||typeof j.data!=='object') throw new Error('AI_BAD_JSON');
    return j.data;
  }, function(e){ clearTimeout(to); throw e; });
}
function mdAiParse(j, names){
  var txt='';
  var c=(j&&Object.prototype.toString.call(j.content)==='[object Array]')?j.content:[];
  for(var i=0;i<c.length;i++) if(c[i]&&c[i].type==='text') txt+=String(c[i].text||'');
  var arr=null;
  var m=txt.match(/\[[\s\S]*\]/);
  if(m){ try{ var p=JSON.parse(m[0]);
    if(Object.prototype.toString.call(p)==='[object Array]') arr=p; }catch(e){} }
  /* ★丸ごとパースできなくても、完成している要素だけは拾う。
     応答が上限で切れた時に「全部捨てる」と、答えは出ているのに1件も入らない
     （2026-09-04 実測。上限は上げたが、長い塊でまた起きうるので拾えるようにしておく）。 */
  if(!arr){
    arr=[];
    var re=/\{[^{}]*"name"\s*:\s*"((?:[^"\\]|\\.)*)"[^{}]*"effect"\s*:\s*"((?:[^"\\]|\\.)*)"[^{}]*\}/g, mm;
    while((mm=re.exec(txt))){
      try{ arr.push({name:JSON.parse('"'+mm[1]+'"'), effect:JSON.parse('"'+mm[2]+'"')}); }catch(e2){}
    }
  }
  if(!arr.length) throw new Error('AI_BAD_JSON');
  /* ★返ってきた名前が送ったものと違えば捨てる（別の薬の効能を入れない） */
  var want=Object.create(null); names.forEach(function(n){ want[n]=1; });
  var out={};
  arr.forEach(function(x){
    if(!x) return;
    var n=mdKey(x.name); if(!n||!want[n]) return;
    var e=String(x.effect==null?'':x.effect).trim();
    if(e.length>20) e=e.slice(0,20);     /* 長文が返っても表を壊さない */
    if(e) out[n]=e;
  });
  return out;
}
async function mdAiFill(){
  /* ★AIの下書きも保存（mdSave）と同じ世代（mdGen）で捨てる。尋ねている途中で端末が現場用に切り替わると
     （applyDeviceGuard が世代を進め、「AIに尋ねています…」の印も下ろす）、残りの塊を尋ね続けて印を出し直し、
     届いた下書きを表の入力欄と編集の控え（mdEdits）へ書き込んで案内を出していた。
     世代が変わった後は【次の塊を尋ねない・何も書かない】（ボタンも戻さない・案内も出さない。
     現場用には薬効辞書のタブが無い）（2026-10-06） */
  var gen=mdGen;
  /* 尋ねる直前に世代を見る。変わっていたら送らずに止める（STALE は下の catch で黙って捨てる） */
  function ask(names){
    if(gen!==mdGen) return Promise.reject(new Error('STALE'));
    return mdAiAsk(names);
  }
  if(curView!=='md') return;
  var rows=mdRead();
  /* 削除予定の行は保存で捨てられるので、AIにも尋ねない（件数の表示が嘘になる） */
  /* 隠す行・消す行は保存で捨てられるので、AIにも尋ねない（件数の表示が嘘になる）。
     ★尋ねるのは【新しい名前】。改名の途中なら、直した後の名前で引く方が当たる。 */
  var todo=rows.filter(function(x){
    return x.effect==='' && !mdDels[x.name] && !mdIsHidden(x.name,(mdMap&&mdMap[x.name])||null);
  }).map(function(x){ return x.newName||x.name; });
  if(!todo.length){ toast('未登録の薬はありません'); return; }
  if(!mdAiViaSupa_()&&!mdAiCfg()){
    toast('この端末には個別機能訓練計画書の接続先が無いため、AIを使えません（訓練計画アプリの設定画面で接続先を入れた端末で使えます）',false);
    return;
  }
  if(!(await SUDialog.confirm('未登録の '+todo.length+' 種類の効能をAIに下書きさせます。\n\n'+
              '・薬剤名だけを送ります（入居者の情報は送りません）\n'+
              '・入った効能は【薬剤師の確認前】です。確認したら「確認済み」に印を付けてください\n'+
              '・そのままでは保存されません。内容を見てから「保存」を押してください\n\n'+
              '進めますか？'))) return;
  if(gen!==mdGen||curView!=='md') return;   /* 窓の間に端末の用途・表示が変わった時は尋ねない（画面の中の窓・2026-11-13・仮置き） */
  var chunks=[], i;
  for(i=0;i<todo.length;i+=MD_AI_CHUNK) chunks.push(todo.slice(i,i+MD_AI_CHUNK));
  var got={}, done=0, ng=0;
  if($('mdAi')) $('mdAi').disabled=true;
  function step(k){
    if(gen!==mdGen) return Promise.reject(new Error('STALE'));
    if(k>=chunks.length) return Promise.resolve();
    mdBusy='AIに尋ねています… '+done+' / '+todo.length+'種類';
    paintShBars();
    return ask(chunks[k]).then(function(o){
      for(var n in o) if(Object.prototype.hasOwnProperty.call(o,n)) got[n]=o[n];
      done+=chunks[k].length;
    }).catch(function(e){
      var em=String((e&&e.message)||'');
      /* 設定や版の問題（直すまで何度尋ねても同じ）は、割って尋ね直さずに止める＝回数と料金を無駄にしない */
      /* ★時間切れ（AI_TIMEOUT）も割り直さない。中継の GAS は画面が諦めた後も Anthropic を呼び終えるため、
         割ってやり直すと同じ薬剤を2〜3回分払うことになる */
      /* ★世代が変わった時（STALE）は半分に割って尋ね直さない */
      if(/^(AI_NO_KEY|AI_NO_PROXY|AI_LIMIT|AI_PROXY_OLD|AI_PROXY_AUTH|AI_BAD_REQUEST|AI_TIMEOUT|AI_FETCH|AI_LOGIN|AI_FORBIDDEN|STALE)$/.test(em)) throw e;   /* AI_FETCH＝GAS が回数を数えた後の通信失敗（時間切れの可能性） */
      /* ★1回の失敗で全部を捨てない。応答が長すぎて壊れた時は【半分に割って】もう一度だけ試す。
         それでも駄目なら、その塊だけ諦めて先へ進む（失敗した数は人に伝える）。 */
      var half=Math.ceil(chunks[k].length/2);
      if(chunks[k].length<=2) { ng++; done+=chunks[k].length; return; }
      var a=chunks[k].slice(0,half), b=chunks[k].slice(half);
      return ask(a).then(function(o){
        for(var n in o) if(Object.prototype.hasOwnProperty.call(o,n)) got[n]=o[n];
      }).catch(function(){ ng++; }).then(function(){
        return ask(b).then(function(o){
          for(var n in o) if(Object.prototype.hasOwnProperty.call(o,n)) got[n]=o[n];
        }).catch(function(){ ng++; });
      }).then(function(){ done+=chunks[k].length; });
    }).then(function(){ return step(k+1); });
  }
  /* 取れた分を入力欄へ入れる（全部取れた時も、途中で止めた時も同じ・2026-10-10 審査の指摘）。入れた件数を返す */
  function writeGot(){
    var box=$('mdSheet'), n=0;
    if(box) Array.prototype.forEach.call(box.querySelectorAll('tr[data-md]'),function(tr){
      var name=tr.getAttribute('data-md'), inp=tr.querySelector('input.mde');
      if(!inp||inp.value.trim()!=='') return;
      /* ★尋ねたのは【新しい名前】なので、受け取りも同じ名前で引く。
         元の名前で引くと、改名した行にだけ下書きが入らない（黙って空のまま残る） */
      var ask=mdShownName(name);
      if(Object.prototype.hasOwnProperty.call(got,ask)){
        inp.value=got[ask];
        mdRemember(tr);          /* ★メモリにも入れる（再描画で消えないように） */
        n++;
      }
    });
    if(n) mdMarkDirty();
    return n;
  }
  step(0).then(function(){
    if(gen!==mdGen) return;   /* ★世代が変わった後は入力欄にも控えにも書かない */
    var n=writeGot();
    mdBusy='';
    if($('mdAi')) $('mdAi').disabled=false;
    paintShBars();
    toast(n+'件に下書きを入れました'+(ng?('（'+ng+'回ぶん取得できませんでした）'):'')+
          '。内容を確かめてから「保存」を押してください');
  }).catch(function(e){
    if(gen!==mdGen) return;   /* ★STALE を含め、世代が変わった後は印・ボタン・案内に触れない */
    /* ★止めた時も、料金を払って取れた分は捨てずに入れる（入れた件数を案内に書く） */
    var n=0; try{ n=writeGot(); }catch(e2){ n=0; }
    mdBusy=''; if($('mdAi')) $('mdAi').disabled=false; paintShBars();
    var code=String((e&&e.message)||e);
    toast('AIに尋ねられませんでした：'+mdAiWhy_(code)+
          (n?('（それまでに取れた '+n+'件は入力欄に入れました。内容を確かめてから「保存」を押してください）'):''),false);
  });
}
/* 中継の断り・時間切れを、画面の言葉に（効能の下書きと薬の変更候補の下書きで共通） */
function mdAiWhy_(code){
    var why={AI_NO_KEY:'サーバー（個別機能訓練計画書の Google の受け口）にAIのキーが入っていません。管理者に連絡してください',
             AI_LIMIT:'今日のAIの利用回数の上限に達しました。明日もう一度お試しください',
             AI_PROXY_OLD:'サーバーが古い版で、AIの中継が入っていません。管理者に連絡してください',
             AI_PROXY_AUTH:'訓練計画の接続設定の合言葉が通りませんでした',
             AI_NO_PROXY:'この端末には個別機能訓練計画書の接続先がありません',
             AI_BAD_REQUEST:'AIへの依頼の形がサーバーで断られました。管理者に連絡してください',
             AI_TIMEOUT:'AIの返事が時間内に届きませんでした。少し待ってから、もう一度お試しください',
             AI_FETCH:'サーバーからAIへの通信に失敗しました（時間切れの可能性）。少し待ってから、もう一度お試しください',
             AI_BUSY:'サーバーが混み合っています。少し待ってから、もう一度お試しください',
             AI_PROXY:'個別機能訓練計画書の Google の受け口から正しい応答がありませんでした。もう一度お試しください',
             AI_BAD_JSON:'AIの返事を読み取れませんでした。もう一度お試しください',
             AI_NETWORK:'AIに接続できませんでした。通信を確かめてから、もう一度お試しください',
             /* 新しい受け口（su-ai・スイッチ master_ai）だけが返す断り（2026-11-01） */
             AI_LOGIN:'この端末はログインしていないため、AIを使えません。ログインしてから、もう一度お試しください',
             AI_FORBIDDEN:'このアカウントではAIを使えません。事務所・管理者のアカウントでログインし直してください',
             AI_NAME_FOUND:'送る文に入居者のお名前が入っていたため、AIへ送りませんでした（何も送っていません）'}[code];
    if(why) return why;
    if(/^AI_HTTP_\d+$/.test(code)) return 'AIから正しい応答がありませんでした（応答の番号 '+code.slice(8)+'）。少し待ってから、もう一度お試しください';
    if(/^AI_[A-Z0-9_]+$/.test(code)) return 'AIに尋ねられませんでした（'+code+'）';
    return 'AIに接続できませんでした。通信を確かめてから、もう一度お試しください';   /* fetch の英語の例外文などはそのまま出さない */
}
/* ═══════════ 食形態一覧（A3縦1枚の配膳表・一覧から直接編集できる・2026-08-24 追加）═══════════
   Googleスプレッドシート「入居者情報」の【食事形態】タブを、このマスタのデータから作り直したもの。
   ★表の作り（列幅・罫線・中央揃え）とA3縦フィット・用紙指定は facesheet.html の同名ブロックの
     【逐語コピー】。同じ紙が出ることが要件なので、片方を直したらもう片方も必ず直すこと。
   ★このファイルだけの追加＝「一覧のセルを直接直してマスタへ書き戻す」こと（2026-08-24 指示）。
     ・直せるのは食事5項目だけ（主食・副食・食事備考・アレルギー・副作用/禁忌）。
       氏名は全アプリの名寄せキー、居室・介護度は週間計画／体重管理／排泄ケア記録へそのまま伝わる、
       年齢は生年月日からの計算値。どれもこの配膳表の画面からは触らせない
       （従来どおり1人ずつの編集画面か「📊 一括編集」で直す）。
     ・書き戻しは専用の口 action=saveMealList。savePartial（一括編集）には相乗りしない
       （あちらの許可リストは要配慮情報を載せない約束。理由は gas/master.gs のコメント）。
   ★端末に保存しない（localStorage には書かない）。未保存の変更もメモリだけに置く。 */
/* ★フェイスシート側の MEAL_KEYS にある 'err' はここには無い。あちらは1人ずつ取得へ落ちる逃げ道を
   持ち、その失敗を err で表すため。こちらは getMealList だけ（編集が目的で、保存の口も同じ
   貼り替えで入る）なので err は発生しない。この1項目だけが意図的な差。 */
var MEAL_KEYS=['id','name','kana','room','careLevel','copayRate','birthDate',
               'mealStaple','mealSide','mealNote','allergy','sideEffects','broken'];
/* 原本の列幅の比（facesheet.html と同じ値。片方だけ変えない）。
   ★氏名列は【下限】。実データの最長氏名が1行に収まらない時は fitMealSheet() がここから広げ、
     増やしたぶんを MEAL_FLEX の5列から比のまま差し引く。 */
var MEAL_COLS=[
  ['',      2.600,'mno'],  ['居室',    3.600,''],   ['入居者',  9.650,'mnm'],
  ['年齢',   3.600,'mnum'],['介護度',   4.500,'mnum'],['負担|割合',4.006,'mnum'],
  ['主食',  15.177,''],    ['副食',    14.869,''],  ['食事備考',17.268,''],
  ['アレルギー',12.327,''],['禁忌等',  12.404,'']
];
var MEAL_NAME_COL=2, MEAL_FLEX=[6,7,8,9,10], MEAL_NAME_PCT_MAX=16;
/* 一覧から直せる項目と、その日本語名（確認ダイアログとエラー文で使う。GAS の MEAL_LABEL と揃える） */
var MEAL_EDIT=['mealStaple','mealSide','mealNote','allergy','sideEffects'];
var MEAL_EDIT_LABEL={mealStaple:'主食',mealSide:'副食',mealNote:'食事備考',
                     allergy:'アレルギー',sideEffects:'副作用・禁忌 等'};
var MEAL_MAX_LEN=2000;                /* GAS 側 MEAL_MAX_LEN と同じ。送る前に画面でも止める */
var mealRows=null;      /* 取得できた行（メモリのみ・端末には残さない） */
var mealLoading=false;  /* 取得中（連打防止） */
var mealSaving=false;   /* 保存中（連打防止） */
var mealMsg='';         /* 画面に出す状態（進捗・失敗の理由） */
var mealSeq=0;          /* 応答の追い越し対策。古い応答で新しい表を潰さない */
var mealDirty={};       /* {id:{項目:新しい値}} 未保存の変更 */

function mealPick_(o){
  var r={};
  for(var i=0;i<MEAL_KEYS.length;i++){ var k=MEAL_KEYS[i]; if(o[k]!==undefined&&o[k]!==null) r[k]=o[k]; }
  return r;
}
function mealSetMsg_(m){ mealMsg=m; var e=$('mealStatus'); if(e) e.textContent=m; }
/* 改行・空白の揺れをそろえる。<td contenteditable> は編集すると &nbsp; や末尾の改行が入るので、
   「見た目が同じなら変更なし」と扱えるようにここで正規化する（触っただけで未保存にしない） */
function mealNorm_(s){
  return String(s==null?'':s).replace(/\r\n/g,'\n').replace(/ /g,' ').replace(/\n+$/,'');
}
function mealCellText_(el){ return mealNorm_(el.innerText); }
/* 表示する値。未保存の変更があればそれを、無ければ取得時の値を返す（一括編集 bulkVal と同じ考え方） */
function mealVal(r,k){
  var d=mealDirty[r.id];
  if(d&&Object.prototype.hasOwnProperty.call(d,k)) return d[k];
  return (r[k]==null)?'':r[k];
}
function mealDirtyCells(){ var n=0,k; for(k in mealDirty) n+=Object.keys(mealDirty[k]).length; return n; }
function mealDirtyPeople(){ var n=0,k; for(k in mealDirty) if(Object.keys(mealDirty[k]).length) n++; return n; }
function mealRowOf(id){
  if(mealRows) for(var i=0;i<mealRows.length;i++) if(String(mealRows[i].id)===String(id)) return mealRows[i];
  return null;
}
function mealWho(id){
  var r=mealRowOf(id);
  return r ? (r.name + (r.room?('（'+r.room+'）'):'')) : ('No'+id);
}
/* サーバーからの「No12: …」を氏名（居室）へ置き換える（表に利用者No列が無いため。bulkNamed と同じ） */
function mealNamed(msg){ return String(msg).replace(/No(\d+)/g,function(m,n){ return mealWho(n) }); }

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
  /* 配布用（mf）も在籍固定なので同じく外す（2026-10-15） */
  var fr=$('filterRow'); if(fr) fr.style.display=(on||mfViewActive_())?'none':'';
  var st=$('mealStatus');
  if(st) st.textContent = on ? (mealMsg || (mealRows?(mealRows.length+'名'):'')) : '';
  var dm=$('mealDirtyMsg');
  if(dm) dm.textContent = (on&&mealDirtyCells()) ? ('未保存: '+mealDirtyPeople()+'名 / '+mealDirtyCells()+'項目') : '';
  var rl=$('mealReload'), sv=$('mealSave'), pr=$('mealPrint');
  if(rl) rl.disabled=mealLoading||mealSaving;
  if(sv) sv.disabled=mealSaving||!mealDirtyCells();
  if(pr) pr.disabled=mealLoading||mealSaving||!mealRows||!mealRows.length;
}
function mealLoad(force){
  /* ★現場端末では取りに行かない（2026-10-01）。切り替え前に出した応答は世代 devGen で捨てる（applyDeviceGuard が進める） */
  if(getDeviceRole()==='field') return;
  if(mealLoading||mealSaving) return;
  if(mealRows&&!force) return;
  if(!rmOn_()){ mealRows=null; mealSetMsg_('入居者マスタの接続先が入っていません。接続設定の「入居者マスタ・フェイスシート」にURLと合言葉を入れてください（画面下の「☁️ 同期設定」からも入れられます）'); paintMealBar(); renderRoster(); return }
  var seq=++mealSeq;
  var dg=devGen;   // 出した時の世代。現場用へ切り替わった後に届いた応答は捨てる（mealSeq は保存の確認と共用なので進めない）（2026-10-01）
  mealLoading=true; mealSetMsg_('取得中…'); paintMealBar(); renderRoster();
  apiGetRetry({action:'getMealList'},30000).then(function(d){
    if(seq!==mealSeq||dg!==devGen) return;          // 追い越された応答・切り替え後に届いた応答は捨てる
    var rows=(d&&d.rows)||[];
    if(!Array.isArray(rows)) throw new Error('応答が不正です');
    /* ★職員マーカー行（居室 STAFF）は配膳表に載せない（他の一覧と同じ扱い） */
    mealRows=rows.filter(function(r){ return String(r.room==null?'':r.room).trim().toUpperCase()!=='STAFF' })
                 .map(mealPick_);
    mealLoading=false; mealSetMsg_(''); paintMealBar(); renderRoster();
    /* 取得のあとに1回だけ用紙フィットを掛け、A3縦1枚に収まらない時の警告を先に出す
       （収まるかは人数と備考の長さで決まるので、取得のたびに測り直せば足りる）。
       画面はそのあと読める大きさへ戻す（紙に合わせるのは印刷の直前）。 */
    try{ fitMealSheet(); mealScreenReset_(); }catch(e2){}
  }).catch(function(e){
    if(seq!==mealSeq||dg!==devGen) return;
    mealLoading=false;
    /* ★未保存の変更がある時は表を消さない（消すと直した内容の行き先が無くなる・原則4） */
    if(!mealDirtyCells()) mealRows=null;
    /* ★GASがまだ古い時は、原因と次の手をそのまま出す（「取得に失敗」だけだと現場が動けない）。
       フェイスシートには1人ずつ取得の逃げ道があるが、こちらは【編集】が目的で、
       保存の口（saveMealList）も同じ貼り替えで入るため、逃げ道を作らず貼り替えを促す。 */
    mealSetMsg_(/不明なaction/.test(String((e&&e.message)||''))
      ? '食形態一覧を読めません。'+RM_SRV_OLD+'（管理者向け：入居者マスタの Google の受け口を最新の版に貼り替えて、公開し直してください）'
      : '食形態一覧を読めませんでした（'+rmErrWords_(e,'食形態一覧の取得')+'）。通信を確かめて、もう一度押してください');
    paintMealBar(); renderRoster();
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
/* 負担割合は原本と同じ表記（1／2／3／保護）。数字以外を落とすと「保護」が消えるので加工しない */
function mealCopay_(v){ return String(v==null?'':v).trim() }

function mealHtml(q){
  if(!mealRows){
    return (mealLoading||!mealMsg)
      ? '<div class="loading">'+esc(mealMsg||'読み込み中…')+'</div>'
      : '<div class="empty">'+esc(mealMsg)+
        '<br>上の「🔄 最新に取り直す」を押すか、「同期設定」で接続をご確認ください</div>';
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
    var miss=(r.broken===true);
    if(miss) nMiss++;
    var age=calcAge(r.birthDate);
    if(age!=='') { ageSum+=age; ageN++; }
    var cn=mealCareNum_(r.careLevel);
    if(cn!==null){ careSum+=cn; careN++; }
    /* 読み取り専用の欄。取得できなかった行では「⚠取得できず」を出す
       （空欄のままだと「特に指示なし」と読めてしまい、配膳の事故につながる） */
    var v=function(s){
      s=String(s==null?'':s);
      if(s!=='') return esc(s);
      return miss?'<span class="mbad">⚠取得できず</span>':'';
    };
    /* 直せる欄。★保存データが壊れている行は編集させない（空で上書きして本体を壊さないため） */
    var ed=function(k){
      var val=String(mealVal(r,k)||'');
      if(miss) return '<td class="med mlock">'+(val?esc(val):'<span class="mbad">⚠取得できず</span>')+'</td>';
      var d=mealDirty[r.id];
      var dirty=!!(d&&Object.prototype.hasOwnProperty.call(d,k));
      /* ★role は付けない。<td> の暗黙ロール(cell)を上書きすると行と列の対応が崩れ、
         スクリーンリーダーが表として読めなくなる。contenteditable だけで編集欄として伝わる
         （2026-08-24 レビュー指摘 M-5）。 */
      return '<td class="med'+(dirty?' dirty':'')+'" contenteditable="true"'+
        ' aria-label="'+esc(r.name)+' の'+MEAL_EDIT_LABEL[k]+'（直接編集できます）"'+
        ' data-id="'+esc(r.id)+'" data-k="'+k+'">'+esc(val)+'</td>';
    };
    return '<tr'+(miss?' class="mrow-locked"':'')+'>'+
      '<td class="mno mnum">'+(i+1)+'</td>'+
      '<td class="mnum">'+esc(r.room)+'</td>'+
      '<td class="mnm">'+esc(r.name)+'</td>'+
      '<td class="mnum">'+v(age)+'</td>'+
      '<td class="mnum">'+esc(mealCareLv_(r.careLevel))+'</td>'+
      '<td class="mnum">'+v(mealCopay_(r.copayRate))+'</td>'+
      ed('mealStaple')+ed('mealSide')+ed('mealNote')+ed('allergy')+ed('sideEffects')+'</tr>';
  }).join('');

  var today=new Date();
  var stamp=today.getFullYear()+'/'+(today.getMonth()+1)+'/'+today.getDate();
  var avg=[];
  if(ageN) avg.push('平均年齢 '+(Math.round(ageSum/ageN*10)/10));
  if(careN) avg.push('平均介護度 '+(Math.round(careSum/careN*100)/100));
  var notes=['在籍'+rows.length+'名'];
  if(q) notes.push('検索「'+q+'」で絞り込み中');
  if(nMiss) notes.push('⚠ '+nMiss+'名は保存データが壊れています（この行は直せません・1人ずつの編集画面でご確認ください）');
  notes.push('退去の方は載せていません');
  notes.push('この表は「🚫 印刷しない」の指定を反映していません（施設内の配膳用）');
  notes.push('主食〜禁忌等はこの表から直接直せます（直したら「💾 保存」）');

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

/* 編集（直せる欄だけ・平文だけ）。描画のたびに貼り直す */
function mealBindCells(box){
  Array.prototype.forEach.call(box.querySelectorAll('.med[contenteditable]'),function(el){
    el.addEventListener('input',mealOnInput_);
    /* ★貼り付けは平文だけ入れる。書式つきで貼るとHTMLが混ざり、見た目と保存値が食い違う */
    el.addEventListener('paste',function(e){
      var cb=e.clipboardData||window.clipboardData; if(!cb) return;
      var s=String(cb.getData('text/plain')||'');
      e.preventDefault();
      try{ document.execCommand('insertText',false,s); }
      catch(err){ this.textContent=this.textContent+s; }
      mealOnInput_({target:this});
    });
    /* 画像・リンクのドロップも同じ理由で断る */
    el.addEventListener('drop',function(e){ e.preventDefault(); });
  });
}
function mealOnInput_(e){
  var el=e.target; if(!el||!el.getAttribute) return;
  var id=el.getAttribute('data-id'), k=el.getAttribute('data-k');
  if(!id||!k) return;
  var r=mealRowOf(id); if(!r) return;
  var nv=mealCellText_(el), ov=mealNorm_(r[k]);
  mealDirty[id]=mealDirty[id]||{};
  if(nv===ov) delete mealDirty[id][k]; else mealDirty[id][k]=nv;
  if(!Object.keys(mealDirty[id]).length) delete mealDirty[id];
  el.classList.toggle('dirty',nv!==ov);
  paintMealBar();
}
/* 未保存のまま離れようとした時の確認。離れてよければ true */
function mealLeaveOk(what){
  if(!mealDirtyCells()) return true;
  /* 変更が無い時は true をすぐ返し、ある時は画面の中の窓の答え（約束）を返す（呼ぶ側が待つ・2026-11-13） */
  return SUDialog.confirm('食形態一覧に未保存の変更が '+mealDirtyPeople()+'名 / '+mealDirtyCells()+'項目あります。\n'+
    what+'と、この変更は失われます。よろしいですか？');
}
async function mealSaveGo(){
  if(mealSaving) return;
  /* ★送る直前に、画面のセルの【いまの文字】をもう一度拾う。入力途中（IMEの変換確定前など）で
     input が飛んでいないセルがあると、画面に見えている文字と送る値がずれる。
     ここで拾い直せば「見えているとおりに保存される」（2026-08-24 レビュー指摘 L-1）。 */
  var live=document.querySelectorAll('#rosterBox .med[contenteditable]');
  for(var li=0;li<live.length;li++) mealOnInput_({target:live[li]});
  if(!mealDirtyCells()) return;
  var ids=Object.keys(mealDirty), changes=[], cells=0, blanks=[], toolong=[];
  for(var i=0;i<ids.length;i++){
    var id=ids[i], f=mealDirty[id], r=mealRowOf(id);
    if(!r) continue;                                   /* 取り直しで消えた方は送らない */
    var send={}, k;
    for(k in f){
      if(!Object.prototype.hasOwnProperty.call(f,k)) continue;
      if(MEAL_EDIT.indexOf(k)<0) continue;             /* 画面側でも許可した項目だけに絞る */
      send[k]=f[k]; cells++;
      if(String(f[k])==='') blanks.push(mealWho(id)+' の'+MEAL_EDIT_LABEL[k]);
      if(String(f[k]).length>MEAL_MAX_LEN) toolong.push(mealWho(id)+' の'+MEAL_EDIT_LABEL[k]);
    }
    if(!Object.keys(send).length) continue;
    /* 氏名を一緒に送る。サーバーが照合して、開いてから別の方に変わっていたら中止する */
    changes.push({id:r.id,name:r.name,fields:send});
  }
  if(!changes.length){ toast('変更がありません'); return; }
  if(toolong.length){
    SUDialog.alert('長すぎる項目があるため保存しませんでした（'+MEAL_MAX_LEN+'文字まで）。\n\n'+toolong.slice(0,10).join('\n'));
    return;
  }
  var msg=changes.length+'名 / '+cells+'項目を入居者マスタへ保存します。\n\n'+
    (blanks.length?('⚠ 次の '+blanks.length+'項目は【空欄になります】。消してよろしければ続けてください。\n　'+
      blanks.slice(0,10).join('\n　')+(blanks.length>10?('\n　…ほか'+(blanks.length-10)+'項目'):'')+'\n\n'):'')+
    '直した項目だけが書き換わり、他の項目には触れません。\n'+
    'この5項目はフェイスシートにもそのまま出ます。\n\nよろしいですか？';
  var dg0=devGen;
  if(!(await SUDialog.confirm(msg))) return;
  if(mealSaving||dg0!==devGen) return;   /* 窓の間に保存が始まった・端末の用途が変わった時は送らない（画面の中の窓・2026-11-13・仮置き） */
  mealSaving=true; mealSetMsg_('保存中…'); paintMealBar(); setSync('保存中…');
  apiPostRaw({action:'saveMealList',changes:changes},60000).then(async function(d){
    mealSaving=false;
    if(!d||d.ok!==true){
      setSync('保存失敗','err'); mealSetMsg_('');
      var det=(d&&d.detail&&d.detail.length)?('\n\n'+d.detail.map(mealNamed).join('\n')):'';
      /* ★flush を確かめられなかった時（2026-09-23）は書き込めている方がいることがある。
         一括編集の保存と同じ判定・同じ見出しにする。見出し以外は他の失敗と同じ。 */
      var failHead=/確定できたか確かめられませんでした/.test(String((d&&d.error)||''))
        ? '保存できたか確かめられませんでした（書き込めている方もいます）。'
        : '保存できませんでした。1文字も書き込んでいません。';
      await SUDialog.alert(failHead+'\n\n'+rmSaveErrWords_(d,'食形態一覧の保存')+det);
      paintMealBar(); return;
    }
    if(d.saved>0){ setSync('保存OK','ok'); toast('✅ '+d.saved+'名を保存しました'); }
    else setSync('保存できず','err');
    /* ★書けなかった方の変更は【残す】。手元へ焼き付けて未保存の印を消すと、
       画面は新しい値・サーバーは旧値のまま、しかも比較対象が新値になるので二度と送れなくなる */
    var failed={};
    if(d.warnIds&&d.warnIds.length) for(var w=0;w<d.warnIds.length;w++) failed[String(d.warnIds[w])]=1;
    /* ★失敗の一覧(warn)はあるのに id(warnIds)が無い応答＝どれが失敗したか分からない。
       その時は【全員ぶん未保存のまま残す】（消してしまうと二度と送れない・原則4）。
       現行GASは必ず両方返すので通らない道だが、古い版・改造版に当たった時の安全側 */
    if(d.warn&&d.warn.length&&!(d.warnIds&&d.warnIds.length))
      for(var w2=0;w2<changes.length;w2++) failed[String(changes[w2].id)]=1;
    var kept=0;
    for(var i2=0;i2<changes.length;i2++){
      var c=changes[i2];
      if(failed[String(c.id)]){ kept++; continue; }
      var r2=mealRowOf(c.id);
      if(r2){ var kk; for(kk in c.fields) r2[kk]=c.fields[kk]; }
      delete mealDirty[String(c.id)];
    }
    if(d.warn&&d.warn.length)
      await SUDialog.alert('一部が保存できませんでした（'+kept+'名）。その方の変更は黄色のまま残してあります。\n\n'+
        d.warn.map(mealNamed).join('\n'));
    mealSetMsg_(''); paintMealBar(); renderRoster();
  }).catch(async function(e){
    /* ★mealSaving はここでは戻さない。戻すと確認の往復中に「保存」「取り直し」が復活し、
       追い越した応答で未保存の印を消しかねない（paintMealBar が両ボタンを mealSaving で止めている）。
       戻すのは下の3つの終端それぞれで行う（戻し漏れ＝保存ボタンが二度と押せない）。 */
    var seq0=mealSeq;
    var m=String((e&&e.message)||e);
    if(/不明なaction/.test(m)){
      setSync('保存失敗','err'); mealSetMsg_('');
      await SUDialog.alert('保存できませんでした。1文字も書き込んでいません。\n'+
        RM_SRV_OLD+'。\n（管理者向け：入居者マスタの Google の受け口を最新の版に貼り替えて、公開し直してください）');
      mealSaving=false; paintMealBar(); return;
    }
    /* ★§13: 失敗表示でも書けていることがある。getMealList で実物を突き合わせる（H2と同じ方針） */
    setSync('確認中…'); mealSetMsg_('保存の確認中…');
    apiGet({action:'getMealList'},30000).then(async function(d){
      /* ★この間に取り直しが走っていたら焼き付けない（mealRows が別物に差し替わっている。saveBulk の if(bulkRows) と同じ考え方） */
      if(seq0!==mealSeq){ mealSaving=false; paintMealBar(); return; }
      var v=verifyAppliedRows_(changes,(d&&d.rows)||[]);
      var aN=v.applied.length,kN=v.kept.length,ap={},x;
      for(x=0;x<v.applied.length;x++)ap[v.applied[x]]=1;
      for(var i2=0;i2<changes.length;i2++){
        var c=changes[i2]; if(!ap[String(c.id)]) continue;
        var r2=mealRowOf(c.id);
        if(r2){ var kk; for(kk in c.fields) r2[kk]=c.fields[kk]; }
        delete mealDirty[String(c.id)];
      }
      if(kN===0){ setSync('保存OK','ok'); toast('✅ 保存しました（応答は届きませんでしたが、全'+aN+'名分の保存を確認しました）'); }
      else{
        setSync('保存失敗','err');
        await SUDialog.alert('通信の応答が届かなかったため、保存の実物を確認しました。\n\n✅ 保存済み: '+aN+'名\n⚠️ 未保存: '+kN+'名（黄色のまま残しています）\n\n未保存の方は、もう一度「保存」を押してください。同じ値の上書きなので二重には反映されません。');
      }
      mealSetMsg_(''); mealSaving=false; paintMealBar(); renderRoster();
    }).catch(async function(){
      setSync('確認できず','err'); mealSetMsg_('');
      await SUDialog.alert('保存できたか確認できませんでした（通信が不安定です）。\n変更は黄色のまま残しています。\n\n電波の良い場所で、もう一度「保存」を押してください。同じ値の上書きなので二重には反映されません。');
      mealSaving=false; paintMealBar();
    });
  });
}

/* ── A3縦1枚を「いっぱいまで」使う（facesheet.html の同名関数の逐語コピー）──
   ①文字サイズ ②氏名列の幅（最長氏名が1行で収まる幅） ③余った高さを全行の上下余白へ配る
   ★このファイルでは【印刷の直前だけ】掛ける。画面はそのまま読める大きさ（--mfs 既定16px）で
     編集させる（小さい文字で入力させない・介護現場要件1）。 */
var MEAL_PAGE_MM = 8;
var MEAL_PRINT_W_PX = (297-MEAL_PAGE_MM*2) * 96 / 25.4;   // A3縦の印字可能幅 ≈1062px
var MEAL_PRINT_H_PX = (420-MEAL_PAGE_MM*2) * 96 / 25.4;   // 同 高さ ≈1527px
var MEAL_FS_MIN=7, MEAL_FS_MAX=22, MEAL_FS_STEP=0.25;
var MEAL_PV_BASE=0.3;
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
/* 氏名列を「最長氏名が1行で収まる幅」へ広げ、増えたぶんを MEAL_FLEX の5列から比のまま差し引く。
   1行に収まらない（上限16%を超える）時は false を返す。
   ★画面へ戻す時にも同じ計算を通す。基準値（9.65%）へ戻すだけだと、画面の16pxでは
     長いお名前が隣の列へはみ出して重なって描かれる（2026-08-24 レビュー指摘 M-3）。 */
function mealLayoutCols_(tbl,fs,nameRatio){
  var cols=tbl.querySelectorAll('col');
  if(cols.length!==MEAL_COLS.length) return true;
  if(nameRatio==null) nameRatio=mealNameRatio_(tbl);
  var innerW=tbl.clientWidth||MEAL_PRINT_W_PX;
  var needPx=nameRatio*fs + fs*0.5 + 3;        /* 文字幅＋左右padding(.25em×2)＋罫線と安全代 */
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
}
function fitMealSheet(){
  var sheet=$('mealSheet'); if(!sheet) return;
  if(!sheet.offsetParent) return;     /* 非表示のときは測らない（0px で「収まった」と誤判定する） */
  var tbl=sheet.querySelector('.mtbl'); if(!tbl) return;
  var cols=tbl.querySelectorAll('col');
  if(cols.length!==MEAL_COLS.length) return;
  var st=document.createElement('style');
  st.textContent='#mealSheet{width:'+Math.round(MEAL_PRINT_W_PX)+'px !important;max-width:none !important;'+
    'overflow:visible !important;padding:0 !important}'+
    '#mealSheet .mtbl{min-width:0 !important}'+
    '#mealSheet .meal-warn{display:none !important}';
  document.head.appendChild(st);

  var nameRatio=mealNameRatio_(tbl);
  var rowCnt=tbl.rows.length||1;
  var setFs=function(s){ sheet.style.setProperty('--mfs',s+'px') };
  var setPv=function(v){ sheet.style.setProperty('--mpv',(Math.round(v*1000)/1000)+'em') };
  var layout=function(fs){ return mealLayoutCols_(tbl,fs,nameRatio) };
  /* ★収まりの判定にも詰め方にも、印字可能高さの1%（約15px＝4mm）を安全代として残す。
     ぎりぎりまで使うと、測定時と実印刷のわずかな差で最終行が2枚目へ落ちる。
     「紙いっぱい」より「必ず1枚」を優先する（2026-08-24 レビュー指摘 M-1）。 */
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
  test(fs);
  tbl.classList.toggle('namewrap',!nameOk);
  var fillTo=fitH;
  var pv=MEAL_PV_BASE;
  if(heightOk){
    for(var t=0;t<8;t++){
      var gap=fillTo-sheet.offsetHeight;
      if(gap<2) break;
      pv+=(gap/(2*rowCnt))/fs;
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
  var warn=sheet.querySelector('.meal-warn'), msg='';
  if(!heightOk) msg='⚠️ 人数が多い（または備考が長い）ため、いちばん小さい文字でもA3縦1枚に収まりません。'+
      '検索で絞り込むか、2枚に分けて印刷してください。';
  else if(!nameOk) msg='⚠️ お名前が長い方がいるため、1行に収めきれませんでした（その方だけ2行になります）。'+
      'お名前の表記をご確認ください。';
  if(msg){
    if(!warn){ warn=document.createElement('div'); warn.className='meal-warn'; sheet.insertBefore(warn,sheet.firstChild); }
    warn.textContent=msg;
  }else if(warn){ warn.parentNode.removeChild(warn); }
  return {fs:fs, pv:pv, usedPct:usedPct, nameOk:nameOk, heightOk:heightOk};
}
/* 画面用の大きさへ戻す（印刷用に縮めたままだと、編集する文字が小さすぎる）。
   ★収まらない旨の警告(.meal-warn)は消さない。印刷する前に気づけるように画面へ残す。
   ★氏名列は基準値へ戻さず【画面の文字サイズで測り直す】。戻すだけだと長いお名前が
     隣の列へはみ出して重なる（nowrap＋table-layout:fixed のため）。 */
function mealScreenReset_(){
  var sheet=$('mealSheet'); if(!sheet) return;
  sheet.style.removeProperty('--mfs'); sheet.style.removeProperty('--mpv');
  var tbl=sheet.querySelector('.mtbl'); if(!tbl) return;
  if(!tbl.offsetParent) return;              /* 非表示なら測れない（0px で誤った幅を入れない） */
  var fs=parseFloat(getComputedStyle(tbl).fontSize)||16;
  tbl.classList.toggle('namewrap', !mealLayoutCols_(tbl,fs));
}
/* 「🖨️ A3縦で印刷」。用紙の指定は静的CSSに書かず、印刷の直前だけ注入して必ず外す
   （静的に書くと従来のA4印刷＝個票・誕生日一覧・A4様式まで用紙が変わる）。 */
function msMealPageOn(){
  if($('msMealPage')) return;
  var st=document.createElement('style');
  st.id='msMealPage';
  st.textContent='@media print{@page{size:A3 portrait;margin:'+MEAL_PAGE_MM+'mm}}';
  document.head.appendChild(st);   /* ページ冒頭の静的 @page より後ろへ足す＝後勝ち */
}
function msMealPageOff(){ var st=$('msMealPage'); if(st&&st.parentNode) st.parentNode.removeChild(st) }
function msPrintMeal(){
  if(!mealViewActive_()) return;
  fitMealSheet();                  /* 直前に測り直す（窓の幅・取得内容が変わっていることがある） */
  msMealPageOn();
  var off=function(){ msMealPageOff(); mealScreenReset_(); };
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
  }catch(e){}
  setTimeout(off,60000);           /* 保険: afterprint が来ないブラウザでも必ず戻す */
  window.print();
}
/* OSの印刷ショートカット（Cmd/Ctrl+P）とPDF出力は上の関数を通らない。
   ★食形態一覧を画面に出している時だけ同じ用紙指定を通す（他のビュー・詳細画面では何もしない）。 */
function msMealAfterPrint_(){ msMealPageOff(); if(mealViewActive_()) mealScreenReset_(); }
window.addEventListener('beforeprint',function(){
  if(!mealViewActive_()) return;
  fitMealSheet();
  msMealPageOn();
  setTimeout(msMealAfterPrint_,60000);   /* 保険その3: afterprint も matchMedia も来ない環境向け */
});
window.addEventListener('afterprint',msMealAfterPrint_);
/* 保険その2: afterprint が発火しない環境（一部のiPad等）向け。印刷メディアを抜けたら必ず外す。
   ★ボタン経路(msPrintMeal)は3経路で外すが、Cmd/Ctrl+P・PDF出力は上の beforeprint 経由なので、
     ここで同じ保険を張らないと A3 の用紙指定が残り、次に個票やA4様式を刷るとA3で出る
     （原則2・2026-08-24 レビュー指摘 H-2。既存の A4様式 _a4mq と同じ作法）。
   ★「抜けた」と読むのは beforeprint の後に matches:true を一度見た後の false だけ（上のボタン経路と同じ理由）。 */
var msMealMqSeen_=false;
(function(){
  try{
    if(!window.matchMedia) return;
    var mq=window.matchMedia('print');
    window.addEventListener('beforeprint',function(){ msMealMqSeen_=!!mq.matches; });
    var h=function(ev){ if(ev.matches){ msMealMqSeen_=true; return; } if(!msMealMqSeen_) return; msMealMqSeen_=false; msMealAfterPrint_(); };
    if(mq.addEventListener) mq.addEventListener('change',h); else if(mq.addListener) mq.addListener(h);
  }catch(e){}
})();
/* ── 編集画面の未保存の変更（2026-10-16 管理者指示・使いやすさ改善の第1弾）──
   従来は、入力の途中で「← 取消」・下のメニュー・ブラウザの戻る・再読み込みをすると、確かめずに消えていた。
   判定は「開いた時点の入力欄の中身」と「いまの中身」の比較だけ（保存の仕組み・collectForm には触れない）。
   ★行を足した・消した（家族・既往歴など）も、入力欄の数が変わるので変更として拾う。 */
var editSnap_=null;
function editSerial_(){
  var box=$('editBox'); if(!box) return '';
  return Array.prototype.map.call(box.querySelectorAll('input,select,textarea'),function(e){
    var v=(e.type==='checkbox'||e.type==='radio')?(e.checked?'1':'0'):String(e.value==null?'':e.value);
    return (e.getAttribute('data-k')||e.name||e.id||'')+'='+v;
  }).join('\u0001');
}
function editSnapTake_(){ try{ editSnap_=editSerial_(); }catch(e){ editSnap_=null; } }
function editDirty_(){
  var sc=$('sc-edit');
  if(!sc||!sc.classList.contains('on')||editSnap_===null) return false;
  try{ return editSerial_()!==editSnap_; }catch(e){ return false; }
}
/* 離れてよければ true。変更が無ければ何も聞かない（true をすぐ返す）。変更がある時は画面の中の窓の答え（約束）を返す（呼ぶ側が待つ・2026-11-13） */
function editLeaveOk_(fromPop){   /* fromPop: mcClose_ と同じ（「戻る」から呼ばれた時はブラウザの窓のまま聞き、true／false をすぐ返す） */
  if(!editDirty_()) return true;
  if(fromPop===true) return confirm('編集中の内容が保存されていません。\n移動すると、入力した内容は消えます。よろしいですか？');
  return SUDialog.confirm('編集中の内容が保存されていません。\n移動すると、入力した内容は消えます。よろしいですか？');
}
/* 見出しの「← メニュー」で離れる時の確かめ（2026-11-12 反証レビュー）。iOS Safari は beforeunload の確かめを出さないため、
   押した時に下の beforeunload と同じ条件（＋覆いの確かめと同じ rmGateDirty_）で聞く。「はい」の時は直後の beforeunload で二重に聞かない。
   ★条件は beforeunload の中と同じ。片方を変えたら両方を同じにする */
var rmMenuLeaveOk_=false;
function rmMenuLeaveDirty_(){
  try{
    var yjBusy=!!(yjSt&&((yjSt.cur&&yjSt.cur.writing)||yjDirty_()||yjSt.docs.some(function(x){ return x.status==='unsure'; })));
    if(typeof yjpBusy!=='undefined' && yjpBusy) yjBusy=true;
    if(mealDirtyCells() || (typeof mdDirty!=='undefined' && mdDirty) || editDirty_() || yjBusy) return true;
    return rmGateDirty_();
  }catch(e){ return false; }
}
document.addEventListener('click',function(e){
  var a=e.target&&e.target.closest?e.target.closest('a.su-menu-back'):null;
  if(!a||!rmMenuLeaveDirty_()) return;
  if(!confirm('保存していない変更があります。メニューへ移ると消えます。移りますか？')){ e.preventDefault(); return; }
  rmMenuLeaveOk_=true; setTimeout(function(){ rmMenuLeaveOk_=false; },3000);
});
/* 見出しの「使い方」で離れる時も、「← メニュー」と同じ判定で確かめる（代表者の決定 2026-11-13・iOS Safari は beforeunload の確かめを出さないため） */
document.addEventListener('click',function(e){
  var a=e.target&&e.target.closest?e.target.closest('a.su-help-link'):null;
  if(!a||!rmMenuLeaveDirty_()) return;
  if(!confirm('保存していない変更があります。使い方へ移ると消えます。移りますか？')){ e.preventDefault(); return; }
  rmMenuLeaveOk_=true; setTimeout(function(){ rmMenuLeaveOk_=false; },3000);
});
/* 未保存のまま閉じる・再読込するのを止める（メモリにしか無いため。原則4） */
window.addEventListener('beforeunload',function(e){
  if(rmMenuLeaveOk_) return;   /* 「← メニュー」の確かめで「はい」を押した直後は二重に聞かない（2026-11-12） */
  /* ★薬効辞書の未保存も対象。AIの下書きはメモリにしか無く、再読込・タブを閉じると消える
     （2026-09-04 に再描画で155件消えた件と同じ損失がリロード経路に残っていた） */
  /* ★編集画面の未保存も対象（2026-10-16） */
  /* ★薬情の取り込みの送信中・反映できたか確かめ中・確認表の印も対象（2026-10-22） */
  var yjBusy=!!(yjSt&&((yjSt.cur&&yjSt.cur.writing)||yjDirty_()||yjSt.docs.some(function(x){ return x.status==='unsure'; })));
  /* ★写真を「入れる」へ書いている間も対象（2026-10-23・途中で閉じると残りが書かれない） */
  if(typeof yjpBusy!=='undefined' && yjpBusy) yjBusy=true;
  if(!mealDirtyCells() && !(typeof mdDirty!=='undefined' && mdDirty) && !editDirty_() && !yjBusy) return;
  e.preventDefault(); e.returnValue='';
});

var curResident=null;
/* 詳細画面の編集・印刷ボタンの可否。取得できた本人がいる時だけ押せる。
   curResident に前の方が残ったままだと、読み込み中や取得失敗の画面から
   ✏️編集を押して【別人の編集フォーム】が開く（＝別人への上書き事故）。 */
function setViewActions(on){
  var e=$('editBtn'), p=$('printBtn'), a=$('a4Btn'), w=$('wiBtn');
  if(e)e.disabled=!on;
  if(p)p.disabled=!on;   // 印刷も同様。読み込み中・失敗の画面を帳票として出さない
  if(a)a.disabled=!on;   // A4様式も同様（前の方の様式を刷らせない）
  if(w)w.disabled=!on;   // その方らしさの紙も同様（2026-10-17）
}
function openResident(id){
  showScreen('view');
  saveOpenId(id);   // 再読み込みでこの方の画面に戻れるようにする（番号のみ保存）
  /* 前の方の情報を先に捨てる。取得成功時にだけ入れ直す */
  curResident=null; setViewActions(false); rmGenoMem_=null; if(window.RMPhoto) RMPhoto.reset();   // 家族構成図の届いた絵・顔写真も捨てる（開き直したら取り直す・統合 0056・顔写真は 2026-12-02）
  hospPend_={}; hospOpening_=String(id);   // 入院/退院の結果の控えは、この開き直しの間に届いた分だけを使う（2026-10-02）
  if(typeof yjlReset_==='function') yjlReset_();   // 薬情の反映記録は開き直すたびに取り直す（反映の直後も新しい記録が出る）（2026-10-24）
  $('viewBox').innerHTML='<div class="loading">読み込み中…</div>';
  if($('viewToc'))$('viewToc').hidden=true;   /* 前の方の目次を残さない（2026-10-16 第2弾） */
  paintHospBtn(null);   // 取得できるまでは入院トグルを出さない（前の人の状態で押させない）
  if(!rmOn_()){$('viewBox').innerHTML='<div class="empty">同期設定のURLが未設定です</div>';if(typeof rmNoUrlGuide_==='function'&&getDeviceRole()!=='field'&&$('viewBox').firstChild)$('viewBox').firstChild.appendChild(rmNoUrlGuide_());return}
  /* ★現場端末では取りに行かない（保険・2026-10-01）。ブロック表示の下で取りに行かない。この画面は現場端末では使えない */
  if(getDeviceRole()==='field') return;
  /* 薬効辞書（med_dict）も同時に取りに行く（2026-09-24 本人決定・案A）。
     ★先に呼ぶ＝本人の描画時点で「読み込み中」と分かる。届いたら mdPatchView_ が薬剤情報の欄だけ差し替える。
     ★現場端末では取らない（薬剤情報は現場に出さない。そもそもこの画面は現場端末では開けない） */
  if(getDeviceRole()!=='field') mdEnsure(false);
  /* ★出した時の世代。応答を待つ間に現場用へ切り替わったら、記録を入れない・画面を描かない・失敗表示もしない（2026-10-01） */
  var dg=devGen;
  /* ★開く回ごとの番号（2026-12-03 全体の見直し）。A さんの応答の前に B さんを開くと、遅れて届いた A さんが
     B さんの画面に出ていた（取得の失敗も B さんの画面を塗りつぶしていた）。番号が今の回と違えば捨てる */
  var myOpen=openResident.seq=(openResident.seq||0)+1;
  apiGetRetry({action:'getResident',id:id}).then(function(d){
    if(dg!==devGen) return;
    if(myOpen!==openResident.seq) return;
    var rec=(d&&d.record)||d;
    if(!rec||rec.id==null){var _ng=new Error('該当データなし');_ng.gone=true;throw _ng}
    hospApplyPend_(rec);   // 開き直す間に届いた入院/退院の結果が、この記録より新しければ当て直す（2026-10-02）
    curResident=rec; setViewActions(true); renderView(rec);
    /* デイ利用日（週間計画）を取り、届いたら画面のその欄だけ差し替える。
       ★A4様式もこの取得結果を使うので、ボタンを押した時には取得済み＝待ち時間が出ず、
         印刷ダイアログもクリック直後に開く（iPad 等でユーザー操作から離れた print() を避ける）。
       ★差し替える前に「いま開いている方」と一致するか確かめる（別人の値を出さない）。 */
    try{
      a4EnsureDayMap().then(function(){ patchDayUse(rec); }).catch(function(){});
    }catch(e2){}
  }).catch(function(e){
    if(dg!==devGen) return;   // 同上（切り替え後の失敗は画面に出さない）
    if(myOpen!==openResident.seq) return;   // 後から別の方を開いた＝この失敗は今の画面に出さない
    /* ★「その方がもう居ない」時だけ復元先を忘れる。通信失敗では忘れない（原則4・安全側）。
       忘れないと、圏外や同期停止のたびに次の再読み込みが一覧へ落ちて現在地を失う。 */
    if(e&&e.gone)saveOpenId(null);
    /* ★やり直す手段を必ず画面に置く。従来はこの文言だけで、ページを再読み込みするしか
       手が無かった（そして混み合う時間帯は再読み込みも同じ理由で失敗する） */
    $('viewBox').innerHTML='<div class="empty">取得に失敗しました: '+esc(e&&e.gone?String(e.message||''):rmErrWords_(e,'この方の取得'))+
      (e&&e.gone?'':'<div style="margin-top:12px"><button class="btn btn-sec" id="viewRetry" type="button">🔄 もう一度読み込む</button></div>'+
        '<div style="margin-top:8px;font-size:0.8125rem;color:var(--g6)">混み合う時間帯は、どなたかの保存が終わるまで数十秒かかることがあります。</div>')+
      '</div>';
    var rb=$('viewRetry'); if(rb)rb.addEventListener('click',function(){ openResident(id) });
  });
}

/* 詳細画面の「この方を各アプリで開く」行。
   同一オリジンで入居者単位に対応するアプリだけを出す（デイ利用表は一覧専用なので出さない）。
   別タブで開くので、マスタで見ていた内容を失わない。 */
/* リンクを出すアプリ → その入居者が「対象アプリ」に含まれている必要があるものの対応。
   同じ画面に「– 体重記録（対象外）」と出しながら体重管理へのリンクを出すのは矛盾で、
   受け側でも対象外は開けない。フェイスシート・ジェノグラムは全員が対象なので条件なし。 */
var PER_RESIDENT_TARGET={'weight-record.html':'weight','care-schedule.html':'schedule','../haiben-record/haiben-record.html':'excretion'};
function perResidentLinksHtml(r){
  if(!r||r.id==null||r.id==='')return '';
  var tg=Array.isArray(r.targetApps)?r.targetApps:defaultTargetApps();
  var items=[];
  for(var i=0;i<APP_LINKS.length;i++){
    var href=APP_LINKS[i].href;
    if(!Object.prototype.hasOwnProperty.call(PER_RESIDENT_APPS,href))continue;
    if(!appLinkShown(APP_LINKS[i]))continue;   // 施設に無い事業所だけのアプリ（通所の無い施設の計画書）は出さない（2026-12-13）
    var need=PER_RESIDENT_TARGET[href];
    if(need&&tg.indexOf(need)<0)continue;   // 対象外のアプリへは導線を出さない
    items.push(APP_LINKS[i]);
  }
  if(!items.length)return '';
  var nm=r.name||'';
  var body=items.map(function(a){
    return '<a class="rlink" target="_blank" rel="noopener" href="'+esc(residentLink(a.href,r.id,nm))+'">'+
           esc(a.ic)+' '+esc(facFill(a.name))+'</a>';
  }).join('');
  /* 印刷ではセクションごと消す。リンクだけ消すと、罫線付きの見出しと空箱が全員分の帳票に残る。 */
  /* 2026-08-14 指示: 縦書き見出し（約170pxの高さの原因）をやめ、ボタン高さに圧縮した横並びの帯にする。
     リンクのタップ領域44px（HIG）は維持する */
  return '<div class="sec sec-applinks"><div class="sec-body" style="display:flex;gap:8px;flex-wrap:wrap;padding:4px 8px;align-items:center">'+
         '<span style="font-size: 0.8125rem;color:var(--g7);font-weight:700">この方を各アプリで開く</span>'+body+'</div></div>';
}
/* cls は任意。印刷で消す欄に 'noprint-cell' を付ける（既存の呼び出しは第4引数なし＝従来どおり） */
function cell(lab,val,big,cls){return'<div class="cell'+(cls?(' '+cls):'')+'"><span class="lab">'+esc(lab)+'</span><span class="val'+(big?' big':'')+'">'+esc(val||'　')+'</span></div>'}

/* ═══════════ 入居者基本情報（外部様式）── 正規化と旧データからの変換 ═══════════
   方針（2026-08-12）:
   ・保存済みの新項目があれば【必ずそれを優先】する。旧値からの推定と混ぜない
     （混ぜると、人が外したチェックが次の表示で復活する＝消したのに戻る）
   ・旧値からの変換は「機械的に確実な分だけ」。曖昧なものは空のままにする
     （例: 入浴の「一般浴」から入浴場所は決められない。誤ったチェックは記録の誤り）
   ・変換は【表示のためだけ】。ここで保存はしない。編集画面を開いて保存した時に確定する
   ・置き換えた元の値は bfLegacy() が「移行前の記載」として返す（画面のみ・データは消さない） */
function bfObj(v){ return (v && typeof v==='object' && !Array.isArray(v)) ? v : {}; }
function bfArr(v){ return Array.isArray(v) ? v : []; }
function bfHas(s,re){ return re.test(String(s==null?'':s)); }
function bfStr(v){ return String(v==null?'':v).trim(); }
function bfCount(o){ return Object.keys(bfObj(o)).length; }
/* 自立／見守り／一部介助／全介助 のどれかへ寄せる。判定できなければ '' を返す */
function bfLevelOf(s){
  var t=bfStr(s);
  if(!t) return '';
  if(/全介助|寝たきり/.test(t))            return 'full';
  if(/一部介助|部分介助/.test(t))          return 'part';
  if(/見守り|声かけ|手渡し/.test(t))       return 'watch';
  if(/自立|独歩|自己管理|問題なし/.test(t)) return 'self';
  return '';
}
/* 認知症自立度の表記ゆれを正す。「Ⅲa」と「IIIa」が混在すると選択肢に一致せず、
   選択式に切り替わらない（＝様式化した意味が無い）。
   ★文字列【全体】が変換形と一致する時だけ直す。「Ⅲa（H30判定）」のような
     補足つきの記載は1文字も触らず、そのまま文字入力として残す（勝手に削らない・原則6）。 */
var BF_RANK_ALIAS={'I':'Ⅰ','II':'Ⅱ','III':'Ⅲ','IV':'Ⅳ','Ⅰ':'Ⅰ','Ⅱ':'Ⅱ','Ⅲ':'Ⅲ','Ⅳ':'Ⅳ'};
function bfNormRank(s){
  var t=bfStr(s);
  if(t==='' || BF_DEMENTIA_RANKS.indexOf(t)>0) return t;
  var m=/^([IVⅠⅡⅢⅣ]+)\s*([ab]?)$/i.exec(t);
  if(!m) return t;
  var head=BF_RANK_ALIAS[m[1].toUpperCase()] || BF_RANK_ALIAS[m[1]];
  if(!head) return t;
  var cand=head+(m[2]||'').toLowerCase();
  return BF_DEMENTIA_RANKS.indexOf(cand)>0 ? cand : t;
}
/* 表示用に正規化した1名分を返す（純関数・引数を書き換えない） */
function bfView(r){
  r=r||{};
  var v={};
  v.diseases  = bfArr(r.diseases).filter(function(d){ return d && (bfStr(d.name)||bfStr(d.onset)||bfStr(d.hospital)); });
  v.services  = bfObj(r.services);
  v.bpsd      = bfObj(r.bpsd);
  v.night     = bfObj(r.night);
  /* ★様式を一度でも保存したら、旧データからの推定を【全部止める】。
       止めないと「—（未選択）」に戻した項目が旧自由文から毎回復活し、選び直せない。
       未入力（まだ様式を触っていない）と、明示的に空（人が空にした）を区別する
       ＝multi-device-sync 原則4。 */
  var derive = !r.bfSaved;
  var g = bfObj(r.adlGrid);
  v.adlGrid = { move:    g.move    || (derive ? bfLevelOf(r.mobility)  : ''),
                oral:    g.oral    || '',
                meal:    g.meal    || '',
                bath:    g.bath    || '',
                excrete: g.excrete || (derive ? bfLevelOf(r.excretion) : '') };
  /* 補助チェックは「保存済みが1つでもあれば、それが人の意思」＝推定を足さない */
  v.moveAid = bfObj(r.moveAid);
  if(derive && !bfCount(v.moveAid)){
    v.moveAid={};
    if(bfHas(r.mobility,/歩行器/))        v.moveAid.walker=true;
    if(bfHas(r.mobility,/車椅子|車いす/)) v.moveAid.wheelchair=true;
  }
  v.excreteWay = bfObj(r.excreteWay);
  if(derive && !bfCount(v.excreteWay)){
    v.excreteWay={};
    if(bfHas(r.excretion,/おむつ|オムツ/))  v.excreteWay.diaper=true;
    if(bfHas(r.excretion,/ポータブル|PWC/)) v.excreteWay.pwc=true;
    if(bfHas(r.excretion,/カテーテル/))     v.excreteWay.catheter=true;
  }
  v.bathPlace = bfObj(r.bathPlace);
  if(derive && !bfCount(v.bathPlace)){
    v.bathPlace={};
    if(bfHas(r.bath,/清拭/)) v.bathPlace.wipe=true;   /* 一般浴・機械浴からは場所を決めない */
  }
  v.medLevel   = bfStr(r.medLevel)   || (derive ? (bfLevelOf(r.medAssist)||bfLevelOf(r.medMgmt)) : '');
  /* 薬の有無だけは確実に決まる（定期薬が入っていれば「有」）。ただし保存後は人の入力を尊重する */
  v.medExists  = bfStr(r.medExists)  || (derive && bfStr(r.medsRegular) ? '有' : '');
  v.medContent = bfStr(r.medContent);
  v.commLevel  = bfStr(r.commLevel);            /* 自由文からは推定しない */
  v.dementia   = bfNormRank(r.dementia);        /* 既存キーをそのまま使う（自立度） */
  v.dementiaKnown  = BF_DEMENTIA_RANKS.indexOf(v.dementia) > 0;
  v.dementiaExists = bfStr(r.dementiaExists) || (derive && (v.dementia||bfStr(r.dementiaType)) ? '有' : '');
  v.bedriddenRank      = bfStr(r.bedriddenRank);
  v.shortMemory        = bfStr(r.shortMemory);
  v.decisionAbility    = bfStr(r.decisionAbility);
  v.communicateAbility = bfStr(r.communicateAbility);
  /* ★睡眠薬の【薬剤名】は night の中に入れない。night は現場タブレットの安全情報に
       含める（夜勤の判断に要る）が、getSection はオブジェクトを丸ごと返すため、
       中に薬剤名を置くと現場端末へ実処方が渡ってしまう（安全情報は「服薬の薬剤名は含めない」契約）。
       トップレベルの別キーにして、SAFE_FIELDS に入れないことで確実に止める。 */
  v.nightSleepMed = bfStr(r.nightSleepMed);
  v.formNote    = bfStr(r.formNote);
  v.infoConsent = !!r.infoConsent;
  return v;
}
/* 新様式に置き換えた「元の記載」。空のものは出さない。画面だけに出し、印刷には載せない */
/* 様式で新設した18キー。入力欄が描画されていない時の温存に使う */
var BF_FORM_KEYS=['diseases','services','adlGrid','moveAid','bathPlace','excreteWay',
  'medLevel','medExists','medContent','commLevel',
  'dementiaExists','shortMemory','decisionAbility','communicateAbility','bpsd','night',
  'nightSleepMed','formNote','infoConsent',
  /* 「様式を一度でも保存したか」。旧データからの推定を止めるための印。
     これが無いと、利用者が「—（未選択）」に戻しても次の表示で旧自由文から復活する
     ＝選び直せない（multi-device-sync 原則4「未入力」と「明示的に空」を区別する）。 */
  'bfSaved'];
var BF_LEGACY_KEYS=[['currentDiseases','治療中の病気'],['mobility','移動'],['excretion','排泄'],
  ['bath','入浴'],['medMgmt','服薬 管理方法'],['medAssist','服薬介助'],['problemBehavior','問題行動 等']];
/* デイ利用日（旧 dayUse）を1行に畳む。2026-08-19 に入力欄を廃止した（表示は3枚の紙とも
   週間計画から出すようになったため・管理者の裁定＝案②）。
   ★曜日→時間帯のオブジェクトなので BF_LEGACY_KEYS（文字列キーの表）には入れられない。
   ★元の値は書き換えない。移行前の記載は「人が元の記載を確かめるためのもの」なので、
     見た目のために改行を「/」へ潰す以外は1文字も触らない。 */
function bfLegacyDayUse(d){
  d=(d&&typeof d==='object'&&!Array.isArray(d))?d:{};
  return DAYUSE_KEYS.map(function(p){
    /* 元データは「9-」で改行して「16」と続く【縦書き】（旧スプレッドシート由来・実測）。
       ハイフンで切れている改行は詰めて 9-16 に戻し、それ以外の改行は「/」で区切る
       （2つの時間帯が並んでいる時に 9-1315-17 のような読めない文字列にしないため）。 */
    var v=bfStr(d[p[0]]).split(/\s*\n\s*/).reduce(function(a,x){
      if(!a)return x;
      return a+((/-$/.test(a)||/^-/.test(x))?'':'/')+x;
    },'');
    return v?(p[1]+' '+v):'';
  }).filter(String).join('　');
}
function bfLegacy(r){
  r=r||{};
  var out=BF_LEGACY_KEYS.map(function(p){ return {label:p[1], value:bfStr(r[p[0]])}; })
                        .filter(function(x){ return x.value!==''; });
  var du=bfLegacyDayUse(r.dayUse);
  if(du)out.push({label:'デイ利用日', value:du});
  return out;
}
/* ── 描画部品（詳細画面＝印刷面で共用） ── */
/* ★□は固定寸法（12px）なので、✓を入れても入れなくても幅は動かない。
     そのため未チェック時は✓を【出さない】。透明の✓を置くと、画面読み上げと
     コピー＆ペーストで全項目が「✓」になり、チェック済みと区別できなくなる。
   ★これは【表示専用】でクリックできない。role="checkbox" にすると読み上げが
     「操作できるチェックボックス」と案内してしまうので img＋aria-label で状態を読ませる
     （太字＝色以外の手がかりも併用・介護現場要件4） */
function bfCk(on,label){
  return '<span class="bfck'+(on?' on':'')+'" role="img" aria-label="'+esc(label)+(on?'（該当）':'（該当なし）')+'">'+
         '<i aria-hidden="true">'+(on?'✓':'')+'</i>'+esc(label)+'</span>';
}
/* 4段階のセルを1行ぶん。選ばれていない段階も枠だけ出す（様式と同じ見え方にする） */
function bfLevelCells(cur){
  return BF_LEVELS.map(function(p){
    return '<td class="bfc">'+(cur===p[0]?'<i class="bfmark">✓</i>':'')+'</td>';
  }).join('');
}
function bfChkList(defs,obj){
  obj=bfObj(obj);
  return defs.map(function(p){ return bfCk(!!obj[p[0]], p[1]); }).join('');
}
/* 補足の自由文（様式の「（　　）」に相当）。空なら1文字も出さない＝行の高さを増やさない */
function bfNote(o){
  var n=bfStr(bfObj(o).note);
  return n ? '<span style="margin-left:2px;font-size:0.875rem">（'+esc(n)+'）</span>' : '';
}
/* ── 編集フォームの部品 ──
   data-bfck / data-bftx / data-bfsel / data-bfradio に「ドット区切りのパス」を持たせ、
   collectForm が bfSet() で組み立てる。項目ごとに回収コードを書かない（増やす時の抜けを防ぐ）。 */
function bfSet(root,path,val){
  var parts=String(path).split('.'), cur=root, i, k;
  for(i=0;i<parts.length-1;i++){
    k=parts[i];
    if(cur[k]==null || typeof cur[k]!=='object') cur[k] = /^\d+$/.test(parts[i+1]) ? [] : {};
    cur=cur[k];
  }
  cur[parts[parts.length-1]]=val;
}
/* チェックが外れた項目・空文字は持たない（保存を小さく保ち、false の山を作らない） */
function bfPrune(o){
  o=bfObj(o); var out={};
  Object.keys(o).forEach(function(k){
    var v=o[k];
    if(v===true) out[k]=true;
    else if(typeof v==='string' && v.trim()!=='') out[k]=v.trim();
  });
  return out;
}
function bfEditCk(path,label,on){
  return '<label class="bfe"><input type="checkbox" data-bfck="'+esc(path)+'"'+(on?' checked':'')+'>'+esc(label)+'</label>';
}
/* ★placeholder だけに頼らない。見出しの無い入力欄なので aria-label を必ず付ける（HIG フォーム） */
function bfEditTx(path,val,ph,w){
  return '<input class="bfet" type="text" data-bftx="'+esc(path)+'" value="'+esc(bfStr(val))+'"'+
         ' placeholder="'+esc(ph||'')+'" aria-label="'+esc(ph||path)+'"'+(w?(' style="width:'+w+'"'):'')+'>';
}
function bfEditSel(path,val,opts){
  return '<select class="bfes" data-bfsel="'+esc(path)+'">'+opts.map(function(o){
    return '<option value="'+esc(o)+'"'+(bfStr(val)===o?' selected':'')+'>'+esc(o===''?'—':o)+'</option>';
  }).join('')+'</select>';
}
/* 4段階のラジオ。「—」で未選択に戻せるようにする（選び直せないと誤入力が直せない） */
function bfEditLevel(path,cur){
  var nm='bfr_'+String(path).replace(/[^A-Za-z0-9]/g,'_');
  return '<label class="bfe"><input type="radio" name="'+nm+'" data-bfradio="'+esc(path)+'" value=""'+(!cur?' checked':'')+'>—</label>'+
    BF_LEVELS.map(function(p){
      return '<label class="bfe"><input type="radio" name="'+nm+'" data-bfradio="'+esc(path)+'" value="'+p[0]+'"'+(cur===p[0]?' checked':'')+'>'+esc(p[1])+'</label>';
    }).join('');
}
function bfEditRow(label,body){
  return '<div class="bfe-row"><span class="bfe-lab">'+esc(label)+'</span><span class="bfe-body">'+body+'</span></div>';
}
function bfDisRowsEdit(list,startIdx){
  var base=startIdx||0;
  return list.map(function(d,n){
    d=d||{}; var i=base+n;
    return '<div class="bfe-row"><span class="bfe-lab">'+(i+1)+'</span><span class="bfe-body">'+
      bfEditTx('diseases.'+i+'.name',d.name,'既往歴','30%')+
      bfEditTx('diseases.'+i+'.onset',d.onset,'発症時期','22%')+
      bfEditTx('diseases.'+i+'.hospital',d.hospital,'医療機関','38%')+
    '</span></div>';
  }).join('');
}
function bfEditTa(path,val,ph){
  return '<textarea class="bfet" data-bftx="'+esc(path)+'" rows="2" placeholder="'+esc(ph||'')+'" style="width:100%">'+esc(bfStr(val))+'</textarea>';
}
/* 義歯は既存キー denture（無/有/部分義歯/総義歯）をそのまま使う。新しいキーを増やさない */
function bfDenture(v){
  var t=bfStr(v), has=(t!=='' && t!=='無');
  return '<span style="font-size:0.875rem;margin-right:6px">義歯:</span>'+bfCk(has,'有')+bfCk(t==='無','無')+
         ((t==='部分義歯'||t==='総義歯') ? '<span style="font-size:0.875rem">（'+esc(t)+'）</span>' : '');
}
/* 様式ぶんの編集UIをまとめて返す（openEdit から1回だけ呼ぶ）。
   ★既存キー（denture・dementia・bedriddenRank・commNotes）は従来の data-k のまま使う。
     新しいキーを作って二重管理にしない。 */
function bfEditHtml(r){
  var v=bfView(r);
  var dis=v.diseases.slice(); while(dis.length<3) dis.push({});
  var H='<div class="cd"><div class="fgroup"><h3>入居者基本情報（様式）</h3>'+
    '<p class="muted" style="margin:-4px 0 10px">外部からいただく「入居者基本情報」と同じ並び・同じチェックです。'+
    '空欄のままでも保存できます。</p>';
  H+='<h4 class="bfe-h">既往歴・発症時期・医療機関</h4>'+
     '<div id="bfDisList">'+bfDisRowsEdit(dis)+'</div>'+
     '<button class="btn btn-sec" id="bfDisAdd" type="button">＋ 既往歴を追加</button>'+
     '<p class="muted" style="margin-top:4px">要らない行は3つとも空にしてください（空の行は保存されません）。</p>';
  H+='<h4 class="bfe-h">介護保険等サービス利用状況（利用頻度等）</h4><div class="bfe-svc">'+
    BF_SERVICES.map(function(p){
      var s=bfObj(v.services[p[0]]);
      return '<div class="bfe-svc1">'+bfEditCk('services.'+p[0]+'.on',p[1],!!s.on)+
             bfEditTx('services.'+p[0]+'.name',s.name,'事業所名')+'</div>';
    }).join('')+'</div>';
  H+='<h4 class="bfe-h">ADL</h4>';
  H+=bfEditRow('移動方法', bfEditLevel('adlGrid.move',v.adlGrid.move)+'<br>'+
      bfEditCk('moveAid.walker','歩行器',!!v.moveAid.walker)+
      bfEditCk('moveAid.wheelchair','車いす',!!v.moveAid.wheelchair)+
      bfEditTx('moveAid.note',v.moveAid.note,'補足'));
  H+=bfEditRow('口腔清潔', bfEditLevel('adlGrid.oral',v.adlGrid.oral)+'<br>'+
      /* 選択肢は移動前（食事欄）と同じまま。空欄を足すと、これまで自動的に「無」が入っていた
         方が未記入になる＝依頼外の挙動変更になるため足さない */
      '<span class="bfe-inline">'+fld('denture','義歯',r.denture,'select',['無','有','部分義歯','総義歯'])+'</span>');
  H+=bfEditRow('食事', bfEditLevel('adlGrid.meal',v.adlGrid.meal)+
      '<br><span class="muted">食事形態（主食・副食・形態・とろみ）は下の「食事」欄で入力します。</span>');
  H+=bfEditRow('入浴', bfEditLevel('adlGrid.bath',v.adlGrid.bath)+'<br>'+
      BF_BATH_PLACE.map(function(p){return bfEditCk('bathPlace.'+p[0],p[1],!!v.bathPlace[p[0]])}).join('')+
      bfEditTx('bathPlace.note',v.bathPlace.note,'補足'));
  H+=bfEditRow('排泄', bfEditLevel('adlGrid.excrete',v.adlGrid.excrete)+'<br>'+
      BF_EXCRETE_WAY.map(function(p){return bfEditCk('excreteWay.'+p[0],p[1],!!v.excreteWay[p[0]])}).join('')+
      bfEditTx('excreteWay.note',v.excreteWay.note,'補足'));
  H+='<h4 class="bfe-h">服薬管理</h4>';
  H+=bfEditRow('服薬管理', bfEditLevel('medLevel',v.medLevel)+'<br>'+
      '<span class="bfe-inline">薬の有無 '+bfEditSel('medExists',v.medExists,BF_YESNO)+
      '　内容 '+bfEditSel('medContent',v.medContent,BF_MED_CONTENT)+'</span>');
  H+='<h4 class="bfe-h">コミュニケーション</h4>';
  H+=bfEditRow('コミュニケーション', '<span class="bfe-inline">'+bfEditSel('commLevel',v.commLevel,BF_COMM_LEVEL)+'</span>')+
     fld('commNotes','配慮の内容',r.commNotes,'textarea');
  H+='<h4 class="bfe-h">認知症状等</h4><div class="fgrid">'+
      /* 認知症自立度は選択式にした。既存の記載が選択肢に無い場合だけ文字入力のまま出す
         （選択式に強制すると、選べない記載が保存で消える） */
      (( !bfStr(r.dementia) || v.dementiaKnown )
        ? fld('dementia','認知症自立度',v.dementia,'select',BF_DEMENTIA_RANKS)   /* 表記ゆれを正した値で選ぶ */
        : fld('dementia','認知症自立度（元の記載のまま）',r.dementia))+          /* 選択肢に無い記載は触らない */
      fld('bedriddenRank','障害高齢者の日常生活自立度',r.bedriddenRank,'select',['','J1','J2','A1','A2','B1','B2','C1','C2'])+
    '</div>'+
    '<div class="fgrid fg-rest fg-nin">'+
      '<div class="fld"><label>認知症状</label>'+bfEditSel('dementiaExists',v.dementiaExists,BF_YESNO)+'</div>'+
      '<div class="fld"><label>短期記憶</label>'+bfEditSel('shortMemory',v.shortMemory,BF_SHORT_MEMORY)+'</div>'+
      '<div class="fld"><label>意思決定</label>'+bfEditSel('decisionAbility',v.decisionAbility,BF_DECISION)+'</div>'+
      '<div class="fld"><label>伝達能力</label>'+bfEditSel('communicateAbility',v.communicateAbility,BF_TRANSMIT)+'</div>'+
    '</div>';
  H+=bfEditRow('行動・心理症状',
      BF_BPSD.map(function(p){return bfEditCk('bpsd.'+p[0],p[1],!!v.bpsd[p[0]])}).join('')+
      bfEditTx('bpsd.note',v.bpsd.note,'その他の内容'));
  H+='<h4 class="bfe-h">夜間の状態</h4>';
  H+=bfEditRow('夜間の状態',
      bfEditCk('night.sleepMed','睡眠薬使用有',!!v.night.sleepMed)+
      /* 薬剤名は night の外（現場タブレットへ渡さないため。bfView のコメント参照） */
      bfEditTx('nightSleepMed',v.nightSleepMed,'薬剤名（睡眠薬）')+'<br>'+
      BF_NIGHT.map(function(p){return bfEditCk('night.'+p[0],p[1],!!v.night[p[0]])}).join('')+
      bfEditTx('night.note',v.night.note,'補足'));
  H+='<h4 class="bfe-h">備考・同意</h4>'+
     bfEditTa('formNote',v.formNote,'様式の備考欄')+
     '<div style="margin-top:6px">'+bfEditCk('infoConsent','この情報を提供することについて、ご本人またはご家族から同意を頂いています。',v.infoConsent)+'</div>';
  return H+'</div></div>';
}
/* ── 薬剤情報（定期）を「薬剤｜効果・効能」の2列で描く（2026-08-11 追加）──
   効能は表示のたびに引き直す【参考表示】で、保存はしない。
   ★2026-09-24 本人決定（案A）: 効能の正本を med_dict（薬剤師確認）へ一本化した。
     引き方は MedsEffect.resolveLines の1本だけ（A3・フェイスシートと同じ）。
     med_dict に無い薬だけ予備辞書（meds-effect-dict.js）で埋め、＊（未確認）を付ける。
   ★保存データは1文字も増えない。表示のたびに引き直すので、辞書を直せば全員に即反映される。
   ★次のどれかに当たる時は、従来どおり1列のまま出す:
     ①部品が古い・読めない ②薬剤情報が空 ③1行も引けなかった ④行数がずれた
     ⑤med_dict を取れていない（本人決定 Q1: 予備辞書だけで埋めない。画面にだけ理由を出す）
     — 全行が「—」に見えると「効能の無い薬ばかり」と誤読されるため、列そのものを作らない。 */
/* 1行を「薬剤名＝お薬110番へのリンク」＋残り（用量・用法）に分けて組み立てる。
   薬剤名を取り出せない行（注記・空行）はそのまま文字として出す。 */
function medsLineHtml(line){
  var raw = String(line == null ? '' : line);
  if(!raw.trim()) return '　';
  var w = medsDrugRun(raw), q = medsDrugQuery(raw);
  if(!w || !q) return esc(raw);
  var idx = raw.indexOf(w);
  if(idx < 0) return esc(raw);
  return esc(raw.slice(0, idx))
    + '<a class="mlink" href="'+esc(okusuriKeggUrl(q))+'" target="_blank" rel="noopener noreferrer"'
    + ' data-q="'+esc(q)+'" title="お薬110番で「'+esc(q)+'」を調べる">'+esc(w)+'</a>'
    + esc(raw.slice(idx + w.length));
}
/* map は省略時に画面の mdMap を使う。null（未取得・取得失敗）なら1列（上の⑤）。 */
function medsRegularCell(text, map){
  if(arguments.length<2) map=mdMap;
  var raw = String(text == null ? '' : text);
  var plain = '<span class="lab">■薬剤情報（定期）■</span><div class="fulltext">'+esc(raw||'　')+'</div>';
  if(!raw.trim()) return plain;
  /* ① 部品が古い。★1列で出し、理由は画面だけ（紙には足さない） */
  if(!medsFxOk_()) return plain+(getDeviceRole()==='field'?'':'<div class="meds-note" role="status">'+esc(MEDS_FX_STALE_NOTE)+'</div>');
  /* ⑤ 取れていない。★紙には何も足さない（理由は画面だけ・meds-note は印刷で消える）。
     取得中は「読み込み中」、失敗なら「省略しています」。届いたら mdPatchView_ が差し替える。 */
  if(!map){
    var why = mdLoading ? '薬効辞書を読み込み中…'
      : (getDeviceRole()==='field' ? '' : '薬効辞書を読み込めないため効能欄を省略しています'+(mdErr?('（'+mdErr+'）'):''));
    return plain+(why?('<div class="meds-note" role="status">'+esc(why)+'</div>'):'');
  }
  var lines, effs;
  try{
    lines = raw.replace(/\r\n/g,'\n').split('\n');
    effs  = MedsEffect.resolveLines(raw, map);
  }catch(e){ return plain; }
  /* 行数がずれたら【別の薬の効能が並ぶ】ので、その時は必ず1列へ戻す */
  if(!Array.isArray(effs) || effs.length !== lines.length) return plain;
  var hit = false, mark = false;
  for(var k=0;k<effs.length;k++){
    if(effs[k].src==='dict'||effs[k].src==='static') hit = true;
    if(effs[k].mark) mark = true;
  }
  if(!hit) return plain;
  var h = '<div class="meds2">'+
    '<div class="meds2-h">■薬剤情報（定期）■</div>'+
    '<div class="meds2-h">効果・効能</div>';
  for(var i=0;i<lines.length;i++){
    var t = effs[i].text;
    h += '<div class="meds2-d">'+medsLineHtml(lines[i])+'</div>'+
         '<div class="meds2-e">'+((t && t!=='—') ? esc(t+effs[i].mark) : '<span class="meds2-na">—</span>')+'</div>';
  }
  /* ＊の凡例は列見出しに書かず、表の下の脚注に置く（2026-09-24 本人決定）。＊が無ければ出さない */
  /* 紙では「＊＝薬剤師が未確認の効能」を出さず、「＊ 最新情報はお薬手帳等を確認してください」を出す（2026-12-08 本人指示・印刷 CSS で切り替え） */
  return h+'</div>'+(mark?('<div class="meds2-ft"><span class="meds2-ft-scr">'+esc(MEDS_MARK_NOTE)+'</span><span class="meds2-ft-prt">'+esc(MEDS_MARK_PRINT_NOTE)+'</span></div>'):'');
}
/* med_dict が届いた後に、詳細画面の薬剤情報セルの【中身だけ】を差し替える。
   ★画面全体を描き直さない。描き直しは入力中の値を消しうる（mdEdits の教訓・2026-09-04）。
   ★詳細画面を開いている時・いま開いている方の欄だけ（data-meds-id で持ち主を確かめる。
     patchDayUse と同じ守り＝待っているあいだに別の方へ移っていても別人の欄へ書かない）。
     編集画面（sc-edit）を開いている時は何もしない。 */
function mdPatchView_(){
  if(!curResident||curResident.id==null) return;
  var sc=$('sc-view'); if(!sc||!sc.classList.contains('on')) return;
  var key=String(curResident.id);
  Array.prototype.forEach.call(document.querySelectorAll('#viewBox .meds-reg'),function(c){
    if(c.getAttribute('data-meds-id')===key) c.innerHTML=medsRegularCell(curResident.medsRegular);
  });
}
/* ═══════════ 効能辞書の点検（2026-08-11 追加）═══════════
 * 実データに対して次の3つを数える。**読み取りだけで1文字も書かない。**
 *   ① 何行に効能を当てられたか（辞書の的中率）
 *      ★2026-09-24: 画面・紙と同じ MedsEffect.resolveLines（med_dict ＋予備辞書）で数える。
 *        予備辞書だけで数えると、画面に出ている効能と点検の数字が食い違う。
 *   ② 辞書に無かった薬剤名（そのまま渡せば次回の辞書に足せる）
 *   ③ A4印刷で【2列にしたせいで折り返す】行がどれだけあるか（原則2 の実測）
 * ★氏名は画面にもログにも出さない。件数と薬剤名だけを扱う。
 * ★薬の項目だけを返す meds_view セクションで取る（medical は病名まで返すので使わない）。 */
var medsAuditBusy=false, medsAuditStop=false;
/* ── お薬110番（ハイパー薬事典）で薬剤名を引く（2026-08-11 追加・2026-11-03 サーバーで先に調べる形へ）──
   ★飛ぶのは【薬剤名だけ】。入居者の氏名・居室・その他の情報は1文字も送らない。
   ★2026-11-03 本人指示「サーバー側で先に検索する仕組みも作って」・実測で分かったこと:
     今までの「クリック時に Shift_JIS のフォームを組んでお薬110番へ POST する」形は、
     画面の CSP（form-action 'self'・2026-10-15 #121）で送信が止まり、空白のタブだけが開いていた。
     CSP を緩めても、https の画面から http のサイトへのフォームは Chrome が「安全でないフォーム」の警告画面を出す。
     そこでフォームはやめ、care-backend の受け口 okusuri-search（お薬110番を代わりに検索する）に薬名の幹を送り、
       ・薬のページが1つ（同じ成分の製品はみな同じページ）→ そのページを直接開く
       ・2つ以上（例「ロキソ」→ 飲み薬と貼り薬）→ 開いたタブに候補（品名）を並べる
       ・0品目（新しい薬・先発品だけの薬の一般名）・受け口に届かない・6秒で返らない → KEGG の医薬品の検索を開く
     ページへ直接移すのはフォームではないので、CSP にも Chrome の警告にもかからない（実測）。
   ★待つ間に新しいタブを開くのはクリックの直後（後から開くとポップアップとして塞がれる）。
     ポップアップを塞いでいる端末では、リンクそのもの（KEGG の検索・target=_blank）が開く。JS が動かない時も同じ。 */
var OKUSURI_FIND = 'https://jhbernqawjrzqwrmqrih.supabase.co/functions/v1/okusuri-search';
var OKUSURI_KEY  = 'sb_publishable_D8mWQenb7E8q7q6On45HaQ_GKxAE_zI';   /* su-auth.js と同じ公開用の鍵（これだけでは何も読めない） */
var OKUSURI_WAIT_MS = 6000;
var OKUSURI_PAGE_RE = /^http:\/\/www\.okusuri110\.jp\/pc\/dwm\/[a-z0-9\/]+\.html$/;
function okusuriKeggUrl(q){
  return 'https://www.kegg.jp/medicus-bin/search_drug?display=med&search_keyword=' + encodeURIComponent(String(q || ''));
}
/* サイトの仕様: 全角カタカナ・漢字で3字以上、先頭一致。
   行の先頭から続くカタカナ・長音・漢字だけを取る（英字・数字・空白が来たら止める）。
   「（院外）…」のような注記や「1錠 朝」はここで空になり、リンクを作らない。
   ★2026-11-03 本人指示（リンクが切れている）: 取った語をそのまま送ると「該当がありません」になる行があった。
     サイトの品名は「アムロジピンOD錠」「ドネペジル塩酸塩OD錠」の形で、一般名処方の
     「口腔内崩壊錠」「腸溶性口腔内崩壊錠」は品名に無い（実測で0件）。
     そこで【送る語】は末尾の剤形（錠・カプセル・口腔内崩壊錠…）と塩（塩酸塩・ナトリウム…）を落とした
     薬の名前の幹にする（先頭一致なので幹で引けば、その薬の全規格が並ぶ）。落とすのは3字以上残る時だけ。
     「散」だけは落とさない（抑肝散・五苓散が別の語になる）。
     行頭の「・」「1)」のような箇条の印は飛ばす（印があるだけでリンクが出なかった）。印の後はカタカナを含む語だけ（注記を送らない）。
     塩の Ca・Na は落とす（サイトは「ポリスチレンスルホン酸Ca」の形で、残すと0件）。結果の一覧に両方が品名で並ぶ。
     薬価リストから無作為に選んだ品名と一般名処方の137行で、引ける行が 107 → 118。別に選んだ品名だけの100行は 77 → 77（減った行なし）。
     引けない残りはサイトに載っていない薬（デエビゴ・エンレストなど新しい薬、先発しか無い薬の一般名）で、語の工夫では引けない。
   ★画面に下線で出す範囲（medsDrugRun）は今までどおり行頭の語のまま。変えたのは送る語だけ。 */
var OKUSURI_FORMS = ['腸溶性口腔内崩壊錠','口腔内崩壊フィルム','口腔内崩壊錠','チュアブル錠','腸溶錠','徐放錠','配合錠',
  '腸溶カプセル','徐放カプセル','カプセル','配合顆粒','配合散','配合内用液','エキス顆粒','エキス細粒','エキス錠',
  'ドライシロップ','シロップ','内用液','内服液','内用ゼリー','ゼリー','フィルム','細粒','顆粒','分包','錠',
  '軟膏','クリーム','ローション','テープ','パップ','点眼液','点鼻液','坐剤','外用液','吸入液','液'];
var OKUSURI_SALTS = ['臭化水素酸塩','マレイン酸塩','メシル酸塩','ベシル酸塩','トシル酸塩','酒石酸塩','フマル酸塩',
  'コハク酸塩','クエン酸塩','硫酸塩','リン酸塩','塩酸塩','水和物','メドキソミル','ナトリウム','カリウム','カルシウム'];
function medsDrugRun(line){
  var t = String(line == null ? '' : line).trim();
  var s = t.replace(/^(?:[・･●○◆◇■□＊*\-－]|[0-9０-９]{1,2}[.．)）、])\s*/, '');
  var marked = s !== t;
  s = s.replace(/^【般】/, '');
  var m = s.match(/^[\u30A1-\u30FA\u30FC\u4E00-\u9FFF]{3,40}/);
  if(!m) return '';
  /* 印を飛ばした行は、カタカナを含む語だけをリンクにする。
     「・長男様管理」「＊残薬調整中」「1、朝食後」のような注記を外部サイトへ送らない（レビュー指摘 2026-11-03） */
  if(marked && !/[\u30A1-\u30FA]/.test(m[0])) return '';
  return m[0];
}
function okusuriCut_(s, list){
  for(var i=0;i<list.length;i++){
    var w = list[i];
    if(s.length - w.length >= 3 && s.slice(-w.length) === w) return s.slice(0, -w.length);
  }
  return s;
}
function medsDrugQuery(line){
  var s = medsDrugRun(line), prev;
  if(!s) return '';
  do{ prev = s; s = okusuriCut_(okusuriCut_(s, OKUSURI_FORMS), OKUSURI_SALTS); }while(s !== prev);
  return s.slice(0, 20);
}
/* 受け口の答えから行き先を決める（画面を触らない・試験で確かめる）。
   返すのは {go:url}（そのページへ）か {list:[{url,name}]}（候補を並べる）。形の合わない住所は使わない */
function okusuriPlan(q, res){
  var kegg = { go: okusuriKeggUrl(q) };
  if(!res || res.ok !== true) return kegg;
  if(res.hit === 1 && typeof res.url === 'string' && OKUSURI_PAGE_RE.test(res.url)) return { go: res.url };
  if(res.hit >= 2 && Array.isArray(res.pages)){
    var list = res.pages.filter(function(p){ return p && typeof p.url === 'string' && OKUSURI_PAGE_RE.test(p.url); })
      .slice(0, 8).map(function(p){ return { url: p.url, name: String(p.name || '').slice(0, 80) || p.url }; });
    if(list.length === 1) return { go: list[0].url };
    if(list.length) return { list: list };
  }
  return kegg;
}
/* 開いたタブ（中身は空）に文を出す・候補を並べる。スクリプトは入れない（文字は textContent・住所は形を確かめた物だけ） */
function okusuriPaint(w, q, list){
  try{
    var d = w.document;
    d.title = list ? 'お薬110番：「' + q + '」の候補' : 'お薬110番を調べています';
    var b = d.body || d.documentElement.appendChild(d.createElement('body'));
    b.textContent = '';
    b.style.cssText = 'font-family:-apple-system,BlinkMacSystemFont,"Hiragino Sans",sans-serif;font-size:17px;line-height:1.6;margin:24px 16px;color:#1d1d1f;background:#fff';
    var h = d.createElement('p');
    h.style.cssText = 'font-weight:700;margin:0 0 12px';
    h.textContent = list ? 'お薬110番で「' + q + '」に当たる薬が ' + list.length + ' つあります。開く薬を選んでください' : 'お薬110番で「' + q + '」を調べています…';
    b.appendChild(h);
    /* 待ちの画面にも KEGG への逃げ道を置く（元のタブを閉じた・再読み込みした・後ろのタブの時計が止まった時に
       「調べています…」のまま残らないため・レビュー指摘 2026-11-03） */
    (list || []).forEach(function(p){
      var a = d.createElement('a');
      a.href = p.url; a.rel = 'noreferrer'; a.textContent = p.name;
      a.style.cssText = 'display:flex;align-items:center;min-height:44px;padding:4px 12px;margin:0 0 8px;border:1px solid #c7c7cc;border-radius:8px;color:#0040dd;text-decoration:none';
      b.appendChild(a);
    });
    var k = d.createElement('a');
    k.href = okusuriKeggUrl(q); k.rel = 'noreferrer'; k.textContent = list ? '見つからない時は KEGG で調べる' : '待たずに KEGG で調べる';
    k.style.cssText = 'display:inline-flex;align-items:center;min-height:44px;color:#0040dd';
    b.appendChild(k);
  }catch(e){}
}
/* クリックの直後に呼ぶ。新しいタブを開けた時は true（リンクの既定の動きを止める）、塞がれた時は false（リンクのまま KEGG を開く） */
function openOkusuri(q){
  q = String(q || '').trim();
  if(!q) return false;
  var w = null;
  try{ w = window.open('', '_blank'); }catch(e){}
  if(!w) return false;
  try{ w.opener = null; }catch(e){}   /* 開いた先から元のタブを操作されないため */
  okusuriPaint(w, q, null);
  var done = false;
  function finish(res){
    if(done) return;
    done = true;
    var plan = okusuriPlan(q, res);
    try{
      if(w.closed) return;
      if(plan.go) w.location.replace(plan.go);
      else okusuriPaint(w, q, plan.list);
    }catch(e){}
  }
  var ac = (typeof AbortController === 'function') ? new AbortController() : null;
  var t = setTimeout(function(){ if(ac) try{ ac.abort(); }catch(e){} finish(null); }, OKUSURI_WAIT_MS);
  try{
    fetch(OKUSURI_FIND, {
      method: 'POST', credentials: 'omit', signal: ac ? ac.signal : undefined,
      headers: { 'Content-Type': 'application/json', apikey: OKUSURI_KEY },
      body: JSON.stringify({ q: q })
    }).then(function(r){ return r.ok ? r.json() : null; })
      .then(function(j){ clearTimeout(t); finish(j); }, function(){ clearTimeout(t); finish(null); });
  }catch(e){ clearTimeout(t); finish(null); }
  return true;
}
/* A4に印刷した時、2列にしたせいで折り返す行が何行あるかを【実測】する。
   ★幅・余白・列間を定数で持たない。本物の DOM（.sheet > .sec > .sec-body > .row-cells > .cell）を
     A4本文幅で組み、1行に必ず収まるプローブ行で「1行ぶんの高さ」を実測し、
     それを大きく超える行を折返しに数える。CSS を直しても自動で追従する。
   ★2026-08-15(2): 1行高さは【プローブ行】を上限として取る（unit=min(観測最小, プローブ)）。
     観測最小だけを1行とみなすと、全行が折り返す方では最小自体が2行以上の高さになり、
     折返しを1件も数えず「0 行 ✅」と誤っていた（レビュー指摘・合成データの実測で再現確認）。
     ※効能列は「—」で必ず1行あるため、現CSSでは観測最小がプローブを下回らず実質 unit=プローブ。
       min は万一プローブより低い行が現れた時に、折返しを多め（保守側）に数える方へ倒すための保険。
     ※2026-09-24: 効能列は 7em を超えるとセルの中で折り返す（本人決定 Q3）。.meds2-d は行の高さまで
       伸びるので、効能の折返しで伸びた行も「印刷が伸びる行」として数えに入る（それで正しい）。
   ★2026-08-15: 測定箱は詳細印刷（renderView）の「薬剤情報」sec と同じ
     【sec-lbl＋65:35 の2セル】で組む。以前は1セル（枠 実測714px）で測っており、実物の薬剤セル
     （同構成・718px幅での画面実測 約441px・紙は print CSS 算術で約448px。いずれも border-box）より
     広い条件＝折返しを過少計上していた（2026-08-14 レビュー指摘）。
     ★下の sec-lbl 文字列と flex:65/35 は renderView 側と必ず一致させること（比を変えたらここも変える）。
   ★画面には出さない（左端の外に置き、測ったら必ず捨てる）。
   ※2026-08-14: 紙は .cell padding が 5px（画面7px）・sec-lbl min-width が 24px（画面30px）で
     セルが数px広く、効能列 .meds2-e の文字も紙では小さく左列が広がるため、本測定は紙より狭い条件
     ＝折返しを多めに数える保守側。実害はないが「CSSを直しても自動追従」は紙には厳密に成立しない */
var MEDS_A4_CONTENT_PX = 718;   // A4縦・余白10mm の本文幅 190mm ≒ 718px（用紙設定そのもの）
/* 戻り値: 0以上=折り返す行数／-1=測定できず（例外・高さ不取得）。
   呼び出し側は -1 を件数へ混ぜず「測定できず」として人に見せること（0へ潰すと「0 行 ✅」の誤報になる）。 */
function medsAuditCountWrap(raw, map){
  var box=document.createElement('div');
  box.style.cssText='position:absolute;left:-99999px;top:0;width:'+MEDS_A4_CONTENT_PX+'px';
  box.innerHTML='<div class="sheet"><div class="sec"><div class="sec-lbl">薬剤情報</div><div class="sec-body"><div class="row-cells">'+
    '<div class="cell" style="flex:65" data-two></div>'+
    '<div class="cell" style="flex:35;border-right:none"></div>'+
    '</div></div></div></div>';
  var cellTwo=box.querySelector('[data-two]');
  cellTwo.innerHTML=medsRegularCell(raw, map||null);   /* 画面・紙と同じ辞書で組む（点検の開始時に取得済み） */
  document.body.appendChild(box);
  var n=0;
  try{
    var ds=cellTwo.querySelectorAll('.meds2-d');
    if(ds.length){
      /* 「1行ぶんの高さ」は、同じグリッドへ一時追加する1文字のプローブ行を上限として実測する（フォント設定に依存しない）。
         ★観測最小だけを1行とみなしてはいけない: 全行が折り返す方では最小自体が2行以上になり、
           折返しを1件も数えず「0 行 ✅」と誤る（プローブを外すとこの退化が再発する。2026-08-15 レビュー指摘）。
         列幅は minmax(0,max-content)＝最長行由来なので、1文字の行を足しても他行の幅・高さは変わらない。 */
      var probe=document.createElement('div');
      probe.className='meds2-d'; probe.textContent='あ';
      ds[0].parentNode.appendChild(probe);
      var ph=probe.getBoundingClientRect().height;
      probe.parentNode.removeChild(probe);   /* 測ったら捨てる（ds は静的リストなので計数にも混ざらない） */
      var unit=Infinity, i;
      for(i=0;i<ds.length;i++){ var h=ds[i].getBoundingClientRect().height; if(h>0&&h<unit) unit=h; }
      if(ph>0&&ph<unit) unit=ph;   /* min(観測最小, プローブ)。ph が取れない異常時は従来どおり観測最小のまま */
      if(isFinite(unit)&&unit>0){
        for(i=0;i<ds.length;i++){ if(ds[i].getBoundingClientRect().height>unit*1.5) n++; }
      }else{ n=-1; }   /* 2列はあるのに高さが1つも取れない（実質 unit===Infinity の時だけ）＝測定不能。0件と区別する */
    }
  }catch(e){ n=-1; }   /* 測定失敗を 0 件に潰さない（潰すと「0 行 ✅」の誤報＝2026-08-15 中指摘） */
  box.parentNode.removeChild(box);
  return n;
}
/* 未収録の一覧へ出す文字列を作る。この一覧は【施設の外へコピーして渡す】前提なので、
   薬剤名らしき先頭語だけを取り出し、注記行は最初から出さない。
   薬剤情報の自由文には「（院外）…」「訪問診療 ○○先生 処方」のような行が混ざり、
   氏名・医師名・薬局名が入りうる（行をそのまま出していたのを 2026-08-11 に修正）。 */
function medsAuditKey(line){
  var s=String(line==null?'':line).trim().replace(/^【般】/,'');
  if(!s) return '';
  if(/^[（(\[■※＜<【〈]/.test(s)) return '';                                  // 注記・見出しで始まる行
  if(/(先生|様|殿|訪問|薬局|病院|クリニック|医院|センター|担当)/.test(s)) return '';  // 人・施設が入りうる行
  var head=s.split(/[\s　]/)[0];                                              // 用量・用法の手前まで
  if(!head || /^[0-9０-９]/.test(head)) return '';                              // 「1錠 朝」のような用法だけの行
  if(!/[ァ-ヶー一-龥A-Za-z]/.test(head)) return '';                              // 記号だけの行
  return head.slice(0,24);
}
/* 薬備考に退避されている手書きの効能ブロックを取り出す（移行時に付いた見出しで始まる部分） */
function medsAuditHandwritten(notes){
  var s=String(notes==null?'':notes);
  var i=s.indexOf('【内服(定期薬)欄の2列目');
  if(i<0) return null;
  var rest=s.slice(i);
  var nl=rest.indexOf('\n');
  if(nl<0) return null;
  var body=rest.slice(nl+1);
  var stop=body.indexOf('\n【');            // 次の退避見出しが来たらそこまで
  if(stop>=0) body=body.slice(0,stop);
  return body.replace(/\r\n/g,'\n').split('\n');
}
async function runMedsAudit(){
  if(medsAuditBusy) return;
  var out=$('medsAuditOut'); if(!out) return;
  if(!medsFxOk_()){ out.innerHTML='<p class="muted" style="color:var(--ng)">'+esc(MEDS_FX_NG)+'</p>'; return; }
  if(!rmOn_()){ out.innerHTML='<p class="muted" style="color:var(--ng)">先に同期設定のURLと合言葉を保存してください。</p>'; return; }
  var targets=roster.filter(function(r){ return r && r.active!==false && r.id!=null; });
  if(!targets.length){ out.innerHTML='<p class="muted">名簿が空です。先に一覧を読み込んでください。</p>'; return; }
  var dg0=devGen;
  if(!(await SUDialog.confirm(targets.length+' 名を1人ずつ読み取ります（書き込みはしません）。\n'
      +'数分かかることがあります。始めますか？'))) return;
  if(medsAuditBusy||dg0!==devGen||getDeviceRole()==='field') return;   /* 窓の間に点検が始まった・端末の用途が変わった時は始めない（画面の中の窓・2026-11-13・仮置き） */
  /* ★先に薬効辞書（med_dict）を取る。取れないまま数えると、画面と違う規則（予備辞書だけ）で数えることになり、
     A4の折返しの実測も1列のまま測って「0 行 ✅」の誤報になる（本人決定 Q1 と同じく、取れない時は点検しない） */
  medsAuditBusy=true;
  out.innerHTML='<p class="muted">薬効辞書を読み込み中…</p>';
  mdLoad_(false,true).then(function(){
    medsAuditBusy=false;
    runMedsAuditGo_(out,targets);
  },function(e){
    medsAuditBusy=false;
    out.innerHTML='<p class="muted" style="color:var(--ng)">薬効辞書（med_dict）を読み込めないため点検できません'+
      esc((mdErr||(e&&e.message))?('（'+(mdErr||e.message)+'）'):'')+'。時間をおいてもう一度お試しください。</p>';
  });
}
function runMedsAuditGo_(out,targets){
  if(medsAuditBusy) return;
  medsAuditBusy=true; medsAuditStop=false;
  var map=mdMap;   /* 点検の間は同じ辞書で数える（途中の取り直しで数え方が変わらないように） */
  var st={people:0,withMeds:0,lines:0,hit:0,okN:0,markN:0,fbN:0,emptyN:0,unknown:{},hw:{people:0,cmp:0,same:0,lenNG:0},wrap:{people:0,lines:0,err:0},err:0};
  var i=0;
  function step(){
    /* 中止ボタン・モーダルを閉じた時はここで止める（閉じても走り続けないこと） */
    if(medsAuditStop || !$('mSync').classList.contains('on')){
      medsAuditBusy=false;
      out.innerHTML='<p class="muted">点検を中止しました（'+i+' / '+targets.length+' 名まで読み取り。1文字も書いていません）。</p>';
      return;
    }
    if(i>=targets.length){ medsAuditBusy=false; medsAuditRender(out,st,targets.length); return; }
    var r=targets[i++];
    out.innerHTML='<p class="muted">点検中… '+i+' / '+targets.length+' 名</p>'
      +'<button class="btn btn-gray" type="button" id="medsAuditStopBtn">中止</button>';
    var sb=$('medsAuditStopBtn');
    if(sb) sb.addEventListener('click',function(){ medsAuditStop=true; });
    apiGet({action:'getSection',id:r.id,section:'meds_view'},15000).then(function(res){
      var sec=res&&res.section;
      if(!sec) { st.err++; return; }
      st.people++;
      var raw=String(sec.medsRegular==null?'':sec.medsRegular);
      if(!raw.trim()) return;
      st.withMeds++;
      var lines=raw.replace(/\r\n/g,'\n').split('\n');
      var effs=MedsEffect.resolveLines(raw, map);
      for(var k=0;k<lines.length;k++){
        if(!lines[k].trim()) continue;
        st.lines++;
        var ef=effs[k]||{src:'none'};
        if(ef.src==='dict'||ef.src==='static'){
          st.hit++;
          if(!ef.mark) st.okN++; else st.markN++;
          if(ef.src==='static') st.fbN++;
        }else if(ef.src==='dict-empty'){ st.emptyN++; }   /* 辞書で「効能なし」と決めてある行＝未収録ではない */
        else{
          var key=medsAuditKey(lines[k]);
          if(key) st.unknown[key]=(st.unknown[key]||0)+1;
        }
      }
      /* ③ 印刷で折り返す行を数える。
         ★幅や余白を定数で持たない。CSS を変えるたびに数字がずれ、
           「折り返し 0 行 ✅」が嘘になる（column-gap を 8→20 に変えた時に実際そうなった）。
           A4の本文幅で【本物の2列ブロックを組んで測る】ので、CSS を変えても自動で追従する。 */
      var wrapped=medsAuditCountWrap(raw, map);
      if(wrapped<0){ st.wrap.err++; }   /* -1=測定失敗。0行と混ぜない（✅の誤報防止） */
      else if(wrapped){ st.wrap.people++; st.wrap.lines+=wrapped; }
      /* ② 手書きの効能との突き合わせ（行数が一致した方だけ） */
      var hw=medsAuditHandwritten(sec.medsNotes);
      if(hw){
        st.hw.people++;
        var drug=lines.filter(function(x){return x.trim()!==''});
        var hand=hw.filter(function(x){return x.trim()!==''});
        if(drug.length!==hand.length){ st.hw.lenNG++; }
        else{
          var dEff=MedsEffect.resolveLines(drug, map);   /* 画面に出る効能（＊を除いた文言）と比べる */
          for(var n=0;n<drug.length;n++){
            st.hw.cmp++;
            var auto=(dEff[n]&&dEff[n].text!=='—')?dEff[n].text:'';
            if(auto && hand[n].trim() && auto===hand[n].trim()) st.hw.same++;
          }
        }
      }
    })['catch'](function(){ st.err++; }).then(function(){ setTimeout(step,60); });
  }
  step();
}
function medsAuditRender(out,st,total){
  var pct=st.lines?Math.round(st.hit/st.lines*1000)/10:0;
  var hwPct=st.hw.cmp?Math.round(st.hw.same/st.hw.cmp*1000)/10:null;
  var keys=Object.keys(st.unknown).sort(function(a,b){return st.unknown[b]-st.unknown[a]});
  var h='<div style="font-size:0.8125rem;line-height:1.8">'+
    '<div class="muted">薬効辞書 med_dict: '+(mdDict?mdDict.length:0)+' 件 ／ 予備辞書の版: '+esc(MedsEffect.version||'不明')+' / 収録 '+MedsEffect.size()+' 語</div>'+
    '<div><b>薬剤情報のある方</b>: '+st.withMeds+' 名 / 調べた '+st.people+' 名'+(st.err?'（取得できず '+st.err+' 名）':'')+'</div>'+
    '<div><b>効能を当てられた行</b>: '+st.hit+' / '+st.lines+' 行（<b>'+pct+'%</b>）'+
      '<br><span class="muted">うち 確認済み '+st.okN+' 行・未確認（＊）'+st.markN+' 行（予備辞書から '+st.fbN+' 行）'+
      (st.emptyN?('／辞書で効能なし・非表示 '+st.emptyN+' 行'):'')+'</span></div>'+
    '<div><b>手書きの効能との一致</b>: '+
      (hwPct===null?'比較できる方がいません':(hwPct+'%（'+st.hw.same+' / '+st.hw.cmp+' 行・対象 '+st.hw.people+' 名'+(st.hw.lenNG?'／行数が合わず比較できず '+st.hw.lenNG+' 名':'')+'）'))+'</div>'+
    '<div><b>A4印刷で折り返す行</b>: '+st.wrap.lines+' 行 / '+st.wrap.people+' 名'+
      /* ✅は「全員ぶん測れて0行」の時だけ。取得できず（st.err）の方も測れていないので✅を出さない（同型の誤報防止） */
      (st.wrap.lines?' <span style="color:var(--warn-tx)">（その方は印刷が1行分ずつ伸びます）</span>':((st.wrap.err||st.err)?'':' ✅'))+
      (st.wrap.err?' <span style="color:var(--ng)">⚠ ほかに '+st.wrap.err+' 名は折返しを測定できませんでした＝0行とは数えていません。再読み込み後にもう一度点検してください</span>':'')+'</div>';
  if(keys.length){
    var txt=keys.map(function(k){return k+'\t'+st.unknown[k]}).join('\n');
    h+='<div style="margin-top:8px"><b>どちらの辞書にも無かった薬剤（'+keys.length+' 種）</b>'+
       '<p class="muted" style="margin:2px 0">下の枠をコピーして渡してください。薬剤名と件数だけになるよう絞っていますが、<b>渡す前に一度目を通してください</b>。</p>'+
       '<textarea readonly style="width:100%;min-height:120px;font-size:12px;font-family:monospace">'+esc(txt)+'</textarea></div>';
  }else{
    h+='<div style="margin-top:8px">どちらの辞書にも無かった薬剤: <b>なし</b> ✅</div>';
  }
  out.innerHTML=h+'</div>';
}
/* ══ 印刷しない欄（2026-08-17 指示）══
   ご家族へお渡しする紙で伏せたい欄を、入居者ごとに選べるようにした。
   保存先は dataJson の printHide（{secs:[キー,…]}）。GAS は dataJson を丸ごと保存するので
   サーバー側の変更は要らない。支援経過の「1件ごと」の除外は supportLog の要素に hide:true を
   持たせる（別キーに日付＋本文で覚えさせると、本文を直した瞬間に対応が切れて除外が外れる）。
   ★支援経過の同期（入居者マスタの GAS・support-log-sync.gs の _slsMerge）は既存要素を
     オブジェクトのまま残すので、hide は取り込みで消えない（2026-08-17 実測）。

   ★キーは「欄の見出し文字列」から引く後処理方式にした。renderView / renderFaceSheet の
     組み立て（20欄・数百行）へ data 属性を足して回るのはデグレの危険が高く、見出しは
     画面にも紙にも出ている＝人の目でも照合できるため。**見出しを変えたらこの表も直す**。
   ★facesheet.html の PRINT_SECS / printHideSet / applyPrintHide と逐語同一にすること
     （食い違うと、同じ設定でマスタは伏せてフェイスシートは出す＝伏せたつもりの情報が紙に載る）。 */
var PRINT_SECS=[
  ['basic','基本情報'],['insurance','保険・制度／連絡先'],['careHist','介護度の変更履歴'],
  ['basicItems','基本事項'],['family','家族情報'],['biz','事業所'],['geno','家族構成図'],
  ['disease','既往歴・サービス'],['meal','食事'],['mind','認知・意思疎通'],
  ['medical','医療情報'],['meds','薬剤情報'],['pastMeds','過去の臨時薬'],['adl','ADL・状態'],
  ['person','嗜好・本人らしさ'],['history','生活歴'],['wishes','意向・人生会議（ACP）'],
  ['support','支援経過'],['supportFree','支援経過（自由記載）'],['medSupport','医療支援経過'],['targetApps','対象']
];
/* 除外指定を {キー:true} に正規化する。壊れた値・知らないキーは無視する（原則10 受信データを信じない）。
   ★分からない時は「印刷する」側へ倒す。伏せ漏れは人が気づけるが、黙って消えた欄は気づけない。 */
function printHideSet(r){
  var v=r&&r.printHide, out={};
  var arr=(v&&Array.isArray(v.secs))?v.secs:[];
  var known={}; PRINT_SECS.forEach(function(p){known[p[0]]=1});
  arr.forEach(function(k){ if(known[String(k)]) out[String(k)]=true });
  return out;
}
/* 描画後の DOM へ除外を反映する。見出し（.sec-lbl）を持つ枠を1欄とみなすので、
   .sec だけでなく事業所／家族構成図の2枠（.biz-geno-row の中）も拾える。 */
/* ── 定期薬の変更履歴の表示（2026-10-02 管理者指示）──
   記録はサーバー（gas/master.gs の _mhPush）が、編集画面・一括編集・訪問診療アプリのどこで定期薬を変えても
   同じ規則で残す。この画面は【表示だけ】（この画面から履歴を書き換える経路は作らない）。
   1件 = { at:'yyyy-MM-dd HH:mm', via:経路, add:[行], del:[行], chg:[{from,to}], prev?:[行] }（新しい順）
   ★受信データとして扱う: 配列でない・文字列でない要素は飛ばし、文字は必ず esc する。
   ★見出し「定期薬の変更履歴」は PRINT_SECS に入れない（印刷しない欄なので、伏せる設定の対象にもしない）。 */
function mhAt_(s){
  var t=String(s==null?'':s), m=/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?/.exec(t);
  return m?(fmtJDate(m[1])+(m[2]?' '+m[2]:'')):t;
}
function medsHistHtml_(arr){
  var strs=function(a){return Array.isArray(a)?a.filter(function(x){return typeof x==='string'&&x!==''}):[]};
  var list=Array.isArray(arr)?arr.filter(function(e){return e&&typeof e==='object'&&!Array.isArray(e)}):[];
  /* 記録が無い方には欄を出さない（「過去の臨時薬」と同じ）。サーバーの反映前に「自動で残ります」と
     誤った案内を出さないためでもある（反証レビュー 2026-10-02） */
  if(!list.length) return '';
  var body=list.map(function(e){
      var li=[];
      strs(e.add).forEach(function(x){li.push('<li><span class="mh-tag add">追加</span><span>'+esc(x)+'</span></li>')});
      (Array.isArray(e.chg)?e.chg:[]).forEach(function(c){
        if(!c||typeof c.from!=='string'||typeof c.to!=='string')return;
        li.push('<li><span class="mh-tag chg">変更</span><span><span class="mh-from">'+esc(c.from)+'</span> → '+esc(c.to)+'</span></li>');
      });
      strs(e.del).forEach(function(x){li.push('<li><span class="mh-tag del">中止</span><span>'+esc(x)+'</span></li>')});
      var pv=strs(e.prev);
      return '<div class="mh-e"><div class="mh-hd"><span class="mh-at">'+esc(mhAt_(e.at))+'</span>'+
          (e.via?'<span class="mh-via">'+esc(String(e.via))+'で変更</span>':'')+'</div>'+
        (li.length?'<ul class="mh-ls">'+li.join('')+'</ul>':'')+
        (pv.length?'<details class="mh-prev"><summary>この変更の前の処方（'+pv.length+'行）</summary><ul class="mh-ls">'+
          pv.map(function(x){return '<li><span>'+esc(x)+'</span></li>'}).join('')+'</ul></details>':'')+
      '</div>';
    }).join('');
  return '<div class="sec sec-medshist"><div class="sec-lbl">定期薬の変更履歴</div><div class="sec-body">'+
    '<div class="cell" style="border-right:none;border-bottom:none">'+body+'</div></div></div>';
}
