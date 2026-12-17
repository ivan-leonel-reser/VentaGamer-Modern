#!/usr/bin/env python3
"""Arma la carpeta de la entrega: zip del codigo, los dos PDF y el LEEME.

    python3 docs/entregas/build/empaquetar.py <carpeta-destino>

Toma los archivos versionados en HEAD y les suma los PDF generados. Los DNI salen de
docs/entregas/alumnos.local.json (ignorado por git). Se usa zipfile y no `git archive`
porque este no marca UTF-8 y rompe "Documentos técnicos" en Windows.
"""
import json
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

RAIZ = Path(__file__).resolve().parents[3]
ENTREGAS = RAIZ / "docs" / "entregas"
PDFS = {
    "TP-Grupal-Desarrollo-Web-Agil-VentaGamer.pdf": "1-TP-Grupal-Desarrollo-Web-Agil-VentaGamer.pdf",
    "Carpeta-Tecnica-VentaGamer.pdf": "2-Carpeta-Tecnica-VentaGamer.pdf",
}


def git(*args: str) -> bytes:
    return subprocess.run(["git", *args], cwd=RAIZ, check=True, capture_output=True).stdout


def leeme() -> str:
    texto = (RAIZ / "LEEME-PROFESOR.md").read_text(encoding="utf-8")
    for alumno in json.loads((ENTREGAS / "alumnos.local.json").read_text(encoding="utf-8"))["alumnos"]:
        nombre, dni = alumno.split(" — ")
        if f"  - {nombre}\n" not in texto:
            sys.exit(f"LEEME-PROFESOR.md no menciona a {nombre}")
        texto = texto.replace(f"  - {nombre}\n", f"  - {nombre} ({dni})\n")
    return texto


def main() -> None:
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    if git("status", "--porcelain").strip():
        sys.exit("Hay cambios sin commitear: el zip se arma con lo versionado en HEAD.")
    destino = Path(sys.argv[1]).expanduser()
    destino.mkdir(parents=True, exist_ok=True)
    texto_leeme = leeme()

    with zipfile.ZipFile(destino / "VentaGamer-codigo-fuente.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for linea in git("ls-files", "-s", "-z").decode("utf-8").split("\0"):
            if not linea:
                continue
            modo, ruta = linea.split()[0], linea.split("\t", 1)[1]
            info = zipfile.ZipInfo.from_file(RAIZ / ruta, f"VentaGamer/{ruta}")
            info.compress_type = zipfile.ZIP_DEFLATED
            # Permiso de ejecucion segun git, para que ./levantar.sh ande al descomprimir.
            info.external_attr = (0o100755 if modo == "100755" else 0o100644) << 16
            datos = texto_leeme.encode() if ruta == "LEEME-PROFESOR.md" else (RAIZ / ruta).read_bytes()
            z.writestr(info, datos)
        for pdf in PDFS:
            z.write(ENTREGAS / pdf, f"VentaGamer/docs/entregas/{pdf}")

    for origen, nombre in PDFS.items():
        shutil.copy2(ENTREGAS / origen, destino / nombre)
    (destino / "LEEME-PROFESOR.md").write_text(texto_leeme, encoding="utf-8")
    print(f"Entrega lista en {destino}")


if __name__ == "__main__":
    main()
