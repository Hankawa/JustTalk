<div align="center">

<img src="resources/logo.svg" width="96" alt="">

# JustChat

言語が違う友だちと、そのまま話せるボイスチャット。<br>
それぞれが自分の言語で話し、相手の話は自分の言語で、相手本人の声に近い音声で聞こえます。

[English](README.md) · [简体中文](README.zh.md) · **日本語** · [한국어](README.ko.md)

**[ブラウザですぐ使う](https://justchat.party)** · **[Windows 版をダウンロード](https://justchat.party/download/)**

登録もインストールも不要です。招待リンクを開いて名前を入れれば、そのまま会話に入れます。

</div>

![4人の通話](docs/images/call.webp)

Windows とブラウザで使える音声・テキストチャットです。音声認識、翻訳、音声合成は参加者のパソコンで行います。アカウント登録はありません。Windows 版は私たちのサーバーなしで動きます。ブラウザ版 [justchat.party](https://justchat.party) は、ページの読み込みと接続の手助けにそのサーバーを使います。

グループにはテキストチャンネルと、いつでも出入りできるボイスチャンネルを作れます。ウィンドウや画面は音つきで共有でき、複数人が同時に共有できます。

対応言語：中国語、英語、日本語、韓国語、ドイツ語、フランス語、スペイン語、イタリア語、ポルトガル語、ロシア語、インドネシア語、タイ語、ベトナム語、オランダ語、トルコ語、ヒンディー語、マレー語。試験的：アラビア語、ポーランド語、スウェーデン語、広東語

## インストール

1. [justchat.party/download](https://justchat.party/download/) から `JustChat-Setup-x.y.z.exe` をダウンロードして実行します。コード署名がないため、Windows の確認画面で「詳細情報 › 実行」を選んでください。
2. 名前と聞きたい言語を設定し、モデルをダウンロードします。
3. フレンドコードを送るか、ルームを作成して招待リンクを共有します。

| | すべて | 字幕のみ |
|---|---|---|
| GPU | メモリ 8 GB（4–6 GB では小型の認識モデルを使用） | 不要 |
| または CPU | 高速な 6 コア以上 | 4 コア |
| メモリ | 12 GB | 8 GB |
| ダウンロード | 4.3 GB | 3.0 GB |

64 ビット版 Windows 10 / 11 が必要です。インドネシア語、タイ語、ベトナム語など、2 つ目の音声モデルが話す言語の音声で聞くには、追加の音声パック（3 GB）と 8 GB の GPU が必要です。

## 知っておいてほしいこと

- 翻訳は間違えることがあります。原文は常に表示されます。
- 参加者同士が直接つながるため、お互いの IP アドレスが見えます。TURN サーバーを設定すると隠せます。
- 録音、チャット、キーはパソコンに保存されます。声の特徴は許可した場合だけ通話相手に送られます。
- ログインリンク（30 分間有効）で、アカウント、フレンド、グループをブラウザ版、デスクトップ版、ほかのパソコンに移せます。
- パソコンを買い替えるときは、アカウント、フレンド、チャットを暗号化された画像（ID カード）として保存し、ネットを通さず新しいパソコンで復元することもできます。
- 異なるネットワーク間の通話は、まだ十分に検証していません。問題は [Issues](https://github.com/Hankawa/JustTalk/issues) へお願いします。

開発については [CONTRIBUTING](CONTRIBUTING.md)（英語）をご覧ください。ライセンス：[Apache License 2.0](LICENSE)（© 2026 Hankawa）、[第三者のコンポーネント](THIRD-PARTY-NOTICES.md)

## 支援

JustChat は無料のオープンソースです。友だちとの会話に役立ったら、開発を支援していただけるとうれしいです。

[![Support JustChat on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/hankawa)

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=Hankawa/JustTalk&type=Date)](https://www.star-history.com/#Hankawa/JustTalk&Date)
