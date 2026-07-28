import { readFileSync } from "node:fs";

import { cac } from "cac";
import pc from "picocolors";

import { runTasks } from "./index.ts";

function version(): string {
  const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
    version: string;
  };
  return pkg.version;
}

interface Flags {
  cwd?: string;
  recursive?: boolean;
  filter?: string | string[];
  cache?: boolean;
  force?: boolean;
  concurrency?: string | number;
  dryRun?: boolean;
}

function list(value: string | string[] | undefined): string[] {
  if (!value) {
    return [];
  }
  return (Array.isArray(value) ? value : [value]).flatMap((entry) =>
    entry
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

async function run(taskNames: string | string[], flags: Flags): Promise<void> {
  const requestedTasks = Array.isArray(taskNames) ? taskNames : [taskNames];
  const concurrency =
    flags.concurrency === undefined ? undefined : Number.parseInt(String(flags.concurrency), 10);
  if (concurrency !== undefined && (!Number.isInteger(concurrency) || concurrency < 1)) {
    throw new Error("--concurrency must be a positive integer");
  }
  const summary = await runTasks(requestedTasks, {
    ...(flags.cwd ? { cwd: flags.cwd } : {}),
    ...(flags.recursive !== undefined ? { recursive: flags.recursive } : {}),
    filters: list(flags.filter),
    ...(flags.cache !== undefined ? { cache: flags.cache } : {}),
    ...(flags.force !== undefined ? { force: flags.force } : {}),
    ...(concurrency !== undefined ? { concurrency } : {}),
    ...(flags.dryRun !== undefined ? { dryRun: flags.dryRun } : {}),
  });
  const cached = summary.results.filter((result) => result.state === "cached").length;
  const successful = summary.results.filter((result) => result.state === "success").length;
  console.log(
    `\n${summary.success ? pc.green("Tasks completed") : pc.red("Tasks failed")}: ` +
      `${successful} executed, ${cached} cached, ${summary.results.length} total`,
  );
  process.exitCode = summary.success ? 0 : 1;
}

const cli = cac("nt");
const command = cli
  .command("run [...tasks]", "Run tasks with dependency scheduling and caching")
  .option("-C, --cwd <dir>", "Start directory")
  .option("-r, --recursive", "Run matching tasks in every workspace package")
  .option("-F, --filter <pattern>", "Filter package names (repeatable or comma-separated)")
  .option("--cache", "Force caching on")
  .option("--no-cache", "Disable caching")
  .option("--force", "Ignore existing cache entries")
  .option("--concurrency <number>", "Maximum parallel task count")
  .option("--dry-run", "Print the task plan without executing commands");

command.action((tasks: string[], flags: Flags) => {
  run(tasks, flags).catch((error: unknown) => {
    console.error(pc.red(error instanceof Error ? error.message : String(error)));
    process.exitCode = 1;
  });
});

cli.help();
cli.version(version());
cli.parse();
