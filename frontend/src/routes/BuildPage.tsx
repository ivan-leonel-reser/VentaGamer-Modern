import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "../components/ui/PageHeader";
import { TabList } from "../components/ui/Tabs";
import { tabPanelProps } from "../components/ui/tabIds";
import { BudgetMode } from "../features/build/BudgetMode";
import { StepMode } from "../features/build/StepMode";

type Mode = "presupuesto" | "pasos";

const TABS_ID = "build-mode";

/**
 * `/build` — armador guiado (docs §5). Dos modos en pestanas:
 * por presupuesto (`features/build/BudgetMode`) y paso a paso
 * (`features/build/StepMode`).
 *
 * Todo el estado vive en la URL (`?mode=&budget=&useCase=&picks=&step=`), asi
 * que F5, el boton "atras" y compartir el link conservan el armado.
 */
export function BuildPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get("mode") === "pasos" ? "pasos" : "presupuesto";

  /** Escribe claves en la URL sin ensuciarla con valores vacios. */
  function setParam(next: Record<string, string | undefined>) {
    setParams((prev) => {
      const updated = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(next)) {
        if (value) updated.set(key, value);
        else updated.delete(key);
      }
      return updated;
    });
  }

  function switchMode(nextMode: Mode) {
    if (nextMode === mode) return;
    setParam({ mode: nextMode === "presupuesto" ? undefined : nextMode });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={t("build.eyebrow")}
        title={t("build.title")}
        subtitle={t("build.subtitle")}
        accent="magenta"
      />

      <TabList<Mode>
        idPrefix={TABS_ID}
        label={t("build.modesLabel")}
        value={mode}
        onChange={switchMode}
        tabs={[
          { id: "presupuesto", label: t("build.modeBudget") },
          { id: "pasos", label: t("build.modeSteps") },
        ]}
      />

      <div {...tabPanelProps(TABS_ID, mode)} className="outline-none">
        {mode === "presupuesto" ? (
          <BudgetMode params={params} setParam={setParam} />
        ) : (
          <StepMode params={params} setParam={setParam} />
        )}
      </div>
    </div>
  );
}
