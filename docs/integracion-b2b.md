# Integración entre sistemas: SOAP B2B y gRPC

Unidad 3 de *Metodologías y Desarrollos Web*. VentaGamer expone el mismo dominio (catálogo, stock y
motor de compatibilidad) por tres estilos de integración, cada uno para un consumidor distinto:

| Consumidor | Estilo | Dónde |
|---|---|---|
| Frontend React, apps propias | REST/JSON (+ SignalR para el vivo) | `:5050/api/v1/...`, `/hubs/live` |
| Socios B2B con stack legacy (ERP, .NET Framework, Java EE) | **SOAP 1.1 + WSDL** | `:5050/soap/b2b` |
| Servicios internos, otros backends, clientes que necesitan streaming | **gRPC (HTTP/2, protobuf)** | `:5051` (h2c) |

Ninguna de las dos integraciones nuevas tiene reglas propias: SOAP y gRPC delegan en
`ICompatibilityService` e `IProductService`, la misma fuente que usan la API REST, el carrito y el
bot. Cambiar una regla de compatibilidad la cambia en los cuatro canales a la vez.

## Por qué cada uno

**SOAP** está para el socio que ya tiene un ERP que habla SOAP y no va a reescribirlo. Lo que
aporta es el **contrato formal**: el WSDL (`/soap/b2b?wsdl`) describe operaciones, tipos y
namespace (`urn:ventagamer:b2b:v1`) con XSD, y del otro lado se genera el proxy con `svcutil`,
`wsimport` o `zeep` sin leer una línea de nuestro código. Los errores son *SOAP Faults*
estándar, que esos clientes ya saben manejar. A cambio, el XML es verboso y no hay streaming.

**gRPC** sirve para la comunicación servicio a servicio: el contrato es un `.proto` versionado
(`ventagamer.compat.v1`), el código del cliente y del servidor se genera de ese archivo, el
payload es binario (protobuf) y HTTP/2 permite **streaming**. `WatchStock` es un *server streaming*:
el socio abre un stream y recibe cada cambio de stock sin polling. El costo es que el navegador
no lo habla directo (haría falta gRPC-Web) y que no se puede probar con un `curl` común.

**REST/JSON** sigue siendo la interfaz principal del sitio: es lo más simple de consumir, cacheable
(ETag), legible y lo que espera el frontend.

### Tabla comparativa

| | REST/JSON | SOAP | gRPC |
|---|---|---|---|
| Contrato | OpenAPI (opcional, generado del código) | WSDL + XSD (obligatorio, formal) | `.proto` (obligatorio, fuente del código) |
| Formato | JSON texto | XML texto (sobre SOAP) | Protobuf binario |
| Transporte | HTTP/1.1 o 2 | HTTP/1.1 (POST) | HTTP/2 únicamente |
| Streaming | No (se complementa con SignalR/SSE) | No | Sí: server, client y bidireccional |
| Tipado del cliente | Opcional (openapi-typescript) | Proxy generado del WSDL | Stub generado del `.proto` |
| Errores | ProblemDetails (RFC 9457) | SOAP Fault | `Status` (code + detail) |
| Navegador | Directo | Posible pero incómodo | Solo con gRPC-Web + proxy |
| Probar a mano | `curl` | `curl` con el sobre XML | Cliente propio, `grpcurl` |
| Respuesta medida, armado `[21,35,49,49]` | 3028 B (`/compatibility/check`, DTO completo con perfil) | ~1,9 KB (`CotizarArmado`, contrato resumido) | 1329 B (`Check`, con ítems y hallazgos) |
| Caso de uso acá | Sitio y app propia | Socio B2B legacy | Servicios internos, stock en vivo |

## Autenticación

* **SOAP**: el mismo JWT Bearer de la API, en el header `Authorization`. El endpoint de SoapCore
  está mapeado con endpoint routing y lleva `RequireAuthorization("b2b.access")`: solo el rol
  `Partner` (y `Admin`) tienen ese permiso. El **WSDL es público** (GET anónimo): es el contrato
  que el socio necesita *antes* de tener credenciales. Para eso se mapean dos endpoints sobre el
  mismo path, uno solo `POST` (operaciones, con policy) y otro solo `GET` (WSDL, `AllowAnonymous`).
  Un 401/403 sale antes de llegar a SoapCore, así que viene como ProblemDetails JSON, no como Fault.
* **gRPC**: anónimo, a propósito. `Check` y `GetCandidates` devuelven exactamente lo mismo que
  `/api/compatibility/*`, que ya es público; el stock de `WatchStock` es el mismo que el hub
  `/hubs/live` empuja a cualquier visitante. Pedir token no protegería ningún dato y obligaría a
  los servicios internos a manejar refresh de JWT. Lo que sí se limita: rate limit global por IP,
  máximo 30 ids por llamada, mensajes de hasta 64 KB y tope de 200 streams abiertos (el que llega
  tarde recibe `RESOURCE_EXHAUSTED`). Si mañana hubiera datos privados, el servicio acepta
  `[Authorize(Policy = ...)]` con el mismo esquema JWT (metadata `authorization: Bearer ...`).
* **Usuario demo** (solo en Development): `partner` / `Partner123!`, rol `Partner`.

### Errores sin detalles internos

* SOAP: `AddSoapExceptionTransformer` deja pasar solo el texto de los `FaultException` que arma el
  servicio (validaciones y `AppException` del dominio, cuyos mensajes ya están escritos para el
  cliente). Un XML mal formado sale como "El sobre SOAP no es válido para este contrato" y
  cualquier otra cosa como "Error interno del servicio B2B": nunca `ex.Message` ni stack.
* gRPC: `EnableDetailedErrors = false`; las `AppException` se traducen a `INVALID_ARGUMENT`,
  `NOT_FOUND`, etc. con su mensaje público, el resto sale como `UNKNOWN` genérico.

## Puertos y HTTP/2

gRPC exige HTTP/2. Sin TLS, Kestrel solo acepta HTTP/2 (*h2c con prior knowledge*) en un endpoint
configurado como `Http2` a secas; en el `:5050` (HTTP/1.1 + HTTP/2) un cliente en claro termina
hablando HTTP/1.1. Por eso gRPC va en un **puerto propio**:

* `Grpc:Port` (default `5051`, `0` lo apaga) y `Grpc:Host` (`localhost`; `0.0.0.0` en el
  contenedor).
* Un `Listen` explícito en `ConfigureKestrel` anula `--urls` / `ASPNETCORE_URLS`. Para no romper el
  flujo actual, `IntegrationSetup` lee esas direcciones y las vuelve a declarar con los protocolos
  por defecto. Resultado: `dotnet run ... --urls http://localhost:5050` sigue escuchando en 5050
  igual que antes, más el 5051. Kestrel loguea `Overriding address(es)...` al arrancar: es esperable.
* El servicio gRPC lleva `RequireHost("*:5051")`: solo se atiende en su puerto.
* docker-compose: `Grpc__Port=5051`, `Grpc__Host=0.0.0.0` y el puerto publicado solo en loopback
  (`127.0.0.1:5051:5051`), igual que el 5050. nginx no lo proxya.

## Cómo correrlo

```bash
cd modernizacion/backend

# API (5050 REST/SOAP + 5051 gRPC)
ASPNETCORE_ENVIRONMENT=Development dotnet run --project src/VentaGamer.Api --no-launch-profile --urls http://localhost:5050
# otro puerto gRPC:   ... --urls http://localhost:5061 -- --Grpc:Port=5071

# Cliente de ejemplo
dotnet run --project tools/VentaGamer.B2BClient -- grpc          # Check + GetCandidates
dotnet run --project tools/VentaGamer.B2BClient -- watch 60      # WatchStock durante 60 s
dotnet run --project tools/VentaGamer.B2BClient -- soap          # login partner + POST SOAP
# VG_GRPC_URL (default http://localhost:5051), VG_API_URL (default http://localhost:5050)
```

El cliente compila el **mismo** `src/VentaGamer.Api/Protos/compatibility.proto` como
`GrpcServices="Client"`: el contrato compartido es el archivo, no una DLL.

## Ejemplos reales

Todo lo que sigue se obtuvo contra una instancia local (`--urls http://localhost:5061`,
`Grpc:Port=5071`) el 27-11-2026.

### WSDL

```bash
curl -s "http://localhost:5050/soap/b2b?wsdl"        # 200 text/xml, sin token
```

```xml
<wsdl:definitions ... targetNamespace="urn:ventagamer:b2b:v1" name="CatalogoB2B">
  <wsdl:types>
    <xs:schema elementFormDefault="qualified" targetNamespace="urn:ventagamer:b2b:v1">
      <xs:element name="ObtenerCatalogo">
        <xs:complexType>
          <xs:sequence>
            <xs:element minOccurs="1" name="pagina" type="xs:int" />
            <xs:element minOccurs="1" name="tamanio" type="xs:int" />
            <xs:element minOccurs="1" name="categoria" nillable="true" type="xs:string" />
  ...
  soapAction="urn:ventagamer:b2b:v1/CatalogoB2B/ObtenerCatalogo"
  soapAction="urn:ventagamer:b2b:v1/CatalogoB2B/ConsultarStock"
  soapAction="urn:ventagamer:b2b:v1/CatalogoB2B/CotizarArmado"
```

### Token del socio

```bash
TOKEN=$(curl -s -X POST http://localhost:5050/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"partner","password":"Partner123!"}' | python3 -c 'import json,sys;print(json.load(sys.stdin)["accessToken"])')
```

El login tiene rate limit de 5/min por IP: reutilizá el token (dura 30 min).

### ObtenerCatalogo

```bash
curl -s -X POST http://localhost:5050/soap/b2b \
  -H 'Content-Type: text/xml; charset=utf-8' \
  -H 'SOAPAction: "urn:ventagamer:b2b:v1/CatalogoB2B/ObtenerCatalogo"' \
  -H "Authorization: Bearer $TOKEN" \
  --data-binary @- <<'EOF'
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:b2b="urn:ventagamer:b2b:v1">
  <soap:Body>
    <b2b:ObtenerCatalogo>
      <b2b:pagina>1</b2b:pagina>
      <b2b:tamanio>2</b2b:tamanio>
      <b2b:categoria>Procesadores</b2b:categoria>
    </b2b:ObtenerCatalogo>
  </soap:Body>
</soap:Envelope>
EOF
```

Respuesta (HTTP 200):

```xml
<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" ...>
  <s:Body>
    <ObtenerCatalogoResponse xmlns="urn:ventagamer:b2b:v1">
      <ObtenerCatalogoResult xmlns:i="http://www.w3.org/2001/XMLSchema-instance">
        <Pagina>1</Pagina>
        <Tamanio>2</Tamanio>
        <TotalItems>10</TotalItems>
        <TotalPaginas>5</TotalPaginas>
        <Productos>
          <Producto>
            <Id>21</Id>
            <Titulo>AMD Ryzen 5 5600</Titulo>
            <Categoria>Procesadores</Categoria>
            <Marca>AMD</Marca>
            <Precio>129.99</Precio>
            <Stock>21</Stock>
          </Producto>
          <Producto>
            <Id>22</Id>
            <Titulo>AMD Ryzen 5 5600G</Titulo>
            ...
          </Producto>
        </Productos>
      </ObtenerCatalogoResult>
    </ObtenerCatalogoResponse>
  </s:Body>
</s:Envelope>
```

Mismo sobre sin token → **401**; con el token de `cliente` (rol User, sin `b2b.access`) → **403**:

```json
{"type":"urn:ventagamer:error:no_autenticado","title":"Hace falta iniciar sesion","status":401,"instance":"POST /soap/b2b",...}
{"type":"urn:ventagamer:error:sin_permiso","title":"No tenes permiso para esta accion","status":403,"instance":"POST /soap/b2b",...}
```

### ConsultarStock

Los arrays de DataContract van en el namespace de Arrays de .NET:

```xml
<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/" xmlns:b2b="urn:ventagamer:b2b:v1"
               xmlns:arr="http://schemas.microsoft.com/2003/10/Serialization/Arrays">
  <soap:Body>
    <b2b:ConsultarStock>
      <b2b:productIds>
        <arr:int>21</arr:int>
        <arr:int>35</arr:int>
        <arr:int>99999</arr:int>
      </b2b:productIds>
    </b2b:ConsultarStock>
  </soap:Body>
</soap:Envelope>
```

```xml
<ConsultarStockResult>
  <NivelStock><ProductoId>21</ProductoId><Existe>true</Existe><Stock>21</Stock></NivelStock>
  <NivelStock><ProductoId>35</ProductoId><Existe>true</Existe><Stock>12</Stock></NivelStock>
  <NivelStock><ProductoId>99999</ProductoId><Existe>false</Existe><Stock>0</Stock></NivelStock>
</ConsultarStockResult>
```

### CotizarArmado

Ryzen 5 5600 (AM4/DDR4) + B650 (AM5/DDR5) + **2 ×** Corsair DDR5 (`49` repetido = 2 unidades),
`SOAPAction: "urn:ventagamer:b2b:v1/CatalogoB2B/CotizarArmado"`:

```xml
<CotizarArmadoResult>
  <Total>549.96</Total>
  <Compatible>false</Compatible>
  <Unidades>4</Unidades>
  <Violaciones>
    <Violacion><Codigo>R1</Codigo><Mensaje>El Ryzen 5 5600 es socket AM4 y la TUF GAMING B650-PLUS es AM5: no encajan</Mensaje></Violacion>
    <Violacion><Codigo>R3</Codigo><Mensaje>El Ryzen 5 5600 soporta DDR4 y la memoria es DDR5</Mensaje></Violacion>
    <Violacion><Codigo>conflicto</Codigo><Mensaje>ASUS TUF GAMING B650-PLUS necesita socket AM5 pero el carrito ya fijo socket AM4</Mensaje></Violacion>
    <Violacion><Codigo>conflicto</Codigo><Mensaje>ASUS TUF GAMING B650-PLUS necesita memoria DDR5 pero el carrito ya fijo memoria DDR4</Mensaje></Violacion>
    <Violacion><Codigo>conflicto</Codigo><Mensaje>Corsair Vengeance 32GB (2x16) DDR5 6000 CL30 necesita memoria DDR5 pero el carrito ya fijo memoria DDR4</Mensaje></Violacion>
  </Violaciones>
  <Faltantes><d5p1:string>Storage</d5p1:string><d5p1:string>PowerSupply</d5p1:string><d5p1:string>Case</d5p1:string><d5p1:string>Gpu</d5p1:string></Faltantes>
  <IdsIgnorados />
  <Resumen>Hay 7 problema(s) de compatibilidad</Resumen>
</CotizarArmadoResult>
```

Las violaciones van **resumidas**: con dos unidades de la misma RAM el motor reporta la regla dos
veces, el contrato B2B deja una línea por (código, mensaje). `Resumen` es el del motor, que sí
cuenta cada ocurrencia. Un armado compatible (`21, 32, 44`: Ryzen 5 5600 + B550 + DDR4) devuelve
`Total` 334.97, `Compatible` true y "Armado compatible, pero falta: Almacenamiento, Fuente,
Gabinete, Placa de video".

### SOAP Fault

`tamanio` = 500:

```xml
<s:Fault>
  <a:faultcode xmlns:a="urn:ventagamer:b2b:v1">a:tamanio_invalido</a:faultcode>
  <faultstring>El tamanio va de 1 a 100</faultstring>
</s:Fault>
```

Un cuerpo que no es XML (HTTP 400):

```xml
<s:Fault>
  <faultcode>s:Client</faultcode>
  <faultstring>El sobre SOAP no es valido para este contrato (ver /soap/b2b?wsdl).</faultstring>
</s:Fault>
```

### gRPC: Check y GetCandidates

`dotnet run --project tools/VentaGamer.B2BClient -- grpc`:

```text
== Check [21, 35, 49, 49]
compatible=False total=549.96 consumo=140W psu>=175W
resumen: Hay 7 problema(s) de compatibilidad
  [R1] El Ryzen 5 5600 es socket AM4 y la TUF GAMING B650-PLUS es AM5: no encajan
  [R3] El Ryzen 5 5600 soporta DDR4 y la memoria es DDR5
  [R3] El Ryzen 5 5600 soporta DDR4 y la memoria es DDR5
faltan: Storage, PowerSupply, Case, Gpu
tamanio del mensaje protobuf: 1329 bytes

== GetCandidates Motherboard para [21]
    31  ASUS PRIME B450M-A II                    $    79.99  stock=16  Compatible: tiene socket AM4 como tu Ryzen 5 5600; acepta tu memoria DDR4
    34  ASRock B550M-ITX/ac                      $   139.99  stock=7  Compatible: tiene socket AM4 como tu Ryzen 5 5600; acepta tu memoria DDR4
    32  MSI MAG B550 TOMAHAWK                    $   159.99  stock=13  Compatible: tiene socket AM4 como tu Ryzen 5 5600; acepta tu memoria DDR4
    33  Gigabyte X570 AORUS ELITE                $   189.99  stock=8  Compatible: tiene socket AM4 como tu Ryzen 5 5600; acepta tu memoria DDR4
```

Error de validación, con `curl` en h2c y un `CheckRequest` vacío (frame gRPC de 5 bytes en cero):

```bash
printf '\x00\x00\x00\x00\x00' > vacio.bin
curl -sv --http2-prior-knowledge -X POST -H 'content-type: application/grpc' -H 'te: trailers' \
  --data-binary @vacio.bin http://localhost:5051/ventagamer.compat.v1.Compatibility/Check 2>&1 | grep -i grpc-
# < grpc-status: 3                                   (INVALID_ARGUMENT)
# < grpc-message: Hay que mandar al menos un producto
```

gRPC devuelve los hallazgos tal cual los da el motor (una entrada por unidad), a diferencia del
resumen de SOAP. Los montos viajan como string decimal invariante (`"549.96"`): protobuf no tiene
`decimal` y un `double` pierde centavos.

### gRPC: WatchStock

`dotnet run --project tools/VentaGamer.B2BClient -- watch 45` y, mientras escucha, el usuario
demo `cliente` compra un Ryzen 5 5600 (`POST /api/v1/orders/checkout`) y cancela el pedido
(`PATCH /api/v1/orders/{id}/status` con `{"status":"Cancelled"}`):

```text
== WatchStock (45s). Hace un checkout o cancela un pedido para ver cambios...
  19:56:02Z producto 21 -> stock 20
  19:56:06Z producto 21 -> stock 21
```

Camino del evento: el checkout escribe `stock.changed.v1` en el **outbox** dentro de la misma
transacción → `OutboxDispatcher` → `StockBroadcastHandler` → `IRealtimeNotifier`. El notificador
registrado es `StockFeedRealtimeNotifier`, que decora al de SignalR: el catálogo del navegador
recibe `stockChanged` igual que antes y además se publica en `StockFeed`, que reparte a un
`Channel` acotado por suscriptor (si un cliente no lee, se descartan sus mensajes más viejos en
vez de frenar al outbox). Es por proceso, como SignalR sin backplane: con varias réplicas habría
que colgar `WatchStock` del exchange de RabbitMQ.

## Archivos

* `backend/src/VentaGamer.Api/Integration/Soap/` — contrato `ICatalogoB2B` + DataContracts y
  `CatalogoB2BService`.
* `backend/src/VentaGamer.Api/Protos/compatibility.proto` y
  `Integration/Grpc/CompatibilityGrpcService.cs`.
* `backend/src/VentaGamer.Api/Integration/StockFeed.cs` — difusor del stream + decorador.
* `backend/src/VentaGamer.Api/Integration/IntegrationSetup.cs` — DI, Kestrel y mapeo de endpoints.
* `backend/tools/VentaGamer.B2BClient/` — cliente de ejemplo.
