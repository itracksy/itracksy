import { getDistributionChannel, isStoreDistribution, shouldUseSelfUpdate } from "./distribution";

describe("distribution helpers", () => {
  const originalEnv = process.env.ITRACKSY_DISTRIBUTION;
  const originalViteEnv = process.env.VITE_ITRACKSY_DISTRIBUTION;

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env.ITRACKSY_DISTRIBUTION;
    } else {
      process.env.ITRACKSY_DISTRIBUTION = originalEnv;
    }
    if (originalViteEnv === undefined) {
      delete process.env.VITE_ITRACKSY_DISTRIBUTION;
    } else {
      process.env.VITE_ITRACKSY_DISTRIBUTION = originalViteEnv;
    }
  });

  test("defaults to direct with self-update enabled", () => {
    delete process.env.ITRACKSY_DISTRIBUTION;
    delete process.env.VITE_ITRACKSY_DISTRIBUTION;
    expect(getDistributionChannel()).toBe("direct");
    expect(isStoreDistribution()).toBe(false);
    expect(shouldUseSelfUpdate()).toBe(true);
  });

  test("detects msix via env and disables self-update", () => {
    process.env.ITRACKSY_DISTRIBUTION = "msix";
    expect(getDistributionChannel()).toBe("msix");
    expect(isStoreDistribution()).toBe(true);
    expect(shouldUseSelfUpdate()).toBe(false);
  });
});
