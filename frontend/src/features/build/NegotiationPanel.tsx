import { useMutation } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { RefObject } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../../components/ui/Button";
import { Chip } from "../../components/ui/Chip";
import { ErrorBanner } from "../../components/ui/ErrorBanner";
import { Panel } from "../../components/ui/Panel";
import { StatTile } from "../../components/ui/StatTile";
import { formatNumber, formatPrice } from "../../lib/format";
import { negotiateBuild } from "../compatibility/compatibility.api";
import type { FipaMessage, NegotiateResponse } from "../compatibility/compatibility.types";
import { componentTypeLabel } from "../compatibility/componentTypes";
import { BuildItemRow } from "./BuildItemRow";
import { describeAclContent, formatDecimal, isEndpointMissing, performativeKey, performativeTone } from "./optimizerMath";

type Props = {
  budget: number;
  useCase: string;
  ownedIds: number[];
};

const UNAVAILABLE_KEY = "ventagamer.negotiate.unavailable";

function readUnavailable(): boolean {
  try {
    return sessionStorage.getItem(UNAVAILABLE_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberUnavailable(): void {
  try {
    sessionStorage.setItem(UNAVAILABLE_KEY, "1");
  } catch {
    /* sin storage: vale para este render */
  }
}

/**
 * U6 — negociacion multiagente FIPA (Contract Net): un comprador manda `cfp`,
 * los vendedores por tipo responden `propose`/`refuse`, y el comprador acepta
 * o rechaza. Se muestra la linea de tiempo del dialogo y la build resultante.
 *
 * Si el backend todavia no tiene el endpoint (404), la opcion se retira con
 * un aviso discreto y no se vuelve a ofrecer en la sesion.
 */
export function NegotiationPanel({ budget, useCase, ownedIds }: Props) {
  const { t } = useTranslation();
  const [unavailable, setUnavailable] = useState(readUnavailable);
  const [justHidden, setJustHidden] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const inputKey = `${budget}|${useCase}|${ownedIds.join(",")}`;

  const mutation = useMutation({
    mutationFn: (vars: { key: string; budget: number; useCase: string; ownedIds: number[] }) =>
      negotiateBuild({ budget: vars.budget, useCase: vars.useCase, ownedProductIds: vars.ownedIds }),
    onError: (err) => {
      if (isEndpointMissing(err)) {
        rememberUnavailable();
        setUnavailable(true);
        setJustHidden(true);
      }
    },
  });

  const fresh = mutation.variables?.key === inputKey;
  const result = fresh ? mutation.data : undefined;
  const error = fresh && mutation.isError && !isEndpointMissing(mutation.error) ? mutation.error : null;

  useEffect(() => {
    if (result) headingRef.current?.focus();
  }, [result]);

  if (unavailable) {
    return justHidden ? (
      <p role="status" className="text-xs text-fg-muted font-mono" data-testid="negotiation-unavailable">
        {t("optimizer.negotiation.unavailable")}
      </p>
    ) : null;
  }

  const run = () => mutation.mutate({ key: inputKey, budget, useCase, ownedIds });

  return (
    <section aria-labelledby="negotiation-title" className="space-y-4" data-testid="negotiation-panel">
      <Panel corners padding="md" className="space-y-3">
        <p className="font-mono text-[0.7rem] uppercase tracking-widest2 text-neon-magenta" aria-hidden>
          {t("optimizer.negotiation.eyebrow")}
        </p>
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-w-3xl">
            <h2 id="negotiation-title" className="font-display font-bold text-xl">
              {t("optimizer.negotiation.title")}
            </h2>
            <p className="text-sm text-fg-muted mt-1">{t("optimizer.negotiation.subtitle")}</p>
          </div>
          <Button
            variant="magenta"
            loading={mutation.isPending}
            loadingLabel={t("optimizer.negotiation.running")}
            onClick={run}
          >
            <span aria-hidden>⇄</span> {result ? t("optimizer.negotiation.rerun") : t("optimizer.negotiation.run")}
          </Button>
        </div>
      </Panel>

      {error && <ErrorBanner tag={t("optimizer.negotiation.errorTag")} error={error} onRetry={run} />}

      <div aria-live="polite">{result && <NegotiationResult result={result} headingRef={headingRef} />}</div>
    </section>
  );
}

function NegotiationResult({
  result,
  headingRef,
}: {
  result: NegotiateResponse;
  headingRef: RefObject<HTMLHeadingElement | null>;
}) {
  const { t } = useTranslation();
  const transcript = [...result.transcript].sort((a, b) => a.seq - b.seq);

  return (
    <div className="space-y-4">
      <h3
        ref={headingRef}
        tabIndex={-1}
        className="font-mono text-[0.75rem] uppercase tracking-widest2 text-neon-cyan outline-none focus-visible:ring-2 focus-visible:ring-neon-cyan"
      >
        {t("optimizer.negotiation.resultTitle")}
      </h3>
      <p className="text-sm text-fg-muted">
        {t("optimizer.negotiation.summary", {
          rounds: formatNumber(result.rounds),
          messages: formatNumber(transcript.length),
          ms: formatDecimal(result.elapsedMs),
        })}
      </p>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatTile label={t("optimizer.negotiation.rounds")} value={formatNumber(result.rounds)} />
        <StatTile label={t("optimizer.negotiation.messages")} value={formatNumber(transcript.length)} tone="magenta" />
        <StatTile label={t("optimizer.negotiation.total")} value={formatPrice(result.build.total)} tone="green" />
        <StatTile label={t("optimizer.negotiation.elapsed")} value={`${formatDecimal(result.elapsedMs)} ms`} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="space-y-4 min-w-0">
          <Panel padding="md">
            <h4 className="font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted mb-2">
              {t("optimizer.negotiation.agentsTitle")}
            </h4>
            <ul className="space-y-2 text-sm">
              {result.agents.map((agent) => (
                <li key={agent.name} className="flex flex-wrap items-baseline gap-2">
                  <span className="font-display font-semibold">{agent.name}</span>
                  <Chip tone={agent.kind.toLowerCase().includes("buy") ? "magenta" : "cyan"}>{agent.kind}</Chip>
                  {agent.componentTypes.length > 0 && (
                    <span className="text-xs text-fg-muted">
                      {t("optimizer.negotiation.agentTypes", {
                        types: agent.componentTypes.map((type) => componentTypeLabel(type)).join(", "),
                      })}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </Panel>

          <Panel padding="none" className="overflow-hidden">
            <ul>
              {result.build.items.map((item) => (
                <BuildItemRow key={item.productId} item={item} />
              ))}
            </ul>
          </Panel>
        </div>

        <Panel padding="md" className="min-w-0">
          <h4 id="negotiation-transcript" className="font-mono text-[0.7rem] uppercase tracking-widest2 text-fg-muted mb-3">
            {t("optimizer.negotiation.transcriptTitle")}
          </h4>
          <ol
            aria-label={t("optimizer.negotiation.transcriptLabel")}
            className="relative border-l border-line/70 ml-2 space-y-3"
            data-testid="negotiation-transcript"
          >
            {transcript.map((message) => (
              <TranscriptEntry key={message.seq} message={message} />
            ))}
          </ol>
        </Panel>
      </div>
    </div>
  );
}

function TranscriptEntry({ message }: { message: FipaMessage }) {
  const { t } = useTranslation();
  const described = describeAclContent(message.performative, message.content);
  const params = Object.fromEntries(
    Object.entries(described.params).map(([k, v]) =>
      // Los montos van con el formato de precio del idioma; el id de producto, tal cual.
      [k, typeof v === "number" && k !== "id" ? formatPrice(v) : v],
    ),
  );
  const contentText = t(`optimizer.negotiation.content.${described.key}`, params);
  const key = performativeKey(message.performative);
  const label = key ? t(`optimizer.negotiation.performatives.${key}`) : message.performative;

  return (
    <li className="pl-4 relative">
      <span aria-hidden className="absolute -left-[5px] top-2 w-2.5 h-2.5 rounded-full bg-neon-cyan/80" />
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-mono text-fg-muted">{t("optimizer.negotiation.seq", { seq: message.seq })}</span>
        <Chip tone={performativeTone(message.performative)}>
          {label}
          <span className="sr-only"> ({message.performative})</span>
        </Chip>
        <span className="font-mono text-fg-muted ml-auto">
          {t("optimizer.negotiation.at", { ms: formatDecimal(message.atMs, 1) })}
        </span>
      </div>
      <p className="text-sm mt-1">
        <span className="font-semibold">{message.sender}</span>{" "}
        <span className="text-fg-muted">
          <span aria-hidden>→</span>
          <span className="sr-only">{t("optimizer.negotiation.to")}</span>
        </span>{" "}
        <span className="font-semibold">{message.receivers.join(", ")}</span>
      </p>
      <p className="text-sm text-fg-muted leading-snug">{contentText}</p>
      {message.inReplyTo && (
        <p className="text-[0.7rem] font-mono text-fg-muted">
          {t("optimizer.negotiation.inReplyTo", { id: message.inReplyTo })}
        </p>
      )}
    </li>
  );
}
