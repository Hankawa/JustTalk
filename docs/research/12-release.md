# 12 · 公开发布前的许可证审查

日期：2026-12-17，版本 0.4.0 开发中。仓库仍是私有的；是否公开、用什么许可证由所有者决定。

## 结论

| 问题 | 结果 |
|---|---|
| 发出去的程序里有没有 GPL 等传染性许可证的代码 | 没有。唯一有疑问的 sherpa-onnx-node 已经去掉（见下） |
| 模型能不能由好友互相转发 | 能。全部是 Apache-2.0，没有地区、人数或用途上的附加限制 |
| 许可证全文有没有随程序一起发出 | 有。安装包里的 `licenses/`，网页的 `/licenses.txt`，由 `scripts/licenses.mjs` 从本地文件生成 |
| 仓库里有没有密钥 | 见“密钥检查” |
| 本项目自己的许可证 | Apache-2.0，版权人 Hankawa（2026-12-17 所有者决定）。`LICENSE` 是 apache.org 的原文（SHA-256 cfc7749b…3d30），版权行在 `NOTICE`。选它而不是 MIT：明确的专利授权，并且明说不授予名称的使用权（第 6 条），与模型和 audio.cpp 一致 |

## sherpa-onnx：换成自己的语音检测

0.3.x 用 sherpa-onnx-node 运行 Silero VAD，只为判断“现在有没有人在说话”。它的 npm 包带有预编译的原生库，依赖链较长，逐个确认许可证的成本比替换还高。网页版本来就有一份 TypeScript 实现（`src/shared/vad.ts`，ONNX Runtime Web 之外不依赖别的），0.4.0 电脑版也改用它。

对比方法（`bench/vadswap.ts`）：同样的 8 段真实录音，逐窗口比较两者的判断。

| | sherpa-onnx | 自己的实现 |
|---|---|---|
| 窗口数（每个 32 ms） | 255,675（136 分钟） | 同 |
| 判断不同的窗口 | – | **0** |
| 检测到的开口次数 | 2,229 | 2,229 |
| 每个窗口耗时 | 0.120 ms | 0.436 ms |

自己的实现慢 3.6 倍，但一个窗口不到半毫秒，占 32 ms 的 1.4%，可以忽略。重跑对比需要临时装回：`npm i --no-save sherpa-onnx-node@2.0.4`。

## 模型

都在官方页面核对过（Hugging Face 模型卡和仓库元数据），不是只看第三方转载：

| 模型 | 许可证 | 备注 |
|---|---|---|
| Qwen3-ASR 1.7B、0.6B；mradermacher 的 GGUF | Apache-2.0 | 许可证写在元数据里，仓库没有 LICENSE 文件 |
| Hy-MT3 1.8B 及 GGUF | Apache-2.0 | 模型卡明确写着不附加其他限制 |
| Qwen3-TTS 12Hz 0.6B Base 及 tokenizer | Apache-2.0 | 同 Qwen3-ASR |
| VoxCPM2 | Apache-2.0 | 模型卡要求不得用于冒充、欺诈、虚假信息，并建议标注合成内容。我们只用本人同意的声音，与此一致 |
| audio-cpp 的 GGUF 仓库 | 标为 “other” | 仓库里混有不同许可证的模型；我们只用其中 Apache-2.0 的四个系列 |

## 程序组件

| 组件 | 许可证 | 版权行 |
|---|---|---|
| llama.cpp / ggml | MIT | The ggml authors |
| qwentts.cpp | MIT | The omnivoice.cpp authors |
| audio.cpp | Apache-2.0（全文随附） | 2026 ShugoAI LLC |
| silero-vad 模型 | MIT | 2020-present Silero Team |
| pypinyin 生成的拼音表 | MIT | 2016 mozillazg, 闲耘 |
| React、nostr-tools、@noble/*、electron-updater、Electron | MIT / Unlicense | 各自的 LICENSE |

完整列表见 `THIRD-PARTY-NOTICES.md`。

## 密钥检查

做法：在整个 git 历史上搜索常见密钥格式（`sk-`、`AKIA`、`-----BEGIN`、`api_key=` 等）和 `.env` 类文件名；服务器的 `~/justtalk-web/env` 不在仓库里。付费服务的密钥只存在于服务器的环境变量和用户自己的电脑上，测试用 `test/mock/vendors.ts` 的假服务。

2026-12-17 在全部分支和标签的历史上搜索：没有找到任何密钥格式，也没有 `.env`、证书或私钥文件。

历史里的录音只有 `demo/*.wav`（三位模拟好友）。它们由 `scripts/make-demo.ts` 完全合成，没有克隆任何真人的声音。`demo/samples/` 含 RAVDESS 片段（仅限非商业用途），一直在 `.gitignore` 里，没有进入历史。

公开前、合并其他分支后再查一次。

## 公开之前还要决定的

1. ~~本项目的许可证和版权人~~：Apache-2.0，Hankawa。
2. 何时公开仓库。安装包已经在 https://justchat.party/download/ 提供。
3. 发布页说明：模型从哪里下载、好友之间可以互传。
