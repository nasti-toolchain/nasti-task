import { spawn } from "node:child_process";
import { performance } from "node:perf_hooks";
import path from "node:path";

import pc from "picocolors";

import { computeCacheKey, restoreCache, saveCache } from "./cache.ts";
import type { RunSummary, RunTasksOptions, TaskGraph, TaskNode, TaskResult } from "./types.ts";

function executeCommand(node: TaskNode, env: NodeJS.ProcessEnv): Promise<number> {
  const cwd = path.resolve(node.package.dir, node.definition.cwd ?? ".");
  return new Promise((resolve, reject) => {
    const child = spawn(node.definition.command, {
      cwd,
      env,
      shell: true,
      stdio: "inherit",
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      resolve(code ?? (signal ? 1 : 0));
    });
  });
}

function cacheEnabled(node: TaskNode, options: RunTasksOptions): boolean {
  if (options.cache === false) {
    return false;
  }
  return options.cache ?? node.definition.cache ?? false;
}

export async function executeTaskGraph(
  graph: TaskGraph,
  options: RunTasksOptions = {},
): Promise<RunSummary> {
  const started = performance.now();
  const concurrency = Math.max(
    1,
    options.concurrency ??
      graph.workspace.packages[0]?.config.concurrency ??
      Math.min(4, graph.nodes.size),
  );
  const env = { ...process.env, ...options.env };
  const pending = new Set(graph.nodes.keys());
  const running = new Map<string, Promise<void>>();
  const results = new Map<string, TaskResult>();
  const cacheKeys = new Map<string, string>();

  const runNode = async (node: TaskNode): Promise<void> => {
    const nodeStarted = performance.now();
    const dependencyResults = node.dependencies.map((id) => results.get(id));
    if (
      dependencyResults.some(
        (result) => !result || result.state === "failed" || result.state === "skipped",
      )
    ) {
      results.set(node.id, {
        id: node.id,
        state: "skipped",
        durationMs: performance.now() - nodeStarted,
      });
      return;
    }

    const useCache = cacheEnabled(node, options);
    // Fingerprint uncached tasks too, so their cached consumers are
    // invalidated whenever a dependency input changes.
    const key = await computeCacheKey(
      node,
      node.dependencies.map((id) => cacheKeys.get(id) ?? id),
      env,
    );
    cacheKeys.set(node.id, key);
    if (useCache && !options.force) {
      if (await restoreCache(graph.workspace.root, node, key)) {
        console.log(`${pc.green("●")} ${node.id} ${pc.dim("cache hit")}`);
        results.set(node.id, {
          id: node.id,
          state: "cached",
          durationMs: performance.now() - nodeStarted,
          cacheKey: key,
        });
        return;
      }
    }

    if (options.dryRun) {
      console.log(`${pc.cyan("○")} ${node.id} ${pc.dim(node.definition.command)}`);
      results.set(node.id, {
        id: node.id,
        state: "dry-run",
        durationMs: performance.now() - nodeStarted,
        ...(useCache ? { cacheKey: key } : {}),
      });
      return;
    }

    console.log(`${pc.cyan("▶")} ${pc.bold(node.id)} ${pc.dim(node.definition.command)}`);
    const exitCode = await executeCommand(node, env);
    const state = exitCode === 0 ? "success" : "failed";
    if (exitCode === 0 && useCache) {
      await saveCache(graph.workspace.root, node, key);
    }
    results.set(node.id, {
      id: node.id,
      state,
      exitCode,
      durationMs: performance.now() - nodeStarted,
      ...(useCache ? { cacheKey: key } : {}),
    });
  };

  while (pending.size > 0 || running.size > 0) {
    let scheduled = false;
    for (const id of pending) {
      if (running.size >= concurrency) {
        break;
      }
      const node = graph.nodes.get(id)!;
      if (!node.dependencies.every((dependency) => results.has(dependency))) {
        continue;
      }
      pending.delete(id);
      scheduled = true;
      const promise = runNode(node).finally(() => {
        running.delete(id);
      });
      running.set(id, promise);
    }

    if (running.size > 0) {
      await Promise.race(running.values());
    } else if (!scheduled && pending.size > 0) {
      throw new Error(`Unable to schedule tasks: ${[...pending].join(", ")}`);
    }
  }

  const ordered = [...graph.nodes.keys()].map((id) => results.get(id)!);
  return {
    success: ordered.every((result) => result.state !== "failed" && result.state !== "skipped"),
    results: ordered,
    durationMs: performance.now() - started,
  };
}
