# Entregas de la materia (UAI — Metodologías y Desarrollos Web)

Cada entrega es una carpeta con `documento.json` + `secciones/*.html`. El pipeline arma el PDF con carátula, historial de revisión, índice con números de página, encabezado UAI en cada hoja y pie con número de página.

```bash
cd docs/entregas/build && npm install        # una sola vez (playwright-core + mermaid, versiones exactas)
node docs/entregas/build/build.mjs docs/entregas/tp          # desde la raíz de modernizacion/
```

Requisitos: Google Chrome instalado (se usa con `channel: 'chrome'`, no se descargan navegadores) y poppler (`pdftotext`, `pdfunite`, `pdfinfo` en `/opt/homebrew/bin`).

El PDF queda en `docs/entregas/<salida>` y **no se versiona**: la carátula lleva datos personales y el repo es público. Los DNI se leen de `docs/entregas/alumnos.local.json` (ignorado por git); sin ese archivo, la carátula sale solo con los nombres.

```json
{ "alumnos": ["Apellido, Nombre — DNI 00.000.000"] }
```

Para armar la carpeta que se entrega (zip del código + PDF + LEEME): `python3 docs/entregas/build/empaquetar.py <carpeta-destino>`.

## `documento.json`

```json
{
  "titulo": "Trabajo Práctico Grupal",
  "subtitulo": "Desarrollo web ágil de VentaGamer",
  "version": "1.0",
  "fecha": "27/11/2026",
  "salida": "TP-Grupal-Desarrollo-Web-Agil-VentaGamer.pdf",
  "toc": true,
  "historial": [
    { "fecha": "27/11/2026", "version": "1.0", "autor": "Reser, Fazzari", "descripcion": "Primera entrega" }
  ]
}
```

Campos opcionales (tienen valores por defecto en `build.mjs`): `tocNiveles` (1–3, por defecto 3: hasta qué nivel de título entra al índice), `materia`, `docente`, `alumnos` (array, carátula), `alumnosCorto` (encabezado), `anio`, `proyecto`, `logoProyecto` (ruta relativa a `docs/entregas/`).

## Contrato de los fragmentos (`secciones/NN-slug.html`)

- **Nombre**: `NN-slug.html` (`01-introduccion.html`, `02-metodologia.html`…). Se concatenan en orden alfabético.
- **Sin `<html>`, `<head>` ni `<body>`**: solo el contenido. Nada de `<style>` ni `<script>` propios.
- **`<h1>` = sección**: cada `h1` empieza página nueva. Los `h1`/`h2`/`h3` se numeran solos (1., 1.1, 1.1.1) y van al índice. No escribas el número a mano.
  - `class="no-num"`: título sin número. `class="no-toc"`: no aparece en el índice. `data-toc="Texto corto"`: texto alternativo para el índice.
  - `class="sin-salto"` en un `h1`: no fuerza página nueva.
- **Figuras** (se numeran solas, "Figura N."):
  ```html
  <figure>
    <img src="capturas/catalogo-desktop.png" alt="Catálogo en escritorio">
    <figcaption>Catálogo a 1440×900</figcaption>
  </figure>
  ```
  Las rutas de `img` son **relativas a `docs/entregas/`**. Si el archivo no existe, sale un recuadro gris "Captura pendiente: x.png" (y un aviso en consola), así el documento se puede armar antes de tener las capturas.
  Variantes: `<figure class="chica">` (más baja), `<figure class="movil">`, `<figure class="sin-borde">`. Para poner capturas lado a lado: `<div class="fila-figuras"><figure>…</figure><figure>…</figure></div>`.
- **Diagramas Mermaid**: `<figure><pre class="mermaid">sequenceDiagram …</pre><figcaption>…</figcaption></figure>`. Se renderizan a SVG antes de imprimir. Escapá `<` y `>` como `&lt;` `&gt;` dentro del diagrama.
- **Tablas** (se numeran solas, "Tabla N.", si tienen `<caption>`):
  ```html
  <table>
    <caption>Roles del equipo</caption>
    <thead><tr><th>Rol</th><th>Persona</th></tr></thead>
    <tbody><tr><td>Product Owner</td><td>…</td></tr></tbody>
  </table>
  ```
- **Notas**: `<aside class="nota"><p>…</p></aside>` (recuadro gris con borde izquierdo).
- **Código**: `<pre><code>…</code></pre>` (escapar `<`, `>` y `&`). No se corta entre páginas; para bloques muy largos usar `<pre class="codigo-largo">`.
- **Salto de página manual**: `<div class="salto"></div>`.
- Estilo sobrio: Arial, negro/gris, bordes finos. No uses colores ni fuentes propias.

## Estructura

```
docs/entregas/
  assets/        logos (UAI completo, UAI compacto, VentaGamer)
  build/         package.json + build.mjs
  capturas/      PNG de la app (desktop 1440×900, tablet 820×1180, móvil 390×844)
  tp/            Trabajo práctico grupal (documento.json + secciones/)
  *.pdf          PDFs generados (ignorados por git)
```
