#!/bin/bash
# A TURN relay for people whose networks cannot reach each other directly. Run it yourself, once, after root-setup.sh:
#   sudo bash ~/justtalk-web/turn-setup.sh justchat.party
# Then forward these ports on the router to 192.168.3.100:  UDP 3478, TCP 3478, TCP 5349, UDP 49160-49260
# and restart the service as the ordinary user:            systemctl --user restart justtalk-web
#
# What it does: installs coturn from Ubuntu, writes /etc/turnserver.conf, gives coturn a copy of the certificate (renewed with it), and puts the shared
# secret into ~/justtalk-web/env, from which the service hands out access that is valid for six hours. Nobody gets a permanent password.
# The relay never reaches into this network: private, local and loopback addresses are refused as peers.
set -euo pipefail
NAME="${1:-justchat.party}"
USER_HOME=$(getent passwd "${SUDO_USER:-ld}" | cut -d: -f6)
ENV="$USER_HOME/justtalk-web/env"
[ "$(id -u)" = 0 ] || { echo "please run with sudo"; exit 1; }
[ -e "/etc/letsencrypt/live/$NAME/fullchain.pem" ] || { echo "run root-setup.sh first, it fetches the certificate"; exit 1; }
LAN=$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++) if($i=="src") print $(i+1)}')
PUB=$(curl -fsS -4 --max-time 8 https://1.1.1.1/cdn-cgi/trace | sed -n 's/^ip=//p')
[ -n "$LAN" ] && [ -n "$PUB" ] || { echo "could not find the addresses"; exit 1; }

apt-get install -y coturn
SECRET=$(grep -s '^TURN_SECRET=' "$ENV" | cut -d= -f2- || true)
[ -n "$SECRET" ] || SECRET=$(head -c 32 /dev/urandom | base64 | tr -d '/+=' | head -c 40)

install -d -o turnserver -g turnserver -m 750 /etc/coturn/certs
cat >/etc/letsencrypt/renewal-hooks/deploy/coturn.sh <<EOF
#!/bin/sh
install -o turnserver -g turnserver -m 640 /etc/letsencrypt/live/$NAME/fullchain.pem /etc/letsencrypt/live/$NAME/privkey.pem /etc/coturn/certs/
systemctl restart coturn
EOF
chmod 755 /etc/letsencrypt/renewal-hooks/deploy/coturn.sh
install -o turnserver -g turnserver -m 640 "/etc/letsencrypt/live/$NAME/fullchain.pem" "/etc/letsencrypt/live/$NAME/privkey.pem" /etc/coturn/certs/

[ -e /etc/turnserver.conf ] && cp /etc/turnserver.conf /etc/turnserver.conf.before-justchat
cat >/etc/turnserver.conf <<EOF
# Written by turn-setup.sh for JustChat. Access: time-limited names signed with the shared secret (see server/main.ts, /api/ice).
listening-ip=$LAN
relay-ip=$LAN
external-ip=$PUB/$LAN
listening-port=3478
tls-listening-port=5349
min-port=49160
max-port=49260
realm=$NAME
server-name=$NAME
fingerprint
use-auth-secret
static-auth-secret=$SECRET
cert=/etc/coturn/certs/fullchain.pem
pkey=/etc/coturn/certs/privkey.pem
no-tlsv1
no-tlsv1_1
no-cli
no-multicast-peers
# never into this network or onto the machine itself
denied-peer-ip=0.0.0.0-0.255.255.255
denied-peer-ip=10.0.0.0-10.255.255.255
denied-peer-ip=100.64.0.0-100.127.255.255
denied-peer-ip=127.0.0.0-127.255.255.255
denied-peer-ip=169.254.0.0-169.254.255.255
denied-peer-ip=172.16.0.0-172.31.255.255
denied-peer-ip=192.168.0.0-192.168.255.255
denied-peer-ip=::1
denied-peer-ip=fc00::-fdff:ffff:ffff:ffff:ffff:ffff:ffff:ffff
denied-peer-ip=fe80::-febf:ffff:ffff:ffff:ffff:ffff:ffff:ffff
# what one session may use: voice needs about 0.05 Mbit/s, a shared screen up to 7. No server-wide bps-capacity: coturn reserves max-bps for
# every session against it, so 6.25 MB/s allowed only six sessions and the seventh got no answer at all (2026-12-21). The relay ports below are the
# real limit on allocations; the quotas only keep one client from taking them all.
max-bps=1000000
user-quota=30
total-quota=100
stale-nonce=600
syslog
simple-log
EOF
sed -i 's/^#\?TURNSERVER_ENABLED=.*/TURNSERVER_ENABLED=1/' /etc/default/coturn 2>/dev/null || true
systemctl enable coturn
systemctl restart coturn

# the service hands out access; the secret stays readable by its owner only
touch "$ENV"
# an earlier run appended to a file without a final newline and glued the secret onto the line before it: cut it off there
sed -i 's/\(.\)TURN_SECRET=.*$/\1/;/^TURN_SECRET=/d;/^TURN_URLS=/d' "$ENV"
# what follows must start on a line of its own
[ -s "$ENV" ] && [ -n "$(tail -c1 "$ENV")" ] && echo >>"$ENV"
printf 'TURN_SECRET=%s\nTURN_URLS=turn:%s:3478?transport=udp turn:%s:3478?transport=tcp turns:%s:5349?transport=tcp\n' "$SECRET" "$NAME" "$NAME" "$NAME" >>"$ENV"
chown "${SUDO_USER:-ld}": "$ENV"
chmod 600 "$ENV"
echo
echo "coturn runs. Now forward UDP 3478, TCP 3478, TCP 5349 and UDP 49160-49260 to $LAN on the router,"
echo "then, as ${SUDO_USER:-ld}: systemctl --user restart justtalk-web"
