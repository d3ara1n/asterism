import type { IconName } from "../components/icons";

export const locales = ["en", "zh"] as const;
export type Locale = (typeof locales)[number];

export const repoUrl = "https://github.com/d3ara1n/asterism";
export const releasesUrl = `${repoUrl}/releases`;
export const sdkUrl = `${repoUrl}/tree/main/packages/sdk`;
export const authorUrl = "https://dearain.dev";

export interface PlatformAsset {
  id: "mac" | "win" | "linux";
  os: string;
  arch: string;
  type: string;
  asset: string;
}

/** Labels inside the mock application window. Interface labels mirror the app's own English and Chinese strings. */
interface DemoUi {
  sessionTitle: string;
  home: string;
  conversations: string;
  folders: string;
  recent: string;
  noFolder: string;
  folderName: string;
  sessions: string[];
  looseSessions: string[];
  add: string;
  layout: string;
  access: string;
  objects: string;
  history: string;
  menuAgents: string;
  menuResources: string;
  kinds: {
    agent: string;
    directory: string;
    note: string;
    terminal: string;
    web: string;
    mcp: string;
    pool: string;
    todo: string;
    manual: string;
  };
  writer: string;
  reviewer: string;
  role: string;
  noteTitle: string;
  noteHeading: string;
  noteLines: string[];
  placeholder: string;
  saveDraft: string;
  workingHint: string;
  sessionSource: string;
  pause: string;
  play: string;
  emptyConversation: string;
  readText: string;
  send: string;
  accepted: string;
  prompt: string;
  reply: string;
  incoming: string;
  review: string;
  followUp: string;
  revised: string;
  accessTitle: string;
  byReceiver: string;
  byResource: string;
  recipient: string;
  canAccess: string;
  linked: string;
  notLinked: string;
  accessBoundary: string;
  main: string;
  branch: string;
  allRecords: string;
  searchHistory: string;
  sessionStart: string;
  you: string;
  continueHere: string;
  branchesHere: string;
}

export type ParadigmId = "fanout" | "supervisor" | "router" | "peer" | "scheduled";

export interface ParadigmLinkRow {
  who: string;
  what: string[];
  /** Indicates reverse exposure where a resource wakes or publishes an agent. */
  trigger?: boolean;
  /** Canvas node and link IDs highlighted when hovering or focusing this row. */
  focusNodes: string[];
  focusLinks: string[];
}

export interface Paradigm {
  id: ParadigmId;
  /** Short paradigm name for the navigation row. */
  nav: string;
  /** Eyebrow label naming the paradigm pattern. */
  eyebrow: string;
  /** Core structural headline of the paradigm. */
  headline: string;
  /** Real user need grounded in everyday work. */
  need: string;
  /** Visibility and exposure topology on the canvas. */
  topology: ParadigmLinkRow[];
  /** Concise explanation of why this composition works. */
  body: string;
  /** Caption below the main MockCanvas. */
  canvasCaption: string;
  /** Accessible description of the MockCanvas. */
  canvasLabel: string;
  /** Captions for the two detail MockCards beneath the canvas. */
  detailCaptions: [string, string];
  /** Industry pattern or product paradigm reference. */
  origin?: { prefix: string; label: string; url?: string };
}

export interface ParadigmScenes {
  kinds: {
    agent: string;
    directory: string;
    note: string;
    web: string;
    pool: string;
    timer: string;
    alarm: string;
    todo: string;
    mesh: string;
    chat: string;
  };
  fanout: {
    webQuery: string;
    webSources: { title: string; domain: string }[];
    poolTitle: string;
    leadTitle: string;
    tasks: { title: string; status: "done" | "running"; badge: string; detail: string }[];
    leadPrompt: string;
    leadToolLabel: string;
    leadToolBadge: string;
    leadToolMeta: string;
    leadReply: string;
    leadDetailReply: string;
  };
  supervisor: {
    workerTitle: string;
    supervisorTitle: string;
    goalTitle: string;
    goalHeading: string;
    goalLines: string[];
    timerTitle: string;
    timerTime: string;
    timerBadge: string;
    timerMsg: string;
    timerMeta: string;
    workerTool: string;
    workerReport: string;
    supCheckTool: string;
    supFailBadge: string;
    supRejectReply: string;
    supWorkerFix: string;
    supPassBadge: string;
    supAcceptReply: string;
    badgeRejected: string;
    badgeAccepted: string;
  };
  router: {
    todoTitle: string;
    routerTitle: string;
    meshTitle: string;
    meshCount: string;
    todos: { title: string; state: "open" | "claimed" | "done"; assignee?: string }[];
    members: { name: string; session: string; badge: string; active?: boolean }[];
    routerIncomingFrom: string;
    routerIncomingText: string;
    routerToolLabel: string;
    routerToolBadge: string;
    routerReply: string;
    workerTitle: string;
    workerSessionBadge: string;
    workerIncomingText: string;
    workerToolLabel: string;
    workerToolBadge: string;
    workerReply: string;
  };
  peer: {
    archTitle: string;
    implTitle: string;
    noteTitle: string;
    noteHeading: string;
    noteLines: string[];
    archIncomingText: string;
    archToolLabel: string;
    archToolBadge: string;
    archReply: string;
    implIncomingText: string;
    implToolLabel: string;
    implToolBadge: string;
    implSendLabel: string;
    implSendMeta: string;
    implReply: string;
  };
  scheduled: {
    agentTitle: string;
    webQuery: string;
    webSources: { title: string; domain: string }[];
    chatTitle: string;
    chatProvider: string;
    chatAccount: string;
    chatSender: string;
    chatTime: string;
    chatHeading: string;
    chatLines: string[];
    alarmTitle: string;
    alarmTime: string;
    alarmBadge: string;
    alarmMsg: string;
    alarmMeta: string;
    agentIncomingFrom: string;
    agentIncomingText: string;
    agentSearchTool: string;
    agentSendTool: string;
    agentReply: string;
  };
}

interface Content {
  htmlLang: string;
  title: string;
  description: string;
  skipToContent: string;
  nav: {
    source: string;
    switchLabel: string;
    switchName: string;
  };
  hero: {
    lede: string;
    sublede: string;
    download: string;
    source: string;
  };
  demo: {
    label: string;
    chapters: { title: string; body: string }[];
    ui: DemoUi;
  };
  askAgent: {
    title: string;
    body: string;
    tabsLabel: string;
    copy: string;
    copied: string;
    source: string;
    /** `{url}` in a prompt is replaced with the absolute URL of the article. */
    tabs: { id: string; label: string; prompt: string; hint: string }[];
  };
  paradigms: {
    title: string;
    body: string;
    topologyTitle: string;
    topologyHint: string;
    label: string;
    previous: string;
    next: string;
    items: Paradigm[];
    scenes: ParadigmScenes;
  };
  workflows: {
    title: string;
    emphasis: string;
    examples: string;
    customization: string;
    rolesTitle: string;
    rolesBody: string;
    importPath: string;
    codex: string;
    opencode: string;
    hermes: string;
    openclaw: string;
    /** Precedes each role's upstream repository, version and license. */
    adaptedFrom: string;
    preview: string;
    download: string;
  };
  resources: {
    title: string;
    body: string;
    items: { icon: IconName; kind: string; title: string; meta: string }[];
    plugin: { kind: string; title: string; meta: string };
  };
  plugins: {
    title: string;
    body: string;
    sdkLink: string;
    diagram: {
      builtinTitle: string;
      builtinTag: string;
      builtinItems: string[];
      yoursTitle: string;
      yoursTag: string;
      yoursItems: string[];
      sdkLayer: string;
      hostTitle: string;
      hostItems: string[];
    };
  };
  principles: { term: string; detail: string }[];
  download: {
    title: string;
    recommended: string;
    all: string;
    copy: string;
    copied: string;
    platforms: PlatformAsset[];
    quarantine: { summary: string; body: string };
  };
  footer: {
    author: string;
    releases: string;
    license: string;
  };
}

const basePlatforms = {
  mac: {
    id: "mac" as const,
    os: "macOS",
    type: "DMG",
    asset: "Asterism-mac-arm64.dmg",
  },
  win: {
    id: "win" as const,
    os: "Windows",
    arch: "x64",
    type: "EXE",
    asset: "Asterism-win-x64.exe",
  },
  linux: {
    id: "linux" as const,
    os: "Linux",
    arch: "x86_64",
    type: "AppImage",
    asset: "Asterism-linux-x86_64.AppImage",
  },
};

export const content: Record<Locale, Content> = {
  en: {
    htmlLang: "en",
    title: "Asterism — The Desktop Agent Environment",
    description:
      "Asterism brings agents, files, terminals, and tools onto one desktop canvas. Link each agent to what its task needs, share materials, and hand off work.",
    skipToContent: "Skip to content",
    nav: {
      source: "GitHub",
      switchLabel: "Read in Chinese",
      switchName: "中文",
    },
    hero: {
      lede: "A desktop environment for you and your agents.",
      sublede:
        "Put agents, files, notes, and tools on one canvas. Start with one agent and bring in another when it helps to split the work. They can share materials and hand off tasks while keeping their own conversations.",
      download: "Download",
      source: "View source",
    },
    demo: {
      label: "Animated preview of an Asterism session",
      chapters: [
        { title: "Workbench", body: "Agents, files, and tools share one canvas." },
        { title: "Links", body: "Linked means visible and usable. Nothing else enters the context." },
        { title: "Handoffs", body: "Separate contexts. Work moves along links." },
        { title: "History", body: "Branch from any turn. The old path stays." },
      ],
      ui: {
        sessionTitle: "v0.2 release notes",
        home: "Home",
        conversations: "Conversations",
        folders: "Folders",
        recent: "Recent",
        noFolder: "No folder",
        folderName: "asterism",
        sessions: ["v0.2 release notes", "Plugin loader review", "Terminal resize bug"],
        looseSessions: ["Reading list", "Trip to Kyoto"],
        add: "Add",
        layout: "Layout",
        access: "Access",
        objects: "Objects",
        history: "History",
        menuAgents: "Agents",
        menuResources: "Resources",
        kinds: {
          agent: "Agent",
          directory: "Directory",
          note: "Note",
          terminal: "Terminal",
          web: "Web",
          mcp: "MCP Host",
          pool: "Subagent Pool",
          todo: "Todo List",
          manual: "Manual",
        },
        writer: "Writer",
        reviewer: "Reviewer",
        role: "General",
        noteTitle: "Release brief",
        noteHeading: "v0.2 brief",
        noteLines: ["Lead with visible-is-usable links", "One line per change", "Flag breaking changes"],
        placeholder: "Use @ to add references, or press Ctrl+K for commands.",
        saveDraft: "Save draft",
        workingHint: "The agent is working…",
        sessionSource: "Session",
        pause: "Pause demo",
        play: "Play demo",
        emptyConversation: "Send a message to begin.",
        readText: "Read text",
        send: "Send",
        accepted: "Accepted",
        prompt: "Draft the v0.2 release notes from recent changes.",
        reply: "Drafted three sections: Workbench, Agents, and Directory. One line per change.",
        incoming: "Draft is ready. Please check it against CHANGELOG.md.",
        review: "All 14 entries match. Workbench still needs the template search change.",
        followUp: "Keep it to one short paragraph.",
        revised: "Rewrote it as one paragraph covering all three areas.",
        accessTitle: "Resource access",
        byReceiver: "By receiver",
        byResource: "By resource",
        recipient: "Resource receiving access",
        canAccess: "Writer can access",
        linked: "Linked",
        notLinked: "Not linked",
        accessBoundary: "Requests already in progress keep their original access. Subsequent requests use the updated links.",
        main: "Main",
        branch: "Branch 2",
        allRecords: "All records",
        searchHistory: "Find text, tools or resources",
        sessionStart: "Session start",
        you: "You",
        continueHere: "Continue from here",
        branchesHere: "1 branch from here",
      },
    },
    askAgent: {
      title: "Ask an AI agent.",
      body: "Not reading all that? Copy a prompt and let an AI agent introduce Asterism, then ask it whatever you want to know.",
      tabsLabel: "Prompts",
      copy: "Copy",
      copied: "Copied",
      source: "Read the article the agent reads",
      tabs: [
        {
          id: "tldr",
          label: "TL;DR",
          prompt: "Read {url}. In under 200 words, explain what Asterism is and how working in it differs from an ordinary AI chat, then list its key ideas, one line each. Use only what the article says, and say so when it doesn't cover something. I may ask follow-up questions; answer them from the article and the pages it links to.",
          hint: "Paste into any AI agent that can read a web page.",
        },
        {
          id: "compare",
          label: "Compare",
          prompt: "Read {url}. Compare Asterism with the AI tools I use for agent work today (if you don't know which, ask me first) across: how work is organized, how agents see and use files and tools, working with several agents, history, model setup and compatibility with providers and relays, where data lives, and limitations. Use only what the article says about Asterism, and say so when it doesn't cover something.",
          hint: "Paste into any AI agent, or a coding agent that already knows your setup.",
        },
        {
          id: "fit",
          label: "Is it for me?",
          prompt: "Read {url}. Ask me up to three short questions about what I use AI agents for and how, then tell me whether Asterism fits, what my first session would look like, and which of its limitations might matter to me. Base everything about Asterism on the article, and say so when it doesn't cover something.",
          hint: "Paste into any AI agent that can read a web page.",
        },
      ],
    },
    paradigms: {
      title: "One canvas, many paradigms.",
      body: "Most agent tools lock you into a single organization—a subagent tree, a goal loop, or a router. Asterism composes any of them from the same objects and directed links.",
      topologyTitle: "Canvas topology",
      topologyHint: "Hover a row to highlight",
      label: "Multi-paradigm compositions",
      previous: "Previous paradigm",
      next: "Next paradigm",
      items: [
        {
          id: "fanout",
          nav: "Fan-out",
          eyebrow: "FAN-OUT & SYNTHESIS",
          headline: "Split noisy research across isolated contexts.",
          need: "“Compare three storage engines across papers and web docs without filling my main thread with raw search pages.”",
          topology: [
            {
              who: "Lead",
              what: ["Subagent Pool · Research"],
              focusNodes: ["lead", "pool"],
              focusLinks: ["pool-lead"],
            },
            {
              who: "Subagent Pool",
              what: ["Web", "Directory · ~/papers"],
              focusNodes: ["pool", "web", "dir"],
              focusLinks: ["web-pool", "dir-pool"],
            },
          ],
          body: "The lead sees only the pool, so it breaks the question apart and synthesizes reports. Each delegated task uses the pool's linked Web and Directory in its own context. Because links are not inherited, raw search pages stay out of the main conversation.",
          canvasCaption: "Sources link to the pool; the pool links to the lead.",
          canvasLabel: "Canvas diagram: Web and ~/papers Directory linked into a Research Subagent Pool, which is linked to the Lead Agent.",
          detailCaptions: ["Three sub-questions, three isolated contexts.", "The lead combines reports without ingesting raw pages."],
          origin: {
            prefix: "Pattern reference:",
            label: "Anthropic's multi-agent research system",
            url: "https://www.anthropic.com/engineering/multi-agent-research-system",
          },
        },
        {
          id: "supervisor",
          nav: "Supervisor loop",
          eyebrow: "SUPERVISOR LOOP",
          headline: "Separate doing the work from verifying it is done.",
          need: "“Keep a long migration moving, and only accept it as done when the test suite actually passes.”",
          topology: [
            {
              who: "Worker",
              what: ["Directory · ~/app", "Supervisor"],
              focusNodes: ["worker", "dir", "supervisor"],
              focusLinks: ["dir-worker", "worker-sup"],
            },
            {
              who: "Supervisor",
              what: ["Worker", "Note · Goal", "Directory · ~/app"],
              focusNodes: ["supervisor", "worker", "goal", "dir"],
              focusLinks: ["worker-sup", "goal-sup", "dir-sup"],
            },
            {
              who: "Timer · every 30m",
              what: ["wakes Supervisor"],
              trigger: true,
              focusNodes: ["timer", "supervisor"],
              focusLinks: ["sup-timer"],
            },
          ],
          body: "Instead of trusting a self-reported finish in one thread, the supervisor gets the goal note and the same repository so it runs tests itself. Exposing it to a timer wakes it on schedule to check progress, return failures, or bring a blocker to you.",
          canvasCaption: "Two agents on one directory, plus a goal note and periodic timer.",
          canvasLabel: "Canvas diagram: Directory linked to Worker and Supervisor; Goal Note linked to Supervisor; Worker and Supervisor linked both ways; Supervisor exposed to a 30-minute Timer.",
          detailCaptions: ["“Done” is checked against real tests, not trusted.", "Accepted only after the test run passes."],
          origin: {
            prefix: "Stop condition reference:",
            label: "Codex /goal",
            url: "https://developers.openai.com/codex/use-cases/follow-goals",
          },
        },
        {
          id: "router",
          nav: "Router–Worker",
          eyebrow: "ROUTER–WORKER",
          headline: "One intake for every project, zero mixed context.",
          need: "“Drop incoming tasks into one list and have each picked up by the agent working on the right project.”",
          topology: [
            {
              who: "Router",
              what: ["Todo List · Inbox", "Mesh · team"],
              focusNodes: ["router", "todo", "mesh"],
              focusLinks: ["todo-router", "mesh-router"],
            },
            {
              who: "Todo List · Inbox",
              what: ["notifies Router"],
              trigger: true,
              focusNodes: ["todo", "router"],
              focusLinks: ["todo-router"],
            },
            {
              who: "Mesh · team",
              what: ["connects Router & project Workers"],
              trigger: true,
              focusNodes: ["mesh", "router"],
              focusLinks: ["mesh-router"],
            },
          ],
          body: "The router sees only the shared inbox and Mesh channel—never any project's source files. Each worker lives in its own session with its own directory. New tasks wake the router, which dispatches over Mesh to the right awake worker and collects results back.",
          canvasCaption: "Router session: only the inbox and Mesh channel are linked.",
          canvasLabel: "Canvas diagram: Inbox Todo List and #team Mesh channel linked both ways to the Router Agent.",
          detailCaptions: ["Workers discovered across awake project sessions.", "Tasks arrive where each project's files live."],
          origin: {
            prefix: "Router/Worker split reference:",
            label: "DeepSeek Harness, Exploring Super-agent Design",
            url: "https://x.com/DeepSeekHarness/article/2116857257245987236",
          },
        },
        {
          id: "peer",
          nav: "Peer & Blackboard",
          eyebrow: "PEER & BLACKBOARD",
          headline: "Peers align on shared material without a central boss.",
          need: "“Let an architect and an implementer refine the same spec note and codebase directly, trading feedback as they go.”",
          topology: [
            {
              who: "Architect",
              what: ["Note · API Spec", "Directory · ~/core", "Implementer"],
              focusNodes: ["arch", "note", "dir", "impl"],
              focusLinks: ["note-arch", "dir-arch", "peer-link"],
            },
            {
              who: "Implementer",
              what: ["Note · API Spec", "Directory · ~/core", "Architect"],
              focusNodes: ["impl", "note", "dir", "arch"],
              focusLinks: ["note-impl", "dir-impl", "peer-link"],
            },
          ],
          body: "No hierarchy or workflow engine is required. Both agents treat the shared spec note as a blackboard, inspect the same repository, and talk directly over a mutual link while keeping their own conversations clean.",
          canvasCaption: "Shared spec note and directory in the center; peers linked both ways.",
          canvasLabel: "Canvas diagram: API Spec Note and ~/core Directory linked to both Architect and Implementer Agents, with a mutual link between the two peers.",
          detailCaptions: ["Both peers read and update the same blackboard.", "Direct peer feedback with separate contexts."],
          origin: {
            prefix: "Built-in model:",
            label: "Peer & blackboard collaboration",
          },
        },
        {
          id: "scheduled",
          nav: "Event-driven",
          eyebrow: "EVENT-DRIVEN",
          headline: "Let a schedule wake an agent and send straight to your chat.",
          need: "“Every weekday at nine, summarize what changed in the projects I follow and send it to my Telegram.”",
          topology: [
            {
              who: "Agent",
              what: ["Web", "Chat · Telegram"],
              focusNodes: ["agent", "web", "chat"],
              focusLinks: ["web-agent", "chat-agent"],
            },
            {
              who: "Alarm · Weekdays 9:00",
              what: ["wakes Agent"],
              trigger: true,
              focusNodes: ["alarm", "agent"],
              focusLinks: ["agent-alarm"],
            },
          ],
          body: "Link direction carries meaning: exposing an agent to an alarm lets the schedule deliver its saved prompt as input. Linking a Chat lets the agent send the finished brief directly to Telegram—or Slack, Discord, or QQ—while the session stays awake.",
          canvasCaption: "Web and Chat feed the agent; exposing the agent to Alarm triggers it.",
          canvasLabel: "Canvas diagram: Web and Telegram Chat linked to an Agent, with the Agent exposed to a weekday 9:00 Alarm.",
          detailCaptions: ["Saved prompt fires on weekdays at 9:00.", "The brief lands directly in your Telegram chat."],
          origin: {
            prefix: "Mechanism:",
            label: "Reverse-exposure delivery links",
          },
        },
      ],
      scenes: {
        kinds: {
          agent: "Agent",
          directory: "Directory",
          note: "Note",
          web: "Web",
          pool: "Subagent Pool",
          timer: "Timer",
          alarm: "Alarm",
          todo: "Todo List",
          mesh: "Mesh",
          chat: "Chat",
        },
        fanout: {
          webQuery: "LSM vs B-tree write amplification",
          webSources: [
            { title: "RocksDB Tuning Guide", domain: "rocksdb.org" },
            { title: "SQLite WAL Benchmarks", domain: "sqlite.org" },
          ],
          poolTitle: "Research",
          leadTitle: "Lead",
          tasks: [
            { title: "Storage layout", status: "done", badge: "Done", detail: "Compared LSM compaction vs page-level COW." },
            { title: "Replication", status: "done", badge: "Done", detail: "Checked Raft log shipping and read leases." },
            { title: "Benchmarks", status: "running", badge: "Running", detail: "Cross-checking p99 tail latency from ~/papers." },
          ],
          leadPrompt: "Compare the three storage engines across our papers and docs.",
          leadToolLabel: "Delegate",
          leadToolBadge: "3 tasks",
          leadToolMeta: "Research",
          leadReply: "Synthesized all three reports into a trade-off matrix.",
          leadDetailReply: "LSM leads on write throughput; B-tree stays predictable on point reads. Two papers disagreed on p99 latency due to fsync batching.",
        },
        supervisor: {
          workerTitle: "Worker",
          supervisorTitle: "Supervisor",
          goalTitle: "Goal",
          goalHeading: "Migration exit criteria",
          goalLines: ["Move all routes to v2 schema", "Zero skipped specs", "npm test exits 0"],
          timerTitle: "Check-in",
          timerTime: "30:00",
          timerBadge: "Repeating",
          timerMsg: "Check migration status against Goal and run tests.",
          timerMeta: "Wakes Supervisor",
          workerTool: "Edit file",
          workerReport: "Migration complete. Ready to wrap up.",
          supCheckTool: "Run tests",
          supFailBadge: "2 failed",
          supRejectReply: "Two auth fixture tests still fail. Fix session.spec.ts before closing.",
          supWorkerFix: "Updated the two auth fixtures; please re-check.",
          supPassBadge: "48 passed",
          supAcceptReply: "All 48 tests pass and criteria are met. Marking migration complete.",
          badgeRejected: "Rejected",
          badgeAccepted: "Accepted",
        },
        router: {
          todoTitle: "Inbox",
          routerTitle: "Router",
          meshTitle: "team",
          meshCount: "3 awake",
          todos: [
            { title: "Fix webhook retry backoff", state: "claimed", assignee: "API" },
            { title: "Update pricing copy on /zh", state: "claimed", assignee: "Web" },
            { title: "Audit OAuth refresh logs", state: "open" },
            { title: "Publish v2.1 changelog", state: "done", assignee: "Docs" },
          ],
          members: [
            { name: "Router", session: "Triage", badge: "This session", active: true },
            { name: "API Worker", session: "backend-api", badge: "Awake", active: true },
            { name: "Web Worker", session: "website", badge: "Awake" },
          ],
          routerIncomingFrom: "Inbox",
          routerIncomingText: "New task: Fix webhook retry backoff",
          routerToolLabel: "Mesh send",
          routerToolBadge: "API Worker",
          routerReply: "Dispatched to API Worker in backend-api.",
          workerTitle: "API Worker",
          workerSessionBadge: "backend-api",
          workerIncomingText: "Task from Inbox: fix webhook retry backoff and report back.",
          workerToolLabel: "Edit file",
          workerToolBadge: "webhooks.ts",
          workerReply: "Added capped exponential backoff with jitter; unit tests pass.",
        },
        peer: {
          archTitle: "Architect",
          implTitle: "Implementer",
          noteTitle: "API Spec",
          noteHeading: "Pagination contract",
          noteLines: ["Opaque base64 cursor tokens", "Stable sort by (ts, id)", "Return Retry-After on 429"],
          archIncomingText: "Cursor encoder is up in src/cursor.ts—can you review the edge cases?",
          archToolLabel: "Read text",
          archToolBadge: "cursor.ts",
          archReply: "Looks clean. Add a tie-breaker on id and note it in API Spec.",
          implIncomingText: "Use an opaque cursor sorted by (ts, id) so inserts never shift pages.",
          implToolLabel: "Edit file",
          implToolBadge: "cursor.ts",
          implSendLabel: "Send",
          implSendMeta: "Accepted",
          implReply: "Updated cursor.ts and checked off the spec note.",
        },
        scheduled: {
          agentTitle: "Briefing",
          webQuery: "Astro Vite Electron release notes",
          webSources: [
            { title: "Vite 7.4 changelog", domain: "github.com" },
            { title: "Electron 36 security fix", domain: "releases.electronjs.org" },
          ],
          chatTitle: "Telegram",
          chatProvider: "Telegram",
          chatAccount: "@asterism_bot",
          chatSender: "Asterism Bot",
          chatTime: "09:01",
          chatHeading: "Morning brief",
          chatLines: ["Vite 7.4 cuts CSS chunk overhead", "Electron 36 ships Chromium patch", "No breaking Astro updates today"],
          alarmTitle: "Weekday brief",
          alarmTime: "09:00",
          alarmBadge: "Mon–Fri",
          alarmMsg: "Check tracked releases and send the brief to Telegram.",
          alarmMeta: "Next: Mon 09:00 · Keep awake",
          agentIncomingFrom: "Alarm · 09:00",
          agentIncomingText: "Check tracked releases and send the brief to Telegram.",
          agentSearchTool: "Web search",
          agentSendTool: "Send chat",
          agentReply: "Sent today's brief with 3 highlights to Telegram.",
        },
      },
    },
    workflows: {
      title: "We provide the primitives.",
      emphasis: "You define the workflow.",
      examples: "The patterns above are examples, not built-in modes. Asterism gives agents a tool to show their plans. You decide when they should use it. An agent can even work without knowing a subagent pool exists.",
      customization: "Set lasting habits with agent roles, capture a reusable method in a skill, and add new capabilities with plugins.",
      rolesTitle: "Bring a familiar workflow to your model.",
      rolesBody: "Download a role, import it, then select it in a new conversation with your own model. Each role gives the agent a way to work. You can read and edit its instructions at any time.",
      importPath: "Settings → Agents → Import",
      codex: "Explore the project first, work through design decisions together and verify the result. The agent looks for independent questions it can delegate in parallel.",
      opencode: "Keep the plan in the conversation and steer the work as it unfolds. The agent shares key findings and delegates only when explicitly instructed.",
      hermes: "Give the agent a batch of tasks. It loads relevant skills, tracks each item and checks the results with tools before marking the work done.",
      openclaw: "Ask the agent to watch a chat or run a regular check. It guides you through connection settings, links the resources and agrees with you on when to reply. Background work needs an active session and a running app.",
      preview: "Read full prompt",
      adaptedFrom: "Adapted from",
      download: "Download role",
    },
    resources: {
      title: "Every capability is an object.",
      body: "Place it on the canvas and link it to the agents that need it.",
      items: [
        { icon: "bot", kind: "Agent", title: "Writer", meta: "Own context and role" },
        { icon: "folder", kind: "Directory", title: "~/asterism", meta: "Real files on disk" },
        { icon: "file-text", kind: "Note", title: "Release brief", meta: "Shared in the session" },
        { icon: "square-terminal", kind: "Terminal", title: "zsh", meta: "Live shell you share" },
        { icon: "boxes", kind: "Subagent Pool", title: "Research", meta: "Bounded delegation" },
        { icon: "list-todo", kind: "Todo List", title: "Launch", meta: "Tasks across sessions" },
        { icon: "network", kind: "Mesh", title: "Team", meta: "Agents across sessions" },
        { icon: "globe", kind: "Web", title: "Search", meta: "Search and fetch" },
        { icon: "server", kind: "MCP Host", title: "Tools", meta: "MCP tool servers" },
        { icon: "message-square", kind: "Chat", title: "Telegram", meta: "External chats" },
        { icon: "book-open", kind: "Manual", title: "Asterism", meta: "Built-in guides" },
      ],
      plugin: { kind: "Plugin", title: "Yours", meta: "Same public SDK" },
    },
    plugins: {
      title: "Paradigms are plugins.",
      body: "The built-in agent experience holds no private privileges in the host. Resources, tools, views, and new agent paradigms all load through the same public SDK.",
      sdkLink: "Explore @asterism-app/sdk",
      diagram: {
        builtinTitle: "builtin",
        builtinTag: "Bundled plugin",
        builtinItems: ["Agents, Roles & Mesh", "Directory, Note, Terminal & Manual", "Subagent Pool, Todo List, Web & MCP"],
        yoursTitle: "Your plugin",
        yoursTag: "Same boundary",
        yoursItems: ["Custom resources & tools", "Workbench cards & islands", "New execution paradigms"],
        sdkLayer: "@asterism-app/sdk  ·  @asterism-app/builtin-api",
        hostTitle: "Asterism Host",
        hostItems: ["Sessions", "Link visibility", "History tree", "Native islands"],
      },
    },
    principles: [
      {
        term: "Local storage",
        detail: "Sessions, SQLite history, and settings live on your machine with no Asterism account. Model requests go to your providers. Basic error reporting to Sentry can be turned off; native crash dumps are opt-in.",
      },
      {
        term: "Your models",
        detail: "Connect providers and relays directly. Start from a preset, import parameters, and adjust any setting where a service differs. Model connections stay separate from agent roles.",
      },
      {
        term: "Open source",
        detail: "MIT licensed. Inspect the host runtime, shared contracts, and built-in plugin in one repository.",
      },
    ],
    download: {
      title: "Download",
      recommended: "For this device",
      all: "All releases",
      copy: "Copy",
      copied: "Copied",
      platforms: [
        { ...basePlatforms.mac, arch: "Apple Silicon" },
        basePlatforms.win,
        basePlatforms.linux,
      ],
      quarantine: {
        summary: "macOS says the app cannot be opened?",
        body: "macOS builds use a self-signed certificate rather than Apple notarization. After moving Asterism to Applications, clear the quarantine attribute:",
      },
    },
    footer: {
      author: "dearain.dev",
      releases: "Releases",
      license: "MIT License",
    },
  },
  zh: {
    htmlLang: "zh-CN",
    title: "Asterism — 智能体桌面工作环境",
    description:
      "Asterism 把智能体、文件、终端和工具放在同一张桌面画布上。把每个智能体连到任务需要的资源上，让它们共用材料、分工协作。",
    skipToContent: "跳至正文",
    nav: {
      source: "GitHub",
      switchLabel: "Read in English",
      switchName: "EN",
    },
    hero: {
      lede: "你和智能体一起工作的桌面环境。",
      sublede: "在同一张画布上，把文件、笔记和工具连给智能体。一个智能体就能开始工作，需要分工时再加一个。它们可以共用材料、互相交接，也各有自己的对话。",
      download: "下载应用",
      source: "查看源码",
    },
    demo: {
      label: "Asterism 会话的动画演示",
      chapters: [
        { title: "工作台", body: "智能体、文件与工具同在一张画布。" },
        { title: "链接", body: "连上的看得见、用得上，其余不进上下文。" },
        { title: "交接", body: "上下文各自独立，工作沿链接传递。" },
        { title: "历史", body: "从任意一轮分支，原路径完整保留。" },
      ],
      ui: {
        sessionTitle: "v0.2 发布说明",
        home: "首页",
        conversations: "会话",
        folders: "文件夹",
        recent: "最近",
        noFolder: "无文件夹",
        folderName: "asterism",
        sessions: ["v0.2 发布说明", "插件加载审查", "终端尺寸问题"],
        looseSessions: ["阅读清单", "京都行程"],
        add: "添加",
        layout: "布局",
        access: "授权",
        objects: "对象",
        history: "历史",
        menuAgents: "助手",
        menuResources: "资源",
        kinds: {
          agent: "助手",
          directory: "目录",
          note: "笔记",
          terminal: "终端",
          web: "网络检索",
          mcp: "MCP 主机",
          pool: "子代理池",
          todo: "待办清单",
          manual: "手册",
        },
        writer: "撰写者",
        reviewer: "审阅者",
        role: "通用",
        noteTitle: "发布简报",
        noteHeading: "v0.2 简报",
        noteLines: ["先讲连线即可见可用", "每项改动一行", "标出破坏性变更"],
        placeholder: "使用 @ 添加引用，Ctrl+K 打开命令面板。",
        saveDraft: "存入草稿",
        workingHint: "助手正在执行…",
        sessionSource: "会话",
        pause: "暂停演示",
        play: "播放演示",
        emptyConversation: "发送消息开始对话。",
        readText: "读取文本",
        send: "发送消息",
        accepted: "已受理",
        prompt: "根据近期改动起草 v0.2 发布说明。",
        reply: "已起草工作台、助手与目录三个部分，每项改动一行。",
        incoming: "草稿已完成，请对照 CHANGELOG.md 核对。",
        review: "14 条记录均一致。工作台部分还需补上模板搜索。",
        followUp: "压缩成一段简短的文字。",
        revised: "已改写为一段，涵盖三个部分。",
        accessTitle: "资源授权",
        byReceiver: "按接收者",
        byResource: "按资源",
        recipient: "接收访问能力的资源",
        canAccess: "撰写者 可以访问",
        linked: "已链接",
        notLinked: "未链接",
        accessBoundary: "在途请求保持开始时的授权，后续请求取用更新后的链接。",
        main: "主分支",
        branch: "分支 2",
        allRecords: "全部记录",
        searchHistory: "查找文本、工具或资源",
        sessionStart: "会话起点",
        you: "你",
        continueHere: "从此处继续",
        branchesHere: "此处有 1 条分支",
      },
    },
    askAgent: {
      title: "让 AI 来介绍。",
      body: "不想读完整页？复制一段提示词，让 AI 助手介绍 Asterism，想知道什么再接着问。",
      tabsLabel: "提示词",
      copy: "复制",
      copied: "已复制",
      source: "查看 AI 读取的原文",
      tabs: [
        {
          id: "tldr",
          label: "概要",
          prompt: "阅读 {url}。用中文在 300 字以内说明 Asterism 是什么、用起来和普通 AI 聊天有什么不同，再逐条列出它的核心理念，每条一行。只依据文章内容回答，文章没有涉及的就直说。之后我可能会追问，请继续依据这篇文章及其中的链接回答。",
          hint: "粘贴到任何能读取网页的 AI 助手。",
        },
        {
          id: "compare",
          label: "对比",
          prompt: "阅读 {url}。把 Asterism 和我目前用来与 AI 智能体协作的工具做对比（不清楚我用什么就先问我），维度包括：工作的组织方式、智能体如何看到和使用文件与工具、多智能体协作、历史记录、模型接入以及与各类服务商和中转的兼容性、数据存放位置，以及局限。关于 Asterism 只依据文章内容，文章没有涉及的就直说。请用中文回答。",
          hint: "粘贴到任何 AI 助手，或已经了解你工作环境的编码智能体。",
        },
        {
          id: "fit",
          label: "适合我吗",
          prompt: "阅读 {url}。先问我最多三个简短的问题，了解我用 AI 智能体做什么、怎么用，然后告诉我 Asterism 是否适合我、我的第一个会话会是什么样子，以及它的哪些局限可能和我有关。关于 Asterism 的一切都依据文章内容，文章没有涉及的就直说。请用中文回答。",
          hint: "粘贴到任何能读取网页的 AI 助手。",
        },
      ],
    },
    paradigms: {
      title: "同一张画布，多种范式。",
      body: "多数智能体工具只绑定一种组织方式——子代理树、目标循环或路由分发。在 Asterism 里，它们都是同一批对象与有向链接的不同组合。",
      topologyTitle: "画布拓扑",
      topologyHint: "悬停条目可在画布高亮",
      label: "多范式组合",
      previous: "上一个范式",
      next: "下一个范式",
      items: [
        {
          id: "fanout",
          nav: "委派与扇出",
          eyebrow: "FAN-OUT · 委派与扇出",
          headline: "把检索噪音隔离在子上下文，主对话只留结论。",
          need: "“跨多份论文和网页对比三种存储引擎，但别让几十页检索原文塞满主对话。”",
          topology: [
            {
              who: "主助手",
              what: ["子代理池 · 调研"],
              focusNodes: ["lead", "pool"],
              focusLinks: ["pool-lead"],
            },
            {
              who: "子代理池",
              what: ["网络检索", "目录 · ~/papers"],
              focusNodes: ["pool", "web", "dir"],
              focusLinks: ["web-pool", "dir-pool"],
            },
          ],
          body: "主助手只看得见子代理池，专心拆解问题和汇总报告。每个子任务在各自独立的上下文里使用连给池子的网络检索和目录；链接不自动继承，原始检索页不会涌入主对话。",
          canvasCaption: "资料连给子代理池，子代理池再连给主助手。",
          canvasLabel: "画布拓扑：网络检索与 ~/papers 目录连向调研子代理池，子代理池连向主助手。",
          detailCaptions: ["三个子问题，三份独立上下文。", "主助手只汇总报告，不吞原始网页。"],
          origin: {
            prefix: "范式参考：",
            label: "Anthropic 多智能体研究系统",
            url: "https://www.anthropic.com/engineering/multi-agent-research-system",
          },
        },
        {
          id: "supervisor",
          nav: "监督闭环",
          eyebrow: "SUPERVISOR LOOP · 监督闭环",
          headline: "把执行与验收拆开，靠证据而不是汇报判完成。",
          need: "“让一次耗时很长的迁移持续推进，不能听一句‘做完了’，必须测试全过才算完。”",
          topology: [
            {
              who: "执行者",
              what: ["目录 · ~/app", "监督者"],
              focusNodes: ["worker", "dir", "supervisor"],
              focusLinks: ["dir-worker", "worker-sup"],
            },
            {
              who: "监督者",
              what: ["执行者", "笔记 · 目标", "目录 · ~/app"],
              focusNodes: ["supervisor", "worker", "goal", "dir"],
              focusLinks: ["worker-sup", "goal-sup", "dir-sup"],
            },
            {
              who: "定时器 · 每 30 分钟",
              what: ["唤醒 监督者"],
              trigger: true,
              focusNodes: ["timer", "supervisor"],
              focusLinks: ["sup-timer"],
            },
          ],
          body: "不再在同一条对话里让模型自己给自己打勾。监督者连着目标笔记和同一代码目录，亲自跑测试核实；把它暴露给定时器后，它会按周期醒来跟进、退回失败项，或在卡住时交给你决定。",
          canvasCaption: "两个助手共享同一目录，另配目标笔记与定时唤醒。",
          canvasLabel: "画布拓扑：~/app 目录连向执行者与监督者，目标笔记连向监督者，执行者与监督者双向相连，监督者暴露给 30 分钟定时器。",
          detailCaptions: ["“完成”要跑测试核实，不轻信汇报。", "测试全部通过后才确认完成。"],
          origin: {
            prefix: "停止条件参考：",
            label: "Codex /goal",
            url: "https://developers.openai.com/codex/use-cases/follow-goals",
          },
        },
        {
          id: "router",
          nav: "路由分发",
          eyebrow: "ROUTER–WORKER · 路由分发",
          headline: "一个统一入口接任务，多个项目各守各的上下文。",
          need: "“把零散任务都丢进同一个清单，自动分发给对应项目的专属助手去处理。”",
          topology: [
            {
              who: "路由",
              what: ["待办清单 · 收件箱", "助手网络 · team"],
              focusNodes: ["router", "todo", "mesh"],
              focusLinks: ["todo-router", "mesh-router"],
            },
            {
              who: "待办清单 · 收件箱",
              what: ["通知 路由"],
              trigger: true,
              focusNodes: ["todo", "router"],
              focusLinks: ["todo-router"],
            },
            {
              who: "助手网络 · team",
              what: ["连接 路由 与各项目执行者"],
              trigger: true,
              focusNodes: ["mesh", "router"],
              focusLinks: ["mesh-router"],
            },
          ],
          body: "路由只看得见共享清单和助手网络频道，不接触任何项目源码；各执行者在各自会话里只连自己的目录。新任务通知路由后，它通过频道转给唤醒中的对应执行者，结果也沿原路返回。",
          canvasCaption: "路由会话：只链接收件箱与助手网络频道。",
          canvasLabel: "画布拓扑：收件箱待办清单与 team 助手网络分别与路由助手双向相连。",
          detailCaptions: ["跨唤醒会话发现各项目执行者。", "任务直接送到各自项目的专属会话中执行。"],
          origin: {
            prefix: "路由与执行者分工参考：",
            label: "DeepSeek Harness《Exploring Super-agent Design》",
            url: "https://x.com/DeepSeekHarness/article/2116857257245987236",
          },
        },
        {
          id: "peer",
          nav: "对等与黑板",
          eyebrow: "PEER & BLACKBOARD · 对等与黑板",
          headline: "无需中心调度者，对等助手围绕共享黑板直接协作。",
          need: "“让架构师与实现者围绕同一份设计笔记和代码库直接切磋、各自修改，不必层层转述。”",
          topology: [
            {
              who: "架构师",
              what: ["笔记 · 接口规格", "目录 · ~/core", "实现者"],
              focusNodes: ["arch", "note", "dir", "impl"],
              focusLinks: ["note-arch", "dir-arch", "peer-link"],
            },
            {
              who: "实现者",
              what: ["笔记 · 接口规格", "目录 · ~/core", "架构师"],
              focusNodes: ["impl", "note", "dir", "arch"],
              focusLinks: ["note-impl", "dir-impl", "peer-link"],
            },
          ],
          body: "不需要预设层级或编排引擎。两位助手把共享笔记当作黑板共同查阅和修订，同时查看同一代码目录，并通过双向链接直接沟通，各自保留独立清晰的对话上下文。",
          canvasCaption: "中间是共享规格笔记与代码目录，两位助手双向直连。",
          canvasLabel: "画布拓扑：接口规格笔记与 ~/core 目录分别连向架构师与实现者，两位助手之间双向直连。",
          detailCaptions: ["双方共同读写同一份共享黑板。", "保持各自上下文，直接交换评审意见。"],
          origin: {
            prefix: "内置组织模型：",
            label: "对等协作与黑板模式",
          },
        },
        {
          id: "scheduled",
          nav: "事件与定时驱动",
          eyebrow: "EVENT-DRIVEN · 事件与定时驱动",
          headline: "由定时主动唤醒智能体，把简报直接发到你的聊天软件。",
          need: "“每个工作日早上九点，把我关注的项目动态整理好，直接发到我的 Telegram。”",
          topology: [
            {
              who: "助手",
              what: ["网络检索", "对话 · Telegram"],
              focusNodes: ["agent", "web", "chat"],
              focusLinks: ["web-agent", "chat-agent"],
            },
            {
              who: "闹钟 · 工作日 9:00",
              what: ["唤醒 助手"],
              trigger: true,
              focusNodes: ["alarm", "agent"],
              focusLinks: ["agent-alarm"],
            },
          ],
          body: "有向链接的反向同样有语义：把助手暴露给闹钟，就能让定时消息作为输入主动唤醒它；再连上外部对话资源，助手就能把整理好的简报直接发往 Telegram（或 Slack、Discord、QQ）。需为会话开启“保持唤醒”。",
          canvasCaption: "网络检索与外部对话连给助手；助手暴露给闹钟以接收定时触发。",
          canvasLabel: "画布拓扑：网络检索与 Telegram 对话连向助手，助手暴露给工作日 9:00 闹钟。",
          detailCaptions: ["工作日 9:00 自动送达预设指令。", "整理好的简报直接送达你的 Telegram 对话。"],
          origin: {
            prefix: "组合机制：",
            label: "反向暴露与事件投递链接",
          },
        },
      ],
      scenes: {
        kinds: {
          agent: "助手",
          directory: "目录",
          note: "笔记",
          web: "网络检索",
          pool: "子代理池",
          timer: "定时器",
          alarm: "闹钟",
          todo: "待办清单",
          mesh: "助手网络",
          chat: "对话",
        },
        fanout: {
          webQuery: "LSM 与 B-Tree 写放大对比",
          webSources: [
            { title: "RocksDB 调优指南", domain: "rocksdb.org" },
            { title: "SQLite WAL 基准测试", domain: "sqlite.org" },
          ],
          poolTitle: "调研",
          leadTitle: "主助手",
          tasks: [
            { title: "存储结构", status: "done", badge: "已完成", detail: "对比 LSM 压缩与页级写时复制。" },
            { title: "复制协议", status: "done", badge: "已完成", detail: "核对 Raft 日志同步与读租约机制。" },
            { title: "性能基准", status: "running", badge: "进行中", detail: "交叉比对 ~/papers 中的 p99 尾延迟。" },
          ],
          leadPrompt: "结合论文目录和网页资料，对比这三种存储引擎。",
          leadToolLabel: "委派任务",
          leadToolBadge: "3 项",
          leadToolMeta: "调研",
          leadReply: "已汇总三份调研报告并整理出权衡对比。",
          leadDetailReply: "写吞吐以 LSM 占优，点查延迟 B-Tree 更稳；两篇论文在 p99 上的分歧来自 fsync 批量策略不同。",
        },
        supervisor: {
          workerTitle: "执行者",
          supervisorTitle: "监督者",
          goalTitle: "目标",
          goalHeading: "迁移验收标准",
          goalLines: ["全部路由切至 v2 Schema", "无跳过测试用例", "npm test 退出码为 0"],
          timerTitle: "巡检",
          timerTime: "30:00",
          timerBadge: "循环",
          timerMsg: "对照目标笔记核查迁移进度并运行测试。",
          timerMeta: "唤醒 监督者",
          workerTool: "编辑文件",
          workerReport: "迁移已完成，可以收尾。",
          supCheckTool: "运行测试",
          supFailBadge: "2 项失败",
          supRejectReply: "仍有 2 个鉴权测试未通过，请先修复 session.spec.ts 再提交。",
          supWorkerFix: "两处测试夹具已修复，请复查。",
          supPassBadge: "48 项通过",
          supAcceptReply: "48 项测试全部通过，满足目标标准，确认迁移完成。",
          badgeRejected: "已退回",
          badgeAccepted: "已验收",
        },
        router: {
          todoTitle: "收件箱",
          routerTitle: "路由",
          meshTitle: "team",
          meshCount: "3 个在线",
          todos: [
            { title: "修复 Webhook 重试退避", state: "claimed", assignee: "API" },
            { title: "更新中文页价格文案", state: "claimed", assignee: "官网" },
            { title: "排查 OAuth 刷新日志", state: "open" },
            { title: "整理 v2.1 发布说明", state: "done", assignee: "文档" },
          ],
          members: [
            { name: "路由", session: "任务分诊", badge: "当前会话", active: true },
            { name: "API 执行者", session: "backend-api", badge: "唤醒中", active: true },
            { name: "官网执行者", session: "website", badge: "唤醒中" },
          ],
          routerIncomingFrom: "收件箱",
          routerIncomingText: "新任务：修复 Webhook 重试退避",
          routerToolLabel: "频道发送",
          routerToolBadge: "API 执行者",
          routerReply: "已转交至 backend-api 会话的 API 执行者。",
          workerTitle: "API 执行者",
          workerSessionBadge: "backend-api",
          workerIncomingText: "来自收件箱：修复 Webhook 重试退避并回报结果。",
          workerToolLabel: "编辑文件",
          workerToolBadge: "webhooks.ts",
          workerReply: "已加上带抖动的上限指数退避，单元测试通过。",
        },
        peer: {
          archTitle: "架构师",
          implTitle: "实现者",
          noteTitle: "接口规格",
          noteHeading: "分页游标约定",
          noteLines: ["使用不透明 Base64 游标", "按 (ts, id) 稳定排序", "429 返回 Retry-After"],
          archIncomingText: "src/cursor.ts 的游标编码已实现，麻烦核对边界情况。",
          archToolLabel: "读取文本",
          archToolBadge: "cursor.ts",
          archReply: "整体清晰，补上 id 次序消歧并同步到接口规格。",
          implIncomingText: "建议改用按 (ts, id) 排序的不透明游标，避免插入数据导致翻页漂移。",
          implToolLabel: "编辑文件",
          implToolBadge: "cursor.ts",
          implSendLabel: "发送消息",
          implSendMeta: "已受理",
          implReply: "已更新 cursor.ts 并在规格笔记中勾选完成。",
        },
        scheduled: {
          agentTitle: "简报助手",
          webQuery: "Astro Vite Electron 最新版本动态",
          webSources: [
            { title: "Vite 7.4 更新日志", domain: "github.com" },
            { title: "Electron 36 安全补丁", domain: "releases.electronjs.org" },
          ],
          chatTitle: "Telegram",
          chatProvider: "Telegram",
          chatAccount: "@asterism_bot",
          chatSender: "Asterism Bot",
          chatTime: "09:01",
          chatHeading: "晨间简报",
          chatLines: ["Vite 7.4 降低 CSS 分包体积", "Electron 36 合并 Chromium 修复", "Astro 今日无破坏性更新"],
          alarmTitle: "工作日简报",
          alarmTime: "09:00",
          alarmBadge: "周一至五",
          alarmMsg: "检索关注项目的版本变化并发送到 Telegram。",
          alarmMeta: "下次：周一 09:00 · 保持唤醒",
          agentIncomingFrom: "闹钟 · 09:00",
          agentIncomingText: "检索关注项目的版本变化并发送到 Telegram。",
          agentSearchTool: "网络检索",
          agentSendTool: "发送对话",
          agentReply: "已向 Telegram 发送今日简报，共 3 条动态。",
        },
      },
    },
    workflows: {
      title: "我们提供原语，",
      emphasis: "你定义工作流。",
      examples: "上面展示的是协作示例，并非内置模式。Asterism 提供列计划的工具，什么时候用由你决定。智能体甚至可以完全不知道子代理池的存在。",
      customization: "用 Agent Role 定义长期的工作习惯，用 Skill 记录可复用的方法，用插件扩展新的能力。",
      rolesTitle: "用自己的模型，延续熟悉的工作方式。",
      rolesBody: "下载并导入角色，在新对话里选用它。每个角色都为助手提供一套工作方式，你可以随时查看提示词，按自己的习惯修改。",
      importPath: "设置 → 助手角色 → 导入",
      codex: "先了解项目，和你一起敲定设计细节，实施后核验结果。遇到可以并行调查的问题，助手会主动考虑分给子代理。",
      opencode: "在对话里打磨方案，实施中随时听取你的调整。助手会简短汇报重要发现，只在收到明确指示时才委派任务。",
      hermes: "把一批任务交给助手。它会加载相关技能，逐项跟踪进度，用工具核实结果后再标记完成。",
      openclaw: "让助手留意聊天消息或定时检查。它会引导你配置连接，接好所需资源，和你约定什么时候可以对外回复。后台值守需要应用运行、会话保持活跃。",
      preview: "查看完整英文提示词",
      adaptedFrom: "改编自",
      download: "下载角色",
    },
    resources: {
      title: "每项能力都是一个对象。",
      body: "放上画布，再链接给需要它的智能体。",
      items: [
        { icon: "bot", kind: "助手", title: "撰写者", meta: "独立上下文与角色" },
        { icon: "folder", kind: "目录", title: "~/asterism", meta: "磁盘上的真实文件" },
        { icon: "file-text", kind: "笔记", title: "发布简报", meta: "会话内共享" },
        { icon: "square-terminal", kind: "终端", title: "zsh", meta: "与你共用的实时 Shell" },
        { icon: "boxes", kind: "子代理池", title: "调研", meta: "有界委派" },
        { icon: "list-todo", kind: "待办清单", title: "发布", meta: "跨会话的任务" },
        { icon: "network", kind: "助手网络", title: "团队", meta: "跨会话的助手" },
        { icon: "globe", kind: "网络检索", title: "搜索", meta: "检索与抓取" },
        { icon: "server", kind: "MCP 主机", title: "工具", meta: "MCP 工具服务器" },
        { icon: "message-square", kind: "对话", title: "Telegram", meta: "外部聊天" },
        { icon: "book-open", kind: "手册", title: "Asterism", meta: "内置指南" },
      ],
      plugin: { kind: "插件", title: "你的", meta: "同一套公开 SDK" },
    },
    plugins: {
      title: "范式即插件。",
      body: "内置智能体在宿主中没有私有特权。资源、工具、卡片视图乃至全新的智能体协作范式，均通过同一套公开 SDK 加载。",
      sdkLink: "查看 @asterism-app/sdk",
      diagram: {
        builtinTitle: "builtin",
        builtinTag: "官方内置插件",
        builtinItems: ["助手、角色与助手网络", "目录、笔记、终端与手册", "子代理池、待办清单、网络检索与 MCP"],
        yoursTitle: "你的插件",
        yoursTag: "对等扩展边界",
        yoursItems: ["自定义资源与操作工具", "工作台卡片与分栏视图", "新的执行与组织范式"],
        sdkLayer: "@asterism-app/sdk  ·  @asterism-app/builtin-api",
        hostTitle: "Asterism 宿主",
        hostItems: ["会话管理", "链接可见性", "历史树存储", "原生多栏视口"],
      },
    },
    principles: [
      {
        term: "数据留在本地",
        detail: "会话、SQLite 历史记录与配置均保存在本机，无需 Asterism 账号。模型请求直连你配置的服务商。发往 Sentry 的基础错误报告可以关闭；原生崩溃转储需主动开启。",
      },
      {
        term: "自选模型",
        detail: "直连服务商与中转服务。从预设一键创建、自动导入参数，服务行为有差异时可逐项调整；模型连接与智能体角色彼此独立。",
      },
      {
        term: "开源透明",
        detail: "MIT 许可公开开发，宿主运行时、共享契约与内置插件同仓可查。",
      },
    ],
    download: {
      title: "下载",
      recommended: "匹配当前设备",
      all: "全部版本",
      copy: "复制",
      copied: "已复制",
      platforms: [
        { ...basePlatforms.mac, arch: "Apple 芯片" },
        basePlatforms.win,
        basePlatforms.linux,
      ],
      quarantine: {
        summary: "macOS 提示无法打开应用？",
        body: "macOS 安装包使用自签名证书，未经 Apple 公证。将 Asterism 移入「应用程序」后，可在终端清除隔离属性：",
      },
    },
    footer: {
      author: "dearain.dev",
      releases: "版本发布",
      license: "MIT 许可",
    },
  },
};
