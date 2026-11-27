/** Ids que conectan cada pestana (`role=tab`) con su panel (`role=tabpanel`). */
export const tabId = (idPrefix: string, id: string) => `${idPrefix}-tab-${id}`;
export const tabPanelId = (idPrefix: string, id: string) => `${idPrefix}-panel-${id}`;

/** Props para el contenedor del panel de la pestana activa. */
export function tabPanelProps(idPrefix: string, id: string) {
  return {
    role: "tabpanel" as const,
    id: tabPanelId(idPrefix, id),
    "aria-labelledby": tabId(idPrefix, id),
    tabIndex: 0,
  };
}
