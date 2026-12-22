import { expect, it } from "vitest";
import { replyCharacters } from "./reply-characters";

it("Counts nested labels and punctuation once without link targets, formatting, or whitespace", () => {
  // 结果：已完成！
  expect(replyCharacters("# 结果：\n\n- [**已完成**](https://example.org) ！")).toBe(7);
});

it("Counts literal code and escaped punctuation, but not fence syntax or widget source", () => {
  // * + a_b + x++;
  expect(replyCharacters("\\* `a_b`\n\n```js\nx++;\n```\n\n```widget\n<div>Demo</div>\n```")).toBe(8);
});

it("Treats combined accents and emoji sequences as single characters", () => {
  expect(replyCharacters("e\u0301 👩🏽‍💻")).toBe(2);
});
