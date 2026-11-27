import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { AxiosError, AxiosHeaders } from "axios";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { queryKeys } from "../../lib/queryKeys";
import * as aiApi from "./ai.api";
import type { AiAction } from "./ai.types";
import { AiActionCard } from "./AiActionCard";
import { useAiActions } from "./useAiActions";

const SUMMARY = "Agregar 2 × Placa de video RTX 4070 (US$ 599,00 c/u) a tu carrito";

function makeAction(overrides: Partial<AiAction> = {}): AiAction {
  const now = Date.now();
  return {
    id: "6f1c2a3b-0000-4000-8000-000000000001",
    kind: "cart.add",
    summary: SUMMARY,
    status: "Pending",
    createdAtUtc: new Date(now).toISOString(),
    expiresAtUtc: new Date(now + 272_000).toISOString(),
    productId: 20,
    quantity: 2,
    failureCode: null,
    ...overrides,
  };
}

function httpError(status: number, error: string): AxiosError {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  const response = { status, statusText: "", data: { status, error, detail: "detalle" }, headers: {}, config } as AxiosResponse;
  return new AxiosError("fail", "ERR_BAD_REQUEST", config, undefined, response);
}

/** Lo mismo que monta el chat: la lista de tarjetas + la live region de resultado. */
function Harness() {
  const p = useAiActions(true);
  return (
    <div>
      {p.actions.map((a) => (
        <AiActionCard
          key={a.id}
          action={a}
          onConfirm={p.confirm}
          onReject={p.reject}
          onDismiss={p.dismiss}
          busy={p.busyId === a.id ? p.busyKind : null}
        />
      ))}
      <div role={p.notice?.tone === "error" ? "alert" : "status"}>{p.notice?.text}</div>
    </div>
  );
}

function setup(actions: AiAction[]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  vi.spyOn(aiApi, "getPendingActions").mockResolvedValue(actions);
  render(
    <QueryClientProvider client={qc}>
      <Harness />
    </QueryClientProvider>
  );
  return qc;
}

beforeEach(() => {
  vi.useRealTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("AiActionCard + useAiActions", () => {
  it("muestra el summary del servidor tal cual y la cuenta regresiva", async () => {
    setup([makeAction()]);
    expect(await screen.findByText(SUMMARY)).toBeInTheDocument();
    expect(screen.getByText(/vence en 4:3\d/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Confirmar: ${SUMMARY}` })).toBeEnabled();
    expect(screen.getByRole("button", { name: `Rechazar: ${SUMMARY}` })).toBeEnabled();
  });

  it("confirmar: escribe el carrito en cache, saca la tarjeta y anuncia el resultado", async () => {
    const cart = { id: 1, items: [], total: 1198 };
    const confirm = vi.spyOn(aiApi, "confirmAction").mockResolvedValue({
      action: makeAction({ status: "Confirmed" }),
      cart: cart as never,
    });
    const qc = setup([makeAction()]);
    fireEvent.click(await screen.findByRole("button", { name: `Confirmar: ${SUMMARY}` }));
    await waitFor(() => expect(screen.queryByText(SUMMARY, { selector: "p" })).not.toBeInTheDocument());
    expect(confirm).toHaveBeenCalledWith("6f1c2a3b-0000-4000-8000-000000000001");
    expect(qc.getQueryData(queryKeys.cart())).toEqual(cart);
    expect(screen.getByRole("status")).toHaveTextContent(`Listo: ${SUMMARY}`);
  });

  it("409 accion_no_pendiente: saca la tarjeta y muestra el mensaje traducido", async () => {
    vi.spyOn(aiApi, "confirmAction").mockRejectedValue(httpError(409, "accion_no_pendiente"));
    setup([makeAction()]);
    fireEvent.click(await screen.findByRole("button", { name: `Confirmar: ${SUMMARY}` }));
    expect(await screen.findByRole("alert")).toHaveTextContent("ya no está pendiente");
    expect(screen.queryByTestId("ai-action-card")).not.toBeInTheDocument();
  });

  it("500 al rechazar: la tarjeta queda para reintentar", async () => {
    vi.spyOn(aiApi, "rejectAction").mockRejectedValue(httpError(500, "error_interno"));
    setup([makeAction()]);
    fireEvent.click(await screen.findByRole("button", { name: `Rechazar: ${SUMMARY}` }));
    await screen.findByRole("alert");
    expect(screen.getByTestId("ai-action-card")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: `Rechazar: ${SUMMARY}` })).toBeEnabled();
  });

  it("rechazar con exito: saca la tarjeta", async () => {
    vi.spyOn(aiApi, "rejectAction").mockResolvedValue(makeAction({ status: "Rejected" }));
    setup([makeAction()]);
    fireEvent.click(await screen.findByRole("button", { name: `Rechazar: ${SUMMARY}` }));
    expect(await screen.findByRole("status")).toHaveTextContent("Rechazaste la propuesta");
    expect(screen.queryByTestId("ai-action-card")).not.toBeInTheDocument();
  });

  it("al vencer deshabilita y marca Vencida (con opcion de quitarla)", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    setup([makeAction({ expiresAtUtc: new Date(Date.now() + 2_000).toISOString() })]);
    expect(await screen.findByText(SUMMARY)).toBeInTheDocument();
    await act(async () => {
      vi.advanceTimersByTime(3_000);
    });
    expect(screen.getByText("Vencida")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: `Confirmar: ${SUMMARY}` })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: `Quitar la propuesta vencida: ${SUMMARY}` }));
    await waitFor(() => expect(screen.queryByTestId("ai-action-card")).not.toBeInTheDocument());
  });
});
