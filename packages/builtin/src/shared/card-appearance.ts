import type { CardAppearance } from "@asterism-app/sdk/contracts";

/** Geometry declarations for built-in resources, shared by backend placement and frontend cards. */
export const agentCard = { width: 560, height: 640, minWidth: 480, minHeight: 480 } satisfies CardAppearance;
export const noteCard = { width: 340, height: 320, minWidth: 280, minHeight: 160 } satisfies CardAppearance;
export const directoryCard = { width: 340, height: 360, minWidth: 280, minHeight: 200 } satisfies CardAppearance;
export const manualCard = { width: 340, height: 360, minWidth: 280, minHeight: 200 } satisfies CardAppearance;
export const terminalCard = { width: 720, height: 440, minWidth: 360, minHeight: 220 } satisfies CardAppearance;
export const mcpCard = { width: 360, height: 300, minWidth: 280, minHeight: 160 } satisfies CardAppearance;
export const webCard = { width: 340, height: 300, minWidth: 260, minHeight: 160 } satisfies CardAppearance;
export const conversationsCard = { width: 360, height: 420, minWidth: 300, minHeight: 240 } satisfies CardAppearance;
export const chatCard = { width: 380, height: 480, minWidth: 300, minHeight: 280 } satisfies CardAppearance;
export const meshCard = { width: 340, height: 300, minWidth: 280, minHeight: 200 } satisfies CardAppearance;
export const subagentPoolCard = { width: 420, height: 420, minWidth: 320, minHeight: 240 } satisfies CardAppearance;
export const scheduleCard = { width: 320, height: 380, minWidth: 280, minHeight: 340 } satisfies CardAppearance;
export const todoListCard = { width: 460, height: 460, minWidth: 360, minHeight: 280 } satisfies CardAppearance;
export const roomCard = { width: 420, height: 500, minWidth: 320, minHeight: 300 } satisfies CardAppearance;
export const boardCard = { width: 520, height: 480, minWidth: 340, minHeight: 280 } satisfies CardAppearance;
export const sessionManagerCard = { width: 340, height: 280, minWidth: 280, minHeight: 200 } satisfies CardAppearance;
export const browserCard = { width: 640, height: 460, minWidth: 360, minHeight: 280 } satisfies CardAppearance;
