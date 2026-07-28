export default {
  test: {
    include: ["test/**/*.test.ts"],
    pool: "threads",
    poolOptions: {
      maxWorkers: 2,
    },
  },
};
