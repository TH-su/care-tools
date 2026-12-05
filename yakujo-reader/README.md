# 薬情よみとり（事務所の Mac 専用）

薬情・お薬手帳のシール・調剤明細書の写真や PDF を、**事務所の Mac の中だけで**読んで、
入居者マスタの「📥 薬情の取り込み」で開く「結果のファイル」を作る道具です。

- 読むのは Apple の文字読み取り（Mac に組み込み）。**ネットにはつながず、外へは送りません。**
- 元の写真・PDF は書き換えません。読み終えた書類（読めない所が無かったもの）だけを、結果のファイルを書けた後に Mac のごみ箱へ移します（取り出せます・2026-10-23）。
- 画面（ターミナル）には件数と時間だけを出します。氏名や薬の名前は出しません。

## 使い方

1. Finder で、ホームの「薬情よみとり」→「入れる」フォルダに、写真（HEIC・JPEG・PNG）か PDF を入れる
   - 入居者マスタの詳細画面「📷 薬情・お薬シールの写真を入れる」（薬剤情報の欄の上）からも入れられます。管理者が、この Mac の Chrome で開いている時だけ出ます。
     初回だけ「「入れる」フォルダを選ぶ」でこのフォルダを選びます（次からは Chrome が覚えます）
2. 「薬情よみとり」フォルダの **読む.command** をダブルクリック
3. 「できました」と出たら、「結果」フォルダが開く。入居者マスタの「📥 薬情の取り込み」から、その中のファイルを開く
4. 読み終えた書類は、「読む」が Mac のごみ箱へ移します。「入れる」に残るのは、読めない所があった書類・文字が見つからなかった書類・読まなかった書類です（撮り直すか、確かめてから消す）

初めて使う時だけ、このフォルダ（リポジトリの `yakujo-reader/`）の **読む.command** をダブルクリックします。
ホームに「薬情よみとり」フォルダ（入れる・結果）と、次から使う近道 **読む.command** ができます。

## 決まり

| 項目 | 中身 |
|---|---|
| 1回に読む数 | 20件まで（読んだ書類を「入れる」から外して、もう一度動かすと残りを読む） |
| 1ファイルの大きさ | 10MB まで |
| PDF のページ | 1つにつき10ページまで（それより後は読まず、結果と画面に知らせる） |
| 結果のファイル | 読んだ文字・位置・ページの画像（縮小）。**個人情報そのもの**なので、本人だけが読める権限で書く |
| 読み終えた書類 | 読めない所が無かった書類だけを、結果のファイルを書けた後に Mac のごみ箱へ移す（代表者の決定 2026-10-23）。読んでいる間に置き換わったファイル・読めない所があった書類（開けない写真・11ページ以上の PDF・読めないページ）・文字が1行も見つからなかった書類・読まなかったファイルは「入れる」に残す |
| 結果のファイルの消え方 | 24時間たつと、次にこの道具を動かした時に消える（本人の決定 2026-10-22）。下の「1日1回の消去」を入れた Mac では、道具を動かさない日も毎朝4時（眠っていた時は起きた時・ログインした時）に消える。どちらも「24時間を過ぎたか」を見る時にだけ消すので、長くて2日ほど残ることがある。取り込みが終わったら「結果」の中を消してもよい |
| Time Machine | 「薬情よみとり」フォルダを写しから外す（初回に自動で設定・管理者の権限は要らない）。Mac の中の一時的な写し（ローカルスナップショット）は外せないが、ふつう24時間ほどで消える |
| 写真の向き | 写真の情報（縦横）どおりに直してから読む。6000万画素を超える写真は読まない |
| PDF の入力欄・注釈 | 入力欄に書かれた文字・注釈も描いてから読む |

## 1日1回の消去（launchd・この道具を使う Mac に1回だけ入れる）

「読む」を動かさない日が続くと、結果のファイル（個人情報そのもの）が残り続けます。
Mac の定期実行の仕組み（launchd）で、24時間を過ぎた結果のファイルを毎日1回消します。

- 消す物は「読む」が動いた時に消す物と同じ（`結果` の中の `薬情よみとり_*.json` で24時間を過ぎた物と、書きかけの `.薬情よみとり_*.json.tmp` で1時間を過ぎた物）。ほかのファイル・「入れる」の書類・ごみ箱には触らない
- 動くのは毎朝4時。その時刻に Mac が眠っていれば起きた時に、電源が切れていればログインした時に動く
- 何も画面に出さず、外へは送らない。「薬情よみとり」フォルダが無い時は何もしない

### 入れ方

1. 「ターミナル」を開く（Finder →「アプリケーション」→「ユーティリティ」→「ターミナル」）
2. 次の全体をコピーしてターミナルに貼り、Enter を押す（設定のファイルを作る。何も出なければ成功）

```bash
mkdir -p ~/Library/LaunchAgents && cat > ~/Library/LaunchAgents/local.yakujo-reader.cleanup.plist <<'EOF'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>local.yakujo-reader.cleanup</string>
  <key>ProgramArguments</key>
  <array>
    <string>/bin/sh</string>
    <string>-c</string>
    <string>OUT="$HOME/薬情よみとり/結果"; [ -d "$OUT" ] || exit 0; find "$OUT" -maxdepth 1 -type f -name '薬情よみとり_*.json' -mmin +1440 -delete 2&gt;/dev/null; find "$OUT" -maxdepth 1 -type f -name '.薬情よみとり_*.json.tmp' -mmin +60 -delete 2&gt;/dev/null; exit 0</string>
  </array>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>4</integer><key>Minute</key><integer>0</integer></dict>
  <key>RunAtLoad</key><true/>
</dict>
</plist>
EOF
```

3. 次の1行を貼って Enter を押す（形の確かめ。`OK` と出れば成功）

```bash
plutil -lint ~/Library/LaunchAgents/local.yakujo-reader.cleanup.plist
```

4. 次の1行を貼って Enter を押す（動かし始める。何も出なければ成功。その場で1回消す）

```bash
launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/local.yakujo-reader.cleanup.plist
```

5. 次の1行を貼って Enter を押す（入ったかの確かめ。`last exit code = 0` の行があれば成功）

```bash
launchctl print gui/$(id -u)/local.yakujo-reader.cleanup | grep -E 'state|last exit code'
```

### 止め方・外し方

次の2行を1行ずつ貼って Enter を押す（止める → 設定のファイルを消す）。消した後は、前と同じく「読む」を動かした時だけ消える。

```bash
launchctl bootout gui/$(id -u)/local.yakujo-reader.cleanup
```

```bash
rm ~/Library/LaunchAgents/local.yakujo-reader.cleanup.plist
```

- 中身を変えた時（この README の設定が新しくなった時）は、止め方の1行目 → 入れ方の2〜4 の順に、入れ直す
- 消す物の決まり（名前・24時間・1時間）は `読む.command` の「24時間を過ぎた結果のファイルを消す」と同じにする。片方を変えたら両方を変える

## 初回の準備（Mac に必要なもの）

Apple のコマンドラインツール（`swiftc`）が要ります。無い時は、ダブルクリックした画面に入れ方が出ます。
道具の本体（`yakujo-reader.swift`）は、初回と、本体が新しくなった時だけ、Mac の中で作り直します（ホームの「薬情よみとり/.道具」）。

## 結果のファイルの形（入居者マスタが読む）

```
{ "kind": "yakujo-yomitori", "v": 1, "createdAt": "2026-10-22T15:50:34+09:00",
  "reader": { "name": "薬情よみとり", "version": "1.1", "engine": "apple-vision", ... },
  "docs": [ { "no": 1, "file": "<元のファイル名>", "type": "photo|pdf", "error": "", "note": "", "pagesTotal": 1,
              "pages": [ { "no": 1, "w": 1200, "h": 900, "error": "", "img": "data:image/jpeg;base64,…",
                           "codes": { "qr": 0, "other": 0 },
                           "lines": [ { "t": "<読んだ文字>", "x": 0.04, "y": 0.20, "w": 0.30, "h": 0.02, "c": 1 } ] } ] } ],
  "skipped": [ { "file": "<元のファイル名>", "why": "<読まなかった理由>" } ] }
```

- 位置（x・y・w・h）は、ページの左上を原点にした 0〜1 の割合。行はおおよそ上から下・左から右に並ぶが、傾いた写真では崩れるので、**使う側は位置で組み直す**。
- PDF の `pagesTotal` は元のページ数。11ページ以上の時は、はじめの10ページだけを読み、`note` に書く。読めないページも番号を詰めずに入れ、そのページの `error` に理由を書く。
- `c` は読み取りの確からしさ（0〜1）。
