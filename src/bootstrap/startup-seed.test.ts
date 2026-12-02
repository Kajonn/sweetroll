import { describe, expect, it, vi } from "vitest";

import { seedReferenceTemplatesOnStart } from "./startup-seed.js";

function logger() {
  return { info: vi.fn(), warn: vi.fn() };
}

describe("reference template seed on HTTP startup", () => {
  it("logs inserted templates", async () => {
    const log = logger();
    await seedReferenceTemplatesOnStart(async () => ({ systemsInserted: 3, versionsInserted: 3 }), log);
    expect(log.info).toHaveBeenCalledWith({ systemsInserted: 3, versionsInserted: 3 }, "reference templates seeded");
    expect(log.warn).not.toHaveBeenCalled();
  });

  it.each(["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH"])(
    "continues startup when the database is briefly unreachable (%s)",
    async (code) => {
      const log = logger();
      const unreachable = Object.assign(new Error(`connect ${code} 10.0.0.5:5432`), { code });
      await expect(seedReferenceTemplatesOnStart(async () => { throw unreachable; }, log)).resolves.toBeUndefined();
      expect(log.warn).toHaveBeenCalledWith({ err: unreachable }, expect.stringContaining("database is unavailable"));
    },
  );

  it("stops startup when the schema is missing", async () => {
    const missing = Object.assign(new Error('relation "systems" does not exist'), { code: "42P01" });
    await expect(seedReferenceTemplatesOnStart(async () => { throw missing; }, logger())).rejects.toBe(missing);
  });

  it("stops startup on any other seed failure", async () => {
    const broken = new TypeError("seed fixture is invalid");
    await expect(seedReferenceTemplatesOnStart(async () => { throw broken; }, logger())).rejects.toBe(broken);
  });
});
