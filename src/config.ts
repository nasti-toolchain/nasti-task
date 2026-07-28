import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";

import { createJiti } from "jiti";
import { parse as parseJsonc, printParseErrorCode, type ParseError } from "jsonc-parser";

import type { NastiTaskConfig, PackageManifest, TaskConfigEntry, TaskDefinition } from "./types.ts";

const NASTI_CONFIG_NAMES = [
  "nasti.config.ts",
  "nasti.config.mts",
  "nasti.config.js",
  "nasti.config.mjs",
] as const;

function normalizeEntry(entry: TaskConfigEntry): TaskDefinition {
  return typeof entry === "string" ? { command: entry } : { ...entry };
}

export async function readManifest(dir: string): Promise<PackageManifest> {
  const file = path.join(dir, "package.json");
  if (!existsSync(file)) {
    return {};
  }
  return JSON.parse(await readFile(file, "utf8")) as PackageManifest;
}

async function readJsonConfig(file: string): Promise<NastiTaskConfig> {
  const errors: ParseError[] = [];
  const parsed = parseJsonc(await readFile(file, "utf8"), errors, {
    allowTrailingComma: true,
    disallowComments: false,
  }) as NastiTaskConfig | undefined;
  if (errors.length > 0) {
    const first = errors[0]!;
    throw new Error(
      `Invalid ${path.basename(file)}: ${printParseErrorCode(first.error)} at offset ${first.offset}`,
    );
  }
  return parsed ?? {};
}

async function readUnifiedConfig(file: string): Promise<NastiTaskConfig> {
  const jiti = createJiti(import.meta.url, { interopDefault: true });
  const loaded = (await jiti.import(file, { default: true })) as
    | { run?: NastiTaskConfig }
    | undefined;
  return loaded?.run ?? {};
}

export async function loadTaskConfig(dir: string): Promise<NastiTaskConfig> {
  const jsonFile = path.join(dir, "nasti-task.json");
  if (existsSync(jsonFile)) {
    return readJsonConfig(jsonFile);
  }

  for (const name of NASTI_CONFIG_NAMES) {
    const file = path.join(dir, name);
    if (existsSync(file)) {
      return readUnifiedConfig(file);
    }
  }
  return {};
}

export function resolveTasks(
  manifest: PackageManifest,
  config: NastiTaskConfig,
): Record<string, TaskDefinition> {
  const tasks: Record<string, TaskDefinition> = {};
  for (const [name, command] of Object.entries(manifest.scripts ?? {})) {
    tasks[name] = { command, cache: false };
  }
  for (const [name, entry] of Object.entries(config.tasks ?? {})) {
    const definition = normalizeEntry(entry);
    tasks[name] = {
      ...definition,
      cache: definition.cache ?? config.cache ?? true,
    };
  }
  return tasks;
}

export function defineTaskConfig(config: NastiTaskConfig): NastiTaskConfig {
  return config;
}
