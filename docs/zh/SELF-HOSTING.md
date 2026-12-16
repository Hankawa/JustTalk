# 自建服务器（可选）

[English](../SELF-HOSTING.md)

JustTalk 不需要服务器就能用。下面两种情况才值得自建：公共中继在你们的网络里不稳定，或者双方网络都不允许直连。

## 联络服务器

只负责帮双方找到彼此，转发加密后的小消息，不存储、不经手语音。最低配的云主机即可。

```bash
cd relay
docker build -t justtalk-relay .
docker run -d --restart unless-stopped -p 127.0.0.1:7447:7447 justtalk-relay
```

没有 Docker 时：

```bash
cd relay
npm install
PORT=7447 node server.mjs
```

对外必须用 `wss://`。用 Caddy 反向代理会自动申请证书：

```
talk.example.com {
    reverse_proxy 127.0.0.1:7447
}
```

然后每个人在“设置 › 网络 › 自己的服务器”填入 `wss://talk.example.com`。
双方至少要有一个共同的服务器；可以和公共服务器同时使用。

访问 `https://talk.example.com` 会返回在线数和转发计数，可用于检查是否正常。

## 语音中继（TURN）

只有双方都处于严格 NAT 或防火墙后、界面显示“无法连接”时才需要。推荐 coturn：

```
# /etc/turnserver.conf
listening-port=3478
fingerprint
lt-cred-mech
user=justtalk:换成一个长密码
realm=talk.example.com
external-ip=你的公网IP
min-port=49160
max-port=49200
no-multicast-peers
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
```

防火墙放行 UDP/TCP 3478 和 UDP 49160–49200。在“设置 > 网络 > 语音中继”填写：

```
turn:talk.example.com:3478
```

流量估算：每条经中继的连接双向合计约 90 kbit/s，一小时约 40 MB，中继服务器进出各算一次。语音在中继上仍是加密的。
只要有一方配置了 TURN，这条连接就能建立。
