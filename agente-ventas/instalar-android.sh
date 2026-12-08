#!/data/data/com.termux/files/usr/bin/bash
# Instala el agente de ventas The Neas en Android (Termux). Uso:
#   curl -fsSL https://raw.githubusercontent.com/palejo601/Farmix/claude/project-thread-srjzid/agente-ventas/instalar-android.sh | bash
set -e
RAMA="claude/project-thread-srjzid"
DESTINO="$HOME/agente-ventas"
echo "== Instalando el agente de ventas The Neas =="
pkg update -y -o Dpkg::Options::="--force-confnew" >/dev/null
pkg install -y nodejs-lts unzip curl termux-api >/dev/null 2>&1 || pkg install -y nodejs unzip curl
TMP="$(mktemp -d)"
curl -fsSL "https://github.com/palejo601/Farmix/archive/refs/heads/${RAMA}.zip" -o "$TMP/agente.zip"
unzip -q "$TMP/agente.zip" -d "$TMP"
mkdir -p "$DESTINO"
# Copia el código sin pisar tus datos ni tu configuración.
cp -r "$TMP"/Farmix-*/agente-ventas/. "$DESTINO"/
rm -rf "$TMP"
cd "$DESTINO"
[ -f config.env ] || { cp config.ejemplo.env config.env; sed -i 's/^MODO=.*/MODO=todos/' config.env; }
echo "== Instalando componentes (1-3 minutos) =="
npm install --omit=dev --no-audit --no-fund >/dev/null 2>&1 || npm install --omit=dev --no-audit --no-fund

# Comando "neas" para encender el agente
cat > "$PREFIX/bin/neas" <<'EON'
#!/data/data/com.termux/files/usr/bin/bash
termux-wake-lock 2>/dev/null
cd "$HOME/agente-ventas"
export AGENTE_APP=1
echo "Agente The Neas encendido. Tablero: http://localhost:3434  (deja Termux abierto en segundo plano)"
(sleep 6; termux-open-url http://localhost:3434 2>/dev/null) &
while true; do
  node index.js >> datos/consola.log 2>&1
  codigo=$?
  [ "$codigo" = "3" ] && { echo "Ya estaba encendido."; break; }
  [ "$codigo" = "4" ] && { echo "Agente apagado desde el tablero."; break; }
  sleep 10
done
EON
chmod +x "$PREFIX/bin/neas"
mkdir -p datos

# Arranque automático al prender el celular (requiere la app Termux:Boot)
mkdir -p "$HOME/.termux/boot"
cat > "$HOME/.termux/boot/neas.sh" <<'EOB'
#!/data/data/com.termux/files/usr/bin/bash
neas
EOB
chmod +x "$HOME/.termux/boot/neas.sh"

echo
echo "✅ Listo. Escribe:  neas   y presiona Enter para encenderlo."
echo "   Se abrirá el tablero en el navegador. Ahí pega tu clave de Groq (Ajustes)"
echo "   y vincula WhatsApp con 'Prefiero un código de 8 letras'."
