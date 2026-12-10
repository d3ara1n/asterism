import { TooltipHint, ToolHeader, ToolScrollArea, useToolResourceSubject, CodeSections, cn } from "@asterism-app/sdk/ui";
import type { ReactNode } from "react";
import { FileSearch, TextSearch } from "lucide-react";
import { toolRenderer, useI18n, type ToolRenderProps } from "@asterism-app/sdk/renderer";
import { filesystemMessages as messages } from "../messages/filesystem";
import { textMessages } from "../messages/text";
import { inputText, searchHeaderSummary } from "../shared/tool-preview";
import { TOOL_BODY_LINE_LIMIT } from "../shared/tool-body";
import { DirectoryFind, DirectoryGrep, type FindResult, type GrepResult, type SearchStopReason } from "./search-contract";
import { searchSummary } from "./search-presentation";
import { displayPath, grepFiles, searchEntries, searchFilters, searchOptions, type GrepFile, type SearchOption } from "./search-layout";
import shared from "../shared/shared.module.css";
import styles from "./filesystem.module.css";

type Props = ToolRenderProps<FindResult | GrepResult>;

const stopMessages = {
  limit: messages.toolSearchLimit,
  output_bytes: messages.toolSearchOutputBytes,
  record_bytes: messages.toolSearchRecordBytes,
} satisfies Record<Exclude<SearchStopReason, null>, typeof messages.toolSearchLimit>;
const flagMessages = {
  literal: messages.toolSearchOptionLiteral,
  ignoreCase: messages.toolSearchOptionIgnoreCase,
  word: messages.toolSearchOptionWord,
  hidden: messages.toolSearchOptionHidden,
  noIgnore: messages.toolSearchOptionNoIgnore,
} satisfies Record<Extract<SearchOption, { kind: "flag" }>["flag"], typeof messages.toolSearchLimit>;

function Header(props: Props & { grep?: boolean }) {
  const i18n = useI18n(), data = props.result?.data;
  const path = inputText(props.target, "path");
  const summary = searchHeaderSummary(path && path !== "." ? path : undefined, inputText(props.args, "pattern"));
  const counts = data && searchSummary(data);
  const truncated = counts ? !counts.complete : false;
  return <ToolHeader label={i18n.text(props.grep ? messages.toolDirectoryGrep : messages.toolDirectoryFind)}
    subject={useToolResourceSubject(props.invocation.resource)}
    summary={summary && <TooltipHint content={summary}><span className={shared.mono}>{summary}</span></TooltipHint>}
    meta={counts && [
      counts.matches !== null && i18n.formatMessage(messages.toolSearchMatches, { count: counts.matches, truncated }),
      i18n.formatMessage(messages.toolSearchFiles, { count: counts.files, truncated }),
    ].filter(Boolean).join(" · ")} />;
}
function FindHeader(props: ToolRenderProps<FindResult>) { return <Header {...props} />; }
function GrepHeader(props: ToolRenderProps<GrepResult>) { return <Header {...props} grep />; }

export function SearchOptions({ args, target }: { args: Props["args"]; target: Props["target"] }) {
  const i18n = useI18n();
  const options = searchOptions(args, target);
  if (!options.length) return null;
  const label = (option: SearchOption): ReactNode => {
    switch (option.kind) {
      case "mode": return i18n.text(option.value === "files" ? messages.toolSearchOptionFiles : messages.toolSearchOptionCount);
      case "flag": return i18n.text(flagMessages[option.flag]);
      case "context": return i18n.formatMessage(messages.toolSearchOptionContext, { count: option.value });
      case "limit": return i18n.formatMessage(messages.toolSearchOptionLimit, { count: option.value });
      case "glob": return <span className={shared.mono}>{option.value}</span>;
    }
  };
  return <p className={cn("type-caption", styles.searchOptions)}>
    {options.map((option, index) => <span key={index}>{index > 0 && " · "}{label(option)}</span>)}
  </p>;
}

/** Every file is one row at the same depth: the relative path names its location, so nesting would only repeat it. */
function GrepFileRow({ file, name }: { file: GrepFile; name: string }) {
  const i18n = useI18n();
  return <div className={shared.stackXs}>
    <p className={styles.grepFileHeader}>
      <TooltipHint content={file.path}><span className={shared.truncate}>{name}</span></TooltipHint>
      <span className={cn("type-caption", styles.grepFileCount)}>{file.matches}</span>
    </p>
    <CodeSections sections={file.segments} filename={file.path} className={styles.grepCodeSections} />
    {file.omitted > 0 && <p className={cn("type-caption", styles.grepOmitted)}>{i18n.formatMessage(textMessages.toolTextPreviewOmitted, { count: file.omitted })}</p>}
  </div>;
}

function Results({ data, selection }: { data: FindResult | GrepResult; selection: Props["target"] }) {
  const i18n = useI18n();
  const path = (value: string) => displayPath(data.path, value);
  const summary = searchSummary(data);
  const filters = searchFilters(selection);
  let content: ReactNode, omitted = 0;
  if ("rows" in data && data.mode === "content") {
    const listing = searchEntries(grepFiles(data.rows, TOOL_BODY_LINE_LIMIT), file => path(file.path), TOOL_BODY_LINE_LIMIT);
    omitted = listing.omitted;
    content = <div className={shared.toolStackSpacious}>
      {listing.entries.map(entry => <GrepFileRow key={entry.path} file={entry.item} name={entry.path} />)}
    </div>;
  } else if ("rows" in data) {
    const listing = searchEntries(data.files, file => path(file.path), TOOL_BODY_LINE_LIMIT);
    omitted = listing.omitted;
    content = <div className={shared.stackSm}>
      {listing.entries.map(entry => <div key={entry.path} className={styles.grepFilesEntry}>
        <span className={styles.grepFilesPath}>{entry.path}</span>
        {entry.item.count !== null && <span className={cn("type-caption", styles.grepFileCount)}>{entry.item.count}</span>}
      </div>)}
    </div>;
  } else {
    const listing = searchEntries(data.files, path, TOOL_BODY_LINE_LIMIT);
    omitted = listing.omitted;
    content = <div className={shared.stackXs}>
      {listing.entries.map(entry => <span key={entry.path} className={shared.breakAll}>{entry.path}</span>)}
    </div>;
  }
  return <>
    {summary.empty === null ? <ToolScrollArea className={shared.toolScrollTall}>{content}</ToolScrollArea> : <p className="type-caption">{i18n.text(summary.empty === "incomplete"
      ? messages.toolSearchEmptyIncomplete : summary.unit === "rows" ? messages.toolSearchNoLines : messages.directoryNoMatches)}</p>}
    {summary.empty === "no_matches" && filters && <p className={cn("type-caption", shared.muted)}>
      {i18n.formatMessage(messages.toolSearchFiltered, { filters })}</p>}
    {omitted > 0 && <p className="type-caption">{i18n.formatMessage(messages.toolSearchFilesOmitted, { count: omitted })}</p>}
    {data.stopReason !== null && <p className="type-caption">{i18n.formatMessage(stopMessages[data.stopReason], { unit: summary.unit })}</p>}
  </>;
}

/** Shared by execution and final states: first lists arguments differing from defaults, then appends grouped results when they arrive. */
function Body({ args, target, result }: Props) {
  const data = result?.data;
  const options = searchOptions(args, target);
  if (!data && !options.length) return null;
  return <div className={shared.toolStack}>
    <SearchOptions args={args} target={target} />
    {data && <Results data={data} selection={"rows" in data ? target : args} />}
  </div>;
}

export const findViews = {
  input: { headerRenderer: FindHeader },
  execution: { headerRenderer: FindHeader, bodyRenderer: Body },
  result: { headerRenderer: FindHeader, bodyRenderer: Body },
};
export const grepViews = {
  input: { headerRenderer: GrepHeader },
  execution: { headerRenderer: GrepHeader, bodyRenderer: Body },
  result: { headerRenderer: GrepHeader, bodyRenderer: Body },
};

export const searchToolRenderers = [
  toolRenderer(DirectoryFind, {
    label: messages.toolDirectoryFind, icon: <FileSearch size={14} />,
    ...findViews,
  }),
  toolRenderer(DirectoryGrep, {
    label: messages.toolDirectoryGrep, icon: <TextSearch size={14} />,
    ...grepViews,
  }),
];
