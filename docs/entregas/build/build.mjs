#!/usr/bin/env node
// Genera un PDF de entrega a partir de fragmentos HTML.
//
//   node docs/entregas/build/build.mjs <dirDocumento>
//
// <dirDocumento>/documento.json  -> metadatos (ver README.md de docs/entregas)
// <dirDocumento>/secciones/*.html -> fragmentos, concatenados por nombre
//
// Flujo: arma carátula + historial + índice + secciones, numera títulos,
// figuras y tablas, renderiza Mermaid y hace dos pasadas de impresión:
// la primera ubica cada título en su página (marcadores + pdftotext) y la
// segunda imprime el índice con los números reales. La carátula se imprime
// sin encabezado/pie y se une al resto con pdfunite.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ENTREGAS = path.resolve(HERE, '..');
const PDFTOTEXT = fs.existsSync('/opt/homebrew/bin/pdftotext') ? '/opt/homebrew/bin/pdftotext' : 'pdftotext';
const PDFUNITE = fs.existsSync('/opt/homebrew/bin/pdfunite') ? '/opt/homebrew/bin/pdfunite' : 'pdfunite';
const PDFINFO = fs.existsSync('/opt/homebrew/bin/pdfinfo') ? '/opt/homebrew/bin/pdfinfo' : 'pdfinfo';

const DEFAULTS = {
  universidad: 'UNIVERSIDAD ABIERTA INTERAMERICANA',
  facultad: 'Facultad de Tecnología Informática',
  materia: 'T1-23-41 - Metodologías y Desarrollos Web',
  docente: 'Gustavo Emanuel Escandell',
  alumnos: ['Reser, Iván Leonel', 'Fazzari, Franco'],
  alumnosCorto: 'Reser, Iván Leonel · Fazzari, Franco',
  anio: '2026',
  proyecto: 'VentaGamer',
  logoProyecto: 'assets/ventagamer-logo.png',
  toc: true,
};

// Datos personales (DNI) para la carátula: viven en un archivo local ignorado por git,
// porque el repo es público. Si no está, la carátula sale solo con los nombres.
const LOCAL = path.join(ENTREGAS, 'alumnos.local.json');
const datosLocales = () => (fs.existsSync(LOCAL) ? JSON.parse(fs.readFileSync(LOCAL, 'utf8')) : {});

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const dataUri = (rel) => {
  const p = path.join(ENTREGAS, rel);
  if (!fs.existsSync(p)) return '';
  const ext = path.extname(p).slice(1).toLowerCase();
  const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : 'image/png';
  return `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`;
};

function main() {
  const arg = process.argv[2];
  if (!arg) {
    console.error('Uso: node docs/entregas/build/build.mjs <dirDocumento>');
    process.exit(2);
  }
  const dir = path.resolve(arg);
  const meta = { ...DEFAULTS, ...datosLocales(), ...JSON.parse(fs.readFileSync(path.join(dir, 'documento.json'), 'utf8')) };
  const secDir = path.join(dir, 'secciones');
  const files = fs.readdirSync(secDir).filter((f) => f.endsWith('.html')).sort();
  if (!files.length) throw new Error(`No hay secciones en ${secDir}`);
  let body = files.map((f) => `\n<!-- ${f} -->\n<div class="seccion" data-archivo="${f}">\n${fs.readFileSync(path.join(secDir, f), 'utf8')}\n</div>`).join('\n');
  body = resolverImagenes(body);
  return build(meta, body, dir);
}

// <img src="capturas/x.png"> relativo a docs/entregas/. Si falta: recuadro gris.
function resolverImagenes(html) {
  return html.replace(/<img\b([^>]*?)\bsrc="([^"]+)"([^>]*)>/g, (m, a, src, b) => {
    if (/^(https?:|data:|file:)/.test(src)) return m;
    const abs = path.join(ENTREGAS, src);
    if (fs.existsSync(abs)) return `<img${a}src="${pathToFileURL(abs).href}"${b}>`;
    console.warn(`  ! captura faltante: ${src}`);
    return `<div class="captura-pendiente">Captura pendiente: ${esc(path.basename(src))}</div>`;
  });
}

const CSS = `
@page { size: A4; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; }
body { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; line-height: 1.4; color: #111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
h1, h2, h3, h4 { font-weight: bold; color: #000; page-break-after: avoid; break-after: avoid; }
h1 { font-size: 17pt; margin: 0 0 10pt; padding-bottom: 4pt; border-bottom: 1.2pt solid #000; break-before: page; page-break-before: always; }
h2 { font-size: 13pt; margin: 16pt 0 6pt; }
h3 { font-size: 11.5pt; margin: 12pt 0 4pt; color: #222; }
h4 { font-size: 10.5pt; margin: 10pt 0 4pt; }
p { margin: 0 0 7pt; text-align: justify; }
ul, ol { margin: 0 0 8pt; padding-left: 18pt; }
li { margin-bottom: 2pt; }
a { color: #000; text-decoration: none; }
code { font-family: Menlo, Consolas, "Courier New", monospace; font-size: 8.8pt; background: #f2f2f2; padding: 0 2pt; border-radius: 2pt; }
pre { background: #f6f6f6; border: 0.6pt solid #c8c8c8; border-left: 2.5pt solid #555; padding: 6pt 8pt; margin: 6pt 0 10pt; white-space: pre-wrap; word-break: break-word; page-break-inside: avoid; break-inside: avoid; }
pre code { background: none; padding: 0; font-size: 7.9pt; line-height: 1.32; }
pre.codigo-largo { page-break-inside: auto; break-inside: auto; }
table { width: 100%; border-collapse: collapse; margin: 6pt 0 12pt; font-size: 9.3pt; page-break-inside: auto; }
tr { page-break-inside: avoid; break-inside: avoid; }
th, td { border: 0.6pt solid #888; padding: 3pt 5pt; vertical-align: top; text-align: left; }
th { background: #e9e9e9; font-weight: bold; }
caption { caption-side: top; text-align: left; font-size: 9pt; font-weight: bold; color: #333; padding-bottom: 3pt; }
figure { margin: 8pt 0 12pt; text-align: center; page-break-inside: avoid; break-inside: avoid; }
figure img { max-width: 100%; max-height: 104mm; border: 0.6pt solid #999; }
figure.sin-borde img { border: none; }
figure.chica img { max-height: 84mm; }
figure.movil img { max-height: 120mm; }
figcaption { font-size: 9pt; color: #333; margin-top: 4pt; font-style: italic; }
.fila-figuras { display: flex; gap: 8pt; justify-content: center; align-items: flex-start; }
.fila-figuras figure { flex: 1 1 0; margin: 0; }
.fila-figuras figure img { max-height: 98mm; }
aside.nota { border: 0.6pt solid #999; border-left: 3pt solid #333; background: #f4f4f4; padding: 6pt 9pt; margin: 6pt 0 10pt; font-size: 9.6pt; page-break-inside: avoid; }
aside.nota > :last-child { margin-bottom: 0; }
.captura-pendiente { display: flex; align-items: center; justify-content: center; height: 55mm; border: 1pt dashed #888; background: #e6e6e6; color: #444; font-size: 10pt; font-style: italic; margin: 0 auto; }
pre.mermaid { background: none; border: none; text-align: center; padding: 0; white-space: pre; }
pre.mermaid svg { max-width: 100%; height: auto; }
.salto { break-before: page; page-break-before: always; }
.sin-salto { break-before: auto !important; page-break-before: auto !important; }
.hmark { position: absolute; font-size: 1px; color: #fff; }
/* Historial e índice */
.historial table td:nth-child(1), .historial table td:nth-child(2) { white-space: nowrap; }
.toc { font-size: 10.2pt; }
.toc-item { display: flex; align-items: baseline; margin: 2.2pt 0; }
.toc-item .t { flex: 0 1 auto; }
.toc-item .dots { flex: 1 1 auto; border-bottom: 0.8pt dotted #555; margin: 0 4pt; transform: translateY(-3pt); min-width: 10pt; }
.toc-item .pg { flex: 0 0 auto; min-width: 16pt; text-align: right; }
.toc-h1 { font-weight: bold; margin-top: 6pt; }
.toc-h2 { padding-left: 14pt; }
.toc-h3 { padding-left: 28pt; font-size: 9.4pt; color: #333; }
.toc-lista-titulo { font-weight: bold; margin-top: 12pt; }
/* Carátula */
.caratula { height: 240mm; display: flex; flex-direction: column; align-items: center; text-align: center; padding-top: 0; }
.caratula .logo-uai { width: 92mm; }
.caratula .facultad { font-size: 12pt; margin-top: 4mm; }
.caratula .logo-proy { width: 36mm; margin-top: 16mm; }
.caratula .linea { width: 80mm; border-top: 0.6pt solid #999; margin-top: 10mm; }
.caratula .titulo { font-size: 26pt; margin-top: 8mm; }
.caratula .subtitulo { font-size: 15pt; margin-top: 3mm; }
.caratula .version { font-size: 11pt; margin-top: 2mm; }
.caratula table { width: 150mm; margin-top: 16mm; font-size: 10.5pt; }
.caratula td { border: none; border-bottom: 0.6pt solid #000; padding: 3pt 4pt; }
.caratula td:first-child { width: 40mm; border-right: 0.6pt solid #000; }
`;

function caratulaHtml(meta) {
  const filas = [
    ['Materia:', meta.materia],
    ['Docente:', meta.docente],
    ['Alumnos:', meta.alumnos.map(esc).join('<br>')],
    ['Fecha de entrega:', meta.fecha],
    ['Año de cursada:', meta.anio],
  ];
  return `<div class="caratula">
  <img class="logo-uai" src="${dataUri('assets/uai-logo.png')}" alt="Universidad Abierta Interamericana">
  <div class="facultad">${esc(meta.facultad)}</div>
  ${meta.logoProyecto && dataUri(meta.logoProyecto) ? `<img class="logo-proy" src="${dataUri(meta.logoProyecto)}" alt="Logo ${esc(meta.proyecto)}">` : ''}
  <div class="linea"></div>
  <div class="titulo">${esc(meta.titulo)}</div>
  <div class="subtitulo">${esc(meta.subtitulo)}</div>
  <div class="version">Versión ${esc(meta.version)}</div>
  <table>${filas.map(([k, v]) => `<tr><td>${k}</td><td>${k === 'Alumnos:' ? v : esc(v)}</td></tr>`).join('')}</table>
</div>`;
}

function historialHtml(meta) {
  const filas = (meta.historial || []).map((h) => `<tr><td>${esc(h.fecha)}</td><td>${esc(h.version)}</td><td>${esc(h.autor)}</td><td>${esc(h.descripcion)}</td></tr>`).join('');
  return `<div class="historial"><h1 class="no-num no-toc sin-salto">Historial de revisión</h1>
<table><thead><tr><th style="width:22mm">Fecha</th><th style="width:16mm">Versión</th><th style="width:48mm">Autor</th><th>Descripción</th></tr></thead><tbody>${filas}</tbody></table></div>`;
}

function headerTemplate(meta) {
  const logo = dataUri('assets/uai-logo-compacto.png');
  const td = 'border:0.5pt solid #777;padding:1.2pt 4pt;vertical-align:middle;';
  return `<div style="width:100%;padding:0 15mm;font-family:Arial,Helvetica,sans-serif;font-size:7pt;color:#111;-webkit-print-color-adjust:exact;">
<table style="width:100%;border-collapse:collapse;table-layout:fixed;">
<tr><td rowspan="4" style="${td}width:24mm;text-align:center;"><img src="${logo}" style="width:21mm;"></td>
<td colspan="3" style="${td}text-align:center;font-size:7.4pt;"><b>${esc(meta.universidad)}</b><br>${esc(meta.facultad)}</td></tr>
<tr><td style="${td}width:62mm;">Materia: ${esc(meta.materia)}</td><td style="${td}">Docente: ${esc(meta.docente)}</td><td style="${td}width:26mm;">Fecha: ${esc(meta.fecha)}</td></tr>
<tr><td colspan="2" style="${td}">Alumnos: ${esc(meta.alumnosCorto)}</td><td style="${td}">Año: ${esc(meta.anio)}</td></tr>
<tr><td colspan="2" style="${td}"><b>${esc(meta.proyecto)}</b> — ${esc(meta.titulo)}</td><td style="${td}">Versión: ${esc(meta.version)}</td></tr>
</table></div>`;
}

const footerTemplate = `<div style="width:100%;font-family:Arial,Helvetica,sans-serif;font-size:8pt;color:#333;text-align:center;">
<span class="pageNumber"></span> / <span class="totalPages"></span></div>`;

const MARGIN = { top: '32mm', bottom: '15mm', left: '18mm', right: '18mm' };

async function build(meta, secciones, dir) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'entrega-'));
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(meta.titulo)}</title><style>${CSS}</style></head>
<body>
<section id="caratula">${caratulaHtml(meta)}</section>
<div class="salto"></div>
${historialHtml(meta)}
${meta.toc ? '<div id="toc-wrap"><h1 class="no-num no-toc sin-salto" style="margin-top:18pt">Índice</h1><div class="toc" id="toc"></div></div>' : ''}
<main id="contenido">${secciones}</main>
</body></html>`;
  const htmlPath = path.join(tmp, 'documento.html');
  fs.writeFileSync(htmlPath, html);

  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const page = await browser.newPage();
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load' });
    await page.emulateMedia({ media: 'print' });

    // Numeración de títulos, figuras y tablas + índice con marcadores.
    const resumen = await page.evaluate((tocNiveles) => {
      const cont = [0, 0, 0];
      const items = [];
      let i = 0;
      document.querySelectorAll('#contenido h1, #contenido h2, #contenido h3').forEach((h) => {
        const lvl = Number(h.tagName[1]);
        const id = h.id || `h-${++i}`;
        h.id = id;
        let num = '';
        if (!h.classList.contains('no-num')) {
          cont[lvl - 1]++;
          for (let k = lvl; k < 3; k++) cont[k] = 0;
          num = cont.slice(0, lvl).join('.') + (lvl === 1 ? '.' : '');
          h.insertAdjacentHTML('afterbegin', `<span class="hnum">${num}</span> `);
        }
        const mark = `QQMK${String(items.length).padStart(3, '0')}QQ`;
        h.insertAdjacentHTML('beforeend', `<span class="hmark">${mark}</span>`);
        if (!h.classList.contains('no-toc') && lvl <= tocNiveles) items.push({ id, lvl, num, text: h.dataset.toc || h.textContent.replace(/QQMK\d+QQ/, '').replace(num, '').trim(), mark });
        else items.push({ id, lvl, num, text: '', mark, oculto: true });
      });
      let fig = 0;
      document.querySelectorAll('#contenido figure').forEach((f) => {
        const cap = f.querySelector(':scope > figcaption');
        if (!cap) return;
        fig++;
        if (!f.id) f.id = `fig-${fig}`;
        cap.insertAdjacentHTML('afterbegin', `<b>Figura ${fig}.</b> `);
      });
      let tab = 0;
      document.querySelectorAll('#contenido table > caption').forEach((c) => {
        tab++;
        c.insertAdjacentHTML('afterbegin', `Tabla ${tab}. `);
      });
      const toc = document.getElementById('toc');
      if (toc) {
        toc.innerHTML = items.filter((it) => !it.oculto).map((it) =>
          `<div class="toc-item toc-h${it.lvl}"><span class="t">${it.num ? it.num + ' ' : ''}${it.text.replace(/</g, '&lt;')}</span><span class="dots"></span><span class="pg" data-mark="${it.mark}">00</span></div>`).join('');
      }
      return { titulos: items.length, figuras: fig, tablas: tab };
    }, Number(meta.tocNiveles) || 3);

    // Mermaid
    const hayMermaid = await page.locator('pre.mermaid').count();
    if (hayMermaid) {
      await page.addScriptTag({ path: path.join(HERE, 'node_modules/mermaid/dist/mermaid.min.js') });
      await page.evaluate(async () => {
        // eslint-disable-next-line no-undef
        mermaid.initialize({ startOnLoad: false, theme: 'neutral', fontFamily: 'Arial, Helvetica, sans-serif', securityLevel: 'loose', flowchart: { htmlLabels: false }, sequence: { useMaxWidth: true, mirrorActors: false, actorMargin: 30, messageFontSize: 15, actorFontSize: 15, noteFontSize: 14 } });
        // eslint-disable-next-line no-undef
        await mermaid.run({ querySelector: 'pre.mermaid' });
      });
    }
    await page.evaluate(() => document.fonts.ready);
    await page.waitForFunction(() => [...document.images].every((im) => im.complete));

    const pdfOpts = { format: 'A4', printBackground: true, displayHeaderFooter: true, headerTemplate: headerTemplate(meta), footerTemplate, margin: MARGIN };

    // Pasada 1: ubicar cada título.
    const p1 = path.join(tmp, 'pasada1.pdf');
    await page.pdf({ ...pdfOpts, path: p1 });
    const texto = execFileSync(PDFTOTEXT, ['-raw', p1, '-'], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
    const paginas = texto.split('\f');
    const ubic = {};
    paginas.forEach((t, idx) => {
      for (const m of t.matchAll(/QQMK(\d+)QQ/g)) {
        const k = `QQMK${m[1]}QQ`;
        if (!(k in ubic)) ubic[k] = idx + 1;
      }
    });

    // Pasada 2: inyectar números y quitar marcadores.
    const sinUbicar = await page.evaluate((ubic) => {
      let faltan = 0;
      document.querySelectorAll('.toc .pg').forEach((s) => {
        const n = ubic[s.dataset.mark];
        if (n) s.textContent = String(n); else { s.textContent = '?'; faltan++; }
      });
      document.querySelectorAll('.hmark').forEach((m) => m.remove());
      return faltan;
    }, ubic);
    if (sinUbicar) console.warn(`  ! ${sinUbicar} títulos sin ubicar en el índice`);

    const cuerpo = path.join(tmp, 'cuerpo.pdf');
    await page.pdf({ ...pdfOpts, path: cuerpo, pageRanges: '2-' });
    const tapa = path.join(tmp, 'caratula.pdf');
    await page.pdf({ format: 'A4', printBackground: true, displayHeaderFooter: false, margin: MARGIN, pageRanges: '1', path: tapa });

    const salida = path.join(ENTREGAS, meta.salida || `${path.basename(dir)}.pdf`);
    execFileSync(PDFUNITE, [tapa, cuerpo, salida]);
    const info = execFileSync(PDFINFO, [salida]).toString();
    const pags = /Pages:\s+(\d+)/.exec(info)?.[1];
    console.log(`OK ${path.relative(process.cwd(), salida)} — ${pags} páginas, ${resumen.titulos} títulos, ${resumen.figuras} figuras, ${resumen.tablas} tablas, ${hayMermaid} diagramas`);
  } finally {
    await browser.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
