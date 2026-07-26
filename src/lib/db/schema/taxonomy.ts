import { pgTable, text, timestamp, boolean } from "drizzle-orm/pg-core";
import { users } from "./auth";

/**
 * Industry is the top-level configuration scope: the setup wizard asks for one, the
 * discovery agent proposes competitors within it, and topics can be industry-specific
 * (requirements §33: "taxonomy should be configurable by industry").
 */
export const industries = pgTable("industry", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  name: text("name").notNull(),
  description: text("description"),
  createdBy: text("created_by").references(() => users.id),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/**
 * Finding categories (requirements §33-35). Seeded with the default taxonomy from the
 * doc (product launch, pricing change, partnership, ...) with industryId null --
 * industry-specific additions get a non-null industryId. Editable/deactivatable, never
 * hard-deleted (findings reference these), hence `isActive` instead of a delete.
 */
export const categories = pgTable("category", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID()),
  key: text("key").notNull().unique(),
  label: text("label").notNull(),
  description: text("description"),
  industryId: text("industry_id").references(() => industries.id, {
    onDelete: "set null",
  }),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
