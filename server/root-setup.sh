#!/bin/bash
# Puts JustChat under its own name on this machine. Run it yourself, once:   sudo bash ~/justtalk-web/root-setup.sh justchat.party
# What it does, and nothing else:
#   1. a site of its own in nginx (/etc/nginx/sites-available/justchat), which forwards to the service on 127.0.0.1:8787
#   2. a certificate from Let's Encrypt for the name and www, fetched the same way as for the other sites here; certbot asks you to agree to its terms
#   3. nginx is reloaded after every renewal; renewing itself is done by the certbot timer that already runs here
# Every change to nginx is checked with `nginx -t` first; when a check fails, the new site is removed again and nothing else is touched.
set -euo pipefail
NAME="${1:-justchat.party}"
SITE=/etc/nginx/sites-available/justchat
LINK=/etc/nginx/sites-enabled/justchat
[ "$(id -u)" = 0 ] || { echo "please run with sudo"; exit 1; }
[[ "$NAME" =~ ^[a-z0-9.-]+$ ]] || { echo "not a name: $NAME"; exit 1; }
undo() { rm -f "$LINK"; nginx -t >/dev/null 2>&1 && systemctl reload nginx; echo "nginx is as it was before"; }
check() { if ! nginx -t; then undo; exit 1; fi; systemctl reload nginx; }

mkdir -p /var/www/certbot
# ---- 1. only what is needed to obtain a certificate
cat >"$SITE" <<EOF
server {
    listen 80;
    listen [::]:80;
    server_name $NAME www.$NAME;
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 301 https://$NAME\$request_uri; }
}
EOF
ln -sf "$SITE" "$LINK"
check

# ---- 2. the certificate; certbot asks for an address for notices and for your agreement to its terms
if [ ! -e "/etc/letsencrypt/live/$NAME/fullchain.pem" ]; then
  certbot certonly --webroot -w /var/www/certbot -d "$NAME" -d "www.$NAME" \
    --deploy-hook "systemctl reload nginx" || { undo; exit 1; }
fi

# ---- 3. the whole site
cat >"$SITE" <<EOF
# JustChat in the browser. Written by root-setup.sh; the service itself runs as an ordinary user (systemctl --user status justtalk-web).
server {
    listen 80;
    listen [::]:80;
    server_name $NAME www.$NAME;
    location /.well-known/acme-challenge/ { root /var/www/certbot; }
    location / { return 301 https://$NAME\$request_uri; }
}
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name www.$NAME;
    ssl_certificate     /etc/letsencrypt/live/$NAME/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$NAME/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    return 301 https://$NAME\$request_uri;
}
server {
    listen 443 ssl http2;
    listen [::]:443 ssl http2;
    server_name $NAME;
    ssl_certificate     /etc/letsencrypt/live/$NAME/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$NAME/privkey.pem;
    include /etc/letsencrypt/options-ssl-nginx.conf;
    add_header Strict-Transport-Security "max-age=31536000" always;
    access_log off; # addresses of visitors are nobody's business
    client_max_body_size 64k;
    gzip on;
    gzip_types text/css application/javascript application/json image/svg+xml application/manifest+json;
    location / {
        proxy_pass http://127.0.0.1:8787;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection \$http_connection;
        proxy_buffering off;
        # signalling stays open for hours; the service sends a ping every 30 s
        proxy_read_timeout 3600s;
        proxy_send_timeout 3600s;
    }
}
EOF
check
# a certificate that was fetched before this script existed gets the reload after renewing as well
grep -q "renew_hook\|deploy_hook" "/etc/letsencrypt/renewal/$NAME.conf" 2>/dev/null ||
  sed -i '/^\[renewalparams\]/a renew_hook = systemctl reload nginx' "/etc/letsencrypt/renewal/$NAME.conf"
echo
echo "done: https://$NAME"
