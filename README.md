# Venta Gamer — Modernización

Migración progresiva del proyecto ASP.NET WebForms (.NET Framework 4.8) a un stack moderno cross-platform que corre nativo en macOS.

> El proyecto **legacy** sigue intacto en la raíz del repo. Esta carpeta vive en paralelo y se construye etapa por etapa.

📄 **Plan completo en PDF:** [`docs/Plan_Modernizacion.pdf`](docs/Plan_Modernizacion.pdf)

## Stack

- **Backend:** .NET 8 LTS · ASP.NET Core Web API · Clean Architecture (4 proyectos)
- **Frontend:** Vite + React 18 + TypeScript + Tailwind CSS
- **Base de datos:** SQL Server 2022 en Docker (puerto host **1434**)
- **Próximas etapas:** EF Core 8, Identity + JWT, TanStack Query, QuestPDF, i18next

## Estructura

```
modernizacion/
├── docker-compose.yml          # SQL Server 2022
├── docs/Plan_Modernizacion.pdf # Plan completo (10 etapas)
├── backend/
│   ├── VentaGamer.sln
│   ├── global.json             # fija .NET 8.0.417
│   └── src/
│       ├── VentaGamer.Api/             # Web API + Controllers
│       ├── VentaGamer.Application/     # Use cases / DTOs
│       ├── VentaGamer.Domain/          # Entities / VOs
│       └── VentaGamer.Infrastructure/  # EF Core / Identity / repos
└── frontend/                   # Vite + React + TS
    ├── src/App.tsx             # health check del backend
    └── vite.config.ts          # proxy /api → :5050
```

## ⚠️ Secretos: leer antes de levantar nada

Este repo es **público** y hasta la auditoría del 2026-07-30 tuvo commiteados, desde el commit
inicial, la password del `sa` de SQL Server y la clave de firma de los JWT. Sacarlos de `HEAD`
**no alcanza**: siguen en todo el historial de git y hay que darlos por comprometidos.

Acciones obligatorias antes de volver a exponer el servicio:

1. **Rotar la password del `sa`** (la vieja circula en el historial y en clones de terceros).
2. **Rotar la clave de firma JWT** — cualquiera con la clave vieja se forja un token de Admin.
3. Purgar el historial (`git filter-repo`) o, más simple y seguro, **recrear el repo** desde un
   árbol limpio. Mientras el historial siga publicado, los secretos viejos son públicos.
4. Crear un login de aplicación en SQL Server (`db_datareader` + `db_datawriter` + permiso puntual
   de `BACKUP DATABASE`) y dejar de conectarse como `sa`.

Ningún secreto vuelve a vivir en el repo: hoy todos entran por `.env` (compose) o por
`dotnet user-secrets` / variables de entorno (desarrollo local). El código **falla al arrancar**
si falta alguno — no hay valores por defecto.

## Cómo levantar todo

Necesitás **.NET 8 SDK**, **Node 20+**, **Docker Desktop**.

### 0. Configurar los secretos

```bash
cd modernizacion
cp .env.example .env

# Generar valores reales y pegarlos en .env
openssl rand -base64 24   # → MSSQL_SA_PASSWORD
openssl rand -base64 48   # → JWT_SIGNING_KEY  (mínimo 32 bytes)
openssl rand -base64 18   # → SEED_ADMIN_PASSWORD
```

### 1. Base de datos (SQL Server)

```bash
docker compose up -d sqlserver

# Verificación (la password sale del .env, no del README)
docker exec -e P="$(grep '^MSSQL_SA_PASSWORD=' .env | cut -d= -f2-)" ventagamer-sql \
  /opt/mssql-tools18/bin/sqlcmd -S localhost -U sa -P "$P" -C -Q "SELECT @@VERSION"
```

Puerto host: `1434`, publicado **solo en `127.0.0.1`** (el motor no queda expuesto a la red).

> En Apple Silicon corre vía Rosetta (Microsoft no publica imagen ARM nativa). Funciona, solo un poco más lento al arrancar.

### 2. Backend

La connection string y la clave JWT **no están en `appsettings.Development.json`**. Se configuran
una sola vez con user-secrets (quedan fuera del repo, en el perfil del usuario):

```bash
cd backend/src/VentaGamer.Api
dotnet user-secrets init                     # agrega un UserSecretsId al .csproj (una sola vez)
dotnet user-secrets set "ConnectionStrings:Default" \
  "Server=localhost,1434;Database=VentaGamer;User Id=sa;Password=<la del .env>;TrustServerCertificate=True;MultipleActiveResultSets=true"
dotnet user-secrets set "Jwt:SigningKey" "$(openssl rand -base64 48)"
```

Alternativa sin user-secrets (variables de entorno, mismo efecto):

```bash
export ConnectionStrings__Default="Server=localhost,1434;..."
export Jwt__SigningKey="$(openssl rand -base64 48)"
```

Después:

```bash
cd backend
dotnet restore
ASPNETCORE_ENVIRONMENT=Development dotnet run --project src/VentaGamer.Api --urls "http://localhost:5050"
```

Abrir http://localhost:5050/swagger → debería mostrar el endpoint `GET /api/health`.

> Si falta la connection string o la clave JWT, la app aborta al arrancar con un mensaje
> explícito. Es a propósito: nunca arranca con un secreto por defecto.

### 3. Frontend

```bash
cd frontend
npm install   # solo la primera vez
npm run dev
```

Abrir http://localhost:5173 → debería mostrar la card con el resultado del health check verde.

## Validación de la etapa 0

| Check | URL / comando | Resultado esperado |
|---|---|---|
| BD activa | `docker ps` | `ventagamer-sql` healthy |
| BD acepta queries | `sqlcmd -S localhost,1434 ...` | `Microsoft SQL Server 2022` |
| Backend Swagger | http://localhost:5050/swagger | UI de Swagger |
| Backend health | http://localhost:5050/api/health | `{"status":"ok",...}` |
| Frontend | http://localhost:5173 | Card "VentaGamer · etapa 0" con health verde |
| CORS | F12 → Network en frontend | Sin errores CORS |

## Etapas

Todas las etapas están **completadas y funcionales**:

| # | Etapa | Estado |
|---|---|---|
| 0 | Setup monorepo + Docker SQL Server | ✅ |
| 1 | EF Core + DbContext + Migration inicial | ✅ |
| 2 | Auth: Identity + JWT (PBKDF2) | ✅ |
| 3 | API Productos + Frontend catálogo + Login | ✅ |
| 4 | Carrito + checkout transaccional + PDF (QuestPDF) | ✅ |
| 5 | Roles + Permisos + ABMperfiles UI | ✅ |
| 6 | Bitácora con SaveChangesInterceptor | ✅ |
| 7 | Multi-idioma (i18next + BD, es/en/pt) | ✅ |
| 8 | Backup/Restore + integridad HMAC-SHA256 | ✅ |
| 9 | Hardening (rate limit) + Deploy compose | ✅ |

## Deploy con Docker Compose (todo en uno)

```bash
cd modernizacion
cp .env.example .env       # completar MSSQL_SA_PASSWORD, JWT_SIGNING_KEY y SEED_ADMIN_PASSWORD
docker compose up -d       # construye + levanta backend + frontend + BD
```

Si falta alguna variable requerida, compose aborta antes de levantar nada.

Una vez listo:
- Frontend: http://localhost:8080
- Backend Swagger: http://localhost:5050/swagger (solo en Development)
- BD: 127.0.0.1:1434

### Variables de entorno

| Variable | Requerida | Para qué |
|---|---|---|
| `MSSQL_SA_PASSWORD` | ✅ | Password del `sa` (BD + connection string del backend) |
| `JWT_SIGNING_KEY` | ✅ | Clave HMAC-SHA256 del JWT, ≥32 bytes. Sin ella la app no arranca |
| `SEED_ADMIN_PASSWORD` | ✅ | Password inicial del usuario `admin`. Cambiala tras el primer login |
| `FRONTEND_ORIGIN` | — | Origen habilitado en CORS (default `http://localhost:8080`) |
| `ALLOWED_HOSTS` | — | Hosts aceptados en el header `Host` (default `localhost;127.0.0.1`) |
| `OLLAMA_ALLOWED_HOST` | — | Allowlist anti-SSRF de la URL de IA (default `host.docker.internal`) |
| `ENFORCE_HTTPS` | — | `true` **solo** cuando nginx termine TLS; si no, loop de redirects |

### TLS

Hoy nginx escucha únicamente en `:80`, así que `ENFORCE_HTTPS` queda en `false` y el
`Strict-Transport-Security` está comentado en `frontend/nginx.conf`. Al agregar certificado:
`listen 443 ssl`, redirect 301 desde `:80`, descomentar el HSTS y poner `ENFORCE_HTTPS=true`.
El resto de los headers de seguridad (CSP, `X-Content-Type-Options`, `X-Frame-Options`,
`Referrer-Policy`, `Permissions-Policy`) ya están activos.

## Usuarios

El seeder crea siempre el usuario `admin` (rol Admin) con la password de `SEED_ADMIN_PASSWORD`.
**Las passwords no se escriben nunca en los logs.**

Los usuarios demo se crean **solo en `Development`** — en `Production` no existen:

| Usuario | Password | Rol | Caso de uso |
|---|---|---|---|
| `cliente` | `Cliente123!` | User | Comprar (carrito + checkout) |
| `juan` | `Juan123!` | User | Comprar |
| `webmaster` | `WebMaster123!` | WebMaster | Bitácora + Backups |
| `tester` | `Tester123!` | Tester | Mix QA (read-only) |

### Alta de usuarios

- `POST /api/auth/register` es público y crea **siempre** con rol `User` (el rol no es parte del
  contrato: antes se podía pedir `Admin` desde el body).
- `POST /api/admin/users` crea usuarios con rol, y exige el permiso `users.register`.
- Cambiar el rol o bloquear a alguien exige `roles.write`, y **nadie puede modificarse a sí mismo**.
- Tras 5 logins fallidos la cuenta queda bloqueada **15 minutos** y se libera sola.
  `IsBlocked` es otra cosa: es el bloqueo manual del admin y no expira.
- Cambiar rol, bloquear o cambiar la password rota el `SecurityStamp` del usuario: los JWT ya
  emitidos dejan de valer en ≤30 s (antes seguían vivos hasta 60 min).
