/* ho-sum-calc.js — 申送ビューアの「AI要約（1人ずつ）」の純関数（2026-12-07 本人指示）
 *
 * 前の AI 要約（GAS が夜にまとめて作る ledger）は、要約の文に他の入居者の内容が混ざることがあったので止めてある
 * （2026-10-09）。ここでは作り直した要約の「送る材料」と「返った答えの確かめ」だけを持つ。通信はしない。
 *
 * 約束:
 *   1. 1回の呼び出しの材料は、1人の入居者の行だけで作る。buildRequest は「その1人の行の配列」しか受け取らず、
 *      行の中に別の方（氏名の正規化キーが違う）・氏名の無い行・施設全体の連絡が1つでもあれば作らない（mixed）。
 *      ほかの方の氏名は伏せ字の辞書（文字列の一覧）としてだけ受け取り、その方々の記録は受け取らない
 *   2. 氏名は伏せて送る。本人は〔本人〕、ほかの方は〔他の方〕に置き換える（姓名・空白あり／なし・姓だけ・名だけ（2字以上）・
 *      ヨミのひらがな／カタカナ・名簿と申し送りの両方の表記）。名簿に無い呼び方でも、敬称（さん・様など）の前の語は〔ある方〕に伏せる
 *      （空白の無い氏名の姓だけ・1字の姓・記入者の名前を含む）。名簿に同じお名前の方が2人以上いれば送らない（dup）。
 *      記入者・居室・入居者の番号は送らない。記録の番号は 1,2,3… の連番だけ
 *   3. AI には「文ごとに、元にした記録の番号（refs）」を必ず付けさせる（JSON の形を指定）。番号を元の行の日時へ戻す
 *   4. 返った文に、refs の指す記録に無い日付・時刻・数値・薬名らしい語（カタカナ3字以上・英字2字以上・漢方の名前）が
 *      1つでもあれば、要約を丸ごと出さない（verify が ok:false）。名簿の氏名が出た時も出さない
 *   5. 黙って切らない。材料が大きすぎる時は送らずに断る（too_long）
 *   6. 個人情報を保存しない・console に出さない（この部品は計算だけ）
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-07';
  var PURPOSE = 'ho_summary';            // AI の中継（su-ai）の用途の札（care-backend の ai.ts・ai_reserve と同じ）
  var MODEL = 'claude-sonnet-5-6';        // su-ai の許可の一覧にあるモデル
  var MAX_TOKENS = 4000;
  var MAX_ROWS = 300;                    // 1回に送る記録の上限（超える時は期間を短くしてもらう）
  var MAX_CHARS = 60000;                 // 送る文の上限（su-ai の 200KB より十分小さく）
  var MAX_ITEMS = 30;
  var MAX_ITEM_LEN = 400;
  var MAX_REFS = 3;                      // 1つの文が元にできる記録の数（多すぎる番号で何でも通るのを防ぐ）
  var SELF = '〔本人〕';
  var OTHER = '〔他の方〕';
  var SOME = '〔ある方〕';

  /* 申送ビューアの normName と同じ規則（空白除去＋敬称除去・NFKC はかけない） */
  function normName(s) {
    var t = String(s == null ? '' : s).replace(/[\s　]/g, '');
    return t.replace(/(様|さん|殿)$/, '');
  }
  /* NFKC の後、異体字の選びを外し、照合の文字の範囲（一-龥）の外の漢字（﨑・拡張の漢字）を「漢」にそろえる。辞書・記録・答えの全部が同じ道を通る */
  function nfkc(s) {
    s = String(s == null ? '' : s);
    try { s = s.normalize('NFKC'); } catch (e) { }
    return s.replace(/[\uFE00-\uFE0F]|\uDB40[\uDD00-\uDDEF]/g, '').replace(/[\u3400-\u4DBF\u9FA6-\u9FFF\uF900-\uFAFF]|[\uD840-\uD87F][\uDC00-\uDFFF]/g, '漢');
  }
  function hira(s) { return String(s).replace(/[ァ-ヶ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); }); }
  function kata(s) { return String(s).replace(/[ぁ-ゖ]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); }); }

  /* 1つの氏名（とヨミ）から、伏せる語の一覧を作る。姓・名は空白で分かれている時だけ（推測で切らない）、2字以上の時だけ */
  function nameVariants(name, kana) {
    var out = [];
    function add(w) { w = nfkc(w).trim(); if (w.length >= 2 && out.indexOf(w) < 0) out.push(w); }
    function addAll(s) {
      s = nfkc(s).replace(/(様|さん|殿)$/, '').trim();
      if (!s) return;
      add(s);
      add(s.replace(/\s+/g, ''));
      add(s.replace(/\s+/g, ' '));
      var parts = s.split(/\s+/).filter(Boolean);
      if (parts.length >= 2) parts.forEach(function (p) {
        /* かなだけの2字以下の姓・名（なか・すみ）は、ふつうの語（おなか・おやすみ）を壊すので単独では伏せない。
           敬称が続く時だけ伏せる（「なかさん」）。漢字を含む姓・名は今までどおり */
        if (/^[ぁ-ゖァ-ヶー]{1,2}$/.test(p)) { ['さん', 'さま', '様', 'ちゃん', 'くん', '君'].forEach(function (h) { add(p + h); }); return; }
        add(p);
      });
    }
    addAll(name);
    if (kana) { addAll(hira(nfkc(kana))); addAll(kata(nfkc(kana))); }
    return out;
  }

  /* 伏せ字の辞書。self は本人 {name, kana}、others はほかの方の {name, kana} の一覧（文字列だけ・記録は持たない）。
     長い語から先に置き換える。本人とほかの方で同じ語（同じ姓など）は本人を優先しない＝〔他の方〕にもしない（あいまいなので本人側に寄せる） */
  function maskDict(self, others, staff) {
    var dict = [];
    var seen = {};
    function push(w, tag) { if (seen[w]) return; seen[w] = tag; dict.push({ w: w, tag: tag }); }
    nameVariants(self && self.name, self && self.kana).forEach(function (w) { push(w, SELF); });
    ((self && self.alias) || []).forEach(function (a) { nameVariants(a, '').forEach(function (w) { push(w, SELF); }); });
    (others || []).forEach(function (o) {
      if (!o) return;
      if (normName(o.name) === normName(self && self.name)) return;
      nameVariants(o.name, o.kana).forEach(function (w) { push(w, OTHER); });
    });
    /* 記入者（職員）の名前は〔ある方〕に伏せる。役割・時の語だけの記入（夜勤者・日勤）は辞書に入れない */
    (staff || []).forEach(function (nm) {
      var s0 = nfkc(nm).replace(/[(（][^)）]*[)）]/g, '').replace(/(様|さん|殿)$/, '').trim();
      if (!s0 || ROLE_RE.test(s0) || COMMON_WORD.test(s0) || /^(?:夜勤|日勤|早番|遅番|デイ|事務所|職員|不明)/.test(s0)) return;
      nameVariants(s0, '').forEach(function (w) { if (!/^[ぁ-ゖァ-ヶー]{1,2}$/.test(w)) push(w, SOME); });
      /* 空白の無い漢字だけの3〜4字の記入（甲乙丙丁）は、頭の2字（姓）と4字の時の後ろの2字（名）も伏せる（迷う所は伏せる側） */
      if (/^[一-龥々〆ヵヶ]{3,4}$/.test(s0)) { var hd2 = s0.slice(0, 2); if (!ROLE_RE.test(hd2) && !COMMON_WORD.test(hd2)) push(hd2, SOME); if (s0.length === 4) { var tl2 = s0.slice(2); if (!ROLE_RE.test(tl2) && !COMMON_WORD.test(tl2)) push(tl2, SOME); } }
    });
    dict.sort(function (a, b) { return b.w.length - a.w.length; });
    return dict;
  }
  /* 敬称の前の語（名簿に無い呼び方・空白の無い氏名の姓・1字の姓・記入者の名前）を〔ある方〕に伏せる。
     続き柄・職種（娘さん・看護師さん）と時の語（昨日・今朝）は残し、その前に付いた名前だけを伏せる。
     「様子」「同様」「氏名」は敬称として読まない */
  /* 敬称と職種の一覧は1つだけ持ち、照合の式はここから作る（一覧どうしのずれから名前が漏れたため）。長い語を先に置く */
  var JOBS = '先生|医師|看護師|看護婦|看護助手|主任|師長|婦長|リーダー|ナース|ドクター|生活相談員|相談員|施設長|院長|所長|事務長|部長|課長|係長|管理者|サ責|ヘルパー|ケアワーカー|介護福祉士|介護士|理学療法士|作業療法士|言語聴覚士|歯科衛生士|機能訓練指導員|指導員|支援員|事務員|薬剤師|栄養士|psw|msw|ns|dr|cm|cw|sw|pt|ot|st|ケアマネ';
  var POLITE = 'さん|さま|様(?![子々式相便])|氏(?!名)|君|くん|ちゃん|殿(?!部)';
  var HON_RE = new RegExp('([一-龥々〆ヵヶァ-ヴー]{1,10}(?:[ぁ-ゖ]{1,6}(?:[一-龥々]{1,2})?)?)[ \\u3000]{0,2}(' + POLITE + '|' + JOBS + ')(?![a-z])', 'gi');
  var LEAD_RE = /^(?:一昨日|昨日|今日|明日|本日|今朝|今夜|昨夜|昨晩|夕方|夜間|日中|先日|毎日|前回|今回|後日|翌日|前日|朝食後|昼食後|夕食後|朝食前|昼食前|夕食前|朝食時|昼食時|夕食時|食後|食前|入浴後|入浴前|入浴時|入浴中|介助時|介助中|排泄時|起床時|就寝前|就寝時|訪問時|来所時|来訪時|面会時|面会中|帰宅後|受診後|受診時|記入者|報告者|訪問看護(?![師])|訪問診療|訪看(?![師護])|主治医(?![師])|往診|嚥下評価|担当(?![者])|朝方|夜中|午前|午後|トイレ|リハビリ|デイ|居室|食堂|ホール)/;  // 1字の語は姓の頭と見分けられないので剥がさない（「中」で始まる姓の頭を残さない）
  var ROLE_RE = /(?:ご本人|本人|お客|客|担当者|施設長|看護主任|主任|栄養士|介護福祉士|介護士|事務所|事務|厨房|同室者|隣室者|調理員|調理師|理学療法士|美容師|理容師|作業療法士|言語聴覚士|機能訓練指導員|指導員|師長|所長|社長|部長|課長|係長|リーダー|サ責|サービス提供責任者|生活相談員|支援員|訪問看護師|歯医者|訪問歯科|訪問診療|看護師長|長女|長男|次女|次男|三女|三男|主人|婿|義母|義父|義姉|義兄|義妹|義弟|医者|歯科|訪看|訪問看護|看護|薬局|病院|夜勤者|日勤者|夜勤|日勤|早番|遅番|娘|息子|奥|嫁|妻|夫|旦那|孫|姉|兄|妹|弟|皆|看護師|職員|先生|主治医|医師|家族|利用者|入居者|患者|ヘルパー|ケアマネージャー|ケアマネ|薬剤師|ドクター|管理者|相談員|担当|業者|友人|知人|方|母|父|叔母|叔父|伯母|伯父|姪|甥|運転手|ドライバー)$/;
  var NOT_NAME = /^(?:同|模|仕|異|多|各|貴|皆|今|一|摂|水|ご|お|准|仏|神)$/;
  var JOB_HON = new RegExp('^(?:' + JOBS + ')$', 'i');
  var KANA_ONLY = /^[ぁ-ゖ]+$/;
  var PRE_JOB = /(?:訪問|担当|主治|当直|病棟|外来|往診|夜勤|日勤|看護|介護|在宅|施設|嘱託|訪看|歯科|科|院|局|所|センター|ステーション|デイ|担当の|の)$/;
  /* 職種の前の漢字の語が、記録のふつうの語（嚥下評価・状態確認 など）で終わる時は名前として読まない */
  var JOB_NOUN = /(?:評価|低下|上昇|報告|確認|連絡|相談|指示|受診|処置|往診|訪問|面談|面会|説明|依頼|対応|診察|診療|検査|測定|服薬|内服|投与|発熱|転倒|嘔吐|疼痛|状態|経過|様子|来訪|来所|同行|同席|不在|変更|中止|開始|継続|処方|指導|介入|予定|回診|希望|要望|訓練|ケア|リハ|リハビリ|包括|居宅|整形|嚥下|内科|外科|介護|看護|生活|管理|病|科)$/;
  /* かなの尻尾が助詞・送りがな1字（を・に・し・く・じ・れ）か、あり・なし・にて・より などで終わる時
     （発熱があり医師・眠剤を医師・同じ様に・お疲れ様）は名前として読まない。2字以上のかなの名（とし・ひろし・あき）は名前として読む */
  var TAIL_ONE = /^(?:[をにでがへはもとやのてたるじくれっしいかけせ]|より|から|まで|にて|して|では|には|とは|にも|でも)$/;
  var TAIL_END = /(?:て|あり|なし|にて|して|った|ない|がる|たく|られ|され|ため|ので|について|につき|ており|とのこと|のこと)$/;
  /* 2字以上のかなで、よく使う言い回しで終わる時（熱が高いので・夕方には・念のため）。かなの名（とも・あや・たつや）は含めない */
  var TAIL_PHRASE = /(?:ので|のため|ため|には|では|とは|にも|でも|ても|ながら|ように|ような|けど|けれど|ずつ|から|まで)$/;
  function tailNotName(k) { return TAIL_ONE.test(k) || TAIL_END.test(k) || TAIL_PHRASE.test(k); }
  /* 照合の w の中に前の人の敬称・職種が入った時（甲乙さんが丙丁さん・甲乙さんが看護師）は、そこで切ってそれぞれ読む */
  var INNER_HON = new RegExp('(さん|さま|様|ちゃん|くん|君|殿|' + JOBS + ')(?=[ぁ-ゖ])', 'gi');
  var KATA_JOB = /^(?:デイ|デイサービス|リハビリ|リハ|ケア|ホーム|クリニック|ステーション|センター|ショート|ショートステイ|サービス|ナース|ヘルパー|ケアマネ|ドクター|ベテラン|フロア|ユニット|チーム|メイン|サブ|パート|ボランティア)$/;
  var PRE_JOB_LONG = /(?:機能訓練|生活|管理|訪問|担当|主治|当直|病棟|外来|往診|夜勤|日勤|看護|介護|在宅|施設|嘱託|訪看|歯科|センター|ステーション|デイ|担当の)$/;
  /* ひらがなだけの2〜6字の語に敬称・職種が付いた形。前がかな・漢字でない所からだけ読む（漢字＋かなの名は HON_RE が読む） */
  var KANA_NAME_RE = new RegExp('(^|[^ぁ-ゖ一-龥々〆ヵヶァ-ヴー])([ぁ-ゖ]{2,6}|[ぁ-ゖ]{1,4}[子江代美恵枝世乃香奈])([ \\u3000]{0,2})(' + POLITE + '|' + JOBS + ')(?![a-z])', 'gi');
  /* ひらがなで書くふつうの呼び方（みなさん・おばあさん・たくさん・あかちゃん） */
  var KANA_WORD = /^(?:みな|みんな|おばあ|おじい|ばあ|じい|おかあ|かあ|おとう|とう|おねえ|ねえ|おにい|にい|おく|おじ|おば|あか|ぼっ|おじょう|じょう|たく|おつかれ|ごくろう|おかげ|おきゃく|おいしゃ|おまわり|おひめ|おぼっ|おこ|おかみ|だんな|おしゃれ|ごしゅじん|しゅじん|おまえ|こども|あいて|むすめ|むすこ|まご|およめ|ごちそう|おせわ|おだいじ|おきのどく|おまち|おそまつ|おひさし)$/;
  var COMMON_WORD = /(?:本日|昨日|今日|今朝|夕方|夜間|日中|午前|午後|朝食|昼食|夕食|朝|昼|夜|時|分|転倒|発熱|嘔吐|入浴|排便|排尿|受診|服薬|内服|摂取|全量|完食|入院|退院|面会|来所|帰宅|外出|起床|就寝|食事|水分|体温|血圧|脈拍|特変|異常|変化|様子|状態|居室|食堂|夜勤|日勤|報告|連絡|確認|対応|実施|終了|開始|継続|中止|良好|安定|不穏)$/;
  function maskHonor(t) {
    var n = 0;
    var hits = [];
    function one(w, hon, m) {
      var lead = '', mm, role = '';
      var cut = -1, cm;
      INNER_HON.lastIndex = 0;
      while ((cm = INNER_HON.exec(w))) cut = cm.index + cm[0].length;
      if (cut > 0) {   // 前の人は前の人として読む
        var r = maskHonor(w.slice(0, cut));
        n += r.count; hits = hits.concat(r.hits);
        return r.text + one(w.slice(cut), hon, w.slice(cut) + hon);
      }
      if (KANA_ONLY.test(w)) {                              // かなだけ（みなさん・おばあさん・が）は名前として読まない
        var kp = /^([のがはにへとをも]?)([ぁ-ゖ]{2,6})$/.exec(w);   // 職種・敬称の後の「の」＋かなの名（看護師のゆみさん）は伏せる
        if (!kp || KANA_WORD.test(kp[2]) || tailNotName(kp[2]) || /[をにでがへはて]$/.test(kp[2])) return m;
        n++; hits.push(kp[2] + hon); return kp[1] + SOME + hon;
      }
      var mid = /^(.*?[一-龥々〆ヵヶァ-ヴー])([ぁ-ゖ]+)([一-龥々]{1,2})$/.exec(w);   // 漢字＋かな＋漢字（とも子・家族と甲）
      if (mid && tailNotName(mid[2])) { lead = mid[1] + mid[2]; w = mid[3]; }      // 間のかなが助詞なら、後ろの漢字だけを名前として読む
      var tail = (/[ぁ-ゖ]+$/.exec(w) || [''])[0];
      if (tail && tailNotName(tail)) return lead + w + hon;   // 助詞・言い回しで終わるかな（医師に報告・たくさん・念のため）は名前ではない
      var kt = /^(.*?[一-龥々〆ヵヶァ-ヴー])([のがはと])([ぁ-ゖ]{2,6})$/.exec(w);   // 「本人のおばあさん」「甲乙のおばあさん」: かなの呼び方の前だけを名前として読む
      if (kt && KANA_WORD.test(kt[3])) {
        var hd = kt[1];
        while (hd && (mm = LEAD_RE.exec(hd))) { lead += mm[0]; hd = hd.slice(mm[0].length); }
        if (!hd || NOT_NAME.test(hd) || ROLE_RE.test(hd) || COMMON_WORD.test(hd) || /^ご?本人$/.test(hd)) return lead + hd + kt[2] + kt[3] + hon;
        n++; hits.push(hd); return lead + SOME + kt[2] + kt[3] + hon;
      }
      if (hon === '師長' && /看護$/.test(w)) { w = w.slice(0, -2); hon = '看護師長'; }   // 〇〇看護師長
      if (hon === '氏' && /摂$/.test(w)) return lead + w + hon;   // 摂氏
      if (JOB_HON.test(hon)) {
        var pj = PRE_JOB_LONG.exec(w);                              // 甲乙介護主任は職種の前を名前として読む（漏れより伏せすぎを選ぶ）
        if (!pj && JOB_NOUN.test(w)) return lead + w + hon;       // 嚥下評価ST・状態確認ケアマネ
        if (KATA_JOB.test(w)) return lead + w + hon;             // 決まったカタカナの語＋職種（デイ看護師・リハビリ先生）。カタカナの名前は伏せる
        if (pj) { role = pj[0]; w = w.slice(0, w.length - role.length); if (!w) return lead + role + hon; }   // 訪問看護師・甲乙介護主任
        else if (PRE_JOB.test(w)) return lead + w + hon;          // 内科医師・薬局の先生（1字の科・院・局・所）
      }
      while (w && (mm = LEAD_RE.exec(w))) { lead += mm[0]; w = w.slice(mm[0].length); }
      if (!w || NOT_NAME.test(w) || (lead && JOB_HON.test(hon) && !role && JOB_NOUN.test(w))) return lead + w + role + hon;
      if (!role) { var rm = ROLE_RE.exec(w); if (rm) { role = rm[0]; w = w.slice(0, w.length - role.length); } }
      if (!w || NOT_NAME.test(w)) return lead + w + role + hon;
      n++;
      hits.push(w + role + hon);
      return lead + SOME + role + hon;
    }
    var out = String(t).replace(/(さん|さま|様|ちゃん|くん|君)の([ぁ-ゖ]{2,6})(さん|さま|様|ちゃん|くん|君)/g, function (m, h1, w, h2) {   // 「お嫁さんのあやさん」
      if (KANA_WORD.test(w) || tailNotName(w) || /[をにでがへはて]$/.test(w)) return m;
      n++; hits.push(w + h2); return h1 + 'の' + SOME + h2;
    });
    out = out.replace(KANA_NAME_RE, function (m, pre, w, sp, hon) {   // 「ゆみさんへ」「こうの先生」
      if (KANA_WORD.test(w) || tailNotName(w) || /[をにでがへはて]$/.test(w) || (/^(?:医師|看護師|看護婦)$/.test(hon) && /[てでく]$/.test(w))) return m;
      n++; hits.push(w + sp + hon); return pre + SOME + hon;
    });
    out = out.replace(/([一-龥々]{1,4})[ 　]{1,2}([ぁ-ゖ]{2,6}|[ぁ-ゖ]{1,4}[一-龥々]{1,2})(さん|さま|様|ちゃん|くん)/g, function (m, sei, mei, hon) {   // 「乙川 ともさん」
      if (NOT_NAME.test(sei) || ROLE_RE.test(sei)) return m;
      n++; hits.push(sei + ' ' + mei + hon); return SOME + hon;
    });
    out = out.replace(/(^|[^a-z])(dr|ns|cm|pt|ot|st)[.．・ 　]{0,2}([一-龥々〆ヵヶ]{1,6})(?=[ぁ-ゖ、。・ 　)）]|$)/gi, function (m, pre, ab, w) {   // 「Dr.甲乙より」「Ns甲乙へ」「Dr甲乙指示」
      var dn = /済$/.test(w) ? '済' : ''; w = dn ? w.slice(0, -1) : w;   // 「Ns処置済み」
      if (!w) return m;
      var tl = /^(.+?)(指示|往診|回診|診察|処方|処置|来訪|来所|対応|確認|報告|連絡|相談|判断|許可)$/.exec(w);
      if (tl && !NOT_NAME.test(tl[1]) && !ROLE_RE.test(tl[1]) && !JOB_NOUN.test(tl[1]) && !COMMON_WORD.test(tl[1])) { n++; hits.push(ab + tl[1]); return pre + ab + SOME + tl[2] + dn; }
      if (NOT_NAME.test(w) || ROLE_RE.test(w) || JOB_NOUN.test(w) || COMMON_WORD.test(w) || /^(?:回診|指示|処方|診察|来訪|来所|対応|判断|許可|同行|不在|休み)$/.test(w)) return m;
      n++; hits.push(ab + w); return pre + ab + SOME + dn;
    });
    out = out.replace(HON_RE, function (m, w, hon) { return one(w, hon, m); });
    return { text: out, count: n, hits: hits };
  }
  /* 「乙川・丙山さん」「丙川と丁山さん」のように並んだ名前と、「乙川 二郎さん」の空白の前の姓も伏せる（「、」は区切りの読点が多いので読まない） */
  /* 読点の前によく来るふつうの語（本日、・転倒、）。読点で並んだ名前（甲乙、丙丁さん）は伏せ、この語だけは残す */
  function maskList(t) {
    t = String(t).replace(/(^|[^一-龥々〆ヵヶぁ-ゖァ-ヴー])([一-龥々〆ヵヶ]{1,3}|[ぁ-ゖ]{2,5}|[ァ-ヴー]{2,6})[ \u3000]〔ある方〕/g, function (m, pre, w) {   // 「乙川 二郎さん」「こうの いちろうさん」の空白の前の姓
      if (/^[ぁ-ゖ]+$/.test(w) && (KANA_WORD.test(w) || tailNotName(w) || /[をにでがへはて]$/.test(w))) return m;
      if (/^[ァ-ヴー]+$/.test(w) && KATA_JOB.test(w)) return m;
      return (NOT_NAME.test(w) || ROLE_RE.test(w) || /^(?:本日|昨日|今日|今朝|夕方|夜間|日中|朝|昼|夜|午前|午後|記入|担当|報告|連絡)$/.test(w)) ? m : pre + SOME + ' 〔ある方〕';
    });
    return t.replace(/(^|[^0-9０-９])([一-龥々〆ヵヶ]{1,4})((?:[・、とや,/][一-龥々〆ヵヶ]{1,4})*[・、とや,/]〔(?:ある方|他の方|本人)〕)/g, function (m, pre, w, rest) {
      if (NOT_NAME.test(w) || ROLE_RE.test(w) || (/^[、や,/]/.test(rest) && COMMON_WORD.test(w))) return m;
      return pre + SOME + rest.replace(/([・、とや,/])[一-龥々〆ヵヶ]{1,4}(?=[・、とや,/])/g, function (x, sep) {
        var v = x.slice(1);
        return (NOT_NAME.test(v) || ROLE_RE.test(v)) ? x : sep + SOME;
      });
    });
  }
  function maskText(s, dict) {
    var t = nfkc(s);
    for (var i = 0; i < dict.length; i++) {
      var hm = /(さん|さま|様|ちゃん|くん|君)$/.exec(dict[i].w);
      t = t.split(dict[i].w).join(dict[i].tag + (hm && /^[ぁ-ゖァ-ヶー]{1,2}(さん|さま|様|ちゃん|くん|君)$/.test(dict[i].w) ? hm[1] : ''));
    }
    return maskList(maskHonor(t).text);
  }

  function okYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s)); }
  function okHm(s) { return /^\d{2}:\d{2}$/.test(String(s)); }
  var SHIFT = { day: '日勤', night: '夜勤', daycare: 'デイ' };

  var SYSTEM = [
    'あなたは介護施設の申し送り記録を、事務所の職員が読み返すための短い要約にまとめる係です。',
    '渡す記録はすべて同じ1人の入居者（〔本人〕）のものです。',
    '守ること:',
    '1. 記録に書かれていない事実・推測・助言を書かない。',
    '2. 日付・時刻・数値・薬の名前・カタカナ語・英字の略語は、元の記録にある表記のまま書く。記録に無いものは書かない。',
    '3. 1つの文には、その文の元にした記録の番号（refs）を必ず1つ以上・3つまで付ける。番号は渡した【記録n】の n だけを使う。',
    '4. 氏名は書かない。本人は「〔本人〕」、ほかの方は「〔他の方〕」「〔ある方〕」のまま書く。',
    '5. 体調の変化・事故・受診・服薬の変更・食事や排泄の変化など、引き継ぎに要る出来事を優先し、1文は短くする。',
    '6. 答えは指定した JSON の形だけで返す。'
  ].join('\n');

  var SCHEMA = {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            text: { type: 'string' },
            refs: { type: 'array', items: { type: 'integer' } }
          },
          required: ['text', 'refs'],
          additionalProperties: false
        }
      }
    },
    required: ['items'],
    additionalProperties: false
  };

  /* 1人分の送る材料を作る。
     person = { key: 氏名の正規化キー, name, kana, alias:[名簿・申し送りのほかの表記], dup: 名簿で同じキーの方の人数 }
     rows   = その方の行だけの配列 [{kind:'resident', name, date:'YYYY-MM-DD', time, shift, body}]
     others = ほかの方の {name, kana} の一覧（伏せ字の辞書にだけ使う）
     → { ok:true, body, refs:[{n, row, date, time}] } か { ok:false, error } */
  /* 厳しくする種類があれば、AI への指示に「厳しい照合で止まる書き方をしない」を足す（2026-12-12・反証レビュー指摘4）。
     無い時は SYSTEM のまま（今までと同じ） */
  var STRICT_RULE = {
    date: '「昨日」「翌日」「月曜」など相対の日付・曜日を書かない。「14時」のような時だけの時刻は書かない。時刻は、記録の本文に「14:05」の形で書かれている時だけその形で書き、記録を書いた時刻を出来事の時刻として書かない。',
    num: '数値は元の記録と同じ単位のまま書く。単位の無い数に単位（%・回・kg・度 など）を足さない。',
    drug: '薬・処置の名前（カタカナの語・「〜薬」「〜剤」の語）は、その文の番号の記録にある語だけを書く。',
    person: '「〔他の方〕」「〔ある方〕」と、「さん」「様」の付いた呼び名を書かない。ほかの方が関わる時は「ほかの方」と書く。',
    other: '文は元の記録の言葉をそのまま使い、言い換えない。'
  };
  function systemFor(opt) {
    var S = strictOf(opt), add = [];
    FB_KINDS.forEach(function (k) { if (S[k]) add.push(STRICT_RULE[k]); });
    if (!add.length) return SYSTEM;
    return SYSTEM + '\n次の点は特に厳しく確かめるので守ること:\n' + add.map(function (t, i) { return (7 + i) + '. ' + t; }).join('\n');
  }
  function buildRequest(person, rows, others, staff, opt) {
    if (!person || typeof person.key !== 'string' || !person.key) return { ok: false, error: 'no_person' };
    if (!Array.isArray(rows) || !rows.length) return { ok: false, error: 'empty' };
    if (normName(person.name) !== person.key) return { ok: false, error: 'mixed' };
    if (Number(person.dup) > 1) return { ok: false, error: 'dup' };
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!r || r.kind !== 'resident' || !r.name || normName(r.name) !== person.key) return { ok: false, error: 'mixed' };
    }
    if (!(Number(person.dup) >= 1)) return { ok: false, error: 'no_roster' };   // 名簿で確かめられない時は送らない側に倒す
    if (rows.length > MAX_ROWS) return { ok: false, error: 'too_long' };
    var dict = maskDict(person, others, staff);
    var sorted = rows.slice().sort(function (a, b) {
      var x = String(a.date || '') + ' ' + String(a.time || ''), y = String(b.date || '') + ' ' + String(b.time || '');
      return x < y ? -1 : x > y ? 1 : 0;
    });
    var refs = [];
    var lines = [];
    sorted.forEach(function (r, idx) {
      var n = idx + 1;
      var date = okYmd(r.date) ? r.date : '';
      var time = okHm(r.time) ? r.time : '';
      var text = maskText(String(r.body == null ? '' : r.body), dict).replace(/\r\n?/g, '\n').trim();
      refs.push({ n: n, row: r, date: date, time: time, text: text });
      lines.push('【記録' + n + '】' + (date || '日付不明') + (time ? ' ' + time : '') + (SHIFT[r.shift] ? ' ' + SHIFT[r.shift] : '') + '\n' + text);
    });
    var content = '次の記録を要約してください。\n\n' + lines.join('\n\n');
    if (content.length > MAX_CHARS) return { ok: false, error: 'too_long' };
    /* 送る直前の守り: 伏せた後の文に、辞書の語（氏名）が残っていれば送らない */
    var nk = nfkc(content);
    for (var j = 0; j < dict.length; j++) if (nk.indexOf(dict[j].w) >= 0) return { ok: false, error: 'name_left' };
    var body = {
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system: systemFor(opt),
      messages: [{ role: 'user', content: content }],
      output_config: { format: { type: 'json_schema', schema: SCHEMA } }
    };
    return { ok: true, body: body, refs: refs, dict: dict };
  }

  /* su-ai の答え（{ok:true, status, data}）から items を取り出す。形が違えば null */
  function parseReply(res) {
    if (!res || res.ok !== true || !res.data || typeof res.data !== 'object') return null;
    /* 断り・出力の形に合わないまま終わった・上限で切れた答えは、中身を読まずに捨てる（2026-12-22） */
    var sr = String(res.data.stop_reason == null ? '' : res.data.stop_reason);
    if (sr === 'refusal' || sr === 'schema_enforcement_failed' || sr === 'max_tokens') return null;
    var c = res.data.content;
    if (!Array.isArray(c)) return null;
    var txt = '';
    c.forEach(function (b) { if (b && b.type === 'text' && typeof b.text === 'string') txt += b.text; });
    if (!txt) return null;
    var o = null;
    try { o = JSON.parse(txt); } catch (e) { return null; }
    if (!o || !Array.isArray(o.items)) return null;
    return o.items;
  }

  /* ── 確かめ ─────────────────────────────────── */
  var KNUM = { '〇': 0, '零': 0, '一': 1, '二': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  var KUNIT = { '十': 10, '百': 100, '千': 1000 };
  /* 漢数字は、数え方の語（回・割・錠・度・日・時・分 など）が後ろに続く時だけ数にする。
     「一時的」「十分（じゅうぶん）」「一緒」は数にしない。位取り（三十八・二百）も並び（三八＝38）も読む */
  var KCNT = /^(?:回|割|錠|包|度|個|枚|日|時(?![的中停預帰外期])|分(?!の)|人|本|杯|口|週|か月|ヶ月|ケ月|カ月|年|歳|才|秒|粒|滴|袋|食|ml|mg|kg|cc|g|%|％|℃|・|点|単位|カプセル|cap|μg|µg|mcg|ug|meq|iu)/;
  function kanjiVal(m) {
    var i, c;
    if (!/[十百千]/.test(m)) { var d = ''; for (i = 0; i < m.length; i++) d += KNUM[m.charAt(i)]; return Number(d); }
    var total = 0, cur = 0;
    for (i = 0; i < m.length; i++) {
      c = m.charAt(i);
      if (KUNIT[c]) { total += (cur || 1) * KUNIT[c]; cur = 0; } else cur = cur * 10 + KNUM[c];
    }
    return total + cur;
  }
  function kanjiNum(s) {
    s = String(s);
    return s.replace(/[〇零一二三四五六七八九十百千]+/g, function (m, off) {
      var nx = s.slice(off + m.length);
      if (!KCNT.test(nx)) return m;
      if (m === '十' && nx.charAt(0) === '分') return m;   // 十分（じゅうぶん）
      return String(kanjiVal(m));
    }).replace(/(\d)[・点](\d)/g, '$1.$2');                 // 三七・五度 → 37.5度
  }
  /* 比べる前の正規化（全角→半角・漢数字→数字・小文字・午後の時刻を24時間へ） */
  function prep(s) {
    return kanjiNum(nfkc(s)).toLowerCase()
      .replace(/午後\s*(\d{1,2})(?=\s*[時:])/g, function (m, h) { h = Number(h); return String(h < 12 ? h + 12 : h); })
      .replace(/午前\s*(?=\d)/g, '');
  }
  function z2(n) { return ('0' + n).slice(-2); }
  function okMD(mo, d) { mo = Number(mo); d = Number(d); return mo >= 1 && mo <= 12 && d >= 1 && d <= 31; }

  /* 文から日付を抜く。戻り値は {y,md} の一覧（y は年が書いてある時だけ）・年だけの一覧・抜いた後の文 */
  function takeDates(s) {
    var out = [], years = [];
    s = s.replace(/(\d{4})\s*[-\/年.]\s*(\d{1,2})\s*[-\/月.]\s*(\d{1,2})\s*日?/g, function (m, y, mo, d) { out.push({ y: Number(y), md: Number(mo) + '-' + Number(d) }); return ' '; });
    s = s.replace(/(\d{1,2})\s*月\s*(\d{1,2})\s*日/g, function (m, mo, d) { out.push({ y: 0, md: Number(mo) + '-' + Number(d) }); return ' '; });
    s = s.replace(/(^|[^\d\/.])(\d{1,2})\/(\d{1,2})(?![\d\/])/g, function (m, pre, mo, d) {
      if (!okMD(mo, d)) return m;                            // 血圧 130/80 などは日付にしない
      out.push({ y: 0, md: Number(mo) + '-' + Number(d) }); return pre + ' ';
    });
    s = s.replace(/(\d{4})\s*年/g, function (m, y) { years.push(Number(y)); return ' '; });
    return { list: out, years: years, rest: s };
  }
  /* 文から時刻を抜く。'HH:MM' か 'HH:'（時だけ）。「14時半」は 14:30 */
  function takeTimes(s) {
    var out = [];
    s = s.replace(/(\d{1,2})\s*[:]\s*(\d{2})(?!\d)/g, function (m, h, mi) { out.push(z2(Number(h)) + ':' + mi); return ' '; });
    s = s.replace(/(\d{1,2})\s*時\s*(\d{1,2})\s*分/g, function (m, h, mi) { out.push(z2(Number(h)) + ':' + z2(Number(mi))); return ' '; });
    s = s.replace(/(\d{1,2})\s*時\s*半/g, function (m, h) { out.push(z2(Number(h)) + ':30'); return ' '; });
    s = s.replace(/(\d{1,2})\s*時(?!間)/g, function (m, h) { out.push(z2(Number(h)) + ':'); return ' '; });
    return { list: out, rest: s };
  }
  /* 数と単位の組（'37.5|度'・'3|回'・単位なしは '3|'）。単位を入れ替えた答えを止めるため */
  var NUM_RE = /(\d+(?:\.\d+)?)\s*(度|°c|%|回|割|単位|カプセル|cap|錠|包|個|枚|日|分|人|本|杯|口|週|か月|ヶ月|ケ月|カ月|月|年|歳|才|時間|秒|粒|滴|袋|食|kg|mmhg|μg|µg|mcg|ug|meq|iu|mg|ml|cc|cm|g|l(?![a-z]))?/g;
  function takeNums(s) {
    var out = [];
    s = String(s).replace(/(spo|sao|sat|co|o)2(?![\d.])/g, '$1 ');   // SpO2・O2 の「2」は数に数えない
    s = s.replace(/(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)/g, function (m, a, b) {   // 血圧 130/80 は組で1つ
      out.push({ n: String(Number(a)) + '/' + String(Number(b)), u: '/' }); return ' ';
    });
    s.replace(NUM_RE, function (m, n, u, off) {
      u = u || '';
      if (u === '日') { var nx = s.slice(off + m.length); u = /^目/.test(nx) ? '日目' : /^分/.test(nx) ? '日分' : /^(?:間|中|程|ほど|ぶり)/.test(nx) ? '日間' : u; }   // 「2日間」「3日目」「5日分」は日付の日ではない
      if (u === '°c') u = '度';
      if (/^[ヶケカ]月$/.test(u)) u = 'か月';
      if (u === 'cap') u = 'カプセル';
      if (/^(?:μg|µg|ug)$/.test(u)) u = 'mcg';
      var o = { n: String(Number(n)), u: u };
      if (!u) {   // 単位の無い数が何の値か（直前の語で決める）: t 体温・s SpO2・p 脈・w 体重
        var pv = s.slice(Math.max(0, off - 6), off);
        o.t = /(?:kt|bt|体温|検温|熱)\s*[:：]?\s*$/.test(pv) ? 't' : /(?:spo|sao|sat|酸素|飽和度)\s*[:：]?\s*$/.test(pv) ? 's' : /(?:p|hr|pr|脈|脈拍)\s*[:：]?\s*$/.test(pv) ? 'p' : /(?:bw|体重)\s*[:：]?\s*$/.test(pv) ? 'w' : '';
      }
      if (u === '日' && /^(?:に|の|は|から|まで|朝|昼|夕|夜|午|、)/.test(s.slice(off + m.length))) o.dd = 1;   // 「5日に受診」の日付の日
      out.push(o);
      return m;
    });
    return out;
  }
  /* 薬名らしい語・元の表記のまま書かせる語: カタカナ3字以上・英字2字以上・漢方らしい名前（漢字2字以上＋湯・散・丸・錠）・薬の種類の語 */
  var DRUG_KIND_RE = /眠剤|睡眠薬|睡眠導入剤|下剤|緩下剤|座薬|坐薬|頓服|頓用|解熱剤|鎮痛剤|痛み止め|降圧剤|降圧薬|抗生剤|抗生物質|湿布|軟膏|点眼|目薬|インスリン|貼付剤|浣腸|吸入|酸素/g;
  function takeWords(s) {
    var out = [];
    var t = String(s).replace(/〔本人〕|〔他の方〕|〔ある方〕/g, ' ');
    (t.match(/[ァ-ヶー]{3,}/g) || []).forEach(function (w) { if (!/^ー+$/.test(w)) out.push(w); });
    (t.match(/[a-z][a-z0-9]*[a-z0-9]/g) || []).forEach(function (w) { if (w.length >= 2) out.push(w); });
    (t.match(/[一-龥]{2,}(?:湯|散|丸|錠)/g) || []).forEach(function (w) { out.push(w); });
    (t.match(DRUG_KIND_RE) || []).forEach(function (w) { out.push(w); });
    return out;
  }
  /* 厳しい照合の薬名らしい語: カタカナ2字以上・漢字の後の「薬」「剤」（下剤・内服薬 など） */
  function takeWordsStrict(s) {
    var out = [];
    var t = String(s).replace(/〔本人〕|〔他の方〕|〔ある方〕/g, ' ');
    (t.match(/[ァ-ヶー]{2,}/g) || []).forEach(function (w) { if (!/^ー+$/.test(w)) out.push(w); });
    (t.match(/[一-龥]{1,6}(?:薬|剤)/g) || []).forEach(function (w) { out.push(w); });
    return out;
  }
  /* 厳しい照合の「その他」: 文の漢字・カタカナの2字の並びのうち、元の記録に無いものが4割を超えたら止める（並びが3つ未満の短い文は見ない） */
  var OVERLAP_MIN = 0.6;
  function overlapOk(p, hay) {
    var t = String(p).replace(/〔本人〕|〔他の方〕|〔ある方〕/g, ' ');
    var grams = [], seen = {};
    (t.match(/[一-龥々ァ-ヶー]{2,}/g) || []).forEach(function (run) {
      for (var i = 0; i + 2 <= run.length; i++) { var g = run.substr(i, 2); if (!seen[g]) { seen[g] = 1; grams.push(g); } }
    });
    if (grams.length < 3) return true;
    var hit = 0;
    grams.forEach(function (g) { if (hay.indexOf(g) >= 0) hit++; });
    return hit / grams.length >= OVERLAP_MIN;
  }
  /* 返事の種類（2026-12-12 本人指示）。画面の順に並べる。中身は持たず、種類の名前だけ */
  var FB_KINDS = ['date', 'num', 'drug', 'person', 'other'];
  var FB_LABEL = { date: '日時', num: '数値', drug: '薬名', person: '人名', other: 'その他' };
  /* 照合の止まった理由 → 返事の種類（厳しくする種類を決める時の対応・time は日時・word は薬名・name は人名） */
  var REASON_KIND = { date: 'date', time: 'date', num: 'num', word: 'drug', name: 'person', other: 'other', ref: 'other', shape: 'other' };
  /* opt から厳しくする種類を取り出す。知らない種類は捨てる */
  function strictOf(opt) {
    var out = {}, s = opt && opt.strict;
    FB_KINDS.forEach(function (k) { out[k] = !!(s && s[k] === true); });
    return out;
  }
  /* 厳しくする種類を合わせる。server: 共通 DB が返した種類の一覧（読めない時は null＝全部の種類を厳しくする）・local: この画面で違うと言われた種類 */
  function strictSet(server, local) {
    var out = {};
    FB_KINDS.forEach(function (k) { out[k] = false; });
    if (!Array.isArray(server)) FB_KINDS.forEach(function (k) { out[k] = true; });
    else server.forEach(function (k) { if (FB_LABEL[k]) out[k] = true; });
    if (local && typeof local === 'object') FB_KINDS.forEach(function (k) { if (local[k] === true) out[k] = true; });
    return out;
  }
  /* 返事の送る形。verdict 'good' | 'wrong'、picks は違うと選んだ文ごとの種類の一覧（文の中身・番号は受け取らない）。
     → { verdict, kinds } か null（形が違う時）。kinds は wrong の時だけ種類ごとの文の数（0 の種類は入れない） */
  function fbPayload(verdict, picks) {
    if (verdict === 'good') return (picks == null || (Array.isArray(picks) && !picks.length)) ? { verdict: 'good', kinds: {} } : null;
    if (verdict !== 'wrong' || !Array.isArray(picks) || !picks.length || picks.length > MAX_ITEMS) return null;
    var kinds = {};
    for (var i = 0; i < picks.length; i++) {
      if (!FB_LABEL[picks[i]]) return null;
      kinds[picks[i]] = (kinds[picks[i]] || 0) + 1;
    }
    return { verdict: 'wrong', kinds: kinds };
  }
  /* 管理者に見せる1行（共通 DB の counts から）。形が違えば null */
  function countsLine(c, days) {
    if (!c || typeof c !== 'object') return null;
    var keys = ['good', 'wrong'].concat(FB_KINDS);
    for (var i = 0; i < keys.length; i++) { var v = c[keys[i]]; if (typeof v !== 'number' || !(v >= 0) || Math.floor(v) !== v) return null; }
    var d = Number(days) >= 1 ? Math.floor(Number(days)) : 30;
    return '直近' + d + '日の返事: 役に立った ' + c.good + '件・違う所がある ' + c.wrong + '件（違うと言われた文: '
      + FB_KINDS.map(function (k) { return FB_LABEL[k] + ' ' + c[k]; }).join('・') + '）';
  }

  /* 相対の日付・曜日（昨日・翌日・月曜 など）。元の記録に同じ語が無ければ止める */
  var REL_RE = /一昨日|昨日|今日|明日|本日|前日|翌日|昨夜|昨晩|今朝|今夜|[月火水木金土日]曜/g;

  /* refs の指す記録から、照らし合わせる材料を作る */
  function sourceOf(refList) {
    var hay = '', md = {}, ymd = {}, years = {}, days = {}, times = {}, hours = {}, nums = {}, bare = {}, tmp = {};
    function addDate(y, k) { md[k] = 1; days[k.split('-')[1]] = 1; if (y) { ymd[y + '-' + k] = 1; years[y] = 1; } }
    refList.forEach(function (r) {
      var p = prep(r.text);
      hay += '\n' + p;
      if (okYmd(r.date)) {
        var d = r.date.split('-');
        addDate(Number(d[0]), Number(d[1]) + '-' + Number(d[2]));   // ★日付・時刻の数は数値の照らし合わせに入れない（「3回」が3日の記録で通らないように）
      }
      if (okHm(r.time)) { times[r.time] = 1; hours[r.time.slice(0, 3)] = 1; }
      var td = takeDates(p);
      td.list.forEach(function (o) { addDate(o.y, o.md); });
      td.years.forEach(function (y) { years[y] = 1; });
      var tt = takeTimes(td.rest);
      tt.list.forEach(function (k) { if (k.length === 5) { times[k] = 1; } hours[k.slice(0, 3)] = 1; });
      takeNums(tt.rest).forEach(function (o) { nums[o.n + '|' + o.u] = 1; if (o.u !== '/') bare[o.n] = 1; if (o.t) tmp[o.t + '|' + o.n] = 1; });   // 日付・時刻を抜いた後の文から取る
    });
    return { hay: hay, md: md, ymd: ymd, years: years, days: days, times: times, hours: hours, nums: nums, bare: bare, tmp: tmp };
  }

  /* 返った items を確かめる。refs は buildRequest の refs、dict は伏せ字の辞書。
     → { ok:true, items:[{text, refs:[{n,date,time,row}]}] } か { ok:false, reason, at, strict }（reason は種類だけ・中身は持たない）
     opt.strict = { date, num, drug, person, other }（true の種類は照合を厳しくする・2026-12-12 本人指示）。
     ★厳しい照合は、ふつうの照合に止める道を足すだけ（ふつうで止まる答えは厳しくても必ず止まる）。opt が無ければ今までと同じ。
       日時: 相対の語（昨日・翌日・曜日など）と時だけの時刻（14時）は、元の記録にあっても止める
       数値: 単位なしの数に単位を付けた・体温の後の数を度と書いた・「5日に」を日付の日として照らした・日と日間を読み替えた、の例外を通さない
       薬名: カタカナ2字以上と「〜薬」「〜剤」の語も、元の記録（その文の番号の記録）に無ければ止める
       人名: 敬称の付いた語は元の記録にあっても止める。〔他の方〕〔ある方〕を書いた文も止める
       その他: 文の語（漢字・カタカナの2字の並び）のうち、その文の番号の記録にあるものが6割に満たなければ止める */
  function verify(items, refs, dict, opt) {
    var S = strictOf(opt);
    if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS) return { ok: false, reason: 'shape', at: -1 };
    var byN = {};
    (refs || []).forEach(function (r) { byN[r.n] = r; });
    var out = [];
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!it || typeof it.text !== 'string' || !Array.isArray(it.refs)) return { ok: false, reason: 'shape', at: i };
      var text = it.text.trim();
      if (!text || text.length > MAX_ITEM_LEN) return { ok: false, reason: 'shape', at: i };
      if (!it.refs.length || it.refs.length > MAX_REFS) return { ok: false, reason: 'ref', at: i };
      var rl = [], seen = {};
      for (var k = 0; k < it.refs.length; k++) {
        var n = it.refs[k];
        if (typeof n !== 'number' || Math.floor(n) !== n || !byN[n]) return { ok: false, reason: 'ref', at: i };
        if (!seen[n]) { seen[n] = 1; rl.push(byN[n]); }
      }
      /* 氏名（伏せ字の辞書の語・敬称の付いた名前）が出ていれば出さない */
      var tn = nfkc(text);
      for (var d = 0; d < (dict || []).length; d++) if (tn.indexOf(dict[d].w) >= 0) return { ok: false, reason: 'name', at: i };
      var hh = maskHonor(tn).hits, sent = rl.map(function (r) { return nfkc(r.text); }).join('\n');
      for (var h2 = 0; h2 < hh.length; h2++) if (sent.indexOf(hh[h2]) < 0) return { ok: false, reason: 'name', at: i };
      if (S.person && (hh.length || /〔(?:他の方|ある方)〕/.test(tn))) return { ok: false, reason: 'name', at: i, strict: 1 };
      var src = sourceOf(rl);
      var p = prep(text);
      var rel = p.match(REL_RE) || [];
      for (var q = 0; q < rel.length; q++) if (src.hay.indexOf(rel[q]) < 0) return { ok: false, reason: 'date', at: i };
      if (S.date && rel.length) return { ok: false, reason: 'date', at: i, strict: 1 };
      var td = takeDates(p);
      for (var a = 0; a < td.list.length; a++) {
        var dt = td.list[a];
        if (dt.y ? !src.ymd[dt.y + '-' + dt.md] : !src.md[dt.md]) return { ok: false, reason: 'date', at: i };
      }
      for (var y = 0; y < td.years.length; y++) if (!src.years[td.years[y]]) return { ok: false, reason: 'date', at: i };
      var tt = takeTimes(td.rest);
      for (var b = 0; b < tt.list.length; b++) {
        var tk = tt.list[b];
        if (tk.length === 5 ? !src.times[tk] : !src.hours[tk]) return { ok: false, reason: 'time', at: i };
        if (S.date && tk.length !== 5) return { ok: false, reason: 'time', at: i, strict: 1 };
      }
      var ns = takeNums(tt.rest);
      for (var c = 0; c < ns.length; c++) {
        var o = ns[c];
        /* 単位のある数は同じ単位の組だけで照らす。例外: 記録で体温の後の単位なしの数（KT37.5）を「度」で書いた時・
           記録の日付の「日」を日付として書いた時（3日に受診）・「3日」と「3日間」・記録で単位なしの数に
           %・回・kg を付けた時は、記録で同じ値の測定（SpO2・脈・体重）の後の数で範囲内の時だけ（SpO2 96→96%・P72→72回） */
        var v = Number(o.n);
        var okN = o.u === '/' ? src.nums[o.n + '|/']
          : o.u ? (src.nums[o.n + '|' + o.u]
            || (o.u === '度' && src.tmp['t|' + o.n] && v >= 34 && v <= 42)
            || (o.u === '日' && o.dd && src.days[o.n])
            || (o.u === '日' && !o.dd && src.nums[o.n + '|日間']) || (o.u === '日間' && src.nums[o.n + '|日'])
            || (o.u === '%' && src.tmp['s|' + o.n] && v >= 50 && v <= 100) || (o.u === '回' && src.tmp['p|' + o.n] && v >= 30 && v <= 200) || (o.u === 'kg' && src.tmp['w|' + o.n] && v >= 20 && v <= 150))
          : src.bare[o.n];
        if (!okN) return { ok: false, reason: 'num', at: i };
        if (S.num && !(o.u === '/' ? src.nums[o.n + '|/'] : o.u ? src.nums[o.n + '|' + o.u] : src.bare[o.n])) return { ok: false, reason: 'num', at: i, strict: 1 };
      }
      var ws = takeWords(p);
      for (var e = 0; e < ws.length; e++) if (src.hay.indexOf(ws[e]) < 0) return { ok: false, reason: 'word', at: i };
      if (S.drug) {
        var ws2 = takeWordsStrict(p);
        for (var e2 = 0; e2 < ws2.length; e2++) if (src.hay.indexOf(ws2[e2]) < 0) return { ok: false, reason: 'word', at: i, strict: 1 };
      }
      if (S.other && !overlapOk(p, src.hay)) return { ok: false, reason: 'other', at: i, strict: 1 };
      rl.sort(function (x, y2) { return x.n - y2.n; });
      out.push({ text: text, refs: rl.map(function (r) { return { n: r.n, date: r.date, time: r.time, row: r.row }; }) });
    }
    return { ok: true, items: out };
  }

  /* 職員向けの断りの文（コード・技術用語を出さない） */
  var REASON_MSG = {
    shape: 'AI の答えの形が正しくなかったため、要約を出しませんでした。',
    ref: 'AI の要約に、元の記録へ戻れない文があったため、要約を出しませんでした。',
    name: 'AI の要約に氏名が含まれていたため、要約を出しませんでした。',
    date: 'AI の要約に、元の記録に無い日付があったため、要約を出しませんでした。',
    time: 'AI の要約に、元の記録に無い時刻があったため、要約を出しませんでした。',
    num: 'AI の要約に、元の記録に無い数値があったため、要約を出しませんでした。',
    word: 'AI の要約に、元の記録に無い語（薬の名前など）があったため、要約を出しませんでした。',
    other: 'AI の要約に、元の記録と言い回しが大きく離れた文があったため、要約を出しませんでした。'
  };
  var BUILD_MSG = {
    no_person: '入居者を選んでから押してください。',
    empty: 'この期間にこの方の記録がありません。',
    mixed: 'この方の記録だけを取り出せなかったため、AI へ送りませんでした。',
    too_long: '記録が多すぎるため送りませんでした。期間を短くしてからもう一度押してください。',
    name_left: '氏名を伏せきれなかったため、AI へ送りませんでした。',
    no_roster: 'この端末の入居者マスタの名簿でこの方を確かめられないため、AI へ送りませんでした。入居者マスタを一度開いてから、もう一度押してください。',
    dup: '入居者マスタの名簿に同じお名前の方が2人以上いるため、この方の記録だけを取り出せません。AI へ送りませんでした。'
  };

  /* ── 「元を必ず読む」の印と、要約の後に元を開いた割合（2026-12-18 本人指示） ──
     印: 元の記録（AI の文ではない）に決まった語が1つでもあれば付ける。AI が要約から落としても印は出る。
         語の表は仮置き（「転倒なし」のような打ち消しでも付ける＝読まずに済ませる側に倒さない）
     割合: 端末の中で、月ごとに数だけを数える。残すのは「年-月」と回数だけ（氏名・番号・記録の日付・要約の文は残さない） */
  var MUST_GROUPS = [
    { label: '転倒', words: ['転倒', '転落', '尻もち', '尻餅', '転んで', '転んだ', '転び', 'ころん', 'こけて', 'こけた', '座り込', 'ずり落ち', '床に座'] },
    { label: '発熱', words: ['発熱', '熱発', '微熱', '高熱', '熱あり', '熱が出', '熱がある', '熱感'],
      /* 体温を数字だけで書いた時（KT38.2℃・体温38.5度・BT37.6）。37.5 以上を発熱とみなす（仮置き） */
      fn: function (s) {
        var re = /(KT|BT|体温|検温)[:：]?(\d{2}(?:\.\d)?)/gi, m;
        while ((m = re.exec(s))) if (Number(m[2]) >= 37.5 && Number(m[2]) < 43) return true;
        return false;
      } },
    { label: '受診', words: ['受診', '救急車', '救急要請', '救急搬送', '救急外来', '救急隊', '搬送', '入院', '通院', '往診', '病院へ', '病院に'] },
    { label: '薬の変更', words: ['薬の変更', '薬変更', '処方変更', '減薬', '増薬', '誤薬', '与薬ミス', '服薬ミス', '新規処方', '新しい薬'],
      /* 薬・処方の語（またはカタカナ3字以上の薬名らしい語）の後ろ6字までに、変わったことを表す語がある時。
         同じ行の中だけで見る（改行をまたがない）。服薬・与薬・配薬（薬を渡す介助）は薬の語に数えない */
      fn: function (s) {
        var t = s.replace(/服薬|与薬|配薬|薬局/g, '□');
        if (/(薬|剤|処方|内服|頓用|頓服)[^。、\n]{0,6}(変更|変わ|中止|中断|減量|増量|追加|開始|終了|切り替|切替|やめ|止め|出た|出る|なくな)/.test(t)) return true;
        return /[ァ-ヶ]{2}[ァ-ヶー]+[^。、\n]{0,4}(減量|増量|中止|変更|追加)/.test(t);
      } }
  ];
  /* 1つの記録の本文から、当たった区分の名前を返す（当たらなければ空の配列）。改行は残し、行の中の空白だけを消す */
  function mustWords(body) {
    var s = nfkc(body).replace(/\r\n?/g, '\n').replace(/[ \t　]/g, '');
    var out = [];
    MUST_GROUPS.forEach(function (g) {
      for (var i = 0; i < g.words.length; i++) if (s.indexOf(g.words[i]) >= 0) { out.push(g.label); return; }
      if (g.fn && g.fn(s)) out.push(g.label);
    });
    return out;
  }
  /* その方の行から、元を必ず読む記録を日時の順に返す → [{row, date, time, labels}] */
  function mustRead(rows) {
    var out = [];
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r) return;
      var lb = mustWords(r.body);
      if (lb.length) out.push({ row: r, date: okYmd(r.date) ? r.date : '', time: okHm(r.time) ? r.time : '', labels: lb });
    });
    out.sort(function (a, b) { var x = a.date + ' ' + a.time, y = b.date + ' ' + b.time; return x < y ? -1 : x > y ? 1 : 0; });
    return out;
  }

  var STATS_KEY = 'hosum_open_stats';   // 端末に残す鍵（中身は {v:1, m:{'YYYY-MM':{s,o,ms,md}}} の数だけ）
  var STATS_MONTHS = 24;                // 残す月の数（古い月から捨てる）
  var STATS_FIELDS = ['s', 'o', 'ms', 'md'];   // s=要約を出した回数・o=そのうち元を開いた回数・ms=印のあった回数・md=そのうち印の記録を全部開いた（既読）回数
  function monthOf(d) {
    d = d instanceof Date ? d : new Date(d);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2);
  }
  function okMonth(m) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(String(m)); }
  function okCount(n) { return typeof n === 'number' && isFinite(n) && n >= 0 && n <= 1e7 && Math.floor(n) === n; }
  /* 端末の文字列を読み直す。形が崩れていれば空から（崩れた月だけ捨てる）。 */
  function statsParse(raw) {
    var o = null;
    try { o = typeof raw === 'string' && raw ? JSON.parse(raw) : null; } catch (e) { o = null; }
    var m = {};
    if (o && typeof o === 'object' && o.v === 1 && o.m && typeof o.m === 'object' && !Array.isArray(o.m)) {
      Object.keys(o.m).forEach(function (k) {
        var c = o.m[k];
        if (!okMonth(k) || !c || typeof c !== 'object') return;
        var ok = true, row = {};
        STATS_FIELDS.forEach(function (f) { var n = c[f] == null ? 0 : c[f]; if (!okCount(n)) ok = false; row[f] = n; });
        if (ok && row.o <= row.s && row.ms <= row.s && row.md <= row.ms) m[k] = row;
      });
    }
    return { v: 1, m: m };
  }
  /* 月に1つ足した文字列を返す。field は s・o・ms・md。月か種類が違えば null（書かない） */
  function statsAdd(raw, month, field) {
    if (!okMonth(month) || STATS_FIELDS.indexOf(field) < 0) return null;
    var st = statsParse(raw);
    var c = st.m[month] || (st.m[month] = { s: 0, o: 0, ms: 0, md: 0 });
    c[field]++;
    if (c.o > c.s || c.ms > c.s || c.md > c.ms) return null;   // 数の並びが崩れる足し方はしない
    var ks = Object.keys(st.m).sort();
    while (ks.length > STATS_MONTHS) delete st.m[ks.shift()];
    return JSON.stringify(st);
  }
  /* 管理者に出す行（新しい月から）。→ [{month, label, shown, opened, pct, must, mustDone, text}] */
  function statsRows(raw) {
    var st = statsParse(raw);
    return Object.keys(st.m).sort().reverse().map(function (k) {
      var c = st.m[k], p = k.split('-');
      var pct = c.s ? Math.round(c.o * 100 / c.s) : null;
      var label = p[0] + '年' + Number(p[1]) + '月';
      var text = label + ': 要約 ' + c.s + '回・元を開いた ' + c.o + '回（' + (pct == null ? '—' : pct + '%') + '）'
        + (c.ms ? '・「元を必ず読む」の印 ' + c.ms + '回のうち既読 ' + c.md + '回' : '');
      return { month: k, label: label, shown: c.s, opened: c.o, pct: pct, must: c.ms, mustDone: c.md, text: text };
    });
  }

  var api = {
    MUST_GROUPS: MUST_GROUPS, mustWords: mustWords, mustRead: mustRead,
    STATS_KEY: STATS_KEY, STATS_MONTHS: STATS_MONTHS, monthOf: monthOf, statsParse: statsParse, statsAdd: statsAdd, statsRows: statsRows,
    VERSION: VERSION, PURPOSE: PURPOSE, MODEL: MODEL, MAX_ROWS: MAX_ROWS, MAX_CHARS: MAX_CHARS, MAX_REFS: MAX_REFS, SELF: SELF, OTHER: OTHER, SOME: SOME,
    SYSTEM: SYSTEM, SCHEMA: SCHEMA, REASON_MSG: REASON_MSG, BUILD_MSG: BUILD_MSG,
    normName: normName, nameVariants: nameVariants, maskDict: maskDict, maskText: maskText,
    buildRequest: buildRequest, parseReply: parseReply, verify: verify, kanjiNum: kanjiNum, maskHonor: maskHonor,
    FB_KINDS: FB_KINDS, systemFor: systemFor, FB_LABEL: FB_LABEL, REASON_KIND: REASON_KIND, strictSet: strictSet, fbPayload: fbPayload, countsLine: countsLine
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HoSumCalc = api;
})(typeof window !== 'undefined' ? window : this);
