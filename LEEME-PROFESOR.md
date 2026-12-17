# VentaGamer — guía para correr el proyecto

**Universidad Abierta Interamericana · Facultad de Tecnología Informática**

- **Materia:** T1-23-41 – Metodologías y Desarrollos Web
- **Docente:** Gustavo Emanuel Escandell
- **Alumnos:**
  - Reser, Iván Leonel
  - Fazzari, Franco

VentaGamer es una tienda web de hardware gamer. Además del catálogo, el carrito y la compra, tiene:

- un armador de PC que verifica la compatibilidad entre componentes;
- un asistente con IA;
- avisos en tiempo real;
- un panel de administración con roles, bitácora, backups e integridad de datos.

La documentación de la entrega está en `docs/entregas/` (los PDF vienen en el .zip de la entrega; en el repositorio están sus fuentes):

- el TP grupal respondido: `TP-Grupal-Desarrollo-Web-Agil-VentaGamer.pdf`;
- la carpeta técnica: `Carpeta-Tecnica-VentaGamer.pdf`.

---

## 1. Requisitos

| Requisito | Detalle |
|---|---|
| **Docker Desktop** 4.30 o superior | En Windows, con el backend WSL 2. En Mac con Apple Silicon, activar *"Use Rosetta for x86/amd64 emulation"* en Settings → General: SQL Server no tiene imagen ARM nativa. |
| Memoria | 8 GB de RAM libres. SQL Server pide 2 GB y el modelo de IA unos 3 GB. |
| Puertos libres | `8080` (sitio), `5050` (API), `1434` (SQL Server), `11434` (Ollama). |
| Internet | Solo la primera vez, para bajar las imágenes y el modelo de IA (unos 2 GB, opcional). |

**La base de datos se crea sola.** Al arrancar, la API aplica las migraciones de Entity Framework y carga los datos iniciales:

- idiomas, permisos y roles;
- 20 productos de ejemplo y 85 componentes de PC con ficha técnica;
- los usuarios demo.

No hay que restaurar ningún backup. Si se prefiere crear el esquema a mano, el script está en `database/VentaGamer-esquema.sql` (los datos igual los carga la API al arrancar).

## 2. Puesta en marcha

### Windows

1. Abrir Docker Desktop y esperar a que diga *Engine running*.
2. Descomprimir el .zip y hacer **doble clic en `levantar.cmd`**. También se puede correr `.\levantar.ps1` desde PowerShell.
   - Con `.\levantar.ps1 -SinIA` no se baja el modelo de IA. El chat queda offline y el resto funciona igual.

### Mac / Linux

```bash
./levantar.sh
```

### Qué hace el script

1. Genera `.env` con claves aleatorias para la base de datos, el JWT y el HMAC.
2. Construye las imágenes y levanta los contenedores (SQL Server, API .NET 10, frontend con nginx y Ollama).
3. Espera a que todo esté sano y abre el navegador.

La primera vez tarda entre 5 y 10 minutos; las siguientes, segundos.

- **Sitio:** http://localhost:8080
- **Estado de la API:** http://localhost:5050/api/health

### Para detener o reiniciar

| Acción | Comando |
|---|---|
| Detener | `docker compose down` |
| Borrar todo, incluida la base de datos (vuelve a cargarse sola al levantar) | `docker compose down -v` |

## 3. Usuarios de prueba

| Usuario | Contraseña | Rol | Para probar |
|---|---|---|---|
| `cliente` | `Cliente123!` | Cliente | Comprar, lista de deseos, armados guardados, chat |
| `juan` | `Juan123!` | Cliente | Segundo cliente: cada uno ve solo sus pedidos |
| `admin` | `Admin123!` | Administrador | Productos, pedidos (pagar, enviar, entregar), roles y usuarios, configuración de IA |
| `webmaster` | `WebMaster123!` | WebMaster | Bitácora, backups, verificación de integridad |
| `tester` | `Tester123!` | Tester | Permisos de solo lectura |
| `partner` | `Partner123!` | Socio B2B | Integración SOAP/gRPC (ver `docs/integracion-b2b.md`) |

El login tiene un límite de 5 intentos por minuto: es una medida de seguridad.

## 4. Qué mirar según la consigna del TP

| Consigna | Dónde verlo |
|---|---|
| **AJAX** | Todo el sitio es una SPA: nada recarga la página. Ejemplos: búsqueda del catálogo mientras se escribe, carrito, compra, avisos en vivo (campanita), stock que se actualiza solo y chat que responde en streaming. Para verlo, abrir las DevTools → Network (Fetch/XHR y WS). |
| **Responsive** | Achicar la ventana o usar el modo dispositivo de las DevTools (móvil, tablet y escritorio). El sitio también se puede instalar como app (PWA). |
| **Accesibilidad** | Navegación completa con Tab, Shift+Tab, Enter y Esc, foco visible, textos alternativos, mensajes claros y contraste AA. Las pruebas automáticas con axe están en `frontend/e2e`. |
| **Metodología y XP** | Se describen en el PDF del TP. La integración continua está en `.github/workflows/`, los tests en `backend/tests` y `frontend/src/test`, y las plantillas de historias de usuario y de PR en `.github/`. |

## 5. Correr los tests (opcional)

```bash
# Backend (.NET 10 SDK). Los de integración levantan su propio SQL Server con Docker.
cd backend && dotnet test

# Frontend (Node 20)
cd frontend && npm ci && npm test && npm run test:e2e
```

## 6. Problemas frecuentes

| Problema | Solución |
|---|---|
| "port is already allocated" | Otro programa usa el puerto. Cerrarlo o cambiar el puerto en `docker-compose.yml`. |
| El backend reinicia o "Login failed for user 'sa'" | Pasa si se borró `.env` y quedó el volumen viejo de la base. Correr `docker compose down -v` y volver a levantar. |
| SQL Server no arranca en una Mac M1/M2/M3 | Activar Rosetta en Docker Desktop (ver Requisitos). |
| El chat "GG" tarda en contestar | El modelo corre en la CPU: cada respuesta puede llevar entre medio minuto y dos minutos. |
| El chat "GG" figura offline | El modelo de IA no se bajó (`-SinIA`) o todavía está bajando. Se ve con `docker compose logs ollama`. |
