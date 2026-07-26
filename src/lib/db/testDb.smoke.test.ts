import { describe, it, expect } from "vitest";
import { getSharedTestDb } from "./testDb";
import { industries, categories } from "./schema";

describe("test database harness", () => {
  it("applies the real migrations and allows a basic insert/select round trip", async () => {
    const { db } = await getSharedTestDb();

    const [industry] = await db
      .insert(industries)
      .values({ name: "Smoke test industry" })
      .returning();
    expect(industry.id).toBeTruthy();
    expect(industry.name).toBe("Smoke test industry");

    const found = await db.query.industries.findFirst({
      where: (i, { eq }) => eq(i.id, industry.id),
    });
    expect(found?.name).toBe("Smoke test industry");
  });

  it("enforces real foreign-key constraints", async () => {
    const { db } = await getSharedTestDb();
    await expect(
      db.insert(categories).values({
        key: "bad-tier-test",
        label: "Bad tier test",
        industryId: "not-a-real-industry-id-but-fk-should-reject-this",
      })
    ).rejects.toThrow();
  });
});
