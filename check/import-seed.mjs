/* check/import-seed.mjs — 戻しの試験（import_e2e.mjs）のために、今ある全部の表へ架空の行を自動で入れる部品（2026-12-24 新設・本人指示「戻しの試験を広げる」）
 *
 * なぜ: 表ごとに架空の行を手で書いていた間に表が増え、書き出しに入る 220 の表のうち 199 は「戻せるか」を確かめられていなかった。
 *   表が増えるたびに手で足す決まりにしても、足し忘れるとまた同じことになるので、表の形から作る。
 * 何を: 試験の DB の形（列の型・必須・値の決まり CHECK・表どうしのつながり・重ならない決まり）を読み、決まりに合う架空の行を作って入れる。
 *   ・表の名前・列の名前はここに書かない（表が増えても、この部品を直さずに追いつくため）
 *   ・値を作れない列・入らない表・空のままの列は、report に名前を出す（黙って飛ばさない）。決まりの新しい書き方が増えた時は、下の候補（basePool）に足す
 *   ・値は全部ここで作った架空の物（乱数は種を固定。何度回しても同じ行）
 * 値の作り方:
 *   1. 列ごとに候補を並べる（型ごとの見本＋決まりに書いてある語・数＋決まりの正規表現に合う文字）
 *   2. 1列だけの決まりで、候補を DB に確かめさせて残す
 *   3. 2列以上にまたがる決まりのある表は、候補を組み合わせた行を DB に確かめさせ、通った行の空の列を1つずつ埋めていく
 *   4. つながりの親の表から順に入れ、子の表のつながりの列には親に入った値を使う
 */

/* ── 乱数（種を固定した小さい物・値の選び方だけに使う）── */
export function makeRnd(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/* 乱数の種を、表ごとに名前から作る（1本続きの乱数だと、どこかの表に列を足しただけで、関係の無い表の行まで変わり、たまたま落ちることがある） */
export function seedOf(name, seed) {
  let h = seed >>> 0;
  for (const ch of name) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h;
}

/* ── 決まりの文から、値の候補を取り出す ── */
const unq = (s) => s.replace(/''/g, "'");
/* 'ことば' を全部（正規表現・LIKE の文も入る。合わない物は後で DB が落とす） */
export function litStrings(def) {
  return [...String(def).matchAll(/'((?:[^']|'')*)'/g)].map((m) => unq(m[1]));
}
export function litNumbers(def) {
  return [...String(def).replace(/'(?:[^']|'')*'/g, ' ').matchAll(/(?<![\w.])-?\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));
}
/* 「この形である」の正規表現だけ（「この形でない」の !~ は除く） */
export function litPatterns(def) {
  const re = [...String(def).matchAll(/(?<![!~*])(?:~\*?) '((?:[^']|'')*)'/g)].map((m) => ({ re: unq(m[1]) }));
  const like = [...String(def).matchAll(/(?<![!~])~~ '((?:[^']|'')*)'/g)].map((m) => ({ like: unq(m[1]) }));
  return re.concat(like);
}
export function sampleLike(p, rnd) {
  let o = '';
  for (let i = 0; i < p.length; i++) {
    if (p[i] === '\\') { o += p[++i] || ''; continue; }
    if (p[i] === '%') { o += 'k' + Math.floor(rnd() * 1e6); continue; }
    o += p[i] === '_' ? 'k' : p[i];
  }
  return o;
}

/* 正規表現に合う文字を1つ作る（文字の組・くり返し・かっこ・または・前後の印だけ）。読めない書き方は null */
const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export function sampleRe(src, rnd) {
  let i = 0;
  const pick = (s) => s[Math.floor(rnd() * s.length)];
  const bad = () => { throw new Error('読めない'); };
  const cls = (c) => (c === 'd' ? '0123456789' : c === 'w' ? ALNUM + '_' : c === 's' ? ' ' : /[A-Za-z0-9]/.test(c) ? bad() : c);
  function set() {   // [ … ]
    let neg = false, s = '';
    if (src[i] === '^') { neg = true; i++; }
    for (let first = true; ; first = false) {
      if (i >= src.length) bad();
      if (src[i] === ']' && !first) { i++; break; }
      if (src.startsWith('[:', i)) bad();
      let c = src[i++];
      if (c === '\\') { c = src[i++]; if (/[dws]/.test(c)) { s += cls(c); continue; } if (/[A-Za-z0-9]/.test(c)) bad(); }
      if (src[i] === '-' && src[i + 1] !== ']') {
        let e = src[i + 1]; i += 2; if (e === '\\') e = src[i++];
        for (let k = c.charCodeAt(0); k <= e.charCodeAt(0); k++) s += String.fromCharCode(k);
      } else s += c;
    }
    if (!neg) return s;
    const r = [...ALNUM].filter((x) => !s.includes(x)).join('');
    return r || bad();
  }
  function atom() {
    const c = src[i++];
    if (c === '(') {
      if (src.startsWith('?:', i)) i += 2; else if (src[i] === '?') bad();
      const f = alt(); if (src[i++] !== ')') bad(); return f;
    }
    if (c === '[') { const s = set(); return () => pick(s); }
    if (c === '.') return () => pick(ALNUM);
    if (c === '\\') { const s = cls(src[i++]); return () => pick(s); }
    if (c === '^' || c === '$') return () => '';
    if (c === undefined || '*+?{'.includes(c)) bad();
    return () => c;
  }
  function rep(f) {
    let lo = 1, hi = 1;
    const m = /^(?:\{(\d+)(,?)(\d*)\}|([*+?]))\??/.exec(src.slice(i));
    if (!m) return f;
    i += m[0].length;
    if (m[4]) { lo = m[4] === '+' ? 1 : 0; hi = m[4] === '?' ? 1 : 8; }
    else { lo = Number(m[1]); hi = m[2] ? (m[3] ? Number(m[3]) : lo + 8) : lo; }
    hi = Math.min(hi, lo + 24);
    return () => { let o = ''; for (let n = lo + Math.floor(rnd() * (hi - lo + 1)); n > 0; n--) o += f(); return o; };
  }
  function seq() {
    const fs = [];
    while (i < src.length && src[i] !== '|' && src[i] !== ')') fs.push(rep(atom()));
    return () => fs.map((f) => f()).join('');
  }
  function alt() {
    const as = [seq()];
    while (src[i] === '|') { i++; as.push(seq()); }
    return () => as[Math.floor(rnd() * as.length)]();
  }
  try { const f = alt(); if (i !== src.length) return null; return f(); } catch (e) { return null; }
}

/* ── 列ごとの候補（いちばん試したい値を先に置く）── */
const TRICKY = '=架空の文,"引用"と\'一重\'\n2行目\t\\ 終わり 😀';
const hex = (rnd, n) => Array.from({ length: n }, () => '0123456789abcdef'[Math.floor(rnd() * 16)]).join('');
const uuid = (rnd) => { const h = hex(rnd, 32); return [h.slice(0, 8), h.slice(8, 12), '4' + h.slice(13, 16), 'a' + h.slice(17, 20), h.slice(20)].join('-'); };
const uniq = (a) => { const s = new Set(); return a.filter((v) => { const k = JSON.stringify(v); return !s.has(k) && s.add(k); }); };

/* col = { name, type（format_type の文字）}・defs = その列が出てくる決まりの文 */
export function basePool(col, defs, rnd) {
  const t = col.type.replace(/\(.*\)/, '');
  const strs = defs.flatMap(litStrings), nums = defs.flatMap(litNumbers);
  const pats = defs.flatMap(litPatterns);
  const texts = () => {
    const made = pats.flatMap((p) => Array.from({ length: 6 }, () => (p.like != null ? sampleLike(p.like, rnd) : sampleRe(p.re, rnd)))).filter((s) => s != null);
    const plain = [TRICKY, '架空の文字 ' + hex(rnd, 6), '架空', 'k' + hex(rnd, 5)];
    const shapes = ['2026-10-01', '2026-10-31', '2026-10', '09:30', '17:15', uuid(rnd), hex(rnd, 32), hex(rnd, 64), ...[1, 2, 3, 4].map((n) => 'kakuu-' + n + hex(rnd, 4) + '@example.com'), '101', '1', '-', ''];
    /* 決まりに形・語があれば、それを先にする（どこにでも入る文を先にすると、ありえない値の行になる） */
    return strs.length || pats.length ? strs.filter((s) => s !== '').concat(made, plain, shapes) : plain.concat(shapes);
  };
  const ints = (max) => uniq([3, 1, 2, 5, 10, 30, 60, 100, 480, 2026, 0].concat(nums, nums.map((n) => n + 1), nums.map((n) => n - 1)))
    .filter((n) => Number.isInteger(n) && Math.abs(n) <= max);
  let v;
  if (t === 'text' || t === 'character varying' || t === 'character') v = texts();
  else if (t === 'uuid') v = Array.from({ length: 6 }, () => uuid(rnd));
  else if (t === 'boolean') v = [true, false];
  else if (t === 'smallint') v = ints(32767);
  else if (t === 'integer') v = ints(2147483647);
  else if (t === 'bigint') v = nums.length ? ints(Number.MAX_SAFE_INTEGER) : [1790000000123, 7, 3, 1, 0];
  else if (t === 'numeric' || t === 'double precision' || t === 'real') v = uniq([36.1234567, 1.25, 2, 36.5, 50.5].concat(nums, nums.map((n) => n + 0.5), nums.map((n) => n - 0.5), [0]));
  else if (t === 'date') v = strs.filter((s) => /^\d{4}-\d\d-\d\d$/.test(s)).concat(['2026-10-01', '2026-10-15', '2026-10-31', '2027-07-31', '2028-02-29', '2027-01-01']);
  else if (/^timestamp/.test(t)) v = ['2026-10-01T09:30:12.345678+09:00', '2026-10-01T17:15:00.000001+09:00', '2026-10-01T12:00:00+09:00', '2026-10-15T23:59:59.999999+09:00'];
  else if (/^time /.test(t) || t === 'time') v = ['09:30:00', '17:15:30', '10:00:00', '12:45:00.5'];
  else if (t === 'interval') v = ['01:30:00', '1 day'];
  else if (t === 'jsonb' || t === 'json') {
    v = [{ '名前': TRICKY, '数': 2.5, '空': null, '並び': [1, 'b,c', { x: [] }] }, ['架空', 'b,c'], [{ id: 'k1', '名前': '架空' }], {}, [], '架空', 3];
    const ks = strs.filter((s) => /^[A-Za-z_][\w]*$/.test(s));
    if (ks.length) v.push(Object.fromEntries(ks.map((k) => [k, '架空'])));
    nums.filter((n) => Number.isInteger(n) && n > 3 && n <= 30).forEach((n) => v.push(Array.from({ length: n }, (x, i) => (i % 2 ? i : '架空' + i))));
  } else if (t === 'bytea') v = ['\\x00ff10', '\\x'];
  else if (/\[\]$/.test(t)) {
    const b = t.slice(0, -2);
    v = /int/.test(b) ? [[3, 1, 2], [1], [0], []] : b === 'date' ? [['2026-10-01', '2026-10-31'], []] : b === 'uuid' ? [[uuid(rnd)], []] : [['架空', 'b,c', '"q"', '\\'], []];
    if (!/int|date|uuid/.test(b)) { if (strs.length) v.unshift(uniq(strs).slice(0, 2), uniq(strs).slice(0, 1)); pats.forEach((p) => { const s = p.re && sampleRe(p.re, rnd); if (s) v.unshift([s]); }); }
  } else v = null;   // 知らない型（report.noValue に出る）
  return v && uniq(v);
}

/* ── 試験の DB の中だけの道具（書き出す側の DB にだけ置く。public の外なので、書き出しには出ない）── */
const KIT = `
create schema su_seed;
-- 行がその決まりに合うか（落ちた・合わないは false。決まりの答えが null の時は DB と同じく合格）
create function su_seed.ok(p_tbl text, p_row jsonb, p_expr text) returns boolean language plpgsql as $f$
declare r boolean;
begin
  execute format('select coalesce((%s), true) from jsonb_populate_record(null::public.%I, $1)', p_expr, p_tbl) into r using p_row;
  return r;
exception when others then return false;
end $f$;
-- 空の列を、候補の先頭から1つずつ試して埋める（決まりに合う間だけ）
create function su_seed.fill(p_tbl text, p_row jsonb, p_pool jsonb, p_expr text) returns jsonb language plpgsql as $f$
declare c text; v jsonb; r jsonb := p_row;
begin
  for c in select k from jsonb_object_keys(p_pool) k order by k loop
    continue when jsonb_typeof(coalesce(r -> c, 'null'::jsonb)) <> 'null';
    for v in select x from jsonb_array_elements(p_pool -> c) x loop
      if su_seed.ok(p_tbl, r || jsonb_build_object(c, v), p_expr) then r := r || jsonb_build_object(c, v); exit; end if;
    end loop;
  end loop;
  return r;
end $f$;
-- 行を入れる。つながりの列は親の表に入っている値に替える。重なりで入らない時は、値をずらして8回まで試す（p_vary ＝ 2列以上の決まりに出てこない列の候補）。
-- 入らなかった行は飛ばし、重なり（23505）で入らなかった行の数 dup と、それ以外の理由 bad（SQLSTATE）を返す
create function su_seed.put(p_tbl text, p_rows jsonb, p_fks jsonb, p_vary jsonb, p_tenant uuid) returns jsonb language plpgsql as $f$
declare src jsonb; r jsonb; f jsonb; p jsonb; c text; k int; a int; i int := 0; n int := 0; v_dup int := 0; v_bad text[] := '{}'; v_err text; v_last text; v_cols text; m bigint; v_w text;
begin
  execute format('alter table public.%I disable trigger user', p_tbl);
  for src in select x from jsonb_array_elements(p_rows) x loop
    i := i + 1;
    for a in 0 .. 7 loop
      r := src || jsonb_build_object('tenant_id', p_tenant);
      if a > 0 then   -- 値をずらす（空にした列は空のまま）
        for c in select x from jsonb_object_keys(p_vary) x loop
          continue when jsonb_typeof(coalesce(r -> c, 'null'::jsonb)) = 'null' or jsonb_array_length(p_vary -> c) = 0;
          r := r || jsonb_build_object(c, p_vary -> c -> ((i + a) % jsonb_array_length(p_vary -> c)));
        end loop;
      end if;
      for f in select x from jsonb_array_elements(p_fks) x loop
        -- 空のままにする列は、つながない
        continue when exists (select 1 from jsonb_array_elements_text(f -> 'cols') e where e <> 'tenant_id' and jsonb_typeof(coalesce(r -> e, 'null'::jsonb)) = 'null');
        v_w := case when f -> 'refcols' ? 'tenant_id' then format('p.tenant_id = %L', p_tenant) else 'true' end;
        execute format('select count(*) from %s p where %s', f ->> 'ref', v_w) into m;
        p := '{}';   -- 親がまだ無い時（自分の表の前の行を指す列の1行目）は空にする
        if m > 0 then execute format('select to_jsonb(p) from %s p where %s order by p.ctid offset %s limit 1', f ->> 'ref', v_w, (i - 1 + a) % m) into p; end if;
        for k in 0 .. jsonb_array_length(f -> 'cols') - 1 loop
          if f -> 'cols' ->> k <> 'tenant_id' then r := r || jsonb_build_object(f -> 'cols' ->> k, p -> (f -> 'refcols' ->> k)); end if;
        end loop;
      end loop;
      select string_agg(format('%I', x), ', ') into v_cols from jsonb_object_keys(r) x;
      v_err := null;
      begin
        execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, $1)', p_tbl, v_cols, v_cols, p_tbl) using r;
        set constraints all immediate;   -- 確かめを後回しにするつながりも、ここで確かめる（残すと、下の alter table が 55006 で止まる）
        n := n + 1;
      exception when others then v_err := sqlstate; v_last := sqlstate;
      end;
      exit when v_err is null or v_err <> '23505';
    end loop;
    if v_err = '23505' then v_dup := v_dup + 1; elsif v_err is not null and not v_err = any (v_bad) then v_bad := v_bad || v_err; end if;
  end loop;
  execute format('alter table public.%I enable trigger user', p_tbl);
  return jsonb_build_object('n', n, 'err', v_last, 'dup', v_dup, 'bad', v_bad);
end $f$;
`;

const CATALOG = `select jsonb_agg(x order by x ->> 'name') from (select jsonb_build_object('name', r.relname,
  'cols', (select jsonb_agg(jsonb_build_object('name', a.attname, 'type', format_type(a.atttypid, a.atttypmod), 'notnull', a.attnotnull,
             'identity', a.attidentity <> '', 'generated', a.attgenerated <> '', 'serial', pg_get_serial_sequence(format('public.%I', r.relname), a.attname) is not null) order by a.attnum)
             from pg_attribute a where a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped),
  'checks', (select coalesce(jsonb_agg(jsonb_build_object('expr', pg_get_expr(c.conbin, c.conrelid),
             'src', (select coalesce(string_agg(p.prosrc, E'\\n'), '') from pg_depend d join pg_proc p on p.oid = d.refobjid
                      where d.classid = 'pg_constraint'::regclass and d.objid = c.oid and d.refclassid = 'pg_proc'::regclass),
             'cols', (select jsonb_agg(a.attname) from unnest(c.conkey) k join pg_attribute a on a.attrelid = r.oid and a.attnum = k)) order by c.conname), '[]')
             from pg_constraint c where c.conrelid = r.oid and c.contype = 'c' and c.conkey is not null),
  'fks', (select coalesce(jsonb_agg(jsonb_build_object('ref', format('%I.%I', fn.nspname, fr.relname), 'self', c.confrelid = c.conrelid,
             'cols', (select jsonb_agg(a.attname order by k.o) from unnest(c.conkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.n),
             'refcols', (select jsonb_agg(a.attname order by k.o) from unnest(c.confkey) with ordinality k(n, o) join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k.n)) order by c.conname), '[]')
             from pg_constraint c join pg_class fr on fr.oid = c.confrelid join pg_namespace fn on fn.oid = fr.relnamespace
            where c.conrelid = r.oid and c.contype = 'f' and not (fn.nspname = 'public' and fr.relname = 'tenants'))) as x
  from pg_class r join pg_namespace n on n.oid = r.relnamespace
 where n.nspname = 'public' and r.relkind = 'r' and exists (select 1 from pg_attribute a where a.attrelid = r.oid and a.attname = 'tenant_id' and not a.attisdropped)) q;`;

/* つながりの親を先にする（輪になっている時は、あきらめて並べる＝入らなければ report に出る） */
export function parentsFirst(tables) {
  const by = new Map(tables.map((t) => [t.name, t])), out = [], state = new Map();
  const visit = (t) => {
    if (state.has(t.name)) return;
    state.set(t.name, 1);
    for (const f of t.fks) { const p = by.get(f.ref.replace(/^public\./, '').replace(/"/g, '')); if (p && p !== t) visit(p); }
    out.push(t);
  };
  tables.forEach(visit);
  return out;
}

const FK_MARK = 1;   // つながりの列の仮の値（入れる時に、親の表に入っている値に替わる）

/* 全部の表へ架空の行を入れる。sql(文) は psql の答えの文字を返す関数・dollar(文字) は SQL の文字の囲み */
/* only = 入れる表の名前（無ければ全部）・hints = { '表.列': [候補] }（専用の関数で中の形まで確かめる列だけ、見本を渡す） */
export function seedAll({ sql, dollar, tenants, only = null, hints = {}, seed = 20261224 }) {
  const js = (v) => dollar(JSON.stringify(v)) + '::jsonb';
  sql(KIT);
  const tables = parentsFirst(JSON.parse(sql(CATALOG).trim()).filter((t) => !only || only.includes(t.name)));
  const report = { tables: tables.length, noValue: [], failed: [], dropped: [], dup: 0, rows: {} };
  for (const [ti, tenant] of tenants.entries()) {
    /* 1・2. 列ごとの候補を作り、1列だけの決まりで落とす */
    const ask = [];
    for (const t of tables) {
      t.pool = {}; t.rnd = makeRnd(seedOf(t.name, seed + ti * 7919));
      const rnd = t.rnd;
      const fkCols = new Set(t.fks.flatMap((f) => f.cols));
      for (const c of t.cols) {
        if (c.name === 'tenant_id' || c.identity || c.generated || c.serial) continue;
        if (fkCols.has(c.name)) { t.pool[c.name] = /^(text|char)/.test(c.type) ? ['k'] : c.type === 'uuid' ? [uuid(rnd)] : [FK_MARK]; continue; }
        const mine = t.checks.filter((k) => k.cols.includes(c.name));
        const pool = (hints[t.name + '.' + c.name] || []).concat(basePool(c, mine.map((k) => k.expr + '\n' + k.src), rnd) || []);
        if (!pool.length) { if (!ti) report.noValue.push(t.name + '.' + c.name + '（知らない型 ' + c.type + '）'); t.pool[c.name] = []; continue; }
        t.pool[c.name] = pool;
        const one = mine.filter((k) => k.cols.length === 1).map((k) => '(' + k.expr + ')').join(' and ');
        if (one || /[(]/.test(c.type)) ask.push({ t: t.name, c: c.name, e: one || 'true', v: pool });
      }
    }
    const res = JSON.parse(sql(`select jsonb_agg(jsonb_build_object('t', a ->> 't', 'c', a ->> 'c', 'v', (select coalesce(jsonb_agg(v order by o), '[]') from jsonb_array_elements(a -> 'v') with ordinality u(v, o)
      where su_seed.ok(a ->> 't', jsonb_build_object(a ->> 'c', v), a ->> 'e')))) from jsonb_array_elements(${js(ask)}) a;`).trim() || '[]');
    const by = new Map(tables.map((t) => [t.name, t]));
    for (const r of res || []) by.get(r.t).pool[r.c] = r.v;
    /* 3. 行の下書き。n 番目の行は候補を1つずつずらして選ぶ（重ならない決まりのある列で、同じ値が並ばないように） */
    const draft = (t, n, nulls) => {
      const row = {};
      for (const c of t.cols) {
        const p = t.pool[c.name];
        if (!p) continue;
        if (!p.length) { if (c.notnull && !ti && !report.noValue.includes(t.name + '.' + c.name)) report.noValue.push(t.name + '.' + c.name); continue; }
        row[c.name] = nulls(c) ? null : p[(n < 3 ? n : Math.floor(t.rnd() * p.length)) % p.length];
      }
      return row;
    };
    const work = [];
    for (const t of tables) {
      t.multi = t.checks.filter((k) => k.cols.length > 1).map((k) => '(' + k.expr + ')').join(' and ');
      const keep = (c) => c.notnull;
      if (!t.multi) { t.rows = [draft(t, 0, () => false), draft(t, 1, (c) => !keep(c)), draft(t, 2, () => false), draft(t, 3, () => false), draft(t, 4, () => false)]; continue; }
      const mc = new Set(t.checks.filter((k) => k.cols.length > 1).flatMap((k) => k.cols));
      t.mc = mc;
      const tries = [];
      /* 3つに1つは、空にできる列を多めに空にする（空の値の戻りも確かめるため） */
      for (let n = 0; n < 900; n++) tries.push(draft(t, n, (c) => !keep(c) && (mc.has(c.name) ? t.rnd() < (n % 3) * 0.35 : n % 3 === 2)));
      work.push({ t: t.name, e: t.multi, r: tries, p: t.pool });   // 埋めるのは全部の列（決まりに出ない列も、空にした下書きだけが残ると空のままになるため）
    }
    const pass = work.length ? JSON.parse(sql(`select jsonb_object_agg(a ->> 't', (select coalesce(jsonb_agg(o - 1 order by o), '[]') from jsonb_array_elements(a -> 'r') with ordinality u(v, o)
      where su_seed.ok(a ->> 't', v, a ->> 'e'))) from jsonb_array_elements(${js(work)}) a;`).trim()) : {};
    /* 通った行から、空の列の並びと語の組み合わせが違う物を優先して24行まで選び、空の列を埋める */
    for (const w of work) {
      const t = by.get(w.t), sig = (r) => [...t.mc].map((c) => (r[c] == null ? '' : typeof r[c] === 'string' && /^[a-z_]{2,20}$/.test(r[c]) ? r[c] : '1')).join('|');
      const ok = pass[w.t].map((i) => w.r[i]), seen = new Set();
      const first = ok.filter((r) => !seen.has(sig(r)) && seen.add(sig(r)));
      const nulls = (r) => Object.values(r).filter((v) => v === null).length;
      t.bare = ok.length ? ok.reduce((a, b) => (nulls(b) > nulls(a) ? b : a)) : null;   // 空の列がいちばん多い行（埋めずにそのまま1行入れる）
      w.r = first.concat(ok.filter((r) => !first.includes(r))).slice(0, 24);
    }
    const good = work.length ? JSON.parse(sql(`select jsonb_object_agg(a ->> 't', (select coalesce(jsonb_agg(su_seed.fill(a ->> 't', v, a -> 'p', a ->> 'e') order by o), '[]')
      from jsonb_array_elements(a -> 'r') with ordinality u(v, o))) from jsonb_array_elements(${js(work)}) a;`).trim()) : {};
    for (const t of tables.filter((x) => x.multi)) {
      const list = good[t.name] || [];
      if (!list.length && !ti) report.failed.push(t.name + '（2列以上の決まりに合う行を作れない）');
      /* まだ値の入っていない列が増える行を先に取り、残りは3行まで */
      const have = new Set(), rows = [];
      const news = (r) => Object.keys(r).filter((k) => r[k] !== null && !have.has(k)).length;
      /* 自分の表の前の行を指す列が決まりに出てくる表は、その列が空の行を1つ必ず入れる（ほかの行が指す先になる） */
      const self = t.fks.filter((f) => f.self).flatMap((f) => f.cols).filter((c) => t.mc.has(c));
      for (;;) {
        const best = list.filter((r) => !rows.includes(r) && (rows.length || self.every((c) => r[c] == null))).sort((a, b) => news(b) - news(a))[0];
        if (!best || (!news(best) && rows.length >= 3)) break;
        rows.push(best); Object.keys(best).forEach((k) => { if (best[k] !== null) have.add(k); });
      }
      if (t.bare) rows.push(t.bare);
      t.rows = rows;
    }
    /* 自分の表の前の行を指す列は、空の行を先に入れてから指す */
    for (const t of tables) {
      const self = t.fks.filter((f) => f.self).flatMap((f) => f.cols).filter((c) => c !== 'tenant_id');
      if (self.length) t.rows.sort((a, b) => self.filter((c) => a[c] != null).length - self.filter((c) => b[c] != null).length);
    }
    /* 4. 親の表から順に入れる */
    const vary = (t) => { const fk = new Set(t.fks.flatMap((f) => f.cols)); return Object.fromEntries(Object.entries(t.pool).filter(([c]) => !fk.has(c) && !(t.mc && t.mc.has(c)))); };
    const put = sql(tables.map((t) => `select ${dollar(t.name)} || ' ' || su_seed.put(${dollar(t.name)}, ${js(t.rows)}, ${js(t.fks)}, ${js(vary(t))}, '${tenant}')::text;`).join('\n')).trim().split('\n');
    for (const l of put) {
      const m = /^(\S+) (\{.*\})$/.exec(l), o = JSON.parse(m[2]);
      if (!ti) report.rows[m[1]] = o.n;
      report.dup += o.dup;
      if (o.bad.length) report.dropped.push(m[1] + '（' + o.bad.join('・') + '）');
      if (!o.n) report.failed.push(m[1] + '（' + (ti ? 'ほかの事業者・' : '') + '入らない・SQLSTATE ' + o.err + '）');
    }
  }
  sql('drop schema su_seed cascade;');
  /* どの行でも空のままの列（値の戻りを確かめられない列）を数える */
  const blank = JSON.parse(sql(`select coalesce(jsonb_agg(z), '[]') from (${tables.map((t) => `select ${dollar(t.name + '.')} || k as z from (select to_jsonb(r) j from public."${t.name}" r where tenant_id = '${tenants[0]}') q, jsonb_object_keys(j) k
     group by k having bool_and(jsonb_typeof(j -> k) = 'null')`).join(' union all ')}) y;`).trim());
  report.blank = blank;
  /* 空にできるのに、空の行が1つも無い列（空の値の戻りは確かめていない）を数える */
  const nn = new Set(tables.flatMap((t) => t.cols.filter((c) => c.notnull || c.generated).map((c) => t.name + '.' + c.name)));
  report.neverNull = JSON.parse(sql(`select coalesce(jsonb_agg(z), '[]') from (${tables.map((t) => `select ${dollar(t.name + '.')} || k as z from (select to_jsonb(r) j from public."${t.name}" r where tenant_id = '${tenants[0]}') q, jsonb_object_keys(j) k
     group by k having bool_and(jsonb_typeof(j -> k) <> 'null')`).join(' union all ')}) y;`).trim()).filter((x) => !nn.has(x));
  report.nullable = tables.reduce((s, t) => s + t.cols.filter((c) => !c.notnull && !c.generated).length, 0);
  report.cols = tables.reduce((s, t) => s + t.cols.length, 0);
  return report;
}
