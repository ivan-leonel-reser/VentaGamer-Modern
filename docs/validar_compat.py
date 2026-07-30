"""Valida que el dataset de componentes permita armar builds compatibles.
Implementa las reglas de docs/compatibilidad-pc.md para verificar cobertura."""
import json, sys
from collections import defaultdict

P = "/Users/ivanleonelreser/Downloads/Venta_Gamer---Proyecto-ARQWEB-master/modernizacion/backend/src/VentaGamer.Infrastructure/Persistence/Seed/Data/componentes.json"
data = json.load(open(P))
by = defaultdict(list)
for p in data:
    by[p["componentType"]].append(p)

def csv(v):
    return [x.strip() for x in (v or "").split(",") if x.strip()]

def cpu_mobo(c, m):
    return c["socket"] == m["socket"]

def ram_mobo(r, m):
    if r["memoryType"] != m["memoryType"]: return False
    if r["memoryModules"] > m["memorySlots"]: return False
    if r["memoryCapacityGb"] > m["maxMemoryGb"]: return False
    return True

def cpu_ram(c, r):
    return r["memoryType"] in csv(c["memoryType"])

def mobo_case(m, cs):
    return m["formFactor"] in csv(cs["supportedFormFactors"])

def gpu_case(g, cs):
    return g["lengthMm"] <= cs["maxGpuLengthMm"]

def cooler_cpu(co, c):
    return c["socket"] in csv(co["supportedSockets"])

def cooler_case(co, cs):
    return co["heightMm"] <= cs["maxCoolerHeightMm"]

def psu_ok(psu, c, g):
    draw = c["tdpWatts"] + (g["tdpWatts"] if g else 0) + 75
    need = max(draw * 1.25, g["recommendedPsuWatts"] if g else 0)
    return psu["powerWatts"] >= need

errors, warns = [], []

# 1. Toda RAM debe tener al menos un mother compatible
for r in by["Ram"]:
    ms = [m for m in by["Motherboard"] if ram_mobo(r, m)]
    if not ms:
        errors.append(f"RAM sin mother compatible: {r['title']}")
    else:
        # y ese mother debe tener al menos un CPU
        cpus = {c["title"] for m in ms for c in by["Cpu"] if cpu_mobo(c, m) and cpu_ram(c, r)}
        if not cpus:
            errors.append(f"RAM {r['title']}: hay mother pero ningun CPU compatible")

# 2. Todo CPU debe tener mother, RAM y cooler
for c in by["Cpu"]:
    ms = [m for m in by["Motherboard"] if cpu_mobo(c, m)]
    if not ms: errors.append(f"CPU sin mother: {c['title']}")
    rams = [r for r in by["Ram"] if cpu_ram(c, r) and any(ram_mobo(r, m) for m in ms)]
    if not rams: errors.append(f"CPU sin RAM compatible: {c['title']}")
    cos = [x for x in by["Cooler"] if cooler_cpu(x, c) and x["coolerTdpRating"] >= c["tdpWatts"]]
    if not cos and c["requiresCooler"]:
        errors.append(f"CPU requiere cooler y no hay ninguno que disipe {c['tdpWatts']}W: {c['title']}")

# 3. Toda GPU debe entrar en al menos un gabinete y tener fuente
for g in by["Gpu"]:
    if not [cs for cs in by["Case"] if gpu_case(g, cs)]:
        errors.append(f"GPU no entra en ningun gabinete: {g['title']} ({g['lengthMm']}mm)")
    if not [p for p in by["PowerSupply"] if p["powerWatts"] >= g["recommendedPsuWatts"]]:
        errors.append(f"GPU sin fuente suficiente: {g['title']}")

# 4. Builds completas por presupuesto (greedy simple: el mas caro que entre)
def build(budget, need_gpu=True):
    best = None
    for c in sorted(by["Cpu"], key=lambda x: -x["price"]):
        for m in sorted(by["Motherboard"], key=lambda x: -x["price"]):
            if not cpu_mobo(c, m): continue
            for r in sorted(by["Ram"], key=lambda x: -x["price"]):
                if not (ram_mobo(r, m) and cpu_ram(c, r)): continue
                gpus = sorted(by["Gpu"], key=lambda x: -x["price"]) if need_gpu else [None]
                if not need_gpu and not c["hasIntegratedGraphics"]: continue
                for g in gpus:
                    for cs in sorted(by["Case"], key=lambda x: x["price"]):
                        if not mobo_case(m, cs): continue
                        if g and not gpu_case(g, cs): continue
                        cools = [None] if not c["requiresCooler"] else []
                        cools += [x for x in by["Cooler"] if cooler_cpu(x, c) and cooler_case(x, cs)
                                  and x["coolerTdpRating"] >= c["tdpWatts"]]
                        for co in sorted([x for x in cools if x], key=lambda x: x["price"]) or [None]:
                            for st in sorted(by["Storage"], key=lambda x: x["price"]):
                                if st["storageInterface"] == "NVMe" and m.get("m2Slots", 0) < 1: continue
                                for ps in sorted(by["PowerSupply"], key=lambda x: x["price"]):
                                    if ps["formFactor"] == "SFX" and cs["supportedFormFactors"] != "MiniITX": continue
                                    if not psu_ok(ps, c, g): continue
                                    parts = [c, m, r, cs, st, ps] + ([g] if g else []) + ([co] if co else [])
                                    total = sum(x["price"] for x in parts)
                                    if total <= budget and (best is None or total > best[0]):
                                        best = (total, parts)
    return best

print("=" * 66)
print("VALIDACION DEL CATALOGO DE COMPONENTES")
print("=" * 66)
for b, gpu in [(800, True), (1200, True), (2000, True), (2800, True), (600, False)]:
    res = build(b, gpu)
    label = f"${b} {'con GPU' if gpu else 'sin GPU (APU)'}"
    if res:
        total, parts = res
        print(f"\n[OK] {label} -> total ${total:.2f} (sobra ${b-total:.2f})")
        for p in parts:
            print(f"       {p['componentType']:12} {p['title'][:48]:48} ${p['price']:>8.2f}")
    else:
        errors.append(f"No se pudo armar build de ${b} {'con' if gpu else 'sin'} GPU")
        print(f"\n[FALLO] {label}: sin combinacion valida")

# 5. Caso del pedido original: agrego RAM DDR4 -> que me recomienda
print("\n" + "=" * 66)
print("CASO: agrego 'Corsair Vengeance LPX 16GB (2x8) DDR4 3200' al carrito")
print("=" * 66)
ram = next(r for r in by["Ram"] if "Vengeance LPX 16GB (2x8) DDR4" in r["title"])
mobos = [m for m in by["Motherboard"] if ram_mobo(ram, m)]
print(f"\nMotherboards compatibles ({len(mobos)}):")
for m in sorted(mobos, key=lambda x: x["price"])[:5]:
    print(f"   {m['title'][:46]:46} {m['socket']:9} ${m['price']:>7.2f}")
sockets = sorted({m["socket"] for m in mobos})
cpus = [c for c in by["Cpu"] if c["socket"] in sockets and cpu_ram(c, ram)]
print(f"\nProcesadores compatibles ({len(cpus)}) - sockets {sockets}:")
for c in sorted(cpus, key=lambda x: x["price"])[:5]:
    print(f"   {c['title'][:46]:46} {c['socket']:9} ${c['price']:>7.2f}")
incompat = [c for c in by["Cpu"] if c not in cpus]
print(f"\nCorrectamente EXCLUIDOS ({len(incompat)}): " + ", ".join(c["model"] for c in incompat[:6]))

print("\n" + "=" * 66)
if errors:
    print(f"ERRORES ({len(errors)}):")
    for e in errors: print("  X " + e)
else:
    print("SIN ERRORES: el catalogo es coherente y permite armar builds completas.")
print("=" * 66)
sys.exit(1 if errors else 0)
