#!/usr/bin/env sh
# Desinstalador de SharIA para Linux. No borra tus archivos de la carpeta IA.
set -eu

TARGET="${XDG_DATA_HOME:-$HOME/.local/share}/SharIA"
ASSUME_YES=0

while [ $# -gt 0 ]; do
  case "$1" in
    --yes|-y) ASSUME_YES=1 ;;
    --help|-h)
      cat <<'EOF'
Desinstalador de SharIA para Linux

Uso:
  ./uninstall.sh          Pregunta antes de borrar
  ./uninstall.sh --yes    Desinstala sin preguntar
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

if [ "$ASSUME_YES" -ne 1 ]; then
  printf '¿Desinstalar SharIA de %s? [s/N] ' "$TARGET"
  read -r answer || answer=""
  case "$answer" in
    s|S|si|SI|sí|SÍ) ;;
    *) echo "Cancelado."; exit 0 ;;
  esac
fi

if [ -x "$TARGET/SharIA" ]; then
  "$TARGET/SharIA" --stop >/dev/null 2>&1 || true
fi

# Guardar una copia de .env por si quieres conservar las claves.
if [ -f "$TARGET/.env" ]; then
  BACKUP_DIR="${XDG_CONFIG_HOME:-$HOME/.config}/SharIA"
  mkdir -p "$BACKUP_DIR"
  cp "$TARGET/.env" "$BACKUP_DIR/env.backup"
  chmod 600 "$BACKUP_DIR/env.backup" 2>/dev/null || true
  echo "Copia de .env guardada en: $BACKUP_DIR/env.backup"
fi

rm -rf "$TARGET"
rm -f "$HOME/.local/bin/sharia"
rm -f "${XDG_DATA_HOME:-$HOME/.local/share}/applications/sharia.desktop"
rm -f "${XDG_CONFIG_HOME:-$HOME/.config}/autostart/sharia.desktop"
rm -f "${XDG_CONFIG_HOME:-$HOME/.config}/SharIA/lan-mode"
rm -f "${XDG_CONFIG_HOME:-$HOME/.config}/SharIA/mobile-mode"

DESKTOP_DIR=$(command -v xdg-user-dir >/dev/null 2>&1 && xdg-user-dir DESKTOP 2>/dev/null || true)
[ -n "$DESKTOP_DIR" ] || DESKTOP_DIR="$HOME/Desktop"
rm -f "$DESKTOP_DIR/SharIA.desktop"

echo "SharIA desinstalada. Tu carpeta $HOME/IA no se ha tocado."
