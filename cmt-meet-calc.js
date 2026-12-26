/* cmt-meet-calc.js — 職員マスタの委員会の「会議と議事録」の純関数（2026-12-25 新設・本人指示）
 * ・開催の周期と期間の区切り・次回の開催期限・次の議題の案・係の割り振りの案・議事録の紙を、画面の中の決まった規則だけで作る
 * ・通信・保存・端末への控えはしない。外部の AI へは送らない
 * ・議題の案は「案」で、開催した事実・出席者・話した中身は作らない（人が書く）
 * ・試験: check/unit/cmt_meet_calc_test.js（架空の職員だけ） */
(function (root) {
  'use strict';
  var VERSION = '2026-12-26.3';

  function txt(v) { return (v === null || v === undefined) ? '' : String(v); }
  function esc(s) { return txt(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  var DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/, YM_RE = /^(\d{4})-(\d{2})$/;
  function isDate(d) {
    var m = DATE_RE.exec(txt(d)); if (!m) return false;
    var t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return t.getUTCFullYear() === +m[1] && t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3];
  }
  function isYm(v) { var m = YM_RE.exec(txt(v)); return !!m && +m[2] >= 1 && +m[2] <= 12 && +m[1] >= 2000 && +m[1] <= 2100; }
  function fmt(t) { return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate()); }
  function toUtc(d) { var m = DATE_RE.exec(d); return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); }
  function addDays(d, n) { var t = toUtc(d); t.setUTCDate(t.getUTCDate() + n); return fmt(t); }
  /* 月を足す。月末を越える日は、その月の末日に寄せる（1/31 の3か月後は 4/30） */
  function addMonths(d, n) {
    var m = DATE_RE.exec(d), y = +m[1], mo = +m[2] - 1 + n, day = +m[3];
    var first = new Date(Date.UTC(y, mo, 1));
    var last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
    first.setUTCDate(Math.min(day, last));
    return fmt(first);
  }
  function daysBetween(a, b) { return Math.round((toUtc(b) - toUtc(a)) / 86400000); }
  function jp(d) { var m = DATE_RE.exec(txt(d)); return m ? (+m[1]) + '年' + (+m[2]) + '月' + (+m[3]) + '日' : ''; }
  function jpYm(d) { var m = /^(\d{4})-(\d{2})/.exec(txt(d)); return m ? (+m[1]) + '年' + (+m[2]) + '月' : ''; }

  /* ── 開催の周期（月）。0 は「会議の定めなし」。値は当社の運用の既定で、画面の設定で委員会ごとに変えられる ── */
  var CYCLE = {
    abuse: 6, restraint: 3, infection: 6, accident: 3, kondan: 6, dementia: 3, safety: 3,
    bcp: 12, disaster: 6, harassment: 12,
    hygiene: 0, complaint: 0, privacy: 0, fire: 0
  };
  var CYCLE_MAX = 24;
  var START_DEF = '2024-04';                 /* 記録を始める月の既定（当事業所が始めた月が読めない時） */
  var START_MIN = '2015-01';

  /* 当事業所が始めた月（自由な書き方）を YYYY-MM に読む。読めなければ空 */
  function parseStart(v) {
    var s = txt(v).replace(/[０-９]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) - 0xFEE0); }).replace(/\s/g, '');
    var m = /(20\d{2})[年\/\-.](\d{1,2})/.exec(s);
    if (m && +m[2] >= 1 && +m[2] <= 12) return m[1] + '-' + pad(+m[2]);
    m = /(?:令和|R)(\d{1,2})[年.\/](\d{1,2})/i.exec(s);
    if (m && +m[2] >= 1 && +m[2] <= 12) return (2018 + (+m[1])) + '-' + pad(+m[2]);
    return '';
  }
  /* 委員会ごとの設定（cfg の記録の body）を読む。崩れた値は既定 */
  function cycleOf(code, cfg) {
    var n = cfg && cfg.months;
    if (typeof n === 'number' && n >= 0 && n <= CYCLE_MAX && Math.floor(n) === n) return n;
    return Object.prototype.hasOwnProperty.call(CYCLE, code) ? CYCLE[code] : 0;
  }
  function startOf(cfg, def) {
    var s = cfg && isYm(cfg.start) ? cfg.start : (parseStart(def && def.siteStartedAt) || START_DEF);
    return s < START_MIN ? START_MIN : s;
  }

  /* ── 期間の区切り ──
     始める月から周期ごとに区切り、今日を含む期間までを返す。
     meets: [{id, code, status, date, body}]（1つの委員会の分）
     state: held（開催した記録がある）・cur（今の期間でまだ開催していない）・skip（未開催の記録がある）・none（記録なし） */
  function periods(startYm, months, today, meets) {
    var out = [];
    if (!isYm(startYm) || !(months > 0) || !isDate(today)) return out;
    var from = startYm + '-01', guard = 0;
    while (from <= today && guard++ < 400) {
      var to = addDays(addMonths(from, months), -1);
      var p = { from: from, to: to, label: jpYm(from) + '〜' + jpYm(to), held: [], skip: null, skips: [], state: 'none' };
      (meets || []).forEach(function (m) {
        if (!m || !isDate(m.date) || m.date < from || m.date > to) return;
        if (m.status === 'held') p.held.push(m);
        else if (m.status === 'skip') { p.skips.push(m); if (!p.skip) p.skip = m; }
      });
      p.state = p.held.length ? 'held' : (to >= today ? 'cur' : (p.skip ? 'skip' : 'none'));
      out.push(p);
      from = addDays(to, 1);
    }
    return out;
  }

  /* ── 次回の開催期限 ──
     期限 = 最後に開催した日から周期の月数の後。1度も開催していない時は最初の期間の終わり。
     state: none（定めなし）・over（期限を過ぎた）・soon（30日以内）・ok */
  var SOON_DAYS = 30;
  function nextDue(months, startYm, today, meets) {
    var out = { state: 'none', due: '', last: '', plan: '', left: null };
    if (!(months > 0) || !isDate(today) || !isYm(startYm)) return out;
    (meets || []).forEach(function (m) {
      if (!m || !isDate(m.date)) return;
      if (m.status === 'held' && m.date <= today && m.date > out.last) out.last = m.date;
      if (m.status === 'plan' && m.date >= today && (!out.plan || m.date < out.plan)) out.plan = m.date;
    });
    out.due = out.last ? addMonths(out.last, months) : addDays(addMonths(startYm + '-01', months), -1);
    out.left = daysBetween(today, out.due);
    out.state = out.left < 0 ? 'over' : (out.left <= SOON_DAYS ? 'soon' : 'ok');
    return out;
  }
  function dueText(d) {
    if (!d || d.state === 'none') return '会議の定めなし';
    if (d.state === 'over') return jp(d.due) + ' まで（' + (-d.left) + '日 過ぎています）';
    return jp(d.due) + ' まで（あと' + d.left + '日）';
  }
  /* 開催していない期間（今の期間を除く） */
  function missed(ps) { return (ps || []).filter(function (p) { return p.state === 'none' || p.state === 'skip'; }); }

  /* ── 次の議題の案 ──
     委員会ごとの定番の議題に、前回の持ち越し・開催できなかった期間の振り返り・季節の議題を足す。
     返すのは議題の行（文字の配列）。中身（話した事・結論）は作らない */
  var AGENDA = {
    abuse: ['虐待（疑いを含む）・不適切なケアの有無と、相談・通報の状況', '職員のセルフチェック（虐待の芽チェックリスト）の結果', '虐待防止のための指針の見直しの要否',
      '研修の計画と実施の状況（年1回以上・新しく入った職員）', '職員の負担・ストレスの状況と対応'],
    restraint: ['身体的拘束等の実施の有無（対象の方・方法・時間・切迫性／非代替性／一時性の3つの確認）', '拘束に当たりうる対応の点検（ベッド柵・センサー・つなぎ服・ミトン・言葉での制止）',
      '実施している方の解除に向けた検討と記録の確認', '身体的拘束等の適正化のための指針の見直しの要否', '研修の計画と実施の状況'],
    infection: ['感染症の発生の状況（入居者・利用者・職員）と対応の振り返り', '手洗い・手指消毒・標準予防策の実施の点検', '衛生用品の備蓄（マスク・手袋・ガウン・消毒薬）の確認',
      '感染症の予防及びまん延の防止のための指針の見直しの要否', '研修・訓練の計画と実施の状況（業務継続計画の感染症の部分との整合）'],
    accident: ['事故・ヒヤリハットの件数と傾向（転倒・誤薬・誤嚥・離設など）', '前回までの再発防止策の実施の状況と効果', '市への事故報告の要否と提出の状況',
      '事故発生の防止のための指針・手順の見直しの要否', '研修の計画と実施の状況'],
    kondan: ['入居の状況（入居者数・要介護度の内訳・入退居）', 'サービスの提供の状況と職員の体制', '収支・管理費等の状況の報告', '事故・苦情の報告と対応',
      '行事・生活の様子の報告', '入居者・ご家族からのご意見・ご要望'],
    dementia: ['認知症ケアの事例の検討', 'ケアの方法についての技術的な指導・助言', '認知症ケアに関する研修の計画と実施の状況'],
    safety: ['業務の課題の洗い出しと改善の進み具合', '介護機器・記録の道具の活用の状況', '職員の負担（残業・休暇・夜勤）の状況', 'ケアの質と安全の確認'],
    bcp: ['業務継続計画（感染症・自然災害）の内容の見直し', '研修の計画と実施の状況（年1回以上）', '訓練（机上を含む）の計画と実施の状況（年1回以上）', '備蓄品・連絡網の確認'],
    disaster: ['避難訓練の結果の振り返り（施設は夜間想定を含む）', '非常災害対策計画の見直しの要否', '消防設備・備蓄品・非常時の連絡網の点検', '地域・消防との連携'],
    harassment: ['相談の件数と対応の状況（個人が分からない形で）', '相談窓口の周知の状況', '研修の計画と実施の状況'],
    hygiene: ['職場の巡視の結果と改善が要る所', '健康診断・ストレスの状況', '労働災害・腰痛の予防'],
    complaint: ['苦情・ご要望の件数と対応の状況', '苦情の受付の掲示・説明の確認', '改善した事の職員への共有'],
    privacy: ['個人情報の取り扱いの点検（書類・端末・持ち出し）', '漏えい・紛失の有無と対応', '研修の計画と実施の状況'],
    fire: ['消防計画の確認', '消防設備の点検の結果', '消防訓練の計画と実施の状況']
  };
  var AGENDA_DEF = ['この期間の取り組みの報告', '課題と対応の検討', '研修・訓練の計画と実施の状況'];
  function seasonal(code, month) {
    var out = [];
    if (code === 'infection') {
      if (month >= 10 || month <= 3) out.push('季節の感染症への備え（インフルエンザ・新型コロナ・感染性胃腸炎）と予防接種の状況');
      if (month >= 5 && month <= 9) out.push('食中毒・熱中症の予防（厨房・配膳・水分補給・室温）');
    }
    if (code === 'disaster' || code === 'bcp') {
      if (month >= 5 && month <= 10) out.push('大雨・台風・水害への備え（避難の判断・連絡・備蓄）');
      if (month >= 11 || month <= 2) out.push('冬の備え（停電・暖房・凍結）');
    }
    if (code === 'accident') {
      if (month >= 11 || month <= 2) out.push('冬に増える事故の予防（入浴の時の温度差・乾燥・転倒）');
      if (month >= 6 && month <= 9) out.push('夏に増える事故の予防（脱水・熱中症・食事の時のむせ）');
    }
    return out;
  }
  /* o: { code, date(予定日), prev(前回の開催の記録 {date, body}), missed:[期間], } */
  function agenda(o) {
    o = o || {};
    var code = txt(o.code), out = [], prev = o.prev || null, pb = (prev && prev.body) || {};
    var month = isDate(o.date) ? +o.date.slice(5, 7) : 0;
    var ms = Array.isArray(o.missed) ? o.missed : [];
    if (ms.length) out.push('開催できなかった期間（' + ms.map(function (p) { return txt(p && p.label); }).filter(Boolean).join('、') + '）の振り返りと、今後の開催の日程の確認');
    if (prev && isDate(prev.date)) out.push('前回（' + jp(prev.date) + '）に決めた事の実施の状況');
    lines(pb.carry).forEach(function (l) { out.push('【前回からの持ち越し】' + l); });
    (Object.prototype.hasOwnProperty.call(AGENDA, code) ? AGENDA[code] : AGENDA_DEF).forEach(function (l) { out.push(l); });
    if (month) seasonal(code, month).forEach(function (l) { out.push(l); });
    out.push('決めた事の職員への周知の方法');
    out.push('次回の開催日');
    return out;
  }
  function lines(v) {
    return txt(v).split(/\r?\n/).map(function (l) { return l.replace(/^[\s・\-－*●○]+/, '').replace(/^\d{1,2}[.．、)）]\s*/, '').trim(); }).filter(Boolean);
  }
  function agendaText(o) { return agenda(o).map(function (l, i) { return (i + 1) + '. ' + l; }).join('\n'); }

  /* ── 記録の中身（body）をそろえる。知らない項目は落とし、長さを切る ── */
  var TEXT_KEYS = { time: 20, place: 60, absent: 400, others: 400, agenda: 4000, discuss: 8000, decide: 4000, notify: 1000,
    carry: 2000, nextDate: 10, writer: 40, from: 10, to: 10, reason: 1000, action: 2000, start: 7 };
  var ATT_MAX = 60;
  function normBody(b) {
    var out = {}, k;
    b = (b && typeof b === 'object') ? b : {};
    for (k in TEXT_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(TEXT_KEYS, k)) continue;
      var v = txt(b[k]).slice(0, TEXT_KEYS[k]);
      if (v) out[k] = v;
    }
    if (out.nextDate && !isDate(out.nextDate)) delete out.nextDate;
    if (out.from && !isDate(out.from)) delete out.from;
    if (out.to && !isDate(out.to)) delete out.to;
    if (out.start && !isYm(out.start)) delete out.start;
    if (typeof b.months === 'number' && b.months >= 0 && b.months <= CYCLE_MAX && Math.floor(b.months) === b.months) out.months = b.months;
    if (Array.isArray(b.attendees)) {
      var seen = {};
      out.attendees = b.attendees.map(function (a) {
        return { id: txt(a && a.id).slice(0, 64), name: txt(a && a.name).slice(0, 40), role: txt(a && a.role).slice(0, 20) };
      }).filter(function (a) {
        var key = a.id || ('n:' + a.name);
        if (!a.name || seen[key]) return false;
        seen[key] = true; return true;
      }).slice(0, ATT_MAX);
      if (!out.attendees.length) delete out.attendees;
    }
    return out;
  }
  /* 保存の前の確かめ。空文字なら通す */
  function checkMeet(m) {
    if (!m || ['plan', 'held', 'skip'].indexOf(m.status) < 0) return '種類を選んでください';
    if (!isDate(m.date)) return '日付を入れてください';
    var b = m.body || {};
    if (m.status === 'held') {
      if (m.today && m.date > m.today) return '開催した会議の日付は、今日までの日にしてください（先の会議は「予定」で残します）';
      if (!(b.attendees && b.attendees.length) && !txt(b.others)) return '出席者を1人以上選ぶか、「そのほかの出席者」に書いてください';
      if (!txt(b.discuss) && !txt(b.decide)) return '「話し合った事」か「決まった事」を書いてください';
    }
    return '';
  }
  function newId() {
    var s = '', abc = 'abcdefghijklmnopqrstuvwxyz0123456789', i, buf = null;
    try { buf = new Uint8Array(14); (root.crypto || require('crypto').webcrypto).getRandomValues(buf); } catch (e) { buf = null; }
    for (i = 0; i < 14; i++) s += abc.charAt((buf ? buf[i] : Math.floor(Math.random() * 256)) % 36);
    return s;
  }
  /* 「まとめて作る」の未開催の記録の番号。係と期間の始まりで決まるので、2台の端末が同時に作っても2件目は版の食い違いで書かれない */
  function skipId(code, from) {
    var c = txt(code).toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 14);
    return 'sk' + txt(from).replace(/[^0-9]/g, '').slice(0, 8) + c;
  }
  function cfgId(code) { var s = 'cfg0' + txt(code).toLowerCase().replace(/[^a-z0-9]/g, ''); while (s.length < 8) s += '0'; return s.slice(0, 24); }

  /* ── 係の割り振りの案 ──
     空いている役だけを埋める案を返す（今いる方は動かさない）。決めるのは人で、画面で選び直せる。
     rows: 職員の行。o: { committees:[委員会マスタ], today, statusOf(row), listOf(row)→[{code, role}], maxPerStaff }
     返り: [{ code, role, id, why }] */
  var SITE_COL = { facility: 'siteFacility', visit: 'siteVisit', day: 'siteDay', cm: 'siteCm' };
  var MEMBER_MIN = 3;
  function yes(v) { return v === true || v === 1 || v === '1' || v === 'true'; }
  function hasQual(r, codes) {
    var q = Array.isArray(r && r.qualsJson) ? r.qualsJson : [];
    for (var i = 0; i < q.length; i++) if (codes.indexOf(txt(q[i] && q[i].code)) >= 0) return true;
    return false;
  }
  function isFull(r) { return /^full/.test(txt(r && r.workStyle)) || txt(r && r.employmentType) === 'regular' || txt(r && r.employmentType) === 'officer'; }
  var HEAD_RE = /管理者|施設長|ホーム長|所長|代表|社長|センター長/;
  var LEAD_RE = /主任|リーダー|責任者|相談員|副|課長|係長|チーフ/;
  function fit(code, r) {
    var p = txt(r.position), j = txt(r.jobTitle), s = 0, why = '';
    if (code === 'infection' && (hasQual(r, ['nurse', 'anurse']) || /看護/.test(j))) { s += 6; why = '看護職'; }
    if (code === 'hygiene' && hasQual(r, ['nurse', 'anurse'])) { s += 2; why = '看護職'; }
    if (code === 'dementia' && hasQual(r, ['cw', 'sw'])) { s += 3; why = '介護福祉士など'; }
    if ((code === 'complaint' || code === 'kondan') && /相談員/.test(p + j)) { s += 4; why = '相談員'; }
    if (code === 'privacy' && /事務/.test(p + j)) { s += 4; why = '事務'; }
    if ((code === 'fire' || code === 'disaster' || code === 'bcp') && HEAD_RE.test(p)) { s += 3; why = '管理する立場'; }
    if (code === 'harassment' && HEAD_RE.test(p)) { s -= 2; }                 /* 相談しやすさのため、いちばん上の立場の方は後ろへ */
    if (LEAD_RE.test(p)) { s += 3; if (!why) why = txt(p); }
    if (hasQual(r, ['cw', 'sw', 'cm'])) s += 1;
    return { s: s, why: why };
  }
  function assign(rows, o) {
    o = o || {};
    var out = [], load = {}, mine = {}, max = o.maxPerStaff || 20;
    var pool = (rows || []).filter(function (r) { return r && txt(r.id) && o.statusOf(r) === 'active'; });
    /* 今いる方（休職中・退職の予定の方も構成図に出る）は役がふさがっていると数える。案に選ぶのは在職の方だけ */
    var holders = (rows || []).filter(function (r) { return r && txt(r.id) && o.statusOf(r) !== 'retired'; });
    holders.forEach(function (r) {
      var l = o.listOf(r) || [];
      load[r.id] = l.length; mine[r.id] = {};
      l.forEach(function (x) { mine[r.id][txt(x.code)] = txt(x.role); });
    });
    function at(r, site) { return yes(r[SITE_COL[site]]); }
    function order(a, b) { return txt(a.kana || a.name).localeCompare(txt(b.kana || b.name), 'ja') || txt(a.id).localeCompare(txt(b.id)); }
    function best(cands, score) {
      var top = null, ts = -1e9;
      cands.slice().sort(order).forEach(function (r) { var s = score(r); if (s > ts) { ts = s; top = r; } });
      return top;
    }
    function take(code, role, r, why) {
      out.push({ code: code, role: role, id: txt(r.id), why: why });
      mine[r.id][code] = role; load[r.id]++;
    }
    (o.committees || []).forEach(function (c) {
      if (!c || c.inactive) return;
      var code = txt(c.code), sites = Array.isArray(c.sites) ? c.sites.filter(function (s) { return !!SITE_COL[s]; }) : [];
      if (!sites.length) return;                                       /* 対象の事業所が無い係には割り振らない */
      var kind = txt(c.kind) || 'committee';
      function free(r) { return !mine[r.id][code] && load[r.id] < max && sites.some(function (s) { return at(r, s); }); }
      function has(role) { return holders.some(function (r) { return mine[r.id][code] === role; }); }
      var cand;
      if (kind === 'committee' && !has('chair')) {
        cand = best(pool.filter(free), function (r) {
          return (HEAD_RE.test(txt(r.position)) ? 20 : 0) + (LEAD_RE.test(txt(r.position)) ? 6 : 0) + (isFull(r) ? 3 : 0) - load[r.id];
        });
        if (cand) take(code, 'chair', cand, HEAD_RE.test(txt(cand.position)) ? '管理する立場（' + txt(cand.position) + '）' : (txt(cand.position) || '常勤') + '・担当が少ない');
      }
      if (!has('officer')) {
        cand = best(pool.filter(free), function (r) { return fit(code, r).s * 2 + (isFull(r) ? 3 : 0) - load[r.id] * 2; });
        if (cand) take(code, 'officer', cand, (fit(code, cand).why || (isFull(cand) ? '常勤' : '在職')) + '・担当が少ない');
      }
      if (kind !== 'committee') return;
      sites.forEach(function (s) {                                     /* 対象の事業所ごとに1人は入れる */
        if (holders.some(function (r) { return mine[r.id][code] && at(r, s); })) return;
        cand = best(pool.filter(function (r) { return free(r) && at(r, s); }), function (r) { return (isFull(r) ? 3 : 0) + fit(code, r).s - load[r.id] * 2; });
        if (cand) take(code, 'member', cand, 'この事業所から1人・担当が少ない');
      });
      var guard = 0;
      while (holders.filter(function (r) { return !!mine[r.id][code]; }).length < MEMBER_MIN && guard++ < MEMBER_MIN) {
        cand = best(pool.filter(free), function (r) { return (isFull(r) ? 3 : 0) + fit(code, r).s - load[r.id] * 2; });
        if (!cand) break;
        take(code, 'member', cand, '3人以上にするため・担当が少ない');
      }
    });
    return out;
  }

  /* ── 紙（A4 縦） ── */
  var STATUS_LABEL = { plan: '予定', held: '開催した', skip: '未開催の記録' };
  function nl(v) { return esc(v).replace(/\r?\n/g, '<br>'); }
  function row(th, td, cls) { return '<tr' + (cls ? ' class="' + cls + '"' : '') + '><th>' + esc(th) + '</th><td>' + td + '</td></tr>'; }
  function attText(b, roleLabel) {
    var by = {}, keys = [];
    (b.attendees || []).forEach(function (a) {
      var k = roleLabel ? roleLabel(a.role) : txt(a.role);
      if (!by[k]) { by[k] = []; keys.push(k); }
      by[k].push(a.name);
    });
    var out = keys.map(function (k) { return (k ? k + '：' : '') + by[k].join('・'); });
    if (txt(b.others)) out.push('そのほか：' + txt(b.others));
    return out.join('\n');
  }
  /* m: 記録。o: { label(正式な名前), alias, facility, printedOn, roleLabel(fn), no(第n回) } */
  function sheet(m, o) {
    o = o || {};
    var b = normBody(m && m.body), st = txt(m && m.status);
    var name = txt(o.label) + (txt(o.alias) ? '（' + txt(o.alias) + '）' : '');
    var head = '<p class="cms-top">' + esc([txt(o.facility), txt(o.printedOn) ? '印刷日 ' + jp(o.printedOn) : ''].filter(Boolean).join('　')) + '</p>';
    var ttl, rowsHtml;
    if (st === 'skip') {
      ttl = '開催していない期間の記録';
      rowsHtml = row('委員会・係', esc(name)) +
        row('期間', esc(isDate(b.from) && isDate(b.to) ? jp(b.from) + ' 〜 ' + jp(b.to) : jp(m.date) + ' まで')) +
        row('開催の状況', 'この期間は開催していません') +
        row('開催できなかった理由', nl(b.reason), 'tall') + row('今後の対応', nl(b.action), 'tall') + row('記録した人', esc(b.writer));
    } else if (st === 'plan') {
      ttl = '会議の予定';
      rowsHtml = row('委員会・係', esc(name)) + row('予定日', esc(jp(m.date) + (txt(b.time) ? '　' + txt(b.time) : ''))) + row('場所', esc(b.place)) +
        row('出席を予定する方', nl(attText(b, o.roleLabel))) + row('議題の案', nl(b.agenda), 'tall') + row('連絡する人', esc(b.writer));
    } else {
      ttl = '議事録';
      rowsHtml = row('委員会・係', esc(name) + (o.no ? '　第' + esc(o.no) + '回' : '')) +
        row('開催日', esc(jp(m.date) + (txt(b.time) ? '　' + txt(b.time) : ''))) + row('場所', esc(b.place)) +
        row('出席者', nl(o.star && txt(o.attText) ? o.attText : attText(b, o.roleLabel))) + row('欠席者', nl(b.absent)) +
        row('議題', nl(b.agenda), 'mid') + row('話し合った事', nl(b.discuss), 'tall') + row('決まった事', nl(b.decide), 'mid') +
        row('職員への周知', nl(b.notify)) + row('次回への持ち越し', nl(b.carry)) +
        row('次回の予定', esc(jp(b.nextDate))) + row('記録した人', esc(b.writer));
    }
    return '<section class="cms">' + head + '<h1>' + esc(ttl) + (o.star ? '<span class="cms-star">★</span>' : '') + '</h1><table>' + rowsHtml + '</table></section>';
  }
  /* ── 見本の議事録（書き方の手本）──
     開催の記録ではない。どこにも保存せず、その場で組み立てて見る・印刷するだけ（開催の件数・期限には数えない）。
     紙は題の右肩に星を付け、出席者は実名でなく役の名前で出す（開いていない会議に、実在の人を出席者として残さない・2026-12-26 本人と決めた形）。
     誰がどの役かは、別紙「委員会・係の担当の一覧」（今の構成図の中身＝事実）で見る。 */
  var SAMPLE_THEMES = [
    [/拘束/, [
      ['この期間の身体拘束の有無の確かめ', '拘束に当たるおそれのある場面の洗い出し'], ['この期間に身体拘束に当たる対応が無かったかを、記録と職員の聞き取りで確かめる。', 'ベッド柵・車いすのベルト・言葉で動きを止める声かけなど、拘束に当たるおそれのある場面を出し合う。'], ['気になる場面は、担当が次回までにようすを見て報告する。', '声かけの言い換えの例を申し送りで共有する。'],
      ['指針の読み合わせと見直し', '職員研修の内容と時期'], ['身体拘束の適正化の指針を読み合わせ、今の運用と合わない所が無いかを見る。', '研修の内容（拘束に当たる行為・やむを得ない時の3つの要件・記録の残し方）と時期を話し合う。'], ['指針の直す所を担当がまとめ、次回に確かめる。', '研修の日と担当を決め、全職員に知らせる。']]],
    [/虐待/, [
      ['この期間の虐待・不適切なケアの有無の確かめ', '相談・通報の窓口の周知'], ['虐待や不適切なケアに当たる事が無かったかを、記録・苦情・職員の聞き取りで確かめる。', '気づいた時の相談先と通報の流れが、職員に伝わっているかを見る。'], ['気になる場面は、担当が個別に聞き取り、次回に報告する。', '相談・通報の流れを掲示し、申し送りで伝える。'],
      ['指針の読み合わせと見直し', '職員研修とセルフチェックの実施'], ['虐待防止の指針を読み合わせ、今の運用と合わない所が無いかを見る。', '研修の内容と、職員のセルフチェックの進め方を話し合う。'], ['指針の直す所を担当がまとめ、次回に確かめる。', '研修とセルフチェックの日を決め、全職員に知らせる。']]],
    [/感染/, [
      ['この期間の感染症の発生の確かめ', '手洗い・消毒・換気の確かめ'], ['感染症や食中毒の発生が無かったかを、記録で確かめる。', '手洗い・手指消毒・換気・共用の物の消毒が、決めたとおりにできているかを見る。'], ['できていない所は担当が見回り、次回に報告する。', '流行する時期の前に、備えの物の数を確かめる。'],
      ['指針・マニュアルの読み合わせ', '研修と訓練（発生した時の動き）'], ['感染対策の指針とマニュアルを読み合わせ、今の運用と合わない所が無いかを見る。', '発生した時の連絡・ゾーニング・防護具の着け外しの訓練の進め方を話し合う。'], ['直す所を担当がまとめ、次回に確かめる。', '研修と訓練の日を決め、全職員に知らせる。']]],
    [/生産性|業務改善|負担/, [
      ['業務の困り事の洗い出し', '記録・申し送りの手間の確かめ'], ['時間のかかっている仕事・二重になっている記録を出し合う。', '職員の負担と、利用者の安全・ケアの質に関わる事が無いかを見る。'], ['直せる事を1つ選び、担当と期限を決めて試す。', '試した結果は次回に報告する。'],
      ['前回決めた取り組みの結果', '次に取り組む事'], ['前回決めた取り組みの結果（かかる時間・職員の声・利用者への影響）を確かめる。', '次に取り組む事を話し合う。'], ['続ける事・やめる事を決め、全職員に知らせる。', '次の取り組みの担当と期限を決める。']]],
    [/事故|リスク|安全/, [
      ['この期間の事故・ヒヤリハットの振り返り', '再発防止策の実施の確かめ'], ['事故報告とヒヤリハットを種類・時間帯・場所ごとに見て、同じ事が重なっていないかを話し合う。', '前に決めた再発防止策が、決めたとおりに行われているかを確かめる。'], ['重なっている場面は、担当が原因と対策の案をまとめ、次回に出す。', '行われていない対策は、担当と期限を決め直す。'],
      ['指針・マニュアルの読み合わせ', '職員研修の内容と時期'], ['事故防止の指針と、事故が起きた時の動きを読み合わせる。', '研修の内容（報告の書き方・起きやすい場面・起きた時の動き）と時期を話し合う。'], ['直す所を担当がまとめ、次回に確かめる。', '研修の日と担当を決め、全職員に知らせる。']]],
    [/褥瘡|じょくそう/, [
      ['この期間の褥瘡の発生と経過の確かめ', '発生するおそれの高い方の確かめ'], ['褥瘡の新しい発生と、治療中の方の経過を確かめる。', '発生するおそれの高い方の体位変換・寝具・栄養・皮ふの観察ができているかを見る。'], ['気になる方は、担当が計画を見直し、次回に報告する。', '皮ふの観察で気づいた事は、その日のうちに看護職員へ伝える。'],
      ['予防の手順の読み合わせ', '職員研修の内容と時期'], ['褥瘡の予防の手順を読み合わせ、今の運用と合わない所が無いかを見る。', '研修の内容（できやすい所・体位変換・皮ふの見方）と時期を話し合う。'], ['直す所を担当がまとめ、次回に確かめる。', '研修の日と担当を決め、全職員に知らせる。']]],
    [/BCP|ＢＣＰ|業務継続/, [
      ['業務継続計画の読み合わせ', '連絡網と備えの物の確かめ'], ['災害と感染症の業務継続計画を読み合わせ、今の体制と合わない所が無いかを見る。', '連絡網・備蓄（水・食料・薬・衛生用品）・停電の時の備えを確かめる。'], ['直す所を担当がまとめ、次回に確かめる。', '足りない備えの物は、担当が数と期限を決めてそろえる。'],
      ['訓練の内容と時期', '研修の内容と時期'], ['訓練（連絡・避難・役割の動き）の進め方と時期を話し合う。', '職員研修の内容と時期を話し合う。'], ['訓練と研修の日を決め、全職員に知らせる。', '終わった後に気づいた事を集め、計画に反映する。']]],
    [/ハラスメント/, [
      ['この期間の相談の有無の確かめ', '相談の窓口の周知'], ['職員からの相談が無かったか、あった時の対応が決めたとおりだったかを確かめる。', '相談の窓口と流れが職員に伝わっているかを見る。'], ['相談の窓口と流れを掲示し、申し送りで伝える。', '気になる事は、担当が個別に聞き取り、次回に報告する。'],
      ['方針の読み合わせ', '職員研修の内容と時期'], ['ハラスメントの防止の方針を読み合わせる（利用者・ご家族からのものを含む）。', '研修の内容と時期を話し合う。'], ['直す所を担当がまとめ、次回に確かめる。', '研修の日と担当を決め、全職員に知らせる。']]],
    [/苦情|相談/, [
      ['この期間の苦情・相談の振り返り', '対応と再発防止の確かめ'], ['受けた苦情・相談の内容と対応を振り返る。', '同じ内容が重なっていないか、決めた対応が行われているかを確かめる。'], ['重なっている内容は、担当が原因と対策の案をまとめ、次回に出す。', '対応の結果は、申し出た方へ伝え、記録に残す。'],
      ['受付の流れの読み合わせ', '窓口の周知'], ['苦情の受付から解決までの流れを読み合わせる。', '窓口の掲示と、重要事項説明書の書き方を確かめる。'], ['直す所を担当がまとめ、次回に確かめる。', '窓口の掲示を新しくする。']]],
    [/給食|栄養|食事|献立/, [
      ['食事の提供の振り返り', '食事の形・量の確かめ'], ['食べ残し・嗜好・誤配が無かったかを振り返る。', '食事の形（きざみ・とろみ）と量が、ご本人に合っているかを確かめる。'], ['気になる方は、担当が食事の形を見直し、次回に報告する。', '行事食の予定を決める。'],
      ['衛生の確かめ', '非常の時の食事の備え'], ['厨房の衛生（温度の記録・検食・清掃）を確かめる。', '非常の時の食事の備えと数を確かめる。'], ['できていない所は担当が見回り、次回に報告する。', '足りない備えは、担当が数と期限を決めてそろえる。']]],
    [/研修|教育/, [
      ['年間の研修の進み具合', '受けていない職員の確かめ'], ['年間の研修の計画と、行った研修を見比べる。', '受けていない職員と、受けてもらう方法（資料・録画・別の日）を話し合う。'], ['受けていない職員には、担当が期限を決めて受けてもらう。', '次の研修の日と担当を決める。'],
      ['研修の内容の振り返り', '次の期間の研修の計画'], ['行った研修の感想と、現場で役に立ったかを振り返る。', '次の期間に行う研修の内容と時期を話し合う。'], ['次の期間の研修の計画を決め、全職員に知らせる。', '記録（日時・内容・出た人）を残す。']]]
  ];
  /* 既定の委員会は記号で中身を決める（名前の一部が別の委員会の語に当たるため）。表に無い記号は名前で当てる */
  var SAMPLE_CODE = { abuse: '虐待', restraint: '拘束', infection: '感染', accident: '事故', safety: '生産性', bcp: 'BCP', harassment: 'ハラスメント', complaint: '苦情', disaster: '共通', hygiene: '共通', fire: '共通' };
  var SAMPLE_COMMON = [
    ['この期間の振り返り', '気になる事の洗い出し'], ['この期間の取り組みを振り返る。', '現場で気になる事・困っている事を出し合う。'], ['直せる事を1つ選び、担当と期限を決める。', '決めた事は申し送りで全職員に伝える。'],
    ['前回決めた事の結果', '次の期間に取り組む事'], ['前回決めた事が行われたか、結果はどうだったかを確かめる。', '次の期間に取り組む事を話し合う。'], ['続ける事・やめる事を決める。', '次の取り組みの担当と期限を決める。']];
  /* 期間の最後の月の15日（土日なら前の金曜）。今日より後なら '' ＝その期間の見本は作らない */
  function sampleDate(p, today) {
    var d = txt(p && p.to).slice(0, 7) + '-15';
    if (!isDate(d)) return '';
    var w = toUtc(d).getUTCDay();
    if (w === 6) d = addDays(d, -1); else if (w === 0) d = addDays(d, -2);
    return d <= today && d >= p.from ? d : '';
  }
  /* 見本の議事録を1件組み立てる。o: { code, label, period, no(1から), counts:{chair,officer,member,ext}, today, months } */
  /* 見本の文（議題・話し合った事・決まった事）。開催した記録を書き起こす時の書き方の例にも使う。o: { code, label, no } */
  function sampleText(o) {
    o = o || {};
    var t = SAMPLE_COMMON, lab = SAMPLE_CODE[txt(o.code)] || txt(o.label);
    for (var i = 0; i < SAMPLE_THEMES.length; i++) if (SAMPLE_THEMES[i][0].test(lab)) { t = SAMPLE_THEMES[i][1]; break; }
    var k = ((Number(o.no) || 1) - 1) % (t.length / 3) * 3;
    return { agenda: t[k].map(function (x, j) { return (j + 1) + '. ' + x; }).join('\n'),
      discuss: t[k + 1].map(function (x) { return '・' + x; }).join('\n'), decide: t[k + 2].map(function (x) { return '・' + x; }).join('\n') };
  }
  function sample(o) {
    o = o || {};
    var date = sampleDate(o.period, txt(o.today));
    if (!date) return null;
    var st = sampleText(o);
    var c = o.counts || {}, att = [];
    var rl = function (r, d) { var x = typeof o.roleLabel === 'function' ? txt(o.roleLabel(r)) : ''; return x || d; };
    var roles = [['chair', rl('chair', '委員長')], ['officer', rl('officer', '担当者')], ['member', rl('member', '委員')], ['ext', rl('ext', '外部委員')]];
    roles.forEach(function (r) {
      var n = Number(c[r[0]]) || 0;
      if (n > 0) att.push(r[1] + (n > 1 ? '（' + n + '名）' : ''));
    });
    if (!att.length) att = [roles[0][1], roles[1][1], roles[2][1]];
    var mo = Number(o.months) || 0;
    var next = mo > 0 ? sampleDate({ from: addDays(o.period.to, 1), to: addDays(addMonths(addDays(o.period.to, 1), mo), -1) }, '9999-12-31') : '';
    return { id: '', code: txt(o.code), status: 'held', date: date, sample: true, attText: att.join('\n'),
      body: { time: '15:00〜15:40', place: '', absent: 'なし', agenda: st.agenda, discuss: st.discuss, decide: st.decide,
        notify: '申し送りと掲示で、全職員に伝える。', carry: '今回決めた事の結果', nextDate: next, writer: roles[1][1] } };
  }
  /* 別紙: 委員会・係の担当の一覧（今の構成図の中身）。list: [{ label, alias, rows: [{ role, names: [] }] }] */
  function rosterSheet(list, o) {
    o = o || {};
    var head = '<p class="cms-top">' + esc([txt(o.facility), txt(o.printedOn) ? '印刷日 ' + jp(o.printedOn) : ''].filter(Boolean).join('　')) + '</p>';
    var body = (list || []).map(function (c) {
      var who = (c.rows || []).filter(function (r) { return r.names && r.names.length; }).map(function (r) { return txt(r.role) + '：' + r.names.join('・'); }).join('\n');
      return row(txt(c.label) + (txt(c.alias) ? '（' + txt(c.alias) + '）' : ''), nl(who || '（担当が決まっていません）'));
    }).join('');
    return '<section class="cms">' + head + '<h1>委員会・係の担当の一覧</h1><p class="cms-sub">' + esc(jp(txt(o.asOf) || o.printedOn)) + ' 時点の担当です。</p><table class="cms-roster">' + body + '</table></section>';
  }
  /* 開催の記録の一覧（1つの委員会）。ps: periods の答え */
  function listSheet(ps, o) {
    o = o || {};
    var name = txt(o.label) + (txt(o.alias) ? '（' + txt(o.alias) + '）' : '');
    var body = (ps || []).map(function (p) {
      var st = p.state === 'held' ? '開催' : (p.state === 'cur' ? 'これから' : (p.state === 'skip' ? '未開催（記録あり）' : '未開催（記録なし）'));
      var dates = p.held.map(function (m) { return jp(m.date); }).join('、');
      return '<tr><td>' + esc(p.label) + '</td><td>' + esc(st) + '</td><td>' + esc(dates) + '</td><td>' +
        esc(p.state === 'skip' ? txt(p.skip.body && p.skip.body.reason) : '') + '</td></tr>';
    }).join('');
    return '<section class="cms"><p class="cms-top">' + esc([txt(o.facility), txt(o.printedOn) ? '印刷日 ' + jp(o.printedOn) : ''].filter(Boolean).join('　')) + '</p>' +
      '<h1>開催の記録の一覧</h1><p class="cms-sub">' + esc(name) + '　開催の周期：' + esc(o.months) + 'か月に1回　' + esc(txt(o.due)) + '</p>' +
      '<table class="cms-list"><thead><tr><th>期間</th><th>状況</th><th>開催日</th><th>未開催の理由</th></tr></thead><tbody>' + body + '</tbody></table></section>';
  }

  var api = {
    VERSION: VERSION, CYCLE: CYCLE, CYCLE_MAX: CYCLE_MAX, START_DEF: START_DEF, STATUS_LABEL: STATUS_LABEL, MEMBER_MIN: MEMBER_MIN,
    isDate: isDate, isYm: isYm, addMonths: addMonths, addDays: addDays, jp: jp, jpYm: jpYm,
    parseStart: parseStart, cycleOf: cycleOf, startOf: startOf, periods: periods, nextDue: nextDue, dueText: dueText, missed: missed,
    agenda: agenda, agendaText: agendaText, normBody: normBody, checkMeet: checkMeet, newId: newId, cfgId: cfgId, skipId: skipId,
    assign: assign, sheet: sheet, listSheet: listSheet, attText: attText, sample: sample, sampleText: sampleText, sampleDate: sampleDate, rosterSheet: rosterSheet
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') root.CmtMeetCalc = api;
})(typeof window !== 'undefined' ? window : this);
