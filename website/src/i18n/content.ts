import type { RoleId } from "../roles";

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
  /** Caption shown on the canvas. */
  canvasCaption: string;
  /** Accessible description of the canvas. */
  canvasLabel: string;
  /** Industry pattern or product paradigm reference. */
  origin?: { prefix: string; label: string; url?: string };
}

export interface HistoryNoteVersion {
  heading: string;
  lines: string[];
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
    poolTitle: string;
    leadTitle: string;
    tasks: { title: string; badge: string }[];
    leadPrompt: string;
    leadToolLabel: string;
    leadToolBadge: string;
    leadReply: string;
  };
  supervisor: {
    workerTitle: string;
    supervisorTitle: string;
    goalTitle: string;
    timerTitle: string;
    timerTime: string;
    timerMsg: string;
    timerMeta: string;
    workerReport: string;
    supCheckTool: string;
    supFailBadge: string;
    supRejectReply: string;
    supWorkerFix: string;
    supPassBadge: string;
    supAcceptReply: string;
  };
  router: {
    todoTitle: string;
    routerTitle: string;
    meshTitle: string;
    /** Router first, then the two project workers. */
    members: { name: string }[];
    routerIncomingFrom: string;
    routerIncomingText: string;
    routerToolLabel: string;
    routerToolBadge: string;
    routerReply: string;
    workerTitle: string;
    workerToolLabel: string;
    workerToolBadge: string;
    workerReply: string;
  };
  peer: {
    archTitle: string;
    implTitle: string;
    noteTitle: string;
    archIncomingText: string;
    archToolLabel: string;
    archToolBadge: string;
    archReply: string;
    implToolLabel: string;
    implToolBadge: string;
    implReply: string;
  };
  scheduled: {
    agentTitle: string;
    chatTitle: string;
    alarmTitle: string;
    alarmTime: string;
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
    label: string;
    links: { label: string; href: string }[];
    releases: string;
    download: string;
    source: string;
    switchLabel: string;
    switchName: string;
  };
  hero: {
    dispatchLabel: string;
    dispatch: string;
    /** HTML: <em> marks the accented serif word. */
    lede: string;
    /** HTML: <strong> marks emphasis. */
    sublede: string;
    download: string;
    source: string;
    meta: string;
  };
  demo: {
    label: string;
    chapters: { title: string; body: string }[];
    ui: DemoUi;
  };
  askAgent: {
    label: string;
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
    sectionLabel: string;
    /** HTML: <em> marks the accented serif word. */
    title: string;
    body: string;
    topologyTitle: string;
    topologyHint: string;
    /** Accessible name of the section. */
    label: string;
    /** Caption of the zone that holds agents from other sessions. */
    otherSessions: string;
    logLabel: string;
    legend: { link: string; wake: string };
    items: Paradigm[];
    scenes: ParadigmScenes;
  };
  history: {
    label: string;
    /** HTML: <em> marks the accented serif word. */
    title: string;
    body: string;
    facts: { title: string; body: string }[];
    you: string;
    agent: string;
    branches: [string, string];
    branchFrom: string;
    /** t1 and t2 form the trunk; t3a/t4a continue the first branch and t3b/t4b the second. */
    turns: { id: "t1" | "t2" | "t3a" | "t4a" | "t3b" | "t4b"; tool?: string; text: string }[];
    note: { kind: string; title: string; follows: string; versions: [HistoryNoteVersion, HistoryNoteVersion] };
    directory: { kind: string; title: string; file: string; here: string; stays: string };
    hint: string;
  };
  open: {
    label: string;
    /** HTML: <em> marks the accented serif word. */
    title: string;
    body: string;
    stats: { commits: string; days: string; releases: string; license: string; licenseValue: string };
    added: string;
    removed: string;
    /** Tooltip line; {add}, {del} and {commits} are replaced. */
    tooltip: string;
    note: string;
    cta: string;
  };
  manifesto: {
    label: string;
    lines: { no: string; because: string }[];
    /** HTML: <em> marks the accented serif words. Leads into the roles band. */
    closing: string;
    closingBody: string;
  };
  roles: {
    label: string;
    /** HTML: <em> marks the accented serif word. */
    title: string;
    body: string;
    importLabel: string;
    importPath: string;
    cards: Record<RoleId, { tagline: string; body: string; traits: string[] }>;
    flip: string;
    flipBack: string;
    excerpt: string;
    /** Precedes each role's upstream repository, version and license. */
    adaptedFrom: string;
    preview: string;
    close: string;
    download: string;
  };
  links: {
    label: string;
    /** HTML: <em> marks the accented word. */
    title: string;
    body: string;
    steps: string[];
    hint: string;
    agentKind: string;
    agentTitle: string;
    notLinked: string;
    contextTitle: string;
    toolsLabel: string;
    system: string;
    empty: string;
    you: string;
    question: string;
    /** Answer keyed by the linked resource ids joined with "+" in canvas order, plus fallbacks. */
    answers: Record<string, string>;
    /** Linked resource ids for each guided step. */
    sequence: string[][];
    resources: { id: string; kind: string; title: string; state: string; tools: string[]; initial?: boolean }[];
  };
  objects: {
    title: string;
    body: string;
    count: string;
    countLabel: string;
    cells: {
      directory: { kind: string; title: string; body: string };
      terminal: { title: string; body: string; shared: string };
      note: { title: string; body: string; heading: string; lines: string[] };
      pool: { title: string; body: string; lead: string; tasks: string[]; context: string };
      mesh: { title: string; body: string; channel: string; members: { name: string; session: string }[] };
      web: { title: string; body: string; query: string; results: { title: string; domain: string }[] };
      chat: { title: string; body: string; providers: string[]; incoming: string; reply: string };
      schedule: { title: string; body: string; time: string; badge: string };
      todo: { title: string; body: string; items: string[] };
      browser: { title: string; body: string; url: string; button: string };
      mcp: { title: string; body: string; servers: { name: string; tools: string }[] };
      board: { title: string; body: string; tasks: string[] };
      plugin: { label: string; title: string; body: string; cta: string; href: string };
    };
  };
  download: {
    label: string;
    /** HTML: <em> marks the accented serif word. */
    title: string;
    body: string;
    recommended: string;
    all: string;
    copy: string;
    copied: string;
    platforms: PlatformAsset[];
    quarantine: { summary: string; body: string };
  };
  build: {
    label: string;
    title: string;
    body: string;
    steps: { title: string; body: string; code?: string }[];
    sdk: string;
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
      label: "Sections",
      links: [
        { label: "Objects", href: "#objects" },
        { label: "Links", href: "#links" },
        { label: "Paradigms", href: "#paradigms" },
        { label: "History", href: "#history" },
        { label: "Roles", href: "#roles" },
      ],
      releases: "Releases",
      download: "Download",
      source: "GitHub",
      switchLabel: "Read in Chinese",
      switchName: "中文",
    },
    hero: {
      dispatchLabel: "Release",
      dispatch: "v2.2 adds a built-in browser, Project Boards and headless sessions",
      lede: "A desktop for you and your <em>agents</em>.",
      sublede:
        "Put agents, files, terminals and tools on one canvas. <strong>Link each agent to what its task needs</strong>, and nothing else enters its context. Hand off work along links, branch from any turn.",
      download: "Download",
      source: "View source",
      meta: "macOS · Windows · Linux — MIT, local-first, bring your own models",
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
        sessionStart: "Session start",
        you: "You",
        continueHere: "Continue from here",
        branchesHere: "1 branch from here",
      },
    },
    askAgent: {
      label: "Ask an AI agent",
      title: "Not reading all that?",
      body: "Copy a prompt and let an AI agent introduce Asterism, then ask it whatever you want to know.",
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
      sectionLabel: "Paradigms",
      title: "One canvas, <em>many</em> paradigms.",
      body: "Most agent tools build in one way of organizing work: a subagent tree, a goal loop or a router. In Asterism each of them is an arrangement of the same objects and directed links.",
      topologyTitle: "Who sees what",
      topologyHint: "Hover to trace",
      label: "Multi-paradigm compositions",
      otherSessions: "Other sessions",
      logLabel: "What happens",
      legend: { link: "Arrow points to who can use it", wake: "Wakes on a schedule or event" },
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
          poolTitle: "Research",
          leadTitle: "Lead",
          tasks: [
            { title: "Storage layout", badge: "Done" },
            { title: "Replication", badge: "Done" },
            { title: "Benchmarks", badge: "Running" },
          ],
          leadPrompt: "Compare the three storage engines across our papers and docs.",
          leadToolLabel: "Delegate",
          leadToolBadge: "3 tasks",
          leadReply: "Synthesized all three reports into a trade-off matrix.",
        },
        supervisor: {
          workerTitle: "Worker",
          supervisorTitle: "Supervisor",
          goalTitle: "Goal",
          timerTitle: "Check-in",
          timerTime: "30:00",
          timerMsg: "Check migration status against Goal and run tests.",
          timerMeta: "Wakes Supervisor",
          workerReport: "Migration complete. Ready to wrap up.",
          supCheckTool: "Run tests",
          supFailBadge: "2 failed",
          supRejectReply: "Two auth fixture tests still fail. Fix session.spec.ts before closing.",
          supWorkerFix: "Updated the two auth fixtures; please re-check.",
          supPassBadge: "48 passed",
          supAcceptReply: "All 48 tests pass and criteria are met. Marking migration complete.",
        },
        router: {
          todoTitle: "Inbox",
          routerTitle: "Router",
          meshTitle: "team",
          members: [
            { name: "Router" },
            { name: "API Worker" },
            { name: "Web Worker" },
          ],
          routerIncomingFrom: "Inbox",
          routerIncomingText: "New task: Fix webhook retry backoff",
          routerToolLabel: "Mesh send",
          routerToolBadge: "API Worker",
          routerReply: "Dispatched to API Worker in backend-api.",
          workerTitle: "API Worker",
          workerToolLabel: "Edit file",
          workerToolBadge: "webhooks.ts",
          workerReply: "Added capped exponential backoff with jitter; unit tests pass.",
        },
        peer: {
          archTitle: "Architect",
          implTitle: "Implementer",
          noteTitle: "API Spec",
          archIncomingText: "Cursor encoder is up in src/cursor.ts—can you review the edge cases?",
          archToolLabel: "Read text",
          archToolBadge: "cursor.ts",
          archReply: "Looks clean. Add a tie-breaker on id and note it in API Spec.",
          implToolLabel: "Edit file",
          implToolBadge: "cursor.ts",
          implReply: "Updated cursor.ts and checked off the spec note.",
        },
        scheduled: {
          agentTitle: "Briefing",
          chatTitle: "Telegram",
          alarmTitle: "Weekday brief",
          alarmTime: "09:00",
          agentIncomingFrom: "Alarm · 09:00",
          agentIncomingText: "Check tracked releases and send the brief to Telegram.",
          agentSearchTool: "Web search",
          agentSendTool: "Send chat",
          agentReply: "Sent today's brief with 3 highlights to Telegram.",
        },
      },
    },
    history: {
      label: "History",
      title: "Branch from any <span class=\"nb\"><em>turn</em>.</span> The old path stays.",
      body: "History is a tree. Go back to any turn and continue from there. The earlier continuation stays where it was, and you can switch back to it.",
      facts: [
        { title: "Browsing changes nothing", body: "Looking at an earlier point leaves the current work as it is." },
        { title: "Continuing makes a branch", body: "Adding work at an earlier turn starts a new branch and keeps the previous one." },
        { title: "Some objects follow the branch", body: "Notes, Rooms and Project Boards rebuild their contents along the selected branch. Files, shared Todo lists and external services keep their current state." },
      ],
      you: "You",
      agent: "Writer",
      branches: ["Branch 1", "Branch 2"],
      branchFrom: "Branch from here",
      turns: [
        { id: "t1", text: "Draft the v2.3 release notes from CHANGELOG.md." },
        { id: "t2", tool: "read CHANGELOG.md", text: "Found 14 changes. Drafted a first pass in the Release brief." },
        { id: "t3a", text: "Make it a full article, one section per feature." },
        { id: "t4a", tool: "edit Release brief", text: "Rewrote the brief as a long-form post with six sections." },
        { id: "t3b", text: "Actually, keep it short: one line per change." },
        { id: "t4b", tool: "edit Release brief", text: "Cut the brief to 14 one-line entries and flagged one breaking change." },
      ],
      note: {
        kind: "Note",
        title: "Release brief",
        follows: "Follows the branch",
        versions: [
          { heading: "v2.3, a closer look", lines: ["Intro: why this release", "One section per feature", "Six screenshots"] },
          { heading: "v2.3 brief", lines: ["One line per change", "Flag breaking changes", "Link the release"] },
        ],
      },
      directory: { kind: "Directory", title: "~/asterism", file: "CHANGELOG.md", here: "on disk", stays: "Keeps its current state" },
      hint: "Click a branch to switch",
    },
    links: {
      label: "Linked means visible",
      title: "Nothing enters the context <em>unless you link it.</em>",
      body: "An agent sees the resources linked to it and can use exactly their tools. No hidden indexing, no ambient access. Change a link and the next request sees the change.",
      steps: ["An agent with nothing linked knows only the conversation.", "Link a Directory: its files and tools appear.", "Link a Note: shared material joins the context.", "The terminal stays unlinked, so the agent cannot type into it."],
      hint: "Toggle the cards to try it yourself.",
      agentKind: "Agent",
      agentTitle: "Writer",
      notLinked: "not linked",
      contextTitle: "Writer's context",
      toolsLabel: "tools",
      system: "# Resources visible to this request",
      empty: "(none linked)",
      you: "you ›",
      question: "Draft the release notes from recent changes.",
      answers: {
        none: "I can't see any project files or notes. Could you link the repository, or paste the changes here?",
        dir: "Reading CHANGELOG.md in ~/asterism… 14 entries since v2.2. Do you have a style brief, or should I pick a format?",
        note: "I have the Release brief, but no files. Link the repository and I'll check the brief against CHANGELOG.md.",
        "dir+note": "Read CHANGELOG.md and the Release brief. Drafted three sections, one line per change, breaking changes flagged.",
        other: "I can reach what you linked, but nothing with the project's changes yet. Link the repository?",
      },
      sequence: [[], ["dir"], ["dir", "note"], ["dir", "note"]],
      resources: [
        { id: "dir", kind: "Directory", title: "~/asterism", state: "path: ~/asterism · git: main", tools: ["read", "grep", "glob", "edit", "write", "exec"] },
        { id: "note", kind: "Note", title: "Release brief", state: "412 chars · updated 2m ago", tools: ["read", "grep", "edit", "write", "replace"] },
        { id: "web", kind: "Web", title: "Search", state: "provider: configured", tools: ["web_search", "web_fetch"] },
        { id: "chat", kind: "Chat", title: "#release", state: "Slack · thread followed", tools: ["read", "send", "see"] },
        { id: "term", kind: "Terminal", title: "zsh", state: "running · 80×24", tools: ["terminal_input", "read", "wait", "see"] },
      ],
    },
    objects: {
      title: "Everything is an object.",
      body: "Files, shells, notes, chats and schedules are cards on the canvas. Each one brings its own tools to the agents linked to it.",
      count: "18",
      countLabel: "built-in resource types, plus whatever plugins add",
      cells: {
        directory: { kind: "Directory", title: "Directory", body: "A real folder on disk. Linked agents read, search, edit and run commands in it." },
        terminal: { title: "Terminal", body: "A live shell you and the agent share. You watch every keystroke it types.", shared: "you + Writer" },
        note: { title: "Note", body: "Shared material in the session. Its text follows history branches.", heading: "v2.3 brief", lines: ["Lead with linked-is-visible", "One line per change", "Flag breaking changes"] },
        pool: { title: "Subagent Pool", body: "Delegate independent questions. Each task runs in its own context and returns only its report.", lead: "Lead", tasks: ["Storage layout", "Replication", "Benchmarks"], context: "own context" },
        mesh: { title: "Mesh", body: "A channel where agents in different sessions find each other and talk.", channel: "team", members: [{ name: "Router", session: "triage" }, { name: "API", session: "backend" }, { name: "Web", session: "website" }, { name: "Docs", session: "manual" }] },
        web: { title: "Web", body: "Search and fetch pages, with sources kept.", query: "Electron 36 release notes", results: [{ title: "Electron 36.0.0", domain: "electronjs.org" }, { title: "Breaking changes", domain: "github.com" }] },
        chat: { title: "Chat", body: "Bring Telegram, Slack, Discord or QQ conversations into the work.", providers: ["Telegram", "Slack", "Discord", "QQ"], incoming: "Is the release out?", reply: "Yes, v2.3 shipped at 14:02." },
        schedule: { title: "Timer & Alarm", body: "Wake an agent on a schedule with a saved prompt.", time: "Mon–Fri 09:00", badge: "On" },
        todo: { title: "Todo List", body: "Tasks shared across sessions, claimed by whoever picks them up.", items: ["Draft release notes", "Check CHANGELOG", "Publish to site"] },
        browser: { title: "Browser", body: "A built-in browser the agent can navigate and act in while you watch.", url: "localhost:4321", button: "Sign in" },
        mcp: { title: "MCP Host", body: "Connect MCP servers. Their tools appear for linked agents.", servers: [{ name: "issues", tools: "stdio" }, { name: "docs-search", tools: "http" }, { name: "warehouse", tools: "stdio" }] },
        board: { title: "Project Board", body: "A goal, task dependencies and review cycles that follow history branches.", tasks: ["Schema", "API", "UI", "Ship"] },
        plugin: { label: "Plugin", title: "Your object, same shape.", body: "Plugins add resources and tools through the same public SDK the built-in paradigm uses. Here, a plugin adds a patch tool to every Directory.", cta: "Read the plugin SDK", href: "https://github.com/d3ara1n/asterism/tree/main/packages/sdk" },
      },
    },
    open: {
      label: "Built in the open",
      title: "Built in the <em>open</em>.",
      body: "Every line of Asterism is public, from the first commit to the latest release. This is the repository's daily history: lines added above the axis, lines removed below it.",
      stats: { commits: "commits", days: "days of history", releases: "stable releases", license: "license", licenseValue: "MIT" },
      added: "added",
      removed: "removed",
      tooltip: "+{add} −{del} · {commits} commits",
      note: "Non-merge commits on main. Lockfiles, binaries, build output and snapshots are excluded.",
      cta: "Read the source",
    },
    manifesto: {
      label: "How we build",
      lines: [
        { no: "No rigid modes.", because: "Guardrails for yesterday's models become friction for tomorrow's." },
        { no: "No per-model forks.", because: "A working environment should outlast any one model." },
        { no: "No hidden context.", because: "What an agent can use is what you linked, and nothing else." },
        { no: "No account.", because: "Your sessions, history and settings stay on your machine." },
        { no: "No private privileges.", because: "The built-in paradigm is a plugin, on the same SDK as yours." },
      ],
      closing: "We provide the <em>primitives</em>. You define the workflow.",
      closingBody: "The arrangements above are examples, not built-in modes. Lasting habits go in agent roles, reusable methods in skills, new capabilities in plugins.",
    },
    roles: {
      label: "Agent roles",
      title: "Bring a familiar way of <em>working</em> to your model.",
      body: "Each role gives the agent a way to work, adapted from a well-known agent. Download one, import it, and select it in a new conversation with your own model. You can read and edit its instructions at any time.",
      importLabel: "Import at",
      importPath: "Settings → Agents → Import",
      cards: {
        codex: {
          tagline: "Explore, decide together, verify.",
          body: "Explore the project first, work through design decisions together and verify the result. The agent looks for independent questions it can delegate in parallel.",
          traits: ["Explores first", "Decides with you", "Delegates in parallel"],
        },
        opencode: {
          tagline: "Plan in the conversation, steer as it runs.",
          body: "Keep the plan in the conversation and steer the work as it unfolds. The agent shares key findings and delegates only when explicitly instructed.",
          traits: ["Plan in chat", "Steer mid-work", "Delegates on request"],
        },
        hermes: {
          tagline: "A batch of tasks, each one checked.",
          body: "Give the agent a batch of tasks. It loads relevant skills, tracks each item and checks the results with tools before marking the work done.",
          traits: ["Skills first", "Tracks every item", "Checks with tools"],
        },
        openclaw: {
          tagline: "Watches your chats, keeps the schedule.",
          body: "Ask the agent to watch a chat or run a regular check. It guides you through connection settings, links the resources and agrees with you on when to reply. Background work needs an active session and a running app.",
          traits: ["Watches chats", "Runs on a schedule", "Asks before replying"],
        },
      },
      flip: "Read the prompt",
      flipBack: "Back",
      excerpt: "From the instructions",
      adaptedFrom: "Adapted from",
      preview: "Full prompt",
      close: "Close",
      download: "Download role",
    },
    download: {
      label: "Download",
      title: "Start with <em>one</em> agent.",
      body: "Free and open source for macOS, Windows and Linux. Bring your own model provider; no Asterism account.",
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
    build: {
      label: "Build a plugin",
      title: "Add your own objects.",
      body: "Resources, tools, views and whole agent paradigms load through the public SDK. The built-in paradigm uses the same one.",
      steps: [
        { title: "Depend on the SDK", body: "Contracts, runtime and renderer entry points.", code: "npm i -D @asterism-app/sdk @asterism-app/plugin-build" },
        { title: "Build the artifact", body: "Asterism loads completed output, not source.", code: "npx asterism-plugin-build" },
        { title: "Load and restart", body: "Add the package directory in plugin settings, then restart Asterism." },
      ],
      sdk: "Read the SDK",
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
      label: "章节",
      links: [
        { label: "对象", href: "#objects" },
        { label: "链接", href: "#links" },
        { label: "协作方式", href: "#paradigms" },
        { label: "历史", href: "#history" },
        { label: "角色", href: "#roles" },
      ],
      releases: "版本",
      download: "下载",
      source: "GitHub",
      switchLabel: "Read in English",
      switchName: "EN",
    },
    hero: {
      dispatchLabel: "发布",
      dispatch: "v2.2 新增内置浏览器、项目看板和无界面会话",
      lede: "你和<em>智能体</em>的桌面。",
      sublede:
        "把智能体、文件、终端和工具放在一张画布上。<strong>任务需要什么，就把什么连给智能体</strong>，其余的不会进入它的上下文。工作沿链接交接，任意一轮都能分支。",
      download: "下载应用",
      source: "查看源码",
      meta: "macOS · Windows · Linux — MIT 开源，数据在本地，自带模型",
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
        sessionStart: "会话起点",
        you: "你",
        continueHere: "从此处继续",
        branchesHere: "此处有 1 条分支",
      },
    },
    askAgent: {
      label: "问问 AI",
      title: "不想读完整页？",
      body: "复制一段提示词，让 AI 助手介绍 Asterism，想知道什么再接着问。",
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
      sectionLabel: "协作方式",
      title: "一张画布，<em>多种</em>协作方式。",
      body: "多数智能体工具只内置一种组织方式：子代理树、目标循环或路由分发。在 Asterism 里，它们都是同一批对象与有向链接的不同排列。",
      topologyTitle: "谁看得见什么",
      topologyHint: "悬停可追踪",
      label: "多范式组合",
      otherSessions: "其他会话",
      logLabel: "过程",
      legend: { link: "箭头指向能使用它的一方", wake: "按定时或事件唤醒" },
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
          poolTitle: "调研",
          leadTitle: "主助手",
          tasks: [
            { title: "存储结构", badge: "已完成" },
            { title: "复制协议", badge: "已完成" },
            { title: "性能基准", badge: "进行中" },
          ],
          leadPrompt: "结合论文目录和网页资料，对比这三种存储引擎。",
          leadToolLabel: "委派任务",
          leadToolBadge: "3 项",
          leadReply: "已汇总三份调研报告并整理出权衡对比。",
        },
        supervisor: {
          workerTitle: "执行者",
          supervisorTitle: "监督者",
          goalTitle: "目标",
          timerTitle: "巡检",
          timerTime: "30:00",
          timerMsg: "对照目标笔记核查迁移进度并运行测试。",
          timerMeta: "唤醒 监督者",
          workerReport: "迁移已完成，可以收尾。",
          supCheckTool: "运行测试",
          supFailBadge: "2 项失败",
          supRejectReply: "仍有 2 个鉴权测试未通过，请先修复 session.spec.ts 再提交。",
          supWorkerFix: "两处测试夹具已修复，请复查。",
          supPassBadge: "48 项通过",
          supAcceptReply: "48 项测试全部通过，满足目标标准，确认迁移完成。",
        },
        router: {
          todoTitle: "收件箱",
          routerTitle: "路由",
          meshTitle: "team",
          members: [
            { name: "路由" },
            { name: "API 执行者" },
            { name: "官网执行者" },
          ],
          routerIncomingFrom: "收件箱",
          routerIncomingText: "新任务：修复 Webhook 重试退避",
          routerToolLabel: "频道发送",
          routerToolBadge: "API 执行者",
          routerReply: "已转交至 backend-api 会话的 API 执行者。",
          workerTitle: "API 执行者",
          workerToolLabel: "编辑文件",
          workerToolBadge: "webhooks.ts",
          workerReply: "已加上带抖动的上限指数退避，单元测试通过。",
        },
        peer: {
          archTitle: "架构师",
          implTitle: "实现者",
          noteTitle: "接口规格",
          archIncomingText: "src/cursor.ts 的游标编码已实现，麻烦核对边界情况。",
          archToolLabel: "读取文本",
          archToolBadge: "cursor.ts",
          archReply: "整体清晰，补上 id 次序消歧并同步到接口规格。",
          implToolLabel: "编辑文件",
          implToolBadge: "cursor.ts",
          implReply: "已更新 cursor.ts 并在规格笔记中勾选完成。",
        },
        scheduled: {
          agentTitle: "简报助手",
          chatTitle: "Telegram",
          alarmTitle: "工作日简报",
          alarmTime: "09:00",
          agentIncomingFrom: "闹钟 · 09:00",
          agentIncomingText: "检索关注项目的版本变化并发送到 Telegram。",
          agentSearchTool: "网络检索",
          agentSendTool: "发送对话",
          agentReply: "已向 Telegram 发送今日简报，共 3 条动态。",
        },
      },
    },
    history: {
      label: "历史",
      title: "从任意一轮<span class=\"nb\"><em>分支</em>，</span>旧路径原样保留。",
      body: "历史是一棵树。回到任意一轮继续，原来的后续留在原处，随时可以切回去。",
      facts: [
        { title: "浏览不会改变任何东西", body: "查看更早的位置时，当前工作保持不变。" },
        { title: "继续就会分支", body: "在更早的一轮上继续工作，会开出新分支，之前的分支保留。" },
        { title: "有些对象跟着分支走", body: "笔记、房间和项目看板会按所选分支重建内容。文件、共享待办清单和外部服务保持当前状态。" },
      ],
      you: "你",
      agent: "Writer",
      branches: ["分支 1", "分支 2"],
      branchFrom: "从这里分支",
      turns: [
        { id: "t1", text: "根据 CHANGELOG.md 起草 v2.3 发布说明。" },
        { id: "t2", tool: "read CHANGELOG.md", text: "共 14 项变更，初稿已写进「发布简报」。" },
        { id: "t3a", text: "写成一篇完整的文章，每个功能一节。" },
        { id: "t4a", tool: "edit 发布简报", text: "已改写成六节的长文。" },
        { id: "t3b", text: "还是简短些吧：每项变更一行。" },
        { id: "t4b", tool: "edit 发布简报", text: "已压成 14 行，并标出一项破坏性变更。" },
      ],
      note: {
        kind: "笔记",
        title: "发布简报",
        follows: "跟随分支",
        versions: [
          { heading: "v2.3 深度解读", lines: ["开篇：为什么有这个版本", "每个功能一节", "六张截图"] },
          { heading: "v2.3 简报", lines: ["每项变更一行", "标出破坏性变更", "附上发布链接"] },
        ],
      },
      directory: { kind: "目录", title: "~/asterism", file: "CHANGELOG.md", here: "磁盘上", stays: "保持当前状态" },
      hint: "点击分支切换",
    },
    links: {
      label: "连上才看得见",
      title: "没有连上的，<em>就不会进入上下文。</em>",
      body: "智能体只看得到连给它的资源，也只能用这些资源的工具。没有暗中索引，没有默认权限。改一条链接，下一次请求就会看到变化。",
      steps: ["什么都没连时，智能体只知道对话本身。", "连上目录：文件和工具出现了。", "连上笔记：共用材料进入上下文。", "终端没有连上，智能体就没法在里面打字。"],
      hint: "点击卡片，自己试试。",
      agentKind: "智能体",
      agentTitle: "Writer",
      notLinked: "未连接",
      contextTitle: "Writer 的上下文",
      toolsLabel: "个工具",
      system: "# 本次请求可见的资源",
      empty: "（未连接任何资源）",
      you: "你 ›",
      question: "根据最近的改动起草发布说明。",
      answers: {
        none: "我看不到任何项目文件或笔记。可以把仓库连给我，或者把改动贴过来吗？",
        dir: "正在读 ~/asterism 里的 CHANGELOG.md……v2.2 之后有 14 条。有风格要求吗，还是我来定格式？",
        note: "我拿到了发布要点，但看不到文件。把仓库连上，我就拿要点和 CHANGELOG.md 对照。",
        "dir+note": "读了 CHANGELOG.md 和发布要点。已起草三节，每项改动一行，不兼容改动已标出。",
        other: "你连上的我都能用，但里面没有项目的改动。要不要把仓库连上？",
      },
      sequence: [[], ["dir"], ["dir", "note"], ["dir", "note"]],
      resources: [
        { id: "dir", kind: "目录", title: "~/asterism", state: "path: ~/asterism · git: main", tools: ["read", "grep", "glob", "edit", "write", "exec"] },
        { id: "note", kind: "笔记", title: "发布要点", state: "412 字 · 2 分钟前更新", tools: ["read", "grep", "edit", "write", "replace"] },
        { id: "web", kind: "网络", title: "搜索", state: "provider: 已配置", tools: ["web_search", "web_fetch"] },
        { id: "chat", kind: "聊天", title: "#release", state: "Slack · 已关注该话题", tools: ["read", "send", "see"] },
        { id: "term", kind: "终端", title: "zsh", state: "运行中 · 80×24", tools: ["terminal_input", "read", "wait", "see"] },
      ],
    },
    objects: {
      title: "一切皆对象。",
      body: "文件、终端、笔记、聊天和定时任务都是画布上的卡片。连给哪个智能体，就把自己的工具带给哪个智能体。",
      count: "18",
      countLabel: "种内置资源，插件还能再加",
      cells: {
        directory: { kind: "目录", title: "目录", body: "磁盘上的真实文件夹。连上的智能体可以在里面读、搜、改文件，运行命令。" },
        terminal: { title: "终端", body: "你和智能体共用的实时 Shell，它敲的每一个字你都看得到。", shared: "你 + Writer" },
        note: { title: "笔记", body: "会话里共用的材料，内容跟随历史分支。", heading: "v2.3 要点", lines: ["先讲连上才看得见", "每项改动一行", "标出不兼容改动"] },
        pool: { title: "子智能体池", body: "把互不相关的问题分派出去，每个任务在自己的上下文里跑，只交回报告。", lead: "Lead", tasks: ["存储布局", "复制机制", "性能测试"], context: "独立上下文" },
        mesh: { title: "Mesh", body: "一个频道，让不同会话里的智能体互相发现、直接对话。", channel: "team", members: [{ name: "Router", session: "triage" }, { name: "API", session: "backend" }, { name: "Web", session: "website" }, { name: "Docs", session: "manual" }] },
        web: { title: "网络", body: "搜索和抓取网页，来源一并保留。", query: "Electron 36 release notes", results: [{ title: "Electron 36.0.0", domain: "electronjs.org" }, { title: "Breaking changes", domain: "github.com" }] },
        chat: { title: "聊天", body: "把 Telegram、Slack、Discord 或 QQ 里的对话接进工作里。", providers: ["Telegram", "Slack", "Discord", "QQ"], incoming: "新版发了吗？", reply: "发了，v2.3 在 14:02 上线。" },
        schedule: { title: "计时器与闹钟", body: "按计划叫醒智能体，并送上预先写好的提示。", time: "周一至周五 09:00", badge: "开" },
        todo: { title: "待办列表", body: "跨会话共享的任务，谁接手就由谁认领。", items: ["起草发布说明", "核对 CHANGELOG", "发布到网站"] },
        browser: { title: "浏览器", body: "内置浏览器，智能体可以在里面打开页面、点击操作，你在旁边看着。", url: "localhost:4321", button: "登录" },
        mcp: { title: "MCP 主机", body: "连接 MCP 服务器，它们的工具就会出现在连上的智能体里。", servers: [{ name: "issues", tools: "stdio" }, { name: "docs-search", tools: "http" }, { name: "warehouse", tools: "stdio" }] },
        board: { title: "项目看板", body: "目标、任务依赖和审查循环，都跟随历史分支。", tasks: ["Schema", "API", "UI", "发布"] },
        plugin: { label: "插件", title: "你的对象，同样的形状。", body: "插件通过和内置范式同一套公开 SDK 来增加资源和工具。这个例子里，一个插件给所有目录加上了打补丁工具。", cta: "阅读插件 SDK", href: "https://github.com/d3ara1n/asterism/tree/main/packages/sdk" },
      },
    },
    open: {
      label: "公开开发",
      title: "在<em>公开</em>处构建。",
      body: "Asterism 的每一行代码都是公开的，从第一次提交到最新版本。下面是仓库每天的变化：横轴上方是新增行数，下方是删除行数。",
      stats: { commits: "次提交", days: "天的开发历史", releases: "个正式版本", license: "许可证", licenseValue: "MIT" },
      added: "新增",
      removed: "删除",
      tooltip: "+{add} −{del} · {commits} 次提交",
      note: "main 分支上的非合并提交，不含锁文件、二进制文件、构建产物和快照。",
      cta: "查看源码",
    },
    manifesto: {
      label: "我们怎么做",
      lines: [
        { no: "不设死模式。", because: "为过去的模型设的护栏，会变成未来模型的绊脚石。" },
        { no: "不为模型分叉。", because: "工作环境应该比任何一个模型活得更久。" },
        { no: "不藏上下文。", because: "智能体能用的，就是你连给它的，没有别的。" },
        { no: "不要账号。", because: "会话、历史和设置都留在你自己的电脑上。" },
        { no: "不留特权。", because: "内置范式也是插件，和你用同一套 SDK。" },
      ],
      closing: "我们提供<em>原语</em>，你定义工作流。",
      closingBody: "上面的排列都是示例，不是内置模式。长期习惯写进智能体角色，可复用的方法写成技能，新能力做成插件。",
    },
    roles: {
      label: "智能体角色",
      title: "用自己的模型，延续熟悉的<em>工作方式</em>。",
      body: "每个角色改编自一个知名的智能体，给助手一套工作方式。下载并导入，在新对话里选用它。你可以随时查看和修改它的提示词。",
      importLabel: "导入位置",
      importPath: "设置 → 助手角色 → 导入",
      cards: {
        codex: {
          tagline: "先了解，一起定，再核验。",
          body: "先了解项目，和你一起敲定设计细节，实施后核验结果。遇到可以并行调查的问题，助手会主动考虑分给子代理。",
          traits: ["先探索", "和你一起决定", "并行委派"],
        },
        opencode: {
          tagline: "在对话里定方案，边做边调。",
          body: "在对话里打磨方案，实施中随时听取你的调整。助手会简短汇报重要发现，只在收到明确指示时才委派任务。",
          traits: ["对话里定方案", "中途可调整", "只在指示时委派"],
        },
        hermes: {
          tagline: "一批任务，逐项核实。",
          body: "把一批任务交给助手。它会加载相关技能，逐项跟踪进度，用工具核实结果后再标记完成。",
          traits: ["先查技能", "逐项跟踪", "用工具核实"],
        },
        openclaw: {
          tagline: "帮你盯着聊天，按时办事。",
          body: "让助手留意聊天消息或定时检查。它会引导你配置连接，接好所需资源，和你约定什么时候可以对外回复。后台值守需要应用运行、会话保持活跃。",
          traits: ["留意聊天", "按时检查", "回复前先约定"],
        },
      },
      flip: "查看提示词",
      flipBack: "返回",
      excerpt: "提示词节选",
      adaptedFrom: "改编自",
      preview: "完整英文提示词",
      close: "关闭",
      download: "下载角色",
    },
    download: {
      label: "下载",
      title: "从<em>一个</em>智能体开始。",
      body: "免费开源，支持 macOS、Windows 和 Linux。用你自己的模型服务，不需要 Asterism 账号。",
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
    build: {
      label: "开发插件",
      title: "加入你自己的对象。",
      body: "资源、工具、视图，乃至整套智能体范式，都通过公开 SDK 加载。内置范式用的也是它。",
      steps: [
        { title: "依赖 SDK", body: "契约、运行时和界面入口。", code: "npm i -D @asterism-app/sdk @asterism-app/plugin-build" },
        { title: "构建产物", body: "Asterism 加载构建好的产物，不加载源码。", code: "npx asterism-plugin-build" },
        { title: "加载并重启", body: "在插件设置里添加包目录，然后重启 Asterism。" },
      ],
      sdk: "阅读 SDK",
    },
    footer: {
      author: "dearain.dev",
      releases: "版本发布",
      license: "MIT 许可",
    },
  },
};
