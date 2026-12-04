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

export interface UseCaseShot {
  /** Describes what the screenshot shows; also rendered inside the placeholder until `src` is supplied. */
  alt: string;
  caption?: string;
  /** Paths under `public/`, one per color scheme. */
  src?: { light: string; dark: string };
}

export interface UseCase {
  id: string;
  /** Short label for the navigation row. */
  nav: string;
  need: string;
  /**
   * Each receiver and the objects linked to it, which is everything it sees and can use. A resource row, such as a
   * timer seeing an agent, means the resource can deliver to that agent.
   */
  sees: { who: string; what: string[] }[];
  body: string;
  /** The first shot is the main image; at most two detail shots follow. */
  shots: UseCaseShot[];
  origin?: { prefix: string; label: string; url: string };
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
  useCases: {
    title: string;
    body: string;
    seesTitle: string;
    label: string;
    previous: string;
    next: string;
    items: UseCase[];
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
    useCases: {
      title: "Arranged for the job.",
      body: "Each arrangement links every agent to what its task needs. What an agent sees, it can use, and nothing else takes up its context.",
      seesTitle: "Who sees what",
      label: "Use cases",
      previous: "Previous use case",
      next: "Next use case",
      items: [
        {
          id: "terminal",
          nav: "Shared terminal",
          need: "I already started the dev server. Watch it and fix whatever breaks.",
          sees: [{ who: "Agent", what: ["Terminal · zsh", "Directory · ~/app"] }],
          body: "The agent reads the same terminal screen you do and can type into it, so there is no second server to keep in step. The directory gives it the code. With only those two links, its context is the running app and its source.",
          shots: [
            { alt: "Canvas crop: the zsh Terminal and the ~/app Directory, both linked to one Agent.", caption: "One agent, two links." },
            { alt: "Terminal island showing the stack trace the agent read.", caption: "It reads the error from your terminal." },
            { alt: "Agent conversation: the file edit, then the restarted server's output.", caption: "It edits the file, then checks the screen again." },
          ],
        },
        {
          id: "brief",
          nav: "Morning brief",
          need: "Every weekday at nine, give me a short brief on what changed in the projects I follow.",
          sees: [
            { who: "Agent", what: ["Web", "Note · Morning brief"] },
            { who: "Alarm · weekdays 9:00", what: ["Agent"] },
          ],
          body: "At nine the alarm delivers its saved message to the agent, which searches and rewrites the note. You read the note, not the search trail. Reminders run while Asterism is open and the session is awake, so turn on Keep awake for the session.",
          shots: [
            { alt: "Canvas crop: Alarm linked to the Agent; Web and the Morning brief Note linked to the same Agent.", caption: "The alarm starts the agent. The note holds the result." },
            { alt: "Alarm card set to weekdays at 9:00.", caption: "Weekdays at 9:00." },
            { alt: "The Morning brief Note after this morning's run.", caption: "This morning's brief." },
          ],
        },
        {
          id: "research",
          nav: "Parallel research",
          need: "Answer one question from several sources without filling my main conversation with search results.",
          sees: [
            { who: "Lead agent", what: ["Subagent Pool"] },
            { who: "Subagent Pool", what: ["Web", "Directory · ~/papers"] },
          ],
          body: "The lead sees only the pool, so it splits the question and combines the answers. Each task researches one part in its own context, using the Web and Directory linked to the pool, and sends back a report. The lead's conversation keeps the reports, not every page that was read.",
          shots: [
            { alt: "Canvas crop: Lead Agent linked to a Subagent Pool; Web and the ~/papers Directory linked to the pool.", caption: "The pool has the sources. The lead has the pool." },
            { alt: "Subagent Pool island with three tasks running side by side.", caption: "Three questions, three contexts." },
            { alt: "The lead's answer, built from the three reports.", caption: "The lead combines the reports." },
          ],
          origin: {
            prefix: "Based on",
            label: "Anthropic's multi-agent research system",
            url: "https://www.anthropic.com/engineering/multi-agent-research-system",
          },
        },
        {
          id: "supervisor",
          nav: "Goal supervisor",
          need: "Keep a long migration moving, and call it done only when the tests pass.",
          sees: [
            { who: "Worker", what: ["Directory · ~/app", "Supervisor"] },
            { who: "Supervisor", what: ["Worker", "Note · Goal", "Directory · ~/app"] },
            { who: "Timer · every 30 min", what: ["Supervisor"] },
          ],
          body: "The worker does the migration. The supervisor has the goal note and the same directory, so it runs the tests itself instead of taking a \"done\" report at its word. Every half hour the timer wakes it: it asks for the next step, sends a failure back, or brings a blocker to you.",
          shots: [
            { alt: "Canvas crop: Timer linked to the Supervisor; Supervisor and Worker linked both ways; the Goal Note and the ~/app Directory.", caption: "Two agents, one goal, the same files." },
            { alt: "Supervisor conversation rejecting a \"done\" report because two tests still fail.", caption: "\"Done\" is checked, not trusted." },
            { alt: "Supervisor accepting the result after a passing test run.", caption: "Accepted on a passing run." },
          ],
          origin: {
            prefix: "Stop condition from",
            label: "Codex /goal",
            url: "https://developers.openai.com/codex/use-cases/follow-goals",
          },
        },
        {
          id: "intake",
          nav: "One list, many projects",
          need: "Drop tasks into one list and have each picked up by the agent working on the right project.",
          sees: [
            { who: "Router", what: ["Todo List · Inbox", "Mesh · team"] },
            { who: "Each project's worker", what: ["Its own Directory", "Mesh · team"] },
            { who: "Todo List · Inbox", what: ["Router"] },
            { who: "Mesh · team", what: ["Router", "Workers"] },
          ],
          body: "The router sees only the list and the Mesh channel, so its whole job is matching tasks to workers. Each worker, in its own session, sees its own project. A new task notifies the router, which passes it over the channel to the right worker, and the result comes back the same way. A worker is reachable while its session is awake.",
          shots: [
            { alt: "Canvas crop of the router session: the Inbox Todo List and the team Mesh linked to the Router.", caption: "The router sees the list and the channel." },
            { alt: "Mesh card listing members from three sessions.", caption: "Workers in three sessions." },
            { alt: "A worker session receiving a task from the router.", caption: "The task arrives where the work is." },
          ],
          origin: {
            prefix: "Router and Worker split from",
            label: "DeepSeek Harness, Exploring Super-agent Design",
            url: "https://x.com/DeepSeekHarness/article/2116857257245987236",
          },
        },
      ],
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
    useCases: {
      title: "按任务搭配。",
      body: "每种搭配只把任务需要的东西连给智能体。看得见的就能用，其余的不占它的上下文。",
      seesTitle: "谁看得见什么",
      label: "用例",
      previous: "上一个用例",
      next: "下一个用例",
      items: [
        {
          id: "terminal",
          nav: "共用终端",
          need: "开发服务器我已经跑起来了，帮我盯着，哪里报错就修哪里。",
          sees: [{ who: "智能体", what: ["终端 · zsh", "目录 · ~/app"] }],
          body: "智能体和你看的是同一个终端画面，也能直接输入，不用再另起一个服务器去对齐状态。目录给它代码。只连了这两样，它的上下文就是正在运行的程序和它的源码。",
          shots: [
            { alt: "画布局部：zsh 终端和 ~/app 目录都连到同一个智能体。", caption: "一个智能体，两条连线。" },
            { alt: "终端分栏，显示智能体读到的报错堆栈。", caption: "从你的终端里读到报错。" },
            { alt: "智能体对话：修改文件，随后是重启后的服务器输出。", caption: "改完文件，再看一眼终端。" },
          ],
        },
        {
          id: "brief",
          nav: "每日简报",
          need: "每个工作日早上九点，把我关注的项目有什么变化整理成一份简报。",
          sees: [
            { who: "智能体", what: ["网络检索", "笔记 · 晨间简报"] },
            { who: "闹钟 · 工作日 9:00", what: ["智能体"] },
          ],
          body: "九点一到，闹钟把保存好的消息发给智能体，它去检索，然后重写笔记。你读的是笔记，不用翻检索过程。提醒要在 Asterism 开着、会话没有休眠时才会触发，所以给这个会话打开“保持唤醒”。",
          shots: [
            { alt: "画布局部：闹钟连到智能体，网络检索和“晨间简报”笔记也连到这个智能体。", caption: "闹钟叫醒智能体，结果写进笔记。" },
            { alt: "闹钟卡片，设为工作日 9:00。", caption: "工作日 9:00。" },
            { alt: "今天早上运行后的“晨间简报”笔记。", caption: "今天早上的简报。" },
          ],
        },
        {
          id: "research",
          nav: "并行调研",
          need: "从几个来源回答同一个问题，但别让检索结果塞满我的主对话。",
          sees: [
            { who: "主智能体", what: ["子代理池"] },
            { who: "子代理池", what: ["网络检索", "目录 · ~/papers"] },
          ],
          body: "主智能体只看得见子代理池，所以它负责拆问题、合答案。每个子任务在自己的上下文里查一部分，用的是连给池子的网络检索和目录，最后交回一份报告。主对话里留下的是报告，不是读过的每一页。",
          shots: [
            { alt: "画布局部：主智能体连着子代理池，网络检索和 ~/papers 目录连到池子。", caption: "资料连给池子，池子连给主智能体。" },
            { alt: "子代理池分栏，三个任务同时运行。", caption: "三个问题，三份上下文。" },
            { alt: "主智能体根据三份报告给出的回答。", caption: "主智能体汇总报告。" },
          ],
          origin: {
            prefix: "思路来自",
            label: "Anthropic 的多智能体研究系统",
            url: "https://www.anthropic.com/engineering/multi-agent-research-system",
          },
        },
        {
          id: "supervisor",
          nav: "目标监督",
          need: "让一次耗时很长的迁移持续推进，测试全过了才算完成。",
          sees: [
            { who: "执行者", what: ["目录 · ~/app", "监督者"] },
            { who: "监督者", what: ["执行者", "笔记 · 目标", "目录 · ~/app"] },
            { who: "定时器 · 每 30 分钟", what: ["监督者"] },
          ],
          body: "执行者做迁移。监督者看得见目标笔记和同一个目录，所以它自己跑测试，不只听一句“做完了”。定时器每半小时叫醒它一次：要么让执行者继续下一步，要么把失败退回去，遇到卡住的地方就交给你决定。",
          shots: [
            { alt: "画布局部：定时器连到监督者，监督者和执行者双向相连，还有“目标”笔记和 ~/app 目录。", caption: "两个智能体，一个目标，同一份文件。" },
            { alt: "监督者对话：因为还有两个测试失败，退回了“已完成”的汇报。", caption: "“完成”要核实，不靠汇报。" },
            { alt: "测试全部通过后，监督者接受结果。", caption: "测试通过才接受。" },
          ],
          origin: {
            prefix: "停止条件参考",
            label: "Codex /goal",
            url: "https://developers.openai.com/codex/use-cases/follow-goals",
          },
        },
        {
          id: "intake",
          nav: "一个清单，多个项目",
          need: "任务都丢进一个清单，由负责对应项目的智能体各自接手。",
          sees: [
            { who: "路由", what: ["待办清单 · 收件箱", "助手网络 · team"] },
            { who: "各项目的执行者", what: ["各自的目录", "助手网络 · team"] },
            { who: "待办清单 · 收件箱", what: ["路由"] },
            { who: "助手网络 · team", what: ["路由", "执行者们"] },
          ],
          body: "路由只看得见清单和助手网络频道，所以它只做一件事：把任务交给合适的执行者。每个执行者在自己的会话里，只看得见自己的项目。新任务会通知路由，路由通过频道转给对应的执行者，结果也从这条路回来。执行者所在的会话醒着，才能被找到。",
          shots: [
            { alt: "路由会话的画布局部：“收件箱”待办清单和 team 助手网络连到路由。", caption: "路由看得见清单和频道。" },
            { alt: "助手网络卡片，列出来自三个会话的成员。", caption: "三个会话里的执行者。" },
            { alt: "某个执行者的会话收到路由转来的任务。", caption: "任务送到干活的地方。" },
          ],
          origin: {
            prefix: "路由与执行者的分工参考",
            label: "DeepSeek Harness《Exploring Super-agent Design》",
            url: "https://x.com/DeepSeekHarness/article/2116857257245987236",
          },
        },
      ],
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
