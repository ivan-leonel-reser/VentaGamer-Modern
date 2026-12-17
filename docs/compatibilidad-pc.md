# Especificación — Catálogo de componentes de PC y motor de compatibilidad

**Objetivo:** que VentaGamer deje de ser un catálogo genérico y pase a ser una tienda de componentes con inteligencia de armado. Dos consumidores de la misma lógica:

1. **Carrito / catálogo:** al agregar una RAM DDR4, el sistema recomienda motherboards que la aceptan, un CPU compatible con ese socket, fuente con watts suficientes, etc.
2. **Chatbot IA (GG):** ante "tengo un Ryzen 5 5600 y $600.000, ¿qué me llevo?" el bot arma una build completa y compatible, respetando presupuesto.

Ambos usan **el mismo motor** (`ICompatibilityService`). El bot no reimplementa reglas: llama a las mismas tools.

---

## 1. Modelo de datos

### 1.1 `ComponentType` (enum)

```
Cpu, Motherboard, Ram, Gpu, Storage, PowerSupply, Case, Cooler, Monitor, Peripheral
```

`Monitor` y `Peripheral` no participan de las reglas de compatibilidad (no bloquean un armado), pero sí del presupuesto y de las recomendaciones de "completá tu setup".

### 1.2 Entidad `ProductSpec` (1:1 con `Product`)

Un solo registro por producto, con campos nullable según el tipo. Se eligió tabla tipada en vez de JSON porque el motor necesita filtrar con LINQ traducible a SQL (`WHERE Socket = 'AM5' AND MemoryType = 'DDR5'`), y porque un TP de arquitectura se defiende mejor con un esquema explícito.

| Campo | Tipo | Aplica a | Notas |
|---|---|---|---|
| `ProductId` | int (PK, FK) | todos | 1:1 con Product |
| `ComponentType` | enum → string | todos | discriminador |
| `Brand` | string(40) | todos | AMD, Intel, NVIDIA, Corsair… |
| `Model` | string(80) | todos | para matching del bot |
| `Socket` | string(20)? | Cpu, Motherboard, Cooler | AM4, AM5, LGA1700, LGA1851 |
| `MemoryType` | string(10)? | Cpu, Motherboard, Ram | DDR4, DDR5 |
| `MemorySpeedMhz` | int? | Ram, Motherboard | Motherboard = máxima soportada |
| `MemoryCapacityGb` | int? | Ram | capacidad total del kit |
| `MemoryModules` | int? | Ram | 1, 2, 4 (kit 2x16 → 2) |
| `MemorySlots` | int? | Motherboard | 2 o 4 |
| `MaxMemoryGb` | int? | Motherboard | tope soportado |
| `FormFactor` | string(20)? | Motherboard, PowerSupply | ATX, MicroATX, MiniITX / ATX, SFX |
| `SupportedFormFactors` | string(60)? | Case | CSV: "ATX,MicroATX,MiniITX" |
| `Chipset` | string(20)? | Motherboard, Gpu | B550, X670E / AD104 |
| `TdpWatts` | int? | Cpu, Gpu | consumo declarado |
| `RecommendedPsuWatts` | int? | Gpu | recomendación del fabricante |
| `HasIntegratedGraphics` | bool? | Cpu | define si la GPU es opcional |
| `Cores` / `Threads` | int? | Cpu | informativo |
| `BoostClockGhz` | decimal(4,2)? | Cpu, Gpu | informativo |
| `VramGb` | int? | Gpu | |
| `LengthMm` | int? | Gpu | para el check contra el gabinete |
| `HeightMm` | int? | Cooler | para el check contra el gabinete |
| `MaxGpuLengthMm` | int? | Case | |
| `MaxCoolerHeightMm` | int? | Case | |
| `PowerWatts` | int? | PowerSupply | |
| `EfficiencyRating` | string(20)? | PowerSupply | 80+ Bronze/Gold/Platinum |
| `StorageInterface` | string(20)? | Storage, Motherboard | NVMe, SATA / M.2 slots del mother |
| `StorageCapacityGb` | int? | Storage | |
| `M2Slots` | int? | Motherboard | |
| `SataPorts` | int? | Motherboard | |
| `CoolerTdpRating` | int? | Cooler | TDP máximo que disipa |
| `SupportedSockets` | string(80)? | Cooler | CSV: "AM4,AM5,LGA1700" |
| `PcieVersion` | string(10)? | Gpu, Motherboard | 4.0, 5.0 |
| `RequiresCooler` | bool? | Cpu | false si viene con cooler stock |

**Índices:** `(ComponentType)`, `(ComponentType, Socket)`, `(ComponentType, MemoryType)`. Son los tres filtros que el motor usa en caliente.

### 1.3 Relación con `Product`

`Product` no cambia su contrato público. `ProductSpec` es opcional: un producto sin spec (una remera, un gift card) sigue funcionando como hoy. La navegación es `Product.Spec` con `HasOne().WithOne().OnDelete(Cascade)`.

---

## 2. Reglas de compatibilidad

Cada regla devuelve `Compatible | Incompatible | Advertencia`, con un mensaje en castellano apto para mostrarle al usuario y para que el LLM lo cite.

| # | Regla | Severidad si falla |
|---|---|---|
| R1 | `Cpu.Socket == Motherboard.Socket` | Incompatible |
| R2 | `Ram.MemoryType == Motherboard.MemoryType` | Incompatible |
| R3 | `Cpu.MemoryType == Ram.MemoryType` | Incompatible |
| R4 | `Ram.MemoryModules <= Motherboard.MemorySlots` | Incompatible |
| R5 | `Ram.MemoryCapacityGb <= Motherboard.MaxMemoryGb` | Incompatible |
| R6 | `Motherboard.FormFactor ∈ Case.SupportedFormFactors` | Incompatible |
| R7 | `Gpu.LengthMm <= Case.MaxGpuLengthMm` | Incompatible |
| R8 | `Cooler.HeightMm <= Case.MaxCoolerHeightMm` | Incompatible |
| R9 | `Cpu.Socket ∈ Cooler.SupportedSockets` | Incompatible |
| R10 | `Cooler.CoolerTdpRating >= Cpu.TdpWatts` | Advertencia |
| R11 | `Psu.PowerWatts >= consumoEstimado * 1.25` | Advertencia si queda entre 1.0x y 1.25x; Incompatible si es menor al consumo |
| R12 | `Storage.NVMe` requiere `Motherboard.M2Slots >= 1` | Incompatible |
| R13 | `Ram.MemorySpeedMhz > Motherboard.MemorySpeedMhz` | Advertencia ("va a funcionar a X MHz") |
| R14 | CPU sin `HasIntegratedGraphics` y build sin GPU | Advertencia ("no vas a tener video") |
| R15 | `Cpu.RequiresCooler` y build sin cooler | Advertencia |
| R16 | Holgura dimensional < 15 mm (GPU vs gabinete, cooler vs gabinete) o fuente con < 80 W de margen | Advertencia |

**Consumo estimado (R11):** `CPU.TdpWatts + GPU.TdpWatts + 75W` (placa, RAM, discos, ventiladores). Si la GPU declara `RecommendedPsuWatts`, se toma el mayor entre ese valor y el cálculo.

### 2.1 Compatibilidad por pares vs build completa

- **`CheckPair(a, b)`** — evalúa solo las reglas donde intervienen esos dos tipos. Es lo que usa el carrito al agregar un ítem.
- **`CheckBuild(productIds[])`** — evalúa todas las reglas aplicables + detecta faltantes (`MissingTypes`). Es lo que usa el bot y la pantalla de "armá tu PC".

### 2.2 Resolución acumulativa de restricciones (el corazón del motor)

Filtrar candidatos por una sola regla no alcanza. El motor construye un **perfil de restricciones** a partir de *todo* lo que hay en el carrito y lo aplica con AND. Cada ítem agregado estrecha el universo de lo que sigue siendo válido.

Ejemplo de por qué importa: con un **i5-13600KF (LGA1700)** y una **RAM DDR5** en el carrito, un filtro que solo mirara el socket ofrecería 4 motherboards LGA1700 — dos de ellas DDR4, que **no sirven**. El perfil acumulado (`socket=LGA1700 AND memoryType=DDR5`) deja exactamente 2: la B760 TOMAHAWK y la Z790-A. Si la RAM fuera DDR4, deja las otras 2 y ninguna DDR5.

El perfil acumula: `socket`, `memoryType`, `formFactor` de la placa, form factors que admite el gabinete, tope y piso de largo de GPU, tope y piso de altura de cooler, watts mínimos de fuente, y si se necesita un slot M.2 libre.

**Caso especial — CPU Intel con soporte dual:** un i5-12400F declara `MemoryType = "DDR4,DDR5"`. Ese CPU **no fija** el tipo de memoria en el perfil (lo define la placa que se elija); solo restringe cuando el valor es único. Por eso la comparación es por pertenencia (`Ram.MemoryType ∈ Cpu.MemoryType`), nunca por igualdad.

### 2.3 Las restricciones dimensionales son bidireccionales

Toda restricción de tamaño vale en los dos sentidos, y omitir el sentido inverso es un error silencioso:

- Un **gabinete** en el carrito impone un techo al largo de GPU y a la altura del cooler.
- Una **GPU** en el carrito impone un piso a `Case.MaxGpuLengthMm`. Sin esta mitad, con una RTX 4090 (358 mm) elegida el sistema seguiría ofreciendo gabinetes de 315 mm donde no entra.
- Un **cooler** en el carrito impone un piso a `Case.MaxCoolerHeightMm`.
- Una **fuente** ya elegida limita qué GPUs se pueden sugerir (no solo al revés).

Lo mismo aplica al detectar conflictos entre ítems **ya presentes**: si el carrito tiene NR200P (330 mm) + RTX 4090 (358 mm), el motor lo reporta como conflicto activo aunque el usuario esté pidiendo recomendaciones de otro tipo de componente.

### 2.4 Advertencias de holgura (R16)

Que algo entre no significa que entre bien. Cuando el margen es menor a 15 mm, el candidato se ofrece igual pero con un aviso explícito: *"la placa de video entra por 2 mm"*. Un armador experimentado sabe que 2 mm de margen implica pelear con los cables de alimentación; el sistema no debe ocultarlo ni tampoco bloquear la venta. Mismo criterio para una fuente con menos de 80 W de margen sobre el consumo estimado, y para una RAM más rápida de lo que la placa soporta (*"va a funcionar a 5333 MHz, no a 6000"*).

---

### 2.5 Cantidades, "uno por PC" y reglas en sentido candidato (etapa 13)

- **Las unidades cuentan.** En `POST /api/compatibility/check` y en `context=` de los candidatos,
  repetir un id es otra unidad: `[43, 43]` son dos kits de RAM (4 módulos, 32 GB) y `[71, 72]` dos
  NVMe. Antes se deduplicaba y R4/R5/R12 no veían las cantidades. Tope: 40 unidades por armado.
- **Uno por PC manda el primero.** Para CPU, placa, gabinete, fuente y cooler, el perfil toma el
  primer ítem, igual que `CompatibilityRules.Evaluate` (antes el perfil tomaba el último y el filtro
  y el veredicto podían contradecirse). Un segundo ítem con otro socket/memoria igual se informa
  como conflicto.
- **Multi-GPU:** el consumo suma el TDP de todas las GPUs; la fuente sugerida y la GPU candidata con
  fuente elegida usan esa suma.
- **R4/R5/R12 también filtran candidatos:** una RAM no se ofrece si no quedan slots o se pasa del
  máximo de la placa; una placa no se ofrece si no aloja la RAM ya elegida o no tiene un M.2 por
  cada NVMe; un NVMe no se ofrece si no queda slot M.2 libre.
- **El cooler restringe al CPU (bidireccional R9/R10):** con un cooler elegido solo se ofrecen CPUs
  y placas de un socket que el cooler soporte y CPUs cuyo TDP no supere su disipación. Con una
  fuente elegida, el CPU candidato también tiene que entrar en el presupuesto de watts.
- **Productos dados de baja:** no se cargan en ningún armado (el check es anónimo).

## 3. Recomendaciones

### 3.1 Al agregar al carrito

Endpoint: `GET /api/compatibility/recommendations?productId={id}&budget={opcional}`

Algoritmo:
1. Determinar el `ComponentType` del producto agregado y lo que ya hay en el carrito.
2. Calcular los **tipos faltantes** para una build funcional (Cpu, Motherboard, Ram, Storage, PowerSupply, Case; GPU solo si el CPU no tiene gráficos integrados; Cooler solo si el CPU lo requiere).
3. Para cada tipo faltante, buscar candidatos que pasen **todas** las reglas contra lo que ya está en el carrito, con `Stock > 0` e `IsActive`.
4. Ordenar por afinidad: mismo rango de precio que lo ya elegido (evitar recomendar una placa de $900 para una RAM de $60), luego por stock y precio.
5. Devolver hasta 3 por tipo, priorizando el tipo "más urgente": el que sin él nada funciona (para una RAM → motherboard primero, después CPU).

**Ejemplo del pedido original:** agrego "Corsair Vengeance LPX 16GB DDR4 3200" → tipo `Ram`, `MemoryType=DDR4`, `MemoryModules=2`.
→ Motherboards con `MemoryType=DDR4 AND MemorySlots>=2 AND MaxMemoryGb>=16` → B550/B450 (AM4) y B660 DDR4 (LGA1700).
→ Como el mother todavía no está elegido, los CPU sugeridos son los de los sockets de esas placas (AM4 y LGA1700), nunca un Ryzen 7600 (AM5/DDR5).
→ Cuando el usuario elige un B550, el socket queda fijado en AM4 y las sugerencias de CPU se restringen a AM4.

### 3.2 Build por presupuesto (el caso del chatbot)

Endpoint: `POST /api/compatibility/build` con `{ budget, useCase, ownedProductIds[], preferredBrand? }`

`useCase`: `gaming1080`, `gaming1440`, `gaming4k`, `oficina`, `streaming`, `edicion`.

Algoritmo de asignación (greedy con reparación):
1. Repartir el presupuesto por porcentajes según `useCase`. Para `gaming1080`: GPU 32%, CPU 20%, Motherboard 12%, RAM 9%, Storage 9%, PSU 8%, Case 6%, Cooler 4%.
2. Elegir primero el componente **ancla** (GPU en gaming, CPU en oficina/edición) dentro de su franja.
3. Elegir CPU compatible con el presupuesto restante; fijar socket y tipo de memoria.
4. Elegir motherboard que satisfaga socket + tipo de RAM; luego RAM, storage, PSU (con el cálculo de R11), gabinete (que entre la GPU) y cooler.
5. Si un paso se queda sin candidatos en su franja, **reparar**: liberar presupuesto bajando de gama el componente con mayor sobrante relativo y reintentar (máximo 3 iteraciones).
6. Lo que el usuario ya tiene (`ownedProductIds`) no se compra: se usa como restricción fija.

Devuelve la build, el total, cuánto sobra del presupuesto, las advertencias activas y una explicación corta por elección ("elegí la B550 porque tu RAM es DDR4 y el 5600 es AM4").

---

## 4. Integración con el chatbot

Tools nuevas para `AiToolRegistry`, todas con permiso `products.read`:

| Tool | Para qué |
|---|---|
| `armar_pc` | build por presupuesto + caso de uso. Envuelve `POST /compatibility/build`. |
| `verificar_compatibilidad` | recibe una lista de productos/nombres y devuelve el veredicto con las reglas que fallan. |
| `buscar_compatibles` | "¿qué placa le va a mi 5600?" → candidatos de un tipo compatibles con lo que el usuario declara tener. |
| `explicar_componente` | glosario en criollo: qué es el socket, DDR4 vs DDR5, por qué importa el TDP. |

**Resolución de lo que el usuario "tiene":** el usuario escribe en lenguaje natural ("tengo un ryzen 5 5600 y una fuente de 650"). La tool hace matching contra `ProductSpec.Brand + Model` con búsqueda tolerante (normalización sin acentos/mayúsculas + `LIKE`). Si no encuentra el producto exacto en el catálogo, igual puede razonar con las specs declaradas (un 5600 es AM4/DDR4/65W aunque no esté en stock).

**Regla de oro para el prompt del sistema:** el bot NO inventa compatibilidades. Si va a afirmar que dos cosas encajan, tiene que haber llamado a `verificar_compatibilidad` o `armar_pc`. Las specs del catálogo son la única fuente de verdad.

---

## 5. UI

- **Catálogo:** filtro por tipo de componente y chips con las specs clave en la card (socket, DDR, VRAM).
- **Carrito:** panel "Completá tu build" con los tipos faltantes y hasta 3 sugerencias por tipo, cada una con el motivo ("compatible con tu DDR4 3200"). Banner de advertencia si el motor detecta un conflicto entre lo que ya hay en el carrito.
- **Nueva pantalla `/build`:** armador guiado paso a paso (CPU → mother → RAM → …) donde cada paso solo muestra lo compatible con lo ya elegido, con barra de progreso y consumo estimado en vivo.
- **Detalle de producto:** pestaña "Compatibilidad" con las specs completas en tabla.

---

## 6. Endpoints

```
GET  /api/compatibility/recommendations?productId=&budget=   público
POST /api/compatibility/check          público   (body: productIds[])
POST /api/compatibility/build          público   (body: budget, useCase, ownedProductIds[])
GET  /api/products/{id}/spec           público
GET  /api/products/compatible-with/{id}?type=Motherboard    público
```

Todos públicos: son consultas de catálogo, no exponen datos de usuario. Quedan bajo el rate limit global.
