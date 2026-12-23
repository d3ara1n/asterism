import { describe, expect, it, vi } from "vitest";
import { sessionSnapshot } from "@asterism-app/runtime/plugins/records.ts";
import { nodeView } from "@asterism-app/runtime/session/view.ts";
import { message, node, text, thinking } from "@asterism-app/runtime/session/test-nodes.ts";
import type { SessionNode } from "@asterism-app/runtime/shared/session.ts";
import { automaticNamingTrigger, cleanTitle, collectTurns, namingPrompt } from "./policy.ts";

function snapshot(nodes: SessionNode[]) {
  return sessionSnapshot(nodeView("s", "", nodes, nodes.at(-1)!.id));
}

describe("domain material for automatic naming", () => {
  it("skips naming history when a commit contains only event, output and grouped input records", () => {
    const view = snapshot([
      node("event", null, message("a", "PR opened", true, {
        kind: "event", resource: { sessionId: "s", id: "repo", kind: "example/github" }, name: "Repository",
      })),
      node("reply", "event", text("a", "reply", 0, "Reviewed")),
      node("group", "reply", { ...message("r", "Grouped input"), group: "run" }),
    ]);
    const query = vi.spyOn(view.records, "query");
    expect(automaticNamingTrigger(view, view.records.all({ scope: "timeline" }))).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it("ignores grouped inputs for checkpoints and material but preserves them as Agent request positions", () => {
    const view = snapshot([
      node("group", null, { ...message("r", "Grouped input"), group: "run" }),
      node("first", "group", message("a", "Review the design")),
      node("other", "first", { ...message("r", "Another run"), group: "other" }),
      node("answer", "other", text("a", "reply", 0, "Consistent", { requestParentId: "other" })),
    ]);
    expect(automaticNamingTrigger(view, view.records.all({ scope: "timeline", ids: ["first", "other"] })))
      .toEqual({ level: "initial", messageId: "first" });
    expect(collectTurns(view)).toEqual([{ user: "Review the design", assistant: "Consistent" }]);
  });

  it("pairs interleaved agents by request start, updates the original turn on continuation, merges body blocks in order, and excludes thinking and incomplete text", () => {
    const records = [
      node("a1", null, message("a", "修复登录")), node("b1", "a1", message("b", "整理账单")),
      node("a-progress", "b1", text("a", "progress", 0, "正在检查", { requestParentId: "b1" })),
      node("b-final", "a-progress", text("b", "b-final", 0, "已核对账单", { requestParentId: "a-progress" })),
      node("a-final-2", "b-final", text("a", "a-final", 2, "通过测试", { requestParentId: "b-final" })),
      node("a-final-1", "a-final-2", text("a", "a-final", 1, "修复 token 刷新", { requestParentId: "b-final" })),
      node("thinking", "a-final-1", thinking("a", "thinking", 0, "秘密思考", { requestParentId: "a-final-1" })),
      node("partial", "thinking", text("a", "partial", 0, "不完整产出", { requestParentId: "thinking", complete: false })),
      node("a2", "partial", message("a", "补充说明")),
      node("late", "a2", text("a", "late", 0, "原请求迟到的回复", { requestParentId: "a1" })),
    ];
    expect(collectTurns(snapshot(records))).toEqual([
      { user: "修复登录", assistant: "原请求迟到的回复" },
      { user: "整理账单", assistant: "已核对账单" },
      { user: "补充说明" },
    ]);
    expect(collectTurns(snapshot(records.slice(0, -2)))[0]?.assistant).toBe("修复 token 刷新\n通过测试");
  });

  it("retains the first and last four turns of long conversations, preserves field beginnings and endings and role structure, and allows the latest user input to lack a reply", () => {
    const turns = Array.from({ length: 12 }, (_, i) => ({ user: `用户${i + 1}`, assistant: `结果${i + 1}` }));
    turns[0]!.user = "开头" + "x".repeat(300) + "末尾";
    const prompt = namingPrompt([...turns, { user: "最后请求" }]);
    expect(prompt).toContain("开头");
    expect(prompt).toContain("末尾");
    for (const index of [2, 3, 4, 10, 11, 12]) expect(prompt).toContain("用户" + index);
    for (const index of [5, 6, 7, 8, 9]) expect(prompt).not.toContain("用户" + index);
    expect(prompt).toContain("最后请求");
    expect(prompt).toContain("结果12");
    expect(prompt).toMatch(/5.*omit/i);
  });

  it("excludes event turns and their replies without borrowing them for a preceding user turn", () => {
    const records = [
      node("user", null, message("a", "Review the design")),
      node("answer", "user", text("a", "answer", 0, "The design is consistent.", { requestParentId: "user" })),
      node("event", "answer", message("a", "PR #128 opened", true, {
        kind: "event", resource: { sessionId: "s", id: "repo", kind: "example/github" }, name: "Repository",
      })),
      node("review", "event", text("a", "review", 0, "PR #128 has a cancellation bug.", { requestParentId: "event" })),
      node("next", "review", message("a", "Explain the design")),
    ];
    expect(collectTurns(snapshot(records))).toEqual([
      { user: "Review the design", assistant: "The design is consistent." },
      { user: "Explain the design" },
    ]);
  });

  it("removes title wrappers and limits length by Unicode characters, preserving an empty title", () => {
    expect(cleanTitle('<title>Title: “修复登录。”</title>')).toBe("修复登录");
    expect(Array.from(cleanTitle("🛠".repeat(70)))).toHaveLength(50);
    expect(cleanTitle("<title> </title>")).toBe("");
  });
});
