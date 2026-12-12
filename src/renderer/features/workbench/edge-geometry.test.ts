import { getBezierPath, getSmoothStepPath, Position } from "@xyflow/react";
import { describe, expect, it } from "vitest";
import { nativePathCollision, type ObstacleRect } from "./edge-geometry";

describe("Native edge obstacle checks", () => {
  const source: ObstacleRect = { id: "a", x: 0, y: 0, width: 100, height: 100 };
  const target: ObstacleRect = { id: "b", x: 400, y: 200, width: 100, height: 100 };

  it("ignores source and target cards while keeping clear native curves unblocked", () => {
    const [path] = getBezierPath({
      sourceX: 100, sourceY: 50, sourcePosition: Position.Right,
      targetX: 400, targetY: 250, targetPosition: Position.Left,
    });
    const bystander: ObstacleRect = { id: "c", x: 180, y: 360, width: 120, height: 80 };
    expect([source, target, bystander].some(nativePathCollision(path, "a", "b", 12))).toBe(false);
  });

  it("detects when a curved bezier bulges into an intermediate card even if the straight chord would clear it", () => {
    const [path] = getBezierPath({
      sourceX: 100, sourceY: 50, sourcePosition: Position.Right,
      targetX: 400, targetY: 250, targetPosition: Position.Left,
    });
    // Placed in the upper-right bulge of the cubic curve rather than on the straight diagonal chord.
    const blocker: ObstacleRect = { id: "c", x: 210, y: 65, width: 60, height: 40 };
    const collides = nativePathCollision(path, "a", "b", 12);
    expect(collides(blocker)).toBe(true);
    expect(collides({ ...blocker, y: 400 })).toBe(false);
  });

  it("detects collisions on smoothstep paths including padding around intermediate cards", () => {
    const [path] = getSmoothStepPath({
      sourceX: 100, sourceY: 50, sourcePosition: Position.Right,
      targetX: 400, targetY: 250, targetPosition: Position.Left,
      borderRadius: 12,
    });
    const nearVerticalRun: ObstacleRect = { id: "c", x: 258, y: 120, width: 80, height: 60 };
    expect(nativePathCollision(path, "a", "b", 12)(nearVerticalRun)).toBe(true);
    expect(nativePathCollision(path, "a", "b", 4)(nearVerticalRun)).toBe(false);
  });
});
