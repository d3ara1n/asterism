import { expect, it } from "vitest";
import { formatRendererFailure } from "./renderer-failure-details.ts";

it("keeps both stacks intact without repeating the exception heading", () => {
  const message = "TypeError: missing value";
  const stack = `${message}\n    at read (module.js:10:5)`;
  const componentStack = "\n    at Panel\n    at Sidebar";
  const details = formatRendererFailure({ stage: "render", message, stack, componentStack });
  expect(details.split(message)).toHaveLength(2);
  expect(details).toContain(stack);
  expect(details).toContain(componentStack);
});

it("keeps the message when a custom stack omits it", () => {
  const stack = "    at startup.js:5:9";
  const details = formatRendererFailure({ stage: "startup", message: "startup failed", stack });
  expect(details).toContain("startup failed");
  expect(details).toContain(stack);
});
