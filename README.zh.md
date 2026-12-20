<div align="center">

<img src="resources/logo.svg" width="96" alt="">

# JustChat

和语言不同的朋友直接语音聊天。<br>
每个人说自己的语言，听到的是自己的语言，声音仍是对方本人的。

[English](README.md) · **简体中文** · [日本語](README.ja.md) · [한국어](README.ko.md)

**[在浏览器里直接用](https://justchat.party)** · **[下载 Windows 版](https://justchat.party/download/)**

不用注册，也不用安装：打开邀请链接，点“加入”，就进入对话了。

</div>

![四个说不同语言的人在通话](docs/images/call.zh.webp)

JustChat 是一款语音和文字聊天软件，有 Windows 版和网页版，有好友、群组、房间和私信。识别、翻译和配音都在参与者自己的电脑上进行，不需要注册账号。Windows 版不依赖我们的任何服务器；网页版 [justchat.party](https://justchat.party) 从那里加载页面，并借它帮助建立连接。

## 怎么做到的

每个人说自己的语言。装了 JustChat 的电脑负责听、翻译，并用说话人自己的声音把译文说给其他人，大约在对方说完后半秒。这台电脑可以是你自己的，也可以是同一个通话里朋友的：用浏览器或手机的人会借用在场电脑的算力，界面上会显示是谁的电脑在翻译。暂时没有能翻译的电脑时，照样可以说话和打字。

## 功能

- **语言**：中文、英语、日语、韩语、德语、法语、西班牙语、意大利语、葡萄牙语、俄语、印尼语、泰语、越南语、荷兰语、土耳其语、印地语、马来语；实验性：阿拉伯语、波兰语、瑞典语、粤语
- **字幕**：附带原文，可以更正，可以重听刚才的话
- **名字和梗**：能认出昵称，每个群组可以记下常聊的内容和用语
- **频道**：群组里可以建文字频道，和随时可以进出的语音频道
- **共享画面**：共享窗口或屏幕，可以带声音，多人可同时共享；共享的声音、原声和译音分别调音量
- **个人资料**：头像、简介；群聊会补齐离线时错过的消息；支持勿扰
- **在另一台设备上登录**：一个 30 分钟内有效的链接，把账号、好友和群组带到网页版、电脑版或另一台电脑
- **换电脑**：账号、好友和聊天记录也可以保存在一张加密的身份卡图片里，不经过网络在新电脑上恢复
- **互相帮忙**：你的电脑跟不上时，由通话中的其他电脑代为翻译
- **消息会等人**：对方不在线时发的私信，等对方上线后送达（最多 21 天），加密存放，服务器读不到
- **多台设备**：同一身份可以同时在电脑和手机上用，通话会转到你加入的那台
- **网页版推送**：页面关闭时也会通知新消息和来电，在你的设备上解密
- **恢复码**：身份卡泄露时换成新身份，好友自动跟过来
- **频道邀请链接**：新朋友打开链接点一下就进了语音频道；名字和设备的语言已经替他填好，随时可以改
- **网页版**：朋友不想安装时，可以用电脑、手机或平板的浏览器加入，由通话里的电脑翻译。地址是 [justchat.party](https://justchat.party)，也可以自己部署，见 [WEB.md](docs/WEB.md)

![主页](docs/images/home.zh.webp)

## 安装

1. 从 [justchat.party/download](https://justchat.party/download/) 下载 `JustChat-Setup-x.y.z.exe` 并运行。安装包没有代码签名，Windows 提示时选择“更多信息 › 仍要运行”。
2. 填写昵称，选择想听的语言，按提示下载模型。
3. 把好友代码发给朋友，或创建房间并发送邀请链接。

模型下载期间也能加入通话，只要通话中有人已经装好。

| | 完整安装 | 仅字幕 |
|---|---|---|
| 显卡 | 8 GB 显存（4–6 GB 会使用较小的识别模型） | 不需要 |
| 或处理器 | 性能较强的 6 核以上 | 4 核 |
| 内存 | 12 GB | 8 GB |
| 下载 | 4.3 GB | 3.0 GB |

需要 64 位 Windows 10 或 11。**用印尼语、泰语、越南语、荷兰语、土耳其语、印地语、马来语、阿拉伯语、波兰语、瑞典语或粤语收听**需要额外的 3 GB 语音包和 8 GB 显存的显卡，没有时显示字幕。其他人不需要安装它。

升级：直接运行新安装包，或使用“设置 › 关于与更新”。好友、聊天记录、声音和模型都会保留。

## 使用前了解

- 翻译会出错，尤其是网络用语、反话，以及恰好是日常词语的名字。界面始终显示原文。
- 短句说完约 0.3 秒后听到译音，旁边运行占用显卡的程序时约 0.5 秒（中位数，同一台 RTX 5080 电脑，不含网络和音频设备的延迟）。说到一半停顿时会多等一会儿。
- 参与者之间直接连接，因此能看到彼此的 IP 地址。可以配置 TURN 中继来避免。
- 跨网络通话的测试还不多，欢迎[反馈](https://github.com/Hankawa/JustTalk/issues)。

## 隐私

录音、聊天记录和密钥保存在自己的电脑上。通话对象会收到你的语音、字幕和个人资料；经你允许，还会收到声音特征（1024 个数字，不含录音）。公共 Nostr 中继只传递加密消息，用来让好友找到彼此。使用 justchat.party 的程序会向它发送使用情况的计数（通话多长、几个人、哪些语言、哪里出了问题），不发送名字、说的话或和谁通话；在设置里关闭“使用公共服务器”后就什么都不发送。详见[架构与安全](docs/zh/ARCHITECTURE.md)。

请只使用已获得本人同意的声音。

## 开发

需要 Windows 和 [Node.js](https://nodejs.org) 24 以上。

```powershell
npm install
node node_modules/electron/install.js
npm run native
npm start
```

另见[参与开发](CONTRIBUTING.md)、[架构](docs/zh/ARCHITECTURE.md)、[自建服务器](docs/SELF-HOSTING.md)、[当前状态与已知问题](docs/STATUS.md)和[研究记录](docs/research)。

## 开放范围

JustChat 想让语言不通的人也能自然地交流。我们很乐意看到别人在它的基础上继续做，做得比我们更好。

- **程序、网页版、协议和服务器**以 Apache License 2.0 开源：你可以查看自己的声音是怎么处理的，自己编译，自己架服务器，做自己的版本。
- **关于 JustChat 实际表现的研究**在 [docs/research](docs/research)。其他研究，例如我们训练的模型和译文的评价方法，逐项决定是否、何时、以什么形式公开（代码、论文、报告或模型文件），每次注明条件。
- **你的对话不会被公开。** 允许为反馈保留通话，或允许用于研究和训练，都不包括公开。
- **“JustChat”这个名字**不在许可范围内，见 [TRADEMARKS](TRADEMARKS.md)（英文）。引用方式：[CITATION.cff](CITATION.cff)。

## 许可

JustChat 自身代码采用 [Apache License 2.0](LICENSE) 许可，版权所有 © 2026 Hankawa（[NOTICE](NOTICE)）。组件与模型见 [THIRD-PARTY-NOTICES](THIRD-PARTY-NOTICES.md)。

## 支持

JustChat 免费并且开源。如果它帮你和朋友聊上了天，欢迎支持后续开发：

[![Support JustChat on Ko-fi](https://ko-fi.com/img/githubbutton_sm.svg)](https://ko-fi.com/hankawa)

## Star History

[![Star History Chart](https://api.star-history.com/svg?repos=Hankawa/JustTalk&type=Date)](https://www.star-history.com/#Hankawa/JustTalk&Date)
