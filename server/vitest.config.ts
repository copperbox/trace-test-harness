import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false,
    passWithNoTests: true,
    // forks pool avoids a teardown segfault seen on Windows/Node with better-sqlite3
    // when many test files run sequentially in the default worker pool.
    pool: 'forks',
  },
});
