import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // All test files share one sqlite file (prisma/test.db); running them in
    // parallel worker processes causes lock-contention timeouts, so keep
    // execution sequential and in a single process.
    fileParallelism: false,
    pool: "threads",
    poolOptions: { threads: { singleThread: true } },
  },
});
