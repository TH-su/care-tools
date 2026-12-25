/* accident-report-calc.js — 事故報告書（accident-report.html）の純関数（2026-11-28 新設・本人指示）
 *
 * 画面（事故報告書）と試験（check/unit/accident_report_calc_test.js）が使う。
 * 通信・端末への保存・画面の部品には触らない（localStorage も読まない・書かない）。
 *
 * 約束（共通 DB の事故報告書の移行（acc_*）と同じ決まり）:
 *   1. 1通の報告書＝1行。第1報・第n報・最終報告は別の行（続報は前の報告を写して作り、prev_id に元の id を持つ）
 *   2. 様式の欄は全部 data（object）に入れる。鍵は下の KEYS だけ。選択肢は id で持つ（紙の文言は OPTS の label）
 *   3. 欄と選択肢の定義はここに1つだけ置き、入力の画面と紙の両方をここから描く
 *   4. 紙は代表者が渡した様式の写真（自社で手を入れた版）を写す。法人名・事業所名・所在地・市名などの固有名詞は書かない
 *      （施設情報・入居者マスタ・入力から出す）
 *   5. 日付は 'YYYY-MM-DD' の文字で持つ。紙では 西暦｜年｜月｜日 の別々の枠に数字だけを入れる
 *   6. 寸法は様式の写真から取った 0.1mm 単位（表の幅 1770＝177mm）。紙は A4 縦・余白 10mm に収まる
 */
(function (root) {
  'use strict';

  var VERSION = '2026-12-18';

  function str(v) { return v == null ? '' : String(v); }
  function trim(v) { return str(v).replace(/^[\s　]+|[\s　]+$/g, ''); }
  function esc(s) {
    return str(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function half(s) { return str(s).replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }); }

  /* ═══════════ 欄と選択肢の定義（入力の画面と紙の両方がここから描く） ═══════════
     選択肢: { id, label（紙の文言）, chip（画面のチップの文言・無ければ label）, other（「その他（　）」の中の欄の鍵）,
              x（紙の位置・表の左端から 0.1mm）, line（欄の中の何行目）, c（真なら x は文字の中央） }
     multi: 真＝複数選べる（様式の注記「該当する項目が複数ある場合は全て選択」）／偽＝1つ（もう一度押すと外れる） */
  /* pill: 右の罫線・隣の選択肢との間が狭く、楕円では文字の角に掛かる選択肢。角の丸い長円で文字の外を回す */
  var OPTS = {
    severity: { multi: true, label: '事故状況の程度', opts: [
      { id: 'outpatient', label: '受診(外来･往診)、\n自施設で応急処置', chip: '受診（外来・往診）、自施設で応急処置', x: 391 },
      { id: 'admit', label: '入院', x: 945 },
      { id: 'death', label: '死亡', x: 1176 },
      { id: 'other', label: 'その他', other: 'severityOther', x: 1456, close: 1738 }] },
    offices: { multi: true, label: '事業所（施設）', opts: [
      { id: '施設', label: '施設' }, { id: '訪問', label: '訪問' }, { id: '通所', label: '通所' }] },
    serviceKinds: { multi: true, label: 'サービス種別', opts: [
      { id: 'in', label: '入所', x: 868 }, { id: 'visit', label: '訪問', x: 1041 }, { id: 'day', label: '通所', x: 1208 }] },
    gender: { multi: false, label: '性別', opts: [
      { id: 'm', label: '男性', x: 1486, c: true }, { id: 'f', label: '女性', x: 1693, c: true }] },
    addressKind: { multi: false, label: '住所', opts: [
      { id: 'office', label: '事業所所在地', x: 391 },
      { id: 'other', label: 'その他', other: 'addressOther', x: 813, close: 1738 }] },
    careLevel: { multi: false, label: '要介護度', opts: [
      { id: '要支援1', label: '要支援1', x: 698 }, { id: '要支援2', label: '要支援2', x: 823 }, { id: '要介護1', label: '要介護1', x: 948 },
      { id: '要介護2', label: '要介護2', x: 1065 }, { id: '要介護3', label: '要介護3', x: 1201 }, { id: '要介護4', label: '要介護4', x: 1343 },
      { id: '要介護5', label: '要介護5', x: 1458 }, { id: '自立', label: '自立', x: 1584 }] },
    /* 認知症高齢者の日常生活自立度。紙は様式どおりのローマ数字、画面のチップは読みやすい英字（小さな字の記号を画面に出さない） */
    dementia: { multi: false, label: '認知症高齢者の日常生活自立度', opts: [
      { id: 'I', label: 'Ⅰ', chip: 'I', x: 746, c: true }, { id: 'IIa', label: 'Ⅱa', chip: 'IIa', x: 876, c: true },
      { id: 'IIb', label: 'Ⅱb', chip: 'IIb', x: 998, c: true }, { id: 'IIIa', label: 'Ⅲa', chip: 'IIIa', x: 1114, c: true },
      { id: 'IIIb', label: 'Ⅲb', chip: 'IIIb', x: 1251, c: true }, { id: 'IV', label: 'Ⅳ', chip: 'IV', x: 1390, c: true },
      { id: 'M', label: 'M', x: 1506, c: true }] },
    place: { multi: true, label: '発生場所', opts: [
      { id: 'room1', label: '居室（個室）', x: 390, line: 0 }, { id: 'room2', label: '居室（多床室）', x: 813, line: 0 },
      { id: 'toilet', label: 'トイレ', x: 1175, line: 0 }, { id: 'hall', label: '廊下', x: 1456, line: 0 },
      { id: 'dining', label: '食堂等共用部', x: 390, line: 1 }, { id: 'bath', label: '浴室・脱衣室', x: 813, line: 1 },
      { id: 'training', label: '機能訓練室', x: 1175, line: 1 }, { id: 'yard', label: '施設敷地内の建物外', x: 1456, line: 1, pill: true },
      { id: 'outside', label: '敷地外', x: 390, line: 2 }, { id: 'other', label: 'その他', other: 'placeOther', x: 813, close: 1426, line: 2 }] },
    kind: { multi: true, label: '事故の種別', opts: [
      { id: 'fall', label: '転倒', x: 390, line: 0 }, { id: 'pica', label: '異食', x: 813, line: 0 }, { id: 'unknown', label: '不明', x: 1336, line: 0 },
      { id: 'drop', label: '転落', x: 390, line: 1 }, { id: 'med', label: '誤薬、与薬もれ等', x: 813, line: 1 },
      { id: 'other', label: 'その他', other: 'kindOther', x: 1336, close: 1669, line: 1 },
      { id: 'choke', label: '誤嚥・窒息', x: 390, line: 2 }, { id: 'tube', label: '医療処置関連（チューブ抜去等）', x: 813, line: 2 }] },
    consult: { multi: true, label: '受診方法', opts: [
      { id: 'doctor', label: '施設内の医師\n(配置医含む)が対応', chip: '施設内の医師（配置医含む）が対応', x: 390 },
      { id: 'visit', label: '受診\n(外来・往診)', chip: '受診（外来・往診）', x: 930, c: true },
      { id: 'ambulance', label: '救急搬送', x: 1175 },
      { id: 'other', label: 'その他', other: 'consultOther', x: 1456, close: 1740 }] },
    diag: { multi: true, label: '診断内容', opts: [
      { id: 'cut', label: '切傷・擦過傷', x: 391, line: 0 }, { id: 'bruise', label: '打撲・捻挫・脱臼', x: 694, line: 0 },
      { id: 'fracture', label: '骨折', open: '(部位：', other: 'fracturePart', x: 1064, close: 1717, line: 0 },
      { id: 'other', label: 'その他', other: 'diagOther', x: 391, close: 1723, line: 1 }] },
    familyRel: { multi: true, label: '報告した家族等の続柄', opts: [
      { id: 'spouse', label: '配偶者', x: 691 }, { id: 'child', label: '子、', chip: '子', x: 942, tight: true },
      { id: 'childSpouse', label: '子の配偶者', x: 1010, pill: true, near: true },
      { id: 'other', label: 'その他', other: 'familyOther', x: 1336, close: 1622 }] },
    agencies: { multi: true, label: '連絡した関係機関', opts: [
      { id: 'city', label: '他の自治体', x: 391, sub: '自治体名', other: 'agencyCity', close: 773 },
      { id: 'police', label: '警察', x: 942, sub: '警察署名', other: 'agencyPolice', close: 1294 },
      { id: 'other', label: 'その他', x: 1456, sub: '名称', other: 'agencyOther', close: 1734 }] }
  };
  var GROUPS = Object.keys(OPTS);
  /* 事業所の種類（施設情報の offices の kind）と、選んだ時に連動するサービス種別 */
  var OFFICE_KINDS = ['施設', '訪問', '通所'];
  var OFFICE_SERVICE = { '施設': 'in', '訪問': 'visit', '通所': 'day' };

  /* 報告区分（行の report_kind / report_no） */
  var REPORT_KINDS = ['first', 'nth', 'final'];
  function kindLabel(kind, no) {
    if (kind === 'final') return '最終報告';
    if (kind === 'nth') return '第' + (no ? no : '＿') + '報';
    return '第1報';
  }

  /* 文字の欄（鍵・上限の字数・欄の名前（別紙の見出しと未記入の数の説明に使う）・長文か） */
  var TEXT = [
    ['severityOther', 60, '事故状況の程度（その他）'], ['deathDate', 10, '死亡年月日'],
    ['corpName', 100, '法人名'], ['officeNo', 20, '事業所番号'], ['officeAddress', 120, '所在地'],
    ['name', 60, '氏名'], ['age', 3, '年齢'], ['serviceStart', 10, 'サービス提供開始日'], ['insurer', 60, '保険者'],
    ['addressOther', 120, '住所（その他）'],
    ['occurDate', 10, '発生日'], ['occurHour', 2, '発生の時'], ['occurMin', 2, '発生の分'],
    ['placeOther', 60, '発生場所（その他）'], ['kindOther', 60, '事故の種別（その他）'],
    ['detail', 4000, '発生時状況、事故内容の詳細', true], ['special', 2000, 'その他特記すべき事項', true],
    ['response', 4000, '発生時の対応', true], ['consultOther', 60, '受診方法（その他）'],
    ['hospName', 80, '医療機関名'], ['hospTel', 30, '連絡先（電話番号）'], ['diagName', 120, '診断名'],
    ['fracturePart', 60, '骨折の部位'], ['diagOther', 100, '診断内容（その他）'], ['treatment', 2000, '検査、処置等の概要', true],
    ['status', 4000, '利用者の状況', true], ['familyOther', 40, '報告した家族等の続柄（その他）'], ['familyDate', 10, '家族等への報告年月日'],
    ['agencyCity', 60, '自治体名'], ['agencyPolice', 60, '警察署名'], ['agencyOther', 60, '関係機関の名称'],
    ['followup', 2000, '本人、家族、関係先等への追加対応予定', true],
    ['cause', 6000, '事故の原因分析', true], ['prevention', 6000, '再発防止策', true], ['note', 3000, 'その他 特記すべき事項', true]
  ];
  var TEXT_MAX = {}, TEXT_LABEL = {}, LONG = [];
  TEXT.forEach(function (t) { TEXT_MAX[t[0]] = t[1]; TEXT_LABEL[t[0]] = t[2]; if (t[3]) LONG.push(t[0]); });
  var DATE_KEYS = ['deathDate', 'serviceStart', 'occurDate', 'familyDate'];
  var LIST_KEYS = ['severity', 'offices', 'serviceKinds', 'place', 'kind', 'consult', 'diag', 'familyRel', 'agencies'];
  var SINGLE_KEYS = ['gender', 'addressKind', 'careLevel', 'dementia'];
  /* officeNames: 保存した時の事業所の正式名（施設・訪問・通所の順・無い事業所は空）。施設情報が後で変わっても過去の紙が変わらない */
  /* sent: 「この報告を市へ出した」の印（真偽・既定は false・紙には出さない・期限の見張りの「出した」の判定にだけ使う・2026-12-06 仮置き） */
  /* measures: 最終報告で決めた再発防止策の実施の記録（2026-12-07・本人指示・仮置き）。様式の欄ではない（紙・別紙・控えの取り込み・未記入の数に出さない）。
     1つの策＝{ text: 策（200字まで）, owner: 担当（40字まで）, due: 期限, doneOn: 実施した日, reviewedOn: 見直した日, review: 見直しの結果（200字まで）, effOn: 効き目を委員会で見直した日（2026-12-18） }
     （日付は 'YYYY-MM-DD' か空）。20まで。見直しの日（実施した日の1か月後）は持たずに数える（reviewDueOf） */
  /* 市へ出した記録（2026-12-16・本人指示・方法の選択肢・字数は仮置き）: 印 sent が付いた報告ごとに、出した日（sentOn）・方法（sentHow）・
     受付の控え（sentNote＝受付番号や受けた担当の名前・60字まで）。様式の欄ではないので、紙・別紙・控えの取り込み・未記入の数には出さない。
     期限の見張りの「出した日」は sentOn（無い前の報告だけ提出日）で決める */
  var SENT_HOW = [{ id: 'window', label: '窓口' }, { id: 'post', label: '郵送' }, { id: 'email', label: 'メール' }, { id: 'fax', label: 'FAX' },
    { id: 'online', label: '電子申請' }, { id: 'phone', label: '電話' }, { id: 'other', label: 'その他' }];
  var SENT_NOTE_MAX = 60;
  function sentHowLabel(id) { var l = ''; SENT_HOW.forEach(function (o) { if (o.id === id) l = o.label; }); return l; }
  var KEYS = TEXT.map(function (t) { return t[0]; }).concat(LIST_KEYS, SINGLE_KEYS, ['officeNames', 'sent', 'sentOn', 'sentHow', 'sentNote', 'measures']);
  var DATA_MAX = 60000;
  var M_MAX = 20, M_TEXT = { text: 200, owner: 40, review: 200 }, M_DATES = ['due', 'doneOn', 'reviewedOn', 'effOn'], M_KEYS = ['text', 'owner', 'due', 'doneOn', 'reviewedOn', 'review', 'effOn'];

  function optIds(group) { return OPTS[group].opts.map(function (o) { return o.id; }); }
  function optOf(group, id) { var o = null; OPTS[group].opts.forEach(function (x) { if (x.id === id) o = x; }); return o; }

  /* ═══════════ 日付・年齢 ═══════════ */
  function isIso(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str(d));
    if (!m) return false;
    var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3];
  }
  /* 入居者マスタの日付を 'YYYY-MM-DD' にそろえる（'2026/2/3'・時刻つき・全角の数字も読む）。読めなければ空 */
  function normDate(v) {
    var s = half(trim(v)).slice(0, 10);
    var m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/.exec(s) || /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})/.exec(half(trim(v)));
    if (!m) return '';
    var d = m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
    return isIso(d) ? d : '';
  }
  function todayJST(now) {
    var t = (now instanceof Date ? now : new Date()).getTime() + 9 * 3600000, d = new Date(t);
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
  }
  function nowJST(now) {
    var d = new Date((now instanceof Date ? now : new Date()).getTime() + 9 * 3600000);
    return { date: todayJST(now), hour: String(d.getUTCHours()), min: String(d.getUTCMinutes()) };
  }
  /* その日の満年齢（生年月日が読めない・その日が生まれる前なら空） */
  function ageAt(birth, on) {
    var b = normDate(birth), o = normDate(on);
    if (!b || !o) return '';
    var bp = b.split('-').map(Number), op = o.split('-').map(Number);
    var a = op[0] - bp[0];
    if (op[1] < bp[1] || (op[1] === bp[1] && op[2] < bp[2])) a--;
    return a >= 0 && a < 140 ? String(a) : '';
  }
  /* 発生日を変えた時の年齢。今の年齢が「前の発生日（無ければ今日）で数えた年齢」か空の時だけ数え直す（手で直した年齢は上書きしない） */
  function ageAfterDateChange(curAge, birth, oldDate, newDate, today) {
    var before = ageAt(birth, isIso(oldDate) ? oldDate : today);
    var c = trim(curAge);
    if (c !== '' && c !== before) return c;
    var next = ageAt(birth, isIso(newDate) ? newDate : today);
    return next || c;
  }
  function ymd(d) { if (!isIso(d)) return { y: '', m: '', d: '' }; var p = d.split('-'); return { y: String(+p[0]), m: String(+p[1]), d: String(+p[2]) }; }
  var WD = ['日', '月', '火', '水', '木', '金', '土'];
  function jpDate(d) { if (!isIso(d)) return ''; var p = ymd(d); return p.y + '年' + p.m + '月' + p.d + '日'; }
  function mdw(d) {
    if (!isIso(d)) return '';
    var p = d.split('-'), dt = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]));
    return (+p[0]) + '/' + (+p[1]) + '/' + (+p[2]) + '（' + WD[dt.getUTCDay()] + '）';
  }

  /* ═══════════ 入居者マスタの値の読み方 ═══════════ */
  /* 性別（入居者マスタは '女' / '男'） */
  function normGender(v) {
    var s = half(trim(v)).toLowerCase();
    if (s === '男' || s === '男性' || s === 'm' || s === 'male') return 'm';
    if (s === '女' || s === '女性' || s === 'f' || s === 'female') return 'f';
    return '';
  }
  /* 要介護度（入居者マスタの選択肢は 要支援1〜2・要介護1〜5・自立。全角の数字・空白も読む）。当たらなければ空（事業対象者・非該当などは空） */
  function normCareLevel(v) {
    var s = half(trim(v)).replace(/[\s　]/g, '');
    return optIds('careLevel').indexOf(s) >= 0 ? s : '';
  }
  /* 認知症高齢者の日常生活自立度。入居者マスタ（resident-master-detail.js の bfNormRank）と同じ読み方で正しい書き方にそろえ、
     様式の選択肢（Ⅰ〜M）に当たる時だけ返す。「自立」や読めない値は空（推測で埋めない） */
  var RANKS = ['', '自立', 'Ⅰ', 'Ⅱa', 'Ⅱb', 'Ⅲa', 'Ⅲb', 'Ⅳ', 'M'];
  var RANK_ALIAS = { 'I': 'Ⅰ', 'II': 'Ⅱ', 'III': 'Ⅲ', 'IV': 'Ⅳ', 'Ⅰ': 'Ⅰ', 'Ⅱ': 'Ⅱ', 'Ⅲ': 'Ⅲ', 'Ⅳ': 'Ⅳ' };
  function bfNormRank(s) {
    var t = trim(s);
    if (t === '' || RANKS.indexOf(t) > 0) return t;
    var m = /^([IVⅠⅡⅢⅣ]+)\s*([ab]?)$/i.exec(t);
    if (!m) return t;
    var head = RANK_ALIAS[m[1].toUpperCase()] || RANK_ALIAS[m[1]];
    if (!head) return t;
    var cand = head + (m[2] || '').toLowerCase();
    return RANKS.indexOf(cand) > 0 ? cand : t;
  }
  function normDementia(v) {
    var r = bfNormRank(v), hit = '';
    OPTS.dementia.opts.forEach(function (o) { if (o.label === r) hit = o.id; });
    return hit;
  }

  /* 施設情報の accidentReport（事故報告書の紙だけの事業所名・所在地の書き方・代表者の決定 2026-11-28）を鍵ごとに確かめる。
     { officeNames: { 施設|訪問|通所: 1〜60字 }, officeAddresses: { 同じ鍵: 1〜80字 } }。前後の空白は除き、制御文字（改行・C1 の制御文字・行と段落の区切り U+2028・U+2029 を含む）・< > { } は不可。
     形の合う鍵だけを使い、崩れた鍵・知らない kind・その kind の事業所が offices に無い鍵は捨てる（その分は offices の formalName・address のまま）。
     返すのは { names, addresses（使える鍵だけ）, bad:[{ where, why }]（捨てた理由・値は持たない） }。
     ★貼る前の確かめ（check/facility-secret-check.mjs）はこの関数をそのまま使う（同じ決まりを2か所に書かない） */
  var AR_FIELDS = [['officeNames', 'names', 60, '事業所（施設）名'], ['officeAddresses', 'addresses', 80, '所在地']];
  function accidentLabelsOf(ar, offices) {
    var out = { names: {}, addresses: {}, bad: [] };
    if (ar === undefined || ar === null) return out;
    if (typeof ar !== 'object' || Array.isArray(ar)) { out.bad.push({ where: 'accidentReport', why: '{ } のかたまりではありません' }); return out; }
    var have = {};
    /* 名前の無い事業所は無いのと同じ（SUFacility.get() は書いていない種類も空の名前で埋めて返すため） */
    (Array.isArray(offices) ? offices : []).forEach(function (x) { if (x && typeof x === 'object' && typeof x.kind === 'string' && (trim(x.formalName) || trim(x.name))) have[x.kind] = 1; });
    Object.keys(ar).forEach(function (fk) {
      /* deadlines（提出の期限・2026-12-06）は deadlinesOf が確かめる（ここでは飛ばす） */
      if (fk === 'deadlines' || fk === 'form') return;   /* form（様式の版・2026-12-13）は formOf が確かめる */
      var def = null; AR_FIELDS.forEach(function (f) { if (f[0] === fk) def = f; });
      /* 知らない鍵の名前は理由に出さない（値と鍵を取り違えた時に、公開の記録へ名前が出ないように） */
      if (!def) { out.bad.push({ where: 'accidentReport', why: '知らない項目があります（書けるのは officeNames・officeAddresses・deadlines・form だけ）' }); return; }
      var blk = ar[fk];
      if (blk === undefined || blk === null) return;
      if (typeof blk !== 'object' || Array.isArray(blk)) { out.bad.push({ where: 'accidentReport.' + fk, why: '{ } のかたまりではありません' }); return; }
      Object.keys(blk).forEach(function (k) {
        var w = 'accidentReport.' + fk + '.' + k, v = blk[k];
        if (OFFICE_KINDS.indexOf(k) < 0) { out.bad.push({ where: 'accidentReport.' + fk, why: '知らない鍵があります（鍵は 施設・訪問・通所 だけ）' }); return; }
        if (!have[k]) { out.bad.push({ where: w, why: 'その種類の事業所が offices にありません' }); return; }
        if (typeof v !== 'string') { out.bad.push({ where: w, why: '文字ではありません' }); return; }
        var t = trim(v), n = Array.from ? Array.from(t).length : t.length;
        if (/[\u0000-\u001f\u007f-\u009f\u2028\u2029<>{}]/.test(v)) { out.bad.push({ where: w, why: '改行・制御文字・行や段落の区切り・< > { } は使えません' }); return; }
        if (n < 1 || n > def[2]) { out.bad.push({ where: w, why: '1〜' + def[2] + '字で書いてください（前後の空白は除いて数えます）' }); return; }
        out[def[1]][k] = t;
      });
    });
    return out;
  }
  /* 施設情報（SUFacility.get() の写し）から、紙と自動入力に使う形だけを取る。
     ar は SUFacility.section('accidentReport') の写し（省いた時は施設情報そのものの accidentReport を読み、
     無ければ SUFacility.get() の形の sections.accidentReport を読む）。
     事故報告書の紙・自動で入る所在地・保存の写し（officeNames）にだけ効き、事業所番号・法人名は変えない */
  function facOf(p, ar) {
    p = p && typeof p === 'object' ? p : {};
    var offices = Array.isArray(p.offices) ? p.offices : [];
    if (arguments.length < 2) ar = p.accidentReport !== undefined ? p.accidentReport : (p.sections && typeof p.sections === 'object' ? p.sections.accidentReport : undefined);
    var lab = accidentLabelsOf(ar, offices);
    var out = { municipality: trim(p.municipality), corpName: trim(p.corpName), offices: {} };
    OFFICE_KINDS.forEach(function (k) {
      var o = null; offices.forEach(function (x) { if (x && x.kind === k && !o) o = x; });
      out.offices[k] = { name: lab.names[k] || trim(o && (o.formalName || o.name)), officeNo: trim(o && o.officeNo), address: lab.addresses[k] || trim(o && o.address) };
    });
    return out;
  }
  /* facOf の形ならそのまま、施設情報そのもの（offices が配列）なら facOf で読む */
  function asFac(fac) { return fac && fac.offices && !Array.isArray(fac.offices) ? fac : facOf(fac); }
  function officeNamesOf(fac) { return OFFICE_KINDS.map(function (k) { return fac.offices[k].name; }); }
  function hasNames(d) { return Array.isArray(d && d.officeNames) && d.officeNames.some(function (x) { return trim(x) !== ''; }); }
  /* 紙・画面のチップ・別紙に出す事業所の名前。保存した時の写しがあれば写し、無ければ今の施設情報（施設情報が無ければ空） */
  function officeLabels(data, fac) { return hasNames(data) ? data.officeNames.slice() : (fac ? officeNamesOf(asFac(fac)) : ['', '', '']); }

  /* ═══════════ 報告書の中身（data）の形 ═══════════ */
  function blankData() {
    var d = {};
    TEXT.forEach(function (t) { d[t[0]] = ''; });
    LIST_KEYS.forEach(function (k) { d[k] = []; });
    SINGLE_KEYS.forEach(function (k) { d[k] = ''; });
    d.officeNames = [];
    d.sent = false;
    d.sentOn = ''; d.sentHow = ''; d.sentNote = '';
    d.measures = [];
    return d;
  }
  /* 保存されている data を今の形にそろえる（知らない鍵・知らない選択肢・長すぎる文字は持たない。型の違う値は空） */
  function normData(raw) {
    var src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    var d = blankData();
    TEXT.forEach(function (t) { var v = src[t[0]]; if (typeof v === 'string' || typeof v === 'number') d[t[0]] = String(v).slice(0, t[1]); });
    LIST_KEYS.forEach(function (k) {
      var ids = optIds(k), v = Array.isArray(src[k]) ? src[k] : [];
      d[k] = ids.filter(function (id) { return v.indexOf(id) >= 0; });   // 並びは定義の順
    });
    SINGLE_KEYS.forEach(function (k) { var v = str(src[k]); d[k] = optIds(k).indexOf(v) >= 0 ? v : ''; });
    if (Array.isArray(src.officeNames)) d.officeNames = OFFICE_KINDS.map(function (k, i) { return str(src.officeNames[i]).slice(0, 100); });
    d.sent = src.sent === true;
    d.sentOn = typeof src.sentOn === 'string' && isIso(src.sentOn) ? src.sentOn : '';
    d.sentHow = typeof src.sentHow === 'string' && sentHowLabel(src.sentHow) ? src.sentHow : '';
    d.sentNote = typeof src.sentNote === 'string' ? src.sentNote.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ').slice(0, SENT_NOTE_MAX) : '';
    d.measures = normMeasures(src.measures);
    return d;
  }
  /* 策の並びを今の形にそろえる（前後の空白は削らない＝打っている途中の文と比べて「変更あり」にしない・全部の欄が空の策は持たない・20まで） */
  function blankMeasure() { return { text: '', owner: '', due: '', doneOn: '', reviewedOn: '', review: '', effOn: '' }; }
  function normMeasure(m) {
    var o = blankMeasure();
    if (!m || typeof m !== 'object' || Array.isArray(m)) return o;
    Object.keys(M_TEXT).forEach(function (k) { var v = m[k]; if (typeof v === 'string') o[k] = v.slice(0, M_TEXT[k]); });
    M_DATES.forEach(function (k) { o[k] = isIso(m[k]) ? m[k] : ''; });
    return o;
  }
  function measureEmpty(m) { return M_KEYS.every(function (k) { return trim(m[k]) === ''; }); }
  function normMeasures(v) {
    return (Array.isArray(v) ? v : []).map(normMeasure).filter(function (m) { return !measureEmpty(m); }).slice(0, M_MAX);
  }
  /* 見直しの日＝実施した日の1か月後（翌月の同じ日・その日が無い月は月末。1/31 → 2/28（うるう年は 2/29））。実施した日が無ければ空 */
  function reviewDueOf(doneOn) {
    if (!isIso(doneOn)) return '';
    var y = +doneOn.slice(0, 4), m = +doneOn.slice(5, 7), d = +doneOn.slice(8, 10);
    m++; if (m > 12) { m = 1; y++; }
    var last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return y + '-' + ('0' + m).slice(-2) + '-' + ('0' + Math.min(d, last)).slice(-2);
  }
  /* 1つの策の今の状態（today: 今日）。数え方（仮置き）:
       done … 実施した日が正しい日付で今日以前（今日より後の日付は実施していない扱い）
       over … 実施していない・期限が今日より前（今日ちょうどは数えない）
       open … 実施していない・期限が今日以後／nodue … 実施していない・期限なし
       review … 実施済み・見直しの日が今日以前・見直した日が空（見直しの時期）
       wait … 実施済み・見直しの日がまだ／reviewed … 見直した日が入っている */
  function measureState(m, today) {
    var x = normMeasure(m), td = isIso(today) ? today : '';
    var done = td !== '' && isIso(x.doneOn) && x.doneOn <= td;
    var rd = reviewDueOf(x.doneOn);
    if (!done) {
      if (!isIso(x.due)) return { state: 'nodue', date: '', reviewDue: '' };
      return { state: td !== '' && x.due < td ? 'over' : 'open', date: x.due, reviewDue: '' };
    }
    if (isIso(x.reviewedOn) && x.reviewedOn <= td) return { state: 'reviewed', date: x.reviewedOn, reviewDue: rd };
    return { state: rd <= td ? 'review' : 'wait', date: rd, reviewDue: rd };
  }
  /* 選択肢を押した時（複数は足す／外す・1つはもう一度押すと外れる）。新しい data を返す（引数は書き換えない） */
  function toggle(data, group, id) {
    var d = normData(data);
    if (!OPTS[group] || optIds(group).indexOf(id) < 0) return d;
    if (OPTS[group].multi) {
      var on = d[group].indexOf(id) >= 0;
      var next = on ? d[group].filter(function (x) { return x !== id; }) : d[group].concat([id]);
      d[group] = optIds(group).filter(function (x) { return next.indexOf(x) >= 0; });
    } else {
      d[group] = d[group] === id ? '' : id;
    }
    /* 外した選択肢の括弧の中（その他の内容・骨折の部位・自治体名など）は空にする（紙に丸の無い括弧の中身を残さない） */
    clearOff(d);
    return d;
  }
  /* 選ばれていない選択肢の括弧の中（その他の内容・骨折の部位・自治体名など）と、死亡を選んでいない時の死亡年月日を空にする
     （紙に丸の無い括弧の中身を残さない・押して外した時も、入居者マスタから入れ直した時も同じ） */
  function clearOff(d) {
    GROUPS.forEach(function (g) { OPTS[g].opts.forEach(function (o) { if (o.other && !isOn(d, g, o.id)) d[o.other] = ''; }); });
    if (!isOn(d, 'severity', 'death')) d.deathDate = '';
    return d;
  }
  function isOn(data, group, id) {
    var v = data ? data[group] : null;
    return Array.isArray(v) ? v.indexOf(id) >= 0 : v === id;
  }

  /* 事業所を選んだ時の連動（サービス種別・事業所番号・所在地）。
     prevSel は押す前の事業所の選び。自動で入れた値（前の選びから作った値）か空の時だけ入れ直し、手で直した値は残す */
  function linkOffices(data, prevSel, fac) {
    var d = normData(data), f = asFac(fac);
    var before = Array.isArray(prevSel) ? prevSel : [];
    /* サービス種別: 外した事業所の種別を外し、足した事業所の種別を足す（ほかに選んでいる事業所の種別は残す） */
    var keep = {};
    d.offices.forEach(function (k) { keep[OFFICE_SERVICE[k]] = 1; });
    before.forEach(function (k) { if (d.offices.indexOf(k) < 0 && !keep[OFFICE_SERVICE[k]]) d.serviceKinds = d.serviceKinds.filter(function (s) { return s !== OFFICE_SERVICE[k]; }); });
    d.offices.forEach(function (k) { if (before.indexOf(k) < 0 && d.serviceKinds.indexOf(OFFICE_SERVICE[k]) < 0) d.serviceKinds.push(OFFICE_SERVICE[k]); });
    d.serviceKinds = optIds('serviceKinds').filter(function (x) { return d.serviceKinds.indexOf(x) >= 0; });
    var autoNo = function (sel) { return sel.length === 1 ? f.offices[sel[0]].officeNo : ''; };
    var autoAddr = function (sel) { return sel.length ? f.offices[sel[0]].address : ''; };
    if (trim(d.officeNo) === '' || d.officeNo === autoNo(before)) d.officeNo = autoNo(d.offices);
    if (trim(d.officeAddress) === '' || d.officeAddress === autoAddr(before)) d.officeAddress = autoAddr(d.offices);
    return d;
  }

  /* 入居者マスタの1人分（getSection 'basic' の形）と施設情報から、3 対象者と 2 事業所の欄を入れる。
     返すのは { data, auto:[入れた鍵] }。入居者マスタに無い値は入れない（空のまま） */
  function fromResident(data, rec, fac, today) {
    var d = normData(data), f = asFac(fac), auto = [], autoFac = [];
    var r = rec && typeof rec === 'object' ? rec : {};
    var set = function (k, v, list) { if (v !== '' && v != null) { d[k] = v; (list || auto).push(k); } };
    set('name', trim(r.name).slice(0, TEXT_MAX.name));
    set('age', ageAt(r.birthDate, isIso(d.occurDate) ? d.occurDate : today));
    set('gender', normGender(r.gender));
    set('serviceStart', normDate(r.admissionDate));
    if (trim(r.insurer)) set('insurer', trim(r.insurer).slice(0, TEXT_MAX.insurer));
    else set('insurer', f.municipality.slice(0, TEXT_MAX.insurer), autoFac);   // 入居者マスタに無ければ施設情報の市区町村
    set('addressKind', 'office');
    set('careLevel', normCareLevel(r.careLevel));
    set('dementia', normDementia(r.dementia));
    /* 2 事業所: 施設（kind 施設）の事業所がある事業者は施設（入所）。施設が無く事業所が1つだけの事業者はその1つ。それ以外は選ばない。
       法人名・事業所番号・所在地は施設情報から */
    var have = OFFICE_KINDS.filter(function (k) { return f.offices[k].name !== ''; });
    var pick = have.indexOf('施設') >= 0 ? '施設' : (have.length === 1 ? have[0] : '');
    if (pick) {
      var prev = d.offices.slice();
      if (d.offices.indexOf(pick) < 0) d.offices = OFFICE_KINDS.filter(function (k) { return k === pick || d.offices.indexOf(k) >= 0; });
      d = linkOffices(d, prev, f);
      if (d.offices.length === 1) d.officeNo = f.offices[d.offices[0]].officeNo;
      if (f.offices[d.offices[0]].address) d.officeAddress = f.offices[d.offices[0]].address;
    }
    if (f.corpName) d.corpName = f.corpName.slice(0, TEXT_MAX.corpName);
    ['offices', 'serviceKinds', 'officeNo', 'officeAddress', 'corpName'].forEach(function (k) { if (str(d[k]) !== '' && !(Array.isArray(d[k]) && !d[k].length)) autoFac.push(k); });
    /* 施設情報から入れ直す道なので、事業所の名前の写しも今の施設情報で作り直す（施設情報が読めない時は今の写しを残す） */
    var nowNames = officeNamesOf(f);
    if (nowNames.some(function (x) { return x !== ''; })) d.officeNames = nowNames;
    clearOff(d);   // 住所を事業所所在地にした時は「その他」の住所を空にする（押して替えた時と同じ）
    return { data: d, auto: auto, autoFac: autoFac };
  }

  /* ═══════════ 報告書の行 ═══════════ */
  var SAVE_KEYS = ['resident_id', 'resident_name', 'occurred_on', 'report_kind', 'report_no', 'submit_date', 'prev_id', 'data'];
  function blankReport(resident, today) {
    return { id: null, rev: null, resident_id: str(resident && resident.id), resident_name: str(resident && resident.name),
      report_kind: 'first', report_no: '', submit_date: isIso(today) ? today : '', prev_id: '', data: blankData() };
  }
  function fromRow(r) {
    r = r || {};
    return { id: r.id == null ? null : String(r.id), rev: r.rev == null ? null : Number(r.rev), resident_id: str(r.resident_id), resident_name: str(r.resident_name),
      report_kind: REPORT_KINDS.indexOf(r.report_kind) >= 0 ? r.report_kind : 'first', report_no: r.report_no == null ? '' : String(r.report_no),
      submit_date: isIso(r.submit_date) ? r.submit_date : '', prev_id: r.prev_id == null ? '' : String(r.prev_id), data: sentBackfill(normData(r.data), r.submit_date),
      updated_at: str(r.updated_at), occurred_on: isIso(r.occurred_on) ? r.occurred_on : '' };
  }
  /* 出した日の記録が無い前の報告（2026-12-16 より前に印を付けた報告）は、開いた時に提出日を出した日として補う（今までの数え方と同じ日・
     開いた時の draft と base の両方に入るので「変更あり」にしない・直して保存しても出した日を空にして止めない・反証レビュー 2026-12-16） */
  function sentBackfill(d, submit) {
    if (d.sent === true && !isIso(d.sentOn) && typeof submit === 'string' && isIso(submit)) d.sentOn = submit;
    return d;
  }
  /* 保存する本文（決まった8つの鍵＋更新の時は id）。空の日付は null（データベースも空文字を null にする） */
  function toSave(rep, fac) {
    var d = normData(rep.data);
    /* 事業所の名前の写し: すでに写しがある報告は変えない（保存し直しても・施設情報が読めない／accidentReport の無い端末で保存しても、保存した時の名前のまま）。
       写しが無い時（新しい報告・全部空）だけ今の施設情報から写す。今の名前に作り直すのは「入居者マスタから入れ直す」（fromResident）の時だけ */
    if (!hasNames(d) && fac) { var nn = officeNamesOf(asFac(fac)); if (nn.some(function (x) { return x !== ''; })) d.officeNames = nn; }
    var o = {};
    if (rep.id) o.id = rep.id;
    o.resident_id = str(rep.resident_id);
    o.resident_name = trim(rep.resident_name).slice(0, 60);
    o.occurred_on = isIso(d.occurDate) ? d.occurDate : null;
    o.report_kind = REPORT_KINDS.indexOf(rep.report_kind) >= 0 ? rep.report_kind : 'first';
    o.report_no = o.report_kind === 'nth' && /^\d{1,2}$/.test(str(rep.report_no)) ? Number(rep.report_no) : null;
    o.submit_date = isIso(rep.submit_date) ? rep.submit_date : null;
    o.prev_id = rep.prev_id ? String(rep.prev_id) : null;
    o.data = d;
    return o;
  }
  /* 保存の前の確かめ（職員に分かる文の配列。空なら保存してよい） */
  function checkReport(rep, today) {
    var e = [];
    if (!/^[0-9A-Za-z_-]{1,32}$/.test(str(rep && rep.resident_id))) e.push('入居者を選んでください。');
    if (!rep) return e;
    if (rep.report_kind === 'nth') {
      var n = Number(rep.report_no);
      if (!/^\d{1,2}$/.test(str(rep.report_no)) || n < 2 || n > 99) e.push('「第＿報」の番号を 2〜99 で入れてください。');
    }
    if (rep.submit_date && !isIso(rep.submit_date)) e.push('提出日の形が違います。日付を選び直してください。');
    var d = rep.data || {};
    DATE_KEYS.forEach(function (k) { if (trim(d[k]) && !isIso(d[k])) e.push(TEXT_LABEL[k] + 'の形が違います。日付を選び直してください。'); });
    if (trim(d.occurHour) && !(/^\d{1,2}$/.test(trim(d.occurHour)) && +d.occurHour <= 23)) e.push('発生の時刻（時）は 0〜23 で入れてください。');
    if (trim(d.occurMin) && !(/^\d{1,2}$/.test(trim(d.occurMin)) && +d.occurMin <= 59)) e.push('発生の時刻（分）は 0〜59 で入れてください。');
    if (trim(d.age) && !/^\d{1,3}$/.test(trim(d.age))) e.push('年齢は数字で入れてください。');
    TEXT.forEach(function (t) { if (str(d[t[0]]).length > t[1]) e.push(t[2] + 'は ' + t[1] + ' 字までです。'); });
    /* 市へ出した記録（2026-12-16）: 印を付けた時だけ、出した日が要る（今日より後は止める）。受付の控えは字数だけ */
    var tdS = isIso(today) ? today : '';
    if (d.sent === true) {
      if (!trim(d.sentOn)) e.push('市へ出した日を入れてください（「この報告を市へ出した」を付けた時に要ります）。');
      else if (!isIso(d.sentOn)) e.push('市へ出した日の形が違います。日付を選び直してください。');
      else if (tdS && d.sentOn > tdS) e.push('市へ出した日が、今日より後です。出した後に入れてください。');
      else if (isIso(d.occurDate) && d.sentOn < d.occurDate) e.push('市へ出した日が、発生日より前です。日付を確かめてください。');
    }
    if (str(d.sentNote).length > SENT_NOTE_MAX) e.push('受付の控えは ' + SENT_NOTE_MAX + ' 字までです。');
    /* 策の確かめは最終報告の時だけ（ほかの区分では入力欄を出さないので、見えない策の誤りで保存を止めない・反証レビュー 2026-12-07） */
    var ms = rep.report_kind === 'final' && Array.isArray(d.measures) ? d.measures : [], td = isIso(today) ? today : '';
    if (ms.filter(function (m) { return !measureEmpty(normMeasure(m)); }).length > M_MAX) e.push('再発防止策は ' + M_MAX + ' までです。');
    ms.forEach(function (m, i) {
      if (!m || typeof m !== 'object') return;
      var no = '再発防止策の' + (i + 1) + 'つ目';
      Object.keys(M_TEXT).forEach(function (k) { if (str(m[k]).length > M_TEXT[k]) e.push(no + 'の' + ({ text: '策', owner: '担当', review: '見直しの結果' })[k] + 'は ' + M_TEXT[k] + ' 字までです。'); });
      M_DATES.forEach(function (k) { if (trim(m[k]) && !isIso(m[k])) e.push(no + 'の' + ({ due: '期限', doneOn: '実施した日', reviewedOn: '見直した日', effOn: '委員会で見直した日' })[k] + 'の形が違います。日付を選び直してください。'); });
      var x = normMeasure(m);
      if (measureEmpty(x)) return;
      if (trim(x.text) === '') e.push(no + 'に、策の中身を書いてください（要らなければ「この策を消す」を押してください）。');
      if (isIso(x.reviewedOn) && !isIso(x.doneOn)) e.push(no + 'は、実施した日を入れてから見直した日を入れてください。');
      if (isIso(x.reviewedOn) && isIso(x.doneOn) && x.reviewedOn < x.doneOn) e.push(no + 'の見直した日が、実施した日より前です。');
      /* まだ来ていない日を実施した日・見直した日に入れると、見張りと札から黙って外れる（反証レビュー 2026-12-07） */
      if (td && isIso(x.doneOn) && x.doneOn > td) e.push(no + 'の実施した日が、今日より後です。実施した後に入れてください。');
      if (td && isIso(x.reviewedOn) && x.reviewedOn > td) e.push(no + 'の見直した日が、今日より後です。見直した後に入れてください。');
      /* 効き目を委員会で見直した日（1か月後の見直しの欄とは別に持つ・反証レビュー 2026-12-18） */
      if (isIso(x.effOn) && !isIso(x.doneOn)) e.push(no + 'は、実施した日を入れてから委員会で見直した日を入れてください。');
      if (isIso(x.effOn) && isIso(x.doneOn) && x.effOn < x.doneOn) e.push(no + 'の委員会で見直した日が、実施した日より前です。');
      if (td && isIso(x.effOn) && x.effOn > td) e.push(no + 'の委員会で見直した日が、今日より後です。見直した後に入れてください。');
    });
    if (JSON.stringify(normData(d)).length > DATA_MAX) e.push('書いた量が多すぎて保存できません。長い欄を短くしてください。');
    return e;
  }
  function sameReport(a, b) {
    if (!a || !b) return false;
    var x = toSave(a), y = toSave(b);
    delete x.data.officeNames; delete y.data.officeNames;
    return JSON.stringify(x) === JSON.stringify(y);
  }
  /* 並び: 発生日の新しい順 → 更新の新しい順 */
  function sortReports(list) {
    return (Array.isArray(list) ? list.slice() : []).filter(Boolean).sort(function (a, b) {
      var x = str(a.occurred_on), y = str(b.occurred_on);
      if (x !== y) return x < y ? 1 : -1;
      return str(a.updated_at) < str(b.updated_at) ? 1 : (str(a.updated_at) > str(b.updated_at) ? -1 : 0);
    });
  }
  /* 開いた報告を写して続報を作る（kind: 'nth' | 'final'）。中身は全部写し、区分・番号・提出日・元の報告だけを変える */
  function nextNo(row) {
    if (row && row.report_kind === 'nth' && /^\d{1,2}$/.test(str(row.report_no))) return Math.min(99, Number(row.report_no) + 1);
    return 2;
  }
  function followUp(row, kind, today) {
    var r = fromRow(row);
    return { id: null, rev: null, resident_id: r.resident_id, resident_name: r.resident_name, report_kind: kind === 'final' ? 'final' : 'nth',
      report_no: kind === 'final' ? '' : String(nextNo(r)), submit_date: isIso(today) ? today : '', prev_id: r.id || '',
      data: (function () { var d = normData(JSON.parse(JSON.stringify(r.data))); d.sent = false; d.sentOn = ''; d.sentHow = ''; d.sentNote = ''; return d; })() };   /* 続報はまだ出していない */
  }

  /* 節ごとの未記入の数（第1報の注記「少なくとも1から6までについては可能な限り記載」に合わせて、知らせるだけ・止めない）。
     「その他」を選んだ時の括弧の中、死亡を選んだ時の死亡年月日、受診・救急搬送の時の医療機関・診断名も数える */
  function missing(data) {
    var d = normData(data), has = function (k) { return trim(d[k]) !== ''; }, out = {};
    var cnt = function (list) { return list.filter(function (k) { return Array.isArray(d[k]) ? !d[k].length : !has(k); }).length; };
    var oth = function (g) { return (isOn(d, g, 'other') && !has(optOf(g, 'other').other)) ? 1 : 0; };
    out[1] = cnt(['severity']) + oth('severity') + (isOn(d, 'severity', 'death') && !has('deathDate') ? 1 : 0);
    out[2] = cnt(['corpName', 'offices', 'officeNo', 'serviceKinds', 'officeAddress']);
    out[3] = cnt(['name', 'age', 'gender', 'serviceStart', 'insurer', 'addressKind', 'careLevel', 'dementia']) + (d.addressKind === 'other' && !has('addressOther') ? 1 : 0);
    out[4] = cnt(['occurDate', 'occurHour', 'place', 'kind', 'detail']) + oth('place') + oth('kind');
    var hosp = isOn(d, 'consult', 'visit') || isOn(d, 'consult', 'ambulance');
    out[5] = cnt(['response', 'consult']) + oth('consult') + (hosp ? cnt(['hospName', 'diagName']) : 0) + oth('diag') + (isOn(d, 'diag', 'fracture') && !has('fracturePart') ? 1 : 0);
    out[6] = cnt(['status', 'familyRel', 'familyDate', 'followup']) + oth('familyRel');
    out[7] = cnt(['cause']); out[8] = cnt(['prevention']); out[9] = 0;
    return out;
  }

  /* ═══════════ 紙（A4 縦・2ページ固定＋入りきらない欄の別紙） ═══════════
     寸法は様式の写真から取った 0.1mm 単位。表の列の線（左端からの位置）と行の高さ */
  var COLS = [0, 75, 305, 385, 581, 686, 806, 936, 1056, 1170, 1330, 1450, 1561, 1770];
  var ROWS1 = [85, 65, 66, 65, 65, 130, 65, 65, 65, 65, 65, 65, 65, 65, 196, 195, 277, 81, 274, 80, 65, 65, 129, 65];
  var ROWS2 = [213, 76, 76, 128, 85, 36, 417, 36, 418, 129];
  var TABLE_TOP1 = 268;              // 1ページ目の表の上端（題・注記・報告区分の下）
  var PAGE_W = 1900, PAGE_H = 2760;  // 紙の中（A4 の 210×297mm から余白 10mm を引き、高さは改ページの丸めに 1mm を残す）
  /* 様式の写真では、日付の行（死亡年月日・発生日時・家族等への報告年月日）の右の水色が表の外へ EXT だけはみ出している（発生日時の「分頃（24時間表記）」はそこまで続く）。
     その分も紙に入るよう、表の左端を決める */
  var EXT = 113;
  var TABLE_LEFT = Math.round((PAGE_W - COLS[COLS.length - 1] - EXT) / 2);
  /* 文字の大きさ（mm）。値の欄は収まらない時に段階で下げる（FIT_STEPS）。最小でも収まらない時は別紙 */
  var FS = { label: 2.3, small: 2.3, title: 3.5, choice: 2.9, value: 3.2, office: 1.9, kindBig: 3.4, long: 3.0 };
  var FIT_MIN = 2.0;
  function fitSteps(base) { if (!(base > FIT_MIN)) return [base]; var out = []; for (var v = base; v > FIT_MIN - 0.001; v = Math.round((v - 0.2) * 10) / 10) out.push(v); if (out[out.length - 1] > FIT_MIN) out.push(FIT_MIN); return out; }

  /* 紙の型の名前は ar- の接頭辞だけ（入力画面の .row などの汎用の型を紙に当てない）。'row ctr' → 'ar-row ar-ctr' */
  function pre(cls) { return str(cls).split(/\s+/).filter(Boolean).map(function (c) { return 'ar-' + c; }).join(' '); }
  function mm(v) { return (Math.round(v) / 10) + 'mm'; }
  function tops(rows, base) { var t = [base], y = base; rows.forEach(function (h) { y += h; t.push(y); }); return t; }

  /* 紙の上の選択肢（押すと丸が付く・印刷では文字の位置を動かさない楕円） */
  function optSpan(group, o, data, fs) {
    var on = isOn(data, group, o.id);
    var lines = str(o.label).split('\n').map(esc).join('<br>');
    return '<span class="ar-o' + (on ? ' ar-on' : '') + (/\n/.test(o.label) ? ' ar-two' : '') + (o.tight ? ' ar-tight' : '') + (o.pill || group === 'careLevel' ? ' ar-pill' : '') + (o.near ? ' ar-near' : '') + '" data-g="' + esc(group) + '" data-id="' + esc(o.id) +
      '" role="checkbox" aria-checked="' + on + '" aria-label="' + esc(OPTS[group].label + '：' + str(o.chip || o.label).replace(/\n/g, '')) + '" style="font-size:' + fs + 'mm">' + lines + '</span>';
  }
  /* 位置を決めた箱（表の左上から・0.1mm）。cls で中身の並べ方を決める */
  function box(x, y, w, h, html, cls, extra) {
    return '<div class="ar-b' + (cls ? ' ' + pre(cls) : '') + '" style="left:' + mm(x) + ';top:' + mm(y) + ';width:' + mm(w) + ';height:' + mm(h) + (extra ? ';' + extra : '') + '">' + html + '</div>';
  }
  /* 文字を収める欄（画面が実際の大きさを測って段階で縮め、最小でも収まらなければ別紙へ回す） */
  function fitText(key, text, base, cls, over) {
    /* 別紙へ回した欄も「別紙のとおり」が欄に入るまで縮める（狭い括弧の中でも閉じ括弧を押し出さない）。印 data-sheet は測り直しで別紙を取り消さないため */
    if (over && over[key]) return '<div class="ar-fit ' + pre(cls) + '" data-fit="' + esc(key) + '" data-sheet="1" data-fs="' + fitSteps(base).concat([1.8, 1.6]).join(',') + '" style="font-size:' + base + 'mm">別紙のとおり</div>';
    return '<div class="ar-fit ' + pre(cls) + '" data-fit="' + esc(key) + '" data-fs="' + fitSteps(base).join(',') + '" style="font-size:' + base + 'mm">' + esc(text) + '</div>';
  }
  /* 表の1つの枠（罫線と水色）。r: 行の番号・rs: 何行ぶん・c0/c1: 列の線の番号 */
  function cell(T, r, rs, c0, c1, blue, html, cls) {
    var x = COLS[c0], y = T[r], w = COLS[c1] - x, h = T[r + rs] - y;
    var bd = 'ar-c' + (blue ? ' ar-bl' : '') + (c0 === 0 ? ' ar-lft' : '') + (r === 0 ? ' ar-tp' : '') + (cls ? ' ' + pre(cls) : '');
    return '<div class="' + bd + '" style="left:' + mm(x) + ';top:' + mm(y) + ';width:' + mm(w) + ';height:' + mm(h) + '">' + (html || '') + '</div>';
  }
  /* 表の右の外へはみ出した水色（様式の写真のとおり・右の端に罫線なし）。上下の罫線は表の中と続ける */
  function ext(T, r, keepBorder) {
    var y = T[r], h = T[r + 1] - y;
    return '<div class="ar-c ar-bl ar-ext' + (keepBorder ? '' : ' ar-join') + '" style="left:' + mm(COLS[13]) + ';top:' + mm(y) + ';width:' + mm(EXT) + ';height:' + mm(h) + '"></div>';
  }
  function lab(t, cls) { return '<div class="ar-l' + (cls ? ' ' + pre(cls) : '') + '">' + str(t).split('\n').map(esc).join('<br>') + '</div>'; }
  function stack(t) { return '<div class="ar-l ar-stk">' + str(t).split('').map(esc).join('<br>') + '</div>'; }
  function val(t, cls, fs) { return '<div class="ar-v' + (cls ? ' ' + pre(cls) : '') + '" style="font-size:' + (fs || FS.value) + 'mm">' + esc(t) + '</div>'; }

  /* 日付の枠の並び（西暦｜値｜年｜値｜月｜値｜日）。cs は 8 本の列の線の番号 */
  function dateCells(T, r, cs, iso) {
    var p = ymd(iso), h = '';
    h += cell(T, r, 1, cs[0], cs[1], true, lab('西暦', 'ctr'));
    h += cell(T, r, 1, cs[1], cs[2], false, val(p.y, 'ctr'));
    h += cell(T, r, 1, cs[2], cs[3], true, lab('年', 'ctr'));
    h += cell(T, r, 1, cs[3], cs[4], false, val(p.m, 'ctr'));
    h += cell(T, r, 1, cs[4], cs[5], true, lab('月', 'ctr'));
    h += cell(T, r, 1, cs[5], cs[6], false, val(p.d, 'ctr'));
    h += cell(T, r, 1, cs[6], cs[7], true, lab('日', 'ctr'));
    return h;
  }
  /* 1行に並ぶ選択肢（y は行の中の中央・0.1mm）。その他（　）の括弧の中も入れる */
  function optLine(T, r, group, data, fs, lineYs, over) {
    var h = '', rowTop = T[r];
    OPTS[group].opts.forEach(function (o) {
      var yc = rowTop + (lineYs ? lineYs[o.line || 0] : (T[r + 1] - T[r]) / 2);
      var lh = /\n/.test(o.label) ? 76 : 50;
      if (o.other && o.close && !o.sub) {
        /* 「その他（　）」: 選択肢の文字・開きの括弧・中の欄・閉じの括弧を、閉じの括弧の位置まで1行に並べる */
        h += box(o.x, yc - lh / 2, o.close - o.x + 30, lh,
          optSpan(group, o, data, fs) + '<span class="ar-p" style="font-size:' + fs + 'mm">' + esc(o.open || '（') + '</span>' +
          fitText(o.other, data[o.other], fs, 'in', over) + '<span class="ar-p ar-cl" style="font-size:' + fs + 'mm">）</span>', 'row');
      } else if (o.c) {
        h += box(o.x - 150, yc - lh / 2, 300, lh, optSpan(group, o, data, fs), 'row ctr');
      } else {
        h += box(o.x, yc - lh / 2, 600, lh, optSpan(group, o, data, fs), 'row');
      }
    });
    return h;
  }

  function page1(m) {
    var d = m.data, f = m.fac, T = tops(ROWS1, 0), over = m.over || {}, h = '';
    var L = TABLE_LEFT;
    /* 題・注記・報告区分・提出日（表の外） */
    var head = '';
    head += box(L + 123, 0, 1500, 62, '<span class="ar-title">事故報告書　（事業者→' + (f.municipality ? esc(f.municipality) : '　　') + '）</span>', 'row');
    head += box(L + 83, 78, 1800, 40, '<span>※第１報<span class="ar-red">（電話での第一報を除く）</span>は、少なくとも1から6までについては可能な限り記載し、事故発生後速やかに、遅くとも５日以内を目安に提出すること</span>', 'row note');
    head += box(L + 83, 113, 1800, 40, '<span>※選択肢については該当する項目をチェックし、該当する項目が複数ある場合は全て選択すること</span>', 'row note');
    var rk = m.kind, no = m.no;
    var kOn = function (k) { return rk === k ? ' ar-on' : ''; };
    head += '<div class="ar-rk" style="left:' + mm(L + 75) + ';top:' + mm(183) + ';width:' + mm(1095) + ';height:' + mm(50) + '">' +
      '<div class="ar-rk-a" style="width:' + mm(731) + '"></div></div>';
    head += box(L + 313, 183, 200, 50, '<span class="ar-o' + kOn('first') + '" data-g="report" data-id="first" role="checkbox" aria-checked="' + (rk === 'first') + '" aria-label="報告区分：第1報" style="font-size:' + FS.choice + 'mm">第1報</span>', 'row');
    head += box(L + 596, 183, 200, 50, '<span class="ar-o' + kOn('nth') + '" data-g="report" data-id="nth" role="checkbox" aria-checked="' + (rk === 'nth') + '" aria-label="報告区分：第＿報" style="font-size:' + FS.choice + 'mm">第<span class="ar-u">' + (rk === 'nth' && no ? esc(no) : '') + '</span>報</span>', 'row');
    head += box(L + 819, 183, 364, 50, '<span class="ar-o' + kOn('final') + '" data-g="report" data-id="final" role="checkbox" aria-checked="' + (rk === 'final') + '" aria-label="報告区分：最終報告" style="font-size:' + FS.choice + 'mm">最終報告</span>', 'row ctr');
    head += box(L + 313, 236, 800, 28, '<span class="ar-red">※電話での第一報を除く</span>', 'row note');
    var sp = ymd(m.submit);
    head += box(L + 1180, 183, 583, 50, '<span class="ar-sub">提出日：西暦 ' + (sp.y ? esc(sp.y) : '<i>　　</i>') + ' 年 ' + (sp.m ? esc(sp.m) : '<i>　</i>') + ' 月 ' + (sp.d ? esc(sp.d) : '<i>　</i>') + ' 日</span>', 'row rgt');

    /* 表 */
    var t = '';
    /* 節の見出し（左の列） */
    t += cell(T, 0, 2, 0, 1, true, lab('1事故\n状況', 'sec1'));
    t += cell(T, 2, 4, 0, 1, true, stack('2事業所の概要'));
    t += cell(T, 6, 7, 0, 1, true, stack('3対象者'));
    t += cell(T, 13, 5, 0, 1, true, stack('4事故の概要'));
    t += cell(T, 18, 6, 0, 1, true, stack('5事故発生時の対応'));
    /* 欄の名前（2列目） */
    [[0, 1, '事故状況の程度'], [1, 1, '死亡に至った場合\n死亡年月日'], [2, 1, '法人名'], [3, 1, '事業所（施設）名'], [4, 1, 'サービス種別'], [5, 1, '所在地'],
     [6, 1, '氏名・年齢・性別'], [7, 1, 'サービス提供開始日'], [8, 1, '住所'], [9, 4, '身体状況'], [13, 1, '発生日時'], [14, 1, '発生場所'],
     [15, 1, '事故の種別'], [16, 1, '発生時状況、事故内容の詳細'], [17, 1, 'その他\n特記すべき事項'], [18, 1, '発生時の対応'], [19, 1, '受診方法'],
     [20, 1, '受診先'], [21, 1, '診断名'], [22, 1, '診断内容'], [23, 1, '検査、処置等の概要']].forEach(function (x) {
      t += cell(T, x[0], x[1], 1, 2, true, lab(x[2]));
    });
    /* 1 事故状況 */
    t += cell(T, 0, 1, 2, 13, false, '');
    t += optLine(T, 0, 'severity', d, FS.choice, null, over);
    t += dateCells(T, 1, [2, 3, 4, 5, 6, 7, 8, 9], d.deathDate);
    t += cell(T, 1, 1, 9, 13, true, '');
    t += ext(T, 1, true);
    /* 2 事業所の概要 */
    t += cell(T, 2, 1, 2, 13, false, '');
    t += box(305, T[2], 1465, T[3] - T[2], fitText('corpName', d.corpName, 3.1, 'one', over), 'pad');
    t += cell(T, 3, 1, 2, 9, false, '');
    var names = officeLabels(d, f);
    var parts = [];
    OFFICE_KINDS.forEach(function (k, i) {
      var nm = trim(names[i]); if (!nm) return;
      var on = d.offices.indexOf(k) >= 0;
      /* 様式の写真: 1つ目の名前の後は空き、2つ目と3つ目の間は「・」。丸が隣の名前に掛からないよう、名前の左右に丸の張り出しより広い間を取る */
      if (parts.length === 1) parts.push('<span class="ar-gap"></span>');
      else if (parts.length > 1) parts.push('<span class="ar-dot">・</span>');
      parts.push('<span class="ar-o' + (on ? ' ar-on' : '') + '" data-g="offices" data-id="' + esc(k) + '" role="checkbox" aria-checked="' + on + '" aria-label="事業所：' + esc(nm) + '">' + esc(nm) + '</span>');
    });
    t += box(349, T[3], 1170 - 349 - 10, T[4] - T[3], over.offices ? '<div class="ar-fit ar-one" data-fit="offices" data-sheet="1" data-fs="2.3" style="font-size:2.3mm">別紙のとおり</div>'
      : '<div class="ar-fit ar-offs" data-fit="offices" data-fs="1.9,1.8,1.7,1.6,1.5" data-wrap="1" style="font-size:' + FS.office + 'mm">' + parts.join('') + '</div>', 'pad');
    t += cell(T, 3, 1, 9, 10, true, lab('事業所番号'));
    t += cell(T, 3, 1, 10, 13, false, '');
    t += box(1330, T[3], 440, T[4] - T[3], fitText('officeNo', d.officeNo, FS.value, 'one ctr', over), 'pad');
    t += cell(T, 4, 1, 2, 13, false, '');
    OPTS.serviceKinds.opts.forEach(function (o, i) {
      t += box(o.x, T[4] + 8, 200, 50, optSpan('serviceKinds', o, d, FS.kindBig), 'row');
      if (i < 2) t += box(o.x + 94, T[4] + 8, 53, 50, '<span style="font-size:' + FS.kindBig + 'mm">・</span>', 'row ctr');
    });
    t += cell(T, 5, 1, 2, 13, false, '');
    t += box(305, T[5], 1465, T[6] - T[5], fitText('officeAddress', d.officeAddress, 3.4, 'ctr mid', over), 'pad');
    /* 3 対象者 */
    t += cell(T, 6, 1, 2, 3, true, lab('氏名', 'ctr'));
    t += cell(T, 6, 1, 3, 6, false, '');
    t += box(385, T[6], 421, T[7] - T[6], fitText('name', d.name, FS.value, 'one ctr', over), 'pad');
    t += cell(T, 6, 1, 6, 7, true, lab('年齢', 'ctr'));
    t += cell(T, 6, 1, 7, 9, false, val(d.age, 'ctr'));
    t += cell(T, 6, 1, 9, 10, true, lab('性別：', 'ctr'));
    t += cell(T, 6, 1, 10, 13, false, '');
    t += optLine(T, 6, 'gender', d, 3.0, null, over);
    t += dateCells(T, 7, [2, 3, 4, 5, 6, 7, 8, 9], d.serviceStart);
    t += cell(T, 7, 1, 9, 10, true, lab('保険者', 'ctr'));
    t += cell(T, 7, 1, 10, 13, false, '');
    t += box(1330, T[7], 440, T[8] - T[7], fitText('insurer', d.insurer, 3.3, 'one ctr', over), 'pad');
    t += cell(T, 8, 1, 2, 13, false, '');
    t += optLine(T, 8, 'addressKind', d, 3.0, null, over);
    t += cell(T, 9, 2, 2, 5, true, lab('要介護度', 'ctr'));
    t += cell(T, 9, 1, 5, 13, false, '');
    t += cell(T, 10, 1, 5, 13, false, '');
    t += optLine(T, 10, 'careLevel', d, 2.75, null, over);
    t += cell(T, 11, 2, 2, 5, true, lab('認知症高齢者\n日常生活自立度', 'ctr'));
    t += cell(T, 11, 1, 5, 13, false, '');
    t += cell(T, 12, 1, 5, 13, false, '');
    t += optLine(T, 12, 'dementia', d, 2.8, null, over);
    /* 4 事故の概要 */
    t += dateCells(T, 13, [2, 3, 4, 5, 6, 7, 8, 9], d.occurDate);
    t += cell(T, 13, 1, 9, 10, false, val(d.occurHour, 'ctr'));
    t += cell(T, 13, 1, 10, 11, true, lab('時', 'ctr'));
    t += cell(T, 13, 1, 11, 12, false, val(d.occurMin, 'ctr'));
    t += cell(T, 13, 1, 12, 13, true, '', 'nor');
    t += ext(T, 13, false);
    t += box(COLS[12], T[13], COLS[13] + EXT - COLS[12], T[14] - T[13], lab('分頃（24時間表記）', 'nw'), '');
    t += cell(T, 14, 1, 2, 13, false, '');
    t += optLine(T, 14, 'place', d, 3.25, [32, 98, 163], over);
    t += cell(T, 15, 1, 2, 13, false, '');
    t += optLine(T, 15, 'kind', d, 3.25, [32, 97, 161], over);
    t += cell(T, 16, 1, 2, 13, false, fitText('detail', d.detail, FS.long, 'long', over));
    t += cell(T, 17, 1, 2, 13, false, fitText('special', d.special, FS.long, 'long', over));
    /* 5 事故発生時の対応 */
    t += cell(T, 18, 1, 2, 13, false, fitText('response', d.response, FS.long, 'long', over));
    t += cell(T, 19, 1, 2, 13, false, '');
    t += optLine(T, 19, 'consult', d, 3.2, null, over);
    t += cell(T, 20, 1, 2, 4, true, lab('医療機関名', 'ctr'));
    t += cell(T, 20, 1, 4, 8, false, '');
    t += box(581, T[20], 475, T[21] - T[20], fitText('hospName', d.hospName, 3.3, 'one ctr', over), 'pad');
    t += cell(T, 20, 1, 8, 10, true, lab('連絡先（電話番号）', 'ctr'));
    t += cell(T, 20, 1, 10, 13, false, '');
    t += box(1330, T[20], 440, T[21] - T[20], fitText('hospTel', d.hospTel, 3.3, 'one ctr', over), 'pad');
    t += cell(T, 21, 1, 2, 13, false, '');
    t += box(305, T[21], 1465, T[22] - T[21], fitText('diagName', d.diagName, 3.3, 'one ctr', over), 'pad');
    t += cell(T, 22, 1, 2, 13, false, '');
    t += optLine(T, 22, 'diag', d, 3.25, [33, 96], over);
    t += cell(T, 23, 1, 2, 13, false, fitText('treatment', d.treatment, FS.long, 'long', over));
    h += head + '<div class="ar-tbl" style="left:' + mm(L) + ';top:' + mm(TABLE_TOP1) + ';width:' + mm(COLS[13]) + ';height:' + mm(T[T.length - 1]) + '">' + t + '</div>';
    return '<section class="ar-page" data-page="1">' + h + '</section>';
  }

  function page2(m) {
    var d = m.data, T = tops(ROWS2, 0), over = m.over || {}, t = '';
    t += cell(T, 0, 5, 0, 1, true, stack('6事故発生後の状況'));
    [[0, 1, '利用者の状況'], [1, 2, '家族等への報告'], [3, 1, '連絡した関係機関\n(連絡した場合のみ)'], [4, 1, '本人、家族、関係先等\nへの追加対応予定']].forEach(function (x) {
      t += cell(T, x[0], x[1], 1, 2, true, lab(x[2]));
    });
    t += cell(T, 0, 1, 2, 13, false, fitText('status', d.status, FS.long, 'long', over));
    t += cell(T, 1, 1, 2, 4, true, lab('報告した家族等の\n続柄', 'ctr'));
    t += cell(T, 1, 1, 4, 13, false, '');
    t += optLine(T, 1, 'familyRel', d, 3.35, null, over);
    t += cell(T, 2, 1, 2, 4, true, lab('報告年月日', 'ctr'));
    t += dateCells(T, 2, [4, 5, 6, 7, 8, 9, 10, 11], d.familyDate);
    t += cell(T, 2, 1, 11, 13, true, '');
    t += ext(T, 2, true);
    t += cell(T, 3, 1, 2, 13, false, '');
    OPTS.agencies.opts.forEach(function (o) {
      t += box(o.x, T[3] + 31 - 25, 500, 50, optSpan('agencies', o, d, 3.35), 'row');
      t += box(o.x, T[3] + 95 - 25, o.close - o.x + 30, 50, '<span class="ar-p" style="font-size:3.35mm">' + esc(o.sub) + '（</span>' +
        fitText(o.other, d[o.other], 3.35, 'in', over) + '<span class="ar-p ar-cl" style="font-size:3.35mm">）</span>', 'row');
    });
    t += cell(T, 4, 1, 2, 13, false, fitText('followup', d.followup, FS.long, 'long', over));
    t += cell(T, 5, 2, 0, 3, true, lab('7 事故の原因分析\n（本人要因、職員要因、環境要因の分析）', 'wide'));
    t += cell(T, 5, 1, 3, 13, false, lab('（できるだけ具体的に記載すること）', 'hint'));
    t += cell(T, 6, 1, 3, 13, false, fitText('cause', d.cause, FS.long, 'long', over));
    t += cell(T, 7, 2, 0, 3, true, lab('8 再発防止策\n（手順変更、環境変更、その他の対応、\n再発防止策の評価時期および結果等）', 'wide'));
    t += cell(T, 7, 1, 3, 13, false, lab('（できるだけ具体的に記載すること）', 'hint'));
    t += cell(T, 8, 1, 3, 13, false, fitText('prevention', d.prevention, FS.long, 'long', over));
    t += cell(T, 9, 1, 0, 3, true, lab('9 その他\n特記すべき事項', 'wide'));
    t += cell(T, 9, 1, 3, 13, false, fitText('note', d.note, FS.long, 'long', over));
    return '<section class="ar-page" data-page="2"><div class="ar-tbl" style="left:' + mm(TABLE_LEFT) + ';top:0;width:' + mm(COLS[13]) + ';height:' + mm(T[T.length - 1]) + '">' + t + '</div></section>';
  }

  /* 別紙に出す欄（最小の大きさでも枠に収まらなかった欄の鍵の一覧から。並びは様式の順） */
  function sheetItems(data, overKeys, fac) {
    var d = normData(data), set = {}, out = [];
    (Array.isArray(overKeys) ? overKeys : Object.keys(overKeys || {})).forEach(function (k) { set[k] = 1; });
    /* 事業所（施設）名の行が最小の大きさで2行に折っても入らない時は、名前を全部並べ、選んだ物に「（選択）」を付ける */
    if (set.offices) {
      var names = officeLabels(d, fac);
      var lines = [];
      OFFICE_KINDS.forEach(function (k, i) { var nm = trim(names[i]); if (nm) lines.push(nm + (d.offices.indexOf(k) >= 0 ? '（選択）' : '')); });
      if (lines.length) out.push({ key: 'offices', label: '事業所（施設）名', text: lines.join('\n') });
    }
    return out.concat(TEXT.filter(function (t) { return set[t[0]] && trim(d[t[0]]) !== ''; }).map(function (t) { return { key: t[0], label: t[2], text: d[t[0]] }; }));
  }
  function sheetPage(m) {
    var items = sheetItems(m.data, m.over || {}, m.fac);
    if (!items.length) return '';
    var who = [trim(m.data.name) ? '対象者：' + m.data.name : '', isIso(m.data.occurDate) ? '発生日：' + jpDate(m.data.occurDate) : '', kindLabel(m.kind, m.no)].filter(Boolean).join('　');
    return '<section class="ar-sheet2"><h2 class="ar-s-h">別紙</h2><p class="ar-s-w">' + esc(who) + '</p>' +
      items.map(function (it) { return '<div class="ar-s-i"><div class="ar-s-l">' + esc(it.label) + '</div><div class="ar-s-t">' + esc(it.text) + '</div></div>'; }).join('') + '</section>';
  }
  /* 紙の全体。m = { data, kind, no, submit, fac（facOf の形か施設情報そのもの）, over（別紙へ回す欄の鍵: 真） } */
  function paperHtml(m) {
    var x = { data: normData(m && m.data), kind: m && m.kind, no: m && m.no, submit: m && m.submit,
      fac: asFac(m && m.fac), over: (m && m.over) || {} };
    return '<div class="ar-paper">' + page1(x) + page2(x) + sheetPage(x) + '</div>';
  }

  /* ═══════════ 画面の決まり ═══════════ */
  /* 入居者の検索（氏名・ふりがな・居室・番号）。退居の方は出さない。空の時は全員（居室の順） */
  function norm(s) {
    return str(s).replace(/[\s　]/g, '').replace(/[ァ-ン]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0x60); })
      .replace(/[Ａ-Ｚａ-ｚ０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).toLowerCase();
  }
  function roomKey(r) { var m = /\d+/.exec(str(r && r.room)); return m ? ('000000' + m[0]).slice(-6) : '999999'; }
  function searchResidents(roster, q) {
    var list = (Array.isArray(roster) ? roster : []).filter(function (r) { return r && r.id != null && r.active !== false; });
    var k = norm(q);
    if (k) list = list.filter(function (r) {
      return norm(r.name).indexOf(k) >= 0 || norm(r.kana).indexOf(k) >= 0 || norm(r.room).indexOf(k) >= 0 || norm(r.id) === k;
    });
    return list.sort(function (a, b) { var x = roomKey(a), y = roomKey(b); return x < y ? -1 : (x > y ? 1 : (str(a.kana) < str(b.kana) ? -1 : 1)); });
  }
  /* 医療機関の候補（過去の報告の名前と電話・acc_list の hospitals）。名前が重なるものは1つ */
  function hospitalChoices(list) {
    var out = [], seen = {};
    (Array.isArray(list) ? list : []).forEach(function (h) { var n = trim(h && h.name); if (!n || seen[n]) return; seen[n] = 1; out.push({ name: n, tel: trim(h.tel) }); });
    return out;
  }
  /* ═══════════ 控えのファイル（.txt）から欄へ入れる（2026-12-05 本人指示「進めて」・文と位置は仮置き） ═══════════
     録音から作った控え（事務所の Mac の道具が作る・リポジトリの外）の「◆欄名：本文」を、文字の欄だけに振り分ける。
     ・入れるのは IMPORT_KEYS の欄だけ。氏名・事業所・法人など「入居者マスタ・施設情報から入る欄」と選択肢は入れない（人が押す）
     ・「◆発生日時：2026-12-04 18:05」は 発生日・時・分 に分ける。読めない日付・時刻は入れずに知らせる（推測で埋めない）
     ・上限の字数を超える欄は切り詰めずに入れない（知らせる）。知らない欄名・最初の印より前の文も捨てずに返して知らせる
     ・外部の AI へは送らない（この部品は計算だけ・通信しない）
     戻り値 {fields:{鍵:値}, found:[鍵], unknown:[欄名], preamble:'…', warns:['…']} */
  var IMPORT_KEYS = ['occurDate', 'occurHour', 'occurMin', 'detail', 'special', 'response', 'hospName', 'diagName', 'treatment',
    'status', 'followup', 'cause', 'prevention', 'note'];
  var IMPORT_ALIASES = {
    '発生日時': '@occur', '発生の日時': '@occur', '事故の内容': 'detail', '何が起きたか': 'detail', 'その場の対応': 'response',
    '本人要因、職員要因、環境要因の分析': 'cause', '再発防止の案': 'prevention',
    '手順変更、環境変更、その他の対応、再発防止策の評価時期および結果等': 'prevention', '特記すべき事項': 'note',
    '受診先の医療機関名': 'hospName', 'ご家族への連絡': 'followup'
  };
  var IMPORT_MAX = 40000;
  function impLabel(s) { return half(str(s)).replace(/[\s　（）()「」【】*_]/g, ''); }
  var IMPORT_BY = Object.create(null);
  IMPORT_KEYS.forEach(function (k) { IMPORT_BY[impLabel(TEXT_LABEL[k])] = k; });
  Object.keys(IMPORT_ALIASES).forEach(function (a) { IMPORT_BY[impLabel(a)] = IMPORT_ALIASES[a]; });
  /* 「その他特記すべき事項」は欄が2つある（4 の special と 9 の note）。紙の上の位置の名前で分ける */
  IMPORT_BY[impLabel('その他 特記すべき事項')] = 'special';
  /* ◆ は欄の始まり。◇ は箇条書きにも使う記号なので「◇欄名：」の欄名が知っている欄の時だけ欄の始まりとみなす（反証レビュー 2026-12-05） */
  function impMark(line, diamond) {
    var t = str(line).replace(/^[\s#>*\-+_]+/, '');
    if (/^◆/.test(t)) return t.slice(1);
    var q = /^◇([^：:\n]{1,40})[：:]/.exec(t);
    return q && (diamond || IMPORT_BY[impLabel(q[1])]) ? t.slice(1) : null;
  }
  /* 「発生日時」の本文を 発生日・時・分 に分ける（反証レビュー・差分審査 2026-12-05）。
     ・日付は行の頭の「年・月・日」だけを読み、日付が読めない時は時刻も入れない（別の日に時刻だけが付かないように）
     ・時刻は1行目だけから読み、決まった形（曜日のかっこ・午前/午後・時:分[:秒]・時分・時半・頃・後ろの am/pm）だけを受ける。
       それ以外の文字が1字でも残れば、12時間ずれうるので時刻を入れずに知らせる（語を並べて止めるのでなく、形を決めて受ける）
     ・午前12時・午後12時は読みが割れるので入れない。am/pm の 12 も同じ */
  var WD_EN = /^(mon|monday|tue|tues|tuesday|wed|wednesday|thu|thur|thurs|thursday|fri|friday|sat|saturday|sun|sunday|hol|holiday)\.?$/i;
  function wdParen(s) {
    var parts = trim(s).split(/\s*[・,\/]\s*/);
    return parts.length > 0 && parts.every(function (w) { return /^[日月火水木金土祝]曜?日?$/.test(w) || WD_EN.test(w); });
  }
  function parseOccur(body) {
    var h = half(trim(body)), r = { date: '', hour: null, min: null, warn: '' };
    var m = /^(\d{4})[ \t　]*[-\/.年][ \t　]*(\d{1,2})[ \t　]*[-\/.月][ \t　]*(\d{1,2})(?!\d)[ \t　]*日?/.exec(h);
    var d = m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
    if (!m || !isIso(d)) { r.warn = '発生日時の日付が読めないため、発生日と時刻は入れていません（' + trim(body).slice(0, 20) + '）'; return r; }
    r.date = d;
    var bad = '発生日時の時刻が読めないため、時刻は入れていません';
    var ls = h.slice(m[0].length).split('\n'), line = trim(ls[0].replace(/．/g, '.').replace(/　/g, ' '));
    /* 2行目から後に字がある時は、時刻を入れずに知らせ、その文は残りの文へ回す（黙って捨てない・審査 2026-12-05） */
    r.extra = trim(ls.slice(1).join('\n'));
    if (r.extra) { r.warn = '発生日時の欄に2行目から後の文があるため、時刻は入れていません（この欄の文は下に出しています）'; return r; }
    var wq = /^[(（]([^)）]{1,20})[)）]/.exec(line);
    if (wq && wdParen(wq[1])) line = trim(line.slice(wq[0].length));
    line = line.replace(/^[,、T]\s*/, '');
    if (!line) return r;
    /* 時刻だけをかっこで包んだ形（「（18時ごろ）」）は外す。かっこの後ろに字が続く時は外さない */
    var pq = /^[(（]([^)）]*)[)）]$/.exec(line);
    if (pq) line = trim(pq[1]);
    line = line.replace(/([ap])\s*\.?\s*m\.?$/i, function (x, c) { return ' ' + c.toLowerCase() + 'm'; });
    var t = /^(午前|午後)?\s*(\d{1,2})\s*(?:[:：]\s*(\d{2})(?:\s*[:：]\s*\d{2})?|時\s*(?:(半)|(\d{1,2})\s*分)?)\s*(?:頃|ごろ)?\s*(am|pm)?$/.exec(line);
    if (!t || (t[1] && t[6])) { r.warn = bad; return r; }
    var hh = +t[2], mm = t[4] ? 30 : (t[3] != null ? +t[3] : (t[5] != null ? +t[5] : 0)), ap = t[1] || t[6] || '';
    if (ap && (hh > 12 || hh === 12)) { r.warn = bad; return r; }
    if (ap === '午後' || ap === 'pm') hh += 12;
    if (hh > 23 || mm > 59) { r.warn = bad; return r; }
    r.hour = String(hh); r.min = String(mm);
    return r;
  }
  function parseImport(text) {
    var out = { fields: {}, found: [], unknown: [], preamble: '', warns: [] };
    var src = str(text).replace(/^﻿/, '').replace(/\r\n?/g, '\n');
    if (src.length > IMPORT_MAX) { out.warns.push('ファイルが大きすぎます。1通の報告の控えを選んでください'); return out; }
    var cur = null, buf = [], pre = [], seen = Object.create(null), dateClash = false, timeClash = false, occBadDate = false, occBadTime = false;
    /* 「◆発生日時」と「◆発生の時・分」で時刻が食い違う時は、時刻を入れずに知らせる */
    function putTime(k, v) {
      if (Object.prototype.hasOwnProperty.call(out.fields, k)) { if (out.fields[k] !== v) timeClash = true; return; }
      out.fields[k] = v; out.found.push(k);
    }
    /* 「◆発生日」と「◆発生日時」で日付が食い違う時は、どちらも入れずに知らせる（後の方が黙って勝たないように） */
    function putDate(v) {
      if (dateClash) return;
      if (out.fields.occurDate && out.fields.occurDate !== v) {
        dateClash = true; delete out.fields.occurDate; out.found = out.found.filter(function (k) { return k !== 'occurDate'; });
        out.warns.push('発生日が2か所で食い違うため、発生日と時刻は入れていません');
        return;
      }
      if (!out.fields.occurDate) { out.fields.occurDate = v; out.found.push('occurDate'); }
    }
    function flush() {
      if (cur === null) return;
      var body = buf.join('\n').replace(/^\n+|\n+$/g, '');
      var key = IMPORT_BY[impLabel(cur)];
      /* 欄が全部は入らなかった時は、その欄の元の文を丸ごと残りの文に出す（黙って消さない・審査 2026-12-05） */
      var keepRest = function () { out.unknown.push(cur + (body ? '：' + body : '')); };
      /* 日時の欄（発生日時・発生日・時・分）が2回ある時は後の方も読み、食い違えば入れずに知らせる（先の方が黙って勝たないように） */
      var occKey = key === '@occur' || key === 'occurDate' || key === 'occurHour' || key === 'occurMin';
      if (!key || (seen[key] && !occKey)) { out.unknown.push(cur + (body ? '：' + body : '')); }
      else {
        seen[key] = 1;
        if (key === '@occur' || key === 'occurDate') {
          var oc = parseOccur(body);
          if (oc.warn) out.warns.push(key === 'occurDate' && !oc.date ? '発生日が読めないため、発生日と時刻は入れていません' : oc.warn);
          if (!oc.date) occBadDate = true; else if (oc.warn) occBadTime = true;
          if (oc.warn) keepRest();
          if (oc.date) putDate(oc.date);
          if (oc.date && oc.hour !== null) { putTime('occurHour', oc.hour); putTime('occurMin', oc.min); }
        } else if (key === 'occurHour' || key === 'occurMin') {
          var n = half(trim(body)).replace(/[時分頃]/g, ''), lim = key === 'occurHour' ? 23 : 59;
          if (/^\d{1,2}$/.test(n) && +n <= lim) putTime(key, String(+n)); else { out.warns.push(TEXT_LABEL[key] + 'が読めないため、入れていません'); keepRest(); }
        } else if (body.length > TEXT_MAX[key]) {
          out.warns.push('「' + TEXT_LABEL[key] + '」が ' + body.length + ' 字あり、上限の ' + TEXT_MAX[key] + ' 字を超えるため入れていません。控えを短くしてから開き直してください');
          keepRest();
        } else if (body) { out.fields[key] = body; out.found.push(key); }
      }
    }
    /* ◇ で欄を書いた控え（知っている欄名の ◇ の行がある）では、知らない欄名の ◇ の行も欄の始まりとして残りの文へ回す */
    var lines = src.split('\n'), diamond = lines.some(function (l) { var q = /^[\s#>*\-+_]*◇([^：:\n]{1,40})[：:]/.exec(l); return !!(q && IMPORT_BY[impLabel(q[1])]); });
    lines.forEach(function (line) {
      var m = impMark(line, diamond);
      if (m !== null) {
        flush();
        var p = /^(.*?)[：:](.*)$/.exec(m);
        cur = trim(p ? p[1] : m); buf = p && trim(p[2]) ? [trim(p[2])] : [];
        return;
      }
      if (cur === null) pre.push(line); else buf.push(line);
    });
    flush();
    out.preamble = pre.join('\n').replace(/^\s+|\s+$/g, '');
    if (timeClash && !dateClash) out.warns.push('発生の時刻が2か所で食い違うため、時刻は入れていません');
    if (occBadDate) { delete out.fields.occurDate; out.found = out.found.filter(function (k) { return k !== 'occurDate'; }); }
    if (dateClash || timeClash || occBadDate || occBadTime) { delete out.fields.occurHour; delete out.fields.occurMin; out.found = out.found.filter(function (k) { return k !== 'occurHour' && k !== 'occurMin'; }); }
    if (!out.found.length && !out.warns.length && !out.unknown.length) out.warns.push('「◆欄名：」の印のある欄が見つかりません。仕上げ番の控えのファイルを選んでください');
    if (out.unknown.length) out.warns.push('入れる欄の無い文が ' + out.unknown.length + ' か所あります（下に出しています。必要なら手で写してください）');
    return out;
  }
  /* 控えから発生日が入るのに時・分がそろって入らない時、今の報告に時刻があれば時・分を空にする組を返す
     （前の報告の時刻が別の日に黙って残らないように・空にする欄は上書きの確かめに出る・審査 2026-12-05）。
     戻り値 {fields: 入れる組（元は変えない）, cleared: 空にしたか} */
  function importTimeReset(data, fields) {
    var f = {}, d = data || {}, has = function (k) { return Object.prototype.hasOwnProperty.call(fields || {}, k); };
    Object.keys(fields || {}).forEach(function (k) { f[k] = fields[k]; });
    if (!has('occurDate')) return { fields: f, cleared: false };
    var cleared = false;
    ['occurHour', 'occurMin'].forEach(function (k) { if (!has(k) && trim(d[k]) !== '') { f[k] = ''; cleared = true; } });
    return { fields: f, cleared: cleared };
  }
  /* 入れると上書きになる欄（今の報告に文字が入っている欄）の名前 */
  function importOverwrites(data, fields) {
    var d = data || {};
    return Object.keys(fields || {}).filter(function (k) { return trim(d[k]) !== '' && trim(d[k]) !== trim(fields[k]); })
      .map(function (k) { return TEXT_LABEL[k]; });
  }
  function applyImport(data, fields) {
    var d = JSON.parse(JSON.stringify(data || {}));
    IMPORT_KEYS.forEach(function (k) { if (Object.prototype.hasOwnProperty.call(fields || {}, k)) d[k] = str(fields[k]).slice(0, TEXT_MAX[k]); });
    return d;
  }

  /* ═══════════ 提出の期限の見張りと月ごとの集計（2026-12-06・本人指示・数え方は仮置き） ═══════════
     ★氏名・利用者番号は見張りの一覧（画面だけ）にしか出さない。メニューの控え（menuDue）と集計（monthStats・statsHtml）には
       氏名・番号・居室・自由記述（その他（　）の中・長文の欄）を入れない。集計に出すのは選択肢の名前と件数だけ */

  /* 日付の文字だけで数える（時差に左右されない・Date.UTC） */
  function addDays(iso, n) {
    if (!isIso(iso) || typeof n !== 'number' || !isFinite(n) || Math.floor(n) !== n) return '';
    var p = iso.split('-'), d = new Date(Date.UTC(+p[0], +p[1] - 1, +p[2] + n));
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
  }
  /* a から b までの日数（b − a）。どちらかが日付でなければ null */
  function daysBetween(a, b) {
    if (!isIso(a) || !isIso(b)) return null;
    var p = a.split('-'), q = b.split('-');
    return Math.round((Date.UTC(+q[0], +q[1] - 1, +q[2]) - Date.UTC(+p[0], +p[1] - 1, +p[2])) / 86400000);
  }
  /* 'YYYY-MM' の月を n か月ずらす（読めなければ空） */
  function isYm(ym) { return /^\d{4}-(0[1-9]|1[0-2])$/.test(str(ym)); }
  function addMonths(ym, n) {
    if (!isYm(ym) || typeof n !== 'number' || Math.floor(n) !== n) return '';
    var y = +ym.slice(0, 4), m = +ym.slice(5, 7) - 1 + n;
    y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
    return y >= 1000 && y <= 9999 ? y + '-' + ('0' + (m + 1)).slice(-2) : '';
  }

  /* 施設情報の accidentReport.deadlines（事故報告の提出の期限・2026-12-06）を確かめる。
     { firstDays: 1〜30 の整数（必須）, firstNote: 1〜80字（任意）, finalDays: 1〜365 の整数（任意）, finalNote: 1〜80字（任意）,
       sourceUrl: https:// で始まる 300字まで・空白 < > " ' { } と制御文字なし（必須）, checkedOn: 'YYYY-MM-DD' の正しい日付（必須） }
     知らない鍵・崩れた必須の項目があれば丸ごと捨てる（dl:null）。任意の項目だけが崩れていればその項目だけ捨てる。
     返すのは { dl, bad:[{ where, why }]（値そのものは入れない） }。deadlines が無ければ { dl:null, bad:[] }。
     日の数え方（仮置き）: 発生日を数えず、発生日の翌日から数えて n 日目が期限＝期限日は 発生日 + n 日。
     ★貼る前の確かめ（check/facility-secret-check.mjs）はこの関数をそのまま使う */
  var DL_KEYS = ['firstDays', 'firstNote', 'finalDays', 'finalNote', 'sourceUrl', 'checkedOn'];
  var DL_NOTE_BAD = /[\u0000-\u001f\u007f-\u009f\u2028\u2029<>{}]/;
  function deadlinesOf(ar) {
    var out = { dl: null, bad: [] };
    if (!ar || typeof ar !== 'object' || Array.isArray(ar) || !Object.prototype.hasOwnProperty.call(ar, 'deadlines') || ar.deadlines === undefined) return out;
    var v = ar.deadlines, W = 'accidentReport.deadlines';
    if (!v || typeof v !== 'object' || Array.isArray(v)) { out.bad.push({ where: W, why: '{ } のかたまりではありません' }); return out; }
    var broken = false;
    Object.keys(v).forEach(function (k) {
      /* 知らない鍵の名前は理由に出さない（値と鍵を取り違えた時に、公開の記録へ中身が出ないように） */
      if (DL_KEYS.indexOf(k) < 0) { broken = true; out.bad.push({ where: W, why: '知らない項目があります（書けるのは ' + DL_KEYS.join('・') + ' だけ）' }); }
    });
    var intIn = function (x, lo, hi) { return typeof x === 'number' && isFinite(x) && Math.floor(x) === x && x >= lo && x <= hi; };
    var has = function (k) { return Object.prototype.hasOwnProperty.call(v, k) && v[k] !== undefined && v[k] !== null && !(typeof v[k] === 'string' && trim(v[k]) === ''); };
    if (!intIn(v.firstDays, 1, 30)) { broken = true; out.bad.push({ where: W + '.firstDays', why: '1〜30 の整数で書いてください（必須）' }); }
    var url = typeof v.sourceUrl === 'string' ? v.sourceUrl : '';
    if (!(url.indexOf('https://') === 0 && url.length > 8 && url.length <= 300 && !/[\s<>"'{}\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(url))) {
      broken = true; out.bad.push({ where: W + '.sourceUrl', why: 'https:// で始まる 300字までの URL で書いてください（空白・< > " \' { } は使えません・必須）' });
    }
    if (!(typeof v.checkedOn === 'string' && isIso(v.checkedOn))) { broken = true; out.bad.push({ where: W + '.checkedOn', why: 'YYYY-MM-DD の正しい日付で書いてください（必須）' }); }
    var note = function (k) {
      if (!has(k)) return '';
      var x = v[k], t = typeof x === 'string' ? trim(x) : '', n = Array.from ? Array.from(t).length : t.length;
      if (typeof x !== 'string' || DL_NOTE_BAD.test(x) || n < 1 || n > 80) { out.bad.push({ where: W + '.' + k, why: '1〜80字で書いてください（改行・制御文字・< > { } は使えません・この項目だけ使いません）' }); return ''; }
      return t;
    };
    var firstNote = note('firstNote'), finalNote = note('finalNote'), finalDays = null;
    if (has('finalDays')) {
      if (intIn(v.finalDays, 1, 365)) finalDays = v.finalDays;
      else out.bad.push({ where: W + '.finalDays', why: '1〜365 の整数で書いてください（この項目だけ使いません）' });
    }
    if (broken) return out;
    out.dl = { firstDays: v.firstDays, firstNote: firstNote, finalDays: finalDays, finalNote: finalNote, sourceUrl: url, checkedOn: v.checkedOn };
    return out;
  }

  /* 表 acc_reports の軽い行（data は kind・place・careLevel・occurHour・sent の5つだけ・取り消した行も cancelled_at つきで含む）を、1つの事故＝1つの鎖にまとめる。
     prev_id をたどって根でまとめる（prev_id が無い・行に無い・輪になった時はそこで止める。輪は輪の中のいちばん小さい id を根にして1つにまとめる）。
     つなぐ時は取り消した行も使う（途中の報告を取り消しても鎖が割れない）。数える・見張る・latest を選ぶ・出したかを決める時は取り消していない行だけを使い、
     取り消していない行が1つも無い鎖は捨てる。
     鎖: { rootId, resident_id, resident_name, occurred_on, latest, firstDone, finalDone, rowIds, recur }
       latest … 取り消していない行で final ＞ nth（番号の大きい方）＞ first の順、同じなら updated_at の新しい方
       occurred_on … latest の行の値（正しい日付でなければ、取り消していない行のいちばん古い報告の値）（仮置き）
       出した … 印 sent が真で、提出日が正しい日付かつ今日以前（保存しただけでは出していない・印の無い前の報告も出していない扱い）
       firstDone … 出した行がどの区分でも1つあれば真（第n報・最終報告を出していれば第1報も済み・仮置き）
       finalDone … 出した最終報告がある
       recur … 再発（仮置き）: 同じ方の鎖を（発生日・発生の時（無ければ99）・根の id）の順に並べ、自分より前の鎖で、
               発生日が自分の発生日の365日前以後のものがあれば真。発生日の無い鎖は偽で、ほかの鎖の判定にも使わない
       recurSame … 同じ種類の再発（2026-12-07・仮置き）: recur の条件に加えて、その前の鎖と事故の種別（latest の kind）が1つ以上重なる。
               「その他」「不明」は中身が分からないので重なりに数えない。種別が空の鎖は偽
       city … 市への報告が要る理由（cityNeed の語・取り消していない報告をまとめる・2026-12-13）。空なら決まった語に当たらない
       measures … 最終報告で決めた再発防止策（2026-12-07）: latest が最終報告の時だけ、その報告の策（normMeasures）。ほかは空。
               写した続報の策と二重に数えないよう、鎖のいちばん新しい最終報告の策だけを使う */
  function kindRank(r) { return r.report_kind === 'final' ? 3 : (r.report_kind === 'nth' ? 2 : 1); }
  function newerRow(a, b) {   /* a の方が「新しい」（latest に向く）なら真 */
    var ka = kindRank(a), kb = kindRank(b);
    if (ka !== kb) return ka > kb;
    var na = Number(a.report_no) || 0, nb = Number(b.report_no) || 0;
    if (na !== nb) return na > nb;
    return str(a.updated_at) > str(b.updated_at);
  }
  function isCancelled(r) { return r.cancelled_at != null && str(r.cancelled_at) !== ''; }
  function isSent(r) { return r.sent === true || !!(r.data && typeof r.data === 'object' && r.data.sent === true); }
  /* 出した日（2026-12-16）: 出した日の記録（sentOn）があればそれ、無い前の報告だけ提出日 */
  function sentDateOf(r) {
    var v = r.sentOn !== undefined ? r.sentOn : (r.data && typeof r.data === 'object' ? r.data.sentOn : undefined);
    if (typeof v === 'string' && isIso(v)) return v;
    return isIso(r.submit_date) ? r.submit_date : '';
  }
  /* 同じ種類の比べに使う種別（その他・不明を除く） */
  function sameKinds(v) { return idsIn(v, 'kind').filter(function (k) { return k !== 'other' && k !== 'unknown'; }); }
  function hourKey(c) { var h = hourOf(c.latest && c.latest.occurHour); return h === null ? 99 : h; }
  function chainsOf(rows, today) {
    var by = {}, order = [];
    (Array.isArray(rows) ? rows : []).forEach(function (r) {
      if (!r || typeof r !== 'object' || r.id == null || str(r.id) === '') return;
      var id = str(r.id);
      if (by[id]) return;
      by[id] = r; order.push(id);
    });
    var rootOf = {};
    function findRoot(id) {
      if (rootOf[id]) return rootOf[id];
      var path = [id], seen = {}; seen[id] = 0;
      var curId = id, root = id;
      for (;;) {
        var p = by[curId] && by[curId].prev_id != null ? str(by[curId].prev_id) : '';
        if (!p || !by[p]) { root = curId; break; }
        if (Object.prototype.hasOwnProperty.call(seen, p)) {
          var ring = path.slice(seen[p]); root = ring.slice().sort()[0]; break;
        }
        if (rootOf[p]) { root = rootOf[p]; break; }
        seen[p] = path.length; path.push(p); curId = p;
      }
      path.forEach(function (x) { rootOf[x] = root; });
      return root;
    }
    var groups = {}, roots = [];
    order.forEach(function (id) {
      var rt = findRoot(id);
      if (!groups[rt]) { groups[rt] = []; roots.push(rt); }
      groups[rt].push(by[id]);
    });
    var td = isIso(today) ? today : '';
    var done = function (r) { var sd = sentDateOf(r); return isSent(r) && sd !== '' && td !== '' && sd <= td; };
    /* いちばん早く出した日（出した報告の中で）。無ければ空 */
    var firstOn = function (list) { var o = ''; list.forEach(function (r) { if (!done(r)) return; var sd = sentDateOf(r); if (!o || sd < o) o = sd; }); return o; };
    var out = [];
    roots.forEach(function (rt) {
      var rs = groups[rt].filter(function (r) { return !isCancelled(r); });
      if (!rs.length) return;
      var latest = rs[0], oldest = rs[0];
      rs.forEach(function (r) { if (newerRow(r, latest)) latest = r; if (newerRow(oldest, r)) oldest = r; });
      var occ = isIso(latest.occurred_on) ? latest.occurred_on : (isIso(oldest.occurred_on) ? oldest.occurred_on : '');
      out.push({
        rootId: rt, resident_id: str(oldest.resident_id || latest.resident_id), resident_name: str(latest.resident_name || oldest.resident_name), occurred_on: occ, latest: latest,
        firstDone: rs.some(done),
        finalDone: rs.some(function (r) { return kindRank(r) === 3 && done(r); }),
        /* 第1報を出した日（どの区分でも最初に出した日）と最終報告を出した日（2026-12-16・出し遅れの数え） */
        firstSentOn: firstOn(rs), finalSentOn: firstOn(rs.filter(function (r) { return kindRank(r) === 3; })),
        rowIds: rs.map(function (r) { return str(r.id); }),
        recur: false, recurSame: false,
        /* 市への報告が要るか（2026-12-13）: 取り消していない報告のどれかが決まった語に当たれば真（理由は重ねない） */
        city: rs.reduce(function (a, r) { cityNeed(r.data && typeof r.data === 'object' ? r.data : r).reasons.forEach(function (x) { if (a.indexOf(x) < 0) a.push(x); }); return a; }, []),
        measures: latest.report_kind === 'final' ? normMeasures(latest.measures !== undefined ? latest.measures : (latest.data && latest.data.measures)) : []
      });
    });
    /* 再発の判定は全部の鎖から（集計の月の外の鎖も見る）。鎖を作る時に1回だけ作る */
    var sorted = out.filter(function (c) { return isIso(c.occurred_on); }).sort(function (a, b) {
      if (a.occurred_on !== b.occurred_on) return a.occurred_on < b.occurred_on ? -1 : 1;
      if (hourKey(a) !== hourKey(b)) return hourKey(a) - hourKey(b);
      return a.rootId < b.rootId ? -1 : (a.rootId > b.rootId ? 1 : 0);
    });
    sorted.forEach(function (c, i) {
      var lo = addDays(c.occurred_on, -365), hit = false, same = false, my = sameKinds(c.latest && c.latest.kind);
      if (c.resident_id) for (var j = 0; j < i; j++) {
        var p = sorted[j];
        if (p.resident_id !== c.resident_id || p.occurred_on < lo) continue;
        hit = true;
        var pk = sameKinds(p.latest && p.latest.kind);
        if (my.some(function (k) { return pk.indexOf(k) >= 0; })) same = true;
      }
      c.recur = hit; c.recurSame = same;
    });
    out.sort(function (a, b) { return a.occurred_on !== b.occurred_on ? (a.occurred_on < b.occurred_on ? 1 : -1) : (a.rootId < b.rootId ? -1 : (a.rootId > b.rootId ? 1 : 0)); });
    return out;
  }
  /* 提出の期限の見張り（画面の一覧）。dl が無ければ空。最終報告を出していない鎖ごとに、第1報がまだなら第1報の期限、
     出していれば最終報告の期限（日数が施設情報に無ければ期限なし＝まだの件数だけ）。発生日の正しくない鎖は
     { due:null, days:null, noDate:true }（期限を数えられない）で出す。並びは期限の早い順・期限なし・発生日なしの順 */
  function watchList(chains, dl, today) {
    if (!dl || !isIso(today)) return [];
    var out = [];
    (Array.isArray(chains) ? chains : []).forEach(function (c) {
      if (!c || c.finalDone) return;
      var stage, due;
      if (!isIso(c.occurred_on)) {
        out.push({ rootId: c.rootId, latestId: c.latest ? str(c.latest.id) : c.rootId, resident_id: c.resident_id, resident_name: c.resident_name,
          occurred_on: '', stage: c.firstDone ? 'final' : 'first', due: null, days: null, noDate: true, city: Array.isArray(c.city) && c.city.length > 0 });
        return;
      }
      if (!c.firstDone) { stage = 'first'; due = addDays(c.occurred_on, dl.firstDays); }
      else if (dl.finalDays) { stage = 'final'; due = addDays(c.occurred_on, dl.finalDays); }
      else { stage = 'final'; due = null; }
      out.push({ rootId: c.rootId, latestId: c.latest ? str(c.latest.id) : c.rootId, resident_id: c.resident_id, resident_name: c.resident_name,
        occurred_on: c.occurred_on, stage: stage, due: due || null, days: due ? daysBetween(today, due) : null, city: Array.isArray(c.city) && c.city.length > 0 });
    });
    out.sort(function (a, b) {
      if (!!a.noDate !== !!b.noDate) return a.noDate ? 1 : -1;
      if (a.due !== b.due) { if (a.due === null) return 1; if (b.due === null) return -1; return a.due < b.due ? -1 : 1; }
      if (a.occurred_on !== b.occurred_on) return a.occurred_on < b.occurred_on ? -1 : 1;
      return a.rootId < b.rootId ? -1 : (a.rootId > b.rootId ? 1 : 0);
    });
    return out;
  }
  /* 日付を n か月ずらす（同じ日・その日が無い月は月末・reviewDueOf と同じ決まり）。読めなければ空 */
  function addMonthsDay(iso, n) {
    if (!isIso(iso) || typeof n !== 'number' || Math.floor(n) !== n) return '';
    var ym = addMonths(iso.slice(0, 7), n);
    if (!ym) return '';
    var last = new Date(Date.UTC(+ym.slice(0, 4), +ym.slice(5, 7), 0)).getUTCDate();
    return ym + '-' + ('0' + Math.min(+iso.slice(8, 10), last)).slice(-2);
  }
  /* 再発防止策の効き目（2026-12-18・本人指示・数え方は仮置き）。策ごとに、始めた日（実施した日・今日以前）から3か月（後の期間＝始めた日〜3か月後の前日）の
     「同じ方の同じ種類の事故」の件数を、すぐ前の3か月（前の期間＝3か月前の日〜始めた日の前日）と比べる。
       同じ方 … 鎖の resident_id が同じ／同じ種類 … 事故の種別（その他・不明を除く＝sameKinds）が1つ以上重なる（recurSame と同じ見方・期間は365日でなく前後3か月）
       策を決めた事故そのもの … 前の期間に1件として数える（日付が前の期間の外でも・策を決めた理由の事故のため）
       比べ … 後 < 前＝減った（down）・後 = 前＝変わらない（same）・後 > 前＝増えた（up）
       まだ（wait）… 後の期間がまだ終わっていない（今日が3か月後の日より前）。比べない
       数えられない（na）… 方の番号が無い・策を決めた事故の種別がその他・不明・空だけ
       読み切れていない（unread）… 報告書が上限に当たり（opts.cap）、読んだいちばん古い発生日が前の期間の始まり以後
     ヒヤリハットは入居者の番号を持たないので数えない（同じ方のヒヤリは分からない）。
     見直す（review）… 減らなかった策（same・up）で、判定の日（3か月後の日）以後・今日以前に見直した日が入っていないもの。
     返す: 策ごとの { rootId, latestId, resident_id, resident_name, idx, text, owner, kinds, start, from, judgeOn, before, after, state, review }
     （氏名・策の文・担当は画面の一覧にだけ使い、控え・集計・紙には入れない） */
  var EFFECT_MONTHS = 3;
  function measureEffect(chains, today, opts) {
    if (!isIso(today)) return [];
    var cs = (Array.isArray(chains) ? chains : []).filter(function (c) { return c && typeof c === 'object'; });
    var cap = !!(opts && typeof opts.cap === 'number' && opts.cap > 0), oldest = '';
    cs.forEach(function (c) { if (isIso(c.occurred_on) && (!oldest || c.occurred_on < oldest)) oldest = c.occurred_on; });
    var out = [];
    cs.forEach(function (c) {
      if (!Array.isArray(c.measures) || !c.measures.length) return;
      var my = sameKinds(c.latest && c.latest.kind);
      c.measures.forEach(function (raw, i) {
        var m = normMeasure(raw);
        if (!(isIso(m.doneOn) && m.doneOn <= today)) return;
        var start = m.doneOn, from = addMonthsDay(start, -EFFECT_MONTHS), judgeOn = addMonthsDay(start, EFFECT_MONTHS);
        var o = { rootId: c.rootId, latestId: c.latest ? str(c.latest.id) : c.rootId, resident_id: c.resident_id, resident_name: c.resident_name,
          idx: i, text: m.text, owner: m.owner, kinds: my.slice(), start: start, from: from, judgeOn: judgeOn, before: null, after: null, state: '', review: false };
        /* まだ3か月たっていない策は、数えられるかより先に「まだ」にする（期間のまとめの数えられない策に入れない・反証レビュー 2026-12-18） */
        if (!from || !judgeOn) { o.state = 'na'; out.push(o); return; }
        if (today < judgeOn) { o.state = 'wait'; out.push(o); return; }
        if (!c.resident_id || !my.length) { o.state = 'na'; out.push(o); return; }
        if (cap && (!oldest || oldest >= from)) { o.state = 'unread'; out.push(o); return; }
        /* 策を決めた事故は、始めた日より前なら前の3か月に（日付が前の3か月の外でも）、始めた日以後で判定の日より前なら後の3か月に数える
           （前から続けている策を新しい事故の最終報告に書いた時、効かなかった策を「減った」にしない・反証レビュー 2026-12-18） */
        var oc = c.occurred_on, before = 0, after = 0;
        /* 決めた事故が判定の日以後に起きた策（前からずっと続けている策）は、この3か月の比べに当たらないので数えられないにする（0件→0件を「変わらない」にしない・反証レビュー 2026-12-18） */
        if (isIso(oc) && oc >= judgeOn) { o.state = 'na'; out.push(o); return; }
        if (!isIso(oc) || oc < start) before = 1; else after = 1;
        cs.forEach(function (p) {
          if (p === c || p.rootId === c.rootId || p.resident_id !== c.resident_id || !isIso(p.occurred_on)) return;
          var pk = sameKinds(p.latest && p.latest.kind);
          if (!my.some(function (k) { return pk.indexOf(k) >= 0; })) return;
          if (p.occurred_on >= from && p.occurred_on < start) before++;
          else if (p.occurred_on >= start && p.occurred_on < judgeOn) after++;
        });
        o.before = before; o.after = after;
        o.state = after < before ? 'down' : (after === before ? 'same' : 'up');
        var rv = m.effOn;
        o.review = o.state !== 'down' && !(isIso(rv) && rv >= judgeOn && rv <= today);
        out.push(o);
      });
    });
    out.sort(function (a, b) {
      if (a.judgeOn !== b.judgeOn) return a.judgeOn < b.judgeOn ? 1 : -1;
      if (a.rootId !== b.rootId) return a.rootId < b.rootId ? -1 : 1;
      return a.idx - b.idx;
    });
    return out;
  }
  var EFFECT_LABEL = { down: '減った', same: '変わらない', up: '増えた', wait: 'まだ（3か月たっていない）', na: '数えられない', unread: '読み切れていない' };
  function daysText(days) {
    if (typeof days !== 'number' || !isFinite(days)) return '';
    if (days < 0) return (-days) + '日過ぎ';
    if (days === 0) return '今日まで';
    return 'あと' + days + '日';
  }
  /* 再発防止策の見張り（画面の一覧・2026-12-07）。期限切れ（over）と見直しの時期（review）の策を、日付の早い順に。
     施設情報の提出の期限（deadlines）には関わらない。画面に出す策の文と担当は、この一覧（画面だけ）にしか使わない */
  function measureWatch(chains, today) {
    if (!isIso(today)) return [];
    var out = [];
    (Array.isArray(chains) ? chains : []).forEach(function (c) {
      if (!c || !Array.isArray(c.measures)) return;
      c.measures.forEach(function (m, i) {
        var st = measureState(m, today);
        if (st.state !== 'over' && st.state !== 'review') return;
        out.push({ rootId: c.rootId, latestId: c.latest ? str(c.latest.id) : c.rootId, resident_id: c.resident_id, resident_name: c.resident_name,
          idx: i, text: m.text, owner: m.owner, state: st.state, date: st.date, days: daysBetween(today, st.date) });
      });
    });
    out.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      if (a.rootId !== b.rootId) return a.rootId < b.rootId ? -1 : 1;
      return a.idx - b.idx;
    });
    return out;
  }
  /* メニューのタイルの札の控え（acc_menu_due）。期限の日付と期限なしの件数だけ（氏名・番号・発生日は入れない）。
     {"v":1,"at":今日,"acc":true,"due":[期限の日付・早い順・500件まで],"open":期限を数えられない件数（最終報告の日数が無い・発生日が無い）}
     chains を渡した時だけ、再発防止策の日付を足す（2026-12-07）: "mDue":[実施していない策の期限・早い順・500件まで],
     "mRev":[実施済みで見直していない策の見直しの日・早い順・500件まで]。メニューが今日の日付で数え直す（策の文・担当は入れない）
     "c1":[市への報告が要る事故（決まった語・cityNeed）の第1報の期限・早い順・500件まで・due の内数]（2026-12-13）。メニューは管理者にだけ赤の札で出す */
  /* 市への報告の出し遅れ（2026-12-16・本人指示・数え方は仮置き）。市への報告が要る事故（鎖の city）で発生日がある時だけ数える。
     第1報: 期限＝発生日＋firstDays。出した日が期限より後なら遅れ、まだ出しておらず今日が期限より後なら遅れ（期限の日ちょうどは遅れでない）。
     最終報告: finalDays がある時だけ同じ数え方。無ければ null（数えない）。
     返す: null（要らない事故・発生日が無い・期限が無い）か { firstDue, finalDue, firstLate, finalLate, firstOver, finalOver, late }
       firstOver/finalOver … まだ出しておらず今日が期限より後（いま出し遅れている＝メニューの赤の札）
       late … 第1報か最終報告のどちらかが遅れた（出した後に遅れと分かった分も含む＝期間のまとめの「出し遅れ」） */
  function cityLate(c, dl, today) {
    if (!c || !dl || !isIso(today) || !Array.isArray(c.city) || !c.city.length || !isIso(c.occurred_on)) return null;
    var f = addDays(c.occurred_on, dl.firstDays), fn = dl.finalDays ? addDays(c.occurred_on, dl.finalDays) : null;
    var lateOf = function (due, on) { return on ? on > due : today > due; };
    var o = { firstDue: f, finalDue: fn, firstOver: !c.firstSentOn && today > f, finalOver: !!fn && !c.finalSentOn && today > fn,
      firstLate: lateOf(f, c.firstSentOn || ''), finalLate: fn ? lateOf(fn, c.finalSentOn || '') : null };
    o.late = o.firstLate || o.finalLate === true;
    return o;
  }
  var MENU_DUE_KEY = 'acc_menu_due';
  function menuDue(items, today, chains, dl, opts) {
    if (!isIso(today) || !Array.isArray(items)) return null;
    var due = [], open = 0;
    items.forEach(function (x) { if (!x) return; if (isIso(x.due)) due.push(x.due); else if (x.due == null) open++; });
    due.sort();
    var o = { v: 1, at: today, acc: true, due: due.slice(0, 500), open: open };
    /* 市への報告が要る事故の第1報の期限（2026-12-13・管理者の赤の札）。due の内数（第1報を出していない・発生日がある事故だけ） */
    var c1 = [];
    items.forEach(function (x) { if (x && x.city === true && x.stage === 'first' && isIso(x.due)) c1.push(x.due); });
    c1.sort(); o.c1 = c1.slice(0, 500);
    /* 市への報告が要る事故で最終報告を出していない事故の最終報告の期限（2026-12-16・管理者の赤の札「最終報告 期限切れ」）。
       施設情報に最終報告の日数がある時だけ（第1報を出していない事故も入れる）。due の内数ではない */
    if (dl && dl.finalDays && Array.isArray(chains)) {
      var c2 = [];
      chains.forEach(function (c) { var L = cityLate(c, dl, today); if (L && L.finalDue && !c.finalSentOn) c2.push(L.finalDue); });
      c2.sort(); o.c2 = c2.slice(0, 500);
    }
    if (Array.isArray(chains)) {
      var md = [], mr = [];
      chains.forEach(function (c) {
        if (!c || !Array.isArray(c.measures)) return;
        c.measures.forEach(function (m) {
          var st = measureState(m, today);
          if (st.state === 'over' || st.state === 'open') md.push(st.date);
          else if (st.state === 'review' || st.state === 'wait') mr.push(st.reviewDue);
        });
      });
      md.sort(); mr.sort();
      o.mDue = md.slice(0, 500); o.mRev = mr.slice(0, 500);
      /* 見直す策（2026-12-18）: 減らなかった策の判定の日（3か月後の日）だけ・早い順・500件まで。メニューは管理者にだけ「見直す策n」を出す。
         上限に当たった時（opts.cap）は読み切れていない策を入れない＝少なめに数える */
      var me = [];
      measureEffect(chains, today, opts).forEach(function (x) { if (x.review) me.push(x.judgeOn); });
      me.sort(); o.mEff = me.slice(0, 500);
    }
    return JSON.stringify(o);
  }
  /* 控えに書く物があるか（提出の期限・期限を数えられない件数・策の日付のどれか）。無ければ画面は控えを消す */
  function menuDueHas(v) {
    var o; try { o = JSON.parse(v); } catch (e) { return false; }
    return !!(o && ((o.due && o.due.length) || o.open > 0 || (o.mDue && o.mDue.length) || (o.mRev && o.mRev.length) || (o.mEff && o.mEff.length)));
  }

  /* 月ごとの集計（委員会の資料）。鎖の latest の kind・place・careLevel・occurHour と鎖の発生日で数える（続報は1件にまとめる）。
     列: cur（その月）・prev（前の月）・y12（その月を含む12か月）。発生日の無い鎖は数えず notes.noDate に件数。
     再発は chainsOf が鎖に持たせた recur を使う。opts.cap（数）があれば、読んだ行が上限に当たった注記を notes.cap に持つ */
  var BANDS = ['0〜2時台', '3〜5時台', '6〜8時台', '9〜11時台', '12〜14時台', '15〜17時台', '18〜20時台', '21〜23時台'];
  function hourOf(v) { var s = trim(v); if (!/^\d{1,2}$/.test(s)) return null; var h = +s; return h >= 0 && h <= 23 ? h : null; }
  function idsIn(v, group) { var ids = optIds(group); return (Array.isArray(v) ? v : []).filter(function (x, i, a) { return ids.indexOf(x) >= 0 && a.indexOf(x) === i; }); }
  /* 再発防止策の実施の数え（月ごとの集計と期間のまとめで同じ定義・2026-12-07 の数え方を 2026-12-09 に1か所へ寄せた）。
     策を期限の月で数える。期限の来た策＝期限が今日より前か実施済みの策（今日以後が期限で実施していない策は、まだ数えない）。
     実施＝実施した日が今日以前（measureState の done）。期限までに＝実施した日が期限以前。率は 実施 ÷ 期限の来た策（分母0は null＝「—」）。
     colsOf(期限の月 'YYYY-MM') が数える列の名前の並びを返す。期限の無い策は noDue に数える */
  function measureTally(cs, td, keys, colsOf) {
    var M = {};
    keys.forEach(function (k) { M[k] = { due: 0, done: 0, ontime: 0 }; });
    M.noDue = 0;
    (Array.isArray(cs) ? cs : []).forEach(function (c) {
      (c && Array.isArray(c.measures) ? c.measures : []).forEach(function (m) {
        var x = normMeasure(m);
        if (!isIso(x.due)) { M.noDue++; return; }
        var done = isIso(x.doneOn) && x.doneOn <= td;
        if (!(done || x.due < td)) return;
        colsOf(x.due.slice(0, 7)).forEach(function (k) { M[k].due++; if (done) { M[k].done++; if (x.doneOn <= x.due) M[k].ontime++; } });
      });
    });
    keys.forEach(function (k) { M[k].rate = M[k].due ? Math.round(M[k].done * 1000 / M[k].due) / 10 : null; });
    return M;
  }
  function monthStats(chains, ym, opts) {
    if (!isYm(ym)) return null;
    var prev = addMonths(ym, -1), from = addMonths(ym, -11);
    var cs = (Array.isArray(chains) ? chains : []).filter(function (c) { return c && typeof c === 'object'; });
    var noDate = 0;
    var dated = cs.filter(function (c) { if (isIso(c.occurred_on)) return true; noDate++; return false; });
    var cap = opts && typeof opts.cap === 'number' && opts.cap > 0 ? Math.floor(opts.cap) : 0;
    var mk = function (label) { return { label: label, cur: 0, prev: 0, y12: 0 }; };
    var total = { cur: 0, prev: 0, y12: 0 };
    var optRows = function (group) { return OPTS[group].opts.map(function (o) { return mk(str(o.label).replace(/\n/g, '')); }).concat([mk('未記入')]); };
    var G = [
      { key: 'kind', label: '事故の種別', multi: true, rows: optRows('kind') },
      { key: 'band', label: '時間帯', multi: false, rows: BANDS.map(mk).concat([mk('未記入')]) },
      { key: 'place', label: '発生場所', multi: true, rows: optRows('place') },
      { key: 'careLevel', label: '要介護度', multi: false, rows: optRows('careLevel') },
      { key: 'recur', label: '再発の有無', multi: false, rows: [mk('再発（同じ方の前の事故から1年以内）'), mk('初回（1年以内に前の事故なし）')] },
      { key: 'recurSame', label: '同じ方の同じ種類の再発', multi: false, rows: [mk('同じ種類の再発（同じ方・同じ事故の種別・1年以内）'), mk('そのほか')] }
    ];
    dated.forEach(function (c) {
      var m = c.occurred_on.slice(0, 7), cols = [];
      if (m === ym) cols.push('cur');
      if (m === prev) cols.push('prev');
      if (m >= from && m <= ym) cols.push('y12');
      if (!cols.length) return;
      var L = c.latest || {};
      var add = function (row) { cols.forEach(function (k) { row[k]++; }); };
      cols.forEach(function (k) { total[k]++; });
      ['kind', 'place'].forEach(function (g) {
        var gi = g === 'kind' ? 0 : 2, ids = idsIn(L[g], g), all = optIds(g);
        if (!ids.length) add(G[gi].rows[all.length]); else ids.forEach(function (id) { add(G[gi].rows[all.indexOf(id)]); });
      });
      var h = hourOf(L.occurHour);
      add(G[1].rows[h === null ? BANDS.length : Math.floor(h / 3)]);
      var cl = optIds('careLevel'), ci = cl.indexOf(trim(L.careLevel));
      add(G[3].rows[ci < 0 ? cl.length : ci]);
      add(G[4].rows[c.recur === true ? 0 : 1]);
      add(G[5].rows[c.recurSame === true ? 0 : 1]);
    });
    /* 再発防止策の実施率（2026-12-07・仮置き）: 鎖の最終報告の策を、期限の月で数える（事故の発生月ではない）。
       期限の来た策＝期限が列の月にあり、期限が今日より前か実施済みの策（今日以後が期限で実施していない策は、まだ数えない）。
       実施＝実施した日が今日以前（measureState の done）。期限までに＝実施した日が期限以前。率は 実施 ÷ 期限の来た策（分母0は null＝「—」） */
    var td = opts && isIso(opts.today) ? opts.today : '';
    var M = td ? measureTally(cs, td, ['cur', 'prev', 'y12'], function (dm) {
      var cols = [];
      if (dm === ym) cols.push('cur');
      if (dm === prev) cols.push('prev');
      if (dm >= from && dm <= ym) cols.push('y12');
      return cols;
    }) : null;
    var hy = null;
    if (opts && opts.hy) hy = opts.hy.state === 'ok' ? hyStats(cs, opts.hy, ym, prev, from, total) : { state: (opts.hy.state === 'none' || opts.hy.state === 'loading' || opts.hy.state === 'field') ? opts.hy.state : 'ng' };
    return { ym: ym, prevYm: prev, fromYm: from, total: total, groups: G, measures: M, hy: hy, notes: { noDate: noDate, cap: cap } };
  }
  function ymText(ym) { return isYm(ym) ? (+ym.slice(0, 4)) + '年' + (+ym.slice(5, 7)) + '月' : ''; }
  /* 集計の HTML（画面と紙で同じ・型の名前は as-）。値は全部 esc */
  function statsHtml(st) {
    if (!st || !isYm(st.ym)) return '<p class="as-none">集計する月を選んでください。</p>';
    var n = function (v) { var x = Number(v) || 0; return '<td class="as-n' + (x ? '' : ' as-z') + '">' + esc(x) + '</td>'; };
    var head = '<thead><tr><th scope="col" class="as-l">項目</th><th scope="col" class="as-n">今月</th><th scope="col" class="as-n">前月</th><th scope="col" class="as-n">直近12か月</th></tr></thead>';
    var h = '<div class="as-root">' +
      '<h2 class="as-title">' + esc('事故の集計　' + ymText(st.ym)) + '</h2>' +
      '<p class="as-period">' + esc('今月＝' + ymText(st.ym) + '・前月＝' + ymText(st.prevYm) + '・直近12か月＝' + ymText(st.fromYm) + '〜' + ymText(st.ym)) + '</p>' +
      '<table class="as-t as-sum">' + head + '<tbody><tr><th scope="row" class="as-l">事故の件数</th>' + n(st.total.cur) + n(st.total.prev) + n(st.total.y12) + '</tr></tbody></table>' +
      '<div class="as-grid">';
    st.groups.forEach(function (g) {
      h += '<table class="as-t"><caption class="as-cap">' + esc(g.label) + (g.multi ? '<span class="as-multi">（複数選んだ時はそれぞれに数える）</span>' : '') + '</caption>' + head + '<tbody>' +
        g.rows.map(function (r) { return '<tr><th scope="row" class="as-l">' + esc(r.label) + '</th>' + n(r.cur) + n(r.prev) + n(r.y12) + '</tr>'; }).join('') + '</tbody></table>';
    });
    if (st.measures) {
      var M = st.measures, rt = function (r) { return '<td class="as-n' + (r == null ? ' as-z' : '') + '">' + esc(r == null ? '—' : r + '%') + '</td>'; };
      h += '<table class="as-t as-meas"><caption class="as-cap">再発防止策の実施<span class="as-multi">（最終報告で決めた策を、期限の月で数える）</span></caption>' + head + '<tbody>' +
        '<tr><th scope="row" class="as-l">期限の来た策</th>' + n(M.cur.due) + n(M.prev.due) + n(M.y12.due) + '</tr>' +
        '<tr><th scope="row" class="as-l">実施した策</th>' + n(M.cur.done) + n(M.prev.done) + n(M.y12.done) + '</tr>' +
        '<tr><th scope="row" class="as-l">うち期限までに実施</th>' + n(M.cur.ontime) + n(M.prev.ontime) + n(M.y12.ontime) + '</tr>' +
        '<tr><th scope="row" class="as-l">策の実施率</th>' + rt(M.cur.rate) + rt(M.prev.rate) + rt(M.y12.rate) + '</tr>' +
        '</tbody></table>';
    }
    /* 事故の注記は事故の表のすぐ後（紙では1枚目）に置き、ヒヤリの節はその後（紙では2枚目の頭から）に置く（2026-12-08） */
    h += '</div>' + '<ul class="as-notes">' +
      '<li>事故の件数は続報・最終報告をまとめて1件と数えます。</li>' +
      '<li>複数選んだ項目はそれぞれに数えるため、合計が件数と合わないことがあります。</li>' +
      '<li>再発の数え方：同じ方の前の事故から1年以内（仮の決まり）。同じ種類の再発は、そのうち事故の種別が1つ以上同じもの（「その他」「不明」は同じ種類に数えない）。</li>' +
      (st.measures ? '<li>策の実施率：期限がその月にあり、期限を過ぎたか実施した策のうち、実施した日が入っている策の割合（期限がまだ来ていない策は数えない・期限の無い策は数えない）。</li>' : '') +
      (st.notes && st.notes.noDate > 0 ? '<li>' + esc('発生日の無い報告書 ' + st.notes.noDate + '件は数えていません。') + '</li>' : '') +
      (st.notes && st.notes.cap > 0 ? '<li class="as-cap-note">' + esc('報告書が多いため、新しい方から' + st.notes.cap + '件だけを数えています（それより古い分は数えていません）。') + '</li>' : '') +
      '</ul>' + hyStatsHtml(st) + '</div>';
    return h;
  }

  /* ═══════════ 期間のまとめ（委員会の資料・A4 1〜2枚・2026-12-09 本人指示・期間の単位・既定・文と位置は仮置き） ═══════════
     選んだ期間（開始月〜終了月・PERIOD_MAX か月まで）と、すぐ前の同じ長さの期間（前の期間）を並べ、
     事故とヒヤリ（事務所が確かめた分）の件数・種類・時間帯・発生場所と、再発防止策の実施率を比べる。
     ★出すのは選択肢の名前と件数だけ。氏名・利用者番号・居室・自由記述（その他（　）の中・長文の欄・策の文・担当・ヒヤリの文・書いた人）は出さない。
     ★読んでいない月を含む列は件数・増減を「—」にする（0件と見せない）: ヒヤリは opts.hy.from より前、事故は上限に当たった時の
       いちばん古い発生日より前 */
  var PERIOD_MAX = 12;
  function monthsSpan(a, b) { return isYm(a) && isYm(b) ? (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7)) + 1 : 0; }
  function periodOf(fromYm, toYm) {
    var n = monthsSpan(fromYm, toYm);
    if (!(n >= 1 && n <= PERIOD_MAX)) return null;
    var pt = addMonths(fromYm, -1), pf = addMonths(fromYm, -n);
    if (!pt || !pf) return null;
    return { from: fromYm, to: toYm, months: n, prevFrom: pf, prevTo: pt };
  }
  function periodStats(chains, fromYm, toYm, opts) {
    var P = periodOf(fromYm, toYm);
    if (!P) return null;
    var colOf = function (ym) { return ym >= P.from && ym <= P.to ? 'cur' : (ym >= P.prevFrom && ym <= P.prevTo ? 'prev' : ''); };
    var cs = (Array.isArray(chains) ? chains : []).filter(function (c) { return c && typeof c === 'object'; });
    var noDate = 0, oldest = '';
    var dated = cs.filter(function (c) { if (isIso(c.occurred_on)) { if (!oldest || c.occurred_on < oldest) oldest = c.occurred_on; return true; } noDate++; return false; });
    var cap = opts && typeof opts.cap === 'number' && opts.cap > 0 ? Math.floor(opts.cap) : 0;
    var td = opts && isIso(opts.today) ? opts.today : '';
    /* 事故の読んでいない列: 上限に当たった時だけ、いちばん古い発生日より前に始まる期間は数え切れていない */
    var accUnread = { cur: !!(cap && (!oldest || oldest >= P.from + '-01')), prev: !!(cap && (!oldest || oldest >= P.prevFrom + '-01')) };   /* 境目の日は途中で切れているかもしれないので読めていない側に倒す */
    var mk = function (label) { return { label: label, acc: { cur: 0, prev: 0 }, hy: { cur: 0, prev: 0 } }; };
    var optRows = function (group) { return OPTS[group].opts.map(function (o) { return mk(str(o.label).replace(/\n/g, '')); }).concat([mk('未記入')]); };
    var G = [
      { key: 'kind', label: '事故の種別', multi: true, rows: optRows('kind') },
      { key: 'band', label: '時間帯', multi: false, rows: BANDS.map(mk).concat([mk('時刻不明')]) },
      { key: 'place', label: '発生場所', multi: true, rows: optRows('place') }
    ];
    var total = { acc: { cur: 0, prev: 0 }, hy: { cur: 0, prev: 0 }, hyOpen: { cur: 0, prev: 0 } };
    var tally = function (src, k, kind, place, hour) {
      var add = function (row) { row[src][k]++; };
      [[0, 'kind', kind], [2, 'place', place]].forEach(function (x) {
        var ids = idsIn(x[2], x[1]), all = optIds(x[1]), rows = G[x[0]].rows;
        if (!ids.length) add(rows[all.length]); else ids.forEach(function (id) { add(rows[all.indexOf(id)]); });
      });
      add(G[1].rows[hour === null || hour === undefined ? BANDS.length : Math.floor(hour / 3)]);
    };
    dated.forEach(function (c) {
      var k = colOf(c.occurred_on.slice(0, 7));
      if (!k) return;
      var L = c.latest || {};
      total.acc[k]++;
      tally('acc', k, L.kind, L.place, hourOf(L.occurHour));
    });
    /* ヒヤリ（事務所が確かめた分だけ数え、確かめ待ちは件数だけ） */
    var hyState = null, hyUnread = { cur: false, prev: false }, hyFromD = '';
    if (opts && opts.hy) {
      var hs = opts.hy.state;
      hyState = hs === 'ok' ? 'ok' : ((hs === 'none' || hs === 'loading' || hs === 'field') ? hs : 'ng');
      if (hyState === 'ok') {
        hyFromD = isIso(opts.hy.from) ? opts.hy.from : '';
        hyUnread = { cur: !!(hyFromD && hyFromD > P.from + '-01'), prev: !!(hyFromD && hyFromD > P.prevFrom + '-01') };
        hyRows(opts.hy.rows).forEach(function (r) {
          var k = colOf(r.d.slice(0, 7));
          if (!k) return;
          if (r.status !== 'checked') { total.hyOpen[k]++; return; }
          total.hy[k]++;
          tally('hy', k, r.kind, r.place, r.h);
        });
      }
    }
    var M = td ? measureTally(cs, td, ['cur', 'prev'], function (dm) { var k = colOf(dm); return k ? [k] : []; }) : null;
    var tdYm = td ? td.slice(0, 7) : '';
    /* 市への報告（2026-12-16・本人指示）: 発生日が期間の中にある、市への報告が要る事故の数と、そのうち出し遅れ（cityLate の late）の数。
       施設情報に期限が無い時は出し遅れを数えない（null＝「—」） */
    var dl = opts && opts.dl && typeof opts.dl === 'object' ? opts.dl : null;
    var city = { cur: { n: 0, late: dl && td ? 0 : null }, prev: { n: 0, late: dl && td ? 0 : null } };
    dated.forEach(function (c) {
      var k = colOf(c.occurred_on.slice(0, 7));
      if (!k || !Array.isArray(c.city) || !c.city.length) return;
      city[k].n++;
      if (city[k].late !== null) { var L = cityLate(c, dl, td); if (L && L.late) city[k].late++; }
    });
    /* 策の効き目（2026-12-18）: 判定の日（始めた日から3か月後の日）が期間の中にある策を、減った・変わらない・増えた で数える（まだ・数えられない・読み切れていないは数えない） */
    var eff = td ? { cur: { down: 0, same: 0, up: 0, other: 0 }, prev: { down: 0, same: 0, up: 0, other: 0 } } : null;
    if (eff) measureEffect(cs, td, opts).forEach(function (x) {
      var k = colOf(x.judgeOn.slice(0, 7));
      if (!k) return;
      if (x.state === 'down' || x.state === 'same' || x.state === 'up') eff[k][x.state]++;
      else if (x.state === 'unread' || x.state === 'na') eff[k].other++;
    });
    return { from: P.from, to: P.to, months: P.months, prevFrom: P.prevFrom, prevTo: P.prevTo, total: total, groups: G, measures: M, city: city, effect: eff,
      hy: hyState, unread: { acc: accUnread, hy: hyUnread }, hyFrom: hyFromD,
      notes: { noDate: noDate, cap: cap, partial: !!(tdYm && P.to >= tdYm), future: !!(tdYm && P.to > tdYm) } };
  }
  function periodText(a, b) {
    if (!isYm(a) || !isYm(b)) return '';
    if (a === b) return ymText(a);
    return ymText(a) + '〜' + (a.slice(0, 4) === b.slice(0, 4) ? (+b.slice(5, 7)) + '月' : ymText(b));
  }
  /* 増減（どちらかが数えていない＝null なら null）と、その字（+3・−2・±0・—） */
  function diffOf(a, b) { return (typeof a === 'number' && typeof b === 'number' && isFinite(a) && isFinite(b)) ? Math.round((a - b) * 10) / 10 : null; }
  function diffText(d) { return d === null ? '—' : (d > 0 ? '+' + d : (d < 0 ? '−' + (-d) : '±0')); }
  /* 期間のまとめの HTML（画面と紙で同じ・型の名前は as-（月ごとの集計と同じ表の見た目）と ap-）。値は全部 esc */
  function periodHtml(st) {
    if (!st || !isYm(st.from)) return '<p class="as-none">' + esc('期間を選んでください（開始月から終了月まで・' + PERIOD_MAX + 'か月まで）。') + '</p>';
    var UA = st.unread.acc, UH = st.unread.hy, hyOk = st.hy === 'ok';
    var td = function (v) { var z = v === null || v === 0; return '<td class="as-n' + (z ? ' as-z' : '') + '">' + esc(v === null ? '—' : v) + '</td>'; };
    var dd = function (a, b, unit) { var d = diffOf(a, b); return '<td class="as-n ap-d' + (d === null || d === 0 ? ' as-z' : '') + '">' + esc(diffText(d) + (d !== null && unit ? unit : '')) + '</td>'; };
    var accV = function (o, k) { return UA[k] ? null : o[k]; };
    var hyV = function (o, k) { return !hyOk || UH[k] ? null : o[k]; };
    var trio = function (cur, prev) { return td(cur) + td(prev) + dd(cur, prev); };
    var head = '<thead><tr><th scope="col" rowspan="2" class="as-l">項目</th><th scope="colgroup" colspan="3" class="ap-g">事故</th><th scope="colgroup" colspan="3" class="ap-g ap-gh">ヒヤリ（確かめた分）</th></tr>' +
      '<tr><th scope="col" class="as-n">今の期間</th><th scope="col" class="as-n">前の期間</th><th scope="col" class="as-n">増減</th>' +
      '<th scope="col" class="as-n ap-gh">今の期間</th><th scope="col" class="as-n">前の期間</th><th scope="col" class="as-n">増減</th></tr></thead>';
    var T = st.total, ac = accV(T.acc, 'cur'), ap = accV(T.acc, 'prev'), hc = hyV(T.hy, 'cur'), hp = hyV(T.hy, 'prev');
    var nTxt = function (v) { return v === null ? '—' : v + '件'; };
    /* 要点（題の下の1行・数だけ） */
    var pts = ['事故 ' + nTxt(ac) + '（前の期間 ' + nTxt(ap) + '・' + diffText(diffOf(ac, ap)) + '）'];
    /* 市への報告（2026-12-16）: 事故の件数と同じく、読み切れていない期間は「—」 */
    var CY = st.city, cyN = function (k) { return !CY || UA[k] ? null : CY[k].n; }, cyL = function (k) { return !CY || UA[k] ? null : CY[k].late; };
    if (st.hy) pts.push('ヒヤリ ' + nTxt(hc) + '（前の期間 ' + nTxt(hp) + '・' + diffText(diffOf(hc, hp)) + '）');
    /* 5000件の上限に当たった時は、期限で数える策が古い事故から欠けうるので数を出さない（0 や低い率と見せない） */
    var mCap = ((st.notes || {}).cap || 0) > 0, mv = function (v) { return mCap ? null : v; };
    if (st.measures) pts.push('再発防止策の実施率 ' + (mv(st.measures.cur.rate) == null ? '—' : st.measures.cur.rate + '%') + '（前の期間 ' + (mv(st.measures.prev.rate) == null ? '—' : st.measures.prev.rate + '%') + '）');
    if (CY) pts.push('市への報告 ' + nTxt(cyN('cur')) + '・出し遅れ ' + nTxt(cyL('cur')));
    var EF = st.effect;
    if (EF) pts.push('策の効き目 減った' + (mCap ? '—' : EF.cur.down) + '・変わらない' + (mCap ? '—' : EF.cur.same) + '・増えた' + (mCap ? '—' : EF.cur.up));
    var h = '<div class="as-root ap-root">' +
      '<h2 class="as-title">' + esc('事故・ヒヤリハットのまとめ　' + periodText(st.from, st.to)) + '</h2>' +
      '<p class="as-period">' + esc('今の期間＝' + periodText(st.from, st.to) + '（' + st.months + 'か月）・前の期間＝' + periodText(st.prevFrom, st.prevTo) + '（同じ長さのすぐ前）') + '</p>' +
      '<p class="ap-key">' + pts.map(function (x) { return '<span class="ap-pt">' + esc(x) + '</span>'; }).join('<span class="ap-sep">／</span>') + '</p>';
    var hyNote = st.hy && !hyOk ? (st.hy === 'loading' ? 'ヒヤリハットを読み込んでいます…' : st.hy === 'none' ? 'ヒヤリハットはまだ使えません（データベースの準備待ち）。ヒヤリの欄は「—」です。' : st.hy === 'field' ? 'ヒヤリハットは事務所・管理者のログインで数えます。ヒヤリの欄は「—」です。' : 'ヒヤリハットを読めなかったため、ヒヤリの欄は「—」です。') : '';
    h += '<div class="ap-wrap"><table class="as-t as-sum ap-t"><caption class="as-cap">件数</caption>' + head + '<tbody>' +
      '<tr><th scope="row" class="as-l">件数</th>' + trio(ac, ap) + trio(hc, hp) + '</tr>' +
      '</tbody></table></div>';
    if (st.hy) h += '<p class="ap-sub">' + esc(hyOk ? '確かめ待ちのヒヤリ（数えていない）：今の期間 ' + (UH.cur ? '—' : T.hyOpen.cur + '件') + '・前の期間 ' + (UH.prev ? '—' : T.hyOpen.prev + '件') : hyNote) + '</p>';
    if (CY) {
      var ch = '<thead><tr><th scope="col" class="as-l">項目</th><th scope="col" class="as-n">今の期間</th><th scope="col" class="as-n">前の期間</th><th scope="col" class="as-n">増減</th></tr></thead>';
      h += '<table class="as-t as-meas ap-city"><caption class="as-cap">市への報告<span class="as-multi">（市への報告が要る事故を、発生日の月で数える）</span></caption>' + ch + '<tbody>' +
        '<tr><th scope="row" class="as-l">市への報告が要る事故</th>' + trio(cyN('cur'), cyN('prev')) + '</tr>' +
        '<tr><th scope="row" class="as-l">うち出し遅れ</th>' + trio(cyL('cur'), cyL('prev')) + '</tr>' +
        '</tbody></table>';
    }
    st.groups.forEach(function (g) {
      h += '<div class="ap-wrap"><table class="as-t ap-t"><caption class="as-cap">' + esc(g.label) + (g.multi ? '<span class="as-multi">（複数選んだ時はそれぞれに数える）</span>' : '') + '</caption>' + head + '<tbody>' +
        g.rows.map(function (r) { return '<tr><th scope="row" class="as-l">' + esc(r.label) + '</th>' + trio(accV(r.acc, 'cur'), accV(r.acc, 'prev')) + trio(hyV(r.hy, 'cur'), hyV(r.hy, 'prev')) + '</tr>'; }).join('') +
        '</tbody></table></div>';
    });
    if (st.measures) {
      var M = st.measures, rt = function (r) { return '<td class="as-n' + (r == null ? ' as-z' : '') + '">' + esc(r == null ? '—' : r + '%') + '</td>'; };
      var mh = '<thead><tr><th scope="col" class="as-l">項目</th><th scope="col" class="as-n">今の期間</th><th scope="col" class="as-n">前の期間</th><th scope="col" class="as-n">増減</th></tr></thead>';
      h += '<table class="as-t as-meas ap-m"><caption class="as-cap">再発防止策の実施<span class="as-multi">（最終報告で決めた策を、期限の月で数える）</span></caption>' + mh + '<tbody>' +
        '<tr><th scope="row" class="as-l">期限の来た策</th>' + trio(mv(M.cur.due), mv(M.prev.due)) + '</tr>' +
        '<tr><th scope="row" class="as-l">実施した策</th>' + trio(mv(M.cur.done), mv(M.prev.done)) + '</tr>' +
        '<tr><th scope="row" class="as-l">うち期限までに実施</th>' + trio(mv(M.cur.ontime), mv(M.prev.ontime)) + '</tr>' +
        '<tr><th scope="row" class="as-l">策の実施率</th>' + rt(mv(M.cur.rate)) + rt(mv(M.prev.rate)) + dd(mv(M.cur.rate), mv(M.prev.rate), 'ポイント') + '</tr>' +
        '</tbody></table>';
    }
    if (EF) {
      var eh = '<thead><tr><th scope="col" class="as-l">項目</th><th scope="col" class="as-n">今の期間</th><th scope="col" class="as-n">前の期間</th><th scope="col" class="as-n">増減</th></tr></thead>';
      h += '<table class="as-t as-meas ap-eff"><caption class="as-cap">策の効き目<span class="as-multi">（3か月たった月で数える）</span></caption>' + eh + '<tbody>' +
        [['down', '減った'], ['same', '変わらない'], ['up', '増えた']].map(function (r) { return '<tr><th scope="row" class="as-l">' + r[1] + '</th>' + trio(mv(EF.cur[r[0]]), mv(EF.prev[r[0]])) + '</tr>'; }).join('') +
        '</tbody></table>';
    }
    var N = st.notes || {};
    h += '<ul class="as-notes">' +
      '<li>事故の件数は続報・最終報告をまとめて1件と数え、値はいちばん新しい報告で数えます。ヒヤリは事務所が「確かめた」分だけを数えます。</li>' +
      '<li>複数選んだ項目はそれぞれに数えるため、合計が件数と合わないことがあります。「—」は数えていない欄です。</li>' +
      (CY ? '<li>' + esc(CY.cur.late === null ? '市への報告：施設情報に提出の期限が無いため、出し遅れは数えていません（「—」）。' : '市への報告の出し遅れ：第1報か最終報告を、期限（発生日の翌日から数えた日数・施設情報）より後に出した事故と、期限を過ぎてもまだ出していない事故（最終報告は施設情報に日数がある時だけ）。') + '</li>' : '') +
      (EF ? '<li>' + esc('策の効き目：実施した日から3か月の間に、同じ方に同じ種類（その他・不明を除く事故の種別）の事故が何件あったかを、その前の3か月（策を決めた事故を含む）と比べます。ヒヤリハットは入居者を記録しないため数えていません。' + (!mCap && (EF.cur.other || EF.prev.other) ? '数えられない策（入居者・種別が分からない）：今の期間 ' + EF.cur.other + '件・前の期間 ' + EF.prev.other + '件。' : '')) + '</li>' : '') +
      (st.measures ? '<li>策の実施率：期限が期間の中にあり、期限を過ぎたか実施した策のうち、実施した日が入っている策の割合（期限がまだ来ていない策・期限の無い策は数えない）。増減はポイントの差です。</li>' : '') +
      (N.future ? '<li>終了月にまだ来ていない月を含みます。件数は今日までの分です。</li>' : (N.partial ? '<li>終了月は今月で、まだ途中です。件数は今日までの分です。</li>' : '')) +
      (N.noDate > 0 ? '<li>' + esc('発生日の無い報告書 ' + N.noDate + '件は数えていません。') + '</li>' : '') +
      (N.cap > 0 ? '<li class="as-cap-note">' + esc('報告書が多いため、新しい方から' + N.cap + '件だけを数えています（それより古い分は数えていません' + (UA.cur || UA.prev ? '・読み切れていない期間の事故の欄は「—」' : '') + (st.measures ? '・再発防止策の数は欠けている場合があるため「—」' : '') + '）。') + '</li>' : '') +
      (hyOk && (UH.cur || UH.prev) ? '<li>' + esc('ヒヤリは ' + jpDate(st.hyFrom) + ' から後の分だけを読んでいます。それより前を含む期間のヒヤリの欄は「—」です（ヒヤリを前の期間と比べるには、期間を短くしてください。前の月までの期間なら6か月まで比べられます）。') + '</li>' : '') +
      '<li>氏名・居室・書いた文は載せていません（選択肢の名前と件数だけ）。</li>' +
      '</ul></div>';
    return h;
  }

  /* ═══════════ ヒヤリハット（2026-12-08 本人指示・項目・文・数え方は仮置き） ═══════════
     現場の端末からも書ける短い様式（いつ・どこで・種類・どうなりそうだったか・その場の対応）。保存先は共通 DB（統合 0187 の hy_*）。
     場所と種類は事故報告書の様式の選択肢（OPTS.place・OPTS.kind）と同じ印を使い、集計で事故と並べる。入居者の番号・氏名は持たない。
     共通 DB の決まり（0187）と同じ: 日付は今日から HY_BACK 日前〜今日・時は 0〜23 か無し・場所と種類は1つ以上・文は400字まで・< > { } と制御文字は不可 */
  var HY_BACK = 62, HY_TEXT = 400, HY_SPAN = 400;
  /* 文を送れる形にする（改行はそろえ、< > { } は全角に替え、ほかの制御文字は空白にする・前後の空白を除く） */
  function hyText(v) {
    return trim(str(v).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ')
      .replace(/</g, '＜').replace(/>/g, '＞').replace(/\{/g, '｛').replace(/\}/g, '｝'));
  }
  function hyHour(v) { if (v === null || v === undefined || v === '') return null; var s = trim(v); if (!/^\d{1,2}$/.test(s)) return NaN; var h = +s; return h <= 23 ? h : NaN; }
  function hyIds(v, group) { var ids = optIds(group), out = []; (Array.isArray(v) ? v : []).forEach(function (x) { if (ids.indexOf(x) >= 0 && out.indexOf(x) < 0) out.push(x); }); return out; }
  function blankHy(today, hour) {
    var h = hyHour(hour);
    return { d: isIso(today) ? today : '', h: (h === null || isNaN(h)) ? '' : String(h), place: [], kind: [], what: '', act: '' };
  }
  /* 書いた形の確かめ（送る前・職員に分かる文の並び） */
  function checkHy(f, today) {
    var e = [], x = f || {};
    if (!isIso(x.d)) e.push('いつ（日付）を入れてください。');
    else if (isIso(today) && (x.d > today || x.d < addDays(today, -HY_BACK))) e.push('日付は今日から' + HY_BACK + '日前までの間で入れてください（先の日は入れられません）。');
    if (isNaN(hyHour(x.h))) e.push('時刻は 0〜23 時から選んでください。');
    if (!hyIds(x.place, 'place').length) e.push('どこで（場所）を1つ以上選んでください。');
    if (!hyIds(x.kind, 'kind').length) e.push('種類を1つ以上選んでください。');
    var w = hyText(x.what), a = hyText(x.act);
    if (!w) e.push('どうなりそうだったかを書いてください。');
    else if (w.length > HY_TEXT) e.push('どうなりそうだったかは' + HY_TEXT + '字までです（今 ' + w.length + '字）。');
    if (a.length > HY_TEXT) e.push('その場の対応は' + HY_TEXT + '字までです（今 ' + a.length + '字）。');
    return e;
  }
  /* 共通 DB（hy_add）へ送る形。key は送り直しにも同じものを使う印（英小文字・数字・ハイフン） */
  function hyPayload(f, key) {
    var h = hyHour(f.h), a = hyText(f.act);
    var p = { k: str(key), d: f.d, h: (h === null || isNaN(h)) ? null : h, place: hyIds(f.place, 'place'), kind: hyIds(f.kind, 'kind'), what: hyText(f.what) };
    if (a) p.act = a;
    return p;
  }
  /* 共通 DB の1行（hy_out）を画面の形にそろえる（崩れた行は null） */
  function normHy(r) {
    if (!r || typeof r !== 'object' || !isIso(r.d) || typeof r.id !== 'string') return null;
    var h = hyHour(r.h);
    return { id: r.id, k: typeof r.k === 'string' ? r.k : '', d: r.d, h: (h === null || isNaN(h)) ? null : h, place: hyIds(r.place, 'place'), kind: hyIds(r.kind, 'kind'),
      what: str(r.what), act: str(r.act), status: r.status === 'checked' ? 'checked' : 'open', rev: typeof r.rev === 'number' ? r.rev : null,
      mine: r.mine === true, who: typeof r.who === 'string' ? r.who : '', checkedWho: typeof r.checked_who === 'string' ? r.checked_who : '' };
  }
  function hyRows(list) { return (Array.isArray(list) ? list : []).map(normHy).filter(Boolean); }
  function hyLabels(ids, group) { return hyIds(ids, group).map(function (id) { return str(optOf(group, id).label).replace(/\n/g, ''); }).join('・'); }
  function hyHourText(h) { return h === null || h === undefined ? '時刻不明' : h + '時台'; }
  /* 一覧を読む期間（今日から前の12か月の月初め〜今日・HY_SPAN 日まで）。集計の直近12か月に足りるように */
  function hyFrom(today) {
    if (!isIso(today)) return '';
    var f = addMonths(today.slice(0, 7), -12) + '-01';
    var lim = addDays(today, -HY_SPAN);
    return f < lim ? lim : f;
  }
  /* 集計（委員会の資料）のヒヤリの分。数えるのは事務所が確かめたヒヤリだけ（確かめ待ちは件数を注記に出す）。
     cols は monthStats と同じ（cur＝その月・prev＝前の月・y12＝その月を含む12か月）。
     比＝ヒヤリの件数 ÷ 事故の件数（事故1件に対して何件・小数1桁・事故0件は null＝「—」）。
     重なり＝直近12か月の 発生場所 × 時間帯（3時間ごと）の、事故とヒヤリの件数（複数の場所はそれぞれに数える・事故の場所の無い分は「未記入」） */
  function hyStats(chains, hy, ym, prev, from, total) {
    var rows = hyRows(hy && hy.rows), loadedFrom = hy && isIso(hy.from) ? hy.from : '';
    var col = function (d) {
      var m = d.slice(0, 7), c = [];
      if (m === ym) c.push('cur'); if (m === prev) c.push('prev'); if (m >= from && m <= ym) c.push('y12');
      return c;
    };
    var cnt = { cur: 0, prev: 0, y12: 0 }, open = { cur: 0, prev: 0, y12: 0 };
    var places = optIds('place'), P = places.length, B = BANDS.length;
    var grid = []; for (var i = 0; i <= P; i++) { grid.push([]); for (var j = 0; j <= B; j++) grid[i].push({ acc: 0, hy: 0 }); }
    var cell = function (pl, h, k) {
      var bi = h === null ? B : Math.floor(h / 3);
      var ids = pl.length ? pl : [null];
      ids.forEach(function (id) { var pi = id === null ? P : places.indexOf(id); grid[pi][bi][k]++; });
    };
    rows.forEach(function (r) {
      var c = col(r.d);
      c.forEach(function (k) { if (r.status === 'checked') cnt[k]++; else open[k]++; });
      if (r.status === 'checked' && c.indexOf('y12') >= 0) cell(r.place, r.h, 'hy');
    });
    (Array.isArray(chains) ? chains : []).forEach(function (ch) {
      if (!ch || !isIso(ch.occurred_on)) return;
      if (col(ch.occurred_on).indexOf('y12') < 0) return;
      var L = ch.latest || {};
      cell(idsIn(L.place, 'place'), hourOf(L.occurHour), 'acc');
    });
    var ratio = {};
    ['cur', 'prev', 'y12'].forEach(function (k) { var a = total[k] || 0; ratio[k] = a ? Math.round(cnt[k] * 10 / a) / 10 : null; });
    var labels = OPTS.place.opts.map(function (o) { return str(o.label).replace(/\n/g, ''); }).concat(['未記入']);
    var both = [];
    grid.forEach(function (row, pi) { row.forEach(function (c, bi) { if (c.acc > 0 && c.hy > 0) both.push({ place: labels[pi], band: bi < B ? BANDS[bi] : '時刻不明', acc: c.acc, hy: c.hy }); }); });
    both.sort(function (a, b) { return (b.acc + b.hy) - (a.acc + a.hy) || b.acc - a.acc; });
    /* 読んだ期間（loadedFrom）より前の月を含む列は数えていない。その列は件数・比を出さない（0件と見せない・構造の検品 2026-12-08） */
    var partial = !!(loadedFrom && loadedFrom > from + '-01');
    var unread = { cur: !!(loadedFrom && loadedFrom > ym + '-01'), prev: !!(loadedFrom && loadedFrom > prev + '-01'), y12: partial };
    return { state: 'ok', count: cnt, open: open, ratio: ratio, places: labels, grid: grid, both: both.slice(0, 5), bothN: both.length,
      partial: partial, unread: unread, loadedFrom: loadedFrom };
  }
  function hyStatsHtml(st) {
    var H = st && st.hy;
    if (!H) return '';
    var h = '<section class="as-hy"><h3 class="as-cap as-hyh">ヒヤリハット（事務所が確かめた分）</h3>';
    if (H.state !== 'ok') return h + '<p class="as-none">' + esc(H.state === 'loading' ? 'ヒヤリハットを読み込んでいます…' : H.state === 'none' ? 'ヒヤリハットはまだ使えません（データベースの準備待ち）。比と重なりは出していません。' : H.state === 'field' ? 'ヒヤリハットは事務所・管理者のログインで数えます。比と重なりは出していません。' : 'ヒヤリハットを読めなかったため、比と重なりは出していません。') + '</p></section>';
    var n = function (v) { var x = Number(v) || 0; return '<td class="as-n' + (x ? '' : ' as-z') + '">' + esc(x) + '</td>'; };
    var rt = function (r) { return '<td class="as-n' + (r == null ? ' as-z' : '') + '">' + esc(r == null ? '—' : '1：' + r) + '</td>'; };
    var U = H.unread || {}, NA = '<td class="as-n as-z">—</td>';
    var hn = function (o, k) { return U[k] ? NA : n(o[k]); }, hr = function (k) { return U[k] ? NA : rt(H.ratio[k]); };
    var head = '<thead><tr><th scope="col" class="as-l">項目</th><th scope="col" class="as-n">今月</th><th scope="col" class="as-n">前月</th><th scope="col" class="as-n">直近12か月</th></tr></thead>';
    h += '<table class="as-t as-hyr"><caption class="as-cap">事故とヒヤリの比</caption>' + head + '<tbody>' +
      '<tr><th scope="row" class="as-l">事故の件数</th>' + n(st.total.cur) + n(st.total.prev) + n(st.total.y12) + '</tr>' +
      '<tr><th scope="row" class="as-l">ヒヤリの件数（確かめた分）</th>' + hn(H.count, 'cur') + hn(H.count, 'prev') + hn(H.count, 'y12') + '</tr>' +
      '<tr><th scope="row" class="as-l">事故：ヒヤリ（事故1件あたり）</th>' + hr('cur') + hr('prev') + hr('y12') + '</tr>' +
      '<tr><th scope="row" class="as-l">確かめ待ちのヒヤリ（数えていない）</th>' + hn(H.open, 'cur') + hn(H.open, 'prev') + hn(H.open, 'y12') + '</tr>' +
      '</tbody></table>';
    if (U.y12) return h + '<p class="as-none">' + esc('この月の直近12か月には、ヒヤリを読んでいない月があるため、場所と時間帯の重なりは出していません（ヒヤリは ' + jpDate(H.loadedFrom) + ' から後の分だけを読んでいます。「—」の欄も読んでいない月です）。') + '</p></section>';
    var B = BANDS.length, used = [];
    H.grid.forEach(function (row, pi) { if (row.some(function (c) { return c.acc || c.hy; })) used.push(pi); });
    h += '<div class="as-ovwrap"><table class="as-t as-ov"><caption class="as-cap">場所と時間帯の重なり（直近12か月・上＝事故／下＝ヒヤリ・★＝両方ある所）</caption>' +
      '<thead><tr><th scope="col" class="as-l">発生場所</th>' + BANDS.concat(['時刻不明']).map(function (b) { return '<th scope="col" class="as-n as-ovh">' + esc(b.replace('時台', '')) + '</th>'; }).join('') + '</tr></thead><tbody>';
    if (!used.length) h += '<tr><td class="as-none" colspan="' + (B + 2) + '">直近12か月の事故・ヒヤリはありません。</td></tr>';
    used.forEach(function (pi) {
      h += '<tr><th scope="row" class="as-l">' + esc(H.places[pi]) + '</th>' + H.grid[pi].map(function (c) {
        if (!c.acc && !c.hy) return '<td class="as-n as-z">—</td>';
        var star = c.acc && c.hy;
        return '<td class="as-n as-ovc' + (star ? ' as-both' : '') + '">' + (star ? '<span class="as-star">★</span>' : '') +
          '<span class="as-a">' + esc('事' + c.acc) + '</span><span class="as-h">' + esc('ヒ' + c.hy) + '</span></td>';
      }).join('') + '</tr>';
    });
    h += '</tbody></table></div>';
    h += '<p class="as-both-t">' + esc(H.bothN ? '事故とヒヤリが重なる所（多い順）：' + H.both.map(function (b) { return b.place + '・' + b.band + '（事故' + b.acc + '・ヒヤリ' + b.hy + '）'; }).join('／') : '事故とヒヤリが同じ場所・同じ時間帯に重なる所はありません。') + '</p>';
    h += '<ul class="as-notes"><li>ヒヤリは事務所が「確かめた」分だけを数えます（確かめ待ちは数えず、件数だけ出します）。</li>' +
      '<li>重なりの表は、同じ場所・同じ時間帯（3時間ごと）の事故とヒヤリの件数です（事＝事故・ヒ＝ヒヤリ・複数の場所はそれぞれに数える）。</li>' +
      (H.partial ? '<li>' + esc('ヒヤリは ' + jpDate(H.loadedFrom) + ' から後の分だけを数えています（それより前は読んでいません）。') + '</li>' : '') + '</ul></section>';
    return h;
  }

  /* ═══════════ 市への報告の下書き（2026-12-13・本人指示・決まった語と書き出しの形は仮置き） ═══════════
     1. cityNeed  … 記録の選択肢（決まった語）から「行政への報告が要る事故」かを決める。外部の AI へは送らない・推測しない
     2. formOf    … 施設情報の accidentReport.form（様式の版の日付・出典・確かめた日）を確かめる（貼る前の確かめも同じ関数）
     3. cityDraft … 保存した記録を、様式の 1〜9 の欄の順に当てはめた下書き（欄の名前と選択肢は上の OPTS・TEXT から作る）
     4. docxFiles … 下書きを Word（.docx）の中身のファイルの並びにする（ZIP にするのは画面が SUExport.zip で行う） */
  /* 決まった語（仮置き）: 事故状況の程度の 受診・入院・死亡、受診方法の 受診・救急搬送、診断内容の 骨折、
     事故の種別の 誤薬・誤嚥（けがが無くても報告の対象）、死亡年月日が書いてある */
  var CITY_NEED = [
    ['severity', 'outpatient', '受診・応急処置'], ['severity', 'admit', '入院'], ['severity', 'death', '死亡'],
    ['consult', 'visit', '受診（外来・往診）'], ['consult', 'ambulance', '救急搬送'],
    ['diag', 'fracture', '骨折'], ['kind', 'med', '誤薬・与薬もれ'], ['kind', 'choke', '誤嚥・窒息']
  ];
  /* data は報告の data か、期限の材料の行（severity・consult・diag・kind・deathDate を上の段に持つ）。返すのは { need, reasons:[語] } */
  function cityNeed(data) {
    var d = normData(data), out = [];
    CITY_NEED.forEach(function (r) { if (isOn(d, r[0], r[1]) && out.indexOf(r[2]) < 0) out.push(r[2]); });
    if (isIso(d.deathDate) && out.indexOf('死亡') < 0) out.push('死亡');
    return { need: out.length > 0, reasons: out };
  }
  /* 第1報で「少なくとも1から6まで」書く欄のうち、まだの欄の名前（missing と同じ数え方を名前にしたもの） */
  function cityMissing(data) {
    var d = normData(data), has = function (k) { return trim(d[k]) !== ''; }, out = [];
    var need = function (k, label) { if (Array.isArray(d[k]) ? !d[k].length : !has(k)) out.push(label); };
    var oth = function (g) { if (isOn(d, g, 'other') && !has(optOf(g, 'other').other)) out.push(OPTS[g].label + '（その他の中身）'); };
    need('severity', '事故状況の程度'); oth('severity');
    if (isOn(d, 'severity', 'death') && !has('deathDate')) out.push('死亡年月日');
    need('corpName', '法人名'); need('offices', '事業所（施設）名'); need('officeNo', '事業所番号'); need('serviceKinds', 'サービス種別'); need('officeAddress', '所在地');
    need('name', '氏名'); need('age', '年齢'); need('gender', '性別'); need('serviceStart', 'サービス提供開始日'); need('insurer', '保険者');
    need('addressKind', '住所'); if (d.addressKind === 'other' && !has('addressOther')) out.push('住所（その他の中身）');
    need('careLevel', '要介護度'); need('dementia', '認知症高齢者日常生活自立度');
    need('occurDate', '発生日'); need('occurHour', '発生の時刻'); need('place', '発生場所'); oth('place'); need('kind', '事故の種別'); oth('kind'); need('detail', '発生時状況、事故内容の詳細');
    need('response', '発生時の対応'); need('consult', '受診方法'); oth('consult');
    if (isOn(d, 'consult', 'visit') || isOn(d, 'consult', 'ambulance')) { need('hospName', '医療機関名'); need('diagName', '診断名'); }
    oth('diag'); if (isOn(d, 'diag', 'fracture') && !has('fracturePart')) out.push('骨折の部位');
    need('status', '利用者の状況'); need('familyRel', '報告した家族等の続柄'); oth('familyRel'); need('familyDate', '家族等への報告年月日'); need('followup', '追加対応予定');
    return out;
  }

  /* 施設情報の accidentReport.form（様式の版・2026-12-13）。
     { version: 'YYYY-MM-DD'（様式の版の日付・必須）, versionNote: 1〜80字（その日付が何の日か・任意）,
       sourceUrl: 'https://…'（様式を確かめた公開の頁・必須）, checkedOn: 'YYYY-MM-DD'（確かめた日・必須） }。
     知らない項目・崩れた必須の項目があれば使わない（f:null）。任意の項目だけ崩れていればその項目だけ使わない。
     返すのは { f, bad:[{ where, why }]（値は入れない） }。form が無ければ { f:null, bad:[] }。today を渡すと今日より先の日付を崩れとみなす
     ★貼る前の確かめ（check/facility-secret-check.mjs）はこの関数をそのまま使う */
  var FORM_KEYS = ['version', 'versionNote', 'sourceUrl', 'checkedOn'];
  var FORM_STALE = 180;   // 確かめてからこの日数を過ぎたら、確かめ直しを促す（仮置き）
  function formOf(ar, today) {
    var out = { f: null, bad: [] };
    if (!ar || typeof ar !== 'object' || Array.isArray(ar) || !Object.prototype.hasOwnProperty.call(ar, 'form') || ar.form === undefined) return out;
    var v = ar.form, W = 'accidentReport.form', broken = false;
    if (!v || typeof v !== 'object' || Array.isArray(v)) { out.bad.push({ where: W, why: '{ } のかたまりではありません' }); return out; }
    /* 知らない鍵の名前は理由に出さない（値と鍵を取り違えた時に、公開の記録へ中身が出ないように） */
    Object.keys(v).forEach(function (k) { if (FORM_KEYS.indexOf(k) < 0) { broken = true; out.bad.push({ where: W, why: '知らない項目があります（書けるのは ' + FORM_KEYS.join('・') + ' だけ）' }); } });
    var td = isIso(today) ? today : '';
    var dayOk = function (x) { return typeof x === 'string' && isIso(x) && (!td || x <= td); };
    if (!dayOk(v.version)) { broken = true; out.bad.push({ where: W + '.version', why: 'YYYY-MM-DD の正しい日付で書いてください（今日より先は不可・必須）' }); }
    var url = typeof v.sourceUrl === 'string' ? v.sourceUrl : '';
    if (!(url.indexOf('https://') === 0 && url.length > 8 && url.length <= 300 && !/[\s<>"'{}\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(url))) {
      broken = true; out.bad.push({ where: W + '.sourceUrl', why: 'https:// で始まる 300字までの URL で書いてください（空白・< > " \' { } は使えません・必須）' });
    }
    if (!dayOk(v.checkedOn)) { broken = true; out.bad.push({ where: W + '.checkedOn', why: 'YYYY-MM-DD の正しい日付で書いてください（今日より先は不可・必須）' }); }
    var note = '';
    if (v.versionNote !== undefined && v.versionNote !== null && !(typeof v.versionNote === 'string' && trim(v.versionNote) === '')) {
      var t = typeof v.versionNote === 'string' ? trim(v.versionNote) : '', n = Array.from ? Array.from(t).length : t.length;
      if (typeof v.versionNote !== 'string' || DL_NOTE_BAD.test(v.versionNote) || n < 1 || n > 80) out.bad.push({ where: W + '.versionNote', why: '1〜80字で書いてください（改行・制御文字・< > { } は使えません・この項目だけ使いません）' });
      else note = t;
    }
    if (!broken && v.version > v.checkedOn) { broken = true; out.bad.push({ where: W + '.version', why: '確かめた日（checkedOn）より後の日付です' }); }
    if (broken) return out;
    out.f = { version: v.version, versionNote: note, sourceUrl: url, checkedOn: v.checkedOn };
    return out;
  }
  /* 画面に出す様式の版の1行（f が無ければ「書いていません」）。stale は確かめてから FORM_STALE 日を過ぎた時に真 */
  function formLine(f, today) {
    if (!f) return { text: '様式の版は施設情報に書いていません（市の公開の頁で確かめてから書きます）', stale: false, days: null };
    var days = isIso(today) ? daysBetween(f.checkedOn, today) : null;
    return { text: '様式の版：' + jpDate(f.version) + (f.versionNote ? '（' + f.versionNote + '）' : '') + '・' + jpDate(f.checkedOn) + 'に公開の頁で確かめた',
      stale: typeof days === 'number' && days > FORM_STALE, days: days };
  }

  /* 選択肢の行の文字（■ 選んだ・□ 選んでいない。紙の丸の代わり。その他（）の中身・骨折の部位・関係機関の名前を添える） */
  function optLineText(group, d) {
    return OPTS[group].opts.map(function (o) {
      var on = isOn(d, group, o.id), lab = str(group === 'dementia' ? o.label : (o.chip || o.label)).replace(/\n/g, '');   /* 自立度は様式どおりのローマ数字 */
      var inner = o.other ? trim(d[o.other]) : '';
      if (o.id === 'fracture' && group === 'diag') lab = '骨折（部位：' + inner + '）';
      else if (o.sub) lab = lab + '（' + o.sub + '：' + inner + '）';
      else if (o.other) lab = lab + '（' + inner + '）';
      return (on ? '■' : '□') + lab;
    }).join('　');
  }
  function dateText(iso) { var p = ymd(iso); return '西暦 ' + (p.y || '　　') + ' 年 ' + (p.m || '　') + ' 月 ' + (p.d || '　') + ' 日'; }
  /* 下書き。m = { data, kind, no, submit, fac }（paperHtml と同じ形）。
     返すのは { title, notes:[2行], head, sections:[{ n, title, rows:[{ label, text }] }] }。
     サービス種別は記録の選択（入所・訪問・通所）のまま書く（様式の一覧の名前への当てはめはしない・仮置き） */
  function cityDraft(m) {
    var d = normData(m && m.data), f = asFac(m && m.fac), kind = m && m.kind, no = m && m.no;
    var names = officeLabels(d, f), offs = [];
    OFFICE_KINDS.forEach(function (k, i) { if (d.offices.indexOf(k) >= 0 && trim(names[i])) offs.push(trim(names[i])); });
    var svc = OPTS.serviceKinds.opts.filter(function (o) { return isOn(d, 'serviceKinds', o.id); }).map(function (o) { return o.label; }).join('・');
    var hh = trim(d.occurHour), mi = trim(d.occurMin);
    var rows = function (a) { return a.map(function (r) { return { label: r[0], text: str(r[1]) }; }); };
    var dt = function (k) { return isIso(d[k]) ? dateText(d[k]) : ''; };
    /* 欄の名前は入力の画面と同じ定義（OPTS の label・TEXT の名前）から取る。様式の書き方が画面と違う欄（要介護度の括弧書きなど）だけここに書く */
    var lb = function (k) { return OPTS[k] ? OPTS[k].label : TEXT_LABEL[k]; };
    return {
      title: '事故報告書　（事業者→' + (f.municipality || '　　') + '）',
      notes: ['※第１報（電話での第一報を除く）は、少なくとも1から6までについては可能な限り記載し、事故発生後速やかに、遅くとも５日以内を目安に提出すること',
        '※選択肢については該当する項目をチェックし、該当する項目が複数ある場合は全て選択すること'],
      head: [(kind === 'first' ? '■' : '□') + '第1報', (kind === 'nth' ? '■第' + (no || '　') + '報' : '□第　報'), (kind === 'final' ? '■' : '□') + '最終報告'].join('　') +
        '　　提出日：' + dateText(m && m.submit),
      sections: [
        { n: '1', title: '事故状況', rows: rows([[lb('severity'), optLineText('severity', d)], ['死亡に至った場合 死亡年月日', dt('deathDate')]]) },
        { n: '2', title: '事業所の概要', rows: rows([[lb('corpName'), d.corpName], ['事業所（施設）名', offs.join('・')], [lb('officeNo'), d.officeNo], [lb('serviceKinds'), svc], [lb('officeAddress'), d.officeAddress]]) },
        { n: '3', title: '対象者', rows: rows([
          ['氏名・年齢・性別', '氏名：' + d.name + '　年齢：' + d.age + '　性別：' + optLineText('gender', d)],
          [lb('serviceStart'), dt('serviceStart')], [lb('insurer'), d.insurer], ['住所', optLineText('addressKind', d)],
          ['身体状況（要介護度）', optLineText('careLevel', d)], ['身体状況（認知症高齢者日常生活自立度）', optLineText('dementia', d)]]) },
        { n: '4', title: '事故の概要', rows: rows([
          ['発生日時', (dt('occurDate') || dateText('')) + '　' + (hh || '　') + ' 時 ' + (mi || '　') + ' 分頃（24時間表記）'],
          [lb('place'), optLineText('place', d)], [lb('kind'), optLineText('kind', d)],
          [lb('detail'), d.detail], [lb('special'), d.special]]) },
        { n: '5', title: '事故発生時の対応', rows: rows([
          [lb('response'), d.response], [lb('consult'), optLineText('consult', d)],
          ['受診先', '医療機関名：' + d.hospName + '　連絡先（電話番号）：' + d.hospTel], [lb('diagName'), d.diagName],
          [lb('diag'), optLineText('diag', d)], [lb('treatment'), d.treatment]]) },
        { n: '6', title: '事故発生後の状況', rows: rows([
          [lb('status'), d.status], ['家族等への報告（報告した家族等の続柄）', optLineText('familyRel', d)],
          ['家族等への報告（報告年月日）', dt('familyDate')],
          ['連絡した関係機関（連絡した場合のみ）', optLineText('agencies', d)], [lb('followup'), d.followup]]) },
        { n: '7', title: '事故の原因分析（本人要因、職員要因、環境要因の分析）', rows: rows([['', d.cause]]) },
        { n: '8', title: '再発防止策（手順変更、環境変更、その他の対応、再発防止策の評価時期および結果等）', rows: rows([['', d.prevention]]) },
        { n: '9', title: 'その他特記すべき事項', rows: rows([['', d.note]]) }
      ]
    };
  }
  /* Word の XML に入れる文字（XML の印をエスケープし、XML に入れられない制御文字は捨てる） */
  function xmlText(s) {
    return str(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function wRun(text, bold, sz) {
    var rp = '<w:rPr><w:rFonts w:ascii="MS Mincho" w:eastAsia="MS Mincho" w:hAnsi="MS Mincho"/>' + (bold ? '<w:b/>' : '') + '<w:sz w:val="' + (sz || 20) + '"/></w:rPr>';
    return str(text).split(/\r\n|\r|\n/).map(function (ln, i) { return '<w:r>' + rp + (i ? '<w:br/>' : '') + '<w:t xml:space="preserve">' + xmlText(ln) + '</w:t></w:r>'; }).join('');
  }
  function wPara(text, bold, sz, center) { return '<w:p><w:pPr><w:spacing w:after="40"/>' + (center ? '<w:jc w:val="center"/>' : '') + '</w:pPr>' + wRun(text, bold, sz) + '</w:p>'; }
  function wCell(w, inner, shade, span, vm) {
    return '<w:tc><w:tcPr><w:tcW w:w="' + w + '" w:type="dxa"/>' + (span ? '<w:gridSpan w:val="' + span + '"/>' : '') + (vm ? '<w:vMerge' + (vm === 'restart' ? ' w:val="restart"' : '') + '/>' : '') +
      (shade ? '<w:shd w:val="clear" w:color="auto" w:fill="DDEBF7"/>' : '') + '</w:tcPr>' + inner + '</w:tc>';
  }
  /* 下書き（cityDraft の答え）→ [{ name, data }]（Word の最小の中身・A4 縦・余白 15mm・表は 3 列（節・欄・中身）・欄の名前は水色） */
  var DOCX_W = [1300, 2900, 5900];
  function docxFiles(dr) {
    var B = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(function (s) { return '<w:' + s + ' w:val="single" w:sz="4" w:space="0" w:color="000000"/>'; }).join('') + '</w:tblBorders>';
    var tbl = '<w:tbl><w:tblPr><w:tblW w:w="' + (DOCX_W[0] + DOCX_W[1] + DOCX_W[2]) + '" w:type="dxa"/>' + B + '<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>' +
      DOCX_W.map(function (w) { return '<w:gridCol w:w="' + w + '"/>'; }).join('') + '</w:tblGrid>';
    dr.sections.forEach(function (s) {
      var many = s.rows.length > 1;
      s.rows.forEach(function (r, i) {
        if (!r.label) { tbl += '<w:tr>' + wCell(DOCX_W[0] + DOCX_W[1], wPara(s.n + ' ' + s.title, true, 18), true, 2) + wCell(DOCX_W[2], wPara(r.text, false, 20)) + '</w:tr>'; return; }
        var sec = wCell(DOCX_W[0], wPara(i === 0 ? s.n + ' ' + s.title : '', true, 18), true, 0, many ? (i === 0 ? 'restart' : 'cont') : '');
        tbl += '<w:tr>' + sec + wCell(DOCX_W[1], wPara(r.label, false, 18), true) + wCell(DOCX_W[2], wPara(r.text, false, 20)) + '</w:tr>';
      });
    });
    tbl += '</w:tbl>';
    var body = wPara(dr.title, true, 28, true) + dr.notes.map(function (n) { return wPara(n, false, 16); }).join('') + wPara(dr.head, false, 20) + tbl +
      '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>';
    var X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
    return [
      { name: '[Content_Types].xml', data: X + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>' },
      { name: '_rels/.rels', data: X + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>' },
      { name: 'word/document.xml', data: X + '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '</w:body></w:document>' }
    ];
  }
  /* 書き出すファイルの名前（氏名は入れない・発生日と報告区分だけ） */
  function docxName(m) {
    var d = normData(m && m.data);
    return '事故報告書_下書き_' + (isIso(d.occurDate) ? d.occurDate : '発生日なし') + '_' + kindLabel(m && m.kind, m && m.no).replace(/[＿\s]/g, '') + '.docx';
  }

  /* 画面の状態（端末に残すのは決まった値だけ） */
  var PANES = ['form', 'paper'];
  function pickPane(v) { return PANES.indexOf(v) >= 0 ? v : 'form'; }
  /* 入居者を選ぶ前の画面の「一覧」と「月ごとの集計」と「期間のまとめ」（acc_view・この3つだけ。ほかの値は一覧・period は 2026-12-09） */
  var VIEWS = ['home', 'stats', 'period'];
  function pickView(v) { return VIEWS.indexOf(v) >= 0 ? v : 'home'; }

  var api = {
    VERSION: VERSION, OPTS: OPTS, GROUPS: GROUPS, OFFICE_KINDS: OFFICE_KINDS, OFFICE_SERVICE: OFFICE_SERVICE, REPORT_KINDS: REPORT_KINDS,
    TEXT: TEXT, TEXT_MAX: TEXT_MAX, TEXT_LABEL: TEXT_LABEL, LONG: LONG, KEYS: KEYS, LIST_KEYS: LIST_KEYS, SINGLE_KEYS: SINGLE_KEYS, DATE_KEYS: DATE_KEYS,
    SAVE_KEYS: SAVE_KEYS, DATA_MAX: DATA_MAX, COLS: COLS, ROWS1: ROWS1, ROWS2: ROWS2, TABLE_TOP1: TABLE_TOP1, PAGE_W: PAGE_W, PAGE_H: PAGE_H, FIT_MIN: FIT_MIN, PANES: PANES,
    esc: esc, trim: trim, isIso: isIso, normDate: normDate, todayJST: todayJST, nowJST: nowJST, ageAt: ageAt, ageAfterDateChange: ageAfterDateChange,
    ymd: ymd, jpDate: jpDate, mdw: mdw, kindLabel: kindLabel, optOf: optOf, optIds: optIds, isOn: isOn, fitSteps: fitSteps,
    normGender: normGender, normCareLevel: normCareLevel, normDementia: normDementia, bfNormRank: bfNormRank, facOf: facOf, accidentLabelsOf: accidentLabelsOf, officeNamesOf: officeNamesOf, officeLabels: officeLabels,
    blankData: blankData, normData: normData, toggle: toggle, linkOffices: linkOffices, fromResident: fromResident,
    blankReport: blankReport, fromRow: fromRow, toSave: toSave, checkReport: checkReport, sameReport: sameReport, sortReports: sortReports,
    nextNo: nextNo, followUp: followUp, missing: missing, sheetItems: sheetItems, paperHtml: paperHtml,
    searchResidents: searchResidents, hospitalChoices: hospitalChoices, pickPane: pickPane,
    IMPORT_KEYS: IMPORT_KEYS, parseOccur: parseOccur, parseImport: parseImport, importTimeReset: importTimeReset, importOverwrites: importOverwrites, applyImport: applyImport,
    DL_KEYS: DL_KEYS, BANDS: BANDS, MENU_DUE_KEY: MENU_DUE_KEY, VIEWS: VIEWS, deadlinesOf: deadlinesOf, addDays: addDays, daysBetween: daysBetween, isYm: isYm, addMonths: addMonths,
    chainsOf: chainsOf, watchList: watchList, daysText: daysText, menuDue: menuDue, menuDueHas: menuDueHas, monthStats: monthStats, statsHtml: statsHtml, ymText: ymText, pickView: pickView,
    M_MAX: M_MAX, M_TEXT: M_TEXT, blankMeasure: blankMeasure, normMeasures: normMeasures, reviewDueOf: reviewDueOf, measureState: measureState, measureWatch: measureWatch, EFFECT_MONTHS: EFFECT_MONTHS, EFFECT_LABEL: EFFECT_LABEL, addMonthsDay: addMonthsDay, measureEffect: measureEffect,
    HY_BACK: HY_BACK, HY_TEXT: HY_TEXT, HY_SPAN: HY_SPAN, hyText: hyText, blankHy: blankHy, checkHy: checkHy, hyPayload: hyPayload, normHy: normHy, hyRows: hyRows,
    hyLabels: hyLabels, hyHourText: hyHourText, hyFrom: hyFrom, hyStats: hyStats, hyStatsHtml: hyStatsHtml,
    PERIOD_MAX: PERIOD_MAX, periodOf: periodOf, periodStats: periodStats, periodHtml: periodHtml, periodText: periodText, diffText: diffText,
    SENT_HOW: SENT_HOW, SENT_NOTE_MAX: SENT_NOTE_MAX, sentHowLabel: sentHowLabel, sentDateOf: sentDateOf, cityLate: cityLate,
    CITY_NEED: CITY_NEED, FORM_KEYS: FORM_KEYS, FORM_STALE: FORM_STALE, cityNeed: cityNeed, cityMissing: cityMissing, formOf: formOf, formLine: formLine, cityDraft: cityDraft, docxFiles: docxFiles, docxName: docxName
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.AccidentReportCalc = api;
})(typeof window !== 'undefined' ? window : this);
