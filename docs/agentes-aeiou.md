# Agentes inteligentes en VentaGamer (Unidad 6)

Este documento analiza los tres sistemas de agentes de VentaGamer con las herramientas de la Unidad 6 de Metodologías y Desarrollos Web:

1. el **agente vigía**, que es reactivo (`WatcherAgent`);
2. el **asistente con tools**, que pide confirmación humana antes de escribir (`AiChatService` + `ProponerAgregarCarritoTool` + `AiActionService`);
3. el **sistema multiagente FIPA Contract Net**, que arma una PC negociando entre un comprador y un vendedor por marca (`Agents/ContractNet/`, `POST /api/compatibility/negotiate`).

Para cada sistema se aplica:

- el modelo **AEIOU** de Demazeau (Agentes, Entorno, Interacciones, Organización, Usuario), que pide el RA5 de la unidad;
- la **clasificación de Nwana**, según la traducción de Qusay Mahmoud de la clase C13 (autonomía, cooperación y aprendizaje: agentes de interfaz, colaborativos, de información, reactivos, híbridos y móviles);
- las **propiedades** de agente de la misma clase (reactividad, proactividad, autonomía y sociabilidad).

El programa de la unidad promete "arquitecturas multiagente, FIPA, comunicación entre agentes". El material de lectura no cubre FIPA-ACL ni Contract Net. Para esa parte se usaron directamente las especificaciones de FIPA:

- SC00061 (*ACL Message Structure*);
- SC00037 (*Communicative Act Library*);
- SC00029 (*Contract Net Interaction Protocol*);
- el trabajo original de R. G. Smith (1980) sobre Contract Net.

## 1. Agente y objeto

La clase C13 define al agente como un programa que **actúa en nombre de otro** con **autonomía**: decide cuándo y cómo actuar, en lugar de ejecutar lo que le invocan. La diferencia con un objeto se ve en el código:

- **Objeto.** `BuildPlanner.Plan(...)` es una función: quien la llama decide todo y recibe un resultado.
- **Agente.** Un `SellerAgent` recibe un mensaje en su buzón y **decide** si contesta con una propuesta o con un rechazo (`refuse`) y por qué. Nadie puede "llamarle un método" para obligarlo a vender. El comprador solo puede mandarle un `cfp` y esperar hasta el `reply-by`.

## 2. Los tres sistemas en una tabla

| | Agente vigía | Asistente con tools | Contract Net |
|---|---|---|---|
| Código | `Infrastructure/Agents/WatcherAgent.cs` | `Infrastructure/Ai/AiChatService.cs`, `Ai/Tools/*`, `Ai/AiActionService.cs` | `Infrastructure/Agents/ContractNet/*` |
| Disparador | Eventos `price.changed.v1` / `stock.changed.v1` del outbox | Mensaje del usuario en el chat | `POST /api/compatibility/negotiate` |
| Decide | Si corresponde avisar (baja de precio, vuelta de stock, precio objetivo) | Qué tool usar y qué responder; para escribir, **propone** | Qué producto ofrece cada vendedor y a quién le adjudica el comprador |
| Actúa | Crea un aviso y lo empuja por `/hubs/live` | Lee el catálogo y los pedidos; deja una acción pendiente que el usuario confirma | Arma la build: el resultado es un `BuildResultDto` y el transcript ACL |
| Cantidad de agentes | 1 | 1 (el LLM + tools) | 1 comprador + 26 vendedores (uno por marca del catálogo) |

## 3. Análisis AEIOU

### 3.1 Agente vigía (reactivo)

| Dimensión | Análisis |
|---|---|
| **A**gente | `WatcherAgent`. Su estado interno es mínimo: por cada ítem de la lista de deseos recuerda `LastSeenPrice` y `WasOutOfStock`. Con eso detecta *cambios*, así que reprocesar un evento no duplica avisos. No tiene metas ni planes: aplica reglas condición → acción. |
| **E**ntorno | El catálogo de productos. No lo consulta en bucle: lo **percibe** por los eventos del outbox transaccional, entregados al menos una vez por el `OutboxDispatcher`. El entorno es dinámico (precios y stock cambian), accesible solo en parte (ve el evento, no el catálogo entero) y discreto. |
| **I**nteracciones | Con el usuario, de forma unidireccional, por avisos: queda en la bandeja y sale un push `notification` por SignalR. No conversa con otros agentes. |
| **O**rganización | Es uno de varios consumidores del bus de eventos (stock en vivo, avisos, RabbitMQ opcional), sin coordinación central entre ellos. Es una organización plana por suscripción. |
| **U**suario | Define las reglas: avisar si baja el precio, si vuelve el stock o si llega a un precio objetivo. El agente actúa en su nombre mientras el usuario no está mirando. |

### 3.2 Asistente con tools y confirmación humana

| Dimensión | Análisis |
|---|---|
| **A**gente | El LLM (Ollama) dentro de un bucle de tool-calling con un máximo de rondas (`MaxToolRounds`). Es el componente **deliberativo**: interpreta lenguaje natural, elige tools y redacta. No razona la compatibilidad por su cuenta: las tools `armar_pc`, `verificar_compatibilidad` y `buscar_compatibles` envuelven el mismo motor. |
| **E**ntorno | El catálogo, el carrito y los pedidos del usuario, accesibles **solo a través de tools**. Cada tool chequea permisos y nunca le devuelve `ex.Message` al modelo. Es un entorno mediado: el agente no ve la base de datos. |
| **I**nteracciones | Con el usuario, en diálogo. La única tool de escritura (`proponer_agregar_al_carrito`) **no escribe**: crea un `AiPendingAction` que vence a los 10 minutos y se lo muestra al usuario por SignalR (`aiActionProposed`). El usuario confirma o rechaza con `/api/ai/actions`. |
| **O**rganización | Un solo agente con un humano en el lazo (*human-in-the-loop*). La autoridad para modificar el estado la tiene el usuario, no el agente. |
| **U**suario | Es el centro: pregunta, delega búsquedas y conserva la última palabra en todo lo que escribe. Esto defiende contra *prompt injection* y alucinaciones. |

### 3.3 Sistema multiagente Contract Net

| Dimensión | Análisis |
|---|---|
| **A**gentes | **`BuyerAgent`** (`comprador`) es el iniciador y representa al usuario. Es proactivo: tiene una meta (un armado completo y compatible dentro del presupuesto) y la persigue paso a paso. **`SellerAgent`** (`vendedor-amd`, `vendedor-corsair`, ...) es un participante por marca del catálogo, con autonomía sobre su stock: decide qué ofrecer o si rechaza el pedido. Cada agente corre su propio loop en una `Task` y tiene su buzón (`System.Threading.Channels`). |
| **E**ntorno | El catálogo de componentes con stock. Cada vendedor ve **solo sus productos**. El registro público de fichas técnicas (specs por id) es compartido: permite entender el contexto de un CFP ("ya elegí la placa 24 y la RAM 35"). El comprador ve la lista pública de precios mínimos, que usa para reservar plata para los pasos que faltan. |
| **I**nteracciones | Mensajes FIPA-ACL con el protocolo `fipa-contract-net`, lenguaje `json` y ontología `ventagamer-pc-v1`. Se usan los actos `cfp`, `propose`, `refuse`, `accept-proposal`, `reject-proposal`, `inform-done`, `failure` y `not-understood`. Los agentes no comparten objetos: el contenido viaja serializado. |
| **O**rganización | Mercado con un **Directory Facilitator** (DF, páginas amarillas FIPA): cada vendedor registra los servicios que ofrece (`sell:Gpu`, `sell:Ram`, ...) y el comprador le pregunta al DF a quién mandarle cada CFP. Los roles son iniciador y participantes, la relación es contractual y no hay jerarquía entre vendedores. |
| **U**suario | Fija la meta y las restricciones (presupuesto, caso de uso, componentes propios y marca preferida) y recibe el armado **junto con la explicación de cómo se llegó**: el transcript completo. |

## 4. Clasificación de Nwana

Nwana clasifica según tres atributos: **autonomía**, **cooperación** y **aprendizaje**. Los agentes "inteligentes" combinan los tres.

| Sistema | Autonomía | Cooperación | Aprendizaje | Tipo en la clasificación |
|---|---|---|---|---|
| Vigía | Alta dentro de su regla: actúa sin que nadie se lo pida | No | No | **Reactivo**: estímulo → respuesta sobre datos crudos del entorno, sin modelo simbólico ni planificación. |
| Asistente | Acotada a propósito: puede leer libremente, pero para escribir necesita la confirmación del usuario | Con el usuario, no con otros agentes | No (no hay ajuste por *feedback*) | **De interfaz** (Maes: asiste al usuario en su tarea) y **de información** (busca y resume datos del catálogo y los pedidos). Es un híbrido de esas dos categorías, sin el componente de aprendizaje que Maes considera central. |
| Contract Net | Alta: cada vendedor decide su oferta y el comprador decide la adjudicación, sin coordinador central | **Sí**: el sistema existe para cooperar mediante un protocolo | No | **Colaborativo** (sistema multiagente, en la línea de la inteligencia artificial distribuida). El comprador es además **híbrido**: delibera (orden de pasos, reserva, reparación) y reacciona (`reply-by`, *timeouts*, `failure`). |

Ninguno de los tres es **móvil**: todos viven en el proceso de la API. Ver la sección 9.

## 5. Propiedades

| Propiedad | Vigía | Asistente | Contract Net |
|---|---|---|---|
| **Reactividad** (responde a cambios del entorno a tiempo) | Sí, es su razón de ser | Responde al usuario | Vendedores: contestan cada CFP. Comprador: reacciona a *timeouts* y a propuestas tardías. |
| **Proactividad** (toma la iniciativa por una meta) | Baja: avisa por iniciativa propia, pero sin metas | Media: encadena tools para responder | **Alta** en el comprador: descompone la meta en pasos, reserva presupuesto y repara si un paso falla. |
| **Autonomía** | Sí, sin intervención humana | Restringida por diseño (*human-in-the-loop*) | Sí: nadie le dicta al vendedor qué ofrecer |
| **Sociabilidad** (se comunica con otros agentes) | No | Con humanos | **Sí**: lenguaje común (ACL), ontología compartida y protocolo |

## 6. FIPA-ACL en el código

`AclMessage` modela los campos de FIPA SC00061 que usa el protocolo:

| Campo FIPA | En `AclMessage` | Uso |
|---|---|---|
| `performative` | `Performative` (enum; en el JSON va como `cfp`, `accept-proposal`, ...) | El acto comunicativo |
| `sender` / `receiver` | `Sender`, `Receivers` | Nombres de agente, no referencias |
| `conversation-id` | `ConversationId` = `cn-<iteración>-<tipo>` | Una conversación por paso del armado |
| `reply-with` / `in-reply-to` | `ReplyWith`, `InReplyTo` | Enlazan cada respuesta con el mensaje al que contesta: `cn-1-gpu/cfp` → `cn-1-gpu/vendedor-amd` → `cn-1-gpu/accept` |
| `reply-by` | `ReplyBy` (300 ms) | Plazo del CFP; quien no contesta cuenta como *timeout* |
| `protocol` | `fipa-contract-net` | |
| `language` | `json` | El contenido es JSON, no FIPA-SL |
| `ontology` | `ventagamer-pc-v1` | El vocabulario del motor de compatibilidad (`PcOntology.cs`) |
| `content` | `JsonElement` | Se decodifica con los records de la ontología (`CfpContent`, `ProposeContent`, ...) |

La plataforma (`AgentPlatform`) estampa dos campos al enviar, bajo un lock:

- `Seq`, un número de orden total;
- `AtMs`, los milisegundos desde que arrancó la sesión.

El orden del transcript es, entonces, el orden real de envío. Un vendedor que recibe un mensaje en otra ontología, otro lenguaje o con un contenido que no entiende responde `not-understood`, como pide FIPA.

## 7. El protocolo Contract Net

Para cada paso del armado, el comprador ejecuta una ronda de Contract Net. Usa el mismo orden y la misma elegibilidad que `BuildPlanner`:

- el componente ancla va primero;
- el cooler solo entra si el CPU lo requiere (R15);
- la GPU solo entra si el CPU no tiene gráficos integrados, salvo que sea el ancla (R14).

```mermaid
sequenceDiagram
    autonumber
    participant B as comprador (iniciador)
    participant DF as Directory Facilitator
    participant A as vendedor-amd
    participant N as vendedor-nvidia
    participant I as vendedor-intel

    B->>DF: search("sell:Gpu")
    DF-->>B: [vendedor-amd, vendedor-intel, vendedor-nvidia]
    B->>A: cfp {Gpu, franja 384 (+15%), affordable, contexto, reply-by 300 ms}
    B->>N: cfp
    B->>I: cfp
    Note over A,I: cada vendedor evalúa SU stock con CompatibilityProfile
    I-->>B: propose {Arc A750, 199.99, en-franja}
    A-->>B: propose {RX 7700 XT, 419.99, en-franja}
    N-->>B: propose {RTX 4060, 299.99, en-franja}
    Note over B: espera a todos o al reply-by,<br/>en franja gana el más caro
    B->>A: accept-proposal {RX 7700 XT}
    B->>I: reject-proposal
    B->>N: reject-proposal
    A-->>B: inform-done {reservado para el armado}
    Note over B: siguiente paso con el contexto actualizado,<br/>la GPU elegida restringe gabinete y fuente
```

**Política del vendedor** (`SellerAgent.Evaluate`), aplicada solo a su stock compatible con el contexto:

1. lo más caro dentro de la franja, cuyo techo es `min(objetivo × 1,15; lo que se puede gastar dejando la reserva)` (`en-franja`);
2. si no hay, lo más barato que deja la reserva (`fuera-de-franja`);
3. si tampoco, lo más barato que entra en lo que queda (`usa-reserva`);
4. si nada entra, `refuse`, con el motivo ("No vendo Gabinete", "No tengo Gabinete compatible con el armado", "Lo más barato compatible que tengo sale 104,99 y quedan 95,06").

**Política del comprador** (`BuyerAgent.Choose`):

- Con marca preferida, mira primero las propuestas de esa marca.
- Entre las propuestas en franja, gana la más cara. Si no hay, la más barata que deja la reserva, y después la más barata que entra.
- Los empates se resuelven por nombre de vendedor: la decisión no depende del orden de llegada.
- Al ganador le manda `accept-proposal` y espera su `inform-done`. A los demás les manda `reject-proposal` con el motivo.

**Casos de borde**:

- Si nadie propone, el comprador registra `failure` del paso. Después repara como el greedy: baja de gama al componente que más se pasó de su franja y renegocia todo, con un máximo de 3 iteraciones.
- Una propuesta que llega después del `reply-by` recibe un `reject-proposal` "fuera de término". Ningún vendedor queda con una oferta colgada.
- Esto se probó con un vendedor que tarda 500 ms. La ronda se cerró a los ~300 ms con el que sí contestó, y el motivo del ítem dice "1 vendedor(es) no contestaron a tiempo".

## 8. Transcript real

Salida de `POST /api/compatibility/negotiate` con `{"budget": 1200, "useCase": "gaming1080"}`, recortada:

- son 65 mensajes en 7 rondas, en 26 ms (la primera llamada incluye el JIT; las siguientes tardan 1–2 ms);
- de los vendedores se muestran 3 de 26;
- se omiten los campos `replyWith`.

```json
{"seq":1,"performative":"cfp","sender":"comprador","receivers":["vendedor-amd","vendedor-intel","vendedor-nvidia"],"conversationId":"cn-1-gpu","inReplyTo":null,
 "content":{"componentType":"Gpu","targetPrice":384.0,"bandMax":441.6,"affordable":847.06,"remaining":1200,"contextProductIds":[],"preferredBrand":null,"requiresIntegratedGraphics":false,"replyWithinMs":300},"atMs":13.46}
{"seq":2,"performative":"propose","sender":"vendedor-intel","receivers":["comprador"],"conversationId":"cn-1-gpu","inReplyTo":"cn-1-gpu/cfp",
 "content":{"productId":62,"title":"Intel Arc A750 8GB","brand":"Intel","price":199.99,"inBand":true,"tier":"en-franja"},"atMs":17.81}
{"seq":3,"performative":"propose","sender":"vendedor-amd","receivers":["comprador"],"conversationId":"cn-1-gpu","inReplyTo":"cn-1-gpu/cfp",
 "content":{"productId":59,"title":"XFX SPEEDSTER Radeon RX 7700 XT 12GB","brand":"AMD","price":419.99,"inBand":true,"tier":"en-franja"},"atMs":17.81}
{"seq":4,"performative":"propose","sender":"vendedor-nvidia","receivers":["comprador"],"conversationId":"cn-1-gpu","inReplyTo":"cn-1-gpu/cfp",
 "content":{"productId":52,"title":"ASUS Dual GeForce RTX 4060 8GB","brand":"NVIDIA","price":299.99,"inBand":true,"tier":"en-franja"},"atMs":17.82}
{"seq":5,"performative":"accept-proposal","sender":"comprador","receivers":["vendedor-amd"],"conversationId":"cn-1-gpu","inReplyTo":"cn-1-gpu/vendedor-amd","content":{"productId":59,"price":419.99},"atMs":20.79}
{"seq":6,"performative":"reject-proposal","sender":"comprador","receivers":["vendedor-intel"],"conversationId":"cn-1-gpu","inReplyTo":"cn-1-gpu/vendedor-intel",
 "content":{"productId":62,"reason":"Elegi XFX SPEEDSTER Radeon RX 7700 XT 12GB (419,99) de vendedor-amd"},"atMs":21.12}
{"seq":7,"performative":"reject-proposal","sender":"comprador","receivers":["vendedor-nvidia"],"conversationId":"cn-1-gpu","inReplyTo":"cn-1-gpu/vendedor-nvidia","content":{"productId":52,"reason":"..."},"atMs":21.13}
{"seq":8,"performative":"inform-done","sender":"vendedor-amd","receivers":["comprador"],"conversationId":"cn-1-gpu","inReplyTo":"cn-1-gpu/accept",
 "content":{"productId":59,"title":"XFX SPEEDSTER Radeon RX 7700 XT 12GB","price":419.99,"result":"Reservado para el armado"},"atMs":21.85}
...
{"seq":57,"performative":"cfp","sender":"comprador","receivers":["vendedor-cooler-master","vendedor-corsair","vendedor-fractal-design","vendedor-lian-li","vendedor-nzxt","vendedor-thermaltake"],"conversationId":"cn-1-case",
 "content":{"componentType":"Case","targetPrice":72.0,"bandMax":82.8,"affordable":95.06,"remaining":95.06,"contextProductIds":[59,24,35,49,77,67]},"atMs":25.77}
{"seq":59,"performative":"refuse","sender":"vendedor-corsair","inReplyTo":"cn-1-case/cfp","content":{"reason":"Lo mas barato compatible que tengo sale 104,99 y quedan 95,06"}}
{"seq":62,"performative":"propose","sender":"vendedor-nzxt","inReplyTo":"cn-1-case/cfp",
 "content":{"productId":81,"title":"NZXT H5 Flow","price":94.99,"inBand":false,"tier":"fuera-de-franja","reason":"no tengo nada en la franja: es lo mas barato compatible que deja la reserva"}}
{"seq":64,"performative":"accept-proposal","sender":"comprador","receivers":["vendedor-nzxt"],"inReplyTo":"cn-1-case/vendedor-nzxt","content":{"productId":81,"price":94.99}}
{"seq":65,"performative":"inform-done","sender":"vendedor-nzxt","inReplyTo":"cn-1-case/accept","content":{"productId":81,"title":"NZXT H5 Flow","price":94.99,"result":"Reservado para el armado"}}
```

En la ronda del gabinete, el CFP ya lleva en el contexto la placa ATX y la GPU 59, de 276 mm. Cada vendedor resuelve por su cuenta, con la ontología compartida, qué gabinetes suyos son compatibles con ese armado. Thermaltake y Cooler Master rechazan porque no tienen ninguno compatible; Corsair, Fractal y Lian Li tienen pero no les entra en lo que queda. La GPU, elegida antes, impone un piso al largo máximo que tiene que admitir el gabinete: es la restricción **bidireccional** del motor (etapa 12), resuelta de forma distribuida.

Un `failure` real aparece con `{"budget": 450, "useCase": "gaming1080"}`. En la ronda del almacenamiento quedan 17,04 y los 5 vendedores contestan `refuse`:

```json
{"seq":37,"performative":"failure","sender":"comprador","receivers":["vendedor-crucial","vendedor-kingston","vendedor-samsung","vendedor-seagate","vendedor-western-digital"],
 "conversationId":"cn-1-storage","inReplyTo":"cn-1-storage/cfp",
 "content":{"componentType":"Storage","reason":"Nadie propuso algo compatible que entre en el presupuesto","proposals":0,"refusals":5,"timeouts":0}}
```

Después el comprador baja de gama la placa, el CPU y la GPU, uno por iteración, y renegocia (`cn-2-*`, `cn-3-*`, `cn-4-*`): son 20 rondas. Aun así no le alcanza, y el armado sale incompleto con las mismas notas que el greedy.

**Verificación automática** sobre los 6 escenarios de la sección 8.1. Todo se cumple:

- todo `propose` tiene exactamente un `accept-proposal` o `reject-proposal` dirigido a su emisor, con `inReplyTo` igual a su `replyWith`;
- todo `propose` y todo `refuse` contestan a un `cfp` que los incluía como destinatarios;
- todo `inform-done` contesta a un `accept-proposal`;
- toda conversación cierra con un accept y un inform-done, o con un `failure`;
- `seq` es único y creciente.

### 8.1 Comparación con el greedy (`POST /api/compatibility/build`)

| Pedido | Negociación: total / sobra | Greedy: total | Mismo armado | Rondas | Mensajes | Faltan |
|---|---|---|---|---|---|---|
| gaming1080, 1200 | 1199,93 / 0,07 | 1199,93 | sí | 7 | 65 | — |
| oficina, 800 | 774,94 / 25,06 | 774,94 | sí | 6 | 60 | — |
| edición, 1500 | 1134,93 / 365,07 | 1134,93 | sí | 7 | 75 | — |
| gaming1080, 1200, marca Intel | 819,93 / 380,07 | 819,93 | sí | 7 | 71 | — |
| edición, 1500, marca Corsair | 1194,93 / 305,07 | 1194,93 | sí | 7 | 75 | — |
| gaming1080, 450 | 432,96 / 17,04 | 432,96 | sí | 20 | 148 | Almacenamiento, Fuente, Gabinete |

Las 6 builds negociadas, ítem por ítem, son idénticas a las del greedy, con 0 violaciones de reglas en todas. Esto es **intencional** y funciona como prueba de corrección: la política de `BuildPlanner` se repartió entre agentes sin perder nada.

- El máximo sobre todos los productos en franja es igual al máximo sobre los vendedores de su mejor oferta en franja.
- El mínimo global es igual al mínimo de los mínimos por vendedor.

Lo que cambia no es *qué* se elige, sino *cómo* se decide:

- **Decisión descentralizada.** Ningún agente ve el catálogo entero. Cada vendedor evalúa la compatibilidad solo sobre su stock, y el comprador nunca elige un producto: elige entre ofertas.
- **Explicabilidad.** Cada ítem dice quién lo ganó, en qué tramo y entre cuántas propuestas: "lo gano vendedor-nzxt (fuera-de-franja) entre 1 propuesta(s)". El transcript muestra además por qué perdió cada uno de los demás.
- **Costo.** El greedy tarda microsegundos y no manda mensajes. La negociación manda 60–150 mensajes y tarda 1–6 ms en caliente. El `reply-by` de 300 ms solo se consume si algún vendedor no contesta.
- **Marca preferida.** Con `Intel`, el comprador mira primero las ofertas de Intel. Gana la Arc A750 (199,99) y sobran 380, igual que en el greedy: la preferencia pesa más que exprimir el presupuesto.
- **Misma miopía.** En edición, el comprador elige primero un CPU con gráficos integrados (i7-14700K) y, por R14, ya no licita GPU: sobran 365. El optimizador exacto de la Unidad 7 (`docs/rendimiento-paralelo.md`) encuentra un +35,5 % de utilidad cambiando a CPU sin iGPU + GPU. El Contract Net hereda esa miopía porque adjudica paso a paso.

### 8.2 Concurrencia y determinismo

Cada vendedor procesa el CFP en su propia `Task`. Por eso, dentro de una ronda, el orden en que llegan los `propose` y `refuse` (sus `seq`) **varía entre corridas**: en 4 corridas iguales hubo 4 órdenes exactos distintos. Esto es concurrencia real, en la línea de la clase C14. Lo que no varía es todo lo demás:

- el **conjunto** de mensajes y la build: un solo resultado distinto en las 4 corridas;
- el orden de la fase de adjudicación: primero el `accept` y después los `reject` por nombre;
- el orden de los destinatarios del CFP, que el DF devuelve alfabéticos.

La decisión no depende del orden de llegada, porque el comprador espera a todos (o al `reply-by`) y desempata por nombre.

## 9. Limitaciones y trabajo futuro

**Aprendizaje (Maes).** Ninguno de los tres aprende. La clase C13 describe las cuatro formas en que un agente de interfaz aprende según Maes, y cada una tiene un lugar natural en VentaGamer:

1. **Observar e imitar al usuario.** Registrar qué builds negociadas el usuario lleva al carrito y qué componentes cambia después. Con eso el comprador ajusta el reparto del presupuesto (`BudgetProfiles`) por usuario.
2. **Feedback positivo y negativo.** Cada `confirm` o `reject` de una `AiPendingAction` del asistente, y cada aviso del vigía que se abre o se ignora, es una señal de refuerzo para decidir qué proponer y cuándo avisar.
3. **Instrucciones explícitas.** `preferredBrand` ya es una instrucción explícita. Se puede generalizar a reglas del usuario ("nunca fuentes de menos de 80+ Gold", "prefiero placas MSI").
4. **Consejo de otros agentes.** Los compradores podrían compartir una reputación de vendedores (tasa de `inform-done` contra `failure` o *timeouts*) y premiar a los confiables en el desempate.

**Negociación.** Cada vendedor hace una sola oferta y no hay contraofertas. Dos extensiones naturales:

- el *Iterated Contract Net* de FIPA (SC00030), con varias rondas de `cfp` y `propose` que permitan regatear;
- vendedores con estrategia propia (márgenes, liquidación de stock).

**Planificación.** El comprador es un greedy repartido. Una versión BDI usaría `BuildOptimizer` como deliberación: primero busca la mejor combinación y después licita *ese* plan. Así no heredaría la miopía de la sección 8.1.

**Compromiso real.** El `inform-done` dice "reservado", pero no reserva stock. Conectarlo con el checkout (reserva con vencimiento, o un evento en el outbox) volvería el contrato vinculante.

**Plataforma y movilidad.** La plataforma vive en el proceso y dura un request. No hay AMS ni transporte de mensajes entre máquinas, y ningún agente es **móvil**: no migra con su estado, como describe Mahmoud. Dos pasos posibles:

- Llevar los buzones a RabbitMQ (ya existe el perfil `messaging`) y repartir los vendedores en procesos distintos.
- Ir más lejos con un comprador móvil: viajaría al servidor de un proveedor B2B (el canal SOAP `/soap/b2b`) y negociaría ahí localmente, en vez de hacer N llamadas remotas. Es la ventaja de ancho de banda y tolerancia a fallas de la Tabla 1 de la clase. Trae los dos problemas de seguridad que señala Mahmoud: proteger al host del agente (autenticación y firmas) y proteger al agente de un host malicioso.

**Simplificaciones declaradas.**

- El contenido es JSON y no FIPA-SL.
- La ontología es implícita, en los records de `PcOntology.cs`; no hay un esquema publicado.
- El comprador conoce los precios mínimos públicos del catálogo para calcular la reserva.
- El DF es una tabla en memoria, no un agente con su propio buzón.

## 10. Cómo probarlo

```bash
curl -s -X POST http://localhost:5050/api/compatibility/negotiate \
  -H 'Content-Type: application/json' \
  -d '{"budget":1200,"useCase":"gaming1080","preferredBrand":"AMD"}' | jq '.build.summary, .rounds, (.transcript|length)'
```

La respuesta tiene esta forma:

```text
{ build: BuildResultDto,
  transcript: [{ seq, performative, sender, receivers[], conversationId, inReplyTo, content, atMs, replyWith }],
  rounds, agents: [{ name, kind, componentTypes[] }], elapsedMs }
```

- `replyWith` es un campo extra al contrato mínimo: permite enlazar cada `inReplyTo` con su mensaje.
- `kind` vale `buyer` o `seller`.
- El endpoint es público y usa la política de rate limit `heavy` (10 por minuto por IP).
