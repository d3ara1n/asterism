import { getBezierPath, getSmoothStepPath, Position } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { isNativePathBlocked, type ObstacleRect } from "./edge-geometry";

describe("Native edge obstacle checks", () => {
  const source: ObstacleRect = { id: "a", x: 0, y: 0, width: 100, height: 100 };
  const target: ObstacleRect = { id: "b", x: 400, y: 200, width: 100, height: 100 };

  it("ignores source and target cards while keeping clear native curves unblocked", () => {
    const [path] = getBezierPath({
      sourceX: 100, sourceY: 50, sourcePosition: Position.Right,
      targetX: 400, targetY: 250, targetPosition: Position.Left,
    });
    const bystander: ObstacleRect = { id: "c", x: 180, y: 360, width: 120, height: 80 };
    expect(isNativePathBlocked(path, [source, target, bystander], "a", "b", 12)).toBe(false);
  });

  it("detects when a curved bezier bulges into an intermediate card even if the straight chord would clear it", () => {
    const [path] = getBezierPath({
      sourceX: 100, sourceY: 50, sourcePosition: Position.Right,
      targetX: 400, targetY: 250, targetPosition: Position.Left,
    });
    // Placed in the upper-right bulge of the cubic curve rather than on the straight diagonal chord.
    const blocker: ObstacleRect = { id: "c", x: 210, y: 65, width: 60, height: 40 };
    expect(isNativePathBlocked(path, [source, target, blocker], "a", "b", 12)).toBe(true);
  });

  it("detects collisions on smoothstep paths including padding around intermediate cards", () => {
    const [path] = getSmoothStepPath({
      sourceX: 100, sourceY: 50, sourcePosition: Position.Right,
      targetX: 400, targetY: 250, targetPosition: Position.Left,
      borderRadius: 12,
    });
    const nearVerticalRun: ObstacleRect = { id: "c", x: 258, y: 120, width: 80, height: 60 };
    expect(isNativePathBlocked(path, [source, target, nearVerticalRun], "a", "b", 12)).toBe(true);
    expect(isNativePathBlocked(path, [source, target, nearVerticalRun], "a", "b", 4)).toBe(false);
  });
});
