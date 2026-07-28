import { createTaskGraph } from "./graph.ts";
import { executeTaskGraph } from "./runner.ts";
import type { RunSummary, RunTasksOptions } from "./types.ts";
import { loadWorkspace } from "./workspace.ts";

export { defineTaskConfig, loadTaskConfig, resolveTasks } from "./config.ts";
export { createTaskGraph, taskId } from "./graph.ts";
export { executeTaskGraph } from "./runner.ts";
export { findWorkspaceRoot, loadWorkspace } from "./workspace.ts";
export type * from "./types.ts";

export async function runTasks(
  taskNames: string[],
  options: RunTasksOptions = {},
): Promise<RunSummary> {
  const cwd = options.cwd ?? process.cwd();
  const workspace = await loadWorkspace(cwd);
  const graph = createTaskGraph(workspace, taskNames, {
    cwd,
    ...(options.recursive !== undefined ? { recursive: options.recursive } : {}),
    ...(options.filters !== undefined ? { filters: options.filters } : {}),
  });
  return executeTaskGraph(graph, options);
}
