import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createFakePluginHost } from "@get-bb/plugin-sdk/testing";
import plugin, { resolveFileTarget } from "./server";
import type { FakePluginHost } from "@get-bb/plugin-sdk/testing";

const WORKSPACE_SOURCE = {
  kind: "workspace" as const,
  threadId: null,
  environmentId: "env_1",
  projectId: "proj_1",
};

const HOST_SOURCE = {
  kind: "host" as const,
  threadId: null,
  environmentId: "env_1",
  projectId: "proj_1",
};

const THREAD_STORAGE_SOURCE = {
  kind: "thread-storage" as const,
  threadId: "thr_1",
  environmentId: null,
  projectId: null,
};

const ENVIRONMENT = {
  id: "env_1",
  hostId: "host_1",
  path: "/srv/checkout",
};

function makeHost(): FakePluginHost {
  return createFakePluginHost({
    pluginId: "openapi",
    sdk: {
      files: {
        read: async (args: { path: string }) => ({
          content: `openapi: 3.0.3\ninfo: {title: T, version: '1'}\npath: ${args.path}\n`,
          contentEncoding: "utf8",
          sha256: "abc123",
          sizeBytes: 64,
          path: args.path,
        }),
      },
      environments: {
        get: async () => ENVIRONMENT,
      },
      projects: {
        get: async () => ({
          sources: [
            { hostId: "host_A", isDefault: false, path: "/srv/checkoutA" },
            { hostId: "host_B", isDefault: true, path: "/srv/checkoutB" },
          ],
        }),
      },
      threads: {
        storageLocation: async () => ({
          hostId: "host_S",
          storageRootPath: "/storage/thr_1",
        }),
      },
    },
  });
}

let host: FakePluginHost | null = null;

beforeEach(() => {
  host = makeHost();
});

afterEach(async () => {
  await host?.harness.lifecycle.dispose();
  host = null;
});

async function read(path: string, source: unknown) {
  const result = await host!.harness.behavior.callRpc("read", {
    path,
    source,
  } as never);
  // The fake JSON-round-trips like the wire; narrow to the known output.
  return result as Record<string, unknown>;
}

describe("read rpc", () => {
  it("reads a workspace file through its environment path and host", async () => {
    await plugin(host!.bb);
    const result = await read("docs/api.yaml", WORKSPACE_SOURCE);
    expect(result.kind).toBe("text");
    expect(host!.harness.inspection.sdk.callsTo("files.read")[0]).toEqual([
      { path: "/srv/checkout/docs/api.yaml", hostId: "host_1" },
    ]);
  });

  it("reads a host file by absolute path", async () => {
    await plugin(host!.bb);
    const result = await read("/srv/checkout/docs/api.yaml", HOST_SOURCE);
    expect(result.kind).toBe("text");
    expect(host!.harness.inspection.sdk.callsTo("files.read")[0]).toEqual([
      { path: "/srv/checkout/docs/api.yaml", hostId: "host_1" },
    ]);
  });

  it("reads a thread-storage file under the storage root", async () => {
    await plugin(host!.bb);
    const result = await read("exports/spec.json", THREAD_STORAGE_SOURCE);
    expect(result.kind).toBe("text");
    expect(
      host!.harness.inspection.sdk.callsTo("files.read")[0],
    ).toEqual([
      { path: "/storage/thr_1/exports/spec.json", hostId: "host_S" },
    ]);
  });

  it("uses the project's default checkout when there is no environment", async () => {
    await plugin(host!.bb);
    const result = await read("api.yaml", {
      ...WORKSPACE_SOURCE,
      environmentId: null,
    });
    expect(result.kind).toBe("text");
    expect(host!.harness.inspection.sdk.callsTo("files.read")[0]).toEqual([
      { path: "/srv/checkoutB/api.yaml", hostId: "host_B" },
    ]);
  });

  it("honors the opener's explicit host selection", async () => {
    await plugin(host!.bb);
    const result = await read("api.yaml", {
      ...WORKSPACE_SOURCE,
      environmentId: null,
      experimental_hostId: "host_A",
    });
    expect(result.kind).toBe("text");
    expect(host!.harness.inspection.sdk.callsTo("files.read")[0]).toEqual([
      { path: "/srv/checkoutA/api.yaml", hostId: "host_A" },
    ]);
  });

  it("reports binary files as unsupported", async () => {
    host!.harness.sdk.stub("files.read", async () => ({
      content: "AAAA",
      contentEncoding: "base64",
      sha256: "x",
      sizeBytes: 4,
    }));
    await plugin(host!.bb);
    const result = await read("diagram.png", WORKSPACE_SOURCE);
    expect(result.kind).toBe("unsupported");
    expect(result.reason).toMatch(/UTF-8/i);
  });

  it("reports oversized files as unsupported", async () => {
    host!.harness.sdk.stub("files.read", async () => ({
      content: "x",
      contentEncoding: "utf8",
      sha256: "x",
      sizeBytes: 9 * 1024 * 1024,
    }));
    await plugin(host!.bb);
    const result = await read("big.yaml", WORKSPACE_SOURCE);
    expect(result.kind).toBe("unsupported");
    expect(result.reason).toMatch(/too large/i);
  });

  it("rejects paths that escape the workspace root", async () => {
    await plugin(host!.bb);
    await expect(read("../../secrets.yaml", WORKSPACE_SOURCE)).rejects.toThrow(
      /escapes/,
    );
  });

  it("rejects host files with relative paths", async () => {
    await plugin(host!.bb);
    await expect(read("relative.yaml", HOST_SOURCE)).rejects.toThrow(
      /absolute/i,
    );
  });
});

describe("resolveFileTarget (direct)", () => {
  it("resolves a workspace target without performing the read", async () => {
    await plugin(host!.bb);
    const target = await resolveFileTarget(
      host!.bb.sdk,
      WORKSPACE_SOURCE,
      "a.yaml",
    );
    expect(target).toEqual({ path: "/srv/checkout/a.yaml", hostId: "host_1" });
    expect(host!.harness.inspection.sdk.callsTo("files.read")).toEqual([]);
  });
});
