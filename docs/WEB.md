# 网页版：部署与运维

面向维护者。设计与取舍见[架构](zh/ARCHITECTURE.md)，实验数据见 [research/9-web.md](research/9-web.md)，服务商资料见 [research/8-providers.md](research/8-providers.md)。

Windows 桌面版从 0.6.32 起可把字幕放在其他窗口上方。网页端保留通话内字幕，浏览器页面无法直接创建同等的跨应用鼠标穿透窗口或注册系统级快捷键。

## 组成

| | |
|---|---|
| `src/web` | 浏览器端：代替 Electron 的桥、代替模型的引擎、云端连接 |
| `server` | 服务端：发网页、转发加密信令、发放 TURN 凭证、可选的付费翻译网关 |
| `dist-web`、`dist-server` | 构建结果。服务端是一个文件，只需要 Node 22.13 以上 |

服务端不保存用户、好友、消息或语音。信令是端到端加密的，邀请链接里 `#` 之后的内容不会发到服务器。

## 部署

```powershell
node scripts/deploy.mjs <ssh 主机>
```

构建、上传、切换、检查；新版本没有响应时自动退回上一版。所有内容都在该用户的 `~/justtalk-web` 中，以用户级 systemd 服务运行，不需要 root，也不改动其他站点。

| 参数 | 作用 |
|---|---|
| `--tunnel` | 另外开启一个临时公网 HTTPS 地址（Cloudflare 临时隧道），打印地址 |
| `--status` | 版本、内存、连接数、最近日志 |
| `--rollback` | 退回上一版，保留最近 5 版 |

服务限制：内存 512 MB、CPU 两核、崩溃后 2 秒重启、开机自启。只监听 `127.0.0.1:8787`。

日志在服务器上查看，只含事件，不含内容、昵称、密钥或网络地址：

```powershell
ssh <ssh 主机> journalctl --user -u justtalk-web -n 100
```

更新后，已打开的网页会继续工作，通话不受影响；页面会提示刷新。

**临时地址的限制**：隧道重启后地址会变，之前发出的链接失效；Cloudflare 不保证可用性。只适合试用。

## 正式域名：justchat.party

网页、信令中继和 TURN 凭证都在 miniPC（Ubuntu 22.04，局域网 192.168.3.100）上，和同一台机器上的其他网站共用 nginx 的 80/443 端口。Windows 工作站不是长期在线的服务器：它的显卡只在主人开着电脑版、愿意帮忙时才参与翻译。

代码里有一个固定地址：`WEB_HOME = 'https://justchat.party/'`（`src/net/crypto.ts`）。邀请链接、电脑版领取 TURN 凭证、默认的第一个信令中继都用它。换域名时改这一处，并在 `src/net/signal.ts` 的 `DEFAULT_RELAYS` 和 `src/renderer/index.html` 的 CSP 里同步。

### 前提（需要域名所有者确认）

| 项 | 现状（2026-12-17 实测） | 要做的 |
|---|---|---|
| A 记录 | 118.237.120.185，与 miniPC 出口一致 | 无 |
| AAAA 记录 | 指向一个不属于 miniPC 的 IPv6 地址 | 删除；或者先给 miniPC 开 IPv6、在路由器放行 80/443，再改成 miniPC 的地址 |
| Cloudflare 代理 | 仅 DNS（灰色云） | 保持。代理模式在中国大陆常常更慢，WebSocket 也会受限制 |
| 80/443 转发 | 已转发到 miniPC（其他网站在用） | 无 |

### 第一次安装（需要 root，由服务器主人执行）

```powershell
node scripts/deploy.mjs ld
```

```powershell
ssh -t ld sudo bash ~/justtalk-web/root-setup.sh justchat.party
```

`root-setup.sh` 只新增一个 nginx 站点（`/etc/nginx/sites-available/justchat`），先用 `nginx -t` 检查，失败就撤回，不碰其他站点；用 certbot 的 webroot 方式申请证书（不停 nginx），续期后自动重载。证书申请时 certbot 会询问邮箱和条款，需要本人回答。

装好以后：

1. 在 `~/justtalk-web/env` 中设置 `IP_HEADER=x-real-ip`，然后 `systemctl --user restart justtalk-web`。
2. 确认 https://justchat.party 能打开后，停用临时隧道：`systemctl --user disable --now justtalk-tunnel`。

### 运行

- 服务：用户级 systemd `justtalk-web`，开机自启（Linger），崩溃 2 秒后重启，内存 512 MB、两核 CPU 上限，只监听 127.0.0.1:8787。
- 证书：certbot 自带的定时任务续期，`--deploy-hook` 重载 nginx。
- 日志：nginx 不记访问日志；服务日志只有事件，没有内容、昵称、地址。`node scripts/deploy.mjs ld --status` 查看版本、内存、连接数。
- 限制：请求体 64 KB，信令中继按连接和按事件限速（`relay/server.mjs`）。
- 更新：`node scripts/deploy.mjs ld`，不需要 root；失败自动退回上一版。
- 使用统计（`/admin`）：分为一览、增长与留存、社区、通话、体验、翻译在哪里算、每日数据，每块都写明覆盖范围。身份是“一个人的密钥，不分设备”，不是人数；“参与”指发出过东西或和人通过话（只听也算）。同一场通话的各份报告合并成一场。受测试驱动的程序（`--e2e`、`navigator.webdriver`）和本机或局域网地址上的页面不计入。2026-12-19 09:50 UTC 以前的数据含测试。见 [研究 31](research/31-usage-counts.md)。

浏览器的数据跟随域名。从临时地址换到 justchat.party 时，已在临时地址上使用的人需要用身份卡把身份带过来。

品牌名出现在 `src/renderer/locales`、`src/web/index.html`、`scripts/build-web.mjs` 和 `resources/logo.svg`。

## 电脑版的下载和更新

https://justchat.party/download/ 是下载页，也是已安装程序（0.4.0 起）的更新源（`electron-builder.yml` 的 `publish`）。文件在 miniPC 的 `~/justtalk-web/download`，由服务端直接从磁盘发送（`server/downloads.ts`），支持断点续传，不占内存。

```powershell
npm run dist
```

```powershell
node scripts/deploy.mjs ld --installer
```

上传后先核对校验值，再最后放上 `latest.yml`，所以已安装的程序不会看到传了一半的文件。保留最新两个版本的安装包和三个版本的 blockmap（更新时只下载变化的部分）。**这一步就是发布**：所有已安装的程序都会收到提示。

## 离线消息、推送和备份（0.4.1）

**信箱**：对方不在线时，私信和回执在 justchat.party 的中继里等对方（`relay/mailbox.mjs`，`~/justtalk-web/data/mailbox.db`）。每封信外面用一次性密钥签名，中继只看得到收件人，看不到发件人和内容；21 天后删除，每人最多 500 封，每个连接每小时最多 300 封。只有我们自己的中继保存信件，公共中继不会收到。

**推送**：网页版在设置里打开“网页关闭时也通知”后，浏览器向自己的推送服务（Google、Mozilla、Microsoft、Apple）登记，服务器记下地址（`data/push.db`，每个身份最多 5 个浏览器）。私信或来电的信件存进信箱时，服务器把这封仍然加密的信转给推送服务，由浏览器的 service worker 在本机解开，显示是谁、说了什么。服务器的推送密钥在 `data/vapid.json`，换掉它所有浏览器都要重新登记。

已知限制：
- 中国大陆的 Chrome 走 Google 的推送服务，通常连不上，收不到推送。Edge（Microsoft）在 2026-12-17 实测可用；大陆的 Edge 和 Firefox 没有测过。
- iPhone 和 iPad 只有先“添加到主屏幕”、再从主屏幕打开的网页才能收到推送（Apple 的规定）。
- 电脑版不需要推送：它在后台运行时自己就能收到。

**保管账号（0.6.24）**：本人打开“保管我的账号”后，浏览器把不含聊天记录的身份卡用随机密钥加密，分片上传到 `data/keep/<随机编号>`（`server/keep.ts`）。服务器只有密文、大小和时间，没有公钥、邮箱或地址，日志里只有事件种类；只有写入令牌的持有者能替换或删除，关掉时立即删除；400 天没写入自动删除；每份最多 2 MB，合计超过 `KEEP_GB`（默认 4）时拒绝新的，不删别人的。`KEEP=off` 关闭。`/admin` 显示份数，每天的 `keep.made`、`keep.write`、`keep.read`、`keep.gone` 计数（测试不计）。每天的备份用硬链接复制 `data/keep`。

**备份**：用户级定时任务 `justtalk-backup.timer` 每天 4:20 把 `data/` 里的数据库（`VACUUM INTO`，写入中也完整）、推送密钥和 `env` 复制到 `~/justtalk-web/backups/<时间>/`，保留 30 份。`env` 里设置 `BACKUP_COPY=<目录>` 后，再复制一份到另一块硬盘。那块盘是 NTFS，任何本机用户都能读，所以 `env` 和推送密钥不放在那里。

```powershell
ssh ld systemctl --user start justtalk-backup.service
```

恢复：停止服务，把某一份备份里的 `*.db` 复制回 `data/`，再启动。离开这栋房子的异地备份目前没有（需要你选一个地方，例如云盘）。

## 等人上线的文件和应用内反馈（0.6.1）

**文件暂存（drop）**：文件通常在两台设备之间直传（`src/net/files.ts`）。发送时收件人都不在线、两边连不上、或者是反馈附带的诊断包时，发送方先用随机密钥（AES-256-GCM）加密，再上传到服务器（`server/drop.ts`，`~/justtalk-web/data/drop/`）。密钥只在端到端加密的消息里，服务器只知道大小和时间，不知道文件名、发件人、收件人和内容。每个文件最多 100 MB（0.6.3 起；反馈的诊断包按 95 MB 分成几份），保存 14 天，全部合计超过 5 GB（`DROP_GB`）时先删最旧的；每个地址每天最多建 40 个、1 GB。nginx 只接受 64 KB 以内的请求体（`client_max_body_size 64k`），所以上传按 56 KB 一片发送，不需要改 nginx。`DROP=off` 关闭。电脑版关闭“公共服务器”时不使用它。

**反馈**：设置 › 关于里的“发送反馈”。消息作为私信发给开发者，并自动加为好友，之后在私信里继续交流；开发者不在线时信在信箱里等。开发者的公钥写在服务器的 `env` 里：

```
FEEDBACK_PK=<64 位十六进制公钥>
```

反馈窗口有一个输入框和一个默认勾选的“附带诊断资料”：勾选时，点“发送”就把自动保留的诊断资料（日志、识别和翻译记录、允许保留的人的通话声音）一起打包发出，按钮上方写明有哪几类、涉及哪几次通话、发给谁；取消勾选只发文字。和别人通话结束后，页面上方出现一条“这次通话体验如何？”（不太好 / 还行 / 很好，可以跳过，3 分钟后自己消失，不挡退出），选了以后可以“告诉 Hankawa”，只附这次通话的资料。评价只作为当天的匿名计数发到 `/api/rate`，管理后台 `/admin` 的“How calls were”里看比例和最近 7 天的变化；跳过不发送任何东西。

`config.json` 把它交给网页版和电脑版；客户端只接受与 `src/renderer/research.ts` 里那个哈希一致的公钥，所以被改动的服务器也不能把反馈转给别人。没有设置时，反馈窗口说明现在无法发送。

## 无法直连的网络：TURN 中继

两边都在对称 NAT 后面，或者 UDP 被封时，需要中继。网络研究和证据见 [research/13-network.md](research/13-network.md)。

```powershell
ssh -t ld sudo bash ~/justtalk-web/turn-setup.sh justchat.party
```

它安装 Ubuntu 自带的 coturn，生成共享密钥，复用网站的证书（续期后自动复制），并把 `TURN_URLS`、`TURN_SECRET` 写进 `~/justtalk-web/env`。之后要在路由器上把这些端口转发到 192.168.3.100：

| 协议 | 端口 |
|---|---|
| UDP、TCP | 3478 |
| TCP | 5349 |
| UDP | 49160–49260 |

然后 `systemctl --user restart justtalk-web`。网页和电脑版都会自动领取 6 小时有效的临时凭证（`/api/ice`）。

中继不转发到私有地址，每个会话最多 1 MB/s，总量 50 Mbit/s。语音经过中继时仍然加密，每人每个方向约 50 kbit/s；共享画面约 4 Mbit/s。

## 社区云（0.5.0 起）

JustChat 自己的引擎（同一份 `src/engine`）跑在 Modal 租用的显卡上，部署见 [cloud/README.md](../cloud/README.md)。网关把它当作一家服务商（`server/cloud/own.ts`）。实测和费用见 [research/25](research/25-community-cloud.md)。

- **社区额度**：每月可花的钱 = Modal 每月送的额度（`CLOUD_POOL_FREE_USD`）+ 运营者在 `/admin` 追加的部分（例如来自 Ko-fi 的捐赠）。网关每 5 分钟读一次 Modal 的账单（`server/cloud/pool.ts`，需要 `JT_MODAL_CLI`），按账单和自己的合计中较高者计算。剩下的钱平摊到本月剩下的天数里，某天用得少，后面可用的就多；每人每天的上限不变。用完即停，本机和通话成员之间的算力照常。
- **开放范围**：`CLOUD_POOL_OPEN=1` 或 `/admin` 上的按钮对所有人开放，不需要邀请码；关闭时只有持邀请码的人能用。
- **硬性上限在 Modal**：工作区花费上限设为 $0，超出免费额度时 Modal 自己停止。
- **网页**：没有电脑能翻译时才用（和以前一样）。**电脑版**：设置 → 翻译引擎，本机引擎在上；下面的“改用社区云”由本人打开，打开后本机模型暂停，不会自动切换。
- **捐赠者徽章**（`server/supporters.ts`，`KOFI_VERIFICATION_TOKEN`）：Ko-fi Webhook 地址为 `https://justchat.party/api/kofi`。只表示感谢，不改变任何额度或优先级。

## 付费翻译服务（第三方服务商）

**默认关闭。没有密钥时，网页上不会出现任何相关内容。**

### 开启

1. 在服务商处开通，并**在服务商后台设置消费上限**。
2. 在服务器的 `~/justtalk-web/env` 中填写密钥，格式见 [server/example.env](../server/example.env)。这个文件只有该用户可读，不进入仓库。
3. 设置 `ADMIN_TOKEN`（至少 20 个字符），重启服务。
4. 打开 `/admin`，生成邀请码发给朋友。

### 钱怎么控制

每次调用之前都要先通过检查，正在进行的调用按最高可能费用预留。

| 层级 | 默认 | 用尽后 |
|---|---|---|
| 邀请码 | 生成时设定 | 只影响这个人 |
| 每人每天 | 0.2 美元 | 第二天恢复 |
| 所有人每天 | 1 美元 | 第二天恢复 |
| 所有人每月 | 10 美元 | 下月恢复 |
| 总开关 | 开 | `/admin` 中立即关闭 |

另外：

- 没有邀请码的人不会触发任何调用。
- 一句话最长 60 秒，每人每分钟最多 240 个请求，同时最多 4 个配音。
- 浏览器只能提交原文和目标语言，提示词由服务端生成，不能当作通用模型使用。
- 服务商连续失败 3 次后暂停 30 秒。
- 静音不发送；同一句话多人听时只付一次；有电脑能翻译时自动停用。

费用按 `server/cloud/prices.ts` 中的公开价目计算。**接入后应先用小额度运行几天，与真实账单核对，再放宽上限。**

### 保存了什么

`~/justtalk-web/data/purse.db`：公钥、邀请码、每天的费用合计、声音档案的编号。没有文字、语音和网络地址。备份这个文件即可保留额度。

云端声音档案保存在服务商处，用户可随时删除，60 天未使用自动删除。

### 换服务商

识别、翻译、配音是三个独立的接口（`server/cloud/types.ts`）。新增一家：实现接口，在 `prices.ts` 中写明价格，在 `setup.ts` 中接入，并在 `test/mock/vendors.ts` 中按其文档写一个严格的替身。没有价格的模型不会启动。

## 与电脑版的差别

两者是同一个产品，功能同步更新（规则见 [AGENTS.md](../AGENTS.md)）。只有设备做不到的地方不同：

| | 电脑浏览器 | 手机和平板 | 原因 |
|---|---|---|---|
| 本机翻译 | ✗ | ✗ | 没有模型，由通话中的电脑、好友的电脑或云端代劳 |
| 观看共享画面 | ✓ | ✓，不能用独立窗口 | 手机没有多窗口 |
| 共享自己的画面 | ✓ | ✗ | 手机浏览器不提供这个功能 |
| 共享时带声音 | 由浏览器决定：标签页可以，整个屏幕在 Windows 上可以，单个窗口通常不行 | ✗ | 只有电脑版能单独取某个程序的声音 |
| 按键说话（全局快捷键）、托盘、开机启动 | ✗ | ✗ | 浏览器不提供 |
| 在群组和频道里发图片 | ✓（Safari 发出的是原图文件，0.6.6 以前不能发） | 同左 | Safari 不能把图片转成 WebP（[研究 17](research/17-shared-real.md)） |
| 在另一台设备上登录（0.4.11） | ✓，Windows 上多一个“在电脑版打开” | ✓，只能复制链接 | 只有 Windows 电脑版会注册 `justchat://` 链接；手机上没有电脑版可开 |
| 通用声音（0.4.12） | ✓，可以选和试听；网页端没有自己的声音档案，别人听到的就是它（自动时接近本人的音高） | 同左 | 浏览器不能录制声音档案 |
| 为什么由别人的电脑翻译 | 不显示原因 | 同左 | 浏览器本来就由别人翻译 |
| 日志（0.6.1） | 写在浏览器存储里，保留最新的 512 KB，只用于反馈；看不到文件夹 | 同左 | 网页不能写文件夹；电脑版写在 `logs/` |
| 发送文件（0.6.1） | ✓，最大 100 MB；本浏览器最多保存 600 MB 的文件（电脑版 3 GB），超过时先删最旧的，需要时再向对方要 | 同左 | 浏览器存储有限，手机更少 |
| 自动保留的诊断信息（0.6.1，整段通话 0.6.2，研究录音的全部事件 0.6.3） | ✓：通话事件 7 天、允许保留的人的声音 3 天，最多 100 MB（电脑版 1 GB）。网页版没有模型，自己不识别、不合成，这两类事件在替它工作的电脑上 | 同左 | 同上；清除网站数据会一起删除 |
| 通话文字记录 | ✓，存在这个浏览器里 | 同左 | 清除网站数据会删掉；桌面版存在 `records/` 文件夹（[研究 18](research/18-steady-calls.md)） |
| 研究录音（只对一个身份开放） | 没有，只能看到别人在录并选择不录自己；没有选的话，会把自己收到的翻译和到达时间发给录的人（0.4.10） | 同左 | 浏览器存不下长时间的多轨声音，也不能写进文件夹 |
| “翻译时机”（快一些 / 自动 / 等说完整） | 没有这个设置 | 同左 | 网页版的语音由别人的电脑识别，按那台电脑的设置 |
| 屏幕共享的连接记录 | 0.6.1 起写在浏览器存储的日志里，只随反馈发出 | 同左 | 桌面版写在 `logs/call.log` |
| 第二语音模型的语言（印尼、泰、越语，0.6.0 起还有荷兰、土耳其、印地、马来、阿拉伯、波兰、瑞典语和粤语）的译音 | 用社区云时只有字幕，除非通话里有能配音的电脑；付费服务商按它们支持的语言 | 同左 | 社区云上我们自己的引擎只有第一语音模型，第二语音模型（VoxCPM2，audio.cpp）还没有 Linux 版。网页版在 `says` 里不声称会说这些语言，通话里能说的电脑就会接过去 |
| 语音留言的文字（0.6.5） | 浏览器录的语音留言不带文字（没有识别模型）；收到它的电脑版能识别时，自己写出文字并翻译 | 同左 | 网页版没有识别模型；电脑版录的语音留言由它自己识别，文字随消息一起发出 |
| 表情包在自己的几台设备之间同步（0.6.5） | ✓：列表随信箱发给自己，图片密封后在 justchat.party 暂存 14 天 | 同左 | 自己的两台设备之间不能直连取文件 |
| 保管账号（0.6.24） | 可选，本人打开后才上传：加密的身份卡副本放在 justchat.party（`data/keep`），用通行密钥或发到自己邮箱的链接取回。通行密钥只在浏览器报告支持 PRF、且页面是 https 或 localhost 时出现 | 同左 | 电脑版的数据在自己的硬盘上，不会被浏览器清掉；它的窗口是 file:// 页面，WebAuthn 会拒绝（2026-12-20 实测 Electron 45：`getClientCapabilities` 说支持 PRF，调用时 SecurityError）。电脑版可以先在浏览器里取回，再用“在电脑版打开” |
| 换到电脑版（0.6.6） | 在 Windows 电脑的浏览器里：主页和通话一分钟后出现“下载 Windows 版”。下载的安装包名字里带一次性代码，装好的电脑版第一次打开时在“下载”文件夹里找到它，确认后接着用同一个身份和同一通话；找不到时点“在电脑版打开” | 不显示 | 只有 Windows 有电脑版；代码 3 小时内有效，只看文件名 |
| 解读图片和梗图（0.6.7） | 同电脑版。缓存的解读语言不同时，由替自己翻译的电脑或云端翻成自己的语言；没人能翻译时显示原来的语言 | 同左 | 网页版没有本机翻译 |
| “我说话的地区”用于翻译 | 由替自己翻译的好友电脑使用；云端翻译时不使用 | 同左 | 本人自述的信息不发给付费服务（[研究 15](research/15-real-talk.md)） |
| 看自己的话被翻译成什么（0.6.28） | ✓，显示别人的电脑或帮忙翻译的电脑送回来的译文；没人送回某种语言时（对方是旧版本）不显示，不在本机补翻 | 同左 | 网页版没有翻译模型；电脑版会在 6 秒后自己补翻一次 |

版本：网页总是最新的。需要电脑版配合的改动，先发布电脑版，再更新网页。顺序和支持范围见 [PROTOCOL.md](PROTOCOL.md)。

## 测试

```powershell
node scripts/verify.mjs                                # 全部组合，发布前必须通过
node test/e2e/web.mjs "--exe=<JustChat.exe>"          # 单独一项
```

| 测试 | 内容 |
|---|---|
| `web.mjs` | 网页与桌面端：好友、消息、三人三语通话、群组。`--url=` 测试线上地址，`--engine=firefox` |
| `lend.mjs` | 借用不在通话中的好友电脑、字幕、学习声音、代译消息 |
| `move.mjs` | 身份在桌面端与网页端之间双向迁移、多标签页、清除数据 |
| `channels.mjs` | 频道、权限、移出成员、常驻语音；`--old=` 加入旧版电脑程序 |
| `screen.mjs` | 网页与电脑版互相共享画面和声音：画面延迟、音画同步、有没有漏进通话声 |
| `screenfirst.mjs` | 从点“共享”“观看”到看到画面，各阶段的时间 |
| `pictures.mjs` | 电脑版和网页版在语音频道里互发图片 |
| `oldlink.mjs` | 网页版用群组的旧链接进了默认语音频道：通话里提示加入群组，加入后能互发图片；群组页面现在复制的是进群组的链接 |
| `handoff.mjs` | 一键在另一台设备上登录：电脑版生成链接，新的网页版打开、确认后是同一个账号和群组；网页版生成链接，新的电脑版用 `justchat://` 打开，同样确认后登录 |
| `screenagain.mjs` | 第一次连接失败后自动重连；停止观看、停止共享、换窗口后再看 |
| `research.mjs` | 研究录音：提示、不录某人的声音、各轨文件和事件 |
| `records.mjs` | 电脑版和网页版各自保留通话记录、提示对方、退出和重启后查看、删除 |
| `huh.mjs` | 网页端连续点“没听懂”、修改自己的话以后，双方照常识别和翻译 |
| `feedback.mjs` | 开发者不在线时从网页版和电脑版发送反馈（信箱、暂存的诊断包、直传的诊断包），他上线后收到、成为好友、继续私信；电脑版和网页版之间在私信和群组里互传文件（3 MB 自动、20 MB 打开时）；通话中告知对方并可拒绝记录；通话后的评价、只附这次通话的反馈、后台计数 |
| `oldfiles.mjs` | 带文件的消息遇到旧版电脑程序：私信里显示文件名，群消息里略过，不影响其他消息，发送方被告知 |
| `cloud.mjs` | 付费路径、费用、断供、额度用尽、重启（用模拟服务商） |
| `weblatency.mjs` | 延迟 |
| `webgallery.mjs` | 手机、平板、桌面的界面截图与越界检查 |
| `test/unit/cloud.test.ts` | 权限、额度、协议、管理页 |

## 已知限制

- 手机锁屏或切到其他应用后，系统可能中断通话。通话时会保持屏幕常亮。
- iPhone 需要 iOS 26 或更新版本才能听到译音，更早的版本只有字幕。未在真机上验证。
- Safari 不能上传头像（无法生成所需的图片格式）。
- 网页收到消息时必须打开着；没有推送通知。
- 浏览器数据没有加密保存，能使用这台设备的人可以读取。
- 浏览器可能清掉身份（Safari 七天没打开、磁盘紧张、清除网站数据）。设置完成后 Chrome、Edge、Safari 静默请求持久存储（`navigator.storage.persist()`）；Firefox 会弹窗询问，所以只在保存身份卡时请求（研究 35）。
- 信任部署者：网页代码每次由服务器提供，服务器被攻破时可以替换代码。桌面端没有这个风险。

### 0.6.35

Sharing a pair of earbuds requires the desktop recognition, translation and voice models. The browser does not offer this local session or substitute cloud processing. In online calls a browser with cloud permission checks for a computer that can translate each direction, including to captions alone. Automatic message translation tries an eligible computer that already has the message before resorting to cloud translation after five seconds without a reply.
