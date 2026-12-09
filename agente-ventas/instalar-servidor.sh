#!/usr/bin/env bash
# Instala (o actualiza) el agente The Neas en un servidor Linux (Ubuntu en Oracle Cloud Always Free).
# Uso:  curl -fsSL https://raw.githubusercontent.com/palejo601/Farmix/claude/project-thread-srjzid/agente-ventas/instalar-servidor.sh | bash
set -euo pipefail
RAMA="${RAMA:-claude/project-thread-srjzid}"
DIR=/opt/neas
USUARIO="$(id -un)"

echo "== 1/6 Paquetes del sistema =="
sudo apt-get update -qq
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y -qq curl unzip ca-certificates iptables-persistent >/dev/null

echo "== 2/6 Node.js =="
case "$(uname -m)" in x86_64) ARQ=x64; CADDY_ARQ=amd64 ;; aarch64|arm64) ARQ=arm64; CADDY_ARQ=arm64 ;; *) echo "Arquitectura no soportada"; exit 1 ;; esac
if ! /opt/node/bin/node -v 2>/dev/null | grep -q '^v2[2-9]'; then
  NODE_URL=$(curl -fsSL https://nodejs.org/dist/latest-v22.x/ | grep -o "node-v22[0-9.]*-linux-${ARQ}.tar.xz" | head -1)
  curl -fsSL "https://nodejs.org/dist/latest-v22.x/${NODE_URL}" -o /tmp/node.tar.xz
  sudo rm -rf /opt/node && sudo mkdir -p /opt/node
  sudo tar -xJf /tmp/node.tar.xz -C /opt/node --strip-components=1
fi
export PATH=/opt/node/bin:$PATH
node -v

echo "== 3/6 Código del agente =="
sudo mkdir -p "$DIR" && sudo chown "$USUARIO" "$DIR"
TMP=$(mktemp -d)
curl -fsSL "https://github.com/palejo601/Farmix/archive/refs/heads/${RAMA}.zip" -o "$TMP/a.zip"
unzip -q "$TMP/a.zip" -d "$TMP"
mkdir -p "$DIR/agente-ventas"
# Copia el código sin pisar config.env ni datos/
( cd "$TMP"/Farmix-*/agente-ventas && tar --exclude=./config.env --exclude=./datos -cf - . ) | ( cd "$DIR/agente-ventas" && tar -xf - )
rm -rf "$TMP"
cd "$DIR/agente-ventas"
npm install --omit=dev --no-audit --no-fund --loglevel=error
mkdir -p datos
[ -f config.env ] || { cp config.ejemplo.env config.env; sed -i 's/^MODO=.*/MODO=todos/' config.env; }

echo "== 4/6 Dirección segura (HTTPS) =="
IP=$(curl -fsSL https://api.ipify.org)
DOMINIO="${IP//./-}.sslip.io"
if [ ! -x /usr/local/bin/caddy ]; then
  curl -fsSL "https://caddyserver.com/api/download?os=linux&arch=${CADDY_ARQ}" -o /tmp/caddy
  sudo install -m 755 /tmp/caddy /usr/local/bin/caddy
fi
sudo mkdir -p /etc/caddy /var/lib/caddy
echo "${DOMINIO} {
  encode gzip
  reverse_proxy 127.0.0.1:3434
}" | sudo tee /etc/caddy/Caddyfile >/dev/null

echo "== 5/6 Servicios que arrancan solos =="
sudo tee /etc/systemd/system/neas.service >/dev/null <<EOS
[Unit]
Description=Agente de ventas The Neas
After=network-online.target
Wants=network-online.target
[Service]
User=${USUARIO}
WorkingDirectory=${DIR}/agente-ventas
Environment=AGENTE_APP=1
Environment=AGENTE_PUBLICO=1
Environment=PATH=/opt/node/bin:/usr/bin:/bin
ExecStart=/opt/node/bin/node index.js
Restart=always
RestartSec=10
RestartPreventExitStatus=3 4
[Install]
WantedBy=multi-user.target
EOS
sudo tee /etc/systemd/system/caddy.service >/dev/null <<EOS
[Unit]
Description=Caddy (HTTPS para el tablero)
After=network-online.target
[Service]
ExecStart=/usr/local/bin/caddy run --config /etc/caddy/Caddyfile
Environment=XDG_DATA_HOME=/var/lib/caddy
AmbientCapabilities=CAP_NET_BIND_SERVICE
Restart=always
[Install]
WantedBy=multi-user.target
EOS

# Firewall del servidor: abrir 80 y 443 (las imágenes de Oracle los bloquean)
for P in 80 443; do
  sudo iptables -C INPUT -p tcp --dport $P -j ACCEPT 2>/dev/null || sudo iptables -I INPUT 1 -p tcp --dport $P -j ACCEPT
done
sudo netfilter-persistent save >/dev/null 2>&1 || true

# Enlace de un solo uso para crear la contraseña del tablero
if ! grep -q '^PANEL_CLAVE_HASH=.\+' config.env; then
  CODIGO=$(head -c 18 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)
  sed -i '/^PANEL_CODIGO_INICIAL=/d' config.env
  echo "PANEL_CODIGO_INICIAL=${CODIGO}" >> config.env
fi

sudo systemctl daemon-reload
sudo systemctl enable --now caddy >/dev/null 2>&1
sudo systemctl enable neas >/dev/null 2>&1
sudo systemctl restart neas caddy

echo "== 6/6 Listo =="
echo "Tablero: https://${DOMINIO}"
if [ -n "${CODIGO:-}" ]; then echo "Crear contraseña (un solo uso): https://${DOMINIO}/entrar.html?codigo=${CODIGO}"; fi
echo "Recuerda abrir los puertos 80 y 443 en la 'Security List' de la red en Oracle Cloud."
