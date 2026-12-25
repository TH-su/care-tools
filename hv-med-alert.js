/* hv-med-alert.js — 受診の結果の薬に「知らせの印」を付ける純関数と、印の元の表（2026-12-07 本人指示）
 *
 * 入居者マスタの「🏥 受診の結果の薬」（rm-hvmed.js）が、受診の結果で新しく入る行に、
 *   1. 同じ成分・同じ働きの薬の重なり（dup）
 *   2. よく知られた飲み合わせ（ix）
 *   3. 腎機能で量に注意が要る薬（renal）
 * の印を出す。★印は知らせだけ。直し案・反映の記録・印（srcKey）・送る中身は一切変えず、反映・見送りのボタンも止めない。
 * 反映するかどうかは看護職・薬剤師が決める。印が無いことは、重なりや飲み合わせが無いことを意味しない。
 *
 * 表の約束（試験 check/unit/hv_med_alert_test.js が確かめる）:
 *   - どの決まりにも元（src）を書く: kind は 'pmda'（添付文書・医薬品医療機器総合機構の公開の画面）か 'facility'（施設で決めた表）、
 *     ref に元の名前と欄、checked に確かめた日（YYYY-MM-DD）。pmda は確かめた画面の url も書く
 *   - 載せるのは一般の薬理の知識だけ。入居者の処方は1文字も写さない（公開リポジトリ）
 *   - 成分の見分けは、薬価基準収載医薬品コード（meds-yakka-yj.js）の先頭7桁（成分）と、行の文に成分名・商品名があるか、の2つで行う
 *     （meds-yakka-yj.js は内用薬だけなので、貼り薬・外用は名前だけで見る）
 *   - 入居者マスタには腎機能の値（eGFR・クレアチニン）が無いので、腎機能の印は「その薬の性質」の知らせで、この方の値は見ていない
 * 通信・端末への保存・画面の部品には触らない。
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-07';

  /* 表の版と、薬剤師が表全体を確かめた日・確かめた人。
     ★確かめた記録の正本は共通 DB（統合 0194・2026-12-12 本人指示）。薬剤師が受診連絡の画面の「注意の表」で［表をすべて確かめた］を押す。
       下の REVIEW は空のまま置き、DB の記録が使えない時（関数がまだ無い）の古い道としてだけ読む（コードを直して確かめを残さない）。
     ★表（GROUPS・RULES・SAME）を変えたら VERSION を上げる（試験 hv_med_alert_test の「表の中身と版の組」が赤くなって知らせる）。
       版が変わると前の版の確かめは効かず、メニューに「確かめがまだ」の札が出る。
     ★確かめた日から180日を過ぎたら、メニューの「受診連絡」のタイルに管理者だけの札を出す
       （受診連絡の画面が reviewBase を端末の控え hv_menu_due の tbl に書き、メニューが今日の日付で数える）。
     各決まりの src.checked は、その決まりを作った時に元の資料と見比べた日（表全体の確かめとは別） */
  var REVIEW = { version: VERSION, checked: '', by: '' };
  var REVIEW_DAYS = 180;

  /* 薬のまとまり。names は成分名と、成分名を品名に含まない商品名。薬価基準の品名に names のどれかを含むコードの先頭7桁が、そのまとまりの成分になる */
  var GROUPS = {
    acid:   { label: '胃酸を抑える薬（PPI・P-CAB・H2 ブロッカー）',
              names: ['オメプラゾール', 'ランソプラゾール', 'ラベプラゾール', 'エソメプラゾール', 'ネキシウム', 'タケキャブ', 'ボノプラザン', 'ファモチジン', 'ラフチジン', 'ニザチジン', 'アシノン', 'ガスター', 'タケプロン', 'パリエット', 'オメプラール'] },
    nsaid:  { label: '痛み止め（NSAIDs）',
              names: ['ロキソプロフェン', 'ロキソニン', 'セレコキシブ', 'セレコックス', 'ジクロフェナク', 'ボルタレン', 'イブプロフェン', 'ブルフェン', 'メロキシカム', 'モービック', 'エトドラク', 'ハイペン', 'ナプロキセン', 'ナイキサン'] },
    hypno:  { label: '睡眠薬・抗不安薬（ベンゾジアゼピン系とその仲間）',
              names: ['ゾルピデム', 'マイスリー', 'ゾピクロン', 'アモバン', 'エスゾピクロン', 'ルネスタ', 'ブロチゾラム', 'レンドルミン', 'トリアゾラム', 'ハルシオン', 'フルニトラゼパム', 'サイレース', 'エチゾラム', 'デパス', 'アルプラゾラム', 'ソラナックス', 'コンスタン', 'ロラゼパム', 'ワイパックス', 'ジアゼパム', 'セルシン', 'クロチアゼパム', 'リーゼ'] },
    raas:   { label: '血圧の薬（ACE 阻害薬・ARB）',
              names: ['エナラプリル', 'レニベース', 'イミダプリル', 'タナトリル', 'ペリンドプリル', 'リシノプリル', 'カンデサルタン', 'ブロプレス', 'オルメサルタン', 'オルメテック', 'テルミサルタン', 'ミカルディス', 'バルサルタン', 'ディオバン', 'ロサルタン', 'ニューロタン', 'イルベサルタン', 'アバプロ', 'イルベタン', 'アジルサルタン', 'アジルバ',
                      /* 配合剤（品名に成分名が無い） */ 'エカード', 'コディオ', 'エックスフォージ', 'レザルタス', 'ユニシア', 'ミカムロ', 'ミコンビ', 'ミカトリオ', 'イルトラ', 'アテディオ', 'ザクラス', 'プレミネント', 'エンレスト'] },
    dpp4:   { label: '糖尿病の薬（DPP-4 阻害薬）',
              names: ['シタグリプチン', 'ジャヌビア', 'グラクティブ', 'ビルダグリプチン', 'エクア', 'アログリプチン', 'ネシーナ', 'リナグリプチン', 'トラゼンタ', 'テネリグリプチン', 'テネリア', 'アナグリプチン', 'スイニー', 'サキサグリプチン', 'オングリザ', 'トレラグリプチン', 'ザファテック', 'マリゼブ', 'オマリグリプチン',
                      /* 配合剤 */ 'エクメット', 'イニシンク', 'カナリア', 'スージャヌ', 'トラディアンス', 'メトアナ', 'リオベル'] },
    statin: { label: 'コレステロールの薬（スタチン）',
              names: ['アトルバスタチン', 'リピトール', 'ロスバスタチン', 'クレストール', 'プラバスタチン', 'メバロチン', 'ピタバスタチン', 'リバロ', 'シンバスタチン', 'リポバス', 'フルバスタチン', 'ローコール',
                      /* 配合剤 */ 'アトーゼット', 'ロスーゼット', 'リバゼブ', 'カデュエット'] },
    anticoag: { label: '血液をかたまりにくくする薬（抗凝固薬）',
              names: ['ワルファリン', 'ワーファリン', 'ダビガトラン', 'プラザキサ', 'リバーロキサバン', 'イグザレルト', 'アピキサバン', 'エリキュース', 'エドキサバン', 'リクシアナ'] },
    /* 飲み合わせ・腎機能の決まりで使う、1つの成分だけのまとまり */
    warf:   { label: 'ワルファリン', names: ['ワルファリン', 'ワーファリン'] },
    apap:   { label: 'アセトアミノフェン', names: ['アセトアミノフェン', 'カロナール'] },
    suvo:   { label: 'スボレキサント', names: ['スボレキサント', 'ベルソムラ'] },
    clari:  { label: 'クラリスロマイシン', names: ['クラリスロマイシン', 'クラリス', 'クラリシッド', 'ボノサップ', 'ラベキュア', 'ランサップ'] },
    rame:   { label: 'ラメルテオン', names: ['ラメルテオン', 'ロゼレム'] },
    fluvo:  { label: 'フルボキサミン', names: ['フルボキサミン', 'ルボックス', 'デプロメール'] },
    tiza:   { label: 'チザニジン', names: ['チザニジン', 'テルネリン'] },
    cipro:  { label: 'シプロフロキサシン', names: ['シプロフロキサシン', 'シプロキサン'] },
    spiro:  { label: 'スピロノラクトン', names: ['スピロノラクトン', 'アルダクトン'] },
    famo:   { label: 'ファモチジン', names: ['ファモチジン', 'ガスター'] },
    prega:  { label: 'プレガバリン', names: ['プレガバリン', 'リリカ'] },
    miro:   { label: 'ミロガバリン', names: ['ミロガバリン', 'タリージェ'] },
    dabi:   { label: 'ダビガトラン', names: ['ダビガトラン', 'プラザキサ'] },
    metf:   { label: 'メトホルミン', names: ['メトホルミン', 'メトグルコ', 'グリコラン'] },
    valacy: { label: 'バラシクロビル', names: ['バラシクロビル', 'バルトレックス'] },
    sita:   { label: 'シタグリプチン', names: ['シタグリプチン', 'ジャヌビア', 'グラクティブ'] }
  };

  /* 施設の表の元（同効の組）。成分の名前は、薬価基準収載品目リスト（令和8年11月1日適用・meds-yakka-yj.js）の品名と照らして確かめた */
  var FAC = { kind: 'facility', ref: '施設の表（同じ働きの薬の組・仮置き）。成分の名前は薬価基準収載品目リスト（令和8年11月1日適用）の品名で確かめた', checked: '2026-12-07' };

  /* 決まり。kind: dup（同じ働きの組に2つ以上）／ix（a と b を一緒に飲む）／renal（a が入る）。
     ★pmda の決まりは、添付文書（PMDA の公開の画面）を開いて欄を確かめたものだけを載せる。確かめられなかった決まりは載せない */
  var RULES = [
    { id: 'dup-acid',     kind: 'dup', a: 'acid',     text: '胃酸を抑える薬が2つ以上になります。', src: FAC },
    { id: 'dup-nsaid',    kind: 'dup', a: 'nsaid',    text: '痛み止め（NSAIDs）が2つ以上になります。', src: FAC },
    { id: 'dup-hypno',    kind: 'dup', a: 'hypno',    text: '睡眠薬・抗不安薬が2つ以上になります。ふらつき・転倒に気をつけてください。', src: FAC },
    { id: 'dup-raas',     kind: 'dup', a: 'raas',     text: 'ACE 阻害薬・ARB が2つ以上になります。', src: FAC },
    { id: 'dup-dpp4',     kind: 'dup', a: 'dpp4',     text: 'DPP-4 阻害薬が2つ以上になります。', src: FAC },
    { id: 'dup-statin',   kind: 'dup', a: 'statin',   text: 'スタチンが2つ以上になります。', src: FAC },
    { id: 'dup-anticoag', kind: 'dup', a: 'anticoag', text: '抗凝固薬が2つ以上になります。出血に気をつけてください。', src: FAC }
    /* ix・renal の決まりは PMDA で確かめた分だけを下の PMDA_RULES に置く */
  ];
  /* 2026-12-07 に PMDA の添付文書（PDF）を開き、欄の文を確かめた。（）内は確かめた版 */
  var PMDA_RULES = [
    { id: 'ix-warf-nsaid', kind: 'ix', a: 'warf', b: 'nsaid', text: 'ワルファリンの働きが強まることがあります（出血に気をつけてください）。',
      src: { kind: 'pmda', ref: 'ワーファリン錠 添付文書 10.2 併用注意（解熱鎮痛消炎剤）（2026年4月改訂 第4版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/300119_3332001D1023_2_01' } },
    { id: 'ix-warf-apap', kind: 'ix', a: 'warf', b: 'apap', text: 'ワルファリンの働きが強まることがあります（血液のかたまりやすさの変わり方に気をつけてください）。',
      src: { kind: 'pmda', ref: 'ワーファリン錠 添付文書 10.2 併用注意（解熱鎮痛消炎剤・アセトアミノフェン）（2026年4月改訂 第4版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/300119_3332001D1023_2_01' } },
    { id: 'ix-suvo-clari', kind: 'ix', a: 'suvo', b: 'clari', text: 'スボレキサントとクラリスロマイシンは一緒に飲まない決まり（併用禁忌）です。',
      src: { kind: 'pmda', ref: 'ベルソムラ錠 添付文書 10.1 併用禁忌（2026年8月改訂 第6版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/170050_1190023F1024_1_20' } },
    { id: 'ix-rame-fluvo', kind: 'ix', a: 'rame', b: 'fluvo', text: 'ラメルテオンとフルボキサミンは一緒に飲まない決まり（併用禁忌）です。',
      src: { kind: 'pmda', ref: 'ロゼレム錠 添付文書 2. 禁忌・10.1 併用禁忌（2026年9月改訂 第4版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/400256_1190016F1024_1_14' } },
    { id: 'ix-tiza-fluvo', kind: 'ix', a: 'tiza', b: 'fluvo', text: 'チザニジンとフルボキサミンは一緒に飲まない決まり（併用禁忌）です。',
      src: { kind: 'pmda', ref: 'テルネリン錠 添付文書 2. 禁忌・10.1 併用禁忌（2024年7月改訂 第2版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/480866_1249010D1025_3_07' } },
    { id: 'ix-tiza-cipro', kind: 'ix', a: 'tiza', b: 'cipro', text: 'チザニジンとシプロフロキサシンは一緒に飲まない決まり（併用禁忌）です。',
      src: { kind: 'pmda', ref: 'テルネリン錠 添付文書 2. 禁忌・10.1 併用禁忌（2024年7月改訂 第2版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/480866_1249010D1025_3_07' } },
    { id: 'ix-spiro-raas', kind: 'ix', a: 'spiro', b: 'raas', text: 'カリウムが高くなることがあります（高カリウム血症）。',
      src: { kind: 'pmda', ref: 'アルダクトンA 添付文書 10.2 併用注意（ACE 阻害剤・アンジオテンシンⅡ受容体拮抗剤）（2025年3月改訂 第4版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/672212_2133001C1097_3_05' } },
    { id: 'renal-famo', kind: 'renal', a: 'famo', text: '腎機能が落ちている方では、量を減らすか間隔をあける薬です。',
      src: { kind: 'pmda', ref: 'ガスター錠 添付文書 7. 用法及び用量に関連する注意・9.2 腎機能障害患者（2026年9月改訂 第3版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/171911_2325003F1024_2_05' } },
    { id: 'renal-prega', kind: 'renal', a: 'prega', text: '腎機能（クレアチニンクリアランス）で量を決める薬です。',
      src: { kind: 'pmda', ref: 'リリカ 添付文書 7. 用法及び用量に関連する注意・9.2 腎機能障害患者（2026年10月改訂 第9版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/671450_1190017F1029_3_08' } },
    { id: 'renal-miro', kind: 'renal', a: 'miro', text: '腎機能（クレアチニンクリアランス）で量を決める薬です。',
      src: { kind: 'pmda', ref: 'タリージェ錠 添付文書 7. 用法及び用量に関連する注意・9.2 腎機能障害患者（2026年10月改訂 第10版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/430574_1190026F1028_1_14' } },
    { id: 'renal-dabi', kind: 'renal', a: 'dabi', text: '高度の腎障害（クレアチニンクリアランス 30mL/min 未満）の方には使わない決まり（禁忌）の薬です。',
      src: { kind: 'pmda', ref: 'プラザキサカプセル 添付文書 2. 禁忌（2025年11月改訂 第5版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/650168_3339001M1024_1_19' } },
    { id: 'renal-metf', kind: 'renal', a: 'metf', text: '重い腎機能障害（eGFR 30 未満）・透析の方には使わない決まり（禁忌）の薬です。',
      src: { kind: 'pmda', ref: 'メトグルコ錠 添付文書 2. 禁忌・9.2 腎機能障害患者（2023年11月改訂 第5版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/400093_3962002F2027_1_22' } },
    { id: 'renal-valacy', kind: 'renal', a: 'valacy', text: '腎障害のある方では、クレアチニンクリアランスで量と間隔を決める薬です。',
      src: { kind: 'pmda', ref: 'バルトレックス錠 添付文書 7. 用法及び用量に関連する注意・9.2 腎機能障害患者（2026年2月改訂 第3版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/340278_6250019F1020_1_22' } },
    { id: 'renal-sita', kind: 'renal', a: 'sita', text: '腎機能で量を減らす薬です。',
      src: { kind: 'pmda', ref: 'ジャヌビア錠 添付文書 7. 用法及び用量に関連する注意・9.2 腎機能障害患者（2026年6月改訂 第5版）', checked: '2026-12-07', url: 'https://www.pmda.go.jp/PmdaSearch/iyakuDetail/ResultDataSetPDF/170050_3969010F1034_2_36' } }
  ];
  RULES = RULES.concat(PMDA_RULES);

  function str(v) { return v == null ? '' : String(v); }
  function nfkc(s) { var t = str(s); try { return t.normalize('NFKC'); } catch (e) { return t; } }
  function cmp(s) { return nfkc(s).replace(/\s+/g, ' ').trim(); }
  function lines(text) {
    return str(text).replace(/\r\n?/g, '\n').split('\n').map(function (l) { return l.replace(/^[\s　]+|[\s　]+$/g, ''); })
      .filter(function (l) { return l !== ''; });
  }
  /* 行の名前の所。頭の【…】・番号（「2.」「1)」）・点（・）を外し、最初の空白・：・括弧・※・「 より後を外す。
     成分名・商品名を探すのはここだけ（用法の文・括弧書きの注記の語に当てない）。※ で始まる行は注記なので名前なし */
  function nameOf(l) {
    var t = nfkc(l).trim();
    if (/^[※*＊]/.test(t)) return '';
    t = t.replace(/^【[^】]*】/, '').trim().replace(/^(?:[0-9]{1,2}[.)．）]|[・･●○◆-])\s*/, '');
    return t.split(/[\s：:（(「※]/)[0] || '';
  }
  /* 規格の前まで（「ワーファリン錠1mg」と「ワーファリン錠0.5mg」は同じ薬の量の違い） */
  function baseOf(nm) { var b = str(nm).replace(/[0-9.].*$/, ''); return b.length >= 2 ? b : str(nm); }
  /* 「（定期薬の記載なし）」など、薬でない行 */
  function isMed(l) { return !/^[（(]?定期薬の記載なし[）)]?$/.test(cmp(l)) && nameOf(l) !== ''; }

  /* 薬価基準の一覧（MedsYakkaYJ.text）から、まとまりごとの成分コード（先頭7桁）を作る */
  function groupCodes(yjText) {
    if (typeof yjText !== 'string' || !yjText) return null;
    if (groupCodes.memo && groupCodes.memo.text === yjText) return groupCodes.memo.codes;
    var codes = {}, ids = Object.keys(GROUPS);
    ids.forEach(function (g) { codes[g] = {}; });
    yjText.split('\n').forEach(function (row) {
      var t = row.split('\t'); if (t.length !== 2 || !/^[0-9A-Z]{9}$/.test(t[0])) return;
      var nm = nfkc(t[1]);
      ids.forEach(function (g) { if (GROUPS[g].names.some(function (n) { return nm.indexOf(n) >= 0; })) codes[g][t[0].slice(0, 7)] = 1; });
    });
    groupCodes.memo = { text: yjText, codes: codes };
    return codes;
  }

  /* 1行を見分ける: {line, ing（成分コード7桁か ''）, groups:{id:1}} */
  function tag(line, ctx) {
    var nm = nameOf(line), ing = '', g = {};
    if (ctx.yjOf) { try { var y = str(ctx.yjOf(nm)); if (/^[0-9A-Z]{9}$/.test(y)) ing = y.slice(0, 7); } catch (e) { /* 引けない時は名前だけ */ } }
    Object.keys(GROUPS).forEach(function (id) {
      if (ing && ctx.codes && ctx.codes[id] && ctx.codes[id][ing]) { g[id] = 1; return; }
      if (GROUPS[id].names.some(function (n) { return nm.indexOf(n) >= 0; })) g[id] = 1;
    });
    return { line: line, ing: ing, groups: g };
  }
  /* 同じ薬か（成分コードが同じ、または規格の前までの名前が同じ＝量の違いだけ） */
  function sameDrug(a, b) {
    if (a.ing && b.ing && a.ing === b.ing) return true;
    return baseOf(cmp(nameOf(a.line))) === baseOf(cmp(nameOf(b.line)));
  }

  /* 印を作る。
     current: 今の定期薬（文）／after: 直し案（文・人が直した後でもよい）／incoming: 直し案に入らなかった受診の結果の行（配列・plan の state が missing の行の to）
     opts.yjOf: 品名→コード9桁（YakujoCalc.yjLookup の返す関数）／opts.yjText: MedsYakkaYJ.text
     返す形 { marks:[{id, kind, line, other, text, src}], newLines:[文], byCode:真偽 }
     ★新しく入る行（直し案にあって今の定期薬に無い行と、受診の結果で入る行）だけに印を付け、相手は直し案の行と新しく入る行から探す */
  function alerts(current, after, incoming, opts) {
    opts = opts || {};
    var codes = groupCodes(opts.yjText), ctx = { yjOf: typeof opts.yjOf === 'function' ? opts.yjOf : null, codes: codes };
    var curSet = {}; lines(current).forEach(function (l) { curSet[cmp(l)] = 1; });
    var al = lines(after).filter(isMed), seen = {}, fresh = [], pool = [];
    al.forEach(function (l) { var k = cmp(l); if (seen[k]) return; seen[k] = 1; pool.push(l); if (!curSet[k]) fresh.push(l); });
    (Array.isArray(incoming) ? incoming : []).forEach(function (l) {
      l = str(l).trim(); if (!l || !isMed(l)) return; var k = cmp(l);
      if (curSet[k]) return;
      if (fresh.map(cmp).indexOf(k) < 0) fresh.push(l);
      if (!seen[k]) { seen[k] = 1; pool.push(l); }
    });
    var T = {}; pool.forEach(function (l) { T[cmp(l)] = tag(l, ctx); });
    var curT = lines(current).filter(isMed).map(function (l) { return tag(l, ctx); });
    function onCur(t) { return curT.some(function (c) { return sameDrug(t, c); }); }
    var marks = [], got = {};
    function add(rule, line, other, text) {
      var key = rule.id + '\n' + cmp(line) + '\n' + cmp(other);
      var rev = rule.id + '\n' + cmp(other) + '\n' + cmp(line);
      if (got[key] || (other && got[rev])) return; got[key] = 1;
      marks.push({ id: rule.id, kind: rule.kind, line: line, other: other || '', text: text || rule.text, src: rule.src });
    }
    fresh.forEach(function (l) {
      var me = T[cmp(l)], cont = onCur(me);   /* cont: 今の定期薬にある薬の量・時点の変更 */
      /* 同じ成分（名前が違っても・成分コードで見る）。同じ名前の2行は直し案の ⚠ が既に知らせる */
      pool.forEach(function (o) {
        if (o === l) return; var ot = T[cmp(o)];
        if (me.ing && ot.ing === me.ing && baseOf(cmp(nameOf(o))) !== baseOf(cmp(nameOf(l))))
          add(SAME, l, o);
      });
      RULES.forEach(function (r) {
        if (r.kind === 'renal') { if (me.groups[r.a]) add(r, l, ''); return; }
        pool.forEach(function (o) {
          if (o === l) return; var ot = T[cmp(o)];
          if (sameDrug(me, ot)) return;
          if (cont && onCur(ot)) return;   /* 前から一緒に飲んでいる組の量だけの変更には付けない */
          if (r.kind === 'dup' && me.groups[r.a] && ot.groups[r.a]) add(r, l, o);
          if (r.kind === 'ix' && ((me.groups[r.a] && ot.groups[r.b]) || (me.groups[r.b] && ot.groups[r.a]))) add(r, l, o);
        });
      });
    });
    return { marks: marks, newLines: fresh, byCode: !!(codes && ctx.yjOf) };
  }
  var SAME = { id: 'dup-same', kind: 'dup', text: '同じ成分の薬が2行になります（名前が違っても同じ成分です）。量・時点が重ならないか確かめてください。',
               src: { kind: 'facility', ref: '薬価基準収載医薬品コードの先頭7桁（成分）が同じ。薬価基準収載品目リスト（令和8年11月1日適用）', checked: '2026-12-07' } };

  /* 元の1行（画面に出す文）。日付が無い元は出さない（試験で止める） */
  function srcLine(src) {
    if (!src) return '';
    var k = src.kind === 'pmda' ? '添付文書（PMDA）' : '施設の表';
    return '元：' + k + '・' + str(src.ref) + '・確かめた日 ' + str(src.checked);
  }
  var KIND = { dup: '重なり', ix: '飲み合わせ', renal: '腎機能' };

  function isYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(str(s)); }
  /* 今効いている確かめ（2026-12-12 本人指示「確かめたボタンも作る」）。
     rec は共通 DB（統合 0194 の hv_alert_review_get の latest）の {version, checked, by}。今の表の版と同じ版・日付の形・役割が
     薬剤師か管理薬剤師の時だけ使う（from:'db'）。そうでなければコードに書いた REVIEW（checked と by がある時・from:'code'）。どちらも無ければ null。
     db の記録が別の版（表を直した後）の時は stale に true を返す（窓で「もう一度確かめてください」と出す） */
  var BY_OK = { '薬剤師': 1, '管理薬剤師': 1 };
  function dbRec(rec) {
    return !!(rec && typeof rec === 'object' && isYmd(rec.checked) && typeof rec.by === 'string' && BY_OK[rec.by] === 1 && typeof rec.version === 'string');
  }
  function reviewOf(rec) {
    if (dbRec(rec) && rec.version === VERSION) return { checked: rec.checked, by: rec.by, from: 'db' };
    if (isYmd(REVIEW.checked) && str(REVIEW.by).trim()) return { checked: REVIEW.checked, by: str(REVIEW.by), from: 'code', stale: dbRec(rec) };
    return dbRec(rec) ? { stale: true } : null;
  }
  /* 見直しの日数を数える元の日。
     画面で確かめた記録（db）は表の全部を確かめた日をそのまま使う。コードに書いた確かめは、各決まりの確かめた日のいちばん古い日と比べる。
     確かめがまだ（どちらも無い・前の版の記録だけ）の時は ''（＝確かめがまだ・メニューの札が出る）。rec を渡さない時は今までどおり */
  function reviewBase(rec) {
    var v = reviewOf(rec);
    if (!v || !v.checked) return '';
    if (v.from === 'db') return v.checked;
    var d = v.checked, all = RULES.concat([SAME]);
    for (var i = 0; i < all.length; i++) {
      var c = all[i].src && all[i].src.checked;
      if (!isYmd(c)) return '';
      if (c < d) d = c;
    }
    return d;
  }
  /* 窓に出す表の1行（srcLine とは別の行） */
  function reviewLine(rec) {
    var v = reviewOf(rec), base = reviewBase(rec);
    var head = '注意の表：版 ' + str(VERSION) + '・';
    if (!base) return head + (v && v.stale ? '表が新しくなりました。薬剤師の確かめはまだです' : '薬剤師の確かめはまだです');
    return head + '確かめた日 ' + v.checked + '・確かめた人 ' + v.by +
      (base !== v.checked ? '（見直しは決まりの古い確かめた日 ' + base + ' から数えます）' : '');
  }

  /* 表の全体を1行ずつの文にする（窓の「注意の表を全部見る」・2026-12-09 本人「推奨で進めて」）。
     返す形 [{kind:'重なり'|'飲み合わせ'|'腎機能', what:文, text:決まりの文, src:元の1行}]。決まりの並びのまま */
  function tableRows() {
    var out = [];
    RULES.concat([SAME]).forEach(function (r) {
      var what;
      if (r === SAME) what = '同じ成分（薬価基準コードの先頭7桁が同じ）';
      else if (r.kind === 'dup') what = GROUPS[r.a].label + '：' + GROUPS[r.a].names.join('、');
      else if (r.kind === 'ix') what = GROUPS[r.a].label + ' ＋ ' + GROUPS[r.b].label;
      else what = GROUPS[r.a].label;
      out.push({ kind: KIND[r.kind] || '', what: what, text: r.text, src: srcLine(r.src) });
    });
    return out;
  }

  var api = { VERSION: VERSION, REVIEW: REVIEW, tableRows: tableRows, REVIEW_DAYS: REVIEW_DAYS, reviewBase: reviewBase, reviewLine: reviewLine, reviewOf: reviewOf, GROUPS: GROUPS, RULES: RULES, SAME: SAME, KIND: KIND, alerts: alerts, groupCodes: groupCodes, nameOf: nameOf, baseOf: baseOf, srcLine: srcLine };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.HvMedAlert = api;
})(typeof window !== 'undefined' ? window : this);
