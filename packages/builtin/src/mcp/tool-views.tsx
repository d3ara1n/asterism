import { TooltipHint, ToolHeader, ToolScrollArea, StreamingPreview, characterCount, cn, formatCount, mcpMessages as messages } from "@asterism-app/sdk/ui";
import type { ReactNode } from "react";
import { z } from "zod";
import { FileSearch, ListTree, Plug, Search, Zap } from "lucide-react";
import { toolRenderer, useI18n, useRendererResource, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import type { Json, UiText } from "@asterism-app/sdk/contracts";
import { McpList, McpSearch, McpInspect, McpConnect, McpCall, type McpCallData } from "./contract";
import { connectionPhases } from "@asterism-app/sdk/contracts";
import { textMessages } from "../messages/text";
import { inputField, inputText, toolTextTail } from "../shared/tool-preview";
import { settledBodyViews } from "../shared/tool-views";
import { FilePreview } from "../shared/attachments";
import { extraStructured, displayText } from "./content";
import { Instructions, PageNote, ServerItem, ServerItems, ToolList, type ServerSummaryData, type ToolEntryData } from "./views";
import shared from "../shared/shared.module.css";
import styles from "./mcp.module.css";

// --- Display parsing of saved results: permissive fields; unrecognized results retain only raw details ---

const serverSchema = z.object({
  name: z.string(), enabled: z.boolean(), connection: z.enum(connectionPhases),
  indexed: z.boolean(), tool_count: z.number(), error: z.string().nullable().optional(),
});
const toolSchema = z.object({ name: z.string(), title: z.string().optional(), description: z.string().optional(), server: z.string().optional() });
const pageSchema = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), total: z.number() });
const listSchema = z.union([pageSchema(toolSchema).extend({ server: serverSchema }), pageSchema(serverSchema)]);
const searchSchema = z.object({
  matches: pageSchema(toolSchema),
  unindexed_servers: z.array(z.object({ name: z.string() })).default([]),
});
const parameterSchema = z.object({ type: z.unknown().optional(), description: z.string().optional() }).passthrough();
const inspectSchema = z.object({
  description: z.string().optional(), server_instructions: z.string().optional(),
  inputSchema: z.object({ properties: z.record(z.string(), parameterSchema).optional(), required: z.array(z.string()).optional() }).passthrough().optional(),
});

function toSummary(server: z.infer<typeof serverSchema>): ServerSummaryData {
  return { name: server.name, enabled: server.enabled, connection: server.connection, indexed: server.indexed, toolCount: server.tool_count, error: server.error ?? null };
}
function toTool(tool: z.infer<typeof toolSchema>, withServer: boolean): ToolEntryData {
  return { name: tool.name, title: tool.title, description: tool.description || undefined, server: withServer ? tool.server : undefined };
}
function parameterType(type: unknown) {
  return typeof type === "string" ? type : Array.isArray(type) ? type.filter(item => typeof item === "string").join(" | ") : undefined;
}
const parse = <T extends z.ZodType>(schema: T, data: Json | undefined) => {
  const parsed = schema.safeParse(data);
  return parsed.success ? parsed.data as z.infer<T> : undefined;
};

function Empty({ text }: { text: UiText }) {
  return <p className={cn("type-caption", shared.muted)}>{useI18n().text(text)}</p>;
}

// --- Headers: server subject, tool or query summary, and trailing counts or progress ---

/** Every MCP Host shares one server collection; the server, rather than the host resource, identifies the target. */
function ToolTargetHeader({ label, tool, meta }: { label: string; tool: string | undefined; meta?: ReactNode }) {
  const split = tool?.indexOf("/") ?? -1;
  const server = tool && split > 0 ? tool.slice(0, split) : undefined;
  const name = tool && split > 0 ? tool.slice(split + 1) : tool;
  return <ToolHeader label={label} subject={server && <span className={shared.mono}>{server}</span>}
    summary={name && <TooltipHint content={tool}><span className={shared.mono}>{name}</span></TooltipHint>} meta={meta} />;
}

function ListHeader(props: ToolRenderProps) {
  const i18n = useI18n(), data = parse(listSchema, props.result?.data), server = inputText(props.args, "server_id");
  return <ToolHeader label={i18n.text(messages.list)} subject={server && <span className={shared.mono}>{server}</span>}
    meta={data && i18n.formatMessage("server" in data ? messages.tools : messages.serverCount, { count: data.total })} />;
}
function SearchHeader(props: ToolRenderProps) {
  const i18n = useI18n(), data = parse(searchSchema, props.result?.data);
  const server = inputText(props.args, "server_id"), query = inputText(props.args, "query");
  return <ToolHeader label={i18n.text(messages.search)}
    subject={server && <span className={shared.mono}>{server}</span>} summary={query}
    meta={data && i18n.formatMessage(messages.matchCount, { count: data.matches.total })} />;
}
function InspectHeader(props: ToolRenderProps) {
  const i18n = useI18n(), data = parse(inspectSchema, props.result?.data), tool = inputText(props.args, "tool_id");
  return <ToolTargetHeader label={i18n.text(messages.inspect)} tool={tool}
    meta={data && i18n.formatMessage(messages.parameterCount, { count: Object.keys(data.inputSchema?.properties ?? {}).length })} />;
}
function ConnectHeader(props: ToolRenderProps) {
  const i18n = useI18n(), data = parse(serverSchema, props.result?.data), server = inputText(props.args, "server_id");
  return <ToolHeader label={i18n.text(messages.connectTool)} subject={server && <span className={shared.mono}>{server}</span>}
    meta={data?.indexed && i18n.formatMessage(messages.tools, { count: data.tool_count })} />;
}

/** Shows remote progress during execution; summarizes returned character and file counts after completion. The header always retains the called tool's handle. */
function CallHeader(props: ToolRenderProps<McpCallData>) {
  const { args, phase, result } = props;
  const i18n = useI18n(), data = result?.data, tool = inputText(args, "tool_id");
  const progress = phase === "executing" ? data?.progress : undefined;
  const text = phase === "settled" && data ? data.parts.reduce((total, part) => total + (part.kind === "text" ? characterCount(part.text) : 0), 0) : 0;
  const files = phase === "settled" && data ? data.parts.filter(part => part.kind === "file").length : 0;
  const summary = [text > 0 && i18n.formatMessage(textMessages.toolTextCharacters, { count: formatCount(text) }),
    files > 0 && i18n.formatMessage(messages.fileCount, { count: files })].filter(Boolean).join(" · ");
  return <ToolTargetHeader label={i18n.text(messages.call)} tool={tool}
    meta={progress ? `${progress.completed}${progress.total !== undefined ? ` / ${progress.total}` : ""}` : summary || undefined} />;
}

// --- Catalog tool body: consumes saved results and explicitly explains empty results ---

function ListBody({ result }: ToolRenderProps) {
  const data = parse(listSchema, result?.data);
  if (!data) return null;
  if (!("server" in data)) return data.items.length
    ? <div className={shared.stackSm}>
      <PageNote shown={data.items.length} total={data.total} />
      <ToolScrollArea><ServerItems servers={data.items.map(server => toSummary(server))} /></ToolScrollArea>
    </div>
    : <Empty text={messages.empty} />;
  return <div className={shared.toolStack}>
    <ServerItem server={toSummary(data.server)} />
    {!data.server.indexed ? <Empty text={messages.unindexedHint} />
      : data.items.length ? <>
        <PageNote shown={data.items.length} total={data.total} />
        <ToolScrollArea><ToolList tools={data.items.map(tool => toTool(tool, false))} /></ToolScrollArea>
      </> : <Empty text={messages.noTools} />}
  </div>;
}

function SearchBody({ result }: ToolRenderProps) {
  const i18n = useI18n(), data = parse(searchSchema, result?.data);
  if (!data) return null;
  const { items, total } = data.matches;
  return <div className={shared.toolStack}>
    {items.length ? <>
      <PageNote shown={items.length} total={total} />
      <ToolScrollArea><ToolList tools={items.map(tool => toTool(tool, true))} /></ToolScrollArea>
    </> : <Empty text={messages.noMatches} />}
    {data.unindexed_servers.length > 0 && <p className={cn("type-caption", shared.muted)}>
      {i18n.formatMessage(messages.unindexedServers, { names: data.unindexed_servers.map(server => server.name).join(", ") })}
    </p>}
  </div>;
}

function InspectBody({ result }: ToolRenderProps) {
  const i18n = useI18n(), data = parse(inspectSchema, result?.data);
  if (!data) return null;
  const params = Object.entries(data.inputSchema?.properties ?? {});
  const required = data.inputSchema?.required ?? [];
  return <div className={styles.inspectBody}>
    {data.description && <ToolScrollArea><p className={cn("type-caption", shared.preWrap)}>{data.description}</p></ToolScrollArea>}
    <div className={shared.stackSm}>
      <p className="type-label">{i18n.text(messages.parameters)}</p>
      {params.length ? <ToolScrollArea><ul className={shared.toolStack}>
        {params.map(([name, param]) => {
          const type = parameterType(param.type);
          return <li key={name} className={styles.paramItem}>
            <span className={cn("type-code", styles.paramHeader)}>
              <span>{name}</span>
              {type && <span className={shared.muted}>{type}</span>}
              {required.includes(name) && <span className={shared.muted}>*</span>}
            </span>
            {param.description && <TooltipHint content={param.description}><span className={cn("type-caption", styles.paramDescription)}>{param.description}</span></TooltipHint>}
          </li>;
        })}
      </ul></ToolScrollArea> : <Empty text={messages.noParameters} />}
    </div>
    {data.server_instructions && <Instructions text={data.server_instructions} />}
  </div>;
}

function ConnectBody({ result }: ToolRenderProps) {
  const data = parse(serverSchema, result?.data);
  return data ? <ServerItem server={toSummary(data)} /> : null;
}

// --- Call body: arguments, progress, and remotely returned content ---

function Section({ label, children }: { label: UiText; children: ReactNode }) {
  return <section className={styles.callSection}>
    <h4 className="type-caption">{useI18n().text(label)}</h4>
    {children}
  </section>;
}
const codeBlock = cn("type-code", styles.codeBlock);

/** Arguments come from the call itself; results show text and files in part order, appending structured output only when the text contains no equivalent JSON. */
function CallBody({ args, phase, result }: ToolRenderProps<McpCallData>) {
  const i18n = useI18n(), object = useRendererResource();
  const callArguments = inputField(args, "arguments");
  if (phase === "input") return callArguments !== undefined ? <StreamingPreview>
    <pre className={codeBlock}>{toolTextTail(JSON.stringify(callArguments, null, 2))}</pre>
  </StreamingPreview> : null;
  const data = result?.data, settled = phase === "settled";
  const progress = !settled ? data?.progress?.message : undefined;
  const extra = settled && data ? extraStructured(data) : null;
  return <div className={shared.toolStackSpacious}>
    {data && <p className={cn("type-caption", styles.callTarget)}>{data.serverName} · <span className="type-code">{data.toolName}</span></p>}
    {callArguments !== undefined && <Section label={messages.arguments}>
      <ToolScrollArea><pre className={codeBlock}>{JSON.stringify(callArguments, null, 2)}</pre></ToolScrollArea>
    </Section>}
    {progress && <p className={cn("type-caption", shared.muted)}>{progress}</p>}
    {settled && data && <Section label={messages.output}>
      {data.parts.length || extra ? <ToolScrollArea><div className={shared.toolStack}>
        {data.parts.map((part, index) => part.kind === "text"
          ? <pre key={index} className={codeBlock}>{displayText(part.text)}</pre>
          : <FilePreview key={index} part={part} content={object.content} />)}
      </div></ToolScrollArea> : <p className={cn("type-caption", shared.muted)}>{i18n.text(messages.noContent)}</p>}
    </Section>}
    {extra && <Section label={messages.structured}><ToolScrollArea><pre className={codeBlock}>{JSON.stringify(extra.value, null, 2)}</pre></ToolScrollArea></Section>}
  </div>;
}

const callView = { headerRenderer: CallHeader, bodyRenderer: CallBody };

export const mcpToolRenderers = [
  toolRenderer(McpList, { label: messages.list, icon: <ListTree size={14} />, ...settledBodyViews(ListHeader, ListBody) }),
  toolRenderer(McpSearch, { label: messages.search, icon: <Search size={14} />, ...settledBodyViews(SearchHeader, SearchBody) }),
  toolRenderer(McpInspect, { label: messages.inspect, icon: <FileSearch size={14} />, ...settledBodyViews(InspectHeader, InspectBody) }),
  toolRenderer(McpConnect, { label: messages.connectTool, icon: <Plug size={14} />, ...settledBodyViews(ConnectHeader, ConnectBody) }),
  toolRenderer(McpCall, { label: messages.call, icon: <Zap size={14} />, input: { ...callView, streaming: ({ args }) => inputField(args, "arguments") !== undefined }, execution: callView, result: callView }),
];
