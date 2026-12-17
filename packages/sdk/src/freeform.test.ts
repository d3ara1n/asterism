import { expect, it } from "vitest";
import { parseTimedSource } from "./freeform.ts";

it("preserves source that begins with shell syntax or contains another separator", () => {
  const body = "@command\r\n--\ntimeout 60\n  ";
  expect(parseTimedSource(`--\n${body}`)).toEqual({ body });
  expect(parseTimedSource(`timeout 0.25\r\n--\r\n${body}`)).toEqual({ timeout: 0.25, body });
});

it.each([
  "timeout 5\n", "-- extra\n", "unknown 1\n--\n", "timeout 1\ntimeout 2\n--\n",
  "timeout 5s\n--\n", "timeout 0\n--\n", "timeout 2147483.648\n--\n",
])("rejects an invalid header before passing through any source (%j)", header => {
  expect(parseTimedSource(`${header}echo hello`)).toHaveProperty("error");
});
