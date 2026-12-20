import { z } from "zod";
import { defineRecord } from "./records.ts";
import { jsonSchema } from "./json.ts";

/** A new resource identity, including template instances. data is the resource's encoded creation state. */
export const ResourceCreated = defineRecord("resource_created", {
  preview: "omit",
  schema: z.object({
    id: z.string(),
    type: z.string().min(1),
    title: z.string(),
    data: jsonSchema,
  }),
});

/** A title assignment on the resource's history path. */
export const ResourceRenamed = defineRecord("resource_renamed", {
  preview: "omit",
  schema: z.object({ id: z.string(), title: z.string() }),
});

/** Removal from the current history path; the resource identity and earlier records remain in history. */
export const ResourceRemoved = defineRecord("object_removed", {
  preview: "omit",
  schema: z.object({ id: z.string() }),
});

/** id is the resource made available to receiverId; both endpoints are resource identities. */
const linkSchema = z.object({ id: z.string(), receiverId: z.string() });
export const ResourceAttached = defineRecord("resource_attached", { preview: "omit", schema: linkSchema });
export const ResourceDetached = defineRecord("resource_detached", { preview: "omit", schema: linkSchema });

/** Model-facing notification for a change to a receiver's incoming links. */
export function resourceLinkNotice(contract: typeof ResourceAttached | typeof ResourceDetached, resource: { id: string; kind: string; title: string }): string {
  const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&apos;");
  return `<${contract.id} resource_id="${escape(resource.id)}" type="${escape(resource.kind)}" title="${escape(resource.title)}" />`;
}
