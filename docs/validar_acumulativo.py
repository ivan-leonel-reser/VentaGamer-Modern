"""Motor de restricciones ACUMULATIVAS y BIDIRECCIONALES.
Cada item del carrito aporta restricciones que se combinan con AND, y toda
restriccion dimensional vale en los dos sentidos (un gabinete limita que GPU
entra, y una GPU ya elegida limita que gabinetes sirven).
Este script es la especificacion ejecutable de lo que se implementa en C#."""
import json
from collections import defaultdict

P = "/Users/ivanleonelreser/Downloads/Venta_Gamer---Proyecto-ARQWEB-master/modernizacion/backend/src/VentaGamer.Infrastructure/Persistence/Seed/Data/componentes.json"
data = json.load(open(P))
by = defaultdict(list)
for p in data: by[p["componentType"]].append(p)
def csv(v): return [x.strip() for x in (v or "").split(",") if x.strip()]
def g(p, k, d=None): return p.get(k) if p.get(k) is not None else d


class Constraints:
    """Perfil de restricciones derivado del contenido actual del carrito."""
    def __init__(self, cart):
        self.socket = None          # AM4 / AM5 / LGA1700
        self.memType = None         # DDR4 / DDR5
        self.moboFormFactor = None  # ATX / MicroATX / MiniITX
        self.caseFormFactors = None # lista soportada por el gabinete elegido
        self.maxGpuLen = None       # tope impuesto por el gabinete
        self.minGpuLen = 0          # piso impuesto por la GPU ya elegida
        self.maxCoolerH = None      # tope impuesto por el gabinete
        self.minCoolerH = 0         # piso impuesto por el cooler ya elegido
        self.minPsuWatts = 0        # piso por consumo de lo ya elegido
        self.psuWatts = None        # techo si ya hay fuente elegida
        self.maxMemSpeed = None     # tope soportado por la placa
        self.needsM2 = False
        self.cpuTdp = 0; self.gpuTdp = 0
        self.conflicts = []; self.warnings = []

        for it in cart:
            t = it["componentType"]
            if t == "Cpu":
                self._fix("socket", it["socket"], it["title"])
                mts = csv(it["memoryType"])
                if len(mts) == 1: self._fix("memType", mts[0], it["title"])
                self.cpuTdp = g(it, "tdpWatts", 0)
            elif t == "Ram":
                self._fix("memType", it["memoryType"], it["title"])
            elif t == "Motherboard":
                self._fix("socket", it["socket"], it["title"])
                self._fix("memType", it["memoryType"], it["title"])
                self._fix("moboFormFactor", it["formFactor"], it["title"])
                self.maxMemSpeed = g(it, "memorySpeedMhz")
            elif t == "Case":
                self.caseFormFactors = csv(it["supportedFormFactors"])
                self.maxGpuLen = g(it, "maxGpuLengthMm")
                self.maxCoolerH = g(it, "maxCoolerHeightMm")
            elif t == "Gpu":
                self.minGpuLen = max(self.minGpuLen, g(it, "lengthMm", 0))
                self.minPsuWatts = max(self.minPsuWatts, g(it, "recommendedPsuWatts", 0))
                self.gpuTdp = g(it, "tdpWatts", 0)
            elif t == "Cooler":
                self.minCoolerH = max(self.minCoolerH, g(it, "heightMm", 0))
            elif t == "PowerSupply":
                self.psuWatts = g(it, "powerWatts")
            elif t == "Storage" and it["storageInterface"] == "NVMe":
                self.needsM2 = True

        # consumo estimado: CPU + GPU + 75W de plataforma, con 25% de margen
        draw = self.cpuTdp + self.gpuTdp + 75
        self.minPsuWatts = max(self.minPsuWatts, int(draw * 1.25))

        # conflictos dimensionales entre items YA presentes en el carrito
        if self.maxGpuLen and self.minGpuLen > self.maxGpuLen:
            self.conflicts.append(
                f"la placa de video mide {self.minGpuLen}mm y el gabinete admite {self.maxGpuLen}mm")
        if self.maxCoolerH and self.minCoolerH > self.maxCoolerH:
            self.conflicts.append(
                f"el cooler mide {self.minCoolerH}mm de alto y el gabinete admite {self.maxCoolerH}mm")
        if self.caseFormFactors and self.moboFormFactor and self.moboFormFactor not in self.caseFormFactors:
            self.conflicts.append(
                f"el gabinete no acepta placas {self.moboFormFactor}")
        if self.psuWatts and self.psuWatts < self.minPsuWatts:
            self.conflicts.append(
                f"la fuente de {self.psuWatts}W queda corta: se estiman {self.minPsuWatts}W")

    def _fix(self, attr, val, src):
        cur = getattr(self, attr)
        if cur is not None and cur != val:
            self.conflicts.append(f"{src} necesita {attr}={val} pero el carrito ya fijo {attr}={cur}")
        else:
            setattr(self, attr, val)

    def __str__(self):
        b = [f"{k}={v}" for k, v in [
            ("socket", self.socket), ("memoria", self.memType),
            ("formFactor", self.moboFormFactor),
            ("GPU<=", self.maxGpuLen), ("GPU>=", self.minGpuLen or None),
            ("cooler<=", self.maxCoolerH), ("cooler>=", self.minCoolerH or None),
            ("PSU>=", self.minPsuWatts or None)] if v]
        return " · ".join(b) or "(sin restricciones)"


def candidates(kind, c):
    """Devuelve los productos de `kind` que satisfacen TODAS las restricciones."""
    out = []
    for p in by[kind]:
        if kind == "Motherboard":
            if c.socket and p["socket"] != c.socket: continue
            if c.memType and p["memoryType"] != c.memType: continue
            if c.caseFormFactors and p["formFactor"] not in c.caseFormFactors: continue
            if c.needsM2 and g(p, "m2Slots", 0) < 1: continue
        elif kind == "Cpu":
            if c.socket and p["socket"] != c.socket: continue
            if c.memType and c.memType not in csv(p["memoryType"]): continue
        elif kind == "Ram":
            if c.memType and p["memoryType"] != c.memType: continue
        elif kind == "Gpu":
            if c.maxGpuLen and g(p, "lengthMm", 0) > c.maxGpuLen: continue
            if c.psuWatts:
                draw = c.cpuTdp + g(p, "tdpWatts", 0) + 75
                if c.psuWatts < max(draw * 1.25, g(p, "recommendedPsuWatts", 0)): continue
        elif kind == "Case":
            if c.moboFormFactor and c.moboFormFactor not in csv(p["supportedFormFactors"]): continue
            if c.minGpuLen and g(p, "maxGpuLengthMm", 0) < c.minGpuLen: continue      # <-- bidireccional
            if c.minCoolerH and g(p, "maxCoolerHeightMm", 0) < c.minCoolerH: continue  # <-- bidireccional
        elif kind == "Cooler":
            if c.socket and c.socket not in csv(p["supportedSockets"]): continue
            if c.maxCoolerH and g(p, "heightMm", 0) > c.maxCoolerH: continue
            if c.cpuTdp and g(p, "coolerTdpRating", 0) < c.cpuTdp: continue
        elif kind == "PowerSupply":
            if c.minPsuWatts and p["powerWatts"] < c.minPsuWatts: continue
            if c.caseFormFactors == ["MiniITX"] and p["formFactor"] not in ("SFX", "ATX"): continue
        elif kind == "Storage":
            pass
        out.append(p)
    return out


HOLGURA_MIN_MM = 15  # margen por debajo del cual avisamos "entra justo"

def clearance(kind, p, c):
    """Advertencias de holgura: entra, pero apretado. No bloquea, informa."""
    av = []
    if kind == "Case":
        if c.minGpuLen:
            m = g(p, "maxGpuLengthMm", 0) - c.minGpuLen
            if 0 <= m < HOLGURA_MIN_MM: av.append(f"la GPU entra por {m}mm")
        if c.minCoolerH:
            m = g(p, "maxCoolerHeightMm", 0) - c.minCoolerH
            if 0 <= m < HOLGURA_MIN_MM: av.append(f"el cooler entra por {m}mm")
    if kind == "Gpu" and c.maxGpuLen:
        m = c.maxGpuLen - g(p, "lengthMm", 0)
        if 0 <= m < HOLGURA_MIN_MM: av.append(f"entra por {m}mm")
    if kind == "Cooler" and c.maxCoolerH:
        m = c.maxCoolerH - g(p, "heightMm", 0)
        if 0 <= m < HOLGURA_MIN_MM: av.append(f"entra por {m}mm")
    if kind == "PowerSupply" and c.minPsuWatts:
        m = p["powerWatts"] - c.minPsuWatts
        if 0 <= m < 80: av.append(f"solo {m}W de margen")
    if kind == "Ram" and c.maxMemSpeed:
        if g(p, "memorySpeedMhz", 0) > c.maxMemSpeed:
            av.append(f"funcionara a {c.maxMemSpeed}MHz, no a {g(p,'memorySpeedMhz')}MHz")
    return av


def find(sub): return next(p for p in data if sub.lower() in p["title"].lower())

fallos = []
def escenario(nombre, carrito, pedir, si=(), no=(), esperar_conflicto=False):
    print("\n" + "=" * 74)
    print(f"ESCENARIO: {nombre}")
    print("=" * 74)
    for it in carrito: print(f"   carrito: {it['title']}  [{it['componentType']}]")
    c = Constraints(carrito)
    print(f"\n   Restricciones: {c}")
    if c.conflicts:
        print("   CONFLICTOS:")
        for x in c.conflicts: print(f"      ! {x}")
    if esperar_conflicto and not c.conflicts:
        fallos.append(f"{nombre}: se esperaba conflicto y no se detecto")
    cands = candidates(pedir, c)
    print(f"\n   Candidatos a {pedir} ({len(cands)}):")
    for p in sorted(cands, key=lambda x: x["price"]):
        det = f"{g(p,'socket','') or '':9}{g(p,'memoryType','') or '':10}"
        dim = ""
        if pedir == "Case": dim = f"GPU<={g(p,'maxGpuLengthMm')}mm"
        if pedir == "Gpu": dim = f"{g(p,'lengthMm')}mm"
        av = clearance(pedir, p, c)
        nota = ("  AVISO: " + "; ".join(av)) if av else ""
        print(f"      {p['title'][:42]:42} {det} {dim:14} ${p['price']:>8.2f}{nota}")
    nombres = {p["title"] for p in cands}
    for e in si:
        if not any(e.lower() in n.lower() for n in nombres):
            print(f"      FALLO: falta '{e}'"); fallos.append(f"{nombre}: falta {e}")
    for e in no:
        if any(e.lower() in n.lower() for n in nombres):
            print(f"      FALLO: sobra '{e}'"); fallos.append(f"{nombre}: sobra {e}")


escenario("Elegi LGA1700 (i5-13600KF) + RAM DDR5 -> motherboards",
          [find("i5-13600KF"), find("Vengeance 32GB (2x16) DDR5")], "Motherboard",
          si=["B760 TOMAHAWK", "Z790-A"],
          no=["B660M-A DDR4", "B760-PLUS WIFI D4", "B550", "B650", "X670E", "B450"])

escenario("Mismo CPU LGA1700 pero RAM DDR4 -> solo mothers DDR4",
          [find("i5-13600KF"), find("Vengeance LPX 16GB (2x8) DDR4")], "Motherboard",
          si=["B660M-A DDR4", "B760-PLUS WIFI D4"],
          no=["B760 TOMAHAWK", "Z790-A", "B550", "B650"])

escenario("Solo RAM DDR5 -> CPU que la soporten",
          [find("Vengeance 32GB (2x16) DDR5")], "Cpu",
          si=["7600", "7800X3D", "7950X", "12400F", "13600KF"],
          no=["Ryzen 5 5600", "5700X3D"])

escenario("Mother AM5 elegida -> RAM solo DDR5",
          [find("TUF GAMING B650-PLUS")], "Ram", si=["DDR5"], no=["DDR4"])

escenario("Gabinete Mini-ITX NR200P (max 330mm) -> GPU que entren",
          [find("NR200P")], "Gpu",
          si=["RTX 4060", "RX 7600", "RX 7800 XT"],
          no=["4070 Ti SUPER", "4080 SUPER", "4090"])

escenario("BIDIRECCIONAL: RTX 4090 (358mm) ya en el carrito -> gabinetes que la banquen",
          [find("B550M-ITX"), find("RTX 4090")], "Case",
          si=["Meshify 2", "LANCOOL 216"],
          no=["Versa H17", "NR200P"])  # 315mm y 330mm: no entra. Los de 360-365 entran justos.

escenario("BIDIRECCIONAL: Noctua NH-D15 (165mm) -> gabinetes con despeje suficiente",
          [find("NH-D15")], "Case",
          si=["Meshify 2", "LANCOOL 216", "Corsair 4000D", "H5 Flow"],
          no=["Versa H17", "Q300L", "NR200P"])

escenario("CONFLICTO: Ryzen 7600 (AM5/DDR5) + RAM DDR4",
          [find("Ryzen 5 7600"), find("Vengeance LPX 16GB (2x8) DDR4")], "Motherboard",
          esperar_conflicto=True)

escenario("CONFLICTO dimensional: gabinete NR200P + RTX 4090",
          [find("NR200P"), find("RTX 4090")], "Motherboard", esperar_conflicto=True)

escenario("Fuente de 550W ya elegida + i9-14900K -> GPU que no la superen",
          [find("i9-14900K"), find("CV550")], "Gpu",
          si=[], no=["4090", "4080 SUPER", "7900 XTX", "4070 Ti SUPER"])

escenario("Cooler para Ryzen 9 7950X (170W) en gabinete NR200P (155mm)",
          [find("Ryzen 9 7950X"), find("NR200P")], "Cooler",
          si=["Liquid Freezer", "iCUE H150i", "Peerless Assassin"],
          no=["NH-D15", "NH-L9i", "Pure Rock 2", "Hyper 212"])

print("\n" + "=" * 74)
if fallos:
    print(f"FALLOS ({len(fallos)}):")
    for f in fallos: print("   X " + f)
else:
    print("TODOS LOS ESCENARIOS CORRECTOS")
print("=" * 74)
