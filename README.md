# JustTalk

每个人说自己的语言，同时听到其他人用自己的语言、以他们本人的音色说话。
识别、翻译和配音都在参与者自己的电脑上完成，语音在参与者之间直接传输。

![四人房间](docs/room.png)

## 安装

运行 `release/JustTalk-Setup-0.2.0.exe`（137 MB）。安装包没有代码签名，Windows 提示时点“更多信息 > 仍要运行”。

第一次打开会依次引导你：起名字、选语言、检查麦克风、下载翻译能力（有独立显卡 4.3 GB，没有则 3.3 GB）、录 12 秒声音。
之后把你的好友码发给朋友，或开一个房间发邀请链接。

**从 0.1.0 升级**：直接运行新安装包，好友、群组和声音都会保留。首页底部会提示下载一次新的识别模型（1.6 GB），旧模型自动清理。
请让朋友也升级：一个人说的话由他自己的电脑识别，他不升级，你听到的仍是旧版的识别质量。

| | 完整语音 | 仅字幕 |
|---|---|---|
| 显卡 | 显存 8 GB 以上的独立显卡；4–6 GB 自动改用小模型 | 不需要 |
| 或处理器 | 性能较强的 6 核以上 | 4 核以上 |
| 内存 | 12 GB | 8 GB |

达不到要求也能加入：房间里只要有一台电脑够强，就会自动替你翻译。

## 让它更懂你们

- **昵称自动生效**。房间、群组和好友的名字会用来辅助识别和翻译，不需要填写。别人还会怎么叫你，可以写在“设置 > 我”。
- **背景**。在群组页、私聊或通话右上角的便签图标里，用平常的话写几句你们是谁、常聊什么；容易听错的词可以单独加，等号后面写别的叫法或意思。群组的背景全员共用，好友的默认只存在你的电脑上。
- **听错了怎么办**。软件没把握时会标出来；鼠标移到自己的话上点“更正”，所有人的字幕和译音都会跟着改，还可以让它记住那个词。听不懂别人的话，点“没听明白”，对方会看到。
- **听得懂一点外语**。点对方头像，可以改成听原声、只看字幕。

## 一个人先体验

需要 [Node.js](https://nodejs.org) 24 以上。先打开 JustTalk，开一个房间，点“复制邀请链接”，然后运行：

```powershell
npm install
node node_modules/electron/install.js
npm run build
npm run demo -- "粘贴邀请链接"
```

说日语、韩语和英语的三位模拟朋友会进入房间聊天，还会互相叫名字，由你的电脑实时识别、翻译和配音。
他们的台词和声音是预先合成的，不对应任何真人；真人说话比这更含糊，实际效果以和朋友通话为准。

想比较不同音色方案，用浏览器打开 `demo/samples/index.html`。

## 开发

```powershell
npm install
node node_modules/electron/install.js   # npm 默认拦截安装脚本时需要
npm run native                          # 下载固定版本的推理运行时并校验
npm start
```

| 命令 | 作用 |
|---|---|
| `npm test` | 单元测试 |
| `node test/e2e/social.mjs` | 好友、呼叫、代劳、TURN |
| `node test/e2e/run.mjs` | 四客户端、四语言 |
| `node test/e2e/lore.mjs` | 昵称、背景、更正、原声模式 |
| `node test/e2e/upgrade.mjs` | 从 0.1.0 升级 |
| `npm run dist` | 生成安装包 |
| `npm run relay` | 启动自建联络服务器 |

端到端测试需要模型和评测语音，路径见 `test/engine/harness.ts`。
重新编译语音合成服务：`node scripts/fetch-native.mjs --build-tts`，需要 Visual Studio 的 C++ 工具。

## 文档

- [完成情况与已知问题](docs/STATUS.md)
- [性能与验收报告](docs/PERFORMANCE.md)
- [第二轮实验：真实口语、昵称与背景](docs/EXPERIMENTS-2.md)
- [第一轮实验：模型选型](docs/EXPERIMENTS.md)
- [架构、隐私与安全](docs/ARCHITECTURE.md)
- [自建服务器](docs/SELF-HOSTING.md)

代码采用 MIT 许可。第三方组件与模型见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
