/* med-watch-calc.js — 薬の見守り（2026-12-15 本人指示）の「見る点の表」と純関数
 *
 * 定期薬の変更（追加・中止・量の変更）を確定した日から3日目と7日目に、現場の端末の帯へ「見守り」の札を出し、
 * 現場が「変わりなし／気になる」を1押しで残す。見守りの行は共通 DB（統合 0222）が入居者マスタの変更履歴から作り、
 * 薬の種類から見る点を決めるのはこの表（事務所の画面＝入居者マスタ・受診連絡が開いた時に付ける）。
 *
 * 表の約束（試験 check/unit/med_watch_calc_test.js が確かめる）:
 *   - 見る点は決まった6語（POINTS）だけ。並びもこの順（共通 DB の med_watch_classify も同じ6語・同じ順）
 *   - どのまとまりにも元（src）を書く: 今は施設の表（kind 'facility'）だけ。ref に元の名前、checked に作った日
 *   - 載せるのは一般の薬理の知識だけ。入居者の処方は1文字も写さない（公開リポジトリ）
 *   - 表（GROUPS・ALL_WHEN_UNKNOWN）を変えたら VERSION を上げる（試験の「表の中身と版の組」が赤くなって知らせる）。
 *     版が変わると前の版の確かめは効かず、見る点は事務所の画面が開いた時に新しい版で付け直す
 *   - 表全体を薬剤師が確かめた記録の正本は共通 DB（統合 0222 の med_watch_reviews）。下の REVIEW は空のまま置き、DB が使えない時の古い道としてだけ読む
 *   - 薬の名前の見分けは名前だけ（行の頭の名前の所に、まとまりの名前のどれかを含むか）。注意の表（hv-med-alert.js）の nameOf と同じ切り出し方
 * 見る点は知らせの目安。見る点に無い変化も、気づいたら「気になる」を押してよい（帯の文に書く）。
 * 通信・端末への保存・画面の部品には触らない。氏名は引数で受け取って文に入れるだけ（どこにも残さない）。
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-15';
  var REVIEW = { version: VERSION, checked: '', by: '' };
  var REVIEW_DAYS = 180;

  /* 見る点（決まった語・この順）。共通 DB の med_watches.points の check と同じ */
  var POINTS = ['ふらつき', '眠気', '食欲', '便通', '血圧', '転倒'];

  var FAC = { kind: 'facility', ref: '施設の表（薬の種類ごとに見守る点・仮置き）。一般の薬理の知識（添付文書の副作用・注意の主なもの）から決めた', checked: '2026-12-15' };

  /* 薬のまとまりと見る点。names は成分名と、成分名を品名に含まない商品名（行の名前の所にどれかを含めば当たる） */
  var GROUPS = {
    hypno:   { label: '睡眠薬・抗不安薬（ベンゾジアゼピン系とその仲間）', points: ['ふらつき', '眠気', '転倒'],
               names: ['ゾルピデム', 'マイスリー', 'ゾピクロン', 'アモバン', 'エスゾピクロン', 'ルネスタ', 'ブロチゾラム', 'レンドルミン', 'トリアゾラム', 'ハルシオン', 'フルニトラゼパム', 'サイレース', 'エチゾラム', 'デパス', 'アルプラゾラム', 'ソラナックス', 'コンスタン', 'ロラゼパム', 'ワイパックス', 'ジアゼパム', 'セルシン', 'クロチアゼパム', 'リーゼ', 'ロルメタゼパム', 'エバミール', 'ロラメット', 'クアゼパム', 'ドラール'], src: FAC },
    sleep2:  { label: '睡眠薬（オレキシン・メラトニンに働く薬）', points: ['ふらつき', '眠気', '転倒'],
               names: ['スボレキサント', 'ベルソムラ', 'レンボレキサント', 'デエビゴ', 'ダリドレキサント', 'クービビック', 'ラメルテオン', 'ロゼレム'], src: FAC },
    antipsy: { label: '抗精神病薬', points: ['ふらつき', '眠気', '便通', '転倒'],
               names: ['リスペリドン', 'リスパダール', 'クエチアピン', 'セロクエル', 'オランザピン', 'ジプレキサ', 'アリピプラゾール', 'エビリファイ', 'ブロナンセリン', 'ロナセン', 'ペロスピロン', 'ルーラン', 'ハロペリドール', 'セレネース', 'チアプリド', 'グラマリール', 'スルピリド', 'ドグマチール', 'ブレクスピプラゾール', 'レキサルティ', 'クロルプロマジン', 'コントミン', 'レボメプロマジン', 'ヒルナミン', 'レボトミン'], src: FAC },
    antidep: { label: '抗うつ薬', points: ['ふらつき', '眠気', '食欲', '転倒'],
               names: ['セルトラリン', 'ジェイゾロフト', 'エスシタロプラム', 'レクサプロ', 'パロキセチン', 'パキシル', 'フルボキサミン', 'ルボックス', 'デプロメール', 'デュロキセチン', 'サインバルタ', 'ミルタザピン', 'リフレックス', 'レメロン', 'トラゾドン', 'デジレル', 'レスリン', 'ミルナシプラン', 'トレドミン', 'ボルチオキセチン', 'トリンテリックス', 'アミトリプチリン', 'トリプタノール', 'ミアンセリン', 'テトラミド'], src: FAC },
    antiepi: { label: '神経の痛み・けいれんの薬', points: ['ふらつき', '眠気', '転倒'],
               names: ['プレガバリン', 'リリカ', 'ミロガバリン', 'タリージェ', 'ガバペンチン', 'ガバペン', 'レベチラセタム', 'イーケプラ', 'バルプロ酸', 'デパケン', 'セレニカ', 'カルバマゼピン', 'テグレトール', 'ラモトリギン', 'ラミクタール', 'ラコサミド', 'ビムパット', 'クロナゼパム', 'リボトリール', 'ランドセン', 'フェノバルビタール', 'フェノバール'], src: FAC },
    relax:   { label: '筋肉の緊張をゆるめる薬', points: ['ふらつき', '眠気', '転倒'],
               names: ['チザニジン', 'テルネリン', 'エペリゾン', 'ミオナール', 'バクロフェン', 'リオレサール', 'ギャバロン'], src: FAC },
    opioid:  { label: '強い痛み止め（オピオイド）', points: ['ふらつき', '眠気', '便通', '転倒'],
               names: ['トラマドール', 'トラマール', 'ツートラム', 'トラムセット', 'オキシコドン', 'オキシコンチン', 'オキノーム', 'モルヒネ', 'タペンタドール', 'タペンタ', 'フェンタニル', 'デュロテップ', 'フェントス', 'ブプレノルフィン', 'ノルスパン', 'ヒドロモルフォン', 'ナルサス', 'ナルラピド'], src: FAC },
    bp:      { label: '血圧の薬', points: ['ふらつき', '血圧', '転倒'],
               names: ['アムロジピン', 'ノルバスク', 'アムロジン', 'ニフェジピン', 'アダラート', 'シルニジピン', 'アテレック', 'アゼルニジピン', 'カルブロック', 'ベニジピン', 'コニール', 'エホニジピン', 'ランデル',
                       'ビソプロロール', 'メインテート', 'カルベジロール', 'アーチスト', 'アテノロール', 'テノーミン', 'ドキサゾシン', 'カルデナリン',
                       'エナラプリル', 'レニベース', 'イミダプリル', 'タナトリル', 'ペリンドプリル', 'リシノプリル', 'カンデサルタン', 'ブロプレス', 'オルメサルタン', 'オルメテック', 'テルミサルタン', 'ミカルディス', 'バルサルタン', 'ディオバン', 'ロサルタン', 'ニューロタン', 'イルベサルタン', 'アバプロ', 'イルベタン', 'アジルサルタン', 'アジルバ',
                       /* 配合剤（品名に成分名が無い） */ 'エカード', 'コディオ', 'エックスフォージ', 'レザルタス', 'ユニシア', 'ミカムロ', 'ミコンビ', 'ミカトリオ', 'イルトラ', 'アテディオ', 'ザクラス', 'プレミネント', 'エンレスト', 'サクビトリル'], src: FAC },
    diur:    { label: '利尿薬', points: ['ふらつき', '食欲', '血圧', '転倒'],
               names: ['フロセミド', 'ラシックス', 'アゾセミド', 'ダイアート', 'トラセミド', 'ルプラック', 'スピロノラクトン', 'アルダクトン', 'エプレレノン', 'セララ', 'トリクロルメチアジド', 'フルイトラン', 'ヒドロクロロチアジド', 'インダパミド', 'ナトリックス', 'トルバプタン', 'サムスカ'], src: FAC },
    alpha:   { label: '排尿の薬（前立腺・α遮断薬）', points: ['ふらつき', '血圧', '転倒'],
               names: ['タムスロシン', 'ハルナール', 'シロドシン', 'ユリーフ', 'ナフトピジル', 'フリバス'], src: FAC },
    bladder: { label: '頻尿の薬', points: ['眠気', '便通'],
               names: ['ソリフェナシン', 'ベシケア', 'イミダフェナシン', 'ウリトス', 'ステーブラ', 'フェソテロジン', 'トビエース', 'プロピベリン', 'バップフォー', 'オキシブチニン', 'ネオキシ', 'トルテロジン', 'デトルシトール'], src: FAC },
    parkin:  { label: 'パーキンソン病の薬', points: ['ふらつき', '眠気', '血圧', '転倒'],
               names: ['レボドパ', 'メネシット', 'ネオドパストン', 'マドパー', 'イーシー・ドパール', 'スタレボ', 'プラミペキソール', 'ビ・シフロール', 'ミラペックス', 'ロピニロール', 'レキップ', 'ハルロピ', 'ロチゴチン', 'ニュープロ', 'アマンタジン', 'シンメトレル', 'セレギリン', 'エフピー', 'ラサギリン', 'アジレクト', 'サフィナミド', 'エクフィナ', 'イストラデフィリン', 'ノウリアスト', 'ゾニサミド', 'トレリーフ', 'エンタカポン', 'コムタン', 'オピカポン', 'オンジェンティス'], src: FAC },
    chei:    { label: '認知症の薬（コリンエステラーゼ阻害薬）', points: ['食欲', '便通'],
               names: ['ドネペジル', 'アリセプト', 'ガランタミン', 'レミニール', 'リバスチグミン', 'イクセロン', 'リバスタッチ'], src: FAC },
    mema:    { label: '認知症の薬（メマンチン）', points: ['ふらつき', '眠気', '便通', '転倒'],
               names: ['メマンチン', 'メマリー'], src: FAC },
    dmlow:   { label: '糖尿病の薬（低血糖に気をつける薬・インスリン）', points: ['ふらつき', '食欲', '転倒'],
               names: ['グリメピリド', 'アマリール', 'グリクラジド', 'グリミクロン', 'グリベンクラミド', 'オイグルコン', 'ダオニール', 'ミチグリニド', 'グルファスト', 'レパグリニド', 'シュアポスト', 'ナテグリニド', 'スターシス', 'ファスティック', 'インスリン', 'ヒューマログ', 'ノボラピッド', 'アピドラ', 'ヒューマリン', 'ノボリン', 'トレシーバ', 'ランタス', 'レベミル', 'ライゾデグ', 'グラルギン', 'デグルデク', 'ゾルトファイ', 'ソリクア'], src: FAC },
    dmgi:    { label: '糖尿病の薬（おなかに出やすい薬）', points: ['食欲', '便通'],
               names: ['メトホルミン', 'メトグルコ', 'グリコラン', 'ボグリボース', 'ベイスン', 'ミグリトール', 'セイブル', 'アカルボース', 'イメグリミン', 'ツイミーグ', 'セマグルチド', 'リベルサス', 'オゼンピック', 'デュラグルチド', 'トルリシティ', 'リラグルチド', 'ビクトーザ', 'チルゼパチド', 'マンジャロ',
                       'シタグリプチン', 'ジャヌビア', 'グラクティブ', 'ビルダグリプチン', 'エクア', 'アログリプチン', 'ネシーナ', 'リナグリプチン', 'トラゼンタ', 'テネリグリプチン', 'テネリア', 'アナグリプチン', 'スイニー', 'サキサグリプチン', 'オングリザ', 'トレラグリプチン', 'ザファテック', 'オマリグリプチン', 'マリゼブ',
                       /* 配合剤 */ 'エクメット', 'イニシンク', 'メトアナ'], src: FAC },
    sglt2:   { label: '糖尿病・心臓・腎臓の薬（SGLT2 阻害薬）', points: ['ふらつき', '食欲', '血圧'],
               names: ['エンパグリフロジン', 'ジャディアンス', 'ダパグリフロジン', 'フォシーガ', 'カナグリフロジン', 'カナグル', 'トホグリフロジン', 'デベルザ', 'アプルウェイ', 'ルセオグリフロジン', 'ルセフィ', 'イプラグリフロジン', 'スーグラ',
                       /* 配合剤 */ 'カナリア', 'スージャヌ', 'トラディアンス'], src: FAC },
    nsaid:   { label: '痛み止め（NSAIDs）', points: ['食欲', '便通'],
               names: ['ロキソプロフェン', 'ロキソニン', 'セレコキシブ', 'セレコックス', 'ジクロフェナク', 'ボルタレン', 'イブプロフェン', 'ブルフェン', 'メロキシカム', 'モービック', 'エトドラク', 'ハイペン', 'ナプロキセン', 'ナイキサン', 'ザルトプロフェン', 'ソレトン', 'ペオン'], src: FAC },
    blood:   { label: '血液をかたまりにくくする薬', points: ['便通', '転倒'],
               names: ['ワルファリン', 'ワーファリン', 'ダビガトラン', 'プラザキサ', 'リバーロキサバン', 'イグザレルト', 'アピキサバン', 'エリキュース', 'エドキサバン', 'リクシアナ', 'アスピリン', 'バイアスピリン', 'タケルダ', 'クロピドグレル', 'プラビックス', 'コンプラビン', 'シロスタゾール', 'プレタール', 'プラスグレル', 'エフィエント'], src: FAC },
    laxa:    { label: '便の薬', points: ['食欲', '便通'],
               names: ['酸化マグネシウム', 'マグミット', 'センノシド', 'プルゼニド', 'センナ', 'アローゼン', 'ピコスルファート', 'ラキソベロン', 'ルビプロストン', 'アミティーザ', 'リナクロチド', 'リンゼス', 'エロビキシバット', 'グーフィス', 'ラクツロース', 'モビコール', 'ナルデメジン', 'スインプロイク', 'ロペラミド', 'ロペミン'], src: FAC },
    sedah:   { label: '眠くなりやすい抗アレルギー薬・かゆみ止め', points: ['ふらつき', '眠気', '転倒'],
               names: ['クロルフェニラミン', 'ポララミン', 'ヒドロキシジン', 'アタラックス', 'ジフェンヒドラミン', 'レスタミン', 'シプロヘプタジン', 'ペリアクチン', 'ケトチフェン', 'ザジテン', 'オロパタジン', 'アレロック'], src: FAC },
    heart:   { label: '心臓の薬（ジゴキシン）', points: ['ふらつき', '食欲'],
               names: ['ジゴキシン', 'ジゴシン', 'メチルジゴキシン', 'ラニラピッド'], src: FAC },
    iron:    { label: '鉄の薬', points: ['食欲', '便通'],
               names: ['クエン酸第一鉄', 'フェロミア', 'フェロ・グラデュメット', '硫酸鉄', 'フマル酸第一鉄', 'フェルム', 'クエン酸第二鉄', 'リオナ'], src: FAC }
  };
  /* 変わった行に、表のどのまとまりにも当たらない行が1つでもあれば6つ全部を見る（表から決められない薬があれば入居者の安全を先にする・
     2026-12-15 の審査で「どれも当たらない時だけ」から広げた・表の中身は変えていない・仮置き） */
  var ALL_WHEN_UNKNOWN = true;

  function str(v) { return v == null ? '' : String(v); }
  function nfkc(s) { var t = str(s); try { return t.normalize('NFKC'); } catch (e) { return t; } }
  function isYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(str(s)); }
  /* 行の名前の所（注意の表 hv-med-alert.js の nameOf と同じ切り出し方。試験で同じ答えになることを確かめる） */
  function nameOf(l) {
    var t = nfkc(l).trim();
    if (/^[※*＊]/.test(t)) return '';
    t = t.replace(/^【[^】]*】/, '').trim().replace(/^(?:[0-9]{1,2}[.)．）]|[・･●○◆-])\s*/, '');
    return t.split(/[\s：:（(「※]/)[0] || '';
  }
  function order(list) {
    var on = {};
    (list || []).forEach(function (p) { on[p] = 1; });
    return POINTS.filter(function (p) { return on[p] === 1; });
  }
  /* 1行の当たるまとまり（id の並び・表の並びのまま） */
  function groupsOf(line) {
    var nm = nfkc(nameOf(line));
    if (!nm) return [];
    return Object.keys(GROUPS).filter(function (id) {
      return GROUPS[id].names.some(function (n) { return nm.indexOf(nfkc(n)) >= 0; });
    });
  }
  /* 変わった行（追加・中止・量の変更の先と元）から見る点を決める。
     changes は {add:[行], del:[行], chg:[{from,to}]}（共通 DB の med_watches.changes と同じ形）。
     返す形 { points:[見る点（決まった順）], groups:[まとまりの id], unknown:[当たらなかった行], all: 6つ全部にしたか } */
  function classify(changes) {
    var c = changes && typeof changes === 'object' ? changes : {};
    var lines = [];
    function strs(a) { return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string' && x.trim() !== ''; }) : []; }
    strs(c.add).forEach(function (l) { lines.push(l); });
    strs(c.del).forEach(function (l) { lines.push(l); });
    (Array.isArray(c.chg) ? c.chg : []).forEach(function (x) {
      if (x && typeof x.to === 'string' && x.to.trim()) lines.push(x.to);
      if (x && typeof x.from === 'string' && x.from.trim()) lines.push(x.from);
    });
    var g = {}, pts = {}, unknown = [];
    lines.forEach(function (l) {
      var ids = groupsOf(l);
      if (!ids.length) { if (nameOf(l)) unknown.push(l); return; }
      ids.forEach(function (id) { g[id] = 1; GROUPS[id].points.forEach(function (p) { pts[p] = 1; }); });
    });
    var points = order(Object.keys(pts)), all = false;
    if (ALL_WHEN_UNKNOWN && (!points.length || unknown.length)) { points = POINTS.slice(); all = true; }
    return { points: points, groups: Object.keys(GROUPS).filter(function (id) { return g[id] === 1; }), unknown: unknown, all: all };
  }
  /* 事務所の一覧（med_watch_list の rows）から、見る点を付ける（付け直す）べき行を選ぶ。
     見る点がまだ・前の版で付けた・今の表で決めた点と違う行だけ。返す形 [{ id, points, version }]
     today（YYYY-MM-DD・一覧の答えの today）を渡すと、確定した日が今日−9日以降の行だけ（帯に出るのは7日目の窓の＋9日まで。
     確かめていない「気になる」の古い行は一覧に残るが、付け直しても帯には出ないので選ばない）。today が無い・崩れている時は日で切らない */
  function addDays(ymd, n) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(ymd)); if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n));
    return d.toISOString().slice(0, 10);
  }
  function needClassify(rows, today) {
    var out = [], from = isYmd(today) ? addDays(today, -9) : '';
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || typeof r.id !== 'number' || !r.changes || typeof r.changes !== 'object') return;
      if (from && !(isYmd(r.on) && r.on >= from)) return;
      var want = classify(r.changes).points;
      var have = Array.isArray(r.points) ? r.points : null;
      if (have && r.version === VERSION && have.join('・') === want.join('・')) return;
      out.push({ id: r.id, points: want, version: VERSION });
    });
    return out;
  }

  /* ── 帯（現場の端末）──
     ans は共通 DB の med_watch_due の答え {ok, ver:1, today, rows:[{id, rid, name, room, day, on, kinds, points, result}]}。
     形が1つでも違えば null（帯を出さない）。points が null の行は6つ全部（all:true） */
  var KIND_JA = { add: '追加', del: '中止', chg: '量・飲み方の変更' };
  function dueRows(ans) {
    if (!ans || typeof ans !== 'object' || ans.ok !== true || ans.ver !== 1 || !isYmd(ans.today) || !Array.isArray(ans.rows)) return null;
    if (ans.rows.length > 500) return null;
    var out = [];
    for (var i = 0; i < ans.rows.length; i++) {
      var r = ans.rows[i];
      if (!r || typeof r !== 'object' || typeof r.id !== 'number' || !isFinite(r.id) || (r.day !== 3 && r.day !== 7) || !isYmd(r.on)) return null;
      if (typeof r.rid !== 'string' || typeof r.name !== 'string' || typeof r.room !== 'string') return null;
      if (r.result != null && r.result !== 'ok' && r.result !== 'concern') return null;
      var kinds = Array.isArray(r.kinds) ? r.kinds.filter(function (k) { return KIND_JA[k]; }) : [];
      var pts = Array.isArray(r.points) ? order(r.points.filter(function (p) { return POINTS.indexOf(p) >= 0; })) : null;
      out.push({ id: r.id, rid: r.rid, name: r.name, room: r.room, day: r.day, on: r.on, kinds: kinds,
                 points: pts && pts.length ? pts : POINTS.slice(), all: !(pts && pts.length), result: r.result || null });
    }
    return { today: ans.today, rows: out };
  }
  function md(ymd) { var m = /^\d{4}-(\d{2})-(\d{2})$/.exec(str(ymd)); return m ? (+m[1]) + '/' + (+m[2]) : ''; }
  function kindText(kinds) { return (kinds || []).map(function (k) { return KIND_JA[k]; }).filter(Boolean).join('・') || '変更'; }
  /* 帯の1行の見出し（氏名は label で受ける・現場は姓だけ） */
  function headText(label, row) {
    return str(label) + '　薬の' + kindText(row.kinds) + '（' + md(row.on) + '）から' + row.day + '日目';
  }
  /* 見る点の文（結果だけを言う・6つ全部の時は後ろに「（6つ全部）」） */
  function pointsText(row) {
    var p = row && Array.isArray(row.points) ? row.points : [];
    return '見る点：' + p.join('・') + ((row && row.all) || p.length === POINTS.length ? '（6つ全部）' : '');
  }
  /* 申し送りの候補の文（「気になる」を押した後に出す・写して申送に貼る）。氏名は画面の中だけ（この文も端末に残さない）。
     同じ姓の方の取り違えを防ぐため居室を頭に入れる（居室が空なら入れない）。帯の同じ姓の番号（(1)(2)）は入れない */
  function handoffText(label, row) {
    var room = str(row && row.room).trim(), nm = str(label).replace(/[(（]\d+[)）]$/, '');
    return (room ? room + ' ' : '') + nm + 'さん：薬の' + kindText(row.kinds) + '（' + md(row.on) + '）から' + row.day + '日目の見守りで、気になることがありました。' +
      pointsText(row) + '。様子：';
  }
  /* 看護職の札（med_watch_count の答え）。形が違う・0件は ''（出さない） */
  function countText(d) {
    if (!d || typeof d !== 'object' || d.ok !== true || d.ver !== 1 || !isYmd(d.today)) return '';
    var n = d.concern;
    if (typeof n !== 'number' || !isFinite(n) || n < 0 || n > 9999 || Math.floor(n) !== n) return '';
    return n > 0 ? '見守りで気になる' + n + '件' : '';
  }

  /* ── 表の確かめ（注意の表 hv-med-alert.js と同じ読み方）── */
  var BY_OK = { '薬剤師': 1, '管理薬剤師': 1 };
  function dbRec(rec) {
    return !!(rec && typeof rec === 'object' && isYmd(rec.checked) && typeof rec.by === 'string' && BY_OK[rec.by] === 1 && typeof rec.version === 'string');
  }
  function reviewOf(rec) {
    if (dbRec(rec) && rec.version === VERSION) return { checked: rec.checked, by: rec.by, from: 'db' };
    if (isYmd(REVIEW.checked) && str(REVIEW.by).trim()) return { checked: REVIEW.checked, by: str(REVIEW.by), from: 'code', stale: dbRec(rec) };
    return dbRec(rec) ? { stale: true } : null;
  }
  function reviewBase(rec) {
    var v = reviewOf(rec);
    if (!v || !v.checked) return '';
    if (v.from === 'db') return v.checked;
    var d = v.checked, ids = Object.keys(GROUPS);
    for (var i = 0; i < ids.length; i++) {
      var c = GROUPS[ids[i]].src && GROUPS[ids[i]].src.checked;
      if (!isYmd(c)) return '';
      if (c < d) d = c;
    }
    return d;
  }
  function reviewLine(rec) {
    var v = reviewOf(rec), base = reviewBase(rec);
    var head = '見る点の表：版 ' + str(VERSION) + '・';
    if (!base) return head + (v && v.stale ? '表が新しくなりました。薬剤師の確かめはまだです' : '薬剤師の確かめはまだです');
    return head + '確かめた日 ' + v.checked + '・確かめた人 ' + v.by;
  }
  function srcLine(src) {
    if (!src) return '';
    var k = src.kind === 'pmda' ? '添付文書（PMDA）' : '施設の表';
    return '元：' + k + '・' + str(src.ref) + '・確かめた日 ' + str(src.checked);
  }
  /* 表の全体を1行ずつ（受診連絡の「注意の表」の窓に並べる）。[{what, points, names, src}] */
  function tableRows() {
    var out = Object.keys(GROUPS).map(function (id) {
      var g = GROUPS[id];
      return { what: g.label, points: g.points.join('・'), names: g.names.join('、'), src: srcLine(g.src) };
    });
    if (ALL_WHEN_UNKNOWN) out.push({ what: '表のどれにも当たらない薬', points: POINTS.join('・'), names: '（変わった行に、上のどれにも当たらない行が1つでもある時）', src: srcLine(FAC) });
    return out;
  }

  var api = { VERSION: VERSION, REVIEW: REVIEW, REVIEW_DAYS: REVIEW_DAYS, POINTS: POINTS, GROUPS: GROUPS, ALL_WHEN_UNKNOWN: ALL_WHEN_UNKNOWN,
              nameOf: nameOf, groupsOf: groupsOf, classify: classify, needClassify: needClassify,
              dueRows: dueRows, headText: headText, pointsText: pointsText, kindText: kindText, handoffText: handoffText, countText: countText,
              reviewOf: reviewOf, reviewBase: reviewBase, reviewLine: reviewLine, srcLine: srcLine, tableRows: tableRows };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.MedWatch = api;
})(typeof window !== 'undefined' ? window : this);
