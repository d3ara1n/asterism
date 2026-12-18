import { z } from "zod";
import { languageModelInfoSchema } from "@asterism-app/sdk/contracts";
import { builtin } from "@asterism-app/builtin-api/contracts";

export const ListModelsResult = builtin.data("models.list", z.array(z.string())
  .describe("Flat provider/model expressions for configured models whose model and provider are enabled."));
export const GetModelResult = builtin.data("models.get", languageModelInfoSchema.omit({ compaction: true, protocol: true })
  .describe("Configured model identity, name, context window, price table, maximum output tokens, and reasoning, tool, thinking level, and input modality capabilities. Null values mean unknown."));
