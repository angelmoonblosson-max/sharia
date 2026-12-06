#!/usr/bin/env sh
# Instalador de SharIA para Linux (sin administrador).
set -eu

SRC=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
TARGET="${XDG_DATA_HOME:-$HOME/.local/share}/SharIA"
CONFIG=1

while [ $# -gt 0 ]; do
  case "$1" in
    --no-config) CONFIG=0 ;;
    --prefix)
      shift
      [ $# -gt 0 ] || { echo "Falta la carpeta para --prefix." >&2; exit 1; }
      TARGET=$1
      ;;
    --help|-h)
      cat <<'EOF'
Instalador de SharIA para Linux

Uso:
  ./install.sh                 Instala en ~/.local/share/SharIA
  ./install.sh --no-config    No pide la clave de Gemini ahora
  ./install.sh --prefix DIR   Instala en otra carpeta
EOF
      exit 0
      ;;
    *)
      echo "Opción no reconocida: $1" >&2
      exit 1
      ;;
  esac
  shift
done

[ -x "$SRC/SharIA" ] || { echo "No encuentro SharIA en $SRC." >&2; exit 1; }
[ -x "$SRC/bin/node" ] || { echo "No encuentro bin/node en $SRC." >&2; exit 1; }

echo "Instalando SharIA en: $TARGET"

# Detener una instalación anterior antes de reemplazar archivos.
if [ -x "$TARGET/SharIA" ]; then
  "$TARGET/SharIA" --stop >/dev/null 2>&1 || true
fi

TMP_ENV=""
if [ -f "$TARGET/.env" ]; then
  TMP_ENV=$(mktemp)
  cp "$TARGET/.env" "$TMP_ENV"
  echo "Conservando tu .env y tus claves."
fi

rm -rf "$TARGET"
mkdir -p "$TARGET"
cp -a "$SRC/." "$TARGET/"

if [ -n "$TMP_ENV" ] && [ -f "$TMP_ENV" ]; then
  cp "$TMP_ENV" "$TARGET/.env"
  rm -f "$TMP_ENV"
fi

chmod +x "$TARGET/SharIA" "$TARGET/install.sh" "$TARGET/uninstall.sh" \
  "$TARGET/bin/node" "$TARGET/bin/ffmpeg/ffmpeg" "$TARGET/bin/ffmpeg/ffprobe" 2>/dev/null || true

set_env() {
  "$TARGET/bin/node" -e '
const fs = require("fs");
const [file, name, value] = process.argv.slice(1);
let text = "";
try { text = fs.readFileSync(file, "utf8"); } catch {}
const line = name + "=" + value;
const re = new RegExp("^" + name + "=.*$", "m");
if (re.test(text)) text = text.replace(re, line);
else text = text.replace(/\s*$/, "") + "\n" + line + "\n";
fs.writeFileSync(file, text);
' "$TARGET/.env" "$1" "$2"
}

if [ ! -f "$TARGET/.env" ]; then
  cp "$TARGET/.env.example" "$TARGET/.env"
  key=$("$TARGET/bin/node" -e 'console.log("sk-local-" + require("crypto").randomBytes(24).toString("base64url"))')
  set_env API_ACCESS_KEY "$key"
  set_env HOST 127.0.0.1
  set_env PORT 8787
  set_env AGENT_WORKDIR "$HOME/IA"
else
  current_key=$(sed -n 's/^API_ACCESS_KEY=//p' "$TARGET/.env" | tail -n 1 | tr -d '\r')
  case "$current_key" in
    ''|*cambia*)
      key=$("$TARGET/bin/node" -e 'console.log("sk-local-" + require("crypto").randomBytes(24).toString("base64url"))')
      set_env API_ACCESS_KEY "$key"
      ;;
  esac
  workdir=$(sed -n 's/^AGENT_WORKDIR=//p' "$TARGET/.env" | tail -n 1 | tr -d '\r')
  case "$workdir" in
    ''|[A-Za-z]:\\*|[A-Za-z]:/*) set_env AGENT_WORKDIR "$HOME/IA" ;;
  esac
fi

mkdir -p "$HOME/IA" 2>/dev/null || true

if [ "$CONFIG" -eq 1 ]; then
  "$TARGET/SharIA" --config || true
fi

# Comando "sharia" en el PATH del usuario.
BIN_DIR="$HOME/.local/bin"
mkdir -p "$BIN_DIR"
if [ -e "$BIN_DIR/sharia" ] && ! grep -Fq "$TARGET/SharIA" "$BIN_DIR/sharia" 2>/dev/null; then
  mv "$BIN_DIR/sharia" "$BIN_DIR/sharia.anterior.$(date +%Y%m%d-%H%M%S)"
fi
cat > "$BIN_DIR/sharia" <<EOF
#!/bin/sh
exec "$TARGET/SharIA" "\$@"
EOF
chmod +x "$BIN_DIR/sharia"

# Entrada del menú de aplicaciones.
APPS_DIR="${XDG_DATA_HOME:-$HOME/.local/share}/applications"
mkdir -p "$APPS_DIR"
cat > "$APPS_DIR/sharia.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=SharIA
Comment=Tu asistente de IA local
Exec="$TARGET/SharIA"
Icon=$TARGET/public/icon-512.png
Terminal=false
Categories=Utility;Network;
StartupNotify=true
EOF
chmod +x "$APPS_DIR/sharia.desktop"

# Inicio automático al entrar en el escritorio: la clave se conecta sola.
AUTOSTART_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/autostart"
mkdir -p "$AUTOSTART_DIR"
cat > "$AUTOSTART_DIR/sharia.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=SharIA
Comment=Inicia SharIA en segundo plano y conecta la clave automáticamente
Exec="$TARGET/SharIA" --startup
Icon=$TARGET/public/icon-512.png
Terminal=false
NoDisplay=true
X-GNOME-Autostart-enabled=true
EOF
chmod +x "$AUTOSTART_DIR/sharia.desktop"

# Acceso directo en el escritorio (si existe).
DESKTOP_DIR=$(command -v xdg-user-dir >/dev/null 2>&1 && xdg-user-dir DESKTOP 2>/dev/null || true)
[ -n "$DESKTOP_DIR" ] || DESKTOP_DIR="$HOME/Desktop"
if [ -d "$DESKTOP_DIR" ]; then
  cp "$APPS_DIR/sharia.desktop" "$DESKTOP_DIR/SharIA.desktop"
  chmod +x "$DESKTOP_DIR/SharIA.desktop"
  if command -v gio >/dev/null 2>&1; then
    gio set "$DESKTOP_DIR/SharIA.desktop" metadata::trusted true 2>/dev/null || true
  fi
fi

echo
echo "Listo. SharIA quedó instalada."
echo "  Abrir:        sharia"
echo "  Clave local:  sharia --key"
echo "  Celular:      sharia --mobile"
echo
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) echo "Aviso: $BIN_DIR no está en tu PATH. Abre SharIA desde el menú o usa: $TARGET/SharIA" ;;
esac
