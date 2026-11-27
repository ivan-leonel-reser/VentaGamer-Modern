# Rendimiento y programación paralela (Unidad 7)

Este documento cubre tres temas:

- el optimizador exacto de armados (`BuildOptimizer`);
- cómo se reparte su trabajo entre núcleos;
- las mediciones de speedup leídas con las leyes de Amdahl y Karp–Flatt.

Al final está la prueba de carga de la API.

## 1. El problema

El armador de PC por presupuesto tiene dos motores:

| Motor | Estrategia | Garantía |
|---|---|---|
| `BuildPlanner` (greedy con reparación) | Decide componente por componente en orden fijo y nunca vuelve atrás. | Rápido (microsegundos), pero puede quedar lejos del óptimo. |
| `BuildOptimizer` (branch and bound) | Recorre el árbol de combinaciones compatibles y poda lo que no puede ganar. | Encuentra las *k* mejores combinaciones según la función objetivo, salvo que corte por tamaño. |

**Función objetivo.** Se maximiza `Σ share_t · ln(precio_t)` sujeto a `Σ precio ≤ presupuesto`.

- `share_t` es el porcentaje del presupuesto que el caso de uso asigna al tipo de componente *t* (ver `BudgetProfiles`).
- Con utilidad logarítmica, el óptimo continuo reparte la plata exactamente en proporción a `share_t` (por Lagrange: `share_t / p_t = λ`).
- Es decir: persigue lo mismo que el greedy, pero sin decisiones miopes.
- El cooler no suma utilidad: es un costo que habilita al CPU.

**Poda.** Una rama se descarta si se cumple cualquiera de estas dos condiciones:

1. el costo parcial más el piso de lo que falta supera el presupuesto;
2. la utilidad parcial más una cota optimista de lo que falta queda por debajo de la *k*-ésima mejor solución encontrada.

**Resultado observado con 1.200 USD.** `POST /api/compatibility/optimize` devuelve la utilidad del greedy medida con la misma función:

| Caso de uso | Greedy | Óptimo | Mejora |
|---|---|---|---|
| gaming1080 | 5,068 | 5,068 | 0 % (el greedy ya era óptimo) |
| oficina | 5,101 | 5,107 | +0,12 % |
| edición | 3,812 | 5,166 | **+35,5 %** |

En edición, el greedy elige primero un CPU con gráficos integrados y, por la regla R14, deja de comprar GPU. La búsqueda exacta encuentra que conviene un CPU sin iGPU (serie KF) más una GPU dedicada. Es el ejemplo clásico de una decisión temprana miope.

## 2. Descomposición en paralelo

```
                 raíz
        ┌─────────┼─────────┐            nivel 1: ancla (GPU en gaming, CPU en oficina/edición)
      GPU₁      GPU₂  …   GPUₙ
     ┌──┴──┐   ┌──┴──┐                   nivel 2: segundo componente
   CPU₁ CPU₂ CPU₁ CPU₃  …                ← cada nodo de este nivel es UNA unidad de trabajo
     │     │
   (DFS secuencial con poda dentro de cada unidad)
```

- **Parte secuencial.** Se arman las listas de candidatos por tipo, ordenadas de más caro a más barato, y los prefijos válidos de dos niveles (entre 20 y 90 unidades según el caso). La API la informa en `stats.sequentialMs`.
- **Parte paralela.** `Parallel.ForEach(unidades, MaxDegreeOfParallelism = workers)`. Cada unidad hace un DFS independiente.
- **Estado compartido mínimo.** Los workers comparten solo el top-*k* (protegido con `lock`) y su umbral (lectura con `Volatile.Read`, sin lock). Cuando un worker encuentra una buena solución, el umbral sube y los demás podan más.
- **Determinismo.** Los empates se rompen por costo y después por ids, así que el resultado paralelo es idéntico al secuencial (verificado: mismo top-3 con 1 y 14 workers).
- **Trabajo especulativo.** El número de nodos visitados cambia según el orden en que los workers encuentran soluciones: un worker puede explorar una rama que, con el umbral final, se habría podado. Por eso la columna "nodos" de las tablas varía.

## 3. Mediciones

Para reproducirlas:

```bash
cd backend
dotnet run -c Release --project benchmarks/VentaGamer.Benchmarks -- amdahl 2 5   # tabla rápida (Stopwatch, mediana)
dotnet run -c Release --project benchmarks/VentaGamer.Benchmarks -- --filter '*' # BenchmarkDotNet completo
```

- **Escenario:** gaming1440, 1.800 USD, top-3.
- **Catálogo escalado ×2:** 170 componentes, cada uno clonado con precio ±3,5 %. Con el catálogo real de 85 la búsqueda dura unos 20 ms y el overhead de repartir el trabajo tapa la ganancia.
- **Máquina:** Apple Silicon con 14 núcleos lógicos (10 de rendimiento y 4 de eficiencia), .NET 10.

### 3.1 Con Workstation GC (el default de una app de consola)

| Workers | Mediana (ms) | Speedup | Eficiencia | Karp–Flatt *e* |
|---:|---:|---:|---:|---:|
| 1 | 227,0 | 1,00 | 100 % | — |
| 2 | 166,8 | 1,36 | 68 % | 0,470 |
| 4 | 77,6 | 2,93 | 73 % | 0,122 |
| 8 | 67,5 | 3,36 | 42 % | 0,197 |
| 14 | 73,8 | 3,07 | 22 % | 0,273 |

### 3.2 Con Server GC (lo que usa la API: `Microsoft.NET.Sdk.Web` lo activa por defecto)

| Workers | Mediana (ms) | Speedup | Eficiencia | Karp–Flatt *e* |
|---:|---:|---:|---:|---:|
| 1 | 213,3 | 1,00 | 100 % | — |
| 2 | 138,1 | 1,54 | 77 % | 0,295 |
| 4 | 69,4 | 3,07 | 77 % | 0,101 |
| 8 | 52,8 | 4,04 | 50 % | 0,140 |
| 14 | 47,6 | 4,48 | 32 % | 0,163 |

## 4. Lectura con Amdahl

La ley de Amdahl acota el speedup con *n* procesadores cuando una fracción *s* del trabajo es serial:

```
S(n) = 1 / (s + (1 − s) / n)          S(∞) = 1 / s
```

La métrica de Karp–Flatt despeja la fracción serial *experimental* a partir de lo medido:

```
e = (1/S − 1/n) / (1 − 1/n)
```

- **La parte secuencial "visible" es mínima** (`sequentialMs` ≈ 0,1 ms sobre más de 200 ms, menos del 0,1 %). Con solo esa fracción, Amdahl permitiría speedups cercanos a 14.
- **El *e* medido ronda 0,10–0,16 con Server GC.** Por Amdahl, eso pone el techo en 1/0,14 ≈ 7. Por lo tanto la "fracción serial" real no está en el código: está en los recursos compartidos.
  - **Asignación de memoria.** `CompatibilityProfile.From(...)` crea objetos en cada nodo. Con Workstation GC, las recolecciones detienen a todos los hilos y el speedup se aplana en 3,4. Con Server GC (un heap por núcleo) sube a 4,5. Es el dato más didáctico del experimento: **la memoria se comporta como sección crítica**.
  - **Núcleos heterogéneos.** Del worker 11 en adelante se usan los núcleos de eficiencia, más lentos. La eficiencia cae aunque el trabajo esté bien repartido.
  - **Trabajo especulativo y desbalance.** Las unidades no pesan lo mismo: la de la GPU más cara poda mucho y la de la más barata casi nada. La partición fija de dos niveles deja a algunos workers ociosos al final.
- **Gustafson.** Con el catálogo ×3 (255 componentes) la búsqueda llega al tope de 3 millones de nodos y el speedup a 8 workers es parecido (3,4×). Cuando el problema crece, el tiempo paralelo absorbe el costo fijo: es lo que describe la ley de Gustafson.

**Mejoras posibles, de mayor a menor impacto:**

1. Perfil de compatibilidad incremental (push/pop en vez de reconstruirlo en cada nodo), para eliminar la asignación de memoria.
2. Partición dinámica (work stealing más profundo, o `Partitioner.Create` con chunks chicos) para el desbalance.
3. Limitar los workers a los núcleos de rendimiento.

**En producción.** La API limita el optimizador a 10 pedidos por minuto por IP (policy `heavy`) y a dos ejecuciones simultáneas en todo el proceso (semáforo). Así unos pocos clientes no ocupan todos los núcleos y no degradan el resto de la API: es la contracara de Amdahl en un servidor compartido.

## 5. Prueba de carga de la API

Hay dos formas de correr el mismo escenario. Un usuario virtual elige al azar entre:

| Peso | Request |
|---|---|
| 40 % | listado paginado |
| 30 % | búsqueda |
| 20 % | detalle |
| 10 % | GET condicional con `If-None-Match` (devuelve 304) |

**Con k6:** `tools/load/k6-catalogo.js`. Tiene rampa de 0 a 50 usuarios y umbrales p95 por tipo de request: si no se cumplen, k6 sale con error.

**Con C#, sin instalar nada:**

```bash
RateLimit__GlobalPermitPerMinute=1000000 dotnet run --project backend/src/VentaGamer.Api   # relaja el limitador global
dotnet run -c Release --project backend/benchmarks/VentaGamer.Benchmarks -- load http://localhost:5050 20 32
```

Medición local (API en Development, SQL Server en Docker con Rosetta, 32 usuarios virtuales, 20 s):

| Requests | RPS | p50 | p95 | p99 | Errores | 304 |
|---:|---:|---:|---:|---:|---:|---:|
| 128.660 | 6.432 | 4,6 ms | 9,0 ms | 12,2 ms | 0 | 12.935 |

Las 12.935 respuestas 304 salen del `[ConditionalGet]`: el ETag ahorra el cuerpo en el 10 % de los requests del escenario. El criterio de aceptación de la carpeta técnica (G05, requisitos de desempeño) es p95 < 300 ms en el listado con 50 usuarios: se cumple con mucho margen.
