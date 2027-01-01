/* anp-calc.js — 「委員会・研修・訓練」（annual-plan.html）の純関数（2026-12-26 新設・本人指示）
 * ・ひな形: 事業所の種類（住宅型有料老人ホーム・訪問介護・通所介護）ごとに、要る委員会・研修・訓練と回数を、一次資料（運営基準・解釈通知・
 *   有料老人ホームの指導指針・所在地の市の資料）から起こした表。資料の住所と確かめた日を持つ。原文に回数がある物（fixed）と、
 *   「定期的に」としか書いていない物（当社の既定の回数・仮置き）を分けて持つ。
 * ・回数は決め打ちしない: ひな形 → 施設情報（annualPlan）→ 画面の設定（共通 DB）の順に上書きする。委員会の周期だけは、職員マスタの
 *   「会議と議事録」と同じ設定（cmt-meet-calc.js の周期）を使う＝同じ委員会の期限が画面によって食い違わないようにする。
 * ・年度の予定の月・期限・対象者・後から受けた記録・新しく入った方の一覧・見張りの数・紙（A4）を組む。
 * ・通信・保存・画面の部品には触れない。氏名は引数で受け取った物を紙に出すだけで、ここには持たない。外部の AI へは送らない。
 * ・「開催した」の記録は人が書いた物だけ。ここが作るのは議題・資料の骨組み・案内の文までで、話し合った事・決めた事は作らない。
 * ・過去の記録を表から貼ってまとめて入れる時の読み取り（日付・種類の当て方・入れる前の一覧）、見張りを始める日の前と後の違い、
 *   年度の実施状況の一覧（A4 縦1枚）もここで組む（2026-12-31 本人指示）。貼った行に無い回は作らない。
 * ・項目ごとに「いつから必要になったか」（since）を持ち、その日より後の期限で、見張りを始める日より前の記録の無い回に旗（need）を付ける。
 *   画面に（未記録）と出すだけの旗で、回の状態（state）・札の数・紙は変えない（2027-01-01 本人指示）
 * ・試験: check/unit/anp_calc_test.js */
(function (root) {
  'use strict';
  var VERSION = '2027-01-01';
  var CHECKED = '2026-12-26';                       /* 一次資料を確かめた日 */
  var SITES = ['facility', 'visit', 'day'];
  var SITE_KIND = { facility: '住宅型有料老人ホーム', visit: '訪問介護', day: '通所介護' };
  var TYPE_LABEL = { c: '委員会', t: '研修', d: '訓練' };
  var N_OK = [0, 1, 2, 3, 4, 6, 12];                /* 年の回数に選べる値（12 を割り切れる数だけ） */
  var LATE_DAYS = 30, HIRE_DAYS = 30, ONCE_DAYS = 365;   /* 欠席した方が後から受ける期限・入職時の研修の期限・1回きりの研修の期限（仮置き） */
  var EXTRA_MAX = 20, QUIZ_N = 3;

  function txt(v) { return (v === null || v === undefined) ? '' : String(v); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function esc(v) { return txt(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
  function nl(v) { return esc(v).replace(/\r?\n/g, '<br>'); }
  function isDate(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(txt(v));
    if (!m) return false;
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
  }
  function isYm(v) { var m = /^(\d{4})-(\d{2})$/.exec(txt(v)); return !!m && +m[2] >= 1 && +m[2] <= 12; }
  function addMonthsYm(ym, n) {
    var t = (+ym.slice(0, 4)) * 12 + (+ym.slice(5, 7) - 1) + n;
    return Math.floor(t / 12) + '-' + pad(t % 12 + 1);
  }
  function addDays(d, n) {
    var x = new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) + n * 86400000);
    return x.getUTCFullYear() + '-' + pad(x.getUTCMonth() + 1) + '-' + pad(x.getUTCDate());
  }
  function monthEnd(ym) { return addDays(addMonthsYm(ym, 1) + '-01', -1); }
  var WD = ['日', '月', '火', '水', '木', '金', '土'];
  function jp(d) { return isDate(d) ? (+d.slice(0, 4)) + '年' + (+d.slice(5, 7)) + '月' + (+d.slice(8, 10)) + '日' : ''; }
  function jpw(d) { return isDate(d) ? jp(d) + '（' + WD[new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10))).getUTCDay()] + '）' : ''; }
  function md(d) { return isDate(d) ? (+d.slice(5, 7)) + '/' + (+d.slice(8, 10)) : ''; }
  function jpYm(ym) { return isYm(ym) ? (+ym.slice(0, 4)) + '年' + (+ym.slice(5, 7)) + '月' : ''; }
  function uniq(a) { var s = {}, o = []; (a || []).forEach(function (x) { x = txt(x); if (x && !s[x]) { s[x] = 1; o.push(x); } }); return o; }
  function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /* ── 年度 ── start: 年度の始まりの月（既定4） */
  function fyOf(date, start) { var s = start || 4; return (+date.slice(0, 4)) - ((+date.slice(5, 7)) < s ? 1 : 0); }
  function fyRange(fy, start) {
    var s = start || 4, from = fy + '-' + pad(s), months = [];
    for (var i = 0; i < 12; i++) months.push(addMonthsYm(from, i));
    return { fy: fy, from: from + '-01', to: monthEnd(months[11]), months: months, label: fy + '年度', when: jpYm(months[0]) + '〜' + jpYm(months[11]) };
  }

  /* ── 一次資料 ── loc: 所在地の市の資料（ほかの市の施設では、その市の資料を確かめる） */
  var SRC = {
    s37: { t: '指定居宅サービス等の事業の人員、設備及び運営に関する基準（平成11年厚生省令第37号）', u: 'https://laws.e-gov.go.jp/law/411M50000100037' },
    k25: { t: '同基準の解釈通知（平成11年老企第25号）令和3年度改定の新旧対照表', u: 'https://www.mhlw.go.jp/content/12404000/000772386.pdf' },
    k25b: { t: '同基準の解釈通知（平成11年老企第25号）令和6年度改定の新旧対照表', u: 'https://www.mhlw.go.jp/content/12300000/001227935.pdf' },
    qa6: { t: '令和6年度介護報酬改定に関するQ&A Vol.1（令和6年3月15日）問155〜162 認知症介護基礎研修の義務付け', u: 'https://www.mhlw.go.jp/content/001227740.pdf' },
    qa3: { t: '令和3年度介護報酬改定に関するQ&A Vol.3（令和3年3月26日）問3〜5・7 認知症介護基礎研修の義務づけ', u: 'https://www.mhlw.go.jp/content/000763822.pdf' },
    s34: { t: '指定地域密着型サービスの事業の人員、設備及び運営に関する基準（平成18年厚生労働省令第34号）', u: 'https://laws.e-gov.go.jp/law/418M60000100034' },
    fire: { t: '消防法施行規則（昭和36年自治省令第6号）', u: 'https://laws.e-gov.go.jp/law/336M50000008006' },
    flood: { t: '水防法（昭和24年法律第193号）', u: 'https://laws.e-gov.go.jp/law/324AC0000000193' },
    yuryo: { t: '有料老人ホームの設置運営標準指導指針（厚生労働省・最終改正 令和6年12月6日）', u: 'https://www.mhlw.go.jp/content/12300000/001751265.pdf' },
    city: { t: '熊本市有料老人ホーム設置運営指導指針', u: 'https://www.city.kumamoto.jp/kiji0032329/3_2329_up_ng2zok0z.pdf', loc: '熊本市' },
    cityG: { t: '熊本市 有料老人ホーム集団指導資料（令和8年4月）', u: 'https://www.city.kumamoto.jp/kiji00343142/3_43142_up_7vuzagao.pdf', loc: '熊本市' }
  };
  /* 資料の一覧。muni（施設情報の所在地の市）が書いてあって市の資料の市と違う時は、その行に other を付ける（画面が「所在地の市の資料を確かめてください」と出す） */
  function sources(muni) {
    return Object.keys(SRC).map(function (k) {
      var s = SRC[k];
      return { key: k, title: s.t, url: s.u, checked: CHECKED, loc: txt(s.loc), other: !!(s.loc && txt(muni) && txt(muni) !== s.loc) };
    });
  }

  /* ── いつから必要になったか（2027-01-01 本人指示）──
     もとの資料は SRC（ひな形のもと・紙に出る）と分けて持つ。項目ごとの値は TEMPLATE の since[事業所の種類]:
       [種類, 努力義務の開始（無ければ ''）, 必要になった日, 資料の鍵, 条, 添える一言]
       種類 rule = 省令・法律で義務になった日／guide = 有料老人ホームの国の指導指針の適用日／
            old = 前からある定め（始まりの日は未確認）。日付は、原文でその定めがあることを確かめた、いちばん古い日（空なら（未記録）を出さない） */
  var SINCE_CHECKED = '2027-01-01';                 /* 時期の資料を確かめた日 */
  var SRC_SINCE = {
    r3: { t: '指定居宅サービス等の事業の人員、設備及び運営に関する基準 令和3年4月1日施行の版（令和3年厚生労働省令第9号の附則）', u: 'https://laws.e-gov.go.jp/api/2/law_data/411M50000100037_20210401_503M60000100009?response_format=xml' },
    y3: { t: '有料老人ホームの設置運営標準指導指針について（令和3年4月1日 老発0401第14号）', u: 'https://www.mhlw.go.jp/content/000934510.pdf' },
    y30: { t: '有料老人ホームの設置運営標準指導指針について（平成30年4月2日 老発0402第1号・消防庁の事務連絡の別添）', u: 'https://www.fdma.go.jp/laws/tutatsu/assets/300426_jimurenraku.pdf' },
    s34v: { t: '指定地域密着型サービスの基準 平成28年4月1日施行の版', u: 'https://laws.e-gov.go.jp/api/2/law_data/418M60000100034_20160401_428M60000100014?response_format=xml' },
    flood17: { t: '水防法 平成29年6月19日施行の版', u: 'https://laws.e-gov.go.jp/api/2/law_data/324AC0000000193_20170619_429AC0000000031?response_format=xml' },
    fire17: { t: '消防法施行規則 平成29年4月1日施行の版', u: 'https://laws.e-gov.go.jp/api/2/law_data/336M50000008006_20170401_429M60000008004?response_format=xml' },
    s37v16: { t: '指定居宅サービス等の事業の人員、設備及び運営に関する基準 平成28年4月1日施行の版', u: 'https://laws.e-gov.go.jp/api/2/law_data/411M50000100037_20160401_428M60000100014?response_format=xml' }
  };
  function sinceSources() {
    return Object.keys(SRC_SINCE).map(function (k) { return { key: k, title: SRC_SINCE[k].t, url: SRC_SINCE[k].u, checked: SINCE_CHECKED }; });
  }
  var R3 = '令和3年厚生労働省令第9号', Y3 = '国の指針（令和3年4月1日 老発0401第14号）令和3年7月1日適用', Y30 = '国の指針（平成30年4月2日 老発0402第1号）平成30年7月1日適用';
  function sinceR3(no, memo) { return ['rule', '2021-04-01', '2024-04-01', 'r3', R3 + ' 附則第' + no + '条', memo || '']; }   /* 3年の努力義務の後に義務 */
  function sinceY3(memo) { return ['guide', '', '2021-07-01', 'y3', Y3, memo || '']; }
  var SINCE_Y30 = ['guide', '', '2018-07-01', 'y30', Y30, ''];
  var SINCE_Y30_OLD = ['old', '', '2018-07-01', 'y30', '平成30年7月1日適用の指針に、改正の前からある定めとして載っている', ''];
  var SINCE_HARASS = ['rule', '', '2021-04-01', 'r3', R3 + '（経過措置なし）', '義務は方針の明確化と周知・啓発。研修の回数は当事業所の決め'];
  var SINCE_FIRE = ['old', '', '2017-04-01', 'fire17', '消防法施行規則 第3条第10項（平成29年4月1日施行の版に同じ定め）', ''];
  var SINCE_FLOOD = ['rule', '', '2017-06-19', 'flood17', '水防法 第15条の3（平成29年6月19日施行）', '市の地域防災計画に名前が載った施設だけ。訓練の結果の報告は令和3年7月15日から'];

  /* ── ひな形 ──
     by[事業所の種類] = [年の回数, 原文に回数があるか(1/0), 原文の言い方, 資料の鍵（複数は , で区切る）, 条・項]
     回数が 0 の物は、条件に当たる事業所だけが画面の設定で足す（cond に条件を書く）。
     since[事業所の種類]: いつから必要になったか（上の説明）。
     hire: [入職からの日数, 必ず(1)／望ましい(0)]。once: 1人1回きり。mon: 1回目の予定の月の既定。
     委員会（type c）で cmt のある物は、職員マスタの委員会の記号。回数は cmt-meet-calc.js の周期から出すので、ここの回数は周期が読めない時の控え。 */
  var TEMPLATE = [
    { code: 'c_restraint', type: 'c', cmt: 'restraint', label: '身体的拘束等の適正化のための対策を検討する委員会', mon: 6,
      since: { facility: SINCE_Y30 },
      by: { facility: [4, 1, '三月に一回以上', 'yuryo,city', '国の指針 9(7)イ・市の指針 10(7)イ'] } },
    { code: 'c_abuse', type: 'c', cmt: 'abuse', label: '虐待の防止のための対策を検討する委員会', mon: 9,
      since: { facility: sinceY3(), visit: sinceR3(2), day: sinceR3(2) },
      by: { facility: [2, 0, '定期的に', 'yuryo,city', '国の指針 9(4)・市の指針 10(4)'], visit: [2, 0, '定期的に', 's37,k25', '基準 第37条の2第1号・通知 第3の一の3(31)①'], day: [2, 0, '定期的に', 's37', '基準 第105条（第37条の2の準用）'] } },
    { code: 'c_infection', type: 'c', cmt: 'infection', label: '感染症の予防及びまん延の防止のための対策を検討する委員会', mon: 9,
      since: { facility: sinceY3(), visit: sinceR3(4), day: sinceR3(4) },
      by: { facility: [2, 1, 'おおむね六月に一回以上', 'yuryo,city', '国の指針 8(7)イ・市の指針 9(7)イ'], visit: [2, 1, 'おおむね六月に一回以上', 's37,k25', '基準 第31条第3項第1号・通知 第3の一の3(23)②イ'], day: [2, 1, 'おおむね六月に一回以上', 's37', '基準 第104条第2項第1号'] } },
    { code: 'c_accident', type: 'c', cmt: 'accident', label: '事故発生の防止のための委員会', mon: 6,
      since: { facility: SINCE_Y30_OLD },
      by: { facility: [4, 0, '定期的に', 'yuryo,city', '国の指針 12(8)・市の指針 13(8)'] } },
    { code: 'c_kondan', type: 'c', cmt: 'kondan', label: '運営懇談会', mon: 9,
      since: { facility: SINCE_Y30_OLD },
      by: { facility: [2, 0, '回数の定めなし（定期的に開く）', 'yuryo,city,cityG', '国の指針 8(11)・市の指針 9(11)'] } },
    { code: 'c_suishin', type: 'c', label: '運営推進会議', mon: 9, local: 1,
      since: { day: ['rule', '', '2016-04-01', 's34v', '地域密着型の基準 第34条（平成28年4月1日施行）', ''] },
      by: { day: [2, 1, 'おおむね六月に一回以上', 's34', '地域密着型の基準 第34条'] }, cond: '地域密着型通所介護の事業所だけ',
      agenda: ['活動の状況の報告（利用の人数・行事・事故とヒヤリハット）', '出席した方からの評価・要望・助言', '前回の要望への対応の報告'] },

    { code: 't_abuse', type: 't', label: '虐待防止の研修', mon: 6, hire: [HIRE_DAYS, 1],
      since: { facility: sinceY3('定期的な研修の形になった日。虐待防止の研修そのものは前からある'), visit: sinceR3(2), day: sinceR3(2) },
      by: { facility: [1, 0, '定期的に', 'yuryo,city', '国の指針 9(4)・市の指針 10(4)'], visit: [1, 1, '年1回以上・新規採用時には必ず', 's37,k25', '基準 第37条の2第3号・通知 第3の一の3(31)③'], day: [1, 1, '年1回以上・新規採用時には必ず', 's37,k25', '基準 第105条（第37条の2の準用）'] },
      mat: ['虐待の5つの種類（身体的・心理的・性的・経済的・介護の放棄）と、不適切なケアとの境目', '当事業所の虐待防止の指針の読み合わせ', '気づいた時の相談・通報の窓口と流れ', '職員のセルフチェックと、疲れ・いら立ちへの気づき', '架空の場面を使った話し合い'],
      quiz: [['利用者のためを思ってした強い口調の注意は、虐待に当たることはない。', 0], ['虐待かもしれないと気づいた時は、確かでなくても、決められた窓口へ相談・通報する。', 1], ['必要な介護をしない・放っておくこと（介護の放棄）も、虐待の1つである。', 1]] },
    { code: 't_restraint', type: 't', label: '身体的拘束等の適正化の研修', mon: 7, hire: [HIRE_DAYS, 0],
      since: { facility: SINCE_Y30 },
      by: { facility: [1, 0, '定期的に', 'yuryo,city', '国の指針 9(7)ハ・市の指針 10(7)ハ'] }, note: '介護保険施設・特定施設では年2回以上と新規採用時とされている',
      mat: ['身体拘束に当たる行為の例（柵で囲む・ベルト・つなぎ服・言葉で動きを止める・薬で抑える）', 'やむを得ない時の3つの要件（切迫性・非代替性・一時性）と手続き', '行った時の記録（様子・時間・心身の状況・理由）とご家族への説明', '当事業所の指針の読み合わせ', '拘束をしないための工夫の出し合い'],
      quiz: [['ベッドを柵で囲んで、自分で降りられないようにすることは、身体拘束に当たる。', 1], ['やむを得ず身体拘束を行えるのは、切迫性・非代替性・一時性の3つをすべて満たす時だけである。', 1], ['身体拘束を行った時、ご家族の同意があれば記録は要らない。', 0]] },
    { code: 't_infection', type: 't', label: '感染症の予防及びまん延の防止のための研修', mon: 10, hire: [HIRE_DAYS, 0],
      since: { facility: sinceY3(), visit: sinceR3(4), day: sinceR3(4) },
      by: { facility: [1, 0, '定期的に', 'yuryo,city', '国の指針 8(7)ハ・市の指針 9(7)ハ'], visit: [1, 1, '年1回以上', 's37,k25', '基準 第31条第3項第3号・通知 第3の一の3(23)②ハ'], day: [1, 1, '年1回以上', 's37', '基準 第104条第2項第3号'] },
      mat: ['標準予防策（手洗い・手指消毒・手袋・マスク・エプロンの着け外し）', '嘔吐物・排泄物の片づけ方と消毒', '感染症が疑われる時の連絡の流れと、広げないための動き', '当事業所の指針の読み合わせ', '流行する時期の前の備え（物品の数・置き場所）'],
      quiz: [['手袋を外した後は、手洗いや手指消毒は要らない。', 0], ['嘔吐物を片づける時は、使い捨ての手袋・マスク・エプロンを着ける。', 1], ['感染症が疑われる時は、決められた連絡先へすぐに知らせる。', 1]] },
    { code: 't_bcp', type: 't', label: '業務継続計画（BCP）の研修', mon: 11, hire: [HIRE_DAYS, 0],
      since: { facility: sinceY3(), visit: sinceR3(3), day: sinceR3(3) },
      by: { facility: [1, 0, '定期的に', 'yuryo,city', '国の指針 8(5)ロ・市の指針 9(5)ロ'], visit: [1, 1, '定期的に（年1回以上）', 's37,k25', '基準 第30条の2第2項・通知 第3の一の3(22)③'], day: [1, 1, '定期的に（年1回以上）', 's37', '基準 第105条（第30条の2の準用）'] },
      mat: ['業務継続計画の読み合わせ（災害・感染症）', '連絡の方法と、集まる基準', '優先して続ける仕事と、止める仕事', '備蓄の置き場所と数', '自分の役割の確かめ'],
      quiz: [['業務継続計画は、災害や感染症の時にも大事な仕事を続けるための計画である。', 1], ['災害の時の連絡の方法と集まる基準は、計画を読まなくても、その時に決めればよい。', 0], ['備蓄の置き場所と数は、職員が知っておく必要がある。', 1]] },
    { code: 't_accident', type: 't', label: '事故発生の防止のための研修', mon: 2,
      since: { facility: SINCE_Y30_OLD },
      by: { facility: [1, 0, '定期的に', 'yuryo,city', '国の指針 12(8)・市の指針 13(8)'] },
      mat: ['この1年の事故とヒヤリハットの振り返り（種類・時間帯・場所）', '報告の書き方と、報告する理由（責めるためではなく、次を防ぐため）', '事故が起きた時の動きと連絡の流れ', '起きやすい場面と、防ぐ工夫', '当事業所の指針の読み合わせ'],
      quiz: [['けがが無かったヒヤリハットは、報告しなくてよい。', 0], ['事故が起きた時は、まず利用者の安全を確かめ、決められた手順で連絡する。', 1], ['事故の報告は、起こした人を責めるためのものである。', 0]] },
    { code: 't_harassment', type: 't', label: 'ハラスメント防止の研修', mon: 1, noNeed: 1,   /* 基準の定めは方針の明確化と周知・啓発で、研修の開催そのものではないので、（未記録）は出さない（時期の記載は出す） */
      since: { facility: sinceY3(), visit: SINCE_HARASS, day: SINCE_HARASS },
      by: { facility: [1, 0, '方針の明確化と周知・啓発（研修の回数の定めなし）', 'yuryo', '国の指針 7(3)二'], visit: [1, 0, '方針の明確化と周知・啓発（研修の回数の定めなし）', 's37', '基準 第30条第4項'], day: [1, 0, '方針の明確化と周知・啓発（研修の回数の定めなし）', 's37', '基準 第101条第4項'] },
      mat: ['当事業所のハラスメント防止の方針', '職場のハラスメントに当たる言動の例', '利用者・ご家族からのひどい言動への対応', '相談の窓口と、相談した人を守る決まり'],
      quiz: [['利用者やご家族からのひどい言動も、相談してよい。', 1], ['ハラスメントを受けた・見た時の相談の窓口が決められている。', 1], ['相談した人が不利益な扱いを受けても仕方がない。', 0]] },
    { code: 't_dementia', type: 't', label: '認知症介護基礎研修', once: 1, hire: [ONCE_DAYS, 1],
      since: { facility: sinceY3(), day: sinceR3(5, '新しく入った方は採用後1年まで（解釈通知）') },
      by: { facility: [0, 1, '資格の無い方に受けさせる', 'yuryo', '国の指針 7(2)二'], day: [0, 1, '採用後1年を経過するまでに', 's37,k25,qa6', '基準 第101条第3項・Q&A 問159'] },
      note: '医療・福祉の資格の無い、介護に直接たずさわる方が対象（ヘルパー3級・社会福祉主事だけの方も対象）。修了証の写しを添付に残す' },

    { code: 'd_infection', type: 'd', label: '感染症の訓練（発生した時の動きの確かめ）', mon: 10,
      since: { facility: sinceY3(), visit: sinceR3(4), day: sinceR3(4) },
      by: { facility: [1, 0, '定期的に', 'yuryo,city', '国の指針 8(7)ハ・市の指針 9(7)ハ'], visit: [1, 1, '年1回以上', 's37,k25', '基準 第31条第3項第3号・通知 第3の一の3(23)②ハ'], day: [1, 1, '年1回以上', 's37', '基準 第104条第2項第3号'] },
      note: '業務継続計画（感染症）の訓練と一体で行ってよい',
      mat: ['想定（例: 利用者1名に発熱と嘔吐）', '連絡の流れの確かめ', '防護具の着け外しの実技', '区域を分ける動き・ケアの順番', '終わった後の気づきの出し合い'] },
    { code: 'd_bcp', type: 'd', label: '業務継続計画（BCP）の訓練', mon: 11,
      since: { facility: sinceY3(), visit: sinceR3(3), day: sinceR3(3) },
      by: { facility: [1, 0, '定期的に', 'yuryo,city', '国の指針 8(5)ロ・市の指針 9(5)ロ'], visit: [1, 1, '定期的に（年1回以上）', 's37,k25', '基準 第30条の2第2項・通知 第3の一の3(22)④'], day: [1, 1, '定期的に（年1回以上）', 's37', '基準 第105条（第30条の2の準用）'] },
      note: '感染症の訓練・非常災害の訓練と一体で行ってよい',
      mat: ['想定（例: 夜間の地震で停電）', '連絡網を実際に回す', '役割ごとの動きの確かめ', '備蓄と持ち出す物の確かめ', '計画の直す所の出し合い'] },
    { code: 'd_fire', type: 'd', label: '消火・避難の訓練（消防計画）', mon: 5,
      since: { facility: SINCE_FIRE, day: SINCE_FIRE },
      by: { facility: [2, 1, '年二回以上', 'fire,cityG', '消防法施行規則 第3条第10項'], day: [2, 1, '年二回以上', 'fire', '消防法施行規則 第3条第10項'] },
      cond: '防火管理者を置く事業所（通所は収容人員30人以上）。当たらない事業所は回数を0にする', note: '市の立入検査では、うち1回は夜間を想定しているかを見られる',
      mat: ['想定（出火の場所・時刻。うち1回は夜間）', '通報・初期消火・避難誘導の役割', '避難の経路と集まる場所', '消火器・火災報知設備の使い方', '終わった後の気づき（かかった時間・困った所）'] },
    { code: 'd_disaster', type: 'd', label: '非常災害の訓練（地震・風水害）', mon: 9,
      since: { facility: sinceY3(), day: ['old', '', '2016-04-01', 's37v16', '基準 第103条（平成28年4月1日施行の版に同じ定め）', ''] },
      by: { facility: [1, 0, '定期的に', 'yuryo,city', '国の指針 8(6)・市の指針 9(6)'], day: [1, 0, '定期的に', 's37', '基準 第103条'] },
      note: '消火・避難の訓練と一体で行ってよい',
      mat: ['想定（地震・大雨・台風）', '非常災害の計画と連絡の体制の確かめ', '避難する場所・経路・持ち出す物', '地域・関係機関との連携'] },
    { code: 'd_emergency', type: 'd', label: '緊急時の対応の訓練（急変・事故）', mon: 12,
      since: { facility: SINCE_Y30_OLD },
      by: { facility: [1, 0, '定期的に', 'yuryo,city', '国の指針 8(8)・市の指針 9(8)'] },
      mat: ['想定（例: 夜間に入居者が倒れている）', '観察と救急要請の判断', '連絡の順番（医療機関・ご家族・管理者）', '救急隊へ渡す紙の出し方', '終わった後の気づき'] },
    { code: 'd_flood', type: 'd', label: '洪水・土砂災害の避難の訓練（避難確保計画）', mon: 6,
      since: { facility: SINCE_FLOOD, day: SINCE_FLOOD },
      by: { facility: [0, 1, '計画に基づき行う', 'flood', '水防法 第15条の3'], day: [0, 1, '計画に基づき行う', 'flood', '水防法 第15条の3'] },
      cond: '市の地域防災計画に名前が載った施設だけ。当たる事業所は回数を1にする',
      mat: ['想定（川の水位・避難の情報）', '避難を始める基準と避難先', '移動の手段と人の割り当て', '市への訓練の報告'] }
  ];
  function tplOf(code) { for (var i = 0; i < TEMPLATE.length; i++) if (TEMPLATE[i].code === code) return TEMPLATE[i]; return null; }

  /* ── 施設情報の節 annualPlan の読み方 ──
     { items: { '<記号>': { facility: 回数, visit: 回数, day: 回数 } }, lateDays: 1〜180, hireDays: 1〜365 }
     崩れた欄は捨てて bad に場所を返す（画面は残りで動く・貼る前の確かめは bad が空であること） */
  function sectionOf(sec) {
    var out = { items: {}, lateDays: 0, hireDays: 0, bad: [] };
    if (sec === null || sec === undefined) return out;
    if (typeof sec !== 'object' || Array.isArray(sec)) { out.bad.push('annualPlan'); return out; }
    Object.keys(sec).forEach(function (k) {
      if (k.charAt(0) === '_') return;
      if (k === 'lateDays' || k === 'hireDays') {
        var v = sec[k], max = k === 'lateDays' ? 180 : 365;
        if (typeof v === 'number' && Math.floor(v) === v && v >= 1 && v <= max) out[k] = v; else out.bad.push('annualPlan.' + k);
      } else if (k === 'items') {
        if (!sec.items || typeof sec.items !== 'object' || Array.isArray(sec.items)) { out.bad.push('annualPlan.items'); return; }
        Object.keys(sec.items).forEach(function (code) {
          var t = tplOf(code), it = sec.items[code];
          if (!t || t.cmt || !it || typeof it !== 'object' || Array.isArray(it)) { out.bad.push('annualPlan.items.' + code); return; }
          var o = {}, ok = true;
          Object.keys(it).forEach(function (s) {
            if (SITES.indexOf(s) < 0 || N_OK.indexOf(it[s]) < 0) { ok = false; out.bad.push('annualPlan.items.' + code + '.' + s); } else o[s] = it[s];
          });
          if (ok && Object.keys(o).length) out.items[code] = o;
        });
      } else out.bad.push('annualPlan.' + k);
    });
    return out;
  }
  function checkSection(sec) { return sectionOf(sec).bad; }

  /* ── 画面の設定（共通 DB の cfg の記録の body）の読み方 ──
     { start: 年度の始まりの月, watchFrom: 見張りを始める日, n: { 記号: { 事業所: 回数 } }, mon: { 記号: 月 }, lateDays, hireDays,
       exempt: { 記号: [職員id] }, extra: [{ code:'u_…', type:'t'|'d', label, n:{…}, mon, hire:0|1 }] } */
  function normCfg(b) {
    var out = { start: 4, watchFrom: '', n: {}, mon: {}, lateDays: 0, hireDays: 0, exempt: {}, extra: [] };
    if (!b || typeof b !== 'object' || Array.isArray(b)) return out;
    if (typeof b.start === 'number' && b.start >= 1 && b.start <= 12 && Math.floor(b.start) === b.start) out.start = b.start;
    if (isDate(b.watchFrom)) out.watchFrom = b.watchFrom;
    if (typeof b.lateDays === 'number' && b.lateDays >= 1 && b.lateDays <= 180) out.lateDays = Math.floor(b.lateDays);
    if (typeof b.hireDays === 'number' && b.hireDays >= 1 && b.hireDays <= 365) out.hireDays = Math.floor(b.hireDays);
    var codeOk = function (c) { return /^[A-Za-z0-9_]{1,32}$/.test(c); };
    if (Array.isArray(b.extra)) b.extra.slice(0, EXTRA_MAX).forEach(function (x) {
      if (!x || typeof x !== 'object' || !/^u_[a-z0-9]{4,12}$/.test(txt(x.code)) || (x.type !== 't' && x.type !== 'd')) return;
      var label = txt(x.label).replace(/[\r\n\t]/g, ' ').trim().slice(0, 40);
      if (!label || out.extra.some(function (y) { return y.code === x.code; })) return;
      out.extra.push({ code: x.code, type: x.type, label: label, hire: x.hire === 1 ? 1 : 0 });
    });
    var known = function (c) { return !!tplOf(c) || out.extra.some(function (y) { return y.code === c; }); };
    if (b.n && typeof b.n === 'object' && !Array.isArray(b.n)) Object.keys(b.n).forEach(function (c) {
      var it = b.n[c], o = {};
      if (!codeOk(c) || !known(c) || !it || typeof it !== 'object') return;
      SITES.forEach(function (s) { if (N_OK.indexOf(it[s]) >= 0) o[s] = it[s]; });
      if (Object.keys(o).length) out.n[c] = o;
    });
    if (b.mon && typeof b.mon === 'object' && !Array.isArray(b.mon)) Object.keys(b.mon).forEach(function (c) {
      var m = b.mon[c];
      if (codeOk(c) && known(c) && typeof m === 'number' && m >= 1 && m <= 12 && Math.floor(m) === m) out.mon[c] = m;
    });
    if (b.exempt && typeof b.exempt === 'object' && !Array.isArray(b.exempt)) Object.keys(b.exempt).forEach(function (c) {
      if (!codeOk(c) || !Array.isArray(b.exempt[c])) return;
      var ids = uniq(b.exempt[c]).filter(function (x) { return x.length <= 64; }).slice(0, 500);
      if (ids.length) out.exempt[c] = ids;
    });
    return out;
  }

  /* ── 事業所ごとの項目の一覧 ──
     ctx: { sec（sectionOf の答え）, cfg（normCfg の答え）, cmtDefs: [{code,label,alias,kind,sites,inactive}]（職員マスタの委員会）,
            cmtMonths: fn(記号)→周期の月数, dayLocal: 通所が地域密着型か, all: 回数0の物も返す（設定の表） }
     答え: [{ code, type, label, alias, cmt, n, fixed, words, src:[鍵], clause, note, cond, from: 'tpl'|'fac'|'cfg'|'cmt', base（ひな形の回数）, mon, hire, once, extra,
              since: { kind, soft, must, from, src, clause, note } | null（いつから必要になったか）}] */
  function nOf(code, site, base, ctx) {
    var cfg = ctx && ctx.cfg, sec = ctx && ctx.sec;
    if (sec && !Array.isArray(sec.bad)) sec = sectionOf(sec);       /* 施設情報をそのまま渡された時も、形を確かめた値だけを使う */
    if (cfg && cfg.n[code] && has(cfg.n[code], site)) return { n: cfg.n[code][site], from: 'cfg' };
    if (sec && sec.items[code] && has(sec.items[code], site)) return { n: sec.items[code][site], from: 'fac' };
    return { n: base, from: 'tpl' };
  }
  /* 時期の読み方。from: （未記録）を出し始める日（noNeed の項目は空＝出さない）。ひな形にその事業所の時期が無い項目は null */
  function sinceOf(t, site) {
    var a = t && t.since && has(t.since, site) ? t.since[site] : null;
    return a ? { kind: a[0], soft: a[1], must: a[2], from: t.noNeed ? '' : a[2], src: a[3], clause: a[4], note: a[5] } : null;
  }
  function itemsFor(site, ctx) {
    ctx = ctx || {};
    var out = [], defs = Array.isArray(ctx.cmtDefs) ? ctx.cmtDefs : [], seenCmt = {};
    var defOf = function (c) { for (var i = 0; i < defs.length; i++) if (defs[i] && defs[i].code === c) return defs[i]; return null; };
    var monOf = function (t) { return (ctx.cfg && ctx.cfg.mon[t.code]) || t.mon || 0; };
    TEMPLATE.forEach(function (t) {
      var by = t.by[site];
      if (t.local && !ctx.dayLocal && !ctx.all) return;
      if (t.cmt) {
        var d = defOf(t.cmt);
        seenCmt[t.cmt] = 1;
        var inSite = d ? (Array.isArray(d.sites) && d.sites.indexOf(site) >= 0) : !!by;
        if (!inSite && !by) return;
        var months = typeof ctx.cmtMonths === 'function' ? Number(ctx.cmtMonths(t.cmt)) || 0 : (by && by[0] ? 12 / by[0] : 0);
        if (d && d.inactive) months = 0;
        if (!inSite) months = 0;
        if (!months && !ctx.all) return;
        out.push({ code: t.code, type: 'c', cmt: t.cmt, label: txt(d && d.label) || t.label, alias: txt(d && d.alias), months: months, n: months ? 12 / months : 0,
          fixed: !!(by && by[1]), words: by ? by[2] : '', src: by ? by[3].split(',') : [], clause: by ? by[4] : '', note: txt(t.note), cond: txt(t.cond), from: 'cmt', base: by ? by[0] : 0, mon: monOf(t), since: sinceOf(t, site) });
        return;
      }
      if (!by) return;
      var r = nOf(t.code, site, by[0], ctx);
      if (t.local && !ctx.dayLocal) r = { n: 0, from: 'tpl' };
      if (!r.n && !t.once && !ctx.all) return;
      out.push({ code: t.code, type: t.type, cmt: '', label: t.label, alias: '', months: r.n ? 12 / r.n : 0, n: r.n, fixed: !!by[1], words: by[2], src: by[3].split(','), clause: by[4],
        note: txt(t.note), cond: txt(t.cond), from: r.from, base: by[0], mon: monOf(t), hire: t.hire || null, once: !!t.once, since: sinceOf(t, site) });
    });
    /* 職員マスタにあって、ひな形に無い委員会（事業所が足した委員会・認知症ケアの会議など）。対象の事業所に入っている物だけ */
    defs.forEach(function (d) {
      if (!d || seenCmt[d.code] || d.kind !== 'committee' || d.inactive || !(Array.isArray(d.sites) && d.sites.indexOf(site) >= 0)) return;
      var months = typeof ctx.cmtMonths === 'function' ? Number(ctx.cmtMonths(d.code)) || 0 : 0;
      if (!months && !ctx.all) return;
      out.push({ code: 'c_' + d.code, type: 'c', cmt: d.code, label: txt(d.label) || d.code, alias: txt(d.alias), months: months, n: months ? 12 / months : 0,
        fixed: false, words: txt(d.freq), src: [], clause: '', note: '', cond: '', from: 'cmt', base: 0, mon: 0, since: null });
    });
    /* 事業所が足した研修・訓練 */
    ((ctx.cfg && ctx.cfg.extra) || []).forEach(function (x) {
      var r = nOf(x.code, site, 0, ctx);
      if (!r.n && !ctx.all) return;
      out.push({ code: x.code, type: x.type, cmt: '', label: x.label, alias: '', months: r.n ? 12 / r.n : 0, n: r.n, fixed: false, words: '当事業所で決めた', src: [], clause: '',
        note: '', cond: '', from: 'cfg', base: 0, mon: (ctx.cfg.mon[x.code]) || 0, hire: x.hire ? [HIRE_DAYS, 0] : null, once: false, extra: true, since: null });
    });
    var ord = { c: 0, t: 1, d: 2 };
    return out.map(function (x, i) { x._i = i; return x; }).sort(function (a, b) { return ord[a.type] - ord[b.type] || a._i - b._i; });
  }
  /* 「要る回数」の文。原文に回数がある物はそのまま、無い物は「定期的に（当事業所は年n回）」 */
  function freqText(it) {
    if (it.once) return '1人1回（' + it.words + '）';
    var mine = it.n === 12 ? '毎月' : (it.n ? (it.type === 'c' && it.months ? (it.months === 12 ? '年1回' : it.months + 'か月に1回') : '年' + it.n + '回') : '行わない');
    if (!it.words) return mine;
    if (it.fixed && it.n === it.base) return it.words;
    return it.words + '（当事業所は' + mine + '）';
  }

  /* 西暦の日付を和暦の文にする（令和は 2019-05-01・平成は 1989-01-08 から。それより前は西暦の文・崩れた値は空） */
  function wareki(d) {
    if (!isDate(d)) return '';
    var g = d >= '2019-05-01' ? ['令和', 2018] : (d >= '1989-01-08' ? ['平成', 1988] : null);
    if (!g) return jp(d);
    var y = +d.slice(0, 4) - g[1];
    return g[0] + (y === 1 ? '元' : y) + '年' + (+d.slice(5, 7)) + '月' + (+d.slice(8, 10)) + '日';
  }
  /* 「いつから必要か」の長い文（ひな形と回数の表）。時期の無い項目は '' */
  function sinceText(it) {
    var s = it && it.since, t;
    if (!s) return '';
    if (s.kind === 'rule') t = wareki(s.must) + 'から義務' + (s.soft ? '（' + wareki(s.soft) + 'から' + wareki(addDays(s.must, -1)) + 'までは努力義務）' : '');
    else if (s.kind === 'guide') t = wareki(s.must) + 'から（国の指針の適用日）';
    else t = '前からある定め（始まりの日は未確認' + (s.must ? '。' + wareki(s.must) + 'には定めあり' : '') + '）';
    return t + (s.note ? '　' + s.note : '');
  }
  /* 短い文（年間の表の名前の下）。紙には出さないので、freqText には混ぜない */
  function sinceShort(it) {
    var s = it && it.since;
    if (!s) return '';
    if (s.kind === 'old') return '前からある定め';
    return jpYm(s.must.slice(0, 7)) + (s.kind === 'rule' ? 'から義務' : 'から（指針）');
  }

  /* ── 記録の読み方 ──
     rec: { id, kind: 'plan'|'held'|'past', item, date, body, rev }（共通 DB の anp_list の1行）
     body: { sites:[事業所], time, place, lead, content, mat, quiz:[[問い,答え0/1]×3], tg:[対象の職員id], att:[出席の職員id], others, discuss, decide,
             late:[{id,on,ok}], solo:1（1人ずつ受けた記録）, how, writer, note } */
  var TEXT_MAX = { time: 20, place: 60, lead: 60, content: 4000, mat: 8000, others: 400, discuss: 8000, decide: 4000, how: 40, writer: 40, note: 1000 };
  function normIds(a, max) { return uniq(Array.isArray(a) ? a : []).filter(function (x) { return x.length <= 64; }).slice(0, max || 300); }
  function normQuiz(q) {
    if (!Array.isArray(q)) return [];
    return q.slice(0, QUIZ_N).map(function (x) {
      var t = Array.isArray(x) ? txt(x[0]) : '', a = Array.isArray(x) ? x[1] : null;
      return [t.replace(/[\r\n\t]/g, ' ').trim().slice(0, 200), a === 1 || a === true ? 1 : 0];
    }).filter(function (x) { return !!x[0]; });
  }
  function normBody(b) {
    var out = {};
    if (!b || typeof b !== 'object' || Array.isArray(b)) return out;
    Object.keys(TEXT_MAX).forEach(function (k) { var v = txt(b[k]).slice(0, TEXT_MAX[k]); if (v.trim()) out[k] = v; });
    var sites = uniq(Array.isArray(b.sites) ? b.sites : []).filter(function (s) { return SITES.indexOf(s) >= 0; });
    if (sites.length) out.sites = sites;
    if (Array.isArray(b.tg)) out.tg = normIds(b.tg);
    if (Array.isArray(b.att)) out.att = normIds(b.att);
    var quiz = normQuiz(b.quiz);
    if (quiz.length) out.quiz = quiz;
    if (Array.isArray(b.late)) {
      var seen = {};
      out.late = b.late.filter(function (x) {
        if (!x || typeof x !== 'object' || !txt(x.id) || txt(x.id).length > 64 || !isDate(x.on) || seen[x.id]) return false;
        seen[x.id] = 1; return true;
      }).slice(0, 300).map(function (x) { return { id: txt(x.id), on: x.on, ok: x.ok === 0 ? 0 : 1 }; });
      if (!out.late.length) delete out.late;
    }
    if (b.solo === 1 || b.solo === true) out.solo = 1;
    return out;
  }
  function isHeld(r) { return !!r && (r.kind === 'held' || r.kind === 'past') && isDate(r.date); }
  /* 開いた回（その事業所の分）。1人ずつ受けた記録（solo）は回に数えない */
  function coversSite(r, site) { var s = r && r.body && r.body.sites; return !Array.isArray(s) || !s.length || s.indexOf(site) >= 0; }

  /* ── 年度の回（スロット） ──
     研修・訓練: 年度を 12/回数 か月ずつに区切り、区切りごとに1回。予定の月は mon（1回目の月の既定）から決め、期限はその月の末日。
       予定の記録（plan）がその区切りにあれば、その日付の月が予定の月になる。
     委員会: cmt-meet-calc.js の periods（始める月から周期ごと）の区切りをそのまま使い、期限は区切りの終わりの日。
     答え: [{ from, to, ym（表に置く月）, due（期限の日）, state: 'held'|'skip'|'plan'|'over'|'now'|'wait'|'off', held:[rec], plan: rec|null, skip: rec|null }]
       off = 見張りを始める日より前で記録が無い（数えない）。そのうち、期限が必要になった日（needFrom）以後の回には need: true を付ける
         （画面に（未記録）と出すだけの旗。state は off のまま＝札・年度の進み・紙の数は変わらない） */
  function classify(s, today, watchFrom, needFrom) {
    if (s.held.length) { s.state = 'held'; s.ym = s.held[0].date.slice(0, 7); return s; }
    if (s.skip) { s.state = 'skip'; return s; }
    if (s.due < today) { s.state = (watchFrom && s.due < watchFrom) ? 'off' : 'over'; if (s.state === 'off' && needFrom && s.due >= needFrom) s.need = true; return s; }
    s.state = s.plan ? 'plan' : (s.ym <= today.slice(0, 7) ? 'now' : 'wait');
    if (s.plan && s.ym === today.slice(0, 7)) s.now = true;
    return s;
  }
  function slotsOf(it, fyr, recs, today, site, watchFrom) {
    var out = [];
    if (!it || !it.n || it.once) return out;
    var len = 12 / it.n, first = fyr.months[0];
    var off = it.mon ? ((it.mon - (+first.slice(5, 7)) + 12) % 12) % len : len - 1;
    for (var k = 0; k < it.n; k++) {
      var fromYm = addMonthsYm(first, k * len), from = fromYm + '-01', to = monthEnd(addMonthsYm(fromYm, len - 1));
      var s = { from: from, to: to, ym: addMonthsYm(fromYm, off), due: '', held: [], plan: null, skip: null, state: '' };
      (recs || []).forEach(function (r) {
        if (!r || r.item !== it.code || !isDate(r.date) || r.date < from || r.date > to || !coversSite(r, site) || (r.body && r.body.solo)) return;
        if (isHeld(r)) s.held.push(r);
        else if (r.kind === 'plan' && (!s.plan || r.date < s.plan.date)) s.plan = r;
      });
      s.held.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      if (s.plan) s.ym = s.plan.date.slice(0, 7);
      s.due = monthEnd(s.ym);
      out.push(classify(s, today, watchFrom, it.since && it.since.from));
    }
    return out;
  }
  /* 委員会の回。periods: CmtMeetCalc.periods(始める月, 周期, 年度の終わりの日, 会議の記録) の答え。meets: その委員会の会議の記録。
     opt: { needFrom: 必要になった日, preBefore: 職員マスタの「始める月」の1日 }。preBefore より前に始まる区切り（pre: true）は、開催・未開催の記録が無ければ
     期限と見張りの日付に関わらず off（未開催に数えない）。（未記録）の旗は、期限が今日より前の回だけに付ける */
  function cmtSlots(periods, meets, fyr, today, watchFrom, opt) {
    var out = [], needFrom = opt && opt.needFrom, preBefore = opt && opt.preBefore;
    (periods || []).forEach(function (p) {
      if (!p || p.to < fyr.from || p.to > fyr.to) return;
      var s = { from: p.from, to: p.to, ym: p.to.slice(0, 7), due: p.to, held: (p.held || []).slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; }), plan: null, skip: p.skip || null, state: '' };
      (meets || []).forEach(function (m) { if (m && m.status === 'plan' && isDate(m.date) && m.date >= p.from && m.date <= p.to && (!s.plan || m.date < s.plan.date)) s.plan = m; });
      if (s.plan) s.ym = s.plan.date.slice(0, 7);
      classify(s, today, watchFrom, needFrom);
      if (preBefore && p.from < preBefore) {
        s.pre = true;
        if (!s.held.length && !s.skip) { s.state = 'off'; delete s.now; delete s.need; if (needFrom && s.due >= needFrom && s.due < today) s.need = true; }
      }
      /* 区切りは終わりの日で年度に当てるので、開いた日・予定の日が前の年度に入ることがある。その時は年度の最初の月のますに置く（日付は年も出す） */
      if (s.ym < fyr.months[0]) { s.ym = fyr.months[0]; s.early = true; }
      out.push(s);
    });
    return out;
  }
  /* （未記録）の回の一覧。rows: [{ it, slots }]。答え: [{ code, label, type, ym, due }]（月の順・同じ月は行の並びの順） */
  function needList(rows) {
    var out = [];
    (rows || []).forEach(function (r, i) {
      (r.slots || []).forEach(function (s) { if (s.state === 'off' && s.need) out.push({ i: i, v: { code: r.it.code, label: r.it.label, type: r.it.type, ym: s.ym, due: s.due } }); });
    });
    return out.sort(function (a, b) { return a.v.ym < b.v.ym ? -1 : (a.v.ym > b.v.ym ? 1 : a.i - b.i); }).map(function (x) { return x.v; });
  }
  /* 年間の表の1行のまとめ */
  function rowSum(slots) {
    var all = 0, done = 0, over = 0;
    (slots || []).forEach(function (s) { if (s.state === 'off') return; all++; if (s.state === 'held' || s.state === 'skip') { if (s.state === 'held') done++; } if (s.state === 'over') over++; });
    return { all: all, done: done, over: over };
  }

  /* ── 職員 ── row: { id, name, kana, hireDate, retireDate, onLeave, siteFacility, siteVisit, siteDay, qualsJson（資格の名前の一覧） } */
  function onAt(row, date) {
    if (!row || !txt(row.id)) return false;
    if (isDate(row.hireDate) && row.hireDate > date) return false;
    if (isDate(row.retireDate) && row.retireDate < date) return false;
    return true;
  }
  function sitesOfStaff(row) {
    var o = [];
    if (row && row.siteFacility === true) o.push('facility');
    if (row && row.siteVisit === true) o.push('visit');
    if (row && row.siteDay === true) o.push('day');
    return o;
  }
  /* 対象者（その日に在籍していて、回の事業所のどれかに所属している方）。exempt: 対象外にした職員id */
  function targets(rows, sites, date, exempt) {
    var ex = {}; (exempt || []).forEach(function (x) { ex[x] = 1; });
    return (rows || []).filter(function (r) {
      if (!onAt(r, date) || ex[r.id]) return false;
      var mine = sitesOfStaff(r);
      return (sites || []).some(function (s) { return mine.indexOf(s) >= 0; });
    }).map(function (r) { return txt(r.id); });
  }
  /* 認知症介護基礎研修が要らない資格（名前に含まれる語で見る）。当たらない方は「対象かもしれない方」として並べ、人が対象外にできる。
     一次資料（2026-12-26 に原文で確かめた）:
     ・解釈通知（老企第25号・SRC.k25b）: 看護師・准看護師・介護福祉士・介護支援専門員・実務者研修・初任者研修・生活援助従事者研修・介護職員基礎研修・
       訪問介護員1級と2級・社会福祉士・医師・歯科医師・薬剤師・理学療法士・作業療法士・言語聴覚士・精神保健福祉士・管理栄養士・栄養士・あん摩マッサージ師・はり師・きゅう師「等」
     ・令和6年度 Q&A Vol.1（SRC.qa6）問156: 柔道整復師・歯科衛生士は対象外でよい／問157: ヘルパー3級・社会福祉主事・民間の認知症関連の資格は対象／問155: 日本以外の国の資格は対象
     ・令和3年度 Q&A Vol.3（SRC.qa3）問4: 認知症介護実践者研修・実践リーダー研修・指導者研修の修了者は対象外でよい／問5: 認知症サポーターは対象／問7: EPA介護福祉士候補者などは対象
     ・資格の欄に「認知症介護基礎研修」と書いてある方は、もう受けた方として外す（義務は「受けさせる」こと・令和6年度 問159・161）
     ★名前で分からない物（養成施設・福祉系高校の卒業＝問3、福祉用具専門相談員＝国の資料に見当たらない）は、ここでは外さない（人が証明を見て対象外にする）。
     ★職員マスタの「選択肢」で足した資格は、職員の行に記号（x1 など）だけが入る。画面（anp.js の normStaff）が qualsNamed で選択肢の名前を付けてから渡す。
       共通 DB が古く選択肢が届かない時は名前が無いので、ここでは見分けられない（「まだ」と出る・人が対象外にする） */
  var QUAL_SKIP = /医師|歯科医|看護[師士]|准看|正看|介護福祉士|介護支援専門員|ケアマネ|実務者研修|初任者研修|生活援助従事者|介護職員基礎研修|社会福祉士|精神保健福祉士|理学療法士|作業療法士|言語聴覚士|栄養士|薬剤師|歯科衛生士|柔道整復師|柔整師|あん摩|按摩|あんま|マッサージ(指圧)?師|はり師|きゅう師|鍼灸|鍼師|灸師|認知症(介護)?(実践者|実践リーダー|指導者)|認知症介護実践研修|認知症介護基礎研修/;
  var QUAL_HELPER = /(ヘルパー|訪問介護員)/;
  /* 名前のどこかにあれば、その名前では外さない語（まだ資格でない・日本以外の国の資格・証明書で確かめる物）。
     令和3年度 問7（EPA介護福祉士候補者は対象）・令和6年度 問155（日本以外の国の資格は対象）・令和3年度 問3（養成施設は証明書で確かめる） */
  var QUAL_MOD_NOT = /候補|受講中|受講予定|未受講|在学|学生|見込|予定|受験|申請中|未修了|未取得|なし|無し|以外|養成(施設|校)|外国|海外|母国|本国|フィリピン|ベトナム|インドネシア|ミャンマー|ネパール|中国|韓国|タイ|モンゴル|カンボジア|スリランカ|バングラデシュ|インド|ブラジル|ペルー|台湾|中医/;
  /* 切れ端ごとに見て、その切れ端では外さない語（別の資格・資格でない仕事の名前）。令和6年度 問157・令和3年度 問5 */
  var QUAL_PART_NOT = /主事|獣医|サポーター|事務|補助|助手/;
  function qualNorm(name) {
    var t = txt(name);
    try { t = t.normalize('NFKC'); } catch (e) { /* 古い環境ではそのまま見る */ }
    return t;
  }
  /* 1つの名前に2つの資格が書いてあることがある（「訪問介護員（初任者研修）」「介護福祉士 社会福祉主事」）ので、
     空白・かっこ・区切りの記号で切って、切れ端のどれか1つでも当たれば外す。ヘルパー（訪問介護員）は1級・2級が書いてある時だけ */
  function qualNameSkip(name) {
    var raw = qualNorm(name), whole = raw.replace(/[\s　]+/g, '');
    if (!whole || QUAL_MOD_NOT.test(whole)) return false;
    if (QUAL_HELPER.test(whole) && /[12一二]級|(ヘルパー|訪問介護員)[12一二]$/.test(whole)) return true;   /* 末尾の数字は「ヘルパー1」の形だけ（取得の年の数字を級と読まない） */
    return raw.split(/[\s　()\[\]{}「」『』【】<>〈〉;:,、。\/・+＋→]+|及び|および|並びに|兼/).some(function (p) {
      return !!p && !QUAL_PART_NOT.test(p) && !QUAL_HELPER.test(p) && QUAL_SKIP.test(p);
    });
  }
  /* 職員マスタの資格の記号（staff-master-calc.js の QUAL_MAP）のうち、要らない資格に当たる物（社会福祉主事 swshuji・調理師 cook は入れない） */
  var QUAL_CODE_SKIP = { cw: 1, jitsumu: 1, shonin: 1, helper1: 1, helper2: 1, kiso: 1, cm: 1, nurse: 1, anurse: 1, pt: 1, ot: 1, sw: 1, pharm: 1, dietitian: 1 };
  /* 職員マスタに初めからある資格の記号（staff-master-calc.js の ENUMS.qualCodes の18個）。記号で決まるので、選択肢の名前は見ない */
  var QUAL_CODE_BUILTIN = { swshuji: 1, cook: 1, none: 1, other: 1 };
  Object.keys(QUAL_CODE_SKIP).forEach(function (k) { QUAL_CODE_BUILTIN[k] = 1; });
  /* 職員マスタの「選択肢」で足した資格（歯科衛生士など）は、職員の行に記号（x1 など）だけが入る。
     共通 DB の読み口（anp_staff・統合 0270）が返す選択肢 qualOpts: [{code, label}] から、記号 → 名前 の表を作る。
     初めからある記号は入れない（選択肢で名前を書き換えても、判定は記号のまま）。形の違う物は飛ばす。無ければ空の表 */
  function qualOptMap(opts) {
    var m = {};
    (Array.isArray(opts) ? opts : []).forEach(function (o) {
      if (!o || typeof o !== 'object' || typeof o.code !== 'string' || typeof o.label !== 'string') return;
      var c = o.code.trim(), l = o.label.trim();
      if (!/^[A-Za-z0-9_]{1,24}$/.test(c) || !l || l.length > 60 || own(QUAL_CODE_BUILTIN, c) || own(m, c)) return;
      m[c] = l;
    });
    return m;
  }
  /* 職員の資格の並びに、選択肢の名前を付けた写しを返す（元の並びは変えない）。名前をもう持つ物・初めからある記号・表に無い記号はそのまま */
  function qualsNamed(quals, map) {
    return (Array.isArray(quals) ? quals : []).map(function (x) {
      if (!x || typeof x !== 'object' || Array.isArray(x)) return x;
      var c = txt(x.code).trim();
      if (!c || own(QUAL_CODE_BUILTIN, c) || txt(x.label).trim() || txt(x.name).trim() || !map || !own(map, c)) return x;
      var o = {}; Object.keys(x).forEach(function (k) { o[k] = x[k]; });
      o.label = map[c];
      return o;
    });
  }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }   /* 継いだ鍵（constructor・toString など）を記号と読まない */
  function hasCareQual(row) {
    var q = row && row.quals;
    return Array.isArray(q) && q.some(function (x) {
      if (x && typeof x === 'object') return own(QUAL_CODE_SKIP, txt(x.code)) || qualNameSkip(x.name) || qualNameSkip(x.label);
      return qualNameSkip(x);
    });
  }

  /* 1つの回の出欠。答え: { tg, att, late:[{id,on}], absent:[id], n, got } */
  function attendance(rec, rows, exempt) {
    var b = (rec && rec.body) || {}, att = normIds(b.att), lt = (b.late || []).filter(function (x) { return x.ok !== 0; });
    /* 対象者を保存してある回はその時の対象者。「開催した」の回で対象者が空（名簿を読めない時に保存した回）は、後から在籍者の全員を欠席にしない */
    var tg = Array.isArray(b.tg) && (b.tg.length || (rec && rec.kind === 'held')) ? normIds(b.tg) : (isDate(rec && rec.date) ? targets(rows, b.sites || SITES, rec.date, exempt) : []);
    var gotMap = {};
    att.forEach(function (x) { gotMap[x] = 1; }); lt.forEach(function (x) { gotMap[x.id] = 1; });
    var ex = {}, inAtt = {};
    (exempt || []).forEach(function (x) { ex[txt(x)] = 1; }); att.forEach(function (x) { inAtt[x] = 1; });
    var all = uniq(tg.concat(att)).filter(function (x) { return !ex[x] || inAtt[x] || gotMap[x]; });
    return { tg: all, att: att, late: lt, absent: all.filter(function (x) { return !gotMap[x]; }), n: all.length, got: all.filter(function (x) { return gotMap[x]; }).length };
  }
  /* その職員がその項目を受けた日（期間の中でいちばん新しい日）。無ければ '' */
  function receivedOn(recs, item, id, from, to) {
    var best = '';
    (recs || []).forEach(function (r) {
      if (!r || r.item !== item || r.kind !== 'held' || !isDate(r.date)) return;
      var b = r.body || {}, d = '';
      if ((b.att || []).indexOf(id) >= 0) d = r.date;
      else (b.late || []).forEach(function (x) { if (x.id === id && x.ok !== 0 && isDate(x.on)) d = x.on; });
      if (d && (!from || r.date >= from) && (!to || r.date <= to) && d > best) best = d;   /* 期間は回の日付で見る（年度をまたいで後から受けた分を、次の年度の分に数えない） */
    });
    return best;
  }
  /* 確かめの問いの採点。answers: [0/1 ×3]。答え: { ok, wrong:[番号0始まり] } */
  function gradeQuiz(quiz, answers) {
    var q = normQuiz(quiz), wrong = [];
    q.forEach(function (x, i) {
      var a = answers ? answers[i] : null, v = (a === 1 || a === true) ? 1 : ((a === 0 || a === false) ? 0 : -1);
      if (v !== x[1]) wrong.push(i);
    });
    return { ok: q.length === QUIZ_N && wrong.length === 0, wrong: wrong, n: q.length };   /* 3問そろっていない時は合格にしない */
  }
  /* 後から受けた記録を足した body（元は変えない）。同じ方の前の行は置き換える */
  function withLate(body, id, on) {
    var b = normBody(body), late = (b.late || []).filter(function (x) { return x.id !== id; });
    late.push({ id: txt(id), on: on, ok: 1 });
    b.late = late;
    return b;
  }

  /* 欠席して、まだ後から受けていない方の一覧（今も在籍している方だけ）。期限 = 開いた日 + lateDays
     opt: { lateDays, exemptOf(記号)→[職員id], typeOf(記号)→'t'|'d'|'c'（研修だけを数える） }
     答え: [{ rec, id, due, over }] */
  function followups(recs, rows, today, opt) {
    opt = opt || {};
    var lateDays = opt.lateDays, exemptOf = opt.exemptOf;
    var typeOf = typeof opt.typeOf === 'function' ? opt.typeOf : function (c) { var t = tplOf(c); return t ? t.type : ''; };   /* 知らない記号は数えない */
    var out = [], by = {};
    (rows || []).forEach(function (r) { by[txt(r.id)] = r; });
    (recs || []).forEach(function (r) {
      if (!r || r.kind !== 'held' || !isDate(r.date) || (r.body && r.body.solo) || typeOf(r.item) !== 't') return;
      var a = attendance(r, rows, typeof exemptOf === 'function' ? exemptOf(r.item) : null), due = addDays(r.date, lateDays || LATE_DAYS);
      a.absent.forEach(function (id) {
        if (!by[id] || !onAt(by[id], today)) return;
        if (receivedOn(recs, r.item, id, r.date, '')) return;              /* 後の回で受けた方は外す */
        out.push({ rec: r, id: id, due: due, over: due < today });
      });
    });
    return out.sort(function (a, b) { return a.due < b.due ? -1 : (a.due > b.due ? 1 : 0); });
  }
  /* 新しく入った方に要る研修。items: 全事業所の項目（itemsFor の答えを合わせた物・hire のある物だけ使う）。since: この日より後に入った方を並べる。
     from: 見張りを始める日（この日より後に入った方だけを数える＝watch:true。より前に入った方は並べるだけ）
     答え: [{ id, hire, list: [{ item, label, must, due, done（受けた日）, state: 'done'|'over'|'todo' }] }]（入職日の新しい順） */
  function newcomers(rows, itemsBySite, recs, today, opt) {
    opt = opt || {};
    var out = [];
    (rows || []).forEach(function (r) {
      if (!isDate(r.hireDate) || r.hireDate > today || !onAt(r, today)) return;
      var recent = !opt.since || r.hireDate >= opt.since, watched = !opt.from || r.hireDate >= opt.from;
      if (!recent && !watched) return;
      var seen = {}, list = [];
      sitesOfStaff(r).forEach(function (s) {
        (itemsBySite[s] || []).forEach(function (it) {
          if (!it.hire || seen[it.code]) return;
          if ((opt.exemptOf ? opt.exemptOf(it.code) : []).indexOf(r.id) >= 0) return;
          if (it.once && hasCareQual(r)) return;
          seen[it.code] = 1;
          var days = it.once ? it.hire[0] : (opt.hireDays || it.hire[0]);
          var due = addDays(r.hireDate, days), done = receivedOn(recs, it.code, r.id, it.once ? '' : r.hireDate, '');
          list.push({ item: it.code, label: it.label, must: !!it.hire[1], once: !!it.once, due: due, done: done, state: done ? 'done' : (due < today ? 'over' : 'todo') });
        });
      });
      /* since より前に入った方は、見張りの対象（from より後に入った方）で、まだ受けていない物がある時だけ残す（期限を過ぎたまま一覧と数から消えないように） */
      var open = list.some(function (x) { return x.state !== 'done'; });
      if (list.length && (recent || open)) out.push({ id: txt(r.id), hire: r.hireDate, list: list, watch: watched });
    });
    return out.sort(function (a, b) { return a.hire > b.hire ? -1 : (a.hire < b.hire ? 1 : 0); });
  }

  /* ── 見張り（管理者の札の材料）──
     o: { rowsBySite: { 事業所: [{ it, slots }] }, followups, newcomers, today }
     答え: { over（期限を過ぎて開いていない回）, staff（期限を過ぎて受けていない職員の人数）, snap: { asOf, ses:[期限の日], stf:{期限の日: 人数} } }
     snap は氏名も職員の番号も持たない（日付と数だけ）。共通 DB に置き、メニューの札が今日より前の数を数える */
  function watch(o) {
    var ses = {}, stfBy = {}, overStaff = {}, today = o.today;
    Object.keys(o.rowsBySite || {}).forEach(function (site) {
      (o.rowsBySite[site] || []).forEach(function (row) {
        (row.slots || []).forEach(function (s) {
          if (s.state === 'over' || s.state === 'now' || s.state === 'wait' || s.state === 'plan') ses[row.it.code + '|' + s.due] = s.due;
        });
      });
    });
    var perStaff = {};
    (o.followups || []).forEach(function (f) { if (!perStaff[f.id] || f.due < perStaff[f.id]) perStaff[f.id] = f.due; if (f.over) overStaff[f.id] = 1; });
    (o.newcomers || []).forEach(function (n) {
      n.list.forEach(function (x) { if (x.state === 'done') return; if (!perStaff[n.id] || x.due < perStaff[n.id]) perStaff[n.id] = x.due; if (x.state === 'over') overStaff[n.id] = 1; });
    });
    Object.keys(perStaff).forEach(function (id) { var d = perStaff[id]; stfBy[d] = (stfBy[d] || 0) + 1; });
    var sesList = Object.keys(ses).map(function (k) { return ses[k]; }).sort();
    return { over: sesList.filter(function (d) { return d < today; }).length, staff: Object.keys(overStaff).length,
      snap: { asOf: today, ses: sesList.slice(0, 400), stf: stfBy } };
  }
  /* メニューの札の文。d: anp_badge の答え { ok, over, staff }。0 と崩れた答えは '' */
  function badgeText(d) {
    if (!d || d.ok !== true) return '';
    var a = Number(d.over), b = Number(d.staff), out = [];
    if (a > 0 && a <= 100000 && Math.floor(a) === a) out.push('未開催' + a);
    if (b > 0 && b <= 100000 && Math.floor(b) === b) out.push('未受講' + b);
    return out.join('・');
  }

  /* ── 下書き（文を組むだけ。話し合った事・決めた事は作らない） ── */
  /* 開催の案内の文。o: { type, label, date, time, place, lead, content, targetText, late（後から受ける案内を付けるか） } */
  function notice(o) {
    var kind = TYPE_LABEL[o.type] || '会議', L = ['【' + kind + 'のお知らせ】' + txt(o.label)];
    L.push('日時：' + (jpw(o.date) || '（日付を決めてください）') + (txt(o.time) ? '　' + txt(o.time) : ''));
    if (txt(o.place)) L.push('場所：' + txt(o.place));
    if (txt(o.targetText)) L.push((o.type === 'c' ? '出席する方：' : '対象：') + txt(o.targetText));
    if (txt(o.lead)) L.push((o.type === 'c' ? '進行：' : '講師・進行：') + txt(o.lead));
    if (txt(o.content)) L.push((o.type === 'c' ? '議題：' : '内容：') + '\n' + txt(o.content));
    L.push(o.type === 'c' ? '出席できない方は、前の日までにお知らせください。' : '出席できない方は、前の日までにお知らせください。' + (o.type === 't' ? '後日、資料と確かめの問いで受けていただきます。' : ''));
    return L.join('\n');
  }
  /* 研修・訓練の内容の骨組み（ひな形の表から）。事業所が足した項目は空 */
  function contentDraft(code) {
    var t = tplOf(code), a = t && (t.mat || t.agenda);
    return a ? a.map(function (x, i) { return (i + 1) + '. ' + x; }).join('\n') : '';
  }
  function quizDraft(code) { var t = tplOf(code); return t && t.quiz ? t.quiz.map(function (x) { return [x[0], x[1]]; }) : []; }
  /* 事故防止の委員会の資料: 事故報告書の集計（accident-report-calc.js の periodStats の答え）から、数だけの行を組む。氏名・本文は入らない */
  function accidentLines(ps) {
    if (!ps || !ps.total) return '';
    var ym = function (v) { return jpYm(v); }, L = [];
    var num = function (v) { return typeof v === 'number' ? v + '件' : '—'; };
    L.push('■ 事故とヒヤリハットの件数（' + ym(ps.from) + '〜' + ym(ps.to) + '・前の期間は ' + ym(ps.prevFrom) + '〜' + ym(ps.prevTo) + '）');
    L.push('・事故 ' + num(ps.total.acc.cur) + '（前の期間 ' + num(ps.total.acc.prev) + '）');
    if (ps.total.hy) L.push('・ヒヤリハット ' + num(ps.total.hy.cur) + '（前の期間 ' + num(ps.total.hy.prev) + '）');
    (ps.groups || []).forEach(function (g) {
      var rows = (g.rows || []).filter(function (r) { return r.acc && typeof r.acc.cur === 'number' && r.acc.cur > 0; }).sort(function (a, b) { return b.acc.cur - a.acc.cur; });
      if (rows.length) L.push('・' + g.label + '：' + rows.map(function (r) { return r.label + ' ' + r.acc.cur + '件'; }).join('、'));
    });
    var m = ps.measures && ps.measures.cur;
    if (m && typeof m.due === 'number') L.push('・再発防止策：期限が来た ' + m.due + '件のうち、実施 ' + m.done + '件' + (m.due > m.done ? '（残り ' + (m.due - m.done) + '件）' : ''));
    var c = ps.city && ps.city.cur;
    if (c && typeof c.n === 'number' && c.n > 0) L.push('・市へ報告した事故：' + c.n + '件');
    return L.join('\n');
  }
  /* 前回の記録から引く行（決まった事・持ち越し）。prev: { date, decide, carry } */
  function prevLines(prev) {
    if (!prev || !isDate(prev.date)) return '';
    var L = ['■ 前回（' + jp(prev.date) + '）の記録から'];
    if (txt(prev.decide).trim()) L.push('決まった事：\n' + txt(prev.decide).trim());
    if (txt(prev.carry).trim()) L.push('持ち越し：\n' + txt(prev.carry).trim());
    return L.length > 1 ? L.join('\n') : '';
  }
  /* 研修・訓練の記録の確かめ。答え: 直す所の文（無ければ ''） */
  function checkRec(o) {
    var b = o.body || {};
    if (!isDate(o.date)) return '日付を入れてください';
    if (o.kind === 'past') return o.date > o.today ? '過去の記録は、今日までの日付で入れてください' : '';
    if (o.kind === 'held') {
      if (o.date > o.today) return '開催した記録は、今日までの日付で入れてください';
      if (!(b.att && b.att.length) && !txt(b.others).trim()) return '出席した方を選ぶか、そのほかの出席者を入れてください';
      if (!txt(b.content).trim() && !txt(b.discuss).trim()) return '行った内容を入れてください';
    }
    return '';
  }
  function newId() {
    var s = '', a = 'abcdefghijklmnopqrstuvwxyz0123456789', i;
    try { var u = new Uint8Array(14); (root.crypto || require('crypto').webcrypto).getRandomValues(u); for (i = 0; i < 14; i++) s += a.charAt(u[i] % 36); }
    catch (e) { s = ''; for (i = 0; i < 14; i++) s += a.charAt(Math.floor(Math.random() * 36)); }
    return s;
  }

  /* ── 紙 ── 中身は全部ここでエスケープして組む。氏名は nameOf(id) で受け取る */
  function topLine(o) { return '<p class="anps-top">' + esc([txt(o.facility), txt(o.printedOn) ? '印刷日 ' + jp(o.printedOn) : ''].filter(Boolean).join('　')) + '</p>'; }
  var MARK = { held: '●', skip: '—', plan: '○', now: '○', wait: '○', over: '×', off: '' };
  /* 年度の一覧（A4 横）。o: { fyr, blocks: [{ title, rows: [{ it, slots, extra }] }], facility, printedOn } */
  function yearSheet(o) {
    var fyr = o.fyr, html = '<section class="anps anps-year">' + topLine(o) + '<h1>委員会・研修・訓練の年間計画と実施の記録（' + esc(fyr.label) + '）</h1>';
    (o.blocks || []).forEach(function (bl) {
      html += '<h2>' + esc(bl.title) + '</h2><table><thead><tr><th class="k">種別</th><th class="n">名前と、要る回数</th>' +
        fyr.months.map(function (ym) { return '<th>' + (+ym.slice(5, 7)) + '月</th>'; }).join('') + '<th class="r">根拠</th></tr></thead><tbody>';
      var last = '';
      (bl.rows || []).forEach(function (row) {
        var it = row.it, cells = {};
        (row.slots || []).forEach(function (s) {
          var dOf = function (d) { return d.slice(0, 7) < fyr.months[0] ? (+d.slice(0, 4)) + '/' + md(d) : md(d); };   /* 前の年度の日付は年も書く */
          var put = function (ym, t) { if (ym < fyr.months[0]) ym = fyr.months[0]; cells[ym] = (cells[ym] ? cells[ym] + ' ' : '') + t; };
          if (s.state === 'held') s.held.forEach(function (h) { put(h.date.slice(0, 7), MARK.held + dOf(h.date)); });
          else put(s.ym, s.state === 'plan' && s.plan ? MARK.plan + dOf(s.plan.date) : MARK[s.state] || '');
        });
        html += '<tr><td class="k">' + (it.type !== last ? esc(TYPE_LABEL[it.type]) : '') + '</td><td class="n"><b>' + esc(it.label) + '</b><span>' + esc(freqText(it)) + '</span></td>' +
          fyr.months.map(function (ym) { return '<td>' + esc(cells[ym] || '') + '</td>'; }).join('') + '<td class="r">' + esc(it.clause) + '</td></tr>';
        last = it.type;
      });
      html += '</tbody></table>';
    });
    return html + '<p class="anps-leg">●開いた（日付）　○予定　×期限を過ぎて開いていない　—開催していない期間の記録あり</p></section>';
  }
  /* 研修・訓練の回の記録（A4 縦）。o: { it, rec, att（attendance の答え）, nameOf, files:[名前], facility, printedOn, siteText } */
  function recSheet(o) {
    var r = o.rec, b = r.body || {}, it = o.it || {}, nm = function (ids) { return ids.map(o.nameOf).filter(Boolean).join('・'); };
    var row = function (th, td, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th>' + esc(th) + '</th><td>' + td + '</td></tr>'; };
    var a = o.att || { tg: [], att: [], late: [], absent: [] }, kind = TYPE_LABEL[it.type] || '';
    var ttl = r.kind === 'plan' ? kind + 'の予定' : (r.kind === 'past' ? kind + 'の記録（紙で保管）' : kind + 'の記録');
    var h = '<section class="anps anps-rec">' + topLine(o) + '<h1>' + esc(ttl) + '</h1><table>' +
      row('名前', esc(it.label)) + row('事業所', esc(o.siteText)) + row(r.kind === 'plan' ? '予定日' : '行った日', esc(jpw(r.date) + (txt(b.time) ? '　' + txt(b.time) : ''))) +
      row('場所', esc(b.place)) + row(it.type === 'c' ? '進行' : '講師・進行', esc(b.lead));
    if (r.kind === 'past') return h + row('記録の形', '紙・ファイルで保管（添付：' + esc((o.files || []).join('、') || 'なし') + '）') + row('メモ', nl(b.note), 'mid') + '</table></section>';
    h += row('内容', nl(b.content), 'mid');
    if (r.kind === 'held') {
      h += row('対象の人数', esc(a.tg.length ? a.tg.length + '名（出席 ' + a.att.length + '名・後日受講 ' + a.late.length + '名・未受講 ' + a.absent.length + '名）' : '')) +
        row('出席者', esc(nm(a.att) + (txt(b.others) ? (a.att.length ? '／' : '') + 'そのほか：' + txt(b.others) : ''))) +
        (it.type === 't' ? row('後日受講', esc(a.late.map(function (x) { return o.nameOf(x.id) + '（' + md(x.on) + '）'; }).join('・'))) + row('未受講', esc(nm(a.absent))) : row('欠席者', esc(nm(a.absent)))) +
        row(it.type === 'd' ? '行った事・気づき' : '行った事・出た意見', nl(b.discuss), 'tall') + row('決めた事・次に生かす事', nl(b.decide), 'mid');
      if (it.type === 't' && b.quiz && b.quiz.length) h += row('確かめの問い', b.quiz.map(function (q, i) { return esc((i + 1) + '. ' + q[0] + '（答え：' + (q[1] ? '○' : '×') + '）'); }).join('<br>'));
    } else h += row('対象', esc(a.tg.length ? a.tg.length + '名' : ''));
    h += row('資料', esc((o.files || []).join('、')) + (txt(b.mat) ? (o.files && o.files.length ? '<br>' : '') + nl(b.mat) : ''), 'mid') + row('記録した人', esc(b.writer));
    return h + '</table></section>';
  }
  /* 受講の一覧（A4 横）。o: { fyr, items:[{code,label}], rows:[{ name, cells:{ 記号: 文 } }], facility, printedOn, title } */
  function staffSheet(o) {
    var h = '<section class="anps anps-staff">' + topLine(o) + '<h1>研修の受講の一覧（' + esc(o.fyr.label) + (txt(o.title) ? '・' + esc(o.title) : '') + '）</h1><table><thead><tr><th class="n">氏名</th>' +
      (o.items || []).map(function (it) { return '<th>' + esc(it.label) + '</th>'; }).join('') + '</tr></thead><tbody>';
    (o.rows || []).forEach(function (r) {
      h += '<tr><td class="n">' + esc(r.name) + '</td>' + (o.items || []).map(function (it) { return '<td>' + esc(r.cells[it.code] || '') + '</td>'; }).join('') + '</tr>';
    });
    return h + '</tbody></table><p class="anps-leg">日付＝受けた日（「後」は後日受講）　未＝まだ受けていない　—＝対象外</p></section>';
  }

  /* ── 過去の記録を、表計算から貼ってまとめて入れる（2026-12-31 本人指示）──
     入れるのは人が貼った行だけ。ここは貼った文字を読んで一覧にするだけで、記録は作らない（入れるのは画面で人が確かめて押した時）。
     列: 開いた日・種類・題・出席の人数・記録のある場所（・事業所）。見出しの行があれば見出しの名前で、無ければこの順で読む */
  var PAPER = '紙・ファイルで保管している記録のとおり（「委員会・研修・訓練」の画面の添付を参照）';
  var PASTE_MAX = 200, PASTE_TEXT_MAX = 200000;
  var PASTE_COLS = [
    { key: 'date', label: '開いた日', names: ['開いた日', '開催日', '実施日', '実施年月日', '開催年月日', '年月日', '日付', '日にち'] },
    { key: 'kind', label: '種類', names: ['種類', '種別', '名称', '委員会・研修・訓練'] },
    { key: 'title', label: '題', names: ['題', '題名', '表題', 'テーマ', '議題'] },
    { key: 'count', label: '出席の人数', names: ['出席の人数', '出席人数', '参加人数', '出席者数', '参加者数', '人数'] },
    { key: 'where', label: '記録のある場所', names: ['記録のある場所', '記録の場所', '記録の置き場', '保管場所', '保管先', '置き場所'] },
    { key: 'site', label: '事業所', names: ['事業所', '事業所名', '対象事業所'] }
  ];
  function nfkc(v) { var s = txt(v); try { s = s.normalize('NFKC'); } catch (e) { /* 古い端末はそのまま */ } return s; }
  function flat(v) { return nfkc(v).replace(/[\s\u3000]+/g, ''); }
  function one(v, max) { return txt(v).replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, max); }
  var ERA = { '令和': 2018, '令': 2018, 'R': 2018, '平成': 1988, '平': 1988, 'H': 1988 };
  /* 日付の読み取り。年の無い日付は読まない（年度を推し量らない）。答え: 'YYYY-MM-DD' か '' */
  function pasteDate(v) {
    var s = flat(v).replace(/[(（][^)）]*[)）]$/, '').toUpperCase(), m, y;
    if (!s) return '';
    m = /^(\d{4})[-\/.年](\d{1,2})[-\/.月](\d{1,2})日?$/.exec(s);
    if (m) y = +m[1];
    else {
      m = /^(令和|平成|令|平|R|H)(元|\d{1,2})[-\/.年](\d{1,2})[-\/.月](\d{1,2})日?$/.exec(s);
      if (!m) return '';
      y = ERA[m[1]] + (m[2] === '元' ? 1 : +m[2]);
      m = [0, 0, m[3], m[4]];
    }
    var d = y + '-' + pad(+m[2]) + '-' + pad(+m[3]);
    return isDate(d) && y >= 2000 && y <= 2100 ? d : '';
  }
  /* 貼った文字を ます に分ける。タブがあればタブ区切り（表計算からの貼り付け）、無ければカンマ区切り。"…" で囲んだ ます の中の改行・区切りはそのまま読む */
  function pasteCells(text, plain) {
    var s = txt(text).slice(0, PASTE_TEXT_MAX).replace(/\r\n?/g, '\n'), sep = s.indexOf('\t') >= 0 ? '\t' : ',';
    var rows = [], row = [], cell = '', q = false, i, c;
    for (i = 0; i < s.length; i++) {
      c = s.charAt(i);
      if (plain) { if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c; continue; }
      if (q) { if (c === '"') { if (s.charAt(i + 1) === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
      if (c === '"' && cell === '') { q = true; continue; }
      if (c === sep) { row.push(cell); cell = ''; continue; }
      if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
      cell += c;
    }
    if (q && !plain) return pasteCells(text, true);   /* 閉じていない " があった時は、" を ただの文字として読み直す（後ろの行を1ますに飲み込まない） */
    row.push(cell); rows.push(row);
    return rows.filter(function (r) { return r.some(function (x) { return !!txt(x).trim(); }); });
  }
  function colOf(name) {
    var n = flat(name);
    if (!n) return '';
    for (var i = 0; i < PASTE_COLS.length; i++) if (PASTE_COLS[i].names.indexOf(n) >= 0) return PASTE_COLS[i].key;
    return '';
  }
  /* 種類の名前を、その事業所の項目に当てる。当たるのが1つの時だけ決め、2つ以上・0 の時は人が選ぶ。
     答え: { code, cands:[記号], exact（名前がそのまま同じ） }。ひな形の項目は決まった語（虐待・拘束・感染 など）と 委員会／研修／訓練 の語で、足した項目は名前そのもので当てる */
  var FAMILY = { abuse: ['虐待'], restraint: ['拘束'], infection: ['感染'], accident: ['事故', 'リスクマネジメント'], bcp: ['業務継続', 'BCP'], harassment: ['ハラスメント', 'ハラス'],
    dementia: ['認知症'], fire: ['消防', '消火', '避難', '防火', '防災'], disaster: ['災害', '防災', '地震', '風水害', '水害', '洪水', '土砂', '浸水', '水防'], emergency: ['緊急', '急変'], kondan: ['懇談'], suishin: ['運営推進'] };
  function typeHints(n) { var o = []; if (/訓練/.test(n)) o.push('d'); if (/研修|勉強会|講習|講義/.test(n)) o.push('t'); if (/委員会|会議|懇談/.test(n)) o.push('c'); return o; }
  function matchItem(name, items) {
    var n = flat(name).toUpperCase(), list = items || [], out = { code: '', cands: [] };
    if (!n) return out;
    var same = list.filter(function (it) { return flat(it.label).toUpperCase() === n || (it.alias && flat(it.alias).toUpperCase() === n); });
    if (same.length === 1) { out.code = same[0].code; out.exact = true; return out; }
    var hints = typeHints(n), hint = hints.length === 1 ? hints[0] : '', hit = [];
    list.forEach(function (it) {
      var fam = FAMILY[txt(it.code).replace(/^[ctd]_/, '')], ok = false;
      if (fam && tplOf(it.code)) ok = fam.some(function (k) { return n.indexOf(k) >= 0; });
      else { var l = flat(it.label).toUpperCase(), a = flat(it.alias).toUpperCase(); ok = (l.length >= 3 && (n.indexOf(l) >= 0 || l.indexOf(n) >= 0) && n.length >= 3) || (a.length >= 2 && n.indexOf(a) >= 0); }
      if (ok && (!hints.length || hints.indexOf(it.type) >= 0)) hit.push(it.code);
    });
    /* 名前から1つに決めるのは、種類の語（委員会・研修・訓練）が1つだけで、回を数える項目の時だけ。1人1回の研修・種類の語が2つある名前は人が選ぶ */
    var only = hit.length === 1 ? list.filter(function (it) { return it.code === hit[0]; })[0] : null;
    if (only && hint && !only.once) out.code = hit[0];
    else out.cands = hit;
    return out;
  }
  /* 事業所の欄の読み取り。空なら選んでいる事業所。答え: [事業所] か null（読めない） */
  function pasteSites(v, o) {
    var n = flat(v), out = [];
    if (!n) return [o.site];
    if (/^(全部|全て|すべて|全事業所|全体|合同|共通)$/.test(n)) return o.sites.slice();
    var labs = o.sites.map(function (s) { return { s: s, lab: flat(o.siteLabels && o.siteLabels[s]) }; }).filter(function (x) { return x.lab; });
    var same = labs.filter(function (x) { return x.lab === n; });
    if (same.length === 1) return [same[0].s];
    /* 呼び名が入れ子の時（短い呼び名が長い呼び名に含まれる）に両方へ当てないよう、長い呼び名から当てて、当てた所は消す */
    var rest = n;
    labs.sort(function (a, b) { return b.lab.length - a.lab.length; }).forEach(function (x) { if (rest.indexOf(x.lab) >= 0) { out.push(x.s); rest = rest.split(x.lab).join('\u0000'); } });
    if (!out.length) o.sites.forEach(function (s) { if ({ facility: /施設|ホーム|住宅型/, visit: /訪問/, day: /通所|デイ/ }[s].test(n)) out.push(s); });
    return out.length ? o.sites.filter(function (s) { return out.indexOf(s) >= 0; }) : null;
  }
  /* 貼った文字 → 入れる前の一覧。
     o: { items（選んでいる事業所の項目・回数0も含む）, itemsBySite:{事業所:項目}（あれば、行の事業所の項目で種類を当てる）, today, site, sites:[使える事業所], siteLabels:{事業所:呼び名},
          exists: fn(記号, 日付, [事業所]) → もう入っているか, single: fn(記号) → 事業所を分けずに1件で持つ記録か（委員会の会議） }
     答え: { head（見出しの行があったか）, cols:[読んだ列の鍵], rows:[{ line, date, rawDate, code, rawKind, cands, title, count, where, sites, errs:[文], dup, guess（種類を名前から選んだ＝人が確かめる） }], more（多すぎて読まなかった行の数） } */
  function pasteRows(text, o) {
    var cells = pasteCells(text), out = { head: false, cols: PASTE_COLS.map(function (c) { return c.key; }), rows: [], more: 0 };
    if (!cells.length) return out;
    var first = cells[0].map(colOf);
    if (!pasteDate(cells[0][0]) && first.filter(Boolean).length >= 2 && first.indexOf('date') >= 0 && first.indexOf('kind') >= 0) { out.head = true; out.cols = first; cells = cells.slice(1); }
    if (cells.length > PASTE_MAX) { out.more = cells.length - PASTE_MAX; cells = cells.slice(0, PASTE_MAX); }
    var seen = {};
    cells.forEach(function (r, i) {
      var g = {}; out.cols.forEach(function (k, j) { if (k && !has(g, k)) g[k] = txt(r[j]).trim(); });
      var row = { line: i + 1 + (out.head ? 1 : 0), rawDate: one(g.date, 40), date: pasteDate(g.date), rawKind: one(g.kind, 80), code: '', cands: [], title: one(g.title, 80), count: '', where: one(g.where, 120), sites: [], errs: [], dup: false };
      if (!row.date) row.errs.push(row.rawDate ? '開いた日を読めません（年・月・日で入れてください）' : '開いた日がありません');
      else if (row.date > o.today) row.errs.push('開いた日が今日より後です');
      var c = flat(g.count).replace(/(名|人)$/, '');
      if (c) { if (/^\d{1,4}$/.test(c)) row.count = String(+c); else row.errs.push('出席の人数は数字で入れてください'); }
      var st = pasteSites(g.site, o);
      if (st) row.sites = st; else { row.sites = [o.site]; row.errs.push('事業所を読めません'); }
      var m = matchItem(g.kind, (o.itemsBySite && o.itemsBySite[row.sites[0]]) || o.items); row.code = m.code; row.cands = m.cands; row.guess = !!m.code && !m.exact;
      out.rows.push(row);
    });
    out.rows.forEach(function (row) { markDup(row, seen, o.exists, o.single); });
    return out;
  }
  /* 同じ日・同じ種類が、もう入っている・同じ貼り付けの上の行にある時の印（種類を選び直した時は画面が呼び直す） */
  function markDup(row, seen, exists, single) {
    row.dup = false;
    if (!row.code || !row.date) return row;
    /* 委員会の会議は事業所を分けずに1件。研修・訓練は事業所ごと（事業所が1つでも重なれば、もう入っている） */
    var keys = (typeof single === 'function' && single(row.code)) ? [row.code + '|' + row.date] : row.sites.map(function (s) { return row.code + '|' + row.date + '|' + s; });
    if (keys.some(function (k) { return seen[k]; }) || (typeof exists === 'function' && exists(row.code, row.date, row.sites))) row.dup = true;
    keys.forEach(function (k) { seen[k] = 1; });
    return row;
  }
  /* 行の事業所のうち、その種類の無い事業所（あれば入れない）。itemsBySite: { 事業所: 項目 } */
  function siteMiss(row, itemsBySite) {
    if (!row.code || !itemsBySite) return [];
    return row.sites.filter(function (s) { return !(itemsBySite[s] || []).some(function (it) { return it.code === row.code; }); });
  }
  /* 題・出席の人数・記録のある場所を、過去の記録のメモ（委員会は話し合った事の決まった文の後ろ）に決まった行で書く・読む */
  function paperNote(o) {
    var L = [];
    if (one(o.title, 80)) L.push('題：' + one(o.title, 80));
    if (txt(o.count) !== '' && /^\d{1,4}$/.test(txt(o.count))) L.push('出席：' + (+o.count) + '名');
    if (one(o.where, 120)) L.push('記録の場所：' + one(o.where, 120));
    if (txt(o.note).trim()) L.push(txt(o.note).trim());
    return L.join('\n');
  }
  function paperParse(text) {
    var out = { title: '', count: '', where: '', note: '' }, rest = [];
    txt(text).split(/\r?\n/).forEach(function (l) {
      var m;
      if (!out.title && (m = /^題：(.+)$/.exec(l))) out.title = m[1].trim();
      else if (out.count === '' && (m = /^出席：(\d{1,4})名$/.exec(l))) out.count = m[1];
      else if (!out.where && (m = /^記録の場所：(.+)$/.exec(l))) out.where = m[1].trim();
      else rest.push(l);
    });
    out.note = rest.join('\n').trim();
    return out;
  }
  /* 紙・ファイルの委員会の記録か（話し合った事が決まった文で始まる「開催した」会議） */
  function isPaperMeet(m) { return !!m && m.status === 'held' && txt(m.body && m.body.discuss).indexOf(PAPER) === 0; }
  function paperMeetText(m) { return txt(m && m.body && m.body.discuss).slice(PAPER.length).replace(/^\n/, ''); }
  /* 聞く表（記録が今どこにあるかを事業所ごとに書いてもらう表）。貼り付けの口と同じ列なので、書いた表をそのまま貼れる。
     答え: タブ区切りの文字（1行目は見出し）。開いた日・題・人数・場所は空（人が書く） */
  function askSheetText(items, siteLabel) {
    var L = [PASTE_COLS.map(function (c) { return c.label; }).join('\t')];
    (items || []).forEach(function (it) {
      if (it.once || !it.n) return;
      for (var k = 0; k < it.n; k++) L.push(['', it.label, '', '', '', txt(siteLabel)].join('\t'));
    });
    return L.join('\n');
  }

  /* ── 見張りを始める日を決める前と後の数 ──
     期限を過ぎて開いていない回の一覧（札と同じ数え方＝同じ項目・同じ期限は、複数の事業所でも1回）。答え: [{ code, label, type, due, sites:[事業所] }]（期限の順） */
  function overList(rowsBySite) {
    var by = {};
    Object.keys(rowsBySite || {}).forEach(function (site) {
      (rowsBySite[site] || []).forEach(function (row) {
        (row.slots || []).forEach(function (s) {
          if (s.state !== 'over') return;
          var k = row.it.code + '|' + s.due;
          if (!by[k]) by[k] = { code: row.it.code, label: row.it.label, type: row.it.type, due: s.due, sites: [] };
          if (by[k].sites.indexOf(site) < 0) by[k].sites.push(site);
        });
      });
    });
    return Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) { return a.due < b.due ? -1 : (a.due > b.due ? 1 : (a.code < b.code ? -1 : 1)); });
  }
  /* 前と後の一覧の違い。答え: { add:[後だけにある回], drop:[前だけにある回] } */
  function overDiff(before, after) {
    var key = function (x) { return x.code + '|' + x.due; }, b = {}, a = {};
    (before || []).forEach(function (x) { b[key(x)] = 1; }); (after || []).forEach(function (x) { a[key(x)] = 1; });
    return { add: (after || []).filter(function (x) { return !b[key(x)]; }), drop: (before || []).filter(function (x) { return !a[key(x)]; }) };
  }

  /* ── 年度の実施状況の一覧（A4 縦 1枚）──
     事業所ごと・種類ごとに、決まった回数・開いた回数・次の予定・記録の有無・根拠の条を並べる。氏名は入らない。
     記録の有無: 1回ずつ recKind(rec) → 'app'（この画面の記録）|'file'（添付あり）|'where'（保管場所の記載あり）|'memo'（メモだけ）|'none' */
  function mineText(it) {
    if (it.once) return '1人1回';
    if (!it.n) return '行わない';
    return it.n === 12 ? '毎月' : (it.type === 'c' && it.months ? (it.months === 12 ? '年1回' : it.months + 'か月に1回') : '年' + it.n + '回');
  }
  /* 1回の記録の形。rec: 研修・訓練の記録か委員会の会議。nFiles: その記録に付けたファイルの数 */
  function recKind(rec, nFiles) {
    if (!rec) return 'none';
    var paper = rec.kind === 'past' ? txt(rec.body && rec.body.note) : (isPaperMeet(rec) ? paperMeetText(rec) : null);
    if (paper === null) return 'app';
    if (nFiles > 0) return 'file';
    var pp = paperParse(paper);
    return pp.where ? 'where' : ((pp.note || pp.title || pp.count !== '') ? 'memo' : 'none');
  }
  /* 1行のまとめ。row: { it, slots }。o: { fyr, today, nFiles: fn(記録の id) → 数 }
     答え: { need（決まった回数の文）, own（基準に回数の定めが無く、当事業所で決めた回数か）, diff（基準の回数と違う回数にしているか）, all, held, dates:[開いた日], next（次の予定の文）, late（期限を過ぎた回があるか）, rec: { app, file, where, none } } */
  function statusRow(row, o) {
    var it = row.it, out = { need: mineText(it), own: !it.once && !it.fixed, all: 0, held: 0, dates: [], next: '', late: false, rec: { app: 0, file: 0, where: 0, memo: 0, none: 0 } };
    out.diff = !it.once && !!it.fixed && it.n !== it.base;   /* 基準に回数がある物を、当事業所で違う回数にしている */
    if (it.once) { out.own = false; out.diff = false; out.next = '受講の一覧で確かめる'; return out; }
    var nx = null;
    (row.slots || []).forEach(function (s) {
      if (s.state === 'off') return;   /* 見張りを始める日より前の回は数えない（年間の表と同じ分母） */
      out.all++;
      if (s.state === 'held') {
        out.held++;
        s.held.forEach(function (r) { out.dates.push(r.date); out.rec[recKind(r, o.nFiles ? o.nFiles(r.id) : 0)]++; });
        return;
      }
      if (s.state === 'skip') { out.skip = (out.skip || 0) + 1; return; }
      if (s.state === 'over') out.late = true;
      if (!nx) nx = s;
    });
    if (nx) out.next = nx.state === 'over' ? '未開催（期限 ' + md(nx.due) + '）' : (nx.state === 'plan' && nx.plan ? md(nx.plan.date) + ' 予定' : (+nx.ym.slice(5, 7)) + '月の予定');
    else out.next = out.all && out.held >= out.all ? '済' : '—';
    return out;
  }
  function statusRecText(rec) {
    var have = rec.app + rec.file + rec.where + (rec.memo || 0), p = [];
    if (!have && !rec.none) return '—';
    if (rec.app) p.push('画面' + rec.app); if (rec.file) p.push('添付' + rec.file); if (rec.where) p.push('場所' + rec.where); if (rec.memo) p.push('メモ' + rec.memo);
    return (have ? '有' + have + (p.length ? '（' + p.join('・') + '）' : '') : '') + (rec.none ? (have ? '／' : '') + '無' + rec.none : '');
  }
  /* o: { fyr, today, blocks:[{ title, rows:[{ it, slots }] }], nFiles, facility, printedOn, muni }
     根拠の基準の条は、表には番号だけを置き、紙の下に番号の順で並べる（同じ条は同じ番号）。その下に、ひな形のもとにした一次資料と確かめた日 */
  function statusSheet(o) {
    var fyr = o.fyr, n = 0, used = {}, body = '', refs = [], refNo = {};
    var refOf = function (c) { c = txt(c) || '当事業所で決めた項目（基準の定めなし）'; if (!refNo[c]) { refs.push(c); refNo[c] = refs.length; } return refNo[c]; };
    (o.blocks || []).forEach(function (bl) {
      body += '<tr class="sts"><th colspan="7">' + esc(bl.title) + '</th></tr>';
      var last = '';
      (bl.rows || []).forEach(function (row) {
        var it = row.it, s = statusRow(row, o), dOf = function (d) { return d.slice(0, 7) < fyr.months[0] ? (+d.slice(0, 4)) + '/' + md(d) : md(d); };
        (it.src || []).forEach(function (k) { if (SRC[k]) used[k] = 1; });
        n++;
        body += '<tr' + (s.late ? ' class="stl"' : '') + '><td class="k">' + (it.type !== last ? esc(TYPE_LABEL[it.type]) : '') + '</td><td class="n">' + esc(it.label) + '</td>' +
          '<td class="c">' + esc(s.need + (s.diff ? ' ＊' : (s.own ? ' ※' : ''))) + '</td>' +
          '<td class="h">' + (it.once ? '—' : esc(s.held + '回／' + s.all + '回' + (s.dates.length ? '（' + s.dates.map(dOf).join('・') + '）' : '') + (s.skip ? '・行わない' + s.skip : ''))) + '</td>' +
          '<td class="x">' + esc(s.next) + '</td><td class="f">' + (it.once ? '—' : esc(statusRecText(s.rec))) + '</td>' +
          '<td class="r">' + refOf(it.clause) + '</td></tr>';
        last = it.type;
      });
      n++;
    });
    var dense = n <= 30 ? 'd0' : (n <= 38 ? 'd1' : (n <= 46 ? 'd2' : 'd3'));
    var srcs = sources(o.muni).filter(function (x) { return used[x.key]; });
    return '<section class="anps anps-st ' + dense + '">' + topLine(o) + '<h1>委員会・研修・訓練の実施状況の一覧（' + esc(fyr.label) + '・' + esc(fyr.when) + '）</h1>' +
      '<table><thead><tr><th class="k">種別</th><th class="n">名前</th><th class="c">決まった回数</th><th class="h">開いた回数（開いた日）</th><th class="x">次の予定</th><th class="f">記録の有無</th><th class="r">根拠</th></tr></thead><tbody>' + body + '</tbody></table>' +
      '<p class="anps-leg">' + esc(jp(o.today)) + ' 現在。※＝基準に回数の定めが無く、当事業所で決めた回数。＊＝基準に回数の定めがあり、当事業所の設定がそれと違う回数。記録の有無は、開いた回ごとの記録の形の数（画面＝この画面に書いた記録・添付＝付けたファイル・場所＝紙やファイルの保管場所の記載・メモ＝メモだけ・無＝どれも無い）。</p>' +
      '<p class="anps-src"><b>根拠の基準の条</b>　' + refs.map(function (c, i) { return '<span>(' + (i + 1) + ') ' + esc(c) + '</span>'; }).join('　') + '</p>' +
      '<p class="anps-src"><b>もとにした一次資料（確かめた日 ' + esc(jp(CHECKED)) + '）</b>　' + esc(srcs.map(function (x) { return x.title; }).join('／') || '—') + '</p></section>';
  }

  var api = {
    VERSION: VERSION, CHECKED: CHECKED, SITES: SITES, SITE_KIND: SITE_KIND, TYPE_LABEL: TYPE_LABEL, N_OK: N_OK, LATE_DAYS: LATE_DAYS, HIRE_DAYS: HIRE_DAYS, ONCE_DAYS: ONCE_DAYS,
    EXTRA_MAX: EXTRA_MAX, QUIZ_N: QUIZ_N, TEMPLATE: TEMPLATE, SRC: SRC, TEXT_MAX: TEXT_MAX,
    esc: esc, isDate: isDate, isYm: isYm, addMonthsYm: addMonthsYm, addDays: addDays, monthEnd: monthEnd, jp: jp, jpw: jpw, md: md, jpYm: jpYm,
    fyOf: fyOf, fyRange: fyRange, sources: sources, tplOf: tplOf, sectionOf: sectionOf, checkSection: checkSection, normCfg: normCfg,
    itemsFor: itemsFor, freqText: freqText, normBody: normBody, normQuiz: normQuiz, isHeld: isHeld, coversSite: coversSite,
    slotsOf: slotsOf, cmtSlots: cmtSlots, rowSum: rowSum, onAt: onAt, sitesOfStaff: sitesOfStaff, targets: targets, hasCareQual: hasCareQual, qualOptMap: qualOptMap, qualsNamed: qualsNamed,
    attendance: attendance, receivedOn: receivedOn, gradeQuiz: gradeQuiz, withLate: withLate, followups: followups, newcomers: newcomers,
    watch: watch, badgeText: badgeText, notice: notice, contentDraft: contentDraft, quizDraft: quizDraft, accidentLines: accidentLines, prevLines: prevLines,
    checkRec: checkRec, newId: newId, yearSheet: yearSheet, recSheet: recSheet, staffSheet: staffSheet,
    PAPER: PAPER, PASTE_MAX: PASTE_MAX, PASTE_COLS: PASTE_COLS, pasteDate: pasteDate, pasteCells: pasteCells, matchItem: matchItem, pasteRows: pasteRows, markDup: markDup, siteMiss: siteMiss,
    paperNote: paperNote, paperParse: paperParse, isPaperMeet: isPaperMeet, paperMeetText: paperMeetText, askSheetText: askSheetText,
    wareki: wareki, sinceText: sinceText, sinceShort: sinceShort, sinceSources: sinceSources, SINCE_CHECKED: SINCE_CHECKED, needList: needList,
    overList: overList, overDiff: overDiff, mineText: mineText, recKind: recKind, statusRow: statusRow, statusRecText: statusRecText, statusSheet: statusSheet
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.AnpCalc = api;
})(typeof window !== 'undefined' ? window : (typeof globalThis !== 'undefined' ? globalThis : this));
