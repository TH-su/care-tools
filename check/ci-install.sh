#!/usr/bin/env bash
# GitHub Actions で試験の道具を入れる（2026-12-14 本人指示「道具を入れる手順にやり直しを足して」）
#
#   bash check/ci-install.sh apt <パッケージ…>   … apt で入れる（日本語の字形・pdftoppm など）
#   bash check/ci-install.sh browser             … check/ で playwright と Chromium（と必要な部品）を入れる
#
# 配信元が一時的に断る（403・つながらない）と試験が全部落ちていたので、
# 失敗した時は 20秒・40秒 待って最大3回まで入れ直す。3回とも失敗した時だけ失敗にする。
# 試験で使わない Microsoft の apt の配信元（GitHub の機械に初めから入っている）は読まないようにする
# （2026-12-14 にここが 403 を返して apt-get update ごと止まった）。
# 手元の Mac では使わない（CI だけ）。
set -u

retry() {
  local n=1 wait=20
  while true; do
    "$@" && return 0
    if [ "$n" -ge 3 ]; then
      echo "::error::道具を入れられませんでした（3回試した）: $*"
      return 1
    fi
    echo "::warning::道具を入れるのに失敗しました（${n}回目）。${wait}秒待ってやり直します: $*"
    sleep "$wait"
    n=$((n + 1)); wait=$((wait * 2))
  done
}

drop_unused_sources() {
  sudo rm -f /etc/apt/sources.list.d/microsoft-prod.list /etc/apt/sources.list.d/microsoft-prod.sources 2>/dev/null || true
}

apt_install() {
  sudo apt-get update -qq && sudo apt-get install -y -qq "$@"
}

browser_install() {
  ( cd "$(dirname "$0")" &&
    npm install --no-save --no-package-lock --no-audit --no-fund playwright@1.66.0 &&
    npx playwright install --with-deps chromium )
}

case "${1:-}" in
  apt)
    shift
    [ "$#" -gt 0 ] || { echo "入れるパッケージがありません"; exit 2; }
    drop_unused_sources
    retry apt_install "$@"
    ;;
  browser)
    drop_unused_sources
    retry browser_install
    ;;
  *)
    echo "使い方: bash check/ci-install.sh apt <パッケージ…> | browser"; exit 2 ;;
esac
