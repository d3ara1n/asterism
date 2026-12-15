import { TooltipHint } from "@asterism-app/ui/tooltip-hint";
import { useState } from "react";
import type { UiMessage } from "@asterism-app/sdk/contracts";
import { formatCount } from "@asterism-app/ui/format-count";
import { Check, Download } from "lucide-react";
import type { ModelParameterField, ModelParameters, ModelParameterUpdate } from "@asterism-app/runtime/shared/configuration";
import { modelCatalogMessages as messages } from "@asterism-app/runtime/shared/model-catalog-messages";
import { parameterModelId } from "@asterism-app/runtime/shared/model-catalog-id";
import { providersMessages } from "../../messages/providers";
import { modelCostMessages } from "../../messages/model-cost";
import { useI18n } from "../../shared/i18n";
import { Alert, AlertDescription } from "@asterism-app/ui/ui/alert";
import { Badge } from "@asterism-app/ui/ui/badge";
import { Item, ItemActions, ItemContent, ItemDescription, ItemFooter, ItemTitle } from "@asterism-app/ui/ui/item";
import { StatefulButton } from "@asterism-app/ui/ui/stateful-button";
import { useConfigurationAction } from "./state";

const fieldLabels: Record<ModelParameterField, UiMessage> = {
  contextWindow: providersMessages.contextWindow, maxOutputTokens: providersMessages.maximumOutputTokens,
  reasoning: providersMessages.reasoning, tools: providersMessages.toolCalls, thinkingLevels: providersMessages.availableThinkingLevels, inputModalities: providersMessages.inputModalities,
  cost: modelCostMessages.title,
};
const modalityLabels = {
  text: modelCostMessages.text, image: modelCostMessages.image, audio: modelCostMessages.audio,
  video: modelCostMessages.video, document: providersMessages.documentInput,
};

/** The applied catalog model: identity, notable facts, and fields left unchanged because the catalog lacks them. */
function CatalogModelCard({ report: { model, parameters, unfilled } }: { report: ModelParameterUpdate }) {
  const i18n = useI18n();
  const facts = [
    parameters.contextWindow && i18n.formatMessage(messages.context, { count: formatCount(parameters.contextWindow) }),
    parameters.generation.maxOutputTokens && i18n.formatMessage(messages.output, { count: formatCount(parameters.generation.maxOutputTokens) }),
    parameters.capabilities.reasoning && i18n.text(providersMessages.reasoning),
    parameters.capabilities.tools && i18n.text(providersMessages.toolCalls),
    model.inputModalities.length > 1 && model.inputModalities.map(modality => i18n.text(modalityLabels[modality])).join(" · "),
    model.openWeights && i18n.text(messages.openWeights),
  ].filter(fact => typeof fact === "string");
  return <Item size="sm" role="status" className="surface-group">
    <ItemContent className="min-w-0 gap-0.5">
      <ItemTitle>{model.name}</ItemTitle>
      <ItemDescription className="truncate font-mono text-xs">{model.id}</ItemDescription>
    </ItemContent>
    <ItemActions>
      <Badge variant="success"><Check aria-hidden="true" />{i18n.text(messages.applied)}</Badge>
    </ItemActions>
    {(facts.length > 0 || model.releaseDate) && <ItemFooter className="flex-wrap justify-start">
      {facts.map(fact => <Badge key={fact} variant="secondary" className="font-normal">{fact}</Badge>)}
      {model.releaseDate && <span className="type-caption">{i18n.formatMessage(messages.released, { date: model.releaseDate })}</span>}
    </ItemFooter>}
    {unfilled.length > 0 && <ItemFooter className="flex-wrap justify-start">
      <span className="type-caption">{i18n.text(messages.missing)}</span>
      {unfilled.map(field => <Badge key={field} variant="outline" className="border-warning/50 font-normal text-warning">
        {i18n.text(fieldLabels[field])}</Badge>)}
    </ItemFooter>}
  </Item>;
}

/** Parameter fetching and result display in model settings; subsequent configuration reads do not clear failures. */
export function useModelParameters(modelId: string, disabled: boolean, onFetched: (parameters: ModelParameters) => void) {
  const i18n = useI18n();
  const { run, busy: pending, error } = useConfigurationAction("inline");
  const [report, setReport] = useState<ModelParameterUpdate | null>(null);
  const lookupId = parameterModelId(modelId.trim());
  const fetchParameters = async () => {
    if (!lookupId || pending || disabled) return;
    setReport(null);
    const response = await run({ type: "languageModel.parameters", modelId });
    if (!response?.parameterUpdate) return;
    setReport(response.parameterUpdate);
    onFetched(response.parameterUpdate.parameters);
  };
  return {
    pending,
    hint: lookupId ? i18n.formatMessage(messages.lookupHint, { modelId: lookupId }) : undefined,
    action: <TooltipHint content={i18n.text(messages.fetchTitle)}><StatefulButton type="button" size="sm" variant="outline" busy={pending} disabled={!lookupId || disabled}
      busyLabel={i18n.text(messages.fetching)} onClick={() => void fetchParameters()}>
      <Download data-icon="inline-start" />
      {i18n.text(messages.fetch)}
    </StatefulButton></TooltipHint>,
    feedback: error
      ? <Alert role="alert" variant="destructive"><AlertDescription>{i18n.text(error)}</AlertDescription></Alert>
      : report && <CatalogModelCard report={report} />,
  };
}
