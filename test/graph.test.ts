import { describe, expect, test } from "@lightning-js/lightning";

import { createTaskGraph } from "../src/graph.ts";
import type { Workspace, WorkspacePackage } from "../src/types.ts";

function pkg(
  name: string,
  tasks: WorkspacePackage["tasks"],
  dependencies: string[] = [],
): WorkspacePackage {
  return {
    name,
    dir: `/workspace/${name}`,
    manifest: { name },
    config: {},
    tasks,
    workspaceDependencies: dependencies,
  };
}

function workspace(packages: WorkspacePackage[]): Workspace {
  return {
    root: "/workspace",
    packages,
    byName: new Map(packages.map((item) => [item.name, item])),
  };
}

describe("task graph", () => {
  test("resolves topological dependencies across packages", () => {
    const core = pkg("@app/core", { build: { command: "build core" } });
    const web = pkg("@app/web", { build: { command: "build web", dependsOn: ["^build"] } }, [
      "@app/core",
    ]);
    const graph = createTaskGraph(workspace([core, web]), ["@app/web#build"]);

    expect(graph.roots).toEqual(["@app/web#build"]);
    expect(graph.nodes.get("@app/web#build")?.dependencies).toEqual(["@app/core#build"]);
  });

  test("detects dependency cycles", () => {
    const app = pkg("app", {
      a: { command: "a", dependsOn: ["b"] },
      b: { command: "b", dependsOn: ["a"] },
    });
    expect(() => createTaskGraph(workspace([app]), ["app#a"])).toThrow("Task dependency cycle");
  });
});
