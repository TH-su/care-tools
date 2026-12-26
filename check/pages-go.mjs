#!/usr/bin/env node
/* 公開（pages.yml）が、試験に合格した版を配ってよいかを決める（2026-12-26 本人指示「公開の順番待ちの直し」）。
 *
 *   取り込みが続くと、試験が終わる頃には main が先へ進んでいて、「今の main の先頭の版だけ配る」守りで
 *   公開が見送られ続けていた（2026-12-26 に3回続けて見送り・約35分）。
 *   守りの目的は「古い版で上書きしない」なので、比べる相手を main の先頭から「今配っている版」に変える。
 *
 *   配る: 試験した版が main の先頭 ／ 試験した版が、今配っている版より後（今配っている版の子孫）
 *   配らない: 今配っている版と同じ・それより前・枝が分かれている ／ 今配っている版が分からない（先頭でない時は今までどおり見送る）
 *
 *   今配っている版は、公開サイトの deployed-sha.txt（配る時に pages.yml が置く・コミットの番号だけ）で知る。
 *   前後は GitHub の比べる口（compare）の status で知る: ahead＝後 ／ behind・identical・diverged＝配らない。
 *
 *   使い方（pages.yml から）: node check/pages-go.mjs --got <sha> --head <sha> --deployed <sha か空> --cmp <status か空>
 *   出力: 1行目が go=1 か go=0、2行目が理由（人が読む文）。 */
const SHA = /^[0-9a-f]{40}$/;

export function decide(o) {
  const got = String(o.got || ''), head = String(o.head || ''), dep = String(o.deployed || '').trim(), cmp = String(o.cmp || '').trim();
  if (!SHA.test(got)) return { go: false, why: '試験した版が分からないので配りません' };
  if (!head || head === got) return { go: true, why: '試験した版は main の先頭です' };
  if (!SHA.test(dep)) return { go: false, why: '今配っている版が分からないので、main の先頭でない版は配りません（後の版の試験が成功した時に配られます）' };
  if (dep === got) return { go: false, why: 'この版はもう配っています' };
  if (cmp === 'ahead') return { go: true, why: '試験した版は main の先頭ではありませんが、今配っている版より後なので配ります' };
  return { go: false, why: '試験した版は今配っている版より後ではないので配りません（古い版で上書きしない）' };
}

if (import.meta.url === 'file://' + process.argv[1]) {
  const a = {}; for (let i = 2; i < process.argv.length; i += 2) a[String(process.argv[i]).replace(/^--/, '')] = process.argv[i + 1] || '';
  const r = decide(a);
  process.stdout.write('go=' + (r.go ? '1' : '0') + '\n' + r.why + '\n');
}
