import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, test } from "@lightning-js/lightning";

import { runTasks } from "../src/index.ts";

const temporaryDirectories: string[] = [];

async function fixture(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), "nasti-task-"));
  temporaryDirectories.push(root);
  await writeFile(
    path.join(root, "package.json"),
    JSON.stringify({ name: "fixture", scripts: {} }),
  );
  await writeFile(
    path.join(root, "nasti-task.json"),
    JSON.stringify({
      tasks: {
        build: {
          command:
            "node -e \"const fs=require('node:fs');fs.mkdirSync('dist',{recursive:true});fs.writeFileSync('dist/value.txt','built')\"",
          inputs: ["package.json"],
          outputs: ["dist/**/*"],
          cache: true,
        },
      },
    }),
  );
  return root;
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })),
  );
});

describe("task runner", () => {
  test("finds a single-package root from a nested directory", async () => {
    const root = await fixture();
    const nested = path.join(root, "src", "nested");
    await mkdir(nested, { recursive: true });

    const summary = await runTasks(["build"], { cwd: nested, dryRun: true });
    expect(summary.results[0]?.state).toBe("dry-run");
    expect(summary.results[0]?.id).toBe("fixture#build");
  });

  test("executes and then restores a cached output", async () => {
    const root = await fixture();
    const first = await runTasks(["build"], { cwd: root });
    expect(first.results[0]?.state).toBe("success");

    await rm(path.join(root, "dist"), { recursive: true, force: true });
    const second = await runTasks(["build"], { cwd: root });
    expect(second.results[0]?.state).toBe("cached");
    expect(await readFile(path.join(root, "dist/value.txt"), "utf8")).toBe("built");
  });
});
