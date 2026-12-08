import { defineModule, defineTopLevelTool, implementCall, PluginApiError, type ResourceRef } from "@asterism-app/sdk/runtime";
import { usageRelations, usageSubjectKinds } from "@asterism-app/sdk/contracts";
import { z } from "zod";
import { TextError, readToModel } from "../shared/text.ts";
import { filesystemFailure } from "../filesystem/errors.ts";
import { fileFailure } from "../filesystem/file-io.ts";
import type { SkillCatalog } from "./catalog.ts";
import { SkillRead, SkillRefresh, SkillList, ReadSkillFile, skillReadArgsSchema } from "./contract.ts";

export function createSkillsModule(catalog: SkillCatalog) {
  return defineModule(plugin => {
    const linkedOf = (receiver?: ResourceRef): readonly ResourceRef[] => {
      if (!receiver) return [];
      try { return plugin.session(receiver.sessionId).snapshot().resources.linkedTo(receiver).map(resource => resource.ref); }
      catch { return []; }
    };
    return {
      calls: [implementCall(SkillList, async ({ receiver }, { signal }) => {
        signal.throwIfAborted();
        const skills = await catalog.skillsFor(linkedOf(receiver), signal);
        return skills.map(({ directory: _directory, source, ...skill }) => ({
          ...skill,
          source: { id: source.id, plugin: source.plugin },
        }));
      }), implementCall(ReadSkillFile, async ({ name, path, receiver }, { signal }) => {
        try { return { text: await catalog.text(name, path, signal, linkedOf(receiver)) }; }
        catch (error) {
          signal.throwIfAborted();
          if (error instanceof PluginApiError) throw error;
          return fileFailure(error);
        }
      })],
      topLevelTools: [defineTopLevelTool({
        id: SkillRead.id,
        name: "skill_read",
        description: "Read a skill's instructions or a supporting UTF-8 file within its package.",
        guidelines: [
          "The system prompt lists model-visible skills with names and descriptions. Some installed skills are omitted from that catalog and supplied by the user through references; skill_read resolves any installed skill name through the current catalog.",
          "path is relative to the selected skill package. For filesystem-backed skills, package file reads stay within that directory, including symbolic link resolution.",
          "offset and limit select lines; lines longer than 16000 characters are returned as excerpts. nextOffset identifies where remaining content starts.",
        ],
        argsSchema: skillReadArgsSchema, resultSchema: SkillRead.schema,
        effect: "read", execution: "parallel",
        async execute(args, { caller, session, signal, recordUsage }) {
          try {
            const linked = session.snapshot().resources.linkedTo(caller.ref).map(resource => resource.ref);
            return { kind: "succeeded", data: await catalog.read(args, signal, skill => recordUsage({
              kind: usageSubjectKinds.skill, id: skill.name, source: skill.source.id, relation: usageRelations.read, part: args.path,
            }), linked) };
          }
          catch (error) {
            if (signal.aborted) return { kind: "cancelled", message: "Skill reading was cancelled." };
            if (error instanceof PluginApiError) return { kind: "rejected", error: { code: error.reason ?? error.code, message: error.message } };
            if (error instanceof TextError) return error.outcome();
            return filesystemFailure(error, "Read skill file");
          }
        },
        toModel: data => [
          `Skill: ${data.name}`,
          ...(data.directory ? [`Directory: ${data.directory}`] : []),
          `File: ${data.path}`,
          readToModel(data, "offset"),
        ].join("\n"),
      }), defineTopLevelTool({
        id: SkillRefresh.id, name: "skill_refresh",
        description: "Refresh the shared skill catalog from installed skills after adding, editing or removing a skill.",
        guidelines: ["The updated catalog is shared by all Agents and settings. Subsequent model requests receive its model-visible names and descriptions. The result reports the skill count and discovery issues."],
        argsSchema: z.strictObject({}).describe("Empty parameter object."),
        resultSchema: SkillRefresh.schema, effect: "write", execution: "sequential",
        async execute(_args, { caller, session, signal }) {
          signal.throwIfAborted();
          await catalog.refresh(signal);
          const linked = session.snapshot().resources.linkedTo(caller.ref).map(resource => resource.ref);
          return { kind: "succeeded", data: await catalog.summaryFor(linked, signal) };
        },
      })],
    };
  });
}
