# Self-hosting (optional)

[中文](zh/SELF-HOSTING.md)

JustChat works without any server of yours. Two reasons to run one: the public relays are unreliable where you are, or your networks don't allow direct connections.

## Contact server

Helps people find each other and forwards small encrypted messages. It stores nothing and never sees voice. The smallest cloud machine is enough.

```bash
cd relay
docker build -t justtalk-relay .
docker run -d --restart unless-stopped -p 127.0.0.1:7447:7447 justtalk-relay
```

Without Docker: `npm install`, then `PORT=7447 node server.mjs`.

It must be reachable over `wss://`. With Caddy:

```
talk.example.com {
    reverse_proxy 127.0.0.1:7447
}
```

Enter `wss://talk.example.com` in **Settings › Network › Your own servers**. Two people need at least one server in common.

## Voice relay (TURN)

Only needed when a call shows "Can't connect". coturn is a good choice:

```
listening-port=3478
fingerprint
lt-cred-mech
user=justtalk:choose-a-long-password
realm=talk.example.com
external-ip=YOUR.PUBLIC.IP
min-port=49160
max-port=49200
no-multicast-peers
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
```

Open UDP and TCP 3478 and UDP 49160–49200. Enter `turn:talk.example.com:3478`, the user name and the password in **Settings › Network**. Voice stays encrypted on its way through the relay.
