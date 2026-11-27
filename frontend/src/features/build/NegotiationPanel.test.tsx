import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AxiosError } from "axios";
import type { AxiosResponse, InternalAxiosRequestConfig } from "axios";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { NegotiateResponse } from "../compatibility/compatibility.types";
import { NegotiationPanel } from "./NegotiationPanel";

/*
 * Funcion comun en vez de `vi.fn()`: el spy de Vitest encadena un `.then` sobre
 * la promesa rechazada y ese derivado queda como rechazo no manejado, que
 * Vitest adjudica al test aunque TanStack Query si lo maneje.
 */
type NegotiateImpl = (req: unknown) => Promise<NegotiateResponse>;
const calls: unknown[] = [];
let impl: NegotiateImpl = async () => RESPONSE;

vi.mock("../compatibility/compatibility.api", () => ({
  negotiateBuild: (req: unknown) => {
    calls.push(req);
    return impl(req);
  },
}));

const negotiateMock = {
  mockReset: () => {
    calls.length = 0;
    impl = async () => RESPONSE;
  },
  mockResolvedValue: (value: NegotiateResponse) => {
    impl = async () => value;
  },
  mockImplementation: (next: NegotiateImpl) => {
    impl = next;
  },
};

function httpError(status: number, data: unknown = ""): AxiosError {
  const config = { headers: {} } as InternalAxiosRequestConfig;
  const response = { status, statusText: "", data, headers: {}, config } as AxiosResponse;
  return new AxiosError(`HTTP ${status}`, "ERR_BAD_REQUEST", config, undefined, response);
}

const RESPONSE: NegotiateResponse = {
  build: {
    useCase: "gaming1080",
    budget: 1500,
    total: 1450,
    remaining: 50,
    items: [
      {
        componentType: "Cpu",
        productId: 24,
        title: "AMD Ryzen 5 7600",
        brand: "AMD",
        model: "Ryzen 5 7600",
        price: 199.99,
        stock: 20,
        imageUrl: null,
        alreadyOwned: false,
        reason: "Propuesta aceptada",
      },
    ],
    missingTypes: [],
    violations: [],
    warnings: [],
    estimatedWatts: 300,
    recommendedPsuWatts: 550,
    notes: [],
    repairIterations: 0,
    summary: "ok",
  },
  transcript: [
    { seq: 1, performative: "cfp", sender: "Comprador", receivers: ["Vendedor CPU"], conversationId: "c1", inReplyTo: null, content: "Necesito un CPU hasta 250", atMs: 0.4 },
    { seq: 2, performative: "propose", sender: "Vendedor CPU", receivers: ["Comprador"], conversationId: "c1", inReplyTo: "1", content: "Ryzen 5 7600 a 199,99", atMs: 1.2 },
    { seq: 3, performative: "accept-proposal", sender: "Comprador", receivers: ["Vendedor CPU"], conversationId: "c1", inReplyTo: "2", content: "Acepto", atMs: 2 },
  ],
  rounds: 1,
  agents: [
    { name: "Comprador", kind: "buyer", componentTypes: [] },
    { name: "Vendedor CPU", kind: "seller", componentTypes: ["Cpu"] },
  ],
  elapsedMs: 3.5,
};

function renderPanel() {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <NegotiationPanel budget={1500} useCase="gaming1080" ownedIds={[]} />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe("NegotiationPanel (U6, FIPA Contract Net)", () => {
  beforeEach(() => negotiateMock.mockReset());

  it("muestra la linea de tiempo del dialogo entre agentes en orden", async () => {
    negotiateMock.mockResolvedValue(RESPONSE);
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Negociar entre agentes/ }));

    const timeline = await screen.findByRole("list", { name: "Mensajes FIPA-ACL en orden" });
    const entries = within(timeline).getAllByRole("listitem");
    expect(entries).toHaveLength(3);
    expect(entries[0]).toHaveTextContent("Pide cotización");
    expect(entries[1]).toHaveTextContent("Propone");
    expect(entries[2]).toHaveTextContent("Acepta la propuesta");
    expect(entries[2]).toHaveTextContent("responde a 2");
    expect(screen.getByRole("heading", { name: "Armado negociado" })).toHaveFocus();
    expect(calls).toEqual([{ budget: 1500, useCase: "gaming1080", ownedProductIds: [] }]);
  });

  it("si el backend responde 404 (no mergeado) retira la opcion sin error rojo", async () => {
    negotiateMock.mockImplementation(async () => {
      throw httpError(404);
    });
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Negociar entre agentes/ }));

    await waitFor(() => expect(screen.queryByRole("button", { name: /Negociar/ })).not.toBeInTheDocument());
    expect(screen.getByRole("status")).toHaveTextContent("todavía no está disponible");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(sessionStorage.getItem("ventagamer.negotiate.unavailable")).toBe("1");
  });

  it("recordado en la sesion: ni siquiera se ofrece", () => {
    sessionStorage.setItem("ventagamer.negotiate.unavailable", "1");
    renderPanel();
    expect(screen.queryByRole("button", { name: /Negociar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("otros errores (503) se muestran con reintento", async () => {
    negotiateMock.mockImplementation(async () => {
      throw httpError(503, { error: "optimizador_ocupado" });
    });
    renderPanel();
    fireEvent.click(screen.getByRole("button", { name: /Negociar entre agentes/ }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("ocupado");
    expect(within(alert).getByRole("button", { name: /Reintentar/i })).toBeInTheDocument();
  });
});
