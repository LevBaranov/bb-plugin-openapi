// bb-plugin-openapi — BB plugin backend entry.
//
// The plugin registers one `fileOpener` (app.tsx) that renders OpenAPI /
// Swagger specifications with Redoc in the side panel. This backend has a
// single RPC, `read`, which loads a live file's text content through
// `bb.sdk.files`, following the same source-resolution rules BB's own
// monaco editor opener uses (workspace / host / thread-storage).
import {
  defineRpcContract,
  type BbPluginApi,
  type PluginBbSdk,
} from "@get-bb/plugin-sdk";
import { z } from "zod";
import { assertAbsoluteHostPath, joinUnderRoot } from "./lib/resolve";

/** Cap shared with BB's own preview limits: plenty for API specs. */
const MAX_SPEC_BYTES = 8 * 1024 * 1024;

/** The file opener's source descriptor, as it arrives from the frontend. */
const fileSourceSchema = z
  .object({
    kind: z.enum(["host", "thread-storage", "workspace"]),
    threadId: z.string().nullable(),
    environmentId: z.string().nullable(),
    projectId: z.string().nullable(),
    experimental_hostId: z.string().optional(),
  })
  .strict();

const readInput = z
  .object({
    path: z.string().min(1).max(8192),
    source: fileSourceSchema,
  })
  .strict();

const readOutput = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("text"),
      content: z.string(),
      sha256: z.string(),
      sizeBytes: z.number().int().nonnegative(),
      absolutePath: z.string(),
    })
    .strict(),
  z
    .object({
      kind: z.literal("unsupported"),
      reason: z.string(),
    })
    .strict(),
]);

export const rpcContract = defineRpcContract({
  read: { input: readInput, output: readOutput },
});

type ReadOutput = z.infer<typeof readOutput>;

/**
 * Resolve a file opener `{ path, source }` pair into the absolute read
 * target `bb.sdk.files.read` expects. Mirrors BB's monaco-editor opener:
 * workspace files are worktree-relative and resolve against the
 * environment (or the project's default/matching source checkout), host
 * files are absolute, thread-storage files are storage-relative.
 */
export async function resolveFileTarget(
  sdk: PluginBbSdk,
  source: z.infer<typeof fileSourceSchema>,
  path: string,
): Promise<{ path: string; hostId?: string }> {
  if (source.kind === "thread-storage") {
    if (source.threadId === null) {
      throw new Error("This thread-storage file has no thread.");
    }
    const location = await sdk.threads.storageLocation({
      threadId: source.threadId,
    });
    return {
      path: joinUnderRoot(location.storageRootPath, path),
      hostId: location.hostId,
    };
  }
  if (source.kind === "workspace" && source.environmentId === null) {
    if (source.projectId === null) {
      throw new Error("This file has no environment or project.");
    }
    const project = await sdk.projects.get({ projectId: source.projectId });
    const checkouts = project.sources;
    const checkout =
      source.experimental_hostId === undefined
        ? (checkouts.find((candidate) => candidate.isDefault) ??
          checkouts[0])
        : checkouts.find(
            (candidate) => candidate.hostId === source.experimental_hostId,
          );
    if (checkout === undefined) {
      throw new Error("This project has no matching source checkout.");
    }
    return {
      path: joinUnderRoot(checkout.path, path),
      hostId: checkout.hostId,
    };
  }
  if (source.environmentId === null) {
    throw new Error("This file has no environment to resolve it against.");
  }
  const environment = await sdk.environments.get({
    environmentId: source.environmentId,
  });
  if (source.kind === "host") {
    return {
      path: assertAbsoluteHostPath(path),
      ...(environment.hostId ? { hostId: environment.hostId } : {}),
    };
  }
  if (!environment.path) {
    throw new Error("This environment has no workspace path.");
  }
  return {
    path: joinUnderRoot(environment.path, path),
    ...(environment.hostId ? { hostId: environment.hostId } : {}),
  };
}

export default async function plugin(bb: BbPluginApi) {
  bb.log.info("OpenAPI viewer loaded");

  bb.rpc.register(rpcContract, {
    read: async ({ path, source }): Promise<ReadOutput> => {
      const target = await resolveFileTarget(bb.sdk, source, path);
      const file = await bb.sdk.files.read(target);
      if (file.contentEncoding !== "utf8") {
        return {
          kind: "unsupported",
          reason: "This file is not UTF-8 text, so it cannot be an API spec.",
        };
      }
      if (file.sizeBytes > MAX_SPEC_BYTES) {
        return {
          kind: "unsupported",
          reason: `This spec is too large to preview (${Math.round(
            file.sizeBytes / 1024 / 1024,
          )} MB). Open it in an editor instead.`,
        };
      }
      return {
        kind: "text",
        content: file.content,
        sha256: file.sha256,
        sizeBytes: file.sizeBytes,
        absolutePath: target.path,
      };
    },
  });
}
