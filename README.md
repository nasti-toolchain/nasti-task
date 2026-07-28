# Nasti Task

Nasti Task is the dependency-aware monorepo task runner behind `np run`. It is
inspired by Vite Task and provides package graph scheduling, configurable
parallelism, input/environment hashing, and local output restoration.

## Quick start

```bash
pnpm add -D @nasti-toolchain/nasti-task
nt run build
nt run -r build
nt run @scope/app#build
```

Tasks can live in `package.json` scripts or `nasti-task.json`:

```jsonc
{
  "cache": true,
  "tasks": {
    "build": {
      "command": "nasti build",
      "dependsOn": ["^build"],
      "inputs": ["src/**/*", "nasti.config.ts"],
      "outputs": ["dist/**/*"],
      "env": ["NODE_ENV"],
    },
  },
}
```

When used with Nasti Plus, the same block can be placed under `run` in
`nasti.config.ts`:

```ts
import { defineConfig } from "@nasti-toolchain/nasti-plus/config";

export default defineConfig({
  run: {
    cache: true,
    tasks: {
      build: {
        command: "nasti build",
        outputs: ["dist/**/*"],
      },
    },
  },
});
```

## Test framework

This repository uses [Lightning](https://github.com/zixiao-labs/Lightning)
directly. `pnpm test` builds Nasti Task and runs `lightning run`.
