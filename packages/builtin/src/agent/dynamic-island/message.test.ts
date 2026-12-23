import { expect, it } from "vitest";
import { islandLine, originalInput } from "./message";

it("keeps prose on either side of a widget and hides source even before a nested fence closes", () => {
  const partial = "**Result**\n\n> ~~~widget\n> <button>private source</button>";
  expect(islandLine(partial)).toBe("Result");
  const complete = `${partial}\n> ~~~\n\nSee [details](resource:target/).`;
  expect(islandLine(complete)).toBe("Result See details.");
  expect(originalInput(complete).text).not.toContain("private source");
});

it("leaves original input with a widget mention and a literal code example intact", () => {
  const input = "Explain the widget format:\n\n````md\n```widget\nExample\n```\n````";
  expect(originalInput(input).text).toBe(input);
});

it.each(["widget[Preview]", "widget{height=200}"])("omits input source for a decorated %s fence", language => {
  const result = originalInput(`Read this:\n\n\`\`\`${language}\nprivate source\n\`\`\``);
  expect(result.rich).toBe(true);
  expect(result.text.trim()).toBe("Read this:");
});

it("keeps table cell labels in the compact line without exposing link destinations", () => {
  const table = "| Task | Status |\n| --- | --- |\n| [Build](resource:logs/) | **Passed** |";
  expect(islandLine(table)).toBe("Task · Status Build · Passed");
});
