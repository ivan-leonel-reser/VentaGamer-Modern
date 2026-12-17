#!/usr/bin/env bash
# Levanta VentaGamer completo en Docker (BD + Ollama + backend + frontend).
# Uso: ./levantar.sh            (con el asistente IA: baja el modelo, ~2 GB, una sola vez)
#      ./levantar.sh --sin-ia    (sin bajar el modelo: el chat queda offline, el resto anda igual)

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "${SCRIPT_DIR}"

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

DEFAULT_OLLAMA_MODEL="qwen2.5:3b"
SIN_IA=false
for arg in "$@"; do
  case "$arg" in
    --sin-ia) SIN_IA=true ;;
  esac
done
OLLAMA_MODEL="${DEFAULT_OLLAMA_MODEL}"

info()  { echo -e "${GREEN}==>${NC} $*"; }
warn()  { echo -e "${YELLOW}==>${NC} $*"; }
error() { echo -e "${RED}==>${NC} $*" >&2; }

docker_ok() {
  docker info &>/dev/null
}

compose() {
  if docker_ok; then
    docker compose "$@"
  else
    warn "Sin permisos de Docker. Se usará sudo (te pedirá contraseña)..."
    sudo docker compose "$@"
  fi
}

docker_exec() {
  if docker_ok; then
    docker exec "$@"
  else
    sudo docker exec "$@"
  fi
}

load_env() {
  if [[ -f .env ]]; then
    # shellcheck disable=SC1091
    set -a
    source .env
    set +a
  fi
  OLLAMA_MODEL="${OLLAMA_MODEL:-${DEFAULT_OLLAMA_MODEL}}"
}

setup_ollama_model() {
  info "Configurando Ollama (modelo: ${OLLAMA_MODEL})..."

  local retries=30
  until docker_exec ventagamer-ollama ollama list &>/dev/null; do
    retries=$((retries - 1))
    if (( retries <= 0 )); then
      error "Ollama no respondió a tiempo."
      exit 1
    fi
    sleep 2
  done

  if docker_exec ventagamer-ollama ollama show "${OLLAMA_MODEL}" &>/dev/null; then
    info "Modelo ${OLLAMA_MODEL} ya está instalado."
    return
  fi

  warn "Descargando ${OLLAMA_MODEL} (~2 GB, puede tardar varios minutos)..."
  docker_exec ventagamer-ollama ollama pull "${OLLAMA_MODEL}"
  info "Modelo ${OLLAMA_MODEL} listo."
}

if ! command -v docker &>/dev/null; then
  error "Docker no está instalado. Ejecutá primero: ./setup-docker.sh"
  exit 1
fi

if ! docker_ok; then
  if ! groups | grep -qw docker; then
    warn "Tu usuario no está en el grupo 'docker'."
    warn "Recomendado (una sola vez): ./setup-docker.sh"
    echo ""
  fi
fi

load_env

# Secretos: se generan al azar la primera vez (nunca valores fijos conocidos) y se guardan
# en .env con permisos 600. Si .env ya existe, solo se completan las variables que falten.
gen_secret() { openssl rand -base64 48 | tr -d '\n/+=' | cut -c1-"$1"; }

ensure_var() {
  local name="$1" value="$2"
  if ! grep -q "^${name}=." .env 2>/dev/null; then
    echo "${name}=${value}" >> .env
    info "Generado ${name} en .env"
  fi
}

if ! command -v openssl &>/dev/null; then
  error "Falta openssl para generar los secretos de .env."
  exit 1
fi

touch .env
chmod 600 .env
# Si la ultima linea no termina en salto, lo agregamos: si no, la variable nueva se pegaria a ella.
if [[ -s .env && -n "$(tail -c1 .env)" ]]; then echo >> .env; fi
# La password del sa exige mayuscula, minuscula, numero y simbolo.
ensure_var MSSQL_SA_PASSWORD "Vg$(gen_secret 24)!9a"
ensure_var JWT_SIGNING_KEY "$(gen_secret 64)"
# Demo local (entrega academica): password conocida para el admin, igual que los usuarios demo.
# Para un servidor real: borrar estas dos lineas del .env y poner una password propia.
ensure_var SEED_ADMIN_PASSWORD "Admin123!"
ensure_var MAINTENANCE_HMAC_KEY "$(gen_secret 64)"
# Solo se usa con el perfil "messaging" (RabbitMQ); se genera igual para que activarlo sea un flag.
ensure_var RABBITMQ_PASSWORD "$(gen_secret 24)"
ensure_var OLLAMA_MODEL "${DEFAULT_OLLAMA_MODEL}"
# Demo local: crea cliente/webmaster/tester/partner con passwords conocidas (ver LEEME-PROFESOR.md).
ensure_var SEED_DEMO_USERS "true"
load_env

info "Construyendo e iniciando contenedores (puede tardar varios minutos la primera vez)..."
compose up -d --build --wait

if [[ "${SIN_IA}" == "true" ]]; then
  warn "Sin modelo de IA (--sin-ia): el chat 'GG' va a figurar offline; el resto funciona igual."
else
  setup_ollama_model
fi

echo ""
info "VentaGamer está online:"
echo "  Frontend:   http://localhost:8080"
echo "  API:        http://localhost:5050/api (solo desde esta maquina)"
echo "  API health: http://localhost:5050/api/health"
echo "  Ollama:     http://localhost:11434  (modelo: ${OLLAMA_MODEL})"
echo ""
echo "Usuario admin: la password es SEED_ADMIN_PASSWORD en .env (por defecto Admin123!)."
if [[ "${SEED_DEMO_USERS:-false}" == "true" ]]; then
  echo "Usuarios demo: cliente/Cliente123!  juan/Juan123!  webmaster/WebMaster123!  tester/Tester123!"
fi
echo ""
info "El asistente GG debería aparecer como 'online' tras iniciar sesión."
info "Para ver logs: docker compose logs -f"
info "Para detener:  docker compose down"
