import { expect, it } from "vitest";
import { planMediaResponse } from "./media.ts";

it("preserves offsets above 4 GiB and includes the last byte of a closed range", () => {
  const plan = planMediaResponse(5_000_000_000, "video/mp4", "GET", "bytes=4294967296-4294967300");
  expect(plan).toMatchObject({
    status: 206, range: { offset: 4_294_967_296, length: 5 },
    headers: { "Content-Length": "5", "Content-Range": "bytes 4294967296-4294967300/5000000000" },
  });
});

it("selects the tail from an open range, a suffix or a range extending past EOF", () => {
  for (const range of ["bytes=8-", "bytes=-2", "bytes=8-999"]) {
    expect(planMediaResponse(10, "video/webm", "GET", range)).toMatchObject({
      status: 206, range: { offset: 8, length: 2 }, headers: { "Content-Range": "bytes 8-9/10" },
    });
  }
});

it("distinguishes unsatisfiable ranges from ignored multipart or malformed requests", () => {
  for (const range of ["bytes=10-", "bytes=-0"]) {
    const plan = planMediaResponse(10, "video/mp4", "GET", range);
    expect(plan).toMatchObject({ status: 416, headers: { "Content-Range": "bytes */10" } });
    expect(plan.range).toBeUndefined();
  }
  for (const range of ["bytes=9-5", "bytes=0-1,7-9"]) {
    expect(planMediaResponse(10, "video/mp4", "GET", range)).toMatchObject({ status: 200, range: { offset: 0, length: 10 } });
  }
});

it("does not open a body for metadata or empty content", () => {
  const head = planMediaResponse(100, "video/mp4", "HEAD", "bytes=20-30");
  expect(head).toMatchObject({ status: 200, headers: { "Content-Length": "100" } });
  expect(head.range).toBeUndefined();
  expect(planMediaResponse(0, "video/mp4", "GET").range).toBeUndefined();
  expect(planMediaResponse(0, "video/mp4", "GET", "bytes=0-")).toMatchObject({ status: 416 });
});
